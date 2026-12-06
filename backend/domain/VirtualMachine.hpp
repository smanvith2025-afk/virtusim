#pragma once
// Simulated virtual layer: VirtualMachine -> VirtualCpu -> Snapshots.
#include <optional>
#include <string>
#include <vector>

#include "domain/Types.hpp"

namespace virtusim {

/// VM lifecycle states (6 primary lifecycle states + Migrating / Error).
enum class VmState { Created, Starting, Running, Paused, Suspended, Stopped, Migrating, Error };

/// Idle    : no workload bound.
/// Ready   : workload bound, waiting for a physical core.
/// Running : mapped onto exactly one physical core.
enum class VcpuState { Idle, Ready, Running };

const char* toString(VmState s) noexcept;
const char* toString(VcpuState s) noexcept;

struct VirtualCpu {
    Id id = 0;  // Globally unique.
    Id vmId = 0;
    Id hostId = 0;
    std::uint32_t index = 0;  // vCPU number inside its VM.
    VcpuState state = VcpuState::Idle;
    std::optional<Id> workloadId;
    std::optional<Id> coreId;
    std::optional<Id> lastCoreId;  // Last core this vCPU executed on (for VCPU_MIGRATED detection).
    std::uint64_t runTicks = 0;
    std::uint64_t waitTicks = 0;
    std::uint64_t quantumUsedTicks = 0;
    double virtualRuntime = 0.0;       // Weighted virtual runtime (WFQ).
    std::uint64_t readyOrderSeq = 0;   // FIFO ordering sequence in ready queue.
    int priority = 0;                  // vCPU base priority [0, 99].
    std::uint32_t weight = 100;        // Scheduling weight [1, 10000] (100 = reference).
    std::uint64_t contextSwitches = 0;
    std::uint64_t preemptions = 0;
    std::uint32_t migrations = 0;
    std::vector<Id> affinityCores;     // Empty = allowed on all cores of its host.
};

struct VirtualMachine {
    Id id = 0;
    std::string name;
    Id hostId = 0;
    std::uint32_t ramMiB = 0;
    VmState state = VmState::Created;
    int priority = 0;
    std::uint32_t weight = 100;
    bool deleted = false;
    std::vector<Id> vcpuIds;  // Ordered by vCPU index.
};

struct VmSnapshotRecord {
    Id id = 0;
    Id vmId = 0;
    std::string label;
    Tick tick = 0;
    SimTimeUs timeUs = 0;
    Id hostId = 0;
    std::uint32_t vcpuCount = 0;
    std::uint32_t ramMiB = 0;
    VmState capturedState = VmState::Created;
    int priority = 0;
    std::uint32_t weight = 100;
};

}  // namespace virtusim
