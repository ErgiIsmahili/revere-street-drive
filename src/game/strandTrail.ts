/** Draws the Northern Strand trail and the creek beside it. Where they are comes from `src/data/strandTrail.ts`. */
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { CREEK_LINE, TRAIL_EDGE, TRAIL_HALF, TRAIL_LINE } from '../data/strandTrail';
import { snowHold } from './groundCover';
import { finishTex, makeCanvas, seeded } from './landmarkKit';
import { GeomBuffersLike, SpatialChunkManager, buildChunkedBufferMeshes } from './spatialChunks';

/** Small stones, light and dark, that both the asphalt and the gravel are tinted from. */
function grain(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const rnd = seeded(77);
  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 130 + Math.floor(rnd() * 125);
    ctx.fillStyle = `rgba(${v},${v},${v},0.55)`;
    const s = 0.8 + rnd() * 1.7;
    ctx.fillRect(rnd() * 256, rnd() * 256, s, s);
  }
  return finishTex(canvas, true);
}

const [ASPHALT, GRAVEL, DIRT] = [0x6b6d6f, 0xa89f8f, 0x8b8468];
/** Across the path: how far from the middle, how high above the ground, and what it is made of. */
const PROFILE: [number, number, number][] = [
  [-TRAIL_EDGE, -0.03, DIRT],
  [-TRAIL_HALF - 0.12, 0.04, GRAVEL],
  [-TRAIL_HALF, 0.055, ASPHALT],
  [-TRAIL_HALF / 2, 0.06, ASPHALT],
  [0, 0.065, ASPHALT],
  [TRAIL_HALF / 2, 0.06, ASPHALT],
  [TRAIL_HALF, 0.055, ASPHALT],
  [TRAIL_HALF + 0.12, 0.04, GRAVEL],
  [TRAIL_EDGE, -0.03, DIRT],
];

/** Which way is right at each point of a line. */
function rights(line: number[][]): [number, number][] {
  return line.map((_, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
  });
}

function finish(buf: GeomBuffersLike): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  if (buf.colors) geom.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3));
  geom.setIndex(buf.indices);
  geom.computeVertexNormals();
  return geom;
}

/** Joins row `i` of `n` points to the one before it. */
function join(buf: GeomBuffersLike, i: number, n: number): void {
  for (let k = 0; i > 0 && k + 1 < n; k++) {
    const [a, b] = [(i - 1) * n + k, i * n + k];
    buf.indices.push(a, b, a + 1, a + 1, b, b + 1);
  }
}

export function buildStrandTrail(parent: THREE.Group, chunkMgr: SpatialChunkManager): void {
  const path: GeomBuffersLike = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
  const side = rights(TRAIL_LINE);
  const colors = PROFILE.map(([, , hex]) => new THREE.Color(hex).toArray());
  TRAIL_LINE.forEach(([x, z], i) => {
    const [rx, rz] = side[i];
    // Old and new pavement look alike from end to end, only a little lighter or darker here and there
    const tone = 0.95 + 0.05 * Math.sin(i * 0.11) + 0.03 * Math.sin(i * 0.47 + 2);
    PROFILE.forEach(([out, up], k) => {
      const [px, pz] = [x + rx * out, z + rz * out];
      path.positions.push(px, getTerrainHeight(px, pz) + up, pz);
      path.normals.push(0, 1, 0);
      path.uvs.push(px / 1.6, pz / 1.6);
      path.colors!.push(...colors[k].map((c) => c * tone));
    });
    join(path, i, PROFILE.length);
  });
  const paving = new THREE.MeshStandardMaterial({ map: grain(), vertexColors: true, roughness: 0.94, side: THREE.DoubleSide });
  buildChunkedBufferMeshes(path, paving, parent, chunkMgr, finish, { chunkSize: 160, maxDist: 460, receiveShadow: true });

  // The creek fills its bed: on both sides the water reaches to where the bank rises out of it
  const creek: GeomBuffersLike = { positions: [], normals: [], uvs: [], indices: [] };
  const bank = rights(CREEK_LINE);
  CREEK_LINE.forEach(([x, z, level], i) => {
    const [rx, rz] = bank[i];
    for (const s of [-1, 1]) {
      let out = 0.4;
      while (out < 4.4 && getTerrainHeight(x + rx * out * s, z + rz * out * s) < level + 0.04) out += 0.4;
      creek.positions.push(x + rx * out * s, level, z + rz * out * s);
      creek.normals.push(0, 1, 0);
      creek.uvs.push(out * s, i);
    }
    join(creek, i, 2);
  });
  const water = snowHold(new THREE.MeshStandardMaterial({ color: 0x33413a, roughness: 0.09, metalness: 0.1, side: THREE.DoubleSide }), 0);
  buildChunkedBufferMeshes(creek, water, parent, chunkMgr, finish, { chunkSize: 160, maxDist: 460, receiveShadow: true });
}
