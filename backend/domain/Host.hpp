#pragma once
// Simulated physical layer: Host -> PhysicalCore.
#include <optional>
#include <string>
#include <vector>

#include "domain/Types.hpp"

namespace virtusim {

/// Semantic core states. The same vocabulary (and colours) is used by 3D, 2D, charts and timelines.
/// Note: Executing corresponds to RUNNING, Switching corresponds to CONTEXT_SWITCHING.
enum class CoreState { Idle, Executing, Switching, Overloaded, Disabled };

const char* toString(CoreState s) noexcept;

struct PhysicalCore {
    Id id = 0;                 // Globally unique across hosts.
    Id hostId = 0;
    std::uint32_t index = 0;   // Position within the host (0..cores.size()-1).
    CoreState state = CoreState::Idle;
    std::optional<Id> vcpuId;  // vCPU currently mapped onto this core (when Executing).
    std::optional<Id> lastVcpuId;          // Most recent vCPU that executed on this core.
    std::optional<Id> switchingFromVcpuId; // Source vCPU during CONTEXT_SWITCHING.
    std::optional<Id> switchingToVcpuId;   // Target vCPU during CONTEXT_SWITCHING.
    std::uint64_t switchRemainingTicks = 0;
    std::uint64_t busyTicks = 0;
    std::uint64_t idleTicks = 0;
    std::uint64_t switchingTicks = 0;
    std::uint64_t elapsedTicks = 0;  // Ticks observed since host creation.
    std::uint64_t contextSwitches = 0;

    double utilization() const noexcept {
        return elapsedTicks == 0 ? 0.0 : static_cast<double>(busyTicks) / static_cast<double>(elapsedTicks);
    }
};

struct Host {
    Id id = 0;
    std::string name;
    std::uint32_t ramMiB = 0;           // Simulated RAM capacity.
    std::uint32_t allocatedRamMiB = 0;  // Sum of RAM of active VMs placed on this host.
    std::vector<PhysicalCore> cores;

    std::uint32_t freeRamMiB() const noexcept {
        return ramMiB >= allocatedRamMiB ? ramMiB - allocatedRamMiB : 0;
    }

    double utilization() const noexcept {
        std::uint64_t busy = 0;
        std::uint64_t elapsed = 0;
        for (const auto& c : cores) {
            busy += c.busyTicks;
            elapsed += c.elapsedTicks;
        }
        return elapsed == 0 ? 0.0 : static_cast<double>(busy) / static_cast<double>(elapsed);
    }
};

}  // namespace virtusim
