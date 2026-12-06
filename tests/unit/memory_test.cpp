#include <gtest/gtest.h>

#include "simulation/MemoryManager.hpp"

using namespace virtusim;

TEST(MemoryVirtualization, DecomposesAndTranslatesValidAddressWithTlbCaching) {
    MemoryManager mem;
    // VPN 0x02 -> GPFN 0x12 -> HPFN 0x104
    const auto first = mem.translate(1, 0x00002348ULL, MemoryAccessType::Read, 10);
    EXPECT_FALSE(first.tlbHit);
    EXPECT_FALSE(first.pageFault);
    EXPECT_EQ(first.vpn, 2u);
    EXPECT_EQ(first.offset, 0x348u);
    ASSERT_TRUE(first.gpfn.has_value());
    EXPECT_EQ(*first.gpfn, 0x12u);
    ASSERT_TRUE(first.gpa.has_value());
    EXPECT_EQ(*first.gpa, 0x00012348ULL);
    ASSERT_TRUE(first.hpfn.has_value());
    EXPECT_EQ(*first.hpfn, 0x104u);
    ASSERT_TRUE(first.hpa.has_value());
    EXPECT_EQ(*first.hpa, 0x00104348ULL);

    // Second access to same VPN with different offset must be a TLB HIT
    const auto second = mem.translate(1, 0x000029C0ULL, MemoryAccessType::Read, 11);
    EXPECT_TRUE(second.tlbHit);
    EXPECT_FALSE(second.pageFault);
    EXPECT_EQ(*second.hpa, 0x001049C0ULL);
    EXPECT_LT(second.latencyNs, first.latencyNs);

    EXPECT_EQ(mem.metrics().totalAccesses, 2u);
    EXPECT_EQ(mem.metrics().tlbHits, 1u);
    EXPECT_EQ(mem.metrics().tlbMisses, 1u);
    EXPECT_DOUBLE_EQ(mem.metrics().tlbHitRatio, 0.5);
}

TEST(MemoryVirtualization, EnforcesLruReplacementDeterministically) {
    MemoryConfig cfg;
    cfg.tlbCapacity = 3;
    MemoryManager mem(cfg);

    // Fill 3 slots with VPN 2, 3, 4
    mem.translate(1, 0x00002000ULL, MemoryAccessType::Read, 1);
    mem.translate(1, 0x00003000ULL, MemoryAccessType::Read, 2);
    mem.translate(1, 0x00004000ULL, MemoryAccessType::Read, 3);
    EXPECT_EQ(mem.tlb().occupancy(), 3u);

    // Touch VPN 2 so VPN 3 becomes Least Recently Used
    const auto hit2 = mem.translate(1, 0x00002100ULL, MemoryAccessType::Read, 4);
    EXPECT_TRUE(hit2.tlbHit);

    // Insert VPN 5 -> must evict VPN 3
    const auto ins5 = mem.translate(1, 0x00005000ULL, MemoryAccessType::Read, 5);
    EXPECT_FALSE(ins5.tlbHit);
    EXPECT_TRUE(ins5.evictedTlbEntry);
    ASSERT_TRUE(ins5.evictedVpn.has_value());
    EXPECT_EQ(*ins5.evictedVpn, 3u);
    EXPECT_EQ(mem.metrics().tlbEvictions, 1u);
}

TEST(MemoryVirtualization, DetectsGuestFaultsPermissionFaultsAndEptViolations) {
    MemoryManager mem;
    // VPN 9 is read-only: WRITE must fail with permission fault
    const auto permFault = mem.translate(1, 0x00009100ULL, MemoryAccessType::Write, 1);
    EXPECT_TRUE(permFault.pageFault);
    EXPECT_TRUE(permFault.permissionFault);
    EXPECT_FALSE(permFault.hpa.has_value());

    // VPN 10 has guestValid=false: READ must fail with GUEST_PAGE_NOT_PRESENT
    const auto notPresent = mem.translate(1, 0x0000A000ULL, MemoryAccessType::Read, 2);
    EXPECT_TRUE(notPresent.pageFault);
    EXPECT_FALSE(notPresent.permissionFault);
    EXPECT_EQ(notPresent.faultReason, "GUEST_PAGE_NOT_PRESENT");

    // VPN 11 has eptValid=false: READ must fail with EPT violation
    const auto eptFault = mem.translate(1, 0x0000B000ULL, MemoryAccessType::Read, 3);
    EXPECT_TRUE(eptFault.pageFault);
    EXPECT_TRUE(eptFault.eptViolation);

    EXPECT_EQ(mem.metrics().pageFaults, 3u);
    EXPECT_EQ(mem.metrics().permissionFaults, 1u);
    EXPECT_EQ(mem.metrics().eptViolations, 1u);
}

TEST(MemoryVirtualization, AllSevenExperimentsExecuteDeterministically) {
    MemoryManager mem;
    const std::vector<std::string> ids = {
        "basic_translation",
        "tlb_hit_vs_miss",
        "lru_replacement",
        "page_table_traversal",
        "page_fault_invalid",
        "access_patterns",
        "tlb_capacity_comparison",
    };
    for (const auto& id : ids) {
        const auto rep = mem.runExperiment(id, 20);
        EXPECT_EQ(rep.experimentId, id);
        EXPECT_FALSE(rep.title.empty());
        EXPECT_FALSE(rep.summary.empty());
        EXPECT_FALSE(rep.trace.empty()) << id;
    }
    const auto cmpRep = mem.runExperiment("tlb_capacity_comparison", 30);
    ASSERT_EQ(cmpRep.capacityComparison.size(), 4u);
    EXPECT_LT(cmpRep.capacityComparison.front().hitRatio, cmpRep.capacityComparison.back().hitRatio);
}

TEST(MemoryVirtualization, MapPageInvalidatesStaleTlbEntry) {
    MemoryManager mem;
    // VPN 2 defaults to Read+Write on both guest and EPT; populate TLB with a read hit.
    const auto first = mem.translate(1, 0x00002010ULL, MemoryAccessType::Read, 1);
    ASSERT_FALSE(first.pageFault);
    const auto cached = mem.translate(1, 0x00002020ULL, MemoryAccessType::Write, 2);
    ASSERT_TRUE(cached.tlbHit);
    ASSERT_FALSE(cached.permissionFault);

    // Remap VPN 2 as read-only -> must invalidate stale TLB entry immediately.
    mem.mapPage(1, 2, 0x12, 0x104, true, true, {true, false, false}, {true, true, true}, 3);
    const auto afterRemap = mem.translate(1, 0x00002030ULL, MemoryAccessType::Write, 4);
    EXPECT_FALSE(afterRemap.tlbHit);
    EXPECT_TRUE(afterRemap.permissionFault);
    EXPECT_TRUE(afterRemap.pageFault);
}
