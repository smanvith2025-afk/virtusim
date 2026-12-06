#pragma once
// Simulated guest workload (a "task" in scheduling terms).
#include <optional>
#include <string>

#include "domain/Types.hpp"

namespace virtusim {

enum class WorkloadType { Cpu };

/// Pending   : arrival tick not reached yet.
/// Ready     : arrived, waiting for a vCPU and/or a physical core.
/// Running   : its vCPU is executing on a physical core.
/// Blocked   : waiting on simulated I/O or synchronization event.
/// Completed : remaining burst reached zero.
enum class WorkloadState { Pending, Ready, Running, Blocked, Completed };

const char* toString(WorkloadType t) noexcept;
const char* toString(WorkloadState s) noexcept;

struct Workload {
    Id id = 0;
    Id vmId = 0;
    std::optional<Id> targetVcpuId;  // Optional explicit target vCPU on vmId.
    std::string name;
    WorkloadType type = WorkloadType::Cpu;
    Tick arrivalTick = 0;
    std::uint64_t burstTicks = 0;
    std::uint64_t remainingTicks = 0;
    int priority = 0;             // Priority value [0, 99].
    std::uint32_t weight = 100;   // Scheduling weight [1, 10000].
    std::uint64_t readyOrderSeq = 0; // FIFO rotation sequence in ready queue.
    bool burstFromRng = false;    // True when burst was drawn from the seeded RNG.
    WorkloadState state = WorkloadState::Pending;
    std::optional<Id> vcpuId;
    std::optional<Tick> firstRunTick;    // For response time.
    std::optional<Tick> completionTick;  // Exclusive end tick (turnaround = completion - arrival).
    std::uint64_t ioWaitTicksRemaining = 0;  // Non-zero while Blocked.
    std::uint64_t blockedWaitTotalTicks = 0;
    int agingBoost = 0;                      // Dynamic aging priority credit.

    std::uint64_t executedTicks() const noexcept {
        return burstTicks >= remainingTicks ? burstTicks - remainingTicks : 0;
    }

    std::optional<std::uint64_t> turnaroundTicks() const noexcept {
        if (!completionTick || *completionTick < arrivalTick) return std::nullopt;
        return *completionTick - arrivalTick;
    }

    std::optional<std::uint64_t> waitingTicks() const noexcept {
        auto tat = turnaroundTicks();
        if (!tat) return std::nullopt;
        const auto exec = executedTicks();
        return *tat >= exec ? *tat - exec : 0;
    }

    std::optional<std::uint64_t> responseTicks() const noexcept {
        if (!firstRunTick || *firstRunTick < arrivalTick) return std::nullopt;
        return *firstRunTick - arrivalTick;
    }
};

}  // namespace virtusim
