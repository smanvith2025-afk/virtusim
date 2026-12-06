#pragma once
// Module status registry. The frontend renders this list to mark modules as
// implemented or "Planned"; it never hard-codes which features exist.
#include <array>

namespace virtusim {

enum class ModuleStatus { Implemented, Partial, Planned };

struct ModuleInfo {
    const char* name;
    ModuleStatus status;
    const char* milestone;  // Milestone that delivers / completes the module.
    const char* note;
};

inline const char* toString(ModuleStatus s) noexcept {
    switch (s) {
        case ModuleStatus::Implemented: return "implemented";
        case ModuleStatus::Partial: return "partial";
        case ModuleStatus::Planned: return "planned";
    }
    return "unknown";
}

inline constexpr std::array<ModuleInfo, 21> kModules{{
    {"SimulationEngine", ModuleStatus::Implemented, "S2", "start/pause/resume/step/reset + deterministic replay"},
    {"SimulationClock", ModuleStatus::Implemented, "S2", "logical ticks, configurable timestep (1 ms default)"},
    {"EventBus", ModuleStatus::Implemented, "S2", "seq + epoch, retention window, 22 event types"},
    {"HostManager", ModuleStatus::Implemented, "S2", "configurable hosts & physical cores"},
    {"PhysicalCore", ModuleStatus::Implemented, "S2", "idle/executing/switching states + utilization"},
    {"PhysicalCPU", ModuleStatus::Implemented, "S2", "host socket & multi-core dispatch"},
    {"Hypervisor", ModuleStatus::Implemented, "S2", "VM lifecycle, placement & RAM validation"},
    {"VirtualMachine", ModuleStatus::Implemented, "S2", "create/start/pause/resume/stop/delete"},
    {"VirtualCPU", ModuleStatus::Implemented, "S2", "priority, weight, affinity & uniqueness invariant"},
    {"WorkloadManager", ModuleStatus::Implemented, "S2", "manual & seeded RNG batch workload generation"},
    {"Scheduler", ModuleStatus::Implemented, "S2", "FCFS, RoundRobin, Priority, SJF, SRTF, WeightedFair"},
    {"ContextSwitchManager", ModuleStatus::Implemented, "S2", "reason tracking & configurable overhead ticks"},
    {"MetricsCollector", ModuleStatus::Implemented, "S2", "utilization, waiting/turnaround/response, throughput, Jain fairness"},
    {"MemoryManager", ModuleStatus::Implemented, "P6", "GVA -> Guest Page Table -> GPA -> EPT/NPT -> HPA 2D translation + 2 MiB huge pages + TLB shootdown"},
    {"PagingManager", ModuleStatus::Implemented, "P4", "FIFO/LRU/OPT/Clock replacement, physical frame pool, CoW, KSM & ballooning"},
    {"PageTable", ModuleStatus::Implemented, "P6", "multi-level guest & second-level (EPT/NPT) page tables with R/W/X permissions"},
    {"TLB", ModuleStatus::Implemented, "P6", "configurable capacity, LRU replacement, flush & hit/miss statistics"},
    {"MigrationManager", ModuleStatus::Implemented, "P7", "Cold, Warm, Live Pre-Copy & Post-Copy VM migration state machine + recommender"},
    {"StorageManager", ModuleStatus::Implemented, "P5", "Virtual disks (RAW/QCOW2), thin/thick pool quotas, CoW snapshots & Virtio/NVMe I/O"},
    {"NetworkManager", ModuleStatus::Implemented, "P5", "vSwitches (OVS/LinuxBridge/SR-IOV), vNICs, VLAN isolation & packet trace routing"},
    {"SecurityManager", ModuleStatus::Implemented, "P8", "VM isolation boundaries, resource quota enforcement & security audit log"},
}};

}  // namespace virtusim
