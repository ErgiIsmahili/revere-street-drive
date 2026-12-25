/**
 * Streets on bridges over tracks or over another street: the bank or the cut, the walls on both sides of what runs
 * below, and the bridge. Shapes, heights, spans and skew come from USGS lidar and aerial photos. The steel beams of the
 * parkway bridge come from the engineer's description of it, the concrete ones and the dark railings of Shirley Avenue
 * from a photo. Other railings, the pier, stone and paint are typical ones: no usable street photo was found.
 */
import * as THREE from 'three';
import { getCrossingHeight } from '../data/elevation';
import { crossing, onDeck, type Crossing, type Deck } from '../data/crossings';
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
function span(c: Crossing, edge: P2[]): (t: number) => P2 {
  const at = (x: number): P2 => {
    let i = 1;
    while (i < edge.length - 1 && edge[i][0] < x) i++;
    const [[ax, az], [bx, bz]] = [edge[i - 1], edge[i]];
    return [x, az + ((bz - az) * (x - ax)) / (bx - ax)];
  };
  const middle = (edge[0][0] + edge[edge.length - 1][0]) / 2;
  const meet = (wall: (z: number) => number): number => {
    let x = middle;
    for (let k = 0; k < 40; k++) x = mix(x, wall(at(x)[1]), 0.7);
    return x;
  };
  const [x0, x1] = [meet(c.west), meet(c.east)];
  return (t) => at(mix(x0, x1, t));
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
  /** Middle of a pier between the walls, where there is one. */
  pierX?: number;
  /** Along the edges of the deck: a concrete wall with a pipe on top, or a low curb with dark pickets. */
  edge: 'wall' | 'pickets';
  /** Wire fence on top of the railing, where there are tracks below. */
  fence: boolean;
  /** The railing runs on past the deck, along the bank. */
  carryOn: boolean;
  /** Raised strip down the middle, where the streets do not bring one of their own. */
  median: boolean;
  /** Which part of the walls is drawn, from north to south. */
  walls: [number, number];
  west: 'stone' | 'concrete';
  east: 'stone' | 'concrete';
}

const STYLES: Record<string, Style> = {
  parkway: { depth: 1.0, beams: 12, girders: 'steel', pierX: 321, edge: 'wall', fence: true, carryOn: true, median: true, walls: [2092, 2246], west: 'stone', east: 'concrete' },
  broadway: { depth: 1.15, beams: 12, girders: 'steel', edge: 'wall', fence: false, carryOn: true, median: false, walls: [1690, 1764], west: 'stone', east: 'stone' },
  'revere-street': { depth: 1.1, beams: 9, girders: 'steel', edge: 'wall', fence: true, carryOn: false, median: false, walls: [-50, 208], west: 'concrete', east: 'concrete' },
  'blue-line-cut': { depth: 1.05, beams: 8, girders: 'concrete', edge: 'pickets', fence: false, carryOn: false, median: false, walls: [1030, 1550], west: 'concrete', east: 'concrete' },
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
  for (const id of Object.keys(STYLES)) buildCrossing(crossing(id), STYLES[id], look, parent, roads, collider, ground, edge);
}

function buildCrossing(
  site: Crossing,
  style: Style,
  k: Look,
  parent: THREE.Group,
  roads: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  aerial: THREE.Material,
  edge: (x: number, z: number) => number
): void {
  const own = finerGround(site, roads, edge);
  for (const [geometry, material] of [[own.ground, aerial], [own.gravel, k.gravel]] as [THREE.BufferGeometry | null, THREE.Material][]) {
    if (!geometry) continue;
    const m = new THREE.Mesh(geometry, material);
    m.name = `CrossingGround-${site.id}`;
    m.receiveShadow = true;
    parent.add(m);
  }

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
    for (let z = style.walls[0]; z < style.walls[1]; z += 2) {
      if (site.notch && back < 0 && z + 2 > site.notch[1]) break;
      const [a, b] = [[wall(z), z], [wall(z + 2), z + 2]] as P2[];
      const [ha, hb] = [high(a[0] + back, z), high(b[0] + back, z + 2)];
      const [la, lb] = [low(...a), low(...b)];
      if (Math.abs(ha - la) < 0.2 && Math.abs(hb - lb) < 0.2 && !site.rails) continue;
      const mid: P2 = [(a[0] + b[0]) / 2, z + 1];
      const decked = onDeck(mid[0] - Math.sign(back) * 0.3, mid[1]);
      // Where the ground only dips a little beside the tracks there is no wall, just the edge of the gravel
      const edging = site.rails && Math.max(ha - la, hb - lb) < 0.45;
      // Nothing on top of the wall where the sidewalk of the bridge runs over it
      const clear = !decked && !onDeck(a[0] - Math.sign(back) * 0.3, a[1]) && !onDeck(b[0] - Math.sign(back) * 0.3, b[1]);
      const up = decked ? -0.3 : edging || !clear ? 0 : 0.25;
      const q: V3[] = [[a[0], Math.min(ha, la) - 0.8, a[1]], [b[0], Math.min(hb, lb) - 0.8, b[1]], [b[0], hb + up, b[1]], [a[0], ha + up, a[1]]];
      const face = edging ? k.gravel : m;
      if (back < 0) f.quad(face, q[1], q[0], q[3], q[2]);
      else f.quad(face, q[0], q[1], q[2], q[3]);
      if (edging) continue;
      const atStation = site.id === 'blue-line-cut' && mid[1] > STATION_WALL[0] && mid[1] < STATION_WALL[1];
      if (clear) {
        beam(k.cap, [a[0] + back, ha, a[1]], [b[0] + back, hb, b[1]], 0.5, 0.12, 0.34);
        // The station has railings of its own along its walls
        if (!atStation && Math.max(ha - la, hb - lb) > 1) {
          for (const y of [0.75, 1.2]) beam(k.rail, [a[0] + back, ha, a[1]], [b[0] + back, hb, b[1]], 0.05, y, y + 0.05);
          post(k.rail, [a[0] + back, ha, a[1]], 0.3, 1.25);
          collider.addBarrierSegment(a[0] + back, a[1], b[0] + back, b[1], mix(la, ha, 0.4));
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
      const [n, o] = [north(t), south(t)];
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
    const { pierX } = style;
    const pierAt = (s: number): number => {
      let [a, b] = [0, 1];
      for (let i = 0; i < 24; i++) {
        const t = (a + b) / 2;
        if (at(s, t)[0] < pierX!) a = t;
        else b = t;
      }
      return a;
    };
    for (let i = 0; i < style.beams; i++) {
      const s = mix(0.022, 0.978, i / (style.beams - 1));
      const before = mix(0.022, 0.978, (i - 1) / (style.beams - 1));
      const p = pierX === undefined ? 1 : pierAt(s);
      for (const [t0, t1] of p === 1 ? [[0, 1]] : [[0, p], [p, 1]]) {
        const [a, b] = [on(s, t0), on(s, t1)];
        if (style.girders === 'steel') {
          beam(k.steel, a, b, 0.035, -style.depth + 0.03, -0.27);
          for (const y of [-style.depth, -0.31]) beam(k.steel, a, b, 0.34, y, y + 0.04);
        } else {
          beam(k.concrete, a, b, 0.42, -style.depth + 0.26, -0.27);
          beam(k.concrete, a, b, 0.62, -style.depth, -style.depth + 0.26);
        }
      }
      if (i) for (const t of p === 1 ? [0.02, 0.35, 0.65, 0.98] : [0.02, p / 2, p - 0.02, p + 0.02, (p + 1) / 2, 0.98]) beam(style.girders === 'steel' ? k.steel : k.under, on(s, t), on(before, t), style.girders === 'steel' ? 0.06 : 0.2, -0.85, -0.45);
    }

    // ---- pier: columns under a cap beam, with a low wall between them
    if (pierX !== undefined) {
      const foot = (s: number): V3 => {
        const [x, z] = at(s, pierAt(s));
        return [x, low(x, z), z];
      };
      const seat = (s: number): V3 => on(s, pierAt(s));
      beam(k.concrete, seat(0), seat(1), 1.0, -style.depth - 0.75, -style.depth);
      beam(k.concrete, foot(0), foot(1), 0.75, -0.5, 1.05);
      for (let i = 0; i < 6; i++) {
        const s = mix(0.05, 0.95, i / 5);
        const [a, b] = [foot(s), seat(s)];
        beam(k.concrete, [a[0] - 0.4, a[1], a[2]], [a[0] + 0.4, a[1], a[2]], 0.8, -0.5, b[1] - a[1] - style.depth - 0.7);
      }
      const [f0, f1] = [foot(0), foot(1)];
      collider.addBarrierSegment(f0[0], f0[2], f1[0], f1[2], undefined, f0[1] + 2);
    }

    // ---- railings along both edges
    for (const [side, line] of [[0, deck.north], [1, deck.south]] as [number, P2[]][]) {
      const pts: { p: V3; over: boolean; tracks: boolean }[] = [];
      const add = (x: number, z: number, over: boolean): void => void pts.push({ p: [x, high(x, z), z], over, tracks: over && style.fence && (pierX === undefined || x < pierX + 0.1) });
      const [w, e] = [at(side, 0), at(side, 1)];
      if (style.carryOn) for (const [x, z] of line.filter(([x]) => x < w[0] - 1).slice(-2)) add(x, z, false);
      const p = pierX === undefined ? 0.5 : pierAt(side);
      const ts = [...Array.from({ length: 7 }, (_, i) => (p * i) / 6), ...Array.from({ length: 6 }, (_, i) => mix(p, 1, (i + 1) / 6))];
      const gate = stairGate(deck.street, side);
      const share = (x: number): number => (x - w[0]) / (e[0] - w[0]);
      if (gate) ts.push(share(gate[0]), share(gate[1]));
      for (const t of ts.sort((a, b) => a - b)) add(...at(side, t), true);
      if (style.carryOn) for (const [x, z] of line.filter(([x]) => x > e[0] + 1).slice(0, 2)) add(x, z, false);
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
