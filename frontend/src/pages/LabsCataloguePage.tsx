import { useState } from 'react';
import { ArrowRight, Play, Sparkles } from 'lucide-react';
import { PAGES, type LabCategory } from '../app/pages';
import { Link, navigate } from '../app/router';
import { api } from '../api/rest';
import { LabSchematic } from '../components/site/LabSchematic';
import { SiteFooter } from '../components/site/SiteFooter';
import { SiteNavbar } from '../components/site/SiteNavbar';
import { engineStore, useEngine } from '../state/engineStore';

const CATEGORIES: ('All Laboratories' | LabCategory)[] = [
  'All Laboratories',
  'Core Virtualization & Topology',
  'Scheduling & Performance',
  'Memory, Storage, Network & Security',
];

export function LabsCataloguePage() {
  const [selectedCategory, setSelectedCategory] = useState<'All Laboratories' | LabCategory>('All Laboratories');
  const snap = useEngine((s) => s.snapshot);
  const link = useEngine((s) => s.link);
  const busy = useEngine((s) => s.busy);

  const filteredLabs =
    selectedCategory === 'All Laboratories'
      ? PAGES
      : PAGES.filter((p) => p.category === selectedCategory);

  const availableCount = PAGES.filter((p) => !p.milestone).length;
  const plannedCount = PAGES.filter((p) => p.milestone).length;

  const handleQuickLaunchPreset = async () => {
    if (link === 'online') {
      await engineStore.exec(() => api.loadPreset('default-lab', snap?.config.seed));
    }
    navigate('/labs/command-center');
  };

  return (
    <div className="site-page">
      <SiteNavbar />

      <section className="site-section" style={{ paddingTop: 48 }}>
        <div className="site-container">
          <div className="section-header" style={{ marginBottom: 24 }}>
            <div>
              <span className="section-kicker">ENGINEERING LABORATORY CATALOGUE</span>
              <h1 className="section-title" style={{ fontSize: 34 }}>
                Virtualization Simulation Laboratories
              </h1>
              <p className="section-subtitle">
                Select an interactive laboratory module to inspect 3D physical CPU cores, provision virtual machines,
                analyse scheduling policies, or run repeatable multi-algorithm benchmarks.
              </p>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="site-secondary-btn"
                disabled={busy}
                onClick={handleQuickLaunchPreset}
                title="Load Dual-Host 5-VM Contention Preset and enter the Command Center"
              >
                <Sparkles size={14} />
                <span>Load Default Lab &amp; Enter</span>
              </button>
              <Link to="/labs/command-center" className="site-cta-btn">
                <Play size={14} />
                <span>Open Command Center</span>
              </Link>
            </div>
          </div>

          {/* Catalogue Filter & Telemetry Bar */}
          <div className="catalogue-toolbar">
            <div className="catalogue-tabs" role="tablist" aria-label="Laboratory categories">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === cat}
                  className={`catalogue-tab ${selectedCategory === cat ? 'active' : ''}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="mono dim" style={{ fontSize: 11.5, display: 'flex', gap: 16, alignItems: 'center' }}>
              <span>
                AVAILABLE: <strong style={{ color: 'var(--st-ok)' }}>{availableCount}</strong>
              </span>
              <span>
                PLANNED: <strong style={{ color: 'var(--text)' }}>{plannedCount}</strong>
              </span>
              <span>
                CLOCK: <strong style={{ color: 'var(--cyan)' }}>t{snap?.clock.tick ?? 0}</strong>
              </span>
            </div>
          </div>

          {/* Laboratory Cards Grid */}
          <div className="labs-catalogue-grid">
            {filteredLabs.map((lab) => {
              const isAvailable = !lab.milestone;
              return (
                <article key={lab.id} className="lab-card">
                  <div className="lab-card-visual">
                    <LabSchematic id={lab.id} />
                    <div className="lab-card-visual-overlay">
                      <span className="tag">{lab.code}</span>
                      <span className={`lab-status-badge ${isAvailable ? 'available' : 'planned'}`}>
                        {isAvailable ? 'Available' : `Planned · ${lab.milestone}`}
                      </span>
                    </div>
                  </div>

                  <div className="lab-card-body">
                    <span className="lab-card-category">{lab.category}</span>
                    <h2 className="lab-card-title">{lab.label}</h2>
                    <p className="lab-card-desc">{lab.summary}</p>

                    <ul className="lab-card-highlights">
                      {lab.highlights.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>

                    <div className="lab-card-footer">
                      <div className="lab-card-modules">
                        {lab.modules.map((m) => (
                          <span key={m} className="tag">
                            {m}
                          </span>
                        ))}
                      </div>
                      <Link to={lab.path} className="lab-card-explore">
                        <span>{isAvailable ? 'Explore Laboratory' : 'View Specification'}</span>
                        <ArrowRight size={13} />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
