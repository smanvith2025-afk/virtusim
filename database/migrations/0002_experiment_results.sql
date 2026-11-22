-- VIRTUSIM schema v2
-- Extends experiments table with workload definitions, metrics, results, and completion status
-- for full experiment persistence and cross-algorithm comparison.

ALTER TABLE experiments ADD COLUMN workloads_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE experiments ADD COLUMN results_json   TEXT NOT NULL DEFAULT '{}';
ALTER TABLE experiments ADD COLUMN metrics_json   TEXT NOT NULL DEFAULT '{}';
ALTER TABLE experiments ADD COLUMN status         TEXT NOT NULL DEFAULT 'completed';
ALTER TABLE experiments ADD COLUMN digest         TEXT NOT NULL DEFAULT '';
