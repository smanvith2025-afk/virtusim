import { useMemo } from 'react';
import type { Host, SimEvent, Snapshot } from '../../api/types';
import { engineStore, useEngine } from '../../state/engineStore';
import { fmtMiB, fmtPct, topology, vcpuLabel } from '../../lib/format';
import { STATE_COLOR, coreColor } from '../../theme/stateColors';
import { Panel } from '../ui/Panel';

/** 2D die floorplan. Every visual property is read from the engine snapshot;
 *  the brief flash on a core is keyed to the seq of the engine event that caused it. */
export function Floorplan({ snap }: { snap: Snapshot }) {
  const selected = useEngine((s) => s.selectedCoreId);
  const events = useEngine((s) => s.events);
  const lastMappingEvent = useMemo(() => {
    const m = new Map<number, SimEvent>();
    for (const e of events)
      if (
        e.coreId != null &&
        (e.type === 'VCPU_DISPATCHED' ||
          e.type === 'VCPU_RELEASED' ||
          e.type === 'VCPU_PREEMPTED' ||
          e.type === 'CONTEXT_SWITCH_STARTED' ||
          e.type === 'CONTEXT_SWITCH_COMPLETED') &&
        e.tick + 1 >= snap.clock.tick
      )
        m.set(e.coreId, e);
    return m;
  }, [events, snap.clock.tick]);

  const slots: (Host | null)[] = Array.from({ length: snap.config.maxHosts }, (_, i) => snap.hosts[i] ?? null);

  return (
    <Panel
      title="Physical topology"
      tag={<span className="tag">2D floorplan</span>}
      meta={
        <>
          <span className="tag cyan">{snap.config.scheduler}</span>
          <span>
            {snap.hosts.length}/{snap.config.maxHosts} hosts · {snap.hosts.reduce((a, h) => a + h.cores.length, 0)} cores
          </span>
        </>
      }
    >
      <div className="floor">
        {slots.map((h, i) =>
          h ? (
            <Die key={h.id} host={h} snap={snap} selected={selected} flashes={lastMappingEvent} />
          ) : (
            <div key={`empty-${i}`} className="die empty">
              <span className="mono">host slot {i + 1} · not provisioned</span>
            </div>
          ),
        )}
      </div>
      <div className="legend" style={{ marginTop: 10 }}>
        {(['idle', 'executing', 'switching', 'overloaded', 'disabled'] as const).map((s) => (
          <span key={s}>
            <i className="sw" style={{ background: coreColor(s) }} />
            {s}
          </span>
        ))}
      </div>
    </Panel>
  );
}

function Die({ host, snap, selected, flashes }: { host: Host; snap: Snapshot; selected: number | null; flashes: Map<number, SimEvent> }) {
  const t = topology(snap);
  const vmCount = snap.vms.filter((v) => v.hostId === host.id).length;
  return (
    <div className="die">
      <div className="die-head">
        <h3>{host.name}</h3>
        <span className="tag">host {host.id}</span>
        <span className="tag cyan">{fmtPct(host.utilization ?? 0)} util</span>
        <span className="meta">
          {vmCount} VM · {host.cores.length}c · {fmtMiB(host.allocatedRamMiB)} / {fmtMiB(host.ramMiB)}
        </span>
      </div>
      <div className="cores">
        {host.cores.map((c) => {
          const vcpu = c.vcpuId != null ? t.vcpuById.get(c.vcpuId) : undefined;
          const swTo = c.switchingToVcpuId != null ? t.vcpuById.get(c.switchingToVcpuId) : undefined;
          const wl = vcpu?.workloadId != null ? t.workloadById.get(vcpu.workloadId) : swTo?.workloadId != null ? t.workloadById.get(swTo.workloadId) : undefined;
          const flash = flashes.get(c.id);
          const color = coreColor(c.state);
          return (
            <button
              key={c.id}
              className={`core ${selected === c.id ? 'selected' : ''}`}
              data-state={c.state}
              onClick={() => engineStore.selectCore(selected === c.id ? null : c.id)}
              aria-pressed={selected === c.id}
              title={`${host.name}/core${c.index} · ${c.state} · util ${fmtPct(c.utilization)} · ${c.contextSwitches ?? 0} ctx switches (simulated)`}
            >
              <i className="stripe" style={{ background: color }} />
              {flash && (
                <i
                  key={flash.seq}
                  className="flash"
                  style={{
                    ['--flash' as string]:
                      flash.type === 'VCPU_DISPATCHED' || flash.type === 'CONTEXT_SWITCH_COMPLETED'
                        ? STATE_COLOR.executing
                        : STATE_COLOR.switching,
                  }}
                />
              )}
              <span className="cid">
                <span>
                  CORE {c.index} <span className="faint">#{c.id}</span>
                </span>
                <span style={{ color }}>{c.state.toUpperCase()}</span>
              </span>
              <span className="occupant" style={{ color: vcpu || swTo ? 'var(--text)' : 'var(--text-faint)' }}>
                {c.state === 'switching'
                  ? `⇄ ${vcpuLabel(t, c.switchingToVcpuId)} (${c.switchRemainingTicks ?? 0}t)`
                  : vcpu
                  ? vcpuLabel(t, vcpu.id)
                  : 'unassigned'}
              </span>
              <span className="mono faint" style={{ fontSize: 11 }}>
                {wl ? `${wl.name} · ${wl.remainingTicks}/${wl.burstTicks}t` : `ctx sw: ${c.contextSwitches ?? 0}`}
              </span>
              <span className="mono dim" style={{ fontSize: 10.5, display: 'flex', justifyContent: 'space-between' }}>
                <span>busy {c.busyTicks}t · sw {c.switchingTicks ?? 0}t</span>
                <span>{fmtPct(c.utilization)}</span>
              </span>
              <span className="bar">
                <i style={{ width: `${c.utilization * 100}%`, background: color }} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
