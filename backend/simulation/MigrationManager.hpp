#pragma once
#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <vector>

#include "domain/Errors.hpp"
#include "domain/HostManager.hpp"
#include "domain/Hypervisor.hpp"
#include "domain/Types.hpp"
#include "simulation/Event.hpp"

namespace virtusim {

enum class MigrationState {
    Idle,
    Preparing,
    CopyingMemory,
    IterativePrecopy,
    StopAndCopy,
    TransferringState,
    ActivatingDestination,
    Completed,
    Failed,
    Cancelled
};

const char* toString(MigrationState s) noexcept;

enum class MigrationMode { Cold, Warm, LivePreCopy, PostCopy };
const char* toString(MigrationMode m) noexcept;
MigrationMode parseMigrationMode(const std::string& s);

struct MigrationCandidateScore {
    Id hostId = 0;
    std::string hostName;
    bool eligible = false;
    std::uint64_t freeRamMiB = 0;
    std::uint32_t freeCores = 0;
    double cpuUtilPct = 0.0;
    double score = 0.0;
    std::string reason;
};

struct MigrationConfig {
    Id vmId = 1;
    Id sourceHostId = 1;
    Id destHostId = 2;
    MigrationMode mode = MigrationMode::LivePreCopy;
    std::uint64_t vmMemoryMiB = 512;            // Defaults to target VM's ramMiB if 0
    double bandwidthMiBPerSec = 512.0;          // Network transfer rate (MiB/s)
    double dirtyPageRateMiBPerSec = 96.0;       // Guest memory dirtying rate during pre-copy (MiB/s)
    std::uint64_t pageSizeBytes = 4096;         // 4 KiB pages
    std::uint32_t maxPrecopyIterations = 4;     // 1..16
    double stopAndCopyThresholdMiB = 32.0;      // Enter stop-and-copy early if dirty memory <= threshold
    double stopAndCopyOverheadMs = 18.0;        // CPU/device state serialization + activation overhead (ms)
    double timeoutMs = 60000.0;                 // Maximum allowed total duration before timeout failure
    std::string failureInjection = "none";      // "none" | "insufficient_dest_ram" | "network_drop" | "timeout"
};

struct MigrationIterationRecord {
    std::uint32_t iteration = 0;                // 0 = Initial Base Copy, 1..N = Pre-Copy, N+1 = Stop-and-Copy
    std::string phase;                          // "COPYING_MEMORY" | "ITERATIVE_PRECOPY" | "STOP_AND_COPY"
    double inputDirtyMiB = 0.0;
    std::uint64_t pagesTransferred = 0;
    double transferredMiB = 0.0;
    std::uint64_t dirtyPagesGenerated = 0;
    double dirtyMiBGenerated = 0.0;
    double remainingDirtyMiB = 0.0;
    double durationMs = 0.0;
    bool vmPaused = false;
};

struct MigrationMetrics {
    std::uint64_t vmMemoryMiB = 0;
    std::uint64_t totalPages = 0;
    double totalTransferredMiB = 0.0;
    std::uint64_t totalPagesTransferred = 0;
    double totalDirtyMiBGenerated = 0.0;
    std::uint64_t totalDirtyPagesGenerated = 0;
    double remainingDirtyMiB = 0.0;
    std::uint32_t completedPrecopyIterations = 0;
    double totalDurationMs = 0.0;
    double downtimeMs = 0.0;
    double transferEfficiencyPct = 100.0;
    double sourceHostRamUtilBeforePct = 0.0;
    double sourceHostRamUtilAfterPct = 0.0;
    double destHostRamUtilBeforePct = 0.0;
    double destHostRamUtilAfterPct = 0.0;
};

struct MigrationTimelineEvent {
    std::uint64_t seq = 0;
    Tick tick = 0;
    MigrationState state = MigrationState::Idle;
    std::string message;
    double elapsedMs = 0.0;
};

struct MigrationSession {
    Id id = 1;
    MigrationConfig config{};
    MigrationState state = MigrationState::Idle;
    bool paused = false;
    std::string vmName;
    std::string sourceHostName;
    std::string destHostName;
    std::string statusDetail = "Idle — ready to configure and start live VM migration";
    std::string failureReason;
    std::uint32_t currentPrecopyIteration = 0;
    Tick startedTick = 0;
    std::optional<Tick> completedTick;
    MigrationMetrics metrics{};
    std::vector<MigrationIterationRecord> iterations;
    std::vector<MigrationTimelineEvent> timeline;
};

class MigrationManager {
public:
    using EventSink = std::function<void(SimEvent)>;
    using ReleaseVmCoresFn = std::function<void(Id vmId)>;
    using DestinationActivatedFn = std::function<void(Id vmId, Id sourceHostId, Id destHostId, Tick nowTick)>;

    MigrationManager() = default;

    void setEventSink(EventSink sink) { eventSink_ = std::move(sink); }
    void setReleaseVmCoresCallback(ReleaseVmCoresFn fn) { releaseVmCores_ = std::move(fn); }
    void setOnDestinationActivatedCallback(DestinationActivatedFn fn) { onDestinationActivated_ = std::move(fn); }

    /// Score candidate destination hosts for migrating VM `vmId`.
    std::vector<MigrationCandidateScore> recommendDestination(Id vmId, const HostManager& hosts,
                                                              const Hypervisor& hypervisor) const;

    void reset();

    const MigrationSession& activeSession() const noexcept { return session_; }
    const std::vector<MigrationSession>& history() const noexcept { return history_; }

    /// Start a new migration session. If runToCompletion is true, executes all phases immediately.
    const MigrationSession& startMigration(const MigrationConfig& cfg, bool runToCompletion,
                                           HostManager& hosts, Hypervisor& hypervisor, Tick nowTick);

    /// Advance the active migration session by `steps` state-machine transitions.
    const MigrationSession& stepMigration(std::uint32_t steps, HostManager& hosts,
                                          Hypervisor& hypervisor, Tick nowTick);

    const MigrationSession& pauseMigration(Tick nowTick);
    const MigrationSession& resumeMigration(Tick nowTick);
    const MigrationSession& cancelMigration(HostManager& hosts, Hypervisor& hypervisor, Tick nowTick);

private:
    void stepSinglePhase(HostManager& hosts, Hypervisor& hypervisor, Tick nowTick);
    void failSession(const std::string& reason, Hypervisor& hypervisor, Tick nowTick);
    void recordTimeline(MigrationState state, const std::string& msg, Tick nowTick);
    void emit(EventType type, std::optional<Id> hostId, std::optional<Id> vmId,
              std::optional<std::uint64_t> value, const std::string& detail, Tick nowTick);

    MigrationSession session_{};
    std::vector<MigrationSession> history_;
    Id nextSessionId_ = 1;
    std::uint64_t nextTimelineSeq_ = 1;
    VmState savedVmState_ = VmState::Running;
    EventSink eventSink_;
    ReleaseVmCoresFn releaseVmCores_;
    DestinationActivatedFn onDestinationActivated_;
};

}  // namespace virtusim
