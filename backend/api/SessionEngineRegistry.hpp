#pragma once
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <unordered_map>

#include "api/ApiController.hpp"
#include "simulation/SimulationEngine.hpp"

namespace virtusim::api {

struct UserWorkspace {
    std::optional<std::int64_t> userId;
    std::unique_ptr<SimulationEngine> engine;
    std::unique_ptr<ApiController> controller;
    mutable std::mutex wsMutex;
    std::unordered_map<void*, std::function<void(const std::string&)>> wsClients;
    std::chrono::steady_clock::time_point lastActive = std::chrono::steady_clock::now();

    void attachWsClient(void* conn, std::function<void(const std::string&)> sender);
    void detachWsClient(void* conn);
    void broadcast(const std::string& msg);
    std::size_t wsCount() const;
    void touch();
};

/// Manages strictly isolated per-user SimulationEngine + ApiController + WebSocket
/// workspaces so concurrent users never share simulation clocks, topologies, or WS streams.
class SessionEngineRegistry {
public:
    SessionEngineRegistry(EngineConfig baseConfig, ServerInfo baseInfo, persistence::Database* db);

    std::shared_ptr<UserWorkspace> getOrCreate(std::int64_t userId);
    std::shared_ptr<UserWorkspace> defaultAnonymousWorkspace();
    bool evictUser(std::int64_t userId);

    std::size_t activeWorkspaceCount() const;
    std::size_t totalWsConnections() const;

private:
    std::shared_ptr<UserWorkspace> createWorkspaceLocked(std::optional<std::int64_t> userId);

    EngineConfig baseConfig_;
    ServerInfo baseInfo_;
    persistence::Database* db_ = nullptr;
    mutable std::mutex mutex_;
    std::unordered_map<std::int64_t, std::shared_ptr<UserWorkspace>> userWorkspaces_;
    std::shared_ptr<UserWorkspace> anonymousWorkspace_;
};

}  // namespace virtusim::api
