#include <gtest/gtest.h>

#include <nlohmann/json.hpp>

#include "api/ApiController.hpp"

using namespace virtusim;
using nlohmann::json;

namespace {
struct MilestoneFixture : ::testing::Test {
    persistence::Database db{":memory:"};
    SimulationEngine engine;
    std::unique_ptr<api::ApiController> api;

    void SetUp() override {
        db.migrate();
        api::ServerInfo info;
        info.schemaVersion = db.schemaVersion();
        info.databasePath = ":memory:";
        api = std::make_unique<api::ApiController>(engine, info, &db);
    }
};
}  // namespace

TEST_F(MilestoneFixture, MemoryApiEndpointsAndPersistence) {
    EXPECT_EQ(db.schemaVersion(), 3);

    auto st = api->memoryState();
    ASSERT_EQ(st.status, 200);
    EXPECT_EQ(st.body["tlb"]["capacity"], 8);

    auto tr = api->translateAddress(R"({"vmId":1,"gva":9032,"accessType":"READ"})");
    ASSERT_EQ(tr.status, 200) << tr.body.dump();
    EXPECT_FALSE(tr.body["translation"]["tlbHit"].get<bool>());
    EXPECT_FALSE(tr.body["translation"]["pageFault"].get<bool>());

    auto trHit = api->translateAddress(R"({"vmId":1,"gva":9100,"accessType":"READ"})");
    ASSERT_EQ(trHit.status, 200);
    EXPECT_TRUE(trHit.body["translation"]["tlbHit"].get<bool>());

    auto exp = api->runMemoryExperiment(R"({"experimentId":"lru_replacement","saveToDb":true})");
    ASSERT_EQ(exp.status, 200) << exp.body.dump();
    EXPECT_EQ(exp.body["report"]["experimentId"], "lru_replacement");
    EXPECT_EQ(db.listMemoryExperiments().size(), 1u);

    auto fl = api->flushTlb(R"({"vmId":1})");
    ASSERT_EQ(fl.status, 200);
    EXPECT_GT(fl.body["flushedEntries"].get<int>(), 0);
}

TEST_F(MilestoneFixture, MigrationApiEndpointsAndPersistence) {
    auto start = api->startMigration(
        R"({"vmId":1,"bandwidthMiBPerSec":1024,"dirtyPageRateMiBPerSec":128,"maxPrecopyIterations":3,"runToCompletion":true})");
    ASSERT_EQ(start.status, 200) << start.body.dump();
    EXPECT_EQ(start.body["session"]["state"], "COMPLETED");
    EXPECT_EQ(db.listMigrationSessions().size(), 1u);

    // Step-by-step migration from host 2 back to host 1
    auto stepStart = api->startMigration(
        R"({"vmId":1,"sourceHostId":2,"destHostId":1,"runToCompletion":false})");
    ASSERT_EQ(stepStart.status, 200) << stepStart.body.dump();
    EXPECT_EQ(stepStart.body["session"]["state"], "PREPARING");

    auto step1 = api->stepMigration(R"({"steps":2})");
    ASSERT_EQ(step1.status, 200);
    EXPECT_EQ(step1.body["session"]["state"], "ITERATIVE_PRECOPY");

    auto cancel = api->controlMigration(R"({"action":"cancel"})");
    ASSERT_EQ(cancel.status, 200);
    EXPECT_EQ(cancel.body["session"]["state"], "CANCELLED");
}

TEST_F(MilestoneFixture, SecurityApiEndpointsAndPersistence) {
    auto denied = api->evaluateSecurityAccess(
        R"({"sourceVmId":1,"targetVmId":2,"resourceType":"MEMORY","requestedValue":520,"operation":"READ_CROSS_VM"})");
    ASSERT_EQ(denied.status, 200) << denied.body.dump();
    EXPECT_FALSE(denied.body["result"]["allowed"].get<bool>());
    EXPECT_EQ(denied.body["result"]["eventType"], "SECURITY_VIOLATION");

    auto quota = api->configureSecurityQuota(
        R"({"vmId":1,"maxVcpus":4,"maxRamMiB":4096,"maxCpuSharePct":60,"maxActiveWorkloads":8})");
    ASSERT_EQ(quota.status, 200) << quota.body.dump();
    EXPECT_EQ(quota.body["quota"]["maxVcpus"], 4);

    auto exp = api->runSecurityExperiment(R"({"experimentId":"cross_vm_memory_attempt","saveToDb":true})");
    ASSERT_EQ(exp.status, 200) << exp.body.dump();
    EXPECT_EQ(exp.body["report"]["experimentId"], "cross_vm_memory_attempt");

    auto audit = api->securityAuditLog();
    ASSERT_EQ(audit.status, 200);
    EXPECT_GT(audit.body["auditLog"].size(), 4u);
    EXPECT_GT(db.listSecurityAuditEvents().size(), 4u);
}
