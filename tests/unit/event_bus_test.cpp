#include <gtest/gtest.h>

#include "simulation/EventBus.hpp"

using namespace virtusim;

namespace {
SimEvent ev(EventType t, Tick tick) {
    SimEvent e;
    e.type = t;
    e.tick = tick;
    return e;
}
}  // namespace

TEST(EventBus, AssignsMonotonicSeqAndEpoch) {
    EventBus bus;
    bus.beginEpoch(3);
    EXPECT_EQ(bus.publish(ev(EventType::HostCreated, 0)).seq, 1u);
    const auto& second = bus.publish(ev(EventType::VmCreated, 0));
    EXPECT_EQ(second.seq, 2u);
    EXPECT_EQ(second.epoch, 3u);
    EXPECT_EQ(bus.lastSeq(), 2u);
}

TEST(EventBus, NotifiesSubscribersInOrderAndUnsubscribes) {
    EventBus bus;
    std::vector<std::uint64_t> seen;
    auto id = bus.subscribe([&](const SimEvent& e) { seen.push_back(e.seq); });
    bus.publish(ev(EventType::TickAdvanced, 0));
    bus.publish(ev(EventType::TickAdvanced, 1));
    bus.unsubscribe(id);
    bus.publish(ev(EventType::TickAdvanced, 2));
    EXPECT_EQ(seen, (std::vector<std::uint64_t>{1, 2}));
}

TEST(EventBus, SinceReturnsOnlyNewerEventsWithLimit) {
    EventBus bus;
    for (int i = 0; i < 10; ++i) bus.publish(ev(EventType::TickAdvanced, i));
    auto after7 = bus.since(7, 100);
    ASSERT_EQ(after7.size(), 3u);
    EXPECT_EQ(after7.front().seq, 8u);
    EXPECT_EQ(bus.since(0, 4).size(), 4u);
    EXPECT_TRUE(bus.since(10, 100).empty());
}

TEST(EventBus, RetentionWindowDropsOldest) {
    EventBus bus(5);
    for (int i = 0; i < 12; ++i) bus.publish(ev(EventType::TickAdvanced, i));
    EXPECT_EQ(bus.retainedCount(), 5u);
    EXPECT_EQ(bus.oldestRetainedSeq(), 8u);
    auto all = bus.since(0, 100);
    ASSERT_EQ(all.size(), 5u);
    EXPECT_EQ(all.front().seq, 8u);
    EXPECT_EQ(all.back().seq, 12u);
}

TEST(EventBus, NewEpochRestartsSequence) {
    EventBus bus;
    bus.publish(ev(EventType::TickAdvanced, 0));
    bus.beginEpoch(2);
    EXPECT_EQ(bus.lastSeq(), 0u);
    EXPECT_EQ(bus.retainedCount(), 0u);
    EXPECT_EQ(bus.publish(ev(EventType::SimulationReset, 0)).seq, 1u);
}
