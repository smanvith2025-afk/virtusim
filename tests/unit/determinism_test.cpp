#include <gtest/gtest.h>

#include "TestSupport.hpp"

using namespace virtusim;

namespace {
std::uint64_t runMixed(std::uint64_t seed, int ticks) {
    EngineConfig cfg;
    cfg.seed = seed;
    SimulationEngine e(cfg);
    testing_support::buildMixed(e);
    e.step(static_cast<std::uint64_t>(ticks));
    return e.stateDigest();
}
}  // namespace

TEST(DeterministicReplay, SameSeedAndCommandsGiveIdenticalDigest) {
    EXPECT_EQ(runMixed(42, 50), runMixed(42, 50));
    EXPECT_EQ(runMixed(9001, 120), runMixed(9001, 120));
}

TEST(DeterministicReplay, SteppingGranularityDoesNotChangeOutcome) {
    // step(30) must equal 30 x step(1): ticks are discrete and frame-rate independent.
    SimulationEngine a, b;
    testing_support::buildMixed(a);
    testing_support::buildMixed(b);
    a.step(30);
    for (int i = 0; i < 30; ++i) b.step(1);
    EXPECT_EQ(a.stateDigest(), b.stateDigest());
}

TEST(DeterministicReplay, DifferentSeedChangesRngBursts) {
    EngineConfig c1, c2;
    c1.seed = 1;
    c2.seed = 2;
    SimulationEngine a(c1), b(c2);
    testing_support::buildMixed(a);
    testing_support::buildMixed(b);
    bool anyDifferent = false;
    for (const Workload& w : a.workloads().all())
        if (w.burstFromRng && w.burstTicks != b.workloads().get(w.id).burstTicks) anyDifferent = true;
    EXPECT_TRUE(anyDifferent);
    EXPECT_NE(a.stateDigest(), b.stateDigest());
}

TEST(DeterministicReplay, ResetWithSameSeedReplaysExactly) {
    SimulationEngine e;
    testing_support::buildMixed(e);
    e.step(40);
    const auto first = e.stateDigest();
    e.reset(42);
    testing_support::buildMixed(e);
    e.step(40);
    EXPECT_EQ(e.stateDigest(), first);
}

TEST(DeterministicReplay, RejectedRequestDoesNotConsumeRandomness) {
    SimulationEngine a, b;
    for (SimulationEngine* e : {&a, &b}) {
        e->createHost({"h", 8192});
        e->createVm({"v", 1, 1, 1024});
    }
    CreateWorkloadRequest bad;
    bad.vmId = 1;
    bad.name = "bad name!";  // Invalid -> rejected before the RNG is used.
    EXPECT_THROW(a.createWorkload(bad), SimError);
    bad.name = "ok";
    bad.priority = 500;  // Also rejected before the RNG is used.
    EXPECT_THROW(a.createWorkload(bad), SimError);

    CreateWorkloadRequest good;
    good.vmId = 1;
    good.name = "rng";
    EXPECT_EQ(a.createWorkload(good).burstTicks, b.createWorkload(good).burstTicks);
}
