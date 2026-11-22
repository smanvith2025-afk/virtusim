#include <gtest/gtest.h>

#include <nlohmann/json.hpp>

#include "api/ApiController.hpp"

using namespace virtusim;
using nlohmann::json;

TEST(ApiStep2, FullLifecycleSchedulersComparisonAndPersistence) {
    SimulationEngine engine;
    persistence::Database db(":memory:");
    db.migrate();
    api::ServerInfo info;
    info.schemaVersion = db.schemaVersion();
    info.databasePath = ":memory:";
    api::ApiController ctrl(engine, info, &db);

    // 1. Load preset scenario
    auto preset = ctrl.loadPreset(R"({"preset":"default-lab","seed":42})");
    ASSERT_EQ(preset.status, 200) << preset.body.dump();
    EXPECT_EQ(preset.body["state"]["hosts"].size(), 2u);
    EXPECT_EQ(preset.body["state"]["vms"].size(), 5u);

    // 2. Configure RoundRobin scheduler with overhead
    auto sched = ctrl.configureScheduler(
        R"({"algorithm":"RoundRobin","quantumTicks":2,"contextSwitchOverheadTicks":1})");
    ASSERT_EQ(sched.status, 200) << sched.body.dump();
    EXPECT_EQ(sched.body["schedulerConfig"]["algorithm"], "RoundRobin");

    // 3. Simulation start / step / pause / resume
    EXPECT_EQ(ctrl.simulationControl(R"({"action":"start"})").status, 200);
    auto stepRes = ctrl.step(R"({"ticks":15})");
    ASSERT_EQ(stepRes.status, 200);
    EXPECT_EQ(ctrl.simulationControl(R"({"action":"pause"})").status, 200);
    EXPECT_EQ(ctrl.simulationControl(R"({"action":"resume"})").status, 200);

    // 4. Inspect timeline & metrics endpoints
    auto tl = ctrl.timeline();
    ASSERT_EQ(tl.status, 200);
    EXPECT_FALSE(tl.body["timeline"].empty());

    auto met = ctrl.metrics();
    ASSERT_EQ(met.status, 200);
    EXPECT_GT(met.body["totalUtilizationPct"].get<double>(), 0.0);

    // 5. Save, list, get, and delete experiment in SQLite
    auto saved = ctrl.saveExperiment(R"({"name":"rr-run-1"})");
    ASSERT_EQ(saved.status, 201) << saved.body.dump();
    const auto expId = saved.body["experiment"]["id"].get<std::int64_t>();
    EXPECT_GT(expId, 0);

    auto listed = ctrl.listExperiments();
    ASSERT_EQ(listed.status, 200);
    EXPECT_EQ(listed.body["experiments"].size(), 1u);

    auto loaded = ctrl.getExperiment(expId);
    ASSERT_EQ(loaded.status, 200);
    EXPECT_EQ(loaded.body["experiment"]["name"], "rr-run-1");

    // 6. Compare all 5 algorithms side by side with identical seed & workloads
    auto cmp = ctrl.compareAlgorithms(R"({"ticks":30,"quantumTicks":2,"saveToDb":true,"namePrefix":"bench"})");
    ASSERT_EQ(cmp.status, 200) << cmp.body.dump();
    ASSERT_EQ(cmp.body["runs"].size(), 5u);

    // Verify re-running compareAlgorithms produces identical digests per algorithm
    auto cmp2 = ctrl.compareAlgorithms(R"({"ticks":30,"quantumTicks":2,"saveToDb":false})");
    ASSERT_EQ(cmp2.status, 200);
    for (std::size_t i = 0; i < 5; ++i) {
        EXPECT_EQ(cmp.body["runs"][i]["digest"], cmp2.body["runs"][i]["digest"]);
    }

    EXPECT_EQ(ctrl.deleteExperiment(expId).status, 200);
    EXPECT_EQ(ctrl.getExperiment(expId).status, 404);
}
