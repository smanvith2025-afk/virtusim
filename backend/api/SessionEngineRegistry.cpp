#include "api/SessionEngineRegistry.hpp"

#include <utility>
#include <vector>

namespace virtusim::api {

void UserWorkspace::attachWsClient(void* conn, std::function<void(const std::string&)> sender) {
    if (!conn || !sender) return;
    std::lock_guard<std::mutex> lock(wsMutex);
    wsClients[conn] = std::move(sender);
    lastActive = std::chrono::steady_clock::now();
}

void UserWorkspace::detachWsClient(void* conn) {
    if (!conn) return;
    std::lock_guard<std::mutex> lock(wsMutex);
    wsClients.erase(conn);
}

void UserWorkspace::broadcast(const std::string& msg) {
    std::vector<std::function<void(const std::string&)>> targets;
    {
        std::lock_guard<std::mutex> lock(wsMutex);
        targets.reserve(wsClients.size());
        for (const auto& [_, fn] : wsClients) targets.push_back(fn);
    }
    for (const auto& fn : targets) {
        if (fn) fn(msg);
    }
}

std::size_t UserWorkspace::wsCount() const {
    std::lock_guard<std::mutex> lock(wsMutex);
    return wsClients.size();
}

void UserWorkspace::touch() {
    std::lock_guard<std::mutex> lock(wsMutex);
    lastActive = std::chrono::steady_clock::now();
}

SessionEngineRegistry::SessionEngineRegistry(EngineConfig baseConfig, ServerInfo baseInfo, persistence::Database* db)
    : baseConfig_(std::move(baseConfig)), baseInfo_(std::move(baseInfo)), db_(db) {}

std::shared_ptr<UserWorkspace> SessionEngineRegistry::createWorkspaceLocked(std::optional<std::int64_t> userId) {
    auto ws = std::make_shared<UserWorkspace>();
    ws->userId = userId;
    ws->engine = std::make_unique<SimulationEngine>(baseConfig_);
    ws->controller = std::make_unique<ApiController>(*ws->engine, baseInfo_, db_);
    ws->controller->setOwnerUserId(userId);
    std::weak_ptr<UserWorkspace> weakWs = ws;
    ws->controller->setBroadcaster([weakWs](const std::string& msg) {
        if (auto locked = weakWs.lock()) locked->broadcast(msg);
    });
    ws->lastActive = std::chrono::steady_clock::now();
    return ws;
}

std::shared_ptr<UserWorkspace> SessionEngineRegistry::getOrCreate(std::int64_t userId) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = userWorkspaces_.find(userId);
    if (it != userWorkspaces_.end() && it->second) {
        it->second->touch();
        return it->second;
    }
    auto ws = createWorkspaceLocked(userId);
    userWorkspaces_[userId] = ws;
    return ws;
}

std::shared_ptr<UserWorkspace> SessionEngineRegistry::defaultAnonymousWorkspace() {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!anonymousWorkspace_) {
        anonymousWorkspace_ = createWorkspaceLocked(std::nullopt);
    }
    anonymousWorkspace_->touch();
    return anonymousWorkspace_;
}

bool SessionEngineRegistry::evictUser(std::int64_t userId) {
    std::lock_guard<std::mutex> lock(mutex_);
    return userWorkspaces_.erase(userId) > 0;
}

std::size_t SessionEngineRegistry::activeWorkspaceCount() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return userWorkspaces_.size() + (anonymousWorkspace_ ? 1u : 0u);
}

std::size_t SessionEngineRegistry::totalWsConnections() const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::size_t total = anonymousWorkspace_ ? anonymousWorkspace_->wsCount() : 0u;
    for (const auto& [_, ws] : userWorkspaces_) {
        if (ws) total += ws->wsCount();
    }
    return total;
}

}  // namespace virtusim::api
