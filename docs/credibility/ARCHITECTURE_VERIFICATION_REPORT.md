# Architecture Verification Report — VIRTUSIM

## 1. Layered Module Boundaries Verified

1. **Discrete-Event Simulation Core (`backend/simulation/`, `backend/core/`, `backend/memory/`):**
   - Pure C++17 domain logic (`SimulationEngine`, `SimulationClock`, `Scheduler`, `MemoryManager`, `PagingManager`, `MigrationManager`, `StorageManager`, `NetworkManager`, `SecurityManager`) independent of HTTP/Crow and SQLite.
   - `SimulationClock` advances deterministically without coupling to frontend FPS or browser timers.
2. **Persistence Abstraction (`backend/persistence/`):**
   - `IRepository` (`backend/persistence/IRepository.hpp`) defines the abstract data-access contract for experiments, runs, versions, structured run events, users, sessions, password resets, preferences, feedback, platform audit logs, analytics, and online backup.
   - `Database` (`backend/persistence/Database.cpp`) implements `IRepository` over SQLite 3.46.1 in `WAL` mode (`busy_timeout=5000`, `foreign_keys=ON`, `std::recursive_mutex`).
3. **Authentication & Security Services (`backend/auth/`):**
   - `CryptoService`, `RateLimiter`, and `AuthService` depend strictly on `IRepository` and `libsodium`, isolated cleanly from Crow HTTP internals.
4. **Multi-User Session & API Adapter (`backend/api/`):**
   - `SessionEngineRegistry` maintains isolated `UserWorkspace` instances (`SimulationEngine`, `ApiController`, per-user WebSocket client map) keyed by `user_id`.
   - `ApiController` enforces `ownerUserId` checks on every experiment read, metadata update, duplicate, reopen, rerun, run history, version history, and delete call.
   - `Server.cpp` handles HTTP cookies, CORS allowlist, security headers, `X-CSRF-Token` verification, rate limiting, `SUPER_ADMIN` role guards, and Crow WebSocket `.onaccept()` cookie validation.
5. **Additive Frontend Architecture (`frontend/src/`):**
   - Preserves `MainHubCommandCenter.tsx`, all 11 laboratory views, Three.js canvases, and Framer Motion transitions.
   - Adds `authStore.ts`, `AuthPages.tsx`, `UserDashboardPage.tsx`, `AdminDashboardPage.tsx`, non-destructive run/version UI controls in `ExperimentsPage.tsx`, and CSRF + cookie-authenticated REST/WS transports.
