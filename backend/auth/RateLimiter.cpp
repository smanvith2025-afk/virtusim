#include "auth/RateLimiter.hpp"

#include <algorithm>

namespace virtusim::auth {

bool RateLimiter::allow(const std::string& key, int maxRequests, int windowSeconds, int* retryAfterSecOut) {
    if (maxRequests <= 0 || windowSeconds <= 0) return true;
    const auto now = std::chrono::steady_clock::now();
    const auto cutoff = now - std::chrono::seconds(windowSeconds);

    std::lock_guard<std::mutex> lk(mutex_);
    auto& q = buckets_[key];
    while (!q.empty() && q.front() <= cutoff) q.pop_front();
    if (static_cast<int>(q.size()) >= maxRequests) {
        if (retryAfterSecOut) {
            const auto waitSec = std::chrono::duration_cast<std::chrono::seconds>(q.front() - cutoff).count();
            *retryAfterSecOut = static_cast<int>(std::max<long long>(1, waitSec + 1));
        }
        return false;
    }
    q.push_back(now);
    return true;
}

void RateLimiter::clear() {
    std::lock_guard<std::mutex> lk(mutex_);
    buckets_.clear();
}

}  // namespace virtusim::auth
