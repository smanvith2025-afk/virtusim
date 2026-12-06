#pragma once
#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <vector>

#include "domain/Errors.hpp"
#include "domain/Types.hpp"
#include "simulation/Event.hpp"

namespace virtusim {

enum class DiskProvisioningMode { Thick, Thin };
const char* toString(DiskProvisioningMode m) noexcept;
DiskProvisioningMode parseDiskProvisioningMode(const std::string& s);

enum class IoBackendMode { EmulatedIde, ParavirtVirtio, PassthroughNvme };
const char* toString(IoBackendMode m) noexcept;
IoBackendMode parseIoBackendMode(const std::string& s);

enum class StorageFormat { Raw, Qcow2 };
const char* toString(StorageFormat f) noexcept;
StorageFormat parseStorageFormat(const std::string& s);

struct StoragePool {
    std::uint64_t totalCapacityGiB = 1024;
    std::uint64_t thickAllocatedGiB = 0;
    std::uint64_t thinUsedGiB = 0;
    std::uint64_t virtualProvisionedGiB = 0;
    double overcommitRatio = 1.0;

    std::uint64_t usedPoolGiB() const noexcept { return thickAllocatedGiB + thinUsedGiB; }
    std::uint64_t freePoolGiB() const noexcept {
        const std::uint64_t used = usedPoolGiB();
        return totalCapacityGiB > used ? (totalCapacityGiB - used) : 0;
    }
};

struct VirtualDisk {
    Id id = 1;
    std::string name;
    Id vmId = 1;
    Id hostId = 1;
    StorageFormat format = StorageFormat::Qcow2;
    DiskProvisioningMode provisioning = DiskProvisioningMode::Thin;
    IoBackendMode ioBackend = IoBackendMode::ParavirtVirtio;
    std::uint64_t virtualSizeGiB = 120;
    std::uint64_t allocatedGiB = 16;
    std::uint32_t queueDepth = 32;
    bool iommuDmaEnabled = true;
    std::uint32_t snapshotCount = 0;
    std::uint64_t readOps = 0;
    std::uint64_t writeOps = 0;
    double lastIops = 0.0;
    double avgLatencyUs = 0.0;
    std::uint64_t irqCount = 0;
    std::uint64_t vmExitCount = 0;
};

struct StorageSnapshotNode {
    Id id = 1;
    Id diskId = 1;
    std::optional<Id> parentSnapshotId;
    std::string label;
    std::uint64_t deltaGiB = 0;
    Tick createdTick = 0;
};

struct StorageIoRecord {
    std::uint64_t id = 0;
    Tick tick = 0;
    Id diskId = 1;
    Id vmId = 1;
    std::string op;       // "READ" | "WRITE"
    std::string ioPath;   // "EMULATED_TRAP" | "VIRTIO_VRING_DMA" | "VFIO_IOMMU_DIRECT"
    std::uint32_t sizeKiB = 4;
    std::uint32_t queueDepth = 32;
    std::uint32_t interruptsGenerated = 1;
    std::uint32_t vmExitsTriggered = 0;
    double latencyUs = 0.0;
    double iops = 0.0;
    bool thinExpanded = false;
};

struct StorageMetrics {
    std::uint64_t totalIoOps = 0;
    std::uint64_t totalReadOps = 0;
    std::uint64_t totalWriteOps = 0;
    std::uint64_t totalInterrupts = 0;
    std::uint64_t totalVmExitsForIo = 0;
    std::uint64_t totalDmaTransfers = 0;
    double aggregateIops = 0.0;
    double averageLatencyUs = 0.0;
};

struct CreateDiskRequest {
    std::string name;
    Id vmId = 1;
    Id hostId = 1;
    StorageFormat format = StorageFormat::Qcow2;
    DiskProvisioningMode provisioning = DiskProvisioningMode::Thin;
    IoBackendMode ioBackend = IoBackendMode::ParavirtVirtio;
    std::uint64_t virtualSizeGiB = 100;
    std::uint64_t initialAllocatedGiB = 16;
    std::uint32_t queueDepth = 32;
    bool iommuDmaEnabled = true;
};

/// I/O & Storage Virtualization simulator: virtual disks, thin/thick pools, CoW snapshots & Virtio queues.
class StorageManager {
public:
    using EventSink = std::function<void(SimEvent)>;

    StorageManager() { reset(); }

    void setEventSink(EventSink sink) { eventSink_ = std::move(sink); }

    void reset(std::uint64_t poolCapacityGiB = 1024);
    void configurePool(std::uint64_t totalCapacityGiB, Tick nowTick);

    const StoragePool& pool() const noexcept { return pool_; }
    const std::vector<VirtualDisk>& disks() const noexcept { return disks_; }
    const std::vector<StorageSnapshotNode>& snapshots() const noexcept { return snapshots_; }
    const std::vector<StorageIoRecord>& ioHistory() const noexcept { return ioHistory_; }
    const StorageMetrics& metrics() const noexcept { return metrics_; }

    const VirtualDisk& createDisk(const CreateDiskRequest& req, Tick nowTick);
    const VirtualDisk& updateDiskBackend(Id diskId, IoBackendMode mode, std::uint32_t queueDepth,
                                         bool iommuDmaEnabled, Tick nowTick);
    StorageIoRecord submitIo(Id diskId, bool write, std::uint32_t sizeKiB, Tick nowTick,
                             std::uint32_t batchOps = 1,
                             std::optional<std::uint32_t> readRatioPct = std::nullopt,
                             bool sequential = false);
    const StorageSnapshotNode& createSnapshot(Id diskId, const std::string& label, Tick nowTick);

    void reassignVmHost(Id vmId, Id newHostId, Tick nowTick);
    std::uint32_t removeVmDisks(Id vmId, Tick nowTick);
    void checkInvariants() const;

private:
    VirtualDisk& findDisk(Id diskId);
    void recomputePoolAndMetrics();
    void emit(EventType type, std::optional<Id> hostId, std::optional<Id> vmId,
              std::optional<std::uint64_t> value, const std::string& detail, Tick nowTick);

    StoragePool pool_{};
    std::vector<VirtualDisk> disks_;
    std::vector<StorageSnapshotNode> snapshots_;
    std::vector<StorageIoRecord> ioHistory_;
    StorageMetrics metrics_{};
    Id nextDiskId_ = 1;
    Id nextSnapshotId_ = 1;
    std::uint64_t nextIoId_ = 1;
    double totalLatencyAccumUs_ = 0.0;
    EventSink eventSink_;
};

}  // namespace virtusim
