#include <gtest/gtest.h>

#include "api/ApiController.hpp"
#include "simulation/SimulationEngine.hpp"

using namespace virtusim;
using namespace virtusim::api;

TEST(Phase5MigrationStorageNetworkTest, MigrationModesAndCrossDomainActivationSync) {
    SimulationEngine engine;
    CreateHostRequest h1, h2;
    h1.name = "host-1";
    h1.ramMiB = 16384;
    h1.cores = 4;
    h2.name = "host-2";
    h2.ramMiB = 16384;
    h2.cores = 4;
    engine.createHost(h1);
    engine.createHost(h2);

    CreateVmRequest vr;
    vr.name = "app-vm";
    vr.hostId = 1;
    vr.vcpus = 2;
    vr.ramMiB = 2048;
    const Id vmId = engine.createVm(vr).id;

    // Warm TLB entry for VM so migration triggers observable TLB shootdown
    engine.memory().translate(vmId, 0x00002348ULL, MemoryAccessType::Read, 1);
    const std::uint64_t shootBefore = engine.memory().metrics().tlbShootdowns;

    // Recommender should suggest host 2 as eligible
    const auto recs = engine.migration().recommendDestination(vmId, engine.hosts(), engine.hypervisor());
    ASSERT_EQ(recs.size(), 1u);
    EXPECT_EQ(recs[0].hostId, 2u);
    EXPECT_TRUE(recs[0].eligible);

    // Run POST_COPY migration to completion
    MigrationConfig mCfg;
    mCfg.vmId = vmId;
    mCfg.sourceHostId = 1;
    mCfg.destHostId = 2;
    mCfg.mode = MigrationMode::PostCopy;
    const MigrationSession& sess = engine.startMigration(mCfg, true);
    EXPECT_EQ(sess.state, MigrationState::Completed);
    EXPECT_EQ(engine.hypervisor().vm(vmId).hostId, 2u);

    // Verify cross-domain sync: Security boundary hostId=2, Memory TLB shootdown, Storage/Network hostId=2
    bool boundarySynced = false;
    for (const auto& b : engine.security().boundaries()) {
        if (b.vmId == vmId) {
            boundarySynced = (b.hostId == 2u);
            break;
        }
    }
    EXPECT_TRUE(boundarySynced);
    EXPECT_GT(engine.memory().metrics().tlbShootdowns, shootBefore);
    for (const auto& d : engine.storage().disks()) {
        if (d.vmId == vmId) EXPECT_EQ(d.hostId, 2u);
    }
    for (const auto& n : engine.network().vnics()) {
        if (n.vmId == vmId) EXPECT_EQ(n.hostId, 2u);
    }
}

TEST(Phase5MigrationStorageNetworkTest, ColdWarmPostCopyDowntimeComparison) {
    auto runMode = [](MigrationMode mode) {
        SimulationEngine eng;
        CreateHostRequest h1, h2;
        h1.name = "h1";
        h1.ramMiB = 8192;
        h1.cores = 2;
        h2.name = "h2";
        h2.ramMiB = 8192;
        h2.cores = 2;
        eng.createHost(h1);
        eng.createHost(h2);
        CreateVmRequest vr;
        vr.name = "vm-mode";
        vr.hostId = 1;
        vr.vcpus = 1;
        vr.ramMiB = 1024;
        const Id vmId = eng.createVm(vr).id;

        MigrationConfig cfg;
        cfg.vmId = vmId;
        cfg.sourceHostId = 1;
        cfg.destHostId = 2;
        cfg.mode = mode;
        cfg.bandwidthMiBPerSec = 512.0;
        cfg.dirtyPageRateMiBPerSec = 64.0;
        return eng.startMigration(cfg, true).metrics.downtimeMs;
    };

    const double coldDown = runMode(MigrationMode::Cold);
    const double liveDown = runMode(MigrationMode::LivePreCopy);
    const double postDown = runMode(MigrationMode::PostCopy);
    EXPECT_GT(coldDown, liveDown);
    EXPECT_GT(liveDown, postDown);
}

TEST(Phase5MigrationStorageNetworkTest, StorageCapacityInvariantsIoPathsAndSnapshots) {
    StorageManager sm;
    sm.configurePool(200, 0);  // 200 GiB total (seeded uses 18 + 64 = 82 GiB -> 118 GiB free)

    CreateDiskRequest tooBig;
    tooBig.name = "huge-thick";
    tooBig.vmId = 1;
    tooBig.hostId = 1;
    tooBig.provisioning = DiskProvisioningMode::Thick;
    tooBig.virtualSizeGiB = 150;
    EXPECT_THROW(sm.createDisk(tooBig, 1), SimError);

    const StorageIoRecord virtioIo = sm.submitIo(1, false, 16, 2, 1);  // Disk 1 = Virtio
    const StorageIoRecord ideIo = sm.submitIo(2, false, 16, 2, 1);     // Disk 2 = Emulated IDE
    EXPECT_GT(virtioIo.iops, ideIo.iops);
    EXPECT_LT(virtioIo.latencyUs, ideIo.latencyUs);
    EXPECT_LT(virtioIo.vmExitsTriggered, ideIo.vmExitsTriggered);

    const Id s1Id = sm.createSnapshot(1, "pre-upgrade", 3).id;
    const auto& s2 = sm.createSnapshot(1, "post-patch", 4);
    EXPECT_EQ(s2.parentSnapshotId, s1Id);
    EXPECT_EQ(sm.disks()[0].snapshotCount, 2u);
}

TEST(Phase5MigrationStorageNetworkTest, NetworkSwitchIntegrityVlanIsolationAndApiRoutes) {
    SimulationEngine engine;
    NetworkManager& nm = engine.network();

    AttachVnicRequest badNic{"bad-nic", 1, 1, 999, 10, false};
    EXPECT_THROW(nm.attachVnic(badNic, 1), SimError);
    EXPECT_THROW(nm.deleteSwitch(1), SimError);  // Has attached vNICs

    // Same VLAN 10 -> delivered
    const PacketTraceRecord okPkt = nm.sendPacket(1, 2, 1500, 2, 1);
    EXPECT_TRUE(okPkt.delivered);
    EXPECT_GE(okPkt.hops.size(), 3u);

    // Different VLAN 10 vs 20 -> dropped
    const PacketTraceRecord isoPkt = nm.sendPacket(1, 3, 1500, 3, 1);
    EXPECT_FALSE(isoPkt.delivered);
    EXPECT_EQ(isoPkt.dropReason, "VLAN_ISOLATION_MISMATCH");

    ServerInfo info;
    info.databasePath = ":memory:";
    ApiController ctrl(engine, info);
    EXPECT_EQ(ctrl.storageState().status, 200);
    EXPECT_EQ(ctrl.networkState().status, 200);
    EXPECT_EQ(ctrl.submitStorageIo(R"({"diskId":1,"write":true,"sizeKiB":8})").status, 200);
    EXPECT_EQ(ctrl.sendNetworkPacket(R"({"sourceNicId":1,"destNicId":2,"packetBytes":1500})").status, 200);
}

TEST(Phase5MigrationStorageNetworkTest, DestinationSwitchVlanIsolationAndBurstDropCount) {
    NetworkManager nm;
    // Create non-VLAN source switch and VLAN-isolated destination switch on Host 1.
    const auto& srcSw = nm.createSwitch({"sw-open", 1, SwitchForwardingMode::LinuxBridge,
                                         NetworkPathMode::Bridged, false, 10000.0},
                                        1);
    const auto& dstSw = nm.createSwitch({"sw-strict", 1, SwitchForwardingMode::OpenVSwitch,
                                         NetworkPathMode::Bridged, true, 10000.0},
                                        2);
    const auto& nSrc = nm.attachVnic({"eth-open", 1, 1, srcSw.id, 10, false}, 3);
    const auto& nDst = nm.attachVnic({"eth-strict", 2, 1, dstSw.id, 20, false}, 4);

    const std::uint64_t beforeDropped = nSrc.droppedPackets;
    const PacketTraceRecord dropped = nm.sendPacket(nSrc.id, nDst.id, 1500, 5, 5);
    EXPECT_FALSE(dropped.delivered);
    EXPECT_EQ(dropped.dropReason, "VLAN_ISOLATION_MISMATCH");

    auto it = std::find_if(nm.vnics().begin(), nm.vnics().end(),
                           [&](const VirtualNic& v) { return v.id == nSrc.id; });
    ASSERT_NE(it, nm.vnics().end());
    EXPECT_EQ(it->droppedPackets, beforeDropped + 5u);
}

TEST(Phase5MigrationStorageNetworkTest, StorageMixedReadWriteSequentialAndNetworkLatencyLoss) {
    StorageManager sm;
    const StorageIoRecord rnd = sm.submitIo(1, false, 16, 1, 10, std::nullopt, false);
    const StorageIoRecord mixedSeq = sm.submitIo(1, false, 16, 2, 10, 70u, true);
    EXPECT_LT(mixedSeq.latencyUs, rnd.latencyUs);
    EXPECT_GT(mixedSeq.iops, rnd.iops);
    EXPECT_EQ(sm.metrics().totalReadOps, 10u + 7u);
    EXPECT_EQ(sm.metrics().totalWriteOps, 3u);

    NetworkManager nm;
    nm.configureSwitch(1, SwitchForwardingMode::OpenVSwitch, NetworkPathMode::Bridged, true, 10000.0, 1, 250.0, 25.0);
    const PacketTraceRecord partial = nm.sendPacket(1, 2, 1500, 2, 16);
    EXPECT_TRUE(partial.delivered);
    EXPECT_GE(partial.latencyUs, 260.0);
    EXPECT_EQ(nm.metrics().deliveredPackets, 12u);
    EXPECT_EQ(nm.metrics().droppedPackets, 4u);

    nm.configureSwitch(1, SwitchForwardingMode::OpenVSwitch, NetworkPathMode::Bridged, true, 10000.0, 3, 50.0, 100.0);
    const PacketTraceRecord fullDrop = nm.sendPacket(1, 2, 1500, 4, 8);
    EXPECT_FALSE(fullDrop.delivered);
    EXPECT_EQ(fullDrop.dropReason, "SIMULATED_PACKET_LOSS");
    EXPECT_EQ(nm.metrics().droppedPackets, 12u);
}
