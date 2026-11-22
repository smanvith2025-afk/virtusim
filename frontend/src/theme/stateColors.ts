// Semantic state palette. Identical values are used by the 2D floorplan, tables,
// event feed, 3D CPU laboratory, charts and execution timelines.
import type { CoreState, EventType, VcpuState, VmState, WorkloadState } from '../api/types';

export const STATE_COLOR = {
  idle: '#64748b',
  executing: '#22d3ee',
  switching: '#8b5cf6',
  overloaded: '#f59e0b',
  error: '#ef4444',
  disabled: '#374151',
  ok: '#34d399',
  pending: '#56627a',
} as const;

export const VM_PALETTE = [
  '#22d3ee',
  '#8b5cf6',
  '#34d399',
  '#f59e0b',
  '#ec4899',
  '#60a5fa',
  '#a3e635',
  '#fb7185',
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
  : s === 'migrating' ? STATE_COLOR.switching
  : s === 'error' ? STATE_COLOR.error
  : s === 'paused' ? STATE_COLOR.overloaded
  : STATE_COLOR.idle;

export const workloadColor = (s: WorkloadState): string =>
  s === 'running' ? STATE_COLOR.executing
  : s === 'ready' ? STATE_COLOR.switching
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
    case 'VCPU_RELEASED':
    case 'VCPU_PREEMPTED':
    case 'CONTEXT_SWITCH_STARTED':
    case 'CONTEXT_SWITCH_COMPLETED':
    case 'VCPU_MIGRATED':
      return STATE_COLOR.switching;
    case 'WORKLOAD_COMPLETED':
    case 'SIMULATION_STEP_COMPLETED':
      return STATE_COLOR.ok;
    case 'SIMULATION_RESET':
    case 'SIMULATION_PAUSED':
      return STATE_COLOR.overloaded;
    case 'TICK_ADVANCED':
    case 'CORE_BECAME_IDLE':
      return STATE_COLOR.pending;
    default:
      return '#a5b4fc';
  }
};
