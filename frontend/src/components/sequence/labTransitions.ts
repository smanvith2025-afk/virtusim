// Reusable configuration registry for Lab-Specific Cinematic Transitions across all 11 domains.

export type LabTransitionId =
  | 'overview'
  | 'cpu'
  | 'memory'
  | 'paging'
  | 'vms'
  | 'scheduler'
  | 'migration'
  | 'storage'
  | 'network'
  | 'security'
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
    introSubtitle: 'Explore sockets, privilege rings, Trap-and-Emulate, Binary Translation, VT-x, and vCPU multiplexing.',
    description: 'Explore vCPU-to-pCPU multiplexing, hypervisor execution modes, and multi-core silicon die.',
    path: '/labs/cpu-virtualization',
    accentColor: '#7b9cb8',
    secondaryColor: '#cfa57b',
    durationMs: 2500,
    featuredAmber: true,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · TYPE-1/2 · TRAP / BT / VT-x · vCPU MULTIPLEXING',
  },
  {
    id: 'memory',
    code: 'LAB-02 // MEM',
    cardTitle: 'Memory Virtualization',
    shortChipTitle: 'MEMORY LAB',
    introTitle: 'MEMORY VIRTUALIZATION LAB',
    introSubtitle: 'Understand two-dimensional GVA → GPA → HPA translation, 2 MiB huge pages, and TLB shootdowns.',
    description: 'Two-dimensional GVA → GPA → HPA page tables, EPT/NPT walks, huge pages & TLB caching.',
    path: '/labs/memory',
    accentColor: '#7aa3bf',
    secondaryColor: '#9b8ec4',
    durationMs: 2500,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · GVA → GPA → HPA · SLAT/EPT & LRU TLB',
  },
  {
    id: 'paging',
    code: 'LAB-03 // PAG',
    cardTitle: 'Paging & Frame Management',
    shortChipTitle: 'PAGING LAB',
    introTitle: 'PAGING & FRAME MANAGEMENT LAB',
    introSubtitle: 'Simulate demand paging, FIFO/LRU/OPT/Clock replacement, working sets, ballooning & KSM.',
    description: 'Physical frame pool ownership, replacement policies, thrashing detection, KSM & CoW.',
    path: '/labs/paging',
    accentColor: '#9b8ec4',
    secondaryColor: '#7aa3bf',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · FIFO / LRU / OPT / CLOCK · BALLOONING & KSM',
  },
  {
    id: 'vms',
    code: 'LAB-04 // VMM',
    cardTitle: 'VM Management',
    shortChipTitle: 'VM LAB',
    introTitle: 'VM & WORKLOAD MANAGEMENT LAB',
    introSubtitle: 'Provision, snapshot, clone, suspend, and manage VMs alongside deterministic burst workloads.',
    description: '6-state VM lifecycle control, snapshots, cloning, quotas & burst workload injection.',
    path: '/labs/vm-manager',
    accentColor: '#7b9cb8',
    secondaryColor: '#a396cf',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · 6-STATE LIFECYCLE · SNAPSHOTS & QUOTAS',
  },
  {
    id: 'scheduler',
    code: 'LAB-05 // SCH',
    cardTitle: 'CPU Scheduling',
    shortChipTitle: 'SCHEDULER LAB',
    introTitle: 'CPU SCHEDULER LAB',
    introSubtitle: 'Compare FCFS, Round Robin, Priority with aging, SJF, SRTF, and Weighted Fair scheduling.',
    description: '6 scheduling policies across ready/running/blocked queues with Gantt execution timelines.',
    path: '/labs/scheduler',
    accentColor: '#7b9cb8',
    secondaryColor: '#a396cf',
    durationMs: 2500,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · FCFS · RR · PRIO · SJF · SRTF · WFQ',
  },
  {
    id: 'migration',
    code: 'LAB-06 // MIG',
    cardTitle: 'VM Migration',
    shortChipTitle: 'MIGRATION LAB',
    introTitle: 'VIRTUAL MACHINE MIGRATION LAB',
    introSubtitle: 'Explore Cold, Warm, Live Pre-Copy, and Post-Copy VM migration with destination scoring.',
    description: 'Model live cross-host pre-copy & post-copy transfer, placement scoring & security sync.',
    path: '/labs/migration',
    accentColor: '#8cb3cc',
    secondaryColor: '#a396cf',
    durationMs: 2500,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · COLD / WARM / PRE-COPY / POST-COPY TRANSFER',
  },
  {
    id: 'storage',
    code: 'LAB-07 // STO',
    cardTitle: 'I/O & Storage',
    shortChipTitle: 'STORAGE LAB',
    introTitle: 'I/O & STORAGE VIRTUALIZATION LAB',
    introSubtitle: 'Simulate Virtio queues, DMA/IOMMU protection, thin/thick provisioning & CoW snapshots.',
    description: 'Virtual block disks, Virtio rings, NVMe passthrough, capacity invariants & snapshots.',
    path: '/labs/storage',
    accentColor: '#9b8ec4',
    secondaryColor: '#73ad98',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · IDE / VIRTIO / NVME · DMA & COW SNAPSHOTS',
  },
  {
    id: 'network',
    code: 'LAB-08 // NET',
    cardTitle: 'Network Virtualization',
    shortChipTitle: 'NETWORK LAB',
    introTitle: 'VIRTUAL NETWORK & SDN LAB',
    introSubtitle: 'Configure virtual switches, vNICs, 802.1Q VLANs, and trace packets across isolated links.',
    description: 'vSwitches, NAT/Bridged/Host-Only topologies, VLAN isolation & packet flow tracing.',
    path: '/labs/network',
    accentColor: '#7aa3bf',
    secondaryColor: '#9b8ec4',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · vSWITCH · 802.1Q VLAN · PACKET FLOW TRACER',
  },
  {
    id: 'security',
    code: 'LAB-09 // SEC',
    cardTitle: 'Security & Isolation',
    shortChipTitle: 'SECURITY LAB',
    introTitle: 'VIRTUALIZATION SECURITY LAB',
    introSubtitle: 'Verify SLAT/IOMMU isolation boundaries, resource quotas, and educational side-channel models.',
    description: 'Verify cross-VM isolation across memory, DMA, storage & network under strict quotas.',
    path: '/labs/security',
    accentColor: '#73ad98',
    secondaryColor: '#7aa3bf',
    durationMs: 2500,
    implementationNote: 'LIVE C++17 SIMULATION ENGINE · ISOLATION SHIELDS · QUOTAS & AUDIT LOGS',
  },
  {
    id: 'analytics',
    code: 'LAB-10 // ANL',
    cardTitle: 'Performance Analytics',
    shortChipTitle: 'ANALYTICS LAB',
    introTitle: 'PERFORMANCE ANALYTICS LAB',
    introSubtitle: 'Analyze simulated CPU utilization, burst latency distributions, and cross-domain telemetry.',
    description: 'Unified cross-domain KPIs, turnaround latency, fairness index & CSV/JSON export.',
    path: '/labs/analytics',
    accentColor: '#7b9cb8',
    secondaryColor: '#73ad98',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 TELEMETRY · CROSS-DOMAIN METRICS · JAIN FAIRNESS INDEX',
  },
  {
    id: 'experiments',
    code: 'LAB-11 // EXP',
    cardTitle: 'Custom Experiments',
    shortChipTitle: 'EXPERIMENTS LAB',
    introTitle: 'DETERMINISTIC BENCHMARKS LAB',
    introSubtitle: 'Execute reproducible 6-algorithm scheduler comparisons from identical PRNG seeds.',
    description: 'Run deterministic 6-algorithm benchmarks and persist SQLite v4 experiment snapshots.',
    path: '/labs/experiments',
    accentColor: '#a396cf',
    secondaryColor: '#cfa57b',
    durationMs: 2400,
    implementationNote: 'LIVE C++17 BENCHMARK ENGINE · SQLITE v4 EXPERIMENT REPOSITORY',
  },
];

export function getLabTransitionById(id: string): LabTransitionConfig {
  return LAB_TRANSITION_CONFIGS.find((c) => c.id === id) ?? LAB_TRANSITION_CONFIGS[0]!;
}

export function getLabTransitionByPath(pathname: string): LabTransitionConfig {
  if (
    pathname === '/' ||
    pathname === '/overview' ||
    pathname === '/labs' ||
    pathname === '/labs/cpu-virtualization' ||
    pathname === '/labs/host-explorer' ||
    pathname === '/labs/command-center'
  ) {
    return getLabTransitionById('cpu');
  }
  return LAB_TRANSITION_CONFIGS.find((c) => c.path === pathname) ?? LAB_TRANSITION_CONFIGS[0]!;
}
