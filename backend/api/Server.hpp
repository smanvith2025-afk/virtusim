#pragma once
#include <cstdint>
#include <string>
#include <vector>

#include "api/ApiController.hpp"

namespace virtusim::persistence {
class Database;
}

namespace virtusim::api {

struct ServerOptions {
    std::string bindAddress = "127.0.0.1";
    std::uint16_t port = 18080;
    std::vector<std::string> allowedOrigins = {
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8080",
        "http://127.0.0.1:8080"
    };
    bool allowAnonymousLocal = false;
    bool cookieSecure = false;
    std::string cookieSameSite = "Lax";
    int sessionTtlHours = 24;
    bool allowDevResetPreview = false;
};

int runHttpServer(const EngineConfig& engineConfig,
                  const ServerInfo& info,
                  persistence::Database& db,
                  const ServerOptions& options);

}  // namespace virtusim::api
