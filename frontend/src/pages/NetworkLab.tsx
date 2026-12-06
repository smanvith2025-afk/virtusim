import { useMemo, useState } from 'react';
import {
  ConceptSectionGrid,
  EngineOfflineNotice,
  InsightBanner,
  LabPageHeader,
  ParamHint,
  type EduSectionTab,
} from '../components/ui/LabScaffold';
import { api, ApiError } from '../api/rest';
import type { NetworkPathMode, NetworkState, SwitchForwardingMode } from '../api/types';
import { engineStore, useEngine } from '../state/engineStore';

export function NetworkLab() {
  const link = useEngine((s) => s.link);
  const snapshot = useEngine((s) => s.snapshot);
  const network: NetworkState | undefined = snapshot?.network;

  const [tab, setTab] = useState<EduSectionTab>('lab');
  const [swName, setSwName] = useState('ovs-vlan-fabric');
  const [swHostId, setSwHostId] = useState<number>(1);
  const [swFw, setSwFw] = useState<SwitchForwardingMode>('OPENVSWITCH');
  const [swPath, setSwPath] = useState<NetworkPathMode>('BRIDGED');
  const [swBw, setSwBw] = useState(10000);
  const [swLatencyUs, setSwLatencyUs] = useState(40);
  const [swLossPct, setSwLossPct] = useState(0);
  const [swVlanIso, setSwVlanIso] = useState(true);

  const [editingSwId, setEditingSwId] = useState<number | null>(null);
  const [editSwFw, setEditSwFw] = useState<SwitchForwardingMode>('OPENVSWITCH');
  const [editSwPath, setEditSwPath] = useState<NetworkPathMode>('BRIDGED');
  const [editSwBw, setEditSwBw] = useState(10000);
  const [editSwLatencyUs, setEditSwLatencyUs] = useState(40);
  const [editSwLossPct, setEditSwLossPct] = useState(0);
  const [editSwVlanIso, setEditSwVlanIso] = useState(true);

  const [nicName, setNicName] = useState('vnet3-eth0');
  const [nicVmId, setNicVmId] = useState(1);
  const [nicSwitchId, setNicSwitchId] = useState(1);
  const [nicVlan, setNicVlan] = useState(10);
  const [nicSrIovVf, setNicSrIovVf] = useState(false);

  const [srcNicId, setSrcNicId] = useState(1);
  const [dstNicId, setDstNicId] = useState(2);
  const [pktBytes, setPktBytes] = useState(1500);
  const [burstCount, setBurstCount] = useState(16);
  const [netValidation, setNetValidation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    engineStore.clearError();
    try {
      await fn();
    } catch (err) {
      const msg = err instanceof ApiError ? `${err.code}: ${err.message}` : String(err);
      engineStore.reportError('NETWORK_ERROR', msg);
    } finally {
      setBusy(false);
    }
  };

  const vmOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const vm of snapshot?.vms ?? []) map.set(vm.id, `VM #${vm.id} · ${vm.name}`);
    for (const n of network?.vnics ?? []) {
      if (!map.has(n.vmId)) map.set(n.vmId, `VM #${n.vmId}`);
    }
    if (map.size === 0) map.set(1, 'VM #1');
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [snapshot?.vms, network?.vnics]);

  if (!snapshot || !network) {
    return (
      <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
        <LabPageHeader
          title="Network Virtualization & Software Switches"
          code="LAB-08 // VIRTUAL NETWORK"
          subtitle="Simulate virtual switches (Linux Bridge, Open vSwitch, SR-IOV VEB), vNIC lifecycle, NAT / Bridged / Host-Only topologies, VLAN isolation drops, and multi-hop packet tracing."
          badge={`ENGINE ${link.toUpperCase()}`}
        />
        <EngineOfflineNotice link={link} detail="Connect live engine to configure vSwitches & trace packets" />
        <ConceptSectionGrid
          items={[
            {
              badge: '01 // VSWITCH',
              title: 'Linux Bridge vs. Open vSwitch vs. SR-IOV',
              body: 'Software vSwitches classify packets via kernel/userspace flow tables; SR-IOV allocates hardware Virtual Functions bypassing host software switching.',
            },
            {
              badge: '02 // VLAN & ISOLATION',
              title: '802.1Q Tagging & Multi-Tenant Segmentation',
              body: 'Packets crossing mismatched VLAN domains or host-only fabrics are explicitly dropped and logged in the network event stream.',
            },
          ]}
        />
      </div>
    );
  }

  const switches = network.switches;
  const vnics = network.vnics;
  const effectiveSwHostId = snapshot.hosts.some((h) => h.id === swHostId)
    ? swHostId
    : (snapshot.hosts[0]?.id ?? 1);
  const effectiveNicVmId = vmOptions.some(([id]) => id === nicVmId) ? nicVmId : (vmOptions[0]?.[0] ?? 1);
  const effectiveNicSwitchId = switches.some((sw) => sw.id === nicSwitchId)
    ? nicSwitchId
    : (switches[0]?.id ?? 1);
  const targetSwitchObj = switches.find((sw) => sw.id === effectiveNicSwitchId);
  const effectiveSrcNicId = vnics.some((n) => n.id === srcNicId) ? srcNicId : (vnics[0]?.id ?? 1);
  const effectiveDstNicId = vnics.some((n) => n.id === dstNicId)
    ? dstNicId
    : (vnics[1]?.id ?? vnics[0]?.id ?? 2);
  const lastPacket =
    network.packetHistory.length > 0
      ? network.packetHistory[network.packetHistory.length - 1]
      : null;

  return (
    <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
      <LabPageHeader
        title="Network Virtualization & Software Switches"
        code="LAB-08 // VIRTUAL NETWORK"
        subtitle="Configure virtual switches, enforce 802.1Q VLAN isolation, toggle vNIC links or SR-IOV VFs, and inspect deterministic hop-by-hop packet routing traces."
        badge="SIMULATED · VSWITCH + VLAN"
        showTabs
        activeTab={tab}
        onTabChange={setTab}
        actions={
          <button
            type="button"
            className="vs-btn vs-btn-secondary"
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                setNetValidation(null);
                const res = await api.resetNetwork();
                engineStore.applySnapshot(res.state);
              })
            }
          >
            Reset Network Topology
          </button>
        }
      />

      {tab === 'concepts' ? (
        <ConceptSectionGrid
          title="Virtual Networking, Software Switching & SR-IOV"
          subtitle="How virtual machines communicate inside a host and across racks with isolation guarantees."
          items={[
            {
              badge: '01 // SWITCH MODES',
              title: 'Linux Bridge vs. Open vSwitch vs. SR-IOV VEB',
              body: 'Linux Bridge provides classical L2 MAC learning; Open vSwitch accelerates flow matching & VXLAN tunnels; SR-IOV VEB forwards packets directly in NIC silicon (~5.5 us).',
            },
            {
              badge: '02 // TOPOLOGY',
              title: 'Bridged vs. NAT vs. Host-Only',
              body: 'Bridged exposes VMs directly on physical L2 fabric; NAT rewrites headers through the host (+latency); Host-Only blocks cross-host external forwarding.',
            },
            {
              badge: '03 // REFERENTIAL INTEGRITY',
              title: 'Valid Switch Binding Invariant',
              body: 'NetworkManager strictly prevents attaching vNICs to missing switches and blocks deleting switches that still carry active VM interfaces.',
            },
            {
              badge: '04 // VLAN ISOLATION',
              title: '802.1Q Boundary Enforcement',
              body: 'When VLAN isolation is enabled on a vSwitch, packets between mismatched VLAN tags (e.g., VLAN 10 -> VLAN 20) drop with VLAN_ISOLATION_MISMATCH.',
            },
          ]}
        />
      ) : tab === 'advanced' ? (
        <div className="vs-card">
          <div className="vs-card-header">
            <div>
              <div className="vs-card-title">Packet Trace &amp; Drop Telemetry ({network.packetHistory.length})</div>
              <div className="vs-card-sub">Full multi-hop forwarding history</div>
            </div>
          </div>
          <div className="table-scroll">
            <table className="vs-table">
              <thead>
                <tr>
                  <th>Pkt</th>
                  <th>Source → Dest</th>
                  <th>VLAN</th>
                  <th>Bytes</th>
                  <th>Result</th>
                  <th>Latency · Tput</th>
                  <th>Hops</th>
                </tr>
              </thead>
              <tbody>
                {network.packetHistory
                  .slice()
                  .reverse()
                  .map((p) => (
                    <tr key={p.id}>
                      <td className="mono">#{p.id}</td>
                      <td className="mono">
                        vNIC {p.sourceNicId} (VM {p.sourceVmId}) → vNIC {p.destNicId} (VM {p.destVmId})
                      </td>
                      <td className="mono">VLAN {p.vlanId}</td>
                      <td className="mono">{p.packetBytes} B</td>
                      <td>
                        <span className={`vs-pill ${p.delivered ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                          {p.delivered ? 'DELIVERED' : p.dropReason}
                        </span>
                      </td>
                      <td className="mono">
                        {p.latencyUs.toFixed(1)} us · {p.throughputMbps.toFixed(0)} Mbps
                      </td>
                      <td style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{p.hops.join(' → ')}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="vs-stack">
          {/* KPI Strip */}
          <div className="vs-grid-auto">
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">PACKETS DELIVERED</div>
              <div className="vs-kpi-value" style={{ color: 'var(--st-running)' }}>
                {(network.metrics.deliveryRatio * 100).toFixed(1)}%
              </div>
              <div className="vs-kpi-sub">
                {network.metrics.deliveredPackets} delivered · {network.metrics.droppedPackets} dropped
              </div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">VIRTUAL SWITCHES</div>
              <div className="vs-kpi-value">{switches.length}</div>
              <div className="vs-kpi-sub">{vnics.length} active vNIC attachments</div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">AVG FORWARD LATENCY</div>
              <div className="vs-kpi-value" style={{ color: 'var(--cyan)' }}>
                {network.metrics.averageLatencyUs.toFixed(1)} us
              </div>
              <div className="vs-kpi-sub">Reflects OVS / Bridge / SR-IOV path</div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">AGGREGATE THROUGHPUT</div>
              <div className="vs-kpi-value" style={{ color: 'var(--brand)' }}>
                {network.metrics.aggregateThroughputMbps.toFixed(0)} Mbps
              </div>
              <div className="vs-kpi-sub">Simulated fabric utilization</div>
            </div>
          </div>

          {/* Topology Map + Packet Flow Simulator */}
          <div className="vs-grid-2">
            <div className="vs-stack">
              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Virtual Network Topology &amp; Switch Matrix</div>
                    <div className="vs-card-sub">Host vSwitches → Bound vNIC ports &amp; VLAN tags</div>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {switches.map((sw) => {
                    const boundNics = vnics.filter((n) => n.switchId === sw.id);
                    return (
                      <div
                        key={sw.id}
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          border: '1px solid var(--line)',
                          background: 'var(--panel-2)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <div>
                            <strong>{sw.name}</strong> (Switch #{sw.id} · Host #{sw.hostId})
                            <div style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                              {sw.forwardingMode} · {sw.pathMode} · {sw.linkBandwidthMbps} Mbps · {sw.baseLatencyUs ?? 0} us ·{' '}
                              {(sw.packetLossPct ?? 0).toFixed(1)}% loss · VLAN iso {sw.vlanIsolationEnabled ? 'ON' : 'OFF'}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <span className="vs-pill vs-pill-cyan">
                              {sw.packetsRouted} ok / {sw.packetsDropped} drop
                            </span>
                            <button
                              type="button"
                              className="vs-btn vs-btn-ghost"
                              disabled={busy}
                              style={{ fontSize: 11, padding: '4px 8px' }}
                              onClick={() => {
                                if (editingSwId === sw.id) {
                                  setEditingSwId(null);
                                } else {
                                  setEditingSwId(sw.id);
                                  setEditSwFw(sw.forwardingMode);
                                  setEditSwPath(sw.pathMode);
                                  setEditSwBw(sw.linkBandwidthMbps);
                                  setEditSwLatencyUs(sw.baseLatencyUs ?? 40);
                                  setEditSwLossPct(sw.packetLossPct ?? 0);
                                  setEditSwVlanIso(sw.vlanIsolationEnabled);
                                }
                              }}
                            >
                              {editingSwId === sw.id ? 'Close Editor' : 'Configure'}
                            </button>
                            <button
                              type="button"
                              className="vs-btn vs-btn-ghost"
                              disabled={busy}
                              style={{ fontSize: 11, padding: '4px 8px' }}
                              onClick={() =>
                                runAction(async () => {
                                  const res = await api.configureVirtualSwitch(sw.id, {
                                    forwardingMode: sw.forwardingMode,
                                    pathMode: sw.pathMode,
                                    vlanIsolationEnabled: !sw.vlanIsolationEnabled,
                                    linkBandwidthMbps: sw.linkBandwidthMbps,
                                    baseLatencyUs: sw.baseLatencyUs,
                                    packetLossPct: sw.packetLossPct,
                                  });
                                  engineStore.applySnapshot(res.state);
                                })
                              }
                            >
                              Toggle VLAN Iso
                            </button>
                            <button
                              type="button"
                              className="vs-btn vs-btn-ghost"
                              disabled={busy}
                              style={{ fontSize: 11, padding: '4px 8px', color: 'var(--st-error)' }}
                              onClick={() =>
                                runAction(async () => {
                                  const res = await api.deleteVirtualSwitch(sw.id);
                                  engineStore.applySnapshot(res.state);
                                })
                              }
                              title="Delete empty virtual switch"
                            >
                              Delete
                            </button>
                          </div>
                        </div>

                        {editingSwId === sw.id && (
                          <div
                            style={{
                              padding: 10,
                              borderRadius: 8,
                              border: '1px solid var(--border-strong)',
                              background: 'var(--panel)',
                            }}
                          >
                            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--cyan)', marginBottom: 8 }}>
                              CONFIGURE VSWITCH #{sw.id} PARAMETERS
                            </div>
                            <div className="vs-form-grid">
                              <label className="vs-field">
                                Forwarding Mode
                                <select
                                  className="vs-input"
                                  value={editSwFw}
                                  onChange={(e) => setEditSwFw(e.target.value as SwitchForwardingMode)}
                                >
                                  <option value="OPENVSWITCH">Open vSwitch</option>
                                  <option value="LINUX_BRIDGE">Linux Bridge</option>
                                  <option value="SRIOV_VEB">SR-IOV VEB</option>
                                </select>
                              </label>
                              <label className="vs-field">
                                Path Mode
                                <select
                                  className="vs-input"
                                  value={editSwPath}
                                  onChange={(e) => setEditSwPath(e.target.value as NetworkPathMode)}
                                >
                                  <option value="BRIDGED">Bridged (L2)</option>
                                  <option value="NAT">NAT (Translated)</option>
                                  <option value="HOST_ONLY">Host-Only Isolated</option>
                                </select>
                              </label>
                              <label className="vs-field">
                                Bandwidth (Mbps)
                                <input
                                  type="number"
                                  min={100}
                                  max={100000}
                                  className="vs-input"
                                  value={editSwBw}
                                  onChange={(e) => setEditSwBw(Number(e.target.value))}
                                />
                              </label>
                              <label className="vs-field">
                                <ParamHint
                                  label="Base Latency"
                                  unit="0..50000 us"
                                  hint="Fixed per-hop fabric propagation delay injected into packets traversing this switch."
                                />
                                <input
                                  type="number"
                                  min={0}
                                  max={50000}
                                  className="vs-input"
                                  value={editSwLatencyUs}
                                  onChange={(e) => setEditSwLatencyUs(Number(e.target.value))}
                                />
                              </label>
                              <label className="vs-field">
                                <ParamHint
                                  label={`Simulated Packet Loss (${editSwLossPct}%)`}
                                  unit="0..100 %"
                                  hint="Deterministic Bresenham drop ratio applied across transmitted packets on this vSwitch."
                                />
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  value={editSwLossPct}
                                  onChange={(e) => setEditSwLossPct(Number(e.target.value))}
                                />
                              </label>
                              <label className="vs-field" style={{ display: 'flex', alignItems: 'center', gap: 6, paddingTop: 16 }}>
                                <input
                                  type="checkbox"
                                  checked={editSwVlanIso}
                                  onChange={(e) => setEditSwVlanIso(e.target.checked)}
                                />
                                802.1Q VLAN Isolation
                              </label>
                            </div>
                            <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                              <button
                                type="button"
                                className="vs-btn vs-btn-primary"
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    !Number.isFinite(editSwBw) ||
                                    editSwBw < 100 ||
                                    editSwLatencyUs < 0 ||
                                    editSwLatencyUs > 50000 ||
                                    editSwLossPct < 0 ||
                                    editSwLossPct > 100
                                  ) {
                                    setNetValidation('Check vSwitch config: BW >= 100 Mbps, Latency 0..50000 us, Loss 0..100%.');
                                    return;
                                  }
                                  setNetValidation(null);
                                  runAction(async () => {
                                    const res = await api.configureVirtualSwitch(sw.id, {
                                      forwardingMode: editSwFw,
                                      pathMode: editSwPath,
                                      vlanIsolationEnabled: editSwVlanIso,
                                      linkBandwidthMbps: Math.round(editSwBw),
                                      baseLatencyUs: Math.round(editSwLatencyUs),
                                      packetLossPct: editSwLossPct,
                                    });
                                    setEditingSwId(null);
                                    engineStore.applySnapshot(res.state);
                                  });
                                }}
                              >
                                Save vSwitch Config
                              </button>
                            </div>
                          </div>
                        )}

                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {boundNics.length === 0 ? (
                            <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>
                              No vNICs attached to this switch.
                            </span>
                          ) : (
                            boundNics.map((nic) => (
                              <div
                                key={nic.id}
                                style={{
                                  padding: '6px 10px',
                                  borderRadius: 8,
                                  border: nic.linkUp ? '1px solid var(--st-running)' : '1px solid var(--st-overloaded)',
                                  background: 'var(--panel)',
                                  fontSize: 11.5,
                                  display: 'flex',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: 8,
                                }}
                              >
                                <span className="mono">
                                  <strong>{nic.name}</strong> (VM {nic.vmId} · H{nic.hostId})
                                </span>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                                  <span>VLAN</span>
                                  <input
                                    key={`vlan-${nic.id}-${nic.vlanId}`}
                                    type="number"
                                    min={1}
                                    max={4094}
                                    aria-label={`VLAN for ${nic.name}`}
                                    className="vs-input mono"
                                    style={{ width: 62, padding: '2px 5px', fontSize: 11 }}
                                    defaultValue={nic.vlanId}
                                    onBlur={(e) => {
                                      const nextVlan = Number(e.target.value);
                                      if (
                                        Number.isInteger(nextVlan) &&
                                        nextVlan >= 1 &&
                                        nextVlan <= 4094 &&
                                        nextVlan !== nic.vlanId
                                      ) {
                                        runAction(async () => {
                                          const res = await api.updateVirtualNic(nic.id, {
                                            switchId: nic.switchId,
                                            vlanId: nextVlan,
                                            linkUp: nic.linkUp,
                                            srIovVf: nic.srIovVf,
                                          });
                                          engineStore.applySnapshot(res.state);
                                        });
                                      }
                                    }}
                                  />
                                </label>
                                {nic.srIovVf && <span className="vs-pill vs-pill-violet">SR-IOV VF</span>}
                                <select
                                  aria-label={`Switch for ${nic.name}`}
                                  className="vs-input mono"
                                  style={{ padding: '2px 5px', fontSize: 10.5 }}
                                  value={nic.switchId}
                                  disabled={busy}
                                  onChange={(e) => {
                                    const nextSwId = Number(e.target.value);
                                    runAction(async () => {
                                      const res = await api.updateVirtualNic(nic.id, {
                                        switchId: nextSwId,
                                        vlanId: nic.vlanId,
                                        linkUp: nic.linkUp,
                                        srIovVf: nic.srIovVf,
                                      });
                                      engineStore.applySnapshot(res.state);
                                    });
                                  }}
                                >
                                  {switches.map((candidate) => (
                                    <option key={candidate.id} value={candidate.id}>
                                      sw#{candidate.id} {candidate.name}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="vs-btn vs-btn-ghost"
                                  style={{ fontSize: 10, padding: '2px 6px' }}
                                  disabled={busy}
                                  onClick={() =>
                                    runAction(async () => {
                                      const res = await api.updateVirtualNic(nic.id, {
                                        switchId: nic.switchId,
                                        vlanId: nic.vlanId,
                                        linkUp: nic.linkUp,
                                        srIovVf: !nic.srIovVf,
                                      });
                                      engineStore.applySnapshot(res.state);
                                    })
                                  }
                                >
                                  {nic.srIovVf ? 'Disable VF' : 'Enable VF'}
                                </button>
                                <span className={`vs-pill ${nic.linkUp ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                                  {nic.linkUp ? 'UP' : 'DOWN'}
                                </span>
                                <button
                                  type="button"
                                  className="vs-btn vs-btn-ghost"
                                  style={{ fontSize: 10.5, padding: '2px 6px' }}
                                  onClick={() =>
                                    runAction(async () => {
                                      const res = await api.updateVirtualNic(nic.id, {
                                        switchId: nic.switchId,
                                        vlanId: nic.vlanId,
                                        linkUp: !nic.linkUp,
                                        srIovVf: nic.srIovVf,
                                      });
                                      engineStore.applySnapshot(res.state);
                                    })
                                  }
                                >
                                  {nic.linkUp ? 'Link Down' : 'Link Up'}
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {lastPacket && (
                <div className="vs-card">
                  <div className="vs-card-header">
                    <div>
                      <div className="vs-card-title">Latest Packet Hop Trace (#{lastPacket.id})</div>
                      <div className="vs-card-sub">
                        {lastPacket.hops.join(' → ')}
                      </div>
                    </div>
                    <span className={`vs-pill ${lastPacket.delivered ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                      {lastPacket.delivered ? `DELIVERED (${lastPacket.latencyUs.toFixed(1)} us)` : lastPacket.dropReason}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Packet Injection + Switch / vNIC Provisioning */}
            <div className="vs-stack">
              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Packet Tracer &amp; VLAN Isolation Tester</div>
                    <div className="vs-card-sub">Send simulated frames between vNICs to verify VLAN &amp; link rules</div>
                  </div>
                </div>
                <div className="vs-form-grid">
                  <label className="vs-field">
                    Source vNIC
                    <select
                      className="vs-input"
                      value={effectiveSrcNicId}
                      onChange={(e) => setSrcNicId(Number(e.target.value))}
                    >
                      {vnics.map((n) => (
                        <option key={n.id} value={n.id}>
                          #{n.id} {n.name} (VM {n.vmId} · VLAN {n.vlanId})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="vs-field">
                    Destination vNIC
                    <select
                      className="vs-input"
                      value={effectiveDstNicId}
                      onChange={(e) => setDstNicId(Number(e.target.value))}
                    >
                      {vnics.map((n) => (
                        <option key={n.id} value={n.id}>
                          #{n.id} {n.name} (VM {n.vmId} · VLAN {n.vlanId})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="vs-field">
                    <ParamHint
                      label="Frame Size"
                      unit="64..9000 B"
                      hint="Ethernet payload size in bytes; Jumbo frames (9000 B) pack more data per interrupt."
                    />
                    <input
                      type="number"
                      min={64}
                      max={9000}
                      className="vs-input"
                      value={pktBytes}
                      onChange={(e) => setPktBytes(Number(e.target.value))}
                    />
                  </label>
                  <label className="vs-field">
                    <ParamHint
                      label={`Burst Count (${burstCount}x)`}
                      unit="1..256 pkts"
                      hint="Number of deterministic frames transmitted across switches in a single experimental burst."
                    />
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        type="range"
                        min={1}
                        max={256}
                        value={burstCount}
                        onChange={(e) => setBurstCount(Number(e.target.value))}
                        style={{ flex: 1 }}
                      />
                      <input
                        type="number"
                        min={1}
                        max={256}
                        className="vs-input"
                        style={{ width: 64 }}
                        value={burstCount}
                        onChange={(e) => setBurstCount(Number(e.target.value))}
                      />
                    </div>
                  </label>
                </div>
                {netValidation && (
                  <div style={{ fontSize: 11, color: '#fb7185', marginBottom: 8 }}>{netValidation}</div>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="vs-btn vs-btn-primary"
                    disabled={busy || vnics.length < 2}
                    onClick={() => {
                      if (
                        !Number.isFinite(pktBytes) ||
                        pktBytes < 64 ||
                        pktBytes > 9000 ||
                        !Number.isFinite(burstCount) ||
                        burstCount < 1 ||
                        burstCount > 256
                      ) {
                        setNetValidation('Frame size must be 64..9000 bytes and burst count 1..256 packets.');
                        return;
                      }
                      setNetValidation(null);
                      runAction(async () => {
                        const res = await api.sendNetworkPacket({
                          sourceNicId: effectiveSrcNicId,
                          destNicId: effectiveDstNicId,
                          packetBytes: Math.round(pktBytes),
                          burstCount: Math.round(burstCount),
                        });
                        engineStore.applySnapshot(res.state);
                      });
                    }}
                  >
                    Transmit Burst ({burstCount}x)
                  </button>
                </div>
                <InsightBanner
                  title="Virtual Switch Delivery & Isolation Insight"
                  tone={network.metrics.droppedPackets > 0 ? 'warn' : 'good'}
                  badges={[
                    `${network.metrics.deliveredPackets} delivered`,
                    `${network.metrics.droppedPackets} dropped`,
                    `${network.metrics.averageLatencyUs.toFixed(1)} us avg`,
                  ]}
                  summary={
                    network.metrics.droppedPackets > 0
                      ? `Observed ${network.metrics.droppedPackets} dropped packet(s) — check 802.1Q VLAN mismatch, DOWN vNIC links, or switch simulated packetLossPct.`
                      : `All ${network.metrics.deliveredPackets} simulated frames delivered cleanly with ${network.metrics.averageLatencyUs.toFixed(1)} us mean hop latency.`
                  }
                />
              </div>

              {/* Create Switch */}
              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Create Virtual Switch &amp; Attach vNIC</div>
                    <div className="vs-card-sub">Enforces valid vSwitch reference invariant</div>
                  </div>
                </div>
                <div className="vs-form-grid">
                  <label className="vs-field">
                    Switch Name
                    <input
                      className="vs-input"
                      value={swName}
                      onChange={(e) => setSwName(e.target.value)}
                    />
                  </label>
                  <label className="vs-field">
                    Host Placement
                    <select
                      className="vs-input"
                      value={effectiveSwHostId}
                      onChange={(e) => setSwHostId(Number(e.target.value))}
                    >
                      {snapshot.hosts.length === 0 ? (
                        <option value={1}>Host #1</option>
                      ) : (
                        snapshot.hosts.map((h) => (
                          <option key={h.id} value={h.id}>
                            #{h.id} {h.name}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <label className="vs-field">
                    Forwarding Plane
                    <select
                      className="vs-input"
                      value={swFw}
                      onChange={(e) => setSwFw(e.target.value as SwitchForwardingMode)}
                    >
                      <option value="OPENVSWITCH">Open vSwitch</option>
                      <option value="LINUX_BRIDGE">Linux Bridge</option>
                      <option value="SRIOV_VEB">SR-IOV VEB</option>
                    </select>
                  </label>
                  <label className="vs-field">
                    Path Topology
                    <select
                      className="vs-input"
                      value={swPath}
                      onChange={(e) => setSwPath(e.target.value as NetworkPathMode)}
                    >
                      <option value="BRIDGED">Bridged (L2)</option>
                      <option value="NAT">NAT (Translated)</option>
                      <option value="HOST_ONLY">Host-Only Isolated</option>
                    </select>
                  </label>
                  <label className="vs-field">
                    <ParamHint
                      label="Bandwidth"
                      unit="Mbps"
                      hint="Virtual switch uplink capacity (>= 100 Mbps)."
                    />
                    <input
                      type="number"
                      min={100}
                      className="vs-input"
                      value={swBw}
                      onChange={(e) => setSwBw(Number(e.target.value))}
                    />
                  </label>
                  <label className="vs-field">
                    <ParamHint
                      label="Base Latency"
                      unit="0..50000 us"
                      hint="Baseline forwarding delay per hop across this virtual switch."
                    />
                    <input
                      type="number"
                      min={0}
                      max={50000}
                      className="vs-input"
                      value={swLatencyUs}
                      onChange={(e) => setSwLatencyUs(Number(e.target.value))}
                    />
                  </label>
                  <label className="vs-field">
                    <ParamHint
                      label="Packet Loss"
                      unit="0..100 %"
                      hint="Deterministic packet drop percentage injected on this virtual switch."
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      className="vs-input"
                      value={swLossPct}
                      onChange={(e) => setSwLossPct(Number(e.target.value))}
                    />
                  </label>
                  <label className="vs-field" style={{ display: 'flex', alignItems: 'center', gap: 6, paddingTop: 18 }}>
                    <input
                      type="checkbox"
                      checked={swVlanIso}
                      onChange={(e) => setSwVlanIso(e.target.checked)}
                    />
                    802.1Q VLAN Isolation
                  </label>
                </div>
                <button
                  type="button"
                  className="vs-btn vs-btn-secondary"
                  disabled={busy || !swName.trim()}
                  onClick={() => {
                    if (
                      !Number.isFinite(swBw) ||
                      swBw < 100 ||
                      swLatencyUs < 0 ||
                      swLatencyUs > 50000 ||
                      swLossPct < 0 ||
                      swLossPct > 100
                    ) {
                      setNetValidation('New vSwitch requires BW >= 100 Mbps, Latency 0..50000 us, Loss 0..100%.');
                      return;
                    }
                    setNetValidation(null);
                    runAction(async () => {
                      const res = await api.createVirtualSwitch({
                        name: swName.trim(),
                        hostId: effectiveSwHostId,
                        forwardingMode: swFw,
                        pathMode: swPath,
                        vlanIsolationEnabled: swVlanIso,
                        linkBandwidthMbps: Math.round(swBw),
                        baseLatencyUs: Math.round(swLatencyUs),
                        packetLossPct: swLossPct,
                      });
                      setNicSwitchId(res.switchId);
                      engineStore.applySnapshot(res.state);
                    });
                  }}
                >
                  Create vSwitch
                </button>

                <div className="vs-form-grid" style={{ paddingTop: 10, borderTop: '1px solid var(--line)' }}>
                  <label className="vs-field">
                    vNIC Name
                    <input
                      className="vs-input"
                      value={nicName}
                      onChange={(e) => setNicName(e.target.value)}
                    />
                  </label>
                  <label className="vs-field">
                    VM
                    <select
                      className="vs-input"
                      value={effectiveNicVmId}
                      onChange={(e) => setNicVmId(Number(e.target.value))}
                    >
                      {vmOptions.map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="vs-field">
                    Target vSwitch
                    <select
                      className="vs-input"
                      value={effectiveNicSwitchId}
                      onChange={(e) => setNicSwitchId(Number(e.target.value))}
                    >
                      {switches.map((sw) => (
                        <option key={sw.id} value={sw.id}>
                          #{sw.id} {sw.name} ({sw.forwardingMode})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="vs-field">
                    VLAN ID
                    <input
                      type="number"
                      min={1}
                      max={4094}
                      className="vs-input"
                      value={nicVlan}
                      onChange={(e) => setNicVlan(Number(e.target.value))}
                    />
                  </label>
                  <label className="vs-field" style={{ display: 'flex', alignItems: 'center', gap: 6, paddingTop: 18 }}>
                    <input
                      type="checkbox"
                      checked={nicSrIovVf || targetSwitchObj?.forwardingMode === 'SRIOV_VEB'}
                      onChange={(e) => setNicSrIovVf(e.target.checked)}
                    />
                    SR-IOV Virtual Function
                  </label>
                </div>
                <button
                  type="button"
                  className="vs-btn vs-btn-primary"
                  disabled={busy || !nicName.trim() || switches.length === 0}
                  onClick={() => {
                    if (!Number.isInteger(nicVlan) || nicVlan < 1 || nicVlan > 4094) {
                      setNetValidation('802.1Q VLAN ID must be an integer between 1 and 4094.');
                      return;
                    }
                    setNetValidation(null);
                    runAction(async () => {
                      const hostId =
                        snapshot.vms.find((v) => v.id === effectiveNicVmId)?.hostId ??
                        (targetSwitchObj?.hostId ?? snapshot.hosts[0]?.id ?? 1);
                      const isVf = nicSrIovVf || targetSwitchObj?.forwardingMode === 'SRIOV_VEB';
                      const res = await api.attachVirtualNic({
                        name: nicName.trim(),
                        vmId: effectiveNicVmId,
                        hostId,
                        switchId: effectiveNicSwitchId,
                        vlanId: nicVlan,
                        srIovVf: isVf,
                      });
                      setDstNicId(res.nicId);
                      engineStore.applySnapshot(res.state);
                    });
                  }}
                >
                  Attach vNIC to Switch
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
