/**
 * Streets on bridges over tracks or over another street: the bank or the cut, the walls on both sides of what runs
 * below, and the bridge. Shapes, heights, spans and skew come from USGS lidar and aerial photos. The steel beams of the
 * parkway bridge come from the engineer's description of it, the concrete ones and the dark railings of Shirley Avenue
 * from a photo. Other railings, the pier, stone and paint are typical ones: no usable street photo was found.
 */
import * as THREE from 'three';
import { getCrossingHeight, levelPads } from '../data/elevation';
import { CROSSINGS, crossingAt, onDeck, type Crossing, type Deck } from '../data/crossings';
import { REVERE_CITY } from '../data/revereCity';
import { Faces } from './beachmontStation';
import { stoneTexture, texturedMat } from './landmarkKit';
import { STATION_WALL, stairGate } from './revereBeachStation';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';

type V3 = [number, number, number];
type P2 = [number, number];

const high = (x: number, z: number): number => getCrossingHeight(x, z, false);
const low = (x: number, z: number): number => getCrossingHeight(x, z, true);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A deck edge as it runs from one wall to the other, by the share of the way across. */
interface Span {
  at: (t: number) => P2;
  /** Share of the way across at which it meets a line. */
  meet: (line: (z: number) => number) => number;
  /** Its points on the bank before the first wall, and past the second one. */
  before: P2[];
  after: P2[];
}
function span(c: Crossing, edge: P2[]): Span {
  const far = [0];
  for (let i = 1; i < edge.length; i++) far.push(far[i - 1] + Math.hypot(edge[i][0] - edge[i - 1][0], edge[i][1] - edge[i - 1][1]));
  const all = far[far.length - 1];
  const along = (d: number): P2 => {
    let i = 1;
    while (i < edge.length - 1 && far[i] < d) i++;
    const t = (d - far[i - 1]) / (far[i] - far[i - 1]);
    return [mix(edge[i - 1][0], edge[i][0], t), mix(edge[i - 1][1], edge[i][1], t)];
  };
  const reach = (line: (z: number) => number): number => {
    let [a, b] = [0, all];
    for (let k = 0; k < 30; k++) {
      const [x, z] = along((a + b) / 2);
      if (c.swap ? z < line(x) : x < line(z)) a = (a + b) / 2;
      else b = (a + b) / 2;
    }
    return a;
  };
  const [d0, d1] = [reach(c.west), reach(c.east)];
  return {
    at: (t) => along(mix(d0, d1, t)),
    meet: (line) => (reach(line) - d0) / (d1 - d0),
    before: edge.filter((_, i) => far[i] < d0 - 1),
    after: edge.filter((_, i) => far[i] > d1 + 1),
  };
}

function fenceTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#8d959b';
  g.lineWidth = 3.2;
  for (let i = -128; i <= 128; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 128, 128);
    g.moveTo(i + 128, 0);
    g.lineTo(i, 128);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Poured concrete: panel joints, tie holes, and streaks where water runs down. */
function concreteTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b5b1a8';
  g.fillRect(0, 0, 256, 256);
  let seed = 41;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(90,86,78,0.07)' : 'rgba(232,229,220,0.08)';
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 5, 1 + rnd() * 3);
  }
  for (let i = 0; i < 16; i++) {
    const [x, y, l] = [rnd() * 256, rnd() * 120, 50 + rnd() * 130];
    const s = g.createLinearGradient(0, y, 0, y + l);
    s.addColorStop(0, 'rgba(70,66,58,0.2)');
    s.addColorStop(1, 'rgba(70,66,58,0)');
    g.fillStyle = s;
    g.fillRect(x, y, 2 + rnd() * 9, l);
  }
  g.fillStyle = 'rgba(66,63,57,0.55)';
  for (const k of [0, 128]) {
    g.fillRect(k, 0, 2, 256);
    g.fillRect(0, k, 256, 2);
  }
  for (const x of [32, 96, 160, 224]) for (const y of [32, 96, 160, 224]) g.fillRect(x, y, 3, 3);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Ground of a crossing, drawn finer than the rest, whose own points are 17 m apart. `edge` is the height of the ground
 * around it, which it has to meet. The bottom of a cut for trains comes back on its own, because it is gravel.
 */
function finerGround(c: Crossing, roads: RoadClearanceGrid, edge: (x: number, z: number) => number): { ground: THREE.BufferGeometry; gravel: THREE.BufferGeometry | null } {
  const { x0, x1, z0, z1, west, east, notch } = c;
  const { worldW, worldD } = REVERE_CITY.meta;
  const between = (a: number, b: number): number[] => {
    const rows = Math.max(1, Math.round((b - a) / 2.48));
    return Array.from({ length: rows + 1 }, (_, j) => mix(a, b, j / rows));
  };
  const zs = [z0 - 0.4, ...(notch ? [...between(z0, notch[1]), ...between(notch[1] + 0.02, z1)] : between(z0, z1)), z1 + 0.4];
  const left = (z: number): number => (notch && z > notch[1] ? notch[0] : x0);
  type Strip = [from: (z: number) => number, to: (z: number) => number, cols: number, cut: boolean, end?: number];
  const sheet = (strips: Strip[], tile = 0): THREE.BufferGeometry => {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (const [from, to, cols, cut, end = z1] of strips) {
      const base = pos.length / 3;
      const lines = end === z1 ? zs : [...zs.filter((z) => z <= end), end + 0.4];
      for (const z of lines) {
        const zi = Math.min(end, Math.max(z0, z));
        for (let i = 0; i <= cols; i++) {
          const x = mix(from(zi), to(zi), i / cols);
          const xi = Math.min(x1, Math.max(left(zi), x));
          const rim = xi - left(zi) < 0.01 || x1 - xi < 0.01 || zi - z0 < 0.01 || end - zi < 0.01;
          let y = rim ? edge(xi, zi) : getCrossingHeight(x, z, cut);
          // Grass stays under the pavement
          if (!rim && !(cut && c.rails) && roads.minCurbClearance(x, z) < 0.3) y -= 0.14;
          if (z !== zi || x !== xi) y -= 0.3;
          pos.push(x, y, z);
          if (tile) uv.push(x / tile, z / tile);
          else uv.push(x / worldW + 0.5, 0.5 - z / worldD);
        }
      }
      const w = cols + 1;
      for (let j = 0; j < lines.length - 1; j++) for (let i = 0; i < cols; i++) {
        const a = base + j * w + i;
        idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const middle = (z0 + z1) / 2;
  const cols = (w: number): number => Math.max(4, Math.round(w / 2.44));
  const [w, e] = [west(middle), east(middle)];
  const bottom: Strip = [(z) => (notch && z > notch[1] ? notch[0] - 0.4 : west(z)), east, c.rails ? 8 : 16, true];
  const sides: Strip[] = [[() => x0 - 0.4, west, cols(w - x0), false, notch?.[1]], [east, () => x1 + 0.4, cols(x1 - e), false]];
  return c.rails ? { ground: sheet(sides), gravel: sheet([bottom], 3.2) } : { ground: sheet([...sides, bottom]), gravel: null };
}

/**
 * The same for a strip that follows what runs below. Its points lie at even distances from the walls, so the rows of its
 * steps share theirs. Shading comes from the shape of the ground itself, so no seams show between the parts. `u` runs
 * across the strip and `v` along it.
 */
function finerStrip(c: Crossing, roads: RoadClearanceGrid, edge: (x: number, z: number) => number): { ground: THREE.BufferGeometry; gravel: THREE.BufferGeometry | null } {
  const { worldW, worldD } = REVERE_CITY.meta;
  const rows = c.rows!;
  const { swap, bed } = c;
  const [v0, v1] = swap ? [c.x0, c.x1] : [c.z0, c.z1];
  const deep = (v1 - v0) / rows.length;
  const WIDE = 2.4;
  const place = (u: number, v: number): P2 => (swap ? [v, u] : [u, v]);
  const height = (u: number, v: number, cut: boolean): number => {
    const [x, z] = place(u, v);
    return levelPads(x, z, (cut ? c.low : c.high)(x, z, 0));
  };
  type Band = { v0: number; v1: number; from: number; to: number };
  const bands: Band[] = [];
  rows.forEach(([from, to], j) => {
    const last = bands[bands.length - 1];
    if (last && last.from === from && last.to === to) last.v1 = v0 + (j + 1) * deep;
    else bands.push({ v0: v0 + j * deep, v1: v0 + (j + 1) * deep, from, to });
  });
  // Where no other ground of this kind lies next to it, a spot on the outline meets the coarse ground
  const open = (u: number, v: number): boolean => crossingAt(...place(u, v)) === null;
  interface Part {
    u: (v: number, i: number) => number;
    n: number;
    cut: boolean;
    rail?: boolean;
  }
  const sheet = (parts: (b: Band) => Part[], tile = 0): THREE.BufferGeometry => {
    const [pos, uv, normal, idx]: number[][] = [[], [], [], []];
    for (const b of bands) {
      const n = Math.max(2, Math.round((b.v1 - b.v0) / (deep / 7)));
      const lines = [b.v0 - 0.4, ...Array.from({ length: n + 1 }, (_, j) => mix(b.v0, b.v1, j / n)), b.v1 + 0.4];
      for (const part of parts(b)) {
        const base = pos.length / 3;
        for (const v of lines) {
          const vi = Math.min(b.v1, Math.max(b.v0, v));
          for (let i = 0; i <= part.n; i++) {
            const u = part.u(vi, i);
            const ui = Math.min(b.to, Math.max(b.from, u));
            const rim =
              (ui - b.from < 0.01 && open(ui - 0.05, vi)) ||
              (b.to - ui < 0.01 && open(ui + 0.05, vi)) ||
              (vi - b.v0 < 0.01 && open(ui, vi - 0.05)) ||
              (b.v1 - vi < 0.01 && open(ui, vi + 0.05));
            const [xi, zi] = place(ui, vi);
            let y = rim ? edge(xi, zi) : height(ui, vi, part.cut);
            // Grass stays under the pavement
            if (!rim && !part.rail && roads.minCurbClearance(xi, zi) < 0.3) y -= 0.14;
            if (v !== vi || u !== ui) y -= 0.3;
            const [x, z] = place(u, v);
            pos.push(x, y, z);
            const [gu, gv] = [height(ui - 1, vi, part.cut) - height(ui + 1, vi, part.cut), height(ui, vi - 1, part.cut) - height(ui, vi + 1, part.cut)];
            const l = Math.hypot(gu, 2, gv);
            const [gx, gz] = place(gu / l, gv / l);
            normal.push(gx, 2 / l, gz);
            if (tile) uv.push(x / tile, z / tile);
            else uv.push(x / worldW + 0.5, 0.5 - z / worldD);
          }
        }
        const w = part.n + 1;
        for (let j = 0; j < lines.length - 1; j++) for (let i = 0; i < part.n; i++) {
          const a = base + j * w + i;
          if (swap) idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
          else idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  const most = (b: Band, w: (v: number) => number): number => Math.max(...Array.from({ length: 9 }, (_, i) => w(mix(b.v0, b.v1, i / 8))));
  /** From one line to another, in even parts. */
  const fill = (from: (v: number) => number, to: (v: number) => number, n: number, cut: boolean, rail = false): Part => ({ u: (v, i) => mix(from(v), to(v), i / n), n, cut, rail });
  const gap = Math.max(...rows.map((_, j) => c.east(v0 + j * deep) - c.west(v0 + j * deep)));
  const inner = Math.max(2, Math.ceil(gap / (bed ? 2 : 1) / WIDE));
  const parts = (b: Band): Part[] => {
    const [nw, ne] = [Math.ceil(most(b, (v) => c.west(v) - b.from) / WIDE), Math.ceil(most(b, (v) => b.to - c.east(v)) / WIDE)];
    return [
      { u: (v, i) => (i ? Math.max(b.from, c.west(v) - (nw - i) * WIDE) : b.from - 0.4), n: nw, cut: false },
      { u: (v, i) => (i < ne ? Math.min(b.to, c.east(v) + i * WIDE) : b.to + 0.4), n: ne, cut: false },
      ...(bed ? [fill(c.west, bed.west, inner, true), fill(bed.east, c.east, inner, true)] : [fill(c.west, c.east, inner, true)]),
    ];
  };
  return { ground: sheet(parts), gravel: bed ? sheet(() => [fill(bed.west, bed.east, 6, true, true)], 3.2) : null };
}

function gravelTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#57534c';
  g.fillRect(0, 0, 256, 256);
  let seed = 77;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4200; i++) {
    const v = 60 + Math.floor(rnd() * 80);
    g.fillStyle = `rgb(${v + 4},${v},${v - 6})`;
    const r = 1.2 + rnd() * 2.4;
    g.fillRect(rnd() * 256, rnd() * 256, r, r);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** What a bridge and the walls below it look like. */
interface Style {
  /** From the road surface down to the underside of the beams. */
  depth: number;
  beams: number;
  girders: 'steel' | 'concrete';
  /** Along the edges of the deck: a concrete wall with a pipe on top, or a low curb with dark pickets. */
  edge: 'wall' | 'pickets';
  /** Wire fence on top of the railing, where there are tracks below. */
  fence: boolean;
  /** The railing runs on past the deck, along the bank. */
  carryOn: boolean;
  /** Raised strip down the middle, where the streets do not bring one of their own. */
  median: boolean;
  /** Which part of the walls is drawn, along what runs below. */
  walls: [number, number];
  /** From here on something else puts a fence on the wall, which has gaps for its gates. */
  fenced?: number;
  /** Columns in each pier. */
  columns?: number;
  west: 'stone' | 'concrete';
  east: 'stone' | 'concrete';
}

const STYLES: Record<string, Style> = {
  parkway: { depth: 1.0, beams: 12, girders: 'steel', edge: 'wall', fence: true, carryOn: true, median: true, walls: [2092, 2246], west: 'stone', east: 'concrete' },
  broadway: { depth: 1.15, beams: 12, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [1690, 1764], west: 'stone', east: 'stone' },
  'revere-street': { depth: 1.1, beams: 9, girders: 'steel', edge: 'wall', fence: true, carryOn: false, median: false, walls: [-50, 208], west: 'concrete', east: 'concrete' },
  'blue-line-cut': { depth: 1.05, beams: 8, girders: 'concrete', edge: 'pickets', fence: false, carryOn: false, median: false, walls: [1030, 1550], west: 'concrete', east: 'concrete' },
  'parkway-rail': { depth: 1.25, beams: 13, girders: 'steel', edge: 'wall', fence: true, carryOn: true, median: false, walls: [1588, 1656], west: 'stone', east: 'stone', columns: 7 },
  'burbank-rail': { depth: 1.3, beams: 11, girders: 'steel', edge: 'wall', fence: true, carryOn: true, median: false, walls: [1346, 1476], west: 'stone', east: 'stone', columns: 5 },
  'vfw-rail': { depth: 1.1, beams: 12, girders: 'steel', edge: 'wall', fence: true, carryOn: true, median: false, walls: [1048, 1158], west: 'stone', east: 'stone' },
  'burbank-parkway': { depth: 1.3, beams: 10, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-664, -572], west: 'stone', east: 'stone', columns: 5 },
  malden: { depth: 1.1, beams: 12, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-845, -745], west: 'concrete', east: 'concrete' },
  sargent: { depth: 1.1, beams: 12, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-2735, -2650], west: 'concrete', east: 'concrete' },
  stadium: { depth: 1, beams: 0, girders: 'steel', edge: 'wall', fence: false, carryOn: false, median: false, walls: [833, 964], fenced: 896, west: 'concrete', east: 'concrete' },
  'hy-sil': { depth: 1.1, beams: 12, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-2900, -2805], west: 'concrete', east: 'concrete' },
  'mountain-avenue': { depth: 1.1, beams: 8, girders: 'steel', edge: 'wall', fence: true, carryOn: false, median: false, walls: [225, 285], west: 'concrete', east: 'concrete' },
  'park-avenue': { depth: 1.1, beams: 8, girders: 'steel', edge: 'wall', fence: true, carryOn: false, median: false, walls: [450, 514], west: 'concrete', east: 'concrete' },
  'route-16': { depth: 1.2, beams: 14, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-2594.5, -2490], west: 'concrete', east: 'concrete', columns: 6 },
  'salem-street': { depth: 1.15, beams: 10, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-1935, -1862], west: 'concrete', east: 'concrete' },
  // Four spans on three rows of columns, over the Northern Strand trail and Linden Creek
  trail: { depth: 0.95, beams: 10, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-2033, -1982], west: 'concrete', east: 'concrete', columns: 6 },
  'copeland-south': { depth: 1.1, beams: 10, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-1975, -1870], west: 'concrete', east: 'concrete' },
  'copeland-north': { depth: 1.3, beams: 9, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-1867, -1795], west: 'concrete', east: 'concrete', columns: 4 },
  'gibson-park': { depth: 1.1, beams: 9, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [-2329, -2253], west: 'concrete', east: 'concrete' },
};

type Look = ReturnType<typeof materials>;
function materials() {
  const plain = (color: number, roughness = 0.88, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  const stone = texturedMat(stoneTexture('#8f897e'), 0.94, { side: THREE.DoubleSide });
  stone.userData.tile = 2.6;
  const concrete = plain(0xffffff);
  concrete.map = concreteTexture();
  concrete.userData.tile = 3.6;
  const mesh = new THREE.MeshStandardMaterial({ map: fenceTexture(), alphaTest: 0.35, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide });
  mesh.userData.tile = 1.1;
  return {
    stone,
    concrete,
    mesh,
    cap: plain(0xc3c0b8),
    steel: plain(0x56655f, 0.6, 0.25),
    under: plain(0x85837d),
    rail: plain(0x9aa1a6, 0.45, 0.6),
    dark: plain(0x2b2f31, 0.55, 0.4),
    gravel: new THREE.MeshStandardMaterial({ map: gravelTexture(), roughness: 0.96 }),
  };
}

export function buildCrossings(parent: THREE.Group, roads: RoadClearanceGrid, collider: SpatialColliderGrid, ground: THREE.Material, edge: (x: number, z: number) => number): void {
  const look = materials();
  for (const site of CROSSINGS) {
    addGround(site, look, parent, roads, ground, edge);
    if (STYLES[site.id]) buildCrossing(site, STYLES[site.id], look, parent, collider);
  }
}

/** The finer ground of a crossing, and the gravel under its tracks. */
function addGround(site: Crossing, k: Look, parent: THREE.Group, roads: RoadClearanceGrid, aerial: THREE.Material, edge: (x: number, z: number) => number): void {
  const own = site.rows ? finerStrip(site, roads, edge) : finerGround(site, roads, edge);
  for (const [geometry, material] of [[own.ground, aerial], [own.gravel, k.gravel]] as [THREE.BufferGeometry | null, THREE.Material][]) {
    if (!geometry) continue;
    const m = new THREE.Mesh(geometry, material);
    m.name = `CrossingGround-${site.id}`;
    m.receiveShadow = true;
    parent.add(m);
  }
}

function buildCrossing(site: Crossing, style: Style, k: Look, parent: THREE.Group, collider: SpatialColliderGrid): void {
  const f = new Faces();
  /** A beam of rectangular section from a to b; `wide` is measured level and square to it, `lo` and `hi` from its own height. */
  const beam = (m: THREE.Material, a: V3, b: V3, wide: number, lo: number, hi: number): void => {
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const [nx, nz] = [(-(b[2] - a[2]) / l) * (wide / 2), ((b[0] - a[0]) / l) * (wide / 2)];
    const c = (p: V3): V3[] => [
      [p[0] - nx, p[1] + lo, p[2] - nz],
      [p[0] + nx, p[1] + lo, p[2] + nz],
      [p[0] + nx, p[1] + hi, p[2] + nz],
      [p[0] - nx, p[1] + hi, p[2] - nz],
    ];
    const [u, v] = [c(a), c(b)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      f.quad(m, u[j], u[i], v[i], v[j]);
    }
    f.quad(m, u[0], u[1], u[2], u[3]);
    f.quad(m, v[1], v[0], v[3], v[2]);
  };
  const post = (m: THREE.Material, p: V3, lo: number, hi: number, w = 0.06): void => beam(m, p, [p[0], p[1], p[2] + w], w, lo, hi);

  // ---- walls on both sides of what runs below, as far as the bank stands above it
  for (const [wall, m, back] of [[site.west, k[style.west], -0.12], [site.east, k[style.east], 0.12]] as [(z: number) => number, THREE.Material, number][]) {
    for (let z = style.walls[0], step = 2; z < style.walls[1]; z += step) {
      const own = style.fenced !== undefined && z >= style.fenced;
      if (own) step = 0.6;
      if (site.notch && back < 0 && z + step > site.notch[1]) break;
      const across: P2 = site.swap ? [0, 1] : [1, 0];
      const [a, b] = (site.swap ? [[z, wall(z)], [z + step, wall(z + step)]] : [[wall(z), z], [wall(z + step), z + step]]) as P2[];
      const aside = (p: P2, d: number): P2 => [p[0] + across[0] * d, p[1] + across[1] * d];
      const [ha, hb] = [high(...aside(a, back)), high(...aside(b, back))];
      const [la, lb] = [low(...a), low(...b)];
      if (Math.abs(ha - la) < 0.2 && Math.abs(hb - lb) < 0.2 && (site.rows || !site.rails)) continue;
      const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const inward = -Math.sign(back) * 0.3;
      const decked = onDeck(...aside(mid, inward));
      // Where the ground only dips a little beside the tracks there is no wall, just the edge of the gravel
      const edging = site.rails && !site.rows && Math.max(ha - la, hb - lb) < 0.45;
      // Nothing on top of the wall where the sidewalk of the bridge runs over it
      const clear = !decked && !onDeck(...aside(a, inward)) && !onDeck(...aside(b, inward));
      const up = decked ? -0.3 : edging || !clear ? 0 : 0.25;
      const q: V3[] = [[a[0], Math.min(ha, la) - 0.8, a[1]], [b[0], Math.min(hb, lb) - 0.8, b[1]], [b[0], hb + up, b[1]], [a[0], ha + up, a[1]]];
      const face = edging ? k.gravel : m;
      if (back < 0) f.quad(face, q[1], q[0], q[3], q[2]);
      else f.quad(face, q[0], q[1], q[2], q[3]);
      if (edging) continue;
      const atStation = site.id === 'blue-line-cut' && mid[1] > STATION_WALL[0] && mid[1] < STATION_WALL[1];
      if (clear) {
        const [ta, tb]: V3[] = ([[a, ha], [b, hb]] as [P2, number][]).map(([p, h]) => [aside(p, back)[0], h, aside(p, back)[1]]);
        beam(k.cap, ta, tb, 0.5, own ? -0.3 : 0.12, 0.34);
        // The station has railings of its own along its walls
        if (!atStation && !own && Math.max(ha - la, hb - lb) > 1) {
          for (const y of [0.75, 1.2]) beam(k.rail, ta, tb, 0.05, y, y + 0.05);
          post(k.rail, ta, 0.3, 1.25);
          collider.addBarrierSegment(ta[0], ta[2], tb[0], tb[2], mix(la, ha, 0.4));
        }
      }
      if (Math.min(ha - la, hb - lb) > 0.6) collider.addBarrierSegment(a[0], a[1], b[0], b[1], undefined, mix(la, ha, 0.4));
    }
  }

  for (const deck of site.decks) buildDeck(deck);
  f.finish(parent);

  function buildDeck(deck: Deck): void {
    // ---- deck, drawn between its two edges; the road builder lays the asphalt and the sidewalks on top
    const [north, south] = [span(site, deck.north), span(site, deck.south)];
    const at = (s: number, t: number): P2 => {
      const [n, o] = [north.at(t), south.at(t)];
      return [mix(n[0], o[0], s), mix(n[1], o[1], s)];
    };
    const on = (s: number, t: number, y = 0): V3 => {
      const [x, z] = at(s, t);
      return [x, high(x, z) + y, z];
    };
    const steps = 8;
    const across = 10;
    for (let i = 0; i < steps; i++) for (let j = 0; j < across; j++) {
      const [t0, t1, s0, s1] = [i / steps, (i + 1) / steps, j / across, (j + 1) / across];
      f.quad(k.concrete, on(s0, t1, 0.03), on(s0, t0, 0.03), on(s1, t0, 0.03), on(s1, t1, 0.03));
      f.quad(k.under, on(s0, t0, -0.27), on(s0, t1, -0.27), on(s1, t1, -0.27), on(s1, t0, -0.27));
    }
    const piers = site.piers.map((line) => [north.meet(line), south.meet(line)]);
    const pierAt = (p: number[], s: number): number => mix(p[0], p[1], s);
    const spans = (s: number): [number, number][] => [0, ...piers.map((p) => pierAt(p, s))].map((t, i, all) => [t, all[i + 1] ?? 1]);
    for (let i = 0; i < style.beams; i++) {
      const s = mix(0.022, 0.978, i / (style.beams - 1));
      const before = mix(0.022, 0.978, (i - 1) / (style.beams - 1));
      for (const [t0, t1] of spans(s)) {
        const [a, b] = [on(s, t0), on(s, t1)];
        if (style.girders === 'steel') {
          beam(k.steel, a, b, 0.035, -style.depth + 0.03, -0.27);
          for (const y of [-style.depth, -0.31]) beam(k.steel, a, b, 0.34, y, y + 0.04);
        } else {
          beam(k.concrete, a, b, 0.42, -style.depth + 0.26, -0.27);
          beam(k.concrete, a, b, 0.62, -style.depth, -style.depth + 0.26);
        }
      }
      if (i) spans(s).forEach(([t0, t1], j) => {
        const [u0, u1] = spans(before)[j];
        for (const t of piers.length ? [0.04, 0.5, 0.96] : [0.02, 0.35, 0.65, 0.98]) beam(style.girders === 'steel' ? k.steel : k.under, on(s, mix(t0, t1, t)), on(before, mix(u0, u1, t)), style.girders === 'steel' ? 0.06 : 0.2, -0.85, -0.45);
      });
    }

    // ---- piers: columns under a cap beam, with a low wall between them
    for (const pier of piers) {
      const foot = (s: number): V3 => {
        const [x, z] = at(s, pierAt(pier, s));
        return [x, low(x, z), z];
      };
      const seat = (s: number): V3 => on(s, pierAt(pier, s));
      beam(k.concrete, seat(0), seat(1), 1.0, -style.depth - 0.75, -style.depth);
      beam(k.concrete, foot(0), foot(1), 0.75, -0.5, 1.05);
      const columns = style.columns ?? 6;
      for (let i = 0; i < columns; i++) {
        const s = mix(0.05, 0.95, i / (columns - 1));
        const [a, b] = [foot(s), seat(s)];
        beam(k.concrete, [a[0] - 0.4, a[1], a[2]], [a[0] + 0.4, a[1], a[2]], 0.8, -0.5, b[1] - a[1] - style.depth - 0.7);
      }
      const [f0, f1] = [foot(0), foot(1)];
      collider.addBarrierSegment(f0[0], f0[2], f1[0], f1[2], undefined, Math.min(f0[1] + 2, seat(0)[1] - 1.5, seat(1)[1] - 1.5));
    }

    // ---- railings along both edges
    for (const [side, line] of [[0, north], [1, south]] as [number, Span][]) {
      const pts: { p: V3; over: boolean; tracks: boolean }[] = [];
      const p = piers.length ? pierAt(piers[0], side) : 0.5;
      const [w, e] = [at(side, 0), at(side, 1)];
      // The parkway's bridge over the Blue Line has the wire on the side of the tracks only
      const wired = site.id === 'parkway' ? mix(w[0], e[0], p) + 0.1 : Infinity;
      const add = (x: number, z: number, over: boolean): void => void pts.push({ p: [x, high(x, z), z], over, tracks: over && style.fence && x < wired });
      if (style.carryOn) for (const [x, z] of line.before.slice(-2)) add(x, z, false);
      const ts = [...Array.from({ length: 7 }, (_, i) => (p * i) / 6), ...Array.from({ length: 6 }, (_, i) => mix(p, 1, (i + 1) / 6))];
      const gate = stairGate(deck.street, side);
      const share = (x: number): number => (x - w[0]) / (e[0] - w[0]);
      if (gate) ts.push(share(gate[0]), share(gate[1]));
      for (const t of ts.sort((a, b) => a - b)) add(...at(side, t), true);
      if (style.carryOn) for (const [x, z] of line.after.slice(0, 2)) add(x, z, false);
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b] = [pts[i], pts[i + 1]];
        const over = a.over && b.over;
        const middle = (a.p[0] + b.p[0]) / 2;
        const open = gate !== null && middle > gate[0] && middle < gate[1];
        const up = (q: V3, y: number): V3 => [q[0], q[1] + y, q[2]];
        if (style.edge === 'wall') {
          beam(k.cap, a.p, b.p, 0.34, over ? -0.42 : -0.5, 1.02);
          beam(k.rail, a.p, b.p, 0.1, 1.2, 1.28);
          beam(k.rail, a.p, [a.p[0] + 0.05, a.p[1], a.p[2] + 0.05], 0.08, 1.0, 1.22);
          if (over && a.tracks && b.tracks) {
            f.quad(k.mesh, up(a.p, 1.02), up(b.p, 1.02), up(b.p, 2.75), up(a.p, 2.75));
            beam(k.rail, a.p, b.p, 0.05, 2.72, 2.77);
            beam(k.rail, a.p, [a.p[0] + 0.05, a.p[1], a.p[2] + 0.05], 0.06, 1.0, 2.77);
          }
        } else {
          beam(k.concrete, a.p, b.p, 0.4, -0.55, open ? 0.12 : 0.32);
          if (!open) {
            for (const y of [0.45, 1.85]) beam(k.dark, a.p, b.p, 0.05, y, y + 0.05);
            const n = Math.max(1, Math.round(Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) / 0.16));
            for (let j = 0; j < n; j++) post(k.dark, [mix(a.p[0], b.p[0], j / n), mix(a.p[1], b.p[1], j / n), mix(a.p[2], b.p[2], j / n)], 0.3, 1.95, 0.025);
          }
          if (!open || !i) post(k.dark, a.p, 0.1, 2.05, 0.08);
        }
        if (!open) collider.addBarrierSegment(a.p[0], a.p[2], b.p[0], b.p[2], a.p[1] - (over ? 1.5 : 4));
      }
    }

    if (style.median) for (let i = 0; i < steps; i++) beam(k.cap, on(0.5, i / steps), on(0.5, (i + 1) / steps), 0.66, 0, 0.24);
  }
}
