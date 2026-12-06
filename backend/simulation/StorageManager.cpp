#include "simulation/StorageManager.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>

namespace virtusim {

namespace {

std::string upperCopy(std::string s) {
    for (char& ch : s) {
        ch = static_cast<char>(std::toupper(static_cast<unsigned char>(ch)));
    }
    return s;
}

}  // namespace

const char* toString(DiskProvisioningMode m) noexcept {
    switch (m) {
        case DiskProvisioningMode::Thick: return "THICK";
        case DiskProvisioningMode::Thin: return "THIN";
    }
    return "THIN";
}

DiskProvisioningMode parseDiskProvisioningMode(const std::string& s) {
    const std::string u = upperCopy(s);
    if (u == "THICK") return DiskProvisioningMode::Thick;
    if (u == "THIN") return DiskProvisioningMode::Thin;
    throw SimError(ErrorCode::InvalidArgument, "invalid provisioning mode '" + s + "' (expected THICK or THIN)");
}

const char* toString(IoBackendMode m) noexcept {
    switch (m) {
        case IoBackendMode::EmulatedIde: return "EMULATED_IDE";
        case IoBackendMode::ParavirtVirtio: return "PARAVIRT_VIRTIO";
        case IoBackendMode::PassthroughNvme: return "PASSTHROUGH_NVME";
    }
    return "PARAVIRT_VIRTIO";
}

IoBackendMode parseIoBackendMode(const std::string& s) {
    const std::string u = upperCopy(s);
    if (u == "EMULATED_IDE" || u == "IDE" || u == "EMULATED") return IoBackendMode::EmulatedIde;
    if (u == "PARAVIRT_VIRTIO" || u == "VIRTIO" || u == "VIRTIO_BLK") return IoBackendMode::ParavirtVirtio;
    if (u == "PASSTHROUGH_NVME" || u == "NVME" || u == "PASSTHROUGH" || u == "VFIO")
        return IoBackendMode::PassthroughNvme;
    throw SimError(ErrorCode::InvalidArgument,
                   "invalid IO backend mode '" + s + "' (expected EMULATED_IDE, PARAVIRT_VIRTIO, PASSTHROUGH_NVME)");
}

const char* toString(StorageFormat f) noexcept {
    switch (f) {
        case StorageFormat::Raw: return "RAW";
        case StorageFormat::Qcow2: return "QCOW2";
    }
    return "QCOW2";
}

StorageFormat parseStorageFormat(const std::string& s) {
    const std::string u = upperCopy(s);
    if (u == "RAW") return StorageFormat::Raw;
    if (u == "QCOW2") return StorageFormat::Qcow2;
    throw SimError(ErrorCode::InvalidArgument, "invalid disk format '" + s + "' (expected RAW or QCOW2)");
}

void StorageManager::reset(std::uint64_t poolCapacityGiB) {
    if (poolCapacityGiB < 16 || poolCapacityGiB > 65536)
        throw SimError(ErrorCode::InvalidArgument, "poolCapacityGiB must be in [16, 65536]");
    pool_ = StoragePool{};
    pool_.totalCapacityGiB = poolCapacityGiB;
    disks_.clear();
    snapshots_.clear();
    ioHistory_.clear();
    metrics_ = StorageMetrics{};
    nextDiskId_ = 1;
    nextSnapshotId_ = 1;
    nextIoId_ = 1;
    totalLatencyAccumUs_ = 0.0;

    // Seed 2 educational baseline disks (Virtio QCOW2 thin + Emulated baseline)
    CreateDiskRequest d1;
    d1.name = "vm1-boot-qcow2";
    d1.vmId = 1;
    d1.hostId = 1;
    d1.format = StorageFormat::Qcow2;
    d1.provisioning = DiskProvisioningMode::Thin;
    d1.ioBackend = IoBackendMode::ParavirtVirtio;
    d1.virtualSizeGiB = 120;
    d1.initialAllocatedGiB = 18;
    d1.queueDepth = 32;
    d1.iommuDmaEnabled = true;
    createDisk(d1, 0);

    CreateDiskRequest d2;
    d2.name = "vm2-legacy-ide";
    d2.vmId = 2;
    d2.hostId = 1;
    d2.format = StorageFormat::Raw;
    d2.provisioning = DiskProvisioningMode::Thick;
    d2.ioBackend = IoBackendMode::EmulatedIde;
    d2.virtualSizeGiB = 64;
    d2.initialAllocatedGiB = 64;
    d2.queueDepth = 4;
    d2.iommuDmaEnabled = false;
    createDisk(d2, 0);
}

void StorageManager::configurePool(std::uint64_t totalCapacityGiB, Tick nowTick) {
    if (totalCapacityGiB < 16 || totalCapacityGiB > 65536)
        throw SimError(ErrorCode::InvalidArgument, "totalCapacityGiB must be in [16, 65536]");
    if (totalCapacityGiB < pool_.usedPoolGiB())
        throw SimError(ErrorCode::InvalidState,
                       "cannot shrink pool below currently allocated storage (" +
                           std::to_string(pool_.usedPoolGiB()) + " GiB)");
    pool_.totalCapacityGiB = totalCapacityGiB;
    recomputePoolAndMetrics();
    emit(EventType::StorageDiskCreated, std::nullopt, std::nullopt, totalCapacityGiB,
         "Storage pool capacity reconfigured to " + std::to_string(totalCapacityGiB) + " GiB", nowTick);
}

VirtualDisk& StorageManager::findDisk(Id diskId) {
    for (VirtualDisk& d : disks_) {
        if (d.id == diskId) return d;
    }
    throw SimError(ErrorCode::NotFound, "virtual disk " + std::to_string(diskId) + " not found");
}

void StorageManager::recomputePoolAndMetrics() {
    std::uint64_t thick = 0;
    std::uint64_t thin = 0;
    std::uint64_t virt = 0;
    double iopsSum = 0.0;
    for (const VirtualDisk& d : disks_) {
        virt += d.virtualSizeGiB;
        if (d.provisioning == DiskProvisioningMode::Thick) {
            thick += d.allocatedGiB;
        } else {
            thin += d.allocatedGiB;
        }
        iopsSum += d.lastIops;
    }
    pool_.thickAllocatedGiB = thick;
    pool_.thinUsedGiB = thin;
    pool_.virtualProvisionedGiB = virt;
    pool_.overcommitRatio = pool_.totalCapacityGiB == 0
                                ? 1.0
                                : static_cast<double>(virt) / static_cast<double>(pool_.totalCapacityGiB);
    metrics_.aggregateIops = iopsSum;
    metrics_.averageLatencyUs =
        metrics_.totalIoOps == 0 ? 0.0 : totalLatencyAccumUs_ / static_cast<double>(metrics_.totalIoOps);
}

const VirtualDisk& StorageManager::createDisk(const CreateDiskRequest& req, Tick nowTick) {
    if (req.name.empty()) throw SimError(ErrorCode::InvalidArgument, "disk name must not be empty");
    if (req.vmId == 0 || req.hostId == 0)
        throw SimError(ErrorCode::InvalidArgument, "vmId and hostId must be >= 1");
    if (req.virtualSizeGiB == 0 || req.virtualSizeGiB > 65536)
        throw SimError(ErrorCode::InvalidArgument, "virtualSizeGiB must be in [1, 65536]");
    if (req.queueDepth == 0 || req.queueDepth > 256)
        throw SimError(ErrorCode::InvalidArgument, "queueDepth must be in [1, 256]");

    const std::uint64_t allocGiB = (req.provisioning == DiskProvisioningMode::Thick)
                                         ? req.virtualSizeGiB
                                         : std::min(req.virtualSizeGiB, req.initialAllocatedGiB);

    if (pool_.usedPoolGiB() + allocGiB > pool_.totalCapacityGiB) {
        throw SimError(ErrorCode::CapacityExceeded,
                       "insufficient storage pool capacity (requested " + std::to_string(allocGiB) +
                           " GiB, free " + std::to_string(pool_.freePoolGiB()) + " GiB)");
    }

    VirtualDisk d;
    d.id = nextDiskId_++;
    d.name = req.name;
    d.vmId = req.vmId;
    d.hostId = req.hostId;
    d.format = req.format;
    d.provisioning = req.provisioning;
    d.ioBackend = req.ioBackend;
    d.virtualSizeGiB = req.virtualSizeGiB;
    d.allocatedGiB = allocGiB;
    d.queueDepth = req.queueDepth;
    d.iommuDmaEnabled = req.iommuDmaEnabled;
    disks_.push_back(d);

    recomputePoolAndMetrics();
    checkInvariants();

    emit(EventType::StorageDiskCreated, d.hostId, d.vmId, d.id,
         "Created " + std::string(toString(d.provisioning)) + " " + std::string(toString(d.format)) +
             " disk '" + d.name + "' (" + std::to_string(d.virtualSizeGiB) + " GiB virtual, " +
             std::to_string(d.allocatedGiB) + " GiB allocated, backend=" + toString(d.ioBackend) + ")",
         nowTick);

    return disks_.back();
}

const VirtualDisk& StorageManager::updateDiskBackend(Id diskId, IoBackendMode mode, std::uint32_t queueDepth,
                                                     bool iommuDmaEnabled, Tick nowTick) {
    if (queueDepth == 0 || queueDepth > 256)
        throw SimError(ErrorCode::InvalidArgument, "queueDepth must be in [1, 256]");
    VirtualDisk& d = findDisk(diskId);
    d.ioBackend = mode;
    d.queueDepth = queueDepth;
    d.iommuDmaEnabled = iommuDmaEnabled;
    recomputePoolAndMetrics();
    emit(EventType::StorageIoProcessed, d.hostId, d.vmId, d.id,
         "Updated disk '" + d.name + "' IO backend -> " + std::string(toString(mode)) +
             " (qd=" + std::to_string(queueDepth) + ", iommu=" + (iommuDmaEnabled ? "ON" : "OFF") + ")",
         nowTick);
    return d;
}

StorageIoRecord StorageManager::submitIo(Id diskId, bool write, std::uint32_t sizeKiB, Tick nowTick,
                                         std::uint32_t batchOps,
                                         std::optional<std::uint32_t> readRatioPct,
                                         bool sequential) {
    if (sizeKiB == 0 || sizeKiB > 65536)
        throw SimError(ErrorCode::InvalidArgument, "sizeKiB must be in [1, 65536]");
    if (batchOps == 0 || batchOps > 128)
        throw SimError(ErrorCode::InvalidArgument, "batchOps must be in [1, 128]");
    if (readRatioPct && *readRatioPct > 100)
        throw SimError(ErrorCode::InvalidArgument, "readRatioPct must be in [0, 100]");

    std::uint64_t readCount = write ? 0 : batchOps;
    std::uint64_t writeCount = write ? batchOps : 0;
    if (readRatioPct) {
        if (*readRatioPct == 0) {
            readCount = 0;
            writeCount = batchOps;
        } else if (*readRatioPct == 100) {
            readCount = batchOps;
            writeCount = 0;
        } else {
            readCount = std::min<std::uint64_t>(
                batchOps,
                static_cast<std::uint64_t>(std::llround(static_cast<double>(batchOps) * (*readRatioPct / 100.0))));
            writeCount = batchOps - readCount;
        }
    }

    VirtualDisk& d = findDisk(diskId);
    bool thinExpanded = false;
    if (writeCount > 0 && d.provisioning == DiskProvisioningMode::Thin && d.allocatedGiB < d.virtualSizeGiB) {
        const std::uint64_t growthGiB = 1;
        if (pool_.usedPoolGiB() + growthGiB > pool_.totalCapacityGiB) {
            throw SimError(ErrorCode::CapacityExceeded,
                           "thin-provisioned write out-of-space on pool (" +
                               std::to_string(pool_.totalCapacityGiB) + " GiB full)");
        }
        d.allocatedGiB = std::min(d.virtualSizeGiB, d.allocatedGiB + growthGiB);
        thinExpanded = true;
    }

    double baseLatencyUs = 90.0;
    double baseIops = 32000.0;
    std::uint32_t vmExits = 1;
    std::uint32_t irqs = 1;
    std::string ioPath = "VIRTIO_VRING_DMA";

    if (d.ioBackend == IoBackendMode::EmulatedIde) {
        baseLatencyUs = 420.0 + static_cast<double>(sizeKiB) * 0.8 + (d.snapshotCount * 22.0);
        baseIops = 2200.0 + std::min<double>(1200.0, d.queueDepth * 60.0);
        vmExits = 12 * batchOps;
        irqs = 4 * batchOps;
        ioPath = "EMULATED_TRAP";
    } else if (d.ioBackend == IoBackendMode::ParavirtVirtio) {
        const double qFactor = std::min(4.0, std::max(0.5, static_cast<double>(d.queueDepth) / 16.0));
        baseLatencyUs = 78.0 + static_cast<double>(sizeKiB) * 0.15 + (d.snapshotCount * 8.0);
        baseIops = 24000.0 * qFactor;
        vmExits = 1;  // Coalesced vring kick per batch!
        irqs = d.iommuDmaEnabled ? 1 : 2;
        ioPath = "VIRTIO_VRING_DMA";
    } else {
        const double qFactor = std::min(5.0, std::max(1.0, static_cast<double>(d.queueDepth) / 16.0));
        baseLatencyUs = 24.0 + static_cast<double>(sizeKiB) * 0.04;
        baseIops = 68000.0 * qFactor;
        vmExits = 0;  // Direct IOMMU DMA bypasses hypervisor!
        irqs = 1;
        ioPath = "VFIO_IOMMU_DIRECT";
    }
    if (writeCount > 0 && d.format == StorageFormat::Qcow2) {
        const double writeFrac = static_cast<double>(writeCount) / static_cast<double>(batchOps);
        baseLatencyUs *= (1.0 + 0.12 * writeFrac);  // QCOW2 L2 metadata cluster lookup / CoW overhead
    }
    if (sequential) {
        baseLatencyUs *= 0.72;
        baseIops *= 1.25;
    }

    std::string opLabel = (readCount > 0 && writeCount > 0)
                              ? ("MIXED (" + std::to_string(readRatioPct.value_or(50)) + "%R)")
                              : (writeCount > 0 ? "WRITE" : "READ");
    if (sequential) opLabel += " SEQ";

    StorageIoRecord rec;
    rec.id = nextIoId_++;
    rec.tick = nowTick;
    rec.diskId = d.id;
    rec.vmId = d.vmId;
    rec.op = opLabel;
    rec.ioPath = ioPath;
    rec.sizeKiB = sizeKiB;
    rec.queueDepth = d.queueDepth;
    rec.interruptsGenerated = irqs;
    rec.vmExitsTriggered = vmExits;
    rec.latencyUs = std::round(baseLatencyUs * 10.0) / 10.0;
    rec.iops = std::round(baseIops);
    rec.thinExpanded = thinExpanded;

    d.readOps += readCount;
    d.writeOps += writeCount;
    metrics_.totalReadOps += readCount;
    metrics_.totalWriteOps += writeCount;
    const std::uint64_t diskTotalBefore = d.readOps + d.writeOps - batchOps;
    d.avgLatencyUs = ((d.avgLatencyUs * static_cast<double>(diskTotalBefore)) +
                      (rec.latencyUs * static_cast<double>(batchOps))) /
                     static_cast<double>(d.readOps + d.writeOps);
    d.lastIops = rec.iops;
    d.irqCount += irqs;
    d.vmExitCount += vmExits;

    metrics_.totalIoOps += batchOps;
    metrics_.totalInterrupts += irqs;
    metrics_.totalVmExitsForIo += vmExits;
    if (d.iommuDmaEnabled || d.ioBackend != IoBackendMode::EmulatedIde) {
        metrics_.totalDmaTransfers += batchOps;
    }
    totalLatencyAccumUs_ += rec.latencyUs * static_cast<double>(batchOps);

    ioHistory_.push_back(rec);
    if (ioHistory_.size() > 128) ioHistory_.erase(ioHistory_.begin());

    recomputePoolAndMetrics();
    checkInvariants();

    emit(EventType::StorageIoProcessed, d.hostId, d.vmId, d.id,
         rec.op + " " + std::to_string(sizeKiB) + " KiB on '" + d.name + "' via " + ioPath +
             " (" + std::to_string(static_cast<int>(rec.iops)) + " IOPS, " +
             std::to_string(static_cast<int>(rec.latencyUs)) + " us, vmExits=" + std::to_string(vmExits) + ")",
         nowTick);

    return rec;
}

const StorageSnapshotNode& StorageManager::createSnapshot(Id diskId, const std::string& label, Tick nowTick) {
    if (label.empty()) throw SimError(ErrorCode::InvalidArgument, "snapshot label must not be empty");
    VirtualDisk& d = findDisk(diskId);

    std::optional<Id> parentId;
    for (auto it = snapshots_.rbegin(); it != snapshots_.rend(); ++it) {
        if (it->diskId == diskId) {
            parentId = it->id;
            break;
        }
    }

    const std::uint64_t snapDelta = 1;
    if (pool_.usedPoolGiB() + snapDelta > pool_.totalCapacityGiB) {
        throw SimError(ErrorCode::CapacityExceeded,
                       "insufficient pool capacity for snapshot CoW delta");
    }
    if (d.allocatedGiB < d.virtualSizeGiB) {
        d.allocatedGiB += snapDelta;
    }
    ++d.snapshotCount;

    StorageSnapshotNode snap;
    snap.id = nextSnapshotId_++;
    snap.diskId = d.id;
    snap.parentSnapshotId = parentId;
    snap.label = label;
    snap.deltaGiB = snapDelta;
    snap.createdTick = nowTick;
    const Id snapId = snap.id;
    snapshots_.push_back(std::move(snap));

    recomputePoolAndMetrics();
    checkInvariants();

    emit(EventType::StorageSnapshotCreated, d.hostId, d.vmId, snapId,
         "Created CoW snapshot '" + label + "' on disk '" + d.name + "' (chain depth " +
             std::to_string(d.snapshotCount) + ")",
         nowTick);
    return snapshots_.back();
}

void StorageManager::reassignVmHost(Id vmId, Id newHostId, Tick nowTick) {
    for (VirtualDisk& d : disks_) {
        if (d.vmId == vmId) d.hostId = newHostId;
    }
    emit(EventType::StorageIoProcessed, newHostId, vmId, std::nullopt,
         "Re-anchored VM " + std::to_string(vmId) + " virtual block devices to Host " + std::to_string(newHostId),
         nowTick);
}

std::uint32_t StorageManager::removeVmDisks(Id vmId, Tick nowTick) {
    std::uint32_t removed = 0;
    std::vector<Id> removedDiskIds;
    disks_.erase(std::remove_if(disks_.begin(), disks_.end(),
                                [&](const VirtualDisk& d) {
                                    if (d.vmId == vmId) {
                                        removedDiskIds.push_back(d.id);
                                        ++removed;
                                        return true;
                                    }
                                    return false;
                                }),
                 disks_.end());
    snapshots_.erase(std::remove_if(snapshots_.begin(), snapshots_.end(),
                                    [&](const StorageSnapshotNode& s) {
                                        return std::find(removedDiskIds.begin(), removedDiskIds.end(), s.diskId) !=
                                               removedDiskIds.end();
                                    }),
                     snapshots_.end());
    recomputePoolAndMetrics();
    if (removed > 0) {
        emit(EventType::StorageDiskCreated, std::nullopt, vmId, removed,
             "Reclaimed " + std::to_string(removed) + " virtual disks for deleted VM " + std::to_string(vmId),
             nowTick);
    }
    return removed;
}

void StorageManager::checkInvariants() const {
    if (pool_.usedPoolGiB() > pool_.totalCapacityGiB) {
        throw SimError(ErrorCode::InvariantViolation,
                       "storage pool overcommitted beyond physical capacity");
    }
    for (const VirtualDisk& d : disks_) {
        if (d.provisioning == DiskProvisioningMode::Thick && d.allocatedGiB != d.virtualSizeGiB) {
            throw SimError(ErrorCode::InvariantViolation,
                           "thick disk '" + d.name + "' allocatedGiB != virtualSizeGiB");
        }
        if (d.allocatedGiB > d.virtualSizeGiB) {
            throw SimError(ErrorCode::InvariantViolation,
                           "disk '" + d.name + "' allocatedGiB exceeds virtualSizeGiB");
        }
    }
}

void StorageManager::emit(EventType type, std::optional<Id> hostId, std::optional<Id> vmId,
                          std::optional<std::uint64_t> value, const std::string& detail, Tick nowTick) {
    if (!eventSink_) return;
    SimEvent ev;
    ev.type = type;
    ev.tick = nowTick;
    ev.hostId = hostId;
    ev.vmId = vmId;
    ev.value = value;
    ev.detail = detail;
    eventSink_(std::move(ev));
}

}  // namespace virtusim
