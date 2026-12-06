-- VIRTUSIM schema v6
-- Extends experiments with multi-user ownership, descriptions, laboratory domains,
-- simulation engine versioning, non-destructive experiment runs, configuration versions,
-- and bounded/indexed run events.

ALTER TABLE experiments ADD COLUMN owner_user_id  INTEGER REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE experiments ADD COLUMN description    TEXT    NOT NULL DEFAULT '';
ALTER TABLE experiments ADD COLUMN domain         TEXT    NOT NULL DEFAULT 'scheduler';
ALTER TABLE experiments ADD COLUMN engine_version TEXT    NOT NULL DEFAULT '0.3.0-multiuser';
ALTER TABLE experiments ADD COLUMN version_number INTEGER NOT NULL DEFAULT 1;
ALTER TABLE experiments ADD COLUMN executed_at    TEXT    NOT NULL DEFAULT '';
ALTER TABLE experiments ADD COLUMN updated_at     TEXT    NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_experiments_owner_created ON experiments(owner_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_experiments_domain_status ON experiments(domain, status);

CREATE TABLE IF NOT EXISTS experiment_runs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    experiment_id   INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
    owner_user_id   INTEGER REFERENCES users(id) ON DELETE CASCADE,
    run_number      INTEGER NOT NULL,
    engine_version  TEXT    NOT NULL,
    seed            INTEGER NOT NULL,
    algorithm       TEXT    NOT NULL,
    config_json     TEXT    NOT NULL DEFAULT '{}',
    workloads_json  TEXT    NOT NULL DEFAULT '[]',
    metrics_json    TEXT    NOT NULL DEFAULT '{}',
    results_json    TEXT    NOT NULL DEFAULT '{}',
    status          TEXT    NOT NULL DEFAULT 'completed',
    digest          TEXT    NOT NULL DEFAULT '',
    started_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    completed_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (experiment_id, run_number)
);
CREATE INDEX IF NOT EXISTS idx_exp_runs_owner_completed ON experiment_runs(owner_user_id, completed_at);

CREATE TABLE IF NOT EXISTS experiment_versions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    experiment_id   INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
    owner_user_id   INTEGER REFERENCES users(id) ON DELETE CASCADE,
    version_number  INTEGER NOT NULL,
    config_json     TEXT    NOT NULL DEFAULT '{}',
    workloads_json  TEXT    NOT NULL DEFAULT '[]',
    notes           TEXT    NOT NULL DEFAULT '',
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (experiment_id, version_number)
);

CREATE TABLE IF NOT EXISTS experiment_run_events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id          INTEGER NOT NULL REFERENCES experiment_runs(id) ON DELETE CASCADE,
    seq             INTEGER NOT NULL,
    tick            INTEGER NOT NULL,
    time_us         INTEGER NOT NULL,
    type            TEXT    NOT NULL,
    payload_json    TEXT    NOT NULL DEFAULT '{}',
    UNIQUE (run_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_run_events_run_tick ON experiment_run_events(run_id, tick);
