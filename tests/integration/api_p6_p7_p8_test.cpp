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
    EXPECT_EQ(db.schemaVersion(), static_cast<int>(persistence::embeddedMigrations().back().version));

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

TEST_F(MilestoneFixture, CompareAlgorithmsHandlesDeletedVmAndHotpluggedVcpu) {
    engine.createHost({"h1", 16384, 4});
    const Id vm1Id = engine.createVm({"vm-drop", 1, 2, 1024, 2, 100, true}).id;
    const Id vm2Id = engine.createVm({"vm-keep", 1, 2, 1024, 3, 150, true}).id;
    const Id vcExtraId = engine.addVcpu(vm2Id, 1, 200).id;
    engine.configureVcpu(vcExtraId, 1, 200, std::vector<Id>{1, 2});

    // Run a workload on vm1 to completion, then delete vm1.
    engine.createWorkload({vm1Id, std::nullopt, "short-1", 2, std::nullopt, 1, 100});
    engine.step(4);
    engine.stopVm(vm1Id);
    engine.deleteVm(vm1Id);

    // Add workload on vm2 targeting the hot-plugged vCPU and compare all algorithms.
    engine.createWorkload({vm2Id, vcExtraId, "keep-job", 4, std::nullopt, 2, 150});
    auto cmp = api->compareAlgorithms(R"({"ticks":20,"quantumTicks":2,"saveToDb":false})");
    ASSERT_EQ(cmp.status, 200) << cmp.body.dump();
    EXPECT_TRUE(cmp.body["usedLiveTopology"].get<bool>());
    EXPECT_EQ(cmp.body["runs"].size(), 6u);
}

TEST_F(MilestoneFixture, MigrationResetRestoresActiveMigratingVmState) {
    engine.createHost({"h1", 16384, 4});
    engine.createHost({"h2", 16384, 4});
    const auto& vm = engine.createVm({"vm-mig", 1, 2, 1024, 1, 100, true});

    auto start = api->startMigration(
        R"({"vmId":1,"sourceHostId":1,"destHostId":2,"runToCompletion":false})");
    ASSERT_EQ(start.status, 200) << start.body.dump();
    EXPECT_EQ(engine.hypervisor().vm(vm.id).state, VmState::Migrating);

    auto rst = api->controlMigration(R"({"action":"reset"})");
    ASSERT_EQ(rst.status, 200) << rst.body.dump();
    EXPECT_EQ(rst.body["session"]["state"], "IDLE");
    EXPECT_NE(engine.hypervisor().vm(vm.id).state, VmState::Migrating);
    EXPECT_EQ(engine.hypervisor().vm(vm.id).state, VmState::Running);
}

TEST_F(MilestoneFixture, SecurityResetPreservesLiveVmsAndSyncsVcpuAndWorkloadQuotas) {
    engine.createHost({"h1", 16384, 4});
    const Id vmId = engine.createVm({"prod-vm", 1, 2, 2048, 2, 100, true}).id;
    auto findProdBoundary = [&]() -> const IsolationBoundary& {
        for (const auto& b : engine.security().boundaries()) {
            if (b.vmId == vmId) return b;
        }
        ADD_FAILURE() << "Boundary for VM " << vmId << " not found";
        return engine.security().boundaries().front();
    };

    // Set tight quota on prod-vm: maxVcpus=3, maxActiveWorkloads=2
    auto qRes = api->configureSecurityQuota(
        R"({"vmId":1,"maxVcpus":3,"maxRamMiB":4096,"maxCpuSharePct":80,"maxActiveWorkloads":2})");
    ASSERT_EQ(qRes.status, 200) << qRes.body.dump();

    // Hot-plug 1 vCPU -> succeeds & boundary reflects 3 vCPUs; 4th -> CapacityExceeded
    engine.addVcpu(vmId);
    EXPECT_EQ(findProdBoundary().allocatedVcpus, 3u);
    EXPECT_THROW(engine.addVcpu(vmId), SimError);

    // Create 2 workloads -> succeeds & boundary reflects 2 active; 3rd -> CapacityExceeded
    engine.createWorkload({vmId, std::nullopt, "w1", 2, std::nullopt, 1, 100});
    engine.createWorkload({vmId, std::nullopt, "w2", 2, std::nullopt, 1, 100});
    EXPECT_EQ(findProdBoundary().activeWorkloads, 2u);
    EXPECT_THROW(engine.createWorkload({vmId, std::nullopt, "w3", 2, std::nullopt, 1, 100}), SimError);

    // Step until workloads finish -> activeWorkloads returns to 0
    engine.step(5);
    EXPECT_EQ(findProdBoundary().activeWorkloads, 0u);

    // Resetting security policy keeps real boundary for prod-vm instead of fake vm-1/vm-2
    auto rst = api->configureSecurityPolicy(R"({"reset":true})");
    ASSERT_EQ(rst.status, 200) << rst.body.dump();
    ASSERT_EQ(engine.security().boundaries().size(), 1u);
    EXPECT_EQ(engine.security().boundaries()[0].vmId, vmId);
    EXPECT_EQ(engine.security().boundaries()[0].vmName, "prod-vm");
    EXPECT_EQ(engine.security().boundaries()[0].allocatedVcpus, 3u);
}

TEST_F(MilestoneFixture, UserWorkloadCrudExperimentRerunMemoryTraceAndSecurityBoundaryApi) {
    engine.createHost({"h1", 16384, 4});
    const Id vm1 = engine.createVm({"custom-vm", 1, 2, 2048, 1, 100, true}).id;
    ASSERT_EQ(vm1, 1u);

    auto w1Res = api->createWorkload(R"({"vmId":1,"name":"proc-alpha","burstTicks":6,"arrivalTick":0,"priority":8,"weight":100})");
    auto w2Res = api->createWorkload(R"({"vmId":1,"name":"proc-beta","burstTicks":4,"arrivalTick":1,"priority":3,"weight":200})");
    ASSERT_EQ(w1Res.status, 201);
    ASSERT_EQ(w2Res.status, 201);
    const Id w1Id = w1Res.body["workload"]["id"].get<Id>();
    const Id w2Id = w2Res.body["workload"]["id"].get<Id>();

    // Update pending workload w2 and remove w1, then add a second custom workload.
    auto upd = api->updateWorkload(w2Id, R"({"name":"proc-beta-edited","burstTicks":5,"arrivalTick":0,"priority":1,"weight":250})");
    ASSERT_EQ(upd.status, 200) << upd.body.dump();
    EXPECT_EQ(upd.body["workload"]["name"], "proc-beta-edited");
    EXPECT_EQ(upd.body["workload"]["burstTicks"], 5u);

    auto del = api->deleteWorkload(w1Id);
    ASSERT_EQ(del.status, 200) << del.body.dump();
    EXPECT_EQ(engine.workloads().all().size(), 1u);

    // Save current experiment at t=0, step later, then rerun with override without mutating live engine unless applyToLive=true.
    auto w3Res = api->createWorkload(R"({"vmId":1,"name":"proc-gamma","burstTicks":8,"arrivalTick":0,"priority":4,"weight":100})");
    ASSERT_EQ(w3Res.status, 201);
    auto saved = api->saveExperiment(R"({"name":"custom-base"})");
    ASSERT_EQ(saved.status, 201) << saved.body.dump();
    const std::int64_t savedId = saved.body["experiment"]["id"].get<std::int64_t>();

    // Compare algorithms with higherNumberHigherPriority & agingEnabled overrides.
    auto cmp = api->compareAlgorithms(R"({"ticks":20,"quantumTicks":2,"higherNumberHigherPriority":true,"agingEnabled":true,"agingIntervalTicks":3,"saveToDb":false})");
    ASSERT_EQ(cmp.status, 200) << cmp.body.dump();
    EXPECT_EQ(cmp.body["runs"].size(), 6u);

    // Isolated rerun using RoundRobin on saved custom-base (live tick must stay 0!)
    auto rerunIso = api->rerunExperiment(savedId, R"({"algorithm":"RoundRobin","quantumTicks":2,"ticks":16,"applyToLive":false,"saveToDb":true})");
    ASSERT_EQ(rerunIso.status, 200) << rerunIso.body.dump();
    EXPECT_FALSE(rerunIso.body["appliedToLive"].get<bool>());
    EXPECT_EQ(engine.clock().tick(), 0u);
    EXPECT_EQ(rerunIso.body["scheduler"], "RoundRobin");
    EXPECT_EQ(rerunIso.body["metrics"]["completedWorkloads"], 2u);

    // Rerun same config -> deterministic digest match!
    auto rerunIso2 = api->rerunExperiment(savedId, R"({"algorithm":"RoundRobin","quantumTicks":2,"ticks":16,"applyToLive":false,"saveToDb":false})");
    ASSERT_EQ(rerunIso2.status, 200);
    EXPECT_EQ(rerunIso.body["digest"], rerunIso2.body["digest"]);

    // Independent EPT permission denial + batch memory trace API
    auto mapRes = api->mapMemoryPage(R"({"vmId":1,"vpn":5,"gpfn":21,"hpfn":261,"guestValid":true,"eptValid":true,"read":true,"write":true,"execute":false,"eptRead":true,"eptWrite":false,"eptExecute":false})");
    ASSERT_EQ(mapRes.status, 200) << mapRes.body.dump();
    auto traceRes = api->runMemoryTrace(R"({"vmId":1,"accesses":[{"gva":20480,"accessType":"READ"},{"gva":20480,"accessType":"WRITE"}]})");
    ASSERT_EQ(traceRes.status, 200) << traceRes.body.dump();
    ASSERT_EQ(traceRes.body["trace"].size(), 2u);
    EXPECT_FALSE(traceRes.body["trace"][0]["pageFault"].get<bool>());
    EXPECT_TRUE(traceRes.body["trace"][1]["eptViolation"].get<bool>());

    // Security boundary customization enforces updated HPA bounds
    auto bndRes = api->configureSecurityBoundary(R"({"vmId":1,"securityDomainId":305,"hpaStartFrame":4096,"hpaEndFrame":4351,"isolated":true})");
    ASSERT_EQ(bndRes.status, 200) << bndRes.body.dump();
    EXPECT_EQ(bndRes.body["boundary"]["securityDomainId"], 305u);
    auto outOfRange = api->evaluateSecurityAccess(R"({"sourceVmId":1,"resourceType":"MEMORY","requestedValue":260,"operation":"READ"})");
    ASSERT_EQ(outOfRange.status, 200);
    EXPECT_FALSE(outOfRange.body["result"]["allowed"].get<bool>());

    // Running workloads cannot be deleted or cleared
    engine.step(1);
    EXPECT_EQ(api->clearWorkloads().status, 409);

    // Clear unstarted queue cleanly on fresh engine state
    api->reset(R"({"seed":42})");
    engine.createHost({"h1", 16384, 4});
    engine.createVm({"custom-vm", 1, 2, 2048, 1, 100, true});
    engine.createWorkload({1, std::nullopt, "temp-job", 4, 0, 1, 100});
    auto clr = api->clearWorkloads();
    ASSERT_EQ(clr.status, 200);
    EXPECT_EQ(clr.body["clearedCount"], 1u);
    EXPECT_EQ(engine.workloads().all().size(), 0u);

    // Network reset restores default switches
    auto netReset = api->resetNetwork();
    ASSERT_EQ(netReset.status, 200);
    EXPECT_EQ(netReset.body["network"]["switches"].size(), 2u);
}
