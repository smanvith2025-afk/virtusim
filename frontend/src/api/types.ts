// Wire format of the VIRTUSIM C++ API (protocol v1).
// Mirrors backend/api/Serialization.cpp and docs/API.md. Keep in sync.

export type Id = number;

export type CoreState = 'idle' | 'executing' | 'switching' | 'overloaded' | 'disabled';
export type VmState = 'created' | 'starting' | 'running' | 'paused' | 'suspended' | 'stopped' | 'migrating' | 'error';
export type VcpuState = 'idle' | 'ready' | 'running';
export type WorkloadState = 'pending' | 'ready' | 'running' | 'blocked' | 'completed';
export type SimRunState = 'stopped' | 'running' | 'paused';
export type SchedulerAlgorithm = 'FCFS' | 'RoundRobin' | 'Priority' | 'SJF' | 'SRTF' | 'WeightedFair';
export type HypervisorType = 'type1_bare_metal' | 'type2_hosted';
export type CpuVirtMode = 'trap_and_emulate' | 'binary_translation' | 'hardware_assisted';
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
  effectivePriority?: number;
  agingBoost?: number;
  weight?: number;
  burstFromRng: boolean;
  ioWaitTicksRemaining?: number;
  blockedWaitTotalTicks?: number;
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
  | 'HYPERVISOR_MODE_CHANGED'
  | 'VM_EXIT_TRAPPED'
  | 'VM_SUSPENDED'
  | 'VM_SNAPSHOT_CREATED'
  | 'VM_SNAPSHOT_RESTORED'
  | 'VM_CLONED'
  | 'WORKLOAD_BLOCKED'
  | 'WORKLOAD_UNBLOCKED'
  | 'MEMORY_CONFIGURED'
  | 'PAGE_TABLE_UPDATED'
  | 'TLB_HIT'
  | 'TLB_MISS'
  | 'PAGE_TABLE_WALK_COMPLETED'
  | 'ADDRESS_TRANSLATED'
  | 'PAGE_FAULT_OCCURRED'
  | 'TLB_FLUSHED'
  | 'PAGING_CONFIGURED'
  | 'PAGE_REPLACED'
  | 'MEMORY_BALLOON_ADJUSTED'
  | 'KSM_PAGES_DEDUPLICATED'
  | 'MIGRATION_PREPARED'
  | 'MIGRATION_STARTED'
  | 'MIGRATION_PRECOPY_ITERATION'
  | 'MIGRATION_STOP_AND_COPY'
  | 'MIGRATION_COMPLETED'
  | 'MIGRATION_FAILED'
  | 'MIGRATION_CANCELLED'
  | 'STORAGE_DISK_CREATED'
  | 'STORAGE_IO_PROCESSED'
  | 'STORAGE_SNAPSHOT_CREATED'
  | 'VIRTUAL_SWITCH_CREATED'
  | 'PACKET_ROUTED'
  | 'PACKET_DROPPED'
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
  agingEnabled?: boolean;
  agingIntervalTicks?: number;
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
  blockedWorkloads?: number;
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
  loadBalanceImbalancePct?: number;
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

export interface CpuVirtTelemetry {
  hypervisorType: HypervisorType;
  mode: CpuVirtMode;
  vmEntries: number;
  vmExits: number;
  ringTraps: number;
  translatedBlocks: number;
  lastTrapInstruction: string;
  cpuOvercommitRatio: number;
}

export interface VmSnapshotRecord {
  id: Id;
  vmId: Id;
  label: string;
  tick: number;
  timeUs: number;
  hostId: Id;
  vcpuCount: number;
  ramMiB: number;
  capturedState: VmState;
  priority: number;
  weight: number;
}

export interface Snapshot {
  simulated: true;
  epoch: number;
  lastSeq: number;
  digest: string;
  clock: { tick: number; timeUs: number; timestepUs: number };
  run: { mode: string; state?: SimRunState; note: string };
  config: EngineConfig;
  cpuVirt?: CpuVirtTelemetry;
  hosts: Host[];
  vms: VirtualMachine[];
  vmSnapshots?: VmSnapshotRecord[];
  workloads: Workload[];
  contextSwitches?: ContextSwitchRecord[];
  timeline?: CoreTimelineSegment[];
  metrics?: SimulationMetrics;
  memory?: MemoryState;
  paging?: PagingState;
  migration?: MigrationStatePayload;
  storage?: StorageState;
  network?: NetworkState;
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
  hugePagesEnabled?: boolean;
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
  tlbShootdowns?: number;
  hugePageHits?: number;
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

// ---- Phase 4: Paging & Frame Management Types ------------------------------

export type PageReplacementAlgorithm = 'FIFO' | 'LRU' | 'OPT' | 'CLOCK';

export interface PagingConfig {
  algorithm: PageReplacementAlgorithm;
  frameCount: number;
  pageSizeKiB: number;
  avgObjectBytes: number;
  workingSetWindow: number;
  hugePagesEnabled: boolean;
  ksmAutoEnabled: boolean;
}

export interface PhysicalFrameDto {
  frameNumber: number;
  occupied: boolean;
  ownerVmId: Id | null;
  vpn: number | null;
  referenced: boolean;
  dirty: boolean;
  hugePage: boolean;
  cowShared: boolean;
  refCount: number;
  loadedOrder: number;
  lastAccessOrder: number;
  loadedTick: number;
  contentHash: number;
  sharedAliases: Array<{ vmId: Id; vpn: number }>;
}

export interface SwapSlotDto {
  vmId: Id;
  vpn: number;
  dirty: boolean;
  writebackCount: number;
  lastSwappedTick: number;
}

export interface VmPagingQuotaDto {
  vmId: Id;
  maxFrames: number;
  balloonInflatedFrames: number;
  effectiveLimit: number;
  residentFrames: number;
  dirtyFrames: number;
  cowSharedPages: number;
  swappedPages: number;
  workingSetSize: number;
  thrashingDetected: boolean;
  pressurePct: number;
}

export interface PagingStepRecord {
  stepIndex: number;
  tick: number;
  vmId: Id;
  vpn: number;
  write: boolean;
  hit: boolean;
  pageFault: boolean;
  swapIn: boolean;
  dirtyWriteback: boolean;
  cowBreak: boolean;
  frameNumber: number;
  evictedVmId: Id | null;
  evictedVpn: number | null;
  clockHandAfter: number;
  workingSetSize: number;
  thrashing: boolean;
  algorithm: string;
  action: string;
  explanation: string;
}

export interface PagingMetrics {
  totalAccesses: number;
  pageHits: number;
  pageFaults: number;
  hitRatio: number;
  faultRate: number;
  evictions: number;
  dirtyWritebacks: number;
  swapIns: number;
  cowFaults: number;
  ksmMergedPages: number;
  ksmFramesSaved: number;
  balloonReclaimedFrames: number;
  internalFragmentationPct: number;
  externalFragmentationPct: number;
  usedFrames: number;
  freeFrames: number;
  sharedFrames: number;
  swapUsed: number;
  workingSetSize: number;
  thrashingDetected: boolean;
}

export interface PagingAlgorithmResult {
  algorithm: PageReplacementAlgorithm;
  accesses: number;
  hits: number;
  pageFaults: number;
  evictions: number;
  dirtyWritebacks: number;
  hitRatio: number;
  faultRate: number;
  trace: PagingStepRecord[];
}

export interface PagingComparisonReport {
  vmId: Id;
  frameCount: number;
  sequence: number[];
  runs: PagingAlgorithmResult[];
  summary: string;
}

export interface KsmScanResult {
  duplicateGroupsFound: number;
  pagesShared: number;
  framesReclaimed: number;
  detail: string;
}

export interface PagingState {
  simulated: true;
  config: PagingConfig;
  clockHand: number;
  frames: PhysicalFrameDto[];
  swapSlots: SwapSlotDto[];
  quotas: VmPagingQuotaDto[];
  metrics: PagingMetrics;
  history: PagingStepRecord[];
  lastComparison: PagingComparisonReport | null;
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

export type MigrationMode = 'COLD' | 'WARM' | 'LIVE_PRECOPY' | 'POST_COPY';

export interface MigrationCandidateScore {
  hostId: Id;
  hostName: string;
  eligible: boolean;
  freeRamMiB: number;
  freeCores: number;
  cpuUtilPct: number;
  score: number;
  reason: string;
}

export interface MigrationConfig {
  vmId: Id;
  sourceHostId: Id;
  destHostId: Id;
  mode?: MigrationMode;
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

// ---- Phase 5: Storage & Network Virtualization Types -----------------------

export type DiskProvisioningMode = 'THICK' | 'THIN';
export type IoBackendMode = 'EMULATED_IDE' | 'PARAVIRT_VIRTIO' | 'PASSTHROUGH_NVME';
export type StorageFormat = 'RAW' | 'QCOW2';

export interface StoragePoolDto {
  totalCapacityGiB: number;
  thickAllocatedGiB: number;
  thinUsedGiB: number;
  usedPoolGiB: number;
  freePoolGiB: number;
  virtualProvisionedGiB: number;
  overcommitRatio: number;
}

export interface VirtualDiskDto {
  id: Id;
  name: string;
  vmId: Id;
  hostId: Id;
  format: StorageFormat;
  provisioning: DiskProvisioningMode;
  ioBackend: IoBackendMode;
  virtualSizeGiB: number;
  allocatedGiB: number;
  queueDepth: number;
  iommuDmaEnabled: boolean;
  snapshotCount: number;
  readOps: number;
  writeOps: number;
  lastIops: number;
  avgLatencyUs: number;
  irqCount: number;
  vmExitCount: number;
}

export interface StorageSnapshotDto {
  id: Id;
  diskId: Id;
  parentSnapshotId: Id | null;
  label: string;
  deltaGiB: number;
  createdTick: number;
}

export interface StorageIoRecord {
  id: number;
  tick: number;
  diskId: Id;
  vmId: Id;
  op: string;
  ioPath: string;
  sizeKiB: number;
  queueDepth: number;
  interruptsGenerated: number;
  vmExitsTriggered: number;
  latencyUs: number;
  iops: number;
  thinExpanded: boolean;
}

export interface StorageMetrics {
  totalIoOps: number;
  totalReadOps: number;
  totalWriteOps: number;
  totalInterrupts: number;
  totalVmExitsForIo: number;
  totalDmaTransfers: number;
  aggregateIops: number;
  averageLatencyUs: number;
}

export interface StorageState {
  simulated: true;
  pool: StoragePoolDto;
  disks: VirtualDiskDto[];
  snapshots: StorageSnapshotDto[];
  ioHistory: StorageIoRecord[];
  metrics: StorageMetrics;
}

export type SwitchForwardingMode = 'LINUX_BRIDGE' | 'OPENVSWITCH' | 'SRIOV_VEB';
export type NetworkPathMode = 'NAT' | 'BRIDGED' | 'HOST_ONLY';

export interface VirtualSwitchDto {
  id: Id;
  name: string;
  hostId: Id;
  forwardingMode: SwitchForwardingMode;
  pathMode: NetworkPathMode;
  vlanIsolationEnabled: boolean;
  linkBandwidthMbps: number;
  baseLatencyUs?: number;
  packetLossPct?: number;
  utilizedMbps: number;
  packetsRouted: number;
  packetsDropped: number;
}

export interface VirtualNicDto {
  id: Id;
  name: string;
  vmId: Id;
  hostId: Id;
  switchId: Id;
  macAddress: string;
  vlanId: number;
  linkUp: boolean;
  srIovVf: boolean;
  txPackets: number;
  rxPackets: number;
  droppedPackets: number;
}

export interface PacketTraceRecord {
  id: number;
  tick: number;
  sourceNicId: Id;
  destNicId: Id;
  sourceVmId: Id;
  destVmId: Id;
  switchId: Id;
  vlanId: number;
  packetBytes: number;
  delivered: boolean;
  crossHost: boolean;
  dropReason: string;
  latencyUs: number;
  throughputMbps: number;
  hops: string[];
}

export interface NetworkMetrics {
  totalPackets: number;
  deliveredPackets: number;
  droppedPackets: number;
  deliveryRatio: number;
  averageLatencyUs: number;
  aggregateThroughputMbps: number;
}

export interface NetworkState {
  simulated: true;
  switches: VirtualSwitchDto[];
  vnics: VirtualNicDto[];
  packetHistory: PacketTraceRecord[];
  metrics: NetworkMetrics;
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
  ownerUserId?: number | null;
  ownerEmail?: string;
  ownerName?: string;
  name: string;
  description?: string;
  domain?: string;
  engineVersion?: string;
  versionNumber?: number;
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
  executedAt?: string;
  updatedAt?: string;
  state?: Snapshot;
}

export interface ExperimentRunRecord {
  id: number;
  experimentId: number;
  ownerUserId: number | null;
  runNumber: number;
  engineVersion: string;
  seed: number;
  algorithm: string;
  config: Record<string, unknown>;
  workloads: Workload[];
  metrics: Partial<SimulationMetrics>;
  results: Record<string, unknown>;
  status: string;
  digest: string;
  startedAt: string;
  completedAt: string;
}

export interface ExperimentVersionRecord {
  id: number;
  experimentId: number;
  ownerUserId: number | null;
  versionNumber: number;
  config: Record<string, unknown>;
  workloads: Workload[];
  notes: string;
  createdAt: string;
}

export type UserRole = 'USER' | 'SUPER_ADMIN';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';

export interface AuthUser {
  id: number;
  fullName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
  createdAt: string;
  updatedAt?: string;
  lastLoginAt?: string;
  experimentCount?: number;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AuthUser;
  csrfToken: string;
}

export interface UserPreferences {
  favouriteLabs: string[];
  recentExperiments: number[];
  updatedAt?: string;
}

export interface UserDashboardData {
  stats: {
    totalExperiments: number;
    completedExperiments: number;
    recordedExperiments: number;
    totalRuns: number;
    byDomain: Array<{ domain: string; count: number }>;
  };
  preferences: UserPreferences;
  experiments: ExperimentSummary[];
}

export interface AdminAuditLogRecord {
  id: number;
  actorUserId: number | null;
  targetUserId?: number | null;
  actorEmail: string;
  targetEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  ipAddress: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface AdminOverviewData {
  analytics: {
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    totalExperiments: number;
    totalRuns: number;
    completedExperiments: number;
    failedExperiments: number;
    auditEventCount: number;
    securityDeniedCount: number;
    databaseSizeBytes: number;
    domainUsage: Array<{ domain: string; count: number }>;
  };
  runtime: {
    version: string;
    schemaVersion: number;
    activeWorkspaces: number;
    activeWsConnections: number;
    uptimeSeconds: number;
  };
  recentAuditLogs: AdminAuditLogRecord[];
}

export interface AdminFeedbackRecord {
  id: number;
  userId: number;
  category: string;
  domain: string;
  title: string;
  description: string;
  repro: Record<string, unknown>;
  createdAt: string;
}

export interface AdminSystemHealth {
  version: string;
  schemaVersion: number;
  databasePath: string;
  databaseSizeBytes: number;
  walMode: boolean;
  activeWorkspaces: number;
  activeWsConnections: number;
  uptimeSeconds: number;
  authRequired: boolean;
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
  authRequired?: boolean;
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
