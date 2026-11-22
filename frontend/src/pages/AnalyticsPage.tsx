import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Sparkles, StepForward } from 'lucide-react';
import { api } from '../api/rest';
import { engineStore, useEngine } from '../state/engineStore';
import { Panel } from '../components/ui/Panel';
import { fmtMiB } from '../lib/format';
import { STATE_COLOR } from '../theme/stateColors';

export function AnalyticsPage() {
  const snap = useEngine((s) => s.snapshot);
  const busy = useEngine((s) => s.busy);

  if (!snap || !snap.metrics) {
    return <div className="hint mono">Waiting for engine snapshot…</div>;
  }

  const m = snap.metrics;

  const coreData = m.cores.map((c) => {
    const host = snap.hosts.find((h) => h.id === c.hostId);
    return {
      name: `${host?.name ?? `h${c.hostId}`}/c${c.index}`,
      busyTicks: c.busyTicks,
      switchingTicks: c.switchingTicks,
      idleTicks: c.idleTicks,
      utilizationPct: Number(c.utilizationPct.toFixed(1)),
      contextSwitches: c.contextSwitches,
    };
  });

  const hostResourceData = snap.hosts.map((h) => {
    const hm = m.hosts.find((x) => x.hostId === h.id);
    const ramPct = h.ramMiB > 0 ? (h.allocatedRamMiB / h.ramMiB) * 100 : 0;
    return {
      name: h.name,
      cpuUtilPct: Number((hm?.utilizationPct ?? (h.utilization ?? 0) * 100).toFixed(1)),
      ramAllocPct: Number(ramPct.toFixed(1)),
      allocatedRamMiB: h.allocatedRamMiB,
      totalRamMiB: h.ramMiB,
      contextSwitches: hm?.contextSwitches ?? 0,
    };
  });

  const workloadData = snap.workloads.map((w) => ({
    name: w.name,
    waiting: w.waitingTicks ?? 0,
    response: w.responseTicks ?? 0,
    turnaround: w.turnaroundTicks ?? 0,
    burst: w.burstTicks,
    state: w.state,
  }));

  const fairnessData = m.vcpus.map((v) => ({
    name: `${v.vmName}/v${v.index}`,
    targetSharePct: Number(v.targetSharePct.toFixed(1)),
    actualSharePct: Number(v.actualSharePct.toFixed(1)),
    runTicks: v.runTicks,
    waitTicks: v.waitTicks,
    weight: v.weight,
  }));

  return (
    <div className="stack">
      <div className="lab-banner">
        <div>
          <div className="lab-banner-title">
            <BarChart3 size={16} style={{ color: 'var(--cyan)' }} />
            <h1>Scientific Performance Analytics</h1>
            <span className="tag cyan">SIMULATED TELEMETRY</span>
            <span className="tag violet">{snap.config.scheduler}</span>
          </div>
          <div className="lab-banner-sub">
            Quantitative analysis of CPU utilization, memory allocation, workload latencies, context-switch overhead, throughput, and Jain&apos;s Fairness Index.
          </div>
        </div>
        <div className="lab-banner-controls">
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => engineStore.exec(() => api.step(15))}
          >
            <StepForward size={13} /> Advance +15 Ticks
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() => engineStore.exec(() => api.loadPreset('default-lab', snap.config.seed))}
          >
            <Sparkles size={13} /> Load Dual-Host Lab
          </button>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi">
          <div className="k">
            <span>Total CPU Util · Sim</span>
            <span className="mono faint">{m.totalBusyTicks}t busy</span>
          </div>
          <div className="v" style={{ color: 'var(--cyan)' }}>
            {m.totalUtilizationPct.toFixed(1)}%
          </div>
          <div className="kpi-bar">
            <i style={{ width: `${Math.min(100, m.totalUtilizationPct)}%` }} />
          </div>
        </div>
        <div className="kpi">
          <div className="k">
            <span>Avg Waiting Time</span>
            <span className="mono faint">queue delay</span>
          </div>
          <div className="v">
            {m.avgWaitingTicks.toFixed(2)}
            <small>t ({m.avgWaitingTimeMs.toFixed(2)} ms)</small>
          </div>
          <div className="kpi-bar">
            <i style={{ width: `${Math.min(100, m.avgWaitingTicks * 6)}%`, background: '#f59e0b' }} />
          </div>
        </div>
        <div className="kpi">
          <div className="k">
            <span>Avg Turnaround Time</span>
            <span className="mono faint">arrival → done</span>
          </div>
          <div className="v">
            {m.avgTurnaroundTicks.toFixed(2)}
            <small>t ({m.avgTurnaroundTimeMs.toFixed(2)} ms)</small>
          </div>
          <div className="kpi-bar">
            <i style={{ width: `${Math.min(100, m.avgTurnaroundTicks * 4)}%`, background: 'var(--cyan)' }} />
          </div>
        </div>
        <div className="kpi">
          <div className="k">
            <span>Avg Response Time</span>
            <span className="mono faint">first dispatch</span>
          </div>
          <div className="v">
            {m.avgResponseTicks.toFixed(2)}
            <small>t ({m.avgResponseTimeMs.toFixed(2)} ms)</small>
          </div>
          <div className="kpi-bar">
            <i style={{ width: `${Math.min(100, m.avgResponseTicks * 8)}%`, background: '#8b5cf6' }} />
          </div>
        </div>
        <div className="kpi">
          <div className="k">
            <span>Throughput · Sim</span>
            <span className="mono faint">{m.throughputPer100Ticks.toFixed(1)}/100t</span>
          </div>
          <div className="v">
            {m.throughputPerSec.toFixed(1)}
            <small>jobs/s ({m.completedWorkloads}/{m.totalWorkloads})</small>
          </div>
          <div className="kpi-bar">
            <i
              style={{
                width: `${m.totalWorkloads ? (m.completedWorkloads / m.totalWorkloads) * 100 : 0}%`,
                background: 'var(--st-ok)',
              }}
            />
          </div>
        </div>
        <div className="kpi">
          <div className="k">
            <span>Jain Fairness · Ctx Sw</span>
            <span className="mono faint">{m.totalSwitchingTicks}t ovh</span>
          </div>
          <div className="v">
            {m.jainFairnessIndex.toFixed(3)}
            <small>· {m.totalContextSwitches} sw</small>
          </div>
          <div className="kpi-bar">
            <i style={{ width: `${Math.min(100, m.jainFairnessIndex * 100)}%`, background: '#34d399' }} />
          </div>
        </div>
      </div>

      <div className="row" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <Panel
          title="Per-Core CPU Time & Context-Switch Overhead (Simulated Ticks)"
          tag={<span className="tag cyan">cores</span>}
          meta={<span>busy vs context-switch overhead vs idle</span>}
        >
          {coreData.length === 0 ? (
            <div className="empty-row">No physical cores provisioned.</div>
          ) : (
            <div style={{ width: '100%', height: 250 }}>
              <ResponsiveContainer>
                <BarChart data={coreData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="#222b40" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="#8a96ad" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#8a96ad" tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: '#0b101c', border: '1px solid #3a507c', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="busyTicks" name="Busy (Executing)" stackId="a" fill={STATE_COLOR.executing} />
                  <Bar dataKey="switchingTicks" name="Context Switching Overhead" stackId="a" fill={STATE_COLOR.switching} />
                  <Bar dataKey="idleTicks" name="Idle" stackId="a" fill="#334155" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel
          title="Workload Latency Distribution (Waiting · Response · Turnaround)"
          tag={<span className="tag violet">{snap.config.scheduler}</span>}
          meta={<span>logical ticks</span>}
        >
          {workloadData.length === 0 ? (
            <div className="empty-row">Submit or generate workloads to plot latency metrics.</div>
          ) : (
            <div style={{ width: '100%', height: 250 }}>
              <ResponsiveContainer>
                <BarChart data={workloadData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="#222b40" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="#8a96ad" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#8a96ad" tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: '#0b101c', border: '1px solid #3a507c', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="waiting" name="Waiting (t)" fill="#f59e0b" />
                  <Bar dataKey="response" name="Response (t)" fill="#8b5cf6" />
                  <Bar dataKey="turnaround" name="Turnaround (t)" fill="#22d3ee" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <div className="row" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Panel
          title="Host CPU Utilization vs Simulated Memory Allocation (%)"
          tag={<span className="tag cyan">host capacity</span>}
          meta={<span>CPU load % vs RAM allocated %</span>}
        >
          {hostResourceData.length === 0 ? (
            <div className="empty-row">No hosts provisioned.</div>
          ) : (
            <div style={{ width: '100%', height: 240 }}>
              <ResponsiveContainer>
                <BarChart data={hostResourceData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="#222b40" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="#8a96ad" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#8a96ad" tick={{ fontSize: 11 }} unit="%" domain={[0, 100]} />
                  <Tooltip
                    contentStyle={{ background: '#0b101c', border: '1px solid #3a507c', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="cpuUtilPct" name="Simulated CPU Utilization (%)" fill="#22d3ee" />
                  <Bar dataKey="ramAllocPct" name="Simulated RAM Allocated (%)" fill="#60a5fa" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel
          title="Weighted Fair Share · Target vs Actual CPU Share (%)"
          tag={<span className="tag cyan">Jain J = {m.jainFairnessIndex.toFixed(3)}</span>}
          meta={<span>proportional share accuracy</span>}
        >
          {fairnessData.length === 0 ? (
            <div className="empty-row">No vCPUs provisioned.</div>
          ) : (
            <div style={{ width: '100%', height: 240 }}>
              <ResponsiveContainer>
                <BarChart data={fairnessData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="#222b40" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="#8a96ad" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#8a96ad" tick={{ fontSize: 11 }} unit="%" />
                  <Tooltip
                    contentStyle={{ background: '#0b101c', border: '1px solid #3a507c', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="targetSharePct" name="Target Weight Share (%)" fill="#8b5cf6" />
                  <Bar dataKey="actualSharePct" name="Actual CPU Share (%)" fill="#22d3ee" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <div className="row" style={{ gridTemplateColumns: '1fr 1.35fr' }}>
        <Panel title="Host Resource & Memory Summary" flush meta={<span>{snap.hosts.length} hosts</span>}>
          {snap.hosts.length === 0 ? (
            <div className="empty-row">No hosts available.</div>
          ) : (
            <table className="grid">
              <thead>
                <tr>
                  <th>Host</th>
                  <th className="num">Cores</th>
                  <th className="num">CPU Util</th>
                  <th className="num">Allocated RAM</th>
                  <th className="num">Ctx Sw</th>
                </tr>
              </thead>
              <tbody>
                {snap.hosts.map((h) => {
                  const hm = m.hosts.find((x) => x.hostId === h.id);
                  return (
                    <tr key={h.id}>
                      <td className="mono">{h.name}</td>
                      <td className="num mono">{h.cores.length}</td>
                      <td className="num mono" style={{ color: 'var(--cyan)' }}>
                        {(hm?.utilizationPct ?? (h.utilization ?? 0) * 100).toFixed(1)}%
                      </td>
                      <td className="num mono">
                        {fmtMiB(h.allocatedRamMiB)} / {fmtMiB(h.ramMiB)}
                      </td>
                      <td className="num mono">{hm?.contextSwitches ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel
          title="vCPU Performance & Fairness Breakdown"
          flush
          meta={<span>{m.vcpus.length} vCPUs · engine computed</span>}
        >
          {m.vcpus.length === 0 ? (
            <div className="empty-row">No vCPU metrics available.</div>
          ) : (
            <table className="grid">
              <thead>
                <tr>
                  <th>vCPU</th>
                  <th className="num">Prio</th>
                  <th className="num">Weight</th>
                  <th className="num">Run / Wait</th>
                  <th className="num">Target Share</th>
                  <th className="num">Actual Share</th>
                  <th className="num">vRuntime</th>
                  <th className="num">Sw / Pre / Mig</th>
                </tr>
              </thead>
              <tbody>
                {m.vcpus.map((v) => (
                  <tr key={v.vcpuId}>
                    <td className="mono">
                      {v.vmName}/v{v.index}
                    </td>
                    <td className="num mono">{v.priority}</td>
                    <td className="num mono">{v.weight}</td>
                    <td className="num mono">
                      {v.runTicks}t / {v.waitTicks}t
                    </td>
                    <td className="num mono dim">{v.targetSharePct.toFixed(1)}%</td>
                    <td className="num mono" style={{ color: 'var(--cyan)' }}>
                      {v.actualSharePct.toFixed(1)}%
                    </td>
                    <td className="num mono">{v.virtualRuntime.toFixed(1)}</td>
                    <td className="num mono">
                      {v.contextSwitches} / {v.preemptions} / {v.migrations}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}
