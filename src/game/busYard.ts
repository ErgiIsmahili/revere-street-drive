/** The school bus yard by the railroad off Revere Beach Parkway: three rows of small yellow buses, as in the USGS aerial photos. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTerrainHeight } from '../data/elevation';
import { seeded } from './landmarkKit';
import { buildChunkedInstancedMesh, type InstancedPlacement, type SpatialChunkManager } from './spatialChunks';
import type { SpatialColliderGrid } from './spatialGrid';

type Pt = [number, number];
/** Middle of the first and of the last bus in each row, and how many are white. */
const ROWS: { a: Pt; b: Pt; white: number }[] = [
  { a: [-755, 1672.5], b: [-794, 1762.5], white: 0 },
  { a: [-737.6, 1682], b: [-718.6, 1751.5], white: 0.04 },
  { a: [-752, 1711], b: [-763, 1747], white: 0 },
  { a: [-745, 1731], b: [-751.5, 1752], white: 1 },
];
const GAP = 2.95;

/** Boxes given by width, height, length and middle, as one shape. The nose looks along +z. */
const boxes = (parts: number[][], more: THREE.BufferGeometry[] = []): THREE.BufferGeometry =>
  mergeGeometries([...parts.map(([w, h, l, x, y, z]) => new THREE.BoxGeometry(w, h, l).translate(x, y, z)), ...more])!;

export function buildBusYard(parent: THREE.Group, chunkMgr: SpatialChunkManager, collider: SpatialColliderGrid): void {
  const body = boxes([[2.25, 1.75, 5.3, 0, 1.72, -0.75], [2.1, 0.12, 5.1, 0, 2.64, -0.75], [1.9, 0.85, 1.35, 0, 1.18, 2.5], [2.2, 0.95, 0.5, 0, 1.3, 1.9]]);
  const dark = boxes([
    [2.29, 0.6, 4.5, 0, 2.05, -0.9], [1.95, 0.7, 0.06, 0, 2.05, 1.92], [2.3, 0.09, 5.32, 0, 1.55, -0.75], [2.3, 0.09, 5.32, 0, 1.2, -0.75], [1.8, 0.62, 0.06, 0, 2.1, -3.41],
    [2.05, 0.22, 0.2, 0, 0.72, 3.25], [2.2, 0.22, 0.2, 0, 0.72, -3.5], [1.6, 0.3, 5.6, 0, 0.75, -0.4],
  ], [[-0.98, 2.35], [0.98, 2.35], [-0.98, -2.2], [0.98, -2.2]].map(([x, z]) => new THREE.CylinderGeometry(0.4, 0.4, 0.28, 14).rotateZ(Math.PI / 2).translate(x, 0.4, z)));
  const rnd = seeded(31);
  const spots: InstancedPlacement[] = [];
  for (const { a, b, white } of ROWS) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.round(l / GAP);
    const turn = Math.atan2(b[1] - a[1], -(b[0] - a[0]));
    for (let k = 0; k <= n; k++) {
      if (rnd() < 0.05) continue;
      const [x, z] = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      const s = 0.96 + rnd() * 0.06;
      const colorHex = rnd() < white ? 0xe9eae7 : 0xe8a413;
      spots.push({ x: x + (rnd() - 0.5) * 0.3, y: getTerrainHeight(x, z) + 0.05, z: z + (rnd() - 0.5) * 0.3, ry: turn + (rnd() - 0.5) * 0.05, sx: s, sy: s, sz: s, colorHex });
    }
    const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const corner = (t: number, o: number): Pt => [a[0] + ux * t - uz * o, a[1] + uz * t + ux * o];
    const ring = [corner(-1.4, -3.3), corner(l + 1.4, -3.3), corner(l + 1.4, 3.3), corner(-1.4, 3.3)];
    ring.forEach((p, i) => collider.addBarrierSegment(...p, ...ring[(i + 1) % 4]));
  }
  const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.1 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x1a1d20, roughness: 0.4, metalness: 0.2 });
  buildChunkedInstancedMesh(body, paint, spots, parent, chunkMgr, { maxDist: 700, shadowDist: 90, castShadow: true, useColors: true });
  buildChunkedInstancedMesh(dark, trim, spots.map((s) => ({ ...s, colorHex: undefined })), parent, chunkMgr, { maxDist: 420 });
}
