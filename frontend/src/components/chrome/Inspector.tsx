import { Cpu, PanelRightClose, PanelRightOpen, Sparkles } from 'lucide-react';
import { engineStore, useEngine } from '../../state/engineStore';
import { fmtPct, topology, vcpuLabel } from '../../lib/format';
import { coreColor, eventColor } from '../../theme/stateColors';
import { StateBadge } from '../ui/Panel';

export function Inspector({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const snap = useEngine((s) => s.snapshot);
  const coreId = useEngine((s) => s.selectedCoreId);
  const events = useEngine((s) => s.events);

  if (!open) {
    return (
      <aside className="inspector collapsed">
        <div className="insp-head">
          <button className="icon-btn" onClick={onToggle} aria-label="Open inspector" title="Expand Telemetry Inspector">
            <PanelRightOpen size={14} />
          </button>
        </div>
      </aside>
    );
  }

  const t = snap ? topology(snap) : null;
  const core = t && coreId != null ? t.coreById.get(coreId) : undefined;
  const host = core && t ? t.hostById.get(core.hostId) : undefined;
  const activeVcpuId = core?.vcpuId ?? core?.switchingToVcpuId ?? null;
  const vcpu = activeVcpuId != null && t ? t.vcpuById.get(activeVcpuId) : undefined;
  const vm = vcpu && t ? t.vmById.get(vcpu.vmId) : undefined;
  const wl = vcpu?.workloadId != null && t ? t.workloadById.get(vcpu.workloadId) : undefined;
  const recent = core ? events.filter((e) => e.coreId === core.id).slice(-14).reverse() : [];
  const allCores = snap ? snap.hosts.flatMap((h) => h.cores) : [];

  return (
    <aside className="inspector" aria-label="Inspector">
      <div className="insp-head">
        <Cpu size={14} style={{ color: 'var(--cyan)' }} />
        <h2>Telemetry Inspector</h2>
        <button className="icon-btn" onClick={onToggle} aria-label="Collapse inspector" title="Collapse Inspector">
          <PanelRightClose size={14} />
        </button>
      </div>

      {!core || !t ? (
        <div>
          <div className="section-label">Select Physical Core to Inspect</div>
          <div className="hint" style={{ paddingBottom: 8 }}>
            Click any physical core in the 3D Data-Center, 2D Silicon Floorplan, or the matrix below to inspect its live vCPU mapping, context-switch overhead, and event trace.
          </div>
          {allCores.length === 0 ? (
            <div className="hint mono faint">
              <Sparkles size={13} style={{ verticalAlign: -2 }} /> Tip: Click <strong>Load Lab</strong> in the top bar to provision a 2-host, 8-core, 5-VM laboratory.
            </div>
          ) : (
            <div style={{ padding: '0 12px 12px', display: 'grid', gap: 6 }}>
              {allCores.map((c) => {
                const h = t?.hostById.get(c.hostId);
                const col = coreColor(c.state);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className="btn"
                    style={{ justifyContent: 'space-between', height: 32, padding: '0 10px' }}
                    onClick={() => engineStore.selectCore(c.id)}
                  >
                    <span className="mono">
                      <i
                        style={{
                          display: 'inline-block',
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          background: col,
                          marginRight: 7,
                        }}
                      />
                      {h?.name}/c{c.index} <span className="faint">#{c.id}</span>
                    </span>
                    <span className="mono dim" style={{ fontSize: 11 }}>
                      {c.vcpuId != null && t ? vcpuLabel(t, c.vcpuId) : c.state} · {fmtPct(c.utilization)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="section-label">Physical Core Telemetry</div>
          <div className="kv">
            <div>Host / Socket</div>
            <div>{host?.name}</div>
            <div>Core Index</div>
            <div>
              core{core.index} <span className="faint">(id #{core.id})</span>
            </div>
            <div>State</div>
            <div>
              <StateBadge label={core.state} color={coreColor(core.state)} />
            </div>
            <div>Assigned VM</div>
            <div>{vm?.name ?? '—'}</div>
            <div>Active vCPU</div>
            <div style={{ color: core.vcpuId != null ? 'var(--cyan)' : undefined }}>{vcpuLabel(t, core.vcpuId)}</div>
            {core.state === 'switching' && (
              <>
                <div>Switching</div>
                <div style={{ color: 'var(--violet)' }}>
                  {vcpuLabel(t, core.switchingFromVcpuId)} → {vcpuLabel(t, core.switchingToVcpuId)} ({core.switchRemainingTicks ?? 0}t rem)
                </div>
              </>
            )}
            <div>Workload</div>
            <div>{wl ? `${wl.name} (${wl.remainingTicks}/${wl.burstTicks}t)` : '—'}</div>
            {vcpu && (
              <>
                <div>vCPU Prio / Wt</div>
                <div>
                  prio {vcpu.priority ?? 0} · wt {vcpu.weight ?? 100}
                </div>
                <div>vRuntime</div>
                <div>{(vcpu.virtualRuntime ?? 0).toFixed(2)}</div>
                <div>Quantum Used</div>
                <div>
                  {vcpu.quantumUsedTicks ?? 0} / {snap?.config.schedulerConfig?.quantumTicks ?? 4}t
                </div>
              </>
            )}
            <div>Utilization</div>
            <div>
              <span style={{ color: 'var(--cyan)' }}>{fmtPct(core.utilization)}</span> <span className="faint">simulated</span>
            </div>
            <div>Busy / Sw / Idle</div>
            <div>
              {core.busyTicks}t / {core.switchingTicks ?? 0}t / {core.idleTicks ?? 0}t
            </div>
            <div>Ctx Switches</div>
            <div>{core.contextSwitches ?? 0}</div>
          </div>

          <div className="section-label">Core Event Trace (#{core.id})</div>
          <div className="feed" style={{ maxHeight: 240 }}>
            {recent.length === 0 && <div className="hint">No events recorded on this core in the current window.</div>}
            {recent.map((e) => (
              <div className="ev" key={e.seq} style={{ gridTemplateColumns: '38px 36px 1fr' }}>
                <span className="t">#{e.seq}</span>
                <span className="t">t{e.tick}</span>
                <span className="ty" style={{ color: eventColor(e.type) }}>
                  {e.type}
                </span>
                <span className="d" style={{ gridColumn: '1 / -1', paddingLeft: 4 }}>
                  {e.detail}
                </span>
              </div>
            ))}
          </div>
          <div className="hint" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="mono faint">Core #{core.id} selected</span>
            <button className="btn-xs" onClick={() => engineStore.selectCore(null)}>
              All Cores
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
