import { useMemo } from 'react';
import * as THREE from 'three';

/** Adaptive DPR ceiling that balances crisp anti-aliased edges with consistent 60 FPS fill-rate. */
export const ADAPTIVE_DPR: [number, number] = [1, 1.75];

/** Shared cache of EdgesGeometry keyed by box dimensions so 3D scenes never allocate geometries per render. */
const edgesCache = new Map<string, THREE.EdgesGeometry>();

export function getCachedBoxEdges(w: number, h: number, d: number): THREE.EdgesGeometry {
  const key = `${w.toFixed(4)}:${h.toFixed(4)}:${d.toFixed(4)}`;
  let geom = edgesCache.get(key);
  if (!geom) {
    const box = new THREE.BoxGeometry(w, h, d);
    geom = new THREE.EdgesGeometry(box);
    box.dispose();
    edgesCache.set(key, geom);
  }
  return geom;
}

/** Reusable wireframe edge highlight box that reuses cached EdgesGeometry. */
export function BoxEdge({
  args,
  color,
  position,
  opacity = 1,
}: {
  args: [number, number, number];
  color: string;
  position?: [number, number, number];
  opacity?: number;
}) {
  const geom = useMemo(() => getCachedBoxEdges(args[0], args[1], args[2]), [args[0], args[1], args[2]]);
  return (
    <lineSegments geometry={geom} position={position}>
      <lineBasicMaterial color={color} transparent={opacity < 1} opacity={opacity} />
    </lineSegments>
  );
}

/** Delta-time frame-rate-independent Vector3 damping helper. */
export function dampVector3(
  vec: THREE.Vector3,
  target: [number, number, number],
  lambda: number,
  delta: number,
) {
  const dt = Math.min(delta, 0.1);
  vec.x = THREE.MathUtils.damp(vec.x, target[0], lambda, dt);
  vec.y = THREE.MathUtils.damp(vec.y, target[1], lambda, dt);
  vec.z = THREE.MathUtils.damp(vec.z, target[2], lambda, dt);
}

/** Delta-time frame-rate-independent scalar damping helper. */
export function dampScalar(
  current: number,
  target: number,
  lambda: number,
  delta: number,
): number {
  const dt = Math.min(delta, 0.1);
  return THREE.MathUtils.damp(current, target, lambda, dt);
}
