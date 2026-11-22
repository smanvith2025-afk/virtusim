#include <gtest/gtest.h>

#include "TestSupport.hpp"

using namespace virtusim;

namespace {
std::vector<EventType> types(const std::vector<SimEvent>& evs) {
    std::vector<EventType> t;
    for (const auto& e : evs) t.push_back(e.type);
    return t;
}
}  // namespace

// Scenario S2-A (documented in tests/scenarios/README.md): the vertical slice.
TEST(EngineTick, VerticalSliceSingleTick) {
    SimulationEngine e;
    testing_support::buildSlice(e, 3);
    ASSERT_EQ(e.events().lastSeq(), 4u);  // RESET, HOST, VM, WORKLOAD

    const StepResult r = e.step(1);
    EXPECT_EQ(r.fromTick, 0u);
    EXPECT_EQ(r.toTick, 1u);
    EXPECT_EQ(r.firstSeq, 5u);
    EXPECT_EQ(e.clock().nowUs(), 1000u);

    const auto evs = e.events().since(4, 100);
    EXPECT_EQ(types(evs), (std::vector<EventType>{EventType::WorkloadArrived, EventType::WorkloadAssigned,
                                                  EventType::VcpuDispatched, EventType::CoreExecuted,
                                                  EventType::TickAdvanced}));
    const SimEvent& dispatched = evs[2];
    EXPECT_EQ(*dispatched.vcpuId, 1u);
    EXPECT_EQ(*dispatched.coreId, 1u);
    EXPECT_EQ(dispatched.tick, 0u);
    EXPECT_EQ(*evs[3].value, 2u);  // Remaining ticks after execution.

    const PhysicalCore& c0 = e.hosts().core(1);
    EXPECT_EQ(c0.state, CoreState::Executing);
    EXPECT_EQ(*c0.vcpuId, 1u);
    EXPECT_DOUBLE_EQ(c0.utilization(), 1.0);
    EXPECT_EQ(e.hosts().core(2).state, CoreState::Idle);
    EXPECT_DOUBLE_EQ(e.hosts().core(2).utilization(), 0.0);

    const Workload& w = e.workloads().get(1);
    EXPECT_EQ(w.state, WorkloadState::Running);
    EXPECT_EQ(w.remainingTicks, 2u);
    EXPECT_EQ(*w.firstRunTick, 0u);
    EXPECT_EQ(e.hypervisor().vcpu(1).state, VcpuState::Running);
    EXPECT_EQ(e.hypervisor().vcpu(2).state, VcpuState::Idle);
}

TEST(EngineTick, WorkloadCompletesAndReleasesCore) {
    SimulationEngine e;
    testing_support::buildSlice(e, 3);
    e.step(3);
    const Workload& w = e.workloads().get(1);
    EXPECT_EQ(w.state, WorkloadState::Completed);
    EXPECT_EQ(w.remainingTicks, 0u);
    EXPECT_EQ(*w.completionTick, 3u);  // Turnaround = 3 - 0.
    EXPECT_EQ(e.hosts().core(1).state, CoreState::Idle);
    EXPECT_FALSE(e.hosts().core(1).vcpuId.has_value());
    EXPECT_EQ(e.hypervisor().vcpu(1).state, VcpuState::Idle);
    EXPECT_EQ(e.hosts().core(1).busyTicks, 3u);

    e.step(1);  // Idle tick lowers utilization.
    EXPECT_DOUBLE_EQ(e.hosts().core(1).utilization(), 0.75);
}

TEST(EngineTick, TwoVcpusRunInParallelOnDistinctCores) {
    SimulationEngine e;
    testing_support::buildSlice(e, 4);
    CreateWorkloadRequest w2;
    w2.vmId = 1;
    w2.name = "test";
    w2.burstTicks = 4;
    e.createWorkload(w2);
    e.step(1);
    EXPECT_EQ(*e.hosts().core(1).vcpuId, 1u);
    EXPECT_EQ(*e.hosts().core(2).vcpuId, 2u);
    EXPECT_EQ(e.hosts().core(3).state, CoreState::Idle);
}

TEST(EngineTick, VcpuCountBoundsVmParallelism) {
    // Three workloads on a 2-vCPU VM: the third waits even though cores are free (FCFS).
    SimulationEngine e;
    testing_support::buildSlice(e, 2);
    for (const char* n : {"b", "c"}) {
        CreateWorkloadRequest w;
        w.vmId = 1;
        w.name = n;
        w.burstTicks = 2;
        e.createWorkload(w);
    }
    e.step(1);
    EXPECT_EQ(e.workloads().get(3).state, WorkloadState::Ready);
    EXPECT_FALSE(e.workloads().get(3).vcpuId.has_value());
    e.step(2);  // Workloads 1,2 complete at end of tick 1; 3 starts at tick 2.
    EXPECT_EQ(*e.workloads().get(3).firstRunTick, 2u);
    EXPECT_EQ(e.workloads().get(3).state, WorkloadState::Running);
}

TEST(EngineTick, FutureArrivalWaitsForItsTick) {
    SimulationEngine e;
    e.createHost({"h", 8192});
    e.createVm({"v", 1, 1, 1024});
    CreateWorkloadRequest w;
    w.vmId = 1;
    w.name = "later";
    w.burstTicks = 1;
    w.arrivalTick = 2;
    e.createWorkload(w);
    e.step(2);
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Pending);
    e.step(1);
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Completed);
    EXPECT_EQ(*e.workloads().get(1).completionTick, 3u);
}

TEST(EngineTick, StepValidatesTickCount) {
    SimulationEngine e;
    EXPECT_THROW(e.step(0), SimError);
    EXPECT_THROW(e.step(e.config().maxTicksPerStep + 1), SimError);
    e.step(e.config().maxTicksPerStep);  // Empty engine still advances logical time.
    EXPECT_EQ(e.clock().tick(), e.config().maxTicksPerStep);
}

TEST(EngineTick, ResetClearsEverythingAndBumpsEpoch) {
    SimulationEngine e;
    testing_support::buildSlice(e);
    e.step(2);
    const auto epoch = e.epoch();
    e.reset(7);
    EXPECT_EQ(e.epoch(), epoch + 1);
    EXPECT_EQ(e.seed(), 7u);
    EXPECT_EQ(e.clock().tick(), 0u);
    EXPECT_TRUE(e.hosts().hosts().empty());
    EXPECT_TRUE(e.hypervisor().vms().empty());
    EXPECT_TRUE(e.workloads().all().empty());
    EXPECT_EQ(e.events().lastSeq(), 1u);
    EXPECT_EQ(e.events().since(0, 10).front().type, EventType::SimulationReset);
}
