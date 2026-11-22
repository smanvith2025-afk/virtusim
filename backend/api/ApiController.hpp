#pragma once
// Transport-independent API controller. Crow (HTTP + WebSocket) is a thin adapter on
// top of this class, which lets integration tests exercise the full API surface
// without opening sockets.
#include <cstdint>
#include <functional>
#include <memory>
#include <mutex>
#include <string>

#include <nlohmann/json.hpp>

#include "persistence/Database.hpp"
#include "simulation/SimulationEngine.hpp"

namespace virtusim::api {

struct ApiResponse {
    int status = 200;
    nlohmann::json body;
};

struct ServerInfo {
    std::string version = "1.0.0-p6p7p8";
    int schemaVersion = 0;  // SQLite schema version (0 = persistence disabled).
    std::string databasePath;
};

class ApiController {
public:
    /// Receives fully-serialised WebSocket messages, in order. Invoked while the
    /// controller lock is held, so implementations must not call back into the controller.
    using Broadcaster = std::function<void(const std::string& message)>;

    ApiController(SimulationEngine& engine, ServerInfo info, persistence::Database* db = nullptr);
    ~ApiController();
    ApiController(const ApiController&) = delete;
    ApiController& operator=(const ApiController&) = delete;

    void setBroadcaster(Broadcaster b);
    void setDatabase(persistence::Database* db) noexcept { db_ = db; }

    // ---- REST: Inspection ---------------------------------------------------
    ApiResponse health();
    ApiResponse state();
    ApiResponse events(const std::string& sinceParam, const std::string& limitParam);
    ApiResponse timeline();
    ApiResponse metrics();

    // ---- REST: Hosts, VMs, vCPUs, Workloads ---------------------------------
    ApiResponse createHost(const std::string& body);
    ApiResponse createVm(const std::string& body);
    ApiResponse vmLifecycle(Id vmId, const std::string& body);
    ApiResponse deleteVm(Id vmId);
    ApiResponse addVcpu(Id vmId, const std::string& body);
    ApiResponse configureVcpu(Id vcpuId, const std::string& body);
    ApiResponse createWorkload(const std::string& body);
    ApiResponse generateWorkloads(const std::string& body);

    // ---- REST: Scheduler & Simulation Control -------------------------------
    ApiResponse configureScheduler(const std::string& body);
    ApiResponse step(const std::string& body);
    ApiResponse simulationControl(const std::string& body);
    ApiResponse reset(const std::string& body);
    ApiResponse loadPreset(const std::string& body);

    // ---- REST: SQLite Experiments & Multi-Algorithm Comparison --------------
    ApiResponse listExperiments();
    ApiResponse saveExperiment(const std::string& body);
    ApiResponse getExperiment(std::int64_t id);
    ApiResponse deleteExperiment(std::int64_t id);
    ApiResponse compareAlgorithms(const std::string& body);

    // ---- REST: P6 Memory Virtualization -------------------------------------
    ApiResponse memoryState();
    ApiResponse configureMemory(const std::string& body);
    ApiResponse mapMemoryPage(const std::string& body);
    ApiResponse translateAddress(const std::string& body);
    ApiResponse flushTlb(const std::string& body);
    ApiResponse runMemoryExperiment(const std::string& body);

    // ---- REST: P7 VM Migration ----------------------------------------------
    ApiResponse migrationState();
    ApiResponse startMigration(const std::string& body);
    ApiResponse stepMigration(const std::string& body);
    ApiResponse controlMigration(const std::string& body);

    // ---- REST: P8 Virtualization Security -----------------------------------
    ApiResponse securityState();
    ApiResponse configureSecurityPolicy(const std::string& body);
    ApiResponse configureSecurityQuota(const std::string& body);
    ApiResponse evaluateSecurityAccess(const std::string& body);
    ApiResponse runSecurityExperiment(const std::string& body);
    ApiResponse securityAuditLog();

    // ---- WebSocket protocol -------------------------------------------------
    /// Runs `attach(helloMsg, snapshotMsg)` under the controller lock so a new client
    /// can register itself without missing or duplicating events.
    void onClientConnected(const std::function<void(const std::string&, const std::string&)>& attach);
    /// Handles an inbound client message; returns the reply to send to that client.
    std::string onClientMessage(const std::string& text);

private:
    template <typename Fn>
    ApiResponse guarded(Fn&& fn);
    std::string snapshotMessage() const;
    void broadcastSnapshot();
    persistence::Database& requireDb();

    SimulationEngine& engine_;
    ServerInfo info_;
    persistence::Database* db_ = nullptr;
    std::unique_ptr<persistence::Database> fallbackDb_;
    mutable std::mutex mutex_;
    Broadcaster broadcaster_;
    EventBus::SubscriptionId subscription_ = 0;
};

nlohmann::json errorBody(const std::string& code, const std::string& message);

}  // namespace virtusim::api
