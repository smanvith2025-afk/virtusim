#include "api/Server.hpp"

#include <crow.h>

#include <mutex>
#include <unordered_set>

namespace virtusim::api {

namespace {

crow::response toCrow(const ApiResponse& r) {
    crow::response res(r.status, r.body.dump());
    res.set_header("Content-Type", "application/json");
    res.set_header("Cache-Control", "no-store");
    return res;
}

/// Tracks live WebSocket connections. Lock order is always controller -> hub.
class WsHub {
public:
    void add(crow::websocket::connection* c) {
        std::lock_guard<std::mutex> lock(m_);
        conns_.insert(c);
    }
    void remove(crow::websocket::connection* c) {
        std::lock_guard<std::mutex> lock(m_);
        conns_.erase(c);
    }
    void broadcast(const std::string& msg) {
        std::lock_guard<std::mutex> lock(m_);
        for (auto* c : conns_) c->send_text(msg);
    }

private:
    std::mutex m_;
    std::unordered_set<crow::websocket::connection*> conns_;
};

}  // namespace

void runServer(ApiController& controller, const ServerOptions& options) {
    crow::SimpleApp app;
    app.loglevel(crow::LogLevel::Warning);
    WsHub hub;
    controller.setBroadcaster([&hub](const std::string& msg) { hub.broadcast(msg); });

    // Inspection routes
    CROW_ROUTE(app, "/api/v1/health").methods(crow::HTTPMethod::Get)([&] { return toCrow(controller.health()); });
    CROW_ROUTE(app, "/api/v1/state").methods(crow::HTTPMethod::Get)([&] { return toCrow(controller.state()); });
    CROW_ROUTE(app, "/api/v1/events").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        const char* since = req.url_params.get("since");
        const char* limit = req.url_params.get("limit");
        return toCrow(controller.events(since ? since : "", limit ? limit : ""));
    });
    CROW_ROUTE(app, "/api/v1/timeline").methods(crow::HTTPMethod::Get)([&] { return toCrow(controller.timeline()); });
    CROW_ROUTE(app, "/api/v1/metrics").methods(crow::HTTPMethod::Get)([&] { return toCrow(controller.metrics()); });

    // Entity management routes
    CROW_ROUTE(app, "/api/v1/hosts").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.createHost(req.body));
    });
    CROW_ROUTE(app, "/api/v1/vms").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.createVm(req.body));
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>/lifecycle")
        .methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vmId) {
            return toCrow(controller.vmLifecycle(static_cast<Id>(vmId), req.body));
        });
    CROW_ROUTE(app, "/api/v1/vms/<int>").methods(crow::HTTPMethod::Delete)([&](int vmId) {
        return toCrow(controller.deleteVm(static_cast<Id>(vmId)));
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>/vcpus")
        .methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vmId) {
            return toCrow(controller.addVcpu(static_cast<Id>(vmId), req.body));
        });
    CROW_ROUTE(app, "/api/v1/vcpus/<int>/config")
        .methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vcpuId) {
            return toCrow(controller.configureVcpu(static_cast<Id>(vcpuId), req.body));
        });
    CROW_ROUTE(app, "/api/v1/workloads").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.createWorkload(req.body));
    });
    CROW_ROUTE(app, "/api/v1/workloads/generate").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.generateWorkloads(req.body));
    });

    // Scheduler & simulation control routes
    CROW_ROUTE(app, "/api/v1/scheduler/config").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.configureScheduler(req.body));
    });
    CROW_ROUTE(app, "/api/v1/simulation/step").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.step(req.body));
    });
    CROW_ROUTE(app, "/api/v1/simulation/control").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.simulationControl(req.body));
    });
    CROW_ROUTE(app, "/api/v1/simulation/reset").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.reset(req.body));
    });
    CROW_ROUTE(app, "/api/v1/simulation/preset").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.loadPreset(req.body));
    });

    // Experiments & comparison routes
    CROW_ROUTE(app, "/api/v1/experiments")
        .methods(crow::HTTPMethod::Get, crow::HTTPMethod::Post)([&](const crow::request& req) {
            if (req.method == crow::HTTPMethod::Post) return toCrow(controller.saveExperiment(req.body));
            return toCrow(controller.listExperiments());
        });
    CROW_ROUTE(app, "/api/v1/experiments/compare").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.compareAlgorithms(req.body));
    });
    CROW_ROUTE(app, "/api/v1/experiments/<int>")
        .methods(crow::HTTPMethod::Get, crow::HTTPMethod::Delete)([&](const crow::request& req, int expId) {
            if (req.method == crow::HTTPMethod::Delete) return toCrow(controller.deleteExperiment(expId));
            return toCrow(controller.getExperiment(expId));
        });

    // P6 Memory Virtualization routes
    CROW_ROUTE(app, "/api/v1/memory/state").methods(crow::HTTPMethod::Get)([&] {
        return toCrow(controller.memoryState());
    });
    CROW_ROUTE(app, "/api/v1/memory/config").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.configureMemory(req.body));
    });
    CROW_ROUTE(app, "/api/v1/memory/map").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.mapMemoryPage(req.body));
    });
    CROW_ROUTE(app, "/api/v1/memory/translate").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.translateAddress(req.body));
    });
    CROW_ROUTE(app, "/api/v1/memory/tlb/flush").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.flushTlb(req.body));
    });
    CROW_ROUTE(app, "/api/v1/memory/experiment").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.runMemoryExperiment(req.body));
    });

    // P7 VM Migration routes
    CROW_ROUTE(app, "/api/v1/migration/state").methods(crow::HTTPMethod::Get)([&] {
        return toCrow(controller.migrationState());
    });
    CROW_ROUTE(app, "/api/v1/migration/start").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.startMigration(req.body));
    });
    CROW_ROUTE(app, "/api/v1/migration/step").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.stepMigration(req.body));
    });
    CROW_ROUTE(app, "/api/v1/migration/control").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.controlMigration(req.body));
    });

    // P8 Virtualization Security routes
    CROW_ROUTE(app, "/api/v1/security/state").methods(crow::HTTPMethod::Get)([&] {
        return toCrow(controller.securityState());
    });
    CROW_ROUTE(app, "/api/v1/security/policy").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.configureSecurityPolicy(req.body));
    });
    CROW_ROUTE(app, "/api/v1/security/quota").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.configureSecurityQuota(req.body));
    });
    CROW_ROUTE(app, "/api/v1/security/access").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.evaluateSecurityAccess(req.body));
    });
    CROW_ROUTE(app, "/api/v1/security/experiment").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return toCrow(controller.runSecurityExperiment(req.body));
    });
    CROW_ROUTE(app, "/api/v1/security/audit").methods(crow::HTTPMethod::Get)([&] {
        return toCrow(controller.securityAuditLog());
    });

    auto notFound = [](const crow::request&, crow::response& res) {
        res = toCrow(ApiResponse{404, errorBody("ROUTE_NOT_FOUND", "no such endpoint or method")});
        res.end();
    };
    CROW_ROUTE(app, "/api/<path>")
        .methods(crow::HTTPMethod::Get, crow::HTTPMethod::Post, crow::HTTPMethod::Put, crow::HTTPMethod::Delete)(
            [notFound](const crow::request& req, crow::response& res, const std::string&) { notFound(req, res); });
    CROW_CATCHALL_ROUTE(app)(notFound);

    CROW_WEBSOCKET_ROUTE(app, "/ws")
        .max_payload(64 * 1024)
        .onopen([&](crow::websocket::connection& conn) {
            controller.onClientConnected([&](const std::string& hello, const std::string& snapshot) {
                conn.send_text(hello);
                conn.send_text(snapshot);
                hub.add(&conn);
            });
        })
        .onmessage([&](crow::websocket::connection& conn, const std::string& data, bool isBinary) {
            if (isBinary) {
                conn.send_text(R"({"type":"error","error":{"code":"BINARY_UNSUPPORTED","message":"send JSON text frames"}})");
                return;
            }
            conn.send_text(controller.onClientMessage(data));
        })
        .onerror([&](crow::websocket::connection& conn, const std::string&) { hub.remove(&conn); })
        .onclose([&](crow::websocket::connection& conn, const std::string&) { hub.remove(&conn); });

    CROW_LOG_WARNING << "VIRTUSIM simulation server listening on http://" << options.bindAddress << ":" << options.port;
    app.bindaddr(options.bindAddress).port(options.port).concurrency(options.threads).run();
    controller.setBroadcaster(nullptr);
}

}  // namespace virtusim::api
