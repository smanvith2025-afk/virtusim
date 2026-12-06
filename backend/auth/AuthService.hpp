#pragma once
#include <cstdint>
#include <optional>
#include <string>

#include <nlohmann/json.hpp>

#include "persistence/IRepository.hpp"

namespace virtusim::auth {

struct AuthConfig {
    int sessionTtlHours = 24;
    int passwordResetTtlMinutes = 30;
    bool allowDevResetPreview = false;  // Set only by explicit VIRTUSIM_DEV_RESET_PREVIEW=1 for local tests
};

struct AuthContext {
    persistence::UserRecord user;
    std::int64_t sessionId = 0;
    std::string tokenHash;
    std::string csrfToken;
};

struct AuthResult {
    int status = 200;
    nlohmann::json body;
    std::optional<std::string> setCookieRawToken;
    bool clearSessionCookie = false;
    int cookieMaxAgeSeconds = 0;
};

class AuthService {
public:
    explicit AuthService(persistence::IRepository& repo, AuthConfig cfg = {});

    AuthResult signup(const std::string& fullName,
                      const std::string& email,
                      const std::string& password,
                      const std::string& confirmPassword,
                      const std::string& ipAddress,
                      const std::string& userAgent);

    AuthResult login(const std::string& email,
                     const std::string& password,
                     const std::string& ipAddress,
                     const std::string& userAgent);

    AuthResult logout(const std::string& rawSessionToken, const std::string& ipAddress);

    std::optional<AuthContext> authenticateSession(const std::string& rawSessionToken) const;

    AuthResult requestPasswordReset(const std::string& email, const std::string& ipAddress);

    AuthResult resetPassword(const std::string& rawResetToken,
                             const std::string& newPassword,
                             const std::string& confirmPassword,
                             const std::string& ipAddress);

    AuthResult updateProfile(const AuthContext& ctx, const std::string& fullName, const std::string& ipAddress);

    AuthResult changePassword(const AuthContext& ctx,
                              const std::string& currentPassword,
                              const std::string& newPassword,
                              const std::string& confirmPassword,
                              const std::string& ipAddress);

    /// Server-side bootstrap only. Creates an initial SUPER_ADMIN if none exists or returns existing admin.
    /// Never invocable from public HTTP routes or frontend UI.
    bool bootstrapSuperAdmin(const std::string& fullName, const std::string& email, const std::string& password);

    static std::string normalizeEmail(const std::string& raw);
    static nlohmann::json toPublicUserJson(const persistence::UserRecord& user);

private:
    std::string futureIsoUtcSeconds(int secondsAhead) const;

    persistence::IRepository& repo_;
    AuthConfig config_;
    std::string dummyVerifyHash_;
};

}  // namespace virtusim::auth
