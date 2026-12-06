import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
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
  Cpu,
  Download,
  Eye,
  FileText,
  Layers,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sliders,
  StepForward,
  Sun,
  User,
  Zap,
} from 'lucide-react';
import type { CpuVirtMode, HypervisorType, SchedulerAlgorithm } from '../api/types';
import { api } from '../api/rest';
import { navigate } from '../app/router';
import { Floorplan } from '../components/command/Floorplan';
import { LabTransitionModal } from '../components/sequence/LabTransitionModal';
import { VirtusimCubeLogo } from '../components/sequence/LaunchSequence';
import { Nexus3DCanvas } from '../components/three/Nexus3DCanvas';
import { ADAPTIVE_DPR, BoxEdge, Html } from '../components/three/threeUtils';
import { ExecutionTimeline } from '../components/timeline/ExecutionTimeline';
import { ConceptSectionGrid, InsightBanner, ParamHint } from '../components/ui/LabScaffold';
import { engineStore, useEngine } from '../state/engineStore';
import { toggleThemeMode, useThemeMode } from '../theme/themeMode';

export type WorkspaceTab =
  | 'overview'
  | 'configuration'
  | 'execution'
  | 'visualization'
  | 'floorplan'
  | 'results';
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
          color={index % 2 === 0 ? '#4c7d9e' : '#6d5e9e'}
          emissive={index % 2 === 0 ? '#7aa3bf' : '#9b8ec4'}
          emissiveIntensity={0.42}
          transparent
          opacity={0.78}
          metalness={0.35}
          roughness={0.2}
        />
      </mesh>
      <BoxEdge args={[0.525, 0.525, 0.525]} color="#b4c8d8" />

      <Line
        points={[
          [0, -0.26, 0],
          [0, -1.08, 0],
        ]}
        color="#8bb0c9"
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
      <gridHelper args={[11, 22, '#2d374c', '#181d2b']} position={[0, -0.82, 0]} />

      {/* LEFT SIDE: PHYSICAL CPU CHIP ON CIRCUIT BOARD */}
      <group position={[-1.85, -0.42, 0.15]} rotation={[0, 0.25, 0]}>
        <mesh position={[0, -0.12, 0]}>
          <boxGeometry args={[1.65, 0.08, 1.35]} />
          <meshStandardMaterial color="#161d2b" metalness={0.5} roughness={0.38} />
        </mesh>
        <BoxEdge args={[1.66, 0.085, 1.36]} color="#7aa3bf" position={[0, -0.12, 0]} />

        <mesh position={[0, -0.05, 0]}>
          <boxGeometry args={[1.18, 0.05, 0.98]} />
          <meshStandardMaterial color="#6d9aba" emissive="#4c7d9e" emissiveIntensity={0.65} />
        </mesh>

        <mesh position={[0, 0.02, 0]}>
          <boxGeometry args={[1.04, 0.08, 0.86]} />
          <meshStandardMaterial color="#232a3b" metalness={0.65} roughness={0.28} />
        </mesh>
        <BoxEdge args={[1.05, 0.085, 0.87]} color="#b4c8d8" position={[0, 0.02, 0]} />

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
          color="#8bb0c9"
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
            color="#1e273c"
            emissive="#4c7d9e"
            emissiveIntensity={0.28}
            transparent
            opacity={0.78}
            metalness={0.4}
            roughness={0.22}
          />
        </mesh>
        <BoxEdge args={[2.86, 0.245, 1.46]} color="#8bb0c9" position={[0, -0.35, 0]} />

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
                <meshBasicMaterial color="#d2dbe6" />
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

const COL_IDLE = new THREE.Color('#202636');
const COL_EXEC = new THREE.Color('#4c7d9e');
const COL_SWITCH = new THREE.Color('#8072b0');

/** Smoothly damped 3D Physical Core Tile interpolating color, emissive intensity, and elevation */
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
  const borderCol = isSwitch ? '#c5bce8' : isExec ? '#9ec0d8' : '#3d4558';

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
      const targetEmissive = isExec ? 0.72 : isSwitch ? 0.55 : 0.04;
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
          color="#202636"
          emissive="#202636"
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
 *  SCREEN 09 3D SCENE — 2x4 Physical Core Grid (C0..C7) + Floating VM Cubes
 *  ============================================================================ */
function LiveExecutionMatrix3DScene({
  activeCoreIndices,
  switchingCoreIndices,
  vmCount,
  coreCount,
}: {
  activeCoreIndices: Set<number>;
  switchingCoreIndices: Set<number>;
  vmCount: number;
  coreCount: number;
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

  const displayCores = useMemo(() => {
    if (coreCount <= 0) return [];
    if (coreCount <= CORE_COORDS_S9.length) return CORE_COORDS_S9.slice(0, coreCount);
    const cols = 4;
    const rows = Math.ceil(coreCount / cols);
    return Array.from({ length: coreCount }, (_, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = -1.42 + col * (2.84 / (cols - 1));
      const z = rows > 1 ? -0.44 + row * (0.88 / (rows - 1)) : 0;
      return { index: i, label: `C${i}`, pos: [x, -0.45, z] as [number, number, number] };
    });
  }, [coreCount]);

  const numVms = Math.min(6, Math.max(0, vmCount));
  const vmPositions: [number, number, number][] = useMemo(
    () =>
      numVms === 0
        ? []
        : Array.from({ length: numVms }, (_, i) => [
            numVms === 1 ? 0 : -1.2 + i * (2.4 / (numVms - 1)),
            0,
            0,
          ]),
    [numVms],
  );

  return (
    <group position={[0, -0.05, 0]}>
      <mesh position={[0, -0.56, 0]}>
        <boxGeometry args={[3.95, 0.12, 1.92]} />
        <meshStandardMaterial color="#181c29" metalness={0.55} roughness={0.35} />
      </mesh>
      <BoxEdge args={[3.96, 0.125, 1.93]} color="#7aa3bf" position={[0, -0.56, 0]} />

      {displayCores.map((c) => (
        <DampedExecCoreTile
          key={c.index}
          label={c.label}
          pos={c.pos}
          isExec={activeCoreIndices.has(c.index)}
          isSwitch={switchingCoreIndices.has(c.index)}
        />
      ))}

      <group ref={vmGroupRef} position={[0, 0.92, 0]}>
        {vmPositions.map((pos, idx) => (
          <group key={idx} position={pos}>
            <mesh>
              <boxGeometry args={[0.56, 0.52, 0.56]} />
              <meshStandardMaterial
                color="#635596"
                emissive="#8a7cb8"
                emissiveIntensity={0.42}
                transparent
                opacity={0.74}
                metalness={0.3}
                roughness={0.2}
              />
            </mesh>
            <BoxEdge args={[0.565, 0.525, 0.565]} color="#d2cce6" />
          </group>
        ))}
      </group>

      {vmPositions.length > 0 &&
        displayCores.map((c) => {
          if (!activeCoreIndices.has(c.index) && !switchingCoreIndices.has(c.index)) return null;
          const vmPos = vmPositions[c.index % vmPositions.length]!;
          return (
            <Line
              key={`beam-${c.index}`}
              points={[
                [vmPos[0], 0.65, vmPos[2]],
                [c.pos[0], -0.38, c.pos[2]],
              ]}
              color={switchingCoreIndices.has(c.index) ? '#aea2d8' : '#8bb0c9'}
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
  const themeMode = useThemeMode();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [mappingSubTab, setMappingSubTab] = useState<MappingSubTab>('mapping');
  const [showLabIntro, setShowLabIntro] = useState(false);

  // Screen 08 Configuration state
  const [coreCount, setCoreCount] = useState<number>(8);
  const [hostRamMiB, setHostRamMiB] = useState<number>(16384);
  const [scheduler, setScheduler] = useState<SchedulerAlgorithm>('RoundRobin');
  const [quantumTicks, setQuantumTicks] = useState<number>(4);
  const [higherNumberHigherPriority, setHigherNumberHigherPriority] = useState<boolean>(false);
  const [cpuShareQuotaPct, setCpuShareQuotaPct] = useState<number>(100);
  const [vmCount, setVmCount] = useState<number>(4);
  const [vcpusPerVm, setVcpusPerVm] = useState<number>(2);
  const [vmRamMiB, setVmRamMiB] = useState<number>(2048);
  const [useCustomWorkloads, setUseCustomWorkloads] = useState<boolean>(false);
  const [customProcesses, setCustomProcesses] = useState<
    Array<{ id: number; name: string; arrivalTick: number; burstTicks: number; priority: number; weight: number }>
  >([
    { id: 1, name: 'ingress-rpc', arrivalTick: 0, burstTicks: 6, priority: 2, weight: 150 },
    { id: 2, name: 'batch-encode', arrivalTick: 0, burstTicks: 10, priority: 6, weight: 100 },
    { id: 3, name: 'cache-flush', arrivalTick: 2, burstTicks: 4, priority: 1, weight: 200 },
  ]);
  const [showWorkloadConfig, setShowWorkloadConfig] = useState<boolean>(false);
  const [configValidation, setConfigValidation] = useState<string | null>(null);
  const [selectedVmIdx, setSelectedVmIdx] = useState<number | null>(null);
  const [trapInstruction, setTrapInstruction] = useState<string>('CPUID');
  const [showHypervisorControls, setShowHypervisorControls] = useState<boolean>(false);

  // Live utilization history captured strictly from genuine C++ simulation ticks
  const [utilHistory, setUtilHistory] = useState<{ timeMs: number; utilPct: number }[]>([]);

  useEffect(() => {
    if (!snap) {
      setUtilHistory([]);
      return;
    }
    const timeMs = Math.round(snap.clock.timeUs / 1000);
    const utilPct = Math.round(snap.metrics?.totalUtilizationPct ?? 0);
    if (snap.clock.tick === 0) {
      setUtilHistory([{ timeMs: 0, utilPct: 0 }]);
      return;
    }
    setUtilHistory((prev) => {
      // Seed historical per-tick utilization from C++ timeline when entering mid-simulation.
      const timeline = snap.timeline ?? [];
      if (prev.length <= 1 && timeline.length > 0) {
        const byTick = new Map<number, { busy: number; total: number }>();
        for (const seg of timeline) {
          const entry = byTick.get(seg.startTick) ?? { busy: 0, total: 0 };
          entry.total += 1;
          if (seg.state === 'executing') entry.busy += 1;
          byTick.set(seg.startTick, entry);
        }
        const derived = Array.from(byTick.entries())
          .sort((a, b) => a[0] - b[0])
          .slice(-24)
          .map(([tick, c]) => ({
            timeMs: Math.round(((tick + 1) * snap.clock.timestepUs) / 1000),
            utilPct: c.total > 0 ? Math.round((c.busy / c.total) * 100) : 0,
          }));
        if (derived.length > 0) {
          return derived;
        }
      }
      const filtered = prev.filter((p) => p.timeMs !== timeMs);
      return [...filtered, { timeMs, utilPct }].slice(-24);
    });
  }, [snap?.epoch, snap?.clock.tick, snap?.clock.timeUs, snap?.metrics?.totalUtilizationPct, snap?.timeline]);

  const handleRunSimulation = async () => {
    const numHosts = coreCount >= 6 ? 2 : 1;
    const maxVmsPerHost = Math.ceil(vmCount / numHosts);
    if (vmRamMiB < 256 || maxVmsPerHost * vmRamMiB > hostRamMiB) {
      setConfigValidation(
        `Insufficient host RAM: ${maxVmsPerHost} VM(s) × ${vmRamMiB} MiB exceeds ${hostRamMiB} MiB host RAM capacity.`,
      );
      return;
    }
    if (quantumTicks < 1 || quantumTicks > 1000) {
      setConfigValidation('RR / Fair Quantum must be between 1 and 1000 ticks.');
      return;
    }
    if (cpuShareQuotaPct < 10 || cpuShareQuotaPct > 100) {
      setConfigValidation('CPU Share Quota must be between 10% and 100%.');
      return;
    }
    if (useCustomWorkloads) {
      if (customProcesses.length === 0) {
        setConfigValidation('Add at least one custom process or switch back to Seeded Batch.');
        return;
      }
      for (const p of customProcesses) {
        if (!/^[A-Za-z0-9 _.-]{1,32}$/.test(p.name.trim()) || p.burstTicks < 1 || p.arrivalTick < 0) {
          setConfigValidation(`Invalid process '${p.name}': check name (1–32 chars), arrival >= 0, burst >= 1.`);
          return;
        }
      }
    }

    setConfigValidation(null);
    setActiveTab('execution');
    if (link !== 'online') return;

    const savedHvType = snap?.cpuVirt?.hypervisorType ?? 'type1_bare_metal';
    const savedMode = snap?.cpuVirt?.mode ?? 'hardware_assisted';
    const seed = snap?.config.seed ?? 42;
    const coresPerHost = Math.max(1, Math.min(4, Math.ceil(coreCount / numHosts)));

    await engineStore.exec(async () => {
      await api.reset(seed, 1000);
      if (savedHvType !== 'type1_bare_metal' || savedMode !== 'hardware_assisted') {
        await api.configureCpuHypervisor({ hypervisorType: savedHvType, mode: savedMode });
      }
      await api.configureScheduler({
        algorithm: scheduler,
        quantumTicks,
        preemptive: scheduler !== 'FCFS' && scheduler !== 'SJF',
        higherNumberHigherPriority,
        contextSwitchOverheadTicks: 1,
      });
      if (cpuShareQuotaPct < 100) {
        await api.configureSecurityQuota({ vmId: 0, maxCpuSharePct: cpuShareQuotaPct });
      }

      const hostIds: number[] = [];
      for (let h = 0; h < numHosts; h++) {
        const res = await api.createHost({ name: `host-${h}`, cores: coresPerHost, ramMiB: hostRamMiB });
        const created = res.state.hosts[res.state.hosts.length - 1];
        if (created) hostIds.push(created.id);
      }

      const createdVmIds: number[] = [];
      for (let v = 0; v < vmCount; v++) {
        const hostId = hostIds[v % hostIds.length]!;
        const vmRes = await api.createVm({
          name: `VM-0${v + 1}`,
          hostId,
          vcpus: vcpusPerVm,
          ramMiB: vmRamMiB,
          priority: (v % 4) + 1,
          weight: (v + 1) * 100,
          startImmediately: true,
        });
        const newVm = vmRes.state.vms[vmRes.state.vms.length - 1];
        if (newVm) createdVmIds.push(newVm.id);
      }

      if (useCustomWorkloads && customProcesses.length > 0 && createdVmIds.length > 0) {
        for (let idx = 0; idx < customProcesses.length; idx++) {
          const p = customProcesses[idx]!;
          await api.createWorkload({
            vmId: createdVmIds[idx % createdVmIds.length]!,
            name: p.name.trim(),
            burstTicks: p.burstTicks,
            arrivalTick: p.arrivalTick,
            priority: p.priority,
            weight: p.weight,
          });
        }
      } else {
        await api.generateWorkloads({
          count: vmCount * vcpusPerVm * 2,
          minBurstTicks: 6,
          maxBurstTicks: 16,
          arrivalSpreadTicks: 6,
          prefix: 'cpu-lab',
        });
      }

      return api.step(8);
    });
  };

  const isOnline = link === 'online' && Boolean(snap);
  const allCores = snap?.hosts.flatMap((h) => h.cores) ?? [];
  const activeCoreIndices = useMemo(() => {
    const s = new Set<number>();
    allCores.forEach((c, idx) => {
      if (c.state === 'executing') s.add(idx);
    });
    return s;
  }, [allCores]);

  const switchingCoreIndices = useMemo(() => {
    const s = new Set<number>();
    allCores.forEach((c, idx) => {
      if (c.state === 'switching') s.add(idx);
    });
    return s;
  }, [allCores]);

  const liveVmCount = snap?.vms.length ?? 0;
  const liveVcpuCount = snap ? snap.vms.reduce((acc, v) => acc + v.vcpus.length, 0) : 0;
  const liveUtilPct = snap ? Math.round(snap.metrics?.totalUtilizationPct ?? 0) : 0;
  const liveTimeSec = snap ? (snap.clock.timeUs / 1_000_000).toFixed(3) : '0.000';
  const avgLatencyMs = snap?.metrics ? snap.metrics.avgTurnaroundTimeMs.toFixed(2) : '0.00';
  const throughputRate = snap?.metrics ? snap.metrics.throughputPer100Ticks.toFixed(2) : '0.00';
  const runState = snap ? (snap.run.state ?? snap.run.mode) : 'stopped';
  const isRunning = runState === 'running';
  const cpuVirt = snap?.cpuVirt;

  const sparkPoints = useMemo(() => {
    if (utilHistory.length === 0) return '2,30 138,30';
    if (utilHistory.length === 1) {
      const y = 32 - Math.round((utilHistory[0]!.utilPct / 100) * 28);
      return `2,${y} 138,${y}`;
    }
    return utilHistory
      .map((pt, i) => {
        const x = Math.round(2 + (i / Math.max(1, utilHistory.length - 1)) * 136);
        const y = Math.round(32 - (Math.min(100, Math.max(0, pt.utilPct)) / 100) * 28);
        return `${x},${y}`;
      })
      .join(' ');
  }, [utilHistory]);

  const vcpuMappings = useMemo(() => {
    const links: { vmIndex: number; vmName: string; coreIndex: number; color: string; active: boolean }[] = [];
    if (snap && snap.vms.length > 0 && allCores.length > 0) {
      snap.vms.forEach((vm, vIdx) => {
        const col = vIdx % 2 === 0 ? '#3d6b89' : '#635596';
        vm.vcpus.forEach((vc) => {
          const coreIdx = vc.coreId != null ? allCores.findIndex((c) => c.id === vc.coreId) : -1;
          if (coreIdx >= 0) {
            links.push({
              vmIndex: vIdx,
              vmName: vm.name,
              coreIndex: coreIdx,
              color: col,
              active: vc.state === 'running',
            });
          }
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
      cpuVirt: cpuVirt ?? null,
      configuration: {
        cores: allCores.length,
        scheduler: snap?.config.scheduler ?? scheduler,
        vmCount: liveVmCount,
        vcpus: liveVcpuCount,
      },
      metrics: snap?.metrics ?? null,
      snapshotDigest: snap?.digest ?? 'OFFLINE',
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
            className="s9-ctrl-btn"
            onClick={() => setShowLabIntro(true)}
            title="Replay CPU Virtualization Lab Introduction"
          >
            <RotateCcw size={12} />
            <span>Replay Lab Intro</span>
          </button>
          <button
            type="button"
            className="s9-ctrl-btn"
            onClick={toggleThemeMode}
            title={`Switch to ${themeMode === 'light' ? 'Dark' : 'Light'} Workspace`}
          >
            {themeMode === 'light' ? <Moon size={12} /> : <Sun size={12} />}
            <span>{themeMode === 'light' ? 'Dark' : 'Light'}</span>
          </button>
          <span className="lab-ws-sim-badge">
            SIMULATED // {isOnline ? `${cpuVirt?.hypervisorType === 'type2_hosted' ? 'TYPE-2' : 'TYPE-1'} · C++17 ENGINE` : `ENGINE ${link.toUpperCase()}`}
          </span>
          <button
            type="button"
            className="lab-ws-icon-btn"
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
              ['floorplan', 'Physical Die & Rings', Layers],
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
            <div className="lab-ws-quick-title">Related Laboratories</div>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/host-explorer')}>
              3D Silicon Die Inspector
            </button>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/vm-manager')}>
              VM &amp; Workload Manager
            </button>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/scheduler')}>
              Scheduler &amp; Gantt Lab
            </button>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/paging')}>
              Paging &amp; Frame Pool
            </button>
            <button type="button" className="lab-ws-sublink" onClick={() => navigate('/labs/experiments')}>
              6-Scheduler Benchmark
            </button>
          </div>
        </aside>

        {/* MAIN LABORATORY STAGE (Smooth Transitions Between Screens 08, 09, 10, 11) */}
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
                    CPUs (vCPUs), how Trap-and-Emulate, Binary Translation, and VT-x/AMD-V operate, and how cores are scheduled.
                  </p>
                </div>

                <div className="overview-cards-grid">
                  <div className="overview-step-card" onClick={() => setActiveTab('configuration')}>
                    <span className="ov-step-num">STAGE 01 · SCREEN 08</span>
                    <h3>Configuration &amp; 3D Architecture</h3>
                    <p>Configure physical CPU cores, choose Type-1/2 hypervisor mode, and provision virtual machines.</p>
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
                    <p>Analyze simulated CPU utilization over time, burst throughput, turnaround latency, and export JSON reports.</p>
                  </div>
                </div>

                <ConceptSectionGrid
                  title="Key Virtualization Concepts"
                  items={[
                    {
                      badge: 'CONCEPT 01 // TYPE 1 vs TYPE 2',
                      title: 'Bare-Metal vs. Hosted Hypervisors',
                      body: 'Type 1 hypervisors run directly on physical CPU sockets without a host kernel intermediary; Type 2 hypervisors multiplex through a host OS kernel, adding ring-crossing overhead.',
                    },
                    {
                      badge: 'CONCEPT 02 // EXECUTION MODES',
                      title: 'Trap-and-Emulate, Binary Translation & VT-x',
                      body: 'Trap-and-Emulate exits privileged instructions via Ring-0 traps; Binary Translation rewrites sensitive blocks; Hardware-Assisted VT-x adds VMX Root vs Non-Root modes.',
                    },
                    {
                      badge: 'CONCEPT 03 // MULTIPLEXING',
                      title: 'vCPU Overcommitment & Affinity',
                      body: 'When virtual CPUs exceed physical cores (overcommit > 1.0x), time-slicing rotates vCPUs between Ready and Running while honoring CPU pinning masks.',
                    },
                  ]}
                />

                <div>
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
                <div className="s8-header-row">
                  <div className="s8-header">
                    <h1>CPU Virtualization Lab</h1>
                    <p>
                      Explore how a physical CPU is virtualized into isolated virtual CPUs using a hypervisor.
                    </p>
                  </div>
                  <div className="s8-inline-metrics mono">
                    <span>{cpuVirt?.hypervisorType === 'type2_hosted' ? 'Type 2 Hosted' : 'Type 1 Bare Metal'}</span>
                    <span>·</span>
                    <span>Exits: {cpuVirt?.vmExits ?? 0}</span>
                    <span>·</span>
                    <span>Overcommit: {cpuVirt ? `${cpuVirt.cpuOvercommitRatio.toFixed(2)}×` : '—'}</span>
                  </div>
                </div>

                {/* Unboxed Prominent 3D CPU Architecture Stage */}
                <div className="s8-3d-canvas-frame">
                  <Canvas camera={{ position: [0, 1.35, 5.2], fov: 35 }} dpr={ADAPTIVE_DPR}>
                    <color attach="background" args={['#10121a']} />
                    <fog attach="fog" args={['#10121a', 6, 14]} />
                    <hemisphereLight args={['#eef2f6', '#10121a', 0.92]} />
                    <directionalLight position={[4, 7, 5]} intensity={1.35} color="#f8fafc" />
                    <pointLight position={[-2, 1, 2]} intensity={1.15} color="#7aa3bf" distance={7} />
                    <pointLight position={[2, 1.5, 2]} intensity={1.05} color="#a396cf" distance={7} />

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
                    <div className="s8-config-group-title">Host &amp; Scheduler Configuration</div>
                    <div className="s8-config-fields" style={{ flexWrap: 'wrap' }}>
                      <label className="s8-field">
                        <ParamHint label="Cores:" hint="Total physical cores across 1–2 host sockets" />
                        <select
                          value={coreCount}
                          onChange={(e) => setCoreCount(Number(e.target.value))}
                          className="s8-select"
                        >
                          <option value={8}>8 (2 Hosts × 4c)</option>
                          <option value={6}>6 (2 Hosts × 3c)</option>
                          <option value={4}>4 (1 Host × 4c)</option>
                          <option value={2}>2 (1 Host × 2c)</option>
                        </select>
                      </label>

                      <label className="s8-field">
                        <ParamHint label="Host RAM" unit="MiB" hint="Physical DRAM per host socket" />
                        <select
                          value={hostRamMiB}
                          onChange={(e) => setHostRamMiB(Number(e.target.value))}
                          className="s8-select"
                        >
                          <option value={8192}>8,192 MiB</option>
                          <option value={16384}>16,384 MiB</option>
                          <option value={32768}>32,768 MiB</option>
                        </select>
                      </label>

                      <label className="s8-field">
                        <ParamHint label="Scheduler" hint="Determines ready-queue ordering & preemption across physical cores" />
                        <select
                          value={scheduler}
                          onChange={(e) => setScheduler(e.target.value as SchedulerAlgorithm)}
                          className="s8-select"
                        >
                          <option value="FCFS">FCFS</option>
                          <option value="RoundRobin">Round Robin</option>
                          <option value="Priority">Priority</option>
                          <option value="SJF">SJF</option>
                          <option value="SRTF">SRTF</option>
                          <option value="WeightedFair">Weighted Fair</option>
                        </select>
                      </label>

                      <label className="s8-field">
                        <ParamHint label="Quantum" unit="t" hint="Time slice before Round Robin rotation" />
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          className="s8-select mono"
                          style={{ width: 64 }}
                          value={quantumTicks}
                          onChange={(e) => setQuantumTicks(Number(e.target.value))}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="s8-config-group">
                    <div className="s8-config-group-title">VM &amp; Quota Configuration</div>
                    <div className="s8-config-fields" style={{ flexWrap: 'wrap' }}>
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

                      <label className="s8-field">
                        <ParamHint label="VM RAM" unit="MiB" hint="Memory reserved per VM (validated against Host RAM)" />
                        <select
                          value={vmRamMiB}
                          onChange={(e) => setVmRamMiB(Number(e.target.value))}
                          className="s8-select"
                        >
                          <option value={1024}>1,024 MiB</option>
                          <option value={2048}>2,048 MiB</option>
                          <option value={4096}>4,096 MiB</option>
                          <option value={8192}>8,192 MiB</option>
                        </select>
                      </label>

                      <label className="s8-field">
                        <ParamHint label="CPU Quota" unit="%" hint="Security Manager CPU share limit template [%]" />
                        <input
                          type="number"
                          min={10}
                          max={100}
                          className="s8-select mono"
                          style={{ width: 64 }}
                          value={cpuShareQuotaPct}
                          onChange={(e) => setCpuShareQuotaPct(Number(e.target.value))}
                        />
                      </label>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="s9-ctrl-btn"
                      onClick={() => setShowWorkloadConfig((v) => !v)}
                    >
                      <Layers size={13} />
                      <span>
                        {useCustomWorkloads
                          ? `Custom Processes (${customProcesses.length})`
                          : showWorkloadConfig
                            ? 'Hide Processes & Priority'
                            : 'Processes & Priority'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="s9-ctrl-btn"
                      onClick={() => setShowHypervisorControls((v) => !v)}
                    >
                      <Sliders size={13} />
                      <span>{showHypervisorControls ? 'Hide Mode & Traps' : 'Hypervisor Mode & Traps'}</span>
                    </button>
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

                  {configValidation && (
                    <div className="err" style={{ gridColumn: '1 / -1', margin: 0 }}>
                      <strong>VALIDATION:</strong>
                      <span>{configValidation}</span>
                      <button type="button" onClick={() => setConfigValidation(null)}>
                        Dismiss
                      </button>
                    </div>
                  )}

                  {showWorkloadConfig && (
                    <div className="s8-advanced-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                          <label className="s8-field">
                            <span>Workload Source:</span>
                            <select
                              className="s8-select"
                              value={useCustomWorkloads ? 'custom' : 'rng'}
                              onChange={(e) => setUseCustomWorkloads(e.target.value === 'custom')}
                            >
                              <option value="rng">Seeded RNG Batch (Auto)</option>
                              <option value="custom">Custom Process Queue (User Defined)</option>
                            </select>
                          </label>
                          <label className="s8-field">
                            <span>Priority Order:</span>
                            <select
                              className="s8-select"
                              value={higherNumberHigherPriority ? 'high' : 'low'}
                              onChange={(e) => setHigherNumberHigherPriority(e.target.value === 'high')}
                            >
                              <option value="low">Lower # = Higher Priority (0 best)</option>
                              <option value="high">Higher # = Higher Priority (99 best)</option>
                            </select>
                          </label>
                        </div>
                        {useCustomWorkloads && (
                          <button
                            type="button"
                            className="s9-ctrl-btn primary"
                            onClick={() =>
                              setCustomProcesses((prev) => [
                                ...prev,
                                {
                                  id: Date.now(),
                                  name: `task-${prev.length + 1}`,
                                  arrivalTick: 0,
                                  burstTicks: 5,
                                  priority: 3,
                                  weight: 100,
                                },
                              ])
                            }
                          >
                            <Plus size={12} /> Add Custom Process
                          </button>
                        )}
                      </div>

                      {useCustomWorkloads && (
                        <div className="table-scroll">
                          <table className="grid">
                            <thead>
                              <tr>
                                <th>Process Name</th>
                                <th className="num">Arrival (t)</th>
                                <th className="num">Burst (t)</th>
                                <th className="num">Priority (0–99)</th>
                                <th className="num">Weight</th>
                                <th className="num">Remove</th>
                              </tr>
                            </thead>
                            <tbody>
                              {customProcesses.map((p) => (
                                <tr key={p.id}>
                                  <td>
                                    <input
                                      className="inp mono"
                                      value={p.name}
                                      onChange={(e) =>
                                        setCustomProcesses((list) =>
                                          list.map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)),
                                        )
                                      }
                                      style={{ width: 140, padding: '2px 6px' }}
                                    />
                                  </td>
                                  <td className="num">
                                    <input
                                      type="number"
                                      min={0}
                                      className="inp mono"
                                      value={p.arrivalTick}
                                      onChange={(e) =>
                                        setCustomProcesses((list) =>
                                          list.map((x) =>
                                            x.id === p.id ? { ...x, arrivalTick: Number(e.target.value) } : x,
                                          ),
                                        )
                                      }
                                      style={{ width: 70, padding: '2px 6px' }}
                                    />
                                  </td>
                                  <td className="num">
                                    <input
                                      type="number"
                                      min={1}
                                      className="inp mono"
                                      value={p.burstTicks}
                                      onChange={(e) =>
                                        setCustomProcesses((list) =>
                                          list.map((x) =>
                                            x.id === p.id ? { ...x, burstTicks: Number(e.target.value) } : x,
                                          ),
                                        )
                                      }
                                      style={{ width: 70, padding: '2px 6px' }}
                                    />
                                  </td>
                                  <td className="num">
                                    <input
                                      type="number"
                                      min={0}
                                      max={99}
                                      className="inp mono"
                                      value={p.priority}
                                      onChange={(e) =>
                                        setCustomProcesses((list) =>
                                          list.map((x) =>
                                            x.id === p.id ? { ...x, priority: Number(e.target.value) } : x,
                                          ),
                                        )
                                      }
                                      style={{ width: 70, padding: '2px 6px' }}
                                    />
                                  </td>
                                  <td className="num">
                                    <input
                                      type="number"
                                      min={1}
                                      max={10000}
                                      className="inp mono"
                                      value={p.weight}
                                      onChange={(e) =>
                                        setCustomProcesses((list) =>
                                          list.map((x) =>
                                            x.id === p.id ? { ...x, weight: Number(e.target.value) } : x,
                                          ),
                                        )
                                      }
                                      style={{ width: 80, padding: '2px 6px' }}
                                    />
                                  </td>
                                  <td className="num">
                                    <button
                                      type="button"
                                      className="btn-xs danger"
                                      disabled={customProcesses.length <= 1}
                                      onClick={() =>
                                        setCustomProcesses((list) => list.filter((x) => x.id !== p.id))
                                      }
                                    >
                                      Remove
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {showHypervisorControls && (
                    <div className="s8-advanced-row">
                      <label className="s8-field">
                        <span>Hypervisor Type:</span>
                        <select
                          className="s8-select"
                          disabled={busy || !isOnline}
                          value={cpuVirt?.hypervisorType ?? 'type1_bare_metal'}
                          onChange={(e) =>
                            engineStore.exec(() =>
                              api.configureCpuHypervisor({ hypervisorType: e.target.value as HypervisorType }),
                            )
                          }
                        >
                          <option value="type1_bare_metal">Type 1 — Bare-Metal Hypervisor</option>
                          <option value="type2_hosted">Type 2 — Hosted VMM</option>
                        </select>
                      </label>

                      <label className="s8-field">
                        <span>Execution Mode:</span>
                        <select
                          className="s8-select"
                          disabled={busy || !isOnline}
                          value={cpuVirt?.mode ?? 'hardware_assisted'}
                          onChange={(e) =>
                            engineStore.exec(() =>
                              api.configureCpuHypervisor({ mode: e.target.value as CpuVirtMode }),
                            )
                          }
                        >
                          <option value="hardware_assisted">Hardware-Assisted (VT-x / AMD-V)</option>
                          <option value="trap_and_emulate">Trap-and-Emulate (Ring Trap)</option>
                          <option value="binary_translation">Dynamic Binary Translation</option>
                        </select>
                      </label>

                      <div className="s8-field">
                        <select
                          className="s8-select"
                          value={trapInstruction}
                          onChange={(e) => setTrapInstruction(e.target.value)}
                        >
                          <option value="CPUID">CPUID (Leaf Inspection)</option>
                          <option value="MOV CR3">MOV CR3 (Page Directory)</option>
                          <option value="HLT">HLT (Idle Halt)</option>
                          <option value="IN/OUT">IN/OUT (Port I/O)</option>
                          <option value="WRMSR">WRMSR (Model Specific Reg)</option>
                        </select>
                        <button
                          type="button"
                          className="s9-ctrl-btn primary"
                          disabled={busy || !isOnline || !snap?.vms.length}
                          onClick={() => {
                            const vmId = snap?.vms[0]?.id;
                            if (vmId != null) {
                              engineStore.exec(() =>
                                api.configureCpuHypervisor({ simulateTrapVmId: vmId, instruction: trapInstruction }),
                              );
                            }
                          }}
                        >
                          <Zap size={13} /> Trigger VM-Exit Trap
                        </button>
                      </div>
                      {cpuVirt?.lastTrapInstruction && (
                        <span className="mono dim" style={{ fontSize: 11.5 }}>
                          Last trap: <strong>{cpuVirt.lastTrapInstruction}</strong> · Ring traps: {cpuVirt.ringTraps} · BT blocks: {cpuVirt.translatedBlocks}
                        </span>
                      )}
                    </div>
                  )}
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
                      disabled={busy || !isOnline}
                      onClick={() => engineStore.exec(() => api.step(1))}
                    >
                      <StepForward size={13} /> +1 Tick
                    </button>
                    <button
                      type="button"
                      className="s9-ctrl-btn"
                      disabled={busy || !isOnline}
                      onClick={() => engineStore.exec(() => api.step(10))}
                    >
                      <StepForward size={13} /> +10 Ticks
                    </button>
                    <button
                      type="button"
                      className="s9-ctrl-btn primary"
                      disabled={busy || !isOnline}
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
                      <color attach="background" args={['#10121a']} />
                      <hemisphereLight args={['#eef2f6', '#10121a', 0.92]} />
                      <directionalLight position={[4, 8, 5]} intensity={1.35} color="#f8fafc" />
                      <pointLight position={[0, 0.5, 2]} intensity={1.2} color="#7aa3bf" distance={7} />
                      <pointLight position={[0, 1.5, -1]} intensity={1.05} color="#a396cf" distance={7} />

                      <LiveExecutionMatrix3DScene
                        activeCoreIndices={activeCoreIndices}
                        switchingCoreIndices={switchingCoreIndices}
                        vmCount={liveVmCount}
                        coreCount={allCores.length}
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
                      <span className="s9-metric-lbl">vCPUs Provisioned</span>
                      <span className="s9-metric-val mono">{liveVcpuCount}</span>
                    </div>

                    <div className="s9-metric-block">
                      <span className="s9-metric-lbl">
                        CPU Util. <small>(Simulated)</small>
                      </span>
                      <span className="s9-metric-val mono">{liveUtilPct}%</span>
                      <svg viewBox="0 0 140 36" className="s9-sparkline" fill="none">
                        <polyline
                          points={sparkPoints}
                          stroke="var(--brand)"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>
                  </div>
                </div>

                <div className="s9-pipeline-stepper">
                  {(() => {
                    const allCompleted = Boolean(
                      snap?.metrics &&
                      snap.metrics.totalWorkloads > 0 &&
                      snap.metrics.completedWorkloads === snap.metrics.totalWorkloads,
                    );
                    const hasTicked = Boolean(snap && snap.clock.tick > 0);
                    const execDone = Boolean(snap && (allCompleted || snap.clock.tick > 4));
                    return [
                      { label: 'Initialize', status: snap && snap.hosts.length > 0 ? 'done' : 'pending' },
                      { label: 'Map vCPUs', status: liveVcpuCount > 0 ? 'done' : 'pending' },
                      { label: 'Schedule', status: execDone ? 'done' : hasTicked ? 'active' : 'pending' },
                      { label: 'Execute', status: allCompleted || execDone ? 'done' : hasTicked ? 'active' : 'pending' },
                      { label: 'Complete', status: allCompleted ? 'done' : 'pending' },
                    ];
                  })().map((st, idx) => (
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

            {/* SCREEN 10 — VISUALIZATION (vCPU MAPPING, UTILIZATION, TIMELINE) */}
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
                        {(snap?.vms ?? []).map((vmObj, vIdx) => {
                          const isSel = selectedVmIdx === vIdx;
                          return (
                            <button
                              key={vmObj.id}
                              type="button"
                              className={`s10-vm-node ${isSel ? 'selected' : ''}`}
                              onClick={() => setSelectedVmIdx(isSel ? null : vIdx)}
                            >
                              <span className="s10-vm-title">{vmObj.name}</span>
                            </button>
                          );
                        })}
                        {(!snap || snap.vms.length === 0) && (
                          <div className="dim mono" style={{ fontSize: 12 }}>
                            No VMs provisioned
                          </div>
                        )}
                      </div>

                      <div className="s10-curves-canvas">
                        <svg viewBox="0 0 420 380" preserveAspectRatio="none" className="s10-svg">
                          {vcpuMappings.map((m, idx) => {
                            const vmCountSafe = Math.max(1, snap?.vms.length ?? 1);
                            const coreCountSafe = Math.max(1, allCores.length);
                            const y1 = ((m.vmIndex + 0.5) / vmCountSafe) * 380;
                            const y2 = ((m.coreIndex + 0.5) / coreCountSafe) * 380;
                            const dimmed = selectedVmIdx !== null && selectedVmIdx !== m.vmIndex;
                            const d = `M 6 ${y1} C 185 ${y1}, 235 ${y2}, 414 ${y2}`;
                            return (
                              <g key={idx} style={{ opacity: dimmed ? 0.18 : 0.92 }}>
                                <path d={d} stroke={m.color} strokeWidth={m.active ? 2.6 : 1.5} fill="none" />
                                <circle cx="6" cy={y1} r="4" fill={m.color} />
                                <circle cx="414" cy={y2} r="4" fill={m.color} />
                              </g>
                            );
                          })}
                        </svg>
                      </div>

                      <div className="s10-core-col">
                        {allCores.map((liveCore, cIdx) => {
                          const isExec = activeCoreIndices.has(cIdx);
                          const dotCol = isExec ? 'var(--st-ok)' : 'var(--st-idle)';
                          return (
                            <div key={liveCore.id} className="s10-core-node">
                              <span className="s10-core-dot" style={{ background: dotCol }} />
                              <span className="s10-core-name">Core {cIdx}</span>
                              <span className="s10-core-util mono">
                                {Math.round(liveCore.utilization * 100)}%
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
                      {allCores.slice(0, 8).map((liveCore, cIdx) => {
                        const pct = Math.round(liveCore.utilization * 100);
                        return (
                          <div key={liveCore.id} className="s10-util-card">
                            <div className="s10-util-head">
                              <span>Physical Core {cIdx}</span>
                              <span className="mono" style={{ color: 'var(--brand)' }}>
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

            {/* PHYSICAL DIE & PRIVILEGE RINGS TAB */}
            {activeTab === 'floorplan' && (
              <motion.div
                key="tab-floorplan"
                className="s8-workspace-panel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="s8-header">
                  <h1>3D Silicon Die &amp; Privilege Rings</h1>
                  <p>Inspect physical core execution states and toggle maintenance faults interactively.</p>
                </div>

                {snap ? (
                  <>
                    {/* Unboxed 3D Data-Center / Socket Viewport */}
                    <Nexus3DCanvas snap={snap} />
                    <Floorplan snap={snap} />
                    <div className="vs-card">
                      <h3 style={{ fontSize: 15, marginBottom: 12 }}>Physical Core Fault / Maintenance Toggles</h3>
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        {allCores.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className={`s9-ctrl-btn ${c.state === 'disabled' ? 'primary' : ''}`}
                            disabled={busy || (c.state !== 'idle' && c.state !== 'disabled')}
                            onClick={() => engineStore.exec(() => api.toggleCore(c.id))}
                          >
                            <Cpu size={13} /> Host {c.hostId}/c{c.index}: {c.state === 'disabled' ? 'Disabled (Enable)' : c.state}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="empty-row">Connect to C++17 engine to inspect physical sockets and silicon floorplans.</div>
                )}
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
                    <span className="s11-kpi-val mono">{throughputRate}</span>
                    <span className="s11-kpi-sub">jobs / 100 ticks (Simulated)</span>
                  </div>

                  <div className="s11-kpi-card">
                    <span className="s11-kpi-lbl">Avg. Latency</span>
                    <span className="s11-kpi-val mono">{avgLatencyMs} ms</span>
                    <span className="s11-kpi-sub">Simulated Turnaround</span>
                  </div>
                </div>

                {snap && (
                  <InsightBanner
                    title="CPU Execution & Scheduler Interpretation"
                    tone={liveUtilPct >= 60 ? 'good' : 'info'}
                    badges={[
                      `${snap.config.scheduler}`,
                      `${snap.metrics?.totalContextSwitches ?? 0} ctx sw`,
                      `${cpuVirt?.vmExits ?? 0} VM exits`,
                    ]}
                    summary={`Under ${snap.config.scheduler}, ${snap.metrics?.completedWorkloads ?? 0}/${snap.metrics?.totalWorkloads ?? 0} workloads finished in ${snap.clock.tick} ticks (avg waiting ${(snap.metrics?.avgWaitingTicks ?? 0).toFixed(2)}t, response ${(snap.metrics?.avgResponseTicks ?? 0).toFixed(2)}t, Jain fairness ${(snap.metrics?.jainFairnessIndex ?? 1).toFixed(3)}). CPU overcommit ratio is ${(cpuVirt?.cpuOvercommitRatio ?? 0).toFixed(2)}x across ${allCores.length} physical cores.`}
                  />
                )}

                <div className="s11-chart-card">
                  <div className="s11-chart-title">CPU Utilization Over Time (Simulated)</div>
                  <div className="s11-chart-box">
                    <ResponsiveContainer width="100%" height={220}>
                      <AreaChart data={utilHistory} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="s11RefinedFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.34} />
                            <stop offset="100%" stopColor="var(--cyan)" stopOpacity={0.04} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                        <XAxis
                          dataKey="timeMs"
                          stroke="var(--text-faint)"
                          tick={{ fill: 'var(--text-dim)', fontSize: 11 }}
                          tickFormatter={(v) => `${v} ms`}
                        />
                        <YAxis
                          domain={[0, 100]}
                          ticks={[0, 25, 50, 75, 100]}
                          stroke="var(--text-faint)"
                          tick={{ fill: 'var(--text-dim)', fontSize: 11 }}
                          tickFormatter={(v) => `${v}%`}
                        />
                        <Tooltip
                          contentStyle={{
                            background: 'var(--panel-solid)',
                            border: '1px solid var(--line-strong)',
                            borderRadius: 8,
                            color: 'var(--text)',
                            fontSize: 12,
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="utilPct"
                          name="Simulated CPU Util %"
                          stroke="var(--brand)"
                          strokeWidth={2.4}
                          fill="url(#s11RefinedFill)"
                          isAnimationActive
                          animationDuration={450}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {snap && snap.workloads.length > 0 && (
                  <div className="s11-chart-card">
                    <div className="s11-chart-title">
                      Process Execution Breakdown ({snap.workloads.filter((w) => w.state === 'completed').length}/
                      {snap.workloads.length} Completed)
                    </div>
                    <div className="table-scroll">
                      <table className="grid">
                        <thead>
                          <tr>
                            <th>Process</th>
                            <th className="num">Arrival</th>
                            <th className="num">Burst</th>
                            <th className="num">Prio / Wt</th>
                            <th>State</th>
                            <th className="num">Waiting</th>
                            <th className="num">Response</th>
                            <th className="num">Turnaround</th>
                          </tr>
                        </thead>
                        <tbody>
                          {snap.workloads.map((w) => (
                            <tr key={w.id}>
                              <td className="mono">{w.name}</td>
                              <td className="num mono">t{w.arrivalTick}</td>
                              <td className="num mono">{w.burstTicks}t</td>
                              <td className="num mono faint">p{w.priority} · w{w.weight ?? 100}</td>
                              <td className="mono">{w.state}</td>
                              <td className="num mono">{w.waitingTicks != null ? `${w.waitingTicks}t` : '—'}</td>
                              <td className="num mono">{w.responseTicks != null ? `${w.responseTicks}t` : '—'}</td>
                              <td className="num mono">{w.turnaroundTicks != null ? `${w.turnaroundTicks}t` : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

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
