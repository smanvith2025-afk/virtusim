#include "api/Serialization.hpp"

#include <cstdio>

#include "simulation/Capabilities.hpp"

namespace virtusim::api {

using nlohmann::json;

namespace {
json optId(const std::optional<Id>& v) { return v ? json(*v) : json(nullptr); }
json optU64(const std::optional<std::uint64_t>& v) { return v ? json(*v) : json(nullptr); }
json parseOrObject(const std::string& raw, json fallback) {
    if (raw.empty()) return fallback;
    try {
        return json::parse(raw);
    } catch (...) {
        return fallback;
    }
}
}  // namespace

std::string digestHex(std::uint64_t digest) {
    char buf[17];
    std::snprintf(buf, sizeof(buf), "%016llx", static_cast<unsigned long long>(digest));
    return buf;
}

json toJson(const PhysicalCore& c) {
    return {{"id", c.id},
            {"hostId", c.hostId},
            {"index", c.index},
            {"state", toString(c.state)},
            {"vcpuId", optId(c.vcpuId)},
            {"switchingFromVcpuId", optId(c.switchingFromVcpuId)},
            {"switchingToVcpuId", optId(c.switchingToVcpuId)},
            {"switchRemainingTicks", c.switchRemainingTicks},
            {"busyTicks", c.busyTicks},
            {"idleTicks", c.idleTicks},
            {"switchingTicks", c.switchingTicks},
            {"elapsedTicks", c.elapsedTicks},
            {"contextSwitches", c.contextSwitches},
            {"utilization", c.utilization()}};
}

json toJson(const Host& h) {
    json cores = json::array();
    for (const auto& c : h.cores) cores.push_back(toJson(c));
    return {{"id", h.id},
            {"name", h.name},
            {"ramMiB", h.ramMiB},
            {"allocatedRamMiB", h.allocatedRamMiB},
            {"utilization", h.utilization()},
            {"cores", cores}};
}

json toJson(const VirtualCpu& v) {
    return {{"id", v.id},
            {"vmId", v.vmId},
            {"hostId", v.hostId},
            {"index", v.index},
            {"state", toString(v.state)},
            {"workloadId", optId(v.workloadId)},
            {"coreId", optId(v.coreId)},
            {"lastCoreId", optId(v.lastCoreId)},
            {"runTicks", v.runTicks},
            {"waitTicks", v.waitTicks},
            {"quantumUsedTicks", v.quantumUsedTicks},
            {"virtualRuntime", v.virtualRuntime},
            {"priority", v.priority},
            {"weight", v.weight},
            {"contextSwitches", v.contextSwitches},
            {"preemptions", v.preemptions},
            {"migrations", v.migrations},
            {"affinityCores", v.affinityCores}};
}

json toJson(const VirtualMachine& vm, const Hypervisor& hv) {
    json vcpus = json::array();
    for (Id id : vm.vcpuIds) vcpus.push_back(toJson(hv.vcpu(id)));
    return {{"id", vm.id},
            {"name", vm.name},
            {"hostId", vm.hostId},
            {"ramMiB", vm.ramMiB},
            {"priority", vm.priority},
            {"weight", vm.weight},
            {"state", toString(vm.state)},
            {"vcpus", vcpus}};
}

json toJson(const Workload& w, const SchedulerConfig* schedCfg) {
    int effectivePrio = w.priority;
    if (schedCfg && schedCfg->agingEnabled && w.agingBoost > 0) {
        effectivePrio = schedCfg->higherNumberHigherPriority
                            ? std::min(99, w.priority + static_cast<int>(w.agingBoost))
                            : std::max(0, w.priority - static_cast<int>(w.agingBoost));
    }
    return {{"id", w.id},
            {"vmId", w.vmId},
            {"targetVcpuId", optId(w.targetVcpuId)},
            {"name", w.name},
            {"type", toString(w.type)},
            {"state", toString(w.state)},
            {"arrivalTick", w.arrivalTick},
            {"burstTicks", w.burstTicks},
            {"remainingTicks", w.remainingTicks},
            {"executedTicks", w.executedTicks()},
            {"priority", w.priority},
            {"effectivePriority", effectivePrio},
            {"agingBoost", w.agingBoost},
            {"weight", w.weight},
            {"burstFromRng", w.burstFromRng},
            {"ioWaitTicksRemaining", w.ioWaitTicksRemaining},
            {"blockedWaitTotalTicks", w.blockedWaitTotalTicks},
            {"vcpuId", optId(w.vcpuId)},
            {"firstRunTick", optU64(w.firstRunTick)},
            {"completionTick", optU64(w.completionTick)},
            {"waitingTicks", optU64(w.waitingTicks())},
            {"turnaroundTicks", optU64(w.turnaroundTicks())},
            {"responseTicks", optU64(w.responseTicks())}};
}

json toJson(const SimEvent& e) {
    return {{"seq", e.seq},
            {"epoch", e.epoch},
            {"tick", e.tick},
            {"timeUs", e.timeUs},
            {"type", toString(e.type)},
            {"hostId", optId(e.hostId)},
            {"coreId", optId(e.coreId)},
            {"vmId", optId(e.vmId)},
            {"vcpuId", optId(e.vcpuId)},
            {"workloadId", optId(e.workloadId)},
            {"value", e.value ? json(*e.value) : json(nullptr)},
            {"detail", e.detail}};
}

json toJson(const SchedulerConfig& cfg) {
    return {{"algorithm", toString(cfg.algorithm)},
            {"quantumTicks", cfg.quantumTicks},
            {"preemptive", cfg.preemptive},
            {"higherNumberHigherPriority", cfg.higherNumberHigherPriority},
            {"contextSwitchOverheadTicks", cfg.contextSwitchOverheadTicks},
            {"agingEnabled", cfg.agingEnabled},
            {"agingIntervalTicks", cfg.agingIntervalTicks}};
}

json toJson(const ContextSwitchRecord& cs) {
    return {{"id", cs.id},
            {"hostId", cs.hostId},
            {"coreId", cs.coreId},
            {"prevVcpuId", optId(cs.prevVcpuId)},
            {"nextVcpuId", optId(cs.nextVcpuId)},
            {"tick", cs.tick},
            {"timeUs", cs.timeUs},
            {"reason", toString(cs.reason)},
            {"overheadTicks", cs.overheadTicks}};
}

json toJson(const CoreTimelineSegment& seg) {
    return {{"hostId", seg.hostId},
            {"coreId", seg.coreId},
            {"coreIndex", seg.coreIndex},
            {"startTick", seg.startTick},
            {"endTick", seg.endTick},
            {"state", toString(seg.state)},
            {"vcpuId", optId(seg.vcpuId)},
            {"vmId", optId(seg.vmId)},
            {"workloadId", optId(seg.workloadId)}};
}

json toJson(const SimulationMetrics& m) {
    json hosts = json::array();
    for (const auto& h : m.hosts) {
        hosts.push_back({{"hostId", h.hostId},
                         {"name", h.name},
                         {"coreCount", h.coreCount},
                         {"busyTicks", h.busyTicks},
                         {"idleTicks", h.idleTicks},
                         {"switchingTicks", h.switchingTicks},
                         {"elapsedTicks", h.elapsedTicks},
                         {"utilizationPct", h.utilizationPct},
                         {"contextSwitches", h.contextSwitches}});
    }
    json cores = json::array();
    for (const auto& c : m.cores) {
        cores.push_back({{"coreId", c.coreId},
                         {"hostId", c.hostId},
                         {"index", c.index},
                         {"busyTicks", c.busyTicks},
                         {"idleTicks", c.idleTicks},
                         {"switchingTicks", c.switchingTicks},
                         {"elapsedTicks", c.elapsedTicks},
                         {"utilizationPct", c.utilizationPct},
                         {"contextSwitches", c.contextSwitches}});
    }
    json vcpus = json::array();
    for (const auto& v : m.vcpus) {
        vcpus.push_back({{"vcpuId", v.vcpuId},
                         {"vmId", v.vmId},
                         {"vmName", v.vmName},
                         {"index", v.index},
                         {"priority", v.priority},
                         {"weight", v.weight},
                         {"runTicks", v.runTicks},
                         {"waitTicks", v.waitTicks},
                         {"virtualRuntime", v.virtualRuntime},
                         {"contextSwitches", v.contextSwitches},
                         {"preemptions", v.preemptions},
                         {"migrations", v.migrations},
                         {"targetSharePct", v.targetSharePct},
                         {"actualSharePct", v.actualSharePct}});
    }
    return {{"simulated", true},
            {"totalSimulatedTicks", m.totalSimulatedTicks},
            {"totalSimulatedTimeUs", m.totalSimulatedTimeUs},
            {"timestepUs", m.timestepUs},
            {"totalUtilizationPct", m.totalUtilizationPct},
            {"totalBusyTicks", m.totalBusyTicks},
            {"totalIdleTicks", m.totalIdleTicks},
            {"totalSwitchingTicks", m.totalSwitchingTicks},
            {"totalContextSwitches", m.totalContextSwitches},
            {"totalPreemptions", m.totalPreemptions},
            {"totalVcpuMigrations", m.totalVcpuMigrations},
            {"completedWorkloads", m.completedWorkloads},
            {"runningWorkloads", m.runningWorkloads},
            {"readyWorkloads", m.readyWorkloads},
            {"blockedWorkloads", m.blockedWorkloads},
            {"pendingWorkloads", m.pendingWorkloads},
            {"totalWorkloads", m.totalWorkloads},
            {"avgWaitingTicks", m.avgWaitingTicks},
            {"avgWaitingTimeMs", m.avgWaitingTimeMs},
            {"avgTurnaroundTicks", m.avgTurnaroundTicks},
            {"avgTurnaroundTimeMs", m.avgTurnaroundTimeMs},
            {"avgResponseTicks", m.avgResponseTicks},
            {"avgResponseTimeMs", m.avgResponseTimeMs},
            {"throughputPerSec", m.throughputPerSec},
            {"throughputPer100Ticks", m.throughputPer100Ticks},
            {"jainFairnessIndex", m.jainFairnessIndex},
            {"loadBalanceImbalancePct", m.loadBalanceImbalancePct},
            {"hosts", hosts},
            {"cores", cores},
            {"vcpus", vcpus}};
}

json toJson(const persistence::ExperimentRecord& r, bool includeState) {
    json out = {{"id", r.id},
                {"ownerUserId", r.ownerUserId ? json(*r.ownerUserId) : json(nullptr)},
                {"ownerEmail", r.ownerEmail},
                {"ownerName", r.ownerName},
                {"name", r.name},
                {"description", r.description},
                {"domain", r.domain},
                {"engineVersion", r.engineVersion},
                {"versionNumber", r.versionNumber},
                {"seed", r.seed},
                {"scheduler", r.scheduler},
                {"timestepUs", r.timestepUs},
                {"status", r.status},
                {"digest", r.digest},
                {"config", parseOrObject(r.configJson, json::object())},
                {"workloads", parseOrObject(r.workloadsJson, json::array())},
                {"results", parseOrObject(r.resultsJson, json::object())},
                {"metrics", parseOrObject(r.metricsJson, json::object())},
                {"createdAt", r.createdAt},
                {"executedAt", r.executedAt},
                {"updatedAt", r.updatedAt}};
    if (includeState) out["state"] = parseOrObject(r.stateJson, json::object());
    return out;
}

json modulesJson() {
    json out = json::array();
    for (const auto& m : kModules)
        out.push_back({{"name", m.name}, {"status", toString(m.status)}, {"milestone", m.milestone}, {"note", m.note}});
    return out;
}

// ---------------------------------------------------------------------------
// P6 Memory Virtualization Serialization
// ---------------------------------------------------------------------------

json toJson(const MemoryConfig& cfg) {
    return {{"addressBits", cfg.addressBits},
            {"pageSizeBytes", cfg.pageSizeBytes},
            {"pageTableLevels", cfg.pageTableLevels},
            {"tlbCapacity", cfg.tlbCapacity},
            {"tlbHitLatencyNs", cfg.tlbHitLatencyNs},
            {"pageWalkLevelLatencyNs", cfg.pageWalkLevelLatencyNs},
            {"pageFaultPenaltyNs", cfg.pageFaultPenaltyNs},
            {"autoAllocateOnFault", cfg.autoAllocateOnFault},
            {"hugePagesEnabled", cfg.hugePagesEnabled}};
}

json toJson(const MemoryMetrics& m) {
    return {{"totalAccesses", m.totalAccesses},
            {"tlbHits", m.tlbHits},
            {"tlbMisses", m.tlbMisses},
            {"tlbHitRatio", m.tlbHitRatio},
            {"tlbMissRatio", m.tlbMissRatio},
            {"pageTableWalks", m.pageTableWalks},
            {"pageFaults", m.pageFaults},
            {"permissionFaults", m.permissionFaults},
            {"eptViolations", m.eptViolations},
            {"tlbEvictions", m.tlbEvictions},
            {"tlbFlushes", m.tlbFlushes},
            {"tlbShootdowns", m.tlbShootdowns},
            {"hugePageHits", m.hugePageHits},
            {"totalLatencyNs", m.totalLatencyNs},
            {"averageLatencyNs", m.averageLatencyNs}};
}

json toJson(const TranslationResult& tr) {
    json steps = json::array();
    for (const auto& s : tr.walkSteps) {
        steps.push_back({{"stepIndex", s.stepIndex},
                         {"stage", s.stage},
                         {"description", s.description},
                         {"indexValue", s.indexValue},
                         {"resolvedFrame", s.resolvedFrame},
                         {"success", s.success},
                         {"latencyNs", s.latencyNs}});
    }
    return {{"id", tr.id},
            {"tick", tr.tick},
            {"vmId", tr.vmId},
            {"accessType", toString(tr.accessType)},
            {"gva", tr.gva},
            {"vpn", tr.vpn},
            {"offset", tr.offset},
            {"vpnLevelIndices", tr.vpnLevelIndices},
            {"tlbHit", tr.tlbHit},
            {"tlbSlot", tr.tlbSlot ? json(*tr.tlbSlot) : json(nullptr)},
            {"pageFault", tr.pageFault},
            {"permissionFault", tr.permissionFault},
            {"eptViolation", tr.eptViolation},
            {"faultReason", tr.faultReason},
            {"gpfn", optU64(tr.gpfn)},
            {"gpa", optU64(tr.gpa)},
            {"hpfn", optU64(tr.hpfn)},
            {"hpa", optU64(tr.hpa)},
            {"evictedTlbEntry", tr.evictedTlbEntry},
            {"evictedVpn", optU64(tr.evictedVpn)},
            {"latencyNs", tr.latencyNs},
            {"walkSteps", steps}};
}

json toJson(const MemoryExperimentReport& rep) {
    json trace = json::array();
    for (const auto& tr : rep.trace) trace.push_back(toJson(tr));
    json cmp = json::array();
    for (const auto& c : rep.capacityComparison) {
        cmp.push_back({{"tlbCapacity", c.tlbCapacity},
                       {"accesses", c.accesses},
                       {"hits", c.hits},
                       {"misses", c.misses},
                       {"hitRatio", c.hitRatio},
                       {"avgLatencyNs", c.avgLatencyNs}});
    }
    return {{"experimentId", rep.experimentId},
            {"title", rep.title},
            {"summary", rep.summary},
            {"configUsed", toJson(rep.configUsed)},
            {"metrics", toJson(rep.metrics)},
            {"trace", trace},
            {"capacityComparison", cmp}};
}

json memoryStateJson(const MemoryManager& mem) {
    json tlbEntries = json::array();
    for (const auto& e : mem.tlb().entries()) {
        tlbEntries.push_back({{"slotIndex", e.slotIndex},
                              {"valid", e.valid},
                              {"vmId", e.vmId},
                              {"vpn", e.vpn},
                              {"gpfn", e.gpfn},
                              {"hpfn", e.hpfn},
                              {"permissions", e.permissions.str()},
                              {"lruOrder", e.lruOrder},
                              {"hitCount", e.hitCount},
                              {"insertedTick", e.insertedTick},
                              {"lastHitTick", e.lastHitTick}});
    }

    json tables = json::array();
    for (const auto& pt : mem.pageTables()) {
        json gArr = json::array();
        for (const auto& g : pt.guestEntries) {
            gArr.push_back({{"vmId", g.vmId},
                            {"vpn", g.vpn},
                            {"gpfn", g.gpfn},
                            {"valid", g.valid},
                            {"dirty", g.dirty},
                            {"accessed", g.accessed},
                            {"permissions", g.permissions.str()},
                            {"read", g.permissions.read},
                            {"write", g.permissions.write},
                            {"execute", g.permissions.execute},
                            {"lastAccessedTick", g.lastAccessedTick}});
        }
        json eArr = json::array();
        for (const auto& ep : pt.eptEntries) {
            eArr.push_back({{"vmId", ep.vmId},
                            {"gpfn", ep.gpfn},
                            {"hpfn", ep.hpfn},
                            {"valid", ep.valid},
                            {"permissions", ep.permissions.str()}});
        }
        tables.push_back({{"vmId", pt.vmId}, {"guestEntries", gArr}, {"eptEntries", eArr}});
    }

    json hist = json::array();
    const auto& hList = mem.history();
    const std::size_t hStart = hList.size() > 64 ? hList.size() - 64 : 0;
    for (std::size_t i = hStart; i < hList.size(); ++i) hist.push_back(toJson(hList[i]));

    return {{"simulated", true},
            {"config", toJson(mem.config())},
            {"offsetBits", mem.offsetBits()},
            {"vpnBits", mem.vpnBits()},
            {"tlb",
             {{"capacity", mem.tlb().capacity()},
              {"occupancy", mem.tlb().occupancy()},
              {"entries", tlbEntries}}},
            {"pageTables", tables},
            {"metrics", toJson(mem.metrics())},
            {"history", hist},
            {"lastExperiment", mem.lastExperiment() ? toJson(*mem.lastExperiment()) : json(nullptr)}};
}

// ---------------------------------------------------------------------------
// P7 VM Migration Serialization
// ---------------------------------------------------------------------------

json toJson(const MigrationConfig& cfg) {
    return {{"vmId", cfg.vmId},
            {"sourceHostId", cfg.sourceHostId},
            {"destHostId", cfg.destHostId},
            {"mode", toString(cfg.mode)},
            {"vmMemoryMiB", cfg.vmMemoryMiB},
            {"bandwidthMiBPerSec", cfg.bandwidthMiBPerSec},
            {"dirtyPageRateMiBPerSec", cfg.dirtyPageRateMiBPerSec},
            {"pageSizeBytes", cfg.pageSizeBytes},
            {"maxPrecopyIterations", cfg.maxPrecopyIterations},
            {"stopAndCopyThresholdMiB", cfg.stopAndCopyThresholdMiB},
            {"stopAndCopyOverheadMs", cfg.stopAndCopyOverheadMs},
            {"timeoutMs", cfg.timeoutMs},
            {"failureInjection", cfg.failureInjection}};
}

json toJson(const MigrationMetrics& m) {
    return {{"vmMemoryMiB", m.vmMemoryMiB},
            {"totalPages", m.totalPages},
            {"totalTransferredMiB", m.totalTransferredMiB},
            {"totalPagesTransferred", m.totalPagesTransferred},
            {"totalDirtyMiBGenerated", m.totalDirtyMiBGenerated},
            {"totalDirtyPagesGenerated", m.totalDirtyPagesGenerated},
            {"remainingDirtyMiB", m.remainingDirtyMiB},
            {"completedPrecopyIterations", m.completedPrecopyIterations},
            {"totalDurationMs", m.totalDurationMs},
            {"downtimeMs", m.downtimeMs},
            {"transferEfficiencyPct", m.transferEfficiencyPct},
            {"sourceHostRamUtilBeforePct", m.sourceHostRamUtilBeforePct},
            {"sourceHostRamUtilAfterPct", m.sourceHostRamUtilAfterPct},
            {"destHostRamUtilBeforePct", m.destHostRamUtilBeforePct},
            {"destHostRamUtilAfterPct", m.destHostRamUtilAfterPct}};
}

json toJson(const MigrationSession& s) {
    json iters = json::array();
    for (const auto& it : s.iterations) {
        iters.push_back({{"iteration", it.iteration},
                         {"phase", it.phase},
                         {"inputDirtyMiB", it.inputDirtyMiB},
                         {"pagesTransferred", it.pagesTransferred},
                         {"transferredMiB", it.transferredMiB},
                         {"dirtyPagesGenerated", it.dirtyPagesGenerated},
                         {"dirtyMiBGenerated", it.dirtyMiBGenerated},
                         {"remainingDirtyMiB", it.remainingDirtyMiB},
                         {"durationMs", it.durationMs},
                         {"vmPaused", it.vmPaused}});
    }
    json tl = json::array();
    for (const auto& ev : s.timeline) {
        tl.push_back({{"seq", ev.seq},
                      {"tick", ev.tick},
                      {"state", toString(ev.state)},
                      {"message", ev.message},
                      {"elapsedMs", ev.elapsedMs}});
    }
    return {{"id", s.id},
            {"state", toString(s.state)},
            {"paused", s.paused},
            {"vmName", s.vmName},
            {"sourceHostName", s.sourceHostName},
            {"destHostName", s.destHostName},
            {"statusDetail", s.statusDetail},
            {"failureReason", s.failureReason},
            {"currentPrecopyIteration", s.currentPrecopyIteration},
            {"startedTick", s.startedTick},
            {"completedTick", optU64(s.completedTick)},
            {"config", toJson(s.config)},
            {"metrics", toJson(s.metrics)},
            {"iterations", iters},
            {"timeline", tl}};
}

json toJson(const MigrationCandidateScore& c) {
    return {{"hostId", c.hostId},
            {"hostName", c.hostName},
            {"eligible", c.eligible},
            {"freeRamMiB", c.freeRamMiB},
            {"freeCores", c.freeCores},
            {"cpuUtilPct", c.cpuUtilPct},
            {"score", c.score},
            {"reason", c.reason}};
}

json migrationStateJson(const MigrationManager& mig) {
    json hist = json::array();
    for (const auto& s : mig.history()) hist.push_back(toJson(s));
    return {{"simulated", true},
            {"activeSession", toJson(mig.activeSession())},
            {"history", hist}};
}

// ---------------------------------------------------------------------------
// P8 Virtualization Security Serialization
// ---------------------------------------------------------------------------

json toJson(const SecurityPolicy& p) {
    return {{"enforceMemoryIsolation", p.enforceMemoryIsolation},
            {"enforceCrossVmTransferBlock", p.enforceCrossVmTransferBlock},
            {"enforceCpuQuotas", p.enforceCpuQuotas},
            {"enforceMemoryQuotas", p.enforceMemoryQuotas},
            {"enforceVcpuQuotas", p.enforceVcpuQuotas},
            {"enforceWorkloadQuotas", p.enforceWorkloadQuotas},
            {"strictZeroTrustHypercalls", p.strictZeroTrustHypercalls},
            {"auditPermittedAccesses", p.auditPermittedAccesses}};
}

json toJson(const ResourceQuota& q) {
    return {{"vmId", q.vmId},
            {"maxVcpus", q.maxVcpus},
            {"maxRamMiB", q.maxRamMiB},
            {"maxCpuSharePct", q.maxCpuSharePct},
            {"maxActiveWorkloads", q.maxActiveWorkloads}};
}

json toJson(const IsolationBoundary& b) {
    return {{"vmId", b.vmId},
            {"vmName", b.vmName},
            {"hostId", b.hostId},
            {"securityDomainId", b.securityDomainId},
            {"hpaStartFrame", b.hpaStartFrame},
            {"hpaEndFrame", b.hpaEndFrame},
            {"allocatedVcpus", b.allocatedVcpus},
            {"allocatedRamMiB", b.allocatedRamMiB},
            {"activeWorkloads", b.activeWorkloads},
            {"isolated", b.isolated}};
}

json toJson(const SecurityEvent& ev) {
    return {{"id", ev.id},
            {"tick", ev.tick},
            {"timeUs", ev.timeUs},
            {"type", toString(ev.type)},
            {"severity", toString(ev.severity)},
            {"sourceVmId", optId(ev.sourceVmId)},
            {"targetVmId", optId(ev.targetVmId)},
            {"resourceType", ev.resourceType},
            {"action", ev.action},
            {"allowed", ev.allowed},
            {"reason", ev.reason}};
}

json toJson(const SecurityMetrics& m) {
    return {{"totalChecks", m.totalChecks},
            {"grantedCount", m.grantedCount},
            {"deniedCount", m.deniedCount},
            {"isolationViolationsBlocked", m.isolationViolationsBlocked},
            {"quotaViolationsBlocked", m.quotaViolationsBlocked},
            {"policyUpdates", m.policyUpdates},
            {"activeBoundaries", m.activeBoundaries}};
}

json toJson(const SecurityExperimentReport& rep) {
    json evs = json::array();
    for (const auto& e : rep.eventsGenerated) evs.push_back(toJson(e));
    return {{"experimentId", rep.experimentId},
            {"title", rep.title},
            {"summary", rep.summary},
            {"policyUsed", toJson(rep.policyUsed)},
            {"metrics", toJson(rep.metrics)},
            {"eventsGenerated", evs}};
}

json securityStateJson(const SecurityManager& sec) {
    json quotas = json::array();
    for (const auto& q : sec.vmQuotas()) quotas.push_back(toJson(q));
    json bounds = json::array();
    for (const auto& b : sec.boundaries()) bounds.push_back(toJson(b));
    json audit = json::array();
    const auto& log = sec.auditLog();
    const std::size_t aStart = log.size() > 120 ? log.size() - 120 : 0;
    for (std::size_t i = aStart; i < log.size(); ++i) audit.push_back(toJson(log[i]));

    return {{"simulated", true},
            {"policy", toJson(sec.policy())},
            {"defaultQuota", toJson(sec.defaultQuota())},
            {"vmQuotas", quotas},
            {"boundaries", bounds},
            {"metrics", toJson(sec.metrics())},
            {"auditLog", audit},
            {"lastExperiment", sec.lastExperiment() ? toJson(*sec.lastExperiment()) : json(nullptr)}};
}

json snapshotJson(const SimulationEngine& engine) {
    json hosts = json::array();
    for (const auto& h : engine.hosts().hosts()) hosts.push_back(toJson(h));
    json vms = json::array();
    for (const auto& vm : engine.hypervisor().vms()) {
        if (!vm.deleted) vms.push_back(toJson(vm, engine.hypervisor()));
    }
    json workloads = json::array();
    for (const auto& w : engine.workloads().all()) workloads.push_back(toJson(w, &engine.schedulerConfig()));
    json switches = json::array();
    const auto& csList = engine.contextSwitches();
    const std::size_t csStart = csList.size() > 200 ? csList.size() - 200 : 0;
    for (std::size_t i = csStart; i < csList.size(); ++i) switches.push_back(toJson(csList[i]));

    json timeline = json::array();
    const auto& tlList = engine.timeline();
    const std::size_t tlStart = tlList.size() > 600 ? tlList.size() - 600 : 0;
    for (std::size_t i = tlStart; i < tlList.size(); ++i) timeline.push_back(toJson(tlList[i]));

    json vmSnapshots = json::array();
    for (const auto& vs : engine.vmSnapshots()) {
        vmSnapshots.push_back({{"id", vs.id},
                               {"vmId", vs.vmId},
                               {"label", vs.label},
                               {"tick", vs.tick},
                               {"timeUs", vs.timeUs},
                               {"hostId", vs.hostId},
                               {"vcpuCount", vs.vcpuCount},
                               {"ramMiB", vs.ramMiB},
                               {"capturedState", toString(vs.capturedState)},
                               {"priority", vs.priority},
                               {"weight", vs.weight}});
    }

    const auto& cv = engine.cpuVirtTelemetry();
    std::size_t totalCoresCount = 0;
    for (const auto& h : engine.hosts().hosts()) totalCoresCount += h.cores.size();
    std::size_t totalVcpusCount = 0;
    for (const auto& v : engine.hypervisor().vms())
        if (!v.deleted) totalVcpusCount += v.vcpuIds.size();
    const double overcommit = totalCoresCount == 0
                                  ? 0.0
                                  : static_cast<double>(totalVcpusCount) / static_cast<double>(totalCoresCount);

    const auto& cfg = engine.config();
    return {{"simulated", true},
            {"epoch", engine.epoch()},
            {"lastSeq", engine.events().lastSeq()},
            {"digest", digestHex(engine.stateDigest())},
            {"clock",
             {{"tick", engine.clock().tick()},
              {"timeUs", engine.clock().nowUs()},
              {"timestepUs", engine.clock().timestepUs()}}},
            {"run",
             {{"mode", toString(engine.runState())},
              {"state", toString(engine.runState())},
              {"note", "deterministic logical clock"}}},
            {"config",
             {{"seed", engine.seed()},
              {"scheduler", std::string(engine.scheduler().name())},
              {"schedulerConfig", toJson(engine.schedulerConfig())},
              {"maxHosts", cfg.hostLimits.maxHosts},
              {"coresPerHost", cfg.hostLimits.coresPerHost},
              {"maxCoresPerHost", cfg.hostLimits.maxCoresPerHost},
              {"maxVms", cfg.vmLimits.maxVms},
              {"minVcpusPerVm", cfg.vmLimits.minVcpus},
              {"maxVcpusPerVm", cfg.vmLimits.maxVcpus},
              {"rngBurstMinTicks", cfg.rngBurstMinTicks},
              {"rngBurstMaxTicks", cfg.rngBurstMaxTicks},
              {"maxTicksPerStep", cfg.maxTicksPerStep}}},
            {"cpuVirt",
             {{"hypervisorType", toString(cv.hypervisorType)},
              {"mode", toString(cv.mode)},
              {"vmEntries", cv.vmEntries},
              {"vmExits", cv.vmExits},
              {"ringTraps", cv.ringTraps},
              {"translatedBlocks", cv.translatedBlocks},
              {"lastTrapInstruction", cv.lastTrapInstruction},
              {"cpuOvercommitRatio", overcommit}}},
            {"hosts", hosts},
            {"vms", vms},
            {"vmSnapshots", vmSnapshots},
            {"workloads", workloads},
            {"contextSwitches", switches},
            {"timeline", timeline},
            {"metrics", toJson(engine.computeMetrics())},
            {"memory", memoryStateJson(engine.memory())},
            {"paging", pagingStateJson(engine.paging())},
            {"migration", migrationStateJson(engine.migration())},
            {"storage", storageStateJson(engine.storage())},
            {"network", networkStateJson(engine.network())},
            {"security", securityStateJson(engine.security())}};
}

// ---------------------------------------------------------------------------
// Phase 4: Paging & Frame Management JSON
// ---------------------------------------------------------------------------

json toJson(const PagingConfig& cfg) {
    return {{"algorithm", toString(cfg.algorithm)},
            {"frameCount", cfg.frameCount},
            {"pageSizeKiB", cfg.pageSizeKiB},
            {"avgObjectBytes", cfg.avgObjectBytes},
            {"workingSetWindow", cfg.workingSetWindow},
            {"hugePagesEnabled", cfg.hugePagesEnabled},
            {"ksmAutoEnabled", cfg.ksmAutoEnabled}};
}

json toJson(const PagingMetrics& m) {
    return {{"totalAccesses", m.totalAccesses},
            {"pageHits", m.pageHits},
            {"pageFaults", m.pageFaults},
            {"hitRatio", m.hitRatio},
            {"faultRate", m.faultRate},
            {"evictions", m.evictions},
            {"dirtyWritebacks", m.dirtyWritebacks},
            {"swapIns", m.swapIns},
            {"cowFaults", m.cowFaults},
            {"ksmMergedPages", m.ksmMergedPages},
            {"ksmFramesSaved", m.ksmFramesSaved},
            {"balloonReclaimedFrames", m.balloonReclaimedFrames},
            {"internalFragmentationPct", m.internalFragmentationPct},
            {"externalFragmentationPct", m.externalFragmentationPct},
            {"usedFrames", m.usedFrames},
            {"freeFrames", m.freeFrames},
            {"sharedFrames", m.sharedFrames},
            {"swapUsed", m.swapUsed},
            {"workingSetSize", m.workingSetSize},
            {"thrashingDetected", m.thrashingDetected}};
}

json toJson(const PagingStepRecord& step) {
    return {{"stepIndex", step.stepIndex},
            {"tick", step.tick},
            {"vmId", step.vmId},
            {"vpn", step.vpn},
            {"write", step.write},
            {"hit", step.hit},
            {"pageFault", step.pageFault},
            {"swapIn", step.swapIn},
            {"dirtyWriteback", step.dirtyWriteback},
            {"cowBreak", step.cowBreak},
            {"frameNumber", step.frameNumber},
            {"evictedVmId", optId(step.evictedVmId)},
            {"evictedVpn", optU64(step.evictedVpn)},
            {"clockHandAfter", step.clockHandAfter},
            {"workingSetSize", step.workingSetSize},
            {"thrashing", step.thrashing},
            {"algorithm", step.algorithm},
            {"action", step.action},
            {"explanation", step.explanation}};
}

json toJson(const PagingComparisonReport& rep) {
    json runs = json::array();
    for (const auto& r : rep.runs) {
        json trace = json::array();
        for (const auto& s : r.trace) trace.push_back(toJson(s));
        runs.push_back({{"algorithm", r.algorithm},
                        {"accesses", r.accesses},
                        {"hits", r.hits},
                        {"pageFaults", r.pageFaults},
                        {"evictions", r.evictions},
                        {"dirtyWritebacks", r.dirtyWritebacks},
                        {"hitRatio", r.hitRatio},
                        {"faultRate", r.faultRate},
                        {"trace", trace}});
    }
    return {{"vmId", rep.vmId},
            {"frameCount", rep.frameCount},
            {"sequence", rep.sequence},
            {"runs", runs},
            {"summary", rep.summary}};
}

json pagingStateJson(const PagingManager& paging) {
    json frames = json::array();
    for (const auto& f : paging.frames()) {
        json aliases = json::array();
        for (const auto& a : f.sharedAliases) {
            aliases.push_back({{"vmId", a.first}, {"vpn", a.second}});
        }
        frames.push_back({{"frameNumber", f.frameNumber},
                          {"occupied", f.occupied},
                          {"ownerVmId", optId(f.ownerVmId)},
                          {"vpn", optU64(f.vpn)},
                          {"referenced", f.referenced},
                          {"dirty", f.dirty},
                          {"hugePage", f.hugePage},
                          {"cowShared", f.cowShared},
                          {"refCount", f.refCount},
                          {"loadedOrder", f.loadedOrder},
                          {"lastAccessOrder", f.lastAccessOrder},
                          {"loadedTick", f.loadedTick},
                          {"contentHash", f.contentHash},
                          {"sharedAliases", aliases}});
    }

    json swap = json::array();
    for (const auto& s : paging.swapSlots()) {
        swap.push_back({{"vmId", s.vmId},
                        {"vpn", s.vpn},
                        {"dirty", s.dirty},
                        {"writebackCount", s.writebackCount},
                        {"lastSwappedTick", s.lastSwappedTick}});
    }

    json quotas = json::array();
    for (const auto& q : paging.quotas()) {
        quotas.push_back({{"vmId", q.vmId},
                          {"maxFrames", q.maxFrames},
                          {"balloonInflatedFrames", q.balloonInflatedFrames},
                          {"effectiveLimit", q.effectiveLimit()},
                          {"residentFrames", q.residentFrames},
                          {"dirtyFrames", q.dirtyFrames},
                          {"cowSharedPages", q.cowSharedPages},
                          {"swappedPages", q.swappedPages},
                          {"workingSetSize", q.workingSetSize},
                          {"thrashingDetected", q.thrashingDetected},
                          {"pressurePct", q.pressurePct}});
    }

    json hist = json::array();
    const auto& hList = paging.history();
    const std::size_t hStart = hList.size() > 64 ? hList.size() - 64 : 0;
    for (std::size_t i = hStart; i < hList.size(); ++i) hist.push_back(toJson(hList[i]));

    return {{"simulated", true},
            {"config", toJson(paging.config())},
            {"clockHand", paging.clockHand()},
            {"frames", frames},
            {"swapSlots", swap},
            {"quotas", quotas},
            {"metrics", toJson(paging.metrics())},
            {"history", hist},
            {"lastComparison", paging.lastComparison() ? toJson(*paging.lastComparison()) : json(nullptr)}};
}

// ---------------------------------------------------------------------------
// Phase 5: Storage & Network Virtualization JSON
// ---------------------------------------------------------------------------

json toJson(const StorageIoRecord& rec) {
    return {{"id", rec.id},
            {"tick", rec.tick},
            {"diskId", rec.diskId},
            {"vmId", rec.vmId},
            {"op", rec.op},
            {"ioPath", rec.ioPath},
            {"sizeKiB", rec.sizeKiB},
            {"queueDepth", rec.queueDepth},
            {"interruptsGenerated", rec.interruptsGenerated},
            {"vmExitsTriggered", rec.vmExitsTriggered},
            {"latencyUs", rec.latencyUs},
            {"iops", rec.iops},
            {"thinExpanded", rec.thinExpanded}};
}

json storageStateJson(const StorageManager& storage) {
    const auto& pool = storage.pool();
    json disks = json::array();
    for (const auto& d : storage.disks()) {
        disks.push_back({{"id", d.id},
                         {"name", d.name},
                         {"vmId", d.vmId},
                         {"hostId", d.hostId},
                         {"format", toString(d.format)},
                         {"provisioning", toString(d.provisioning)},
                         {"ioBackend", toString(d.ioBackend)},
                         {"virtualSizeGiB", d.virtualSizeGiB},
                         {"allocatedGiB", d.allocatedGiB},
                         {"queueDepth", d.queueDepth},
                         {"iommuDmaEnabled", d.iommuDmaEnabled},
                         {"snapshotCount", d.snapshotCount},
                         {"readOps", d.readOps},
                         {"writeOps", d.writeOps},
                         {"lastIops", d.lastIops},
                         {"avgLatencyUs", d.avgLatencyUs},
                         {"irqCount", d.irqCount},
                         {"vmExitCount", d.vmExitCount}});
    }
    json snaps = json::array();
    for (const auto& s : storage.snapshots()) {
        snaps.push_back({{"id", s.id},
                         {"diskId", s.diskId},
                         {"parentSnapshotId", optId(s.parentSnapshotId)},
                         {"label", s.label},
                         {"deltaGiB", s.deltaGiB},
                         {"createdTick", s.createdTick}});
    }
    json hist = json::array();
    const auto& hList = storage.ioHistory();
    const std::size_t hStart = hList.size() > 64 ? hList.size() - 64 : 0;
    for (std::size_t i = hStart; i < hList.size(); ++i) hist.push_back(toJson(hList[i]));

    const auto& m = storage.metrics();
    return {{"simulated", true},
            {"pool",
             {{"totalCapacityGiB", pool.totalCapacityGiB},
              {"thickAllocatedGiB", pool.thickAllocatedGiB},
              {"thinUsedGiB", pool.thinUsedGiB},
              {"usedPoolGiB", pool.usedPoolGiB()},
              {"freePoolGiB", pool.freePoolGiB()},
              {"virtualProvisionedGiB", pool.virtualProvisionedGiB},
              {"overcommitRatio", pool.overcommitRatio}}},
            {"disks", disks},
            {"snapshots", snaps},
            {"ioHistory", hist},
            {"metrics",
             {{"totalIoOps", m.totalIoOps},
              {"totalReadOps", m.totalReadOps},
              {"totalWriteOps", m.totalWriteOps},
              {"totalInterrupts", m.totalInterrupts},
              {"totalVmExitsForIo", m.totalVmExitsForIo},
              {"totalDmaTransfers", m.totalDmaTransfers},
              {"aggregateIops", m.aggregateIops},
              {"averageLatencyUs", m.averageLatencyUs}}}};
}

json toJson(const PacketTraceRecord& rec) {
    return {{"id", rec.id},
            {"tick", rec.tick},
            {"sourceNicId", rec.sourceNicId},
            {"destNicId", rec.destNicId},
            {"sourceVmId", rec.sourceVmId},
            {"destVmId", rec.destVmId},
            {"switchId", rec.switchId},
            {"vlanId", rec.vlanId},
            {"packetBytes", rec.packetBytes},
            {"delivered", rec.delivered},
            {"crossHost", rec.crossHost},
            {"dropReason", rec.dropReason},
            {"latencyUs", rec.latencyUs},
            {"throughputMbps", rec.throughputMbps},
            {"hops", rec.hops}};
}

json networkStateJson(const NetworkManager& network) {
    json switches = json::array();
    for (const auto& sw : network.switches()) {
        switches.push_back({{"id", sw.id},
                            {"name", sw.name},
                            {"hostId", sw.hostId},
                            {"forwardingMode", toString(sw.forwardingMode)},
                            {"pathMode", toString(sw.pathMode)},
                            {"vlanIsolationEnabled", sw.vlanIsolationEnabled},
                            {"linkBandwidthMbps", sw.linkBandwidthMbps},
                            {"baseLatencyUs", sw.baseLatencyUs},
                            {"packetLossPct", sw.packetLossPct},
                            {"utilizedMbps", sw.utilizedMbps},
                            {"packetsRouted", sw.packetsRouted},
                            {"packetsDropped", sw.packetsDropped}});
    }
    json vnics = json::array();
    for (const auto& n : network.vnics()) {
        vnics.push_back({{"id", n.id},
                         {"name", n.name},
                         {"vmId", n.vmId},
                         {"hostId", n.hostId},
                         {"switchId", n.switchId},
                         {"macAddress", n.macAddress},
                         {"vlanId", n.vlanId},
                         {"linkUp", n.linkUp},
                         {"srIovVf", n.srIovVf},
                         {"txPackets", n.txPackets},
                         {"rxPackets", n.rxPackets},
                         {"droppedPackets", n.droppedPackets}});
    }
    json hist = json::array();
    const auto& pList = network.packetHistory();
    const std::size_t pStart = pList.size() > 64 ? pList.size() - 64 : 0;
    for (std::size_t i = pStart; i < pList.size(); ++i) hist.push_back(toJson(pList[i]));

    const auto& m = network.metrics();
    return {{"simulated", true},
            {"switches", switches},
            {"vnics", vnics},
            {"packetHistory", hist},
            {"metrics",
             {{"totalPackets", m.totalPackets},
              {"deliveredPackets", m.deliveredPackets},
              {"droppedPackets", m.droppedPackets},
              {"deliveryRatio", m.deliveryRatio},
              {"averageLatencyUs", m.averageLatencyUs},
              {"aggregateThroughputMbps", m.aggregateThroughputMbps}}}};
}

}  // namespace virtusim::api
