import { courtSolids } from '../data/courts';
import { BuildingData, RevereCityData, getRoadLaneSpec } from '../data/revereCity';
import { DEPTH, Lot, Pt, STALL, StripKind, WALK, readLots } from './lotData';
import { StreetNetwork, joinStreets } from './streetNetwork';

/**
 * The way through a parking lot: from where it meets the street, along the aisles, to the door of a shop, and back
 * out again. The streets are lines on a map, but a lot is an open space with rows of parked cars in it, so this lays
 * a fine grid over the paving and looks for the easiest way across it.
 *
 * Plain math (no three.js), so it can be checked outside the browser:
 *   npm run verify:gps
 */

/** A way between the street and a spot in a lot. */
export interface LotWay {
  /** Where it meets the street: the points run from here into the lot. */
  gate: Pt;
  points: Pt[];
  length: number;
  /** What the length counts for, with tight spots and rows of parked cars weighed in. */
  cost: number;
}

/** Spots a car cannot get to, on top of what is on the grid. */
type Never = (x: number, z: number) => boolean;

/** Grid squares (m). An aisle is about 6 m wide. */
const SQUARE = 1.2;
/** How far from the place to look (m). */
const REACH = 430;
/** The middle of the car never comes closer to a wall, fence or planted island than this, and likes this much room (m). */
const CLEAR = 1.6;
const ROOMY = 3;
/** Room it likes to the ends of rows of parked cars, so that it does not cut the corner (m). */
const ROW_ENDS = 2.9;
/** Room it likes where it stops, so that it stands along the storefront rather than nose to the door (m). */
const STAND = 4.4;
/** Grids kept at hand. */
const MOST_FIELDS = 4;
/** How far a door may be from paving that a car can stand on (m). */
const TO_DOOR = 26;
/** Streets end this close to a lot that they lead into (m). */
const STREET_END = 16;
/** Between the end of a street and the paving a meter counts for this many. */
const OFF_PAVING = 2.2;
/** Entrances further from any street than this lead somewhere else (m). */
const GATE_REACH = 20;
/** Going through a row of parked cars counts for this many times its length: only where nothing else leads there. */
const THROUGH_CARS = 30;
/** The best few entrances are enough to choose from. */
const MOST_GATES = 4;
/** A door this close to the street is not worth a longer drive than this through a lot (m). */
const BY_THE_STREET = 45;
const DETOUR = 240;
/** How tight a car turns (m). */
const TURN = 4.6;

const enum Ground {
  Other,
  Paved,
  Cars,
  Solid,
}

/** The squares next to one another, straight and diagonal. */
const STEPS: [number, number, number][] = [];
for (const [i, j] of [[1, 0], [1, 1], [0, 1], [-1, 1]]) STEPS.push([i, j, Math.hypot(i, j)], [-i, -j, Math.hypot(i, j)]);

interface Field {
  x0: number;
  z0: number;
  w: number;
  h: number;
  ground: Uint8Array;
  /** Cost of each meter across a square; 0 = no way. */
  cost: Float32Array;
  /** Meters to the nearest wall, fence or planted island. */
  room: Float32Array;
  /** Scratch space for `flood`, good until it is next called. */
  work?: { cost: Float32Array; via: Int32Array; done: Uint8Array; used: number[] };
  /** Where it meets the street, and the square to stand on there. */
  gates: { at: Pt; square: number; reach: number }[];
}

/** Where a car can wait nearest to the front of a building. */
interface Door {
  x: number;
  z: number;
}

function inPolygon(x: number, z: number, p: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
  }
  return inside;
}

function toSegment(x: number, z: number, a: Pt, b: Pt): number {
  const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
  const l2 = ex * ex + ez * ez;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / l2)) : 0;
  return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t);
}

const boxOf = (p: Pt[]): Lot['box'] => {
  const box: Lot['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of p) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], z);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], z);
  }
  return box;
};
const meet = (a: Lot['box'], b: Lot['box'], by = 0): boolean => a[0] - by < b[2] && b[0] - by < a[2] && a[1] - by < b[3] && b[1] - by < a[3];

/** Fills the squares inside an outline (holes and all). */
function fill(f: Field, rings: Pt[][], what: Ground, only?: Ground): void {
  const box = boxOf(rings[0]);
  const j1 = Math.min(f.h - 1, Math.ceil((box[3] - f.z0) / SQUARE));
  for (let j = Math.max(0, Math.floor((box[1] - f.z0) / SQUARE)); j <= j1; j++) {
    const z = f.z0 + (j + 0.5) * SQUARE;
    const cross: number[] = [];
    for (const ring of rings) {
      for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const [a, b] = [ring[k], ring[i]];
        if (a[1] > z !== b[1] > z) cross.push(a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    cross.sort((a, b) => a - b);
    for (let c = 0; c + 1 < cross.length; c += 2) {
      const i1 = Math.min(f.w - 1, Math.floor((cross[c + 1] - f.x0) / SQUARE - 0.5));
      for (let i = Math.max(0, Math.ceil((cross[c] - f.x0) / SQUARE - 0.5)); i <= i1; i++) {
        if (only === undefined || f.ground[j * f.w + i] === only) f.ground[j * f.w + i] = what;
      }
    }
  }
}

/** A band along a line, such as a fence. */
function stroke(f: Field, a: Pt, b: Pt, half: number, what: Ground): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (SQUARE * 0.7)));
  const r = Math.ceil(half / SQUARE);
  for (let s = 0; s <= steps; s++) {
    const [x, z] = [a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps];
    const [ci, cj] = [Math.floor((x - f.x0) / SQUARE), Math.floor((z - f.z0) / SQUARE)];
    for (let i = Math.max(0, ci - r); i <= Math.min(f.w - 1, ci + r); i++) {
      for (let j = Math.max(0, cj - r); j <= Math.min(f.h - 1, cj + r); j++) {
        if ((i === ci && j === cj) || Math.hypot(f.x0 + (i + 0.5) * SQUARE - x, f.z0 + (j + 0.5) * SQUARE - z) <= half) f.ground[j * f.w + i] = what;
      }
    }
  }
}

/** Meters from each square to the closest one of some kind. */
function distances(f: Field, near: (g: number) => boolean): Float32Array {
  const d = new Float32Array(f.w * f.h);
  for (let i = 0; i < d.length; i++) d[i] = near(f.ground[i]) ? 0 : 1e4;
  const { w, h } = f;
  const [one, two] = [SQUARE, SQUARE * Math.SQRT2];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (i > 0) d[k] = Math.min(d[k], d[k - 1] + one);
      if (j > 0) d[k] = Math.min(d[k], d[k - w] + one, i > 0 ? d[k - w - 1] + two : 1e4, i < w - 1 ? d[k - w + 1] + two : 1e4);
    }
  }
  for (let j = h - 1; j >= 0; j--) {
    for (let i = w - 1; i >= 0; i--) {
      const k = j * w + i;
      if (i < w - 1) d[k] = Math.min(d[k], d[k + 1] + one);
      if (j < h - 1) d[k] = Math.min(d[k], d[k + w] + one, i > 0 ? d[k + w - 1] + two : 1e4, i < w - 1 ? d[k + w + 1] + two : 1e4);
    }
  }
  return d;
}

/** The cheapest first, near enough: costs are sorted into steps this wide, which is much quicker than exactly. */
const STEP = 0.5;
class Queue {
  private readonly steps: number[][] = [];
  private at = 0;
  public size = 0;

  public push(item: number, cost: number): void {
    const s = Math.max(this.at, Math.floor(cost / STEP));
    (this.steps[s] ??= []).push(item);
    this.size++;
  }

  public pop(): number {
    while (!this.steps[this.at]?.length) this.at++;
    this.size--;
    return this.steps[this.at].pop()!;
  }
}

export class LotPaths {
  private readonly fields = new Map<Lot, Field>();
  private readonly ends: Pt[] = [];
  private readonly boxes: Lot['box'][];
  private readonly doors = new Map<string, LotWay[]>();
  private readonly fronts = new Map<string, BuildingData>();

  constructor(
    private readonly city: RevereCityData,
    private readonly network: StreetNetwork
  ) {
    this.boxes = city.buildings.map((b) => boxOf(b.p));
    // Streets that simply stop: some of them lead into a lot
    const legs = new Map<string, { p: Pt; ux: number; uz: number }[]>();
    const key = (p: Pt) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
    for (const r of joinStreets(city.roads)) {
      for (let i = 0; i < r.p.length; i++) {
        for (const n of [r.p[i - 1], r.p[i + 1]]) {
          if (!n) continue;
          const len = Math.hypot(n[0] - r.p[i][0], n[1] - r.p[i][1]) || 1;
          const leg = { p: r.p[i], ux: (n[0] - r.p[i][0]) / len, uz: (n[1] - r.p[i][1]) / len };
          const here = legs.get(key(r.p[i]));
          if (here) here.push(leg);
          else legs.set(key(r.p[i]), [leg]);
        }
      }
    }
    for (const [a, b, c] of legs.values()) {
      // The way in and the way out can end in the same spot, at an angle. Two that run on into each other are one street.
      if (!c && (!b || a.ux * b.ux + a.uz * b.uz > -0.5)) this.ends.push(a.p);
    }
  }

  /** How far a spot is from the middle of the closest street that leads anywhere, and how wide that is. */
  private toStreet(x: number, z: number): { away: number; half: number } | null {
    const spot = this.network.nearest(x, z);
    return spot && { away: spot.away, half: getRoadLaneSpec(this.city.roads[spot.road]).effW / 2 };
  }

  /** The ways from the street to the front of a place, or none if it is better reached from the street itself. */
  public toDoor(x: number, z: number): LotWay[] {
    const k = `${x.toFixed(1)},${z.toFixed(1)}`;
    const had = this.doors.get(k);
    if (had) return had;
    const door = this.doorOf(x, z);
    const lot = this.lotNear(door.x, door.z, TO_DOOR);
    const street = this.toStreet(door.x, door.z);
    const curb = street ? street.away - street.half : Infinity;
    let ways = lot ? this.ways(lot, door.x, door.z, Math.min(TO_DOOR, curb - 5)) : [];
    if (street && street.away < BY_THE_STREET) ways = ways.filter((w) => w.length < DETOUR);
    this.doors.set(k, ways);
    return ways;
  }

  /** The ways from the street to where a car stands in a lot, for one that will drive off forward. None when it is not in one. */
  public toCar(x: number, z: number, heading: number): LotWay[] {
    const street = this.toStreet(x, z);
    if (street && street.away < street.half + 3) return [];
    const lot = this.lotNear(x, z, 4);
    if (!lot) return [];
    const off = this.ways(lot, x, z, 9, this.notBehind(x, z, heading));
    // Boxed in, or only a way through parked cars: turn around where it stands after all
    const ways = off.length > 0 && off[0].cost < off[0].length * 2.5 + 60 ? off : this.ways(lot, x, z, 9);
    return ways.map((w) => this.measured(w.gate, [...w.points, [x, z]], w.cost));
  }

  /** The way across a lot from a car to the front of a place in the same lot. */
  public across(x: number, z: number, heading: number, toX: number, toZ: number): LotWay | null {
    const door = this.doorOf(toX, toZ);
    const lot = this.lotNear(door.x, door.z, TO_DOOR);
    if (!lot || !this.lotNear(x, z, 4)) return null;
    const f = this.field(lot);
    const goal = this.standAt(f, door.x, door.z, TO_DOOR);
    const car = this.standAt(f, x, z, 9);
    if (goal < 0 || car < 0) return null;
    let never: Never | undefined = this.notBehind(x, z, heading);
    let { cost, via } = this.flood(f, goal, new Set([car]), 1, never);
    if (cost[car] === Infinity) {
      never = undefined;
      ({ cost, via } = this.flood(f, goal, new Set([car])));
    }
    if (cost[car] === Infinity) return null;
    return this.measured([x, z], [[x, z], ...this.trace(f, via, car, never).points], cost[car]);
  }

  /** The front of the building a spot belongs to: the middle of the wall that faces its street or lot. */
  private doorOf(x: number, z: number): Door {
    const k = `${x.toFixed(1)},${z.toFixed(1)}`;
    let b = this.fronts.get(k);
    if (!b) {
      b = this.city.buildings.find((c, i) => meet(this.boxes[i], [x, z, x, z]) && inPolygon(x, z, c.p));
      if (!b) return { x, z };
      this.fronts.set(k, b);
    }
    // A shop in a row of them is marked at its own door already
    let toWall = Infinity;
    for (let i = 0; i < b.p.length; i++) toWall = Math.min(toWall, toSegment(x, z, b.p[i], b.p[(i + 1) % b.p.length]));
    if (toWall < 2.5 || b.f === undefined) return { x, z };
    const [fx, fz] = [Math.sin(b.f), Math.cos(b.f)];
    let far = 0;
    for (let s = 1; s < 160 && inPolygon(x + fx * s, z + fz * s, b.p); s++) far = s;
    return { x: x + fx * (far + 1), z: z + fz * (far + 1) };
  }

  /** Meters from a spot in a lot to the nearest wall, fence or planted island; 0 outside the lots looked at so far. */
  public roomAt(x: number, z: number): number {
    for (const f of this.fields.values()) {
      const [i, j] = [Math.floor((x - f.x0) / SQUARE), Math.floor((z - f.z0) / SQUARE)];
      if (i >= 0 && j >= 0 && i < f.w && j < f.h && f.ground[j * f.w + i] === Ground.Paved) return f.room[j * f.w + i];
    }
    return 0;
  }

  /** Spots a car cannot get to directly: right behind it, and inside its turning circles. */
  private notBehind(x: number, z: number, heading: number): Never {
    const [fx, fz] = [Math.sin(heading), -Math.cos(heading)];
    return (px, pz) => {
      const ahead = (px - x) * fx + (pz - z) * fz;
      const side = Math.abs(-(px - x) * fz + (pz - z) * fx);
      if (ahead > 9 || ahead < -9 || side > 9) return false;
      return (ahead < -0.9 && side < 5) || Math.hypot(ahead, side - TURN) < TURN - 1.3;
    };
  }

  private lotNear(x: number, z: number, within: number): Lot | null {
    let best: Lot | null = null;
    let least = within;
    for (const lot of readLots()) {
      if (!meet(lot.box, [x, z, x, z], within)) continue;
      let d = Infinity;
      if (inPolygon(x, z, lot.rings[0])) d = 0;
      else for (let i = 0; i < lot.rings[0].length; i++) d = Math.min(d, toSegment(x, z, lot.rings[0][i], lot.rings[0][(i + 1) % lot.rings[0].length]));
      if (d < least || (d === least && best && lot.rows.length > best.rows.length)) [least, best] = [d, lot];
    }
    return best;
  }

  /** The grid over a lot and the ones that run on from it. */
  private field(lot: Lot): Field {
    const had = this.fields.get(lot);
    if (had) return had;
    const [cx, cz] = [(lot.box[0] + lot.box[2]) / 2, (lot.box[1] + lot.box[3]) / 2];
    const most: Lot['box'] = [cx - REACH, cz - REACH, cx + REACH, cz + REACH];
    const together = new Set([lot]);
    for (const a of together) for (const b of readLots()) if (!together.has(b) && meet(a.box, b.box, 3) && meet(b.box, most)) together.add(b);
    const box: Lot['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const l of together) {
      box[0] = Math.max(most[0], Math.min(box[0], l.box[0] - 6));
      box[1] = Math.max(most[1], Math.min(box[1], l.box[1] - 6));
      box[2] = Math.min(most[2], Math.max(box[2], l.box[2] + 6));
      box[3] = Math.min(most[3], Math.max(box[3], l.box[3] + 6));
    }
    const w = Math.ceil((box[2] - box[0]) / SQUARE);
    const h = Math.ceil((box[3] - box[1]) / SQUARE);
    const f: Field = { x0: box[0], z0: box[1], w, h, ground: new Uint8Array(w * h), cost: new Float32Array(w * h), room: new Float32Array(0), gates: [] };

    for (const l of together) {
      fill(f, l.rings, Ground.Paved);
      for (const d of l.drives) stroke(f, d.a, d.b, d.half, Ground.Paved);
    }
    for (const l of together) {
      for (const r of l.rows) {
        const at = (s: number, deep: number): Pt => [r.x + r.u[0] * s * STALL + r.v[0] * deep, r.z + r.u[1] * s * STALL + r.v[1] * deep];
        fill(f, [[at(0, 0), at(r.count, 0), at(r.count, DEPTH), at(0, DEPTH)]], Ground.Cars, Ground.Paved);
      }
      for (const i of l.islands) stroke(f, [i.x, i.z], [i.x, i.z], Math.max(i.a, i.b), Ground.Solid);
      for (const s of l.strips) stroke(f, s.a, s.b, s.half, s.kind <= StripKind.Path ? Ground.Solid : Ground.Paved);
      // The walk along a storefront is on the paving, a step up from it
      l.rings.forEach((ring, k) =>
        ring.forEach((p, i) => {
          if (l.edges[k][i] === '2') stroke(f, p, ring[(i + 1) % ring.length], WALK, Ground.Solid);
        })
      );
    }
    this.city.buildings.forEach((b, i) => {
      if (meet(this.boxes[i], box)) fill(f, [b.p], Ground.Solid);
    });
    for (const fence of [...(this.city.fences ?? []).map(({ p }) => p), ...courtSolids()]) {
      if (meet(boxOf(fence), box)) for (let i = 1; i < fence.length; i++) stroke(f, fence[i - 1], fence[i], 0.4, Ground.Solid);
    }

    const toSolid = distances(f, (g) => g === Ground.Solid);
    f.room = toSolid;
    const toEdge = distances(f, (g) => g !== Ground.Paved);
    for (let k = 0; k < f.cost.length; k++) {
      const g = f.ground[k];
      if (toSolid[k] < CLEAR) continue;
      if (g === Ground.Cars) f.cost[k] = THROUGH_CARS;
      // Down the middle of the aisle rather than along the bumpers
      else if (g === Ground.Paved) f.cost[k] = 1 + 1.6 / Math.max(0.6, toEdge[k]) ** 1.5 + Math.max(0, ROW_ENDS - toEdge[k]) * 2 + Math.max(0, ROOMY - toSolid[k]) * 2.2;
    }

    const gate = (x: number, z: number, reach: number) => {
      if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return;
      const street = this.toStreet(x, z);
      if (!street || street.away > street.half + GATE_REACH) return;
      const square = this.standAt(f, x, z, reach);
      if (square < 0) return;
      // Only a street that stops short of the paving may cross what is in between
      const [px, pz] = this.middle(f, square);
      f.gates.push({ at: [x, z], square, reach: Math.hypot(px - x, pz - z) < 5 ? Math.min(reach, 9) : reach });
    };
    for (const l of readLots()) if (meet(l.box, box)) for (const m of l.mouths) gate(m.x, m.z, 9);
    for (const [x, z] of this.ends) gate(x, z, STREET_END);
    if (this.fields.size >= MOST_FIELDS) this.fields.delete(this.fields.keys().next().value!);
    this.fields.set(lot, f);
    return f;
  }

  /** The square to stand on closest to a spot, or -1. */
  private standAt(f: Field, x: number, z: number, within: number): number {
    if (within <= 0) return -1;
    const r = Math.ceil(within / SQUARE);
    const [ci, cj] = [Math.floor((x - f.x0) / SQUARE), Math.floor((z - f.z0) / SQUARE)];
    let best = -1;
    let least = within;
    for (let j = Math.max(0, cj - r); j <= Math.min(f.h - 1, cj + r); j++) {
      for (let i = Math.max(0, ci - r); i <= Math.min(f.w - 1, ci + r); i++) {
        const k = j * f.w + i;
        const c = f.cost[k];
        if (c === 0) continue;
        // Not among the parked cars, if it can be helped, and not hard against a wall
        const d = Math.hypot(f.x0 + (i + 0.5) * SQUARE - x, f.z0 + (j + 0.5) * SQUARE - z) + (c >= THROUGH_CARS ? 9 : Math.max(0, STAND - f.room[k]) * 2 + Math.min(3, c - 1));
        if (d < least) [least, best] = [d, k];
      }
    }
    return best;
  }

  /**
   * The easiest way from everywhere on the grid to one square. Stops once it has been to `many` of the squares in
   * `until`, or has looked much further than the first of them.
   */
  private flood(f: Field, goal: number, until: Set<number>, many = 1, never?: Never): { cost: Float32Array; via: Int32Array } {
    const { w, h } = f;
    // The same scratch space each time: only the squares used last time have to be wiped
    f.work ??= { cost: new Float32Array(w * h).fill(Infinity), via: new Int32Array(w * h).fill(-1), done: new Uint8Array(w * h), used: [] };
    const { cost, via, done, used } = f.work;
    for (const k of used) [cost[k], via[k], done[k]] = [Infinity, -1, 0];
    used.length = 0;
    used.push(goal);
    // With a single square to find, look toward it first
    const [target] = many === 1 ? until : [-1];
    const [tx, tz] = [target % w, Math.floor(target / w)];
    const toGo = target < 0 ? () => 0 : (i: number, j: number) => Math.hypot(i - tx, j - tz) * SQUARE;
    const queue = new Queue();
    let limit = Infinity;
    cost[goal] = 0;
    queue.push(goal, 0);
    while (queue.size > 0) {
      const k = queue.pop();
      if (done[k]) continue;
      done[k] = 1;
      const c = cost[k];
      if (c > limit) break;
      if (until.has(k)) {
        if (--many <= 0) break;
        limit = Math.min(limit, c * 1.5 + 160);
      }
      const i = k % w;
      const j = (k - i) / w;
      for (let s = 0; s < STEPS.length; s++) {
        const [di, dj, len] = STEPS[s];
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
        const n = nj * w + ni;
        if (done[n] || f.cost[n] === 0) continue;
        const to = c + len * SQUARE * (f.cost[k] + f.cost[n]) * 0.5;
        if (to >= cost[n]) continue;
        if (never && n !== goal && !until.has(n) && never(f.x0 + (ni + 0.5) * SQUARE, f.z0 + (nj + 0.5) * SQUARE)) continue;
        if (cost[n] === Infinity) used.push(n);
        cost[n] = to;
        via[n] = k;
        queue.push(n, to + toGo(ni, nj));
      }
    }
    return { cost, via };
  }

  private middle(f: Field, k: number): Pt {
    const i = k % f.w;
    return [f.x0 + (i + 0.5) * SQUARE, f.z0 + ((k - i) / f.w + 0.5) * SQUARE];
  }

  /** What a straight line costs, or Infinity if there is something in the way. */
  private straight(f: Field, a: Pt, b: Pt, never?: Never): number {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / (SQUARE * 0.6)));
    let sum = 0;
    for (let s = 0; s <= n; s++) {
      const i = Math.floor((a[0] + ((b[0] - a[0]) * s) / n - f.x0) / SQUARE);
      const j = Math.floor((a[1] + ((b[1] - a[1]) * s) / n - f.z0) / SQUARE);
      const c = f.cost[j * f.w + i];
      if (!c || (never && s > 0 && s < n && never(f.x0 + (i + 0.5) * SQUARE, f.z0 + (j + 0.5) * SQUARE))) return Infinity;
      sum += c * (s === 0 || s === n ? 0.5 : 1);
    }
    return (sum / n) * len;
  }

  /** Follows the easiest way from a square to the goal, with the kinks of the grid taken out. */
  private trace(f: Field, via: Int32Array, from: number, never?: Never): { points: Pt[] } {
    const all: Pt[] = [];
    for (let k = from; k >= 0; k = via[k]) all.push(this.middle(f, k));
    const points: Pt[] = [all[0]];
    for (let i = 0; i < all.length - 1; ) {
      let to = i + 1;
      let along = 0;
      for (let j = i + 1; j < all.length && j < i + 60; j++) {
        along += this.straight(f, all[j - 1], all[j]);
        if (this.straight(f, all[i], all[j], never) <= along * 1.01 + 0.2) to = j;
      }
      points.push(all[to]);
      i = to;
    }
    return { points };
  }

  private measured(gate: Pt, points: Pt[], cost: number): LotWay {
    let length = 0;
    for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    return { gate, points, length, cost };
  }

  private ways(lot: Lot, x: number, z: number, within: number, never?: Never): LotWay[] {
    // On the street, or right beside it: laying the grid for nothing would hold up the game
    if (within <= 0) return [];
    const f = this.field(lot);
    const goal = this.standAt(f, x, z, within);
    if (goal < 0) return [];
    // Entrances next to each other are one entrance, so look for a few more than are needed
    const { cost, via } = this.flood(f, goal, new Set(f.gates.map((g) => g.square)), MOST_GATES + 2, never);
    const found = f.gates.filter((g) => cost[g.square] < Infinity).map((g) => this.easiest(f, cost, g.at, g.square, g.reach));
    if (found.length === 0) this.openEdges(f, cost, found);

    found.sort((a, b) => a.cost - b.cost);
    const out: LotWay[] = [];
    for (const g of found) {
      if (out.length >= MOST_GATES || g.cost >= THROUGH_CARS * 24) break;
      if (out.some((o) => Math.hypot(o.gate[0] - g.at[0], o.gate[1] - g.at[1]) < 12)) continue;
      out.push(this.measured(g.at, [g.at, ...this.trace(f, via, g.square, never).points], g.cost));
    }
    return out;
  }

  /** Where to come onto the paving from an entrance: not always the closest square, as that can mean doubling back. */
  private easiest(f: Field, cost: Float32Array, at: Pt, closest: number, reach: number): { at: Pt; square: number; cost: number } {
    const r = Math.ceil(reach / SQUARE);
    // An entrance on the map is where the paving begins; a street that stops may still be a few meters short of it
    const offPaving = reach < STREET_END ? OFF_PAVING * 4 : OFF_PAVING;
    const [ci, cj] = [Math.floor((at[0] - f.x0) / SQUARE), Math.floor((at[1] - f.z0) / SQUARE)];
    const value = (k: number) => {
      const [x, z] = this.middle(f, k);
      return cost[k] + Math.hypot(x - at[0], z - at[1]) * offPaving;
    };
    let square = closest;
    let least = value(closest);
    for (let j = Math.max(0, cj - r); j <= Math.min(f.h - 1, cj + r); j++) {
      for (let i = Math.max(0, ci - r); i <= Math.min(f.w - 1, ci + r); i++) {
        const k = j * f.w + i;
        if (f.ground[k] !== Ground.Paved || cost[k] === Infinity) continue;
        const v = value(k);
        if (v < least && this.isOpen(f, at, this.middle(f, k))) [least, square] = [v, k];
      }
    }
    return { at, square, cost: least };
  }

  /** Whether there is no wall, fence or row of cars on a straight line. */
  private isOpen(f: Field, a: Pt, b: Pt): boolean {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (SQUARE * 0.6));
    for (let s = 1; s < n; s++) {
      const k = Math.floor((a[1] + ((b[1] - a[1]) * s) / n - f.z0) / SQUARE) * f.w + Math.floor((a[0] + ((b[0] - a[0]) * s) / n - f.x0) / SQUARE);
      if (f.ground[k] === Ground.Solid || f.ground[k] === Ground.Cars || f.room[k] < 1.2) return false;
    }
    return true;
  }

  /** For a lot with no entrance on the map: where its paving comes up to the street. */
  private openEdges(f: Field, cost: Float32Array, found: { at: Pt; square: number; cost: number }[]): void {
    for (let k = 0; k < cost.length; k += 3) {
      if (cost[k] === Infinity || f.ground[k] !== Ground.Paved) continue;
      const [x, z] = this.middle(f, k);
      const street = this.toStreet(x, z);
      if (street && street.away < street.half + 4) found.push({ at: [x, z], square: k, cost: cost[k] });
    }
  }
}
