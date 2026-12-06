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

enum class SecurityEventType {
    VmCreated,
    IsolationBoundaryCreated,
    ResourceAccessGranted,
    ResourceAccessDenied,
    QuotaExceeded,
    InvalidMemoryAccess,
    PolicyUpdated,
    SecurityViolation
};

const char* toString(SecurityEventType t) noexcept;

enum class SecuritySeverity { Info, Warning, Critical };
const char* toString(SecuritySeverity s) noexcept;

struct SecurityPolicy {
    bool enforceMemoryIsolation = true;
    bool enforceCrossVmTransferBlock = true;
    bool enforceCpuQuotas = true;
    bool enforceMemoryQuotas = true;
    bool enforceVcpuQuotas = true;
    bool enforceWorkloadQuotas = true;
    bool strictZeroTrustHypercalls = true;
    bool auditPermittedAccesses = true;
};

struct ResourceQuota {
    Id vmId = 0;                                // 0 = global default quota template
    std::uint32_t maxVcpus = 8;
    std::uint64_t maxRamMiB = 8192;
    double maxCpuSharePct = 80.0;
    std::uint32_t maxActiveWorkloads = 16;
};

struct IsolationBoundary {
    Id vmId = 1;
    std::string vmName;
    Id hostId = 1;
    std::uint32_t securityDomainId = 100;
    std::uint64_t hpaStartFrame = 0x100;
    std::uint64_t hpaEndFrame = 0x1FF;
    std::uint32_t allocatedVcpus = 2;
    std::uint64_t allocatedRamMiB = 1024;
    std::uint32_t activeWorkloads = 0;
    bool isolated = true;
};

struct SecurityEvent {
    std::uint64_t id = 0;
    Tick tick = 0;
    SimTimeUs timeUs = 0;
    SecurityEventType type = SecurityEventType::ResourceAccessGranted;
    SecuritySeverity severity = SecuritySeverity::Info;
    std::optional<Id> sourceVmId;
    std::optional<Id> targetVmId;
    std::string resourceType;                   // "MEMORY", "CPU_QUOTA", "RAM_QUOTA", "VCPU_QUOTA", "WORKLOAD_QUOTA", "POLICY", "BOUNDARY"
    std::string action;
    bool allowed = true;
    std::string reason;
};

struct SecurityAccessRequest {
    Id sourceVmId = 1;
    std::optional<Id> targetVmId;
    std::string resourceType = "MEMORY";        // "MEMORY" | "CPU_QUOTA" | "RAM_QUOTA" | "VCPU_QUOTA" | "WORKLOAD_QUOTA" | "HYPERCALL"
    std::uint64_t requestedValue = 0;           // e.g. target HPA frame, requested RAM MiB, requested CPU %, etc.
    std::string operation = "READ";
};

struct SecurityAccessResult {
    bool allowed = true;
    SecurityEventType eventType = SecurityEventType::ResourceAccessGranted;
    SecuritySeverity severity = SecuritySeverity::Info;
    std::string reason;
    SecurityEvent auditRecord{};
};

struct SecurityMetrics {
    std::uint64_t totalChecks = 0;
    std::uint64_t grantedCount = 0;
    std::uint64_t deniedCount = 0;
    std::uint64_t isolationViolationsBlocked = 0;
    std::uint64_t quotaViolationsBlocked = 0;
    std::uint64_t policyUpdates = 0;
    std::uint32_t activeBoundaries = 0;
};

struct SecurityExperimentReport {
    std::string experimentId;
    std::string title;
    std::string summary;
    SecurityPolicy policyUsed{};
    SecurityMetrics metrics{};
    std::vector<SecurityEvent> eventsGenerated;
};

/// IsolationManager + ResourceQuotaManager + AuditLogger + SecurityManager (P8).
class SecurityManager {
public:
    using EventSink = std::function<void(SimEvent)>;

    SecurityManager();

    void setEventSink(EventSink sink) { eventSink_ = std::move(sink); }
    void reset(bool seedDefaults = true);

    const SecurityPolicy& policy() const noexcept { return policy_; }
    void updatePolicy(const SecurityPolicy& newPolicy, Tick nowTick, SimTimeUs nowUs);

    const ResourceQuota& defaultQuota() const noexcept { return defaultQuota_; }
    const std::vector<ResourceQuota>& vmQuotas() const noexcept { return vmQuotas_; }
    ResourceQuota quotaForVm(Id vmId) const noexcept;
    void setQuota(const ResourceQuota& quota, Tick nowTick, SimTimeUs nowUs);

    const std::vector<IsolationBoundary>& boundaries() const noexcept { return boundaries_; }
    const std::vector<SecurityEvent>& auditLog() const noexcept { return auditLog_; }
    const SecurityMetrics& metrics() const noexcept { return metrics_; }
    const std::optional<SecurityExperimentReport>& lastExperiment() const noexcept { return lastExperiment_; }

    /// Register or update a VM's isolation boundary when created or modified.
    void registerVmBoundary(Id vmId, const std::string& vmName, Id hostId,
                            std::uint32_t vcpus, std::uint64_t ramMiB,
                            Tick nowTick, SimTimeUs nowUs, bool publishBusEvent = false);

    /// Remove a VM's boundary upon deletion.
    void removeVmBoundary(Id vmId);

    /// Customize an existing VM's security domain, HPA range, or isolation flag.
    IsolationBoundary configureBoundary(Id vmId, std::uint32_t securityDomainId,
                                        std::uint64_t hpaStartFrame, std::uint64_t hpaEndFrame,
                                        bool isolated, Tick nowTick, SimTimeUs nowUs);

    /// Update active workload count on a VM boundary.
    void updateVmWorkloadCount(Id vmId, std::uint32_t activeWorkloads);

    /// Explicitly record a quota or isolation denial from another subsystem (e.g. VM provisioning).
    void recordQuotaDenial(std::optional<Id> vmId, const std::string& resourceType, const std::string& action,
                           const std::string& reason, Tick nowTick, SimTimeUs nowUs);

    /// Evaluate and audit a simulated resource/isolation access request.
    SecurityAccessResult evaluateAccess(const SecurityAccessRequest& req, Tick nowTick, SimTimeUs nowUs);

    /// Run one of the 7 deterministic P8 security experiments:
    /// 1. "normal_isolated"
    /// 2. "cross_vm_memory_attempt"
    /// 3. "cpu_quota_exceeded"
    /// 4. "memory_quota_exceeded"
    /// 5. "invalid_resource_allocation"
    /// 6. "policy_modification"
    /// 7. "security_audit_review"
    SecurityExperimentReport runExperiment(const std::string& experimentId, Tick nowTick, SimTimeUs nowUs);

private:
    SecurityEvent appendAudit(SecurityEventType type, SecuritySeverity severity,
                              std::optional<Id> sourceVmId, std::optional<Id> targetVmId,
                              const std::string& resourceType, const std::string& action,
                              bool allowed, const std::string& reason,
                              Tick nowTick, SimTimeUs nowUs);
    void emit(EventType type, std::optional<Id> vmId, std::optional<std::uint64_t> value,
              const std::string& detail, Tick nowTick);

    SecurityPolicy policy_{};
    ResourceQuota defaultQuota_{};
    std::vector<ResourceQuota> vmQuotas_;
    std::vector<IsolationBoundary> boundaries_;
    std::vector<SecurityEvent> auditLog_;
    SecurityMetrics metrics_{};
    std::uint64_t nextEventId_ = 1;
    std::optional<SecurityExperimentReport> lastExperiment_;
    EventSink eventSink_;
};

}  // namespace virtusim
