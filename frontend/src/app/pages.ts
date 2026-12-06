import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Cpu,
  HardDrive,
  History,
  LayoutDashboard,
  MemoryStick,
  Network,
  Server,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

export type PageId =
  | 'command'
  | 'cpu3d'
  | 'vms'
  | 'scheduler'
  | 'memory'
  | 'paging'
  | 'migration'
  | 'storage'
  | 'network'
  | 'security'
  | 'analytics'
  | 'history';

export type LabCategory =
  | 'Core Virtualization & Topology'
  | 'Scheduling & Performance'
  | 'Memory, Storage, Network & Security';

export interface PageDef {
  id: PageId;
  path: string;
  label: string;
  shortLabel: string;
  code: string;
  category: LabCategory;
  icon: LucideIcon;
  milestone: string | null;
  modules: string[];
  summary: string;
  highlights: string[];
}

export const PAGES: PageDef[] = [
  {
    id: 'command',
    path: '/labs/command-center',
    label: 'Command Center',
    shortLabel: 'Command Center',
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
    shortLabel: 'Host & 3D CPU',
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
    shortLabel: 'VM Manager',
    code: 'LAB-03 // VMM',
    category: 'Core Virtualization & Topology',
    icon: Boxes,
    milestone: null,
    modules: ['Hypervisor', 'VirtualMachine', 'WorkloadManager'],
    summary:
      'Provision virtual machines across physical hosts, capture/restore snapshots, clone/resize VMs under quotas, configure vCPU affinity, and inject deterministic burst workloads.',
    highlights: [
      '6-state VM lifecycle control (Created, Starting, Running, Paused, Suspended, Stopped)',
      'Snapshots, cloning, hot RAM resize & quota boundaries',
      'Single burst and seeded PRNG batch workload generation',
    ],
  },
  {
    id: 'scheduler',
    path: '/labs/scheduler',
    label: 'CPU Scheduler Lab',
    shortLabel: 'CPU Scheduling',
    code: 'LAB-04 // SCH',
    category: 'Scheduling & Performance',
    icon: Activity,
    milestone: null,
    modules: ['Scheduler', 'ContextSwitchManager', 'MetricsCollector'],
    summary:
      'Configure and inspect hypervisor CPU scheduling policies (FCFS, Round Robin, Priority with aging, SJF, SRTF, Weighted Fair) with Gantt timelines and blocked queue I/O simulation.',
    highlights: [
      '6 deterministic scheduling policies with configurable quantum & overhead',
      'Per-core logic-analyzer Gantt execution & context-switch timeline',
      'Live ready, running, and blocked queue inspection',
    ],
  },
  {
    id: 'analytics',
    path: '/labs/analytics',
    label: 'Performance Analytics',
    shortLabel: 'Analytics',
    code: 'LAB-05 // ANL',
    category: 'Scheduling & Performance',
    icon: BarChart3,
    milestone: null,
    modules: ['MetricsCollector'],
    summary:
      'Quantitative evaluation of simulated CPU utilization, 2D Memory TLB, Paging hit ratios, Migration downtime, Storage IOPS, Network delivery, and Jain’s Fairness Index.',
    highlights: [
      'Cross-domain KPIs from live C++17 simulation telemetry',
      'Burst latency breakdown (Waiting vs Response vs Turnaround ms)',
      'Structured CSV & JSON telemetry report export',
    ],
  },
  {
    id: 'history',
    path: '/labs/experiments',
    label: 'Experiments & Benchmarks',
    shortLabel: 'Experiments',
    code: 'LAB-06 // EXP',
    category: 'Scheduling & Performance',
    icon: History,
    milestone: null,
    modules: ['SimulationEngine', 'MetricsCollector'],
    summary:
      'Execute automated 6-algorithm deterministic benchmarks from identical PRNG seeds and persist reproducible experiment snapshots to the embedded SQLite v4 repository.',
    highlights: [
      'One-click 6-scheduler deterministic benchmark comparison',
      'SQLite v4 experiment snapshot persistence & CSV/JSON export',
      'Cryptographic FNV-1a 64-bit state digest verification',
    ],
  },
  {
    id: 'memory',
    path: '/labs/memory',
    label: 'Memory Virtualization',
    shortLabel: 'Memory',
    code: 'LAB-07 // MEM',
    category: 'Memory, Storage, Network & Security',
    icon: MemoryStick,
    milestone: null,
    modules: ['MemoryManager', 'PageTable', 'TLB'],
    summary:
      'Two-dimensional guest-virtual to host-physical address translation laboratory covering multi-level EPT/NPT page tables, 2 MiB huge pages, TLB hit/miss simulation, and shootdowns.',
    highlights: [
      'Guest Virtual → Guest Physical → Host Physical page walks',
      'Simulated TLB cache associative lookup, shootdowns & 2 MiB huge pages',
      'Guided 8-experiment memory virtualization curriculum',
    ],
  },
  {
    id: 'paging',
    path: '/labs/paging',
    label: 'Paging & Frame Management',
    shortLabel: 'Paging & Frames',
    code: 'LAB-08 // PAG',
    category: 'Memory, Storage, Network & Security',
    icon: Server,
    milestone: null,
    modules: ['PagingManager', 'MemoryManager'],
    summary:
      'Simulate demand paging, FIFO/LRU/OPT/Clock replacement, physical frame pool ownership, working-set thrashing, balloon reclamation, KSM deduplication, and Copy-on-Write breaks.',
    highlights: [
      'Live physical host frame pool & Clock hand pointer visualization',
      '4-algorithm benchmark comparison & swap backing store trace',
      'Virtio-balloon reclaim, KSM hash dedup & CoW faults',
    ],
  },
  {
    id: 'migration',
    path: '/labs/migration',
    label: 'VM Migration Lab',
    shortLabel: 'VM Migration',
    code: 'LAB-09 // MIG',
    category: 'Memory, Storage, Network & Security',
    icon: ArrowLeftRight,
    milestone: null,
    modules: ['MigrationManager'],
    summary:
      'Cross-host virtual machine migration laboratory modeling Cold, Warm, Live Pre-Copy, and Post-Copy transfer modes, destination host recommendation, and cross-domain boundary sync.',
    highlights: [
      'Cold, Warm, Live Pre-Copy, and Post-Copy migration mechanics',
      'Simulated interconnect bandwidth & destination suitability scoring',
      'Synchronized CPU, TLB shootdown, Storage, Network & Security transfer',
    ],
  },
  {
    id: 'storage',
    path: '/labs/storage',
    label: 'I/O & Storage Lab',
    shortLabel: 'I/O & Storage',
    code: 'LAB-10 // STO',
    category: 'Memory, Storage, Network & Security',
    icon: HardDrive,
    milestone: null,
    modules: ['StorageManager'],
    summary:
      'Virtual block storage laboratory modeling RAW/QCOW2 images, thin vs. thick provisioning capacity invariants, Emulated IDE vs. Virtio-blk vs. VFIO NVMe I/O paths, and CoW snapshots.',
    highlights: [
      'Emulated IDE vs. Paravirt Virtio-blk vs. NVMe passthrough VM-exit comparison',
      'Strict physical pool capacity invariant enforcement',
      'QCOW2 backing-file Copy-on-Write snapshot trees',
    ],
  },
  {
    id: 'network',
    path: '/labs/network',
    label: 'Network Virtualization',
    shortLabel: 'Networking',
    code: 'LAB-11 // NET',
    category: 'Memory, Storage, Network & Security',
    icon: Network,
    milestone: null,
    modules: ['NetworkManager'],
    summary:
      'Virtual switch and SDN laboratory exploring Linux Bridge, Open vSwitch, and SR-IOV VEB forwarding alongside NAT/Bridged/Host-Only topologies, vNIC integrity, and 802.1Q VLAN isolation.',
    highlights: [
      'Referential integrity between vSwitches and attached vNICs',
      '802.1Q VLAN isolation drop enforcement & hop-by-hop packet tracer',
      'Software bridge vs. hardware SR-IOV VEB latency modeling',
    ],
  },
  {
    id: 'security',
    path: '/labs/security',
    label: 'Security Center',
    shortLabel: 'Security',
    code: 'LAB-12 // SEC',
    category: 'Memory, Storage, Network & Security',
    icon: ShieldCheck,
    milestone: null,
    modules: ['SecurityManager'],
    summary:
      'Hypervisor isolation boundary verification covering privilege-ring traps, DMA/IOMMU protection, CPU/Memory/Storage/Network boundary probes, quotas, and side-channel conceptual models.',
    highlights: [
      'Cross-VM memory, DMA, storage & network access probes',
      'Educational Spectre/Flush+Reload & trap hardening reference',
      'Immutable security violation audit log & quota enforcement',
    ],
  },
];

export function findPageByPath(pathname: string): PageDef | undefined {
  return PAGES.find((p) => p.path === pathname);
}
