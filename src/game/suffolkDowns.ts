/**
 * The Revere side of Suffolk Downs as it stood in the summer of 2026: Amaya, the steel frame of Portico with its crane,
 * the flooded pit of 100 Salt Street, and the amphitheater with its pond. Built by hand from the developer's and the
 * landscape architect's photos (for reference only, none copied), a published plan and the aerial photo. Places are in
 * src/data/suffolkDowns.ts. The street front of Amaya toward Suffolk Downs Boulevard, the crane's arm and the backs of
 * the courtyards are typical ones.
 */
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { REVERE_CITY, type BuildingData } from '../data/revereCity';
import * as AT from '../data/suffolkDowns';
import { slabs } from './beachPavilions';
import { grows, snowHold } from './groundCover';
import { lightAtNight } from './landmarkBuildings';
import { finishTex, makeCanvas, put, seeded, shade, signTexture, texturedMat, type HeroMats } from './landmarkKit';
import { edge, face, pane, slab, type EdgeWall, type V2 } from './outlineWalls';
import type { SpatialColliderGrid } from './spatialGrid';
import { shopTexture } from './upperBroadway';

const AMAYA: V2 = [116.2, 2412.3];
const starts = (b: BuildingData, [x, z]: V2 | number[]): boolean => Math.abs(b.p[0][0] - x) < 0.5 && Math.abs(b.p[0][1] - z) < 0.5;
export const isAmaya = (b: BuildingData): boolean => starts(b, AMAYA);
/** Buildings of the map that are not built yet: a steel frame and a pit are in their place. */
export const isSuffolkSite = (b: BuildingData): boolean => starts(b, AT.PORTICO[0]) || starts(b, AT.PIT[0]);

export const SUFFOLK_TREES = AT.AMP_TREES.map(([x, z, r]) => ({ x, z, r, evergreen: false })).concat(AT.AMP_FIRS.map(([x, z]) => ({ x, z, r: 1, evergreen: true })));

/** Slim lamp posts: those of the amphitheater, and along the new streets, whose places are typical ones. */
const AMP_LAMPS: V2[] = [[14.5, 2560.5], [-3, 2592], [-14, 2618], [-47, 2592], [-60, 2566], [-30, 2551], [4, 2540]];
let lamps: V2[] | null = null;
export function suffolkLamps(): V2[] {
  if (lamps) return lamps;
  lamps = AMP_LAMPS.slice();
  const streets = REVERE_CITY.roads.filter((r) => /^(Salt Street|Suffolk Downs Boulevard|Boudrot Road|Sales Creek Drive)$/.test(r.n ?? ''));
  for (const [i, r] of streets.entries()) {
    let run = 14;
    let side = 1;
    for (let k = 1; k < r.p.length; k++) {
      const [[ax, az], [bx, bz]] = [r.p[k - 1], r.p[k]];
      const l = Math.hypot(bx - ax, bz - az);
      for (; run < l; run += 27, side = -side) {
        const f = run / l;
        const out = (r.w ?? 8.4) / 2 + 1.25;
        const [x, z] = [ax + (bx - ax) * f - ((bz - az) / l) * out * side, az + (bz - az) * f + ((bx - ax) / l) * out * side];
        const crossing = streets.some((o, j) => j !== i && AT.away(o.p as V2[], x, z, false) < (o.w ?? 8.4) / 2 + 3);
        if (!crossing && !lamps.some((p) => Math.hypot(p[0] - x, p[1] - z) < 14)) lamps.push([x, z]);
      }
      run -= l;
    }
  }
  return lamps;
}

/** Whether a circle touches the amphitheater, the pit or the building site, where no cars park and nothing of the street stands. */
export function onSuffolkSite(x: number, z: number, r: number): boolean {
  if (x < -75 - r || x > 125 + r || z < 2380 - r || z > 2675 + r) return false;
  for (const [ring, more] of [[AT.AMP_EDGE, 0], [AT.PIT, 3.5], [AT.PORTICO, 2.5]] as [V2[], number][]) if (AT.insideRing(ring, x, z) || AT.away(ring, x, z) < r + more) return true;
  return false;
}
/** Trees of the old canopy map that stood where these are now. */
export const clearedAtSuffolk = (x: number, z: number): boolean => onSuffolkSite(x, z, 1);

/** How much lawns lie above the ground: more in the middle of a slope, where the coarse grid of the ground bulges. */
function turf(x: number, z: number): number {
  if (AT.insideRing(AT.AMP_PATH, x, z)) return 0.2;
  const [out, up] = [Math.max(0, AT.away(AT.AMP_PATH, x, z) - AT.WALK_HALF - 1), AT.away(AT.AMP_RIM, x, z)];
  const t = out / (out + up + 0.01);
  return 0.2 + 1.1 * t * (1 - t);
}
/** Height to walk at in the amphitheater, or null outside it. */
export function suffolkFloor(x: number, z: number): number | null {
  if (x < -68 || x > 28 || z < 2527 || z > 2650) return null;
  return AT.ampFloor(x, z) ?? (AT.insideRing(AT.AMP_RIM, x, z) && !AT.insideRing(AT.AMP_POND, x, z) ? getTerrainHeight(x, z) + turf(x, z) : null);
}

type Mat = THREE.MeshStandardMaterial;
const flat = (color: number | string, roughness = 0.8, metalness = 0): Mat => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** A strip along a line between two distances from it, with heights by point; `skirt` lets its first edge drop to the ground. */
function ribbon(line: V2[], o0: number, o1: number, y: (x: number, z: number) => number, skirt = 0, closed = false): THREE.BufferGeometry {
  const n = line.length;
  const normal = (i: number): V2 => {
    const [p, q] = closed ? [line[(i + n - 1) % n], line[(i + 1) % n]] : [line[Math.max(0, i - 1)], line[Math.min(n - 1, i + 1)]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
  };
  const P: number[] = [];
  const uv: number[] = [];
  let run = 0;
  const quad = (a: number[], b: number[], c: number[], d: number[], v0: number, v1: number, w: number) => {
    P.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(0, v0, 0, v1, w, v1, 0, v0, w, v1, w, v0);
  };
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n;
    const [a, b, na, nb] = [line[i], line[j], normal(i), normal(j)];
    const at = (p: V2, m: V2, o: number): number[] => {
      const [x, z] = [p[0] + m[0] * o, p[1] + m[1] * o];
      return [x, y(x, z), z];
    };
    const next = run + Math.hypot(b[0] - a[0], b[1] - a[1]) / 3;
    const [p, q, r, s] = [at(a, na, o0), at(b, nb, o0), at(b, nb, o1), at(a, na, o1)];
    quad(p, q, r, s, run, next, Math.abs(o1 - o0) / 3);
    if (skirt) {
      const down = (v: number[]): number[] => [v[0], v[1] - skirt, v[2]];
      quad(down(p), down(q), q, p, run, next, skirt / 3);
      quad(s, r, down(r), down(s), run, next, skirt / 3);
    }
    run = next;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

/** A flat piece over an outline, with holes, at a height. */
function plate(ring: V2[], y: number | ((x: number, z: number) => number), tile = 3, holes: V2[][] = []): THREE.BufferGeometry {
  const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  shape.holes = holes.map((h) => new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const [p, uv] = [geo.getAttribute('position') as THREE.BufferAttribute, geo.getAttribute('uv') as THREE.BufferAttribute];
  for (let i = 0; i < p.count; i++) {
    p.setY(i, typeof y === 'number' ? y : y(p.getX(i), p.getZ(i)));
    uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Rounds the corners of an open line. */
function rounded(line: V2[], times = 2): V2[] {
  let l = line;
  for (let k = 0; k < times; k++) {
    const out: V2[] = [l[0]];
    for (let i = 0; i + 1 < l.length; i++) {
      const [a, b] = [l[i], l[i + 1]];
      if (i > 0) out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      if (i + 2 < l.length) out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out.push(l[l.length - 1]);
    l = out;
  }
  return l;
}
const roundedRing = (ring: V2[], times = 2): V2[] => {
  let l = ring;
  for (let k = 0; k < times; k++) l = l.flatMap((a, i): V2[] => {
    const b = l[(i + 1) % l.length];
    return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]];
  });
  return l;
};

/** Barriers along a line that people and cars cannot pass. */
function block(collider: SpatialColliderGrid, line: V2[], closed: boolean, lo?: number, hi?: number): void {
  for (let i = closed ? 0 : 1; i < line.length; i++) {
    const [a, b] = [line[(i || line.length) - 1], line[i]];
    collider.addBarrierSegment(a[0], a[1], b[0], b[1], lo, hi);
  }
}

// ---------------------------------------------------------------- Amaya

const TEAL = '#2f9aa8';
const PALE = '#d5d5d8';
const GRAY = '#7d8088';
const RUST = '#a8432c';
type Look = 'teal' | 'pale' | 'gray' | 'rust' | 'tealRust' | 'paleRust' | 'bands';
const FLOOR = 3.05;
const CELL = 3.1;

/** Four floors by four windows of siding; a second drawing holds what shines at night. */
function siding(look: Look): { day: THREE.Texture; night: THREE.Texture } {
  const base = { teal: TEAL, pale: PALE, gray: GRAY, rust: RUST, tealRust: TEAL, paleRust: PALE, bands: PALE }[look];
  const S = 128;
  const [c, g] = makeCanvas(S * 4, S * 4);
  const [d, n] = makeCanvas(S * 2, S * 2);
  const rnd = seeded(look.length * 77 + look.charCodeAt(0));
  g.fillStyle = base;
  g.fillRect(0, 0, S * 4, S * 4);
  g.fillStyle = 'rgba(0,0,0,0.10)';
  for (let y = 0; y < S * 4; y += 8) g.fillRect(0, y, S * 4, 1.4);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, S * 2, S * 2);
  for (let r = 0; r < 4; r++) {
    if (look === 'bands') {
      g.fillStyle = RUST;
      g.fillRect(0, r * S + 26, S * 4, 74);
    }
    for (let k = 0; k < 4; k++) {
      const wide = look === 'bands' ? 56 : k % 2 && look !== 'rust' ? 50 : 72;
      const [x, y] = [k * S + (S - wide) / 2, r * S + 26];
      if ((look === 'tealRust' || look === 'paleRust') && k % 2) {
        g.fillStyle = RUST;
        g.fillRect(k * S - 20, r * S, 40, S);
      }
      g.fillStyle = '#24282d';
      g.fillRect(x - 3, y - 3, wide + 6, 80);
      const pane_ = g.createLinearGradient(0, y, 0, y + 74);
      const blind = rnd() < 0.3;
      pane_.addColorStop(0, blind ? '#c9c8c2' : '#7f97a8');
      pane_.addColorStop(blind ? 0.55 : 0.5, blind ? '#b7b7b2' : '#4c5f6d');
      pane_.addColorStop(blind ? 0.56 : 1, '#39464f');
      g.fillStyle = pane_;
      g.fillRect(x, y, wide, 74);
      g.fillStyle = '#24282d';
      g.fillRect(x + wide * (wide > 60 ? 0.6 : 0.5) - 1.5, y, 3, 74);
      g.fillRect(x, y + 50, wide, 2.5);
      if (rnd() < 0.42) {
        n.fillStyle = rnd() < 0.7 ? '#ffd9a0' : '#e9eefc';
        n.globalAlpha = 0.5 + rnd() * 0.5;
        n.fillRect(x / 2, y / 2, wide / 2, 37);
        n.globalAlpha = 1;
      }
    }
  }
  return { day: finishTex(c, true), night: finishTex(d, true) };
}

function buildAmaya(parent: THREE.Group): void {
  // Along Salt Street from the boulevard, and away from it toward Washburn Avenue
  const U: V2 = [-0.442, 0.897];
  const V: V2 = [0.897, 0.442];
  const at = (u: number, v: number): V2 => [U[0] * u + V[0] * v, U[1] * u + V[1] * v];
  const g = new THREE.Group();
  g.position.set(AMAYA[0], AT.STREET, AMAYA[1]);
  const kit = new Map<Look, Mat>();
  const skin = (look: Look): Mat => {
    let m = kit.get(look);
    if (!m) {
      const { day, night } = siding(look);
      kit.set(look, (m = lightAtNight(new THREE.MeshStandardMaterial({ map: day, emissiveMap: night, emissive: 0xffe2b8, emissiveIntensity: 0.05, roughness: 0.7 }))));
    }
    return m;
  };
  const plain: Record<string, Mat> = { teal: flat(TEAL), pale: flat(PALE), gray: flat(GRAY), rust: flat(RUST), navy: flat(0x27344a), base: flat(0x4a5450), white: flat(0xdcdcdc) };
  const body = (look: Look): Mat => plain[look.startsWith('teal') ? 'teal' : look === 'gray' ? 'gray' : look === 'rust' ? 'rust' : 'pale'];
  const roof = flat(0xd9d9d6, 0.95);
  const unit = flat(0xe4e5e4, 0.6, 0.2);
  const frame = flat(0x2b2f34, 0.5, 0.2);
  const deck = texturedMat(slabs('#b7b4ae'), 0.92);
  const shop = lightAtNight(new THREE.MeshStandardMaterial({ map: shopTexture(false), emissiveMap: shopTexture(true), emissive: 0xffd9a0, emissiveIntensity: 0.05, roughness: 0.25 }));

  /** Wall from one corner to the next, left to right for someone outside. */
  const wall = (a: V2, c: V2): EdgeWall => edge(at(...a), at(...c), -1);
  const skinned = (w: EdgeWall, look: Look, t0: number, t1: number, y0: number, floors: number, off: number) => {
    const geo = new THREE.PlaneGeometry(t1 - t0, floors * FLOOR);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const cells = Math.max(1, Math.round((t1 - t0) / CELL)) / 4;
    const shift = Math.round((t0 * 7.3) % 4) / 4;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * cells + shift, (uv.getY(i) * floors) / 4);
    const [x, z] = w.at((t0 + t1) / 2, off);
    put(g, geo, skin(look), x, y0 + (floors * FLOOR) / 2, z, w.ry, true);
  };
  type Bay = [to: number, look: Look, out?: number];
  /** Bays side by side; those that stand out get cheeks in their own color. */
  const front = (w: EdgeWall, y0: number, floors: number, bays: Bay[]) => {
    let t = 0;
    for (const [to, look, out = 0] of bays) {
      const end = Math.min(to, w.L);
      if (out > 0) slab(g, w, body(look), y0, y0 + floors * FLOOR + 0.5, out / 2 - 0.02, out, t, end);
      skinned(w, look, t, end, y0, floors, out + 0.01);
      slab(g, w, body(look), y0 + floors * FLOOR, y0 + floors * FLOOR + 0.6, out + 0.02 - 0.1, 0.22, t, end);
      t = end;
    }
  };
  const BASE = 5;
  const HIGH = BASE + 7 * FLOOR;
  const LOW = BASE + 3 * FLOOR;

  // ------------------------------------------------------------ the tall parts
  const salt = wall([7, 0], [137, 0]);
  front(salt, BASE, 7, [[7, 'rust', 0.5], [16, 'pale'], [25, 'paleRust'], [28, 'gray'], [36, 'pale'], [48, 'tealRust', 0.4], [52, 'gray'], [63, 'pale'], [73, 'paleRust'], [77, 'gray'], [88, 'tealRust', 0.4], [92, 'gray'], [103, 'paleRust'], [107, 'gray'], [118.5, 'tealRust', 0.4], [120, 'pale'], [130, 'pale']]);
  const south = wall([137, 0], [137, 47.5]);
  front(south, BASE, 7, [[10, 'pale'], [16.5, 'pale'], [43, 'teal', 0.4], [47.5, 'rust', 0.6]]);
  // The corner: five floors of white bands and rust in a teal frame
  for (const [w, t0, t1] of [[salt, 119.5, 130.6], [south, -0.6, 10]] as [EdgeWall, number, number][]) {
    slab(g, w, plain.pale, BASE, BASE + 5 * FLOOR, 0.3, 0.6, t0, t1);
    skinned(w, 'bands', t0, t1, BASE, 5, 0.62);
    slab(g, w, plain.teal, BASE + 5 * FLOOR - 0.1, BASE + 5 * FLOOR + 0.7, 0.55, 1.1, t0, t1 + (w === salt ? 0.5 : 0));
    slab(g, w, plain.teal, BASE - 0.7, BASE + 0.1, 0.55, 1.1, t0, t1 + (w === salt ? 0.5 : 0));
  }
  slab(g, salt, plain.teal, BASE - 0.7, BASE + 5 * FLOOR + 0.7, 0.55, 1.1, 118.7, 119.5);
  slab(g, south, plain.teal, BASE - 0.7, BASE + 5 * FLOOR + 0.7, 0.55, 1.1, 10, 10.8);

  const inner: [V2, V2, Bay[]][] = [
    [[137, 47.5], [117, 47.5], [[4, 'rust', 0.5], [20, 'pale']]],
    [[117, 47.5], [117, 19.5], [[9, 'rust', 0.4], [28, 'pale']]],
    [[117, 19.5], [80, 19.5], [[5, 'pale'], [32, 'tealRust'], [37, 'pale']]],
    [[80, 19.5], [80, 31], [[12, 'pale']]],
    [[80, 31], [87, 31], [[7, 'pale']]],
    [[87, 31], [87, 48], [[17, 'pale']]],
    [[87, 48], [57, 48], [[5, 'rust', 0.4], [25, 'pale'], [30, 'rust', 0.4]]],
    [[57, 48], [57, 31], [[17, 'pale']]],
    [[57, 31], [64, 31], [[7, 'pale']]],
    [[64, 31], [64, 19.5], [[12, 'pale']]],
    [[64, 19.5], [21, 19.5], [[7, 'pale'], [36, 'tealRust'], [43, 'pale']]],
    [[21, 19.5], [21, 44], [[5, 'pale'], [19, 'paleRust'], [24.5, 'rust', 0.5]]],
    [[21, 44], [-5.5, 44], [[20, 'pale'], [27, 'teal', 0.3]]],
    [[-5.5, 44], [7, 0], [[5, 'rust', 0.5], [15, 'tealRust', 0.3], [19, 'gray'], [30, 'paleRust'], [40, 'teal', 0.3], [46, 'pale']]],
  ];
  for (const [a, c, bays] of inner) front(wall(a, c), BASE, 7, bays);
  const high: V2[] = [[7, 0], [137, 0], [137, 47.5], [117, 47.5], [117, 19.5], [80, 19.5], [80, 31], [87, 31], [87, 48], [57, 48], [57, 31], [64, 31], [64, 19.5], [21, 19.5], [21, 44], [-5.5, 44]];
  put(g, plate(high.map((p) => at(...p)), HIGH), roof, 0, 0, 0, 0, true);

  // ------------------------------------------------------------ the lower blocks toward Washburn Avenue
  const lows: [V2[], [V2, V2, Bay[]][]][] = [
    [[[24, 44], [24, 61], [-10.3, 61], [-5.5, 44]], [
      [[24, 44], [24, 61], [[17, 'pale']]],
      [[24, 61], [-10.3, 61], [[4, 'pale'], [13, 'gray'], [24, 'teal', 0.3], [35, 'rust', 0.6]]],
      [[-10.3, 61], [-5.5, 44], [[9, 'rust', 0.6], [18, 'teal']]],
    ]],
    [[[137, 48], [137, 61], [54, 61], [54, 48]], [
      [[137, 48], [137, 61], [[13, 'pale']]],
      [[137, 61], [54, 61], [[9, 'pale'], [14, 'rust', 0.3], [38, 'pale'], [43, 'rust', 0.3], [66, 'pale'], [71, 'rust', 0.3], [83, 'pale']]],
      [[54, 61], [54, 48], [[13, 'pale']]],
    ]],
  ];
  for (const [ring, sides] of lows) {
    for (const [a, c, bays] of sides) front(wall(a, c), BASE, 3, bays);
    put(g, plate(ring.map((p) => at(...p)), LOW), roof, 0, 0, 0, 0, true);
  }

  // ------------------------------------------------------------ the ground floor and the decks of the courtyards
  const ground = wall([0, 0], [137, 0]);
  const north = wall([-17.3, 61], [0, 0]);
  const colors: [number, Mat][] = [[20, plain.base], [38, plain.gray], [60, plain.base], [84, plain.rust], [104, plain.base], [117, plain.gray], [137, plain.navy]];
  const shops = (w: EdgeWall, m: Mat, t0: number, t1: number) => {
    face(g, w, m, -1.5, BASE, t0, t1, 0.02);
    for (let t = t0 + 0.7; t + 4.4 < t1; t += 5.2) {
      slab(g, w, frame, 0.25, 3.75, 0.05, 0.12, t, t + 4.4);
      pane(g, w, shop, 0.35, 3.65, 0.13, t + 0.1, t + 4.3);
      for (const s of [1.5, 2.9]) slab(g, w, frame, 0.3, 3.7, 0.13, 0.08, t + s - 0.04, t + s + 0.04);
      slab(g, w, frame, 3.75, 3.95, 0.6, 1.2, t - 0.1, t + 4.5);
    }
  };
  let from = 0;
  for (const [to, m] of colors) {
    shops(ground, m, from, to);
    from = to;
  }
  shops(north, plain.base, 0, 30);
  shops(north, plain.gray, 30, north.L);
  const side = wall([137, 0], [137, 61]);
  shops(side, plain.navy, 0, 10);
  face(g, side, plain.pale, -1.5, BASE, 10, 16.5, 0.02);
  face(g, side, plain.teal, -1.5, BASE, 16.5, 43, 0.35);
  face(g, side, plain.rust, -1.5, BASE, 43, 47.5, 0.5);
  face(g, side, plain.white, -1.5, BASE, 47.5, 61, 0.02);
  // Garage and loading doors
  for (const t of [20, 29.5, 34]) {
    slab(g, side, frame, -0.2, 3.3, 0.4, 0.14, t, t + 3.6);
    slab(g, side, plain.gray, -0.2, 3.1, 0.44, 0.1, t + 0.15, t + 3.45);
  }
  const back = wall([137, 61], [-17.3, 61]);
  face(g, back, plain.white, -1.5, BASE, 0, 113, 0.02);
  face(g, back, plain.gray, -1.5, BASE, 113, 125, 0.02);
  face(g, back, plain.teal, -1.5, BASE, 125, 137, 0.02);
  face(g, back, plain.rust, -1.5, BASE, 137, back.L, 0.02);
  put(g, plate([[0, 0], [137, 0], [137, 61], [-17.3, 61]].map((p) => at(p[0], p[1])), BASE), deck, 0, 0, 0, 0, true);
  // A board fence along the open courtyard, a pool and planters on its deck
  const wood = flat(0x9a6a45, 0.85);
  const guard = wall([54, 61], [24, 61]);
  slab(g, guard, wood, BASE, BASE + 1.5, -0.2, 0.12);
  for (let t = 0; t <= guard.L; t += 2.5) slab(g, guard, frame, BASE, BASE + 1.6, -0.1, 0.12, t, t + 0.14);
  const patch = (u0: number, u1: number, v0: number, v1: number, y: number, m: Mat) => put(g, plate([[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map((p) => at(p[0], p[1])), BASE + y), m, 0, 0, 0);
  patch(27, 32, 36, 50, 0.06, flat(0x5fc6cf, 0.1));
  const lawn = grows(flat(0x4d7a36, 0.95));
  patch(36, 50, 24, 44, 0.05, lawn);
  patch(90, 113, 24, 44, 0.05, lawn);

  // ------------------------------------------------------------ air conditioners in rows on the roofs
  const row = (u0: number, u1: number, v: number, y: number) => {
    for (let u = u0; u < u1; u += 2.4) {
      const [x, z] = at(u, v);
      put(g, new THREE.BoxGeometry(1.5, 1.25, 0.75), unit, x, y + 0.75, z, Math.atan2(U[0], U[1]) + Math.PI / 2);
    }
  };
  for (const [u0, u1] of [[14, 40], [48, 76], [84, 112], [119, 133]]) for (const v of [8, 11.5]) row(u0, u1, v, HIGH);
  row(60, 84, 38, HIGH);
  row(120, 134, 32, HIGH);
  for (const [u0, u1] of [[2, 18], [62, 82], [92, 112]]) row(u0, u1, 54, LOW);
  for (const [u, v, w, h] of [[44, 10, 5, 3.2], [80, 10, 6, 3.4], [128, 12, 4.5, 3]]) {
    const [x, z] = at(u, v);
    put(g, new THREE.BoxGeometry(w, h, 5), plain.white, x, HIGH + h / 2, z, Math.atan2(V[0], V[1]), true);
  }

  // The two shops that have opened, by their house numbers; where along the row they are is a guess
  for (const [text, t] of [['TWISTED FATE BREWING', 73], ['THE POINT BARRE & YOGA', 48]] as [string, number][]) {
    const map = signTexture(text, { w: 1024, h: 110, bg: '#1d2226', fg: '#f2efe8', font: 'bold 70px "Helvetica Neue", Arial, sans-serif' });
    pane(g, ground, lightAtNight(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xb8b0a4, emissiveIntensity: 0.05, roughness: 0.6 })), 4.12, 4.74, 0.08, t - 2.9, t + 2.9);
  }
  parent.add(g);
}

// ---------------------------------------------------------------- the building site

interface Site {
  rust: Mat;
  orange: Mat;
  mesh: Mat;
  barrier: Mat;
  concrete: Mat;
}

/** A building fence: white concrete barriers with green netting above. */
function siteFence(g: THREE.Object3D, o: Site, ring: V2[], collider: SpatialColliderGrid): void {
  ring.forEach((a, i) => {
    const c = ring[(i + 1) % ring.length];
    const w = edge(a, c, -1);
    const parts = Math.max(1, Math.round(w.L / 3.6));
    for (let k = 0; k < parts; k++) {
      const [t0, t1] = [(w.L * k) / parts, (w.L * (k + 1)) / parts];
      const [x, z] = w.at((t0 + t1) / 2, 0);
      const y = getTerrainHeight(x, z);
      slab(g, w, o.barrier, y - 0.1, y + 0.8, 0, 0.42, t0 + 0.04, t1 - 0.04);
      slab(g, w, o.mesh, y + 0.8, y + 2.35, 0, 0.05, t0, t1);
      slab(g, w, o.concrete, y + 0.7, y + 2.5, 0, 0.07, t0 - 0.035, t0 + 0.035);
    }
  });
  block(collider, ring, true);
}

/** An outline pushed outward. */
function wider(ring: V2[], by: number): V2[] {
  const mid: V2 = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  return ring.map((p, i) => {
    const [a, c] = [ring[(i + ring.length - 1) % ring.length], ring[(i + 1) % ring.length]];
    const out = (s: V2, e: V2): V2 => {
      const l = Math.hypot(e[0] - s[0], e[1] - s[1]);
      const n: V2 = [-(e[1] - s[1]) / l, (e[0] - s[0]) / l];
      return n[0] * (s[0] - mid[0]) + n[1] * (s[1] - mid[1]) > 0 ? n : [-n[0], -n[1]];
    };
    const [m, n] = [out(a, p), out(p, c)];
    const k = by / Math.max(0.5, 1 + m[0] * n[0] + m[1] * n[1]);
    return [p[0] + (m[0] + n[0]) * k, p[1] + (m[1] + n[1]) * k];
  });
}

function buildPortico(parent: THREE.Group, o: Site, collider: SpatialColliderGrid): void {
  const g = new THREE.Group();
  const y0 = AT.STREET;
  const [ux, uz] = [-0.442, 0.897];
  const at = (s: number, t: number): V2 => [79.5 + ux * s - uz * t, 2449.2 + uz * s + ux * t];
  const inside = (p: V2) => AT.insideRing(AT.PORTICO, p[0], p[1]) && AT.away(AT.PORTICO, p[0], p[1]) > 0.4;
  const metal = flat(0x59656f, 0.7, 0.1);
  const ground = flat(0x9a8f7e, 0.98);
  put(g, plate(AT.PORTICO, y0 + 0.1), ground, 0, 0, 0);
  // Two decks: the lower one under the whole building, the upper one so far only at the Salt Street end
  const LEVELS = [5.3, 9.7];
  const upper = AT.PORTICO.map(([x, z]): V2 => [x, z]).slice(3).concat([[15.5, 2469], [48, 2436], [80.8, 2437.6]]);
  put(g, plate(AT.PORTICO, y0 + LEVELS[0]), metal, 0, 0, 0, 0, true);
  put(g, plate(upper, y0 + LEVELS[1]), metal, 0, 0, 0, 0, true);
  const under = flat(0x6d5a50, 0.8);
  for (const [ring, y] of [[AT.PORTICO, LEVELS[0]], [upper, LEVELS[1]]] as [V2[], number][]) {
    const low = plate(ring, y0 + y - 0.16);
    const idx = low.getIndex()!;
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i);
      idx.setX(i, idx.getX(i + 1));
      idx.setX(i + 1, a);
    }
    low.computeVertexNormals();
    put(g, low, under, 0, 0, 0);
    ring.forEach((a, i) => slab(g, edge(a, ring[(i + 1) % ring.length], -1), o.rust, y0 + y - 0.62, y0 + y + 0.05, 0, 0.3));
  }
  // Columns on a grid, tall ones waiting for the next floors, with beams between them
  const [ds, dt] = [8.6, 8.2];
  const beam = (a: V2, c: V2, y: number, h = 0.5) => {
    const w = edge(a, c, -1);
    slab(g, w, o.rust, y - h, y, 0, 0.24);
  };
  for (let i = -4; i < 14; i++) {
    for (let j = 0; j < 13; j++) {
      const p = at(i * ds - 2, j * dt + 1.2);
      if (!inside(p)) continue;
      const top = AT.insideRing(upper, p[0], p[1]);
      const h = top ? 10.6 : 8.4 + ((i * 7 + j * 5) % 4) * 1.3;
      put(g, new THREE.BoxGeometry(0.36, h, 0.36), o.rust, p[0], y0 + h / 2, p[1], Math.atan2(ux, uz), true);
      for (const [a, b] of [[1, 0], [0, 1]]) {
        const q = at((i + a) * ds - 2, (j + b) * dt + 1.2);
        if (!inside(q)) continue;
        beam(p, q, y0 + LEVELS[0] - 0.16);
        if (top && AT.insideRing(upper, q[0], q[1])) beam(p, q, y0 + LEVELS[1] - 0.16);
      }
    }
  }
  // Braces, the concrete core, a ladder and what stands around
  for (const [s, t] of [[8, 9.4], [42, 17.6], [25, 34]]) {
    for (const dir of [-1, 1]) {
      const [a, c] = [at(s, t), at(s + 7.6, t)];
      const w = edge(a, c, -1);
      const [x, z] = w.at(w.L / 2, 0);
      const brace = new THREE.BoxGeometry(Math.hypot(w.L, 4.6), 0.22, 0.22);
      brace.rotateZ(dir * Math.atan2(4.6, w.L));
      put(g, brace, o.rust, x, y0 + 2.6, z, w.ry);
    }
  }
  const core = at(30, 27);
  put(g, new THREE.BoxGeometry(8, 13.2, 6.5), o.concrete, core[0], y0 + 6.6, core[1], Math.atan2(ux, uz), true);
  const boxes: [number, number, number, number, number, Mat][] = [
    [-24, 8, 6, 2.6, 2.4, flat(0xb53a2c)], [-16, 58, 6, 2.6, 2.4, flat(0x2f6a4b)], [78, -4, 2.4, 2.6, 2.4, o.orange], [60, 49, 5, 2.2, 2.2, flat(0x8c969c)],
  ];
  for (const [s, t, w, h, d, m] of boxes) {
    const p = at(s, t);
    if (!AT.insideRing(wider(AT.PORTICO, 1.2), p[0], p[1])) continue;
    put(g, new THREE.BoxGeometry(w, h, d), m, p[0], y0 + h / 2 + 0.1, p[1], Math.atan2(ux, uz), true);
  }

  // The tower crane, on a lattice mast
  const foot = at(6, 48);
  const crane = new THREE.Group();
  crane.position.set(foot[0], y0, foot[1]);
  crane.rotation.y = 0.5;
  const steel = flat(0xb9bfc4, 0.55, 0.4);
  const H = 58;
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0, m: Mat = steel) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (tilt) (w > d ? geo.rotateZ(tilt) : geo.rotateX(-tilt));
    put(crane, geo, m, x, y, z, 0, true);
  };
  for (const x of [-0.95, 0.95]) for (const z of [-0.95, 0.95]) bar(0.16, H, 0.16, x, H / 2, z);
  const lean = Math.atan2(2.9, 1.9);
  for (let y = 1.5, k = 0; y < H; y += 2.9, k++) {
    const t = k % 2 ? lean : -lean;
    for (const s of [-0.95, 0.95]) {
      bar(3.45, 0.09, 0.08, 0, y, s, t);
      bar(0.08, 0.09, 3.45, s, y, 0, t);
    }
  }
  bar(2.4, 1.6, 2.4, 0, H + 0.8, 0);
  bar(1.5, 2.1, 1.6, 1.7, H + 0.9, 1.3, 0, flat(0xe9ebec, 0.4));
  bar(0.5, 7, 0.5, 0, H + 5, 0);
  for (const y of [H + 1.6, H + 2.9]) bar(46, 0.18, 0.18, 24, y, y > H + 2 ? 0 : 0.6);
  bar(46, 0.18, 0.18, 24, H + 1.6, -0.6);
  for (let x = 2; x < 46; x += 2.6) bar(0.12, 1.4, 1.1, x, H + 2.25, 0);
  bar(14, 0.4, 1.3, -8, H + 1.6, 0);
  bar(3, 2.6, 1.8, -13.5, H + 0.7, 0, 0, o.concrete);
  for (const [x, l] of [[30, Math.hypot(30, 5.4)], [-12, Math.hypot(12, 5.4)]]) {
    const tie = new THREE.BoxGeometry(l, 0.08, 0.08);
    tie.rotateZ(-Math.atan2(5.4, x) + (x < 0 ? Math.PI : 0));
    put(crane, tie, steel, x / 2, H + 5.7, 0);
  }
  bar(0.05, 26, 0.05, 31, H - 11.4, 0, 0, o.rust);
  bar(0.5, 0.9, 0.5, 31, H - 24.8, 0, 0, o.orange);
  g.add(crane);
  siteFence(g, o, wider(AT.PORTICO, 1.7), collider);
  parent.add(g);
}

/** Sheet piles of rusty steel around dark water, where the next building was begun. */
function buildPit(parent: THREE.Group, o: Site, water: Mat, collider: SpatialColliderGrid): void {
  const g = new THREE.Group();
  const [c, t] = makeCanvas(256, 128);
  const rnd = seeded(9);
  t.fillStyle = '#6d3a24';
  t.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 4; i++) {
    const shine = t.createLinearGradient(i * 64, 0, i * 64 + 64, 0);
    shine.addColorStop(0, 'rgba(20,8,4,0.65)');
    shine.addColorStop(0.2, 'rgba(170,96,60,0.4)');
    shine.addColorStop(0.5, 'rgba(120,62,36,0.2)');
    shine.addColorStop(0.55, 'rgba(20,8,4,0.6)');
    shine.addColorStop(1, 'rgba(60,28,16,0.4)');
    t.fillStyle = shine;
    t.fillRect(i * 64, 0, 64, 128);
  }
  for (let i = 0; i < 260; i++) {
    t.fillStyle = `rgba(${rnd() < 0.5 ? '40,18,10' : '176,104,66'},0.22)`;
    t.fillRect(rnd() * 256, rnd() * 128, 2 + rnd() * 5, 6 + rnd() * 26);
  }
  const piles = new THREE.MeshStandardMaterial({ map: finishTex(c, true), roughness: 0.9, metalness: 0.15, side: THREE.DoubleSide });
  const top = AT.STREET + 0.75;
  AT.PIT.forEach((a, i) => {
    const w = edge(a, AT.PIT[(i + 1) % AT.PIT.length], -1);
    face(g, w, piles, -0.8, top, 0, w.L, 0);
    slab(g, w, o.rust, top - 0.12, top + 0.05, 0, 0.28);
    const inward = AT.insideRing(AT.PIT, ...w.at(w.L / 2, 1)) ? 1 : -1;
    slab(g, w, o.rust, 1.75, 2.15, inward * 0.35, 0.4);
  });
  // Struts across the corners
  AT.PIT.forEach((p, i) => {
    const [a, b] = [AT.PIT[(i + AT.PIT.length - 1) % AT.PIT.length], AT.PIT[(i + 1) % AT.PIT.length]];
    const toward = (q: V2, m: number): V2 => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [p[0] + ((q[0] - p[0]) * m) / l, p[1] + ((q[1] - p[1]) * m) / l];
    };
    for (const m of [8, 17]) if (m < 12 || i !== 4) slab(g, edge(toward(a, m), toward(b, m), -1), o.rust, 1.78, 2.12, 0, 0.36);
  });
  put(g, plate(AT.PIT, AT.PIT_WATER), water, 0, 0, 0);
  siteFence(g, o, wider(AT.PIT, 2.2), collider);
  parent.add(g);
}

// ---------------------------------------------------------------- the amphitheater

/** Speckled ground: gravel, sandy granite, lawn or meadow. */
function speckle(base: string, light: string, dark: string, seed: number, blades = false): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  const rnd = seeded(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = rnd() < 0.5 ? light : dark;
    g.globalAlpha = 0.16 + rnd() * 0.3;
    g.fillRect(rnd() * 256, rnd() * 256, 1.4 + rnd(), blades ? 3 + rnd() * 5 : 1.4 + rnd());
  }
  g.globalAlpha = 1;
  return finishTex(c, true);
}

/** Tall grass: a picture of blades on crossed cards. */
function grassCards(spots: [number, number, number, number][], color: string, tip: string, seed: number): { geo: THREE.BufferGeometry; map: THREE.Texture } {
  const [, g] = makeCanvas(128, 128);
  const rnd = seeded(seed);
  for (let i = 0; i < 90; i++) {
    const x = 8 + rnd() * 112;
    const h = 60 + rnd() * 64;
    const bend = (rnd() - 0.5) * 34;
    const shine = g.createLinearGradient(0, 128, 0, 128 - h);
    shine.addColorStop(0, shade(color, -30));
    shine.addColorStop(0.6, color);
    shine.addColorStop(1, tip);
    g.strokeStyle = shine;
    g.lineWidth = 1.6 + rnd() * 1.6;
    g.beginPath();
    g.moveTo(x, 128);
    g.quadraticCurveTo(x + bend * 0.2, 128 - h * 0.6, x + bend, 128 - h);
    g.stroke();
  }
  // Empty parts keep the color of the grass, or its edges would turn black from afar
  const img = g.getImageData(0, 0, 128, 128).data;
  const data = new Uint8Array(img.length);
  const [cr, cg, cb] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const [from, to] = [(y * 128 + x) * 4, ((127 - y) * 128 + x) * 4];
      const solid = img[from + 3] > 90;
      data.set(solid ? img.subarray(from, from + 4) : [cr, cg, cb, img[from + 3]], to);
    }
  }
  const map = new THREE.DataTexture(data, 128, 128);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const [P, N, uv]: number[][] = [[], [], []];
  for (const [x, y, z, s] of spots) {
    const turn = rnd() * Math.PI;
    for (const a of [turn, turn + Math.PI / 2]) {
      const [dx, dz] = [Math.cos(a) * s * 0.6, Math.sin(a) * s * 0.6];
      // Both sides are drawn as fronts, so that both are lit from above
      for (const m of [1, -1]) {
        const [p, q] = [[x - dx * m, z - dz * m], [x + dx * m, z + dz * m]];
        P.push(p[0], y, p[1], q[0], y, q[1], q[0], y + s, q[1], p[0], y, p[1], q[0], y + s, q[1], p[0], y + s, p[1]);
        for (let i = 0; i < 6; i++) N.push(0, 1, 0);
        uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return { geo, map };
}

function buildAmp(parent: THREE.Group, o: Site, water: Mat, collider: SpatialColliderGrid): void {
  const g = new THREE.Group();
  const gravel = texturedMat(speckle('#a59a8b', '#d8d0c4', '#6b6258', 3), 0.97);
  const sand = texturedMat(speckle('#c79f6e', '#e6c79b', '#94704a', 5), 0.97);
  const lawn = grows(texturedMat(speckle('#4f7f35', '#7fae55', '#2f5722', 7, true), 0.97));
  const meadow = grows(texturedMat(speckle('#7f8a4b', '#b3ab6a', '#4f6432', 11, true), 0.98));
  const cast = texturedMat(slabs('#cdc3b2'), 0.9, { side: THREE.DoubleSide });
  const seat = flat(0xcfc4b1, 0.88);
  seat.side = THREE.DoubleSide;
  const granite = flat(0x9c968d, 0.95);
  const land = (rise: number) => (x: number, z: number): number => getTerrainHeight(x, z) + rise;

  // The plaza and the sidewalks at street level, and the slopes below them
  put(g, plate(AT.AMP_EDGE, (x, z) => Math.max(land(0.14)(x, z), AT.STREET + 0.08), 3, [AT.AMP_RIM.slice()]), gravel, 0, 0, 0);
  const P: number[][] = [[], []];
  const step = 1.25;
  for (let x = -66; x < 26; x += step) {
    for (let z = 2528; z < 2648; z += step) {
      const [mx, mz] = [x + step / 2, z + step / 2];
      if (!AT.insideRing(AT.AMP_RIM, mx, mz) && AT.away(AT.AMP_RIM, mx, mz) > (mx > -22 && mz < 2572 ? 0 : step * 0.7)) continue;
      if (AT.insideRing(AT.AMP_POND, mx, mz) && AT.away(AT.AMP_POND, mx, mz) > 3) continue;
      if (AT.terraceAt(mx, mz) >= 0) continue;
      const wild = AT.insideRing(AT.AMP_PATH, mx, mz) || (mx < -40 && mz > 2572) || (mz > 2600 && mx > -30);
      const v = (a: number, b: number): number[] => [a, getTerrainHeight(a, b) + turf(a, b), b];
      const [a, b, c, d] = [v(x, z), v(x, z + step), v(x + step, z + step), v(x + step, z)];
      P[wild ? 1 : 0].push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  P.forEach((points, i) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap((_, k) => (k % 3 ? [] : [points[k] / 3, points[k + 2] / 3])), 2));
    geo.computeVertexNormals();
    put(g, geo, i ? meadow : lawn, 0, 0, 0).receiveShadow = true;
  });

  // The walk around the pond and the wooden stage over its edge
  const path = roundedRing(AT.AMP_PATH);
  put(g, ribbon(path, -AT.WALK_HALF, AT.WALK_HALF, () => AT.WALK + 0.03, 0.3, true), cast, 0, 0, 0).receiveShadow = true;
  const planks = texturedMat(speckle('#8f7a66', '#b09a83', '#5f4f41', 13, true), 0.85);
  put(g, plate(AT.AMP_STAGE, AT.WALK + 0.07, 2), planks, 0, 0, 0).receiveShadow = true;
  const rail = AT.AMP_STAGE.slice(4).concat([AT.AMP_STAGE[0]]);
  const red = flat(0x8b3a26, 0.7);
  const iron = flat(0x3a3d40, 0.6, 0.4);
  for (let i = 1; i < rail.length; i++) {
    const w = edge(rail[i - 1], rail[i], -1);
    slab(g, w, planks, AT.POND - 0.4, AT.WALK + 0.06, 0, 0.12);
    slab(g, w, red, AT.WALK + 1.08, AT.WALK + 1.18, 0, 0.14);
    for (let k = 1; k < 5; k++) slab(g, w, iron, AT.WALK + 0.2 * k + 0.05, AT.WALK + 0.2 * k + 0.075, 0, 0.025);
    for (let t = 0; t < w.L; t += 1.5) slab(g, w, iron, AT.WALK, AT.WALK + 1.1, 0, 0.06, t, t + 0.06);
  }
  block(collider, rail, false, AT.WALK - 0.5, AT.WALK + 1.2);

  // The pond, and two rows of old concrete rounds along its straight side
  put(g, plate(roundedRing(AT.AMP_POND, 1), AT.POND), water, 0, 0, 0);
  const bank = edge(AT.AMP_POND[0], AT.AMP_POND[1], -1);
  const rounds = flat(0xd4d3cd, 0.85);
  for (const [off, y, r] of [[0.2, AT.POND + 0.1, 0.42], [-0.62, AT.POND + 0.36, 0.42]]) {
    const flip = AT.insideRing(AT.AMP_POND, ...bank.at(bank.L / 2, 1)) ? 1 : -1;
    for (let t = 0.2; t + 1.7 < bank.L; t += 1.78) {
      const drum = new THREE.CylinderGeometry(r, r, 1.72, 12);
      drum.rotateZ(Math.PI / 2);
      const [x, z] = bank.at(t + 0.86, off * flip);
      put(g, drum, rounds, x, y, z, bank.ry, true);
    }
  }
  block(collider, roundedRing(AT.AMP_POND, 1), true, -2, AT.WALK + 0.9);

  // Terraces of sandy granite, two of them lawn, each held by a seat wall
  AT.AMP_WALLS.forEach((line, k) => {
    const curve = rounded(line);
    const top = AT.WALK + AT.RISE * (k + 1);
    if (k < 5) {
      const next = rounded(AT.AMP_WALLS[k + 1]);
      put(g, plate([...curve, ...next.slice().reverse()], top), k === 1 || k === 2 ? lawn : sand, 0, 0, 0).receiveShadow = true;
      // The ends of the terrace, down to the slope
      for (const [a, b] of [[curve[0], next[0]], [curve[curve.length - 1], next[next.length - 1]]]) slab(g, edge(a, b, -1), seat, top - 1.6, top + 0.02, 0, 0.3);
    }
    const side = AT.insideRing(AT.AMP_PATH, ...edge(line[2], line[3], -1).at(1, 14)) ? -1 : 1;
    put(g, ribbon(curve, 0, side * 0.5, () => top + 0.045, k ? 0.75 : 0.5), seat, 0, 0, 0, 0, true).receiveShadow = true;
  });

  // Stairs from the west, granite blocks, and rocks around the water
  for (const [n, s] of AT.AMP_STAIRS.entries()) {
    const [a, b, c, d] = s;
    const [y0, y1] = n ? [AT.WALK + 0.03, AT.WALK + 0.95] : [AT.WALK + 1.05, AT.STREET + 0.08];
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const mix = (p: V2, q: V2, f: number): V2 => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
      const [f, h] = [i / steps, (i + 1) / steps];
      const y = y1 + ((y0 - y1) * (i + 0.5)) / steps;
      const far = n ? [mix(d, a, 1 - f), mix(c, b, 1 - f), mix(c, b, 1 - h), mix(d, a, 1 - h)] : [mix(a, d, f), mix(b, c, f), mix(b, c, h), mix(a, d, h)];
      put(g, plate(far, y), cast, 0, 0, 0).receiveShadow = true;
      slab(g, edge(far[3], far[2], -1), seat, y - 0.5, y, 0, 0.08);
    }
  }
  const rnd = seeded(21);
  for (const [x, z, l] of AT.AMP_BLOCKS) {
    const y = (AT.ampFloor(x, z) ?? getTerrainHeight(x, z)) - 0.25;
    put(g, new THREE.BoxGeometry(l * 0.75, 0.75, 1.1), granite, x, y + 0.37, z, 0.35, true);
  }
  for (const [x, z] of AT.AMP_ROCKS) {
    const rock = new THREE.IcosahedronGeometry(0.45 + rnd() * 0.45, 0);
    rock.scale(1.3, 0.7, 1);
    put(g, rock, granite, x, getTerrainHeight(x, z) + 0.2, z, rnd() * 6, true);
  }

  // Tall grass: dry and pale around the walk, green reeds at the water; reeds also line the pit
  const dry: [number, number, number, number][] = [];
  const green: [number, number, number, number][] = [];
  for (let i = 0; i < 1500 && dry.length < 330; i++) {
    const [x, z] = [-46 + rnd() * 44, 2566 + rnd() * 60];
    if (!AT.insideRing(AT.AMP_PATH, x, z) || AT.away(AT.AMP_PATH, x, z) < 1.9 || AT.insideRing(AT.AMP_POND, x, z) || AT.insideRing(AT.AMP_STAGE, x, z)) continue;
    const wet = AT.away(AT.AMP_POND, x, z);
    if (wet < 0.9 && z < 2574) continue;
    (wet < 2.6 ? green : dry).push([x, getTerrainHeight(x, z), z, wet < 2.6 ? 0.9 + rnd() * 0.5 : 0.75 + rnd() * 0.5]);
  }
  for (let i = 0; i < 900 && green.length < 330; i++) {
    const [x, z] = [3 + rnd() * 96, 2554 + rnd() * 106];
    const rim = AT.away(AT.PIT, x, z);
    if (AT.insideRing(AT.PIT, x, z) && rim > 0.8 && rim < 6) green.push([x, Math.max(getTerrainHeight(x, z), AT.PIT_WATER - 0.2), z, 1.1 + rnd() * 0.7]);
  }
  for (const [spots, color, tip, seed] of [[dry, '#c2a56f', '#e3cd9b', 31], [green, '#4d7a34', '#86a851', 33]] as [typeof dry, string, string, number][]) {
    const { geo, map } = grassCards(spots, color, tip, seed);
    put(g, geo, grows(new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, roughness: 1 })), 0, 0, 0);
  }

  // Slim gray lamp posts with three heads
  const post = flat(0xa9adb0, 0.5, 0.45);
  const glow = lightAtNight(new THREE.MeshStandardMaterial({ color: 0xd8dadb, emissive: 0xfff0d2, emissiveIntensity: 0.05, roughness: 0.5 }));
  for (const [x, z] of suffolkLamps()) {
    const y = getTerrainHeight(x, z);
    put(g, new THREE.CylinderGeometry(0.08, 0.11, 8.5, 8), post, x, y + 4.25, z, 0, true);
    for (let i = 0; i < 3; i++) {
      const [a, b, h] = [x + Math.cos(i * 2.1) * 0.24, z + Math.sin(i * 2.1) * 0.24, y + 8 - i * 0.25];
      put(g, new THREE.BoxGeometry(0.16, 0.7, 0.16), post, a, h, b);
      put(g, new THREE.BoxGeometry(0.14, 0.12, 0.14), glow, a, h - 0.4, b);
    }
    collider.addBarrierSegment(x - 0.1, z, x + 0.1, z);
  }
  parent.add(g);
}

export function buildSuffolkDowns(parent: THREE.Group, _M: HeroMats, collider: SpatialColliderGrid): void {
  const o: Site = {
    rust: flat(0x5b3527, 0.85, 0.25),
    orange: flat(0xd9622b, 0.7),
    mesh: flat(0x2c4a3c, 0.95),
    barrier: flat(0xd8d7d2, 0.9),
    concrete: flat(0x9b9a95, 0.92),
  };
  const water = snowHold(new THREE.MeshStandardMaterial({ color: 0x24322f, roughness: 0.07, metalness: 0.15 }), 0);
  buildAmaya(parent);
  buildPortico(parent, o, collider);
  buildPit(parent, o, water, collider);
  buildAmp(parent, o, water, collider);
}
