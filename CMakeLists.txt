cmake_minimum_required(VERSION 3.20)
project(VIRTUSIM VERSION 0.2.0 LANGUAGES C CXX)

# VIRTUSIM - Virtualization Intelligence and Resource Simulation System.
# A pure, deterministic simulation. No hardware virtualization extensions are used.

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(VIRTUSIM_BUILD_TESTS "Build GoogleTest suites" ON)

set(VIRTUSIM_THIRD_PARTY "${CMAKE_SOURCE_DIR}/backend/third_party" CACHE PATH "Pinned third-party sources (scripts/fetch-deps.ps1)")
if(NOT EXISTS "${VIRTUSIM_THIRD_PARTY}/crow/include/crow.h")
  message(FATAL_ERROR "Third-party sources missing. Run: powershell -File scripts/fetch-deps.ps1")
endif()

add_subdirectory(backend)

if(VIRTUSIM_BUILD_TESTS)
  enable_testing()
  add_subdirectory(tests)
endif()
