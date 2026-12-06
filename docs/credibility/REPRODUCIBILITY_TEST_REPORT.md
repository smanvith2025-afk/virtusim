# Reproducibility and Test Verification Report — VIRTUSIM

Every test result listed below was executed after the final source code edits in this platform enhancement cycle.

## 1. Test Suites Executed & Observed Counts

| Suite | Environment | Command | Observed Result |
| --- | --- | --- | --- |
| C++ Unit & Integration (`virtusim_tests`) | WSL2 `Ubuntu-PX4` GCC / Ninja (`libsodium` 1.0.18 + SQLite 3.46.1 WAL) | `ctest --test-dir /tmp/virtusim-wsl-build --output-on-failure` | **95 / 95 PASSED** (`100%`, `2.36 sec`) |
| Frontend Typecheck & Production Build | Windows 11 Node `v24.16.0` | `npm run typecheck && npm run build` | **EXIT 0** (`✓ built in 958ms`, 3,450 modules) |
| Mathematical Oracle Suite (`tests/oracle/mathematical_oracle_test.mjs`) | Live `virtusim_server` (`127.0.0.1:18085 --allow-anonymous-local`) | `node tests/oracle/mathematical_oracle_test.mjs --url http://127.0.0.1:18085` | **19 / 19 PASSED** (`0 failed`) |
| HTTP & WebSocket Smoke (`tests/e2e/smoke.mjs`) | Live `virtusim_server` (`127.0.0.1:18085 --allow-anonymous-local`) | `node tests/e2e/smoke.mjs --url http://127.0.0.1:18085` | **47 / 47 PASSED** (`0 failures`) |
| 11-Domain Full Functional Browser Audit (`full_functional_audit.mjs`) | Headless Chrome CDP + Vite (`5173`) + WSL2 Backend (`18085`) | `node ...\full_functional_audit.mjs` | **16 / 16 PASSED** (`0 failures`) |
| 11-Domain Interactive Controls Audit (`user_controls_audit.mjs`) | Headless Chrome CDP + Vite (`5173`) + WSL2 Backend (`18085`) | `node ...\user_controls_audit.mjs` | **11 / 11 PASSED** (`0 failures`) |
| Multi-User Auth, Isolation, IDOR, RBAC & Browser CDP (`--phase pre`) | Auth-required `virtusim_server` (`18086 --bootstrap-admin`) + Vite (`5174`) + Chrome CDP | `node tests/e2e/multiuser_auth_isolation.mjs --phase pre` | **48 / 48 PASSED** (`0 failed`) |
| Restart Persistence Verification (`--phase post`) | Restarted `virtusim_server` on same `/tmp/virtusim-auth-e2e.db` | `node tests/e2e/multiuser_auth_isolation.mjs --phase post` | **3 / 3 PASSED** (`0 failed`) |

## 2. Deterministic Seed Reproducibility

- Replay tests in CTest (`DeterministicRng.*`, `DeterministicReplay.*`, `ApiFixture.ResetStartsNewEpochWithSeed`) and E2E (`smoke.mjs` verifying identical state digest `f0912a2782763ee4` across identical seed resets) confirm bit-exact repeatability across repeated runs.
