# Validation Matrix — VIRTUSIM (`0.3.0-multiuser`)

| Requirement / Claim | Code / Artifact Location | Automated Test Coverage | Status |
| --- | --- | --- | --- |
| Argon2id password hashing + SHA-256 session/reset tokens (`libsodium`) | `backend/auth/CryptoService.cpp`, `backend/auth/AuthService.cpp` | `AuthCryptoAndRateLimitTest`, `AuthLifecycleAndRbacTest`, `multiuser_auth_isolation.mjs` | **VERIFIED** |
| `HttpOnly; SameSite=Lax` cookie + session-bound `X-CSRF-Token` | `backend/api/Server.cpp`, `frontend/src/api/rest.ts` | `multiuser_auth_isolation.mjs` (cookie flags + 403 `CSRF_INVALID`) | **VERIFIED** |
| Sliding-window login/signup/reset rate limiting (`429 RATE_LIMITED`) | `backend/auth/RateLimiter.cpp`, `backend/api/Server.cpp` | `AuthCryptoAndRateLimitTest`, `multiuser_auth_isolation.mjs` | **VERIFIED** |
| No hardcoded admin password (`--bootstrap-admin` via env vars only) | `backend/app/main.cpp`, `backend/auth/AuthService.cpp` | `AuthLifecycleAndRbacTest`, `multiuser_auth_isolation.mjs` (startup pre & post restart) | **VERIFIED** |
| Two-user `SimulationEngine` + Crow `.onaccept()` WebSocket isolation | `backend/api/SessionEngineRegistry.cpp`, `backend/api/Server.cpp` | `MultiUserIsolationAndIdorTest`, `multiuser_auth_isolation.mjs` (REST + 2-context Chrome CDP) | **VERIFIED** |
| Strict experiment ownership & IDOR blocking (`403 FORBIDDEN`) | `backend/api/ApiController.cpp` (`requireOwnedExperiment`) | `MultiUserIsolationAndIdorTest`, `multiuser_auth_isolation.mjs` | **VERIFIED** |
| RBAC: `USER` blocked from `/api/v1/admin/*` & `/admin`; `SUPER_ADMIN` console | `backend/api/Server.cpp`, `frontend/src/pages/AdminDashboardPage.tsx` | `multiuser_auth_isolation.mjs` (HTTP + Chrome CDP contexts) | **VERIFIED** |
| Non-destructive `experiment_runs`, `experiment_versions`, & restart persistence | `database/migrations/0006_*`, `backend/persistence/Database.cpp` | `MultiUserIsolationAndIdorTest`, `multiuser_auth_isolation.mjs --phase pre/post` | **VERIFIED** |
| Online SQLite WAL backup & integrity reload | `backend/persistence/Database.cpp`, `scripts/backup_db.sh` | `MultiUserIsolationAndIdorTest` (`db.backupTo`) | **VERIFIED** |
| Original 11 virtualization labs & animations preserved without regression | `frontend/src/pages/`, `frontend/src/components/` | `smoke.mjs` (47/47), `full_functional_audit.mjs` (16/16), `user_controls_audit.mjs` (11/11) | **VERIFIED** |
| Independent mathematical simulation oracles (6 domains) | `tests/oracle/mathematical_oracle_test.mjs` | `mathematical_oracle_test.mjs` (19/19) | **VERIFIED** |
