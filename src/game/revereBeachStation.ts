/**
 * Revere Beach station, in the cut between Beach Street and Shirley Avenue.
 *
 * The plan (platforms, lobby bridge, canopies, the path along the top of the wall) follows USGS lidar and aerial
 * photos. The look follows photos of the station seen for reference only: a steel-paneled lobby over the tracks with a
 * quarter-round window, green columns, orange trusses under ribbed metal roofs, a band of colored tiles along the
 * concrete wall, and stairs from the outbound platform up to both streets. Doors, stairs inside, the elevators and all
 * small sizes are typical. Heights are measured from the top of the track bed.
 */
import * as THREE from 'three';
import data from '../data/blueLineCut.json';
import { deckAt } from '../data/crossings';
import { getCrossingHeight } from '../data/elevation';
import { Faces, grid, indoors, lettering, plain, tiled, tube } from './beachmontStation';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';

type V3 = [number, number, number];

const [X0, Z0, TX, TZ] = data.station;
/** Middle of the station and the direction north along its tracks. */
export const REVERE_BEACH = { x: X0, z: Z0, tx: TX, tz: TZ };
export const REVERE_BEACH_LENGTH = 104;
/** Between these the walls of the cut belong to the station, which has its own railings on them. */
export const STATION_WALL: [number, number] = [1231, 1358];

const P = 1.02;
const L = REVERE_BEACH_LENGTH / 2;
const INNER = 3.52;
/** From the middle of the tracks to the wall behind each platform: west (+x), then east (-x). */
const WEST = 8.4;
const EAST = 7.6;
/** The lobby over the tracks. */
const HALL = { west: 8.75, east: -11.3, south: -11.6, north: 10 };
/** Length of the glass link from the lobby to the health center. */
const LINK = 3.5;
/** Stairs from the lobby to the platforms. */
const STAIR = { top: 2.4, foot: 10.9, west: [5.95, 8.2], east: [-7.4, -5.35] } as const;
/** Front doors. */
const DOORS = [-4.2, 1.2] as const;
/** Stairs from the ends of the outbound platform up to the streets. */
const EXIT = { x0: -7.4, x1: -4.4, run: 8.4, landing: 1.5 };

const world = (x: number, z: number): [number, number] => [X0 + x * TZ + z * TX, Z0 - x * TX + z * TZ];
/** The other way around: how far west of the tracks, and how far north along them. */
const local = (x: number, z: number): [number, number] => [(x - X0) * TZ - (z - Z0) * TX, (x - X0) * TX + (z - Z0) * TZ];
const bed = (): number => getCrossingHeight(X0, Z0, true);
/** Ground on top of the banks, from the track bed. */
const street = (x: number, z: number): number => getCrossingHeight(...world(x, z), false) - bed();
let hallFloor = 0;
const floorOfHall = (): number => (hallFloor ||= street(HALL.west + 0.6, (DOORS[0] + DOORS[1]) / 2) + 0.06);

/** Where the deck of the street at each end begins, seen from the stairs: north along the tracks for Beach Street, south for Shirley Avenue. */
const deckEdge: Record<number, number> = {};
function edgeOfDeck(end: 1 | -1): number {
  if (!deckEdge[end]) {
    let z = L;
    while (z < 80 && !deckAt(...world((EXIT.x0 + EXIT.x1) / 2, end * z))) z += 0.05;
    deckEdge[end] = z;
  }
  return deckEdge[end];
}
/** The stairs at one end, by distance from the middle of the station: foot, top and the edge of the street. */
const exitStairs = (end: 1 | -1): { foot: number; top: number; deck: number; high: number } => {
  const deck = edgeOfDeck(end);
  return { foot: deck - EXIT.landing - EXIT.run, top: deck - EXIT.landing, deck, high: street((EXIT.x0 + EXIT.x1) / 2, end * (deck + 0.4)) + 0.2 };
};
/** Gap in the railing of a street's bridge where the stairs from the outbound platform come up, as a range of x. */
export function stairGate(name: string, side: number): [number, number] | null {
  const end = name === 'Beach Street' && side === 1 ? 1 : name === 'Shirley Avenue' && side === 0 ? -1 : 0;
  if (!end) return null;
  const z = end * edgeOfDeck(end);
  const [a, b] = [world(EXIT.x0, z)[0], world(EXIT.x1, z)[0]];
  return [Math.min(a, b), Math.max(a, b)];
}

/** Bands of small tiles in the station's colors. */
function tileBand(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d9d6cc';
  g.fillRect(0, 0, 512, 64);
  const colors = ['#2f6f9f', '#7fb3c8', '#e0b04a', '#c9562f', '#4b8f6b', '#efe9d8', '#1f4e79'];
  let seed = 19;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 64; i++) for (let j = 0; j < 8; j++) {
    g.fillStyle = colors[Math.floor(rnd() * colors.length)];
    g.fillRect(i * 8 + 0.6, j * 8 + 0.6, 6.8, 6.8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Diamond wire mesh, see-through. */
function wire(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#5f6b66';
  g.lineWidth = 3.4;
  for (let i = -128; i <= 128; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 128, 128);
    g.moveTo(i + 128, 0);
    g.lineTo(i, 128);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function materials() {
  const mesh = new THREE.MeshStandardMaterial({ map: wire(), alphaTest: 0.35, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide });
  mesh.userData.tile = 0.8;
  return {
    floor: indoors(tiled(grid(256, 2, 2, [124, 126, 126], '#6d7071', 6), 2.4, 0.86)),
    hall: indoors(tiled(grid(256, 6, 6, [168, 166, 160], '#8b8880', 8), 2.4, 0.5)),
    yellow: indoors(plain(0xf0b81a, 0.65)),
    concrete: tiled(grid(256, 1, 2, [168, 164, 156], '#8a867e', 5, 3), 3.0, 0.92),
    dark: plain(0x3b4043, 0.8),
    base: tiled(grid(256, 8, 4, [72, 76, 80], '#50555a', 7), 1.6, 0.5),
    stone: tiled(grid(256, 3, 4, [126, 118, 106], '#7a7468', 20, 6), 2.6, 0.95),
    band: new THREE.MeshStandardMaterial({ map: tileBand(), roughness: 0.4 }),
    // Brushed steel panels, two to a story
    panel: tiled(grid(256, 2, 3, [186, 190, 192], '#8e9598', 5, 3), 3.0, 0.34, { metalness: 0.55 }),
    inside: indoors(tiled(grid(256, 2, 3, [214, 214, 208], '#b4b4ae', 4, 2), 3.0, 0.7)),
    steel: plain(0xaab0b5, 0.35, 0.6),
    green: indoors(plain(0x2f6b4f, 0.45, 0.15)),
    orange: indoors(plain(0xd2682a, 0.5, 0.1)),
    roof: tiled(grid(128, 5, 1, [150, 156, 158], '#c1c7c9', 3, 4), 1.6, 0.42, { metalness: 0.5 }),
    wood: indoors(tiled(grid(256, 1, 12, [176, 128, 78], '#6b4a2a', 10, 3), 1.5, 0.7), 1.2),
    ceiling: new THREE.MeshStandardMaterial({ color: 0xd8d9d5, roughness: 0.9, emissive: 0x8d8c84, emissiveIntensity: 0.3 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff6e2, toneMapped: false }),
    girder: plain(0x8f9698, 0.6, 0.3),
    white: plain(0xe9e8e3, 0.75),
    glass: new THREE.MeshStandardMaterial({ color: 0xa9cfd2, roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide }),
    paving: tiled(grid(256, 8, 8, [170, 146, 128], '#8f7f70', 12), 1.8, 0.9),
    mesh,
    wallName: new THREE.MeshBasicMaterial({ map: lettering([['REVERE BEACH', 60, '#ffffff']], '#1b3f7d', 640, 80), toneMapped: false }),
    front: new THREE.MeshStandardMaterial({ map: lettering([['REVERE BEACH', 92, '#20282c']], '#c3c8ca', 1024, 128), roughness: 0.35, metalness: 0.35 }),
    exit: new THREE.MeshStandardMaterial({ map: lettering([['REVERE BEACH', 60, '#ffffff']], '#26352f', 640, 80), roughness: 0.6 }),
  };
}

export function buildRevereBeachStation(
  parent: THREE.Object3D,
  roads: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  signs: { name: THREE.Material; outbound: THREE.Material; inbound: THREE.Material; roundel: THREE.Texture; light: THREE.Material }
): void {
  const k = materials();
  const y0 = bed();
  const F = floorOfHall();
  const g = new THREE.Group();
  g.position.set(X0, y0, Z0);
  g.rotation.y = Math.atan2(TX, TZ);
  const f = new Faces();
  /** Solid line on the ground plan. `lo` and `hi` are the heights between which it stops people. */
  const block = (x0: number, z0: number, x1: number, z1: number, lo?: number, hi?: number): void => {
    const [a, b] = [world(x0, z0), world(x1, z1)];
    collider.addBarrierSegment(a[0], a[1], b[0], b[1], lo === undefined ? undefined : y0 + lo, hi === undefined ? undefined : y0 + hi);
  };
  /** Upright sheet along the tracks, facing west (+1) or east (-1). */
  const sheet = (m: THREE.Material, x: number, y0: number, y1: number, z0: number, z1: number, face: number, whole = false): void => {
    const [a, b] = face > 0 ? [z1, z0] : [z0, z1];
    f.quad(m, [x, y0, a], [x, y0, b], [x, y1, b], [x, y1, a], whole);
  };
  /** Upright sheet across the tracks, facing north (+1) or south (-1). */
  const cross = (m: THREE.Material, z: number, x0: number, x1: number, y0: number, y1: number, face: number, whole = false): void => {
    const [a, b] = face > 0 ? [Math.min(x0, x1), Math.max(x0, x1)] : [Math.max(x0, x1), Math.min(x0, x1)];
    f.quad(m, [a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z], whole);
  };
  const column = (m: THREE.Material, x: number, z: number, lo: number, hi: number, r: number): void => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, hi - lo, 16), m);
    c.position.set(x, (lo + hi) / 2, z);
    c.castShadow = true;
    g.add(c);
  };

  // ---- platforms
  const slab = (x0: number, x1: number): void => {
    f.box(k.floor, x0, x1, P - 0.35, P, -L, L);
    const inner = Math.abs(x0) < Math.abs(x1) ? x0 : x1;
    const q = Math.sign(inner);
    f.box(k.dark, inner + q * 0.14, inner + q * 0.4, -0.6, P - 0.35, -L, L);
    f.box(k.yellow, inner, inner + q * 0.6, P, P + 0.02, -L, L);
    for (const e of [-1, 1]) cross(k.concrete, e * (L + 0.01), x0, x1, -0.6, P - 0.35, e);
  };
  slab(INNER, WEST);
  slab(-EAST, -INNER);

  // ---- the wall behind the inbound platform: dark base, band of colored tiles, name strips, old stone at the Shirley end
  const w = WEST - 0.03;
  const oldStone = -43;
  sheet(k.base, w, P, P + 0.55, oldStone, L, -1);
  sheet(k.stone, w - 0.02, P, street(WEST + 0.5, oldStone) - 0.1, -L - 5, oldStone, -1);
  for (let z = oldStone; z < L - 0.1; z += 4) sheet(k.band, w - 0.01, P + 1.42, P + 1.92, z, Math.min(L, z + 4), -1, true);
  for (let z = oldStone + 7; z < L - 3; z += 12) if (z < HALL.south - 1 || z > STAIR.foot + 3) sheet(k.wallName, w - 0.03, P + 1.44, P + 1.9, z - 1.84, z + 1.84, -1, true);
  block(WEST, -L - 6, WEST, L + 6, undefined, F - 1.5);

  // ---- low wall and mesh fence behind the outbound platform, along the service road
  for (const [a, b] of [[-exitStairs(-1).foot, HALL.south], [HALL.north, exitStairs(1).foot]]) {
    f.box(k.concrete, -EAST - 0.12, -EAST + 0.12, -0.6, P + 0.9, a, b);
    sheet(k.mesh, -EAST, P + 0.9, P + 2.3, a, b, 1);
    for (let z = a; z <= b + 0.01; z += (b - a) / Math.round((b - a) / 2.6)) f.box(k.green, -EAST - 0.04, -EAST + 0.04, P + 0.9, P + 2.36, z - 0.04, z + 0.04);
    f.box(k.green, -EAST - 0.04, -EAST + 0.04, P + 2.3, P + 2.37, a, b);
  }
  f.box(k.concrete, -EAST - 0.12, -EAST + 0.12, -0.6, F - 0.6, HALL.south, HALL.north);
  block(-EAST, -L - 9, -EAST, L + 9, undefined, F - 1.5);

  // ---- open ends of the platforms
  for (const e of [-1, 1] as const) {
    const ends: [number, number][] = [[INNER + 0.1, WEST], [EXIT.x1 + 0.1, -INNER - 0.1]];
    for (const [a, b] of ends) {
      f.box(k.green, a, b, P + 1.06, P + 1.12, e * (L - 0.1) - 0.03, e * (L - 0.1) + 0.03);
      cross(k.mesh, e * (L - 0.1), a, b, P + 0.08, P + 1.06, 1);
      for (const x of [Math.min(a, b), Math.max(a, b)]) f.box(k.green, x - 0.035, x + 0.035, P, P + 1.12, e * (L - 0.1) - 0.035, e * (L - 0.1) + 0.035);
      block(a, e * (L - 0.1), b, e * (L - 0.1), P - 0.6, P + 2);
    }
  }

  // ---- canopies: ribbed metal roof on orange ribs and green columns, wood ceiling
  const canopy = (from: number, to: number, x0: number, x1: number): void => {
    const steps = 7;
    const arc = (t: number): [number, number] => [x0 + (x1 - x0) * t, P + 3.12 + 0.62 * Math.sin(Math.PI * (0.12 + 0.76 * t))];
    const strip = (m: THREE.Material, dy: number, up: boolean): void => {
      for (let i = 0; i < steps; i++) {
        const [[xa, ya], [xb, yb]] = [arc(i / steps), arc((i + 1) / steps)];
        const c: V3[] = [[xa, ya + dy, from], [xa, ya + dy, to], [xb, yb + dy, to], [xb, yb + dy, from]];
        // Counterclockwise from above when x grows from the first edge to the second
        if (xb > xa !== up) c.reverse();
        f.quad(m, c[0], c[1], c[2], c[3]);
      }
    };
    strip(k.roof, 0.14, true);
    strip(k.wood, 0, false);
    for (const t of [0, 1]) {
      const [x, y] = arc(t);
      f.box(k.steel, x - 0.05, x + 0.05, y - 0.06, y + 0.2, from, to);
    }
    for (const [z, face] of [[from, -1], [to, 1]]) for (let i = 0; i < steps; i++) {
      const [[xa, ya], [xb, yb]] = [arc(i / steps), arc((i + 1) / steps)];
      const c: V3[] = [[xa, ya - 0.02, z], [xb, yb - 0.02, z], [xb, yb + 0.16, z], [xa, ya + 0.16, z]];
      if (xb > xa !== face > 0) c.reverse();
      f.quad(k.steel, c[0], c[1], c[2], c[3]);
    }
    // The column stands a little back from the middle, under the deepest part of the rib
    const share = 0.56;
    const [cx, cy] = arc(share);
    const n = Math.max(1, Math.round((to - from - 2) / 5.6));
    for (let j = 0; j <= n; j++) {
      const z = from + 1 + ((to - from - 2) * j) / n;
      column(k.green, cx, z, P, cy - 0.5, 0.17);
      column(k.dark, cx, z, P, P + 0.12, 0.26);
      const deep = (t: number): number => 0.1 + 0.52 * Math.max(0, 1 - Math.abs(t - share) / 0.56);
      for (let i = 0; i < steps; i++) {
        const [ta, tb] = [i / steps, (i + 1) / steps];
        const [[xa, ya], [xb, yb]] = [arc(ta), arc(tb)];
        for (const s of [-1, 1]) {
          const c: V3[] = [[xa, ya - deep(ta), z + s * 0.06], [xb, yb - deep(tb), z + s * 0.06], [xb, yb - 0.01, z + s * 0.06], [xa, ya - 0.01, z + s * 0.06]];
          if (xb > xa !== s > 0) c.reverse();
          f.quad(k.orange, c[0], c[1], c[2], c[3]);
        }
        const u: V3[] = [[xa, ya - deep(ta), z - 0.06], [xb, yb - deep(tb), z - 0.06], [xb, yb - deep(tb), z + 0.06], [xa, ya - deep(ta), z + 0.06]];
        if (xb < xa) u.reverse();
        f.quad(k.orange, u[0], u[1], u[2], u[3]);
      }
      // Round hole through the rib over the column
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.125, 18), k.dark);
      hole.position.set(cx, cy - 0.3, z);
      hole.rotation.x = Math.PI / 2;
      g.add(hole);
      if (j < n) {
        const [lx, ly] = arc(0.3);
        const zm = z + (to - from - 2) / n / 2;
        f.box(k.lamp, lx - 0.07, lx + 0.07, ly - 0.1, ly - 0.02, zm - 1.1, zm + 1.1);
      }
    }
  };
  canopy(-46, HALL.south - 0.4, -INNER + 0.1, -EAST - 0.2);
  canopy(STAIR.foot + 0.6, 47, -INNER + 0.1, -EAST - 0.2);
  canopy(-33, HALL.south - 0.4, INNER - 0.1, WEST - 0.15);
  canopy(STAIR.foot + 0.6, 28.5, INNER - 0.1, WEST - 0.15);

  // ---- hanging signs and benches
  const hang = (m: THREE.Material, x: number, z: number, wide: number, tall: number): void => {
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), m);
      p.position.set(x, P + 2.75, z + s * 0.05);
      p.rotation.y = s > 0 ? 0 : Math.PI;
      g.add(p);
    }
  };
  for (const [q, dir] of [[1, signs.inbound], [-1, signs.outbound]] as [number, THREE.Material][]) {
    hang(dir, q * 5.2, -16, 2.6, 0.65);
    hang(dir, q * 5.2, 16, 2.6, 0.65);
    hang(signs.name, q * 5.2, -26, 2.8, 0.62);
    hang(signs.name, q * 5.2, 25, 2.8, 0.62);
    for (const z of [-29, -20, 20]) {
      const x = q > 0 ? WEST - 0.75 : -EAST + 0.75;
      f.box(k.steel, x - 0.28, x + 0.28, P + 0.42, P + 0.48, z - 1.3, z + 1.3);
      for (const s of [-1, 1]) f.box(k.dark, x - 0.22, x + 0.22, P, P + 0.42, z + s - 0.05, z + s + 0.05);
    }
  }

  // ---- lobby over the tracks: floor on beams
  const holes = [STAIR.west, STAIR.east] as const;
  const under = F - 0.62;
  const plate = (x0: number, x1: number, z0: number, z1: number): void => {
    f.box(k.hall, x0, x1, F - 0.12, F, z0, z1);
    f.box(k.girder, x0, x1, under, F - 0.12, z0, z1);
  };
  plate(HALL.east, HALL.west, HALL.south, STAIR.top);
  plate(HALL.east, STAIR.east[0], STAIR.top, HALL.north);
  plate(STAIR.east[1], STAIR.west[0], STAIR.top, HALL.north);
  plate(STAIR.west[1], HALL.west, STAIR.top, HALL.north);
  for (const z of [HALL.south + 0.3, -7.6, -3.4, 0.8, 5.4, HALL.north - 0.3]) {
    const reach = z > STAIR.top ? 5.2 : 7.2;
    f.box(k.girder, -reach, reach, under - 0.32, under, z - 0.16, z + 0.16);
    for (const x of [-4.75, 4.75]) column(k.green, x, z, P, under - 0.32, 0.2);
  }
  for (const x of [-5.6, 5.6]) f.box(k.lamp, x - 0.08, x + 0.08, under - 0.09, under - 0.01, -10, 1.6);

  // ---- lobby walls: steel panels outside, light panels inside, a ribbon of windows on the sides over the tracks
  const top = F + 4.5;
  const thick = 0.16;
  const wallX = (x: number, z0: number, z1: number, a: number, b: number, out: number): void => {
    sheet(k.panel, x + out * thick, a, b, z0, z1, out);
    sheet(k.inside, x - out * 0.02, a, b, z0, z1, -out);
  };
  const wallZ = (z: number, x0: number, x1: number, a: number, b: number, out: number): void => {
    cross(k.panel, z + out * thick, x0, x1, a, b, out);
    cross(k.inside, z - out * 0.02, x0, x1, a, b, -out);
  };
  for (const [z, out] of [[HALL.south, -1], [HALL.north, 1]]) {
    const [x0, x1] = [HALL.east - thick, HALL.west + thick];
    wallZ(z, x0, x1, under, F + 0.95, out);
    wallZ(z, x0, x1, F + 2.75, top + 0.5, out);
    const [g0, g1] = [HALL.east + 1.2, HALL.west - 1.2];
    wallZ(z, x0, g0, F + 0.95, F + 2.75, out);
    wallZ(z, g1, x1, F + 0.95, F + 2.75, out);
    cross(k.glass, z, g0, g1, F + 0.95, F + 2.75, 1);
    const n = 11;
    for (let i = 0; i <= n; i++) {
      const x = g0 + ((g1 - g0) * i) / n;
      f.box(k.green, x - 0.045, x + 0.045, F + 0.95, F + 2.75, z - 0.09, z + 0.09);
    }
    for (const y of [F + 0.95, F + 2.75]) f.box(k.green, g0, g1, y - 0.05, y + 0.05, z - 0.1, z + 0.1);
    block(HALL.east, z, HALL.west, z, F - 1.2);
  }
  // East side: a glass link to the health center
  wallX(HALL.east, HALL.south - thick, -4, under, top + 0.5, -1);
  wallX(HALL.east, 3, HALL.north + thick, under, top + 0.5, -1);
  wallX(HALL.east, -4, 3, F + 2.9, top + 0.5, -1);
  wallX(HALL.east, -4, 3, under, F, -1);
  sheet(k.glass, HALL.east, F, F + 2.9, -4, 3, 1);
  for (let z = -4; z <= 3.01; z += 7 / 4) f.box(k.green, HALL.east - 0.06, HALL.east + 0.06, F, F + 2.9, z - 0.05, z + 0.05);
  f.box(k.glass, HALL.east - LINK, HALL.east, F - 0.1, F + 3.0, -3.9, 2.9);
  f.box(k.green, HALL.east - LINK, HALL.east, F + 3.0, F + 3.16, -4, 3);
  f.box(k.girder, HALL.east - LINK, HALL.east, under, F - 0.02, -4, 3);
  block(HALL.east, HALL.south, HALL.east, HALL.north, F - 1.2);

  // West front, on the path: doors under the name, and a quarter-round window beside them
  const down = Math.min(street(HALL.west + 0.3, HALL.south), street(HALL.west + 0.3, HALL.north)) - 0.6;
  const quarter = { z: 2.6, r: 3.1, y: F + 0.55 };
  const xw = HALL.west;
  wallX(xw, HALL.south - thick, DOORS[0], down, top + 0.5, 1);
  wallX(xw, DOORS[0], DOORS[1], F + 2.7, top + 0.5, 1);
  wallX(xw, DOORS[1], quarter.z, down, top + 0.5, 1);
  wallX(xw, quarter.z, quarter.z + quarter.r, down, quarter.y, 1);
  wallX(xw, quarter.z, quarter.z + quarter.r, quarter.y + quarter.r, top + 0.5, 1);
  wallX(xw, quarter.z + quarter.r, HALL.north + thick, down, top + 0.5, 1);
  const bend = 10;
  for (let i = 0; i < bend; i++) {
    const [a, b] = [(i / bend) * (Math.PI / 2), ((i + 1) / bend) * (Math.PI / 2)];
    const p = (t: number): [number, number] => [quarter.z + quarter.r * Math.cos(t), quarter.y + quarter.r * Math.sin(t)];
    const [[za, ya], [zb, yb]] = [p(a), p(b)];
    // Between the curve and the square corner of the opening
    const at = (x: number, u: number, y: number): V3 => [x, y, u];
    const corner = [quarter.z + quarter.r, quarter.y + quarter.r] as const;
    f.quad(k.panel, at(xw + thick, ...corner), at(xw + thick, za, ya), at(xw + thick, zb, yb), at(xw + thick, zb, yb));
    f.quad(k.inside, at(xw - 0.02, ...corner), at(xw - 0.02, zb, yb), at(xw - 0.02, za, ya), at(xw - 0.02, za, ya));
    f.quad(k.glass, [xw, quarter.y, za], [xw, quarter.y, zb], [xw, yb, zb], [xw, ya, za]);
    tube(g, k.green, [xw + 0.1, ya, za], [xw + 0.1, yb, zb], 0.09);
  }
  tube(g, k.green, [xw + 0.1, quarter.y, quarter.z], [xw + 0.1, quarter.y, quarter.z + quarter.r], 0.09);
  tube(g, k.green, [xw + 0.1, quarter.y, quarter.z], [xw + 0.1, quarter.y + quarter.r, quarter.z], 0.09);
  for (const s of [1 / 3, 2 / 3]) {
    const d = quarter.r * s;
    const reach = Math.sqrt(quarter.r ** 2 - d ** 2);
    tube(g, k.green, [xw + 0.1, quarter.y, quarter.z + d], [xw + 0.1, quarter.y + reach, quarter.z + d], 0.045);
    tube(g, k.green, [xw + 0.1, quarter.y + d, quarter.z], [xw + 0.1, quarter.y + d, quarter.z + reach], 0.045);
  }
  // Doors: glass, the two in the middle standing open
  const leaf = (DOORS[1] - DOORS[0]) / 4;
  sheet(k.glass, xw, F + 2.2, F + 2.7, DOORS[0], DOORS[1], 1);
  for (const y of [F + 2.2, F + 2.7]) f.box(k.steel, xw - 0.06, xw + 0.06, y - 0.04, y + 0.04, DOORS[0], DOORS[1]);
  for (let i = 0; i <= 4; i++) f.box(k.steel, xw - 0.06, xw + 0.06, F, F + 2.7, DOORS[0] + i * leaf - 0.05, DOORS[0] + i * leaf + 0.05);
  for (const i of [0, 3]) sheet(k.glass, xw, F, F + 2.2, DOORS[0] + i * leaf, DOORS[0] + (i + 1) * leaf, 1);
  f.box(k.steel, xw, xw + 1.9, F + 2.85, F + 3.0, DOORS[0] - 0.5, DOORS[1] + 0.5);
  sheet(k.front, xw + thick + 0.03, F + 3.25, F + 4.05, DOORS[0] - 0.6, DOORS[1] + 0.6, 1, true);
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.85, 32), new THREE.MeshBasicMaterial({ map: signs.roundel, transparent: true, toneMapped: false }));
  badge.position.set(xw + thick + 0.04, F + 2.9, -7.4);
  badge.rotation.y = Math.PI / 2;
  g.add(badge);
  // Step from the path onto the floor of the lobby
  f.box(k.concrete, xw, xw + 1.6, down, F - 0.02, DOORS[0] - 0.4, DOORS[1] + 0.4);
  block(xw, HALL.south, xw, DOORS[0] + leaf, F - 1.2);
  block(xw, DOORS[1] - leaf, xw, HALL.north, F - 1.2);

  // ---- roof
  f.box(k.white, HALL.east, HALL.west, top, top + 0.12, HALL.south, HALL.north);
  f.box(k.ceiling, HALL.east, HALL.west, top - 0.1, top, HALL.south, HALL.north);
  for (const [a, b, c, d] of [[HALL.east - thick, HALL.west + thick, HALL.south - thick - 0.04, HALL.south + 0.14], [HALL.east - thick, HALL.west + thick, HALL.north - 0.14, HALL.north + thick + 0.04], [HALL.east - thick - 0.04, HALL.east + 0.14, HALL.south, HALL.north], [HALL.west - 0.14, HALL.west + thick + 0.04, HALL.south, HALL.north]]) f.box(k.steel, a, b, top + 0.5, top + 0.58, c, d);
  f.box(k.girder, -4.2, 3.6, top + 0.12, top + 1.0, -5.2, -0.6);
  for (const x of [-8, -3, 2, 7]) for (const z of [-8.5, -3.5, 1.5, 6.5]) f.box(k.lamp, x - 0.7, x + 0.7, top - 0.16, top - 0.11, z - 0.16, z + 0.16);
  const name = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.22), signs.name);
  name.position.set(-1, F + 3.45, HALL.south + 0.06);
  g.add(name);

  // ---- stairs from the lobby down to the platforms, and the elevators
  const n = Math.round((F - P) / 0.172);
  const run = (STAIR.foot - STAIR.top) / n;
  for (const [a, b] of holes) {
    for (let i = 0; i < n; i++) {
      const y = P + ((i + 1) * (F - P)) / n;
      const z = STAIR.foot - (i + 1) * run;
      cross(k.concrete, z + run, a, b, y - 0.175, y, 1);
      f.quad(k.floor, [a, y, z + run], [b, y, z + run], [b, y, z], [a, y, z]);
      f.quad(k.yellow, [a, y + 0.005, z + run], [b, y + 0.005, z + run], [b, y + 0.005, z + run - 0.05], [a, y + 0.005, z + run - 0.05]);
      for (const [x, face] of [[a, -1], [b, 1]]) sheet(k.concrete, x, P, y, z, z + run, face);
    }
    cross(k.concrete, STAIR.top, a, b, P, under, -1);
    const slope = (z: number): number => P + ((STAIR.foot - z) / (STAIR.foot - STAIR.top)) * (F - P);
    for (const x of [a + 0.07, b - 0.07]) {
      tube(g, k.steel, [x, slope(STAIR.foot) + 0.95, STAIR.foot], [x, slope(STAIR.top) + 0.95, STAIR.top], 0.03);
      for (let z = STAIR.top; z <= STAIR.foot + 0.01; z += 1.7) tube(g, k.steel, [x, slope(z), z], [x, slope(z) + 0.95, z], 0.022, 6);
      // Rail around the hole in the floor of the lobby
      f.box(k.green, x - 0.03, x + 0.03, F + 1.02, F + 1.08, STAIR.top, HALL.north);
      sheet(k.glass, x, F + 0.05, F + 1.02, STAIR.top, HALL.north, 1);
      block(x, STAIR.top, x, STAIR.foot);
    }
    block(a, STAIR.top, b, STAIR.top, undefined, F - 1.2);
    // Elevator: steel shaft from the platform through the lobby
    const [e0, e1] = [-9.6, -7.2];
    const [ex0, ex1] = [a + 0.1, b - 0.05];
    f.box(k.panel, ex0, ex1, P, F + 2.7, e0, e1);
    f.box(k.steel, ex0 - 0.05, ex1 + 0.05, F + 2.7, F + 2.78, e0 - 0.05, e1 + 0.05);
    for (const y of [P, F]) for (const s of [-1, 1]) cross(s > 0 ? k.steel : k.dark, e1 + 0.02 + (s > 0 ? 0.01 : 0), (ex0 + ex1) / 2 - (s > 0 ? 0.55 : 0.62), (ex0 + ex1) / 2 + (s > 0 ? 0.55 : 0.62), y, y + (s > 0 ? 2.1 : 2.18), 1);
    block(ex0, e0, ex1, e0);
    block(ex0, e1, ex1, e1);
    block(ex0, e0, ex0, e1);
    block(ex1, e0, ex1, e1);
  }

  // ---- stairs from the ends of the outbound platform up to Beach Street and Shirley Avenue
  for (const e of [1, -1] as const) {
    const { foot, top: upper, deck, high } = exitStairs(e);
    const steps = Math.round((high - P) / 0.172);
    const tread = (upper - foot) / steps;
    const { x0, x1 } = EXIT;
    if (foot > L) f.box(k.floor, x0 - 0.2, x1, -0.6, P, e * L, e * foot);
    for (let i = 0; i < steps; i++) {
      const y = P + ((i + 1) * (high - P)) / steps;
      const [za, zb] = [foot + i * tread, foot + (i + 1) * tread];
      cross(k.concrete, e * za, x0, x1, y - 0.18, y, -e);
      f.box(k.floor, x0, x1, y - 0.03, y, Math.min(e * za, e * zb), Math.max(e * za, e * zb));
      f.box(k.yellow, x0, x1, y, y + 0.006, Math.min(e * za, e * (za + 0.05)), Math.max(e * za, e * (za + 0.05)));
      for (const [x, face] of [[x0, -1], [x1, 1]]) sheet(k.concrete, x, -0.6, y, Math.min(e * za, e * zb), Math.max(e * za, e * zb), face);
    }
    f.box(k.concrete, x0, x1, -0.6, high, Math.min(e * upper, e * (deck + 0.15)), Math.max(e * upper, e * (deck + 0.15)));
    const slope = (z: number): number => P + (Math.min(1, Math.max(0, (z - foot) / (upper - foot))) * (high - P));
    for (const x of [x0 + 0.06, x1 - 0.06]) {
      tube(g, k.green, [x, slope(foot) + 1.0, e * foot], [x, high + 1.0, e * upper], 0.032);
      tube(g, k.green, [x, high + 1.0, e * upper], [x, high + 1.0, e * deck], 0.032);
      for (let z = foot; z <= deck + 0.01; z += (deck - foot) / 7) tube(g, k.green, [x, slope(z), e * z], [x, slope(z) + 1.0, e * z], 0.025, 6);
      const [a, b] = [e * foot, e * upper];
      f.quad(k.mesh, [x, slope(foot) + 0.1, a], [x, high + 0.1, b], [x, high + 1.0, b], [x, slope(foot) + 1.0, a]);
    }
    block(x1, e * foot, x1, e * deck);
    block(x0 - 0.1, e * foot, x0 - 0.1, e * deck);
    // Frame over the top, facing the street
    for (const x of [x0 + 0.05, x1 - 0.05]) f.box(k.green, x - 0.08, x + 0.08, high, high + 2.9, e * (deck - 0.2) - 0.08, e * (deck - 0.2) + 0.08);
    f.box(k.green, x0, x1, high + 2.35, high + 2.9, e * (deck - 0.2) - 0.07, e * (deck - 0.2) + 0.07);
    for (const s of [-1, 1]) cross(k.exit, e * (deck - 0.2) + s * 0.08, x0 + 0.15, x1 - 0.15, high + 2.42, high + 2.82, s, true);
  }

  // ---- railing and green lamps on top of the wall, and the path beside it
  const rail = (from: number, to: number): void => {
    const m = Math.round((to - from) / 2.4);
    for (let i = 0; i < m; i++) {
      const [a, b] = [from + ((to - from) * i) / m, from + ((to - from) * (i + 1)) / m];
      const x = WEST + 0.14;
      const [ya, yb] = [street(x, a), street(x, b)];
      f.box(k.green, x - 0.04, x + 0.04, ya + 0.1, ya + 1.32, a - 0.04, a + 0.04);
      for (const y of [0.42, 1.28]) tube(g, k.green, [x, ya + y, a], [x, yb + y, b], 0.032, 6);
      f.quad(k.mesh, [x, ya + 0.42, a], [x, yb + 0.42, b], [x, yb + 1.28, b], [x, ya + 1.28, a]);
      if (i % 5 === 2) {
        column(k.green, x + 0.05, a, ya, ya + 4.6, 0.085);
        column(k.green, x + 0.05, a, ya, ya + 0.7, 0.15);
        tube(g, k.green, [x + 0.05, ya + 4.5, a], [x + 1.0, ya + 4.75, a], 0.05);
        f.box(k.green, x + 0.6, x + 1.3, ya + 4.7, ya + 4.82, a - 0.17, a + 0.17);
        f.box(signs.light, x + 0.66, x + 1.24, ya + 4.66, ya + 4.7, a - 0.12, a + 0.12);
      }
    }
    block(WEST + 0.1, from, WEST + 0.1, to, F - 2.2);
  };
  rail(-exitStairs(-1).deck, HALL.south - 0.1);
  rail(HALL.north + 0.1, exitStairs(1).deck);
  const step = 2;
  for (let z = -72; z < 72; z += step) for (let i = 0; i < 2; i++) {
    const [xa, xb] = [WEST + 0.4 + i * 2.15, WEST + 0.4 + (i + 1) * 2.15];
    if (z + step > HALL.south - 0.1 && z < HALL.north + 0.1 && i === 0 && xb < HALL.west + 0.2) continue;
    if ([[xa, z], [xb, z], [xa, z + step], [xb, z + step]].some(([x, u]) => roads.minCurbClearance(...world(x, u)) < 2.7)) continue;
    const p = (x: number, u: number): V3 => [x, street(x, u) + 0.05, u];
    f.quad(k.paving, p(xa, z + step), p(xb, z + step), p(xb, z), p(xa, z));
  }

  f.finish(g);
  parent.add(g);
}

/** Height of the floor for someone at this spot of the station, or null when they are on the ground. `from` is the height they are at. */
export function revereBeachFloor(x: number, z: number, from = 99): number | null {
  if (Math.abs(x - X0) > 45 || Math.abs(z - Z0) > 80) return null;
  const [u, v] = local(x, z);
  if (u > HALL.west + 1.6 || u < HALL.east - 0.2 || Math.abs(v) > 75) return null;
  const y0 = bed();
  const F = floorOfHall();
  const h = from - y0;
  for (const [a, b] of [STAIR.west, STAIR.east]) {
    if (u < a || u > b || v < STAIR.top || v > STAIR.foot) continue;
    const y = P + ((STAIR.foot - v) / (STAIR.foot - STAIR.top)) * (F - P);
    if (v > HALL.north && h > F - 0.6 && h < 90) return null;
    return y0 + y;
  }
  if (v > HALL.south - 0.1 && v < HALL.north + 0.1 && u > HALL.east && h > F - 1.4) {
    if (u < HALL.west + 0.1 || (v > DOORS[0] - 0.4 && v < DOORS[1] + 0.4)) return y0 + F;
  }
  if (u > WEST) return null;
  const end = v > 0 ? 1 : -1;
  const { foot, top, deck, high } = exitStairs(end);
  const a = v * end;
  if (u > EXIT.x0 - 0.15 && u < EXIT.x1 + 0.05 && a > foot && a < deck + 0.2 && h > P - 1.4) return y0 + P + Math.min(1, (a - foot) / (top - foot)) * (high - P);
  const platform = (u > INNER - 0.1 && a <= L) || (u < -INNER + 0.1 && u > -EAST - 0.1 && a <= Math.max(L, foot));
  if (platform && h > P - 1.4 && (h < F - 1.4 || h > 90)) return y0 + P;
  return null;
}

/** Fare machines along the south wall of the lobby and a row of gates, as [west, north, facing], and the height they stand at. */
export const revereBeachMachines = (): { machines: [number, number, number][]; gates: [number, number, number][]; y: number } => ({
  machines: [[1.2, HALL.south + 0.5, 0], [2.4, HALL.south + 0.5, 0], [3.6, HALL.south + 0.5, 0]],
  gates: [[4.4, -4.6, 0], [4.4, -2.6, 0], [4.4, -0.6, 0]],
  y: bed() + floorOfHall(),
});
