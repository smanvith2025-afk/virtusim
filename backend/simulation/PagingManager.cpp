#include "simulation/PagingManager.hpp"

#include <algorithm>
#include <cctype>
#include <limits>
#include <map>
#include <set>
#include <sstream>

namespace virtusim {

namespace {

std::string upperCopy(std::string s) {
    for (char& ch : s) {
        ch = static_cast<char>(std::toupper(static_cast<unsigned char>(ch)));
    }
    return s;
}

void validatePagingConfig(const PagingConfig& cfg) {
    if (cfg.frameCount < 4 || cfg.frameCount > 128)
        throw SimError(ErrorCode::InvalidArgument, "frameCount must be in [4, 128]");
    if (cfg.pageSizeKiB != 4 && cfg.pageSizeKiB != 16 && cfg.pageSizeKiB != 64 && cfg.pageSizeKiB != 2048)
        throw SimError(ErrorCode::InvalidArgument, "pageSizeKiB must be 4, 16, 64, or 2048 (2 MiB)");
    if (cfg.avgObjectBytes < 64 || cfg.avgObjectBytes > 1048576)
        throw SimError(ErrorCode::InvalidArgument, "avgObjectBytes must be in [64, 1048576]");
    if (cfg.workingSetWindow < 2 || cfg.workingSetWindow > 64)
        throw SimError(ErrorCode::InvalidArgument, "workingSetWindow must be in [2, 64]");
}

std::uint64_t defaultHashFor(Id vmId, std::uint64_t vpn) noexcept {
    // Low VPNs (0, 1) simulate shared zero-pages / common guest libraries across VMs for KSM.
    if (vpn <= 1) return 0xC0FFE000ULL + vpn;
    return 0xA5A50000ULL ^ (static_cast<std::uint64_t>(vmId) << 16) ^ vpn;
}

}  // namespace

const char* toString(PageReplacementAlgorithm a) noexcept {
    switch (a) {
        case PageReplacementAlgorithm::FIFO: return "FIFO";
        case PageReplacementAlgorithm::LRU: return "LRU";
        case PageReplacementAlgorithm::OPT: return "OPT";
        case PageReplacementAlgorithm::Clock: return "CLOCK";
    }
    return "CLOCK";
}

PageReplacementAlgorithm parsePageReplacementAlgorithm(const std::string& s) {
    const std::string u = upperCopy(s);
    if (u == "FIFO") return PageReplacementAlgorithm::FIFO;
    if (u == "LRU") return PageReplacementAlgorithm::LRU;
    if (u == "OPT" || u == "OPTIMAL") return PageReplacementAlgorithm::OPT;
    if (u == "CLOCK" || u == "SECOND_CHANCE") return PageReplacementAlgorithm::Clock;
    throw SimError(ErrorCode::InvalidArgument,
                   "invalid page replacement algorithm '" + s + "' (expected FIFO, LRU, OPT, CLOCK)");
}

bool PhysicalFrame::hasMapping(Id vmId, std::uint64_t pageVpn) const noexcept {
    if (!occupied) return false;
    if (ownerVmId.has_value() && vpn.has_value() && *ownerVmId == vmId && *vpn == pageVpn) return true;
    for (const auto& alias : sharedAliases) {
        if (alias.first == vmId && alias.second == pageVpn) return true;
    }
    return false;
}

PagingManager::PagingManager(PagingConfig cfg) { reset(cfg); }

void PagingManager::reset(PagingConfig cfg) {
    if (cfg.pageSizeKiB == 2048) cfg.hugePagesEnabled = true;
    validatePagingConfig(cfg);
    config_ = cfg;
    frames_.clear();
    frames_.resize(config_.frameCount);
    for (std::uint32_t i = 0; i < config_.frameCount; ++i) {
        frames_[i].frameNumber = i;
    }
    swapSlots_.clear();
    quotas_.clear();
    history_.clear();
    recentAccessWindow_.clear();
    metrics_ = PagingMetrics{};
    clockHand_ = 0;
    accessCounter_ = 0;
    stepCounter_ = 0;
    lastComparison_.reset();
    seedDefaultFrames(0);
}

void PagingManager::configure(const PagingConfig& cfg, Tick nowTick) {
    PagingConfig normalized = cfg;
    if (normalized.pageSizeKiB == 2048) normalized.hugePagesEnabled = true;
    validatePagingConfig(normalized);
    const bool frameCountChanged = (normalized.frameCount != config_.frameCount);
    config_ = normalized;
    if (frameCountChanged) {
        if (config_.frameCount < frames_.size()) {
            frames_.resize(config_.frameCount);
        } else {
            const std::uint32_t oldSize = static_cast<std::uint32_t>(frames_.size());
            frames_.resize(config_.frameCount);
            for (std::uint32_t i = oldSize; i < config_.frameCount; ++i) {
                frames_[i].frameNumber = i;
            }
        }
        clockHand_ = clockHand_ % config_.frameCount;
    }
    for (VmPagingQuota& q : quotas_) {
        if (q.maxFrames > config_.frameCount) q.maxFrames = config_.frameCount;
        if (q.balloonInflatedFrames >= q.maxFrames) q.balloonInflatedFrames = q.maxFrames > 1 ? q.maxFrames - 1 : 0;
    }
    recomputeMetricsAndQuotas();
    emit(EventType::PagingConfigured, std::nullopt, config_.frameCount,
         std::string("paging configured: algorithm=") + toString(config_.algorithm) +
             ", frames=" + std::to_string(config_.frameCount) + ", pageSize=" +
             std::to_string(config_.pageSizeKiB) + " KiB",
         nowTick);
}

void PagingManager::seedDefaultFrames(Tick nowTick) {
    // Give VM 1 and VM 2 balanced initial quotas so single-VM replacement & KSM work out of the box.
    VmPagingQuota& q1 = ensureQuota(1);
    q1.maxFrames = std::min<std::uint32_t>(config_.frameCount, std::max<std::uint32_t>(4, config_.frameCount / 2));
    VmPagingQuota& q2 = ensureQuota(2);
    q2.maxFrames = std::min<std::uint32_t>(config_.frameCount, std::max<std::uint32_t>(4, config_.frameCount / 2));

    // Seed 2 frames for VM 1 and 2 for VM 2 with shared zero/library hashes at VPN 0..1 for KSM exploration.
    const std::pair<Id, std::uint64_t> seeds[] = {{1, 0}, {1, 1}, {2, 0}, {2, 1}};
    for (std::size_t i = 0; i < 4 && i < frames_.size(); ++i) {
        PhysicalFrame& f = frames_[i];
        f.occupied = true;
        f.ownerVmId = seeds[i].first;
        f.vpn = seeds[i].second;
        f.referenced = true;
        f.dirty = false;
        f.hugePage = config_.hugePagesEnabled || config_.pageSizeKiB == 2048;
        f.cowShared = false;
        f.refCount = 1;
        f.loadedOrder = ++accessCounter_;
        f.lastAccessOrder = f.loadedOrder;
        f.loadedTick = nowTick;
        f.contentHash = defaultHashFor(seeds[i].first, seeds[i].second);
    }
    recomputeMetricsAndQuotas();
}

VmPagingQuota& PagingManager::ensureQuota(Id vmId) {
    if (vmId == 0) throw SimError(ErrorCode::InvalidArgument, "vmId must be >= 1");
    for (VmPagingQuota& q : quotas_) {
        if (q.vmId == vmId) return q;
    }
    VmPagingQuota q;
    q.vmId = vmId;
    q.maxFrames = std::min<std::uint32_t>(config_.frameCount, std::max<std::uint32_t>(4, config_.frameCount / 2));
    quotas_.push_back(q);
    std::sort(quotas_.begin(), quotas_.end(), [](const VmPagingQuota& a, const VmPagingQuota& b) {
        return a.vmId < b.vmId;
    });
    for (VmPagingQuota& item : quotas_) {
        if (item.vmId == vmId) return item;
    }
    return quotas_.back();
}

const VmPagingQuota* PagingManager::findQuota(Id vmId) const noexcept {
    for (const VmPagingQuota& q : quotas_) {
        if (q.vmId == vmId) return &q;
    }
    return nullptr;
}

std::uint32_t PagingManager::findFreeFrameIndex() const noexcept {
    for (std::uint32_t i = 0; i < static_cast<std::uint32_t>(frames_.size()); ++i) {
        if (!frames_[i].occupied) return i;
    }
    return static_cast<std::uint32_t>(frames_.size());
}

std::uint32_t PagingManager::selectVictimFrame(std::optional<Id> restrictToVmId,
                                                 PageReplacementAlgorithm alg,
                                                 const std::vector<std::uint64_t>& futureSequence) {
    std::vector<std::uint32_t> candidates;
    for (std::uint32_t i = 0; i < static_cast<std::uint32_t>(frames_.size()); ++i) {
        const PhysicalFrame& f = frames_[i];
        if (!f.occupied) continue;
        if (!restrictToVmId.has_value() || (f.ownerVmId.has_value() && *f.ownerVmId == *restrictToVmId)) {
            candidates.push_back(i);
        }
    }
    if (candidates.empty()) {
        // Fallback across all occupied frames if restricted VM held only aliases
        for (std::uint32_t i = 0; i < static_cast<std::uint32_t>(frames_.size()); ++i) {
            if (frames_[i].occupied) candidates.push_back(i);
        }
    }
    if (candidates.empty()) return 0;

    if (alg == PageReplacementAlgorithm::FIFO) {
        std::uint32_t best = candidates.front();
        for (std::uint32_t idx : candidates) {
            if (frames_[idx].loadedOrder < frames_[best].loadedOrder) best = idx;
        }
        return best;
    }

    if (alg == PageReplacementAlgorithm::LRU) {
        std::uint32_t best = candidates.front();
        for (std::uint32_t idx : candidates) {
            if (frames_[idx].lastAccessOrder < frames_[best].lastAccessOrder) best = idx;
        }
        return best;
    }

    if (alg == PageReplacementAlgorithm::OPT) {
        std::uint32_t best = candidates.front();
        std::size_t farthestUse = 0;
        for (std::uint32_t idx : candidates) {
            std::size_t nextDist = std::numeric_limits<std::size_t>::max();
            if (frames_[idx].vpn.has_value()) {
                for (std::size_t j = 0; j < futureSequence.size(); ++j) {
                    if (futureSequence[j] == *frames_[idx].vpn) {
                        nextDist = j + 1;
                        break;
                    }
                }
            }
            if (nextDist > farthestUse) {
                farthestUse = nextDist;
                best = idx;
            }
        }
        return best;
    }

    // Clock (Second-Chance): scan circularly from clockHand_, clearing R=1 on the way.
    const std::uint32_t n = static_cast<std::uint32_t>(frames_.size());
    auto isCandidate = [&](std::uint32_t idx) {
        return std::find(candidates.begin(), candidates.end(), idx) != candidates.end();
    };
    for (std::uint32_t sweep = 0; sweep < n * 2; ++sweep) {
        const std::uint32_t idx = (clockHand_ + sweep) % n;
        if (!frames_[idx].occupied || !isCandidate(idx)) continue;
        if (frames_[idx].referenced) {
            frames_[idx].referenced = false;
        } else {
            clockHand_ = (idx + 1) % n;
            return idx;
        }
    }
    const std::uint32_t fallback = candidates.front();
    clockHand_ = (fallback + 1) % n;
    return fallback;
}

void PagingManager::recordSwapOut(Id vmId, std::uint64_t vpn, bool dirty, Tick nowTick) {
    for (SwapSlot& slot : swapSlots_) {
        if (slot.vmId == vmId && slot.vpn == vpn) {
            slot.dirty = dirty;
            if (dirty) ++slot.writebackCount;
            slot.lastSwappedTick = nowTick;
            return;
        }
    }
    SwapSlot slot;
    slot.vmId = vmId;
    slot.vpn = vpn;
    slot.dirty = dirty;
    slot.writebackCount = dirty ? 1 : 0;
    slot.lastSwappedTick = nowTick;
    swapSlots_.push_back(slot);
}

bool PagingManager::consumeSwapSlot(Id vmId, std::uint64_t vpn) noexcept {
    for (auto it = swapSlots_.begin(); it != swapSlots_.end(); ++it) {
        if (it->vmId == vmId && it->vpn == vpn) {
            swapSlots_.erase(it);
            return true;
        }
    }
    return false;
}

void PagingManager::evictFrameAt(std::uint32_t frameIdx, Id initiatorVmId, Tick nowTick,
                                 std::optional<Id>& outEvictedVmId, std::optional<std::uint64_t>& outEvictedVpn,
                                 bool& outDirtyWriteback) {
    PhysicalFrame& f = frames_[frameIdx];
    if (!f.occupied) return;

    outEvictedVmId = f.ownerVmId;
    outEvictedVpn = f.vpn;
    outDirtyWriteback = f.dirty;
    ++metrics_.evictions;
    if (f.dirty) ++metrics_.dirtyWritebacks;

    if (f.ownerVmId && f.vpn) {
        recordSwapOut(*f.ownerVmId, *f.vpn, f.dirty, nowTick);
        if (shootdownCb_) {
            shootdownCb_(*f.ownerVmId, *f.vpn, "evicted from physical frame #" + std::to_string(f.frameNumber), nowTick);
        }
    }
    for (const auto& alias : f.sharedAliases) {
        recordSwapOut(alias.first, alias.second, false, nowTick);
        if (shootdownCb_) {
            shootdownCb_(alias.first, alias.second,
                         "shared CoW frame #" + std::to_string(f.frameNumber) + " evicted", nowTick);
        }
    }

    const std::string detail = "VM " + std::to_string(initiatorVmId) + " evicted frame #" +
                               std::to_string(f.frameNumber) + " (owner VM " +
                               std::to_string(f.ownerVmId.value_or(0)) + " VPN " +
                               std::to_string(f.vpn.value_or(0)) + (f.dirty ? ", dirty->swap)" : ", clean)");
    emit(EventType::PageReplaced, initiatorVmId, f.frameNumber, detail, nowTick);

    f.occupied = false;
    f.ownerVmId.reset();
    f.vpn.reset();
    f.referenced = false;
    f.dirty = false;
    f.hugePage = false;
    f.cowShared = false;
    f.refCount = 0;
    f.loadedOrder = 0;
    f.lastAccessOrder = 0;
    f.loadedTick = 0;
    f.contentHash = 0;
    f.sharedAliases.clear();
}

void PagingManager::recordWorkingSetAccess(Id vmId, std::uint64_t vpn) {
    recentAccessWindow_.emplace_back(vmId, vpn);
    if (recentAccessWindow_.size() > config_.workingSetWindow * 4) {
        recentAccessWindow_.erase(recentAccessWindow_.begin());
    }
}

std::uint32_t PagingManager::computeWorkingSetSize(Id vmId) const {
    std::set<std::uint64_t> uniqueVpns;
    std::uint32_t seenForVm = 0;
    for (auto it = recentAccessWindow_.rbegin(); it != recentAccessWindow_.rend(); ++it) {
        if (it->first == vmId) {
            uniqueVpns.insert(it->second);
            ++seenForVm;
            if (seenForVm >= config_.workingSetWindow) break;
        }
    }
    return static_cast<std::uint32_t>(uniqueVpns.size());
}

void PagingManager::recomputeMetricsAndQuotas() {
    std::uint32_t used = 0;
    std::uint32_t shared = 0;
    for (const PhysicalFrame& f : frames_) {
        if (f.occupied) {
            ++used;
            if (f.cowShared || f.refCount > 1) ++shared;
        }
    }
    const std::uint32_t total = static_cast<std::uint32_t>(frames_.size());
    metrics_.usedFrames = used;
    metrics_.freeFrames = total - used;
    metrics_.sharedFrames = shared;
    metrics_.swapUsed = static_cast<std::uint32_t>(swapSlots_.size());

    if (metrics_.totalAccesses > 0) {
        metrics_.hitRatio = static_cast<double>(metrics_.pageHits) / static_cast<double>(metrics_.totalAccesses);
        metrics_.faultRate = static_cast<double>(metrics_.pageFaults) / static_cast<double>(metrics_.totalAccesses);
    } else {
        metrics_.hitRatio = 0.0;
        metrics_.faultRate = 0.0;
    }

    // Internal fragmentation reflects unused bytes within allocated fixed-size frames.
    const std::uint64_t pageBytes = static_cast<std::uint64_t>(config_.pageSizeKiB) * 1024ULL;
    const double avgUsedFrac = std::min(1.0, static_cast<double>(config_.avgObjectBytes) / static_cast<double>(pageBytes));
    metrics_.internalFragmentationPct = (used == 0) ? 0.0 : (1.0 - avgUsedFrac) * 100.0;

    // External fragmentation among free frames (1 - largest contiguous free block / total free frames).
    if (metrics_.freeFrames == 0) {
        metrics_.externalFragmentationPct = 0.0;
    } else {
        std::uint32_t maxRun = 0;
        std::uint32_t curRun = 0;
        for (const PhysicalFrame& f : frames_) {
            if (!f.occupied) {
                ++curRun;
                if (curRun > maxRun) maxRun = curRun;
            } else {
                curRun = 0;
            }
        }
        metrics_.externalFragmentationPct =
            (1.0 - static_cast<double>(maxRun) / static_cast<double>(metrics_.freeFrames)) * 100.0;
    }

    std::uint32_t maxWs = 0;
    bool anyThrashing = false;
    for (VmPagingQuota& q : quotas_) {
        std::uint32_t res = 0;
        std::uint32_t dirty = 0;
        std::uint32_t cow = 0;
        for (const PhysicalFrame& f : frames_) {
            if (!f.occupied) continue;
            if (f.ownerVmId == q.vmId) {
                ++res;
                if (f.dirty) ++dirty;
                if (f.cowShared) ++cow;
            } else {
                for (const auto& alias : f.sharedAliases) {
                    if (alias.first == q.vmId) ++cow;
                }
            }
        }
        std::uint32_t swapped = 0;
        for (const SwapSlot& s : swapSlots_) {
            if (s.vmId == q.vmId) ++swapped;
        }
        q.residentFrames = res;
        q.dirtyFrames = dirty;
        q.cowSharedPages = cow;
        q.swappedPages = swapped;
        q.workingSetSize = computeWorkingSetSize(q.vmId);
        const std::uint32_t eff = q.effectiveLimit();
        q.pressurePct = std::min(100.0, (static_cast<double>(res) / static_cast<double>(eff)) * 100.0);
        q.thrashingDetected = (q.workingSetSize > eff);
        maxWs = std::max(maxWs, q.workingSetSize);
        if (q.thrashingDetected) anyThrashing = true;
    }
    metrics_.workingSetSize = maxWs;
    metrics_.thrashingDetected = anyThrashing;
}

PagingStepRecord PagingManager::accessPage(Id vmId, std::uint64_t vpn, bool write, Tick nowTick,
                                           const std::vector<std::uint64_t>& futureSequence,
                                           std::optional<std::uint64_t> contentHash,
                                           std::optional<PageReplacementAlgorithm> overrideAlg) {
    VmPagingQuota& quota = ensureQuota(vmId);
    const PageReplacementAlgorithm alg = overrideAlg.value_or(config_.algorithm);
    ++accessCounter_;
    ++metrics_.totalAccesses;
    recordWorkingSetAccess(vmId, vpn);

    PagingStepRecord step;
    step.stepIndex = ++stepCounter_;
    step.tick = nowTick;
    step.vmId = vmId;
    step.vpn = vpn;
    step.write = write;
    step.algorithm = toString(alg);

    // Check if (vmId, vpn) already resides in a physical frame (owned or CoW alias).
    std::optional<std::uint32_t> hitIdx;
    for (std::uint32_t i = 0; i < static_cast<std::uint32_t>(frames_.size()); ++i) {
        if (frames_[i].hasMapping(vmId, vpn)) {
            hitIdx = i;
            break;
        }
    }

    if (hitIdx.has_value()) {
        PhysicalFrame& f = frames_[*hitIdx];
        // Writing to a CoW-shared frame triggers Copy-on-Write break if refCount > 1!
        if (write && f.cowShared && f.refCount > 1) {
            ++metrics_.pageFaults;
            ++metrics_.cowFaults;
            step.pageFault = true;
            step.cowBreak = true;

            // Detach caller from the shared frame
            if (f.ownerVmId == vmId && f.vpn == vpn && !f.sharedAliases.empty()) {
                f.ownerVmId = f.sharedAliases.front().first;
                f.vpn = f.sharedAliases.front().second;
                f.sharedAliases.erase(f.sharedAliases.begin());
            } else {
                f.sharedAliases.erase(std::remove_if(f.sharedAliases.begin(), f.sharedAliases.end(),
                                                     [vmId, vpn](const std::pair<Id, std::uint64_t>& a) {
                                                         return a.first == vmId && a.second == vpn;
                                                     }),
                                      f.sharedAliases.end());
            }
            if (f.refCount > 0) --f.refCount;
            if (f.refCount <= 1) f.cowShared = false;

            // Allocate private frame (either free frame or via replacement)
            const std::uint32_t vmResident = quota.residentFrames;
            std::uint32_t dstIdx = findFreeFrameIndex();
            bool needEvict = (dstIdx >= frames_.size()) || (vmResident >= quota.effectiveLimit());
            if (needEvict) {
                const std::optional<Id> scopeVm =
                    (vmResident >= quota.effectiveLimit()) ? std::optional<Id>(vmId) : std::nullopt;
                dstIdx = selectVictimFrame(scopeVm, alg, futureSequence);
                evictFrameAt(dstIdx, vmId, nowTick, step.evictedVmId, step.evictedVpn, step.dirtyWriteback);
            }

            PhysicalFrame& priv = frames_[dstIdx];
            priv.occupied = true;
            priv.ownerVmId = vmId;
            priv.vpn = vpn;
            priv.referenced = true;
            priv.dirty = true;
            priv.hugePage = config_.hugePagesEnabled || config_.pageSizeKiB == 2048;
            priv.cowShared = false;
            priv.refCount = 1;
            priv.loadedOrder = accessCounter_;
            priv.lastAccessOrder = accessCounter_;
            priv.loadedTick = nowTick;
            priv.contentHash = contentHash.value_or(defaultHashFor(vmId, vpn) ^ 0x1ULL);

            step.frameNumber = priv.frameNumber;
            step.action = "COW_COPY_ON_WRITE";
            step.explanation = "Write to CoW-shared frame #" + std::to_string(f.frameNumber) +
                               " allocated private writable frame #" + std::to_string(priv.frameNumber) +
                               " for VM " + std::to_string(vmId) + " VPN " + std::to_string(vpn);
            if (shootdownCb_) {
                shootdownCb_(vmId, vpn, "CoW private frame allocation", nowTick);
            }
        } else {
            ++metrics_.pageHits;
            f.referenced = true;
            if (write) f.dirty = true;
            f.lastAccessOrder = accessCounter_;
            step.hit = true;
            step.frameNumber = f.frameNumber;
            step.action = "HIT";
            step.explanation = "Page hit in frame #" + std::to_string(f.frameNumber) + " (R=1" +
                               (f.dirty ? ", D=1)" : ", clean)");
        }
    } else {
        // Page fault: load from swap (if present) or allocate zero/fresh page.
        ++metrics_.pageFaults;
        step.pageFault = true;
        step.swapIn = consumeSwapSlot(vmId, vpn);
        if (step.swapIn) ++metrics_.swapIns;

        // Recompute VM resident count cleanly before enforcing per-VM quota limit.
        std::uint32_t vmResident = 0;
        for (const PhysicalFrame& f : frames_) {
            if (f.occupied && f.ownerVmId == vmId) ++vmResident;
        }

        std::uint32_t targetIdx = findFreeFrameIndex();
        const bool overVmLimit = (vmResident >= quota.effectiveLimit());
        const bool poolFull = (targetIdx >= frames_.size());

        if (poolFull || overVmLimit) {
            const std::optional<Id> scopeVm = overVmLimit ? std::optional<Id>(vmId) : std::nullopt;
            targetIdx = selectVictimFrame(scopeVm, alg, futureSequence);
            evictFrameAt(targetIdx, vmId, nowTick, step.evictedVmId, step.evictedVpn, step.dirtyWriteback);
            step.action = std::string("REPLACE_") + toString(alg);
        } else {
            step.action = step.swapIn ? "SWAP_IN" : "FREE_FRAME";
        }

        PhysicalFrame& dst = frames_[targetIdx];
        dst.occupied = true;
        dst.ownerVmId = vmId;
        dst.vpn = vpn;
        dst.referenced = true;
        dst.dirty = write;
        dst.hugePage = config_.hugePagesEnabled || config_.pageSizeKiB == 2048;
        dst.cowShared = false;
        dst.refCount = 1;
        dst.loadedOrder = accessCounter_;
        dst.lastAccessOrder = accessCounter_;
        dst.loadedTick = nowTick;
        dst.contentHash = contentHash.value_or(defaultHashFor(vmId, vpn));

        step.frameNumber = dst.frameNumber;
        std::ostringstream oss;
        oss << (step.swapIn ? "Swap-in fault " : "Demand-paging fault ") << "for VM " << vmId << " VPN " << vpn;
        if (step.evictedVpn.has_value()) {
            oss << ": replaced VM " << step.evictedVmId.value_or(0) << " VPN " << *step.evictedVpn << " via "
                << toString(alg) << " in frame #" << dst.frameNumber;
            if (step.dirtyWriteback) oss << " (dirty page written back to swap)";
        } else {
            oss << ": mapped into free frame #" << dst.frameNumber;
        }
        step.explanation = oss.str();
    }

    recomputeMetricsAndQuotas();
    if (const VmPagingQuota* q = findQuota(vmId)) {
        step.workingSetSize = q->workingSetSize;
        step.thrashing = q->thrashingDetected;
    }
    step.clockHandAfter = clockHand_;

    history_.push_back(step);
    if (history_.size() > 256) history_.erase(history_.begin());
    return step;
}

std::vector<PagingStepRecord> PagingManager::runTrace(Id vmId, const std::vector<std::uint64_t>& vpnSequence,
                                                      bool includeWrites, Tick nowTick,
                                                      std::optional<PageReplacementAlgorithm> overrideAlg) {
    if (vpnSequence.empty())
        throw SimError(ErrorCode::InvalidArgument, "vpnSequence must not be empty");
    if (vpnSequence.size() > 128)
        throw SimError(ErrorCode::InvalidArgument, "vpnSequence max length is 128");

    std::vector<PagingStepRecord> out;
    out.reserve(vpnSequence.size());
    for (std::size_t i = 0; i < vpnSequence.size(); ++i) {
        std::vector<std::uint64_t> future;
        if (i + 1 < vpnSequence.size()) {
            future.assign(vpnSequence.begin() + static_cast<std::ptrdiff_t>(i + 1), vpnSequence.end());
        }
        const bool isWrite = includeWrites && ((i % 4) == 2);
        out.push_back(accessPage(vmId, vpnSequence[i], isWrite, nowTick, future, std::nullopt, overrideAlg));
    }
    return out;
}

PagingComparisonReport PagingManager::compareAlgorithms(Id vmId, const std::vector<std::uint64_t>& vpnSequence,
                                                        Tick nowTick) {
    if (vpnSequence.empty())
        throw SimError(ErrorCode::InvalidArgument, "vpnSequence must not be empty");
    if (vpnSequence.size() > 128)
        throw SimError(ErrorCode::InvalidArgument, "vpnSequence max length is 128");

    PagingComparisonReport rep;
    rep.vmId = vmId;
    rep.frameCount = config_.frameCount;
    rep.sequence = vpnSequence;

    const PageReplacementAlgorithm algs[] = {
        PageReplacementAlgorithm::FIFO,
        PageReplacementAlgorithm::LRU,
        PageReplacementAlgorithm::OPT,
        PageReplacementAlgorithm::Clock,
    };

    const VmPagingQuota* liveQuota = findQuota(vmId);
    const std::uint32_t cap = liveQuota ? liveQuota->effectiveLimit() : config_.frameCount;

    for (PageReplacementAlgorithm alg : algs) {
        PagingConfig isolatedCfg = config_;
        isolatedCfg.algorithm = alg;
        // Build an isolated PagingManager with empty frame pool so cold-start comparison is pure & fair.
        PagingManager sim(isolatedCfg);
        sim.frames_.assign(config_.frameCount, PhysicalFrame{});
        for (std::uint32_t i = 0; i < config_.frameCount; ++i) {
            sim.frames_[i].frameNumber = i;
        }
        sim.quotas_.clear();
        sim.swapSlots_.clear();
        sim.history_.clear();
        sim.recentAccessWindow_.clear();
        sim.metrics_ = PagingMetrics{};
        sim.setVmQuota(vmId, cap, nowTick);

        auto trace = sim.runTrace(vmId, vpnSequence, true, nowTick, alg);

        PagingAlgorithmResult ar;
        ar.algorithm = toString(alg);
        ar.accesses = sim.metrics().totalAccesses;
        ar.hits = sim.metrics().pageHits;
        ar.pageFaults = sim.metrics().pageFaults;
        ar.evictions = sim.metrics().evictions;
        ar.dirtyWritebacks = sim.metrics().dirtyWritebacks;
        ar.hitRatio = sim.metrics().hitRatio;
        ar.faultRate = sim.metrics().faultRate;
        ar.trace = std::move(trace);
        rep.runs.push_back(std::move(ar));
    }

    if (rep.runs.size() == 4) {
        rep.summary = "FIFO=" + std::to_string(rep.runs[0].pageFaults) + " faults, LRU=" +
                      std::to_string(rep.runs[1].pageFaults) + " faults, OPT=" +
                      std::to_string(rep.runs[2].pageFaults) + " faults, CLOCK=" +
                      std::to_string(rep.runs[3].pageFaults) + " faults across " +
                      std::to_string(vpnSequence.size()) + " accesses (effective limit " +
                      std::to_string(cap) + " frames).";
    }
    lastComparison_ = rep;
    return rep;
}

VmPagingQuota PagingManager::adjustBalloon(Id vmId, std::int32_t deltaFrames, Tick nowTick) {
    VmPagingQuota& q = ensureQuota(vmId);
    const std::int64_t nextBalloon = static_cast<std::int64_t>(q.balloonInflatedFrames) + deltaFrames;
    const std::int64_t maxAllowed = (q.maxFrames > 1) ? static_cast<std::int64_t>(q.maxFrames - 1) : 0;
    if (nextBalloon < 0 || nextBalloon > maxAllowed)
        throw SimError(ErrorCode::InvalidArgument,
                       "balloon frames must remain in [0, " + std::to_string(maxAllowed) + "] for VM " +
                           std::to_string(vmId));
    q.balloonInflatedFrames = static_cast<std::uint32_t>(nextBalloon);

    // Reclaim excess resident frames for this VM immediately when balloon inflates.
    const std::uint32_t targetLimit = q.effectiveLimit();
    std::uint32_t resident = 0;
    for (const PhysicalFrame& f : frames_) {
        if (f.occupied && f.ownerVmId == vmId) ++resident;
    }
    std::uint32_t reclaimed = 0;
    while (resident > targetLimit) {
        const std::uint32_t victimIdx = selectVictimFrame(vmId, config_.algorithm, {});
        if (!frames_[victimIdx].occupied) break;
        std::optional<Id> evVm;
        std::optional<std::uint64_t> evVpn;
        bool dWb = false;
        evictFrameAt(victimIdx, vmId, nowTick, evVm, evVpn, dWb);
        --resident;
        ++reclaimed;
    }
    if (reclaimed > 0) metrics_.balloonReclaimedFrames += reclaimed;

    recomputeMetricsAndQuotas();
    emit(EventType::MemoryBalloonAdjusted, vmId, q.balloonInflatedFrames,
         "VM " + std::to_string(vmId) + " balloon set to " + std::to_string(q.balloonInflatedFrames) +
             " frames (effective limit=" + std::to_string(q.effectiveLimit()) + ", reclaimed=" +
             std::to_string(reclaimed) + ")",
         nowTick);

    for (const VmPagingQuota& item : quotas_) {
        if (item.vmId == vmId) return item;
    }
    return q;
}

VmPagingQuota PagingManager::setVmQuota(Id vmId, std::uint32_t maxFrames, Tick nowTick) {
    if (maxFrames < 1 || maxFrames > config_.frameCount)
        throw SimError(ErrorCode::InvalidArgument,
                       "vm maxFrames must be in [1, " + std::to_string(config_.frameCount) + "]");
    VmPagingQuota& q = ensureQuota(vmId);
    q.maxFrames = maxFrames;
    if (q.balloonInflatedFrames >= q.maxFrames) {
        q.balloonInflatedFrames = q.maxFrames > 1 ? (q.maxFrames - 1) : 0;
    }

    const std::uint32_t limit = q.effectiveLimit();
    std::uint32_t resident = 0;
    for (const PhysicalFrame& f : frames_) {
        if (f.occupied && f.ownerVmId == vmId) ++resident;
    }
    while (resident > limit) {
        const std::uint32_t victimIdx = selectVictimFrame(vmId, config_.algorithm, {});
        if (!frames_[victimIdx].occupied) break;
        std::optional<Id> evVm;
        std::optional<std::uint64_t> evVpn;
        bool dWb = false;
        evictFrameAt(victimIdx, vmId, nowTick, evVm, evVpn, dWb);
        --resident;
    }
    recomputeMetricsAndQuotas();
    for (const VmPagingQuota& item : quotas_) {
        if (item.vmId == vmId) return item;
    }
    return q;
}

KsmScanResult PagingManager::runKsmScan(Tick nowTick) {
    std::map<std::uint64_t, std::vector<std::uint32_t>> byHash;
    for (std::uint32_t i = 0; i < static_cast<std::uint32_t>(frames_.size()); ++i) {
        const PhysicalFrame& f = frames_[i];
        if (f.occupied && !f.dirty && f.contentHash != 0) {
            byHash[f.contentHash].push_back(i);
        }
    }

    KsmScanResult res;
    for (const auto& kv : byHash) {
        const auto& idxs = kv.second;
        if (idxs.size() < 2) continue;
        ++res.duplicateGroupsFound;
        PhysicalFrame& primary = frames_[idxs.front()];
        for (std::size_t k = 1; k < idxs.size(); ++k) {
            PhysicalFrame& dup = frames_[idxs[k]];
            if (dup.ownerVmId && dup.vpn && !primary.hasMapping(*dup.ownerVmId, *dup.vpn)) {
                primary.sharedAliases.emplace_back(*dup.ownerVmId, *dup.vpn);
                ++primary.refCount;
                primary.cowShared = true;
                ++res.pagesShared;
            }
            for (const auto& alias : dup.sharedAliases) {
                if (!primary.hasMapping(alias.first, alias.second)) {
                    primary.sharedAliases.push_back(alias);
                    ++primary.refCount;
                    primary.cowShared = true;
                    ++res.pagesShared;
                }
            }
            dup.occupied = false;
            dup.ownerVmId.reset();
            dup.vpn.reset();
            dup.referenced = false;
            dup.dirty = false;
            dup.cowShared = false;
            dup.refCount = 0;
            dup.contentHash = 0;
            dup.sharedAliases.clear();
            ++res.framesReclaimed;
        }
    }

    if (res.framesReclaimed > 0) {
        metrics_.ksmMergedPages += res.pagesShared;
        metrics_.ksmFramesSaved += res.framesReclaimed;
        emit(EventType::KsmPagesDeduplicated, std::nullopt, res.framesReclaimed,
             "KSM deduplicated " + std::to_string(res.duplicateGroupsFound) + " page groups, saving " +
                 std::to_string(res.framesReclaimed) + " physical frames",
             nowTick);
    }
    res.detail = res.framesReclaimed > 0
                     ? ("Merged " + std::to_string(res.pagesShared) + " duplicate pages across " +
                        std::to_string(res.duplicateGroupsFound) + " groups; reclaimed " +
                        std::to_string(res.framesReclaimed) + " frames.")
                     : "No clean identical pages found to deduplicate.";
    recomputeMetricsAndQuotas();
    return res;
}

std::uint32_t PagingManager::seedCowFork(Id sourceVmId, Id targetVmId, std::uint32_t pageCount, Tick nowTick) {
    ensureQuota(targetVmId);
    std::uint32_t shared = 0;
    for (PhysicalFrame& f : frames_) {
        if (shared >= pageCount) break;
        if (f.occupied && f.ownerVmId == sourceVmId && f.vpn.has_value()) {
            if (!f.hasMapping(targetVmId, *f.vpn)) {
                f.sharedAliases.emplace_back(targetVmId, *f.vpn);
                f.cowShared = true;
                if (f.refCount == 0) f.refCount = 1;
                ++f.refCount;
                ++shared;
            }
        }
    }
    if (shared > 0) {
        emit(EventType::KsmPagesDeduplicated, targetVmId, shared,
             "CoW fork linked " + std::to_string(shared) + " shared pages from VM " +
                 std::to_string(sourceVmId) + " -> VM " + std::to_string(targetVmId),
             nowTick);
    }
    recomputeMetricsAndQuotas();
    return shared;
}

std::uint32_t PagingManager::releaseVmFrames(Id vmId, Tick nowTick) {
    std::uint32_t released = 0;
    for (PhysicalFrame& f : frames_) {
        if (!f.occupied) continue;
        // Remove aliases belonging to vmId first
        f.sharedAliases.erase(
            std::remove_if(f.sharedAliases.begin(), f.sharedAliases.end(),
                           [vmId, &f](const std::pair<Id, std::uint64_t>& alias) {
                               if (alias.first == vmId) {
                                   if (f.refCount > 0) --f.refCount;
                                   return true;
                               }
                               return false;
                           }),
            f.sharedAliases.end());
        if (f.ownerVmId == vmId) {
            if (!f.sharedAliases.empty()) {
                f.ownerVmId = f.sharedAliases.front().first;
                f.vpn = f.sharedAliases.front().second;
                f.sharedAliases.erase(f.sharedAliases.begin());
                if (f.refCount > 0) --f.refCount;
                if (f.refCount <= 1) f.cowShared = false;
            } else {
                f.occupied = false;
                f.ownerVmId.reset();
                f.vpn.reset();
                f.referenced = false;
                f.dirty = false;
                f.cowShared = false;
                f.refCount = 0;
                f.contentHash = 0;
                ++released;
            }
        } else if (f.refCount <= 1) {
            f.cowShared = false;
        }
    }
    swapSlots_.erase(std::remove_if(swapSlots_.begin(), swapSlots_.end(),
                                    [vmId](const SwapSlot& s) { return s.vmId == vmId; }),
                     swapSlots_.end());
    quotas_.erase(std::remove_if(quotas_.begin(), quotas_.end(),
                                 [vmId](const VmPagingQuota& q) { return q.vmId == vmId; }),
                  quotas_.end());
    recomputeMetricsAndQuotas();
    if (released > 0) {
        emit(EventType::PagingConfigured, vmId, released,
             "Released " + std::to_string(released) + " physical frames for deleted VM " + std::to_string(vmId),
             nowTick);
    }
    return released;
}

void PagingManager::emit(EventType type, std::optional<Id> vmId, std::optional<std::uint64_t> value,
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
