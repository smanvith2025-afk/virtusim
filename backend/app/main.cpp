#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <filesystem>
#include <iostream>
#include <sstream>
#include <string>

#include "api/Server.hpp"
#include "auth/AuthService.hpp"
#include "persistence/Database.hpp"

namespace {

std::string envStr(const char* name, const std::string& fallback = "") {
    const char* v = std::getenv(name);
    return (v && *v) ? std::string(v) : fallback;
}

bool envBool(const char* name, bool fallback = false) {
    const char* v = std::getenv(name);
    if (!v || !*v) return fallback;
    std::string s(v);
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return s == "1" || s == "true" || s == "yes";
}

bool envPresent(const char* name) {
    const char* v = std::getenv(name);
    return v && *v;
}

std::string normalizeOrigin(std::string origin) {
    const auto first = origin.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return {};
    const auto last = origin.find_last_not_of(" \t\r\n");
    origin = origin.substr(first, last - first + 1);
    while (!origin.empty() && origin.back() == '/') origin.pop_back();
    if (origin == "*") return {};  // Never permit wildcard origin alongside credentials.
    return origin;
}

}  // namespace

int main(int argc, char** argv) {
    virtusim::EngineConfig config;
    virtusim::api::ServerOptions opts;
    std::string dbPath = envStr("VIRTUSIM_DB_PATH", "virtusim.db");

    const std::string portEnv = envStr("PORT", envStr("VIRTUSIM_PORT"));
    if (!portEnv.empty()) {
        opts.port = static_cast<std::uint16_t>(std::stoul(portEnv));
    }

    const bool inRenderOrPortEnv = envPresent("RENDER") || envPresent("PORT");
    if (const std::string b = envStr("VIRTUSIM_BIND"); !b.empty()) {
        opts.bindAddress = b;
    } else if (inRenderOrPortEnv) {
        opts.bindAddress = "0.0.0.0";
    }

    const std::string originsEnv = envStr("VIRTUSIM_CORS_ORIGINS", envStr("FRONTEND_ORIGIN", envStr("CORS_ORIGIN")));
    if (!originsEnv.empty()) {
        opts.allowedOrigins.clear();
        std::stringstream ss(originsEnv);
        std::string item;
        while (std::getline(ss, item, ',')) {
            const std::string clean = normalizeOrigin(item);
            if (!clean.empty()) opts.allowedOrigins.push_back(clean);
        }
    }

    const std::string appEnv = envStr("VIRTUSIM_ENV", envStr("NODE_ENV"));
    const bool isProduction = envPresent("RENDER") || appEnv == "production" || appEnv == "prod";
    opts.cookieSecure = envBool("VIRTUSIM_COOKIE_SECURE", isProduction);
    opts.cookieSameSite = envStr("VIRTUSIM_COOKIE_SAMESITE", isProduction ? "None" : "Lax");
    if (opts.cookieSameSite == "None" || opts.cookieSameSite == "none") {
        opts.cookieSameSite = "None";
        opts.cookieSecure = true;  // Browsers reject SameSite=None without Secure.
    }

    if (const std::string ttl = envStr("VIRTUSIM_SESSION_TTL_HOURS"); !ttl.empty()) {
        opts.sessionTtlHours = std::max(1, std::stoi(ttl));
    }
    opts.allowDevResetPreview = envBool("VIRTUSIM_DEV_RESET_PREVIEW", false);

    bool bootstrapAdminFlag = false;
    bool bootstrapOnlyFlag = false;

    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        auto need = [&](const char* flag) -> std::string {
            if (i + 1 >= argc) throw std::runtime_error(std::string("missing value for ") + flag);
            return argv[++i];
        };
        if (arg == "--port") {
            opts.port = static_cast<std::uint16_t>(std::stoul(need("--port")));
        } else if (arg == "--bind") {
            opts.bindAddress = need("--bind");
        } else if (arg == "--db") {
            dbPath = need("--db");
        } else if (arg == "--seed") {
            config.seed = std::stoull(need("--seed"));
        } else if (arg == "--timestep-us") {
            config.timestepUs = std::stoull(need("--timestep-us"));
        } else if (arg == "--allow-anonymous-local") {
            opts.allowAnonymousLocal = true;
        } else if (arg == "--bootstrap-admin") {
            bootstrapAdminFlag = true;
        } else if (arg == "--bootstrap-only") {
            bootstrapAdminFlag = true;
            bootstrapOnlyFlag = true;
        }
    }

    if (opts.allowAnonymousLocal && opts.bindAddress != "127.0.0.1" && opts.bindAddress != "::1") {
        std::cerr << "[virtusim] REFUSING --allow-anonymous-local when bind address is non-loopback ("
                  << opts.bindAddress << ")\n";
        return 2;
    }

    try {
        virtusim::persistence::Database db(dbPath);
        db.migrate();

        const std::string adminEmail = envStr("VIRTUSIM_BOOTSTRAP_ADMIN_EMAIL");
        const std::string adminPass = envStr("VIRTUSIM_BOOTSTRAP_ADMIN_PASSWORD");
        const std::string adminName = envStr("VIRTUSIM_BOOTSTRAP_ADMIN_NAME", "Platform Super Admin");

        if (bootstrapAdminFlag || (!adminEmail.empty() && !adminPass.empty())) {
            if (adminEmail.empty() || adminPass.empty()) {
                std::cerr << "[virtusim] --bootstrap-admin requires VIRTUSIM_BOOTSTRAP_ADMIN_EMAIL and "
                             "VIRTUSIM_BOOTSTRAP_ADMIN_PASSWORD environment variables (never hardcoded)\n";
                return 2;
            }
            virtusim::auth::AuthConfig authCfg;
            authCfg.sessionTtlHours = opts.sessionTtlHours;
            authCfg.allowDevResetPreview = opts.allowDevResetPreview;
            virtusim::auth::AuthService auth(db, authCfg);
            const bool bootOk = auth.bootstrapSuperAdmin(adminName, adminEmail, adminPass);
            if (!bootOk) {
                std::cerr << "[virtusim] Super Admin bootstrap failed (check email/password policy)\n";
                return 2;
            }
            std::cout << "[virtusim] Super Admin bootstrap verified for " << adminEmail << "\n";
            if (bootstrapOnlyFlag) return 0;
        }

        virtusim::api::ServerInfo info;
        info.version = "0.3.0-multiuser";
        info.schemaVersion = db.schemaVersion();
        info.databasePath = std::filesystem::absolute(dbPath).string();

        std::cout << "[virtusim] starting server v" << info.version
                  << " on " << opts.bindAddress << ":" << opts.port
                  << " db=" << info.databasePath << " schema=v" << info.schemaVersion
                  << " cookie=" << opts.cookieSameSite << (opts.cookieSecure ? ";Secure" : "")
                  << (opts.allowAnonymousLocal ? " [anonymous-local-enabled]" : " [auth-required]") << "\n";

        return virtusim::api::runHttpServer(config, info, db, opts);
    } catch (const std::exception& e) {
        std::cerr << "[virtusim] fatal startup error: " << e.what() << "\n";
        return 1;
    }
}
