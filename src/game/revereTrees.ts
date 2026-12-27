/**
 * Revere's trees, standing where the state's one-metre canopy map shows them and as wide as their real crowns.
 *
 * Each tree is one of a few kinds: a trunk with limbs, and sprays of leaves that grow out of them. Leaves are lit as if
 * they lay on a smooth crown, so none turns black from behind, and let some sun through. In winter the same sprays are
 * bare twigs. Far neighborhoods use a version with about an eighth of the triangles.
 */
import * as THREE from 'three';
import treesFile from '../data/revereTrees.json';
import { isOceanCoordinate } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { snowHold } from './groundCover';
import { isLightMode, isPhoneMode } from './phoneMode';
import { onSeason, season, type Season } from './season';
import { buildChunkedInstancedMesh, InstancedPlacement, SpatialChunkManager } from './spatialChunks';

/** How hard the wind blows: 1 is an ordinary day. */
export const windForce = { value: 1 };

export interface TreeSpot {
  x: number;
  z: number;
  /** Crown radius in meters. */
  r: number;
  evergreen: boolean;
}

/** Every tree on the canopy map that stands on land. */
export function mappedTrees(): TreeSpot[] {
  const raw = atob((treesFile as { trees: string }).trees);
  const out: TreeSpot[] = [];
  for (let i = 0; i + 3 < raw.length; i += 4) {
    const v = (raw.charCodeAt(i) | (raw.charCodeAt(i + 1) << 8) | (raw.charCodeAt(i + 2) << 16) | (raw.charCodeAt(i + 3) << 24)) >>> 0;
    const x = (v & 8191) - 3080 + (((v * 7) % 11) / 11 - 0.5) * 0.7;
    const z = ((v >>> 13) & 8191) - 3230 + (((v * 13) % 17) / 17 - 0.5) * 0.7;
    if (!isOceanCoordinate(x, z)) out.push({ x, z, r: ((v >>> 26) & 31) * 0.2, evergreen: v >>> 31 === 1 });
  }
  return out;
}

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- leaves

const CELL = 512;
/** Quarters of the picture: big leaves, small leaves, needles, bark. */
const LEAF = 0;
const FINE = 1;
const NEEDLE = 2;
const BARK = 3;

/** Twigs growing up from the bottom middle of a quarter. Hands back where on them something can sit, and which way it points. */
function drawTwigs(g: CanvasRenderingContext2D, R: () => number, cell: number, thick: number, forks: number, color: () => string): [number, number, number][] {
  const [ox, oy] = [(cell % 2) * CELL, Math.floor(cell / 2) * CELL];
  const spots: [number, number, number][] = [];
  g.lineCap = 'round';
  const grow = (x: number, y: number, angle: number, length: number, width: number, depth: number): void => {
    const steps = Math.max(2, Math.round(length / 17));
    let side = R() < 0.5 ? -1 : 1;
    for (let k = 0; k < steps; k++) {
      angle += (R() - 0.5) * 0.3;
      const [nx, ny] = [x + (Math.cos(angle) * length) / steps, y + (Math.sin(angle) * length) / steps];
      // Rounded off, or the edge of the picture would show as a straight edge
      if (Math.hypot(nx - CELL / 2, (ny - CELL * 0.5) * 0.98) > CELL * (0.4 + R() * 0.08)  && ny < CELL * 0.8) return;
      g.strokeStyle = color();
      g.lineWidth = Math.max(1.2, width * (1 - (0.75 * k) / steps));
      g.beginPath();
      g.moveTo(ox + x, oy + y);
      g.lineTo(ox + nx, oy + ny);
      g.stroke();
      [x, y] = [nx, ny];
      if (depth > 0 || k > steps * 0.3) spots.push([x, y, angle]);
      if (depth < 3 && k > (depth ? 0 : 2) && R() < forks) {
        grow(x, y, angle + side * (0.45 + R() * 0.5), length * (1 - (k / steps) * 0.75) * (0.42 + R() * 0.3), width * 0.62, depth + 1);
        side = -side;
      }
    }
  };
  grow(CELL / 2, CELL - 4, -Math.PI / 2, 480, thick, 0);
  return spots;
}

/** Leaves without a color of their own, which each tree brings along, or the bare twigs of winter. */
function drawFoliage(bare: boolean): THREE.DataTexture {
  const S = CELL * 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const R = rng(907);
  const gray = (v: number, warm: number): string => `rgb(${Math.round(v * (1 + warm))}, ${Math.round(v)}, ${Math.round(v * (1 - warm))})`;

  const leaves = (cell: number, each: number, length: number, lobes: boolean): void => {
    const [ox, oy] = [(cell % 2) * CELL, Math.floor(cell / 2) * CELL];
    const spots = drawTwigs(g, R, cell, 5, lobes ? 0.5 : 0.62, () => gray(70, 0.16));
    const all = spots.flatMap(([x, y, a]) => Array.from({ length: each }, () => [x + (R() - 0.5) * 26, y + (R() - 0.5) * 26, a + (R() - 0.5) * 2.6, R()]));
    // The darkest first, so that they lie underneath
    all.sort((a, b) => a[3] - b[3]);
    for (const [x, y, a, light] of all) {
      const l = length * (0.65 + R() * 0.6);
      if (x < l || x > CELL - l || y < l || y > CELL - l) continue;
      g.save();
      g.translate(ox + x, oy + y);
      g.rotate(a);
      // Each hangs at its own angle, so some are seen narrow
      g.scale(1, 0.45 + R() * 0.55);
      g.fillStyle = gray(84 + light * 118 + R() * 40, (R() - 0.4) * 0.14);
      g.beginPath();
      if (lobes) {
        for (let i = 0; i < 10; i++) {
          const [t, r] = [(i / 10) * Math.PI * 2, l * (i % 2 ? 0.27 : i === 0 ? 0.62 : i === 4 || i === 6 ? 0.34 : 0.52)];
          g.lineTo(Math.cos(t) * r, Math.sin(t) * r);
        }
      } else {
        g.moveTo(-l / 2, 0);
        g.quadraticCurveTo(0, -l * 0.42, l / 2, 0);
        g.quadraticCurveTo(0, l * 0.42, -l / 2, 0);
      }
      g.fill();
      g.restore();
    }
  };
  if (bare) {
    drawTwigs(g, R, LEAF, 7, 0.66, () => gray(130 + R() * 90, 0.03));
    drawTwigs(g, R, FINE, 5.5, 0.76, () => gray(130 + R() * 90, 0.03));
  } else {
    leaves(LEAF, 4, 25, true);
    leaves(FINE, 4, 19, false);
  }

  // Needles: a bough with twigs to both sides, thick with needles
  {
    const [ox, oy] = [CELL / 2, CELL * 2 - 8];
    const twigs = Array.from({ length: 46 }, (_, i) => {
      const t = (i + R() * 0.8) / 46;
      const side = i % 2 ? 1 : -1;
      return { y: -t * 470, long: (1 - t * 0.72) * 200 * (0.6 + R() * 0.4), side, up: 0.35 + R() * 0.35, light: R() };
    }).sort((a, b) => a.light - b.light);
    for (const { y, long, side, up, light } of twigs) {
      const n = Math.round(long * 0.62);
      for (let i = 0; i < n; i++) {
        const d = R();
        const [x, h] = [ox + side * d * long, oy + y - d * long * up];
        const l = 15 + R() * 11;
        const a = (side > 0 ? -up : Math.PI + up) + (R() - 0.5) * 2;
        if (h < CELL + 10) continue;
        g.strokeStyle = gray(80 + light * 60 + d * 34 + R() * 40, (R() - 0.6) * 0.1);
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(x, h);
        g.lineTo(x + Math.cos(a) * l, h + Math.sin(a) * l);
        g.stroke();
      }
    }
  }

  // Bark: gray-brown with vertical furrows
  {
    const [ox, oy] = [CELL, CELL];
    g.fillStyle = '#6d6257';
    g.fillRect(ox, oy, CELL, CELL);
    for (let i = 0; i < 520; i++) {
      const x = ox + 3 + R() * (CELL - 6);
      const y = oy + R() * CELL;
      g.strokeStyle = R() < 0.55 ? `rgba(38,31,26,${0.16 + R() * 0.3})` : `rgba(168,156,140,${0.08 + R() * 0.2})`;
      g.lineWidth = 1.5 + R() * 5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (R() - 0.5) * 9, Math.min(oy + CELL, y + 30 + R() * 90));
      g.stroke();
    }
  }

  // Empty pixels take the color of nearby leaves, so shrunken copies have no dark outline
  const px = new Uint8Array(g.getImageData(0, 0, S, S).data.buffer);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    const a = px[i + 3] / 255;
    if (a < 0.98) for (let k = 0; k < 3; k++) px[i + k] = px[i + k] * a + 158 * (1 - a);
  }
  // Phones do without the largest copy
  const copies = shrink(px, S, bare).slice(isPhoneMode() || isLightMode() ? 1 : 0);
  const tex = new THREE.DataTexture(copies[0].data, copies[0].width, copies[0].height, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mipmaps = copies as unknown as typeof tex.mipmaps;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Smaller and smaller copies of the picture in which leaves cover as much as in the big one. In ordinary ones, fine leaves and
 * twigs fade to nothing, and a crown gets thinner the farther away it is.
 */
function shrink(px: Uint8Array, S: number, bare: boolean): { data: Uint8Array; width: number; height: number }[] {
  const out = [{ data: px, width: S, height: S }];
  let from = px;
  let gains = [1, 1, 1, 1];
  const cellOf = (x: number, y: number, s: number): number => (y * 2 >= s ? 2 : 0) + (x * 2 >= s ? 1 : 0);
  const covered = [0, 0, 0, 0];
  for (let i = 3, k = 0; i < px.length; i += 4, k++) if (px[i] > 127) covered[cellOf(k % S, Math.floor(k / S), S)] += 4 / (S * S);
  for (let s = S / 2; s >= 1; s /= 2) {
    const small = new Uint8Array(s * s * 4);
    const counts = [0, 1, 2, 3].map(() => new Uint32Array(256));
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const a = (y * 2 * s * 2 + x * 2) * 4;
      const b = a + s * 2 * 4;
      const to = (y * s + x) * 4;
      for (let k = 0; k < 4; k++) small[to + k] = (from[a + k] + from[a + 4 + k] + from[b + k] + from[b + 4 + k] + 2) >> 2;
      counts[cellOf(x, y, s)][small[to + 3]]++;
    }
    if (s >= 16) gains = counts.map((count, c) => {
      let [left, v] = [covered[c] * s * s * 0.25, 255];
      while (v > 8 && (left -= count[v]) > 0) v--;
      // Twigs are drawn by how much they cover anyway
      return bare && c < 2 ? 1 : Math.max(1, 128 / v);
    });
    const data = small.slice();
    for (let i = 3, k = 0; i < data.length; i += 4, k++) data[i] = Math.min(255, data[i] * gains[cellOf(k % s, Math.floor(k / s), s)]);
    out.push({ data, width: s, height: s });
    from = small;
  }
  return out;
}

/** A shrub that has dropped its leaves, for a card of its own. */
export function bareShrub(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL;
  const g = canvas.getContext('2d')!;
  const R = rng(77);
  // Several stems out of one root
  for (let i = 0; i < 3; i++) drawTwigs(g, R, 0, 9, 0.6, () => `rgb(${104 + R() * 40}, ${92 + R() * 34}, ${80 + R() * 28})`);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// ---------------------------------------------------------------- shapes

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/**
 * One tree. It is drawn one meter tall, with its true width, and then handed over one meter wide from trunk to edge
 * as well, to be stretched to size where it stands.
 */
class TreeShape {
  private p: number[] = [];
  private n: number[] = [];
  private u: number[] = [];
  private c: number[] = [];
  private ix: number[] = [];
  /** How many of the corners belong to trunk and limbs, which come first. */
  private wood = 0;

  /** `even` is the crown's radius against the height. */
  constructor(private readonly even: number) {}

  private vertex(p: THREE.Vector3, n: THREE.Vector3, cell: number, u: number, v: number, shade: number): number {
    const { even } = this;
    this.p.push(p.x / even, p.y, p.z / even);
    this.n.push(n.x * even, n.y, n.z * even);
    const pad = 0.012;
    this.u.push(((cell % 2) + pad + u * (1 - 2 * pad)) / 2, (Math.floor(cell / 2) + pad + v * (1 - 2 * pad)) / 2);
    // Phones pack this into bytes, which cannot say more than 1. A shape left unpacked would need a shader of its own, and three.js go back and forth
    const light = isPhoneMode() ? Math.min(1, shade) : shade;
    this.c.push(light, light, light);
    return this.p.length / 3 - 1;
  }

  /** A round limb through the given points, thinner from one to the next. */
  limb(points: THREE.Vector3[], radii: number[], sides: number): void {
    const base = this.p.length / 3;
    let along = 0;
    points.forEach((at, k) => {
      if (k) along += at.distanceTo(points[k - 1]);
      const axis = points[Math.min(points.length - 1, k + 1)].clone().sub(points[Math.max(0, k - 1)]).normalize();
      const e1 = V(1, 0, 0).cross(axis);
      if (e1.lengthSq() < 0.01) e1.set(0, 0, 1).cross(axis);
      e1.normalize();
      const e2 = axis.clone().cross(e1);
      for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2;
        const n = e1.clone().multiplyScalar(Math.cos(t)).addScaledVector(e2, Math.sin(t));
        this.vertex(at.clone().addScaledVector(n, radii[k]), n, BARK, i / sides, 1 - Math.min(1, along * 1.6), 0.86 - 0.3 * Math.min(1, along * 2));
      }
    });
    for (let k = 0; k + 1 < points.length; k++) for (let i = 0; i < sides; i++) {
      const q = base + k * (sides + 1) + i;
      this.ix.push(q, q + 1, q + sides + 1, q + sides + 1, q + 1, q + sides + 2);
    }
    this.wood = this.ix.length;
  }

  /** A spray that grows from `from` along `dir` and faces roughly along `face`. `light` says how each corner is lit: which way it faces, and how bright. */
  spray(from: THREE.Vector3, dir: THREE.Vector3, face: THREE.Vector3, size: number, cell: number, light: (at: THREE.Vector3) => [THREE.Vector3, number], wide = 1): void {
    const across = dir.clone().cross(face).normalize().multiplyScalar(size * 0.5 * wide);
    const v = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([s, t]) => {
      const at = from.clone().addScaledVector(across, s).addScaledVector(dir, t * size);
      const [n, shade] = light(at);
      return this.vertex(at, n, cell, (s + 1) / 2, 1 - t, shade);
    });
    this.ix.push(v[0], v[1], v[2], v[0], v[2], v[3]);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.ix);
    g.userData.wood = this.wood;
    return g;
  }
}

interface Kind {
  /** Which colors it has, a row of COLORS. */
  row: number;
  cell: number;
  /** Crown radius against height, as it mostly is. */
  even: number;
  /** Where the leaves and the first limb begin, and where the trunk has turned into limbs, in heights. */
  foot: number;
  fork: number;
  leader: number;
  /** Half the crown's width from its foot to its top, in equal steps. */
  outline: number[];
  limbs: number;
  sprays: number;
  /** Length of a spray and thickness of the trunk, in heights. */
  size: number;
  trunk: number;
  /** How much of the crown is open to the sky, in patches. */
  gaps: number;
  /** Height in meters for a crown radius in meters. */
  tall: (r: number) => number;
}

const KINDS = {
  maple: { row: 0, cell: LEAF, even: 0.42, foot: 0.2, fork: 0.22, leader: 0.62, outline: [0.5, 0.88, 1, 0.95, 0.76, 0.46, 0.12], limbs: 6, sprays: 132, size: 0.2, trunk: 0.021, gaps: 0.1, tall: (r) => 2 * r + 2.4 },
  oak: { row: 1, cell: LEAF, even: 0.48, foot: 0.22, fork: 0.24, leader: 0.52, outline: [0.45, 0.86, 0.98, 1, 0.9, 0.66, 0.24], limbs: 7, sprays: 142, size: 0.21, trunk: 0.025, gaps: 0.2, tall: (r) => 1.75 * r + 2.6 },
  linden: { row: 2, cell: FINE, even: 0.33, foot: 0.17, fork: 0.2, leader: 0.84, outline: [0.66, 0.96, 1, 0.88, 0.68, 0.42, 0.1], limbs: 7, sprays: 116, size: 0.19, trunk: 0.018, gaps: 0.04, tall: (r) => 2.45 * r + 2 },
  locust: { row: 2, cell: FINE, even: 0.44, foot: 0.3, fork: 0.27, leader: 0.4, outline: [0.2, 0.5, 0.78, 0.96, 1, 0.84, 0.4], limbs: 6, sprays: 100, size: 0.2, trunk: 0.017, gaps: 0.3, tall: (r) => 2.05 * r + 2.6 },
  pine: { row: 3, cell: NEEDLE, even: 0.36, foot: 0.2, fork: 0.2, leader: 0.95, outline: [0.6, 0.95, 0.82, 0.96, 0.7, 0.58, 0.2], limbs: 9, sprays: 104, size: 0.19, trunk: 0.02, gaps: 0.26, tall: (r) => 2.3 * r + 3 },
} satisfies Record<string, Kind>;

function broadleaf(kind: Kind, seed: number, far: boolean): THREE.BufferGeometry {
  const R = rng(seed);
  const { even, foot, fork, leader, outline, limbs, trunk } = kind;
  const t = new TreeShape(even);
  const phase = [R() * 6.28, R() * 6.28, R() * 6.28];
  /** How far the crown reaches out toward `a` at a height, bulging here and there. */
  const reach = (a: number, y: number): number => {
    const at = Math.min(0.999, Math.max(0, (y - foot) / (1 - foot))) * (outline.length - 1);
    const i = Math.floor(at);
    return even * (outline[i] + (outline[i + 1] - outline[i]) * (at - i)) * (0.93 + 0.1 * Math.sin(2 * a + phase[0] + y * 5) + 0.08 * Math.sin(3 * a + phase[1] - y * 8));
  };

  // ---- trunk and limbs. `wood` is where along them sprays can start
  const wood: THREE.Vector3[] = [];
  const tips: { at: THREE.Vector3; dir: THREE.Vector3 }[] = [];
  const top = V((R() - 0.5) * 0.05, leader, (R() - 0.5) * 0.05);
  const knee = V(top.x * 0.2 + (R() - 0.5) * 0.012, fork, top.z * 0.2 + (R() - 0.5) * 0.012);
  t.limb([V(0, -0.03, 0), V(0, 0.035, 0), knee, top], far ? [trunk * 1.2, trunk, trunk * 0.8, trunk * 0.2] : [trunk * 1.7, trunk * 1.08, trunk * 0.86, trunk * 0.22], far ? 3 : 7);
  for (let k = 0; k <= 4; k++) wood.push(knee.clone().lerp(top, k / 4));
  for (let i = 0; i < limbs; i++) {
    const a = i * 2.4 + R() * 0.5;
    const start = knee.clone().lerp(top, Math.max(0, (i / limbs) * 1.1 - 0.12));
    const y = foot + (1 - foot) * (0.24 + 0.68 * ((i + 0.5) / limbs)) + (R() - 0.5) * 0.06;
    const out = reach(a, y) * 0.68;
    const end = V(Math.cos(a) * out, Math.min(0.93, Math.max(y, start.y + 0.05)), Math.sin(a) * out);
    // Up first, and then out
    const bend = start.clone().lerp(end, 0.45).add(V((R() - 0.5) * 0.03, (end.y - start.y) * 0.16, (R() - 0.5) * 0.03));
    const thick = trunk * (0.56 - 0.26 * (i / limbs));
    if (!far) t.limb([start, bend, end], [thick, thick * 0.62, thick * 0.2], 4);
    for (const s of [0.5, 1]) wood.push(start.clone().lerp(bend, s), bend.clone().lerp(end, s));
    for (const [s, turn] of [[0.35, 0.75], [0.75, -0.7]]) {
      const from = bend.clone().lerp(end, s);
      const b = a + turn + (R() - 0.5) * 0.4;
      const h = Math.min(0.92, from.y + 0.05 + R() * 0.09);
      const tip = V(Math.cos(b) * reach(b, h) * 0.7, h, Math.sin(b) * reach(b, h) * 0.7);
      tip.lerp(from, 0.25);
      if (!far) t.limb([from, tip], [thick * 0.42, thick * 0.14], 3);
      wood.push(from.clone().lerp(tip, 0.5), tip);
      tips.push({ at: tip, dir: tip.clone().sub(from).normalize() });
    }
    tips.push({ at: end, dir: end.clone().sub(bend).normalize() });
  }

  // ---- sprays, spread evenly through the outer part of the crown
  const steps = 60;
  const sums = [0];
  for (let i = 0; i < steps; i++) sums.push(sums[i] + 0.12 + outline[Math.round(((i + 0.5) / steps) * (outline.length - 1))]);
  const heart = foot + (1 - foot) * 0.42;
  const size = kind.size * (far ? 1.95 : 1);
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, long: number): void => {
    const away = V(from.x / even, (from.y - heart) * 1.5, from.z / even);
    const face = away.normalize().add(V((R() - 0.5) * 1.3, (R() - 0.3) * 1.3, (R() - 0.5) * 1.3));
    const tilt = V((R() - 0.5) * 0.7, (R() - 0.5) * 0.7, (R() - 0.5) * 0.7);
    const tone = 0.8 + R() * 0.4;
    t.spray(from, dir, face, long, kind.cell, (p) => {
      const n = V(p.x / even, (p.y - heart) * 1.7, p.z / even);
      // Dark inside and below, bright at the top and the rim
      const open = Math.min(1, 0.55 * n.length() + 0.45 * Math.max(0, (p.y - foot) / (1 - foot)));
      return [n.normalize().add(tilt).normalize(), (0.2 + 0.85 * open) * tone];
    });
  };
  // One at the end of every limb, so that none sticks out bare
  if (!far) for (const { at, dir } of tips) grow(at.clone().addScaledVector(dir, -size * 0.2), dir, size);
  const count = far ? Math.round(kind.sprays * 0.15) : kind.sprays - tips.length;
  for (let i = 0; i < count; i++) {
    const u = ((i + 0.5) / count) * sums[steps];
    const row = sums.findIndex((s) => s > u) - 1;
    let y = foot + ((row + R()) / steps) * (1 - foot);
    const a = i * 2.39996 + R() * 0.6;
    if (!far && Math.sin(2.3 * a + phase[2] + y * 9) * Math.sin(y * 13 + phase[1] + a) > 1 - kind.gaps * 2) continue;
    const deep = Math.sqrt(0.16 + 0.84 * R());
    const out = Math.max(0, reach(a, y) - size * 0.55) * deep;
    const at = V(Math.cos(a) * out, Math.min(y, 1 - size * 0.62), Math.sin(a) * out);
    // It grows out of the nearest limb, outward and a little up
    const near = wood.reduce((best, w) => (w.distanceToSquared(at) < best.distanceToSquared(at) ? w : best));
    const away = V(at.x / even, (at.y - heart) * 1.5, at.z / even);
    const dir = at.clone().sub(near).normalize().add(away).add(V((R() - 0.5) * 0.9, 0.34 + (R() - 0.5) * 0.5, (R() - 0.5) * 0.9)).normalize();
    // The lowest reach out rather than hang down
    dir.setY(Math.max(-0.12 - R() * 0.3, dir.y)).normalize();
    const long = size * (0.75 + R() * 0.5);
    grow(at.addScaledVector(dir, -long * 0.42), dir, long);
  }
  return t.build();
}

/** Spruce: tiers of drooping boughs around a straight trunk. */
function spruce(far: boolean): THREE.BufferGeometry {
  const R = rng(61);
  const even = 0.3;
  const t = new TreeShape(even);
  t.limb([V(0, -0.03, 0), V(0, 0.92, 0)], [0.02, 0.003], far ? 3 : 6);
  const tiers = far ? 5 : 12;
  for (let k = 0; k < tiers; k++) {
    const y = 0.13 + (k / tiers) * 0.8;
    const n = far ? 4 : Math.max(4, 8 - Math.floor(k * 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + k * 0.9 + R() * 0.5;
      const at = y + (R() - 0.5) * 0.05;
      const out = V(Math.cos(a), 0, Math.sin(a));
      // Boughs hang lower the longer they are
      const dir = V(out.x, -0.25 - (1 - at) * 0.6 + (R() - 0.5) * 0.35, out.z).normalize();
      const long = (Math.max(0.07, (1.02 - at) * 1.02) * even * (0.78 + R() * 0.34)) / Math.hypot(dir.x, dir.z);
      const light = (p: THREE.Vector3): [THREE.Vector3, number] => [V(p.x / even, 0.42, p.z / even).normalize(), 0.4 + 0.3 * at + (0.42 * Math.hypot(p.x, p.z)) / even];
      // One like a shingle, and here and there one on edge, so that it is a bough from every side
      const from = V(0, Math.min(0.96, at + long * 0.3), 0);
      t.spray(from, dir, V(out.x + (R() - 0.5) * 0.7, 0.9, out.z + (R() - 0.5) * 0.7), long, NEEDLE, light, far ? 1.5 : 1.15);
      if (!far && i % 3 === k % 3) t.spray(from, dir, V(-out.z, (R() - 0.5) * 0.5, out.x), long, NEEDLE, light, 0.9);
    }
  }
  t.spray(V(0, 0.84, 0), V(0, 1, 0), V(1, 0, 0.3), 0.16, NEEDLE, () => [V(0, 1, 0), 1], 0.55);
  t.spray(V(0, 0.84, 0), V(0, 1, 0), V(-0.3, 0, 1), 0.16, NEEDLE, () => [V(0, 1, 0), 1], 0.55);
  return t.build();
}

// ---------------------------------------------------------------- colors

/** Four colors for each kind: maples, oaks, lindens and locusts, evergreens. Each tree has one of them. */
const COLORS: Record<Season, number[]> = {
  spring: [
    0x84a843, 0x769d3b, 0x93b04c, 0x8b9a4c,
    0x8ba24e, 0x7d9a42, 0x9aa659, 0x799445,
    0x93b552, 0x84ab47, 0x9fba5c, 0x8aa84e,
    0x54744a, 0x5f7d50, 0x4c6d45, 0x5a7550,
  ],
  summer: [
    0x628c36, 0x578031, 0x6e9640, 0x5c853c,
    0x5c7f34, 0x54742f, 0x67873c, 0x587c38,
    0x6f9840, 0x638d37, 0x7a9f49, 0x67913f,
    0x4c6f45, 0x587a4c, 0x456940, 0x52704a,
  ],
  fall: [
    0x984430, 0xb27238, 0xbc963f, 0x73863e,
    0x86573a, 0x96703f, 0x7c7240, 0x6f7d3c,
    0xc7a544, 0xaa9f44, 0xb98d3c, 0x7f9444,
    0x4c6f45, 0x587a4c, 0x456940, 0x52704a,
  ],
  // Twigs, not leaves
  winter: [
    0x4b4541, 0x534b45, 0x453f3c, 0x4f4742,
    0x4a4440, 0x524a44, 0x423d3a, 0x4d4641,
    0x49433f, 0x554d48, 0x4d4742, 0x45403c,
    0x4a6442, 0x566d49, 0x446040, 0x506547,
  ],
};

/** The leaves of the season: their colors in a row, as light, and whether there are any. */
const colors = { value: new Float32Array(48) };
const leafy = { value: 1 };
/** In fall some of each crown is still green, and some trees have lost much of it: how far that goes. */
const turning = { value: 0 };

// ---------------------------------------------------------------- planting

export function buildMappedTrees(
  parent: THREE.Group,
  chunkMgr: SpatialChunkManager,
  wind: { value: number },
  trees: TreeSpot[]
): void {
  if (trees.length === 0) return;
  const pictures: Partial<Record<'bare' | 'leaves', THREE.DataTexture>> = {};
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1, metalness: 0, envMapIntensity: 0.6 });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.5, side: THREE.DoubleSide });
  /** Bare twigs are see-through, which leaves are not. */
  const twigs = new THREE.MeshStandardMaterial({ vertexColors: true, alphaTest: 0.5, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, roughness: 1, metalness: 0, envMapIntensity: 0.6 });
  /** The shapes of trees that lose their leaves, and whether they are the ones for far away. */
  const shedding: [THREE.BufferGeometry, boolean][] = [];
  /** Which part of a tree is drawn with which of the two. */
  const divide = (shape: THREE.BufferGeometry, far: boolean): void => {
    const [all, wood] = [shape.index!.count, shape.userData.wood as number];
    shape.clearGroups();
    if (season() !== 'winter') shape.addGroup(0, all, 0);
    else if (far) shape.addGroup(0, all, 1);
    else {
      shape.addGroup(0, wood, 0);
      shape.addGroup(wood, all - wood, 1);
    }
  };
  const dress = (now: Season): void => {
    const bare = now === 'winter';
    material.map = twigs.map = depth.map = pictures[bare ? 'bare' : 'leaves'] ??= drawFoliage(bare);
    leafy.value = bare ? 0 : 1;
    for (const [shape, far] of shedding) divide(shape, far);
    turning.value = now === 'fall' ? 1 : 0;
    const c = new THREE.Color();
    COLORS[now].forEach((hex, i) => {
      c.setHex(hex);
      colors.value.set([c.r, c.g, c.b], i * 3);
    });
  };
  dress(season());
  onSeason(dress);

  material.onBeforeCompile = twigs.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uWindTime: wind, uWind: windForce, uColors: colors, uLeafy: leafy, uTurning: turning });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform float uWind;\nuniform float uLeafy;\nuniform float uTurning;\nuniform vec3 uColors[16];\nvarying float vThin;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          // The whole crown leans with the wind, and every spray trembles by itself
          float rvAt = instanceMatrix[3][0] * 0.21 + instanceMatrix[3][2] * 0.17;
          float rvLift = max(0.0, position.y - 0.2);
          float rvSlow = uWindTime * 1.1 + rvAt;
          float rvQuick = uWindTime * 3.7 + rvAt * 3.0 + position.x * 9.0 + position.z * 7.0 + position.y * 11.0;
          vec2 rvSway = vec2(sin(rvSlow) + 0.4 * sin(rvSlow * 2.3 + 1.1), 0.6 * sin(rvSlow * 0.9 + 0.7)) * 0.02 * rvLift;
          rvSway += vec2(sin(rvQuick), cos(rvQuick * 1.17)) * 0.007 * step(0.27, position.y) * dot(position.xz, position.xz);
          transformed.xz += rvSway * uWind;
        #endif`
      )
      // Bark has its own color. What stands in for the color of the tree says which row and which of its four it is
      .replace(
        '#include <color_vertex>',
        `vec3 rvTone = color.rgb; // phones pack a fourth number into it
        vThin = 0.0;
        #ifdef USE_INSTANCING_COLOR
          if (uv.x < 0.5 || uv.y < 0.5) {
            float rvRow = instanceColor.r < 0.05 ? 0.0 : instanceColor.r < 0.25 ? 4.0 : instanceColor.r < 0.7 ? 8.0 : 12.0;
            float rvOne = instanceColor.g < 0.05 ? 0.0 : instanceColor.g < 0.25 ? 1.0 : instanceColor.g < 0.7 ? 2.0 : 3.0;
            // Bare twigs hardly shade each other
            if (uv.y < 0.5) rvTone = mix(vec3(0.85), rvTone, 0.15 + 0.85 * uLeafy);
            vec3 rvHue = uColors[int(rvRow + rvOne)];
            if (uTurning > 0.0 && rvRow < 11.0) {
              // Low and on one side the leaves are the last to turn
              float rvLate = 0.5 + 0.3 * sin(position.x * 3.1 + instanceColor.b * 40.0) + 0.3 * sin(position.z * 3.7 - position.y * 4.0 + instanceColor.b * 70.0) - 0.55 * (position.y - 0.45);
              rvHue = mix(rvHue, vec3(0.16, 0.2, 0.05), smoothstep(0.45, 0.95, rvLate) * (0.25 + 0.65 * instanceColor.b));
              vThin = uTurning * smoothstep(0.35, 1.0, fract(instanceColor.b * 7.3)) * 0.62;
            }
            rvTone *= rvHue * (0.85 + 0.3 * instanceColor.b);
          }
        #endif
        #ifdef USE_COLOR_ALPHA
          vColor = vec4(rvTone, 1.0);
        #else
          vColor = rvTone;
        #endif`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLeafy;\nuniform float uTurning;\nvarying float vThin;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float rvLeaf = vMapUv.y < 0.5 ? uLeafy : 0.0;
        // Snow bends the boughs of evergreens, and only lines limbs and twigs
        float rvSnow = vMapUv.y < 0.5 ? 0.45 : vMapUv.x < 0.5 ? 0.85 : 0.6;
        // Leaves that have fallen
        if (vThin > 0.0 && rvLeaf > 0.0 && fract(sin(dot(floor(vMapUv * 44.0), vec2(41.3, 289.1))) * 43758.5453) < vThin) discard;
        // Sprays seen edge-on would show as floating slivers
        if (vMapUv.x < 0.5 || vMapUv.y < 0.5) {
          vec3 rvFace = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          diffuseColor.a *= smoothstep(0.06, 0.3 + 0.12 * uLeafy, abs(dot(rvFace, normalize(vViewPosition))));
        }`
      )
      // Twigs are finer than a pixel, so they are drawn as faint as the little they cover
      .replace(
        '#include <alphatest_fragment>',
        `if (vMapUv.y < 0.5 && uLeafy < 0.5) {
          if (diffuseColor.a < 0.02) discard;
        } else {
          #include <alphatest_fragment>
        }`
      )
      // Leaves are lit by the crown they belong to, whichever side of them faces us
      .replace(
        '#include <normal_fragment_begin>',
        `vec3 rvUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec3 normal = normalize(normalize(vNormal) * (vMapUv.y < 0.5 ? 0.15 + 0.85 * uLeafy : 1.0) + rvUp * 0.3);
        vec3 nonPerturbedNormal = normal;`
      )
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.012);\nmaterial.specularF90 = 0.0;')
      // Light passing through the leaves: a soft glow on the side away from the sun, and a bright one when looking into it
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          vec3 rvSun = directionalLights[0].direction;
          float rvInto = max(0.0, dot(-geometryViewDir, rvSun));
          float rvThrough = (0.24 + 0.5 * rvInto * rvInto * rvInto) * (0.5 - 0.5 * dot(normal, rvSun)) * rvLeaf;
          reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * mix(vec3(1.1, 1.15, 0.5), vec3(0.8, 0.85, 0.6), uTurning) * rvThrough * RECIPROCAL_PI;
        #endif`
      );
  };
  for (const m of [material, twigs]) {
    m.customProgramCacheKey = () => 'revere-mapped-trees-v6';
    snowHold(m, 'rvSnow');
  }

  const simple = isPhoneMode() || isLightMode();
  type Near = keyof typeof KINDS | 'spruce';
  const nearby: Partial<Record<Near, InstancedPlacement[]>> = {};
  const distant: Partial<Record<Near, InstancedPlacement[]>> = {};
  for (const { x, z, r, evergreen } of trees) {
    if (isOceanCoordinate(x, z)) continue;
    const R = rng((Math.round(x * 3) * 73856093) ^ (Math.round(z * 3) * 19349663));
    const pick = R();
    // Little ones along the street are mostly lindens and locusts, the widest are oaks and maples
    const [maple, oak, linden] = r < 2.7 ? [0.26, 0, 0.6] : r > 4.6 ? [0.44, 0.44, 0] : [0.42, 0.18, 0.22];
    const name: Near = evergreen ? (r > 2.4 && pick < 0.45 ? 'pine' : 'spruce') : pick < maple ? 'maple' : pick < maple + oak ? 'oak' : pick < maple + oak + linden ? 'linden' : 'locust';
    const width = evergreen ? Math.min(r, 4.2) : r;
    const tall = name === 'spruce' ? 2.6 * width + 2.4 : KINDS[name].tall(width);
    const wide = (evergreen ? width * 0.86 : r * 1.08) * (0.95 + R() * 0.12);
    const row = name === 'spruce' ? 3 : KINDS[name].row;
    const tree: InstancedPlacement = {
      x, z, y: getTerrainHeight(x, z) - 0.05, ry: R() * 6.283, rx: (R() - 0.5) * 0.07, rz: (R() - 0.5) * 0.07,
      sx: wide, sz: wide * (0.92 + R() * 0.16), sy: tall * (0.84 + R() * 0.32),
      colorHex: ((row * 85) << 16) | ((Math.floor(R() * 4) * 85) << 8) | Math.floor(R() * 256),
    };
    // Every kind is one more thing to draw, so phones have fewer, and so has the distance
    const plain: Near = evergreen ? name : name === 'linden' ? 'linden' : 'maple';
    (nearby[simple ? plain : name] ??= []).push(tree);
    (distant[plain] ??= []).push(tree);
  }

  const seeds: Record<Near, number> = { maple: 5, oak: 17, linden: 29, locust: 41, pine: 53, spruce: 61 };
  const shape = (name: Near, far: boolean): THREE.BufferGeometry => {
    if (name === 'spruce') return spruce(far);
    const g = broadleaf(KINDS[name], seeds[name], far);
    if (name !== 'pine') {
      shedding.push([g, far]);
      divide(g, far);
    }
    return g;
  };
  const drawnWith = (name: Near): THREE.Material | THREE.Material[] => (name === 'spruce' || name === 'pine' ? material : [material, twigs]);
  const chunkSize = 200;
  const near = 45;
  for (const [name, list] of Object.entries(nearby) as [Near, InstancedPlacement[]][]) {
    buildChunkedInstancedMesh(shape(name, false), drawnWith(name), list, parent, chunkMgr, { chunkSize, maxDist: near, shadowDist: near, castShadow: true, useColors: true, depthMaterial: depth });
  }
  for (const [name, list] of Object.entries(distant) as [Near, InstancedPlacement[]][]) {
    buildChunkedInstancedMesh(shape(name, true), drawnWith(name), list, parent, chunkMgr, { chunkSize, maxDist: 620, minDist: near, shadowDist: 130, castShadow: true, useColors: true, depthMaterial: depth });
  }
}
