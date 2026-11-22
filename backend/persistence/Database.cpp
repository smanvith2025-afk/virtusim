#include "persistence/Database.hpp"

#include <sqlite3.h>

#include <stdexcept>

namespace virtusim::persistence {

namespace {
std::runtime_error dbError(sqlite3* db, const std::string& what) {
    return std::runtime_error("sqlite: " + what + ": " + (db ? sqlite3_errmsg(db) : "no connection"));
}

std::string colText(sqlite3_stmt* stmt, int col) {
    const unsigned char* txt = sqlite3_column_text(stmt, col);
    return txt ? reinterpret_cast<const char*>(txt) : "";
}
}  // namespace

Database::Database(const std::string& path) : path_(path) {
    if (sqlite3_open_v2(path.c_str(), &db_, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nullptr) != SQLITE_OK) {
        const auto err = dbError(db_, "open '" + path + "'");
        sqlite3_close(db_);
        db_ = nullptr;
        throw err;
    }
    exec("PRAGMA foreign_keys = ON;");
    exec("CREATE TABLE IF NOT EXISTS schema_version ("
         " version INTEGER PRIMARY KEY, name TEXT NOT NULL,"
         " applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));");
}

Database::~Database() {
    if (db_) sqlite3_close(db_);
}

void Database::exec(const std::string& sql) {
    char* err = nullptr;
    if (sqlite3_exec(db_, sql.c_str(), nullptr, nullptr, &err) != SQLITE_OK) {
        std::string msg = err ? err : "unknown error";
        sqlite3_free(err);
        throw std::runtime_error("sqlite exec failed: " + msg);
    }
}

long long Database::queryInt(const std::string& sql) const {
    sqlite3_stmt* stmt = nullptr;
    if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare");
    long long value = 0;
    if (sqlite3_step(stmt) == SQLITE_ROW) value = sqlite3_column_int64(stmt, 0);
    sqlite3_finalize(stmt);
    return value;
}

int Database::schemaVersion() const {
    return static_cast<int>(queryInt("SELECT COALESCE(MAX(version), 0) FROM schema_version;"));
}

int Database::migrate(const std::vector<Migration>& migrations) {
    int applied = 0;
    const int current = schemaVersion();
    for (const Migration& m : migrations) {
        if (m.version <= current) continue;
        exec("BEGIN IMMEDIATE;");
        try {
            exec(m.sql);
            sqlite3_stmt* stmt = nullptr;
            if (sqlite3_prepare_v2(db_, "INSERT INTO schema_version(version, name) VALUES(?, ?);", -1, &stmt, nullptr) != SQLITE_OK)
                throw dbError(db_, "prepare schema_version insert");
            sqlite3_bind_int(stmt, 1, m.version);
            sqlite3_bind_text(stmt, 2, m.name.c_str(), -1, SQLITE_TRANSIENT);
            const int rc = sqlite3_step(stmt);
            sqlite3_finalize(stmt);
            if (rc != SQLITE_DONE) throw dbError(db_, "record migration");
            exec("COMMIT;");
            ++applied;
        } catch (...) {
            exec("ROLLBACK;");
            throw;
        }
    }
    return applied;
}

std::int64_t Database::saveExperiment(const ExperimentRecord& exp, std::uint64_t tick) {
    exec("BEGIN IMMEDIATE;");
    try {
        sqlite3_stmt* stmt = nullptr;
        const char* sql =
            "INSERT INTO experiments(name, seed, scheduler, timestep_us, config_json, workloads_json, results_json, metrics_json, status, digest)"
            " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?);";
        if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
            throw dbError(db_, "prepare saveExperiment");
        sqlite3_bind_text(stmt, 1, exp.name.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_int64(stmt, 2, static_cast<sqlite3_int64>(exp.seed));
        sqlite3_bind_text(stmt, 3, exp.scheduler.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_int64(stmt, 4, static_cast<sqlite3_int64>(exp.timestepUs));
        sqlite3_bind_text(stmt, 5, exp.configJson.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(stmt, 6, exp.workloadsJson.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(stmt, 7, exp.resultsJson.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(stmt, 8, exp.metricsJson.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(stmt, 9, exp.status.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(stmt, 10, exp.digest.c_str(), -1, SQLITE_TRANSIENT);
        const int rc = sqlite3_step(stmt);
        sqlite3_finalize(stmt);
        if (rc != SQLITE_DONE) throw dbError(db_, "insert experiment");

        const std::int64_t expId = sqlite3_last_insert_rowid(db_);
        if (!exp.stateJson.empty() && exp.stateJson != "{}") {
            sqlite3_stmt* snapStmt = nullptr;
            const char* snapSql =
                "INSERT INTO snapshots(experiment_id, tick, digest, state_json) VALUES(?, ?, ?, ?);";
            if (sqlite3_prepare_v2(db_, snapSql, -1, &snapStmt, nullptr) != SQLITE_OK)
                throw dbError(db_, "prepare snapshot insert");
            sqlite3_bind_int64(snapStmt, 1, expId);
            sqlite3_bind_int64(snapStmt, 2, static_cast<sqlite3_int64>(tick));
            sqlite3_bind_text(snapStmt, 3, exp.digest.c_str(), -1, SQLITE_TRANSIENT);
            sqlite3_bind_text(snapStmt, 4, exp.stateJson.c_str(), -1, SQLITE_TRANSIENT);
            const int sRc = sqlite3_step(snapStmt);
            sqlite3_finalize(snapStmt);
            if (sRc != SQLITE_DONE) throw dbError(db_, "insert snapshot");
        }
        exec("COMMIT;");
        return expId;
    } catch (...) {
        exec("ROLLBACK;");
        throw;
    }
}

std::vector<ExperimentRecord> Database::listExperiments() const {
    std::vector<ExperimentRecord> out;
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "SELECT id, name, seed, scheduler, timestep_us, status, digest, config_json, workloads_json, results_json, metrics_json, created_at"
        " FROM experiments ORDER BY id DESC;";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listExperiments");
    while (sqlite3_step(stmt) == SQLITE_ROW) {
        ExperimentRecord r;
        r.id = sqlite3_column_int64(stmt, 0);
        r.name = colText(stmt, 1);
        r.seed = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 2));
        r.scheduler = colText(stmt, 3);
        r.timestepUs = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 4));
        r.status = colText(stmt, 5);
        r.digest = colText(stmt, 6);
        r.configJson = colText(stmt, 7);
        r.workloadsJson = colText(stmt, 8);
        r.resultsJson = colText(stmt, 9);
        r.metricsJson = colText(stmt, 10);
        r.createdAt = colText(stmt, 11);
        out.push_back(std::move(r));
    }
    sqlite3_finalize(stmt);
    return out;
}

std::optional<ExperimentRecord> Database::loadExperiment(std::int64_t id) const {
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "SELECT e.id, e.name, e.seed, e.scheduler, e.timestep_us, e.status, e.digest, e.config_json, e.workloads_json,"
        " e.results_json, e.metrics_json, e.created_at,"
        " COALESCE((SELECT s.state_json FROM snapshots s WHERE s.experiment_id = e.id ORDER BY s.id DESC LIMIT 1), '{}')"
        " FROM experiments e WHERE e.id = ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare loadExperiment");
    sqlite3_bind_int64(stmt, 1, id);
    std::optional<ExperimentRecord> result;
    if (sqlite3_step(stmt) == SQLITE_ROW) {
        ExperimentRecord r;
        r.id = sqlite3_column_int64(stmt, 0);
        r.name = colText(stmt, 1);
        r.seed = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 2));
        r.scheduler = colText(stmt, 3);
        r.timestepUs = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 4));
        r.status = colText(stmt, 5);
        r.digest = colText(stmt, 6);
        r.configJson = colText(stmt, 7);
        r.workloadsJson = colText(stmt, 8);
        r.resultsJson = colText(stmt, 9);
        r.metricsJson = colText(stmt, 10);
        r.createdAt = colText(stmt, 11);
        r.stateJson = colText(stmt, 12);
        result = std::move(r);
    }
    sqlite3_finalize(stmt);
    return result;
}

bool Database::deleteExperiment(std::int64_t id) {
    sqlite3_stmt* stmt = nullptr;
    if (sqlite3_prepare_v2(db_, "DELETE FROM experiments WHERE id = ?;", -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare deleteExperiment");
    sqlite3_bind_int64(stmt, 1, id);
    const int rc = sqlite3_step(stmt);
    sqlite3_finalize(stmt);
    if (rc != SQLITE_DONE) throw dbError(db_, "deleteExperiment");
    return sqlite3_changes(db_) > 0;
}

std::int64_t Database::saveMemoryExperiment(const MemoryExperimentRow& row) {
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "INSERT INTO memory_experiments(experiment_key, title, config_json, metrics_json, trace_json)"
        " VALUES(?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveMemoryExperiment");
    sqlite3_bind_text(stmt, 1, row.experimentKey.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 2, row.title.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 3, row.configJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 4, row.metricsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 5, row.traceJson.c_str(), -1, SQLITE_TRANSIENT);
    const int rc = sqlite3_step(stmt);
    sqlite3_finalize(stmt);
    if (rc != SQLITE_DONE) throw dbError(db_, "insert memory_experiments");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<MemoryExperimentRow> Database::listMemoryExperiments() const {
    std::vector<MemoryExperimentRow> out;
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "SELECT id, experiment_key, title, config_json, metrics_json, trace_json, created_at"
        " FROM memory_experiments ORDER BY id DESC;";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listMemoryExperiments");
    while (sqlite3_step(stmt) == SQLITE_ROW) {
        MemoryExperimentRow r;
        r.id = sqlite3_column_int64(stmt, 0);
        r.experimentKey = colText(stmt, 1);
        r.title = colText(stmt, 2);
        r.configJson = colText(stmt, 3);
        r.metricsJson = colText(stmt, 4);
        r.traceJson = colText(stmt, 5);
        r.createdAt = colText(stmt, 6);
        out.push_back(std::move(r));
    }
    sqlite3_finalize(stmt);
    return out;
}

std::int64_t Database::saveMigrationSession(const MigrationSessionRow& row) {
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "INSERT INTO migration_sessions(vm_id, source_host_id, dest_host_id, state, config_json, metrics_json, iterations_json, timeline_json)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveMigrationSession");
    sqlite3_bind_int64(stmt, 1, static_cast<sqlite3_int64>(row.vmId));
    sqlite3_bind_int64(stmt, 2, static_cast<sqlite3_int64>(row.sourceHostId));
    sqlite3_bind_int64(stmt, 3, static_cast<sqlite3_int64>(row.destHostId));
    sqlite3_bind_text(stmt, 4, row.state.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 5, row.configJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 6, row.metricsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 7, row.iterationsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 8, row.timelineJson.c_str(), -1, SQLITE_TRANSIENT);
    const int rc = sqlite3_step(stmt);
    sqlite3_finalize(stmt);
    if (rc != SQLITE_DONE) throw dbError(db_, "insert migration_sessions");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<MigrationSessionRow> Database::listMigrationSessions() const {
    std::vector<MigrationSessionRow> out;
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "SELECT id, vm_id, source_host_id, dest_host_id, state, config_json, metrics_json, iterations_json, timeline_json, created_at"
        " FROM migration_sessions ORDER BY id DESC;";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listMigrationSessions");
    while (sqlite3_step(stmt) == SQLITE_ROW) {
        MigrationSessionRow r;
        r.id = sqlite3_column_int64(stmt, 0);
        r.vmId = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 1));
        r.sourceHostId = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 2));
        r.destHostId = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 3));
        r.state = colText(stmt, 4);
        r.configJson = colText(stmt, 5);
        r.metricsJson = colText(stmt, 6);
        r.iterationsJson = colText(stmt, 7);
        r.timelineJson = colText(stmt, 8);
        r.createdAt = colText(stmt, 9);
        out.push_back(std::move(r));
    }
    sqlite3_finalize(stmt);
    return out;
}

std::int64_t Database::saveSecurityPolicySnapshot(const std::string& policyJson, const std::string& quotasJson) {
    sqlite3_stmt* stmt = nullptr;
    const char* sql = "INSERT INTO security_policies(policy_json, quotas_json) VALUES(?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveSecurityPolicySnapshot");
    sqlite3_bind_text(stmt, 1, policyJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 2, quotasJson.c_str(), -1, SQLITE_TRANSIENT);
    const int rc = sqlite3_step(stmt);
    sqlite3_finalize(stmt);
    if (rc != SQLITE_DONE) throw dbError(db_, "insert security_policies");
    return sqlite3_last_insert_rowid(db_);
}

std::int64_t Database::saveSecurityAuditEvent(const SecurityAuditRow& row) {
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "INSERT INTO security_audit_log(tick, time_us, event_type, severity, source_vm_id, target_vm_id, resource_type, action, allowed, reason)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveSecurityAuditEvent");
    sqlite3_bind_int64(stmt, 1, static_cast<sqlite3_int64>(row.tick));
    sqlite3_bind_int64(stmt, 2, static_cast<sqlite3_int64>(row.timeUs));
    sqlite3_bind_text(stmt, 3, row.eventType.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 4, row.severity.c_str(), -1, SQLITE_TRANSIENT);
    if (row.sourceVmId) sqlite3_bind_int64(stmt, 5, static_cast<sqlite3_int64>(*row.sourceVmId));
    else sqlite3_bind_null(stmt, 5);
    if (row.targetVmId) sqlite3_bind_int64(stmt, 6, static_cast<sqlite3_int64>(*row.targetVmId));
    else sqlite3_bind_null(stmt, 6);
    sqlite3_bind_text(stmt, 7, row.resourceType.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(stmt, 8, row.action.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_int(stmt, 9, row.allowed ? 1 : 0);
    sqlite3_bind_text(stmt, 10, row.reason.c_str(), -1, SQLITE_TRANSIENT);
    const int rc = sqlite3_step(stmt);
    sqlite3_finalize(stmt);
    if (rc != SQLITE_DONE) throw dbError(db_, "insert security_audit_log");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<SecurityAuditRow> Database::listSecurityAuditEvents(std::size_t limit) const {
    std::vector<SecurityAuditRow> out;
    sqlite3_stmt* stmt = nullptr;
    const char* sql =
        "SELECT id, tick, time_us, event_type, severity, source_vm_id, target_vm_id, resource_type, action, allowed, reason, created_at"
        " FROM security_audit_log ORDER BY id DESC LIMIT ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listSecurityAuditEvents");
    sqlite3_bind_int64(stmt, 1, static_cast<sqlite3_int64>(limit));
    while (sqlite3_step(stmt) == SQLITE_ROW) {
        SecurityAuditRow r;
        r.id = sqlite3_column_int64(stmt, 0);
        r.tick = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 1));
        r.timeUs = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 2));
        r.eventType = colText(stmt, 3);
        r.severity = colText(stmt, 4);
        if (sqlite3_column_type(stmt, 5) != SQLITE_NULL)
            r.sourceVmId = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 5));
        if (sqlite3_column_type(stmt, 6) != SQLITE_NULL)
            r.targetVmId = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 6));
        r.resourceType = colText(stmt, 7);
        r.action = colText(stmt, 8);
        r.allowed = sqlite3_column_int(stmt, 9) != 0;
        r.reason = colText(stmt, 10);
        r.createdAt = colText(stmt, 11);
        out.push_back(std::move(r));
    }
    sqlite3_finalize(stmt);
    return out;
}

}  // namespace virtusim::persistence
