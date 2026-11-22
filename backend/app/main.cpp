// VIRTUSIM application server entry point.
// Usage: virtusim_server [--port 18080] [--seed 42] [--db virtusim.db | --no-db]
#include <cstdlib>
#include <iostream>
#include <memory>
#include <string>

#include "api/ApiController.hpp"
#include "api/Server.hpp"
#include "persistence/Database.hpp"
#include "simulation/SimulationEngine.hpp"

int main(int argc, char** argv) {
    using namespace virtusim;
    api::ServerOptions serverOptions;
    EngineConfig engineConfig;
    std::string dbPath = "virtusim.db";
    bool useDb = true;

    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        auto next = [&]() -> std::string {
            if (i + 1 >= argc) {
                std::cerr << "missing value for " << arg << "\n";
                std::exit(2);
            }
            return argv[++i];
        };
        try {
            if (arg == "--port") serverOptions.port = static_cast<std::uint16_t>(std::stoul(next()));
            else if (arg == "--seed") engineConfig.seed = std::stoull(next());
            else if (arg == "--db") dbPath = next();
            else if (arg == "--no-db") useDb = false;
            else if (arg == "--help" || arg == "-h") {
                std::cout << "virtusim_server [--port N] [--seed N] [--db PATH | --no-db]\n";
                return 0;
            } else {
                std::cerr << "unknown argument: " << arg << "\n";
                return 2;
            }
        } catch (const std::exception&) {
            std::cerr << "invalid value for " << arg << "\n";
            return 2;
        }
    }

    try {
        api::ServerInfo info;
        std::unique_ptr<persistence::Database> db;
        if (useDb) {
            db = std::make_unique<persistence::Database>(dbPath);
            const int applied = db->migrate();
            info.schemaVersion = db->schemaVersion();
            info.databasePath = dbPath;
            std::cout << "[virtusim] database " << dbPath << " schema v" << info.schemaVersion << " (" << applied
                      << " migration(s) applied)\n";
        }
        SimulationEngine engine(engineConfig);
        api::ApiController controller(engine, info, db.get());
        std::cout << "[virtusim] SIMULATED environment - no real hardware is controlled. seed=" << engine.seed()
                  << " timestep=" << engine.clock().timestepUs() << "us\n";
        api::runServer(controller, serverOptions);
    } catch (const std::exception& e) {
        std::cerr << "[virtusim] fatal: " << e.what() << "\n";
        return 1;
    }
    return 0;
}
