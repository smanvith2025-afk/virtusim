# VIRTUSIM — System Architecture

> **Pure Simulation Disclaimer:** All hosts, sockets, physical cores, virtual machines, vCPUs, memory translations, context switches, and migrations in VIRTUSIM are mathematical models inside a deterministic C++17 discrete-event engine. No hardware virtualization extensions (Intel VT-x, AMD-V, KVM, Hyper-V) are invoked, and VIRTUSIM does not claim equivalence to commercial hypervisor schedulers (such as ESXi or KVM CFS).

---

## 1. High-Level Layered Architecture

```mermaid
flowchart LR
    subgraph Frontend["React 19 + TypeScript + R3F + Recharts Frontend"]
        UI["Command Center, 3D Die Lab, VM/Workload Mgr, Scheduler Lab, Analytics, Experiments"]
        Store["engineStore (useSyncExternalStore + Auto-Step Loop)"]
        Link["EngineLink (WS + REST Backfill)"]
    end

    subgraph Transport["Backend API Layer (virtusim_api / virtusim_server)"]
        Crow["Crow HTTP + /ws Adapter"]
        Ctrl["ApiController (Mutex-Serialized)"]
        Ser["Serialization (JSON Wire v1)"]
    end

    subgraph Engine["Deterministic Engine (virtusim_engine — Zero I/O Deps)"]
        SE["SimulationEngine"]
        Clk["SimulationClock (1 ms logical tick)"]
        Rng["DeterministicRng (xoshiro256**)"]
        Bus["EventBus (epoch, seq, ring buffer)"]
        Sch["Schedulers: FCFS, RoundRobin, Priority, SJF, SRTF, WeightedFair"]
        Dom["Domain: HostManager, Hypervisor, WorkloadManager, Paging, Memory, Migration, Storage, Network, Security"]
    end

    subgraph Storage["Persistence (virtusim_persistence)"]
        DB["Database (SQLite 3.46 + Migrations 0001..0004)"]
    end

    UI --> Store
    Store <--> Link
    Link <-->|"REST /api/v1/* + WS /ws"| Crow
    Crow --> Ctrl
    Ctrl --> Ser
    Ctrl --> SE
    SE --> Clk
    SE --> Rng
    SE --> Bus
    SE --> Sch
    SE --> Dom
    Bus -->|"SimEvent(epoch, seq)"| Ctrl
    Ctrl -->|"Experiments, Metrics & Snapshots"| DB
```

### Compile-Time Dependency Isolation
Enforced directly in [backend/CMakeLists.txt](file:///C:/Users/smanv/.gemini/antigravity/scratch/virtusim/backend/CMakeLists.txt):
* `virtusim_engine` links **only** standard C++17 (`vs_flags`). It cannot `#include` Crow, Asio, `nlohmann/json`, or SQLite headers.
* `virtusim_persistence` links `vs_sqlite3` and embeds `/database/migrations/*.sql` at build time via [EmbedMigrations.cmake](file:///C:/Users/smanv/.gemini/antigravity/scratch/virtusim/backend/cmake/EmbedMigrations.cmake).
* `virtusim_api` bridges `virtusim_engine` and `nlohmann::json` via [ApiController](file:///C:/Users/smanv/.gemini/antigravity/scratch/virtusim/backend/api/ApiController.hpp), allowing full API + WebSocket protocol integration testing without opening OS sockets.
* `virtusim_server` is a thin Crow HTTP/WebSocket executable wrapping `ApiController`.

---

## 2. Deterministic Tick Pipeline & Context-Switch Model

Every call to `SimulationEngine::step(ticks)` executes `tickOnce()` in a fixed, deterministic 7-phase order for logical tick $t$:

1. **`admitArrivals(t)`**: Transitions workloads with `arrivalTick <= t` from `Pending` to `Ready`, assigning a monotonic `readyOrderSeq` and publishing `WORKLOAD_ARRIVED`.
2. **`bindWorkloadsToVcpus(t)`**: For each `Running` VM, orders ready workloads via the active `Scheduler::orderWorkloadQueue` and binds them to idle vCPUs (honoring optional `targetVcpuId` pins), publishing `WORKLOAD_ASSIGNED` and `VCPU_READY`.
3. **`handlePreemptions(t)`**: Evaluates running cores on each host:
   - **Round Robin**: When `vcpu.quantumUsedTicks >= quantumTicks` and another runnable vCPU (or ready workload on a single-vCPU VM) is waiting, preempts the running vCPU (`VCPU_PREEMPTED`, reason `quantum_expired`) and rotates it to the tail of the FIFO ready order.
   - **Preemptive Priority / SJF / Weighted Fair**: When a ready vCPU outranks the worst currently running vCPU on a compatible core (respecting `affinityCores`), preempts the running vCPU (`VCPU_PREEMPTED`, reason `priority_preemption` or `scheduler_selection`).
4. **`dispatchVcpusToCores(t)`**: Orders ready vCPUs via `Scheduler::orderVcpuQueue` and assigns them to idle cores on their host (respecting `affinityCores` and preferring `lastCoreId` to minimize cross-core migration):
   - If switching from a different previous vCPU (`lastVcpuId != v.id`), records a `ContextSwitchRecord` and emits `VCPU_MIGRATED` if `lastCoreId` changed.
   - If `contextSwitchOverheadTicks > 0` and switching from a previous vCPU, places the core into `CoreState::Switching` for `contextSwitchOverheadTicks` ticks and emits `CONTEXT_SWITCH_STARTED`; otherwise immediately dispatches (`VCPU_DISPATCHED`).
5. **`executeCores(t)`**:
   - Cores in `CoreState::Switching` increment `switchingTicks` and `elapsedTicks`, decrement `switchRemainingTicks`, and when `switchRemainingTicks == 0` complete the transition (`CONTEXT_SWITCH_COMPLETED`, `VCPU_DISPATCHED`).
   - Cores in `CoreState::Executing` increment `busyTicks`, `elapsedTicks`, `vcpu.runTicks`, `vcpu.quantumUsedTicks`, advance `vcpu.virtualRuntime += 100.0 / vcpu.weight`, decrement `workload.remainingTicks`, and emit `CORE_EXECUTED`. When `remainingTicks == 0`, emits `WORKLOAD_COMPLETED`, `VCPU_RELEASED`, and `CORE_BECAME_IDLE`.
   - Cores in `CoreState::Idle` increment `idleTicks` and `elapsedTicks`.
   - Ready vCPUs waiting for a core increment `waitTicks`.
   - Appends or coalesces the tick's state onto the per-core `CoreTimelineSegment` vector.
6. **`checkInvariants()`**: Verifies all structural invariants and throws `InvariantViolation` on any breach.
7. **`clock_.advance()`**: Advances `tick` ($t \to t+1$) and `timeUs += timestepUs`, emitting `TICK_ADVANCED`.

---

## 3. CPU Scheduling Algorithms & Tie-Breaking Rules

All five schedulers implement [Scheduler](file:///C:/Users/smanv/.gemini/antigravity/scratch/virtusim/backend/simulation/Scheduler.hpp) and guarantee deterministic ordering:

| Algorithm | Selection Rule | Preemption Rule | Deterministic Tie-Break |
| :--- | :--- | :--- | :--- |
| **`FCFS`** (`FcfsScheduler`) | Earliest arrival into ready state (`readyOrderSeq`) | Non-preemptive; runs until workload burst completes | `readyOrderSeq ASC → id ASC` |
| **`RoundRobin`** (`RoundRobinScheduler`) | FIFO ready queue with configurable time quantum $Q$ (`quantumTicks`) | Preempts when `quantumUsedTicks >= Q` and another ready vCPU or VM workload is waiting | `readyOrderSeq ASC → id ASC` |
| **`Priority`** (`PriorityScheduler`) | Highest effective priority (configurable `higherNumberHigherPriority`: default `false` means lower number = higher priority, or `true` means higher number = higher priority) | Optional (`preemptive = true/false`): preempts lowest-priority running vCPU when a strictly higher-priority vCPU becomes ready | `priority → readyOrderSeq ASC → id ASC` |
| **`SJF`** (`SjfScheduler`) | Shortest remaining CPU burst (`remainingTicks`) | Optional (`preemptive` SRTF mode or non-preemptive SJF) | `remainingTicks ASC → arrivalTick ASC → id ASC` |
| **`WeightedFair`** (`WeightedFairScheduler`) | Minimum virtual runtime ($\text{vruntime}$), where each execution tick adds $\Delta \text{vruntime} = \frac{100}{\text{weight}}$; newly ready vCPUs are floored to $\min_{\text{active}} \text{vruntime}$ to prevent starvation | Preemptive at quantum boundaries when a waiting vCPU has strictly smaller $\text{vruntime}$ | `virtualRuntime ASC → readyOrderSeq ASC → id ASC` |

---

## 4. Performance Metrics & Mathematical Definitions

Computed authoritatively in `SimulationEngine::computeMetrics()`:
* **Workload Turnaround Time**: $T_{\text{turnaround}} = T_{\text{completion}} - T_{\text{arrival}}$ (ticks, converted to ms via $\times \frac{\text{timestepUs}}{1000}$).
* **Workload Waiting Time**: $T_{\text{waiting}} = T_{\text{turnaround}} - T_{\text{burst}}$ for completed workloads (or elapsed ready ticks for active workloads).
* **Workload Response Time**: $T_{\text{response}} = T_{\text{firstRun}} - T_{\text{arrival}}$.
* **Core Utilization**: $U_{\text{core}} = \frac{\text{busyTicks}}{\text{elapsedTicks}}$, where $\text{elapsedTicks} = \text{busyTicks} + \text{switchingTicks} + \text{idleTicks}$ (context-switch overhead ticks are never double-counted as busy or idle).
* **Jain's Fairness Index**: Across active vCPUs with normalized share $x_i = \frac{\text{runTicks}_i}{\text{weight}_i}$:
  $$\mathcal{J}(x_1, \dots, x_n) = \frac{\left(\sum_{i=1}^n x_i\right)^2}{n \sum_{i=1}^n x_i^2} \in (0, 1]$$

---

## 5. Module Inventory & Status

| Module | Header / Location | Status | Milestone |
| :--- | :--- | :--- | :--- |
| `SimulationEngine` | `backend/simulation/SimulationEngine.hpp` | **Implemented** | Step 2 |
| `SimulationClock` | `backend/simulation/SimulationClock.hpp` | **Implemented** | Step 2 |
| `DeterministicRng` | `backend/simulation/DeterministicRng.hpp` | **Implemented** | Step 2 |
| `EventBus` | `backend/simulation/EventBus.hpp` | **Implemented** | Step 2 |
| `HostManager` / `PhysicalCore` / `PhysicalCPU` | `backend/domain/HostManager.hpp`, `Host.hpp` | **Implemented** | Step 2 |
| `Hypervisor` / `VirtualMachine` / `VirtualCPU` | `backend/domain/Hypervisor.hpp`, `VirtualMachine.hpp` | **Implemented** | Step 2 |
| `WorkloadManager` | `backend/domain/WorkloadManager.hpp` | **Implemented** | Step 2 |
| `Scheduler` (`FCFS`, `RoundRobin`, `Priority`, `SJF`, `SRTF`, `WeightedFair`) | `backend/simulation/Scheduler.hpp` | **Implemented** | Phase 3 |
| `ContextSwitchManager` | `backend/simulation/SimulationEngine.hpp` | **Implemented** | Step 2 |
| `MetricsCollector` | `backend/simulation/SimulationEngine.hpp` | **Implemented** | Step 2 |
| `MemoryManager` / `PageTable` / `TLB` | `backend/simulation/MemoryManager.hpp` | **Implemented** | P6 + Phase 4 |
| `PagingManager` | `backend/simulation/PagingManager.hpp` | **Implemented** | Phase 4 |
| `MigrationManager` | `backend/simulation/MigrationManager.hpp` | **Implemented** | P7 + Phase 5 |
| `StorageManager` | `backend/simulation/StorageManager.hpp` | **Implemented** | Phase 5 |
| `NetworkManager` | `backend/simulation/NetworkManager.hpp` | **Implemented** | Phase 5 |
| `SecurityManager` | `backend/simulation/SecurityManager.hpp` | **Implemented** | P8 + Phase 6 |

---

## 6. Known Simulation Limitations
1. **Pure Software Simulation**: VIRTUSIM models discrete-event logical ticks (`1000 µs` default) and never executes real instructions or hypervisor calls.
2. **Educational Models**: The schedulers, page replacement policies (`FIFO`, `LRU`, `OPT`, `CLOCK`), 2D page walks, live migration phases, Virtio/NVMe paths, and vSwitch pipelines are deterministic educational models and do not replicate full OS/hypervisor hardware NUMA/SMT intricacies.
