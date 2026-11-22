#include "api/ApiController.hpp"

#include <algorithm>
#include <limits>
#include <set>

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
        else if (action == "resume") vm = &engine_.resumeVm(vmId);
        else if (action == "stop") vm = &engine_.stopVm(vmId);
        else throw SimError(ErrorCode::InvalidArgument, "unknown vm lifecycle action '" + action + "' (expected start|pause|resume|stop)");
        json result = toJson(*vm, engine_.hypervisor());
        broadcastSnapshot();
        return ApiResponse{200, {{"vm", result}, {"state", snapshotJson(engine_)}}};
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
        json result = toJson(w);
        broadcastSnapshot();
        return ApiResponse{201, {{"workload", result}, {"state", snapshotJson(engine_)}}};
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
        for (const auto& w : list) arr.push_back(toJson(w));
        broadcastSnapshot();
        return ApiResponse{201, {{"workloads", arr}, {"state", snapshotJson(engine_)}}};
    });
}

// ---- REST: Scheduler & Simulation Control -----------------------------------

ApiResponse ApiController::configureScheduler(const std::string& body) {
    return guarded([&] {
        Body b(body, {"algorithm", "quantumTicks", "preemptive", "higherNumberHigherPriority", "contextSwitchOverheadTicks"});
        SchedulerConfig cfg = engine_.schedulerConfig();
        if (auto alg = b.str("algorithm")) cfg.algorithm = parseSchedulerAlgorithm(*alg);
        if (auto q = b.u64("quantumTicks", 1000)) cfg.quantumTicks = *q;
        if (auto p = b.boolean("preemptive")) cfg.preemptive = *p;
        if (auto d = b.boolean("higherNumberHigherPriority")) cfg.higherNumberHigherPriority = *d;
        if (auto ov = b.u64("contextSwitchOverheadTicks", 20)) cfg.contextSwitchOverheadTicks = *ov;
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

// ---- REST: SQLite Experiments & Multi-Algorithm Comparison ------------------

ApiResponse ApiController::listExperiments() {
    return guarded([&] {
        persistence::Database& db = requireDb();
        json list = json::array();
        for (const auto& r : db.listExperiments()) list.push_back(toJson(r, false));
        return ApiResponse{200, {{"experiments", list}}};
    });
}

ApiResponse ApiController::saveExperiment(const std::string& body) {
    return guarded([&] {
        Body b(body, {"name"});
        const std::string name = b.str("name").value_or("exp-" + std::string(engine_.scheduler().name()) + "-t" +
                                                        std::to_string(engine_.clock().tick()));
        validateEntityName("experiment", name);

        persistence::Database& db = requireDb();
        const json snap = snapshotJson(engine_);
        const json metrics = toJson(engine_.computeMetrics());

        persistence::ExperimentRecord rec;
        rec.name = name;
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
        auto saved = db.loadExperiment(id);
        return ApiResponse{201, {{"experiment", saved ? toJson(*saved, true) : json::object()}}};
    });
}

ApiResponse ApiController::getExperiment(std::int64_t id) {
    return guarded([&] {
        persistence::Database& db = requireDb();
        auto rec = db.loadExperiment(id);
        if (!rec) throw SimError(ErrorCode::NotFound, "experiment " + std::to_string(id) + " not found");
        return ApiResponse{200, {{"experiment", toJson(*rec, true)}}};
    });
}

ApiResponse ApiController::deleteExperiment(std::int64_t id) {
    return guarded([&] {
        persistence::Database& db = requireDb();
        if (!db.deleteExperiment(id))
            throw SimError(ErrorCode::NotFound, "experiment " + std::to_string(id) + " not found");
        return ApiResponse{200, {{"deletedExperimentId", id}}};
    });
}

ApiResponse ApiController::compareAlgorithms(const std::string& body) {
    return guarded([&] {
        Body b(body, {"ticks", "quantumTicks", "contextSwitchOverheadTicks", "preemptivePriority", "saveToDb", "namePrefix"});
        const std::uint64_t ticks = b.u64("ticks", 5000).value_or(40);
        const std::uint64_t quantum = b.u64("quantumTicks", 1000).value_or(2);
        const std::uint64_t overhead = b.u64("contextSwitchOverheadTicks", 20).value_or(
            engine_.schedulerConfig().contextSwitchOverheadTicks);
        const bool preemptPrio = b.boolean("preemptivePriority").value_or(true);
        const bool saveToDb = b.boolean("saveToDb").value_or(true);
        const std::string prefix = b.str("namePrefix").value_or("cmp");

        // Capture the current topology and workload definitions from the live engine.
        // If the live engine has no hosts or workloads yet, use a standard 2-host contention scenario.
        const bool useLiveTopology = !engine_.hosts().hosts().empty() && !engine_.workloads().all().empty();

        const std::array<SchedulerAlgorithm, 5> algs = {
            SchedulerAlgorithm::FCFS,
            SchedulerAlgorithm::RoundRobin,
            SchedulerAlgorithm::Priority,
            SchedulerAlgorithm::SJF,
            SchedulerAlgorithm::WeightedFair,
        };

        json runs = json::array();
        persistence::Database& db = requireDb();

        for (SchedulerAlgorithm alg : algs) {
            EngineConfig cfg = engine_.config();
            cfg.scheduler.algorithm = alg;
            cfg.scheduler.quantumTicks = quantum;
            cfg.scheduler.preemptive = (alg == SchedulerAlgorithm::RoundRobin ||
                                        alg == SchedulerAlgorithm::WeightedFair ||
                                        (alg == SchedulerAlgorithm::Priority && preemptPrio));
            cfg.scheduler.contextSwitchOverheadTicks = overhead;

            SimulationEngine sim(cfg);
            if (useLiveTopology) {
                for (const Host& h : engine_.hosts().hosts()) {
                    sim.createHost({h.name, h.ramMiB, static_cast<std::uint32_t>(h.cores.size())});
                }
                for (const VirtualMachine& vm : engine_.hypervisor().vms()) {
                    if (vm.deleted) continue;
                    sim.createVm({vm.name,
                                  vm.hostId,
                                  static_cast<std::uint32_t>(vm.vcpuIds.size()),
                                  vm.ramMiB,
                                  vm.priority,
                                  vm.weight,
                                  vm.state == VmState::Running});
                    for (Id vid : vm.vcpuIds) {
                        const VirtualCpu& srcVc = engine_.hypervisor().vcpu(vid);
                        sim.configureVcpu(vid, srcVc.priority, srcVc.weight, srcVc.affinityCores);
                    }
                }
                for (const Workload& w : engine_.workloads().all()) {
                    CreateWorkloadRequest wr;
                    wr.vmId = w.vmId;
                    wr.targetVcpuId = w.targetVcpuId;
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
                rec.name = prefix + "-" + std::string(toString(alg));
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
                            {"seed", engine_.seed()},
                            {"ticks", ticks},
                            {"usedLiveTopology", useLiveTopology},
                            {"runs", runs}}};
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
                      "autoAllocateOnFault", "reset"});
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
            engine_.memory().configure(cfg, engine_.clock().tick());
        }
        broadcastSnapshot();
        return ApiResponse{200, {{"memory", memoryStateJson(engine_.memory())}, {"state", snapshotJson(engine_)}}};
    });
}

ApiResponse ApiController::mapMemoryPage(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "vpn", "gpfn", "hpfn", "guestValid", "eptValid", "read", "write", "execute"});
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
        engine_.memory().mapPage(vmId, vpn, gpfn, hpfn, guestValid, eptValid, gPerms, {true, true, true},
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

ApiResponse ApiController::startMigration(const std::string& body) {
    return guarded([&] {
        Body b(body, {"vmId", "sourceHostId", "destHostId", "vmMemoryMiB", "bandwidthMiBPerSec",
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
        else if (action == "reset") engine_.migration().reset();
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
            engine_.security().reset();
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
