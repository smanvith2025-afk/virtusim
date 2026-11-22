#pragma once
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

struct sqlite3;

namespace virtusim::persistence {

struct Migration {
    int version;
    std::string name;
    std::string sql;
};

struct ExperimentRecord {
    std::int64_t id = 0;
    std::string name;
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

/// Migrations embedded at build time from /database/migrations (generated file).
const std::vector<Migration>& embeddedMigrations();

/// Thin RAII wrapper over a SQLite connection with versioned migrations and experiment persistence.
class Database {
public:
    /// Opens (or creates) the database. Use ":memory:" for tests.
    explicit Database(const std::string& path);
    ~Database();
    Database(const Database&) = delete;
    Database& operator=(const Database&) = delete;

    /// Applies pending migrations; returns the number applied.
    int migrate(const std::vector<Migration>& migrations = embeddedMigrations());
    int schemaVersion() const;
    void exec(const std::string& sql);
    /// Returns the integer result of a single-value query (test/diagnostic helper).
    long long queryInt(const std::string& sql) const;

    // ---- Experiment Persistence (Section 12) --------------------------------
    std::int64_t saveExperiment(const ExperimentRecord& exp, std::uint64_t tick = 0);
    std::vector<ExperimentRecord> listExperiments() const;
    std::optional<ExperimentRecord> loadExperiment(std::int64_t id) const;
    bool deleteExperiment(std::int64_t id);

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
    sqlite3* db_ = nullptr;
    std::string path_;
};

}  // namespace virtusim::persistence
