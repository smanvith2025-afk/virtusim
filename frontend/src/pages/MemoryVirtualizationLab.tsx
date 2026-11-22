import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls, PerspectiveCamera, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { api, ApiError } from '../api/rest';
import type {
  MemoryAccessType,
  MemoryExperimentReport,
  MemoryState,
  Snapshot,
  TranslationResult,
} from '../api/types';
import { ADAPTIVE_DPR, BoxEdge, dampScalar } from '../components/three/threeUtils';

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
];

function fmtHex(val: number | null | undefined, digits = 8): string {
  if (val === null || val === undefined) return '—';
  return '0x' + Math.max(0, Math.floor(val)).toString(16).toUpperCase().padStart(digits, '0');
}

function TranslationPipeline3D({
  memory,
  activeTranslation,
}: {
  memory: MemoryState;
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
  const guestEntries = memory.pageTables[0]?.guestEntries.slice(0, 8) ?? [];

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
              {activeTranslation ? fmtHex(activeTranslation.gva) : '0x00002348'}
            </div>
            <div className="vs-3d-tag-meta">
              VPN {activeTranslation ? fmtHex(activeTranslation.vpn, 5) : '0x00002'} · OFF{' '}
              {activeTranslation ? fmtHex(activeTranslation.offset, 3) : '0x348'}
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
                  : '0x00104348'}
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
  const memory: MemoryState = snapshot?.memory ?? {
    simulated: true,
    config: {
      addressBits: 32,
      pageSizeBytes: 4096,
      pageTableLevels: 2,
      tlbCapacity: 8,
      tlbHitLatencyNs: 2,
      pageWalkLevelLatencyNs: 18,
      pageFaultPenaltyNs: 250,
      autoAllocateOnFault: false,
    },
    offsetBits: 12,
    vpnBits: 20,
    tlb: { capacity: 8, occupancy: 0, entries: [] },
    pageTables: [],
    metrics: {
      totalAccesses: 0,
      tlbHits: 0,
      tlbMisses: 0,
      tlbHitRatio: 0,
      tlbMissRatio: 0,
      pageTableWalks: 0,
      pageFaults: 0,
      permissionFaults: 0,
      eptViolations: 0,
      tlbEvictions: 0,
      tlbFlushes: 0,
      totalLatencyNs: 0,
      averageLatencyNs: 0,
    },
    history: [],
    lastExperiment: null,
  };

  const [vmId, setVmId] = useState<number>(1);
  const [gvaInput, setGvaInput] = useState<string>('0x00002348');
  const [accessType, setAccessType] = useState<MemoryAccessType>('READ');
  const [selectedTranslation, setSelectedTranslation] = useState<TranslationResult | null>(null);
  const [latestReport, setLatestReport] = useState<MemoryExperimentReport | null>(
    memory.lastExperiment,
  );
  const [busy, setBusy] = useState(false);

  // Page mapping editor state
  const [mapVpn, setMapVpn] = useState<number>(12);
  const [mapGpfn, setMapGpfn] = useState<number>(28);
  const [mapHpfn, setMapHpfn] = useState<number>(280);
  const [mapValid, setMapValid] = useState<boolean>(true);
  const [mapEptValid, setMapEptValid] = useState<boolean>(true);
  const [mapWrite, setMapWrite] = useState<boolean>(true);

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

  const handleTranslate = () =>
    runAction(async () => {
      const parsed = Number.parseInt(gvaInput.trim(), gvaInput.trim().startsWith('0x') ? 16 : 10);
      const gva = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0x2348;
      const res = await api.translateAddress({ vmId, gva, accessType });
      setSelectedTranslation(res.translation);
      onSnapshot(res.state);
    });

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

  const handleMapPage = () =>
    runAction(async () => {
      const res = await api.mapMemoryPage({
        vmId,
        vpn: mapVpn,
        gpfn: mapGpfn,
        hpfn: mapHpfn,
        guestValid: mapValid,
        eptValid: mapEptValid,
        read: true,
        write: mapWrite,
        execute: false,
      });
      onSnapshot(res.state);
    });

  const activeVmPageTable =
    memory.pageTables.find((pt) => pt.vmId === vmId) ?? memory.pageTables[0];
  const reportToShow = latestReport ?? memory.lastExperiment;

  return (
    <div className="vs-page-shell" style={{ padding: '20px 26px', overflowY: 'auto' }}>
      {/* Top Laboratory Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 16,
          flexWrap: 'wrap',
          marginBottom: 18,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <span className="vs-pill vs-pill-cyan">P6 · MEMORY VIRTUALIZATION LAB</span>
            <span className="vs-pill">SIMULATED 2D SLAT / EPT ENGINE</span>
          </div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: '#f8fafc' }}>
            Memory Virtualization & Two-Dimensional Address Translation
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
            Interactive Guest Virtual (GVA) → Guest Page Table → Guest Physical (GPA) → Second-Level
            EPT/NPT → Host Physical (HPA) & LRU TLB Simulator
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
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
        </div>
      </div>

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
          <div className="vs-kpi-label">PAGE FAULTS & TRAPS</div>
          <div
            className="vs-kpi-value"
            style={{ color: memory.metrics.pageFaults > 0 ? '#f43f5e' : '#e2e8f0' }}
          >
            {memory.metrics.pageFaults}
          </div>
          <div className="vs-kpi-sub">
            {memory.metrics.permissionFaults} perm · {memory.metrics.eptViolations} EPT violations
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">LRU EVICTIONS</div>
          <div className="vs-kpi-value" style={{ color: '#a855f7' }}>
            {memory.metrics.tlbEvictions}
          </div>
          <div className="vs-kpi-sub">
            TLB Occupancy: {memory.tlb.occupancy}/{memory.tlb.capacity} slots
          </div>
        </div>
      </div>

      {/* Main Grid: 3D Translation Pipeline + Address Translator & Experiments */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.55fr) minmax(360px, 1fr)',
          gap: 18,
          marginBottom: 18,
        }}
      >
        {/* Left: 3D Interactive Address Translation Canvas + Decomposition */}
        <div className="vs-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
                3D TWO-DIMENSIONAL ADDRESS TRANSLATION PIPELINE (GVA → GPA → HPA)
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                Orbit/zoom camera · Green beam = TLB Hit · Cyan beam = Page Walk · Rose beam = Fault Trap
              </div>
            </div>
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

          <div
            style={{
              height: 350,
              borderRadius: 12,
              overflow: 'hidden',
              border: '1px solid rgba(56, 189, 248, 0.22)',
              background: 'radial-gradient(circle at 50% 35%, #0c192e 0%, #050a14 100%)',
            }}
          >
            <Canvas dpr={ADAPTIVE_DPR}>
              <TranslationPipeline3D memory={memory} activeTranslation={activeTranslation} />
            </Canvas>
          </div>

          {/* Virtual Address Decomposition & Step-by-Step Walk Inspector */}
          {activeTranslation && (
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.78)',
                border: '1px solid rgba(148, 163, 184, 0.18)',
                borderRadius: 10,
                padding: 12,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                  fontSize: 12,
                  color: '#cbd5e1',
                }}
              >
                <span>
                  <strong>Active Translation #{activeTranslation.id}</strong> · VM {activeTranslation.vmId} ·{' '}
                  {activeTranslation.accessType} {fmtHex(activeTranslation.gva)}
                </span>
                <span style={{ color: '#38bdf8', fontFamily: 'monospace' }}>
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
                        : 'rgba(244, 63, 94, 0.15)',
                      borderLeft: `3px solid ${step.success ? '#38bdf8' : '#f43f5e'}`,
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <strong style={{ color: step.success ? '#38bdf8' : '#fda4af', marginRight: 8 }}>
                        [{step.stage}]
                      </strong>
                      <span style={{ color: '#e2e8f0' }}>{step.description}</span>
                    </div>
                    <span style={{ fontFamily: 'monospace', color: '#94a3b8', marginLeft: 12 }}>
                      +{step.latencyNs} ns
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Manual Address Translator, Architecture Config & 7 Interactive Experiments */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Manual Address Translation Controls */}
          <div className="vs-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 10 }}>
              MANUAL ADDRESS TRANSLATOR & MMU CONFIGURATION
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr 1fr', gap: 10, marginBottom: 10 }}>
              <label style={{ fontSize: 11, color: '#94a3b8' }}>
                Target VM
                <select
                  className="vs-input"
                  value={vmId}
                  onChange={(e) => setVmId(Number(e.target.value))}
                  style={{ width: '100%', marginTop: 4 }}
                >
                  <option value={1}>VM 1 (Default)</option>
                  <option value={2}>VM 2 (Secondary)</option>
                </select>
              </label>

              <label style={{ fontSize: 11, color: '#94a3b8' }}>
                Guest Virtual Address (Hex/Dec)
                <input
                  className="vs-input"
                  value={gvaInput}
                  onChange={(e) => setGvaInput(e.target.value)}
                  placeholder="0x00002348"
                  style={{ width: '100%', marginTop: 4, fontFamily: 'monospace' }}
                />
              </label>

              <label style={{ fontSize: 11, color: '#94a3b8' }}>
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
                onClick={() => setGvaInput('0x00002348')}
              >
                VPN 0x02 (Valid RW)
              </button>
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                disabled={busy}
                onClick={() => {
                  setGvaInput('0x00009100');
                  setAccessType('WRITE');
                }}
              >
                VPN 0x09 (RO Fault)
              </button>
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                disabled={busy}
                onClick={() => setGvaInput('0x0000A200')}
              >
                VPN 0x0A (Not Present)
              </button>
              <button
                type="button"
                className="vs-btn vs-btn-ghost"
                disabled={busy}
                onClick={() => setGvaInput('0x0000B300')}
              >
                VPN 0x0B (EPT Fault)
              </button>
            </div>

            {/* Architecture Parameters */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 10,
                paddingTop: 10,
                borderTop: '1px solid rgba(148, 163, 184, 0.14)',
              }}
            >
              <label style={{ fontSize: 11, color: '#94a3b8' }}>
                Page Size
                <select
                  className="vs-input"
                  value={memory.config.pageSizeBytes}
                  onChange={(e) => handleConfigChange({ pageSizeBytes: Number(e.target.value) })}
                  style={{ width: '100%', marginTop: 4 }}
                >
                  <option value={4096}>4 KiB (12-bit offset)</option>
                  <option value={16384}>16 KiB (14-bit offset)</option>
                  <option value={65536}>64 KiB (16-bit offset)</option>
                </select>
              </label>

              <label style={{ fontSize: 11, color: '#94a3b8' }}>
                Page Table Levels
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

              <label style={{ fontSize: 11, color: '#94a3b8' }}>
                TLB Capacity (LRU)
                <select
                  className="vs-input"
                  value={memory.config.tlbCapacity}
                  onChange={(e) => handleConfigChange({ tlbCapacity: Number(e.target.value) })}
                  style={{ width: '100%', marginTop: 4 }}
                >
                  <option value={2}>2 Slots</option>
                  <option value={4}>4 Slots</option>
                  <option value={8}>8 Slots</option>
                  <option value={16}>16 Slots</option>
                </select>
              </label>
            </div>
          </div>

          {/* 7 Built-in Interactive Memory Virtualization Experiments */}
          <div className="vs-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 10 }}>
              7 DETERMINISTIC MEMORY VIRTUALIZATION EXPERIMENTS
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
                        ? '1px solid #38bdf8'
                        : '1px solid rgba(148, 163, 184, 0.16)',
                      background: isSelected
                        ? 'rgba(56, 189, 248, 0.14)'
                        : 'rgba(15, 23, 42, 0.65)',
                      color: '#f8fafc',
                      cursor: busy ? 'wait' : 'pointer',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>
                        <span style={{ color: '#38bdf8', marginRight: 8 }}>{exp.num}</span>
                        {exp.title}
                      </div>
                      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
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
                  color: '#d1fae5',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{reportToShow.title}</div>
                <div style={{ color: '#a7f3d0', lineHeight: 1.45 }}>{reportToShow.summary}</div>
                {reportToShow.capacityComparison.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, 1fr)',
                      gap: 8,
                      marginTop: 10,
                    }}
                  >
                    {reportToShow.capacityComparison.map((pt) => (
                      <div
                        key={pt.tlbCapacity}
                        style={{
                          padding: 8,
                          borderRadius: 6,
                          background: 'rgba(15, 23, 42, 0.75)',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: 11, color: '#94a3b8' }}>{pt.tlbCapacity} Slots</div>
                        <div style={{ fontSize: 15, fontWeight: 700, color: '#38bdf8' }}>
                          {(pt.hitRatio * 100).toFixed(1)}%
                        </div>
                        <div style={{ fontSize: 10, color: '#cbd5e1' }}>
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
          <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 10 }}>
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
            <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
              GUEST PAGE TABLE & SECOND-LEVEL EPT/NPT (VM {activeVmPageTable?.vmId ?? 1})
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
              borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
            }}
          >
            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              VPN
              <input
                type="number"
                className="vs-input"
                value={mapVpn}
                onChange={(e) => setMapVpn(Number(e.target.value))}
                style={{ width: 64, marginLeft: 4 }}
              />
            </label>
            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              GPFN
              <input
                type="number"
                className="vs-input"
                value={mapGpfn}
                onChange={(e) => setMapGpfn(Number(e.target.value))}
                style={{ width: 68, marginLeft: 4 }}
              />
            </label>
            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              HPFN
              <input
                type="number"
                className="vs-input"
                value={mapHpfn}
                onChange={(e) => setMapHpfn(Number(e.target.value))}
                style={{ width: 72, marginLeft: 4 }}
              />
            </label>
            <label style={{ fontSize: 11, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapValid}
                onChange={(e) => setMapValid(e.target.checked)}
              />
              Guest Valid
            </label>
            <label style={{ fontSize: 11, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapEptValid}
                onChange={(e) => setMapEptValid(e.target.checked)}
              />
              EPT Valid
            </label>
            <label style={{ fontSize: 11, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={mapWrite}
                onChange={(e) => setMapWrite(e.target.checked)}
              />
              Writable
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
    </div>
  );
}
