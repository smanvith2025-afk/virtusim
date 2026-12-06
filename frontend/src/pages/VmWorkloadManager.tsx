import { useState, type FormEvent } from 'react';
import { Boxes, Camera, Copy, Plus, RotateCcw, Sparkles } from 'lucide-react';
import type { VirtualMachine } from '../api/types';
import { api } from '../api/rest';
import { engineStore, useEngine } from '../state/engineStore';
import { WorkloadTable } from '../components/command/Tables';
import { ParamHint } from '../components/ui/LabScaffold';
import { Panel, StateBadge } from '../components/ui/Panel';
import { fmtMiB, topology } from '../lib/format';
import { vcpuColor, vmColor, vmPaletteColor } from '../theme/stateColors';

export function VmWorkloadManager() {
  const snap = useEngine((s) => s.snapshot);
  const busy = useEngine((s) => s.busy);
  const lastError = useEngine((s) => s.lastError);
  const run = engineStore.exec;

  // Create VM form state
  const [vmName, setVmName] = useState('');
  const [vmHostId, setVmHostId] = useState<number | ''>('');
  const [vmVcpus, setVmVcpus] = useState(2);
  const [vmRam, setVmRam] = useState('2048');
  const [vmPriority, setVmPriority] = useState('5');
  const [vmWeight, setVmWeight] = useState('100');

  // Create Manual Workload form state
  const [wlVmId, setWlVmId] = useState<number | ''>('');
  const [wlVcpuId, setWlVcpuId] = useState<string>('');
  const [wlName, setWlName] = useState('');
  const [wlBurst, setWlBurst] = useState('');
  const [wlArrival, setWlArrival] = useState('');
  const [wlPriority, setWlPriority] = useState('5');
  const [wlWeight, setWlWeight] = useState('100');

  // Seeded Batch Generator state
  const [batchCount, setBatchCount] = useState('6');
  const [batchVmId, setBatchVmId] = useState<string>('');
  const [batchMinBurst, setBatchMinBurst] = useState('3');
  const [batchMaxBurst, setBatchMaxBurst] = useState('12');
  const [batchSpread, setBatchSpread] = useState('6');
  const [batchMinPrio, setBatchMinPrio] = useState('1');
  const [batchMaxPrio, setBatchMaxPrio] = useState('10');

  // Validation banner + per-VM custom RAM resize map
  const [formValidation, setFormValidation] = useState<string | null>(null);
  const [customRamByVm, setCustomRamByVm] = useState<Record<number, string>>({});

  if (!snap) {
    return <div className="hint mono">Waiting for engine snapshot…</div>;
  }

  const t = topology(snap);
  const effectiveHost = vmHostId !== '' && snap.hosts.some((h) => h.id === vmHostId) ? vmHostId : snap.hosts[0]?.id;
  const effectiveVm = wlVmId !== '' && snap.vms.some((v) => v.id === wlVmId) ? wlVmId : snap.vms[0]?.id;
  const selectedVmObj = effectiveVm != null ? t.vmById.get(effectiveVm) : undefined;
  const selectedHostObj = effectiveHost != null ? t.hostById.get(effectiveHost) : undefined;
  const defaultQuota = snap.security?.defaultQuota;
  const secPolicy = snap.security?.policy;

  const submitVm = async (e: FormEvent) => {
    e.preventDefault();
    if (effectiveHost == null || !selectedHostObj) return;
    const effName = (vmName || `vm-${String(snap.vms.length + 1).padStart(2, '0')}`).trim();
    const reqRam = Number(vmRam);
    const reqPrio = Number(vmPriority || '0');
    const reqWt = Number(vmWeight || '100');
    const freeRam = selectedHostObj.ramMiB - selectedHostObj.allocatedRamMiB;

    if (!/^[A-Za-z0-9 _.-]{1,32}$/.test(effName)) {
      setFormValidation('VM Name must be 1–32 chars of [A-Za-z0-9 _.-].');
      return;
    }
    if (!Number.isInteger(reqRam) || reqRam < 256) {
      setFormValidation('VM RAM must be at least 256 MiB.');
      return;
    }
    if (reqRam > freeRam) {
      setFormValidation(
        `Host '${selectedHostObj.name}' only has ${fmtMiB(freeRam)} free RAM (requested ${fmtMiB(reqRam)}).`,
      );
      return;
    }
    if (secPolicy?.enforceVcpuQuotas && defaultQuota && vmVcpus > defaultQuota.maxVcpus) {
      setFormValidation(
        `Requested ${vmVcpus} vCPUs exceeds active VCPU_QUOTA (${defaultQuota.maxVcpus}). Adjust quota in Security Center.`,
      );
      return;
    }
    if (secPolicy?.enforceMemoryQuotas && defaultQuota && reqRam > defaultQuota.maxRamMiB) {
      setFormValidation(
        `Requested ${fmtMiB(reqRam)} exceeds active RAM_QUOTA (${fmtMiB(defaultQuota.maxRamMiB)}).`,
      );
      return;
    }
    if (reqPrio < 0 || reqPrio > 99 || reqWt < 1 || reqWt > 10000) {
      setFormValidation('VM priority must be [0..99] and weight [1..10000].');
      return;
    }

    setFormValidation(null);
    const ok = await run(() =>
      api.createVm({
        name: effName,
        hostId: effectiveHost,
        vcpus: vmVcpus,
        ramMiB: reqRam,
        priority: reqPrio,
        weight: reqWt,
      }),
    );
    if (ok) setVmName('');
  };

  const submitWorkload = async (e: FormEvent) => {
    e.preventDefault();
    if (effectiveVm == null) return;
    const effName = (wlName || `job-${snap.workloads.length + 1}`).trim();
    const burstVal = wlBurst === '' ? undefined : Number(wlBurst);
    const arrVal = wlArrival === '' ? undefined : Number(wlArrival);
    const prioVal = Number(wlPriority || '0');
    const wtVal = Number(wlWeight || '100');

    if (!/^[A-Za-z0-9 _.-]{1,32}$/.test(effName)) {
      setFormValidation('Workload name must be 1–32 chars of [A-Za-z0-9 _.-].');
      return;
    }
    if (burstVal !== undefined && (burstVal < 1 || burstVal > 100000)) {
      setFormValidation('Workload burst ticks must be between 1 and 100,000.');
      return;
    }
    if (arrVal !== undefined && arrVal < snap.clock.tick) {
      setFormValidation(`Arrival tick (${arrVal}) cannot be earlier than current clock (t${snap.clock.tick}).`);
      return;
    }
    if (prioVal < 0 || prioVal > 99 || wtVal < 1 || wtVal > 10000) {
      setFormValidation('Workload priority must be [0..99] and weight [1..10000].');
      return;
    }

    setFormValidation(null);
    const ok = await run(() =>
      api.createWorkload({
        vmId: effectiveVm,
        targetVcpuId: wlVcpuId === '' ? undefined : Number(wlVcpuId),
        name: effName,
        burstTicks: burstVal,
        arrivalTick: arrVal,
        priority: prioVal,
        weight: wtVal,
      }),
    );
    if (ok) setWlName('');
  };

  const submitBatch = async (e: FormEvent) => {
    e.preventDefault();
    await run(() =>
      api.generateWorkloads({
        count: Number(batchCount) || 6,
        vmId: batchVmId === '' ? undefined : Number(batchVmId),
        minBurstTicks: Number(batchMinBurst) || 3,
        maxBurstTicks: Number(batchMaxBurst) || 12,
        arrivalSpreadTicks: Number(batchSpread) || 0,
        minPriority: Number(batchMinPrio) || 1,
        maxPriority: Number(batchMaxPrio) || 10,
      }),
    );
  };

  return (
    <div className="stack">
      <div className="lab-banner">
        <div>
          <div className="lab-banner-title">
            <Boxes size={16} style={{ color: 'var(--cyan)' }} />
            <h1>Virtual Machine &amp; Workload Laboratory</h1>
            <span className="tag cyan">
              {snap.vms.length}/{snap.config.maxVms} VMs
            </span>
            <span className="tag violet">{snap.vms.reduce((a, v) => a + v.vcpus.length, 0)} vCPUs</span>
          </div>
          <div className="lab-banner-sub">
            Provision virtual machines, manage lifecycle states, configure vCPU priority/weight/core-affinity pins, and synthesize deterministic CPU workloads.
          </div>
        </div>
        <div className="lab-banner-controls">
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => run(() => api.loadPreset('default-lab', snap.config.seed))}
          >
            <Sparkles size={13} /> Load 5-VM Topology Preset
          </button>
        </div>
      </div>

      {(lastError || formValidation) && (
        <div className="err">
          <strong>{formValidation ? 'VALIDATION' : lastError!.code}:</strong>
          <span>{formValidation ?? lastError!.message}</span>
          <button
            type="button"
            onClick={() => {
              setFormValidation(null);
              engineStore.clearError();
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Visual Virtual Machine Node Cards */}
      <Panel
        title="Virtual Machine Topology Nodes (Host → VM → vCPU → Physical Core)"
        tag={<span className="tag cyan">visual nodes</span>}
        meta={<span>Click core affinity pins or lifecycle actions directly on any VM node</span>}
      >
        {snap.vms.length === 0 ? (
          <div className="empty-row">
            No Virtual Machines provisioned. Create one below or click <strong>Load 5-VM Topology Preset</strong> above.
          </div>
        ) : (
          <div className="vm-cards-grid">
            {snap.vms.map((vm) => {
              const host = t.hostById.get(vm.hostId);
              const hostCores = host?.cores ?? [];
              const vmWls = snap.workloads.filter((w) => w.vmId === vm.id);
              const activeWls = vmWls.filter((w) => w.state === 'running' || w.state === 'ready').length;
              const doneWls = vmWls.filter((w) => w.state === 'completed').length;
              const accent = vmPaletteColor(vm.id);

              return (
                <div key={vm.id} className="vm-card" style={{ borderTop: `2px solid ${accent}` }}>
                  <div className="vm-card-head">
                    <span className="vm-card-title" style={{ color: accent }}>
                      {vm.name}
                    </span>
                    <span className="tag">{host?.name ?? `host-${vm.hostId}`}</span>
                    <StateBadge label={vm.state} color={vmColor(vm.state)} />
                    <span className="mono dim" style={{ marginLeft: 'auto', fontSize: 11 }}>
                      {fmtMiB(vm.ramMiB)}
                    </span>
                  </div>

                  <div className="mono faint" style={{ fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
                    <span>
                      Prio {vm.priority ?? 0} · Weight {vm.weight ?? 100}
                    </span>
                    <span>
                      Queue: {activeWls} active · {doneWls}/{vmWls.length} done
                    </span>
                  </div>

                  <div className="vcpu-chip-list">
                    {vm.vcpus.map((v) => {
                      const core = v.coreId != null ? t.coreById.get(v.coreId) : undefined;
                      const wl = v.workloadId != null ? t.workloadById.get(v.workloadId) : undefined;
                      const aff = v.affinityCores ?? [];
                      return (
                        <div key={v.id} className={`vcpu-chip ${v.state}`}>
                          <div className="mono" style={{ fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: vcpuColor(v.state), fontWeight: 600 }}>
                              vCPU {v.index} <span className="faint">#{v.id}</span>
                            </span>
                            <span style={{ color: core ? 'var(--cyan)' : 'var(--text-faint)' }}>
                              {core ? `→ core${core.index}` : v.state}
                            </span>
                          </div>
                          <div className="mono dim" style={{ fontSize: 10.5 }}>
                            {wl ? `${wl.name} (${wl.remainingTicks}/${wl.burstTicks}t)` : 'no active burst'}
                          </div>
                          <div className="mono faint" style={{ fontSize: 10, display: 'flex', justifyContent: 'space-between' }}>
                            <span>
                              run {v.runTicks}t · wait {v.waitTicks ?? 0}t
                            </span>
                            <span>vrt {(v.virtualRuntime ?? 0).toFixed(0)}</span>
                          </div>
                          <div style={{ display: 'flex', gap: 3, marginTop: 2 }}>
                            {hostCores.map((hc) => {
                              const pinned = aff.includes(hc.id);
                              return (
                                <button
                                  key={hc.id}
                                  type="button"
                                  className={`btn-xs ${pinned ? 'primary' : ''}`}
                                  style={{ height: 18, padding: '0 5px', fontSize: 9.5 }}
                                  disabled={busy}
                                  onClick={() => {
                                    const next = pinned ? aff.filter((x) => x !== hc.id) : [...aff, hc.id];
                                    run(() => api.configureVcpu(v.id, { affinityCores: next }));
                                  }}
                                  title="Toggle physical core affinity pin"
                                >
                                  c{hc.index}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', gap: 5, marginTop: 'auto', paddingTop: 4, flexWrap: 'wrap' }}>
                    {vm.state !== 'running' ? (
                      <button
                        className="btn-xs primary"
                        disabled={busy}
                        onClick={() =>
                          run(() =>
                            api.vmLifecycle(
                              vm.id,
                              vm.state === 'paused' || vm.state === 'suspended' ? 'resume' : 'start',
                            ),
                          )
                        }
                      >
                        {vm.state === 'paused' || vm.state === 'suspended' ? 'Resume' : 'Start'}
                      </button>
                    ) : (
                      <>
                        <button className="btn-xs" disabled={busy} onClick={() => run(() => api.vmLifecycle(vm.id, 'pause'))}>
                          Pause
                        </button>
                        <button className="btn-xs" disabled={busy} onClick={() => run(() => api.vmLifecycle(vm.id, 'suspend'))}>
                          Suspend
                        </button>
                      </>
                    )}
                    {vm.state !== 'stopped' && (
                      <button className="btn-xs" disabled={busy} onClick={() => run(() => api.vmLifecycle(vm.id, 'stop'))}>
                        Stop
                      </button>
                    )}
                    <button
                      className="btn-xs"
                      disabled={busy || vm.vcpus.length >= 4}
                      onClick={() => run(() => api.addVcpu(vm.id))}
                      title="Dynamically hot-plug a vCPU (up to 4)"
                    >
                      <Plus size={11} /> vCPU
                    </button>
                    <button
                      className="btn-xs"
                      disabled={busy}
                      onClick={() => run(() => api.snapshotVm(vm.id, `${vm.name}-snap-t${snap.clock.tick}`))}
                      title="Capture VM state & RAM snapshot"
                    >
                      <Camera size={11} /> Snap
                    </button>
                    <button
                      className="btn-xs"
                      disabled={busy}
                      onClick={() => run(() => api.cloneVm(vm.id, `${vm.name}-clone-${snap.vms.length + 1}`))}
                      title="Clone VM configuration & reserve host RAM"
                    >
                      <Copy size={11} /> Clone
                    </button>
                    <button
                      className="btn-xs"
                      disabled={busy}
                      onClick={() => run(() => api.resizeVm(vm.id, vm.ramMiB + 512))}
                      title="Increase allocated RAM (+512 MiB; checked against host free RAM & Security Quota)"
                    >
                      +512M
                    </button>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <input
                        type="number"
                        min={256}
                        step={256}
                        aria-label={`Custom RAM MiB for ${vm.name}`}
                        className="inp mono"
                        value={customRamByVm[vm.id] ?? String(vm.ramMiB)}
                        onChange={(e) => setCustomRamByVm((m) => ({ ...m, [vm.id]: e.target.value }))}
                        style={{ width: 64, height: 22, padding: '1px 5px', fontSize: 10.5 }}
                      />
                      <button
                        type="button"
                        className="btn-xs"
                        disabled={busy}
                        onClick={() => {
                          const target = Number(customRamByVm[vm.id] ?? vm.ramMiB);
                          if (!Number.isInteger(target) || target < 256) {
                            setFormValidation('Custom VM RAM must be an integer >= 256 MiB.');
                            return;
                          }
                          setFormValidation(null);
                          run(() => api.resizeVm(vm.id, target));
                        }}
                        title="Resize VM RAM to exact MiB value"
                      >
                        Set RAM
                      </button>
                    </span>
                    <button
                      className="btn-xs danger"
                      style={{ marginLeft: 'auto' }}
                      disabled={busy || vm.state === 'running'}
                      onClick={() => run(() => api.deleteVm(vm.id))}
                      title={vm.state === 'running' ? 'Pause or stop VM before deleting' : 'Delete VM and reclaim host RAM'}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* Provisioning & Workload Synthesis Deck */}
      <div className="row" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', alignItems: 'stretch' }}>
        <Panel title="Create Virtual Machine" tag={<span className="tag cyan">Hypervisor</span>}>
          <form className="form" onSubmit={submitVm}>
            <div className="row">
              <label className="fld">
                VM Name
                <input
                  className="inp"
                  value={vmName}
                  onChange={(e) => setVmName(e.target.value)}
                  placeholder={`vm-${String(snap.vms.length + 1).padStart(2, '0')}`}
                />
              </label>
              <label className="fld">
                Host
                <select
                  className="inp"
                  value={effectiveHost ?? ''}
                  onChange={(e) => setVmHostId(Number(e.target.value))}
                  disabled={snap.hosts.length === 0}
                >
                  {snap.hosts.length === 0 && <option value="">no hosts</option>}
                  {snap.hosts.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({fmtMiB(h.ramMiB - h.allocatedRamMiB)} free)
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="row">
              <label className="fld">
                vCPUs (1–4)
                <div className="seg">
                  {[1, 2, 3, 4].map((n) => (
                    <button key={n} type="button" className={vmVcpus === n ? 'on' : ''} onClick={() => setVmVcpus(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </label>
              <label className="fld">
                <ParamHint label="Simulated RAM" unit="MiB" hint="Must fit within host free RAM and VM Security RAM_QUOTA" />
                <input className="inp" value={vmRam} onChange={(e) => setVmRam(e.target.value.replace(/\D/g, ''))} />
              </label>
            </div>
            <div className="row">
              <label className="fld">
                <ParamHint label="Default Priority" unit="0–99" hint="Assigned to vCPUs created on this VM" />
                <input className="inp" value={vmPriority} onChange={(e) => setVmPriority(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label className="fld">
                <ParamHint label="Fair Weight" unit="1–10000" hint="WeightedFair vCPU CPU-share weight" />
                <input className="inp" value={vmWeight} onChange={(e) => setVmWeight(e.target.value.replace(/\D/g, ''))} />
              </label>
            </div>
            {selectedHostObj && (
              <div className="mono faint" style={{ fontSize: 10.5 }}>
                Host Free RAM: {fmtMiB(selectedHostObj.ramMiB - selectedHostObj.allocatedRamMiB)}
                {defaultQuota ? ` · Quota Cap: ${defaultQuota.maxVcpus} vCPUs / ${fmtMiB(defaultQuota.maxRamMiB)}` : ''}
              </div>
            )}
            <button className="btn primary" type="submit" disabled={busy || effectiveHost == null}>
              Provision VM ({vmVcpus} vCPUs · prio {vmPriority} · wt {vmWeight})
            </button>
          </form>
        </Panel>

        <Panel title="Submit Custom CPU Workload" tag={<span className="tag">manual burst</span>}>
          <form className="form" onSubmit={submitWorkload}>
            <div className="row">
              <label className="fld">
                Target VM
                <select
                  className="inp"
                  value={effectiveVm ?? ''}
                  onChange={(e) => {
                    setWlVmId(Number(e.target.value));
                    setWlVcpuId('');
                  }}
                  disabled={snap.vms.length === 0}
                >
                  {snap.vms.length === 0 && <option value="">no VMs</option>}
                  {snap.vms.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="fld">
                Pin to vCPU (optional)
                <select className="inp" value={wlVcpuId} onChange={(e) => setWlVcpuId(e.target.value)} disabled={!selectedVmObj}>
                  <option value="">Any idle vCPU</option>
                  {selectedVmObj?.vcpus.map((v) => (
                    <option key={v.id} value={v.id}>
                      vcpu{v.index} (#{v.id})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
              <label className="fld">
                Name
                <input className="inp" value={wlName} onChange={(e) => setWlName(e.target.value)} placeholder={`job-${snap.workloads.length + 1}`} />
              </label>
              <label className="fld">
                Burst (ticks)
                <input className="inp" value={wlBurst} onChange={(e) => setWlBurst(e.target.value.replace(/\D/g, ''))} placeholder="seeded RNG" />
              </label>
              <label className="fld">
                Arrival Tick
                <input className="inp" value={wlArrival} onChange={(e) => setWlArrival(e.target.value.replace(/\D/g, ''))} placeholder={`t${snap.clock.tick}`} />
              </label>
            </div>
            <div className="row">
              <label className="fld">
                Priority (1–20)
                <input className="inp" value={wlPriority} onChange={(e) => setWlPriority(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label className="fld">
                Weight (1–10000)
                <input className="inp" value={wlWeight} onChange={(e) => setWlWeight(e.target.value.replace(/\D/g, ''))} />
              </label>
            </div>
            <button className="btn primary" type="submit" disabled={busy || effectiveVm == null}>
              Submit CPU Workload
            </button>
          </form>
        </Panel>

        <Panel title="Seeded Batch Workload Generator" tag={<span className="tag violet">seed {snap.config.seed}</span>}>
          <form className="form" onSubmit={submitBatch}>
            <div className="row">
              <label className="fld">
                Job Count
                <input className="inp" value={batchCount} onChange={(e) => setBatchCount(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label className="fld">
                Target VM
                <select className="inp" value={batchVmId} onChange={(e) => setBatchVmId(e.target.value)} disabled={snap.vms.length === 0}>
                  <option value="">Round-Robin across all VMs</option>
                  {snap.vms.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} only
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="row" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
              <label className="fld">
                Min Burst
                <input className="inp" value={batchMinBurst} onChange={(e) => setBatchMinBurst(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label className="fld">
                Max Burst
                <input className="inp" value={batchMaxBurst} onChange={(e) => setBatchMaxBurst(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label className="fld">
                Arrival Spread
                <input className="inp" value={batchSpread} onChange={(e) => setBatchSpread(e.target.value.replace(/\D/g, ''))} />
              </label>
            </div>
            <div className="row">
              <label className="fld">
                Min Priority
                <input className="inp" value={batchMinPrio} onChange={(e) => setBatchMinPrio(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label className="fld">
                Max Priority
                <input className="inp" value={batchMaxPrio} onChange={(e) => setBatchMaxPrio(e.target.value.replace(/\D/g, ''))} />
              </label>
            </div>
            <button className="btn" type="submit" disabled={busy || snap.vms.length === 0}>
              <Sparkles size={13} /> Generate {batchCount} Deterministic Workloads
            </button>
          </form>
        </Panel>
      </div>

      {snap.vmSnapshots && snap.vmSnapshots.length > 0 && (
        <Panel
          title="Captured VM Snapshots & Restore Points"
          tag={<span className="tag violet">{snap.vmSnapshots.length} snapshots</span>}
          flush
        >
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>VM</th>
                  <th>Snapshot Label</th>
                  <th>Captured State</th>
                  <th className="num">RAM / vCPUs</th>
                  <th className="num">Tick</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {snap.vmSnapshots.map((s) => {
                  const targetVm = t.vmById.get(s.vmId);
                  return (
                    <tr key={s.id}>
                      <td className="mono faint">#{s.id}</td>
                      <td className="mono">{targetVm?.name ?? `vm-${s.vmId}`}</td>
                      <td className="mono">{s.label}</td>
                      <td>
                        <StateBadge label={s.capturedState} color={vmColor(s.capturedState)} />
                      </td>
                      <td className="num mono">
                        {fmtMiB(s.ramMiB)} · {s.vcpuCount} vCPU
                      </td>
                      <td className="num mono">t{s.tick}</td>
                      <td className="num">
                        <button
                          type="button"
                          className="btn-xs primary"
                          disabled={busy || !targetVm}
                          onClick={() => run(() => api.restoreVmSnapshot(s.vmId, s.id))}
                        >
                          <RotateCcw size={11} /> Restore
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel
        title="Fine-Grained Virtual Machine & vCPU Parameter Matrix"
        flush
        meta={<span>{snap.vms.length} VMs · {snap.vms.reduce((a, v) => a + v.vcpus.length, 0)} vCPUs</span>}
      >
        {snap.vms.length === 0 ? (
          <div className="empty-row">No virtual machines created yet.</div>
        ) : (
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>VM / vCPU</th>
                  <th>Host / Core</th>
                  <th>State</th>
                  <th className="num">Priority</th>
                  <th className="num">Weight</th>
                  <th>CPU Affinity</th>
                  <th className="num">Run / Wait</th>
                  <th className="num">vRuntime</th>
                  <th className="num">Sw / Preempt / Mig</th>
                  <th className="num">Lifecycle &amp; Actions</th>
                </tr>
              </thead>
              <tbody>
                {snap.vms.map((vm) => {
                  const host = t.hostById.get(vm.hostId);
                  return (
                    <VmRows key={vm.id} vm={vm} hostName={host?.name ?? `h${vm.hostId}`} hostCores={host?.cores.map((c) => c.id) ?? []} busy={busy} />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <WorkloadTable snap={snap} />
    </div>
  );
}

function VmRows({
  vm,
  hostName,
  hostCores,
  busy,
}: {
  vm: VirtualMachine;
  hostName: string;
  hostCores: number[];
  busy: boolean;
}) {
  const run = engineStore.exec;
  return (
    <>
      <tr style={{ background: 'var(--panel-2)' }}>
        <td className="mono">
          <strong>{vm.name}</strong> <span className="faint">(id {vm.id} · {fmtMiB(vm.ramMiB)})</span>
        </td>
        <td className="mono dim">{hostName}</td>
        <td>
          <StateBadge label={vm.state} color={vmColor(vm.state)} />
        </td>
        <td className="num mono dim">{vm.priority ?? 0}</td>
        <td className="num mono dim">{vm.weight ?? 100}</td>
        <td className="mono faint">{vm.vcpus.length} vCPUs</td>
        <td className="num mono faint">—</td>
        <td className="num mono faint">—</td>
        <td className="num mono faint">—</td>
        <td className="num">
          <span style={{ display: 'inline-flex', gap: 5 }}>
            {vm.state !== 'running' && (
              <button
                className="btn-xs primary"
                disabled={busy || vm.state === 'migrating'}
                onClick={() =>
                  run(() =>
                    api.vmLifecycle(
                      vm.id,
                      vm.state === 'paused' || vm.state === 'suspended' ? 'resume' : 'start',
                    ),
                  )
                }
              >
                {vm.state === 'paused' || vm.state === 'suspended' ? 'Resume' : 'Start'}
              </button>
            )}
            {vm.state === 'running' && (
              <button className="btn-xs" disabled={busy} onClick={() => run(() => api.vmLifecycle(vm.id, 'pause'))}>
                Pause
              </button>
            )}
            {(vm.state === 'running' || vm.state === 'paused') && (
              <button className="btn-xs" disabled={busy} onClick={() => run(() => api.vmLifecycle(vm.id, 'suspend'))}>
                Suspend
              </button>
            )}
            {vm.state !== 'stopped' && (
              <button className="btn-xs" disabled={busy} onClick={() => run(() => api.vmLifecycle(vm.id, 'stop'))}>
                Stop
              </button>
            )}
            <button
              className="btn-xs"
              disabled={busy || vm.vcpus.length >= 4}
              onClick={() => run(() => api.addVcpu(vm.id))}
              title="Dynamically add a vCPU to this VM (up to 4)"
            >
              <Plus size={11} /> vCPU
            </button>
            <button
              className="btn-xs danger"
              disabled={busy || vm.state === 'running'}
              onClick={() => run(() => api.deleteVm(vm.id))}
              title={vm.state === 'running' ? 'Pause or stop VM before deleting' : 'Delete VM'}
            >
              Delete
            </button>
          </span>
        </td>
      </tr>
      {vm.vcpus.map((v) => {
        const aff = v.affinityCores ?? [];
        return (
          <tr key={v.id}>
            <td className="mono" style={{ paddingLeft: 24 }}>
              ↳ vcpu{v.index} <span className="faint">#{v.id}</span>
            </td>
            <td className="mono">{v.coreId != null ? `core #${v.coreId}` : '—'}</td>
            <td>
              <StateBadge label={v.state} color={vcpuColor(v.state)} />
            </td>
            <td className="num">
              <input
                key={`prio-${v.id}-${v.priority ?? 0}`}
                className="inp"
                style={{ width: 54, height: 22, textAlign: 'right' }}
                type="number"
                min={0}
                max={20}
                defaultValue={v.priority ?? 0}
                onBlur={(e) => {
                  const val = Number(e.target.value);
                  if (val !== (v.priority ?? 0) && val >= 0 && val <= 20) {
                    run(() => api.configureVcpu(v.id, { priority: val }));
                  }
                }}
              />
            </td>
            <td className="num">
              <input
                key={`wt-${v.id}-${v.weight ?? 100}`}
                className="inp"
                style={{ width: 68, height: 22, textAlign: 'right' }}
                type="number"
                min={1}
                max={10000}
                defaultValue={v.weight ?? 100}
                onBlur={(e) => {
                  const val = Number(e.target.value);
                  if (val !== (v.weight ?? 100) && val >= 1 && val <= 10000) {
                    run(() => api.configureVcpu(v.id, { weight: val }));
                  }
                }}
              />
            </td>
            <td>
              <span style={{ display: 'inline-flex', gap: 4 }}>
                {hostCores.map((cid) => {
                  const pinned = aff.includes(cid);
                  return (
                    <button
                      key={cid}
                      type="button"
                      className={`btn-xs ${pinned ? 'primary' : ''}`}
                      disabled={busy}
                      onClick={() => {
                        const next = pinned ? aff.filter((x) => x !== cid) : [...aff, cid];
                        run(() => api.configureVcpu(v.id, { affinityCores: next }));
                      }}
                      title="Toggle core affinity pin (empty = unrestricted)"
                    >
                      c#{cid}
                    </button>
                  );
                })}
              </span>
            </td>
            <td className="num mono">
              {v.runTicks}t / {v.waitTicks ?? 0}t
            </td>
            <td className="num mono">{(v.virtualRuntime ?? 0).toFixed(1)}</td>
            <td className="num mono">
              {v.contextSwitches ?? 0} / {v.preemptions ?? 0} / {v.migrations ?? 0}
            </td>
            <td className="num mono faint">{v.workloadId != null ? `job #${v.workloadId}` : 'idle'}</td>
          </tr>
        );
      })}
    </>
  );
}
