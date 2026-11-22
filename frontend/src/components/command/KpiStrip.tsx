import type { Snapshot } from '../../api/types';
import { fmtMiB, fmtPct } from '../../lib/format';

/** Summary values computed directly from the engine snapshot (no client-side simulation). */
export function KpiStrip({ snap }: { snap: Snapshot }) {
  const cores = snap.hosts.flatMap((h) => h.cores);
  const vcpus = snap.vms.flatMap((v) => v.vcpus);
  const busy = cores.filter((c) => c.state === 'executing').length;
  const switching = cores.filter((c) => c.state === 'switching').length;
  const runningVcpus = vcpus.filter((v) => v.state === 'running').length;
  const done = snap.workloads.filter((w) => w.state === 'completed').length;
  const ram = snap.hosts.reduce((a, h) => a + h.ramMiB, 0);
  const alloc = snap.hosts.reduce((a, h) => a + h.allocatedRamMiB, 0);
  const m = snap.metrics;
  const utilRatio = m ? m.totalUtilizationPct / 100 : 0;

  return (
    <div className="kpis">
      <div className="kpi">
        <div className="k">
          <span>Physical Topology</span>
          <span className="mono faint">MAX {snap.config.maxHosts}H</span>
        </div>
        <div className="v">
          {snap.hosts.length}
          <small>hosts · {cores.length} cores</small>
        </div>
        <div className="kpi-bar">
          <i style={{ width: `${(snap.hosts.length / Math.max(1, snap.config.maxHosts)) * 100}%` }} />
        </div>
      </div>

      <div className="kpi">
        <div className="k">
          <span>Active Cores</span>
          <span className="mono faint">{cores.length ? `${Math.round((busy / cores.length) * 100)}%` : '0%'}</span>
        </div>
        <div className="v" style={{ color: busy ? 'var(--cyan)' : switching ? 'var(--violet)' : undefined }}>
          {busy}
          <small>exec{switching ? ` · ${switching} sw` : ` / ${cores.length}`}</small>
        </div>
        <div className="kpi-bar">
          <i
            style={{
              width: `${cores.length ? ((busy + switching) / cores.length) * 100 : 0}%`,
              background: switching && !busy ? 'var(--violet)' : 'var(--cyan)',
            }}
          />
        </div>
      </div>

      <div className="kpi">
        <div className="k">
          <span>Virtual Compute</span>
          <span className="mono faint">{snap.vms.length} VM</span>
        </div>
        <div className="v">
          {runningVcpus}
          <small>/ {vcpus.length} vCPUs</small>
        </div>
        <div className="kpi-bar">
          <i style={{ width: `${vcpus.length ? (runningVcpus / vcpus.length) * 100 : 0}%`, background: '#8b5cf6' }} />
        </div>
      </div>

      <div className="kpi">
        <div className="k">
          <span>Workload Pipeline</span>
          <span className="mono faint">{(m?.throughputPerSec ?? 0).toFixed(0)}/s</span>
        </div>
        <div className="v">
          {done}
          <small>/ {snap.workloads.length} done</small>
        </div>
        <div className="kpi-bar">
          <i
            style={{
              width: `${snap.workloads.length ? (done / snap.workloads.length) * 100 : 0}%`,
              background: 'var(--st-ok)',
            }}
          />
        </div>
      </div>

      <div className="kpi">
        <div className="k">
          <span>CPU Util · Ctx Sw</span>
          <span className="mono faint">{m?.totalPreemptions ?? 0} pre</span>
        </div>
        <div className="v" style={{ color: utilRatio > 0 ? 'var(--cyan)' : undefined }}>
          {fmtPct(utilRatio)}
          <small>· {m?.totalContextSwitches ?? 0} sw</small>
        </div>
        <div className="kpi-bar">
          <i style={{ width: `${Math.min(100, utilRatio * 100)}%` }} />
        </div>
      </div>

      <div className="kpi">
        <div className="k">
          <span>Sim RAM · Fairness</span>
          <span className="mono" style={{ color: 'var(--cyan)' }}>
            J={(m?.jainFairnessIndex ?? 1).toFixed(2)}
          </span>
        </div>
        <div className="v" style={{ fontSize: 15 }}>
          {fmtMiB(alloc)}
          <small>/ {fmtMiB(ram)}</small>
        </div>
        <div className="kpi-bar">
          <i style={{ width: `${ram ? Math.min(100, (alloc / ram) * 100) : 0}%`, background: '#60a5fa' }} />
        </div>
      </div>
    </div>
  );
}
