#pragma once
#include <optional>
#include <string>
#include <vector>

#include "domain/HostManager.hpp"
#include "domain/VirtualMachine.hpp"

namespace virtusim {

struct VmLimits {
    std::uint32_t maxVms = 8;
    std::uint32_t minVcpus = 1;
    std::uint32_t maxVcpus = 4;
    std::uint32_t minRamMiB = 256;
};

/// Simulated hypervisor: owns VMs and their vCPUs and validates placement against
/// host capacity, lifecycle transitions, and safe deletion.
class Hypervisor {
public:
    Hypervisor(HostManager& hosts, VmLimits limits = {});

    VirtualMachine& createVm(const std::string& name, Id hostId, std::uint32_t vcpuCount, std::uint32_t ramMiB,
                             int priority = 0, std::uint32_t weight = 100, bool startImmediately = true);

    VirtualCpu& addVcpu(Id vmId, std::optional<int> priority = std::nullopt,
                        std::optional<std::uint32_t> weight = std::nullopt);

    VirtualCpu& configureVcpu(Id vcpuId, std::optional<int> priority, std::optional<std::uint32_t> weight,
                              std::optional<std::vector<Id>> affinityCores = std::nullopt);

    /// Deletes a VM that is in Stopped or Created state and reclaims its host RAM.
    void deleteVm(Id vmId);

    std::size_t activeVmCount() const noexcept;

    VirtualMachine& vm(Id vmId);
    const VirtualMachine& vm(Id vmId) const;
    VirtualCpu& vcpu(Id vcpuId);
    const VirtualCpu& vcpu(Id vcpuId) const;

    std::vector<VirtualMachine>& vms() noexcept { return vms_; }
    const std::vector<VirtualMachine>& vms() const noexcept { return vms_; }
    std::vector<VirtualCpu>& vcpus() noexcept { return vcpus_; }
    const std::vector<VirtualCpu>& vcpus() const noexcept { return vcpus_; }
    const VmLimits& limits() const noexcept { return limits_; }
    void setLimits(VmLimits limits) { limits_ = limits; }

    void clear() noexcept;

private:
    HostManager& hosts_;
    VmLimits limits_;
    std::vector<VirtualMachine> vms_;  // Index = id - 1.
    std::vector<VirtualCpu> vcpus_;    // Index = id - 1.
};

}  // namespace virtusim
