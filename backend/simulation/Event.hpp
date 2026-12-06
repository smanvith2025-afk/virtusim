#pragma once
#include <optional>
#include <string>

#include "domain/Types.hpp"

namespace virtusim {

/// Every visual change in the frontend must be traceable to one of these events.
enum class EventType {
    SimulationReset,
    SimulationStarted,
    SimulationPaused,
    SimulationResumed,
    SimulationStepCompleted,
    HostCreated,
    VmCreated,
    VmSuspended,
    VmSnapshotCreated,
    VmSnapshotRestored,
    VmCloned,
    VcpuCreated,
    WorkloadCreated,
    WorkloadArrived,         // Pending -> Ready (arrival tick reached).
    WorkloadAssigned,        // Workload bound to a vCPU.
    WorkloadBlocked,         // Workload blocked on simulated I/O.
    WorkloadUnblocked,       // Blocked -> Ready.
    VcpuReady,               // vCPU entered Ready state.
    VcpuDispatched,          // vCPU mapped onto a physical core.
    VcpuPreempted,           // vCPU preempted from a physical core.
    ContextSwitchStarted,    // Context switch started on a core.
    ContextSwitchCompleted,  // Context switch completed on a core.
    CoreExecuted,            // A core executed one tick of a vCPU's workload.
    WorkloadCompleted,
    VcpuReleased,            // vCPU unmapped from its core.
    CoreBecameIdle,          // Physical core became idle.
    VcpuMigrated,            // vCPU dispatched onto a different core than its previous core.
    TickAdvanced,
    HypervisorModeChanged,   // Type-1 / Type-2 or Trap/BT/VT-x updated.
    VmExitTrapped,           // Privileged instruction trap / VM-exit simulated.
    // Memory Virtualization (P6)
    MemoryConfigured,
    PageTableUpdated,
    TlbHit,
    TlbMiss,
    PageTableWalkCompleted,
    AddressTranslated,
    PageFaultOccurred,
    TlbFlushed,
    // Paging & Frame Management (Phase 4)
    PagingConfigured,
    PageReplaced,
    MemoryBalloonAdjusted,
    KsmPagesDeduplicated,
    // VM Migration (P7)
    MigrationPrepared,
    MigrationStarted,
    MigrationPrecopyIteration,
    MigrationStopAndCopy,
    MigrationCompleted,
    MigrationFailed,
    MigrationCancelled,
    // I/O & Storage Virtualization (Phase 5)
    StorageDiskCreated,
    StorageIoProcessed,
    StorageSnapshotCreated,
    // Network Virtualization (Phase 5)
    VirtualSwitchCreated,
    PacketRouted,
    PacketDropped,
    // Virtualization Security & Isolation (P8)
    IsolationBoundaryCreated,
    ResourceAccessGranted,
    ResourceAccessDenied,
    QuotaExceeded,
    InvalidMemoryAccess,
    SecurityPolicyUpdated,
    SecurityViolation,
};

const char* toString(EventType t) noexcept;

struct SimEvent {
    std::uint64_t seq = 0;   // Monotonic within an epoch, assigned by the EventBus (starts at 1).
    std::uint64_t epoch = 0; // Incremented on every engine reset.
    Tick tick = 0;           // Tick during which the event happened.
    SimTimeUs timeUs = 0;    // Simulated timestamp.
    EventType type = EventType::TickAdvanced;
    std::optional<Id> hostId;
    std::optional<Id> coreId;
    std::optional<Id> vmId;
    std::optional<Id> vcpuId;
    std::optional<Id> workloadId;
    std::optional<std::uint64_t> value;  // Event-specific number (e.g. remaining ticks).
    std::string detail;                  // Human-readable, deterministic description.
};

}  // namespace virtusim
