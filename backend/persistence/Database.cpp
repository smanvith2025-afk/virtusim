#include "persistence/Database.hpp"

#include <sqlite3.h>

#include <algorithm>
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

std::optional<std::int64_t> colOptI64(sqlite3_stmt* stmt, int col) {
    if (sqlite3_column_type(stmt, col) == SQLITE_NULL) return std::nullopt;
    return sqlite3_column_int64(stmt, col);
}

struct StmtGuard {
    sqlite3_stmt* stmt = nullptr;
    ~StmtGuard() {
        if (stmt) sqlite3_finalize(stmt);
    }
};
}  // namespace

Database::Database(const std::string& path) : path_(path) {
    if (sqlite3_open_v2(path.c_str(), &db_, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nullptr) !=
        SQLITE_OK) {
        const auto err = dbError(db_, "open '" + path + "'");
        sqlite3_close(db_);
        db_ = nullptr;
        throw err;
    }
    exec("PRAGMA foreign_keys = ON;");
    exec("PRAGMA busy_timeout = 5000;");
    if (path != ":memory:") {
        exec("PRAGMA journal_mode = WAL;");
        exec("PRAGMA synchronous = NORMAL;");
    }
    exec("CREATE TABLE IF NOT EXISTS schema_version ("
         " version INTEGER PRIMARY KEY, name TEXT NOT NULL,"
         " applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));");
}

Database::~Database() {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    if (db_) {
        sqlite3_close(db_);
        db_ = nullptr;
    }
}

void Database::exec(const std::string& sql) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    char* err = nullptr;
    if (sqlite3_exec(db_, sql.c_str(), nullptr, nullptr, &err) != SQLITE_OK) {
        std::string msg = err ? err : "unknown error";
        sqlite3_free(err);
        throw std::runtime_error("sqlite exec failed: " + msg);
    }
}

long long Database::queryInt(const std::string& sql) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare");
    long long value = 0;
    if (sqlite3_step(g.stmt) == SQLITE_ROW) value = sqlite3_column_int64(g.stmt, 0);
    return value;
}

bool Database::hasColumn(const char* table, const char* column) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const std::string sql = std::string("PRAGMA table_info(") + table + ");";
    if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) != SQLITE_OK) return false;
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        if (colText(g.stmt, 1) == column) return true;
    }
    return false;
}

int Database::schemaVersion() const {
    return static_cast<int>(queryInt("SELECT COALESCE(MAX(version), 0) FROM schema_version;"));
}

int Database::migrate(const std::vector<Migration>& migrations) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    int applied = 0;
    const int current = schemaVersion();
    for (const Migration& m : migrations) {
        if (m.version <= current) continue;
        exec("BEGIN IMMEDIATE;");
        try {
            exec(m.sql);
            StmtGuard g;
            if (sqlite3_prepare_v2(db_, "INSERT INTO schema_version(version, name) VALUES(?, ?);", -1, &g.stmt,
                                   nullptr) != SQLITE_OK)
                throw dbError(db_, "prepare schema_version insert");
            sqlite3_bind_int(g.stmt, 1, m.version);
            sqlite3_bind_text(g.stmt, 2, m.name.c_str(), -1, SQLITE_TRANSIENT);
            if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "record migration");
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
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    const bool hasV6 = hasColumn("experiments", "owner_user_id");
    exec("BEGIN IMMEDIATE;");
    try {
        std::int64_t expId = 0;
        {
            StmtGuard g;
            if (hasV6) {
                const char* sql =
                    "INSERT INTO experiments(owner_user_id, name, description, domain, engine_version, version_number,"
                    " seed, scheduler, timestep_us, config_json, workloads_json, results_json, metrics_json, status,"
                    " digest, executed_at, updated_at)"
                    " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,"
                    " strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));";
                if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
                    throw dbError(db_, "prepare saveExperiment v6");
                if (exp.ownerUserId) sqlite3_bind_int64(g.stmt, 1, *exp.ownerUserId);
                else sqlite3_bind_null(g.stmt, 1);
                sqlite3_bind_text(g.stmt, 2, exp.name.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 3, exp.description.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 4, exp.domain.empty() ? "scheduler" : exp.domain.c_str(), -1,
                                  SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 5, exp.engineVersion.empty() ? "0.3.0-multiuser" : exp.engineVersion.c_str(),
                                  -1, SQLITE_TRANSIENT);
                sqlite3_bind_int(g.stmt, 6, std::max(1, exp.versionNumber));
                sqlite3_bind_int64(g.stmt, 7, static_cast<sqlite3_int64>(exp.seed));
                sqlite3_bind_text(g.stmt, 8, exp.scheduler.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_int64(g.stmt, 9, static_cast<sqlite3_int64>(exp.timestepUs));
                sqlite3_bind_text(g.stmt, 10, exp.configJson.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 11, exp.workloadsJson.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 12, exp.resultsJson.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 13, exp.metricsJson.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 14, exp.status.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 15, exp.digest.c_str(), -1, SQLITE_TRANSIENT);
            } else {
                const char* sql =
                    "INSERT INTO experiments(name, seed, scheduler, timestep_us, config_json, workloads_json,"
                    " results_json, metrics_json, status, digest)"
                    " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?);";
                if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
                    throw dbError(db_, "prepare saveExperiment v2");
                sqlite3_bind_text(g.stmt, 1, exp.name.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_int64(g.stmt, 2, static_cast<sqlite3_int64>(exp.seed));
                sqlite3_bind_text(g.stmt, 3, exp.scheduler.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_int64(g.stmt, 4, static_cast<sqlite3_int64>(exp.timestepUs));
                sqlite3_bind_text(g.stmt, 5, exp.configJson.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 6, exp.workloadsJson.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 7, exp.resultsJson.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 8, exp.metricsJson.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 9, exp.status.c_str(), -1, SQLITE_TRANSIENT);
                sqlite3_bind_text(g.stmt, 10, exp.digest.c_str(), -1, SQLITE_TRANSIENT);
            }
            if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert experiment");
            expId = sqlite3_last_insert_rowid(db_);
        }

        if (!exp.stateJson.empty() && exp.stateJson != "{}") {
            StmtGuard snap;
            const char* snapSql =
                "INSERT INTO snapshots(experiment_id, tick, digest, state_json) VALUES(?, ?, ?, ?);";
            if (sqlite3_prepare_v2(db_, snapSql, -1, &snap.stmt, nullptr) != SQLITE_OK)
                throw dbError(db_, "prepare snapshot insert");
            sqlite3_bind_int64(snap.stmt, 1, expId);
            sqlite3_bind_int64(snap.stmt, 2, static_cast<sqlite3_int64>(tick));
            sqlite3_bind_text(snap.stmt, 3, exp.digest.c_str(), -1, SQLITE_TRANSIENT);
            sqlite3_bind_text(snap.stmt, 4, exp.stateJson.c_str(), -1, SQLITE_TRANSIENT);
            if (sqlite3_step(snap.stmt) != SQLITE_DONE) throw dbError(db_, "insert snapshot");
        }

        if (hasV6) {
            ExperimentRunRecord run;
            run.experimentId = expId;
            run.ownerUserId = exp.ownerUserId;
            run.runNumber = 1;
            run.engineVersion = exp.engineVersion.empty() ? "0.3.0-multiuser" : exp.engineVersion;
            run.seed = exp.seed;
            run.algorithm = exp.scheduler;
            run.configJson = exp.configJson;
            run.workloadsJson = exp.workloadsJson;
            run.metricsJson = exp.metricsJson;
            run.resultsJson = exp.resultsJson;
            run.status = exp.status;
            run.digest = exp.digest;
            saveExperimentRun(run);

            ExperimentVersionRecord ver;
            ver.experimentId = expId;
            ver.ownerUserId = exp.ownerUserId;
            ver.versionNumber = std::max(1, exp.versionNumber);
            ver.configJson = exp.configJson;
            ver.workloadsJson = exp.workloadsJson;
            ver.notes = exp.description.empty() ? "Initial saved configuration" : exp.description;
            saveExperimentVersion(ver);
        }

        exec("COMMIT;");
        return expId;
    } catch (...) {
        exec("ROLLBACK;");
        throw;
    }
}

namespace {
ExperimentRecord readExperimentRowV6(sqlite3_stmt* stmt, bool withState) {
    ExperimentRecord r;
    r.id = sqlite3_column_int64(stmt, 0);
    r.ownerUserId = colOptI64(stmt, 1);
    r.ownerEmail = colText(stmt, 2);
    r.ownerName = colText(stmt, 3);
    r.name = colText(stmt, 4);
    r.description = colText(stmt, 5);
    r.domain = colText(stmt, 6);
    r.engineVersion = colText(stmt, 7);
    r.versionNumber = sqlite3_column_int(stmt, 8);
    r.seed = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 9));
    r.scheduler = colText(stmt, 10);
    r.timestepUs = static_cast<std::uint64_t>(sqlite3_column_int64(stmt, 11));
    r.status = colText(stmt, 12);
    r.digest = colText(stmt, 13);
    r.configJson = colText(stmt, 14);
    r.workloadsJson = colText(stmt, 15);
    r.resultsJson = colText(stmt, 16);
    r.metricsJson = colText(stmt, 17);
    r.createdAt = colText(stmt, 18);
    r.executedAt = colText(stmt, 19);
    r.updatedAt = colText(stmt, 20);
    if (withState) r.stateJson = colText(stmt, 21);
    return r;
}

const char* kSelectExpV6Prefix =
    "SELECT e.id, e.owner_user_id, COALESCE(u.email, ''), COALESCE(u.full_name, ''), e.name, e.description,"
    " e.domain, e.engine_version, e.version_number, e.seed, e.scheduler, e.timestep_us, e.status, e.digest,"
    " e.config_json, e.workloads_json, e.results_json, e.metrics_json, e.created_at, e.executed_at, e.updated_at";
}  // namespace

std::vector<ExperimentRecord> Database::listExperiments() const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<ExperimentRecord> out;
    const bool hasV6 = hasColumn("experiments", "owner_user_id");
    StmtGuard g;
    if (hasV6) {
        const std::string sql = std::string(kSelectExpV6Prefix) +
                                " FROM experiments e LEFT JOIN users u ON u.id = e.owner_user_id"
                                " ORDER BY e.id DESC;";
        if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) != SQLITE_OK)
            throw dbError(db_, "prepare listExperiments v6");
        while (sqlite3_step(g.stmt) == SQLITE_ROW) out.push_back(readExperimentRowV6(g.stmt, false));
        return out;
    }

    const char* sql =
        "SELECT id, name, seed, scheduler, timestep_us, status, digest, config_json, workloads_json, results_json,"
        " metrics_json, created_at FROM experiments ORDER BY id DESC;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listExperiments");
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        ExperimentRecord r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.name = colText(g.stmt, 1);
        r.seed = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 2));
        r.scheduler = colText(g.stmt, 3);
        r.timestepUs = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 4));
        r.status = colText(g.stmt, 5);
        r.digest = colText(g.stmt, 6);
        r.configJson = colText(g.stmt, 7);
        r.workloadsJson = colText(g.stmt, 8);
        r.resultsJson = colText(g.stmt, 9);
        r.metricsJson = colText(g.stmt, 10);
        r.createdAt = colText(g.stmt, 11);
        out.push_back(std::move(r));
    }
    return out;
}

std::vector<ExperimentRecord> Database::listExperimentsForUser(std::int64_t ownerUserId) const {
    return listAllExperimentsFiltered(ownerUserId, "", "", "");
}

std::vector<ExperimentRecord> Database::listAllExperimentsFiltered(std::optional<std::int64_t> ownerUserId,
                                                                   const std::string& domain,
                                                                   const std::string& status,
                                                                   const std::string& datePrefix) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<ExperimentRecord> out;
    std::string sql = std::string(kSelectExpV6Prefix) +
                      " FROM experiments e LEFT JOIN users u ON u.id = e.owner_user_id WHERE 1=1";
    if (ownerUserId) sql += " AND e.owner_user_id = ?";
    if (!domain.empty()) sql += " AND e.domain = ?";
    if (!status.empty()) sql += " AND e.status = ?";
    if (!datePrefix.empty()) sql += " AND e.created_at LIKE ?";
    sql += " ORDER BY e.id DESC LIMIT 500;";

    StmtGuard g;
    if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listAllExperimentsFiltered");
    int idx = 1;
    if (ownerUserId) sqlite3_bind_int64(g.stmt, idx++, *ownerUserId);
    if (!domain.empty()) sqlite3_bind_text(g.stmt, idx++, domain.c_str(), -1, SQLITE_TRANSIENT);
    if (!status.empty()) sqlite3_bind_text(g.stmt, idx++, status.c_str(), -1, SQLITE_TRANSIENT);
    const std::string datePat = datePrefix + "%";
    if (!datePrefix.empty()) sqlite3_bind_text(g.stmt, idx++, datePat.c_str(), -1, SQLITE_TRANSIENT);
    while (sqlite3_step(g.stmt) == SQLITE_ROW) out.push_back(readExperimentRowV6(g.stmt, false));
    return out;
}

std::optional<ExperimentRecord> Database::loadExperiment(std::int64_t id) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    const bool hasV6 = hasColumn("experiments", "owner_user_id");
    StmtGuard g;
    if (hasV6) {
        const std::string sql =
            std::string(kSelectExpV6Prefix) +
            ", COALESCE((SELECT s.state_json FROM snapshots s WHERE s.experiment_id = e.id ORDER BY s.id DESC LIMIT 1), '{}')"
            " FROM experiments e LEFT JOIN users u ON u.id = e.owner_user_id WHERE e.id = ?;";
        if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) != SQLITE_OK)
            throw dbError(db_, "prepare loadExperiment v6");
        sqlite3_bind_int64(g.stmt, 1, id);
        if (sqlite3_step(g.stmt) == SQLITE_ROW) return readExperimentRowV6(g.stmt, true);
        return std::nullopt;
    }

    const char* sql =
        "SELECT e.id, e.name, e.seed, e.scheduler, e.timestep_us, e.status, e.digest, e.config_json, e.workloads_json,"
        " e.results_json, e.metrics_json, e.created_at,"
        " COALESCE((SELECT s.state_json FROM snapshots s WHERE s.experiment_id = e.id ORDER BY s.id DESC LIMIT 1), '{}')"
        " FROM experiments e WHERE e.id = ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare loadExperiment");
    sqlite3_bind_int64(g.stmt, 1, id);
    if (sqlite3_step(g.stmt) == SQLITE_ROW) {
        ExperimentRecord r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.name = colText(g.stmt, 1);
        r.seed = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 2));
        r.scheduler = colText(g.stmt, 3);
        r.timestepUs = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 4));
        r.status = colText(g.stmt, 5);
        r.digest = colText(g.stmt, 6);
        r.configJson = colText(g.stmt, 7);
        r.workloadsJson = colText(g.stmt, 8);
        r.resultsJson = colText(g.stmt, 9);
        r.metricsJson = colText(g.stmt, 10);
        r.createdAt = colText(g.stmt, 11);
        r.stateJson = colText(g.stmt, 12);
        return r;
    }
    return std::nullopt;
}

bool Database::updateExperimentMetadata(std::int64_t id,
                                        std::optional<std::int64_t> expectedOwnerId,
                                        const std::string& name,
                                        const std::string& description,
                                        const std::string& domain) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    std::string sql =
        "UPDATE experiments SET name = ?, description = ?, domain = ?,"
        " updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?";
    if (expectedOwnerId) sql += " AND owner_user_id = ?";
    sql += ";";
    if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare updateExperimentMetadata");
    sqlite3_bind_text(g.stmt, 1, name.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 2, description.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 3, domain.empty() ? "scheduler" : domain.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_int64(g.stmt, 4, id);
    if (expectedOwnerId) sqlite3_bind_int64(g.stmt, 5, *expectedOwnerId);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "updateExperimentMetadata");
    return sqlite3_changes(db_) > 0;
}

bool Database::deleteExperiment(std::int64_t id) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(db_, "DELETE FROM experiments WHERE id = ?;", -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare deleteExperiment");
    sqlite3_bind_int64(g.stmt, 1, id);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "deleteExperiment");
    return sqlite3_changes(db_) > 0;
}

std::int64_t Database::saveExperimentRun(const ExperimentRunRecord& run) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    int runNo = run.runNumber;
    if (runNo <= 0) {
        StmtGuard nextG;
        if (sqlite3_prepare_v2(db_, "SELECT COALESCE(MAX(run_number), 0) + 1 FROM experiment_runs WHERE experiment_id = ?;",
                               -1, &nextG.stmt, nullptr) != SQLITE_OK)
            throw dbError(db_, "prepare max run_number");
        sqlite3_bind_int64(nextG.stmt, 1, run.experimentId);
        if (sqlite3_step(nextG.stmt) == SQLITE_ROW) runNo = sqlite3_column_int(nextG.stmt, 0);
        else runNo = 1;
    }
    StmtGuard g;
    const char* sql =
        "INSERT INTO experiment_runs(experiment_id, owner_user_id, run_number, engine_version, seed, algorithm,"
        " config_json, workloads_json, metrics_json, results_json, status, digest)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveExperimentRun");
    sqlite3_bind_int64(g.stmt, 1, run.experimentId);
    if (run.ownerUserId) sqlite3_bind_int64(g.stmt, 2, *run.ownerUserId);
    else sqlite3_bind_null(g.stmt, 2);
    sqlite3_bind_int(g.stmt, 3, runNo);
    sqlite3_bind_text(g.stmt, 4, run.engineVersion.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_int64(g.stmt, 5, static_cast<sqlite3_int64>(run.seed));
    sqlite3_bind_text(g.stmt, 6, run.algorithm.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 7, run.configJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 8, run.workloadsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 9, run.metricsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 10, run.resultsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 11, run.status.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 12, run.digest.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert experiment_runs");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<ExperimentRunRecord> Database::listExperimentRuns(std::int64_t experimentId) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<ExperimentRunRecord> out;
    StmtGuard g;
    const char* sql =
        "SELECT id, experiment_id, owner_user_id, run_number, engine_version, seed, algorithm,"
        " config_json, workloads_json, metrics_json, results_json, status, digest, started_at, completed_at"
        " FROM experiment_runs WHERE experiment_id = ? ORDER BY run_number DESC;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listExperimentRuns");
    sqlite3_bind_int64(g.stmt, 1, experimentId);
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        ExperimentRunRecord r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.experimentId = sqlite3_column_int64(g.stmt, 1);
        r.ownerUserId = colOptI64(g.stmt, 2);
        r.runNumber = sqlite3_column_int(g.stmt, 3);
        r.engineVersion = colText(g.stmt, 4);
        r.seed = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 5));
        r.algorithm = colText(g.stmt, 6);
        r.configJson = colText(g.stmt, 7);
        r.workloadsJson = colText(g.stmt, 8);
        r.metricsJson = colText(g.stmt, 9);
        r.resultsJson = colText(g.stmt, 10);
        r.status = colText(g.stmt, 11);
        r.digest = colText(g.stmt, 12);
        r.startedAt = colText(g.stmt, 13);
        r.completedAt = colText(g.stmt, 14);
        out.push_back(std::move(r));
    }
    return out;
}

std::int64_t Database::saveExperimentVersion(const ExperimentVersionRecord& ver) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    int verNo = ver.versionNumber;
    if (verNo <= 0) {
        StmtGuard nextG;
        if (sqlite3_prepare_v2(
                db_, "SELECT COALESCE(MAX(version_number), 0) + 1 FROM experiment_versions WHERE experiment_id = ?;",
                -1, &nextG.stmt, nullptr) != SQLITE_OK)
            throw dbError(db_, "prepare max version_number");
        sqlite3_bind_int64(nextG.stmt, 1, ver.experimentId);
        if (sqlite3_step(nextG.stmt) == SQLITE_ROW) verNo = sqlite3_column_int(nextG.stmt, 0);
        else verNo = 1;
    }
    StmtGuard g;
    const char* sql =
        "INSERT INTO experiment_versions(experiment_id, owner_user_id, version_number, config_json, workloads_json, notes)"
        " VALUES(?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveExperimentVersion");
    sqlite3_bind_int64(g.stmt, 1, ver.experimentId);
    if (ver.ownerUserId) sqlite3_bind_int64(g.stmt, 2, *ver.ownerUserId);
    else sqlite3_bind_null(g.stmt, 2);
    sqlite3_bind_int(g.stmt, 3, verNo);
    sqlite3_bind_text(g.stmt, 4, ver.configJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 5, ver.workloadsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 6, ver.notes.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert experiment_versions");
    const std::int64_t verId = sqlite3_last_insert_rowid(db_);

    StmtGuard up;
    if (sqlite3_prepare_v2(
            db_,
            "UPDATE experiments SET version_number = ?, config_json = ?, workloads_json = ?,"
            " updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;",
            -1, &up.stmt, nullptr) == SQLITE_OK) {
        sqlite3_bind_int(up.stmt, 1, verNo);
        sqlite3_bind_text(up.stmt, 2, ver.configJson.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(up.stmt, 3, ver.workloadsJson.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_int64(up.stmt, 4, ver.experimentId);
        sqlite3_step(up.stmt);
    }
    return verId;
}

std::vector<ExperimentVersionRecord> Database::listExperimentVersions(std::int64_t experimentId) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<ExperimentVersionRecord> out;
    StmtGuard g;
    const char* sql =
        "SELECT id, experiment_id, owner_user_id, version_number, config_json, workloads_json, notes, created_at"
        " FROM experiment_versions WHERE experiment_id = ? ORDER BY version_number DESC;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listExperimentVersions");
    sqlite3_bind_int64(g.stmt, 1, experimentId);
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        ExperimentVersionRecord r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.experimentId = sqlite3_column_int64(g.stmt, 1);
        r.ownerUserId = colOptI64(g.stmt, 2);
        r.versionNumber = sqlite3_column_int(g.stmt, 3);
        r.configJson = colText(g.stmt, 4);
        r.workloadsJson = colText(g.stmt, 5);
        r.notes = colText(g.stmt, 6);
        r.createdAt = colText(g.stmt, 7);
        out.push_back(std::move(r));
    }
    return out;
}

void Database::saveExperimentRunEvents(std::int64_t runId, const std::vector<RunEventRecord>& events) {
    if (events.empty()) return;
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    const std::size_t cap = std::min<std::size_t>(events.size(), 1000);
    exec("BEGIN IMMEDIATE;");
    try {
        StmtGuard g;
        const char* sql =
            "INSERT OR IGNORE INTO experiment_run_events(run_id, seq, tick, time_us, type, payload_json)"
            " VALUES(?, ?, ?, ?, ?, ?);";
        if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
            throw dbError(db_, "prepare saveExperimentRunEvents");
        for (std::size_t i = 0; i < cap; ++i) {
            const auto& e = events[i];
            sqlite3_bind_int64(g.stmt, 1, runId);
            sqlite3_bind_int64(g.stmt, 2, static_cast<sqlite3_int64>(e.seq));
            sqlite3_bind_int64(g.stmt, 3, static_cast<sqlite3_int64>(e.tick));
            sqlite3_bind_int64(g.stmt, 4, static_cast<sqlite3_int64>(e.timeUs));
            sqlite3_bind_text(g.stmt, 5, e.type.c_str(), -1, SQLITE_TRANSIENT);
            sqlite3_bind_text(g.stmt, 6, e.payloadJson.c_str(), -1, SQLITE_TRANSIENT);
            if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert experiment_run_events");
            sqlite3_reset(g.stmt);
            sqlite3_clear_bindings(g.stmt);
        }
        exec("COMMIT;");
    } catch (...) {
        exec("ROLLBACK;");
        throw;
    }
}

std::vector<RunEventRecord> Database::listExperimentRunEvents(std::int64_t runId, std::size_t limit) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<RunEventRecord> out;
    StmtGuard g;
    const char* sql =
        "SELECT seq, tick, time_us, type, payload_json FROM experiment_run_events"
        " WHERE run_id = ? ORDER BY seq ASC LIMIT ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listExperimentRunEvents");
    sqlite3_bind_int64(g.stmt, 1, runId);
    sqlite3_bind_int64(g.stmt, 2, static_cast<sqlite3_int64>(limit));
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        RunEventRecord r;
        r.seq = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 0));
        r.tick = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 1));
        r.timeUs = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 2));
        r.type = colText(g.stmt, 3);
        r.payloadJson = colText(g.stmt, 4);
        out.push_back(std::move(r));
    }
    return out;
}

// ---- Users, Sessions, Password Resets, Preferences -------------------------
namespace {
UserRecord readUserRow(sqlite3_stmt* stmt, bool withExpCount) {
    UserRecord u;
    u.id = sqlite3_column_int64(stmt, 0);
    u.fullName = colText(stmt, 1);
    u.email = colText(stmt, 2);
    u.passwordHash = colText(stmt, 3);
    u.role = colText(stmt, 4);
    u.status = colText(stmt, 5);
    u.emailVerified = sqlite3_column_int(stmt, 6) != 0;
    u.createdAt = colText(stmt, 7);
    u.updatedAt = colText(stmt, 8);
    u.lastLoginAt = colText(stmt, 9);
    if (withExpCount) u.experimentCount = sqlite3_column_int64(stmt, 10);
    return u;
}
}  // namespace

std::int64_t Database::createUser(const UserRecord& user) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    exec("BEGIN IMMEDIATE;");
    try {
        StmtGuard g;
        const char* sql =
            "INSERT INTO users(full_name, email, password_hash, role, status, email_verified)"
            " VALUES(?, ?, ?, ?, ?, ?);";
        if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare createUser");
        sqlite3_bind_text(g.stmt, 1, user.fullName.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(g.stmt, 2, user.email.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(g.stmt, 3, user.passwordHash.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(g.stmt, 4, user.role.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(g.stmt, 5, user.status.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_int(g.stmt, 6, user.emailVerified ? 1 : 0);
        if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert user");
        const std::int64_t uid = sqlite3_last_insert_rowid(db_);

        StmtGuard pref;
        if (sqlite3_prepare_v2(db_, "INSERT OR IGNORE INTO user_preferences(user_id) VALUES(?);", -1, &pref.stmt,
                               nullptr) == SQLITE_OK) {
            sqlite3_bind_int64(pref.stmt, 1, uid);
            sqlite3_step(pref.stmt);
        }
        exec("COMMIT;");
        return uid;
    } catch (...) {
        exec("ROLLBACK;");
        throw;
    }
}

std::optional<UserRecord> Database::findUserByEmail(const std::string& normalizedEmail) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "SELECT id, full_name, email, password_hash, role, status, email_verified, created_at, updated_at, last_login_at"
        " FROM users WHERE email = ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare findUserByEmail");
    sqlite3_bind_text(g.stmt, 1, normalizedEmail.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) == SQLITE_ROW) return readUserRow(g.stmt, false);
    return std::nullopt;
}

std::optional<UserRecord> Database::findUserById(std::int64_t id) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "SELECT u.id, u.full_name, u.email, u.password_hash, u.role, u.status, u.email_verified, u.created_at,"
        " u.updated_at, u.last_login_at, (SELECT COUNT(*) FROM experiments e WHERE e.owner_user_id = u.id)"
        " FROM users u WHERE u.id = ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare findUserById");
    sqlite3_bind_int64(g.stmt, 1, id);
    if (sqlite3_step(g.stmt) == SQLITE_ROW) return readUserRow(g.stmt, true);
    return std::nullopt;
}

std::vector<UserRecord> Database::listUsers(const std::string& query) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<UserRecord> out;
    StmtGuard g;
    std::string sql =
        "SELECT u.id, u.full_name, u.email, '' AS password_hash, u.role, u.status, u.email_verified, u.created_at,"
        " u.updated_at, u.last_login_at, (SELECT COUNT(*) FROM experiments e WHERE e.owner_user_id = u.id)"
        " FROM users u";
    if (!query.empty()) sql += " WHERE LOWER(u.email) LIKE ? OR LOWER(u.full_name) LIKE ?";
    sql += " ORDER BY u.id ASC;";
    if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare listUsers");
    std::string pat;
    if (!query.empty()) {
        pat.reserve(query.size() + 2);
        pat.push_back('%');
        for (char ch : query) pat.push_back(static_cast<char>(std::tolower(static_cast<unsigned char>(ch))));
        pat.push_back('%');
        sqlite3_bind_text(g.stmt, 1, pat.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_bind_text(g.stmt, 2, pat.c_str(), -1, SQLITE_TRANSIENT);
    }
    while (sqlite3_step(g.stmt) == SQLITE_ROW) out.push_back(readUserRow(g.stmt, true));
    return out;
}

std::int64_t Database::countUsersByRole(const std::string& role) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(db_, "SELECT COUNT(*) FROM users WHERE role = ?;", -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare countUsersByRole");
    sqlite3_bind_text(g.stmt, 1, role.c_str(), -1, SQLITE_TRANSIENT);
    return sqlite3_step(g.stmt) == SQLITE_ROW ? sqlite3_column_int64(g.stmt, 0) : 0;
}

bool Database::updateUserProfile(std::int64_t userId, const std::string& fullName) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(db_,
                           "UPDATE users SET full_name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;",
                           -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare updateUserProfile");
    sqlite3_bind_text(g.stmt, 1, fullName.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_int64(g.stmt, 2, userId);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "updateUserProfile");
    return sqlite3_changes(db_) > 0;
}

bool Database::updateUserPasswordHash(std::int64_t userId, const std::string& newHash) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(
            db_, "UPDATE users SET password_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;",
            -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare updateUserPasswordHash");
    sqlite3_bind_text(g.stmt, 1, newHash.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_int64(g.stmt, 2, userId);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "updateUserPasswordHash");
    return sqlite3_changes(db_) > 0;
}

bool Database::updateUserStatus(std::int64_t userId, const std::string& status) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(db_,
                           "UPDATE users SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;",
                           -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare updateUserStatus");
    sqlite3_bind_text(g.stmt, 1, status.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_int64(g.stmt, 2, userId);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "updateUserStatus");
    return sqlite3_changes(db_) > 0;
}

void Database::touchUserLogin(std::int64_t userId) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(db_, "UPDATE users SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;",
                           -1, &g.stmt, nullptr) == SQLITE_OK) {
        sqlite3_bind_int64(g.stmt, 1, userId);
        sqlite3_step(g.stmt);
    }
}

std::int64_t Database::createSession(const SessionRecord& session) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "INSERT INTO sessions(user_id, token_hash, csrf_token, ip_address, user_agent, expires_at)"
        " VALUES(?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare createSession");
    sqlite3_bind_int64(g.stmt, 1, session.userId);
    sqlite3_bind_text(g.stmt, 2, session.tokenHash.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 3, session.csrfToken.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 4, session.ipAddress.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 5, session.userAgent.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 6, session.expiresAt.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert session");
    return sqlite3_last_insert_rowid(db_);
}

std::optional<SessionRecord> Database::findActiveSessionByTokenHash(const std::string& tokenHash) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "SELECT id, user_id, token_hash, csrf_token, ip_address, user_agent, expires_at, revoked_at, created_at"
        " FROM sessions WHERE token_hash = ? AND revoked_at = ''"
        " AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare findActiveSessionByTokenHash");
    sqlite3_bind_text(g.stmt, 1, tokenHash.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) == SQLITE_ROW) {
        SessionRecord s;
        s.id = sqlite3_column_int64(g.stmt, 0);
        s.userId = sqlite3_column_int64(g.stmt, 1);
        s.tokenHash = colText(g.stmt, 2);
        s.csrfToken = colText(g.stmt, 3);
        s.ipAddress = colText(g.stmt, 4);
        s.userAgent = colText(g.stmt, 5);
        s.expiresAt = colText(g.stmt, 6);
        s.revokedAt = colText(g.stmt, 7);
        s.createdAt = colText(g.stmt, 8);
        return s;
    }
    return std::nullopt;
}

void Database::revokeSessionByTokenHash(const std::string& tokenHash) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(db_,
                           "UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')"
                           " WHERE token_hash = ? AND revoked_at = '';",
                           -1, &g.stmt, nullptr) == SQLITE_OK) {
        sqlite3_bind_text(g.stmt, 1, tokenHash.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_step(g.stmt);
    }
}

void Database::revokeAllSessionsForUser(std::int64_t userId, const std::string& exceptTokenHash) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    std::string sql =
        "UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')"
        " WHERE user_id = ? AND revoked_at = ''";
    if (!exceptTokenHash.empty()) sql += " AND token_hash != ?";
    sql += ";";
    if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) == SQLITE_OK) {
        sqlite3_bind_int64(g.stmt, 1, userId);
        if (!exceptTokenHash.empty()) sqlite3_bind_text(g.stmt, 2, exceptTokenHash.c_str(), -1, SQLITE_TRANSIENT);
        sqlite3_step(g.stmt);
    }
}

std::int64_t Database::createPasswordResetToken(const PasswordResetRecord& rec) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "INSERT INTO password_reset_tokens(user_id, token_hash, expires_at) VALUES(?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare createPasswordResetToken");
    sqlite3_bind_int64(g.stmt, 1, rec.userId);
    sqlite3_bind_text(g.stmt, 2, rec.tokenHash.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 3, rec.expiresAt.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert password_reset_tokens");
    return sqlite3_last_insert_rowid(db_);
}

std::optional<PasswordResetRecord> Database::findValidPasswordResetByTokenHash(const std::string& tokenHash) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "SELECT id, user_id, token_hash, expires_at, used_at, created_at FROM password_reset_tokens"
        " WHERE token_hash = ? AND used_at = '' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare findValidPasswordResetByTokenHash");
    sqlite3_bind_text(g.stmt, 1, tokenHash.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) == SQLITE_ROW) {
        PasswordResetRecord r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.userId = sqlite3_column_int64(g.stmt, 1);
        r.tokenHash = colText(g.stmt, 2);
        r.expiresAt = colText(g.stmt, 3);
        r.usedAt = colText(g.stmt, 4);
        r.createdAt = colText(g.stmt, 5);
        return r;
    }
    return std::nullopt;
}

void Database::markPasswordResetUsed(std::int64_t resetId) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    if (sqlite3_prepare_v2(
            db_, "UPDATE password_reset_tokens SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;", -1,
            &g.stmt, nullptr) == SQLITE_OK) {
        sqlite3_bind_int64(g.stmt, 1, resetId);
        sqlite3_step(g.stmt);
    }
}

UserPreferencesRecord Database::getUserPreferences(std::int64_t userId) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    UserPreferencesRecord p;
    p.userId = userId;
    StmtGuard g;
    const char* sql =
        "SELECT favourite_labs_json, recent_experiments_json, updated_at FROM user_preferences WHERE user_id = ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK) return p;
    sqlite3_bind_int64(g.stmt, 1, userId);
    if (sqlite3_step(g.stmt) == SQLITE_ROW) {
        p.favouriteLabsJson = colText(g.stmt, 0);
        p.recentExperimentsJson = colText(g.stmt, 1);
        p.updatedAt = colText(g.stmt, 2);
    }
    return p;
}

void Database::upsertUserPreferences(const UserPreferencesRecord& prefs) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "INSERT INTO user_preferences(user_id, favourite_labs_json, recent_experiments_json, updated_at)"
        " VALUES(?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
        " ON CONFLICT(user_id) DO UPDATE SET"
        " favourite_labs_json = excluded.favourite_labs_json,"
        " recent_experiments_json = excluded.recent_experiments_json,"
        " updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now');";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare upsertUserPreferences");
    sqlite3_bind_int64(g.stmt, 1, prefs.userId);
    sqlite3_bind_text(g.stmt, 2, prefs.favouriteLabsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 3, prefs.recentExperimentsJson.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "upsertUserPreferences");
}

// ---- Platform Audit Logs, Feedback & Analytics -----------------------------
std::int64_t Database::savePlatformAuditLog(const PlatformAuditRecord& row) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "INSERT INTO platform_audit_logs(actor_user_id, target_user_id, action, resource_type, resource_id,"
        " ip_address, details_json) VALUES(?, ?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare savePlatformAuditLog");
    if (row.actorUserId) sqlite3_bind_int64(g.stmt, 1, *row.actorUserId);
    else sqlite3_bind_null(g.stmt, 1);
    if (row.targetUserId) sqlite3_bind_int64(g.stmt, 2, *row.targetUserId);
    else sqlite3_bind_null(g.stmt, 2);
    sqlite3_bind_text(g.stmt, 3, row.action.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 4, row.resourceType.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 5, row.resourceId.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 6, row.ipAddress.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 7, row.detailsJson.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert platform_audit_logs");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<PlatformAuditRecord> Database::listPlatformAuditLogs(std::size_t limit,
                                                                 const std::string& actionFilter) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<PlatformAuditRecord> out;
    StmtGuard g;
    std::string sql =
        "SELECT l.id, l.actor_user_id, l.target_user_id, COALESCE(ua.email, ''), COALESCE(ut.email, ''),"
        " l.action, l.resource_type, l.resource_id, l.ip_address, l.details_json, l.created_at"
        " FROM platform_audit_logs l"
        " LEFT JOIN users ua ON ua.id = l.actor_user_id"
        " LEFT JOIN users ut ON ut.id = l.target_user_id";
    if (!actionFilter.empty()) sql += " WHERE l.action = ?";
    sql += " ORDER BY l.id DESC LIMIT ?;";
    if (sqlite3_prepare_v2(db_, sql.c_str(), -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listPlatformAuditLogs");
    int idx = 1;
    if (!actionFilter.empty()) sqlite3_bind_text(g.stmt, idx++, actionFilter.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_int64(g.stmt, idx++, static_cast<sqlite3_int64>(limit));
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        PlatformAuditRecord r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.actorUserId = colOptI64(g.stmt, 1);
        r.targetUserId = colOptI64(g.stmt, 2);
        r.actorEmail = colText(g.stmt, 3);
        r.targetEmail = colText(g.stmt, 4);
        r.action = colText(g.stmt, 5);
        r.resourceType = colText(g.stmt, 6);
        r.resourceId = colText(g.stmt, 7);
        r.ipAddress = colText(g.stmt, 8);
        r.detailsJson = colText(g.stmt, 9);
        r.createdAt = colText(g.stmt, 10);
        out.push_back(std::move(r));
    }
    return out;
}

std::int64_t Database::saveFeedback(const FeedbackRecord& row) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "INSERT INTO user_feedback(user_id, category, domain, title, description, repro_json)"
        " VALUES(?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare saveFeedback");
    sqlite3_bind_int64(g.stmt, 1, row.userId);
    sqlite3_bind_text(g.stmt, 2, row.category.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 3, row.domain.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 4, row.title.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 5, row.description.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 6, row.reproJson.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert user_feedback");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<FeedbackRecord> Database::listFeedback(std::size_t limit) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<FeedbackRecord> out;
    StmtGuard g;
    const char* sql =
        "SELECT id, user_id, category, domain, title, description, repro_json, created_at"
        " FROM user_feedback ORDER BY id DESC LIMIT ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK) throw dbError(db_, "prepare listFeedback");
    sqlite3_bind_int64(g.stmt, 1, static_cast<sqlite3_int64>(limit));
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        FeedbackRecord r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.userId = sqlite3_column_int64(g.stmt, 1);
        r.category = colText(g.stmt, 2);
        r.domain = colText(g.stmt, 3);
        r.title = colText(g.stmt, 4);
        r.description = colText(g.stmt, 5);
        r.reproJson = colText(g.stmt, 6);
        r.createdAt = colText(g.stmt, 7);
        out.push_back(std::move(r));
    }
    return out;
}

PlatformAnalyticsSummary Database::getPlatformAnalyticsSummary() const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    PlatformAnalyticsSummary s;
    s.totalUsers = queryInt("SELECT COUNT(*) FROM users;");
    s.activeUsers = queryInt("SELECT COUNT(*) FROM users WHERE status = 'ACTIVE';");
    s.suspendedUsers = queryInt("SELECT COUNT(*) FROM users WHERE status = 'SUSPENDED';");
    s.totalExperiments = queryInt("SELECT COUNT(*) FROM experiments;");
    s.totalRuns = queryInt("SELECT COUNT(*) FROM experiment_runs;");
    s.completedExperiments = queryInt("SELECT COUNT(*) FROM experiments WHERE status = 'completed';");
    s.failedExperiments = queryInt("SELECT COUNT(*) FROM experiments WHERE status != 'completed';");
    s.auditEventCount = queryInt("SELECT COUNT(*) FROM platform_audit_logs;");
    s.securityDeniedCount = queryInt("SELECT COUNT(*) FROM security_audit_log WHERE allowed = 0;");
    s.databaseSizeBytes = queryInt("SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size();");

    StmtGuard g;
    if (sqlite3_prepare_v2(db_,
                           "SELECT domain, COUNT(*) AS cnt FROM experiments GROUP BY domain ORDER BY cnt DESC;",
                           -1, &g.stmt, nullptr) == SQLITE_OK) {
        while (sqlite3_step(g.stmt) == SQLITE_ROW) {
            s.domainUsage.push_back(DomainCount{colText(g.stmt, 0), sqlite3_column_int64(g.stmt, 1)});
        }
    }
    return s;
}

void Database::backupTo(const std::string& destPath) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    sqlite3* dst = nullptr;
    if (sqlite3_open_v2(destPath.c_str(), &dst, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nullptr) != SQLITE_OK) {
        const auto err = dbError(dst, "open backup destination '" + destPath + "'");
        if (dst) sqlite3_close(dst);
        throw err;
    }
    sqlite3_backup* b = sqlite3_backup_init(dst, "main", db_, "main");
    if (!b) {
        const auto err = dbError(dst, "sqlite3_backup_init");
        sqlite3_close(dst);
        throw err;
    }
    const int rc = sqlite3_backup_step(b, -1);
    sqlite3_backup_finish(b);
    if (rc != SQLITE_DONE) {
        const auto err = dbError(dst, "sqlite3_backup_step");
        sqlite3_close(dst);
        throw err;
    }
    sqlite3_close(dst);
}

// ---- P6 / P7 / P8 Persistence ----------------------------------------------
std::int64_t Database::saveMemoryExperiment(const MemoryExperimentRow& row) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "INSERT INTO memory_experiments(experiment_key, title, config_json, metrics_json, trace_json)"
        " VALUES(?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveMemoryExperiment");
    sqlite3_bind_text(g.stmt, 1, row.experimentKey.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 2, row.title.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 3, row.configJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 4, row.metricsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 5, row.traceJson.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert memory_experiments");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<MemoryExperimentRow> Database::listMemoryExperiments() const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<MemoryExperimentRow> out;
    StmtGuard g;
    const char* sql =
        "SELECT id, experiment_key, title, config_json, metrics_json, trace_json, created_at"
        " FROM memory_experiments ORDER BY id DESC;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listMemoryExperiments");
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        MemoryExperimentRow r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.experimentKey = colText(g.stmt, 1);
        r.title = colText(g.stmt, 2);
        r.configJson = colText(g.stmt, 3);
        r.metricsJson = colText(g.stmt, 4);
        r.traceJson = colText(g.stmt, 5);
        r.createdAt = colText(g.stmt, 6);
        out.push_back(std::move(r));
    }
    return out;
}

std::int64_t Database::saveMigrationSession(const MigrationSessionRow& row) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "INSERT INTO migration_sessions(vm_id, source_host_id, dest_host_id, state, config_json, metrics_json,"
        " iterations_json, timeline_json) VALUES(?, ?, ?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveMigrationSession");
    sqlite3_bind_int64(g.stmt, 1, static_cast<sqlite3_int64>(row.vmId));
    sqlite3_bind_int64(g.stmt, 2, static_cast<sqlite3_int64>(row.sourceHostId));
    sqlite3_bind_int64(g.stmt, 3, static_cast<sqlite3_int64>(row.destHostId));
    sqlite3_bind_text(g.stmt, 4, row.state.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 5, row.configJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 6, row.metricsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 7, row.iterationsJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 8, row.timelineJson.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert migration_sessions");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<MigrationSessionRow> Database::listMigrationSessions() const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<MigrationSessionRow> out;
    StmtGuard g;
    const char* sql =
        "SELECT id, vm_id, source_host_id, dest_host_id, state, config_json, metrics_json, iterations_json,"
        " timeline_json, created_at FROM migration_sessions ORDER BY id DESC;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listMigrationSessions");
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        MigrationSessionRow r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.vmId = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 1));
        r.sourceHostId = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 2));
        r.destHostId = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 3));
        r.state = colText(g.stmt, 4);
        r.configJson = colText(g.stmt, 5);
        r.metricsJson = colText(g.stmt, 6);
        r.iterationsJson = colText(g.stmt, 7);
        r.timelineJson = colText(g.stmt, 8);
        r.createdAt = colText(g.stmt, 9);
        out.push_back(std::move(r));
    }
    return out;
}

std::int64_t Database::saveSecurityPolicySnapshot(const std::string& policyJson, const std::string& quotasJson) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql = "INSERT INTO security_policies(policy_json, quotas_json) VALUES(?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveSecurityPolicySnapshot");
    sqlite3_bind_text(g.stmt, 1, policyJson.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 2, quotasJson.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert security_policies");
    return sqlite3_last_insert_rowid(db_);
}

std::int64_t Database::saveSecurityAuditEvent(const SecurityAuditRow& row) {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    StmtGuard g;
    const char* sql =
        "INSERT INTO security_audit_log(tick, time_us, event_type, severity, source_vm_id, target_vm_id,"
        " resource_type, action, allowed, reason) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?);";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare saveSecurityAuditEvent");
    sqlite3_bind_int64(g.stmt, 1, static_cast<sqlite3_int64>(row.tick));
    sqlite3_bind_int64(g.stmt, 2, static_cast<sqlite3_int64>(row.timeUs));
    sqlite3_bind_text(g.stmt, 3, row.eventType.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 4, row.severity.c_str(), -1, SQLITE_TRANSIENT);
    if (row.sourceVmId) sqlite3_bind_int64(g.stmt, 5, static_cast<sqlite3_int64>(*row.sourceVmId));
    else sqlite3_bind_null(g.stmt, 5);
    if (row.targetVmId) sqlite3_bind_int64(g.stmt, 6, static_cast<sqlite3_int64>(*row.targetVmId));
    else sqlite3_bind_null(g.stmt, 6);
    sqlite3_bind_text(g.stmt, 7, row.resourceType.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_text(g.stmt, 8, row.action.c_str(), -1, SQLITE_TRANSIENT);
    sqlite3_bind_int(g.stmt, 9, row.allowed ? 1 : 0);
    sqlite3_bind_text(g.stmt, 10, row.reason.c_str(), -1, SQLITE_TRANSIENT);
    if (sqlite3_step(g.stmt) != SQLITE_DONE) throw dbError(db_, "insert security_audit_log");
    return sqlite3_last_insert_rowid(db_);
}

std::vector<SecurityAuditRow> Database::listSecurityAuditEvents(std::size_t limit) const {
    std::lock_guard<std::recursive_mutex> lk(dbMutex_);
    std::vector<SecurityAuditRow> out;
    StmtGuard g;
    const char* sql =
        "SELECT id, tick, time_us, event_type, severity, source_vm_id, target_vm_id, resource_type, action, allowed,"
        " reason, created_at FROM security_audit_log ORDER BY id DESC LIMIT ?;";
    if (sqlite3_prepare_v2(db_, sql, -1, &g.stmt, nullptr) != SQLITE_OK)
        throw dbError(db_, "prepare listSecurityAuditEvents");
    sqlite3_bind_int64(g.stmt, 1, static_cast<sqlite3_int64>(limit));
    while (sqlite3_step(g.stmt) == SQLITE_ROW) {
        SecurityAuditRow r;
        r.id = sqlite3_column_int64(g.stmt, 0);
        r.tick = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 1));
        r.timeUs = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 2));
        r.eventType = colText(g.stmt, 3);
        r.severity = colText(g.stmt, 4);
        if (sqlite3_column_type(g.stmt, 5) != SQLITE_NULL)
            r.sourceVmId = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 5));
        if (sqlite3_column_type(g.stmt, 6) != SQLITE_NULL)
            r.targetVmId = static_cast<std::uint64_t>(sqlite3_column_int64(g.stmt, 6));
        r.resourceType = colText(g.stmt, 7);
        r.action = colText(g.stmt, 8);
        r.allowed = sqlite3_column_int(g.stmt, 9) != 0;
        r.reason = colText(g.stmt, 10);
        r.createdAt = colText(g.stmt, 11);
        out.push_back(std::move(r));
    }
    return out;
}

}  // namespace virtusim::persistence
