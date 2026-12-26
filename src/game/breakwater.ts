/**
 * The breakwater off Roughan's Point: a wall of boulders that runs out into Broad Sound and turns north, with a bar of
 * cobbles between it and the seawall. Its line is read from public-domain USGS aerial photos; the stones are made up.
 */
import * as THREE from 'three';
import { SEA_LEVEL } from '../data/water';
import { seeded } from './landmarkKit';
import { buildChunkedInstancedMesh, type InstancedPlacement, type SpatialChunkManager } from './spatialChunks';

type Pt = [number, number];
const WALL: Pt[] = [[1294.3, 1916.7], [1402, 1918], [1425.6, 1910], [1447.9, 1889.8], [1456, 1839.2], [1464.7, 1771.9], [1474.8, 1697.8], [1482.9, 1658.7]];
/** The bar of cobbles: spots along it and how wide it is there. */
const BAR: [number, number, number][] = [[960, 1893, 3], [1010, 1890, 7], [1078.8, 1891.8, 9], [1130, 1899, 13], [1166, 1909, 17], [1230, 1917, 21], [1294, 1920, 20]];
const CREST = 2.7;

/** Spots along a line every `step` meters, with the direction there. */
function along(line: number[][], step: number): { x: number; z: number; ux: number; uz: number; t: number; i: number }[] {
  const out = [];
  let left = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    for (; left < l; left += step) out.push({ x: a[0] + ux * left, z: a[1] + uz * left, ux, uz, t: left / l, i });
    left -= l;
  }
  return out;
}

export function buildBreakwater(parent: THREE.Group, chunkMgr: SpatialChunkManager): void {
  const rnd = seeded(1931);
  const rock = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
  // What shows from the beach, a kilometer away: one long low wall
  const [pos, idx]: number[][] = [[], []];
  const spots = along(WALL, 9);
  spots.forEach((s, k) => {
    for (const [o, y] of [[-5.4, -1.6], [-1.3, CREST - 0.5], [1.3, CREST - 0.5], [5.4, -1.6]]) pos.push(s.x - s.uz * o, SEA_LEVEL + y, s.z + s.ux * o);
    if (k) for (let q = 0; q < 3; q++) {
      const [a, b] = [(k - 1) * 4 + q, k * 4 + q];
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  });
  const core = new THREE.BufferGeometry();
  core.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  core.setIndex(idx);
  core.computeVertexNormals();
  core.computeBoundingSphere();
  const wall = new THREE.Mesh(core, new THREE.MeshStandardMaterial({ color: 0x85827a, roughness: 1, side: THREE.DoubleSide }));
  parent.add(wall);
  const c = core.boundingSphere!;
  chunkMgr.register(wall, c.center.x, c.center.z, c.radius, 3200, 0);

  const stones: InstancedPlacement[] = [];
  const stone = (x: number, y: number, z: number, r: number): void => {
    const v = 0.3 + rnd() * 0.2;
    // Weed keeps the stones dark where the tide reaches
    const wet = y < SEA_LEVEL + 0.7 ? 0.55 : 1;
    stones.push({ x, y, z, rx: rnd() * 0.6, ry: rnd() * 6.3, rz: rnd() * 0.6, sx: r * (0.9 + rnd() * 0.5), sy: r * (0.6 + rnd() * 0.35), sz: r * (0.8 + rnd() * 0.4), colorHex: new THREE.Color(v * wet, v * 0.97 * wet, v * 0.9 * wet).getHex() });
  };
  for (const s of along(WALL, 2.1)) for (const [o, y] of [[-4.7, -0.5], [-3.1, 0.7], [-1.5, 1.8], [0, 2.3], [1.5, 1.8], [3.1, 0.7], [4.7, -0.5]]) {
    const [a, b] = [(rnd() - 0.5) * 1.1, o + (rnd() - 0.5) * 0.7];
    stone(s.x + s.ux * a - s.uz * b, SEA_LEVEL + y + (rnd() - 0.5) * 0.4, s.z + s.uz * a + s.ux * b, 0.95 + rnd() * 0.55);
  }
  for (const s of along(BAR, 1.7)) {
    const wide = BAR[s.i - 1][2] + (BAR[s.i][2] - BAR[s.i - 1][2]) * s.t;
    for (let k = 0; k < wide / 5; k++) {
      const o = (rnd() + rnd() - 1) * wide * 0.55;
      stone(s.x - s.uz * o, SEA_LEVEL - 0.12 - Math.abs(o / wide) * 0.5 + rnd() * 0.12, s.z + s.ux * o, 0.4 + rnd() * 0.5);
    }
  }
  buildChunkedInstancedMesh(new THREE.IcosahedronGeometry(1, 0), rock, stones, parent, chunkMgr, { chunkSize: 200, maxDist: 900, castShadow: false, useColors: true });
}
