#pragma once
#include <cstddef>
#include <cstdint>
#include <deque>
#include <functional>
#include <map>
#include <vector>

#include "simulation/Event.hpp"

namespace virtusim {

/// Synchronous, in-process publish/subscribe bus with a bounded retention window.
/// Retention lets late/reconnecting clients backfill via since(seq).
class EventBus {
public:
    using Handler = std::function<void(const SimEvent&)>;
    using SubscriptionId = std::uint64_t;

    explicit EventBus(std::size_t retention = 16384);

    /// Assigns seq + epoch, stores the event, notifies subscribers in subscription order.
    const SimEvent& publish(SimEvent event);

    SubscriptionId subscribe(Handler handler);
    void unsubscribe(SubscriptionId id);

    /// Events with seq > afterSeq (oldest first), at most `limit`.
    std::vector<SimEvent> since(std::uint64_t afterSeq, std::size_t limit) const;

    /// Clears retained events and restarts seq numbering under a new epoch.
    void beginEpoch(std::uint64_t epoch);

    std::uint64_t lastSeq() const noexcept { return lastSeq_; }
    std::uint64_t epoch() const noexcept { return epoch_; }
    std::uint64_t oldestRetainedSeq() const noexcept { return retained_.empty() ? lastSeq_ + 1 : retained_.front().seq; }
    std::size_t retainedCount() const noexcept { return retained_.size(); }

private:
    std::size_t retention_;
    std::uint64_t lastSeq_ = 0;
    std::uint64_t epoch_ = 0;
    std::deque<SimEvent> retained_;
    std::map<SubscriptionId, Handler> handlers_;
    SubscriptionId nextSubscription_ = 1;
};

}  // namespace virtusim
