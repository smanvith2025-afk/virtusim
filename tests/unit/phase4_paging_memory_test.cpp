#include <gtest/gtest.h>

#include <nlohmann/json.hpp>
#include <vector>

#include "api/ApiController.hpp"
#include "simulation/SimulationEngine.hpp"

using namespace virtusim;
using namespace virtusim::api;

TEST(Phase4PagingMemoryTest, CompareAlgorithmsOptBeatsOrMatchesFifoAndDetectsThrashing) {
    SimulationEngine engine;
    PagingConfig cfg;
    cfg.frameCount = 4;
    cfg.workingSetWindow = 4;
    engine.paging().configure(cfg, 0);
    engine.paging().setVmQuota(1, 3, 0);

    const std::vector<std::uint64_t> seq = {1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5};
    const PagingComparisonReport rep = engine.paging().compareAlgorithms(1, seq, 1);

    ASSERT_EQ(rep.runs.size(), 4u);
    EXPECT_EQ(rep.runs[0].algorithm, "FIFO");
    EXPECT_EQ(rep.runs[1].algorithm, "LRU");
    EXPECT_EQ(rep.runs[2].algorithm, "OPT");
    EXPECT_EQ(rep.runs[3].algorithm, "CLOCK");

    const std::uint64_t optFaults = rep.runs[2].pageFaults;
    EXPECT_LE(optFaults, rep.runs[0].pageFaults);
    EXPECT_LE(optFaults, rep.runs[1].pageFaults);
    EXPECT_LE(optFaults, rep.runs[3].pageFaults);

    // Accessing 4 unique pages when effective limit is 3 triggers thrashing detection
    const auto trace = engine.paging().runTrace(1, {10, 11, 12, 13}, false, 2);
    ASSERT_FALSE(trace.empty());
    EXPECT_TRUE(engine.paging().metrics().thrashingDetected);
}

TEST(Phase4PagingMemoryTest, KsmDeduplicationAndCowBreakWithTlbShootdown) {
    SimulationEngine engine;
    // Seeded frames have matching hashes on (VM1 VPN 0 == VM2 VPN 0) and (VM1 VPN 1 == VM2 VPN 1)
    const KsmScanResult scan = engine.paging().runKsmScan(1);
    EXPECT_EQ(scan.duplicateGroupsFound, 2u);
    EXPECT_EQ(scan.framesReclaimed, 2u);
    EXPECT_EQ(engine.paging().metrics().sharedFrames, 2u);

    // Pre-populate TLB entry for VM1 VPN 0 so CoW break triggers a real TLB shootdown
    engine.memory().translate(1, 0x00000100ULL, MemoryAccessType::Read, 2);
    const std::uint64_t shootdownsBefore = engine.memory().metrics().tlbShootdowns;

    // Write to VM1 VPN 0 -> must trigger CoW copy-on-write break & TLB shootdown
    const PagingStepRecord step = engine.paging().accessPage(1, 0, true, 3);
    EXPECT_TRUE(step.cowBreak);
    EXPECT_EQ(step.action, "COW_COPY_ON_WRITE");
    EXPECT_GT(engine.memory().metrics().tlbShootdowns, shootdownsBefore);
    EXPECT_EQ(engine.paging().metrics().cowFaults, 1u);
}

TEST(Phase4PagingMemoryTest, BallooningReclaimsFramesAndTracksSwap) {
    SimulationEngine engine;
    engine.paging().setVmQuota(1, 6, 0);
    engine.paging().runTrace(1, {20, 21, 22, 23, 24}, true, 1);

    const auto qBefore = engine.paging().adjustBalloon(1, 3, 2);  // effectiveLimit = 6 - 3 = 3
    EXPECT_EQ(qBefore.effectiveLimit(), 3u);
    EXPECT_LE(qBefore.residentFrames, 3u);
    EXPECT_GT(engine.paging().metrics().balloonReclaimedFrames, 0u);
    EXPECT_FALSE(engine.paging().swapSlots().empty());
}

TEST(Phase4PagingMemoryTest, CloneVmSeedsCowPagesAndDeleteReleasesFrames) {
    SimulationEngine engine;
    CreateHostRequest hReq;
    hReq.name = "host-a";
    hReq.ramMiB = 8192;
    hReq.cores = 2;
    engine.createHost(hReq);

    CreateVmRequest vReq;
    vReq.name = "src-vm";
    vReq.hostId = 1;
    vReq.vcpus = 1;
    vReq.ramMiB = 512;
    const Id srcId = engine.createVm(vReq).id;
    engine.paging().accessPage(srcId, 30, false, 1);

    const Id cloneId = engine.cloneVm(srcId, "clone-vm").id;
    EXPECT_GT(engine.paging().metrics().sharedFrames, 0u);

    engine.deleteVm(cloneId);
    for (const auto& q : engine.paging().quotas()) {
        EXPECT_NE(q.vmId, cloneId);
    }
}

TEST(Phase4PagingMemoryTest, HugePagesExperimentAndPagingApiRoundTrip) {
    SimulationEngine engine;
    const auto rep = engine.memory().runExperiment("huge_pages_vs_4kb", 1);
    ASSERT_EQ(rep.capacityComparison.size(), 2u);
    EXPECT_GT(rep.capacityComparison[1].hitRatio, rep.capacityComparison[0].hitRatio);
    EXPECT_TRUE(rep.configUsed.hugePagesEnabled);

    ServerInfo info;
    info.databasePath = ":memory:";
    ApiController ctrl(engine, info);
    const auto cfgRes = ctrl.configurePaging(R"({"algorithm":"CLOCK","frameCount":8,"pageSizeKiB":16})");
    EXPECT_EQ(cfgRes.status, 200);
    EXPECT_EQ(cfgRes.body["paging"]["config"]["pageSizeKiB"].get<int>(), 16);
    EXPECT_GT(cfgRes.body["paging"]["metrics"]["internalFragmentationPct"].get<double>(), 70.0);

    const auto cmpRes = ctrl.comparePagingAlgorithms(R"({"vmId":1,"sequence":[1,2,3,4,1,2,5]})");
    EXPECT_EQ(cmpRes.status, 200);
    EXPECT_EQ(cmpRes.body["report"]["runs"].size(), 4u);

    const auto ksmRes = ctrl.runKsmScan();
    EXPECT_EQ(ksmRes.status, 200);
    EXPECT_GE(ksmRes.body["ksmResult"]["framesReclaimed"].get<int>(), 2);
}
