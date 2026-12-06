// Semantic state palette aligned with refined slate-steel, restrained lavender-violet, warm bronze & sage tokens.
import type { CoreState, EventType, VcpuState, VmState, WorkloadState } from '../api/types';

export const STATE_COLOR = {
  idle: '#7b7786',
  executing: '#3d6b89',
  switching: '#6d5e9e',
  overloaded: '#a6764c',
  error: '#b84a4a',
  disabled: '#9b97a4',
  ok: '#3b7a64',
  pending: '#6b6776',
} as const;

export const VM_PALETTE = [
  '#3d6b89',
  '#6d5e9e',
  '#3b7a64',
  '#a6764c',
  '#8c5a74',
  '#56779a',
  '#67806a',
  '#9e5b62',
] as const;

export const vmPaletteColor = (vmId: number | null | undefined): string =>
  vmId == null || vmId <= 0 ? STATE_COLOR.executing : (VM_PALETTE[(vmId - 1) % VM_PALETTE.length] ?? STATE_COLOR.executing);

export const coreColor = (s: CoreState): string =>
  s === 'executing' ? STATE_COLOR.executing
  : s === 'switching' ? STATE_COLOR.switching
  : s === 'overloaded' ? STATE_COLOR.overloaded
  : s === 'disabled' ? STATE_COLOR.disabled
  : STATE_COLOR.idle;

export const vcpuColor = (s: VcpuState): string =>
  s === 'running' ? STATE_COLOR.executing : s === 'ready' ? STATE_COLOR.switching : STATE_COLOR.idle;

export const vmColor = (s: VmState): string =>
  s === 'running' ? STATE_COLOR.ok
  : s === 'suspended' ? STATE_COLOR.pending
  : s === 'migrating' ? STATE_COLOR.switching
  : s === 'error' ? STATE_COLOR.error
  : s === 'paused' ? STATE_COLOR.overloaded
  : STATE_COLOR.idle;

export const workloadColor = (s: WorkloadState): string =>
  s === 'running' ? STATE_COLOR.executing
  : s === 'ready' ? STATE_COLOR.switching
  : s === 'blocked' ? STATE_COLOR.overloaded
  : s === 'completed' ? STATE_COLOR.ok
  : STATE_COLOR.pending;

export const eventColor = (t: EventType): string => {
  switch (t) {
    case 'VCPU_DISPATCHED':
    case 'CORE_EXECUTED':
    case 'SIMULATION_STARTED':
    case 'SIMULATION_RESUMED':
      return STATE_COLOR.executing;
    case 'WORKLOAD_ASSIGNED':
    case 'WORKLOAD_UNBLOCKED':
    case 'VCPU_RELEASED':
    case 'VCPU_PREEMPTED':
    case 'CONTEXT_SWITCH_STARTED':
    case 'CONTEXT_SWITCH_COMPLETED':
    case 'VCPU_MIGRATED':
    case 'PAGING_CONFIGURED':
    case 'PAGE_REPLACED':
    case 'MEMORY_BALLOON_ADJUSTED':
    case 'KSM_PAGES_DEDUPLICATED':
    case 'STORAGE_DISK_CREATED':
    case 'STORAGE_IO_PROCESSED':
    case 'STORAGE_SNAPSHOT_CREATED':
    case 'VIRTUAL_SWITCH_CREATED':
    case 'PACKET_ROUTED':
      return STATE_COLOR.switching;
    case 'WORKLOAD_BLOCKED':
    case 'SIMULATION_RESET':
    case 'SIMULATION_PAUSED':
    case 'VM_EXIT_TRAPPED':
      return STATE_COLOR.overloaded;
    case 'PACKET_DROPPED':
      return STATE_COLOR.error;
    case 'WORKLOAD_COMPLETED':
    case 'SIMULATION_STEP_COMPLETED':
      return STATE_COLOR.ok;
    case 'TICK_ADVANCED':
    case 'CORE_BECAME_IDLE':
      return STATE_COLOR.pending;
    default:
      return '#6d5e9e';
  }
};
