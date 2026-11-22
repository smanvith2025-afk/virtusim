import { Link } from '../../app/router';
import { PAGES } from '../../app/pages';

export function SiteFooter() {
  const activeLabs = PAGES.filter((p) => !p.milestone);
  const plannedLabs = PAGES.filter((p) => p.milestone);

  return (
    <footer className="site-footer">
      <div className="site-container">
        <div className="site-footer-grid">
          <div className="site-footer-col">
            <div className="site-brand" style={{ marginBottom: 6 }}>
              <div className="site-brand-mark">VS</div>
              <div className="site-brand-meta">
                <span className="site-brand-name">VIRTUSIM</span>
                <span className="site-brand-sub">Virtualization Intelligence &amp; Resource Simulation</span>
              </div>
            </div>
            <p className="dim" style={{ fontSize: 12.5, lineHeight: 1.6, margin: 0, maxWidth: 360 }}>
              An interactive, deterministic C++17 virtualization laboratory designed for studying CPU multiplexing,
              hypervisor scheduling algorithms, virtual machine management, and systems telemetry.
            </p>
            <div className="mono faint" style={{ fontSize: 11, marginTop: 6 }}>
              ARCHITECTURE: C++17 ENGINE · REST + WEBSOCKET · SQLITE v2 · REACT + THREE.JS
            </div>
          </div>

          <div className="site-footer-col">
            <h4>Platform Navigation</h4>
            <Link to="/" className="site-footer-link">Home</Link>
            <Link to="/#about" className="site-footer-link">About Platform</Link>
            <Link to="/#virtualization" className="site-footer-link">Virtualization Concepts</Link>
            <Link to="/labs" className="site-footer-link">Laboratories Catalogue</Link>
            <Link to="/#how-it-works" className="site-footer-link">How VIRTUSIM Works</Link>
            <Link to="/#documentation" className="site-footer-link">Technical Documentation</Link>
          </div>

          <div className="site-footer-col">
            <h4>Active Laboratories</h4>
            {activeLabs.map((lab) => (
              <Link key={lab.id} to={lab.path} className="site-footer-link">
                {lab.label}
              </Link>
            ))}
          </div>

          <div className="site-footer-col">
            <h4>Planned Modules &amp; Specs</h4>
            {plannedLabs.map((lab) => (
              <Link key={lab.id} to={lab.path} className="site-footer-link">
                {lab.label} ({lab.milestone})
              </Link>
            ))}
            <div style={{ marginTop: 8, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <div className="mono faint" style={{ fontSize: 10.5, lineHeight: 1.6 }}>
                CLOCK STEP: 1,000 µs (1.00 ms)
                <br />
                STATE DIGEST: 64-BIT FNV-1a
                <br />
                PRNG: SEEDED MT19937_64
              </div>
            </div>
          </div>
        </div>

        <div className="site-footer-bottom">
          <div>
            <strong style={{ color: 'var(--st-overloaded)' }}>SIMULATION DISCLAIMER:</strong> VIRTUSIM is a pure
            deterministic software simulation laboratory. All CPU utilization, latency, memory, and context-switch
            measurements are <strong>simulated</strong>. It is not a real hypervisor, never executes guest operating
            systems, and never invokes hardware virtualization extensions (Intel VT-x, AMD-V, or KVM).
          </div>
          <div className="mono">VIRTUSIM // DETERMINISTIC SYSTEMS ENGINEERING PLATFORM</div>
        </div>
      </div>
    </footer>
  );
}
