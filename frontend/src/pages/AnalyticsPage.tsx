import { useEffect, useMemo, useState } from 'react';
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
import { BarChart3, Download, Sparkles, StepForward } from 'lucide-react';
import type { ExperimentSummary } from '../api/types';
import { api } from '../api/rest';
import { engineStore, useEngine } from '../state/engineStore';
import { Panel } from '../components/ui/Panel';
import { fmtMiB } from '../lib/format';
import { STATE_COLOR } from '../theme/stateColors';
import { EngineOfflineNotice, InsightBanner, LabPageHeader, ParamHint } from '../components/ui/LabScaffold';

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function AnalyticsPage() {
  const link = useEngine((s) => s.link);
  const snap = useEngine((s) => s.snapshot);
  const busy = useEngine((s) => s.busy);

  const [showCpu, setShowCpu] = useState(true);
  const [showSched, setShowSched] = useState(true);
  const [showMemPaging, setShowMemPaging] = useState(true);
  const [showMigration, setShowMigration] = useState(true);
  const [showStorageNet, setShowStorageNet] = useState(true);
  const [showSecurity, setShowSecurity] = useState(true);

  const [tickFrom, setTickFrom] = useState<number>(0);
  const [tickToInput, setTickToInput] = useState<string>('');
  const [rangeError, setRangeError] = useState<string | null>(null);

  const [savedRuns, setSavedRuns] = useState<ExperimentSummary[]>([]);
  const [compareRunId, setCompareRunId] = useState<string>('');
  const [comparedRun, setComparedRun] = useState<ExperimentSummary | null>(null);

  useEffect(() => {
    let active = true;
    api
      .listExperiments()
      .then((res) => {
        if (active) setSavedRuns(res.experiments ?? []);
      })
      .catch(() => {
        // offline fallback
      });
    return () => {
      active = false;
    };
  }, [snap?.epoch]);

  useEffect(() => {
    if (!compareRunId) {
      setComparedRun(null);
      return;
    }
    let active = true;
    api
      .getExperiment(Number(compareRunId))
      .then((res) => {
        if (active) setComparedRun(res.experiment);
      })
      .catch(() => {
        if (active) setComparedRun(null);
      });
    return () => {
      active = false;
    };
  }, [compareRunId]);

  const periodStats = useMemo(() => {
    if (!snap) return null;
    const maxTick = snap.clock.tick;
    const rawTo = tickToInput.trim() === '' ? maxTick : Number(tickToInput);
    const clampedFrom = Math.max(0, Math.floor(Number.isFinite(tickFrom) ? tickFrom : 0));
    const clampedTo = Number.isFinite(rawTo) ? Math.max(0, Math.min(maxTick, Math.floor(rawTo))) : maxTick;
    const hi = Math.max(clampedFrom, clampedTo);

    const inWin = (t: number | null | undefined) => t !== null && t !== undefined && t >= clampedFrom && t <= hi;

    const tlSegments = (snap.timeline ?? []).filter((seg) => seg.endTick >= clampedFrom && seg.startTick <= hi);
    let busyWindowTicks = 0;
    let switchWindowTicks = 0;
    for (const seg of tlSegments) {
      const overlap = Math.max(0, Math.min(seg.endTick, hi) - Math.max(seg.startTick, clampedFrom));
      if (seg.state === 'executing') busyWindowTicks += overlap;
      if (seg.state === 'switching') switchWindowTicks += overlap;
    }

    const workloadsInWindow = (snap.workloads ?? []).filter(
      (w) =>
        (w.arrivalTick >= clampedFrom && w.arrivalTick <= hi) ||
        inWin(w.firstRunTick) ||
        inWin(w.completionTick),
    );
    const ctxInWindow = (snap.contextSwitches ?? []).filter((c) => c.tick >= clampedFrom && c.tick <= hi);
    const secInWindow = (snap.security?.auditLog ?? []).filter((ev) => ev.tick >= clampedFrom && ev.tick <= hi);
    const secDeniedInWindow = secInWindow.filter((ev) => !ev.allowed).length;

    return {
      clampedFrom,
      hi,
      tlCount: tlSegments.length,
      busyWindowTicks,
      switchWindowTicks,
      workloadsInWindow,
      ctxCount: ctxInWindow.length,
      secCount: secInWindow.length,
      secDeniedInWindow,
    };
  }, [snap, tickFrom, tickToInput]);

  if (!snap || !snap.metrics || !periodStats) {
    return (
      <div className="vs-page-shell">
        <LabPageHeader
          title="Analytics & Cross-Domain Telemetry"
          code="LAB-10 // ANALYTICS"
          subtitle="Cross-domain CPU, Memory, Paging, Migration, Storage, Network, and Security metrics computed directly by the C++17 engine."
          badge={`ENGINE ${link.toUpperCase()}`}
        />
        <EngineOfflineNotice link={link} detail="Connect live engine to stream analytics & export CSV/JSON reports" />
      </div>
    );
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

  const workloadData = periodStats.workloadsInWindow.map((w) => ({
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

  const exportJsonReport = () => {
    downloadTextFile(
      `virtusim-analytics-t${snap.clock.tick}.json`,
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          tick: snap.clock.tick,
          digest: snap.digest,
          cpuMetrics: m,
          memoryMetrics: snap.memory?.metrics ?? null,
          pagingMetrics: snap.paging?.metrics ?? null,
          migrationSession: snap.migration?.activeSession ?? null,
          storageMetrics: snap.storage?.metrics ?? null,
          networkMetrics: snap.network?.metrics ?? null,
          securityMetrics: snap.security?.metrics ?? null,
        },
        null,
        2,
      ),
      'application/json',
    );
  };

  const exportCsvSummary = () => {
    const rows = [
      ['Domain', 'Metric', 'Value'],
      ['CPU', 'TotalUtilizationPct', m.totalUtilizationPct.toFixed(2)],
      ['CPU', 'AvgWaitingTicks', m.avgWaitingTicks.toFixed(2)],
      ['CPU', 'JainFairnessIndex', m.jainFairnessIndex.toFixed(4)],
      ['Memory', 'TlbHitRatioPct', ((snap.memory?.metrics.tlbHitRatio ?? 0) * 100).toFixed(2)],
      ['Memory', 'TlbShootdowns', String(snap.memory?.metrics.tlbShootdowns ?? 0)],
      ['Paging', 'PageHitRatioPct', ((snap.paging?.metrics.hitRatio ?? 0) * 100).toFixed(2)],
      ['Paging', 'KsmFramesSaved', String(snap.paging?.metrics.ksmFramesSaved ?? 0)],
      ['Migration', 'LatestState', snap.migration?.activeSession.state ?? 'IDLE'],
      ['Migration', 'DowntimeMs', (snap.migration?.activeSession.metrics.downtimeMs ?? 0).toFixed(2)],
      ['Storage', 'AggregateIops', (snap.storage?.metrics.aggregateIops ?? 0).toFixed(1)],
      ['Storage', 'AvgLatencyUs', (snap.storage?.metrics.averageLatencyUs ?? 0).toFixed(2)],
      ['Network', 'DeliveryRatioPct', ((snap.network?.metrics.deliveryRatio ?? 1) * 100).toFixed(2)],
      ['Security', 'AccessesDenied', String(snap.security?.metrics.deniedCount ?? 0)],
    ];
    downloadTextFile(
      `virtusim-summary-t${snap.clock.tick}.csv`,
      rows.map((r) => r.join(',')).join('\n'),
      'text/csv',
    );
  };

  return (
    <div className="stack">
      <div className="lab-banner">
        <div>
          <div className="lab-banner-title">
            <BarChart3 size={16} style={{ color: 'var(--cyan)' }} />
            <h1>Scientific Performance &amp; Cross-Domain Analytics</h1>
            <span className="tag cyan">SIMULATED TELEMETRY</span>
            <span className="tag violet">{snap.config.scheduler}</span>
          </div>
          <div className="lab-banner-sub">
            Quantitative analysis across CPU utilization, 2D Memory TLB/shootdowns, Paging hit rate, Migration downtime, Storage IOPS, Network delivery, and Security isolation.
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
          <button type="button" className="btn" onClick={exportCsvSummary}>
            <Download size={13} /> Export CSV
          </button>
          <button type="button" className="btn" onClick={exportJsonReport}>
            <Download size={13} /> Export JSON
          </button>
        </div>
      </div>

      {/* Interactive Analytics Filter, Tick Window & Run Comparison */}
      <Panel
        title="Experiment Filter, Tick Window & Saved Run Comparison"
        tag={<span className="tag cyan">window t={periodStats.clampedFrom}..{periodStats.hi}</span>}
        meta={<span>Toggle metric groups, slice simulated tick ranges, or diff live state against SQLite</span>}
      >
        <div className="stack">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="mono faint" style={{ fontSize: 11 }}>DOMAINS:</span>
            {[
              ['CPU & Cores', showCpu, setShowCpu] as const,
              ['Scheduling', showSched, setShowSched] as const,
              ['Memory & Paging', showMemPaging, setShowMemPaging] as const,
              ['Migration', showMigration, setShowMigration] as const,
              ['Storage & Network', showStorageNet, setShowStorageNet] as const,
              ['Security', showSecurity, setShowSecurity] as const,
            ].map(([label, checked, setter]) => (
              <label
                key={label}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 9px',
                  borderRadius: 6,
                  border: checked ? '1px solid var(--cyan)' : '1px solid var(--line)',
                  background: checked ? 'rgba(6,182,212,0.1)' : 'var(--panel-2)',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setter(e.target.checked)}
                />
                {label}
              </label>
            ))}
          </div>

          <div className="row" style={{ gridTemplateColumns: '1fr 1fr auto 1.4fr', alignItems: 'end' }}>
            <label className="fld">
              <ParamHint
                label="Window Start Tick"
                unit=">= 0"
                hint="Filter timeline, workloads, context switches, and audit logs starting at this logical tick."
              />
              <input
                type="number"
                min={0}
                max={snap.clock.tick}
                className="inp"
                value={tickFrom}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setTickFrom(val);
                  const toNum = tickToInput.trim() === '' ? snap.clock.tick : Number(tickToInput);
                  if (val < 0 || val > toNum) {
                    setRangeError('Window start tick must be >= 0 and <= end tick.');
                  } else {
                    setRangeError(null);
                  }
                }}
              />
            </label>
            <label className="fld">
              <ParamHint
                label="Window End Tick"
                unit={`blank = t=${snap.clock.tick}`}
                hint="Upper inclusive logical tick for period breakdown filtering."
              />
              <input
                type="number"
                min={0}
                max={Math.max(1, snap.clock.tick)}
                className="inp"
                placeholder={`Live (${snap.clock.tick})`}
                value={tickToInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setTickToInput(raw);
                  if (raw.trim() !== '') {
                    const v = Number(raw);
                    if (!Number.isFinite(v) || v < tickFrom) {
                      setRangeError('Window end tick must be >= window start tick.');
                    } else {
                      setRangeError(null);
                    }
                  } else {
                    setRangeError(null);
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setTickFrom(0);
                setTickToInput('');
                setRangeError(null);
              }}
            >
              Reset Window
            </button>
            <label className="fld">
              <ParamHint
                label="Compare Live vs Saved SQLite Run"
                hint="Inspect metric deltas between the active C++ engine state and any previously persisted SQLite experiment."
              />
              <select
                className="inp"
                value={compareRunId}
                onChange={(e) => setCompareRunId(e.target.value)}
              >
                <option value="">-- Select saved SQLite run to compare --</option>
                {savedRuns.map((ex) => (
                  <option key={ex.id} value={String(ex.id)}>
                    #{ex.id} {ex.name} ({ex.scheduler} · seed {ex.seed})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {rangeError && (
            <div style={{ fontSize: 11, color: '#fb7185' }}>{rangeError}</div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11 }} className="mono">
            <span className="tag cyan">
              Period {periodStats.clampedFrom}..{periodStats.hi}: {periodStats.busyWindowTicks}t busy / {periodStats.switchWindowTicks}t switch
            </span>
            <span className="tag violet">
              Workloads in window: {periodStats.workloadsInWindow.length} · Ctx switches: {periodStats.ctxCount}
            </span>
            <span className="tag">
              Security events in window: {periodStats.secCount} ({periodStats.secDeniedInWindow} denied)
            </span>
          </div>

          {comparedRun && comparedRun.metrics && (
            <table className="grid">
              <thead>
                <tr>
                  <th>Comparison Metric</th>
                  <th className="num">Live ({snap.config.scheduler})</th>
                  <th className="num">Saved #{comparedRun.id} ({comparedRun.scheduler})</th>
                  <th className="num">Delta (Live - Saved)</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Avg Waiting (ticks)', m.avgWaitingTicks, comparedRun.metrics.avgWaitingTicks, 2],
                  ['Avg Turnaround (ticks)', m.avgTurnaroundTicks, comparedRun.metrics.avgTurnaroundTicks, 2],
                  ['Avg Response (ticks)', m.avgResponseTicks, comparedRun.metrics.avgResponseTicks, 2],
                  ['CPU Utilization (%)', m.totalUtilizationPct, comparedRun.metrics.totalUtilizationPct, 1],
                  ['Context Switches', m.totalContextSwitches, comparedRun.metrics.totalContextSwitches, 0],
                  ['Jain Fairness J', m.jainFairnessIndex, comparedRun.metrics.jainFairnessIndex, 3],
                ].map(([metricLabel, liveVal, savedVal, dec]) => {
                  const diff = Number(liveVal) - Number(savedVal);
                  return (
                    <tr key={String(metricLabel)}>
                      <td>{metricLabel}</td>
                      <td className="num mono">{Number(liveVal).toFixed(Number(dec))}</td>
                      <td className="num mono">{Number(savedVal).toFixed(Number(dec))}</td>
                      <td
                        className="num mono"
                        style={{ color: diff === 0 ? 'var(--text-dim)' : diff > 0 ? 'var(--cyan)' : '#10b981' }}
                      >
                        {diff >= 0 ? `+${diff.toFixed(Number(dec))}` : diff.toFixed(Number(dec))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          <InsightBanner
            title="Cross-Domain Bottleneck Summary"
            tone={(snap.security?.metrics.deniedCount ?? 0) > 0 || (snap.network?.metrics.droppedPackets ?? 0) > 0 ? 'warn' : 'info'}
            badges={[
              `CPU ${m.totalUtilizationPct.toFixed(1)}%`,
              `Wait ${m.avgWaitingTicks.toFixed(2)}t`,
              `J=${m.jainFairnessIndex.toFixed(3)}`,
              `TLB ${((snap.memory?.metrics.tlbHitRatio ?? 0) * 100).toFixed(1)}%`,
            ]}
            summary={
              m.totalUtilizationPct < 25 && snap.clock.tick > 0
                ? `CPU utilization is ${m.totalUtilizationPct.toFixed(1)}% across ${snap.hosts.length} hosts — add workloads or advance ticks to evaluate queue contention.`
                : `Scheduler ${snap.config.scheduler} achieves ${m.avgWaitingTicks.toFixed(2)}t mean wait with Jain fairness ${m.jainFairnessIndex.toFixed(3)}, TLB hit ratio ${((snap.memory?.metrics.tlbHitRatio ?? 0) * 100).toFixed(1)}%, and ${(snap.network?.metrics.deliveryRatio ?? 1) * 100}% network delivery.`
            }
          />
        </div>
      </Panel>

      {/* Cross-Domain KPI Matrix */}
      {(showMemPaging || showMigration || showStorageNet || showSecurity) && (
        <div className="kpis">
          {showMemPaging && (
            <>
              <div className="kpi">
                <div className="k">
                  <span>2D Memory · TLB Hit</span>
                  <span className="mono faint">{snap.memory?.metrics.tlbShootdowns ?? 0} shootdowns</span>
                </div>
                <div className="v" style={{ color: 'var(--cyan)' }}>
                  {((snap.memory?.metrics.tlbHitRatio ?? 0) * 100).toFixed(1)}%
                </div>
              </div>
              <div className="kpi">
                <div className="k">
                  <span>Paging · Hit Ratio</span>
                  <span className="mono faint">{snap.paging?.metrics.ksmFramesSaved ?? 0} KSM saved</span>
                </div>
                <div className="v" style={{ color: 'var(--brand)' }}>
                  {((snap.paging?.metrics.hitRatio ?? 0) * 100).toFixed(1)}%
                </div>
              </div>
            </>
          )}
          {showMigration && (
            <div className="kpi">
              <div className="k">
                <span>Migration · Downtime</span>
                <span className="mono faint">{snap.migration?.activeSession.state ?? 'IDLE'}</span>
              </div>
              <div className="v">
                {(snap.migration?.activeSession.metrics.downtimeMs ?? 0).toFixed(1)}
                <small> ms</small>
              </div>
            </div>
          )}
          {showStorageNet && (
            <>
              <div className="kpi">
                <div className="k">
                  <span>Storage · Pool IOPS</span>
                  <span className="mono faint">{snap.storage?.pool.usedPoolGiB ?? 0} GiB used</span>
                </div>
                <div className="v" style={{ color: 'var(--st-running)' }}>
                  {Math.round(snap.storage?.metrics.aggregateIops ?? 0).toLocaleString()}
                </div>
              </div>
              <div className="kpi">
                <div className="k">
                  <span>Network · Delivery</span>
                  <span className="mono faint">{snap.network?.switches.length ?? 0} switches</span>
                </div>
                <div className="v" style={{ color: 'var(--cyan)' }}>
                  {((snap.network?.metrics.deliveryRatio ?? 1) * 100).toFixed(1)}%
                </div>
              </div>
            </>
          )}
          {showSecurity && (
            <div className="kpi">
              <div className="k">
                <span>Security · Checks</span>
                <span className="mono faint">{snap.security?.metrics.deniedCount ?? 0} denied</span>
              </div>
              <div className="v" style={{ color: (snap.security?.metrics.deniedCount ?? 0) > 0 ? 'var(--st-overloaded)' : 'var(--st-running)' }}>
                {snap.security?.metrics.totalChecks ?? 0}
              </div>
            </div>
          )}
        </div>
      )}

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
            <i style={{ width: `${Math.min(100, m.avgResponseTicks * 8)}%`, background: 'var(--brand)' }} />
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

      {(showCpu || showSched) && (
        <div className="row" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          {showCpu && (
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
                      <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                      <XAxis dataKey="name" stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                      <YAxis stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="busyTicks" name="Busy (Executing)" stackId="a" fill={STATE_COLOR.executing} />
                      <Bar dataKey="switchingTicks" name="Context Switching Overhead" stackId="a" fill={STATE_COLOR.switching} />
                      <Bar dataKey="idleTicks" name="Idle" stackId="a" fill="#64748b" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          )}

          {showSched && (
            <Panel
              title="Workload Latency Distribution (Waiting · Response · Turnaround)"
              tag={<span className="tag violet">{snap.config.scheduler}</span>}
              meta={<span>filtered window t={periodStats.clampedFrom}..{periodStats.hi}</span>}
            >
              {workloadData.length === 0 ? (
                <div className="empty-row">Submit or generate workloads within the selected tick range to plot latency metrics.</div>
              ) : (
                <div style={{ width: '100%', height: 250 }}>
                  <ResponsiveContainer>
                    <BarChart data={workloadData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                      <XAxis dataKey="name" stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                      <YAxis stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="waiting" name="Waiting (t)" fill="#a6764c" />
                      <Bar dataKey="response" name="Response (t)" fill="#635596" />
                      <Bar dataKey="turnaround" name="Turnaround (t)" fill="#3d6b89" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          )}
        </div>
      )}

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
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                  <YAxis stroke="var(--text-dim)" tick={{ fontSize: 11 }} unit="%" domain={[0, 100]} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="cpuUtilPct" name="Simulated CPU Utilization (%)" fill="#3d6b89" />
                  <Bar dataKey="ramAllocPct" name="Simulated RAM Allocated (%)" fill="#635596" />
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
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                  <YAxis stroke="var(--text-dim)" tick={{ fontSize: 11 }} unit="%" />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="targetSharePct" name="Target Weight Share (%)" fill="#635596" />
                  <Bar dataKey="actualSharePct" name="Actual CPU Share (%)" fill="#3b7a64" />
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
