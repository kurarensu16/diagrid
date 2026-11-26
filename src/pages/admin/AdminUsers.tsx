import React, { useState, useEffect } from 'react';
import { Card } from '../../components/ui/Card';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { adminService, type AdminUser } from '../../services/adminService';
import { authService, type AuthUser } from '../../services/authService';
import {
  Search,
  Eye,
  X,
  UserCheck,
  UserX,
  Shield,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RefreshCw,
  Heart,
  MoreVertical,
  Archive,
  CheckCircle2,
  AlertTriangle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';

type UserSortKey = 'email' | 'role' | 'status' | 'project_count' | 'diagram_count' | 'last_active';

export const AdminUsers: React.FC = () => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'user' | 'admin'>('all');
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [openActionMenu, setOpenActionMenu] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(authService.getUserSync());

  // Confirm Modal state
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    description?: string;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
    requireMatchString?: string;
    onConfirm: () => Promise<void> | void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  // Pagination & Sort state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [sortKey, setSortKey] = useState<UserSortKey>('last_active');
  const [sortAsc, setSortAsc] = useState(false);

  useEffect(() => {
    loadUsers();
    void authService.getUser().then((u) => {
      if (u) setCurrentUser(u);
    });
  }, []);

  // Reset to first page when search, filters, or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, roleFilter, pageSize, sortKey, sortAsc]);

  const loadUsers = async () => {
    setIsLoading(true);
    try {
      const data = await adminService.getUsers();
      setUsers(data);
    } finally {
      setIsLoading(false);
    }
  };

  const promptToggleStatus = (user: AdminUser) => {
    if (currentUser?.id === user.id) {
      setActionError('Administrators cannot suspend their own account.');
      return;
    }
    if (user.role === 'admin' && user.status === 'active') {
      setActionError('Administrator accounts cannot be suspended. Demote to standard user first.');
      return;
    }

    const nextStatus = user.status === 'active' ? 'suspended' : 'active';
    const isSuspending = nextStatus === 'suspended';

    setConfirmModal({
      isOpen: true,
      title: isSuspending ? 'suspend_user_account()' : 'activate_user_account()',
      message: `${isSuspending ? 'Suspend' : 'Re-activate'} account for ${user.email}?`,
      description: isSuspending
        ? 'The user will immediately be blocked from creating, editing, and reading platform projects and diagrams via security policies.'
        : 'This restores complete platform access for this user account.',
      confirmText: isSuspending ? 'suspend_account()' : 'activate_account()',
      cancelText: 'cancel()',
      danger: isSuspending,
      onConfirm: async () => {
        setActionError(null);
        const result = await adminService.setUserStatus(user.id, nextStatus);
        if (result.error) {
          setActionError(result.error);
          return;
        }
        setActionNotice(`${isSuspending ? 'Suspended' : 'Activated'} account for ${user.email}.`);
        await loadUsers();
        if (selectedUser && selectedUser.id === user.id) {
          setSelectedUser({ ...selectedUser, status: nextStatus });
        }
      },
    });
  };

  const promptToggleRole = (user: AdminUser) => {
    if (currentUser?.id === user.id) {
      setActionError('You cannot change your own administrator role.');
      return;
    }

    const nextRole = user.role === 'admin' ? 'user' : 'admin';
    const isPromoting = nextRole === 'admin';

    setConfirmModal({
      isOpen: true,
      title: isPromoting ? 'promote_to_admin()' : 'demote_to_user()',
      message: `${isPromoting ? 'Promote' : 'Demote'} ${user.email} ${isPromoting ? 'to Administrator' : 'to standard User'}?`,
      description: isPromoting
        ? 'This grants full administrator privileges, including access to administrative telemetry, settings, and user moderation.'
        : 'This revokes administrator privileges. The user will be restricted to standard developer workspace features.',
      confirmText: isPromoting ? 'promote_admin()' : 'demote_user()',
      cancelText: 'cancel()',
      danger: !isPromoting,
      onConfirm: async () => {
        setActionError(null);
        const result = await adminService.setUserRole(user.id, nextRole);
        if (result.error) {
          setActionError(result.error);
          return;
        }
        setActionNotice(`${isPromoting ? 'Promoted' : 'Demoted'} ${user.email} to ${nextRole}.`);
        await loadUsers();
        if (selectedUser && selectedUser.id === user.id) {
          setSelectedUser({ ...selectedUser, role: nextRole });
        }
      },
    });
  };

  const promptArchiveUser = (user: AdminUser) => {
    if (currentUser?.id === user.id) {
      setActionError('Administrators cannot archive their own account.');
      return;
    }
    if (user.role === 'admin') {
      setActionError('Administrator accounts cannot be archived directly. Demote to standard user first.');
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: 'archive_user_account()',
      message: `Archive and deactivate account for ${user.email}?`,
      description: `This executes a safe soft-delete: the user is immediately locked out of all projects and diagrams, but their ${user.project_count} project(s), ${user.diagram_count} diagram(s), and audit trail are safely preserved in the database. You can re-activate this user at any time.`,
      confirmText: 'archive_account()',
      cancelText: 'cancel()',
      danger: true,

      onConfirm: async () => {
        setActionError(null);
        const result = await adminService.deleteUser(user.id);
        if (result.error) {
          setActionError(result.error);
          return;
        }
        setActionNotice(`Archived (soft-deleted) account for ${user.email}. All data preserved.`);
        if (selectedUser && selectedUser.id === user.id) {
          setSelectedUser({ ...selectedUser, status: 'suspended', is_supporter: false });
        }
        await loadUsers();
      },
    });
  };

  const handleToggleSupporter = async (id: string, isSupporter: boolean, email?: string) => {
    const nextState = !isSupporter;
    setActionError(null);
    const result = await adminService.setUserSupporterStatus(id, nextState);
    if (result.error) {
      setActionError(result.error);
      return;
    }
    setActionNotice(`${nextState ? 'Granted' : 'Revoked'} supporter perk${email ? ` for ${email}` : ''}.`);
    await loadUsers();
    if (selectedUser && selectedUser.id === id) {
      setSelectedUser({ ...selectedUser, is_supporter: nextState });
    }
  };

  const filteredUsers = users
    .filter((u) => {
      const matchesSearch = u.email.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === 'all' || u.status === statusFilter;
      const matchesRole = roleFilter === 'all' || u.role === roleFilter;
      return matchesSearch && matchesStatus && matchesRole;
    })
    .sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'email':
          cmp = a.email.localeCompare(b.email, undefined, { sensitivity: 'base' });
          break;
        case 'role':
          cmp = a.role.localeCompare(b.role);
          break;
        case 'status':
          cmp = a.status.localeCompare(b.status);
          break;
        case 'project_count':
          cmp = a.project_count - b.project_count;
          break;
        case 'diagram_count':
          cmp = a.diagram_count - b.diagram_count;
          break;
        case 'last_active':
          cmp = new Date(a.last_active).getTime() - new Date(b.last_active).getTime();
          break;
      }
      if (cmp === 0) cmp = a.id.localeCompare(b.id);
      return sortAsc ? cmp : -cmp;
    });

  const handleSortHeader = (key: UserSortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'email' || key === 'role' || key === 'status');
    }
  };

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredUsers.length);
  const paginatedUsers = filteredUsers.slice(startIndex, endIndex);

  return (
    <div className="p-8 flex flex-col gap-6 text-ink">
      {/* Header */}
      <div className="border-b border-line pb-6 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-2">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">user_management</h1>
          <p className="text-[13px] text-ink-soft font-mono mt-1">// manage registered developer accounts and security policies</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={loadUsers}
            disabled={isLoading}
            className="flex items-center gap-1.5 font-mono text-[11px] border border-line px-3 py-1.5 hover:border-ink hover:bg-paper-raised transition-colors cursor-pointer"
            title="Reload users from Supabase"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            sync_users()
          </button>
          <div className="font-mono text-[12px] text-ink-soft">
            PAGE {validCurrentPage} OF {totalPages} • TOTAL_RECORDS: {filteredUsers.length} of {users.length}
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col lg:flex-row gap-4 justify-between items-stretch lg:items-center">
        {/* Search */}
        <div className="relative flex-1 lg:max-w-[320px]">
          <Search className="w-4 h-4 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 pr-4 py-2 border border-line bg-paper-raised text-[13px] font-mono focus:border-ink focus:outline-none w-full"
            placeholder="search_user_email..."
          />
        </div>

        {/* Filter Controls: Role and Status */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Role filter */}
          <div className="flex border border-line font-mono text-[11px] bg-paper select-none">
            <span className="px-2.5 py-2 border-r border-line text-ink-soft uppercase text-[10px] flex items-center bg-paper-raised font-bold">
              role:
            </span>
            {(['all', 'user', 'admin'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`px-3 py-2 border-r last:border-r-0 border-line uppercase tracking-wide transition-colors cursor-pointer ${
                  roleFilter === r ? 'bg-ink text-paper' : 'text-ink-soft hover:bg-paper-raised hover:text-ink'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          {/* Status filter */}
          <div className="flex border border-line font-mono text-[11px] bg-paper select-none">
            <span className="px-2.5 py-2 border-r border-line text-ink-soft uppercase text-[10px] flex items-center bg-paper-raised font-bold">
              status:
            </span>
            {(['all', 'active', 'suspended'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-2 border-r last:border-r-0 border-line uppercase tracking-wide transition-colors cursor-pointer ${
                  statusFilter === s ? 'bg-ink text-paper' : 'text-ink-soft hover:bg-paper-raised hover:text-ink'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* Sort selector */}
          <div className="flex items-center border border-line font-mono text-[11px] bg-paper select-none">
            <span className="px-2.5 py-2 border-r border-line text-ink-soft uppercase text-[10px] flex items-center gap-1 bg-paper-raised font-bold">
              <ArrowUpDown className="w-3 h-3 text-blueprint" />
              sort:
            </span>
            <select
              aria-label="Sort users by"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as UserSortKey)}
              className="px-2.5 py-2 bg-paper text-ink font-mono text-[11px] focus:outline-none cursor-pointer"
            >
              <option value="last_active">last_active</option>
              <option value="email">email_address</option>
              <option value="project_count">projects</option>
              <option value="diagram_count">diagrams</option>
              <option value="role">role</option>
              <option value="status">status</option>
            </select>
            <button
              type="button"
              onClick={() => setSortAsc((prev) => !prev)}
              className="px-2.5 py-2 border-l border-line hover:bg-paper-raised text-ink font-bold cursor-pointer flex items-center gap-1"
              title={sortAsc ? 'Ascending' : 'Descending'}
            >
              {sortAsc ? <ArrowUp className="w-3 h-3 text-blueprint" /> : <ArrowDown className="w-3 h-3 text-blueprint" />}
              <span>{sortAsc ? 'ASC' : 'DESC'}</span>
            </button>
          </div>
        </div>
      </div>

      {actionNotice && (
        <div className="bg-blueprint/10 border border-blueprint text-blueprint px-4 py-2.5 font-mono text-[12px] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>STATUS: {actionNotice}</span>
          </div>
          <button onClick={() => setActionNotice(null)} className="cursor-pointer hover:text-ink" aria-label="Dismiss notice">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {actionError && (
        <div className="flex items-center justify-between border border-signal bg-signal/10 px-4 py-2.5 font-mono text-[12px] text-signal">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>ACTION_ERROR: {actionError}</span>
          </div>
          <button onClick={() => setActionError(null)} className="cursor-pointer hover:text-ink" aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Users List Table */}
      <Card variant="blueprint" className="p-0 overflow-x-auto select-text">
        <table className="w-full text-left border-collapse font-mono text-[12px]">
          <thead>
            <tr className="border-b border-line bg-paper text-ink-soft font-bold">
              {([
                { key: 'email' as const, label: 'email_address', align: 'left' },
                { key: 'role' as const, label: 'role', align: 'left' },
                { key: 'status' as const, label: 'status', align: 'center' },
                { key: 'project_count' as const, label: 'projects', align: 'center' },
                { key: 'diagram_count' as const, label: 'diagrams', align: 'center' },
                { key: 'last_active' as const, label: 'last_active', align: 'left' },
              ]).map((col) => {
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    className={`p-4 uppercase tracking-wide ${col.align === 'center' ? 'text-center' : ''}`}
                    aria-sort={isSorted ? (sortAsc ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      type="button"
                      onClick={() => handleSortHeader(col.key)}
                      className={`inline-flex items-center gap-1 uppercase font-bold cursor-pointer hover:text-ink transition-colors ${
                        isSorted ? 'text-ink' : 'text-ink-soft'
                      }`}
                    >
                      <span>{col.label}</span>
                      {isSorted ? (
                        sortAsc ? (
                          <ArrowUp className="w-3 h-3 text-blueprint" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-blueprint" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40" />
                      )}
                    </button>
                  </th>
                );
              })}
              <th className="p-4 uppercase tracking-wide text-center">actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-ink-soft font-mono">
                  <span className="inline-flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-blueprint" />
                    // querying public.profiles and user metrics from supabase...
                  </span>
                </td>
              </tr>
            ) : filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-ink-soft italic">
                  // no users matching search filters found
                </td>
              </tr>
            ) : (
              paginatedUsers.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0 hover:bg-paper hover:bg-opacity-40">
                  <td className="p-4 font-bold text-[13px] break-all">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span>{u.email}</span>
                      {u.is_supporter && (
                        <span className="text-[9px] uppercase font-bold px-1.5 py-0.2 border border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-500/10 flex items-center gap-1">
                          <Heart className="w-2.5 h-2.5 fill-rose-600 text-rose-600" />
                          SUPPORTER
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-4">
                    <span className={`px-2 py-0.5 border text-[10px] uppercase font-bold tracking-wide ${
                      u.role === 'admin' 
                        ? 'border-[#D45B33] text-[#D45B33] dark:text-[#F78166] bg-[#FDF2EC] dark:bg-[#2C1610]' 
                        : 'border-line text-ink-soft bg-paper'
                    }`}>
                      {u.role}
                    </span>
                  </td>
                  <td className="p-4 text-center">
                    <span className={`px-2 py-1 text-[10px] uppercase font-bold tracking-wide border ${
                      u.status === 'active' 
                        ? 'border-emerald-600 text-emerald-800 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40' 
                        : 'border-rose-600 text-rose-800 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
                    }`}>
                      {u.status}
                    </span>
                  </td>
                  <td className="p-4 text-center font-bold">{u.project_count}</td>
                  <td className="p-4 text-center font-bold">{u.diagram_count}</td>
                  <td className="p-4 text-ink-soft text-[11px]">
                    {new Date(u.last_active).toLocaleString(undefined, {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td className="p-4 text-center">
                    <div className="relative flex items-center justify-center">
                      <button
                        onClick={() => {
                          setActionError(null);
                          setOpenActionMenu(openActionMenu === u.id ? null : u.id);
                        }}
                        className="p-1.5 border border-line text-ink hover:border-blueprint hover:text-blueprint cursor-pointer transition-colors"
                        title="Open user actions"
                        aria-label={`Open actions for ${u.email}`}
                        aria-expanded={openActionMenu === u.id}
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {openActionMenu === u.id && (
                        <div className="absolute right-0 top-full z-20 mt-1 min-w-[170px] border border-ink bg-paper shadow-hard font-mono text-[10px] text-left">
                          <button
                            onClick={() => {
                              setSelectedUser(u);
                              setOpenActionMenu(null);
                            }}
                            className="w-full px-3 py-2 flex items-center gap-2 hover:bg-paper-raised cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-blueprint" />
                            details()
                          </button>

                          <button
                            onClick={() => {
                              setOpenActionMenu(null);
                              void handleToggleSupporter(u.id, !!u.is_supporter, u.email);
                            }}
                            className={`w-full px-3 py-2 flex items-center gap-2 hover:bg-paper-raised cursor-pointer ${
                              u.is_supporter ? 'text-rose-600' : 'text-ink'
                            }`}
                          >
                            <Heart className={`w-3 h-3 ${u.is_supporter ? 'fill-rose-600' : ''}`} />
                            {u.is_supporter ? 'revoke_perk()' : 'grant_perk()'}
                          </button>

                          {/* Role Promotion / Demotion */}
                          {currentUser?.id !== u.id && (
                            <button
                              onClick={() => {
                                setOpenActionMenu(null);
                                promptToggleRole(u);
                              }}
                              className={`w-full px-3 py-2 flex items-center gap-2 border-t border-line hover:bg-paper-raised cursor-pointer ${
                                u.role === 'admin' ? 'text-ink-soft hover:text-signal' : 'text-blueprint'
                              }`}
                            >
                              <Shield className="w-3 h-3" />
                              {u.role === 'admin' ? 'demote_to_user()' : 'promote_to_admin()'}
                            </button>
                          )}

                          {/* Account Status: Suspend / Activate */}
                          {u.role === 'admin' ? (
                            <div className="px-3 py-1.5 text-ink-soft text-[9px] italic border-t border-line">
                              // admin status protected
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                setOpenActionMenu(null);
                                promptToggleStatus(u);
                              }}
                              className={`w-full px-3 py-2 flex items-center gap-2 border-t border-line hover:bg-paper-raised cursor-pointer ${
                                u.status === 'active' ? 'text-signal' : 'text-emerald-600'
                              }`}
                            >
                              {u.status === 'active' ? <UserX className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                              {u.status === 'active' ? 'suspend()' : 'activate()'}
                            </button>
                          )}

                          {/* Archive / Soft-Delete Account */}
                          {currentUser?.id !== u.id && u.role !== 'admin' && u.status !== 'suspended' && (
                            <button
                              onClick={() => {
                                setOpenActionMenu(null);
                                promptArchiveUser(u);
                              }}
                              className="w-full px-3 py-2 flex items-center gap-2 border-t border-line hover:bg-paper-raised text-ink-soft hover:text-signal cursor-pointer"
                            >
                              <Archive className="w-3 h-3" />
                              archive_account()
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Table Pagination Footer */}
        <div className="border-t border-line bg-paper-raised px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 font-mono text-[11px] select-none">
          {/* Left: Entries Counter & Rows Per Page */}
          <div className="flex flex-wrap items-center gap-4 text-ink-soft">
            <div>
              {filteredUsers.length === 0 ? (
                <span>showing 0 of 0 users</span>
              ) : (
                <span>
                  showing <span className="font-bold text-ink">{startIndex + 1}</span>-
                  <span className="font-bold text-ink">{endIndex}</span> of{' '}
                  <span className="font-bold text-ink">{filteredUsers.length}</span> users
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] uppercase text-ink-soft font-bold">per_page:</span>
              <div className="flex border border-line bg-paper">
                {[5, 10, 25].map((size) => (
                  <button
                    key={size}
                    onClick={() => setPageSize(size)}
                    className={`px-2 py-0.5 border-r last:border-r-0 border-line text-[10px] cursor-pointer transition-colors ${
                      pageSize === size
                        ? 'bg-ink text-paper font-bold'
                        : 'text-ink-soft hover:bg-paper-raised hover:text-ink'
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Page Navigation Controls */}
          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              {/* First Page */}
              <button
                onClick={() => setCurrentPage(1)}
                disabled={validCurrentPage <= 1}
                className={`p-1.5 border border-line transition-colors flex items-center justify-center ${
                  validCurrentPage <= 1
                    ? 'opacity-30 cursor-not-allowed text-ink-soft'
                    : 'hover:border-ink hover:bg-paper text-ink cursor-pointer'
                }`}
                title="First page"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>

              {/* Prev Page */}
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={validCurrentPage <= 1}
                className={`p-1.5 border border-line transition-colors flex items-center justify-center ${
                  validCurrentPage <= 1
                    ? 'opacity-30 cursor-not-allowed text-ink-soft'
                    : 'hover:border-ink hover:bg-paper text-ink cursor-pointer'
                }`}
                title="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              {/* Page Number Buttons */}
              <div className="flex items-center gap-1 mx-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((p) => {
                    if (totalPages <= 7) return true;
                    if (p === 1 || p === totalPages) return true;
                    return Math.abs(p - validCurrentPage) <= 1;
                  })
                  .map((p, idx, arr) => {
                    const prevP = arr[idx - 1];
                    const hasGap = prevP && p - prevP > 1;

                    return (
                      <React.Fragment key={p}>
                        {hasGap && <span className="px-1 text-ink-soft">...</span>}
                        <button
                          onClick={() => setCurrentPage(p)}
                          className={`min-w-[26px] h-[26px] px-1.5 border text-[11px] font-bold transition-colors cursor-pointer flex items-center justify-center ${
                            validCurrentPage === p
                              ? 'border-ink bg-ink text-paper shadow-sm'
                              : 'border-line bg-paper text-ink hover:border-ink hover:bg-paper-raised'
                          }`}
                        >
                          {p}
                        </button>
                      </React.Fragment>
                    );
                  })}
              </div>

              {/* Next Page */}
              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={validCurrentPage >= totalPages}
                className={`p-1.5 border border-line transition-colors flex items-center justify-center ${
                  validCurrentPage >= totalPages
                    ? 'opacity-30 cursor-not-allowed text-ink-soft'
                    : 'hover:border-ink hover:bg-paper text-ink cursor-pointer'
                }`}
                title="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              {/* Last Page */}
              <button
                onClick={() => setCurrentPage(totalPages)}
                disabled={validCurrentPage >= totalPages}
                className={`p-1.5 border border-line transition-colors flex items-center justify-center ${
                  validCurrentPage >= totalPages
                    ? 'opacity-30 cursor-not-allowed text-ink-soft'
                    : 'hover:border-ink hover:bg-paper text-ink cursor-pointer'
                }`}
                title="Last page"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </Card>

      {/* User Details Modal Dialog */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(21,25,28,0.25)] backdrop-blur-[1px] p-4">
          <Card variant="blueprint" className="w-full max-w-lg p-6 flex flex-col gap-5 bg-paper shadow-hard">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-line pb-4">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-blueprint" />
                <h3 className="font-mono text-[16px] font-bold tracking-tight">
                  user_profile_inspector()
                </h3>
              </div>
              <button
                onClick={() => setSelectedUser(null)}
                className="p-1 border border-line hover:border-signal hover:text-signal transition-colors text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Profile fields */}
            <div className="flex flex-col gap-3 font-mono text-[12px]">
              <div className="flex flex-col gap-1 border-b border-line border-dashed pb-2">
                <span className="text-ink-soft uppercase text-[10px]">// account_id</span>
                <span className="font-bold text-ink">{selectedUser.id}</span>
              </div>
              <div className="flex flex-col gap-1 border-b border-line border-dashed pb-2">
                <span className="text-ink-soft uppercase text-[10px]">// email_address</span>
                <span className="font-bold text-blueprint break-all">{selectedUser.email}</span>
              </div>
              <div className="grid grid-cols-2 gap-4 border-b border-line border-dashed pb-2">
                <div>
                  <span className="text-ink-soft uppercase text-[10px] block mb-1">// security_role</span>
                  <span className={`inline-block px-2 py-0.5 border text-[10px] uppercase font-bold ${
                    selectedUser.role === 'admin' 
                      ? 'border-[#D45B33] text-[#D45B33] dark:text-[#F78166] bg-[#FDF2EC] dark:bg-[#2C1610]' 
                      : 'border-line text-ink bg-paper'
                  }`}>
                    {selectedUser.role}
                  </span>
                </div>
                <div>
                  <span className="text-ink-soft uppercase text-[10px] block mb-1">// account_status</span>
                  <span className={`inline-block px-2 py-0.5 border text-[10px] uppercase font-bold ${
                    selectedUser.status === 'active' 
                      ? 'border-emerald-600 text-emerald-800 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40' 
                      : 'border-rose-600 text-rose-800 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
                  }`}>
                    {selectedUser.status}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 border-b border-line border-dashed pb-2">
                <div>
                  <span className="text-ink-soft uppercase text-[10px] block">// total_projects</span>
                  <span className="font-bold text-ink text-[14px]">{selectedUser.project_count}</span>
                </div>
                <div>
                  <span className="text-ink-soft uppercase text-[10px] block">// total_diagrams</span>
                  <span className="font-bold text-ink text-[14px]">{selectedUser.diagram_count}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 border-b border-line border-dashed pb-2">
                <div>
                  <span className="text-ink-soft uppercase text-[10px] block">// created_at</span>
                  <span className="text-ink-soft text-[11px]">{new Date(selectedUser.created_at).toLocaleDateString()}</span>
                </div>
                <div>
                  <span className="text-ink-soft uppercase text-[10px] block">// last_active</span>
                  <span className="text-ink-soft text-[11px]">{new Date(selectedUser.last_active).toLocaleString()}</span>
                </div>
              </div>

              {/* Supporter status row */}
              <div className="flex items-center justify-between border-b border-line border-dashed pb-2">
                <div>
                  <span className="text-ink-soft uppercase text-[10px] block">// supporter_perk</span>
                  <span className="font-bold text-ink text-[12px] flex items-center gap-1.5 mt-0.5">
                    <Heart className={`w-3.5 h-3.5 ${selectedUser.is_supporter ? 'fill-rose-600 text-rose-600' : 'text-ink-soft'}`} />
                    {selectedUser.is_supporter ? 'ACTIVATED [❤️ SUPPORTER]' : 'STANDARD DEVELOPER'}
                  </span>
                </div>
                <button
                  onClick={() => handleToggleSupporter(selectedUser.id, !!selectedUser.is_supporter)}
                  className={`px-3 py-1 border text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                    selectedUser.is_supporter
                      ? 'border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-500/10'
                      : 'border-line text-ink-soft hover:border-rose-500 hover:text-rose-600'
                  }`}
                >
                  {selectedUser.is_supporter ? 'REVOKE_PERK()' : 'GRANT_PERK()'}
                </button>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-line">
              <div className="flex flex-wrap items-center gap-2">
                {/* Account Status */}
                {selectedUser.role !== 'admin' ? (
                  <button
                    onClick={() => promptToggleStatus(selectedUser)}
                    className={`flex items-center gap-1.5 font-mono text-[11px] border px-3 py-1.5 uppercase tracking-wide cursor-pointer transition-colors ${
                      selectedUser.status === 'active'
                        ? 'border-signal text-signal hover:bg-signal hover:text-paper'
                        : 'border-blueprint text-blueprint hover:bg-blueprint hover:text-paper'
                    }`}
                  >
                    {selectedUser.status === 'active' ? (
                      <>
                        <UserX className="w-3.5 h-3.5" />
                        suspend_account()
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        activate_account()
                      </>
                    )}
                  </button>
                ) : (
                  <span className="font-mono text-[11px] text-ink-soft italic">// admin accounts cannot be suspended</span>
                )}

                {/* Role Promotion / Demotion */}
                {currentUser?.id !== selectedUser.id && (
                  <button
                    onClick={() => promptToggleRole(selectedUser)}
                    className={`flex items-center gap-1.5 font-mono text-[11px] border px-3 py-1.5 uppercase tracking-wide cursor-pointer transition-colors ${
                      selectedUser.role === 'admin'
                        ? 'border-line text-ink-soft hover:border-signal hover:text-signal'
                        : 'border-blueprint text-blueprint hover:bg-blueprint hover:text-paper'
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5" />
                    {selectedUser.role === 'admin' ? 'demote_to_user()' : 'promote_to_admin()'}
                  </button>
                )}

                {/* Account Archiving (Soft-Delete) */}
                {currentUser?.id !== selectedUser.id && selectedUser.role !== 'admin' && selectedUser.status !== 'suspended' && (
                  <button
                    onClick={() => promptArchiveUser(selectedUser)}
                    className="flex items-center gap-1.5 font-mono text-[11px] border border-line text-ink-soft hover:border-signal hover:text-signal hover:bg-paper-raised px-3 py-1.5 uppercase tracking-wide cursor-pointer transition-colors"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    archive_account()
                  </button>
                )}
              </div>

              <button
                onClick={() => setSelectedUser(null)}
                className="font-mono text-[11px] border border-line px-4 py-1.5 hover:bg-ink hover:text-paper uppercase tracking-wide transition-colors cursor-pointer"
              >
                close()
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* Confirm Action Modal Dialog */}
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={async () => {
          await confirmModal.onConfirm();
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }}
        title={confirmModal.title}
        message={confirmModal.message}
        description={confirmModal.description}
        confirmText={confirmModal.confirmText}
        cancelText={confirmModal.cancelText}
        danger={confirmModal.danger}
        requireMatchString={confirmModal.requireMatchString}
      />
    </div>
  );
};
