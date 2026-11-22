#include <gtest/gtest.h>

#include "TestSupport.hpp"

using namespace virtusim;

TEST(ContextSwitchAndMetrics, ModelsContextSwitchOverheadWithoutDoubleCounting) {
    SimulationEngine e;
    SchedulerConfig sc;
    sc.algorithm = SchedulerAlgorithm::RoundRobin;
    sc.quantumTicks = 2;
    sc.contextSwitchOverheadTicks = 1;  // 1 tick of CONTEXT_SWITCHING overhead per switch.
    e.setSchedulerConfig(sc);

    e.createHost({"h", 8192, 1});
    e.createVm({"v1", 1, 1, 1024});
    e.createVm({"v2", 1, 1, 1024});
    e.createWorkload({1, std::nullopt, "w1", 4, 0, 0, 100});
    e.createWorkload({2, std::nullopt, "w2", 4, 0, 0, 100});

    // Tick 0: core enters Switching (overhead=1) for vcpu1.
    e.step(1);
    const PhysicalCore& c = e.hosts().core(1);
    EXPECT_EQ(c.switchingTicks, 1u);
    EXPECT_EQ(c.busyTicks, 0u);
    EXPECT_EQ(c.idleTicks, 0u);
    EXPECT_EQ(c.elapsedTicks, 1u);

    // Run until both workloads finish.
    e.step(15);
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Completed);
    EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Completed);
    EXPECT_EQ(c.busyTicks + c.idleTicks + c.switchingTicks, c.elapsedTicks);
    EXPECT_EQ(c.busyTicks, 8u);  // 4 + 4 ticks of actual workload execution.
    EXPECT_GE(c.switchingTicks, 4u);
    EXPECT_GE(e.contextSwitches().size(), 4u);
}

TEST(ContextSwitchAndMetrics, VmLifecycleAndSafeDeletionReclaimRam) {
    SimulationEngine e;
    e.createHost({"h", 8192, 2});
    const VirtualMachine& vm = e.createVm({"app", 1, 2, 2048});
    EXPECT_EQ(e.hosts().get(1).allocatedRamMiB, 2048u);

    e.createWorkload({vm.id, std::nullopt, "job", 3, 0, 0, 100});
    e.step(1);
    EXPECT_EQ(e.hosts().core(1).state, CoreState::Executing);

    // Cannot delete a running VM.
    EXPECT_THROW(e.deleteVm(vm.id), SimError);

    // Pause VM -> releases core back to Idle.
    e.pauseVm(vm.id);
    EXPECT_EQ(e.hypervisor().vm(vm.id).state, VmState::Paused);
    EXPECT_EQ(e.hosts().core(1).state, CoreState::Idle);

    // Resume VM and finish workload.
    e.resumeVm(vm.id);
    e.step(2);
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Completed);

    // Stop and delete VM -> RAM reclaimed on host.
    e.stopVm(vm.id);
    e.deleteVm(vm.id);
    EXPECT_EQ(e.hosts().get(1).allocatedRamMiB, 0u);
    EXPECT_EQ(e.hypervisor().activeVmCount(), 0u);
}

TEST(ContextSwitchAndMetrics, DynamicVcpuAffinityAndSeededBatchGeneration) {
    SimulationEngine a, b;
    for (SimulationEngine* eng : {&a, &b}) {
        eng->createHost({"h", 8192, 4});
        eng->createVm({"vm", 1, 1, 1024});
        const VirtualCpu& v2 = eng->addVcpu(1, 5, 200);
        EXPECT_EQ(v2.index, 1u);
        eng->configureVcpu(v2.id, 3, 250, std::vector<Id>{3, 4});  // Pin vcpu1 to cores 3 & 4.

        GenerateWorkloadsRequest gen;
        gen.vmId = 1;
        gen.count = 6;
        gen.minBurstTicks = 2;
        gen.maxBurstTicks = 6;
        gen.arrivalSpreadTicks = 3;
        eng->generateWorkloads(gen);
        eng->step(25);
    }
    // Identical seed + batch generation => identical state digest.
    EXPECT_EQ(a.stateDigest(), b.stateDigest());

    const SimulationMetrics m = a.computeMetrics();
    EXPECT_EQ(m.completedWorkloads, 6u);
    EXPECT_GT(m.totalUtilizationPct, 0.0);
    EXPECT_GE(m.avgTurnaroundTicks, m.avgWaitingTicks);
    EXPECT_GT(m.throughputPerSec, 0.0);
    EXPECT_FALSE(a.timeline().empty());
}

TEST(ContextSwitchAndMetrics, SimulationStartPauseResumeLifecycle) {
    SimulationEngine e;
    EXPECT_EQ(e.runState(), SimRunState::Stopped);
    e.startSimulation();
    EXPECT_EQ(e.runState(), SimRunState::Running);
    e.pauseSimulation();
    EXPECT_EQ(e.runState(), SimRunState::Paused);
    e.resumeSimulation();
    EXPECT_EQ(e.runState(), SimRunState::Running);
    e.stopSimulation();
    EXPECT_EQ(e.runState(), SimRunState::Stopped);
}
