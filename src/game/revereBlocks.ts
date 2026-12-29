/**
 * Shops and apartment buildings, drawn from the map outline with real trim: brick walk-ups with stone
 * lintels and bracketed cornices, corner shops with flats above, plain garden apartments, attached rows
 * and newer panel-sided blocks. Churches and gabled halls are in gabledHalls.ts. The patterns come from street photos of Revere buildings; storeys come
 * from the property records where there is one.
 */
import * as THREE from 'three';
import { REVERE_CITY, type BuildingData } from '../data/revereCity';
import { getFootprintElevationRange, getTerrainHeight } from '../data/elevation';
import { byPlace, houseBarrels, pick, rand, recordFor, rgb, wireCorners, type HouseBuilder, type HouseSite } from './revereHouses';
import { drawHall, type HallSpec } from './gabledHalls';
import { blockThings } from './houseWear';
import { hasShopSign } from './shopSigns';
import { spotHash } from './wear';
import blocksFile from '../data/blockSpecs.json';

type Rgb = [number, number, number];
type Kind = 'walkup' | 'garden' | 'row' | 'modern' | 'shops' | 'strip' | 'tank' | 'church';

/** What a photo shows for one building. Anything left out follows the usual pattern for its kind. */
interface BlockSpec extends HallSpec {
  at?: [number, number];
  kind?: Kind;
  floors?: number;
  wall?: string;
  wall2?: string;
  /** Ground floor in a color of its own, under siding. Otherwise it has wall2. */
  lower?: string;
  trim?: string;
  cornice?: string;
  /** Color, or 'none'. */
  awning?: string;
  sign?: string;
  /** Sloped band of tiles or shingles around the top of the walls. */
  cap?: string;
  siding?: boolean;
  /** Direction the front faces (the building's `f`), where the map has it wrong. */
  face?: number;
  /** Plain front with a door and a row of narrow windows instead of shop windows. With 'front' nothing at all on the ground floor in front, with 'all' on no wall. */
  blank?: boolean | 'front' | 'all';
  /** Windows that are round at the top: 'all' of them, or those on the 'ground' or 'top' floor. */
  arched?: 'all' | 'ground' | 'top';
  /** Corner of a shop cut off, with its door in there: which one as seen from the front, and how many meters of each wall it takes. */
  corner?: ['left' | 'right', number];
  /** Height of the ground floor in meters. */
  ground?: number;
  /** Smooth stucco instead of brick. */
  stucco?: boolean;
  bays?: boolean;
  balconies?: boolean;
  /** Nothing standing out from the walls: no steps, porch roofs or deep cornice. For walls right beside a street. */
  flat?: boolean;
  /** Bays with a garage door instead of shop windows, counted from the right. */
  garage?: number;
  /** One outline on the map, several buildings in the photo: where each ends across the front (left to right, 0 to 1) and what it looks like. */
  parts?: [number, BlockSpec][];
}
const photoBlockAt = byPlace((blocksFile as unknown as { blocks: BlockSpec[] }).blocks, 2);

interface Look {
  kind: Kind;
  floors: number;
  /** Height of the ground floor and of each floor above it. */
  ground: number;
  floor: number;
  base: number;
  top: number;
  wall: Rgb;
  wall2: Rgb;
  lower: Rgb;
  trim: Rgb;
  stone: Rgb;
  cornice: Rgb;
  sign: Rgb;
  awning: Rgb | null;
  cap: Rgb | null;
  siding: boolean;
  stucco: boolean;
  blank: boolean;
  /** Walls with nothing on them. */
  empty: 'front' | 'all' | null;
  arched: 'all' | 'ground' | 'top' | null;
  bays: boolean;
  balconies: boolean;
  garage: number;
  flat: boolean;
  signed: boolean;
  units: number;
}

interface Wall {
  cx: number;
  cz: number;
  nx: number;
  nz: number;
  L: number;
  front: boolean;
  /** Touching the next building, so no windows. */
  party: boolean;
  /** The cut-off corner with the shop door. */
  corner?: boolean;
}

const dark = rgb('#2b2e32');

/** The two old shopping streets: Shirley Avenue, and Broadway around City Hall. */
const shoppingStreets = REVERE_CITY.roads.filter((r) => r.n === 'Shirley Avenue' || r.n === 'Broadway');

/** True when a wall looks onto a shopping street from the sidewalk. */
function facesShops(w: Wall): string | undefined {
  const [x, z] = [w.cx + w.nx * 4, w.cz + w.nz * 4];
  return shoppingStreets.find((r) => r.p.some((b, i) => {
    if (!i || (r.n === 'Broadway' && (b[1] < 850 || b[1] > 1700))) return false;
    const a = r.p[i - 1];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const [ex, ez] = [a[0] + dx * t - x, a[1] + dz * t - z];
    return Math.hypot(ex, ez) < r.w / 2 + 3 && ex * w.nx + ez * w.nz > 0;
  }))?.n;
}

const photoFor = (b: BuildingData): BlockSpec | undefined => {
  const { ob } = b.was ?? b;
  return ob && photoBlockAt(ob[0], ob[1]);
};

/** True for buildings matched to a photo, which skips every guess about what they are. */
export const isPhotoBlock = (b: BuildingData): boolean => photoFor(b) !== undefined;

/** True for the shops and apartment buildings drawn here. */
export function isBlock(b: BuildingData): boolean {
  if (!b.ob || b.tn || b.p.length < 4) return false;
  if (photoFor(b)) return true;
  const code = recordFor(b);
  // Very long buildings are drawn here only when they are known to be mid-rise apartments
  const midrise = code ? code[0] === 'G' && parseInt(code.slice(1), 10) >= 4 : b.h >= 13.5;
  const big = Math.max(b.ob[4], b.ob[5]) > (midrise ? 90 : 60);
  if (b.a === 5) return !b.br && !big && (!b.bk || (!!b.n && b.bk === 'rowhouse'));
  if (b.a === 1) {
    if (big) return false;
    if (!b.br && !b.n) return b.bk !== 'civic' && b.bk !== 'school' && b.bk !== 'church';
    return b.h >= 9.5 && (b.bk === 'restaurant' || b.bk === 'retail' || b.bk === 'cafe' || (!b.bk && !b.br));
  }
  // Homes the records list as shops with flats or as apartment buildings too tall for a house
  if (b.br || b.n || b.bk || !code) return false;
  return (b.a === 2 || b.a === 3 || b.a === 4 || b.a === 7) && ('MK'.includes(code[0]) || (code[0] === 'G' && parseInt(code.slice(1), 10) >= 4));
}

function lookOf(b: BuildingData, downtown: string | undefined, R: () => number): Look {
  const photo = b.room ? { ...photoFor(b), ...(b.room as Partial<BlockSpec>) } : photoFor(b);
  const code = recordFor(b);
  const long = Math.max(b.ob![4], b.ob![5]) * 2;
  const short = Math.min(b.ob![4], b.ob![5]) * 2;
  const units = Math.max(1, (b.ad?.match(/^[\d;]+/)?.[0].split(';').length ?? 1));
  let floors = photo?.floors ?? (code ? parseInt(code.slice(1), 10) : 0);
  if (!floors && b.a === 1 && b.h >= 13.5 && !b.n && !downtown) floors = Math.round((b.h - 1) / 3);
  if (!floors && downtown === 'Broadway') floors = R() < 0.6 ? 1 : 2; // downtown Broadway is mostly one-storey shop rows
  if (!floors) floors = b.a === 1 ? (b.h >= 12 ? 3 : b.h >= 8.5 ? 2 : 1) : Math.max(2, Math.min(4, Math.round((b.h - 0.9) / 3.15)));
  let kind: Kind;
  if (photo?.kind) kind = photo.kind;
  else if (floors >= 4 && !downtown && (b.a === 1 || b.a === 5)) kind = 'modern';
  else if (b.a === 1 || code?.[0] === 'M' || code?.[0] === 'K') kind = floors === 1 ? 'strip' : 'shops';
  else if (!code && downtown) kind = floors === 1 ? 'strip' : 'shops';
  else if (floors >= 4) kind = 'modern';
  else if (units >= 4 && long / short > 1.9) kind = 'row';
  else kind = R() < (long > 34 ? 0.3 : 0.6) ? 'walkup' : 'garden';
  const brick = pick(['#a9705c', '#b07a63', '#9d6757', '#b98a6c', '#a57564', '#c0a283', '#a86e5f', '#b59a86'], R());
  const siding = photo?.siding ?? (kind === 'modern' || (kind === 'shops' && R() < (floors > 2 ? 0.2 : 0.42)));
  const modern = kind === 'modern' ? pick([['#8d939a', '#55595f'], ['#c9ccce', '#4a4e54'], ['#d8d5cc', '#7b4a40'], ['#a9adb0', '#e4e4e0'], ['#6b7178', '#b9a58c']], R()) : null;
  const wall = photo?.wall ?? modern?.[0] ?? (siding ? pick(['#d9d4c7', '#e6e3da', '#b9bcc0', '#cdbf9f', '#9fa8a4', '#c2b7a4'], R()) : brick);
  const wall2 = photo?.wall2 ?? modern?.[1] ?? (siding ? brick : wall);
  const signed = !!(b.n || b.br) && !hasShopSign(b);
  const ground = photo?.ground ?? (kind === 'shops' ? (signed ? 4.45 : 3.7) : kind === 'strip' ? Math.max(3.6, Math.min(5, b.h - 0.9)) : kind === 'modern' ? 3.3 : 2.95);
  const floor = 2.95;
  const base = kind === 'walkup' ? 0.75 : kind === 'garden' || kind === 'row' ? 0.5 : 0;
  return {
    kind, floors, ground, floor, base, top: base + ground + (floors - 1) * floor + (kind === 'strip' ? 0.95 : kind === 'garden' || kind === 'row' ? 0.25 : 0.75),
    wall: rgb(wall), wall2: rgb(wall2), lower: rgb(photo?.lower ?? wall2),
    trim: rgb(photo?.trim ?? (kind === 'modern' ? '#7b7f85' : '#f1f1ee')),
    stone: rgb(pick(['#cfc8b8', '#d8d3c6', '#c4bcab'], R())),
    cornice: rgb(photo?.cornice ?? (kind === 'walkup' ? pick(['#d9c48e', '#efece2', '#5d4a3a', '#e9e2cc', '#4f5a55'], R()) : pick(['#efece2', '#3b3f45', '#6b3a33', '#d8d1be'], R()))),
    sign: rgb(photo?.sign ?? pick(['#26313f', '#6e2a2a', '#1f4a3c', '#3a3d42', '#23406b', '#e6e2d8'], R())),
    cap: photo?.cap ? rgb(photo.cap) : null,
    awning: photo?.awning === 'none' ? null : photo?.awning ? rgb(photo.awning) : R() < 0.42 ? rgb(pick(['#8c2f2f', '#1f4a3c', '#23406b', '#3a3d42', '#b5862f'], R())) : null,
    siding,
    stucco: photo?.stucco === true,
    blank: photo?.blank === true,
    empty: typeof photo?.blank === 'string' ? photo.blank : null,
    arched: photo?.arched ?? null,
    bays: photo?.bays ?? (kind === 'walkup' ? R() < 0.66 : kind === 'shops' && R() < 0.4),
    balconies: photo?.balconies ?? (kind === 'garden' ? R() < 0.45 : kind === 'modern' && R() < 0.6),
    garage: photo?.garage ?? 0,
    flat: photo?.flat === true,
    signed, units,
  };
}

/** Outline as straight walls, small jogs and near-straight corners removed, counterclockwise from above. */
function wallsOf(b: BuildingData, site: HouseSite, corner?: BlockSpec['corner']): { walls: Wall[]; pts: [number, number][] } {
  let pts = b.p.map((p): [number, number] => [p[0], p[1]]);
  if (Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.05) pts.pop();
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  if (area > 0) pts.reverse();
  for (let again = true; again && pts.length > 4; ) {
    again = false;
    for (let i = 0; i < pts.length && pts.length > 4; i++) {
      const [p, q, r] = [pts[(i + pts.length - 1) % pts.length], pts[i], pts[(i + 1) % pts.length]];
      const [a, c] = [Math.hypot(q[0] - p[0], q[1] - p[1]), Math.hypot(r[0] - q[0], r[1] - q[1])];
      const bend = Math.abs((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0])) / (a * c + 1e-9);
      if (a < 0.35 || (bend < 0.07 && (q[0] - p[0]) * (r[0] - q[0]) + (q[1] - p[1]) * (r[1] - q[1]) > 0)) {
        pts.splice(i, 1);
        again = true;
        break;
      }
    }
  }
  const [fx, fz] = [Math.sin(b.f ?? 0), Math.cos(b.f ?? 0)];
  let cutAt = -1;
  if (corner) {
    // The longest wall toward the front, and its end on that side
    const edge = pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return (-(q[1] - p[1]) * fx + (q[0] - p[0]) * fz) / L > 0.72 ? L : 0;
    });
    const at = (edge.indexOf(Math.max(...edge)) + (corner[0] === 'right' ? 1 : 0)) % pts.length;
    const [p, v, q] = [pts[(at + pts.length - 1) % pts.length], pts[at], pts[(at + 1) % pts.length]];
    const along = (e: [number, number]): [number, number] => {
      const L = Math.hypot(e[0] - v[0], e[1] - v[1]);
      const t = Math.min(corner[1], L * 0.45) / L;
      return [v[0] + (e[0] - v[0]) * t, v[1] + (e[1] - v[1]) * t];
    };
    pts.splice(at, 1, along(p), along(q));
    cutAt = at;
  }
  const walls = pts.map((p, i): Wall => {
    // Clockwise in x-z is counterclockwise seen from above, so the outside is on this side
    const q = pts[(i + 1) % pts.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [nx, nz] = [-(q[1] - p[1]) / L, (q[0] - p[0]) / L];
    const [cx, cz] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let hits = 0;
    for (const t of [-0.35, 0, 0.35]) if (site.blocked(cx + (q[0] - p[0]) * t + nx * 1.0, cz + (q[1] - p[1]) * t + nz * 1.0, 0.05)) hits++;
    if (i === cutAt) return { cx, cz, nx, nz, L, front: false, party: false, corner: true };
    return { cx, cz, nx, nz, L, front: nx * fx + nz * fz > 0.72, party: hits >= 2 };
  });
  if (!walls.some((w) => w.front && w.L > 2)) {
    const best = walls.reduce((a, w) => ((w.nx * fx + w.nz * fz) * Math.min(w.L, 8) > (a.nx * fx + a.nz * fz) * Math.min(a.L, 8) ? w : a));
    best.front = true;
  }
  return { walls, pts };
}

/** Fuel storage tank: the circle that best fits the map outline, with weld seams, a low cone roof and a spiral stair. */
function drawTank(h: HouseBuilder, b: BuildingData, R: () => number): void {
  // Least-squares circle x^2 + z^2 = 2ax + 2bz + c, solved about the first corner
  const [ox, oz] = b.p[0];
  const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const [px, pz] of b.p) {
    const row = [2 * (px - ox), 2 * (pz - oz), 1];
    const v = (px - ox) ** 2 + (pz - oz) ** 2;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) m[i][j] += row[i] * row[j];
      m[i][3] += row[i] * v;
    }
  }
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) {
    if (k === i) continue;
    const f = m[k][i] / m[i][i];
    for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j];
  }
  const [a, c, d] = [0, 1, 2].map((i) => m[i][3] / m[i][i]);
  const [cx, cz, r] = [ox + a, oz + c, Math.sqrt(d + a * a + c * c)];
  const ground = getFootprintElevationRange(b.p);
  const [y0, low] = [ground.avgY, ground.minY - ground.avgY - 0.4];
  const H = Math.max(9, Math.min(14.5, b.h));
  // White, but for the one that aerial photos show blue
  const top = b.rc ?? 0;
  const white = pick(['#e9e9e4', '#e2e4e2', '#dfe0da', '#ececea'], R());
  const paint = rgb((top & 255) - (top >> 16) > 60 ? `#${top.toString(16).padStart(6, '0')}` : white);
  const [seam, rust] = [paint.map((v) => v * 0.8) as Rgb, rgb('#a59a8c')];
  const n = Math.max(20, Math.round(r * 2));
  h.face(cx, cz, 0, 1, y0);
  const at = (t: number, rad: number, y: number): [number, number, number] => [Math.sin(t) * rad, y, Math.cos(t) * rad];
  const ring = (y1: number, y2: number, rad: number, tone: Rgb, rad2 = rad): void => {
    for (let i = 0; i < n; i++) {
      const [t, u] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
      h.panel('solid', at(t, rad, y1), at(u, rad, y1), at(u, rad2, y2), at(t, rad2, y2), tone);
    }
  };
  ring(low, 0.35, r + 0.25, rust);
  ring(0.3, H, r, paint);
  for (let y = 2.4; y < H - 0.5; y += 2.4) ring(y, y + 0.06, r + 0.02, seam);
  ring(H - 0.05, H + 0.16, r + 0.12, seam);
  ring(H + 0.15, H + 0.3 + r * 0.07, r + 0.1, paint.map((v) => v * 0.93) as Rgb, 0.02);
  // Spiral stair up the side, with a handrail
  const rise = 0.42;
  const steps = Math.floor((H - 0.2) / rise);
  const start = R() * Math.PI * 2;
  const step = 0.44 / r;
  const steel = rgb('#8f9498');
  for (let i = 0; i <= steps; i++) {
    const t = start + i * step;
    const y = 0.2 + i * rise;
    h.face(cx, cz, Math.sin(t), Math.cos(t), y0);
    h.box(-0.26, y, r, 0.26, y + 0.06, r + 0.8, steel, 'k');
    if (i % 3 === 0) h.box(-0.03, y, r + 0.76, 0.03, y + 1.05, r + 0.82, steel, 'b');
  }
  h.face(cx, cz, 0, 1, y0);
  for (let i = 0; i < steps; i++) {
    const [t, u, y] = [start + i * step, start + (i + 1) * step, 1.15 + i * rise];
    h.panel('solid', at(t, r + 0.82, y), at(u, r + 0.82, y + rise), at(u, r + 0.82, y + rise + 0.07), at(t, r + 0.82, y + 0.07), steel);
  }
}

function within(p: [number, number][], x: number, z: number): boolean {
  let odd = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd;
  return odd;
}

/** Height of the ground floor of a block above sea level. */
export function blockFloor(b: BuildingData): number {
  const ground = getFootprintElevationRange(b.p);
  return ground.avgY + (ground.maxY - ground.avgY) * 0.45;
}

/** The strip of an outline between two shares of its width, seen from the front. */
function sliceOf(b: BuildingData, face: number, from: number, to: number): BuildingData {
  const [rx, rz] = [Math.cos(face), -Math.sin(face)];
  const along = b.p.map((p) => p[0] * rx + p[1] * rz);
  const [lo, wide] = [Math.min(...along), Math.max(...along) - Math.min(...along)];
  let p = b.p;
  for (const [cut, side] of [[lo + wide * from, 1], [lo + wide * to, -1]]) {
    const kept: [number, number][] = [];
    p.forEach((c, i) => {
      const n = p[(i + 1) % p.length];
      const [u, v] = [(c[0] * rx + c[1] * rz - cut) * side, (n[0] * rx + n[1] * rz - cut) * side];
      if (u >= 0) kept.push(c);
      if (u * v < 0) kept.push([c[0] + ((n[0] - c[0]) * u) / (u - v), c[1] + ((n[1] - c[1]) * u) / (u - v)]);
    });
    p = kept;
  }
  const [, , ux, uz] = b.ob!;
  const span = (x: number, z: number): [number, number] => {
    const at = p.map((q) => q[0] * x + q[1] * z);
    return [(Math.max(...at) + Math.min(...at)) / 2, (Math.max(...at) - Math.min(...at)) / 2];
  };
  const [[l, hl], [w, hw]] = [span(ux, uz), span(-uz, ux)];
  return { ...b, p, ob: [l * ux - w * uz, l * uz + w * ux, ux, uz, hl, hw], was: b.was ?? b };
}

export function drawBlock(h: HouseBuilder, building: BuildingData, site: HouseSite, seed: number): void {
  const photo = photoFor(building);
  if (!photo?.parts) return drawWhole(h, building, site, seed, building);
  let from = 0;
  photo.parts.forEach(([to, look], i) => {
    const part = sliceOf(building, photo.face ?? building.f ?? 0, from, to);
    drawWhole(h, { ...part, room: { ...building.room, ...look } }, site, seed + i * 977, building);
    from = to;
  });
  // The wires go to the whole building
  const y = blockFloor(building) + 3.6;
  wireCorners.set(building, building.p.map(([x, z]) => [x, y, z]));
}

/** `outline` is the building on the map that this one is part of, or itself. */
function drawWhole(h: HouseBuilder, building: BuildingData, site: HouseSite, seed: number, outline: BuildingData): void {
  const face = photoFor(building)?.face;
  const b = face === undefined ? building : { ...building, f: face };
  const R = rand(seed);
  if (photoFor(b)?.kind === 'tank') return drawTank(h, b, R);
  const own = { ...photoFor(b), ...(b.room as Partial<BlockSpec> | undefined) };
  if (own.kind === 'church') {
    h.stucco = false;
    drawHall(h, b, site, own, building);
    h.clean = false;
    return;
  }
  const { walls, pts } = wallsOf(b, site, own.corner);
  const shopWalls = walls.filter((w) => w.L > 3 && !w.party && facesShops(w));
  const k = lookOf(b, shopWalls.length ? facesShops(shopWalls[0]) : undefined, R);
  if (k.kind === 'shops' || k.kind === 'strip') for (const w of shopWalls) w.front = true;
  const ground = getFootprintElevationRange(b.p);
  const y0 = blockFloor(b);
  const low = ground.minY - y0 - 0.4;
  const { base, top, stone, trim, wall, wall2 } = k;
  h.stucco = k.stucco;
  h.age(b.ob![0], b.ob![1], k.kind === 'modern');
  const body = k.siding ? h.wall : h.brick;
  wireCorners.set(building, pts.map(([x, z]) => [x, y0 + top - 0.5, z]));
  const floorY = (i: number): number => (i === 0 ? base : base + k.ground + (i - 1) * k.floor);

  /** A band standing out from a stretch of wall: sill courses, cornices and signs. */
  const band = (ax: number, az: number, bx: number, bz: number, lo: number, hi: number, out: number, c: Rgb): void => {
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.05) return;
    const [ox, oz] = [(-(bz - az) / L) * out, ((bx - ax) / L) * out];
    const [a, d]: [number, number][] = [[ax + ox, az + oz], [bx + ox, bz + oz]];
    h.panel('solid', [a[0], lo, a[1]], [d[0], lo, d[1]], [d[0], hi, d[1]], [a[0], hi, a[1]], c);
    h.panel('solid', [a[0], hi, a[1]], [d[0], hi, d[1]], [bx, hi, bz], [ax, hi, az], c);
    h.panel('solid', [ax, lo, az], [bx, lo, bz], [d[0], lo, d[1]], [a[0], lo, a[1]], [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7]);
    h.panel('solid', [ax, lo, az], [a[0], lo, a[1]], [a[0], hi, a[1]], [ax, hi, az], c);
    h.panel('solid', [d[0], lo, d[1]], [bx, lo, bz], [bx, hi, bz], [d[0], hi, d[1]], c);
  };
  const window = (x: number, y: number, w: number, hh: number, cell: 'win' | 'winBlind' | 'winDark' | 'winPair' | 'slider', z = 0, f = -1): void => {
    if (k.arched && f >= 0 && (k.arched === 'all' || f === (k.arched === 'top' ? k.floors - 1 : 0))) {
      // As high as the others in all
      const up = Math.min(w / 2, 0.62);
      h.hung('f', x, y, w, hh - up, cell, trim, 0.05, z);
      h.fan(x, y + hh - up, z, w / 2, up, trim);
      h.box(x - w / 2 - 0.09, y - 0.12, z, x + w / 2 + 0.09, y, z + 0.11, k.siding ? trim : stone, 'k');
      return;
    }
    h.hung('f', x, y, w, hh, cell, trim, 0.05, z);
    if (k.kind === 'modern') return;
    if (!k.siding && k.kind !== 'garden' && k.kind !== 'row') {
      h.box(x - w / 2 - 0.14, y + hh, z, x + w / 2 + 0.14, y + hh + 0.26, z + 0.07, stone, 'k');
      h.box(x - 0.1, y + hh, z, x + 0.1, y + hh + 0.33, z + 0.1, stone, 'kb');
    }
    h.box(x - w / 2 - 0.09, y - 0.12, z, x + w / 2 + 0.09, y, z + 0.11, k.siding ? trim : stone, 'k');
  };
  const anyWin = (): 'win' | 'winBlind' | 'winDark' => pick(['win', 'winBlind', 'winDark', 'win'] as const, R());

  /** Cornice along one stretch of wall, with brackets under it on the older buildings. */
  const cornice = (ax: number, az: number, bx: number, bz: number, rich: boolean): void => {
    if (k.cap) {
      const L = Math.hypot(bx - ax, bz - az);
      const [ux, uz] = [(bx - ax) / L, (bz - az) / L];
      const at = (t: number, y: number, out: number): [number, number, number] => [ax + ux * t - uz * out, y, az + uz * t + ux * out];
      const [lo, hi] = [top - 0.75, top + 0.55];
      const uv = [0, 0, L / 2.4, 0, L / 2.4, 0.55, 0, 0.55];
      h.quad(h.roof, at(-0.5, lo, 0.55), at(L + 0.5, lo, 0.55), at(L + 0.05, hi, 0.05), at(-0.05, hi, 0.05), uv, k.cap);
      band(ax - ux * 0.5, az - uz * 0.5, bx + ux * 0.5, bz + uz * 0.5, lo - 0.16, lo, 0.55, [k.cap[0] * 0.55, k.cap[1] * 0.55, k.cap[2] * 0.55]);
      // Back of the band, seen from uphill
      h.panel('solid', at(L + 0.05, top - 0.4, 0.04), at(-0.05, top - 0.4, 0.04), at(-0.05, hi, 0.04), at(L + 0.05, hi, 0.04), dark);
      return;
    }
    if (k.kind === 'garden' || k.kind === 'row') return band(ax, az, bx, bz, top - 0.05, top + 0.22, 0.3, trim);
    if (k.kind === 'modern' || k.kind === 'strip' || !rich) return band(ax, az, bx, bz, top - 0.12, top + 0.08, 0.1, rich ? k.cornice : stone);
    band(ax, az, bx, bz, top - 0.95, top - 0.72, 0.1, k.cornice);
    band(ax, az, bx, bz, top - 0.3, top + 0.1, k.flat ? 0.2 : 0.5, k.cornice);
    if (k.flat) return;
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(L / 0.85));
    const [ux, uz] = [(bx - ax) / L, (bz - az) / L];
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) * L) / n;
      const [px, pz] = [ax + ux * t, az + uz * t];
      band(px - ux * 0.09, pz - uz * 0.09, px + ux * 0.09, pz + uz * 0.09, top - 0.72, top - 0.3, 0.32, k.cornice);
    }
  };

  /** Three-sided bay from one height to the roof, with its own windows and cornice. */
  const bay = (x: number, from: number, to: number, first: number, half: number, deep: number): void => {
    const s: [number, number, number, number][] = [
      [x - half, 0, x - half * 0.58, deep], [x - half * 0.58, deep, x + half * 0.58, deep], [x + half * 0.58, deep, x + half, 0],
    ];
    s.forEach(([ax, az, bx, bz], i) => {
      h.side(body, ax, az, bx, bz, from, to, wall);
      const L = Math.hypot(bx - ax, bz - az);
      const [ux, uz] = [(bx - ax) / L, (bz - az) / L];
      const w = i === 1 ? Math.min(1.15, L * 0.7) : Math.min(0.85, L * 0.62);
      for (let f = first; f < k.floors; f++) {
        const y = floorY(f) + 0.75;
        const [m0, m1] = [L / 2 - w / 2, L / 2 + w / 2];
        const out = (t: number, yy: number): [number, number, number] => [ax + ux * t - uz * 0.05, yy, az + uz * t + ux * 0.05];
        h.panel(f % 2 ? 'winBlind' : 'win', out(m0, y), out(m1, y), out(m1, y + 1.65), out(m0, y + 1.65), trim);
        if (!k.siding) band(ax + ux * (m0 - 0.1), az + uz * (m0 - 0.1), ax + ux * (m1 + 0.1), az + uz * (m1 + 0.1), y + 1.65, y + 1.88, 0.06, stone);
        band(ax + ux * (m0 - 0.06), az + uz * (m0 - 0.06), ax + ux * (m1 + 0.06), az + uz * (m1 + 0.06), y - 0.1, y, 0.09, k.siding ? trim : stone);
      }
      cornice(ax, az, bx, bz, true);
    });
    // Close the bay underneath when it starts above the shop, and roof it
    const under: Rgb = [trim[0] * 0.8, trim[1] * 0.8, trim[2] * 0.8];
    if (from > 1) {
      h.panel('solid', [x - half, from, 0], [x + half, from, 0], [x + half * 0.58, from, deep], [x - half * 0.58, from, deep], under);
      s.forEach(([ax, az, bx, bz]) => band(ax, az, bx, bz, from - 0.02, from + 0.3, 0.05, k.cornice));
    }
    h.panel('concrete', [x - half * 0.58, top - 0.02, deep], [x + half * 0.58, top - 0.02, deep], [x + half, top - 0.02, 0], [x - half, top - 0.02, 0], rgb('#8b8c8c'));
  };

  const doorway = (x: number, y: number, grand: boolean): void => {
    if (grand) {
      h.box(x - 1.25, y, 0, x - 0.85, y + 2.75, 0.28, stone, 'kb');
      h.box(x + 0.85, y, 0, x + 1.25, y + 2.75, 0.28, stone, 'kb');
      h.box(x - 1.4, y + 2.75, 0, x + 1.4, y + 3.12, 0.4, stone, 'k');
      h.quad(h.detail, [x - 1.4, y + 3.12, 0.34], [x + 1.4, y + 3.12, 0.34], [x, y + 3.72, 0.34], [x, y + 3.72, 0.34], h.cell('solid'), stone);
      h.plane([x - 1.45, y + 3.1, 0], [x - 1.45, y + 3.1, 0.42], [x, y + 3.75, 0.42], [x, y + 3.75, 0], stone, stone, 0.08);
      h.plane([x + 1.45, y + 3.1, 0.42], [x + 1.45, y + 3.1, 0], [x, y + 3.75, 0], [x, y + 3.75, 0.42], stone, stone, 0.08);
    } else {
      h.box(x - 1.0, y + 2.45, 0, x + 1.0, y + 2.6, 0.95, trim, 'k');
    }
    h.hung('f', x, y, 1.7, 2.7, 'solid', dark, 0.03, 0);
    h.hung('f', x, y + 0.04, 1.02, 2.12, 'doorHalf', rgb(pick(['#5b2b26', '#26282b', '#3a4a3f', '#e8e6df'], R())), 0.05, 0);
    h.hung('f', x, y + 2.2, 1.5, 0.42, 'winSmall', trim, 0.05, 0);
    if (y > low + 0.25 && !k.flat) {
      const n = Math.max(1, Math.round(y / 0.18));
      for (let i = 0; i < n; i++) h.box(x - 1.15, Math.min(low, 0), 0, x + 1.15, y - (i * y) / n, 0.5 + (i + 1) * 0.3, rgb('#a9a69f'), 'kb', 'concrete');
    }
  };

  /** Shop windows between brick piers, with a sign board and sometimes an awning. */
  const shopfront = (L: number, tall: number, hole: [number, number] | null): void => {
    if (k.blank) {
      h.hung('f', 0, 0.05, 1.5, 2.6, 'shopDoor', rgb('#4b6074'), 0.05, 0);
      for (let x = 1.6; x < L / 2 - 0.6; x += 1.15) h.hung('f', x, 2.0, 0.85, 0.7, 'winDark', trim, 0.05, 0);
      h.box(-L / 2 + 0.1, tall - 0.95, 0, L / 2 - 0.1, tall - 0.16, 0.16, k.sign, 'k');
      band(-L / 2, 0, L / 2, 0, tall - 0.14, tall + 0.2, 0.75, k.cornice);
      return;
    }
    const n = Math.max(1, Math.round(L / 5.2));
    const w = L / n;
    for (let i = 0; i < n; i++) {
      const x0 = -L / 2 + i * w;
      const [a, c] = [x0 + 0.3, x0 + w - 0.3];
      // The named business has its own front in the middle
      if (hole && c > hole[0] && a < hole[1]) continue;
      const head = Math.min(2.95, tall - 0.95);
      if (i >= n - k.garage) {
        const [gw, gh] = [Math.min(3.4, c - a), Math.min(3, tall - 0.95)];
        h.hung('f', (a + c) / 2, 0.02, gw + 0.24, gh + 0.12, 'solid', dark, 0.03, 0);
        h.hung('f', (a + c) / 2, 0.02, gw, gh, 'garage', trim, 0.05, 0);
        continue;
      }
      h.panel('solid', [a, 0.02, 0.03], [c, 0.02, 0.03], [c, head, 0.03], [a, head, 0.03], dark);
      const doorAt = (i + (b.c ?? 0)) % 2 ? a + 0.62 : c - 0.62;
      const [g0, g1] = doorAt < x0 + w / 2 ? [a + 1.2, c - 0.06] : [a + 0.06, c - 1.2];
      const panes = Math.max(1, Math.round((g1 - g0) / 1.7));
      for (let j = 0; j < panes; j++) h.hung('f', g0 + ((j + 0.5) * (g1 - g0)) / panes, 0.5, (g1 - g0) / panes - 0.05, head - 0.56, 'shop', rgb('#9a9ea3'), 0.05, 0);
      h.hung('f', doorAt, 0.05, 1.02, 2.2, 'shopDoor', rgb('#9a9ea3'), 0.05, 0);
      h.hung('f', doorAt, 2.3, 1.02, Math.max(0.2, head - 2.36), 'winSmall', rgb('#9a9ea3'), 0.05, 0);
      h.box(a, 0.05, 0, c, 0.48, 0.09, k.siding ? wall2 : [wall[0] * 0.8, wall[1] * 0.8, wall[2] * 0.8], 'kb');
      if (k.awning && (i + seed) % 3 !== 0) {
        const y = head + 0.12;
        h.quad(h.detail, [a - 0.1, y - 0.55, 1.05], [c + 0.1, y - 0.55, 1.05], [c + 0.1, y + 0.35, 0.06], [a - 0.1, y + 0.35, 0.06], h.cell('solid'), k.awning);
        h.quad(h.detail, [c + 0.1, y - 0.55, 1.05], [a - 0.1, y - 0.55, 1.05], [a - 0.1, y + 0.35, 0.06], [c + 0.1, y + 0.35, 0.06], h.cell('solid'), [k.awning[0] * 0.5, k.awning[1] * 0.5, k.awning[2] * 0.5]);
        h.box(a - 0.1, y - 0.78, 1.02, c + 0.1, y - 0.55, 1.06, k.awning, 'tb');
      }
    }
    for (let i = 0; i <= n; i++) {
      const x = Math.max(-L / 2, Math.min(L / 2 - 0.02, -L / 2 + i * w));
      if (hole && x > hole[0] - 0.3 && x < hole[1] + 0.3) continue;
      h.side(body === h.wall ? h.brick : body, Math.max(-L / 2, x - 0.3), 0.12, Math.min(L / 2, x + 0.3), 0.12, Math.min(0, low), tall - 0.05, k.siding ? wall2 : wall);
    }
    for (const [a, c] of hole ? [[-L / 2 + 0.1, hole[0] - 0.2], [hole[1] + 0.2, L / 2 - 0.1]] : [[-L / 2 + 0.1, L / 2 - 0.1]]) if (c - a > 1) h.box(a, tall - 0.88, 0, c, tall - 0.16, 0.16, k.sign, 'k');
    band(-L / 2, 0, L / 2, 0, tall - 0.14, tall + 0.1, 0.26, k.cornice);
  };

  /** The shop door in a cut-off corner, and a window on each floor above it. */
  const cornerDoor = (L: number, tall: number): void => {
    const metal = rgb('#9a9ea3');
    const w = Math.min(L - 0.5, 1.7);
    h.hung('f', 0, 0.02, w, 2.9, 'solid', dark, 0.03, 0);
    h.hung('f', 0, 0.05, Math.min(1.06, w - 0.1), 2.2, 'shopDoor', metal, 0.05, 0);
    h.hung('f', 0, 2.3, Math.min(1.06, w - 0.1), 0.52, 'winSmall', metal, 0.05, 0);
    if (k.awning) {
      const [y, half] = [Math.max(2.75, Math.min(3.05, tall - 0.4)), L / 2 + 0.15];
      h.quad(h.detail, [-half, y - 0.55, 1.05], [half, y - 0.55, 1.05], [half, y + 0.35, 0.06], [-half, y + 0.35, 0.06], h.cell('solid'), k.awning);
      h.box(-half, y - 0.78, 1.02, half, y - 0.55, 1.06, k.awning, 'tb');
    } else h.box(-L / 2 + 0.05, tall - 0.88, 0, L / 2 - 0.05, tall - 0.16, 0.16, k.sign, 'k');
    for (let f = 1; f < k.floors; f++) window(0, floorY(f) + 0.75, Math.min(1, L - 0.7), 1.65, anyWin(), 0, f);
  };

  /** Where brandBuildings.ts puts the named business on this wall, so the shop windows leave room for it. */
  const holeIn = (w: Wall): [number, number] | null => {
    if (!k.signed) return null;
    const [fx, fz] = [Math.sin(b.f ?? 0), Math.cos(b.f ?? 0)];
    let best = -Infinity;
    let hole: [number, number] | null = null;
    outline.p.forEach((p, i) => {
      const q = outline.p[(i + 1) % outline.p.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.5) return;
      const s = w.nx * -(q[1] - p[1]) + w.nz * (q[0] - p[0]) < 0 ? -1 : 1;
      const [nx, nz] = [(-(q[1] - p[1]) / len) * s, ((q[0] - p[0]) / len) * s];
      const score = (nx * fx + nz * fz) * 10 + Math.min(len, 24) * 0.25;
      if (score <= best) return;
      best = score;
      const [dx, dz] = [(p[0] + q[0]) / 2 - w.cx, (p[1] + q[1]) / 2 - w.cz];
      const x = dx * w.nz - dz * w.nx;
      const half = Math.min(len * 0.88, 8.8) / 2 + 0.15;
      hole = Math.abs(dx * w.nx + dz * w.nz) < 0.6 && nx * w.nx + nz * w.nz > 0.95 ? [x - half, x + half] : null;
    });
    return hole;
  };

  for (const w of walls) {
    h.face(w.cx, w.cz, w.nx, w.nz, y0);
    const { L } = w;
    const [a, c] = [-L / 2, L / 2];
    const show = !w.party && L > 2.2;
    const front = w.front && L > 3;
    const lower = k.siding && (k.kind === 'shops' || k.kind === 'modern');

    if (lower) {
      h.side(h.brick, a, 0, c, 0, low, k.ground, k.lower);
      h.side(h.wall, a, 0, c, 0, k.ground, top, wall);
    } else h.side(body, a, 0, c, 0, low, top, wall);
    if (base > 0.3 && show) h.box(a, low, 0, c, base - 0.05, 0.05, rgb('#a9a69f'), 'kb', 'concrete');

    if (w.party) continue;
    if (w.corner && (k.kind === 'shops' || k.kind === 'strip')) {
      cornerDoor(L, k.ground);
      cornice(a, 0, c, 0, true);
      continue;
    }
    if (!w.front && L > 5) {
      const at = (x: number, z: number): [number, number] => [w.cx + w.nz * x + w.nx * z, w.cz - w.nx * x + w.nz * z];
      blockThings(h, L, Math.min(0.3, getTerrainHeight(...at(0, 0.3)) - y0), top, Math.max(1, k.floors * (k.kind === 'walkup' || k.kind === 'garden' ? 2 : 1)), [w.cx, w.cz], (x) => site.street(...at(x, 0.3)) > 0.9 && !site.blocked(...at(x, 0.5), 0.1));
      // Carts for the shop and the flats above it, along the side wall near the street
      const end = site.street(...at(L / 2 - 1, 1)) < site.street(...at(1 - L / 2, 1)) ? 1 : -1;
      const carts = k.kind === 'modern' || spotHash(w.cx, w.cz, 80) < 0.35 ? 0 : 2 + Math.floor(spotHash(w.cx, w.cz, 81) * 2.9);
      for (let i = 0; i < carts; i++) {
        const [x, z] = at(end * (L / 2 - 1.3 - i * 0.74), 0.5);
        if (i * 0.74 > L - 2.6 || site.curb(x, z) < 2 || site.blocked(x, z, 0.2)) continue;
        if (h.planning) houseBarrels.push([x, z, Math.atan2(w.nx, w.nz) + (spotHash(x, z, 82) - 0.5) * 0.3, i % 2 ? 0x26282b : i ? 0x4a2a26 : 0x1d3f8a]);
      }
    }

    if (k.empty === 'all') {
      cornice(a, 0, c, 0, front || k.kind === 'garden' || k.kind === 'row');
      continue;
    }

    if (k.kind === 'strip') {
      if (front && k.empty) {
        // Nothing but the wall
      } else if (front) {
        shopfront(L, k.ground, holeIn(w));
      } else if (show) {
        for (let x = a + 2.5; x < c - 1.5; x += 6) if (R() < 0.5) h.hung('f', x, 1.9, 1.3, 0.7, 'winSmall', trim, 0.04, 0);
        if (L > 5 && R() < 0.6) h.hung('f', a + 1.6, 0.05, 1.0, 2.15, 'doorPanel', rgb('#6a6f75'), 0.05, 0);
      }
      cornice(a, 0, c, 0, front);
      continue;
    }

    if (k.kind === 'modern') {
      // Alternating strips of siding: every other one stands forward and rises a little higher
      const n = Math.max(1, 2 * Math.round(L / 12) + 1);
      const zone = L / n;
      const deep = (front || L > 12) && !k.flat ? 0.55 : 0;
      for (let i = 0; i < n; i++) {
        const [x0, x1] = [a + i * zone, a + (i + 1) * zone];
        const fwd = i % 2 === 0 && show && deep > 0 && zone > 2.4;
        const zf = fwd ? deep : 0;
        const t = fwd ? top + 0.55 : top;
        const tone = i % 2 === 0 ? wall : wall2;
        if (fwd) {
          h.side(h.wall, x0, zf, x1, zf, k.ground, t, tone);
          h.side(h.wall, x1, zf, x1, 0, k.ground, t, tone);
          h.side(h.wall, x0, 0, x0, zf, k.ground, t, tone);
          h.panel('solid', [x0, k.ground, 0], [x1, k.ground, 0], [x1, k.ground, zf], [x0, k.ground, zf], [tone[0] * 0.6, tone[1] * 0.6, tone[2] * 0.6]);
          h.panel('concrete', [x0, t, zf], [x1, t, zf], [x1, t, -0.6], [x0, t, -0.6], rgb('#8b8c8c'));
          h.side(h.wall, x1, -0.6, x0, -0.6, top - 0.8, t, tone);
          h.side(h.wall, x0, -0.6, x0, 0, top - 0.8, t, tone);
          h.side(h.wall, x1, 0, x1, -0.6, top - 0.8, t, tone);
        } else if (i % 2) h.side(h.wall, x0, 0.02, x1, 0.02, k.ground, top, tone);
        band(x0, zf, x1, zf, t - 0.1, t + 0.1, 0.1, dark);
        if (!show) continue;
        const m = Math.max(1, Math.round(zone / 3.1));
        for (let f = 1; f < k.floors; f++) for (let j = 0; j < m; j++) {
          const x = x0 + ((j + 0.5) * zone) / m;
          const y = floorY(f) + 0.62;
          if (k.balconies && !fwd && front && j === 0 && zone > 2.4) {
            h.hung('f', x, floorY(f) + 0.12, 1.8, 2.2, 'slider', trim, 0.06, zf);
            const bw = Math.min(zone * 0.46, 1.6);
            h.box(x - bw, floorY(f) - 0.08, 0, x + bw, floorY(f) + 0.1, 1.25, dark, 'k');
            const fy = floorY(f) + 0.1;
            h.railing([x - bw, fy, 1.2], [x + bw, fy, 1.2], dark, 'iron', 1.0);
            h.railing([x - bw, fy, 0.05], [x - bw, fy, 1.2], dark, 'iron', 1.0, false);
            h.railing([x + bw, fy, 1.2], [x + bw, fy, 0.05], dark, 'iron', 1.0, false);
          } else window(x, y, Math.min(1.7, zone / m - 0.5), 1.75, f % 3 ? 'winPair' : 'slider', zf, f);
        }
      }
      if (front && !k.empty) {
        // Lobby in the middle, shop glass or plain windows beside it
        const step = 3.4;
        for (let x = a + 2; x < c - 1.6; x += step) {
          if (Math.abs(x) < 1.9) continue;
          if (k.blank) h.hung('f', x, 1.1, 1.7, 1.7, 'winPair', trim, 0.05, 0);
          else h.hung('f', x, 0.55, 2.5, 2.1, 'shop', rgb('#7b7f85'), 0.05, 0);
        }
        h.hung('f', 0, 0.02, 2.9, 2.75, 'solid', dark, 0.04, 0);
        h.hung('f', -0.62, 0.05, 1.05, 2.2, 'shopDoor', rgb('#9a9ea3'), 0.07, 0);
        h.hung('f', 0.62, 0.05, 1.05, 2.2, 'shopDoor', rgb('#9a9ea3'), 0.07, 0);
        h.box(-1.9, 2.8, 0, 1.9, 2.98, 1.5, dark, 'k');
      } else if (show && !front) for (let x = a + 2; x < c - 1.2; x += 4.4) h.hung('f', x, 1.1, 1.5, 1.2, 'winPair', trim, 0.05, 0);
      continue;
    }

    if (k.kind === 'shops') {
      if (front && k.empty) band(a, 0, c, 0, k.ground - 0.14, k.ground + 0.1, 0.26, k.cornice);
      else if (front) shopfront(L, k.ground, holeIn(w));
      else if (show && !k.signed && L > 6) for (let x = a + 3; x < c - 1.5; x += 4.6) h.hung('f', x, 1.5, 1.1, 1.2, 'winPair', trim, 0.05, 0);
      const bays = front && k.bays && L > 6.5 ? Math.max(1, Math.round(L / 7.5)) : 0;
      const taken: number[] = [];
      for (let i = 0; i < bays; i++) {
        const x = a + ((i + 0.5) * L) / bays;
        taken.push(x);
        bay(x, k.ground + 0.2, top, 1, 1.35, 0.8);
      }
      const gallery = front && k.balconies;
      if (gallery) for (let f = 1; f < k.floors; f++) {
        // One long balcony per floor, with glass doors behind it
        const y = floorY(f);
        h.box(a, y - 0.22, 0, c, y + 0.06, 1, trim, 'k');
        h.railing([a + 0.05, y + 0.06, 0.95], [c - 0.05, y + 0.06, 0.95], dark, 'iron', 0.95);
        for (let x = a + 1.6; x < c - 1; x += 3.3) h.hung('f', x, y + 0.1, 1.8, 2.1, 'slider', trim, 0.05, 0);
      }
      if (show && !gallery) {
        const n = Math.max(1, Math.round(L / (front ? 2.35 : 3.3)));
        for (let f = 1; f < k.floors; f++) for (let i = 0; i < n; i++) {
          const x = a + ((i + 0.5) * L) / n;
          if (taken.some((t) => Math.abs(t - x) < 2.0) || (!front && R() < 0.12)) continue;
          window(x, floorY(f) + 0.75, 1.0, 1.65, anyWin(), 0, f);
        }
      }
      cornice(a, 0, c, 0, front);
      continue;
    }

    // Walk-ups, garden apartments and rows
    const garden = k.kind !== 'walkup';
    const count = !front || k.empty || (L < 6 && walls.some((o) => o.front && o.L > L + 1)) ? 0 : k.kind === 'row' ? Math.max(1, Math.min(k.units, Math.floor(L / 4.4))) : Math.max(1, Math.round(L / (garden ? 15 : 14)));
    const doors = Array.from({ length: count }, (_, i) => a + ((i + 0.5) * L) / count);
    if (doors.length === 1 && L < 9.5 && k.kind === 'walkup') doors[0] = (R() < 0.5 ? -1 : 1) * L * 0.24;
    const bays: number[] = [];
    if (k.kind === 'walkup' && front && k.bays && L > 6.5) {
      const span = L / doors.length;
      for (const d of doors) {
        if (doors.length === 1 && L < 9.5) bays.push(d > 0 ? a + 1.75 : c - 1.75);
        else for (const s of [-1, 1]) bays.push(d + s * (span / 2 - 1.75));
      }
      for (const x of bays) bay(x, low, top, 0, 1.55, 0.95);
    }
    if (!garden && show) {
      band(a, 0, c, 0, base + k.ground - 0.12, base + k.ground + 0.1, 0.07, stone);
      band(a, 0, c, 0, base - 0.1, base + 0.06, 0.09, stone);
    }
    for (const x of doors) {
      if (k.kind === 'row') {
        const at = x - (L / count) * 0.22;
        h.box(at - 0.75, base + 2.3, 0, at + 0.75, base + 2.42, 0.85, trim, 'k');
        h.hung('f', at, base, 1.0, 2.1, 'doorPanel', rgb(pick(['#6b2b2a', '#26415c', '#2f4a3b', '#f1f1ee'], R())), 0.05, 0);
        h.box(at - 0.7, Math.min(0, low), 0, at + 0.7, base, 0.95, rgb('#a9a69f'), 'kb', 'concrete');
        h.box(at - 0.7, Math.min(0, low), 0.95, at + 0.7, base * 0.5, 1.25, rgb('#a9a69f'), 'kb', 'concrete');
      } else if (garden) {
        // Glass stair hall over the entrance
        h.panel('solid', [x - 1.15, base, 0.04], [x + 1.15, base, 0.04], [x + 1.15, top - 0.5, 0.04], [x - 1.15, top - 0.5, 0.04], trim);
        for (let f = 1; f < k.floors; f++) h.hung('f', x, floorY(f) - 0.2, 1.9, 1.5, 'slider', trim, 0.07, 0);
        doorway(x, base, false);
      } else doorway(x, base, true);
    }
    if (show) {
      const gap = garden ? (k.kind === 'row' ? Math.max(2.2, L / Math.max(1, count) / Math.max(2, Math.round(L / Math.max(1, count) / 3.2))) : 3.3) : front ? 2.5 : 3.2;
      const n = Math.max(1, Math.round(L / gap));
      for (let f = front && k.empty ? 1 : 0; f < k.floors; f++) for (let i = 0; i < n; i++) {
        const x = a + ((i + 0.5) * L) / n;
        if (bays.some((t) => Math.abs(t - x) < 2.1)) continue;
        const nearDoor = k.kind === 'row' ? f === 0 && doors.some((d) => Math.abs(d - (L / count) * 0.22 - x) < 1.15) : doors.some((d) => Math.abs(d - x) < (garden ? 1.95 : f === 0 ? 1.95 : 0));
        if (nearDoor) continue;
        if (!front && R() < 0.1) continue;
        const y = floorY(f) + (garden ? 0.95 : 0.75);
        if (garden && k.balconies && front && f > 0 && i % 2 === 0 && k.kind === 'garden') {
          h.hung('f', x, floorY(f) + 0.12, 1.8, 2.1, 'slider', trim, 0.05, 0);
          h.box(x - 1.35, floorY(f) - 0.08, 0, x + 1.35, floorY(f) + 0.08, 1.2, rgb('#b9b6ae'), 'k', 'concrete');
          const fy = floorY(f) + 0.08;
          h.railing([x - 1.35, fy, 1.15], [x + 1.35, fy, 1.15], dark, 'iron', 0.95);
          h.railing([x - 1.35, fy, 0.05], [x - 1.35, fy, 1.15], dark, 'iron', 0.95, false);
          h.railing([x + 1.35, fy, 1.15], [x + 1.35, fy, 0.05], dark, 'iron', 0.95, false);
        } else if (garden) window(x, y, k.kind === 'row' ? 1.25 : 1.75, 1.35, k.kind === 'row' ? 'winPair' : 'slider', 0, f);
        else window(x, y, 1.02, 1.7, anyWin(), 0, f);
      }
    }
    cornice(a, 0, c, 0, front || garden);
  }

  // ---- flat roof, a little below the top of the walls, with a few vents and units on it
  h.face(0, 0, 0, 1, y0);
  const flat = k.kind === 'garden' || k.kind === 'row' ? top + 0.2 : top - 0.35;
  const shape = pts.map((p) => new THREE.Vector2(p[0], -p[1]));
  const gray = rgb(pick(['#85868a', '#9a9a97', '#6f7175', '#b1b0ab'], R()));
  for (const [i, j, l] of THREE.ShapeUtils.triangulateShape(shape, [])) {
    const t = [pts[i], pts[j], pts[l]];
    const up = (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0]) < 0;
    const [p, q, r] = up ? t : [t[0], t[2], t[1]];
    h.quad(h.roof, [p[0], flat, p[1]], [q[0], flat, q[1]], [r[0], flat, r[1]], [r[0], flat, r[1]], [0.2, 0.2, 0.21, 0.2, 0.21, 0.21, 0.21, 0.21], gray);
  }
  const [cx, cz, ux, uz, hl, hw] = b.ob!;
  h.face(cx, cz, ux, uz, y0);
  const count = Math.min(5, Math.floor((hl * hw) / 45));
  for (let i = 0; i < count; i++) {
    const [px, pz] = [(R() - 0.5) * hw * 1.1, (R() - 0.5) * hl * 1.3];
    const vent = R() < 0.6;
    // The box around an L-shaped building is partly open air
    if (!within(pts, cx + uz * px + ux * pz, cz - ux * px + uz * pz)) continue;
    if (vent) h.box(px - 0.6, flat, pz - 0.5, px + 0.6, flat + 0.9, pz + 0.5, rgb('#b9bcbd'), 'b', 'vent');
    else h.box(px - 0.1, flat, pz - 0.1, px + 0.1, flat + 0.7, pz + 0.1, rgb('#6f7175'), 'b');
  }
  h.stucco = false;
  h.clean = false;
}
