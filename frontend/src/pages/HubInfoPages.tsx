import { useState } from 'react';
import { ArrowRight, CheckCircle2, Cpu, Menu, Moon, Play, RotateCcw, Sliders, Sun } from 'lucide-react';
import { api } from '../api/rest';
import { navigate } from '../app/router';
import { HubSidebar } from '../components/chrome/HubSidebar';
import { engineStore, useEngine } from '../state/engineStore';
import { toggleThemeMode, useThemeMode } from '../theme/themeMode';

export function DocumentationHubPage({ onReplayIntro }: { onReplayIntro: () => void }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="hub-layout">
      <HubSidebar
        activeId="docs"
        onReplayIntro={onReplayIntro}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />
      <div className="hub-main-stage labs-selection-stage" style={{ overflowY: 'auto' }}>
        <div className="labs-selection-container" style={{ maxWidth: 1120 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <button
              type="button"
              className="hub-mobile-menu-btn"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={16} />
            </button>
            <div className="labs-selection-breadcrumb" style={{ marginBottom: 0 }}>Platform Reference</div>
          </div>
          <h1 className="labs-selection-title">Architecture &amp; Technical Documentation</h1>
          <p className="labs-selection-sub">
            Deterministic C++17 discrete-event virtualization simulation engine across 11 educational domains.
          </p>

          <div className="docs-grid" style={{ marginTop: 28 }}>
            <div className="doc-block">
              <span className="tag cyan" style={{ alignSelf: 'flex-start' }}>
                01 // DETERMINISTIC CLOCK
              </span>
              <h3>1,000 µs Logical Timestep</h3>
              <p>
                Simulation time is strictly decoupled from browser rendering frame rates. Every tick advances simulated
                time by 1.00 ms through arrival activation, context-switch countdown, preemption, core dispatch, and
                burst execution.
              </p>
              <div className="doc-kv-list">
                <div className="doc-kv-row">
                  <span>Initial Timestep</span>
                  <span>1,000 µs (1 ms)</span>
                </div>
                <div className="doc-kv-row">
                  <span>PRNG Engine</span>
                  <span>Seeded MT19937_64</span>
                </div>
                <div className="doc-kv-row">
                  <span>Persistence Schema</span>
                  <span>SQLite v4</span>
                </div>
                <div className="doc-kv-row">
                  <span>State Digest</span>
                  <span>64-bit FNV-1a</span>
                </div>
              </div>
            </div>

            <div className="doc-block">
              <span className="tag cyan" style={{ alignSelf: 'flex-start' }}>
                02 // SCHEDULER POLICIES
              </span>
              <h3>6 Hypervisor Schedulers</h3>
              <p>
                Supports First-Come First-Served (FCFS), Round Robin (configurable quantum), Preemptive/Non-Preemptive
                Priority (with aging), Shortest Job First (SJF), Shortest Remaining Time First (SRTF), and Weighted Fair Queueing (WFQ).
              </p>
              <div className="doc-kv-list">
                <div className="doc-kv-row">
                  <span>Multi-vCPU Rule</span>
                  <span>Strict Single-Core Execution</span>
                </div>
                <div className="doc-kv-row">
                  <span>Memory &amp; Paging</span>
                  <span>2D SLAT/EPT + FIFO/LRU/OPT/Clock</span>
                </div>
                <div className="doc-kv-row">
                  <span>Migration Modes</span>
                  <span>Cold · Warm · Live Pre-Copy · Post-Copy</span>
                </div>
                <div className="doc-kv-row">
                  <span>Fairness Metric</span>
                  <span>Jain’s Fairness Index</span>
                </div>
              </div>
            </div>

            <div className="doc-block">
              <span className="tag cyan" style={{ alignSelf: 'flex-start' }}>
                03 // PURE SIMULATION
              </span>
              <h3>Simulation Safety &amp; Scope</h3>
              <p>
                VIRTUSIM is a pure software simulation laboratory covering CPU, Memory, Paging, VM Lifecycle, Scheduling,
                Migration, Virtio Storage, SDN Networking, and Security Isolation. No real hardware virtualization extensions (VT-x, AMD-V, KVM) are invoked.
              </p>
              <div style={{ marginTop: 'auto', paddingTop: 14 }}>
                <button
                  type="button"
                  className="hub-primary-cta"
                  onClick={() => navigate('/labs/cpu-virtualization')}
                >
                  <span>Open CPU Virtualization Lab</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsHubPage({ onReplayIntro }: { onReplayIntro: () => void }) {
  const snap = useEngine((s) => s.snapshot);
  const link = useEngine((s) => s.link);
  const busy = useEngine((s) => s.busy);
  const themeMode = useThemeMode();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="hub-layout">
      <HubSidebar
        activeId="settings"
        onReplayIntro={onReplayIntro}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />
      <div className="hub-main-stage labs-selection-stage" style={{ overflowY: 'auto' }}>
        <div className="labs-selection-container" style={{ maxWidth: 960 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <button
              type="button"
              className="hub-mobile-menu-btn"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={16} />
            </button>
            <div className="labs-selection-breadcrumb" style={{ marginBottom: 0 }}>System Configuration</div>
          </div>
          <h1 className="labs-selection-title">Simulation Platform Settings</h1>
          <p className="labs-selection-sub">
            Manage C++17 simulation engine presets, deterministic PRNG seeds, workspace appearance, and startup sequences.
          </p>

          <div className="docs-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', marginTop: 28 }}>
            <div className="doc-block">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cpu size={18} style={{ color: 'var(--cyan)' }} />
                <h3>C++17 Engine Control</h3>
              </div>
              <p>
                Current link status: <strong style={{ color: link === 'online' ? 'var(--st-ok)' : 'var(--st-overloaded)' }}>{link.toUpperCase()}</strong> ·
                Logical Tick: <span className="mono">t{snap?.clock.tick ?? 0}</span> · Seed:{' '}
                <span className="mono">{snap ? snap.config.seed : '—'}</span>
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                <button
                  type="button"
                  className="s9-ctrl-btn primary"
                  disabled={busy || link !== 'online'}
                  onClick={() => engineStore.exec(() => api.loadPreset('default-lab', 42))}
                >
                  <CheckCircle2 size={14} /> Load Default 2-Host Lab
                </button>
                <button
                  type="button"
                  className="s9-ctrl-btn"
                  disabled={busy || link !== 'online'}
                  onClick={() => engineStore.exec(() => api.reset(42, 1000))}
                >
                  <RotateCcw size={14} /> Reset Engine (Seed 42)
                </button>
              </div>
            </div>

            <div className="doc-block">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sliders size={18} style={{ color: 'var(--brand)' }} />
                <h3>Appearance &amp; Intro Sequence</h3>
              </div>
              <p>
                Toggle between the warm off-white Light Workspace and soft charcoal Dark Workspace while keeping 3D
                simulation optical chambers crisp, or replay the 5-scene Launch Sequence.
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                <button type="button" className="s9-ctrl-btn" onClick={toggleThemeMode}>
                  {themeMode === 'light' ? <Moon size={14} /> : <Sun size={14} />}
                  <span>Switch to {themeMode === 'light' ? 'Dark' : 'Light'} Theme</span>
                </button>
                <button type="button" className="hub-primary-cta" onClick={onReplayIntro}>
                  <Play size={14} /> Replay Launch Sequence
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
