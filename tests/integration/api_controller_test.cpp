#include <gtest/gtest.h>

#include <nlohmann/json.hpp>

#include "api/ApiController.hpp"
#include "simulation/Capabilities.hpp"

using namespace virtusim;
using nlohmann::json;

namespace {
struct ApiFixture : ::testing::Test {
    SimulationEngine engine;
    api::ApiController api{engine, api::ServerInfo{}};
    std::vector<json> broadcast;
    void SetUp() override {
        api.setBroadcaster([this](const std::string& m) { broadcast.push_back(json::parse(m)); });
    }
};
}  // namespace

TEST_F(ApiFixture, HealthDeclaresSimulationAndModules) {
    auto r = api.health();
    EXPECT_EQ(r.status, 200);
    EXPECT_TRUE(r.body["simulated"].get<bool>());
    EXPECT_EQ(r.body["modules"].size(), kModules.size());
    for (const auto& m : r.body["modules"]) {
        EXPECT_EQ(m["status"], "implemented") << m["name"];
    }
}

TEST_F(ApiFixture, VerticalSliceFlowOverJson) {
    auto h = api.createHost(R"({"name":"host-a","ramMiB":16384})");
    ASSERT_EQ(h.status, 201) << h.body.dump();
    EXPECT_EQ(h.body["host"]["cores"].size(), 4u);

    auto v = api.createVm(R"({"name":"web-01","hostId":1,"vcpus":2,"ramMiB":2048})");
    ASSERT_EQ(v.status, 201) << v.body.dump();
    EXPECT_EQ(v.body["vm"]["vcpus"].size(), 2u);

    auto w = api.createWorkload(R"({"vmId":1,"name":"compile","burstTicks":3})");
    ASSERT_EQ(w.status, 201) << w.body.dump();

    auto s = api.step(R"({"ticks":1})");
    ASSERT_EQ(s.status, 200) << s.body.dump();
    const json& st = s.body["state"];
    EXPECT_EQ(st["clock"]["tick"], 1);
    EXPECT_EQ(st["clock"]["timeUs"], 1000);
    EXPECT_TRUE(st["simulated"].get<bool>());
    EXPECT_EQ(st["hosts"][0]["cores"][0]["state"], "executing");
    EXPECT_EQ(st["hosts"][0]["cores"][0]["vcpuId"], 1);
    EXPECT_EQ(st["workloads"][0]["remainingTicks"], 2);
    EXPECT_EQ(st["digest"].get<std::string>().size(), 16u);
    EXPECT_EQ(s.body["step"]["firstSeq"], 5);
}

TEST_F(ApiFixture, BroadcastsOrderedEventsThenSnapshot) {
    api.createHost(R"({"name":"h"})");
    broadcast.clear();
    api.step("{}");
    ASSERT_GE(broadcast.size(), 2u);
    EXPECT_EQ(broadcast.front()["type"], "event");
    EXPECT_EQ(broadcast.back()["type"], "snapshot");
    std::uint64_t prev = 0;
    for (const auto& m : broadcast) {
        if (m["type"] != "event") continue;
        const auto seq = m["event"]["seq"].get<std::uint64_t>();
        EXPECT_EQ(seq, prev == 0 ? seq : prev + 1);
        prev = seq;
    }
    EXPECT_EQ(broadcast.back()["state"]["lastSeq"].get<std::uint64_t>(), prev);
}

TEST_F(ApiFixture, ErrorsAreStructuredWithProperStatus) {
    auto bad = api.createHost("{not json");
    EXPECT_EQ(bad.status, 400);
    EXPECT_EQ(bad.body["error"]["code"], "INVALID_JSON");

    auto unknown = api.createHost(R"({"name":"h","cores":8})");
    EXPECT_EQ(unknown.status, 400);
    EXPECT_NE(unknown.body["error"]["message"].get<std::string>().find("cores"), std::string::npos);

    auto wrongType = api.createHost(R"({"name":42})");
    EXPECT_EQ(wrongType.status, 400);

    auto missing = api.createVm(R"({"name":"v","hostId":7})");
    EXPECT_EQ(missing.status, 404);
    EXPECT_EQ(missing.body["error"]["code"], "NOT_FOUND");

    api.createHost(R"({"name":"a"})");
    api.createHost(R"({"name":"b"})");
    auto cap = api.createHost(R"({"name":"c"})");
    EXPECT_EQ(cap.status, 409);
    EXPECT_EQ(cap.body["error"]["code"], "CAPACITY_EXCEEDED");

    auto negative = api.step(R"({"ticks":-1})");
    EXPECT_EQ(negative.status, 400);

    auto query = api.events("abc", "");
    EXPECT_EQ(query.status, 400);
    EXPECT_EQ(query.body["error"]["code"], "INVALID_QUERY");
}

TEST_F(ApiFixture, EventsEndpointSupportsBackfill) {
    api.createHost(R"({"name":"h"})");
    api.step(R"({"ticks":3})");
    auto all = api.events("0", "");
    ASSERT_EQ(all.status, 200);
    const auto last = all.body["lastSeq"].get<std::uint64_t>();
    EXPECT_EQ(all.body["events"].size(), last);
    EXPECT_FALSE(all.body["gap"].get<bool>());
    auto tail = api.events(std::to_string(last - 2), "");
    EXPECT_EQ(tail.body["events"].size(), 2u);
    EXPECT_EQ(tail.body["events"][0]["seq"], last - 1);
}

TEST_F(ApiFixture, ResetStartsNewEpochWithSeed) {
    api.createHost(R"({"name":"h"})");
    auto r = api.reset(R"({"seed":1234})");
    ASSERT_EQ(r.status, 200);
    EXPECT_EQ(r.body["state"]["config"]["seed"], 1234);
    EXPECT_EQ(r.body["state"]["epoch"], 2);
    EXPECT_EQ(r.body["state"]["lastSeq"], 1);
    EXPECT_TRUE(r.body["state"]["hosts"].empty());
}

TEST_F(ApiFixture, WebSocketProtocol) {
    std::string hello, snap;
    api.onClientConnected([&](const std::string& h, const std::string& s) {
        hello = h;
        snap = s;
    });
    EXPECT_EQ(json::parse(hello)["type"], "hello");
    EXPECT_EQ(json::parse(snap)["type"], "snapshot");
    EXPECT_EQ(json::parse(api.onClientMessage(R"({"type":"resync"})"))["type"], "snapshot");
    auto pong = json::parse(api.onClientMessage(R"({"type":"ping","nonce":7})"));
    EXPECT_EQ(pong["type"], "pong");
    EXPECT_EQ(pong["nonce"], 7);
    EXPECT_EQ(json::parse(api.onClientMessage(R"({"type":"launch"})"))["error"]["code"], "UNKNOWN_MESSAGE");
    EXPECT_EQ(json::parse(api.onClientMessage("garbage"))["error"]["code"], "INVALID_JSON");
}
