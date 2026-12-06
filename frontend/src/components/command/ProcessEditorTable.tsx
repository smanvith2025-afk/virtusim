import { useState } from 'react';
import { Check, Edit3, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { Snapshot, Workload } from '../../api/types';
import { api } from '../../api/rest';
import { engineStore } from '../../state/engineStore';
import { topology } from '../../lib/format';
import { workloadColor } from '../../theme/stateColors';
import { Panel, StateBadge } from '../ui/Panel';
import { ParamHint } from '../ui/LabScaffold';

const NAME_RE = /^[A-Za-z0-9 _.-]{1,32}$/;

export function ProcessEditorTable({
  snap,
  busy = false,
}: {
  snap: Snapshot;
  busy?: boolean;
}) {
  const t = topology(snap);
  const nowTick = snap.clock.tick;
  const sc = snap.config.schedulerConfig;
  const highIsBetter = sc?.higherNumberHigherPriority ?? false;
  const runningVms = snap.vms.filter((v) => v.state !== 'stopped' && v.state !== 'suspended');

  // Add Process state
  const [name, setName] = useState('proc-user-1');
  const [vmId, setVmId] = useState<number>(snap.vms[0]?.id ?? 1);
  const [targetVcpuId, setTargetVcpuId] = useState<string>('');
  const [arrival, setArrival] = useState<number>(nowTick);
  const [burst, setBurst] = useState<number>(6);
  const [priority, setPriority] = useState<number>(4);
  const [weight, setWeight] = useState<number>(100);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  // Inline Edit state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editVmId, setEditVmId] = useState<number>(1);
  const [editVcpuId, setEditVcpuId] = useState<string>('');
  const [editArrival, setEditArrival] = useState<number>(0);
  const [editBurst, setEditBurst] = useState<number>(4);
  const [editPriority, setEditPriority] = useState<number>(1);
  const [editWeight, setEditWeight] = useState<number>(100);

  const effectiveVmId =
    runningVms.some((v) => v.id === vmId) ? vmId : (runningVms[0]?.id ?? snap.vms[0]?.id ?? 0);
  const selectedVm = t.vmById.get(effectiveVmId);

  const validateFields = (
    pName: string,
    pVmId: number,
    pArr: number,
    pBurst: number,
    pPrio: number,
    pWt: number,
  ): string | null => {
    if (!NAME_RE.test(pName.trim())) {
      return 'Process name must be 1–32 characters using letters, digits, spaces, _ . or -';
    }
    if (!pVmId || !t.vmById.has(pVmId)) {
      return 'Select an active Target VM before submitting processes.';
    }
    if (!Number.isInteger(pArr) || pArr < nowTick) {
      return `Arrival tick must be >= current simulation clock (${nowTick}t).`;
    }
    if (!Number.isInteger(pBurst) || pBurst < 1 || pBurst > 100000) {
      return 'Burst time must be an integer between 1 and 100,000 ticks.';
    }
    if (!Number.isInteger(pPrio) || pPrio < 0 || pPrio > 99) {
      return 'Priority must be an integer between 0 and 99.';
    }
    if (!Number.isInteger(pWt) || pWt < 1 || pWt > 10000) {
      return 'Fair Weight must be an integer between 1 and 10,000.';
    }
    return null;
  };

  const handleAddProcess = async () => {
    const err = validateFields(name, effectiveVmId, arrival, burst, priority, weight);
    if (err) {
      setValidationMsg(err);
      return;
    }
    setValidationMsg(null);
    const ok = await engineStore.exec(() =>
      api.createWorkload({
        vmId: effectiveVmId,
        targetVcpuId: targetVcpuId ? Number(targetVcpuId) : undefined,
        name: name.trim(),
        burstTicks: burst,
        arrivalTick: arrival,
        priority,
        weight,
      }),
    );
    if (ok) {
      setName(`proc-user-${snap.workloads.length + 2}`);
      if (arrival < snap.clock.tick) setArrival(snap.clock.tick);
    }
  };

  const beginEdit = (w: Workload) => {
    setValidationMsg(null);
    setEditingId(w.id);
    setEditName(w.name);
    setEditVmId(w.vmId);
    setEditVcpuId(w.targetVcpuId != null ? String(w.targetVcpuId) : '');
    setEditArrival(Math.max(nowTick, w.arrivalTick));
    setEditBurst(w.burstTicks);
    setEditPriority(w.priority);
    setEditWeight(w.weight ?? 100);
  };

  const saveEdit = async (w: Workload) => {
    const err = validateFields(editName, editVmId, editArrival, editBurst, editPriority, editWeight);
    if (err) {
      setValidationMsg(err);
      return;
    }
    setValidationMsg(null);
    const ok = await engineStore.exec(() =>
      api.updateWorkload(w.id, {
        vmId: editVmId,
        targetVcpuId: editVcpuId === '' ? null : Number(editVcpuId),
        clearTargetVcpu: editVcpuId === '',
        name: editName.trim(),
        arrivalTick: editArrival,
        burstTicks: editBurst,
        priority: editPriority,
        weight: editWeight,
      }),
    );
    if (ok) setEditingId(null);
  };

  const loadStarterDemo = async (kind: 'convoy' | 'aging' | 'srtf') => {
    if (runningVms.length === 0) {
      setValidationMsg('Start or provision at least one running VM before loading starter processes.');
      return;
    }
    setValidationMsg(null);
    const ok = await engineStore.exec(async () => {
      const vmA = runningVms[0]!.id;
      const vmB = runningVms[Math.min(1, runningVms.length - 1)]!.id;
      const specs =
        kind === 'convoy'
          ? [
              { vmId: vmA, name: 'cpu-hog', burstTicks: 16, arrivalTick: nowTick, priority: 5, weight: 100 },
              { vmId: vmA, name: 'rpc-fast-1', burstTicks: 2, arrivalTick: nowTick + 1, priority: 3, weight: 150 },
              { vmId: vmB, name: 'rpc-fast-2', burstTicks: 2, arrivalTick: nowTick + 1, priority: 2, weight: 150 },
              { vmId: vmB, name: 'rpc-fast-3', burstTicks: 3, arrivalTick: nowTick + 2, priority: 1, weight: 200 },
            ]
          : kind === 'aging'
            ? [
                {
                  vmId: vmA,
                  name: 'starve-batch',
                  burstTicks: 12,
                  arrivalTick: nowTick,
                  priority: highIsBetter ? 1 : 20,
                  weight: 50,
                },
                {
                  vmId: vmA,
                  name: 'vip-burst-1',
                  burstTicks: 5,
                  arrivalTick: nowTick,
                  priority: highIsBetter ? 18 : 1,
                  weight: 200,
                },
                {
                  vmId: vmB,
                  name: 'vip-burst-2',
                  burstTicks: 5,
                  arrivalTick: nowTick + 2,
                  priority: highIsBetter ? 18 : 1,
                  weight: 200,
                },
              ]
            : [
                { vmId: vmA, name: 'long-base', burstTicks: 14, arrivalTick: nowTick, priority: 4, weight: 100 },
                { vmId: vmA, name: 'short-preempt-1', burstTicks: 3, arrivalTick: nowTick + 2, priority: 4, weight: 100 },
                { vmId: vmA, name: 'short-preempt-2', burstTicks: 2, arrivalTick: nowTick + 4, priority: 4, weight: 100 },
              ];
      let lastRes;
      for (const spec of specs) {
        lastRes = await api.createWorkload(spec);
      }
      return lastRes!;
    });
    if (!ok) return;
  };

  const hasClearable = snap.workloads.some((w) => w.state !== 'running' && w.vcpuId == null);

  return (
    <Panel
      title="Interactive Process & Workload Queue Editor"
      tag={
        <span className="tag cyan">
          {snap.workloads.length} processes · {highIsBetter ? '99 = Highest Prio' : '0 = Highest Prio'}
        </span>
      }
      meta={
        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-xs"
            disabled={busy || runningVms.length === 0}
            onClick={() => loadStarterDemo('convoy')}
            title="Append a long CPU burst followed by 3 short RPC jobs to observe Convoy Effect vs SJF/RR"
          >
            <Sparkles size={11} /> +Convoy Demo
          </button>
          <button
            type="button"
            className="btn-xs"
            disabled={busy || runningVms.length === 0}
            onClick={() => loadStarterDemo('aging')}
            title="Append low- vs high-priority processes to observe starvation vs Priority Aging rescue"
          >
            <Sparkles size={11} /> +Aging Demo
          </button>
          <button
            type="button"
            className="btn-xs"
            disabled={busy || runningVms.length === 0}
            onClick={() => loadStarterDemo('srtf')}
            title="Append staggered shorter bursts to trigger SRTF remaining-time preemption"
          >
            <Sparkles size={11} /> +SRTF Preemption
          </button>
          <button
            type="button"
            className="btn-xs danger"
            disabled={busy || !hasClearable || snap.workloads.some((w) => w.state === 'running' || w.vcpuId != null)}
            onClick={() => {
              setValidationMsg(null);
              engineStore.exec(() => api.clearWorkloads());
            }}
            title="Remove all workloads when none are actively executing on a vCPU"
          >
            <Trash2 size={11} /> Clear Queue
          </button>
        </span>
      }
      flush
    >
      <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(120px, 1.3fr) minmax(110px, 1fr) minmax(90px, 0.9fr) 82px 82px 82px 88px auto',
            gap: 8,
            alignItems: 'end',
          }}
        >
          <label className="fld">
            <ParamHint label="Process Name" hint="Unique label for the simulated task (1–32 chars)" />
            <input
              className="inp mono"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="proc-1"
            />
          </label>
          <label className="fld">
            <ParamHint label="Target VM" hint="Guest VM whose ready queue receives this process" />
            <select
              className="inp"
              value={effectiveVmId || ''}
              onChange={(e) => {
                setVmId(Number(e.target.value));
                setTargetVcpuId('');
              }}
              disabled={snap.vms.length === 0}
            >
              {snap.vms.length === 0 && <option value="">No VMs</option>}
              {snap.vms.map((v) => (
                <option key={v.id} value={v.id}>
                  #{v.id} {v.name} ({v.state})
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <ParamHint label="vCPU Pin" hint="Optional target vCPU binding on the selected VM" />
            <select className="inp" value={targetVcpuId} onChange={(e) => setTargetVcpuId(e.target.value)} disabled={!selectedVm}>
              <option value="">Any vCPU</option>
              {selectedVm?.vcpus.map((vc) => (
                <option key={vc.id} value={vc.id}>
                  vcpu{vc.index} (#{vc.id})
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <ParamHint label="Arrival" unit="t" hint={`Simulation tick when job becomes Ready (min ${nowTick})`} />
            <input
              type="number"
              className="inp mono"
              min={nowTick}
              value={arrival}
              onChange={(e) => setArrival(Number(e.target.value))}
            />
          </label>
          <label className="fld">
            <ParamHint label="Burst" unit="t" hint="Total CPU execution ticks required [1..100000]" />
            <input
              type="number"
              className="inp mono"
              min={1}
              max={100000}
              value={burst}
              onChange={(e) => setBurst(Number(e.target.value))}
            />
          </label>
          <label className="fld">
            <ParamHint
              label="Priority"
              hint={
                highIsBetter
                  ? '0–99 where 99 = Highest Priority (matches Priority Direction toggle)'
                  : '0–99 where 0 = Highest Priority (matches Priority Direction toggle)'
              }
            />
            <input
              type="number"
              className="inp mono"
              min={0}
              max={99}
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value))}
            />
          </label>
          <label className="fld">
            <ParamHint label="Weight" hint="Proportional share weight for Weighted Fair Queuing [1..10000]" />
            <input
              type="number"
              className="inp mono"
              min={1}
              max={10000}
              value={weight}
              onChange={(e) => setWeight(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="btn primary"
            disabled={busy || snap.vms.length === 0}
            onClick={handleAddProcess}
          >
            <Plus size={13} /> Add Process
          </button>
        </div>

        {validationMsg && (
          <div className="err" style={{ margin: 0, padding: '6px 10px' }}>
            <strong>VALIDATION:</strong>
            <span>{validationMsg}</span>
            <button type="button" onClick={() => setValidationMsg(null)}>
              Dismiss
            </button>
          </div>
        )}
      </div>

      {snap.workloads.length === 0 ? (
        <div className="empty-row">
          No processes in queue. Add custom processes above or click one of the starter demos (`+Convoy Demo`, `+Aging Demo`, `+SRTF Preemption`).
        </div>
      ) : (
        <div className="table-scroll">
          <table className="grid">
            <thead>
              <tr>
                <th>ID</th>
                <th>Process</th>
                <th>VM / Target vCPU</th>
                <th className="num">Arrival</th>
                <th className="num">Burst (Rem)</th>
                <th className="num">Priority (Eff)</th>
                <th className="num">Weight</th>
                <th>State</th>
                <th className="num">Wait</th>
                <th className="num">Resp</th>
                <th className="num">Turnaround</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {snap.workloads.map((w) => {
                const isEditing = editingId === w.id;
                const canEdit = (w.state === 'pending' || w.state === 'ready') && w.vcpuId == null;
                const canDelete = w.state !== 'running' && w.vcpuId == null;
                const editVmObj = t.vmById.get(editVmId);
                const effPrio = w.effectivePriority ?? w.priority;
                const vmObj = t.vmById.get(w.vmId);
                const targetVc = w.targetVcpuId != null ? t.vcpuById.get(w.targetVcpuId) : undefined;

                if (isEditing) {
                  return (
                    <tr key={w.id} style={{ background: 'var(--brand-soft)' }}>
                      <td className="mono faint">#{w.id}</td>
                      <td>
                        <input
                          className="inp mono"
                          aria-label={`Edit name ${w.id}`}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          style={{ width: 120, padding: '3px 6px' }}
                        />
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <select
                            className="inp"
                            value={editVmId}
                            onChange={(e) => {
                              setEditVmId(Number(e.target.value));
                              setEditVcpuId('');
                            }}
                            style={{ padding: '3px 6px' }}
                          >
                            {snap.vms.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name}
                              </option>
                            ))}
                          </select>
                          <select
                            className="inp"
                            value={editVcpuId}
                            onChange={(e) => setEditVcpuId(e.target.value)}
                            style={{ padding: '3px 6px' }}
                          >
                            <option value="">Any</option>
                            {editVmObj?.vcpus.map((vc) => (
                              <option key={vc.id} value={vc.id}>
                                v{vc.index}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="inp mono"
                          min={nowTick}
                          value={editArrival}
                          onChange={(e) => setEditArrival(Number(e.target.value))}
                          style={{ width: 64, padding: '3px 6px' }}
                        />
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="inp mono"
                          min={1}
                          value={editBurst}
                          onChange={(e) => setEditBurst(Number(e.target.value))}
                          style={{ width: 64, padding: '3px 6px' }}
                        />
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="inp mono"
                          min={0}
                          max={99}
                          value={editPriority}
                          onChange={(e) => setEditPriority(Number(e.target.value))}
                          style={{ width: 58, padding: '3px 6px' }}
                        />
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="inp mono"
                          min={1}
                          max={10000}
                          value={editWeight}
                          onChange={(e) => setEditWeight(Number(e.target.value))}
                          style={{ width: 68, padding: '3px 6px' }}
                        />
                      </td>
                      <td>
                        <StateBadge label={w.state} color={workloadColor(w.state)} />
                      </td>
                      <td className="num mono faint" colSpan={3}>
                        editing pending/ready task
                      </td>
                      <td className="num">
                        <span style={{ display: 'inline-flex', gap: 4 }}>
                          <button type="button" className="btn-xs primary" disabled={busy} onClick={() => saveEdit(w)}>
                            <Check size={11} /> Save
                          </button>
                          <button type="button" className="btn-xs" onClick={() => setEditingId(null)}>
                            <X size={11} /> Cancel
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={w.id}>
                    <td className="mono faint">#{w.id}</td>
                    <td className="mono">{w.name}</td>
                    <td className="mono dim">
                      {vmObj?.name ?? `vm-${w.vmId}`}
                      {targetVc ? `/v${targetVc.index}` : ''}
                    </td>
                    <td className="num mono">t{w.arrivalTick}</td>
                    <td className="num mono">
                      {w.burstTicks}t <span className="faint">({w.remainingTicks}t rem)</span>
                    </td>
                    <td className="num mono">
                      p{w.priority}
                      {effPrio !== w.priority && <span style={{ color: 'var(--cyan)' }}> → {effPrio}</span>}
                    </td>
                    <td className="num mono">{w.weight ?? 100}</td>
                    <td>
                      <StateBadge label={w.state} color={workloadColor(w.state)} />
                    </td>
                    <td className="num mono">{w.waitingTicks != null ? `${w.waitingTicks}t` : '—'}</td>
                    <td className="num mono">{w.responseTicks != null ? `${w.responseTicks}t` : '—'}</td>
                    <td className="num mono">{w.turnaroundTicks != null ? `${w.turnaroundTicks}t` : '—'}</td>
                    <td className="num">
                      <span style={{ display: 'inline-flex', gap: 4 }}>
                        {canEdit && (
                          <button
                            type="button"
                            className="btn-xs"
                            disabled={busy}
                            onClick={() => beginEdit(w)}
                            title="Edit arrival, burst, priority, weight, or VM placement"
                          >
                            <Edit3 size={11} /> Edit
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-xs danger"
                          disabled={busy || !canDelete}
                          onClick={() => engineStore.exec(() => api.deleteWorkload(w.id))}
                          title={canDelete ? 'Remove process from engine' : 'Cannot remove a currently running/bound process'}
                        >
                          <Trash2 size={11} />
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
