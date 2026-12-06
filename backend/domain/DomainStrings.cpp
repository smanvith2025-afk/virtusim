#include "domain/Host.hpp"
#include "domain/VirtualMachine.hpp"
#include "domain/Workload.hpp"

namespace virtusim {

const char* toString(CoreState s) noexcept {
    switch (s) {
        case CoreState::Idle: return "idle";
        case CoreState::Executing: return "executing";
        case CoreState::Switching: return "switching";
        case CoreState::Overloaded: return "overloaded";
        case CoreState::Disabled: return "disabled";
    }
    return "unknown";
}

const char* toString(VmState s) noexcept {
    switch (s) {
        case VmState::Created: return "created";
        case VmState::Starting: return "starting";
        case VmState::Running: return "running";
        case VmState::Paused: return "paused";
        case VmState::Suspended: return "suspended";
        case VmState::Stopped: return "stopped";
        case VmState::Migrating: return "migrating";
        case VmState::Error: return "error";
    }
    return "unknown";
}

const char* toString(VcpuState s) noexcept {
    switch (s) {
        case VcpuState::Idle: return "idle";
        case VcpuState::Ready: return "ready";
        case VcpuState::Running: return "running";
    }
    return "unknown";
}

const char* toString(WorkloadType t) noexcept {
    switch (t) {
        case WorkloadType::Cpu: return "cpu";
    }
    return "unknown";
}

const char* toString(WorkloadState s) noexcept {
    switch (s) {
        case WorkloadState::Pending: return "pending";
        case WorkloadState::Ready: return "ready";
        case WorkloadState::Running: return "running";
        case WorkloadState::Blocked: return "blocked";
        case WorkloadState::Completed: return "completed";
    }
    return "unknown";
}

}  // namespace virtusim
