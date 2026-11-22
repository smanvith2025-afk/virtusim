import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls, PerspectiveCamera, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { api, ApiError } from '../api/rest';
import type {
  SecurityEventDto,
  SecurityExperimentReport,
  SecurityPolicy,
  SecurityStatePayload,
  Snapshot,
} from '../api/types';
import { ADAPTIVE_DPR, BoxEdge, dampScalar } from '../components/three/threeUtils';

interface Props {
  snapshot: Snapshot | null;
  onSnapshot: (s: Snapshot) => void;
  onError: (msg: string | null) => void;
  onReplayTransition?: () => void;
}

const SECURITY_EXPERIMENTS: Array<{ id: string; num: string; title: string; subtitle: string }> = [
  {
    id: 'normal_isolated',
    num: 'SEC 01',
    title: 'Normal Isolated Multi-VM Operation',
    subtitle: 'Intra-domain EPT memory accesses & compliant CPU/RAM quota checks',
  },
  {
    id: 'cross_vm_memory_attempt',
    num: 'SEC 02',
    title: 'Cross-VM Memory Access Attempt',
    subtitle: 'Lateral HPA memory probing trapped by hardware SLAT/EPT boundary',
  },
  {
    id: 'cpu_quota_exceeded',
    num: 'SEC 03',
    title: 'CPU Share Quota Exceeded',
    subtitle: 'Burst CPU utilization throttled by ResourceQuotaManager cap',
  },
  {
    id: 'memory_quota_exceeded',
    num: 'SEC 04',
    title: 'Guest RAM Quota Exceeded',
    subtitle: 'Balloon / DIMM hotplug over-allocation blocked by memory ceiling',
  },
  {
    id: 'invalid_resource_allocation',
    num: 'SEC 05',
    title: 'Invalid Resource & Hypercall Trap',
    subtitle: 'Zero-vCPU request, unmapped HPA frame & Ring-0 MSR write trap',
  },
  {
    id: 'policy_modification',
    num: 'SEC 06',
    title: 'Dynamic Security Policy Modification',
    subtitle: 'Toggle isolation policy live, audit shared window, and re-lock',
  },
  {
    id: 'security_audit_review',
    num: 'SEC 07',
    title: 'Multi-Vector Security Audit Review',
    subtitle: 'Full compliance sweep across memory, workload storm & hypercalls',
  },
];

function fmtHexFrame(val: number): string {
  return '0x' + Math.max(0, Math.floor(val)).toString(16).toUpperCase().padStart(4, '0');
}

function SecurityIsolation3D({
  security,
  activeEvent,
}: {
  security: SecurityStatePayload;
  activeEvent: SecurityEventDto | null;
}) {
  const pulseRef = useRef(0);
  const probeRef = useRef<THREE.Mesh>(null);

  const boundaries = security.boundaries.slice(0, 3);
  const vmPositions = useMemo<[number, number, number][]>(
    () => [
      [-3.8, 0.8, 0],
      [3.8, 0.8, 0],
      [0, 0.8, -3.2],
    ],
    [],
  );

  const isDenied = activeEvent ? !activeEvent.allowed : false;
  const beamColor = activeEvent ? (activeEvent.allowed ? '#10b981' : '#f43f5e') : '#38bdf8';

  const beamPoints = useMemo<[number, number, number][]>(() => {
    if (!activeEvent) {
      return [
        [-3.8, 0.8, 0],
        [0, -0.8, 0],
        [3.8, 0.8, 0],
      ];
    }
    const srcIdx = Math.max(0, Math.min(2, (activeEvent.sourceVmId ?? 1) - 1));
    const srcPos = vmPositions[srcIdx] ?? [-3.8, 0.8, 0];

    if (activeEvent.targetVmId && activeEvent.targetVmId !== activeEvent.sourceVmId) {
      const dstIdx = Math.max(0, Math.min(2, activeEvent.targetVmId - 1));
      const dstPos = vmPositions[dstIdx] ?? [3.8, 0.8, 0];
      if (!activeEvent.allowed) {
        // Blocked at the hypervisor isolation wall between VMs
        return [
          srcPos,
          [0, 1.35, 0],
        ];
      }
      return [srcPos, [0, 1.35, 0], dstPos];
    }
    // Request from VM to Hypervisor Quota / SLAT Monitor
    return [srcPos, [0, -0.85, 0]];
  }, [activeEvent, vmPositions]);

  useFrame((_, dt) => {
    pulseRef.current = (pulseRef.current + dt * 0.8) % 1;
    if (probeRef.current && beamPoints.length >= 2) {
      const segs = beamPoints.length - 1;
      const scaled = pulseRef.current * segs;
      const idx = Math.min(segs - 1, Math.floor(scaled));
      const t = scaled - idx;
      const a = beamPoints[idx];
      const b = beamPoints[idx + 1];
      if (a && b) {
        probeRef.current.position.set(
          dampScalar(a[0], b[0], 1, t),
          dampScalar(a[1], b[1], 1, t),
          dampScalar(a[2], b[2], 1, t),
        );
      }
    }
  });

  return (
    <group>
      <PerspectiveCamera makeDefault position={[0, 5.4, 11.8]} fov={40} />
      <OrbitControls
        enablePan={false}
        minPolarAngle={0.35}
        maxPolarAngle={1.38}
        minDistance={8}
        maxDistance={16}
      />

      <ambientLight intensity={0.72} />
      <directionalLight position={[8, 14, 9]} intensity={1.35} color="#bae6fd" />
      <pointLight position={[-4, 4, 3]} intensity={1.1} color="#38bdf8" />
      <pointLight position={[4, 4, 3]} intensity={1.1} color={isDenied ? '#f43f5e' : '#10b981'} />

      <gridHelper args={[20, 24, '#1e3a8a', '#0f172a']} position={[0, -1.65, 0]} />

      {/* Hypervisor Ring-0 Security & Quota Monitor Base */}
      <group position={[0, -0.95, 0]}>
        <RoundedBox args={[5.4, 0.9, 2.5]} radius={0.08} smoothness={3}>
          <meshStandardMaterial color="#0b192c" metalness={0.7} roughness={0.25} />
        </RoundedBox>
        <BoxEdge args={[5.42, 0.92, 2.52]} color="#38bdf8" opacity={0.8} />
        <Html position={[0, -0.78, 0]} center distanceFactor={11}>
          <div className="vs-3d-tag vs-3d-tag-cyan">
            <div className="vs-3d-tag-title">HYPERVISOR SLAT / QUOTA ENFORCEMENT MONITOR</div>
            <div className="vs-3d-tag-sub">
              Memory Isolation: {security.policy.enforceMemoryIsolation ? 'LOCKED' : 'RELAXED'} ·{' '}
              Blocked Violations:{' '}
              {security.metrics.isolationViolationsBlocked + security.metrics.quotaViolationsBlocked}
            </div>
          </div>
        </Html>
      </group>

      {/* Central Cross-VM Isolation Barrier Wall */}
      <group position={[0, 1.0, 0]}>
        <mesh>
          <boxGeometry args={[0.14, 2.7, 2.8]} />
          <meshStandardMaterial
            color={isDenied ? '#f43f5e' : security.policy.enforceMemoryIsolation ? '#0ea5e9' : '#eab308'}
            transparent
            opacity={security.policy.enforceMemoryIsolation ? 0.38 : 0.14}
          />
        </mesh>
        <BoxEdge
          args={[0.16, 2.72, 2.82]}
          color={isDenied ? '#f43f5e' : security.policy.enforceMemoryIsolation ? '#38bdf8' : '#eab308'}
          opacity={0.85}
        />
      </group>

      {/* Isolated VM Capsules & Hardware EPT Shields */}
      {boundaries.map((b, idx) => {
        const pos = vmPositions[idx] ?? [idx * 3.5, 0.8, 0];
        const isSource = activeEvent?.sourceVmId === b.vmId;
        const isTarget = activeEvent?.targetVmId === b.vmId;
        const shieldColor =
          isSource && isDenied
            ? '#f43f5e'
            : isTarget && isDenied
              ? '#f59e0b'
              : b.isolated
                ? '#10b981'
                : '#eab308';

        return (
          <group key={b.vmId} position={pos}>
            {/* Inner VM Core */}
            <RoundedBox args={[2.1, 1.45, 1.6]} radius={0.08} smoothness={3}>
              <meshStandardMaterial color="#111c33" metalness={0.68} roughness={0.26} />
            </RoundedBox>
            {/* Outer Hardware-Assisted Isolation Shield */}
            <mesh>
              <boxGeometry args={[2.55, 1.9, 2.0]} />
              <meshStandardMaterial color={shieldColor} transparent opacity={b.isolated ? 0.16 : 0.06} />
            </mesh>
            <BoxEdge args={[2.56, 1.92, 2.02]} color={shieldColor} opacity={0.85} />

            <Html position={[0, 1.38, 0]} center distanceFactor={11}>
              <div
                className={`vs-3d-tag ${
                  isSource && isDenied
                    ? 'vs-3d-tag-rose'
                    : b.isolated
                      ? 'vs-3d-tag-emerald'
                      : 'vs-3d-tag-cyan'
                }`}
              >
                <div className="vs-3d-tag-title">
                  {b.vmName.toUpperCase()} · DOMAIN #{b.securityDomainId}
                </div>
                <div className="vs-3d-tag-sub">
                  HPA [{fmtHexFrame(b.hpaStartFrame)}..{fmtHexFrame(b.hpaEndFrame)}]
                </div>
                <div className="vs-3d-tag-meta">
                  {b.allocatedVcpus} vCPUs · {b.allocatedRamMiB} MiB ·{' '}
                  {b.isolated ? 'ISOLATED' : 'SHARED'}
                </div>
              </div>
            </Html>
          </group>
        );
      })}

      {/* Access Request / Violation Beam */}
      <Line points={beamPoints} color={beamColor} lineWidth={3} transparent opacity={0.9} />
      <mesh ref={probeRef} position={beamPoints[0]}>
        <sphereGeometry args={[0.18, 16, 16]} />
        <meshStandardMaterial color={beamColor} emissive={beamColor} emissiveIntensity={1.6} />
      </mesh>
    </group>
  );
}

export function SecurityCenterLab({
  snapshot,
  onSnapshot,
  onError,
  onReplayTransition,
}: Props) {
  const security: SecurityStatePayload = snapshot?.security ?? {
    simulated: true,
    policy: {
      enforceMemoryIsolation: true,
      enforceCrossVmTransferBlock: true,
      enforceCpuQuotas: true,
      enforceMemoryQuotas: true,
      enforceVcpuQuotas: true,
      enforceWorkloadQuotas: true,
      strictZeroTrustHypercalls: true,
      auditPermittedAccesses: true,
    },
    defaultQuota: {
      vmId: 0,
      maxVcpus: 8,
      maxRamMiB: 8192,
      maxCpuSharePct: 80,
      maxActiveWorkloads: 16,
    },
    vmQuotas: [],
    boundaries: [
      {
        vmId: 1,
        vmName: 'vm-1',
        hostId: 1,
        securityDomainId: 101,
        hpaStartFrame: 0x100,
        hpaEndFrame: 0x1ff,
        allocatedVcpus: 2,
        allocatedRamMiB: 1024,
        activeWorkloads: 0,
        isolated: true,
      },
      {
        vmId: 2,
        vmName: 'vm-2',
        hostId: 1,
        securityDomainId: 102,
        hpaStartFrame: 0x200,
        hpaEndFrame: 0x2ff,
        allocatedVcpus: 2,
        allocatedRamMiB: 1024,
        activeWorkloads: 0,
        isolated: true,
      },
    ],
    metrics: {
      totalChecks: 0,
      grantedCount: 0,
      deniedCount: 0,
      isolationViolationsBlocked: 0,
      quotaViolationsBlocked: 0,
      policyUpdates: 0,
      activeBoundaries: 2,
    },
    auditLog: [],
    lastExperiment: null,
  };

  const [sourceVmId, setSourceVmId] = useState<number>(1);
  const [targetVmId, setTargetVmId] = useState<number>(2);
  const [resourceType, setResourceType] = useState<string>('MEMORY');
  const [requestedValue, setRequestedValue] = useState<number>(0x204);
  const [operation, setOperation] = useState<string>('READ_CROSS_VM');

  // Quota editor state
  const [quotaVmId, setQuotaVmId] = useState<number>(1);
  const [maxVcpus, setMaxVcpus] = useState<number>(8);
  const [maxRamMiB, setMaxRamMiB] = useState<number>(4096);
  const [maxCpuSharePct, setMaxCpuSharePct] = useState<number>(75);
  const [maxActiveWorkloads, setMaxActiveWorkloads] = useState<number>(12);

  const [selectedEvent, setSelectedEvent] = useState<SecurityEventDto | null>(null);
  const [latestReport, setLatestReport] = useState<SecurityExperimentReport | null>(
    security.lastExperiment,
  );
  const [busy, setBusy] = useState<boolean>(false);

  const activeEvent: SecurityEventDto | null =
    selectedEvent ??
    (security.auditLog.length > 0 ? (security.auditLog[security.auditLog.length - 1] ?? null) : null);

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

  const handleTogglePolicy = (key: keyof SecurityPolicy) =>
    runAction(async () => {
      const res = await api.configureSecurityPolicy({
        [key]: !security.policy[key],
      });
      onSnapshot(res.state);
    });

  const handleEvaluateAccess = () =>
    runAction(async () => {
      const res = await api.evaluateSecurityAccess({
        sourceVmId,
        targetVmId: resourceType === 'MEMORY' ? targetVmId : undefined,
        resourceType,
        requestedValue,
        operation,
      });
      setSelectedEvent(res.result.auditRecord);
      onSnapshot(res.state);
    });

  const handleSetQuota = () =>
    runAction(async () => {
      const res = await api.configureSecurityQuota({
        vmId: quotaVmId,
        maxVcpus,
        maxRamMiB,
        maxCpuSharePct,
        maxActiveWorkloads,
      });
      onSnapshot(res.state);
    });

  const handleExperiment = (expId: string) =>
    runAction(async () => {
      const res = await api.runSecurityExperiment(expId, true);
      setLatestReport(res.report);
      if (res.report.eventsGenerated.length > 0) {
        setSelectedEvent(res.report.eventsGenerated[res.report.eventsGenerated.length - 1] ?? null);
      }
      onSnapshot(res.state);
    });

  const reportToShow = latestReport ?? security.lastExperiment;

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
            <span className="vs-pill vs-pill-cyan">P8 · VIRTUALIZATION SECURITY CENTER</span>
            <span className="vs-pill">SIMULATED ISOLATION & QUOTA MONITOR</span>
          </div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: '#f8fafc' }}>
            Virtualization Security, Isolation Boundaries & Resource Quotas
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
            Hardware-assisted EPT/SLAT domain isolation, cross-VM access prevention, per-VM resource
            quotas, and deterministic audit logging
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {onReplayTransition && (
            <button
              type="button"
              className="vs-btn vs-btn-ghost"
              onClick={onReplayTransition}
              title="Replay the Security & Isolation Lab 3D cinematic intro"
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
                const res = await api.configureSecurityPolicy({ reset: true });
                setSelectedEvent(null);
                setLatestReport(null);
                onSnapshot(res.state);
              })
            }
          >
            Reset Security Center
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
          <div className="vs-kpi-label">ACTIVE ISOLATION DOMAINS</div>
          <div className="vs-kpi-value" style={{ color: '#38bdf8' }}>
            {security.metrics.activeBoundaries}
          </div>
          <div className="vs-kpi-sub">Hardware SLAT / EPT enforced</div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">ACCESS CHECKS PERMITTED</div>
          <div className="vs-kpi-value" style={{ color: '#10b981' }}>
            {security.metrics.grantedCount}
          </div>
          <div className="vs-kpi-sub">Total checks: {security.metrics.totalChecks}</div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">ACCESS REQUESTS DENIED</div>
          <div
            className="vs-kpi-value"
            style={{ color: security.metrics.deniedCount > 0 ? '#f43f5e' : '#e2e8f0' }}
          >
            {security.metrics.deniedCount}
          </div>
          <div className="vs-kpi-sub">Zero-trust hypervisor monitor</div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">ISOLATION VIOLATIONS BLOCKED</div>
          <div className="vs-kpi-value" style={{ color: '#f43f5e' }}>
            {security.metrics.isolationViolationsBlocked}
          </div>
          <div className="vs-kpi-sub">Cross-VM & Ring-0 traps</div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">QUOTA EXCEEDED BLOCKED</div>
          <div className="vs-kpi-value" style={{ color: '#f59e0b' }}>
            {security.metrics.quotaViolationsBlocked}
          </div>
          <div className="vs-kpi-sub">CPU, RAM, vCPU & workload caps</div>
        </div>
      </div>

      {/* Main Grid: 3D Security Isolation Canvas + Policy & Experiments */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.5fr) minmax(360px, 1fr)',
          gap: 18,
          marginBottom: 18,
        }}
      >
        <div className="vs-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
                3D VM ISOLATION SHIELDS & HYPERVISOR ACCESS MONITOR
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                Emerald shield = Isolated · Green beam = Permitted · Rose beam = Blocked Violation
              </div>
            </div>
            {activeEvent && (
              <span className={`vs-pill ${activeEvent.allowed ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                {activeEvent.allowed ? 'GRANTED' : `BLOCKED · ${activeEvent.type}`}
              </span>
            )}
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
              <SecurityIsolation3D security={security} activeEvent={activeEvent} />
            </Canvas>
          </div>

          {/* Active Security Decision Banner */}
          {activeEvent && (
            <div
              style={{
                padding: 12,
                borderRadius: 8,
                background: activeEvent.allowed
                  ? 'rgba(16, 185, 129, 0.1)'
                  : 'rgba(244, 63, 94, 0.14)',
                borderLeft: `4px solid ${activeEvent.allowed ? '#10b981' : '#f43f5e'}`,
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <strong style={{ color: activeEvent.allowed ? '#34d399' : '#fda4af' }}>
                  [{activeEvent.severity}] {activeEvent.type} · {activeEvent.resourceType} (
                  {activeEvent.action})
                </strong>
                <span style={{ fontFamily: 'monospace', color: '#94a3b8' }}>
                  Event #{activeEvent.id} · t={activeEvent.tick}
                </span>
              </div>
              <div style={{ color: '#e2e8f0' }}>{activeEvent.reason}</div>
            </div>
          )}

          {/* Access Request Simulator + Resource Quota Editor */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 14,
              paddingTop: 8,
              borderTop: '1px solid rgba(148, 163, 184, 0.14)',
            }}
          >
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#e2e8f0', marginBottom: 8 }}>
                SIMULATE ACCESS / VIOLATION PROBE
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  Source VM
                  <select
                    className="vs-input"
                    value={sourceVmId}
                    onChange={(e) => setSourceVmId(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    <option value={1}>VM 1 (Domain #101)</option>
                    <option value={2}>VM 2 (Domain #102)</option>
                  </select>
                </label>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  Target VM
                  <select
                    className="vs-input"
                    value={targetVmId}
                    onChange={(e) => setTargetVmId(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    <option value={1}>VM 1 (0x0100..0x01FF)</option>
                    <option value={2}>VM 2 (0x0200..0x02FF)</option>
                  </select>
                </label>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  Resource Vector
                  <select
                    className="vs-input"
                    value={resourceType}
                    onChange={(e) => setResourceType(e.target.value)}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    <option value="MEMORY">MEMORY (HPA Frame)</option>
                    <option value="CPU_QUOTA">CPU_QUOTA (% Share)</option>
                    <option value="RAM_QUOTA">RAM_QUOTA (MiB)</option>
                    <option value="VCPU_QUOTA">VCPU_QUOTA (Count)</option>
                    <option value="WORKLOAD_QUOTA">WORKLOAD_QUOTA</option>
                    <option value="HYPERCALL">HYPERCALL (Ring-0)</option>
                  </select>
                </label>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  Value / Frame
                  <input
                    type="number"
                    className="vs-input"
                    value={requestedValue}
                    onChange={(e) => setRequestedValue(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="vs-btn vs-btn-primary"
                  disabled={busy}
                  onClick={handleEvaluateAccess}
                >
                  Evaluate Access Request
                </button>
                <button
                  type="button"
                  className="vs-btn vs-btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    setSourceVmId(1);
                    setTargetVmId(2);
                    setResourceType('MEMORY');
                    setRequestedValue(0x208);
                    setOperation('READ_CROSS_VM');
                  }}
                >
                  Cross-VM Probe
                </button>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#e2e8f0', marginBottom: 8 }}>
                PER-VM RESOURCE QUOTA ENFORCEMENT
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8, marginBottom: 8 }}>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  VM Scope
                  <select
                    className="vs-input"
                    value={quotaVmId}
                    onChange={(e) => setQuotaVmId(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    <option value={0}>Global Default</option>
                    <option value={1}>VM 1 Quota</option>
                    <option value={2}>VM 2 Quota</option>
                  </select>
                </label>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  Max CPU Share (%)
                  <input
                    type="number"
                    min={10}
                    max={100}
                    className="vs-input"
                    value={maxCpuSharePct}
                    onChange={(e) => setMaxCpuSharePct(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </label>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  Max RAM (MiB)
                  <input
                    type="number"
                    min={256}
                    step={512}
                    className="vs-input"
                    value={maxRamMiB}
                    onChange={(e) => setMaxRamMiB(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </label>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  Max vCPUs
                  <input
                    type="number"
                    min={1}
                    max={32}
                    className="vs-input"
                    value={maxVcpus}
                    onChange={(e) => setMaxVcpus(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </label>
                <label style={{ fontSize: 11, color: '#94a3b8' }}>
                  Max Workloads
                  <input
                    type="number"
                    min={1}
                    max={64}
                    className="vs-input"
                    value={maxActiveWorkloads}
                    onChange={(e) => setMaxActiveWorkloads(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </label>
              </div>
              <button
                type="button"
                className="vs-btn vs-btn-secondary"
                disabled={busy}
                onClick={handleSetQuota}
              >
                Apply Resource Quota Cap
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Security Policy Controls & 7 Security Experiments */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="vs-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 10 }}>
              HYPERVISOR SECURITY POLICY ENFORCEMENT CONTROLS
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {(
                [
                  ['enforceMemoryIsolation', 'Hardware EPT Memory Isolation'],
                  ['enforceCrossVmTransferBlock', 'Block Cross-VM DMA / Transfers'],
                  ['enforceCpuQuotas', 'Enforce CPU Share Quotas'],
                  ['enforceMemoryQuotas', 'Enforce Guest RAM Quotas'],
                  ['enforceVcpuQuotas', 'Enforce vCPU Count Quotas'],
                  ['strictZeroTrustHypercalls', 'Zero-Trust Ring-0 Hypercall Filter'],
                ] as Array<[keyof SecurityPolicy, string]>
              ).map(([key, label]) => {
                const active = security.policy[key];
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => handleTogglePolicy(key)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: active
                        ? '1px solid rgba(16, 185, 129, 0.45)'
                        : '1px solid rgba(244, 63, 94, 0.45)',
                      background: active
                        ? 'rgba(16, 185, 129, 0.1)'
                        : 'rgba(244, 63, 94, 0.12)',
                      color: '#f8fafc',
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{label}</span>
                    <span className={`vs-pill ${active ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                      {active ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="vs-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 10 }}>
              7 INTERACTIVE SECURITY & ISOLATION EXPERIMENTS
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {SECURITY_EXPERIMENTS.map((exp) => {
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
                  background: 'rgba(56, 189, 248, 0.09)',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  fontSize: 12,
                  color: '#e0f2fe',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{reportToShow.title}</div>
                <div style={{ color: '#bae6fd', lineHeight: 1.45 }}>{reportToShow.summary}</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Security Event & Audit Log Table */}
      <div className="vs-card" style={{ padding: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 10 }}>
          SECURITY AUDIT LOG & ISOLATION EVENT FEED ({security.auditLog.length} EVENTS)
        </div>
        <div style={{ maxHeight: 280, overflowY: 'auto' }}>
          <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
            <thead>
              <tr>
                <th>ID</th>
                <th>Tick</th>
                <th>Severity</th>
                <th>Event Type</th>
                <th>Source VM</th>
                <th>Target VM</th>
                <th>Vector</th>
                <th>Decision</th>
                <th>Reason / Audit Trail</th>
              </tr>
            </thead>
            <tbody>
              {[...security.auditLog].reverse().map((ev) => (
                <tr
                  key={ev.id}
                  onClick={() => setSelectedEvent(ev)}
                  style={{ cursor: 'pointer' }}
                >
                  <td>#{ev.id}</td>
                  <td style={{ fontFamily: 'monospace' }}>t={ev.tick}</td>
                  <td>
                    <span
                      className={`vs-pill ${
                        ev.severity === 'CRITICAL'
                          ? 'vs-pill-rose'
                          : ev.severity === 'WARN'
                            ? 'vs-pill-cyan'
                            : 'vs-pill-emerald'
                      }`}
                    >
                      {ev.severity}
                    </span>
                  </td>
                  <td style={{ fontFamily: 'monospace' }}>{ev.type}</td>
                  <td>{ev.sourceVmId ? `VM ${ev.sourceVmId}` : 'SYSTEM'}</td>
                  <td>{ev.targetVmId ? `VM ${ev.targetVmId}` : '—'}</td>
                  <td>{ev.resourceType}</td>
                  <td>
                    <span className={`vs-pill ${ev.allowed ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                      {ev.allowed ? 'GRANTED' : 'DENIED'}
                    </span>
                  </td>
                  <td style={{ color: '#cbd5e1' }}>{ev.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
