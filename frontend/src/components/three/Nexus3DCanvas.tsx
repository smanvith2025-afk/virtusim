import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Sparkles } from 'lucide-react';
import type { Host, PhysicalCore, Snapshot, VirtualMachine } from '../../api/types';
import { api } from '../../api/rest';
import { engineStore, useEngine } from '../../state/engineStore';
import { fmtMiB, fmtPct, topology, vcpuLabel } from '../../lib/format';
import { STATE_COLOR, coreColor, vmPaletteColor } from '../../theme/stateColors';
import { ADAPTIVE_DPR, dampVector3 } from './threeUtils';

type CameraPreset = 'iso' | 'top' | 'hostA' | 'hostB';

const CAM_POS: Record<CameraPreset, [number, number, number]> = {
  iso: [0, 6.6, 9.6],
  top: [0, 11.5, 0.01],
  hostA: [-3.5, 5.2, 6.4],
  hostB: [3.5, 5.2, 6.4],
};

function CameraRig({ preset }: { preset: CameraPreset }) {
  const transitioningRef = useRef(false);
  const prevPresetRef = useRef<CameraPreset>(preset);

  useEffect(() => {
    if (prevPresetRef.current !== preset) {
      prevPresetRef.current = preset;
      transitioningRef.current = true;
    }
  }, [preset]);

  useFrame((state, delta) => {
    if (!transitioningRef.current) return;
    const target = CAM_POS[preset];
    dampVector3(state.camera.position, target, 6.0, delta);
    state.camera.lookAt(0, 0.5, 0);
    const dx = state.camera.position.x - target[0];
    const dy = state.camera.position.y - target[1];
    const dz = state.camera.position.z - target[2];
    if (dx * dx + dy * dy + dz * dz < 0.0025) {
      transitioningRef.current = false;
    }
  });

  return null;
}

class WebGLBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function Nexus3DCanvas({
  snap,
  tall = false,
}: {
  snap: Snapshot;
  tall?: boolean;
}) {
  const selectedCoreId = useEngine((s) => s.selectedCoreId);
  const busy = useEngine((s) => s.busy);
  const [camPreset, setCamPreset] = useState<CameraPreset>('iso');

  const allCores = snap.hosts.flatMap((h) => h.cores);
  const execCount = allCores.filter((c) => c.state === 'executing').length;
  const swCount = allCores.filter((c) => c.state === 'switching').length;
  const runningVcpus = snap.vms.flatMap((v) => v.vcpus).filter((v) => v.state === 'running').length;

  return (
    <div className={`nexus-3d-stage ${tall ? 'tall' : ''}`}>
      <div className="nexus-hud-top">
        <div className="hud-pill">
          <span style={{ color: 'var(--cyan)', fontWeight: 600 }}>3D SILICON &amp; HYPERVISOR MATRIX</span>
          <span>·</span>
          <span>
            {snap.hosts.length}/{snap.config.maxHosts} Hosts
          </span>
          <span>·</span>
          <span style={{ color: execCount ? 'var(--cyan)' : undefined }}>{execCount} Exec</span>
          {swCount > 0 && (
            <>
              <span>·</span>
              <span style={{ color: 'var(--violet)' }}>{swCount} Switching</span>
            </>
          )}
          <span>·</span>
          <span>{runningVcpus} vCPUs mapped</span>
        </div>

        <div className="seg" style={{ height: 26 }}>
          {(
            [
              ['iso', 'Isometric'],
              ['top', 'Top-Down'],
              ['hostA', 'Host 1'],
              ['hostB', 'Host 2'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={camPreset === id ? 'on' : ''}
              onClick={() => setCamPreset(id)}
              style={{ padding: '0 9px', fontSize: 11 }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <WebGLBoundary
        fallback={
          <div className="empty-row" style={{ paddingTop: 140 }}>
            WebGL 3D context unavailable in this browser environment — use the 2D Silicon Floorplan below.
          </div>
        }
      >
        <Canvas
          dpr={ADAPTIVE_DPR}
          camera={{ position: CAM_POS.iso, fov: 38 }}
          gl={{ powerPreference: 'high-performance', antialias: true }}
        >
          <CameraRig preset={camPreset} />
          <color attach="background" args={['#080c14']} />
          <fog attach="fog" args={['#080c14', 15, 28]} />
          <hemisphereLight args={['#cbd5e1', '#0f172a', 0.85]} />
          <directionalLight position={[8, 14, 8]} intensity={1.35} />
          <directionalLight position={[-8, 10, 6]} intensity={0.85} color="#93c5fd" />
          <pointLight position={[-6, 7, -4]} intensity={0.55} color="#38bdf8" />
          <pointLight position={[6, 7, 4]} intensity={0.45} color="#8b5cf6" />

          <gridHelper args={[20, 20, '#1e293b', '#111827']} position={[0, -0.32, 0]} />

          {[0, 1].map((slotIdx) => {
            const host = snap.hosts[slotIdx];
            const offsetX = slotIdx === 0 ? -3.65 : 3.65;
            if (!host) {
              return <EmptyHostSlot3D key={`slot-${slotIdx}`} slotIndex={slotIdx + 1} offsetX={offsetX} />;
            }
            const hostVms = snap.vms.filter((v) => v.hostId === host.id);
            return (
              <HostPackage3D
                key={host.id}
                host={host}
                vms={hostVms}
                snap={snap}
                offsetX={offsetX}
                selectedCoreId={selectedCoreId}
                onSelectCore={(id) => engineStore.selectCore(selectedCoreId === id ? null : id)}
              />
            );
          })}

          <OrbitControls
            enableDamping
            dampingFactor={0.06}
            enablePan
            enableZoom
            enableRotate
            maxPolarAngle={Math.PI / 2.05}
            minDistance={3.5}
            maxDistance={20}
          />
        </Canvas>
      </WebGLBoundary>

      <div className="nexus-hud-bottom">
        <div className="hud-pill">
          {(['idle', 'executing', 'switching', 'overloaded'] as const).map((s) => (
            <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <i className="sw" style={{ background: coreColor(s) }} />
              {s}
            </span>
          ))}
        </div>

        {snap.hosts.length === 0 && (
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => engineStore.exec(() => api.loadPreset('default-lab', snap.config.seed))}
          >
            <Sparkles size={13} /> Provision Dual-Host 3D Laboratory
          </button>
        )}
      </div>
    </div>
  );
}

function EmptyHostSlot3D({ slotIndex, offsetX }: { slotIndex: number; offsetX: number }) {
  return (
    <group position={[offsetX, 0, 0]}>
      <mesh position={[0, -0.15, 0]}>
        <boxGeometry args={[5.8, 0.14, 4.8]} />
        <meshBasicMaterial color="#1e2c48" wireframe />
      </mesh>
      <Html position={[0, 0.3, 0]} center style={{ pointerEvents: 'none' }}>
        <div className="hud-pill faint">
          SOCKET BAY 0{slotIndex} · UNPROVISIONED
        </div>
      </Html>
    </group>
  );
}

function HostPackage3D({
  host,
  vms,
  snap,
  offsetX,
  selectedCoreId,
  onSelectCore,
}: {
  host: Host;
  vms: VirtualMachine[];
  snap: Snapshot;
  offsetX: number;
  selectedCoreId: number | null;
  onSelectCore: (id: number) => void;
}) {
  const t = topology(snap);

  // Compute 3D positions of physical cores on the die
  const corePositions = new Map<number, [number, number, number]>();
  host.cores.forEach((core, i) => {
    const row = Math.floor(i / 2);
    const col = i % 2;
    const x = col === 0 ? -1.3 : 1.3;
    const z = row === 0 ? -0.85 : 0.95;
    corePositions.set(core.id, [x, 0.2, z]);
  });

  // Compute 3D positions of VMs and their vCPUs in the upper virtualization plane
  const vcpuPositions = new Map<number, [number, number, number]>();
  vms.forEach((vm, vmIdx) => {
    const vmSpan = Math.max(1, vms.length);
    const baseVmX = (vmIdx - (vmSpan - 1) / 2) * 1.9;
    vm.vcpus.forEach((vc, vcIdx) => {
      const vcSpan = Math.max(1, vm.vcpus.length);
      const vx = baseVmX + (vcIdx - (vcSpan - 1) / 2) * 0.46;
      const vz = -0.3 + (vmIdx % 2) * 0.55;
      vcpuPositions.set(vc.id, [vx, 2.35, vz]);
    });
  });

  const ramRatio = host.ramMiB > 0 ? Math.min(1, host.allocatedRamMiB / host.ramMiB) : 0;

  return (
    <group position={[offsetX, 0, 0]}>
      {/* Outer PCB Motherboard Base */}
      <mesh position={[0, -0.2, 0]}>
        <boxGeometry args={[6.0, 0.16, 5.0]} />
        <meshStandardMaterial color="#090f1d" metalness={0.65} roughness={0.45} />
      </mesh>

      {/* Silicon Interposer Frame */}
      <mesh position={[0, -0.06, 0]}>
        <boxGeometry args={[5.4, 0.14, 4.4]} />
        <meshStandardMaterial color="#111a2e" metalness={0.55} roughness={0.4} />
      </mesh>

      {/* Glowing RAM Capacity Bar on front edge of host package */}
      <mesh position={[-2.5 + ramRatio * 2.5, 0.03, 2.28]}>
        <boxGeometry args={[Math.max(0.05, ramRatio * 5.0), 0.06, 0.08]} />
        <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={0.7} />
      </mesh>

      <Html position={[0, 0.18, -2.35]} center style={{ pointerEvents: 'none' }}>
        <div className="die-3d-tag mono">
          <strong style={{ color: 'var(--cyan)' }}>{host.name.toUpperCase()}</strong> · util {fmtPct(host.utilization ?? 0)} · RAM{' '}
          {fmtMiB(host.allocatedRamMiB)}/{fmtMiB(host.ramMiB)} · {vms.length} VM
        </div>
      </Html>

      {/* Physical Cores */}
      {host.cores.map((core) => {
        const pos = corePositions.get(core.id) ?? [0, 0.2, 0];
        return (
          <CoreBlock3D
            key={core.id}
            core={core}
            t={t}
            position={pos}
            selected={selectedCoreId === core.id}
            onSelect={() => onSelectCore(core.id)}
          />
        );
      })}

      {/* Upper Virtualization Plane: VM Clusters & vCPU Satellites */}
      {vms.map((vm, vmIdx) => {
        const vmSpan = Math.max(1, vms.length);
        const baseVmX = (vmIdx - (vmSpan - 1) / 2) * 1.9;
        const vz = -0.3 + (vmIdx % 2) * 0.55;
        const vmCol = vmPaletteColor(vm.id);
        return (
          <group key={vm.id}>
            <Html position={[baseVmX, 2.75, vz]} center style={{ pointerEvents: 'none' }}>
              <div className="vm-3d-label mono" style={{ borderColor: vmCol }}>
                <strong style={{ color: vmCol }}>{vm.name}</strong> · {vm.state}
              </div>
            </Html>
            {vm.vcpus.map((vc) => {
              const vpos = vcpuPositions.get(vc.id) ?? [baseVmX, 2.35, vz];
              const isRunning = vc.state === 'running';
              const isReady = vc.state === 'ready';
              const nodeColor = isRunning ? vmCol : isReady ? STATE_COLOR.switching : STATE_COLOR.idle;
              return (
                <group key={vc.id} position={vpos}>
                  <mesh>
                    <octahedronGeometry args={[isRunning ? 0.22 : 0.16, 1]} />
                    <meshStandardMaterial
                      color={nodeColor}
                      emissive={nodeColor}
                      emissiveIntensity={isRunning ? 0.85 : isReady ? 0.45 : 0.1}
                      metalness={0.3}
                      roughness={0.3}
                    />
                  </mesh>
                </group>
              );
            })}
          </group>
        );
      })}

      {/* 3D vCPU-to-pCPU Assignment Conduits (driven directly by core.vcpuId / switchingToVcpuId) */}
      {host.cores.map((core) => {
        const activeVcpuId = core.vcpuId ?? core.switchingToVcpuId ?? null;
        if (activeVcpuId == null) return null;
        const cPos = corePositions.get(core.id);
        const vPos = vcpuPositions.get(activeVcpuId);
        if (!cPos || !vPos) return null;
        const vcpu = t.vcpuById.get(activeVcpuId);
        const isSwitching = core.state === 'switching';
        const beamColor = isSwitching ? STATE_COLOR.switching : vmPaletteColor(vcpu?.vmId);
        const coreTopY = 0.28 + core.utilization * 0.62;
        const midX = (cPos[0] + vPos[0]) * 0.5;
        const midZ = (cPos[2] + vPos[2]) * 0.5;
        return (
          <Line
            key={`beam-${core.id}-${activeVcpuId}`}
            points={[
              [vPos[0], vPos[1] - 0.15, vPos[2]],
              [midX, 1.35, midZ],
              [cPos[0], coreTopY, cPos[2]],
            ]}
            color={beamColor}
            lineWidth={isSwitching ? 1.8 : 2.6}
            dashed={isSwitching}
            dashScale={6}
          />
        );
      })}
    </group>
  );
}

function CoreBlock3D({
  core,
  t,
  position,
  selected,
  onSelect,
}: {
  core: PhysicalCore;
  t: ReturnType<typeof topology>;
  position: [number, number, number];
  selected: boolean;
  onSelect: () => void;
}) {
  const pulseRef = useRef<THREE.Mesh>(null);
  const blockMeshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const dampedHeightRef = useRef(0.26 + core.utilization * 0.62);
  const color = coreColor(core.state);
  const targetColor = useMemo(() => new THREE.Color(color), [color]);
  const vcpu = core.vcpuId != null ? t.vcpuById.get(core.vcpuId) : undefined;
  const targetHeight = 0.26 + core.utilization * 0.62;
  const isActive = core.state === 'executing' || core.state === 'switching';
  const targetEmissive = core.state === 'executing' ? 0.5 : core.state === 'switching' ? 0.42 : 0.08;

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.1);
    dampedHeightRef.current = THREE.MathUtils.damp(dampedHeightRef.current, targetHeight, 8, dt);
    if (blockMeshRef.current) {
      blockMeshRef.current.scale.y = dampedHeightRef.current;
      blockMeshRef.current.position.y = dampedHeightRef.current / 2;
    }
    if (matRef.current) {
      matRef.current.color.lerp(targetColor, Math.min(1, dt * 10));
      matRef.current.emissive.lerp(targetColor, Math.min(1, dt * 10));
      matRef.current.emissiveIntensity = THREE.MathUtils.damp(
        matRef.current.emissiveIntensity,
        targetEmissive,
        8,
        dt,
      );
    }
    if (pulseRef.current && isActive) {
      const s = 1 + Math.sin(clock.getElapsedTime() * 4.5) * 0.06;
      pulseRef.current.scale.set(s, 1, s);
    }
  });

  return (
    <group position={position}>
      {/* Core Socket Pad */}
      <mesh position={[0, -0.02, 0]}>
        <boxGeometry args={[2.1, 0.06, 1.6]} />
        <meshStandardMaterial color="#18233c" metalness={0.5} roughness={0.5} />
      </mesh>

      {/* 3D Core Silicon Block (smoothly damped height & color) */}
      <mesh
        ref={blockMeshRef}
        position={[0, targetHeight / 2, 0]}
        scale={[1, targetHeight, 1]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <boxGeometry args={[1.9, 1, 1.4]} />
        <meshStandardMaterial
          ref={matRef}
          color={color}
          emissive={color}
          emissiveIntensity={targetEmissive}
          metalness={0.4}
          roughness={0.35}
        />
      </mesh>

      {/* Active Execution / Switching Pulse Frame */}
      {isActive && (
        <mesh ref={pulseRef} position={[0, 0.03, 0]}>
          <boxGeometry args={[2.06, 0.03, 1.56]} />
          <meshBasicMaterial color={color} wireframe />
        </mesh>
      )}

      {/* Selected Core Highlight Frame */}
      {selected && (
        <mesh position={[0, targetHeight / 2, 0]}>
          <boxGeometry args={[2.12, targetHeight + 0.08, 1.62]} />
          <meshBasicMaterial color="#22d3ee" wireframe />
        </mesh>
      )}

      <Html position={[0, targetHeight + 0.24, 0]} center>
        <div className="core-3d-label mono" onClick={onSelect}>
          <div>
            <strong>CORE {core.index}</strong> · <span style={{ color }}>{core.state.toUpperCase()}</span>
          </div>
          <div className="faint">
            {core.state === 'switching'
              ? `⇄ ${vcpuLabel(t, core.switchingToVcpuId)}`
              : vcpu
              ? vcpuLabel(t, vcpu.id)
              : `${(core.utilization * 100).toFixed(0)}% util`}
          </div>
        </div>
      </Html>
    </group>
  );
}
