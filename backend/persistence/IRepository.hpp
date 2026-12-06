#pragma once
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace virtusim::persistence {

struct ExperimentRecord {
    std::int64_t id = 0;
    std::optional<std::int64_t> ownerUserId;
    std::string ownerEmail;
    std::string ownerName;
    std::string name;
    std::string description;
    std::string domain = "scheduler";
    std::string engineVersion = "0.3.0-multiuser";
    int versionNumber = 1;
    std::uint64_t seed = 42;
    std::string scheduler = "FCFS";
    std::uint64_t timestepUs = 1000;
    std::string status = "completed";
    std::string digest;
    std::string configJson = "{}";
    std::string workloadsJson = "[]";
    std::string resultsJson = "{}";
    std::string metricsJson = "{}";
    std::string stateJson = "{}";
    std::string createdAt;
    std::string executedAt;
    std::string updatedAt;
};

struct ExperimentRunRecord {
    std::int64_t id = 0;
    std::int64_t experimentId = 0;
    std::optional<std::int64_t> ownerUserId;
    int runNumber = 1;
    std::string engineVersion = "0.3.0-multiuser";
    std::uint64_t seed = 42;
    std::string algorithm = "FCFS";
    std::string configJson = "{}";
    std::string workloadsJson = "[]";
    std::string metricsJson = "{}";
    std::string resultsJson = "{}";
    std::string status = "completed";
    std::string digest;
    std::string startedAt;
    std::string completedAt;
};

struct ExperimentVersionRecord {
    std::int64_t id = 0;
    std::int64_t experimentId = 0;
    std::optional<std::int64_t> ownerUserId;
    int versionNumber = 1;
    std::string configJson = "{}";
    std::string workloadsJson = "[]";
    std::string notes;
    std::string createdAt;
};

struct RunEventRecord {
    std::uint64_t seq = 0;
    std::uint64_t tick = 0;
    std::uint64_t timeUs = 0;
    std::string type;
    std::string payloadJson = "{}";
};

struct UserRecord {
    std::int64_t id = 0;
    std::string fullName;
    std::string email;
    std::string passwordHash;
    std::string role = "USER";      // "USER" | "SUPER_ADMIN"
    std::string status = "ACTIVE";  // "ACTIVE" | "SUSPENDED"
    bool emailVerified = false;
    std::string createdAt;
    std::string updatedAt;
    std::string lastLoginAt;
    std::int64_t experimentCount = 0;
};

struct SessionRecord {
    std::int64_t id = 0;
    std::int64_t userId = 0;
    std::string tokenHash;
    std::string csrfToken;
    std::string ipAddress;
    std::string userAgent;
    std::string expiresAt;
    std::string revokedAt;
    std::string createdAt;
};

struct PasswordResetRecord {
    std::int64_t id = 0;
    std::int64_t userId = 0;
    std::string tokenHash;
    std::string expiresAt;
    std::string usedAt;
    std::string createdAt;
};

struct UserPreferencesRecord {
    std::int64_t userId = 0;
    std::string favouriteLabsJson = "[]";
    std::string recentExperimentsJson = "[]";
    std::string updatedAt;
};

struct PlatformAuditRecord {
    std::int64_t id = 0;
    std::optional<std::int64_t> actorUserId;
    std::optional<std::int64_t> targetUserId;
    std::string actorEmail;
    std::string targetEmail;
    std::string action;
    std::string resourceType;
    std::string resourceId;
    std::string ipAddress;
    std::string detailsJson = "{}";
    std::string createdAt;
};

struct FeedbackRecord {
    std::int64_t id = 0;
    std::int64_t userId = 0;
    std::string category = "bug";
    std::string domain = "general";
    std::string title;
    std::string description;
    std::string reproJson = "{}";
    std::string createdAt;
};

struct DomainCount {
    std::string domain;
    std::int64_t count = 0;
};

struct PlatformAnalyticsSummary {
    std::int64_t totalUsers = 0;
    std::int64_t activeUsers = 0;
    std::int64_t suspendedUsers = 0;
    std::int64_t totalExperiments = 0;
    std::int64_t totalRuns = 0;
    std::int64_t completedExperiments = 0;
    std::int64_t failedExperiments = 0;
    std::int64_t auditEventCount = 0;
    std::int64_t securityDeniedCount = 0;
    std::int64_t databaseSizeBytes = 0;
    std::vector<DomainCount> domainUsage;
};

struct MemoryExperimentRow {
    std::int64_t id = 0;
    std::string experimentKey;
    std::string title;
    std::string configJson = "{}";
    std::string metricsJson = "{}";
    std::string traceJson = "[]";
    std::string createdAt;
};

struct MigrationSessionRow {
    std::int64_t id = 0;
    std::uint64_t vmId = 1;
    std::uint64_t sourceHostId = 1;
    std::uint64_t destHostId = 2;
    std::string state = "COMPLETED";
    std::string configJson = "{}";
    std::string metricsJson = "{}";
    std::string iterationsJson = "[]";
    std::string timelineJson = "[]";
    std::string createdAt;
};

struct SecurityAuditRow {
    std::int64_t id = 0;
    std::uint64_t tick = 0;
    std::uint64_t timeUs = 0;
    std::string eventType;
    std::string severity = "INFO";
    std::optional<std::uint64_t> sourceVmId;
    std::optional<std::uint64_t> targetVmId;
    std::string resourceType;
    std::string action;
    bool allowed = true;
    std::string reason;
    std::string createdAt;
};

/// Abstract persistence boundary decoupling domain/API/auth services from SQLite
/// so a future PostgreSQL repository backend can be swapped in without rewriting business logic.
class IRepository {
public:
    virtual ~IRepository() = default;

    // Experiments & Versioning
    virtual std::int64_t saveExperiment(const ExperimentRecord& exp, std::uint64_t tick = 0) = 0;
    virtual std::vector<ExperimentRecord> listExperiments() const = 0;
    virtual std::vector<ExperimentRecord> listExperimentsForUser(std::int64_t ownerUserId) const = 0;
    virtual std::vector<ExperimentRecord> listAllExperimentsFiltered(std::optional<std::int64_t> ownerUserId,
                                                                     const std::string& domain,
                                                                     const std::string& status,
                                                                     const std::string& datePrefix) const = 0;
    virtual std::optional<ExperimentRecord> loadExperiment(std::int64_t id) const = 0;
    virtual bool updateExperimentMetadata(std::int64_t id,
                                          std::optional<std::int64_t> expectedOwnerId,
                                          const std::string& name,
                                          const std::string& description,
                                          const std::string& domain) = 0;
    virtual bool deleteExperiment(std::int64_t id) = 0;

    virtual std::int64_t saveExperimentRun(const ExperimentRunRecord& run) = 0;
    virtual std::vector<ExperimentRunRecord> listExperimentRuns(std::int64_t experimentId) const = 0;
    virtual std::int64_t saveExperimentVersion(const ExperimentVersionRecord& ver) = 0;
    virtual std::vector<ExperimentVersionRecord> listExperimentVersions(std::int64_t experimentId) const = 0;
    virtual void saveExperimentRunEvents(std::int64_t runId, const std::vector<RunEventRecord>& events) = 0;
    virtual std::vector<RunEventRecord> listExperimentRunEvents(std::int64_t runId, std::size_t limit = 500) const = 0;

    // Users, Sessions, Password Resets, Preferences
    virtual std::int64_t createUser(const UserRecord& user) = 0;
    virtual std::optional<UserRecord> findUserByEmail(const std::string& normalizedEmail) const = 0;
    virtual std::optional<UserRecord> findUserById(std::int64_t id) const = 0;
    virtual std::vector<UserRecord> listUsers(const std::string& query = "") const = 0;
    virtual std::int64_t countUsersByRole(const std::string& role) const = 0;
    virtual bool updateUserProfile(std::int64_t userId, const std::string& fullName) = 0;
    virtual bool updateUserPasswordHash(std::int64_t userId, const std::string& newHash) = 0;
    virtual bool updateUserStatus(std::int64_t userId, const std::string& status) = 0;
    virtual void touchUserLogin(std::int64_t userId) = 0;

    virtual std::int64_t createSession(const SessionRecord& session) = 0;
    virtual std::optional<SessionRecord> findActiveSessionByTokenHash(const std::string& tokenHash) const = 0;
    virtual void revokeSessionByTokenHash(const std::string& tokenHash) = 0;
    virtual void revokeAllSessionsForUser(std::int64_t userId, const std::string& exceptTokenHash = "") = 0;

    virtual std::int64_t createPasswordResetToken(const PasswordResetRecord& rec) = 0;
    virtual std::optional<PasswordResetRecord> findValidPasswordResetByTokenHash(const std::string& tokenHash) const = 0;
    virtual void markPasswordResetUsed(std::int64_t resetId) = 0;

    virtual UserPreferencesRecord getUserPreferences(std::int64_t userId) const = 0;
    virtual void upsertUserPreferences(const UserPreferencesRecord& prefs) = 0;

    // Audit Logs, Feedback & Platform Analytics
    virtual std::int64_t savePlatformAuditLog(const PlatformAuditRecord& row) = 0;
    virtual std::vector<PlatformAuditRecord> listPlatformAuditLogs(std::size_t limit = 200,
                                                                   const std::string& actionFilter = "") const = 0;
    virtual std::int64_t saveFeedback(const FeedbackRecord& row) = 0;
    virtual std::vector<FeedbackRecord> listFeedback(std::size_t limit = 100) const = 0;
    virtual PlatformAnalyticsSummary getPlatformAnalyticsSummary() const = 0;

    // Online Backup
    virtual void backupTo(const std::string& destPath) const = 0;
};

}  // namespace virtusim::persistence
