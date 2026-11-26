import { supabase, isSupabaseConfigured } from './supabase';
import { authService } from './authService';
import { mockDb, type Project } from './mockDb';
import { adminService } from './adminService';
import { cloudSaveStatus } from './cloudSaveStatus';
import { offlineSyncService } from './offlineSyncService';

export interface ProjectWithStats extends Project {
  diagramCount?: number;
}

const withPendingProjects = (projects: ProjectWithStats[], userId: string): ProjectWithStats[] => {
  const byId = new Map(projects.map(project => [project.id, project]));
  for (const id of cloudSaveStatus.pendingProjectDeletionIds(userId)) byId.delete(id);
  for (const id of cloudSaveStatus.pendingProjectIds(userId)) {
    if (cloudSaveStatus.isProjectDeletionPending(userId, id)) continue;
    const local = mockDb.getProject(id, userId);
    if (local && (!local.user_id || local.user_id === userId)) {
      byId.set(id, { ...local, diagramCount: mockDb.getDiagrams(id, userId).length });
    }
  }
  return [...byId.values()];
};

export const projectService = {
  /**
   * Fetches all projects owned by the current user.
   * Pulls strictly user-owned rows from Supabase when configured.
   */
  getProjects: async (): Promise<ProjectWithStats[]> => {
    if (!isSupabaseConfigured()) {
      return mockDb.getProjects('guest').map(p => ({
        ...p,
        diagramCount: mockDb.getDiagrams(p.id, 'guest').length
      }));
    }

    mockDb.purgeLegacyUnscopedCache?.();
    const user = authService.getUserSync();
    if (!user) {
      return [];
    }

    try {
      await offlineSyncService.syncPending();

      // Explicitly filter by user_id so even admins or misconfigured policies never mix tenants
      const { data, error } = await supabase
        .from('projects')
        .select(`
          id,
          user_id,
          name,
          description,
          created_at,
          updated_at,
          diagrams(count)
        `)
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

      if (error) {
        console.warn('[projectService] getProjects notice:', error.message);
        return withPendingProjects(mockDb.getProjects(user.id).map(p => ({
          ...p,
          diagramCount: mockDb.getDiagrams(p.id, user.id).length
        })), user.id);
      }

      const ownedRows = (data || []).filter((p: any) => !p.user_id || p.user_id === user.id);

      const cloudProjects: ProjectWithStats[] = ownedRows.map((p: any) => ({
        id: p.id,
        user_id: user.id,
        name: p.name,
        description: p.description || '',
        created_at: p.created_at,
        updated_at: p.updated_at,
        diagramCount: Array.isArray(p.diagrams) && p.diagrams[0] ? p.diagrams[0].count : (p.diagrams?.count || 0)
      }));

      const keepPendingIds = new Set<string>(cloudSaveStatus.pendingProjectIds(user.id));
      for (const diagramId of cloudSaveStatus.pendingDiagramIds(user.id)) {
        const pendingDiag = mockDb.getDiagram(diagramId, user.id);
        if (pendingDiag?.project_id) keepPendingIds.add(pendingDiag.project_id);
      }
      const syncedForMirror = cloudProjects.filter(
        project =>
          !cloudSaveStatus.isProjectPending(user.id, project.id) &&
          !cloudSaveStatus.isProjectDeletionPending(user.id, project.id)
      );
      if (mockDb.syncUserProjects) {
        try {
          mockDb.syncUserProjects(user.id, syncedForMirror, keepPendingIds);
        } catch { /* Cloud data is still readable. */ }
      } else {
        for (const project of syncedForMirror) {
          try { mockDb.upsertProject(project, user.id); } catch { /* Cloud data is still readable. */ }
        }
      }
      return withPendingProjects(cloudProjects, user.id);
    } catch (err) {
      console.warn('[projectService] getProjects error, using user-scoped fallback:', err);
      return withPendingProjects(mockDb.getProjects(user.id).map(p => ({
        ...p,
        diagramCount: mockDb.getDiagrams(p.id, user.id).length
      })), user.id);
    }
  },

  /**
   * Fetches a single project by ID owned by the current user.
   */
  getProject: async (id: string): Promise<Project | null> => {
    if (!isSupabaseConfigured()) {
      return mockDb.getProject(id, 'guest') || null;
    }

    mockDb.purgeLegacyUnscopedCache?.();
    const user = authService.getUserSync();
    if (!user) {
      return null;
    }

    try {
      await offlineSyncService.syncPending();
      if (cloudSaveStatus.isProjectDeletionPending(user.id, id)) return null;
      if (cloudSaveStatus.isProjectPending(user.id, id)) {
        return mockDb.getProject(id, user.id) || null;
      }
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        return mockDb.getProject(id, user.id) || null;
      }

      if (!data || (data.user_id && data.user_id !== user.id)) {
        try { mockDb.deleteProject(id, user.id); } catch { }
        return null;
      }

      const project: Project = {
        id: data.id,
        user_id: user.id,
        name: data.name,
        description: data.description || '',
        created_at: data.created_at,
        updated_at: data.updated_at
      };
      try { mockDb.upsertProject(project, user.id); } catch { /* Cloud data is still readable. */ }
      return project;
    } catch {
      return mockDb.getProject(id, user.id) || null;
    }
  },

  /**
   * Creates a new project in Supabase.
   */
  createProject: async (name: string, description: string): Promise<Project> => {
    const user = authService.getUserSync();

    // Check project quota (exempting administrators and supporters)
    const settings = adminService.getSystemSettingsSync();
    const isAdmin = user?.role === 'admin';
    const isSupporter = !!user?.is_supporter;
    if (user && !isAdmin && !isSupporter && settings.max_projects_per_user > 0) {
      const existingProjects = await projectService.getProjects();
      if (existingProjects.length >= settings.max_projects_per_user) {
        throw new Error(
          `Project limit reached (${existingProjects.length}/${settings.max_projects_per_user}). Delete existing projects or support Diagrid to unlock unlimited workspaces.`
        );
      }
    }

    if (!isSupabaseConfigured()) {
      return mockDb.createProject(name, description, undefined, 'guest');
    }

    if (!user) {
      throw new Error('Authentication required to create a project.');
    }

    // One UUID is used by the browser and account, so a failed or uncertain
    // request can be retried without making a duplicate project.
    const now = new Date().toISOString();
    const project: Project = {
      id: crypto.randomUUID(),
      user_id: user.id,
      name: name.trim(),
      description: description.trim(),
      created_at: now,
      updated_at: now,
    };
    if (!cloudSaveStatus.markProjectPending(user.id, project.id)) {
      throw new Error('Could not prepare a safe account sync. Please try again.');
    }
    try {
      mockDb.upsertProject(project, user.id);
    } catch (error) {
      cloudSaveStatus.clearPendingProject(user.id, project.id);
      throw error;
    }
    await offlineSyncService.syncPending();
    if (!cloudSaveStatus.isProjectPending(user.id, project.id)) {
      void adminService.logActivity('created_project', name.trim(), user.email);
    }
    return project;
  },

  /**
   * Updates project details (name, description).
   */
  updateProject: async (id: string, updates: Partial<Project>): Promise<Project | null> => {
    if (!isSupabaseConfigured()) {
      return mockDb.updateProject(id, updates, 'guest') || null;
    }

    const user = authService.getUserSync();
    if (!user) {
      return null;
    }

    if (mockDb.getProject(id, user.id) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      if (!cloudSaveStatus.markProjectPending(user.id, id)) return null;
      const local = mockDb.updateProject(id, updates, user.id);
      if (!local) return null;
      await offlineSyncService.syncPending();
      return local;
    }

    try {
      const payload: Record<string, any> = {};
      if (updates.name !== undefined) payload.name = updates.name.trim();
      if (updates.description !== undefined) payload.description = updates.description.trim();

      const { data, error } = await supabase
        .from('projects')
        .update(payload)
        .eq('id', id)
        .eq('user_id', user.id)
        .select()
        .maybeSingle();

      if (error) {
        return mockDb.updateProject(id, updates, user.id) || null;
      }
      if (!data || (data.user_id && data.user_id !== user.id)) {
        return null;
      }

      mockDb.updateProject(id, updates, user.id);
      return {
        id: data.id,
        user_id: user.id,
        name: data.name,
        description: data.description || '',
        created_at: data.created_at,
        updated_at: data.updated_at
      };
    } catch {
      return mockDb.updateProject(id, updates, user.id) || null;
    }
  },

  /**
   * Deletes a project and all associated diagrams (cascades automatically).
   */
  deleteProject: async (id: string): Promise<boolean> => {
    if (!isSupabaseConfigured()) {
      mockDb.deleteProject(id, 'guest');
      return true;
    }

    const user = authService.getUserSync();
    if (!user) {
      return false;
    }

    if (!cloudSaveStatus.markProjectDeletion(user.id, id)) return false;
    const childIds = mockDb.getDiagrams(id, user.id).map(diagram => diagram.id);
    try {
      mockDb.deleteProject(id, user.id);
    } catch {
      cloudSaveStatus.clearProjectDeletion(user.id, id);
      return false;
    }
    cloudSaveStatus.clearPendingProject(user.id, id);
    for (const diagramId of childIds) cloudSaveStatus.clearPendingDiagram(user.id, diagramId);
    await offlineSyncService.syncPending();
    if (!cloudSaveStatus.isProjectDeletionPending(user.id, id)) {
      void adminService.logActivity('deleted_project', `Project ${id}`, user.email);
    }
    return true;
  },
};
