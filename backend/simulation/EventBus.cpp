#include "simulation/EventBus.hpp"

#include <algorithm>

namespace virtusim {

const char* toString(EventType t) noexcept {
    switch (t) {
        case EventType::SimulationReset: return "SIMULATION_RESET";
        case EventType::SimulationStarted: return "SIMULATION_STARTED";
        case EventType::SimulationPaused: return "SIMULATION_PAUSED";
        case EventType::SimulationResumed: return "SIMULATION_RESUMED";
        case EventType::SimulationStepCompleted: return "SIMULATION_STEP_COMPLETED";
        case EventType::HostCreated: return "HOST_CREATED";
        case EventType::VmCreated: return "VM_CREATED";
        case EventType::VcpuCreated: return "VCPU_CREATED";
        case EventType::WorkloadCreated: return "WORKLOAD_CREATED";
        case EventType::WorkloadArrived: return "WORKLOAD_ARRIVED";
        case EventType::WorkloadAssigned: return "WORKLOAD_ASSIGNED";
        case EventType::VcpuReady: return "VCPU_READY";
        case EventType::VcpuDispatched: return "VCPU_DISPATCHED";
        case EventType::VcpuPreempted: return "VCPU_PREEMPTED";
        case EventType::ContextSwitchStarted: return "CONTEXT_SWITCH_STARTED";
        case EventType::ContextSwitchCompleted: return "CONTEXT_SWITCH_COMPLETED";
        case EventType::CoreExecuted: return "CORE_EXECUTED";
        case EventType::WorkloadCompleted: return "WORKLOAD_COMPLETED";
        case EventType::VcpuReleased: return "VCPU_RELEASED";
        case EventType::CoreBecameIdle: return "CORE_BECAME_IDLE";
        case EventType::VcpuMigrated: return "VCPU_MIGRATED";
        case EventType::TickAdvanced: return "TICK_ADVANCED";
        case EventType::MemoryConfigured: return "MEMORY_CONFIGURED";
        case EventType::PageTableUpdated: return "PAGE_TABLE_UPDATED";
        case EventType::TlbHit: return "TLB_HIT";
        case EventType::TlbMiss: return "TLB_MISS";
        case EventType::PageTableWalkCompleted: return "PAGE_TABLE_WALK_COMPLETED";
        case EventType::AddressTranslated: return "ADDRESS_TRANSLATED";
        case EventType::PageFaultOccurred: return "PAGE_FAULT_OCCURRED";
        case EventType::TlbFlushed: return "TLB_FLUSHED";
        case EventType::MigrationPrepared: return "MIGRATION_PREPARED";
        case EventType::MigrationStarted: return "MIGRATION_STARTED";
        case EventType::MigrationPrecopyIteration: return "MIGRATION_PRECOPY_ITERATION";
        case EventType::MigrationStopAndCopy: return "MIGRATION_STOP_AND_COPY";
        case EventType::MigrationCompleted: return "MIGRATION_COMPLETED";
        case EventType::MigrationFailed: return "MIGRATION_FAILED";
        case EventType::MigrationCancelled: return "MIGRATION_CANCELLED";
        case EventType::IsolationBoundaryCreated: return "ISOLATION_BOUNDARY_CREATED";
        case EventType::ResourceAccessGranted: return "RESOURCE_ACCESS_GRANTED";
        case EventType::ResourceAccessDenied: return "RESOURCE_ACCESS_DENIED";
        case EventType::QuotaExceeded: return "QUOTA_EXCEEDED";
        case EventType::InvalidMemoryAccess: return "INVALID_MEMORY_ACCESS";
        case EventType::SecurityPolicyUpdated: return "SECURITY_POLICY_UPDATED";
        case EventType::SecurityViolation: return "SECURITY_VIOLATION";
    }
    return "UNKNOWN";
}

EventBus::EventBus(std::size_t retention) : retention_(std::max<std::size_t>(retention, 1)) {}

const SimEvent& EventBus::publish(SimEvent event) {
    event.seq = ++lastSeq_;
    event.epoch = epoch_;
    retained_.push_back(std::move(event));
    while (retained_.size() > retention_) retained_.pop_front();
    const SimEvent& stored = retained_.back();
    // Copy handler list so a handler may (un)subscribe without invalidating iteration.
    const auto handlers = handlers_;
    for (const auto& [id, handler] : handlers) handler(stored);
    return stored;
}

EventBus::SubscriptionId EventBus::subscribe(Handler handler) {
    const SubscriptionId id = nextSubscription_++;
    handlers_.emplace(id, std::move(handler));
    return id;
}

void EventBus::unsubscribe(SubscriptionId id) { handlers_.erase(id); }

std::vector<SimEvent> EventBus::since(std::uint64_t afterSeq, std::size_t limit) const {
    std::vector<SimEvent> out;
    if (retained_.empty() || afterSeq >= lastSeq_) return out;
    const std::uint64_t first = retained_.front().seq;
    std::size_t start = afterSeq < first ? 0 : static_cast<std::size_t>(afterSeq - first + 1);
    for (std::size_t i = start; i < retained_.size() && out.size() < limit; ++i) out.push_back(retained_[i]);
    return out;
}

void EventBus::beginEpoch(std::uint64_t epoch) {
    epoch_ = epoch;
    lastSeq_ = 0;
    retained_.clear();
}

}  // namespace virtusim
