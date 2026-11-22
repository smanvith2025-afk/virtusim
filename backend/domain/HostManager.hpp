#pragma once
#include <optional>
#include <string>
#include <vector>

#include "domain/Host.hpp"

namespace virtusim {

struct HostLimits {
    std::uint32_t maxHosts = 2;
    std::uint32_t coresPerHost = 4;     // Default cores per host.
    std::uint32_t minCoresPerHost = 1;  // Minimum configurable cores per host.
    std::uint32_t maxCoresPerHost = 4;  // Maximum configurable cores per host (default 4; configurable).
    std::uint32_t minRamMiB = 1024;
    std::uint32_t maxRamMiB = 262144;
};

/// Validates input and owns the simulated physical hosts and their cores.
class HostManager {
public:
    explicit HostManager(HostLimits limits = {});

    Host& create(const std::string& name, std::uint32_t ramMiB,
                 std::optional<std::uint32_t> coreCount = std::nullopt);

    Host& get(Id hostId);
    const Host& get(Id hostId) const;
    PhysicalCore& core(Id coreId);
    const PhysicalCore& core(Id coreId) const;

    std::vector<Host>& hosts() noexcept { return hosts_; }
    const std::vector<Host>& hosts() const noexcept { return hosts_; }
    const HostLimits& limits() const noexcept { return limits_; }
    void setLimits(HostLimits limits);

    std::size_t totalCoreCount() const noexcept { return nextCoreId_ - 1; }
    void clear() noexcept;

private:
    HostLimits limits_;
    std::vector<Host> hosts_;  // Index = id - 1.
    Id nextCoreId_ = 1;
};

/// Shared name rule for hosts, VMs and workloads: 1-32 chars of [A-Za-z0-9 _.-].
void validateEntityName(const std::string& kind, const std::string& name);

}  // namespace virtusim
