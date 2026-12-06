# VIRTUSIM — Virtualization Intelligence and Resource Simulation System

VIRTUSIM (`0.3.0-multiuser`) is a deterministic C++17 virtualization simulation platform paired with an interactive React/TypeScript/Three.js engineering laboratory, persistent multi-user SQLite storage (`WAL` mode behind an `IRepository` abstraction), Argon2id authentication (`libsodium`), isolated per-user simulation and WebSocket sessions, and a Super Admin governance console.

---

## 1. Core Architecture

- **Deterministic C++17 Engine (`backend/core/`, `backend/simulation/`, `backend/memory/`):**
  - Covers **11 interactive virtualization domains**: Command Center (`SimulationEngine`), Host & 3D CPU Explorer (`HostManager`), VM & Workload Manager (`Hypervisor`), CPU Scheduling (`FCFS`, `RoundRobin`, `Priority`, `SJF`, `SRTF`, `WeightedFair`), Memory & 2D EPT/MMU Virtualization, Paging & Frame Reclamation (`FIFO`, `LRU`, `OPT`, `CLOCK`, Ballooning, KSM), Live VM Migration (`COLD`, `WARM`, `LIVE_PRECOPY`, `POST_COPY`), Storage & I/O Virtualization (`RAW`/`QCOW2`, Thin/Thick Pools, Snapshots), Virtual Networking (`vSwitch`, `vNIC`, 802.1Q VLAN isolation, SR-IOV), Security & Isolation Boundaries, and Analytics / Benchmark Experiments.
- **Multi-User Persistence (`backend/persistence/`, `database/migrations/0001`–`0006`):**
  - Embedded SQLite `3.46.1` configured with `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, `PRAGMA busy_timeout = 5000`, thread-safe recursive locking, `sqlite3_backup_*` online snapshots, and `IRepository` decoupling for future PostgreSQL migration.
  - Supports user accounts, sessions, password resets, saved user preferences (`favouriteLabs`, `recentExperiments`), non-destructive `experiment_runs`, `experiment_versions`, `experiment_run_events`, `platform_audit_logs`, and `user_feedback`.
- **Authentication, Security & Isolation (`backend/auth/`, `backend/api/`):**
  - `libsodium` Argon2id password hashing + 32-byte CSPRNG tokens hashed with SHA-256 before persistence + constant-time CSRF (`X-CSRF-Token`) comparison (`sodium_memcmp`).
  - `HttpOnly; SameSite=Lax` cookies (`virtusim_session`, optional `Secure` flag for HTTPS), sliding-window per-IP/account `RateLimiter` (`429 RATE_LIMITED`), strict cross-user experiment ownership checks (`403 FORBIDDEN`), and per-user `SessionEngineRegistry` isolating simulation state and Crow `.onaccept()` WebSocket broadcasts.
- **Frontend Web Application (`frontend/src/`):**
  - Preserves the Main Hub Command Center, all 11 laboratories, 3D scenes, and animations while adding `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/profile`, personal `/dashboard` (stats, favourites, experiment search, Reopen, Duplicate, Delete), version/run inspection in `/labs/experiments`, and the restricted `/admin` Super Admin Console.

---

## 2. Quick Start (Local Development)

### Prerequisites
- C++17 toolchain (`g++`/`clang++` or MSVC), `cmake`, `ninja`, and `libsodium-dev` (tested on Ubuntu 22.04 WSL2)
- Node.js `>= 20` & `npm`

### Build Backend & Run C++ Test Suite
```bash
cmake -S . -B build -G Ninja
cmake --build build -j
ctest --test-dir build --output-on-failure
```

### Bootstrap Super Admin & Start Backend (Auth-Required Production Default)
Set strong Super Admin credentials via environment variables (no hardcoded passwords exist in source):
```bash
export VIRTUSIM_BOOTSTRAP_ADMIN_NAME="Platform Super Admin"
export VIRTUSIM_BOOTSTRAP_ADMIN_EMAIL="admin@virtusim.local"
export VIRTUSIM_BOOTSTRAP_ADMIN_PASSWORD="YourStrongPasswordHere!"
# Optional for local UI password-reset testing without SMTP:
export VIRTUSIM_DEV_RESET_PREVIEW=1

./build/backend/virtusim_server --bind 127.0.0.1 --port 18080 --db virtusim.db --bootstrap-admin
```
For local single-user regression testing without login (restricted strictly to loopback `127.0.0.1` / `::1`), pass `--allow-anonymous-local`.

### Start Frontend Dev Server
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`. Sign in via `/login`, create an account via `/signup`, or manage the platform via `/admin` (Super Admin only).

---

## 3. Production Deployment (Docker & Nginx)

Reference deployment artifacts are included under `deploy/` and `scripts/`:
- [`.env.backend.example`](.env.backend.example) & [`frontend/.env.example`](frontend/.env.example)
- [`deploy/Dockerfile.backend`](deploy/Dockerfile.backend) & [`deploy/Dockerfile.frontend`](deploy/Dockerfile.frontend)
- [`deploy/nginx.conf`](deploy/nginx.conf) (reverse proxy for `/api/` & WebSocket `/ws`, SPA fallback, security headers)
- [`deploy/docker-compose.prod.yml`](deploy/docker-compose.prod.yml)
- [`scripts/backup_db.sh`](scripts/backup_db.sh) & [`scripts/restore_db.sh`](scripts/restore_db.sh) (online SQLite WAL backup + `PRAGMA integrity_check`)

---

## 4. Verification & Credibility Reports

All verification suites passed after final edits:
- **C++ GoogleTest / CTest (`ctest --output-on-failure`):** `95 / 95` passed (`2.36s`), covering core engine determinism, all 11 domains, migrations v1–v6, Argon2id/CSPRNG crypto, RBAC, IDOR blocking, rate limiting, per-user engine/WebSocket isolation, and online WAL backup.
- **Mathematical Oracles (`tests/oracle/mathematical_oracle_test.mjs`):** `19 / 19` passed across analytical CPU scheduling (`FCFS`, `SJF`, 6-scheduler conservation), MMU/EPT latency, Belady's anomaly + OPT/LRU paging, live pre-copy RAM conservation, storage latency/IOPS, 802.1Q VLAN isolation, and security HPA boundaries.
- **Multi-User Live Auth & Persistence E2E (`tests/e2e/multiuser_auth_isolation.mjs`):** `48 / 48` pre-restart checks (including two isolated Chrome CDP browser contexts) and `3 / 3` post-restart persistence checks passed.
- **Loopback 11-Lab Regression Audits:** `tests/e2e/smoke.mjs` (`47 / 47`), `full_functional_audit.mjs` (`16 / 16`), and `user_controls_audit.mjs` (`11 / 11`) all passed.
- **Frontend Build:** `npm run typecheck && npm run build` exited `0`.

Detailed engineering verification documents live in [`docs/credibility/`](docs/credibility/VALIDATION_MATRIX.md):
- [`TECHNICAL_CREDIBILITY_REPORT.md`](docs/credibility/TECHNICAL_CREDIBILITY_REPORT.md)
- [`MATHEMATICAL_VALIDATION_REPORT.md`](docs/credibility/MATHEMATICAL_VALIDATION_REPORT.md)
- [`RESEARCH_AND_REFERENCE_BIBLIOGRAPHY.md`](docs/credibility/RESEARCH_AND_REFERENCE_BIBLIOGRAPHY.md)
- [`DEPENDENCY_AND_LICENSE_INVENTORY.md`](docs/credibility/DEPENDENCY_AND_LICENSE_INVENTORY.md)
- [`ARCHITECTURE_VERIFICATION_REPORT.md`](docs/credibility/ARCHITECTURE_VERIFICATION_REPORT.md)
- [`REPRODUCIBILITY_TEST_REPORT.md`](docs/credibility/REPRODUCIBILITY_TEST_REPORT.md)
- [`KNOWN_LIMITATIONS_REGISTER.md`](docs/credibility/KNOWN_LIMITATIONS_REGISTER.md)
- [`VALIDATION_MATRIX.md`](docs/credibility/VALIDATION_MATRIX.md)
