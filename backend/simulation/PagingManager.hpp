#pragma once
#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "domain/Errors.hpp"
#include "domain/Types.hpp"
#include "simulation/Event.hpp"

namespace virtusim {

enum class PageReplacementAlgorithm { FIFO, LRU, OPT, Clock };
const char* toString(PageReplacementAlgorithm a) noexcept;
PageReplacementAlgorithm parsePageReplacementAlgorithm(const std::string& s);

struct PhysicalFrame {
    std::uint32_t frameNumber = 0;
    bool occupied = false;
    std::optional<Id> ownerVmId;
    std::optional<std::uint64_t> vpn;
    bool referenced = false;
    bool dirty = false;
    bool hugePage = false;
    bool cowShared = false;
    std::uint32_t refCount = 0;
    std::uint64_t loadedOrder = 0;
    std::uint64_t lastAccessOrder = 0;
    Tick loadedTick = 0;
    std::uint64_t contentHash = 0;
    std::vector<std::pair<Id, std::uint64_t>> sharedAliases;

    bool hasMapping(Id vmId, std::uint64_t pageVpn) const noexcept;
};

struct SwapSlot {
    Id vmId = 1;
    std::uint64_t vpn = 0;
    bool dirty = false;
    std::uint64_t writebackCount = 0;
    Tick lastSwappedTick = 0;
};

struct VmPagingQuota {
    Id vmId = 1;
    std::uint32_t maxFrames = 8;
    std::uint32_t balloonInflatedFrames = 0;
    std::uint32_t residentFrames = 0;
    std::uint32_t dirtyFrames = 0;
    std::uint32_t cowSharedPages = 0;
    std::uint32_t swappedPages = 0;
    std::uint32_t workingSetSize = 0;
    bool thrashingDetected = false;
    double pressurePct = 0.0;

    std::uint32_t effectiveLimit() const noexcept {
        return maxFrames > balloonInflatedFrames ? (maxFrames - balloonInflatedFrames) : 1u;
    }
};

struct PagingStepRecord {
    std::uint64_t stepIndex = 0;
    Tick tick = 0;
    Id vmId = 1;
    std::uint64_t vpn = 0;
    bool write = false;
    bool hit = false;
    bool pageFault = false;
    bool swapIn = false;
    bool dirtyWriteback = false;
    bool cowBreak = false;
    std::uint32_t frameNumber = 0;
    std::optional<Id> evictedVmId;
    std::optional<std::uint64_t> evictedVpn;
    std::uint32_t clockHandAfter = 0;
    std::uint32_t workingSetSize = 0;
    bool thrashing = false;
    std::string algorithm;
    std::string action;
    std::string explanation;
};

struct PagingConfig {
    PageReplacementAlgorithm algorithm = PageReplacementAlgorithm::Clock;
    std::uint32_t frameCount = 16;          // 4..128 host physical frames
    std::uint32_t pageSizeKiB = 4;          // 4, 16, 64, or 2048 (2 MiB)
    std::uint32_t avgObjectBytes = 3100;    // Used to model internal fragmentation
    std::uint32_t workingSetWindow = 8;     // Sliding window W for working-set tracking
    bool hugePagesEnabled = false;
    bool ksmAutoEnabled = true;
};

struct PagingMetrics {
    std::uint64_t totalAccesses = 0;
    std::uint64_t pageHits = 0;
    std::uint64_t pageFaults = 0;
    double hitRatio = 0.0;
    double faultRate = 0.0;
    std::uint64_t evictions = 0;
    std::uint64_t dirtyWritebacks = 0;
    std::uint64_t swapIns = 0;
    std::uint64_t cowFaults = 0;
    std::uint64_t ksmMergedPages = 0;
    std::uint64_t ksmFramesSaved = 0;
    std::uint64_t balloonReclaimedFrames = 0;
    double internalFragmentationPct = 0.0;
    double externalFragmentationPct = 0.0;
    std::uint32_t usedFrames = 0;
    std::uint32_t freeFrames = 0;
    std::uint32_t sharedFrames = 0;
    std::uint32_t swapUsed = 0;
    std::uint32_t workingSetSize = 0;
    bool thrashingDetected = false;
};

struct PagingAlgorithmResult {
    std::string algorithm;
    std::uint64_t accesses = 0;
    std::uint64_t hits = 0;
    std::uint64_t pageFaults = 0;
    std::uint64_t evictions = 0;
    std::uint64_t dirtyWritebacks = 0;
    double hitRatio = 0.0;
    double faultRate = 0.0;
    std::vector<PagingStepRecord> trace;
};

struct PagingComparisonReport {
    Id vmId = 1;
    std::uint32_t frameCount = 0;
    std::vector<std::uint64_t> sequence;
    std::vector<PagingAlgorithmResult> runs;
    std::string summary;
};

struct KsmScanResult {
    std::uint32_t duplicateGroupsFound = 0;
    std::uint32_t pagesShared = 0;
    std::uint32_t framesReclaimed = 0;
    std::string detail;
};

/// Paging, Physical Frame Pool, Replacement (FIFO/LRU/OPT/Clock), CoW, KSM & Ballooning coordinator.
class PagingManager {
public:
    using EventSink = std::function<void(SimEvent)>;
    using TlbShootdownCallback = std::function<void(Id vmId, std::uint64_t vpn, const std::string& reason, Tick nowTick)>;

    explicit PagingManager(PagingConfig cfg = {});

    void setEventSink(EventSink sink) { eventSink_ = std::move(sink); }
    void setTlbShootdownCallback(TlbShootdownCallback cb) { shootdownCb_ = std::move(cb); }

    void reset(PagingConfig cfg = {});
    void configure(const PagingConfig& cfg, Tick nowTick);

    const PagingConfig& config() const noexcept { return config_; }
    const std::vector<PhysicalFrame>& frames() const noexcept { return frames_; }
    const std::vector<SwapSlot>& swapSlots() const noexcept { return swapSlots_; }
    const std::vector<VmPagingQuota>& quotas() const noexcept { return quotas_; }
    const std::vector<PagingStepRecord>& history() const noexcept { return history_; }
    const PagingMetrics& metrics() const noexcept { return metrics_; }
    std::uint32_t clockHand() const noexcept { return clockHand_; }
    const std::optional<PagingComparisonReport>& lastComparison() const noexcept { return lastComparison_; }

    /// Seed initial educational frames for VM 1 & VM 2 (including matching hashes for KSM).
    void seedDefaultFrames(Tick nowTick = 0);

    /// Access a virtual page for VM `vmId`. Optionally supply remaining future VPNs (for OPT).
    PagingStepRecord accessPage(Id vmId, std::uint64_t vpn, bool write, Tick nowTick,
                                const std::vector<std::uint64_t>& futureSequence = {},
                                std::optional<std::uint64_t> contentHash = std::nullopt,
                                std::optional<PageReplacementAlgorithm> overrideAlg = std::nullopt);

    /// Execute a multi-step deterministic reference sequence against the live engine state.
    std::vector<PagingStepRecord> runTrace(Id vmId, const std::vector<std::uint64_t>& vpnSequence,
                                           bool includeWrites, Tick nowTick,
                                           std::optional<PageReplacementAlgorithm> overrideAlg = std::nullopt);

    /// Compare FIFO, LRU, OPT, and Clock on an identical reference sequence in isolated engines.
    PagingComparisonReport compareAlgorithms(Id vmId, const std::vector<std::uint64_t>& vpnSequence, Tick nowTick);

    /// Adjust guest memory balloon inflation (+ reclaims frames, - returns headroom).
    VmPagingQuota adjustBalloon(Id vmId, std::int32_t deltaFrames, Tick nowTick);

    /// Set a VM's maximum physical frame quota (triggers reclaim if over limit).
    VmPagingQuota setVmQuota(Id vmId, std::uint32_t maxFrames, Tick nowTick);

    /// Scan occupied frames for identical content hashes and merge into shared Copy-on-Write frames.
    KsmScanResult runKsmScan(Tick nowTick);

    /// Share up to `pageCount` frames from `sourceVmId` into `targetVmId` with Copy-on-Write semantics.
    std::uint32_t seedCowFork(Id sourceVmId, Id targetVmId, std::uint32_t pageCount, Tick nowTick);

    /// Free all frames and swap slots owned by a deleted VM.
    std::uint32_t releaseVmFrames(Id vmId, Tick nowTick);

private:
    VmPagingQuota& ensureQuota(Id vmId);
    const VmPagingQuota* findQuota(Id vmId) const noexcept;
    std::uint32_t findFreeFrameIndex() const noexcept;
    std::uint32_t selectVictimFrame(std::optional<Id> restrictToVmId,
                                    PageReplacementAlgorithm alg,
                                    const std::vector<std::uint64_t>& futureSequence);
    void evictFrameAt(std::uint32_t frameIdx, Id initiatorVmId, Tick nowTick,
                      std::optional<Id>& outEvictedVmId, std::optional<std::uint64_t>& outEvictedVpn,
                      bool& outDirtyWriteback);
    void recordSwapOut(Id vmId, std::uint64_t vpn, bool dirty, Tick nowTick);
    bool consumeSwapSlot(Id vmId, std::uint64_t vpn) noexcept;
    void recordWorkingSetAccess(Id vmId, std::uint64_t vpn);
    std::uint32_t computeWorkingSetSize(Id vmId) const;
    void recomputeMetricsAndQuotas();
    void emit(EventType type, std::optional<Id> vmId, std::optional<std::uint64_t> value,
              const std::string& detail, Tick nowTick);

    PagingConfig config_{};
    std::vector<PhysicalFrame> frames_;
    std::vector<SwapSlot> swapSlots_;
    std::vector<VmPagingQuota> quotas_;
    std::vector<PagingStepRecord> history_;
    std::vector<std::pair<Id, std::uint64_t>> recentAccessWindow_;
    PagingMetrics metrics_{};
    std::uint32_t clockHand_ = 0;
    std::uint64_t accessCounter_ = 0;
    std::uint64_t stepCounter_ = 0;
    std::optional<PagingComparisonReport> lastComparison_;
    EventSink eventSink_;
    TlbShootdownCallback shootdownCb_;
};

}  // namespace virtusim
