import { useState } from 'react';
import { Activity, FastForward, Pause, Play, RotateCcw, Sparkles, StepForward } from 'lucide-react';
import type { ComparisonRun, SchedulerAlgorithm } from '../api/types';
import { api } from '../api/rest';
import { engineStore, useEngine } from '../state/engineStore';
import { ExecutionTimeline } from '../components/timeline/ExecutionTimeline';
import { Panel, StateBadge } from '../components/ui/Panel';
import { topology } from '../lib/format';
import { vcpuColor } from '../theme/stateColors';

const ALGO_INFO: Record<
  SchedulerAlgorithm,
  { title: string; short: string; badge: string; desc: string; tieBreak: string }
> = {
  FCFS: {
    title: 'First-Come, First-Served (FCFS)',
    short: 'FCFS',
    badge: 'Non-preemptive FIFO',
    desc: 'Dispatches ready vCPUs in strict arrival order. Once a vCPU acquires a physical core, it runs until its assigned workload burst completes.',
    tieBreak: 'readyOrderSeq ASC → vcpu.id ASC',
  },
  RoundRobin: {
    title: 'Round Robin (Time-Quantum Preemptive)',
    short: 'Round Robin',
    badge: 'Quantum Rotation',
    desc: 'Slices physical CPU time into configurable quanta (Q ticks). When quantumUsedTicks >= Q and another runnable vCPU or ready workload awaits, the running vCPU is preempted and rotated to the tail of the FIFO ready queue.',
    tieBreak: 'readyOrderSeq ASC → vcpu.id ASC',
  },
  Priority: {
    title: 'Priority Scheduling (Preemptive / Non-Preemptive)',
    short: 'Priority',
    badge: 'Priority Rank',
    desc: 'Ranks vCPUs by effective priority. In preemptive mode, a newly ready higher-priority vCPU immediately preempts the lowest-priority running vCPU on the host.',
    tieBreak: 'effectivePriority → readyOrderSeq ASC → vcpu.id ASC',
  },
  SJF: {
    title: 'Shortest Job First (SJF / SRTF)',
    short: 'SJF',
    badge: 'Shortest Burst',
    desc: 'Selects the ready workload/vCPU with the smallest remaining CPU burst (remainingTicks). Minimizes average waiting time across deterministic batch workloads.',
    tieBreak: 'remainingTicks ASC → arrivalTick ASC → vcpu.id ASC',
  },
  WeightedFair: {
    title: 'Weighted Fair Scheduling (Proportional Share)',
    short: 'Weighted Fair',
    badge: 'vruntime += 100/w',
    desc: 'Allocates physical CPU time proportionally to vCPU weight. Each executed tick advances virtualRuntime by 100 / weight; the scheduler dispatches the vCPU with minimum virtualRuntime.',
    tieBreak: 'virtualRuntime ASC → readyOrderSeq ASC → vcpu.id ASC',
  },
};

export function SchedulerLab() {
  const snap = useEngine((s) => s.snapshot);
  const busy = useEngine((s) => s.busy);
  const intervalMs = useEngine((s) => s.autoStepIntervalMs);
  const run = engineStore.exec;
  const [quickCompare, setQuickCompare] = useState<ComparisonRun[]>([]);
  const [comparing, setComparing] = useState(false);

  if (!snap) {
    return <div className="hint mono">Waiting for engine snapshot…</div>;
  }

  const cfg = snap.config;
  const sc = cfg.schedulerConfig ?? {
    algorithm: cfg.scheduler as SchedulerAlgorithm,
    quantumTicks: 4,
    preemptive: true,
    higherNumberHigherPriority: false,
    contextSwitchOverheadTicks: 0,
  };
  const info = ALGO_INFO[sc.algorithm] ?? ALGO_INFO.FCFS;
  const t = topology(snap);
  const allVcpus = snap.vms.flatMap((v) => v.vcpus);
  const runState = snap.run.state ?? snap.run.mode;
  const isRunning = runState === 'running';

  const runQuickCompare = async () => {
    setComparing(true);
    try {
      const res = await api.compareAlgorithms({
        ticks: 40,
        quantumTicks: sc.quantumTicks,
        contextSwitchOverheadTicks: sc.contextSwitchOverheadTicks,
        preemptivePriority: sc.preemptive,
        saveToDb: false,
      });
      setQuickCompare(res.runs ?? []);
    } catch (err) {
      engineStore.reportError('COMPARE_ERR', String(err));
    } finally {
      setComparing(false);
    }
  };

  return (
    <div className="stack">
      <div className="lab-banner">
        <div>
          <div className="lab-banner-title">
            <Activity size={16} style={{ color: 'var(--cyan)' }} />
            <h1>CPU Scheduling &amp; Logic-Analyzer Laboratory</h1>
            <span className="tag cyan">{sc.algorithm}</span>
            <span className="tag violet">q={sc.quantumTicks}t · ovh={sc.contextSwitchOverheadTicks}t</span>
          </div>
          <div className="lab-banner-sub">
            Compare FCFS, Round Robin, Priority, SJF, and Weighted Fair scheduling with live quantum preemption, context-switch overhead, and Gantt trace analysis.
          </div>
        </div>
        <div className="lab-banner-controls">
          <button className="btn primary" disabled={comparing} onClick={runQuickCompare}>
            <Sparkles size={13} /> {comparing ? 'Benchmarking 5 Schedulers…' : 'Compare All 5 Schedulers'}
          </button>
        </div>
      </div>

      {/* 5 Interactive Algorithm Selector Cards */}
      <div className="scheduler-cards">
        {(Object.keys(ALGO_INFO) as SchedulerAlgorithm[]).map((alg) => {
          const item = ALGO_INFO[alg];
          const active = sc.algorithm === alg;
          return (
            <button
              key={alg}
              type="button"
              className={`sched-card ${active ? 'active' : ''}`}
              disabled={busy}
              onClick={() => run(() => api.configureScheduler({ algorithm: alg }))}
            >
              <div className="sched-card-name">
                <span>{item.short}</span>
                {active && <span className="tag cyan">ACTIVE</span>}
              </div>
              <div className="sched-card-badge">{item.badge}</div>
              <div className="faint mono" style={{ fontSize: 10, marginTop: 4 }}>
                {item.tieBreak}
              </div>
            </button>
          );
        })}
      </div>

      <div className="row" style={{ gridTemplateColumns: '1.25fr 1fr', alignItems: 'stretch' }}>
        <Panel
          title="Active Policy Configuration & Tie-Break Specification"
          tag={<span className="tag cyan">{sc.algorithm}</span>}
          meta={<span>{info.badge}</span>}
        >
          <div className="stack">
            <div className="algo-callout">
              <div className="algo-title">{info.title}</div>
              <p className="dim" style={{ margin: '4px 0 6px' }}>
                {info.desc}
              </p>
              <div className="mono faint" style={{ fontSize: 11 }}>
                Deterministic tie-break: <code>{info.tieBreak}</code>
              </div>
            </div>

            <div className="row" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              <label className="fld">
                Quantum (ticks)
                <input
                  className="inp"
                  type="number"
                  min={1}
                  max={1000}
                  value={sc.quantumTicks}
                  disabled={busy}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v >= 1) run(() => api.configureScheduler({ quantumTicks: v }));
                  }}
                />
              </label>
              <label className="fld">
                Ctx-Switch Overhead
                <input
                  className="inp"
                  type="number"
                  min={0}
                  max={20}
                  value={sc.contextSwitchOverheadTicks}
                  disabled={busy}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v >= 0 && v <= 20) run(() => api.configureScheduler({ contextSwitchOverheadTicks: v }));
                  }}
                />
              </label>
              <label className="fld">
                Preemptive Mode
                <select
                  className="inp"
                  value={sc.preemptive ? 'true' : 'false'}
                  disabled={busy}
                  onChange={(e) => run(() => api.configureScheduler({ preemptive: e.target.value === 'true' }))}
                >
                  <option value="true">Preemptive</option>
                  <option value="false">Non-Preemptive</option>
                </select>
              </label>
              <label className="fld">
                Priority Direction
                <select
                  className="inp"
                  value={sc.higherNumberHigherPriority ? 'high' : 'low'}
                  disabled={busy}
                  onChange={(e) => run(() => api.configureScheduler({ higherNumberHigherPriority: e.target.value === 'high' }))}
                >
                  <option value="low">Lower # = Higher Prio</option>
                  <option value="high">Higher # = Higher Prio</option>
                </select>
              </label>
            </div>
          </div>
        </Panel>

        <Panel
          title="Simulation Clock & Lab Scenarios"
          tag={<span className="tag violet">tick {snap.clock.tick}</span>}
          meta={<span>{runState.toUpperCase()}</span>}
        >
          <div className="stack">
            <div className="row" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
              <button className="btn primary" disabled={busy} onClick={() => run(() => api.step(1))}>
                <StepForward size={13} /> +1t
              </button>
              <button className="btn" disabled={busy} onClick={() => run(() => api.step(5))}>
                +5t
              </button>
              <button className="btn" disabled={busy} onClick={() => run(() => api.step(10))}>
                <FastForward size={13} /> +10t
              </button>
              <button className="btn" disabled={busy} onClick={() => run(() => api.step(25))}>
                +25t
              </button>
              <button className="btn" disabled={busy} onClick={() => run(() => api.step(50))}>
                +50t
              </button>
            </div>

            <div className="row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
              {!isRunning ? (
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() => run(() => api.simulationControl(runState === 'paused' ? 'resume' : 'start'))}
                >
                  <Play size={13} /> {runState === 'paused' ? 'Resume Auto-Step' : 'Start Auto-Step'}
                </button>
              ) : (
                <button className="btn" disabled={busy} onClick={() => run(() => api.simulationControl('pause'))}>
                  <Pause size={13} /> Pause Auto-Step
                </button>
              )}
              <select
                className="inp"
                value={intervalMs}
                onChange={(e) => engineStore.setAutoStepIntervalMs(Number(e.target.value))}
                aria-label="Auto-step speed"
              >
                <option value={300}>Slow (300 ms/t)</option>
                <option value={180}>Normal (180 ms/t)</option>
                <option value={90}>Fast (90 ms/t)</option>
                <option value={45}>Turbo (45 ms/t)</option>
              </select>
              <button className="btn danger" disabled={busy} onClick={() => run(() => api.reset(cfg.seed))}>
                <RotateCcw size={13} /> Reset (seed {cfg.seed})
              </button>
            </div>

            <div className="row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
              <button className="btn" disabled={busy} onClick={() => run(() => api.loadPreset('default-lab', cfg.seed))}>
                <Sparkles size={12} /> Preset: Dual-Host Lab (5 VMs)
              </button>
              <button className="btn" disabled={busy} onClick={() => run(() => api.loadPreset('single-host-contention', cfg.seed))}>
                <Sparkles size={12} /> Preset: Single-Host Contention
              </button>
            </div>
          </div>
        </Panel>
      </div>

      {quickCompare.length > 0 && (
        <Panel
          title="Side-by-Side 5-Algorithm Scheduler Comparison (Identical Seed & Topology)"
          tag={<span className="tag cyan">deterministic benchmark</span>}
          meta={
            <button className="btn-xs" onClick={() => setQuickCompare([])}>
              Dismiss
            </button>
          }
          flush
        >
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
                <th className="num">Jain Fairness J</th>
                <th>State Digest</th>
              </tr>
            </thead>
            <tbody>
              {quickCompare.map((c) => (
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
                  <td className="num mono">{c.metrics.jainFairnessIndex.toFixed(3)}</td>
                  <td className="mono faint">{c.digest}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      <ExecutionTimeline snap={snap} showContextSwitchTable />

      <Panel
        title="vCPU Scheduler State & Queue Inspector"
        flush
        meta={<span>{allVcpus.filter((v) => v.state === 'running').length} running · {allVcpus.filter((v) => v.state === 'ready').length} ready</span>}
      >
        {allVcpus.length === 0 ? (
          <div className="empty-row">No vCPUs provisioned. Load a preset scenario above or create a VM.</div>
        ) : (
          <table className="grid">
            <thead>
              <tr>
                <th>vCPU</th>
                <th>VM / Host</th>
                <th>State</th>
                <th>Assigned Core</th>
                <th>Active Workload (rem / burst)</th>
                <th className="num">Quantum Used</th>
                <th className="num">Priority</th>
                <th className="num">Weight</th>
                <th className="num">vRuntime</th>
                <th className="num">Sw / Pre / Mig</th>
                <th className="num">Run / Wait</th>
              </tr>
            </thead>
            <tbody>
              {allVcpus.map((v) => {
                const vm = t.vmById.get(v.vmId);
                const host = vm ? t.hostById.get(vm.hostId) : undefined;
                const core = v.coreId != null ? t.coreById.get(v.coreId) : undefined;
                const wl = v.workloadId != null ? t.workloadById.get(v.workloadId) : undefined;
                return (
                  <tr key={v.id}>
                    <td className="mono">
                      vcpu{v.index} <span className="faint">#{v.id}</span>
                    </td>
                    <td className="mono dim">
                      {vm?.name} ({host?.name})
                    </td>
                    <td>
                      <StateBadge label={v.state} color={vcpuColor(v.state)} />
                    </td>
                    <td className="mono">{core ? `core${core.index} (#${core.id})` : '—'}</td>
                    <td className="mono">{wl ? `${wl.name} (${wl.remainingTicks}/${wl.burstTicks}t)` : '—'}</td>
                    <td className="num mono">
                      {v.quantumUsedTicks ?? 0} / {sc.quantumTicks}t
                    </td>
                    <td className="num mono">{wl ? wl.priority : (v.priority ?? 0)}</td>
                    <td className="num mono">{v.weight ?? 100}</td>
                    <td className="num mono">{(v.virtualRuntime ?? 0).toFixed(2)}</td>
                    <td className="num mono">
                      {v.contextSwitches ?? 0} / {v.preemptions ?? 0} / {v.migrations ?? 0}
                    </td>
                    <td className="num mono">
                      {v.runTicks}t / {v.waitTicks ?? 0}t
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
