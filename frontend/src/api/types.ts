// Wire format of the VIRTUSIM C++ API (protocol v1).
// Mirrors backend/api/Serialization.cpp and docs/API.md. Keep in sync.

export type Id = number;

export type CoreState = 'idle' | 'executing' | 'switching' | 'overloaded' | 'disabled';
export type VmState = 'created' | 'running' | 'paused' | 'stopped' | 'migrating' | 'error';
export type VcpuState = 'idle' | 'ready' | 'running';
export type WorkloadState = 'pending' | 'ready' | 'running' | 'completed';
export type SimRunState = 'stopped' | 'running' | 'paused';
export type SchedulerAlgorithm = 'FCFS' | 'RoundRobin' | 'Priority' | 'SJF' | 'WeightedFair';
export type ContextSwitchReason =
  | 'quantum_expired'
  | 'priority_preemption'
  | 'workload_completed'
  | 'vcpu_blocked'
  | 'scheduler_selection';

export interface PhysicalCore {
  id: Id;
  hostId: Id;
  index: number;
  state: CoreState;
  vcpuId: Id | null;
  switchingFromVcpuId?: Id | null;
  switchingToVcpuId?: Id | null;
  switchRemainingTicks?: number;
  busyTicks: number;
  idleTicks?: number;
  switchingTicks?: number;
  elapsedTicks: number;
  contextSwitches?: number;
  utilization: number;
}

export interface Host {
  id: Id;
  name: string;
  ramMiB: number;
  allocatedRamMiB: number;
  utilization?: number;
  cores: PhysicalCore[];
}

export interface VirtualCpu {
  id: Id;
  vmId: Id;
  hostId?: Id;
  index: number;
  state: VcpuState;
  workloadId: Id | null;
  coreId: Id | null;
  lastCoreId?: Id | null;
  runTicks: number;
  waitTicks?: number;
  quantumUsedTicks?: number;
  virtualRuntime?: number;
  priority?: number;
  weight?: number;
  contextSwitches?: number;
  preemptions?: number;
  migrations?: number;
  affinityCores?: Id[];
}

export interface VirtualMachine {
  id: Id;
  name: string;
  hostId: Id;
  ramMiB: number;
  priority?: number;
  weight?: number;
  state: VmState;
  vcpus: VirtualCpu[];
}

export interface Workload {
  id: Id;
  vmId: Id;
  targetVcpuId?: Id | null;
  name: string;
  type: 'cpu';
  state: WorkloadState;
  arrivalTick: number;
  burstTicks: number;
  remainingTicks: number;
  executedTicks?: number;
  priority: number;
  weight?: number;
  burstFromRng: boolean;
  vcpuId: Id | null;
  firstRunTick: number | null;
  completionTick: number | null;
  waitingTicks?: number | null;
  turnaroundTicks?: number | null;
  responseTicks?: number | null;
}

export type EventType =
  | 'SIMULATION_RESET'
  | 'SIMULATION_STARTED'
  | 'SIMULATION_PAUSED'
  | 'SIMULATION_RESUMED'
  | 'SIMULATION_STEP_COMPLETED'
  | 'HOST_CREATED'
  | 'VM_CREATED'
  | 'VCPU_CREATED'
  | 'WORKLOAD_CREATED'
  | 'WORKLOAD_ARRIVED'
  | 'WORKLOAD_ASSIGNED'
  | 'VCPU_READY'
  | 'VCPU_DISPATCHED'
  | 'VCPU_PREEMPTED'
  | 'CONTEXT_SWITCH_STARTED'
  | 'CONTEXT_SWITCH_COMPLETED'
  | 'CORE_EXECUTED'
  | 'WORKLOAD_COMPLETED'
  | 'VCPU_RELEASED'
  | 'CORE_BECAME_IDLE'
  | 'VCPU_MIGRATED'
  | 'TICK_ADVANCED'
  | 'MEMORY_CONFIGURED'
  | 'PAGE_TABLE_UPDATED'
  | 'TLB_HIT'
  | 'TLB_MISS'
  | 'PAGE_TABLE_WALK_COMPLETED'
  | 'ADDRESS_TRANSLATED'
  | 'PAGE_FAULT_OCCURRED'
  | 'TLB_FLUSHED'
  | 'MIGRATION_PREPARED'
  | 'MIGRATION_STARTED'
  | 'MIGRATION_PRECOPY_ITERATION'
  | 'MIGRATION_STOP_AND_COPY'
  | 'MIGRATION_COMPLETED'
  | 'MIGRATION_FAILED'
  | 'MIGRATION_CANCELLED'
  | 'ISOLATION_BOUNDARY_CREATED'
  | 'RESOURCE_ACCESS_GRANTED'
  | 'RESOURCE_ACCESS_DENIED'
  | 'QUOTA_EXCEEDED'
  | 'INVALID_MEMORY_ACCESS'
  | 'SECURITY_POLICY_UPDATED'
  | 'SECURITY_VIOLATION';

export interface SimEvent {
  seq: number;
  epoch: number;
  tick: number;
  timeUs: number;
  type: EventType;
  hostId: Id | null;
  coreId: Id | null;
  vmId: Id | null;
  vcpuId: Id | null;
  workloadId: Id | null;
  value: number | null;
  detail: string;
}

export interface SchedulerConfig {
  algorithm: SchedulerAlgorithm;
  quantumTicks: number;
  preemptive: boolean;
  higherNumberHigherPriority: boolean;
  contextSwitchOverheadTicks: number;
}

export interface ContextSwitchRecord {
  id: Id;
  hostId: Id;
  coreId: Id;
  prevVcpuId: Id | null;
  nextVcpuId: Id | null;
  tick: number;
  timeUs: number;
  reason: ContextSwitchReason;
  overheadTicks: number;
}

export interface CoreTimelineSegment {
  hostId: Id;
  coreId: Id;
  coreIndex: number;
  startTick: number;
  endTick: number;
  state: CoreState;
  vcpuId: Id | null;
  vmId: Id | null;
  workloadId: Id | null;
}

export interface HostMetricsSummary {
  hostId: Id;
  name: string;
  coreCount: number;
  busyTicks: number;
  idleTicks: number;
  switchingTicks: number;
  elapsedTicks: number;
  utilizationPct: number;
  contextSwitches: number;
}

export interface CoreMetricsSummary {
  coreId: Id;
  hostId: Id;
  index: number;
  busyTicks: number;
  idleTicks: number;
  switchingTicks: number;
  elapsedTicks: number;
  utilizationPct: number;
  contextSwitches: number;
}

export interface VcpuMetricsSummary {
  vcpuId: Id;
  vmId: Id;
  vmName: string;
  index: number;
  priority: number;
  weight: number;
  runTicks: number;
  waitTicks: number;
  virtualRuntime: number;
  contextSwitches: number;
  preemptions: number;
  migrations: number;
  targetSharePct: number;
  actualSharePct: number;
}

export interface SimulationMetrics {
  simulated: true;
  totalSimulatedTicks: number;
  totalSimulatedTimeUs: number;
  timestepUs: number;
  totalUtilizationPct: number;
  totalBusyTicks: number;
  totalIdleTicks: number;
  totalSwitchingTicks: number;
  totalContextSwitches: number;
  totalPreemptions: number;
  totalVcpuMigrations: number;
  completedWorkloads: number;
  runningWorkloads: number;
  readyWorkloads: number;
  pendingWorkloads: number;
  totalWorkloads: number;
  avgWaitingTicks: number;
  avgWaitingTimeMs: number;
  avgTurnaroundTicks: number;
  avgTurnaroundTimeMs: number;
  avgResponseTicks: number;
  avgResponseTimeMs: number;
  throughputPerSec: number;
  throughputPer100Ticks: number;
  jainFairnessIndex: number;
  hosts: HostMetricsSummary[];
  cores: CoreMetricsSummary[];
  vcpus: VcpuMetricsSummary[];
}

export interface EngineConfig {
  seed: number;
  scheduler: string;
  schedulerConfig?: SchedulerConfig;
  maxHosts: number;
  coresPerHost: number;
  maxCoresPerHost?: number;
  maxVms: number;
  minVcpusPerVm: number;
  maxVcpusPerVm: number;
  rngBurstMinTicks: number;
  rngBurstMaxTicks: number;
  maxTicksPerStep: number;
}

export interface Snapshot {
  simulated: true;
  epoch: number;
  lastSeq: number;
  digest: string;
  clock: { tick: number; timeUs: number; timestepUs: number };
  run: { mode: string; state?: SimRunState; note: string };
  config: EngineConfig;
  hosts: Host[];
  vms: VirtualMachine[];
  workloads: Workload[];
  contextSwitches?: ContextSwitchRecord[];
  timeline?: CoreTimelineSegment[];
  metrics?: SimulationMetrics;
  memory?: MemoryState;
  migration?: MigrationStatePayload;
  security?: SecurityStatePayload;
}

// ---- P6 Memory Virtualization Types ----------------------------------------

export type MemoryAccessType = 'READ' | 'WRITE' | 'EXECUTE';

export interface MemoryConfig {
  addressBits: number;
  pageSizeBytes: number;
  pageTableLevels: number;
  tlbCapacity: number;
  tlbHitLatencyNs: number;
  pageWalkLevelLatencyNs: number;
  pageFaultPenaltyNs: number;
  autoAllocateOnFault: boolean;
}

export interface TlbEntryDto {
  slotIndex: number;
  valid: boolean;
  vmId: Id;
  vpn: number;
  gpfn: number;
  hpfn: number;
  permissions: string;
  lruOrder: number;
  hitCount: number;
  insertedTick: number;
  lastHitTick: number;
}

export interface GuestPageTableEntryDto {
  vmId: Id;
  vpn: number;
  gpfn: number;
  valid: boolean;
  dirty: boolean;
  accessed: boolean;
  permissions: string;
  read: boolean;
  write: boolean;
  execute: boolean;
  lastAccessedTick: number;
}

export interface EptEntryDto {
  vmId: Id;
  gpfn: number;
  hpfn: number;
  valid: boolean;
  permissions: string;
}

export interface PageTableDto {
  vmId: Id;
  guestEntries: GuestPageTableEntryDto[];
  eptEntries: EptEntryDto[];
}

export interface TranslationWalkStep {
  stepIndex: number;
  stage: string;
  description: string;
  indexValue: number;
  resolvedFrame: number;
  success: boolean;
  latencyNs: number;
}

export interface TranslationResult {
  id: number;
  tick: number;
  vmId: Id;
  accessType: MemoryAccessType;
  gva: number;
  vpn: number;
  offset: number;
  vpnLevelIndices: number[];
  tlbHit: boolean;
  tlbSlot: number | null;
  pageFault: boolean;
  permissionFault: boolean;
  eptViolation: boolean;
  faultReason: string;
  gpfn: number | null;
  gpa: number | null;
  hpfn: number | null;
  hpa: number | null;
  evictedTlbEntry: boolean;
  evictedVpn: number | null;
  latencyNs: number;
  walkSteps: TranslationWalkStep[];
}

export interface MemoryMetrics {
  totalAccesses: number;
  tlbHits: number;
  tlbMisses: number;
  tlbHitRatio: number;
  tlbMissRatio: number;
  pageTableWalks: number;
  pageFaults: number;
  permissionFaults: number;
  eptViolations: number;
  tlbEvictions: number;
  tlbFlushes: number;
  totalLatencyNs: number;
  averageLatencyNs: number;
}

export interface TlbCapacityComparisonPoint {
  tlbCapacity: number;
  accesses: number;
  hits: number;
  misses: number;
  hitRatio: number;
  avgLatencyNs: number;
}

export interface MemoryExperimentReport {
  experimentId: string;
  title: string;
  summary: string;
  configUsed: MemoryConfig;
  metrics: MemoryMetrics;
  trace: TranslationResult[];
  capacityComparison: TlbCapacityComparisonPoint[];
}

export interface MemoryState {
  simulated: true;
  config: MemoryConfig;
  offsetBits: number;
  vpnBits: number;
  tlb: {
    capacity: number;
    occupancy: number;
    entries: TlbEntryDto[];
  };
  pageTables: PageTableDto[];
  metrics: MemoryMetrics;
  history: TranslationResult[];
  lastExperiment: MemoryExperimentReport | null;
}

// ---- P7 VM Migration Types -------------------------------------------------

export type MigrationStateName =
  | 'IDLE'
  | 'PREPARING'
  | 'COPYING_MEMORY'
  | 'ITERATIVE_PRECOPY'
  | 'STOP_AND_COPY'
  | 'TRANSFERRING_STATE'
  | 'ACTIVATING_DESTINATION'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export interface MigrationConfig {
  vmId: Id;
  sourceHostId: Id;
  destHostId: Id;
  vmMemoryMiB: number;
  bandwidthMiBPerSec: number;
  dirtyPageRateMiBPerSec: number;
  pageSizeBytes: number;
  maxPrecopyIterations: number;
  stopAndCopyThresholdMiB: number;
  stopAndCopyOverheadMs: number;
  timeoutMs: number;
  failureInjection: string;
}

export interface MigrationIterationRecord {
  iteration: number;
  phase: string;
  inputDirtyMiB: number;
  pagesTransferred: number;
  transferredMiB: number;
  dirtyPagesGenerated: number;
  dirtyMiBGenerated: number;
  remainingDirtyMiB: number;
  durationMs: number;
  vmPaused: boolean;
}

export interface MigrationMetrics {
  vmMemoryMiB: number;
  totalPages: number;
  totalTransferredMiB: number;
  totalPagesTransferred: number;
  totalDirtyMiBGenerated: number;
  totalDirtyPagesGenerated: number;
  remainingDirtyMiB: number;
  completedPrecopyIterations: number;
  totalDurationMs: number;
  downtimeMs: number;
  transferEfficiencyPct: number;
  sourceHostRamUtilBeforePct: number;
  sourceHostRamUtilAfterPct: number;
  destHostRamUtilBeforePct: number;
  destHostRamUtilAfterPct: number;
}

export interface MigrationTimelineEvent {
  seq: number;
  tick: number;
  state: MigrationStateName;
  message: string;
  elapsedMs: number;
}

export interface MigrationSession {
  id: Id;
  state: MigrationStateName;
  paused: boolean;
  vmName: string;
  sourceHostName: string;
  destHostName: string;
  statusDetail: string;
  failureReason: string;
  currentPrecopyIteration: number;
  startedTick: number;
  completedTick: number | null;
  config: MigrationConfig;
  metrics: MigrationMetrics;
  iterations: MigrationIterationRecord[];
  timeline: MigrationTimelineEvent[];
}

export interface MigrationStatePayload {
  simulated: true;
  activeSession: MigrationSession;
  history: MigrationSession[];
}

// ---- P8 Virtualization Security Types --------------------------------------

export interface SecurityPolicy {
  enforceMemoryIsolation: boolean;
  enforceCrossVmTransferBlock: boolean;
  enforceCpuQuotas: boolean;
  enforceMemoryQuotas: boolean;
  enforceVcpuQuotas: boolean;
  enforceWorkloadQuotas: boolean;
  strictZeroTrustHypercalls: boolean;
  auditPermittedAccesses: boolean;
}

export interface ResourceQuota {
  vmId: Id;
  maxVcpus: number;
  maxRamMiB: number;
  maxCpuSharePct: number;
  maxActiveWorkloads: number;
}

export interface IsolationBoundary {
  vmId: Id;
  vmName: string;
  hostId: Id;
  securityDomainId: number;
  hpaStartFrame: number;
  hpaEndFrame: number;
  allocatedVcpus: number;
  allocatedRamMiB: number;
  activeWorkloads: number;
  isolated: boolean;
}

export interface SecurityEventDto {
  id: number;
  tick: number;
  timeUs: number;
  type: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  sourceVmId: Id | null;
  targetVmId: Id | null;
  resourceType: string;
  action: string;
  allowed: boolean;
  reason: string;
}

export interface SecurityMetrics {
  totalChecks: number;
  grantedCount: number;
  deniedCount: number;
  isolationViolationsBlocked: number;
  quotaViolationsBlocked: number;
  policyUpdates: number;
  activeBoundaries: number;
}

export interface SecurityExperimentReport {
  experimentId: string;
  title: string;
  summary: string;
  policyUsed: SecurityPolicy;
  metrics: SecurityMetrics;
  eventsGenerated: SecurityEventDto[];
}

export interface SecurityStatePayload {
  simulated: true;
  policy: SecurityPolicy;
  defaultQuota: ResourceQuota;
  vmQuotas: ResourceQuota[];
  boundaries: IsolationBoundary[];
  metrics: SecurityMetrics;
  auditLog: SecurityEventDto[];
  lastExperiment: SecurityExperimentReport | null;
}

export interface ExperimentSummary {
  id: number;
  name: string;
  seed: number;
  scheduler: string;
  timestepUs: number;
  status: string;
  digest: string;
  config: EngineConfig;
  workloads: Workload[];
  results: {
    hosts?: Host[];
    vms?: VirtualMachine[];
    timeline?: CoreTimelineSegment[];
    contextSwitches?: ContextSwitchRecord[];
  };
  metrics: SimulationMetrics;
  createdAt: string;
  state?: Snapshot;
}

export interface ComparisonRun {
  experimentId: number;
  algorithm: SchedulerAlgorithm;
  schedulerConfig: SchedulerConfig;
  seed: number;
  ticks: number;
  digest: string;
  metrics: SimulationMetrics;
  timeline: CoreTimelineSegment[];
  contextSwitches: ContextSwitchRecord[];
  workloads: Workload[];
}

export interface ComparisonResult {
  simulated: true;
  seed: number;
  ticks: number;
  usedLiveTopology: boolean;
  runs: ComparisonRun[];
}

export interface ModuleInfo {
  name: string;
  status: 'implemented' | 'partial' | 'planned';
  milestone: string;
  note: string;
}

export interface Health {
  status: 'ok';
  simulated: true;
  product: string;
  version: string;
  protocol: number;
  schemaVersion: number;
  database: string;
  disclaimer: string;
  modules: ModuleInfo[];
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export interface EventsPage {
  epoch: number;
  lastSeq: number;
  oldestRetainedSeq: number;
  gap: boolean;
  events: SimEvent[];
}

export type ServerMessage =
  | { type: 'hello'; protocol: number; simulated: true; version: string }
  | { type: 'snapshot'; state: Snapshot }
  | { type: 'event'; event: SimEvent }
  | { type: 'pong'; nonce: unknown; tick: number }
  | { type: 'error'; error: { code: string; message: string } };
