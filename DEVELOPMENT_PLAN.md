# VIRTUSIM — Development Plan

> **Pure Simulation Notice:** VIRTUSIM (Virtualization Intelligence and Resource Simulation System) is a deterministic, discrete-event educational and systems-engineering simulator. It never controls real hardware, never executes guest machine code, and never depends on Intel VT-x, AMD-V, or KVM. All telemetry and performance figures are explicitly labeled **SIMULATED**.

---

## Engineering Principles

1. **Single Source of Truth:** The C++17 `SimulationEngine` owns all state, scheduling decisions, resource accounting, context-switch accounting, and event generation. The React frontend renders engine snapshots and events only—it never synthesizes or mocks simulation state.
2. **Logical Time & Determinism:** Simulation time advances in discrete logical ticks (`1000 µs` / `1 ms` default timestep) independent of rendering frame rate (`requestAnimationFrame`) or wall-clock jitter. Randomness uses a platform-independent `xoshiro256**` PRNG seeded via `SplitMix64`. Identical seeds and command streams produce identical FNV-1a state digests (`stateDigest()`).
3. **Event-Driven Visuals:** Every visual state transition in 2D floorplans, 3D silicon die views, Gantt execution timelines, and analytics charts is driven by a sequenced `SimEvent` (`(epoch, seq)`) and authoritative engine snapshot emitted by the C++ backend.
4. **Incremental Verified Milestones:** Each milestone is compiled with `/W4 /permissive-`, verified with GoogleTest + CTest and live HTTP/WebSocket E2E checks before advancing. Unimplemented laboratories are visibly marked **Planned** using the engine's authoritative module registry (`GET /api/v1/health`).

---

## Phased Milestone Roadmap

| Phase | Milestone | Scope & Deliverables | Status |
| :--- | :--- | :--- | :--- |
| **Step 0** | Toolchain & Workspace Inspection | Verify MSVC 19.51 (VS 2026 Build Tools), CMake 4.4.3, Node 24.16, npm 11.13; pin offline third-party C++ dependencies (`Crow`, `Asio`, `nlohmann/json`, `SQLite`, `GoogleTest`). | **Done** |
| **Step 1** | Architecture & Project Skeleton | `DEVELOPMENT_PLAN.md`, `ARCHITECTURE.md`, `TASKS.md`, `docs/API.md`; layered CMake backend (`domain`, `simulation`, `persistence`, `api`, `app`); versioned SQLite migration system; React + Vite + TypeScript frontend shell with "Hardware Instrument" design tokens. | **Done** |
| **Step 2 (S2)** | First Vertical Slice | Provision host (4 cores), create VM (2 vCPUs), attach CPU workload, advance 1 logical tick (`FCFS`), emit sequenced events, enforce vCPU uniqueness invariant, stream state over REST + WebSocket, render in React Command Center. | **Done** |
| **Step 2 (Complete CPU Virtualization Engine)** | Complete CPU Virtualization Simulation Engine | Full VM lifecycle (`start`, `pause`, `resume`, `stop`, `delete`), dynamic vCPU creation & configuration (`priority`, `weight`, `affinityCores`), manual & seeded-RNG batch workload generator, 5 CPU scheduling algorithms (`FCFS`, `RoundRobin`, `Priority`, `SJF`, `WeightedFair`), configurable context-switch overhead (`CoreState::Switching`), per-core Gantt execution timeline, comprehensive engine-computed performance metrics (waiting, turnaround, response, throughput, utilization, Jain's Fairness Index), SQLite experiment persistence & multi-algorithm benchmark comparison, and complete React + Three.js/R3F + Recharts CPU Virtualization Labs. | **Done** |
| **P6** | Memory Virtualization Lab | `MemoryManager`, multi-level `PageTable` (`GVA -> GPA -> HPA` EPT/NPT-style conceptual nested translation), LRU `TLB`, `2 MiB` huge pages, selective TLB shootdowns, 8 deterministic experiments, and step-by-step translation inspector in **Memory Virtualization Lab**. | **Done** |
| **P7 & P8** | Live Migration & Security Center | `MigrationManager` (`COLD`, `WARM`, `LIVE_PRECOPY`, `POST_COPY`, destination recommender, cross-domain TLB/Security/Storage/Network sync); `SecurityManager` (VM memory/storage/network isolation bounds, CPU/RAM/vCPU/workload quotas, Ring-0 hypercall monitoring, audit log); **VM Migration Lab** & **Security Center**. | **Done** |
| **Phases 1–7 Refinement** | Complete 11-Domain Educational Platform & Warm Light-Mode UI | Warm Lavender-White light theme + Dark mode toggle (`data-theme`), unified 11-domain multi-page shell, CPU hypervisor modes & traps (`Type-1`/`Type-2`, `SRTF`, priority aging, VM snapshots/suspend/clone/resize), `PagingManager` (`FIFO`/`LRU`/`OPT`/`CLOCK`, KSM, ballooning, CoW), `StorageManager` (vDisks, thin/thick pool, CoW snapshots, Virtio/NVMe), `NetworkManager` (vSwitches, vNICs, VLAN isolation, packet tracer), SQLite schema v4, and unified 11-domain Analytics + CSV/JSON exports. | **Done (85/85 GoogleTest + 47/47 E2E Passed)** |
