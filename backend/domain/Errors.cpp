#include "domain/Errors.hpp"

namespace virtusim {

const char* toString(ErrorCode code) noexcept {
    switch (code) {
        case ErrorCode::InvalidArgument: return "INVALID_ARGUMENT";
        case ErrorCode::NotFound: return "NOT_FOUND";
        case ErrorCode::CapacityExceeded: return "CAPACITY_EXCEEDED";
        case ErrorCode::InvalidState: return "INVALID_STATE";
        case ErrorCode::InvariantViolation: return "INVARIANT_VIOLATION";
    }
    return "UNKNOWN";
}

}  // namespace virtusim
