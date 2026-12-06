set(gtest_force_shared_crt ON CACHE BOOL "" FORCE)
set(INSTALL_GTEST OFF CACHE BOOL "" FORCE)
set(BUILD_GMOCK OFF CACHE BOOL "" FORCE)
add_subdirectory("${VIRTUSIM_THIRD_PARTY}/googletest" "${CMAKE_BINARY_DIR}/googletest" EXCLUDE_FROM_ALL)

add_executable(virtusim_tests
  unit/rng_clock_test.cpp
  unit/event_bus_test.cpp
  unit/resource_allocation_test.cpp
  unit/engine_tick_test.cpp
  unit/vcpu_uniqueness_test.cpp
  unit/determinism_test.cpp
  unit/persistence_test.cpp
  unit/auth_rbac_isolation_test.cpp
  unit/schedulers_test.cpp
  unit/context_switch_and_metrics_test.cpp
  unit/memory_test.cpp
  unit/migration_test.cpp
  unit/security_test.cpp
  unit/phase3_cpu_vm_sched_test.cpp
  unit/phase4_paging_memory_test.cpp
  unit/phase5_migration_storage_network_test.cpp
  integration/api_controller_test.cpp
  integration/api_step2_test.cpp
  integration/api_p6_p7_p8_test.cpp
  integration/api_all_domains_test.cpp
)
target_link_libraries(virtusim_tests PRIVATE virtusim_api virtusim_persistence vs_flags GTest::gtest_main)

include(GoogleTest)
gtest_discover_tests(virtusim_tests DISCOVERY_MODE PRE_TEST)
