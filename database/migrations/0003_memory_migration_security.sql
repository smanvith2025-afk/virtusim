-- VIRTUSIM schema v3
-- Adds persistence tables for P6 (Memory Virtualization experiments & metrics),
-- P7 (Live VM Migration sessions & metrics), and P8 (Security policies & audit logs).

CREATE TABLE IF NOT EXISTS memory_experiments (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    experiment_key  TEXT    NOT NULL,
    title           TEXT    NOT NULL,
    config_json     TEXT    NOT NULL DEFAULT '{}',
    metrics_json    TEXT    NOT NULL DEFAULT '{}',
    trace_json      TEXT    NOT NULL DEFAULT '[]',
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_memory_experiments_key ON memory_experiments(experiment_key);

CREATE TABLE IF NOT EXISTS migration_sessions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    vm_id           INTEGER NOT NULL,
    source_host_id  INTEGER NOT NULL,
    dest_host_id    INTEGER NOT NULL,
    state           TEXT    NOT NULL,
    config_json     TEXT    NOT NULL DEFAULT '{}',
    metrics_json    TEXT    NOT NULL DEFAULT '{}',
    iterations_json TEXT    NOT NULL DEFAULT '[]',
    timeline_json   TEXT    NOT NULL DEFAULT '[]',
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_migration_sessions_vm ON migration_sessions(vm_id);

CREATE TABLE IF NOT EXISTS security_policies (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    policy_json     TEXT    NOT NULL DEFAULT '{}',
    quotas_json     TEXT    NOT NULL DEFAULT '[]',
    updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS security_audit_log (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    tick            INTEGER NOT NULL DEFAULT 0,
    time_us         INTEGER NOT NULL DEFAULT 0,
    event_type      TEXT    NOT NULL,
    severity        TEXT    NOT NULL,
    source_vm_id    INTEGER,
    target_vm_id    INTEGER,
    resource_type   TEXT    NOT NULL,
    action          TEXT    NOT NULL,
    allowed         INTEGER NOT NULL DEFAULT 1,
    reason          TEXT    NOT NULL,
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_security_audit_tick ON security_audit_log(tick);
