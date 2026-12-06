#include "simulation/SecurityManager.hpp"

#include <algorithm>
#include <iomanip>
#include <sstream>

namespace virtusim {

namespace {

std::string toHexFrame(std::uint64_t val) {
    std::ostringstream oss;
    oss << "0x" << std::uppercase << std::hex << std::setw(4) << std::setfill('0') << val;
    return oss.str();
}

}  // namespace

const char* toString(SecurityEventType t) noexcept {
    switch (t) {
        case SecurityEventType::VmCreated: return "VM_CREATED";
        case SecurityEventType::IsolationBoundaryCreated: return "ISOLATION_BOUNDARY_CREATED";
        case SecurityEventType::ResourceAccessGranted: return "RESOURCE_ACCESS_GRANTED";
        case SecurityEventType::ResourceAccessDenied: return "RESOURCE_ACCESS_DENIED";
        case SecurityEventType::QuotaExceeded: return "QUOTA_EXCEEDED";
        case SecurityEventType::InvalidMemoryAccess: return "INVALID_MEMORY_ACCESS";
        case SecurityEventType::PolicyUpdated: return "POLICY_UPDATED";
        case SecurityEventType::SecurityViolation: return "SECURITY_VIOLATION";
    }
    return "RESOURCE_ACCESS_GRANTED";
}

const char* toString(SecuritySeverity s) noexcept {
    switch (s) {
        case SecuritySeverity::Info: return "INFO";
        case SecuritySeverity::Warning: return "WARN";
        case SecuritySeverity::Critical: return "CRITICAL";
    }
    return "INFO";
}

SecurityManager::SecurityManager() { reset(); }

void SecurityManager::reset(bool seedDefaults) {
    policy_ = SecurityPolicy{};
    defaultQuota_ = ResourceQuota{};
    defaultQuota_.vmId = 0;
    defaultQuota_.maxVcpus = 8;
    defaultQuota_.maxRamMiB = 8192;
    defaultQuota_.maxCpuSharePct = 80.0;
    defaultQuota_.maxActiveWorkloads = 16;

    vmQuotas_.clear();
    boundaries_.clear();
    auditLog_.clear();
    metrics_ = SecurityMetrics{};
    nextEventId_ = 1;
    lastExperiment_.reset();

    if (seedDefaults) {
        // Seed baseline isolation boundaries for standalone SecurityManager unit usage
        registerVmBoundary(1, "vm-1", 1, 2, 1024, 0, 0);
        registerVmBoundary(2, "vm-2", 1, 2, 1024, 0, 0);
    }
}

void SecurityManager::updatePolicy(const SecurityPolicy& newPolicy, Tick nowTick, SimTimeUs nowUs) {
    policy_ = newPolicy;
    ++metrics_.policyUpdates;

    for (IsolationBoundary& b : boundaries_) {
        b.isolated = policy_.enforceMemoryIsolation && policy_.enforceCrossVmTransferBlock;
    }

    std::string summary = std::string("Policy updated: memoryIsolation=") +
                          (policy_.enforceMemoryIsolation ? "ON" : "OFF") +
                          ", crossVmBlock=" + (policy_.enforceCrossVmTransferBlock ? "ON" : "OFF") +
                          ", cpuQuotas=" + (policy_.enforceCpuQuotas ? "ON" : "OFF") +
                          ", ramQuotas=" + (policy_.enforceMemoryQuotas ? "ON" : "OFF") +
                          ", vcpuQuotas=" + (policy_.enforceVcpuQuotas ? "ON" : "OFF");

    appendAudit(SecurityEventType::PolicyUpdated,
                (policy_.enforceMemoryIsolation ? SecuritySeverity::Info : SecuritySeverity::Warning),
                std::nullopt, std::nullopt, "POLICY", "UPDATE_SECURITY_POLICY", true, summary, nowTick, nowUs);
    emit(EventType::SecurityPolicyUpdated, std::nullopt, metrics_.policyUpdates, summary, nowTick);
}

ResourceQuota SecurityManager::quotaForVm(Id vmId) const noexcept {
    for (const ResourceQuota& q : vmQuotas_) {
        if (q.vmId == vmId) return q;
    }
    ResourceQuota q = defaultQuota_;
    q.vmId = vmId;
    return q;
}

void SecurityManager::setQuota(const ResourceQuota& quota, Tick nowTick, SimTimeUs nowUs) {
    if (quota.maxVcpus == 0 || quota.maxVcpus > 64)
        throw SimError(ErrorCode::InvalidArgument, "maxVcpus quota must be in [1, 64]");
    if (quota.maxRamMiB < 64 || quota.maxRamMiB > 1048576)
        throw SimError(ErrorCode::InvalidArgument, "maxRamMiB quota must be in [64, 1048576]");
    if (quota.maxCpuSharePct <= 0.0 || quota.maxCpuSharePct > 100.0)
        throw SimError(ErrorCode::InvalidArgument, "maxCpuSharePct quota must be in (0, 100]");
    if (quota.maxActiveWorkloads == 0 || quota.maxActiveWorkloads > 256)
        throw SimError(ErrorCode::InvalidArgument, "maxActiveWorkloads quota must be in [1, 256]");

    if (quota.vmId == 0) {
        defaultQuota_ = quota;
    } else {
        auto it = std::find_if(vmQuotas_.begin(), vmQuotas_.end(),
                               [&](const ResourceQuota& q) { return q.vmId == quota.vmId; });
        if (it != vmQuotas_.end()) {
            *it = quota;
        } else {
            vmQuotas_.push_back(quota);
        }
    }

    const std::string desc = (quota.vmId == 0 ? "Global default quota" : ("VM " + std::to_string(quota.vmId) + " quota")) +
                             " set: maxVcpus=" + std::to_string(quota.maxVcpus) +
                             ", maxRam=" + std::to_string(quota.maxRamMiB) + " MiB, maxCpu=" +
                             std::to_string(static_cast<int>(quota.maxCpuSharePct)) + "%";
    appendAudit(SecurityEventType::PolicyUpdated, SecuritySeverity::Info,
                quota.vmId == 0 ? std::nullopt : std::optional<Id>(quota.vmId), std::nullopt,
                "QUOTA", "SET_RESOURCE_QUOTA", true, desc, nowTick, nowUs);
}

void SecurityManager::registerVmBoundary(Id vmId, const std::string& vmName, Id hostId,
                                         std::uint32_t vcpus, std::uint64_t ramMiB,
                                         Tick nowTick, SimTimeUs nowUs, bool publishBusEvent) {
    auto it = std::find_if(boundaries_.begin(), boundaries_.end(),
                           [vmId](const IsolationBoundary& b) { return b.vmId == vmId; });
    const std::uint64_t startFrame = 0x100ULL * vmId;
    const std::uint64_t endFrame = startFrame + 0xFFULL;

    if (it != boundaries_.end()) {
        it->vmName = vmName;
        it->hostId = hostId;
        it->allocatedVcpus = vcpus;
        it->allocatedRamMiB = ramMiB;
        it->isolated = policy_.enforceMemoryIsolation && policy_.enforceCrossVmTransferBlock;
        return;
    }

    IsolationBoundary b;
    b.vmId = vmId;
    b.vmName = vmName;
    b.hostId = hostId;
    b.securityDomainId = static_cast<std::uint32_t>(100 + vmId);
    b.hpaStartFrame = startFrame;
    b.hpaEndFrame = endFrame;
    b.allocatedVcpus = vcpus;
    b.allocatedRamMiB = ramMiB;
    b.activeWorkloads = 0;
    b.isolated = policy_.enforceMemoryIsolation && policy_.enforceCrossVmTransferBlock;
    boundaries_.push_back(b);
    metrics_.activeBoundaries = static_cast<std::uint32_t>(boundaries_.size());

    appendAudit(SecurityEventType::VmCreated, SecuritySeverity::Info, vmId, std::nullopt,
                "VM", "REGISTER_VM", true,
                "Registered VM '" + vmName + "' (ID " + std::to_string(vmId) + ") on Host " + std::to_string(hostId),
                nowTick, nowUs);

    const std::string isoMsg = "Created hardware-assisted SLAT/EPT isolation domain #" +
                               std::to_string(b.securityDomainId) + " for '" + vmName + "' [HPA frames " +
                               toHexFrame(b.hpaStartFrame) + ".." + toHexFrame(b.hpaEndFrame) + "]";
    appendAudit(SecurityEventType::IsolationBoundaryCreated, SecuritySeverity::Info, vmId, std::nullopt,
                "BOUNDARY", "CREATE_ISOLATION_BOUNDARY", true, isoMsg, nowTick, nowUs);
    if (publishBusEvent) {
        emit(EventType::IsolationBoundaryCreated, vmId, b.securityDomainId, isoMsg, nowTick);
    }
}

void SecurityManager::removeVmBoundary(Id vmId) {
    boundaries_.erase(
        std::remove_if(boundaries_.begin(), boundaries_.end(),
                       [vmId](const IsolationBoundary& b) { return b.vmId == vmId; }),
        boundaries_.end());
    metrics_.activeBoundaries = static_cast<std::uint32_t>(boundaries_.size());
}

IsolationBoundary SecurityManager::configureBoundary(Id vmId, std::uint32_t securityDomainId,
                                                   std::uint64_t hpaStartFrame, std::uint64_t hpaEndFrame,
                                                   bool isolated, Tick nowTick, SimTimeUs nowUs) {
    if (securityDomainId == 0)
        throw SimError(ErrorCode::InvalidArgument, "securityDomainId must be >= 1");
    if (hpaStartFrame >= hpaEndFrame)
        throw SimError(ErrorCode::InvalidArgument, "hpaStartFrame must be strictly less than hpaEndFrame");
    auto it = std::find_if(boundaries_.begin(), boundaries_.end(),
                           [vmId](const IsolationBoundary& b) { return b.vmId == vmId; });
    if (it == boundaries_.end())
        throw SimError(ErrorCode::NotFound, "security boundary for vm " + std::to_string(vmId) + " not found");

    it->securityDomainId = securityDomainId;
    it->hpaStartFrame = hpaStartFrame;
    it->hpaEndFrame = hpaEndFrame;
    it->isolated = isolated;
    ++metrics_.policyUpdates;

    const std::string detail = "Configured VM '" + it->vmName + "' boundary: Domain #" +
                               std::to_string(securityDomainId) + ", HPA [" + toHexFrame(hpaStartFrame) + ".." +
                               toHexFrame(hpaEndFrame) + "], isolated=" + (isolated ? "ON" : "OFF");
    appendAudit(SecurityEventType::PolicyUpdated, isolated ? SecuritySeverity::Info : SecuritySeverity::Warning,
                vmId, std::nullopt, "BOUNDARY", "CONFIGURE_ISOLATION_BOUNDARY", true, detail, nowTick, nowUs);
    emit(EventType::IsolationBoundaryCreated, vmId, securityDomainId, detail, nowTick);
    return *it;
}

void SecurityManager::updateVmWorkloadCount(Id vmId, std::uint32_t activeWorkloads) {
    for (IsolationBoundary& b : boundaries_) {
        if (b.vmId == vmId) {
            b.activeWorkloads = activeWorkloads;
            return;
        }
    }
}

void SecurityManager::recordQuotaDenial(std::optional<Id> vmId, const std::string& resourceType,
                                        const std::string& action, const std::string& reason,
                                        Tick nowTick, SimTimeUs nowUs) {
    ++metrics_.totalChecks;
    ++metrics_.deniedCount;
    ++metrics_.quotaViolationsBlocked;
    appendAudit(SecurityEventType::QuotaExceeded, SecuritySeverity::Warning, vmId, std::nullopt,
                resourceType, action, false, reason, nowTick, nowUs);
    emit(EventType::QuotaExceeded, vmId, std::nullopt, reason, nowTick);
}

SecurityAccessResult SecurityManager::evaluateAccess(const SecurityAccessRequest& req, Tick nowTick, SimTimeUs nowUs) {
    if (req.sourceVmId == 0)
        throw SimError(ErrorCode::InvalidArgument, "sourceVmId must be >= 1");

    ++metrics_.totalChecks;
    const ResourceQuota quota = quotaForVm(req.sourceVmId);

    // Find source VM boundary (or create default one if missing)
    auto srcIt = std::find_if(boundaries_.begin(), boundaries_.end(),
                              [&](const IsolationBoundary& b) { return b.vmId == req.sourceVmId; });
    if (srcIt == boundaries_.end()) {
        registerVmBoundary(req.sourceVmId, "vm-" + std::to_string(req.sourceVmId), 1, 2, 1024, nowTick, nowUs);
        srcIt = std::find_if(boundaries_.begin(), boundaries_.end(),
                             [&](const IsolationBoundary& b) { return b.vmId == req.sourceVmId; });
    }
    const IsolationBoundary& srcBoundary = *srcIt;

    SecurityAccessResult res;

    if (req.resourceType == "MEMORY") {
        const bool isCrossVm = req.targetVmId.has_value() && *req.targetVmId != req.sourceVmId;
        const bool outOfBoundsFrame =
            req.requestedValue != 0 &&
            (req.requestedValue < srcBoundary.hpaStartFrame || req.requestedValue > srcBoundary.hpaEndFrame);

        if (isCrossVm || outOfBoundsFrame) {
            if (policy_.enforceMemoryIsolation) {
                res.allowed = false;
                res.eventType = isCrossVm ? SecurityEventType::SecurityViolation : SecurityEventType::InvalidMemoryAccess;
                res.severity = SecuritySeverity::Critical;
                res.reason = isCrossVm
                                 ? ("Cross-VM memory access DENIED: VM " + std::to_string(req.sourceVmId) +
                                    " attempted " + req.operation + " on VM " + std::to_string(*req.targetVmId) +
                                    " HPA frame " + toHexFrame(req.requestedValue) +
                                    " (blocked by EPT/SLAT domain #" + std::to_string(srcBoundary.securityDomainId) + ")")
                                 : ("Out-of-bounds physical memory access DENIED: VM " +
                                    std::to_string(req.sourceVmId) + " requested HPA frame " +
                                    toHexFrame(req.requestedValue) + " outside assigned range [" +
                                    toHexFrame(srcBoundary.hpaStartFrame) + ".." +
                                    toHexFrame(srcBoundary.hpaEndFrame) + "]");
                ++metrics_.deniedCount;
                ++metrics_.isolationViolationsBlocked;
                res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, req.targetVmId,
                                              "MEMORY", req.operation, false, res.reason, nowTick, nowUs);
                emit(isCrossVm ? EventType::SecurityViolation : EventType::InvalidMemoryAccess,
                     req.sourceVmId, req.requestedValue, res.reason, nowTick);
                emit(EventType::ResourceAccessDenied, req.sourceVmId, req.requestedValue, res.reason, nowTick);
                return res;
            }
        }

        // Allowed memory access within VM's own domain (or when isolation is disabled)
        res.allowed = true;
        res.eventType = SecurityEventType::ResourceAccessGranted;
        res.severity = isCrossVm ? SecuritySeverity::Warning : SecuritySeverity::Info;
        const std::uint64_t frame = req.requestedValue == 0 ? srcBoundary.hpaStartFrame : req.requestedValue;
        res.reason = "Permitted " + req.operation + " by VM " + std::to_string(req.sourceVmId) +
                     " on HPA frame " + toHexFrame(frame) + " within isolation domain #" +
                     std::to_string(srcBoundary.securityDomainId);
        ++metrics_.grantedCount;
        res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId,
                                      req.targetVmId.value_or(req.sourceVmId),
                                      "MEMORY", req.operation, true, res.reason, nowTick, nowUs);
        emit(EventType::ResourceAccessGranted, req.sourceVmId, frame, res.reason, nowTick);
        return res;
    }

    if (req.resourceType == "CPU_QUOTA") {
        const double requestedPct = static_cast<double>(req.requestedValue);
        if (policy_.enforceCpuQuotas && requestedPct > quota.maxCpuSharePct) {
            res.allowed = false;
            res.eventType = SecurityEventType::QuotaExceeded;
            res.severity = SecuritySeverity::Warning;
            res.reason = "CPU quota EXCEEDED for VM " + std::to_string(req.sourceVmId) + ": requested " +
                         std::to_string(req.requestedValue) + "% CPU share exceeds quota limit of " +
                         std::to_string(static_cast<int>(quota.maxCpuSharePct)) + "%";
            ++metrics_.deniedCount;
            ++metrics_.quotaViolationsBlocked;
            res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                          "CPU_QUOTA", req.operation, false, res.reason, nowTick, nowUs);
            emit(EventType::QuotaExceeded, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            emit(EventType::ResourceAccessDenied, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            return res;
        }
        res.allowed = true;
        res.eventType = SecurityEventType::ResourceAccessGranted;
        res.severity = SecuritySeverity::Info;
        res.reason = "CPU share allocation of " + std::to_string(req.requestedValue) + "% GRANTED for VM " +
                     std::to_string(req.sourceVmId) + " (limit " +
                     std::to_string(static_cast<int>(quota.maxCpuSharePct)) + "%)";
        ++metrics_.grantedCount;
        res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                      "CPU_QUOTA", req.operation, true, res.reason, nowTick, nowUs);
        emit(EventType::ResourceAccessGranted, req.sourceVmId, req.requestedValue, res.reason, nowTick);
        return res;
    }

    if (req.resourceType == "RAM_QUOTA") {
        if (policy_.enforceMemoryQuotas && req.requestedValue > quota.maxRamMiB) {
            res.allowed = false;
            res.eventType = SecurityEventType::QuotaExceeded;
            res.severity = SecuritySeverity::Warning;
            res.reason = "Memory quota EXCEEDED for VM " + std::to_string(req.sourceVmId) + ": requested " +
                         std::to_string(req.requestedValue) + " MiB exceeds quota limit of " +
                         std::to_string(quota.maxRamMiB) + " MiB";
            ++metrics_.deniedCount;
            ++metrics_.quotaViolationsBlocked;
            res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                          "RAM_QUOTA", req.operation, false, res.reason, nowTick, nowUs);
            emit(EventType::QuotaExceeded, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            emit(EventType::ResourceAccessDenied, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            return res;
        }
        res.allowed = true;
        res.eventType = SecurityEventType::ResourceAccessGranted;
        res.severity = SecuritySeverity::Info;
        res.reason = "Memory allocation of " + std::to_string(req.requestedValue) + " MiB GRANTED for VM " +
                     std::to_string(req.sourceVmId) + " (limit " + std::to_string(quota.maxRamMiB) + " MiB)";
        ++metrics_.grantedCount;
        res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                      "RAM_QUOTA", req.operation, true, res.reason, nowTick, nowUs);
        emit(EventType::ResourceAccessGranted, req.sourceVmId, req.requestedValue, res.reason, nowTick);
        return res;
    }

    if (req.resourceType == "VCPU_QUOTA") {
        if ((policy_.enforceVcpuQuotas && req.requestedValue > quota.maxVcpus) || req.requestedValue == 0) {
            res.allowed = false;
            res.eventType = (req.requestedValue == 0) ? SecurityEventType::ResourceAccessDenied
                                                      : SecurityEventType::QuotaExceeded;
            res.severity = SecuritySeverity::Warning;
            res.reason = (req.requestedValue == 0)
                             ? ("Invalid vCPU allocation DENIED for VM " + std::to_string(req.sourceVmId) +
                                ": requested 0 vCPUs (minimum 1 required)")
                             : ("vCPU quota EXCEEDED for VM " + std::to_string(req.sourceVmId) + ": requested " +
                                std::to_string(req.requestedValue) + " vCPUs exceeds quota limit of " +
                                std::to_string(quota.maxVcpus) + " vCPUs");
            ++metrics_.deniedCount;
            ++metrics_.quotaViolationsBlocked;
            res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                          "VCPU_QUOTA", req.operation, false, res.reason, nowTick, nowUs);
            emit(EventType::QuotaExceeded, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            emit(EventType::ResourceAccessDenied, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            return res;
        }
        res.allowed = true;
        res.eventType = SecurityEventType::ResourceAccessGranted;
        res.severity = SecuritySeverity::Info;
        res.reason = "vCPU allocation of " + std::to_string(req.requestedValue) + " vCPUs GRANTED for VM " +
                     std::to_string(req.sourceVmId) + " (limit " + std::to_string(quota.maxVcpus) + ")";
        ++metrics_.grantedCount;
        res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                      "VCPU_QUOTA", req.operation, true, res.reason, nowTick, nowUs);
        emit(EventType::ResourceAccessGranted, req.sourceVmId, req.requestedValue, res.reason, nowTick);
        return res;
    }

    if (req.resourceType == "WORKLOAD_QUOTA") {
        if (policy_.enforceWorkloadQuotas && req.requestedValue > quota.maxActiveWorkloads) {
            res.allowed = false;
            res.eventType = SecurityEventType::QuotaExceeded;
            res.severity = SecuritySeverity::Warning;
            res.reason = "Workload concurrency quota EXCEEDED for VM " + std::to_string(req.sourceVmId) +
                         ": requested " + std::to_string(req.requestedValue) + " concurrent workloads exceeds limit " +
                         std::to_string(quota.maxActiveWorkloads);
            ++metrics_.deniedCount;
            ++metrics_.quotaViolationsBlocked;
            res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                          "WORKLOAD_QUOTA", req.operation, false, res.reason, nowTick, nowUs);
            emit(EventType::QuotaExceeded, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            return res;
        }
        res.allowed = true;
        res.eventType = SecurityEventType::ResourceAccessGranted;
        res.severity = SecuritySeverity::Info;
        res.reason = "Workload admission (" + std::to_string(req.requestedValue) + " active) GRANTED for VM " +
                     std::to_string(req.sourceVmId);
        ++metrics_.grantedCount;
        res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                      "WORKLOAD_QUOTA", req.operation, true, res.reason, nowTick, nowUs);
        emit(EventType::ResourceAccessGranted, req.sourceVmId, req.requestedValue, res.reason, nowTick);
        return res;
    }

    if (req.resourceType == "HYPERCALL") {
        if (policy_.strictZeroTrustHypercalls && req.operation == "PRIVILEGED_HOST_MSR_WRITE") {
            res.allowed = false;
            res.eventType = SecurityEventType::SecurityViolation;
            res.severity = SecuritySeverity::Critical;
            res.reason = "Unprivileged hypercall DENIED: VM " + std::to_string(req.sourceVmId) +
                         " attempted PRIVILEGED_HOST_MSR_WRITE (trapped by hypervisor Ring-0 monitor)";
            ++metrics_.deniedCount;
            ++metrics_.isolationViolationsBlocked;
            res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                          "HYPERCALL", req.operation, false, res.reason, nowTick, nowUs);
            emit(EventType::SecurityViolation, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            return res;
        }
        res.allowed = true;
        res.eventType = SecurityEventType::ResourceAccessGranted;
        res.severity = SecuritySeverity::Info;
        res.reason = "Permitted hypercall " + req.operation + " from VM " + std::to_string(req.sourceVmId);
        ++metrics_.grantedCount;
        res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, std::nullopt,
                                      "HYPERCALL", req.operation, true, res.reason, nowTick, nowUs);
        return res;
    }

    if (req.resourceType == "STORAGE_ACCESS" || req.resourceType == "NETWORK_ACCESS") {
        const bool isCrossVm = req.targetVmId.has_value() && *req.targetVmId != req.sourceVmId;
        if (isCrossVm && (policy_.enforceMemoryIsolation || policy_.enforceCrossVmTransferBlock)) {
            res.allowed = false;
            res.eventType = SecurityEventType::SecurityViolation;
            res.severity = SecuritySeverity::Critical;
            res.reason = req.resourceType + " cross-VM access DENIED: VM " + std::to_string(req.sourceVmId) +
                         " attempted " + req.operation + " targeting VM " + std::to_string(*req.targetVmId) +
                         " isolated device/vNIC";
            ++metrics_.deniedCount;
            ++metrics_.isolationViolationsBlocked;
            res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId, req.targetVmId,
                                          req.resourceType, req.operation, false, res.reason, nowTick, nowUs);
            emit(EventType::SecurityViolation, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            emit(EventType::ResourceAccessDenied, req.sourceVmId, req.requestedValue, res.reason, nowTick);
            return res;
        }
        res.allowed = true;
        res.eventType = SecurityEventType::ResourceAccessGranted;
        res.severity = SecuritySeverity::Info;
        res.reason = "Permitted " + req.resourceType + " (" + req.operation + ") for VM " +
                     std::to_string(req.sourceVmId);
        ++metrics_.grantedCount;
        res.auditRecord = appendAudit(res.eventType, res.severity, req.sourceVmId,
                                      req.targetVmId.value_or(req.sourceVmId), req.resourceType, req.operation, true,
                                      res.reason, nowTick, nowUs);
        emit(EventType::ResourceAccessGranted, req.sourceVmId, req.requestedValue, res.reason, nowTick);
        return res;
    }

    throw SimError(ErrorCode::InvalidArgument,
                   "unknown security resourceType '" + req.resourceType +
                       "'; expected MEMORY, CPU_QUOTA, RAM_QUOTA, VCPU_QUOTA, WORKLOAD_QUOTA, HYPERCALL, STORAGE_ACCESS, or NETWORK_ACCESS");
}

SecurityExperimentReport SecurityManager::runExperiment(const std::string& experimentId, Tick nowTick, SimTimeUs nowUs) {
    SecurityExperimentReport rep;
    rep.experimentId = experimentId;
    const std::size_t logStartIdx = auditLog_.size();

    if (experimentId == "normal_isolated") {
        rep.title = "Experiment 1: Normal Isolated Multi-VM Operation";
        evaluateAccess({1, 1, "MEMORY", 0x104, "READ"}, nowTick, nowUs);
        evaluateAccess({1, 1, "MEMORY", 0x118, "WRITE"}, nowTick, nowUs);
        evaluateAccess({2, 2, "MEMORY", 0x208, "READ"}, nowTick, nowUs);
        evaluateAccess({1, std::nullopt, "CPU_QUOTA", 50, "SCHEDULE_SLICE"}, nowTick, nowUs);
        evaluateAccess({2, std::nullopt, "RAM_QUOTA", 2048, "ALLOCATE_RAM"}, nowTick, nowUs);
        rep.summary = "Verified that intra-domain memory accesses (VM 1 in [0x0100..0x01FF], VM 2 in [0x0200..0x02FF]) and compliant CPU/RAM requests pass hardware-assisted EPT/SLAT and quota checks with zero violations.";
    } else if (experimentId == "cross_vm_memory_attempt") {
        rep.title = "Experiment 2: Cross-VM Memory Access & EPT Boundary Violation";
        // VM 1 attempts to read and write VM 2's host physical frames (0x0204, 0x0220)
        evaluateAccess({1, 1, "MEMORY", 0x102, "READ"}, nowTick, nowUs);
        evaluateAccess({1, 2, "MEMORY", 0x204, "READ_CROSS_VM"}, nowTick, nowUs);
        evaluateAccess({1, 2, "MEMORY", 0x220, "WRITE_CROSS_VM"}, nowTick, nowUs);
        evaluateAccess({2, 1, "MEMORY", 0x140, "DMA_PROBE"}, nowTick, nowUs);
        rep.summary = "Simulated lateral memory probing between VM 1 (Domain #101) and VM 2 (Domain #102). All 3 cross-VM HPA accesses were immediately trapped by the hypervisor SLAT/EPT boundary and logged as CRITICAL SECURITY_VIOLATION events.";
    } else if (experimentId == "cpu_quota_exceeded") {
        rep.title = "Experiment 3: CPU Share Quota Enforcement";
        ResourceQuota q = quotaForVm(1);
        q.vmId = 1;
        q.maxCpuSharePct = 65.0;
        setQuota(q, nowTick, nowUs);
        evaluateAccess({1, std::nullopt, "CPU_QUOTA", 50, "REQUEST_CPU_SHARE"}, nowTick, nowUs);
        evaluateAccess({1, std::nullopt, "CPU_QUOTA", 85, "BURST_CPU_SHARE"}, nowTick, nowUs);
        evaluateAccess({1, std::nullopt, "CPU_QUOTA", 95, "OVERCOMMIT_CPU"}, nowTick, nowUs);
        rep.summary = "Configured VM 1 with a 65% CPU utilization cap. A 50% request was granted, while 85% and 95% burst requests were throttled and logged as QUOTA_EXCEEDED.";
    } else if (experimentId == "memory_quota_exceeded") {
        rep.title = "Experiment 4: Guest RAM Quota Enforcement";
        ResourceQuota q = quotaForVm(2);
        q.vmId = 2;
        q.maxRamMiB = 4096;
        setQuota(q, nowTick, nowUs);
        evaluateAccess({2, std::nullopt, "RAM_QUOTA", 2048, "BALLOON_EXPAND"}, nowTick, nowUs);
        evaluateAccess({2, std::nullopt, "RAM_QUOTA", 6144, "BALLOON_EXPAND"}, nowTick, nowUs);
        evaluateAccess({2, std::nullopt, "RAM_QUOTA", 16384, "HOTPLUG_DIMM"}, nowTick, nowUs);
        rep.summary = "Enforced a 4096 MiB RAM ceiling on VM 2. A 2048 MiB expansion succeeded, whereas 6144 MiB and 16384 MiB allocations were blocked by ResourceQuotaManager.";
    } else if (experimentId == "invalid_resource_allocation") {
        rep.title = "Experiment 5: Invalid Resource Allocation & Out-of-Bounds HPA";
        evaluateAccess({1, std::nullopt, "VCPU_QUOTA", 0, "ALLOCATE_ZERO_VCPUS"}, nowTick, nowUs);
        evaluateAccess({1, std::nullopt, "VCPU_QUOTA", 32, "HOTPLUG_32_VCPUS"}, nowTick, nowUs);
        evaluateAccess({1, std::nullopt, "MEMORY", 0x9FF, "UNMAPPED_HOST_FRAME"}, nowTick, nowUs);
        evaluateAccess({1, std::nullopt, "HYPERCALL", 0xC0000080ULL, "PRIVILEGED_HOST_MSR_WRITE"}, nowTick, nowUs);
        rep.summary = "Tested malformed and privileged resource requests: 0-vCPU allocation, 32-vCPU over-allocation, unmapped host physical frame 0x09FF, and privileged host MSR write hypercall — all deterministically denied.";
    } else if (experimentId == "policy_modification") {
        rep.title = "Experiment 6: Dynamic Security Policy Modification & Re-Lock";
        // Relax memory isolation temporarily, observe audit warning, then re-enable strict policy
        SecurityPolicy relaxed = policy_;
        relaxed.enforceMemoryIsolation = false;
        updatePolicy(relaxed, nowTick, nowUs);
        evaluateAccess({1, 2, "MEMORY", 0x210, "SHARED_MEM_WINDOW"}, nowTick, nowUs);

        SecurityPolicy strict = policy_;
        strict.enforceMemoryIsolation = true;
        updatePolicy(strict, nowTick, nowUs);
        evaluateAccess({1, 2, "MEMORY", 0x210, "SHARED_MEM_WINDOW"}, nowTick, nowUs);
        rep.summary = "Demonstrated live policy reconfiguration: temporarily disabling enforceMemoryIsolation permitted a shared-memory window between VM 1 and VM 2 (logged with WARN severity), and re-enabling strict isolation immediately blocked subsequent cross-VM access.";
    } else if (experimentId == "security_audit_review") {
        rep.title = "Experiment 7: Comprehensive Multi-Vector Security Audit Review";
        evaluateAccess({1, 1, "MEMORY", 0x110, "READ"}, nowTick, nowUs);
        evaluateAccess({2, 1, "MEMORY", 0x110, "SNOOP_CACHE_PAGE"}, nowTick, nowUs);
        evaluateAccess({1, std::nullopt, "WORKLOAD_QUOTA", 32, "SPAWN_WORKLOAD_STORM"}, nowTick, nowUs);
        evaluateAccess({2, std::nullopt, "HYPERCALL", 1, "PRIVILEGED_HOST_MSR_WRITE"}, nowTick, nowUs);
        evaluateAccess({2, 2, "MEMORY", 0x240, "WRITE"}, nowTick, nowUs);
        rep.summary = "Executed a 5-step security compliance audit across VM 1 and VM 2 covering legitimate I/O, cross-VM cache-page snooping, workload storm throttling, and Ring-0 hypercall trapping.";
    } else {
        throw SimError(ErrorCode::InvalidArgument,
                       "unknown security experiment '" + experimentId +
                           "'; expected normal_isolated, cross_vm_memory_attempt, cpu_quota_exceeded, memory_quota_exceeded, invalid_resource_allocation, policy_modification, or security_audit_review");
    }

    rep.policyUsed = policy_;
    rep.metrics = metrics_;
    for (std::size_t i = logStartIdx; i < auditLog_.size(); ++i) {
        rep.eventsGenerated.push_back(auditLog_[i]);
    }
    lastExperiment_ = rep;
    return rep;
}

SecurityEvent SecurityManager::appendAudit(SecurityEventType type, SecuritySeverity severity,
                                           std::optional<Id> sourceVmId, std::optional<Id> targetVmId,
                                           const std::string& resourceType, const std::string& action,
                                           bool allowed, const std::string& reason,
                                           Tick nowTick, SimTimeUs nowUs) {
    SecurityEvent ev;
    ev.id = nextEventId_++;
    ev.tick = nowTick;
    ev.timeUs = nowUs;
    ev.type = type;
    ev.severity = severity;
    ev.sourceVmId = sourceVmId;
    ev.targetVmId = targetVmId;
    ev.resourceType = resourceType;
    ev.action = action;
    ev.allowed = allowed;
    ev.reason = reason;
    auditLog_.push_back(ev);
    if (auditLog_.size() > 512) auditLog_.erase(auditLog_.begin());
    return ev;
}

void SecurityManager::emit(EventType type, std::optional<Id> vmId, std::optional<std::uint64_t> value,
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
