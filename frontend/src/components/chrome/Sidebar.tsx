import { motion } from 'framer-motion';
import { Compass, Home } from 'lucide-react';
import { PAGES, type PageId } from '../../app/pages';
import { Link, navigate } from '../../app/router';
import { useEngine } from '../../state/engineStore';

export function Sidebar({ page, onNavigate }: { page: PageId; onNavigate: (p: PageId) => void }) {
  const snap = useEngine((s) => s.snapshot);
  const link = useEngine((s) => s.link);

  const activeLabs = PAGES.filter((p) => !p.milestone);
  const plannedLabs = PAGES.filter((p) => p.milestone);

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
      case 'analytics':
        return `${(snap.metrics?.totalUtilizationPct ?? 0).toFixed(0)}%`;
      case 'history':
        return '5×';
      default:
        return null;
    }
  };

  return (
    <nav className="sidebar" aria-label="Laboratories">
      <Link to="/" className="sidebar-brand" title="Return to VIRTUSIM Homepage">
        <div className="logo" aria-hidden>
          VS
        </div>
        <div className="sidebar-brand-text">
          <span className="sidebar-brand-title">VIRTUSIM</span>
          <span className="sidebar-brand-sub">ENGINEERING LAB</span>
        </div>
      </Link>

      <div className="sidebar-site-links">
        <Link to="/" className="sidebar-site-btn" title="Main Hub / Command Center (/)">
          <Home size={11} />
          <span>Main Hub</span>
        </Link>
        <Link to="/labs" className="sidebar-site-btn" title="Choose a Laboratory (/labs)">
          <Compass size={11} />
          <span>All Labs</span>
        </Link>
      </div>

      <button
        type="button"
        className="nav-btn"
        style={{ border: '1px solid rgba(56, 189, 248, 0.35)', background: 'rgba(56, 189, 248, 0.08)', color: '#f1f5f9' }}
        onClick={() => navigate('/labs/cpu-virtualization')}
        title="CPU Virtualization Lab (Screens 8–11)"
      >
        <span className="nav-label">★ CPU Virtualization Lab</span>
      </button>

      <div className="nav-group-label">Active Laboratories</div>
      {activeLabs.map((p) => {
        const Icon = p.icon;
        const active = page === p.id;
        const badge = badgeFor(p.id);
        return (
          <button
            key={p.id}
            className={`nav-btn ${active ? 'active' : ''}`}
            onClick={() => {
              onNavigate(p.id);
              navigate(p.path);
            }}
            aria-current={active ? 'page' : undefined}
            title={`${p.label} (${p.path})`}
          >
            {active && <motion.span layoutId="nexus-active-nav" className="nav-active-bar" />}
            <Icon size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
            <span className="nav-label">{p.label}</span>
            {badge && <span className="nav-badge">{badge}</span>}
          </button>
        );
      })}

      <div className="nav-group-label" style={{ marginTop: 8 }}>
        Planned Modules
      </div>
      {plannedLabs.map((p) => {
        const Icon = p.icon;
        const active = page === p.id;
        return (
          <button
            key={p.id}
            className={`nav-btn planned ${active ? 'active' : ''}`}
            onClick={() => {
              onNavigate(p.id);
              navigate(p.path);
            }}
            aria-current={active ? 'page' : undefined}
            title={`${p.label} (planned ${p.milestone})`}
          >
            {active && <motion.span layoutId="nexus-active-nav" className="nav-active-bar" />}
            <Icon size={16} strokeWidth={1.6} style={{ flexShrink: 0 }} />
            <span className="nav-label">{p.label}</span>
            <span className="nav-badge">{p.milestone}</span>
          </button>
        );
      })}

      <div className="sidebar-footer">
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>ENGINE</span>
          <span style={{ color: link === 'online' ? 'var(--st-ok)' : 'var(--st-error)' }}>{link.toUpperCase()}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>CLOCK</span>
          <span>1000 µs LOGICAL</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>MODE</span>
          <span style={{ color: 'var(--cyan)' }}>DETERMINISTIC</span>
        </div>
      </div>
    </nav>
  );
}
