#include <gtest/gtest.h>

#include "TestSupport.hpp"
#include "simulation/SimulationEngine.hpp"

using namespace virtusim;

TEST(Phase3CpuVmSched, SrtfPreemptsLongerRemainingWorkload) {
    SimulationEngine e;
    e.setSchedulerConfig({SchedulerAlgorithm::SRTF, 2, true, false, 0, false, 5});
    e.createHost({"host-a", 16384, 1});
    e.createVm({"vm-1", 1, 2, 1024, 0, 100, true});

    e.createWorkload({1, std::nullopt, "long", 10, 0, 0, 100});
    e.step(2);  // long remaining = 8
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Running);

    e.createWorkload({1, std::nullopt, "short", 3, 2, 0, 100});
    e.step(1);  // At tick 2, short (remaining=3) preempts long (remaining=8)
    EXPECT_EQ(e.workloads().get(2).state, WorkloadState::Running);
    EXPECT_EQ(e.workloads().get(1).state, WorkloadState::Ready);
}

TEST(Phase3CpuVmSched, PriorityAgingPreventsStarvation) {
    SimulationEngine e;
    SchedulerConfig cfg;
    cfg.algorithm = SchedulerAlgorithm::Priority;
    cfg.preemptive = true;
    cfg.higherNumberHigherPriority = false;  // 0 is highest
    cfg.agingEnabled = true;
    cfg.agingIntervalTicks = 2;
    e.setSchedulerConfig(cfg);
    e.createHost({"host-a", 16384, 1});
    e.createVm({"vm-1", 1, 2, 1024, 0, 100, true});

    e.createWorkload({1, std::nullopt, "low-job", 3, 0, 4, 100});
    e.createWorkload({1, std::nullopt, "hi-1", 4, 0, 1, 100});
    e.step(4);  // low-job waits >= 4 ticks -> agingBoost reaches 2 -> effective prio rises!
    EXPECT_GE(e.workloads().get(1).agingBoost, 1);
}

TEST(Phase3CpuVmSched, WorkloadBlockingReleasesCoreAndUnblocksDeterministically) {
    SimulationEngine e;
    e.createHost({"host-a", 8192, 1});
    e.createVm({"vm-1", 1, 1, 1024, 0, 100, true});
    const Workload& w = e.createWorkload({1, std::nullopt, "io-task", 6, 0, 0, 100});
    e.step(2);
    EXPECT_EQ(e.workloads().get(w.id).state, WorkloadState::Running);

    const Workload& blocked = e.blockWorkload(w.id, 3);
    EXPECT_EQ(blocked.state, WorkloadState::Blocked);
    EXPECT_EQ(e.hosts().get(1).cores[0].state, CoreState::Idle);

    e.step(3);
    EXPECT_NE(e.workloads().get(w.id).state, WorkloadState::Blocked);
}

TEST(Phase3CpuVmSched, VmSuspendSnapshotCloneResizeAndQuotaEnforcement) {
    SimulationEngine e;
    e.createHost({"host-a", 16384, 4});

    // Enforce strict quota template
    ResourceQuota q = e.security().defaultQuota();
    q.maxVcpus = 2;
    q.maxRamMiB = 2048;
    e.security().setQuota(q, 0, 0);

    EXPECT_THROW(e.createVm({"too-many-vcpus", 1, 4, 1024}), SimError);
    EXPECT_THROW(e.createVm({"too-much-ram", 1, 1, 4096}), SimError);
    EXPECT_GE(e.security().metrics().quotaViolationsBlocked, 2u);

    const Id vmId = e.createVm({"app-1", 1, 2, 1024, 1, 100, true}).id;
    const Id snapId = e.snapshotVm(vmId, "baseline-v1").id;
    e.resizeVm(vmId, 2048);
    EXPECT_EQ(e.hosts().get(1).allocatedRamMiB, 2048u);

    const VirtualMachine& cloned = e.cloneVm(vmId, "app-clone");
    EXPECT_EQ(cloned.ramMiB, 2048u);
    EXPECT_EQ(cloned.state, VmState::Created);
    EXPECT_EQ(e.hosts().get(1).allocatedRamMiB, 4096u);

    e.suspendVm(vmId);
    EXPECT_EQ(e.hypervisor().vm(vmId).state, VmState::Suspended);
    e.resumeVm(vmId);
    EXPECT_EQ(e.hypervisor().vm(vmId).state, VmState::Running);

    e.restoreVmSnapshot(vmId, snapId);
    EXPECT_EQ(e.hypervisor().vm(vmId).ramMiB, 1024u);
    EXPECT_EQ(e.hosts().get(1).allocatedRamMiB, 3072u);
}

TEST(Phase3CpuVmSched, HypervisorModesAndTrapsAccumulateDeterministically) {
    SimulationEngine e;
    e.createHost({"host-a", 8192, 2});
    const VirtualMachine& vm = e.createVm({"guest-1", 1, 1, 1024, 0, 100, true});
    e.configureHypervisor(HypervisorType::Type2, CpuVirtMode::TrapAndEmulate);
    e.simulateCpuTrap(vm.id, "CPUID");
    EXPECT_EQ(e.cpuVirtTelemetry().vmExits, 1u);
    EXPECT_EQ(e.cpuVirtTelemetry().ringTraps, 1u);
    EXPECT_EQ(e.cpuVirtTelemetry().lastTrapInstruction, "CPUID");
}
