#pragma once
// Shared helpers for VIRTUSIM tests.
#include "simulation/SimulationEngine.hpp"

namespace virtusim {

/// Grants tests write access to engine internals so we can prove invariants fire.
struct EngineTestPeer {
    static HostManager& hosts(SimulationEngine& e) { return e.hosts_; }
    static Hypervisor& hypervisor(SimulationEngine& e) { return e.hypervisor_; }
};

namespace testing_support {

/// The Step-2 vertical slice: 1 host, 1 VM with 2 vCPUs, 1 CPU workload.
inline void buildSlice(SimulationEngine& e, std::uint64_t burst = 3) {
    e.createHost({"host-a", 16384});
    e.createVm({"web-01", 1, 2, 2048});
    CreateWorkloadRequest w;
    w.vmId = 1;
    w.name = "compile";
    w.burstTicks = burst;
    e.createWorkload(w);
}

/// A busier mixed scenario: 2 hosts, 4 VMs, 10 workloads (some RNG bursts, staggered arrivals).
inline void buildMixed(SimulationEngine& e) {
    e.createHost({"host-a", 16384});
    e.createHost({"host-b", 16384});
    e.createVm({"web-01", 1, 2, 2048});
    e.createVm({"db-01", 1, 4, 4096});
    e.createVm({"batch-01", 2, 3, 2048});
    e.createVm({"cache-01", 2, 1, 1024});
    for (Id i = 0; i < 10; ++i) {
        CreateWorkloadRequest w;
        w.vmId = (i % 4) + 1;
        w.name = "job-" + std::to_string(i);
        if (i % 3 != 0) w.burstTicks = 2 + i;  // Every third burst comes from the seeded RNG.
        w.arrivalTick = i / 2;
        e.createWorkload(w);
    }
}

}  // namespace testing_support
}  // namespace virtusim
