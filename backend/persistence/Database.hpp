#pragma once
#include <cstdint>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

#include "persistence/IRepository.hpp"

struct sqlite3;

namespace virtusim::persistence {

struct Migration {
    int version;
    std::string name;
    std::string sql;
};

/// Migrations embedded at build time from /database/migrations (generated file).
const std::vector<Migration>& embeddedMigrations();

/// Thread-safe RAII SQLite repository (WAL + foreign keys + busy timeout).
class Database final : public IRepository {
public:
    /// Opens (or creates) the database. Use ":memory:" for tests.
    explicit Database(const std::string& path);
    ~Database() override;
    Database(const Database&) = delete;
    Database& operator=(const Database&) = delete;

    /// Applies pending migrations; returns the number applied.
    int migrate(const std::vector<Migration>& migrations = embeddedMigrations());
    int schemaVersion() const;
    void exec(const std::string& sql);
    /// Returns the integer result of a single-value query (test/diagnostic helper).
    long long queryInt(const std::string& sql) const;

    // ---- IRepository: Experiments & Versioning ------------------------------
    std::int64_t saveExperiment(const ExperimentRecord& exp, std::uint64_t tick = 0) override;
    std::vector<ExperimentRecord> listExperiments() const override;
    std::vector<ExperimentRecord> listExperimentsForUser(std::int64_t ownerUserId) const override;
    std::vector<ExperimentRecord> listAllExperimentsFiltered(std::optional<std::int64_t> ownerUserId,
                                                             const std::string& domain,
                                                             const std::string& status,
                                                             const std::string& datePrefix) const override;
    std::optional<ExperimentRecord> loadExperiment(std::int64_t id) const override;
    bool updateExperimentMetadata(std::int64_t id,
                                  std::optional<std::int64_t> expectedOwnerId,
                                  const std::string& name,
                                  const std::string& description,
                                  const std::string& domain) override;
    bool deleteExperiment(std::int64_t id) override;

    std::int64_t saveExperimentRun(const ExperimentRunRecord& run) override;
    std::vector<ExperimentRunRecord> listExperimentRuns(std::int64_t experimentId) const override;
    std::int64_t saveExperimentVersion(const ExperimentVersionRecord& ver) override;
    std::vector<ExperimentVersionRecord> listExperimentVersions(std::int64_t experimentId) const override;
    void saveExperimentRunEvents(std::int64_t runId, const std::vector<RunEventRecord>& events) override;
    std::vector<RunEventRecord> listExperimentRunEvents(std::int64_t runId, std::size_t limit = 500) const override;

    // ---- IRepository: Users, Sessions, Resets & Preferences -----------------
    std::int64_t createUser(const UserRecord& user) override;
    std::optional<UserRecord> findUserByEmail(const std::string& normalizedEmail) const override;
    std::optional<UserRecord> findUserById(std::int64_t id) const override;
    std::vector<UserRecord> listUsers(const std::string& query = "") const override;
    std::int64_t countUsersByRole(const std::string& role) const override;
    bool updateUserProfile(std::int64_t userId, const std::string& fullName) override;
    bool updateUserPasswordHash(std::int64_t userId, const std::string& newHash) override;
    bool updateUserStatus(std::int64_t userId, const std::string& status) override;
    void touchUserLogin(std::int64_t userId) override;

    std::int64_t createSession(const SessionRecord& session) override;
    std::optional<SessionRecord> findActiveSessionByTokenHash(const std::string& tokenHash) const override;
    void revokeSessionByTokenHash(const std::string& tokenHash) override;
    void revokeAllSessionsForUser(std::int64_t userId, const std::string& exceptTokenHash = "") override;

    std::int64_t createPasswordResetToken(const PasswordResetRecord& rec) override;
    std::optional<PasswordResetRecord> findValidPasswordResetByTokenHash(const std::string& tokenHash) const override;
    void markPasswordResetUsed(std::int64_t resetId) override;

    UserPreferencesRecord getUserPreferences(std::int64_t userId) const override;
    void upsertUserPreferences(const UserPreferencesRecord& prefs) override;

    // ---- IRepository: Platform Audit, Feedback & Analytics ------------------
    std::int64_t savePlatformAuditLog(const PlatformAuditRecord& row) override;
    std::vector<PlatformAuditRecord> listPlatformAuditLogs(std::size_t limit = 200,
                                                           const std::string& actionFilter = "") const override;
    std::int64_t saveFeedback(const FeedbackRecord& row) override;
    std::vector<FeedbackRecord> listFeedback(std::size_t limit = 100) const override;
    PlatformAnalyticsSummary getPlatformAnalyticsSummary() const override;

    void backupTo(const std::string& destPath) const override;

    // ---- P6 / P7 / P8 Persistence -------------------------------------------
    std::int64_t saveMemoryExperiment(const MemoryExperimentRow& row);
    std::vector<MemoryExperimentRow> listMemoryExperiments() const;

    std::int64_t saveMigrationSession(const MigrationSessionRow& row);
    std::vector<MigrationSessionRow> listMigrationSessions() const;

    std::int64_t saveSecurityPolicySnapshot(const std::string& policyJson, const std::string& quotasJson);
    std::int64_t saveSecurityAuditEvent(const SecurityAuditRow& row);
    std::vector<SecurityAuditRow> listSecurityAuditEvents(std::size_t limit = 100) const;

    const std::string& path() const noexcept { return path_; }

private:
    bool hasColumn(const char* table, const char* column) const;

    sqlite3* db_ = nullptr;
    std::string path_;
    mutable std::recursive_mutex dbMutex_;
};

}  // namespace virtusim::persistence
