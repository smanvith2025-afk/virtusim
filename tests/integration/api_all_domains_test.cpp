#include <gtest/gtest.h>

#include <nlohmann/json.hpp>

#include "api/ApiController.hpp"
#include "simulation/Capabilities.hpp"

using namespace virtusim;
using nlohmann::json;

TEST(ApiAllDomainsIntegration, EndToEndElevenDomainsAndSchemaV4) {
    persistence::Database db(":memory:");
    EXPECT_EQ(db.migrate(), static_cast<int>(persistence::embeddedMigrations().size()));
    EXPECT_GE(db.schemaVersion(), 4);
    EXPECT_EQ(db.schemaVersion(), persistence::embeddedMigrations().back().version);

    SimulationEngine engine;
    api::ServerInfo info;
    info.version = "0.2.0";
    info.schemaVersion = db.schemaVersion();
    info.databasePath = ":memory:";
    api::ApiController ctrl(engine, info, &db);

    // 1. Capabilities check
    auto health = ctrl.health();
    ASSERT_EQ(health.status, 200);
    EXPECT_EQ(health.body["modules"].size(), kModules.size());

    // 2. Host & Hypervisor + CPU Virt modes + VMs + Snapshots + Scheduling
    ASSERT_EQ(ctrl.createHost(R"({"name":"node-a","ramMiB":16384,"cores":4})").status, 201);
    ASSERT_EQ(ctrl.createHost(R"({"name":"node-b","ramMiB":16384,"cores":4})").status, 201);
    ASSERT_EQ(ctrl.configureCpuHypervisor(R"({"hypervisorType":"type1","mode":"hardware_assisted","instruction":"CPUID"})").status, 200);

    auto vm1 = ctrl.createVm(R"({"name":"core-app","hostId":1,"vcpus":2,"ramMiB":2048,"startImmediately":true})");
    ASSERT_EQ(vm1.status, 201);
    const Id vm1Id = vm1.body["vm"]["id"].get<Id>();

    ASSERT_EQ(ctrl.snapshotVm(vm1Id, R"({"label":"baseline"})").status, 201);
    ASSERT_EQ(ctrl.configureScheduler(R"({"algorithm":"SRTF","agingEnabled":true})").status, 200);
    ASSERT_EQ(ctrl.createWorkload(R"({"vmId":1,"name":"compute-job","burstTicks":6,"priority":2})").status, 201);
    ASSERT_EQ(ctrl.step(R"({"ticks":8})").status, 200);

    // 3. Memory + Huge Pages + Paging
    ASSERT_EQ(ctrl.configureMemory(R"({"pageSizeBytes":2097152,"hugePagesEnabled":true,"tlbCapacity":8})").status, 200);
    ASSERT_EQ(ctrl.translateAddress(R"({"vmId":1,"gva":8192,"accessType":"READ"})").status, 200);
    ASSERT_EQ(ctrl.comparePagingAlgorithms(R"({"vmId":1,"sequence":[1,2,3,4,1,2,5,1,2,3,4,5]})").status, 200);
    ASSERT_EQ(ctrl.runKsmScan().status, 200);

    // 4. Storage & Network
    ASSERT_EQ(ctrl.submitStorageIo(R"({"diskId":1,"write":true,"sizeKiB":16,"batchOps":4})").status, 200);
    ASSERT_EQ(ctrl.createStorageSnapshot(R"({"diskId":1,"label":"pre-mig"})").status, 201);
    ASSERT_EQ(ctrl.sendNetworkPacket(R"({"sourceNicId":1,"destNicId":2,"packetBytes":1500,"burstCount":4})").status, 200);

    // 5. Cross-domain Migration + Recommend + Security storage/network probe
    auto rec = ctrl.recommendMigration(vm1Id);
    ASSERT_EQ(rec.status, 200);
    ASSERT_EQ(rec.body["candidates"].size(), 1u);

    auto mig = ctrl.startMigration(R"({"vmId":1,"sourceHostId":1,"destHostId":2,"mode":"POST_COPY","runToCompletion":true})");
    ASSERT_EQ(mig.status, 200);
    EXPECT_EQ(mig.body["session"]["state"], "COMPLETED");

    auto secDeny = ctrl.evaluateSecurityAccess(
        R"({"sourceVmId":1,"targetVmId":2,"resourceType":"STORAGE_ACCESS","requestedValue":1,"operation":"RAW_DISK_READ"})");
    ASSERT_EQ(secDeny.status, 200);
    EXPECT_FALSE(secDeny.body["result"]["allowed"].get<bool>());

    // 6. Multi-algorithm compare (6 algorithms including SRTF)
    auto cmp = ctrl.compareAlgorithms(R"({"ticks":20,"saveToDb":true})");
    ASSERT_EQ(cmp.status, 200);
    EXPECT_EQ(cmp.body["runs"].size(), 6u);

    // 7. Snapshot contains all domain trees
    auto snap = ctrl.state();
    ASSERT_EQ(snap.status, 200);
    EXPECT_TRUE(snap.body.contains("cpuVirt"));
    EXPECT_TRUE(snap.body.contains("memory"));
    EXPECT_TRUE(snap.body.contains("paging"));
    EXPECT_TRUE(snap.body.contains("migration"));
    EXPECT_TRUE(snap.body.contains("storage"));
    EXPECT_TRUE(snap.body.contains("network"));
    EXPECT_TRUE(snap.body.contains("security"));
}
