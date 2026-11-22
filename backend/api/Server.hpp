#pragma once
#include <cstdint>

#include "api/ApiController.hpp"

namespace virtusim::api {

struct ServerOptions {
    std::uint16_t port = 18080;
    std::string bindAddress = "127.0.0.1";  // Loopback only: this is a local lab tool.
    std::uint16_t threads = 4;
};

/// Crow adapter: maps HTTP routes and the /ws WebSocket onto ApiController.
/// Blocks until the server stops (Ctrl+C).
void runServer(ApiController& controller, const ServerOptions& options);

}  // namespace virtusim::api
