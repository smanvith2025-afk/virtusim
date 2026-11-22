import { ArrowUpRight } from 'lucide-react';
import { Link, useLocation } from '../../app/router';
import { useEngine } from '../../state/engineStore';

export function SiteNavbar() {
  const { pathname, hash } = useLocation();
  const link = useEngine((s) => s.link);

  const isHome = pathname === '/' && !hash;
  const isAbout = pathname === '/' && hash === '#about';
  const isVirt = pathname === '/' && hash === '#virtualization';
  const isDocs = pathname === '/' && hash === '#documentation';
  const isLabs = pathname === '/labs' || pathname.startsWith('/labs/');

  return (
    <header className="site-nav">
      <div className="site-nav-inner">
        <Link to="/" className="site-brand" aria-label="VIRTUSIM Home">
          <div className="site-brand-mark">VS</div>
          <div className="site-brand-meta">
            <span className="site-brand-name">VIRTUSIM</span>
            <span className="site-brand-sub">Virtualization Laboratory</span>
          </div>
        </Link>

        <nav className="site-nav-links" aria-label="Primary Navigation">
          <Link to="/" className={`site-nav-link ${isHome ? 'active' : ''}`}>
            Home
          </Link>
          <Link to="/#about" className={`site-nav-link ${isAbout ? 'active' : ''}`}>
            About
          </Link>
          <Link to="/#virtualization" className={`site-nav-link ${isVirt ? 'active' : ''}`}>
            Virtualization
          </Link>
          <Link to="/labs" className={`site-nav-link ${isLabs ? 'active' : ''}`}>
            Laboratories
          </Link>
          <Link to="/#documentation" className={`site-nav-link ${isDocs ? 'active' : ''}`}>
            Documentation
          </Link>
        </nav>

        <div className="site-nav-actions">
          <div
            className="site-engine-pill"
            title="Live connection status to the deterministic C++17 simulation engine"
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: link === 'online' ? 'var(--st-ok)' : 'var(--st-overloaded)',
              }}
            />
            <span>ENGINE: {link.toUpperCase()}</span>
          </div>
          <Link to="/labs/command-center" className="site-cta-btn">
            <span>Launch Platform</span>
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </div>
    </header>
  );
}
