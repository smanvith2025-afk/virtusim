#include "domain/Hypervisor.hpp"

#include <algorithm>

#include "domain/Errors.hpp"

namespace virtusim {

Hypervisor::Hypervisor(HostManager& hosts, VmLimits limits) : hosts_(hosts), limits_(limits) {}

std::size_t Hypervisor::activeVmCount() const noexcept {
    std::size_t count = 0;
    for (const auto& v : vms_)
        if (!v.deleted) ++count;
    return count;
}

VirtualMachine& Hypervisor::createVm(const std::string& name, Id hostId, std::uint32_t vcpuCount, std::uint32_t ramMiB,
                                     int priority, std::uint32_t weight, bool startImmediately) {
    validateEntityName("vm", name);
    if (activeVmCount() >= limits_.maxVms)
        throw SimError(ErrorCode::CapacityExceeded, "VM limit reached (" + std::to_string(limits_.maxVms) + ")");
    if (vcpuCount < limits_.minVcpus || vcpuCount > limits_.maxVcpus)
        throw SimError(ErrorCode::InvalidArgument, "vcpus must be in [" + std::to_string(limits_.minVcpus) + ", " +
                                                       std::to_string(limits_.maxVcpus) + "]");
    if (ramMiB < limits_.minRamMiB)
        throw SimError(ErrorCode::InvalidArgument, "vm ramMiB must be >= " + std::to_string(limits_.minRamMiB));
    if (priority < 0 || priority > 99)
        throw SimError(ErrorCode::InvalidArgument, "vm priority must be in [0, 99]");
    if (weight < 1 || weight > 10000)
        throw SimError(ErrorCode::InvalidArgument, "vm weight must be in [1, 10000]");
    if (std::any_of(vms_.begin(), vms_.end(), [&](const VirtualMachine& v) { return !v.deleted && v.name == name; }))
        throw SimError(ErrorCode::InvalidArgument, "vm name '" + name + "' already exists");

    Host& host = hosts_.get(hostId);  // Throws NotFound.
    if (ramMiB > host.freeRamMiB())
        throw SimError(ErrorCode::CapacityExceeded, "host '" + host.name + "' has only " + std::to_string(host.freeRamMiB()) +
                                                        " MiB simulated RAM free; requested " + std::to_string(ramMiB));

    VirtualMachine vm;
    vm.id = static_cast<Id>(vms_.size() + 1);
    vm.name = name;
    vm.hostId = hostId;
    vm.ramMiB = ramMiB;
    vm.priority = priority;
    vm.weight = weight;
    vm.state = startImmediately ? VmState::Running : VmState::Created;
    for (std::uint32_t i = 0; i < vcpuCount; ++i) {
        VirtualCpu vcpu;
        vcpu.id = static_cast<Id>(vcpus_.size() + 1);
        vcpu.vmId = vm.id;
        vcpu.hostId = hostId;
        vcpu.index = i;
        vcpu.priority = priority;
        vcpu.weight = weight;
        vcpus_.push_back(vcpu);
        vm.vcpuIds.push_back(vcpu.id);
    }
    host.allocatedRamMiB += ramMiB;
    vms_.push_back(std::move(vm));
    return vms_.back();
}

VirtualCpu& Hypervisor::addVcpu(Id vmId, std::optional<int> priority, std::optional<std::uint32_t> weight) {
    VirtualMachine& v = vm(vmId);
    if (v.vcpuIds.size() >= limits_.maxVcpus)
        throw SimError(ErrorCode::CapacityExceeded,
                       "VM '" + v.name + "' reached max vCPUs (" + std::to_string(limits_.maxVcpus) + ")");
    const int prio = priority.value_or(v.priority);
    const std::uint32_t w = weight.value_or(v.weight);
    if (prio < 0 || prio > 99) throw SimError(ErrorCode::InvalidArgument, "vcpu priority must be in [0, 99]");
    if (w < 1 || w > 10000) throw SimError(ErrorCode::InvalidArgument, "vcpu weight must be in [1, 10000]");

    VirtualCpu vcpu;
    vcpu.id = static_cast<Id>(vcpus_.size() + 1);
    vcpu.vmId = v.id;
    vcpu.hostId = v.hostId;
    vcpu.index = static_cast<std::uint32_t>(v.vcpuIds.size());
    vcpu.priority = prio;
    vcpu.weight = w;
    vcpus_.push_back(vcpu);
    v.vcpuIds.push_back(vcpu.id);
    return vcpus_.back();
}

VirtualCpu& Hypervisor::configureVcpu(Id vcpuId, std::optional<int> priority, std::optional<std::uint32_t> weight,
                                      std::optional<std::vector<Id>> affinityCores) {
    VirtualCpu& vc = vcpu(vcpuId);
    if (priority) {
        if (*priority < 0 || *priority > 99)
            throw SimError(ErrorCode::InvalidArgument, "vcpu priority must be in [0, 99]");
        vc.priority = *priority;
    }
    if (weight) {
        if (*weight < 1 || *weight > 10000)
            throw SimError(ErrorCode::InvalidArgument, "vcpu weight must be in [1, 10000]");
        vc.weight = *weight;
    }
    if (affinityCores) {
        const Host& host = hosts_.get(vc.hostId);
        for (Id cid : *affinityCores) {
            bool found = false;
            for (const auto& c : host.cores)
                if (c.id == cid) found = true;
            if (!found)
                throw SimError(ErrorCode::InvalidArgument,
                               "affinity core " + std::to_string(cid) + " does not belong to host " + std::to_string(vc.hostId));
        }
        vc.affinityCores = std::move(*affinityCores);
    }
    return vc;
}

void Hypervisor::deleteVm(Id vmId) {
    VirtualMachine& v = vm(vmId);
    if (v.state == VmState::Running || v.state == VmState::Starting || v.state == VmState::Migrating)
        throw SimError(ErrorCode::InvalidState, "stop, suspend, or pause VM '" + v.name + "' before deleting");
    for (Id vcpuId : v.vcpuIds) {
        VirtualCpu& vc = vcpu(vcpuId);
        if (vc.coreId.has_value() || vc.state == VcpuState::Running)
            throw SimError(ErrorCode::InvalidState, "cannot delete VM while vCPU is mapped to a core");
        vc.state = VcpuState::Idle;
        vc.workloadId.reset();
    }
    Host& h = hosts_.get(v.hostId);
    if (h.allocatedRamMiB >= v.ramMiB)
        h.allocatedRamMiB -= v.ramMiB;
    else
        h.allocatedRamMiB = 0;
    v.state = VmState::Stopped;
    v.deleted = true;
}

VirtualMachine& Hypervisor::vm(Id vmId) {
    if (vmId == 0 || vmId > vms_.size() || vms_[vmId - 1].deleted)
        throw SimError(ErrorCode::NotFound, "vm " + std::to_string(vmId) + " not found");
    return vms_[vmId - 1];
}
const VirtualMachine& Hypervisor::vm(Id vmId) const { return const_cast<Hypervisor*>(this)->vm(vmId); }

VirtualCpu& Hypervisor::vcpu(Id vcpuId) {
    if (vcpuId == 0 || vcpuId > vcpus_.size())
        throw SimError(ErrorCode::NotFound, "vcpu " + std::to_string(vcpuId) + " not found");
    return vcpus_[vcpuId - 1];
}
const VirtualCpu& Hypervisor::vcpu(Id vcpuId) const { return const_cast<Hypervisor*>(this)->vcpu(vcpuId); }

void Hypervisor::clear() noexcept {
    vms_.clear();
    vcpus_.clear();
}

}  // namespace virtusim
