#include <gtest/gtest.h>

#include "TestSupport.hpp"

using namespace virtusim;

namespace {
ErrorCode codeOf(const std::function<void()>& fn) {
    try {
        fn();
    } catch (const SimError& e) {
        return e.code();
    }
    ADD_FAILURE() << "expected SimError";
    return ErrorCode::InvariantViolation;
}
}  // namespace

TEST(ResourceAllocation, HostsGetFourCoresWithHostMajorIds) {
    SimulationEngine e;
    const Host& a = e.createHost({"host-a", 16384});
    ASSERT_EQ(a.cores.size(), 4u);
    EXPECT_EQ(a.cores[0].id, 1u);
    const Host& b = e.createHost({"host-b", 8192});
    EXPECT_EQ(b.id, 2u);
    EXPECT_EQ(b.cores[0].id, 5u);
    EXPECT_EQ(b.cores[3].id, 8u);
    EXPECT_EQ(e.hosts().core(6).hostId, 2u);
    EXPECT_EQ(e.hosts().core(6).index, 1u);
}

TEST(ResourceAllocation, HostLimitIsEnforced) {
    SimulationEngine e;
    e.createHost({"h1", 4096});
    e.createHost({"h2", 4096});
    EXPECT_EQ(codeOf([&] { e.createHost({"h3", 4096}); }), ErrorCode::CapacityExceeded);
}

TEST(ResourceAllocation, HostValidation) {
    SimulationEngine e;
    EXPECT_EQ(codeOf([&] { e.createHost({"", 4096}); }), ErrorCode::InvalidArgument);
    EXPECT_EQ(codeOf([&] { e.createHost({"bad/name", 4096}); }), ErrorCode::InvalidArgument);
    EXPECT_EQ(codeOf([&] { e.createHost({"tiny", 16}); }), ErrorCode::InvalidArgument);
    e.createHost({"dup", 4096});
    EXPECT_EQ(codeOf([&] { e.createHost({"dup", 4096}); }), ErrorCode::InvalidArgument);
}

TEST(ResourceAllocation, VmVcpuCountMustBeOneToFour) {
    SimulationEngine e;
    e.createHost({"h", 16384});
    EXPECT_EQ(codeOf([&] { e.createVm({"v0", 1, 0, 512}); }), ErrorCode::InvalidArgument);
    EXPECT_EQ(codeOf([&] { e.createVm({"v5", 1, 5, 512}); }), ErrorCode::InvalidArgument);
    EXPECT_EQ(e.createVm({"v1", 1, 1, 512}).vcpuIds.size(), 1u);
    EXPECT_EQ(e.createVm({"v4", 1, 4, 512}).vcpuIds.size(), 4u);
}

TEST(ResourceAllocation, VmCreationAllocatesRamAndVcpus) {
    SimulationEngine e;
    e.createHost({"h", 8192});
    const VirtualMachine& vm = e.createVm({"web", 1, 2, 3000});
    EXPECT_EQ(vm.state, VmState::Running);
    EXPECT_EQ(e.hosts().get(1).allocatedRamMiB, 3000u);
    ASSERT_EQ(e.hypervisor().vcpus().size(), 2u);
    EXPECT_EQ(e.hypervisor().vcpu(2).vmId, vm.id);
    EXPECT_EQ(e.hypervisor().vcpu(2).index, 1u);
    EXPECT_EQ(e.hypervisor().vcpu(2).state, VcpuState::Idle);
}

TEST(ResourceAllocation, RamOvercommitIsRejected) {
    SimulationEngine e;
    e.createHost({"h", 4096});
    e.createVm({"a", 1, 1, 3072});
    EXPECT_EQ(codeOf([&] { e.createVm({"b", 1, 1, 2048}); }), ErrorCode::CapacityExceeded);
    EXPECT_EQ(e.hosts().get(1).allocatedRamMiB, 3072u);  // Failed request changed nothing.
    EXPECT_EQ(e.hypervisor().vms().size(), 1u);
}

TEST(ResourceAllocation, VmLimitIsEight) {
    SimulationEngine e;
    e.createHost({"h1", 65536});
    for (int i = 0; i < 8; ++i) e.createVm({"vm" + std::to_string(i), 1, 1, 512});
    EXPECT_EQ(codeOf([&] { e.createVm({"vm8", 1, 1, 512}); }), ErrorCode::CapacityExceeded);
}

TEST(ResourceAllocation, ReferencesToMissingEntities) {
    SimulationEngine e;
    EXPECT_EQ(codeOf([&] { e.createVm({"v", 9, 1, 512}); }), ErrorCode::NotFound);
    CreateWorkloadRequest w;
    w.vmId = 3;
    w.name = "x";
    EXPECT_EQ(codeOf([&] { e.createWorkload(w); }), ErrorCode::NotFound);
}

TEST(ResourceAllocation, WorkloadValidation) {
    SimulationEngine e;
    testing_support::buildSlice(e);
    e.step(2);
    CreateWorkloadRequest w;
    w.vmId = 1;
    w.name = "late";
    w.arrivalTick = 1;  // In the past (now = 2).
    EXPECT_EQ(codeOf([&] { e.createWorkload(w); }), ErrorCode::InvalidArgument);
    w.arrivalTick.reset();
    w.burstTicks = 0;
    EXPECT_EQ(codeOf([&] { e.createWorkload(w); }), ErrorCode::InvalidArgument);
    w.burstTicks = 5;
    w.priority = 100;
    EXPECT_EQ(codeOf([&] { e.createWorkload(w); }), ErrorCode::InvalidArgument);
}
