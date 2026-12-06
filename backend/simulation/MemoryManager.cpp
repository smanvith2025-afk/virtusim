#include "simulation/MemoryManager.hpp"

#include <algorithm>
#include <iomanip>
#include <sstream>

namespace virtusim {

namespace {

std::string toHex(std::uint64_t val, int width = 8) {
    std::ostringstream oss;
    oss << "0x" << std::uppercase << std::hex << std::setw(width) << std::setfill('0') << val;
    return oss.str();
}

std::uint32_t computeOffsetBits(std::uint64_t pageSizeBytes) {
    if (pageSizeBytes == 4096) return 12;
    if (pageSizeBytes == 16384) return 14;
    if (pageSizeBytes == 65536) return 16;
    if (pageSizeBytes == 2097152) return 21;
    throw SimError(ErrorCode::InvalidArgument,
                   "pageSizeBytes must be 4096 (4 KiB), 16384 (16 KiB), 65536 (64 KiB), or 2097152 (2 MiB)");
}

void validateMemoryConfig(const MemoryConfig& cfg) {
    if (cfg.addressBits < 16 || cfg.addressBits > 48)
        throw SimError(ErrorCode::InvalidArgument, "addressBits must be in [16, 48]");
    const std::uint32_t offBits = computeOffsetBits(cfg.pageSizeBytes);
    if (cfg.addressBits <= offBits + cfg.pageTableLevels)
        throw SimError(ErrorCode::InvalidArgument, "addressBits is too small for pageSizeBytes and pageTableLevels");
    if (cfg.pageTableLevels < 1 || cfg.pageTableLevels > 4)
        throw SimError(ErrorCode::InvalidArgument, "pageTableLevels must be in [1, 4]");
    if (cfg.tlbCapacity < 1 || cfg.tlbCapacity > 64)
        throw SimError(ErrorCode::InvalidArgument, "tlbCapacity must be in [1, 64]");
}

}  // namespace

const char* toString(MemoryAccessType t) noexcept {
    switch (t) {
        case MemoryAccessType::Read: return "READ";
        case MemoryAccessType::Write: return "WRITE";
        case MemoryAccessType::Execute: return "EXECUTE";
    }
    return "READ";
}

MemoryAccessType parseMemoryAccessType(const std::string& s) {
    if (s == "READ" || s == "read" || s == "R" || s == "r") return MemoryAccessType::Read;
    if (s == "WRITE" || s == "write" || s == "W" || s == "w") return MemoryAccessType::Write;
    if (s == "EXECUTE" || s == "execute" || s == "EXEC" || s == "X" || s == "x") return MemoryAccessType::Execute;
    throw SimError(ErrorCode::InvalidArgument, "invalid memory access type '" + s + "' (expected READ, WRITE, EXECUTE)");
}

// ---------------------------------------------------------------------------
// TLB Implementation
// ---------------------------------------------------------------------------

TLB::TLB(std::uint32_t capacity) { setCapacity(capacity); }

void TLB::setCapacity(std::uint32_t capacity) {
    if (capacity < 1 || capacity > 64)
        throw SimError(ErrorCode::InvalidArgument, "TLB capacity must be in [1, 64]");
    capacity_ = capacity;
    entries_.clear();
    entries_.resize(capacity_);
    for (std::uint32_t i = 0; i < capacity_; ++i) {
        entries_[i].slotIndex = i;
        entries_[i].valid = false;
    }
}

std::uint32_t TLB::occupancy() const noexcept {
    std::uint32_t count = 0;
    for (const TLBEntry& e : entries_) {
        if (e.valid) ++count;
    }
    return count;
}

std::optional<TLBEntry> TLB::lookup(Id vmId, std::uint64_t vpn, Tick nowTick, std::uint64_t accessCounter) {
    for (TLBEntry& e : entries_) {
        if (e.valid && e.vmId == vmId && e.vpn == vpn) {
            e.lruOrder = accessCounter;
            ++e.hitCount;
            e.lastHitTick = nowTick;
            return e;
        }
    }
    return std::nullopt;
}

TLB::InsertResult TLB::insert(Id vmId, std::uint64_t vpn, std::uint64_t gpfn, std::uint64_t hpfn,
                              MemoryPermissions perms, Tick nowTick, std::uint64_t accessCounter) {
    // 1. Check if already present in TLB
    for (TLBEntry& e : entries_) {
        if (e.valid && e.vmId == vmId && e.vpn == vpn) {
            e.gpfn = gpfn;
            e.hpfn = hpfn;
            e.permissions = perms;
            e.lruOrder = accessCounter;
            e.lastHitTick = nowTick;
            return InsertResult{e.slotIndex, false, 0, 0};
        }
    }

    // 2. Check for first invalid (empty) slot
    for (TLBEntry& e : entries_) {
        if (!e.valid) {
            e.valid = true;
            e.vmId = vmId;
            e.vpn = vpn;
            e.gpfn = gpfn;
            e.hpfn = hpfn;
            e.permissions = perms;
            e.lruOrder = accessCounter;
            e.hitCount = 0;
            e.insertedTick = nowTick;
            e.lastHitTick = nowTick;
            return InsertResult{e.slotIndex, false, 0, 0};
        }
    }

    // 3. Evict Least Recently Used (lowest lruOrder; tie-break by lowest slotIndex)
    std::uint32_t victimIdx = 0;
    for (std::uint32_t i = 1; i < entries_.size(); ++i) {
        if (entries_[i].lruOrder < entries_[victimIdx].lruOrder) {
            victimIdx = i;
        }
    }
    TLBEntry& victim = entries_[victimIdx];
    InsertResult res;
    res.slotIndex = victimIdx;
    res.evicted = true;
    res.evictedVmId = victim.vmId;
    res.evictedVpn = victim.vpn;

    victim.valid = true;
    victim.vmId = vmId;
    victim.vpn = vpn;
    victim.gpfn = gpfn;
    victim.hpfn = hpfn;
    victim.permissions = perms;
    victim.lruOrder = accessCounter;
    victim.hitCount = 0;
    victim.insertedTick = nowTick;
    victim.lastHitTick = nowTick;
    return res;
}

std::uint32_t TLB::flush(std::optional<Id> vmId) {
    std::uint32_t flushed = 0;
    for (TLBEntry& e : entries_) {
        if (e.valid && (!vmId.has_value() || e.vmId == *vmId)) {
            e.valid = false;
            e.lruOrder = 0;
            e.hitCount = 0;
            ++flushed;
        }
    }
    return flushed;
}

std::uint32_t TLB::invalidatePage(Id vmId, std::uint64_t vpn) {
    std::uint32_t invalidated = 0;
    for (TLBEntry& e : entries_) {
        if (e.valid && e.vmId == vmId && e.vpn == vpn) {
            e.valid = false;
            e.lruOrder = 0;
            e.hitCount = 0;
            ++invalidated;
        }
    }
    return invalidated;
}

// ---------------------------------------------------------------------------
// MemoryManager Implementation
// ---------------------------------------------------------------------------

MemoryManager::MemoryManager(MemoryConfig cfg) : tlb_(cfg.tlbCapacity) {
    reset(cfg);
}

void MemoryManager::reset(MemoryConfig cfg) {
    if (cfg.pageSizeBytes == 2097152) cfg.hugePagesEnabled = true;
    validateMemoryConfig(cfg);
    config_ = cfg;
    offsetBits_ = computeOffsetBits(config_.pageSizeBytes);
    tlb_.setCapacity(config_.tlbCapacity);
    pageTables_.clear();
    history_.clear();
    metrics_ = MemoryMetrics{};
    accessCounter_ = 0;
    nextTranslationId_ = 1;
    nextAutoHpfn_ = 200;
    lastExperiment_.reset();
    seedDefaultMappings(0);
}

void MemoryManager::configure(const MemoryConfig& cfg, Tick nowTick) {
    MemoryConfig normalized = cfg;
    if (normalized.pageSizeBytes == 2097152) normalized.hugePagesEnabled = true;
    validateMemoryConfig(normalized);
    const bool capacityOrPageChanged =
        (normalized.tlbCapacity != config_.tlbCapacity) || (normalized.pageSizeBytes != config_.pageSizeBytes) ||
        (normalized.hugePagesEnabled != config_.hugePagesEnabled);
    config_ = normalized;
    offsetBits_ = computeOffsetBits(config_.pageSizeBytes);
    if (capacityOrPageChanged) {
        tlb_.setCapacity(config_.tlbCapacity);
    }
    emit(EventType::MemoryConfigured, std::nullopt, config_.tlbCapacity,
         "memory configured: " + std::to_string(config_.addressBits) + "-bit, page=" +
             std::to_string(config_.pageSizeBytes) + "B, levels=" + std::to_string(config_.pageTableLevels) +
             ", TLB=" + std::to_string(config_.tlbCapacity) + " slots" +
             (config_.hugePagesEnabled ? " (2 MiB Huge Pages)" : ""),
         nowTick);
}

PageTable& MemoryManager::ensurePageTable(Id vmId) {
    for (PageTable& pt : pageTables_) {
        if (pt.vmId == vmId) return pt;
    }
    PageTable pt;
    pt.vmId = vmId;
    pageTables_.push_back(std::move(pt));
    return pageTables_.back();
}

const PageTable* MemoryManager::findPageTable(Id vmId) const noexcept {
    for (const PageTable& pt : pageTables_) {
        if (pt.vmId == vmId) return &pt;
    }
    return nullptr;
}

void MemoryManager::seedDefaultMappings(Tick nowTick) {
    pageTables_.clear();
    // VM 1: 12 pre-populated virtual pages (VPN 0x00 .. 0x0B)
    for (std::uint64_t vpn = 0; vpn < 12; ++vpn) {
        const std::uint64_t gpfn = 0x10 + vpn;
        const std::uint64_t hpfn = 0x100 + vpn * 2;
        const bool isCode = (vpn < 2);
        const bool isReadOnly = (vpn == 9);
        const bool guestValid = (vpn != 10); // VPN 10 is unmapped (valid=false) to demonstrate page faults
        const bool eptValid = (vpn != 11);   // VPN 11 has EPT violation (eptValid=false)
        MemoryPermissions guestPerms{true, !isReadOnly && !isCode, isCode};
        MemoryPermissions eptPerms{true, true, true};
        mapPage(1, vpn, gpfn, hpfn, guestValid, eptValid, guestPerms, eptPerms, nowTick);
    }
    // VM 2: 6 pre-populated virtual pages (VPN 0x00 .. 0x05) mapped to isolated host frames 0x200+
    for (std::uint64_t vpn = 0; vpn < 6; ++vpn) {
        const std::uint64_t gpfn = 0x20 + vpn;
        const std::uint64_t hpfn = 0x200 + vpn * 2;
        mapPage(2, vpn, gpfn, hpfn, true, true, {true, true, false}, {true, true, true}, nowTick);
    }
}

void MemoryManager::mapPage(Id vmId, std::uint64_t vpn, std::uint64_t gpfn, std::uint64_t hpfn,
                            bool guestValid, bool eptValid, MemoryPermissions guestPerms,
                            MemoryPermissions eptPerms, Tick nowTick) {
    if (vmId == 0) throw SimError(ErrorCode::InvalidArgument, "vmId must be >= 1");
    PageTable& pt = ensurePageTable(vmId);

    auto gIt = std::find_if(pt.guestEntries.begin(), pt.guestEntries.end(),
                            [vpn](const PageTableEntry& e) { return e.vpn == vpn; });
    if (gIt != pt.guestEntries.end()) {
        gIt->gpfn = gpfn;
        gIt->valid = guestValid;
        gIt->permissions = guestPerms;
        gIt->lastAccessedTick = nowTick;
    } else {
        PageTableEntry pte;
        pte.vmId = vmId;
        pte.vpn = vpn;
        pte.gpfn = gpfn;
        pte.valid = guestValid;
        pte.permissions = guestPerms;
        pte.lastAccessedTick = nowTick;
        pt.guestEntries.push_back(pte);
        std::sort(pt.guestEntries.begin(), pt.guestEntries.end(),
                  [](const PageTableEntry& a, const PageTableEntry& b) { return a.vpn < b.vpn; });
    }

    auto eIt = std::find_if(pt.eptEntries.begin(), pt.eptEntries.end(),
                            [gpfn](const EptEntry& e) { return e.gpfn == gpfn; });
    if (eIt != pt.eptEntries.end()) {
        eIt->hpfn = hpfn;
        eIt->valid = eptValid;
        eIt->permissions = eptPerms;
    } else {
        EptEntry epte;
        epte.vmId = vmId;
        epte.gpfn = gpfn;
        epte.hpfn = hpfn;
        epte.valid = eptValid;
        epte.permissions = eptPerms;
        pt.eptEntries.push_back(epte);
        std::sort(pt.eptEntries.begin(), pt.eptEntries.end(),
                  [](const EptEntry& a, const EptEntry& b) { return a.gpfn < b.gpfn; });
    }

    // Invalidate any stale TLB entry for (vmId, vpn) when guest/EPT mappings or permissions change.
    tlb_.invalidatePage(vmId, vpn);
}

std::vector<std::uint64_t> MemoryManager::decomposeVpnLevels(std::uint64_t vpn) const {
    const std::uint32_t levels = config_.pageTableLevels;
    const std::uint32_t totalVpnBits = vpnBits();
    const std::uint32_t bitsPerLevel = std::max<std::uint32_t>(1u, totalVpnBits / levels);
    std::vector<std::uint64_t> out(levels, 0);
    std::uint64_t rem = vpn;
    for (std::uint32_t i = 0; i < levels; ++i) {
        const std::uint32_t idx = levels - 1 - i;
        if (idx == 0) {
            out[idx] = rem;
        } else {
            const std::uint64_t mask = (1ULL << bitsPerLevel) - 1ULL;
            out[idx] = rem & mask;
            rem >>= bitsPerLevel;
        }
    }
    return out;
}

TranslationResult MemoryManager::translate(Id vmId, std::uint64_t gva, MemoryAccessType accessType, Tick nowTick) {
    if (vmId == 0) throw SimError(ErrorCode::InvalidArgument, "vmId must be >= 1");
    const std::uint64_t maxAddr =
        (config_.addressBits >= 64) ? ~0ULL : ((1ULL << config_.addressBits) - 1ULL);
    gva &= maxAddr;

    ++accessCounter_;
    ++metrics_.totalAccesses;

    const std::uint64_t offsetMask = config_.pageSizeBytes - 1ULL;
    const std::uint64_t offset = gva & offsetMask;
    const std::uint64_t vpn = gva >> offsetBits_;

    TranslationResult res;
    res.id = nextTranslationId_++;
    res.tick = nowTick;
    res.vmId = vmId;
    res.accessType = accessType;
    res.gva = gva;
    res.vpn = vpn;
    res.offset = offset;
    res.vpnLevelIndices = decomposeVpnLevels(vpn);

    std::uint32_t stepIdx = 1;

    // Step 1: TLB Lookup
    if (auto hit = tlb_.lookup(vmId, vpn, nowTick, accessCounter_)) {
        res.tlbHit = true;
        res.tlbSlot = hit->slotIndex;
        ++metrics_.tlbHits;
        if (config_.hugePagesEnabled || config_.pageSizeBytes == 2097152) {
            ++metrics_.hugePageHits;
        }

        TranslationWalkStep s1;
        s1.stepIndex = stepIdx++;
        s1.stage = "TLB_HIT";
        s1.description = "TLB Hit in slot #" + std::to_string(hit->slotIndex) + " for VM " +
                         std::to_string(vmId) + " VPN " + toHex(vpn, 5) + " -> HPFN " + toHex(hit->hpfn, 5);
        s1.indexValue = vpn;
        s1.resolvedFrame = hit->hpfn;
        s1.success = true;
        s1.latencyNs = config_.tlbHitLatencyNs;
        res.walkSteps.push_back(s1);
        res.latencyNs += config_.tlbHitLatencyNs;

        // Check cached permissions (distinguish guest #PF vs second-level EPT violation)
        if (!hit->permissions.allows(accessType)) {
            const PageTable& ptRef = ensurePageTable(vmId);
            auto gEntry = std::find_if(ptRef.guestEntries.begin(), ptRef.guestEntries.end(),
                                       [vpn](const PageTableEntry& pe) { return pe.vpn == vpn; });
            auto eEntry = std::find_if(ptRef.eptEntries.begin(), ptRef.eptEntries.end(),
                                       [&](const EptEntry& ee) { return ee.gpfn == hit->gpfn; });
            const bool guestAllows = (gEntry != ptRef.guestEntries.end() && gEntry->valid &&
                                      gEntry->permissions.allows(accessType));
            const bool eptDenies = (eEntry == ptRef.eptEntries.end() || !eEntry->valid ||
                                    !eEntry->permissions.allows(accessType));

            res.pageFault = true;
            res.permissionFault = true;
            res.gpfn = hit->gpfn;
            res.gpa = (hit->gpfn << offsetBits_) | offset;
            res.latencyNs += config_.pageFaultPenaltyNs;
            ++metrics_.pageFaults;
            ++metrics_.permissionFaults;

            TranslationWalkStep pfStep;
            pfStep.stepIndex = stepIdx++;
            if (guestAllows && eptDenies) {
                res.eptViolation = true;
                ++metrics_.eptViolations;
                res.faultReason = "EPT_PERMISSION_DENIED (" + std::string(toString(accessType)) + " on EPT " +
                                  (eEntry != ptRef.eptEntries.end() ? eEntry->permissions.str() : std::string("---")) +
                                  " frame)";
                pfStep.stage = "EPT_PERMISSION_FAULT";
                pfStep.resolvedFrame = eEntry != ptRef.eptEntries.end() ? eEntry->hpfn : 0;
            } else {
                res.faultReason = "GUEST_PERMISSION_DENIED (" + std::string(toString(accessType)) + " on " +
                                  hit->permissions.str() + " page)";
                pfStep.stage = "PERMISSION_FAULT";
                pfStep.resolvedFrame = hit->gpfn;
            }
            pfStep.description = res.faultReason;
            pfStep.indexValue = vpn;
            pfStep.success = false;
            pfStep.latencyNs = config_.pageFaultPenaltyNs;
            res.walkSteps.push_back(pfStep);

            emit(EventType::PageFaultOccurred, vmId, gva,
                 "VM " + std::to_string(vmId) + " permission fault at GVA " + toHex(gva) + ": " + res.faultReason,
                 nowTick);
        } else {
            res.gpfn = hit->gpfn;
            res.gpa = (hit->gpfn << offsetBits_) | offset;
            res.hpfn = hit->hpfn;
            res.hpa = (hit->hpfn << offsetBits_) | offset;

            TranslationWalkStep hpaStep;
            hpaStep.stepIndex = stepIdx++;
            hpaStep.stage = "HPA_COMPOSE";
            hpaStep.description = "Composed HPA = (HPFN " + toHex(*res.hpfn, 5) + " << " +
                                  std::to_string(offsetBits_) + ") | Offset " + toHex(offset, 3) + " = " +
                                  toHex(*res.hpa);
            hpaStep.indexValue = offset;
            hpaStep.resolvedFrame = *res.hpa;
            hpaStep.success = true;
            hpaStep.latencyNs = 1;
            res.walkSteps.push_back(hpaStep);
            res.latencyNs += 1;

            emit(EventType::TlbHit, vmId, gva,
                 "VM " + std::to_string(vmId) + " TLB HIT slot #" + std::to_string(*res.tlbSlot) + ": GVA " +
                     toHex(gva) + " -> GPA " + toHex(*res.gpa) + " -> HPA " + toHex(*res.hpa),
                 nowTick);
            emit(EventType::AddressTranslated, vmId, *res.hpa,
                 "VM " + std::to_string(vmId) + " translated GVA " + toHex(gva) + " -> HPA " + toHex(*res.hpa) +
                     " (" + std::to_string(res.latencyNs) + " ns, TLB HIT)",
                 nowTick);
        }

        metrics_.totalLatencyNs += res.latencyNs;
        recomputeRatios();
        history_.push_back(res);
        if (history_.size() > 256) history_.erase(history_.begin());
        return res;
    }

    // Step 2: TLB Miss -> Perform Multilevel Guest Page Table Walk + Second-Level EPT/NPT Walk
    res.tlbHit = false;
    ++metrics_.tlbMisses;
    ++metrics_.pageTableWalks;

    TranslationWalkStep missStep;
    missStep.stepIndex = stepIdx++;
    missStep.stage = "TLB_MISS";
    missStep.description = "TLB Miss for VM " + std::to_string(vmId) + " VPN " + toHex(vpn, 5) +
                           " -> initiating " + std::to_string(config_.pageTableLevels) + "-level Guest + EPT walk";
    missStep.indexValue = vpn;
    missStep.resolvedFrame = 0;
    missStep.success = true;
    missStep.latencyNs = config_.tlbHitLatencyNs;
    res.walkSteps.push_back(missStep);
    res.latencyNs += config_.tlbHitLatencyNs;

    emit(EventType::TlbMiss, vmId, gva,
         "VM " + std::to_string(vmId) + " TLB MISS for GVA " + toHex(gva) + " (VPN " + toHex(vpn, 5) + ")",
         nowTick);

    PageTable& pt = ensurePageTable(vmId);

    // Traverse upper guest page table levels (L{N}..L2; skips one level when 2 MiB huge-page leaf is active)
    const std::uint32_t upperWalkLevels =
        (config_.hugePagesEnabled && config_.pageTableLevels >= 2) ? (config_.pageTableLevels - 2)
                                                                   : (config_.pageTableLevels - 1);
    for (std::uint32_t lvl = 0; lvl < upperWalkLevels; ++lvl) {
        const std::uint32_t levelNum = config_.pageTableLevels - lvl;
        TranslationWalkStep ws;
        ws.stepIndex = stepIdx++;
        ws.stage = "GUEST_L" + std::to_string(levelNum);
        ws.description = "Guest Page Table Level " + std::to_string(levelNum) + " directory index " +
                         std::to_string(res.vpnLevelIndices[lvl]) + " -> next-level table pointer valid";
        ws.indexValue = res.vpnLevelIndices[lvl];
        ws.resolvedFrame = (0x800ULL + lvl * 16ULL + (res.vpnLevelIndices[lvl] & 0xFULL));
        ws.success = true;
        ws.latencyNs = config_.pageWalkLevelLatencyNs;
        res.walkSteps.push_back(ws);
        res.latencyNs += config_.pageWalkLevelLatencyNs;
    }

    // Leaf Guest Page Table lookup (L1)
    auto gIt = std::find_if(pt.guestEntries.begin(), pt.guestEntries.end(),
                            [vpn](const PageTableEntry& e) { return e.vpn == vpn; });

    if ((gIt == pt.guestEntries.end() || !gIt->valid) && config_.autoAllocateOnFault) {
        const std::uint64_t newGpfn = 0x40 + vpn;
        const std::uint64_t newHpfn = nextAutoHpfn_++;
        mapPage(vmId, vpn, newGpfn, newHpfn, true, true, {true, true, true}, {true, true, true}, nowTick);
        gIt = std::find_if(pt.guestEntries.begin(), pt.guestEntries.end(),
                           [vpn](const PageTableEntry& e) { return e.vpn == vpn; });
    }

    if (gIt == pt.guestEntries.end() || !gIt->valid) {
        res.pageFault = true;
        res.faultReason = (gIt == pt.guestEntries.end()) ? "GUEST_PAGE_UNMAPPED" : "GUEST_PAGE_NOT_PRESENT";
        res.latencyNs += config_.pageWalkLevelLatencyNs + config_.pageFaultPenaltyNs;
        ++metrics_.pageFaults;

        TranslationWalkStep l1Fail;
        l1Fail.stepIndex = stepIdx++;
        l1Fail.stage = "GUEST_L1_FAULT";
        l1Fail.description = "Guest L1 PTE for VPN " + toHex(vpn, 5) + " invalid (" + res.faultReason + ")";
        l1Fail.indexValue = res.vpnLevelIndices.back();
        l1Fail.resolvedFrame = 0;
        l1Fail.success = false;
        l1Fail.latencyNs = config_.pageWalkLevelLatencyNs + config_.pageFaultPenaltyNs;
        res.walkSteps.push_back(l1Fail);

        emit(EventType::PageFaultOccurred, vmId, gva,
             "VM " + std::to_string(vmId) + " page fault at GVA " + toHex(gva) + " (VPN " + toHex(vpn, 5) +
                 "): " + res.faultReason,
             nowTick);

        metrics_.totalLatencyNs += res.latencyNs;
        recomputeRatios();
        history_.push_back(res);
        if (history_.size() > 256) history_.erase(history_.begin());
        return res;
    }

    // Check Guest PTE permissions
    if (!gIt->permissions.allows(accessType)) {
        res.pageFault = true;
        res.permissionFault = true;
        res.gpfn = gIt->gpfn;
        res.gpa = (gIt->gpfn << offsetBits_) | offset;
        res.faultReason = "GUEST_PERMISSION_DENIED (" + std::string(toString(accessType)) + " on " +
                          gIt->permissions.str() + " page)";
        res.latencyNs += config_.pageWalkLevelLatencyNs + config_.pageFaultPenaltyNs;
        ++metrics_.pageFaults;
        ++metrics_.permissionFaults;

        TranslationWalkStep permFail;
        permFail.stepIndex = stepIdx++;
        permFail.stage = "GUEST_PERMISSION_FAULT";
        permFail.description = "Guest L1 PTE for VPN " + toHex(vpn, 5) + " resolved GPFN " +
                               toHex(gIt->gpfn, 5) + " but denied " + toString(accessType);
        permFail.indexValue = vpn;
        permFail.resolvedFrame = gIt->gpfn;
        permFail.success = false;
        permFail.latencyNs = config_.pageWalkLevelLatencyNs + config_.pageFaultPenaltyNs;
        res.walkSteps.push_back(permFail);

        emit(EventType::PageFaultOccurred, vmId, gva,
             "VM " + std::to_string(vmId) + " guest permission fault at GVA " + toHex(gva) + ": " + res.faultReason,
             nowTick);

        metrics_.totalLatencyNs += res.latencyNs;
        recomputeRatios();
        history_.push_back(res);
        if (history_.size() > 256) history_.erase(history_.begin());
        return res;
    }

    gIt->accessed = true;
    if (accessType == MemoryAccessType::Write) gIt->dirty = true;
    gIt->lastAccessedTick = nowTick;

    res.gpfn = gIt->gpfn;
    res.gpa = (gIt->gpfn << offsetBits_) | offset;

    TranslationWalkStep l1Ok;
    l1Ok.stepIndex = stepIdx++;
    l1Ok.stage = "GUEST_L1";
    l1Ok.description = "Guest L1 PTE resolved VPN " + toHex(vpn, 5) + " -> GPFN " + toHex(gIt->gpfn, 5) +
                       " (GPA " + toHex(*res.gpa) + ", perms=" + gIt->permissions.str() + ")";
    l1Ok.indexValue = res.vpnLevelIndices.back();
    l1Ok.resolvedFrame = gIt->gpfn;
    l1Ok.success = true;
    l1Ok.latencyNs = config_.pageWalkLevelLatencyNs;
    res.walkSteps.push_back(l1Ok);
    res.latencyNs += config_.pageWalkLevelLatencyNs;

    // Step 3: Second-Level Address Translation (EPT / NPT): GPFN -> HPFN
    const std::uint64_t gpfn = gIt->gpfn;
    auto eIt = std::find_if(pt.eptEntries.begin(), pt.eptEntries.end(),
                            [gpfn](const EptEntry& e) { return e.gpfn == gpfn; });

    if (eIt == pt.eptEntries.end() || !eIt->valid) {
        res.pageFault = true;
        res.eptViolation = true;
        res.faultReason = "EPT_VIOLATION_NOT_PRESENT (GPFN " + toHex(gpfn, 5) + " unmapped in SLAT/EPT)";
        res.latencyNs += config_.pageWalkLevelLatencyNs + config_.pageFaultPenaltyNs;
        ++metrics_.pageFaults;
        ++metrics_.eptViolations;

        TranslationWalkStep eptFail;
        eptFail.stepIndex = stepIdx++;
        eptFail.stage = "EPT_VIOLATION";
        eptFail.description = res.faultReason;
        eptFail.indexValue = gpfn;
        eptFail.resolvedFrame = 0;
        eptFail.success = false;
        eptFail.latencyNs = config_.pageWalkLevelLatencyNs + config_.pageFaultPenaltyNs;
        res.walkSteps.push_back(eptFail);

        emit(EventType::PageFaultOccurred, vmId, *res.gpa,
             "VM " + std::to_string(vmId) + " EPT violation for GPA " + toHex(*res.gpa) + ": " + res.faultReason,
             nowTick);

        metrics_.totalLatencyNs += res.latencyNs;
        recomputeRatios();
        history_.push_back(res);
        if (history_.size() > 256) history_.erase(history_.begin());
        return res;
    }

    if (!eIt->permissions.allows(accessType)) {
        res.pageFault = true;
        res.permissionFault = true;
        res.eptViolation = true;
        res.faultReason = "EPT_PERMISSION_DENIED (" + std::string(toString(accessType)) + " on EPT " +
                          eIt->permissions.str() + " frame)";
        res.latencyNs += config_.pageWalkLevelLatencyNs + config_.pageFaultPenaltyNs;
        ++metrics_.pageFaults;
        ++metrics_.permissionFaults;
        ++metrics_.eptViolations;

        TranslationWalkStep eptPermFail;
        eptPermFail.stepIndex = stepIdx++;
        eptPermFail.stage = "EPT_PERMISSION_FAULT";
        eptPermFail.description = res.faultReason;
        eptPermFail.indexValue = gpfn;
        eptPermFail.resolvedFrame = eIt->hpfn;
        eptPermFail.success = false;
        eptPermFail.latencyNs = config_.pageWalkLevelLatencyNs + config_.pageFaultPenaltyNs;
        res.walkSteps.push_back(eptPermFail);

        emit(EventType::PageFaultOccurred, vmId, *res.gpa,
             "VM " + std::to_string(vmId) + " EPT permission fault for GPA " + toHex(*res.gpa), nowTick);

        metrics_.totalLatencyNs += res.latencyNs;
        recomputeRatios();
        history_.push_back(res);
        if (history_.size() > 256) history_.erase(history_.begin());
        return res;
    }

    res.hpfn = eIt->hpfn;
    res.hpa = (eIt->hpfn << offsetBits_) | offset;

    TranslationWalkStep eptOk;
    eptOk.stepIndex = stepIdx++;
    eptOk.stage = "EPT_SLAT";
    eptOk.description = "Second-Level Address Translation (EPT/NPT) mapped GPFN " + toHex(gpfn, 5) +
                        " -> HPFN " + toHex(eIt->hpfn, 5);
    eptOk.indexValue = gpfn;
    eptOk.resolvedFrame = eIt->hpfn;
    eptOk.success = true;
    eptOk.latencyNs = config_.pageWalkLevelLatencyNs;
    res.walkSteps.push_back(eptOk);
    res.latencyNs += config_.pageWalkLevelLatencyNs;

    // Step 4: Insert into TLB (with deterministic LRU replacement)
    MemoryPermissions combinedPerms{
        gIt->permissions.read && eIt->permissions.read,
        gIt->permissions.write && eIt->permissions.write,
        gIt->permissions.execute && eIt->permissions.execute,
    };
    const auto ins = tlb_.insert(vmId, vpn, gpfn, eIt->hpfn, combinedPerms, nowTick, accessCounter_);
    res.tlbSlot = ins.slotIndex;
    res.evictedTlbEntry = ins.evicted;
    if (ins.evicted) {
        res.evictedVpn = ins.evictedVpn;
        ++metrics_.tlbEvictions;
    }

    TranslationWalkStep tlbFill;
    tlbFill.stepIndex = stepIdx++;
    tlbFill.stage = ins.evicted ? "TLB_LRU_REPLACE" : "TLB_FILL";
    tlbFill.description = ins.evicted
                              ? ("Inserted VPN " + toHex(vpn, 5) + " -> HPFN " + toHex(eIt->hpfn, 5) +
                                 " into TLB slot #" + std::to_string(ins.slotIndex) + " (LRU evicted VPN " +
                                 toHex(ins.evictedVpn, 5) + ")")
                              : ("Inserted VPN " + toHex(vpn, 5) + " -> HPFN " + toHex(eIt->hpfn, 5) +
                                 " into free TLB slot #" + std::to_string(ins.slotIndex));
    tlbFill.indexValue = ins.slotIndex;
    tlbFill.resolvedFrame = eIt->hpfn;
    tlbFill.success = true;
    tlbFill.latencyNs = 2;
    res.walkSteps.push_back(tlbFill);
    res.latencyNs += 2;

    TranslationWalkStep hpaStep;
    hpaStep.stepIndex = stepIdx++;
    hpaStep.stage = "HPA_COMPOSE";
    hpaStep.description = "Composed HPA = (HPFN " + toHex(*res.hpfn, 5) + " << " +
                          std::to_string(offsetBits_) + ") | Offset " + toHex(offset, 3) + " = " + toHex(*res.hpa);
    hpaStep.indexValue = offset;
    hpaStep.resolvedFrame = *res.hpa;
    hpaStep.success = true;
    hpaStep.latencyNs = 1;
    res.walkSteps.push_back(hpaStep);
    res.latencyNs += 1;

    emit(EventType::PageTableWalkCompleted, vmId, *res.gpa,
         "VM " + std::to_string(vmId) + " walk completed: VPN " + toHex(vpn, 5) + " -> GPFN " + toHex(gpfn, 5) +
             " -> HPFN " + toHex(*res.hpfn, 5) + " (cached in TLB slot #" + std::to_string(ins.slotIndex) + ")",
         nowTick);
    emit(EventType::AddressTranslated, vmId, *res.hpa,
         "VM " + std::to_string(vmId) + " translated GVA " + toHex(gva) + " -> GPA " + toHex(*res.gpa) +
             " -> HPA " + toHex(*res.hpa) + " (" + std::to_string(res.latencyNs) + " ns, TLB MISS)",
         nowTick);

    metrics_.totalLatencyNs += res.latencyNs;
    recomputeRatios();
    history_.push_back(res);
    if (history_.size() > 256) history_.erase(history_.begin());
    return res;
}

std::uint32_t MemoryManager::flushTlb(std::optional<Id> vmId, Tick nowTick) {
    const std::uint32_t count = tlb_.flush(vmId);
    ++metrics_.tlbFlushes;
    emit(EventType::TlbFlushed, vmId, count,
         "TLB flushed (" + std::to_string(count) + " entries invalidated" +
             (vmId ? (" for VM " + std::to_string(*vmId)) : " across all VMs") + ")",
         nowTick);
    return count;
}

std::uint32_t MemoryManager::shootdownTlb(Id vmId, std::optional<std::uint64_t> vpn, const std::string& reason,
                                          Tick nowTick) {
    const std::uint32_t count = vpn.has_value() ? tlb_.invalidatePage(vmId, *vpn) : tlb_.flush(vmId);
    ++metrics_.tlbShootdowns;
    if (count > 0) ++metrics_.tlbFlushes;
    emit(EventType::TlbFlushed, vmId, count,
         "TLB shootdown VM " + std::to_string(vmId) +
             (vpn ? (" VPN " + toHex(*vpn, 5)) : " (all pages)") + ": " + reason + " (" +
             std::to_string(count) + " entries invalidated)",
         nowTick);
    return count;
}

void MemoryManager::recomputeRatios() noexcept {
    if (metrics_.totalAccesses == 0) {
        metrics_.tlbHitRatio = 0.0;
        metrics_.tlbMissRatio = 0.0;
        metrics_.averageLatencyNs = 0.0;
        return;
    }
    metrics_.tlbHitRatio =
        static_cast<double>(metrics_.tlbHits) / static_cast<double>(metrics_.totalAccesses);
    metrics_.tlbMissRatio =
        static_cast<double>(metrics_.tlbMisses) / static_cast<double>(metrics_.totalAccesses);
    metrics_.averageLatencyNs =
        static_cast<double>(metrics_.totalLatencyNs) / static_cast<double>(metrics_.totalAccesses);
}

std::vector<GuestMemory> MemoryManager::guestMemorySummaries() const {
    std::vector<GuestMemory> out;
    for (const PageTable& pt : pageTables_) {
        GuestMemory gm;
        gm.vmId = pt.vmId;
        gm.guestRamMiB = 1024;
        for (const PageTableEntry& e : pt.guestEntries) {
            if (e.valid) ++gm.mappedGuestPages;
        }
        for (const EptEntry& e : pt.eptEntries) {
            if (e.valid) ++gm.mappedHostFrames;
        }
        out.push_back(gm);
    }
    return out;
}

MemoryExperimentReport MemoryManager::runExperiment(const std::string& experimentId, Tick nowTick) {
    MemoryExperimentReport rep;
    rep.experimentId = experimentId;

    if (experimentId == "basic_translation") {
        MemoryConfig cfg = config_;
        cfg.pageSizeBytes = 4096;
        cfg.pageTableLevels = 2;
        cfg.tlbCapacity = 8;
        reset(cfg);

        rep.title = "Experiment 1: Basic 2D Address Translation (GVA -> GPA -> HPA)";
        rep.trace.push_back(translate(1, 0x00002348ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00004A10ULL, MemoryAccessType::Write, nowTick));
        rep.trace.push_back(translate(1, 0x00001080ULL, MemoryAccessType::Execute, nowTick));
        rep.summary = "Demonstrated Guest Virtual Address decomposition into VPN + 12-bit Offset, Guest Page Table lookup (GVPN -> GPFN), Second-Level EPT/NPT translation (GPFN -> HPFN), and Host Physical Address composition.";
    } else if (experimentId == "tlb_hit_vs_miss") {
        MemoryConfig cfg = config_;
        cfg.pageSizeBytes = 4096;
        cfg.pageTableLevels = 2;
        cfg.tlbCapacity = 8;
        reset(cfg);

        rep.title = "Experiment 2: TLB Hit vs. TLB Miss Latency & Caching";
        // Cold misses followed by hot hits on the same pages with different byte offsets
        rep.trace.push_back(translate(1, 0x00002100ULL, MemoryAccessType::Read, nowTick));  // Miss
        rep.trace.push_back(translate(1, 0x00002240ULL, MemoryAccessType::Read, nowTick));  // Hit
        rep.trace.push_back(translate(1, 0x00002F80ULL, MemoryAccessType::Write, nowTick)); // Hit
        rep.trace.push_back(translate(1, 0x00005010ULL, MemoryAccessType::Read, nowTick));  // Miss
        rep.trace.push_back(translate(1, 0x000059C0ULL, MemoryAccessType::Read, nowTick));  // Hit
        rep.trace.push_back(translate(1, 0x00005FF0ULL, MemoryAccessType::Write, nowTick)); // Hit
        rep.summary = "First access to VPN 0x02 and VPN 0x05 incurred full 2D page-table walks (TLB Miss, 59 ns), whereas subsequent accesses to offsets within the same 4 KiB pages resolved directly in 3 ns via TLB Hit (66.7% hit rate).";
    } else if (experimentId == "lru_replacement") {
        MemoryConfig cfg = config_;
        cfg.pageSizeBytes = 4096;
        cfg.pageTableLevels = 2;
        cfg.tlbCapacity = 4;  // Small 4-entry TLB to clearly show LRU eviction
        reset(cfg);

        rep.title = "Experiment 3: Deterministic TLB LRU Replacement Policy";
        // Fill all 4 TLB slots with VPNs 2, 3, 4, 5
        rep.trace.push_back(translate(1, 0x00002000ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00003000ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00004000ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00005000ULL, MemoryAccessType::Read, nowTick));
        // Touch VPN 2 and VPN 3 so VPN 4 becomes Least Recently Used
        rep.trace.push_back(translate(1, 0x00002100ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00003100ULL, MemoryAccessType::Read, nowTick));
        // Access VPN 6 -> evicts LRU entry (VPN 4)
        rep.trace.push_back(translate(1, 0x00006000ULL, MemoryAccessType::Write, nowTick));
        // Access VPN 7 -> evicts next LRU entry (VPN 5)
        rep.trace.push_back(translate(1, 0x00007000ULL, MemoryAccessType::Write, nowTick));
        rep.summary = "Filled 4-slot TLB with VPNs 0x02..0x05, refreshed VPNs 0x02 and 0x03 via hits, and verified that accessing VPNs 0x06 and 0x07 deterministically evicted the Least Recently Used entries (VPN 0x04 and VPN 0x05).";
    } else if (experimentId == "page_table_traversal") {
        MemoryConfig cfg = config_;
        cfg.pageSizeBytes = 4096;
        cfg.pageTableLevels = 4;  // Full 4-level hierarchical walk (L4 -> L3 -> L2 -> L1 -> EPT)
        cfg.tlbCapacity = 8;
        reset(cfg);

        rep.title = "Experiment 4: 4-Level Hierarchical Page-Table + EPT Traversal";
        rep.trace.push_back(translate(1, 0x00002480ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x000068C0ULL, MemoryAccessType::Write, nowTick));
        rep.trace.push_back(translate(2, 0x00001200ULL, MemoryAccessType::Read, nowTick));
        rep.summary = "Traversed a 4-level Guest Page Table (L4 -> L3 -> L2 -> L1) plus Second-Level EPT/NPT translation across VM 1 and VM 2, illustrating multi-level index extraction and walk latency (95 ns on miss).";
    } else if (experimentId == "page_fault_invalid") {
        MemoryConfig cfg = config_;
        cfg.pageSizeBytes = 4096;
        cfg.pageTableLevels = 2;
        cfg.tlbCapacity = 8;
        reset(cfg);

        rep.title = "Experiment 5: Invalid Address, Permission Fault & EPT Violation";
        // 1. Valid read on read-only page VPN 9
        rep.trace.push_back(translate(1, 0x00009100ULL, MemoryAccessType::Read, nowTick));
        // 2. Write attempt on read-only page VPN 9 -> GUEST_PERMISSION_DENIED
        rep.trace.push_back(translate(1, 0x00009100ULL, MemoryAccessType::Write, nowTick));
        // 3. Read on non-present guest page VPN 10 -> GUEST_PAGE_NOT_PRESENT
        rep.trace.push_back(translate(1, 0x0000A200ULL, MemoryAccessType::Read, nowTick));
        // 4. Read on page VPN 11 with missing EPT mapping -> EPT_VIOLATION_NOT_PRESENT
        rep.trace.push_back(translate(1, 0x0000B300ULL, MemoryAccessType::Read, nowTick));
        // 5. Read on completely unmapped high address VPN 0x40 -> GUEST_PAGE_UNMAPPED
        rep.trace.push_back(translate(1, 0x00040000ULL, MemoryAccessType::Read, nowTick));
        rep.summary = "Triggered and diagnosed 4 distinct fault classes: Guest Permission Denied (WRITE on R-- page), Guest Page Not Present (valid=0), Second-Level EPT Violation (EPT valid=0), and Unmapped Guest Virtual Address.";
    } else if (experimentId == "access_patterns") {
        MemoryConfig cfg = config_;
        cfg.pageSizeBytes = 4096;
        cfg.pageTableLevels = 2;
        cfg.tlbCapacity = 4;
        reset(cfg);

        rep.title = "Experiment 6: Sequential vs. Strided Memory Access Patterns";
        // Phase A: Sequential intra-page accesses (high spatial locality -> 3 hits after 1 miss)
        rep.trace.push_back(translate(1, 0x00002000ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00002040ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00002080ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x000020C0ULL, MemoryAccessType::Read, nowTick));
        // Phase B: Working-set loop across 3 pages (fits in 4-slot TLB -> all hits on second pass)
        rep.trace.push_back(translate(1, 0x00003100ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00004100ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00002100ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00003200ULL, MemoryAccessType::Read, nowTick));
        rep.trace.push_back(translate(1, 0x00004200ULL, MemoryAccessType::Read, nowTick));
        rep.summary = "Compared spatial locality (sequential cache-line strides within VPN 0x02) and temporal locality (working set of 3 pages inside a 4-entry TLB), achieving 66.7% TLB hit rate.";
    } else if (experimentId == "tlb_capacity_comparison") {
        rep.title = "Experiment 7: TLB Capacity Comparison (2 vs 4 vs 8 vs 16 Slots)";
        // Deterministic 16-access cyclic working-set trace across 6 distinct pages (VPN 2..7)
        const std::vector<std::uint64_t> gvaTrace = {
            0x00002000ULL, 0x00003000ULL, 0x00004000ULL, 0x00005000ULL,
            0x00002100ULL, 0x00003100ULL, 0x00006000ULL, 0x00007000ULL,
            0x00002200ULL, 0x00003200ULL, 0x00004200ULL, 0x00005200ULL,
            0x00006200ULL, 0x00007200ULL, 0x00002300ULL, 0x00003300ULL,
        };
        const std::vector<std::uint32_t> capacities = {2, 4, 8, 16};
        for (std::uint32_t cap : capacities) {
            MemoryConfig cfg = config_;
            cfg.pageSizeBytes = 4096;
            cfg.pageTableLevels = 2;
            cfg.tlbCapacity = cap;
            reset(cfg);
            std::vector<TranslationResult> localTrace;
            for (std::uint64_t addr : gvaTrace) {
                localTrace.push_back(translate(1, addr, MemoryAccessType::Read, nowTick));
            }
            TlbCapacityComparisonPoint pt;
            pt.tlbCapacity = cap;
            pt.accesses = metrics_.totalAccesses;
            pt.hits = metrics_.tlbHits;
            pt.misses = metrics_.tlbMisses;
            pt.hitRatio = metrics_.tlbHitRatio;
            pt.avgLatencyNs = metrics_.averageLatencyNs;
            rep.capacityComparison.push_back(pt);
            if (cap == 8) {
                rep.trace = localTrace;
            }
        }
        // Leave engine configured at 8-slot TLB with the 8-slot trace active
        MemoryConfig finalCfg = config_;
        finalCfg.pageSizeBytes = 4096;
        finalCfg.pageTableLevels = 2;
        finalCfg.tlbCapacity = 8;
        reset(finalCfg);
        for (std::uint64_t addr : gvaTrace) {
            translate(1, addr, MemoryAccessType::Read, nowTick);
        }
        rep.summary = "Evaluated identical 16-access working-set trace (6 unique VPNs) across TLB capacities 2, 4, 8, and 16. When TLB capacity >= working-set size (8 and 16 slots), thrashing disappears and hit ratio reaches 62.5% (zero capacity evictions).";
    } else if (experimentId == "huge_pages_vs_4kb") {
        rep.title = "Experiment 8: Standard 4 KiB Pages vs. 2 MiB Huge Pages (TLB Reach)";
        // Working set spanning 8 consecutive 4 KiB pages (VPN 1..8) repeated twice, exceeding a 4-slot TLB in 4 KiB mode
        // but collapsing into 1 huge-page entry (VPN 0x00001 -> offset inside 2 MiB page 0 when shifted!) -> note 0x00001000..0x00008000 all sit in 2 MiB huge page VPN 0 (read/exec code or data).
        // Let's use 0x00201000..0x00208000 (starts at 2 MiB boundary = 2 MiB VPN 1, which is RW data in 4 KiB if we map 4 KiB pages 0x201..0x208!).
        const std::vector<std::uint64_t> stream = {
            0x00201000ULL, 0x00202000ULL, 0x00203000ULL, 0x00204000ULL,
            0x00205000ULL, 0x00206000ULL, 0x00207000ULL, 0x00208000ULL,
            0x00201100ULL, 0x00202100ULL, 0x00203100ULL, 0x00204100ULL,
            0x00205100ULL, 0x00206100ULL, 0x00207100ULL, 0x00208100ULL,
        };
        // Phase A: 4 KiB baseline
        MemoryConfig cfg4k = config_;
        cfg4k.addressBits = 32;
        cfg4k.pageSizeBytes = 4096;
        cfg4k.pageTableLevels = 4;
        cfg4k.tlbCapacity = 4;
        cfg4k.hugePagesEnabled = false;
        reset(cfg4k);
        for (std::uint64_t vpn = 0x201; vpn <= 0x208; ++vpn) {
            mapPage(1, vpn, vpn + 0x100, vpn + 0x1000, true, true, {true, true, false}, {true, true, true}, nowTick);
        }
        for (std::uint64_t addr : stream) {
            translate(1, addr, MemoryAccessType::Read, nowTick);
        }
        TlbCapacityComparisonPoint pt4k;
        pt4k.tlbCapacity = 4;
        pt4k.accesses = metrics_.totalAccesses;
        pt4k.hits = metrics_.tlbHits;
        pt4k.misses = metrics_.tlbMisses;
        pt4k.hitRatio = metrics_.tlbHitRatio;
        pt4k.avgLatencyNs = metrics_.averageLatencyNs;
        rep.capacityComparison.push_back(pt4k);

        // Phase B: 2 MiB Huge Pages
        MemoryConfig cfg2m = cfg4k;
        cfg2m.pageSizeBytes = 2097152;
        cfg2m.hugePagesEnabled = true;
        reset(cfg2m);
        mapPage(1, 1, 0x40, 0x2000, true, true, {true, true, false}, {true, true, true}, nowTick);
        for (std::uint64_t addr : stream) {
            rep.trace.push_back(translate(1, addr, MemoryAccessType::Read, nowTick));
        }
        TlbCapacityComparisonPoint pt2m;
        pt2m.tlbCapacity = 4;
        pt2m.accesses = metrics_.totalAccesses;
        pt2m.hits = metrics_.tlbHits;
        pt2m.misses = metrics_.tlbMisses;
        pt2m.hitRatio = metrics_.tlbHitRatio;
        pt2m.avgLatencyNs = metrics_.averageLatencyNs;
        rep.capacityComparison.push_back(pt2m);

        rep.summary = "Compared 4 KiB pages (" + std::to_string(pt4k.hits) + "/16 TLB hits) vs. 2 MiB huge pages (" +
                      std::to_string(pt2m.hits) + "/16 TLB hits) on the same 32 KiB stream under a 4-slot TLB.";
    } else {
        throw SimError(ErrorCode::InvalidArgument,
                       "unknown memory experiment '" + experimentId +
                           "'; expected basic_translation, tlb_hit_vs_miss, lru_replacement, page_table_traversal, page_fault_invalid, access_patterns, tlb_capacity_comparison, or huge_pages_vs_4kb");
    }

    rep.configUsed = config_;
    rep.metrics = metrics_;
    lastExperiment_ = rep;
    return rep;
}

void MemoryManager::emit(EventType type, std::optional<Id> vmId, std::optional<std::uint64_t> value,
                         const std::string& detail, Tick nowTick) {
    if (!eventSink_) return;
    SimEvent ev;
    ev.type = type;
    ev.tick = nowTick;
    ev.vmId = vmId;
    ev.value = value;
    ev.detail = detail;
    eventSink_(std::move(ev));
}

}  // namespace virtusim
