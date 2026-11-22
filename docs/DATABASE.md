# VIRTUSIM Database Schema Reference (SQLite v3)

VIRTUSIM uses an embedded SQLite database (`virtusim.db`) for persisting host configurations, VM metadata, experiment runs, memory experiments, migration histories, and security audit logs.

Database schema version: **3** (3 migrations applied).

---

## 1. Migration History

### Migration 0001: Initial Schema (`0001_initial_schema.sql`)
* `schema_version`: Tracks migration history and timestamps.
* `hosts`: Physical host configurations (`id`, `name`, `ram_mib`, `cores`, `created_at`).
* `vms`: Virtual machines (`id`, `name`, `host_id`, `vcpus`, `ram_mib`, `priority`, `weight`, `state`).
* `vcpus`: Virtual CPUs mapped to VMs with scheduling weights and CPU affinities.

### Migration 0002: Experiments and Replay (`0002_experiments.sql`)
* `experiments`: Saved simulation experiment runs (`id`, `name`, `scheduler`, `seed`, `ticks`, `metrics_json`, `created_at`).
* `experiment_runs`: Multi-algorithm comparison runs (`id`, `experiment_id`, `algorithm`, `metrics_json`).

### Migration 0003: Memory, Migration & Security (`0003_memory_migration_security.sql`)
* `memory_experiments`:
  * `id`: INTEGER PRIMARY KEY AUTOINCREMENT
  * `experiment_id`: TEXT NOT NULL
  * `name`: TEXT NOT NULL
  * `page_size_bytes`: INTEGER NOT NULL
  * `page_table_levels`: INTEGER NOT NULL
  * `tlb_capacity`: INTEGER NOT NULL
  * `total_accesses`: INTEGER NOT NULL
  * `tlb_hits`: INTEGER NOT NULL
  * `tlb_misses`: INTEGER NOT NULL
  * `tlb_hit_ratio`: REAL NOT NULL
  * `page_table_walks`: INTEGER NOT NULL
  * `page_faults`: INTEGER NOT NULL
  * `ept_violations`: INTEGER NOT NULL
  * `average_latency_ns`: REAL NOT NULL
  * `passed`: INTEGER NOT NULL
  * `report_json`: TEXT NOT NULL
  * `created_at`: TEXT NOT NULL DEFAULT (datetime('now'))
* `migration_sessions`:
  * `id`: INTEGER PRIMARY KEY AUTOINCREMENT
  * `vm_id`: INTEGER NOT NULL
  * `source_host_id`: INTEGER NOT NULL
  * `dest_host_id`: INTEGER NOT NULL
  * `state`: TEXT NOT NULL
  * `vm_memory_mib`: INTEGER NOT NULL
  * `total_transferred_mib`: REAL NOT NULL
  * `downtime_ms`: REAL NOT NULL
  * `total_duration_ms`: REAL NOT NULL
  * `precopy_iterations`: INTEGER NOT NULL
  * `status_detail`: TEXT
  * `metrics_json`: TEXT NOT NULL
  * `started_at`: TEXT NOT NULL DEFAULT (datetime('now'))
  * `completed_at`: TEXT
* `security_policies`:
  * `id`: INTEGER PRIMARY KEY CHECK (id = 1)
  * `enforce_memory_isolation`: INTEGER NOT NULL DEFAULT 1
  * `enforce_cpu_quotas`: INTEGER NOT NULL DEFAULT 1
  * `enforce_memory_quotas`: INTEGER NOT NULL DEFAULT 1
  * `enforce_vcpu_quotas`: INTEGER NOT NULL DEFAULT 1
  * `enforce_workload_quotas`: INTEGER NOT NULL DEFAULT 1
  * `strict_zero_trust_hypercalls`: INTEGER NOT NULL DEFAULT 1
  * `audit_permitted_accesses`: INTEGER NOT NULL DEFAULT 1
  * `updated_at`: TEXT NOT NULL DEFAULT (datetime('now'))
* `security_audit_log`:
  * `id`: INTEGER PRIMARY KEY AUTOINCREMENT
  * `tick`: INTEGER NOT NULL
  * `time_us`: INTEGER NOT NULL
  * `event_type`: TEXT NOT NULL
  * `severity`: TEXT NOT NULL
  * `source_vm_id`: INTEGER NOT NULL
  * `target_vm_id`: INTEGER
  * `resource_type`: TEXT NOT NULL
  * `action`: TEXT NOT NULL
  * `allowed`: INTEGER NOT NULL
  * `reason`: TEXT NOT NULL
  * `created_at`: TEXT NOT NULL DEFAULT (datetime('now'))

---

## 2. Integrity & Invariants

* **Foreign Keys**: Enabled on all connections (`PRAGMA foreign_keys = ON;`).
* **Atomic Transactions**: Migration steps, database saves, and experiment comparisons run inside explicit `BEGIN TRANSACTION ... COMMIT` blocks with rollback protection.
* **Deterministic Replay**: Experiments store exact seeds and config parameters enabling bit-for-bit replay in the C++ simulation core.
