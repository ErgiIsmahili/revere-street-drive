/**
 * Revere's playgrounds and the schoolyards around them.
 *
 * `playgrounds.json` says where each one is and what stands in it; `playgroundKit.ts` draws the equipment. Each
 * playground becomes one shape for its equipment and edging, one for its ground, one for its fence, one for painted
 * games and its sign, and one for the parts that move. Moving is left to the graphics chip, so nothing runs per frame.
 */
import * as THREE from 'three';
import file from '../data/playgrounds.json';
import { getTerrainHeight } from '../data/elevation';
import { BUILD, Kit, linear, PALETTES, Piece, V3 } from './playgroundKit';
import { keepCrisp } from './phoneMode';
import { releaseGeometryCpuArraysOnUpload, SpatialChunkManager } from './spatialChunks';
import { SpatialColliderGrid } from './spatialGrid';
import { breathe } from './startup';

type Pt = [number, number];
/** A painted game: what, where, turned how far (degrees), and how long in meters. */
type Mark = [kind: string, x: number, z: number, turn: number, length: number];

interface Playground {
  id: string;
  name: string;
  kind: string;
  outline: Pt[];
  surface: string;
  colors: string[];
  /** Round shapes in the second color: x, z, radius. */
  rounds?: V3[];
  border: string;
  palette: string;
  fence: string;
  gates: Pt[];
  /** It stands on a parking lot's paving, see revereLots.ts. */
  onLot?: boolean;
  pieces: Piece[];
}

/** Ground of a schoolyard. Without a surface it only keeps parked cars and lamp posts off a yard paved elsewhere. */
interface Yard {
  id: string;
  name: string;
  outline?: Pt[];
  ellipse?: number[];
  hole?: number[];
  surface?: string;
  colors?: string[];
  rounds?: V3[];
  curb?: string;
  /** It lies on a parking lot's paving, see revereLots.ts. */
  onLot?: boolean;
  marks?: Mark[];
  mouth?: number[];
  /** The ball court in the middle of it: x, z, length, width and turn in degrees, with its painted margin. */
  court?: number[];
}

const PLAYGROUNDS = file.playgrounds as unknown as Playground[];
const YARDS = file.yards as unknown as Yard[];

/** Points round an oval: middle x and z, half width, half depth. */
const oval = ([x, z, a, b]: number[], n = 28): Pt[] => Array.from({ length: n }, (_, i): Pt => [x + Math.cos((i / n) * Math.PI * 2) * a, z + Math.sin((i / n) * Math.PI * 2) * b]);
const yardRing = (y: Yard): Pt[] => y.outline ?? oval(y.ellipse ?? [0, 0, 0, 0]);

/** Trees the canopy map lacks, on the planted island in front of the Garfield School. */
export const SCHOOLYARD_TREES = (file.trees as number[][]).map(([x, z, r]) => ({ x, z, r, evergreen: false }));

/** Where cars drive into a schoolyard: x, z and half the width, so the curb drops there. */
export const SCHOOLYARD_MOUTHS = YARDS.flatMap((y) => (y.mouth ? [y.mouth as V3] : []));

/** How far a point is outside a court's slab, 0 on it. */
function offCourt(x: number, z: number, [cx, cz, length, width, turn]: number[]): number {
  const a = (turn * Math.PI) / 180;
  const [dx, dz] = [x - cx, z - cz];
  return Math.hypot(Math.max(0, Math.abs(dx * Math.cos(a) + dz * Math.sin(a)) - length / 2), Math.max(0, Math.abs(dz * Math.cos(a) - dx * Math.sin(a)) - width / 2));
}

/** Spots along the edges of courts in schoolyards, with the height the ground has to stay under so it does not cover them. */
export function schoolyardCourtLimits(): V3[] {
  return YARDS.flatMap(({ court }) => {
    if (!court) return [];
    const [x, z, length, width, turn] = court;
    const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
    const y = getTerrainHeight(x, z) + 0.05;
    return [-0.5, -0.25, 0, 0.25, 0.5].flatMap((u) => [-0.5, 0, 0.5].map((v): V3 => [x + u * length * c - v * width * s, z + u * length * s + v * width * c, y]));
  });
}

// ---------------------------------------------------------------- what is inside a playground

interface Area {
  ring: Pt[];
  box: [number, number, number, number];
}
const areaOf = (ring: Pt[]): Area => ({ ring, box: [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))] });
const PLAY_AREAS = PLAYGROUNDS.map((p) => areaOf(p.outline));
const AREAS = [...PLAY_AREAS, ...YARDS.map((y) => areaOf(yardRing(y)))];

/** Map squares with a playground in or near them: most of the city can be ruled out at once. */
const SQUARE = 64;
const NEAR = 16;
const squareKey = (i: number, j: number): number => (i + 32768) * 65536 + (j + 32768);
const squares = new Map<number, Area[]>();
for (const area of AREAS) {
  const [x0, z0, x1, z1] = area.box;
  for (let i = Math.floor((x0 - NEAR) / SQUARE); i <= Math.floor((x1 + NEAR) / SQUARE); i++) {
    for (let j = Math.floor((z0 - NEAR) / SQUARE); j <= Math.floor((z1 + NEAR) / SQUARE); j++) {
      const list = squares.get(squareKey(i, j));
      if (list) list.push(area);
      else squares.set(squareKey(i, j), [area]);
    }
  }
}

function inRing(x: number, z: number, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

/** How far a point is from the nearest edge of a ring, squared, and which edge that is. */
function nearestEdge(x: number, z: number, ring: Pt[]): { d2: number; edge: number; t: number } {
  let best = { d2: Infinity, edge: 0, t: 0 };
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    const d2 = (x - ax - ex * t) ** 2 + (z - az - ez * t) ** 2;
    if (d2 < best.d2) best = { d2, edge: i, t };
  }
  return best;
}

/** Whether a point is in a playground or schoolyard, or within `pad` meters (at most 16) of one. */
export function isInsidePlayground(x: number, z: number, pad = 0): boolean {
  const list = squares.get(squareKey(Math.floor(x / SQUARE), Math.floor(z / SQUARE)));
  if (!list) return false;
  for (const { ring, box } of list) {
    if (x < box[0] - pad || x > box[2] + pad || z < box[1] - pad || z > box[3] + pad) continue;
    if (inRing(x, z, ring) || (pad > 0 && nearestEdge(x, z, ring).d2 < pad * pad)) return true;
  }
  return false;
}

/**
 * Fences on the map that go round a playground. They have no gates, so the playground draws its own instead.
 * A fence counts when all of it hugs one outline.
 */
export function isPlaygroundFence(points: [number, number][]): boolean {
  return PLAY_AREAS.some(({ ring, box }) => points.every(([x, z]) => x > box[0] - 5 && x < box[2] + 5 && z > box[1] - 5 && z < box[3] + 5 && nearestEdge(x, z, ring).d2 < 4.3 * 4.3));
}

/** Spots people step on to get to each gate, up to 3.5 m outside it. */
let paths: Pt[] | null = null;
function gatePaths(): Pt[] {
  return (paths ??= PLAYGROUNDS.flatMap(({ outline: ring, gates }) => {
    const out = grow(ring, 3.5);
    return gates.flatMap(([x, z]) => {
      const { edge, t } = nearestEdge(x, z, ring);
      const on = (r: Pt[], k: 0 | 1): number => r[edge][k] + (r[(edge + 1) % r.length][k] - r[edge][k]) * t;
      return [0.3, 0.55, 0.8, 1].map((f): Pt => [on(ring, 0) + (on(out, 0) - on(ring, 0)) * f, on(ring, 1) + (on(out, 1) - on(ring, 1)) * f]);
    });
  }));
}

/** Whether a stretch of some other fence would run through a playground or shut one of its gates. */
export function cutsPlayground(ax: number, az: number, bx: number, bz: number): boolean {
  if (PLAY_AREAS.some(({ ring }) => [0.02, 0.25, 0.5, 0.75, 0.98].some((t) => inRing(ax + (bx - ax) * t, az + (bz - az) * t, ring)))) return true;
  const fence: Pt[] = [[ax, az], [bx, bz]];
  return gatePaths().some(([x, z]) => Math.abs(x - ax) < 16 && Math.abs(z - az) < 16 && nearestEdge(x, z, fence).d2 < 1.1 * 1.1);
}

// ---------------------------------------------------------------- heights

/** Paving of a parking lot lies this far above the ground, in squares of 12 m. */
const LOT = 0.068;
const LOT_GRID = 12;

/** The ground as the lots draw it: straight between the corners of a 12 m grid. */
function lotGround(x: number, z: number): number {
  const [x0, z0] = [Math.floor(x / LOT_GRID) * LOT_GRID, Math.floor(z / LOT_GRID) * LOT_GRID];
  const [u, v] = [(x - x0) / LOT_GRID, (z - z0) / LOT_GRID];
  const [a, b, c, d] = [getTerrainHeight(x0, z0), getTerrainHeight(x0 + LOT_GRID, z0), getTerrainHeight(x0 + LOT_GRID, z0 + LOT_GRID), getTerrainHeight(x0, z0 + LOT_GRID)];
  return u > v ? a + (b - a) * u + (c - b) * v : a + (c - d) * u + (d - a) * v;
}

type Height = (x: number, z: number) => number;

/** Playgrounds slope no more than this, and are banked down to the ground over the last few meters. */
const STEEPEST = 0.085;
const BANK = 3.2;
const STEP = 0.12;

/** One slightly sloping plane that clears the ground everywhere inside an outline, as playgrounds are graded. */
function levelPlane(ring: Pt[], ground: Height): Height {
  const [mx, mz] = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  const { box } = areaOf(ring);
  const spots: V3[] = [];
  const spot = (x: number, z: number) => spots.push([x - mx, z - mz, ground(x, z)]);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
    for (let k = 0; k < n; k++) spot(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
  });
  for (let x = box[0] + 1; x < box[2]; x += 2) for (let z = box[1] + 1; z < box[3]; z += 2) if (inRing(x, z, ring)) spot(x, z);
  const mean = [0, 1, 2].map((k) => spots.reduce((s, p) => s + p[k], 0) / spots.length);
  let [xx, zz, xz, xy, zy] = [0, 0, 0, 0, 0];
  for (const p of spots) {
    const [x, z, y] = [p[0] - mean[0], p[1] - mean[1], p[2] - mean[2]];
    xx += x * x;
    zz += z * z;
    xz += x * z;
    xy += x * y;
    zy += z * y;
  }
  const det = xx * zz - xz * xz || 1;
  let [gx, gz] = [(xy * zz - zy * xz) / det, (xx * zy - xz * xy) / det];
  const steep = Math.hypot(gx, gz) / STEEPEST;
  if (steep > 1) [gx, gz] = [gx / steep, gz / steep];
  let lift = -Infinity;
  for (const [x, z, y] of spots) lift = Math.max(lift, y - gx * x - gz * z);
  return (x, z) => lift + 0.02 + gx * (x - mx) + gz * (z - mz);
}

/** The plane, let down to a small step above the ground along the edges. `flat` tells whether that changes anything. */
function bankedPlane(ring: Pt[], ground: Height): { height: Height; flat: boolean } {
  const plane = levelPlane(ring, ground);
  const low: Height = (x, z) => Math.min(plane(x, z), ground(x, z) + STEP);
  let most = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    for (const t of [0, 0.2, 0.4, 0.6, 0.8]) {
      const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      most = Math.max(most, plane(x, z) - low(x, z));
    }
  });
  if (most < 0.12) return { height: plane, flat: true };
  return {
    flat: false,
    height: (x, z) => {
      const t = inRing(x, z, ring) ? Math.min(1, Math.sqrt(nearestEdge(x, z, ring).d2) / BANK) : 0;
      const [a, b] = [low(x, z), plane(x, z)];
      return a + (b - a) * t * t * (3 - 2 * t);
    },
  };
}

// ---------------------------------------------------------------- ground shapes

interface Ground {
  positions: number[];
  normals: number[];
  colors: number[];
  tints: number[];
  looks: number[];
  rounds: number[];
  indices: number[];
}
const newGround = (): Ground => ({ positions: [], normals: [], colors: [], tints: [], looks: [], rounds: [], indices: [] });

const KIND: Record<string, number> = { chips: 0, rubber: 1, asphalt: 2, concrete: 3, mulch: 4, paint: 5 };

interface Look {
  surface: string;
  colors: string[];
  rounds?: V3[];
  seed: number;
}

/** Lays a surface over an outline, in pieces no longer than `piece` meters so it follows the ground, with a rim down to the soil. */
function lay(out: Ground, origin: V3, ring: Pt[], hole: Pt[] | null, height: Height, look: Look, piece: number): void {
  const base = linear(look.colors[0]);
  const tint = linear(look.colors[1] ?? look.colors[0]);
  const rounds = [0, 1].flatMap((k) => {
    const r = look.rounds?.[k];
    return r ? [r[0] - origin[0], r[1] - origin[2], r[2]] : [0, 0, 0];
  });
  const at = new Map<string, number>();
  const corner = (x: number, z: number, down = 0, n: V3 = [0, 1, 0]): number => {
    const key = `${x.toFixed(3)},${z.toFixed(3)}`;
    const known = down === 0 ? at.get(key) : undefined;
    if (known !== undefined) return known;
    const k = out.positions.length / 3;
    out.positions.push(x - origin[0], height(x, z) - down - origin[1], z - origin[2]);
    out.normals.push(...n);
    out.colors.push(...base);
    out.tints.push(...tint);
    out.looks.push(KIND[look.surface] ?? 0, look.seed);
    out.rounds.push(...rounds);
    if (down === 0) at.set(key, k);
    return k;
  };
  const up = (a: Pt, b: Pt, c: Pt): void => {
    const turn = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    const [i, j, k] = [corner(...a), corner(...b), corner(...c)];
    if (turn >= 0) out.indices.push(i, j, k);
    else out.indices.push(i, k, j);
  };
  // Long edges are halved from both sides alike, so neighboring pieces always meet
  const long = (a: Pt, b: Pt): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) > piece;
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const split = (a: Pt, b: Pt, c: Pt): void => {
    const [ab, bc, ca] = [long(a, b), long(b, c), long(c, a)];
    if (!ab && !bc && !ca) return up(a, b, c);
    if (ab && bc && ca) {
      const [p, q, r] = [mid(a, b), mid(b, c), mid(c, a)];
      split(a, p, r);
      split(p, b, q);
      split(r, q, c);
      split(p, q, r);
    } else if (ab && bc) {
      const [p, q] = [mid(a, b), mid(b, c)];
      split(p, b, q);
      split(a, p, q);
      split(a, q, c);
    } else if (bc && ca) split(b, c, a);
    else if (ca && ab) split(c, a, b);
    else if (ab) {
      const p = mid(a, b);
      split(a, p, c);
      split(p, b, c);
    } else if (bc) split(b, c, a);
    else split(c, a, b);
  };
  const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
  const inner = hole ? hole.map(([x, z]) => new THREE.Vector2(x, z)) : [];
  const all = [...ring, ...(hole ?? [])];
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, hole ? [inner] : [])) split(all[a], all[b], all[c]);

  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / piece));
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const N: V3 = [(b[1] - a[1]) / len, 0, -(b[0] - a[0]) / len];
    for (let k = 0; k < n; k++) {
      const [p, q]: Pt[] = [k / n, (k + 1) / n].map((t): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      const c = [corner(...p, 1e-4, N), corner(...q, 1e-4, N), corner(...q, 0.3, N), corner(...p, 0.3, N)];
      out.indices.push(c[0], c[1], c[2], c[0], c[2], c[3], c[0], c[2], c[1], c[0], c[3], c[2]);
    }
  });
}

// ---------------------------------------------------------------- looks

const NOISE = /* glsl */ `
  float pgHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float pgNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(pgHash(i), pgHash(i + vec2(1.0, 0.0)), f.x), mix(pgHash(i + vec2(0.0, 1.0)), pgHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float pgChips(vec2 w, float near) {
    if (near < 0.01) return 0.56;
    float best = 0.0;
    for (int k = 0; k < 3; k++) {
      float a = 0.4 + float(k) * 1.07;
      vec2 q = vec2(w.x * cos(a) + w.y * sin(a), w.y * cos(a) - w.x * sin(a)) * vec2(11.0, 34.0) + float(k) * 17.0;
      vec2 e = abs(fract(q) - 0.5);
      best = max(best, pgHash(floor(q)) * (1.0 - smoothstep(0.32, 0.5, max(e.x, e.y))));
    }
    return mix(0.56, best, near);
  }
`;

const GROUND_LOOK = /* glsl */ `
  {
    vec2 w = vPgPos;
    float kind = floor(vPgLook.x + 0.5), seed = vPgLook.y;
    float dist = length(vViewPosition);
    float near = 1.0 - smoothstep(9.0, 34.0, dist), mid = 1.0 - smoothstep(35.0, 110.0, dist);
    float big = pgNoise(w * 0.16 + seed * 9.0), some = pgNoise(w * 0.9 + seed), fine = pgNoise(w * 4.7);
    vec3 c = vColor.rgb;
    // The second color fills one or two uneven rounds
    float d = 1e3;
    for (int k = 0; k < 2; k++) {
      vec3 r = k == 0 ? vPgRoundA : vPgRoundB;
      if (r.z < 0.1) continue;
      vec2 v = w - r.xy;
      float a = atan(v.y, v.x);
      d = min(d, length(v) - r.z * (1.0 + 0.10 * sin(a * 3.0 + seed * 5.0) + 0.05 * sin(a * 5.0 + 1.7)));
    }
    float px = max(fwidth(d), 0.004);
    c = mix(c, vPgTint, 1.0 - smoothstep(-px, px, d));
    if (kind < 0.5 || (kind > 3.5 && kind < 4.5)) {
      // Loose chips, scuffed paler where children run and darker where they stay damp
      c *= 0.50 + 0.62 * pgChips(w, near) + 0.20 * some;
      c *= 0.74 + 0.44 * big;
    } else if (kind < 1.5) {
      float grain = mix(0.5, pgHash(floor(w * 95.0)), near);
      c *= 0.58 + 0.16 * grain + 0.10 * big + 0.06 * fine;
      c = mix(c, vec3(0.05), 0.20 * near * step(0.86, pgHash(floor(w * 70.0) + 5.0)));
    } else {
      float slabs = 0.0;
      if (kind < 3.5 && kind > 2.5) {
        vec2 q = vec2(w.x * cos(seed) + w.y * sin(seed), w.y * cos(seed) - w.x * sin(seed)) / 1.8;
        vec2 e = (0.5 - abs(fract(q) - 0.5)) * 1.8;
        c *= 0.93 + 0.12 * pgHash(floor(q));
        slabs = 1.0 - smoothstep(0.008, 0.02 + fwidth(q.x) * 1.8, min(e.x, e.y));
      } else {
        // Old asphalt, or paint on it wearing through
        vec2 bend = (vec2(pgNoise(w * 0.8), pgNoise(w * 0.8 + 31.0)) - 0.5) * 1.3;
        vec2 g = abs(fract((w + bend) / vec2(9.0, 11.0) + seed) - 0.5) * vec2(9.0, 11.0);
        slabs = (1.0 - smoothstep(0.010, 0.022 + fwidth(g.x + g.y), min(g.x, g.y))) * step(0.42, pgNoise(w * 0.11 + 40.0));
        if (kind > 4.5) c = mix(c, vec3(0.13, 0.13, 0.135), 0.55 * smoothstep(0.62, 0.86, some * 0.55 + fine * 0.45) * mid);
      }
      c *= 1.0 - 0.34 * slabs * mid;
      c *= 0.62 + 0.18 * big + 0.12 * fine + 0.14 * mix(0.5, pgHash(floor(w * 55.0)), near);
    }
    c *= mix(1.0, 0.76, clamp(uPgWet * 0.55, 0.0, 0.55));
    diffuseColor.rgb = c;
  }
`;

function groundMaterial(wet: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.6 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPgWet = wet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 pgTint;\nattribute vec2 pgLook;\nattribute vec3 pgRoundA;\nattribute vec3 pgRoundB;\nvarying vec2 vPgPos;\nvarying vec3 vPgTint;\nvarying vec2 vPgLook;\nvarying vec3 vPgRoundA;\nvarying vec3 vPgRoundB;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPgPos = position.xz;\nvPgTint = pgTint;\nvPgLook = pgLook;\nvPgRoundA = pgRoundA;\nvPgRoundB = pgRoundB;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vPgPos;\nvarying vec3 vPgTint;\nvarying vec2 vPgLook;\nvarying vec3 vPgRoundA;\nvarying vec3 vPgRoundB;\nuniform float uPgWet;\n${NOISE}`)
      .replace('#include <color_fragment>', GROUND_LOOK);
  };
  mat.customProgramCacheKey = () => 'revere-playground-ground';
  return mat;
}

/** Swings sway and merry-go-rounds turn about their own point, all in the vertex shader. */
function moves(mat: THREE.Material, time: { value: number }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPgTime = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 pgPivot;
        attribute vec4 pgMotion;
        uniform float uPgTime;
        vec3 pgMove(vec3 r) {
          float amount = pgMotion.z;
          if (amount < 0.0) {
            float a = mod(uPgTime * amount, 6.2831853);
            return vec3(r.x * cos(a) - r.z * sin(a), r.y, r.x * sin(a) + r.z * cos(a));
          }
          float a = amount * sin(mod(uPgTime * 2.15 + pgMotion.w, 6.2831853));
          float along = dot(r.xz, pgMotion.xy);
          float to = along * cos(a) - r.y * sin(a);
          return vec3(r.x + pgMotion.x * (to - along), along * sin(a) + r.y * cos(a), r.z + pgMotion.y * (to - along));
        }`
      )
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = pgMove(objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = pgPivot + pgMove(transformed - pgPivot);');
  };
  mat.customProgramCacheKey = () => 'revere-playground-moves';
}

/** Chain link, half a meter across, in light gray for its color to be multiplied in. */
function chainLink(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.7;
  for (let i = -S; i <= S * 2; i += S / 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.moveTo(i + S, 0);
    ctx.lineTo(i, S);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Where each painted game is on the sheet: left, top, width, height in pixels of 1024 x 512. */
const SHEET: Record<string, [number, number, number, number]> = {
  snake: [0, 0, 512, 256],
  foursquare: [512, 0, 256, 256],
  circle: [768, 0, 256, 256],
  hopscotch: [0, 256, 512, 160],
  sign: [512, 256, 340, 256],
};

function paintSheet(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  keepCrisp(c);
  const g = c.getContext('2d')!;
  const [WHITE, YELLOW, BLUE, RED, GREEN] = ['#e9e7dc', '#dcb23a', '#4a80b8', '#bd4a3f', '#5b9a4c'];
  const colors = [RED, YELLOW, BLUE, GREEN];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const letter = (text: string, x: number, y: number, size: number, color: string) => {
    g.fillStyle = color;
    g.font = `bold ${size}px Arial, Helvetica, sans-serif`;
    g.fillText(text, x, y);
  };

  // Alphabet snake: 26 round spots along a wave, with a head
  for (let i = 25; i >= 0; i--) {
    const t = i / 25;
    const [x, y] = [48 + t * 408, 128 + Math.sin(t * Math.PI * 3.2) * 84];
    g.fillStyle = colors[i % 4];
    g.beginPath();
    g.arc(x, y, i === 0 ? 30 : 21, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = WHITE;
    g.lineWidth = 3;
    g.stroke();
    letter(String.fromCharCode(65 + i), x, y + 1, i === 0 ? 24 : 21, WHITE);
  }
  // Four square
  g.strokeStyle = WHITE;
  g.lineWidth = 6;
  g.strokeRect(520, 8, 240, 240);
  g.beginPath();
  g.moveTo(640, 8);
  g.lineTo(640, 248);
  g.moveTo(520, 128);
  g.lineTo(760, 128);
  g.stroke();
  ['1', '2', '3', '4'].forEach((n, i) => letter(n, 580 + (i === 1 || i === 2 ? 120 : 0), 68 + (i > 1 ? 120 : 0), 46, YELLOW));
  // Counting circle
  for (let i = 0; i < 12; i++) {
    const [a, b] = [(i / 12) * Math.PI * 2, ((i + 1) / 12) * Math.PI * 2];
    g.fillStyle = colors[i % 4];
    g.globalAlpha = 0.75;
    g.beginPath();
    g.moveTo(896, 128);
    g.arc(896, 128, 120, a, b);
    g.fill();
    g.globalAlpha = 1;
    letter(`${i + 1}`, 896 + Math.cos((a + b) / 2) * 94, 128 + Math.sin((a + b) / 2) * 94, 28, WHITE);
  }
  g.strokeStyle = WHITE;
  g.lineWidth = 5;
  for (const r of [120, 64]) {
    g.beginPath();
    g.arc(896, 128, r, 0, Math.PI * 2);
    g.stroke();
  }
  // Hopscotch, read from the left
  const cell = 52;
  let [col, n] = [0, 1];
  for (const row of [1, 1, 1, 2, 1, 2, 1, 1]) {
    for (let k = 0; k < row; k++) {
      const [x, y] = [14 + col * (cell + 8), 336 + (row === 1 ? -cell / 2 : k ? 2 : -cell - 2)];
      g.strokeStyle = n % 2 ? WHITE : YELLOW;
      g.lineWidth = 5;
      g.strokeRect(x, y, cell, cell);
      letter(`${n}`, x + cell / 2, y + cell / 2, 32, n % 2 ? WHITE : YELLOW);
      n++;
    }
    col++;
  }
  // Paint wears away in specks and streaks
  let seed = 41;
  const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 5200; i++) {
    g.globalAlpha = 0.25 + R() * 0.6;
    const [x, y, r] = [R() * 1024, R() * 420, 0.6 + R() * R() * 5];
    if (x > 505 && y > 250) continue;
    g.fillRect(x, y, r * (1 + R() * 2), r);
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;

  // Rules sign, in general words
  const [sx, sy] = [512, 256];
  g.fillStyle = '#1f5a3c';
  g.fillRect(sx, sy, 340, 256);
  g.fillStyle = '#f3f2ea';
  g.fillRect(sx + 6, sy + 54, 328, 196);
  letter('PLAYGROUND RULES', sx + 170, sy + 30, 29, '#ffffff');
  ['Open dawn to dusk', 'Adults stay with children', 'For ages 2 to 12', 'No dogs   No smoking', 'Take your trash with you', 'Play nicely and have fun!'].forEach((line, i) => letter(line, sx + 170, sy + 76 + i * 31, 22, '#24382e'));

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------------------------------------------------------------- building it

const BORDER: Record<string, { color: string; top: number; width: number }> = {
  timber: { color: '#7b5d40', top: 0.13, width: 0.15 },
  plastic: { color: '#2c2e31', top: 0.11, width: 0.12 },
  concrete: { color: '#a9a69d', top: 0.012, width: 0.2 },
};
const GATE = 1.05;
const FENCE_OUT = 0.3;
const FENCE_HIGH = 1.15;

interface Flat {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}
const newFlat = (): Flat => ({ positions: [], normals: [], uvs: [], colors: [], indices: [] });

/** Moves every edge of an outline outward by the same distance. */
function grow(ring: Pt[], by: number): Pt[] {
  let area = 0;
  ring.forEach((p, i) => (area += p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1]));
  const out = area > 0 ? by : -by;
  const normal = (i: number): Pt => {
    const [a, b] = [ring[(i + ring.length) % ring.length], ring[(i + 1) % ring.length]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
  };
  return ring.map((p, i): Pt => {
    const [m, n] = [normal(i - 1), normal(i)];
    const f = out / Math.max(0.35, 1 + m[0] * n[0] + m[1] * n[1]);
    return [p[0] + (m[0] + n[0]) * f, p[1] + (m[1] + n[1]) * f];
  });
}

/** Stretches [from, to] of an edge that are left when the gates are cut out of it. */
function betweenGates(a: Pt, b: Pt, gates: Pt[], half: number): [number, number][] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [tx, tz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const cuts = gates
    .map(([x, z]) => ({ s: (x - a[0]) * tx + (z - a[1]) * tz, off: Math.abs((x - a[0]) * tz - (z - a[1]) * tx) }))
    .filter((g) => g.off < 0.9 && g.s > 0 && g.s < len)
    .sort((p, q) => p.s - q.s);
  const out: [number, number][] = [];
  let from = 0;
  for (const { s } of cuts) {
    if (s - half - from > 0.2) out.push([from, s - half]);
    from = s + half;
  }
  if (len - from > 0.2) out.push([from, len]);
  return out;
}

/** Equipment shapes with directions and colors packed into bytes, a third of the usual size. */
function packed(kit: Kit): THREE.BufferGeometry {
  const n = kit.positions.length / 3;
  const normals = new Int8Array(n * 4);
  const colors = new Uint8Array(n * 4).fill(255);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      normals[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, kit.normals[i * 3 + k])) * 127);
      colors[i * 4 + k] = Math.round(Math.max(0, Math.min(1, kit.colors[i * 3 + k])) * 255);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(kit.positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 4, true));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  geom.setIndex(kit.indices);
  if (kit.motions.length) {
    const [pivot, motion] = [new Float32Array(n * 3), new Float32Array(n * 4)];
    for (let i = 0; i < n; i++) {
      pivot.set(kit.motions.slice(i * 7, i * 7 + 3), i * 3);
      motion.set(kit.motions.slice(i * 7 + 3, i * 7 + 7), i * 4);
    }
    geom.setAttribute('pgPivot', new THREE.BufferAttribute(pivot, 3));
    geom.setAttribute('pgMotion', new THREE.BufferAttribute(motion, 4));
  }
  return geom;
}

export interface PlaygroundsResult {
  /** Height to stand at inside a playground or on a schoolyard's own surface, or null elsewhere. */
  surfaceY: (x: number, z: number) => number | null;
}

export async function buildPlaygrounds(
  parent: THREE.Object3D,
  chunkMgr: SpatialChunkManager,
  collider: SpatialColliderGrid,
  /** Height of the ground as drawn, which can differ a little from getTerrainHeight(). */
  drawnGround: Height,
  wetness: { value: number },
  time: { value: number }
): Promise<PlaygroundsResult> {
  const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.06, envMapIntensity: 0.7, side: THREE.DoubleSide });
  const movingMat = solidMat.clone();
  moves(movingMat, time);
  const movingDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  moves(movingDepth, time);
  const groundMat = groundMaterial(wetness);
  const fenceMat = new THREE.MeshStandardMaterial({ map: chainLink(), vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.02, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.2 });
  const paintMat = new THREE.MeshStandardMaterial({ map: paintSheet(), transparent: true, depthWrite: false, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const surfaces: { area: Area; hole: Pt[] | null; height: Height }[] = [];

  const show = (geom: THREE.BufferGeometry, mat: THREE.Material, origin: V3, maxDist: number, shadowDist: number): THREE.Mesh => {
    geom.computeBoundingSphere();
    geom.computeBoundingBox();
    releaseGeometryCpuArraysOnUpload(geom);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(...origin);
    mesh.castShadow = shadowDist > 0;
    mesh.receiveShadow = true;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    parent.add(mesh);
    const ball = geom.boundingSphere!;
    chunkMgr.register(mesh, origin[0] + ball.center.x, origin[2] + ball.center.z, ball.radius, maxDist, shadowDist);
    return mesh;
  };
  const showGround = (g: Ground, origin: V3): void => {
    const geom = new THREE.BufferGeometry();
    const n = g.positions.length / 3;
    const [a, b] = [new Float32Array(n * 3), new Float32Array(n * 3)];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        a[i * 3 + k] = g.rounds[i * 6 + k];
        b[i * 3 + k] = g.rounds[i * 6 + 3 + k];
      }
    }
    geom.setAttribute('position', new THREE.Float32BufferAttribute(g.positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(g.normals, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(g.colors, 3));
    geom.setAttribute('pgTint', new THREE.Float32BufferAttribute(g.tints, 3));
    geom.setAttribute('pgLook', new THREE.Float32BufferAttribute(g.looks, 2));
    geom.setAttribute('pgRoundA', new THREE.BufferAttribute(a, 3));
    geom.setAttribute('pgRoundB', new THREE.BufferAttribute(b, 3));
    geom.setIndex(g.indices);
    show(geom, groundMat, origin, 460, 0);
  };
  const showFlat = (f: Flat, mat: THREE.Material, origin: V3, maxDist: number, order: number): void => {
    if (!f.indices.length) return;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(f.positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(f.normals, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(f.uvs, 2));
    if (f.colors.length) geom.setAttribute('color', new THREE.Float32BufferAttribute(f.colors, 3));
    geom.setIndex(f.indices);
    show(geom, mat, origin, maxDist, 0).renderOrder = order;
  };
  /** A box on the map that cars and walkers bump into. */
  const block = (corners: V3[]): void => {
    const pts = corners.map(([x, , z]): Pt => [x, z]);
    const { box } = areaOf(pts);
    collider.add({ minX: box[0], maxX: box[2], minZ: box[1], maxZ: box[3], pts });
  };
  /** A painted game lying on the ground. */
  const paintGame = (out: Flat, origin: V3, [kind, x, z, turn, length]: Mark, height: Height): void => {
    const [px, py, pw, ph] = SHEET[kind];
    const wide = (length * ph) / pw;
    const a = (turn * Math.PI) / 180;
    const [nx, nz] = [Math.max(2, Math.ceil(length / 1.5)), Math.max(2, Math.ceil(wide / 1.5))];
    const first = out.positions.length / 3;
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const [u, v] = [(i / nx - 0.5) * length, (j / nz - 0.5) * wide];
        const [wx, wz] = [x + u * Math.cos(a) - v * Math.sin(a), z + u * Math.sin(a) + v * Math.cos(a)];
        out.positions.push(wx - origin[0], height(wx, wz) + 0.014 - origin[1], wz - origin[2]);
        out.normals.push(0, 1, 0);
        out.uvs.push((px + (i / nx) * pw) / 1024, 1 - (py + (j / nz) * ph) / 512);
        if (i < nx && j < nz) {
          const k = first + j * (nx + 1) + i;
          out.indices.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
        }
      }
    }
  };

  for (const [at, pg] of PLAYGROUNDS.entries()) {
    await breathe();
    const ring = pg.outline;
    const { height: plane, flat: even } = bankedPlane(ring, (x, z) => Math.max(getTerrainHeight(x, z) + 0.07, drawnGround(x, z) + 0.03, pg.onLot ? lotGround(x, z) + LOT : -Infinity));
    surfaces.push({ area: PLAY_AREAS[at], hole: null, height: plane });
    const { box } = PLAY_AREAS[at];
    const [cx, cz] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const origin: V3 = [cx, plane(cx, cz), cz];
    const soil = (x: number, z: number): number => Math.min(getTerrainHeight(x, z), drawnGround(x, z));
    const local = (x: number, y: number, z: number): V3 => [x - origin[0], y - origin[1], z - origin[2]];

    const ground = newGround();
    lay(ground, origin, ring, null, plane, { surface: pg.surface, colors: pg.colors, rounds: pg.rounds, seed: (at * 0.37) % 1 }, even ? 60 : 2.6);
    showGround(ground, origin);

    const solid = new Kit();
    const moving = new Kit();
    const flat = newFlat();
    for (const piece of pg.pieces) {
      const turn = (piece.a * Math.PI) / 180;
      const y = plane(piece.x, piece.z);
      const spot = local(piece.x, y, piece.z);
      for (const kit of [solid, moving]) kit.stand(...spot, turn, piece.m);
      const solids = BUILD[piece.k](solid, moving, PALETTES[piece.c ?? pg.palette]);
      for (const [x, z, hx, hz] of solids) {
        block([[x - hx, 0, z - hz], [x + hx, 0, z - hz], [x + hx, 0, z + hz], [x - hx, 0, z + hz]].map((p) => {
          const w = solid.world(p as V3);
          return [w[0] + origin[0], 0, w[2] + origin[2]] as V3;
        }));
      }
      if (piece.k === 'sign') {
        // Lettering, a hair in front of the board
        const [px, py, pw, ph] = SHEET.sign;
        const k = flat.positions.length / 3;
        for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
          flat.positions.push(...solid.world([(u - 0.5) * 1.1, 1.5 + (0.5 - v) * 0.82, 0.072]));
          flat.normals.push(-Math.sin(turn), 0, Math.cos(turn));
          flat.uvs.push((px + u * pw) / 1024, 1 - (py + v * ph) / 512);
        }
        flat.indices.push(k, k + 3, k + 2, k, k + 2, k + 1);
      }
    }

    // Edging that holds the surface in, let down to the ground at the gates
    const edge = BORDER[pg.border] ?? BORDER.concrete;
    const outer = grow(ring, edge.width);
    solid.stand(0, 0, 0);
    ring.forEach((a, i) => {
      const j = (i + 1) % ring.length;
      const b = ring[j];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const at2 = (p: Pt, q: Pt, s: number): Pt => [p[0] + ((q[0] - p[0]) * s) / len, p[1] + ((q[1] - p[1]) * s) / len];
      const stretch = (from: number, to: number, top: number) => {
        const n = Math.max(1, Math.ceil((to - from) / (even ? 6 : 1.5)));
        for (let k = 0; k < n; k++) {
          const [s, t] = [from + ((to - from) * k) / n, from + ((to - from) * (k + 1)) / n];
          const [p, q, P, Q] = [at2(a, b, s), at2(a, b, t), at2(outer[i], outer[j], s), at2(outer[i], outer[j], t)];
          const y = (c: Pt) => plane(...c) + top;
          const low = (c: Pt) => Math.min(soil(...c) - 0.2, plane(...c) - 0.05);
          solid.paint(edge.color, 0.92 + 0.1 * ((k + i) % 2));
          solid.quad(local(p[0], y(p), p[1]), local(q[0], y(q), q[1]), local(Q[0], y(Q), Q[1]), local(P[0], y(P), P[1]));
          solid.quad(local(P[0], y(P), P[1]), local(Q[0], y(Q), Q[1]), local(Q[0], low(Q), Q[1]), local(P[0], low(P), P[1]));
          if (top > 0.05) solid.quad(local(p[0], y(p), p[1]), local(q[0], y(q), q[1]), local(q[0], plane(...q) - 0.15, q[1]), local(p[0], plane(...p) - 0.15, p[1]));
        }
      };
      const parts = betweenGates(a, b, pg.gates, GATE - 0.1);
      parts.forEach(([s, t]) => stretch(s, t, edge.top));
      let from = 0;
      for (const [s, t] of [...parts, [len, len]]) {
        if (s - from > 0.1) stretch(from, s, 0.008);
        from = t;
      }
    });

    // Chain link round the outside, open at the gates
    const line = grow(ring, FENCE_OUT);
    const wire = linear(pg.fence === 'black' ? '#1d1f22' : '#aeb4b9');
    const tone = pg.fence === 'black' ? '#1f2124' : '#9aa1a7';
    const links = newFlat();
    const posts = new Set<string>();
    const foot = (p: Pt): number => soil(...p) + 0.03;
    const head = (p: Pt): number => Math.max(plane(...p), soil(...p)) + FENCE_HIGH;
    const post = (p: Pt, gate: boolean): void => {
      const key = `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
      if (posts.has(key)) return;
      posts.add(key);
      const [r, top] = gate ? [0.045, head(p) + 0.14] : [0.028, head(p) + 0.02];
      const [x, y, z] = local(p[0], top, p[1]);
      solid.paint(tone).turned(x, z, [[r, local(0, foot(p), 0)[1] - 0.25], [r, y], [0, y + r]], gate ? 7 : 5);
    };
    line.forEach((a, i) => {
      const b = line[(i + 1) % line.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (const [s, t] of betweenGates(a, b, pg.gates, GATE)) {
        const on = (d: number): Pt => [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len];
        const [p, q] = [on(s), on(t)];
        collider.addBarrierSegment(p[0], p[1], q[0], q[1]);
        const n = Math.max(1, Math.round((t - s) / 2.7));
        for (let k = 0; k < n; k++) {
          const [c, d] = [on(s + ((t - s) * k) / n), on(s + ((t - s) * (k + 1)) / n)];
          post(c, k === 0 && s > 0);
          post(d, k === n - 1 && t < len);
          solid.paint(tone).tube([local(c[0], head(c), c[1]), local(d[0], head(d), d[1])], 0.02, 4);
          const at4 = links.positions.length / 3;
          const [nx, nz] = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
          for (const [e, y, u] of [[c, foot(c), 0], [d, foot(d), 1], [d, head(d), 1], [c, head(c), 0]] as [Pt, number, number][]) {
            links.positions.push(...local(e[0], y, e[1]));
            links.normals.push(nx, 0, nz);
            links.uvs.push((u * (t - s)) / n / 0.5, (y - foot(e)) / 0.5);
            links.colors.push(...wire);
          }
          links.indices.push(at4, at4 + 1, at4 + 2, at4, at4 + 2, at4 + 3);
        }
      }
    });

    // A short ramp at each gate, from the surface down to the ground outside
    for (const gate of pg.gates) {
      const { edge: e, t } = nearestEdge(gate[0], gate[1], ring);
      const [a, b, A, B] = [ring[e], ring[(e + 1) % ring.length], outer[e], outer[(e + 1) % ring.length]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [tx, tz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const side = (A[0] + B[0] - a[0] - b[0]) * tz - (A[1] + B[1] - a[1] - b[1]) * tx > 0 ? 1 : -1;
      const [nx, nz] = [tz * side, -tx * side];
      const [mx, mz] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const put = (o: number, u: number): Pt => [mx + nx * o + tx * u, mz + nz * o + tz * u];
      const [near, start] = [edge.width - 0.02, plane(mx, mz) + 0.006];
      const drop = Math.max(0, start - soil(...put(1.4, 0)) - 0.05);
      const far = near + Math.max(0.8, Math.min(3, drop * 6));
      const end = Math.max(soil(...put(far, 0)), drawnGround(...put(far, 0))) + 0.05;
      const w = GATE - 0.09;
      const height: Height = (x, z) => start + (end - start) * Math.max(0, Math.min(1, ((x - mx) * nx + (z - mz) * nz - near) / (far - near)));
      const corners = [put(near, -w), put(near, w), put(far, w), put(far, -w)];
      solid.paint('#a19e96');
      const lift = (c: Pt, down = 0): V3 => local(c[0], down ? Math.min(height(...c) - 0.02, soil(...c) - 0.15) : height(...c), c[1]);
      solid.quad(lift(corners[0]), lift(corners[1]), lift(corners[2]), lift(corners[3]));
      for (const [i, j] of [[1, 2], [2, 3], [3, 0]]) solid.quad(lift(corners[i]), lift(corners[j]), lift(corners[j], 1), lift(corners[i], 1));
      surfaces.push({ area: areaOf(corners), hole: null, height });
    }

    show(packed(solid), solidMat, origin, 380, 75);
    if (moving.indices.length) show(packed(moving), movingMat, origin, 170, 45).customDepthMaterial = movingDepth;
    showFlat(links, fenceMat, origin, 240, 2);
    showFlat(flat, paintMat, origin, 150, -1);
  }

  for (const [at, yard] of YARDS.entries()) {
    await breathe();
    const ring = yardRing(yard);
    const { box } = AREAS[PLAYGROUNDS.length + at];
    const [cx, cz] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    // The planted island is a low mound; everything else follows the ground
    const mound = (x: number, z: number): number => {
      if (!yard.ellipse) return 0;
      const [ex, ez, a, b] = yard.ellipse;
      return 0.1 + 0.32 * Math.max(0, 1 - ((x - ex) / a) ** 2 - ((z - ez) / b) ** 2);
    };
    const under: Height = (x, z) => Math.max(getTerrainHeight(x, z) + LOT, drawnGround(x, z) + 0.02, yard.onLot ? lotGround(x, z) + LOT : -Infinity);
    // Around a court the surface comes up level with its slab, never over it
    const slab = yard.court ? getTerrainHeight(yard.court[0], yard.court[1]) + 0.11 : 0;
    const top: Height = (x, z) => {
      const y = under(x, z) + (yard.surface ? 0.02 : 0) + mound(x, z);
      return yard.court ? Math.min(y, slab - 0.02 + 0.2 * offCourt(x, z, yard.court)) : y;
    };
    const origin: V3 = [cx, top(cx, cz), cz];
    const hole = yard.hole ? oval(yard.hole) : null;
    if (yard.surface && yard.colors) {
      const ground = newGround();
      lay(ground, origin, ring, hole, top, { surface: yard.surface, colors: yard.colors, rounds: yard.rounds, seed: (at * 0.53 + 0.2) % 1 }, 3);
      showGround(ground, origin);
      surfaces.push({ area: areaOf(ring), hole, height: top });
    }
    if (hole && yard.curb) {
      // A curb round the planted island
      const kit = new Kit();
      const inner = grow(hole, -0.18);
      hole.forEach((a, i) => {
        const j = (i + 1) % hole.length;
        const put = (p: Pt, up: number): V3 => [p[0] - origin[0], top(...p) + up - origin[1], p[1] - origin[2]];
        kit.paint(BORDER.concrete.color, 0.94 + 0.08 * (i % 2));
        kit.quad(put(a, 0.14), put(hole[j], 0.14), put(inner[j], 0.14), put(inner[i], 0.14));
        kit.quad(put(a, 0.14), put(hole[j], 0.14), put(hole[j], -0.05), put(a, -0.05));
        kit.quad(put(inner[i], 0.14), put(inner[j], 0.14), put(inner[j], -0.1), put(inner[i], -0.1));
      });
      show(packed(kit), solidMat, origin, 380, 0);
    }
    const games = newFlat();
    for (const mark of yard.marks ?? []) paintGame(games, origin, mark, top);
    showFlat(games, paintMat, origin, 230, -1);
  }

  return {
    surfaceY: (x, z) => {
      for (const { area, hole, height } of surfaces) {
        const [x0, z0, x1, z1] = area.box;
        if (x < x0 || x > x1 || z < z0 || z > z1 || !inRing(x, z, area.ring) || (hole && inRing(x, z, hole))) continue;
        return height(x, z);
      }
      return null;
    },
  };
}
