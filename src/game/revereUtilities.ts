/**
 * Wooden utility poles down one side of each street, the wires between them, and the line down to every house.
 *
 * City photos show the pattern: power on top, a thicker cable below it, phone and cable bundles at second-floor
 * height, a street light on most poles and a transformer on every fourth. Pole positions are typical, not
 * surveyed. State parkways and downtown Broadway keep their metal lamps.
 */
import * as THREE from 'three';
import { BuildingData, REVERE_CITY, RoadData, getEffectiveRoadWidth, isOceanCoordinate } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { nearDeck } from '../data/crossings';
import { snowHold } from './groundCover';
import { standAt } from './revereGround';
import { wireCorners } from './revereHouses';
import { buildChunkedInstancedMesh, getChunkCenter, getChunkKey, InstancedPlacement, SpatialChunkManager } from './spatialChunks';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import { notePost } from './streetSpots';
import { breathe } from './startup';
import { postNotices } from './streetWear';

/** Main roads with metal lamp posts and no wooden poles. */
const METAL = /^(Revere Beach (Boulevard|Parkway)|Ocean Avenue|Tomasello Way|Winthrop Parkway|Eliot Circle|Lynnway|Patriot Parkway|Broadway|)$/;

/** The new streets at Suffolk Downs, one of them without a name, have lamp posts and all wires underground. */
const NEW_STREETS = /^(Salt Street|Suffolk Downs Boulevard|Boudrot Road|Sales Creek Drive)$/;
const isNew = ({ n, p: [[x, z]] }: RoadData): boolean => NEW_STREETS.test((n ?? '').trim()) || (!n && x > -130 && x < 95 && z > 2380 && z < 2670);

export const hasWoodenPoles = (road: RoadData): boolean => (road.t === 2 && !isNew(road)) || (road.t === 1 && !METAL.test((road.n ?? '').trim()));

interface Pole {
  x: number;
  y: number;
  z: number;
  /** Along the street, and from the pole toward the roadway. */
  ux: number;
  uz: number;
  ix: number;
  iz: number;
  main: boolean;
  light: boolean;
  can: boolean;
  street: number;
}

const TOP = 10.6;
const ARM = 10.15;
const NEUTRAL = 8.75;
const PHONE = 6.75;

type P2 = [number, number];
type End = { x: number; y: number; z: number };

/** Tells whether wires strung between two poles would run into a building: its roof, or the storey they pass. */
function roofCheck(): (a: End, b: End) => boolean {
  const CELL = 30;
  const near = new Map<string, { p: number[][]; top: number }[]>();
  for (const b of REVERE_CITY.buildings) {
    if (b.a === 9 || b.p.length < 3) continue;
    const [xs, zs] = [b.p.map((q) => q[0]), b.p.map((q) => q[1])];
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const it = { p: b.p as number[][], top: getTerrainHeight((x0 + x1) / 2, (z0 + z1) / 2) + b.h };
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const g = near.get(`${i},${j}`);
      if (g) g.push(it);
      else near.set(`${i},${j}`, [it]);
    }
  }
  const inside = (p: number[][], x: number, z: number): boolean => {
    let k = false;
    for (let a = 0, b = p.length - 1; a < p.length; b = a++) if (p[a][1] > z !== p[b][1] > z && x < ((p[b][0] - p[a][0]) * (z - p[a][1])) / (p[b][1] - p[a][1]) + p[a][0]) k = !k;
    return k;
  };
  return (a, b) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let deep = 0;
    for (let s = 1; s < len; s++) {
      const t = s / len;
      const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
      const low = a.y + (b.y - a.y) * t + PHONE - 0.32 - 4 * t * (1 - t) * len * 0.021;
      for (const q of near.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) if (q.top > low && inside(q.p, x, z) && ++deep > 1) return true;
    }
    return false;
  };
}

/** Joins pieces of the same street end to end, so poles keep an even beat across map breaks. */
function streets(use: (road: RoadData) => boolean): { name: string; w: number; main: boolean; p: P2[] }[] {
  const list = REVERE_CITY.roads.filter((r) => r.p.length > 1 && use(r)).map((r) => ({ name: (r.n ?? '').trim(), w: getEffectiveRoadWidth(r), main: r.t < 2, p: r.p.map((q): P2 => [q[0], q[1]]), gone: false }));
  const key = (name: string, q: P2): string => `${name}|${Math.round(q[0])},${Math.round(q[1])}`;
  const ends = new Map<string, number[]>();
  list.forEach((r, i) => {
    if (!r.name) return;
    for (const q of [r.p[0], r.p[r.p.length - 1]]) {
      const k = key(r.name, q);
      const at = ends.get(k);
      if (at) at.push(i);
      else ends.set(k, [i]);
    }
  });
  const root = list.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const at of ends.values()) {
    if (at.length !== 2) continue;
    const [i, j] = [find(at[0]), find(at[1])];
    if (i === j) continue;
    const [a, b] = [list[i], list[j]];
    const near = (p: P2, q: P2): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.6;
    if (near(a.p[0], b.p[0])) a.p.reverse();
    else if (near(a.p[0], b.p[b.p.length - 1])) {
      a.p.reverse();
      b.p.reverse();
    } else if (near(a.p[a.p.length - 1], b.p[b.p.length - 1])) b.p.reverse();
    if (!near(a.p[a.p.length - 1], b.p[0])) continue;
    a.p.push(...b.p.slice(1));
    a.w = Math.max(a.w, b.w);
    a.main = a.main || b.main;
    b.gone = true;
    root[j] = i;
  }
  return list.filter((r) => !r.gone);
}

export async function placePoles(roadGrid: RoadClearanceGrid, collider: SpatialColliderGrid, homes: Map<string, BuildingData[]>, ramps: [number, number][], blocked = roofCheck()): Promise<Pole[]> {
  const poles: Pole[] = [];
  const near = new Map<string, Pole[]>();
  const rampGrid = new Map<string, [number, number][]>();
  for (const r of ramps) {
    const k = `${Math.floor(r[0] / 20)},${Math.floor(r[1] / 20)}`;
    const g = rampGrid.get(k);
    if (g) g.push(r);
    else rampGrid.set(k, [r]);
  }
  const onRamp = (x: number, z: number): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const r of rampGrid.get(cell(x + i * 20, z + j * 20)) ?? []) if (Math.hypot(r[0] - x, r[1] - z) < 2.4) return true;
    return false;
  };
  const cell = (x: number, z: number): string => `${Math.floor(x / 20)},${Math.floor(z / 20)}`;
  const crowded = (x: number, z: number, reach: number): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of near.get(cell(x + i * 20, z + j * 20)) ?? []) if (Math.hypot(q.x - x, q.z - z) < reach) return true;
    return false;
  };
  for (const [street, road] of streets(hasWoodenPoles).entries()) {
    await breathe();
    const at: number[] = [0];
    for (let i = 1; i < road.p.length; i++) at.push(at[i - 1] + Math.hypot(road.p[i][0] - road.p[i - 1][0], road.p[i][1] - road.p[i - 1][1]));
    const L = at[at.length - 1];
    if (L < 22) continue;
    // One side for the whole street, picked by compass so it does not depend on how the map was drawn
    let h = 0;
    for (const ch of road.name || String(street)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const [ex, ez] = [road.p[road.p.length - 1][0] - road.p[0][0], road.p[road.p.length - 1][1] - road.p[0][1]];
    const want = h % 2 ? 1 : -1;
    const side = (-ez * 0.94 + ex * 0.34) * want >= 0 ? 1 : -1;
    /** A pole at distance d down one side of the street, or nothing where one cannot stand. */
    const stand = (d: number, on: number, reach: number): Pole | null => {
      if (d < 3 || d > L - 3) return null;
      let i = 1;
      while (i < at.length - 1 && at[i] < d) i++;
      const len = at[i] - at[i - 1] || 1;
      const [ux, uz] = [(road.p[i][0] - road.p[i - 1][0]) / len, (road.p[i][1] - road.p[i - 1][1]) / len];
      const [nx, nz] = [-uz * on, ux * on];
      const off = road.w / 2 + 0.5;
      const [x, z] = [road.p[i - 1][0] + ux * (d - at[i - 1]) + nx * off, road.p[i - 1][1] + uz * (d - at[i - 1]) + nz * off];
      if (isOceanCoordinate(x, z) || roadGrid.minCurbClearance(x, z) < 0.25 || collider.touches(x, z, 0.35) || onRamp(x, z) || crowded(x, z, reach)) return null;
      return { x, z, y: standAt(x, z, roadGrid) - 0.12, ux, uz, ix: -nx, iz: -nz, main: road.main, light: false, can: false, street };
    };
    const keep = (p: Pole): void => {
      const c = cell(p.x, p.z);
      const g = near.get(c);
      if (g) g.push(p);
      else near.set(c, [p]);
    };
    const n = Math.max(1, Math.round((L - 18) / 35));
    let count = h % 3;
    const mine: { d: number; p: Pole }[] = [];
    for (let k = 0; k <= n; k++) {
      let best: { d: number; p: Pole; score: number } | null = null;
      for (const shift of [0, 2, -2, 4, -4, 6, -6, 8, -8, 11, -11]) {
        const d = 9 + ((L - 18) * k) / n + shift;
        const p = stand(d, side, 15);
        if (!p) continue;
        // Lot lines suit a pole better than front doors
        let gap = 7;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of homes.get(`${Math.floor(p.x / 20) + a},${Math.floor(p.z / 20) + b}`) ?? []) {
          const [qx, qz] = [q.ob![0] - p.x, q.ob![1] - p.z];
          if (qx * p.ix + qz * p.iz < 0) gap = Math.min(gap, Math.abs(qx * p.ux + qz * p.uz));
        }
        const score = gap - Math.abs(shift) * 0.35;
        if (!best || score > best.score) best = { d, p, score };
      }
      if (!best) continue;
      count++;
      best.p.light = count % 3 !== 0;
      best.p.can = count % 4 === 1;
      mine.push(best);
      keep(best.p);
    }
    // Where a bend would send the wires through a corner building, one more pole takes them around it,
    // on the far side of the street when the near side has no room
    for (let k = 0; k + 1 < mine.length; k++) {
      const [a, b] = [mine[k], mine[k + 1]];
      if (Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z) >= 78 || !blocked(a.p, b.p)) continue;
      let best: { d: number; p: Pole; score: number } | null = null;
      for (const on of [side, -side]) for (let d = a.d + 5; d <= b.d - 5; d += 1.5) {
        const p = stand(d, on, 6);
        if (!p || blocked(a.p, p) || blocked(p, b.p)) continue;
        const score = -Math.abs(d - (a.d + b.d) / 2) - (on === side ? 0 : 100);
        if (!best || score > best.score) best = { d, p, score };
      }
      if (!best) continue;
      mine.splice(++k, 0, best);
      keep(best.p);
    }
    for (const { p } of mine) poles.push(p);
  }
  return poles;
}

// ---------------------------------------------------------------- shapes

class Mesh {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  ix: number[] = [];
  add(g: THREE.BufferGeometry, color: number): this {
    const [pos, nor] = [g.getAttribute('position'), g.getAttribute('normal')];
    const base = this.p.length / 3;
    const c = new THREE.Color(color);
    for (let i = 0; i < pos.count; i++) {
      this.p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.c.push(c.r, c.g, c.b);
    }
    const idx = g.getIndex();
    for (let i = 0; i < (idx ? idx.count : pos.count); i++) this.ix.push(base + (idx ? idx.getX(i) : i));
    g.dispose();
    return this;
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.ix);
    return g;
  }
}

const WOOD = 0x7f6f5f;
const PALE = 0x958674;
const STEEL = 0x9aa1a6;
const GLASS = 0xb9b2a4;
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, sides = 6): THREE.BufferGeometry => new THREE.CylinderGeometry(r0, r1, h, sides).translate(x, y + h / 2, z);
const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Local axes: +z toward the road, x along the street. */
const SHAPES = {
  pole: (): THREE.BufferGeometry => new Mesh()
    .add(cyl(0.115, 0.165, TOP, 0, -0.2, 0, 8), WOOD)
    .add(box(0.17, 0.3, 0.03, 0, 1.75, 0.15), 0xb9bcbd) // number plate
    .add(box(0.05, 2.9, 0.05, 0.12, 1.4, -0.1), 0x3d4043) // ground wire guard
    .add(box(0.09, 0.09, 0.42, 0, PHONE, 0), 0x4a4d50)
    .add(box(0.08, 0.1, 0.4, 0, NEUTRAL, 0), 0x8f8678)
    .done(),
  arm: (): THREE.BufferGeometry => {
    const m = new Mesh().add(box(0.1, 0.12, 2.4, 0.13, ARM, 0), PALE);
    for (const z of [-1.05, 0.42, 1.05]) m.add(cyl(0.035, 0.06, 0.2, 0.13, ARM + 0.06, z, 6), GLASS);
    for (const s of [-1, 1]) m.add(new THREE.BoxGeometry(0.03, 0.05, 0.95).rotateX(s * 0.72).translate(0.17, ARM - 0.34, s * 0.36), STEEL);
    return m.done();
  },
  pin: (): THREE.BufferGeometry => new Mesh().add(cyl(0.02, 0.03, 0.2, 0, TOP - 0.22, 0, 5), STEEL).add(cyl(0.05, 0.075, 0.2, 0, TOP - 0.04, 0, 7), GLASS).done(),
  can: (): THREE.BufferGeometry => new Mesh()
    .add(cyl(0.29, 0.29, 0.95, 0.46, 8.95, 0, 12), 0xa3a9ab)
    .add(cyl(0.24, 0.31, 0.07, 0.46, 9.9, 0, 12), 0x8d9395)
    .add(box(0.3, 0.07, 0.12, 0.17, 9.65, 0), STEEL)
    .add(box(0.3, 0.07, 0.12, 0.17, 9.15, 0), STEEL)
    .add(cyl(0.035, 0.05, 0.28, 0.46, 9.95, 0.12, 5), GLASS)
    .add(cyl(0.05, 0.05, 0.5, -0.24, 9.3, 0.08, 6), 0x5b5f61)
    .done(),
  light: (): THREE.BufferGeometry => new Mesh()
    .add(new THREE.CylinderGeometry(0.028, 0.034, 2.35, 6).rotateX(Math.PI / 2 - 0.22).translate(0, 7.95, 1.2), STEEL)
    .add(new THREE.CylinderGeometry(0.018, 0.018, 1.15, 5).rotateX(Math.PI / 2 + 0.5).translate(0, 7.55, 0.62), STEEL)
    .add(new THREE.BoxGeometry(0.27, 0.09, 0.62).rotateX(-0.06).translate(0, 8.2, 2.6), 0x8b9195)
    .done(),
};

export interface UtilityLights {
  /** x, z and the direction each street light leans. */
  lights: [number, number, number][];
}

export async function buildUtilityPoles(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  lampGlow: THREE.Material,
  ramps: [number, number][]
): Promise<UtilityLights> {
  const homes = new Map<string, BuildingData[]>();
  for (const b of REVERE_CITY.buildings) {
    if (!b.ob || b.a === 6 || b.a === 9) continue;
    const k = `${Math.floor(b.ob[0] / 20)},${Math.floor(b.ob[1] / 20)}`;
    const g = homes.get(k);
    if (g) g.push(b);
    else homes.set(k, [b]);
  }
  const blocked = roofCheck();
  const poles = await placePoles(roadGrid, collider, homes, ramps, blocked);
  for (const p of poles) notePost(p.x, p.z, 0.18);
  if (!poles.length) return { lights: [] };

  const place = (p: Pole, i: number): InstancedPlacement => ({ x: p.x, y: p.y, z: p.z, ry: Math.atan2(p.ix, p.iz), rz: (((i * 37) % 13) / 13 - 0.5) * 0.022 });
  const all = poles.map(place);
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.08 });
  const put = (g: THREE.BufferGeometry, test: (p: Pole) => boolean, maxDist: number, shadow = false): void => {
    buildChunkedInstancedMesh(g, metal, all.filter((_, i) => test(poles[i])), parent, chunkMgr, { chunkSize: 300, maxDist, castShadow: shadow, shadowDist: 130 });
  };
  put(SHAPES.pole(), () => true, 330, true);
  put(SHAPES.arm(), (p) => p.main, 260);
  put(SHAPES.pin(), (p) => !p.main, 150);
  put(SHAPES.can(), (p) => p.can, 230);
  put(SHAPES.light(), (p) => p.light, 260);
  buildChunkedInstancedMesh(new THREE.BoxGeometry(0.2, 0.04, 0.42).translate(0, 8.14, 2.6), lampGlow, all.filter((_, i) => poles[i].light), parent, chunkMgr, { chunkSize: 300, maxDist: 320 });

  postNotices(parent, chunkMgr, poles);

  // ---- wires: hairlines for power, thin tubes for the phone and cable bundles
  const CHUNK = 220;
  const lines = new Map<string, number[]>();
  const tubes = new Map<string, { p: number[]; n: number[]; i: number[] }>();
  type V3 = [number, number, number];
  const sagged = (a: V3, b: V3, t: number, sag: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * t * (1 - t) * sag, a[2] + (b[2] - a[2]) * t];
  const line = (a: V3, b: V3, sag: number, steps: number): void => {
    const k = getChunkKey((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, CHUNK);
    let g = lines.get(k);
    if (!g) lines.set(k, (g = []));
    for (let s = 0; s < steps; s++) g.push(...sagged(a, b, s / steps, sag), ...sagged(a, b, (s + 1) / steps, sag));
  };
  const tube = (a: V3, b: V3, sag: number, r: number): void => {
    const k = getChunkKey((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, CHUNK);
    let g = tubes.get(k);
    if (!g) tubes.set(k, (g = { p: [], n: [], i: [] }));
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const [sx, sz] = [-(b[2] - a[2]) / len, (b[0] - a[0]) / len];
    const base = g.p.length / 3;
    const steps = 5;
    for (let s = 0; s <= steps; s++) {
      const [x, y, z] = sagged(a, b, s / steps, sag);
      for (const [o, u] of [[0, 1], [0.87, -0.5], [-0.87, -0.5]]) {
        g.p.push(x + sx * o * r, y + u * r, z + sz * o * r);
        g.n.push(sx * o, u, sz * o);
      }
      if (s < steps) for (let q = 0; q < 3; q++) {
        const [i, j] = [base + s * 3 + q, base + s * 3 + ((q + 1) % 3)];
        g.i.push(i, i + 3, j, j, i + 3, j + 3);
      }
    }
  };
  const span = (a: Pole, b: Pole, tap: boolean): void => {
    // A bridge is almost as high as the poles beside it, so no wires cross one, and none run through a house
    if (blocked(a, b)) return;
    for (let t = 0; t <= 1; t += 0.05) if (nearDeck(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return;
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    const at = (p: Pole, y: number, o: number): V3 => [p.x + p.ix * o, p.y + y, p.z + p.iz * o];
    const flip = a.ix * b.ix + a.iz * b.iz < 0 ? -1 : 1;
    if (a.main && b.main && !tap) for (const o of [-1.05, 0.42, 1.05]) line(at(a, ARM + 0.27, o), at(b, ARM + 0.27, o * flip), d * 0.012, 6);
    else line(at(a, a.main ? ARM + 0.27 : TOP + 0.15, a.main ? 0.42 : 0), at(b, b.main ? ARM + 0.27 : TOP + 0.15, b.main ? 0.42 : 0), d * 0.012, 6);
    tube(at(a, NEUTRAL, 0.2), at(b, NEUTRAL, 0.2 * flip), d * 0.016, 0.018);
    tube(at(a, PHONE, 0.2), at(b, PHONE, 0.2 * flip), d * 0.018, 0.036);
    tube(at(a, PHONE - 0.32, 0.18), at(b, PHONE - 0.32, 0.18 * flip), d * 0.021, 0.026);
  };
  const grid = new Map<string, Pole[]>();
  for (const p of poles) {
    const k = `${Math.floor(p.x / 32)},${Math.floor(p.z / 32)}`;
    const g = grid.get(k);
    if (g) g.push(p);
    else grid.set(k, [p]);
  }
  /** The nearest pole on another street that wires can reach without passing through a building. */
  const closest = (from: Pole, reach: number): Pole | null => {
    const { x, z } = from;
    let best: Pole | null = null;
    let d = reach;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of grid.get(`${Math.floor(x / 32) + i},${Math.floor(z / 32) + j}`) ?? []) {
      const e = Math.hypot(p.x - x, p.z - z);
      if (p.street !== from.street && e < d && !blocked(from, p)) [best, d] = [p, e];
    }
    return best;
  };
  poles.forEach((p, i) => {
    const next = poles[i + 1];
    const linked = next && next.street === p.street && Math.hypot(next.x - p.x, next.z - p.z) < 78;
    if (linked) span(p, next, false);
    // The first and last poles of a street tie into the street they meet
    const first = !i || poles[i - 1].street !== p.street;
    if (first || !linked) {
      const q = closest(p, 31);
      if (q && !(first && linked && p.street > q.street && Math.hypot(q.x - p.x, q.z - p.z) < 12)) span(p, q, true);
    }
  });

  /** True when the straight path between two points crosses the outline of any building but its own. */
  const throughHouse = (x0: number, z0: number, x1: number, z1: number, own: BuildingData): boolean => {
    const [ci, cj] = [Math.floor((x0 + x1) / 40), Math.floor((z0 + z1) / 40)];
    const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.2);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const q of homes.get(`${ci + i},${cj + j}`) ?? []) {
      if (q === own) continue;
      const [cx, cz, ax, az, hl, hw] = q.ob!;
      for (let s = 1; s < steps; s++) {
        const [dx, dz] = [x0 + ((x1 - x0) * s) / steps - cx, z0 + ((z1 - z0) * s) / steps - cz];
        if (Math.abs(dx * ax + dz * az) < hl - 0.15 && Math.abs(dz * ax - dx * az) < hw - 0.15) return true;
      }
    }
    return false;
  };

  // One power line and one phone line down to each building near a pole
  for (const list of homes.values()) for (const b of list) {
    await breathe();
    const [cx, cz, ax, az, hl, hw] = b.ob!;
    const f = b.f ?? 0;
    const [fx, fz] = [Math.sin(f), Math.cos(f)];
    const u = Math.abs(ax * fx + az * fz);
    const v = Math.sqrt(Math.max(0, 1 - u * u));
    const [deep, wide] = [hl * u + hw * v, hl * v + hw * u];
    if (wide > 22 || deep > 24) continue;
    const [x, z] = [cx + fx * (deep - 0.45), cz + fz * (deep - 0.45)];
    // Lines land on the corner nearest the pole, under the roof edge, as they do in the city's photos.
    // A home uses the closest pole whose line does not have to pass through a neighbor
    const ground = getTerrainHeight(cx, cz);
    const spots = wireCorners.get(b) ?? b.p.map((q): V3 => [q[0], ground + b.h - 0.6, q[1]]);
    const reach: [number, Pole][] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(`${Math.floor(x / 32) + i},${Math.floor(z / 32) + j}`) ?? []) {
      const e = Math.hypot(q.x - x, q.z - z);
      if (e < 31) reach.push([e, q]);
    }
    reach.sort((m, n) => m[0] - n[0]);
    let hit: { p: Pole; at: V3 } | null = null;
    for (const [, q] of reach.slice(0, 5)) {
      const at = spots.reduce((m, n) => (Math.hypot(n[0] - q.x, n[2] - q.z) < Math.hypot(m[0] - q.x, m[2] - q.z) ? n : m));
      if (!throughHouse(q.x, q.z, at[0], at[2], b)) {
        hit = { p: q, at };
        break;
      }
    }
    if (!hit) continue;
    const { p, at: [ex, ey, ez] } = hit;
    const y = Math.max(ground + 2.6, Math.min(ground + 6.6, ey));
    const d = Math.hypot(p.x - ex, p.z - ez);
    line([p.x, p.y + NEUTRAL - 0.05, p.z], [ex, y, ez], d * 0.03, 5);
    line([p.x, p.y + PHONE - 0.1, p.z], [ex, y - 0.3, ez], d * 0.035, 5);
  }

  const black = new THREE.LineBasicMaterial({ color: 0x15181c, transparent: true, opacity: 0.78 });
  for (const [k, v] of lines) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeBoundingSphere();
    const o = new THREE.LineSegments(g, black);
    parent.add(o);
    const [cx, cz] = getChunkCenter(k, CHUNK);
    chunkMgr.register(o, cx, cz, CHUNK * 0.72, 190, 0);
  }
  const sheath = snowHold(new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.7 }), 0);
  for (const [k, v] of tubes) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(v.n, 3));
    g.setIndex(v.i);
    g.computeBoundingSphere();
    const o = new THREE.Mesh(g, sheath);
    parent.add(o);
    const [cx, cz] = getChunkCenter(k, CHUNK);
    chunkMgr.register(o, cx, cz, CHUNK * 0.72, 210, 0);
  }
  return { lights: poles.filter((p) => p.light).map((p) => [p.x, p.z, Math.atan2(p.ix, p.iz)]) };
}

/** Red hydrants like the ones in the city's photos, light enough to put on every side street. */
export function buildSideStreetHydrants(parent: THREE.Group, chunkMgr: SpatialChunkManager, spots: [number, number][], roadGrid: RoadClearanceGrid): void {
  if (!spots.length) return;
  const RED = 0xa8281f;
  const g = new Mesh()
    .add(cyl(0.15, 0.17, 0.07, 0, 0, 0, 10), RED)
    .add(cyl(0.105, 0.115, 0.46, 0, 0.07, 0, 10), RED)
    .add(cyl(0.14, 0.14, 0.05, 0, 0.52, 0, 10), RED)
    .add(new THREE.SphereGeometry(0.115, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.57, 0), RED)
    .add(cyl(0.03, 0.035, 0.07, 0, 0.67, 0, 5), RED)
    .add(new THREE.CylinderGeometry(0.052, 0.052, 0.34, 8).rotateZ(Math.PI / 2).translate(0, 0.41, 0), 0xb9b7b0)
    .add(new THREE.CylinderGeometry(0.07, 0.07, 0.17, 8).rotateX(Math.PI / 2).translate(0, 0.38, 0.13), 0xb9b7b0)
    .done();
  buildChunkedInstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }),
    spots.map(([x, z], i) => ({ x, y: standAt(x, z, roadGrid) - 0.02, z, ry: i * 1.618 })), parent, chunkMgr, { chunkSize: 240, maxDist: 110 });
}
