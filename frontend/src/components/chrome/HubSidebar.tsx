import { motion } from 'framer-motion';
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  FlaskConical,
  Home,
  Layers,
  Moon,
  RotateCcw,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { navigate, useLocation } from '../../app/router';
import { VirtusimCubeLogo } from '../sequence/LaunchSequence';
import { authStore, useAuth } from '../../state/authStore';
import { useEngine } from '../../state/engineStore';
import { toggleThemeMode, useThemeMode } from '../../theme/themeMode';

export type HubNavId = 'home' | 'labs' | 'experiments' | 'analytics' | 'docs' | 'settings';

const HUB_ITEMS: { id: HubNavId; label: string; path: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Home', path: '/', icon: Home },
  { id: 'labs', label: 'Laboratories', path: '/labs', icon: Layers },
  { id: 'experiments', label: 'Experiments', path: '/labs/experiments', icon: FlaskConical },
  { id: 'analytics', label: 'Analytics', path: '/labs/analytics', icon: BarChart3 },
  { id: 'docs', label: 'Documentation', path: '/documentation', icon: BookOpen },
  { id: 'settings', label: 'Settings', path: '/settings', icon: Settings },
];

export function HubSidebar({
  activeId,
  onReplayIntro,
  mobileOpen,
  onCloseMobile,
}: {
  activeId?: HubNavId;
  onReplayIntro: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}) {
  const { pathname } = useLocation();
  const link = useEngine((s) => s.link);
  const snap = useEngine((s) => s.snapshot);
  const authUser = useAuth((s) => s.user);
  const themeMode = useThemeMode();

  const resolvedActive: HubNavId =
    activeId ??
    (pathname === '/labs'
      ? 'labs'
      : pathname === '/labs/experiments'
      ? 'experiments'
      : pathname === '/labs/analytics'
      ? 'analytics'
      : pathname === '/documentation'
      ? 'docs'
      : pathname === '/settings'
      ? 'settings'
      : 'home');

  const handleNav = (path: string) => {
    onCloseMobile?.();
    navigate(path);
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="hub-sidebar-backdrop open"
          onClick={onCloseMobile}
          aria-hidden
        />
      )}
      <aside className={`hub-sidebar ${mobileOpen ? 'mobile-open' : ''}`} aria-label="Main Navigation">
        <div className="hub-sidebar-brand-row">
          <div
            className="hub-sidebar-brand"
            onClick={() => handleNav('/')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') handleNav('/');
            }}
          >
            <div className="hub-sidebar-logo-box">
              <VirtusimCubeLogo size={26} />
            </div>
            <div className="hub-sidebar-brand-copy">
              <span className="hub-sidebar-brand-text">VIRTUSIM</span>
              <span className="hub-sidebar-brand-sub">VIRTUALIZATION LAB</span>
            </div>
          </div>
          {onCloseMobile && (
            <button
              type="button"
              className="hub-mobile-close-btn"
              onClick={onCloseMobile}
              aria-label="Close navigation"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div className="hub-sidebar-section-label">PLATFORM NAVIGATION</div>

        <nav className="hub-sidebar-nav">
          {HUB_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = resolvedActive === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`hub-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => handleNav(item.path)}
                aria-current={isActive ? 'page' : undefined}
              >
                {isActive && (
                  <motion.span
                    layoutId="hub-nav-active-pill"
                    className="hub-nav-active-bg"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  />
                )}
                <span className="hub-nav-icon-wrap">
                  <Icon size={16} strokeWidth={1.85} />
                </span>
                <span className="hub-nav-label">{item.label}</span>
                <ChevronRight
                  size={13}
                  className={`hub-nav-chevron ${isActive ? 'visible' : ''}`}
                />
              </button>
            );
          })}
        </nav>

        <div className="hub-sidebar-footer">
          <div className="hub-engine-status-card">
            <div className="hub-engine-status">
              <span
                className={`hub-status-dot ${link === 'online' ? 'online' : 'connecting'}`}
              />
              <span>ENGINE: {link.toUpperCase()}</span>
            </div>
            <div className="hub-engine-sub mono">
              SIMULATED C++17 · TICK #{snap?.clock?.tick ?? 0}
            </div>
          </div>

          <button
            type="button"
            className="hub-replay-btn"
            onClick={toggleThemeMode}
            title={`Switch to ${themeMode === 'light' ? 'Charcoal Dark' : 'Warm Off-White Light'} workspace theme`}
          >
            {themeMode === 'light' ? <Moon size={13} /> : <Sun size={13} />}
            <span>{themeMode === 'light' ? 'Dark Workspace' : 'Light Workspace'}</span>
          </button>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            {authUser ? (
              <>
                <button
                  type="button"
                  className="btn-xs"
                  onClick={() => {
                    onCloseMobile?.();
                    navigate('/dashboard');
                  }}
                >
                  Dashboard
                </button>
                <button
                  type="button"
                  className="btn-xs"
                  onClick={() => {
                    onCloseMobile?.();
                    navigate('/profile');
                  }}
                >
                  Profile
                </button>
                {authUser.role === 'SUPER_ADMIN' && (
                  <button
                    type="button"
                    className="btn-xs primary"
                    onClick={() => {
                      onCloseMobile?.();
                      navigate('/admin');
                    }}
                  >
                    Admin
                  </button>
                )}
                <button
                  type="button"
                  className="btn-xs"
                  onClick={async () => {
                    onCloseMobile?.();
                    await authStore.logout();
                    navigate('/login');
                  }}
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-xs primary"
                  onClick={() => {
                    onCloseMobile?.();
                    navigate('/login');
                  }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className="btn-xs"
                  onClick={() => {
                    onCloseMobile?.();
                    navigate('/signup');
                  }}
                >
                  Sign Up
                </button>
              </>
            )}
          </div>

          <button type="button" className="hub-replay-btn" onClick={() => { onCloseMobile?.(); onReplayIntro(); }}>
            <RotateCcw size={13} />
            <span>Replay Intro Sequence</span>
          </button>
        </div>
      </aside>
    </>
  );
}
