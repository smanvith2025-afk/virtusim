import type {
  ApiErrorBody,
  ComparisonResult,
  ContextSwitchRecord,
  CoreTimelineSegment,
  DiskProvisioningMode,
  EventsPage,
  ExperimentSummary,
  Health,
  IoBackendMode,
  KsmScanResult,
  MemoryAccessType,
  MemoryExperimentReport,
  MemoryState,
  MigrationCandidateScore,
  MigrationMode,
  MigrationSession,
  MigrationStatePayload,
  NetworkPathMode,
  NetworkState,
  PacketTraceRecord,
  PageReplacementAlgorithm,
  PagingComparisonReport,
  PagingState,
  PagingStepRecord,
  ResourceQuota,
  SchedulerAlgorithm,
  SchedulerConfig,
  SecurityEventDto,
  SecurityExperimentReport,
  SecurityMetrics,
  SecurityPolicy,
  SecurityStatePayload,
  SimulationMetrics,
  Snapshot,
  StorageFormat,
  StorageIoRecord,
  StorageState,
  SwitchForwardingMode,
  TranslationResult,
  VmPagingQuotaDto,
  AuthUser,
  AuthMeResponse,
  ExperimentRunRecord,
  ExperimentVersionRecord,
  UserPreferences,
  UserDashboardData,
  AdminOverviewData,
  AdminAuditLogRecord,
  AdminFeedbackRecord,
  AdminSystemHealth,
} from './types';

const API_BASE = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
let inMemoryCsrfToken = '';

export function setCsrfToken(token: string) {
  inMemoryCsrfToken = token;
}

export function getCsrfToken(): string {
  return inMemoryCsrfToken;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && inMemoryCsrfToken) headers['X-CSRF-Token'] = inMemoryCsrfToken;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'ENGINE_UNREACHABLE', 'Simulation engine is not reachable');
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(res.status, 'BAD_RESPONSE', `Non-JSON response (HTTP ${res.status})`);
  }
  if (!res.ok) {
    const err = (json as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `HTTP ${res.status}`);
  }
  return json as T;
}

type WithState<K extends string, V> = { [P in K]: V } & { state: Snapshot };

export const api = {
  health: () => request<Health>('GET', '/api/v1/health'),
  state: () => request<Snapshot>('GET', '/api/v1/state'),
  events: (since: number, limit = 500) => request<EventsPage>('GET', `/api/v1/events?since=${since}&limit=${limit}`),
  timeline: () =>
    request<{ simulated: true; tick: number; timeUs: number; timeline: CoreTimelineSegment[]; contextSwitches: ContextSwitchRecord[] }>(
      'GET',
      '/api/v1/timeline',
    ),
  metrics: () => request<SimulationMetrics>('GET', '/api/v1/metrics'),

  createHost: (body: { name: string; ramMiB?: number; cores?: number }) =>
    request<WithState<'host', unknown>>('POST', '/api/v1/hosts', body),

  createVm: (body: {
    name: string;
    hostId: number;
    vcpus: number;
    ramMiB: number;
    priority?: number;
    weight?: number;
    startImmediately?: boolean;
  }) => request<WithState<'vm', unknown>>('POST', '/api/v1/vms', body),

  vmLifecycle: (vmId: number, action: 'start' | 'pause' | 'suspend' | 'resume' | 'stop') =>
    request<WithState<'vm', unknown>>('POST', `/api/v1/vms/${vmId}/lifecycle`, { action }),

  snapshotVm: (vmId: number, label?: string) =>
    request<WithState<'snapshot', unknown>>('POST', `/api/v1/vms/${vmId}/snapshot`, label ? { label } : {}),

  restoreVmSnapshot: (vmId: number, snapshotId: number) =>
    request<WithState<'vm', unknown>>('POST', `/api/v1/vms/${vmId}/restore`, { snapshotId }),

  cloneVm: (vmId: number, name: string, targetHostId?: number) =>
    request<WithState<'vm', unknown>>('POST', `/api/v1/vms/${vmId}/clone`, targetHostId ? { name, targetHostId } : { name }),

  resizeVm: (vmId: number, ramMiB: number) =>
    request<WithState<'vm', unknown>>('POST', `/api/v1/vms/${vmId}/resize`, { ramMiB }),

  configureCpuHypervisor: (body: {
    hypervisorType?: string;
    mode?: string;
    simulateTrapVmId?: number;
    instruction?: string;
  }) => request<{ state: Snapshot }>('POST', '/api/v1/cpu/hypervisor', body),

  toggleCore: (coreId: number) =>
    request<WithState<'core', unknown>>('POST', `/api/v1/cores/${coreId}/toggle`, {}),

  deleteVm: (vmId: number) => request<WithState<'deletedVmId', number>>('DELETE', `/api/v1/vms/${vmId}`),

  addVcpu: (vmId: number, body: { priority?: number; weight?: number } = {}) =>
    request<WithState<'vcpu', unknown>>('POST', `/api/v1/vms/${vmId}/vcpus`, body),

  configureVcpu: (vcpuId: number, body: { priority?: number; weight?: number; affinityCores?: number[] }) =>
    request<WithState<'vcpu', unknown>>('POST', `/api/v1/vcpus/${vcpuId}/config`, body),

  createWorkload: (body: {
    vmId: number;
    targetVcpuId?: number;
    name: string;
    burstTicks?: number;
    arrivalTick?: number;
    priority?: number;
    weight?: number;
  }) => request<WithState<'workload', unknown>>('POST', '/api/v1/workloads', body),

  updateWorkload: (
    workloadId: number,
    body: {
      vmId?: number;
      targetVcpuId?: number | null;
      clearTargetVcpu?: boolean;
      name?: string;
      burstTicks?: number;
      arrivalTick?: number;
      priority?: number;
      weight?: number;
    },
  ) => request<WithState<'workload', unknown>>('POST', `/api/v1/workloads/${workloadId}/config`, body),

  deleteWorkload: (workloadId: number) =>
    request<WithState<'deletedWorkloadId', number>>('DELETE', `/api/v1/workloads/${workloadId}`),

  clearWorkloads: () =>
    request<WithState<'clearedCount', number>>('DELETE', '/api/v1/workloads'),

  blockWorkload: (workloadId: number, waitTicks = 4) =>
    request<WithState<'workload', unknown>>('POST', `/api/v1/workloads/${workloadId}/block`, { waitTicks }),

  generateWorkloads: (body: {
    vmId?: number;
    count?: number;
    minBurstTicks?: number;
    maxBurstTicks?: number;
    arrivalSpreadTicks?: number;
    minPriority?: number;
    maxPriority?: number;
    prefix?: string;
  }) => request<WithState<'workloads', unknown[]>>('POST', '/api/v1/workloads/generate', body),

  configureScheduler: (body: {
    algorithm?: SchedulerAlgorithm;
    quantumTicks?: number;
    preemptive?: boolean;
    higherNumberHigherPriority?: boolean;
    contextSwitchOverheadTicks?: number;
    agingEnabled?: boolean;
    agingIntervalTicks?: number;
  }) => request<WithState<'schedulerConfig', SchedulerConfig>>('POST', '/api/v1/scheduler/config', body),

  step: (ticks = 1) =>
    request<WithState<'step', { fromTick: number; toTick: number; firstSeq: number; lastSeq: number }>>(
      'POST',
      '/api/v1/simulation/step',
      { ticks },
    ),

  simulationControl: (action: 'start' | 'pause' | 'resume' | 'stop') =>
    request<WithState<'runState', string>>('POST', '/api/v1/simulation/control', { action }),

  reset: (seed?: number, timestepUs?: number) => {
    const body: { seed?: number; timestepUs?: number } = {};
    if (seed !== undefined) body.seed = seed;
    if (timestepUs !== undefined) body.timestepUs = timestepUs;
    return request<{ state: Snapshot }>('POST', '/api/v1/simulation/reset', body);
  },

  loadPreset: (preset: 'default-lab' | 'contention-lab' | 'single-host-contention', seed?: number) =>
    request<WithState<'preset', string>>('POST', '/api/v1/simulation/preset', seed === undefined ? { preset } : { preset, seed }),

  listExperiments: () => request<{ experiments: ExperimentSummary[] }>('GET', '/api/v1/experiments'),
  saveExperiment: (input?: string | { name?: string; description?: string; domain?: string }) => {
    const body = typeof input === 'string' ? { name: input } : input ?? {};
    return request<{ experiment: ExperimentSummary }>('POST', '/api/v1/experiments', body);
  },
  getExperiment: (id: number) =>
    request<{ experiment: ExperimentSummary; runs?: ExperimentRunRecord[]; versions?: ExperimentVersionRecord[] }>(
      'GET',
      `/api/v1/experiments/${id}`,
    ),
  deleteExperiment: (id: number) => request<{ deletedExperimentId: number }>('DELETE', `/api/v1/experiments/${id}`),
  updateExperimentMetadata: (id: number, body: { name?: string; description?: string; domain?: string }) =>
    request<{ experiment: ExperimentSummary }>('PATCH', `/api/v1/experiments/${id}/metadata`, body),
  duplicateExperiment: (id: number, body: { name?: string; description?: string } = {}) =>
    request<{ experiment: ExperimentSummary }>('POST', `/api/v1/experiments/${id}/duplicate`, body),
  reopenExperiment: (id: number) =>
    request<{ reopened: true; experiment: ExperimentSummary; state: Snapshot }>('POST', `/api/v1/experiments/${id}/reopen`, {}),
  listExperimentRuns: (id: number) =>
    request<{ experimentId: number; runs: ExperimentRunRecord[] }>('GET', `/api/v1/experiments/${id}/runs`),
  listExperimentVersions: (id: number) =>
    request<{ experimentId: number; versions: ExperimentVersionRecord[] }>('GET', `/api/v1/experiments/${id}/versions`),
  saveExperimentVersion: (id: number, notes?: string) =>
    request<{ version: ExperimentVersionRecord }>('POST', `/api/v1/experiments/${id}/versions`, notes ? { notes } : {}),
  rerunExperiment: (
    id: number,
    body: {
      seed?: number;
      algorithm?: SchedulerAlgorithm;
      scheduler?: string;
      quantumTicks?: number;
      preemptive?: boolean;
      higherNumberHigherPriority?: boolean;
      agingEnabled?: boolean;
      agingIntervalTicks?: number;
      contextSwitchOverheadTicks?: number;
      ticks?: number;
      applyToLive?: boolean;
      saveToDb?: boolean;
      name?: string;
    } = {},
  ) =>
    request<{
      simulated: true;
      sourceExperimentId: number;
      appliedToLive: boolean;
      scheduler: string;
      seed: number;
      ticks: number;
      digest: string;
      metrics: SimulationMetrics;
      experiment: ExperimentSummary;
      state: Snapshot;
    }>('POST', `/api/v1/experiments/${id}/rerun`, body),

  compareAlgorithms: (body: {
    ticks?: number;
    quantumTicks?: number;
    contextSwitchOverheadTicks?: number;
    preemptivePriority?: boolean;
    higherNumberHigherPriority?: boolean;
    agingEnabled?: boolean;
    agingIntervalTicks?: number;
    seed?: number;
    saveToDb?: boolean;
    namePrefix?: string;
  }) => request<ComparisonResult>('POST', '/api/v1/experiments/compare', body),

  // ---- P6 Memory Virtualization API ----------------------------------------
  memoryState: () => request<MemoryState>('GET', '/api/v1/memory/state'),
  configureMemory: (body: {
    addressBits?: number;
    pageSizeBytes?: number;
    pageTableLevels?: number;
    tlbCapacity?: number;
    tlbHitLatencyNs?: number;
    pageWalkLevelLatencyNs?: number;
    pageFaultPenaltyNs?: number;
    autoAllocateOnFault?: boolean;
    hugePagesEnabled?: boolean;
    reset?: boolean;
  }) => request<WithState<'memory', MemoryState>>('POST', '/api/v1/memory/config', body),

  mapMemoryPage: (body: {
    vmId?: number;
    vpn: number;
    gpfn?: number;
    hpfn?: number;
    guestValid?: boolean;
    eptValid?: boolean;
    read?: boolean;
    write?: boolean;
    execute?: boolean;
    eptRead?: boolean;
    eptWrite?: boolean;
    eptExecute?: boolean;
  }) => request<WithState<'memory', MemoryState>>('POST', '/api/v1/memory/map', body),

  translateAddress: (body: { vmId?: number; gva: number; accessType?: MemoryAccessType }) =>
    request<{ translation: TranslationResult; memory: MemoryState; state: Snapshot }>(
      'POST',
      '/api/v1/memory/translate',
      body,
    ),

  runMemoryTrace: (body: {
    vmId?: number;
    accesses: Array<{ gva: number; accessType?: MemoryAccessType; vmId?: number }>;
  }) =>
    request<{ trace: TranslationResult[]; memory: MemoryState; state: Snapshot }>(
      'POST',
      '/api/v1/memory/trace',
      body,
    ),

  flushTlb: (vmId?: number) =>
    request<{ flushedEntries: number; memory: MemoryState; state: Snapshot }>(
      'POST',
      '/api/v1/memory/tlb/flush',
      vmId === undefined ? {} : { vmId },
    ),

  runMemoryExperiment: (experimentId: string, saveToDb = true) =>
    request<{ report: MemoryExperimentReport; memory: MemoryState; state: Snapshot }>(
      'POST',
      '/api/v1/memory/experiment',
      { experimentId, saveToDb },
    ),

  // ---- Phase 4 Paging & Frame Management API -------------------------------
  pagingState: () => request<PagingState>('GET', '/api/v1/paging/state'),

  configurePaging: (body: {
    algorithm?: PageReplacementAlgorithm;
    frameCount?: number;
    pageSizeKiB?: number;
    avgObjectBytes?: number;
    workingSetWindow?: number;
    hugePagesEnabled?: boolean;
    ksmAutoEnabled?: boolean;
    reset?: boolean;
  }) => request<WithState<'paging', PagingState>>('POST', '/api/v1/paging/config', body),

  accessPagingPage: (body: {
    vmId?: number;
    vpn: number;
    write?: boolean;
    contentHash?: number;
    algorithm?: PageReplacementAlgorithm;
  }) =>
    request<{ step: PagingStepRecord; paging: PagingState; state: Snapshot }>(
      'POST',
      '/api/v1/paging/access',
      body,
    ),

  runPagingTrace: (body: {
    vmId?: number;
    sequence: number[];
    includeWrites?: boolean;
    algorithm?: PageReplacementAlgorithm;
  }) =>
    request<{ trace: PagingStepRecord[]; paging: PagingState; state: Snapshot }>(
      'POST',
      '/api/v1/paging/trace',
      body,
    ),

  comparePagingAlgorithms: (body: { vmId?: number; sequence?: number[] }) =>
    request<{ report: PagingComparisonReport; paging: PagingState; state: Snapshot }>(
      'POST',
      '/api/v1/paging/compare',
      body,
    ),

  adjustPagingBalloon: (body: { vmId?: number; deltaFrames: number }) =>
    request<{ quota: VmPagingQuotaDto; paging: PagingState; state: Snapshot }>(
      'POST',
      '/api/v1/paging/balloon',
      body,
    ),

  configurePagingQuota: (body: { vmId?: number; maxFrames: number }) =>
    request<{ quota: VmPagingQuotaDto; paging: PagingState; state: Snapshot }>(
      'POST',
      '/api/v1/paging/quota',
      body,
    ),

  runKsmScan: () =>
    request<{ ksmResult: KsmScanResult; paging: PagingState; state: Snapshot }>(
      'POST',
      '/api/v1/paging/ksm',
      {},
    ),

  // ---- P7 VM Migration API -------------------------------------------------
  migrationState: () => request<MigrationStatePayload>('GET', '/api/v1/migration/state'),
  recommendMigration: (vmId: number) =>
    request<{ vmId: number; candidates: MigrationCandidateScore[] }>(
      'GET',
      `/api/v1/migration/recommend?vmId=${vmId}`,
    ),
  startMigration: (body: {
    vmId?: number;
    sourceHostId?: number;
    destHostId?: number;
    mode?: MigrationMode;
    vmMemoryMiB?: number;
    bandwidthMiBPerSec?: number;
    dirtyPageRateMiBPerSec?: number;
    pageSizeBytes?: number;
    maxPrecopyIterations?: number;
    stopAndCopyThresholdMiB?: number;
    stopAndCopyOverheadMs?: number;
    timeoutMs?: number;
    failureInjection?: string;
    runToCompletion?: boolean;
    saveToDb?: boolean;
  }) =>
    request<{ session: MigrationSession; migration: MigrationStatePayload; state: Snapshot }>(
      'POST',
      '/api/v1/migration/start',
      body,
    ),

  stepMigration: (steps = 1) =>
    request<{ session: MigrationSession; migration: MigrationStatePayload; state: Snapshot }>(
      'POST',
      '/api/v1/migration/step',
      { steps },
    ),

  controlMigration: (action: 'pause' | 'resume' | 'cancel' | 'reset') =>
    request<{ session: MigrationSession; migration: MigrationStatePayload; state: Snapshot }>(
      'POST',
      '/api/v1/migration/control',
      { action },
    ),

  // ---- Phase 5 Storage & I/O API -------------------------------------------
  storageState: () => request<StorageState>('GET', '/api/v1/storage/state'),
  configureStoragePool: (body: { totalCapacityGiB?: number; reset?: boolean }) =>
    request<WithState<'storage', StorageState>>('POST', '/api/v1/storage/pool', body),
  createStorageDisk: (body: {
    name: string;
    vmId?: number;
    hostId?: number;
    format?: StorageFormat;
    provisioning?: DiskProvisioningMode;
    ioBackend?: IoBackendMode;
    virtualSizeGiB?: number;
    initialAllocatedGiB?: number;
    queueDepth?: number;
    iommuDmaEnabled?: boolean;
  }) =>
    request<{ diskId: number; storage: StorageState; state: Snapshot }>(
      'POST',
      '/api/v1/storage/disks',
      body,
    ),
  updateStorageDiskBackend: (
    diskId: number,
    body: { ioBackend: IoBackendMode; queueDepth?: number; iommuDmaEnabled?: boolean },
  ) =>
    request<WithState<'storage', StorageState>>(
      'POST',
      `/api/v1/storage/disks/${diskId}/backend`,
      body,
    ),
  submitStorageIo: (body: {
    diskId?: number;
    write?: boolean;
    sizeKiB?: number;
    batchOps?: number;
    readRatioPct?: number;
    sequential?: boolean;
  }) =>
    request<{ ioRecord: StorageIoRecord; storage: StorageState; state: Snapshot }>(
      'POST',
      '/api/v1/storage/io',
      body,
    ),
  createStorageSnapshot: (body: { diskId: number; label: string }) =>
    request<{ snapshotId: number; storage: StorageState; state: Snapshot }>(
      'POST',
      '/api/v1/storage/snapshots',
      body,
    ),

  // ---- Phase 5 Network Virtualization API ----------------------------------
  networkState: () => request<NetworkState>('GET', '/api/v1/network/state'),
  resetNetwork: () => request<WithState<'network', NetworkState>>('POST', '/api/v1/network/reset', {}),
  createVirtualSwitch: (body: {
    name: string;
    hostId?: number;
    forwardingMode?: SwitchForwardingMode;
    pathMode?: NetworkPathMode;
    vlanIsolationEnabled?: boolean;
    linkBandwidthMbps?: number;
    baseLatencyUs?: number;
    packetLossPct?: number;
  }) =>
    request<{ switchId: number; network: NetworkState; state: Snapshot }>(
      'POST',
      '/api/v1/network/switches',
      body,
    ),
  configureVirtualSwitch: (
    switchId: number,
    body: {
      forwardingMode: SwitchForwardingMode;
      pathMode?: NetworkPathMode;
      vlanIsolationEnabled?: boolean;
      linkBandwidthMbps?: number;
      baseLatencyUs?: number;
      packetLossPct?: number;
    },
  ) =>
    request<WithState<'network', NetworkState>>(
      'POST',
      `/api/v1/network/switches/${switchId}/config`,
      body,
    ),
  deleteVirtualSwitch: (switchId: number) =>
    request<WithState<'network', NetworkState>>('DELETE', `/api/v1/network/switches/${switchId}`),
  attachVirtualNic: (body: {
    name: string;
    vmId?: number;
    hostId?: number;
    switchId: number;
    vlanId?: number;
    srIovVf?: boolean;
  }) =>
    request<{ nicId: number; network: NetworkState; state: Snapshot }>(
      'POST',
      '/api/v1/network/vnics',
      body,
    ),
  updateVirtualNic: (
    nicId: number,
    body: { switchId: number; vlanId?: number; linkUp?: boolean; srIovVf?: boolean },
  ) => request<WithState<'network', NetworkState>>('POST', `/api/v1/network/vnics/${nicId}`, body),
  sendNetworkPacket: (body: {
    sourceNicId: number;
    destNicId: number;
    packetBytes?: number;
    burstCount?: number;
  }) =>
    request<{ packet: PacketTraceRecord; network: NetworkState; state: Snapshot }>(
      'POST',
      '/api/v1/network/packets',
      body,
    ),

  // ---- P8 Virtualization Security API --------------------------------------
  securityState: () => request<SecurityStatePayload>('GET', '/api/v1/security/state'),
  configureSecurityPolicy: (body: Partial<SecurityPolicy> & { reset?: boolean }) =>
    request<WithState<'security', SecurityStatePayload>>('POST', '/api/v1/security/policy', body),

  configureSecurityQuota: (body: Partial<ResourceQuota> & { vmId?: number }) =>
    request<{ quota: ResourceQuota; security: SecurityStatePayload; state: Snapshot }>(
      'POST',
      '/api/v1/security/quota',
      body,
    ),

  configureSecurityBoundary: (body: {
    vmId: number;
    securityDomainId?: number;
    hpaStartFrame?: number;
    hpaEndFrame?: number;
    isolated?: boolean;
  }) =>
    request<{ boundary: unknown; security: SecurityStatePayload; state: Snapshot }>(
      'POST',
      '/api/v1/security/boundary',
      body,
    ),

  evaluateSecurityAccess: (body: {
    sourceVmId: number;
    targetVmId?: number;
    resourceType: string;
    requestedValue?: number;
    operation?: string;
  }) =>
    request<{
      result: {
        allowed: boolean;
        eventType: string;
        severity: string;
        reason: string;
        auditRecord: SecurityEventDto;
      };
      security: SecurityStatePayload;
      state: Snapshot;
    }>('POST', '/api/v1/security/access', body),

  runSecurityExperiment: (experimentId: string, saveToDb = true) =>
    request<{ report: SecurityExperimentReport; security: SecurityStatePayload; state: Snapshot }>(
      'POST',
      '/api/v1/security/experiment',
      { experimentId, saveToDb },
    ),

  securityAuditLog: () =>
    request<{ auditLog: SecurityEventDto[]; metrics: SecurityMetrics }>('GET', '/api/v1/security/audit'),

  // ---- Authentication, Account & User Workspace ---------------------------
  authMe: () => request<AuthMeResponse>('GET', '/api/v1/auth/me'),
  authSignup: (body: { fullName: string; email: string; password: string; confirmPassword: string }) =>
    request<{ user: AuthUser; csrfToken: string }>('POST', '/api/v1/auth/signup', body),
  authLogin: (body: { email: string; password: string }) =>
    request<{ user: AuthUser; csrfToken: string }>('POST', '/api/v1/auth/login', body),
  authLogout: () => request<{ loggedOut: boolean }>('POST', '/api/v1/auth/logout', {}),
  authForgotPassword: (email: string) =>
    request<{ requested: boolean; message: string; devResetToken?: string }>('POST', '/api/v1/auth/password/forgot', {
      email,
    }),
  authResetPassword: (body: { token: string; newPassword: string; confirmPassword: string }) =>
    request<{ reset: boolean; message: string }>('POST', '/api/v1/auth/password/reset', body),
  authUpdateProfile: (fullName: string) =>
    request<{ user: AuthUser }>('PATCH', '/api/v1/auth/profile', { fullName }),
  authChangePassword: (body: { currentPassword: string; newPassword: string; confirmPassword: string }) =>
    request<{ changed: boolean; message: string }>('POST', '/api/v1/auth/password/change', body),

  getDashboard: () => request<UserDashboardData>('GET', '/api/v1/dashboard'),
  getUserPreferences: () => request<{ preferences: UserPreferences }>('GET', '/api/v1/user/preferences'),
  updateUserPreferences: (body: Partial<UserPreferences>) =>
    request<{ preferences: UserPreferences }>('PUT', '/api/v1/user/preferences', body),
  submitFeedback: (body: {
    category: string;
    domain: string;
    title: string;
    description: string;
    repro?: Record<string, unknown>;
  }) => request<{ feedbackId: number; status: string }>('POST', '/api/v1/feedback', body),

  // ---- Super Admin Console ------------------------------------------------
  adminOverview: () => request<AdminOverviewData>('GET', '/api/v1/admin/overview'),
  adminUsers: (q = '') =>
    request<{ users: AuthUser[] }>('GET', `/api/v1/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  adminSetUserStatus: (userId: number, status: 'ACTIVE' | 'SUSPENDED') =>
    request<{ user: AuthUser }>('PATCH', `/api/v1/admin/users/${userId}/status`, { status }),
  adminExperiments: (filters: { userId?: string; domain?: string; status?: string; date?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.userId) qs.set('userId', filters.userId);
    if (filters.domain) qs.set('domain', filters.domain);
    if (filters.status) qs.set('status', filters.status);
    if (filters.date) qs.set('date', filters.date);
    const s = qs.toString();
    return request<{ experiments: ExperimentSummary[] }>('GET', `/api/v1/admin/experiments${s ? `?${s}` : ''}`);
  },
  adminGetExperiment: (id: number) =>
    request<{ experiment: ExperimentSummary; runs: ExperimentRunRecord[]; versions: ExperimentVersionRecord[] }>(
      'GET',
      `/api/v1/admin/experiments/${id}`,
    ),
  adminDeleteExperiment: (id: number) =>
    request<{ deletedExperimentId: number }>('DELETE', `/api/v1/admin/experiments/${id}`),
  adminAuditLogs: (action = '', limit = 200) =>
    request<{ auditLogs: AdminAuditLogRecord[] }>(
      'GET',
      `/api/v1/admin/audit-logs?limit=${limit}${action ? `&action=${encodeURIComponent(action)}` : ''}`,
    ),
  adminFeedback: () => request<{ feedback: AdminFeedbackRecord[] }>('GET', '/api/v1/admin/feedback'),
  adminSystem: () => request<AdminSystemHealth>('GET', '/api/v1/admin/system'),
};
