# Mathematical Validation Report — VIRTUSIM

This report documents independent mathematical oracle verification executed against the live C++17 `SimulationEngine` via `tests/oracle/mathematical_oracle_test.mjs` and the C++ GoogleTest suite (`tests/unit/`).

## 1. Discrete-Event CPU Scheduling Oracles

- **FCFS Analytical Queue:** On a single physical core / single vCPU executing workloads with zero context-switch overhead and bursts $[6, 2, 4]$ arriving at $t = 0$:
  - Completion ticks: $[6, 8, 12]$
  - Waiting ticks: $[0, 6, 8] \implies \bar{W} = 14 / 3 = 4.6667$ (verified exact: `PASS`)
  - Turnaround ticks: $[6, 8, 12] \implies \bar{T} = 26 / 3 = 8.6667$ (verified exact: `PASS`)
  - Core utilization: $12 / 12 = 100.0\%$ (verified exact: `PASS`)
- **SJF Optimality:** On identical burst set $[6, 2, 4]$ at $t = 0$:
  - Execution order $[2, 4, 6]$ produces $\bar{W} = (0 + 2 + 6)/3 = 2.6667 < 4.6667$ and $\bar{T} = (2 + 6 + 12)/3 = 6.6667$ (verified exact: `PASS`).
- **Global Conservation Laws Across 6 Schedulers (`FCFS`, `RoundRobin`, `Priority`, `SJF`, `SRTF`, `WeightedFair`):**
  - Turnaround identity $T_i = C_i - A_i$ verified across all completed workloads under multi-host contention (verified exact: `PASS`).
  - vCPU mutual exclusion verified across `vcpu_uniqueness_test.cpp` and multi-core `schedulers_test.cpp`: one vCPU never runs simultaneously on two physical cores in any tick.

## 2. Two-Dimensional Memory Translation & EPT Oracles

- Cold GVA lookup triggers a TLB miss and multi-level guest + EPT page walk (`tlbHit = false`, `pageFault = false`).
- Warm GVA lookup hits the LRU TLB with exact configured latency `tlbHitLatencyNs + 1 ns` (2 ns TLB + 1 ns HPA compose = `3 ns`, verified exact: `PASS`).
- Write permission denied in EPT (`eptWrite = false`, `guestWrite = true`) triggers `eptViolation = true` (verified: `PASS`).
- Accounting invariants verified: `totalAccesses === tlbHits + tlbMisses` and `tlbHitRatio === tlbHits / totalAccesses` (`PASS`).

## 3. Page Replacement & Belady's Anomaly Oracle

Using classic reference string $[1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5]$ on unseeded VM frame pool (VM 3):
- Independent FIFO oracle predicts `9` page faults at `3` frames vs `10` page faults at `4` frames (Belady's anomaly). Live engine reported exact match: `9` faults (`3` frames) and `10` faults (`4` frames) (`PASS`).
- Independent `OPT` and `LRU` oracles at `4` frames predict `6` and `8` faults respectively; live `/api/v1/paging/compare` reported `OPT = 6` and `LRU = 8` exact match (`PASS`).

## 4. Live VM Migration, Storage I/O, Network & Security Oracles

- **Live Pre-Copy Migration:** Dirty rate (`150 MiB/s`) < bandwidth (`1200 MiB/s`) converges to `COMPLETED` and transfers VM host affinity cleanly; cluster allocated RAM invariant $\sum_h \text{allocatedRamMiB}_h = \sum_v \text{ramMiB}_v$ holds exactly without double-counting (`PASS`).
- **Storage I/O:** Random `64 KiB` write reports non-zero modeled DMA latency and IOPS accounting (`PASS`).
- **Virtual Networking:** 802.1Q VLAN isolation enforces strict intra-VLAN forwarding vs cross-VLAN packet drop (`delivered = false`, VLAN drop reason) (`PASS`).
- **Security Isolation:** Out-of-bounds HPA memory access outside VM boundary `[hpaStartFrame, hpaEndFrame]` is denied (`allowed = false`) and audited (`PASS`).
