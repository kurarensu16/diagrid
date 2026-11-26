import { supabase, isSupabaseConfigured } from './supabase';
import { themeService } from './themeService';
import { cloudSaveStatus } from './cloudSaveStatus';
import { mockDb } from './mockDb';

export interface AuthUser {
  id: string;
  email: string;
  role: 'user' | 'admin';
  name?: string;
  avatar?: string;
  avatarType?: 'preset' | 'custom' | 'initials';
  presetAvatar?: string;
  bio?: string;
  theme?: 'blueprint' | 'dark' | 'light';
  gridStyle?: 'lines' | 'dots' | 'blank';
  snapToGrid?: boolean;
  isSupporter?: boolean;
  is_supporter?: boolean;
  status?: 'active' | 'suspended';
}

const STORAGE_KEY = 'diagrid_auth_user';

const authListeners: Set<(user: AuthUser | null) => void> = new Set();

const notifyAuthListeners = (user: AuthUser | null) => {
  authListeners.forEach((cb) => {
    try {
      cb(user);
    } catch { }
  });
};

const getStoredUser = (): AuthUser | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const cleanupPreviousUserCache = (previousUserId?: string | null) => {
  mockDb.purgeLegacyUnscopedCache?.();
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem('diagrid_clone_diagram');
    } catch { }
  }
  if (!previousUserId) return;
  const keepProjectIds = new Set<string>(cloudSaveStatus.pendingProjectIds(previousUserId));
  const keepDiagramIds = new Set<string>(cloudSaveStatus.pendingDiagramIds(previousUserId));
  for (const diagramId of keepDiagramIds) {
    const diagram = mockDb.getDiagram(diagramId, previousUserId);
    if (diagram?.project_id) keepProjectIds.add(diagram.project_id);
  }
  mockDb.clearMirroredCache?.(previousUserId, keepProjectIds, keepDiagramIds);
};

const setCachedUser = (user: AuthUser | null) => {
  const previousUserId = cachedUser?.id;
  cachedUser = user;
  mockDb.setActiveUser?.(user?.id ?? null);
  if (previousUserId && previousUserId !== user?.id) {
    cleanupPreviousUserCache(previousUserId);
  } else if (!user) {
    mockDb.purgeLegacyUnscopedCache?.();
  }
  if (user?.theme) {
    themeService.setTheme(user.theme);
  }
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch { }
  notifyAuthListeners(user);
};

// In-memory cache for synchronous render operations initialized from storage
let cachedUser: AuthUser | null = getStoredUser();
mockDb.setActiveUser?.(cachedUser?.id ?? null);
if (isSupabaseConfigured()) {
  mockDb.purgeLegacyUnscopedCache?.();
}
let isInitialized = false;
let pendingProfilePromise: Promise<AuthUser> | null = null;

/**
 * Fetches user profile from public.profiles table or builds fallback from session metadata.
 */
const getProviderAvatarUrl = (userMetadata?: Record<string, unknown>): string | undefined => {
  const avatarUrl = userMetadata?.avatar_url || userMetadata?.picture;
  return typeof avatarUrl === 'string' && avatarUrl.trim() ? avatarUrl.trim() : undefined;
};

const fetchProfile = async (
  userId: string,
  email: string,
  userMetadata?: Record<string, unknown>,
): Promise<AuthUser> => {
  if (pendingProfilePromise) {
    return pendingProfilePromise;
  }

  pendingProfilePromise = (async () => {
    try {
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (error || !profile) {
        const currentSavedTheme = cachedUser?.theme || themeService.getTheme() || 'blueprint';
        const fallbackUser: AuthUser = {
          id: userId,
          email,
          role: 'user',
          name: email.split('@')[0],
          avatarType: 'preset',
          presetAvatar: 'terminal',
          theme: currentSavedTheme,
          gridStyle: 'lines',
          snapToGrid: true,
          status: 'active',
        };
        setCachedUser(fallbackUser);
        return fallbackUser;
      }

      const resolvedRole: 'user' | 'admin' = profile.role === 'admin' ? 'admin' : 'user';

      const providerAvatarUrl = getProviderAvatarUrl(userMetadata);
      const shouldUseProviderAvatar = !profile.avatar_url && !!providerAvatarUrl;

      if (shouldUseProviderAvatar) {
        const { error: avatarSyncError } = await supabase
          .from('profiles')
          .update({ avatar_url: providerAvatarUrl, avatar_type: 'custom' })
          .eq('id', userId);

        if (avatarSyncError) {
          console.warn('[authService] Failed to sync OAuth avatar:', avatarSyncError.message);
        }
      }

      const resolvedUser: AuthUser = {
        id: profile.id,
        email: profile.email || email,
        role: resolvedRole,
        name: profile.name || email.split('@')[0],
        avatar: profile.avatar_url || providerAvatarUrl,
        avatarType: shouldUseProviderAvatar ? 'custom' : (profile.avatar_type || 'preset'),
        presetAvatar: resolvedRole === 'admin' && (!profile.preset_avatar || profile.preset_avatar === 'terminal') ? 'shield' : (profile.preset_avatar || 'terminal'),
        bio: profile.bio,
        theme: profile.theme || cachedUser?.theme || themeService.getTheme() || 'blueprint',
        gridStyle: profile.grid_style || 'lines',
        snapToGrid: profile.snap_to_grid ?? true,
        isSupporter: !!profile.is_supporter,
        is_supporter: !!profile.is_supporter,
        status: (profile.status as 'active' | 'suspended') || 'active',
      };

      setCachedUser(resolvedUser);
      return resolvedUser;
    } catch {
      const currentSavedTheme = cachedUser?.theme || themeService.getTheme() || 'blueprint';
      const fallbackUser: AuthUser = {
        id: userId,
        email,
        role: 'user',
        name: email.split('@')[0],
        avatarType: 'preset',
        presetAvatar: 'terminal',
        theme: currentSavedTheme,
        gridStyle: 'lines',
        snapToGrid: true,
      };
      setCachedUser(fallbackUser);
      return fallbackUser;
    } finally {
      pendingProfilePromise = null;
    }
  })();

  return pendingProfilePromise;
};

export const authService = {
  isConfigured: (): boolean => isSupabaseConfigured(),

  getUserSync: (): AuthUser | null => {
    return cachedUser;
  },

  getUser: async (): Promise<AuthUser | null> => {
    if (!isSupabaseConfigured()) {
      return null;
    }

    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || !session?.user) {
        setCachedUser(null);
        return null;
      }
      const user = await fetchProfile(session.user.id, session.user.email || '', session.user.user_metadata);
      setCachedUser(user);
      return user;
    } catch {
      setCachedUser(null);
      return null;
    }
  },

  signIn: async (email: string, password?: string): Promise<{ user: AuthUser | null; error?: string }> => {
    if (!isSupabaseConfigured()) {
      return {
        user: null,
        error: 'Supabase is not configured. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
      };
    }

    if (!password) {
      return { user: null, error: 'Password is required' };
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return { user: null, error: error.message };
    }

    const user = await fetchProfile(data.user.id, data.user.email || email);
    if (user.status === 'suspended') {
      await supabase.auth.signOut();
      setCachedUser(null);
      return { user: null, error: 'This developer account has been deactivated or archived by an administrator. Please contact support.' };
    }
    setCachedUser(user);

    // Record telemetry through the actor-bound RPC. Direct audit-table inserts
    // are intentionally revoked for browser roles.
    if (user && isSupabaseConfigured()) {
      Promise.resolve(
        supabase.rpc('log_user_activity', {
          activity_action: 'signed_in',
          activity_target: 'Dashboard session established',
        })
      ).catch(() => {});
    }

    return { user };
  },

  signUp: async (email: string, password: string, name?: string): Promise<{ user: AuthUser | null; error?: string }> => {
    if (!isSupabaseConfigured()) {
      return {
        user: null,
        error: 'Supabase is not configured. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
      };
    }

    const redirectUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/dashboard`
      : 'http://localhost:5173/dashboard';

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          name: name?.trim() || email.split('@')[0],
        },
      },
    });

    if (error) {
      return { user: null, error: error.message };
    }

    if (!data.user) {
      return { user: null, error: 'Registration failed' };
    }

    if (data.session) {
      const user = await fetchProfile(data.user.id, data.user.email || email);
      setCachedUser(user);
      return { user };
    }

    return {
      user: null,
      error: 'Account created! Please check your email inbox to confirm your registration.',
    };
  },

  signInWithOAuth: async (provider: 'google' | 'github'): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return {
        error: 'Supabase is not configured. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
      };
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/dashboard`,
      },
    });

    if (error) return { error: error.message };
    return {};
  },

  signOut: async (): Promise<void> => {
    // Clear the local cache first so every subscribed view updates immediately,
    // even if the remote Supabase sign-out takes time or fails.
    setCachedUser(null);
    if (isSupabaseConfigured()) {
      await supabase.auth.signOut();
    }
  },

  updateProfile: async (updates: Partial<AuthUser>): Promise<{ user: AuthUser | null; error?: string }> => {
    const active = cachedUser || {
      id: 'usr-default',
      email: 'user@diagrid.dev',
      role: 'user',
    };

    const updated = { ...active, ...updates };
    setCachedUser(updated);

    if (updates.theme) {
      themeService.setTheme(updates.theme);
    }

    if (!isSupabaseConfigured()) {
      return { user: updated };
    }

    const payload: Record<string, any> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.bio !== undefined) payload.bio = updates.bio;
    if (updates.theme !== undefined) payload.theme = updates.theme;
    if (updates.gridStyle !== undefined) payload.grid_style = updates.gridStyle;
    if (updates.snapToGrid !== undefined) payload.snap_to_grid = updates.snapToGrid;
    if (updates.avatarType !== undefined) payload.avatar_type = updates.avatarType;
    if (updates.presetAvatar !== undefined) payload.preset_avatar = updates.presetAvatar;
    if (updates.avatar !== undefined) payload.avatar_url = updates.avatar;

    const { error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', active.id);

    if (error) {
      console.warn('[authService] Failed to sync profile to Supabase:', error.message);
      return { user: updated, error: error.message };
    }

    return { user: updated };
  },

  resetPassword: async (email: string): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return {
        error: 'Supabase is not configured. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
      };
    }

    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });

    if (error) return { error: error.message };
    return {};
  },

  updatePassword: async (password: string): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return {
        error: 'Supabase is not configured. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.',
      };
    }

    const { error } = await supabase.auth.updateUser({
      password: password.trim(),
    });

    if (error) return { error: error.message };
    return {};
  },

  onAuthStateChange: (callback: (user: AuthUser | null) => void): (() => void) => {
    authListeners.add(callback);

    if (!isSupabaseConfigured()) {
      return () => {
        authListeners.delete(callback);
      };
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session?.user) {
        const user = await fetchProfile(session.user.id, session.user.email || '', session.user.user_metadata);
        setCachedUser(user);
        callback(user);
      } else {
        setCachedUser(null);
        callback(null);
      }
    });

    return () => {
      authListeners.delete(callback);
      subscription.unsubscribe();
    };
  },
};

// Initialize session state on app load
if (!isInitialized && typeof window !== 'undefined') {
  isInitialized = true;
  authService.getUser().catch(() => { });
}
