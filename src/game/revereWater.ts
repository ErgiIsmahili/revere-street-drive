/**
 * Rivers, creeks, ponds and marsh: cuts them out of the ground, then draws banks, mudflats, water, bridges,
 * docks and reeds. Where they are comes from `src/data/water.ts`.
 *
 * Banks, mud, bridge railings and piers, boats and the height of the reeds are typical, not surveyed.
 */
import * as THREE from 'three';
import { BRIDGES, DOCKS, FIELD, Pt, Shore, WATER, WaterBody, isInlandWater, isWater, reedSpots, shoreField, tideLevel, waterLevel } from '../data/water';
import { getTerrainHeight } from '../data/elevation';
import { onSchoolSite } from '../data/highSchool';
import { onStrandTrail } from '../data/strandTrail';
import { GeomBuffersLike, InstancedPlacement, SpatialChunkManager, buildChunkedBufferMeshes, buildChunkedInstancedMesh } from './spatialChunks';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import { grows, snowHold } from './groundCover';
import { attachWindSway } from './groundDetails';
import { breathe } from './startup';

const hash = (n: number): number => {
  const s = Math.sin(n * 91.7 + 3.1) * 43758.5453;
  return s - Math.floor(s);
};

const INLAND = WATER.filter((b) => b.kind !== 'sea');

function insideBody(x: number, z: number, body: WaterBody): boolean {
  if (x < body.box[0] || x > body.box[2] || z < body.box[1] || z > body.box[3]) return false;
  let inside = false;
  for (const { points } of body.shores) {
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, az] = points[i];
      const [bx, bz] = points[j];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    }
  }
  return inside;
}

export interface CutGround {
  geometry: THREE.BufferGeometry;
  /** Height of the ground as it is drawn. */
  heightAt: (x: number, z: number) => number;
}

/** Takes rivers and ponds out of the ground mesh, whose points stand on the lines `xs` and `zs`. */
export async function cutWaterFromGround(whole: THREE.BufferGeometry, xs: number[], zs: number[], h: Float32Array): Promise<CutGround> {
  const nx = xs.length;
  const cell = (lines: number[], v: number): number => {
    let lo = 0;
    let hi = lines.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lines[mid] <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const plane = (i: number, j: number, x: number, z: number): number => {
    const u = (x - xs[i]) / (xs[i + 1] - xs[i]);
    const v = (z - zs[j]) / (zs[j + 1] - zs[j]);
    const a = j * nx + i;
    return u + v <= 1 ? h[a] + (h[a + 1] - h[a]) * u + (h[a + nx] - h[a]) * v : h[a + nx + 1] + (h[a + nx] - h[a + nx + 1]) * (1 - u) + (h[a + 1] - h[a + nx + 1]) * (1 - v);
  };
  const heightAt = (x: number, z: number): number => plane(cell(xs, x), cell(zs, z), x, z);

  // Which shoreline edges touch each square of the grid
  const edges = new Map<number, [number, number, number, number][]>();
  for (const body of INLAND) {
    for (const { points } of body.shores) {
      for (let k = 0; k < points.length; k++) {
        const [ax, az] = points[k];
        const [bx, bz] = points[(k + 1) % points.length];
        const [i0, i1] = [cell(xs, Math.min(ax, bx)), cell(xs, Math.max(ax, bx))];
        const [j0, j1] = [cell(zs, Math.min(az, bz)), cell(zs, Math.max(az, bz))];
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const at = j * nx + i;
            const list = edges.get(at);
            if (list) list.push([ax, az, bx, bz]);
            else edges.set(at, [[ax, az, bx, bz]]);
          }
        }
      }
    }
  }

  const index = whole.getIndex()!.array;
  const P = whole.getAttribute('position').array as Float32Array;
  const N = whole.getAttribute('normal').array as Float32Array;
  const U = whole.getAttribute('uv').array as Float32Array;
  const kept: number[] = [];
  const [morePos, moreNor, moreUv]: number[][] = [[], [], []];
  const base = P.length / 3;
  const [w, d] = [xs[nx - 1] * 2, zs[zs.length - 1] * 2];
  for (let j = 0, q = 0; j + 1 < zs.length; j++) {
    await breathe();
    for (let i = 0; i + 1 < nx; i++, q += 6) {
      const at = j * nx + i;
      const here = edges.get(at);
      const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[j], zs[j + 1]];
      if (!here) {
        if (!isInlandWater((x0 + x1) / 2, (z0 + z1) / 2)) for (let k = 0; k < 6; k++) kept.push(index[q + k]);
        continue;
      }
      // Cut the square into level bands wherever an edge starts, ends or leaves it, and keep the dry parts
      const cuts = [z0, z1];
      for (const [ax, az, bx, bz] of here) {
        for (const z of [az, bz]) if (z > z0 && z < z1) cuts.push(z);
        for (const side of [x0, x1]) {
          if (ax > side === bx > side) continue;
          const z = az + ((side - ax) / (bx - ax)) * (bz - az);
          if (z > z0 && z < z1) cuts.push(z);
        }
      }
      cuts.sort((a, b) => a - b);
      const point = (x: number, z: number): number => {
        const [u, v] = [(x - x0) / (x1 - x0), (z - z0) / (z1 - z0)];
        morePos.push(x, plane(i, j, x, z), z);
        for (let k = 0; k < 3; k++) {
          const n = (c: number) => N[c * 3 + k];
          moreNor.push((n(at) * (1 - u) + n(at + 1) * u) * (1 - v) + (n(at + nx) * (1 - u) + n(at + nx + 1) * u) * v);
        }
        moreUv.push(x / w + 0.5, 0.5 - z / d);
        return base + morePos.length / 3 - 1;
      };
      for (let k = 0; k + 1 < cuts.length; k++) {
        const [za, zb] = [cuts[k], cuts[k + 1]];
        if (zb - za < 0.003) continue;
        const zm = (za + zb) / 2;
        const across = (e: number[], z: number) => e[0] + ((z - e[1]) / (e[3] - e[1])) * (e[2] - e[0]);
        const crossing = here.filter((e) => e[1] > zm !== e[3] > zm && across(e, zm) > x0 && across(e, zm) < x1).sort((a, b) => across(a, zm) - across(b, zm));
        let dry = !INLAND.some((b) => insideBody(x0 + 1e-4, zm, b));
        const clip = (x: number) => Math.max(x0, Math.min(x1, x));
        for (let s = 0; s <= crossing.length; s++, dry = !dry) {
          if (!dry) continue;
          const [l, r] = [crossing[s - 1], crossing[s]];
          const [a, b] = [l ? clip(across(l, za)) : x0, r ? clip(across(r, za)) : x1];
          const [c, e] = [r ? clip(across(r, zb)) : x1, l ? clip(across(l, zb)) : x0];
          if (b - a + c - e < 0.004) continue;
          const [p0, p1, p2, p3] = [point(a, za), point(b, za), point(c, zb), point(e, zb)];
          kept.push(p0, p3, p1, p1, p3, p2);
        }
      }
    }
  }

  const join = (a: Float32Array, b: number[]): Float32Array => {
    const out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(join(P, morePos), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(join(N, moreNor), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(join(U, moreUv), 2));
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(kept), 1));
  geometry.computeBoundingSphere();
  whole.dispose();
  return { geometry, heightAt };
}

// ---------------------------------------------------------------- banks and mud

const newBuf = (): GeomBuffersLike & { colors: number[] } => ({ positions: [], normals: [], uvs: [], colors: [], indices: [] });
type Buf = ReturnType<typeof newBuf>;

function finish(buf: GeomBuffersLike): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  if (buf.colors) geom.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3));
  geom.setIndex(buf.indices);
  geom.computeBoundingSphere();
  return geom;
}

/** Points across a bank, from the turf down into the water: [earth, wetness]. */
const BANK_LOOK: [number, number][] = [[0, 0], [0.55, 0.05], [1, 0.3], [1, 0.85], [1, 1]];

function bankAlong(shore: Shore, island: boolean, body: WaterBody, groundAt: (x: number, z: number) => number, buf: Buf): void {
  const { points, reach, edges } = shore;
  const n = points.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += points[i][0] * points[(i + 1) % n][1] - points[(i + 1) % n][0] * points[i][1];
  const turn = (area > 0 ? 1 : -1) * (island ? -1 : 1);
  const toWater = points.map((p, i): Pt => {
    const q = points[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(-(q[1] - p[1]) / len) * turn, ((q[0] - p[0]) / len) * turn];
  });
  const joint = (i: number): Pt => {
    const [a, b] = [toWater[(i - 1 + n) % n], toWater[i % n]];
    const len = Math.hypot(a[0] + b[0], a[1] + b[1]);
    return len < 0.5 ? b : [(a[0] + b[0]) / len, (a[1] + b[1]) / len];
  };
  const section = (x: number, z: number, out: Pt, wide: number, mud: number): number => {
    const ground = groundAt(Math.max(-3061, Math.min(3061, x)), Math.max(-3228, Math.min(3228, z)));
    const level = waterLevel(body, x, z);
    const drop = Math.max(0.12, ground - level);
    const mix = (a: number, b: number) => a + (b - a) * mud;
    const across = [-0.5, 0.06, mix(0.32 * wide, Math.min(1.2, 0.17 * wide)), mix(0.72 * wide, 0.62 * wide), wide];
    const up = [ground + 0.015, ground - 0.05, mix(ground - 0.5 * drop, level + Math.min(drop * 0.6, 0.44)), level + mix(0.08 * drop, 0.13), level - 0.35];
    const first = buf.positions.length / 3;
    for (let k = 0; k < 5; k++) {
      buf.positions.push(x + out[0] * across[k], up[k], z + out[1] * across[k]);
      buf.normals.push(0, 0, 0);
      buf.uvs.push(x + z, across[k]);
      buf.colors.push(BANK_LOOK[k][0], BANK_LOOK[k][1], mud);
    }
    return first;
  };
  const muddy = (i: number): number => {
    const [a, b] = [edges[(i - 1 + n) % n], edges[i % n]];
    return (a === '2' ? 0.5 : 0) + (b === '2' ? 0.5 : 0) + (a === '0' && b === '2' ? 0.5 : 0) + (b === '0' && a === '2' ? 0.5 : 0);
  };
  let last = -1;
  let lastAt = -1;
  for (let i = 0; i < n; i++) {
    if (edges[i] === '0') continue;
    const j = (i + 1) % n;
    const [a, b] = [points[i], points[j]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const parts = Math.max(1, Math.ceil(len / 8));
    const [na, nb, ma, mb] = [joint(i), joint(j), muddy(i), muddy(j)];
    let from = lastAt === i ? last : section(a[0], a[1], na, reach[i], ma);
    for (let s = 1; s <= parts; s++) {
      const f = s / parts;
      const out: Pt = [na[0] + (nb[0] - na[0]) * f, na[1] + (nb[1] - na[1]) * f];
      const to = section(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, out, reach[i] + (reach[j] - reach[i]) * f, ma + (mb - ma) * f);
      for (let k = 0; k < 4; k++) {
        if (turn < 0) buf.indices.push(from + k, from + k + 1, to + k, to + k, from + k + 1, to + k + 1);
        else buf.indices.push(from + k, to + k, from + k + 1, to + k, to + k + 1, from + k + 1);
      }
      from = to;
    }
    last = from;
    lastAt = j;
  }
}

/** Smooth normals for a whole buffer, always on the upper side. */
function shade(buf: Buf): void {
  const { positions: P, normals: N, indices: I } = buf;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
    const [ux, uy, uz] = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]];
    const [vx, vy, vz] = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    let [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (y < 0) {
      [I[t + 1], I[t + 2]] = [I[t + 2], I[t + 1]];
      [x, y, z] = [-x, -y, -z];
    }
    for (const k of [a, b, c]) {
      N[k] += x;
      N[k + 1] += y;
      N[k + 2] += z;
    }
  }
  for (let i = 0; i < N.length; i += 3) {
    const len = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= len;
    N[i + 1] = N[i + 1] / len || 1;
    N[i + 2] /= len;
  }
}

const NOISE = /* glsl */ `
  float bhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float bnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(bhash(i), bhash(i + vec2(1.0, 0.0)), f.x), mix(bhash(i + vec2(0.0, 1.0)), bhash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

function bankMaterial(): THREE.MeshStandardMaterial {
  const mat = grows(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBank;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBank = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBank;\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        float bankWet;
        {
          vec2 w = vBank.xz;
          float near = 1.0 - smoothstep(14.0, 60.0, length(vViewPosition));
          float big = bnoise(w * 0.11), some = bnoise(w * 0.9), fine = mix(0.5, bnoise(w * 9.0), near);
          float earth = smoothstep(0.22, 0.5, vColor.r + (some - 0.5) * 0.5 + (fine - 0.5) * 0.3);
          vec3 turf = mix(vec3(0.074, 0.082, 0.028), vec3(0.165, 0.135, 0.060), smoothstep(0.3, 0.7, big)) * (0.6 + 0.8 * fine);
          vec3 peat = mix(vec3(0.052, 0.042, 0.030), vec3(0.108, 0.088, 0.062), some) * (0.7 + 0.6 * bnoise(vec2(dot(w, vec2(0.7)) * 1.4, vBank.y * 16.0)));
          vec3 mud = mix(vec3(0.050, 0.047, 0.040), vec3(0.098, 0.091, 0.078), big * 0.55 + some * 0.45) * (0.78 + 0.44 * fine);
          // Little channels that drain the mud
          float rill = abs(bnoise(w * vec2(0.55, 0.55) + 7.0) - 0.5);
          mud *= 1.0 - 0.34 * vColor.b * (1.0 - smoothstep(0.0, 0.035, rill));
          bankWet = clamp(vColor.g + (some - 0.5) * 0.25, 0.0, 1.0) * earth;
          vec3 c = mix(turf, mix(peat, mud, max(vColor.b, smoothstep(0.35, 0.9, vColor.g))), earth);
          diffuseColor.rgb = c * mix(1.0, 0.72, bankWet);
        }`
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.96, 0.30, bankWet);');
  };
  mat.customProgramCacheKey = () => 'revere-banks';
  return mat;
}

// ---------------------------------------------------------------- water

/** The distance to shore as a picture the water shaders can read. */
export function shoreTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(shoreField(), FIELD, FIELD, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function waterSurface(bodies: WaterBody[]): THREE.BufferGeometry {
  const [pos, idx]: number[][] = [[], []];
  for (const body of bodies) {
    const rings = body.shores.map((s) => s.points.map(([x, z]) => new THREE.Vector2(x, z)));
    const base = pos.length / 3;
    for (const p of rings.flat()) pos.push(p.x, body.kind === 'sea' ? 0 : waterLevel(body, p.x, p.y), p.y);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) idx.push(base + a, base + b, base + c);
  }
  // Every face looks up
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    if ((pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]) < 0) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setIndex(idx);
  geom.computeBoundingSphere();
  return geom;
}

/** The sea inside the map, and open water past its edges. */
export function seaSurface(): THREE.BufferGeometry {
  const geom = waterSurface(WATER.filter((b) => b.kind === 'sea'));
  const pos = [...(geom.getAttribute('position').array as Float32Array)];
  const idx = [...geom.getIndex()!.array];
  const [e, n, far] = [3061, 3228, 5600];
  for (const [x0, z0, x1, z1] of [[e, -far, e + far, far], [1262, n, e, far]]) {
    const b = pos.length / 3;
    pos.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setIndex(idx);
  geom.computeBoundingSphere();
  return geom;
}

// ---------------------------------------------------------------- bridges, docks, boats, reeds

function merged(parts: [THREE.BufferGeometry, number, number, number][]): THREE.BufferGeometry {
  const buf: GeomBuffersLike = { positions: [], normals: [], uvs: [], indices: [] };
  for (const [geom, x, y, z] of parts) {
    geom.translate(x, y, z);
    const base = buf.positions.length / 3;
    buf.positions.push(...(geom.getAttribute('position').array as Float32Array));
    buf.normals.push(...(geom.getAttribute('normal').array as Float32Array));
    buf.uvs.push(...(geom.getAttribute('uv').array as Float32Array));
    for (const i of geom.getIndex()!.array) buf.indices.push(base + i);
    geom.dispose();
  }
  return finish(buf);
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** A beam that follows a bridge: `side` meters off its middle, from `low` to `high` above the road. */
function beam(buf: Buf, a: Pt, b: Pt, side: number, thick: number, low: number, high: number, shadeOf: number): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const [nx, nz] = [-uz, ux];
  const parts = Math.max(1, Math.ceil(len / 5));
  const ring = (s: number): Pt[] => {
    const road = getTerrainHeight(a[0] + ux * s, a[1] + uz * s);
    return [[side - thick / 2, road + low], [side + thick / 2, road + low], [side + thick / 2, road + high], [side - thick / 2, road + high]];
  };
  const face = (p: Pt, q: Pt, s: number, t: number, P: Pt, Q: Pt, n: [number, number, number]) => {
    const at = buf.positions.length / 3;
    for (const [[o, y], d] of [[p, s], [q, s], [Q, t], [P, t]] as [Pt, number][]) {
      buf.positions.push(a[0] + ux * d + nx * o, y, a[1] + uz * d + nz * o);
      buf.normals.push(...n);
      buf.uvs.push(d, y);
      buf.colors.push(shadeOf, shadeOf, shadeOf);
    }
    buf.indices.push(at, at + 2, at + 1, at, at + 3, at + 2);
  };
  for (let k = 0; k < parts; k++) {
    const [s, t] = [(len * k) / parts, (len * (k + 1)) / parts];
    const [p, q] = [ring(s), ring(t)];
    face(p[0], p[1], s, t, q[0], q[1], [0, -1, 0]);
    face(p[1], p[2], s, t, q[1], q[2], [nx, 0, nz]);
    face(p[2], p[3], s, t, q[2], q[3], [0, 1, 0]);
    face(p[3], p[0], s, t, q[3], q[0], [-nx, 0, -nz]);
  }
}

function buildBridges(parent: THREE.Group, chunkMgr: SpatialChunkManager, roadGrid: RoadClearanceGrid, collider: SpatialColliderGrid): void {
  const [stone, wood] = [newBuf(), newBuf()];
  const [piles, timber]: InstancedPlacement[][] = [[], []];
  for (const { rail, a: p, b: q, half, rise } of BRIDGES) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [ux, uz] = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    const over = rail ? 1.5 : 3;
    const a: Pt = [p[0] - ux * over, p[1] - uz * over];
    const b: Pt = [q[0] + ux * over, q[1] + uz * over];
    const edge = rail ? half : half + 2.1;
    const buf = rail ? wood : stone;
    beam(buf, a, b, 0, edge * 2, rail ? -0.5 : -0.55, rail ? 0.1 : -0.1, rail ? 0.42 : 0.62);
    for (const side of [-1, 1]) {
      const [mx, mz] = [(a[0] + b[0]) / 2 - uz * side * (edge + 1.2), (a[1] + b[1]) / 2 + ux * side * (edge + 1.2)];
      beam(buf, a, b, side * (edge - 0.2), 0.4, rise > 3 ? -2.1 : -0.95, rail ? 0.12 : 0.04, rail ? 0.34 : 0.7);
      // No railing between the two halves of a divided road
      if (rail || roadGrid.minCurbClearance(mx, mz) < 0.8) continue;
      beam(buf, a, b, side * (edge - 0.16), 0.3, 0.0, 0.84, 0.86);
      const post = side * (edge - 0.16);
      beam(wood, a, b, post, 0.09, 1.04, 1.13, 0.9);
      collider.addBarrierSegment(a[0] - uz * post, a[1] + ux * post, b[0] - uz * post, b[1] + ux * post);
    }
    const every = rail ? 5.5 : rise > 3 ? 26 : 11;
    const count = Math.max(0, Math.floor(len / every));
    for (let k = 1; k <= count; k++) {
      const s = (len * k) / (count + 1);
      const [x, z] = [p[0] + ux * s, p[1] + uz * s];
      if (!isInlandWater(x, z)) continue;
      const top = getTerrainHeight(x, z);
      const ry = Math.atan2(-uz, ux);
      const wide = Math.max(2, Math.round((edge * 2) / 2.6));
      for (let m = 0; m < wide; m++) {
        const o = ((m + 0.5) / wide - 0.5) * edge * 1.86;
        (rail ? timber : piles).push({ x: x - uz * o, y: top - 0.5, z: z + ux * o, ry, sy: top + 2.6, ...(rise > 3 ? { sx: 3.4, sz: 3.4 } : {}) });
      }
    }
  }
  const paint = new THREE.MeshStandardMaterial({ color: 0xb5b1a8, vertexColors: true, roughness: 0.92 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x9b8f80, vertexColors: true, roughness: 0.9 });
  buildChunkedBufferMeshes(stone, paint, parent, chunkMgr, finish, { chunkSize: 300, maxDist: 900, castShadow: true, shadowDist: 140, receiveShadow: true });
  buildChunkedBufferMeshes(wood, dark, parent, chunkMgr, finish, { chunkSize: 300, maxDist: 700, castShadow: true, shadowDist: 140, receiveShadow: true });
  const pile = new THREE.CylinderGeometry(0.34, 0.34, 1, 9);
  pile.translate(0, -0.5, 0);
  buildChunkedInstancedMesh(pile, new THREE.MeshStandardMaterial({ color: 0x9a968c, roughness: 0.93 }), piles, parent, chunkMgr, { chunkSize: 300, maxDist: 500, receiveShadow: true });
  const post = new THREE.CylinderGeometry(0.17, 0.2, 1, 7);
  post.translate(0, -0.5, 0);
  buildChunkedInstancedMesh(post, new THREE.MeshStandardMaterial({ color: 0x4a3d31, roughness: 0.96 }), timber, parent, chunkMgr, { chunkSize: 300, maxDist: 500, receiveShadow: true });
}

/** A small motorboat about 6 m long, bow toward +Z: hull, deck, windshield and engine. */
function motorboat(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const outline: Pt[] = [[-1.05, -2.9], [1.05, -2.9], [1.12, 0.4], [0.72, 2.1], [0, 3.1], [-0.72, 2.1], [-1.12, 0.4]];
  const buf: GeomBuffersLike = { positions: [], normals: [], uvs: [], indices: [] };
  const n = outline.length;
  const quad = (pts: [number, number, number][]) => {
    const at = buf.positions.length / 3;
    const [a, b, c] = pts.map((p) => new THREE.Vector3(...p));
    const nor = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const p of pts) {
      buf.positions.push(...p);
      buf.normals.push(nor.x, nor.y, nor.z);
      buf.uvs.push(0, 0);
    }
    for (let i = 1; i + 1 < pts.length; i++) buf.indices.push(at, at + i, at + i + 1);
  };
  for (let i = 0; i < n; i++) {
    const [p, q] = [outline[i], outline[(i + 1) % n]];
    quad([[p[0] * 0.72, -0.35, p[1] * 0.92], [q[0] * 0.72, -0.35, q[1] * 0.92], [q[0], 0.72, q[1]], [p[0], 0.72, p[1]]].reverse() as [number, number, number][]);
  }
  quad(outline.map(([x, z]): [number, number, number] => [x * 0.94, 0.6, z * 0.96]).reverse());
  const hull = finish(buf);
  const trim = merged([
    [box(1.5, 0.5, 0.05), 0, 1.0, 0.75],
    [box(1.4, 0.32, 0.6), 0, 0.78, 0.35],
    [box(1.5, 0.4, 0.5), 0, 0.8, -1.3],
    [box(0.42, 0.85, 0.4), 0, 0.75, -3.05],
  ]);
  return [hull, trim];
}

function buildDocks(parent: THREE.Group, chunkMgr: SpatialChunkManager): void {
  const [planks, posts, boats]: InstancedPlacement[][] = [[], [], []];
  DOCKS.forEach(({ a, b, width }, id) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const level = tideLevel(mx, mz);
    const ry = Math.atan2(ux, uz);
    // A narrow piece is the walkway out from the bank: it slopes from the ground down to the float, and no boat ties up to it
    const walkway = width < 1.9;
    const [ya, yb] = [a, b].map(([x, z]) => (walkway ? Math.max(level + 0.5, getTerrainHeight(x, z) + 0.2) : level + 0.5));
    planks.push({ x: mx, y: (ya + yb) / 2, z: mz, rx: -Math.atan2(yb - ya, len), ry, sx: width, sz: Math.hypot(len, yb - ya) });
    for (let s = 1.5; s < len; s += 6) {
      for (const side of [-1, 1]) posts.push({ x: a[0] + ux * s - uz * side * (width / 2 + 0.1), y: ya + ((yb - ya) * s) / len + 1, z: a[1] + uz * s + ux * side * (width / 2 + 0.1) });
    }
    if (walkway || len < 7 || len > 90) return;
    for (let s = 3; s < len - 1; s += 4.4) {
      for (const side of [-1, 1]) {
        const roll = hash(id * 7.3 + s * 3.1 + side);
        const off = width / 2 + 4.1;
        const [x, z] = [a[0] + ux * s - uz * side * off, a[1] + uz * s + ux * side * off];
        if (roll > 0.42 || !isWater(x, z) || !isWater(x - uz * side * 3.4, z + ux * side * 3.4)) continue;
        if (boats.some((o) => Math.hypot(o.x - x, o.z - z) < 4) || DOCKS.some((o, k) => k !== id && awayFrom(x, z, o.a, o.b) < 3.4)) continue;
        const size = 0.85 + roll;
        boats.push({ x, y: level + 0.02, z, ry: Math.atan2(-uz * side, ux * side) + (roll < 0.1 ? Math.PI : 0) + (roll - 0.2) * 0.12, sx: size, sy: size, sz: size, colorHex: [0xf4f5f3, 0xf4f5f3, 0xe7ebee, 0x31506e, 0x8a2f2f][Math.floor(roll * 97) % 5] });
      }
    }
  });
  const wood = new THREE.MeshStandardMaterial({ color: 0x8d8172, roughness: 0.95 });
  buildChunkedInstancedMesh(box(1, 0.22, 1), wood, planks, parent, chunkMgr, { chunkSize: 300, maxDist: 600, castShadow: true, shadowDist: 90, receiveShadow: true });
  const post = new THREE.CylinderGeometry(0.14, 0.15, 3.4, 7);
  post.translate(0, -1.7, 0);
  buildChunkedInstancedMesh(post, new THREE.MeshStandardMaterial({ color: 0x4d4238, roughness: 0.96 }), posts, parent, chunkMgr, { chunkSize: 300, maxDist: 420, receiveShadow: true });
  const [hull, trim] = motorboat();
  buildChunkedInstancedMesh(hull, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, side: THREE.DoubleSide }), boats, parent, chunkMgr, { chunkSize: 300, maxDist: 500, castShadow: true, shadowDist: 90, useColors: true });
  buildChunkedInstancedMesh(trim, new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.4 }), boats.map((b) => ({ ...b, colorHex: undefined })), parent, chunkMgr, { chunkSize: 300, maxDist: 260 });
}

function awayFrom(x: number, z: number, a: Pt, b: Pt): number {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

/** Tall common reed: a dense stand, highest in the middle, with drooping leaves and feathery tops. */
function reedTexture(): THREE.CanvasTexture {
  const [W, H] = [512, 512];
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (from: string[]) => from[Math.floor(rand() * from.length)];
  const count = 92;
  for (let i = 0; i < count; i++) {
    // The back of the stand is drawn first, and darker
    const front = i / count;
    const off = (rand() + rand() - 1) * 0.94;
    const x = W * (0.5 + off * 0.48);
    const top = H * (0.05 + 0.34 * off * off + 0.15 * (0.5 + 0.5 * Math.sin(x * 0.045 + 1.2)) + 0.17 * rand());
    const lean = off * 46 + (rand() - 0.5) * 26;
    ctx.strokeStyle = front < 0.45 ? pick(['#5d6033', '#666a3a', '#6e6a40']) : pick(['#86874a', '#999258', '#7c8646']);
    ctx.lineWidth = 1.6 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, H);
    ctx.quadraticCurveTo(x + lean * 0.25, H * 0.55, x + lean, top);
    ctx.stroke();
    for (let k = 0; k < 8; k++) {
      ctx.fillStyle = front < 0.45 ? pick(['#46562a', '#505f2e', '#5a6233']) : pick(['#647a37', '#768741', '#8a914e']);
      const t = 0.12 + 0.78 * rand();
      const [lx, ly] = [x + lean * (1 - t) * 0.85, top + (H - top) * t];
      const way = rand() > 0.5 ? 1 : -1;
      const long = 30 + rand() * 52;
      ctx.beginPath();
      ctx.moveTo(lx, ly + 4);
      ctx.quadraticCurveTo(lx + way * long * 0.45, ly - 30, lx + way * long, ly - 2 + rand() * 30);
      ctx.quadraticCurveTo(lx + way * long * 0.4, ly - 17, lx, ly - 3);
      ctx.fill();
    }
    // Each top is a plume of fine threads that all hang to the same side
    const droop = lean >= 0 ? 1 : -1;
    ctx.lineCap = 'round';
    for (let k = 0; k < 34; k++) {
      ctx.strokeStyle = pick(['#6b5943', '#7d6a50', '#8d7a5c', '#9a8a6c', '#5f4f3d']);
      ctx.lineWidth = 0.9 + rand() * 0.9;
      const down = rand();
      const [px, py] = [x + lean - lean * 0.1 * down, top - 8 + down * 34];
      const long = (5 + 15 * Math.sin(Math.PI * (0.12 + 0.8 * down))) * (0.6 + rand() * 0.6);
      const way = rand() < 0.8 ? droop : -droop * 0.6;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px + way * long * 0.45, py - long * 0.35, px + way * long * 0.7, py + long * 0.55);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildReeds(parent: THREE.Group, chunkMgr: SpatialChunkManager, wind: { value: number }, roadGrid: RoadClearanceGrid, collider: SpatialColliderGrid): void {
  const buf: GeomBuffersLike = { positions: [], normals: [], uvs: [], indices: [] };
  for (const a of [0.2, 0.2 + Math.PI / 2]) {
    const at = buf.positions.length / 3;
    const [c, s] = [Math.cos(a) * 1.9, Math.sin(a) * 1.9];
    buf.positions.push(-c, -0.1, -s, c, -0.1, s, c, 2.9, s, -c, 2.9, -s);
    for (let i = 0; i < 4; i++) buf.normals.push(0, 1, 0);
    buf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    buf.indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  const mat = new THREE.MeshStandardMaterial({ map: reedTexture(), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.9 });
  attachWindSway(mat, wind, 0.16, 2.9);
  snowHold(grows(mat), 0.3);
  const placed: InstancedPlacement[] = [];
  const tints = [0xc2c2ae, 0xacb592, 0x9caa82, 0xc6bb9e];
  for (const [x, z] of reedSpots()) {
    if (isInlandWater(x, z) || roadGrid.minCurbClearance(x, z) < 2.6 || collider.touches(x, z, 0.8) || onStrandTrail(x, z, 1) || onSchoolSite(x, z, 1)) continue;
    const roll = hash(x * 1.7 + z * 0.31);
    placed.push({ x: x + roll - 0.5, y: getTerrainHeight(x, z), z: z + hash(z) - 0.5, ry: roll * 6.28, sx: 1 + roll * 0.9, sy: 0.72 + hash(x + z) * 0.5, sz: 1 + roll * 0.9, colorHex: tints[Math.floor(roll * 4)] });
  }
  buildChunkedInstancedMesh(finish(buf), mat, placed, parent, chunkMgr, { chunkSize: 120, maxDist: 240, receiveShadow: true, useColors: true });
}

/** Everything about water except the sea, which the city builds itself. */
export function buildRevereWater(
  parent: THREE.Group,
  chunkMgr: SpatialChunkManager,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  groundAt: (x: number, z: number) => number,
  waterMaterial: THREE.Material,
  wind: { value: number }
): void {
  const banks = newBuf();
  for (const body of INLAND) body.shores.forEach((shore, i) => bankAlong(shore, i > 0, body, groundAt, banks));
  shade(banks);
  buildChunkedBufferMeshes(banks, bankMaterial(), parent, chunkMgr, finish, { chunkSize: 300, maxDist: 800, receiveShadow: true });
  const surface = new THREE.Mesh(waterSurface(INLAND), waterMaterial);
  parent.add(surface);
  buildBridges(parent, chunkMgr, roadGrid, collider);
  buildDocks(parent, chunkMgr);
  buildReeds(parent, chunkMgr, wind, roadGrid, collider);
}
