#include <gtest/gtest.h>

#include "simulation/DeterministicRng.hpp"
#include "simulation/SimulationClock.hpp"

using namespace virtusim;

TEST(DeterministicRng, SameSeedSameSequence) {
    DeterministicRng a(1234), b(1234);
    for (int i = 0; i < 1000; ++i) ASSERT_EQ(a.next(), b.next());
}

TEST(DeterministicRng, DifferentSeedsDiverge) {
    DeterministicRng a(1), b(2);
    int equal = 0;
    for (int i = 0; i < 100; ++i) equal += a.next() == b.next();
    EXPECT_LT(equal, 2);
}

TEST(DeterministicRng, UniformStaysInBoundsAndCoversRange) {
    DeterministicRng r(7);
    bool seen[6] = {};
    for (int i = 0; i < 5000; ++i) {
        const auto v = r.uniform(3, 8);
        ASSERT_GE(v, 3u);
        ASSERT_LE(v, 8u);
        seen[v - 3] = true;
    }
    for (bool s : seen) EXPECT_TRUE(s);
    EXPECT_EQ(r.uniform(5, 5), 5u);
}

TEST(DeterministicRng, ReseedRestartsSequence) {
    DeterministicRng r(99);
    const auto first = r.next();
    r.next();
    r.reseed(99);
    EXPECT_EQ(r.next(), first);
}

TEST(SimulationClock, AdvancesByFixedTimestep) {
    SimulationClock c;  // 1 ms default
    EXPECT_EQ(c.tick(), 0u);
    EXPECT_EQ(c.nowUs(), 0u);
    c.advance();
    c.advance();
    EXPECT_EQ(c.tick(), 2u);
    EXPECT_EQ(c.nowUs(), 2000u);
    c.reset(250);
    EXPECT_EQ(c.tick(), 0u);
    c.advance();
    EXPECT_EQ(c.nowUs(), 250u);
}

TEST(SimulationClock, RejectsZeroTimestep) {
    EXPECT_THROW(SimulationClock(0), SimError);
}
