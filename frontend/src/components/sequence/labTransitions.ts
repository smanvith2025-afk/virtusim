// Reusable configuration registry and state store for Lab-Specific Cinematic Transitions.

export type LabTransitionId =
  | 'cpu'
  | 'memory'
  | 'scheduler'
  | 'migration'
  | 'security'
  | 'vms'
  | 'analytics'
  | 'experiments';

export interface LabTransitionConfig {
  id: LabTransitionId;
  code: string;
  cardTitle: string;
  shortChipTitle: string;
  introTitle: string;
  introSubtitle: string;
  description: string;
  path: string;
  accentColor: string;
  secondaryColor: string;
  durationMs: number;
  featuredAmber?: boolean;
  implementationNote: string;
  isPlannedModule?: boolean;
}

export const LAB_TRANSITION_CONFIGS: LabTransitionConfig[] = [
  {
    id: 'cpu',
    code: 'LAB-01 // CPU',
    cardTitle: 'CPU Virtualization',
    shortChipTitle: 'CPU LAB',
    introTitle: 'CPU VIRTUALIZATION LAB',
    introSubtitle: 'Explore how virtual processors share physical computing resources.',
    description: 'Explore vCPU-to-pCPU multiplexing, hypervisor dispatch, and multi-core execution.',
    path: '/labs/cpu-virtualization',
    accentColor: '#38bdf8',
    secondaryColor: '#f59e0b',
    durationMs: 2500,
    featuredAmber: true,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · 2 HOSTS · 8 CORES · vCPU MULTIPLEXING',
  },
  {
    id: 'memory',
    code: 'LAB-02 // MEM',
    cardTitle: 'Memory Virtualization',
    shortChipTitle: 'MEMORY LAB',
    introTitle: 'MEMORY VIRTUALIZATION LAB',
    introSubtitle: 'Understand virtual address translation, page tables and memory allocation.',
    description: 'Two-dimensional GVA → GPA → HPA page tables, EPT/NPT walks, and TLB caching.',
    path: '/labs/memory',
    accentColor: '#22d3ee',
    secondaryColor: '#8b5cf6',
    durationMs: 2500,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · GVA → GPA → HPA · SLAT/EPT & LRU TLB',
  },
  {
    id: 'vms',
    code: 'LAB-03 // VMM',
    cardTitle: 'VM Management',
    shortChipTitle: 'VM LAB',
    introTitle: 'VM & WORKLOAD MANAGEMENT LAB',
    introSubtitle: 'Provision virtual machines, configure vCPU topologies and inject burst workloads.',
    description: 'Provision virtual machines, manage lifecycle states, and inject burst workloads.',
    path: '/labs/vm-manager',
    accentColor: '#38bdf8',
    secondaryColor: '#8b5cf6',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · VM LIFECYCLE & BURST WORKLOAD INJECTION',
  },
  {
    id: 'scheduler',
    code: 'LAB-04 // SCH',
    cardTitle: 'CPU Scheduling',
    shortChipTitle: 'SCHEDULER LAB',
    introTitle: 'CPU SCHEDULER LAB',
    introSubtitle: 'Compare scheduling algorithms and understand workload execution.',
    description: 'Compare FCFS, Round Robin, Priority, SJF, and Weighted Fair scheduling policies.',
    path: '/labs/scheduler',
    accentColor: '#38bdf8',
    secondaryColor: '#a855f7',
    durationMs: 2500,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · FCFS · ROUND ROBIN · PRIORITY · SJF · WFQ',
  },
  {
    id: 'migration',
    code: 'LAB-05 // MIG',
    cardTitle: 'VM Migration',
    shortChipTitle: 'MIGRATION LAB',
    introTitle: 'VIRTUAL MACHINE MIGRATION LAB',
    introSubtitle: 'Explore the principles of virtual machine migration.',
    description: 'Model live cross-host pre-copy memory transfer rounds and cutover downtime.',
    path: '/labs/migration',
    accentColor: '#67e8f9',
    secondaryColor: '#a78bfa',
    durationMs: 2500,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · PRE-COPY & STOP-AND-COPY CONVERGENCE',
  },
  {
    id: 'security',
    code: 'LAB-06 // SEC',
    cardTitle: 'Security & Isolation',
    shortChipTitle: 'SECURITY LAB',
    introTitle: 'VIRTUALIZATION SECURITY LAB',
    introSubtitle: 'Explore isolation, resource boundaries and virtual machine protection.',
    description: 'Verify strict tenant isolation boundaries and multi-vCPU non-co-execution rules.',
    path: '/labs/security',
    accentColor: '#34d399',
    secondaryColor: '#38bdf8',
    durationMs: 2500,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · SLAT/EPT ISOLATION SHIELDS & RESOURCE QUOTAS',
  },
  {
    id: 'analytics',
    code: 'LAB-07 // ANL',
    cardTitle: 'Performance Analytics',
    shortChipTitle: 'ANALYTICS LAB',
    introTitle: 'PERFORMANCE ANALYTICS LAB',
    introSubtitle: 'Analyze simulated CPU utilization, burst latency distributions and fairness metrics.',
    description: 'Analyze turnaround latency, throughput, context switches, and Jain’s Fairness Index.',
    path: '/labs/analytics',
    accentColor: '#38bdf8',
    secondaryColor: '#34d399',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 TELEMETRY · TURNAROUND LATENCY · JAIN FAIRNESS INDEX',
  },
  {
    id: 'experiments',
    code: 'LAB-08 // EXP',
    cardTitle: 'Custom Experiments',
    shortChipTitle: 'EXPERIMENTS LAB',
    introTitle: 'DETERMINISTIC BENCHMARKS LAB',
    introSubtitle: 'Execute reproducible 5-algorithm scheduler comparisons from identical PRNG seeds.',
    description: 'Run deterministic 5-algorithm benchmarks and persist SQLite experiment snapshots.',
    path: '/labs/experiments',
    accentColor: '#c084fc',
    secondaryColor: '#38bdf8',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 BENCHMARK ENGINE · SQLITE SNAPSHOT REPOSITORY',
  },
];

export function getLabTransitionById(id: string): LabTransitionConfig {
  return LAB_TRANSITION_CONFIGS.find((c) => c.id === id) ?? LAB_TRANSITION_CONFIGS[0]!;
}

export function getLabTransitionByPath(pathname: string): LabTransitionConfig {
  if (pathname === '/labs/cpu-virtualization' || pathname === '/labs/host-explorer' || pathname === '/labs/command-center') {
    return getLabTransitionById('cpu');
  }
  return (
    LAB_TRANSITION_CONFIGS.find((c) => c.path === pathname) ??
    LAB_TRANSITION_CONFIGS[0]!
  );
}
