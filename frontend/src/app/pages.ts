import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Cpu,
  History,
  LayoutDashboard,
  MemoryStick,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

export type PageId =
  | 'command'
  | 'cpu3d'
  | 'vms'
  | 'scheduler'
  | 'memory'
  | 'migration'
  | 'security'
  | 'analytics'
  | 'history';

export type LabCategory =
  | 'Core Virtualization & Topology'
  | 'Scheduling & Performance'
  | 'Memory, Migration & Isolation';

export interface PageDef {
  id: PageId;
  path: string;
  label: string;
  code: string;
  category: LabCategory;
  icon: LucideIcon;
  /** Milestone that delivers this page; null = available now. */
  milestone: string | null;
  modules: string[]; // Engine modules (from /health) this page depends on.
  summary: string;
  highlights: string[];
}

export const PAGES: PageDef[] = [
  {
    id: 'command',
    path: '/labs/command-center',
    label: 'Command Center',
    code: 'LAB-01 // CMD',
    category: 'Core Virtualization & Topology',
    icon: LayoutDashboard,
    milestone: null,
    modules: ['SimulationEngine', 'HostManager', 'Hypervisor'],
    summary:
      'Integrated system control console uniting the 3D virtual data-centre, dual-socket silicon floorplan, deterministic clock transport, and live engine event telemetry.',
    highlights: [
      'Real-time 3D + 2D dual-host core occupancy synchronization',
      'Deterministic 1,000 µs logical clock stepping & replay',
      'Live WebSocket event stream and state digest verification',
    ],
  },
  {
    id: 'cpu3d',
    path: '/labs/host-explorer',
    label: 'Host & 3D CPU Lab',
    code: 'LAB-02 // DIE',
    category: 'Core Virtualization & Topology',
    icon: Cpu,
    milestone: null,
    modules: ['PhysicalCore', 'VirtualCPU', 'Scheduler'],
    summary:
      'Interactive 3D physical silicon package inspection. Examine per-core execution states, floating virtual machine nodes, vCPU-to-pCPU conduit routing, and core disabling.',
    highlights: [
      'Interactive 3D silicon die with orbit, pan, and core selection',
      'Live vCPU-to-pCPU dispatch conduits and state color encoding',
      'Per-core fault/maintenance toggling and utilization telemetry',
    ],
  },
  {
    id: 'vms',
    path: '/labs/vm-manager',
    label: 'VM & Workload Manager',
    code: 'LAB-03 // VMM',
    category: 'Core Virtualization & Topology',
    icon: Boxes,
    milestone: null,
    modules: ['Hypervisor', 'VirtualMachine', 'WorkloadManager'],
    summary:
      'Provision virtual machines across physical hosts, manage lifecycle transitions, configure vCPU core affinity bitmasks, and inject deterministic CPU burst workloads.',
    highlights: [
      'Full VM lifecycle control (Created, Running, Paused, Stopped)',
      'Dynamic vCPU provisioning, priority, weight & core affinity masks',
      'Single burst and seeded PRNG batch workload generation',
    ],
  },
  {
    id: 'scheduler',
    path: '/labs/scheduler',
    label: 'CPU Scheduler Lab',
    code: 'LAB-04 // SCH',
    category: 'Scheduling & Performance',
    icon: Activity,
    milestone: null,
    modules: ['Scheduler', 'ContextSwitchManager', 'MetricsCollector'],
    summary:
      'Configure and inspect hypervisor CPU scheduling policies (FCFS, Round Robin, Priority, SJF, Weighted Fair) with logic-analyzer Gantt timelines and context-switch accounting.',
    highlights: [
      '5 deterministic scheduling policies with configurable quantum & overhead',
      'Per-core logic-analyzer Gantt execution & context-switch timeline',
      'Live ready-queue inspection and per-vCPU virtual runtime tracking',
    ],
  },
  {
    id: 'analytics',
    path: '/labs/analytics',
    label: 'Performance Analytics',
    code: 'LAB-05 // ANL',
    category: 'Scheduling & Performance',
    icon: BarChart3,
    milestone: null,
    modules: ['MetricsCollector'],
    summary:
      'Quantitative evaluation of simulated CPU utilization, turnaround/waiting/response latency distributions, context-switch overhead, and Jain’s Fairness Index.',
    highlights: [
      'Per-core utilization and context-switch density histograms',
      'Burst latency breakdown (Waiting vs Response vs Turnaround ms)',
      'Jain’s Fairness Index and per-VM share distribution telemetry',
    ],
  },
  {
    id: 'history',
    path: '/labs/experiments',
    label: 'Experiments & Benchmarks',
    code: 'LAB-06 // EXP',
    category: 'Scheduling & Performance',
    icon: History,
    milestone: null,
    modules: ['SimulationEngine', 'MetricsCollector'],
    summary:
      'Execute automated 5-algorithm deterministic benchmarks from identical PRNG seeds and persist reproducible experiment snapshots to the embedded SQLite repository.',
    highlights: [
      'One-click 5-scheduler deterministic benchmark comparison',
      'SQLite v2 experiment snapshot persistence & JSON export',
      'Cryptographic FNV-1a 64-bit state digest verification',
    ],
  },
  {
    id: 'memory',
    path: '/labs/memory',
    label: 'Memory Virtualization Lab',
    code: 'LAB-07 // MEM',
    category: 'Memory, Migration & Isolation',
    icon: MemoryStick,
    milestone: null,
    modules: ['MemoryManager', 'PageTable', 'TLB'],
    summary:
      'Two-dimensional guest-virtual to host-physical address translation laboratory covering multi-level EPT/NPT page tables, TLB hit/miss simulation, and ballooning.',
    highlights: [
      'Guest Virtual → Guest Physical → Host Physical page walks',
      'Simulated TLB cache associative lookup and miss penalty',
      'Host RAM overcommitment and page replacement telemetry',
    ],
  },
  {
    id: 'migration',
    path: '/labs/migration',
    label: 'VM Migration Lab',
    code: 'LAB-08 // MIG',
    category: 'Memory, Migration & Isolation',
    icon: ArrowLeftRight,
    milestone: null,
    modules: ['MigrationManager'],
    summary:
      'Cross-host virtual machine migration laboratory modeling iterative pre-copy memory transfer rounds, dirty-page tracking, stop-and-copy cutover, and downtime analysis.',
    highlights: [
      'Iterative pre-copy dirty page convergence visualization',
      'Simulated interconnect bandwidth and cutover downtime metrics',
      'Post-migration vCPU-to-pCPU rebinding on destination host',
    ],
  },
  {
    id: 'security',
    path: '/labs/security',
    label: 'Security Center',
    code: 'LAB-09 // SEC',
    category: 'Memory, Migration & Isolation',
    icon: ShieldCheck,
    milestone: null,
    modules: ['SecurityManager'],
    summary:
      'Hypervisor isolation boundary verification, guest privilege-ring trap instrumentation, DMA/IOMMU domain protection modeling, and resource contention auditing.',
    highlights: [
      'Strict multi-vCPU non-co-execution invariant verification',
      'Simulated VM-exit / VM-entry trap frequency analysis',
      'Cross-tenant resource isolation and quota enforcement audit',
    ],
  },
];

export function findPageByPath(pathname: string): PageDef | undefined {
  return PAGES.find((p) => p.path === pathname);
}
