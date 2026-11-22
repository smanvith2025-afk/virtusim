#pragma once
// Logical simulation clock. Advanced ONLY by the engine's step(); it has no
// relationship with wall-clock time or the frontend's rendering frame rate.
#include "domain/Errors.hpp"
#include "domain/Types.hpp"

namespace virtusim {

class SimulationClock {
public:
    static constexpr SimTimeUs kDefaultTimestepUs = 1000;  // 1 ms initial timestep.

    explicit SimulationClock(SimTimeUs timestepUs = kDefaultTimestepUs) { reset(timestepUs); }

    void reset(SimTimeUs timestepUs) {
        if (timestepUs == 0) throw SimError(ErrorCode::InvalidArgument, "timestep must be > 0 us");
        tick_ = 0;
        nowUs_ = 0;
        timestepUs_ = timestepUs;
    }

    void advance() noexcept {
        ++tick_;
        nowUs_ += timestepUs_;
    }

    Tick tick() const noexcept { return tick_; }
    SimTimeUs nowUs() const noexcept { return nowUs_; }
    SimTimeUs timestepUs() const noexcept { return timestepUs_; }

private:
    Tick tick_ = 0;
    SimTimeUs nowUs_ = 0;
    SimTimeUs timestepUs_ = kDefaultTimestepUs;
};

}  // namespace virtusim
