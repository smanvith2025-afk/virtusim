#include "domain/WorkloadManager.hpp"

#include <algorithm>

#include "domain/Errors.hpp"
#include "domain/HostManager.hpp"

namespace virtusim {

Workload& WorkloadManager::create(Id vmId, const std::string& name, std::uint64_t burstTicks, Tick arrivalTick,
                                  int priority, bool burstFromRng, std::optional<Id> targetVcpuId,
                                  std::uint32_t weight) {
    validateEntityName("workload", name);
    if (workloads_.size() >= limits_.maxWorkloads)
        throw SimError(ErrorCode::CapacityExceeded, "workload limit reached (" + std::to_string(limits_.maxWorkloads) + ")");
    if (burstTicks == 0 || burstTicks > limits_.maxBurstTicks)
        throw SimError(ErrorCode::InvalidArgument, "burstTicks must be in [1, " + std::to_string(limits_.maxBurstTicks) + "]");
    if (priority < 0 || priority > 99) throw SimError(ErrorCode::InvalidArgument, "priority must be in [0, 99]");
    if (weight < 1 || weight > 10000) throw SimError(ErrorCode::InvalidArgument, "weight must be in [1, 10000]");

    Workload w;
    w.id = nextId_++;
    w.vmId = vmId;
    w.targetVcpuId = targetVcpuId;
    w.name = name;
    w.burstTicks = burstTicks;
    w.remainingTicks = burstTicks;
    w.arrivalTick = arrivalTick;
    w.priority = priority;
    w.weight = weight;
    w.burstFromRng = burstFromRng;
    workloads_.push_back(std::move(w));
    return workloads_.back();
}

Workload& WorkloadManager::update(Id workloadId, const std::string& name, std::uint64_t burstTicks, Tick arrivalTick,
                                  int priority, std::uint32_t weight, Id vmId, std::optional<Id> targetVcpuId) {
    validateEntityName("workload", name);
    if (burstTicks == 0 || burstTicks > limits_.maxBurstTicks)
        throw SimError(ErrorCode::InvalidArgument, "burstTicks must be in [1, " + std::to_string(limits_.maxBurstTicks) + "]");
    if (priority < 0 || priority > 99) throw SimError(ErrorCode::InvalidArgument, "priority must be in [0, 99]");
    if (weight < 1 || weight > 10000) throw SimError(ErrorCode::InvalidArgument, "weight must be in [1, 10000]");

    Workload& w = get(workloadId);
    w.vmId = vmId;
    w.targetVcpuId = targetVcpuId;
    w.name = name;
    w.burstTicks = burstTicks;
    w.remainingTicks = burstTicks;
    w.arrivalTick = arrivalTick;
    w.priority = priority;
    w.weight = weight;
    return w;
}

void WorkloadManager::remove(Id workloadId) {
    auto it = std::find_if(workloads_.begin(), workloads_.end(),
                           [workloadId](const Workload& w) { return w.id == workloadId; });
    if (it == workloads_.end())
        throw SimError(ErrorCode::NotFound, "workload " + std::to_string(workloadId) + " not found");
    workloads_.erase(it);
}

Workload& WorkloadManager::get(Id workloadId) {
    for (Workload& w : workloads_) {
        if (w.id == workloadId) return w;
    }
    throw SimError(ErrorCode::NotFound, "workload " + std::to_string(workloadId) + " not found");
}

const Workload& WorkloadManager::get(Id workloadId) const { return const_cast<WorkloadManager*>(this)->get(workloadId); }

}  // namespace virtusim
