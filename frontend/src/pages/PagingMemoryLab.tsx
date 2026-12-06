import { useEffect, useMemo, useState } from 'react';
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
  KsmScanResult,
  PageReplacementAlgorithm,
  PagingComparisonReport,
  PagingState,
} from '../api/types';
import { engineStore, useEngine } from '../state/engineStore';

const TRACE_PRESETS: Array<{ label: string; sequence: string; note: string }> = [
  {
    label: 'Belady Reference String',
    sequence: '1,2,3,4,1,2,5,1,2,3,4,5',
    note: 'Classic textbook sequence demonstrating FIFO vs. LRU vs. OPT vs. Clock fault differences.',
  },
  {
    label: 'Working-Set Thrashing',
    sequence: '10,11,12,13,14,15,10,11,12,13,14,15',
    note: '6-page working set cycling over smaller VM quota to trigger working-set thrashing alert.',
  },
  {
    label: 'Temporal Reuse Loop',
    sequence: '2,3,2,3,4,2,3,4,2,5,2,3',
    note: 'Hot working-set pages kept resident by Clock R-bit & LRU ordering.',
  },
];

function parseSequence(raw: string): number[] {
  return raw
    .split(/[,\s]+/)
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
}

export function PagingMemoryLab() {
  const link = useEngine((s) => s.link);
  const snapshot = useEngine((s) => s.snapshot);
  const paging: PagingState | undefined = snapshot?.paging;

  const [tab, setTab] = useState<EduSectionTab>('lab');
  const [vmId, setVmId] = useState<number>(1);
  const [vpnInput, setVpnInput] = useState<number>(4);
  const [contentHashInput, setContentHashInput] = useState<string>('');
  const [balloonDelta, setBalloonDelta] = useState<number>(2);
  const [traceInput, setTraceInput] = useState<string>(TRACE_PRESETS[0]?.sequence ?? '1,2,3,4,1,2,5');
  const [includeWrites, setIncludeWrites] = useState<boolean>(true);
  const [ksmBanner, setKsmBanner] = useState<KsmScanResult | null>(null);
  const [cmpReport, setCmpReport] = useState<PagingComparisonReport | null>(null);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    setKsmBanner(null);
    setCmpReport(null);
  }, [snapshot?.epoch]);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    engineStore.clearError();
    try {
      await fn();
    } catch (err) {
      const msg = err instanceof ApiError ? `${err.code}: ${err.message}` : String(err);
      engineStore.reportError('PAGING_ERROR', msg);
    } finally {
      setBusy(false);
    }
  };

  const vmOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const vm of snapshot?.vms ?? []) {
      map.set(vm.id, `VM #${vm.id} · ${vm.name} (${vm.ramMiB} MiB)`);
    }
    for (const q of paging?.quotas ?? []) {
      if (!map.has(q.vmId)) {
        map.set(q.vmId, `VM #${q.vmId} (Paging Quota ${q.effectiveLimit} frames)`);
      }
    }
    if (map.size === 0) map.set(1, 'VM #1 (Default)');
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [snapshot?.vms, paging?.quotas]);

  if (!snapshot || !paging) {
    return (
      <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
        <LabPageHeader
          title="Paging & Frame Management"
          code="LAB-03 // PAGING"
          subtitle="Explore demand paging, physical frame ownership, FIFO / LRU / OPT / Clock replacement policies, working-set thrashing, KSM deduplication, ballooning, and Copy-on-Write."
          badge={`ENGINE ${link.toUpperCase()}`}
        />
        <EngineOfflineNotice link={link} detail="Connect live engine to step frame replacement & ballooning" />
        <ConceptSectionGrid
          items={[
            {
              badge: '01 // ALGORITHMS',
              title: 'FIFO, LRU, OPT & Clock',
              body: 'Compare theoretical optimal lookahead (OPT) against hardware-feasible Clock second-chance sweeps (R-bit) and LRU.',
            },
            {
              badge: '02 // THRASHING',
              title: 'Working Set & Pressure',
              body: 'When a VM working set exceeds its effective frame limit after balloon inflation, fault rate spikes cleanly.',
            },
            {
              badge: '03 // DEDUPLICATION',
              title: 'KSM & Copy-on-Write',
              body: 'Merge identical guest frames into shared read-only frames and observe CoW private allocation + TLB shootdown on write.',
            },
          ]}
        />
      </div>
    );
  }

  const effectiveVmId = vmOptions.some(([id]) => id === vmId) ? vmId : (vmOptions[0]?.[0] ?? 1);
  const activeQuota = paging.quotas.find((q) => q.vmId === effectiveVmId) ?? paging.quotas[0];
  const quotaFrameOptions = Array.from(
    new Set(
      [2, 4, 6, 8, 12, 16, 24, 32, activeQuota?.maxFrames ?? 8]
        .filter((n) => n >= 1 && n <= Math.max(paging.config.frameCount, activeQuota?.maxFrames ?? 8)),
    ),
  ).sort((a, b) => a - b);
  const comparison = cmpReport ?? paging.lastComparison;
  const cmpChartData = (comparison?.runs ?? []).map((r) => ({
    algorithm: r.algorithm,
    faults: r.pageFaults,
    hits: r.hits,
    hitPct: Number((r.hitRatio * 100).toFixed(1)),
  }));

  return (
    <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
      <LabPageHeader
        title="Paging & Frame Management"
        code="LAB-03 // PAGING"
        subtitle="Simulate physical frame allocation, FIFO/LRU/OPT/Clock page replacement, working-set thrashing, balloon driver reclamation, KSM deduplication, and Copy-on-Write faults."
        badge="SIMULATED · C++17 PAGING"
        showTabs
        activeTab={tab}
        onTabChange={setTab}
        actions={
          <>
            <button
              type="button"
              className="vs-btn vs-btn-primary"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const res = await api.runKsmScan();
                  setKsmBanner(res.ksmResult);
                  engineStore.applySnapshot(res.state);
                })
              }
            >
              Run KSM Scan
            </button>
            <button
              type="button"
              className="vs-btn vs-btn-secondary"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const res = await api.configurePaging({ reset: true });
                  setKsmBanner(null);
                  setCmpReport(null);
                  engineStore.applySnapshot(res.state);
                })
              }
            >
              Reset Paging Pool
            </button>
          </>
        }
      />

      {tab === 'concepts' ? (
        <ConceptSectionGrid
          title="Demand Paging & Hypervisor Memory Reclamation"
          subtitle="Core host frame management concepts simulated deterministically by PagingManager."
          items={[
            {
              badge: '01 // CLOCK SWEEP',
              title: 'Clock / Second-Chance Algorithm',
              body: 'Instead of maintaining exact LRU timestamps, the Clock hand sweeps circularly across physical frames: R=1 pages get cleared (second chance); the first R=0 frame is evicted.',
            },
            {
              badge: '02 // BALLOONING',
              title: 'Virtio-Balloon Memory Reclaim',
              body: 'A guest balloon driver allocates guest-pinned pages inside the VM, lowering its effective physical frame limit so the hypervisor safely frees host DRAM for busy neighbors.',
            },
            {
              badge: '03 // KSM & COW',
              title: 'Kernel Same-Page Merging & CoW',
              body: 'Identical clean pages across VMs hash-merge into one shared physical frame (refCount >= 2). Any subsequent write faults to Copy-on-Write, allocates a private page, and shoots down stale TLB entries.',
            },
            {
              badge: '04 // FRAGMENTATION',
              title: 'Internal vs. External Fragmentation',
              body: 'Larger pages increase internal slack (unused tail bytes inside allocated pages), while non-contiguous frame freeing creates external free holes in contiguous allocation pools.',
            },
          ]}
        />
      ) : tab === 'advanced' ? (
        <div className="vs-stack">
          <div className="vs-card">
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Step-by-Step Page Replacement &amp; Fault Trace</div>
                <div className="vs-card-sub">Latest {paging.history.length} deterministic frame events</div>
              </div>
              <span className="vs-pill vs-pill-violet">CLOCK HAND #{paging.clockHand}</span>
            </div>
            <div className="table-scroll">
              <table className="vs-table">
                <thead>
                  <tr>
                    <th>Step</th>
                    <th>VM / VPN</th>
                    <th>Op</th>
                    <th>Action</th>
                    <th>Frame</th>
                    <th>Evicted</th>
                    <th>R / D Writeback</th>
                    <th>Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {paging.history
                    .slice()
                    .reverse()
                    .slice(0, 32)
                    .map((s) => (
                      <tr key={s.stepIndex}>
                        <td className="mono">#{s.stepIndex}</td>
                        <td className="mono">
                          VM {s.vmId} · VPN {s.vpn}
                        </td>
                        <td>{s.write ? 'WRITE' : 'READ'}</td>
                        <td>
                          <span
                            className={`vs-pill ${
                              s.hit
                                ? 'vs-pill-emerald'
                                : s.cowBreak
                                  ? 'vs-pill-amber'
                                  : 'vs-pill-rose'
                            }`}
                          >
                            {s.action}
                          </span>
                        </td>
                        <td className="mono">#{s.frameNumber}</td>
                        <td className="mono">
                          {s.evictedVpn !== null ? `VM${s.evictedVmId}:${s.evictedVpn}` : '—'}
                        </td>
                        <td>{s.dirtyWriteback ? 'DIRTY → SWAP' : 'Clean'}</td>
                        <td style={{ fontSize: 12, color: 'var(--text-dim)' }}>{s.explanation}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="vs-card">
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Simulated Swap Backing Store</div>
                <div className="vs-card-sub">Pages evicted from resident physical frames</div>
              </div>
              <span className="vs-pill vs-pill-amber">{paging.swapSlots.length} SWAPPED</span>
            </div>
            <div className="table-scroll">
              <table className="vs-table">
                <thead>
                  <tr>
                    <th>VM</th>
                    <th>VPN</th>
                    <th>Dirty Flag</th>
                    <th>Writebacks</th>
                    <th>Last Swapped Tick</th>
                  </tr>
                </thead>
                <tbody>
                  {paging.swapSlots.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-faint)' }}>
                        No pages currently paged out to swap backing store.
                      </td>
                    </tr>
                  ) : (
                    paging.swapSlots.map((slot) => (
                      <tr key={`${slot.vmId}-${slot.vpn}`}>
                        <td className="mono">VM {slot.vmId}</td>
                        <td className="mono">VPN {slot.vpn}</td>
                        <td>{slot.dirty ? 'DIRTY' : 'CLEAN'}</td>
                        <td className="mono">{slot.writebackCount}</td>
                        <td className="mono">t={slot.lastSwappedTick}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="vs-stack">
          {ksmBanner && (
            <div
              className="vs-card"
              style={{
                padding: '12px 16px',
                borderLeft: '4px solid var(--brand)',
                background: 'rgba(109, 40, 217, 0.08)',
              }}
            >
              <strong style={{ fontSize: 13 }}>KSM Deduplication Scan Complete: </strong>
              <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>{ksmBanner.detail}</span>
            </div>
          )}

          {/* KPI Strip */}
          <div className="vs-grid-auto">
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">PAGE HIT RATIO</div>
              <div className="vs-kpi-value" style={{ color: 'var(--st-running)' }}>
                {(paging.metrics.hitRatio * 100).toFixed(1)}%
              </div>
              <div className="vs-kpi-sub">
                {paging.metrics.pageHits} hits · {paging.metrics.pageFaults} faults ({paging.metrics.swapIns} swap-in)
              </div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">PHYSICAL FRAME POOL</div>
              <div className="vs-kpi-value">
                {paging.metrics.usedFrames}/{paging.config.frameCount}
              </div>
              <div className="vs-kpi-sub">
                {paging.metrics.freeFrames} free · {paging.metrics.sharedFrames} shared CoW/KSM
              </div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">WORKING SET &amp; THRASHING</div>
              <div
                className="vs-kpi-value"
                style={{
                  color: paging.metrics.thrashingDetected ? 'var(--st-overloaded)' : 'var(--st-running)',
                }}
              >
                {paging.metrics.thrashingDetected ? 'THRASHING' : 'STABLE'}
              </div>
              <div className="vs-kpi-sub">
                WS size={paging.metrics.workingSetSize} · CoW faults={paging.metrics.cowFaults}
              </div>
            </div>
            <div className="vs-card" style={{ padding: '14px 16px' }}>
              <div className="vs-kpi-label">FRAGMENTATION (INT / EXT)</div>
              <div className="vs-kpi-value" style={{ color: 'var(--brand)' }}>
                {paging.metrics.internalFragmentationPct.toFixed(1)}% /{' '}
                {paging.metrics.externalFragmentationPct.toFixed(1)}%
              </div>
              <div className="vs-kpi-sub">
                Page={paging.config.pageSizeKiB} KiB · KSM saved={paging.metrics.ksmFramesSaved} frames
              </div>
            </div>
          </div>

          {/* Physical Frame Pool Grid + Controls */}
          <div className="vs-grid-2">
            <div className="vs-card">
              <div className="vs-card-header">
                <div>
                  <div className="vs-card-title">Physical Host Frame Pool ({paging.frames.length} Frames)</div>
                  <div className="vs-card-sub">
                    Gold border marks active Clock hand (#{paging.clockHand}) · R=Referenced · D=Dirty
                  </div>
                </div>
                <span className="vs-pill vs-pill-violet">{paging.config.algorithm}</span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
                  gap: 8,
                }}
              >
                {paging.frames.map((frame) => {
                  const isHand = frame.frameNumber === paging.clockHand;
                  return (
                    <div
                      key={frame.frameNumber}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: isHand
                          ? '2px solid var(--st-waiting)'
                          : frame.cowShared
                            ? '1px solid var(--brand)'
                            : '1px solid var(--line)',
                        background: !frame.occupied
                          ? 'var(--panel-2)'
                          : frame.dirty
                            ? 'rgba(225, 29, 72, 0.08)'
                            : frame.cowShared
                              ? 'rgba(109, 40, 217, 0.09)'
                              : 'rgba(5, 150, 105, 0.08)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10 }}>
                        <strong className="mono">#{frame.frameNumber}</strong>
                        <span style={{ color: isHand ? 'var(--st-waiting)' : 'var(--text-faint)' }}>
                          {isHand ? 'CLK ◀' : frame.occupied ? `VM ${frame.ownerVmId}` : 'FREE'}
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                        {frame.occupied ? `VPN ${frame.vpn}` : '—'}
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', fontSize: 10 }}>
                        {frame.occupied && (
                          <>
                            <span className="vs-pill">{frame.referenced ? 'R:1' : 'R:0'}</span>
                            <span className="vs-pill">{frame.dirty ? 'D:1' : 'D:0'}</span>
                            {frame.cowShared && (
                              <span className="vs-pill vs-pill-violet">CoW x{frame.refCount}</span>
                            )}
                            {frame.hugePage && <span className="vs-pill vs-pill-cyan">2M</span>}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Interactive Controls */}
            <div className="vs-stack">
              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Replacement Policy &amp; Frame Geometry</div>
                    <div className="vs-card-sub">Configure physical frames, replacement algorithm &amp; page size</div>
                  </div>
                </div>
                <div className="vs-form-grid">
                  <label className="vs-field">
                    <ParamHint label="Replacement Policy" hint="Determines which resident frame is evicted when host pool or VM quota is full" />
                    <select
                      className="vs-input"
                      value={paging.config.algorithm}
                      onChange={(e) =>
                        runAction(async () => {
                          const res = await api.configurePaging({
                            algorithm: e.target.value as PageReplacementAlgorithm,
                          });
                          engineStore.applySnapshot(res.state);
                        })
                      }
                    >
                      <option value="CLOCK">CLOCK (Second-Chance)</option>
                      <option value="LRU">LRU (Least Recently Used)</option>
                      <option value="FIFO">FIFO (First-In First-Out)</option>
                      <option value="OPT">OPT (Belady Lookahead)</option>
                    </select>
                  </label>

                  <label className="vs-field">
                    <ParamHint label="Physical Frames" unit="4–64" hint="Total physical memory frames in simulated host pool" />
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        type="range"
                        min={4}
                        max={64}
                        step={1}
                        aria-label="Physical Frames slider"
                        value={paging.config.frameCount}
                        onChange={(e) =>
                          runAction(async () => {
                            const res = await api.configurePaging({ frameCount: Number(e.target.value) });
                            engineStore.applySnapshot(res.state);
                          })
                        }
                        style={{ flex: 1 }}
                      />
                      <input
                        type="number"
                        min={4}
                        max={128}
                        aria-label="Physical Frames"
                        className="vs-input mono"
                        style={{ width: 58 }}
                        value={paging.config.frameCount}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (v >= 4 && v <= 128) {
                            runAction(async () => {
                              const res = await api.configurePaging({ frameCount: v });
                              engineStore.applySnapshot(res.state);
                            });
                          }
                        }}
                      />
                    </div>
                  </label>

                  <label className="vs-field">
                    <ParamHint label="Page Size" hint="Page frame granularity affecting internal fragmentation and 2 MiB huge-page packing" />
                    <select
                      className="vs-input"
                      value={paging.config.pageSizeKiB}
                      onChange={(e) =>
                        runAction(async () => {
                          const size = Number(e.target.value);
                          const res = await api.configurePaging({
                            pageSizeKiB: size,
                            hugePagesEnabled: size === 2048,
                          });
                          engineStore.applySnapshot(res.state);
                        })
                      }
                    >
                      <option value={4}>4 KiB Standard</option>
                      <option value={16}>16 KiB Medium</option>
                      <option value={64}>64 KiB Large</option>
                      <option value={2048}>2 MiB Huge Pages</option>
                    </select>
                  </label>

                  <label className="vs-field">
                    <ParamHint label="Working-Set Window" unit="2–64" hint="Sliding reference count W used to measure active pages and detect thrashing" />
                    <input
                      type="number"
                      min={2}
                      max={64}
                      aria-label="Working-Set Window"
                      className="vs-input mono"
                      value={paging.config.workingSetWindow}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v >= 2 && v <= 64) {
                          runAction(async () => {
                            const res = await api.configurePaging({ workingSetWindow: v });
                            engineStore.applySnapshot(res.state);
                          });
                        }
                      }}
                    />
                  </label>

                  <label className="vs-field">
                    <ParamHint label="Avg Object Size" unit="Bytes" hint="Allocation size used to compute internal slack fragmentation inside each page" />
                    <input
                      type="number"
                      min={256}
                      max={65536}
                      step={256}
                      aria-label="Avg Object Size"
                      className="vs-input mono"
                      value={paging.config.avgObjectBytes}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v >= 256 && v <= 65536) {
                          runAction(async () => {
                            const res = await api.configurePaging({ avgObjectBytes: v });
                            engineStore.applySnapshot(res.state);
                          });
                        }
                      }}
                    />
                  </label>

                  <label className="vs-field" style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
                    <input
                      type="checkbox"
                      checked={paging.config.ksmAutoEnabled}
                      onChange={(e) =>
                        runAction(async () => {
                          const res = await api.configurePaging({ ksmAutoEnabled: e.target.checked });
                          engineStore.applySnapshot(res.state);
                        })
                      }
                    />
                    <ParamHint label="KSM Auto-Deduplicate" hint="Automatically allow Kernel Same-Page Merging across identical guest page hashes" />
                  </label>
                </div>
              </div>

              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Reference Trace &amp; Single-Step Simulator</div>
                    <div className="vs-card-sub">Step pages live or benchmark all 4 algorithms together</div>
                  </div>
                </div>

                <div className="vs-form-grid">
                  <label className="vs-field">
                    Target VM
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
                    <ParamHint label="Single VPN Access" hint="Virtual page number for step-by-step Read/Write testing" />
                    <input
                      type="number"
                      min={0}
                      className="vs-input"
                      value={vpnInput}
                      onChange={(e) => setVpnInput(Math.max(0, Number(e.target.value)))}
                    />
                  </label>

                  <label className="vs-field">
                    <ParamHint label="Content Hash (Optional)" unit="KSM" hint="Set identical hashes on pages in two VMs (e.g. 777) then click Run KSM Scan to deduplicate them!" />
                    <input
                      className="vs-input mono"
                      value={contentHashInput}
                      onChange={(e) => setContentHashInput(e.target.value.replace(/[^\da-fA-Fx]/g, ''))}
                      placeholder="auto or e.g. 777"
                    />
                  </label>

                  <label className="vs-field" style={{ gridColumn: '1 / -1' }}>
                    <ParamHint label="VPN Reference Sequence" unit="CSV integers >= 0" hint="Comma- or space-separated page reference string executed step by step" />
                    <input
                      className="vs-input mono"
                      value={traceInput}
                      onChange={(e) => setTraceInput(e.target.value)}
                      placeholder="1,2,3,4,1,2,5"
                    />
                  </label>
                </div>

                {validationMsg && (
                  <div className="err" style={{ marginTop: 4 }}>
                    <strong>VALIDATION:</strong>
                    <span>{validationMsg}</span>
                    <button type="button" onClick={() => setValidationMsg(null)}>Dismiss</button>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={includeWrites}
                      onChange={(e) => setIncludeWrites(e.target.checked)}
                    />
                    Periodic dirty writes &amp; CoW breaks
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="vs-btn vs-btn-primary"
                    disabled={busy}
                    onClick={() => {
                      const seq = parseSequence(traceInput);
                      if (seq.length === 0) {
                        setValidationMsg('Enter at least one non-negative integer VPN in the sequence (e.g. 1,2,3,4).');
                        return;
                      }
                      setValidationMsg(null);
                      runAction(async () => {
                        const res = await api.runPagingTrace({
                          vmId: effectiveVmId,
                          sequence: seq,
                          includeWrites,
                        });
                        engineStore.applySnapshot(res.state);
                      });
                    }}
                  >
                    Run Trace
                  </button>
                  <button
                    type="button"
                    className="vs-btn vs-btn-secondary"
                    disabled={busy}
                    onClick={() => {
                      const seq = parseSequence(traceInput);
                      if (seq.length === 0) {
                        setValidationMsg('Enter at least one non-negative integer VPN to benchmark FIFO/LRU/OPT/Clock.');
                        return;
                      }
                      setValidationMsg(null);
                      runAction(async () => {
                        const res = await api.comparePagingAlgorithms({ vmId: effectiveVmId, sequence: seq });
                        setCmpReport(res.report);
                        engineStore.applySnapshot(res.state);
                      });
                    }}
                  >
                    Compare 4 Algorithms
                  </button>
                  <button
                    type="button"
                    className="vs-btn vs-btn-ghost"
                    disabled={busy}
                    onClick={() =>
                      runAction(async () => {
                        const hashNum = contentHashInput.trim() ? Number(contentHashInput.trim()) : undefined;
                        const res = await api.accessPagingPage({
                          vmId: effectiveVmId,
                          vpn: vpnInput,
                          write: false,
                          contentHash: Number.isFinite(hashNum) ? hashNum : undefined,
                        });
                        engineStore.applySnapshot(res.state);
                      })
                    }
                  >
                    Read VPN {vpnInput}
                  </button>
                  <button
                    type="button"
                    className="vs-btn vs-btn-ghost"
                    disabled={busy}
                    onClick={() =>
                      runAction(async () => {
                        const hashNum = contentHashInput.trim() ? Number(contentHashInput.trim()) : undefined;
                        const res = await api.accessPagingPage({
                          vmId: effectiveVmId,
                          vpn: vpnInput,
                          write: true,
                          contentHash: Number.isFinite(hashNum) ? hashNum : undefined,
                        });
                        engineStore.applySnapshot(res.state);
                      })
                    }
                  >
                    Write VPN {vpnInput} (Dirty / CoW)
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {TRACE_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="vs-btn vs-btn-ghost"
                      title={p.note}
                      style={{ fontSize: 11.5, padding: '4px 9px' }}
                      onClick={() => setTraceInput(p.sequence)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Ballooning & Per-VM Quota Control */}
              <div className="vs-card">
                <div className="vs-card-header">
                  <div>
                    <div className="vs-card-title">Ballooning &amp; Per-VM Quota (VM {activeQuota?.vmId ?? effectiveVmId})</div>
                    <div className="vs-card-sub">
                      Resident: {activeQuota?.residentFrames ?? 0} / Effective limit:{' '}
                      {activeQuota?.effectiveLimit ?? 4} frames · Balloon:{' '}
                      {activeQuota?.balloonInflatedFrames ?? 0}
                    </div>
                  </div>
                  <span
                    className={`vs-pill ${
                      activeQuota?.thrashingDetected ? 'vs-pill-rose' : 'vs-pill-emerald'
                    }`}
                  >
                    {(activeQuota?.pressurePct ?? 0).toFixed(0)}% PRESSURE
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="vs-btn vs-btn-secondary"
                    disabled={busy}
                    onClick={() =>
                      runAction(async () => {
                        const res = await api.adjustPagingBalloon({ vmId: effectiveVmId, deltaFrames: 1 });
                        engineStore.applySnapshot(res.state);
                      })
                    }
                  >
                    Inflate Balloon (+1 Reclaim)
                  </button>
                  <button
                    type="button"
                    className="vs-btn vs-btn-ghost"
                    disabled={busy || (activeQuota?.balloonInflatedFrames ?? 0) === 0}
                    onClick={() =>
                      runAction(async () => {
                        const res = await api.adjustPagingBalloon({ vmId: effectiveVmId, deltaFrames: -1 });
                        engineStore.applySnapshot(res.state);
                      })
                    }
                  >
                    Deflate Balloon (-1)
                  </button>
                  <select
                    className="vs-input"
                    value={activeQuota?.maxFrames ?? 8}
                    onChange={(e) =>
                      runAction(async () => {
                        const res = await api.configurePagingQuota({
                          vmId: effectiveVmId,
                          maxFrames: Number(e.target.value),
                        });
                        engineStore.applySnapshot(res.state);
                      })
                    }
                  >
                    {quotaFrameOptions.map((n) => (
                      <option key={n} value={n}>
                        Quota: {n} Frames
                      </option>
                    ))}
                  </select>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="number"
                      min={-16}
                      max={16}
                      aria-label="Custom Balloon Delta"
                      className="vs-input mono"
                      style={{ width: 64 }}
                      value={balloonDelta}
                      onChange={(e) => setBalloonDelta(Number(e.target.value))}
                    />
                    <button
                      type="button"
                      className="vs-btn vs-btn-ghost"
                      disabled={busy || balloonDelta === 0}
                      onClick={() =>
                        runAction(async () => {
                          const res = await api.adjustPagingBalloon({
                            vmId: effectiveVmId,
                            deltaFrames: balloonDelta,
                          });
                          engineStore.applySnapshot(res.state);
                        })
                      }
                    >
                      Apply Balloon Delta
                    </button>
                  </span>
                </div>
              </div>
            </div>
          </div>

          <InsightBanner
            title="Frame Pressure & Replacement Behavior Diagnosis"
            tone={paging.metrics.thrashingDetected ? 'warn' : paging.metrics.hitRatio >= 0.5 ? 'good' : 'info'}
            badges={[
              `Policy: ${paging.config.algorithm}`,
              `WS=${paging.metrics.workingSetSize} / Limit=${activeQuota?.effectiveLimit ?? 4}`,
              `Swap Used=${paging.metrics.swapUsed}`,
            ]}
            summary={
              paging.metrics.thrashingDetected
                ? `Thrashing detected on VM #${activeQuota?.vmId ?? effectiveVmId}: active working set (${paging.metrics.workingSetSize} pages) exceeds effective resident limit (${activeQuota?.effectiveLimit ?? 4} frames). Deflate balloon or raise VM frame quota to recover hit rate.`
                : `Running ${paging.config.algorithm} across ${paging.config.frameCount} host frames (${paging.config.pageSizeKiB} KiB pages) yielded ${(paging.metrics.hitRatio * 100).toFixed(1)}% hits and ${paging.metrics.evictions} evictions (${paging.metrics.dirtyWritebacks} dirty writebacks).`
            }
          />

          {/* 4-Algorithm Comparison Chart */}
          {comparison && cmpChartData.length > 0 && (
            <div className="vs-card">
              <div className="vs-card-header">
                <div>
                  <div className="vs-card-title">
                    Page Replacement Benchmark (FIFO vs. LRU vs. OPT vs. Clock)
                  </div>
                  <div className="vs-card-sub">{comparison.summary}</div>
                </div>
                <span className="vs-pill vs-pill-violet">OPT LOWER BOUND VERIFIED</span>
              </div>
              <div style={{ height: 220, width: '100%' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cmpChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                    <XAxis dataKey="algorithm" stroke="var(--text-dim)" />
                    <YAxis stroke="var(--text-dim)" />
                    <Tooltip />
                    <Bar dataKey="faults" name="Page Faults" fill="#e11d48" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="hits" name="Page Hits" fill="#059669" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
