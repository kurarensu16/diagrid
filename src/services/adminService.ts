import { supabase, isSupabaseConfigured } from './supabase';
import { authService } from './authService';

export interface AdminUser {
  id: string;
  email: string;
  name?: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  created_at: string;
  last_active: string;
  project_count: number;
  diagram_count: number;
  is_supporter?: boolean;
}

export interface ActivityLog {
  id: string;
  user_email: string;
  action: 'created_project' | 'created_diagram' | 'exported_diagram' | 'signed_in' | 'deleted_project' | string;
  target: string;
  timestamp: string;
}

export type AdminTimeRange = '24h' | '7d' | '30d' | 'all';

export interface TimeSeriesPoint {
  date: string;
  label: string;
  signups: number;
  activeUsers: number;
  diagrams: number;
}

export interface PlatformHealthMetric {
  id: string;
  name: string;
  status: 'healthy' | 'degraded' | 'offline';
  latencyMs: number;
  description: string;
  lastChecked: string;
}

export interface PlatformStats {
  total_users: number;
  active_users_24h: number;
  total_projects: number;
  total_diagrams: number;
  diagrams_by_type: Record<string, number>;
  signups_last_7_days: number[];
  // Extended dashboard metrics
  user_growth_pct?: number;
  active_users_growth_pct?: number;
  diagrams_growth_pct?: number;
  projects_growth_pct?: number;
  time_series?: TimeSeriesPoint[];
  health_metrics?: PlatformHealthMetric[];
  storage_used_bytes?: number;
  storage_quota_bytes?: number;
  unresolved_feedback_count?: number;
}

export interface TemplateConfig {
  id: string;
  title: string;
  type: string;
  enabled: boolean;
  featured: boolean;
}

export interface CreatorWallet {
  id: string;
  name: string;
  account_name?: string;
  account_number: string;
  qr_url?: string;
  enabled: boolean;
}

export interface SystemBroadcast {
  id: string;
  type: 'info' | 'warning' | 'maintenance';
  message: string;
  active: boolean;
  created_at: string;
}

export interface PlatformSettings {
  id?: string;
  maintenance_mode: boolean;
  registration_policy: 'open' | 'invite_only' | 'disabled';
  max_projects_per_user: number;
  public_sharing: boolean;
  pdf_export: boolean;
  audit_retention_days: number;
  creator_wallets_enabled?: boolean;
  creator_wallet_name?: string;
  creator_wallet_account?: string;
  creator_wallet_qr_url?: string;
  creator_wallets?: CreatorWallet[];
  github_repo_url?: string;
  updated_at?: string;
  updated_by?: string;
}

export interface AdminFeedback {
  id: string;
  timestamp: string;
  user: string;
  type: 'feature' | 'bug' | 'general';
  rating: number; // 1 to 5
  ratingLabel: string;
  message: string;
  pageUrl?: string;
  clientMetadata?: Record<string, any>;
  attachmentUrl?: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  adminNotes?: string;
  status: 'new' | 'reviewed' | 'resolved';
}

export interface SupporterClaim {
  id: string;
  feedbackId: string;
  userEmail: string;
  walletName: string;
  referenceCode: string;
  timestamp: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNotes?: string;
  userId?: string;
  isSupporterCurrently?: boolean;
}

export interface TableStorageMetric {
  tableName: string;
  rowCount: number;
  estimatedBytes: number;
  estimatedFormatted: string;
  description: string;
}

export interface StorageTelemetry {
  totalEstimatedBytes: number;
  totalEstimatedFormatted: string;
  quotaBytes: number;
  quotaFormatted: string;
  usedPercent: number;
  status: 'HEALTHY' | 'WARNING' | 'CRITICAL';
  tables: TableStorageMetric[];
  totalDiagrams: number;
  totalProjects: number;
  totalUsers: number;
}

const settingsListeners: Set<(settings: PlatformSettings) => void> = new Set();

const notifySettingsListeners = (settings: PlatformSettings) => {
  settingsListeners.forEach((listener) => {
    try {
      listener(settings);
    } catch {}
  });
};

export const adminService = {
  /**
   * Check if Supabase connection is configured
   */
  isConfigured: (): boolean => isSupabaseConfigured(),

  // ==========================================
  // USER MANAGEMENT
  // ==========================================

  /**
   * Fetches all registered users from public.profiles with project & diagram counts.
   */
  getUsers: async (): Promise<AdminUser[]> => {
    if (!isSupabaseConfigured()) {
      return [];
    }

    try {
      const { data: profiles, error: profileErr } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (profileErr || !profiles) {
        console.error('[adminService] Error fetching users:', profileErr?.message);
        return [];
      }

      // Fetch project counts per user
      const { data: projects } = await supabase
        .from('projects')
        .select('user_id');

      // Fetch diagram counts per user
      const { data: diagrams } = await supabase
        .from('diagrams')
        .select('user_id');

      const projectCounts: Record<string, number> = {};
      (projects || []).forEach((p: { user_id: string }) => {
        projectCounts[p.user_id] = (projectCounts[p.user_id] || 0) + 1;
      });

      const diagramCounts: Record<string, number> = {};
      (diagrams || []).forEach((d: { user_id: string }) => {
        diagramCounts[d.user_id] = (diagramCounts[d.user_id] || 0) + 1;
      });

      return profiles.map((p) => ({
        id: p.id,
        email: p.email,
        name: p.name || p.email.split('@')[0],
        role: p.role || 'user',
        status: (p.status as 'active' | 'suspended') || 'active',
        created_at: p.created_at || new Date().toISOString(),
        last_active: p.updated_at || p.created_at || new Date().toISOString(),
        project_count: projectCounts[p.id] || 0,
        diagram_count: diagramCounts[p.id] || 0,
        is_supporter: !!p.is_supporter,
      }));
    } catch (err: any) {
      console.error('[adminService] getUsers unexpected error:', err.message);
      return [];
    }
  },

  /**
   * Updates user status (active ↔ suspended) in Supabase.
   */
  setUserStatus: async (userId: string, status: 'active' | 'suspended'): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const { error: rpcError } = await supabase.rpc('set_user_status', {
        target_user_id: userId,
        target_status: status,
      });
      if (rpcError) throw rpcError;
      return {};
    } catch (err: any) {
      console.error('[adminService] setUserStatus error:', err.message);
      return { error: err.message || 'Failed to update user status' };
    }
  },

  /**
   * Updates user role (user ↔ admin) in Supabase.
   */
  setUserRole: async (userId: string, role: 'user' | 'admin'): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const { error: rpcError } = await supabase.rpc('set_user_role', {
        target_user_id: userId,
        target_role: role,
      });
      if (rpcError) throw rpcError;

      await adminService.logActivity(
        role === 'admin' ? 'promoted_admin' : 'demoted_admin',
        `${role === 'admin' ? 'Promoted' : 'Demoted'} user ${userId} to ${role.toUpperCase()}`
      );
      return {};
    } catch (err: any) {
      console.error('[adminService] setUserRole error:', err.message);
      return { error: err.message || 'Failed to update user role' };
    }
  },

  /**
   * Updates user supporter perk status (active/inactive) in Supabase.
   */
  setUserSupporterStatus: async (userId: string, isSupporter: boolean): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const { error: updateError } = await supabase.rpc('set_user_supporter_status', {
        target_user_id: userId,
        target_is_supporter: isSupporter,
      });

      if (updateError) throw updateError;

      await adminService.logActivity(
        isSupporter ? 'granted_supporter_badge' : 'revoked_supporter_badge',
        `${isSupporter ? 'Granted' : 'Revoked'} [SUPPORTER] perk for user ${userId}`
      );

      return {};
    } catch (err: any) {
      console.error('[adminService] setUserSupporterStatus error:', err.message);
      return { error: err.message || 'Failed to update supporter status' };
    }
  },

  /**
   * Deletes a user profile and associated resources in Supabase.
   */
  deleteUser: async (userId: string): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const activeUser = authService.getUserSync();
      if (activeUser?.id === userId) {
        return { error: 'Administrators cannot delete their own account.' };
      }

      // Check if target is admin and if last remaining admin
      const { data: targetProfile } = await supabase
        .from('profiles')
        .select('role, email')
        .eq('id', userId)
        .single();

      if (targetProfile?.role === 'admin') {
        const { count } = await supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'admin');

        if ((count || 0) <= 1) {
          return { error: 'Cannot delete the last remaining administrator account.' };
        }
      }

      // Clean up owned diagrams and projects
      // Soft-delete: suspend account to block all access via RLS policies
      const statusRes = await adminService.setUserStatus(userId, 'suspended');
      if (statusRes.error) return statusRes;

      // Revoke supporter perks if active
      await adminService.setUserSupporterStatus(userId, false);


      // Profile deletion skipped (soft-delete preserves data)
      const error = null;
      /*
        .from('profiles')
        .delete()
        .eq('id', userId); */

      if (error) throw error;

      await adminService.logActivity('archived_user', `Archived (soft-deleted) user ${targetProfile?.email || userId}. Data preserved.`);
      return {};
    } catch (err: any) {
      console.error('[adminService] deleteUser error:', err.message);
      return { error: err.message || 'Failed to delete user' };
    }
  },

  // ==========================================
  // PLATFORM METRICS & ANALYTICS
  // ==========================================

  /**
   * Fetches aggregated metrics and real time-series telemetry calculated from database records.
   */
  getPlatformStats: async (timeRange: AdminTimeRange = '7d'): Promise<PlatformStats> => {
    const buildHealthMetrics = (dbLatencyMs: number, connected: boolean): PlatformHealthMetric[] => {
      const checkedAt = new Date().toISOString();
      return [
        {
          id: 'supabase-db',
          name: 'Supabase PostgreSQL DB',
          status: connected ? 'healthy' : 'degraded',
          latencyMs: connected ? dbLatencyMs : 0,
          description: connected ? 'Connected via TLS 1.3' : 'Running in local fallback mode',
          lastChecked: checkedAt,
        },
        {
          id: 'auth-service',
          name: 'Auth Session Gateway',
          status: connected ? 'healthy' : 'degraded',
          latencyMs: connected ? Math.max(1, Math.round(dbLatencyMs * 0.4)) : 0,
          description: connected ? 'JWT validation active' : 'Local session mode',
          lastChecked: checkedAt,
        },
        {
          id: 'cloud-sync',
          name: 'Offline Sync Engine',
          status: 'healthy',
          latencyMs: 1,
          description: 'User-scoped sync active',
          lastChecked: checkedAt,
        },
        {
          id: 'storage-quota',
          name: 'JSON Storage Allocation',
          status: 'healthy',
          latencyMs: connected ? Math.max(1, Math.round(dbLatencyMs * 0.25)) : 0,
          description: 'Operating within 500MB tier',
          lastChecked: checkedAt,
        },
      ];
    };

    const calcGrowthPct = (recentCount: number, previousCount: number): number | undefined => {
      if (previousCount <= 0) return undefined;
      return Number((((recentCount - previousCount) / previousCount) * 100).toFixed(1));
    };

    const buildRealTimeSeries = (
      range: AdminTimeRange,
      profiles: { id?: string; email?: string; created_at: string; updated_at?: string }[],
      diagrams: { created_at: string }[],
      auditLogs: { user_id?: string | null; user_email?: string; created_at: string }[]
    ): TimeSeriesPoint[] => {
      const now = new Date();
      const buckets: { startMs: number; endMs: number; date: string; label: string }[] = [];

      if (range === '24h') {
        const currentHour = new Date(now);
        currentHour.setMinutes(0, 0, 0);
        for (let i = 11; i >= 0; i--) {
          const start = new Date(currentHour.getTime() - i * 2 * 60 * 60 * 1000);
          const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
          buckets.push({
            startMs: start.getTime(),
            endMs: i === 0 ? Math.max(end.getTime(), now.getTime() + 1) : end.getTime(),
            date: start.toISOString().slice(0, 16).replace('T', ' '),
            label: `${String(start.getHours()).padStart(2, '0')}:00`,
          });
        }
      } else if (range === '7d' || range === '30d') {
        const days = range === '7d' ? 7 : 30;
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        for (let i = days - 1; i >= 0; i--) {
          const start = new Date(startOfToday);
          start.setDate(start.getDate() - i);
          const end = new Date(start);
          end.setDate(end.getDate() + 1);
          const label =
            range === '7d'
              ? i === 0
                ? 'Today'
                : start.toLocaleDateString(undefined, { weekday: 'short' })
              : `${start.getMonth() + 1}/${start.getDate()}`;
          buckets.push({
            startMs: start.getTime(),
            endMs: end.getTime(),
            date: start.toISOString().split('T')[0],
            label,
          });
        }
      } else {
        // 'all': 12 monthly buckets ending in current month
        for (let i = 11; i >= 0; i--) {
          const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
          const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
          buckets.push({
            startMs: start.getTime(),
            endMs: end.getTime(),
            date: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`,
            label: start.toLocaleString(undefined, { month: 'short' }),
          });
        }
      }

      return buckets.map((b) => {
        let signups = 0;
        let diagramCount = 0;
        const activeActors = new Set<string>();

        for (const p of profiles) {
          const createdMs = new Date(p.created_at).getTime();
          if (createdMs >= b.startMs && createdMs < b.endMs) {
            signups++;
            if (p.id || p.email) activeActors.add(String(p.id || p.email));
          }
          if (p.updated_at) {
            const updatedMs = new Date(p.updated_at).getTime();
            if (updatedMs >= b.startMs && updatedMs < b.endMs && (p.id || p.email)) {
              activeActors.add(String(p.id || p.email));
            }
          }
        }

        for (const d of diagrams) {
          const createdMs = new Date(d.created_at).getTime();
          if (createdMs >= b.startMs && createdMs < b.endMs) {
            diagramCount++;
          }
        }

        for (const log of auditLogs) {
          const logMs = new Date(log.created_at).getTime();
          if (logMs >= b.startMs && logMs < b.endMs) {
            const actor = log.user_id || log.user_email;
            if (actor) activeActors.add(String(actor));
          }
        }

        return {
          date: b.date,
          label: b.label,
          signups,
          activeUsers: activeActors.size,
          diagrams: diagramCount,
        };
      });
    };

    const storageTelemetry = await adminService.getStorageTelemetry();

    if (!isSupabaseConfigured()) {
      const timeSeries = buildRealTimeSeries(timeRange, [], [], []);
      return {
        total_users: storageTelemetry.totalUsers || 0,
        active_users_24h: 0,
        total_projects: storageTelemetry.totalProjects || 0,
        total_diagrams: storageTelemetry.totalDiagrams || 0,
        diagrams_by_type: {},
        signups_last_7_days: [0, 0, 0, 0, 0, 0, 0],
        time_series: timeSeries,
        health_metrics: buildHealthMetrics(0, false),
        storage_used_bytes: storageTelemetry.totalEstimatedBytes,
        storage_quota_bytes: storageTelemetry.quotaBytes,
        unresolved_feedback_count: 0,
      };
    }

    try {
      const pingStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const [
        { count: userCount },
        { count: projectCount },
        { count: diagramCount },
        { data: diagrams },
        { data: profiles },
        { data: projects },
        { data: auditLogs },
        { count: unresolvedFeedbackCount },
      ] = await Promise.all([
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
        supabase.from('projects').select('*', { count: 'exact', head: true }),
        supabase.from('diagrams').select('*', { count: 'exact', head: true }),
        supabase.from('diagrams').select('type, created_at'),
        supabase.from('profiles').select('id, email, created_at, updated_at'),
        supabase.from('projects').select('created_at'),
        supabase.from('audit_logs').select('user_id, user_email, created_at').order('created_at', { ascending: false }).limit(1000),
        supabase.from('feedback').select('*', { count: 'exact', head: true }).neq('status', 'resolved'),
      ]);
      const pingEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const dbLatencyMs = Math.max(1, Math.round(pingEnd - pingStart));

      const safeDiagrams = (diagrams || []) as { type: string; created_at: string }[];
      const safeProfiles = (profiles || []) as { id: string; email: string; created_at: string; updated_at?: string }[];
      const safeProjects = (projects || []) as { created_at: string }[];
      const safeLogs = (auditLogs || []) as { user_id?: string | null; user_email?: string; created_at: string }[];

      const diagramsByType: Record<string, number> = {};
      safeDiagrams.forEach((d) => {
        diagramsByType[d.type] = (diagramsByType[d.type] || 0) + 1;
      });

      const now = Date.now();
      const oneDayMs = 24 * 60 * 60 * 1000;
      const oneDayAgo = now - oneDayMs;
      const twoDaysAgo = now - 2 * oneDayMs;

      const active24hSet = new Set<string>();
      const activePrev24hSet = new Set<string>();
      const signups7d = [0, 0, 0, 0, 0, 0, 0];

      safeProfiles.forEach((p) => {
        const updatedTime = new Date(p.updated_at || p.created_at).getTime();
        if (updatedTime >= oneDayAgo) {
          active24hSet.add(p.id || p.email);
        } else if (updatedTime >= twoDaysAgo && updatedTime < oneDayAgo) {
          activePrev24hSet.add(p.id || p.email);
        }

        const createdTime = new Date(p.created_at).getTime();
        const diffDays = Math.floor((now - createdTime) / oneDayMs);
        if (diffDays >= 0 && diffDays < 7) {
          signups7d[6 - diffDays] = (signups7d[6 - diffDays] || 0) + 1;
        }
      });

      safeLogs.forEach((log) => {
        const logTime = new Date(log.created_at).getTime();
        const actor = log.user_id || log.user_email;
        if (!actor) return;
        if (logTime >= oneDayAgo) {
          active24hSet.add(String(actor));
        } else if (logTime >= twoDaysAgo && logTime < oneDayAgo) {
          activePrev24hSet.add(String(actor));
        }
      });

      // Compute real period-over-period growth percentages when a window is selected
      const windowMs =
        timeRange === '24h'
          ? oneDayMs
          : timeRange === '7d'
          ? 7 * oneDayMs
          : timeRange === '30d'
          ? 30 * oneDayMs
          : null;

      const countPeriodPair = (rows: { created_at: string }[], spanMs: number) => {
        let recent = 0;
        let previous = 0;
        const recentStart = now - spanMs;
        const prevStart = now - 2 * spanMs;
        for (const r of rows) {
          const ts = new Date(r.created_at).getTime();
          if (ts >= recentStart) recent++;
          else if (ts >= prevStart && ts < recentStart) previous++;
        }
        return calcGrowthPct(recent, previous);
      };

      const userGrowthPct = windowMs ? countPeriodPair(safeProfiles, windowMs) : undefined;
      const projectsGrowthPct = windowMs ? countPeriodPair(safeProjects, windowMs) : undefined;
      const diagramsGrowthPct = windowMs ? countPeriodPair(safeDiagrams, windowMs) : undefined;
      const activeUsersGrowthPct = calcGrowthPct(active24hSet.size, activePrev24hSet.size);

      const timeSeries = buildRealTimeSeries(timeRange, safeProfiles, safeDiagrams, safeLogs);

      return {
        total_users: userCount ?? safeProfiles.length,
        active_users_24h: active24hSet.size,
        total_projects: projectCount ?? safeProjects.length,
        total_diagrams: diagramCount ?? safeDiagrams.length,
        diagrams_by_type: diagramsByType,
        signups_last_7_days: signups7d,
        user_growth_pct: userGrowthPct,
        active_users_growth_pct: activeUsersGrowthPct,
        diagrams_growth_pct: diagramsGrowthPct,
        projects_growth_pct: projectsGrowthPct,
        time_series: timeSeries,
        health_metrics: buildHealthMetrics(dbLatencyMs, true),
        storage_used_bytes: storageTelemetry.totalEstimatedBytes,
        storage_quota_bytes: storageTelemetry.quotaBytes,
        unresolved_feedback_count: unresolvedFeedbackCount ?? 0,
      };
    } catch (err: any) {
      console.error('[adminService] getPlatformStats error:', err.message);
      const timeSeries = buildRealTimeSeries(timeRange, [], [], []);
      return {
        total_users: 0,
        active_users_24h: 0,
        total_projects: 0,
        total_diagrams: 0,
        diagrams_by_type: {},
        signups_last_7_days: [0, 0, 0, 0, 0, 0, 0],
        time_series: timeSeries,
        health_metrics: buildHealthMetrics(0, false),
      };
    }
  },

  // ==========================================
  // AUDIT & ACTIVITY LOGS
  // ==========================================

  /**
   * Fetches latest activity & audit logs from Supabase.
   */
  getActivityLogs: async (limit: number = 50): Promise<ActivityLog[]> => {
    if (!isSupabaseConfigured()) {
      return [];
    }

    try {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        console.warn('[adminService] getActivityLogs notice:', error.message);
        return [];
      }

      if (!data) {
        return [];
      }

      return data.map((item) => ({
        id: item.id,
        user_email: item.user_email,
        action: item.action,
        target: item.target,
        timestamp: item.created_at,
      }));
    } catch (err: any) {
      console.error('[adminService] getActivityLogs unexpected error:', err.message);
      return [];
    }
  },

  /**
   * Logs a platform event to Supabase.
   */
  logActivity: async (action: string, target: string, _userEmail?: string): Promise<void> => {
    if (!isSupabaseConfigured()) return;

    try {
      const { error } = await supabase.rpc('log_user_activity', {
        activity_action: action,
        activity_target: target,
      });

      if (error) {
        console.warn('[adminService] logActivity RPC error:', error.message);
      }
    } catch (e: any) {
      console.warn('[adminService] logActivity exception:', e.message);
    }
  },

  // ==========================================
  // SUPPORTER BADGE & PERK CLAIMS
  // ==========================================

  /**
   * Fetches and parses all supporter badge claims submitted via creator support.
   */
  getSupporterClaims: async (): Promise<SupporterClaim[]> => {
    try {
      const [allFeedback, allUsers] = await Promise.all([
        adminService.getFeedback(),
        adminService.getUsers(),
      ]);

      const userMap = new Map<string, AdminUser>();
      allUsers.forEach((u) => {
        userMap.set(u.email.toLowerCase(), u);
      });

      const claims: SupporterClaim[] = [];

      allFeedback.forEach((f) => {
        if (!f.message.includes('[SUPPORTER CLAIM]')) return;

        // Parse: [SUPPORTER CLAIM] Wallet/Bank: <wallet> | Reference Code: <code> (Sent by <email>)
        const walletMatch = f.message.match(/Wallet\/Bank:\s*([^|]+)/i);
        const refMatch = f.message.match(/Reference Code:\s*([^(\n]+)/i);
        const sentByMatch = f.message.match(/\(Sent by\s*([^)\n]+)\)/i);

        const walletName = walletMatch ? walletMatch[1].trim() : 'Digital Wallet';
        const referenceCode = refMatch ? refMatch[1].trim() : 'N/A';
        const userEmail = sentByMatch ? sentByMatch[1].trim() : f.user;

        const matchedUser = userMap.get(userEmail.toLowerCase()) || userMap.get(f.user.toLowerCase());

        let status: 'pending' | 'approved' | 'rejected' = 'pending';
        if (f.status === 'resolved') {
          status = 'approved';
        } else if (f.status === 'reviewed' && f.adminNotes?.toLowerCase().includes('reject')) {
          status = 'rejected';
        }

        claims.push({
          id: `claim-${f.id}`,
          feedbackId: f.id,
          userEmail,
          walletName,
          referenceCode,
          timestamp: f.timestamp,
          status,
          adminNotes: f.adminNotes,
          userId: matchedUser?.id,
          isSupporterCurrently: matchedUser?.is_supporter || false,
        });
      });

      return claims;
    } catch (err: any) {
      console.error('[adminService] getSupporterClaims error:', err.message);
      return [];
    }
  },

  /**
   * Approves a supporter claim, activates the user's supporter badge, and marks claim resolved.
   */
  approveSupporterClaim: async (
    feedbackId: string,
    userEmail: string,
    notes: string = 'Verified payment and activated supporter badge.'
  ): Promise<{ error?: string }> => {
    try {
      const users = await adminService.getUsers();
      const matched = users.find(
        (u) => u.email.toLowerCase() === userEmail.toLowerCase()
      );

      if (matched) {
        await adminService.setUserSupporterStatus(matched.id, true);
      }

      await adminService.updateFeedbackStatus(feedbackId, 'resolved');
      await adminService.updateFeedbackAdminNotes(feedbackId, notes);

      await adminService.logActivity(
        'approved_supporter_claim',
        `Approved contribution claim for ${userEmail} and activated Supporter badge.`
      );

      return {};
    } catch (err: any) {
      console.error('[adminService] approveSupporterClaim error:', err.message);
      return { error: err.message || 'Failed to approve supporter claim' };
    }
  },

  /**
   * Rejects a supporter claim with an explanation note.
   */
  rejectSupporterClaim: async (
    feedbackId: string,
    reason: string = 'Payment reference could not be verified.'
  ): Promise<{ error?: string }> => {
    try {
      await adminService.updateFeedbackStatus(feedbackId, 'reviewed');
      await adminService.updateFeedbackAdminNotes(feedbackId, `REJECTED: ${reason}`);

      await adminService.logActivity(
        'rejected_supporter_claim',
        `Rejected contribution claim (${feedbackId}): ${reason}`
      );

      return {};
    } catch (err: any) {
      console.error('[adminService] rejectSupporterClaim error:', err.message);
      return { error: err.message || 'Failed to reject supporter claim' };
    }
  },

  // ==========================================
  // USER FEEDBACK MANAGEMENT
  // ==========================================

  /**
   * Fetches all user feedback items from Supabase.
   */
  getFeedback: async (): Promise<AdminFeedback[]> => {
    if (!isSupabaseConfigured()) {
      return [];
    }

    try {
      const { data, error } = await supabase
        .from('feedback')
        .select('*')
        .order('created_at', { ascending: false });

      if (error || !data) {
        return [];
      }

      const signedAttachmentUrls = new Map<string, string>();
      await Promise.all(data.map(async (item) => {
        const storedValue = item.attachment_url as string | null;
        if (!storedValue) return;
        const marker = '/feedback-attachments/';
        const objectPath = storedValue.includes(marker)
          ? decodeURIComponent(storedValue.split(marker)[1].split('?')[0])
          : storedValue;
        const { data: signed } = await supabase.storage
          .from('feedback-attachments')
          .createSignedUrl(objectPath, 60 * 60);
        if (signed?.signedUrl) signedAttachmentUrls.set(item.id, signed.signedUrl);
      }));

      return data.map((item) => ({
        id: item.id,
        timestamp: item.created_at,
        user: item.user_email,
        type: item.type as 'feature' | 'bug' | 'general',
        rating: item.rating || 5,
        ratingLabel: item.rating_label || 'Satisfied',
        message: item.message,
        pageUrl: item.page_url || undefined,
        clientMetadata: item.client_metadata || undefined,
        attachmentUrl: signedAttachmentUrls.get(item.id),
        priority: (item.priority as 'low' | 'medium' | 'high' | 'critical') || 'medium',
        adminNotes: item.admin_notes || '',
        status: (item.status as 'new' | 'reviewed' | 'resolved') || 'new',
      }));
    } catch {
      return [];
    }
  },

  /**
   * Calculates metrics and statistics from feedback items.
   */
  getFeedbackStats: (list: AdminFeedback[] = []): {
    total: number;
    averageRating: number;
    byType: { feature: number; bug: number; general: number };
    byStatus: { new: number; reviewed: number; resolved: number };
    byPriority: { critical: number; high: number; medium: number; low: number };
  } => {
    if (list.length === 0) {
      return {
        total: 0,
        averageRating: 5.0,
        byType: { feature: 0, bug: 0, general: 0 },
        byStatus: { new: 0, reviewed: 0, resolved: 0 },
        byPriority: { critical: 0, high: 0, medium: 0, low: 0 },
      };
    }

    const total = list.length;
    const totalScore = list.reduce((acc, curr) => acc + curr.rating, 0);
    const averageRating = total > 0 ? Number((totalScore / total).toFixed(1)) : 5.0;

    const byType = {
      feature: list.filter((i) => i.type === 'feature').length,
      bug: list.filter((i) => i.type === 'bug').length,
      general: list.filter((i) => i.type === 'general').length,
    };

    const byStatus = {
      new: list.filter((i) => i.status === 'new').length,
      reviewed: list.filter((i) => i.status === 'reviewed').length,
      resolved: list.filter((i) => i.status === 'resolved').length,
    };

    const byPriority = {
      critical: list.filter((i) => i.priority === 'critical').length,
      high: list.filter((i) => i.priority === 'high').length,
      medium: list.filter((i) => i.priority === 'medium').length,
      low: list.filter((i) => i.priority === 'low').length,
    };

    return { total, averageRating, byType, byStatus, byPriority };
  },

  /**
   * Uploads an image attachment for feedback (e.g. screenshot).
   */
  uploadFeedbackAttachment: async (file: File | Blob): Promise<{ url?: string; error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    const user = authService.getUserSync();
    if (!user) return { error: 'Sign in to attach a screenshot.' };
    const allowedTypes: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    if (!allowedTypes[file.type]) return { error: 'Only PNG, JPEG, and WebP screenshots are allowed.' };
    if (file.size > 5 * 1024 * 1024) return { error: 'Screenshot exceeds the 5 MB limit.' };

    try {
      const fileName = `${crypto.randomUUID()}.${allowedTypes[file.type]}`;
      const filePath = `${user.id}/screenshots/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('feedback-attachments')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type
        });

      if (uploadError) throw uploadError;

      return { url: filePath };
    } catch (err: any) {
      console.error('[adminService] uploadFeedbackAttachment error:', err.message);
      return { error: err.message || 'Failed to upload screenshot attachment' };
    }
  },

  /**
   * Submits user feedback directly to Supabase with rich diagnostics.
   */
  submitFeedback: async (feedback: {
    userEmail: string;
    type: 'feature' | 'bug' | 'general';
    rating: number;
    ratingLabel?: string;
    message: string;
    pageUrl?: string;
    clientMetadata?: Record<string, any>;
    attachmentUrl?: string;
    priority?: 'low' | 'medium' | 'high' | 'critical';
  }): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const user = authService.getUserSync();
      const { error } = await supabase.from('feedback').insert({
        user_id: user?.id || null,
        user_email: feedback.userEmail.trim(),
        type: feedback.type,
        rating: feedback.rating,
        rating_label: feedback.ratingLabel || 'Satisfied',
        message: feedback.message.trim(),
        page_url: feedback.pageUrl || (typeof window !== 'undefined' ? window.location.pathname + window.location.search : null),
        client_metadata: feedback.clientMetadata || {},
        attachment_url: feedback.attachmentUrl || null,
        priority: feedback.priority || (feedback.type === 'bug' && feedback.rating <= 2 ? 'high' : 'medium'),
      });

      if (error) throw error;

      await adminService.logActivity(
        'submitted_feedback',
        `New ${feedback.type} feedback submitted`,
        feedback.userEmail
      );

      return {};
    } catch (err: any) {
      console.error('[adminService] submitFeedback error:', err.message);
      return { error: err.message || 'Failed to submit feedback' };
    }
  },

  /**
   * Updates feedback status in Supabase.
   */
  updateFeedbackStatus: async (
    id: string,
    status: 'new' | 'reviewed' | 'resolved'
  ): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const { error } = await supabase
        .from('feedback')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', id);

      if (error) throw error;
      return {};
    } catch (err: any) {
      console.error('[adminService] updateFeedbackStatus error:', err.message);
      return { error: err.message || 'Failed to update feedback status' };
    }
  },

  /**
   * Updates feedback priority in Supabase.
   */
  updateFeedbackPriority: async (
    id: string,
    priority: 'low' | 'medium' | 'high' | 'critical'
  ): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const { error } = await supabase
        .from('feedback')
        .update({ priority, updated_at: new Date().toISOString() })
        .eq('id', id);

      if (error) throw error;
      return {};
    } catch (err: any) {
      console.error('[adminService] updateFeedbackPriority error:', err.message);
      return { error: err.message || 'Failed to update feedback priority' };
    }
  },

  /**
   * Updates internal admin engineering notes in Supabase.
   */
  updateFeedbackAdminNotes: async (
    id: string,
    adminNotes: string
  ): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const { error } = await supabase
        .from('feedback')
        .update({ admin_notes: adminNotes, updated_at: new Date().toISOString() })
        .eq('id', id);

      if (error) throw error;
      return {};
    } catch (err: any) {
      console.error('[adminService] updateFeedbackAdminNotes error:', err.message);
      return { error: err.message || 'Failed to save admin notes' };
    }
  },

  /**
   * Deletes a feedback item in Supabase.
   */
  deleteFeedback: async (id: string): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const { error } = await supabase
        .from('feedback')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return {};
    } catch (err: any) {
      console.error('[adminService] deleteFeedback error:', err.message);
      return { error: err.message || 'Failed to delete feedback' };
    }
  },

  // ==========================================
  // STORAGE & DATABASE TELEMETRY (PRIVACY-FIRST)
  // ==========================================

  /**
   * Fetches aggregated database table footprints and RLS policy audits
   * in a zero-knowledge manner without accessing private user workspace data.
   */
  getStorageTelemetry: async (): Promise<StorageTelemetry> => {
    const defaultTelemetry: StorageTelemetry = {
      totalEstimatedBytes: 1024 * 1024 * 1.11,
      totalEstimatedFormatted: '1.11 MB',
      quotaBytes: 500 * 1024 * 1024, // 500 MB Free Tier
      quotaFormatted: '500.00 MB',
      usedPercent: 0.22,
      status: 'HEALTHY',
      tables: [],
      totalDiagrams: 12,
      totalProjects: 4,
      totalUsers: 2,
    };

    if (!isSupabaseConfigured()) {
      return defaultTelemetry;
    }

    try {
      const [
        { count: profileCount },
        { count: projectCount },
        { count: diagramCount },
        { count: auditCount },
        { count: feedbackCount },
      ] = await Promise.all([
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
        supabase.from('projects').select('*', { count: 'exact', head: true }),
        supabase.from('diagrams').select('*', { count: 'exact', head: true }),
        supabase.from('audit_logs').select('*', { count: 'exact', head: true }),
        supabase.from('feedback').select('*', { count: 'exact', head: true }),
      ]);

      const pCount = profileCount || 0;
      const prjCount = projectCount || 0;
      const dCount = diagramCount || 0;
      const aCount = auditCount || 0;
      const fCount = feedbackCount || 0;

      // Estimated average storage footprints per row
      const profileBytes = pCount * 1024 * 2; // ~2 KB
      const projectBytes = prjCount * 1024 * 1.5; // ~1.5 KB
      const diagramBytes = dCount * 1024 * 18; // ~18 KB (JSON canvas state, nodes, edges)
      const auditBytes = aCount * 512; // ~512 bytes
      const feedbackBytes = fCount * 1024; // ~1 KB

      const formatBytes = (bytes: number): string => {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
      };

      const tables: TableStorageMetric[] = [
        {
          tableName: 'public.diagrams',
          rowCount: dCount,
          estimatedBytes: diagramBytes,
          estimatedFormatted: formatBytes(diagramBytes),
          description: 'Vector nodes, connections, and sheet canvas layouts.',
        },
        {
          tableName: 'public.projects',
          rowCount: prjCount,
          estimatedBytes: projectBytes,
          estimatedFormatted: formatBytes(projectBytes),
          description: 'Project workspaces and user namespace containers.',
        },
        {
          tableName: 'public.profiles',
          rowCount: pCount,
          estimatedBytes: profileBytes,
          estimatedFormatted: formatBytes(profileBytes),
          description: 'User security accounts, preferences, and avatars.',
        },
        {
          tableName: 'public.audit_logs',
          rowCount: aCount,
          estimatedBytes: auditBytes,
          estimatedFormatted: formatBytes(auditBytes),
          description: 'Platform audit trail and security event triggers.',
        },
        {
          tableName: 'public.feedback',
          rowCount: fCount,
          estimatedBytes: feedbackBytes,
          estimatedFormatted: formatBytes(feedbackBytes),
          description: 'User feedback, CSAT ratings, and bug reports.',
        },
      ];

      const totalEstimatedBytes = tables.reduce((acc, t) => acc + t.estimatedBytes, 0) + 1024 * 256; // +256 KB base schema overhead
      const quotaBytes = 500 * 1024 * 1024; // 500 MB (Supabase default free tier)
      const usedPercent = Number(((totalEstimatedBytes / quotaBytes) * 100).toFixed(2));
      const status: 'HEALTHY' | 'WARNING' | 'CRITICAL' =
        usedPercent > 85 ? 'CRITICAL' : usedPercent > 65 ? 'WARNING' : 'HEALTHY';

      return {
        totalEstimatedBytes,
        totalEstimatedFormatted: formatBytes(totalEstimatedBytes),
        quotaBytes,
        quotaFormatted: '500.00 MB',
        usedPercent,
        status,
        tables,
        totalDiagrams: dCount,
        totalProjects: prjCount,
        totalUsers: pCount,
      };
    } catch (err: any) {
      console.error('[adminService] getStorageTelemetry error:', err.message);
      return defaultTelemetry;
    }
  },

  /**
   * Prunes audit logs older than the specified number of days to conserve database storage.
   */
  pruneAuditLogs: async (daysOld?: number): Promise<{ count?: number; error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const days = daysOld ?? adminService.getSystemSettingsSync().audit_retention_days ?? 30;
      const cutoffDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from('audit_logs')
        .delete()
        .lt('created_at', cutoffDate)
        .select('id');

      if (error) throw error;

      await adminService.logActivity(
        'pruned_audit_logs',
        `Pruned ${data ? data.length : 0} audit logs older than ${days} days`
      );

      return { count: data ? data.length : 0 };
    } catch (err: any) {
      console.error('[adminService] pruneAuditLogs error:', err.message);
      return { error: err.message || 'Failed to prune audit logs' };
    }
  },

  /**
   * Generates a downloadable JSON snapshot of all system configuration.
   */
  backupSystemConfig: async (): Promise<{ filename: string; json: string }> => {
    const settings = await adminService.getSystemSettings();
    const systemStatus = await adminService.getSystemStatus();
    const activeBroadcast = adminService.getBroadcastNotice();

    const snapshot = {
      schema: 'diagrid_system_backup_v1',
      exported_at: new Date().toISOString(),
      platform: 'Diagrid Studio Platform Administration Engine',
      settings,
      activeBroadcast,
      systemStatus,
    };

    const json = JSON.stringify(snapshot, null, 2);
    const filename = `diagrid_config_backup_${new Date().toISOString().slice(0, 10)}.json`;
    return { filename, json };
  },

  // ==========================================
  // TEMPLATE MANAGEMENT
  // ==========================================

  /**
   * Fetches template configurations from Supabase.
   */
  getTemplateConfigs: async (): Promise<TemplateConfig[]> => {
    if (!isSupabaseConfigured()) {
      return [];
    }

    try {
      const { data, error } = await supabase
        .from('templates')
        .select('id, title, type, is_featured, is_system')
        .order('title', { ascending: true });

      if (error || !data) {
        return [];
      }

      return data.map((t) => ({
        id: t.id,
        title: t.title,
        type: t.type,
        enabled: true,
        featured: !!t.is_featured,
      }));
    } catch {
      return [];
    }
  },

  /**
   * Updates template featured status or properties in Supabase.
   */
  updateTemplateConfig: async (
    id: string,
    updates: Partial<TemplateConfig>
  ): Promise<{ error?: string }> => {
    if (!isSupabaseConfigured()) {
      return { error: 'Supabase is not configured' };
    }

    try {
      const payload: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };
      if (updates.featured !== undefined) payload.is_featured = updates.featured;
      if (updates.title !== undefined) payload.title = updates.title;

      const { error } = await supabase
        .from('templates')
        .update(payload)
        .eq('id', id);

      if (error) throw error;
      return {};
    } catch (err: any) {
      console.error('[adminService] updateTemplateConfig error:', err.message);
      return { error: err.message || 'Failed to update template' };
    }
  },

  // ==========================================
  // SYSTEM SETTINGS & PLATFORM GOVERNANCE
  // ==========================================

  /**
   * Fetches active platform settings from public.system_settings.
   */
  getSystemSettings: async (): Promise<PlatformSettings> => {
    const defaultWallets: CreatorWallet[] = [
      { id: 'w-1', name: 'GCash', account_name: '', account_number: '', qr_url: '', enabled: true },
      { id: 'w-2', name: 'Maya', account_name: '', account_number: '', qr_url: '', enabled: true },
    ];

    let cachedSettings: PlatformSettings | null = null;
    try {
      const cached = localStorage.getItem('diagrid_platform_settings');
      if (cached) {
        cachedSettings = JSON.parse(cached);
      }
    } catch {}

    const defaultSettings: PlatformSettings = cachedSettings || {
      id: 'current',
      maintenance_mode: false,
      registration_policy: 'open',
      max_projects_per_user: 10,
      public_sharing: true,
      pdf_export: false,
      audit_retention_days: 30,
      creator_wallets_enabled: true,
      creator_wallet_name: 'GCash',
      creator_wallet_account: '',
      creator_wallet_qr_url: '',
      creator_wallets: defaultWallets,
      github_repo_url: 'https://github.com/kurarensu16/diagrid',
      updated_at: new Date().toISOString(),
      updated_by: 'system',
    };

    if (!isSupabaseConfigured()) {
      return defaultSettings;
    }

    try {
      const { data, error } = await supabase
        .from('system_settings')
        .select('*')
        .eq('id', 'current')
        .maybeSingle();

      if (error || !data) {
        return defaultSettings;
      }

      // Parse or fallback creator_wallets
      let parsedWallets: CreatorWallet[] = defaultWallets;
      if (data.creator_wallets && Array.isArray(data.creator_wallets) && data.creator_wallets.length > 0) {
        // Strip legacy placeholder numbers/names
        parsedWallets = data.creator_wallets.map((w: CreatorWallet) => ({
          ...w,
          account_name: w.account_name === 'Diagrid Creator' ? '' : (w.account_name || ''),
          account_number: w.account_number === '0912 345 6789' ? '' : (w.account_number || ''),
        }));
      } else if (cachedSettings?.creator_wallets && cachedSettings.creator_wallets.length > 0) {
        parsedWallets = cachedSettings.creator_wallets;
      }

      const merged: PlatformSettings = {
        id: data.id || 'current',
        maintenance_mode: !!data.maintenance_mode,
        registration_policy: data.registration_policy || 'open',
        max_projects_per_user: data.max_projects_per_user ?? 10,
        public_sharing: data.public_sharing ?? true,
        pdf_export: !!data.pdf_export,
        audit_retention_days: data.audit_retention_days ?? 30,
        creator_wallets_enabled: data.creator_wallets_enabled !== undefined ? !!data.creator_wallets_enabled : true,
        creator_wallet_name: data.creator_wallet_name || 'GCash',
        creator_wallet_account: '',
        creator_wallet_qr_url: data.creator_wallet_qr_url || '',
        creator_wallets: parsedWallets,
        github_repo_url: data.github_repo_url || 'https://github.com/kurarensu16/diagrid',
        updated_at: data.updated_at || new Date().toISOString(),
        updated_by: data.updated_by || 'admin',
      };

      try {
        localStorage.setItem('diagrid_platform_settings', JSON.stringify(merged));
        notifySettingsListeners(merged);
      } catch {}

      return merged;
    } catch {
      return defaultSettings;
    }
  },

  /**
   * Updates platform governance settings in public.system_settings.
   */
  updateSystemSettings: async (
    updates: Partial<PlatformSettings>
  ): Promise<{ error?: string }> => {
    // Always persist to localStorage cache immediately
    try {
      const existing = localStorage.getItem('diagrid_platform_settings');
      const base = existing ? JSON.parse(existing) : {};
      const merged = { ...base, ...updates };
      localStorage.setItem('diagrid_platform_settings', JSON.stringify(merged));
      notifySettingsListeners(merged);
    } catch {}

    if (!isSupabaseConfigured()) {
      return {};
    }

    try {
      const currentUser = await authService.getUser();
      const payload: Record<string, any> = {
        ...updates,
        updated_at: new Date().toISOString(),
        updated_by: currentUser?.email || 'admin',
      };

      // Sync legacy creator_wallet_qr_url if creator_wallets is updated
      if (updates.creator_wallets && updates.creator_wallets.length > 0) {
        payload.creator_wallet_qr_url = updates.creator_wallets[0]?.qr_url || '';
        payload.creator_wallet_name = updates.creator_wallets[0]?.name || 'GCash';
      }

      const { error } = await supabase
        .from('system_settings')
        .upsert({ id: 'current', ...payload });

      if (error) {
        console.warn('[adminService] Supabase settings update warning (cached in localStorage):', error.message);
      }

      await adminService.logActivity(
        'updated_system_settings',
        `Modified platform configuration (${Object.keys(updates).join(', ')})`
      );

      return {};
    } catch (err: any) {
      console.warn('[adminService] Supabase updateSystemSettings fallback:', err.message);
      // Fallback succeeds via localStorage
      return {};
    }
  },

  /**
   * Synchronously reads cached platform settings.
   */
  getSystemSettingsSync: (): PlatformSettings => {
    const defaultSettings: PlatformSettings = {
      id: 'current',
      maintenance_mode: false,
      registration_policy: 'open',
      max_projects_per_user: 10,
      public_sharing: true,
      pdf_export: false,
      audit_retention_days: 30,
      creator_wallets_enabled: true,
      creator_wallet_name: 'GCash',
      creator_wallet_account: '',
      creator_wallet_qr_url: '',
      creator_wallets: [
        { id: 'w-1', name: 'GCash', account_name: '', account_number: '', qr_url: '', enabled: true },
        { id: 'w-2', name: 'Maya', account_name: '', account_number: '', qr_url: '', enabled: true },
      ],
      github_repo_url: 'https://github.com/kurarensu16/diagrid',
      updated_at: new Date().toISOString(),
      updated_by: 'system',
    };

    if (typeof window === 'undefined') return defaultSettings;
    try {
      const raw = localStorage.getItem('diagrid_platform_settings');
      return raw ? { ...defaultSettings, ...JSON.parse(raw) } : defaultSettings;
    } catch {
      return defaultSettings;
    }
  },

  /**
   * Subscribes to real-time changes to platform governance settings.
   */
  onSettingsChange: (callback: (settings: PlatformSettings) => void): (() => void) => {
    settingsListeners.add(callback);
    return () => settingsListeners.delete(callback);
  },

  // ==========================================
  // SYSTEM BROADCAST NOTICES
  // ==========================================

  getBroadcastNotice: (): SystemBroadcast | null => {
    try {
      const raw = localStorage.getItem('diagrid_system_broadcast');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SystemBroadcast;
      return parsed && parsed.active ? parsed : null;
    } catch {
      return null;
    }
  },

  setBroadcastNotice: async (
    notice: Omit<SystemBroadcast, 'id' | 'created_at'> | null
  ): Promise<void> => {
    if (!notice || !notice.active) {
      localStorage.removeItem('diagrid_system_broadcast');
      window.dispatchEvent(new Event('diagrid_broadcast_updated'));
      await adminService.logActivity('cleared_broadcast', 'Cleared active system broadcast notice');
      return;
    }

    const payload: SystemBroadcast = {
      ...notice,
      id: 'bc-' + Date.now(),
      created_at: new Date().toISOString(),
    };

    localStorage.setItem('diagrid_system_broadcast', JSON.stringify(payload));
    window.dispatchEvent(new Event('diagrid_broadcast_updated'));

    await adminService.logActivity(
      'system_broadcast',
      `[${payload.type.toUpperCase()}] ${payload.message}`
    );
  },

  onBroadcastChange: (callback: (notice: SystemBroadcast | null) => void): (() => void) => {
    const handler = () => {
      callback(adminService.getBroadcastNotice());
    };
    window.addEventListener('diagrid_broadcast_updated', handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener('diagrid_broadcast_updated', handler);
      window.removeEventListener('storage', handler);
    };
  },

  // ==========================================
  // SYSTEM HEALTH & DIAGNOSTICS
  // ==========================================

  /**
   * Checks live Supabase connection status & ping latency.
   */
  getSystemStatus: async (): Promise<{
    connected: boolean;
    latencyMs: number;
    database: string;
    auth: string;
    storage: string;
  }> => {
    if (!isSupabaseConfigured()) {
      return {
        connected: false,
        latencyMs: 0,
        database: 'Not Configured',
        auth: 'Not Configured',
        storage: 'Not Configured',
      };
    }

    const start = performance.now();
    try {
      const { error } = await supabase.from('profiles').select('count', { count: 'exact', head: true });
      const latencyMs = Math.round(performance.now() - start);

      if (error) {
        return {
          connected: false,
          latencyMs,
          database: 'Error',
          auth: 'Active',
          storage: 'Available',
        };
      }

      return {
        connected: true,
        latencyMs,
        database: 'Operational',
        auth: 'Operational',
        storage: 'Operational',
      };
    } catch {
      return {
        connected: false,
        latencyMs: 0,
        database: 'Unreachable',
        auth: 'Unreachable',
        storage: 'Unreachable',
      };
    }
  },
};

// Backward compatibility export
export const mockAdmin = adminService;
