/**
 * The stands of Harry Della Russo Stadium on Park Avenue, with the press box, the fence along the street, the field house at
 * the corner of Allston Street and the small building at the other end. What faces the street was measured on a photo of the
 * entrance from 2022 (Chris Rycroft, CC BY 2.0) and on a public-domain USGS aerial photo, which also gave the plan. No photo
 * of the two flat-roofed buildings from the ground was found: their doors and windows are typical ones. The school's emblem is
 * left out, a plain letter stands in for it.
 *
 * Everything is laid out on the stadium's own axes: `s` meters east, `t` meters south, heights from the field up.
 */
import * as THREE from 'three';
import type { BuildingData } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { brickTexture, finishTex, makeCanvas, signTexture, texturedMat, tiledBox, type HeroMats } from './landmarkKit';
import type { SpatialColliderGrid } from './spatialGrid';
import { STADIUM, stadiumAxes, stadiumSpot } from './stadiumField';
import { createChainLinkFenceTexture } from './textures';

type P2 = [number, number];
type P3 = [number, number, number];

// ---- the stands: a walk along the front, then thirteen rows of benches
const WEST = -29;
const EAST = 47.6;
const FRONT = 40.2;
const FIRST = 42;
const ROWS = 13;
const DEEP = 0.615;
const RISE = 0.335;
/** Height of the walk along the front, and of the two landings beside the press box. */
const LOW = 1.0;
const HIGH = LOW + RISE * 14;
const BACK = FIRST + ROWS * DEEP;
const REAR = 51.65;
const SEAT = 0.43;
const LANDINGS: P2[] = [[-1.0, 3.8], [13.9, 18.5]];
const BOX = { w: 3.8, e: 13.9, n: 48.0, s: 51.6, lo: 5.45, hi: 8.4 };
/** Middles of the stairs between the benches, and the wide one in front of the press box, which ends below it. */
const AISLES = [-22.2, -9.6, 3.0, 15.2, 28.6, 41.7];
const AISLE = 1.2;
const CENTER = { s: 9.6, wide: 3.0, rows: 8 };
/** Ramps at both ends: up along the outer one, around, and on along the inner one to the walk. */
const RAMPS = [{ outer: [-34.0, -31.8], inner: [-31.6, -29.4] }, { outer: [50.2, 52.4], inner: [47.8, 50.0] }] as { outer: P2; inner: P2 }[];
const TURN: P2 = [48.0, 49.9];
/** The fence along the street, its brick piers, and between which of them there are gates. */
const FENCE = 53.3;
const CORNER = -81.6;
const PIERS = [CORNER, -73.1, -65.2, -57.1, -49, -41, -36.4, -29, -21.1, -13.1, -5.1, 2.9, 6.1, 7.75, 11.35, 13.0, 16.2, 24.3, 32.2, 40, 47.9, 57.2, 60.1, 68.1, 76, 84, 91.6, 99.1];
const GATES = [-41, 7.75, 57.2];
/** Where the ground behind the fence is as high as the sidewalk. Elsewhere the fence stands on a wall. */
const NO_WALL = (s: number): boolean => (s > -41.2 && s < -36.2) || (s > 2.7 && s < 16.4) || s > 49;

const foot = (row: number): number => LOW + RISE * row;
const within = (v: number, [a, b]: P2): boolean => v >= a && v <= b;
const fieldHeight = (): number => getTerrainHeight(STADIUM.x, STADIUM.z);

/** Height above the field on which people stand or climb at a spot of the stands. */
function standLevel(s: number, t: number): number | null {
  for (const { outer, inner } of RAMPS) {
    if (t >= FIRST && t <= TURN[1]) {
      const up = Math.min(1, (t - FIRST) / (TURN[0] - FIRST)) * (LOW / 2);
      if (within(s, outer)) return up;
      if (within(s, inner)) return LOW - up;
      if (t > TURN[0] && s > Math.min(outer[0], inner[0]) && s < Math.max(outer[1], inner[1])) return LOW / 2;
    }
  }
  if (t >= FRONT && t <= FIRST) return within(s, [RAMPS[0].inner[0], RAMPS[1].inner[1]]) ? LOW : null;
  if (t > FIRST && t <= BACK + 0.05 && within(s, [WEST, EAST])) {
    if (t > BOX.n && within(s, [BOX.w, BOX.e])) return null;
    const climb = LOW + (RISE * (t - FIRST)) / DEEP;
    const stairs = AISLES.some((a) => Math.abs(s - a) < AISLE / 2) || (Math.abs(s - CENTER.s) < CENTER.wide / 2 && t < FIRST + CENTER.rows * DEEP);
    return stairs ? climb : climb + 0.36;
  }
  return t > BACK && t <= REAR && LANDINGS.some((l) => within(s, l)) ? HIGH : null;
}

/** Height above the sea of the stands under someone at height `y`, or null for people below or beside them. */
export function standSurface(x: number, z: number, y?: number): number | null {
  if (y === undefined || Math.abs(x + 1690) > 70 || Math.abs(z - 940) > 40) return null;
  const level = standLevel(...stadiumAxes(x, z));
  if (level === null) return null;
  const height = fieldHeight() + level;
  return y > height - 0.75 ? height : null;
}

/** The outlines of the stands and of the press box on the city's map: people walk below them. */
export function isStandsOutline(b: BuildingData): boolean {
  if (!b.ob) return false;
  return [[-1686.9, 941.8], [-1686.5, 946.5]].some(([x, z]) => Math.abs(b.ob![0] - x) < 0.6 && Math.abs(b.ob![1] - z) < 0.6);
}

/** Ribbed metal siding, 2.4 m of it. */
function ribs(color: string, dark: string, light: string, every: number): THREE.Texture {
  const [c, g] = makeCanvas(256, 64);
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += every) {
    g.fillStyle = dark;
    g.fillRect(x, 0, 3, 64);
    g.fillStyle = light;
    g.fillRect(x + 3, 0, 2, 64);
  }
  return finishTex(c, true);
}

/** Black pickets with flat tops, two rails near the top and one at the foot, 1.8 m of them. */
function picketTexture(): THREE.Texture {
  const [c, g] = makeCanvas(256, 128);
  g.fillStyle = '#1a1c1f';
  for (let i = 0; i < 16; i++) g.fillRect(i * 16 + 6, 0, 4, 128);
  for (const y of [9, 26, 112]) g.fillRect(0, y, 256, 5);
  const t = finishTex(c, true);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Painted concrete blocks, 2.4 m by 2.4 m of them. */
function blocks(color: string, joint: string): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = joint;
  g.lineWidth = 1.2;
  const [w, h] = [256 / 6, 256 / 12];
  for (let j = 0; j < 12; j++) {
    g.beginPath();
    g.moveTo(0, j * h);
    g.lineTo(256, j * h);
    for (let i = 0; i < 6; i++) {
      const x = (i + (j % 2) / 2) * w;
      g.moveTo(x, j * h);
      g.lineTo(x, (j + 1) * h);
    }
    g.stroke();
  }
  return finishTex(c, true);
}

export function buildStadiumStands(parent: THREE.Group, M: HeroMats, collider: SpatialColliderGrid, fieldHouse?: BuildingData, stand?: BuildingData): void {
  const base = fieldHeight();
  const g = new THREE.Group();
  g.position.set(STADIUM.x, base, STADIUM.z);
  g.rotation.y = -STADIUM.angle;

  const plain = (color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const wire = (map: THREE.Texture, alphaTest: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ map, alphaTest, side: THREE.DoubleSide, roughness: 0.45, metalness: 0.45 });
  const plank = plain(0xb4b8ba, 0.5, 0.35);
  const steel = plain(0x868b8f, 0.55, 0.4);
  const riser = plain(0x11151c, 0.9);
  const iron = plain(0x17191c, 0.5, 0.4);
  const cream = plain(0xe6dcc0, 0.85);
  const tan = plain(0xb9b19d, 0.7);
  const tanEdge = plain(0x9d9584, 0.7);
  const roofing = plain(0x4b5153, 0.95);
  const blue = plain(0x1c4a80, 0.5);
  const capStone = plain(0xc6b9a2, 0.9);
  const black = plain(0x131518, 0.6);
  const coping = plain(0xc3c0b8, 0.9);
  const walk = plain(0xa9a59d, 0.92);
  const siding = texturedMat(ribs('#3d6396', '#31517c', '#4d74a8', 16), 0.55, { metalness: 0.15 });
  const boxcar = texturedMat(ribs('#cfc8b7', '#b3ac9b', '#ded8c9', 11), 0.7);
  const brick = texturedMat(brickTexture('#99502f', '#a08772'), 0.88);
  const mesh = wire(createChainLinkFenceTexture(), 0.35);
  const pickets = wire(picketTexture(), 0.4);

  const box = (m: THREE.Material, s0: number, s1: number, y0: number, y1: number, t0: number, t1: number, cast = false): THREE.Mesh => {
    const b = new THREE.Mesh('map' in m && m.map ? tiledBox(s1 - s0, y1 - y0, t1 - t0) : new THREE.BoxGeometry(s1 - s0, y1 - y0, t1 - t0), m);
    b.position.set((s0 + s1) / 2, (y0 + y1) / 2, (t0 + t1) / 2);
    b.castShadow = b.receiveShadow = cast;
    g.add(b);
    return b;
  };
  /** A bar of square section, or a flat one `deep` high, between two points. */
  const bar = (m: THREE.Material, a: P3, b: P3, wide: number, deep = wide): void => {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(wide, deep, from.distanceTo(to)), m);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.lookAt(to); // the group's own turn is added when the parts are merged
    g.add(mesh);
  };
  /** A flat panel with these corners: bottom left, bottom right, top right, top left. */
  const panel = (m: THREE.Material, corners: P3[], across: number): void => {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
    q.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, across, 0, across, 1, 0, 1], 2));
    q.setIndex([0, 1, 2, 0, 2, 3]);
    q.computeVertexNormals();
    g.add(new THREE.Mesh(q, m));
  };
  const sign = (map: THREE.Texture, s: number, y: number, t: number, wide: number, high: number): void => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), texturedMat(map, 0.6));
    p.position.set(s, y, t);
    g.add(p);
  };
  /** A railing of pipes and wire along a line. Its foot and its top may slope. */
  const railing = (a: P3, b: P3, high: number, highEnd = high, apart = 2.4): void => {
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(1, Math.round(l / apart));
    const at = (i: number, up: number): P3 => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n + up * (high + ((highEnd - high) * i) / n), a[2] + ((b[2] - a[2]) * i) / n];
    panel(mesh, [at(0, 0), at(n, 0), at(n, 1), at(0, 1)], l / 1.4);
    bar(steel, at(0, 1), at(n, 1), 0.05);
    for (let i = 0; i <= n; i++) bar(steel, at(i, -0.06), at(i, 1), 0.055);
  };
  /** Stops people: everyone, those up on the stands, or those on the ground below them. */
  const stop = (s0: number, t0: number, s1: number, t1: number, who?: 'above' | 'below'): void => {
    const [[ax, az], [bx, bz]] = [stadiumSpot(s0, t0), stadiumSpot(s1, t1)];
    collider.addBarrierSegment(ax, az, bx, bz, who === 'above' ? base + 0.9 : undefined, who === 'below' ? base + 1.35 : undefined);
  };
  const stopBox = (s0: number, s1: number, t0: number, t1: number, who?: 'above' | 'below'): void => {
    stop(s0, t0, s1, t0, who);
    stop(s1, t0, s1, t1, who);
    stop(s1, t1, s0, t1, who);
    stop(s0, t1, s0, t0, who);
  };

  buildBenches();
  buildFrame();
  buildRamps();
  buildPressBox();
  buildBelow();
  buildScreen();
  buildFence();
  if (fieldHouse) buildFieldHouse(fieldHouse.p);
  if (stand) buildSmallHall(stand.p);
  parent.add(g);

  function buildBenches(): void {
    const [from, to] = [RAMPS[0].inner[0], RAMPS[1].inner[1]];
    box(plank, from, to, LOW - 0.07, LOW, FRONT, FIRST + 0.02, true);
    box(steel, from, to, LOW - 0.3, LOW - 0.07, FRONT, FRONT + 0.05);
    railing([from, LOW, FRONT + 0.04], [to, LOW, FRONT + 0.04], 1.07);
    for (const s of [from, to]) railing([s, LOW, FRONT + 0.04], [s, LOW, FIRST], 1.07);

    for (let i = 0; i < ROWS; i++) {
      const t = FIRST + DEEP * i;
      // The last rows run on below the press box, without benches
      const below = t + DEEP > BOX.n + 0.1;
      const parts: P2[] = below ? [[WEST, BOX.w - 0.05], [BOX.w - 0.05, BOX.e + 0.05], [BOX.e + 0.05, EAST]] : [[WEST, EAST]];
      for (const [s0, s1] of parts) {
        if (i > 0) box(plank, s0, s1, foot(i) - 0.05, foot(i), t - DEEP + 0.27, t + 0.04, true);
        // Closed below the bench: dark from below, metal from the front
        if (i < ROWS - 1) {
          box(riser, s0, s1, foot(i) + 0.02, foot(i + 1) - 0.05, t + 0.29, t + 0.31);
          box(plank, s0, s1, foot(i) + 0.02, foot(i + 1) - 0.05, t + 0.27, t + 0.29);
        }
        if (below && s0 > WEST && s1 < EAST) continue;
        // Benches, with gaps for the stairs
        const gaps = [...AISLES.map((a): P2 => [a - AISLE / 2, a + AISLE / 2]), ...(i < CENTER.rows ? [[CENTER.s - CENTER.wide / 2, CENTER.s + CENTER.wide / 2] as P2] : [])].sort((a, b) => a[0] - b[0]);
        let at = s0;
        for (const [a, b] of [...gaps, [s1, s1] as P2]) {
          if (b < s0 || a > s1) continue;
          if (a - at > 0.4) {
            box(plank, at + 0.03, a - 0.03, foot(i) + SEAT - 0.045, foot(i) + SEAT, t + 0.03, t + 0.29);
          }
          if (b > a) box(plank, a, b, foot(i) + RISE / 2 - 0.04, foot(i) + RISE / 2, t - 0.02, t + 0.27);
          at = b;
        }
      }
    }
    // Hoops to hold on to in the middle of the stairs, and handrails along the wide ones
    for (const a of AISLES) for (const i of [2, 5, 8, 11]) {
      const t = FIRST + DEEP * i - 0.1;
      const y = foot(i);
      bar(steel, [a, y, t], [a, y + 0.95, t], 0.045);
      bar(steel, [a, y + 0.95, t], [a, y + 0.95 + RISE, t + DEEP], 0.045);
      bar(steel, [a, y + RISE, t + DEEP], [a, y + 0.95 + RISE, t + DEEP], 0.045);
    }
    for (const side of [-1, 1]) {
      const s = CENTER.s + (side * CENTER.wide) / 2;
      const end = FIRST + CENTER.rows * DEEP;
      bar(steel, [s, LOW + 0.95, FIRST], [s, foot(CENTER.rows) + 0.95, end], 0.05);
      bar(steel, [s, LOW + 0.5, FIRST], [s, foot(CENTER.rows) + 0.5, end], 0.04);
      for (let i = 0; i <= CENTER.rows; i += 2) bar(steel, [s, foot(i), FIRST + DEEP * i], [s, foot(i) + 0.95, FIRST + DEEP * i], 0.05);
    }
    // Fences at both ends and along the back
    for (const s of [WEST, EAST]) {
      railing([s, LOW, FIRST], [s, foot(ROWS - 1), BACK], 1.1, 1.55);
      stop(s, FIRST + 0.25, s, BACK, 'above');
      stop(s, FIRST + 0.25, s, 44.7, 'below');
    }
    for (const [a, b] of [[WEST, LANDINGS[0][0]], [LANDINGS[1][1], EAST]]) {
      railing([a, foot(ROWS - 1) - 0.15, BACK + 0.05], [b, foot(ROWS - 1) - 0.15, BACK + 0.05], 1.75);
      stop(a, BACK + 0.05, b, BACK + 0.05, 'above');
    }
    stop(from, FRONT, to, FRONT);
    stop(from, FRONT, from, FIRST);
    stop(to, FRONT, to, FIRST);
    // Too low to walk under any farther
    stop(WEST, 44.7, EAST, 44.7, 'below');

    // Landings beside the press box
    for (const [a, b] of LANDINGS) {
      box(plank, a, b, HIGH - 0.06, HIGH, BACK - 0.02, REAR, true);
      box(steel, a, b, HIGH - 0.3, HIGH - 0.06, REAR - 0.08, REAR);
      box(plank, a, b, foot(ROWS) - 0.05, foot(ROWS), BACK - 0.3, BACK);
      const open = a < BOX.w ? a : b;
      railing([a, HIGH, REAR], [b, HIGH, REAR], 1.2, 1.2, 1.6);
      railing([open, HIGH, BACK + 0.05], [open, HIGH, REAR], 1.2);
      stop(a, REAR, b, REAR, 'above');
      stop(open, BACK + 0.05, open, REAR, 'above');
    }
  }

  function buildFrame(): void {
    const bays = 21;
    const deep = (EAST - WEST - 0.6) / bays;
    const [low, high] = [LOW - 0.32, foot(ROWS - 1) - 0.32];
    const down = -0.3;
    for (let k = 0; k <= bays; k++) {
      const s = WEST + 0.3 + k * deep;
      bar(steel, [s, low, FRONT + 0.15], [s, low, FIRST], 0.1, 0.22);
      bar(steel, [s, low, FIRST], [s, high, BACK], 0.1, 0.26);
      bar(steel, [s, down, FRONT + 0.3], [s, low, FRONT + 0.3], 0.12);
      bar(steel, [s, down, 45.2], [s, low + ((45.2 - FIRST) * (high - low)) / (BACK - FIRST), 45.2], 0.13);
      bar(steel, [s, down, BACK - 0.1], [s, high, BACK - 0.1], 0.15);
      stop(s - 0.15, BACK - 0.1, s + 0.15, BACK - 0.1, 'below');
      bar(steel, [s, 2.6, BACK - 0.1], [s, high - 0.7, 48.5], 0.07);
      if (k < bays && k % 2 === 0 && k !== 10) {
        bar(steel, [s, 0.35, BACK - 0.1], [s + deep, 4.3, BACK - 0.1], 0.08);
        bar(steel, [s + deep, 0.35, BACK - 0.1], [s, 4.3, BACK - 0.1], 0.08);
      }
    }
    bar(steel, [WEST + 0.2, high - 0.2, BACK - 0.1], [EAST - 0.2, high - 0.2, BACK - 0.1], 0.1, 0.2);
    // Under the landings and the press box, as in the photo
    const posts = [-0.8, 1.0, 2.7, 4.5, 7.5, 10.9, 12.3, 14.2, 17.1, 18.3];
    const t = REAR - 0.25;
    for (const s of posts) {
      bar(steel, [s, down, t], [s, HIGH - 0.45, t], 0.15);
      stop(s - 0.15, t, s + 0.15, t, 'below');
      bar(steel, [s, HIGH - 0.42, t], [s, foot(ROWS - 3) - 0.35, 48.3], 0.09, 0.24);
    }
    for (const [a, b] of [[-0.8, 1.0], [2.7, 4.5], [10.9, 12.3], [14.2, 17.1]]) {
      bar(steel, [a, 1.0, t], [b, 4.9, t], 0.08);
      bar(steel, [b, 1.0, t], [a, 4.9, t], 0.08);
    }
    bar(steel, [LANDINGS[0][0], HIGH - 0.42, t], [LANDINGS[1][1], HIGH - 0.42, t], 0.14, 0.26);
  }

  function buildRamps(): void {
    for (const { outer, inner } of RAMPS) {
      const half = LOW / 2;
      const [oo, oi] = outer[0] < inner[0] ? outer : [outer[1], outer[0]];
      const [io, ii] = inner[0] > outer[0] ? inner : [inner[1], inner[0]];
      const mid = (s: P2): number => (s[0] + s[1]) / 2;
      bar(plank, [mid(outer), 0, FIRST], [mid(outer), half - 0.04, TURN[0]], outer[1] - outer[0], 0.07);
      bar(plank, [mid(inner), LOW - 0.04, FIRST], [mid(inner), half - 0.04, TURN[0]], inner[1] - inner[0], 0.07);
      box(plank, Math.min(outer[0], inner[0]), Math.max(outer[1], inner[1]), half - 0.07, half, TURN[0], TURN[1], true);
      for (const s of [oo, ii]) for (const t of TURN) bar(steel, [s, -0.2, t], [s, half, t], 0.1);
      railing([oo, 0, FIRST], [oo, half, TURN[0]], 1.0);
      railing([oo, half, TURN[0]], [oo, half, TURN[1]], 1.0);
      railing([oi, 0, FIRST], [oi, half, TURN[0]], 1.0);
      railing([io, LOW, FIRST], [io, half, TURN[0]], 1.0);
      railing([ii, LOW, FIRST], [ii, half, TURN[0]], 1.0);
      railing([ii, half, TURN[0]], [ii, half, TURN[1]], 1.0);
      railing([oo, half, TURN[1]], [ii, half, TURN[1]], 1.0);
      stop(oo, FIRST, oo, TURN[1]);
      stop((oi + io) / 2, FIRST, (oi + io) / 2, TURN[0]);
      stop(ii, FIRST, ii, TURN[1]);
      stop(oo, TURN[1], ii, TURN[1]);
      stop(ii, FIRST, ii < 0 ? WEST : EAST, FIRST);
    }
  }

  function buildPressBox(): void {
    const { w, e, n, s, lo, hi } = BOX;
    box(siding, w, e, lo, hi, n, s, true);
    box(M.white, w - 0.35, e + 0.35, hi, hi + 0.26, n - 0.35, s + 0.35, true);
    box(cream, w - 0.3, e + 0.3, hi + 0.26, hi + 0.29, n - 0.3, s + 0.3);
    box(cream, 8.0, 9.5, hi + 0.29, hi + 0.62, 49.2, 50.1);
    const top = hi + 0.28;
    const [a, b, c, d] = [w - 0.3, e + 0.3, n - 0.3, s + 0.3];
    railing([a, top, d], [b, top, d], 1.1, 1.1, 1.3);
    railing([a, top, c], [b, top, c], 1.1, 1.1, 1.3);
    railing([a, top, c], [a, top, d], 1.1, 1.1, 1.3);
    railing([b, top, c], [b, top, d], 1.1, 1.1, 1.3);
    // Ends of the floor beams
    for (let x = w + 0.15; x < e; x += 1.62) box(steel, x, x + 0.12, lo - 0.26, lo, n, s + 0.06);
    // Toward the street: two air conditioners, the sign, and a plain letter where the emblem hangs
    for (const x of [5.4, 11.85]) {
      box(M.white, x - 0.63, x + 0.63, 6.05, 6.58, s, s + 0.22);
      for (let k = 0; k < 4; k++) box(black, x - 0.56, x + 0.56, 6.12 + k * 0.12, 6.18 + k * 0.12, s + 0.22, s + 0.23);
    }
    const name = signTexture('HARRY DELLA RUSSO STADIUM', { w: 1024, h: 304, bg: '#f1f1ee', fg: '#1d3b73', font: '900 82px Georgia, serif', border: '#8c9299', borderW: 8, sub: 'HOME OF THE PATRIOTS', subFont: 'bold 68px Arial, sans-serif', subColor: '#1d3b73' });
    box(M.white, 7.03, 10.27, 6.1, 7.06, s, s + 0.05);
    sign(name, 8.65, 6.58, s + 0.06, 3.24, 0.96);
    box(M.white, 8.28, 9.12, 7.36, 8.2, s, s + 0.04);
    sign(signTexture('R', { w: 256, h: 256, bg: '#f1f1ee', fg: '#a3262c', font: 'bold 190px Georgia, serif', border: '#2b4a7f', borderW: 12 }), 8.7, 7.78, s + 0.05, 0.84, 0.84);
    // Doors on the landings
    for (const [x, side] of [[w, -1], [e, 1]]) {
      const [near, far] = [x, x + side * 0.05];
      box(M.white, Math.min(near, far), Math.max(near, far), HIGH, HIGH + 2.05, 50.35, 51.3);
      box(M.darkGlass, Math.min(near, far + side * 0.01), Math.max(near, far + side * 0.01), HIGH + 1.2, HIGH + 1.75, 50.62, 50.98);
    }
    // Toward the field: a band of windows
    box(M.white, w + 0.6, e - 0.6, 6.55, 7.85, n - 0.05, n);
    for (let k = 0; k < 6; k++) box(M.darkGlass, w + 0.7 + k * 1.46, w + 2.05 + k * 1.46, 6.65, 7.75, n - 0.07, n - 0.02);
    // Loudspeaker and a lamp
    const horn = box(black, e + 0.45, e + 0.95, 8.2, 9.1, 47.6, 48.1);
    horn.rotation.z = 0.3;
    bar(steel, [16.6, HIGH - 0.4, BACK + 0.1], [16.6, 8.9, BACK + 0.1], 0.08);
    box(black, 16.35, 16.95, 8.88, 8.98, BACK - 0.05, BACK + 0.25);
    stop(w, n, e, n, 'above');
    stop(w, n, w, s, 'above');
    stop(e, n, e, s, 'above');
  }

  /** What stands below: a brick room with a blue door, the pipes beside it, two shipping containers. */
  function buildBelow(): void {
    box(brick, 10.1, 13.2, -0.3, 3.25, 47.2, 49.3, true);
    box(steel, 10.0, 13.3, 3.25, 3.35, 47.1, 49.4);
    box(blue, 11.75, 12.8, 0.3, 2.75, 49.3, 49.35);
    stopBox(10.1, 13.2, 47.2, 49.3, 'below');
    for (let k = 0; k < 4; k++) {
      const s = 13.6 + k * 0.17;
      bar(steel, [s, 0.2, 49.6], [s, 3.9, 49.6], 0.11);
      bar(steel, [s, 3.9, 49.6], [s - 0.5, 4.3, 49.0], 0.11);
    }
    for (const s of [-16.1, -8.6]) {
      box(boxcar, s - 3.03, s + 3.03, 0.05, 2.6, 50.1, 52.5, true);
      box(M.white, s - 3.03, s + 3.03, 2.6, 2.63, 50.1, 52.5);
      stopBox(s - 3.03, s + 3.03, 50.1, 52.5, 'below');
    }
  }

  /** The tall screen of tan panels behind the eastern half of the stands. */
  function buildScreen(): void {
    const [a, b, t] = [18.7, EAST, 51.85];
    box(tan, a, b, 1.85, 8.07, t - 0.06, t + 0.06, true);
    for (const y of [6.9, 5.7, 4.95, 4.25, 3.05]) box(tanEdge, a, b, y - 0.03, y + 0.03, t + 0.06, t + 0.11);
    box(tanEdge, a - 0.05, b + 0.05, 8.07, 8.13, t - 0.1, t + 0.12);
    for (const s of [a, b]) box(tan, s - 0.1, s + 0.1, 1.85, 8.07, t - 0.12, t + 0.1);
    box(steel, a, b, 1.65, 1.85, t - 0.12, t + 0.05);
    for (let s = a + 0.3; s < b; s += 3.6) {
      bar(steel, [s, -0.3, t - 0.18], [s, 7.9, t - 0.18], 0.16);
      stop(s - 0.15, t - 0.18, s + 0.15, t - 0.18, 'below');
    }
  }

  function buildFence(): void {
    const street = (s: number, t = FENCE + 1): number => getTerrainHeight(...stadiumSpot(s, t)) - base;
    const TALL = 1.85;
    // The sidewalk goes on up to the fence, and slopes down at the gates
    const WALK = 0.215;
    for (let s = CORNER; s < 99; s += 4) {
      const e = Math.min(99.1, s + 4);
      const [a, b] = [street(s, 55) + WALK, street(e, 55) + WALK];
      panel(walk, [[s, a, 54.75], [e, b, 54.75], [e, b, FENCE + 0.1], [s, a, FENCE + 0.1]], 1);
    }
    for (const s of GATES) {
      const e = PIERS[PIERS.indexOf(s) + 1];
      const [a, b] = [street(s, 55) + WALK, street(e, 55) + WALK];
      panel(walk, [[s, a, FENCE + 0.1], [e, b, FENCE + 0.1], [e, street(e, 51.9) + 0.03, 51.9], [s, street(s, 51.9) + 0.03, 51.9]], 1);
    }
    const run = (a: P2, b: P2, foot: P2, top: P2): void => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      panel(pickets, [[a[0], foot[0], a[1]], [b[0], foot[1], b[1]], [b[0], top[1], b[1]], [a[0], top[0], a[1]]], l / 1.8);
      const n = Math.max(1, Math.round(l / 2.4));
      for (let i = 1; i < n; i++) {
        const f = i / n;
        const [s, t] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
        bar(iron, [s, foot[0] + (foot[1] - foot[0]) * f - 0.1, t], [s, top[0] + (top[1] - top[0]) * f + 0.05, t], 0.07);
      }
    };
    const pier = (s: number, t: number): void => {
      const y = street(s, t + 0.9);
      box(brick, s - 0.4, s + 0.4, Math.min(-0.3, y - 0.6), y + 2.1, t - 0.4, t + 0.4, true);
      box(capStone, s - 0.48, s + 0.48, y + 2.1, y + 2.27, t - 0.48, t + 0.48, true);
    };
    PIERS.forEach((s, i) => {
      pier(s, FENCE);
      const next = PIERS[i + 1];
      if (next === undefined) return;
      const [a, b] = [s + 0.4, next - 0.4];
      if (GATES.includes(s)) {
        // Gates that stand open, higher in the middle
        const wide = b - a > 2.6 ? (b - a) / 2 : b - a;
        for (const [hinge, side] of (b - a > 2.6 ? [[a, 1], [b, -1]] : [[a, 1]]) as P2[]) {
          const y = street(hinge) + 0.06;
          const free: P2 = [hinge + side * wide * 0.16, FENCE - wide * 0.98];
          run([hinge, FENCE], free, [y, y - 0.05], [y + 1.7, y + 2.05]);
          for (const p of [[hinge, FENCE], free]) bar(iron, [p[0], y - 0.05, p[1]], [p[0], y + (p === free ? 2.05 : 1.75), p[1]], 0.08);
          stop(hinge, FENCE, ...free);
        }
        stop(s - 0.4, FENCE, a, FENCE);
        stop(b, FENCE, b + 0.4, FENCE);
        return;
      }
      const wall = !NO_WALL((a + b) / 2);
      const foot = (at: number): number => (wall ? street(at) + 0.34 : street(at) + WALK + 0.05);
      run([a, FENCE], [b, FENCE], [foot(a), foot(b)], [street(a) + TALL, street(b) + TALL]);
      stop(s, FENCE, next, FENCE);
    });
    // The wall below the fence, up to the piers where the ground begins to slope up to the gates
    for (const [s, side] of [[-41, -1], [-36.4, 1], [2.9, -1], [16.2, 1]]) {
      const [a, b] = [s + side * 0.4, s + side * 3.2];
      box(coping, Math.min(a, b), Math.max(a, b), street(s) - 0.7, street((a + b) / 2) + 0.33, FENCE - 0.25, FENCE + 0.25);
    }
    // Along the field house on Allston Street
    const aside = (t: number): number => getTerrainHeight(...stadiumSpot(CORNER - 1, t)) - base;
    for (let t = FENCE - 0.4; t > 31; t -= 7.4) {
      const end = Math.max(30.4, t - 7.4);
      run([CORNER, end], [CORNER, t], [aside(end) + 0.34, aside(t) + 0.34], [aside(end) + TALL, aside(t) + TALL]);
      stop(CORNER, end, CORNER, t);
    }
    // Notices on the piers of the main gate
    const [left, right] = [PIERS[13], PIERS[14]];
    sign(signTexture('EVENT', { w: 256, h: 288, bg: '#f4f4f1', fg: '#1d3b73', font: 'bold 70px Arial, sans-serif', sub: 'ENTRANCE', subFont: 'bold 50px Arial, sans-serif', subColor: '#1d3b73' }), left, street(left) + 1.5, FENCE + 0.415, 0.46, 0.52);
    sign(signTexture('R', { w: 256, h: 256, bg: '#f1f1ee', fg: '#a3262c', font: 'bold 190px Georgia, serif', border: '#2b4a7f', borderW: 12 }), right, street(right) + 1.5, FENCE + 0.415, 0.55, 0.55);
  }

  /** Walls and a flat roof over an outline of the city's map. Hands back the place of something on the wall nearest a spot. */
  function flatHall(outline: number[][], wall: THREE.Material, floor: number, high: number): (at: P2) => { put: (m: THREE.Material, along: number, y: number, wide: number, tall: number, out?: number) => void } {
    const p = outline.map(([x, z]) => stadiumAxes(x, z));
    const area = p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0);
    if (area < 0) p.reverse();
    const sides = p.map((a, i) => {
      const b = p[(i + 1) % p.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      return { a, b, l, u, out: [u[1], -u[0]] as P2 };
    });
    for (const { a, b, l } of sides) {
      const q = new THREE.BufferGeometry();
      const lo = floor - 0.5;
      q.setAttribute('position', new THREE.Float32BufferAttribute([b[0], lo, b[1], a[0], lo, a[1], a[0], high, a[1], b[0], high, b[1]], 3));
      q.setAttribute('uv', new THREE.Float32BufferAttribute([0, lo / 2.4, l / 2.4, lo / 2.4, l / 2.4, high / 2.4, 0, high / 2.4], 2));
      q.setIndex([0, 1, 2, 0, 2, 3]);
      q.computeVertexNormals();
      const m = new THREE.Mesh(q, wall);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      bar(M.white, [a[0], high + 0.02, a[1]], [b[0], high + 0.02, b[1]], 0.34, 0.2);
    }
    const roof = new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, -y))));
    roof.rotateX(-Math.PI / 2);
    const top = new THREE.Mesh(roof, roofing);
    top.position.y = high;
    top.castShadow = top.receiveShadow = true;
    g.add(top);
    return ([s, t]) => {
      const near = sides.map((side) => {
        const along = Math.min(side.l, Math.max(0, (s - side.a[0]) * side.u[0] + (t - side.a[1]) * side.u[1]));
        return { side, d: Math.hypot(side.a[0] + side.u[0] * along - s, side.a[1] + side.u[1] * along - t), along };
      }).sort((x, y) => x.d - y.d)[0];
      const { side } = near;
      return {
        put: (m, along, y, wide, tall, out = 0.05) => {
          const at = near.along + along;
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(wide, tall, out * 2), m);
          mesh.position.set(side.a[0] + side.u[0] * at, y + tall / 2, side.a[1] + side.u[1] * at);
          mesh.rotation.y = -Math.atan2(side.u[1], side.u[0]);
          g.add(mesh);
        },
      };
    };
  }

  function buildFieldHouse(outline: number[][]): void {
    const walls = texturedMat(blocks('#e9e4d8', '#d2ccbe'), 0.9);
    const high = 4.1;
    const on = flatHall(outline, walls, 0, high);
    const window = (s: number, t: number, y = 2.75): void => {
      const w = on([s, t]);
      w.put(M.white, 0, y - 0.06, 1.42, 0.62, 0.05);
      w.put(M.darkGlass, 0, y, 1.3, 0.5, 0.07);
    };
    const door = (s: number, t: number, wide: number): void => {
      const w = on([s, t]);
      w.put(M.white, 0, 0, wide + 0.16, 2.2, 0.05);
      for (let k = 0; k < wide / 1.0; k++) w.put(blue, -wide / 2 + 0.5 + k, 0, 0.96, 2.12, 0.08);
      w.put(M.warmWindow, 0, 2.5, 0.3, 0.16, 0.12);
    };
    // Toward the field, and high up toward the street
    for (const s of [-69.5, -65.5, -56.5, -47.5]) window(s, 43.7);
    for (const s of [-76, -68, -60, -52, -46]) window(s, 52.5, 3.05);
    for (const t of [35, 41]) window(-72.6, t);
    door(-52, 43.7, 2);
    door(-61, 43.7, 1);
    door(-72.6, 38, 1);
    door(-43.1, 48.2, 2);
    for (const s of [-78, -75.3, -65]) for (const t of [46.4, 47.7]) box(M.white, s - 0.22, s + 0.22, high, high + 0.4, t - 0.22, t + 0.22);
  }

  function buildSmallHall(outline: number[][]): void {
    const walls = texturedMat(blocks('#cdc1ae', '#b5a996'), 0.9);
    const floor = -0.12;
    const on = flatHall(outline, walls, floor - 0.2, floor + 4.0);
    // Two hatches with counters and two doors toward the track
    for (const s of [63.2, 67.0]) {
      const w = on([s, 45.2]);
      w.put(M.white, 0, floor + 1.0, 2.56, 1.46, 0.05);
      w.put(M.aluminum, 0, floor + 1.08, 2.4, 1.3, 0.07);
      w.put(plank, 0, floor + 0.96, 2.6, 0.06, 0.3);
    }
    for (const s of [60.2, 71.2]) {
      const w = on([s, 45.2]);
      w.put(M.white, 0, floor, 1.12, 2.2, 0.05);
      w.put(blue, 0, floor, 0.96, 2.12, 0.08);
    }
    box(M.white, 65.1, 65.9, floor + 4.0, floor + 4.35, 49.1, 49.9);
  }
}
