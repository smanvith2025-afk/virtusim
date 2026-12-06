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
import { Award, Copy, Download, FolderOpen, GitBranch, History, Play, Save, Trash2 } from 'lucide-react';
import type {
  ComparisonRun,
  ExperimentRunRecord,
  ExperimentSummary,
  ExperimentVersionRecord,
  SchedulerAlgorithm,
} from '../api/types';
import { api } from '../api/rest';
import { engineStore, useEngine } from '../state/engineStore';
import { Panel } from '../components/ui/Panel';
import { EngineOfflineNotice, InsightBanner, LabPageHeader, ParamHint } from '../components/ui/LabScaffold';

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportBenchmarkCsv(runs: ComparisonRun[]) {
  const rows = [
    ['Algorithm', 'Completed', 'AvgWait', 'AvgResponse', 'AvgTurnaround', 'CtxSwitches', 'CpuUtilPct', 'JainFairness', 'Digest'],
    ...runs.map((r) => [
      r.algorithm,
      `${r.metrics.completedWorkloads}/${r.metrics.totalWorkloads}`,
      r.metrics.avgWaitingTicks.toFixed(3),
      r.metrics.avgResponseTicks.toFixed(3),
      r.metrics.avgTurnaroundTicks.toFixed(3),
      String(r.metrics.totalContextSwitches),
      r.metrics.totalUtilizationPct.toFixed(2),
      r.metrics.jainFairnessIndex.toFixed(4),
      r.digest,
    ]),
  ];
  triggerDownload('virtusim-6algo-benchmark.csv', rows.map((r) => r.join(',')).join('\n'), 'text/csv');
}

function exportExperimentJson(exp: ExperimentSummary) {
  const safeName = (exp.name || `exp-${exp.id}`).replace(/[^a-zA-Z0-9._-]+/g, '_');
  triggerDownload(
    `virtusim-exp-${exp.id}-${safeName}.json`,
    JSON.stringify({ exportedAt: new Date().toISOString(), experiment: exp }, null, 2),
    'application/json',
  );
}

function exportExperimentCsv(exp: ExperimentSummary) {
  const safeName = (exp.name || `exp-${exp.id}`).replace(/[^a-zA-Z0-9._-]+/g, '_');
  const rows: string[][] = [
    ['Field', 'Value'],
    ['ID', String(exp.id)],
    ['Name', exp.name],
    ['Scheduler', exp.scheduler],
    ['Seed', String(exp.seed)],
    ['Status', exp.status],
    ['Digest', exp.digest],
    ['CreatedAt', exp.createdAt],
    ['AvgWaitingTicks', (exp.metrics?.avgWaitingTicks ?? 0).toFixed(3)],
    ['AvgResponseTicks', (exp.metrics?.avgResponseTicks ?? 0).toFixed(3)],
    ['AvgTurnaroundTicks', (exp.metrics?.avgTurnaroundTicks ?? 0).toFixed(3)],
    ['TotalUtilizationPct', (exp.metrics?.totalUtilizationPct ?? 0).toFixed(2)],
    ['TotalContextSwitches', String(exp.metrics?.totalContextSwitches ?? 0)],
    ['JainFairnessIndex', (exp.metrics?.jainFairnessIndex ?? 0).toFixed(4)],
  ];
  const wls = exp.workloads ?? [];
  if (wls.length > 0) {
    rows.push([]);
    rows.push(['WorkloadId', 'Name', 'VM', 'ArrivalTick', 'BurstTicks', 'Priority', 'WaitTicks', 'ResponseTicks', 'TurnaroundTicks', 'State']);
    for (const w of wls) {
      rows.push([
        String(w.id),
        w.name,
        String(w.vmId),
        String(w.arrivalTick),
        String(w.burstTicks),
        String(w.priority),
        String(w.waitingTicks ?? 0),
        String(w.responseTicks ?? 0),
        String(w.turnaroundTicks ?? 0),
        w.state,
      ]);
    }
  }
  triggerDownload(`virtusim-exp-${exp.id}-${safeName}.csv`, rows.map((r) => r.join(',')).join('\n'), 'text/csv');
}

export function ExperimentsPage() {
  const link = useEngine((s) => s.link);
  const snap = useEngine((s) => s.snapshot);
  const [runs, setRuns] = useState<ComparisonRun[]>([]);
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([]);
  const [selectedExp, setSelectedExp] = useState<ExperimentSummary | null>(null);
  const [runningCompare, setRunningCompare] = useState(false);

  // Benchmark parameters
  const [benchTicks, setBenchTicks] = useState('45');
  const [benchQuantum, setBenchQuantum] = useState('3');
  const [benchOverhead, setBenchOverhead] = useState('0');
  const [benchSeed, setBenchSeed] = useState('42');
  const [benchPrefix, setBenchPrefix] = useState('cmp');
  const [benchPreemptive, setBenchPreemptive] = useState(true);
  const [benchHigherWins, setBenchHigherWins] = useState(false);
  const [benchAging, setBenchAging] = useState(false);
  const [benchAgingInterval, setBenchAgingInterval] = useState('5');

  // Custom single-run experiment creator
  const [customName, setCustomName] = useState('custom-lab-run');
  const [customScheduler, setCustomScheduler] = useState<SchedulerAlgorithm>('RoundRobin');
  const [customSeed, setCustomSeed] = useState('42');
  const [customQuantum, setCustomQuantum] = useState('4');
  const [customOverhead, setCustomOverhead] = useState('1');
  const [customTicks, setCustomTicks] = useState('30');
  const [customPreemptive, setCustomPreemptive] = useState(true);
  const [customHigherWins, setCustomHigherWins] = useState(false);
  const [customAging, setCustomAging] = useState(false);
  const [customAgingInterval, setCustomAgingInterval] = useState('5');
  const [runningCustom, setRunningCustom] = useState(false);

  // Multi-run comparison & execution log inspection
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [expDetailsMap, setExpDetailsMap] = useState<Record<number, ExperimentSummary>>({});
  const [inspectTab, setInspectTab] = useState<'summary' | 'workloads' | 'switches' | 'timeline' | 'versions'>('summary');
  const [selectedRuns, setSelectedRuns] = useState<ExperimentRunRecord[]>([]);
  const [selectedVersions, setSelectedVersions] = useState<ExperimentVersionRecord[]>([]);
  const [versionNotes, setVersionNotes] = useState('');
  const [expValidation, setExpValidation] = useState<string | null>(null);

  // Re-run override controls
  const [rerunName, setRerunName] = useState('');
  const [rerunSeed, setRerunSeed] = useState('42');
  const [rerunScheduler, setRerunScheduler] = useState<SchedulerAlgorithm>('RoundRobin');
  const [rerunQuantum, setRerunQuantum] = useState('3');
  const [rerunOverhead, setRerunOverhead] = useState('1');
  const [rerunTicks, setRerunTicks] = useState('30');
  const [rerunPreemptive, setRerunPreemptive] = useState(true);
  const [rerunHigherWins, setRerunHigherWins] = useState(false);
  const [rerunAging, setRerunAging] = useState(false);
  const [rerunAgingInterval, setRerunAgingInterval] = useState('5');
  const [rerunning, setRerunning] = useState(false);

  // Save current run form
  const [expName, setExpName] = useState('');
  const [expDescription, setExpDescription] = useState('');
  const [expDomain, setExpDomain] = useState('scheduler');

  const refreshExperiments = async () => {
    try {
      const res = await api.listExperiments();
      setExperiments(res.experiments ?? []);
    } catch {
      // ignore if offline
    }
  };

  useEffect(() => {
    refreshExperiments();
  }, [snap?.epoch]);

  useEffect(() => {
    if (!selectedExp) return;
    setRerunName(`${selectedExp.name}-rerun`);
    setRerunSeed(String(selectedExp.seed || 42));
    setRerunScheduler((selectedExp.scheduler as SchedulerAlgorithm) || 'RoundRobin');
    const cfg = selectedExp.config?.schedulerConfig;
    if (cfg) {
      setRerunQuantum(String(cfg.quantumTicks ?? 3));
      setRerunOverhead(String(cfg.contextSwitchOverheadTicks ?? 1));
      setRerunPreemptive(Boolean(cfg.preemptive));
      setRerunHigherWins(Boolean(cfg.higherNumberHigherPriority));
      setRerunAging(Boolean(cfg.agingEnabled));
      setRerunAgingInterval(String(cfg.agingIntervalTicks ?? 5));
    }
    const maxSegTick = (selectedExp.results?.timeline ?? []).reduce((m, s) => Math.max(m, s.endTick), 0);
    setRerunTicks(String(maxSegTick > 0 ? maxSegTick : 30));
  }, [selectedExp]);

  const multiCompareRuns = useMemo(() => {
    return compareIds
      .map((id) => expDetailsMap[id] ?? experiments.find((e) => e.id === id))
      .filter((e): e is ExperimentSummary => Boolean(e && e.metrics));
  }, [compareIds, expDetailsMap, experiments]);

  if (!snap) {
    return (
      <div className="vs-page-shell">
        <LabPageHeader
          title="6-Algorithm Benchmark & SQLite Repository"
          code="LAB-11 // EXPERIMENTS"
          subtitle="Run deterministic FCFS, RoundRobin, Priority, SJF, SRTF & WeightedFair comparisons under identical seeds and persist full experiment snapshots to SQLite."
          badge={`ENGINE ${link.toUpperCase()}`}
        />
        <EngineOfflineNotice link={link} detail="Connect live engine to execute 6-algorithm comparisons & query SQLite experiments" />
      </div>
    );
  }

  const runBenchmark = async () => {
    const ticksNum = Number(benchTicks);
    const qNum = Number(benchQuantum);
    const ovNum = Number(benchOverhead);
    const agingNum = Number(benchAgingInterval);
    if (
      !Number.isFinite(ticksNum) || ticksNum < 1 || ticksNum > 500 ||
      !Number.isFinite(qNum) || qNum < 1 || qNum > 64 ||
      !Number.isFinite(ovNum) || ovNum < 0 || ovNum > 10 ||
      (benchAging && (!Number.isFinite(agingNum) || agingNum < 1 || agingNum > 100))
    ) {
      setExpValidation('Benchmark requires Ticks 1..500, Quantum 1..64, Ctx Overhead 0..10, Aging 1..100.');
      return;
    }
    setExpValidation(null);
    setRunningCompare(true);
    try {
      const res = await api.compareAlgorithms({
        ticks: Math.round(ticksNum),
        quantumTicks: Math.round(qNum),
        preemptivePriority: benchPreemptive,
        higherNumberHigherPriority: benchHigherWins,
        agingEnabled: benchAging,
        agingIntervalTicks: Math.round(agingNum) || 5,
        contextSwitchOverheadTicks: Math.round(ovNum),
        seed: Number(benchSeed) || 42,
        saveToDb: true,
        namePrefix: benchPrefix || 'cmp',
      });
      setRuns(res.runs ?? []);
      await refreshExperiments();
    } catch (err) {
      engineStore.reportError('COMPARE_ERR', String(err));
    } finally {
      setRunningCompare(false);
    }
  };

  const runCustomExperiment = async () => {
    const t = Number(customTicks);
    const q = Number(customQuantum);
    const o = Number(customOverhead);
    const s = Number(customSeed) || 42;
    const ai = Number(customAgingInterval) || 5;
    if (
      !Number.isFinite(t) || t < 1 || t > 500 ||
      !Number.isFinite(q) || q < 1 || q > 64 ||
      !Number.isFinite(o) || o < 0 || o > 10 ||
      ai < 1 || ai > 100
    ) {
      setExpValidation('Custom experiment requires Ticks 1..500, Quantum 1..64, Overhead 0..10, Aging 1..100.');
      return;
    }
    setExpValidation(null);
    setRunningCustom(true);
    try {
      await api.reset(s);
      await api.configureScheduler({
        algorithm: customScheduler,
        quantumTicks: Math.round(q),
        preemptive: customPreemptive,
        higherNumberHigherPriority: customHigherWins,
        agingEnabled: customAging,
        agingIntervalTicks: Math.round(ai),
        contextSwitchOverheadTicks: Math.round(o),
      });
      const stepRes = await api.step(Math.round(t));
      engineStore.applySnapshot(stepRes.state);
      const saveLabel = customName.trim() || `${customScheduler}-s${s}-t${Math.round(t)}`;
      const saved = await api.saveExperiment(saveLabel);
      await refreshExperiments();
      if (saved?.experiment?.id) {
        const detail = await api.getExperiment(saved.experiment.id);
        setSelectedExp(detail.experiment);
        setExpDetailsMap((prev) => ({ ...prev, [detail.experiment.id]: detail.experiment }));
      }
    } catch (err) {
      engineStore.reportError('CUSTOM_EXP_ERR', String(err));
    } finally {
      setRunningCustom(false);
    }
  };

  const handleInspectExperiment = async (id: number) => {
    try {
      const detail = await api.getExperiment(id);
      setSelectedExp(detail.experiment);
      setSelectedRuns(detail.runs ?? []);
      setSelectedVersions(detail.versions ?? []);
      setExpDetailsMap((prev) => ({ ...prev, [id]: detail.experiment }));
    } catch (err) {
      engineStore.reportError('EXPERIMENTS', err instanceof Error ? err.message : String(err));
    }
  };

  const handleReopenExperiment = async (id: number) => {
    try {
      const res = await api.reopenExperiment(id);
      engineStore.applySnapshot(res.state);
      await handleInspectExperiment(id);
    } catch (err) {
      engineStore.reportError('EXPERIMENTS', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDuplicateExperiment = async (ex: ExperimentSummary) => {
    try {
      await api.duplicateExperiment(ex.id, { name: `${ex.name}-copy` });
      await refreshExperiments();
    } catch (err) {
      engineStore.reportError('EXPERIMENTS', err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveVersion = async () => {
    if (!selectedExp) return;
    try {
      await api.saveExperimentVersion(selectedExp.id, versionNotes.trim() || undefined);
      setVersionNotes('');
      await handleInspectExperiment(selectedExp.id);
      await refreshExperiments();
    } catch (err) {
      engineStore.reportError('EXPERIMENTS', err instanceof Error ? err.message : String(err));
    }
  };

  const toggleCompareId = async (id: number) => {
    const exists = compareIds.includes(id);
    if (exists) {
      setCompareIds((prev) => prev.filter((x) => x !== id));
      return;
    }
    setCompareIds((prev) => [...prev, id]);
    if (!expDetailsMap[id]) {
      try {
        const detail = await api.getExperiment(id);
        setExpDetailsMap((prev) => ({ ...prev, [id]: detail.experiment }));
      } catch {
        // fallback to summary row
      }
    }
  };

  const handleRerunExperiment = async (applyToLive: boolean) => {
    if (!selectedExp) return;
    const t = Number(rerunTicks);
    const q = Number(rerunQuantum);
    const o = Number(rerunOverhead);
    const s = Number(rerunSeed) || 42;
    const ai = Number(rerunAgingInterval) || 5;
    if (
      !Number.isFinite(t) || t < 1 || t > 500 ||
      !Number.isFinite(q) || q < 1 || q > 64 ||
      !Number.isFinite(o) || o < 0 || o > 10 ||
      ai < 1 || ai > 100
    ) {
      setExpValidation('Re-run overrides require Ticks 1..500, Quantum 1..64, Overhead 0..10, Aging 1..100.');
      return;
    }
    setExpValidation(null);
    setRerunning(true);
    try {
      const res = await api.rerunExperiment(selectedExp.id, {
        name: rerunName.trim() || `${selectedExp.name}-rerun`,
        seed: s,
        scheduler: rerunScheduler,
        algorithm: rerunScheduler,
        quantumTicks: Math.round(q),
        contextSwitchOverheadTicks: Math.round(o),
        ticks: Math.round(t),
        preemptive: rerunPreemptive,
        higherNumberHigherPriority: rerunHigherWins,
        agingEnabled: rerunAging,
        agingIntervalTicks: Math.round(ai),
        applyToLive,
        saveToDb: true,
      });
      if (applyToLive && res.state) {
        engineStore.applySnapshot(res.state);
      }
      await refreshExperiments();
      if (res.experiment?.id) {
        const detail = await api.getExperiment(res.experiment.id);
        setSelectedExp(detail.experiment);
        setExpDetailsMap((prev) => ({ ...prev, [detail.experiment.id]: detail.experiment }));
      }
    } catch (err) {
      engineStore.reportError('RERUN_ERR', String(err));
    } finally {
      setRerunning(false);
    }
  };

  const saveCurrentRun = async () => {
    try {
      await api.saveExperiment({
        name: expName || `${snap.config.scheduler}-t${snap.clock.tick}-s${snap.config.seed}`,
        description: expDescription.trim() || undefined,
        domain: expDomain,
      });
      setExpName('');
      setExpDescription('');
      await refreshExperiments();
    } catch (err) {
      engineStore.reportError('SAVE_ERR', String(err));
    }
  };

  const chartData = runs.map((c) => ({
    algorithm: c.algorithm,
    avgWaiting: Number(c.metrics.avgWaitingTicks.toFixed(2)),
    avgTurnaround: Number(c.metrics.avgTurnaroundTicks.toFixed(2)),
    avgResponse: Number(c.metrics.avgResponseTicks.toFixed(2)),
    contextSwitches: c.metrics.totalContextSwitches,
    utilizationPct: Number(c.metrics.totalUtilizationPct.toFixed(1)),
  }));

  const minWaitRun = runs.length ? runs.reduce((best, r) => (r.metrics.avgWaitingTicks < best.metrics.avgWaitingTicks ? r : best)) : null;
  const minTurnRun = runs.length ? runs.reduce((best, r) => (r.metrics.avgTurnaroundTicks < best.metrics.avgTurnaroundTicks ? r : best)) : null;
  const maxFairRun = runs.length ? runs.reduce((best, r) => (r.metrics.jainFairnessIndex > best.metrics.jainFairnessIndex ? r : best)) : null;

  return (
    <div className="stack">
      <div className="lab-banner">
        <div>
          <div className="lab-banner-title">
            <History size={16} style={{ color: 'var(--cyan)' }} />
            <h1>6-Algorithm Benchmark &amp; SQLite Experiment Repository</h1>
            <span className="tag cyan">REPRODUCIBLE RESEARCH</span>
          </div>
          <div className="lab-banner-sub">
            Execute deterministic multi-scheduler benchmarks (including SRTF &amp; Priority Aging) under identical RNG seeds and persist full experiment snapshots to SQLite.
          </div>
        </div>
        <div className="lab-banner-controls">
          <button className="btn primary" disabled={runningCompare} onClick={runBenchmark}>
            <Play size={13} /> {runningCompare ? 'Running 6 Engines…' : 'Run 6-Algorithm Benchmark'}
          </button>
          {runs.length > 0 && (
            <button type="button" className="btn" onClick={() => exportBenchmarkCsv(runs)}>
              <Download size={13} /> Export CSV
            </button>
          )}
        </div>
      </div>

      <Panel
        title="6-Algorithm Deterministic Benchmark Suite"
        tag={<span className="tag cyan">identical seed &amp; workload</span>}
        meta={<span>FCFS · RoundRobin · Priority · SJF · SRTF · WeightedFair</span>}
      >
        <div className="stack">
          <div className="row" style={{ gridTemplateColumns: 'repeat(5, 1fr) auto', alignItems: 'end' }}>
            <label className="fld">
              <ParamHint label="Sim Ticks" unit="1..500" hint="Number of logical scheduler ticks simulated per algorithm." />
              <input className="inp" value={benchTicks} onChange={(e) => setBenchTicks(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="fld">
              <ParamHint label="RR Quantum" unit="1..64t" hint="Time slice before Round Robin preempts the running vCPU/process." />
              <input className="inp" value={benchQuantum} onChange={(e) => setBenchQuantum(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="fld">
              <ParamHint label="Ctx-Switch Ovh" unit="0..10t" hint="Ticks lost per context switch to save/restore registers." />
              <input className="inp" value={benchOverhead} onChange={(e) => setBenchOverhead(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="fld">
              <ParamHint label="Seed" unit="PRNG" hint="Deterministic seed ensuring identical arrivals across all 6 algorithms." />
              <input className="inp" value={benchSeed} onChange={(e) => setBenchSeed(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="fld">
              DB Run Prefix
              <input className="inp" value={benchPrefix} onChange={(e) => setBenchPrefix(e.target.value)} />
            </label>
            <button className="btn primary" disabled={runningCompare} onClick={runBenchmark}>
              <Play size={13} /> {runningCompare ? 'Running 6 Engines…' : 'Execute Benchmark Suite'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <input type="checkbox" checked={benchPreemptive} onChange={(e) => setBenchPreemptive(e.target.checked)} />
              Preemptive Priority
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <input type="checkbox" checked={benchHigherWins} onChange={(e) => setBenchHigherWins(e.target.checked)} />
              Higher Number = Higher Priority
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <input type="checkbox" checked={benchAging} onChange={(e) => setBenchAging(e.target.checked)} />
              Priority Aging (anti-starvation)
            </label>
            {benchAging && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>Aging Interval (ticks):</span>
                <input
                  className="inp"
                  style={{ width: 64 }}
                  value={benchAgingInterval}
                  onChange={(e) => setBenchAgingInterval(e.target.value.replace(/\D/g, ''))}
                />
              </label>
            )}
          </div>
          {expValidation && (
            <div style={{ fontSize: 11, color: '#fb7185' }}>{expValidation}</div>
          )}

          {runs.length > 0 && (
            <>
              <div className="row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                {minWaitRun && (
                  <div className="algo-callout">
                    <div className="mono faint" style={{ fontSize: 10 }}>
                      <Award size={12} style={{ verticalAlign: -2, color: 'var(--cyan)' }} /> LOWEST AVG WAITING TIME
                    </div>
                    <div className="algo-title" style={{ marginTop: 2 }}>
                      {minWaitRun.algorithm} · {minWaitRun.metrics.avgWaitingTicks.toFixed(2)} ticks
                    </div>
                  </div>
                )}
                {minTurnRun && (
                  <div className="algo-callout">
                    <div className="mono faint" style={{ fontSize: 10 }}>
                      <Award size={12} style={{ verticalAlign: -2, color: 'var(--cyan)' }} /> FASTEST AVG TURNAROUND
                    </div>
                    <div className="algo-title" style={{ marginTop: 2 }}>
                      {minTurnRun.algorithm} · {minTurnRun.metrics.avgTurnaroundTicks.toFixed(2)} ticks
                    </div>
                  </div>
                )}
                {maxFairRun && (
                  <div className="algo-callout">
                    <div className="mono faint" style={{ fontSize: 10 }}>
                      <Award size={12} style={{ verticalAlign: -2, color: 'var(--cyan)' }} /> HIGHEST JAIN FAIRNESS INDEX
                    </div>
                    <div className="algo-title" style={{ marginTop: 2 }}>
                      {maxFairRun.algorithm} · J = {maxFairRun.metrics.jainFairnessIndex.toFixed(3)}
                    </div>
                  </div>
                )}
              </div>

              {minWaitRun && maxFairRun && (
                <InsightBanner
                  title="Multi-Algorithm Trade-Off Synthesis"
                  tone="info"
                  badges={[
                    `Best Wait: ${minWaitRun.algorithm}`,
                    `Best Fairness: ${maxFairRun.algorithm}`,
                    `Seed=${benchSeed}`,
                  ]}
                  summary={`${minWaitRun.algorithm} minimized queue delay (${minWaitRun.metrics.avgWaitingTicks.toFixed(2)}t mean wait), while ${maxFairRun.algorithm} delivered peak fairness (J=${maxFairRun.metrics.jainFairnessIndex.toFixed(3)}). Increase Context Switch Overhead or enable Aging to evaluate tail-latency sensitivity.`}
                />
              )}

              <div className="row" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <div style={{ width: '100%', height: 240 }}>
                  <ResponsiveContainer>
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                      <XAxis dataKey="algorithm" stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                      <YAxis stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="avgWaiting" name="Avg Waiting (t)" fill="#d97706" />
                      <Bar dataKey="avgResponse" name="Avg Response (t)" fill="#635596" />
                      <Bar dataKey="avgTurnaround" name="Avg Turnaround (t)" fill="#3d6b89" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div style={{ width: '100%', height: 240 }}>
                  <ResponsiveContainer>
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                      <XAxis dataKey="algorithm" stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                      <YAxis stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="contextSwitches" name="Context Switches" fill="#635596" />
                      <Bar dataKey="utilizationPct" name="CPU Utilization (%)" fill="#3b7a64" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <table className="grid">
                <thead>
                  <tr>
                    <th>Algorithm</th>
                    <th className="num">Completed</th>
                    <th className="num">Avg Waiting</th>
                    <th className="num">Avg Response</th>
                    <th className="num">Avg Turnaround</th>
                    <th className="num">Ctx Switches</th>
                    <th className="num">Preemptions</th>
                    <th className="num">CPU Util (Sim)</th>
                    <th className="num">Throughput</th>
                    <th className="num">Jain Fairness J</th>
                    <th>State Digest</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((c) => (
                    <tr key={c.algorithm}>
                      <td className="mono" style={{ color: 'var(--cyan)' }}>
                        <strong>{c.algorithm}</strong>
                      </td>
                      <td className="num mono">
                        {c.metrics.completedWorkloads}/{c.metrics.totalWorkloads}
                      </td>
                      <td className="num mono">{c.metrics.avgWaitingTicks.toFixed(2)}t</td>
                      <td className="num mono">{c.metrics.avgResponseTicks.toFixed(2)}t</td>
                      <td className="num mono">{c.metrics.avgTurnaroundTicks.toFixed(2)}t</td>
                      <td className="num mono">{c.metrics.totalContextSwitches}</td>
                      <td className="num mono">{c.metrics.totalPreemptions}</td>
                      <td className="num mono">{c.metrics.totalUtilizationPct.toFixed(1)}%</td>
                      <td className="num mono">{c.metrics.throughputPerSec.toFixed(1)} /s</td>
                      <td className="num mono">{c.metrics.jainFairnessIndex.toFixed(3)}</td>
                      <td className="mono faint">{c.digest}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </Panel>

      <div className="row" style={{ gridTemplateColumns: '420px 1fr', alignItems: 'start' }}>
        <div className="stack">
          <Panel title="Create & Run Custom Experiment" tag={<span className="tag cyan">live + sqlite</span>}>
            <div className="stack">
              <div className="row" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <label className="fld">
                  Run Name
                  <input className="inp" value={customName} onChange={(e) => setCustomName(e.target.value)} />
                </label>
                <label className="fld">
                  Scheduler Algorithm
                  <select
                    className="inp"
                    value={customScheduler}
                    onChange={(e) => setCustomScheduler(e.target.value as SchedulerAlgorithm)}
                  >
                    <option value="FCFS">FCFS</option>
                    <option value="RoundRobin">RoundRobin</option>
                    <option value="Priority">Priority</option>
                    <option value="SJF">SJF</option>
                    <option value="SRTF">SRTF</option>
                    <option value="WeightedFair">WeightedFair</option>
                  </select>
                </label>
                <label className="fld">
                  <ParamHint label="Seed" unit="PRNG" hint="Deterministic PRNG seed applied on engine reset." />
                  <input className="inp" value={customSeed} onChange={(e) => setCustomSeed(e.target.value.replace(/\D/g, ''))} />
                </label>
                <label className="fld">
                  <ParamHint label="Step Ticks" unit="1..500" hint="Logical clock ticks executed before auto-saving to SQLite." />
                  <input className="inp" value={customTicks} onChange={(e) => setCustomTicks(e.target.value.replace(/\D/g, ''))} />
                </label>
                <label className="fld">
                  <ParamHint label="Quantum" unit="1..64t" hint="Time slice for RoundRobin / preemptive time-sharing." />
                  <input className="inp" value={customQuantum} onChange={(e) => setCustomQuantum(e.target.value.replace(/\D/g, ''))} />
                </label>
                <label className="fld">
                  <ParamHint label="Ctx Ovh" unit="0..10t" hint="Ticks spent context switching between vCPUs/tasks." />
                  <input className="inp" value={customOverhead} onChange={(e) => setCustomOverhead(e.target.value.replace(/\D/g, ''))} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={customPreemptive} onChange={(e) => setCustomPreemptive(e.target.checked)} />
                  Preemptive
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={customHigherWins} onChange={(e) => setCustomHigherWins(e.target.checked)} />
                  Higher # Priority
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={customAging} onChange={(e) => setCustomAging(e.target.checked)} />
                  Aging
                </label>
                {customAging && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span>Interval:</span>
                    <input
                      className="inp"
                      style={{ width: 52 }}
                      value={customAgingInterval}
                      onChange={(e) => setCustomAgingInterval(e.target.value.replace(/\D/g, ''))}
                    />
                  </label>
                )}
              </div>
              <button className="btn primary" disabled={runningCustom} onClick={runCustomExperiment}>
                <Play size={13} /> {runningCustom ? 'Executing & Saving…' : 'Run Custom Experiment & Save'}
              </button>
            </div>
          </Panel>

          <Panel title="Save Current Experiment to SQLite" tag={<span className="tag violet">persistence</span>}>
            <div className="stack">
              <label className="fld">
                Experiment Name
                <input
                  className="inp"
                  value={expName}
                  onChange={(e) => setExpName(e.target.value)}
                  placeholder={`${snap.config.scheduler}-t${snap.clock.tick}-s${snap.config.seed}`}
                />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
                <label className="fld">
                  Domain
                  <select className="inp" value={expDomain} onChange={(e) => setExpDomain(e.target.value)}>
                    <option value="scheduler">scheduler</option>
                    <option value="memory">memory</option>
                    <option value="paging">paging</option>
                    <option value="migration">migration</option>
                    <option value="storage">storage</option>
                    <option value="network">network</option>
                    <option value="security">security</option>
                  </select>
                </label>
                <label className="fld">
                  Description (optional)
                  <input
                    className="inp"
                    value={expDescription}
                    onChange={(e) => setExpDescription(e.target.value)}
                    placeholder="Hypotheses or workload notes"
                  />
                </label>
              </div>
              <div className="mono faint" style={{ fontSize: 11 }}>
                Will persist: {snap.config.scheduler}, seed {snap.config.seed}, tick {snap.clock.tick}, digest {snap.digest}, and full metrics snapshot.
              </div>
              <button className="btn primary" onClick={saveCurrentRun}>
                <Save size={13} /> Save Experiment Run
              </button>
            </div>
          </Panel>
        </div>

        <Panel title="Saved SQLite Experiments" flush meta={<span>{experiments.length} saved runs · check 2+ to compare</span>}>
          {experiments.length === 0 ? (
            <div className="empty-row">No saved experiments yet. Save the current simulation state on the left or run the benchmark suite.</div>
          ) : (
            <table className="grid">
              <thead>
                <tr>
                  <th>Cmp</th>
                  <th>ID</th>
                  <th>Name</th>
                  <th>Scheduler</th>
                  <th className="num">Seed</th>
                  <th>Status</th>
                  <th>Digest</th>
                  <th>Created At</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {experiments.map((ex) => (
                  <tr key={ex.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Compare experiment ${ex.id}`}
                        checked={compareIds.includes(ex.id)}
                        onChange={() => toggleCompareId(ex.id)}
                      />
                    </td>
                    <td className="mono faint">#{ex.id}</td>
                    <td>
                      <div className="mono">{ex.name}</div>
                      <div className="faint" style={{ fontSize: 10 }}>
                        {ex.domain || 'scheduler'} · v{ex.versionNumber ?? 1}
                      </div>
                    </td>
                    <td>
                      <span className="tag cyan">{ex.scheduler}</span>
                    </td>
                    <td className="num mono">{ex.seed}</td>
                    <td className="mono dim">{ex.status}</td>
                    <td className="mono faint">{ex.digest}</td>
                    <td className="mono dim">{ex.createdAt}</td>
                    <td className="num">
                      <span style={{ display: 'inline-flex', gap: 6 }}>
                        <button
                          className="btn-xs"
                          onClick={() => handleInspectExperiment(ex.id)}
                        >
                          Inspect
                        </button>
                        <button
                          className="btn-xs"
                          onClick={() => handleReopenExperiment(ex.id)}
                          title="Reopen saved configuration in live engine"
                        >
                          <FolderOpen size={11} />
                        </button>
                        <button
                          className="btn-xs"
                          onClick={() => handleDuplicateExperiment(ex)}
                          title="Duplicate experiment"
                        >
                          <Copy size={11} />
                        </button>
                        <button
                          className="btn-xs danger"
                          onClick={async () => {
                            try {
                              await api.deleteExperiment(ex.id);
                              if (selectedExp?.id === ex.id) setSelectedExp(null);
                              setCompareIds((prev) => prev.filter((x) => x !== ex.id));
                              await refreshExperiments();
                            } catch (err) {
                              engineStore.reportError('EXPERIMENTS', err instanceof Error ? err.message : String(err));
                            }
                          }}
                          title="Delete saved experiment"
                        >
                          <Trash2 size={11} />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      {multiCompareRuns.length >= 2 && (
        <Panel
          title={`Multi-Run Saved Experiment Comparison (${multiCompareRuns.length} runs selected)`}
          tag={<span className="tag violet">sqlite compare</span>}
          meta={
            <button type="button" className="btn-xs" onClick={() => setCompareIds([])}>
              Clear Selection
            </button>
          }
        >
          <div className="stack">
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer>
                <BarChart
                  data={multiCompareRuns.map((r) => ({
                    label: `#${r.id} ${r.name}`,
                    avgWaiting: Number((r.metrics?.avgWaitingTicks ?? 0).toFixed(2)),
                    avgTurnaround: Number((r.metrics?.avgTurnaroundTicks ?? 0).toFixed(2)),
                    utilizationPct: Number((r.metrics?.totalUtilizationPct ?? 0).toFixed(1)),
                  }))}
                  margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                  <XAxis dataKey="label" stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                  <YAxis stroke="var(--text-dim)" tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="avgWaiting" name="Avg Waiting (t)" fill="#d97706" />
                  <Bar dataKey="avgTurnaround" name="Avg Turnaround (t)" fill="#3d6b89" />
                  <Bar dataKey="utilizationPct" name="CPU Util (%)" fill="#3b7a64" />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <table className="grid">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Scheduler</th>
                  <th className="num">Seed</th>
                  <th className="num">Avg Wait</th>
                  <th className="num">Avg Response</th>
                  <th className="num">Avg Turnaround</th>
                  <th className="num">Ctx Switches</th>
                  <th className="num">CPU Util</th>
                  <th className="num">Jain J</th>
                </tr>
              </thead>
              <tbody>
                {multiCompareRuns.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">#{r.id} {r.name}</td>
                    <td className="mono">{r.scheduler}</td>
                    <td className="num mono">{r.seed}</td>
                    <td className="num mono">{(r.metrics?.avgWaitingTicks ?? 0).toFixed(2)}t</td>
                    <td className="num mono">{(r.metrics?.avgResponseTicks ?? 0).toFixed(2)}t</td>
                    <td className="num mono">{(r.metrics?.avgTurnaroundTicks ?? 0).toFixed(2)}t</td>
                    <td className="num mono">{r.metrics?.totalContextSwitches ?? 0}</td>
                    <td className="num mono">{(r.metrics?.totalUtilizationPct ?? 0).toFixed(1)}%</td>
                    <td className="num mono">{(r.metrics?.jainFairnessIndex ?? 0).toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {selectedExp && (
        <Panel
          title={`Experiment #${selectedExp.id}: ${selectedExp.name}`}
          tag={<span className="tag cyan">{selectedExp.scheduler}</span>}
          meta={
            <span style={{ display: 'inline-flex', gap: 6 }}>
              <button type="button" className="btn-xs" onClick={() => exportExperimentCsv(selectedExp)}>
                Export Experiment CSV
              </button>
              <button type="button" className="btn-xs" onClick={() => exportExperimentJson(selectedExp)}>
                Export Experiment JSON
              </button>
              <button type="button" className="btn-xs" onClick={() => setSelectedExp(null)}>
                Close
              </button>
            </span>
          }
        >
          <div className="stack">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(
                [
                  ['summary', 'Metrics Summary'],
                  ['workloads', `Workloads Log (${selectedExp.workloads?.length ?? 0})`],
                  ['switches', `Context Switches (${selectedExp.results?.contextSwitches?.length ?? 0})`],
                  ['timeline', `Timeline Segments (${selectedExp.results?.timeline?.length ?? 0})`],
                  ['versions', `Runs & Versions (${selectedRuns.length} / ${selectedVersions.length})`],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  className={inspectTab === tabId ? 'btn primary' : 'btn'}
                  onClick={() => setInspectTab(tabId)}
                >
                  {label}
                </button>
              ))}
            </div>

            {inspectTab === 'summary' && (
              <div className="row" style={{ gridTemplateColumns: 'repeat(6, 1fr)' }}>
                <div>
                  <div className="faint" style={{ fontSize: 10 }}>
                    AVG WAITING
                  </div>
                  <div className="mono">{selectedExp.metrics?.avgWaitingTicks?.toFixed(2)}t</div>
                </div>
                <div>
                  <div className="faint" style={{ fontSize: 10 }}>
                    AVG TURNAROUND
                  </div>
                  <div className="mono">{selectedExp.metrics?.avgTurnaroundTicks?.toFixed(2)}t</div>
                </div>
                <div>
                  <div className="faint" style={{ fontSize: 10 }}>
                    AVG RESPONSE
                  </div>
                  <div className="mono">{selectedExp.metrics?.avgResponseTicks?.toFixed(2)}t</div>
                </div>
                <div>
                  <div className="faint" style={{ fontSize: 10 }}>
                    CPU UTIL (SIM)
                  </div>
                  <div className="mono">{selectedExp.metrics?.totalUtilizationPct?.toFixed(1)}%</div>
                </div>
                <div>
                  <div className="faint" style={{ fontSize: 10 }}>
                    CTX SWITCHES
                  </div>
                  <div className="mono">{selectedExp.metrics?.totalContextSwitches}</div>
                </div>
                <div>
                  <div className="faint" style={{ fontSize: 10 }}>
                    JAIN FAIRNESS J
                  </div>
                  <div className="mono">{selectedExp.metrics?.jainFairnessIndex?.toFixed(3)}</div>
                </div>
              </div>
            )}

            {inspectTab === 'workloads' && (
              <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                {(selectedExp.workloads?.length ?? 0) === 0 ? (
                  <div className="empty-row">No workload execution log stored for this snapshot.</div>
                ) : (
                  <table className="grid">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Name</th>
                        <th>VM</th>
                        <th className="num">Arrival</th>
                        <th className="num">Burst</th>
                        <th className="num">Prio</th>
                        <th className="num">Wait</th>
                        <th className="num">Turnaround</th>
                        <th>State</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedExp.workloads ?? []).map((w) => (
                        <tr key={w.id}>
                          <td className="mono">#{w.id}</td>
                          <td className="mono">{w.name}</td>
                          <td className="mono">VM {w.vmId}</td>
                          <td className="num mono">{w.arrivalTick}t</td>
                          <td className="num mono">{w.burstTicks}t</td>
                          <td className="num mono">{w.priority}</td>
                          <td className="num mono">{w.waitingTicks ?? 0}t</td>
                          <td className="num mono">{w.turnaroundTicks ?? 0}t</td>
                          <td className="mono">{w.state}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {inspectTab === 'switches' && (
              <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                {(selectedExp.results?.contextSwitches?.length ?? 0) === 0 ? (
                  <div className="empty-row">No context switches logged in this experiment.</div>
                ) : (
                  <table className="grid">
                    <thead>
                      <tr>
                        <th>Tick</th>
                        <th>Core</th>
                        <th>Prev vCPU</th>
                        <th>Next vCPU</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedExp.results?.contextSwitches ?? []).map((cs, idx) => (
                        <tr key={idx}>
                          <td className="mono">t={cs.tick}</td>
                          <td className="mono">C{cs.coreId}</td>
                          <td className="mono">{cs.prevVcpuId ?? 'IDLE'}</td>
                          <td className="mono">{cs.nextVcpuId ?? 'IDLE'}</td>
                          <td className="mono">{cs.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {inspectTab === 'timeline' && (
              <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                {(selectedExp.results?.timeline?.length ?? 0) === 0 ? (
                  <div className="empty-row">No timeline segments recorded in this experiment.</div>
                ) : (
                  <table className="grid">
                    <thead>
                      <tr>
                        <th>Window</th>
                        <th>Core</th>
                        <th>VM / vCPU</th>
                        <th>Workload</th>
                        <th>State</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedExp.results?.timeline ?? []).slice(0, 120).map((seg, idx) => (
                        <tr key={idx}>
                          <td className="mono">t={seg.startTick}..{seg.endTick}</td>
                          <td className="mono">C{seg.coreId}</td>
                          <td className="mono">VM {seg.vmId ?? '-'} / v{seg.vcpuId ?? '-'}</td>
                          <td className="mono">{seg.workloadId ?? '-'}</td>
                          <td className="mono">{seg.state}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {inspectTab === 'versions' && (
              <div className="stack">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    className="inp"
                    style={{ flex: 1, minWidth: 220 }}
                    placeholder="Version notes (e.g. Adjusted quantum / vCPU topology)"
                    value={versionNotes}
                    onChange={(e) => setVersionNotes(e.target.value)}
                  />
                  <button type="button" className="btn primary" onClick={handleSaveVersion}>
                    <GitBranch size={13} /> Save Live Config Version
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
                  <div>
                    <div className="faint" style={{ fontSize: 11, marginBottom: 4 }}>
                      NON-DESTRUCTIVE EXECUTION RUNS ({selectedRuns.length})
                    </div>
                    {selectedRuns.length === 0 ? (
                      <div className="empty-row">No run records yet.</div>
                    ) : (
                      <table className="grid">
                        <thead>
                          <tr>
                            <th>Run</th>
                            <th>Algorithm</th>
                            <th>Seed</th>
                            <th>Digest</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedRuns.map((r) => (
                            <tr key={r.id}>
                              <td className="mono">#{r.runNumber}</td>
                              <td className="mono">{r.algorithm}</td>
                              <td className="mono">{r.seed}</td>
                              <td className="mono faint">{r.digest}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <div>
                    <div className="faint" style={{ fontSize: 11, marginBottom: 4 }}>
                      CONFIGURATION VERSIONS ({selectedVersions.length})
                    </div>
                    {selectedVersions.length === 0 ? (
                      <div className="empty-row">No version snapshots yet.</div>
                    ) : (
                      <table className="grid">
                        <thead>
                          <tr>
                            <th>Ver</th>
                            <th>Notes</th>
                            <th>Created</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedVersions.map((v) => (
                            <tr key={v.id}>
                              <td className="mono">v{v.versionNumber}</td>
                              <td>{v.notes}</td>
                              <td className="mono faint">{v.createdAt}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Re-Run / Modify Parameters Panel */}
            <div style={{ paddingTop: 12, borderTop: '1px solid var(--line)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--cyan)', marginBottom: 8 }}>
                RE-RUN EXPERIMENT WITH MODIFIED PARAMETERS
              </div>
              <div className="row" style={{ gridTemplateColumns: 'repeat(6, 1fr)', alignItems: 'end' }}>
                <label className="fld">
                  New Run Name
                  <input className="inp" value={rerunName} onChange={(e) => setRerunName(e.target.value)} />
                </label>
                <label className="fld">
                  Scheduler
                  <select
                    className="inp"
                    value={rerunScheduler}
                    onChange={(e) => setRerunScheduler(e.target.value as SchedulerAlgorithm)}
                  >
                    <option value="FCFS">FCFS</option>
                    <option value="RoundRobin">RoundRobin</option>
                    <option value="Priority">Priority</option>
                    <option value="SJF">SJF</option>
                    <option value="SRTF">SRTF</option>
                    <option value="WeightedFair">WeightedFair</option>
                  </select>
                </label>
                <label className="fld">
                  Seed
                  <input className="inp" value={rerunSeed} onChange={(e) => setRerunSeed(e.target.value.replace(/\D/g, ''))} />
                </label>
                <label className="fld">
                  Step Ticks
                  <input className="inp" value={rerunTicks} onChange={(e) => setRerunTicks(e.target.value.replace(/\D/g, ''))} />
                </label>
                <label className="fld">
                  RR Quantum
                  <input className="inp" value={rerunQuantum} onChange={(e) => setRerunQuantum(e.target.value.replace(/\D/g, ''))} />
                </label>
                <label className="fld">
                  Ctx Overhead
                  <input className="inp" value={rerunOverhead} onChange={(e) => setRerunOverhead(e.target.value.replace(/\D/g, ''))} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, fontSize: 11.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={rerunPreemptive} onChange={(e) => setRerunPreemptive(e.target.checked)} />
                  Preemptive Priority
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={rerunHigherWins} onChange={(e) => setRerunHigherWins(e.target.checked)} />
                  Higher # Priority
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={rerunAging} onChange={(e) => setRerunAging(e.target.checked)} />
                  Aging
                </label>
                {rerunAging && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span>Interval:</span>
                    <input
                      className="inp"
                      style={{ width: 52 }}
                      value={rerunAgingInterval}
                      onChange={(e) => setRerunAgingInterval(e.target.value.replace(/\D/g, ''))}
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="btn primary"
                  disabled={rerunning}
                  onClick={() => handleRerunExperiment(false)}
                >
                  <Play size={13} /> {rerunning ? 'Re-Running…' : 'Re-Run & Save New (Isolated)'}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={rerunning}
                  onClick={() => handleRerunExperiment(true)}
                >
                  <Play size={13} /> Replay Into Live Engine
                </button>
              </div>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
