#include <gtest/gtest.h>

#include <cstdio>
#include <filesystem>
#include <string>
#include <vector>

#include "api/ApiController.hpp"
#include "api/SessionEngineRegistry.hpp"
#include "auth/AuthService.hpp"
#include "auth/CryptoService.hpp"
#include "auth/RateLimiter.hpp"
#include "persistence/Database.hpp"

namespace {

using namespace virtusim;

TEST(AuthCryptoAndRateLimitTest, Argon2idTokensHashesAndWindowLimiting) {
    auth::CryptoService::ensureInitialized();

    const std::string h1 = auth::CryptoService::hashPassword("CorrectHorse99!");
    ASSERT_NE(h1.find("$argon2id$"), std::string::npos);
    EXPECT_TRUE(auth::CryptoService::verifyPassword(h1, "CorrectHorse99!"));
    EXPECT_FALSE(auth::CryptoService::verifyPassword(h1, "WrongPassword99!"));

    const std::string t1 = auth::CryptoService::randomTokenHex(32);
    const std::string t2 = auth::CryptoService::randomTokenHex(32);
    EXPECT_EQ(t1.size(), 64u);
    EXPECT_EQ(t2.size(), 64u);
    EXPECT_NE(t1, t2);

    const std::string d1 = auth::CryptoService::sha256Hex("virtusim-token");
    const std::string d2 = auth::CryptoService::sha256Hex("virtusim-token");
    EXPECT_EQ(d1.size(), 64u);
    EXPECT_EQ(d1, d2);
    EXPECT_TRUE(auth::CryptoService::constantTimeEqual(d1, d2));
    EXPECT_FALSE(auth::CryptoService::constantTimeEqual(d1, "deadbeef"));

    auth::RateLimiter rl;
    int retryAfter = 0;
    EXPECT_TRUE(rl.allow("login:1.2.3.4", 3, 60, &retryAfter));
    EXPECT_TRUE(rl.allow("login:1.2.3.4", 3, 60, &retryAfter));
    EXPECT_TRUE(rl.allow("login:1.2.3.4", 3, 60, &retryAfter));
    EXPECT_FALSE(rl.allow("login:1.2.3.4", 3, 60, &retryAfter));
    EXPECT_GE(retryAfter, 1);
    EXPECT_TRUE(rl.allow("login:5.6.7.8", 3, 60, &retryAfter));
}

TEST(AuthLifecycleAndRbacTest, SignupLoginResetSuspensionAndNoSecretLeaks) {
    persistence::Database db(":memory:");
    db.migrate();
    EXPECT_EQ(db.schemaVersion(), persistence::embeddedMigrations().back().version);

    auth::AuthConfig cfg;
    cfg.sessionTtlHours = 24;
    cfg.allowDevResetPreview = true;
    auth::AuthService authSvc(db, cfg);

    // Weak password rejected
    const auto weak = authSvc.signup("Alice", "alice@virtusim.test", "short", "short", "127.0.0.1", "gtest");
    EXPECT_EQ(weak.status, 400);

    // Password mismatch rejected
    const auto mismatch = authSvc.signup("Alice", "alice@virtusim.test", "StrongPass!123", "DifferentPass!123", "127.0.0.1", "gtest");
    EXPECT_EQ(mismatch.status, 400);

    // Valid signup creates strictly USER role and never leaks passwordHash or session tokens in body
    const auto sAlice = authSvc.signup("Alice Lovelace", "ALICE@virtusim.test", "StrongPass!123", "StrongPass!123", "127.0.0.1", "gtest");
    ASSERT_EQ(sAlice.status, 201) << sAlice.body.dump();
    ASSERT_TRUE(sAlice.setCookieRawToken.has_value());
    EXPECT_EQ(sAlice.body["user"]["role"], "USER");
    EXPECT_EQ(sAlice.body["user"]["status"], "ACTIVE");
    EXPECT_EQ(sAlice.body["user"]["email"], "alice@virtusim.test");
    EXPECT_FALSE(sAlice.body["user"].contains("passwordHash"));
    EXPECT_FALSE(sAlice.body["user"].contains("password_hash"));
    EXPECT_FALSE(sAlice.body.contains("rawSessionToken"));

    // Duplicate email rejected with 409
    const auto dup = authSvc.signup("Alice 2", "alice@virtusim.test", "StrongPass!123", "StrongPass!123", "127.0.0.1", "gtest");
    EXPECT_EQ(dup.status, 409);

    // Session authentication works
    auto ctx1 = authSvc.authenticateSession(*sAlice.setCookieRawToken);
    ASSERT_TRUE(ctx1.has_value());
    EXPECT_EQ(ctx1->user.email, "alice@virtusim.test");

    // Wrong password rejected; valid login issues a second session
    EXPECT_EQ(authSvc.login("alice@virtusim.test", "WrongPass!123", "127.0.0.1", "gtest").status, 401);
    const auto lAlice = authSvc.login("alice@virtusim.test", "StrongPass!123", "127.0.0.1", "gtest");
    ASSERT_EQ(lAlice.status, 200);
    ASSERT_TRUE(lAlice.setCookieRawToken.has_value());

    // Password reset: unknown email non-enumerating; known email gives devResetToken when configured
    const auto unkReset = authSvc.requestPasswordReset("nobody@virtusim.test", "127.0.0.1");
    EXPECT_EQ(unkReset.status, 200);
    EXPECT_FALSE(unkReset.body.contains("devResetToken"));

    const auto okReset = authSvc.requestPasswordReset("alice@virtusim.test", "127.0.0.1");
    ASSERT_EQ(okReset.status, 200);
    ASSERT_TRUE(okReset.body.contains("devResetToken"));
    const std::string resetTok = okReset.body["devResetToken"].get<std::string>();

    // Execute reset -> revokes prior sessions, updates password, single-use token cannot be reused
    const auto execReset = authSvc.resetPassword(resetTok, "NewStrongPass!456", "NewStrongPass!456", "127.0.0.1");
    ASSERT_EQ(execReset.status, 200) << execReset.body.dump();
    EXPECT_FALSE(authSvc.authenticateSession(*sAlice.setCookieRawToken).has_value());
    EXPECT_FALSE(authSvc.authenticateSession(*lAlice.setCookieRawToken).has_value());

    const auto reuseReset = authSvc.resetPassword(resetTok, "AnotherPass!789", "AnotherPass!789", "127.0.0.1");
    EXPECT_NE(reuseReset.status, 200);

    // Old password rejected, new password succeeds
    EXPECT_EQ(authSvc.login("alice@virtusim.test", "StrongPass!123", "127.0.0.1", "gtest").status, 401);
    const auto lAliceNew = authSvc.login("alice@virtusim.test", "NewStrongPass!456", "127.0.0.1", "gtest");
    ASSERT_EQ(lAliceNew.status, 200);
    auto ctxNew = authSvc.authenticateSession(*lAliceNew.setCookieRawToken);
    ASSERT_TRUE(ctxNew.has_value());

    // Profile update + logout revocation
    const auto prof = authSvc.updateProfile(*ctxNew, "Alice Kernel", "127.0.0.1");
    EXPECT_EQ(prof.status, 200);
    EXPECT_EQ(prof.body["user"]["fullName"], "Alice Kernel");
    authSvc.logout(*lAliceNew.setCookieRawToken, "127.0.0.1");
    EXPECT_FALSE(authSvc.authenticateSession(*lAliceNew.setCookieRawToken).has_value());

    // Super Admin bootstrap idempotency
    EXPECT_TRUE(authSvc.bootstrapSuperAdmin("Root Admin", "admin@virtusim.test", "AdminSecret!2026"));
    EXPECT_TRUE(authSvc.bootstrapSuperAdmin("Root Admin", "admin@virtusim.test", "AdminSecret!2026"));
    const auto adminLogin = authSvc.login("admin@virtusim.test", "AdminSecret!2026", "127.0.0.1", "gtest");
    ASSERT_EQ(adminLogin.status, 200);
    EXPECT_EQ(adminLogin.body["user"]["role"], "SUPER_ADMIN");

    // Suspended user blocked from login
    db.updateUserStatus(ctx1->user.id, "SUSPENDED");
    const auto suspLogin = authSvc.login("alice@virtusim.test", "NewStrongPass!456", "127.0.0.1", "gtest");
    EXPECT_EQ(suspLogin.status, 403);
}

TEST(MultiUserIsolationAndIdorTest, EnginesWebSocketsOwnershipVersioningAndBackup) {
    const auto tmpDir = std::filesystem::temp_directory_path() / "virtusim_gtest_iso";
    std::filesystem::create_directories(tmpDir);
    const auto dbPath = (tmpDir / "main.db").string();
    const auto backupPath = (tmpDir / "backup.db").string();
    std::filesystem::remove(dbPath);
    std::filesystem::remove(backupPath);

    {
        persistence::Database db(dbPath);
        db.migrate();

        auth::AuthService authSvc(db);
        const auto sA = authSvc.signup("Alice", "alice@iso.test", "AlicePass!123", "AlicePass!123", "127.0.0.1", "gtest");
        const auto sB = authSvc.signup("Bob", "bob@iso.test", "BobPass!1234", "BobPass!1234", "127.0.0.1", "gtest");
        ASSERT_EQ(sA.status, 201);
        ASSERT_EQ(sB.status, 201);
        const std::int64_t aliceId = sA.body["user"]["id"].get<std::int64_t>();
        const std::int64_t bobId = sB.body["user"]["id"].get<std::int64_t>();

        EngineConfig baseCfg;
        api::ServerInfo info;
        api::SessionEngineRegistry registry(baseCfg, info, &db);

        auto wsAlice = registry.getOrCreate(aliceId);
        auto wsBob = registry.getOrCreate(bobId);
        ASSERT_NE(wsAlice.get(), wsBob.get());
        ASSERT_NE(wsAlice->engine.get(), wsBob->engine.get());

        // Strict WebSocket stream isolation
        std::vector<std::string> aliceMsgs;
        std::vector<std::string> bobMsgs;
        int dummyA = 1, dummyB = 2;
        wsAlice->attachWsClient(&dummyA, [&](const std::string& m) { aliceMsgs.push_back(m); });
        wsBob->attachWsClient(&dummyB, [&](const std::string& m) { bobMsgs.push_back(m); });

        ASSERT_EQ(wsAlice->controller->loadPreset(R"({"preset":"contention-lab"})").status, 200);
        ASSERT_EQ(wsAlice->controller->step(R"({"ticks":12})").status, 200);

        EXPECT_GT(aliceMsgs.size(), 0u);
        EXPECT_EQ(bobMsgs.size(), 0u);  // Bob never receives Alice's engine broadcasts!
        EXPECT_EQ(wsAlice->engine->clock().tick(), 12u);
        EXPECT_EQ(wsBob->engine->clock().tick(), 0u);

        // Save Alice's experiment & verify run #1 + version #1 recorded automatically
        const auto saved = wsAlice->controller->saveExperiment(
            R"({"name":"alice-exp","description":"Baseline scheduler run","domain":"scheduler"})");
        ASSERT_EQ(saved.status, 201) << saved.body.dump();
        const std::int64_t expId = saved.body["experiment"]["id"].get<std::int64_t>();
        EXPECT_EQ(saved.body["experiment"]["ownerUserId"], aliceId);

        // Cross-user IDOR checks: Bob is strictly blocked (403) across every endpoint!
        EXPECT_EQ(wsBob->controller->listExperiments().body["experiments"].size(), 0u);
        EXPECT_EQ(wsBob->controller->getExperiment(expId).status, 403);
        EXPECT_EQ(wsBob->controller->updateExperimentMetadata(expId, R"({"name":"hijack"})").status, 403);
        EXPECT_EQ(wsBob->controller->duplicateExperiment(expId, R"({"name":"steal"})").status, 403);
        EXPECT_EQ(wsBob->controller->reopenExperiment(expId).status, 403);
        EXPECT_EQ(wsBob->controller->rerunExperiment(expId, R"({"ticks":5})").status, 403);
        EXPECT_EQ(wsBob->controller->listExperimentRuns(expId).status, 403);
        EXPECT_EQ(wsBob->controller->listExperimentVersions(expId).status, 403);
        EXPECT_EQ(wsBob->controller->saveExperimentVersion(expId, R"({"notes":"tamper"})").status, 403);
        EXPECT_EQ(wsBob->controller->deleteExperiment(expId).status, 403);

        // Non-destructive rerun adds Run #2 without overwriting Run #1
        const auto rerun = wsAlice->controller->rerunExperiment(
            expId, R"({"algorithm":"RoundRobin","quantumTicks":2,"ticks":16,"applyToLive":false,"saveToDb":true})");
        ASSERT_EQ(rerun.status, 200) << rerun.body.dump();
        const auto runs = wsAlice->controller->listExperimentRuns(expId);
        ASSERT_EQ(runs.status, 200);
        EXPECT_EQ(runs.body["runs"].size(), 2u);

        // Save explicit Version #2 + duplicate + dashboard + preferences + feedback
        const auto ver2 = wsAlice->controller->saveExperimentVersion(expId, R"({"notes":"Increased vCPU count"})");
        ASSERT_EQ(ver2.status, 201);
        EXPECT_EQ(wsAlice->controller->listExperimentVersions(expId).body["versions"].size(), 2u);

        const auto dup = wsAlice->controller->duplicateExperiment(expId, R"({"name":"alice-exp-copy"})");
        ASSERT_EQ(dup.status, 201);
        EXPECT_EQ(wsAlice->controller->listExperiments().body["experiments"].size(), 2u);

        EXPECT_EQ(wsAlice->controller->updateUserPreferences(aliceId, R"({"favouriteLabs":["cpu","memory"]})").status, 200);
        const auto dash = wsAlice->controller->getUserDashboard(aliceId);
        ASSERT_EQ(dash.status, 200);
        EXPECT_EQ(dash.body["stats"]["totalExperiments"], 2);
        EXPECT_EQ(dash.body["preferences"]["favouriteLabs"].size(), 2u);

        EXPECT_EQ(wsAlice->controller->submitFeedback(aliceId, R"({"category":"bug","domain":"paging","title":"Test","description":"Desc"})").status, 201);

        // Reopen into fresh engine restores hosts/vms cleanly
        ASSERT_EQ(wsAlice->controller->reset(R"({"seed":7})").status, 200);
        const auto reopened = wsAlice->controller->reopenExperiment(expId);
        ASSERT_EQ(reopened.status, 200) << reopened.body.dump();
        EXPECT_FALSE(wsAlice->engine->hosts().hosts().empty());

        // Online SQLite backup while database is open & WAL active
        db.backupTo(backupPath);
        wsAlice->detachWsClient(&dummyA);
        wsBob->detachWsClient(&dummyB);
    }

    // Verify backup contains schema v6, users, and Alice's saved experiments
    {
        persistence::Database restored(backupPath);
        restored.migrate();
        EXPECT_EQ(restored.schemaVersion(), persistence::embeddedMigrations().back().version);
        EXPECT_EQ(restored.listUsers().size(), 2u);
        EXPECT_EQ(restored.listExperiments().size(), 2u);
        EXPECT_EQ(restored.listFeedback().size(), 1u);
    }

    std::filesystem::remove_all(tmpDir);
}

}  // namespace
