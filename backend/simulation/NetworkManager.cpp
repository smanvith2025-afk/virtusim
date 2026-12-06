#include "simulation/NetworkManager.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <iomanip>
#include <sstream>

namespace virtusim {

namespace {

std::string upperCopy(std::string s) {
    for (char& ch : s) {
        ch = static_cast<char>(std::toupper(static_cast<unsigned char>(ch)));
    }
    return s;
}

std::string makeMacAddress(Id nicId, Id vmId) {
    std::ostringstream oss;
    oss << "52:54:00:" << std::hex << std::uppercase << std::setw(2) << std::setfill('0') << (vmId & 0xFF) << ":"
        << std::setw(2) << std::setfill('0') << ((nicId >> 8) & 0xFF) << ":"
        << std::setw(2) << std::setfill('0') << (nicId & 0xFF);
    return oss.str();
}

}  // namespace

const char* toString(SwitchForwardingMode m) noexcept {
    switch (m) {
        case SwitchForwardingMode::LinuxBridge: return "LINUX_BRIDGE";
        case SwitchForwardingMode::OpenVSwitch: return "OPENVSWITCH";
        case SwitchForwardingMode::SrIovVeb: return "SRIOV_VEB";
    }
    return "OPENVSWITCH";
}

SwitchForwardingMode parseSwitchForwardingMode(const std::string& s) {
    const std::string u = upperCopy(s);
    if (u == "LINUX_BRIDGE" || u == "BRIDGE") return SwitchForwardingMode::LinuxBridge;
    if (u == "OPENVSWITCH" || u == "OVS") return SwitchForwardingMode::OpenVSwitch;
    if (u == "SRIOV_VEB" || u == "SRIOV" || u == "VEB") return SwitchForwardingMode::SrIovVeb;
    throw SimError(ErrorCode::InvalidArgument,
                   "invalid switch forwarding mode '" + s + "' (expected LINUX_BRIDGE, OPENVSWITCH, SRIOV_VEB)");
}

const char* toString(NetworkPathMode m) noexcept {
    switch (m) {
        case NetworkPathMode::Nat: return "NAT";
        case NetworkPathMode::Bridged: return "BRIDGED";
        case NetworkPathMode::HostOnly: return "HOST_ONLY";
    }
    return "BRIDGED";
}

NetworkPathMode parseNetworkPathMode(const std::string& s) {
    const std::string u = upperCopy(s);
    if (u == "NAT") return NetworkPathMode::Nat;
    if (u == "BRIDGED") return NetworkPathMode::Bridged;
    if (u == "HOST_ONLY" || u == "HOSTONLY") return NetworkPathMode::HostOnly;
    throw SimError(ErrorCode::InvalidArgument,
                   "invalid network path mode '" + s + "' (expected NAT, BRIDGED, HOST_ONLY)");
}

void NetworkManager::reset() {
    switches_.clear();
    vnics_.clear();
    packetHistory_.clear();
    metrics_ = NetworkMetrics{};
    nextSwitchId_ = 1;
    nextNicId_ = 1;
    nextPacketId_ = 1;
    totalLatencyAccumUs_ = 0.0;

    // Seed educational default topology: 2 vSwitches + 3 vNICs (same-VLAN & isolated VLAN example)
    CreateSwitchRequest s1;
    s1.name = "ovs-br0-prod";
    s1.hostId = 1;
    s1.forwardingMode = SwitchForwardingMode::OpenVSwitch;
    s1.pathMode = NetworkPathMode::Bridged;
    s1.vlanIsolationEnabled = true;
    s1.linkBandwidthMbps = 10000.0;
    createSwitch(s1, 0);

    CreateSwitchRequest s2;
    s2.name = "nat-br1-edge";
    s2.hostId = 2;
    s2.forwardingMode = SwitchForwardingMode::LinuxBridge;
    s2.pathMode = NetworkPathMode::Nat;
    s2.vlanIsolationEnabled = true;
    s2.linkBandwidthMbps = 2500.0;
    createSwitch(s2, 0);

    AttachVnicRequest n1{"vnet1-eth0", 1, 1, 1, 10, false};
    attachVnic(n1, 0);

    AttachVnicRequest n2{"vnet2-eth0", 2, 1, 1, 10, false};
    attachVnic(n2, 0);

    AttachVnicRequest n3{"vnet2-iso20", 2, 1, 1, 20, false};
    attachVnic(n3, 0);
}

VirtualSwitch& NetworkManager::findSwitch(Id switchId) {
    for (VirtualSwitch& sw : switches_) {
        if (sw.id == switchId) return sw;
    }
    throw SimError(ErrorCode::NotFound, "virtual switch " + std::to_string(switchId) + " not found");
}

const VirtualSwitch* NetworkManager::findSwitchConst(Id switchId) const noexcept {
    for (const VirtualSwitch& sw : switches_) {
        if (sw.id == switchId) return &sw;
    }
    return nullptr;
}

VirtualNic& NetworkManager::findNic(Id nicId) {
    for (VirtualNic& nic : vnics_) {
        if (nic.id == nicId) return nic;
    }
    throw SimError(ErrorCode::NotFound, "virtual NIC " + std::to_string(nicId) + " not found");
}

void NetworkManager::recomputeMetrics() {
    metrics_.deliveryRatio =
        metrics_.totalPackets == 0
            ? 1.0
            : static_cast<double>(metrics_.deliveredPackets) / static_cast<double>(metrics_.totalPackets);
    metrics_.averageLatencyUs =
        metrics_.totalPackets == 0 ? 0.0 : totalLatencyAccumUs_ / static_cast<double>(metrics_.totalPackets);
    double sumMbps = 0.0;
    for (const VirtualSwitch& sw : switches_) sumMbps += sw.utilizedMbps;
    metrics_.aggregateThroughputMbps = sumMbps;
}

const VirtualSwitch& NetworkManager::createSwitch(const CreateSwitchRequest& req, Tick nowTick) {
    if (req.name.empty()) throw SimError(ErrorCode::InvalidArgument, "switch name must not be empty");
    if (req.hostId == 0) throw SimError(ErrorCode::InvalidArgument, "hostId must be >= 1");
    if (req.linkBandwidthMbps <= 0.0 || req.linkBandwidthMbps > 400000.0)
        throw SimError(ErrorCode::InvalidArgument, "linkBandwidthMbps must be in (0, 400000]");
    if (req.baseLatencyUs < 0.0 || req.baseLatencyUs > 50000.0)
        throw SimError(ErrorCode::InvalidArgument, "baseLatencyUs must be in [0, 50000]");
    if (req.packetLossPct < 0.0 || req.packetLossPct > 100.0)
        throw SimError(ErrorCode::InvalidArgument, "packetLossPct must be in [0, 100]");

    VirtualSwitch sw;
    sw.id = nextSwitchId_++;
    sw.name = req.name;
    sw.hostId = req.hostId;
    sw.forwardingMode = req.forwardingMode;
    sw.pathMode = req.pathMode;
    sw.vlanIsolationEnabled = req.vlanIsolationEnabled;
    sw.linkBandwidthMbps = req.linkBandwidthMbps;
    sw.baseLatencyUs = req.baseLatencyUs;
    sw.packetLossPct = req.packetLossPct;
    switches_.push_back(sw);
    checkInvariants();

    emit(EventType::VirtualSwitchCreated, sw.hostId, std::nullopt, sw.id,
         "Created vSwitch '" + sw.name + "' (" + toString(sw.forwardingMode) + ", " +
             toString(sw.pathMode) + ", " + std::to_string(static_cast<int>(sw.linkBandwidthMbps)) + " Mbps)",
         nowTick);
    return switches_.back();
}

const VirtualSwitch& NetworkManager::configureSwitch(Id switchId, SwitchForwardingMode fwMode,
                                                     NetworkPathMode pathMode, bool vlanIsolationEnabled,
                                                     double linkBandwidthMbps, Tick nowTick,
                                                     double baseLatencyUs, double packetLossPct) {
    if (linkBandwidthMbps <= 0.0 || linkBandwidthMbps > 400000.0)
        throw SimError(ErrorCode::InvalidArgument, "linkBandwidthMbps must be in (0, 400000]");
    if (baseLatencyUs < 0.0 || baseLatencyUs > 50000.0)
        throw SimError(ErrorCode::InvalidArgument, "baseLatencyUs must be in [0, 50000]");
    if (packetLossPct < 0.0 || packetLossPct > 100.0)
        throw SimError(ErrorCode::InvalidArgument, "packetLossPct must be in [0, 100]");
    VirtualSwitch& sw = findSwitch(switchId);
    sw.forwardingMode = fwMode;
    sw.pathMode = pathMode;
    sw.vlanIsolationEnabled = vlanIsolationEnabled;
    sw.linkBandwidthMbps = linkBandwidthMbps;
    sw.baseLatencyUs = baseLatencyUs;
    sw.packetLossPct = packetLossPct;
    checkInvariants();

    emit(EventType::VirtualSwitchCreated, sw.hostId, std::nullopt, sw.id,
         "Configured vSwitch '" + sw.name + "' -> " + toString(fwMode) + "/" + toString(pathMode) +
             " (VLAN iso=" + (vlanIsolationEnabled ? "ON" : "OFF") +
             ", latency=" + std::to_string(static_cast<int>(baseLatencyUs)) +
             " us, loss=" + std::to_string(static_cast<int>(packetLossPct)) + "%)",
         nowTick);
    return sw;
}

void NetworkManager::deleteSwitch(Id switchId) {
    findSwitch(switchId);
    for (const VirtualNic& nic : vnics_) {
        if (nic.switchId == switchId) {
            throw SimError(ErrorCode::InvalidState,
                           "cannot delete vSwitch " + std::to_string(switchId) + " while vNIC '" + nic.name +
                               "' is still attached");
        }
    }
    switches_.erase(std::remove_if(switches_.begin(), switches_.end(),
                                   [switchId](const VirtualSwitch& sw) { return sw.id == switchId; }),
                    switches_.end());
    recomputeMetrics();
}

const VirtualNic& NetworkManager::attachVnic(const AttachVnicRequest& req, Tick nowTick) {
    if (req.name.empty()) throw SimError(ErrorCode::InvalidArgument, "vNIC name must not be empty");
    if (req.vmId == 0 || req.hostId == 0)
        throw SimError(ErrorCode::InvalidArgument, "vmId and hostId must be >= 1");
    if (req.vlanId == 0 || req.vlanId > 4094)
        throw SimError(ErrorCode::InvalidArgument, "vlanId must be in [1, 4094]");

    // Invariant: switchId must reference a valid existing VirtualSwitch
    const VirtualSwitch& sw = findSwitch(req.switchId);

    VirtualNic nic;
    nic.id = nextNicId_++;
    nic.name = req.name;
    nic.vmId = req.vmId;
    nic.hostId = req.hostId;
    nic.switchId = sw.id;
    nic.macAddress = makeMacAddress(nic.id, nic.vmId);
    nic.vlanId = req.vlanId;
    nic.linkUp = true;
    nic.srIovVf = req.srIovVf;
    vnics_.push_back(nic);
    checkInvariants();

    emit(EventType::VirtualSwitchCreated, nic.hostId, nic.vmId, nic.id,
         "Attached vNIC '" + nic.name + "' (" + nic.macAddress + ", VLAN " + std::to_string(nic.vlanId) +
             ") to vSwitch '" + sw.name + "'",
         nowTick);
    return vnics_.back();
}

const VirtualNic& NetworkManager::updateVnic(Id nicId, Id switchId, std::uint16_t vlanId, bool linkUp,
                                             bool srIovVf, Tick nowTick) {
    if (vlanId == 0 || vlanId > 4094)
        throw SimError(ErrorCode::InvalidArgument, "vlanId must be in [1, 4094]");
    findSwitch(switchId);  // Enforce valid vSwitch invariant
    VirtualNic& nic = findNic(nicId);
    nic.switchId = switchId;
    nic.vlanId = vlanId;
    nic.linkUp = linkUp;
    nic.srIovVf = srIovVf;
    checkInvariants();
    emit(EventType::PacketRouted, nic.hostId, nic.vmId, nic.id,
         "Updated vNIC '" + nic.name + "' -> switch #" + std::to_string(switchId) + ", VLAN " +
             std::to_string(vlanId) + ", link=" + (linkUp ? "UP" : "DOWN"),
         nowTick);
    return nic;
}

PacketTraceRecord NetworkManager::sendPacket(Id sourceNicId, Id destNicId, std::uint32_t packetBytes,
                                             Tick nowTick, std::uint32_t burstCount) {
    if (packetBytes < 64 || packetBytes > 9000)
        throw SimError(ErrorCode::InvalidArgument, "packetBytes must be in [64, 9000] (Ethernet/Jumbo)");
    if (burstCount == 0 || burstCount > 256)
        throw SimError(ErrorCode::InvalidArgument, "burstCount must be in [1, 256]");

    VirtualNic& src = findNic(sourceNicId);
    VirtualNic& dst = findNic(destNicId);
    VirtualSwitch& srcSw = findSwitch(src.switchId);
    const VirtualSwitch& dstSw = findSwitch(dst.switchId);

    PacketTraceRecord rec;
    rec.id = nextPacketId_++;
    rec.tick = nowTick;
    rec.sourceNicId = src.id;
    rec.destNicId = dst.id;
    rec.sourceVmId = src.vmId;
    rec.destVmId = dst.vmId;
    rec.switchId = srcSw.id;
    rec.vlanId = src.vlanId;
    rec.packetBytes = packetBytes;
    rec.crossHost = (src.hostId != dst.hostId);

    rec.hops.push_back("VM " + std::to_string(src.vmId) + " [" + src.name + " VLAN " + std::to_string(src.vlanId) +
                       "]");
    rec.hops.push_back(srcSw.name + " (" + std::string(toString(srcSw.forwardingMode)) + ")");
    if (dstSw.id != srcSw.id) {
        rec.hops.push_back("VXLAN/Trunk -> " + dstSw.name);
    }
    rec.hops.push_back("VM " + std::to_string(dst.vmId) + " [" + dst.name + " VLAN " + std::to_string(dst.vlanId) +
                       "]");

    // Check drop conditions deterministically
    if (!src.linkUp || !dst.linkUp) {
        rec.delivered = false;
        rec.dropReason = "LINK_DOWN";
    } else if ((srcSw.pathMode == NetworkPathMode::HostOnly || dstSw.pathMode == NetworkPathMode::HostOnly) &&
               rec.crossHost) {
        rec.delivered = false;
        rec.dropReason = "HOST_ONLY_ISOLATION";
    } else if ((srcSw.vlanIsolationEnabled || dstSw.vlanIsolationEnabled) && src.vlanId != dst.vlanId) {
        rec.delivered = false;
        rec.dropReason = "VLAN_ISOLATION_MISMATCH";
    } else if (dstSw.id != srcSw.id &&
               (srcSw.pathMode == NetworkPathMode::HostOnly || dstSw.pathMode == NetworkPathMode::HostOnly)) {
        rec.delivered = false;
        rec.dropReason = "CROSS_SWITCH_NO_UPLINK";
    }

    double baseUs = 18.0;
    if (srcSw.forwardingMode == SwitchForwardingMode::SrIovVeb || (src.srIovVf && dst.srIovVf)) {
        baseUs = 5.5;
    } else if (srcSw.forwardingMode == SwitchForwardingMode::OpenVSwitch) {
        baseUs = 12.0;
    } else {
        baseUs = 24.0;
    }
    if (srcSw.pathMode == NetworkPathMode::Nat) baseUs += 14.0;
    if (rec.crossHost) baseUs += 38.0;
    baseUs += srcSw.baseLatencyUs + (dstSw.id != srcSw.id ? dstSw.baseLatencyUs : 0.0);

    std::uint32_t deliveredBurst = rec.delivered ? burstCount : 0;
    std::uint32_t droppedBurst = rec.delivered ? 0 : burstCount;
    if (rec.delivered) {
        const double effLossPct = std::max(srcSw.packetLossPct, dstSw.id != srcSw.id ? dstSw.packetLossPct : 0.0);
        if (effLossPct >= 100.0) {
            droppedBurst = burstCount;
            deliveredBurst = 0;
        } else if (effLossPct > 0.0) {
            const std::uint64_t offset = (rec.id - 1) * static_cast<std::uint64_t>(burstCount);
            const std::uint64_t prev = static_cast<std::uint64_t>(std::floor(static_cast<double>(offset) * effLossPct / 100.0));
            const std::uint64_t curr =
                static_cast<std::uint64_t>(std::floor(static_cast<double>(offset + burstCount) * effLossPct / 100.0));
            droppedBurst = static_cast<std::uint32_t>(std::min<std::uint64_t>(burstCount, curr > prev ? curr - prev : 0));
            deliveredBurst = burstCount - droppedBurst;
        }
        if (deliveredBurst == 0) {
            rec.delivered = false;
            rec.dropReason = "SIMULATED_PACKET_LOSS";
        } else if (droppedBurst > 0) {
            rec.dropReason = "PARTIAL_PACKET_LOSS (" + std::to_string(droppedBurst) + "/" + std::to_string(burstCount) + ")";
        }
    }

    rec.latencyUs = std::round((baseUs + static_cast<double>(packetBytes) / 1500.0) * 10.0) / 10.0;
    const double effMbps =
        deliveredBurst > 0
            ? std::min(srcSw.linkBandwidthMbps,
                       static_cast<double>(packetBytes * 8ULL * deliveredBurst) / std::max(1.0, rec.latencyUs))
            : 0.0;
    rec.throughputMbps = std::round(effMbps * 10.0) / 10.0;

    src.txPackets += burstCount;
    if (deliveredBurst > 0) {
        dst.rxPackets += deliveredBurst;
        srcSw.packetsRouted += deliveredBurst;
        srcSw.utilizedMbps = std::min(srcSw.linkBandwidthMbps, rec.throughputMbps);
        metrics_.deliveredPackets += deliveredBurst;
        emit(EventType::PacketRouted, src.hostId, src.vmId, rec.id,
             "Delivered " + std::to_string(deliveredBurst) + "/" + std::to_string(burstCount) + "x " +
                 std::to_string(packetBytes) + "B packet: " + src.name + " -> " + dst.name + " (" +
                 std::to_string(static_cast<int>(rec.latencyUs)) + " us)",
             nowTick);
    }
    if (droppedBurst > 0) {
        src.droppedPackets += droppedBurst;
        srcSw.packetsDropped += droppedBurst;
        metrics_.droppedPackets += droppedBurst;
        emit(EventType::PacketDropped, src.hostId, src.vmId, rec.id,
             "Dropped " + std::to_string(droppedBurst) + "x packet " + src.name + " -> " + dst.name + ": " +
                 rec.dropReason,
             nowTick);
    }
    metrics_.totalPackets += burstCount;
    totalLatencyAccumUs_ += rec.latencyUs * static_cast<double>(burstCount);

    packetHistory_.push_back(rec);
    if (packetHistory_.size() > 128) packetHistory_.erase(packetHistory_.begin());

    recomputeMetrics();
    checkInvariants();
    return rec;
}

void NetworkManager::reassignVmHost(Id vmId, Id newHostId, Tick nowTick) {
    for (VirtualNic& nic : vnics_) {
        if (nic.vmId == vmId) nic.hostId = newHostId;
    }
    emit(EventType::PacketRouted, newHostId, vmId, std::nullopt,
         "Re-anchored VM " + std::to_string(vmId) + " vNICs onto Host " + std::to_string(newHostId), nowTick);
}

std::uint32_t NetworkManager::removeVmVnics(Id vmId, Tick nowTick) {
    std::uint32_t removed = 0;
    vnics_.erase(std::remove_if(vnics_.begin(), vnics_.end(),
                                [&](const VirtualNic& n) {
                                    if (n.vmId == vmId) {
                                        ++removed;
                                        return true;
                                    }
                                    return false;
                                }),
                 vnics_.end());
    recomputeMetrics();
    if (removed > 0) {
        emit(EventType::VirtualSwitchCreated, std::nullopt, vmId, removed,
             "Detached " + std::to_string(removed) + " vNICs for deleted VM " + std::to_string(vmId), nowTick);
    }
    return removed;
}

void NetworkManager::checkInvariants() const {
    for (const VirtualNic& nic : vnics_) {
        if (!findSwitchConst(nic.switchId)) {
            throw SimError(ErrorCode::InvariantViolation,
                           "vNIC '" + nic.name + "' references non-existent vSwitch #" +
                               std::to_string(nic.switchId));
        }
    }
}

void NetworkManager::emit(EventType type, std::optional<Id> hostId, std::optional<Id> vmId,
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
