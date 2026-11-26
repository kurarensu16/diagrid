import React from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { 
  BarChart2, 
  Users, 
  Database, 
  Activity, 
  Sliders, 
  LogOut,
  ShieldAlert,
  MessageSquare,
  Heart,
  Menu,
  X,
  AlertTriangle
} from 'lucide-react';
import { adminService } from '../../services/adminService';
import { authService } from '../../services/authService';
import { useCurrentUser } from '../../services/mockAuth';
import { Avatar } from '../ui/Avatar';
import { Logo } from '../ui/Logo';

export const AdminLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const [isNavOpen, setIsNavOpen] = React.useState(false);
  const [isMaintenanceActive, setIsMaintenanceActive] = React.useState(
    () => adminService.getSystemSettingsSync().maintenance_mode
  );

  React.useEffect(() => {
    return adminService.onSettingsChange((settings) => {
      setIsMaintenanceActive(settings.maintenance_mode);
    });
  }, []);

  const handleLogout = async () => {
    await authService.signOut();
    navigate('/');
  };

  const adminMenuItems = [
    { label: 'overview', path: '/admin', icon: BarChart2 },
    { label: 'analytics', path: '/admin/analytics', icon: BarChart2 },
    { label: 'users', path: '/admin/users', icon: Users },
    { label: 'storage', path: '/admin/storage', icon: Database },
    { label: 'feedback', path: '/admin/feedback', icon: MessageSquare },
    { label: 'supporters', path: '/admin/supporters', icon: Heart },
    { label: 'activity_log', path: '/admin/activity', icon: Activity },
    { label: 'system_settings', path: '/admin/system', icon: Sliders },
  ];

  return (
    <div className="h-screen flex flex-col bg-paper overflow-hidden text-ink">
      {/* Admin Top Navbar Header */}
      <nav className="h-[64px] border-b border-line flex items-center justify-between px-4 sm:px-8 bg-paper-raised select-none z-30 shrink-0">
        <div className="flex items-center gap-3">
          <Link to="/admin" className="flex items-center gap-2 select-none group">
            <Logo size="md" />
          </Link>
          <span className="hidden sm:flex font-mono text-[10px] text-signal border border-signal px-1.5 py-0.5 uppercase tracking-wider font-bold items-center gap-1 animate-pulse">
            <ShieldAlert className="w-3 h-3" />
            admin_console
          </span>
        </div>
        
        <div className="flex items-center gap-2 sm:gap-5 font-mono text-[12px] text-ink-soft">
          {user && (
            <Link
              to="/settings"
              className="flex items-center gap-2 px-2.5 py-1 border border-line hover:border-signal bg-paper hover:bg-paper-raised transition-all group"
              title="Admin Profile Settings"
            >
              <Avatar user={user} size="xs" showStatus={true} statusOnline={true} />
              <span className="hidden sm:inline text-ink font-bold group-hover:text-signal transition-colors max-w-[140px] truncate">
                {user.name || user.email.split('@')[0]}
              </span>
              <span className="text-[9px] uppercase font-bold px-1.5 py-0.2 border border-signal text-signal bg-signal/5">
                ADMIN
              </span>
            </Link>
          )}


          <button
            type="button"
            onClick={() => setIsNavOpen((open) => !open)}
            className="lg:hidden p-2 border border-line bg-paper hover:bg-paper-raised text-ink cursor-pointer"
            aria-label={isNavOpen ? 'Close admin navigation' : 'Open admin navigation'}
            aria-expanded={isNavOpen}
          >
            {isNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </nav>
      {isMaintenanceActive && (
        <div className="bg-signal/10 border-b border-signal text-signal px-4 sm:px-8 py-2 font-mono text-xs flex items-center justify-between z-20 shrink-0">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0 animate-pulse" />
            <span>[!] MAINTENANCE MODE ACTIVE: Non-administrator access to workspace routes is frozen.</span>
          </div>
          <Link
            to="/admin/system"
            className="underline hover:text-ink transition-colors font-bold uppercase text-[11px]"
          >
            manage_settings()
          </Link>
        </div>
      )}

      {/* Main split grid */}
      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar Nav */}
        {isNavOpen && (
          <div
            className="fixed inset-0 top-[64px] z-20 bg-ink/40 lg:hidden"
            onClick={() => setIsNavOpen(false)}
          />
        )}
        <aside className={`fixed lg:static top-[64px] bottom-0 lg:top-auto lg:bottom-auto left-0 z-20 lg:z-10 w-[min(280px,88vw)] lg:w-[240px] border-r border-line bg-paper flex flex-col justify-between py-6 select-none overflow-y-auto shrink-0 transition-transform duration-200 lg:translate-x-0 ${isNavOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex flex-col gap-1 px-4">
            <div className="font-mono text-[11px] text-signal tracking-wider px-3 mb-2">// admin_nav</div>
            {adminMenuItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsNavOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 font-mono text-[13px] border transition-colors ${
                    isActive
                      ? 'bg-ink text-paper border-ink shadow-hard-signal'
                      : 'text-ink-soft border-transparent hover:text-ink hover:bg-paper-raised hover:border-line'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </Link>
              );
            })}
          </div>

          <div className="px-4 border-t border-line pt-4 mx-4 mt-6 flex flex-col gap-2">
            <a
              href="https://github.com/kurarensu16/diagrid"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center justify-center gap-1.5 hover:text-ink hover:border-ink transition-colors text-ink-soft uppercase border border-line px-3 py-2 bg-paper font-mono text-[12px] cursor-pointer"
              title="GitHub Repository"
            >
              github_repo()
            </a>

            <button 
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-1.5 hover:text-signal hover:border-signal transition-colors text-ink uppercase border border-line px-3 py-2 bg-paper font-mono text-[12px] cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              sign_out()
            </button>
          </div>
        </aside>

        {/* Content Area */}
        <main className="flex-1 min-w-0 overflow-y-auto bg-paper flex flex-col">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
