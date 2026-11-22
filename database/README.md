# /database

Versioned SQLite schema for VIRTUSIM.

* `migrations/NNNN_description.sql` — forward-only migrations, applied in numeric order.
* At build time CMake embeds every migration into the server binary
  (`EmbeddedMigrations.cpp`), so the executable never depends on its working directory.
* At startup `persistence::Database::migrate()` applies every migration whose version is
  greater than `MAX(version)` in the `schema_version` table, each inside its own transaction.

Rules:
1. Never edit a migration that has been released; add a new one.
2. Store experiment configs, meaningful events and snapshots only — never per-frame data.
