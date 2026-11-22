import { useEffect, useState } from 'react';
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
import { Award, History, Play, Save, Trash2 } from 'lucide-react';
import type { ComparisonRun, ExperimentSummary } from '../api/types';
import { api } from '../api/rest';
import { engineStore, useEngine } from '../state/engineStore';
import { Panel } from '../components/ui/Panel';

export function ExperimentsPage() {
  const snap = useEngine((s) => s.snapshot);
  const [runs, setRuns] = useState<ComparisonRun[]>([]);
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([]);
  const [selectedExp, setSelectedExp] = useState<ExperimentSummary | null>(null);
  const [runningCompare, setRunningCompare] = useState(false);

  // Benchmark parameters
  const [benchTicks, setBenchTicks] = useState('45');
  const [benchQuantum, setBenchQuantum] = useState('3');
  const [benchOverhead, setBenchOverhead] = useState('0');
  const [benchPrefix, setBenchPrefix] = useState('cmp');

  // Save current run form
  const [expName, setExpName] = useState('');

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

  if (!snap) {
    return <div className="hint mono">Waiting for engine snapshot…</div>;
  }

  const runBenchmark = async () => {
    setRunningCompare(true);
    try {
      const res = await api.compareAlgorithms({
        ticks: Number(benchTicks) || 45,
        quantumTicks: Number(benchQuantum) || 3,
        preemptivePriority: true,
        contextSwitchOverheadTicks: Number(benchOverhead) || 0,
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

  const saveCurrentRun = async () => {
    try {
      await api.saveExperiment(expName || `${snap.config.scheduler}-t${snap.clock.tick}-s${snap.config.seed}`);
      setExpName('');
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
            <h1>5-Algorithm Benchmark &amp; SQLite Experiment Repository</h1>
            <span className="tag cyan">REPRODUCIBLE RESEARCH</span>
          </div>
          <div className="lab-banner-sub">
            Execute deterministic multi-scheduler benchmarks under identical RNG seeds and persist full experiment snapshots to SQLite.
          </div>
        </div>
        <div className="lab-banner-controls">
          <button className="btn primary" disabled={runningCompare} onClick={runBenchmark}>
            <Play size={13} /> {runningCompare ? 'Running 5 Engines…' : 'Run 5-Algorithm Benchmark'}
          </button>
        </div>
      </div>

      <Panel
        title="5-Algorithm Deterministic Benchmark Suite"
        tag={<span className="tag cyan">identical seed &amp; workload</span>}
        meta={<span>FCFS · RoundRobin · Priority · SJF · WeightedFair</span>}
      >
        <div className="stack">
          <div className="row" style={{ gridTemplateColumns: 'repeat(4, 1fr) auto', alignItems: 'end' }}>
            <label className="fld">
              Sim Ticks
              <input className="inp" value={benchTicks} onChange={(e) => setBenchTicks(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="fld">
              RR Quantum
              <input className="inp" value={benchQuantum} onChange={(e) => setBenchQuantum(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="fld">
              Ctx-Switch Overhead
              <input className="inp" value={benchOverhead} onChange={(e) => setBenchOverhead(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="fld">
              DB Run Prefix
              <input className="inp" value={benchPrefix} onChange={(e) => setBenchPrefix(e.target.value)} />
            </label>
            <button className="btn primary" disabled={runningCompare} onClick={runBenchmark}>
              <Play size={13} /> {runningCompare ? 'Running 5 Engines…' : 'Execute Benchmark Suite'}
            </button>
          </div>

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

              <div className="row" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <div style={{ width: '100%', height: 240 }}>
                  <ResponsiveContainer>
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid stroke="#222b40" strokeDasharray="3 3" />
                      <XAxis dataKey="algorithm" stroke="#8a96ad" tick={{ fontSize: 11 }} />
                      <YAxis stroke="#8a96ad" tick={{ fontSize: 11 }} />
                      <Tooltip contentStyle={{ background: '#0b101c', border: '1px solid #3a507c', fontSize: 12 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="avgWaiting" name="Avg Waiting (t)" fill="#f59e0b" />
                      <Bar dataKey="avgResponse" name="Avg Response (t)" fill="#8b5cf6" />
                      <Bar dataKey="avgTurnaround" name="Avg Turnaround (t)" fill="#22d3ee" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div style={{ width: '100%', height: 240 }}>
                  <ResponsiveContainer>
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid stroke="#222b40" strokeDasharray="3 3" />
                      <XAxis dataKey="algorithm" stroke="#8a96ad" tick={{ fontSize: 11 }} />
                      <YAxis stroke="#8a96ad" tick={{ fontSize: 11 }} />
                      <Tooltip contentStyle={{ background: '#0b101c', border: '1px solid #3a507c', fontSize: 12 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="contextSwitches" name="Context Switches" fill="#8b5cf6" />
                      <Bar dataKey="utilizationPct" name="CPU Utilization (%)" fill="#34d399" />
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

      <div className="row" style={{ gridTemplateColumns: '380px 1fr', alignItems: 'start' }}>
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
            <div className="mono faint" style={{ fontSize: 11 }}>
              Will persist: {snap.config.scheduler}, seed {snap.config.seed}, tick {snap.clock.tick}, digest {snap.digest}, and full metrics snapshot.
            </div>
            <button className="btn primary" onClick={saveCurrentRun}>
              <Save size={13} /> Save Experiment Run
            </button>
          </div>
        </Panel>

        <Panel title="Saved SQLite Experiments" flush meta={<span>{experiments.length} saved runs</span>}>
          {experiments.length === 0 ? (
            <div className="empty-row">No saved experiments yet. Save the current simulation state on the left or run the benchmark suite.</div>
          ) : (
            <table className="grid">
              <thead>
                <tr>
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
                    <td className="mono faint">#{ex.id}</td>
                    <td className="mono">{ex.name}</td>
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
                          onClick={async () => {
                            const detail = await api.getExperiment(ex.id);
                            setSelectedExp(detail.experiment);
                          }}
                        >
                          Inspect
                        </button>
                        <button
                          className="btn-xs danger"
                          onClick={async () => {
                            await api.deleteExperiment(ex.id);
                            if (selectedExp?.id === ex.id) setSelectedExp(null);
                            await refreshExperiments();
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

      {selectedExp && (
        <Panel
          title={`Experiment #${selectedExp.id}: ${selectedExp.name}`}
          tag={<span className="tag cyan">{selectedExp.scheduler}</span>}
          meta={
            <button className="btn-xs" onClick={() => setSelectedExp(null)}>
              Close
            </button>
          }
        >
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
        </Panel>
      )}
    </div>
  );
}
