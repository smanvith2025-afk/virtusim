#pragma once
// JSON wire format for VIRTUSIM. The engine never depends on this file.
// Schemas are documented in docs/API.md and mirrored in frontend/src/api/types.ts.
#include <nlohmann/json.hpp>

#include "persistence/Database.hpp"
#include "simulation/SimulationEngine.hpp"

namespace virtusim::api {

inline constexpr int kProtocolVersion = 1;

nlohmann::json toJson(const PhysicalCore& core);
nlohmann::json toJson(const Host& host);
nlohmann::json toJson(const VirtualCpu& vcpu);
nlohmann::json toJson(const VirtualMachine& vm, const Hypervisor& hv);
nlohmann::json toJson(const Workload& w, const SchedulerConfig* schedCfg = nullptr);
nlohmann::json toJson(const SimEvent& e);
nlohmann::json toJson(const SchedulerConfig& cfg);
nlohmann::json toJson(const ContextSwitchRecord& cs);
nlohmann::json toJson(const CoreTimelineSegment& seg);
nlohmann::json toJson(const SimulationMetrics& m);
nlohmann::json toJson(const persistence::ExperimentRecord& r, bool includeState = false);
nlohmann::json modulesJson();

// ---- P6 Memory Virtualization JSON -----------------------------------------
nlohmann::json toJson(const MemoryConfig& cfg);
nlohmann::json toJson(const MemoryMetrics& m);
nlohmann::json toJson(const TranslationResult& tr);
nlohmann::json toJson(const MemoryExperimentReport& rep);
nlohmann::json memoryStateJson(const MemoryManager& mem);

// ---- Phase 4 Paging & Frame Management JSON -------------------------------
nlohmann::json toJson(const PagingConfig& cfg);
nlohmann::json toJson(const PagingMetrics& m);
nlohmann::json toJson(const PagingStepRecord& step);
nlohmann::json toJson(const PagingComparisonReport& rep);
nlohmann::json pagingStateJson(const PagingManager& paging);

// ---- P7 VM Migration JSON --------------------------------------------------
nlohmann::json toJson(const MigrationConfig& cfg);
nlohmann::json toJson(const MigrationMetrics& m);
nlohmann::json toJson(const MigrationSession& s);
nlohmann::json toJson(const MigrationCandidateScore& c);
nlohmann::json migrationStateJson(const MigrationManager& mig);

// ---- Phase 5 Storage & Network Virtualization JSON --------------------------
nlohmann::json storageStateJson(const StorageManager& storage);
nlohmann::json toJson(const StorageIoRecord& rec);
nlohmann::json networkStateJson(const NetworkManager& network);
nlohmann::json toJson(const PacketTraceRecord& rec);

// ---- P8 Virtualization Security JSON ---------------------------------------
nlohmann::json toJson(const SecurityPolicy& p);
nlohmann::json toJson(const ResourceQuota& q);
nlohmann::json toJson(const IsolationBoundary& b);
nlohmann::json toJson(const SecurityEvent& ev);
nlohmann::json toJson(const SecurityMetrics& m);
nlohmann::json toJson(const SecurityExperimentReport& rep);
nlohmann::json securityStateJson(const SecurityManager& sec);

/// Complete, self-consistent engine snapshot. The frontend's state is ALWAYS the latest snapshot.
nlohmann::json snapshotJson(const SimulationEngine& engine);

std::string digestHex(std::uint64_t digest);

}  // namespace virtusim::api
