import { motion } from 'framer-motion';
import { Compass, Cpu, Home, LayoutDashboard, Play, ShieldCheck, User, X } from 'lucide-react';
import { PAGES, type LabCategory, type PageId } from '../../app/pages';
import { Link, navigate } from '../../app/router';
import { useAuth } from '../../state/authStore';
import { useEngine } from '../../state/engineStore';

const CATEGORIES: LabCategory[] = [
  'Core Virtualization & Topology',
  'Scheduling & Performance',
  'Memory, Storage, Network & Security',
];

export function Sidebar({
  page,
  onNavigate,
  mobileOpen,
  onCloseMobile,
  onReplayIntro,
}: {
  page: PageId;
  onNavigate: (p: PageId) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onReplayIntro?: () => void;
}) {
  const snap = useEngine((s) => s.snapshot);
  const link = useEngine((s) => s.link);
  const authUser = useAuth((s) => s.user);

  const badgeFor = (id: PageId): string | null => {
    if (!snap) return null;
    switch (id) {
      case 'command':
        return `t${snap.clock.tick}`;
      case 'cpu3d':
        return `${snap.hosts.reduce((a, h) => a + h.cores.length, 0)}c`;
      case 'vms':
        return `${snap.vms.length}vm`;
      case 'scheduler':
        return snap.config.scheduler === 'RoundRobin'
          ? 'RR'
          : snap.config.scheduler === 'WeightedFair'
          ? 'WFQ'
          : snap.config.scheduler;
      case 'memory':
        return snap.memory ? `${snap.memory.tlb.occupancy}/${snap.memory.tlb.capacity}` : null;
      case 'paging':
        return snap.paging ? `${snap.paging.frames.length}f` : null;
      case 'migration':
        return snap.migration?.activeSession?.state ?? null;
      case 'storage':
        return snap.storage ? `${snap.storage.disks.length}d` : null;
      case 'network':
        return snap.network ? `${snap.network.switches.length}sw` : null;
      case 'security':
        return snap.security ? `${snap.security.boundaries.length}bd` : null;
      case 'analytics':
        return `${(snap.metrics?.totalUtilizationPct ?? 0).toFixed(0)}%`;
      case 'history':
        return '6×';
      default:
        return null;
    }
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-backdrop open"
          onClick={onCloseMobile}
          aria-hidden
        />
      )}
      <nav
        className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}
        aria-label="Laboratories"
      >
        <div className="sidebar-brand-row">
          <Link
            to="/"
            className="sidebar-brand"
            title="Return to VIRTUSIM Main Hub"
            onClick={onCloseMobile}
          >
            <div className="logo" aria-hidden>
              VS
            </div>
            <div className="sidebar-brand-text">
              <span className="sidebar-brand-title">VIRTUSIM</span>
              <span className="sidebar-brand-sub">ENGINEERING LAB</span>
            </div>
          </Link>
          {mobileOpen && onCloseMobile && (
            <button
              type="button"
              className="icon-btn"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div className="sidebar-site-links">
          <Link
            to="/"
            className="sidebar-site-btn"
            title="Main Hub / Control Room Globe (/)"
            onClick={onCloseMobile}
          >
            <Home size={12} />
            <span>Main Hub</span>
          </Link>
          <Link
            to="/labs"
            className="sidebar-site-btn"
            title="Choose a Laboratory (/labs)"
            onClick={onCloseMobile}
          >
            <Compass size={12} />
            <span>All Labs</span>
          </Link>
          {authUser && (
            <Link
              to="/dashboard"
              className="sidebar-site-btn"
              title="Personal User Dashboard (/dashboard)"
              onClick={onCloseMobile}
            >
              <LayoutDashboard size={12} />
              <span>Dashboard</span>
            </Link>
          )}
          {authUser && (
            <Link
              to="/profile"
              className="sidebar-site-btn"
              title="Account Profile & Feedback (/profile)"
              onClick={onCloseMobile}
            >
              <User size={12} />
              <span>Profile</span>
            </Link>
          )}
          {authUser?.role === 'SUPER_ADMIN' && (
            <Link
              to="/admin"
              className="sidebar-site-btn"
              title="Super Admin Console (/admin)"
              onClick={onCloseMobile}
            >
              <ShieldCheck size={12} />
              <span>Admin</span>
            </Link>
          )}
        </div>

        <button
          type="button"
          className="sidebar-cpu-shortcut"
          onClick={() => {
            onCloseMobile?.();
            navigate('/labs/cpu-virtualization');
          }}
          title="CPU Virtualization Guided Workspace (/labs/cpu-virtualization)"
        >
          <Cpu size={14} style={{ flexShrink: 0 }} />
          <span className="nav-label">CPU Virtualization Lab</span>
        </button>

        {CATEGORIES.map((category) => {
          const items = PAGES.filter((p) => p.category === category);
          return (
            <div key={category} className="sidebar-group">
              <div className="nav-group-label">{category}</div>
              {items.map((p) => {
                const Icon = p.icon;
                const active = page === p.id;
                const badge = badgeFor(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`nav-btn ${active ? 'active' : ''}`}
                    onClick={() => {
                      onNavigate(p.id);
                      onCloseMobile?.();
                    }}
                    aria-current={active ? 'page' : undefined}
                    title={`${p.label} (${p.path})`}
                  >
                    {active && <motion.span layoutId="nexus-active-nav" className="nav-active-bar" />}
                    <Icon size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                    <span className="nav-label">{p.shortLabel}</span>
                    {badge && <span className="nav-badge">{badge}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}

        <div className="sidebar-footer">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>ENGINE</span>
            <span style={{ color: link === 'online' ? 'var(--st-ok)' : 'var(--st-error)' }}>
              {link.toUpperCase()}
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>CLOCK</span>
            <span>1000 µs LOGICAL</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>MODE</span>
            <span style={{ color: 'var(--brand)' }}>DETERMINISTIC</span>
          </div>
          {onReplayIntro && (
            <button
              type="button"
              className="btn-xs"
              style={{ marginTop: 8, width: '100%', justifyContent: 'center' }}
              onClick={() => {
                onCloseMobile?.();
                onReplayIntro();
              }}
            >
              <Play size={11} /> Replay Launch Sequence
            </button>
          )}
        </div>
      </nav>
    </>
  );
}
