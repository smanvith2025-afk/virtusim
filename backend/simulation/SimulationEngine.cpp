#include "simulation/SimulationEngine.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <set>
#include <unordered_map>

namespace virtusim {

const char* toString(SimRunState s) noexcept {
    switch (s) {
        case SimRunState::Stopped: return "stopped";
        case SimRunState::Running: return "running";
        case SimRunState::Paused: return "paused";
    }
    return "stopped";
}

const char* toString(ContextSwitchReason r) noexcept {
    switch (r) {
        case ContextSwitchReason::QuantumExpired: return "quantum_expired";
        case ContextSwitchReason::PriorityPreemption: return "priority_preemption";
        case ContextSwitchReason::WorkloadCompleted: return "workload_completed";
        case ContextSwitchReason::VcpuBlocked: return "vcpu_blocked";
        case ContextSwitchReason::SchedulerSelection: return "scheduler_selection";
    }
    return "scheduler_selection";
}

namespace {

struct Fnv1a {
    std::uint64_t h = 0xCBF29CE484222325ULL;
    void byte(std::uint8_t b) noexcept { h = (h ^ b) * 0x100000001B3ULL; }
    void u64(std::uint64_t v) noexcept {
        for (int i = 0; i < 8; ++i) byte(static_cast<std::uint8_t>(v >> (i * 8)));
    }
    void opt(const std::optional<Id>& v) noexcept { u64(v ? static_cast<std::uint64_t>(*v) + 1 : 0); }
    void str(const std::string& s) noexcept {
        u64(s.size());
        for (char c : s) byte(static_cast<std::uint8_t>(c));
    }
};

[[noreturn]] void invariant(const std::string& msg) { throw SimError(ErrorCode::InvariantViolation, msg); }

ContextSwitchReason preemptToSwitchReason(PreemptReason pr) noexcept {
    switch (pr) {
        case PreemptReason::QuantumExpired: return ContextSwitchReason::QuantumExpired;
        case PreemptReason::PriorityPreemption: return ContextSwitchReason::PriorityPreemption;
        case PreemptReason::FairnessRotation: return ContextSwitchReason::SchedulerSelection;
        case PreemptReason::None: return ContextSwitchReason::SchedulerSelection;
    }
    return ContextSwitchReason::SchedulerSelection;
}

}  // namespace

SimulationEngine::SimulationEngine(EngineConfig config)
    : config_(config),
      clock_(config.timestepUs),
      scheduler_(makeScheduler(config.scheduler)),
      hosts_(config.hostLimits),
      hypervisor_(hosts_, config.vmLimits),
      workloads_(config.workloadLimits) {
    if (config_.rngBurstMinTicks == 0 || config_.rngBurstMinTicks > config_.rngBurstMaxTicks)
        throw SimError(ErrorCode::InvalidArgument, "invalid RNG burst range");
    memory_.setEventSink([this](SimEvent ev) {
        ev.tick = clock_.tick();
        ev.timeUs = clock_.nowUs();
        publish(std::move(ev));
    });
    migration_.setEventSink([this](SimEvent ev) {
        ev.tick = clock_.tick();
        ev.timeUs = clock_.nowUs();
        publish(std::move(ev));
    });
    migration_.setReleaseVmCoresCallback([this](Id vmId) {
        VirtualMachine& vm = hypervisor_.vm(vmId);
        releaseVmFromCores(vm, ContextSwitchReason::VcpuBlocked);
    });
    security_.setEventSink([this](SimEvent ev) {
        ev.tick = clock_.tick();
        ev.timeUs = clock_.nowUs();
        publish(std::move(ev));
    });
    reset(config_.seed, config_.timestepUs);
}

// ---------------------------------------------------------------------------
// Simulation Lifecycle & Clock Commands
// ---------------------------------------------------------------------------

void SimulationEngine::reset(std::optional<std::uint64_t> seed, std::optional<SimTimeUs> timestepUs) {
    if (timestepUs) {
        if (*timestepUs == 0) throw SimError(ErrorCode::InvalidArgument, "timestepUs must be > 0");
        config_.timestepUs = *timestepUs;
    }
    seed_ = seed.value_or(seed_);
    runState_ = SimRunState::Stopped;
    nextReadyOrderSeq_ = 1;
    workloads_.clear();
    hypervisor_.clear();
    hosts_.clear();
    memory_.reset();
    migration_.reset();
    security_.reset();
    contextSwitches_.clear();
    timeline_.clear();
    clock_.reset(config_.timestepUs);
    rng_.reseed(seed_);
    bus_.beginEpoch(++epoch_);

    SimEvent e = makeEvent(EventType::SimulationReset);
    e.value = seed_;
    e.detail = "simulation reset; seed=" + std::to_string(seed_) + ", scheduler=" + std::string(scheduler_->name());
    publish(std::move(e));
}

void SimulationEngine::startSimulation() {
    if (runState_ == SimRunState::Running) return;
    runState_ = SimRunState::Running;
    SimEvent e = makeEvent(EventType::SimulationStarted);
    e.detail = "simulation started; scheduler=" + std::string(scheduler_->name());
    publish(std::move(e));
}

void SimulationEngine::pauseSimulation() {
    if (runState_ != SimRunState::Running)
        throw SimError(ErrorCode::InvalidState, "simulation is not running");
    runState_ = SimRunState::Paused;
    SimEvent e = makeEvent(EventType::SimulationPaused);
    e.detail = "simulation paused at t" + std::to_string(clock_.tick());
    publish(std::move(e));
}

void SimulationEngine::resumeSimulation() {
    if (runState_ != SimRunState::Paused)
        throw SimError(ErrorCode::InvalidState, "simulation is not paused");
    runState_ = SimRunState::Running;
    SimEvent e = makeEvent(EventType::SimulationResumed);
    e.detail = "simulation resumed at t" + std::to_string(clock_.tick());
    publish(std::move(e));
}

void SimulationEngine::stopSimulation() {
    runState_ = SimRunState::Stopped;
}

void SimulationEngine::setTimestepUs(SimTimeUs timestepUs) {
    if (timestepUs == 0) throw SimError(ErrorCode::InvalidArgument, "timestepUs must be > 0");
    if (clock_.tick() > 0)
        throw SimError(ErrorCode::InvalidState, "reset simulation before changing timestepUs");
    config_.timestepUs = timestepUs;
    clock_.reset(timestepUs);
}

void SimulationEngine::setSchedulerConfig(SchedulerConfig cfg) {
    scheduler_ = makeScheduler(cfg);
    config_.scheduler = scheduler_->config();
}

// ---------------------------------------------------------------------------
// Entity Commands
// ---------------------------------------------------------------------------

const Host& SimulationEngine::createHost(const CreateHostRequest& req) {
    const Host& host = hosts_.create(req.name, req.ramMiB, req.cores);
    SimEvent e = makeEvent(EventType::HostCreated);
    e.hostId = host.id;
    e.value = host.ramMiB;
    e.detail = "host '" + host.name + "' online: " + std::to_string(host.cores.size()) + " simulated cores, " +
               std::to_string(host.ramMiB) + " MiB";
    publish(std::move(e));
    return host;
}

const VirtualMachine& SimulationEngine::createVm(const CreateVmRequest& req) {
    const VirtualMachine& vm = hypervisor_.createVm(req.name, req.hostId, req.vcpus, req.ramMiB,
                                                    req.priority, req.weight, req.startImmediately);
    security_.registerVmBoundary(vm.id, vm.name, vm.hostId, static_cast<std::uint32_t>(vm.vcpuIds.size()),
                                 vm.ramMiB, clock_.tick(), clock_.nowUs(), false);
    SimEvent e = makeEvent(EventType::VmCreated);
    e.hostId = vm.hostId;
    e.vmId = vm.id;
    e.value = vm.vcpuIds.size();
    e.detail = "vm '" + vm.name + "' created with " + std::to_string(vm.vcpuIds.size()) + " vCPU(s), " +
               std::to_string(vm.ramMiB) + " MiB on host " + std::to_string(vm.hostId);
    publish(std::move(e));
    return vm;
}

void SimulationEngine::releaseVmFromCores(VirtualMachine& vm, ContextSwitchReason reason) {
    Host& host = hosts_.get(vm.hostId);
    for (Id vcpuId : vm.vcpuIds) {
        VirtualCpu& vcpu = hypervisor_.vcpu(vcpuId);
        // Cancel any pending context-switch into this vCPU.
        for (PhysicalCore& core : host.cores) {
            if (core.state == CoreState::Switching && core.switchingToVcpuId == vcpu.id) {
                core.switchingToVcpuId.reset();
                core.switchingFromVcpuId.reset();
                core.switchRemainingTicks = 0;
                core.state = CoreState::Idle;
                vcpu.coreId.reset();
                SimEvent idleEv = makeEvent(EventType::CoreBecameIdle);
                idleEv.hostId = host.id;
                idleEv.coreId = core.id;
                idleEv.detail = host.name + "/core" + std::to_string(core.index) + " became idle";
                publish(std::move(idleEv));
            }
        }
        if (vcpu.coreId) {
            PhysicalCore& core = hosts_.core(*vcpu.coreId);
            core.vcpuId.reset();
            core.state = CoreState::Idle;
            vcpu.coreId.reset();
            if (vcpu.workloadId) {
                Workload& w = workloads_.get(*vcpu.workloadId);
                if (w.state == WorkloadState::Running) w.state = WorkloadState::Ready;
                vcpu.state = VcpuState::Ready;
                vcpu.readyOrderSeq = nextReadyOrderSeq_++;
            } else {
                vcpu.state = VcpuState::Idle;
            }
            ++vcpu.preemptions;

            SimEvent rel = makeEvent(EventType::VcpuReleased);
            rel.hostId = host.id;
            rel.coreId = core.id;
            rel.vmId = vm.id;
            rel.vcpuId = vcpu.id;
            rel.detail = vm.name + "/vcpu" + std::to_string(vcpu.index) + " released core" +
                         std::to_string(core.index) + " (" + toString(reason) + ")";
            publish(std::move(rel));

            SimEvent idleEv = makeEvent(EventType::CoreBecameIdle);
            idleEv.hostId = host.id;
            idleEv.coreId = core.id;
            idleEv.detail = host.name + "/core" + std::to_string(core.index) + " became idle";
            publish(std::move(idleEv));
        }
    }
}

const VirtualMachine& SimulationEngine::startVm(Id vmId) {
    VirtualMachine& vm = hypervisor_.vm(vmId);
    if (vm.state == VmState::Running) return vm;
    vm.state = VmState::Running;
    return vm;
}

const VirtualMachine& SimulationEngine::pauseVm(Id vmId) {
    VirtualMachine& vm = hypervisor_.vm(vmId);
    if (vm.state != VmState::Running)
        throw SimError(ErrorCode::InvalidState, "vm '" + vm.name + "' must be running to pause");
    releaseVmFromCores(vm, ContextSwitchReason::VcpuBlocked);
    vm.state = VmState::Paused;
    return vm;
}

const VirtualMachine& SimulationEngine::resumeVm(Id vmId) {
    VirtualMachine& vm = hypervisor_.vm(vmId);
    if (vm.state != VmState::Paused)
        throw SimError(ErrorCode::InvalidState, "vm '" + vm.name + "' must be paused to resume");
    vm.state = VmState::Running;
    return vm;
}

const VirtualMachine& SimulationEngine::stopVm(Id vmId) {
    VirtualMachine& vm = hypervisor_.vm(vmId);
    if (vm.state == VmState::Stopped) return vm;
    releaseVmFromCores(vm, ContextSwitchReason::VcpuBlocked);
    // Unbind any non-completed workloads back to Ready so the VM is cleanly stopped.
    for (Id vcpuId : vm.vcpuIds) {
        VirtualCpu& vcpu = hypervisor_.vcpu(vcpuId);
        if (vcpu.workloadId) {
            Workload& w = workloads_.get(*vcpu.workloadId);
            if (w.state != WorkloadState::Completed) w.state = WorkloadState::Ready;
            w.vcpuId.reset();
            vcpu.workloadId.reset();
        }
        vcpu.state = VcpuState::Idle;
        vcpu.quantumUsedTicks = 0;
    }
    vm.state = VmState::Stopped;
    return vm;
}

void SimulationEngine::deleteVm(Id vmId) {
    const VirtualMachine& vmRef = hypervisor_.vm(vmId);
    for (const Workload& w : workloads_.all()) {
        if (w.vmId == vmRef.id && w.state != WorkloadState::Completed)
            throw SimError(ErrorCode::InvalidState,
                           "cannot delete VM '" + vmRef.name + "' with incomplete workloads");
    }
    hypervisor_.deleteVm(vmId);
    security_.removeVmBoundary(vmId);
}

const VirtualCpu& SimulationEngine::addVcpu(Id vmId, std::optional<int> priority,
                                            std::optional<std::uint32_t> weight) {
    const VirtualCpu& vcpu = hypervisor_.addVcpu(vmId, priority, weight);
    const VirtualMachine& vm = hypervisor_.vm(vmId);
    SimEvent e = makeEvent(EventType::VcpuCreated);
    e.hostId = vm.hostId;
    e.vmId = vm.id;
    e.vcpuId = vcpu.id;
    e.value = vcpu.weight;
    e.detail = vm.name + "/vcpu" + std::to_string(vcpu.index) + " created (prio=" +
               std::to_string(vcpu.priority) + ", weight=" + std::to_string(vcpu.weight) + ")";
    publish(std::move(e));
    return vcpu;
}

const VirtualCpu& SimulationEngine::configureVcpu(Id vcpuId, std::optional<int> priority,
                                                  std::optional<std::uint32_t> weight,
                                                  std::optional<std::vector<Id>> affinityCores) {
    return hypervisor_.configureVcpu(vcpuId, priority, weight, std::move(affinityCores));
}

const Workload& SimulationEngine::createWorkload(const CreateWorkloadRequest& req) {
    const VirtualMachine& vm = hypervisor_.vm(req.vmId);  // Throws NotFound.
    if (vm.state != VmState::Running && vm.state != VmState::Created && vm.state != VmState::Paused)
        throw SimError(ErrorCode::InvalidState, "vm '" + vm.name + "' is not active");
    if (vm.state != VmState::Running && !req.targetVcpuId.has_value())
        throw SimError(ErrorCode::InvalidState, "vm '" + vm.name + "' is not running");
    if (req.targetVcpuId) {
        const VirtualCpu& vc = hypervisor_.vcpu(*req.targetVcpuId);
        if (vc.vmId != vm.id)
            throw SimError(ErrorCode::InvalidArgument,
                           "targetVcpuId " + std::to_string(*req.targetVcpuId) + " does not belong to vm " + std::to_string(vm.id));
    }
    const Tick now = clock_.tick();
    const Tick arrival = req.arrivalTick.value_or(now);
    if (arrival < now)
        throw SimError(ErrorCode::InvalidArgument, "arrivalTick " + std::to_string(arrival) + " is in the past (now=" +
                                                       std::to_string(now) + ")");
    // Validate everything that does not consume randomness first, so a rejected
    // request never advances the RNG stream (keeps replays aligned).
    validateEntityName("workload", req.name);
    if (workloads_.all().size() >= workloads_.limits().maxWorkloads)
        throw SimError(ErrorCode::CapacityExceeded,
                       "workload limit reached (" + std::to_string(workloads_.limits().maxWorkloads) + ")");
    if (req.priority < 0 || req.priority > 99) throw SimError(ErrorCode::InvalidArgument, "priority must be in [0, 99]");
    if (req.weight < 1 || req.weight > 10000) throw SimError(ErrorCode::InvalidArgument, "weight must be in [1, 10000]");

    const bool fromRng = !req.burstTicks.has_value();
    const std::uint64_t burst =
        fromRng ? rng_.uniform(config_.rngBurstMinTicks, config_.rngBurstMaxTicks) : *req.burstTicks;

    const Workload& w =
        workloads_.create(req.vmId, req.name, burst, arrival, req.priority, fromRng, req.targetVcpuId, req.weight);
    SimEvent e = makeEvent(EventType::WorkloadCreated);
    e.vmId = w.vmId;
    e.hostId = vm.hostId;
    e.vcpuId = w.targetVcpuId;
    e.workloadId = w.id;
    e.value = w.burstTicks;
    e.detail = "workload '" + w.name + "' burst=" + std::to_string(w.burstTicks) + (fromRng ? " (seeded RNG)" : "") +
               " arrival=t" + std::to_string(w.arrivalTick);
    publish(std::move(e));
    return w;
}

std::vector<Workload> SimulationEngine::generateWorkloads(const GenerateWorkloadsRequest& req) {
    if (req.count == 0 || req.count > 64)
        throw SimError(ErrorCode::InvalidArgument, "generate count must be in [1, 64]");
    if (req.minBurstTicks == 0 || req.minBurstTicks > req.maxBurstTicks ||
        req.maxBurstTicks > workloads_.limits().maxBurstTicks)
        throw SimError(ErrorCode::InvalidArgument, "invalid minBurstTicks / maxBurstTicks range");
    if (req.minPriority < 0 || req.maxPriority > 99 || req.minPriority > req.maxPriority)
        throw SimError(ErrorCode::InvalidArgument, "invalid minPriority / maxPriority range");
    validateEntityName("workload", req.prefix);

    std::vector<Id> targetVms;
    if (req.vmId) {
        const VirtualMachine& v = hypervisor_.vm(*req.vmId);
        if (v.state != VmState::Running)
            throw SimError(ErrorCode::InvalidState, "target VM '" + v.name + "' is not running");
        targetVms.push_back(v.id);
    } else {
        for (const VirtualMachine& v : hypervisor_.vms()) {
            if (!v.deleted && v.state == VmState::Running) targetVms.push_back(v.id);
        }
    }
    if (targetVms.empty())
        throw SimError(ErrorCode::InvalidState, "no running VMs available for workload generation");
    if (workloads_.all().size() + req.count > workloads_.limits().maxWorkloads)
        throw SimError(ErrorCode::CapacityExceeded, "workload limit would be exceeded");

    std::vector<Workload> created;
    created.reserve(req.count);
    const Tick baseTick = clock_.tick();
    for (std::uint32_t i = 0; i < req.count; ++i) {
        const Id vmId = targetVms[i % targetVms.size()];
        const std::uint64_t burst = rng_.uniform(req.minBurstTicks, req.maxBurstTicks);
        const Tick arrival = baseTick + (req.arrivalSpreadTicks > 0 ? rng_.uniform(0, req.arrivalSpreadTicks) : 0);
        const int prio = static_cast<int>(
            rng_.uniform(static_cast<std::uint64_t>(req.minPriority), static_cast<std::uint64_t>(req.maxPriority)));
        const std::string name = req.prefix + "-" + std::to_string(workloads_.all().size() + 1);

        const Workload& w = workloads_.create(vmId, name, burst, arrival, prio, true, std::nullopt, 100);
        const VirtualMachine& vm = hypervisor_.vm(vmId);
        SimEvent e = makeEvent(EventType::WorkloadCreated);
        e.vmId = w.vmId;
        e.hostId = vm.hostId;
        e.workloadId = w.id;
        e.value = w.burstTicks;
        e.detail = "workload '" + w.name + "' burst=" + std::to_string(w.burstTicks) + " (seeded RNG) arrival=t" +
                   std::to_string(w.arrivalTick) + " prio=" + std::to_string(w.priority);
        publish(std::move(e));
        created.push_back(w);
    }
    return created;
}

StepResult SimulationEngine::step(std::uint64_t ticks) {
    if (ticks == 0 || ticks > config_.maxTicksPerStep)
        throw SimError(ErrorCode::InvalidArgument,
                       "ticks must be in [1, " + std::to_string(config_.maxTicksPerStep) + "]");
    StepResult r;
    r.fromTick = clock_.tick();
    r.firstSeq = bus_.lastSeq() + 1;
    for (std::uint64_t i = 0; i < ticks; ++i) tickOnce();
    r.toTick = clock_.tick();
    r.lastSeq = bus_.lastSeq();
    return r;
}

const MigrationSession& SimulationEngine::startMigration(const MigrationConfig& cfg, bool runToCompletion) {
    return migration_.startMigration(cfg, runToCompletion, hosts_, hypervisor_, clock_.tick());
}

const MigrationSession& SimulationEngine::stepMigration(std::uint32_t steps) {
    return migration_.stepMigration(steps, hosts_, hypervisor_, clock_.tick());
}

const MigrationSession& SimulationEngine::pauseMigration() {
    return migration_.pauseMigration(clock_.tick());
}

const MigrationSession& SimulationEngine::resumeMigration() {
    return migration_.resumeMigration(clock_.tick());
}

const MigrationSession& SimulationEngine::cancelMigration() {
    return migration_.cancelMigration(hosts_, hypervisor_, clock_.tick());
}

// ---------------------------------------------------------------------------
// Tick pipeline (fixed, deterministic phase order)
//   1 admit arrivals  2 bind workloads->vCPUs  3 preempt cores if policy requires
//   4 dispatch vCPUs  5 execute 1 tick         6 verify invariants & advance clock
// ---------------------------------------------------------------------------

void SimulationEngine::tickOnce() {
    const Tick now = clock_.tick();
    admitArrivals(now);
    bindWorkloadsToVcpus(now);
    preemptCoresIfNeeded(now);
    bindWorkloadsToVcpus(now);
    dispatchVcpusToCores(now);
    executeCores(now);
    checkInvariants();
    clock_.advance();

    SimEvent e = makeEvent(EventType::TickAdvanced);
    e.value = clock_.tick();
    e.detail = "t" + std::to_string(now) + " -> t" + std::to_string(clock_.tick());
    publish(std::move(e));
}

void SimulationEngine::admitArrivals(Tick now) {
    for (Workload& w : workloads_.all()) {
        if (w.state != WorkloadState::Pending || w.arrivalTick > now) continue;
        w.state = WorkloadState::Ready;
        w.readyOrderSeq = nextReadyOrderSeq_++;
        SimEvent e = makeEvent(EventType::WorkloadArrived);
        e.vmId = w.vmId;
        e.workloadId = w.id;
        e.detail = "workload '" + w.name + "' arrived (ready queue)";
        publish(std::move(e));
    }
}

double SimulationEngine::minActiveVirtualRuntime(Id hostId) const noexcept {
    double minVr = std::numeric_limits<double>::max();
    bool any = false;
    for (const VirtualCpu& v : hypervisor_.vcpus()) {
        if (v.hostId != hostId) continue;
        if (v.state == VcpuState::Ready || v.state == VcpuState::Running) {
            minVr = std::min(minVr, v.virtualRuntime);
            any = true;
        }
    }
    return any ? minVr : 0.0;
}

bool SimulationEngine::coreAllowedForVcpu(const PhysicalCore& core, const VirtualCpu& vcpu) const noexcept {
    if (vcpu.affinityCores.empty()) return true;
    return std::find(vcpu.affinityCores.begin(), vcpu.affinityCores.end(), core.id) != vcpu.affinityCores.end();
}

void SimulationEngine::bindWorkloadsToVcpus(Tick now) {
    for (VirtualMachine& vm : hypervisor_.vms()) {
        if (vm.deleted || vm.state != VmState::Running) continue;
        std::vector<const Workload*> ready;
        for (const Workload& w : workloads_.all())
            if (w.vmId == vm.id && w.state == WorkloadState::Ready && !w.vcpuId) ready.push_back(&w);
        if (ready.empty()) continue;
        scheduler_->orderReadyQueue(ready, now);

        const double hostMinVr = minActiveVirtualRuntime(vm.hostId);

        // First bind workloads that explicitly target a specific idle vCPU.
        std::vector<bool> bound(ready.size(), false);
        for (std::size_t i = 0; i < ready.size(); ++i) {
            if (!ready[i]->targetVcpuId) continue;
            VirtualCpu& vcpu = hypervisor_.vcpu(*ready[i]->targetVcpuId);
            if (vcpu.state != VcpuState::Idle) continue;
            Workload& w = workloads_.get(ready[i]->id);
            bound[i] = true;
            w.vcpuId = vcpu.id;
            vcpu.workloadId = w.id;
            vcpu.state = VcpuState::Ready;
            vcpu.quantumUsedTicks = 0;
            vcpu.readyOrderSeq = nextReadyOrderSeq_++;
            vcpu.virtualRuntime = std::max(vcpu.virtualRuntime, hostMinVr);

            SimEvent e = makeEvent(EventType::WorkloadAssigned);
            e.hostId = vm.hostId;
            e.vmId = vm.id;
            e.vcpuId = vcpu.id;
            e.workloadId = w.id;
            e.detail = "workload '" + w.name + "' bound to " + vm.name + "/vcpu" + std::to_string(vcpu.index);
            publish(std::move(e));
        }

        // Then bind remaining untargeted ready workloads to lowest-index idle vCPUs.
        std::size_t next = 0;
        for (Id vcpuId : vm.vcpuIds) {
            while (next < ready.size() && (bound[next] || ready[next]->targetVcpuId.has_value())) ++next;
            if (next >= ready.size()) break;
            VirtualCpu& vcpu = hypervisor_.vcpu(vcpuId);
            if (vcpu.state != VcpuState::Idle) continue;
            Workload& w = workloads_.get(ready[next]->id);
            bound[next++] = true;
            w.vcpuId = vcpu.id;
            vcpu.workloadId = w.id;
            vcpu.state = VcpuState::Ready;
            vcpu.quantumUsedTicks = 0;
            vcpu.readyOrderSeq = nextReadyOrderSeq_++;
            vcpu.virtualRuntime = std::max(vcpu.virtualRuntime, hostMinVr);

            SimEvent e = makeEvent(EventType::WorkloadAssigned);
            e.hostId = vm.hostId;
            e.vmId = vm.id;
            e.vcpuId = vcpu.id;
            e.workloadId = w.id;
            e.detail = "workload '" + w.name + "' bound to " + vm.name + "/vcpu" + std::to_string(vcpu.index);
            publish(std::move(e));
        }
    }
}

void SimulationEngine::preemptCoresIfNeeded(Tick now) {
    for (Host& host : hosts_.hosts()) {
        // Count idle cores that are not disabled or switching.
        std::size_t freeCores = 0;
        for (const PhysicalCore& c : host.cores) {
            if (c.state == CoreState::Idle && !c.vcpuId) ++freeCores;
        }

        // Collect waiting Ready vCPUs on this host (not currently reserved by a switching core).
        auto collectWaiting = [&]() {
            std::vector<SchedulableCandidate> waiting;
            for (const VirtualCpu& vcpu : hypervisor_.vcpus()) {
                if (vcpu.state != VcpuState::Ready || !vcpu.workloadId || vcpu.coreId) continue;
                const VirtualMachine& vm = hypervisor_.vm(vcpu.vmId);
                if (vm.deleted || vm.state != VmState::Running || vm.hostId != host.id) continue;
                waiting.push_back({&workloads_.get(*vcpu.workloadId), &vcpu});
            }
            scheduler_->orderCandidates(waiting, now);
            return waiting;
        };

        for (PhysicalCore& core : host.cores) {
            if (!core.vcpuId || core.state != CoreState::Executing) continue;
            VirtualCpu& runningVcpu = hypervisor_.vcpu(*core.vcpuId);
            Workload& runningWl = workloads_.get(*runningVcpu.workloadId);
            SchedulableCandidate runningCand{&runningWl, &runningVcpu};

            auto waiting = collectWaiting();
            // Filter waiting candidates that are allowed on this core and are not already going to be served by freeCores.
            const SchedulableCandidate* bestWaiting = nullptr;
            if (waiting.size() > freeCores) {
                for (std::size_t i = freeCores; i < waiting.size(); ++i) {
                    if (coreAllowedForVcpu(core, *waiting[i].vcpu)) {
                        bestWaiting = &waiting[i];
                        break;
                    }
                }
            }

            // Also check if there is an unbound Ready workload on the same VM waiting for this vCPU!
            VirtualCpu syntheticVcpu = runningVcpu;
            syntheticVcpu.quantumUsedTicks = 0;
            syntheticVcpu.readyOrderSeq = nextReadyOrderSeq_;
            SchedulableCandidate unboundCand{};
            bool hasUnboundOnSameVm = false;
            if (!bestWaiting) {
                std::vector<const Workload*> vmReady;
                for (const Workload& w : workloads_.all()) {
                    if (w.vmId == runningVcpu.vmId && w.state == WorkloadState::Ready && !w.vcpuId &&
                        (!w.targetVcpuId || *w.targetVcpuId == runningVcpu.id)) {
                        vmReady.push_back(&w);
                    }
                }
                if (!vmReady.empty()) {
                    scheduler_->orderReadyQueue(vmReady, now);
                    unboundCand.workload = vmReady.front();
                    syntheticVcpu.priority = vmReady.front()->priority;
                    syntheticVcpu.weight = vmReady.front()->weight;
                    unboundCand.vcpu = &syntheticVcpu;
                    bestWaiting = &unboundCand;
                    hasUnboundOnSameVm = true;
                }
            }

            const PreemptReason reason = scheduler_->checkPreemption(runningCand, bestWaiting, now);
            if (reason == PreemptReason::None) {
                // If quantum expired but nobody is waiting, reset slice counter and continue running.
                if (scheduler_->quantumTicks() && runningVcpu.quantumUsedTicks >= *scheduler_->quantumTicks()) {
                    runningVcpu.quantumUsedTicks = 0;
                }
                continue;
            }

            // Preempt runningVcpu from core!
            const VirtualMachine& vm = hypervisor_.vm(runningVcpu.vmId);
            core.vcpuId.reset();
            core.state = CoreState::Idle;
            runningVcpu.coreId.reset();
            runningVcpu.quantumUsedTicks = 0;
            runningVcpu.readyOrderSeq = nextReadyOrderSeq_++;
            ++runningVcpu.preemptions;

            SimEvent preEv = makeEvent(EventType::VcpuPreempted);
            preEv.hostId = host.id;
            preEv.coreId = core.id;
            preEv.vmId = vm.id;
            preEv.vcpuId = runningVcpu.id;
            preEv.workloadId = runningWl.id;
            preEv.value = runningWl.remainingTicks;
            preEv.detail = vm.name + "/vcpu" + std::to_string(runningVcpu.index) + " preempted on " +
                           host.name + "/core" + std::to_string(core.index) + " (" +
                           toString(preemptToSwitchReason(reason)) + ")";
            publish(std::move(preEv));

            if (hasUnboundOnSameVm && bestWaiting && bestWaiting->workload) {
                // Swap the workload on this vCPU so intra-VM workloads can time-slice on a single-vCPU VM.
                Workload& nextWl = workloads_.get(bestWaiting->workload->id);
                runningWl.state = WorkloadState::Ready;
                runningWl.readyOrderSeq = nextReadyOrderSeq_++;
                runningWl.vcpuId.reset();

                nextWl.vcpuId = runningVcpu.id;
                runningVcpu.workloadId = nextWl.id;
                runningVcpu.state = VcpuState::Ready;
                if (scheduler_->config().contextSwitchOverheadTicks == 0) {
                    recordContextSwitch(host.id, core, runningVcpu.id, runningVcpu.id,
                                        preemptToSwitchReason(reason), 0);
                } else {
                    core.lastVcpuId.reset();
                }

                SimEvent bindEv = makeEvent(EventType::WorkloadAssigned);
                bindEv.hostId = host.id;
                bindEv.vmId = vm.id;
                bindEv.vcpuId = runningVcpu.id;
                bindEv.workloadId = nextWl.id;
                bindEv.detail = "workload '" + nextWl.name + "' bound to " + vm.name + "/vcpu" +
                                std::to_string(runningVcpu.index);
                publish(std::move(bindEv));
            } else {
                runningWl.state = WorkloadState::Ready;
                runningVcpu.state = VcpuState::Ready;
            }

            SimEvent rdyEv = makeEvent(EventType::VcpuReady);
            rdyEv.hostId = host.id;
            rdyEv.vmId = vm.id;
            rdyEv.vcpuId = runningVcpu.id;
            rdyEv.workloadId = runningVcpu.workloadId;
            rdyEv.detail = vm.name + "/vcpu" + std::to_string(runningVcpu.index) + " returned to ready queue";
            publish(std::move(rdyEv));
        }
    }
}

void SimulationEngine::recordContextSwitch(Id hostId, PhysicalCore& core, std::optional<Id> prevVcpuId,
                                           std::optional<Id> nextVcpuId, ContextSwitchReason reason,
                                           std::uint64_t overheadTicks) {
    ContextSwitchRecord rec;
    rec.id = static_cast<Id>(contextSwitches_.size() + 1);
    rec.hostId = hostId;
    rec.coreId = core.id;
    rec.prevVcpuId = prevVcpuId;
    rec.nextVcpuId = nextVcpuId;
    rec.tick = clock_.tick();
    rec.timeUs = clock_.nowUs();
    rec.reason = reason;
    rec.overheadTicks = overheadTicks;
    contextSwitches_.push_back(rec);
    ++core.contextSwitches;
    if (nextVcpuId) ++hypervisor_.vcpu(*nextVcpuId).contextSwitches;
}

void SimulationEngine::dispatchVcpusToCores(Tick now) {
    const std::uint64_t overhead = scheduler_->config().contextSwitchOverheadTicks;
    for (Host& host : hosts_.hosts()) {
        std::vector<SchedulableCandidate> waiting;
        for (const VirtualCpu& vcpu : hypervisor_.vcpus()) {
            if (vcpu.state != VcpuState::Ready || !vcpu.workloadId || vcpu.coreId) continue;
            const VirtualMachine& vm = hypervisor_.vm(vcpu.vmId);
            if (vm.deleted || vm.state != VmState::Running || vm.hostId != host.id) continue;
            waiting.push_back({&workloads_.get(*vcpu.workloadId), &vcpu});
        }
        if (waiting.empty()) continue;
        scheduler_->orderCandidates(waiting, now);

        std::vector<bool> taken(waiting.size(), false);
        for (PhysicalCore& core : host.cores) {
            if (core.state != CoreState::Idle || core.vcpuId) continue;
            std::size_t chosen = waiting.size();
            for (std::size_t i = 0; i < waiting.size(); ++i) {
                if (!taken[i] && coreAllowedForVcpu(core, *waiting[i].vcpu)) {
                    chosen = i;
                    break;
                }
            }
            if (chosen >= waiting.size()) continue;
            taken[chosen] = true;

            VirtualCpu& vcpu = hypervisor_.vcpu(waiting[chosen].vcpu->id);
            if (vcpu.coreId)
                invariant("vcpu " + std::to_string(vcpu.id) + " already mapped to core " + std::to_string(*vcpu.coreId));

            const VirtualMachine& vm = hypervisor_.vm(vcpu.vmId);
            Workload& w = workloads_.get(*vcpu.workloadId);

            // Detect core migration if this vCPU previously ran on a different core.
            if (vcpu.lastCoreId.has_value() && *vcpu.lastCoreId != core.id) {
                ++vcpu.migrations;
                SimEvent mig = makeEvent(EventType::VcpuMigrated);
                mig.hostId = host.id;
                mig.coreId = core.id;
                mig.vmId = vm.id;
                mig.vcpuId = vcpu.id;
                mig.workloadId = w.id;
                mig.value = *vcpu.lastCoreId;
                mig.detail = vm.name + "/vcpu" + std::to_string(vcpu.index) + " migrated from core id " +
                             std::to_string(*vcpu.lastCoreId) + " to " + host.name + "/core" + std::to_string(core.index);
                publish(std::move(mig));
            }

            // Detect context switch: occurs when switching between different vCPUs on a core or when overhead > 0.
            const bool switchedVcpu = core.lastVcpuId.has_value() && *core.lastVcpuId != vcpu.id;
            const bool hasSwitch = switchedVcpu || (overhead > 0 && core.lastVcpuId != vcpu.id);
            if (hasSwitch) {
                ContextSwitchReason reason = ContextSwitchReason::SchedulerSelection;
                if (vcpu.preemptions > 0 && scheduler_->algorithm() == SchedulerAlgorithm::RoundRobin)
                    reason = ContextSwitchReason::QuantumExpired;
                else if (scheduler_->algorithm() == SchedulerAlgorithm::Priority && scheduler_->config().preemptive)
                    reason = ContextSwitchReason::PriorityPreemption;

                recordContextSwitch(host.id, core, core.lastVcpuId, vcpu.id, reason, overhead);

                if (overhead > 0) {
                    core.state = CoreState::Switching;
                    core.switchingFromVcpuId = core.lastVcpuId;
                    core.switchingToVcpuId = vcpu.id;
                    core.switchRemainingTicks = overhead;
                    vcpu.coreId = core.id;  // Reserved for this core during switching.

                    SimEvent csStart = makeEvent(EventType::ContextSwitchStarted);
                    csStart.hostId = host.id;
                    csStart.coreId = core.id;
                    csStart.vmId = vm.id;
                    csStart.vcpuId = vcpu.id;
                    csStart.workloadId = w.id;
                    csStart.value = overhead;
                    csStart.detail = host.name + "/core" + std::to_string(core.index) +
                                     " context switch started -> " + vm.name + "/vcpu" + std::to_string(vcpu.index) +
                                     " (overhead=" + std::to_string(overhead) + "t)";
                    publish(std::move(csStart));
                    continue;
                }
            }

            core.vcpuId = vcpu.id;
            core.lastVcpuId = vcpu.id;
            core.state = CoreState::Executing;
            vcpu.coreId = core.id;
            vcpu.lastCoreId = core.id;
            vcpu.state = VcpuState::Running;
            w.state = WorkloadState::Running;
            if (!w.firstRunTick) w.firstRunTick = now;

            SimEvent e = makeEvent(EventType::VcpuDispatched);
            e.hostId = host.id;
            e.coreId = core.id;
            e.vmId = vm.id;
            e.vcpuId = vcpu.id;
            e.workloadId = w.id;
            e.detail = vm.name + "/vcpu" + std::to_string(vcpu.index) + " -> " + host.name + "/core" + std::to_string(core.index);
            publish(std::move(e));
        }
    }
}

void SimulationEngine::appendTimelineTick(const PhysicalCore& core, Tick tick, CoreState state,
                                          std::optional<Id> vcpuId, std::optional<Id> vmId,
                                          std::optional<Id> workloadId) {
    for (auto it = timeline_.rbegin(); it != timeline_.rend(); ++it) {
        if (it->coreId != core.id) continue;
        if (it->endTick == tick && it->state == state && it->vcpuId == vcpuId && it->workloadId == workloadId) {
            it->endTick = tick + 1;
            return;
        }
        break;
    }
    CoreTimelineSegment seg;
    seg.hostId = core.hostId;
    seg.coreId = core.id;
    seg.coreIndex = core.index;
    seg.startTick = tick;
    seg.endTick = tick + 1;
    seg.state = state;
    seg.vcpuId = vcpuId;
    seg.vmId = vmId;
    seg.workloadId = workloadId;
    timeline_.push_back(seg);
}

void SimulationEngine::executeCores(Tick now) {
    // Increment waitTicks for all Ready vCPUs that are not currently running on a core.
    for (VirtualCpu& vcpu : hypervisor_.vcpus()) {
        if (vcpu.state == VcpuState::Ready) ++vcpu.waitTicks;
    }

    for (Host& host : hosts_.hosts()) {
        for (PhysicalCore& core : host.cores) {
            ++core.elapsedTicks;

            if (core.state == CoreState::Switching) {
                ++core.switchingTicks;
                std::optional<Id> targetVmId;
                std::optional<Id> targetWlId;
                if (core.switchingToVcpuId) {
                    const VirtualCpu& tv = hypervisor_.vcpu(*core.switchingToVcpuId);
                    targetVmId = tv.vmId;
                    targetWlId = tv.workloadId;
                }
                appendTimelineTick(core, now, CoreState::Switching, core.switchingToVcpuId, targetVmId, targetWlId);

                if (core.switchRemainingTicks > 0) --core.switchRemainingTicks;
                if (core.switchRemainingTicks == 0 && core.switchingToVcpuId) {
                    VirtualCpu& vcpu = hypervisor_.vcpu(*core.switchingToVcpuId);
                    const VirtualMachine& vm = hypervisor_.vm(vcpu.vmId);
                    Workload& w = workloads_.get(*vcpu.workloadId);

                    core.vcpuId = vcpu.id;
                    core.lastVcpuId = vcpu.id;
                    core.switchingFromVcpuId.reset();
                    core.switchingToVcpuId.reset();
                    core.state = CoreState::Executing;

                    vcpu.coreId = core.id;
                    vcpu.lastCoreId = core.id;
                    vcpu.state = VcpuState::Running;
                    w.state = WorkloadState::Running;
                    if (!w.firstRunTick) w.firstRunTick = now + 1;

                    SimEvent csDone = makeEvent(EventType::ContextSwitchCompleted);
                    csDone.hostId = host.id;
                    csDone.coreId = core.id;
                    csDone.vmId = vm.id;
                    csDone.vcpuId = vcpu.id;
                    csDone.workloadId = w.id;
                    csDone.detail = host.name + "/core" + std::to_string(core.index) +
                                    " context switch completed -> " + vm.name + "/vcpu" + std::to_string(vcpu.index);
                    publish(std::move(csDone));

                    SimEvent disp = makeEvent(EventType::VcpuDispatched);
                    disp.hostId = host.id;
                    disp.coreId = core.id;
                    disp.vmId = vm.id;
                    disp.vcpuId = vcpu.id;
                    disp.workloadId = w.id;
                    disp.detail = vm.name + "/vcpu" + std::to_string(vcpu.index) + " -> " +
                                  host.name + "/core" + std::to_string(core.index);
                    publish(std::move(disp));
                }
                continue;
            }

            if (!core.vcpuId) {
                if (core.state == CoreState::Idle) ++core.idleTicks;
                appendTimelineTick(core, now, core.state, std::nullopt, std::nullopt, std::nullopt);
                continue;
            }

            VirtualCpu& vcpu = hypervisor_.vcpu(*core.vcpuId);
            Workload& w = workloads_.get(*vcpu.workloadId);
            ++core.busyTicks;
            ++vcpu.runTicks;
            ++vcpu.quantumUsedTicks;
            vcpu.virtualRuntime += 100.0 / static_cast<double>(std::max<std::uint32_t>(1u, vcpu.weight));
            --w.remainingTicks;
            appendTimelineTick(core, now, CoreState::Executing, vcpu.id, vcpu.vmId, w.id);

            SimEvent ex = makeEvent(EventType::CoreExecuted);
            ex.hostId = host.id;
            ex.coreId = core.id;
            ex.vmId = vcpu.vmId;
            ex.vcpuId = vcpu.id;
            ex.workloadId = w.id;
            ex.value = w.remainingTicks;
            ex.detail = "core" + std::to_string(core.index) + " executed '" + w.name + "', remaining=" + std::to_string(w.remainingTicks);
            publish(std::move(ex));

            if (w.remainingTicks != 0) continue;
            w.state = WorkloadState::Completed;
            w.completionTick = clock_.tick() + 1;  // Finishes at the end of this tick.
            w.vcpuId.reset();
            SimEvent done = makeEvent(EventType::WorkloadCompleted);
            done.hostId = host.id;
            done.coreId = core.id;
            done.vmId = vcpu.vmId;
            done.vcpuId = vcpu.id;
            done.workloadId = w.id;
            done.value = *w.completionTick - w.arrivalTick;  // Turnaround in ticks.
            done.detail = "workload '" + w.name + "' completed; turnaround=" + std::to_string(*done.value) + " ticks";
            publish(std::move(done));

            vcpu.workloadId.reset();
            vcpu.coreId.reset();
            vcpu.state = VcpuState::Idle;
            vcpu.quantumUsedTicks = 0;
            core.vcpuId.reset();
            core.state = CoreState::Idle;
            SimEvent rel = makeEvent(EventType::VcpuReleased);
            rel.hostId = host.id;
            rel.coreId = core.id;
            rel.vmId = vcpu.vmId;
            rel.vcpuId = vcpu.id;
            rel.detail = "vcpu" + std::to_string(vcpu.index) + " released core" + std::to_string(core.index);
            publish(std::move(rel));
        }
    }
}

SimEvent SimulationEngine::makeEvent(EventType type) const {
    SimEvent e;
    e.type = type;
    e.tick = clock_.tick();
    e.timeUs = clock_.nowUs();
    return e;
}

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

SimulationMetrics SimulationEngine::computeMetrics() const {
    SimulationMetrics m;
    m.totalSimulatedTicks = clock_.tick();
    m.totalSimulatedTimeUs = clock_.nowUs();
    m.timestepUs = clock_.timestepUs();
    m.totalContextSwitches = contextSwitches_.size();

    std::uint64_t totalElapsed = 0;
    for (const Host& h : hosts_.hosts()) {
        HostMetricsSummary hm;
        hm.hostId = h.id;
        hm.name = h.name;
        hm.coreCount = static_cast<std::uint32_t>(h.cores.size());
        for (const PhysicalCore& c : h.cores) {
            CoreMetricsSummary cm;
            cm.coreId = c.id;
            cm.hostId = h.id;
            cm.index = c.index;
            cm.busyTicks = c.busyTicks;
            cm.idleTicks = c.idleTicks;
            cm.switchingTicks = c.switchingTicks;
            cm.elapsedTicks = c.elapsedTicks;
            cm.utilizationPct = c.utilization() * 100.0;
            cm.contextSwitches = c.contextSwitches;
            m.cores.push_back(cm);

            hm.busyTicks += c.busyTicks;
            hm.idleTicks += c.idleTicks;
            hm.switchingTicks += c.switchingTicks;
            hm.elapsedTicks += c.elapsedTicks;
            hm.contextSwitches += c.contextSwitches;
        }
        hm.utilizationPct = hm.elapsedTicks == 0 ? 0.0
                                                 : (static_cast<double>(hm.busyTicks) / static_cast<double>(hm.elapsedTicks)) * 100.0;
        m.hosts.push_back(hm);

        m.totalBusyTicks += hm.busyTicks;
        m.totalIdleTicks += hm.idleTicks;
        m.totalSwitchingTicks += hm.switchingTicks;
        totalElapsed += hm.elapsedTicks;
    }
    m.totalUtilizationPct = totalElapsed == 0 ? 0.0
                                              : (static_cast<double>(m.totalBusyTicks) / static_cast<double>(totalElapsed)) * 100.0;

    // vCPU metrics & Jain's Fairness Index over active/executed vCPUs.
    std::uint64_t totalWeight = 0;
    std::uint64_t totalVcpuRun = 0;
    for (const VirtualCpu& vc : hypervisor_.vcpus()) {
        const VirtualMachine& vm = hypervisor_.vms()[vc.vmId - 1];
        if (vm.deleted) continue;
        totalWeight += vc.weight;
        totalVcpuRun += vc.runTicks;
        m.totalPreemptions += vc.preemptions;
        m.totalVcpuMigrations += vc.migrations;
    }

    double sumNorm = 0.0;
    double sumNormSq = 0.0;
    std::size_t fairCount = 0;
    for (const VirtualCpu& vc : hypervisor_.vcpus()) {
        const VirtualMachine& vm = hypervisor_.vms()[vc.vmId - 1];
        if (vm.deleted) continue;
        VcpuMetricsSummary vmS;
        vmS.vcpuId = vc.id;
        vmS.vmId = vc.vmId;
        vmS.vmName = vm.name;
        vmS.index = vc.index;
        vmS.priority = vc.priority;
        vmS.weight = vc.weight;
        vmS.runTicks = vc.runTicks;
        vmS.waitTicks = vc.waitTicks;
        vmS.virtualRuntime = vc.virtualRuntime;
        vmS.contextSwitches = vc.contextSwitches;
        vmS.preemptions = vc.preemptions;
        vmS.migrations = vc.migrations;
        vmS.targetSharePct = totalWeight == 0 ? 0.0 : (static_cast<double>(vc.weight) / static_cast<double>(totalWeight)) * 100.0;
        vmS.actualSharePct = totalVcpuRun == 0 ? 0.0 : (static_cast<double>(vc.runTicks) / static_cast<double>(totalVcpuRun)) * 100.0;
        m.vcpus.push_back(vmS);

        if (vc.runTicks > 0 || vc.waitTicks > 0 || vc.state != VcpuState::Idle) {
            const double x = static_cast<double>(vc.runTicks) / static_cast<double>(std::max<std::uint32_t>(1u, vc.weight));
            sumNorm += x;
            sumNormSq += x * x;
            ++fairCount;
        }
    }
    if (fairCount > 0 && sumNormSq > 0.0) {
        m.jainFairnessIndex = (sumNorm * sumNorm) / (static_cast<double>(fairCount) * sumNormSq);
    } else {
        m.jainFairnessIndex = 1.0;
    }

    // Workload metrics.
    const double tickToMs = static_cast<double>(clock_.timestepUs()) / 1000.0;
    double sumWait = 0.0;
    double sumTat = 0.0;
    double sumResp = 0.0;
    std::uint32_t respCount = 0;
    for (const Workload& w : workloads_.all()) {
        ++m.totalWorkloads;
        switch (w.state) {
            case WorkloadState::Completed: ++m.completedWorkloads; break;
            case WorkloadState::Running: ++m.runningWorkloads; break;
            case WorkloadState::Ready: ++m.readyWorkloads; break;
            case WorkloadState::Pending: ++m.pendingWorkloads; break;
        }
        if (auto resp = w.responseTicks()) {
            sumResp += static_cast<double>(*resp);
            ++respCount;
        }
        if (w.state == WorkloadState::Completed) {
            sumTat += static_cast<double>(*w.turnaroundTicks());
            sumWait += static_cast<double>(*w.waitingTicks());
        }
    }
    if (m.completedWorkloads > 0) {
        m.avgTurnaroundTicks = sumTat / static_cast<double>(m.completedWorkloads);
        m.avgTurnaroundTimeMs = m.avgTurnaroundTicks * tickToMs;
        m.avgWaitingTicks = sumWait / static_cast<double>(m.completedWorkloads);
        m.avgWaitingTimeMs = m.avgWaitingTicks * tickToMs;
    }
    if (respCount > 0) {
        m.avgResponseTicks = sumResp / static_cast<double>(respCount);
        m.avgResponseTimeMs = m.avgResponseTicks * tickToMs;
    }
    if (m.totalSimulatedTicks > 0) {
        m.throughputPer100Ticks =
            (static_cast<double>(m.completedWorkloads) / static_cast<double>(m.totalSimulatedTicks)) * 100.0;
        const double simSeconds = static_cast<double>(m.totalSimulatedTimeUs) / 1000000.0;
        if (simSeconds > 0.0) m.throughputPerSec = static_cast<double>(m.completedWorkloads) / simSeconds;
    }
    return m;
}

// ---------------------------------------------------------------------------
// Invariants & digest
// ---------------------------------------------------------------------------

void SimulationEngine::checkInvariants() const {
    std::unordered_map<Id, Id> vcpuToCore;
    for (const Host& host : hosts_.hosts()) {
        std::uint64_t ram = 0;
        for (const VirtualMachine& vm : hypervisor_.vms())
            if (!vm.deleted && vm.hostId == host.id) ram += vm.ramMiB;
        if (ram != host.allocatedRamMiB || ram > host.ramMiB)
            invariant("host " + std::to_string(host.id) + " RAM accounting mismatch");

        for (const PhysicalCore& core : host.cores) {
            if (core.busyTicks + core.idleTicks + core.switchingTicks > core.elapsedTicks)
                invariant("core " + std::to_string(core.id) + " busy > elapsed");
            if (core.state == CoreState::Switching) {
                if (core.vcpuId.has_value())
                    invariant("core " + std::to_string(core.id) + " has active vcpuId while switching");
                if (core.switchingToVcpuId) {
                    const auto [it, inserted] = vcpuToCore.emplace(*core.switchingToVcpuId, core.id);
                    if (!inserted)
                        invariant("vcpu " + std::to_string(*core.switchingToVcpuId) + " mapped to cores " +
                                  std::to_string(it->second) + " and " + std::to_string(core.id) + " simultaneously");
                }
                continue;
            }
            if (!core.vcpuId) {
                if (core.state == CoreState::Executing)
                    invariant("core " + std::to_string(core.id) + " executing without vCPU");
                continue;
            }
            const auto [it, inserted] = vcpuToCore.emplace(*core.vcpuId, core.id);
            if (!inserted)
                invariant("vcpu " + std::to_string(*core.vcpuId) + " mapped to cores " + std::to_string(it->second) + " and " +
                          std::to_string(core.id) + " simultaneously");
            const VirtualCpu& vcpu = hypervisor_.vcpu(*core.vcpuId);
            if (vcpu.coreId != core.id)
                invariant("vcpu " + std::to_string(vcpu.id) + " / core " + std::to_string(core.id) + " mapping not symmetric");
            if (hypervisor_.vm(vcpu.vmId).hostId != host.id)
                invariant("vcpu " + std::to_string(vcpu.id) + " runs on a core of a foreign host");
        }
    }
    for (const VirtualCpu& vcpu : hypervisor_.vcpus()) {
        if (hypervisor_.vms()[vcpu.vmId - 1].deleted) continue;
        if (vcpu.coreId && vcpuToCore.find(vcpu.id) == vcpuToCore.end())
            invariant("vcpu " + std::to_string(vcpu.id) + " claims a core that does not reference it");
        const bool isSwitchingTarget = vcpu.coreId && hosts_.core(*vcpu.coreId).state == CoreState::Switching;
        if (!isSwitchingTarget && (vcpu.state == VcpuState::Running) != vcpu.coreId.has_value())
            invariant("vcpu " + std::to_string(vcpu.id) + " running-state / core mismatch");
        if ((vcpu.state == VcpuState::Idle) == vcpu.workloadId.has_value())
            invariant("vcpu " + std::to_string(vcpu.id) + " idle-state / workload mismatch");
    }
    for (const Workload& w : workloads_.all()) {
        const bool onCore = w.vcpuId && hypervisor_.vcpu(*w.vcpuId).state == VcpuState::Running;
        if ((w.state == WorkloadState::Running) != onCore)
            invariant("workload " + std::to_string(w.id) + " running-state mismatch");
        if (w.remainingTicks > w.burstTicks) invariant("workload " + std::to_string(w.id) + " remaining > burst");
    }
}

std::uint64_t SimulationEngine::stateDigest() const {
    Fnv1a f;
    f.u64(seed_);
    f.u64(clock_.tick());
    f.u64(clock_.nowUs());
    f.u64(static_cast<std::uint64_t>(scheduler_->algorithm()));
    for (const Host& h : hosts_.hosts()) {
        f.u64(h.id);
        f.str(h.name);
        f.u64(h.ramMiB);
        f.u64(h.allocatedRamMiB);
        for (const PhysicalCore& c : h.cores) {
            f.u64(c.id);
            f.u64(static_cast<std::uint64_t>(c.state));
            f.opt(c.vcpuId);
            f.u64(c.busyTicks);
            f.u64(c.elapsedTicks);
        }
    }
    for (const VirtualMachine& vm : hypervisor_.vms()) {
        if (vm.deleted) continue;
        f.u64(vm.id);
        f.str(vm.name);
        f.u64(vm.hostId);
        f.u64(vm.ramMiB);
        f.u64(static_cast<std::uint64_t>(vm.state));
    }
    for (const VirtualCpu& v : hypervisor_.vcpus()) {
        if (hypervisor_.vms()[v.vmId - 1].deleted) continue;
        f.u64(v.id);
        f.u64(static_cast<std::uint64_t>(v.state));
        f.opt(v.workloadId);
        f.opt(v.coreId);
        f.u64(v.runTicks);
        f.u64(v.waitTicks);
    }
    for (const Workload& w : workloads_.all()) {
        f.u64(w.id);
        f.str(w.name);
        f.u64(w.burstTicks);
        f.u64(w.remainingTicks);
        f.u64(w.arrivalTick);
        f.u64(static_cast<std::uint64_t>(w.state));
        f.opt(w.vcpuId);
        f.u64(w.firstRunTick ? *w.firstRunTick + 1 : 0);
        f.u64(w.completionTick ? *w.completionTick + 1 : 0);
    }
    for (const SimEvent& e : bus_.since(0, bus_.retainedCount())) {
        f.u64(e.seq);
        f.u64(e.tick);
        f.u64(static_cast<std::uint64_t>(e.type));
        f.opt(e.hostId);
        f.opt(e.coreId);
        f.opt(e.vmId);
        f.opt(e.vcpuId);
        f.opt(e.workloadId);
        f.u64(e.value ? *e.value + 1 : 0);
    }
    return f.h;
}

}  // namespace virtusim
