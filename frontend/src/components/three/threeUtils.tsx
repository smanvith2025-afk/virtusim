import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useFrame, useThree } from '@react-three/fiber';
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

/**
 * React 19 & StrictMode safe 3D HTML overlay projection helper.
 * Replaces @react-three/drei <Html> to avoid synchronous unmount warnings and
 * NotFoundError: removeChild during animated route/modal transitions.
 */
export function Html({
  position = [0, 0, 0],
  center = false,
  distanceFactor,
  style,
  children,
}: {
  position?: [number, number, number];
  center?: boolean;
  distanceFactor?: number;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const elRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<Root | null>(null);
  const tmpVec = useRef(new THREE.Vector3());
  const worldVec = useRef(new THREE.Vector3());
  const { gl, camera, size, scene } = useThree();

  const updatePosition = () => {
    const grp = groupRef.current;
    const el = elRef.current;
    if (!grp || !el || size.width <= 0 || size.height <= 0) return;

    grp.updateWorldMatrix(true, false);
    worldVec.current.setFromMatrixPosition(grp.matrixWorld);
    tmpVec.current.copy(worldVec.current).project(camera);

    if (tmpVec.current.z > 1 || tmpVec.current.z < -1) {
      el.style.display = 'none';
      return;
    }

    const x = (tmpVec.current.x * 0.5 + 0.5) * size.width;
    const y = (-tmpVec.current.y * 0.5 + 0.5) * size.height;

    let scale = 1;
    if (distanceFactor) {
      const dist = worldVec.current.distanceTo(camera.position);
      scale = Math.min(1.25, Math.max(0.68, (distanceFactor * 0.36) / Math.max(1.5, dist)));
    }

    el.style.display = 'block';
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) ${
      center ? 'translate(-50%, -50%) ' : ''
    }${scale !== 1 ? `scale(${scale.toFixed(3)})` : ''}`;
  };

  useLayoutEffect(() => {
    const parent = gl.domElement?.parentElement;
    if (!parent) return;

    const el = document.createElement('div');
    el.style.position = 'absolute';
    el.style.top = '0';
    el.style.left = '0';
    el.style.zIndex = '4';
    el.style.pointerEvents = 'none';
    el.style.willChange = 'transform';
    parent.appendChild(el);

    const root = createRoot(el);
    elRef.current = el;
    rootRef.current = root;

    scene.updateMatrixWorld();
    updatePosition();

    return () => {
      elRef.current = null;
      rootRef.current = null;
      el.remove();
      setTimeout(() => {
        try {
          root.unmount();
        } catch {
          // Ignore unmount race if already torn down
        }
      }, 0);
    };
  }, [gl]);

  useEffect(() => {
    if (!rootRef.current) return;
    rootRef.current.render(
      <div style={{ pointerEvents: 'auto', ...style }}>{children}</div>,
    );
  }, [children, style]);

  useFrame(() => {
    updatePosition();
  });

  return <group ref={groupRef} position={position} />;
}
