/**
 * Revere's parking lots and paved yards: real outlines, rows that run the way they do in aerial photos,
 * planted islands where trees stand, curbs where paving meets grass, and walks along storefronts.
 *
 * The file `revereLots.json` holds the facts. Paint wear, patches, light poles, cart returns, accessible spaces
 * and stop lines are typical for a lot of that size, not surveyed.
 */
import * as THREE from 'three';
import lotsFile from '../data/revereLots.json';
import { CROSSINGS } from '../data/crossings';
import { getTerrainHeight } from '../data/elevation';
import { buildChunkedBufferMeshes, buildChunkedInstancedMesh, GeomBuffersLike, InstancedPlacement, SpatialChunkManager } from './spatialChunks';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import { addDriveway } from './revereGround';
import { SCHOOLYARD_MOUTHS } from './playgrounds';
import { breathe } from './startup';

type Pt = [number, number];

interface RawLot {
  k: number;
  u: number;
  w: number;
  g: number;
  p: number[];
  f: string;
  h?: number[][];
  hf?: string[];
  r?: number[];
  i?: number[];
  e?: number[];
  d?: number[];
}

interface Row {
  x: number;
  z: number;
  /** Along the row, and from the nose of the stalls toward the aisle. */
  u: Pt;
  v: Pt;
  count: number;
  /** Eighths of the row that were full in the photo, or 9 where no photo was checked. */
  full: number;
}

interface Lot {
  parking: boolean;
  use: number;
  /** 0 is new black asphalt, 1 is old and gray. */
  wear: number;
  dirt: boolean;
  seed: number;
  rings: Pt[][];
  /** One letter per edge: 0 plain, 1 curb, 2 walk along a storefront. */
  edges: string[];
  rows: Row[];
  islands: { x: number; z: number; angle: number; a: number; b: number }[];
  mouths: { x: number; z: number; half: number }[];
  drives: { a: Pt; b: Pt; half: number }[];
  box: [number, number, number, number];
}

const STALL = 2.7;
const DEPTH = 5.2;
/** Height of the paving above the ground, and of curbs and walks above that. */
const PAVE = 0.068;
const CURB = 0.14;
const WALK = 2.0;
const GRID = 12;
/** Where a street crosses on a bridge the ground beside it has finer shapes to follow. */
const FINE_GRID = 3;

/**
 * Paving the land cover map took for parking that is really a playground or schoolyard, by place in the file: the
 * Garfield School's turning circle, the playground at Neponset St, Ciarlone Tot Lot with the Whelan court, and
 * Harmon Park. Those are drawn by playgrounds.ts. They stay in the file so the look of every other lot, which goes
 * by its place, does not change. The last four are at Revere Beach station: the ground the health center stands on and
 * the path along the top of the station's wall.
 */
const NOT_LOTS = new Set([89, 286, 352, 505, 153, 163, 579, 580]);
/** The service road between the station and the health center, where nobody parks in rows. */
const NO_ROWS = new Set([167]);

const hash = (n: number): number => {
  const s = Math.sin(n * 91.7 + 3.1) * 43758.5453;
  return s - Math.floor(s);
};

function outline(steps: number[]): Pt[] {
  const out: Pt[] = [];
  let [x, z] = [0, 0];
  for (let i = 0; i < steps.length; i += 2) out.push([(x += steps[i]) / 10, (z += steps[i + 1]) / 10]);
  return out;
}

function groups(list: number[] | undefined, size: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; list && i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

let lots: Lot[] | null = null;

function readLots(): Lot[] {
  if (lots) return lots;
  lots = [];
  for (const [index, raw] of (lotsFile as { lots: RawLot[] }).lots.entries()) {
    if (NOT_LOTS.has(index)) continue;
    const rings = [outline(raw.p), ...(raw.h ?? []).map(outline)];
    const box: Lot['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of rings[0]) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], z);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], z);
    }
    const seed = Math.round(hash(index) * 511) / 512;
    lots.push({
      parking: raw.k === 1,
      use: raw.u,
      wear: raw.w < 0 ? 0.4 + seed * 0.4 : raw.w / 9,
      dirt: raw.k === 2 && raw.g >= 5,
      seed,
      rings,
      edges: [raw.f, ...(raw.hf ?? [])],
      rows: groups(NO_ROWS.has(index) ? [] : raw.r, 6).map(([x, z, deg, side, count, full]) => {
        const a = (deg * Math.PI) / 180;
        const u: Pt = [Math.cos(a), Math.sin(a)];
        return { x: x / 10, z: z / 10, u, v: [-u[1] * side, u[0] * side], count, full };
      }),
      islands: groups(raw.i, 5).map(([x, z, deg, a, b]) => ({ x: x / 10, z: z / 10, angle: deg < 0 ? -1 : (deg * Math.PI) / 180, a: a / 10, b: b / 10 })),
      mouths: groups(raw.e, 3).map(([x, z, half]) => ({ x: x / 10, z: z / 10, half: half / 10 })),
      drives: groups(raw.d, 5).map(([ax, az, bx, bz, half]) => ({ a: [ax / 10, az / 10], b: [bx / 10, bz / 10], half: half / 10 })),
      box,
    });
  }
  return lots;
}

/** Notes every lot entrance, so curbs drop there. Call before the streets are paved. */
export function planRevereLots(): void {
  for (const lot of readLots()) for (const m of lot.mouths) addDriveway(m.x, m.z, m.half);
  for (const [x, z, half] of SCHOOLYARD_MOUTHS) addDriveway(x, z, half);
}

function insideRings(x: number, z: number, rings: Pt[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[j];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    }
  }
  return inside;
}

// ---------------------------------------------------------------- finding lots by position

const CELL = 60;
const index = new Map<string, Lot[]>();
const walks = new Map<string, { a: Pt; b: Pt; n: Pt }[]>();
const cellKey = (x: number, z: number): string => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

function put<T>(map: Map<string, T[]>, x0: number, z0: number, x1: number, z1: number, item: T): void {
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const list = map.get(`${i},${j}`);
      if (list) list.push(item);
      else map.set(`${i},${j}`, [item]);
    }
  }
}

function lotAt(x: number, z: number): Lot | null {
  if (index.size === 0) for (const lot of readLots()) put(index, ...lot.box, lot);
  for (const lot of index.get(cellKey(x, z)) ?? []) {
    if (x >= lot.box[0] && x <= lot.box[2] && z >= lot.box[1] && z <= lot.box[3] && insideRings(x, z, lot.rings)) return lot;
  }
  return null;
}

/** Height above the ground to stand at inside a lot or on its storefront walk, or null elsewhere. */
export function lotRise(x: number, z: number): number | null {
  for (const w of walks.get(cellKey(x, z)) ?? []) {
    const [dx, dz] = [x - w.a[0], z - w.a[1]];
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const along = (dx * (w.b[0] - w.a[0]) + dz * (w.b[1] - w.a[1])) / len;
    const deep = dx * w.n[0] + dz * w.n[1];
    if (along >= 0 && along <= len && deep >= -0.3 && deep <= WALK) return PAVE + CURB;
  }
  return lotAt(x, z) ? PAVE : null;
}

// ---------------------------------------------------------------- shapes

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

/** A point `rise` above the ground. */
function vertex(buf: Buf, x: number, z: number, rise: number, n: [number, number, number], uv: Pt, c: number[]): number {
  buf.positions.push(x, getTerrainHeight(x, z) + rise, z);
  buf.normals.push(...n);
  buf.uvs.push(...uv);
  buf.colors.push(c[0], c[1], c[2]);
  return buf.positions.length / 3 - 1;
}

const UP: [number, number, number] = [0, 1, 0];

/** Two triangles facing up, whichever way round the corners come. */
function flat(buf: Buf, a: number, b: number, c: number, d: number): void {
  const P = buf.positions;
  const turn = (i: number, j: number, k: number) => (P[j * 3 + 2] - P[i * 3 + 2]) * (P[k * 3] - P[i * 3]) - (P[j * 3] - P[i * 3]) * (P[k * 3 + 2] - P[i * 3 + 2]);
  if (turn(a, b, c) + turn(a, c, d) >= 0) buf.indices.push(a, b, c, a, c, d);
  else buf.indices.push(a, c, b, a, d, c);
}

/** Lays paving over an outline in small pieces, so it follows the hills. */
function pave(buf: Buf, rings: Pt[][], box: Lot['box'], color: number[]): void {
  const edges: [number, number, number, number][] = [];
  for (const ring of rings) for (let i = 0; i < ring.length; i++) edges.push([...ring[i], ...ring[(i + 1) % ring.length]]);
  const corners = new Map<string, number>();
  const corner = (x: number, z: number): number => {
    const key = `${x},${z}`;
    let at = corners.get(key);
    if (at === undefined) corners.set(key, (at = vertex(buf, x, z, PAVE, UP, [x, z], color)));
    return at;
  };
  const cell = CROSSINGS.some((c) => box[2] > c.x0 && box[0] < c.x1 && box[3] > c.z0 && box[1] < c.z1) ? FINE_GRID : GRID;
  for (let z0 = Math.floor(box[1] / cell) * cell; z0 < box[3]; z0 += cell) {
    const z1 = z0 + cell;
    const row = edges.filter((e) => Math.max(e[1], e[3]) > z0 && Math.min(e[1], e[3]) < z1 && e[1] !== e[3]);
    const touching = edges.filter((e) => Math.max(e[1], e[3]) >= z0 && Math.min(e[1], e[3]) <= z1);
    for (let x0 = Math.floor(box[0] / cell) * cell; x0 < box[2]; x0 += cell) {
      const x1 = x0 + cell;
      const here = touching.filter((e) => Math.max(e[0], e[2]) > x0 && Math.min(e[0], e[2]) < x1);
      if (here.length === 0) {
        if (insideRings((x0 + x1) / 2, (z0 + z1) / 2, rings)) flat(buf, corner(x0, z0), corner(x1, z0), corner(x1, z1), corner(x0, z1));
        continue;
      }
      // Cut the square into level bands wherever an edge starts, ends or leaves it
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
      for (let i = 0; i + 1 < cuts.length; i++) {
        const [za, zb] = [cuts[i], cuts[i + 1]];
        if (zb - za < 0.004) continue;
        const zm = (za + zb) / 2;
        const across = (e: number[], z: number) => e[0] + ((z - e[1]) / (e[3] - e[1])) * (e[2] - e[0]);
        const crossing = row.filter((e) => e[1] > zm !== e[3] > zm).sort((a, b) => across(a, zm) - across(b, zm));
        for (let j = 0; j + 1 < crossing.length; j += 2) {
          const [l, r] = [crossing[j], crossing[j + 1]];
          if (across(r, zm) <= x0 || across(l, zm) >= x1) continue;
          const clip = (x: number) => Math.max(x0, Math.min(x1, x));
          const [a, b, c, d] = [clip(across(l, za)), clip(across(r, za)), clip(across(r, zb)), clip(across(l, zb))];
          if (b - a + c - d < 0.01) continue;
          const at = (x: number, z: number) => vertex(buf, x, z, PAVE, UP, [x, z], color);
          flat(buf, at(a, za), at(b, za), at(c, zb), at(d, zb));
        }
      }
    }
  }
}

/** A strip with a vertical face toward the paving: a curbstone, or a walk with a curb. `n` points at the paving. */
function raised(buf: Buf, a: Pt, b: Pt, na: Pt, nb: Pt, n: Pt, width: number, color: number[], from: number): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const parts = Math.max(1, Math.ceil(len / 9));
  const mix = (p: Pt, q: Pt, f: number): Pt => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  for (let i = 0; i < parts; i++) {
    const [f, g] = [i / parts, (i + 1) / parts];
    const [p, q] = [mix(a, b, f), mix(a, b, g)];
    const [np, nq] = [mix(na, nb, f), mix(na, nb, g)];
    const pw: Pt = [p[0] + np[0] * width, p[1] + np[1] * width];
    const qw: Pt = [q[0] + nq[0] * width, q[1] + nq[1] * width];
    const [s, t] = [from + len * f, from + len * g];
    const top = PAVE + CURB;
    flat(buf, vertex(buf, ...p, top, UP, [0, s], color), vertex(buf, ...q, top, UP, [0, t], color), vertex(buf, ...qw, top, UP, [width, t], color), vertex(buf, ...pw, top, UP, [width, s], color));
    const wall = (e: Pt, h: Pt, out: Pt, low: number) => {
      const N: [number, number, number] = [out[0], 0, out[1]];
      const base = [vertex(buf, ...e, low, N, [0, s], color), vertex(buf, ...h, low, N, [0, t], color), vertex(buf, ...h, top, N, [0, t], color), vertex(buf, ...e, top, N, [0, s], color)];
      if ((h[0] - e[0]) * out[1] - (h[1] - e[1]) * out[0] < 0) buf.indices.push(base[0], base[1], base[2], base[0], base[2], base[3]);
      else buf.indices.push(base[0], base[2], base[1], base[0], base[3], base[2]);
    };
    wall(pw, qw, n, 0);
    if (width < 1) wall(p, q, [-n[0], -n[1]], -0.05);
  }
}

/** Curbs and storefront walks around one ring, left open where cars drive in. */
function edgeRing(lot: Lot, ringAt: number, curbs: Buf): void {
  const ring = lot.rings[ringAt];
  const flags = lot.edges[ringAt];
  const n = ring.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1];
  const turn = (area > 0 ? 1 : -1) * (ringAt === 0 ? 1 : -1);
  const inward = ring.map((p, i): Pt => {
    const q = ring[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(-(q[1] - p[1]) / len) * turn, ((q[0] - p[0]) / len) * turn];
  });
  // At a corner between two strips the ends meet on the diagonal
  const joint = (i: number, j: number): Pt => {
    const [a, b] = [inward[i], inward[j]];
    const dot = 1 + a[0] * b[0] + a[1] * b[1];
    return dot < 0.6 ? b : [(a[0] + b[0]) / dot, (a[1] + b[1]) / dot];
  };
  let run = 0;
  for (let i = 0; i < n; i++) {
    const kind = flags[i];
    if (kind === '0') continue;
    const [a, b] = [ring[i], ring[(i + 1) % n]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.2) continue;
    const t: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const open: [number, number][] = [];
    const gap = (x: number, z: number, r: number) => {
      const s = (x - a[0]) * t[0] + (z - a[1]) * t[1];
      const off = Math.abs((x - a[0]) * t[1] - (z - a[1]) * t[0]);
      if (off < r) open.push([s - Math.sqrt(r * r - off * off), s + Math.sqrt(r * r - off * off)]);
    };
    for (const m of lot.mouths) gap(m.x, m.z, m.half + 0.4);
    for (const d of lot.drives) gap(d.b[0], d.b[1], d.half + 1.2);
    open.sort((p, q) => p[0] - q[0]);
    const width = kind === '2' ? WALK : 0.16;
    const same = (j: number) => flags[(j + n) % n] === kind;
    const starts = same(i - 1) ? joint((i - 1 + n) % n, i) : inward[i];
    const ends = same(i + 1) ? joint(i, (i + 1) % n) : inward[i];
    let from = 0;
    for (const [s, e] of [...open, [len, len] as [number, number]]) {
      const to = Math.min(len, s);
      if (to - from > 0.3) {
        const [p, q]: Pt[] = [[a[0] + t[0] * from, a[1] + t[1] * from], [a[0] + t[0] * to, a[1] + t[1] * to]];
        raised(curbs, p, q, from === 0 ? starts : inward[i], to === len ? ends : inward[i], inward[i], width, [lot.wear, kind === '2' ? 1 : 0, lot.seed], run + from);
        if (kind === '2') put(walks, Math.min(p[0], q[0]) - WALK, Math.min(p[1], q[1]) - WALK, Math.max(p[0], q[0]) + WALK, Math.max(p[1], q[1]) + WALK, { a: p, b: q, n: inward[i] });
      }
      from = Math.max(from, e);
    }
    run += len;
  }
}

/** A curbed planting bed that takes the place of a stall, or a round one around a tree. */
function island(isle: Lot['islands'][number], lot: Lot, curbs: Buf, beds: Buf): void {
  const [c, s] = isle.angle < 0 ? [1, 0] : [Math.cos(isle.angle), Math.sin(isle.angle)];
  const steps = 16;
  const ring = (inset: number): Pt[] =>
    Array.from({ length: steps }, (_, i): Pt => {
      const a = (i / steps) * Math.PI * 2;
      const round = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), isle.angle < 0 ? 1 : 0.42);
      const [p, q] = [round(Math.cos(a)) * (isle.a - inset), round(Math.sin(a)) * (isle.b - inset)];
      return [isle.x + p * c - q * s, isle.z + p * s + q * c];
    });
  const outer = ring(0);
  const inner = ring(0.16);
  const color = [lot.wear, 0, lot.seed];
  const mid = vertex(beds, isle.x, isle.z, PAVE + CURB + 0.05, UP, [0, 0], color);
  const rim = inner.map((p) => vertex(beds, ...p, PAVE + CURB - 0.02, UP, [1, 0], color));
  for (let i = 0; i < steps; i++) {
    const j = (i + 1) % steps;
    beds.indices.push(mid, rim[j], rim[i]);
    const n: Pt = [(outer[i][0] + outer[j][0]) / 2 - isle.x, (outer[i][1] + outer[j][1]) / 2 - isle.z];
    const len = Math.hypot(...n);
    n[0] /= len;
    n[1] /= len;
    const away = (k: number): Pt => [(outer[k][0] - inner[k][0]) / 0.16, (outer[k][1] - inner[k][1]) / 0.16];
    raised(curbs, inner[i], inner[j], away(i), away(j), n, 0.16, color, i);
  }
}

/** Fills a small gap in the paving, where the map shows something growing, with a planting bed. */
function bedInside(lot: Lot, ringAt: number, beds: Buf): void {
  const ring = lot.rings[ringAt];
  if (lot.edges[ringAt].includes('2') || [...lot.edges[ringAt]].filter((f) => f === '1').length < ring.length * 0.6) return;
  if (Math.abs(THREE.ShapeUtils.area(ring.map(([x, z]) => new THREE.Vector2(x, z)))) > 160) return;
  const color = [lot.wear, 0, lot.seed];
  const at = ring.map(([x, z]) => vertex(beds, x, z, PAVE + CURB - 0.02, UP, [1, 0], color));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), [])) flat(beds, at[a], at[b], at[c], at[c]);
}

// ---------------------------------------------------------------- looks

const NOISE = /* glsl */ `
  float lhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec2 lhash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
  float lnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(lhash(i), lhash(i + vec2(1.0, 0.0)), f.x), mix(lhash(i + vec2(0.0, 1.0)), lhash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

/** Asphalt that grays, cracks and gets patched with age, or packed dirt in work yards. */
const LOT_PARS = /* glsl */ `
  ${NOISE}
  float lweb(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float a = 8.0, b = 8.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 r = g + lhash2(i + g) - f;
      float d = dot(r, r);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return sqrt(b) - sqrt(a);
  }
`;
const LOT_LOOK = /* glsl */ `
  float lotPuddle = 0.0;
  {
    vec2 w = vLotPos.xz;
    float wear = vColor.r, kind = vColor.g, seed = floor(vColor.b * 512.0 + 0.5) / 512.0;
    float dist = length(vViewPosition);
    float near = 1.0 - smoothstep(16.0, 60.0, dist);
    float mid = 1.0 - smoothstep(50.0, 130.0, dist);
    float a = seed * 6.283;
    vec2 q = vec2(w.x * cos(a) + w.y * sin(a), w.y * cos(a) - w.x * sin(a));
    float big = lnoise(w * 0.045 + seed * 30.0), some = lnoise(w * 0.31), fine = lnoise(w * 2.3), grit = mix(0.5, lhash(floor(w * 44.0)), near);
    vec3 c;
    if (kind > 0.5) {
      c = mix(vec3(0.150, 0.132, 0.108), vec3(0.262, 0.240, 0.205), smoothstep(0.25, 0.75, big * 0.6 + some * 0.4)) * (0.74 + 0.24 * fine + 0.26 * grit);
    } else {
      float age = clamp(wear + (big - 0.5) * 0.22, 0.0, 1.0);
      c = mix(vec3(0.046, 0.048, 0.052), vec3(0.150, 0.149, 0.147), age) * (0.66 + 0.30 * some + 0.16 * fine + 0.24 * grit) * (0.86 + 0.28 * lnoise(w * 0.09 + seed * 12.0));
      float px = max(fwidth(q.x), fwidth(q.y)) + 0.010;
      // Strips left by the paver
      float strip = abs(fract(q.x / 3.9) - 0.5) * 3.9;
      c *= 1.0 - 0.16 * mid * age * (1.0 - smoothstep(0.02, 0.05 + px, strip)) * step(0.4, lnoise(vec2(q.y * 0.05, floor(q.x / 3.9 + 0.5) * 7.0)));
      // Newer rectangles where the lot was dug up
      vec2 cell = floor(q / 19.0);
      vec2 r = lhash2(cell + seed * 71.0);
      if (r.x < 0.10 + 0.34 * wear) {
        vec2 e = abs((fract(q / 19.0) - 0.5) * 19.0 - (r.yx - 0.5) * vec2(5.0, 7.0)) - vec2(1.0 + 3.2 * r.y, 0.8 + 2.4 * fract(r.x * 17.0));
        float d = max(e.x, e.y);
        c = mix(c, c * mix(0.62, 1.12, fract(r.y * 9.0)), 1.0 - smoothstep(-px, px, d));
        c *= 1.0 - 0.32 * mid * (1.0 - smoothstep(0.02, 0.05 + px, abs(d)));
      }
      // Cracks: thin and tarred on middle-aged lots, open and a little weedy on old ones
      if (mid > 0.02 && wear > 0.28) {
        vec2 bend = (vec2(lnoise(w * 0.7), lnoise(w * 0.7 + 31.0)) - 0.5) * 0.9 + (vec2(lnoise(w * 3.1), lnoise(w * 3.1 + 17.0)) - 0.5) * 0.22;
        float long_ = abs(fract((q.y + bend.x) / 13.0 + seed * 7.0) - 0.5) * 13.0;
        float cross_ = abs(fract((q.x + bend.y) / 17.0 + seed * 3.0) - 0.5) * 17.0;
        long_ += 9.0 * step(lnoise(vec2(q.x * 0.06, floor((q.y + bend.x) / 13.0 + seed * 7.0) * 5.0)), 0.52 - 0.25 * wear);
        cross_ += 9.0 * step(lnoise(vec2(q.y * 0.06, floor((q.x + bend.y) / 17.0 + seed * 3.0) * 5.0 + 60.0)), 0.52 - 0.25 * wear);
        float wide = mix(0.030, 0.012, smoothstep(0.45, 0.75, wear));
        float crack = (1.0 - smoothstep(wide * 0.5, wide * 0.5 + px, min(long_, cross_))) * min(1.0, wide * 2.0 / px + 0.15);
        c *= 1.0 - 0.6 * crack * mid;
        float broken = smoothstep(0.50, 0.95, wear) * smoothstep(0.56, 0.74, lnoise(w * 0.13 + seed * 50.0));
        if (broken * near > 0.02) {
          float fissure = 1.0 - smoothstep(0.015, 0.05 + px * 3.0, lweb(w * 3.3 + bend * 1.5));
          c *= 1.0 - 0.34 * broken * near * fissure;
          crack = max(crack, broken * fissure * 0.5);
        }
        c = mix(c, vec3(0.085, 0.105, 0.045), crack * smoothstep(0.70, 1.0, wear) * smoothstep(0.55, 0.7, lnoise(w * 1.3)) * near * 0.6);
      }
    }
    if (uLotWet > 0.01) {
      float pool = lnoise(w * 0.055 + 9.0) * 0.65 + lnoise(w * 0.19) * 0.35;
      lotPuddle = smoothstep(0.56, 0.78, pool) * uLotWet * (kind > 0.5 ? 0.5 : 1.0);
      c *= mix(1.0, 0.76, clamp(uLotWet * 0.55, 0.0, 0.55)) * mix(1.0, 0.56, lotPuddle);
    }
    diffuseColor.rgb = c;
  }
`;

/** Painted stalls. uv.x counts stalls along the row, uv.y is meters from the nose. Green picks what is painted. */
const PAINT_LOOK = /* glsl */ `
  {
    float wear = vColor.r, what = floor(vColor.g * 8.0 + 0.5), seed = floor(vColor.b * 512.0 + 0.5) / 512.0;
    vec2 w = vLotPos.xz;
    float dist = length(vViewPosition);
    float px = max(length(vec2(dFdx(vLotUv.x), dFdy(vLotUv.x))) * ${STALL.toFixed(2)}, length(vec2(dFdx(vLotUv.y), dFdy(vLotUv.y))));
    float py = length(vec2(dFdx(vLotUv.y), dFdy(vLotUv.y)));
    float pxx = length(vec2(dFdx(vLotUv.x), dFdy(vLotUv.x))) * ${STALL.toFixed(2)};
    #define BAR(d, half_, p) (clamp((half_ - (d)) / max(p, 0.004) + 0.5, 0.0, 1.0) * min(1.0, 2.0 * (half_) / max(p, 0.004)))
    float x = vLotUv.x, y = vLotUv.y;
    float paint = 0.0;
    vec3 tint = vec3(0.70, 0.71, 0.70);
    float line = BAR(abs(x - floor(x + 0.5)) * ${STALL.toFixed(2)}, 0.052, pxx) * step(0.0, y) * step(y, ${DEPTH.toFixed(2)});
    if (what < 0.5 || what > 3.5) {
      paint = line;
      if (seed > 0.45) paint = max(paint, BAR(abs(y - 0.05), 0.05, py));
      if (seed < 0.16) tint = vec3(0.72, 0.55, 0.13);
    } else if (what < 1.5) {
      // Accessible space: a blue panel with a white wheelchair, reduced to its simplest shapes
      tint = vec3(0.10, 0.27, 0.62);
      vec2 p = vec2((fract(x) - 0.5) * ${STALL.toFixed(2)}, y - 2.7);
      float panel = BAR(max(abs(p.x), abs(p.y)), 0.75, px);
      vec2 s = p * 1.35;
      float sign_ = BAR(length(s - vec2(-0.08, -0.62)), 0.10, px);
      sign_ = max(sign_, BAR(abs(length(s - vec2(0.02, 0.24)) - 0.36) + 4.0 * max(0.0, dot(normalize(s - vec2(0.02, 0.24) + 1e-4), normalize(vec2(0.7, -0.7))) - 0.55), 0.055, px));
      sign_ = max(sign_, BAR(max(abs(s.x + 0.07), abs(s.y + 0.22)) - 0.0 + step(0.28, abs(s.y + 0.22)), 0.27, px) * BAR(abs(s.x + 0.07), 0.06, px));
      sign_ = max(sign_, BAR(abs(s.y - 0.04), 0.055, px) * step(-0.1, s.x) * step(s.x, 0.40));
      sign_ = max(sign_, BAR(abs(s.x - 0.42 - (s.y - 0.04) * 0.25), 0.055, px) * step(0.0, s.y) * step(s.y, 0.52));
      paint = max(line, panel);
      tint = mix(tint, vec3(0.78), max(line * (1.0 - panel), sign_ * panel));
    } else if (what < 2.5) {
      float d = abs(fract((x * ${STALL.toFixed(2)} + y) / 1.1) - 0.5) * 1.1 * 0.707;
      paint = max(line, BAR(d, 0.055, px));
      tint = vec3(0.12, 0.30, 0.64);
    } else {
      paint = 1.0;
    }
    // Paint wears through where tires cross it
    float worn = lnoise(w * 5.5) * 0.55 + lnoise(w * 21.0) * 0.45;
    float left = 1.0 - smoothstep(0.50 - 0.55 * (wear - 0.35), 0.98 - 0.45 * (wear - 0.35), worn + 0.12 * step(3.2, y));
    paint *= mix(mix(0.92, 0.42, wear), clamp(left, 0.0, 1.0), 0.75) * mix(1.0, 0.8, smoothstep(40.0, 160.0, dist));
    // Oil under where engines sit
    float stall = floor(x);
    vec2 h = lhash2(vec2(stall, seed * 311.0 + floor(vLotPos.x * 0.01)));
    vec2 o = vec2((fract(x) - 0.5) * ${STALL.toFixed(2)} - (h.x - 0.5) * 0.5, y - 1.25 - h.y * 0.5);
    float drip = (what < 0.5 ? 1.0 : 0.0) * smoothstep(0.75, 0.10, length(o * vec2(1.0, 0.75)) + (lnoise(w * 3.0) - 0.5) * 0.5) * h.x * (0.25 + 0.75 * wear);
    float dark = 0.42 * drip * (1.0 - smoothstep(30.0, 90.0, dist));
    diffuseColor.a = max(paint, dark);
    if (diffuseColor.a < 0.01) discard;
    diffuseColor.rgb = mix(vec3(0.018), tint * (0.86 + 0.2 * worn), paint / (paint + dark * (1.0 - paint) + 1e-4));
  }
`;

const EDGE_LOOK = /* glsl */ `
  {
    vec2 w = vLotPos.xz;
    float near = 1.0 - smoothstep(12.0, 45.0, length(vViewPosition));
    float walk = step(0.5, vColor.g), wear = vColor.r;
    float every = mix(3.0, 1.5, walk);
    float slab = floor(vLotUv.y / every);
    float tone = 0.90 + 0.20 * lhash(vec2(slab, floor(vColor.b * 512.0)));
    float d = min(fract(vLotUv.y / every), 1.0 - fract(vLotUv.y / every)) * every;
    if (walk > 0.5) d = min(d, abs(vLotUv.x - 1.0));
    diffuseColor.rgb = mix(vec3(0.44, 0.43, 0.41), vec3(0.30, 0.29, 0.27), wear) * tone * (0.84 + 0.18 * lnoise(w * 1.3) + 0.16 * mix(0.5, lhash(floor(w * 60.0)), near));
    diffuseColor.rgb *= 1.0 - 0.45 * near * (1.0 - smoothstep(0.006, 0.022, d));
  }
`;

const BED_LOOK = /* glsl */ `
  {
    vec2 w = vLotPos.xz;
    float near = 1.0 - smoothstep(12.0, 50.0, length(vViewPosition));
    float chip = mix(0.5, lhash(floor(w * vec2(38.0, 26.0))), near);
    vec3 mulch = mix(vec3(0.034, 0.025, 0.019), vec3(0.092, 0.066, 0.049), chip);
    vec3 grass = mix(vec3(0.060, 0.090, 0.026), vec3(0.130, 0.165, 0.055), mix(0.5, lhash(floor(w * vec2(70.0, 44.0))), near));
    diffuseColor.rgb = mix(mulch, grass, step(0.3, vColor.b) * smoothstep(0.35, 0.6, lnoise(w * 1.4) + 0.25));
  }
`;

function groundMaterial(key: string, pars: string, look: string, wet: { value: number }, options: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.02, ...options });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLotWet = wet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLotPos;\nvarying vec2 vLotUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLotPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvLotUv = uv;');
    if (key === 'paint') shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z -= 0.00006 * gl_Position.w;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLotPos;\nvarying vec2 vLotUv;\nuniform float uLotWet;\n${pars}`)
      .replace('#include <color_fragment>', look);
    if (key === 'lot') {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.46, clamp(uLotWet * 0.5, 0.0, 0.5)), 0.05, lotPuddle);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.4, lotPuddle);');
    }
  };
  mat.customProgramCacheKey = () => `revere-lots-${key}`;
  return mat;
}

// ---------------------------------------------------------------- furniture

function merged(parts: [THREE.BufferGeometry, number, number, number][]): THREE.BufferGeometry {
  const buf = newBuf();
  for (const [geom, x, y, z] of parts) {
    geom.translate(x, y, z);
    const base = buf.positions.length / 3;
    buf.positions.push(...(geom.getAttribute('position').array as Float32Array));
    buf.normals.push(...(geom.getAttribute('normal').array as Float32Array));
    buf.uvs.push(...(geom.getAttribute('uv').array as Float32Array));
    for (const i of geom.getIndex()!.array) buf.indices.push(base + i);
    geom.dispose();
  }
  return finish({ ...buf, colors: undefined });
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** One corral for shopping carts, a stall long: rails on three sides, a sign, and a few nested carts. */
function cartReturn(): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number, number, number][] = [];
  for (const x of [-1.05, 1.05]) {
    for (const y of [0.35, 0.95]) parts.push([box(0.05, 0.05, 4.4), x, y, 0]);
    for (const z of [-2.2, -0.7, 0.8, 2.2]) parts.push([box(0.06, 1.0, 0.06), x, 0.5, z]);
  }
  for (const y of [0.35, 0.95]) parts.push([box(2.1, 0.05, 0.05), 0, y, -2.2]);
  parts.push([box(0.06, 2.3, 0.06), 1.05, 1.15, -2.2], [box(0.03, 0.42, 0.62), 1.05, 2.1, -2.2]);
  for (let i = 0; i < 5; i++) {
    const z = -1.5 + i * 0.34;
    parts.push([box(0.58, 0.03, 0.8), -0.35, 0.52, z], [box(0.58, 0.44, 0.03), -0.35, 0.76, z - 0.4], [box(0.03, 0.4, 0.8), -0.64, 0.74, z], [box(0.03, 0.4, 0.8), -0.06, 0.74, z], [box(0.62, 0.04, 0.04), -0.35, 1.0, z + 0.44], [box(0.5, 0.06, 0.7), -0.35, 0.16, z]);
  }
  return merged(parts);
}

function lightPole(): [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry] {
  const base = new THREE.CylinderGeometry(0.29, 0.31, 0.95, 12);
  const pole = merged([
    [box(0.15, 8.0, 0.15), 0, 4.8, 0],
    [box(0.09, 0.09, 1.3), 0, 8.72, 0],
    [box(0.38, 0.13, 0.62), 0, 8.76, 0.72],
    [box(0.38, 0.13, 0.62), 0, 8.76, -0.72],
  ]);
  const lens = merged([
    [box(0.30, 0.07, 0.52), 0, 8.67, 0.72],
    [box(0.30, 0.07, 0.52), 0, 8.67, -0.72],
  ]);
  base.translate(0, 0.35, 0);
  return [base, pole, lens];
}

// ---------------------------------------------------------------- building it all

export interface LotsResult {
  /** Parked cars: [x, z, heading], heading 0 looking toward -Z. */
  carSpots: [number, number, number][];
  isInsideLot: (x: number, z: number) => boolean;
  /** Where the light poles stand. */
  lamps: { x: number; z: number }[];
}

/** Most parked cars per 100 m square, so a full mall lot stays drawable. */
const CARS_PER_BLOCK = 46;

export async function buildRevereLots(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  lampGlowMaterial: THREE.Material,
  wetness: { value: number }
): Promise<LotsResult> {
  const [ground, paint, curbs, beds] = [newBuf(), newBuf(), newBuf(), newBuf()];
  const stops: InstancedPlacement[] = [];
  const poles: InstancedPlacement[] = [];
  const returns: InstancedPlacement[] = [];
  const carSpots: [number, number, number][] = [];
  const crowd = new Map<string, number>();
  const poleAt = new Map<string, Pt[]>();

  for (const lot of readLots()) {
    await breathe();
    const color = [lot.wear, lot.dirt ? 1 : 0, lot.seed];
    pave(ground, lot.rings, lot.box, color);
    for (const d of lot.drives) {
      const len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
      const n: Pt = [(-(d.b[1] - d.a[1]) / len) * d.half, ((d.b[0] - d.a[0]) / len) * d.half];
      const ring: Pt[] = [[d.a[0] + n[0], d.a[1] + n[1]], [d.b[0] + n[0], d.b[1] + n[1]], [d.b[0] - n[0], d.b[1] - n[1]], [d.a[0] - n[0], d.a[1] - n[1]]];
      pave(ground, [ring], [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))], color);
    }
    for (let i = 0; i < lot.rings.length; i++) {
      edgeRing(lot, i, curbs);
      if (i > 0) bedInside(lot, i, beds);
    }
    for (const isle of lot.islands) if (!collider.touches(isle.x, isle.z, 0.8)) island(isle, lot, curbs, beds);

    const total = lot.rows.reduce((n, r) => n + r.count, 0);
    // The middles of the storefront walks: people park, and accessible spaces are painted, near these
    const doors: Pt[] = [];
    lot.rings.forEach((ring, r) => ring.forEach((p, i) => lot.edges[r][i] === '2' && doors.push([(p[0] + ring[(i + 1) % ring.length][0]) / 2, (p[1] + ring[(i + 1) % ring.length][1]) / 2])));
    const toDoor = (x: number, z: number): number => Math.min(...doors.map((p) => Math.hypot(p[0] - x, p[1] - z)), 1e5);
    let best = Infinity;
    let accessible: { row: Row; first: boolean } | null = null;
    if (total >= 20) {
      for (const row of lot.rows) {
        if (row.count < 5) continue;
        for (const first of [true, false]) {
          const s = first ? 1 : row.count - 1;
          const [x, z] = [row.x + row.u[0] * s * STALL, row.z + row.u[1] * s * STALL];
          const d = toDoor(x, z);
          if (d < best || !accessible) [best, accessible] = [d, { row, first }];
        }
      }
    }
    const shop = Math.floor(lot.use / 10) === 32 && total > 160;

    lot.rows.forEach((row, rowAt) => {
      const seat = (s: number, deep: number): Pt => [row.x + row.u[0] * s * STALL + row.v[0] * deep, row.z + row.u[1] * s * STALL + row.v[1] * deep];
      const kinds: number[] = [];
      for (let s = 0; s < row.count; s++) {
        const [x, z] = seat(s + 0.5, DEPTH / 2);
        const blocked = collider.touches(x, z, 2.1) || roadGrid.minCurbClearance(x, z) < 2.2;
        const fromEnd = accessible?.row === row ? (accessible.first ? s : row.count - 1 - s) : 9;
        kinds.push(blocked ? -1 : fromEnd < 3 ? (fromEnd === 1 ? 2 : 1) : shop && rowAt % 5 === 2 && s === Math.floor(row.count / 2) ? 4 : 0);
      }
      const quad = (from: number, to: number, what: number) => {
        const c = [lot.wear, what / 8, lot.seed];
        const at = (s: number, deep: number) => vertex(paint, ...seat(s, deep), PAVE + 0.012, UP, [s, deep], c);
        const pad = 0.06 / STALL;
        flat(paint, at(from - pad, -0.02), at(to + pad, -0.02), at(to + pad, DEPTH), at(from - pad, DEPTH));
      };
      for (let s = 0; s < row.count; ) {
        let e = s + 1;
        while (e < row.count && e - s < 3 && kinds[e] === kinds[s]) e++;
        if (kinds[s] >= 0) quad(s, e, kinds[s]);
        s = e;
      }
      const [ex, ez] = seat(row.count / 2, -1.2);
      const facesEdge = !insideRings(ex, ez, lot.rings);
      const nose = Math.atan2(-row.v[0], row.v[1]);
      const chance = row.full === 9 ? (shop ? 0.42 : 0.3 + 0.2 * lot.seed) : (row.full / 8) * 0.9;
      for (let s = 0; s < row.count; s++) {
        if (kinds[s] < 0) continue;
        const [x, z] = seat(s + 0.5, DEPTH / 2);
        const roll = hash(x * 3.7 + z * 1.3);
        if (kinds[s] === 4) {
          returns.push({ x, y: getTerrainHeight(x, z) + PAVE, z, ry: Math.atan2(row.v[0], row.v[1]) });
          continue;
        }
        if (facesEdge && total < 220 && lot.seed > 0.3) {
          const [sx, sz] = seat(s + 0.5, 0.75);
          stops.push({ x: sx, y: getTerrainHeight(sx, sz) + PAVE, z: sz, ry: Math.atan2(row.u[0], row.u[1]) + Math.PI / 2 + (roll - 0.5) * 0.05 });
        }
        const near = doors.length && total > 60 ? Math.max(0.45, 1.7 - toDoor(x, z) / 50) : 1;
        if (kinds[s] === 2 || roll > chance * (kinds[s] === 1 ? 0.5 : near)) continue;
        const block = `${Math.floor(x / 100)},${Math.floor(z / 100)}`;
        const here = crowd.get(block) ?? 0;
        if (here >= CARS_PER_BLOCK) continue;
        crowd.set(block, here + 1);
        const [cx, cz] = seat(s + 0.5 + (roll * 7 % 1 - 0.5) * 0.08, DEPTH / 2 + 0.1 + (roll * 13 % 1 - 0.5) * 0.4);
        carSpots.push([cx, cz, nose + ((roll * 29) % 1 < 0.14 ? Math.PI : 0) + ((roll * 17) % 1 - 0.5) * 0.05]);
      }
      // Light poles stand at the noses of the stalls, well apart
      if (total >= 24) {
        for (let s = Math.min(3, row.count / 2); s < row.count; s += 3) {
          const [x, z] = seat(Math.round(s), facesEdge ? -0.5 : 0);
          const [gx, gz] = [Math.floor(x / 34), Math.floor(z / 34)];
          let crowded = false;
          for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) crowded ||= (poleAt.get(`${gx + i},${gz + j}`) ?? []).some((p) => Math.hypot(p[0] - x, p[1] - z) < 34);
          if (crowded || roadGrid.minCurbClearance(x, z) < 2.5 || collider.touches(x, z, 1.5)) continue;
          poleAt.set(`${gx},${gz}`, [...(poleAt.get(`${gx},${gz}`) ?? []), [x, z]]);
          poles.push({ x, y: getTerrainHeight(x, z) + PAVE - 0.05, z, ry: Math.atan2(row.v[0], row.v[1]) });
        }
      }
    });

    // A stop line where cars leave a lot of any size
    if (lot.parking && total >= 30) {
      for (const m of lot.mouths) {
        const near = roadGrid.nearestRoad(m.x, m.z);
        if (!near) continue;
        const e = 0.6;
        const g: Pt = [roadGrid.minCurbClearance(m.x + e, m.z) - roadGrid.minCurbClearance(m.x - e, m.z), roadGrid.minCurbClearance(m.x, m.z + e) - roadGrid.minCurbClearance(m.x, m.z - e)];
        const len = Math.hypot(...g);
        if (len < 0.2) continue;
        const n: Pt = [g[0] / len, g[1] / len];
        // Leaving, the driver looks along -n and keeps right
        const right: Pt = [n[1], -n[0]];
        const c = [lot.wear, 3 / 8, lot.seed];
        const at = (across: number, deep: number) => vertex(paint, m.x + right[0] * across + n[0] * deep, m.z + right[1] * across + n[1] * deep, PAVE + 0.012, UP, [across, deep], c);
        if ([2.2, 5, 8].every((d) => insideRings(m.x + n[0] * d, m.z + n[1] * d, lot.rings))) flat(paint, at(0.15, 1.4), at(m.half - 0.3, 1.4), at(m.half - 0.3, 1.8), at(0.15, 1.8));
      }
    }
  }

  const mesh = (buf: Buf, mat: THREE.Material, maxDist: number, order = 0) => {
    for (const m of buildChunkedBufferMeshes(buf, mat, parent, chunkMgr, finish, { chunkSize: 300, maxDist, receiveShadow: true })) m.renderOrder = order;
  };
  mesh(ground, groundMaterial('lot', LOT_PARS, LOT_LOOK, wetness, { roughness: 0.93 }), 900);
  mesh(paint, groundMaterial('paint', NOISE, PAINT_LOOK, wetness, { roughness: 0.8, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 340, -2);
  mesh(curbs, groundMaterial('edge', NOISE, EDGE_LOOK, wetness, { roughness: 0.92 }), 380);
  mesh(beds, groundMaterial('bed', NOISE, BED_LOOK, wetness, { roughness: 0.98 }), 320);

  const concrete = new THREE.MeshStandardMaterial({ color: 0xa9a7a1, roughness: 0.93 });
  const stop = box(1.8, 0.12, 0.16);
  stop.translate(0, 0.06, 0);
  buildChunkedInstancedMesh(stop, concrete, stops, parent, chunkMgr, { chunkSize: 240, maxDist: 130, receiveShadow: true });
  const [base, pole, lens] = lightPole();
  buildChunkedInstancedMesh(base, concrete, poles, parent, chunkMgr, { chunkSize: 320, maxDist: 260, receiveShadow: true });
  buildChunkedInstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x38312c, roughness: 0.55, metalness: 0.5 }), poles, parent, chunkMgr, { chunkSize: 320, maxDist: 380, castShadow: true, shadowDist: 90 });
  buildChunkedInstancedMesh(lens, lampGlowMaterial, poles, parent, chunkMgr, { chunkSize: 320, maxDist: 380 });
  buildChunkedInstancedMesh(cartReturn(), new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.42, metalness: 0.65 }), returns, parent, chunkMgr, { chunkSize: 240, maxDist: 170, castShadow: true, shadowDist: 60 });

  return { carSpots, lamps: poles, isInsideLot: (x, z) => lotAt(x, z) !== null };
}
