import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls, PerspectiveCamera, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { api, ApiError } from '../api/rest';
import type { MigrationSession, MigrationStateName, Snapshot } from '../api/types';
import { ADAPTIVE_DPR, BoxEdge, dampScalar } from '../components/three/threeUtils';

interface Props {
  snapshot: Snapshot | null;
  onSnapshot: (s: Snapshot) => void;
  onError: (msg: string | null) => void;
  onReplayTransition?: () => void;
}

const MIGRATION_PHASES: Array<{ state: MigrationStateName; label: string }> = [
  { state: 'IDLE', label: '1. Idle' },
  { state: 'PREPARING', label: '2. Preparing' },
  { state: 'COPYING_MEMORY', label: '3. Initial RAM Copy' },
  { state: 'ITERATIVE_PRECOPY', label: '4. Iterative Pre-Copy' },
  { state: 'STOP_AND_COPY', label: '5. Stop & Copy' },
  { state: 'TRANSFERRING_STATE', label: '6. vCPU/Device State' },
  { state: 'ACTIVATING_DESTINATION', label: '7. Activate Target' },
  { state: 'COMPLETED', label: '8. Completed' },
];

function DualHostMigration3D({ session }: { session: MigrationSession }) {
  const vmGroupRef = useRef<THREE.Group>(null);
  const packet1Ref = useRef<THREE.Mesh>(null);
  const packet2Ref = useRef<THREE.Mesh>(null);
  const packet3Ref = useRef<THREE.Mesh>(null);
  const phaseTimeRef = useRef(0);

  const isFailed = session.state === 'FAILED' || session.state === 'CANCELLED';
  const isCompleted = session.state === 'COMPLETED';
  const isPausedPhase =
    session.state === 'STOP_AND_COPY' ||
    session.state === 'TRANSFERRING_STATE' ||
    session.state === 'ACTIVATING_DESTINATION';
  const isTransferring =
    session.state === 'COPYING_MEMORY' ||
    session.state === 'ITERATIVE_PRECOPY' ||
    session.state === 'STOP_AND_COPY' ||
    session.state === 'TRANSFERRING_STATE';

  const targetVmX = useMemo(() => {
    switch (session.state) {
      case 'IDLE':
      case 'PREPARING':
      case 'FAILED':
      case 'CANCELLED':
        return -4.4;
      case 'COPYING_MEMORY':
        return -2.8;
      case 'ITERATIVE_PRECOPY':
        return -1.1;
      case 'STOP_AND_COPY':
        return 0.6;
      case 'TRANSFERRING_STATE':
        return 2.1;
      case 'ACTIVATING_DESTINATION':
        return 3.5;
      case 'COMPLETED':
        return 4.4;
    }
  }, [session.state]);

  const bridgeColor = isFailed
    ? '#f43f5e'
    : isCompleted
      ? '#10b981'
      : isPausedPhase
        ? '#f59e0b'
        : '#38bdf8';

  useFrame((_, dt) => {
    phaseTimeRef.current = (phaseTimeRef.current + dt * (session.paused ? 0 : 0.75)) % 1;
    if (vmGroupRef.current) {
      vmGroupRef.current.position.x = dampScalar(vmGroupRef.current.position.x, targetVmX, 5, dt);
      vmGroupRef.current.position.y =
        1.55 + Math.sin(phaseTimeRef.current * Math.PI * 2) * (isPausedPhase ? 0.02 : 0.08);
    }

    const updatePacket = (mesh: THREE.Mesh | null, offset: number) => {
      if (!mesh) return;
      const t = (phaseTimeRef.current + offset) % 1;
      mesh.position.set(
        -4.1 + t * 8.2,
        0.55 + Math.sin(t * Math.PI) * 1.15,
        (offset - 0.33) * 0.65,
      );
      mesh.visible = isTransferring && !session.paused;
    };

    updatePacket(packet1Ref.current, 0.0);
    updatePacket(packet2Ref.current, 0.33);
    updatePacket(packet3Ref.current, 0.66);
  });

  const dirtyRatio =
    session.metrics.vmMemoryMiB > 0
      ? Math.min(1, session.metrics.remainingDirtyMiB / session.metrics.vmMemoryMiB)
      : 0;

  return (
    <group>
      <PerspectiveCamera makeDefault position={[0, 5.1, 11.8]} fov={40} />
      <OrbitControls
        enablePan={false}
        minPolarAngle={0.35}
        maxPolarAngle={1.38}
        minDistance={8}
        maxDistance={16}
      />

      <ambientLight intensity={0.72} />
      <directionalLight position={[7, 13, 9]} intensity={1.35} color="#bae6fd" />
      <pointLight position={[-4.5, 3.5, 3]} intensity={1.1} color="#38bdf8" />
      <pointLight position={[4.5, 3.5, 3]} intensity={1.1} color={bridgeColor} />

      <gridHelper args={[20, 24, '#1e3a8a', '#0f172a']} position={[0, -1.5, 0]} />

      {/* Source Host Node */}
      <group position={[-4.4, 0, 0]}>
        <RoundedBox args={[3.2, 2.2, 2.0]} radius={0.09} smoothness={3}>
          <meshStandardMaterial color="#0c192c" metalness={0.68} roughness={0.26} />
        </RoundedBox>
        <BoxEdge args={[3.22, 2.22, 2.02]} color="#38bdf8" opacity={0.78} />

        {/* Memory Page Blocks on Source Host (Amber = Dirty Pages, Cyan = Clean Pages) */}
        {Array.from({ length: 8 }).map((_, i) => {
          const col = (i % 4) - 1.5;
          const row = i < 4 ? 0.35 : -0.35;
          const isDirty = i / 8 < dirtyRatio && !isCompleted;
          const c = isCompleted ? '#1e293b' : isDirty ? '#f59e0b' : '#0ea5e9';
          return (
            <mesh key={i} position={[col * 0.65, row, 1.02]}>
              <boxGeometry args={[0.5, 0.42, 0.08]} />
              <meshStandardMaterial color={c} emissive={c} emissiveIntensity={isDirty ? 0.75 : 0.25} />
            </mesh>
          );
        })}

        <Html position={[0, -1.52, 0]} center distanceFactor={11}>
          <div className="vs-3d-tag vs-3d-tag-cyan">
            <div className="vs-3d-tag-title">
              SOURCE HOST · {session.sourceHostName || `HOST #${session.config.sourceHostId}`}
            </div>
            <div className="vs-3d-tag-sub">
              Dirty Memory: {session.metrics.remainingDirtyMiB.toFixed(1)} MiB
            </div>
            <div className="vs-3d-tag-meta">
              RAM Util: {session.metrics.sourceHostRamUtilBeforePct.toFixed(0)}% →{' '}
              {session.metrics.sourceHostRamUtilAfterPct.toFixed(0)}%
            </div>
          </div>
        </Html>
      </group>

      {/* Destination Host Node */}
      <group position={[4.4, 0, 0]}>
        <RoundedBox args={[3.2, 2.2, 2.0]} radius={0.09} smoothness={3}>
          <meshStandardMaterial color="#0b1f2e" metalness={0.68} roughness={0.26} />
        </RoundedBox>
        <BoxEdge
          args={[3.22, 2.22, 2.02]}
          color={isCompleted ? '#10b981' : isFailed ? '#f43f5e' : '#38bdf8'}
          opacity={0.82}
        />

        {/* Synced Memory Blocks on Destination Host */}
        {Array.from({ length: 8 }).map((_, i) => {
          const col = (i % 4) - 1.5;
          const row = i < 4 ? 0.35 : -0.35;
          const synced = isCompleted || (isTransferring && i / 8 >= dirtyRatio);
          const c = synced ? '#10b981' : '#1e293b';
          return (
            <mesh key={i} position={[col * 0.65, row, 1.02]}>
              <boxGeometry args={[0.5, 0.42, 0.08]} />
              <meshStandardMaterial color={c} emissive={c} emissiveIntensity={synced ? 0.65 : 0.1} />
            </mesh>
          );
        })}

        <Html position={[0, -1.52, 0]} center distanceFactor={11}>
          <div
            className={`vs-3d-tag ${
              isCompleted ? 'vs-3d-tag-emerald' : isFailed ? 'vs-3d-tag-rose' : 'vs-3d-tag-cyan'
            }`}
          >
            <div className="vs-3d-tag-title">
              DESTINATION HOST · {session.destHostName || `HOST #${session.config.destHostId}`}
            </div>
            <div className="vs-3d-tag-sub">
              Transferred: {session.metrics.totalTransferredMiB.toFixed(1)} MiB (
              {session.metrics.totalPagesTransferred} pages)
            </div>
            <div className="vs-3d-tag-meta">
              RAM Util: {session.metrics.destHostRamUtilBeforePct.toFixed(0)}% →{' '}
              {session.metrics.destHostRamUtilAfterPct.toFixed(0)}%
            </div>
          </div>
        </Html>
      </group>

      {/* High-Speed Live Migration Conduit */}
      <Line
        points={[
          [-2.8, 0.5, 0],
          [0, 1.45, 0],
          [2.8, 0.5, 0],
        ]}
        color={bridgeColor}
        lineWidth={3}
        transparent
        opacity={0.85}
      />

      {/* Traveling Memory Page Packets */}
      <mesh ref={packet1Ref} visible={false}>
        <boxGeometry args={[0.38, 0.24, 0.24]} />
        <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={1.5} />
      </mesh>
      <mesh ref={packet2Ref} visible={false}>
        <boxGeometry args={[0.38, 0.24, 0.24]} />
        <meshStandardMaterial color="#f59e0b" emissive="#f59e0b" emissiveIntensity={1.5} />
      </mesh>
      <mesh ref={packet3Ref} visible={false}>
        <boxGeometry args={[0.38, 0.24, 0.24]} />
        <meshStandardMaterial color="#10b981" emissive="#10b981" emissiveIntensity={1.5} />
      </mesh>

      {/* Migrating Virtual Machine Capsule */}
      <group ref={vmGroupRef} position={[targetVmX, 1.55, 0]}>
        <RoundedBox args={[1.65, 1.05, 1.15]} radius={0.08} smoothness={3}>
          <meshStandardMaterial color="#111c35" metalness={0.75} roughness={0.22} />
        </RoundedBox>
        <BoxEdge args={[1.67, 1.07, 1.17]} color={bridgeColor} opacity={0.95} />
        <Html position={[0, 0.92, 0]} center distanceFactor={11}>
          <div
            className={`vs-3d-tag ${
              isCompleted
                ? 'vs-3d-tag-emerald'
                : isFailed
                  ? 'vs-3d-tag-rose'
                  : 'vs-3d-tag-purple'
            }`}
          >
            <div className="vs-3d-tag-title">
              {session.vmName || `VM #${session.config.vmId}`} ({session.config.vmMemoryMiB} MiB)
            </div>
            <div className="vs-3d-tag-sub">
              {session.state} {isPausedPhase ? '· VM PAUSED (STOP-AND-COPY)' : ''}
            </div>
          </div>
        </Html>
      </group>
    </group>
  );
}

export function VmMigrationLab({
  snapshot,
  onSnapshot,
  onError,
  onReplayTransition,
}: Props) {
  const defaultSession: MigrationSession = {
    id: 1,
    state: 'IDLE',
    paused: false,
    vmName: snapshot?.vms[0]?.name ?? 'web-01',
    sourceHostName: snapshot?.hosts[0]?.name ?? 'host-a',
    destHostName: snapshot?.hosts[1]?.name ?? 'host-b',
    statusDetail: 'Idle — configure bandwidth, dirty-page rate, and pre-copy iterations to begin',
    failureReason: '',
    currentPrecopyIteration: 0,
    startedTick: 0,
    completedTick: null,
    config: {
      vmId: snapshot?.vms[0]?.id ?? 1,
      sourceHostId: snapshot?.vms[0]?.hostId ?? 1,
      destHostId: (snapshot?.vms[0]?.hostId ?? 1) === 1 ? 2 : 1,
      vmMemoryMiB: snapshot?.vms[0]?.ramMiB ?? 2048,
      bandwidthMiBPerSec: 1024,
      dirtyPageRateMiBPerSec: 160,
      pageSizeBytes: 4096,
      maxPrecopyIterations: 4,
      stopAndCopyThresholdMiB: 32,
      stopAndCopyOverheadMs: 18,
      timeoutMs: 60000,
      failureInjection: 'none',
    },
    metrics: {
      vmMemoryMiB: snapshot?.vms[0]?.ramMiB ?? 2048,
      totalPages: ((snapshot?.vms[0]?.ramMiB ?? 2048) * 1024) / 4,
      totalTransferredMiB: 0,
      totalPagesTransferred: 0,
      totalDirtyMiBGenerated: 0,
      totalDirtyPagesGenerated: 0,
      remainingDirtyMiB: snapshot?.vms[0]?.ramMiB ?? 2048,
      completedPrecopyIterations: 0,
      totalDurationMs: 0,
      downtimeMs: 0,
      transferEfficiencyPct: 100,
      sourceHostRamUtilBeforePct: 0,
      sourceHostRamUtilAfterPct: 0,
      destHostRamUtilBeforePct: 0,
      destHostRamUtilAfterPct: 0,
    },
    iterations: [],
    timeline: [],
  };

  const session: MigrationSession = snapshot?.migration?.activeSession ?? defaultSession;

  const [vmId, setVmId] = useState<number>(1);
  const [sourceHostId, setSourceHostId] = useState<number>(1);
  const [destHostId, setDestHostId] = useState<number>(2);
  const [vmMemoryMiB, setVmMemoryMiB] = useState<number>(2048);
  const [bandwidth, setBandwidth] = useState<number>(1024);
  const [dirtyRate, setDirtyRate] = useState<number>(160);
  const [maxIters, setMaxIters] = useState<number>(4);
  const [thresholdMiB, setThresholdMiB] = useState<number>(32);
  const [overheadMs, setOverheadMs] = useState<number>(18);
  const [failureInjection, setFailureInjection] = useState<string>('none');
  const [busy, setBusy] = useState<boolean>(false);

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

  const handleStartMigration = (runToCompletion: boolean) =>
    runAction(async () => {
      const res = await api.startMigration({
        vmId,
        sourceHostId,
        destHostId,
        vmMemoryMiB,
        bandwidthMiBPerSec: bandwidth,
        dirtyPageRateMiBPerSec: dirtyRate,
        pageSizeBytes: 4096,
        maxPrecopyIterations: maxIters,
        stopAndCopyThresholdMiB: thresholdMiB,
        stopAndCopyOverheadMs: overheadMs,
        failureInjection,
        runToCompletion,
        saveToDb: true,
      });
      // Update source/dest selectors if migration completed so next run can migrate back seamlessly
      if (res.session.state === 'COMPLETED') {
        setSourceHostId(res.session.config.destHostId);
        setDestHostId(res.session.config.sourceHostId);
      }
      onSnapshot(res.state);
    });

  const handleStep = (steps = 1) =>
    runAction(async () => {
      const res = await api.stepMigration(steps);
      if (res.session.state === 'COMPLETED') {
        setSourceHostId(res.session.config.destHostId);
        setDestHostId(res.session.config.sourceHostId);
      }
      onSnapshot(res.state);
    });

  const handleControl = (action: 'pause' | 'resume' | 'cancel' | 'reset') =>
    runAction(async () => {
      const res = await api.controlMigration(action);
      onSnapshot(res.state);
    });

  const isSessionActive =
    session.state !== 'IDLE' &&
    session.state !== 'COMPLETED' &&
    session.state !== 'FAILED' &&
    session.state !== 'CANCELLED';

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
          marginBottom: 16,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <span className="vs-pill vs-pill-cyan">P7 · LIVE VM MIGRATION LAB</span>
            <span className="vs-pill">SIMULATED PRE-COPY & STOP-AND-COPY ENGINE</span>
          </div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: '#f8fafc' }}>
            Virtual Machine Live Migration & Iterative Pre-Copy Laboratory
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
            Deterministic multi-round dirty-page convergence, stop-and-copy downtime minimization,
            and cross-host VM placement transfer
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {onReplayTransition && (
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              onClick={onReplayTransition}
              title="Replay the VM Migration Lab 3D cinematic intro"
            >
              Replay Lab Intro
            </button>
          )}
          <button
            type="button"
            className="vs-btn vs-btn-secondary"
            disabled={busy}
            onClick={() => handleControl('reset')}
          >
            Reset Migration Session
          </button>
        </div>
      </div>

      {/* State Machine Progress Bar */}
      <div className="vs-card" style={{ padding: '12px 16px', marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
            fontSize: 12,
          }}
        >
          <span style={{ fontWeight: 700, color: '#e2e8f0' }}>
            MIGRATION STATE MACHINE: <span style={{ color: '#38bdf8' }}>{session.state}</span>
            {session.paused ? ' (PAUSED)' : ''}
          </span>
          <span style={{ color: '#94a3b8' }}>{session.statusDetail}</span>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))',
            gap: 8,
          }}
        >
          {MIGRATION_PHASES.map((p) => {
            const isActive = session.state === p.state;
            return (
              <div
                key={p.state}
                style={{
                  padding: '7px 10px',
                  borderRadius: 6,
                  textAlign: 'center',
                  fontSize: 11,
                  fontWeight: isActive ? 700 : 500,
                  background: isActive
                    ? 'rgba(56, 189, 248, 0.22)'
                    : 'rgba(15, 23, 42, 0.65)',
                  border: isActive
                    ? '1px solid #38bdf8'
                    : '1px solid rgba(148, 163, 184, 0.14)',
                  color: isActive ? '#38bdf8' : '#94a3b8',
                }}
              >
                {p.label}
              </div>
            );
          })}
        </div>
      </div>

      {/* KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: 12,
          marginBottom: 18,
        }}
      >
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">TOTAL MEMORY TRANSFERRED</div>
          <div className="vs-kpi-value" style={{ color: '#38bdf8' }}>
            {session.metrics.totalTransferredMiB.toFixed(1)} MiB
          </div>
          <div className="vs-kpi-sub">
            {session.metrics.totalPagesTransferred.toLocaleString()} pages (4 KiB)
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">DIRTY MEMORY GENERATED</div>
          <div className="vs-kpi-value" style={{ color: '#f59e0b' }}>
            {session.metrics.totalDirtyMiBGenerated.toFixed(1)} MiB
          </div>
          <div className="vs-kpi-sub">
            Remaining dirty: {session.metrics.remainingDirtyMiB.toFixed(1)} MiB
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">PRE-COPY ITERATIONS</div>
          <div className="vs-kpi-value">
            {session.metrics.completedPrecopyIterations} / {session.config.maxPrecopyIterations}
          </div>
          <div className="vs-kpi-sub">
            Threshold: {session.config.stopAndCopyThresholdMiB} MiB
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">TOTAL DURATION</div>
          <div className="vs-kpi-value">{session.metrics.totalDurationMs.toFixed(1)} ms</div>
          <div className="vs-kpi-sub">
            Efficiency: {session.metrics.transferEfficiencyPct.toFixed(1)}%
          </div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">STOP-AND-COPY DOWNTIME</div>
          <div className="vs-kpi-value" style={{ color: '#10b981' }}>
            {session.metrics.downtimeMs.toFixed(1)} ms
          </div>
          <div className="vs-kpi-sub">
            State overhead: {session.config.stopAndCopyOverheadMs} ms
          </div>
        </div>
      </div>

      {/* Main Grid: 3D Dual-Host Visualization + Configuration Controls */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.55fr) minmax(360px, 1fr)',
          gap: 18,
          marginBottom: 18,
        }}
      >
        <div className="vs-card" style={{ padding: 16 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
                3D LIVE VM MIGRATION CONDUIT (SOURCE HOST → DESTINATION HOST)
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                Amber blocks = Dirty pages · Cyan blocks = Clean pages · Green blocks = Synced target frames
              </div>
            </div>
            <span
              className={`vs-pill ${
                session.state === 'COMPLETED'
                  ? 'vs-pill-emerald'
                  : session.state === 'FAILED' || session.state === 'CANCELLED'
                    ? 'vs-pill-rose'
                    : 'vs-pill-cyan'
              }`}
            >
              {session.state}
            </span>
          </div>

          <div
            style={{
              height: 360,
              borderRadius: 12,
              overflow: 'hidden',
              border: '1px solid rgba(56, 189, 248, 0.22)',
              background: 'radial-gradient(circle at 50% 35%, #0c192e 0%, #050a14 100%)',
            }}
          >
            <Canvas dpr={ADAPTIVE_DPR}>
              <DualHostMigration3D session={session} />
            </Canvas>
          </div>
        </div>

        {/* Configuration & Execution Controls */}
        <div className="vs-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
            LIVE MIGRATION PARAMETERS & EXECUTION CONTROLS
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              VM ID
              <select
                className="vs-input"
                value={vmId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setVmId(id);
                  const found = snapshot?.vms.find((v) => v.id === id);
                  if (found) {
                    setSourceHostId(found.hostId);
                    setDestHostId(found.hostId === 1 ? 2 : 1);
                    setVmMemoryMiB(found.ramMiB);
                  }
                }}
                style={{ width: '100%', marginTop: 4 }}
              >
                {(snapshot?.vms && snapshot.vms.length > 0
                  ? snapshot.vms
                  : [
                      { id: 1, name: 'web-01', ramMiB: 2048 },
                      { id: 2, name: 'db-01', ramMiB: 4096 },
                    ]
                ).map((v) => (
                  <option key={v.id} value={v.id}>
                    VM {v.id} ({v.name})
                  </option>
                ))}
              </select>
            </label>

            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              Source Host
              <input
                type="number"
                min={1}
                className="vs-input"
                value={sourceHostId}
                onChange={(e) => setSourceHostId(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>

            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              Destination Host
              <input
                type="number"
                min={1}
                className="vs-input"
                value={destHostId}
                onChange={(e) => setDestHostId(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              VM Memory Size (MiB)
              <input
                type="number"
                min={128}
                step={256}
                className="vs-input"
                value={vmMemoryMiB}
                onChange={(e) => setVmMemoryMiB(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>

            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              Network Bandwidth (MiB/s)
              <input
                type="number"
                min={64}
                step={128}
                className="vs-input"
                value={bandwidth}
                onChange={(e) => setBandwidth(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>

            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              Dirty-Page Rate (MiB/s)
              <input
                type="number"
                min={0}
                step={32}
                className="vs-input"
                value={dirtyRate}
                onChange={(e) => setDirtyRate(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>

            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              Max Pre-Copy Iterations
              <input
                type="number"
                min={1}
                max={16}
                className="vs-input"
                value={maxIters}
                onChange={(e) => setMaxIters(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>

            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              Stop-and-Copy Threshold (MiB)
              <input
                type="number"
                min={4}
                step={8}
                className="vs-input"
                value={thresholdMiB}
                onChange={(e) => setThresholdMiB(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>

            <label style={{ fontSize: 11, color: '#94a3b8' }}>
              State Transfer Overhead (ms)
              <input
                type="number"
                min={1}
                step={5}
                className="vs-input"
                value={overheadMs}
                onChange={(e) => setOverheadMs(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>
          </div>

          <label style={{ fontSize: 11, color: '#94a3b8' }}>
            Fault / Failure Injection Mode
            <select
              className="vs-input"
              value={failureInjection}
              onChange={(e) => setFailureInjection(e.target.value)}
              style={{ width: '100%', marginTop: 4 }}
            >
              <option value="none">None (Normal Pre-Copy + Stop-and-Copy Convergence)</option>
              <option value="insufficient_dest_ram">Inject Destination Host Insufficient RAM</option>
              <option value="network_drop">Inject Network Transport Drop During Pre-Copy</option>
              <option value="timeout">Inject Migration Timeout Exceeded</option>
            </select>
          </label>

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <button
              type="button"
              className="vs-btn vs-btn-primary"
              disabled={busy}
              onClick={() => handleStartMigration(true)}
            >
              Run Full Live Migration
            </button>
            <button
              type="button"
              className="vs-btn vs-btn-secondary"
              disabled={busy}
              onClick={() => handleStartMigration(false)}
            >
              Start Step-by-Phase
            </button>
            <button
              type="button"
              className="vs-btn vs-btn-secondary"
              disabled={busy || !isSessionActive || session.paused}
              onClick={() => handleStep(1)}
            >
              Step Next Phase →
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              disabled={busy || !isSessionActive || session.paused}
              onClick={() => handleControl('pause')}
            >
              Pause
            </button>
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              disabled={busy || !session.paused}
              onClick={() => handleControl('resume')}
            >
              Resume
            </button>
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              disabled={busy || !isSessionActive}
              onClick={() => handleControl('cancel')}
            >
              Cancel & Rollback
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Pre-Copy Iteration Breakdown & Migration Timeline */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
          gap: 18,
        }}
      >
        <div className="vs-card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 10 }}>
            PRE-COPY & STOP-AND-COPY ITERATION CONVERGENCE TABLE
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
              <thead>
                <tr>
                  <th>Round</th>
                  <th>Phase</th>
                  <th>Transferred</th>
                  <th>Pages</th>
                  <th>Dirty Generated</th>
                  <th>Remaining Dirty</th>
                  <th>Duration</th>
                  <th>VM State</th>
                </tr>
              </thead>
              <tbody>
                {session.iterations.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', color: '#94a3b8', padding: 18 }}>
                      Click "Run Full Live Migration" or "Start Step-by-Phase" to record pre-copy rounds.
                    </td>
                  </tr>
                ) : (
                  session.iterations.map((it) => (
                    <tr key={`${it.phase}-${it.iteration}`}>
                      <td>#{it.iteration}</td>
                      <td>
                        <span
                          className={`vs-pill ${
                            it.phase === 'STOP_AND_COPY' ? 'vs-pill-emerald' : 'vs-pill-cyan'
                          }`}
                        >
                          {it.phase}
                        </span>
                      </td>
                      <td>{it.transferredMiB.toFixed(1)} MiB</td>
                      <td>{it.pagesTransferred.toLocaleString()}</td>
                      <td style={{ color: it.dirtyMiBGenerated > 0 ? '#f59e0b' : '#94a3b8' }}>
                        +{it.dirtyMiBGenerated.toFixed(1)} MiB
                      </td>
                      <td>{it.remainingDirtyMiB.toFixed(1)} MiB</td>
                      <td>{it.durationMs.toFixed(1)} ms</td>
                      <td>{it.vmPaused ? 'PAUSED' : 'RUNNING'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="vs-card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 10 }}>
            MIGRATION STATE TRANSITION & EVENT LOG
          </div>
          <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {session.timeline.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: 12, padding: 12 }}>
                No migration events recorded yet.
              </div>
            ) : (
              session.timeline.map((ev) => (
                <div
                  key={ev.seq}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: 'rgba(15, 23, 42, 0.72)',
                    borderLeft: `3px solid ${
                      ev.state === 'COMPLETED'
                        ? '#10b981'
                        : ev.state === 'FAILED' || ev.state === 'CANCELLED'
                          ? '#f43f5e'
                          : '#38bdf8'
                    }`,
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                    <strong style={{ color: '#e2e8f0' }}>
                      [{ev.state}] · Seq #{ev.seq}
                    </strong>
                    <span style={{ color: '#94a3b8', fontFamily: 'monospace' }}>
                      t={ev.tick} ({ev.elapsedMs.toFixed(1)} ms)
                    </span>
                  </div>
                  <div style={{ color: '#cbd5e1' }}>{ev.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
