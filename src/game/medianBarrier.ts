/** The concrete wall between the two directions of Route 1, where the state's aerial photo of 2025 shows it. */
import * as THREE from 'three';
import { getCrossingHeight } from '../data/elevation';
import { crossingAt } from '../data/crossings';
import { medianBarriers } from '../data/measuredStreets';
import type { SpatialColliderGrid } from './spatialGrid';

/** Half its width at each height (m): the usual shape, with a foot that turns wheels away. */
const SHAPE: [half: number, up: number][] = [
  [0.4, -0.3],
  [0.4, 0.1],
  [0.24, 0.35],
  [0.14, 1.05],
];
const ROUTE_1 = ['Northeast Expressway', 'Samuel R. Cutler Highway'];
/** The highway goes over some streets and under others. */
function height(x: number, z: number): number {
  const c = crossingAt(x, z);
  return getCrossingHeight(x, z, c !== null && !c.decks.some((d) => ROUTE_1.includes(d.street)));
}

/** Pieces it is poured in, and how many of them make one mesh. */
const PIECE = 6;
const PER_MESH = 40;

export function buildMedianBarriers(parent: THREE.Group, collider: SpatialColliderGrid): void {
  const concrete = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  for (const line of medianBarriers()) {
    const posts: { x: number; z: number; y: number }[] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const [[ax, az], [bx, bz]] = [line[i], line[i + 1]];
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / PIECE));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) {
        const [x, z] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
        posts.push({ x, z, y: height(x, z) });
      }
    }
    // Which way is across, at each joint
    const across = posts.map((_, i) => {
      const [a, b] = [posts[Math.max(0, i - 1)], posts[Math.min(posts.length - 1, i + 1)]];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return [-(b.z - a.z) / l, (b.x - a.x) / l];
    });
    for (let from = 0; from < posts.length - 1; from += PER_MESH) {
      const [position, color, index]: number[][] = [[], [], []];
      const face = (corners: number[][], shade: number): void => {
        const at = position.length / 3;
        for (const c of corners) {
          position.push(...c);
          color.push(shade, shade * 0.985, shade * 0.95);
        }
        index.push(at, at + 2, at + 1, at, at + 3, at + 2);
      };
      const to = Math.min(posts.length - 1, from + PER_MESH);
      for (let i = from; i < to; i++) {
        const shade = 0.66 + ((i * 37) % 11) * 0.008;
        const point = (j: number, half: number, up: number): number[] => [posts[j].x + across[j][0] * half, posts[j].y + up, posts[j].z + across[j][1] * half];
        for (let s = 0; s + 1 < SHAPE.length; s++) {
          const [[w0, h0], [w1, h1]] = [SHAPE[s], SHAPE[s + 1]];
          // Tires and salt keep the foot darker than the top
          const dark = shade * [0.8, 0.88, 1][s];
          face([point(i, w0, h0), point(i, w1, h1), point(i + 1, w1, h1), point(i + 1, w0, h0)], dark);
          face([point(i + 1, -w0, h0), point(i + 1, -w1, h1), point(i, -w1, h1), point(i, -w0, h0)], dark);
        }
        const [top, up] = SHAPE[SHAPE.length - 1];
        face([point(i, top, up), point(i, -top, up), point(i + 1, -top, up), point(i + 1, top, up)], shade * 1.06);
        if (i === 0 || i === posts.length - 2) {
          const [j, side] = i === 0 ? [0, 1] : [i + 1, -1];
          for (let s = 0; s + 1 < SHAPE.length; s++) {
            const [[w0, h0], [w1, h1]] = [SHAPE[s], SHAPE[s + 1]];
            face([point(j, -w0 * side, h0), point(j, -w1 * side, h1), point(j, w1 * side, h1), point(j, w0 * side, h0)], shade * 0.9);
          }
        }
        // Who passes below one of the bridges is not stopped by it
        collider.addBarrierSegment(posts[i].x, posts[i].z, posts[i + 1].x, posts[i + 1].z, Math.min(posts[i].y, posts[i + 1].y) - 1.5);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, concrete);
      mesh.name = 'medianBarrier';
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
}
