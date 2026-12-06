#include "api/ApiController.hpp"

#include <algorithm>
#include <limits>
#include <set>
#include <unordered_map>

#include "api/Serialization.hpp"

namespace virtusim::api {

using nlohmann::json;

json errorBody(const std::string& code, const std::string& message) {
    return {{"error", {{"code", code}, {"message", message}}}};
}

namespace {

/// Transport-level error (malformed JSON, bad query string...).
struct ApiError {
    int status;
    std::string code;
    std::string message;
};

int httpStatusFor(ErrorCode code) {
    switch (code) {
        case ErrorCode::InvalidArgument: return 400;
        case ErrorCode::NotFound: return 404;
        case ErrorCode::CapacityExceeded: return 409;
        case ErrorCode::InvalidState: return 409;
        case ErrorCode::InvariantViolation: return 500;
    }
    return 500;
}

/// Strict request-body reader: rejects non-objects, unknown fields and wrong types.
class Body {
public:
    Body(const std::string& raw, std::initializer_list<const char*> allowed) {
        if (raw.find_first_not_of(" \t\r\n") == std::string::npos) {
            j_ = json::object();
        } else {
            try {
                j_ = json::parse(raw);
            } catch (const json::parse_error& e) {
                throw ApiError{400, "INVALID_JSON", std::string("request body is not valid JSON: ") + e.what()};
            }
        }
        if (!j_.is_object()) throw ApiError{400, "INVALID_JSON", "request body must be a JSON object"};
        const std::set<std::string> ok(allowed.begin(), allowed.end());
        for (auto it = j_.begin(); it != j_.end(); ++it)
            if (!ok.count(it.key())) throw SimError(ErrorCode::InvalidArgument, "unknown field '" + it.key() + "'");
    }

    const json& rawJson() const noexcept { return j_; }

    std::optional<std::string> str(const char* key) const {
        if (!j_.contains(key) || j_[key].is_null()) return std::nullopt;
        if (!j_[key].is_string())
            throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' must be a string");
        return j_[key].get<std::string>();
    }
    std::string requireStr(const char* key) const {
        auto v = str(key);
        if (!v) throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' is required");
        return *v;
    }
    std::optional<bool> boolean(const char* key) const {
        if (!j_.contains(key) || j_[key].is_null()) return std::nullopt;
        if (!j_[key].is_boolean())
            throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' must be a boolean");
        return j_[key].get<bool>();
    }
    std::optional<std::uint64_t> u64(const char* key,
                                     std::uint64_t max = std::numeric_limits<std::uint64_t>::max()) const {
        if (!j_.contains(key) || j_[key].is_null()) return std::nullopt;
        const json& v = j_[key];
        if (!v.is_number_unsigned()) {
            if (v.is_number_integer() && v.get<std::int64_t>() >= 0) {
                const auto u = static_cast<std::uint64_t>(v.get<std::int64_t>());
                if (u > max)
                    throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' is too large");
                return u;
            }
            throw SimError(ErrorCode::InvalidArgument,
                           std::string("field '") + key + "' must be a non-negative integer");
        }
        const auto n = v.get<std::uint64_t>();
        if (n > max) throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' is too large");
        return n;
    }
    std::uint64_t requireU64(const char* key,
                             std::uint64_t max = std::numeric_limits<std::uint64_t>::max()) const {
        auto v = u64(key, max);
        if (!v) throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' is required");
        return *v;
    }
    std::optional<double> num(const char* key) const {
        if (!j_.contains(key) || j_[key].is_null()) return std::nullopt;
        if (!j_[key].is_number())
            throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' must be a number");
        return j_[key].get<double>();
    }
    std::optional<std::int64_t> i64(const char* key) const {
        if (!j_.contains(key) || j_[key].is_null()) return std::nullopt;
        if (!j_[key].is_number_integer())
            throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' must be an integer");
        return j_[key].get<std::int64_t>();
    }
    std::optional<std::vector<std::uint64_t>> u64List(const char* key) const {
        if (!j_.contains(key) || j_[key].is_null()) return std::nullopt;
        if (!j_[key].is_array())
            throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' must be an array");
        std::vector<std::uint64_t> out;
        for (const auto& el : j_[key]) {
            if (!el.is_number_integer() || el.get<std::int64_t>() < 0)
                throw SimError(ErrorCode::InvalidArgument,
                               std::string("field '") + key + "' elements must be non-negative integers");
            out.push_back(el.get<std::uint64_t>());
        }
        return out;
    }
    std::optional<std::vector<Id>> idList(const char* key) const {
        if (!j_.contains(key) || j_[key].is_null()) return std::nullopt;
        if (!j_[key].is_array())
            throw SimError(ErrorCode::InvalidArgument, std::string("field '") + key + "' must be an array");
        std::vector<Id> out;
        for (const auto& el : j_[key]) {
            if (!el.is_number_integer() || el.get<std::int64_t>() <= 0)
                throw SimError(ErrorCode::InvalidArgument,
                               std::string("field '") + key + "' elements must be positive integer IDs");
            out.push_back(static_cast<Id>(el.get<std::uint64_t>()));
        }
        return out;
    }

private:
    json j_;
};

std::uint64_t parseQueryU64(const std::string& raw, const char* name, std::uint64_t def) {
    if (raw.empty()) return def;
    if (raw.find_first_not_of("0123456789") != std::string::npos || raw.size() > 19)
        throw ApiError{400, "INVALID_QUERY",
                       std::string("query parameter '") + name + "' must be a non-negative integer"};
    return std::stoull(raw);
}

constexpr std::uint64_t kU32Max = std::numeric_limits<std::uint32_t>::max();

}  // namespace

ApiController::ApiController(SimulationEngine& engine, ServerInfo info, persistence::Database* db)
    : engine_(engine), info_(std::move(info)), db_(db) {
    subscription_ = engine_.events().subscribe([this](const SimEvent& e) {
        if (broadcaster_) broadcaster_(json{{"type", "event"}, {"event", toJson(e)}}.dump());
    });
}

ApiController::~ApiController() { engine_.events().unsubscribe(subscription_); }

void ApiController::setBroadcaster(Broadcaster b) {
    std::lock_guard<std::mutex> lock(mutex_);
    broadcaster_ = std::move(b);
}

persistence::Database& ApiController::requireDb() {
    if (db_) return *db_;
    if (!fallbackDb_) {
        fallbackDb_ = std::make_unique<persistence::Database>(":memory:");
        fallbackDb_->migrate();
        info_.schemaVersion = fallbackDb_->schemaVersion();
        info_.databasePath = ":memory:";
    }
    return *fallbackDb_;
}

template <typename Fn>
ApiResponse ApiController::guarded(Fn&& fn) {
    std::lock_guard<std::mutex> lock(mutex_);
    try {
        return fn();
    } catch (const ApiError& e) {
        return {e.status, errorBody(e.code, e.message)};
    } catch (const SimError& e) {
        return {httpStatusFor(e.code()), errorBody(toString(e.code()), e.what())};
    } catch (const std::exception& e) {
        return {500, errorBody("INTERNAL", e.what())};
    }
}

std::string ApiController::snapshotMessage() const {
    return json{{"type", "snapshot"}, {"state", snapshotJson(engine_)}}.dump();
}

void ApiController::broadcastSnapshot() {
    if (broadcaster_) broadcaster_(snapshotMessage());
}

// ---- REST: Inspection -------------------------------------------------------

ApiResponse ApiController::health() {
    return guarded([&] {
        return ApiResponse{200,
                           {{"status", "ok"},
                            {"simulated", true},
                            {"product", "VIRTUSIM"},
                            {"version", info_.version},
                            {"protocol", kProtocolVersion},
                            {"schemaVersion", info_.schemaVersion},
                            {"database", info_.databasePath},
                            {"disclaimer",
                             "Pure simulation. No real hardware, VT-x, AMD-V or KVM is used or controlled."},
                            {"modules", modulesJson()}}};
    });
}

ApiResponse ApiController::state() {
    return guarded([&] { return ApiResponse{200, snapshotJson(engine_)}; });
}

ApiResponse ApiController::events(const std::string& sinceParam, const std::string& limitParam) {
    return guarded([&] {
        const std::uint64_t since = parseQueryU64(sinceParam, "since", 0);
        const std::uint64_t limit = std::min<std::uint64_t>(parseQueryU64(limitParam, "limit", 500), 5000);
        const EventBus& bus = engine_.events();
        json list = json::array();
        for (const auto& e : bus.since(since, static_cast<std::size_t>(limit))) list.push_back(toJson(e));
        const bool gap = since + 1 < bus.oldestRetainedSeq();
        return ApiResponse{200,
                           {{"epoch", bus.epoch()},
                            {"lastSeq", bus.lastSeq()},
                            {"oldestRetainedSeq", bus.oldestRetainedSeq()},
                            {"gap", gap},
                            {"events", list}}};
    });
}

ApiResponse ApiController::timeline() {
    return guarded([&] {
        json segs = json::array();
        for (const auto& s : engine_.timeline()) segs.push_back(toJson(s));
        json switches = json::array();
        for (const auto& cs : engine_.contextSwitches()) switches.push_back(toJson(cs));
        return ApiResponse{200,
                           {{"simulated", true},
                            {"tick", engine_.clock().tick()},
                            {"timeUs", engine_.clock().nowUs()},
                            {"timeline", segs},
                            {"contextSwitches", switches}}};
    });
}

ApiResponse ApiController::metrics() {
    return guarded([&] { return ApiResponse{200, toJson(engine_.computeMetrics())}; });
}

// ---- REST: Entities ---------------------------------------------------------

ApiResponse ApiController::createHost(const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "ramMiB", "cores"});
        CreateHostRequest req;
        req.name = b.requireStr("name");
        req.ramMiB = static_cast<std::uint32_t>(b.u64("ramMiB", kU32Max).value_or(req.ramMiB));
        if (auto c = b.u64("cores", kU32Max)) req.cores = static_cast<std::uint32_t>(*c);
        const Host& h = engine_.createHost(req);
        json result = toJson(h);
        broadcastSnapshot();
        return ApiResponse{201, {{"host", result}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::createVm(const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "hostId", "vcpus", "ramMiB", "priority", "weight", "startImmediately"});
        CreateVmRequest req;
        req.name = b.requireStr("name");
        req.hostId = static_cast<Id>(b.requireU64("hostId", kU32Max));
        req.vcpus = static_cast<std::uint32_t>(b.u64("vcpus", kU32Max).value_or(req.vcpus));
        req.ramMiB = static_cast<std::uint32_t>(b.u64("ramMiB", kU32Max).value_or(req.ramMiB));
        req.priority = static_cast<int>(b.u64("priority", 99).value_or(0));
        req.weight = static_cast<std::uint32_t>(b.u64("weight", 10000).value_or(100));
        req.startImmediately = b.boolean("startImmediately").value_or(true);
        const VirtualMachine& vm = engine_.createVm(req);
        json result = toJson(vm, engine_.hypervisor());
        broadcastSnapshot();
        return ApiResponse{201, {{"vm", result}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::vmLifecycle(Id vmId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"action"});
        const std::string action = b.requireStr("action");
        const VirtualMachine* vm = nullptr;
        if (action == "start") vm = &engine_.startVm(vmId);
        else if (action == "pause") vm = &engine_.pauseVm(vmId);
        else if (action == "suspend") vm = &engine_.suspendVm(vmId);
        else if (action == "resume") vm = &engine_.resumeVm(vmId);
        else if (action == "stop") vm = &engine_.stopVm(vmId);
        else throw SimError(ErrorCode::InvalidArgument,
                            "unknown vm lifecycle action '" + action + "' (expected start|pause|suspend|resume|stop)");
        json result = toJson(*vm, engine_.hypervisor());
        broadcastSnapshot();
        return ApiResponse{200, {{"vm", result}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::toggleCore(Id coreId) {
    return guarded([&] {
        const PhysicalCore& c = engine_.toggleCoreDisabled(coreId);
        broadcastSnapshot();
        return ApiResponse{200, {{"core", toJson(c)}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::configureCpuHypervisor(const std::string& body) {
    return guarded([&] {
        Body b(body, {"hypervisorType", "mode", "simulateTrapVmId", "instruction"});
        auto cv = engine_.cpuVirtTelemetry();
        HypervisorType ht = cv.hypervisorType;
        CpuVirtMode mode = cv.mode;
        if (auto htStr = b.str("hypervisorType")) {
            if (*htStr == "type1" || *htStr == "type1_bare_metal") ht = HypervisorType::Type1;
            else if (*htStr == "type2" || *htStr == "type2_hosted") ht = HypervisorType::Type2;
            else throw SimError(ErrorCode::InvalidArgument, "hypervisorType must be type1_bare_metal or type2_hosted");
        }
        if (auto mStr = b.str("mode")) {
            if (*mStr == "trap_and_emulate") mode = CpuVirtMode::TrapAndEmulate;
            else if (*mStr == "binary_translation") mode = CpuVirtMode::BinaryTranslation;
            else if (*mStr == "hardware_assisted") mode = CpuVirtMode::HardwareAssisted;
            else throw SimError(ErrorCode::InvalidArgument, "mode must be trap_and_emulate|binary_translation|hardware_assisted");
        }
        if (b.str("hypervisorType") || b.str("mode")) {
            engine_.configureHypervisor(ht, mode);
        }
        if (auto trapVmId = b.u64("simulateTrapVmId", kU32Max)) {
            engine_.simulateCpuTrap(static_cast<Id>(*trapVmId), b.str("instruction").value_or("CPUID"));
        }
        broadcastSnapshot();
        return ApiResponse{200, {{"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::snapshotVm(Id vmId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"label"});
        const std::string label = b.str("label").value_or("snap-t" + std::to_string(engine_.clock().tick()));
        const auto& snap = engine_.snapshotVm(vmId, label);
        broadcastSnapshot();
        return ApiResponse{201,
                           {{"snapshot",
                             {{"id", snap.id},
                              {"vmId", snap.vmId},
                              {"label", snap.label},
                              {"tick", snap.tick},
                              {"ramMiB", snap.ramMiB},
                              {"capturedState", toString(snap.capturedState)}}},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::restoreVmSnapshot(Id vmId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"snapshotId"});
        const Id snapId = static_cast<Id>(b.requireU64("snapshotId", kU32Max));
        const VirtualMachine& vm = engine_.restoreVmSnapshot(vmId, snapId);
        broadcastSnapshot();
        return ApiResponse{200, {{"vm", toJson(vm, engine_.hypervisor())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::cloneVm(Id vmId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "targetHostId"});
        const std::string name = b.requireStr("name");
        std::optional<Id> destHost;
        if (auto h = b.u64("targetHostId", kU32Max)) destHost = static_cast<Id>(*h);
        const VirtualMachine& cloned = engine_.cloneVm(vmId, name, destHost);
        broadcastSnapshot();
        return ApiResponse{201, {{"vm", toJson(cloned, engine_.hypervisor())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::resizeVm(Id vmId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"ramMiB"});
        const std::uint32_t ram = static_cast<std::uint32_t>(b.requireU64("ramMiB", kU32Max));
        const VirtualMachine& vm = engine_.resizeVm(vmId, ram);
        broadcastSnapshot();
        return ApiResponse{200, {{"vm", toJson(vm, engine_.hypervisor())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::blockWorkload(Id workloadId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"waitTicks"});
        const std::uint64_t ticks = b.u64("waitTicks", 1000).value_or(4);
        const Workload& w = engine_.blockWorkload(workloadId, ticks);
        broadcastSnapshot();
        return ApiResponse{200, {{"workload", toJson(w)}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::deleteVm(Id vmId) {
    return guarded([&] {
        engine_.deleteVm(vmId);
        broadcastSnapshot();
        return ApiResponse{200, {{"deletedVmId", vmId}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::addVcpu(Id vmId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"priority", "weight"});
        std::optional<int> prio;
        if (auto p = b.u64("priority", 99)) prio = static_cast<int>(*p);
        std::optional<std::uint32_t> wt;
        if (auto w = b.u64("weight", 10000)) wt = static_cast<std::uint32_t>(*w);
        const VirtualCpu& vc = engine_.addVcpu(vmId, prio, wt);
        json result = toJson(vc);
        broadcastSnapshot();
        return ApiResponse{201, {{"vcpu", result}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::configureVcpu(Id vcpuId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"priority", "weight", "affinityCores"});
        std::optional<int> prio;
        if (auto p = b.u64("priority", 99)) prio = static_cast<int>(*p);
        std::optional<std::uint32_t> wt;
        if (auto w = b.u64("weight", 10000)) wt = static_cast<std::uint32_t>(*w);
        auto aff = b.idList("affinityCores");
        const VirtualCpu& vc = engine_.configureVcpu(vcpuId, prio, wt, std::move(aff));
        json result = toJson(vc);
        broadcastSnapshot();
        return ApiResponse{200, {{"vcpu", result}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::createWorkload(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "targetVcpuId", "name", "burstTicks", "arrivalTick", "priority", "weight"});
        CreateWorkloadRequest req;
        req.vmId = static_cast<Id>(b.requireU64("vmId", kU32Max));
        if (auto tv = b.u64("targetVcpuId", kU32Max)) req.targetVcpuId = static_cast<Id>(*tv);
        req.name = b.requireStr("name");
        req.burstTicks = b.u64("burstTicks");
        req.arrivalTick = b.u64("arrivalTick");
        req.priority = static_cast<int>(b.u64("priority", 99).value_or(0));
        req.weight = static_cast<std::uint32_t>(b.u64("weight", 10000).value_or(100));
        const Workload& w = engine_.createWorkload(req);
        json result = toJson(w, &engine_.schedulerConfig());
        broadcastSnapshot();
        return ApiResponse{201, {{"workload", result}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::updateWorkload(Id workloadId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "targetVcpuId", "clearTargetVcpu", "name", "burstTicks", "arrivalTick", "priority", "weight"});
        UpdateWorkloadRequest req;
        if (auto v = b.u64("vmId", kU32Max)) req.vmId = static_cast<Id>(*v);
        if (b.rawJson().contains("targetVcpuId") && b.rawJson()["targetVcpuId"].is_null()) {
            req.clearTargetVcpu = true;
        } else if (auto tv = b.u64("targetVcpuId", kU32Max)) {
            req.targetVcpuId = static_cast<Id>(*tv);
        }
        if (auto cl = b.boolean("clearTargetVcpu")) req.clearTargetVcpu = *cl;
        req.name = b.str("name");
        req.burstTicks = b.u64("burstTicks");
        req.arrivalTick = b.u64("arrivalTick");
        if (auto p = b.u64("priority", 99)) req.priority = static_cast<int>(*p);
        if (auto w = b.u64("weight", 10000)) req.weight = static_cast<std::uint32_t>(*w);
        const Workload& wl = engine_.updateWorkload(workloadId, req);
        json result = toJson(wl, &engine_.schedulerConfig());
        broadcastSnapshot();
        return ApiResponse{200, {{"workload", result}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::deleteWorkload(Id workloadId) {
    return guarded([&] {
        engine_.deleteWorkload(workloadId);
        broadcastSnapshot();
        return ApiResponse{200, {{"deletedWorkloadId", workloadId}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::clearWorkloads() {
    return guarded([&] {
        const std::uint32_t removed = engine_.clearWorkloads();
        broadcastSnapshot();
        return ApiResponse{200, {{"clearedCount", removed}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::generateWorkloads(const std::string& body) {
    return guarded([&] {
        Body b(body,
               {"vmId", "count", "minBurstTicks", "maxBurstTicks", "arrivalSpreadTicks", "minPriority", "maxPriority", "prefix"});
        GenerateWorkloadsRequest req;
        if (auto v = b.u64("vmId", kU32Max)) req.vmId = static_cast<Id>(*v);
        req.count = static_cast<std::uint32_t>(b.u64("count", 64).value_or(4));
        req.minBurstTicks = b.u64("minBurstTicks").value_or(2);
        req.maxBurstTicks = b.u64("maxBurstTicks").value_or(10);
        req.arrivalSpreadTicks = b.u64("arrivalSpreadTicks", 10000).value_or(6);
        req.minPriority = static_cast<int>(b.u64("minPriority", 99).value_or(0));
        req.maxPriority = static_cast<int>(b.u64("maxPriority", 99).value_or(10));
        req.prefix = b.str("prefix").value_or("gen");
        const auto list = engine_.generateWorkloads(req);
        json arr = json::array();
        for (const auto& w : list) arr.push_back(toJson(w, &engine_.schedulerConfig()));
        broadcastSnapshot();
        return ApiResponse{201, {{"workloads", arr}, {"state", snapshotJson(engine_)}}};
    });
}

// ---- REST: Scheduler & Simulation Control -----------------------------------

ApiResponse ApiController::configureScheduler(const std::string& body) {
    return guarded([&] {
        Body b(body, {"algorithm", "quantumTicks", "preemptive", "higherNumberHigherPriority",
                      "contextSwitchOverheadTicks", "agingEnabled", "agingIntervalTicks"});
        SchedulerConfig cfg = engine_.schedulerConfig();
        if (auto alg = b.str("algorithm")) cfg.algorithm = parseSchedulerAlgorithm(*alg);
        if (auto q = b.u64("quantumTicks", 1000)) cfg.quantumTicks = *q;
        if (auto p = b.boolean("preemptive")) cfg.preemptive = *p;
        if (auto d = b.boolean("higherNumberHigherPriority")) cfg.higherNumberHigherPriority = *d;
        if (auto ov = b.u64("contextSwitchOverheadTicks", 20)) cfg.contextSwitchOverheadTicks = *ov;
        if (auto ag = b.boolean("agingEnabled")) cfg.agingEnabled = *ag;
        if (auto ai = b.u64("agingIntervalTicks", 500)) cfg.agingIntervalTicks = *ai;
        engine_.setSchedulerConfig(cfg);
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"schedulerConfig", toJson(engine_.schedulerConfig())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::step(const std::string& body) {
    return guarded([&] {
        Body b(body, {"ticks"});
        const StepResult r = engine_.step(b.u64("ticks").value_or(1));
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"step",
              {{"fromTick", r.fromTick}, {"toTick", r.toTick}, {"firstSeq", r.firstSeq}, {"lastSeq", r.lastSeq}}},
             {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::simulationControl(const std::string& body) {
    return guarded([&] {
        Body b(body, {"action"});
        const std::string action = b.requireStr("action");
        if (action == "start") engine_.startSimulation();
        else if (action == "pause") engine_.pauseSimulation();
        else if (action == "resume") engine_.resumeSimulation();
        else if (action == "stop") engine_.stopSimulation();
        else throw SimError(ErrorCode::InvalidArgument, "unknown simulation control action '" + action + "' (expected start|pause|resume|stop)");
        broadcastSnapshot();
        return ApiResponse{200, {{"runState", toString(engine_.runState())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::reset(const std::string& body) {
    return guarded([&] {
        Body b(body, {"seed", "timestepUs"});
        engine_.reset(b.u64("seed"), b.u64("timestepUs", 1000000));
        broadcastSnapshot();
        return ApiResponse{200, {{"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::loadPreset(const std::string& body) {
    return guarded([&] {
        Body b(body, {"preset", "seed"});
        const std::string preset = b.str("preset").value_or("default-lab");
        const std::uint64_t seed = b.u64("seed").value_or(engine_.seed());
        engine_.reset(seed);

        if (preset == "default-lab" || preset == "contention-lab") {
            engine_.createHost({"host-a", 16384, 4});
            engine_.createHost({"host-b", 16384, 4});
            engine_.createVm({"web-01", 1, 2, 2048, 2, 100, true});
            engine_.createVm({"db-01", 1, 3, 4096, 1, 200, true});
            engine_.createVm({"analytics-01", 1, 2, 2048, 5, 50, true});
            engine_.createVm({"batch-01", 2, 3, 4096, 4, 100, true});
            engine_.createVm({"cache-01", 2, 2, 2048, 1, 150, true});

            const struct {
                Id vmId;
                const char* name;
                std::uint64_t burst;
                Tick arrival;
                int prio;
                std::uint32_t weight;
            } jobs[] = {
                {1, "http-ingress", 6, 0, 3, 100},
                {1, "tls-handshake", 4, 0, 2, 100},
                {2, "tx-commit", 8, 0, 1, 200},
                {2, "index-scan", 5, 1, 2, 200},
                {2, "wal-flush", 3, 2, 1, 200},
                {3, "etl-rollup", 9, 0, 6, 50},
                {3, "parquet-write", 7, 1, 5, 50},
                {4, "ml-featurize", 8, 0, 4, 100},
                {4, "batch-reduce", 6, 1, 5, 100},
                {5, "kv-evict", 3, 0, 1, 150},
                {5, "hotkey-rebalance", 4, 2, 2, 150},
            };
            for (const auto& j : jobs) {
                CreateWorkloadRequest w;
                w.vmId = j.vmId;
                w.name = j.name;
                w.burstTicks = j.burst;
                w.arrivalTick = j.arrival;
                w.priority = j.prio;
                w.weight = j.weight;
                engine_.createWorkload(w);
            }
        } else if (preset == "single-host-contention") {
            engine_.createHost({"host-a", 16384, 4});
            engine_.createVm({"vm-high", 1, 2, 2048, 1, 200, true});
            engine_.createVm({"vm-med", 1, 2, 2048, 5, 100, true});
            engine_.createVm({"vm-low", 1, 2, 2048, 9, 50, true});
            for (int i = 0; i < 6; ++i) {
                CreateWorkloadRequest w;
                w.vmId = static_cast<Id>((i % 3) + 1);
                w.name = "task-" + std::to_string(i + 1);
                w.burstTicks = static_cast<std::uint64_t>(3 + (i * 2) % 7);
                w.arrivalTick = static_cast<Tick>(i / 3);
                w.priority = (i % 3 == 0) ? 1 : (i % 3 == 1 ? 5 : 9);
                w.weight = (i % 3 == 0) ? 200 : (i % 3 == 1 ? 100 : 50);
                engine_.createWorkload(w);
            }
        } else {
            throw SimError(ErrorCode::InvalidArgument,
                           "unknown preset '" + preset + "' (expected default-lab|contention-lab|single-host-contention)");
        }
        broadcastSnapshot();
        return ApiResponse{200, {{"preset", preset}, {"state", snapshotJson(engine_)}}};
    });
}

// ---- REST: SQLite Experiments & Multi-Algorithm Comparison --------------

namespace {

json runToJson(const persistence::ExperimentRunRecord& r) {
    auto parseOr = [](const std::string& raw, json fb) -> json {
        if (raw.empty()) return fb;
        try {
            return json::parse(raw);
        } catch (...) {
            return fb;
        }
    };
    return {{"id", r.id},
            {"experimentId", r.experimentId},
            {"ownerUserId", r.ownerUserId ? json(*r.ownerUserId) : json(nullptr)},
            {"runNumber", r.runNumber},
            {"engineVersion", r.engineVersion},
            {"seed", r.seed},
            {"algorithm", r.algorithm},
            {"config", parseOr(r.configJson, json::object())},
            {"workloads", parseOr(r.workloadsJson, json::array())},
            {"metrics", parseOr(r.metricsJson, json::object())},
            {"results", parseOr(r.resultsJson, json::object())},
            {"status", r.status},
            {"digest", r.digest},
            {"startedAt", r.startedAt},
            {"completedAt", r.completedAt}};
}

json versionToJson(const persistence::ExperimentVersionRecord& v) {
    auto parseOr = [](const std::string& raw, json fb) -> json {
        if (raw.empty()) return fb;
        try {
            return json::parse(raw);
        } catch (...) {
            return fb;
        }
    };
    return {{"id", v.id},
            {"experimentId", v.experimentId},
            {"ownerUserId", v.ownerUserId ? json(*v.ownerUserId) : json(nullptr)},
            {"versionNumber", v.versionNumber},
            {"config", parseOr(v.configJson, json::object())},
            {"workloads", parseOr(v.workloadsJson, json::array())},
            {"notes", v.notes},
            {"createdAt", v.createdAt}};
}

void replaySavedTopology(SimulationEngine& targetSim, const json& savedWorkloads, const json& savedResults, const json& savedState) {
    SecurityPolicy replayPolicy = targetSim.security().policy();
    replayPolicy.enforceVcpuQuotas = false;
    replayPolicy.enforceMemoryQuotas = false;
    replayPolicy.enforceWorkloadQuotas = false;
    targetSim.security().updatePolicy(replayPolicy, 0, 0);

    const json hostsJson =
        (savedResults.is_object() && savedResults.contains("hosts") && savedResults["hosts"].is_array() &&
         !savedResults["hosts"].empty())
            ? savedResults["hosts"]
            : ((savedState.is_object() && savedState.contains("hosts") && savedState["hosts"].is_array())
                   ? savedState["hosts"]
                   : json::array());
    const json vmsJson =
        (savedResults.is_object() && savedResults.contains("vms") && savedResults["vms"].is_array() &&
         !savedResults["vms"].empty())
            ? savedResults["vms"]
            : ((savedState.is_object() && savedState.contains("vms") && savedState["vms"].is_array())
                   ? savedState["vms"]
                   : json::array());
    const json wlsJson = (savedWorkloads.is_array() && !savedWorkloads.empty())
                             ? savedWorkloads
                             : ((savedState.is_object() && savedState.contains("workloads") && savedState["workloads"].is_array())
                                    ? savedState["workloads"]
                                    : json::array());

    std::unordered_map<Id, Id> hostIdMap;
    std::unordered_map<Id, Id> coreIdMap;
    std::unordered_map<Id, Id> vmIdMap;
    std::unordered_map<Id, Id> vcpuIdMap;

    for (const auto& h : hostsJson) {
        if (!h.is_object()) continue;
        const Id oldHostId = h.value("id", static_cast<Id>(0));
        const std::string hName = h.value("name", std::string("host-replay"));
        const std::uint32_t ramMiB = h.value("ramMiB", 16384u);
        const auto& coresArr = h.contains("cores") && h["cores"].is_array() ? h["cores"] : json::array();
        const std::uint32_t coreCount = std::max<std::uint32_t>(1u, static_cast<std::uint32_t>(coresArr.size()));
        const Host& createdHost = targetSim.createHost({hName, ramMiB, coreCount});
        if (oldHostId != 0) hostIdMap[oldHostId] = createdHost.id;
        for (std::size_t i = 0; i < coresArr.size() && i < createdHost.cores.size(); ++i) {
            const auto& cObj = coresArr[i];
            if (!cObj.is_object()) continue;
            const Id oldCoreId = cObj.value("id", static_cast<Id>(0));
            if (oldCoreId != 0) coreIdMap[oldCoreId] = createdHost.cores[i].id;
            if (cObj.value("state", std::string("")) == "disabled") {
                targetSim.toggleCoreDisabled(createdHost.cores[i].id);
            }
        }
    }

    for (const auto& v : vmsJson) {
        if (!v.is_object()) continue;
        const Id oldVmId = v.value("id", static_cast<Id>(0));
        const Id oldHostId = v.value("hostId", static_cast<Id>(1));
        const auto hIt = hostIdMap.find(oldHostId);
        if (hIt == hostIdMap.end()) continue;
        const auto& vcpusArr = v.contains("vcpus") && v["vcpus"].is_array() ? v["vcpus"] : json::array();
        const std::uint32_t vcpuCount = std::max<std::uint32_t>(1u, static_cast<std::uint32_t>(vcpusArr.size()));
        const std::string vmStateStr = v.value("state", std::string("running"));
        const bool startVm = (vmStateStr != "stopped" && vmStateStr != "suspended");
        const VirtualMachine& createdVm = targetSim.createVm({v.value("name", std::string("vm-replay")),
                                                              hIt->second,
                                                              vcpuCount,
                                                              v.value("ramMiB", 2048u),
                                                              v.value("priority", 0),
                                                              v.value("weight", 100u),
                                                              startVm});
        if (oldVmId != 0) vmIdMap[oldVmId] = createdVm.id;
        for (std::size_t i = 0; i < vcpusArr.size() && i < createdVm.vcpuIds.size(); ++i) {
            const auto& vcObj = vcpusArr[i];
            if (!vcObj.is_object()) continue;
            const Id oldVcId = vcObj.value("id", static_cast<Id>(0));
            if (oldVcId != 0) vcpuIdMap[oldVcId] = createdVm.vcpuIds[i];
            std::vector<Id> remappedAff;
            if (vcObj.contains("affinityCores") && vcObj["affinityCores"].is_array()) {
                for (const auto& cid : vcObj["affinityCores"]) {
                    if (!cid.is_number_unsigned()) continue;
                    const auto cIt = coreIdMap.find(cid.get<Id>());
                    if (cIt != coreIdMap.end()) remappedAff.push_back(cIt->second);
                }
            }
            targetSim.configureVcpu(createdVm.vcpuIds[i], vcObj.value("priority", createdVm.priority),
                                    vcObj.value("weight", createdVm.weight), std::move(remappedAff));
        }
    }

    for (const auto& w : wlsJson) {
        if (!w.is_object()) continue;
        const auto vIt = vmIdMap.find(w.value("vmId", static_cast<Id>(0)));
        if (vIt == vmIdMap.end()) continue;
        CreateWorkloadRequest wr;
        wr.vmId = vIt->second;
        if (w.contains("targetVcpuId") && w["targetVcpuId"].is_number_unsigned()) {
            const auto vcIt = vcpuIdMap.find(w["targetVcpuId"].get<Id>());
            if (vcIt != vcpuIdMap.end()) wr.targetVcpuId = vcIt->second;
        }
        const VirtualMachine& vmRef = targetSim.hypervisor().vm(wr.vmId);
        if (vmRef.state != VmState::Running && !wr.targetVcpuId.has_value()) continue;
        wr.name = w.value("name", std::string("job-replay"));
        wr.burstTicks = w.value("burstTicks", static_cast<std::uint64_t>(4));
        wr.arrivalTick = w.value("arrivalTick", static_cast<Tick>(0));
        wr.priority = w.value("priority", 0);
        wr.weight = w.value("weight", 100u);
        targetSim.createWorkload(wr);
    }
}

void saveBoundedRunEvents(persistence::Database& db, std::int64_t runId, const SimulationEngine& sim) {
    std::vector<persistence::RunEventRecord> evRows;
    const auto evs = sim.events().since(0, 500);
    evRows.reserve(evs.size());
    for (const auto& ev : evs) {
        const json ej = toJson(ev);
        persistence::RunEventRecord row;
        row.seq = ej.value("seq", 0ULL);
        row.tick = ej.value("tick", 0ULL);
        row.timeUs = ej.value("timeUs", 0ULL);
        row.type = ej.value("type", std::string(""));
        row.payloadJson = ej.contains("payload") ? ej["payload"].dump() : ej.dump();
        evRows.push_back(std::move(row));
    }
    if (!evRows.empty()) db.saveExperimentRunEvents(runId, evRows);
}

void recordInitialRunAndVersion(persistence::Database& db, const persistence::ExperimentRecord& /*rec*/, std::int64_t expId,
                                 const SimulationEngine& sim, const std::string& /*notes*/) {
    // Database::saveExperiment already atomically creates run #1 and version #1 on v6 schemas.
    // Attach bounded execution events from the simulation engine onto that initial run.
    const auto runs = db.listExperimentRuns(expId);
    if (!runs.empty()) {
        saveBoundedRunEvents(db, runs.front().id, sim);
    }
}

}  // namespace

persistence::ExperimentRecord ApiController::requireOwnedExperiment(const persistence::Database& db, std::int64_t id) const {
    auto rec = db.loadExperiment(id);
    if (!rec) throw SimError(ErrorCode::NotFound, "experiment " + std::to_string(id) + " not found");
    if (ownerUserId_.has_value()) {
        if (!rec->ownerUserId.has_value() || *rec->ownerUserId != *ownerUserId_) {
            throw ApiError{403, "FORBIDDEN", "access denied: experiment belongs to another user"};
        }
    }
    return *rec;
}

ApiResponse ApiController::listExperiments() {
    return guarded([&] {
        persistence::Database& db = requireDb();
        json list = json::array();
        const auto rows = ownerUserId_.has_value() ? db.listExperimentsForUser(*ownerUserId_) : db.listExperiments();
        for (const auto& r : rows) list.push_back(toJson(r, false));
        return ApiResponse{200, {{"experiments", list}}};
    });
}

ApiResponse ApiController::saveExperiment(const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "description", "domain"});
        const std::string name = b.str("name").value_or("exp-" + std::string(engine_.scheduler().name()) + "-t" +
                                                        std::to_string(engine_.clock().tick()));
        validateEntityName("experiment", name);
        const std::string description = b.str("description").value_or("");
        const std::string domain = b.str("domain").value_or("scheduler");

        persistence::Database& db = requireDb();
        const json snap = snapshotJson(engine_);
        const json metrics = toJson(engine_.computeMetrics());

        persistence::ExperimentRecord rec;
        rec.ownerUserId = ownerUserId_;
        rec.name = name;
        rec.description = description;
        rec.domain = domain;
        rec.engineVersion = info_.version;
        rec.versionNumber = 1;
        rec.seed = engine_.seed();
        rec.scheduler = std::string(engine_.scheduler().name());
        rec.timestepUs = engine_.clock().timestepUs();
        rec.status = (metrics["completedWorkloads"] == metrics["totalWorkloads"] && metrics["totalWorkloads"] > 0)
                         ? "completed"
                         : "recorded";
        rec.digest = snap["digest"].get<std::string>();
        rec.configJson = snap["config"].dump();
        rec.workloadsJson = snap["workloads"].dump();
        rec.resultsJson = json{{"hosts", snap["hosts"]},
                               {"vms", snap["vms"]},
                               {"timeline", snap["timeline"]},
                               {"contextSwitches", snap["contextSwitches"]}}
                              .dump();
        rec.metricsJson = metrics.dump();
        rec.stateJson = snap.dump();

        const std::int64_t id = db.saveExperiment(rec, engine_.clock().tick());
        recordInitialRunAndVersion(db, rec, id, engine_, "Initial experiment save");
        auto saved = db.loadExperiment(id);
        return ApiResponse{201, {{"experiment", saved ? toJson(*saved, true) : json::object()}}};
    });
}

ApiResponse ApiController::getExperiment(std::int64_t id) {
    return guarded([&] {
        persistence::Database& db = requireDb();
        const auto rec = requireOwnedExperiment(db, id);
        json out = {{"experiment", toJson(rec, true)}};
        json runs = json::array();
        for (const auto& r : db.listExperimentRuns(id)) runs.push_back(runToJson(r));
        json versions = json::array();
        for (const auto& v : db.listExperimentVersions(id)) versions.push_back(versionToJson(v));
        out["runs"] = runs;
        out["versions"] = versions;
        return ApiResponse{200, out};
    });
}

ApiResponse ApiController::deleteExperiment(std::int64_t id) {
    return guarded([&] {
        persistence::Database& db = requireDb();
        (void)requireOwnedExperiment(db, id);
        if (!db.deleteExperiment(id))
            throw SimError(ErrorCode::NotFound, "experiment " + std::to_string(id) + " not found");
        return ApiResponse{200, {{"deletedExperimentId", id}}};
    });
}

ApiResponse ApiController::compareAlgorithms(const std::string& body) {
    return guarded([&] {
        Body b(body, {"ticks", "quantumTicks", "contextSwitchOverheadTicks", "preemptivePriority",
                      "higherNumberHigherPriority", "agingEnabled", "agingIntervalTicks", "seed",
                      "saveToDb", "namePrefix"});
        const std::uint64_t ticks = b.u64("ticks", 5000).value_or(40);
        const std::uint64_t quantum = b.u64("quantumTicks", 1000).value_or(engine_.schedulerConfig().quantumTicks);
        const std::uint64_t overhead = b.u64("contextSwitchOverheadTicks", 20).value_or(
            engine_.schedulerConfig().contextSwitchOverheadTicks);
        const bool preemptPrio = b.boolean("preemptivePriority").value_or(true);
        const bool highNumPrio =
            b.boolean("higherNumberHigherPriority").value_or(engine_.schedulerConfig().higherNumberHigherPriority);
        const bool agingOn = b.boolean("agingEnabled").value_or(engine_.schedulerConfig().agingEnabled);
        const std::uint64_t agingInterval =
            b.u64("agingIntervalTicks", 500).value_or(engine_.schedulerConfig().agingIntervalTicks);
        const std::uint64_t benchSeed = b.u64("seed").value_or(engine_.seed());
        const bool saveToDb = b.boolean("saveToDb").value_or(true);
        const std::string prefix = b.str("namePrefix").value_or("cmp");

        // Capture the current topology and workload definitions from the live engine.
        // If the live engine has no hosts or workloads yet, use a standard 2-host contention scenario.
        const bool useLiveTopology = !engine_.hosts().hosts().empty() && !engine_.workloads().all().empty();

        const std::array<SchedulerAlgorithm, 6> algs = {
            SchedulerAlgorithm::FCFS,
            SchedulerAlgorithm::RoundRobin,
            SchedulerAlgorithm::Priority,
            SchedulerAlgorithm::SJF,
            SchedulerAlgorithm::SRTF,
            SchedulerAlgorithm::WeightedFair,
        };

        json runs = json::array();
        persistence::Database& db = requireDb();

        for (SchedulerAlgorithm alg : algs) {
            EngineConfig cfg = engine_.config();
            cfg.seed = benchSeed;
            cfg.scheduler.algorithm = alg;
            cfg.scheduler.quantumTicks = quantum;
            cfg.scheduler.preemptive = (alg == SchedulerAlgorithm::RoundRobin ||
                                        alg == SchedulerAlgorithm::WeightedFair ||
                                        alg == SchedulerAlgorithm::SRTF ||
                                        (alg == SchedulerAlgorithm::Priority && preemptPrio));
            cfg.scheduler.higherNumberHigherPriority = highNumPrio;
            cfg.scheduler.agingEnabled = agingOn;
            cfg.scheduler.agingIntervalTicks = agingInterval;
            cfg.scheduler.contextSwitchOverheadTicks = overhead;

            SimulationEngine sim(cfg);
            if (useLiveTopology) {
                // Disable sandbox quota checks so valid live topologies and historical batches replay cleanly.
                SecurityPolicy sandboxPolicy = engine_.security().policy();
                sandboxPolicy.enforceVcpuQuotas = false;
                sandboxPolicy.enforceMemoryQuotas = false;
                sandboxPolicy.enforceWorkloadQuotas = false;
                sim.security().updatePolicy(sandboxPolicy, 0, 0);

                std::unordered_map<Id, Id> hostIdMap;
                std::unordered_map<Id, Id> coreIdMap;
                std::unordered_map<Id, Id> vmIdMap;
                std::unordered_map<Id, Id> vcpuIdMap;

                for (const Host& h : engine_.hosts().hosts()) {
                    const Host& createdHost = sim.createHost({h.name, h.ramMiB, static_cast<std::uint32_t>(h.cores.size())});
                    hostIdMap[h.id] = createdHost.id;
                    for (std::size_t i = 0; i < h.cores.size() && i < createdHost.cores.size(); ++i) {
                        coreIdMap[h.cores[i].id] = createdHost.cores[i].id;
                        if (h.cores[i].state == CoreState::Disabled) {
                            sim.toggleCoreDisabled(createdHost.cores[i].id);
                        }
                    }
                }
                for (const VirtualMachine& vm : engine_.hypervisor().vms()) {
                    if (vm.deleted) continue;
                    const auto hIt = hostIdMap.find(vm.hostId);
                    if (hIt == hostIdMap.end()) continue;
                    const VirtualMachine& createdVm = sim.createVm({vm.name,
                                                                    hIt->second,
                                                                    static_cast<std::uint32_t>(vm.vcpuIds.size()),
                                                                    vm.ramMiB,
                                                                    vm.priority,
                                                                    vm.weight,
                                                                    vm.state == VmState::Running});
                    vmIdMap[vm.id] = createdVm.id;
                    for (std::size_t i = 0; i < vm.vcpuIds.size() && i < createdVm.vcpuIds.size(); ++i) {
                        vcpuIdMap[vm.vcpuIds[i]] = createdVm.vcpuIds[i];
                    }
                    for (Id vid : vm.vcpuIds) {
                        const auto vcIt = vcpuIdMap.find(vid);
                        if (vcIt == vcpuIdMap.end()) continue;
                        const VirtualCpu& srcVc = engine_.hypervisor().vcpu(vid);
                        std::vector<Id> remappedAff;
                        remappedAff.reserve(srcVc.affinityCores.size());
                        for (Id cid : srcVc.affinityCores) {
                            const auto cIt = coreIdMap.find(cid);
                            if (cIt != coreIdMap.end()) remappedAff.push_back(cIt->second);
                        }
                        sim.configureVcpu(vcIt->second, srcVc.priority, srcVc.weight, std::move(remappedAff));
                    }
                }
                for (const Workload& w : engine_.workloads().all()) {
                    const auto vIt = vmIdMap.find(w.vmId);
                    if (vIt == vmIdMap.end()) continue;  // Skip workloads belonging to deleted VMs.
                    CreateWorkloadRequest wr;
                    wr.vmId = vIt->second;
                    if (w.targetVcpuId) {
                        const auto vcIt = vcpuIdMap.find(*w.targetVcpuId);
                        if (vcIt != vcpuIdMap.end()) wr.targetVcpuId = vcIt->second;
                    }
                    const VirtualMachine& simVm = sim.hypervisor().vm(wr.vmId);
                    if (simVm.state != VmState::Running && !wr.targetVcpuId.has_value()) continue;
                    wr.name = w.name;
                    wr.burstTicks = w.burstTicks;
                    wr.arrivalTick = w.arrivalTick;
                    wr.priority = w.priority;
                    wr.weight = w.weight;
                    sim.createWorkload(wr);
                }
            } else {
                // Default benchmark scenario when live engine is empty.
                sim.createHost({"host-a", 16384, 2});
                sim.createVm({"vm-alpha", 1, 2, 2048, 1, 200, true});
                sim.createVm({"vm-beta", 1, 2, 2048, 5, 100, true});
                sim.createVm({"vm-gamma", 1, 2, 2048, 9, 50, true});
                const struct {
                    Id vmId;
                    const char* name;
                    std::uint64_t burst;
                    Tick arrival;
                    int prio;
                    std::uint32_t weight;
                } bench[] = {
                    {1, "long-batch", 10, 0, 8, 100},
                    {2, "short-rpc-1", 2, 0, 2, 200},
                    {3, "short-rpc-2", 3, 0, 1, 200},
                    {1, "med-query", 6, 1, 4, 150},
                    {2, "tiny-ack", 2, 1, 1, 250},
                    {3, "heavy-index", 8, 2, 7, 50},
                };
                for (const auto& j : bench) {
                    CreateWorkloadRequest wr;
                    wr.vmId = j.vmId;
                    wr.name = j.name;
                    wr.burstTicks = j.burst;
                    wr.arrivalTick = j.arrival;
                    wr.priority = j.prio;
                    wr.weight = j.weight;
                    sim.createWorkload(wr);
                }
            }

            sim.step(ticks);
            const json snap = snapshotJson(sim);
            const json met = snap["metrics"];

            std::int64_t savedId = 0;
            if (saveToDb) {
                persistence::ExperimentRecord rec;
                rec.ownerUserId = ownerUserId_;
                rec.name = prefix + "-" + std::string(toString(alg));
                rec.domain = "scheduler";
                rec.engineVersion = info_.version;
                rec.versionNumber = 1;
                rec.seed = sim.seed();
                rec.scheduler = toString(alg);
                rec.timestepUs = sim.clock().timestepUs();
                rec.status = "completed";
                rec.digest = snap["digest"].get<std::string>();
                rec.configJson = snap["config"].dump();
                rec.workloadsJson = snap["workloads"].dump();
                rec.resultsJson = json{{"timeline", snap["timeline"]},
                                       {"contextSwitches", snap["contextSwitches"]}}
                                      .dump();
                rec.metricsJson = met.dump();
                rec.stateJson = snap.dump();
                savedId = db.saveExperiment(rec, sim.clock().tick());
                recordInitialRunAndVersion(db, rec, savedId, sim, "Algorithm comparison run");
            }

            runs.push_back({{"experimentId", savedId},
                            {"algorithm", toString(alg)},
                            {"schedulerConfig", toJson(sim.schedulerConfig())},
                            {"seed", sim.seed()},
                            {"ticks", sim.clock().tick()},
                            {"digest", snap["digest"]},
                            {"metrics", met},
                            {"timeline", snap["timeline"]},
                            {"contextSwitches", snap["contextSwitches"]},
                            {"workloads", snap["workloads"]}});
        }

        return ApiResponse{200,
                           {{"simulated", true},
                            {"seed", benchSeed},
                            {"ticks", ticks},
                            {"usedLiveTopology", useLiveTopology},
                            {"runs", runs}}};
    });
}

ApiResponse ApiController::rerunExperiment(std::int64_t id, const std::string& body) {
    return guarded([&] {
        Body b(body, {"seed", "scheduler", "algorithm", "quantumTicks", "preemptive",
                      "higherNumberHigherPriority", "agingEnabled", "agingIntervalTicks",
                      "contextSwitchOverheadTicks", "ticks", "applyToLive", "saveToDb", "saveAsNew", "name"});
        persistence::Database& db = requireDb();
        const persistence::ExperimentRecord recValue = requireOwnedExperiment(db, id);
        const persistence::ExperimentRecord* rec = &recValue;

        auto parseSafe = [](const std::string& raw, json fallback) -> json {
            if (raw.empty()) return fallback;
            try {
                return json::parse(raw);
            } catch (...) {
                return fallback;
            }
        };

        const json savedConfig = parseSafe(rec->configJson, json::object());
        const json savedWorkloads = parseSafe(rec->workloadsJson, json::array());
        const json savedResults = parseSafe(rec->resultsJson, json::object());
        const json savedMetrics = parseSafe(rec->metricsJson, json::object());
        const json savedState = parseSafe(rec->stateJson, json::object());

        EngineConfig runCfg = engine_.config();
        runCfg.seed = b.u64("seed").value_or(rec->seed);
        runCfg.timestepUs = rec->timestepUs > 0 ? rec->timestepUs : runCfg.timestepUs;
        runCfg.scheduler.algorithm = parseSchedulerAlgorithm(rec->scheduler);

        if (savedConfig.is_object() && savedConfig.contains("schedulerConfig") && savedConfig["schedulerConfig"].is_object()) {
            const auto& sc = savedConfig["schedulerConfig"];
            if (sc.contains("algorithm") && sc["algorithm"].is_string())
                runCfg.scheduler.algorithm = parseSchedulerAlgorithm(sc["algorithm"].get<std::string>());
            if (sc.contains("quantumTicks") && sc["quantumTicks"].is_number_unsigned())
                runCfg.scheduler.quantumTicks = sc["quantumTicks"].get<std::uint64_t>();
            if (sc.contains("preemptive") && sc["preemptive"].is_boolean())
                runCfg.scheduler.preemptive = sc["preemptive"].get<bool>();
            if (sc.contains("higherNumberHigherPriority") && sc["higherNumberHigherPriority"].is_boolean())
                runCfg.scheduler.higherNumberHigherPriority = sc["higherNumberHigherPriority"].get<bool>();
            if (sc.contains("contextSwitchOverheadTicks") && sc["contextSwitchOverheadTicks"].is_number_unsigned())
                runCfg.scheduler.contextSwitchOverheadTicks = sc["contextSwitchOverheadTicks"].get<std::uint64_t>();
            if (sc.contains("agingEnabled") && sc["agingEnabled"].is_boolean())
                runCfg.scheduler.agingEnabled = sc["agingEnabled"].get<bool>();
            if (sc.contains("agingIntervalTicks") && sc["agingIntervalTicks"].is_number_unsigned())
                runCfg.scheduler.agingIntervalTicks = sc["agingIntervalTicks"].get<std::uint64_t>();
        }

        if (auto algStr = b.str("algorithm")) runCfg.scheduler.algorithm = parseSchedulerAlgorithm(*algStr);
        else if (auto schStr = b.str("scheduler")) runCfg.scheduler.algorithm = parseSchedulerAlgorithm(*schStr);
        if (auto q = b.u64("quantumTicks", 1000)) runCfg.scheduler.quantumTicks = *q;
        if (auto p = b.boolean("preemptive")) runCfg.scheduler.preemptive = *p;
        if (auto hp = b.boolean("higherNumberHigherPriority")) runCfg.scheduler.higherNumberHigherPriority = *hp;
        if (auto ag = b.boolean("agingEnabled")) runCfg.scheduler.agingEnabled = *ag;
        if (auto ai = b.u64("agingIntervalTicks", 500)) runCfg.scheduler.agingIntervalTicks = *ai;
        if (auto ov = b.u64("contextSwitchOverheadTicks", 20)) runCfg.scheduler.contextSwitchOverheadTicks = *ov;

        std::uint64_t defaultTicks = 40;
        if (savedMetrics.is_object() && savedMetrics.contains("totalSimulatedTicks") &&
            savedMetrics["totalSimulatedTicks"].is_number_unsigned()) {
            defaultTicks = savedMetrics["totalSimulatedTicks"].get<std::uint64_t>();
        } else if (savedState.is_object() && savedState.contains("clock") && savedState["clock"].is_object() &&
                   savedState["clock"].contains("tick") && savedState["clock"]["tick"].is_number_unsigned()) {
            defaultTicks = savedState["clock"]["tick"].get<std::uint64_t>();
        }
        const std::uint64_t ticks = b.u64("ticks", engine_.config().maxTicksPerStep).value_or(defaultTicks);
        const bool applyToLive = b.boolean("applyToLive").value_or(false);
        const bool saveToDb = b.boolean("saveToDb").value_or(true);

        std::unique_ptr<SimulationEngine> sandbox;
        SimulationEngine* targetSim = &engine_;
        if (applyToLive) {
            engine_.reset(runCfg.seed, runCfg.timestepUs);
            engine_.setSchedulerConfig(runCfg.scheduler);
        } else {
            sandbox = std::make_unique<SimulationEngine>(runCfg);
            targetSim = sandbox.get();
        }

        // Replay persisted experiment topology cleanly into targetSim
        replaySavedTopology(*targetSim, savedWorkloads, savedResults, savedState);

        if (ticks > 0) targetSim->step(ticks);

        const json snap = snapshotJson(*targetSim);
        const json met = snap["metrics"];
        json savedExpJson = json::object();
        json savedRunJson = json::object();

        if (saveToDb) {
            persistence::ExperimentRunRecord run;
            run.experimentId = id;
            run.ownerUserId = rec->ownerUserId.has_value() ? rec->ownerUserId : ownerUserId_;
            run.runNumber = 0;  // Database::saveExperimentRun assigns MAX(run_number)+1 atomically
            run.engineVersion = info_.version;
            run.seed = targetSim->seed();
            run.algorithm = std::string(targetSim->scheduler().name());
            run.configJson = snap["config"].dump();
            run.workloadsJson = snap["workloads"].dump();
            run.metricsJson = met.dump();
            run.resultsJson = json{{"hosts", snap["hosts"]},
                                   {"vms", snap["vms"]},
                                   {"timeline", snap["timeline"]},
                                   {"contextSwitches", snap["contextSwitches"]}}
                                  .dump();
            run.status = (met["completedWorkloads"] == met["totalWorkloads"] && met["totalWorkloads"] > 0)
                             ? "completed"
                             : "recorded";
            run.digest = snap["digest"].get<std::string>();
            const std::int64_t runId = db.saveExperimentRun(run);
            saveBoundedRunEvents(db, runId, *targetSim);
            run.id = runId;
            savedRunJson = runToJson(run);

            if (b.boolean("saveAsNew").value_or(b.str("name").has_value())) {
                const std::string expName =
                    b.str("name").value_or(rec->name + "-rerun-" + std::string(targetSim->scheduler().name()));
                validateEntityName("experiment", expName);
                persistence::ExperimentRecord outRec;
                outRec.ownerUserId = ownerUserId_;
                outRec.name = expName;
                outRec.description = rec->description;
                outRec.domain = rec->domain;
                outRec.engineVersion = info_.version;
                outRec.versionNumber = 1;
                outRec.seed = targetSim->seed();
                outRec.scheduler = std::string(targetSim->scheduler().name());
                outRec.timestepUs = targetSim->clock().timestepUs();
                outRec.status = run.status;
                outRec.digest = run.digest;
                outRec.configJson = run.configJson;
                outRec.workloadsJson = run.workloadsJson;
                outRec.resultsJson = run.resultsJson;
                outRec.metricsJson = run.metricsJson;
                outRec.stateJson = snap.dump();
                const std::int64_t newId = db.saveExperiment(outRec, targetSim->clock().tick());
                recordInitialRunAndVersion(db, outRec, newId, *targetSim, "Derived from experiment #" + std::to_string(id));
                if (auto loaded = db.loadExperiment(newId)) savedExpJson = toJson(*loaded, true);
            } else if (auto loaded = db.loadExperiment(id)) {
                savedExpJson = toJson(*loaded, true);
            }
        }

        if (applyToLive) broadcastSnapshot();

        return ApiResponse{200,
                           {{"simulated", true},
                            {"sourceExperimentId", id},
                            {"appliedToLive", applyToLive},
                            {"scheduler", targetSim->scheduler().name()},
                            {"seed", targetSim->seed()},
                            {"ticks", targetSim->clock().tick()},
                            {"digest", snap["digest"]},
                            {"metrics", met},
                            {"run", savedRunJson},
                            {"experiment", savedExpJson},
                            {"state", snap}}};
    });
}

ApiResponse ApiController::updateExperimentMetadata(std::int64_t id, const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "description", "domain"});
        persistence::Database& db = requireDb();
        const auto existing = requireOwnedExperiment(db, id);
        const std::string newName = b.str("name").value_or(existing.name);
        validateEntityName("experiment", newName);
        const std::string newDesc = b.str("description").value_or(existing.description);
        const std::string newDomain = b.str("domain").value_or(existing.domain);
        if (!db.updateExperimentMetadata(id, ownerUserId_, newName, newDesc, newDomain)) {
            throw ApiError{403, "FORBIDDEN", "unable to update experiment metadata"};
        }
        auto updated = db.loadExperiment(id);
        return ApiResponse{200, {{"experiment", updated ? toJson(*updated, true) : json::object()}}};
    });
}

ApiResponse ApiController::duplicateExperiment(std::int64_t id, const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "description"});
        persistence::Database& db = requireDb();
        const auto src = requireOwnedExperiment(db, id);
        persistence::ExperimentRecord copy = src;
        copy.id = 0;
        copy.ownerUserId = ownerUserId_;
        copy.name = b.str("name").value_or(src.name + "-copy");
        validateEntityName("experiment", copy.name);
        if (auto d = b.str("description")) copy.description = *d;
        copy.versionNumber = 1;
        copy.engineVersion = info_.version;
        const std::int64_t newId = db.saveExperiment(copy, 0);
        auto saved = db.loadExperiment(newId);
        return ApiResponse{201, {{"experiment", saved ? toJson(*saved, true) : json::object()}}};
    });
}

ApiResponse ApiController::reopenExperiment(std::int64_t id) {
    return guarded([&] {
        persistence::Database& db = requireDb();
        const auto rec = requireOwnedExperiment(db, id);
        auto parseSafe = [](const std::string& raw, json fallback) -> json {
            if (raw.empty()) return fallback;
            try {
                return json::parse(raw);
            } catch (...) {
                return fallback;
            }
        };
        const json savedConfig = parseSafe(rec.configJson, json::object());
        const json savedWorkloads = parseSafe(rec.workloadsJson, json::array());
        const json savedResults = parseSafe(rec.resultsJson, json::object());
        const json savedState = parseSafe(rec.stateJson, json::object());

        EngineConfig runCfg = engine_.config();
        runCfg.seed = rec.seed;
        runCfg.timestepUs = rec.timestepUs > 0 ? rec.timestepUs : runCfg.timestepUs;
        runCfg.scheduler.algorithm = parseSchedulerAlgorithm(rec.scheduler);
        if (savedConfig.is_object() && savedConfig.contains("schedulerConfig") &&
            savedConfig["schedulerConfig"].is_object()) {
            const auto& sc = savedConfig["schedulerConfig"];
            if (sc.contains("algorithm") && sc["algorithm"].is_string())
                runCfg.scheduler.algorithm = parseSchedulerAlgorithm(sc["algorithm"].get<std::string>());
            if (sc.contains("quantumTicks") && sc["quantumTicks"].is_number_unsigned())
                runCfg.scheduler.quantumTicks = sc["quantumTicks"].get<std::uint64_t>();
            if (sc.contains("preemptive") && sc["preemptive"].is_boolean())
                runCfg.scheduler.preemptive = sc["preemptive"].get<bool>();
            if (sc.contains("higherNumberHigherPriority") && sc["higherNumberHigherPriority"].is_boolean())
                runCfg.scheduler.higherNumberHigherPriority = sc["higherNumberHigherPriority"].get<bool>();
            if (sc.contains("contextSwitchOverheadTicks") && sc["contextSwitchOverheadTicks"].is_number_unsigned())
                runCfg.scheduler.contextSwitchOverheadTicks = sc["contextSwitchOverheadTicks"].get<std::uint64_t>();
            if (sc.contains("agingEnabled") && sc["agingEnabled"].is_boolean())
                runCfg.scheduler.agingEnabled = sc["agingEnabled"].get<bool>();
            if (sc.contains("agingIntervalTicks") && sc["agingIntervalTicks"].is_number_unsigned())
                runCfg.scheduler.agingIntervalTicks = sc["agingIntervalTicks"].get<std::uint64_t>();
        }

        engine_.reset(runCfg.seed, runCfg.timestepUs);
        engine_.setSchedulerConfig(runCfg.scheduler);
        replaySavedTopology(engine_, savedWorkloads, savedResults, savedState);
        broadcastSnapshot();

        return ApiResponse{200,
                           {{"reopened", true},
                            {"experiment", toJson(rec, true)},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::listExperimentRuns(std::int64_t id) {
    return guarded([&] {
        persistence::Database& db = requireDb();
        (void)requireOwnedExperiment(db, id);
        json arr = json::array();
        for (const auto& r : db.listExperimentRuns(id)) arr.push_back(runToJson(r));
        return ApiResponse{200, {{"experimentId", id}, {"runs", arr}}};
    });
}

ApiResponse ApiController::listExperimentVersions(std::int64_t id) {
    return guarded([&] {
        persistence::Database& db = requireDb();
        (void)requireOwnedExperiment(db, id);
        json arr = json::array();
        for (const auto& v : db.listExperimentVersions(id)) arr.push_back(versionToJson(v));
        return ApiResponse{200, {{"experimentId", id}, {"versions", arr}}};
    });
}

ApiResponse ApiController::saveExperimentVersion(std::int64_t id, const std::string& body) {
    return guarded([&] {
        Body b(body, {"notes"});
        persistence::Database& db = requireDb();
        (void)requireOwnedExperiment(db, id);
        const json snap = snapshotJson(engine_);
        persistence::ExperimentVersionRecord ver;
        ver.experimentId = id;
        ver.ownerUserId = ownerUserId_;
        ver.versionNumber = 0;  // Database::saveExperimentVersion assigns MAX(version_number)+1 atomically
        ver.configJson = snap["config"].dump();
        ver.workloadsJson = snap["workloads"].dump();
        ver.notes = b.str("notes").value_or("Snapshot version");
        const std::int64_t vid = db.saveExperimentVersion(ver);
        const auto versions = db.listExperimentVersions(id);
        for (const auto& v : versions) {
            if (v.id == vid) return ApiResponse{201, {{"version", versionToJson(v)}}};
        }
        ver.id = vid;
        return ApiResponse{201, {{"version", versionToJson(ver)}}};
    });
}

ApiResponse ApiController::getUserDashboard(std::int64_t userId) {
    return guarded([&] {
        persistence::Database& db = requireDb();
        const auto exps = db.listExperimentsForUser(userId);
        const auto prefs = db.getUserPreferences(userId);

        std::int64_t completed = 0;
        std::int64_t recorded = 0;
        std::int64_t totalRuns = 0;
        std::unordered_map<std::string, std::int64_t> byDomain;
        json expList = json::array();
        for (const auto& e : exps) {
            if (e.status == "completed") ++completed;
            else ++recorded;
            byDomain[e.domain.empty() ? std::string("scheduler") : e.domain]++;
            totalRuns += static_cast<std::int64_t>(db.listExperimentRuns(e.id).size());
            expList.push_back(toJson(e, false));
        }

        auto parseArray = [](const std::string& raw) -> json {
            try {
                auto p = json::parse(raw);
                return p.is_array() ? p : json::array();
            } catch (...) {
                return json::array();
            }
        };
        json domainArr = json::array();
        for (const auto& [d, c] : byDomain) domainArr.push_back({{"domain", d}, {"count", c}});

        return ApiResponse{200,
                           {{"stats",
                             {{"totalExperiments", static_cast<std::int64_t>(exps.size())},
                              {"completedExperiments", completed},
                              {"recordedExperiments", recorded},
                              {"totalRuns", totalRuns},
                              {"byDomain", domainArr}}},
                            {"preferences",
                             {{"favouriteLabs", parseArray(prefs.favouriteLabsJson)},
                              {"recentExperiments", parseArray(prefs.recentExperimentsJson)},
                              {"updatedAt", prefs.updatedAt}}},
                            {"experiments", expList}}};
    });
}

ApiResponse ApiController::updateUserPreferences(std::int64_t userId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"favouriteLabs", "recentExperiments"});
        persistence::Database& db = requireDb();
        auto prefs = db.getUserPreferences(userId);
        prefs.userId = userId;
        if (b.rawJson().contains("favouriteLabs")) {
            if (!b.rawJson()["favouriteLabs"].is_array()) {
                throw ApiError{400, "INVALID_TYPE", "favouriteLabs must be an array"};
            }
            prefs.favouriteLabsJson = b.rawJson()["favouriteLabs"].dump();
        }
        if (b.rawJson().contains("recentExperiments")) {
            if (!b.rawJson()["recentExperiments"].is_array()) {
                throw ApiError{400, "INVALID_TYPE", "recentExperiments must be an array"};
            }
            prefs.recentExperimentsJson = b.rawJson()["recentExperiments"].dump();
        }
        db.upsertUserPreferences(prefs);
        const auto updated = db.getUserPreferences(userId);
        return ApiResponse{200,
                           {{"preferences",
                             {{"favouriteLabs", json::parse(updated.favouriteLabsJson)},
                              {"recentExperiments", json::parse(updated.recentExperimentsJson)},
                              {"updatedAt", updated.updatedAt}}}}};
    });
}

ApiResponse ApiController::submitFeedback(std::int64_t userId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"category", "domain", "title", "description", "repro"});
        const std::string title = b.str("title").value_or("");
        const std::string description = b.str("description").value_or("");
        if (title.empty() || description.empty()) {
            throw ApiError{400, "MISSING_FIELD", "title and description are required"};
        }
        persistence::Database& db = requireDb();
        persistence::FeedbackRecord rec;
        rec.userId = userId;
        rec.category = b.str("category").value_or("bug");
        rec.domain = b.str("domain").value_or("general");
        rec.title = title;
        rec.description = description;
        if (b.rawJson().contains("repro")) rec.reproJson = b.rawJson()["repro"].dump();
        const std::int64_t fid = db.saveFeedback(rec);
        return ApiResponse{201, {{"feedbackId", fid}, {"status", "submitted"}}};
    });
}

// ---- REST: P6 Memory Virtualization -----------------------------------------

ApiResponse ApiController::memoryState() {
    return guarded([&] { return ApiResponse{200, memoryStateJson(engine_.memory())}; });
}

ApiResponse ApiController::configureMemory(const std::string& body) {
    return guarded([&] {
        Body b(body, {"addressBits", "pageSizeBytes", "pageTableLevels", "tlbCapacity",
                      "tlbHitLatencyNs", "pageWalkLevelLatencyNs", "pageFaultPenaltyNs",
                      "autoAllocateOnFault", "hugePagesEnabled", "reset"});
        if (b.boolean("reset").value_or(false)) {
            engine_.memory().reset();
        } else {
            MemoryConfig cfg = engine_.memory().config();
            if (auto ab = b.u64("addressBits", 48)) cfg.addressBits = static_cast<std::uint32_t>(*ab);
            if (auto ps = b.u64("pageSizeBytes", 16777216)) cfg.pageSizeBytes = *ps;
            if (auto ptl = b.u64("pageTableLevels", 4)) cfg.pageTableLevels = static_cast<std::uint32_t>(*ptl);
            if (auto tc = b.u64("tlbCapacity", 64)) cfg.tlbCapacity = static_cast<std::uint32_t>(*tc);
            if (auto hl = b.u64("tlbHitLatencyNs", 1000)) cfg.tlbHitLatencyNs = *hl;
            if (auto wl = b.u64("pageWalkLevelLatencyNs", 5000)) cfg.pageWalkLevelLatencyNs = *wl;
            if (auto pf = b.u64("pageFaultPenaltyNs", 100000)) cfg.pageFaultPenaltyNs = *pf;
            if (auto aa = b.boolean("autoAllocateOnFault")) cfg.autoAllocateOnFault = *aa;
            if (auto hp = b.boolean("hugePagesEnabled")) cfg.hugePagesEnabled = *hp;
            engine_.memory().configure(cfg, engine_.clock().tick());
        }
        broadcastSnapshot();
        return ApiResponse{200, {{"memory", memoryStateJson(engine_.memory())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::mapMemoryPage(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "vpn", "gpfn", "hpfn", "guestValid", "eptValid",
                      "read", "write", "execute", "eptRead", "eptWrite", "eptExecute"});
        const Id vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        const std::uint64_t vpn = b.requireU64("vpn");
        const std::uint64_t gpfn = b.u64("gpfn").value_or(0x10 + vpn);
        const std::uint64_t hpfn = b.u64("hpfn").value_or(0x100 + vpn * 2);
        const bool guestValid = b.boolean("guestValid").value_or(true);
        const bool eptValid = b.boolean("eptValid").value_or(true);
        MemoryPermissions gPerms{
            b.boolean("read").value_or(true),
            b.boolean("write").value_or(true),
            b.boolean("execute").value_or(false),
        };
        MemoryPermissions ePerms{
            b.boolean("eptRead").value_or(true),
            b.boolean("eptWrite").value_or(true),
            b.boolean("eptExecute").value_or(true),
        };
        engine_.memory().mapPage(vmId, vpn, gpfn, hpfn, guestValid, eptValid, gPerms, ePerms,
                                 engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{200, {{"memory", memoryStateJson(engine_.memory())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::translateAddress(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "gva", "accessType"});
        const Id vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        const std::uint64_t gva = b.requireU64("gva");
        const MemoryAccessType acc = parseMemoryAccessType(b.str("accessType").value_or("READ"));
        const TranslationResult tr = engine_.memory().translate(vmId, gva, acc, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"translation", toJson(tr)}, {"memory", memoryStateJson(engine_.memory())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::runMemoryTrace(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "accesses"});
        const Id defaultVmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        const json& raw = b.rawJson();
        if (!raw.contains("accesses") || !raw["accesses"].is_array() || raw["accesses"].empty() ||
            raw["accesses"].size() > 128) {
            throw SimError(ErrorCode::InvalidArgument, "field 'accesses' must be an array of 1..128 lookups");
        }
        json trace = json::array();
        for (const auto& item : raw["accesses"]) {
            if (!item.is_object() || !item.contains("gva") || !item["gva"].is_number_integer() ||
                item["gva"].get<std::int64_t>() < 0) {
                throw SimError(ErrorCode::InvalidArgument,
                               "each memory trace item must be an object with non-negative integer 'gva'");
            }
            const Id vmId = item.contains("vmId") && item["vmId"].is_number_unsigned() ? item["vmId"].get<Id>() : defaultVmId;
            const std::uint64_t gva = item["gva"].get<std::uint64_t>();
            const std::string accStr =
                (item.contains("accessType") && item["accessType"].is_string()) ? item["accessType"].get<std::string>() : "READ";
            const TranslationResult tr =
                engine_.memory().translate(vmId, gva, parseMemoryAccessType(accStr), engine_.clock().tick());
            trace.push_back(toJson(tr));
        }
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"trace", trace}, {"memory", memoryStateJson(engine_.memory())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::flushTlb(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId"});
        std::optional<Id> vmId;
        if (auto v = b.u64("vmId", kU32Max)) vmId = static_cast<Id>(*v);
        const std::uint32_t flushed = engine_.memory().flushTlb(vmId, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"flushedEntries", flushed}, {"memory", memoryStateJson(engine_.memory())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::runMemoryExperiment(const std::string& body) {
    return guarded([&] {
        Body b(body, {"experimentId", "saveToDb"});
        const std::string expId = b.requireStr("experimentId");
        const bool saveToDb = b.boolean("saveToDb").value_or(true);
        const MemoryExperimentReport rep = engine_.memory().runExperiment(expId, engine_.clock().tick());
        if (saveToDb) {
            persistence::Database& db = requireDb();
            persistence::MemoryExperimentRow row;
            row.experimentKey = rep.experimentId;
            row.title = rep.title;
            row.configJson = toJson(rep.configUsed).dump();
            row.metricsJson = toJson(rep.metrics).dump();
            json traceArr = json::array();
            for (const auto& t : rep.trace) traceArr.push_back(toJson(t));
            row.traceJson = traceArr.dump();
            db.saveMemoryExperiment(row);
        }
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"report", toJson(rep)}, {"memory", memoryStateJson(engine_.memory())}, {"state", snapshotJson(engine_)}}};
    });
}

// ---- REST: P7 VM Migration --------------------------------------------------

ApiResponse ApiController::migrationState() {
    return guarded([&] { return ApiResponse{200, migrationStateJson(engine_.migration())}; });
}

ApiResponse ApiController::recommendMigration(Id vmId) {
    return guarded([&] {
        const auto candidates =
            engine_.migration().recommendDestination(vmId, engine_.hosts(), engine_.hypervisor());
        json arr = json::array();
        for (const auto& c : candidates) arr.push_back(toJson(c));
        return ApiResponse{200, {{"vmId", vmId}, {"candidates", arr}}};
    });
}

ApiResponse ApiController::startMigration(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "sourceHostId", "destHostId", "mode", "vmMemoryMiB", "bandwidthMiBPerSec",
                      "dirtyPageRateMiBPerSec", "pageSizeBytes", "maxPrecopyIterations",
                      "stopAndCopyThresholdMiB", "stopAndCopyOverheadMs", "timeoutMs",
                      "failureInjection", "runToCompletion", "saveToDb"});
        // Ensure at least 2 hosts and 1 VM exist so the user can launch a migration immediately.
        if (engine_.hosts().hosts().size() < 2) {
            if (engine_.hosts().hosts().empty()) engine_.createHost({"host-a", 16384, 4});
            engine_.createHost({"host-b", 16384, 4});
        }
        bool hasActiveVm = false;
        for (const auto& v : engine_.hypervisor().vms()) {
            if (!v.deleted) {
                hasActiveVm = true;
                break;
            }
        }
        if (!hasActiveVm) {
            engine_.createVm({"web-01", 1, 2, 2048, 2, 100, true});
            engine_.createVm({"db-01", 1, 2, 4096, 1, 200, true});
        }

        MigrationConfig cfg;
        cfg.vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        const VirtualMachine& targetVm = engine_.hypervisor().vm(cfg.vmId);
        cfg.sourceHostId = static_cast<Id>(b.u64("sourceHostId", kU32Max).value_or(targetVm.hostId));
        const Id defaultDest = (targetVm.hostId == 1 && engine_.hosts().hosts().size() >= 2) ? 2 : 1;
        cfg.destHostId = static_cast<Id>(b.u64("destHostId", kU32Max).value_or(defaultDest));
        if (auto md = b.str("mode")) cfg.mode = parseMigrationMode(*md);
        cfg.vmMemoryMiB = b.u64("vmMemoryMiB", 1048576).value_or(targetVm.ramMiB);
        if (auto bw = b.num("bandwidthMiBPerSec")) cfg.bandwidthMiBPerSec = *bw;
        if (auto dr = b.num("dirtyPageRateMiBPerSec")) cfg.dirtyPageRateMiBPerSec = *dr;
        if (auto ps = b.u64("pageSizeBytes", 65536)) cfg.pageSizeBytes = *ps;
        if (auto mp = b.u64("maxPrecopyIterations", 16)) cfg.maxPrecopyIterations = static_cast<std::uint32_t>(*mp);
        if (auto th = b.num("stopAndCopyThresholdMiB")) cfg.stopAndCopyThresholdMiB = *th;
        if (auto ov = b.num("stopAndCopyOverheadMs")) cfg.stopAndCopyOverheadMs = *ov;
        if (auto to = b.num("timeoutMs")) cfg.timeoutMs = *to;
        if (auto fi = b.str("failureInjection")) cfg.failureInjection = *fi;

        const bool runToCompletion = b.boolean("runToCompletion").value_or(true);
        const bool saveToDb = b.boolean("saveToDb").value_or(true);
        const MigrationSession& sess = engine_.startMigration(cfg, runToCompletion);

        if (saveToDb && (sess.state == MigrationState::Completed || sess.state == MigrationState::Failed)) {
            persistence::Database& db = requireDb();
            persistence::MigrationSessionRow row;
            row.vmId = sess.config.vmId;
            row.sourceHostId = sess.config.sourceHostId;
            row.destHostId = sess.config.destHostId;
            row.state = toString(sess.state);
            row.configJson = toJson(sess.config).dump();
            row.metricsJson = toJson(sess.metrics).dump();
            const json sj = toJson(sess);
            row.iterationsJson = sj["iterations"].dump();
            row.timelineJson = sj["timeline"].dump();
            db.saveMigrationSession(row);
        }

        broadcastSnapshot();
        return ApiResponse{200,
                           {{"session", toJson(sess)},
                            {"migration", migrationStateJson(engine_.migration())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::stepMigration(const std::string& body) {
    return guarded([&] {
        Body b(body, {"steps"});
        const std::uint32_t steps = static_cast<std::uint32_t>(b.u64("steps", 32).value_or(1));
        const MigrationSession& sess = engine_.stepMigration(steps);
        if (sess.state == MigrationState::Completed || sess.state == MigrationState::Failed) {
            persistence::Database& db = requireDb();
            persistence::MigrationSessionRow row;
            row.vmId = sess.config.vmId;
            row.sourceHostId = sess.config.sourceHostId;
            row.destHostId = sess.config.destHostId;
            row.state = toString(sess.state);
            row.configJson = toJson(sess.config).dump();
            row.metricsJson = toJson(sess.metrics).dump();
            const json sj = toJson(sess);
            row.iterationsJson = sj["iterations"].dump();
            row.timelineJson = sj["timeline"].dump();
            db.saveMigrationSession(row);
        }
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"session", toJson(sess)},
                            {"migration", migrationStateJson(engine_.migration())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::controlMigration(const std::string& body) {
    return guarded([&] {
        Body b(body, {"action"});
        const std::string action = b.requireStr("action");
        if (action == "pause") engine_.pauseMigration();
        else if (action == "resume") engine_.resumeMigration();
        else if (action == "cancel") engine_.cancelMigration();
        else if (action == "reset") {
            engine_.cancelMigration();
            engine_.migration().reset();
        }
        else throw SimError(ErrorCode::InvalidArgument, "unknown migration action '" + action + "' (expected pause|resume|cancel|reset)");
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"session", toJson(engine_.migration().activeSession())},
                            {"migration", migrationStateJson(engine_.migration())},
                            {"state", snapshotJson(engine_)}}};
    });
}

// ---- REST: P8 Virtualization Security ---------------------------------------

ApiResponse ApiController::securityState() {
    return guarded([&] { return ApiResponse{200, securityStateJson(engine_.security())}; });
}

ApiResponse ApiController::configureSecurityPolicy(const std::string& body) {
    return guarded([&] {
        Body b(body, {"enforceMemoryIsolation", "enforceCrossVmTransferBlock", "enforceCpuQuotas",
                      "enforceMemoryQuotas", "enforceVcpuQuotas", "enforceWorkloadQuotas",
                      "strictZeroTrustHypercalls", "auditPermittedAccesses", "reset"});
        if (b.boolean("reset").value_or(false)) {
            engine_.resetSecurity();
        } else {
            SecurityPolicy p = engine_.security().policy();
            if (auto v = b.boolean("enforceMemoryIsolation")) p.enforceMemoryIsolation = *v;
            if (auto v = b.boolean("enforceCrossVmTransferBlock")) p.enforceCrossVmTransferBlock = *v;
            if (auto v = b.boolean("enforceCpuQuotas")) p.enforceCpuQuotas = *v;
            if (auto v = b.boolean("enforceMemoryQuotas")) p.enforceMemoryQuotas = *v;
            if (auto v = b.boolean("enforceVcpuQuotas")) p.enforceVcpuQuotas = *v;
            if (auto v = b.boolean("enforceWorkloadQuotas")) p.enforceWorkloadQuotas = *v;
            if (auto v = b.boolean("strictZeroTrustHypercalls")) p.strictZeroTrustHypercalls = *v;
            if (auto v = b.boolean("auditPermittedAccesses")) p.auditPermittedAccesses = *v;
            engine_.security().updatePolicy(p, engine_.clock().tick(), engine_.clock().nowUs());

            persistence::Database& db = requireDb();
            json qArr = json::array();
            for (const auto& q : engine_.security().vmQuotas()) qArr.push_back(toJson(q));
            db.saveSecurityPolicySnapshot(toJson(p).dump(), qArr.dump());
        }
        broadcastSnapshot();
        return ApiResponse{200, {{"security", securityStateJson(engine_.security())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::configureSecurityQuota(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "maxVcpus", "maxRamMiB", "maxCpuSharePct", "maxActiveWorkloads"});
        const Id vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(0));
        ResourceQuota q = engine_.security().quotaForVm(vmId);
        q.vmId = vmId;
        if (auto vc = b.u64("maxVcpus", 64)) q.maxVcpus = static_cast<std::uint32_t>(*vc);
        if (auto rm = b.u64("maxRamMiB", 1048576)) q.maxRamMiB = *rm;
        if (auto cp = b.num("maxCpuSharePct")) q.maxCpuSharePct = *cp;
        if (auto wl = b.u64("maxActiveWorkloads", 256)) q.maxActiveWorkloads = static_cast<std::uint32_t>(*wl);
        engine_.security().setQuota(q, engine_.clock().tick(), engine_.clock().nowUs());
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"quota", toJson(q)}, {"security", securityStateJson(engine_.security())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::configureSecurityBoundary(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "securityDomainId", "hpaStartFrame", "hpaEndFrame", "isolated"});
        const Id vmId = static_cast<Id>(b.requireU64("vmId", kU32Max));
        const auto& bounds = engine_.security().boundaries();
        auto curIt = std::find_if(bounds.begin(), bounds.end(),
                                  [vmId](const IsolationBoundary& x) { return x.vmId == vmId; });
        const std::uint32_t domId = static_cast<std::uint32_t>(
            b.u64("securityDomainId", kU32Max).value_or(curIt != bounds.end() ? curIt->securityDomainId : 100u + vmId));
        const std::uint64_t startF =
            b.u64("hpaStartFrame").value_or(curIt != bounds.end() ? curIt->hpaStartFrame : 0x100ULL * vmId);
        const std::uint64_t endF =
            b.u64("hpaEndFrame").value_or(curIt != bounds.end() ? curIt->hpaEndFrame : 0x100ULL * vmId + 0xFFULL);
        const bool iso =
            b.boolean("isolated").value_or(curIt != bounds.end() ? curIt->isolated : true);
        const IsolationBoundary updated = engine_.security().configureBoundary(
            vmId, domId, startF, endF, iso, engine_.clock().tick(), engine_.clock().nowUs());
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"boundary",
                             {{"vmId", updated.vmId},
                              {"vmName", updated.vmName},
                              {"hostId", updated.hostId},
                              {"securityDomainId", updated.securityDomainId},
                              {"hpaStartFrame", updated.hpaStartFrame},
                              {"hpaEndFrame", updated.hpaEndFrame},
                              {"allocatedVcpus", updated.allocatedVcpus},
                              {"allocatedRamMiB", updated.allocatedRamMiB},
                              {"activeWorkloads", updated.activeWorkloads},
                              {"isolated", updated.isolated}}},
                            {"security", securityStateJson(engine_.security())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::evaluateSecurityAccess(const std::string& body) {
    return guarded([&] {
        Body b(body, {"sourceVmId", "targetVmId", "resourceType", "requestedValue", "operation"});
        SecurityAccessRequest req;
        req.sourceVmId = static_cast<Id>(b.u64("sourceVmId", kU32Max).value_or(1));
        if (auto tv = b.u64("targetVmId", kU32Max)) req.targetVmId = static_cast<Id>(*tv);
        req.resourceType = b.str("resourceType").value_or("MEMORY");
        req.requestedValue = b.u64("requestedValue").value_or(0);
        req.operation = b.str("operation").value_or("READ");

        const SecurityAccessResult res =
            engine_.security().evaluateAccess(req, engine_.clock().tick(), engine_.clock().nowUs());

        persistence::Database& db = requireDb();
        persistence::SecurityAuditRow row;
        row.tick = res.auditRecord.tick;
        row.timeUs = res.auditRecord.timeUs;
        row.eventType = toString(res.auditRecord.type);
        row.severity = toString(res.auditRecord.severity);
        row.sourceVmId = res.auditRecord.sourceVmId;
        row.targetVmId = res.auditRecord.targetVmId;
        row.resourceType = res.auditRecord.resourceType;
        row.action = res.auditRecord.action;
        row.allowed = res.auditRecord.allowed;
        row.reason = res.auditRecord.reason;
        db.saveSecurityAuditEvent(row);

        broadcastSnapshot();
        return ApiResponse{200,
                           {{"result",
                             {{"allowed", res.allowed},
                              {"eventType", toString(res.eventType)},
                              {"severity", toString(res.severity)},
                              {"reason", res.reason},
                              {"auditRecord", toJson(res.auditRecord)}}},
                            {"security", securityStateJson(engine_.security())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::runSecurityExperiment(const std::string& body) {
    return guarded([&] {
        Body b(body, {"experimentId", "saveToDb"});
        const std::string expId = b.requireStr("experimentId");
        const bool saveToDb = b.boolean("saveToDb").value_or(true);
        const SecurityExperimentReport rep =
            engine_.security().runExperiment(expId, engine_.clock().tick(), engine_.clock().nowUs());
        if (saveToDb) {
            persistence::Database& db = requireDb();
            for (const auto& ev : rep.eventsGenerated) {
                persistence::SecurityAuditRow row;
                row.tick = ev.tick;
                row.timeUs = ev.timeUs;
                row.eventType = toString(ev.type);
                row.severity = toString(ev.severity);
                row.sourceVmId = ev.sourceVmId;
                row.targetVmId = ev.targetVmId;
                row.resourceType = ev.resourceType;
                row.action = ev.action;
                row.allowed = ev.allowed;
                row.reason = ev.reason;
                db.saveSecurityAuditEvent(row);
            }
        }
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"report", toJson(rep)},
                            {"security", securityStateJson(engine_.security())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::securityAuditLog() {
    return guarded([&] {
        json audit = json::array();
        for (const auto& ev : engine_.security().auditLog()) audit.push_back(toJson(ev));
        return ApiResponse{200, {{"auditLog", audit}, {"metrics", toJson(engine_.security().metrics())}}};
    });
}

// ---- REST: Phase 4 Paging & Frame Management --------------------------------

ApiResponse ApiController::pagingState() {
    return guarded([&] { return ApiResponse{200, pagingStateJson(engine_.paging())}; });
}

ApiResponse ApiController::configurePaging(const std::string& body) {
    return guarded([&] {
        Body b(body, {"algorithm", "frameCount", "pageSizeKiB", "avgObjectBytes",
                      "workingSetWindow", "hugePagesEnabled", "ksmAutoEnabled", "reset"});
        if (b.boolean("reset").value_or(false)) {
            engine_.paging().reset();
        } else {
            PagingConfig cfg = engine_.paging().config();
            if (auto alg = b.str("algorithm")) cfg.algorithm = parsePageReplacementAlgorithm(*alg);
            if (auto fc = b.u64("frameCount", 128)) cfg.frameCount = static_cast<std::uint32_t>(*fc);
            if (auto ps = b.u64("pageSizeKiB", 2048)) cfg.pageSizeKiB = static_cast<std::uint32_t>(*ps);
            if (auto ab = b.u64("avgObjectBytes", 1048576)) cfg.avgObjectBytes = static_cast<std::uint32_t>(*ab);
            if (auto ws = b.u64("workingSetWindow", 64)) cfg.workingSetWindow = static_cast<std::uint32_t>(*ws);
            if (auto hp = b.boolean("hugePagesEnabled")) cfg.hugePagesEnabled = *hp;
            if (auto ka = b.boolean("ksmAutoEnabled")) cfg.ksmAutoEnabled = *ka;
            engine_.paging().configure(cfg, engine_.clock().tick());
        }
        broadcastSnapshot();
        return ApiResponse{200, {{"paging", pagingStateJson(engine_.paging())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::accessPagingPage(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "vpn", "write", "contentHash", "algorithm"});
        const Id vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        const std::uint64_t vpn = b.requireU64("vpn");
        const bool write = b.boolean("write").value_or(false);
        const auto hash = b.u64("contentHash");
        std::optional<PageReplacementAlgorithm> alg;
        if (auto a = b.str("algorithm")) alg = parsePageReplacementAlgorithm(*a);
        const PagingStepRecord step =
            engine_.paging().accessPage(vmId, vpn, write, engine_.clock().tick(), {}, hash, alg);
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"step", toJson(step)}, {"paging", pagingStateJson(engine_.paging())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::runPagingTrace(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "sequence", "includeWrites", "algorithm"});
        const Id vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        auto seqOpt = b.u64List("sequence");
        if (!seqOpt) throw SimError(ErrorCode::InvalidArgument, "field 'sequence' is required");
        const bool writes = b.boolean("includeWrites").value_or(true);
        std::optional<PageReplacementAlgorithm> alg;
        if (auto a = b.str("algorithm")) alg = parsePageReplacementAlgorithm(*a);
        const auto trace = engine_.paging().runTrace(vmId, *seqOpt, writes, engine_.clock().tick(), alg);
        json traceArr = json::array();
        for (const auto& s : trace) traceArr.push_back(toJson(s));
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"trace", traceArr}, {"paging", pagingStateJson(engine_.paging())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::comparePagingAlgorithms(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "sequence"});
        const Id vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        auto seqOpt = b.u64List("sequence");
        const std::vector<std::uint64_t> seq =
            seqOpt.value_or(std::vector<std::uint64_t>{1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5});
        const PagingComparisonReport rep = engine_.paging().compareAlgorithms(vmId, seq, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{
            200,
            {{"report", toJson(rep)}, {"paging", pagingStateJson(engine_.paging())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::adjustPagingBalloon(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "deltaFrames"});
        const Id vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        const std::int64_t delta = b.i64("deltaFrames").value_or(1);
        const auto q = engine_.paging().adjustBalloon(vmId, static_cast<std::int32_t>(delta), engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"quota",
                             {{"vmId", q.vmId},
                              {"maxFrames", q.maxFrames},
                              {"balloonInflatedFrames", q.balloonInflatedFrames},
                              {"effectiveLimit", q.effectiveLimit()},
                              {"residentFrames", q.residentFrames},
                              {"pressurePct", q.pressurePct}}},
                            {"paging", pagingStateJson(engine_.paging())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::configurePagingQuota(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "maxFrames"});
        const Id vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        const std::uint32_t maxFrames = static_cast<std::uint32_t>(b.requireU64("maxFrames", 128));
        const auto q = engine_.paging().setVmQuota(vmId, maxFrames, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"quota",
                             {{"vmId", q.vmId},
                              {"maxFrames", q.maxFrames},
                              {"balloonInflatedFrames", q.balloonInflatedFrames},
                              {"effectiveLimit", q.effectiveLimit()},
                              {"residentFrames", q.residentFrames},
                              {"pressurePct", q.pressurePct}}},
                            {"paging", pagingStateJson(engine_.paging())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::runKsmScan() {
    return guarded([&] {
        const KsmScanResult res = engine_.paging().runKsmScan(engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"ksmResult",
                             {{"duplicateGroupsFound", res.duplicateGroupsFound},
                              {"pagesShared", res.pagesShared},
                              {"framesReclaimed", res.framesReclaimed},
                              {"detail", res.detail}}},
                            {"paging", pagingStateJson(engine_.paging())},
                            {"state", snapshotJson(engine_)}}};
    });
}

// ---- REST: Phase 5 I/O & Storage Virtualization -----------------------------

ApiResponse ApiController::storageState() {
    return guarded([&] { return ApiResponse{200, storageStateJson(engine_.storage())}; });
}

ApiResponse ApiController::configureStoragePool(const std::string& body) {
    return guarded([&] {
        Body b(body, {"totalCapacityGiB", "reset"});
        if (b.boolean("reset").value_or(false)) {
            engine_.storage().reset();
        } else {
            const std::uint64_t cap = b.requireU64("totalCapacityGiB", 65536);
            engine_.storage().configurePool(cap, engine_.clock().tick());
        }
        broadcastSnapshot();
        return ApiResponse{200, {{"storage", storageStateJson(engine_.storage())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::createStorageDisk(const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "vmId", "hostId", "format", "provisioning", "ioBackend",
                      "virtualSizeGiB", "initialAllocatedGiB", "queueDepth", "iommuDmaEnabled"});
        CreateDiskRequest req;
        req.name = b.requireStr("name");
        req.vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        req.hostId = static_cast<Id>(b.u64("hostId", kU32Max).value_or(1));
        if (auto f = b.str("format")) req.format = parseStorageFormat(*f);
        if (auto p = b.str("provisioning")) req.provisioning = parseDiskProvisioningMode(*p);
        if (auto io = b.str("ioBackend")) req.ioBackend = parseIoBackendMode(*io);
        req.virtualSizeGiB = b.u64("virtualSizeGiB", 65536).value_or(100);
        req.initialAllocatedGiB = b.u64("initialAllocatedGiB", 65536).value_or(16);
        req.queueDepth = static_cast<std::uint32_t>(b.u64("queueDepth", 256).value_or(32));
        req.iommuDmaEnabled = b.boolean("iommuDmaEnabled").value_or(true);
        const auto& d = engine_.storage().createDisk(req, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{201,
                           {{"diskId", d.id},
                            {"storage", storageStateJson(engine_.storage())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::updateStorageDiskBackend(Id diskId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"ioBackend", "queueDepth", "iommuDmaEnabled"});
        const IoBackendMode mode = parseIoBackendMode(b.requireStr("ioBackend"));
        const std::uint32_t qd = static_cast<std::uint32_t>(b.u64("queueDepth", 256).value_or(32));
        const bool iommu = b.boolean("iommuDmaEnabled").value_or(true);
        engine_.storage().updateDiskBackend(diskId, mode, qd, iommu, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{200, {{"storage", storageStateJson(engine_.storage())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::submitStorageIo(const std::string& body) {
    return guarded([&] {
        Body b(body, {"diskId", "write", "sizeKiB", "batchOps", "readRatioPct", "sequential"});
        const Id diskId = static_cast<Id>(b.u64("diskId", kU32Max).value_or(1));
        const bool write = b.boolean("write").value_or(false);
        const std::uint32_t sizeKiB = static_cast<std::uint32_t>(b.u64("sizeKiB", 65536).value_or(4));
        const std::uint32_t batchOps = static_cast<std::uint32_t>(b.u64("batchOps", 128).value_or(1));
        std::optional<std::uint32_t> readRatioPct;
        if (auto rr = b.u64("readRatioPct", 100)) readRatioPct = static_cast<std::uint32_t>(*rr);
        const bool sequential = b.boolean("sequential").value_or(false);
        const StorageIoRecord rec =
            engine_.storage().submitIo(diskId, write, sizeKiB, engine_.clock().tick(), batchOps, readRatioPct, sequential);
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"ioRecord", toJson(rec)},
                            {"storage", storageStateJson(engine_.storage())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::createStorageSnapshot(const std::string& body) {
    return guarded([&] {
        Body b(body, {"diskId", "label"});
        const Id diskId = static_cast<Id>(b.requireU64("diskId", kU32Max));
        const std::string label = b.requireStr("label");
        const auto& snap = engine_.storage().createSnapshot(diskId, label, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{201,
                           {{"snapshotId", snap.id},
                            {"storage", storageStateJson(engine_.storage())},
                            {"state", snapshotJson(engine_)}}};
    });
}

// ---- REST: Phase 5 Network Virtualization ----------------------------------

ApiResponse ApiController::networkState() {
    return guarded([&] { return ApiResponse{200, networkStateJson(engine_.network())}; });
}

ApiResponse ApiController::resetNetwork() {
    return guarded([&] {
        engine_.network().reset();
        broadcastSnapshot();
        return ApiResponse{200, {{"network", networkStateJson(engine_.network())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::createVirtualSwitch(const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "hostId", "forwardingMode", "pathMode",
                      "vlanIsolationEnabled", "linkBandwidthMbps", "baseLatencyUs", "packetLossPct"});
        CreateSwitchRequest req;
        req.name = b.requireStr("name");
        req.hostId = static_cast<Id>(b.u64("hostId", kU32Max).value_or(1));
        if (auto fm = b.str("forwardingMode")) req.forwardingMode = parseSwitchForwardingMode(*fm);
        if (auto pm = b.str("pathMode")) req.pathMode = parseNetworkPathMode(*pm);
        req.vlanIsolationEnabled = b.boolean("vlanIsolationEnabled").value_or(true);
        if (auto bw = b.num("linkBandwidthMbps")) req.linkBandwidthMbps = *bw;
        if (auto lat = b.num("baseLatencyUs")) req.baseLatencyUs = *lat;
        if (auto loss = b.num("packetLossPct")) req.packetLossPct = *loss;
        const auto& sw = engine_.network().createSwitch(req, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{201,
                           {{"switchId", sw.id},
                            {"network", networkStateJson(engine_.network())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::configureVirtualSwitch(Id switchId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"forwardingMode", "pathMode", "vlanIsolationEnabled",
                      "linkBandwidthMbps", "baseLatencyUs", "packetLossPct"});
        const SwitchForwardingMode fm = parseSwitchForwardingMode(b.requireStr("forwardingMode"));
        const NetworkPathMode pm = parseNetworkPathMode(b.str("pathMode").value_or("BRIDGED"));
        const bool iso = b.boolean("vlanIsolationEnabled").value_or(true);
        const double bw = b.num("linkBandwidthMbps").value_or(10000.0);
        const double lat = b.num("baseLatencyUs").value_or(0.0);
        const double loss = b.num("packetLossPct").value_or(0.0);
        engine_.network().configureSwitch(switchId, fm, pm, iso, bw, engine_.clock().tick(), lat, loss);
        broadcastSnapshot();
        return ApiResponse{200, {{"network", networkStateJson(engine_.network())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::deleteVirtualSwitch(Id switchId) {
    return guarded([&] {
        engine_.network().deleteSwitch(switchId);
        broadcastSnapshot();
        return ApiResponse{200, {{"network", networkStateJson(engine_.network())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::attachVirtualNic(const std::string& body) {
    return guarded([&] {
        Body b(body, {"name", "vmId", "hostId", "switchId", "vlanId", "srIovVf"});
        AttachVnicRequest req;
        req.name = b.requireStr("name");
        req.vmId = static_cast<Id>(b.u64("vmId", kU32Max).value_or(1));
        req.hostId = static_cast<Id>(b.u64("hostId", kU32Max).value_or(1));
        req.switchId = static_cast<Id>(b.requireU64("switchId", kU32Max));
        req.vlanId = static_cast<std::uint16_t>(b.u64("vlanId", 4094).value_or(10));
        req.srIovVf = b.boolean("srIovVf").value_or(false);
        const auto& nic = engine_.network().attachVnic(req, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{201,
                           {{"nicId", nic.id},
                            {"network", networkStateJson(engine_.network())},
                            {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::updateVirtualNic(Id nicId, const std::string& body) {
    return guarded([&] {
        Body b(body, {"switchId", "vlanId", "linkUp", "srIovVf"});
        const Id swId = static_cast<Id>(b.requireU64("switchId", kU32Max));
        const std::uint16_t vlan = static_cast<std::uint16_t>(b.u64("vlanId", 4094).value_or(10));
        const bool up = b.boolean("linkUp").value_or(true);
        const bool vf = b.boolean("srIovVf").value_or(false);
        engine_.network().updateVnic(nicId, swId, vlan, up, vf, engine_.clock().tick());
        broadcastSnapshot();
        return ApiResponse{200, {{"network", networkStateJson(engine_.network())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::sendNetworkPacket(const std::string& body) {
    return guarded([&] {
        Body b(body, {"sourceNicId", "destNicId", "packetBytes", "burstCount"});
        const Id srcId = static_cast<Id>(b.requireU64("sourceNicId", kU32Max));
        const Id dstId = static_cast<Id>(b.requireU64("destNicId", kU32Max));
        const std::uint32_t bytes = static_cast<std::uint32_t>(b.u64("packetBytes", 9000).value_or(1500));
        const std::uint32_t burst = static_cast<std::uint32_t>(b.u64("burstCount", 256).value_or(1));
        const PacketTraceRecord rec =
            engine_.network().sendPacket(srcId, dstId, bytes, engine_.clock().tick(), burst);
        broadcastSnapshot();
        return ApiResponse{200,
                           {{"packet", toJson(rec)},
                            {"network", networkStateJson(engine_.network())},
                            {"state", snapshotJson(engine_)}}};
    });
}

// ---- WebSocket --------------------------------------------------------------

void ApiController::onClientConnected(const std::function<void(const std::string&, const std::string&)>& attach) {
    std::lock_guard<std::mutex> lock(mutex_);
    const std::string hello = json{{"type", "hello"},
                                   {"protocol", kProtocolVersion},
                                   {"simulated", true},
                                   {"version", info_.version}}
                                  .dump();
    attach(hello, snapshotMessage());
}

std::string ApiController::onClientMessage(const std::string& text) {
    std::lock_guard<std::mutex> lock(mutex_);
    json msg;
    try {
        msg = json::parse(text);
    } catch (const json::parse_error&) {
        return json{{"type", "error"}, {"error", {{"code", "INVALID_JSON"}, {"message", "message is not valid JSON"}}}}.dump();
    }
    const std::string type =
        msg.is_object() && msg.contains("type") && msg["type"].is_string() ? msg["type"].get<std::string>() : "";
    if (type == "resync") return snapshotMessage();
    if (type == "ping")
        return json{{"type", "pong"}, {"nonce", msg.value("nonce", json(nullptr))}, {"tick", engine_.clock().tick()}}.dump();
    return json{{"type", "error"},
                {"error",
                 {{"code", "UNKNOWN_MESSAGE"}, {"message", "unsupported message type '" + type + "' (expected resync|ping)"}}}}
        .dump();
}

}  // namespace virtusim::api
