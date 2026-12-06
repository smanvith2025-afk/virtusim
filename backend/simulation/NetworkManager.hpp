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

enum class SwitchForwardingMode { LinuxBridge, OpenVSwitch, SrIovVeb };
const char* toString(SwitchForwardingMode m) noexcept;
SwitchForwardingMode parseSwitchForwardingMode(const std::string& s);

enum class NetworkPathMode { Nat, Bridged, HostOnly };
const char* toString(NetworkPathMode m) noexcept;
NetworkPathMode parseNetworkPathMode(const std::string& s);

struct VirtualSwitch {
    Id id = 1;
    std::string name;
    Id hostId = 1;
    SwitchForwardingMode forwardingMode = SwitchForwardingMode::OpenVSwitch;
    NetworkPathMode pathMode = NetworkPathMode::Bridged;
    bool vlanIsolationEnabled = true;
    double linkBandwidthMbps = 10000.0;
    double baseLatencyUs = 0.0;
    double packetLossPct = 0.0;
    double utilizedMbps = 0.0;
    std::uint64_t packetsRouted = 0;
    std::uint64_t packetsDropped = 0;
};

struct VirtualNic {
    Id id = 1;
    std::string name;
    Id vmId = 1;
    Id hostId = 1;
    Id switchId = 1;
    std::string macAddress;
    std::uint16_t vlanId = 10;
    bool linkUp = true;
    bool srIovVf = false;
    std::uint64_t txPackets = 0;
    std::uint64_t rxPackets = 0;
    std::uint64_t droppedPackets = 0;
};

struct PacketTraceRecord {
    std::uint64_t id = 0;
    Tick tick = 0;
    Id sourceNicId = 1;
    Id destNicId = 2;
    Id sourceVmId = 1;
    Id destVmId = 2;
    Id switchId = 1;
    std::uint16_t vlanId = 10;
    std::uint32_t packetBytes = 1500;
    bool delivered = true;
    bool crossHost = false;
    std::string dropReason;
    double latencyUs = 0.0;
    double throughputMbps = 0.0;
    std::vector<std::string> hops;
};

struct NetworkMetrics {
    std::uint64_t totalPackets = 0;
    std::uint64_t deliveredPackets = 0;
    std::uint64_t droppedPackets = 0;
    double deliveryRatio = 1.0;
    double averageLatencyUs = 0.0;
    double aggregateThroughputMbps = 0.0;
};

struct CreateSwitchRequest {
    std::string name;
    Id hostId = 1;
    SwitchForwardingMode forwardingMode = SwitchForwardingMode::OpenVSwitch;
    NetworkPathMode pathMode = NetworkPathMode::Bridged;
    bool vlanIsolationEnabled = true;
    double linkBandwidthMbps = 10000.0;
    double baseLatencyUs = 0.0;
    double packetLossPct = 0.0;
};

struct AttachVnicRequest {
    std::string name;
    Id vmId = 1;
    Id hostId = 1;
    Id switchId = 1;
    std::uint16_t vlanId = 10;
    bool srIovVf = false;
};

/// Network Virtualization simulator: vSwitches, vNICs, VLAN isolation & packet trace forwarding.
class NetworkManager {
public:
    using EventSink = std::function<void(SimEvent)>;

    NetworkManager() { reset(); }

    void setEventSink(EventSink sink) { eventSink_ = std::move(sink); }

    void reset();

    const std::vector<VirtualSwitch>& switches() const noexcept { return switches_; }
    const std::vector<VirtualNic>& vnics() const noexcept { return vnics_; }
    const std::vector<PacketTraceRecord>& packetHistory() const noexcept { return packetHistory_; }
    const NetworkMetrics& metrics() const noexcept { return metrics_; }

    const VirtualSwitch& createSwitch(const CreateSwitchRequest& req, Tick nowTick);
    const VirtualSwitch& configureSwitch(Id switchId, SwitchForwardingMode fwMode, NetworkPathMode pathMode,
                                         bool vlanIsolationEnabled, double linkBandwidthMbps, Tick nowTick,
                                         double baseLatencyUs = 0.0, double packetLossPct = 0.0);
    void deleteSwitch(Id switchId);

    const VirtualNic& attachVnic(const AttachVnicRequest& req, Tick nowTick);
    const VirtualNic& updateVnic(Id nicId, Id switchId, std::uint16_t vlanId, bool linkUp, bool srIovVf, Tick nowTick);

    PacketTraceRecord sendPacket(Id sourceNicId, Id destNicId, std::uint32_t packetBytes, Tick nowTick,
                                 std::uint32_t burstCount = 1);

    void reassignVmHost(Id vmId, Id newHostId, Tick nowTick);
    std::uint32_t removeVmVnics(Id vmId, Tick nowTick);
    void checkInvariants() const;

private:
    VirtualSwitch& findSwitch(Id switchId);
    const VirtualSwitch* findSwitchConst(Id switchId) const noexcept;
    VirtualNic& findNic(Id nicId);
    void recomputeMetrics();
    void emit(EventType type, std::optional<Id> hostId, std::optional<Id> vmId,
              std::optional<std::uint64_t> value, const std::string& detail, Tick nowTick);

    std::vector<VirtualSwitch> switches_;
    std::vector<VirtualNic> vnics_;
    std::vector<PacketTraceRecord> packetHistory_;
    NetworkMetrics metrics_{};
    Id nextSwitchId_ = 1;
    Id nextNicId_ = 1;
    std::uint64_t nextPacketId_ = 1;
    double totalLatencyAccumUs_ = 0.0;
    EventSink eventSink_;
};

}  // namespace virtusim
