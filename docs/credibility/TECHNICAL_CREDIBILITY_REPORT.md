# Technical Credibility Report — VIRTUSIM

**Platform Version:** `0.3.0-multiuser`  
**Audit Date:** 2026-12-06  
**Scope:** Multi-User Web Platform, Authentication, Persistence, Super Admin Governance, and 11 Virtualization Laboratories

## 1. Executive Assessment

VIRTUSIM is a deterministic discrete-event virtualization simulation platform powered by a C++17 simulation engine (`SimulationEngine`) and an interactive React/TypeScript/Three.js frontend. Every displayed telemetry metric, timeline segment, translation walk, page fault, storage latency, network packet trace, and security audit entry originates from the C++ engine rather than client-side mock math.

## 2. Authentication, Session, & RBAC Integrity

- **Password Hashing:** `libsodium` 1.0.18 Argon2id (`crypto_pwhash_str` with `OPSLIMIT_INTERACTIVE` and `MEMLIMIT_INTERACTIVE`) in `backend/auth/CryptoService.cpp`. Raw passwords and raw session/reset tokens are never persisted or serialized in API responses.
- **Session Management:** 32-byte CSPRNG session tokens (`randombytes_buf`) hashed with SHA-256 (`crypto_hash_sha256`) before persistence in SQLite `sessions`. Browser sessions use `HttpOnly; SameSite=Lax` cookies (`virtusim_session`, optional `Secure` via `VIRTUSIM_COOKIE_SECURE=1`).
- **CSRF & Rate Limiting:** All authenticated mutating routes (`POST`, `PUT`, `PATCH`, `DELETE`) require a matching session-bound `X-CSRF-Token` checked via `sodium_memcmp`. Signup, login, and password-reset endpoints are guarded by sliding-window `RateLimiter` returning `429 RATE_LIMITED` with `Retry-After`.
- **Role-Based Access Control:** Client registration strictly assigns `role = "USER"`. The `SUPER_ADMIN` account is provisioned only server-side via `VIRTUSIM_BOOTSTRAP_ADMIN_EMAIL` / `VIRTUSIM_BOOTSTRAP_ADMIN_PASSWORD` / `VIRTUSIM_BOOTSTRAP_ADMIN_NAME` or `--bootstrap-admin`. All `/api/v1/admin/*` routes verify `role == "SUPER_ADMIN"` and record denied attempts in `platform_audit_logs`.

## 3. Multi-User State & WebSocket Isolation

- `SessionEngineRegistry` (`backend/api/SessionEngineRegistry.cpp`) allocates a dedicated `SimulationEngine`, `ApiController`, and WebSocket subscriber table (`UserWorkspace`) per authenticated `user_id`.
- `CROW_WEBSOCKET_ROUTE(app, "/ws")` validates the session cookie inside `.onaccept()`, binds only that user's `UserWorkspace` pointer via `conn.userdata()`, and rejects unauthenticated handshakes unless `--allow-anonymous-local` is explicitly enabled on loopback (`127.0.0.1` / `::1`).
- Verified in GoogleTest (`MultiUserIsolationAndIdorTest`) and two-context Chrome CDP E2E (`tests/e2e/multiuser_auth_isolation.mjs`): user state, logical clocks, WebSocket broadcasts, and experiments remain strictly isolated.

## 4. Persistence & Migration Credibility

- Bundled SQLite 3.46.1 operates in `WAL` journal mode with `PRAGMA foreign_keys = ON` and `PRAGMA busy_timeout = 5000`, serialized behind `std::recursive_mutex` in `backend/persistence/Database.cpp` behind the `IRepository` interface (`backend/persistence/IRepository.hpp`).
- Embedded SQL migrations `0001` through `0006` execute atomically on startup with version tracking in `schema_migrations`.
- Re-runs insert non-destructive rows into `experiment_runs` while saving configuration snapshots in `experiment_versions`, preserving original run history across server restarts.
