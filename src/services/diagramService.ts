import { supabase, isSupabaseConfigured } from './supabase';
import { authService } from './authService';
import { mockDb, type Diagram } from './mockDb';
import { projectService } from './projectService';
import { adminService } from './adminService';
import { cloudSaveStatus } from './cloudSaveStatus';
import { offlineSyncService } from './offlineSyncService';
import { parseAndValidateDiagramContent } from '../utils/diagramSecurity';

export type DiagramSaveResult =
  | { status: 'cloud-saved'; savedAt: string }
  | { status: 'local-only' }
  | { status: 'cloud-failed' }
  | { status: 'failed' };

export const diagramService = {
  /**
   * Fetches all diagrams for a specific project owned by the current user.
   */
  getDiagrams: async (projectId: string): Promise<Diagram[]> => {
    if (!isSupabaseConfigured()) {
      return mockDb.getDiagrams(projectId, 'guest');
    }

    mockDb.purgeLegacyUnscopedCache?.();
    const user = authService.getUserSync();
    if (!user) {
      return [];
    }

    try {
      await offlineSyncService.syncPending();
      const { data, error } = await supabase
        .from('diagrams')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

      if (error || !data) {
        console.warn('[diagramService] getDiagrams Supabase fallback:', error?.message);
        const byId = new Map<string, Diagram>(
          mockDb.getDiagrams(projectId, user.id).map(d => [d.id, d])
        );
        for (const id of cloudSaveStatus.pendingDiagramDeletionIds(user.id)) byId.delete(id);
        return [...byId.values()];
      }

      const ownedRows = data.filter((d: any) => !d.user_id || d.user_id === user.id);

      // Keep unsynced local diagrams visible alongside cloud results.
      const byId = new Map<string, Diagram>(ownedRows.map((d: any) => [d.id, {
        id: d.id,
        project_id: d.project_id,
        user_id: user.id,
        title: d.title,
        type: d.type,
        content: typeof d.content === 'string' ? d.content : JSON.stringify(d.content || { nodes: [], edges: [] }),
        thumbnail_url: d.thumbnail_url,
        created_at: d.created_at,
        updated_at: d.updated_at
      }]));
      for (const id of cloudSaveStatus.pendingDiagramDeletionIds(user.id)) byId.delete(id);
      const keepPendingIds = new Set<string>(cloudSaveStatus.pendingDiagramIds(user.id));
      const syncedForMirror = [...byId.values()].filter(d => !keepPendingIds.has(d.id));
      if (mockDb.syncProjectDiagrams) {
        try {
          mockDb.syncProjectDiagrams(user.id, projectId, syncedForMirror, keepPendingIds);
        } catch { /* Cloud data is still readable. */ }
      } else {
        for (const diagram of syncedForMirror) {
          try { mockDb.upsertDiagram(diagram, user.id); } catch { /* Cloud data is still readable. */ }
        }
      }
      for (const id of keepPendingIds) {
        if (cloudSaveStatus.isDiagramDeletionPending(user.id, id)) continue;
        const local = mockDb.getDiagram(id, user.id);
        if (local?.project_id === projectId && (!local.user_id || local.user_id === user.id)) {
          byId.set(id, local);
        }
      }
      return [...byId.values()];
    } catch (err) {
      console.warn('[diagramService] getDiagrams error, using user-scoped fallback:', err);
      return mockDb.getDiagrams(projectId, user.id);
    }
  },

  /**
   * Fetches a single diagram by ID owned by the current user.
   */
  getDiagram: async (id: string): Promise<Diagram | null> => {
    if (!isSupabaseConfigured()) {
      return mockDb.getDiagram(id, 'guest') || null;
    }

    mockDb.purgeLegacyUnscopedCache?.();
    const user = authService.getUserSync();
    if (!user) {
      return null;
    }

    await offlineSyncService.syncPending();
    if (cloudSaveStatus.isDiagramDeletionPending(user.id, id)) return null;
    if (cloudSaveStatus.isPending(user.id, id)) {
      const pendingLocalCopy = mockDb.getDiagram(id, user.id);
      if (pendingLocalCopy) return pendingLocalCopy;
    }

    try {
      const { data, error } = await supabase
        .from('diagrams')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        return mockDb.getDiagram(id, user.id) || null;
      }

      if (!data || (data.user_id && data.user_id !== user.id)) {
        try { mockDb.deleteDiagram(id, user.id); } catch { }
        return null;
      }

      const diagram: Diagram = {
        id: data.id,
        project_id: data.project_id,
        user_id: user.id,
        title: data.title,
        type: data.type,
        content: typeof data.content === 'string' ? data.content : JSON.stringify(data.content || { nodes: [], edges: [] }),
        thumbnail_url: data.thumbnail_url,
        created_at: data.created_at,
        updated_at: data.updated_at
      };
      try {
        mockDb.upsertDiagram(diagram, user.id);
      } catch (err) {
        console.warn('[diagramService] local mirror unavailable:', err);
      }
      return diagram;
    } catch {
      return mockDb.getDiagram(id, user.id) || null;
    }
  },

  /**
   * Creates a new diagram under a project.
   */
  createDiagram: async (
    projectId: string,
    title: string,
    type: Diagram['type'],
    initialContent?: string
  ): Promise<Diagram> => {
    const user = authService.getUserSync();

    // Determine starter content from templates if not supplied
    let contentString = initialContent;
    if (!contentString) {
      const template = mockDb.getTemplates().find(t => t.type === type);
      contentString = template ? template.content : JSON.stringify({ nodes: [], edges: [] });
    }

    const validation = parseAndValidateDiagramContent(contentString);
    if (!validation.ok) throw new Error(validation.error);
    const parsedContent = validation.value;
    contentString = JSON.stringify(parsedContent);

    if (!isSupabaseConfigured()) {
      const local = mockDb.createDiagram(projectId, title, type, undefined, undefined, 'guest');
      if (initialContent) {
        mockDb.updateDiagram(local.id, { content: contentString }, 'guest');
        local.content = contentString;
      }
      return local;
    }

    if (!user) {
      throw new Error('Authentication required to create a diagram.');
    }

    const id = crypto.randomUUID();
    if (!cloudSaveStatus.markPending(user.id, id)) {
      throw new Error('Could not prepare a safe account sync. Please try again.');
    }
    let diagram: Diagram;
    try {
      diagram = mockDb.createDiagram(projectId, title.trim(), type, JSON.stringify(parsedContent), id, user.id);
    } catch (error) {
      if (!mockDb.getDiagram(id, user.id)) cloudSaveStatus.clearPendingDiagram(user.id, id);
      throw error;
    }
    await offlineSyncService.syncPending();
    if (!cloudSaveStatus.isPending(user.id, diagram.id)) {
      void adminService.logActivity('created_diagram', `${title.trim()} (${type.toUpperCase()})`, user.email);
    }
    return diagram;
  },

  /**
   * Saves diagram content and optional thumbnail to Supabase.
   */
  saveDiagram: async (
    id: string,
    content: string | object,
    thumbnailUrl?: string
  ): Promise<DiagramSaveResult> => {
    const validation = parseAndValidateDiagramContent(content);
    if (!validation.ok) {
      console.warn('[diagramService] Rejected unsafe diagram content:', validation.error);
      return { status: 'failed' };
    }
    const contentObj = validation.value;
    const contentStr = JSON.stringify(contentObj);

    if (!isSupabaseConfigured()) {
      const localSaved = Boolean(
        mockDb.updateDiagram(
          id,
          { content: contentStr, ...(thumbnailUrl !== undefined ? { thumbnail_url: thumbnailUrl } : {}) },
          'guest'
        )
      );
      return { status: localSaved ? 'local-only' : 'failed' };
    }

    const user = authService.getUserSync();
    if (!user) {
      return { status: 'failed' };
    }

    // Keep the latest edit in this user's scoped browser storage before attempting the account save.
    let localSaved = false;
    try {
      localSaved = Boolean(
        mockDb.updateDiagram(
          id,
          { content: contentStr, ...(thumbnailUrl !== undefined ? { thumbnail_url: thumbnailUrl } : {}) },
          user.id
        )
      );
    } catch (err) {
      console.warn('[diagramService] local save failed:', err);
    }

    if (localSaved) {
      if (!cloudSaveStatus.markPending(user.id, id)) return { status: 'cloud-failed' };
      await offlineSyncService.syncPending();
      if (!cloudSaveStatus.isPending(user.id, id)) {
        return { status: 'cloud-saved', savedAt: cloudSaveStatus.getLastConfirmedSave(user.id) || new Date().toISOString() };
      }
      return { status: 'cloud-failed' };
    }

    try {
      const payload: Record<string, any> = {
        content: contentObj,
        updated_at: new Date().toISOString()
      };
      if (thumbnailUrl !== undefined) {
        payload.thumbnail_url = thumbnailUrl;
      }

      const { error, count } = await supabase
        .from('diagrams')
        .update(payload, { count: 'exact' })
        .eq('id', id)
        .eq('user_id', user.id);

      if (error || count !== 1) {
        console.warn('[diagramService] saveDiagram warning:', error?.message || `Expected one updated diagram, got ${count}`);
        return { status: localSaved ? 'cloud-failed' : 'failed' };
      }
      const savedAt = new Date().toISOString();
      if (!cloudSaveStatus.isPending(user.id, id)) cloudSaveStatus.recordConfirmedSave(user.id, id, savedAt);
      return { status: 'cloud-saved', savedAt };
    } catch (err) {
      console.warn('[diagramService] saveDiagram exception:', err);
      return { status: localSaved ? 'cloud-failed' : 'failed' };
    }
  },

  /**
   * Updates diagram metadata (e.g. title).
   */
  updateDiagramMetadata: async (id: string, updates: { title?: string }): Promise<boolean> => {
    if (!isSupabaseConfigured()) {
      if (updates.title) mockDb.updateDiagram(id, { title: updates.title.trim() }, 'guest');
      return true;
    }

    const user = authService.getUserSync();
    if (!user) {
      return false;
    }

    const previous = mockDb.getDiagram(id, user.id);
    const local = updates.title ? mockDb.updateDiagram(id, { title: updates.title.trim() }, user.id) : mockDb.getDiagram(id, user.id);

    if (local) {
      if (!cloudSaveStatus.markPending(user.id, id)) {
        if (previous && updates.title) mockDb.updateDiagram(id, { title: previous.title }, user.id);
        return false;
      }
      await offlineSyncService.syncPending();
      return !cloudSaveStatus.isPending(user.id, id);
    }

    try {
      const { error } = await supabase
        .from('diagrams')
        .update({
          ...(updates.title ? { title: updates.title.trim() } : {}),
          updated_at: new Date().toISOString()
        })
        .eq('id', id)
        .eq('user_id', user.id);

      if (error) cloudSaveStatus.markPending(user.id, id);
      return !error;
    } catch {
      cloudSaveStatus.markPending(user.id, id);
      return false;
    }
  },

  /**
   * Duplicates an existing diagram.
   */
  duplicateDiagram: async (id: string): Promise<Diagram | null> => {
    const original = await diagramService.getDiagram(id);
    if (!original) return null;

    const copyTitle = `${original.title} (Copy)`;
    return diagramService.createDiagram(
      original.project_id,
      copyTitle,
      original.type,
      original.content
    );
  },

  /**
   * Deletes a diagram.
   */
  deleteDiagram: async (id: string): Promise<boolean> => {
    if (!isSupabaseConfigured()) {
      mockDb.deleteDiagram(id, 'guest');
      return true;
    }

    const user = authService.getUserSync();
    if (!user) {
      return false;
    }

    const projectId = mockDb.getDiagram(id, user.id)?.project_id;
    if (!cloudSaveStatus.markDiagramDeletion(user.id, id, projectId || 'unknown')) return false;
    try {
      mockDb.deleteDiagram(id, user.id);
    } catch {
      cloudSaveStatus.clearDiagramDeletion(user.id, id);
      return false;
    }
    cloudSaveStatus.clearPendingDiagram(user.id, id);
    await offlineSyncService.syncPending();
    if (!cloudSaveStatus.isDiagramDeletionPending(user.id, id)) {
      void adminService.logActivity('deleted_diagram', `Diagram ${id}`, user.email);
    }
    return true;
  },

  /**
   * Fetches a diagram for read-only viewers/embeds when no #d= payload is present.
   * Database-backed diagrams remain private to their authenticated owner; guest sharing uses #d= URLs.
   */
  getPublicDiagram: async (id: string): Promise<Diagram | null> => {
    if (!isSupabaseConfigured()) {
      return mockDb.getDiagram(id, 'guest') || null;
    }

    mockDb.purgeLegacyUnscopedCache?.();
    const user = authService.getUserSync();
    if (!user) {
      return null;
    }

    if (cloudSaveStatus.isPending(user.id, id)) {
      const localPending = mockDb.getDiagram(id, user.id);
      if (localPending) return localPending;
    }

    try {
      const { data, error } = await supabase
        .from('diagrams')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (data && !error && (!data.user_id || data.user_id === user.id)) {
        return {
          id: data.id,
          project_id: data.project_id,
          user_id: user.id,
          title: data.title,
          type: data.type,
          content: typeof data.content === 'string' ? data.content : JSON.stringify(data.content || { nodes: [], edges: [] }),
          created_at: data.created_at,
          updated_at: data.updated_at
        };
      }
    } catch (err) {
      console.warn('[diagramService] getPublicDiagram Supabase fetch error:', err);
    }

    return null;
  },

  /**
   * Clones a shared/public diagram into the current user's workspace.
   */
  cloneSharedDiagram: async (sourceDiagramId: string, targetProjectId?: string): Promise<Diagram | null> => {
    const source = await diagramService.getPublicDiagram(sourceDiagramId);
    if (!source) return null;

    let destinationProjectId = targetProjectId;
    if (!destinationProjectId) {
      const projects = await projectService.getProjects();
      if (projects.length > 0) {
        destinationProjectId = projects[0].id;
      } else {
        const newProj = await projectService.createProject('My First Project', 'Default workspace project');
        destinationProjectId = newProj.id;
      }
    }

    const clonedTitle = `${source.title} (Forked)`;
    return diagramService.createDiagram(
      destinationProjectId,
      clonedTitle,
      source.type,
      source.content
    );
  }
};
