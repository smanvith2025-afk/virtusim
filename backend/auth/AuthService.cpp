#include "auth/AuthService.hpp"

#include <algorithm>
#include <cctype>
#include <ctime>
#include <iomanip>
#include <sstream>

#include "auth/CryptoService.hpp"

namespace virtusim::auth {

namespace {

nlohmann::json errJson(const std::string& code, const std::string& message) {
    return {{"error", {{"code", code}, {"message", message}}}};
}

std::string trimCopy(const std::string& s) {
    const auto first = s.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return "";
    const auto last = s.find_last_not_of(" \t\r\n");
    return s.substr(first, last - first + 1);
}

bool isValidEmailSyntax(const std::string& email) {
    if (email.size() < 5 || email.size() > 254) return false;
    const auto at = email.find('@');
    if (at == std::string::npos || at == 0 || at + 3 >= email.size()) return false;
    if (email.find('@', at + 1) != std::string::npos) return false;
    for (unsigned char c : email) {
        if (c <= 32 || c >= 127) return false;
    }
    const auto dot = email.find('.', at + 1);
    return dot != std::string::npos && dot > at + 1 && dot + 1 < email.size();
}

std::optional<std::string> validatePasswordStrength(const std::string& pw) {
    if (pw.size() < 8) return "Password must be at least 8 characters.";
    if (pw.size() > 128) return "Password must be at most 128 characters.";
    bool hasNonSpace = false;
    for (unsigned char c : pw) {
        if (!std::isspace(c)) hasNonSpace = true;
    }
    if (!hasNonSpace) return "Password cannot be only whitespace.";
    return std::nullopt;
}

}  // namespace

AuthService::AuthService(persistence::IRepository& repo, AuthConfig cfg) : repo_(repo), config_(cfg) {
    CryptoService::ensureInitialized();
    // Used purely as constant-time baseline work on non-existent email logins.
    dummyVerifyHash_ = CryptoService::hashPassword("virtusim-timing-equalizer-placeholder-key");
}

std::string AuthService::normalizeEmail(const std::string& raw) {
    std::string trimmed = trimCopy(raw);
    for (char& ch : trimmed) {
        ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    }
    return trimmed;
}

std::string AuthService::futureIsoUtcSeconds(int secondsAhead) const {
    const std::time_t target = std::time(nullptr) + secondsAhead;
    std::tm utc{};
#if defined(_WIN32)
    gmtime_s(&utc, &target);
#else
    gmtime_r(&target, &utc);
#endif
    std::ostringstream oss;
    oss << std::put_time(&utc, "%Y-%m-%dT%H:%M:%S.000Z");
    return oss.str();
}

nlohmann::json AuthService::toPublicUserJson(const persistence::UserRecord& user) {
    return {
        {"id", user.id},
        {"fullName", user.fullName},
        {"email", user.email},
        {"role", user.role},
        {"status", user.status},
        {"emailVerified", user.emailVerified},
        {"createdAt", user.createdAt},
        {"lastLoginAt", user.lastLoginAt},
        {"experimentCount", user.experimentCount},
    };
}

AuthResult AuthService::signup(const std::string& fullName,
                               const std::string& email,
                               const std::string& password,
                               const std::string& confirmPassword,
                               const std::string& ipAddress,
                               const std::string& userAgent) {
    const std::string cleanName = trimCopy(fullName);
    const std::string normEmail = normalizeEmail(email);

    if (cleanName.size() < 2 || cleanName.size() > 80) {
        return {400, errJson("INVALID_NAME", "Full name must be between 2 and 80 characters."), std::nullopt, false, 0};
    }
    if (!isValidEmailSyntax(normEmail)) {
        return {400, errJson("INVALID_EMAIL", "Provide a valid email address."), std::nullopt, false, 0};
    }
    if (auto pwErr = validatePasswordStrength(password)) {
        return {400, errJson("WEAK_PASSWORD", *pwErr), std::nullopt, false, 0};
    }
    if (!CryptoService::constantTimeEqual(password, confirmPassword)) {
        return {400, errJson("PASSWORD_MISMATCH", "Password and confirm password do not match."), std::nullopt, false, 0};
    }
    if (repo_.findUserByEmail(normEmail).has_value()) {
        return {409, errJson("EMAIL_TAKEN", "An account with this email already exists."), std::nullopt, false, 0};
    }

    persistence::UserRecord rec;
    rec.fullName = cleanName;
    rec.email = normEmail;
    rec.passwordHash = CryptoService::hashPassword(password);
    rec.role = "USER";  // Public signup ALWAYS assigns least-privilege USER role.
    rec.status = "ACTIVE";
    rec.emailVerified = false;

    const std::int64_t userId = repo_.createUser(rec);
    repo_.touchUserLogin(userId);

    const std::string rawToken = CryptoService::randomTokenHex(32);
    const std::string csrfToken = CryptoService::randomTokenHex(24);
    persistence::SessionRecord ses;
    ses.userId = userId;
    ses.tokenHash = CryptoService::sha256Hex(rawToken);
    ses.csrfToken = csrfToken;
    ses.ipAddress = ipAddress;
    ses.userAgent = userAgent.substr(0, 200);
    const int ttlSec = std::max(60, config_.sessionTtlHours * 3600);
    ses.expiresAt = futureIsoUtcSeconds(ttlSec);
    repo_.createSession(ses);

    repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
        0,
        userId,
        userId,
        normEmail,
        normEmail,
        "USER_SIGNUP",
        "user",
        std::to_string(userId),
        ipAddress,
        nlohmann::json{{"role", "USER"}}.dump(),
        "",
    });

    auto created = repo_.findUserById(userId);
    const persistence::UserRecord pub = created.value_or(rec);
    return {
        201,
        {{"user", toPublicUserJson(pub)}, {"csrfToken", csrfToken}},
        rawToken,
        false,
        ttlSec,
    };
}

AuthResult AuthService::login(const std::string& email,
                              const std::string& password,
                              const std::string& ipAddress,
                              const std::string& userAgent) {
    const std::string normEmail = normalizeEmail(email);
    if (normEmail.empty() || password.empty()) {
        return {400, errJson("INVALID_CREDENTIALS", "Email and password are required."), std::nullopt, false, 0};
    }

    const auto found = repo_.findUserByEmail(normEmail);
    if (!found) {
        // Equalize timing against missing account enumeration.
        (void)CryptoService::verifyPassword(dummyVerifyHash_, password);
        repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
            0, std::nullopt, std::nullopt, normEmail, "", "LOGIN_FAILED", "auth", normEmail, ipAddress,
            R"({"reason":"invalid_credentials"})", ""});
        return {401, errJson("INVALID_CREDENTIALS", "Invalid email or password."), std::nullopt, false, 0};
    }

    if (!CryptoService::verifyPassword(found->passwordHash, password)) {
        repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
            0, found->id, found->id, found->email, found->email, "LOGIN_FAILED", "auth", std::to_string(found->id),
            ipAddress, R"({"reason":"wrong_password"})", ""});
        return {401, errJson("INVALID_CREDENTIALS", "Invalid email or password."), std::nullopt, false, 0};
    }

    if (found->status != "ACTIVE") {
        repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
            0, found->id, found->id, found->email, found->email, "LOGIN_BLOCKED_SUSPENDED", "user",
            std::to_string(found->id), ipAddress, "{}", ""});
        return {403, errJson("ACCOUNT_SUSPENDED", "This account has been suspended by an administrator."), std::nullopt,
                false, 0};
    }

    repo_.touchUserLogin(found->id);
    const std::string rawToken = CryptoService::randomTokenHex(32);
    const std::string csrfToken = CryptoService::randomTokenHex(24);
    persistence::SessionRecord ses;
    ses.userId = found->id;
    ses.tokenHash = CryptoService::sha256Hex(rawToken);
    ses.csrfToken = csrfToken;
    ses.ipAddress = ipAddress;
    ses.userAgent = userAgent.substr(0, 200);
    const int ttlSec = std::max(60, config_.sessionTtlHours * 3600);
    ses.expiresAt = futureIsoUtcSeconds(ttlSec);
    repo_.createSession(ses);

    repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
        0, found->id, found->id, found->email, found->email, "USER_LOGIN", "session", std::to_string(found->id),
        ipAddress, nlohmann::json{{"role", found->role}}.dump(), ""});

    const auto refreshed = repo_.findUserById(found->id).value_or(*found);
    return {
        200,
        {{"user", toPublicUserJson(refreshed)}, {"csrfToken", csrfToken}},
        rawToken,
        false,
        ttlSec,
    };
}

AuthResult AuthService::logout(const std::string& rawSessionToken, const std::string& ipAddress) {
    if (!rawSessionToken.empty()) {
        const std::string tokenHash = CryptoService::sha256Hex(rawSessionToken);
        const auto ses = repo_.findActiveSessionByTokenHash(tokenHash);
        repo_.revokeSessionByTokenHash(tokenHash);
        if (ses) {
            repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
                0, ses->userId, ses->userId, "", "", "USER_LOGOUT", "session", std::to_string(ses->id), ipAddress,
                "{}", ""});
        }
    }
    return {200, {{"ok", true}}, std::nullopt, true, 0};
}

std::optional<AuthContext> AuthService::authenticateSession(const std::string& rawSessionToken) const {
    if (rawSessionToken.empty()) return std::nullopt;
    const std::string tokenHash = CryptoService::sha256Hex(rawSessionToken);
    const auto ses = repo_.findActiveSessionByTokenHash(tokenHash);
    if (!ses) return std::nullopt;
    const auto user = repo_.findUserById(ses->userId);
    if (!user || user->status != "ACTIVE") return std::nullopt;
    AuthContext ctx;
    ctx.user = *user;
    ctx.sessionId = ses->id;
    ctx.tokenHash = tokenHash;
    ctx.csrfToken = ses->csrfToken;
    return ctx;
}

AuthResult AuthService::requestPasswordReset(const std::string& email, const std::string& ipAddress) {
    const std::string normEmail = normalizeEmail(email);
    nlohmann::json body = {
        {"ok", true},
        {"message", "If an active account exists for that email address, password reset instructions have been issued."},
    };
    if (!normEmail.empty()) {
        const auto user = repo_.findUserByEmail(normEmail);
        if (user && user->status == "ACTIVE") {
            const std::string rawReset = CryptoService::randomTokenHex(32);
            persistence::PasswordResetRecord rec;
            rec.userId = user->id;
            rec.tokenHash = CryptoService::sha256Hex(rawReset);
            rec.expiresAt = futureIsoUtcSeconds(std::max(60, config_.passwordResetTtlMinutes * 60));
            repo_.createPasswordResetToken(rec);

            repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
                0, user->id, user->id, user->email, user->email, "PASSWORD_RESET_REQUESTED", "user",
                std::to_string(user->id), ipAddress, "{}", ""});

            if (config_.allowDevResetPreview) {
                body["devResetToken"] = rawReset;
            }
        }
    }
    return {200, body, std::nullopt, false, 0};
}

AuthResult AuthService::resetPassword(const std::string& rawResetToken,
                                      const std::string& newPassword,
                                      const std::string& confirmPassword,
                                      const std::string& ipAddress) {
    if (rawResetToken.empty()) {
        return {400, errJson("INVALID_TOKEN", "Reset token is required."), std::nullopt, false, 0};
    }
    if (auto pwErr = validatePasswordStrength(newPassword)) {
        return {400, errJson("WEAK_PASSWORD", *pwErr), std::nullopt, false, 0};
    }
    if (!CryptoService::constantTimeEqual(newPassword, confirmPassword)) {
        return {400, errJson("PASSWORD_MISMATCH", "Passwords do not match."), std::nullopt, false, 0};
    }

    const std::string tokenHash = CryptoService::sha256Hex(rawResetToken);
    const auto rec = repo_.findValidPasswordResetByTokenHash(tokenHash);
    if (!rec) {
        return {400, errJson("INVALID_OR_EXPIRED_TOKEN", "Reset token is invalid or has expired."), std::nullopt, false,
                0};
    }

    repo_.updateUserPasswordHash(rec->userId, CryptoService::hashPassword(newPassword));
    repo_.markPasswordResetUsed(rec->id);
    repo_.revokeAllSessionsForUser(rec->userId);

    repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
        0, rec->userId, rec->userId, "", "", "PASSWORD_RESET_COMPLETED", "user", std::to_string(rec->userId),
        ipAddress, "{}", ""});
    return {200, {{"ok", true}}, std::nullopt, true, 0};
}

AuthResult AuthService::updateProfile(const AuthContext& ctx, const std::string& fullName, const std::string& ipAddress) {
    const std::string clean = trimCopy(fullName);
    if (clean.size() < 2 || clean.size() > 80) {
        return {400, errJson("INVALID_NAME", "Full name must be between 2 and 80 characters."), std::nullopt, false, 0};
    }
    repo_.updateUserProfile(ctx.user.id, clean);
    repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
        0, ctx.user.id, ctx.user.id, ctx.user.email, ctx.user.email, "PROFILE_UPDATED", "user",
        std::to_string(ctx.user.id), ipAddress, "{}", ""});
    const auto updated = repo_.findUserById(ctx.user.id).value_or(ctx.user);
    return {200, {{"user", toPublicUserJson(updated)}}, std::nullopt, false, 0};
}

AuthResult AuthService::changePassword(const AuthContext& ctx,
                                       const std::string& currentPassword,
                                       const std::string& newPassword,
                                       const std::string& confirmPassword,
                                       const std::string& ipAddress) {
    if (!CryptoService::verifyPassword(ctx.user.passwordHash, currentPassword)) {
        return {401, errJson("INVALID_CREDENTIALS", "Current password is incorrect."), std::nullopt, false, 0};
    }
    if (auto pwErr = validatePasswordStrength(newPassword)) {
        return {400, errJson("WEAK_PASSWORD", *pwErr), std::nullopt, false, 0};
    }
    if (!CryptoService::constantTimeEqual(newPassword, confirmPassword)) {
        return {400, errJson("PASSWORD_MISMATCH", "New passwords do not match."), std::nullopt, false, 0};
    }

    repo_.updateUserPasswordHash(ctx.user.id, CryptoService::hashPassword(newPassword));
    // Revoke all OTHER sessions so stolen sessions cannot remain logged in.
    repo_.revokeAllSessionsForUser(ctx.user.id, ctx.tokenHash);
    repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
        0, ctx.user.id, ctx.user.id, ctx.user.email, ctx.user.email, "PASSWORD_CHANGED", "user",
        std::to_string(ctx.user.id), ipAddress, "{}", ""});
    return {200, {{"ok", true}}, std::nullopt, false, 0};
}

bool AuthService::bootstrapSuperAdmin(const std::string& fullName, const std::string& email, const std::string& password) {
    const std::string cleanName = trimCopy(fullName);
    const std::string normEmail = normalizeEmail(email);
    if (cleanName.size() < 2 || !isValidEmailSyntax(normEmail) || validatePasswordStrength(password).has_value()) {
        return false;
    }
    if (repo_.countUsersByRole("SUPER_ADMIN") > 0) {
        return true;  // Already bootstrapped; idempotent no-op.
    }
    if (repo_.findUserByEmail(normEmail).has_value()) {
        return false;
    }
    persistence::UserRecord admin;
    admin.fullName = cleanName;
    admin.email = normEmail;
    admin.passwordHash = CryptoService::hashPassword(password);
    admin.role = "SUPER_ADMIN";
    admin.status = "ACTIVE";
    admin.emailVerified = true;
    const std::int64_t uid = repo_.createUser(admin);
    repo_.savePlatformAuditLog(persistence::PlatformAuditRecord{
        0, uid, uid, normEmail, normEmail, "SUPER_ADMIN_BOOTSTRAPPED", "user", std::to_string(uid), "127.0.0.1",
        "{}", ""});
    return true;
}

}  // namespace virtusim::auth
