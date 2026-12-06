import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import { AnimatePresence, motion } from 'framer-motion';
import * as THREE from 'three';
import {
  ArrowRight,
  Check,
  Cpu,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { navigate } from '../../app/router';
import { ADAPTIVE_DPR, BoxEdge, dampVector3 } from '../three/threeUtils';
import { useEngine } from '../../state/engineStore';

export type IntroSceneId = 1 | 2 | 3 | 4 | 5;

interface SceneMeta {
  id: IntroSceneId;
  code: string;
  title: string;
  startSec: number;
  endSec: number;
}

const INTRO_SCENES: SceneMeta[] = [
  { id: 1, code: '01', title: 'System Awakening', startSec: 0.0, endSec: 2.0 },
  { id: 2, code: '02', title: 'Logo Reveal', startSec: 2.0, endSec: 4.0 },
  { id: 3, code: '03', title: 'Core Formation', startSec: 4.0, endSec: 7.0 },
  { id: 4, code: '04', title: 'Initialization', startSec: 7.0, endSec: 10.0 },
  { id: 5, code: '05', title: 'Environment Reveal', startSec: 10.0, endSec: 12.2 },
];

const TOTAL_INTRO_DURATION_SEC = 12.2;

const INITIALIZATION_STAGES: string[] = [
  'Initializing simulation environment.',
  'Establishing virtual host topology.',
  'Preparing CPU core architecture.',
  'Initializing virtual machines.',
  'Loading scheduler and workload engine.',
  'Synchronizing simulation clock.',
  'Environment ready.',
];

const RACK_INDICES = [0, 1, 2, 3];
const BLADE_INDICES = [0, 1, 2, 3, 4, 5, 6, 7];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Glowing Isometric Cube SVG Emblem used across the platform (Sidebar, Topbar, and Intro).
 * When `animated` is true (Scene 2), its three isometric faces, internal axis, and vertex nodes
 * illuminate progressively with subtle lighting.
 */
export function VirtusimCubeLogo({
  size = 84,
  animated = false,
}: {
  size?: number;
  animated?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`vs-cube-svg ${animated ? 'vs-cube-animated' : ''}`}
      aria-hidden
    >
      <defs>
        <linearGradient id="vsTopGrad" x1="20" y1="15" x2="100" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="100%" stopColor="#3b82f6" />
        </linearGradient>
        <linearGradient id="vsLeftGrad" x1="20" y1="36" x2="60" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id="vsRightGrad" x1="60" y1="36" x2="100" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0.88" />
        </linearGradient>
        <filter id="vsGlow" x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
      </defs>
      {/* Top Isometric Face */}
      <polygon
        className="vs-cube-face-top"
        points="60,14 102,38 60,62 18,38"
        fill="rgba(56, 189, 248, 0.16)"
        stroke="url(#vsTopGrad)"
        strokeWidth="2.4"
        filter="url(#vsGlow)"
      />
      {/* Left Isometric Face */}
      <polygon
        className="vs-cube-face-left"
        points="18,38 60,62 60,106 18,82"
        fill="url(#vsLeftGrad)"
        stroke="#38bdf8"
        strokeWidth="2"
      />
      {/* Right Isometric Face */}
      <polygon
        className="vs-cube-face-right"
        points="102,38 60,62 60,106 102,82"
        fill="url(#vsRightGrad)"
        stroke="#60a5fa"
        strokeWidth="2"
      />
      {/* Internal Structural Spine */}
      <line
        className="vs-cube-spine"
        x1="60"
        y1="14"
        x2="60"
        y2="62"
        stroke="#7dd3fc"
        strokeWidth="1.5"
        strokeOpacity="0.65"
      />
      <circle cx="60" cy="14" r="3" fill="#e0f2fe" />
      <circle cx="102" cy="38" r="2.5" fill="#67e8f9" />
      <circle cx="18" cy="38" r="2.5" fill="#67e8f9" />
      <circle cx="60" cy="62" r="3" fill="#bae6fd" />
      <circle cx="60" cy="106" r="2.5" fill="#7dd3fc" />
    </svg>
  );
}

/**
 * Subtle Procedural Web Audio Synthesizer for optional startup sound effects.
 * Respects browser autoplay rules and provides clean mute/dispose lifecycle.
 */
class IntroSoundController {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private muted = true;

  public setMuted(nextMuted: boolean): boolean {
    this.muted = nextMuted;
    if (nextMuted) {
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      }
      return true;
    }

    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.035;
        this.masterGain.connect(this.ctx.destination);

        // Soft low-frequency ambient pad (55 Hz sub-bass sine)
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        osc.type = 'sine';
        osc.frequency.value = 55;
        filter.type = 'lowpass';
        filter.frequency.value = 140;
        osc.connect(filter);
        filter.connect(this.masterGain);
        osc.start();
        this.droneOsc = osc;
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0.035, this.ctx.currentTime, 0.12);
      }
    } catch {
      // Ignore browser audio restrictions gracefully
    }
    return this.muted;
  }

  public triggerSceneTone(sceneId: IntroSceneId) {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const freqs: Record<IntroSceneId, number> = {
        1: 110,
        2: 220,
        3: 293.66,
        4: 329.63,
        5: 440,
      };
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[sceneId], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[sceneId] * 1.25, now + 0.45);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.04, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.6);
    } catch {
      // Ignore audio errors
    }
  }

  public dispose() {
    try {
      if (this.droneOsc) {
        this.droneOsc.stop();
        this.droneOsc.disconnect();
        this.droneOsc = null;
      }
      if (this.ctx) {
        void this.ctx.close();
        this.ctx = null;
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Symmetrical 3D Server Rack Bank matching the exact geometry & placement of `MainHubCommandCenter`,
 * with progressive vertical emergence and blade illumination during Scene 3 (Core Formation).
 */
function IntroServerRackBank({
  side,
  timelineRef,
}: {
  side: 'left' | 'right';
  timelineRef: React.MutableRefObject<number>;
}) {
  const s = side === 'left' ? -1 : 1;
  const bankGroupRef = useRef<THREE.Group>(null);
  const ledRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.1);
    const t = timelineRef.current;
    // Racks emerge progressively between t = 4.8s and t = 6.8s (Scene 3)
    const rackProgress = smoothstep(4.6, 6.8, t);

    if (bankGroupRef.current) {
      const targetY = -2.6 + rackProgress * 1.78; // Settles at exact -0.82 Home Screen Y
      bankGroupRef.current.position.y = THREE.MathUtils.damp(
        bankGroupRef.current.position.y,
        targetY,
        6.0,
        dt,
      );
      bankGroupRef.current.visible = t > 4.3;
    }

    const elapsed = clock.getElapsedTime();
    for (let i = 0; i < ledRefs.current.length; i++) {
      const mat = ledRefs.current[i];
      if (!mat) continue;
      const bladeWake = smoothstep(5.0 + (i % 8) * 0.14, 6.4 + (i % 8) * 0.14, t);
      const wave = Math.sin(elapsed * (2.2 + (i % 5) * 0.45) + i * 1.37);
      mat.emissiveIntensity = bladeWake * (0.55 + Math.max(0, wave) * 0.85);
    }
  });

  return (
    <group ref={bankGroupRef} position={[s * 4.05, -2.6, -0.65]} rotation={[0, -s * 0.34, 0]}>
      <mesh position={[0, 0.04, 0]}>
        <boxGeometry args={[0.92, 0.08, 4.55]} />
        <meshStandardMaterial color="#070d19" metalness={0.7} roughness={0.3} />
      </mesh>
      <BoxEdge args={[0.93, 0.085, 4.56]} color="#1e3a5f" position={[0, 0.04, 0]} />

      {RACK_INDICES.map((rIdx) => {
        const z = (rIdx - 1.5) * 1.1;
        return (
          <group key={rIdx} position={[0, 1.42, z]}>
            <mesh>
              <boxGeometry args={[0.82, 2.72, 1.02]} />
              <meshStandardMaterial color="#080f1d" metalness={0.65} roughness={0.36} />
            </mesh>
            <BoxEdge args={[0.83, 2.73, 1.03]} color="#1d3557" />

            <mesh position={[-s * 0.05, 0, 0]}>
              <boxGeometry args={[0.74, 2.54, 0.9]} />
              <meshStandardMaterial color="#040811" metalness={0.4} roughness={0.65} />
            </mesh>

            <mesh position={[-s * 0.39, 0, -0.46]}>
              <boxGeometry args={[0.05, 2.68, 0.06]} />
              <meshStandardMaterial color="#102038" metalness={0.7} roughness={0.28} />
            </mesh>
            <mesh position={[-s * 0.39, 0, 0.46]}>
              <boxGeometry args={[0.05, 2.68, 0.06]} />
              <meshStandardMaterial color="#102038" metalness={0.7} roughness={0.28} />
            </mesh>

            <mesh position={[-s * 0.415, 0, -0.46]}>
              <boxGeometry args={[0.012, 2.48, 0.018]} />
              <meshStandardMaterial
                color={rIdx % 2 === 0 ? '#38bdf8' : '#8b5cf6'}
                emissive={rIdx % 2 === 0 ? '#0284c7' : '#6d28d9'}
                emissiveIntensity={0.65}
              />
            </mesh>

            <mesh position={[-s * 0.4, 1.28, 0]}>
              <boxGeometry args={[0.03, 0.07, 0.82]} />
              <meshStandardMaterial color="#0f243c" metalness={0.6} roughness={0.3} />
            </mesh>
            <mesh position={[-s * 0.418, 1.28, 0]}>
              <boxGeometry args={[0.01, 0.022, 0.68]} />
              <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={0.85} />
            </mesh>

            {BLADE_INDICES.map((b) => {
              const by = -1.04 + b * 0.295;
              const idx = rIdx * 8 + b;
              const isViolet = (b + rIdx) % 4 === 0;
              const isBlue = (b + rIdx) % 3 === 0;
              const isAmber = b === 6 && rIdx === 1;
              const ledColor = isAmber
                ? '#f59e0b'
                : isViolet
                ? '#a78bfa'
                : isBlue
                ? '#0ea5e9'
                : '#38bdf8';

              return (
                <group key={b} position={[-s * 0.06, by, 0]}>
                  <mesh>
                    <boxGeometry args={[0.68, 0.22, 0.84]} />
                    <meshStandardMaterial color="#0c1628" metalness={0.62} roughness={0.34} />
                  </mesh>
                  <BoxEdge args={[0.685, 0.224, 0.844]} color="#162a45" />

                  <mesh position={[-s * 0.345, 0, 0]}>
                    <boxGeometry args={[0.022, 0.18, 0.78]} />
                    <meshStandardMaterial color="#112036" metalness={0.72} roughness={0.28} />
                  </mesh>

                  <mesh position={[-s * 0.358, 0.03, -0.05]}>
                    <boxGeometry args={[0.012, 0.028, 0.52]} />
                    <meshStandardMaterial
                      ref={(el) => {
                        ledRefs.current[idx] = el;
                      }}
                      color={ledColor}
                      emissive={ledColor}
                      emissiveIntensity={0}
                    />
                  </mesh>

                  <mesh position={[-s * 0.356, -0.04, -0.08]}>
                    <boxGeometry args={[0.01, 0.016, 0.44]} />
                    <meshStandardMaterial
                      color="#1e3a5f"
                      emissive="#0284c7"
                      emissiveIntensity={0.35}
                    />
                  </mesh>

                  <mesh position={[-s * 0.36, 0.03, 0.29]}>
                    <boxGeometry args={[0.014, 0.032, 0.032]} />
                    <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={1.1} />
                  </mesh>
                  <mesh position={[-s * 0.36, -0.03, 0.29]}>
                    <boxGeometry args={[0.014, 0.026, 0.026]} />
                    <meshStandardMaterial
                      color={isViolet ? '#a78bfa' : '#34d399'}
                      emissive={isViolet ? '#a78bfa' : '#34d399'}
                      emissiveIntensity={0.95}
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
 * Unified 5-Scene 3D Environment Choreography.
 * Evolves continuously from Scene 1 (System Awakening) -> Scene 2 (Logo Reveal) ->
 * Scene 3 (Virtualization Core Formation) -> Scene 4 (Initialization) ->
 * Scene 5 (Environment Reveal matching the exact Home Screen camera & scene).
 */
function CinematicIntro3DScene({
  timelineRef,
  reducedMotion,
}: {
  timelineRef: React.MutableRefObject<number>;
  reducedMotion: boolean;
}) {
  const globeRootRef = useRef<THREE.Group>(null);
  const coreSphereMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const innerLatticeRef = useRef<THREE.Mesh>(null);
  const innerLatticeMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const outerGlobeRef = useRef<THREE.Group>(null);
  const outerWireMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const vertexMatRef = useRef<THREE.PointsMaterial>(null);
  const eqRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const incRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const orbitalRingRef = useRef<THREE.Group>(null);
  const orbitalRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const particleCloudRef = useRef<THREE.Points>(null);
  const particleMatRef = useRef<THREE.PointsMaterial>(null);
  const awakeningPulseRef = useRef<THREE.Mesh>(null);
  const floorGlowGroupRef = useRef<THREE.Group>(null);
  const centerLightRef = useRef<THREE.PointLight>(null);
  const leftLightRef = useRef<THREE.PointLight>(null);
  const rightLightRef = useRef<THREE.PointLight>(null);
  const consoleGroupRef = useRef<THREE.Group>(null);
  const lookAtVec = useRef(new THREE.Vector3(0, 0.25, -0.8));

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

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const t = timelineRef.current;

    // Camera choreography across the 5 scenes, settling into exact Home Screen pose [0, 0.68, 4.25]
    let targetCam: [number, number, number] = [0, 0.68, 4.25];
    let targetLook: [number, number, number] = [0, 0.25, -0.8];

    if (!reducedMotion) {
      if (t < 2.0) {
        // Scene 1: System Awakening — low horizon angle gliding forward over emerging floor grid
        targetCam = [0, 0.32, 5.45 - t * 0.35];
        targetLook = [0, 0.05, -1.2];
      } else if (t < 4.0) {
        // Scene 2: Logo Reveal — steady framing while logo reveals
        targetCam = [0, 0.45, 4.65];
        targetLook = [0, 0.2, -1.1];
      } else if (t < 7.0) {
        // Scene 3: Virtualization Core Formation — dynamic orbital push-in around the assembling globe
        const p3 = (t - 4.0) / 3.0;
        const swayX = Math.sin(p3 * Math.PI) * 0.65;
        targetCam = [swayX, 0.82 - p3 * 0.12, 3.65 + p3 * 0.35];
        targetLook = [0, 0.42 - p3 * 0.12, -1.35];
      } else if (t < 10.0) {
        // Scene 4: Initialization — balanced command-bridge vantage
        targetCam = [0, 0.72, 4.1];
        targetLook = [0, 0.28, -0.95];
      } else {
        // Scene 5: Environment Reveal — locks smoothly onto exact MainHubCommandCenter camera pose
        targetCam = [0, 0.68, 4.25];
        targetLook = [0, 0.25, -0.8];
      }
    }

    dampVector3(state.camera.position, targetCam, 3.2, dt);
    dampVector3(lookAtVec.current, targetLook, 3.5, dt);
    state.camera.lookAt(lookAtVec.current);

    // Lighting progression
    const wakeFactor = smoothstep(0.15, 1.8, t);
    const coreFactor = smoothstep(4.0, 6.2, t);
    const rackLightFactor = smoothstep(4.8, 6.8, t);

    if (centerLightRef.current) {
      centerLightRef.current.intensity = THREE.MathUtils.damp(
        centerLightRef.current.intensity,
        0.25 * wakeFactor + 1.65 * coreFactor,
        4,
        dt,
      );
    }
    if (leftLightRef.current) {
      leftLightRef.current.intensity = THREE.MathUtils.damp(
        leftLightRef.current.intensity,
        1.25 * rackLightFactor,
        4,
        dt,
      );
    }
    if (rightLightRef.current) {
      rightLightRef.current.intensity = THREE.MathUtils.damp(
        rightLightRef.current.intensity,
        1.25 * rackLightFactor,
        4,
        dt,
      );
    }

    // Scene 1 low-frequency awakening pulse ring on the floor
    if (awakeningPulseRef.current) {
      const pulseCycle = (t * 0.65) % 1;
      const pulseScale = 0.4 + pulseCycle * 3.2;
      awakeningPulseRef.current.scale.setScalar(pulseScale);
      const mat = awakeningPulseRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - pulseCycle) * 0.45 * smoothstep(0.1, 0.8, t) * (1 - smoothstep(4.5, 6.0, t));
    }

    // Scene 3: Progressive assembly of the central geodesic wireframe globe
    const sphereScale = smoothstep(3.8, 5.2, t);
    const wireOpacity = smoothstep(4.15, 5.8, t);
    const ringOpacity = smoothstep(4.6, 6.3, t);

    if (globeRootRef.current) {
      const s = Math.max(0.001, 0.55 + sphereScale * 0.45);
      globeRootRef.current.scale.setScalar(THREE.MathUtils.damp(globeRootRef.current.scale.x, s, 5, dt));
    }
    if (coreSphereMatRef.current) {
      coreSphereMatRef.current.opacity = 0.72 * sphereScale;
      coreSphereMatRef.current.emissiveIntensity = 0.22 * sphereScale;
    }
    if (innerLatticeMatRef.current) {
      innerLatticeMatRef.current.opacity = 0.22 * wireOpacity;
    }
    if (outerWireMatRef.current) {
      outerWireMatRef.current.opacity = 0.34 * wireOpacity;
    }
    if (vertexMatRef.current) {
      vertexMatRef.current.opacity = 0.85 * wireOpacity;
    }
    if (eqRingMatRef.current) {
      eqRingMatRef.current.opacity = 0.55 * ringOpacity;
    }
    if (incRingMatRef.current) {
      incRingMatRef.current.opacity = 0.42 * ringOpacity;
    }
    if (orbitalRingMatRef.current) {
      orbitalRingMatRef.current.opacity = 0.36 * ringOpacity;
    }
    if (particleMatRef.current) {
      particleMatRef.current.opacity = 0.58 * smoothstep(0.4, 2.0, t);
    }

    // Continuous smooth rotation matching MainHubCommandCenter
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

    // Console desk rises into position during Scene 3–5
    if (consoleGroupRef.current) {
      const consoleReady = smoothstep(5.0, 6.8, t);
      consoleGroupRef.current.position.y = -1.2 + consoleReady * 0.64; // Settles at -0.56
    }
  });

  return (
    <group>
      <ambientLight intensity={0.65} />
      <directionalLight position={[0, 5.5, 4]} intensity={1.15} color="#e0f2fe" />
      <pointLight ref={centerLightRef} position={[0, 0.9, -1.5]} intensity={0.1} color="#38bdf8" distance={8.5} />
      <pointLight ref={leftLightRef} position={[-3.4, 1.3, -0.2]} intensity={0} color="#38bdf8" distance={7.5} />
      <pointLight ref={rightLightRef} position={[3.4, 1.3, -0.2]} intensity={0} color="#8b5cf6" distance={7.5} />

      {/* Dark metallic floor plane */}
      <mesh position={[0, -0.84, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[18, 14]} />
        <meshStandardMaterial color="#040811" metalness={0.75} roughness={0.26} />
      </mesh>

      {/* Dual-density perspective floor grids */}
      <gridHelper args={[16, 32, '#1d3b66', '#0a1526']} position={[0, -0.825, 0]} />
      <gridHelper args={[10, 40, '#152c4f', '#081120']} position={[0, -0.82, -0.4]} />

      {/* Scene 1 Low-Frequency Awakening Pulse Ring */}
      <mesh ref={awakeningPulseRef} position={[0, -0.805, -1.65]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.92, 0.98, 64]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.35} side={THREE.DoubleSide} />
      </mesh>

      {/* Sub-Globe Floor Illumination Rings */}
      <group ref={floorGlowGroupRef} position={[0, -0.81, -1.65]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh>
          <circleGeometry args={[2.35, 64]} />
          <meshBasicMaterial color="#0284c7" transparent opacity={0.14} />
        </mesh>
        <mesh>
          <circleGeometry args={[1.35, 64]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.18} />
        </mesh>
        <mesh>
          <ringGeometry args={[1.62, 1.66, 64]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.5} />
        </mesh>
        <mesh>
          <ringGeometry args={[2.18, 2.21, 64]} />
          <meshBasicMaterial color="#8b5cf6" transparent opacity={0.35} />
        </mesh>
      </group>

      {/* Perspective floor energy conduits */}
      <Line
        points={[
          [-0.85, -0.805, 1.4],
          [-1.35, -0.805, -1.65],
        ]}
        color="#0284c7"
        lineWidth={1.3}
      />
      <Line
        points={[
          [0.85, -0.805, 1.4],
          [1.35, -0.805, -1.65],
        ]}
        color="#0284c7"
        lineWidth={1.3}
      />
      <Line
        points={[
          [-3.5, -0.805, -0.65],
          [-1.65, -0.805, -1.65],
        ]}
        color="#38bdf8"
        lineWidth={1.2}
      />
      <Line
        points={[
          [3.5, -0.805, -0.65],
          [1.65, -0.805, -1.65],
        ]}
        color="#8b5cf6"
        lineWidth={1.2}
      />

      {/* Symmetrical Left & Right 3D Server Racks */}
      <IntroServerRackBank side="left" timelineRef={timelineRef} />
      <IntroServerRackBank side="right" timelineRef={timelineRef} />

      {/* Overhead Curved Architectural Ribs */}
      {[-2.0, -0.7, 0.6, 1.9].map((z, i) => (
        <mesh key={i} position={[0, 2.42, z]}>
          <torusGeometry args={[4.55, 0.028, 8, 56, Math.PI]} />
          <meshStandardMaterial color="#16243a" metalness={0.65} roughness={0.32} />
        </mesh>
      ))}

      {/* Central Geodesic Wireframe Globe & Orbital Particle Cloud */}
      <group position={[0, 0.68, -1.68]}>
        <group ref={globeRootRef} scale={0.55}>
          <mesh>
            <sphereGeometry args={[1.22, 32, 32]} />
            <meshStandardMaterial
              ref={coreSphereMatRef}
              color="#040d1d"
              emissive="#0369a1"
              emissiveIntensity={0}
              roughness={0.4}
              metalness={0.3}
              transparent
              opacity={0}
            />
          </mesh>

          <mesh ref={innerLatticeRef} geometry={innerIcoGeo}>
            <meshBasicMaterial
              ref={innerLatticeMatRef}
              color="#8b5cf6"
              wireframe
              transparent
              opacity={0}
            />
          </mesh>

          <group ref={outerGlobeRef}>
            <mesh geometry={outerIcoGeo}>
              <meshBasicMaterial
                ref={outerWireMatRef}
                color="#38bdf8"
                wireframe
                transparent
                opacity={0}
              />
            </mesh>

            <points geometry={vertexPointsGeo}>
              <pointsMaterial
                ref={vertexMatRef}
                color="#7dd3fc"
                size={0.042}
                transparent
                opacity={0}
                sizeAttenuation
              />
            </points>

            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <ringGeometry args={[1.76, 1.785, 96]} />
              <meshBasicMaterial
                ref={eqRingMatRef}
                color="#67e8f9"
                side={THREE.DoubleSide}
                transparent
                opacity={0}
              />
            </mesh>

            <mesh rotation={[0.52, 0.34, 0]}>
              <ringGeometry args={[1.86, 1.88, 96]} />
              <meshBasicMaterial
                ref={incRingMatRef}
                color="#a78bfa"
                side={THREE.DoubleSide}
                transparent
                opacity={0}
              />
            </mesh>
          </group>

          <group ref={orbitalRingRef} rotation={[0.22, -0.18, 0]}>
            <mesh>
              <ringGeometry args={[2.04, 2.065, 96]} />
              <meshBasicMaterial
                ref={orbitalRingMatRef}
                color="#38bdf8"
                side={THREE.DoubleSide}
                transparent
                opacity={0}
              />
            </mesh>
            {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((ang, idx) => (
              <mesh
                key={idx}
                position={[Math.cos(ang) * 2.05, Math.sin(ang) * 2.05, 0]}
              >
                <sphereGeometry args={[0.032, 10, 10]} />
                <meshBasicMaterial color={idx % 2 === 0 ? '#67e8f9' : '#c4b5fd'} />
              </mesh>
            ))}
          </group>
        </group>

        {/* Gentle Orbital Particle Field (Awakens in Scene 1 and persists through Scene 5) */}
        <points ref={particleCloudRef} geometry={orbitalParticlesGeo}>
          <pointsMaterial
            ref={particleMatRef}
            color="#38bdf8"
            size={0.028}
            transparent
            opacity={0}
            sizeAttenuation
          />
        </points>
      </group>

      {/* Lower Foreground Control Console Bridge */}
      <group ref={consoleGroupRef} position={[0, -1.2, 1.52]}>
        <mesh position={[0, -0.14, 0]}>
          <boxGeometry args={[3.6, 0.28, 0.78]} />
          <meshStandardMaterial color="#091222" metalness={0.65} roughness={0.32} />
        </mesh>
        <BoxEdge args={[3.61, 0.285, 0.79]} color="#1e3a5f" position={[0, -0.14, 0]} />
        <Line
          points={[
            [-1.78, 0.01, 0.39],
            [1.78, 0.01, 0.39],
          ]}
          color="#38bdf8"
          lineWidth={1.8}
        />
      </group>
    </group>
  );
}

export function LaunchSequence({ onComplete }: { onComplete: () => void }) {
  const link = useEngine((s) => s.link);
  const snap = useEngine((s) => s.snapshot);
  const timelineRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);
  const soundRef = useRef<IntroSoundController | null>(null);
  const lastSceneRef = useRef<IntroSceneId>(1);

  const [activeScene, setActiveScene] = useState<IntroSceneId>(1);
  const [initStepIndex, setInitStepIndex] = useState<number>(0);
  const [initProgressPct, setInitProgressPct] = useState<number>(0);
  const [muted, setMuted] = useState<boolean>(true);
  const [exiting, setExiting] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);

  // Detect reduced motion preference
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const listener = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  // Initialize sound controller and clean up on unmount
  useEffect(() => {
    const ctrl = new IntroSoundController();
    soundRef.current = ctrl;
    return () => {
      ctrl.dispose();
      soundRef.current = null;
    };
  }, []);

  const finishIntro = useCallback(
    (targetPath?: string) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setExiting(true);
      setTimeout(() => {
        onComplete();
        if (targetPath) {
          navigate(targetPath);
        }
      }, 280);
    },
    [onComplete],
  );

  // Deterministic delta-time animation clock driving the 5 scenes
  useEffect(() => {
    let rafId = 0;
    let prevNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - prevNow) / 1000);
      prevNow = now;

      if (!completedRef.current) {
        timelineRef.current = Math.min(TOTAL_INTRO_DURATION_SEC, timelineRef.current + dt);
        const t = timelineRef.current;

        // Resolve active scene (1 .. 5)
        const nextScene: IntroSceneId =
          t < 2.0 ? 1 : t < 4.0 ? 2 : t < 7.0 ? 3 : t < 10.0 ? 4 : 5;

        if (nextScene !== lastSceneRef.current) {
          lastSceneRef.current = nextScene;
          setActiveScene(nextScene);
          soundRef.current?.triggerSceneTone(nextScene);
        }

        // Update Scene 4 initialization progress & 7 stages (t = 7.0s .. 10.0s)
        if (t >= 7.0 && t <= 10.2) {
          const norm = clamp01((t - 7.0) / 2.85);
          const pct = Math.round(norm * 100);
          const stepIdx = Math.min(
            INITIALIZATION_STAGES.length - 1,
            Math.floor(norm * INITIALIZATION_STAGES.length),
          );
          setInitProgressPct((prev) => (prev !== pct ? pct : prev));
          setInitStepIndex((prev) => (prev !== stepIdx ? stepIdx : prev));
        }

        // Automatically complete at the end of Scene 5 (12.2s) for seamless transition into Home Screen
        if (t >= TOTAL_INTRO_DURATION_SEC) {
          finishIntro();
          return;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [finishIntro]);

  const jumpToScene = (scene: SceneMeta) => {
    completedRef.current = false;
    setExiting(false);
    timelineRef.current = scene.startSec + 0.02;
    lastSceneRef.current = scene.id;
    setActiveScene(scene.id);
    if (scene.id === 4) {
      setInitProgressPct(0);
      setInitStepIndex(0);
    } else if (scene.id === 5) {
      setInitProgressPct(100);
      setInitStepIndex(INITIALIZATION_STAGES.length - 1);
    }
    soundRef.current?.triggerSceneTone(scene.id);
  };

  const handleRestartSequence = () => {
    const first = INTRO_SCENES[0]!;
    jumpToScene(first);
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    soundRef.current?.setMuted(nextMuted);
  };

  return (
    <motion.div
      className="cinematic-sequence-root"
      initial={{ opacity: 0 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
      {/* Persistent Full-Viewport 3D Virtualization Environment */}
      <div className="seq-canvas-wrap">
        <Canvas
          camera={{ position: [0, 0.32, 5.45], fov: 42 }}
          dpr={ADAPTIVE_DPR}
          gl={{ powerPreference: 'high-performance', antialias: true }}
        >
          <color attach="background" args={['#050912']} />
          <fog attach="fog" args={['#050912', 4.8, 12.2]} />
          <CinematicIntro3DScene timelineRef={timelineRef} reducedMotion={reducedMotion} />
        </Canvas>
      </div>

      {/* Top Controls Bar: 5-Scene Storyboard Timeline Pills + Audio Mute + Replay + Skip Intro */}
      <header className="seq-top-bar" aria-label="Intro Sequence Controls">
        <div className="seq-steps-pills">
          {INTRO_SCENES.map((sc) => {
            const isActive = activeScene === sc.id;
            const isDone = activeScene > sc.id;
            return (
              <button
                key={sc.id}
                type="button"
                className={`seq-step-pill ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                onClick={() => jumpToScene(sc)}
              >
                <span className="seq-step-code">{sc.code}</span>
                <span>{sc.title}</span>
              </button>
            );
          })}
        </div>

        <div className="seq-top-actions">
          <button
            type="button"
            className="seq-icon-pill-btn"
            onClick={handleToggleMute}
            title={muted ? 'Enable Subtle Ambient Startup Audio' : 'Mute Startup Audio'}
            aria-label={muted ? 'Unmute startup audio' : 'Mute startup audio'}
          >
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            <span>{muted ? 'Audio Muted' : 'Audio Active'}</span>
          </button>

          <button
            type="button"
            className="seq-icon-pill-btn"
            onClick={handleRestartSequence}
            title="Restart Intro Sequence from Scene 01"
          >
            <RotateCcw size={13} />
            <span>Restart</span>
          </button>

          <button
            type="button"
            className="seq-skip-btn"
            onClick={() => finishIntro()}
          >
            <span>Skip Intro</span>
            <SkipForward size={13} />
          </button>
        </div>
      </header>

      {/* Scene-Specific Cinematic Overlays (Scenes 1 -> 2 -> 3 -> 4 -> 5) */}
      <AnimatePresence mode="wait">
        {/* ===================================================================
            SCENE 1 — SYSTEM AWAKENING (0.0s – 2.0s)
            =================================================================== */}
        {activeScene === 1 && (
          <motion.div
            key="scene-1-awakening"
            className="seq-overlay-stage scene-awakening"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Emerging geometric horizon lines & low-frequency pulse reticle */}
            <div className="awakening-geometric-frame" aria-hidden>
              <div className="awakening-pulse-ring outer" />
              <div className="awakening-pulse-ring inner" />
              <div className="awakening-axis-h" />
              <div className="awakening-axis-v" />
            </div>

            <div className="awakening-status-Readout mono">
              <span className="awakening-dot" />
              <span>SYSTEM AWAKENING · VIRTUAL COMPUTING SUBSTRATE ONLINE</span>
            </div>
          </motion.div>
        )}

        {/* ===================================================================
            SCENE 2 — VIRTUSIM LOGO REVEAL (2.0s – 4.0s)
            =================================================================== */}
        {activeScene === 2 && (
          <motion.div
            key="scene-2-logo"
            className="seq-overlay-stage scene-logo-reveal"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.03 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="logo-reveal-card">
              <div className="logo-reveal-sweep" aria-hidden />
              <motion.div
                className="launch-cube-wrap"
                initial={{ scale: 0.84, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}
              >
                <VirtusimCubeLogo size={96} animated />
              </motion.div>
              <motion.h1
                className="launch-brand-title"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
              >
                VIRTUSIM
              </motion.h1>
              <motion.p
                className="launch-brand-subtitle"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                Virtualization Intelligence &amp; Resource Simulation System
              </motion.p>
            </div>
          </motion.div>
        )}

        {/* ===================================================================
            SCENE 3 — VIRTUALIZATION CORE FORMATION (4.0s – 7.0s)
            =================================================================== */}
        {activeScene === 3 && (
          <motion.div
            key="scene-3-core"
            className="seq-overlay-stage scene-core-formation"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="core-formation-hud">
              <div className="core-formation-header">
                <Cpu size={14} className="cyan-icon" />
                <span className="mono">SCENE 03 // VIRTUALIZATION CORE &amp; RACK TOPOLOGY FORMATION</span>
              </div>
              <div className="core-formation-pills mono">
                <span className="cf-pill active">Geodesic Core Mesh</span>
                <span className="cf-pill active">Orbital Telemetry Rings</span>
                <span className="cf-pill active">Symmetrical Server Racks</span>
                <span className="cf-pill active">Perspective Grid Matrix</span>
              </div>
            </div>
          </motion.div>
        )}

        {/* ===================================================================
            SCENE 4 — VIRTUALIZATION INITIALIZATION (7.0s – 10.0s)
            =================================================================== */}
        {activeScene === 4 && (
          <motion.div
            key="scene-4-init"
            className="seq-overlay-stage scene-initialization"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="init-sequence-panel">
              <div className="init-panel-top">
                <div className="init-panel-title-group">
                  <span className="init-panel-eyebrow mono">
                    VISUAL STARTUP SEQUENCE · PURE SOFTWARE SIMULATION
                  </span>
                  <h2 className="init-panel-title">Virtualization Platform Initialization</h2>
                </div>
                <div className="init-panel-pct mono">{initProgressPct}%</div>
              </div>

              <div className="startup-progress-track">
                <div
                  className="startup-progress-fill"
                  style={{ width: `${initProgressPct}%` }}
                />
              </div>

              <div className="init-stages-list" role="status" aria-live="polite">
                {INITIALIZATION_STAGES.map((label, idx) => {
                  const isCompleted = idx < initStepIndex || initProgressPct >= 100;
                  const isCurrent = idx === initStepIndex && initProgressPct < 100;
                  return (
                    <div
                      key={label}
                      className={`init-stage-row ${
                        isCompleted ? 'completed' : isCurrent ? 'current' : 'pending'
                      }`}
                    >
                      <span className="init-stage-indicator">
                        {isCompleted ? (
                          <Check size={11} strokeWidth={2.6} />
                        ) : isCurrent ? (
                          <i className="init-stage-pulse" />
                        ) : (
                          <i className="init-stage-dot" />
                        )}
                      </span>
                      <span className="init-stage-text">{label}</span>
                      <span className="init-stage-state mono">
                        {isCompleted ? 'OK' : isCurrent ? 'ACTIVE' : 'WAIT'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="init-panel-footer mono">
                <span>ENGINE LINK: {link.toUpperCase()}</span>
                <span>·</span>
                <span>
                  {snap
                    ? `${snap.hosts.length} HOSTS · ${snap.hosts.reduce((acc, h) => acc + h.cores.length, 0)} CORES · ${snap.vms.length} VMs (SIMULATED)`
                    : 'ENGINE STANDBY · AWAITING TOPOLOGY'}
                </span>
              </div>
            </div>
          </motion.div>
        )}

        {/* ===================================================================
            SCENE 5 — ENVIRONMENT REVEAL (10.0s – 12.2s)
            Aligns with the exact Home Screen welcome composition for a zero-jump handoff
            =================================================================== */}
        {activeScene === 5 && (
          <motion.div
            key="scene-5-reveal"
            className="seq-overlay-stage scene-env-reveal"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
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
                  onClick={() => finishIntro('/labs')}
                >
                  <span>Choose a Laboratory</span>
                  <ArrowRight size={15} />
                </button>
                <button
                  type="button"
                  className="hub-secondary-cta"
                  onClick={() => finishIntro('/labs/cpu-virtualization')}
                >
                  <Play size={13} />
                  <span>Launch CPU Virtualization Lab</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
