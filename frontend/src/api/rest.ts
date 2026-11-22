import type {
  ApiErrorBody,
  ComparisonResult,
  ContextSwitchRecord,
  CoreTimelineSegment,
  EventsPage,
  ExperimentSummary,
  Health,
  MemoryAccessType,
  MemoryExperimentReport,
  MemoryState,
  MigrationSession,
  MigrationStatePayload,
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
  TranslationResult,
} from './types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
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

  vmLifecycle: (vmId: number, action: 'start' | 'pause' | 'resume' | 'stop') =>
    request<WithState<'vm', unknown>>('POST', `/api/v1/vms/${vmId}/lifecycle`, { action }),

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
  saveExperiment: (name?: string) =>
    request<{ experiment: ExperimentSummary }>('POST', '/api/v1/experiments', name ? { name } : {}),
  getExperiment: (id: number) => request<{ experiment: ExperimentSummary }>('GET', `/api/v1/experiments/${id}`),
  deleteExperiment: (id: number) => request<{ deletedExperimentId: number }>('DELETE', `/api/v1/experiments/${id}`),
  compareAlgorithms: (body: {
    ticks?: number;
    quantumTicks?: number;
    contextSwitchOverheadTicks?: number;
    preemptivePriority?: boolean;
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
  }) => request<WithState<'memory', MemoryState>>('POST', '/api/v1/memory/map', body),

  translateAddress: (body: { vmId?: number; gva: number; accessType?: MemoryAccessType }) =>
    request<{ translation: TranslationResult; memory: MemoryState; state: Snapshot }>(
      'POST',
      '/api/v1/memory/translate',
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

  // ---- P7 VM Migration API -------------------------------------------------
  migrationState: () => request<MigrationStatePayload>('GET', '/api/v1/migration/state'),
  startMigration: (body: {
    vmId?: number;
    sourceHostId?: number;
    destHostId?: number;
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
};
