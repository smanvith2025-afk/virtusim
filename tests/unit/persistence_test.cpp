#include <gtest/gtest.h>

#include "persistence/Database.hpp"

using namespace virtusim::persistence;

TEST(Persistence, EmbeddedMigrationsAreOrderedAndVersioned) {
    const auto& m = embeddedMigrations();
    ASSERT_FALSE(m.empty());
    EXPECT_EQ(m.front().version, 1);
    for (std::size_t i = 1; i < m.size(); ++i) EXPECT_GT(m[i].version, m[i - 1].version);
}

TEST(Persistence, MigrateCreatesSchemaAndIsIdempotent) {
    Database db(":memory:");
    EXPECT_EQ(db.schemaVersion(), 0);
    EXPECT_EQ(db.migrate(), static_cast<int>(embeddedMigrations().size()));
    EXPECT_EQ(db.schemaVersion(), embeddedMigrations().back().version);
    EXPECT_EQ(db.migrate(), 0);
    for (const char* table : {"experiments", "events", "snapshots"})
        EXPECT_EQ(db.queryInt(std::string("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='") + table + "';"), 1)
            << table;
}

TEST(Persistence, ForeignKeysAreEnforced) {
    Database db(":memory:");
    db.migrate();
    EXPECT_THROW(db.exec("INSERT INTO events(experiment_id, epoch, seq, tick, time_us, type, payload_json)"
                         " VALUES (999, 1, 1, 0, 0, 'X', '{}');"),
                 std::runtime_error);
}

TEST(Persistence, FailedMigrationRollsBack) {
    Database db(":memory:");
    const std::vector<Migration> broken = {{1, "0001_ok", "CREATE TABLE a(x INTEGER);"},
                                           {2, "0002_broken", "CREATE TABLE b(y INTEGER); THIS IS NOT SQL;"}};
    EXPECT_THROW(db.migrate(broken), std::runtime_error);
    EXPECT_EQ(db.schemaVersion(), 1);
    EXPECT_EQ(db.queryInt("SELECT COUNT(*) FROM sqlite_master WHERE name='b';"), 0);
}
