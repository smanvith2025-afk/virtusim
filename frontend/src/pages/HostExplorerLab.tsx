import { useState } from 'react';
import { Cpu, Sparkles } from 'lucide-react';
import { api } from '../api/rest';
import { engineStore, useEngine } from '../state/engineStore';
import { Floorplan } from '../components/command/Floorplan';
import { Nexus3DCanvas } from '../components/three/Nexus3DCanvas';
import { InsightBanner, ParamHint } from '../components/ui/LabScaffold';
import { Panel, StateBadge } from '../components/ui/Panel';
import { fmtMiB, fmtPct, topology, vcpuLabel } from '../lib/format';
import { coreColor, vmPaletteColor } from '../theme/stateColors';

export function HostExplorerLab() {
  const snap = useEngine((s) => s.snapshot);
  const selectedCoreId = useEngine((s) => s.selectedCoreId);
  const busy = useEngine((s) => s.busy);
  const [viewMode, setViewMode] = useState<'both' | '3d' | '2d'>('both');
  const [hostName, setHostName] = useState('');
  const [hostCores, setHostCores] = useState('4');
  const [hostRam, setHostRam] = useState('16384');
  const [hostValidation, setHostValidation] = useState<string | null>(null);

  if (!snap) {
    return <div className="hint mono">Waiting for engine snapshot…</div>;
  }

  const t = topology(snap);
  const allCores = snap.hosts.flatMap((h) => h.cores);
  const fullHosts = snap.hosts.length >= snap.config.maxHosts;
  const focusedCore = (selectedCoreId != null ? t.coreById.get(selectedCoreId) : undefined) ?? allCores[0];
  const focusedHost = focusedCore ? t.hostById.get(focusedCore.hostId) : undefined;
  const focusedSegments = focusedCore ? (snap.timeline ?? []).filter((s) => s.coreId === focusedCore.id).slice(-24) : [];
  const focusedSwitches = focusedCore ? (snap.contextSwitches ?? []).filter((cs) => cs.coreId === focusedCore.id).slice(-8).reverse() : [];

  return (
    <div className="stack">
      <div className="lab-banner">
        <div>
          <div className="lab-banner-title">
            <Cpu size={16} style={{ color: 'var(--cyan)' }} />
            <h1>3D CPU &amp; Silicon Die Laboratory</h1>
            <span className="tag cyan">PHYSICAL CORE ARCHITECTURE</span>
          </div>
          <div className="lab-banner-sub">
            Interactive 3D silicon die packages, live vCPU-to-core energy conduits, context-switch state transitions, and per-core execution history.
          </div>
        </div>
        <div className="lab-banner-controls">
          <div className="seg" style={{ height: 30 }}>
            {(['both', '3d', '2d'] as const).map((m) => (
              <button key={m} type="button" className={viewMode === m ? 'on' : ''} onClick={() => setViewMode(m)} style={{ padding: '0 10px' }}>
                {m.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      <Panel
        title="Provision Physical Host Socket"
        tag={<span className="tag cyan">{snap.hosts.length} / {snap.config.maxHosts} hosts</span>}
        meta={<span>up to 4 physical cores per host · simulated</span>}
      >
        <div className="row" style={{ gridTemplateColumns: '1fr 130px 150px auto auto', alignItems: 'end' }}>
          <label className="fld">
            <ParamHint label="Host Identifier" hint="1–32 chars matching [A-Za-z0-9 _.-]" />
            <input
              className="inp"
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              placeholder={`host-${String.fromCharCode(97 + snap.hosts.length)}`}
            />
          </label>
          <label className="fld">
            <ParamHint label="Physical Cores" unit="1–4" hint="Number of hardware execution cores initialized on this host socket" />
            <select className="inp" value={hostCores} onChange={(e) => setHostCores(e.target.value)}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} cores
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <ParamHint label="Simulated RAM" unit="MiB" hint="Physical host DRAM capacity [1024..262144 MiB]" />
            <input className="inp" value={hostRam} onChange={(e) => setHostRam(e.target.value.replace(/\D/g, ''))} />
          </label>
          <button
            className="btn primary"
            disabled={busy || fullHosts}
            onClick={async () => {
              const effName = (hostName || `host-${String.fromCharCode(97 + snap.hosts.length)}`).trim();
              const ramVal = Number(hostRam);
              const coreVal = Number(hostCores);
              if (!/^[A-Za-z0-9 _.-]{1,32}$/.test(effName)) {
                setHostValidation('Host identifier must be 1–32 characters using letters, digits, spaces, _ . or -');
                return;
              }
              if (!Number.isInteger(ramVal) || ramVal < 1024 || ramVal > 262144) {
                setHostValidation('Host RAM must be between 1024 MiB and 262144 MiB.');
                return;
              }
              setHostValidation(null);
              const ok = await engineStore.exec(() =>
                api.createHost({
                  name: effName,
                  cores: coreVal || 4,
                  ramMiB: ramVal,
                }),
              );
              if (ok) setHostName('');
            }}
          >
            {fullHosts ? `Max Hosts (${snap.config.maxHosts}) Provisioned` : 'Provision Physical Host'}
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              setHostValidation(null);
              engineStore.exec(() => api.loadPreset('default-lab', snap.config.seed));
            }}
          >
            <Sparkles size={13} /> Reset &amp; Load 2-Host Lab
          </button>
        </div>
        {hostValidation && (
          <div className="err" style={{ marginTop: 10 }}>
            <strong>VALIDATION:</strong>
            <span>{hostValidation}</span>
            <button type="button" onClick={() => setHostValidation(null)}>
              Dismiss
            </button>
          </div>
        )}
      </Panel>

      <InsightBanner
        title="Physical Hardware Capacity & Fault State"
        tone={allCores.some((c) => c.state === 'disabled') ? 'warn' : 'info'}
        badges={[
          `${snap.hosts.length} hosts`,
          `${allCores.filter((c) => c.state !== 'disabled').length}/${allCores.length} cores active`,
        ]}
        summary={`Total host RAM allocated: ${fmtMiB(snap.hosts.reduce((s, h) => s + h.allocatedRamMiB, 0))} of ${fmtMiB(snap.hosts.reduce((s, h) => s + h.ramMiB, 0))}. Disabling a physical core takes it offline immediately; ready vCPUs automatically drain or reschedule onto remaining active cores.`}
      />

      {(viewMode === 'both' || viewMode === '3d') && (
        <Nexus3DCanvas snap={snap} tall />
      )}

      {focusedCore && (
        <Panel
          title={`Selected Core Inspector // ${focusedHost?.name ?? `host-${focusedCore.hostId}`} · CORE ${focusedCore.index} (#${focusedCore.id})`}
          tag={<StateBadge label={focusedCore.state} color={coreColor(focusedCore.state)} />}
          meta={
            <span>
              Util {fmtPct(focusedCore.utilization)} · Busy {focusedCore.busyTicks}t · Switch {focusedCore.switchingTicks ?? 0}t · Idle{' '}
              {focusedCore.idleTicks ?? 0}t · Ctx Switches {focusedCore.contextSwitches ?? 0}
            </span>
          }
        >
          <div className="stack">
            <div>
              <div className="faint mono" style={{ fontSize: 10.5, marginBottom: 4 }}>
                RECENT EXECUTION HISTORY ON CORE #{focusedCore.id} ({focusedSegments.length} segments)
              </div>
              <div style={{ display: 'flex', gap: 3, height: 26, background: 'var(--panel-2)', border: '1px solid var(--line-strong)', borderRadius: 4, padding: 2 }}>
                {focusedSegments.length === 0 ? (
                  <span className="faint mono" style={{ fontSize: 11, padding: '2px 8px' }}>
                    Step the simulation to record per-core execution intervals.
                  </span>
                ) : (
                  focusedSegments.map((s, idx) => {
                    const dur = Math.max(1, s.endTick - s.startTick);
                    const bg =
                      s.state === 'executing'
                        ? vmPaletteColor(s.vmId)
                        : s.state === 'switching'
                        ? 'var(--violet)'
                        : 'rgba(100, 116, 139, 0.25)';
                    return (
                      <div
                        key={idx}
                        style={{
                          flex: dur,
                          background: bg,
                          borderRadius: 2,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          overflow: 'hidden',
                        }}
                        title={`[t${s.startTick}..t${s.endTick}) (${dur}t) · ${s.state} · ${s.vcpuId != null ? vcpuLabel(t, s.vcpuId) : 'idle'}`}
                      >
                        <span className="gantt-seg-text mono" style={{ fontSize: 9 }}>
                          {s.state === 'executing' ? vcpuLabel(t, s.vcpuId) : s.state === 'switching' ? 'SW' : ''}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {focusedSwitches.length > 0 && (
              <div className="row" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
                {focusedSwitches.slice(0, 4).map((cs) => (
                  <div key={cs.id} className="vcpu-chip">
                    <div className="mono" style={{ fontSize: 10.5, display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--violet)' }}>t{cs.tick} SWITCH</span>
                      <span className="faint">{cs.reason}</span>
                    </div>
                    <div className="mono" style={{ fontSize: 11.5 }}>
                      {vcpuLabel(t, cs.prevVcpuId)} → <span style={{ color: 'var(--cyan)' }}>{vcpuLabel(t, cs.nextVcpuId)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Panel>
      )}

      {(viewMode === 'both' || viewMode === '2d') && <Floorplan snap={snap} />}

      <Panel title="Physical Hosts & Core Telemetry Matrix" flush meta={<span>{allCores.length} total physical cores · simulated</span>}>
        {allCores.length === 0 ? (
          <div className="empty-row">No physical hosts provisioned yet.</div>
        ) : (
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>Core ID</th>
                  <th>Host</th>
                  <th>Core</th>
                  <th>State</th>
                  <th>Executing / Target vCPU</th>
                  <th>Active Workload</th>
                  <th className="num">Busy</th>
                  <th className="num">Switch</th>
                  <th className="num">Idle</th>
                  <th className="num">Ctx Sw</th>
                  <th className="num">Utilization</th>
                  <th className="num">Control</th>
                </tr>
              </thead>
              <tbody>
                {allCores.map((c) => {
                  const host = t.hostById.get(c.hostId);
                  const vcpu = c.vcpuId != null ? t.vcpuById.get(c.vcpuId) : undefined;
                  const wl = vcpu?.workloadId != null ? t.workloadById.get(vcpu.workloadId) : undefined;
                  return (
                    <tr
                      key={c.id}
                      style={{ cursor: 'pointer', background: selectedCoreId === c.id ? 'var(--brand-soft)' : undefined }}
                      onClick={() => engineStore.selectCore(selectedCoreId === c.id ? null : c.id)}
                    >
                      <td className="mono faint">#{c.id}</td>
                      <td className="mono">
                        {host?.name} <span className="faint">({fmtMiB(host?.allocatedRamMiB ?? 0)})</span>
                      </td>
                      <td className="mono">core{c.index}</td>
                      <td>
                        <StateBadge label={c.state} color={coreColor(c.state)} />
                      </td>
                      <td className="mono">
                        {c.state === 'switching'
                          ? `${vcpuLabel(t, c.switchingFromVcpuId)} → ${vcpuLabel(t, c.switchingToVcpuId)} (${c.switchRemainingTicks ?? 0}t)`
                          : vcpuLabel(t, c.vcpuId)}
                      </td>
                      <td className="mono dim">{wl ? `${wl.name} (${wl.remainingTicks}/${wl.burstTicks}t)` : '—'}</td>
                      <td className="num mono">{c.busyTicks}t</td>
                      <td className="num mono">{c.switchingTicks ?? 0}t</td>
                      <td className="num mono">{c.idleTicks ?? 0}t</td>
                      <td className="num mono">{c.contextSwitches ?? 0}</td>
                      <td className="num mono">{fmtPct(c.utilization)}</td>
                      <td className="num" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn-xs"
                          disabled={busy || (c.state !== 'idle' && c.state !== 'disabled')}
                          onClick={() => engineStore.exec(() => api.toggleCore(c.id))}
                        >
                          {c.state === 'disabled' ? 'Enable' : 'Disable'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
