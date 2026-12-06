# Dependency and License Inventory — VIRTUSIM

## 1. Backend C++17 Core & System Libraries

| Component | Version | Source / Linking | License | Purpose |
| --- | --- | --- | --- | --- |
| Crow | `v1.2.1` | Vendored header-only (`backend/third_party/crow`) | BSD-3-Clause | Multi-threaded HTTP/1.1 & WebSocket server adapter |
| Standalone Asio | `1.30.2` | Vendored header-only (`backend/third_party/asio`) | BSL-1.0 | Async socket/event loop runtime for Crow |
| nlohmann/json | `v3.11.3` | Vendored header-only (`backend/third_party/nlohmann`) | MIT | REST/WebSocket JSON serialization & schema validation |
| SQLite3 | `3.46.1` | Vendored amalgamation (`backend/third_party/sqlite`) | Public Domain | Embedded WAL relational storage (`virtusim.db`) |
| GoogleTest | `v1.15.2` | Vendored source (`backend/third_party/googletest`) | BSD-3-Clause | C++ unit and integration test harness (`virtusim_tests`) |
| libsodium | `1.0.18` (system shared lib) | Linked dynamically (`libsodium-dev` / `libsodium23`) | ISC | Argon2id password hashing, CSPRNG tokens, SHA-256, `sodium_memcmp` |

## 2. Frontend Packages (`frontend/package.json`)

- **Runtime:** `react`, `react-dom`, `three`, `@types/three`, `framer-motion`, `lucide-react`, `recharts`, `@fontsource/inter`, `@fontsource/jetbrains-mono`, `@fontsource/space-grotesk`.
- **Build & Tooling:** `typescript`, `vite`, `@vitejs/plugin-react`.
- **Note:** Multi-user auth state (`authStore.ts`), SPA routing, and CSRF client handling were implemented using standard React `useSyncExternalStore` and browser `fetch` without adding new third-party runtime dependencies.
