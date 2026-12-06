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
#include "simulation/NetworkManager.hpp"
#include "simulation/PagingManager.hpp"
#include "simulation/Scheduler.hpp"
#include "simulation/SecurityManager.hpp"
#include "simulation/StorageManager.hpp"
#include "simulation/SimulationClock.hpp"

namespace virtusim {

enum class SimRunState {
    Stopped,
    Running,
    Paused,
};

const char* toString(SimRunState s) noexcept;

enum class HypervisorType {
    Type1,
    Type2,
};

enum class CpuVirtMode {
    TrapAndEmulate,
    BinaryTranslation,
    HardwareAssisted,
};

const char* toString(HypervisorType t) noexcept;
const char* toString(CpuVirtMode m) noexcept;

struct CpuVirtTelemetry {
    HypervisorType hypervisorType = HypervisorType::Type1;
    CpuVirtMode mode = CpuVirtMode::HardwareAssisted;
    std::uint64_t vmEntries = 0;
    std::uint64_t vmExits = 0;
    std::uint64_t ringTraps = 0;
    std::uint64_t translatedBlocks = 0;
    std::string lastTrapInstruction;
};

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
    std::uint32_t blockedWorkloads = 0;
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
    double loadBalanceImbalancePct = 0.0;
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
    std::uint64_t rngBurstMinTicks = 3;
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
    std::optional<std::uint64_t> burstTicks;
    std::optional<Tick> arrivalTick;
    int priority = 0;
    std::uint32_t weight = 100;
};

struct UpdateWorkloadRequest {
    std::optional<Id> vmId;
    std::optional<Id> targetVcpuId;
    bool clearTargetVcpu = false;
    std::optional<std::string> name;
    std::optional<std::uint64_t> burstTicks;
    std::optional<Tick> arrivalTick;
    std::optional<int> priority;
    std::optional<std::uint32_t> weight;
};

struct GenerateWorkloadsRequest {
    std::optional<Id> vmId;
    std::uint32_t count = 4;
    std::uint64_t minBurstTicks = 2;
    std::uint64_t maxBurstTicks = 10;
    std::uint64_t arrivalSpreadTicks = 6;
    int minPriority = 0;
    int maxPriority = 10;
    std::string prefix = "gen";
};

struct StepResult {
    Tick fromTick = 0;
    Tick toTick = 0;
    std::uint64_t firstSeq = 0;
    std::uint64_t lastSeq = 0;
};

class SimulationEngine {
public:
    explicit SimulationEngine(EngineConfig config = {});
    SimulationEngine(const SimulationEngine&) = delete;
    SimulationEngine& operator=(const SimulationEngine&) = delete;

    // ---- Simulation Lifecycle & Clock Commands ------------------------------
    void reset(std::optional<std::uint64_t> seed = std::nullopt,
               std::optional<SimTimeUs> timestepUs = std::nullopt);
    void startSimulation();
    void pauseSimulation();
    void resumeSimulation();
    void stopSimulation();
    void setTimestepUs(SimTimeUs timestepUs);

    // ---- CPU Virtualization & Scheduler Configuration -----------------------
    void setSchedulerConfig(SchedulerConfig cfg);
    const SchedulerConfig& schedulerConfig() const noexcept { return scheduler_->config(); }
    void configureHypervisor(HypervisorType type, CpuVirtMode mode);
    void simulateCpuTrap(Id vmId, const std::string& instruction);
    const CpuVirtTelemetry& cpuVirtTelemetry() const noexcept { return cpuVirt_; }
    const PhysicalCore& toggleCoreDisabled(Id coreId);

    // ---- Entity Commands ----------------------------------------------------
    const Host& createHost(const CreateHostRequest& req);
    const VirtualMachine& createVm(const CreateVmRequest& req);
    const VirtualMachine& startVm(Id vmId);
    const VirtualMachine& pauseVm(Id vmId);
    const VirtualMachine& suspendVm(Id vmId);
    const VirtualMachine& resumeVm(Id vmId);
    const VirtualMachine& stopVm(Id vmId);
    void deleteVm(Id vmId);
    const VmSnapshotRecord& snapshotVm(Id vmId, const std::string& label);
    const VirtualMachine& restoreVmSnapshot(Id vmId, Id snapshotId);
    const VirtualMachine& cloneVm(Id vmId, const std::string& newName, std::optional<Id> targetHostId = std::nullopt);
    const VirtualMachine& resizeVm(Id vmId, std::uint32_t newRamMiB);

    const VirtualCpu& addVcpu(Id vmId, std::optional<int> priority = std::nullopt,
                              std::optional<std::uint32_t> weight = std::nullopt);
    const VirtualCpu& configureVcpu(Id vcpuId, std::optional<int> priority,
                                    std::optional<std::uint32_t> weight,
                                    std::optional<std::vector<Id>> affinityCores = std::nullopt);

    const Workload& createWorkload(const CreateWorkloadRequest& req);
    const Workload& updateWorkload(Id workloadId, const UpdateWorkloadRequest& req);
    void deleteWorkload(Id workloadId);
    std::uint32_t clearWorkloads();
    std::vector<Workload> generateWorkloads(const GenerateWorkloadsRequest& req);
    const Workload& blockWorkload(Id workloadId, std::uint64_t waitTicks);

    StepResult step(std::uint64_t ticks = 1);

    // ---- Domain Subsystems --------------------------------------------------
    MemoryManager& memory() noexcept { return memory_; }
    const MemoryManager& memory() const noexcept { return memory_; }

    PagingManager& paging() noexcept { return paging_; }
    const PagingManager& paging() const noexcept { return paging_; }

    MigrationManager& migration() noexcept { return migration_; }
    const MigrationManager& migration() const noexcept { return migration_; }

    StorageManager& storage() noexcept { return storage_; }
    const StorageManager& storage() const noexcept { return storage_; }

    NetworkManager& network() noexcept { return network_; }
    const NetworkManager& network() const noexcept { return network_; }

    SecurityManager& security() noexcept { return security_; }
    const SecurityManager& security() const noexcept { return security_; }
    void resetSecurity();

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
    const std::vector<VmSnapshotRecord>& vmSnapshots() const noexcept { return vmSnapshots_; }
    EventBus& events() noexcept { return bus_; }
    const EventBus& events() const noexcept { return bus_; }
    const std::vector<ContextSwitchRecord>& contextSwitches() const noexcept { return contextSwitches_; }
    const std::vector<CoreTimelineSegment>& timeline() const noexcept { return timeline_; }
    SimulationMetrics computeMetrics() const;

    std::uint64_t stateDigest() const;
    void checkInvariants() const;

private:
    friend struct EngineTestPeer;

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
    PagingManager paging_;
    MigrationManager migration_;
    StorageManager storage_;
    NetworkManager network_;
    SecurityManager security_;
    CpuVirtTelemetry cpuVirt_{};
    std::vector<VmSnapshotRecord> vmSnapshots_;
    Id nextSnapshotId_ = 1;
    std::vector<ContextSwitchRecord> contextSwitches_;
    std::vector<CoreTimelineSegment> timeline_;
};

}  // namespace virtusim
