import { motion } from 'framer-motion';
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  FlaskConical,
  Home,
  Layers,
  RotateCcw,
  Settings,
} from 'lucide-react';
import { navigate, useLocation } from '../../app/router';
import { VirtusimCubeLogo } from '../sequence/LaunchSequence';
import { useEngine } from '../../state/engineStore';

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
}: {
  activeId?: HubNavId;
  onReplayIntro: () => void;
}) {
  const { pathname } = useLocation();
  const link = useEngine((s) => s.link);
  const snap = useEngine((s) => s.snapshot);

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

  return (
    <aside className="hub-sidebar" aria-label="Main Navigation">
      <div
        className="hub-sidebar-brand"
        onClick={() => navigate('/')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') navigate('/');
        }}
      >
        <div className="hub-sidebar-logo-box">
          <VirtusimCubeLogo size={28} />
        </div>
        <div className="hub-sidebar-brand-copy">
          <span className="hub-sidebar-brand-text">VIRTUSIM</span>
          <span className="hub-sidebar-brand-sub">VIRTUALIZATION LAB</span>
        </div>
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
              onClick={() => navigate(item.path)}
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
                <Icon size={16} strokeWidth={1.9} />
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
            PURE SOFTWARE SIMULATION · TICK #{snap?.clock?.tick ?? 0}
          </div>
        </div>

        <button type="button" className="hub-replay-btn" onClick={onReplayIntro}>
          <RotateCcw size={13} />
          <span>Replay Intro Sequence</span>
        </button>
      </div>
    </aside>
  );
}
