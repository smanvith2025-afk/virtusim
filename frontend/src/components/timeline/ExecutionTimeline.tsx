import { useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair } from 'lucide-react';
import type { CoreTimelineSegment, Snapshot } from '../../api/types';
import { topology, vcpuLabel } from '../../lib/format';
import { STATE_COLOR, vmPaletteColor } from '../../theme/stateColors';
import { Panel } from '../ui/Panel';

export function ExecutionTimeline({
  snap,
  showContextSwitchTable = true,
}: {
  snap: Snapshot;
  showContextSwitchTable?: boolean;
}) {
  const [mode, setMode] = useState<'cores' | 'workloads'>('cores');
  const [windowTicks, setWindowTicks] = useState<number>(60);
  const [panEndTick, setPanEndTick] = useState<number | null>(null); // null = follow live clock
  const [filterVmId, setFilterVmId] = useState<number | 'all'>('all');
  const [selectedSeg, setSelectedSeg] = useState<CoreTimelineSegment | null>(null);

  const t = topology(snap);
  const cores = snap.hosts.flatMap((h) => h.cores);
  const totalTick = Math.max(snap.clock.tick, 1);

  const effectiveEnd = panEndTick == null ? totalTick : Math.min(totalTick, Math.max(1, panEndTick));
  const minTick = windowTicks === 0 ? 0 : Math.max(0, effectiveEnd - windowTicks);
  const maxTick = windowTicks === 0 ? totalTick : Math.max(minTick + 1, effectiveEnd);
  const span = Math.max(1, maxTick - minTick);

  const byCore = new Map<number, CoreTimelineSegment[]>();
  const byWorkload = new Map<number, CoreTimelineSegment[]>();
  for (const seg of snap.timeline ?? []) {
    if (seg.endTick <= minTick || seg.startTick >= maxTick) continue;
    const cList = byCore.get(seg.coreId) ?? [];
    cList.push(seg);
    byCore.set(seg.coreId, cList);
    if (seg.workloadId != null) {
      const wList = byWorkload.get(seg.workloadId) ?? [];
      wList.push(seg);
      byWorkload.set(seg.workloadId, wList);
    }
  }

  const ticksMarks = Array.from({ length: 7 }, (_, i) => Math.round(minTick + (span * i) / 6));
  const switches = snap.contextSwitches ?? [];
  const m = snap.metrics;

  const panBy = (delta: number) => {
    if (windowTicks === 0) return;
    const nextEnd = Math.max(windowTicks, Math.min(totalTick, effectiveEnd + delta));
    setPanEndTick(nextEnd >= totalTick ? null : nextEnd);
  };

  return (
    <div className="stack">
      <Panel
        title="Interactive CPU Execution & Lifecycle Timeline"
        tag={<span className="tag cyan">{snap.config.scheduler}</span>}
        meta={
          <span>
            Window: t{minTick} → t{maxTick} ({span} ticks · {((span * snap.clock.timestepUs) / 1000).toFixed(1)} ms sim)
          </span>
        }
      >
        <div className="gantt">
          <div className="gantt-toolbar">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <div className="seg" style={{ height: 26 }}>
                <button
                  type="button"
                  className={mode === 'cores' ? 'on' : ''}
                  onClick={() => setMode('cores')}
                  style={{ padding: '0 10px' }}
                >
                  Per-Core Logic Trace
                </button>
                <button
                  type="button"
                  className={mode === 'workloads' ? 'on' : ''}
                  onClick={() => setMode('workloads')}
                  style={{ padding: '0 10px' }}
                >
                  Workload Lifecycles
                </button>
              </div>

              <select
                className="inp"
                style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                value={filterVmId}
                onChange={(e) => setFilterVmId(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                aria-label="Filter by VM"
              >
                <option value="all">Highlight: All VMs</option>
                {snap.vms.map((v) => (
                  <option key={v.id} value={v.id}>
                    Isolate {v.name}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-xs"
                disabled={windowTicks === 0 || minTick <= 0}
                onClick={() => panBy(-Math.max(5, Math.floor(windowTicks / 3)))}
                title="Pan timeline earlier"
              >
                <ChevronLeft size={12} /> Pan
              </button>
              <button
                type="button"
                className="btn-xs"
                disabled={windowTicks === 0 || panEndTick == null}
                onClick={() => panBy(Math.max(5, Math.floor(windowTicks / 3)))}
                title="Pan timeline later"
              >
                Pan <ChevronRight size={12} />
              </button>
              {panEndTick != null && (
                <button type="button" className="btn-xs primary" onClick={() => setPanEndTick(null)}>
                  <Crosshair size={11} /> Live Edge
                </button>
              )}

              <div className="seg" style={{ height: 26 }}>
                {[
                  [25, '25t'],
                  [60, '60t'],
                  [120, '120t'],
                  [0, 'All'],
                ].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={windowTicks === val ? 'on' : ''}
                    onClick={() => {
                      setWindowTicks(Number(val));
                      if (val === 0) setPanEndTick(null);
                    }}
                    style={{ padding: '0 8px' }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {cores.length === 0 ? (
            <div className="empty-row">Provision a host or load a lab preset to inspect execution timelines.</div>
          ) : mode === 'cores' ? (
            <>
              <div className="gantt-ruler">
                <div className="gantt-label faint mono">CORE / TRACK</div>
                <div className="gantt-track ruler-track">
                  {ticksMarks.map((tk, idx) => (
                    <span key={idx} className="mono faint" style={{ fontSize: 10 }}>
                      t{tk}
                    </span>
                  ))}
                </div>
              </div>
              {cores.map((c) => {
                const host = t.hostById.get(c.hostId);
                const segs = byCore.get(c.id) ?? [];
                return (
                  <div key={c.id} className="gantt-row">
                    <div className="gantt-label mono">
                      <span>
                        {host?.name ?? `h${c.hostId}`}/c{c.index}
                      </span>
                      <span className="faint" style={{ fontSize: 10 }}>
                        {(c.utilization * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="gantt-track">
                      {segs.length === 0 ? (
                        <div className="gantt-empty faint mono">no ticks recorded in window</div>
                      ) : (
                        segs.map((s, idx) => {
                          const sStart = Math.max(minTick, s.startTick);
                          const sEnd = Math.min(maxTick, s.endTick);
                          const leftPct = ((sStart - minTick) / span) * 100;
                          const widthPct = Math.max(0.5, ((sEnd - sStart) / span) * 100);
                          const dimmed = filterVmId !== 'all' && s.vmId !== filterVmId && s.state === 'executing';
                          const bg =
                            s.state === 'executing'
                              ? vmPaletteColor(s.vmId)
                              : s.state === 'switching'
                              ? STATE_COLOR.switching
                              : 'rgba(100, 116, 139, 0.2)';
                          const vlabel = s.vcpuId != null ? vcpuLabel(t, s.vcpuId) : s.state;
                          const wl = s.workloadId != null ? t.workloadById.get(s.workloadId) : undefined;
                          const isSel =
                            selectedSeg?.coreId === s.coreId && selectedSeg?.startTick === s.startTick;

                          return (
                            <div
                              key={`${s.startTick}-${idx}`}
                              className={`gantt-seg state-${s.state} ${isSel ? 'selected' : ''}`}
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                background: bg,
                                opacity: dimmed ? 0.22 : 1,
                              }}
                              onClick={() => setSelectedSeg(s)}
                              title={`${host?.name}/c${c.index} · [t${s.startTick}..t${s.endTick}) (${s.endTick - s.startTick}t) · ${s.state.toUpperCase()}${
                                s.vcpuId != null ? ` · ${vlabel}` : ''
                              }${wl ? ` · ${wl.name}` : ''}`}
                            >
                              {widthPct > 4.5 && s.state !== 'idle' && (
                                <span className="gantt-seg-text mono">
                                  {s.state === 'switching' ? 'SW' : `v${t.vcpuById.get(s.vcpuId ?? -1)?.index ?? ''}`}
                                </span>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          ) : (
            /* Per-Workload Lifecycle Gantt View */
            <>
              <div className="gantt-ruler">
                <div className="gantt-label faint mono">WORKLOAD / VM</div>
                <div className="gantt-track ruler-track">
                  {ticksMarks.map((tk, idx) => (
                    <span key={idx} className="mono faint" style={{ fontSize: 10 }}>
                      t{tk}
                    </span>
                  ))}
                </div>
              </div>
              {snap.workloads
                .filter((w) => filterVmId === 'all' || w.vmId === filterVmId)
                .map((w) => {
                  const vm = t.vmById.get(w.vmId);
                  const wSegs = byWorkload.get(w.id) ?? [];
                  const waitEnd = w.completionTick ?? snap.clock.tick;
                  const waitStartClamped = Math.max(minTick, w.arrivalTick);
                  const waitEndClamped = Math.min(maxTick, waitEnd);
                  const showWaitSpan = waitEndClamped > waitStartClamped;
                  return (
                    <div key={w.id} className="gantt-row">
                      <div className="gantt-label mono">
                        <span style={{ color: vmPaletteColor(w.vmId) }}>{w.name}</span>
                        <span className="faint" style={{ fontSize: 10 }}>
                          {w.turnaroundTicks != null ? `${w.turnaroundTicks}t` : `${w.burstTicks - w.remainingTicks}/${w.burstTicks}t`}
                        </span>
                      </div>
                      <div className="gantt-track">
                        {/* Background Waiting / Active Lifespan Bar */}
                        {showWaitSpan && (
                          <div
                            style={{
                              position: 'absolute',
                              top: 6,
                              bottom: 6,
                              left: `${((waitStartClamped - minTick) / span) * 100}%`,
                              width: `${Math.max(0.4, ((waitEndClamped - waitStartClamped) / span) * 100)}%`,
                              background: 'rgba(245, 158, 11, 0.22)',
                              border: '1px dashed rgba(245, 158, 11, 0.5)',
                              borderRadius: 2,
                            }}
                            title={`${w.name} (${vm?.name}) · Arrived t${w.arrivalTick} · Waiting ${w.waitingTicks ?? 0}t · Turnaround ${
                              w.turnaroundTicks ?? 'in progress'
                            }`}
                          />
                        )}
                        {/* Actual CPU Core Execution Segments for this Workload */}
                        {wSegs.map((s, idx) => {
                          const sStart = Math.max(minTick, s.startTick);
                          const sEnd = Math.min(maxTick, s.endTick);
                          const leftPct = ((sStart - minTick) / span) * 100;
                          const widthPct = Math.max(0.6, ((sEnd - sStart) / span) * 100);
                          return (
                            <div
                              key={idx}
                              className="gantt-seg"
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                background: vmPaletteColor(w.vmId),
                              }}
                              onClick={() => setSelectedSeg(s)}
                              title={`${w.name} executing on core #${s.coreId} [t${s.startTick}..t${s.endTick})`}
                            >
                              {widthPct > 5 && <span className="gantt-seg-text mono">c{s.coreIndex}</span>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
            </>
          )}

          {selectedSeg && (
            <div className="gantt-inspector-bar mono">
              <div>
                <strong style={{ color: 'var(--cyan)' }}>INTERVAL INSPECTOR:</strong> [t{selectedSeg.startTick}..t{selectedSeg.endTick}) ·{' '}
                {selectedSeg.endTick - selectedSeg.startTick} ticks (
                {(((selectedSeg.endTick - selectedSeg.startTick) * snap.clock.timestepUs) / 1000).toFixed(2)} ms sim)
              </div>
              <div>
                Core #{selectedSeg.coreId} (c{selectedSeg.coreIndex}) · State:{' '}
                <strong style={{ color: STATE_COLOR[selectedSeg.state] }}>{selectedSeg.state.toUpperCase()}</strong>
                {selectedSeg.vcpuId != null && ` · ${vcpuLabel(t, selectedSeg.vcpuId)}`}
                {selectedSeg.workloadId != null && ` · Job: ${t.workloadById.get(selectedSeg.workloadId)?.name ?? `#${selectedSeg.workloadId}`}`}
              </div>
              <button type="button" className="btn-xs" onClick={() => setSelectedSeg(null)}>
                Clear
              </button>
            </div>
          )}

          <div className="legend" style={{ marginTop: 6 }}>
            <span>
              <i className="sw" style={{ background: 'rgba(100, 116, 139, 0.35)' }} /> idle core
            </span>
            <span>
              <i className="sw" style={{ background: STATE_COLOR.switching }} /> context-switch overhead
            </span>
            {mode === 'workloads' && (
              <span>
                <i className="sw" style={{ background: 'rgba(245, 158, 11, 0.55)' }} /> waiting in ready queue
              </span>
            )}
            {snap.vms.map((vm) => (
              <span key={vm.id}>
                <i className="sw" style={{ background: vmPaletteColor(vm.id) }} /> {vm.name} executing
              </span>
            ))}
          </div>
        </div>
      </Panel>

      {showContextSwitchTable && (
        <Panel
          title="Context Switch & Preemption Telemetry Log"
          flush
          meta={
            <span>
              {m?.totalContextSwitches ?? 0} switches · {m?.totalPreemptions ?? 0} preemptions · {m?.totalVcpuMigrations ?? 0} migrations
            </span>
          }
        >
          {switches.length === 0 ? (
            <div className="empty-row">No vCPU context switches recorded yet. Step the simulation with competing vCPUs to observe switches.</div>
          ) : (
            <div style={{ maxHeight: 240, overflow: 'auto' }}>
              <table className="grid">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Tick</th>
                    <th>Host / Core</th>
                    <th>From vCPU</th>
                    <th>To vCPU</th>
                    <th>Reason</th>
                    <th className="num">Overhead</th>
                  </tr>
                </thead>
                <tbody>
                  {switches
                    .slice(-60)
                    .reverse()
                    .map((cs) => {
                      const host = t.hostById.get(cs.hostId);
                      const core = t.coreById.get(cs.coreId);
                      return (
                        <tr key={cs.id}>
                          <td className="mono faint">{cs.id}</td>
                          <td className="mono">t{cs.tick}</td>
                          <td className="mono">
                            {host?.name ?? `h${cs.hostId}`}/c{core?.index ?? cs.coreId}
                          </td>
                          <td className="mono dim">{vcpuLabel(t, cs.prevVcpuId)}</td>
                          <td className="mono" style={{ color: 'var(--cyan)' }}>
                            {vcpuLabel(t, cs.nextVcpuId)}
                          </td>
                          <td>
                            <span className="tag violet">{cs.reason}</span>
                          </td>
                          <td className="num mono">{cs.overheadTicks}t</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
