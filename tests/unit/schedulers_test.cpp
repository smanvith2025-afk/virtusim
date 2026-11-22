#include <gtest/gtest.h>

#include <set>

#include "TestSupport.hpp"

using namespace virtusim;

TEST(Schedulers, FcfsRunsInArrivalAndIdOrderToCompletion) {
    SimulationEngine e;
    e.createHost({"h", 8192, 1});  // 1 physical core to test strict ordering.
    e.createVm({"v1", 1, 1, 1024});
    e.createVm({"v2", 1, 1, 1024});

    CreateWorkloadRequest w1;
    w1.vmId = 1;
    w1.name = "first";
    w1.burstTicks = 3;
    w1.arrivalTick = 0;
    e.createWorkload(w1);

    CreateWorkloadRequest w2;
    w2.vmId = 2;
    w2.name = "second";
    w2.burstTicks = 2;
    w2.arrivalTick = 0;
    e.createWorkload(w2);

    e.step(3);
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Completed);
    EXPECT_EQ(*e.workloads().get(1).completionTick, 3u);
    EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Ready);

    e.step(2);
    EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Completed);
    EXPECT_EQ(*e.workloads().get(2).completionTick, 5u);
    EXPECT_EQ(*e.workloads().get(2).waitingTicks(), 3u);
}

TEST(Schedulers, RoundRobinPreemptsOnQuantumExpiryAndRotatesFifo) {
    SimulationEngine e;
    SchedulerConfig sc;
    sc.algorithm = SchedulerAlgorithm::RoundRobin;
    sc.quantumTicks = 2;
    e.setSchedulerConfig(sc);

    e.createHost({"h", 8192, 1});  // 1 core, 2 VMs -> vCPU1 and vCPU2 time-slice every 2 ticks.
    e.createVm({"vm-a", 1, 1, 1024});
    e.createVm({"vm-b", 1, 1, 1024});

    CreateWorkloadRequest w1{1, std::nullopt, "job-a", 4, 0, 0, 100};
    CreateWorkloadRequest w2{2, std::nullopt, "job-b", 4, 0, 0, 100};
    e.createWorkload(w1);
    e.createWorkload(w2);

    // Ticks 0..1: vcpu1 runs 2 ticks (remaining=2).
    e.step(2);
    EXPECT_EQ(e.workloads().get(1).remainingTicks, 2u);
    EXPECT_EQ(e.workloads().get(2).remainingTicks, 4u);

    // Tick 2..3: quantum expired on vcpu1 -> preempted; vcpu2 runs 2 ticks (remaining=2).
    e.step(2);
    EXPECT_EQ(e.workloads().get(1).remainingTicks, 2u);
    EXPECT_EQ(e.workloads().get(2).remainingTicks, 2u);
    EXPECT_GE(e.hypervisor().vcpu(1).preemptions, 1u);

    // Tick 4..5: vcpu1 finishes; Tick 6..7: vcpu2 finishes.
    e.step(2);
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Completed);
    EXPECT_EQ(*e.workloads().get(1).completionTick, 6u);
    e.step(2);
    EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Completed);
    EXPECT_EQ(*e.workloads().get(2).completionTick, 8u);
}

TEST(Schedulers, RoundRobinIntraVmWorkloadsOnSingleVcpuRotate) {
    SimulationEngine e;
    SchedulerConfig sc;
    sc.algorithm = SchedulerAlgorithm::RoundRobin;
    sc.quantumTicks = 2;
    e.setSchedulerConfig(sc);

    e.createHost({"h", 8192, 1});
    e.createVm({"vm-a", 1, 1, 1024});  // Single vCPU with 3 workloads on the same VM.
    for (int i = 1; i <= 3; ++i) {
        CreateWorkloadRequest w{1, std::nullopt, "w" + std::to_string(i), 4, 0, 0, 100};
        e.createWorkload(w);
    }

    e.step(6);  // 3 slices of 2 ticks -> each of the 3 workloads must have executed exactly 2 ticks!
    EXPECT_EQ(e.workloads().get(1).remainingTicks, 2u);
    EXPECT_EQ(e.workloads().get(2).remainingTicks, 2u);
    EXPECT_EQ(e.workloads().get(3).remainingTicks, 2u);
}

TEST(Schedulers, PriorityNonPreemptiveAndPreemptive) {
    // 1. Non-preemptive Priority (lower number = higher priority):
    {
        SimulationEngine e;
        SchedulerConfig sc;
        sc.algorithm = SchedulerAlgorithm::Priority;
        sc.preemptive = false;
        sc.higherNumberHigherPriority = false;
        e.setSchedulerConfig(sc);

        e.createHost({"h", 8192, 1});
        e.createVm({"vm-low", 1, 1, 1024, 10, 100, true});
        e.createVm({"vm-high", 1, 1, 1024, 1, 100, true});

        e.createWorkload({1, std::nullopt, "low-prio", 4, 0, 10, 100});
        e.createWorkload({2, std::nullopt, "high-prio", 2, 1, 1, 100});  // Arrives at tick 1.

        e.step(4);  // Non-preemptive: low-prio finishes at tick 4 without being preempted.
        EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Completed);
        EXPECT_EQ(*e.workloads().get(1).completionTick, 4u);
        e.step(2);
        EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Completed);
        EXPECT_EQ(*e.workloads().get(2).completionTick, 6u);
    }

    // 2. Preemptive Priority: high-prio arriving at tick 1 immediately preempts low-prio!
    {
        SimulationEngine e;
        SchedulerConfig sc;
        sc.algorithm = SchedulerAlgorithm::Priority;
        sc.preemptive = true;
        sc.higherNumberHigherPriority = false;
        e.setSchedulerConfig(sc);

        e.createHost({"h", 8192, 1});
        e.createVm({"vm-low", 1, 1, 1024, 10, 100, true});
        e.createVm({"vm-high", 1, 1, 1024, 1, 100, true});

        e.createWorkload({1, std::nullopt, "low-prio", 4, 0, 10, 100});
        e.createWorkload({2, std::nullopt, "high-prio", 2, 1, 1, 100});

        e.step(3);  // Tick 0: low runs (rem=3). Tick 1..2: high preempts and finishes at tick 3!
        EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Completed);
        EXPECT_EQ(*e.workloads().get(2).completionTick, 3u);
        EXPECT_EQ(e.workloads().get(1).remainingTicks, 3u);

        e.step(3);
        EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Completed);
        EXPECT_EQ(*e.workloads().get(1).completionTick, 6u);
    }

    // 3. Reverse priority direction (higherNumberHigherPriority = true):
    {
        SimulationEngine e;
        SchedulerConfig sc;
        sc.algorithm = SchedulerAlgorithm::Priority;
        sc.preemptive = false;
        sc.higherNumberHigherPriority = true;
        e.setSchedulerConfig(sc);

        e.createHost({"h", 8192, 1});
        e.createVm({"vm-a", 1, 1, 1024});
        e.createVm({"vm-b", 1, 1, 1024});
        e.createWorkload({1, std::nullopt, "prio-5", 2, 0, 5, 100});
        e.createWorkload({2, std::nullopt, "prio-20", 2, 0, 20, 100});

        e.step(2);  // prio-20 runs first because 20 > 5.
        EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Completed);
        EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Ready);
    }
}

TEST(Schedulers, ShortestJobFirstSelectsShortestBurstNonPreemptively) {
    SimulationEngine e;
    SchedulerConfig sc;
    sc.algorithm = SchedulerAlgorithm::SJF;
    e.setSchedulerConfig(sc);

    e.createHost({"h", 8192, 1});
    e.createVm({"v1", 1, 1, 1024});
    e.createVm({"v2", 1, 1, 1024});
    e.createVm({"v3", 1, 1, 1024});

    e.createWorkload({1, std::nullopt, "long", 8, 0, 0, 100});
    e.createWorkload({2, std::nullopt, "short", 2, 0, 0, 100});
    e.createWorkload({3, std::nullopt, "medium", 4, 0, 0, 100});

    e.step(2);
    EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Completed);
    EXPECT_EQ(*e.workloads().get(2).completionTick, 2u);

    e.step(4);
    EXPECT_EQ(e.workloads().get(3).state, WorkloadState::Completed);
    EXPECT_EQ(*e.workloads().get(3).completionTick, 6u);

    e.step(8);
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Completed);
    EXPECT_EQ(*e.workloads().get(1).completionTick, 14u);
}

TEST(Schedulers, WeightedFairAllocatesServiceProportionallyToWeight) {
    SimulationEngine e;
    SchedulerConfig sc;
    sc.algorithm = SchedulerAlgorithm::WeightedFair;
    sc.quantumTicks = 1;
    e.setSchedulerConfig(sc);

    e.createHost({"h", 8192, 1});  // 1 core shared by 2 vCPUs with 3:1 weight ratio (300 vs 100).
    e.createVm({"vm-heavy", 1, 1, 1024, 0, 300, true});
    e.createVm({"vm-light", 1, 1, 1024, 0, 100, true});

    e.createWorkload({1, std::nullopt, "heavy", 30, 0, 0, 300});
    e.createWorkload({2, std::nullopt, "light", 30, 0, 0, 100});

    e.step(20);  // Out of 20 ticks on 1 core, heavy (w=300) gets 15 ticks and light (w=100) gets 5 ticks!
    const VirtualCpu& vHeavy = e.hypervisor().vcpu(1);
    const VirtualCpu& vLight = e.hypervisor().vcpu(2);
    EXPECT_EQ(vHeavy.runTicks, 15u);
    EXPECT_EQ(vLight.runTicks, 5u);

    const SimulationMetrics m = e.computeMetrics();
    EXPECT_NEAR(m.jainFairnessIndex, 1.0, 1e-6);  // Exact 3:1 proportional allocation => Jain index = 1.0!
}

TEST(Schedulers, AllFiveAlgorithmsPreserveVcpuUniquenessOnMultiCore) {
    const SchedulerAlgorithm algs[] = {
        SchedulerAlgorithm::FCFS,
        SchedulerAlgorithm::RoundRobin,
        SchedulerAlgorithm::Priority,
        SchedulerAlgorithm::SJF,
        SchedulerAlgorithm::WeightedFair,
    };
    for (SchedulerAlgorithm alg : algs) {
        EngineConfig cfg;
        cfg.seed = 77;
        cfg.scheduler.algorithm = alg;
        cfg.scheduler.quantumTicks = 2;
        cfg.scheduler.preemptive = true;
        SimulationEngine e(cfg);
        testing_support::buildMixed(e);
        for (int t = 0; t < 50; ++t) {
            e.step(1);
            std::set<Id> running;
            for (const Host& h : e.hosts().hosts())
                for (const PhysicalCore& c : h.cores)
                    if (c.vcpuId) ASSERT_TRUE(running.insert(*c.vcpuId).second) << toString(alg) << " tick " << t;
            ASSERT_NO_THROW(e.checkInvariants());
        }
    }
}
