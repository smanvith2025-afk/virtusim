# VIRTUSIM — Deterministic Verification Scenarios

## Scenario S2-A: First Vertical Slice (`EngineTick.VerticalSliceSingleTick`)
1. Reset engine with `seed = 42`, `timestepUs = 1000`.
2. Create host `host-a` (`16384 MiB`, 4 cores `core0..core3`).
3. Create VM `web-01` on `host-a` (`2 vCPUs`, `2048 MiB`).
4. Create CPU workload `compile` on `web-01` (`burstTicks = 3`, `arrivalTick = 0`).
5. Advance simulation by 1 tick (`step(1)`).

**Expected Results at `tick = 1` (`timeUs = 1000`):**
* Events emitted in exact sequence (`seq 5..9`):
  1. `#5 WORKLOAD_ARRIVED` (`workloadId = 1`)
  2. `#6 WORKLOAD_ASSIGNED` (`workloadId = 1 -> vcpuId = 1`)
  3. `#7 VCPU_DISPATCHED` (`vcpuId = 1 -> coreId = 1`)
  4. `#8 CORE_EXECUTED` (`coreId = 1`, `value = 2` remaining ticks)
  5. `#9 TICK_ADVANCED` (`t0 -> t1`)
* `host-a/core0`: `state = executing`, `vcpuId = 1`, `busyTicks = 1`, `elapsedTicks = 1`, `utilization = 1.0`.
* Advancing 2 more ticks (`step(2)` -> `tick = 3`) completes `compile` (`turnaround = 3` ticks) and releases `core0` and `vcpu0` back to `idle`.

## Scenario S2-B: Multi-vCPU Uniqueness & Replay (`VcpuUniqueness.*`, `DeterministicReplay.*`)
* 2 hosts (`host-a`, `host-b`), 4 VMs (`web-01`, `db-01`, `batch-01`, `cache-01`), 10 workloads with mixed explicit and seeded-RNG bursts and staggered arrivals across 25 seeds × 60 ticks.
* **Expected:** No vCPU ever appears on two cores in the same tick; `step(30)` produces the exact same `stateDigest()` as `30 × step(1)`.

## Scenario S2-C: Five CPU Scheduling Algorithms (`SchedulersTest.*`)
* **`FCFS`**: Executes workloads in strict arrival/ready order without preemption (`preemptions == 0`).
* **`RoundRobin`**: Preempts running vCPUs when `quantumUsedTicks >= quantumTicks` and rotates them to the tail of the FIFO ready queue, allowing short trailing jobs to complete before long leading jobs.
* **`Priority`**: Supports both non-preemptive and preemptive modes as well as configurable priority direction (`higherNumberHigherPriority`). In preemptive mode, an arriving high-priority workload immediately preempts a lower-priority running vCPU.
* **`SJF`**: Orders ready workloads by shortest remaining CPU burst (`remainingTicks`), minimizing average waiting time compared to FCFS on long-before-short arrival sequences.
* **`WeightedFair`**: Allocates CPU ticks proportionally to vCPU `weight` via virtual runtime ($\Delta \text{vruntime} = 100 / \text{weight}$). A 300-weight VM competing against a 100-weight VM on a 1-core host receives a $3:1$ execution tick share and high Jain's Fairness Index $\mathcal{J} > 0.95$.

## Scenario S2-D: Context-Switch Overhead & Metrics (`ContextSwitchAndMetricsTest.*`)
* With `contextSwitchOverheadTicks = 1`, switching from `vcpu1` to `vcpu2` places the core into `CoreState::Switching` for 1 tick (`CONTEXT_SWITCH_STARTED` -> `CONTEXT_SWITCH_COMPLETED`), incrementing `switchingTicks` without double-counting `busyTicks` or `idleTicks` ($\text{busyTicks} + \text{switchingTicks} + \text{idleTicks} = \text{elapsedTicks}$).
* Pausing or stopping a running VM immediately releases its cores and returns active workloads to `Ready`. Deleting a running VM is rejected with `InvalidState`, whereas deleting a stopped VM reclaims host RAM cleanly.
