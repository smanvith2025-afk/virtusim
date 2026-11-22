import { useState } from 'react';
import { Cpu, Layers, Sparkles } from 'lucide-react';
import { api } from '../api/rest';
import { engineStore, useEngine } from '../state/engineStore';
import { ControlPanel } from '../components/command/ControlPanel';
import { EventFeed } from '../components/command/EventFeed';
import { Floorplan } from '../components/command/Floorplan';
import { KpiStrip } from '../components/command/KpiStrip';
import { VmTable, WorkloadTable } from '../components/command/Tables';
import { ExecutionTimeline } from '../components/timeline/ExecutionTimeline';
import { Nexus3DCanvas } from '../components/three/Nexus3DCanvas';
import { Panel } from '../components/ui/Panel';

export function CommandCenter() {
  const snap = useEngine((s) => s.snapshot);
  const link = useEngine((s) => s.link);
  const health = useEngine((s) => s.health);
  const busy = useEngine((s) => s.busy);
  const [topoView, setTopoView] = useState<'both' | '3d' | '2d'>('both');

  if (!snap) {
    return (
      <div className="panel" style={{ padding: 24 }}>
        <div className="mono" style={{ color: 'var(--cyan)', marginBottom: 6 }}>
          {link === 'online' ? 'INITIALIZING ENGINE TELEMETRY SNAPSHOT…' : 'ENGINE LINK OFFLINE // WAITING FOR C++17 BACKEND'}
        </div>
        <div className="dim">
          Ensure the deterministic simulation server is running on <code>127.0.0.1:18080</code> (<code>build\backend\Debug\virtusim_server.exe</code>).
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="lab-banner">
        <div>
          <div className="lab-banner-title">
            <Cpu size={16} style={{ color: 'var(--cyan)' }} />
            <h1>Virtualization Command Center</h1>
            <span className="tag cyan">NEXUS TELEMETRY</span>
            <span className="tag violet">{snap.config.scheduler}</span>
          </div>
          <div className="lab-banner-sub">
            Real-time 3D virtual data-center topology, physical core dispatch, vCPU context switching, and deterministic logical clock telemetry.
          </div>
        </div>
        <div className="lab-banner-controls">
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => engineStore.exec(() => api.loadPreset('default-lab', snap.config.seed))}
          >
            <Sparkles size={13} /> Load Dual-Host Contention Lab
          </button>
          <div className="seg" style={{ height: 30 }}>
            {(
              [
                ['both', '3D + 2D'],
                ['3d', '3D Data-Center'],
                ['2d', '2D Floorplan'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={topoView === id ? 'on' : ''}
                onClick={() => setTopoView(id)}
                style={{ padding: '0 10px' }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <KpiStrip snap={snap} />

      <div className="cc-grid">
        <div className="stack">
          {(topoView === 'both' || topoView === '3d') && (
            <Panel
              title="3D Virtual Data-Center & Hypervisor Mapping"
              tag={<span className="tag cyan">live engine state</span>}
              meta={
                <span>
                  <Layers size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                  Orbit · Zoom · Click any 3D Core to inspect
                </span>
              }
            >
              <Nexus3DCanvas snap={snap} />
            </Panel>
          )}

          {(topoView === 'both' || topoView === '2d') && <Floorplan snap={snap} />}

          <ExecutionTimeline snap={snap} showContextSwitchTable={false} />
          <VmTable snap={snap} />
          <WorkloadTable snap={snap} />
        </div>

        <div className="stack">
          <ControlPanel snap={snap} online={link === 'online'} />
          <EventFeed />
        </div>
      </div>

      <p className="disclaimer">
        {health?.disclaimer ?? 'Pure simulation.'} All utilization, timing, context-switch and memory figures are simulated values produced by
        the deterministic C++17 engine (logical clock, {snap.clock.timestepUs} µs timestep, seed {snap.config.seed}, state digest{' '}
        <span className="mono">{snap.digest}</span>).
      </p>
    </div>
  );
}
