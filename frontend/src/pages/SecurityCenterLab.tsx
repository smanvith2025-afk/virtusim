import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line, OrbitControls, PerspectiveCamera, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { api, ApiError } from '../api/rest';
import type {
  SecurityEventDto,
  SecurityExperimentReport,
  SecurityPolicy,
  SecurityStatePayload,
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

function parseFrameInput(raw: string): number {
  const s = raw.trim();
  if (!s) return NaN;
  const parsed = /^0x/i.test(s) ? Number.parseInt(s.slice(2), 16) : Number(s);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : NaN;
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

  const boundaries = security.boundaries.slice(0, 5);
  const vmPositions = useMemo<[number, number, number][]>(
    () => [
      [-3.8, 0.8, 0.4],
      [3.8, 0.8, 0.4],
      [0, 0.8, -3.2],
      [-3.2, 0.8, -2.5],
      [3.2, 0.8, -2.5],
    ],
    [],
  );

  const isDenied = activeEvent ? !activeEvent.allowed : false;
  const beamColor = activeEvent ? (activeEvent.allowed ? '#10b981' : '#f43f5e') : '#38bdf8';

  const beamPoints = useMemo<[number, number, number][]>(() => {
    if (!activeEvent) {
      const p0 = vmPositions[0]!;
      const p1 = vmPositions[1]!;
      return [p0, [0, -0.8, 0], p1];
    }
    const foundSrc = boundaries.findIndex((b) => b.vmId === activeEvent.sourceVmId);
    const srcIdx = foundSrc >= 0 ? foundSrc : 0;
    const srcPos = vmPositions[srcIdx] ?? vmPositions[0]!;

    if (activeEvent.targetVmId && activeEvent.targetVmId !== activeEvent.sourceVmId) {
      const foundDst = boundaries.findIndex((b) => b.vmId === activeEvent.targetVmId);
      const dstIdx = foundDst >= 0 ? foundDst : Math.min(1, boundaries.length - 1);
      const dstPos = vmPositions[dstIdx] ?? vmPositions[1]!;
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
  }, [activeEvent, vmPositions, boundaries]);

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
  const link = useEngine((s) => s.link);
  const security: SecurityStatePayload | undefined = snapshot?.security;

  const [activeTab, setActiveTab] = useState<EduSectionTab>('lab');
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

  // Isolation boundary editor state
  const [bndVmId, setBndVmId] = useState<number>(1);
  const [bndDomainId, setBndDomainId] = useState<number>(101);
  const [bndHpaStart, setBndHpaStart] = useState<string>('0x0100');
  const [bndHpaEnd, setBndHpaEnd] = useState<string>('0x01FF');
  const [bndIsolated, setBndIsolated] = useState<boolean>(true);
  const [secValidation, setSecValidation] = useState<string | null>(null);

  const [selectedEvent, setSelectedEvent] = useState<SecurityEventDto | null>(null);
  const [latestReport, setLatestReport] = useState<SecurityExperimentReport | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    setSelectedEvent(null);
    setLatestReport(null);
  }, [snapshot?.epoch]);

  const vmOptions = useMemo(() => {
    const map = new Map<number, { name: string; domain: number; hpaStart: number; hpaEnd: number }>();
    for (const b of security?.boundaries ?? []) {
      map.set(b.vmId, {
        name: b.vmName,
        domain: b.securityDomainId,
        hpaStart: b.hpaStartFrame,
        hpaEnd: b.hpaEndFrame,
      });
    }
    for (const v of snapshot?.vms ?? []) {
      if (!map.has(v.id)) {
        map.set(v.id, {
          name: v.name,
          domain: 100 + v.id,
          hpaStart: 0x100 * v.id,
          hpaEnd: 0x100 * v.id + 0xff,
        });
      }
    }
    if (map.size === 0) {
      map.set(1, { name: 'vm-1', domain: 101, hpaStart: 0x100, hpaEnd: 0x1ff });
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [security?.boundaries, snapshot?.vms]);

  if (!snapshot || !security) {
    return (
      <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
        <LabPageHeader
          title="Security, Hypervisor Isolation & Quota Monitor"
          code="LAB-09 // SECURITY CENTER"
          subtitle="Inspect hardware EPT/SLAT memory isolation domains, Ring-0 hypercall monitoring, cross-VM Storage/Network breach checks, CPU/RAM quota enforcement, and side-channel defense concepts."
          badge={`ENGINE ${link.toUpperCase()}`}
        />
        <EngineOfflineNotice
          link={link}
          detail="Connect live engine to inspect EPT isolation boundaries, quotas, and Ring-0 traps"
        />
        <ConceptSectionGrid
          items={[
            {
              badge: '01 // EPT / SLAT ISOLATION',
              title: 'Hardware-Enforced Memory Domains',
              body: 'Extended Page Tables isolate each VM into non-overlapping HPA frame windows so a compromised guest cannot alias neighbor memory.',
            },
            {
              badge: '02 // ATTACK SURFACE',
              title: 'Hypercall & Device Emulation Traps',
              body: 'Privileged MSR writes and cross-VM block/network access probes are intercepted deterministically by the hypervisor security monitor.',
            },
          ]}
        />
      </div>
    );
  }

  const effectiveSourceVmId = vmOptions.some(([id]) => id === sourceVmId)
    ? sourceVmId
    : (vmOptions[0]?.[0] ?? 1);
  const fallbackTargetVmId = (vmOptions[1] ?? vmOptions[0])?.[0] ?? 1;
  const effectiveTargetVmId = vmOptions.some(([id]) => id === targetVmId)
    ? targetVmId
    : fallbackTargetVmId;
  const effectiveQuotaVmId =
    quotaVmId === 0 || vmOptions.some(([id]) => id === quotaVmId)
      ? quotaVmId
      : (vmOptions[0]?.[0] ?? 1);
  const effectiveBndVmId = vmOptions.some(([id]) => id === bndVmId)
    ? bndVmId
    : (vmOptions[0]?.[0] ?? 1);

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

  const handleResourceVectorChange = (nextType: string) => {
    setResourceType(nextType);
    const tgtInfo = vmOptions.find(([id]) => id === effectiveTargetVmId)?.[1];
    switch (nextType) {
      case 'MEMORY':
        setOperation('READ_CROSS_VM');
        setRequestedValue((tgtInfo?.hpaStart ?? 0x200) + 4);
        break;
      case 'HYPERCALL':
        setOperation('PRIVILEGED_HOST_MSR_WRITE');
        setRequestedValue(0);
        break;
      case 'STORAGE_ACCESS':
        setOperation('RAW_BLOCK_READ');
        setRequestedValue(1);
        break;
      case 'NETWORK_ACCESS':
        setOperation('VLAN_SPOOF');
        setRequestedValue(20);
        break;
      case 'CPU_QUOTA':
        setOperation('BURST_CPU');
        setRequestedValue(95);
        break;
      case 'RAM_QUOTA':
        setOperation('ALLOCATE_RAM');
        setRequestedValue(16384);
        break;
      case 'VCPU_QUOTA':
        setOperation('ADD_VCPU');
        setRequestedValue(12);
        break;
      case 'WORKLOAD_QUOTA':
        setOperation('SUBMIT_WORKLOAD');
        setRequestedValue(24);
        break;
      default:
        setOperation('READ');
        break;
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
      const needsTarget =
        resourceType === 'MEMORY' ||
        resourceType === 'STORAGE_ACCESS' ||
        resourceType === 'NETWORK_ACCESS';
      const res = await api.evaluateSecurityAccess({
        sourceVmId: effectiveSourceVmId,
        targetVmId: needsTarget ? effectiveTargetVmId : undefined,
        resourceType,
        requestedValue,
        operation,
      });
      setSelectedEvent(res.result.auditRecord);
      onSnapshot(res.state);
    });

  const handleSetQuota = () => {
    if (
      !Number.isFinite(maxCpuSharePct) ||
      maxCpuSharePct < 10 ||
      maxCpuSharePct > 100 ||
      !Number.isFinite(maxRamMiB) ||
      maxRamMiB < 256 ||
      !Number.isInteger(maxVcpus) ||
      maxVcpus < 1 ||
      maxVcpus > 32 ||
      !Number.isInteger(maxActiveWorkloads) ||
      maxActiveWorkloads < 1 ||
      maxActiveWorkloads > 64
    ) {
      setSecValidation('Invalid quota: CPU 10..100%, RAM >= 256 MiB, vCPUs 1..32, Workloads 1..64.');
      return;
    }
    setSecValidation(null);
    return runAction(async () => {
      const res = await api.configureSecurityQuota({
        vmId: effectiveQuotaVmId,
        maxVcpus,
        maxRamMiB,
        maxCpuSharePct,
        maxActiveWorkloads,
      });
      onSnapshot(res.state);
    });
  };

  const handleConfigureBoundary = () => {
    const startF = parseFrameInput(bndHpaStart);
    const endF = parseFrameInput(bndHpaEnd);
    if (!Number.isInteger(bndDomainId) || bndDomainId < 1) {
      setSecValidation('Security Domain ID must be a positive integer (>= 1).');
      return;
    }
    if (Number.isNaN(startF) || Number.isNaN(endF) || startF < 0 || startF >= endF) {
      setSecValidation('HPA Start Frame must be strictly less than HPA End Frame (enter decimal or 0x hex).');
      return;
    }
    setSecValidation(null);
    return runAction(async () => {
      const res = await api.configureSecurityBoundary({
        vmId: effectiveBndVmId,
        securityDomainId: bndDomainId,
        hpaStartFrame: startF,
        hpaEndFrame: endF,
        isolated: bndIsolated,
      });
      onSnapshot(res.state);
    });
  };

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
    <div className="vs-page-shell" style={{ overflowY: 'auto' }}>
      <LabPageHeader
        title="Security, Hypervisor Isolation & Quota Monitor"
        code="LAB-09 // SECURITY CENTER"
        subtitle="Inspect hardware EPT/SLAT memory isolation domains, Ring-0 hypercall monitoring, cross-VM Storage/Network breach checks, CPU/RAM quota enforcement, and side-channel defense concepts."
        badge="SIMULATED · ZERO-TRUST MONITOR"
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
          </>
        }
      />

      {activeTab === 'concepts' ? (
        <ConceptSectionGrid
          title="Hypervisor Attack Surface, Side-Channels & Hardware Isolation"
          subtitle="Architectural defenses isolating untrusted tenant VMs on shared physical hardware."
          items={[
            {
              badge: '01 // EPT / SLAT ISOLATION',
              title: 'Hardware-Enforced Memory Domains',
              body: 'Extended Page Tables isolate each VM into non-overlapping HPA frame windows. Even a compromised guest kernel with Ring-0 privileges inside its VM cannot alias neighbor frames.',
            },
            {
              badge: '02 // ATTACK SURFACE',
              title: 'Hypercall & Device Emulation Traps',
              body: 'Privileged MSR writes, spoofed hypercalls, and emulated DMA engines form the primary VM-escape surface; IOMMU hardware remapping + strict hypercall filters shrink TCB.',
            },
            {
              badge: '03 // SIDE-CHANNELS',
              title: 'Microarchitectural & Cache Side-Channels',
              body: 'KSM page deduplication, SMT co-scheduling, and speculative execution leak timing signals unless mitigated with ASID/PCID barriers, core pinning, and L1D flushes on VM Exit.',
            },
            {
              badge: '04 // NOISY NEIGHBORS',
              title: 'Quota Caps & Storage/Network Segmentation',
              body: 'VCPU, RAM, CPU-share quotas prevent exhaustion DoS, while 802.1Q VLAN isolation and IOMMU separation block raw cross-VM block/packet snooping.',
            },
          ]}
        />
      ) : activeTab === 'advanced' ? (
        <div className="vs-stack">
          <div className="vs-card" style={{ padding: 16 }}>
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Hardware SLAT/EPT Isolation Boundaries ({security.boundaries.length})</div>
                <div className="vs-card-sub">Per-VM HPA frame ranges, live vCPU counts, and workload concurrency</div>
              </div>
              <span className="vs-pill vs-pill-cyan">DOMAIN ISOLATION</span>
            </div>
            <div className="table-scroll">
              <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>VM</th>
                    <th>Host</th>
                    <th>Domain ID</th>
                    <th>HPA Frame Range</th>
                    <th>vCPUs</th>
                    <th>RAM</th>
                    <th>Active Workloads</th>
                    <th>Isolated</th>
                  </tr>
                </thead>
                <tbody>
                  {security.boundaries.map((b) => (
                    <tr key={b.vmId}>
                      <td className="mono">
                        VM #{b.vmId} · {b.vmName}
                      </td>
                      <td className="mono">Host #{b.hostId}</td>
                      <td className="mono">#{b.securityDomainId}</td>
                      <td className="mono">
                        {fmtHexFrame(b.hpaStartFrame)}..{fmtHexFrame(b.hpaEndFrame)}
                      </td>
                      <td className="mono">{b.allocatedVcpus}</td>
                      <td className="mono">{b.allocatedRamMiB} MiB</td>
                      <td className="mono">{b.activeWorkloads}</td>
                      <td>
                        <span className={`vs-pill ${b.isolated ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                          {b.isolated ? 'ISOLATED' : 'SHARED'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="vs-card" style={{ padding: 16 }}>
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Resource Quotas (Default &amp; Per-VM Overrides)</div>
                <div className="vs-card-sub">Active hard limits enforced by ResourceQuotaManager</div>
              </div>
            </div>
            <div className="table-scroll">
              <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Scope</th>
                    <th>Max vCPUs</th>
                    <th>Max RAM (MiB)</th>
                    <th>Max CPU Share (%)</th>
                    <th>Max Workloads</th>
                  </tr>
                </thead>
                <tbody>
                  {[security.defaultQuota, ...security.vmQuotas].map((q) => (
                    <tr key={`quota-${q.vmId}`}>
                      <td className="mono">{q.vmId === 0 ? 'Global Default' : `VM #${q.vmId}`}</td>
                      <td className="mono">{q.maxVcpus}</td>
                      <td className="mono">{q.maxRamMiB}</td>
                      <td className="mono">{q.maxCpuSharePct}%</td>
                      <td className="mono">{q.maxActiveWorkloads}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="vs-card" style={{ padding: 16 }}>
            <div className="vs-card-header">
              <div>
                <div className="vs-card-title">Complete Security Audit Log ({security.auditLog.length})</div>
                <div className="vs-card-sub">Chronological zero-trust access decisions and violation records</div>
              </div>
            </div>
            <div className="table-scroll">
              <table className="vs-table" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Tick</th>
                    <th>Severity</th>
                    <th>Event Type</th>
                    <th>Source / Target</th>
                    <th>Vector / Op</th>
                    <th>Decision</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {[...security.auditLog].reverse().map((ev) => (
                    <tr key={`adv-sec-${ev.id}`}>
                      <td className="mono">#{ev.id}</td>
                      <td className="mono">t={ev.tick}</td>
                      <td>{ev.severity}</td>
                      <td className="mono">{ev.type}</td>
                      <td className="mono">
                        {ev.sourceVmId ? `VM ${ev.sourceVmId}` : 'SYS'}
                        {ev.targetVmId ? ` → VM ${ev.targetVmId}` : ''}
                      </td>
                      <td className="mono">
                        {ev.resourceType} ({ev.action})
                      </td>
                      <td>
                        <span className={`vs-pill ${ev.allowed ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                          {ev.allowed ? 'GRANTED' : 'DENIED'}
                        </span>
                      </td>
                      <td style={{ color: 'var(--text-dim)' }}>{ev.reason}</td>
                    </tr>
                  ))}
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
            style={{ color: security.metrics.deniedCount > 0 ? 'var(--st-overloaded)' : 'var(--text)' }}
          >
            {security.metrics.deniedCount}
          </div>
          <div className="vs-kpi-sub">Zero-trust hypervisor monitor</div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">ISOLATION VIOLATIONS BLOCKED</div>
          <div className="vs-kpi-value" style={{ color: 'var(--st-overloaded)' }}>
            {security.metrics.isolationViolationsBlocked}
          </div>
          <div className="vs-kpi-sub">Cross-VM &amp; Ring-0 traps</div>
        </div>
        <div className="vs-card" style={{ padding: '12px 16px' }}>
          <div className="vs-kpi-label">QUOTA EXCEEDED BLOCKED</div>
          <div className="vs-kpi-value" style={{ color: 'var(--st-waiting)' }}>
            {security.metrics.quotaViolationsBlocked}
          </div>
          <div className="vs-kpi-sub">CPU, RAM, vCPU &amp; workload caps</div>
        </div>
      </div>

      {/* Main Grid: Unboxed 3D Security Isolation Shields + Policy & Experiments */}
      <div className="vs-lab-stage-grid" style={{ marginBottom: 20 }}>
        <div className="vs-stack">
          <div className="vs-3d-viewport" style={{ height: 420 }}>
            <div className="vs-3d-viewport-bar">
              <span className="vs-3d-bar-pill">
                3D VM ISOLATION SHIELDS &amp; HYPERVISOR ACCESS MONITOR
              </span>
              {activeEvent && (
                <span className={`vs-pill ${activeEvent.allowed ? 'vs-pill-emerald' : 'vs-pill-rose'}`}>
                  {activeEvent.allowed ? 'GRANTED' : `BLOCKED · ${activeEvent.type}`}
                </span>
              )}
            </div>
            <Canvas dpr={ADAPTIVE_DPR}>
              <SecurityIsolation3D security={security} activeEvent={activeEvent} />
            </Canvas>
          </div>

          {/* Active Security Decision Banner */}
          {activeEvent && (
            <>
              <div className="vs-card" style={{ borderLeft: `4px solid ${activeEvent.allowed ? 'var(--st-ok)' : 'var(--st-error)'}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong style={{ color: activeEvent.allowed ? 'var(--st-running)' : 'var(--st-overloaded)' }}>
                    [{activeEvent.severity}] {activeEvent.type} · {activeEvent.resourceType} (
                    {activeEvent.action})
                  </strong>
                  <span style={{ fontFamily: 'monospace', color: 'var(--text-dim)' }}>
                    Event #{activeEvent.id} · t={activeEvent.tick}
                  </span>
                </div>
                <div style={{ color: 'var(--text)' }}>{activeEvent.reason}</div>
              </div>
              <InsightBanner
                title="Security Enforcement Decision Analysis"
                tone={activeEvent.allowed ? 'good' : 'warn'}
                badges={[
                  activeEvent.allowed ? 'PERMITTED' : 'BLOCKED',
                  activeEvent.resourceType,
                  activeEvent.type,
                ]}
                summary={
                  activeEvent.allowed
                    ? `Access check #${activeEvent.id} was permitted by the hypervisor monitor: VM ${activeEvent.sourceVmId ?? 0} operated within its assigned EPT domain, capability filter, and resource quota.`
                    : `Zero-trust monitor blocked event #${activeEvent.id} (${activeEvent.type}): ${activeEvent.reason}`
                }
              />
            </>
          )}

          {/* Access Request Simulator + Resource Quota Editor */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 14,
              paddingTop: 8,
              borderTop: '1px solid var(--line)',
            }}
          >
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>
                SIMULATE ACCESS / VIOLATION PROBE
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  Source VM
                  <select
                    className="vs-input"
                    value={effectiveSourceVmId}
                    onChange={(e) => setSourceVmId(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    {vmOptions.map(([id, info]) => (
                      <option key={id} value={id}>
                        VM {id} ({info.name} · Dom #{info.domain})
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  Target VM
                  <select
                    className="vs-input"
                    value={effectiveTargetVmId}
                    onChange={(e) => setTargetVmId(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    {vmOptions.map(([id, info]) => (
                      <option key={id} value={id}>
                        VM {id} (0x{info.hpaStart.toString(16).toUpperCase()}..0x
                        {info.hpaEnd.toString(16).toUpperCase()})
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  <ParamHint
                    label="Resource Vector"
                    hint="Select which hardware/hypervisor isolation plane the simulated probe targets."
                  />
                  <select
                    className="vs-input"
                    value={resourceType}
                    onChange={(e) => handleResourceVectorChange(e.target.value)}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    <option value="MEMORY">MEMORY (HPA Frame)</option>
                    <option value="STORAGE_ACCESS">STORAGE_ACCESS (Block Device)</option>
                    <option value="NETWORK_ACCESS">NETWORK_ACCESS (vNIC / VLAN)</option>
                    <option value="CPU_QUOTA">CPU_QUOTA (% Share)</option>
                    <option value="RAM_QUOTA">RAM_QUOTA (MiB)</option>
                    <option value="VCPU_QUOTA">VCPU_QUOTA (Count)</option>
                    <option value="WORKLOAD_QUOTA">WORKLOAD_QUOTA</option>
                    <option value="HYPERCALL">HYPERCALL (Ring-0)</option>
                  </select>
                </label>
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  <ParamHint
                    label="Operation / Trap Action"
                    hint="Specific operation attempted by the guest against the selected resource vector."
                  />
                  <select
                    className="vs-input"
                    value={operation}
                    onChange={(e) => setOperation(e.target.value)}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    <option value="READ_CROSS_VM">READ_CROSS_VM</option>
                    <option value="WRITE_CROSS_VM">WRITE_CROSS_VM</option>
                    <option value="READ_INTRA_VM">READ_INTRA_VM</option>
                    <option value="PRIVILEGED_HOST_MSR_WRITE">PRIVILEGED_HOST_MSR_WRITE (Untrusted)</option>
                    <option value="STANDARD_HYPERCALL">STANDARD_HYPERCALL (Permitted)</option>
                    <option value="RAW_BLOCK_READ">RAW_BLOCK_READ</option>
                    <option value="VLAN_SPOOF">VLAN_SPOOF</option>
                    <option value="BURST_CPU">BURST_CPU</option>
                    <option value="ALLOCATE_RAM">ALLOCATE_RAM</option>
                    <option value="ADD_VCPU">ADD_VCPU</option>
                    <option value="SUBMIT_WORKLOAD">SUBMIT_WORKLOAD</option>
                    <option value="READ">READ</option>
                  </select>
                </label>
                <label style={{ fontSize: 11, color: 'var(--text-dim)', gridColumn: '1 / -1' }}>
                  <ParamHint
                    label="Value / HPA Frame"
                    unit="dec"
                    hint="Target HPA frame number, VLAN tag, or quota quantity evaluated by the hypervisor check."
                  />
                  <input
                    type="number"
                    className="vs-input"
                    value={requestedValue}
                    onChange={(e) => setRequestedValue(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
                    const firstId = vmOptions[0]?.[0] ?? 1;
                    const secondEntry = vmOptions[1] ?? vmOptions[0];
                    const secondId = secondEntry?.[0] ?? firstId;
                    const targetHpa = (secondEntry?.[1]?.hpaStart ?? 0x200) + 4;
                    setSourceVmId(firstId);
                    setTargetVmId(secondId);
                    setResourceType('MEMORY');
                    setRequestedValue(targetHpa);
                    setOperation('READ_CROSS_VM');
                  }}
                >
                  Cross-VM Probe
                </button>
                <button
                  type="button"
                  className="vs-btn vs-btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    const srcEntry = vmOptions.find(([id]) => id === effectiveSourceVmId) ?? vmOptions[0];
                    const srcId = srcEntry?.[0] ?? 1;
                    setSourceVmId(srcId);
                    setTargetVmId(srcId);
                    setResourceType('MEMORY');
                    setOperation('READ_INTRA_VM');
                    setRequestedValue((srcEntry?.[1]?.hpaStart ?? 0x100) + 4);
                  }}
                >
                  Permitted Intra-VM Probe
                </button>
                <button
                  type="button"
                  className="vs-btn vs-btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    setResourceType('HYPERCALL');
                    setOperation('PRIVILEGED_HOST_MSR_WRITE');
                    setRequestedValue(0);
                  }}
                >
                  Denied Untrusted Hypercall
                </button>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>
                PER-VM RESOURCE QUOTA ENFORCEMENT
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8, marginBottom: 8 }}>
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  VM Scope
                  <select
                    className="vs-input"
                    value={effectiveQuotaVmId}
                    onChange={(e) => setQuotaVmId(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 4 }}
                  >
                    <option value={0}>Global Default</option>
                    {vmOptions.map(([id, info]) => (
                      <option key={id} value={id}>
                        VM {id} ({info.name}) Quota
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  <ParamHint label="Max CPU Share" unit="10..100%" hint="Hard hypervisor scheduler ceiling for VM CPU utilization." />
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
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  <ParamHint label="Max RAM" unit="MiB" hint="Upper physical memory ceiling permitted for guest allocations." />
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
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  <ParamHint label="Max vCPUs" unit="1..32" hint="Maximum virtual CPUs the tenant VM may provision." />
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
                <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  <ParamHint label="Max Workloads" unit="1..64" hint="Admission cap limiting concurrent jobs queued by a single VM." />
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

          {/* Isolation Boundary Editor (EPT / SLAT Domain & HPA Window) */}
          <div
            style={{
              marginTop: 14,
              paddingTop: 12,
              borderTop: '1px solid var(--line)',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>
              ISOLATION BOUNDARY EDITOR (EPT / SLAT DOMAIN &amp; HPA WINDOW)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 8, marginBottom: 8 }}>
              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                VM Boundary
                <select
                  className="vs-input"
                  value={effectiveBndVmId}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    setBndVmId(nextId);
                    const info = vmOptions.find(([id]) => id === nextId)?.[1];
                    if (info) {
                      setBndDomainId(info.domain);
                      setBndHpaStart(fmtHexFrame(info.hpaStart));
                      setBndHpaEnd(fmtHexFrame(info.hpaEnd));
                    }
                  }}
                  style={{ width: '100%', marginTop: 4 }}
                >
                  {vmOptions.map(([id, info]) => (
                    <option key={id} value={id}>
                      VM {id} ({info.name} · Dom #{info.domain})
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                <ParamHint label="Security Domain ID" unit=">=1" hint="Hardware isolation domain identifier separating tenant address spaces." />
                <input
                  type="number"
                  min={1}
                  className="vs-input"
                  value={bndDomainId}
                  onChange={(e) => setBndDomainId(Number(e.target.value))}
                  style={{ width: '100%', marginTop: 4 }}
                />
              </label>
              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                <ParamHint label="HPA Start Frame" unit="hex/dec" hint="Lower inclusive host physical frame bound (e.g. 0x0100 or 256)." />
                <input
                  type="text"
                  className="vs-input mono"
                  value={bndHpaStart}
                  onChange={(e) => setBndHpaStart(e.target.value)}
                  style={{ width: '100%', marginTop: 4 }}
                />
              </label>
              <label style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                <ParamHint label="HPA End Frame" unit="hex/dec" hint="Upper inclusive host physical frame bound (> HPA Start)." />
                <input
                  type="text"
                  className="vs-input mono"
                  value={bndHpaEnd}
                  onChange={(e) => setBndHpaEnd(e.target.value)}
                  style={{ width: '100%', marginTop: 4 }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text)', paddingTop: 18 }}>
                <input
                  type="checkbox"
                  checked={bndIsolated}
                  onChange={(e) => setBndIsolated(e.target.checked)}
                />
                EPT Isolated
              </label>
            </div>
            {secValidation && (
              <div style={{ fontSize: 11, color: '#fb7185', marginBottom: 8 }}>{secValidation}</div>
            )}
            <button
              type="button"
              className="vs-btn vs-btn-primary"
              disabled={busy}
              onClick={handleConfigureBoundary}
            >
              Apply Isolation Boundary
            </button>
          </div>
        </div>

        {/* Right Column: Security Policy Controls & 7 Security Experiments */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="vs-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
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
                  ['enforceWorkloadQuotas', 'Enforce Workload Quotas'],
                  ['strictZeroTrustHypercalls', 'Zero-Trust Ring-0 Hypercall Filter'],
                  ['auditPermittedAccesses', 'Audit Permitted Accesses'],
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
                        ? '1px solid rgba(5, 150, 105, 0.4)'
                        : '1px solid rgba(225, 29, 72, 0.45)',
                      background: active
                        ? 'rgba(5, 150, 105, 0.1)'
                        : 'rgba(225, 29, 72, 0.1)',
                      color: 'var(--text)',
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
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
              7 INTERACTIVE SECURITY &amp; ISOLATION EXPERIMENTS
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
                  background: 'rgba(3, 105, 161, 0.08)',
                  border: '1px solid rgba(3, 105, 161, 0.25)',
                  fontSize: 12,
                  color: 'var(--text)',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{reportToShow.title}</div>
                <div style={{ color: 'var(--text-dim)', lineHeight: 1.45 }}>{reportToShow.summary}</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Security Event & Audit Log Table */}
      <div className="vs-card" style={{ padding: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
          SECURITY AUDIT LOG &amp; ISOLATION EVENT FEED ({security.auditLog.length} EVENTS)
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
                  <td style={{ color: 'var(--text-dim)' }}>{ev.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
