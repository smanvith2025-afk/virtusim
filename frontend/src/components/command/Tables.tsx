import type { Snapshot } from '../../api/types';
import { api } from '../../api/rest';
import { engineStore } from '../../state/engineStore';
import { fmtMiB, topology } from '../../lib/format';
import { vcpuColor, vmColor, workloadColor } from '../../theme/stateColors';
import { Panel, StateBadge } from '../ui/Panel';

export function VmTable({ snap, compact = false }: { snap: Snapshot; compact?: boolean }) {
  const t = topology(snap);
  return (
    <Panel title="Virtual machines" flush meta={<span>{snap.vms.length} / {snap.config.maxVms}</span>}>
      {snap.vms.length === 0 ? (
        <div className="empty-row">No VMs. Create one in the control panel or load a preset scenario.</div>
      ) : (
        <table className="grid">
          <thead>
            <tr>
              <th>VM</th>
              <th>Host</th>
              <th>State</th>
              <th>vCPUs → pCPU (prio / wt / vruntime)</th>
              <th className="num">RAM</th>
              {!compact && <th className="num">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {snap.vms.map((vm) => (
              <tr key={vm.id}>
                <td className="mono">{vm.name}</td>
                <td className="mono dim">{t.hostById.get(vm.hostId)?.name}</td>
                <td>
                  <StateBadge label={vm.state} color={vmColor(vm.state)} />
                </td>
                <td>
                  <span style={{ display: 'inline-flex', gap: 10, flexWrap: 'wrap' }}>
                    {vm.vcpus.map((v) => {
                      const core = v.coreId != null ? t.coreById.get(v.coreId) : undefined;
                      return (
                        <span
                          key={v.id}
                          className="state"
                          style={{ color: vcpuColor(v.state) }}
                          title={`vcpu${v.index} (#${v.id}): ${v.state} · run ${v.runTicks}t · wait ${v.waitTicks ?? 0}t · prio ${v.priority ?? 0} · wt ${v.weight ?? 100} · vruntime ${(v.virtualRuntime ?? 0).toFixed(1)}`}
                        >
                          <i style={{ background: vcpuColor(v.state) }} />v{v.index}
                          <span className="faint">
                            →{core ? `c${core.index}` : '—'} (p{v.priority ?? 0}/w{v.weight ?? 100})
                          </span>
                        </span>
                      );
                    })}
                  </span>
                </td>
                <td className="num mono">{fmtMiB(vm.ramMiB)}</td>
                {!compact && (
                  <td className="num">
                    <span style={{ display: 'inline-flex', gap: 4 }}>
                      {vm.state === 'running' ? (
                        <button
                          className="btn-xs"
                          onClick={() => engineStore.exec(() => api.vmLifecycle(vm.id, 'pause'))}
                          title="Pause VM and release assigned cores"
                        >
                          Pause
                        </button>
                      ) : (
                        <button
                          className="btn-xs primary"
                          disabled={vm.state === 'migrating'}
                          onClick={() =>
                            engineStore.exec(() =>
                              api.vmLifecycle(
                                vm.id,
                                vm.state === 'paused' || vm.state === 'suspended' ? 'resume' : 'start',
                              ),
                            )
                          }
                          title="Start or resume VM"
                        >
                          {vm.state === 'paused' || vm.state === 'suspended' ? 'Resume' : 'Start'}
                        </button>
                      )}
                      {(vm.state === 'running' || vm.state === 'paused') && (
                        <button
                          className="btn-xs"
                          onClick={() => engineStore.exec(() => api.vmLifecycle(vm.id, 'suspend'))}
                          title="Suspend VM memory state"
                        >
                          Suspend
                        </button>
                      )}
                      {vm.state !== 'stopped' && (
                        <button className="btn-xs" onClick={() => engineStore.exec(() => api.vmLifecycle(vm.id, 'stop'))} title="Stop VM">
                          Stop
                        </button>
                      )}
                      <button
                        className="btn-xs danger"
                        disabled={vm.state === 'running'}
                        onClick={() => engineStore.exec(() => api.deleteVm(vm.id))}
                        title={vm.state === 'running' ? 'Stop or pause VM before deleting' : 'Delete VM'}
                      >
                        Del
                      </button>
                    </span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

export function WorkloadTable({ snap }: { snap: Snapshot }) {
  const t = topology(snap);
  return (
    <Panel
      title="Workloads"
      flush
      meta={
        <span>
          {snap.config.scheduler} · {snap.workloads.filter((w) => w.state === 'completed').length}/{snap.workloads.length} done
        </span>
      }
    >
      {snap.workloads.length === 0 ? (
        <div className="empty-row">No workloads. Submit a CPU workload or generate a batch.</div>
      ) : (
        <table className="grid">
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>VM / vCPU</th>
              <th>State</th>
              <th className="num">Prio / Wt</th>
              <th className="num">Arrival</th>
              <th className="num">Burst</th>
              <th>Progress</th>
              <th className="num">Wait</th>
              <th className="num">Resp</th>
              <th className="num">Turnaround</th>
              <th className="num">Remove</th>
            </tr>
          </thead>
          <tbody>
            {snap.workloads.map((w) => {
              const done = w.burstTicks - w.remainingTicks;
              const vcpu = w.vcpuId != null ? t.vcpuById.get(w.vcpuId) : undefined;
              const canDel = w.state !== 'running' && w.vcpuId == null;
              return (
                <tr key={w.id}>
                  <td className="mono faint">{w.id}</td>
                  <td className="mono">{w.name}</td>
                  <td className="mono dim">
                    {t.vmById.get(w.vmId)?.name}
                    {vcpu ? `/v${vcpu.index}` : ''}
                  </td>
                  <td>
                    <StateBadge label={w.state} color={workloadColor(w.state)} />
                  </td>
                  <td className="num mono faint">
                    p{w.priority} · w{w.weight ?? 100}
                  </td>
                  <td className="num mono">t{w.arrivalTick}</td>
                  <td className="num mono" title={w.burstFromRng ? 'Drawn from the seeded RNG' : 'User-specified'}>
                    {w.burstTicks}
                    {w.burstFromRng && <span className="faint"> rng</span>}
                  </td>
                  <td>
                    <span className="progress">
                      <i style={{ width: `${(done / w.burstTicks) * 100}%` }} />
                    </span>{' '}
                    <span className="mono faint">
                      {done}/{w.burstTicks}
                    </span>
                  </td>
                  <td className="num mono">{w.waitingTicks != null ? `${w.waitingTicks}t` : '—'}</td>
                  <td className="num mono">{w.responseTicks != null ? `${w.responseTicks}t` : '—'}</td>
                  <td className="num mono">{w.turnaroundTicks != null ? `${w.turnaroundTicks}t` : '—'}</td>
                  <td className="num">
                    <button
                      type="button"
                      className="btn-xs danger"
                      disabled={!canDel}
                      onClick={() => engineStore.exec(() => api.deleteWorkload(w.id))}
                      title={canDel ? 'Delete process from queue' : 'Cannot delete while running'}
                    >
                      Del
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
