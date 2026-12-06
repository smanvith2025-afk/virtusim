#pragma once
#include <optional>
#include <string>
#include <vector>

#include "domain/Workload.hpp"

namespace virtusim {

struct WorkloadLimits {
    std::uint32_t maxWorkloads = 256;
    std::uint64_t maxBurstTicks = 100000;
};

/// Owns simulated guest workloads. Cross-entity validation (VM / target vCPU exists) is done by the engine.
class WorkloadManager {
public:
    explicit WorkloadManager(WorkloadLimits limits = {}) : limits_(limits) {}

    Workload& create(Id vmId, const std::string& name, std::uint64_t burstTicks, Tick arrivalTick, int priority,
                     bool burstFromRng, std::optional<Id> targetVcpuId = std::nullopt,
                     std::uint32_t weight = 100);

    Workload& update(Id workloadId, const std::string& name, std::uint64_t burstTicks, Tick arrivalTick,
                     int priority, std::uint32_t weight, Id vmId, std::optional<Id> targetVcpuId);
    void remove(Id workloadId);

    Workload& get(Id workloadId);
    const Workload& get(Id workloadId) const;

    std::vector<Workload>& all() noexcept { return workloads_; }
    const std::vector<Workload>& all() const noexcept { return workloads_; }
    const WorkloadLimits& limits() const noexcept { return limits_; }

    void clear() noexcept {
        workloads_.clear();
        nextId_ = 1;
    }

private:
    WorkloadLimits limits_;
    std::vector<Workload> workloads_;
    Id nextId_ = 1;
};

}  // namespace virtusim
