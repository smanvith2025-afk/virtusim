-- VIRTUSIM schema v1
-- Stores experiment configurations, meaningful (non per-frame) events and state snapshots.
-- Writers for experiments/events/snapshots are delivered in milestone P8; v1 establishes
-- the versioned schema and migration mechanism.

CREATE TABLE IF NOT EXISTS experiments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT    NOT NULL,
    seed          INTEGER NOT NULL,
    scheduler     TEXT    NOT NULL,
    timestep_us   INTEGER NOT NULL DEFAULT 1000,
    config_json   TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS events (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    experiment_id  INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
    epoch          INTEGER NOT NULL,
    seq            INTEGER NOT NULL,
    tick           INTEGER NOT NULL,
    time_us        INTEGER NOT NULL,
    type           TEXT    NOT NULL,
    payload_json   TEXT    NOT NULL,
    UNIQUE (experiment_id, epoch, seq)
);
CREATE INDEX IF NOT EXISTS idx_events_experiment_tick ON events(experiment_id, tick);

CREATE TABLE IF NOT EXISTS snapshots (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    experiment_id  INTEGER NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
    tick           INTEGER NOT NULL,
    digest         TEXT    NOT NULL,
    state_json     TEXT    NOT NULL,
    created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_snapshots_experiment_tick ON snapshots(experiment_id, tick);
