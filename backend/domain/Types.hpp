#pragma once
// Core scalar types shared by every VIRTUSIM layer.
// VIRTUSIM is a PURE SIMULATION: none of these types refer to real hardware.
#include <cstdint>

namespace virtusim {

using Id = std::uint32_t;         // Entity id; sequential per entity kind, starts at 1, 0 = none.
using Tick = std::uint64_t;       // Logical simulation tick (never derived from wall-clock or frame rate).
using SimTimeUs = std::uint64_t;  // Simulated time in microseconds.

}  // namespace virtusim
