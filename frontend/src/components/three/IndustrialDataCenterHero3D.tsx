import { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Html } from './threeUtils';
import { useEngine } from '../../state/engineStore';

/** Industrial 42U Server Rack Cabinet with visible brushed-steel framing,
 *  anodized blade bezels, rack handles, and restrained status indicators. */
function ServerRackCabinet({
  position,
  rotationY = 0,
  label,
  activeSlots,
}: {
  position: [number, number, number];
  rotationY?: number;
  label: string;
  activeSlots: number;
}) {
  const blades = Array.from({ length: 8 }, (_, i) => i);
  const rackW = 0.88;
  const rackH = 2.05;
  const rackD = 0.72;

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Main gunmetal steel cabinet body */}
      <mesh position={[0, rackH / 2, 0]}>
        <boxGeometry args={[rackW, rackH, rackD]} />
        <meshStandardMaterial color="#1e293b" metalness={0.38} roughness={0.42} />
      </mesh>

      {/* Crisp structural wireframe edge highlight */}
      <lineSegments position={[0, rackH / 2, 0]}>
        <edgesGeometry args={[new THREE.BoxGeometry(rackW + 0.005, rackH + 0.005, rackD + 0.005)]} />
        <lineBasicMaterial color="#475569" />
      </lineSegments>

      {/* 4 Brushed-steel vertical corner columns */}
      {[-rackW / 2 + 0.03, rackW / 2 - 0.03].map((x) =>
        [-rackD / 2 + 0.03, rackD / 2 - 0.03].map((z) => (
          <mesh key={`${x}-${z}`} position={[x, rackH / 2, z]}>
            <boxGeometry args={[0.055, rackH + 0.02, 0.055]} />
            <meshStandardMaterial color="#334155" metalness={0.45} roughness={0.32} />
          </mesh>
        )),
      )}

      {/* Top & bottom heavy steel plinths */}
      <mesh position={[0, rackH + 0.02, 0]}>
        <boxGeometry args={[rackW + 0.04, 0.045, rackD + 0.04]} />
        <meshStandardMaterial color="#334155" metalness={0.45} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.01, 0]}>
        <boxGeometry args={[rackW + 0.06, 0.045, rackD + 0.06]} />
        <meshStandardMaterial color="#283548" metalness={0.45} roughness={0.38} />
      </mesh>

      {/* 8 Server Blade Chassis Bays on Front Face */}
      {blades.map((idx) => {
        const y = 0.18 + idx * 0.23;
        const isActive = idx < activeSlots;
        return (
          <group key={idx} position={[0, y, rackD / 2 + 0.01]}>
            {/* Anodized steel blade faceplate */}
            <mesh>
              <boxGeometry args={[rackW - 0.12, 0.18, 0.025]} />
              <meshStandardMaterial color="#263346" metalness={0.4} roughness={0.38} />
            </mesh>
            <lineSegments>
              <edgesGeometry args={[new THREE.BoxGeometry(rackW - 0.118, 0.182, 0.026)]} />
              <lineBasicMaterial color="#3b4d6b" />
            </lineSegments>

            {/* Dark perforated intake grille */}
            <mesh position={[-0.06, 0, 0.014]}>
              <boxGeometry args={[0.46, 0.1, 0.008]} />
              <meshStandardMaterial color="#0f172a" metalness={0.3} roughness={0.6} />
            </mesh>

            {/* Left & right silver rack-mount ejector handles */}
            <mesh position={[-rackW / 2 + 0.09, 0, 0.018]}>
              <boxGeometry args={[0.02, 0.12, 0.015]} />
              <meshStandardMaterial color="#64748b" metalness={0.5} roughness={0.3} />
            </mesh>
            <mesh position={[rackW / 2 - 0.09, 0, 0.018]}>
              <boxGeometry args={[0.02, 0.12, 0.015]} />
              <meshStandardMaterial color="#64748b" metalness={0.5} roughness={0.3} />
            </mesh>

            {/* Restrained status LED indicator */}
            <mesh position={[0.25, 0, 0.016]}>
              <boxGeometry args={[0.055, 0.026, 0.008]} />
              <meshStandardMaterial
                color={isActive ? '#38bdf8' : '#475569'}
                emissive={isActive ? '#38bdf8' : '#000000'}
                emissiveIntensity={isActive ? 0.65 : 0}
              />
            </mesh>
          </group>
        );
      })}

      {/* Small, fixed-pixel (1:1 CSS, no distanceFactor) rack identifier */}
      <Html position={[0, rackH + 0.18, 0]} center style={{ pointerEvents: 'none' }}>
        <div className="hero-3d-label muted">{label}</div>
      </Html>
    </group>
  );
}

/** Central 3-Tier Virtualization Architecture Visualization:
 *  - Bottom Tier (y = -0.82): Physical CPU Cores & Dual-Socket Silicon Substrate
 *  - Middle Tier (y = +0.06): Hypervisor & VMM Scheduler Plane
 *  - Upper Tier  (y = +0.96): 4 Layered Translucent Glass Virtual Machine Modules */
function CentralVirtualizationStack() {
  const snap = useEngine((s) => s.snapshot);
  const pulseGroupRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (pulseGroupRef.current) {
      pulseGroupRef.current.children.forEach((child, i) => {
        const phase = (t * 0.45 + i * 0.25) % 1;
        // Travel smoothly from Physical Cores (-0.70) through Hypervisor (+0.06) to VMs (+0.78)
        child.position.y = -0.7 + phase * 1.48;
      });
    }
  });

  const allCores = snap?.hosts.flatMap((h) => h.cores) ?? [];

  // 8 Physical CPU Cores arranged in 2 host sockets (4 cores per socket)
  const coreY = -0.76;
  const corePositions: [number, number, number][] = [
    // Socket 0 (Left)
    [-0.96, coreY, -0.32],
    [-0.42, coreY, -0.32],
    [-0.96, coreY, 0.32],
    [-0.42, coreY, 0.32],
    // Socket 1 (Right)
    [0.42, coreY, -0.32],
    [0.96, coreY, -0.32],
    [0.42, coreY, 0.32],
    [0.96, coreY, 0.32],
  ];

  const hypervisorY = 0.06;
  const vmY = 0.96;

  // 4 Clearly Separated Translucent Glass VM Modules above the Hypervisor
  const vmModules: {
    id: string;
    pos: [number, number, number];
    accent: string;
  }[] = [
    { id: 'VM-01', pos: [-0.66, vmY, -0.34], accent: '#38bdf8' },
    { id: 'VM-02', pos: [0.66, vmY, -0.34], accent: '#22d3ee' },
    { id: 'VM-03', pos: [-0.66, vmY, 0.34], accent: '#8b5cf6' },
    { id: 'VM-04', pos: [0.66, vmY, 0.34], accent: '#38bdf8' },
  ];

  return (
    <group>
      {/* =====================================================================
          TIER 1 (BOTTOM): PHYSICAL CPU CORES & SILICON SUBSTRATE
          ===================================================================== */}
      <group>
        {/* Brushed-steel server motherboard baseplate */}
        <mesh position={[0, -0.88, 0]}>
          <boxGeometry args={[2.65, 0.1, 1.42]} />
          <meshStandardMaterial color="#1a2436" metalness={0.42} roughness={0.38} />
        </mesh>
        <lineSegments position={[0, -0.88, 0]}>
          <edgesGeometry args={[new THREE.BoxGeometry(2.66, 0.105, 1.43)]} />
          <lineBasicMaterial color="#475569" />
        </lineSegments>

        {/* Left & Right Socket Interposer Frames */}
        {[-0.69, 0.69].map((sx, sIdx) => (
          <group key={sIdx} position={[sx, -0.81, 0]}>
            <mesh>
              <boxGeometry args={[1.12, 0.04, 1.12]} />
              <meshStandardMaterial color="#243247" metalness={0.4} roughness={0.38} />
            </mesh>
            <lineSegments>
              <edgesGeometry args={[new THREE.BoxGeometry(1.125, 0.042, 1.125)]} />
              <lineBasicMaterial color="#3b4d6b" />
            </lineSegments>
          </group>
        ))}

        {/* 8 Physical CPU Core Packages */}
        {corePositions.map((pos, idx) => {
          const liveCore = allCores[idx];
          const isExecuting = liveCore ? liveCore.state === 'executing' : idx % 2 === 0;
          const isSwitching = liveCore ? liveCore.state === 'switching' : idx === 3;
          const dieColor = isSwitching ? '#8b5cf6' : isExecuting ? '#22d3ee' : '#475569';

          return (
            <group key={idx} position={pos}>
              {/* Nickel-plated IHS Core Package */}
              <mesh>
                <boxGeometry args={[0.42, 0.1, 0.42]} />
                <meshStandardMaterial color="#2b3950" metalness={0.45} roughness={0.32} />
              </mesh>
              <lineSegments>
                <edgesGeometry args={[new THREE.BoxGeometry(0.424, 0.104, 0.424)]} />
                <lineBasicMaterial color={isExecuting ? '#38bdf8' : '#64748b'} />
              </lineSegments>
              {/* Active Silicon Die Top Pad */}
              <mesh position={[0, 0.055, 0]}>
                <boxGeometry args={[0.3, 0.02, 0.3]} />
                <meshStandardMaterial
                  color={dieColor}
                  emissive={dieColor}
                  emissiveIntensity={isExecuting || isSwitching ? 0.55 : 0.08}
                  metalness={0.35}
                  roughness={0.3}
                />
              </mesh>
            </group>
          );
        })}

        {/* Restrained, non-scaling 1:1 label for Physical CPU Tier */}
        <Html position={[0, -0.92, 0.86]} center style={{ pointerEvents: 'none' }}>
          <div className="hero-3d-label cyan">PHYSICAL SUBSTRATE · 8× CPU CORES</div>
        </Html>
      </group>

      {/* =====================================================================
          TIER 2 (MIDDLE): HYPERVISOR & VMM SCHEDULER PLANE
          ===================================================================== */}
      <group position={[0, hypervisorY, 0]}>
        {/* Translucent sapphire/steel hypervisor plane */}
        <mesh>
          <boxGeometry args={[2.5, 0.06, 1.32]} />
          <meshStandardMaterial
            color="#17253b"
            transparent
            opacity={0.86}
            metalness={0.45}
            roughness={0.28}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[new THREE.BoxGeometry(2.51, 0.064, 1.33)]} />
          <lineBasicMaterial color="#38bdf8" />
        </lineSegments>

        {/* Internal scheduler bus divider lines */}
        <Line
          points={[
            [-1.2, 0.035, 0],
            [1.2, 0.035, 0],
          ]}
          color="#38bdf8"
          lineWidth={1}
          transparent
          opacity={0.45}
        />
        <Line
          points={[
            [0, 0.035, -0.62],
            [0, 0.035, 0.62],
          ]}
          color="#38bdf8"
          lineWidth={1}
          transparent
          opacity={0.45}
        />

        {/* Central Hypervisor Scheduler Hub */}
        <mesh position={[0, 0.045, 0]}>
          <boxGeometry args={[0.62, 0.05, 0.36]} />
          <meshStandardMaterial color="#24344d" metalness={0.5} roughness={0.3} />
        </mesh>
        <lineSegments position={[0, 0.045, 0]}>
          <edgesGeometry args={[new THREE.BoxGeometry(0.625, 0.054, 0.365)]} />
          <lineBasicMaterial color="#8b5cf6" />
        </lineSegments>

        {/* Restrained, non-scaling 1:1 label for Hypervisor Tier */}
        <Html position={[0, 0, 0.82]} center style={{ pointerEvents: 'none' }}>
          <div className="hero-3d-label violet">HYPERVISOR · VMM SCHEDULER</div>
        </Html>
      </group>

      {/* =====================================================================
          TIER 3 (UPPER): 4 TRANSLUCENT GLASS VIRTUAL MACHINE MODULES
          ===================================================================== */}
      <group>
        {vmModules.map((vm, idx) => {
          const liveVm = snap?.vms[idx];
          const tagText = liveVm ? liveVm.name.toUpperCase() : vm.id;
          return (
            <group key={vm.id} position={vm.pos}>
              {/* Translucent Glass VM Container */}
              <mesh>
                <boxGeometry args={[1.04, 0.32, 0.52]} />
                <meshStandardMaterial
                  color="#1e2d44"
                  transparent
                  opacity={0.68}
                  metalness={0.35}
                  roughness={0.22}
                />
              </mesh>
              <lineSegments>
                <edgesGeometry args={[new THREE.BoxGeometry(1.045, 0.325, 0.525)]} />
                <lineBasicMaterial color={vm.accent} />
              </lineSegments>

              {/* 2 Internal vCPU Compute Blocks inside each VM */}
              <mesh position={[-0.24, -0.03, 0]}>
                <boxGeometry args={[0.32, 0.14, 0.3]} />
                <meshStandardMaterial
                  color="#2b3d59"
                  emissive={vm.accent}
                  emissiveIntensity={0.22}
                  metalness={0.4}
                  roughness={0.3}
                />
              </mesh>
              <mesh position={[0.24, -0.03, 0]}>
                <boxGeometry args={[0.32, 0.14, 0.3]} />
                <meshStandardMaterial
                  color="#2b3d59"
                  emissive={vm.accent}
                  emissiveIntensity={0.22}
                  metalness={0.4}
                  roughness={0.3}
                />
              </mesh>

              {/* Top accent bar */}
              <mesh position={[0, 0.165, 0]}>
                <boxGeometry args={[0.96, 0.015, 0.44]} />
                <meshStandardMaterial color={vm.accent} emissive={vm.accent} emissiveIntensity={0.35} />
              </mesh>

              {/* Compact 1:1 badge only on front two VMs to avoid any depth overlap */}
              {idx >= 2 && (
                <Html position={[0, 0.28, 0]} center style={{ pointerEvents: 'none' }}>
                  <div className="hero-3d-label">{tagText} · 2 vCPU</div>
                </Html>
              )}
            </group>
          );
        })}

        {/* Restrained, non-scaling 1:1 label for Upper VM Layer */}
        <Html position={[0, vmY + 0.32, -0.34]} center style={{ pointerEvents: 'none' }}>
          <div className="hero-3d-label cyan">VIRTUAL MACHINES · ISOLATED vCPU MODULES</div>
        </Html>
      </group>

      {/* =====================================================================
          VERTICAL DATA CONDUITS (Physical Cores -> Hypervisor -> Glass VMs)
          ===================================================================== */}
      {corePositions.map((cPos, idx) => {
        const targetVm = vmModules[idx % vmModules.length]!;
        const midX = (cPos[0] + targetVm.pos[0]) * 0.5;
        const midZ = (cPos[2] + targetVm.pos[2]) * 0.5;
        return (
          <Line
            key={`conduit-${idx}`}
            points={[
              [cPos[0], coreY + 0.06, cPos[2]],
              [midX, hypervisorY, midZ],
              [targetVm.pos[0], vmY - 0.16, targetVm.pos[2]],
            ]}
            color={idx % 2 === 0 ? '#38bdf8' : '#64748b'}
            lineWidth={1.1}
            transparent
            opacity={0.42}
          />
        );
      })}

      {/* Subtle data nodes gliding along vertical conduits */}
      <group ref={pulseGroupRef}>
        {[-0.66, 0.66, -0.42, 0.42].map((x, idx) => (
          <mesh key={`pulse-${idx}`} position={[x, 0, idx < 2 ? -0.32 : 0.32]}>
            <boxGeometry args={[0.045, 0.045, 0.045]} />
            <meshBasicMaterial color={idx % 2 === 0 ? '#38bdf8' : '#8b5cf6'} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export function IndustrialDataCenterHero3D() {
  const snap = useEngine((s) => s.snapshot);
  const link = useEngine((s) => s.link);

  const tick = snap?.clock.tick ?? 0;
  const scheduler = snap?.config.scheduler ?? 'RoundRobin';
  const utilPct = (snap?.metrics?.totalUtilizationPct ?? 62.5).toFixed(1);
  const vmCount = snap?.vms.length ?? 4;

  return (
    <div className="hero-visual-frame" role="region" aria-label="3D Industrial Data-Centre & Virtualization Architecture">
      <div className="hero-visual-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: link === 'online' ? '#34d399' : '#38bdf8',
              display: 'inline-block',
            }}
          />
          <span>ARCH-VIEW // 3D DATA-CENTRE &amp; HYPERVISOR STACK</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>SCHEDULER: {scheduler.toUpperCase()}</span>
          <span>CLOCK: 1,000 µs</span>
          <span style={{ color: '#f59e0b' }}>SIMULATED</span>
        </div>
      </div>

      <div className="hero-visual-canvas">
        <Canvas camera={{ position: [0, 1.85, 6.35], fov: 33 }} dpr={[1, 2]}>
          <color attach="background" args={['#090d16']} />
          <fog attach="fog" args={['#090d16', 9.5, 18]} />

          {/* Multi-angle industrial studio lighting so steel racks and tiers are crisp and visible */}
          <hemisphereLight args={['#cbd5e1', '#0f172a', 0.85]} />
          <directionalLight position={[5, 8, 6]} intensity={1.45} color="#f8fafc" />
          <directionalLight position={[-5, 6, 5]} intensity={1.1} color="#93c5fd" />
          <directionalLight position={[0, 4, -5]} intensity={0.65} color="#38bdf8" />
          <pointLight position={[-2.2, 0.8, 1.6]} intensity={0.85} color="#e2e8f0" distance={6} />
          <pointLight position={[2.2, 0.8, 1.6]} intensity={0.85} color="#e2e8f0" distance={6} />

          {/* Precision Industrial Floor Grid */}
          <gridHelper args={[12, 24, '#1e293b', '#131c2b']} position={[0, -0.94, 0]} />

          {/* Left & Right Industrial 42U Server Rack Enclosures (well inside frustum) */}
          <ServerRackCabinet
            position={[-2.08, -0.94, -0.22]}
            rotationY={0.18}
            label="RACK-A01 · HOST-0"
            activeSlots={6}
          />
          <ServerRackCabinet
            position={[2.08, -0.94, -0.22]}
            rotationY={-0.18}
            label="RACK-B02 · HOST-1"
            activeSlots={5}
          />

          {/* Central 3-Tier Virtualization Architecture Stack */}
          <CentralVirtualizationStack />

          <OrbitControls
            enablePan={false}
            minDistance={4.8}
            maxDistance={9.2}
            maxPolarAngle={Math.PI / 2.1}
            minPolarAngle={0.4}
            target={[0, 0.02, 0]}
          />
        </Canvas>

        <div className="hero-visual-hud-bottom">
          <div className="hero-hud-badge">
            <span>2 HOSTS · 8 CORES</span>
            <span>·</span>
            <span>{vmCount} ACTIVE VMS</span>
            <span>·</span>
            <span style={{ color: '#38bdf8' }}>UTIL: {utilPct}%</span>
          </div>
          <div className="hero-hud-badge">
            <span>TICK: t{tick}</span>
            <span>·</span>
            <span>DRAG TO ORBIT · SCROLL TO ZOOM</span>
          </div>
        </div>
      </div>
    </div>
  );
}
