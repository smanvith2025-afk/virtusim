#include "simulation/Scheduler.hpp"

#include <algorithm>
#include <cmath>

#include "domain/Errors.hpp"

namespace virtusim {

const char* toString(SchedulerAlgorithm alg) noexcept {
    switch (alg) {
        case SchedulerAlgorithm::FCFS: return "FCFS";
        case SchedulerAlgorithm::RoundRobin: return "RoundRobin";
        case SchedulerAlgorithm::Priority: return "Priority";
        case SchedulerAlgorithm::SJF: return "SJF";
        case SchedulerAlgorithm::SRTF: return "SRTF";
        case SchedulerAlgorithm::WeightedFair: return "WeightedFair";
    }
    return "FCFS";
}

SchedulerAlgorithm parseSchedulerAlgorithm(std::string_view name) {
    if (name == "FCFS" || name == "fcfs") return SchedulerAlgorithm::FCFS;
    if (name == "RoundRobin" || name == "round_robin" || name == "RR" || name == "rr")
        return SchedulerAlgorithm::RoundRobin;
    if (name == "Priority" || name == "priority" || name == "PRIO") return SchedulerAlgorithm::Priority;
    if (name == "SJF" || name == "sjf") return SchedulerAlgorithm::SJF;
    if (name == "SRTF" || name == "srtf") return SchedulerAlgorithm::SRTF;
    if (name == "WeightedFair" || name == "weighted_fair" || name == "WFQ" || name == "wfq")
        return SchedulerAlgorithm::WeightedFair;
    throw SimError(ErrorCode::InvalidArgument, "unknown scheduler algorithm '" + std::string(name) +
                                                   "' (expected FCFS, RoundRobin, Priority, SJF, SRTF, or WeightedFair)");
}

namespace {
bool fcfsLess(const Workload* a, const Workload* b) noexcept {
    if (a->arrivalTick != b->arrivalTick) return a->arrivalTick < b->arrivalTick;
    return a->id < b->id;
}

bool candidateTieBreak(const SchedulableCandidate& a, const SchedulableCandidate& b) noexcept {
    if (a.workload->arrivalTick != b.workload->arrivalTick) return a.workload->arrivalTick < b.workload->arrivalTick;
    if (a.workload->id != b.workload->id) return a.workload->id < b.workload->id;
    const Id va = a.vcpu ? a.vcpu->id : 0;
    const Id vb = b.vcpu ? b.vcpu->id : 0;
    return va < vb;
}

int workloadAgedPriority(const Workload* w, const SchedulerConfig& cfg) noexcept {
    if (!cfg.agingEnabled || w->agingBoost == 0) return w->priority;
    return cfg.higherNumberHigherPriority ? std::min(99, w->priority + w->agingBoost)
                                          : std::max(0, w->priority - w->agingBoost);
}
}  // namespace

// ---------------------------------------------------------------------------
// 6.1 FCFS
// ---------------------------------------------------------------------------

void FcfsScheduler::orderReadyQueue(std::vector<const Workload*>& ready, Tick /*now*/) const {
    std::stable_sort(ready.begin(), ready.end(), fcfsLess);
}

void FcfsScheduler::orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick /*now*/) const {
    std::stable_sort(candidates.begin(), candidates.end(), candidateTieBreak);
}

// ---------------------------------------------------------------------------
// 6.2 Round Robin
// ---------------------------------------------------------------------------

RoundRobinScheduler::RoundRobinScheduler(SchedulerConfig cfg) : Scheduler(cfg) {
    if (cfg_.quantumTicks == 0 || cfg_.quantumTicks > 1000)
        throw SimError(ErrorCode::InvalidArgument, "RoundRobin quantumTicks must be in [1, 1000]");
    cfg_.algorithm = SchedulerAlgorithm::RoundRobin;
    cfg_.preemptive = true;
}

void RoundRobinScheduler::orderReadyQueue(std::vector<const Workload*>& ready, Tick /*now*/) const {
    std::stable_sort(ready.begin(), ready.end(), [](const Workload* a, const Workload* b) {
        if (a->readyOrderSeq != b->readyOrderSeq) return a->readyOrderSeq < b->readyOrderSeq;
        return fcfsLess(a, b);
    });
}

void RoundRobinScheduler::orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick /*now*/) const {
    std::stable_sort(candidates.begin(), candidates.end(),
                     [](const SchedulableCandidate& a, const SchedulableCandidate& b) {
                         const std::uint64_t seqA = a.vcpu ? a.vcpu->readyOrderSeq : 0;
                         const std::uint64_t seqB = b.vcpu ? b.vcpu->readyOrderSeq : 0;
                         if (seqA != seqB) return seqA < seqB;
                         return candidateTieBreak(a, b);
                     });
}

PreemptReason RoundRobinScheduler::checkPreemption(const SchedulableCandidate& running,
                                                   const SchedulableCandidate* bestWaiting,
                                                   Tick /*now*/) const noexcept {
    if (!running.vcpu || !bestWaiting) return PreemptReason::None;
    if (running.vcpu->quantumUsedTicks >= cfg_.quantumTicks) return PreemptReason::QuantumExpired;
    return PreemptReason::None;
}

// ---------------------------------------------------------------------------
// 6.3 Priority Scheduling
// ---------------------------------------------------------------------------

bool PriorityScheduler::higherPriorityThan(int a, int b) const noexcept {
    return cfg_.higherNumberHigherPriority ? (a > b) : (a < b);
}

void PriorityScheduler::orderReadyQueue(std::vector<const Workload*>& ready, Tick /*now*/) const {
    std::stable_sort(ready.begin(), ready.end(), [this](const Workload* a, const Workload* b) {
        const int pa = workloadAgedPriority(a, cfg_);
        const int pb = workloadAgedPriority(b, cfg_);
        if (pa != pb) return higherPriorityThan(pa, pb);
        return fcfsLess(a, b);
    });
}

void PriorityScheduler::orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick /*now*/) const {
    std::stable_sort(candidates.begin(), candidates.end(),
                     [this](const SchedulableCandidate& a, const SchedulableCandidate& b) {
                         const int pa = a.effectivePriority(cfg_);
                         const int pb = b.effectivePriority(cfg_);
                         if (pa != pb) return higherPriorityThan(pa, pb);
                         return candidateTieBreak(a, b);
                     });
}

PreemptReason PriorityScheduler::checkPreemption(const SchedulableCandidate& running,
                                                 const SchedulableCandidate* bestWaiting,
                                                 Tick /*now*/) const noexcept {
    if (!cfg_.preemptive || !bestWaiting) return PreemptReason::None;
    if (higherPriorityThan(bestWaiting->effectivePriority(cfg_), running.effectivePriority(cfg_)))
        return PreemptReason::PriorityPreemption;
    return PreemptReason::None;
}

// ---------------------------------------------------------------------------
// 6.4 Shortest Job First (SJF)
// ---------------------------------------------------------------------------

void SjfScheduler::orderReadyQueue(std::vector<const Workload*>& ready, Tick /*now*/) const {
    std::stable_sort(ready.begin(), ready.end(), [](const Workload* a, const Workload* b) {
        if (a->burstTicks != b->burstTicks) return a->burstTicks < b->burstTicks;
        if (a->remainingTicks != b->remainingTicks) return a->remainingTicks < b->remainingTicks;
        return fcfsLess(a, b);
    });
}

void SjfScheduler::orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick /*now*/) const {
    std::stable_sort(candidates.begin(), candidates.end(),
                     [](const SchedulableCandidate& a, const SchedulableCandidate& b) {
                         if (a.workload->burstTicks != b.workload->burstTicks)
                             return a.workload->burstTicks < b.workload->burstTicks;
                         if (a.workload->remainingTicks != b.workload->remainingTicks)
                             return a.workload->remainingTicks < b.workload->remainingTicks;
                         return candidateTieBreak(a, b);
                     });
}

// ---------------------------------------------------------------------------
// 6.5 Shortest Remaining Time First (SRTF)
// ---------------------------------------------------------------------------

void SrtfScheduler::orderReadyQueue(std::vector<const Workload*>& ready, Tick /*now*/) const {
    std::stable_sort(ready.begin(), ready.end(), [](const Workload* a, const Workload* b) {
        if (a->remainingTicks != b->remainingTicks) return a->remainingTicks < b->remainingTicks;
        return fcfsLess(a, b);
    });
}

void SrtfScheduler::orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick /*now*/) const {
    std::stable_sort(candidates.begin(), candidates.end(),
                     [](const SchedulableCandidate& a, const SchedulableCandidate& b) {
                         if (a.workload->remainingTicks != b.workload->remainingTicks)
                             return a.workload->remainingTicks < b.workload->remainingTicks;
                         return candidateTieBreak(a, b);
                     });
}

PreemptReason SrtfScheduler::checkPreemption(const SchedulableCandidate& running,
                                             const SchedulableCandidate* bestWaiting,
                                             Tick /*now*/) const noexcept {
    if (!running.workload || !bestWaiting || !bestWaiting->workload) return PreemptReason::None;
    if (bestWaiting->workload->remainingTicks < running.workload->remainingTicks)
        return PreemptReason::ShortestRemainingPreemption;
    return PreemptReason::None;
}

// ---------------------------------------------------------------------------
// 6.6 Weighted Fair Scheduling (WFQ)
// ---------------------------------------------------------------------------

WeightedFairScheduler::WeightedFairScheduler(SchedulerConfig cfg) : Scheduler(cfg) {
    if (cfg_.quantumTicks == 0 || cfg_.quantumTicks > 1000)
        throw SimError(ErrorCode::InvalidArgument, "WeightedFair quantumTicks must be in [1, 1000]");
    cfg_.algorithm = SchedulerAlgorithm::WeightedFair;
    cfg_.preemptive = true;
}

void WeightedFairScheduler::orderReadyQueue(std::vector<const Workload*>& ready, Tick /*now*/) const {
    std::stable_sort(ready.begin(), ready.end(), [](const Workload* a, const Workload* b) {
        if (a->weight != b->weight) return a->weight > b->weight;
        return fcfsLess(a, b);
    });
}

void WeightedFairScheduler::orderCandidates(std::vector<SchedulableCandidate>& candidates, Tick /*now*/) const {
    std::stable_sort(candidates.begin(), candidates.end(),
                     [](const SchedulableCandidate& a, const SchedulableCandidate& b) {
                         const double vrA = a.vcpu ? a.vcpu->virtualRuntime : 0.0;
                         const double vrB = b.vcpu ? b.vcpu->virtualRuntime : 0.0;
                         if (std::abs(vrA - vrB) > 1e-9) return vrA < vrB;
                         const auto wA = a.effectiveWeight();
                         const auto wB = b.effectiveWeight();
                         if (wA != wB) return wA > wB;
                         return candidateTieBreak(a, b);
                     });
}

PreemptReason WeightedFairScheduler::checkPreemption(const SchedulableCandidate& running,
                                                     const SchedulableCandidate* bestWaiting,
                                                     Tick /*now*/) const noexcept {
    if (!running.vcpu || !bestWaiting || !bestWaiting->vcpu) return PreemptReason::None;
    if (running.vcpu->quantumUsedTicks < cfg_.quantumTicks) return PreemptReason::None;
    if (bestWaiting->vcpu->virtualRuntime + 1e-9 < running.vcpu->virtualRuntime)
        return PreemptReason::FairnessRotation;
    return PreemptReason::None;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

std::unique_ptr<Scheduler> makeScheduler(SchedulerConfig cfg) {
    if (cfg.contextSwitchOverheadTicks > 20)
        throw SimError(ErrorCode::InvalidArgument, "contextSwitchOverheadTicks must be in [0, 20]");
    if (cfg.agingIntervalTicks == 0 || cfg.agingIntervalTicks > 500)
        throw SimError(ErrorCode::InvalidArgument, "agingIntervalTicks must be in [1, 500]");
    switch (cfg.algorithm) {
        case SchedulerAlgorithm::FCFS: return std::make_unique<FcfsScheduler>(cfg);
        case SchedulerAlgorithm::RoundRobin: return std::make_unique<RoundRobinScheduler>(cfg);
        case SchedulerAlgorithm::Priority: return std::make_unique<PriorityScheduler>(cfg);
        case SchedulerAlgorithm::SJF: return std::make_unique<SjfScheduler>(cfg);
        case SchedulerAlgorithm::SRTF: return std::make_unique<SrtfScheduler>(cfg);
        case SchedulerAlgorithm::WeightedFair: return std::make_unique<WeightedFairScheduler>(cfg);
    }
    return std::make_unique<FcfsScheduler>(cfg);
}

}  // namespace virtusim
