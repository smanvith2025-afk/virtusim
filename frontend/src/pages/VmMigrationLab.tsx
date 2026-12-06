import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line, OrbitControls, PerspectiveCamera, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { api, ApiError } from '../api/rest';
import type {
  MigrationCandidateScore,
  MigrationMode,
  MigrationSession,
  MigrationStateName,
  Snapshot,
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
  const link = useEngine((s) => s.link);
  const migState = snapshot?.migration;

  const [activeTab, setActiveTab] = useState<EduSectionTab>('lab');
  const [vmId, setVmId] = useState<number>(snapshot?.vms[0]?.id ?? 1);
  const [sourceHostId, setSourceHostId] = useState<number>(snapshot?.vms[0]?.hostId ?? 1);
  const [destHostId, setDestHostId] = useState<number>(
    snapshot?.hosts.find((h) => h.id !== (snapshot?.vms[0]?.hostId ?? 1))?.id ?? 2,
  );
  const [migrationMode, setMigrationMode] = useState<MigrationMode>('LIVE_PRECOPY');
  const [vmMemoryMiB, setVmMemoryMiB] = useState<number>(snapshot?.vms[0]?.ramMiB ?? 2048);
  const [bandwidth, setBandwidth] = useState<number>(1024);
  const [dirtyRate, setDirtyRate] = useState<number>(160);
  const [maxIters, setMaxIters] = useState<number>(4);
  const [thresholdMiB, setThresholdMiB] = useState<number>(32);
  const [overheadMs, setOverheadMs] = useState<number>(18);
  const [pageSizeBytes, setPageSizeBytes] = useState<number>(4096);
  const [timeoutMs, setTimeoutMs] = useState<number>(60000);
  const [failureInjection, setFailureInjection] = useState<string>('none');
  const [candidates, setCandidates] = useState<MigrationCandidateScore[]>([]);
  const [busy, setBusy] = useState<boolean>(false);

  const effectiveVm = snapshot?.vms.find((v) => v.id === vmId) ?? snapshot?.vms[0];
  const effectiveVmId = effectiveVm?.id ?? vmId;

  useEffect(() => {
    setCandidates([]);
  }, [snapshot?.epoch]);

  useEffect(() => {
    if (!effectiveVm) return;
    if (vmId !== effectiveVm.id) setVmId(effectiveVm.id);
    if (effectiveVm.state !== 'migrating') {
      if (sourceHostId !== effectiveVm.hostId) {
        setSourceHostId(effectiveVm.hostId);
      }
      if (destHostId === effectiveVm.hostId || !snapshot?.hosts.some((h) => h.id === destHostId)) {
        const alt = snapshot?.hosts.find((h) => h.id !== effectiveVm.hostId);
        if (alt) setDestHostId(alt.id);
      }
      setVmMemoryMiB(effectiveVm.ramMiB);
    }
  }, [effectiveVm?.id, effectiveVm?.hostId, effectiveVm?.ramMiB, effectiveVm?.state, snapshot?.hosts, snapshot?.epoch]);

  if (!snapshot || !migState) {
    return (
      <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
        <LabPageHeader
          title="VM Migration & Live State Synchronization"
          code="LAB-06 // MIGRATION"
          subtitle="Compare Cold, Warm, Live Pre-Copy, and Post-Copy migration modes with destination host scoring, dirty-page convergence, TLB shootdowns, and Security/Storage/Network host re-anchoring."
          badge={`ENGINE ${link.toUpperCase()}`}
        />
        <EngineOfflineNotice
          link={link}
          detail="Connect live engine to configure and execute live VM migrations across hosts"
        />
        <ConceptSectionGrid
          items={[
            {
              badge: '01 // LIVE PRE-COPY',
              title: 'Iterative Pre-Copy Convergence',
              body: 'Copies RAM while the VM keeps running, then iteratively transfers dirtied pages until remaining dirty memory drops below the Stop-and-Copy threshold.',
            },
            {
              badge: '02 // CROSS-DOMAIN SYNC',
              title: 'TLB Shootdown & Host Ownership',
              body: 'Activating destination atomically flushes stale source TLB entries and updates Security boundaries, Storage disks, and Network vNIC host placement.',
            },
          ]}
        />
      </div>
    );
  }

  const session: MigrationSession = migState.activeSession;
  const effectiveSourceHostId =
    snapshot.hosts.some((h) => h.id === sourceHostId)
      ? sourceHostId
      : (effectiveVm?.hostId ?? snapshot.hosts[0]?.id ?? 1);
  const effectiveDestHostId =
    snapshot.hosts.some((h) => h.id === destHostId && h.id !== effectiveSourceHostId)
      ? destHostId
      : (snapshot.hosts.find((h) => h.id !== effectiveSourceHostId)?.id ?? 2);

  // Enrich IDLE 3D view with real live hosts/VM rather than HOST #0 / VM #0
  const srcHostObj = snapshot.hosts.find((h) => h.id === effectiveSourceHostId);
  const dstHostObj = snapshot.hosts.find((h) => h.id === effectiveDestHostId);
  const displaySession: MigrationSession =
    session.state === 'IDLE' || session.config.vmId === 0
      ? {
          ...session,
          vmName: effectiveVm?.name ?? session.vmName ?? 'No VMs',
          sourceHostName: srcHostObj?.name ?? `Host #${effectiveSourceHostId}`,
          destHostName: dstHostObj?.name ?? `Host #${effectiveDestHostId}`,
          config: {
            ...session.config,
            vmId: effectiveVmId,
            sourceHostId: effectiveSourceHostId,
            destHostId: effectiveDestHostId,
            vmMemoryMiB: effectiveVm?.ramMiB ?? vmMemoryMiB,
          },
          metrics: {
            ...session.metrics,
            sourceHostRamUtilBeforePct:
              srcHostObj && srcHostObj.ramMiB > 0
                ? (srcHostObj.allocatedRamMiB / srcHostObj.ramMiB) * 100
                : 0,
            sourceHostRamUtilAfterPct:
              srcHostObj && srcHostObj.ramMiB > 0
                ? (srcHostObj.allocatedRamMiB / srcHostObj.ramMiB) * 100
                : 0,
            destHostRamUtilBeforePct:
              dstHostObj && dstHostObj.ramMiB > 0
                ? (dstHostObj.allocatedRamMiB / dstHostObj.ramMiB) * 100
                : 0,
            destHostRamUtilAfterPct:
              dstHostObj && dstHostObj.ramMiB > 0
                ? (dstHostObj.allocatedRamMiB / dstHostObj.ramMiB) * 100
                : 0,
          },
        }
      : session;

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
        vmId: effectiveVmId,
        sourceHostId: effectiveSourceHostId,
        destHostId: effectiveDestHostId,
        mode: migrationMode,
        vmMemoryMiB,
        bandwidthMiBPerSec: bandwidth,
        dirtyPageRateMiBPerSec: dirtyRate,
        pageSizeBytes,
        maxPrecopyIterations: maxIters,
        stopAndCopyThresholdMiB: thresholdMiB,
        stopAndCopyOverheadMs: overheadMs,
        timeoutMs,
        failureInjection,
        runToCompletion,
        saveToDb: true,
      });
      if (res.session.state === 'COMPLETED') {
        setSourceHostId(res.session.config.destHostId);
        setDestHostId(res.session.config.sourceHostId);
      }
      onSnapshot(res.state);
    });

  const handleRecommendHost = () =>
    runAction(async () => {
      const res = await api.recommendMigration(effectiveVmId);
      setCandidates(res.candidates);
      const best = res.candidates.find((c) => c.eligible);
      if (best) setDestHostId(best.hostId);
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
    <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
      <LabPageHeader
        title="VM Migration & Live State Synchronization"
        code="LAB-06 // MIGRATION"
        subtitle="Compare Cold, Warm, Live Pre-Copy, and Post-Copy migration modes with destination host scoring, dirty-page convergence, TLB shootdowns, and Security/Storage/Network host re-anchoring."
        badge="SIMULATED · LIVE MIGRATION"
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
          </>
        }
      />

      {activeTab === 'concepts' ? (
        <ConceptSectionGrid
          title="Cold, Warm, Pre-Copy & Post-Copy VM Migration"
          subtitle="How hypervisors balance total network transfer vs. VM blackout downtime while preserving security and TLB coherence."
          items={[
            {
              badge: '01 // LIVE PRE-COPY',
              title: 'Iterative Pre-Copy Convergence',
              body: 'Copies all RAM while the VM keeps running, then iteratively sends dirty pages generated during the prior round until remaining dirty pages fall below threshold for Stop-and-Copy.',
            },
            {
              badge: '02 // POST-COPY',
              title: 'Post-Copy Minimal Stub Transfer',
              body: 'Halts briefly to move only vCPU registers + minimal execution stub (ultra-low downtime), resumes immediately on the target host, and pulls missing pages on demand.',
            },
            {
              badge: '03 // COLD vs WARM',
              title: 'Cold Offline vs. Warm Quiesce',
              body: 'Cold migration pauses for the entire memory copy (zero dirty iterations, maximum downtime). Warm quiesces the VM after 1 pre-copy pass to cut tail dirty writes.',
            },
            {
              badge: '04 // CROSS-DOMAIN SYNC',
              title: 'TLB Shootdown & Security Boundary Transfer',
              body: 'When ActivatingDestination commits hostId transfer, VIRTUSIM flushes stale source TLB entries and updates Security isolation boundaries, vDisks, and vNICs atomically.',
            },
          ]}
        />
      ) : activeTab === 'advanced' ? (
        <div className="vs-stack">
          <div className="vs-card" style={{ padding: 16 }}>
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Completed, Failed &amp; Cancelled Migration Sessions</div>
                <div className="vs-card-sub">
                  {migState.history.length} archived sessions recorded by MigrationManager
                </div>
              </div>
              <span className="vs-pill vs-pill-violet">{migState.history.length} SESSIONS</span>
            </div>
            <div className="table-scroll">
              <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>VM</th>
                    <th>Mode</th>
                    <th>Route</th>
                    <th>State</th>
                    <th>Transferred</th>
                    <th>Downtime</th>
                    <th>Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {migState.history.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-faint)' }}>
                        No completed migration sessions archived yet.
                      </td>
                    </tr>
                  ) : (
                    migState.history
                      .slice()
                      .reverse()
                      .map((h) => (
                        <tr key={h.id}>
                          <td className="mono">#{h.id}</td>
                          <td className="mono">{h.vmName || `VM #${h.config.vmId}`}</td>
                          <td>{h.config.mode ?? 'LIVE_PRECOPY'}</td>
                          <td className="mono">
                            {h.sourceHostName} → {h.destHostName}
                          </td>
                          <td>
                            <span
                              className={`vs-pill ${
                                h.state === 'COMPLETED'
                                  ? 'vs-pill-emerald'
                                  : h.state === 'FAILED' || h.state === 'CANCELLED'
                                    ? 'vs-pill-rose'
                                    : 'vs-pill-cyan'
                              }`}
                            >
                              {h.state}
                            </span>
                          </td>
                          <td className="mono">{h.metrics.totalTransferredMiB.toFixed(1)} MiB</td>
                          <td className="mono">{h.metrics.downtimeMs.toFixed(1)} ms</td>
                          <td className="mono">{h.metrics.totalDurationMs.toFixed(1)} ms</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="vs-card" style={{ padding: 16 }}>
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Active Session Phase &amp; Iteration Audit Trail</div>
                <div className="vs-card-sub">{session.statusDetail}</div>
              </div>
            </div>
            <div className="table-scroll">
              <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Round</th>
                    <th>Phase</th>
                    <th>Transferred</th>
                    <th>Dirty Generated</th>
                    <th>Remaining Dirty</th>
                    <th>Duration</th>
                    <th>VM Paused</th>
                  </tr>
                </thead>
                <tbody>
                  {session.iterations.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-faint)' }}>
                        No pre-copy iterations recorded for the active session.
                      </td>
                    </tr>
                  ) : (
                    session.iterations.map((it) => (
                      <tr key={`adv-${it.phase}-${it.iteration}`}>
                        <td className="mono">#{it.iteration}</td>
                        <td>{it.phase}</td>
                        <td className="mono">{it.transferredMiB.toFixed(1)} MiB</td>
                        <td className="mono">+{it.dirtyMiBGenerated.toFixed(1)} MiB</td>
                        <td className="mono">{it.remainingDirtyMiB.toFixed(1)} MiB</td>
                        <td className="mono">{it.durationMs.toFixed(1)} ms</td>
                        <td>{it.vmPaused ? 'YES (Blackout)' : 'NO (Live)'}</td>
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
      {/* State Machine Progress Bar */}
      <div className="vs-card" style={{ padding: '12px 16px', marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 10,
            fontSize: 12,
          }}
        >
          <span style={{ fontWeight: 700, color: 'var(--text)' }}>
            MIGRATION STATE MACHINE ({session.config.mode ?? 'LIVE_PRECOPY'}):{' '}
            <span style={{ color: 'var(--cyan)' }}>{session.state}</span>
            {session.paused ? ' (PAUSED)' : ''}
          </span>
          <span style={{ color: 'var(--text-dim)' }}>{session.statusDetail}</span>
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
                  background: isActive ? 'rgba(3, 105, 161, 0.14)' : 'var(--panel-2)',
                  border: isActive ? '1px solid var(--cyan)' : '1px solid var(--line)',
                  color: isActive ? 'var(--cyan)' : 'var(--text-dim)',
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

      {/* Main Grid: Unboxed 3D Dual-Host Conduit + Configuration Controls */}
      <div className="vs-lab-stage-grid" style={{ marginBottom: 20 }}>
        <div className="vs-3d-viewport" style={{ height: 420 }}>
          <div className="vs-3d-viewport-bar">
            <span className="vs-3d-bar-pill">
              3D LIVE VM MIGRATION CONDUIT (SOURCE HOST → DESTINATION HOST)
            </span>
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
          <Canvas dpr={ADAPTIVE_DPR}>
            <DualHostMigration3D session={displaySession} />
          </Canvas>
        </div>

        {/* Configuration & Execution Controls */}
        <div className="vs-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
              LIVE MIGRATION PARAMETERS &amp; EXECUTION CONTROLS
            </div>
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              disabled={busy}
              onClick={handleRecommendHost}
              style={{ fontSize: 11.5, padding: '4px 10px' }}
            >
              Score Dest Hosts
            </button>
          </div>

          <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
            Migration Mode
            <select
              className="vs-input"
              value={migrationMode}
              onChange={(e) => setMigrationMode(e.target.value as MigrationMode)}
              style={{ width: '100%', marginTop: 4 }}
            >
              <option value="LIVE_PRECOPY">Live Pre-Copy (Iterative Dirty Convergence)</option>
              <option value="POST_COPY">Post-Copy (Minimal Stub + On-Demand Pull)</option>
              <option value="WARM">Warm (Quiesce After 1 Pre-Copy Round)</option>
              <option value="COLD">Cold (Stop Source → Full Offline Copy)</option>
            </select>
          </label>

          {candidates.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {candidates.map((c) => (
                <button
                  key={c.hostId}
                  type="button"
                  onClick={() => setDestHostId(c.hostId)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 10px',
                    borderRadius: 6,
                    border: c.hostId === destHostId ? '1px solid var(--brand)' : '1px solid var(--line)',
                    background: 'var(--panel-2)',
                    color: 'var(--text)',
                    fontSize: 11.5,
                    cursor: 'pointer',
                  }}
                >
                  <span>
                    <strong>Host #{c.hostId} ({c.hostName})</strong> · {c.reason}
                  </span>
                  <span className={`vs-pill ${c.eligible ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                    {c.eligible ? `Score ${c.score}` : 'Ineligible'}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              VM ID
              <select
                className="vs-input"
                value={effectiveVmId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setVmId(id);
                  const found = snapshot?.vms.find((v) => v.id === id);
                  if (found) {
                    setSourceHostId(found.hostId);
                    const alt = snapshot?.hosts.find((h) => h.id !== found.hostId);
                    if (alt) setDestHostId(alt.id);
                    setVmMemoryMiB(found.ramMiB);
                  }
                }}
                style={{ width: '100%', marginTop: 4 }}
              >
                {snapshot?.vms && snapshot.vms.length > 0 ? (
                  snapshot.vms.map((v) => (
                    <option key={v.id} value={v.id}>
                      VM {v.id} ({v.name})
                    </option>
                  ))
                ) : (
                  <option value={effectiveVmId}>VM #{effectiveVmId}</option>
                )}
              </select>
            </label>

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              Source Host
              <select
                className="vs-input"
                value={effectiveSourceHostId}
                onChange={(e) => setSourceHostId(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              >
                {snapshot.hosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    #{h.id} {h.name}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              Destination Host
              <select
                className="vs-input"
                value={effectiveDestHostId}
                onChange={(e) => setDestHostId(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              >
                {snapshot.hosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    #{h.id} {h.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              <ParamHint label="VM Memory Size" unit="MiB" hint="Active guest memory footprint transferred during migration" />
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

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              <ParamHint label="Network Bandwidth" unit="MiB/s" hint="Simulated interconnect throughput between source and destination hosts" />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
                <input
                  type="range"
                  min={64}
                  max={10240}
                  step={64}
                  value={Math.min(10240, bandwidth)}
                  onChange={(e) => setBandwidth(Number(e.target.value))}
                  style={{ flex: 1 }}
                />
                <input
                  type="number"
                  min={64}
                  step={128}
                  className="vs-input mono"
                  value={bandwidth}
                  onChange={(e) => setBandwidth(Number(e.target.value))}
                  style={{ width: 82 }}
                />
              </div>
            </label>

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              <ParamHint label="Dirty-Page Rate" unit="MiB/s" hint="Rate at which guest modifies memory pages while still running during pre-copy" />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
                <input
                  type="range"
                  min={0}
                  max={2048}
                  step={16}
                  value={Math.min(2048, dirtyRate)}
                  onChange={(e) => setDirtyRate(Number(e.target.value))}
                  style={{ flex: 1 }}
                />
                <input
                  type="number"
                  min={0}
                  step={32}
                  className="vs-input mono"
                  value={dirtyRate}
                  onChange={(e) => setDirtyRate(Number(e.target.value))}
                  style={{ width: 82 }}
                />
              </div>
            </label>

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              <ParamHint label="Max Pre-Copy Iterations" unit="1–16" hint="Maximum iterative dirty-page passes before forcing Stop-and-Copy" />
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

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              <ParamHint label="Stop-and-Copy Threshold" unit="MiB" hint="Remaining dirty memory below which pre-copy halts and transfers final state" />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
                <input
                  type="range"
                  min={4}
                  max={1024}
                  step={4}
                  value={Math.min(1024, thresholdMiB)}
                  onChange={(e) => setThresholdMiB(Number(e.target.value))}
                  style={{ flex: 1 }}
                />
                <input
                  type="number"
                  min={4}
                  step={8}
                  className="vs-input mono"
                  value={thresholdMiB}
                  onChange={(e) => setThresholdMiB(Number(e.target.value))}
                  style={{ width: 76 }}
                />
              </div>
            </label>

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              <ParamHint label="State Transfer Overhead" unit="ms" hint="CPU register/device serialization pause cost during cutover" />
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

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              <ParamHint label="Page Size" hint="Granularity used when accounting transferred and dirty memory pages" />
              <select
                className="vs-input"
                aria-label="Migration Page Size"
                value={pageSizeBytes}
                onChange={(e) => setPageSizeBytes(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              >
                <option value={4096}>4 KiB (Standard Page)</option>
                <option value={16384}>16 KiB (Medium Page)</option>
                <option value={65536}>64 KiB (Large Page)</option>
              </select>
            </label>

            <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              <ParamHint label="Timeout Limit" unit="ms" hint="Maximum total migration duration before aborting with timeout" />
              <input
                type="number"
                min={50}
                step={500}
                aria-label="Migration Timeout Limit"
                className="vs-input mono"
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(Number(e.target.value))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </label>
          </div>

          {migrationMode === 'LIVE_PRECOPY' && dirtyRate >= bandwidth && (
            <div style={{ fontSize: 11.5, padding: '7px 10px', borderRadius: 6, background: 'rgba(245, 158, 11, 0.12)', border: '1px solid var(--st-waiting)', color: 'var(--text)' }}>
              Pre-Flight Warning: Dirty-page rate ({dirtyRate} MiB/s) ≥ Bandwidth ({bandwidth} MiB/s). Pre-copy rounds will hit max iterations without shrinking dirty set—consider Post-Copy or higher bandwidth.
            </div>
          )}

          <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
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

      {session.state !== 'IDLE' && (
        <div style={{ marginBottom: 18 }}>
          <InsightBanner
            title="Migration Telemetry & Convergence Interpretation"
            tone={session.state === 'COMPLETED' ? 'good' : session.state === 'FAILED' || session.state === 'CANCELLED' ? 'warn' : 'info'}
            badges={[
              `Mode: ${session.config.mode ?? 'LIVE_PRECOPY'}`,
              `Downtime: ${session.metrics.downtimeMs.toFixed(1)} ms`,
              `Efficiency: ${session.metrics.transferEfficiencyPct.toFixed(1)}%`,
            ]}
            summary={
              session.state === 'COMPLETED'
                ? `${session.vmName} migrated from ${session.sourceHostName} to ${session.destHostName} (${session.metrics.totalTransferredMiB.toFixed(1)} MiB over ${session.metrics.completedPrecopyIterations} pre-copy rounds, ${session.metrics.downtimeMs.toFixed(1)} ms VM blackout). Source TLB entries were flushed and Storage/Network/Security domains updated atomically.`
                : session.failureReason || session.statusDetail
            }
          />
        </div>
      )}

      {/* Bottom Grid: Pre-Copy Iteration Breakdown & Migration Timeline */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
          gap: 18,
        }}
      >
        <div className="vs-card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
            PRE-COPY &amp; STOP-AND-COPY ITERATION CONVERGENCE TABLE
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
                    <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-dim)', padding: 18 }}>
                      Click &quot;Run Full Live Migration&quot; or &quot;Start Step-by-Phase&quot; to record pre-copy rounds.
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
                      <td style={{ color: it.dirtyMiBGenerated > 0 ? 'var(--st-waiting)' : 'var(--text-dim)' }}>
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
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
            MIGRATION STATE TRANSITION &amp; EVENT LOG
          </div>
          <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {session.timeline.length === 0 ? (
              <div style={{ color: 'var(--text-dim)', fontSize: 12, padding: 12 }}>
                No migration events recorded yet.
              </div>
            ) : (
              session.timeline.map((ev) => (
                <div
                  key={ev.seq}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: 'var(--panel-2)',
                    borderLeft: `3px solid ${
                      ev.state === 'COMPLETED'
                        ? 'var(--st-running)'
                        : ev.state === 'FAILED' || ev.state === 'CANCELLED'
                          ? 'var(--st-overloaded)'
                          : 'var(--cyan)'
                    }`,
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                    <strong style={{ color: 'var(--text)' }}>
                      [{ev.state}] · Seq #{ev.seq}
                    </strong>
                    <span style={{ color: 'var(--text-dim)', fontFamily: 'monospace' }}>
                      t={ev.tick} ({ev.elapsedMs.toFixed(1)} ms)
                    </span>
                  </div>
                  <div style={{ color: 'var(--text-dim)' }}>{ev.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
