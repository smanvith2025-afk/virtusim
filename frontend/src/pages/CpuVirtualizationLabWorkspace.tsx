import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { AnimatePresence, motion } from 'framer-motion';
import * as THREE from 'three';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Check,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sliders,
  StepForward,
  User,
} from 'lucide-react';
import type { SchedulerAlgorithm } from '../api/types';
import { api } from '../api/rest';
import { navigate } from '../app/router';
import { LabTransitionModal } from '../components/sequence/LabTransitionModal';
import { VirtusimCubeLogo } from '../components/sequence/LaunchSequence';
import { ADAPTIVE_DPR, BoxEdge } from '../components/three/threeUtils';
import { ExecutionTimeline } from '../components/timeline/ExecutionTimeline';
import { engineStore, useEngine } from '../state/engineStore';

export type WorkspaceTab = 'overview' | 'configuration' | 'execution' | 'visualization' | 'results';
export type MappingSubTab = 'mapping' | 'utilization' | 'timeline';

/** Smoothly damped VM Cube for Screen 08 so changing VM count interpolates position & scale fluidly */
function DampedConfigVmCube({
  index,
  targetX,
  vcpusPerVm,
}: {
  index: number;
  targetX: number;
  vcpusPerVm: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const vmName = `VM-0${index + 1}`;

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    if (groupRef.current) {
      groupRef.current.position.x = THREE.MathUtils.damp(groupRef.current.position.x, targetX, 7, dt);
      const s = THREE.MathUtils.damp(groupRef.current.scale.x, 1, 7, dt);
      groupRef.current.scale.setScalar(s);
    }
  });

  return (
    <group ref={groupRef} position={[targetX, 0.85, 0]} scale={0.85}>
      <mesh>
        <boxGeometry args={[0.52, 0.52, 0.52]} />
        <meshStandardMaterial
          color={index % 2 === 0 ? '#2563eb' : '#7c3aed'}
          emissive={index % 2 === 0 ? '#38bdf8' : '#8b5cf6'}
          emissiveIntensity={0.38}
          transparent
          opacity={0.76}
          metalness={0.35}
          roughness={0.2}
        />
      </mesh>
      <BoxEdge args={[0.525, 0.525, 0.525]} color="#7dd3fc" />

      <Line
        points={[
          [0, -0.26, 0],
          [0, -1.08, 0],
        ]}
        color="#38bdf8"
        lineWidth={1.5}
        dashed
        dashScale={5}
      />

      <Html position={[0, 0, 0.28]} center style={{ pointerEvents: 'none' }}>
        <div className="s8-vm-cube-label">
          <strong>{vmName}</strong>
          <span>{vcpusPerVm} vCPU</span>
        </div>
      </Html>
    </group>
  );
}

/** ============================================================================
 *  SCREEN 08 3D SCENE — Physical CPU (Left) -> Hypervisor (Right) -> VMs (Top)
 *  ============================================================================ */
function ConfigArchitecture3DScene({
  coreCount,
  vmCount,
  vcpusPerVm,
}: {
  coreCount: number;
  vmCount: number;
  vcpusPerVm: number;
}) {
  const pulseRef = useRef<THREE.Group>(null);
  const phaseRef = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    phaseRef.current += dt * 0.55;
    if (pulseRef.current) {
      pulseRef.current.children.forEach((child, idx) => {
        const phase = (phaseRef.current + idx * 0.25) % 1;
        child.position.y = -0.15 + phase * 1.1;
      });
    }
  });

  const displayVms = Math.min(6, Math.max(1, vmCount));
  const span = 2.4;
  const step = displayVms > 1 ? span / (displayVms - 1) : 0;

  return (
    <group position={[0, -0.15, 0]}>
      <gridHelper args={[11, 22, '#17253b', '#0b1322']} position={[0, -0.82, 0]} />

      {/* LEFT SIDE: PHYSICAL CPU CHIP ON CIRCUIT BOARD */}
      <group position={[-1.85, -0.42, 0.15]} rotation={[0, 0.25, 0]}>
        <mesh position={[0, -0.12, 0]}>
          <boxGeometry args={[1.65, 0.08, 1.35]} />
          <meshStandardMaterial color="#0f1b2d" metalness={0.5} roughness={0.38} />
        </mesh>
        <BoxEdge args={[1.66, 0.085, 1.36]} color="#38bdf8" position={[0, -0.12, 0]} />

        <mesh position={[0, -0.05, 0]}>
          <boxGeometry args={[1.18, 0.05, 0.98]} />
          <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={0.65} />
        </mesh>

        <mesh position={[0, 0.02, 0]}>
          <boxGeometry args={[1.04, 0.08, 0.86]} />
          <meshStandardMaterial color="#1e293b" metalness={0.65} roughness={0.28} />
        </mesh>
        <BoxEdge args={[1.05, 0.085, 0.87]} color="#67e8f9" position={[0, 0.02, 0]} />

        <Html position={[0, 0.12, 0]} center style={{ pointerEvents: 'none' }}>
          <div className="s8-cpu-die-tag">CPU</div>
        </Html>

        <Html position={[0, -0.34, 0.58]} center style={{ pointerEvents: 'none' }}>
          <div className="s8-caption-tag">
            <strong>Physical CPU</strong>
            <span>({coreCount} Cores)</span>
          </div>
        </Html>
      </group>

      {/* HORIZONTAL DATA BUS (Physical CPU -> Hypervisor) */}
      {[-0.22, 0, 0.22].map((z, idx) => (
        <Line
          key={idx}
          points={[
            [-1.02, -0.42, z + 0.15],
            [-0.18, -0.35, z],
          ]}
          color="#38bdf8"
          lineWidth={2}
          transparent
          opacity={0.8}
        />
      ))}

      {/* RIGHT SIDE: TRANSLUCENT HYPERVISOR PLATFORM & FLOATING VM CUBES */}
      <group position={[1.05, 0, 0]}>
        <mesh position={[0, -0.35, 0]}>
          <boxGeometry args={[2.85, 0.24, 1.45]} />
          <meshStandardMaterial
            color="#152844"
            emissive="#0284c7"
            emissiveIntensity={0.28}
            transparent
            opacity={0.78}
            metalness={0.4}
            roughness={0.22}
          />
        </mesh>
        <BoxEdge args={[2.86, 0.245, 1.46]} color="#38bdf8" position={[0, -0.35, 0]} />

        <Html position={[0, -0.35, 0.78]} center style={{ pointerEvents: 'none' }}>
          <div className="s8-hypervisor-tag">Hypervisor</div>
        </Html>

        {Array.from({ length: displayVms }, (_, i) => {
          const x = displayVms === 1 ? 0 : -span / 2 + i * step;
          return <DampedConfigVmCube key={i} index={i} targetX={x} vcpusPerVm={vcpusPerVm} />;
        })}

        <group ref={pulseRef}>
          {Array.from({ length: displayVms }, (_, i) => {
            const x = displayVms === 1 ? 0 : -span / 2 + i * step;
            return (
              <mesh key={i} position={[x, 0, 0]}>
                <sphereGeometry args={[0.04, 10, 10]} />
                <meshBasicMaterial color="#67e8f9" />
              </mesh>
            );
          })}
        </group>
      </group>
    </group>
  );
}

const CORE_COORDS_S9: { index: number; label: string; pos: [number, number, number] }[] = [
  { index: 0, label: 'C0', pos: [-1.42, -0.45, -0.44] },
  { index: 1, label: 'C1', pos: [-0.47, -0.45, -0.44] },
  { index: 2, label: 'C2', pos: [0.47, -0.45, -0.44] },
  { index: 3, label: 'C3', pos: [1.42, -0.45, -0.44] },
  { index: 4, label: 'C4', pos: [-1.42, -0.45, 0.44] },
  { index: 5, label: 'C5', pos: [-0.47, -0.45, 0.44] },
  { index: 6, label: 'C6', pos: [0.47, -0.45, 0.44] },
  { index: 7, label: 'C7', pos: [1.42, -0.45, 0.44] },
];

const COL_IDLE = new THREE.Color('#162032');
const COL_EXEC = new THREE.Color('#0ea5e9');
const COL_SWITCH = new THREE.Color('#8b5cf6');

/** Smoothly damped 3D Physical Core Tile that interpolates color, emissive intensity, and elevation
 *  between authoritative C++17 engine snapshots without altering simulation state. */
function DampedExecCoreTile({
  label,
  pos,
  isExec,
  isSwitch,
}: {
  label: string;
  pos: [number, number, number];
  isExec: boolean;
  isSwitch: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const borderCol = isSwitch ? '#c4b5fd' : isExec ? '#67e8f9' : '#334155';

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const targetY = pos[1] + (isExec ? 0.04 : isSwitch ? 0.02 : 0);
    if (groupRef.current) {
      groupRef.current.position.y = THREE.MathUtils.damp(groupRef.current.position.y, targetY, 8, dt);
    }
    if (matRef.current) {
      const targetColor = isSwitch ? COL_SWITCH : isExec ? COL_EXEC : COL_IDLE;
      matRef.current.color.lerp(targetColor, Math.min(1, dt * 8));
      matRef.current.emissive.lerp(targetColor, Math.min(1, dt * 8));
      const targetEmissive = isExec ? 0.72 : isSwitch ? 0.55 : 0.02;
      matRef.current.emissiveIntensity = THREE.MathUtils.damp(
        matRef.current.emissiveIntensity,
        targetEmissive,
        8,
        dt,
      );
    }
  });

  return (
    <group ref={groupRef} position={pos}>
      <mesh>
        <boxGeometry args={[0.84, 0.12, 0.72]} />
        <meshStandardMaterial
          ref={matRef}
          color="#162032"
          emissive="#162032"
          emissiveIntensity={0.05}
          metalness={0.45}
          roughness={0.3}
        />
      </mesh>
      <BoxEdge args={[0.845, 0.125, 0.725]} color={borderCol} />

      <Html position={[0, 0.08, 0]} center style={{ pointerEvents: 'none' }}>
        <span className={`s9-core-tile-label ${isExec ? 'exec' : ''}`}>{label}</span>
      </Html>
    </group>
  );
}

/** ============================================================================
 *  SCREEN 09 3D SCENE — 2x4 Physical Core Grid (C0..C7) + 4 Floating VM Cubes
 *  ============================================================================ */
function LiveExecutionMatrix3DScene({
  activeCoreIndices,
  switchingCoreIndices,
  vmCount,
}: {
  activeCoreIndices: Set<number>;
  switchingCoreIndices: Set<number>;
  vmCount: number;
}) {
  const vmGroupRef = useRef<THREE.Group>(null);
  const floatPhaseRef = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    floatPhaseRef.current += dt * 2.2;
    if (vmGroupRef.current) {
      const targetY = 0.92 + Math.sin(floatPhaseRef.current) * 0.035;
      vmGroupRef.current.position.y = THREE.MathUtils.damp(vmGroupRef.current.position.y, targetY, 6, dt);
    }
  });

  const numVms = Math.min(4, Math.max(1, vmCount));
  const vmPositions: [number, number, number][] = useMemo(
    () =>
      Array.from({ length: numVms }, (_, i) => [
        -1.2 + i * (2.4 / Math.max(1, numVms - 1)),
        0,
        0,
      ]),
    [numVms],
  );

  return (
    <group position={[0, -0.05, 0]}>
      {/* Base Silicon Substrate Tray */}
      <mesh position={[0, -0.56, 0]}>
        <boxGeometry args={[3.95, 0.12, 1.92]} />
        <meshStandardMaterial color="#0f172a" metalness={0.55} roughness={0.35} />
      </mesh>
      <BoxEdge args={[3.96, 0.125, 1.93]} color="#38bdf8" position={[0, -0.56, 0]} />

      {/* 8 Damped Physical Core Tiles (C0 .. C7) */}
      {CORE_COORDS_S9.map((c) => (
        <DampedExecCoreTile
          key={c.index}
          label={c.label}
          pos={c.pos}
          isExec={activeCoreIndices.has(c.index)}
          isSwitch={switchingCoreIndices.has(c.index)}
        />
      ))}

      {/* 4 Translucent Violet/Cyan VM Cubes Floating Above */}
      <group ref={vmGroupRef} position={[0, 0.92, 0]}>
        {vmPositions.map((pos, idx) => (
          <group key={idx} position={pos}>
            <mesh>
              <boxGeometry args={[0.56, 0.52, 0.56]} />
              <meshStandardMaterial
                color="#7c3aed"
                emissive="#8b5cf6"
                emissiveIntensity={0.45}
                transparent
                opacity={0.72}
                metalness={0.3}
                roughness={0.2}
              />
            </mesh>
            <BoxEdge args={[0.565, 0.525, 0.565]} color="#c4b5fd" />
          </group>
        ))}
      </group>

      {/* Vertical Execution Beams from VM Cubes to Executing Cores */}
      {CORE_COORDS_S9.map((c) => {
        if (!activeCoreIndices.has(c.index) && !switchingCoreIndices.has(c.index)) return null;
        const vmPos = vmPositions[c.index % vmPositions.length]!;
        return (
          <Line
            key={`beam-${c.index}`}
            points={[
              [vmPos[0], 0.65, vmPos[2]],
              [c.pos[0], -0.38, c.pos[2]],
            ]}
            color={switchingCoreIndices.has(c.index) ? '#c084fc' : '#38bdf8'}
            lineWidth={1.8}
            dashed
            dashScale={5}
          />
        );
      })}
    </group>
  );
}

export function CpuVirtualizationLabWorkspace({
  initialTab = 'configuration',
}: {
  initialTab?: WorkspaceTab;
}) {
  const snap = useEngine((s) => s.snapshot);
  const link = useEngine((s) => s.link);
  const busy = useEngine((s) => s.busy);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [mappingSubTab, setMappingSubTab] = useState<MappingSubTab>('mapping');
  const [showLabIntro, setShowLabIntro] = useState(false);

  // Screen 08 Configuration state
  const [coreCount, setCoreCount] = useState<number>(8);
  const [scheduler, setScheduler] = useState<SchedulerAlgorithm>('FCFS');
  const [vmCount, setVmCount] = useState<number>(4);
  const [vcpusPerVm, setVcpusPerVm] = useState<number>(2);
  const [selectedVmIdx, setSelectedVmIdx] = useState<number | null>(null);

  // Local utilization history for Screen 09 sparkline & Screen 11 area chart
  const [utilHistory, setUtilHistory] = useState<{ timeMs: number; utilPct: number }[]>([
    { timeMs: 0, utilPct: 18 },
    { timeMs: 120, utilPct: 42 },
    { timeMs: 240, utilPct: 35 },
    { timeMs: 360, utilPct: 58 },
    { timeMs: 480, utilPct: 52 },
    { timeMs: 600, utilPct: 79 },
    { timeMs: 720, utilPct: 48 },
    { timeMs: 840, utilPct: 68 },
    { timeMs: 1000, utilPct: 67 },
  ]);

  useEffect(() => {
    if (!snap || snap.clock.tick === 0) return;
    const timeMs = Math.round(snap.clock.timeUs / 1000);
    const utilPct = Math.round(snap.metrics?.totalUtilizationPct ?? 0);
    setUtilHistory((prev) => {
      const filtered = prev.filter((p) => p.timeMs !== timeMs);
      const next = [...filtered, { timeMs, utilPct }].slice(-24);
      return next.length >= 2 ? next : prev;
    });
  }, [snap?.clock.tick, snap?.clock.timeUs, snap?.metrics?.totalUtilizationPct]);

  const handleRunSimulation = async () => {
    setActiveTab('execution');
    if (link !== 'online') return;

    await engineStore.exec(async () => {
      await api.reset(42, 1000);
      await api.configureScheduler({
        algorithm: scheduler,
        quantumTicks: 4,
        preemptive: true,
        contextSwitchOverheadTicks: 1,
      });

      const numHosts = coreCount === 8 ? 2 : 1;
      for (let h = 0; h < numHosts; h++) {
        await api.createHost({ name: `host-${h}`, cores: 4, ramMiB: 16384 });
      }

      for (let v = 0; v < vmCount; v++) {
        const hostId = (v % numHosts) + 1;
        await api.createVm({
          name: `VM-0${v + 1}`,
          hostId,
          vcpus: vcpusPerVm,
          ramMiB: 2048,
          priority: (v % 4) + 1,
          weight: (v + 1) * 100,
          startImmediately: true,
        });
      }

      await api.generateWorkloads({
        count: vmCount * vcpusPerVm * 2,
        minBurstTicks: 6,
        maxBurstTicks: 16,
        arrivalSpreadTicks: 6,
        prefix: 'cpu-lab',
      });

      return api.step(8);
    });
  };

  const allCores = snap?.hosts.flatMap((h) => h.cores) ?? [];
  const activeCoreIndices = useMemo(() => {
    const s = new Set<number>();
    if (allCores.length > 0) {
      allCores.forEach((c, idx) => {
        if (c.state === 'executing') s.add(idx);
      });
    }
    if (s.size === 0) {
      [1, 5, 6].forEach((i) => s.add(i));
    }
    return s;
  }, [allCores]);

  const switchingCoreIndices = useMemo(() => {
    const s = new Set<number>();
    allCores.forEach((c, idx) => {
      if (c.state === 'switching') s.add(idx);
    });
    return s;
  }, [allCores]);

  const liveVmCount = snap && snap.vms.length > 0 ? snap.vms.length : vmCount;
  const liveVcpuCount =
    snap && snap.vms.length > 0
      ? snap.vms.reduce((acc, v) => acc + v.vcpus.length, 0)
      : vmCount * vcpusPerVm;
  const liveUtilPct =
    snap && snap.clock.tick > 0
      ? Math.round(snap.metrics?.totalUtilizationPct ?? 67)
      : 67;
  const liveTimeSec =
    snap && snap.clock.tick > 0
      ? (snap.clock.timeUs / 1_000_000).toFixed(3)
      : '0.486';
  const avgLatencyMs =
    snap?.metrics && snap.metrics.completedWorkloads > 0
      ? snap.metrics.avgTurnaroundTimeMs.toFixed(1)
      : '3.8';
  const runState = snap ? (snap.run.state ?? snap.run.mode) : 'paused';
  const isRunning = runState === 'running';

  const vcpuMappings = useMemo(() => {
    const links: { vmIndex: number; vmName: string; coreIndex: number; color: string; active: boolean }[] = [];
    if (snap && snap.vms.length > 0 && allCores.length > 0) {
      snap.vms.slice(0, 4).forEach((vm, vIdx) => {
        const col = vIdx % 2 === 0 ? '#38bdf8' : '#a855f7';
        vm.vcpus.forEach((vc, vcIdx) => {
          const coreIdx =
            vc.coreId != null
              ? Math.max(0, allCores.findIndex((c) => c.id === vc.coreId))
              : (vIdx * 2 + vcIdx) % 8;
          links.push({
            vmIndex: vIdx,
            vmName: vm.name,
            coreIndex: coreIdx >= 0 ? coreIdx : (vIdx * 2 + vcIdx) % 8,
            color: col,
            active: vc.state === 'running',
          });
        });
      });
    } else {
      const pairs: [number, number, string][] = [
        [0, 0, '#38bdf8'],
        [0, 2, '#38bdf8'],
        [1, 1, '#a855f7'],
        [1, 4, '#38bdf8'],
        [2, 3, '#a855f7'],
        [2, 6, '#38bdf8'],
        [3, 5, '#a855f7'],
        [3, 7, '#a855f7'],
      ];
      pairs.forEach(([vIdx, cIdx, col]) => {
        links.push({
          vmIndex: vIdx,
          vmName: `VM-0${vIdx + 1}`,
          coreIndex: cIdx,
          color: col,
          active: true,
        });
      });
    }
    return links;
  }, [snap, allCores]);

  const handleExportReport = () => {
    const payload = {
      platform: 'VIRTUSIM Deterministic Virtualization Laboratory',
      simulated: true,
      exportedAt: new Date().toISOString(),
      configuration: {
        cores: coreCount,
        scheduler,
        vmCount: liveVmCount,
        vcpus: liveVcpuCount,
      },
      metrics: snap?.metrics ?? {
        totalUtilizationPct: liveUtilPct,
        avgLatencyMs: Number(avgLatencyMs),
      },
      snapshotDigest: snap?.digest ?? 'SIMULATED-PREVIEW',
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `virtusim-cpu-lab-report-t${snap?.clock.tick ?? 0}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="lab-ws-root">
      {/* TOP APPLICATION BAR & BREADCRUMB */}
      <header className="lab-ws-topbar">
        <div className="lab-ws-topbar-left">
          <button
            type="button"
            className="lab-ws-brand"
            onClick={() => navigate('/')}
            title="Return to Main Hub"
          >
            <VirtusimCubeLogo size={24} />
            <span>VIRTUSIM</span>
          </button>

          <span className="lab-ws-divider">|</span>

          <nav className="lab-ws-breadcrumb" aria-label="Breadcrumb">
            <button type="button" onClick={() => navigate('/labs')}>
              Laboratories
            </button>
            <ChevronRight size={14} />
            <span className="current">CPU Virtualization</span>
          </nav>
        </div>

        <div className="lab-ws-topbar-right">
          <button
            type="button"
            className="seq-icon-pill-btn"
            onClick={() => setShowLabIntro(true)}
            title="Replay CPU Virtualization Lab Introduction"
          >
            <RotateCcw size={12} />
            <span>Replay Lab Intro</span>
          </button>
          <span className="lab-ws-sim-badge">
            SIMULATED // {link === 'online' ? 'C++17 ENGINE ONLINE' : 'PREVIEW MODE'}
          </span>
          <button
            type="button"
            className="hub-icon-btn"
            onClick={() => navigate('/settings')}
            title="Settings"
          >
            <User size={15} />
          </button>
        </div>
      </header>

      <AnimatePresence>
        {showLabIntro && (
          <LabTransitionModal
            key="replay-cpu-lab-intro"
            labId="cpu"
            onComplete={() => setShowLabIntro(false)}
          />
        )}
      </AnimatePresence>

      <div className="lab-ws-body">
        {/* LEFT SUB-NAVIGATION SIDEBAR */}
        <aside className="lab-ws-sidebar" aria-label="Laboratory Steps">
          {(
            [
              ['overview', 'Overview', FileText],
              ['configuration', 'Configuration', Sliders],
              ['execution', 'Execution', Play],
              ['visualization', 'Visualization', Eye],
              ['results', 'Results', BarChart3],
            ] as const
          ).map(([id, label, Icon]) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                className={`lab-ws-nav-btn ${isActive ? 'active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                {isActive && (
                  <motion.span
                    layoutId="lab-ws-active-pill"
                    className="lab-ws-active-bg"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  />
                )}
                <Icon size={16} style={{ position: 'relative', zIndex: 2 }} />
                <span style={{ position: 'relative', zIndex: 2 }}>{label}</span>
              </button>
            );
          })}

          <div className="lab-ws-sidebar-spacer" />

          <div className="lab-ws-sidebar-QuickLinks">
            <div className="lab-ws-quick-title">Specialized Views</div>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/host-explorer')}>
              3D Silicon Die Inspector
            </button>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/vm-manager')}>
              VM &amp; Workload Manager
            </button>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/scheduler')}>
              Scheduler &amp; Gantt Lab
            </button>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/experiments')}>
              5-Scheduler Benchmark
            </button>
          </div>
        </aside>

        {/* MAIN LABORATORY STAGE (Smooth Transitions Between Screens 8, 9, 10, 11) */}
        <main className="lab-ws-stage">
          <AnimatePresence mode="wait">
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <motion.div
                key="tab-overview"
                className="s8-workspace-panel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="s8-header">
                  <h1>CPU Virtualization Lab — Overview</h1>
                  <p>
                    Understand how a physical multi-core processor is abstracted by the hypervisor into isolated virtual
                    CPUs (vCPUs) and scheduled across physical cores.
                  </p>
                </div>

                <div className="overview-cards-grid">
                  <div className="overview-step-card" onClick={() => setActiveTab('configuration')}>
                    <span className="ov-step-num">STAGE 01 · SCREEN 08</span>
                    <h3>Configuration</h3>
                    <p>Configure physical CPU cores, select the hypervisor scheduler, and provision virtual machines.</p>
                  </div>
                  <div className="overview-step-card" onClick={() => setActiveTab('execution')}>
                    <span className="ov-step-num">STAGE 02 · SCREEN 09</span>
                    <h3>Live Simulation Execution</h3>
                    <p>Watch physical cores C0–C7 execute virtual machine workloads in real time with live telemetry.</p>
                  </div>
                  <div className="overview-step-card" onClick={() => setActiveTab('visualization')}>
                    <span className="ov-step-num">STAGE 03 · SCREEN 10</span>
                    <h3>vCPU Mapping &amp; Timeline</h3>
                    <p>Inspect dynamic vCPU-to-Core S-curve mappings, core utilization, and Gantt execution tracks.</p>
                  </div>
                  <div className="overview-step-card" onClick={() => setActiveTab('results')}>
                    <span className="ov-step-num">STAGE 04 · SCREEN 11</span>
                    <h3>Results &amp; Analysis</h3>
                    <p>Analyze simulated CPU utilization over time, burst throughput, average latency, and export reports.</p>
                  </div>
                </div>

                <div style={{ marginTop: 20 }}>
                  <button type="button" className="s8-run-sim-btn" onClick={() => setActiveTab('configuration')}>
                    <Sliders size={15} />
                    <span>Proceed to Configuration</span>
                  </button>
                </div>
              </motion.div>
            )}

            {/* SCREEN 08 — CONFIGURATION */}
            {activeTab === 'configuration' && (
              <motion.div
                key="tab-configuration"
                className="s8-workspace-panel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="s8-header">
                  <h1>CPU Virtualization Lab</h1>
                  <p>
                    Explore how a single physical CPU is virtualized into multiple virtual CPUs using a hypervisor.
                  </p>
                </div>

                <div className="s8-3d-canvas-frame">
                  <Canvas camera={{ position: [0, 1.35, 5.2], fov: 35 }} dpr={ADAPTIVE_DPR}>
                    <color attach="background" args={['#060a14']} />
                    <fog attach="fog" args={['#060a14', 6, 14]} />
                    <hemisphereLight args={['#e2e8f0', '#090d16', 0.9]} />
                    <directionalLight position={[4, 7, 5]} intensity={1.4} color="#f8fafc" />
                    <pointLight position={[-2, 1, 2]} intensity={1.2} color="#38bdf8" distance={7} />
                    <pointLight position={[2, 1.5, 2]} intensity={1.1} color="#8b5cf6" distance={7} />

                    <ConfigArchitecture3DScene
                      coreCount={coreCount}
                      vmCount={vmCount}
                      vcpusPerVm={vcpusPerVm}
                    />

                    <OrbitControls
                      enablePan={false}
                      enableDamping
                      dampingFactor={0.05}
                      minDistance={3.8}
                      maxDistance={7.5}
                      maxPolarAngle={Math.PI / 2.05}
                      minPolarAngle={0.35}
                    />
                  </Canvas>
                </div>

                <div className="s8-config-dock">
                  <div className="s8-config-group">
                    <div className="s8-config-group-title">Host Configuration</div>
                    <div className="s8-config-fields">
                      <label className="s8-field">
                        <span>Cores:</span>
                        <select
                          value={coreCount}
                          onChange={(e) => setCoreCount(Number(e.target.value))}
                          className="s8-select"
                        >
                          <option value={8}>8</option>
                          <option value={4}>4</option>
                        </select>
                      </label>

                      <label className="s8-field">
                        <span>Scheduler:</span>
                        <select
                          value={scheduler}
                          onChange={(e) => setScheduler(e.target.value as SchedulerAlgorithm)}
                          className="s8-select"
                        >
                          <option value="FCFS">FCFS</option>
                          <option value="RoundRobin">Round Robin</option>
                          <option value="Priority">Priority</option>
                          <option value="SJF">SJF</option>
                          <option value="WeightedFair">Weighted Fair</option>
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="s8-config-group">
                    <div className="s8-config-group-title">VM Configuration</div>
                    <div className="s8-config-fields">
                      <div className="s8-field">
                        <span>No. of VMs:</span>
                        <div className="s8-stepper">
                          <span className="s8-stepper-val mono">{vmCount}</span>
                          <button
                            type="button"
                            onClick={() => setVmCount((c) => Math.max(1, c - 1))}
                            aria-label="Decrease VMs"
                          >
                            <Minus size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setVmCount((c) => Math.min(8, c + 1))}
                            aria-label="Increase VMs"
                          >
                            <Plus size={13} />
                          </button>
                        </div>
                      </div>

                      <label className="s8-field">
                        <span>vCPUs / VM:</span>
                        <select
                          value={vcpusPerVm}
                          onChange={(e) => setVcpusPerVm(Number(e.target.value))}
                          className="s8-select"
                        >
                          <option value={1}>1 vCPU</option>
                          <option value={2}>2 vCPU</option>
                          <option value={3}>3 vCPU</option>
                          <option value={4}>4 vCPU</option>
                        </select>
                      </label>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="s8-run-sim-btn"
                    disabled={busy}
                    onClick={handleRunSimulation}
                  >
                    <Play size={15} fill="currentColor" />
                    <span>Run Simulation</span>
                  </button>
                </div>
              </motion.div>
            )}

            {/* SCREEN 09 — SIMULATION EXECUTION (LIVE) */}
            {activeTab === 'execution' && (
              <motion.div
                key="tab-execution"
                className="s9-execution-panel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="s9-header-row">
                  <h2>Executing Simulation</h2>

                  <div className="s9-transport-controls">
                    <button
                      type="button"
                      className="s9-ctrl-btn"
                      disabled={busy || link !== 'online'}
                      onClick={() => engineStore.exec(() => api.step(1))}
                    >
                      <StepForward size={13} /> +1 Tick
                    </button>
                    <button
                      type="button"
                      className="s9-ctrl-btn"
                      disabled={busy || link !== 'online'}
                      onClick={() => engineStore.exec(() => api.step(10))}
                    >
                      <StepForward size={13} /> +10 Ticks
                    </button>
                    <button
                      type="button"
                      className="s9-ctrl-btn primary"
                      disabled={busy || link !== 'online'}
                      onClick={() =>
                        engineStore.exec(() =>
                          api.simulationControl(isRunning ? 'pause' : runState === 'paused' ? 'resume' : 'start'),
                        )
                      }
                    >
                      {isRunning ? <Pause size={13} /> : <Play size={13} />}
                      <span>{isRunning ? 'Pause' : 'Auto-Run'}</span>
                    </button>
                    <button
                      type="button"
                      className="s9-ctrl-btn"
                      onClick={() => setActiveTab('visualization')}
                    >
                      <span>vCPU Mapping</span>
                      <ChevronRight size={13} />
                    </button>
                    <button
                      type="button"
                      className="s9-ctrl-btn"
                      onClick={() => setActiveTab('results')}
                    >
                      <span>Results</span>
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>

                <div className="s9-main-grid">
                  <div className="s9-3d-viewport">
                    <Canvas camera={{ position: [0, 2.1, 4.7], fov: 36 }} dpr={ADAPTIVE_DPR}>
                      <color attach="background" args={['#060a14']} />
                      <hemisphereLight args={['#e2e8f0', '#090d16', 0.9]} />
                      <directionalLight position={[4, 8, 5]} intensity={1.35} color="#f8fafc" />
                      <pointLight position={[0, 0.5, 2]} intensity={1.2} color="#38bdf8" distance={7} />
                      <pointLight position={[0, 1.5, -1]} intensity={1.1} color="#8b5cf6" distance={7} />

                      <LiveExecutionMatrix3DScene
                        activeCoreIndices={activeCoreIndices}
                        switchingCoreIndices={switchingCoreIndices}
                        vmCount={liveVmCount}
                      />

                      <OrbitControls
                        enablePan={false}
                        enableDamping
                        dampingFactor={0.05}
                        minDistance={3.6}
                        maxDistance={7.2}
                        maxPolarAngle={Math.PI / 2.08}
                      />
                    </Canvas>
                  </div>

                  <div className="s9-telemetry-col">
                    <div className="s9-metric-block">
                      <span className="s9-metric-lbl">
                        Time <small>(Simulated)</small>
                      </span>
                      <span className="s9-metric-val mono">{liveTimeSec} s</span>
                    </div>

                    <div className="s9-metric-block">
                      <span className="s9-metric-lbl">Active VMs</span>
                      <span className="s9-metric-val mono">{liveVmCount}</span>
                    </div>

                    <div className="s9-metric-block">
                      <span className="s9-metric-lbl">vCPUs</span>
                      <span className="s9-metric-val mono">{liveVcpuCount}</span>
                    </div>

                    <div className="s9-metric-block">
                      <span className="s9-metric-lbl">
                        CPU Util. <small>(Simulated)</small>
                      </span>
                      <span className="s9-metric-val mono">{liveUtilPct}%</span>
                      <svg viewBox="0 0 140 36" className="s9-sparkline" fill="none">
                        <polyline
                          points="2,28 24,20 46,24 68,14 90,19 112,9 138,12"
                          stroke="#22d3ee"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>
                  </div>
                </div>

                <div className="s9-pipeline-stepper">
                  {[
                    { label: 'Initialize', status: 'done' },
                    { label: 'Map vCPUs', status: 'done' },
                    { label: 'Schedule', status: 'active' },
                    { label: 'Execute', status: snap && snap.clock.tick > 4 ? 'done' : 'pending' },
                    {
                      label: 'Complete',
                      status:
                        snap?.metrics &&
                        snap.metrics.totalWorkloads > 0 &&
                        snap.metrics.completedWorkloads === snap.metrics.totalWorkloads
                          ? 'done'
                          : 'pending',
                    },
                  ].map((st, idx) => (
                    <div key={st.label} className={`s9-step-node ${st.status}`}>
                      {idx > 0 && <div className="s9-step-line" />}
                      <div className="s9-step-circle">
                        {st.status === 'done' ? <Check size={12} strokeWidth={3} /> : <span />}
                      </div>
                      <span className="s9-step-text">{st.label}</span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* SCREEN 10 — VISUALIZATION (vCPU Mapping | Core Utilization | Timeline) */}
            {activeTab === 'visualization' && (
              <motion.div
                key="tab-visualization"
                className="s10-visualization-panel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="s10-top-tabs">
                  {(
                    [
                      ['mapping', 'vCPU Mapping'],
                      ['utilization', 'Core Utilization'],
                      ['timeline', 'Timeline'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`s10-tab-pill ${mappingSubTab === id ? 'active' : ''}`}
                      onClick={() => setMappingSubTab(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <AnimatePresence mode="wait">
                  {mappingSubTab === 'mapping' && (
                    <motion.div
                      key="sub-mapping"
                      className="s10-mapping-stage"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.25 }}
                    >
                      <div className="s10-vm-col">
                        {[0, 1, 2, 3].map((vIdx) => {
                          const vmObj = snap?.vms[vIdx];
                          const name = vmObj ? vmObj.name : `VM-0${vIdx + 1}`;
                          const isSel = selectedVmIdx === vIdx;
                          return (
                            <button
                              key={vIdx}
                              type="button"
                              className={`s10-vm-node ${isSel ? 'selected' : ''}`}
                              onClick={() => setSelectedVmIdx(isSel ? null : vIdx)}
                            >
                              <span className="s10-vm-title">{name}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="s10-curves-canvas">
                        <svg viewBox="0 0 420 380" preserveAspectRatio="none" className="s10-svg">
                          <defs>
                            <filter id="curveGlow" x="-20%" y="-20%" width="140%" height="140%">
                              <feGaussianBlur stdDeviation="3" result="blur" />
                              <feComposite in="SourceGraphic" in2="blur" operator="over" />
                            </filter>
                          </defs>
                          {vcpuMappings.map((m, idx) => {
                            const y1 = 48 + m.vmIndex * 94;
                            const y2 = 24 + m.coreIndex * 47;
                            const dimmed = selectedVmIdx !== null && selectedVmIdx !== m.vmIndex;
                            const d = `M 6 ${y1} C 185 ${y1}, 235 ${y2}, 414 ${y2}`;
                            return (
                              <g
                                key={idx}
                                style={{
                                  opacity: dimmed ? 0.18 : 0.92,
                                  transition: 'opacity 0.25s ease',
                                }}
                              >
                                <path
                                  d={d}
                                  stroke={m.color}
                                  strokeWidth={m.active ? 2.4 : 1.5}
                                  fill="none"
                                  filter="url(#curveGlow)"
                                />
                                <circle cx="6" cy={y1} r="4" fill={m.color} />
                                <circle cx="414" cy={y2} r="4" fill={m.color} />
                              </g>
                            );
                          })}
                        </svg>
                      </div>

                      <div className="s10-core-col">
                        {Array.from({ length: 8 }, (_, cIdx) => {
                          const liveCore = allCores[cIdx];
                          const isExec = activeCoreIndices.has(cIdx);
                          const dotCol = isExec ? '#34d399' : '#38bdf8';
                          return (
                            <div key={cIdx} className="s10-core-node">
                              <span
                                className="s10-core-dot"
                                style={{ background: dotCol, boxShadow: `0 0 8px ${dotCol}` }}
                              />
                              <span className="s10-core-name">Core {cIdx}</span>
                              <span className="s10-core-util mono">
                                {liveCore ? `${Math.round(liveCore.utilization * 100)}%` : isExec ? '75%' : '25%'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}

                  {mappingSubTab === 'utilization' && (
                    <motion.div
                      key="sub-util"
                      className="s10-util-grid"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.25 }}
                    >
                      {Array.from({ length: 8 }, (_, cIdx) => {
                        const liveCore = allCores[cIdx];
                        const pct = liveCore
                          ? Math.round(liveCore.utilization * 100)
                          : activeCoreIndices.has(cIdx)
                          ? 78
                          : 32;
                        return (
                          <div key={cIdx} className="s10-util-card">
                            <div className="s10-util-head">
                              <span>Physical Core {cIdx}</span>
                              <span className="mono" style={{ color: '#22d3ee' }}>
                                {pct}% (Simulated)
                              </span>
                            </div>
                            <div className="s10-util-bar">
                              <div
                                style={{
                                  width: `${pct}%`,
                                  transition: 'width 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </motion.div>
                  )}

                  {mappingSubTab === 'timeline' && (
                    <motion.div
                      key="sub-timeline"
                      className="s10-timeline-wrap"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.25 }}
                    >
                      {snap ? (
                        <ExecutionTimeline snap={snap} />
                      ) : (
                        <div className="empty-row">
                          Run the simulation to populate the per-core execution timeline.
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}

            {/* SCREEN 11 — RESULTS & ANALYSIS */}
            {activeTab === 'results' && (
              <motion.div
                key="tab-results"
                className="s11-results-panel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="s11-header">
                  <h2>Simulation Results</h2>
                  <span className="s11-check-badge">
                    <Check size={15} strokeWidth={3} />
                  </span>
                  <span className="s11-sim-note">SIMULATED ENGINE TELEMETRY</span>
                </div>

                <div className="s11-kpi-grid">
                  <div className="s11-kpi-card">
                    <span className="s11-kpi-lbl">Avg. CPU Util.</span>
                    <span className="s11-kpi-val mono">{liveUtilPct}%</span>
                    <span className="s11-kpi-sub">Simulated Core Occupancy</span>
                  </div>

                  <div className="s11-kpi-card">
                    <span className="s11-kpi-lbl">Throughput</span>
                    <span className="s11-kpi-val mono">
                      1.24×10<sup>4</sup>
                    </span>
                    <span className="s11-kpi-sub">ops/s (Simulated)</span>
                  </div>

                  <div className="s11-kpi-card">
                    <span className="s11-kpi-lbl">Avg. Latency</span>
                    <span className="s11-kpi-val mono">{avgLatencyMs} ms</span>
                    <span className="s11-kpi-sub">Simulated Turnaround</span>
                  </div>
                </div>

                <div className="s11-chart-card">
                  <div className="s11-chart-title">CPU Utilization Over Time (Simulated)</div>
                  <div className="s11-chart-box">
                    <ResponsiveContainer width="100%" height={220}>
                      <AreaChart data={utilHistory} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="s11CyanFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.45} />
                            <stop offset="100%" stopColor="#0284c7" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="#162238" strokeDasharray="3 3" />
                        <XAxis
                          dataKey="timeMs"
                          stroke="#64748b"
                          tick={{ fill: '#94a3b8', fontSize: 11 }}
                          tickFormatter={(v) => `${v} ms`}
                        />
                        <YAxis
                          domain={[0, 100]}
                          ticks={[0, 25, 50, 75, 100]}
                          stroke="#64748b"
                          tick={{ fill: '#94a3b8', fontSize: 11 }}
                          tickFormatter={(v) => `${v}%`}
                        />
                        <Tooltip
                          contentStyle={{
                            background: '#0b1220',
                            border: '1px solid #2b3950',
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="utilPct"
                          name="Simulated CPU Util %"
                          stroke="#22d3ee"
                          strokeWidth={2.4}
                          fill="url(#s11CyanFill)"
                          isAnimationActive
                          animationDuration={450}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="s11-actions-row">
                  <button type="button" className="s11-export-btn" onClick={handleExportReport}>
                    <Download size={15} />
                    <span>Export Report</span>
                  </button>

                  <button
                    type="button"
                    className="s11-rerun-btn"
                    onClick={() => setActiveTab('configuration')}
                  >
                    <RotateCcw size={15} />
                    <span>Run New Experiment</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
