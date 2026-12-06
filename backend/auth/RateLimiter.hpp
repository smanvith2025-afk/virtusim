#pragma once
#include <chrono>
#include <deque>
#include <mutex>
#include <string>
#include <unordered_map>

namespace virtusim::auth {

/// Thread-safe sliding-window rate limiter keyed by endpoint + client IP / identifier.
class RateLimiter {
public:
    bool allow(const std::string& key, int maxRequests, int windowSeconds, int* retryAfterSecOut = nullptr);
    void clear();

private:
    std::mutex mutex_;
    std::unordered_map<std::string, std::deque<std::chrono::steady_clock::time_point>> buckets_;
};

}  // namespace virtusim::auth
