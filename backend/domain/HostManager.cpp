#include "domain/HostManager.hpp"

#include <algorithm>
#include <cctype>

#include "domain/Errors.hpp"

namespace virtusim {

void validateEntityName(const std::string& kind, const std::string& name) {
    if (name.empty() || name.size() > 32)
        throw SimError(ErrorCode::InvalidArgument, kind + " name must be 1-32 characters");
    for (unsigned char c : name) {
        if (!(std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == ' '))
            throw SimError(ErrorCode::InvalidArgument, kind + " name may only contain letters, digits, space, '-', '_' or '.'");
    }
}

HostManager::HostManager(HostLimits limits) : limits_(limits) {
    if (limits_.coresPerHost == 0 || limits_.minCoresPerHost == 0 || limits_.maxCoresPerHost < limits_.minCoresPerHost)
        throw SimError(ErrorCode::InvalidArgument, "coresPerHost must be > 0");
}

void HostManager::setLimits(HostLimits limits) {
    if (limits.coresPerHost == 0 || limits.minCoresPerHost == 0 || limits.maxCoresPerHost < limits.minCoresPerHost)
        throw SimError(ErrorCode::InvalidArgument, "invalid HostLimits");
    limits_ = limits;
}

Host& HostManager::create(const std::string& name, std::uint32_t ramMiB,
                          std::optional<std::uint32_t> coreCount) {
    validateEntityName("host", name);
    if (hosts_.size() >= limits_.maxHosts)
        throw SimError(ErrorCode::CapacityExceeded, "host limit reached (" + std::to_string(limits_.maxHosts) + ")");
    if (ramMiB < limits_.minRamMiB || ramMiB > limits_.maxRamMiB)
        throw SimError(ErrorCode::InvalidArgument, "host ramMiB must be in [" + std::to_string(limits_.minRamMiB) + ", " +
                                                       std::to_string(limits_.maxRamMiB) + "]");
    const std::uint32_t numCores = coreCount.value_or(limits_.coresPerHost);
    if (numCores < limits_.minCoresPerHost || numCores > limits_.maxCoresPerHost)
        throw SimError(ErrorCode::InvalidArgument, "host cores must be in [" + std::to_string(limits_.minCoresPerHost) + ", " +
                                                       std::to_string(limits_.maxCoresPerHost) + "]");
    if (std::any_of(hosts_.begin(), hosts_.end(), [&](const Host& h) { return h.name == name; }))
        throw SimError(ErrorCode::InvalidArgument, "host name '" + name + "' already exists");

    Host host;
    host.id = static_cast<Id>(hosts_.size() + 1);
    host.name = name;
    host.ramMiB = ramMiB;
    host.cores.reserve(numCores);
    for (std::uint32_t i = 0; i < numCores; ++i) {
        PhysicalCore core;
        core.id = nextCoreId_++;
        core.hostId = host.id;
        core.index = i;
        host.cores.push_back(core);
    }
    hosts_.push_back(std::move(host));
    return hosts_.back();
}

Host& HostManager::get(Id hostId) {
    if (hostId == 0 || hostId > hosts_.size())
        throw SimError(ErrorCode::NotFound, "host " + std::to_string(hostId) + " not found");
    return hosts_[hostId - 1];
}

const Host& HostManager::get(Id hostId) const { return const_cast<HostManager*>(this)->get(hostId); }

PhysicalCore& HostManager::core(Id coreId) {
    if (coreId == 0) throw SimError(ErrorCode::NotFound, "core 0 not found");
    for (Host& h : hosts_) {
        for (PhysicalCore& c : h.cores) {
            if (c.id == coreId) return c;
        }
    }
    throw SimError(ErrorCode::NotFound, "core " + std::to_string(coreId) + " not found");
}

const PhysicalCore& HostManager::core(Id coreId) const { return const_cast<HostManager*>(this)->core(coreId); }

void HostManager::clear() noexcept {
    hosts_.clear();
    nextCoreId_ = 1;
}

}  // namespace virtusim
