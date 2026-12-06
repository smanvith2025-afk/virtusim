# VIRTUSIM — REST & WebSocket API Reference (Protocol v1)

Base URL: `http://127.0.0.1:18080`
All responses include `"Content-Type": "application/json"` and `"Cache-Control": "no-store"`.
All measurements are **simulated** and produced by the deterministic C++17 engine.

---

## 1. Error Envelope

Every failed request returns an appropriate HTTP status (`400`, `404`, `409`, `500`) and:
```json
{
  "error": {
    "code": "INVALID_ARGUMENT | NOT_FOUND | CAPACITY_EXCEEDED | INVALID_STATE | INVALID_JSON | INVALID_QUERY | ROUTE_NOT_FOUND",
    "message": "Human-readable explanation"
  }
}
```
Unknown fields in request JSON bodies are rejected with `400 INVALID_ARGUMENT`.

---

## 2. REST Endpoints

### `GET /api/v1/health`
Returns server status, simulation disclaimer, SQLite schema version (`4`), and the module capability registry.

### `GET /api/v1/state`
Returns the complete `Snapshot` object including `clock`, `run`, `config` (with `schedulerConfig`), `hosts`, `vms`, `workloads`, `contextSwitches`, `timeline`, `metrics`, `cpuVirt`, `memory`, `paging`, `migration`, `storage`, `network`, and `security`.

### `GET /api/v1/events?since=<seq>&limit=<n>`
Returns events in the current epoch with `seq > since` (up to `limit`, max `5000`), plus `gap: true` if `since + 1 < oldestRetainedSeq`.

### `GET /api/v1/timeline`
Returns `{ "simulated": true, "tick": <tick>, "timeUs": <timeUs>, "timeline": [<CoreTimelineSegment>...], "contextSwitches": [<ContextSwitchRecord>...] }`.

### `GET /api/v1/metrics`
Returns the authoritative `SimulationMetrics` object (`totalUtilizationPct`, `avgWaitingTicks`, `avgWaitingTimeMs`, `avgTurnaroundTicks`, `avgTurnaroundTimeMs`, `avgResponseTicks`, `avgResponseTimeMs`, `throughputPerSec`, `jainFairnessIndex`, `totalContextSwitches`, `totalPreemptions`, `totalVcpuMigrations`, `hosts`, `cores`, `vcpus`).

### `POST /api/v1/hosts`
Provisions a simulated physical host (`cores` defaults to `4`, range `1..4`):
```json
{ "name": "host-a", "ramMiB": 16384, "cores": 4 }
```
Response (`201 Created`): `{ "host": {...}, "state": <Snapshot> }`

### `POST /api/v1/vms`
Creates a virtual machine on a target host:
```json
{
  "name": "web-01",
  "hostId": 1,
  "vcpus": 2,
  "ramMiB": 2048,
  "priority": 2,
  "weight": 100,
  "startImmediately": true
}
```
Response (`201 Created`): `{ "vm": {...}, "state": <Snapshot> }`

### `POST /api/v1/vms/:id/lifecycle`
Transitions a VM's lifecycle state (`start`, `pause`, `resume`, `stop`):
```json
{ "action": "pause" }
```
Response (`200 OK`): `{ "vm": {...}, "state": <Snapshot> }`

### `DELETE /api/v1/vms/:id`
Deletes a paused/stopped/created VM and reclaims its allocated RAM on the host (`409 INVALID_STATE` if the VM is currently `running`).
Response (`200 OK`): `{ "deletedVmId": 1, "state": <Snapshot> }`

### `POST /api/v1/vms/:id/vcpus`
Dynamically adds a vCPU to an existing VM (up to `maxVcpusPerVm = 4`):
```json
{ "priority": 3, "weight": 150 }
```
Response (`201 Created`): `{ "vcpu": {...}, "state": <Snapshot> }`

### `POST /api/v1/vcpus/:id/config`
Updates a vCPU's scheduling priority, proportional-share weight, or physical core affinity list:
```json
{ "priority": 1, "weight": 200, "affinityCores": [1, 2] }
```
Response (`200 OK`): `{ "vcpu": {...}, "state": <Snapshot> }`

### `POST /api/v1/workloads`
Creates a manual CPU workload (`burstTicks`, `arrivalTick`, `targetVcpuId`, `priority`, and `weight` are optional; omitting `burstTicks` draws deterministically from the seeded RNG):
```json
{ "vmId": 1, "targetVcpuId": 1, "name": "compile", "burstTicks": 4, "arrivalTick": 0, "priority": 2, "weight": 100 }
```
Response (`201 Created`): `{ "workload": {...}, "state": <Snapshot> }`

### `POST /api/v1/workloads/generate`
Generates a deterministic batch of workloads using the engine's seeded PRNG:
```json
{
  "vmId": 1,
  "count": 6,
  "minBurstTicks": 3,
  "maxBurstTicks": 10,
  "arrivalSpreadTicks": 5,
  "minPriority": 1,
  "maxPriority": 10,
  "prefix": "batch"
}
```
Response (`201 Created`): `{ "workloads": [...], "state": <Snapshot> }`

### `POST /api/v1/scheduler/config`
Selects and configures the active CPU scheduling algorithm (`FCFS`, `RoundRobin`, `Priority`, `SJF`, `WeightedFair`):
```json
{
  "algorithm": "RoundRobin",
  "quantumTicks": 3,
  "preemptive": true,
  "higherNumberHigherPriority": false,
  "contextSwitchOverheadTicks": 1
}
```
Response (`200 OK`): `{ "schedulerConfig": {...}, "state": <Snapshot> }`

### `POST /api/v1/simulation/step`
Advances the deterministic logical clock by `ticks` (`1..10000`):
```json
{ "ticks": 1 }
```
Response (`200 OK`): `{ "step": { "fromTick": 0, "toTick": 1, "firstSeq": 5, "lastSeq": 9 }, "state": <Snapshot> }`

### `POST /api/v1/simulation/control`
Controls simulation lifecycle state (`start`, `pause`, `resume`, `stop`):
```json
{ "action": "start" }
```
Response (`200 OK`): `{ "runState": "running", "state": <Snapshot> }`

### `POST /api/v1/simulation/reset`
Resets the engine, increments `epoch`, clears entities, and optionally updates `seed` and `timestepUs`:
```json
{ "seed": 42, "timestepUs": 1000 }
```
Response (`200 OK`): `{ "state": <Snapshot> }`

### `POST /api/v1/simulation/preset`
Loads a ready-to-run laboratory topology (`default-lab`, `contention-lab`, or `single-host-contention`):
```json
{ "preset": "default-lab", "seed": 42 }
```
Response (`200 OK`): `{ "preset": "default-lab", "state": <Snapshot> }`

### `GET /api/v1/experiments` / `POST /api/v1/experiments` / `GET /api/v1/experiments/:id` / `DELETE /api/v1/experiments/:id`
Lists, saves, loads, and deletes SQLite-persisted experiment runs.

### `POST /api/v1/experiments/compare`
Runs all five scheduling algorithms (`FCFS`, `RoundRobin`, `Priority`, `SJF`, `WeightedFair`) deterministically against the same seed, topology, and workload set, optionally saving each run to SQLite:
```json
{
  "ticks": 40,
  "quantumTicks": 3,
  "contextSwitchOverheadTicks": 0,
  "preemptivePriority": true,
  "saveToDb": true,
  "namePrefix": "cmp"
}
```
Response (`200 OK`): `{ "simulated": true, "seed": 42, "ticks": 40, "usedLiveTopology": true, "runs": [<ComparisonRun>...] }`

---

## 3. P6 — Memory Virtualization REST API

All addresses are simulated. Hardware EPT / NPT (SLAT) and Guest Page Tables are fully modeled.

### `GET /api/v1/memory/state`
Returns the complete memory virtualization state: architecture parameters (`pageSizeBytes`, `pageTableLevels`, `tlbCapacity`, `tlbHitLatencyNs`, `pageWalkLevelLatencyNs`, `pageFaultPenaltyNs`), TLB slot state with LRU order and hit counters, per-VM multi-level guest page tables and EPT mappings, and cumulative performance metrics.

### `POST /api/v1/memory/config`
Updates simulated memory architecture parameters:
```json
{
  "pageSizeBytes": 4096,
  "pageTableLevels": 2,
  "tlbCapacity": 8,
  "tlbHitLatencyNs": 2,
  "pageWalkLevelLatencyNs": 18,
  "pageFaultPenaltyNs": 250,
  "autoAllocateOnFault": false
}
```
Response (`200 OK`): `{ "config": {...}, "memory": <MemoryState>, "state": <Snapshot> }`

### `POST /api/v1/memory/map`
Configures a guest page table entry or hypervisor EPT frame mapping:
```json
{
  "vmId": 1,
  "vpn": 10,
  "gpfn": 26,
  "hpfn": 276,
  "read": true,
  "write": true,
  "execute": false,
  "valid": true
}
```
Response (`200 OK`): `{ "entry": {...}, "memory": <MemoryState>, "state": <Snapshot> }`

### `POST /api/v1/memory/translate`
Performs an interactive two-dimensional translation (GVA → GPA → HPA):
```json
{
  "vmId": 1,
  "gva": 40960,
  "write": false,
  "execute": false
}
```
Response (`200 OK`):
```json
{
  "result": {
    "gva": 40960,
    "vpn": 10,
    "offset": 0,
    "tlbHit": false,
    "tlbSlot": 2,
    "pageWalkLevels": 2,
    "gpa": 106496,
    "gpfn": 26,
    "hpa": 1130496,
    "hpfn": 276,
    "pageFault": false,
    "eptViolation": false,
    "latencyNs": 38,
    "permissions": "RW-",
    "dirtySet": false,
    "accessedSet": true
  },
  "memory": <MemoryState>,
  "state": <Snapshot>
}
```

### `POST /api/v1/memory/tlb/flush`
Flushes the simulated TLB cache (all entries or scoped to a specific VM ID):
```json
{ "vmId": 1 }
```
Response (`200 OK`): `{ "flushedSlots": 8, "memory": <MemoryState>, "state": <Snapshot> }`

### `POST /api/v1/memory/experiment`
Executes one of the 7 built-in deterministic memory experiments (`basic_translation`, `tlb_hit_vs_miss`, `lru_replacement`, `page_table_traversal`, `page_fault_invalid`, `access_patterns`, `tlb_capacity_comparison`):
```json
{ "experimentId": "tlb_hit_vs_miss", "saveToDb": true }
```
Response (`200 OK`): `{ "report": <MemoryExperimentReport>, "memory": <MemoryState>, "state": <Snapshot> }`

---

## 4. P7 — Live VM Migration REST API

Simulates iterative pre-copy, dirty rate generation, stop-and-copy convergence, state transfer, and target host activation.

### `GET /api/v1/migration/state`
Returns the active migration session, phase (`IDLE`, `PREPARING`, `COPYING_MEMORY`, `ITERATIVE_PRECOPY`, `STOP_AND_COPY`, `TRANSFERRING_STATE`, `ACTIVATING_DESTINATION`, `COMPLETED`, `FAILED`, `CANCELLED`), pre-copy round history, bandwidth metrics, remaining dirty RAM, and previous migration history from SQLite.

### `POST /api/v1/migration/start`
Configures and launches a live VM migration session:
```json
{
  "vmId": 1,
  "sourceHostId": 1,
  "destHostId": 2,
  "vmMemoryMiB": 1024,
  "bandwidthMiBPerSec": 512,
  "dirtyPageRateMiBPerSec": 96,
  "pageSizeBytes": 4096,
  "maxPrecopyIterations": 5,
  "stopAndCopyThresholdMiB": 32,
  "stopAndCopyOverheadMs": 15,
  "timeoutMs": 60000,
  "failureInjection": "none",
  "runToCompletion": false,
  "saveToDb": true
}
```
Response (`200 OK`): `{ "session": <MigrationSession>, "migration": <MigrationStatePayload>, "state": <Snapshot> }`

### `POST /api/v1/migration/step`
Steps the migration state machine forward by `steps` ticks or phases:
```json
{ "steps": 1 }
```
Response (`200 OK`): `{ "session": <MigrationSession>, "migration": <MigrationStatePayload>, "state": <Snapshot> }`

### `POST /api/v1/migration/control`
Controls the active migration session (`pause`, `resume`, `cancel`, `reset`):
```json
{ "action": "pause" }
```
Response (`200 OK`): `{ "session": <MigrationSession>, "migration": <MigrationStatePayload>, "state": <Snapshot> }`

---

## 5. P8 — Virtualization Security Center REST API

Enforces SLAT/EPT hardware isolation boundaries, validates resource quotas, inspects hypercalls, and records audit trails.

### `GET /api/v1/security/state`
Returns active VM isolation domains, per-VM and default resource quotas, the hypervisor security policy flags, security metrics, and recent audit log events.

### `POST /api/v1/security/policy`
Updates hypervisor security policy enforcement flags:
```json
{
  "enforceMemoryIsolation": true,
  "enforceCpuQuotas": true,
  "enforceMemoryQuotas": true,
  "enforceVcpuQuotas": true,
  "enforceWorkloadQuotas": true,
  "strictZeroTrustHypercalls": true,
  "auditPermittedAccesses": true
}
```
Response (`200 OK`): `{ "policy": {...}, "security": <SecurityStatePayload>, "state": <Snapshot> }`

### `POST /api/v1/security/quota`
Configures resource limits for a VM or global defaults (`vmId = 0`):
```json
{
  "vmId": 1,
  "maxVcpus": 4,
  "maxRamMiB": 4096,
  "maxCpuSharePct": 80.0,
  "maxActiveWorkloads": 16
}
```
Response (`200 OK`): `{ "quota": {...}, "security": <SecurityStatePayload>, "state": <Snapshot> }`

### `POST /api/v1/security/access`
Simulates and evaluates an access request or intrusion probe:
```json
{
  "sourceVmId": 1,
  "targetVmId": 2,
  "resourceType": "MEMORY",
  "requestedValue": 520,
  "operation": "READ_CROSS_VM"
}
```
Response (`200 OK`):
```json
{
  "result": {
    "allowed": false,
    "eventType": "SECURITY_VIOLATION",
    "severity": "CRITICAL",
    "reason": "Hardware EPT isolation boundary violation: VM 1 attempted cross-VM memory access into VM 2 (Domain #102) frame 0x0208",
    "auditRecord": { ... }
  },
  "security": <SecurityStatePayload>,
  "state": <Snapshot>
}
```

### `POST /api/v1/security/experiment`
Executes one of the 7 built-in security experiments (`normal_isolated`, `cross_vm_memory_attempt`, `cpu_quota_exceeded`, `memory_quota_exceeded`, `invalid_resource_allocation`, `policy_modification`, `security_audit_review`):
```json
{ "experimentId": "cross_vm_memory_attempt", "saveToDb": true }
```
Response (`200 OK`): `{ "report": <SecurityExperimentReport>, "security": <SecurityStatePayload>, "state": <Snapshot> }`

### `GET /api/v1/security/audit`
Returns the persistent hypervisor security audit trail and violation metrics.

---

## 5B. Additional Phase 3–6 Domain Endpoints

### CPU, VM Lifecycle Extensions & Workloads
* `POST /api/v1/cpu/hypervisor` — Configure `hypervisorType` (`type1` | `type2`), CPU `mode` (`trap_and_emulate` | `binary_translation` | `hardware_assisted`), and optional simulated trap `instruction`.
* `POST /api/v1/cores/:id/toggle` — Toggle a physical core online/disabled.
* `POST /api/v1/vms/:id/snapshot` / `/restore` / `/clone` / `/resize` — Capture/restore VM snapshots, CoW-clone VMs (links CoW pages in `PagingManager`), and dynamically resize VM RAM (validated against `SecurityManager` `RAM_QUOTA`).
* `POST /api/v1/workloads/:id/block` — Block/unblock workload I/O state (`ioWaitTicksRemaining`); blocked workloads cleanly yield their physical core.

### Paging & Frame Management (`/api/v1/paging/*`)
* `GET /api/v1/paging/state`
* `POST /api/v1/paging/config` — Configure replacement `algorithm` (`FIFO` | `LRU` | `OPT` | `CLOCK`), `frameCount`, `pageSizeKiB`, `workingSetWindow`, or `reset`.
* `POST /api/v1/paging/access` & `POST /api/v1/paging/trace` — Simulate single page access or VPN reference sequence.
* `POST /api/v1/paging/compare` — Compare `FIFO`, `LRU`, `OPT`, and `CLOCK` on identical reference traces.
* `POST /api/v1/paging/balloon` & `/quota` & `/ksm` — Adjust guest memory ballooning, configure per-VM frame caps, and run KSM duplicate-page deduplication scans.

### Migration Extensions (`/api/v1/migration/*`)
* `GET /api/v1/migration/recommend?vmId=<id>` — Rank eligible destination hosts by free RAM, free physical cores, and CPU headroom.
* `POST /api/v1/migration/start` — Accepts `mode`: `"COLD" | "WARM" | "LIVE_PRECOPY" | "POST_COPY"`. Destination activation automatically updates `SecurityManager` boundary `hostId`, shoots down migrated VM TLB entries, and re-anchors `StorageManager`/`NetworkManager` VM host bindings.

### Storage & I/O (`/api/v1/storage/*`)
* `GET /api/v1/storage/state`, `POST /api/v1/storage/pool`, `POST /api/v1/storage/disks`, `POST /api/v1/storage/disks/:id/backend`, `POST /api/v1/storage/io`, `POST /api/v1/storage/snapshots`.

### Virtual Networking (`/api/v1/network/*`)
* `GET /api/v1/network/state`, `POST /api/v1/network/switches`, `POST /api/v1/network/switches/:id/config`, `DELETE /api/v1/network/switches/:id`, `POST /api/v1/network/vnics`, `POST /api/v1/network/vnics/:id`, `POST /api/v1/network/packets`.

---

## 6. WebSocket Protocol (`ws://127.0.0.1:8080/ws`)

### Server -> Client Frames
* `{"type": "hello", "protocol": 1, "simulated": true, "version": "0.2.0-slice"}`
* `{"type": "snapshot", "state": <Snapshot>}`
* `{"type": "event", "event": <SimEvent>}`
* `{"type": "pong", "nonce": <any>, "tick": <number>}`
* `{"type": "error", "error": {"code": "...", "message": "..."}}`

### Client -> Server Frames
* `{"type": "resync"}` -> replies with a full `snapshot` frame.
* `{"type": "ping", "nonce": 1}` -> replies with a `pong` frame.
