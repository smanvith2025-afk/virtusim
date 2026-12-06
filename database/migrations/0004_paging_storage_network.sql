-- VIRTUSIM schema v4
-- Adds summary audit/snapshot persistence tables for Domain 4 (Paging),
-- Domain 8 (Storage & I/O), and Domain 9 (Network Virtualization).

CREATE TABLE IF NOT EXISTS paging_snapshots (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    tick            INTEGER NOT NULL DEFAULT 0,
    algorithm       TEXT    NOT NULL,
    frame_count     INTEGER NOT NULL,
    page_size_kib   INTEGER NOT NULL,
    metrics_json    TEXT    NOT NULL DEFAULT '{}',
    frames_json     TEXT    NOT NULL DEFAULT '[]',
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_paging_snapshots_tick ON paging_snapshots(tick);

CREATE TABLE IF NOT EXISTS storage_io_snapshots (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    tick            INTEGER NOT NULL DEFAULT 0,
    pool_json       TEXT    NOT NULL DEFAULT '{}',
    disks_json      TEXT    NOT NULL DEFAULT '[]',
    metrics_json    TEXT    NOT NULL DEFAULT '{}',
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS network_topology_snapshots (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    tick            INTEGER NOT NULL DEFAULT 0,
    switches_json   TEXT    NOT NULL DEFAULT '[]',
    vnics_json      TEXT    NOT NULL DEFAULT '[]',
    metrics_json    TEXT    NOT NULL DEFAULT '{}',
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
