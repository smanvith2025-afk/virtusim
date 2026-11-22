#include <gtest/gtest.h>

#include "simulation/SecurityManager.hpp"

using namespace virtusim;

TEST(SecurityCenter, EnforcesCrossVmMemoryIsolationAndQuotas) {
    SecurityManager sec;

    // Intra-VM memory access within VM 1's domain [0x0100..0x01FF] is GRANTED
    const auto okMem = sec.evaluateAccess({1, 1, "MEMORY", 0x120, "READ"}, 5, 5000);
    EXPECT_TRUE(okMem.allowed);
    EXPECT_EQ(okMem.eventType, SecurityEventType::ResourceAccessGranted);

    // Cross-VM memory access (VM 1 -> VM 2 frame 0x220) is DENIED
    const auto crossMem = sec.evaluateAccess({1, 2, "MEMORY", 0x220, "WRITE"}, 6, 6000);
    EXPECT_FALSE(crossMem.allowed);
    EXPECT_EQ(crossMem.eventType, SecurityEventType::SecurityViolation);
    EXPECT_EQ(crossMem.severity, SecuritySeverity::Critical);
    EXPECT_EQ(sec.metrics().isolationViolationsBlocked, 1u);

    // Quota check: CPU share > 80% default limit is DENIED
    const auto cpuDenied = sec.evaluateAccess({1, std::nullopt, "CPU_QUOTA", 95, "BURST"}, 7, 7000);
    EXPECT_FALSE(cpuDenied.allowed);
    EXPECT_EQ(cpuDenied.eventType, SecurityEventType::QuotaExceeded);
    EXPECT_EQ(sec.metrics().quotaViolationsBlocked, 1u);
}

TEST(SecurityCenter, AllSevenSecurityExperimentsExecuteDeterministically) {
    SecurityManager sec;
    const std::vector<std::string> ids = {
        "normal_isolated",
        "cross_vm_memory_attempt",
        "cpu_quota_exceeded",
        "memory_quota_exceeded",
        "invalid_resource_allocation",
        "policy_modification",
        "security_audit_review",
    };
    for (const auto& id : ids) {
        const auto rep = sec.runExperiment(id, 10, 10000);
        EXPECT_EQ(rep.experimentId, id);
        EXPECT_FALSE(rep.title.empty());
        EXPECT_FALSE(rep.summary.empty());
        EXPECT_FALSE(rep.eventsGenerated.empty()) << id;
    }
    EXPECT_GT(sec.auditLog().size(), 15u);
}
