import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line, OrbitControls, PerspectiveCamera, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { api, ApiError } from '../api/rest';
import type {
  MemoryAccessType,
  MemoryExperimentReport,
  MemoryState,
  PageTableDto,
  Snapshot,
  TranslationResult,
} from '../api/types';
import { ADAPTIVE_DPR, BoxEdge, dampScalar, Html } from '../components/three/threeUtils';
import {
  ConceptSectionGrid,
  EngineOfflineNotice,
  InsightBanner,
  LabPageHeader,
  ParamHint,
  type EduSectionTab,
} from '../components/ui/LabScaffold';
import { useEngine } from '../state/engineStore';

interface Props {
  snapshot: Snapshot | null;
  onSnapshot: (s: Snapshot) => void;
  onError: (msg: string | null) => void;
  onReplayTransition?: () => void;
}

const MEMORY_EXPERIMENTS: Array<{ id: string; num: string; title: string; subtitle: string }> = [
  {
    id: 'basic_translation',
    num: 'EXP 01',
    title: 'Basic 2D Address Translation',
    subtitle: 'GVA decomposition -> Guest Page Table -> GPA -> EPT/SLAT -> HPA',
  },
  {
    id: 'tlb_hit_vs_miss',
    num: 'EXP 02',
    title: 'TLB Hit vs. TLB Miss',
    subtitle: 'Cold page-walk latency vs. 3 ns cached TLB lookup',
  },
  {
    id: 'lru_replacement',
    num: 'EXP 03',
    title: 'LRU Replacement Policy',
    subtitle: 'Deterministic Least Recently Used eviction in a 4-slot TLB',
  },
  {
    id: 'page_table_traversal',
    num: 'EXP 04',
    title: '4-Level Page-Table Traversal',
    subtitle: 'Hierarchical L4 -> L3 -> L2 -> L1 + EPT walk across VMs',
  },
  {
    id: 'page_fault_invalid',
    num: 'EXP 05',
    title: 'Invalid Address & Page Faults',
    subtitle: 'Permission fault, not-present fault & EPT violation traps',
  },
  {
    id: 'access_patterns',
    num: 'EXP 06',
    title: 'Memory Access Patterns',
    subtitle: 'Sequential spatial locality vs. cyclic working-set reuse',
  },
  {
    id: 'tlb_capacity_comparison',
    num: 'EXP 07',
    title: 'TLB Capacity Comparison',
    subtitle: 'Benchmark 2 vs. 4 vs. 8 vs. 16 TLB slots on identical trace',
  },
  {
    id: 'huge_pages_vs_4kb',
    num: 'EXP 08',
    title: '4 KiB vs. 2 MiB Huge Pages',
    subtitle: 'Collapse 32 KiB working set into 1 huge-page TLB entry & skip L1 walk',
  },
];

function fmtHex(val: number | null | undefined, digits = 8): string {
  if (val === null || val === undefined) return '—';
  return '0x' + Math.max(0, Math.floor(val)).toString(16).toUpperCase().padStart(digits, '0');
}

function TranslationPipeline3D({
  memory,
  activeVmPageTable,
  activeTranslation,
}: {
  memory: MemoryState;
  activeVmPageTable?: PageTableDto;
  activeTranslation: TranslationResult | null;
}) {
  const pulseRef = useRef(0);
  const packetRef = useRef<THREE.Mesh>(null);

  const isFault = activeTranslation?.pageFault ?? false;
  const isHit = activeTranslation?.tlbHit ?? false;
  const beamColor = isFault ? '#f43f5e' : isHit ? '#10b981' : '#38bdf8';

  const pathwayPoints = useMemo<[number, number, number][]>(() => {
    if (!activeTranslation) {
      return [
        [-6.2, 1.2, 0],
        [-2.3, 1.8, 0],
        [1.8, 1.2, 0],
        [5.8, 1.2, 0],
      ];
    }
    if (activeTranslation.tlbHit) {
      // Fast path: GVA -> TLB Cache -> HPA Frame
      return [
        [-6.2, 1.2, 0],
        [-2.2, 2.55, 0],
        [5.8, 1.2, 0],
      ];
    }
    if (activeTranslation.pageFault) {
      // Fault path: GVA -> TLB Miss -> Guest PT / EPT Fault Trap
      return [
        [-6.2, 1.2, 0],
        [-2.2, 0.2, 0],
        [1.8, 0.2, 0],
      ];
    }
    // Full 2D walk path: GVA -> Guest Page Table -> GPA / EPT -> HPA Frame
    return [
      [-6.2, 1.2, 0],
      [-2.2, 0.2, 0],
      [1.8, 0.2, 0],
      [5.8, 1.2, 0],
    ];
  }, [activeTranslation]);

  useFrame((_, dt) => {
    pulseRef.current = (pulseRef.current + dt * 0.65) % 1;
    if (packetRef.current && pathwayPoints.length >= 2) {
      const segs = pathwayPoints.length - 1;
      const scaled = pulseRef.current * segs;
      const idx = Math.min(segs - 1, Math.floor(scaled));
      const t = scaled - idx;
      const a = pathwayPoints[idx];
      const b = pathwayPoints[idx + 1];
      if (a && b) {
        packetRef.current.position.set(
          dampScalar(a[0], b[0], 1, t),
          dampScalar(a[1], b[1], 1, t),
          dampScalar(a[2], b[2], 1, t),
        );
      }
    }
  });

  const tlbSlots = memory.tlb.entries.slice(0, 8);
  const guestEntries =
    activeVmPageTable?.guestEntries.slice(0, 8) ??
    memory.pageTables[0]?.guestEntries.slice(0, 8) ??
    [];

  return (
    <group>
      <PerspectiveCamera makeDefault position={[0, 5.2, 12.6]} fov={40} />
      <OrbitControls
        enablePan={false}
        minPolarAngle={0.35}
        maxPolarAngle={1.38}
        minDistance={8.5}
        maxDistance={17}
      />

      <ambientLight intensity={0.7} />
      <directionalLight position={[8, 14, 10]} intensity={1.35} color="#bae6fd" />
      <pointLight position={[-5, 4, 4]} intensity={1.1} color="#38bdf8" />
      <pointLight position={[5, 4, 4]} intensity={1.1} color={isFault ? '#f43f5e' : '#a855f7'} />

      <gridHelper args={[20, 24, '#1e3a8a', '#0f172a']} position={[0, -1.65, 0]} />

      {/* Stage 1: Guest Virtual Address (GVA) Node */}
      <group position={[-6.2, 1.2, 0]}>
        <RoundedBox args={[2.5, 1.9, 1.4]} radius={0.08} smoothness={3}>
          <meshStandardMaterial color="#0c192c" metalness={0.65} roughness={0.28} />
        </RoundedBox>
        <BoxEdge args={[2.52, 1.92, 1.42]} color="#38bdf8" opacity={0.75} />
        <Html position={[0, 1.35, 0]} center distanceFactor={11}>
          <div className="vs-3d-tag vs-3d-tag-cyan">
            <div className="vs-3d-tag-title">1 · GVA (GUEST VIRTUAL)</div>
            <div className="vs-3d-tag-sub">
              {activeTranslation ? fmtHex(activeTranslation.gva) : 'READY'}
            </div>
            <div className="vs-3d-tag-meta">
              VPN {activeTranslation ? fmtHex(activeTranslation.vpn, 5) : '—'} · OFF{' '}
              {activeTranslation ? fmtHex(activeTranslation.offset, 3) : '—'}
            </div>
          </div>
        </Html>
      </group>

      {/* Stage 2A (Upper): TLB Cache Array */}
      <group position={[-2.2, 2.55, 0]}>
        <RoundedBox args={[3.1, 1.35, 1.6]} radius={0.08} smoothness={3}>
          <meshStandardMaterial color="#0b2239" metalness={0.65} roughness={0.25} />
        </RoundedBox>
        <BoxEdge
          args={[3.12, 1.37, 1.62]}
          color={isHit ? '#10b981' : '#38bdf8'}
          opacity={isHit ? 0.95 : 0.55}
        />
        {tlbSlots.map((slot, i) => {
          const col = (i % 4) - 1.5;
          const row = i < 4 ? 0.24 : -0.24;
          const activeSlot = activeTranslation?.tlbSlot === slot.slotIndex;
          const c = !slot.valid
            ? '#1e293b'
            : activeSlot
              ? isHit
                ? '#10b981'
                : '#38bdf8'
              : '#0ea5e9';
          return (
            <mesh key={slot.slotIndex} position={[col * 0.66, row, 0.82]}>
              <boxGeometry args={[0.54, 0.34, 0.08]} />
              <meshStandardMaterial color={c} emissive={c} emissiveIntensity={activeSlot ? 0.85 : 0.25} />
            </mesh>
          );
        })}
        <Html position={[0, 1.05, 0]} center distanceFactor={11}>
          <div className={`vs-3d-tag ${isHit ? 'vs-3d-tag-emerald' : 'vs-3d-tag-cyan'}`}>
            <div className="vs-3d-tag-title">
              TLB CACHE ({memory.tlb.occupancy}/{memory.tlb.capacity} LRU)
            </div>
            <div className="vs-3d-tag-sub">
              {isHit
                ? `TLB HIT · SLOT #${activeTranslation?.tlbSlot ?? 0}`
                : 'TLB MISS -> WALK PAGE TABLES'}
            </div>
          </div>
        </Html>
      </group>

      {/* Stage 2B (Lower): Multi-Level Guest Page Table */}
      <group position={[-2.2, 0.0, 0]}>
        <RoundedBox args={[3.1, 1.85, 1.6]} radius={0.08} smoothness={3}>
          <meshStandardMaterial color="#111827" metalness={0.6} roughness={0.3} />
        </RoundedBox>
        <BoxEdge
          args={[3.12, 1.87, 1.62]}
          color={isFault && !activeTranslation?.eptViolation ? '#f43f5e' : '#818cf8'}
          opacity={0.75}
        />
        {guestEntries.map((pte, i) => {
          const y = 0.62 - i * 0.18;
          const isTarget = activeTranslation?.vpn === pte.vpn;
          const col = !pte.valid ? '#ef4444' : isTarget ? '#38bdf8' : '#4f46e5';
          return (
            <mesh key={pte.vpn} position={[0, y, 0.82]}>
              <boxGeometry args={[2.6, 0.12, 0.06]} />
              <meshStandardMaterial color={col} emissive={col} emissiveIntensity={isTarget ? 0.8 : 0.2} />
            </mesh>
          );
        })}
        <Html position={[0, -1.32, 0]} center distanceFactor={11}>
          <div className="vs-3d-tag vs-3d-tag-purple">
            <div className="vs-3d-tag-title">
              2 · GUEST PAGE TABLE ({memory.config.pageTableLevels}-LEVEL)
            </div>
            <div className="vs-3d-tag-sub">
              GPA: {activeTranslation?.gpa != null ? fmtHex(activeTranslation.gpa) : 'UNRESOLVED'}
            </div>
          </div>
        </Html>
      </group>

      {/* Stage 3: Second-Level EPT / NPT (SLAT) */}
      <group position={[1.8, 0.2, 0]}>
        <RoundedBox args={[2.8, 2.1, 1.6]} radius={0.08} smoothness={3}>
          <meshStandardMaterial color="#131c31" metalness={0.65} roughness={0.28} />
        </RoundedBox>
        <BoxEdge
          args={[2.82, 2.12, 1.62]}
          color={activeTranslation?.eptViolation ? '#f43f5e' : '#a855f7'}
          opacity={0.8}
        />
        <Html position={[0, 1.42, 0]} center distanceFactor={11}>
          <div className="vs-3d-tag vs-3d-tag-purple">
            <div className="vs-3d-tag-title">3 · EPT / NPT (SLAT)</div>
            <div className="vs-3d-tag-sub">
              GPFN {activeTranslation?.gpfn != null ? fmtHex(activeTranslation.gpfn, 4) : '—'} → HPFN{' '}
              {activeTranslation?.hpfn != null ? fmtHex(activeTranslation.hpfn, 4) : '—'}
            </div>
          </div>
        </Html>
      </group>

      {/* Stage 4: Host Physical Memory (HPA) */}
      <group position={[5.8, 1.2, 0]}>
        <RoundedBox args={[2.6, 2.3, 1.6]} radius={0.08} smoothness={3}>
          <meshStandardMaterial color="#0b1d2e" metalness={0.7} roughness={0.25} />
        </RoundedBox>
        <BoxEdge
          args={[2.62, 2.32, 1.62]}
          color={isFault ? '#f43f5e' : '#10b981'}
          opacity={0.85}
        />
        <Html position={[0, 1.52, 0]} center distanceFactor={11}>
          <div className={`vs-3d-tag ${isFault ? 'vs-3d-tag-rose' : 'vs-3d-tag-emerald'}`}>
            <div className="vs-3d-tag-title">4 · HOST PHYSICAL (HPA)</div>
            <div className="vs-3d-tag-sub">
              {isFault
                ? `FAULT: ${activeTranslation?.faultReason ?? 'TRAP'}`
                : activeTranslation?.hpa != null
                  ? fmtHex(activeTranslation.hpa)
                  : 'READY (SELECT GVA)'}
            </div>
            <div className="vs-3d-tag-meta">
              Latency: {activeTranslation ? `${activeTranslation.latencyNs} ns` : '—'}
            </div>
          </div>
        </Html>
      </group>

      {/* Translation Pathway Beam & Traveling Packet */}
      <Line points={pathwayPoints} color={beamColor} lineWidth={3} transparent opacity={0.88} />
      <mesh ref={packetRef} position={pathwayPoints[0]}>
        <sphereGeometry args={[0.18, 16, 16]} />
        <meshStandardMaterial color={beamColor} emissive={beamColor} emissiveIntensity={1.6} />
      </mesh>
    </group>
  );
}

export function MemoryVirtualizationLab({
  snapshot,
  onSnapshot,
  onError,
  onReplayTransition,
}: Props) {
  const link = useEngine((s) => s.link);
  const memory: MemoryState | undefined = snapshot?.memory;

  const [vmId, setVmId] = useState<number>(1);
  const [activeTab, setActiveTab] = useState<EduSectionTab>('lab');
  const [gvaInput, setGvaInput] = useState<string>('0x00002348');
  const [accessType, setAccessType] = useState<MemoryAccessType>('READ');
  const [selectedTranslation, setSelectedTranslation] = useState<TranslationResult | null>(null);
  const [latestReport, setLatestReport] = useState<MemoryExperimentReport | null>(null);
  const [busy, setBusy] = useState(false);

  // Page mapping editor state (Guest PTE + Independent EPT/SLAT permissions)
  const [mapVpn, setMapVpn] = useState<number>(12);
  const [mapGpfn, setMapGpfn] = useState<number>(28);
  const [mapHpfn, setMapHpfn] = useState<number>(280);
  const [mapValid, setMapValid] = useState<boolean>(true);
  const [mapEptValid, setMapEptValid] = useState<boolean>(true);
  const [mapRead, setMapRead] = useState<boolean>(true);
  const [mapWrite, setMapWrite] = useState<boolean>(true);
  const [mapExecute, setMapExecute] = useState<boolean>(false);
  const [mapEptRead, setMapEptRead] = useState<boolean>(true);
  const [mapEptWrite, setMapEptWrite] = useState<boolean>(true);
  const [mapEptExecute, setMapEptExecute] = useState<boolean>(true);

  // Batch GVA trace & validation
  const [traceGvas, setTraceGvas] = useState<string>('0x00002348, 0x00003100, 0x00002348');
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedTranslation(null);
    setLatestReport(null);
  }, [snapshot?.epoch]);

  const vmOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const vm of snapshot?.vms ?? []) {
      map.set(vm.id, `VM #${vm.id} · ${vm.name} (${vm.ramMiB} MiB)`);
    }
    for (const pt of memory?.pageTables ?? []) {
      if (!map.has(pt.vmId)) {
        map.set(pt.vmId, `VM #${pt.vmId} (Page Table Context)`);
      }
    }
    if (map.size === 0) {
      map.set(1, 'VM #1 (Default Context)');
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [snapshot?.vms, memory?.pageTables]);

  if (!snapshot || !memory) {
    return (
      <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
        <LabPageHeader
          title="Memory Virtualization & 2D Address Translation"
          code="LAB-02 // MMU & EPT"
          subtitle="Explore GVA → Guest Page Table → GPA → Second-Level EPT/NPT → HPA translation, 2 MiB huge pages, LRU TLB caching, and selective TLB shootdowns."
          badge={`ENGINE ${link.toUpperCase()}`}
        />
        <EngineOfflineNotice
          link={link}
          detail="Connect live engine to inspect 2D page tables, TLB slots, and MMU walk latencies"
        />
        <ConceptSectionGrid
          items={[
            {
              badge: '01 // GUEST VIRTUAL',
              title: 'GVA Decomposition & Guest Page Tables',
              body: 'A Guest Virtual Address splits into level indices (L4..L1) plus a byte offset. Without a TLB hit, the guest MMU walks each page directory level to yield a Guest Physical Address (GPA).',
            },
            {
              badge: '02 // SLAT / EPT',
              title: 'Second-Level Translation (EPT / NPT)',
              body: 'A guest page-table walk requires translating each guest intermediate pointer through Extended Page Tables (EPT) into a Host Physical Address (HPA) before host DRAM is touched.',
            },
            {
              badge: '03 // SHOOTDOWNS',
              title: 'TLB Shootdowns & Coherence',
              body: 'Whenever VM migration, Copy-on-Write breaks, or page table edits unmap a GVPN, cached TLB entries must be invalidated so stale HPFNs are never reused.',
            },
          ]}
        />
      </div>
    );
  }

  const effectiveVmId = vmOptions.some(([id]) => id === vmId) ? vmId : (vmOptions[0]?.[0] ?? 1);

  const activeTranslation: TranslationResult | null =
    selectedTranslation ??
    (memory.history.length > 0 ? (memory.history[memory.history.length - 1] ?? null) : null);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    onError(null);
    try {
      await fn();
    } catch (e) {
      onError(e instanceof ApiError ? `${e.code}: ${e.message}` : String(e));
    } finally {
      setBusy(false);
    }
  };

  const presetGva = (vpn: number, off: number) =>
    fmtHex(vpn * memory.config.pageSizeBytes + (off % Math.max(1, memory.config.pageSizeBytes)));

  const parseGvaToken = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const val = /^0x/i.test(trimmed) ? Number.parseInt(trimmed, 16) : Number.parseInt(trimmed, 10);
    return Number.isFinite(val) && val >= 0 ? val : null;
  };

  const handleTranslate = () => {
    const gva = parseGvaToken(gvaInput);
    if (gva === null) {
      setValidationMsg('Enter a valid non-negative decimal or hex GVA (e.g. 0x00002348 or 9032).');
      return;
    }
    setValidationMsg(null);
    return runAction(async () => {
      const res = await api.translateAddress({ vmId: effectiveVmId, gva, accessType });
      setSelectedTranslation(res.translation);
      onSnapshot(res.state);
    });
  };

  const handleRunTrace = () => {
    const tokens = traceGvas
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0 || tokens.length > 128) {
      setValidationMsg('Provide 1 to 128 comma-separated GVAs (hex or decimal).');
      return;
    }
    const parsed: Array<{ gva: number; accessType: MemoryAccessType }> = [];
    for (const tok of tokens) {
      const val = parseGvaToken(tok);
      if (val === null) {
        setValidationMsg(`Invalid GVA token '${tok}' in sequence.`);
        return;
      }
      parsed.push({ gva: val, accessType });
    }
    setValidationMsg(null);
    return runAction(async () => {
      const res = await api.runMemoryTrace({ vmId: effectiveVmId, accesses: parsed });
      if (res.trace.length > 0) setSelectedTranslation(res.trace[res.trace.length - 1] ?? null);
      onSnapshot(res.state);
    });
  };

  const handleExperiment = (expId: string) =>
    runAction(async () => {
      const res = await api.runMemoryExperiment(expId, true);
      setLatestReport(res.report);
      if (res.report.trace.length > 0) {
        setSelectedTranslation(res.report.trace[res.report.trace.length - 1] ?? null);
      }
      onSnapshot(res.state);
    });

  const handleConfigChange = (patch: Partial<MemoryState['config']> & { reset?: boolean }) =>
    runAction(async () => {
      const res = await api.configureMemory(patch);
      if (patch.reset) {
        setSelectedTranslation(null);
        setLatestReport(null);
      }
      onSnapshot(res.state);
    });

  const handleMapPage = () => {
    if (!Number.isInteger(mapVpn) || mapVpn < 0 || !Number.isInteger(mapGpfn) || mapGpfn < 0 || !Number.isInteger(mapHpfn) || mapHpfn < 0) {
      setValidationMsg('VPN, GPFN, and HPFN must be non-negative integers.');
      return;
    }
    setValidationMsg(null);
    return runAction(async () => {
      const res = await api.mapMemoryPage({
        vmId: effectiveVmId,
        vpn: mapVpn,
        gpfn: mapGpfn,
        hpfn: mapHpfn,
        guestValid: mapValid,
        eptValid: mapEptValid,
        read: mapRead,
        write: mapWrite,
        execute: mapExecute,
        eptRead: mapEptRead,
        eptWrite: mapEptWrite,
        eptExecute: mapEptExecute,
      });
      onSnapshot(res.state);
    });
  };

  const activeVmPageTable =
    memory.pageTables.find((pt) => pt.vmId === effectiveVmId) ?? memory.pageTables[0];
  const reportToShow = latestReport ?? memory.lastExperiment;

  return (
    <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
      <LabPageHeader
        title="Memory Virtualization & 2D Address Translation"
        code="LAB-02 // MMU & EPT"
        subtitle="Explore GVA → Guest Page Table → GPA → Second-Level EPT/NPT → HPA translation, 2 MiB huge pages, LRU TLB caching, and selective TLB shootdowns."
        badge="SIMULATED MMU + SLAT"
        showTabs
        activeTab={activeTab}
        onTabChange={setActiveTab}
        actions={
          <>
            {onReplayTransition && (
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                onClick={onReplayTransition}
                title="Replay the Memory Virtualization Lab 3D cinematic intro"
              >
                Replay Lab Intro
              </button>
            )}
            <button
              type="button"
              className="vs-btn vs-btn-secondary"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const res = await api.flushTlb();
                  onSnapshot(res.state);
                })
              }
            >
              Flush TLB ({memory.tlb.occupancy}/{memory.tlb.capacity})
            </button>
            <button
              type="button"
              className="vs-btn vs-btn-secondary"
              disabled={busy}
              onClick={() => handleConfigChange({ reset: true })}
            >
              Reset Memory Lab
            </button>
          </>
        }
      />

      {activeTab === 'concepts' ? (
        <ConceptSectionGrid
          title="Two-Dimensional Virtual Memory Translation"
          subtitle="How Type-1/Type-2 hypervisors virtualize address spaces with nested page tables and TLB acceleration."
          items={[
            {
              badge: '01 // GUEST VIRTUAL',
              title: 'GVA Decomposition & Guest Page Tables',
              body: 'A Guest Virtual Address splits into level indices (L4..L1) plus a byte offset. Without a TLB hit, the guest MMU walks each page directory level to yield a Guest Physical Address (GPA).',
            },
            {
              badge: '02 // SLAT / EPT',
              title: 'Second-Level Translation (EPT / NPT)',
              body: 'A guest page-table walk requires translating each guest intermediate pointer through Extended Page Tables (EPT) into a Host Physical Address (HPA) before host DRAM is touched.',
            },
            {
              badge: '03 // HUGE PAGES',
              title: '2 MiB Huge Pages & TLB Reach',
              body: 'Increasing page size to 2 MiB widens the offset to 21 bits, skips the L1 leaf table walk, and covers 512x more contiguous RAM per TLB slot—slashing miss rates on large buffers.',
            },
            {
              badge: '04 // SHOOTDOWNS',
              title: 'TLB Shootdowns & Coherence',
              body: 'Whenever VM migration, Copy-on-Write breaks, or page reclamation unmaps a GVPN, cached TLB entries must be selectively invalidated via a TLB shootdown so stale HPFNs are never reused.',
            },
          ]}
        />
      ) : activeTab === 'advanced' ? (
        <div className="vs-stack">
          <div className="vs-card" style={{ padding: 16 }}>
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">MMU Hardware Timing &amp; Demand Paging Parameters</div>
                <div className="vs-card-sub">
                  Tune virtual address width, lookup latencies, demand allocation, and per-VM TLB invalidation
                </div>
              </div>
              <button
                type="button"
                className="vs-btn vs-btn-secondary"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await api.flushTlb(effectiveVmId);
                    onSnapshot(res.state);
                  })
                }
              >
                Flush VM #{effectiveVmId} TLB
              </button>
            </div>

            <div className="vs-form-grid" style={{ marginTop: 10 }}>
              <label className="vs-field">
                Virtual Address Width (bits)
                <select
                  className="vs-input"
                  value={memory.config.addressBits}
                  onChange={(e) => handleConfigChange({ addressBits: Number(e.target.value) })}
                >
                  <option value={16}>16-bit (64 KiB Space)</option>
                  <option value={24}>24-bit</option>
                  <option value={32}>32-bit</option>
                  <option value={36}>36-bit</option>
                  <option value={48}>48-bit Canonical</option>
                </select>
              </label>

              <label className="vs-field">
                TLB Hit Latency (ns)
                <input
                  type="number"
                  min={1}
                  max={50}
                  className="vs-input"
                  value={memory.config.tlbHitLatencyNs}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v >= 1 && v <= 50) handleConfigChange({ tlbHitLatencyNs: v });
                  }}
                />
              </label>

              <label className="vs-field">
                Walk Latency / Level (ns)
                <input
                  type="number"
                  min={1}
                  max={200}
                  className="vs-input"
                  value={memory.config.pageWalkLevelLatencyNs}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v >= 1 && v <= 200) handleConfigChange({ pageWalkLevelLatencyNs: v });
                  }}
                />
              </label>

              <label className="vs-field">
                Page Fault Trap Penalty (ns)
                <input
                  type="number"
                  min={10}
                  max={5000}
                  step={10}
                  className="vs-input"
                  value={memory.config.pageFaultPenaltyNs}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v >= 10 && v <= 5000) handleConfigChange({ pageFaultPenaltyNs: v });
                  }}
                />
              </label>

              <label className="vs-field" style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
                <input
                  type="checkbox"
                  checked={memory.config.autoAllocateOnFault}
                  onChange={(e) => handleConfigChange({ autoAllocateOnFault: e.target.checked })}
                />
                Auto-Allocate on Page Fault (Demand Paging)
              </label>
            </div>
          </div>

          <div className="vs-card" style={{ padding: 16 }}>
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Complete Translation Walk Audit Log</div>
                <div className="vs-card-sub">
                  Latest {memory.history.length} deterministic GVA → GPA → HPA lookups (click a row to inspect in 3D)
                </div>
              </div>
              <span className="vs-pill vs-pill-cyan">{memory.history.length} RECORDS</span>
            </div>
            <div className="table-scroll">
              <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>VM</th>
                    <th>Access</th>
                    <th>GVA</th>
                    <th>VPN</th>
                    <th>Outcome</th>
                    <th>HPA</th>
                    <th>Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {memory.history.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-faint)' }}>
                        No address translations recorded yet in this epoch.
                      </td>
                    </tr>
                  ) : (
                    memory.history
                      .slice()
                      .reverse()
                      .map((tr) => (
                        <tr
                          key={tr.id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            setSelectedTranslation(tr);
                            setActiveTab('lab');
                          }}
                        >
                          <td className="mono">#{tr.id}</td>
                          <td className="mono">VM {tr.vmId}</td>
                          <td>{tr.accessType}</td>
                          <td className="mono">{fmtHex(tr.gva)}</td>
                          <td className="mono">{fmtHex(tr.vpn, 5)}</td>
                          <td>
                            <span
                              className={`vs-pill ${
                                tr.pageFault
                                  ? 'vs-pill-rose'
                                  : tr.tlbHit
                                    ? 'vs-pill-emerald'
                                    : 'vs-pill-cyan'
                              }`}
                            >
                              {tr.pageFault ? tr.faultReason || 'FAULT' : tr.tlbHit ? 'TLB HIT' : 'PT WALK'}
                            </span>
                          </td>
                          <td className="mono">{tr.hpa != null ? fmtHex(tr.hpa) : '—'}</td>
                          <td className="mono">{tr.latencyNs} ns</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
      <>

      {/* KPI Summary Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: 12,
          marginBottom: 18,
        }}
      >
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">TOTAL TRANSLATIONS</div>
          <div className="vs-kpi-value">{memory.metrics.totalAccesses}</div>
          <div className="vs-kpi-sub">
            {memory.metrics.pageTableWalks} walks · {memory.metrics.tlbFlushes} flushes
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">TLB HIT RATIO</div>
          <div className="vs-kpi-value" style={{ color: '#10b981' }}>
            {(memory.metrics.tlbHitRatio * 100).toFixed(1)}%
          </div>
          <div className="vs-kpi-sub">
            {memory.metrics.tlbHits} hits · {memory.metrics.tlbMisses} misses
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">AVG TRANSLATION LATENCY</div>
          <div className="vs-kpi-value" style={{ color: '#38bdf8' }}>
            {memory.metrics.averageLatencyNs.toFixed(1)} ns
          </div>
          <div className="vs-kpi-sub">
            Hit: {memory.config.tlbHitLatencyNs + 1} ns · Walk:{' '}
            {memory.config.tlbHitLatencyNs +
              (memory.config.pageTableLevels + 1) * memory.config.pageWalkLevelLatencyNs +
              3}{' '}
            ns
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">PAGE FAULTS &amp; TRAPS</div>
          <div
            className="vs-kpi-value"
            style={{ color: memory.metrics.pageFaults > 0 ? 'var(--st-overloaded)' : 'var(--text)' }}
          >
            {memory.metrics.pageFaults}
          </div>
          <div className="vs-kpi-sub">
            {memory.metrics.permissionFaults} perm · {memory.metrics.eptViolations} EPT violations
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">EVICTIONS &amp; SHOOTDOWNS</div>
          <div className="vs-kpi-value" style={{ color: 'var(--brand)' }}>
            {memory.metrics.tlbEvictions} / {memory.metrics.tlbShootdowns ?? 0}
          </div>
          <div className="vs-kpi-sub">
            TLB {memory.tlb.occupancy}/{memory.tlb.capacity} · {memory.metrics.hugePageHits ?? 0} huge hits
          </div>
        </div>
      </div>

      {/* Main Grid: Unboxed 3D Translation Pipeline + Address Translator & Experiments */}
      <div className="vs-lab-stage-grid" style={{ marginBottom: 20 }}>
        {/* Left: Unboxed 3D Address Translation Viewport + Decomposition */}
        <div className="vs-stack">
          <div className="vs-3d-viewport" style={{ height: 420 }}>
            <div className="vs-3d-viewport-bar">
              <span className="vs-3d-bar-pill">
                3D TWO-DIMENSIONAL ADDRESS TRANSLATION PIPELINE (GVA → GPA → HPA)
              </span>
              {activeTranslation && (
                <span
                  className={`vs-pill ${
                    activeTranslation.pageFault
                      ? 'vs-pill-rose'
                      : activeTranslation.tlbHit
                        ? 'vs-pill-emerald'
                        : 'vs-pill-cyan'
                  }`}
                >
                  {activeTranslation.pageFault
                    ? `PAGE FAULT (${activeTranslation.faultReason})`
                    : activeTranslation.tlbHit
                      ? `TLB HIT · ${activeTranslation.latencyNs} ns`
                      : `TLB MISS · WALK ${activeTranslation.latencyNs} ns`}
                </span>
              )}
            </div>
            <Canvas dpr={ADAPTIVE_DPR}>
              <TranslationPipeline3D
                memory={memory}
                activeVmPageTable={activeVmPageTable}
                activeTranslation={activeTranslation}
              />
            </Canvas>
          </div>

          {/* Virtual Address Decomposition & Step-by-Step Walk Inspector */}
          {activeTranslation && (
            <>
              <InsightBanner
                title="Translation Outcome & Architectural Diagnosis"
                tone={activeTranslation.pageFault ? 'warn' : activeTranslation.tlbHit ? 'good' : 'info'}
                badges={[
                  `${activeTranslation.latencyNs} ns`,
                  activeTranslation.tlbHit ? 'TLB HIT' : activeTranslation.eptViolation ? 'EPT VIOLATION' : activeTranslation.pageFault ? '#PF TRAP' : '2D PT WALK',
                ]}
                summary={
                  activeTranslation.pageFault
                    ? `${activeTranslation.faultReason} — Translation stopped before resolving Host Physical Address. Edit Guest PTE or EPT permissions below to repair mapping, or enable Auto-Allocate on Page Fault in Advanced.`
                    : activeTranslation.tlbHit
                      ? `Cached GVPN ${fmtHex(activeTranslation.vpn, 5)} resolved directly in TLB slot #${activeTranslation.tlbSlot} in ${activeTranslation.latencyNs} ns, bypassing all ${memory.config.pageTableLevels} guest levels + EPT walk.`
                      : `TLB miss triggered a ${memory.config.pageTableLevels}-level Guest Page Table walk + Second-Level EPT lookup (${activeTranslation.latencyNs} ns) and populated TLB slot #${activeTranslation.tlbSlot ?? 0}.`
                }
              />
              <div className="vs-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                  marginBottom: 8,
                  fontSize: 12,
                  color: 'var(--text-dim)',
                }}
              >
                <span>
                  <strong style={{ color: 'var(--text)' }}>Active Translation #{activeTranslation.id}</strong> · VM {activeTranslation.vmId} ·{' '}
                  {activeTranslation.accessType} {fmtHex(activeTranslation.gva)}
                </span>
                <span style={{ color: 'var(--cyan)', fontFamily: 'monospace' }}>
                  VPN={fmtHex(activeTranslation.vpn, 5)} [
                  {activeTranslation.vpnLevelIndices.map((idx, i) => `L${activeTranslation.vpnLevelIndices.length - i}:${idx}`).join(' | ')}
                  ] · Offset={fmtHex(activeTranslation.offset, 3)} ({memory.offsetBits}b)
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {activeTranslation.walkSteps.map((step) => (
                  <div
                    key={step.stepIndex}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 10px',
                      borderRadius: 6,
                      background: step.success
                        ? 'rgba(14, 165, 233, 0.09)'
                        : 'rgba(244, 63, 94, 0.12)',
                      borderLeft: `3px solid ${step.success ? 'var(--cyan)' : 'var(--st-overloaded)'}`,
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <strong style={{ color: step.success ? 'var(--cyan)' : 'var(--st-overloaded)', marginRight: 8 }}>
                        [{step.stage}]
                      </strong>
                      <span style={{ color: 'var(--text)' }}>{step.description}</span>
                    </div>
                    <span style={{ fontFamily: 'monospace', color: 'var(--text-dim)', marginLeft: 12 }}>
                      +{step.latencyNs} ns
                    </span>
                  </div>
                ))}
              </div>
            </div>
            </>
          )}
        </div>

        {/* Right: Manual Address Translator, Architecture Config & 8 Interactive Experiments */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Manual Address Translation Controls */}
          <div className="vs-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
              MANUAL ADDRESS TRANSLATOR &amp; MMU CONFIGURATION
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr 1fr', gap: 10, marginBottom: 10 }}>
              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                Target VM
                <select
                  className="vs-input"
                  value={effectiveVmId}
                  onChange={(e) => setVmId(Number(e.target.value))}
                  style={{ width: '100%', marginTop: 4 }}
                >
                  {vmOptions.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                Guest Virtual Address (Hex/Dec)
                <input
                  className="vs-input"
                  value={gvaInput}
                  onChange={(e) => setGvaInput(e.target.value)}
                  placeholder="0x00002348"
                  style={{ width: '100%', marginTop: 4, fontFamily: 'monospace' }}
                />
              </label>

              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                Access Operation
                <select
                  className="vs-input"
                  value={accessType}
                  onChange={(e) => setAccessType(e.target.value as MemoryAccessType)}
                  style={{ width: '100%', marginTop: 4 }}
                >
                  <option value="READ">READ (R)</option>
                  <option value="WRITE">WRITE (W)</option>
                  <option value="EXECUTE">EXECUTE (X)</option>
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <button
                type="button"
                className="vs-btn vs-btn-primary"
                disabled={busy}
                onClick={handleTranslate}
              >
                Translate GVA → HPA
              </button>
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                disabled={busy}
                onClick={() => setGvaInput(presetGva(0x02, 0x348))}
              >
                VPN 0x02 (Valid RW)
              </button>
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                disabled={busy}
                onClick={() => {
                  setGvaInput(presetGva(0x09, 0x100));
                  setAccessType('WRITE');
                }}
              >
                VPN 0x09 (RO Fault)
              </button>
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                disabled={busy}
                onClick={() => setGvaInput(presetGva(0x0a, 0x200))}
              >
                VPN 0x0A (Not Present)
              </button>
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                disabled={busy}
                onClick={() => setGvaInput(presetGva(0x0b, 0x300))}
              >
                VPN 0x0B (EPT Fault)
              </button>
            </div>

            {validationMsg && (
              <div className="err" style={{ marginBottom: 10 }}>
                <strong>VALIDATION:</strong>
                <span>{validationMsg}</span>
                <button type="button" onClick={() => setValidationMsg(null)}>Dismiss</button>
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, alignItems: 'end', marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: 'var(--text-dim)', flex: 1 }}>
                <ParamHint
                  label="Custom GVA Sequence Trace"
                  unit="hex/dec CSV"
                  hint="Execute up to 128 sequential GVA lookups to test TLB hits, LRU evictions, and fault handling"
                />
                <input
                  className="vs-input mono"
                  value={traceGvas}
                  onChange={(e) => setTraceGvas(e.target.value)}
                  placeholder="0x00002348, 0x00003100, 0x00002348"
                  style={{ width: '100%', marginTop: 4 }}
                />
              </label>
              <button
                type="button"
                className="vs-btn vs-btn-secondary"
                disabled={busy}
                onClick={handleRunTrace}
              >
                Run GVA Trace
              </button>
            </div>

            {/* Architecture Parameters */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 10,
                paddingTop: 10,
                borderTop: '1px solid var(--line)',
              }}
            >
              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                <ParamHint label="Page Size" hint="Bytes per page (determines offset width & 2 MiB huge-page leaf)" />
                <select
                  className="vs-input"
                  value={memory.config.pageSizeBytes}
                  onChange={(e) =>
                    handleConfigChange({
                      pageSizeBytes: Number(e.target.value),
                      hugePagesEnabled: Number(e.target.value) === 2097152,
                    })
                  }
                  style={{ width: '100%', marginTop: 4 }}
                >
                  <option value={4096}>4 KiB (12-bit offset)</option>
                  <option value={16384}>16 KiB (14-bit offset)</option>
                  <option value={65536}>64 KiB (16-bit offset)</option>
                  <option value={2097152}>2 MiB (21-bit Huge Page)</option>
                </select>
              </label>

              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                <ParamHint label="Address Bits" unit="16–48b" hint="Guest virtual address width in bits" />
                <select
                  className="vs-input"
                  value={memory.config.addressBits}
                  onChange={(e) => handleConfigChange({ addressBits: Number(e.target.value) })}
                  style={{ width: '100%', marginTop: 4 }}
                >
                  <option value={16}>16-bit</option>
                  <option value={24}>24-bit</option>
                  <option value={32}>32-bit</option>
                  <option value={36}>36-bit</option>
                  <option value={48}>48-bit</option>
                </select>
              </label>

              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                <ParamHint label="Page Table Levels" unit="1–4" hint="Nested hierarchy depth walked on every TLB miss" />
                <select
                  className="vs-input"
                  value={memory.config.pageTableLevels}
                  onChange={(e) => handleConfigChange({ pageTableLevels: Number(e.target.value) })}
                  style={{ width: '100%', marginTop: 4 }}
                >
                  <option value={1}>1-Level Flat</option>
                  <option value={2}>2-Level Hierarchy</option>
                  <option value={3}>3-Level Hierarchy</option>
                  <option value={4}>4-Level Hierarchy</option>
                </select>
              </label>

              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                <ParamHint label="TLB Capacity" unit="1–64 slots" hint="Number of LRU-managed TLB slots in MMU [1..64]" />
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
                  <input
                    type="range"
                    min={1}
                    max={64}
                    aria-label="TLB Capacity slider"
                    value={memory.config.tlbCapacity}
                    onChange={(e) => handleConfigChange({ tlbCapacity: Number(e.target.value) })}
                    style={{ flex: 1 }}
                  />
                  <input
                    type="number"
                    min={1}
                    max={64}
                    aria-label="TLB Capacity slots"
                    className="vs-input mono"
                    value={memory.config.tlbCapacity}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (v >= 1 && v <= 64) handleConfigChange({ tlbCapacity: v });
                    }}
                    style={{ width: 54 }}
                  />
                </div>
              </label>
            </div>
          </div>

          {/* 8 Built-in Interactive Memory Virtualization Experiments */}
          <div className="vs-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
              8 DETERMINISTIC MEMORY VIRTUALIZATION EXPERIMENTS
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {MEMORY_EXPERIMENTS.map((exp) => {
                const isSelected = reportToShow?.experimentId === exp.id;
                return (
                  <button
                    key={exp.id}
                    type="button"
                    disabled={busy}
                    onClick={() => handleExperiment(exp.id)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      textAlign: 'left',
                      padding: '9px 12px',
                      borderRadius: 8,
                      border: isSelected
                        ? '1px solid var(--brand)'
                        : '1px solid var(--line)',
                      background: isSelected
                        ? 'rgba(109, 40, 217, 0.1)'
                        : 'var(--panel-2)',
                      color: 'var(--text)',
                      cursor: busy ? 'wait' : 'pointer',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>
                        <span style={{ color: 'var(--cyan)', marginRight: 8 }}>{exp.num}</span>
                        {exp.title}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 2 }}>
                        {exp.subtitle}
                      </div>
                    </div>
                    <span className="vs-pill vs-pill-cyan">Run</span>
                  </button>
                );
              })}
            </div>

            {reportToShow && (
              <div
                style={{
                  marginTop: 12,
                  padding: 12,
                  borderRadius: 8,
                  background: 'rgba(16, 185, 129, 0.08)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  fontSize: 12,
                  color: 'var(--text)',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{reportToShow.title}</div>
                <div style={{ color: 'var(--text-dim)', lineHeight: 1.45 }}>{reportToShow.summary}</div>
                {reportToShow.capacityComparison.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                      gap: 8,
                      marginTop: 10,
                    }}
                  >
                    {reportToShow.capacityComparison.map((pt, idx) => (
                      <div
                        key={`${pt.tlbCapacity}-${idx}`}
                        style={{
                          padding: 8,
                          borderRadius: 6,
                          background: 'var(--panel-2)',
                          border: '1px solid var(--line)',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                          {reportToShow.experimentId === 'huge_pages_vs_4kb'
                            ? idx === 0
                              ? '4 KiB Pages'
                              : '2 MiB Huge'
                            : `${pt.tlbCapacity} Slots`}
                        </div>
                        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--cyan)' }}>
                          {(pt.hitRatio * 100).toFixed(1)}%
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>
                          {pt.avgLatencyNs.toFixed(1)} ns avg
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Tables: TLB Slots, Guest + EPT Page Tables & Recent Translation Log */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: 18,
        }}
      >
        {/* TLB Slots Table */}
        <div className="vs-card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
            TRANSLATION LOOKASIDE BUFFER (TLB) — DETERMINISTIC LRU SLOTS
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
              <thead>
                <tr>
                  <th>Slot</th>
                  <th>State</th>
                  <th>VM</th>
                  <th>GVPN</th>
                  <th>GPFN</th>
                  <th>HPFN</th>
                  <th>Perms</th>
                  <th>Hits</th>
                  <th>LRU Seq</th>
                </tr>
              </thead>
              <tbody>
                {memory.tlb.entries.map((e) => (
                  <tr key={e.slotIndex} style={{ opacity: e.valid ? 1 : 0.45 }}>
                    <td>#{e.slotIndex}</td>
                    <td>
                      <span className={`vs-pill ${e.valid ? 'vs-pill-emerald' : ''}`}>
                        {e.valid ? 'VALID' : 'EMPTY'}
                      </span>
                    </td>
                    <td>{e.valid ? `VM ${e.vmId}` : '—'}</td>
                    <td style={{ fontFamily: 'monospace' }}>{e.valid ? fmtHex(e.vpn, 5) : '—'}</td>
                    <td style={{ fontFamily: 'monospace' }}>{e.valid ? fmtHex(e.gpfn, 5) : '—'}</td>
                    <td style={{ fontFamily: 'monospace' }}>{e.valid ? fmtHex(e.hpfn, 5) : '—'}</td>
                    <td style={{ fontFamily: 'monospace' }}>{e.valid ? e.permissions : '---'}</td>
                    <td>{e.valid ? e.hitCount : 0}</td>
                    <td>{e.valid ? e.lruOrder : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Guest Page Table + EPT Mapping Editor */}
        <div className="vs-card" style={{ padding: 16 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
              GUEST PAGE TABLE &amp; SECOND-LEVEL EPT/NPT (VM {activeVmPageTable?.vmId ?? 1})
            </div>
          </div>

          {/* Quick Page Mapping Form */}
          <div
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'flex-end',
              flexWrap: 'wrap',
              marginBottom: 12,
              paddingBottom: 10,
              borderBottom: '1px solid var(--line)',
            }}
          >
            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              VPN
              <input
                type="number"
                className="vs-input"
                value={mapVpn}
                onChange={(e) => setMapVpn(Number(e.target.value))}
                style={{ width: 64, marginLeft: 4 }}
              />
            </label>
            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              GPFN
              <input
                type="number"
                className="vs-input"
                value={mapGpfn}
                onChange={(e) => setMapGpfn(Number(e.target.value))}
                style={{ width: 68, marginLeft: 4 }}
              />
            </label>
            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              HPFN
              <input
                type="number"
                className="vs-input"
                value={mapHpfn}
                onChange={(e) => setMapHpfn(Number(e.target.value))}
                style={{ width: 72, marginLeft: 4 }}
              />
            </label>
            <label style={{ fontSize: 11, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapValid}
                onChange={(e) => setMapValid(e.target.checked)}
              />
              Guest Valid
            </label>
            <label style={{ fontSize: 11, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapEptValid}
                onChange={(e) => setMapEptValid(e.target.checked)}
              />
              EPT Valid
            </label>
            <label style={{ fontSize: 11, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapRead}
                onChange={(e) => setMapRead(e.target.checked)}
              />
              Guest R
            </label>
            <label style={{ fontSize: 11, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapWrite}
                onChange={(e) => setMapWrite(e.target.checked)}
              />
              Guest W
            </label>
            <label style={{ fontSize: 11, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapExecute}
                onChange={(e) => setMapExecute(e.target.checked)}
              />
              Guest X
            </label>
            <label style={{ fontSize: 11, color: 'var(--cyan)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapEptRead}
                onChange={(e) => setMapEptRead(e.target.checked)}
              />
              EPT R
            </label>
            <label style={{ fontSize: 11, color: 'var(--cyan)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapEptWrite}
                onChange={(e) => setMapEptWrite(e.target.checked)}
              />
              EPT W
            </label>
            <label style={{ fontSize: 11, color: 'var(--cyan)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapEptExecute}
                onChange={(e) => setMapEptExecute(e.target.checked)}
              />
              EPT X
            </label>
            <button
              type="button"
              className="vs-btn vs-btn-secondary"
              disabled={busy}
              onClick={handleMapPage}
            >
              Upsert PTE + EPT
            </button>
          </div>

          <div style={{ maxHeight: 240, overflowY: 'auto' }}>
            <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
              <thead>
                <tr>
                  <th>VPN</th>
                  <th>Guest Valid</th>
                  <th>GPFN</th>
                  <th>EPT HPFN</th>
                  <th>Perms</th>
                  <th>Accessed / Dirty</th>
                </tr>
              </thead>
              <tbody>
                {(activeVmPageTable?.guestEntries ?? []).map((g) => {
                  const ept = activeVmPageTable?.eptEntries.find((e) => e.gpfn === g.gpfn);
                  return (
                    <tr
                      key={g.vpn}
                      onClick={() => setGvaInput(fmtHex(g.vpn * memory.config.pageSizeBytes + 0x100))}
                      style={{ cursor: 'pointer' }}
                    >
                      <td style={{ fontFamily: 'monospace' }}>{fmtHex(g.vpn, 5)}</td>
                      <td>
                        <span className={`vs-pill ${g.valid ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                          {g.valid ? 'PRESENT' : 'FAULT'}
                        </span>
                      </td>
                      <td style={{ fontFamily: 'monospace' }}>{fmtHex(g.gpfn, 5)}</td>
                      <td style={{ fontFamily: 'monospace' }}>
                        {ept ? (
                          ept.valid ? (
                            fmtHex(ept.hpfn, 5)
                          ) : (
                            <span style={{ color: '#f43f5e' }}>EPT FAULT</span>
                          )
                        ) : (
                          '—'
                        )}
                      </td>
                      <td style={{ fontFamily: 'monospace' }}>{g.permissions}</td>
                      <td>
                        {g.accessed ? 'A' : '-'} / {g.dirty ? 'D' : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
