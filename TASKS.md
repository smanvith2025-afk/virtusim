# VIRTUSIM — Milestone Tasks & Verification Checklist

## Step 0 — Environment & Toolchain Inspection
- [x] Inspect compiler (`MSVC 19.51` / VS 2026 Build Tools), `CMake 4.4.3`, `Node v24.16.0`, `npm 11.13.0`.
- [x] Verify existing directories in `scratch/` and create isolated `scratch/virtusim` workspace.
- [x] Create `scripts/fetch-deps.ps1` to vendor pinned `Crow v1.2.1`, `Asio 1.30.2`, `nlohmann/json v3.11.3`, `SQLite 3.46.1`, `GoogleTest v1.15.2`.

## Step 1 — Documentation, Build Graph & Skeleton
- [x] Create `DEVELOPMENT_PLAN.md`, `ARCHITECTURE.md`, `TASKS.md`, `docs/API.md`, `database/README.md`.
- [x] Configure root `CMakeLists.txt`, `backend/CMakeLists.txt`, and `tests/CMakeLists.txt` with strict `/W4 /permissive-` flags.
- [x] Implement build-time SQLite migration embedding (`EmbedMigrations.cmake`, `0001_initial_schema.sql`, `persistence::Database`).
- [x] Initialize `frontend/` (React 19, Vite 8, TypeScript 7, Three.js, R3F, Drei, Framer Motion, Recharts, Lucide, Fontsource fonts).
- [x] Implement "Hardware Instrument" design tokens (`tokens.css`, `app.css`, `stateColors.ts`).

## Step 2 — Complete CPU Virtualization Simulation Engine (Completed)
- [x] **M1 — Host, Core, VM, vCPU & Workload Domain Completion**:
  - [x] Configurable physical cores per host (`1..4`, default `4`), RAM capacity validation, per-core `busyTicks`, `idleTicks`, `switchingTicks`, `contextSwitches`, and per-host/per-core utilization.
  - [x] Full VM lifecycle (`Created`, `Running`, `Paused`, `Stopped`, `Migrating`, `Error`) with `startVm`, `pauseVm`, `resumeVm`, `stopVm`, and safe `deleteVm` with host RAM reclamation.
  - [x] Dynamic `addVcpu` and `configureVcpu` (`priority`, `weight`, `affinityCores`).
  - [x] Manual workload creation (`createWorkload`) and deterministic seeded batch workload generator (`generateWorkloads`).
- [x] **M2 — Deterministic Simulation Clock & Lifecycle Control**:
  - [x] `startSimulation`, `pauseSimulation`, `resumeSimulation`, `stopSimulation`, `step(N)`, `reset(seed, timestepUs)`.
- [x] **M3 — Five CPU Scheduling Algorithms**:
  - [x] `FcfsScheduler` (`FCFS`)
  - [x] `RoundRobinScheduler` (`RoundRobin` with configurable `quantumTicks` and FIFO rotation)
  - [x] `PriorityScheduler` (`Priority` with configurable `preemptive` and `higherNumberHigherPriority`)
  - [x] `SjfScheduler` (`SJF` shortest remaining burst first)
  - [x] `WeightedFairScheduler` (`WeightedFair` proportional-share virtual runtime $\text{vruntime} += 100 / \text{weight}$ with starvation floor)
- [x] **M4 — Context Switching & Execution Timeline**:
  - [x] `ContextSwitchRecord` log, configurable `contextSwitchOverheadTicks` (`CoreState::Switching`), `CONTEXT_SWITCH_STARTED` / `CONTEXT_SWITCH_COMPLETED` / `VCPU_PREEMPTED` / `VCPU_MIGRATED` events, and coalesced per-core `CoreTimelineSegment` history.
- [x] **M5 — Performance Metrics, SQLite Persistence & Multi-Algorithm Comparison**:
  - [x] Engine-computed `SimulationMetrics` (per-host/per-core/per-vCPU utilization, average waiting/turnaround/response times in ticks & ms, throughput, context switches, preemptions, migrations, and Jain's Fairness Index $\mathcal{J}$).
  - [x] SQLite schema migration `0002_experiment_results.sql` and `Database` persistence (`saveExperiment`, `listExperiments`, `loadExperiment`, `deleteExperiment`).
  - [x] 5-algorithm deterministic benchmark endpoint (`POST /api/v1/experiments/compare`).
- [x] **M6 — Frontend CPU Simulation Lab & Full Verification**:
  - [x] Command Center, Host & 3D CPU Lab (Three.js / R3F + 2D floorplan), VM & Workload Manager, CPU Scheduler Lab & Gantt Execution Timeline, Performance Analytics (Recharts), and Experiments & 5-Algorithm Comparison page.
  - [x] Pass all 58/58 GoogleTest unit & integration tests (`ctest`) and all 35/35 live HTTP/WebSocket E2E checks (`node tests/e2e/smoke.mjs`).
  - [x] Pass frontend TypeScript and Vite production build (`npm run build`).

---

## Completed Stages (11-Domain Platform)
- [x] **Phase 1 & 2 — Warm Lavender-White Light Theme & Unified 11-Page Shell**:
  - [x] Light-mode default (`#faf9fe` Lavender-White canvas, `#6d28d9` Violet accents, dark 3D optical chambers) with persistent light/dark mode switcher.
  - [x] Authoritative 11-page taxonomy, breadcrumb/banner header (`LabPageHeader`), progressive disclosure tabs (`Interactive Lab`, `Concepts & Guide`, `Advanced & Logs`), mobile drawer navigation, and Vite manual vendor chunking.
- [x] **Phase 3 — CPU & Hypervisor, VM Management & Scheduling (`SRTF` + Aging + Blocking)**:
  - [x] Hypervisor Type-1/Type-2 & CPU virtualization modes (`TrapAndEmulate`, `BinaryTranslation`, `HardwareAssisted`), instruction trap simulator.
  - [x] VM lifecycle states (`Starting`, `Suspended`), VM Snapshots/Restore/Clone/Resize, SecurityManager quota enforcement on provisioning/resizing, `WorkloadState::Blocked` + I/O unblock.
  - [x] Added 6th scheduler (`SrtfScheduler` / `SRTF`) and starvation-preventing priority aging.
- [x] **Phase 4 — Paging & Frame Management + Huge Pages (`PagingManager` & `MemoryManager`)**:
  - [x] Implemented `PagingManager` (`FIFO`, `LRU`, `OPT`, `CLOCK` replacement, physical frame pool & per-VM quotas, working-set thrashing detection, ballooning, KSM deduplication, CoW break + TLB shootdown integration, internal/external fragmentation).
  - [x] Added `2 MiB` huge pages walk-skip optimization, `shootdownTlb`, and Experiment 8 (`huge_pages_vs_4kb`).
- [x] **Phase 5 — Migration Sync, Storage (`StorageManager`) & Network (`NetworkManager`)**:
  - [x] Added `Cold`, `Warm`, `LivePreCopy`, `PostCopy` migration modes, destination host suitability recommender, and cross-domain activation sync (updating Security boundaries, shooting down TLB, re-anchoring Storage & Network hosts).
  - [x] Implemented `StorageManager` (vDisks, thin/thick pool invariants, CoW snapshot tree, Emulated IDE vs Virtio-blk vs NVMe VFIO I/O paths) & `NetworkManager` (vSwitches, vNICs, VLAN 802.1Q isolation, packet hop tracer).
- [x] **Phase 6 & 7 — Security Breach Vectors, Unified Analytics, Schema v4 & Full QA**:
  - [x] Added `STORAGE_ACCESS` / `NETWORK_ACCESS` security probes, unified 11-domain Analytics + CSV/JSON exports, 6-algorithm SQLite comparison & schema v4 (`0004_paging_storage_network.sql`).
  - [x] Verified with 85/85 GoogleTest unit/integration tests, 47/47 live E2E checks (`tests/e2e/smoke.mjs`), Windows MSVC build, and headless Chrome multi-viewport visual QA.
