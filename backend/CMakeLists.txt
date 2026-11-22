# ---------------------------------------------------------------------------
# Third-party targets (offline, pinned; see third_party/VERSIONS.txt)
# ---------------------------------------------------------------------------
set(TP "${VIRTUSIM_THIRD_PARTY}")

add_library(vs_sqlite3 STATIC "${TP}/sqlite/sqlite3.c")
target_include_directories(vs_sqlite3 SYSTEM PUBLIC "${TP}/sqlite")
target_compile_definitions(vs_sqlite3 PRIVATE SQLITE_THREADSAFE=1 SQLITE_DEFAULT_FOREIGN_KEYS=1 SQLITE_OMIT_LOAD_EXTENSION)
if(MSVC)
  target_compile_options(vs_sqlite3 PRIVATE /W0)
endif()

add_library(vs_json INTERFACE)
target_include_directories(vs_json SYSTEM INTERFACE "${TP}/nlohmann/include")

add_library(vs_crow INTERFACE)
target_include_directories(vs_crow SYSTEM INTERFACE "${TP}/crow/include" "${TP}/asio/asio/include")
target_compile_definitions(vs_crow INTERFACE ASIO_STANDALONE _WIN32_WINNT=0x0A00 NOMINMAX WIN32_LEAN_AND_MEAN)
if(WIN32)
  target_link_libraries(vs_crow INTERFACE ws2_32 mswsock)
endif()

# ---------------------------------------------------------------------------
# Common warning/conformance flags for VIRTUSIM's own code
# ---------------------------------------------------------------------------
add_library(vs_flags INTERFACE)
if(MSVC)
  target_compile_options(vs_flags INTERFACE /W4 /permissive- /utf-8 /EHsc /Zc:__cplusplus /external:W0 /bigobj)
else()
  target_compile_options(vs_flags INTERFACE -Wall -Wextra -Wpedantic)
endif()

# ---------------------------------------------------------------------------
# virtusim_engine: domain + deterministic simulation. Depends on NOTHING else
# (no JSON, no HTTP, no SQLite) - enforced by the link graph.
# ---------------------------------------------------------------------------
add_library(virtusim_engine STATIC
  domain/Errors.cpp
  domain/DomainStrings.cpp
  domain/HostManager.cpp
  domain/Hypervisor.cpp
  domain/WorkloadManager.cpp
  simulation/EventBus.cpp
  simulation/MemoryManager.cpp
  simulation/MigrationManager.cpp
  simulation/Scheduler.cpp
  simulation/SecurityManager.cpp
  simulation/SimulationEngine.cpp
)
target_include_directories(virtusim_engine PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}")
target_link_libraries(virtusim_engine PRIVATE vs_flags)

# ---------------------------------------------------------------------------
# virtusim_persistence: SQLite + versioned migrations embedded at build time
# ---------------------------------------------------------------------------
set(VS_MIGRATIONS_DIR "${CMAKE_SOURCE_DIR}/database/migrations")
file(GLOB VS_MIGRATION_FILES CONFIGURE_DEPENDS "${VS_MIGRATIONS_DIR}/*.sql")
set(VS_EMBEDDED_MIGRATIONS "${CMAKE_CURRENT_BINARY_DIR}/generated/EmbeddedMigrations.cpp")
add_custom_command(
  OUTPUT "${VS_EMBEDDED_MIGRATIONS}"
  COMMAND ${CMAKE_COMMAND} -DMIGRATIONS_DIR=${VS_MIGRATIONS_DIR} -DOUTPUT=${VS_EMBEDDED_MIGRATIONS}
          -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/EmbedMigrations.cmake"
  DEPENDS ${VS_MIGRATION_FILES} "${CMAKE_CURRENT_SOURCE_DIR}/cmake/EmbedMigrations.cmake"
  COMMENT "Embedding SQLite migrations"
  VERBATIM)

add_library(virtusim_persistence STATIC persistence/Database.cpp "${VS_EMBEDDED_MIGRATIONS}")
target_include_directories(virtusim_persistence PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}")
target_link_libraries(virtusim_persistence PUBLIC vs_sqlite3 PRIVATE vs_flags)

# ---------------------------------------------------------------------------
# virtusim_api: transport-independent controller + JSON wire format
# ---------------------------------------------------------------------------
add_library(virtusim_api STATIC api/Serialization.cpp api/ApiController.cpp)
target_link_libraries(virtusim_api PUBLIC virtusim_engine virtusim_persistence vs_json PRIVATE vs_flags)

# ---------------------------------------------------------------------------
# virtusim_server: Crow HTTP/WebSocket adapter + entry point
# ---------------------------------------------------------------------------
add_executable(virtusim_server app/main.cpp api/Server.cpp)
target_link_libraries(virtusim_server PRIVATE virtusim_api virtusim_persistence vs_crow vs_flags)
