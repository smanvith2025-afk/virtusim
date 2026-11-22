# VIRTUSIM System Architecture

VIRTUSIM (Virtualization Intelligence and Resource Simulation System) is a high-performance, educational virtualization simulation laboratory and research platform.

> **Simulation Disclaimer**: VIRTUSIM is a 100% deterministic software simulation. It does not use or control host hardware, VT-x/AMD-V virtualization extensions, nested hypervisors, or the Linux KVM subsystem. All physical cores, memory translations, live migrations, and security isolation boundaries are calculated deterministically by the C++17 simulation core.

---

## 1. High-Level Architecture

```
┌────────────────────────────────────────────────────────────────────────┐
│                        VIRTUSIM Frontend                               │
│       React 19 + TypeScript + Vite + Three.js + React Three Fiber      │
│  9 Workspaces: CPU, Scheduling, Memory, Migration, Security, etc.      │
└────────────────────────────────────▲───────────────────────────────────┘
                                     │ REST (JSON) + WebSocket (/ws)
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│                        C++17 Crow API Server                           │
│     Routes: /api/v1/simulation, /api/v1/memory, /api/v1/migration,     │
│             /api/v1/security, /api/v1/hosts, /api/v1/vms, etc.         │
└────────────────────────────────────▲───────────────────────────────────┘
                                     │ C++ Method Calls / DTOs
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│                       Deterministic Simulation Core                    │
│                                                                        │
│   ┌────────────────────┐ ┌───────────────────┐ ┌───────────────────┐   │
│   │  SimulationClock   │ │     EventBus      │ │ MetricsCollector  │   │
│   │ (1 ms step/ticks)  │ │ (22 event types)  │ │ (Jain Index, etc) │   │
│   └────────────────────┘ └───────────────────┘ └───────────────────┘   │
│                                                                        │
│   ┌────────────────────┐ ┌───────────────────┐ ┌───────────────────┐   │
│   │    HostManager     │ │    Hypervisor     │ │  WorkloadManager  │   │
│   │  Physical Cores    │ │   VM Lifecycle    │ │  RNG Batch / Ticks│   │
│   └────────────────────┘ └───────────────────┘ └───────────────────┘   │
│                                                                        │
│   ┌───────────────────────────────────────────────────────────────┐    │
│   │ P6: MemoryManager (GVA → GPA → HPA, TLB LRU, PageTable)        │    │
│   ├───────────────────────────────────────────────────────────────┤    │
│   │ P7: MigrationManager (Live Pre-Copy + Stop-and-Copy Engine)   │    │
│   ├───────────────────────────────────────────────────────────────┤    │
│   │ P8: SecurityManager (SLAT/EPT Isolation, Quotas, Audit Log)   │    │
│   └───────────────────────────────────────────────────────────────┘    │
└────────────────────────────────────▲───────────────────────────────────┘
                                     │ SQLite C API (v3)
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│                         SQLite Database Engine                         │
│   Migrations: 0001_init, 0002_experiments, 0003_memory_migration_sec   │
│   Tables: experiments, memory_experiments, migration_sessions, etc.   │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Core Subsystems

### P6 — Memory Virtualization Subsystem (`backend/simulation/MemoryManager.hpp`)
* **Two-Dimensional Address Translation**:
  1. **GVA Decomposition**: Virtual Page Number (VPN) and Offset derived from `pageSizeBytes` (4 KiB = 12-bit offset).
  2. **TLB Cache**: Fixed-capacity LRU translation cache (2, 4, 8, 16 slots). Lookup completes in 2–3 ns on hit.
  3. **Guest Page Table Walk**: Multi-level walk (1 to 4 levels) simulating hierarchical table traversal (18 ns per level).
  4. **Second-Level Translation (EPT/NPT/SLAT)**: Translates Guest Physical Frame Number (GPFN) to Host Physical Frame Number (HPFN).
  5. **HPA Reconstitution**: Concatenates HPFN with the original in-page offset.
* **Fault Injection & Traps**:
  * Guest not-present page faults.
  * Permission violations (read-only writes, non-executable code execution).
  * Hypervisor EPT violations (unmapped physical backing).
* **7 Deterministic Experiments**:
  1. `basic_translation`
  2. `tlb_hit_vs_miss`
  3. `lru_replacement`
  4. `page_table_traversal`
  5. `page_fault_invalid`
  6. `access_patterns`
  7. `tlb_capacity_comparison`

### P7 — VM Migration Subsystem (`backend/simulation/MigrationManager.hpp`)
* **Live Pre-Copy State Machine**:
  * `IDLE` → `PREPARING` → `COPYING_MEMORY` (Initial baseline RAM transfer) → `ITERATIVE_PRECOPY` (Dirty pages transferred in rounds) → `STOP_AND_COPY` (VM paused when dirty RAM ≤ threshold) → `TRANSFERRING_STATE` (Registers and vCPU state) → `ACTIVATING_DESTINATION` (Destination host rebind and activation) → `COMPLETED`.
* **Dynamic Network & Dirty Rate Modeling**:
  * Configurable transfer bandwidth (e.g. 512 MiB/s) and guest dirty page generation rate (e.g. 96 MiB/s).
  * Strict convergence check: if dirty rate exceeds network bandwidth, convergence failure occurs unless throttled.
* **Resource Transfer Accounting**:
  * Destination host allocates RAM and validates capacity before migration begins.
  * Upon successful completion, source host RAM is reclaimed, destination host marks RAM active, and VM `hostId` is atomically updated.

### P8 — Virtualization Security Center (`backend/simulation/SecurityManager.hpp`)
* **Hardware-Assisted SLAT/EPT Isolation Domains**:
  * Each VM is assigned an exclusive Host Physical Frame range (e.g. VM 1 = `0x0100..0x01FF`, VM 2 = `0x0200..0x02FF`).
  * Cross-VM memory access attempts are trapped by the hypervisor and logged as `CRITICAL SECURITY_VIOLATION` events.
* **Per-VM Resource Quota Enforcement**:
  * Enforces caps on CPU share percentage, total allocated RAM, vCPU count, and active workload counts.
* **Security Audit Trail**:
  * Persistent append-only audit log recording all access attempts, boundary checks, and violations with timestamp, tick, source, and severity.
* **7 Deterministic Security Experiments**:
  1. `normal_isolated`
  2. `cross_vm_memory_attempt`
  3. `cpu_quota_exceeded`
  4. `memory_quota_exceeded`
  5. `invalid_resource_allocation`
  6. `policy_modification`
  7. `security_audit_review`

---

## 3. Frontend Architecture

* **React 19 & Vite 8**: Modern high-performance web client with strict type-safety.
* **Three.js & React Three Fiber (@react-three/fiber)**:
  * 3D Hardware visualizations with custom GLSL shaders, camera choreography, and volumetric lighting.
  * Real-time packet animations showing address translation beams, live memory migration streams, and security isolation force-fields.
* **Unified State Management**: Real-time synchronization via WebSocket (`/ws`) broadcasting complete simulation snapshots and discrete events.
