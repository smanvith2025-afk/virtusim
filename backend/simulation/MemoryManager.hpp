#pragma once
#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <vector>

#include "domain/Errors.hpp"
#include "domain/Types.hpp"
#include "simulation/Event.hpp"

namespace virtusim {

enum class MemoryAccessType { Read, Write, Execute };
const char* toString(MemoryAccessType t) noexcept;
MemoryAccessType parseMemoryAccessType(const std::string& s);

struct MemoryPermissions {
    bool read = true;
    bool write = true;
    bool execute = false;

    bool allows(MemoryAccessType access) const noexcept {
        switch (access) {
            case MemoryAccessType::Read: return read;
            case MemoryAccessType::Write: return write;
            case MemoryAccessType::Execute: return execute;
        }
        return false;
    }

    std::string str() const {
        std::string out;
        out += (read ? 'R' : '-');
        out += (write ? 'W' : '-');
        out += (execute ? 'X' : '-');
        return out;
    }
};

/// Guest Page Table Entry: maps a Guest Virtual Page Number (GVPN) -> Guest Physical Frame Number (GPFN).
struct PageTableEntry {
    Id vmId = 1;
    std::uint64_t vpn = 0;          // Guest Virtual Page Number
    std::uint64_t gpfn = 0;         // Guest Physical Frame Number
    bool valid = true;              // Present bit
    bool dirty = false;             // Set on write
    bool accessed = false;          // Set on any access
    MemoryPermissions permissions{};
    Tick lastAccessedTick = 0;
};

/// Second-Level Address Translation (EPT / NPT) Entry: maps a Guest Physical Frame Number (GPFN) -> Host Physical Frame Number (HPFN).
struct EptEntry {
    Id vmId = 1;
    std::uint64_t gpfn = 0;         // Guest Physical Frame Number
    std::uint64_t hpfn = 0;         // Host Physical Frame Number
    bool valid = true;              // Present in EPT/NPT
    MemoryPermissions permissions{true, true, true};
};

/// Guest Page Table & Second-Level EPT/NPT table for a VM.
struct PageTable {
    Id vmId = 1;
    std::vector<PageTableEntry> guestEntries;
    std::vector<EptEntry> eptEntries;
};

/// Guest Memory summary for a VM.
struct GuestMemory {
    Id vmId = 1;
    std::uint64_t guestRamMiB = 1024;
    std::uint64_t mappedGuestPages = 0;
    std::uint64_t mappedHostFrames = 0;
};

/// Translation Lookaside Buffer (TLB) entry caching GVPN -> (GPFN, HPFN) with LRU order.
struct TLBEntry {
    std::uint32_t slotIndex = 0;
    bool valid = false;
    Id vmId = 1;
    std::uint64_t vpn = 0;
    std::uint64_t gpfn = 0;
    std::uint64_t hpfn = 0;
    MemoryPermissions permissions{};
    std::uint64_t lruOrder = 0;     // Monotonically increasing access counter (lowest = Least Recently Used)
    std::uint64_t hitCount = 0;
    Tick insertedTick = 0;
    Tick lastHitTick = 0;
};

/// Configurable TLB with deterministic LRU replacement policy.
class TLB {
public:
    explicit TLB(std::uint32_t capacity = 8);

    void setCapacity(std::uint32_t capacity);
    std::uint32_t capacity() const noexcept { return capacity_; }
    std::uint32_t occupancy() const noexcept;
    const std::vector<TLBEntry>& entries() const noexcept { return entries_; }

    /// Look up (vmId, vpn). Updates LRU order and hit count when matched.
    std::optional<TLBEntry> lookup(Id vmId, std::uint64_t vpn, Tick nowTick, std::uint64_t accessCounter);

    /// Insert or update (vmId, vpn) using LRU replacement if full.
    /// Returns the slot index used and optional evicted VPN.
    struct InsertResult {
        std::uint32_t slotIndex = 0;
        bool evicted = false;
        Id evictedVmId = 0;
        std::uint64_t evictedVpn = 0;
    };
    InsertResult insert(Id vmId, std::uint64_t vpn, std::uint64_t gpfn, std::uint64_t hpfn,
                        MemoryPermissions perms, Tick nowTick, std::uint64_t accessCounter);

    /// Flush all entries or only entries belonging to a specific VM.
    std::uint32_t flush(std::optional<Id> vmId = std::nullopt);

    /// Invalidate a single (vmId, vpn) entry for TLB shootdown.
    std::uint32_t invalidatePage(Id vmId, std::uint64_t vpn);

private:
    std::uint32_t capacity_ = 8;
    std::vector<TLBEntry> entries_;
};

/// Step in a multilevel Guest + EPT page-table walk.
struct TranslationWalkStep {
    std::uint32_t stepIndex = 0;
    std::string stage;          // e.g. "TLB_LOOKUP", "GUEST_L2", "GUEST_L1", "EPT_SLAT", "HPA_COMPOSE"
    std::string description;
    std::uint64_t indexValue = 0;
    std::uint64_t resolvedFrame = 0;
    bool success = true;
    std::uint64_t latencyNs = 0;
};

/// Detailed result of a single GVA -> GPA -> HPA translation.
struct TranslationResult {
    std::uint64_t id = 0;
    Tick tick = 0;
    Id vmId = 1;
    MemoryAccessType accessType = MemoryAccessType::Read;
    std::uint64_t gva = 0;              // Guest Virtual Address
    std::uint64_t vpn = 0;              // Full Guest Virtual Page Number
    std::uint64_t offset = 0;           // Page offset
    std::vector<std::uint64_t> vpnLevelIndices; // Multi-level indices (outermost to leaf)
    bool tlbHit = false;
    std::optional<std::uint32_t> tlbSlot;
    bool pageFault = false;
    bool permissionFault = false;
    bool eptViolation = false;
    std::string faultReason;
    std::optional<std::uint64_t> gpfn;  // Guest Physical Frame Number
    std::optional<std::uint64_t> gpa;   // Guest Physical Address
    std::optional<std::uint64_t> hpfn;  // Host Physical Frame Number
    std::optional<std::uint64_t> hpa;   // Host Physical Address
    bool evictedTlbEntry = false;
    std::optional<std::uint64_t> evictedVpn;
    std::uint64_t latencyNs = 0;
    std::vector<TranslationWalkStep> walkSteps;
};

struct MemoryConfig {
    std::uint32_t addressBits = 32;         // 16..48
    std::uint64_t pageSizeBytes = 4096;     // 4096 (4 KiB), 16384 (16 KiB), 65536 (64 KiB)
    std::uint32_t pageTableLevels = 2;      // 1..4
    std::uint32_t tlbCapacity = 8;          // 1..64
    std::uint64_t tlbHitLatencyNs = 2;      // Simulated TLB hit latency (ns)
    std::uint64_t pageWalkLevelLatencyNs = 18; // Simulated latency per guest + EPT level walk
    std::uint64_t pageFaultPenaltyNs = 250; // Simulated trap/fault handling latency
    bool autoAllocateOnFault = false;       // Optional demand-paging mode
    bool hugePagesEnabled = false;          // 2 MiB leaf optimization (skips L1 leaf table)
};

struct MemoryMetrics {
    std::uint64_t totalAccesses = 0;
    std::uint64_t tlbHits = 0;
    std::uint64_t tlbMisses = 0;
    double tlbHitRatio = 0.0;
    double tlbMissRatio = 0.0;
    std::uint64_t pageTableWalks = 0;
    std::uint64_t pageFaults = 0;
    std::uint64_t permissionFaults = 0;
    std::uint64_t eptViolations = 0;
    std::uint64_t tlbEvictions = 0;
    std::uint64_t tlbFlushes = 0;
    std::uint64_t tlbShootdowns = 0;
    std::uint64_t hugePageHits = 0;
    std::uint64_t totalLatencyNs = 0;
    double averageLatencyNs = 0.0;
};

struct TlbCapacityComparisonPoint {
    std::uint32_t tlbCapacity = 0;
    std::uint64_t accesses = 0;
    std::uint64_t hits = 0;
    std::uint64_t misses = 0;
    double hitRatio = 0.0;
    double avgLatencyNs = 0.0;
};

struct MemoryExperimentReport {
    std::string experimentId;
    std::string title;
    std::string summary;
    MemoryConfig configUsed{};
    MemoryMetrics metrics{};
    std::vector<TranslationResult> trace;
    std::vector<TlbCapacityComparisonPoint> capacityComparison;
};

/// AddressTranslator + MemoryAccessSimulator + MemoryEventLogger + PageTable + TLB coordinator (P6).
class MemoryManager {
public:
    using EventSink = std::function<void(SimEvent)>;

    explicit MemoryManager(MemoryConfig cfg = {});

    void setEventSink(EventSink sink) { eventSink_ = std::move(sink); }
    void reset(MemoryConfig cfg = {});

    const MemoryConfig& config() const noexcept { return config_; }
    void configure(const MemoryConfig& cfg, Tick nowTick);

    const TLB& tlb() const noexcept { return tlb_; }
    const std::vector<PageTable>& pageTables() const noexcept { return pageTables_; }
    const std::vector<TranslationResult>& history() const noexcept { return history_; }
    const MemoryMetrics& metrics() const noexcept { return metrics_; }
    const std::optional<MemoryExperimentReport>& lastExperiment() const noexcept { return lastExperiment_; }

    std::uint32_t offsetBits() const noexcept { return offsetBits_; }
    std::uint32_t vpnBits() const noexcept { return config_.addressBits - offsetBits_; }

    /// Map or update a Guest Page Table entry and optional Second-Level EPT/NPT entry.
    void mapPage(Id vmId, std::uint64_t vpn, std::uint64_t gpfn, std::uint64_t hpfn,
                 bool guestValid, bool eptValid, MemoryPermissions guestPerms,
                 MemoryPermissions eptPerms, Tick nowTick);

    /// Translate a Guest Virtual Address (GVA) -> GPA -> HPA through TLB, Guest Page Table, and EPT/NPT.
    TranslationResult translate(Id vmId, std::uint64_t gva, MemoryAccessType accessType, Tick nowTick);

    /// Flush TLB entries (all VMs or a specific VM).
    std::uint32_t flushTlb(std::optional<Id> vmId, Tick nowTick);

    /// Selective TLB shootdown (single page or full VM) with explicit reason tracking.
    std::uint32_t shootdownTlb(Id vmId, std::optional<std::uint64_t> vpn, const std::string& reason, Tick nowTick);

    /// Seed default educational mappings for VM 1 and VM 2.
    void seedDefaultMappings(Tick nowTick = 0);

    /// Run one of the 7 deterministic P6 memory virtualization experiments:
    /// 1. "basic_translation"
    /// 2. "tlb_hit_vs_miss"
    /// 3. "lru_replacement"
    /// 4. "page_table_traversal"
    /// 5. "page_fault_invalid"
    /// 6. "access_patterns"
    /// 7. "tlb_capacity_comparison"
    MemoryExperimentReport runExperiment(const std::string& experimentId, Tick nowTick);

    std::vector<GuestMemory> guestMemorySummaries() const;

private:
    PageTable& ensurePageTable(Id vmId);
    const PageTable* findPageTable(Id vmId) const noexcept;
    std::vector<std::uint64_t> decomposeVpnLevels(std::uint64_t vpn) const;
    void recomputeRatios() noexcept;
    void emit(EventType type, std::optional<Id> vmId, std::optional<std::uint64_t> value,
              const std::string& detail, Tick nowTick);

    MemoryConfig config_{};
    std::uint32_t offsetBits_ = 12;
    TLB tlb_;
    std::vector<PageTable> pageTables_;
    std::vector<TranslationResult> history_;
    MemoryMetrics metrics_{};
    std::uint64_t accessCounter_ = 0;
    std::uint64_t nextTranslationId_ = 1;
    std::uint64_t nextAutoHpfn_ = 200;
    std::optional<MemoryExperimentReport> lastExperiment_;
    EventSink eventSink_;
};

}  // namespace virtusim
