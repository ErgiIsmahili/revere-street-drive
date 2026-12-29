/**
 * Beachmont station and the bridge that carries the Blue Line over Winthrop Avenue.
 *
 * Built from freely licensed photos on Wikimedia Commons (2012 to 2019, for reference only): stone walls with bands of
 * glass block, big blue columns, sloped metal roofs, rust-red wire trusses, and an entrance hall under the tracks.
 * The clock tower is left out because it was taken down by the end of 2019. Room sizes, stairs and the walls along the
 * ramps are typical, not measured. Heights inside this file are measured from the top of the track bed.
 */
import * as THREE from 'three';
import { snowHold } from './groundCover';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';

export const PLATFORM = 1.02;
/** Half the length of the platforms, and how far they reach from the middle of the tracks. */
export const HALF_LENGTH = 39;
const INNER = 3.52;
const OUTER = 8.6;
/** Stairs from the hall: from the inner rail out to the wall, between these points along the platform. */
const STAIR = { x: 6.2, top: 1, foot: 13 };
const HALL = { back: -6, doors: 23 };
/** Half the width of the track bed on the bridge and the ramps. */
const BED = 4.75;

export interface RaisedTrack {
  /** Middle of the station along the line, and where the line leaves the ground and comes back to it. */
  middle: number;
  from: number;
  to: number;
  /** Middle of the tracks at a distance along the line, with the direction north. */
  at: (s: number) => { x: number; z: number; tx: number; tz: number };
  /** Height of the track bed above sea level. */
  bed: (s: number) => number;
  ground: (x: number, z: number) => number;
}

export interface StationFrame {
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** Height of the track bed above sea level. */
  y: number;
}

type V3 = [number, number, number];

export function grid(size: number, cols: number, rows: number, base: [number, number, number], joint: string, spread: number, line = 2): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = joint;
  g.fillRect(0, 0, size, size);
  let seed = 7;
  const [w, h] = [size / cols, size / rows];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    seed = (seed * 16807) % 2147483647;
    const d = Math.floor((seed / 2147483647 - 0.5) * 2 * spread);
    g.fillStyle = `rgb(${base[0] + d},${base[1] + d},${base[2] + d})`;
    g.fillRect(i * w + line / 2, j * h + line / 2, w - line, h - line);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function lettering(lines: [string, number, string][], bg: string, w: number, h: number, edge?: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  if (edge) {
    g.strokeStyle = edge;
    g.lineWidth = 6;
    g.strokeRect(7, 7, w - 14, h - 14);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach(([text, size, color], i) => {
    g.fillStyle = color;
    g.font = `700 ${size}px Helvetica, Arial, sans-serif`;
    g.fillText(text, w / 2, (h * (i + 0.5)) / lines.length + 3, w * 0.9);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Collects flat faces by material, with the picture on them laid out in meters. */
export class Faces {
  private sets = new Map<THREE.Material, { pos: number[]; nor: number[]; uv: number[]; idx: number[] }>();

  /** Corners run counterclockwise as seen from the side that shows. */
  public quad(m: THREE.Material, a: V3, b: V3, c: V3, d: V3, whole = false): void {
    let s = this.sets.get(m);
    if (!s) this.sets.set(m, (s = { pos: [], nor: [], uv: [], idx: [] }));
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...n) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const tile = (m.userData.tile as number | undefined) ?? 2;
    const base = s.pos.length / 3;
    for (const p of [a, b, c, d]) {
      s.pos.push(...p);
      s.nor.push(...n);
      if (!whole) {
        // Walls: along the wall and up. Floors: the two flat directions.
        const flat = Math.abs(n[1]) > 0.7;
        s.uv.push((flat ? p[0] : Math.abs(n[0]) > Math.abs(n[2]) ? p[2] : p[0]) / tile, (flat ? p[2] : p[1]) / tile);
      }
    }
    if (whole) s.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    s.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  public box(m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
    if (x0 > x1) [x0, x1] = [x1, x0];
    this.quad(m, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    this.quad(m, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    this.quad(m, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    this.quad(m, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    this.quad(m, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    this.quad(m, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }

  public finish(parent: THREE.Object3D, shadow = true): void {
    for (const [m, s] of this.sets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(s.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2));
      g.setIndex(s.idx);
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = shadow && !(m as THREE.MeshBasicMaterial).isMeshBasicMaterial;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
}

export function tiled(map: THREE.Texture, tile: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, roughness, ...extra });
  m.userData.tile = tile;
  return m;
}

export const plain = (color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** Surfaces lit by the station's own lamps. */
const lit: [THREE.MeshStandardMaterial, number][] = [];
export function indoors(m: THREE.MeshStandardMaterial, share = 1): THREE.MeshStandardMaterial {
  if (m.map) m.emissiveMap = m.map;
  m.emissive.copy(m.map ? new THREE.Color(0xfff0d8) : m.color);
  m.emissiveIntensity = 0;
  lit.push([m, share]);
  return snowHold(m, 0);
}

/** 0 by day, up to 1 at night. */
export function setStationLamps(night: number): void {
  for (const [m, share] of lit) m.emissiveIntensity = night * share * 0.34;
}

function materials() {
  return {
    slate: tiled(grid(256, 3, 2, [104, 104, 104], '#56585a', 12), 3.6, 0.7),
    graniteIn: indoors(tiled(grid(256, 2, 2, [176, 170, 164], '#8d8984', 7), 2.4, 0.72)),
    granite: tiled(grid(256, 2, 2, [176, 170, 164], '#8d8984', 7), 2.4, 0.72),
    glassBlock: indoors(tiled(grid(256, 8, 8, [168, 190, 186], '#4a585a', 20, 5), 1.6, 0.22, { metalness: 0.15 }), 0.8),
    seam: tiled(grid(128, 4, 1, [140, 148, 156], '#a3adb6', 3, 3), 1.8, 0.42, { metalness: 0.45 }),
    clad: tiled(grid(128, 6, 1, [172, 176, 180], '#8f979e', 3, 2), 2.4, 0.45, { metalness: 0.4 }),
    tile: indoors(tiled(grid(256, 6, 6, [188, 184, 174], '#8b8880', 9), 2.4, 0.55)),
    concrete: tiled(grid(256, 1, 2, [158, 154, 147], '#7f7c76', 5, 3), 3.0, 0.92),
    floor: indoors(plain(0x5c6165, 0.8)),
    yellow: plain(0xf0b81a, 0.65),
    blue: indoors(plain(0x0f4fb8, 0.22, 0.1)),
    steel: indoors(plain(0xaab0b5, 0.35, 0.6), 0.5),
    beam: indoors(plain(0x9fa6a9, 0.6, 0.2), 0.5),
    paving: tiled(grid(256, 6, 6, [188, 184, 174], '#8b8880', 9), 2.4, 0.55),
    dark: plain(0x33383c, 0.8),
    ceiling: new THREE.MeshStandardMaterial({ color: 0x7d8286, roughness: 0.85, emissive: 0x5c6063, emissiveIntensity: 0.22 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff6e2, toneMapped: false }),
    girder: plain(0x9fa6a8, 0.6, 0.2),
    rust: plain(0x9a4a38, 0.75, 0.1),
    wood: plain(0x8b5a2b, 0.72),
    glass: new THREE.MeshStandardMaterial({ color: 0xbfd6dc, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    toTrains: new THREE.MeshBasicMaterial({ map: lettering([['BEACHMONT', 54, '#ffffff'], ['TO TRAINS', 40, '#1c2a3a']], '#7f9cc4', 512, 128), toneMapped: false }),
    wallName: new THREE.MeshBasicMaterial({ map: lettering([['BEACHMONT', 60, '#ffffff']], '#1b3f7d', 512, 80), toneMapped: false }),
    welcome: new THREE.MeshStandardMaterial({ map: lettering([['Welcome to', 46, '#f0d9a0'], ['BEACHMONT', 66, '#f0d9a0'], ['REVERE', 38, '#ffffff']], '#2c5a96', 512, 288, '#e8e2cf'), roughness: 0.6 }),
  };
}
type Look = ReturnType<typeof materials>;
let look: Look | null = null;

export function tube(g: THREE.Object3D, m: THREE.Material, a: V3, b: V3, r: number, sides = 8): void {
  const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, p.distanceTo(q), sides), m);
  mesh.position.copy(p).add(q).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
  mesh.castShadow = true;
  g.add(mesh);
}

/** Station building in its own frame: x to the west, z north along the tracks, y from the track bed. */
export function buildBeachmontStation(
  parent: THREE.Object3D,
  st: StationFrame,
  ground: (x: number, z: number) => number,
  roads: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  signs: { name: THREE.Material; outbound: THREE.Material; inbound: THREE.Material; light: THREE.Material }
): void {
  const k = (look ??= materials());
  const g = new THREE.Group();
  g.position.set(st.x, st.y, st.z);
  g.rotation.y = Math.atan2(st.tx, st.tz);
  const world = (x: number, z: number): [number, number] => [st.x + x * st.tz + z * st.tx, st.z - x * st.tx + z * st.tz];
  const low = (x: number, z: number): number => ground(...world(x, z)) - st.y;
  const f = new Faces();
  const P = PLATFORM;
  const L = HALF_LENGTH;
  const deep = -9;

  /** Solid line on the ground plan. `lo` and `hi` are heights from the track bed between which it stops people. */
  const block = (x0: number, z0: number, x1: number, z1: number, lo?: number, hi?: number): void => {
    const [a, b] = [world(x0, z0), world(x1, z1)];
    collider.addBarrierSegment(a[0], a[1], b[0], b[1], lo === undefined ? undefined : st.y + lo, hi === undefined ? undefined : st.y + hi);
  };

  for (const q of [-1, 1]) {
    const box = (m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => f.box(m, q * x0, q * x1, y0, y1, z0, z1);
    /** Upright sheet facing the outside of the station, or the tracks when `inward`. */
    const sheet = (m: THREE.Material, x: number, y0: number, y1: number, z0: number, z1: number, inward = false, whole = false): void => {
      const [a, b] = (q > 0) !== inward ? [z1, z0] : [z0, z1];
      f.quad(m, [q * x, y0, a], [q * x, y0, b], [q * x, y1, b], [q * x, y1, a], whole);
    };

    // ---- platform, with a hole for the stairs
    box(k.floor, INNER, STAIR.x, P - 0.4, P, -L, L);
    box(k.floor, STAIR.x, OUTER, P - 0.4, P, -L, STAIR.top);
    box(k.floor, STAIR.x, OUTER, P - 0.4, P, STAIR.foot, L);
    box(k.concrete, INNER + 0.12, INNER + 0.34, -0.9, P - 0.4, -L, L);
    box(k.yellow, INNER, INNER + 0.6, P, P + 0.02, -L, L);

    // ---- outer wall: slate, granite, glass block, then the eave
    const wall = (z0: number, z1: number, pier = false): void => {
      const [x, inner] = [OUTER + 0.1, OUTER - 0.12];
      sheet(k.slate, x, deep, pier ? P + 2.7 : -2.1, z0, z1);
      if (!pier) {
        sheet(k.granite, x, -2.1, P + 0.8, z0, z1);
        sheet(k.glassBlock, x - 0.04, P + 0.8, P + 2.6, z0, z1);
        sheet(k.steel, x, P + 2.6, P + 2.75, z0, z1);
        for (let z = z0; z <= z1 + 0.01; z += 3.1) f.box(k.dark, q * (x - 0.08), q * (x + 0.05), P + 0.8, P + 2.6, z - 0.05, z + 0.05);
        sheet(k.glassBlock, inner, P + 0.8, P + 2.6, z0, z1, true);
      } else sheet(k.graniteIn, inner, P + 0.8, P + 2.75, z0, z1, true);
      sheet(k.graniteIn, inner, deep, P + 0.8, z0, z1, true);
      f.quad(k.wallName, ...((): [V3, V3, V3, V3] => {
        const m = (z0 + z1) / 2;
        const [a, b] = q > 0 ? [m - 1.6, m + 1.6] : [m + 1.6, m - 1.6];
        const e = q * (inner - 0.02);
        return [[e, P + 0.3, a], [e, P + 0.3, b], [e, P + 0.7, b], [e, P + 0.7, a]];
      })(), true);
    };
    wall(-L, -20);
    wall(-20, -15.4, true);
    wall(-15.4, 3);
    wall(3, 7, true);
    wall(7, HALL.doors);
    // Glass block windows low on the wall beside the hall
    sheet(k.glassBlock, OUTER + 0.13, -5.1, -2.2, 12, 21.5);
    for (let z = 12; z <= 21.6; z += 1.9) f.box(k.dark, q * (OUTER + 0.1), q * (OUTER + 0.17), -5.1, -2.2, z - 0.05, z + 0.05);

    // ---- metal roof falling away from the tracks
    const [eave, ridge] = [P + 2.75, P + 3.95];
    const [ex, rx] = [OUTER + 0.55, INNER - 0.25];
    const roof = (m: THREE.Material, dy: number, flip: boolean): void => {
      const c: V3[] = [[q * ex, eave + dy, -L - 0.3], [q * ex, eave + dy, HALL.doors + 0.3], [q * rx, ridge + dy, HALL.doors + 0.3], [q * rx, ridge + dy, -L - 0.3]];
      if ((q > 0) !== flip) c.reverse();
      f.quad(m, c[0], c[1], c[2], c[3]);
    };
    roof(k.seam, 0.16, false);
    roof(k.ceiling, -0.06, true);
    box(k.steel, rx - 0.06, rx + 0.08, ridge - 0.32, ridge + 0.2, -L - 0.3, HALL.doors + 0.3);
    box(k.steel, ex - 0.06, ex + 0.06, eave - 0.1, eave + 0.18, -L - 0.3, HALL.doors + 0.3);
    for (const z of [-L - 0.3, HALL.doors + 0.3]) {
      const c: V3[] = [[q * rx, ridge - 0.3, z], [q * ex, eave - 0.1, z], [q * ex, eave + 0.17, z], [q * rx, ridge + 0.17, z]];
      if ((q > 0) === z < 0) c.reverse();
      f.quad(k.steel, c[0], c[1], c[2], c[3]);
    }
    for (let z = -L + 6; z < HALL.doors - 2; z += 7) box(k.lamp, 5.6, 5.75, P + 3.12, P + 3.2, z - 1.2, z + 1.2);

    // ---- open end of the platform, over the entrance
    const screen = (x0: number, z0: number, x1: number, z1: number): void => {
      const thin = 0.07;
      const [ax, bx] = [Math.min(x0, x1) - thin, Math.max(x0, x1) + thin];
      const [az, bz] = [z0 - thin, z1 + thin];
      box(k.granite, ax, bx, P - 0.4, P + 0.75, az, bz);
      box(k.glassBlock, ax + 0.02, bx - 0.02, P + 0.75, P + 2.4, az + 0.02, bz - 0.02);
      box(k.steel, ax - 0.03, bx + 0.03, P + 2.4, P + 2.5, az - 0.03, bz + 0.03);
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.9));
      for (let i = 0; i <= n; i++) {
        const [px, pz] = [x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n];
        box(k.steel, px - 0.1, px + 0.1, P + 0.75, P + 2.4, pz - 0.1, pz + 0.1);
      }
    };
    screen(OUTER, HALL.doors + 0.2, OUTER, L);
    screen(INNER + 0.5, L, OUTER, L);

    // ---- columns
    const column = (x: number, z: number, y0: number, y1: number, r: number, steelTo = 0): void => {
      const put = (m: THREE.Material, a: number, b: number, rr: number): void => {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, b - a, 18), m);
        c.position.set(q * x, (a + b) / 2, z);
        c.castShadow = true;
        g.add(c);
      };
      put(k.concrete, y0 - 0.3, y0 + 0.22, r + 0.09);
      if (steelTo) put(k.steel, y0, y0 + steelTo, r + 0.01);
      put(k.blue, y0 + steelTo, y1, r);
    };
    for (let z = -L + 4; z < HALL.doors; z += 7.6) column(5.35, z, P, P + 3.5, 0.38);
    for (const z of [27, 34.5]) {
      column(OUTER - 0.55, z, P, P + 4.2, 0.13);
      box(signs.light, OUTER - 1.0, OUTER - 0.1, P + 4.2, P + 4.32, z - 0.2, z + 0.2);
    }
    for (const z of [3.5, 12, 19.5, 28, 36]) column(4.55, z, low(q * 4.55, z), -0.9, 0.46, 1.5);

    // ---- stairs from the hall
    const foot = low(q * 7.3, STAIR.foot);
    const n = Math.round((P - foot) / 0.18);
    const run = (STAIR.foot - STAIR.top) / n;
    for (let i = 0; i < n; i++) {
      const y = foot + ((i + 1) * (P - foot)) / n;
      const z = STAIR.foot - (i + 1) * run;
      const [x0, x1] = q > 0 ? [STAIR.x + 0.08, OUTER - 0.12] : [-OUTER + 0.12, -STAIR.x - 0.08];
      f.quad(k.graniteIn, [x0, y - 0.19, z + run], [x1, y - 0.19, z + run], [x1, y, z + run], [x0, y, z + run]);
      f.quad(k.floor, [x0, y, z + run], [x1, y, z + run], [x1, y, z], [x0, y, z]);
      f.quad(k.yellow, [x0, y + 0.005, z + run], [x1, y + 0.005, z + run], [x1, y + 0.005, z + run - 0.05], [x0, y + 0.005, z + run - 0.05]);
      sheet(k.graniteIn, STAIR.x + 0.08, foot - 0.6, y, z, z + run, true);
    }
    // End of the block under the stairs, and rails beside the stairs and around the hole
    f.quad(k.granite, ...((): [V3, V3, V3, V3] => {
      const [x0, x1] = [Math.max(q * STAIR.x, q * OUTER), Math.min(q * STAIR.x, q * OUTER)];
      return [[x0, deep, STAIR.top], [x1, deep, STAIR.top], [x1, P - 0.4, STAIR.top], [x0, P - 0.4, STAIR.top]];
    })());
    for (const x of [STAIR.x + 0.16, OUTER - 0.24]) tube(g, k.steel, [q * x, foot + 0.95, STAIR.foot], [q * x, P + 0.95, STAIR.top], 0.035);
    const hole: [number, number, number, number][] = [[STAIR.x, STAIR.top, STAIR.x, STAIR.foot], [STAIR.x, STAIR.foot, OUTER, STAIR.foot]];
    for (const [x0, z0, x1, z1] of hole) {
      f.quad(k.glass, [q * x0, P, z0], [q * x1, P, z1], [q * x1, P + 1.0, z1], [q * x0, P + 1.0, z0]);
      tube(g, k.steel, [q * x0, P + 1.05, z0], [q * x1, P + 1.05, z1], 0.04);
      block(q * x0, z0, q * x1, z1, x0 === x1 ? undefined : -0.5);
    }
    block(q * STAIR.x, STAIR.top, q * OUTER, STAIR.top, undefined, -0.8);

    // ---- elevator shaft on the outside
    const [ez0, ez1, ex1] = [14.6, 18.2, OUTER + 2.1];
    const wide: [number, number] = q > 0 ? [OUTER, ex1] : [-ex1, -OUTER];
    f.box(k.slate, wide[0], wide[1], deep, P + 0.8, ez0, ez1);
    f.box(k.clad, wide[0], wide[1], P + 0.8, P + 4.9, ez0, ez1);
    const cap: V3[] = [[q * OUTER, P + 5.7, ez0 - 0.15], [q * (ex1 + 0.15), P + 4.9, ez0 - 0.15], [q * (ex1 + 0.15), P + 4.9, ez1 + 0.15], [q * OUTER, P + 5.7, ez1 + 0.15]];
    if (q > 0) cap.reverse();
    f.quad(k.seam, cap[0], cap[1], cap[2], cap[3]);
    f.box(k.clad, Math.min(q * OUTER, q * (OUTER + 0.1)), Math.max(q * OUTER, q * (OUTER + 0.1)), P + 4.9, P + 5.68, ez0, ez1);
    for (const y of [P, low(q * OUTER, 16.4)]) sheet(k.steel, OUTER - 0.14, y, y + 2.15, 15.4, 17.4, true);
    block(q * OUTER, ez0, q * ex1, ez0);
    block(q * ex1, ez0, q * ex1, ez1);
    block(q * ex1, ez1, q * OUTER, ez1);

    // ---- benches and hanging signs
    for (const z of [-29, -10]) {
      box(k.wood, OUTER - 1.0, OUTER - 0.45, P + 0.42, P + 0.5, z - 1.4, z + 1.4);
      for (const s of [-1.1, 1.1]) box(k.dark, OUTER - 0.95, OUTER - 0.5, P, P + 0.42, z + s - 0.06, z + s + 0.06);
    }
    const hang = (m: THREE.Material, z: number, w: number, h: number): void => {
      for (const s of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
        p.position.set(q * 5.35, P + 2.7, z + s * 0.05);
        p.rotation.y = s > 0 ? 0 : Math.PI;
        g.add(p);
      }
    };
    hang(q > 0 ? signs.inbound : signs.outbound, 16, 2.8, 0.7);
    hang(signs.name, -24, 2.8, 0.62);
    hang(signs.name, -3, 2.8, 0.62);

    // ---- south end, and what stops people
    f.quad(k.granite, ...((): [V3, V3, V3, V3] => {
      const [x0, x1] = [Math.max(q * INNER, q * (OUTER + 0.1)), Math.min(q * INNER, q * (OUTER + 0.1))];
      return [[x0, deep, -L], [x1, deep, -L], [x1, P + 3.1, -L], [x0, P + 3.1, -L]];
    })());
    f.quad(k.granite, ...((): [V3, V3, V3, V3] => {
      const [x0, x1] = [Math.min(q * INNER, q * (OUTER + 0.1)), Math.max(q * INNER, q * (OUTER + 0.1))];
      return [[x0, P, -L + 0.05], [x1, P, -L + 0.05], [x1, P + 3.1, -L + 0.05], [x0, P + 3.1, -L + 0.05]];
    })());
    block(q * OUTER, -L, q * OUTER, HALL.doors);
    block(q * INNER, -L, q * OUTER, -L);
    block(q * OUTER, HALL.doors, q * OUTER, L, -0.5);
    block(q * (INNER + 0.5), L, q * OUTER, L, -0.5);
    block(q * 3.3, HALL.doors, q * OUTER, HALL.doors, undefined, -0.8);
  }

  // ---- track bed over the hall, with beams and lights under it
  f.box(k.ceiling, -INNER - 0.2, INNER + 0.2, -0.9, 0.01, HALL.back, L);
  for (const q of [-1, 1]) f.box(k.ceiling, q * (INNER + 0.3), q * (STAIR.x - 0.02), P - 0.46, P - 0.4, HALL.back, L);
  for (let z = HALL.back + 1; z < L; z += 2.2) {
    // Kept clear of the stairs
    const x = z > STAIR.top - 0.5 && z < STAIR.foot + 0.5 ? STAIR.x : OUTER - 0.2;
    f.box(k.beam, -x, x, -1.12, -0.9, z - 0.09, z + 0.09);
  }
  for (let z = HALL.back + 2.1; z < L - 1; z += 4.4) for (const x of [-2.4, 2.4]) f.box(k.lamp, x - 0.09, x + 0.09, -1.24, -1.14, z - 0.8, z + 0.8);
  f.box(k.girder, -OUTER, OUTER, -1.3, P - 0.4, L - 0.02, L + 0.18);
  f.quad(k.slate, [-OUTER, deep, -L - 0.02], [-OUTER, 0, -L - 0.02], [OUTER, 0, -L - 0.02], [OUTER, deep, -L - 0.02]);

  // ---- hall: tiled floor laid on the ground, tiled back wall, glass front with two open doors
  const wide = (OUTER * 2 - 0.2) / 8;
  const p = (a: number, b: number): V3 => [a, low(a, b) + 0.05, b];
  /** Where the paving meets the curb, which runs past at an angle. */
  const edge = (x: number): number => {
    let e = L;
    while (e < L + 12 && roads.minCurbClearance(...world(x, e)) > 0.3) e += 0.1;
    return e;
  };
  for (let i = 0; i < 8; i++) {
    const [x0, x1] = [-OUTER + 0.1 + i * wide, -OUTER + 0.1 + (i + 1) * wide];
    for (let v = HALL.back; v < L; v += 3) f.quad(k.tile, p(x0, v + 3), p(x1, v + 3), p(x1, v), p(x0, v));
    f.quad(k.paving, p(x0, edge(x0)), p(x1, edge(x1)), p(x1, L), p(x0, L));
  }
  f.quad(k.graniteIn, [-OUTER, deep, HALL.back], [OUTER, deep, HALL.back], [OUTER, P - 0.4, HALL.back], [-OUTER, P - 0.4, HALL.back]);
  f.quad(k.wallName, [-3, -3.6, HALL.back + 0.03], [3, -3.6, HALL.back + 0.03], [3, -2.7, HALL.back + 0.03], [-3, -2.7, HALL.back + 0.03], true);
  const z = HALL.doors;
  const lintel = low(0, z) + 2.5;
  for (const x of [-OUTER, -6.7, -5.0, -3.3, -1.2, 1.2, 3.3, 5.0, 6.7, OUTER]) f.box(k.steel, x - 0.05, x + 0.05, deep, -0.9, z - 0.05, z + 0.05);
  f.box(k.steel, -OUTER, OUTER, lintel, lintel + 0.09, z - 0.05, z + 0.05);
  f.quad(k.glass, [-OUTER, lintel, z], [OUTER, lintel, z], [OUTER, -0.9, z], [-OUTER, -0.9, z]);
  for (const [x0, x1] of [[-OUTER, -3.3], [-1.2, 1.2], [3.3, OUTER]]) f.quad(k.glass, [x0, deep, z], [x1, deep, z], [x1, lintel, z], [x0, lintel, z]);
  for (const q of [-1, 1]) {
    const y = low(q * 2.2, z);
    f.box(k.steel, q * 2.25 - 1.05, q * 2.25 + 1.05, lintel + 0.1, lintel + 0.62, z + 0.02, z + 0.08);
    f.quad(k.toTrains, [q * 2.25 - 1.02, lintel + 0.12, z + 0.09], [q * 2.25 + 1.02, lintel + 0.12, z + 0.09], [q * 2.25 + 1.02, lintel + 0.6, z + 0.09], [q * 2.25 - 1.02, lintel + 0.6, z + 0.09], true);
    for (const x of [1.25, 3.25]) {
      f.quad(k.glass, [q * x, y + 0.1, z], [q * x, y + 0.1, z + 0.95], [q * x, y + 2.3, z + 0.95], [q * x, y + 2.3, z]);
      f.box(k.steel, q * x - 0.03, q * x + 0.03, y + 0.05, y + 2.35, z + 0.9, z + 0.98);
    }
  }
  block(-1.2, z, 1.2, z, undefined, -0.8);
  block(-OUTER, HALL.back, OUTER, HALL.back, undefined, -0.8);

  // Station name over the entrance, facing Winthrop Avenue
  const name = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 1.1), signs.name);
  name.position.set(0, -1.95, L - 0.5);
  g.add(name);
  f.box(k.steel, -2.56, 2.56, -2.54, -1.36, L - 0.6, L - 0.52);
  for (const x of [-2, 2]) f.box(k.steel, x - 0.03, x + 0.03, -1.4, -1.1, L - 0.59, L - 0.53);

  // ---- rust-red trusses that hold the wires
  for (const t of [-31, -11, 9, 21]) {
    const [y, top] = [5.8, 8.1];
    const reach = INNER + 0.2;
    tube(g, k.rust, [-reach, y, t], [reach, y, t], 0.12);
    tube(g, k.rust, [-reach, y, t], [0, top, t], 0.12);
    tube(g, k.rust, [reach, y, t], [0, top, t], 0.12);
    tube(g, k.rust, [0, 5.5, t], [0, top + 0.1, t], 0.11);
    for (const q of [-1, 1]) tube(g, k.rust, [q * reach, P + 3.8, t], [q * reach, y, t], 0.12);
  }

  f.finish(g);
  parent.add(g);
}

/** Height of the floor for someone at this spot of the station, or null when they are on the ground below. */
export function beachmontFloor(st: StationFrame, ground: (x: number, z: number) => number, x: number, z: number, from: number): number | null {
  const [dx, dz] = [x - st.x, z - st.z];
  const along = dx * st.tx + dz * st.tz;
  const side = Math.abs(dx * st.tz - dz * st.tx);
  if (side > OUTER + 0.3 || Math.abs(along) > HALF_LENGTH + 0.2) return null;
  const top = st.y + PLATFORM;
  if (side >= STAIR.x && along >= STAIR.top && along <= STAIR.foot) {
    const q = Math.sign(dx * st.tz - dz * st.tx);
    const foot = ground(st.x + q * 7.3 * st.tz + STAIR.foot * st.tx, st.z - q * 7.3 * st.tx + STAIR.foot * st.tz);
    return foot + ((top - foot) * (STAIR.foot - along)) / (STAIR.foot - STAIR.top);
  }
  if (side >= INNER - 0.1 && from > top - 1.4) return top;
  return null;
}

/** Walls along the ramps, and the bridge itself. */
export function buildRaisedLine(parent: THREE.Object3D, line: RaisedTrack, roads: RoadClearanceGrid, collider: SpatialColliderGrid): void {
  const k = (look ??= materials());
  const side = (s: number, x: number): [number, number] => {
    const p = line.at(s);
    return [p.x - p.tz * x, p.z + p.tx * x];
  };
  // The bridge runs from the end of the platforms to the first wall beyond the far sidewalk
  const start = line.middle + HALF_LENGTH + 0.2;
  let end = start + 4;
  while (end < start + 45 && Math.min(...[-BED, 0, BED].map((x) => roads.minCurbClearance(...side(end, x)))) < 2.7) end += 0.5;
  // Look past a gap between the platform and the near curb
  for (let s = end; s < start + 40; s += 0.5) if (Math.min(...[-BED, 0, BED].map((x) => roads.minCurbClearance(...side(s, x)))) < 2.7) end = s + 0.5;

  const wallTop = 0.32;
  const run = (s0: number, s1: number): void => {
    for (let a = s0; a < s1 - 0.01; a += 60) {
      const f = new Faces();
      const b = Math.min(s1, a + 60);
      const n = Math.max(1, Math.ceil((b - a) / 5));
      for (let i = 0; i < n; i++) {
        const [u, v] = [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n];
        for (const q of [-1, 1]) {
          const [p0, p1] = [side(u, q * BED), side(v, q * BED)];
          const [i0, i1] = [side(u, q * (BED - 0.35)), side(v, q * (BED - 0.35))];
          const [t0, t1] = [line.bed(u) + wallTop, line.bed(v) + wallTop];
          const [g0, g1] = [line.ground(...p0) - 0.5, line.ground(...p1) - 0.5];
          if (line.bed(u) - g0 < 0.8 && line.bed(v) - g1 < 0.8) continue;
          const face = (c: V3[]): void => {
            if (q < 0) c.reverse();
            f.quad(k.concrete, c[0], c[1], c[2], c[3]);
          };
          face([[p0[0], g0, p0[1]], [p1[0], g1, p1[1]], [p1[0], t1, p1[1]], [p0[0], t0, p0[1]]] as V3[]);
          face([[i0[0], t0, i0[1]], [p0[0], t0, p0[1]], [p1[0], t1, p1[1]], [i1[0], t1, i1[1]]] as V3[]);
          face([[i0[0], t0 - 0.5, i0[1]], [i0[0], t0, i0[1]], [i1[0], t1, i1[1]], [i1[0], t1 - 0.5, i1[1]]] as V3[]);
          collider.addBarrierSegment(p0[0], p0[1], p1[0], p1[1], undefined, Math.min(line.bed(u), line.bed(v)) - 0.4);
        }
      }
      f.finish(parent);
    }
    // Close the ends, so nothing drives into the space under the tracks
    for (const s of [s0, s1]) {
      const [a, b] = [side(s, -BED), side(s, BED)];
      const [y, lo] = [line.bed(s) + 0.05, Math.min(line.ground(...a), line.ground(...b)) - 0.5];
      const f = new Faces();
      const c: V3[] = [[a[0], lo, a[1]], [b[0], lo, b[1]], [b[0], y, b[1]], [a[0], y, a[1]]];
      f.quad(k.concrete, c[0], c[1], c[2], c[3]);
      f.quad(k.concrete, c[1], c[0], c[3], c[2]);
      f.finish(parent);
      collider.addBarrierSegment(a[0], a[1], b[0], b[1], undefined, line.bed(s) - 0.4);
    }
  };
  /** First place, walking away from the station, where the bed is back within half a meter of the ground. */
  const down = (from: number, step: number): number => {
    let s = from;
    while (s > line.from && s < line.to) {
      const p = line.at(s);
      if (line.bed(s) - line.ground(p.x, p.z) < 0.45) break;
      s += step;
    }
    return s;
  };
  const south = down(line.middle - HALF_LENGTH, -2);
  const north = down(end + 1, 2);
  run(south, line.middle - HALF_LENGTH);
  run(end, north);

  // ---- bridge: steel sides, a dark floor and cross beams
  const f = new Faces();
  const n = Math.ceil((end - start) / 2.4);
  const at = (s: number, x: number, y: number): V3 => {
    const [px, pz] = side(s, x);
    return [px, line.bed(s) + y, pz];
  };
  const bar = (m: THREE.Material, s0: number, s1: number, x0: number, x1: number, y0: number, y1: number): void => {
    const c = (s: number): V3[] => [at(s, x0, y0), at(s, x1, y0), at(s, x1, y1), at(s, x0, y1)];
    const [a, b] = [c(s0), c(s1)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      f.quad(m, b[i], b[j], a[j], a[i]);
    }
    f.quad(m, a[0], a[1], a[2], a[3]);
    f.quad(m, b[3], b[2], b[1], b[0]);
  };
  for (let i = 0; i < n; i++) {
    const [u, v] = [start + ((end - start) * i) / n, start + ((end - start) * (i + 1)) / n];
    bar(k.dark, u, v, -BED + 0.1, BED - 0.1, -0.75, 0.02);
    bar(k.girder, u - 0.1, u + 0.1, -BED + 0.1, BED - 0.1, -1.05, -0.7);
    for (const q of [-1, 1]) {
      const [x0, x1] = q > 0 ? [BED, BED + 0.16] : [-BED - 0.16, -BED];
      bar(k.girder, u, v, x0, x1, -1.15, 1.05);
      const [r0, r1] = q > 0 ? [BED + 0.16, BED + 0.3] : [-BED - 0.3, -BED - 0.16];
      bar(k.girder, u - 0.05, u + 0.05, r0, r1, -1.1, 1.0);
      const [c0, c1] = q > 0 ? [BED - 0.1, BED + 0.34] : [-BED - 0.34, -BED + 0.1];
      bar(k.girder, u, v, c0, c1, 1.05, 1.13);
      bar(k.girder, u, v, c0, c1, -1.23, -1.15);
      const [a, b] = [side(u, q * BED), side(v, q * BED)];
      collider.addBarrierSegment(a[0], a[1], b[0], b[1], line.bed(u) - 0.5);
    }
  }
  f.finish(parent);
}

/** The neighborhood's blue welcome sign, on the traffic island in front of the coffee shop. */
export function buildWelcomeSign(parent: THREE.Object3D, x: number, y: number, z: number, facing: number, collider: SpatialColliderGrid): void {
  const k = (look ??= materials());
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = facing;
  const white = plain(0xf2f1ec, 0.6);
  for (const q of [-0.62, 0.62]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), white);
    post.position.set(q, 0.5, 0);
    g.add(post);
  }
  for (const s of [-1, 1]) {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.85), k.welcome);
    board.position.set(0, 1.15, s * 0.09);
    board.rotation.y = s > 0 ? 0 : Math.PI;
    g.add(board);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.91, 0.16), white);
  back.position.set(0, 1.15, 0);
  back.castShadow = true;
  g.add(back);
  const [rx, rz] = [Math.cos(facing) * 2, -Math.sin(facing) * 2];
  collider.addBarrierSegment(x - rx, z - rz, x + rx, z + rz);
  // Stone planters with red flowers, one on each side
  const pot = plain(0xc9bfa9, 0.85);
  const leaf = plain(0x3f6a34, 0.9);
  const bloom = plain(0xc22f33, 0.8);
  for (const q of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.3, 0.55, 14), pot);
    p.position.set(q * 1.6, 0.28, 0);
    p.castShadow = true;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 7), leaf);
    l.position.set(q * 1.6, 0.66, 0);
    g.add(p, l);
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), bloom);
      b.position.set(q * 1.6 + Math.cos(i * 0.9) * 0.27, 0.86 + (i % 3) * 0.07, Math.sin(i * 0.9) * 0.27);
      g.add(b);
    }
  }
  parent.add(g);
}
