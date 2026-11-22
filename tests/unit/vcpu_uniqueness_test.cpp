#include <gtest/gtest.h>

#include <set>

#include "TestSupport.hpp"

using namespace virtusim;

// Multi-vCPU rule: the same vCPU must never run on two physical cores at once.

TEST(VcpuUniqueness, HoldsEveryTickAcrossRandomisedScenarios) {
    for (std::uint64_t seed = 1; seed <= 25; ++seed) {
        EngineConfig cfg;
        cfg.seed = seed;
        SimulationEngine e(cfg);
        testing_support::buildMixed(e);
        for (int t = 0; t < 60; ++t) {
            e.step(1);  // step() itself calls checkInvariants() each tick.
            std::set<Id> running;
            for (const Host& h : e.hosts().hosts())
                for (const PhysicalCore& c : h.cores)
                    if (c.vcpuId) ASSERT_TRUE(running.insert(*c.vcpuId).second) << "seed " << seed << " tick " << t;
            ASSERT_NO_THROW(e.checkInvariants());
        }
    }
}

TEST(VcpuUniqueness, InvariantCheckDetectsDoubleMapping) {
    SimulationEngine e;
    testing_support::buildSlice(e, 10);
    e.step(1);  // vcpu1 on core1.
    // Corrupt: map vcpu1 onto core2 as well.
    PhysicalCore& core2 = EngineTestPeer::hosts(e).core(2);
    core2.vcpuId = 1;
    core2.state = CoreState::Executing;
    try {
        e.checkInvariants();
        FAIL() << "expected InvariantViolation";
    } catch (const SimError& err) {
        EXPECT_EQ(err.code(), ErrorCode::InvariantViolation);
        EXPECT_NE(std::string(err.what()).find("simultaneously"), std::string::npos);
    }
    EXPECT_THROW(e.step(1), SimError);  // The engine refuses to continue on corrupted state.
}

TEST(VcpuUniqueness, InvariantCheckDetectsCrossHostExecution) {
    SimulationEngine e;
    testing_support::buildSlice(e, 10);
    e.createHost({"host-b", 8192});
    e.step(1);
    // Move vcpu1 from host-a/core1 onto host-b/core5 (foreign host).
    auto& hosts = EngineTestPeer::hosts(e);
    hosts.core(1).vcpuId.reset();
    hosts.core(1).state = CoreState::Idle;
    hosts.core(5).vcpuId = 1;
    hosts.core(5).state = CoreState::Executing;
    EngineTestPeer::hypervisor(e).vcpu(1).coreId = 5;
    EXPECT_THROW(e.checkInvariants(), SimError);
}
