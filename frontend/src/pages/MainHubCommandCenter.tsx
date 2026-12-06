import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import { motion } from 'framer-motion';
import * as THREE from 'three';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  Bell,
  Boxes,
  Cpu,
  Layers,
  Menu,
  Moon,
  Play,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import { navigate } from '../app/router';
import { HubSidebar } from '../components/chrome/HubSidebar';
import { ADAPTIVE_DPR, BoxEdge } from '../components/three/threeUtils';
import { useEngine } from '../state/engineStore';
import { toggleThemeMode, useThemeMode } from '../theme/themeMode';

const RACK_INDICES = [0, 1, 2, 3];
const BLADE_INDICES = [0, 1, 2, 3, 4, 5, 6, 7];

/**
 * 3D Server Rack Bank with deep recessed cabinets, individual 2U server modules,
 * multi-color status indicators, and subtle animated activity LEDs.
 */
function ControlRoomRackBank({ side }: { side: 'left' | 'right' }) {
  const s = side === 'left' ? -1 : 1;
  const ledRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    for (let i = 0; i < ledRefs.current.length; i++) {
      const mat = ledRefs.current[i];
      if (!mat) continue;
      // Deterministic subtle activity pulse per server blade
      const wave = Math.sin(t * (2.2 + (i % 5) * 0.45) + i * 1.37);
      mat.emissiveIntensity = 0.55 + Math.max(0, wave) * 0.85;
    }
  });

  return (
    <group position={[s * 4.05, -0.82, -0.65]} rotation={[0, -s * 0.34, 0]}>
      {/* Rack bank floor plinth */}
      <mesh position={[0, 0.04, 0]}>
        <boxGeometry args={[0.92, 0.08, 4.55]} />
        <meshStandardMaterial color="#121622" metalness={0.68} roughness={0.34} />
      </mesh>
      <BoxEdge args={[0.93, 0.085, 4.56]} color="#3b4d6b" position={[0, 0.04, 0]} />

      {RACK_INDICES.map((rIdx) => {
        const z = (rIdx - 1.5) * 1.1;
        return (
          <group key={rIdx} position={[0, 1.42, z]}>
            {/* Outer cabinet housing */}
            <mesh>
              <boxGeometry args={[0.82, 2.72, 1.02]} />
              <meshStandardMaterial color="#141824" metalness={0.62} roughness={0.38} />
            </mesh>
            <BoxEdge args={[0.83, 2.73, 1.03]} color="#2f3f59" />

            {/* Recessed dark interior bay */}
            <mesh position={[-s * 0.05, 0, 0]}>
              <boxGeometry args={[0.74, 2.54, 0.9]} />
              <meshStandardMaterial color="#0b0e16" metalness={0.4} roughness={0.65} />
            </mesh>

            {/* Front left & right vertical structural rack pillars */}
            <mesh position={[-s * 0.39, 0, -0.46]}>
              <boxGeometry args={[0.05, 2.68, 0.06]} />
              <meshStandardMaterial color="#1c2538" metalness={0.7} roughness={0.28} />
            </mesh>
            <mesh position={[-s * 0.39, 0, 0.46]}>
              <boxGeometry args={[0.05, 2.68, 0.06]} />
              <meshStandardMaterial color="#1c2538" metalness={0.7} roughness={0.28} />
            </mesh>

            {/* Vertical accent bus along rack pillar */}
            <mesh position={[-s * 0.415, 0, -0.46]}>
              <boxGeometry args={[0.012, 2.48, 0.018]} />
              <meshStandardMaterial
                color={rIdx % 2 === 0 ? '#7aa3bf' : '#9b8ec4'}
                emissive={rIdx % 2 === 0 ? '#4c7d9e' : '#6d5e9e'}
                emissiveIntensity={0.65}
              />
            </mesh>

            {/* Top rack crown status header */}
            <mesh position={[-s * 0.4, 1.28, 0]}>
              <boxGeometry args={[0.03, 0.07, 0.82]} />
              <meshStandardMaterial color="#1e293d" metalness={0.6} roughness={0.3} />
            </mesh>
            <mesh position={[-s * 0.418, 1.28, 0]}>
              <boxGeometry args={[0.01, 0.022, 0.68]} />
              <meshStandardMaterial color="#8bb0c9" emissive="#6d9aba" emissiveIntensity={0.85} />
            </mesh>

            {/* 8 Individual 2U Server Blade Modules */}
            {BLADE_INDICES.map((b) => {
              const by = -1.04 + b * 0.295;
              const idx = rIdx * 8 + b;
              const isLavender = (b + rIdx) % 4 === 0;
              const isSlate = (b + rIdx) % 3 === 0;
              const isWarm = b === 6 && rIdx === 1;
              const ledColor = isWarm
                ? '#cfa57b'
                : isLavender
                ? '#aea2d8'
                : isSlate
                ? '#7aa3bf'
                : '#8bb0c9';

              return (
                <group key={b} position={[-s * 0.06, by, 0]}>
                  <mesh>
                    <boxGeometry args={[0.68, 0.22, 0.84]} />
                    <meshStandardMaterial color="#161c2c" metalness={0.62} roughness={0.34} />
                  </mesh>
                  <BoxEdge args={[0.685, 0.224, 0.844]} color="#25334a" />

                  <mesh position={[-s * 0.345, 0, 0]}>
                    <boxGeometry args={[0.022, 0.18, 0.78]} />
                    <meshStandardMaterial color="#1c273b" metalness={0.72} roughness={0.28} />
                  </mesh>

                  <mesh position={[-s * 0.358, 0.03, -0.05]}>
                    <boxGeometry args={[0.012, 0.028, 0.52]} />
                    <meshStandardMaterial
                      ref={(el) => {
                        ledRefs.current[idx] = el;
                      }}
                      color={ledColor}
                      emissive={ledColor}
                      emissiveIntensity={0.8}
                    />
                  </mesh>

                  <mesh position={[-s * 0.356, -0.04, -0.08]}>
                    <boxGeometry args={[0.01, 0.016, 0.44]} />
                    <meshStandardMaterial
                      color="#2f3f59"
                      emissive="#4c7d9e"
                      emissiveIntensity={0.35}
                    />
                  </mesh>

                  <mesh position={[-s * 0.36, 0.03, 0.29]}>
                    <boxGeometry args={[0.014, 0.032, 0.032]} />
                    <meshStandardMaterial color="#8bb0c9" emissive="#8bb0c9" emissiveIntensity={1.0} />
                  </mesh>
                  <mesh position={[-s * 0.36, -0.03, 0.29]}>
                    <boxGeometry args={[0.014, 0.026, 0.026]} />
                    <meshStandardMaterial
                      color={isLavender ? '#aea2d8' : '#73ad98'}
                      emissive={isLavender ? '#aea2d8' : '#73ad98'}
                      emissiveIntensity={0.9}
                    />
                  </mesh>
                </group>
              );
            })}
          </group>
        );
      })}
    </group>
  );
}

/**
 * Central Holographic Virtualization Globe, Perspective Floor & Control Bridge.
 * Features a multi-layer interconnected triangular geodesic wireframe sphere,
 * vertex node points, orbital rings, gentle particle shell, and radial floor glow.
 */
function HolographicControlRoomScene() {
  const outerGlobeRef = useRef<THREE.Group>(null);
  const innerLatticeRef = useRef<THREE.Mesh>(null);
  const orbitalRingRef = useRef<THREE.Group>(null);
  const particleCloudRef = useRef<THREE.Points>(null);

  const { outerIcoGeo, innerIcoGeo, vertexPointsGeo, orbitalParticlesGeo } = useMemo(() => {
    const outerIco = new THREE.IcosahedronGeometry(1.66, 3);
    const innerIco = new THREE.IcosahedronGeometry(1.38, 2);

    const nodeSource = new THREE.IcosahedronGeometry(1.67, 2);
    const posAttr = nodeSource.getAttribute('position');
    const uniqueMap = new Map<string, [number, number, number]>();
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const key = `${vx.toFixed(2)},${vy.toFixed(2)},${vz.toFixed(2)}`;
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, [vx, vy, vz]);
      }
    }
    nodeSource.dispose();

    const nodePositions = new Float32Array(uniqueMap.size * 3);
    let ptr = 0;
    uniqueMap.forEach(([vx, vy, vz]) => {
      nodePositions[ptr++] = vx;
      nodePositions[ptr++] = vy;
      nodePositions[ptr++] = vz;
    });
    const vGeo = new THREE.BufferGeometry();
    vGeo.setAttribute('position', new THREE.BufferAttribute(nodePositions, 3));

    const particleCount = 96;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / particleCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 1.88 + ((i * 17) % 10) * 0.065;
      pPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pPositions[i * 3 + 1] = r * Math.cos(phi) * 0.88;
      pPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));

    return {
      outerIcoGeo: outerIco,
      innerIcoGeo: innerIco,
      vertexPointsGeo: vGeo,
      orbitalParticlesGeo: pGeo,
    };
  }, []);

  useEffect(() => {
    return () => {
      outerIcoGeo.dispose();
      innerIcoGeo.dispose();
      vertexPointsGeo.dispose();
      orbitalParticlesGeo.dispose();
    };
  }, [outerIcoGeo, innerIcoGeo, vertexPointsGeo, orbitalParticlesGeo]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    if (outerGlobeRef.current) {
      outerGlobeRef.current.rotation.y += dt * 0.14;
    }
    if (innerLatticeRef.current) {
      innerLatticeRef.current.rotation.y -= dt * 0.09;
      innerLatticeRef.current.rotation.x += dt * 0.04;
    }
    if (orbitalRingRef.current) {
      orbitalRingRef.current.rotation.z -= dt * 0.12;
    }
    if (particleCloudRef.current) {
      particleCloudRef.current.rotation.y += dt * 0.06;
      particleCloudRef.current.rotation.z += dt * 0.02;
    }
  });

  return (
    <group>
      {/* Charcoal metallic control-room floor */}
      <mesh position={[0, -0.84, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[18, 14]} />
        <meshStandardMaterial color="#0d1018" metalness={0.72} roughness={0.28} />
      </mesh>

      {/* Dual-density perspective floor grids */}
      <gridHelper args={[16, 32, '#2d374c', '#181d2b']} position={[0, -0.825, 0]} />
      <gridHelper args={[10, 40, '#252c3f', '#141824']} position={[0, -0.82, -0.4]} />

      {/* Central floor glow & concentric telemetry rings directly beneath the globe */}
      <group position={[0, -0.81, -1.65]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh>
          <circleGeometry args={[2.35, 64]} />
          <meshBasicMaterial color="#4c7d9e" transparent opacity={0.14} />
        </mesh>
        <mesh>
          <circleGeometry args={[1.35, 64]} />
          <meshBasicMaterial color="#7aa3bf" transparent opacity={0.16} />
        </mesh>
        <mesh>
          <ringGeometry args={[1.62, 1.66, 64]} />
          <meshBasicMaterial color="#8bb0c9" transparent opacity={0.48} />
        </mesh>
        <mesh>
          <ringGeometry args={[2.18, 2.21, 64]} />
          <meshBasicMaterial color="#a396cf" transparent opacity={0.36} />
        </mesh>
      </group>

      {/* Perspective floor guide conduits leading from console to globe */}
      <Line
        points={[
          [-0.85, -0.805, 1.4],
          [-1.35, -0.805, -1.65],
        ]}
        color="#648ba8"
        lineWidth={1.3}
      />
      <Line
        points={[
          [0.85, -0.805, 1.4],
          [1.35, -0.805, -1.65],
        ]}
        color="#648ba8"
        lineWidth={1.3}
      />

      {/* Symmetrical Left & Right 3D Server Rack Banks */}
      <ControlRoomRackBank side="left" />
      <ControlRoomRackBank side="right" />

      {/* Overhead Curved Architectural Ribs */}
      {[-2.0, -0.7, 0.6, 1.9].map((z, i) => (
        <mesh key={i} position={[0, 2.42, z]}>
          <torusGeometry args={[4.55, 0.028, 8, 56, Math.PI]} />
          <meshStandardMaterial color="#252938" metalness={0.62} roughness={0.34} />
        </mesh>
      ))}

      {/* Central Multi-Layer Geodesic Wireframe Globe */}
      <group position={[0, 0.68, -1.68]}>
        {/* Layer 1: Inner volumetric core (preserves contrast behind central text) */}
        <mesh>
          <sphereGeometry args={[1.22, 32, 32]} />
          <meshStandardMaterial
            color="#111521"
            emissive="#334c66"
            emissiveIntensity={0.22}
            roughness={0.4}
            metalness={0.3}
            transparent
            opacity={0.72}
          />
        </mesh>

        {/* Layer 2: Inner counter-rotating muted-lavender geodesic lattice */}
        <mesh ref={innerLatticeRef} geometry={innerIcoGeo}>
          <meshBasicMaterial color="#9b8ec4" wireframe transparent opacity={0.26} />
        </mesh>

        {/* Layer 3: Primary rotating silver-steel interconnected triangular geodesic wireframe + vertex nodes */}
        <group ref={outerGlobeRef}>
          <mesh geometry={outerIcoGeo}>
            <meshBasicMaterial color="#8bb0c9" wireframe transparent opacity={0.38} />
          </mesh>

          <points geometry={vertexPointsGeo}>
            <pointsMaterial color="#d2dbe6" size={0.042} transparent opacity={0.85} sizeAttenuation />
          </points>

          {/* Equatorial precision ring */}
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.76, 1.785, 96]} />
            <meshBasicMaterial color="#a6c2d6" side={THREE.DoubleSide} transparent opacity={0.55} />
          </mesh>

          {/* Inclined secondary warm-lavender orbital ring */}
          <mesh rotation={[0.52, 0.34, 0]}>
            <ringGeometry args={[1.86, 1.88, 96]} />
            <meshBasicMaterial color="#c4b5e6" side={THREE.DoubleSide} transparent opacity={0.42} />
          </mesh>
        </group>

        {/* Layer 4: Outer orbital ring with satellite markers */}
        <group ref={orbitalRingRef} rotation={[0.22, -0.18, 0]}>
          <mesh>
            <ringGeometry args={[2.04, 2.065, 96]} />
            <meshBasicMaterial color="#8bb0c9" side={THREE.DoubleSide} transparent opacity={0.36} />
          </mesh>
          {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((ang, idx) => (
            <mesh
              key={idx}
              position={[Math.cos(ang) * 2.05, Math.sin(ang) * 2.05, 0]}
            >
              <sphereGeometry args={[0.032, 10, 10]} />
              <meshBasicMaterial color={idx % 2 === 0 ? '#d2dbe6' : '#cfa57b'} />
            </mesh>
          ))}
        </group>

        {/* Layer 5: Orbital particle cloud */}
        <points ref={particleCloudRef} geometry={orbitalParticlesGeo}>
          <pointsMaterial color="#b4c8d8" size={0.028} transparent opacity={0.55} sizeAttenuation />
        </points>
      </group>

      {/* Lower Foreground Control Console Bridge */}
      <group position={[0, -0.56, 1.52]}>
        <mesh position={[0, -0.14, 0]}>
          <boxGeometry args={[3.6, 0.28, 0.78]} />
          <meshStandardMaterial color="#141826" metalness={0.65} roughness={0.32} />
        </mesh>
        <BoxEdge args={[3.61, 0.285, 0.79]} color="#354663" position={[0, -0.14, 0]} />
        <Line
          points={[
            [-1.78, 0.01, 0.39],
            [1.78, 0.01, 0.39],
          ]}
          color="#8bb0c9"
          lineWidth={1.8}
        />
      </group>
    </group>
  );
}

export function MainHubCommandCenter({ onReplayIntro }: { onReplayIntro: () => void }) {
  const snap = useEngine((s) => s.snapshot);
  const events = useEngine((s) => s.events);
  const link = useEngine((s) => s.link);
  const themeMode = useThemeMode();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Authoritative backend metrics only — never fabricate unverified telemetry
  const isOnline = link === 'online' && Boolean(snap);
  const hostCount = snap?.hosts.length ?? 0;
  const coreCount = snap ? snap.hosts.reduce((acc, h) => acc + h.cores.length, 0) : 0;
  const vmCount = snap?.vms.length ?? 0;
  const vcpuCount = snap ? snap.vms.reduce((acc, vm) => acc + vm.vcpus.length, 0) : 0;
  const totalRamMiB = snap ? snap.hosts.reduce((acc, h) => acc + h.ramMiB, 0) : 0;
  const utilPct = snap?.metrics?.totalUtilizationPct ?? 0.0;
  const schedulerName = snap?.config?.scheduler ?? '—';
  const quantumTicks = snap?.config?.schedulerConfig?.quantumTicks ?? 0;
  const currentTick = snap?.clock?.tick ?? 0;
  const ctxSwitches = snap?.metrics?.totalContextSwitches ?? 0;

  const liveCores = useMemo(() => {
    if (!snap || snap.hosts.length === 0) return [];
    return snap.hosts
      .flatMap((h) => h.cores)
      .slice(0, 8)
      .map((c, idx) => ({
        id: c.id,
        label: `C${idx}`,
        state: c.state,
        vcpuId: c.vcpuId,
        utilPct: Math.round((c.utilization ?? 0) * 100),
      }));
  }, [snap]);

  const executingCoresCount = liveCores.filter((c) => c.state === 'executing').length;
  const switchingCoresCount = liveCores.filter((c) => c.state === 'switching').length;
  const runningVcpusCount = snap ? snap.vms.flatMap((v) => v.vcpus).filter((vc) => vc.state === 'running').length : 0;
  const readyVcpusCount = snap ? snap.vms.flatMap((v) => v.vcpus).filter((vc) => vc.state === 'ready').length : 0;

  const recentFeed = useMemo(() => {
    if (events.length > 0) {
      return events
        .slice(-3)
        .reverse()
        .map((ev) => ({
          key: `ev-${ev.seq}`,
          tick: `T${ev.tick}`,
          type: ev.type.replace(/_/g, ' '),
          detail: ev.detail || `Core ${ev.coreId ?? '-'} · vCPU ${ev.vcpuId ?? '-'}`,
          tone:
            ev.type.includes('SWITCH') || ev.type.includes('PREEMPT')
              ? ('violet' as const)
              : ev.type.includes('EXECUTED') || ev.type.includes('COMPLETED')
              ? ('cyan' as const)
              : ('slate' as const),
        }));
    }
    return [
      {
        key: 'standby-1',
        tick: `T${currentTick}`,
        type: isOnline ? 'ENGINE ONLINE' : `ENGINE ${link.toUpperCase()}`,
        detail: isOnline
          ? `${schedulerName}${quantumTicks ? ` (${quantumTicks}t)` : ''} · ${hostCount} hosts · ${vmCount} VMs`
          : 'Waiting for deterministic C++17 simulation engine connection',
        tone: isOnline ? ('cyan' as const) : ('slate' as const),
      },
    ];
  }, [events, currentTick, isOnline, link, schedulerName, quantumTicks, hostCount, vmCount]);

  return (
    <div className="hub-layout">
      <HubSidebar
        activeId="home"
        onReplayIntro={onReplayIntro}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="hub-main-stage">
        <header className="hub-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="hub-mobile-menu-btn dark-stage"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={16} />
            </button>
            <div className="hub-sim-pill">
              <span className="hub-sim-pill-dot" />
              <span>SIMULATED VIRTUALIZATION ENVIRONMENT</span>
              <span className="hub-sim-pill-sep">·</span>
              <span className="mono">{snap ? `SEED #${snap.config.seed}` : 'ENGINE OFFLINE'}</span>
            </div>
          </div>

          <div className="hub-topbar-icons">
            <button
              type="button"
              className="hub-icon-btn"
              title={`Switch to ${themeMode === 'light' ? 'Dark' : 'Light'} Workspace`}
              aria-label="Toggle workspace theme"
              onClick={toggleThemeMode}
            >
              {themeMode === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
            <button
              type="button"
              className="hub-icon-btn"
              title="Simulation Telemetry & Analytics"
              aria-label="Simulation Telemetry & Analytics"
              onClick={() => navigate('/labs/analytics')}
            >
              <Bell size={16} />
            </button>
            <button
              type="button"
              className="hub-icon-btn"
              title="Platform Settings"
              aria-label="Platform Settings"
              onClick={() => navigate('/settings')}
            >
              <User size={16} />
            </button>
          </div>
        </header>

        {/* Full-bleed Unboxed 3D Data-Centre Control Room Globe */}
        <div className="hub-3d-viewport">
          <Canvas
            camera={{ position: [0, 0.68, 4.25], fov: 42 }}
            dpr={ADAPTIVE_DPR}
            gl={{ powerPreference: 'high-performance', antialias: true }}
          >
            <color attach="background" args={['#10121a']} />
            <fog attach="fog" args={['#10121a', 5.0, 12.6]} />
            <ambientLight intensity={0.72} />
            <directionalLight position={[0, 5.5, 4]} intensity={1.15} color="#eef2f6" />
            <pointLight position={[0, 0.9, -1.5]} intensity={1.75} color="#8bb0c9" distance={8.5} />
            <pointLight position={[-3.4, 1.3, -0.2]} intensity={1.2} color="#7aa3bf" distance={7.5} />
            <pointLight position={[3.4, 1.3, -0.2]} intensity={1.2} color="#a396cf" distance={7.5} />

            <HolographicControlRoomScene />

            <OrbitControls
              enablePan={false}
              enableZoom={false}
              enableDamping
              dampingFactor={0.05}
              minPolarAngle={Math.PI / 2.4}
              maxPolarAngle={Math.PI / 2.02}
              minAzimuthAngle={-0.28}
              maxAzimuthAngle={0.28}
              target={[0, 0.25, -0.8]}
            />
          </Canvas>

          {/* Central Hero Overlay + Flanking 3D Information Displays */}
          <div className="hub-stage-overlay-grid">
            {/* LEFT FLOATING PANEL — VIRTUALIZATION ARCHITECTURE */}
            <motion.section
              className="hub-holo-panel left"
              aria-label="Virtualization Architecture Hierarchy"
              initial={{ opacity: 0, x: -18 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.48, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => navigate('/labs/cpu-virtualization')}
            >
              <div className="hub-holo-header">
                <div className="hub-holo-title-wrap">
                  <Layers size={13} className="cyan-icon" />
                  <span className="hub-holo-title">VIRTUALIZATION STACK</span>
                </div>
                <span className="hub-holo-badge cyan">4 LAYERS</span>
              </div>

              <div className="hub-arch-stack">
                <div className="hub-arch-node host">
                  <div className="hub-arch-node-icon cyan">
                    <Server size={14} />
                  </div>
                  <div className="hub-arch-node-body">
                    <div className="hub-arch-node-top">
                      <span className="hub-arch-node-name">Physical Host</span>
                      <span className="hub-arch-node-pill mono">
                        {hostCount} Hosts · {coreCount} pCPUs
                      </span>
                    </div>
                    <span className="hub-arch-node-meta">
                      Simulated Silicon · {(totalRamMiB / 1024).toFixed(0)} GiB RAM
                    </span>
                  </div>
                </div>

                <div className="hub-arch-connector">
                  <span className="hub-arch-line cyan" />
                  <ArrowDown size={11} className="hub-arch-arrow cyan" />
                  <span className="hub-arch-conn-label mono">Hardware Abstraction</span>
                </div>

                <div className="hub-arch-node hypervisor">
                  <div className="hub-arch-node-icon blue">
                    <ShieldCheck size={14} />
                  </div>
                  <div className="hub-arch-node-body">
                    <div className="hub-arch-node-top">
                      <span className="hub-arch-node-name">Hypervisor</span>
                      <span className="hub-arch-node-pill mono">{schedulerName}</span>
                    </div>
                    <span className="hub-arch-node-meta">
                      {snap?.cpuVirt?.hypervisorType === 'type2_hosted' ? 'Type-2 Hosted' : 'Type-1 Bare Metal'} · {quantumTicks}t Quantum
                    </span>
                  </div>
                </div>

                <div className="hub-arch-connector">
                  <span className="hub-arch-line violet" />
                  <ArrowDown size={11} className="hub-arch-arrow violet" />
                  <span className="hub-arch-conn-label mono">Isolated Partitioning</span>
                </div>

                <div className="hub-arch-node vms">
                  <div className="hub-arch-node-icon violet">
                    <Boxes size={14} />
                  </div>
                  <div className="hub-arch-node-body">
                    <div className="hub-arch-node-top">
                      <span className="hub-arch-node-name">Virtual Machines</span>
                      <span className="hub-arch-node-pill violet mono">{vmCount} Active VMs</span>
                    </div>
                    <span className="hub-arch-node-meta">
                      {vmCount === 0
                        ? 'No VMs provisioned'
                        : vmCount === 1
                        ? `${snap!.vms[0]!.name} · Isolated Guest`
                        : `${snap!.vms[0]!.name} … ${snap!.vms[vmCount - 1]!.name} · Isolated Guests`}
                    </span>
                  </div>
                </div>

                <div className="hub-arch-connector">
                  <span className="hub-arch-line cyan" />
                  <ArrowDown size={11} className="hub-arch-arrow cyan" />
                  <span className="hub-arch-conn-label mono">Time-Sliced Execution</span>
                </div>

                <div className="hub-arch-node vcpus">
                  <div className="hub-arch-node-icon cyan">
                    <Cpu size={14} />
                  </div>
                  <div className="hub-arch-node-body">
                    <div className="hub-arch-node-top">
                      <span className="hub-arch-node-name">Virtual CPUs</span>
                      <span className="hub-arch-node-pill mono">
                        {vcpuCount} vCPUs → {coreCount} Cores
                      </span>
                    </div>
                    <span className="hub-arch-node-meta">
                      Deterministic vCPU-to-pCPU Mapping
                    </span>
                  </div>
                </div>
              </div>
            </motion.section>

            {/* CENTER HERO WELCOME OVERLAY */}
            <motion.div
              className="hub-welcome-overlay"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="hub-welcome-scrim">
                <div className="hub-welcome-eyebrow">
                  <Sparkles size={12} />
                  <span>VIRTUALIZATION RESEARCH &amp; SIMULATION PLATFORM</span>
                </div>
                <h1 className="hub-welcome-title">Welcome to VIRTUSIM</h1>
                <p className="hub-welcome-sub">
                  <span>Explore</span>
                  <span className="hub-sub-dot" />
                  <span>Simulate</span>
                  <span className="hub-sub-dot" />
                  <span>Analyze</span>
                  <span className="hub-sub-dot" />
                  <span>Learn</span>
                </p>
                <div className="hub-welcome-actions">
                  <button
                    type="button"
                    className="hub-primary-cta"
                    onClick={() => navigate('/labs')}
                  >
                    <span>Choose a Laboratory</span>
                    <ArrowRight size={15} />
                  </button>
                  <button
                    type="button"
                    className="hub-secondary-cta"
                    onClick={() => navigate('/labs/cpu-virtualization')}
                  >
                    <Play size={13} />
                    <span>Launch CPU Virtualization Lab</span>
                  </button>
                </div>
              </div>
            </motion.div>

            {/* RIGHT FLOATING PANEL — LIVE SIMULATION ACTIVITY */}
            <motion.section
              className="hub-holo-panel right"
              aria-label="Live Simulation Activity"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.48, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => navigate('/labs/cpu-virtualization')}
            >
              <div className="hub-holo-header">
                <div className="hub-holo-title-wrap">
                  <Activity size={13} className="cyan-icon" />
                  <span className="hub-holo-title">SIMULATION ACTIVITY</span>
                </div>
                <span className="hub-holo-badge live mono">
                  <i className="hub-live-pulse" /> TICK #{currentTick}
                </span>
              </div>

              <div className="hub-activity-section">
                <div className="hub-activity-sec-head">
                  <span>CPU CORE MATRIX (SIMULATED)</span>
                  <span className="mono">
                    {executingCoresCount} Exec · {switchingCoresCount} Switch
                  </span>
                </div>
                <div className="hub-core-mini-grid">
                  {liveCores.length === 0 ? (
                    <div style={{ gridColumn: '1 / -1', fontSize: 10.5, color: '#94a3b8', padding: '8px 4px' }}>
                      {isOnline ? 'No physical hosts provisioned.' : 'Waiting for simulation snapshot…'}
                    </div>
                  ) : (
                    liveCores.map((core) => (
                      <div
                        key={core.id}
                        className={`hub-core-mini-cell ${core.state}`}
                        title={`Core ${core.label}: ${core.state.toUpperCase()} (${core.utilPct}%)`}
                      >
                        <div className="hub-core-mini-top">
                          <span className="mono">{core.label}</span>
                          <i className={`hub-core-dot ${core.state}`} />
                        </div>
                        <div className="hub-core-mini-bar">
                          <div
                            className={`hub-core-mini-fill ${core.state}`}
                            style={{
                              width: `${
                                core.state === 'executing'
                                  ? Math.max(35, core.utilPct)
                                  : core.state === 'switching'
                                  ? 50
                                  : Math.max(12, core.utilPct)
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="hub-sched-Telemetry-strip">
                <div className="hub-sched-stat">
                  <span className="hub-sched-stat-lbl">Active VMs</span>
                  <strong className="hub-sched-stat-val mono">{vmCount}</strong>
                </div>
                <div className="hub-sched-stat">
                  <span className="hub-sched-stat-lbl">vCPU Dispatch</span>
                  <strong className="hub-sched-stat-val cyan mono">
                    {runningVcpusCount} Run / {readyVcpusCount} Ready
                  </strong>
                </div>
                <div className="hub-sched-stat">
                  <span className="hub-sched-stat-lbl">Ctx Switches</span>
                  <strong className="hub-sched-stat-val violet mono">{ctxSwitches}</strong>
                </div>
              </div>

              <div className="hub-event-feed">
                <div className="hub-activity-sec-head">
                  <span>ENGINE TELEMETRY FEED</span>
                  <span className="mono">{schedulerName.toUpperCase()}</span>
                </div>
                <div className="hub-event-list">
                  {recentFeed.map((item) => (
                    <div key={item.key} className={`hub-event-row ${item.tone}`}>
                      <span className="hub-event-tick mono">{item.tick}</span>
                      <div className="hub-event-copy">
                        <span className="hub-event-type">{item.type}</span>
                        <span className="hub-event-detail">{item.detail}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </motion.section>
          </div>
        </div>

        {/* Bottom 4 KPI Telemetry Cards */}
        <motion.div
          className="hub-kpi-bar"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="hub-kpi-card" onClick={() => navigate('/labs/cpu-virtualization')}>
            <div className="hub-kpi-icon cyan">
              <Server size={20} />
            </div>
            <div className="hub-kpi-info">
              <div className="hub-kpi-val-row">
                <span className="hub-kpi-val mono">{hostCount}</span>
                <span className="hub-kpi-sim-tag">SIMULATED</span>
              </div>
              <span className="hub-kpi-lbl">
                Hosts <small>(Simulated)</small>
              </span>
              <span className="hub-kpi-sub mono">
                {(totalRamMiB / 1024).toFixed(0)} GiB Total Host Memory
              </span>
            </div>
          </div>

          <div className="hub-kpi-card" onClick={() => navigate('/labs/cpu-virtualization')}>
            <div className="hub-kpi-icon cyan">
              <Cpu size={20} />
            </div>
            <div className="hub-kpi-info">
              <div className="hub-kpi-val-row">
                <span className="hub-kpi-val mono">{coreCount}</span>
                <span className="hub-kpi-sim-tag">SIMULATED</span>
              </div>
              <span className="hub-kpi-lbl">
                CPU Cores <small>(Simulated)</small>
              </span>
              <span className="hub-kpi-sub mono">
                {Math.round(coreCount / Math.max(1, hostCount))} Cores/Host · {executingCoresCount} Active
              </span>
            </div>
          </div>

          <div className="hub-kpi-card" onClick={() => navigate('/labs/vm-manager')}>
            <div className="hub-kpi-icon violet">
              <Boxes size={20} />
            </div>
            <div className="hub-kpi-info">
              <div className="hub-kpi-val-row">
                <span className="hub-kpi-val mono">{vmCount}</span>
                <span className="hub-kpi-sim-tag violet">SIMULATED</span>
              </div>
              <span className="hub-kpi-lbl">
                Active VMs <small>(Simulated)</small>
              </span>
              <span className="hub-kpi-sub mono">
                {vcpuCount} Virtual CPUs Provisioned
              </span>
            </div>
          </div>

          <div className="hub-kpi-card" onClick={() => navigate('/labs/analytics')}>
            <div className="hub-kpi-ring-wrap">
              <svg width="44" height="44" viewBox="0 0 44 44">
                <circle cx="22" cy="22" r="17" stroke="var(--line-strong)" strokeWidth="3.6" fill="none" />
                <circle
                  cx="22"
                  cy="22"
                  r="17"
                  stroke="var(--brand)"
                  strokeWidth="3.6"
                  fill="none"
                  strokeDasharray={`${Math.max(4, (utilPct / 100) * 106.8)} 106.8`}
                  strokeLinecap="round"
                  transform="rotate(-90 22 22)"
                  style={{ transition: 'stroke-dasharray 0.35s cubic-bezier(0.22, 1, 0.36, 1)' }}
                />
              </svg>
            </div>
            <div className="hub-kpi-info">
              <div className="hub-kpi-val-row">
                <span className="hub-kpi-val mono">{utilPct.toFixed(1)}%</span>
                <span className="hub-kpi-sim-tag">SIMULATED</span>
              </div>
              <span className="hub-kpi-lbl">
                CPU Utilization <small>(Simulated)</small>
              </span>
              <span className="hub-kpi-sub mono">
                Policy: {schedulerName} · Tick #{currentTick}
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
