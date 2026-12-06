import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ConceptSectionGrid,
  EngineOfflineNotice,
  InsightBanner,
  LabPageHeader,
  ParamHint,
  type EduSectionTab,
} from '../components/ui/LabScaffold';
import { api, ApiError } from '../api/rest';
import type {
  DiskProvisioningMode,
  IoBackendMode,
  StorageFormat,
  StorageState,
} from '../api/types';
import { engineStore, useEngine } from '../state/engineStore';

export function StorageIoLab() {
  const link = useEngine((s) => s.link);
  const snapshot = useEngine((s) => s.snapshot);
  const storage: StorageState | undefined = snapshot?.storage;

  const [tab, setTab] = useState<EduSectionTab>('lab');
  const [diskName, setDiskName] = useState('app-data-vring');
  const [vmId, setVmId] = useState(1);
  const [format, setFormat] = useState<StorageFormat>('QCOW2');
  const [provisioning, setProvisioning] = useState<DiskProvisioningMode>('THIN');
  const [ioBackend, setIoBackend] = useState<IoBackendMode>('PARAVIRT_VIRTIO');
  const [virtualSizeGiB, setVirtualSizeGiB] = useState(120);
  const [initialAllocatedGiB, setInitialAllocatedGiB] = useState(16);
  const [queueDepth, setQueueDepth] = useState(32);

  const [selectedDiskId, setSelectedDiskId] = useState<number>(1);
  const [ioSizeKiB, setIoSizeKiB] = useState<number>(16);
  const [readRatioPct, setReadRatioPct] = useState<number>(70);
  const [customSizeKiB, setCustomSizeKiB] = useState<number>(16);
  const [batchOps, setBatchOps] = useState<number>(12);
  const [sequential, setSequential] = useState<boolean>(false);
  const [queueDepthInput, setQueueDepthInput] = useState<number>(8);
  const [storageValidation, setStorageValidation] = useState<string | null>(null);
  const [createDiskValidation, setCreateDiskValidation] = useState<string | null>(null);
  const [snapLabel, setSnapLabel] = useState<string>('pre-upgrade');
  const [poolCapacityInput, setPoolCapacityInput] = useState<number>(500);
  const [busy, setBusy] = useState(false);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    engineStore.clearError();
    try {
      await fn();
    } catch (err) {
      const msg = err instanceof ApiError ? `${err.code}: ${err.message}` : String(err);
      engineStore.reportError('STORAGE_ERROR', msg);
    } finally {
      setBusy(false);
    }
  };

  const vmOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const vm of snapshot?.vms ?? []) map.set(vm.id, `VM #${vm.id} · ${vm.name}`);
    for (const d of storage?.disks ?? []) {
      if (!map.has(d.vmId)) map.set(d.vmId, `VM #${d.vmId}`);
    }
    if (map.size === 0) map.set(1, 'VM #1');
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [snapshot?.vms, storage?.disks]);

  if (!snapshot || !storage) {
    return (
      <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
        <LabPageHeader
          title="I/O & Storage Virtualization"
          code="LAB-07 // STORAGE I/O"
          subtitle="Compare Device Emulation (IDE traps), Paravirtualized Virtio-blk vrings with DMA/IOMMU, and NVMe VFIO Passthrough alongside thin/thick provisioning and QCOW2 CoW snapshot chains."
          badge={`ENGINE ${link.toUpperCase()}`}
        />
        <EngineOfflineNotice link={link} detail="Connect live engine to benchmark storage queues & snapshots" />
        <ConceptSectionGrid
          items={[
            {
              badge: '01 // I/O PATHS',
              title: 'Emulation vs. Virtio-blk vs. SR-IOV/NVMe',
              body: 'Legacy emulated IDE triggers VM exits per port write, whereas Virtio-blk shares lockless vring descriptor queues and VFIO passthrough uses IOMMU direct DMA.',
            },
            {
              badge: '02 // THIN & SNAPSHOTS',
              title: 'Thin Overcommit & QCOW2 Copy-on-Write',
              body: 'Thin disks allocate backing blocks on demand within pool capacity limits; QCOW2 snapshots freeze immutable backing layers and record deltas cleanly.',
            },
          ]}
        />
      </div>
    );
  }

  const effectiveVmId = vmOptions.some(([id]) => id === vmId) ? vmId : (vmOptions[0]?.[0] ?? 1);
  const disks = storage.disks;
  const activeDisk = disks.find((d) => d.id === selectedDiskId) ?? disks[0];
  const poolUsedPct =
    storage.pool.totalCapacityGiB > 0
      ? (storage.pool.usedPoolGiB / storage.pool.totalCapacityGiB) * 100
      : 0;

  const chartData = disks.map((d) => ({
    name: d.name.length > 14 ? d.name.slice(0, 14) : d.name,
    iops: Math.round(d.lastIops),
    latencyUs: Number(d.avgLatencyUs.toFixed(1)),
  }));

  return (
    <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
      <LabPageHeader
        title="I/O & Storage Virtualization"
        code="LAB-07 // STORAGE I/O"
        subtitle="Experiment with virtual block queues, Virtio vring coalescing, IOMMU DMA transfers, pool capacity bounds, thin vs. thick provisioning, and QCOW2 snapshot trees."
        badge="SIMULATED · BLOCK & IOMMU"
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
                const res = await api.configureStoragePool({ reset: true });
                engineStore.applySnapshot(res.state);
              })
            }
          >
            Reset Storage Pool
          </button>
        }
      />

      {tab === 'concepts' ? (
        <ConceptSectionGrid
          title="How Hypervisors Virtualize Storage & DMA"
          subtitle="Trap-and-emulate device overhead vs. paravirtualized queues and hardware IOMMU protection."
          items={[
            {
              badge: '01 // EMULATED IDE',
              title: 'Legacy PIO / Trap-and-Emulate',
              body: 'Every sector register read/write causes a VM Exit into QEMU/hypervisor emulation. Expect ~12 VM Exits per request, high latency (~420+ us), and low IOPS.',
            },
            {
              badge: '02 // VIRTIO-BLK',
              title: 'Paravirtualized vring Queues',
              body: 'The guest places multiple scatter-gather descriptors into shared guest-memory ring buffers and rings one doorbell—amortizing VM exits across an entire batch of DMA operations.',
            },
            {
              badge: '03 // VFIO / NVME',
              title: 'Direct Passthrough & IOMMU',
              body: 'With VT-d / AMD-Vi IOMMU remapping, DMA writes flow directly between NVMe device and assigned guest physical frames with zero hypervisor exits.',
            },
            {
              badge: '04 // POOL INVARIANT',
              title: 'Thick Guarantee vs. Thin Expansion',
              body: 'Thick disks reserve full virtualSizeGiB upfront. Thin disks start small and grow on writes, strictly capped by StorageManager against exceeding physical pool capacity.',
            },
          ]}
        />
      ) : tab === 'advanced' ? (
        <div className="vs-stack">
          <div className="vs-card">
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Block I/O Transaction &amp; Interrupt Log</div>
                <div className="vs-card-sub">Latest {storage.ioHistory.length} block operations</div>
              </div>
            </div>
            <div className="table-scroll">
              <table className="vs-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Disk</th>
                    <th>Op</th>
                    <th>I/O Path</th>
                    <th>Queue</th>
                    <th>IRQs</th>
                    <th>VM Exits</th>
                    <th>Latency</th>
                    <th>IOPS</th>
                  </tr>
                </thead>
                <tbody>
                  {storage.ioHistory
                    .slice()
                    .reverse()
                    .map((rec) => (
                      <tr key={rec.id}>
                        <td className="mono">#{rec.id}</td>
                        <td className="mono">Disk #{rec.diskId} (VM {rec.vmId})</td>
                        <td>{rec.op} {rec.sizeKiB} KiB</td>
                        <td>
                          <span className="vs-pill vs-pill-cyan">{rec.ioPath}</span>
                        </td>
                        <td className="mono">QD {rec.queueDepth}</td>
                        <td className="mono">{rec.interruptsGenerated}</td>
                        <td className="mono">{rec.vmExitsTriggered}</td>
                        <td className="mono">{rec.latencyUs.toFixed(1)} us</td>
                        <td className="mono">{rec.iops.toLocaleString()}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="vs-stack">
          {/* KPI Strip */}
          <div className="vs-grid-auto">
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">PHYSICAL STORAGE POOL</div>
              <div className="vs-kpi-value">
                {storage.pool.usedPoolGiB} / {storage.pool.totalCapacityGiB} GiB
              </div>
              <div className="vs-kpi-sub">
                {poolUsedPct.toFixed(1)}% used · Virtual overcommit {storage.pool.overcommitRatio.toFixed(2)}x
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8 }}>
                <input
                  type="number"
                  min={Math.max(10, Math.ceil(storage.pool.usedPoolGiB))}
                  max={10000}
                  aria-label="Pool capacity GiB"
                  className="vs-input"
                  style={{ width: 92, padding: '3px 6px', fontSize: 11.5 }}
                  value={poolCapacityInput}
                  onChange={(e) => setPoolCapacityInput(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="vs-btn vs-btn-ghost"
                  style={{ fontSize: 11, padding: '4px 8px' }}
                  disabled={busy || poolCapacityInput <= 0}
                  onClick={() =>
                    runAction(async () => {
                      const res = await api.configureStoragePool({ totalCapacityGiB: poolCapacityInput });
                      engineStore.applySnapshot(res.state);
                    })
                  }
                >
                  Resize Pool (GiB)
                </button>
              </div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">AGGREGATE IOPS</div>
              <div className="vs-kpi-value" style={{ color: 'var(--cyan)' }}>
                {Math.round(storage.metrics.aggregateIops).toLocaleString()}
              </div>
              <div className="vs-kpi-sub">
                {storage.metrics.totalReadOps} reads · {storage.metrics.totalWriteOps} writes
              </div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">AVG I/O LATENCY</div>
              <div className="vs-kpi-value" style={{ color: 'var(--brand)' }}>
                {storage.metrics.averageLatencyUs.toFixed(1)} us
              </div>
              <div className="vs-kpi-sub">
                DMA transfers: {storage.metrics.totalDmaTransfers}
              </div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">INTERRUPTS / VM EXITS</div>
              <div className="vs-kpi-value">
                {storage.metrics.totalInterrupts} / {storage.metrics.totalVmExitsForIo}
              </div>
              <div className="vs-kpi-sub">
                Active snapshots: {storage.snapshots.length}
              </div>
            </div>
          </div>

          <div className="vs-grid-2">
            {/* Left: Disks Inventory + Snapshot Chain + Benchmark Chart */}
            <div className="vs-stack">
              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Virtual Block Devices ({disks.length})</div>
                    <div className="vs-card-sub">Click any disk row to inspect and dispatch I/O bursts</div>
                  </div>
                </div>
                <div className="table-scroll">
                  <table className="vs-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>VM / Host</th>
                        <th>Format · Prov</th>
                        <th>Backend</th>
                        <th>Allocated / Virt</th>
                        <th>IOPS · Latency</th>
                      </tr>
                    </thead>
                    <tbody>
                      {disks.map((d) => (
                        <tr
                          key={d.id}
                          onClick={() => setSelectedDiskId(d.id)}
                          style={{
                            cursor: 'pointer',
                            background:
                              activeDisk?.id === d.id ? 'rgba(109, 40, 217, 0.08)' : undefined,
                          }}
                        >
                          <td>
                            <strong>{d.name}</strong>
                            <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                              QD {d.queueDepth} · {d.iommuDmaEnabled ? 'IOMMU ON' : 'No IOMMU'} · {d.snapshotCount} snaps
                            </div>
                          </td>
                          <td className="mono">
                            VM {d.vmId} · H{d.hostId}
                          </td>
                          <td>
                            {d.format} · {d.provisioning}
                          </td>
                          <td>
                            <span
                              className={`vs-pill ${
                                d.ioBackend === 'PASSTHROUGH_NVME'
                                  ? 'vs-pill-emerald'
                                  : d.ioBackend === 'PARAVIRT_VIRTIO'
                                    ? 'vs-pill-cyan'
                                    : 'vs-pill-amber'
                              }`}
                            >
                              {d.ioBackend}
                            </span>
                          </td>
                          <td className="mono">
                            {d.allocatedGiB} / {d.virtualSizeGiB} GiB
                          </td>
                          <td className="mono">
                            {Math.round(d.lastIops).toLocaleString()} · {d.avgLatencyUs.toFixed(1)} us
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {chartData.length > 0 && (
                <div className="vs-card">
                  <div className="vs-card-header">
                    <div>
                      <div className="vs-card-title">Per-Disk Throughput Comparison (IOPS)</div>
                      <div className="vs-card-sub">Virtio-blk &amp; NVMe Passthrough vs. Emulated IDE</div>
                    </div>
                  </div>
                  <div style={{ height: 210, width: '100%' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                        <XAxis dataKey="name" stroke="var(--text-dim)" />
                        <YAxis stroke="var(--text-dim)" />
                        <Tooltip />
                        <Bar dataKey="iops" name="IOPS" fill="#635596" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* CoW Snapshot Tree List */}
              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Copy-on-Write Snapshot Chain ({storage.snapshots.length})</div>
                    <div className="vs-card-sub">Immutable backing layers with incremental block deltas</div>
                  </div>
                </div>
                {storage.snapshots.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>
                    No QCOW2 snapshots created yet. Create one from the right panel to start a chain.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {storage.snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: 'var(--panel-2)',
                          borderLeft: '3px solid var(--brand)',
                          fontSize: 12,
                        }}
                      >
                        <div>
                          <strong>Snap #{snap.id}: {snap.label}</strong> (Disk #{snap.diskId})
                          <span style={{ color: 'var(--text-dim)', marginLeft: 8 }}>
                            {snap.parentSnapshotId ? `↳ Child of Snap #${snap.parentSnapshotId}` : '↳ Base snapshot'}
                          </span>
                        </div>
                        <span className="vs-pill">+{snap.deltaGiB} GiB · t={snap.createdTick}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Dispatch I/O & Backend Switcher + Create Disk + Snapshot */}
            <div className="vs-stack">
              {activeDisk && (
                <div className="vs-card">
                  <div className="vs-card-header">
                    <div>
                      <div className="vs-card-title">I/O Path &amp; Queue Simulator ({activeDisk.name})</div>
                      <div className="vs-card-sub">
                        Switch driver architecture &amp; measure interrupts vs. VM Exits
                      </div>
                    </div>
                  </div>

                  <div className="vs-form-grid">
                    <label className="vs-field">
                      <ParamHint
                        label="Active Block Backend"
                        unit="mode"
                        hint="Emulated IDE traps every register access via VM Exit; Virtio-blk uses shared vrings; NVMe Passthrough uses VFIO + IOMMU DMA bypass."
                      />
                      <select
                        className="vs-input"
                        value={activeDisk.ioBackend}
                        onChange={(e) =>
                          runAction(async () => {
                            const nextBackend = e.target.value as IoBackendMode;
                            const res = await api.updateStorageDiskBackend(activeDisk.id, {
                              ioBackend: nextBackend,
                              queueDepth: activeDisk.queueDepth,
                              iommuDmaEnabled: nextBackend !== 'EMULATED_IDE',
                            });
                            engineStore.applySnapshot(res.state);
                          })
                        }
                      >
                        <option value="EMULATED_IDE">Emulated IDE (High VM Exits)</option>
                        <option value="PARAVIRT_VIRTIO">Paravirt Virtio-blk (vring)</option>
                        <option value="PASSTHROUGH_NVME">NVMe Passthrough (VFIO + IOMMU)</option>
                      </select>
                    </label>

                    <label className="vs-field">
                      <ParamHint
                        label="I/O Block Size"
                        unit="KiB"
                        hint="Larger transfers increase throughput per op but raise serialization latency."
                      />
                      <select
                        className="vs-input"
                        value={ioSizeKiB}
                        onChange={(e) => setIoSizeKiB(Number(e.target.value))}
                      >
                        <option value={4}>4 KiB (Random Page)</option>
                        <option value={16}>16 KiB (DB Page)</option>
                        <option value={64}>64 KiB (Sequential)</option>
                        <option value={256}>256 KiB (Stripe Burst)</option>
                      </select>
                    </label>

                    <label className="vs-field">
                      <ParamHint
                        label={`Queue Depth (Disk #${activeDisk.id})`}
                        unit="1..128"
                        hint="Maximum concurrent in-flight block requests submitted to the virtual controller."
                      />
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          type="number"
                          min={1}
                          max={128}
                          className="vs-input"
                          value={queueDepthInput}
                          onChange={(e) => setQueueDepthInput(Number(e.target.value))}
                          style={{ width: 84 }}
                        />
                        <button
                          type="button"
                          className="vs-btn vs-btn-secondary"
                          disabled={busy}
                          onClick={() => {
                            if (!Number.isFinite(queueDepthInput) || queueDepthInput < 1 || queueDepthInput > 128) {
                              setStorageValidation('Queue depth must be between 1 and 128.');
                              return;
                            }
                            setStorageValidation(null);
                            runAction(async () => {
                              const res = await api.updateStorageDiskBackend(activeDisk.id, {
                                ioBackend: activeDisk.ioBackend,
                                queueDepth: Math.round(queueDepthInput),
                                iommuDmaEnabled: activeDisk.ioBackend !== 'EMULATED_IDE',
                              });
                              engineStore.applySnapshot(res.state);
                            });
                          }}
                        >
                          Apply QD
                        </button>
                      </div>
                    </label>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                    <button
                      type="button"
                      className="vs-btn vs-btn-primary"
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          const res = await api.submitStorageIo({
                            diskId: activeDisk.id,
                            write: false,
                            sizeKiB: ioSizeKiB,
                            batchOps: 8,
                          });
                          engineStore.applySnapshot(res.state);
                        })
                      }
                    >
                      Submit Read Batch (8x)
                    </button>
                    <button
                      type="button"
                      className="vs-btn vs-btn-secondary"
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          const res = await api.submitStorageIo({
                            diskId: activeDisk.id,
                            write: true,
                            sizeKiB: ioSizeKiB,
                            batchOps: 8,
                          });
                          engineStore.applySnapshot(res.state);
                        })
                      }
                    >
                      Submit Write Batch (Thin Grow)
                    </button>
                  </div>

                  <div
                    style={{
                      marginTop: 12,
                      padding: 10,
                      borderRadius: 8,
                      border: '1px solid var(--line)',
                      background: 'var(--panel-2)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--cyan)', marginBottom: 8 }}>
                      CUSTOM MIXED WORKLOAD GENERATOR
                    </div>
                    <div className="vs-form-grid">
                      <label className="vs-field">
                        <ParamHint
                          label={`Read Ratio (${readRatioPct}% R / ${100 - readRatioPct}% W)`}
                          unit="%"
                          hint="Percentage of batch ops issued as reads vs thin-growing writes."
                        />
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={readRatioPct}
                          onChange={(e) => setReadRatioPct(Number(e.target.value))}
                        />
                      </label>
                      <label className="vs-field">
                        <ParamHint
                          label="Custom Transfer Size"
                          unit="1..4096 KiB"
                          hint="Exact I/O transfer payload size submitted to StorageManager::submitIo."
                        />
                        <input
                          type="number"
                          min={1}
                          max={4096}
                          className="vs-input"
                          value={customSizeKiB}
                          onChange={(e) => setCustomSizeKiB(Number(e.target.value))}
                        />
                      </label>
                      <label className="vs-field">
                        <ParamHint
                          label="Batch Count"
                          unit="1..128 ops"
                          hint="Number of mixed read/write I/O operations executed in this burst."
                        />
                        <input
                          type="number"
                          min={1}
                          max={128}
                          className="vs-input"
                          value={batchOps}
                          onChange={(e) => setBatchOps(Number(e.target.value))}
                        />
                      </label>
                      <label className="vs-field" style={{ display: 'flex', alignItems: 'center', gap: 6, paddingTop: 16 }}>
                        <input
                          type="checkbox"
                          checked={sequential}
                          onChange={(e) => setSequential(e.target.checked)}
                        />
                        Sequential Access Stream (lower seek/latency)
                      </label>
                    </div>
                    {storageValidation && (
                      <div style={{ fontSize: 11, color: '#fb7185', marginTop: 6 }}>{storageValidation}</div>
                    )}
                    <div style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="vs-btn vs-btn-primary"
                        disabled={busy}
                        onClick={() => {
                          if (
                            !Number.isFinite(customSizeKiB) ||
                            customSizeKiB < 1 ||
                            customSizeKiB > 4096 ||
                            !Number.isFinite(batchOps) ||
                            batchOps < 1 ||
                            batchOps > 128 ||
                            readRatioPct < 0 ||
                            readRatioPct > 100
                          ) {
                            setStorageValidation(
                              'Enter transfer size 1..4096 KiB, batch 1..128 ops, and read ratio 0..100%.'
                            );
                            return;
                          }
                          setStorageValidation(null);
                          runAction(async () => {
                            const res = await api.submitStorageIo({
                              diskId: activeDisk.id,
                              sizeKiB: Math.round(customSizeKiB),
                              batchOps: Math.round(batchOps),
                              readRatioPct: Math.round(readRatioPct),
                              sequential,
                            });
                            engineStore.applySnapshot(res.state);
                          });
                        }}
                      >
                        Run Custom Mixed Workload
                      </button>
                    </div>
                  </div>

                  <InsightBanner
                    title="Block I/O Path & Queuing Insight"
                    tone={activeDisk.ioBackend === 'EMULATED_IDE' ? 'warn' : 'good'}
                    badges={[
                      activeDisk.ioBackend,
                      `QD=${activeDisk.queueDepth}`,
                      sequential ? 'SEQUENTIAL' : 'RANDOM',
                      `${readRatioPct}% READ`,
                    ]}
                    summary={
                      activeDisk.ioBackend === 'EMULATED_IDE'
                        ? `Emulated IDE traps register I/O through QEMU/hypervisor exits (QD=${activeDisk.queueDepth}), inflating latency and CPU overhead. Switch to PARAVIRT_VIRTIO or PASSTHROUGH_NVME with deeper queues to compare.`
                        : activeDisk.ioBackend === 'PARAVIRT_VIRTIO'
                          ? `Paravirt Virtio-blk batches descriptors in guest-host vrings (QD=${activeDisk.queueDepth}), sharply lowering VM Exits vs IDE. Sequential streams reduce latency (~28%) and boost effective IOPS.`
                          : `NVMe Passthrough maps hardware queues directly via VFIO + IOMMU DMA (QD=${activeDisk.queueDepth}), bypassing software emulation for peak IOPS and lowest tail latency.`
                    }
                  />

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                    <input
                      className="vs-input"
                      value={snapLabel}
                      onChange={(e) => setSnapLabel(e.target.value)}
                      placeholder="Snapshot label"
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="vs-btn vs-btn-ghost"
                      disabled={busy || !snapLabel.trim()}
                      onClick={() =>
                        runAction(async () => {
                          const res = await api.createStorageSnapshot({
                            diskId: activeDisk.id,
                            label: snapLabel.trim(),
                          });
                          engineStore.applySnapshot(res.state);
                        })
                      }
                    >
                      Take CoW Snapshot
                    </button>
                  </div>
                </div>
              )}

              {/* Create New Virtual Disk */}
              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Provision Virtual Disk</div>
                    <div className="vs-card-sub">Enforces hard physical pool capacity limits</div>
                  </div>
                </div>
                <div className="vs-form-grid">
                  <label className="vs-field">
                    Disk Name
                    <input
                      className="vs-input"
                      value={diskName}
                      onChange={(e) => setDiskName(e.target.value)}
                    />
                  </label>
                  <label className="vs-field">
                    Attach VM
                    <select
                      className="vs-input"
                      value={effectiveVmId}
                      onChange={(e) => setVmId(Number(e.target.value))}
                    >
                      {vmOptions.map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="vs-field">
                    Provisioning
                    <select
                      className="vs-input"
                      value={provisioning}
                      onChange={(e) => setProvisioning(e.target.value as DiskProvisioningMode)}
                    >
                      <option value="THIN">Thin (Demand Allocated)</option>
                      <option value="THICK">Thick (Pre-Reserved Pool)</option>
                    </select>
                  </label>
                  <label className="vs-field">
                    Image Format
                    <select
                      className="vs-input"
                      value={format}
                      onChange={(e) => setFormat(e.target.value as StorageFormat)}
                    >
                      <option value="QCOW2">QCOW2 (CoW Snapshots)</option>
                      <option value="RAW">RAW (Minimal Metadata)</option>
                    </select>
                  </label>
                  <label className="vs-field">
                    Virtual Size (GiB)
                    <input
                      type="number"
                      min={1}
                      className="vs-input"
                      value={virtualSizeGiB}
                      onChange={(e) => setVirtualSizeGiB(Number(e.target.value))}
                    />
                  </label>
                  <label className="vs-field">
                    Initial Alloc (GiB)
                    <input
                      type="number"
                      min={1}
                      className="vs-input"
                      disabled={provisioning === 'THICK'}
                      value={provisioning === 'THICK' ? virtualSizeGiB : initialAllocatedGiB}
                      onChange={(e) => setInitialAllocatedGiB(Number(e.target.value))}
                    />
                  </label>
                  <label className="vs-field">
                    I/O Driver Mode
                    <select
                      className="vs-input"
                      value={ioBackend}
                      onChange={(e) => setIoBackend(e.target.value as IoBackendMode)}
                    >
                      <option value="PARAVIRT_VIRTIO">Virtio-blk</option>
                      <option value="PASSTHROUGH_NVME">NVMe Passthrough</option>
                      <option value="EMULATED_IDE">Emulated IDE</option>
                    </select>
                  </label>
                  <label className="vs-field">
                    Queue Depth
                    <input
                      type="number"
                      min={1}
                      max={256}
                      className="vs-input"
                      value={queueDepth}
                      onChange={(e) => setQueueDepth(Number(e.target.value))}
                    />
                  </label>
                </div>
                {createDiskValidation && (
                  <div style={{ fontSize: 11, color: '#fb7185', marginBottom: 6 }}>{createDiskValidation}</div>
                )}
                <button
                  type="button"
                  className="vs-btn vs-btn-primary"
                  disabled={busy || !diskName.trim()}
                  onClick={() => {
                    const neededGiB = provisioning === 'THICK' ? virtualSizeGiB : initialAllocatedGiB;
                    const freePool = snapshot.storage?.pool.freePoolGiB;
                    if (!Number.isFinite(virtualSizeGiB) || virtualSizeGiB < 1 || virtualSizeGiB > 4096) {
                      const msg = 'Virtual disk size must be between 1 and 4096 GiB.';
                      setCreateDiskValidation(msg);
                      engineStore.reportError('STORAGE_CAPACITY', msg);
                      return;
                    }
                    if (initialAllocatedGiB < 0 || initialAllocatedGiB > virtualSizeGiB) {
                      const msg = 'Initial allocation cannot exceed virtual disk capacity.';
                      setCreateDiskValidation(msg);
                      engineStore.reportError('STORAGE_CAPACITY', msg);
                      return;
                    }
                    if (freePool !== undefined && neededGiB > freePool) {
                      const msg = `Requested ${neededGiB} GiB exceeds free storage pool (${freePool.toFixed(1)} GiB). Resize the pool or reduce initial allocation.`;
                      setCreateDiskValidation(msg);
                      engineStore.reportError('STORAGE_CAPACITY', msg);
                      return;
                    }
                    setCreateDiskValidation(null);
                    runAction(async () => {
                      const vmHost = snapshot.vms.find((v) => v.id === effectiveVmId)?.hostId ?? (snapshot.hosts[0]?.id ?? 1);
                      const res = await api.createStorageDisk({
                        name: diskName.trim(),
                        vmId: effectiveVmId,
                        hostId: vmHost,
                        format,
                        provisioning,
                        ioBackend,
                        virtualSizeGiB,
                        initialAllocatedGiB: provisioning === 'THICK' ? virtualSizeGiB : initialAllocatedGiB,
                        queueDepth,
                        iommuDmaEnabled: ioBackend !== 'EMULATED_IDE',
                      });
                      setSelectedDiskId(res.diskId);
                      engineStore.applySnapshot(res.state);
                    });
                  }}
                >
                  Create Virtual Disk
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
