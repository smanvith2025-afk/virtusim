import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, FastForward, Pause, Play, RotateCcw, Sparkles, StepForward, X } from 'lucide-react';
import type { SchedulerAlgorithm, Snapshot } from '../../api/types';
import { api } from '../../api/rest';
import { engineStore, useEngine } from '../../state/engineStore';
import { Panel } from '../ui/Panel';

const ALGORITHMS: { id: SchedulerAlgorithm; label: string }[] = [
  { id: 'FCFS', label: 'FCFS' },
  { id: 'RoundRobin', label: 'Round Robin' },
  { id: 'Priority', label: 'Priority' },
  { id: 'SJF', label: 'SJF' },
  { id: 'SRTF', label: 'SRTF' },
  { id: 'WeightedFair', label: 'Weighted Fair' },
];

/** Every control issues a command to the C++ engine and renders the snapshot it returns. */
export function ControlPanel({ snap, online }: { snap: Snapshot; online: boolean }) {
  const lastError = useEngine((s) => s.lastError);
  const busy = useEngine((s) => s.busy);
  const run = engineStore.exec;
  const disabled = busy || !online;

  return (
    <Panel title="Control" meta={<span>engine commands</span>}>
      {lastError && (
        <div className="err" role="alert" style={{ marginBottom: 12 }}>
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            <code>{lastError.code}</code> {lastError.message}
          </span>
          <button onClick={() => engineStore.clearError()} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}
      <PresetLoader snap={snap} disabled={disabled} run={run} />
      <SimulationControls snap={snap} disabled={disabled} run={run} />
      <QuickSchedulerForm snap={snap} disabled={disabled} run={run} />
      <HostForm snap={snap} disabled={disabled} run={run} />
      <VmForm snap={snap} disabled={disabled} run={run} />
      <WorkloadForm snap={snap} disabled={disabled} run={run} />
    </Panel>
  );
}

type Runner = (fn: () => Promise<{ state: Snapshot }>) => Promise<boolean>;
interface FormProps {
  snap: Snapshot;
  disabled: boolean;
  run: Runner;
}

function Title({ n, children, extra }: { n: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="form-title">
      <span className="n">{n}</span>
      {children}
      {extra && <span style={{ marginLeft: 'auto' }}>{extra}</span>}
    </div>
  );
}

function PresetLoader({ snap, disabled, run }: FormProps) {
  const presets: { id: 'default-lab' | 'contention-lab' | 'single-host-contention'; label: string }[] = [
    { id: 'default-lab', label: 'Dual-Host Lab (5 VMs)' },
    { id: 'single-host-contention', label: 'Single-Host Contention' },
  ];
  return (
    <div className="form">
      <Title n="★" extra={<span className="tag violet">lab scenarios</span>}>
        Quick Presets
      </Title>
      <div className="row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            className="btn"
            disabled={disabled}
            onClick={() => run(() => api.loadPreset(p.id, snap.config.seed))}
            title={`Reset and provision ${p.label}`}
          >
            <Sparkles size={12} /> {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function SimulationControls({ snap, disabled, run }: FormProps) {
  const [seed, setSeed] = useState(String(snap.config.seed));
  const intervalMs = useEngine((s) => s.autoStepIntervalMs);
  const runState = snap.run.state ?? snap.run.mode;
  const isRunning = runState === 'running';

  return (
    <div className="form">
      <Title n="00" extra={<span className="tag cyan">{runState}</span>}>
        Simulation Clock
      </Title>
      <div className="transport">
        <button className="btn primary" disabled={disabled} onClick={() => run(() => api.step(1))} title="Advance exactly one logical tick">
          <StepForward size={14} /> +1
        </button>
        <button className="btn" disabled={disabled} onClick={() => run(() => api.step(10))} title="Advance ten logical ticks">
          <FastForward size={14} /> +10
        </button>
        {!isRunning ? (
          <button
            className="btn primary"
            disabled={disabled}
            onClick={() => run(() => api.simulationControl(runState === 'paused' ? 'resume' : 'start'))}
            title="Start or resume continuous tick stepping"
          >
            <Play size={14} /> {runState === 'paused' ? 'Resume' : 'Run'}
          </button>
        ) : (
          <button className="btn" disabled={disabled} onClick={() => run(() => api.simulationControl('pause'))} title="Pause simulation">
            <Pause size={14} /> Pause
          </button>
        )}
        <button
          className="btn danger"
          disabled={disabled || seed === ''}
          onClick={() => run(() => api.reset(Number(seed)))}
          title="Clear all entities and restart the clock with this seed"
        >
          <RotateCcw size={14} /> Reset
        </button>
      </div>
      <div className="row" style={{ ['--cols' as string]: '1fr 1fr', gridTemplateColumns: '1fr 1fr' } as CSSProperties}>
        <label className="fld">
          RNG Seed
          <input className="inp" value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ''))} aria-label="Seed" placeholder="seed" />
        </label>
        <label className="fld">
          Run Speed
          <select className="inp" value={intervalMs} onChange={(e) => engineStore.setAutoStepIntervalMs(Number(e.target.value))}>
            <option value={300}>Slow (300 ms/tick)</option>
            <option value={180}>Normal (180 ms/tick)</option>
            <option value={90}>Fast (90 ms/tick)</option>
            <option value={45}>Turbo (45 ms/tick)</option>
          </select>
        </label>
      </div>
    </div>
  );
}

function QuickSchedulerForm({ snap, disabled, run }: FormProps) {
  const sc = snap.config.schedulerConfig ?? {
    algorithm: snap.config.scheduler as SchedulerAlgorithm,
    quantumTicks: 4,
    preemptive: true,
    higherNumberHigherPriority: false,
    contextSwitchOverheadTicks: 0,
  };
  return (
    <div className="form">
      <Title n="01" extra={<span className="mono faint">q={sc.quantumTicks}t · ovh={sc.contextSwitchOverheadTicks}t</span>}>
        CPU Scheduler
      </Title>
      <div className="row">
        <label className="fld">
          Algorithm
          <select
            className="inp"
            value={snap.config.scheduler}
            disabled={disabled}
            onChange={(e) => run(() => api.configureScheduler({ algorithm: e.target.value as SchedulerAlgorithm }))}
          >
            {ALGORITHMS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        <label className="fld">
          Quantum (ticks)
          <input
            className="inp"
            type="number"
            min={1}
            max={1000}
            value={sc.quantumTicks}
            disabled={disabled}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (v >= 1) run(() => api.configureScheduler({ quantumTicks: v }));
            }}
          />
        </label>
      </div>
    </div>
  );
}

function HostForm({ snap, disabled, run }: FormProps) {
  const next = snap.hosts.length;
  const [name, setName] = useState('');
  const [cores, setCores] = useState(String(snap.config.coresPerHost));
  const [ram, setRam] = useState('16384');
  const full = next >= snap.config.maxHosts;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      await run(() =>
        api.createHost({
          name: name || `host-${String.fromCharCode(97 + next)}`,
          cores: Number(cores) || 4,
          ramMiB: Number(ram),
        }),
      )
    )
      setName('');
  };
  return (
    <form className="form" onSubmit={submit}>
      <Title n="02" extra={<span className="mono faint">{snap.hosts.length}/{snap.config.maxHosts}</span>}>
        Host
      </Title>
      <div className="row" style={{ gridTemplateColumns: '1fr 68px 92px' }}>
        <label className="fld">
          Name
          <input className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder={`host-${String.fromCharCode(97 + next)}`} />
        </label>
        <label className="fld">
          Cores
          <select className="inp" value={cores} onChange={(e) => setCores(e.target.value)}>
            {[1, 2, 3, 4].map((c) => (
              <option key={c} value={c}>
                {c}c
              </option>
            ))}
          </select>
        </label>
        <label className="fld">
          RAM (MiB)
          <input className="inp" value={ram} onChange={(e) => setRam(e.target.value.replace(/\D/g, ''))} />
        </label>
      </div>
      <button className="btn" type="submit" disabled={disabled || full}>
        {full ? 'Host limit reached' : `Provision host · ${cores} cores`}
      </button>
    </form>
  );
}

function VmForm({ snap, disabled, run }: FormProps) {
  const [name, setName] = useState('');
  const [hostId, setHostId] = useState<number | ''>('');
  const [vcpus, setVcpus] = useState(2);
  const [ram, setRam] = useState('2048');
  const effectiveHost = hostId !== '' && snap.hosts.some((h) => h.id === hostId) ? hostId : snap.hosts[0]?.id;
  const placeholder = `vm-${String(snap.vms.length + 1).padStart(2, '0')}`;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (effectiveHost == null) return;
    if (await run(() => api.createVm({ name: name || placeholder, hostId: effectiveHost, vcpus, ramMiB: Number(ram) }))) setName('');
  };
  const range = Array.from({ length: snap.config.maxVcpusPerVm - snap.config.minVcpusPerVm + 1 }, (_, i) => i + snap.config.minVcpusPerVm);
  return (
    <form className="form" onSubmit={submit}>
      <Title n="03" extra={<span className="mono faint">{snap.vms.length}/{snap.config.maxVms}</span>}>
        Virtual machine
      </Title>
      <div className="row">
        <label className="fld">
          Name
          <input className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} />
        </label>
        <label className="fld">
          Host
          <select className="inp" value={effectiveHost ?? ''} onChange={(e) => setHostId(Number(e.target.value))} disabled={snap.hosts.length === 0}>
            {snap.hosts.length === 0 && <option value="">no hosts</option>}
            {snap.hosts.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <label className="fld">
          vCPUs
          <div className="seg" role="radiogroup" aria-label="vCPU count">
            {range.map((n) => (
              <button type="button" key={n} className={vcpus === n ? 'on' : ''} onClick={() => setVcpus(n)} role="radio" aria-checked={vcpus === n}>
                {n}
              </button>
            ))}
          </div>
        </label>
        <label className="fld">
          RAM (MiB)
          <input className="inp" value={ram} onChange={(e) => setRam(e.target.value.replace(/\D/g, ''))} />
        </label>
      </div>
      <button className="btn" type="submit" disabled={disabled || effectiveHost == null}>
        Create VM · {vcpus} vCPU
      </button>
    </form>
  );
}

function WorkloadForm({ snap, disabled, run }: FormProps) {
  const [vmId, setVmId] = useState<number | ''>('');
  const [name, setName] = useState('');
  const [burst, setBurst] = useState('');
  const [arrival, setArrival] = useState('');
  const effectiveVm = vmId !== '' && snap.vms.some((v) => v.id === vmId) ? vmId : snap.vms[0]?.id;
  const placeholder = `job-${snap.workloads.length + 1}`;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (effectiveVm == null) return;
    const ok = await run(() =>
      api.createWorkload({
        vmId: effectiveVm,
        name: name || placeholder,
        burstTicks: burst === '' ? undefined : Number(burst),
        arrivalTick: arrival === '' ? undefined : Number(arrival),
      }),
    );
    if (ok) setName('');
  };
  return (
    <form className="form" onSubmit={submit}>
      <Title n="04">CPU workload</Title>
      <div className="row">
        <label className="fld">
          VM
          <select className="inp" value={effectiveVm ?? ''} onChange={(e) => setVmId(Number(e.target.value))} disabled={snap.vms.length === 0}>
            {snap.vms.length === 0 && <option value="">no VMs</option>}
            {snap.vms.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <label className="fld">
          Name
          <input className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} />
        </label>
      </div>
      <div className="row">
        <label className="fld">
          Burst (ticks)
          <input
            className="inp"
            value={burst}
            onChange={(e) => setBurst(e.target.value.replace(/\D/g, ''))}
            placeholder={`rng ${snap.config.rngBurstMinTicks}–${snap.config.rngBurstMaxTicks}`}
          />
        </label>
        <label className="fld">
          Arrival tick
          <input className="inp" value={arrival} onChange={(e) => setArrival(e.target.value.replace(/\D/g, ''))} placeholder={`now (t${snap.clock.tick})`} />
        </label>
      </div>
      <button className="btn" type="submit" disabled={disabled || effectiveVm == null}>
        Submit workload
      </button>
    </form>
  );
}
