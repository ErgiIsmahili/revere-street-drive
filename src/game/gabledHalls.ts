/**
 * Churches and other long halls with a gable to the street, drawn from the map outline: the biggest box that fits into
 * it is the hall, what stands in front of that gets a gable of its own, and the rest are low wings. What a photo shows
 * (HallSpec) goes on top: doors and steps, a pediment or porch, windows, a tower.
 */
import type { BuildingData } from '../data/revereCity';
import { getFootprintElevationRange, getTerrainHeight } from '../data/elevation';
import { BRICK_TILE, CLAP_TILE, STEPS, houseFrame, rgb, wireCorners, type HouseBuilder, type HouseSite } from './revereHouses';
import { blockThings } from './houseWear';

type V2 = [number, number];
type V3 = [number, number, number];
type Rgb = [number, number, number];

/** Something on a wall: what it is, where across it (-1 to 1), how far above the floor it begins, its width and height in meters. */
type Opening = ['tall' | 'pair' | 'arch' | 'point' | 'round' | 'niche' | 'cross' | 'vent' | 'garage' | 'door', number, number, number, number];

/** What a photo shows of a church or hall. Heights count from its floor, places across the front from -1 (left) to 1 (right). */
export interface HallSpec {
  /** Height of the floor above the street side, where the steps end. */
  raise?: number;
  /** Height of the side walls. Without it a guess from the height on the map. */
  eaves?: number;
  pitch?: number;
  roof?: string;
  /** Stone walls. Otherwise siding, stucco with `stucco`, or brick with `siding: false`. */
  stone?: boolean;
  /** The middle of the roof stands higher than the sides: its share of the width, and by how many meters. */
  nave?: [number, number];
  /** Height of the low wings, or of each, the biggest first (0: a terrace with a rail, as high as the floor), and whether their roofs slope up to the hall. */
  wings?: [number | number[], 'flat' | 'lean'];
  /** Ramp from the doors down along the front to that side, and the color of its rails and those of a terrace. */
  ramp?: ['left' | 'right', string?];
  /** Double doors in the middle: how many, color, meters from one to the next, style. */
  doors?: [number, string, number?, ('storm' | 'panel' | 'half')?];
  /** Flat pillars between and beside the doors, up to the roof. */
  pilasters?: boolean;
  /** Material of the steps, also with a color, and their width in meters. */
  steps?: string;
  stepWidth?: number;
  /** Gable over the doors: half its width as a share of the front, meters out, how many columns (0: it hangs on the wall), color of its field, height of its underside. */
  porch?: [number, number, number, string?, number?];
  /** Windows and more on the front. */
  front?: Opening[];
  /** Windows along each side: what, how many, how far above the floor, width, height. */
  sides?: [Opening[0], number, number, number, number];
  /** Where, width, height (on the ridge: above it), top. */
  tower?: ['left' | 'middle' | 'right' | 'ridge', number, number, ('spire' | 'pyramid' | 'flat')?];
  /** Color of the cross on the tower or the roof. */
  cross?: string;
  /** Fields of the front in a color of their own, up to the roof: from, to, color, and from how many meters above the floor on and up to where, if not all the way. */
  fields?: [number, number, string, number?, number?][];
  /** The roof slopes down over the two ends too, instead of the gables. */
  hip?: boolean;
  /** Awnings on the front: from, to, how high above the floor their upper edge is, color, and that of the stripes. */
  awnings?: [number, number, number, string, string?][];
}

/** What it shares with the other blocks. */
interface Shared {
  wall?: string;
  /** Masonry below the floor. */
  lower?: string;
  trim?: string;
  /** Board across the front at the foot of the gable. */
  cornice?: string;
  siding?: boolean;
  stucco?: boolean;
  /** Nothing standing out from the walls. */
  flat?: boolean;
}

/** Left, right, back and front, seen from the street. */
type Plan = [number, number, number, number];

function inside(p: V2[], x: number, z: number): boolean {
  let odd = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd;
  return odd;
}

/** The biggest box in an outline that stays clear of the ones already there. Slanted corners may be cut by a hand's width. */
function biggest(p: V2[], taken: Plan[], [x0, x1, z0, z1]: Plan): Plan | null {
  const CUT = 0.45;
  const lines = (k: 0 | 1, from: number, to: number): number[] =>
    [...p.map((c) => c[k]), from, to].sort((a, b) => a - b).reduce((kept: number[], v) => (v < from || v > to || v - (kept[kept.length - 1] ?? -1e9) < 0.29 ? kept : [...kept, v]), []);
  const [xs, zs] = [lines(0, x0, x1), lines(1, z0, z1)];
  let best: Plan | null = null;
  let most = 5;
  for (const a of xs) for (const b of xs) for (const c of zs) for (const d of zs) {
    if (b - a < 1.2 || d - c < 1.2 || (b - a) * (d - c) <= most) continue;
    if (taken.some((t) => a < t[1] - 0.1 && b > t[0] + 0.1 && c < t[3] - 0.1 && d > t[2] + 0.1)) continue;
    const at = (from: number, to: number, i: number): number => from + CUT + ((to - from - 2 * CUT) * i) / 4;
    if (p.some(([x, z]) => x > a + CUT && x < b - CUT && z > c + CUT && z < d - CUT)) continue;
    if (![0, 1, 2, 3, 4].every((i) => [0, 1, 2, 3, 4].every((j) => inside(p, at(a, b, i), at(c, d, j))))) continue;
    [best, most] = [[a, b, c, d], (b - a) * (d - c)];
  }
  return best;
}

export function drawHall(h: HouseBuilder, b: BuildingData, site: HouseSite, k: HallSpec & Shared, building: BuildingData): void {
  // ---- where everything stands: x to the right and z toward the street, from the middle of the hall
  const { nx, nz } = houseFrame(b)!;
  const across = b.p.map(([x, z]): V2 => [x * nz - z * nx, x * nx + z * nz]);
  const ends = ([0, 1] as const).flatMap((i) => [Math.min(...across.map((c) => c[i])), Math.max(...across.map((c) => c[i]))]) as Plan;
  const main = biggest(across, [], ends) ?? ends;
  const [ox, oz] = [(main[0] + main[1]) / 2, (main[2] + main[3]) / 2];
  const plan = across.map(([x, z]): V2 => [x - ox, z - oz]);
  const [W, D] = [(main[1] - main[0]) / 2, (main[3] - main[2]) / 2];
  const hall: Plan = [-W, W, -D, D];
  const all: Plan = [ends[0] - ox, ends[1] - ox, ends[2] - oz, ends[3] - oz];
  // A narrower front part counts when it is wide enough for a gable. Smaller ones are wings
  const ahead = all[3] - D > 1.2 ? biggest(plan, [hall], [-W, W, D, all[3]]) : null;
  const fore = ahead && ahead[1] - ahead[0] > W * 0.7 && ahead[2] < D + 0.5 ? ahead : null;
  const taken = fore ? [hall, fore] : [hall];
  for (let next = biggest(plan, taken, all); next && taken.length < 6; next = biggest(plan, taken, all)) taken.push(next);
  const [F0, F1, , Z] = fore ?? hall;
  const [mid, half] = [(F0 + F1) / 2, (F1 - F0) / 2];

  const world = (x: number, z: number): V2 => [(x + ox) * nz + (z + oz) * nx, (z + oz) * nz - (x + ox) * nx];
  const y0 = getTerrainHeight(...world(mid, Z + 1));
  const yard = (x: number, z: number): number => getTerrainHeight(...world(x, z)) - y0;
  const low = getFootprintElevationRange(b.p).minY - y0 - 0.4;
  /** Points the drawing helpers at a wall: its middle, and the side it looks to. */
  const aim = (x: number, z: number, to: 'f' | 'l' | 'r' | 'k'): void => {
    const [u, v] = { f: [nx, nz], k: [-nx, -nz], r: [nz, -nx], l: [-nz, nx] }[to];
    h.face(...world(x, z), u, v, y0);
  };

  // ---- sizes
  const pitch = k.pitch ?? 0.6;
  const [count, doorColor, gap = 2.6, style = 'panel'] = k.doors ?? [1, '#5b2b26'];
  const [share, out, columns, field, under = 3.2] = k.porch ?? [0, 0, 0];
  const landing = k.flat ? 0 : columns ? out + 0.15 : Math.max(1.2, out);
  const wide = Math.min(half * 2, k.stepWidth ?? Math.max((count - 1) * gap + 2.8, columns ? share * half * 2 : 0));
  // The steps end before the sidewalk. Where there is no room for all of them the floor is lower
  let room = 0;
  while (room < 9 && [-0.5, 0, 0.5].every((s) => site.curb(...world(mid + s * wide, Z + room + 0.3)) >= 2)) room += 0.3;
  const [RISE, RUN] = [0.17, 0.3];
  let foot = yard(mid, Z + landing + 1.5);
  const steps = k.flat ? 0 : Math.max(0, Math.min(Math.round(((k.raise ?? 0.9) - foot) / RISE), Math.floor((room - landing) / RUN)));
  if (steps) foot = yard(mid, Z + landing + steps * RUN);
  const floor = steps ? foot + steps * RISE : Math.min(k.raise ?? 0.2, 0.2);
  const eave = floor + (k.eaves ?? Math.max(3.4, Math.min(9, (b.h - floor) * 0.62)));
  const [N, step] = k.nave ? [k.nave[0] * W, k.nave[1]] : [0, 0];
  const ridge = eave + (k.hip && !N ? Math.min(W, D) : W) * pitch + step;

  // ---- materials
  const [trim, dark] = [rgb(k.trim ?? '#f1f1ee'), rgb('#2b2e32')];
  const stone = k.stone === true;
  const siding = !stone && !k.stucco && k.siding !== false;
  const wall = rgb(k.wall ?? (siding ? '#eeeeea' : stone ? '#9b958a' : k.stucco ? '#dcd5c6' : '#a06a58'));
  const roof = k.roof ? rgb(k.roof) : rgb(`#${(b.rc ?? 0x77797c).toString(16).padStart(6, '0')}`, 0.7);
  h.age(b.ob![0], b.ob![1], false);
  wireCorners.set(building, [[-W, D], [W, D], [W, -D], [-W, -D]].map(([x, z]) => [world(x, z)[0], y0 + eave - 0.4, world(x, z)[1]]));

  /** A wall from one ground point to the next, left to right as seen from outside, as high as `ta` at the first and `tb` at the second. */
  const up = (a: V2, c: V2, from: number, ta: number, tb = ta): void => {
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const at = (t: number, y: number): V3 => [a[0] + (c[0] - a[0]) * t, y, a[1] + (c[1] - a[1]) * t];
    if (!stone && !k.stucco) {
      const [buf, t] = siding ? [h.wall, CLAP_TILE] : [h.brick, BRICK_TILE];
      return h.quad(buf, at(0, from), at(1, from), at(1, tb), at(0, ta), [0, from / t, L / t, from / t, L / t, tb / t, 0, ta / t], wall);
    }
    // Stone and stucco are pictures of one piece each, laid in rows that end at the slope
    const size = stone ? 1.5 : 3;
    const [less, more] = [Math.min(ta, tb), Math.max(ta, tb)];
    const rows = (y1: number, y2: number, cut: (y: number) => number): void => {
      const m = Math.max(1, Math.round((y2 - y1) / size));
      for (let j = 0; j < m; j++) {
        const [u, v] = [y1 + ((y2 - y1) * j) / m, y1 + ((y2 - y1) * (j + 1)) / m];
        const n = Math.max(1, Math.round((L * (1 - cut(u))) / size));
        /** Share of the row at height y, from the end where the wall is lower. */
        const s = (i: number, y: number): number => (tb >= ta ? cut(y) + ((1 - cut(y)) * i) / n : ((1 - cut(y)) * i) / n);
        for (let i = 0; i < n; i++) h.panel(stone ? 'block' : 'concrete', at(s(i, u), u), at(s(i + 1, u), u), at(s(i + 1, v), v), at(s(i, v), v), wall);
      }
    };
    if (less > from) rows(from, less, () => 0);
    if (more - less > 0.05) rows(Math.max(from, less), more, (y) => (y - less) / (more - less));
  };
  /** Masonry from the ground to the floor. */
  const sill = floor - 0.2;
  const base = (a: V2, c: V2): void => {
    if (sill <= low) return;
    if (k.lower) return h.quad(h.brick, [a[0], low, a[1]], [c[0], low, c[1]], [c[0], sill, c[1]], [a[0], sill, a[1]], [0, low, Math.hypot(c[0] - a[0], c[1] - a[1]), low, Math.hypot(c[0] - a[0], c[1] - a[1]), sill, 0, sill], rgb(k.lower));
    const n = Math.max(1, Math.round(Math.hypot(c[0] - a[0], c[1] - a[1]) / 3));
    const at = (i: number, y: number): V3 => [a[0] + ((c[0] - a[0]) * i) / n, y, a[1] + ((c[1] - a[1]) * i) / n];
    for (let i = 0; i < n; i++) h.panel('footing', at(i, low), at(i + 1, low), at(i + 1, sill), at(i, sill), rgb('#a9a69f'));
  };

  /** A box with a gable at both ends or, for the front part, only toward the street. */
  const gabled = ([x0, x1, z0, z1]: Plan, whole: boolean): void => {
    const [c, w] = [(x0 + x1) / 2, (x1 - x0) / 2];
    const n = whole ? N : 0;
    const hip = whole && k.hip === true && !n;
    const top = (x: number): number => (hip ? eave : eave + (w - Math.abs(x)) * pitch);
    for (const s of [1, -1]) {
      const [near, far]: V2[] = s > 0 ? [[x1, z1], [x1, z0]] : [[x0, z0], [x0, z1]];
      base(near, far);
      up(near, far, sill, eave);
      // Each gable in two halves, or in four with a higher middle
      for (const z of whole ? [z1, z0] : [z1]) {
        const e = s * (z === z1 ? 1 : -1);
        const slice = (a: number, b: number, more: number): void => {
          const [p, q]: V2[] = [[c + s * a, z], [c + s * b, z]];
          if (e > 0) up(p, q, sill, top(a) + more, top(b) + more);
          else up(q, p, sill, top(b) + more, top(a) + more);
        };
        slice(0, n || w, n ? step : 0);
        if (n) slice(n, w, 0);
        if (e > 0) base([c, z], [c + s * w, z]);
        else base([c + s * w, z], [c, z]);
      }
      const over = hip ? 0.6 : k.flat ? 0.05 : 0.35;
      if (hip) {
        // One slope to a side and one to an end, each up to the ridge
        const [a, d, m] = [w + over, (z1 - z0) / 2 + over, (z0 + z1) / 2];
        const t = Math.min(a, d);
        const edge = k.cornice ? rgb(k.cornice) : trim;
        const [low1, high] = [eave - over * pitch + 0.05, eave - over * pitch + 0.05 + t * pitch];
        h.plane([c + s * a, low1, m + s * d], [c + s * a, low1, m - s * d], [c + s * (a - t), high, m - s * (d - t)], [c + s * (a - t), high, m + s * (d - t)], roof, edge, 0.26);
        h.plane([c - s * a, low1, m + s * d], [c + s * a, low1, m + s * d], [c + s * (a - t), high, m + s * (d - t)], [c - s * (a - t), high, m + s * (d - t)], roof, edge, 0.26);
        continue;
      }
      const slope = (a: number, b: number, more: number, front: number): void => {
        const [ya, yb] = [top(a) + more + 0.05, top(b) + more + 0.05];
        const back = whole ? z0 - over : z0;
        const [near, far] = s > 0 ? [z1 + front, back] : [back, z1 + front];
        h.plane([c + s * a, ya, near], [c + s * a, ya, far], [c + s * b, yb, far], [c + s * b, yb, near], roof, trim, 0.26);
      };
      slope(n ? n + 0.2 : w + over, 0, n ? step : 0, over + (n ? 0.06 : 0));
      if (n) {
        slope(w + over, n, 0, over);
        const [p, q]: V2[] = s > 0 ? [[c + n, z1], [c + n, z0]] : [[c - n, z0], [c - n, z1]];
        up(p, q, top(n), top(n) + step);
        // Corner boards where the middle of the front begins
        h.box(c + s * n - 0.09, floor, z1, c + s * n + 0.09, top(n) - 0.1, z1 + 0.05, trim, 'ktb');
      }
    }
  };

  // ---- walls and roofs
  aim(0, 0, 'f');
  gabled(hall, true);
  if (fore) gabled([fore[0], fore[1], D, fore[3]], false);
  const [heights = Math.min(3, (eave - floor) * 0.6), shape = 'flat'] = k.wings ?? [];
  const wings = taken.slice(fore ? 2 : 1);
  const topOf = (i: number): number => floor + (typeof heights === 'number' ? heights : (heights[i] ?? heights[heights.length - 1]));
  const rail = (a: V3, c: V3, posts = true): void => h.railing(a, c, k.ramp?.[1] ? rgb(k.ramp[1]) : dark, k.ramp?.[1] ? 'balusters' : 'iron', 0.95, posts);
  wings.forEach(([x0, x1, z0, z1], nr) => {
    const wingTop = topOf(nr);
    const open = wingTop < floor + 1;
    const touches = (x: number, z: number, t: Plan): boolean => x > t[0] && x < t[1] && z > t[2] && z < t[3];
    const m = (z0 + z1) / 2;
    const lean = shape === 'lean' && !open ? (touches(x0 - 0.4, m, hall) ? -1 : touches(x1 + 0.4, m, hall) ? 1 : 0) : 0;
    const high = lean ? Math.min(eave - 0.1, wingTop + (x1 - x0) * pitch) : wingTop;
    const [tl, tr] = [lean < 0 ? high : wingTop, lean > 0 ? high : wingTop];
    const edges: [V2, V2, number, number, 'f' | 'l' | 'r' | 'k'][] = [
      [[x0, z1], [x1, z1], tl, tr, 'f'], [[x1, z1], [x1, z0], tr, tr, 'r'], [[x1, z0], [x0, z0], tr, tl, 'k'], [[x0, z0], [x0, z1], tl, tl, 'l'],
    ];
    for (const [a, e, ta, tb, to] of edges) {
      const [u, v] = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2];
      const [ux, uz] = { f: [0, 1], k: [0, -1], r: [1, 0], l: [-1, 0] }[to];
      if (taken.some((t) => touches(u + ux * 0.4, v + uz * 0.4, t))) continue;
      aim(0, 0, 'f');
      base(a, e);
      up(a, e, sill, ta, tb);
      if (open) {
        rail([a[0], ta, a[1]], [e[0], tb, e[1]]);
        continue;
      }
      const L = Math.hypot(e[0] - a[0], e[1] - a[1]);
      aim(u, v, to);
      const n = Math.floor(L / 3);
      for (let i = 0; i < n; i++) opening('pair', ((i + 0.5) / n - 0.5) * L, floor + 1, 1.3, 1.2);
    }
    aim(0, 0, 'f');
    const over = k.flat || open ? 0 : 0.15;
    if (open) return h.panel('concrete', [x0, wingTop, z1], [x1, wingTop, z1], [x1, wingTop, z0], [x0, wingTop, z0], rgb('#8f8d88'));
    const [l, r] = [x0 - (lean < 0 ? 0 : over), x1 + (lean > 0 ? 0 : over)];
    const [f, g] = [z1 + over, z0 - over];
    // The plane begins at its lower edge
    if (lean < 0) h.plane([r, tr + 0.08, f], [r, tr + 0.08, g], [l, tl + 0.08, g], [l, tl + 0.08, f], roof, trim, 0.22);
    else if (lean) h.plane([l, tl + 0.08, g], [l, tl + 0.08, f], [r, tr + 0.08, f], [r, tr + 0.08, g], roof, trim, 0.22);
    else h.plane([l, wingTop + 0.15, f], [r, wingTop + 0.15, f], [r, wingTop + 0.15, g], [l, wingTop + 0.15, g], rgb('#77797c'), trim, 0.3);
  });

  /** A window or something else on the wall the helpers point at. `y` is its lower edge, `z` how far out the wall is there. */
  function opening(what: Opening[0], x: number, y: number, w: number, tall: number, z = 0): void {
    const r = w / 2;
    if (what === 'round') return h.fan(x, y + tall / 2, z, r, tall / 2, trim, true);
    if (what === 'garage' || what === 'door') {
      h.hung('f', x, y, w + 0.24, tall + 0.12, 'solid', trim, 0.03, z);
      return h.hung('f', x, y, w, tall, what === 'garage' ? 'garage' : 'doorPanel', rgb('#dcdcd8'), 0.045, z);
    }
    if (what === 'cross') {
      h.box(x - w * 0.12, y, z, x + w * 0.12, y + tall, z + 0.08, trim, 'k');
      h.box(x - r, y + tall * 0.62, z, x + r, y + tall * 0.62 + w * 0.24, z + 0.08, trim, 'k');
      return;
    }
    const head = what === 'arch' || what === 'niche' ? r : what === 'point' ? w * 0.95 : 0;
    const body = tall - head;
    if (what === 'niche') {
      // A figure on a ledge in front of the dark
      h.hung('f', x, y, w, body, 'solid', dark, 0.04, z);
      h.fan(x, y + body, z, r, r, dark);
      h.box(x - r - 0.1, y - 0.16, z, x + r + 0.1, y, z + 0.4, trim, 'k');
      h.box(x - w * 0.18, y, z + 0.05, x + w * 0.18, y + tall * 0.68, z + 0.25, trim, 'kb');
      h.box(x - w * 0.09, y + tall * 0.68, z + 0.07, x + w * 0.09, y + tall * 0.84, z + 0.23, trim, 'kb');
      return;
    }
    // Tall ones have several sashes above each other
    const n = what === 'tall' || head ? Math.max(1, Math.round(body / (w * 2))) : 1;
    for (let i = 0; i < n; i++) h.panel(what === 'pair' ? 'winSmall' : what === 'vent' ? 'vent' : 'winDark', [x - r, y + (body * i) / n, z + 0.05], [x + r, y + (body * i) / n, z + 0.05], [x + r, y + (body * (i + 1)) / n, z + 0.05], [x - r, y + (body * (i + 1)) / n, z + 0.05], trim);
    if (what === 'arch') h.fan(x, y + body, z, r, r, trim);
    if (what === 'point') for (const [s, o, c] of [[1, 0.04, trim], [0.76, 0.055, rgb('#3c4854')]] as const) {
      const top: V3 = [x, y + body + head * s, z + o];
      h.quad(h.detail, [x - r * s, y + body, z + o], [x + r * s, y + body, z + o], top, top, h.cell('solid'), c);
    }
    if (what !== 'vent') h.box(x - r - 0.08, y - 0.1, z, x + r + 0.08, y, z + 0.12, trim, 'kb');
  }

  // ---- windows along the sides, above a wing where one stands
  const [sort, number, from, w, tall] = k.sides ?? ['arch', Math.round(D / 2.1), 1.4, 1.2, Math.min(3.4, eave - floor - 2)];
  for (const s of [1, -1]) {
    aim(s * W, 0, s > 0 ? 'r' : 'l');
    const beside = wings.map((t, i): [Plan, number] => [t, topOf(i)]).filter(([t]) => Math.abs((s > 0 ? t[0] : t[1]) - s * W) < 0.4);
    for (let i = 0; i < number; i++) {
      const x = ((i + 0.5) / number - 0.5) * 2 * D;
      const behind = beside.find(([t]) => -s * x > t[2] - w / 2 && -s * x < t[3] + w / 2);
      const y = behind ? Math.max(floor + from, (shape === 'lean' ? eave : behind[1]) + 0.5) : floor + from;
      const size = Math.min(tall, floor + from + tall - y);
      if (size > 0.9) opening(size < w * 1.6 ? 'tall' : sort, x, y, w, size);
    }
    const at = (x: number, z: number): V2 => world(s * (W + z), -s * x);
    if (!beside.length) blockThings(h, 2 * D, Math.min(0.3, yard(s * (W + 0.3), 0)), eave, 1, at(0, 0), (x) => site.street(...at(x, 0.3)) > 0.9 && !site.blocked(...at(x, 0.5), 0.1));
  }

  // ---- tower
  const [place, tw, th, cap = 'spire'] = k.tower ?? ['ridge', 0, 0];
  const t = tw / 2;
  const tx = place === 'ridge' ? 0 : place === 'middle' ? mid : place === 'left' ? F0 + t - 0.15 : F1 - t + 0.15;
  const tz = place === 'ridge' ? D - t - 1.5 : Z - t + (place === 'middle' ? 0.7 : 0.2);
  let peak = ridge;
  if (k.tower) {
    const [foot, top] = place === 'ridge' ? [(k.hip && !N ? Math.min(ridge, eave + (D - tz - t) * pitch) : ridge - t * pitch) - 0.2, ridge + th] : [sill, floor + th];
    aim(tx, tz, 'f');
    const corners: V2[] = [[-t, t], [t, t], [t, -t], [-t, -t]];
    corners.forEach((c, i) => {
      if (place !== 'ridge') base(c, corners[(i + 1) % 4]);
      up(c, corners[(i + 1) % 4], foot, top);
    });
    const rise = cap === 'spire' ? tw * 2.4 : cap === 'pyramid' ? tw * 0.7 : 0;
    h.box(-t - 0.15, top - 0.12, -t - 0.15, t + 0.15, top + (rise ? 0.12 : 0.5), t + 0.15, trim, rise ? '' : 't');
    if (rise) corners.forEach(([x, z], i) => {
      const [u, v] = corners[(i + 1) % 4];
      const e = 1 + 0.1 / t;
      const L = tw / 2.2;
      h.quad(h.roof, [x * e, top + 0.12, z * e], [u * e, top + 0.12, v * e], [0, top + rise, 0], [0, top + rise, 0], [0, 0, L, 0, L / 2, rise / 2.2, L / 2, rise / 2.2], roof);
    });
    else h.panel('concrete', [-t, top + 0.3, t], [t, top + 0.3, t], [t, top + 0.3, -t], [-t, top + 0.3, -t], rgb('#8b8c8c'));
    peak = top + Math.max(0.4, rise);
    // Louvers of the belfry on all four sides
    const [lw, lh] = [tw * 0.45, Math.min(tw * 0.8, th * 0.5)];
    for (const [to, dx, dz] of [['f', 0, t], ['r', t, 0], ['k', 0, -t], ['l', -t, 0]] as const) {
      aim(tx + dx, tz + dz, to);
      opening('vent', 0, top - 0.5 - lh, lw, lh);
    }
  }
  if (k.cross) {
    const c = rgb(k.cross);
    aim(k.tower ? tx : 0, k.tower ? tz : D - 1.6, 'f');
    h.box(-0.07, peak - 0.2, -0.07, 0.07, peak + 1.5, 0.07, c, 'b');
    h.box(-0.45, peak + 0.85, -0.06, 0.45, peak + 0.99, 0.06, c);
  }

  // ---- the front: doors, what is over them, windows, steps
  aim(mid, Z, 'f');
  /** How far the wall stands out at a spot: a tower in the middle is in front of the rest. */
  const wallAt = (x: number): number => (k.tower && place !== 'ridge' && Math.abs(x - (tx - mid)) < t ? tz + t - Z : 0);
  // The board ends at a tower on the corner
  if (k.cornice) h.box(place === 'left' ? tx - mid + t : -half - 0.3, eave - 0.4, 0, place === 'right' ? tx - mid - t : half + 0.3, eave + 0.08, 0.38, rgb(k.cornice), 'k');
  for (const [from1, to1, color, low1 = 0, high1 = 99] of k.fields ?? []) {
    // In two pieces where the ridge is in the middle of one
    const roofAt = (x: number): number => Math.min(floor + high1, (k.hip && !fore && !N ? eave : eave + (half - Math.abs(x)) * pitch + (!fore && Math.abs(x) < N ? step : 0)) - (high1 < 99 ? 0 : 0.02));
    const [a, c] = [from1 * half, to1 * half];
    const cuts = [a, ...[0, ...(fore ? [] : [-N, N])].filter((x) => x > a + 0.05 && x < c - 0.05).sort((x, y) => x - y), c];
    const paint = rgb(color);
    for (let i = 1; i < cuts.length; i++) {
      const [x0, x1, y] = [cuts[i - 1], cuts[i], floor + low1];
      const [ya, yb] = [roofAt(x0 + 0.01), roofAt(x1 - 0.01)];
      if (Math.min(ya, yb) < y) continue;
      if (k.stucco || stone) h.panel('solid', [x0, y, 0.025], [x1, y, 0.025], [x1, yb, 0.025], [x0, ya, 0.025], paint);
      else {
        const [buf, t] = siding ? [h.wall, CLAP_TILE] : [h.brick, BRICK_TILE];
        h.quad(buf, [x0, y, 0.025], [x1, y, 0.025], [x1, yb, 0.025], [x0, ya, 0.025], [x0 / t, y / t, x1 / t, y / t, x1 / t, yb / t, x0 / t, ya / t], paint);
      }
    }
  }
  const doorAt = (i: number): number => (i - (count - 1) / 2) * gap;
  if (k.pilasters) for (let i = 0; i <= count; i++) h.box(doorAt(i - 0.5) - 0.24, floor, 0, doorAt(i - 0.5) + 0.24, eave - 0.3, 0.1, trim, 'kb');
  for (let i = 0; i < count; i++) {
    const [x, z] = [doorAt(i), wallAt(doorAt(i))];
    h.hung('f', x, floor, 2.0, 2.6, 'solid', trim, 0.04, z);
    for (const s of [-1, 1]) h.hung('f', x + s * 0.43, floor + 0.03, 0.82, 2.35, style === 'storm' ? 'doorStorm' : style === 'half' ? 'doorHalf' : 'doorPanel', rgb(doorColor), 0.06, z);
  }
  const own: Opening[] = k.front ?? [['arch', 0, eave - floor - 0.4, Math.min(2.4, half * 0.4), Math.min(3.4, half * pitch * 0.7)], ['arch', -0.68, 1.4, 1.1, 2.6], ['arch', 0.68, 1.4, 1.1, 2.6]];
  for (const [what, at, y, wide, high] of own) opening(what, at * half, floor + y, wide, high, wallAt(at * half));
  for (const [from1, to1, y, color, stripe] of k.awnings ?? []) h.awning(stripe ? ['', color, stripe] : ['', color], [from1 * half, 0.02], [to1 * half, 0.02], floor + y, 0.5, 0.95, 0.2);
  const [kind, tone] = (k.steps ?? 'concrete').split(' ');
  const tread = rgb(tone ?? STEPS[kind]);
  const riser = tread.map((v) => v * 0.72) as Rgb;
  if (k.porch) {
    const [p, z0] = [share * half, wallAt(0)];
    const [z, y] = [z0 + out, floor + under];
    const top = y + 0.3 + p * pitch;
    h.box(-p, y, z0, p, y + 0.3, z, trim, 'k');
    h.quad(h.detail, [-p, y + 0.3, z - 0.04], [p, y + 0.3, z - 0.04], [0, top, z - 0.04], [0, top, z - 0.04], h.cell('solid'), field ? rgb(field) : wall);
    const [e, down] = [p + 0.3, y + 0.35 - 0.3 * pitch];
    h.plane([-e, down, z0], [-e, down, z + 0.2], [0, top + 0.05, z + 0.2], [0, top + 0.05, z0], roof, trim, 0.24);
    h.plane([e, down, z + 0.2], [e, down, z0], [0, top + 0.05, z0], [0, top + 0.05, z + 0.2], roof, trim, 0.24);
    for (let i = 0; i < columns; i++) {
      const x = columns > 1 ? -p + 0.25 + ((2 * p - 0.5) * i) / (columns - 1) : 0;
      h.box(x - 0.17, floor + 0.2, z - 0.42, x + 0.17, y, z - 0.08, trim, 'tb');
      h.box(x - 0.24, floor, z - 0.49, x + 0.24, floor + 0.2, z - 0.01, trim, 'b');
    }
  }
  if (steps) {
    const w = wide / 2;
    const end = landing + steps * RUN;
    const deep = Math.min(foot, low) - 0.1;
    h.box(-w, deep, 0, w, floor, landing, tread, 'kbf', 'concrete');
    for (let i = 0; i < steps; i++) {
      const [y, z] = [floor - i * RISE, landing + i * RUN];
      h.panel('solid', [-w, y - RISE, z], [w, y - RISE, z], [w, y, z], [-w, y, z], riser);
      if (i < steps - 1) h.panel('concrete', [-w, y - RISE, z + RUN], [w, y - RISE, z + RUN], [w, y - RISE, z], [-w, y - RISE, z], tread);
    }
    for (const s of [-1, 1]) {
      const [low0, low1, high1, high0]: V3[] = [[s * w, deep, landing], [s * w, foot - 0.1, end], [s * w, foot, end], [s * w, floor, landing]];
      if (s < 0) h.panel('concrete', low0, low1, high1, high0, tread);
      else h.panel('concrete', low1, low0, high0, high1, tread);
    }
    if (steps > 2) {
      const rails = Math.max(1, Math.round(wide / 3.8));
      for (let i = 0; i <= rails; i++) {
        const x = -w + 0.06 + ((wide - 0.12) * i) / rails;
        h.railing([x, floor, landing], [x, foot + RISE, end - RUN], dark, 'iron');
        if (i % rails === 0 && !(k.ramp && (i > 0) === (k.ramp[0] === 'right'))) h.railing([x, floor, 0.1], [x, floor, landing], dark, 'iron', 0.92, false);
      }
    }
    if (k.ramp) {
      // At most one in twelve where there is room, if need be in two runs, the second one back toward the steps. Steeper than one in six it is left out
      const s = k.ramp[0] === 'left' ? -1 : 1;
      const rise = floor - foot;
      const clear = (x: number, z: number): boolean => site.curb(...world(mid + s * x, Z + z)) >= 2 && !site.blocked(...world(mid + s * x, Z + 0.8), 0.3);
      let long = 0;
      while (long < rise * 12 && clear(w + long + 1.8, 2.7)) long += 0.5;
      const twice = long < rise * 9;
      const skirt = rgb('#a9a69f');
      const deck = rgb('#9a9893');
      /** From one place beside the steps to another, its back edge at depth z. */
      const run = (a: number, c: number, ya: number, yc: number, z: number): void => {
        const n = Math.max(1, Math.round(Math.abs(c - a) / 2.5));
        const at = (t: number, out: number, y = ya + (yc - ya) * t): V3 => [s * (w + a + (c - a) * t), y, z + out];
        for (let i = 0; i < n; i++) {
          const [l, r] = s * (c - a) > 0 ? [i / n, (i + 1) / n] : [(i + 1) / n, i / n];
          h.panel('porchFloor', at(l, 1.25), at(r, 1.25), at(r, 0), at(l, 0), deck);
          h.panel('concrete', at(l, 1.25, deep), at(r, 1.25, deep), at(r, 1.25), at(l, 1.25), skirt);
        }
        rail(at(0, 1.22), at(1, 1.22));
      };
      const end = w + (twice ? 1.2 : long);
      const ground = yard(mid + s * end, Z + (twice ? 2 : 0.7)) + 0.03;
      if (!twice) run(0, long, floor, ground, 0.1);
      else if (long * 2 - 1.2 > rise * 6) {
        const half = floor - ((floor - ground) * long) / (long * 2 - 1.2);
        run(0, long, floor, half, 0.1);
        run(long, 1.2, half, ground, 1.4);
        // Where it turns
        const [x0, x1] = s < 0 ? [-w - long - 1.3, -w - long] : [w + long, w + long + 1.3];
        const out = s * (w + long + 1.27);
        h.box(x0, deep, 0.1, x1, half, 2.65, skirt, s < 0 ? 'kbr' : 'kbl', 'concrete');
        rail([out, half, 0.1], [out, half, 2.62]);
        rail([s * (w + long), half, 2.62], [out, half, 2.62], false);
      }
    }
  }
}
