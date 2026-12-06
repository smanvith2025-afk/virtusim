#include "api/Server.hpp"

#include <crow.h>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <filesystem>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "api/Serialization.hpp"
#include "api/SessionEngineRegistry.hpp"
#include "auth/AuthService.hpp"
#include "auth/CryptoService.hpp"
#include "auth/RateLimiter.hpp"
#include "persistence/Database.hpp"

namespace virtusim::api {

using json = nlohmann::json;

namespace {

constexpr const char* kSessionCookieName = "virtusim_session";

std::string trimCopy(std::string s) {
    const auto first = s.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return {};
    const auto last = s.find_last_not_of(" \t\r\n");
    return s.substr(first, last - first + 1);
}

std::string parseCookie(const crow::request& req, const std::string& name) {
    const std::string header = req.get_header_value("Cookie");
    if (header.empty()) return {};
    std::size_t pos = 0;
    while (pos < header.size()) {
        const std::size_t semi = header.find(';', pos);
        const std::string pair = trimCopy(header.substr(pos, semi == std::string::npos ? semi : semi - pos));
        const std::size_t eq = pair.find('=');
        if (eq != std::string::npos) {
            if (trimCopy(pair.substr(0, eq)) == name) {
                return trimCopy(pair.substr(eq + 1));
            }
        }
        if (semi == std::string::npos) break;
        pos = semi + 1;
    }
    return {};
}

bool isLoopbackIp(const std::string& ip) {
    return ip == "127.0.0.1" || ip == "::1" || ip == "::ffff:127.0.0.1";
}

bool isOriginAllowed(const crow::request& req, const ServerOptions& options) {
    const std::string origin = req.get_header_value("Origin");
    if (origin.empty()) return false;
    return std::find(options.allowedOrigins.begin(), options.allowedOrigins.end(), origin) != options.allowedOrigins.end();
}

void applyCorsAndSecurityHeaders(const crow::request& req, crow::response& res, const ServerOptions& options) {
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("X-Frame-Options", "DENY");
    res.set_header("Referrer-Policy", "strict-origin-when-cross-origin");
    res.set_header("Cache-Control", "no-store");

    const std::string origin = req.get_header_value("Origin");
    if (!origin.empty() && isOriginAllowed(req, options)) {
        res.set_header("Access-Control-Allow-Origin", origin);
        res.set_header("Access-Control-Allow-Credentials", "true");
        res.set_header("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token");
        res.set_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        res.set_header("Access-Control-Max-Age", "600");
        res.set_header("Vary", "Origin");
    }
}

std::string buildSessionCookie(const std::string& token, int maxAgeSeconds, const ServerOptions& options) {
    const std::string& sameSite = options.cookieSameSite;
    const bool isNone = (sameSite == "None" || sameSite == "none");
    const bool secureFlag = options.cookieSecure || isNone;
    std::string c = std::string(kSessionCookieName) + "=" + token + "; Path=/; HttpOnly; SameSite=" +
                    (isNone ? std::string("None") : sameSite) + "; Max-Age=" + std::to_string(maxAgeSeconds);
    if (secureFlag) c += "; Secure";
    return c;
}

struct CorsMiddleware {
    struct context {};

    const ServerOptions* options = nullptr;

    void setOptions(const ServerOptions* opts) noexcept { options = opts; }

    void before_handle(crow::request&, crow::response&, context&) {}

    void after_handle(crow::request& req, crow::response& res, context&) {
        if (options) applyCorsAndSecurityHeaders(req, res, *options);
    }
};

crow::response makeJsonResponse(const crow::request& req,
                                const ServerOptions& options,
                                int status,
                                const json& body,
                                const std::string& setCookieHeader = "",
                                int retryAfterSec = 0) {
    crow::response res;
    res.code = status;
    res.set_header("Content-Type", "application/json");
    if (!setCookieHeader.empty()) res.add_header("Set-Cookie", setCookieHeader);
    if (retryAfterSec > 0) res.set_header("Retry-After", std::to_string(retryAfterSec));
    applyCorsAndSecurityHeaders(req, res, options);
    res.write(body.dump());
    return res;
}

crow::response fromApiResponse(const crow::request& req, const ServerOptions& options, const ApiResponse& r) {
    return makeJsonResponse(req, options, r.status, r.body);
}

std::optional<json> parseJsonBody(const std::string& raw) {
    if (raw.empty()) return json::object();
    try {
        auto parsed = json::parse(raw);
        if (!parsed.is_object()) return std::nullopt;
        return parsed;
    } catch (...) {
        return std::nullopt;
    }
}

crow::response fromAuthResult(const crow::request& req, const ServerOptions& options, const auth::AuthResult& r) {
    std::string cookieHdr;
    if (r.setCookieRawToken && !r.setCookieRawToken->empty()) {
        cookieHdr = buildSessionCookie(*r.setCookieRawToken, std::max(3600, r.cookieMaxAgeSeconds), options);
    } else if (r.clearSessionCookie) {
        cookieHdr = buildSessionCookie("", 0, options);
    }
    return makeJsonResponse(req, options, r.status, r.body, cookieHdr);
}

std::optional<std::int64_t> parseOptionalI64Param(const char* raw) {
    if (!raw || !*raw) return std::nullopt;
    try {
        return std::stoll(raw);
    } catch (...) {
        return std::nullopt;
    }
}

json runRowToJson(const persistence::ExperimentRunRecord& r) {
    auto parseSafe = [](const std::string& s, json fb) -> json {
        if (s.empty()) return fb;
        try {
            return json::parse(s);
        } catch (...) {
            return fb;
        }
    };
    return {{"id", r.id},
            {"experimentId", r.experimentId},
            {"ownerUserId", r.ownerUserId ? json(*r.ownerUserId) : json(nullptr)},
            {"runNumber", r.runNumber},
            {"engineVersion", r.engineVersion},
            {"seed", r.seed},
            {"algorithm", r.algorithm},
            {"config", parseSafe(r.configJson, json::object())},
            {"workloads", parseSafe(r.workloadsJson, json::array())},
            {"metrics", parseSafe(r.metricsJson, json::object())},
            {"results", parseSafe(r.resultsJson, json::object())},
            {"status", r.status},
            {"digest", r.digest},
            {"startedAt", r.startedAt},
            {"completedAt", r.completedAt}};
}

json versionRowToJson(const persistence::ExperimentVersionRecord& v) {
    auto parseSafe = [](const std::string& s, json fb) -> json {
        if (s.empty()) return fb;
        try {
            return json::parse(s);
        } catch (...) {
            return fb;
        }
    };
    return {{"id", v.id},
            {"experimentId", v.experimentId},
            {"ownerUserId", v.ownerUserId ? json(*v.ownerUserId) : json(nullptr)},
            {"versionNumber", v.versionNumber},
            {"config", parseSafe(v.configJson, json::object())},
            {"workloads", parseSafe(v.workloadsJson, json::array())},
            {"notes", v.notes},
            {"createdAt", v.createdAt}};
}

}  // namespace

int runHttpServer(const EngineConfig& engineConfig,
                  const ServerInfo& info,
                  persistence::Database& db,
                  const ServerOptions& options) {
    const auto startedAt = std::chrono::steady_clock::now();

    auth::AuthConfig authCfg;
    authCfg.sessionTtlHours = options.sessionTtlHours;
    authCfg.allowDevResetPreview = options.allowDevResetPreview;
    auth::AuthService authService(db, authCfg);
    auth::RateLimiter rateLimiter;
    SessionEngineRegistry registry(engineConfig, info, &db);

    crow::App<CorsMiddleware> app;
    app.get_middleware<CorsMiddleware>().setOptions(&options);
    app.loglevel(crow::LogLevel::Warning);

    struct ResolvedRequest {
        std::optional<auth::AuthContext> auth;
        std::shared_ptr<UserWorkspace> workspace;
    };

    auto resolve = [&](const crow::request& req,
                       bool requireRealUser,
                       bool requireCsrf,
                       bool requireAdmin,
                       crow::response& errOut) -> std::optional<ResolvedRequest> {
        const std::string token = parseCookie(req, kSessionCookieName);
        if (!token.empty()) {
            auto ctx = authService.authenticateSession(token);
            if (!ctx) {
                errOut = makeJsonResponse(req, options, 401, errorBody("UNAUTHENTICATED", "invalid or expired session"));
                return std::nullopt;
            }
            if (requireCsrf) {
                const std::string csrfHeader = req.get_header_value("X-CSRF-Token");
                if (csrfHeader.empty() || !auth::CryptoService::constantTimeEqual(csrfHeader, ctx->csrfToken)) {
                    persistence::PlatformAuditRecord ar;
                    ar.actorUserId = ctx->user.id;
                    ar.actorEmail = ctx->user.email;
                    ar.action = "SECURITY_CSRF_DENIED";
                    ar.resourceType = "http";
                    ar.resourceId = req.url;
                    ar.ipAddress = req.remote_ip_address;
                    db.savePlatformAuditLog(ar);
                    errOut = makeJsonResponse(req, options, 403, errorBody("CSRF_INVALID", "missing or invalid X-CSRF-Token header"));
                    return std::nullopt;
                }
            }
            if (requireAdmin && ctx->user.role != "SUPER_ADMIN") {
                persistence::PlatformAuditRecord ar;
                ar.actorUserId = ctx->user.id;
                ar.actorEmail = ctx->user.email;
                ar.action = "SECURITY_ADMIN_DENIED";
                ar.resourceType = "admin_route";
                ar.resourceId = req.url;
                ar.ipAddress = req.remote_ip_address;
                db.savePlatformAuditLog(ar);
                errOut = makeJsonResponse(req, options, 403, errorBody("FORBIDDEN", "Super Admin privileges required"));
                return std::nullopt;
            }
            auto ws = registry.getOrCreate(ctx->user.id);
            return ResolvedRequest{ctx, std::move(ws)};
        }

        if (!requireRealUser && !requireAdmin && options.allowAnonymousLocal && isLoopbackIp(req.remote_ip_address)) {
            return ResolvedRequest{std::nullopt, registry.defaultAnonymousWorkspace()};
        }

        errOut = makeJsonResponse(req, options, 401, errorBody("UNAUTHENTICATED", "authentication required"));
        return std::nullopt;
    };

    auto withWorkspace = [&](const crow::request& req, bool isMutation, auto&& fn) -> crow::response {
        crow::response err;
        auto res = resolve(req, false, isMutation, false, err);
        if (!res) return err;
        return fromApiResponse(req, options, fn(*res->workspace, res->auth));
    };

    auto withStrictUser = [&](const crow::request& req, bool isMutation, bool requireAdmin, auto&& fn) -> crow::response {
        crow::response err;
        auto res = resolve(req, true, isMutation, requireAdmin, err);
        if (!res) return err;
        return fromApiResponse(req, options, fn(*res->workspace, *res->auth));
    };

    // ---- CORS Preflight Fallback --------------------------------------------
    CROW_ROUTE(app, "/api/<path>").methods(crow::HTTPMethod::Options)([&](const crow::request& req, std::string) {
        crow::response res(204);
        applyCorsAndSecurityHeaders(req, res, options);
        return res;
    });

    // ---- Health & Readiness -------------------------------------------------
    CROW_ROUTE(app, "/api/v1/health").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return makeJsonResponse(req, options, 200,
                                json{{"status", "ok"},
                                     {"simulated", true},
                                     {"product", "VIRTUSIM"},
                                     {"version", info.version},
                                     {"protocol", 1},
                                     {"schemaVersion", info.schemaVersion},
                                     {"database", info.databasePath},
                                     {"disclaimer", "Simulated virtualization environment"},
                                     {"modules", modulesJson()},
                                     {"authRequired", !options.allowAnonymousLocal}});
    });

    CROW_ROUTE(app, "/api/v1/ready").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        try {
            const int sv = db.schemaVersion();
            return makeJsonResponse(req, options, 200,
                                    json{{"ready", sv > 0},
                                         {"schemaVersion", sv},
                                         {"activeWorkspaces", registry.activeWorkspaceCount()},
                                         {"activeWsConnections", registry.totalWsConnections()}});
        } catch (const std::exception& e) {
            return makeJsonResponse(req, options, 503, errorBody("NOT_READY", e.what()));
        }
    });

    // ---- Authentication & Account Routes ------------------------------------
    CROW_ROUTE(app, "/api/v1/auth/signup").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        int retryAfter = 0;
        if (!rateLimiter.allow("signup:ip:" + req.remote_ip_address, 10, 60, &retryAfter)) {
            return makeJsonResponse(req, options, 429,
                                    errorBody("RATE_LIMITED", "too many signup attempts; please wait"),
                                    "", retryAfter);
        }
        auto body = parseJsonBody(req.body);
        if (!body) return makeJsonResponse(req, options, 400, errorBody("INVALID_JSON", "request body must be JSON object"));
        const std::string fullName = body->value("fullName", std::string(""));
        const std::string email = body->value("email", std::string(""));
        const std::string password = body->value("password", std::string(""));
        const std::string confirmPassword = body->value("confirmPassword", password);
        return fromAuthResult(req, options,
                              authService.signup(fullName, email, password, confirmPassword, req.remote_ip_address,
                                                 req.get_header_value("User-Agent")));
    });

    CROW_ROUTE(app, "/api/v1/auth/login").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        auto body = parseJsonBody(req.body);
        if (!body) return makeJsonResponse(req, options, 400, errorBody("INVALID_JSON", "request body must be JSON object"));
        const std::string email = body->value("email", std::string(""));
        const std::string password = body->value("password", std::string(""));
        int retryAfter = 0;
        if (!rateLimiter.allow("login:ip:" + req.remote_ip_address, 12, 60, &retryAfter) ||
            (!email.empty() && !rateLimiter.allow("login:email:" + email, 10, 60, &retryAfter))) {
            return makeJsonResponse(req, options, 429,
                                    errorBody("RATE_LIMITED", "too many login attempts; try again shortly"),
                                    "", retryAfter);
        }
        return fromAuthResult(req, options,
                              authService.login(email, password, req.remote_ip_address, req.get_header_value("User-Agent")));
    });

    CROW_ROUTE(app, "/api/v1/auth/logout").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        const std::string token = parseCookie(req, kSessionCookieName);
        if (!token.empty()) {
            if (auto ctx = authService.authenticateSession(token)) {
                const std::string csrfHeader = req.get_header_value("X-CSRF-Token");
                if (csrfHeader.empty() || !auth::CryptoService::constantTimeEqual(csrfHeader, ctx->csrfToken)) {
                    return makeJsonResponse(req, options, 403, errorBody("CSRF_INVALID", "missing or invalid X-CSRF-Token header"));
                }
                return fromAuthResult(req, options, authService.logout(token, req.remote_ip_address));
            }
        }
        return makeJsonResponse(req, options, 200, json{{"loggedOut", true}}, buildSessionCookie("", 0, options));
    });

    CROW_ROUTE(app, "/api/v1/auth/me").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        const std::string token = parseCookie(req, kSessionCookieName);
        if (token.empty()) {
            return makeJsonResponse(req, options, 401,
                                    json{{"authenticated", false},
                                         {"error", {{"code", "UNAUTHENTICATED"}, {"message", "not signed in"}}}});
        }
        auto ctx = authService.authenticateSession(token);
        if (!ctx) {
            return makeJsonResponse(req, options, 401,
                                    json{{"authenticated", false},
                                         {"error", {{"code", "UNAUTHENTICATED"}, {"message", "session invalid or expired"}}}},
                                    buildSessionCookie("", 0, options));
        }
        return makeJsonResponse(req, options, 200,
                                json{{"authenticated", true},
                                     {"user", auth::AuthService::toPublicUserJson(ctx->user)},
                                     {"csrfToken", ctx->csrfToken}});
    });

    CROW_ROUTE(app, "/api/v1/auth/password/forgot").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        int retryAfter = 0;
        if (!rateLimiter.allow("pwreset:ip:" + req.remote_ip_address, 6, 60, &retryAfter)) {
            return makeJsonResponse(req, options, 429,
                                    errorBody("RATE_LIMITED", "too many password reset requests"),
                                    "", retryAfter);
        }
        auto body = parseJsonBody(req.body);
        if (!body) return makeJsonResponse(req, options, 400, errorBody("INVALID_JSON", "request body must be JSON object"));
        const std::string email = body->value("email", std::string(""));
        return fromAuthResult(req, options, authService.requestPasswordReset(email, req.remote_ip_address));
    });

    CROW_ROUTE(app, "/api/v1/auth/password/reset").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        int retryAfter = 0;
        if (!rateLimiter.allow("pwreset_exec:ip:" + req.remote_ip_address, 10, 60, &retryAfter)) {
            return makeJsonResponse(req, options, 429,
                                    errorBody("RATE_LIMITED", "too many attempts"),
                                    "", retryAfter);
        }
        auto body = parseJsonBody(req.body);
        if (!body) return makeJsonResponse(req, options, 400, errorBody("INVALID_JSON", "request body must be JSON object"));
        const std::string resetToken = body->value("token", std::string(""));
        const std::string newPassword = body->value("newPassword", std::string(""));
        const std::string confirmPassword = body->value("confirmPassword", newPassword);
        return fromAuthResult(req, options, authService.resetPassword(resetToken, newPassword, confirmPassword, req.remote_ip_address));
    });

    CROW_ROUTE(app, "/api/v1/auth/profile").methods(crow::HTTPMethod::Patch)([&](const crow::request& req) {
        crow::response err;
        auto resolved = resolve(req, true, true, false, err);
        if (!resolved) return err;
        auto body = parseJsonBody(req.body);
        if (!body) return makeJsonResponse(req, options, 400, errorBody("INVALID_JSON", "request body must be JSON object"));
        return fromAuthResult(req, options,
                              authService.updateProfile(*resolved->auth, body->value("fullName", std::string("")), req.remote_ip_address));
    });

    CROW_ROUTE(app, "/api/v1/auth/password/change").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        crow::response err;
        auto resolved = resolve(req, true, true, false, err);
        if (!resolved) return err;
        auto body = parseJsonBody(req.body);
        if (!body) return makeJsonResponse(req, options, 400, errorBody("INVALID_JSON", "request body must be JSON object"));
        const std::string newPw = body->value("newPassword", std::string(""));
        const std::string confirmPw = body->value("confirmPassword", newPw);
        return fromAuthResult(req, options,
                              authService.changePassword(*resolved->auth,
                                                         body->value("currentPassword", std::string("")),
                                                         newPw,
                                                         confirmPw,
                                                         req.remote_ip_address));
    });

    // ---- User Dashboard, Preferences & Feedback -----------------------------
    CROW_ROUTE(app, "/api/v1/dashboard").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withStrictUser(req, false, false, [&](UserWorkspace& ws, const auth::AuthContext& ctx) {
            return ws.controller->getUserDashboard(ctx.user.id);
        });
    });

    CROW_ROUTE(app, "/api/v1/user/preferences")
        .methods(crow::HTTPMethod::Get, crow::HTTPMethod::Put)([&](const crow::request& req) {
            const bool isPut = req.method == crow::HTTPMethod::Put;
            return withStrictUser(req, isPut, false, [&](UserWorkspace& ws, const auth::AuthContext& ctx) {
                if (isPut) return ws.controller->updateUserPreferences(ctx.user.id, req.body);
                const auto p = db.getUserPreferences(ctx.user.id);
                auto parseArr = [](const std::string& raw) -> json {
                    try {
                        auto parsed = json::parse(raw);
                        return parsed.is_array() ? parsed : json::array();
                    } catch (...) {
                        return json::array();
                    }
                };
                return ApiResponse{200,
                                   {{"preferences",
                                     {{"favouriteLabs", parseArr(p.favouriteLabsJson)},
                                      {"recentExperiments", parseArr(p.recentExperimentsJson)},
                                      {"updatedAt", p.updatedAt}}}}};
            });
        });

    CROW_ROUTE(app, "/api/v1/feedback").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withStrictUser(req, true, false, [&](UserWorkspace& ws, const auth::AuthContext& ctx) {
            return ws.controller->submitFeedback(ctx.user.id, req.body);
        });
    });

    // ---- Super Admin Console Endpoints --------------------------------------
    CROW_ROUTE(app, "/api/v1/admin/overview").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        crow::response err;
        auto resolved = resolve(req, true, false, true, err);
        if (!resolved) return err;
        const auto summary = db.getPlatformAnalyticsSummary();
        json domains = json::array();
        for (const auto& d : summary.domainUsage) domains.push_back({{"domain", d.domain}, {"count", d.count}});
        json recentAudit = json::array();
        for (const auto& a : db.listPlatformAuditLogs(15, "")) {
            recentAudit.push_back({{"id", a.id},
                                   {"actorUserId", a.actorUserId ? json(*a.actorUserId) : json(nullptr)},
                                   {"actorEmail", a.actorEmail},
                                   {"targetEmail", a.targetEmail},
                                   {"action", a.action},
                                   {"resourceType", a.resourceType},
                                   {"resourceId", a.resourceId},
                                   {"ipAddress", a.ipAddress},
                                   {"createdAt", a.createdAt}});
        }
        const auto uptimeSec =
            std::chrono::duration_cast<std::chrono::seconds>(std::chrono::steady_clock::now() - startedAt).count();
        return makeJsonResponse(req, options, 200,
                                json{{"analytics",
                                      {{"totalUsers", summary.totalUsers},
                                       {"activeUsers", summary.activeUsers},
                                       {"suspendedUsers", summary.suspendedUsers},
                                       {"totalExperiments", summary.totalExperiments},
                                       {"totalRuns", summary.totalRuns},
                                       {"completedExperiments", summary.completedExperiments},
                                       {"failedExperiments", summary.failedExperiments},
                                       {"auditEventCount", summary.auditEventCount},
                                       {"securityDeniedCount", summary.securityDeniedCount},
                                       {"databaseSizeBytes", summary.databaseSizeBytes},
                                       {"domainUsage", domains}}},
                                     {"runtime",
                                      {{"version", info.version},
                                       {"schemaVersion", info.schemaVersion},
                                       {"activeWorkspaces", registry.activeWorkspaceCount()},
                                       {"activeWsConnections", registry.totalWsConnections()},
                                       {"uptimeSeconds", uptimeSec}}},
                                     {"recentAuditLogs", recentAudit}});
    });

    CROW_ROUTE(app, "/api/v1/admin/users").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        crow::response err;
        auto resolved = resolve(req, true, false, true, err);
        if (!resolved) return err;
        const char* q = req.url_params.get("q");
        json usersArr = json::array();
        for (const auto& u : db.listUsers(q ? q : "")) {
            usersArr.push_back(auth::AuthService::toPublicUserJson(u));
        }
        return makeJsonResponse(req, options, 200, json{{"users", usersArr}});
    });

    CROW_ROUTE(app, "/api/v1/admin/users/<int>/status").methods(crow::HTTPMethod::Patch)([&](const crow::request& req, int userId) {
        crow::response err;
        auto resolved = resolve(req, true, true, true, err);
        if (!resolved) return err;
        auto body = parseJsonBody(req.body);
        if (!body) return makeJsonResponse(req, options, 400, errorBody("INVALID_JSON", "request body must be JSON object"));
        const std::string newStatus = body->value("status", std::string(""));
        if (newStatus != "ACTIVE" && newStatus != "SUSPENDED") {
            return makeJsonResponse(req, options, 400, errorBody("INVALID_STATUS", "status must be ACTIVE or SUSPENDED"));
        }
        if (userId == resolved->auth->user.id && newStatus == "SUSPENDED") {
            return makeJsonResponse(req, options, 400, errorBody("SELF_SUSPEND_BLOCKED", "Super Admin cannot suspend their own account"));
        }
        auto target = db.findUserById(userId);
        if (!target) return makeJsonResponse(req, options, 404, errorBody("NOT_FOUND", "user not found"));
        db.updateUserStatus(userId, newStatus);
        if (newStatus == "SUSPENDED") {
            db.revokeAllSessionsForUser(userId);
            registry.evictUser(userId);
        }
        persistence::PlatformAuditRecord ar;
        ar.actorUserId = resolved->auth->user.id;
        ar.targetUserId = userId;
        ar.actorEmail = resolved->auth->user.email;
        ar.targetEmail = target->email;
        ar.action = "ADMIN_USER_STATUS_CHANGED";
        ar.resourceType = "user";
        ar.resourceId = std::to_string(userId);
        ar.ipAddress = req.remote_ip_address;
        ar.detailsJson = json{{"status", newStatus}}.dump();
        db.savePlatformAuditLog(ar);
        auto updated = db.findUserById(userId);
        return makeJsonResponse(req, options, 200,
                                json{{"user", updated ? auth::AuthService::toPublicUserJson(*updated) : json::object()}});
    });

    CROW_ROUTE(app, "/api/v1/admin/experiments").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        crow::response err;
        auto resolved = resolve(req, true, false, true, err);
        if (!resolved) return err;
        const auto uid = parseOptionalI64Param(req.url_params.get("userId"));
        const char* dom = req.url_params.get("domain");
        const char* st = req.url_params.get("status");
        const char* dt = req.url_params.get("date");
        json arr = json::array();
        for (const auto& e : db.listAllExperimentsFiltered(uid, dom ? dom : "", st ? st : "", dt ? dt : "")) {
            arr.push_back(toJson(e, false));
        }
        return makeJsonResponse(req, options, 200, json{{"experiments", arr}});
    });

    CROW_ROUTE(app, "/api/v1/admin/experiments/<int>")
        .methods(crow::HTTPMethod::Get, crow::HTTPMethod::Delete)([&](const crow::request& req, int id) {
            const bool isDel = req.method == crow::HTTPMethod::Delete;
            crow::response err;
            auto resolved = resolve(req, true, isDel, true, err);
            if (!resolved) return err;
            auto rec = db.loadExperiment(id);
            if (!rec) return makeJsonResponse(req, options, 404, errorBody("NOT_FOUND", "experiment not found"));
            if (isDel) {
                db.deleteExperiment(id);
                persistence::PlatformAuditRecord ar;
                ar.actorUserId = resolved->auth->user.id;
                ar.targetUserId = rec->ownerUserId;
                ar.actorEmail = resolved->auth->user.email;
                ar.action = "ADMIN_DELETE_EXPERIMENT";
                ar.resourceType = "experiment";
                ar.resourceId = std::to_string(id);
                ar.ipAddress = req.remote_ip_address;
                db.savePlatformAuditLog(ar);
                return makeJsonResponse(req, options, 200, json{{"deletedExperimentId", id}});
            }
            json runs = json::array();
            for (const auto& r : db.listExperimentRuns(id)) runs.push_back(runRowToJson(r));
            json versions = json::array();
            for (const auto& v : db.listExperimentVersions(id)) versions.push_back(versionRowToJson(v));
            return makeJsonResponse(req, options, 200,
                                    json{{"experiment", toJson(*rec, true)}, {"runs", runs}, {"versions", versions}});
        });

    CROW_ROUTE(app, "/api/v1/admin/audit-logs").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        crow::response err;
        auto resolved = resolve(req, true, false, true, err);
        if (!resolved) return err;
        const char* act = req.url_params.get("action");
        const char* limStr = req.url_params.get("limit");
        std::size_t limit = 200;
        if (limStr && *limStr) {
            try {
                limit = std::min<std::size_t>(500, std::max<std::size_t>(1, std::stoull(limStr)));
            } catch (...) {
            }
        }
        json logs = json::array();
        for (const auto& a : db.listPlatformAuditLogs(limit, act ? act : "")) {
            json det = json::object();
            try {
                det = json::parse(a.detailsJson);
            } catch (...) {
            }
            logs.push_back({{"id", a.id},
                            {"actorUserId", a.actorUserId ? json(*a.actorUserId) : json(nullptr)},
                            {"targetUserId", a.targetUserId ? json(*a.targetUserId) : json(nullptr)},
                            {"actorEmail", a.actorEmail},
                            {"targetEmail", a.targetEmail},
                            {"action", a.action},
                            {"resourceType", a.resourceType},
                            {"resourceId", a.resourceId},
                            {"ipAddress", a.ipAddress},
                            {"details", det},
                            {"createdAt", a.createdAt}});
        }
        return makeJsonResponse(req, options, 200, json{{"auditLogs", logs}});
    });

    CROW_ROUTE(app, "/api/v1/admin/feedback").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        crow::response err;
        auto resolved = resolve(req, true, false, true, err);
        if (!resolved) return err;
        json arr = json::array();
        for (const auto& f : db.listFeedback(100)) {
            json repro = json::object();
            try {
                repro = json::parse(f.reproJson);
            } catch (...) {
            }
            arr.push_back({{"id", f.id},
                           {"userId", f.userId},
                           {"category", f.category},
                           {"domain", f.domain},
                           {"title", f.title},
                           {"description", f.description},
                           {"repro", repro},
                           {"createdAt", f.createdAt}});
        }
        return makeJsonResponse(req, options, 200, json{{"feedback", arr}});
    });

    CROW_ROUTE(app, "/api/v1/admin/system").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        crow::response err;
        auto resolved = resolve(req, true, false, true, err);
        if (!resolved) return err;
        const auto summary = db.getPlatformAnalyticsSummary();
        const auto uptimeSec =
            std::chrono::duration_cast<std::chrono::seconds>(std::chrono::steady_clock::now() - startedAt).count();
        return makeJsonResponse(req, options, 200,
                                json{{"version", info.version},
                                     {"schemaVersion", db.schemaVersion()},
                                     {"databasePath", info.databasePath},
                                     {"databaseSizeBytes", summary.databaseSizeBytes},
                                     {"walMode", true},
                                     {"activeWorkspaces", registry.activeWorkspaceCount()},
                                     {"activeWsConnections", registry.totalWsConnections()},
                                     {"uptimeSeconds", uptimeSec},
                                     {"authRequired", !options.allowAnonymousLocal}});
    });

    // ---- Isolated Simulation Inspection Routes ------------------------------
    CROW_ROUTE(app, "/api/v1/state").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->state(); });
    });
    CROW_ROUTE(app, "/api/v1/events").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [&](UserWorkspace& ws, const auto&) {
            const char* since = req.url_params.get("since");
            const char* limit = req.url_params.get("limit");
            return ws.controller->events(since ? since : "", limit ? limit : "");
        });
    });
    CROW_ROUTE(app, "/api/v1/timeline").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->timeline(); });
    });
    CROW_ROUTE(app, "/api/v1/metrics").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->metrics(); });
    });

    // ---- Hosts, VMs, vCPUs, Workloads ---------------------------------------
    CROW_ROUTE(app, "/api/v1/hosts").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->createHost(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/vms").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->createVm(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>/lifecycle").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vmId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->vmLifecycle(static_cast<Id>(vmId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>/snapshot").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vmId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->snapshotVm(static_cast<Id>(vmId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>/restore").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vmId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->restoreVmSnapshot(static_cast<Id>(vmId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>/clone").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vmId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->cloneVm(static_cast<Id>(vmId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>/resize").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vmId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->resizeVm(static_cast<Id>(vmId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/cpu/hypervisor").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configureCpuHypervisor(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/cores/<int>/toggle").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int coreId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->toggleCore(static_cast<Id>(coreId)); });
    });
    CROW_ROUTE(app, "/api/v1/workloads/<int>/block").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int workloadId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->blockWorkload(static_cast<Id>(workloadId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>").methods(crow::HTTPMethod::Delete)([&](const crow::request& req, int vmId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->deleteVm(static_cast<Id>(vmId)); });
    });
    CROW_ROUTE(app, "/api/v1/vms/<int>/vcpus").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vmId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->addVcpu(static_cast<Id>(vmId), req.body); });
    });
    CROW_ROUTE(app, "/api/v1/vcpus/<int>/config").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int vcpuId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->configureVcpu(static_cast<Id>(vcpuId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/workloads")
        .methods(crow::HTTPMethod::Post, crow::HTTPMethod::Delete)([&](const crow::request& req) {
            return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
                return req.method == crow::HTTPMethod::Delete ? ws.controller->clearWorkloads()
                                                              : ws.controller->createWorkload(req.body);
            });
        });
    CROW_ROUTE(app, "/api/v1/workloads/<int>/config").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int wid) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->updateWorkload(static_cast<Id>(wid), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/workloads/<int>").methods(crow::HTTPMethod::Delete)([&](const crow::request& req, int wid) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->deleteWorkload(static_cast<Id>(wid)); });
    });
    CROW_ROUTE(app, "/api/v1/workloads/generate").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->generateWorkloads(req.body); });
    });

    // ---- Scheduler & Simulation Control -------------------------------------
    CROW_ROUTE(app, "/api/v1/scheduler/config").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configureScheduler(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/simulation/step").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->step(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/simulation/control").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->simulationControl(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/simulation/reset").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->reset(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/simulation/preset").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->loadPreset(req.body); });
    });

    // ---- User-Scoped Experiments, Versioning & Runs -------------------------
    CROW_ROUTE(app, "/api/v1/experiments")
        .methods(crow::HTTPMethod::Get, crow::HTTPMethod::Post)([&](const crow::request& req) {
            const bool isPost = req.method == crow::HTTPMethod::Post;
            return withWorkspace(req, isPost, [&](UserWorkspace& ws, const auto&) {
                return isPost ? ws.controller->saveExperiment(req.body) : ws.controller->listExperiments();
            });
        });
    CROW_ROUTE(app, "/api/v1/experiments/compare").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->compareAlgorithms(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/experiments/<int>")
        .methods(crow::HTTPMethod::Get, crow::HTTPMethod::Delete)([&](const crow::request& req, int id) {
            const bool isDel = req.method == crow::HTTPMethod::Delete;
            return withWorkspace(req, isDel, [&](UserWorkspace& ws, const auto&) {
                return isDel ? ws.controller->deleteExperiment(id) : ws.controller->getExperiment(id);
            });
        });
    CROW_ROUTE(app, "/api/v1/experiments/<int>/metadata").methods(crow::HTTPMethod::Patch)([&](const crow::request& req, int id) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->updateExperimentMetadata(id, req.body); });
    });
    CROW_ROUTE(app, "/api/v1/experiments/<int>/duplicate").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int id) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->duplicateExperiment(id, req.body); });
    });
    CROW_ROUTE(app, "/api/v1/experiments/<int>/reopen").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int id) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->reopenExperiment(id); });
    });
    CROW_ROUTE(app, "/api/v1/experiments/<int>/rerun").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int id) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->rerunExperiment(id, req.body); });
    });
    CROW_ROUTE(app, "/api/v1/experiments/<int>/runs").methods(crow::HTTPMethod::Get)([&](const crow::request& req, int id) {
        return withWorkspace(req, false, [&](UserWorkspace& ws, const auto&) { return ws.controller->listExperimentRuns(id); });
    });
    CROW_ROUTE(app, "/api/v1/experiments/<int>/versions")
        .methods(crow::HTTPMethod::Get, crow::HTTPMethod::Post)([&](const crow::request& req, int id) {
            const bool isPost = req.method == crow::HTTPMethod::Post;
            return withWorkspace(req, isPost, [&](UserWorkspace& ws, const auto&) {
                return isPost ? ws.controller->saveExperimentVersion(id, req.body) : ws.controller->listExperimentVersions(id);
            });
        });

    // ---- Memory Virtualization ----------------------------------------------
    CROW_ROUTE(app, "/api/v1/memory/state").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->memoryState(); });
    });
    CROW_ROUTE(app, "/api/v1/memory/config").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configureMemory(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/memory/map").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->mapMemoryPage(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/memory/translate").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->translateAddress(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/memory/trace").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->runMemoryTrace(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/memory/tlb/flush").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->flushTlb(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/memory/experiment").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->runMemoryExperiment(req.body); });
    });

    // ---- Paging & Frame Management ------------------------------------------
    CROW_ROUTE(app, "/api/v1/paging/state").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->pagingState(); });
    });
    CROW_ROUTE(app, "/api/v1/paging/config").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configurePaging(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/paging/access").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->accessPagingPage(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/paging/trace").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->runPagingTrace(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/paging/compare").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->comparePagingAlgorithms(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/paging/balloon").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->adjustPagingBalloon(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/paging/quota").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configurePagingQuota(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/paging/ksm").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [](UserWorkspace& ws, const auto&) { return ws.controller->runKsmScan(); });
    });

    // ---- Live VM Migration --------------------------------------------------
    CROW_ROUTE(app, "/api/v1/migration/state").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->migrationState(); });
    });
    CROW_ROUTE(app, "/api/v1/migration/recommend").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [&](UserWorkspace& ws, const auto&) {
            const char* vmParam = req.url_params.get("vmId");
            Id vmId = 1;
            if (vmParam && *vmParam) {
                try {
                    vmId = static_cast<Id>(std::stoull(vmParam));
                } catch (...) {
                    vmId = 1;
                }
            }
            return ws.controller->recommendMigration(vmId);
        });
    });
    CROW_ROUTE(app, "/api/v1/migration/start").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->startMigration(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/migration/step").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->stepMigration(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/migration/control").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->controlMigration(req.body); });
    });

    // ---- I/O & Storage Virtualization ---------------------------------------
    CROW_ROUTE(app, "/api/v1/storage/state").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->storageState(); });
    });
    CROW_ROUTE(app, "/api/v1/storage/pool").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configureStoragePool(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/storage/disks").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->createStorageDisk(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/storage/disks/<int>/backend").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int diskId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->updateStorageDiskBackend(static_cast<Id>(diskId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/storage/io").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->submitStorageIo(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/storage/snapshots").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->createStorageSnapshot(req.body); });
    });

    // ---- Network Virtualization ---------------------------------------------
    CROW_ROUTE(app, "/api/v1/network/state").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->networkState(); });
    });
    CROW_ROUTE(app, "/api/v1/network/reset").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [](UserWorkspace& ws, const auto&) { return ws.controller->resetNetwork(); });
    });
    CROW_ROUTE(app, "/api/v1/network/switches").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->createVirtualSwitch(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/network/switches/<int>/config").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int sid) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->configureVirtualSwitch(static_cast<Id>(sid), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/network/switches/<int>").methods(crow::HTTPMethod::Delete)([&](const crow::request& req, int sid) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->deleteVirtualSwitch(static_cast<Id>(sid));
        });
    });
    CROW_ROUTE(app, "/api/v1/network/vnics").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->attachVirtualNic(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/network/vnics/<int>").methods(crow::HTTPMethod::Post)([&](const crow::request& req, int nicId) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) {
            return ws.controller->updateVirtualNic(static_cast<Id>(nicId), req.body);
        });
    });
    CROW_ROUTE(app, "/api/v1/network/packets").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->sendNetworkPacket(req.body); });
    });

    // ---- Virtualization Security --------------------------------------------
    CROW_ROUTE(app, "/api/v1/security/state").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->securityState(); });
    });
    CROW_ROUTE(app, "/api/v1/security/policy").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configureSecurityPolicy(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/security/quota").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configureSecurityQuota(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/security/boundary").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->configureSecurityBoundary(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/security/access").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->evaluateSecurityAccess(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/security/experiment").methods(crow::HTTPMethod::Post)([&](const crow::request& req) {
        return withWorkspace(req, true, [&](UserWorkspace& ws, const auto&) { return ws.controller->runSecurityExperiment(req.body); });
    });
    CROW_ROUTE(app, "/api/v1/security/audit").methods(crow::HTTPMethod::Get)([&](const crow::request& req) {
        return withWorkspace(req, false, [](UserWorkspace& ws, const auto&) { return ws.controller->securityAuditLog(); });
    });

    // ---- CORS Preflight (OPTIONS) -------------------------------------------
    // Register explicit OPTIONS handlers so Crow parses request headers (Origin)
    // instead of short-circuiting in handle_url() before headers are read.
    CROW_ROUTE(app, "/").methods(crow::HTTPMethod::Options)([&](const crow::request& req) {
        crow::response res(204);
        res.manual_length_header = true;
        applyCorsAndSecurityHeaders(req, res, options);
        return res;
    });
    CROW_ROUTE(app, "/<path>").methods(crow::HTTPMethod::Options)([&](const crow::request& req, std::string) {
        crow::response res(204);
        res.manual_length_header = true;
        applyCorsAndSecurityHeaders(req, res, options);
        return res;
    });

    // ---- API 404 Catch-all --------------------------------------------------
    CROW_ROUTE(app, "/api/<path>")([&](const crow::request& req, std::string path) {
        return makeJsonResponse(req, options, 404, errorBody("ROUTE_NOT_FOUND", "unknown endpoint: /api/" + path));
    });

    // ---- Strictly Isolated Per-User WebSocket Stream ------------------------
    CROW_WEBSOCKET_ROUTE(app, "/ws")
        .onaccept([&](const crow::request& req, void** userdata) -> bool {
            const std::string origin = req.get_header_value("Origin");
            if (!origin.empty() && !isOriginAllowed(req, options)) {
                return false;
            }
            const std::string token = parseCookie(req, kSessionCookieName);
            std::shared_ptr<UserWorkspace> ws;
            if (!token.empty()) {
                auto ctx = authService.authenticateSession(token);
                if (!ctx) return false;
                ws = registry.getOrCreate(ctx->user.id);
            } else if (options.allowAnonymousLocal && isLoopbackIp(req.remote_ip_address)) {
                ws = registry.defaultAnonymousWorkspace();
            } else {
                return false;
            }
            *userdata = new std::shared_ptr<UserWorkspace>(std::move(ws));
            return true;
        })
        .onopen([&](crow::websocket::connection& conn) {
            auto* wsPtr = static_cast<std::shared_ptr<UserWorkspace>*>(conn.userdata());
            if (!wsPtr || !*wsPtr) {
                conn.close("workspace unavailable");
                return;
            }
            auto ws = *wsPtr;
            ws->controller->onClientConnected([&](const std::string& hello, const std::string& snapshot) {
                ws->attachWsClient(&conn, [&conn](const std::string& m) { conn.send_text(m); });
                conn.send_text(hello);
                conn.send_text(snapshot);
            });
        })
        .onmessage([&](crow::websocket::connection& conn, const std::string& data, bool isBinary) {
            auto* wsPtr = static_cast<std::shared_ptr<UserWorkspace>*>(conn.userdata());
            if (!wsPtr || !*wsPtr) return;
            if (isBinary) {
                conn.send_text(json{{"type", "error"},
                                    {"error", {{"code", "BINARY_UNSUPPORTED"}, {"message", "text JSON frames expected"}}}}
                                   .dump());
                return;
            }
            const std::string reply = (*wsPtr)->controller->onClientMessage(data);
            if (!reply.empty()) conn.send_text(reply);
        })
        .onerror([&](crow::websocket::connection& conn, const std::string&) {
            auto* wsPtr = static_cast<std::shared_ptr<UserWorkspace>*>(conn.userdata());
            if (wsPtr && *wsPtr) (*wsPtr)->detachWsClient(&conn);
        })
        .onclose([&](crow::websocket::connection& conn, const std::string&) {
            auto* wsPtr = static_cast<std::shared_ptr<UserWorkspace>*>(conn.userdata());
            if (wsPtr) {
                if (*wsPtr) (*wsPtr)->detachWsClient(&conn);
                delete wsPtr;
                conn.userdata(nullptr);
            }
        });

    app.bindaddr(options.bindAddress).port(options.port).multithreaded().run();
    return 0;
}

}  // namespace virtusim::api
