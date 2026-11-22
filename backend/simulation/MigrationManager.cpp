#include "simulation/MigrationManager.hpp"

#include <algorithm>
#include <cmath>
#include <iomanip>
#include <sstream>

namespace virtusim {

namespace {

std::string fmtDouble(double v, int decimals = 1) {
    std::ostringstream oss;
    oss << std::fixed << std::setprecision(decimals) << v;
    return oss.str();
}

std::uint64_t mibToPages(double mib, std::uint64_t pageSizeBytes) {
    const double bytes = std::max(0.0, mib) * 1024.0 * 1024.0;
    return static_cast<std::uint64_t>(
        std::llround(bytes / static_cast<double>(std::max<std::uint64_t>(1, pageSizeBytes))));
}

void validateMigrationConfig(const MigrationConfig& cfg) {
    if (cfg.vmId == 0) throw SimError(ErrorCode::InvalidArgument, "vmId must be >= 1");
    if (cfg.sourceHostId == 0 || cfg.destHostId == 0)
        throw SimError(ErrorCode::InvalidArgument, "sourceHostId and destHostId must be >= 1");
    if (cfg.sourceHostId == cfg.destHostId)
        throw SimError(ErrorCode::InvalidArgument, "sourceHostId and destHostId must be different hosts");
    if (cfg.bandwidthMiBPerSec <= 0.0 || cfg.bandwidthMiBPerSec > 100000.0)
        throw SimError(ErrorCode::InvalidArgument, "bandwidthMiBPerSec must be in (0, 100000]");
    if (cfg.dirtyPageRateMiBPerSec < 0.0 || cfg.dirtyPageRateMiBPerSec > 100000.0)
        throw SimError(ErrorCode::InvalidArgument, "dirtyPageRateMiBPerSec must be in [0, 100000]");
    if (cfg.pageSizeBytes != 4096 && cfg.pageSizeBytes != 16384 && cfg.pageSizeBytes != 65536)
        throw SimError(ErrorCode::InvalidArgument, "pageSizeBytes must be 4096, 16384, or 65536");
    if (cfg.maxPrecopyIterations < 1 || cfg.maxPrecopyIterations > 16)
        throw SimError(ErrorCode::InvalidArgument, "maxPrecopyIterations must be in [1, 16]");
    if (cfg.stopAndCopyOverheadMs < 0.0 || cfg.stopAndCopyOverheadMs > 10000.0)
        throw SimError(ErrorCode::InvalidArgument, "stopAndCopyOverheadMs must be in [0, 10000]");
    if (cfg.timeoutMs <= 0.0)
        throw SimError(ErrorCode::InvalidArgument, "timeoutMs must be > 0");
}

}  // namespace

const char* toString(MigrationState s) noexcept {
    switch (s) {
        case MigrationState::Idle: return "IDLE";
        case MigrationState::Preparing: return "PREPARING";
        case MigrationState::CopyingMemory: return "COPYING_MEMORY";
        case MigrationState::IterativePrecopy: return "ITERATIVE_PRECOPY";
        case MigrationState::StopAndCopy: return "STOP_AND_COPY";
        case MigrationState::TransferringState: return "TRANSFERRING_STATE";
        case MigrationState::ActivatingDestination: return "ACTIVATING_DESTINATION";
        case MigrationState::Completed: return "COMPLETED";
        case MigrationState::Failed: return "FAILED";
        case MigrationState::Cancelled: return "CANCELLED";
    }
    return "IDLE";
}

void MigrationManager::reset() {
    session_ = MigrationSession{};
    history_.clear();
    nextSessionId_ = 1;
    nextTimelineSeq_ = 1;
    savedVmState_ = VmState::Running;
}

const MigrationSession& MigrationManager::startMigration(const MigrationConfig& rawCfg, bool runToCompletion,
                                                         HostManager& hosts, Hypervisor& hypervisor, Tick nowTick) {
    MigrationConfig cfg = rawCfg;
    validateMigrationConfig(cfg);

    VirtualMachine& vm = hypervisor.vm(cfg.vmId);
    if (vm.deleted) throw SimError(ErrorCode::NotFound, "VM " + std::to_string(cfg.vmId) + " is deleted");

    const Host& srcHost = hosts.get(cfg.sourceHostId);
    const Host& dstHost = hosts.get(cfg.destHostId);

    if (vm.hostId != srcHost.id) {
        cfg.sourceHostId = vm.hostId;
    }
    if (cfg.sourceHostId == cfg.destHostId) {
        throw SimError(ErrorCode::InvalidArgument, "VM is already placed on destination host " + dstHost.name);
    }

    const Host& realSrcHost = hosts.get(cfg.sourceHostId);
    if (cfg.vmMemoryMiB == 0) cfg.vmMemoryMiB = vm.ramMiB;

    savedVmState_ = (vm.state == VmState::Migrating) ? VmState::Running : vm.state;

    session_ = MigrationSession{};
    session_.id = nextSessionId_++;
    session_.config = cfg;
    session_.state = MigrationState::Preparing;
    session_.paused = false;
    session_.vmName = vm.name;
    session_.sourceHostName = realSrcHost.name;
    session_.destHostName = dstHost.name;
    session_.startedTick = nowTick;

    session_.metrics.vmMemoryMiB = cfg.vmMemoryMiB;
    session_.metrics.totalPages = mibToPages(static_cast<double>(cfg.vmMemoryMiB), cfg.pageSizeBytes);
    session_.metrics.remainingDirtyMiB = static_cast<double>(cfg.vmMemoryMiB);
    session_.metrics.sourceHostRamUtilBeforePct =
        realSrcHost.ramMiB == 0
            ? 0.0
            : (static_cast<double>(realSrcHost.allocatedRamMiB) / static_cast<double>(realSrcHost.ramMiB)) * 100.0;
    session_.metrics.destHostRamUtilBeforePct =
        dstHost.ramMiB == 0
            ? 0.0
            : (static_cast<double>(dstHost.allocatedRamMiB) / static_cast<double>(dstHost.ramMiB)) * 100.0;
    session_.metrics.sourceHostRamUtilAfterPct = session_.metrics.sourceHostRamUtilBeforePct;
    session_.metrics.destHostRamUtilAfterPct = session_.metrics.destHostRamUtilBeforePct;

    vm.state = VmState::Migrating;

    session_.statusDetail = "Preparing live migration of " + vm.name + " (" + std::to_string(cfg.vmMemoryMiB) +
                            " MiB) from " + realSrcHost.name + " to " + dstHost.name;
    recordTimeline(MigrationState::Preparing, session_.statusDetail, nowTick);
    emit(EventType::MigrationPrepared, realSrcHost.id, vm.id, cfg.vmMemoryMiB, session_.statusDetail, nowTick);

    if (runToCompletion) {
        stepMigration(32, hosts, hypervisor, nowTick);
    }
    return session_;
}

const MigrationSession& MigrationManager::stepMigration(std::uint32_t steps, HostManager& hosts,
                                                        Hypervisor& hypervisor, Tick nowTick) {
    if (steps == 0) steps = 1;
    for (std::uint32_t i = 0; i < steps; ++i) {
        if (session_.paused) break;
        if (session_.state == MigrationState::Idle || session_.state == MigrationState::Completed ||
            session_.state == MigrationState::Failed || session_.state == MigrationState::Cancelled) {
            break;
        }
        stepSinglePhase(hosts, hypervisor, nowTick);
    }
    return session_;
}

void MigrationManager::stepSinglePhase(HostManager& hosts, Hypervisor& hypervisor, Tick nowTick) {
    const MigrationConfig& cfg = session_.config;
    VirtualMachine& vm = hypervisor.vm(cfg.vmId);
    Host& srcHost = hosts.get(cfg.sourceHostId);
    Host& dstHost = hosts.get(cfg.destHostId);

    if (session_.state == MigrationState::Preparing) {
        // Check destination host RAM capacity or injected failure
        if (cfg.failureInjection == "insufficient_dest_ram" ||
            dstHost.allocatedRamMiB + vm.ramMiB > dstHost.ramMiB) {
            failSession("Destination host '" + dstHost.name + "' has insufficient free RAM (required " +
                            std::to_string(vm.ramMiB) + " MiB, available " +
                            std::to_string(dstHost.ramMiB - dstHost.allocatedRamMiB) + " MiB)",
                        hypervisor, nowTick);
            return;
        }

        session_.state = MigrationState::CopyingMemory;
        session_.statusDetail = "Initiating initial full RAM copy (" + std::to_string(cfg.vmMemoryMiB) + " MiB)";
        recordTimeline(MigrationState::CopyingMemory, session_.statusDetail, nowTick);
        emit(EventType::MigrationStarted, srcHost.id, vm.id, cfg.vmMemoryMiB, session_.statusDetail, nowTick);
        return;
    }

    if (session_.state == MigrationState::CopyingMemory) {
        // Initial round 0: transfer full VM memory while VM continues running & dirtying pages
        const double inputMiB = static_cast<double>(cfg.vmMemoryMiB);
        const double durationSec = inputMiB / cfg.bandwidthMiBPerSec;
        const double durationMs = durationSec * 1000.0;
        const double dirtyGeneratedMiB = std::min(inputMiB, durationSec * cfg.dirtyPageRateMiBPerSec);

        MigrationIterationRecord rec;
        rec.iteration = 0;
        rec.phase = "COPYING_MEMORY";
        rec.inputDirtyMiB = inputMiB;
        rec.transferredMiB = inputMiB;
        rec.pagesTransferred = mibToPages(inputMiB, cfg.pageSizeBytes);
        rec.dirtyMiBGenerated = dirtyGeneratedMiB;
        rec.dirtyPagesGenerated = mibToPages(dirtyGeneratedMiB, cfg.pageSizeBytes);
        rec.remainingDirtyMiB = dirtyGeneratedMiB;
        rec.durationMs = durationMs;
        rec.vmPaused = false;
        session_.iterations.push_back(rec);

        session_.metrics.totalTransferredMiB += rec.transferredMiB;
        session_.metrics.totalPagesTransferred += rec.pagesTransferred;
        session_.metrics.totalDirtyMiBGenerated += rec.dirtyMiBGenerated;
        session_.metrics.totalDirtyPagesGenerated += rec.dirtyPagesGenerated;
        session_.metrics.remainingDirtyMiB = rec.remainingDirtyMiB;
        session_.metrics.totalDurationMs += rec.durationMs;

        if (cfg.failureInjection == "timeout" || session_.metrics.totalDurationMs > cfg.timeoutMs) {
            failSession("Migration timed out during initial memory copy (" +
                            fmtDouble(session_.metrics.totalDurationMs) + " ms > " + fmtDouble(cfg.timeoutMs) + " ms)",
                        hypervisor, nowTick);
            return;
        }

        session_.state = MigrationState::IterativePrecopy;
        session_.currentPrecopyIteration = 0;
        session_.statusDetail = "Initial memory copy transferred " + fmtDouble(inputMiB) + " MiB in " +
                                fmtDouble(durationMs) + " ms; " + fmtDouble(dirtyGeneratedMiB) +
                                " MiB dirtied during transfer";
        recordTimeline(MigrationState::IterativePrecopy, session_.statusDetail, nowTick);
        return;
    }

    if (session_.state == MigrationState::IterativePrecopy) {
        if (cfg.failureInjection == "network_drop" && session_.currentPrecopyIteration >= 1) {
            failSession("Simulated network transport drop during pre-copy iteration #" +
                            std::to_string(session_.currentPrecopyIteration + 1),
                        hypervisor, nowTick);
            return;
        }

        // Check if we should transition to Stop-and-Copy
        if (session_.currentPrecopyIteration >= cfg.maxPrecopyIterations ||
            session_.metrics.remainingDirtyMiB <= cfg.stopAndCopyThresholdMiB) {
            session_.state = MigrationState::StopAndCopy;
            session_.statusDetail = "Entering Stop-and-Copy phase (remaining dirty memory: " +
                                    fmtDouble(session_.metrics.remainingDirtyMiB) + " MiB)";
            recordTimeline(MigrationState::StopAndCopy, session_.statusDetail, nowTick);
            return;
        }

        ++session_.currentPrecopyIteration;
        const double inputMiB = session_.metrics.remainingDirtyMiB;
        const double durationSec = inputMiB / cfg.bandwidthMiBPerSec;
        const double durationMs = durationSec * 1000.0;
        // If dirty rate >= bandwidth, dirty pages plateau/grow slightly up to VM memory size
        const double dirtyGeneratedMiB =
            std::min(static_cast<double>(cfg.vmMemoryMiB), durationSec * cfg.dirtyPageRateMiBPerSec);

        MigrationIterationRecord rec;
        rec.iteration = session_.currentPrecopyIteration;
        rec.phase = "ITERATIVE_PRECOPY";
        rec.inputDirtyMiB = inputMiB;
        rec.transferredMiB = inputMiB;
        rec.pagesTransferred = mibToPages(inputMiB, cfg.pageSizeBytes);
        rec.dirtyMiBGenerated = dirtyGeneratedMiB;
        rec.dirtyPagesGenerated = mibToPages(dirtyGeneratedMiB, cfg.pageSizeBytes);
        rec.remainingDirtyMiB = dirtyGeneratedMiB;
        rec.durationMs = durationMs;
        rec.vmPaused = false;
        session_.iterations.push_back(rec);

        session_.metrics.totalTransferredMiB += rec.transferredMiB;
        session_.metrics.totalPagesTransferred += rec.pagesTransferred;
        session_.metrics.totalDirtyMiBGenerated += rec.dirtyMiBGenerated;
        session_.metrics.totalDirtyPagesGenerated += rec.dirtyPagesGenerated;
        session_.metrics.remainingDirtyMiB = rec.remainingDirtyMiB;
        session_.metrics.completedPrecopyIterations = session_.currentPrecopyIteration;
        session_.metrics.totalDurationMs += rec.durationMs;

        if (session_.metrics.totalDurationMs > cfg.timeoutMs) {
            failSession("Migration exceeded timeout threshold (" + fmtDouble(session_.metrics.totalDurationMs) +
                            " ms > " + fmtDouble(cfg.timeoutMs) + " ms)",
                        hypervisor, nowTick);
            return;
        }

        session_.statusDetail = "Pre-copy iteration #" + std::to_string(rec.iteration) + " transferred " +
                                fmtDouble(rec.transferredMiB) + " MiB (" + std::to_string(rec.pagesTransferred) +
                                " pages) in " + fmtDouble(rec.durationMs) + " ms; remaining dirty: " +
                                fmtDouble(rec.remainingDirtyMiB) + " MiB";
        recordTimeline(MigrationState::IterativePrecopy, session_.statusDetail, nowTick);
        emit(EventType::MigrationPrecopyIteration, srcHost.id, vm.id, rec.pagesTransferred, session_.statusDetail,
             nowTick);

        if (session_.currentPrecopyIteration >= cfg.maxPrecopyIterations ||
            session_.metrics.remainingDirtyMiB <= cfg.stopAndCopyThresholdMiB) {
            session_.state = MigrationState::StopAndCopy;
        }
        return;
    }

    if (session_.state == MigrationState::StopAndCopy) {
        // Pause VM on source host and copy final remaining dirty pages (0 new dirty pages while paused)
        if (releaseVmCores_) releaseVmCores_(vm.id);

        const double finalDirtyMiB = session_.metrics.remainingDirtyMiB;
        const double copyDurationMs = (finalDirtyMiB / cfg.bandwidthMiBPerSec) * 1000.0;

        MigrationIterationRecord rec;
        rec.iteration = session_.currentPrecopyIteration + 1;
        rec.phase = "STOP_AND_COPY";
        rec.inputDirtyMiB = finalDirtyMiB;
        rec.transferredMiB = finalDirtyMiB;
        rec.pagesTransferred = mibToPages(finalDirtyMiB, cfg.pageSizeBytes);
        rec.dirtyMiBGenerated = 0.0;
        rec.dirtyPagesGenerated = 0;
        rec.remainingDirtyMiB = 0.0;
        rec.durationMs = copyDurationMs;
        rec.vmPaused = true;
        session_.iterations.push_back(rec);

        session_.metrics.totalTransferredMiB += rec.transferredMiB;
        session_.metrics.totalPagesTransferred += rec.pagesTransferred;
        session_.metrics.remainingDirtyMiB = 0.0;
        session_.metrics.downtimeMs += copyDurationMs;
        session_.metrics.totalDurationMs += copyDurationMs;

        session_.state = MigrationState::TransferringState;
        session_.statusDetail = "Stop-and-Copy paused " + vm.name + " and transferred final " +
                                fmtDouble(finalDirtyMiB) + " MiB (" + std::to_string(rec.pagesTransferred) +
                                " pages) in " + fmtDouble(copyDurationMs) + " ms";
        recordTimeline(MigrationState::StopAndCopy, session_.statusDetail, nowTick);
        emit(EventType::MigrationStopAndCopy, srcHost.id, vm.id, rec.pagesTransferred, session_.statusDetail, nowTick);
        return;
    }

    if (session_.state == MigrationState::TransferringState) {
        const double stateMs = cfg.stopAndCopyOverheadMs * 0.6;
        session_.metrics.downtimeMs += stateMs;
        session_.metrics.totalDurationMs += stateMs;

        session_.state = MigrationState::ActivatingDestination;
        session_.statusDetail = "Transferred vCPU registers, EPT state, and virtual device descriptors in " +
                                fmtDouble(stateMs) + " ms";
        recordTimeline(MigrationState::TransferringState, session_.statusDetail, nowTick);
        return;
    }

    if (session_.state == MigrationState::ActivatingDestination) {
        const double actMs = cfg.stopAndCopyOverheadMs * 0.4;
        session_.metrics.downtimeMs += actMs;
        session_.metrics.totalDurationMs += actMs;

        // Commit placement transfer from srcHost to dstHost so engine invariants hold!
        if (releaseVmCores_) releaseVmCores_(vm.id);
        if (srcHost.allocatedRamMiB >= vm.ramMiB) {
            srcHost.allocatedRamMiB -= vm.ramMiB;
        } else {
            srcHost.allocatedRamMiB = 0;
        }
        dstHost.allocatedRamMiB += vm.ramMiB;
        vm.hostId = dstHost.id;
        vm.state = (savedVmState_ == VmState::Migrating) ? VmState::Running : savedVmState_;

        for (Id vcpuId : vm.vcpuIds) {
            VirtualCpu& vc = hypervisor.vcpu(vcpuId);
            vc.hostId = dstHost.id;
            vc.lastCoreId.reset();
            vc.affinityCores.clear();
        }

        session_.metrics.transferEfficiencyPct =
            session_.metrics.totalTransferredMiB <= 0.0
                ? 100.0
                : (static_cast<double>(cfg.vmMemoryMiB) / session_.metrics.totalTransferredMiB) * 100.0;
        session_.metrics.sourceHostRamUtilAfterPct =
            srcHost.ramMiB == 0
                ? 0.0
                : (static_cast<double>(srcHost.allocatedRamMiB) / static_cast<double>(srcHost.ramMiB)) * 100.0;
        session_.metrics.destHostRamUtilAfterPct =
            dstHost.ramMiB == 0
                ? 0.0
                : (static_cast<double>(dstHost.allocatedRamMiB) / static_cast<double>(dstHost.ramMiB)) * 100.0;

        session_.state = MigrationState::Completed;
        session_.completedTick = nowTick;
        session_.statusDetail = "Migration COMPLETED: " + vm.name + " now active on " + dstHost.name +
                                " (total transferred: " + fmtDouble(session_.metrics.totalTransferredMiB) +
                                " MiB, downtime: " + fmtDouble(session_.metrics.downtimeMs) + " ms)";
        recordTimeline(MigrationState::Completed, session_.statusDetail, nowTick);
        emit(EventType::MigrationCompleted, dstHost.id, vm.id,
             static_cast<std::uint64_t>(std::llround(session_.metrics.totalDurationMs)), session_.statusDetail,
             nowTick);

        history_.push_back(session_);
        if (history_.size() > 32) history_.erase(history_.begin());
        return;
    }
}

void MigrationManager::failSession(const std::string& reason, Hypervisor& hypervisor, Tick nowTick) {
    VirtualMachine& vm = hypervisor.vm(session_.config.vmId);
    vm.state = (savedVmState_ == VmState::Migrating) ? VmState::Running : savedVmState_;
    session_.state = MigrationState::Failed;
    session_.failureReason = reason;
    session_.completedTick = nowTick;
    session_.statusDetail = "Migration FAILED: " + reason + " (rolled back seamlessly to source host)";
    recordTimeline(MigrationState::Failed, session_.statusDetail, nowTick);
    emit(EventType::MigrationFailed, session_.config.sourceHostId, vm.id, std::nullopt, session_.statusDetail, nowTick);
    history_.push_back(session_);
    if (history_.size() > 32) history_.erase(history_.begin());
}

const MigrationSession& MigrationManager::pauseMigration(Tick nowTick) {
    if (session_.state == MigrationState::Idle || session_.state == MigrationState::Completed ||
        session_.state == MigrationState::Failed || session_.state == MigrationState::Cancelled) {
        throw SimError(ErrorCode::InvalidState, "no active migration session to pause");
    }
    session_.paused = true;
    session_.statusDetail = "Migration paused in state " + std::string(toString(session_.state));
    recordTimeline(session_.state, session_.statusDetail, nowTick);
    return session_;
}

const MigrationSession& MigrationManager::resumeMigration(Tick nowTick) {
    if (!session_.paused) return session_;
    session_.paused = false;
    session_.statusDetail = "Migration resumed in state " + std::string(toString(session_.state));
    recordTimeline(session_.state, session_.statusDetail, nowTick);
    return session_;
}

const MigrationSession& MigrationManager::cancelMigration(HostManager& hosts, Hypervisor& hypervisor, Tick nowTick) {
    (void)hosts;
    if (session_.state == MigrationState::Idle || session_.state == MigrationState::Completed ||
        session_.state == MigrationState::Failed || session_.state == MigrationState::Cancelled) {
        return session_;
    }
    VirtualMachine& vm = hypervisor.vm(session_.config.vmId);
    vm.state = (savedVmState_ == VmState::Migrating) ? VmState::Running : savedVmState_;
    session_.paused = false;
    session_.state = MigrationState::Cancelled;
    session_.completedTick = nowTick;
    session_.statusDetail = "Migration CANCELLED by operator; " + vm.name + " remains running on " +
                            session_.sourceHostName;
    recordTimeline(MigrationState::Cancelled, session_.statusDetail, nowTick);
    emit(EventType::MigrationCancelled, session_.config.sourceHostId, vm.id, std::nullopt, session_.statusDetail,
         nowTick);
    history_.push_back(session_);
    if (history_.size() > 32) history_.erase(history_.begin());
    return session_;
}

void MigrationManager::recordTimeline(MigrationState state, const std::string& msg, Tick nowTick) {
    MigrationTimelineEvent ev;
    ev.seq = nextTimelineSeq_++;
    ev.tick = nowTick;
    ev.state = state;
    ev.message = msg;
    ev.elapsedMs = session_.metrics.totalDurationMs;
    session_.timeline.push_back(ev);
}

void MigrationManager::emit(EventType type, std::optional<Id> hostId, std::optional<Id> vmId,
                            std::optional<std::uint64_t> value, const std::string& detail, Tick nowTick) {
    if (!eventSink_) return;
    SimEvent ev;
    ev.type = type;
    ev.tick = nowTick;
    ev.hostId = hostId;
    ev.vmId = vmId;
    ev.value = value;
    ev.detail = detail;
    eventSink_(std::move(ev));
}

}  // namespace virtusim
