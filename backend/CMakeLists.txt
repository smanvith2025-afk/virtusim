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

set(VS_CROW_INCLUDE_DIR "${CMAKE_CURRENT_BINARY_DIR}/crow_include")
file(COPY "${TP}/crow/include/" DESTINATION "${VS_CROW_INCLUDE_DIR}")
set(VS_CROW_ROUTING_H "${VS_CROW_INCLUDE_DIR}/crow/routing.h")
file(READ "${VS_CROW_ROUTING_H}" _crow_routing_src)
string(REGEX REPLACE "\r\n" "\n" _crow_routing_src "${_crow_routing_src}")
set(_crow_options_orig "            else if (req.method == HTTPMethod::Options)\n            {\n                std::string allow = \"OPTIONS, HEAD, \";")
set(_crow_options_patched "            else if (req.method == HTTPMethod::Options)\n            {\n                *found = per_methods_[static_cast<int>(method_actual)].trie.find(req.url);\n                if (found->rule_index)\n                {\n                    found->method = method_actual;\n                    return found;\n                }\n                std::string allow = \"OPTIONS, HEAD, \";")
string(FIND "${_crow_routing_src}" "${_crow_options_patched}" _crow_already_patched)
if(_crow_already_patched EQUAL -1)
  string(FIND "${_crow_routing_src}" "${_crow_options_orig}" _crow_orig_pos)
  if(_crow_orig_pos EQUAL -1)
    message(FATAL_ERROR "Failed to apply Crow OPTIONS preflight patch to ${VS_CROW_ROUTING_H}")
  endif()
  string(REPLACE "${_crow_options_orig}" "${_crow_options_patched}" _crow_routing_src "${_crow_routing_src}")
  file(WRITE "${VS_CROW_ROUTING_H}" "${_crow_routing_src}")
endif()

add_library(vs_crow INTERFACE)
target_include_directories(vs_crow SYSTEM INTERFACE "${VS_CROW_INCLUDE_DIR}" "${TP}/asio/asio/include")
target_compile_definitions(vs_crow INTERFACE ASIO_STANDALONE)
if(WIN32)
  target_compile_definitions(vs_crow INTERFACE _WIN32_WINNT=0x0A00 NOMINMAX WIN32_LEAN_AND_MEAN)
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
  simulation/NetworkManager.cpp
  simulation/PagingManager.cpp
  simulation/Scheduler.cpp
  simulation/SecurityManager.cpp
  simulation/SimulationEngine.cpp
  simulation/StorageManager.cpp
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

find_path(SODIUM_INCLUDE_DIR sodium.h)
find_library(SODIUM_LIBRARY NAMES sodium libsodium)
if(NOT SODIUM_INCLUDE_DIR OR NOT SODIUM_LIBRARY)
  message(FATAL_ERROR "libsodium is required for Argon2id password hashing and CSPRNG tokens.")
endif()

add_library(virtusim_auth STATIC
  auth/CryptoService.cpp
  auth/RateLimiter.cpp
  auth/AuthService.cpp
)
target_include_directories(virtusim_auth PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}" SYSTEM "${SODIUM_INCLUDE_DIR}")
target_link_libraries(virtusim_auth PUBLIC virtusim_persistence vs_json "${SODIUM_LIBRARY}" PRIVATE vs_flags)
target_compile_definitions(virtusim_auth PUBLIC VIRTUSIM_HAS_LIBSODIUM=1)

# ---------------------------------------------------------------------------
# virtusim_api: transport-independent controller + JSON wire format
# ---------------------------------------------------------------------------
add_library(virtusim_api STATIC api/Serialization.cpp api/ApiController.cpp api/SessionEngineRegistry.cpp)
target_link_libraries(virtusim_api PUBLIC virtusim_engine virtusim_persistence virtusim_auth vs_json PRIVATE vs_flags)

# ---------------------------------------------------------------------------
# virtusim_server: Crow HTTP/WebSocket adapter + entry point
# ---------------------------------------------------------------------------
add_executable(virtusim_server app/main.cpp api/Server.cpp)
target_link_libraries(virtusim_server PRIVATE virtusim_api virtusim_persistence vs_crow vs_flags)
