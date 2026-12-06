import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import { motion } from 'framer-motion';
import * as THREE from 'three';
import { RotateCcw, SkipForward, Sparkles } from 'lucide-react';
import { ADAPTIVE_DPR, BoxEdge, dampVector3, Html } from '../three/threeUtils';
import { VirtusimCubeLogo } from './LaunchSequence';
import {
  getLabTransitionById,
  type LabTransitionConfig,
  type LabTransitionId,
} from './labTransitions';

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/* ============================================================================
   LAB 1 — CPU VIRTUALIZATION LAB 3D SCENE
   Central wireframe globe transforms into a processor structure; 8 CPU cores
   illuminate individually; 4 VM containers & 8 vCPUs appear above with animated
   vCPU-to-core mapping conduits as the camera moves into the CPU architecture.
   ============================================================================ */
function CpuLabTransitionScene({ progressRef }: { progressRef: React.MutableRefObject<number> }) {
  const globeRef = useRef<THREE.Mesh>(null);
  const dieGroupRef = useRef<THREE.Group>(null);
  const vmLayerRef = useRef<THREE.Group>(null);
  const coreMatsRef = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const packetGroupRef = useRef<THREE.Group>(null);
  const lookAtTarget = useRef(new THREE.Vector3(0, 0.15, 0));

  const coreCoords: [number, number, number][] = useMemo(
    () => [
      [-1.35, 0.08, -0.48],
      [-0.45, 0.08, -0.48],
      [0.45, 0.08, -0.48],
      [1.35, 0.08, -0.48],
      [-1.35, 0.08, 0.48],
      [-0.45, 0.08, 0.48],
      [0.45, 0.08, 0.48],
      [1.35, 0.08, 0.48],
    ],
    [],
  );

  const vmCoords: [number, number, number][] = useMemo(
    () => [
      [-1.35, 1.32, 0],
      [-0.45, 1.32, 0],
      [0.45, 1.32, 0],
      [1.35, 1.32, 0],
    ],
    [],
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const p = progressRef.current; // 0 .. 1

    // Camera glides smoothly from wide perspective into the processor + vCPU architecture
    dampVector3(
      state.camera.position,
      [0.35 * (1 - p), 1.85 - p * 0.45, 4.85 - p * 1.15],
      3.5,
      dt,
    );
    state.camera.lookAt(lookAtTarget.current);

    // Wireframe globe morphs/compresses into the processor substrate during p = 0..0.38
    if (globeRef.current) {
      const globeFade = 1 - smoothstep(0.08, 0.42, p);
      globeRef.current.rotation.y += dt * 1.2;
      globeRef.current.scale.setScalar(Math.max(0.01, globeFade * 1.35));
      const mat = globeRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = globeFade * 0.45;
    }

    // Physical CPU package scales in
    if (dieGroupRef.current) {
      const dieAppear = smoothstep(0.08, 0.45, p);
      dieGroupRef.current.scale.setScalar(0.72 + dieAppear * 0.28);
    }

    // Individual CPU cores C0..C7 illuminate sequentially
    for (let i = 0; i < coreCoords.length; i++) {
      const mat = coreMatsRef.current[i];
      if (!mat) continue;
      const coreWake = smoothstep(0.16 + i * 0.05, 0.42 + i * 0.05, p);
      mat.emissiveIntensity = 0.15 + coreWake * 0.85;
    }

    // Upper VM & vCPU layer descends into position
    if (vmLayerRef.current) {
      const vmAppear = smoothstep(0.28, 0.68, p);
      vmLayerRef.current.position.y = (1 - vmAppear) * 0.55;
      vmLayerRef.current.scale.setScalar(0.65 + vmAppear * 0.35);
    }

    // Animated vCPU-to-pCPU dispatch packets traveling along the mapping conduits
    if (packetGroupRef.current) {
      packetGroupRef.current.children.forEach((pkt, idx) => {
        const cPos = coreCoords[idx]!;
        const vPos = vmCoords[Math.floor(idx / 2)]!;
        const cycle = (p * 3.2 + idx * 0.17) % 1;
        pkt.position.set(
          THREE.MathUtils.lerp(vPos[0], cPos[0], cycle),
          THREE.MathUtils.lerp(1.02, 0.16, cycle),
          THREE.MathUtils.lerp(vPos[2], cPos[2], cycle),
        );
      });
    }
  });

  return (
    <group>
      <gridHelper args={[14, 28, '#1e3a5f', '#0a1426']} position={[0, -0.62, 0]} />

      {/* Initial Wireframe Globe that transforms into the CPU architecture */}
      <mesh ref={globeRef} position={[0, 0.45, 0]}>
        <icosahedronGeometry args={[1.25, 2]} />
        <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.45} />
      </mesh>

      {/* Physical Processor Package & 8 Individual Core Units */}
      <group ref={dieGroupRef} position={[0, -0.35, 0]}>
        <mesh position={[0, -0.1, 0]}>
          <boxGeometry args={[4.1, 0.14, 2.25]} />
          <meshStandardMaterial color="#0b1528" metalness={0.65} roughness={0.32} />
        </mesh>
        <BoxEdge args={[4.12, 0.145, 2.27]} color="#f59e0b" position={[0, -0.1, 0]} />

        {coreCoords.map((pos, idx) => {
          const isViolet = idx % 3 === 1;
          const isAmber = idx === 0 || idx === 5;
          const col = isAmber ? '#f59e0b' : isViolet ? '#8b5cf6' : '#38bdf8';
          return (
            <group key={idx} position={pos}>
              <mesh>
                <boxGeometry args={[0.74, 0.14, 0.72]} />
                <meshStandardMaterial
                  ref={(el) => {
                    coreMatsRef.current[idx] = el;
                  }}
                  color="#10203a"
                  emissive={col}
                  emissiveIntensity={0.2}
                  metalness={0.55}
                  roughness={0.3}
                />
              </mesh>
              <BoxEdge args={[0.75, 0.145, 0.73]} color={col} />
              <Html position={[0, 0.12, 0]} center style={{ pointerEvents: 'none' }}>
                <span className="lt-scene-tag mono">C{idx}</span>
              </Html>
            </group>
          );
        })}
      </group>

      {/* Upper Virtualization Layer: 4 VM Containers & 8 vCPU Nodes */}
      <group ref={vmLayerRef}>
        {vmCoords.map((vPos, vmIdx) => (
          <group key={vmIdx} position={vPos}>
            <mesh>
              <boxGeometry args={[0.72, 0.36, 0.56]} />
              <meshStandardMaterial
                color={vmIdx % 2 === 0 ? '#0ea5e9' : '#8b5cf6'}
                emissive={vmIdx % 2 === 0 ? '#0284c7' : '#6d28d9'}
                emissiveIntensity={0.45}
                transparent
                opacity={0.78}
              />
            </mesh>
            <BoxEdge args={[0.73, 0.37, 0.57]} color="#7dd3fc" />
            <Html position={[0, 0.28, 0]} center style={{ pointerEvents: 'none' }}>
              <span className="lt-scene-tag cyan mono">VM-0{vmIdx + 1}</span>
            </Html>

            {/* 2 smaller vCPU nodes underneath each VM */}
            {[-0.18, 0.18].map((dx, vcIdx) => (
              <mesh key={vcIdx} position={[dx, -0.32, 0]}>
                <octahedronGeometry args={[0.09, 0]} />
                <meshStandardMaterial color="#67e8f9" emissive="#38bdf8" emissiveIntensity={0.9} />
              </mesh>
            ))}
          </group>
        ))}

        {/* vCPU-to-Core Mapping Conduits */}
        {coreCoords.map((cPos, idx) => {
          const vPos = vmCoords[Math.floor(idx / 2)]!;
          const vcpuOffset = idx % 2 === 0 ? -0.18 : 0.18;
          return (
            <Line
              key={idx}
              points={[
                [vPos[0] + vcpuOffset, 1.0, vPos[2]],
                [(vPos[0] + cPos[0]) * 0.5, 0.35, cPos[2] * 0.5],
                [cPos[0], -0.25, cPos[2]],
              ]}
              color={idx % 2 === 0 ? '#38bdf8' : '#a78bfa'}
              lineWidth={1.6}
              dashed
              dashScale={5}
            />
          );
        })}
      </group>

      {/* Traveling mapping pulses */}
      <group ref={packetGroupRef}>
        {coreCoords.map((_, idx) => (
          <mesh key={idx}>
            <sphereGeometry args={[0.045, 10, 10]} />
            <meshBasicMaterial color={idx % 2 === 0 ? '#67e8f9' : '#fbbf24'} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/* ============================================================================
   LAB 2 — MEMORY VIRTUALIZATION LAB 3D SCENE
   Layered GVA -> GPA (TLB + EPT Page Tables) -> HPA memory structures with
   animated address translation beams and memory access traversal.
   ============================================================================ */
function MemoryLabTransitionScene({ progressRef }: { progressRef: React.MutableRefObject<number> }) {
  const gvaRef = useRef<THREE.Group>(null);
  const gpaRef = useRef<THREE.Group>(null);
  const hpaRef = useRef<THREE.Group>(null);
  const probeRef = useRef<THREE.Mesh>(null);
  const lookAtTarget = useRef(new THREE.Vector3(0, 0.05, 0));

  const pageBlocks = useMemo(
    () => [
      [-1.1, 0, -0.42],
      [-0.36, 0, -0.42],
      [0.36, 0, -0.42],
      [1.1, 0, -0.42],
      [-1.1, 0, 0.42],
      [-0.36, 0, 0.42],
      [0.36, 0, 0.42],
      [1.1, 0, 0.42],
    ] as [number, number, number][],
    [],
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const p = progressRef.current;

    dampVector3(state.camera.position, [1.85 - p * 0.55, 1.55, 4.45 - p * 0.85], 3.5, dt);
    state.camera.lookAt(lookAtTarget.current);

    if (gvaRef.current) {
      const s = smoothstep(0.05, 0.42, p);
      gvaRef.current.position.y = 0.95 + (1 - s) * 0.4;
      gvaRef.current.scale.setScalar(0.75 + s * 0.25);
    }
    if (gpaRef.current) {
      const s = smoothstep(0.18, 0.55, p);
      gpaRef.current.position.y = 0.05;
      gpaRef.current.scale.setScalar(0.75 + s * 0.25);
    }
    if (hpaRef.current) {
      const s = smoothstep(0.3, 0.68, p);
      hpaRef.current.position.y = -0.85 - (1 - s) * 0.35;
      hpaRef.current.scale.setScalar(0.75 + s * 0.25);
    }

    // Animated memory translation probe moving GVA -> TLB/GPA -> HPA
    if (probeRef.current) {
      const cycle = (p * 2.4) % 1;
      probeRef.current.position.set(
        -0.36 + cycle * 0.72,
        0.95 - cycle * 1.8,
        -0.42 + cycle * 0.84,
      );
    }
  });

  return (
    <group>
      <gridHelper args={[14, 28, '#163252', '#091324']} position={[0, -1.25, 0]} />

      {/* TOP LAYER: Guest Virtual Address Space (GVA) */}
      <group ref={gvaRef} position={[0, 0.95, 0]}>
        <mesh>
          <boxGeometry args={[3.4, 0.06, 1.7]} />
          <meshStandardMaterial color="#0c2038" transparent opacity={0.72} />
        </mesh>
        <BoxEdge args={[3.41, 0.065, 1.71]} color="#38bdf8" />
        {pageBlocks.slice(0, 4).map((pos, i) => (
          <mesh key={i} position={[pos[0], 0.08, 0]}>
            <boxGeometry args={[0.56, 0.09, 0.62]} />
            <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.6} />
          </mesh>
        ))}
        <Html position={[-1.95, 0, 0]} center style={{ pointerEvents: 'none' }}>
          <span className="lt-scene-tag cyan mono">GVA (Guest Virtual)</span>
        </Html>
      </group>

      {/* MIDDLE LAYER: Guest Physical Address (GPA) + TLB & EPT Page Table Walk */}
      <group ref={gpaRef} position={[0, 0.05, 0]}>
        <mesh>
          <boxGeometry args={[3.4, 0.06, 1.7]} />
          <meshStandardMaterial color="#181b3a" transparent opacity={0.76} />
        </mesh>
        <BoxEdge args={[3.41, 0.065, 1.71]} color="#8b5cf6" />
        {pageBlocks.map((pos, i) => (
          <mesh key={i} position={[pos[0], 0.07, pos[2]]}>
            <boxGeometry args={[0.54, 0.07, 0.54]} />
            <meshStandardMaterial
              color={i === 1 || i === 6 ? '#22d3ee' : '#8b5cf6'}
              emissive={i === 1 || i === 6 ? '#22d3ee' : '#6d28d9'}
              emissiveIntensity={i === 1 || i === 6 ? 0.95 : 0.45}
            />
          </mesh>
        ))}
        <Html position={[-1.95, 0, 0]} center style={{ pointerEvents: 'none' }}>
          <span className="lt-scene-tag violet mono">GPA · TLB &amp; EPT Page Tables</span>
        </Html>
      </group>

      {/* BOTTOM LAYER: Host Physical Memory (HPA) */}
      <group ref={hpaRef} position={[0, -0.85, 0]}>
        <mesh>
          <boxGeometry args={[3.4, 0.1, 1.7]} />
          <meshStandardMaterial color="#091628" metalness={0.6} roughness={0.32} />
        </mesh>
        <BoxEdge args={[3.41, 0.105, 1.71]} color="#22d3ee" />
        {pageBlocks.map((pos, i) => (
          <mesh key={i} position={[pos[0], 0.09, pos[2]]}>
            <boxGeometry args={[0.58, 0.09, 0.58]} />
            <meshStandardMaterial color="#0e7490" emissive="#22d3ee" emissiveIntensity={0.5} />
          </mesh>
        ))}
        <Html position={[-1.95, 0, 0]} center style={{ pointerEvents: 'none' }}>
          <span className="lt-scene-tag cyan mono">HPA (Host Physical RAM)</span>
        </Html>
      </group>

      {/* Address Translation Conduits (GVA -> GPA -> HPA) */}
      {[
        [
          [-1.1, 0.95, 0],
          [-0.36, 0.05, -0.42],
          [0.36, -0.85, 0.42],
        ],
        [
          [-0.36, 0.95, 0],
          [0.36, 0.05, 0.42],
          [1.1, -0.85, -0.42],
        ],
        [
          [0.36, 0.95, 0],
          [-1.1, 0.05, 0.42],
          [-0.36, -0.85, -0.42],
        ],
      ].map((pts, idx) => (
        <Line
          key={idx}
          points={pts as [number, number, number][]}
          color={idx === 0 ? '#22d3ee' : '#a78bfa'}
          lineWidth={2}
          dashed
          dashScale={5}
        />
      ))}

      {/* Active Address Translation Probe */}
      <mesh ref={probeRef}>
        <sphereGeometry args={[0.075, 14, 14]} />
        <meshBasicMaterial color="#67e8f9" />
      </mesh>
    </group>
  );
}

/* ============================================================================
   LAB 3 — CPU SCHEDULER LAB 3D SCENE
   Workload burst blocks enter scheduling queues (FCFS, Round Robin, Priority),
   move across the dispatcher toward CPU cores, and form Gantt execution timelines.
   ============================================================================ */
function SchedulerLabTransitionScene({ progressRef }: { progressRef: React.MutableRefObject<number> }) {
  const workloadRefs = useRef<(THREE.Mesh | null)[]>([]);
  const ganttRefs = useRef<(THREE.Mesh | null)[]>([]);
  const lookAtTarget = useRef(new THREE.Vector3(0, 0.05, 0));

  const queueLanes = useMemo(
    () => [
      { y: 0.72, label: 'FCFS / SJF Queue', color: '#38bdf8' },
      { y: 0.22, label: 'Round Robin (Quantum)', color: '#a855f7' },
      { y: -0.28, label: 'Priority / WFQ', color: '#34d399' },
    ],
    [],
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const p = progressRef.current;

    dampVector3(state.camera.position, [0, 1.15 - p * 0.25, 4.75 - p * 0.95], 3.5, dt);
    state.camera.lookAt(lookAtTarget.current);

    // Animate workload blocks sliding through queues toward the CPU core bank
    workloadRefs.current.forEach((mesh, idx) => {
      if (!mesh) return;
      const laneIdx = idx % 3;
      const offset = Math.floor(idx / 3) * 0.35;
      const travel = ((p * 1.9 + offset) % 1) * 3.2;
      mesh.position.x = -1.95 + travel;
      mesh.position.y = queueLanes[laneIdx]!.y;
    });

    // Progressive Gantt timeline bar formation along bottom track
    ganttRefs.current.forEach((bar, idx) => {
      if (!bar) return;
      const fill = smoothstep(0.15 + idx * 0.1, 0.65 + idx * 0.08, p);
      bar.scale.x = Math.max(0.05, fill);
    });
  });

  return (
    <group>
      <gridHelper args={[14, 28, '#1d3557', '#091324']} position={[0, -1.05, 0]} />

      {/* Left: 3 Scheduling Algorithm Queue Lanes */}
      {queueLanes.map((lane, idx) => (
        <group key={idx} position={[-1.25, lane.y, 0]}>
          <mesh>
            <boxGeometry args={[1.85, 0.26, 0.42]} />
            <meshStandardMaterial color="#0b1629" transparent opacity={0.75} />
          </mesh>
          <BoxEdge args={[1.86, 0.265, 0.425]} color={lane.color} />
          <Html position={[-0.95, 0.22, 0]} center style={{ pointerEvents: 'none' }}>
            <span className="lt-scene-tag mono" style={{ borderColor: lane.color }}>
              {lane.label}
            </span>
          </Html>
        </group>
      ))}

      {/* Moving Workload Burst Blocks */}
      {Array.from({ length: 6 }, (_, idx) => {
        const lane = queueLanes[idx % 3]!;
        return (
          <mesh
            key={idx}
            ref={(el) => {
              workloadRefs.current[idx] = el;
            }}
            position={[-1.8, lane.y, 0]}
          >
            <boxGeometry args={[0.34, 0.16, 0.28]} />
            <meshStandardMaterial color={lane.color} emissive={lane.color} emissiveIntensity={0.85} />
          </mesh>
        );
      })}

      {/* Center: Hypervisor Dispatcher Node */}
      <group position={[0.15, 0.22, 0]}>
        <mesh>
          <octahedronGeometry args={[0.32, 1]} />
          <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.65} wireframe />
        </mesh>
        <Html position={[0, 0.46, 0]} center style={{ pointerEvents: 'none' }}>
          <span className="lt-scene-tag cyan mono">DISPATCHER</span>
        </Html>
      </group>

      {/* Right: 4 Physical Core Execution Targets */}
      {[0.78, 0.4, 0.02, -0.36].map((cy, idx) => (
        <group key={idx} position={[1.65, cy, 0]}>
          <mesh>
            <boxGeometry args={[0.68, 0.24, 0.48]} />
            <meshStandardMaterial color="#10223e" emissive="#38bdf8" emissiveIntensity={0.45} />
          </mesh>
          <BoxEdge args={[0.69, 0.245, 0.49]} color="#38bdf8" />
          <Html position={[0.52, 0, 0]} center style={{ pointerEvents: 'none' }}>
            <span className="lt-scene-tag mono">CORE {idx}</span>
          </Html>
        </group>
      ))}

      {/* Bottom: Forming Gantt Execution Timeline Bars */}
      <group position={[0, -0.78, 0.2]}>
        {[-1.35, -0.45, 0.45, 1.35].map((gx, idx) => (
          <mesh
            key={idx}
            ref={(el) => {
              ganttRefs.current[idx] = el;
            }}
            position={[gx, 0, 0]}
          >
            <boxGeometry args={[0.78, 0.11, 0.22]} />
            <meshStandardMaterial
              color={idx % 2 === 0 ? '#38bdf8' : '#a855f7'}
              emissive={idx % 2 === 0 ? '#38bdf8' : '#a855f7'}
              emissiveIntensity={0.75}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/* ============================================================================
   LAB 4 — VIRTUAL MACHINE MIGRATION LAB 3D SCENE
   Source Host (HOST-01) and Destination Host (HOST-02) connected by a migration
   conduit; memory-state pages stream across as the VM transitions to HOST-02.
   ============================================================================ */
function MigrationLabTransitionScene({ progressRef }: { progressRef: React.MutableRefObject<number> }) {
  const migratingVmRef = useRef<THREE.Group>(null);
  const packetRefs = useRef<(THREE.Mesh | null)[]>([]);
  const destHostRef = useRef<THREE.Group>(null);
  const lookAtTarget = useRef(new THREE.Vector3(0, 0.1, 0));

  const arcPoints = useMemo(() => {
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const x = THREE.MathUtils.lerp(-1.65, 1.65, t);
      const y = 0.25 + Math.sin(t * Math.PI) * 0.95;
      pts.push([x, y, 0]);
    }
    return pts;
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const p = progressRef.current;

    dampVector3(state.camera.position, [0, 1.35 - p * 0.2, 4.85 - p * 0.95], 3.4, dt);
    state.camera.lookAt(lookAtTarget.current);

    if (destHostRef.current) {
      const s = smoothstep(0.05, 0.35, p);
      destHostRef.current.scale.setScalar(0.75 + s * 0.25);
    }

    // Smoothly transition VM container along the parabolic migration bridge from Host 1 to Host 2
    if (migratingVmRef.current) {
      const mProg = smoothstep(0.18, 0.85, p);
      const x = THREE.MathUtils.lerp(-1.65, 1.65, mProg);
      const y = 0.25 + Math.sin(mProg * Math.PI) * 0.88;
      migratingVmRef.current.position.set(x, y, 0);
      migratingVmRef.current.rotation.y += dt * 0.8;
    }

    // Pre-copy memory state pages streaming along the conduit
    packetRefs.current.forEach((pkt, idx) => {
      if (!pkt) return;
      const t = (p * 2.8 + idx * 0.2) % 1;
      pkt.position.set(
        THREE.MathUtils.lerp(-1.65, 1.65, t),
        0.25 + Math.sin(t * Math.PI) * 0.95,
        0,
      );
    });
  });

  return (
    <group>
      <gridHelper args={[14, 28, '#1d3557', '#091324']} position={[0, -0.85, 0]} />

      {/* Left: Source Host (HOST-01) */}
      <group position={[-1.65, -0.35, 0]}>
        <mesh>
          <boxGeometry args={[1.65, 0.22, 1.35]} />
          <meshStandardMaterial color="#0c192e" metalness={0.6} roughness={0.32} />
        </mesh>
        <BoxEdge args={[1.66, 0.225, 1.36]} color="#38bdf8" />
        <Html position={[0, -0.28, 0.65]} center style={{ pointerEvents: 'none' }}>
          <span className="lt-scene-tag cyan mono">SOURCE // HOST-01</span>
        </Html>
      </group>

      {/* Right: Destination Host (HOST-02) */}
      <group ref={destHostRef} position={[1.65, -0.35, 0]}>
        <mesh>
          <boxGeometry args={[1.65, 0.22, 1.35]} />
          <meshStandardMaterial color="#141836" metalness={0.6} roughness={0.32} />
        </mesh>
        <BoxEdge args={[1.66, 0.225, 1.36]} color="#a78bfa" />
        <Html position={[0, -0.28, 0.65]} center style={{ pointerEvents: 'none' }}>
          <span className="lt-scene-tag violet mono">DESTINATION // HOST-02</span>
        </Html>
      </group>

      {/* Curved Migration Conduit Bridge */}
      <Line points={arcPoints} color="#67e8f9" lineWidth={2.2} dashed dashScale={4} />

      {/* Streaming Memory-State Pages */}
      {Array.from({ length: 5 }, (_, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            packetRefs.current[idx] = el;
          }}
        >
          <boxGeometry args={[0.11, 0.11, 0.11]} />
          <meshBasicMaterial color={idx % 2 === 0 ? '#67e8f9' : '#c4b5fd'} />
        </mesh>
      ))}

      {/* Migrating Virtual Machine Cube */}
      <group ref={migratingVmRef} position={[-1.65, 0.25, 0]}>
        <mesh>
          <boxGeometry args={[0.62, 0.52, 0.62]} />
          <meshStandardMaterial
            color="#0ea5e9"
            emissive="#38bdf8"
            emissiveIntensity={0.65}
            transparent
            opacity={0.85}
          />
        </mesh>
        <BoxEdge args={[0.63, 0.53, 0.63]} color="#e0f2fe" />
        <Html position={[0, 0.42, 0]} center style={{ pointerEvents: 'none' }}>
          <span className="lt-scene-tag cyan mono">VM-01 · STATE TRANSFER</span>
        </Html>
      </group>
    </group>
  );
}

/* ============================================================================
   LAB 5 — SECURITY & ISOLATION LAB 3D SCENE
   Multiple VM containers emerge with translucent isolation boundary shields,
   resource allocation partitions, and security verification indicators.
   ============================================================================ */
function SecurityLabTransitionScene({ progressRef }: { progressRef: React.MutableRefObject<number> }) {
  const shieldRefs = useRef<(THREE.Mesh | null)[]>([]);
  const groupRef = useRef<THREE.Group>(null);
  const lookAtTarget = useRef(new THREE.Vector3(0, 0.05, 0));

  const quadrants: [number, number, number][] = useMemo(
    () => [
      [-1.05, 0.15, -0.65],
      [1.05, 0.15, -0.65],
      [-1.05, 0.15, 0.65],
      [1.05, 0.15, 0.65],
    ],
    [],
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const p = progressRef.current;

    dampVector3(state.camera.position, [0, 1.95 - p * 0.35, 4.65 - p * 0.9], 3.4, dt);
    state.camera.lookAt(lookAtTarget.current);

    if (groupRef.current) {
      groupRef.current.rotation.y = Math.sin(p * Math.PI) * 0.18;
    }

    shieldRefs.current.forEach((shield, idx) => {
      if (!shield) return;
      const s = smoothstep(0.15 + idx * 0.08, 0.6 + idx * 0.08, p);
      shield.scale.setScalar(Math.max(0.01, s));
    });
  });

  return (
    <group ref={groupRef}>
      <gridHelper args={[14, 28, '#143840', '#081520']} position={[0, -0.75, 0]} />

      {/* Hypervisor Isolation Partition Walls */}
      <mesh position={[0, 0.1, 0]}>
        <boxGeometry args={[0.04, 0.95, 2.6]} />
        <meshStandardMaterial color="#34d399" emissive="#10b981" emissiveIntensity={0.5} transparent opacity={0.45} />
      </mesh>
      <mesh position={[0, 0.1, 0]}>
        <boxGeometry args={[3.4, 0.95, 0.04]} />
        <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.5} transparent opacity={0.45} />
      </mesh>

      {/* 4 Isolated Tenant VM Containers + Security Shields */}
      {quadrants.map((pos, idx) => (
        <group key={idx} position={pos}>
          {/* Inner VM Container */}
          <mesh>
            <boxGeometry args={[0.56, 0.44, 0.56]} />
            <meshStandardMaterial color="#0f2942" emissive="#38bdf8" emissiveIntensity={0.45} />
          </mesh>
          <BoxEdge args={[0.57, 0.45, 0.57]} color="#38bdf8" />

          {/* Outer Translucent Security Isolation Shield */}
          <mesh
            ref={(el) => {
              shieldRefs.current[idx] = el;
            }}
          >
            <octahedronGeometry args={[0.62, 1]} />
            <meshBasicMaterial color="#34d399" wireframe transparent opacity={0.55} />
          </mesh>

          <Html position={[0, 0.54, 0]} center style={{ pointerEvents: 'none' }}>
            <span className="lt-scene-tag emerald mono">VM-0{idx + 1} · ISOLATED</span>
          </Html>
        </group>
      ))}
    </group>
  );
}

/* ============================================================================
   ADDITIONAL SPECIALIZED LAB SCENES (VM Management, Analytics, Experiments)
   ============================================================================ */
function SpecializedLabTransitionScene({
  labId,
  progressRef,
}: {
  labId: LabTransitionId;
  progressRef: React.MutableRefObject<number>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const barRefs = useRef<(THREE.Mesh | null)[]>([]);
  const lookAtTarget = useRef(new THREE.Vector3(0, 0.1, 0));

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const p = progressRef.current;

    dampVector3(state.camera.position, [0, 1.45 - p * 0.25, 4.55 - p * 0.95], 3.5, dt);
    state.camera.lookAt(lookAtTarget.current);

    if (groupRef.current) {
      groupRef.current.rotation.y = (1 - p) * 0.35;
    }

    barRefs.current.forEach((bar, idx) => {
      if (!bar) return;
      const h = smoothstep(0.1 + idx * 0.07, 0.75, p) * (0.45 + (idx % 3) * 0.32);
      bar.scale.y = Math.max(0.1, h);
      bar.position.y = -0.35 + h * 0.5;
    });
  });

  const labels =
    labId === 'experiments'
      ? ['FCFS', 'RR', 'PRIO', 'SJF', 'SRTF']
      : labId === 'analytics'
      ? ['UTIL', 'WAIT', 'RESP', 'TURN', 'JAIN']
      : labId === 'paging'
      ? ['FIFO', 'LRU', 'OPT', 'CLOCK', 'KSM']
      : labId === 'storage'
      ? ['IDE', 'VIRTIO', 'NVME', 'DMA', 'COW']
      : labId === 'network'
      ? ['vSW', 'vNIC', 'VLAN', 'NAT', 'FLOW']
      : ['VM-01', 'VM-02', 'VM-03', 'VM-04', 'POOL'];

  return (
    <group ref={groupRef}>
      <gridHelper args={[14, 28, '#2d374c', '#181d2b']} position={[0, -0.65, 0]} />
      <mesh position={[0, -0.45, 0]}>
        <boxGeometry args={[4.2, 0.14, 2.1]} />
        <meshStandardMaterial color="#181c29" metalness={0.62} roughness={0.34} />
      </mesh>
      <BoxEdge args={[4.22, 0.145, 2.12]} color="#7aa3bf" position={[0, -0.45, 0]} />

      {[-1.5, -0.75, 0, 0.75, 1.5].map((x, idx) => (
        <group key={idx} position={[x, 0, 0]}>
          <mesh
            ref={(el) => {
              barRefs.current[idx] = el;
            }}
            position={[0, -0.1, 0]}
          >
            <boxGeometry args={[0.48, 1, 0.48]} />
            <meshStandardMaterial
              color={idx % 2 === 0 ? '#6d9aba' : '#8e7ec2'}
              emissive={idx % 2 === 0 ? '#4c7d9e' : '#6d5e9e'}
              emissiveIntensity={0.6}
            />
          </mesh>
          <Html position={[0, 0.65, 0]} center style={{ pointerEvents: 'none' }}>
            <span className="lt-scene-tag cyan mono">{labels[idx]}</span>
          </Html>
        </group>
      ))}
    </group>
  );
}

export function LabTransitionModal({
  labId,
  labTitle,
  labShortTitle,
  onComplete,
}: {
  labId?: LabTransitionId | string;
  labTitle?: string;
  labShortTitle?: string;
  onComplete: () => void;
}) {
  const config: LabTransitionConfig = useMemo(
    () => getLabTransitionById(labId ?? 'cpu'),
    [labId],
  );

  const progressRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);
  const [pct, setPct] = useState<number>(0);
  const [exiting, setExiting] = useState<boolean>(false);
  const [runNonce, setRunNonce] = useState<number>(0);

  const finishSafely = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setExiting(true);
    setTimeout(() => {
      onComplete();
    }, 220);
  }, [onComplete]);

  useEffect(() => {
    completedRef.current = false;
    setExiting(false);
    progressRef.current = 0;
    setPct(0);

    let rafId = 0;
    const start = performance.now();
    const duration = config.durationMs;

    const tick = (now: number) => {
      if (completedRef.current) return;
      const elapsed = now - start;
      const nextP = clamp01(elapsed / duration);
      progressRef.current = nextP;
      const nextPct = Math.round(nextP * 100);
      setPct((prev) => (prev !== nextPct ? nextPct : prev));

      if (nextP < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        finishSafely();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [config, runNonce, finishSafely]);

  const handleReplay = (e: React.MouseEvent) => {
    e.stopPropagation();
    completedRef.current = false;
    setRunNonce((n) => n + 1);
  };

  const resolvedTitle = config.introTitle || labTitle || 'VIRTUALIZATION LABORATORY';

  return (
    <motion.div
      className="lab-transition-overlay"
      role="dialog"
      aria-label={`Entering ${resolvedTitle}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      {/* Top Bar: VIRTUSIM Brand + Lab Code + Replay + Skip Transition */}
      <header className="lt-topbar">
        <div className="lt-brand-pill">
          <VirtusimCubeLogo size={22} />
          <span className="lt-brand-name">VIRTUSIM</span>
          <span className="lt-brand-sep">//</span>
          <span className="lt-lab-code mono" style={{ color: config.accentColor }}>
            {config.code} · {labShortTitle ?? config.shortChipTitle}
          </span>
        </div>

        <div className="lt-topbar-actions">
          <button type="button" className="seq-icon-pill-btn" onClick={handleReplay}>
            <RotateCcw size={13} />
            <span>Replay Intro</span>
          </button>
          <button
            type="button"
            className="seq-skip-btn"
            style={{ borderColor: config.accentColor }}
            onClick={finishSafely}
          >
            <span>Skip Transition</span>
            <SkipForward size={13} />
          </button>
        </div>
      </header>

      {/* Lab-Specific 3D React Three Fiber Scene */}
      <div className="lt-canvas-stage">
        <Canvas
          camera={{ position: [0, 1.65, 4.75], fov: 38 }}
          dpr={ADAPTIVE_DPR}
          gl={{ powerPreference: 'high-performance', antialias: true }}
        >
          <color attach="background" args={['#050912']} />
          <fog attach="fog" args={['#050912', 4.8, 12.5]} />
          <ambientLight intensity={0.7} />
          <directionalLight position={[4, 7, 5]} intensity={1.35} color="#f8fafc" />
          <pointLight position={[0, 1.4, 0]} intensity={1.6} color={config.accentColor} distance={8} />
          <pointLight position={[-2.5, 1.0, 2]} intensity={1.1} color={config.secondaryColor} distance={7} />

          {config.id === 'cpu' && <CpuLabTransitionScene progressRef={progressRef} />}
          {config.id === 'memory' && <MemoryLabTransitionScene progressRef={progressRef} />}
          {config.id === 'scheduler' && <SchedulerLabTransitionScene progressRef={progressRef} />}
          {config.id === 'migration' && <MigrationLabTransitionScene progressRef={progressRef} />}
          {config.id === 'security' && <SecurityLabTransitionScene progressRef={progressRef} />}
          {(config.id === 'vms' ||
            config.id === 'paging' ||
            config.id === 'storage' ||
            config.id === 'network' ||
            config.id === 'analytics' ||
            config.id === 'experiments' ||
            config.id === 'overview') && (
            <SpecializedLabTransitionScene labId={config.id} progressRef={progressRef} />
          )}
        </Canvas>
      </div>

      {/* Bottom Laboratory Introduction Banner & Progress Bar */}
      <motion.div
        className="lt-intro-dock"
        style={{ borderColor: `${config.accentColor}66` }}
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="lt-intro-meta-row">
          <span className="lt-intro-note mono" style={{ color: config.accentColor }}>
            <Sparkles size={11} />
            <span>{config.implementationNote}</span>
          </span>
          <span className="lt-intro-pct mono">{pct}%</span>
        </div>

        <h1 className="lt-intro-title">{config.introTitle}</h1>
        <p className="lt-intro-subtitle">{config.introSubtitle}</p>

        <div className="startup-progress-track">
          <div
            className="startup-progress-fill"
            style={{
              width: `${pct}%`,
              background: `linear-gradient(90deg, ${config.accentColor} 0%, ${config.secondaryColor} 100%)`,
            }}
          />
        </div>
      </motion.div>
    </motion.div>
  );
}
