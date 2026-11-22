#pragma once
// CPU Scheduling Policies for VIRTUSIM:
//   1. FCFS          — First-Come First-Served (non-preemptive)
//   2. RoundRobin    — Time-sliced Round Robin (configurable quantum, FIFO rotation)
//   3. Priority      — Priority Scheduling (preemptive or non-preemptive, configurable direction)
//   4. SJF           — Shortest Job First (non-preemptive, shortest CPU burst first)
//   5. WeightedFair  — Deterministic Weighted Fair Queuing (virtual-runtime proportional share;
//                      educational model, not a commercial hypervisor's production scheduler)
#include <cstdint>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "domain/VirtualMachine.hpp"
#include "domain/Workload.hpp"

namespace virtusim {

enum class SchedulerAlgorithm {
    FCFS,
    RoundRobin,
    Priority,
    SJF,
    WeightedFair,
};

const char* toString(SchedulerAlgorithm alg) noexcept;
SchedulerAlgorithm parseSchedulerAlgorithm(std::string_view name);

enum class PreemptReason {
    None,
    QuantumExpired,
    PriorityPreemption,
    FairnessRotation,
};

struct SchedulerConfig {
    SchedulerAlgorithm algorithm = SchedulerAlgorithm::FCFS;
    std::uint64_t quantumTicks = 2;              // Time slice for RoundRobin / WeightedFair check [1..1000].
    bool preemptive = false;                     // Configurable for Priority; forced true for RR/WFQ, false for FCFS/SJF.
    bool higherNumberHigherPriority = false;     // false: 0 is highest priority; true: 99 is highest priority.
    std::uint64_t contextSwitchOverheadTicks = 0; // 0..20 ticks of CONTEXT_SWITCHING per vCPU switch.
};

struct SchedulableCandidate {
    const Workload* workload = nullptr;
    const VirtualCpu* vcpu = nullptr;  // Non-null when scheduling ready vCPUs onto physical cores.

    int effectivePriority() const noexcept {
        if (workload && workload->priority != 0) return workload->priority;
        if (vcpu && vcpu->priority != 0) return vcpu->priority;
        return workload ? workload->priority : 0;
    }

    std::uint32_t effectiveWeight() const noexcept {
        if (vcpu && vcpu->weight != 100) return vcpu->weight;
        if (workload && workload->weight != 100) return workload->weight;
        return vcpu ? vcpu->weight : 100u;
    }
};

class Scheduler {
public:
    explicit Scheduler(SchedulerConfig cfg = {}) : cfg_(cfg) {}
    virtual ~Scheduler() = default;

    virtual SchedulerAlgorithm algorithm() const noexcept = 0;
    virtual std::string_view name() const noexcept = 0;

    /// Orders unbound ready workloads on a VM so index 0 is bound first. Must be deterministic.
    virtual void orderReadyQueue(std::vector<const Workload*>& ready, Tick now) const = 0;

    /// Orders ready vCPU+workload candidates on a host so index 0 is dispatched first. Must be deterministic.
    virtual void orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick now) const = 0;

    /// Evaluates whether `running` should be preempted given `bestWaiting` (which may be nullptr if only quantum check).
    virtual PreemptReason checkPreemption(const SchedulableCandidate& running,
                                          const SchedulableCandidate* bestWaiting,
                                          Tick now) const noexcept {
        (void)running;
        (void)bestWaiting;
        (void)now;
        return PreemptReason::None;
    }

    virtual std::optional<std::uint64_t> quantumTicks() const noexcept { return std::nullopt; }
    const SchedulerConfig& config() const noexcept { return cfg_; }

protected:
    SchedulerConfig cfg_;
};

/// 6.1 First-Come First-Served: earliest arrival first, ties broken by workload id, then vCPU id.
class FcfsScheduler final : public Scheduler {
public:
    explicit FcfsScheduler(SchedulerConfig cfg = {}) : Scheduler(cfg) {
        cfg_.algorithm = SchedulerAlgorithm::FCFS;
        cfg_.preemptive = false;
    }
    SchedulerAlgorithm algorithm() const noexcept override { return SchedulerAlgorithm::FCFS; }
    std::string_view name() const noexcept override { return "FCFS"; }
    void orderReadyQueue(std::vector<const Workload*>& ready, Tick now) const override;
    void orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick now) const override;
};

/// 6.2 Round Robin: configurable time quantum, FIFO ready-queue rotation on quantum expiry.
class RoundRobinScheduler final : public Scheduler {
public:
    explicit RoundRobinScheduler(SchedulerConfig cfg = {});
    SchedulerAlgorithm algorithm() const noexcept override { return SchedulerAlgorithm::RoundRobin; }
    std::string_view name() const noexcept override { return "RoundRobin"; }
    void orderReadyQueue(std::vector<const Workload*>& ready, Tick now) const override;
    void orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick now) const override;
    PreemptReason checkPreemption(const SchedulableCandidate& running,
                                  const SchedulableCandidate* bestWaiting,
                                  Tick now) const noexcept override;
    std::optional<std::uint64_t> quantumTicks() const noexcept override { return cfg_.quantumTicks; }
};

/// 6.3 Priority Scheduling: configurable direction and preemptive/non-preemptive policy.
class PriorityScheduler final : public Scheduler {
public:
    explicit PriorityScheduler(SchedulerConfig cfg = {}) : Scheduler(cfg) {
        cfg_.algorithm = SchedulerAlgorithm::Priority;
    }
    SchedulerAlgorithm algorithm() const noexcept override { return SchedulerAlgorithm::Priority; }
    std::string_view name() const noexcept override { return "Priority"; }
    void orderReadyQueue(std::vector<const Workload*>& ready, Tick now) const override;
    void orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick now) const override;
    PreemptReason checkPreemption(const SchedulableCandidate& running,
                                  const SchedulableCandidate* bestWaiting,
                                  Tick now) const noexcept override;
    bool higherPriorityThan(int a, int b) const noexcept;
};

/// 6.4 Shortest Job First: non-preemptive, selects shortest CPU burst first.
class SjfScheduler final : public Scheduler {
public:
    explicit SjfScheduler(SchedulerConfig cfg = {}) : Scheduler(cfg) {
        cfg_.algorithm = SchedulerAlgorithm::SJF;
        cfg_.preemptive = false;
    }
    SchedulerAlgorithm algorithm() const noexcept override { return SchedulerAlgorithm::SJF; }
    std::string_view name() const noexcept override { return "SJF"; }
    void orderReadyQueue(std::vector<const Workload*>& ready, Tick now) const override;
    void orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick now) const override;
};

/// 6.5 Weighted Fair Scheduling: deterministic virtual-runtime proportional share.
class WeightedFairScheduler final : public Scheduler {
public:
    explicit WeightedFairScheduler(SchedulerConfig cfg = {});
    SchedulerAlgorithm algorithm() const noexcept override { return SchedulerAlgorithm::WeightedFair; }
    std::string_view name() const noexcept override { return "WeightedFair"; }
    void orderReadyQueue(std::vector<const Workload*>& ready, Tick now) const override;
    void orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick now) const override;
    PreemptReason checkPreemption(const SchedulableCandidate& running,
                                  const SchedulableCandidate* bestWaiting,
                                  Tick now) const noexcept override;
    std::optional<std::uint64_t> quantumTicks() const noexcept override { return cfg_.quantumTicks; }
};

std::unique_ptr<Scheduler> makeScheduler(SchedulerConfig cfg);

}  // namespace virtusim
