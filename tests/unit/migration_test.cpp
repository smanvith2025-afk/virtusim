#include <gtest/gtest.h>

#include "simulation/SimulationEngine.hpp"

using namespace virtusim;

TEST(VmMigration, FullLiveMigrationUpdatesVmHostAndRamAccounting) {
    SimulationEngine engine;
    engine.createHost({"host-a", 16384, 4});
    engine.createHost({"host-b", 16384, 4});
    engine.createVm({"web-01", 1, 2, 2048, 1, 100, true});

    EXPECT_EQ(engine.hosts().get(1).allocatedRamMiB, 2048u);
    EXPECT_EQ(engine.hosts().get(2).allocatedRamMiB, 0u);
    EXPECT_EQ(engine.hypervisor().vm(1).hostId, 1u);

    MigrationConfig cfg;
    cfg.vmId = 1;
    cfg.sourceHostId = 1;
    cfg.destHostId = 2;
    cfg.vmMemoryMiB = 2048;
    cfg.bandwidthMiBPerSec = 1024.0;
    cfg.dirtyPageRateMiBPerSec = 128.0;
    cfg.maxPrecopyIterations = 3;

    const MigrationSession& s = engine.startMigration(cfg, true);
    EXPECT_EQ(s.state, MigrationState::Completed);
    EXPECT_GT(s.metrics.totalTransferredMiB, 2048.0);
    EXPECT_GT(s.metrics.totalPagesTransferred, 0u);
    EXPECT_GT(s.metrics.totalDurationMs, 0.0);
    EXPECT_GT(s.metrics.downtimeMs, 0.0);
    EXPECT_GE(s.iterations.size(), 3u);

    // Verify VM is now on host 2 and RAM invariants hold
    EXPECT_EQ(engine.hypervisor().vm(1).hostId, 2u);
    EXPECT_EQ(engine.hosts().get(1).allocatedRamMiB, 0u);
    EXPECT_EQ(engine.hosts().get(2).allocatedRamMiB, 2048u);
    EXPECT_NO_THROW(engine.checkInvariants());
}

TEST(VmMigration, StepByPhaseStateMachineAndCancelRollback) {
    SimulationEngine engine;
    engine.createHost({"host-a", 16384, 4});
    engine.createHost({"host-b", 16384, 4});
    engine.createVm({"db-01", 1, 2, 1024, 1, 100, true});

    MigrationConfig cfg;
    cfg.vmId = 1;
    cfg.sourceHostId = 1;
    cfg.destHostId = 2;
    cfg.maxPrecopyIterations = 2;

    const auto& s0 = engine.startMigration(cfg, false);
    EXPECT_EQ(s0.state, MigrationState::Preparing);

    const auto& s1 = engine.stepMigration(1);
    EXPECT_EQ(s1.state, MigrationState::CopyingMemory);

    const auto& s2 = engine.stepMigration(1);
    EXPECT_EQ(s2.state, MigrationState::IterativePrecopy);

    // Pause, verify step does not advance while paused, then resume and cancel
    engine.pauseMigration();
    EXPECT_TRUE(engine.migration().activeSession().paused);
    engine.stepMigration(1);
    EXPECT_EQ(engine.migration().activeSession().currentPrecopyIteration, 0u);

    engine.resumeMigration();
    const auto& cancelled = engine.cancelMigration();
    EXPECT_EQ(cancelled.state, MigrationState::Cancelled);
    EXPECT_EQ(engine.hypervisor().vm(1).hostId, 1u);
    EXPECT_EQ(engine.hypervisor().vm(1).state, VmState::Running);
    EXPECT_NO_THROW(engine.checkInvariants());
}

TEST(VmMigration, InsufficientDestinationRamFailsAndRollsBack) {
    SimulationEngine engine;
    engine.createHost({"host-a", 16384, 4});
    engine.createHost({"host-b", 1024, 4});
    engine.createVm({"big-vm", 1, 2, 4096, 1, 100, true});

    MigrationConfig cfg;
    cfg.vmId = 1;
    cfg.sourceHostId = 1;
    cfg.destHostId = 2;

    const auto& failed = engine.startMigration(cfg, true);
    EXPECT_EQ(failed.state, MigrationState::Failed);
    EXPECT_FALSE(failed.failureReason.empty());
    EXPECT_EQ(engine.hypervisor().vm(1).hostId, 1u);
    EXPECT_EQ(engine.hosts().get(1).allocatedRamMiB, 4096u);
    EXPECT_EQ(engine.hosts().get(2).allocatedRamMiB, 0u);
    EXPECT_NO_THROW(engine.checkInvariants());
}
