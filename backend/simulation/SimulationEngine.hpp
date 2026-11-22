#pragma once
// SimulationEngine: the single source of truth for all VIRTUSIM state.
// Discrete, deterministic, single-threaded. Callers (e.g. the API server) must
// serialise access externally. Given the same seed and the same sequence of
// commands, the engine produces an identical event stream and state digest.
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "domain/HostManager.hpp"
#include "domain/Hypervisor.hpp"
#include "domain/WorkloadManager.hpp"
#include "simulation/DeterministicRng.hpp"
#include "simulation/EventBus.hpp"
#include "simulation/MemoryManager.hpp"
#include "simulation/MigrationManager.hpp"
#include "simulation/Scheduler.hpp"
#include "simulation/SecurityManager.hpp"
#include "simulation/SimulationClock.hpp"

namespace virtusim {

enum class SimRunState {
    Stopped,
    Running,
    Paused,
};

const char* toString(SimRunState s) noexcept;

enum class ContextSwitchReason {
    QuantumExpired,
    PriorityPreemption,
    WorkloadCompleted,
    VcpuBlocked,
    SchedulerSelection,
};

const char* toString(ContextSwitchReason r) noexcept;

struct ContextSwitchRecord {
    Id id = 0;
    Id hostId = 0;
    Id coreId = 0;
    std::optional<Id> prevVcpuId;
    std::optional<Id> nextVcpuId;
    Tick tick = 0;
    SimTimeUs timeUs = 0;
    ContextSwitchReason reason = ContextSwitchReason::SchedulerSelection;
    std::uint64_t overheadTicks = 0;
};

struct CoreTimelineSegment {
    Id hostId = 0;
    Id coreId = 0;
    std::uint32_t coreIndex = 0;
    Tick startTick = 0;
    Tick endTick = 0;
    CoreState state = CoreState::Idle;
    std::optional<Id> vcpuId;
    std::optional<Id> vmId;
    std::optional<Id> workloadId;
};

struct CoreMetricsSummary {
    Id coreId = 0;
    Id hostId = 0;
    std::uint32_t index = 0;
    std::uint64_t busyTicks = 0;
    std::uint64_t idleTicks = 0;
    std::uint64_t switchingTicks = 0;
    std::uint64_t elapsedTicks = 0;
    double utilizationPct = 0.0;
    std::uint64_t contextSwitches = 0;
};

struct HostMetricsSummary {
    Id hostId = 0;
    std::string name;
    std::uint32_t coreCount = 0;
    std::uint64_t busyTicks = 0;
    std::uint64_t idleTicks = 0;
    std::uint64_t switchingTicks = 0;
    std::uint64_t elapsedTicks = 0;
    double utilizationPct = 0.0;
    std::uint64_t contextSwitches = 0;
};

struct VcpuMetricsSummary {
    Id vcpuId = 0;
    Id vmId = 0;
    std::string vmName;
    std::uint32_t index = 0;
    int priority = 0;
    std::uint32_t weight = 100;
    std::uint64_t runTicks = 0;
    std::uint64_t waitTicks = 0;
    double virtualRuntime = 0.0;
    std::uint64_t contextSwitches = 0;
    std::uint64_t preemptions = 0;
    std::uint32_t migrations = 0;
    double targetSharePct = 0.0;
    double actualSharePct = 0.0;
};

struct SimulationMetrics {
    Tick totalSimulatedTicks = 0;
    SimTimeUs totalSimulatedTimeUs = 0;
    SimTimeUs timestepUs = 1000;
    double totalUtilizationPct = 0.0;
    std::uint64_t totalBusyTicks = 0;
    std::uint64_t totalIdleTicks = 0;
    std::uint64_t totalSwitchingTicks = 0;
    std::uint64_t totalContextSwitches = 0;
    std::uint64_t totalPreemptions = 0;
    std::uint64_t totalVcpuMigrations = 0;
    std::uint32_t completedWorkloads = 0;
    std::uint32_t runningWorkloads = 0;
    std::uint32_t readyWorkloads = 0;
    std::uint32_t pendingWorkloads = 0;
    std::uint32_t totalWorkloads = 0;
    double avgWaitingTicks = 0.0;
    double avgWaitingTimeMs = 0.0;
    double avgTurnaroundTicks = 0.0;
    double avgTurnaroundTimeMs = 0.0;
    double avgResponseTicks = 0.0;
    double avgResponseTimeMs = 0.0;
    double throughputPerSec = 0.0;
    double throughputPer100Ticks = 0.0;
    double jainFairnessIndex = 1.0;
    std::vector<HostMetricsSummary> hosts;
    std::vector<CoreMetricsSummary> cores;
    std::vector<VcpuMetricsSummary> vcpus;
};

struct EngineConfig {
    std::uint64_t seed = 42;
    SimTimeUs timestepUs = SimulationClock::kDefaultTimestepUs;
    SchedulerConfig scheduler{};
    HostLimits hostLimits{};
    VmLimits vmLimits{};
    WorkloadLimits workloadLimits{};
    std::uint64_t rngBurstMinTicks = 3;   // Range used when a workload omits burstTicks.
    std::uint64_t rngBurstMaxTicks = 12;
    std::uint64_t maxTicksPerStep = 10000;
};

struct CreateHostRequest {
    std::string name;
    std::uint32_t ramMiB = 16384;
    std::optional<std::uint32_t> cores;
};

struct CreateVmRequest {
    std::string name;
    Id hostId = 0;
    std::uint32_t vcpus = 2;
    std::uint32_t ramMiB = 2048;
    int priority = 0;
    std::uint32_t weight = 100;
    bool startImmediately = true;
};

struct CreateWorkloadRequest {
    Id vmId = 0;
    std::optional<Id> targetVcpuId;
    std::string name;
    std::optional<std::uint64_t> burstTicks;  // nullopt -> drawn from the seeded RNG.
    std::optional<Tick> arrivalTick;          // nullopt -> current tick.
    int priority = 0;
    std::uint32_t weight = 100;
};

struct GenerateWorkloadsRequest {
    std::optional<Id> vmId;                   // nullopt -> distribute across all running VMs.
    std::uint32_t count = 4;                  // Number of workloads to generate [1..64].
    std::uint64_t minBurstTicks = 2;
    std::uint64_t maxBurstTicks = 10;
    std::uint64_t arrivalSpreadTicks = 6;     // Offsets in [0, arrivalSpreadTicks] from current tick.
    int minPriority = 0;
    int maxPriority = 10;
    std::string prefix = "gen";
};

struct StepResult {
    Tick fromTick = 0;
    Tick toTick = 0;
    std::uint64_t firstSeq = 0;  // First event seq emitted by this step.
    std::uint64_t lastSeq = 0;
};

class SimulationEngine {
public:
    explicit SimulationEngine(EngineConfig config = {});
    SimulationEngine(const SimulationEngine&) = delete;
    SimulationEngine& operator=(const SimulationEngine&) = delete;

    // ---- Simulation Lifecycle & Clock Commands ------------------------------
    /// Clears all entities, restarts the clock, starts a new event epoch.
    void reset(std::optional<std::uint64_t> seed = std::nullopt,
               std::optional<SimTimeUs> timestepUs = std::nullopt);
    void startSimulation();
    void pauseSimulation();
    void resumeSimulation();
    void stopSimulation();
    void setTimestepUs(SimTimeUs timestepUs);

    // ---- Scheduler Configuration --------------------------------------------
    void setSchedulerConfig(SchedulerConfig cfg);
    const SchedulerConfig& schedulerConfig() const noexcept { return scheduler_->config(); }

    // ---- Entity Commands ----------------------------------------------------
    const Host& createHost(const CreateHostRequest& req);
    const VirtualMachine& createVm(const CreateVmRequest& req);
    const VirtualMachine& startVm(Id vmId);
    const VirtualMachine& pauseVm(Id vmId);
    const VirtualMachine& resumeVm(Id vmId);
    const VirtualMachine& stopVm(Id vmId);
    void deleteVm(Id vmId);

    const VirtualCpu& addVcpu(Id vmId, std::optional<int> priority = std::nullopt,
                              std::optional<std::uint32_t> weight = std::nullopt);
    const VirtualCpu& configureVcpu(Id vcpuId, std::optional<int> priority,
                                    std::optional<std::uint32_t> weight,
                                    std::optional<std::vector<Id>> affinityCores = std::nullopt);

    const Workload& createWorkload(const CreateWorkloadRequest& req);
    std::vector<Workload> generateWorkloads(const GenerateWorkloadsRequest& req);

    /// Advances the logical clock by `ticks` (1..maxTicksPerStep), one discrete tick at a time.
    StepResult step(std::uint64_t ticks = 1);

    // ---- Memory Virtualization (P6), VM Migration (P7) & Security (P8) ------
    MemoryManager& memory() noexcept { return memory_; }
    const MemoryManager& memory() const noexcept { return memory_; }

    MigrationManager& migration() noexcept { return migration_; }
    const MigrationManager& migration() const noexcept { return migration_; }

    SecurityManager& security() noexcept { return security_; }
    const SecurityManager& security() const noexcept { return security_; }

    const MigrationSession& startMigration(const MigrationConfig& cfg, bool runToCompletion);
    const MigrationSession& stepMigration(std::uint32_t steps = 1);
    const MigrationSession& pauseMigration();
    const MigrationSession& resumeMigration();
    const MigrationSession& cancelMigration();

    // ---- Queries ------------------------------------------------------------
    const EngineConfig& config() const noexcept { return config_; }
    SimRunState runState() const noexcept { return runState_; }
    std::uint64_t seed() const noexcept { return seed_; }
    std::uint64_t epoch() const noexcept { return epoch_; }
    const SimulationClock& clock() const noexcept { return clock_; }
    const Scheduler& scheduler() const noexcept { return *scheduler_; }
    const HostManager& hosts() const noexcept { return hosts_; }
    const Hypervisor& hypervisor() const noexcept { return hypervisor_; }
    const WorkloadManager& workloads() const noexcept { return workloads_; }
    EventBus& events() noexcept { return bus_; }
    const EventBus& events() const noexcept { return bus_; }
    const std::vector<ContextSwitchRecord>& contextSwitches() const noexcept { return contextSwitches_; }
    const std::vector<CoreTimelineSegment>& timeline() const noexcept { return timeline_; }
    SimulationMetrics computeMetrics() const;

    /// FNV-1a digest over the full entity state and retained event stream.
    /// Two runs with identical seed + commands must produce identical digests.
    std::uint64_t stateDigest() const;

    /// Throws SimError(InvariantViolation) if any consistency rule is broken.
    /// Called automatically at the end of every tick.
    void checkInvariants() const;

private:
    friend struct EngineTestPeer;  // Lets unit tests corrupt state to prove invariants fire.

    void tickOnce();
    void admitArrivals(Tick now);
    void bindWorkloadsToVcpus(Tick now);
    void preemptCoresIfNeeded(Tick now);
    void dispatchVcpusToCores(Tick now);
    void executeCores(Tick now);
    void releaseVmFromCores(VirtualMachine& vm, ContextSwitchReason reason);
    void recordContextSwitch(Id hostId, PhysicalCore& core, std::optional<Id> prevVcpuId,
                             std::optional<Id> nextVcpuId, ContextSwitchReason reason,
                             std::uint64_t overheadTicks);
    void appendTimelineTick(const PhysicalCore& core, Tick tick, CoreState state,
                            std::optional<Id> vcpuId, std::optional<Id> vmId,
                            std::optional<Id> workloadId);
    double minActiveVirtualRuntime(Id hostId) const noexcept;
    bool coreAllowedForVcpu(const PhysicalCore& core, const VirtualCpu& vcpu) const noexcept;

    SimEvent makeEvent(EventType type) const;
    void publish(SimEvent e) { bus_.publish(std::move(e)); }

    EngineConfig config_;
    SimRunState runState_ = SimRunState::Stopped;
    std::uint64_t seed_ = 0;
    std::uint64_t epoch_ = 0;
    std::uint64_t nextReadyOrderSeq_ = 1;
    SimulationClock clock_;
    DeterministicRng rng_;
    EventBus bus_;
    std::unique_ptr<Scheduler> scheduler_;
    HostManager hosts_;
    Hypervisor hypervisor_;
    WorkloadManager workloads_;
    MemoryManager memory_;
    MigrationManager migration_;
    SecurityManager security_;
    std::vector<ContextSwitchRecord> contextSwitches_;
    std::vector<CoreTimelineSegment> timeline_;
};

}  // namespace virtusim
