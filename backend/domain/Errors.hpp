#pragma once
#include <stdexcept>
#include <string>

namespace virtusim {

enum class ErrorCode {
    InvalidArgument,     // Malformed / out-of-range input.
    NotFound,            // Referenced entity does not exist.
    CapacityExceeded,    // Simulated resource limit reached (hosts, VMs, RAM...).
    InvalidState,        // Operation not permitted in the entity's current state.
    InvariantViolation,  // Engine detected an internal consistency failure (always a bug).
};

const char* toString(ErrorCode code) noexcept;

/// Single error type thrown by the domain and simulation layers.
/// The API layer maps ErrorCode -> HTTP status; the engine never knows about HTTP.
class SimError : public std::runtime_error {
public:
    SimError(ErrorCode code, const std::string& message) : std::runtime_error(message), code_(code) {}
    ErrorCode code() const noexcept { return code_; }

private:
    ErrorCode code_;
};

}  // namespace virtusim
