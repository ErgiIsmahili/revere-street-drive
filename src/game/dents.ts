/**
 * The marks that crashes leave on a car: how deep it is dented where, and where its paint is scraped. Plain math without
 * three.js, shared with the checks; carDamage.ts puts it on the car.
 *
 * Each of the four sides of a car has a small map of how far it is pushed in. Whatever is behind the outside moves along,
 * less and less the deeper it sits. So parts never trade places, no gap opens between two of them, and nobody inside
 * comes to light. Meters throughout: x to the right, y up from the road, z back from the middle, so that the nose is at -z.
 */

/** Size of the map of one side. Four of them lie on top of each other in the picture: front, rear, left, right. */
export const WIDE = 64;
export const HIGH = 16;
const FRONT = 0;
const REAR = 1;
const LEFT = 2;
const RIGHT = 3;
type Side = 0 | 1 | 2 | 3;

/** A depth of this much is white in the picture (m). */
export const DEEPEST = 0.2;
/** How far the ends and the doors can be pushed in at the most (m). Doors have people behind them. */
const END = 0.19;
const DOOR = 0.075;
/** How far in from the outside something still moves (m). */
const DOOR_REACH = 0.36;
/** How steep a dent may be. Steeper ones would fold the metal over. */
const STEEP = { end: 0.7, door: 0.36 };
/** Cracked from here on, and out from there on. */
export const CRACKED = 0.3;
export const DEAD = 0.55;

export interface CarShape {
  halfWidth: number;
  /** Where the car begins and ends. */
  nose: number;
  tail: number;
  height: number;
  /** How far the bumpers draw back toward the corners, front and rear, at WIDE places from the left to the right. */
  bulge?: readonly [ArrayLike<number>, ArrayLike<number>];
  /** The front and the rear axle, and how large the wheels are. Fenders stay clear of them. */
  axles: readonly [number, number];
  wheel: number;
}

/** The bumpers' own curve may not fall off faster than this, or bent metal could end up behind what it covers. */
const CURVE = 0.8;
export const FURTHEST = 0.5;

const clamp = (v: number, from = 0, to = 1): number => Math.min(to, Math.max(from, v));
const smooth = (v: number, from: number, to: number): number => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

export class Dents {
  /**
   * Red: how scraped it is. Green: how deep, from 0 to DEEPEST. Blue: whether the scratches run along the car. Alpha: how far
   * the bumper draws back there, from 0 to FURTHEST.
   */
  public readonly picture = new Uint8Array(WIDE * HIGH * 4 * 4);
  /** Front left, front right, rear left, rear right: 0 is whole, see CRACKED and DEAD. */
  public readonly lamps: [number, number, number, number] = [0, 0, 0, 0];
  /** Goes up with every change. */
  public version = 0;
  /** Whether there is any mark, and whether anything is pushed in. */
  public worn = false;
  public bent = false;
  private readonly depth = new Float32Array(WIDE * HIGH * 4);
  private readonly scraped = new Float32Array(WIDE * HIGH * 4);
  private readonly along = new Float32Array(WIDE * HIGH * 4);
  /** How deep each spot can get: nothing at the windows, the wheels and the road. */
  private readonly most = new Float32Array(WIDE * HIGH * 4);
  private readonly used = [false, false, false, false];
  /** How far in from the bumper things still move, at the front and at the rear. */
  private readonly reach: readonly [number, number];
  private readonly bulge: readonly [Float32Array, Float32Array];
  /** How high the maps reach (m). */
  public readonly top: number;

  /** With `deep` off, a crash only leaves scratches and broken lamps. */
  constructor(public readonly shape: CarShape, private readonly deep = true, private readonly roll: () => number = Math.random) {
    const { nose, tail, height, axles, wheel, halfWidth } = shape;
    this.top = height * 0.8;
    this.reach = [axles[0] - wheel - nose, tail - axles[1] - wheel].map((room) => clamp(room, 0.3, 0.72)) as [number, number];
    const step = (CURVE * 2 * halfWidth) / WIDE;
    this.bulge = [0, 1].map((end) => {
      const line = Float32Array.from({ length: WIDE }, (_, i) => Math.min(FURTHEST, shape.bulge?.[end][i] ?? 0));
      for (let i = 1; i < WIDE; i++) line[i] = Math.min(line[i], line[i - 1] + step);
      for (let i = WIDE - 2; i >= 0; i--) line[i] = Math.min(line[i], line[i + 1] + step);
      return line;
    }) as [Float32Array, Float32Array];
    for (let side = 0; side < 4; side++) {
      const end = side < LEFT;
      const [low, high] = [0.16, height * (end ? 0.78 : 0.6)];
      const most = end ? Math.min(END, this.reach[side as 0 | 1] * 0.31) : DOOR;
      for (let j = 0; j < HIGH; j++) for (let i = 0; i < WIDE; i++) {
        const y = this.y(j);
        let room = smooth(y, low, low + 0.14) * (1 - smooth(y, high - 0.13 * height, high));
        if (!end) for (const axle of axles) room *= smooth(Math.hypot(this.u(side as Side, i) - axle, y - wheel), wheel * 1.12, wheel * 1.7);
        this.most[this.at(side, i, j)] = most * room;
      }
    }
  }

  private at(side: number, i: number, j: number): number {
    return (side * HIGH + j) * WIDE + i;
  }

  /** Meters across the ends, or along the sides, in the middle of a square of the map. */
  private u(side: Side, i: number): number {
    const { halfWidth, nose, tail } = this.shape;
    return side < LEFT ? ((i + 0.5) / WIDE - 0.5) * 2 * halfWidth : nose + ((i + 0.5) / WIDE) * (tail - nose);
  }

  /** How far in things still move: from the front, from the rear, and from the doors. */
  public get reaches(): [number, number, number] {
    return [...this.reach, DOOR_REACH];
  }

  private y(j: number): number {
    return ((j + 0.5) / HIGH) * this.top;
  }

  /**
   * Something pushed the car toward dx, dz (a unit vector) this hard, from 0 to 1. With `x` and `z` it was at that spot;
   * a wall meets the corner that sticks out the most.
   */
  public hit(dx: number, dz: number, hard: number, x?: number, z?: number): void {
    const { nose, tail, halfWidth, axles } = this.shape;
    const { roll } = this;
    const end: Side = dz > 0 ? FRONT : REAR;
    const side: Side = dx > 0 ? LEFT : RIGHT;
    const out = side === LEFT ? -1 : 1;
    const [ends, sides] = [Math.abs(dz), Math.abs(dx)];
    const deep = hard < 0.05 ? 0 : 0.2 + 0.8 * hard ** 0.8;
    const wear = hard < 0.05 ? 0.3 : 0.5 + 0.48 * hard;
    if (ends > 0.3) {
      const flush = ends > 0.985 && x === undefined;
      if (flush) for (const at of [-0.55, 0, 0.55]) this.stamp(end, (at + (roll() - 0.5) * 0.3) * halfWidth, 0.4 + roll() * 0.2, 0.34, END * deep * (0.6 + 0.5 * roll()), wear * 0.8, 0.2);
      else this.stamp(end, x ?? out * (halfWidth - 0.24), 0.44 + roll() * 0.14, 0.42 + 0.14 * hard, END * deep * Math.min(1, ends * 1.25) * 1.35, wear, 0.25);
    }
    if (sides > 0.12) {
      // Next to a corner, or on a door when it was hit flat on the side
      const where = z ?? (ends > 0.2 ? (end === FRONT ? nose + 0.3 : tail - 0.3) : axles[0] + (0.25 + 0.5 * roll()) * (axles[1] - axles[0]));
      this.stamp(side, clamp(where, nose + 0.15, tail - 0.15), 0.5 + roll() * 0.12, 0.42 + 0.25 * sides, DOOR * deep * Math.min(1, sides * 1.6) * 1.2, wear * Math.min(1, sides * 1.6), 0.7);
    }
    // The lamps sit at the corners, and only what hits those breaks them
    const across = x ?? (ends > 0.985 ? 0 : out * halfWidth);
    const lengthways = z ?? (ends > 0.3 ? (end === FRONT ? nose : tail) : 0);
    for (let i = 0; i < 4; i++) {
      const [lx, lz] = [i & 1 ? halfWidth : -halfWidth, i < 2 ? nose : tail];
      const near = clamp(1.25 - Math.hypot((lx - across) * 0.75, lz - lengthways));
      if (hard > 0.22 && near > 0) this.lamps[i] = Math.min(1, this.lamps[i] + hard * near * (0.95 + 0.35 * roll()));
    }
    this.finish();
  }

  /** It slid along something for so many meters, with `dx`, `dz` as in hit(). */
  public slide(dx: number, dz: number, meters: number): void {
    const { nose, tail } = this.shape;
    const side: Side = dx > 0 ? LEFT : RIGHT;
    const more = Math.min(0.3, meters * 0.07);
    // Only where the doors and the bumpers bulge out the most, and each stretch of wall scratches a little higher or lower
    const lines = [0, 1].map(() => this.shape.height * (0.36 + 0.09 * this.roll()));
    if (Math.abs(dx) < 0.5) {
      const end: Side = dz > 0 ? FRONT : REAR;
      this.stamp(end, (side === LEFT ? -1 : 1) * this.shape.halfWidth * 0.75, 0.5, 0.35, 0, more, 1);
    }
    // Nose first, only the front of that side touches
    const lean = clamp(dz / 0.32, -1, 1);
    const [from, to] = [nose + (tail - nose) * Math.max(0, -lean) * 0.6, tail - (tail - nose) * Math.max(0, lean) * 0.6];
    for (let j = 0; j < HIGH; j++) {
      const y = this.y(j);
      const band = Math.max(...lines.map((line) => Math.exp(-(((y - line) / 0.08) ** 2))));
      if (band < 0.01) continue;
      for (let i = 0; i < WIDE; i++) {
        const u = this.u(side, i);
        const k = this.at(side, i, j);
        const add = more * band * smooth(u, from, from + 0.7) * (1 - smooth(u, to - 0.9, to));
        this.scraped[k] = Math.max(this.scraped[k], Math.min(0.68, this.scraped[k] + add));
        this.along[k] = Math.max(this.along[k], add > 0 ? 1 : 0);
      }
    }
    this.finish();
  }

  /** One dent with its creases, which no two crashes share, and the scratches around it. */
  private stamp(side: Side, u0: number, y0: number, radius: number, deep: number, wear: number, along: number): void {
    const { roll } = this;
    const waves = [0, 1, 2].map((i) => {
      const turn = roll() * Math.PI;
      const much = (11 + 9 * i) * (0.8 + 0.4 * roll());
      return [Math.cos(turn) * much, Math.sin(turn) * much, roll() * 6.28, 0.5 / (i + 1)];
    });
    for (let j = 0; j < HIGH; j++) for (let i = 0; i < WIDE; i++) {
      const [du, dy] = [this.u(side, i) - u0, (this.y(j) - y0) * 1.25];
      const far = Math.hypot(du, dy) / radius;
      if (far > 1.5) continue;
      const k = this.at(side, i, j);
      // Folded metal has edges, not waves
      let crease = 0;
      for (const [a, b, c, loud] of waves) crease += (1 - 2 * Math.abs(Math.sin(a * du + b * dy + c))) * loud;
      if (deep > 0 && this.deep) {
        const push = deep * (1 - smooth(far, 0.15, 1)) * (1 + 0.65 * crease);
        const { [k]: most } = this.most;
        if (push > 0 && most > 0) this.depth[k] += Math.min(push, most) * (1 - this.depth[k] / most);
      }
      const scratched = wear * (1 - smooth(far, 0.3, 1.35)) * (0.85 + 0.3 * crease);
      if (scratched <= 0.01) continue;
      this.scraped[k] = clamp(this.scraped[k] + scratched * (1 - this.scraped[k]), 0, 0.95);
      this.along[k] = Math.max(this.along[k], along);
    }
  }

  private finish(): void {
    const { depth, scraped, along, picture } = this;
    for (let side = 0; side < 4; side++) {
      this.used[side] = this.limit(side as Side);
      this.bent ||= this.used[side];
    }
    for (let k = 0; k < depth.length; k++) {
      picture[k * 4] = scraped[k] * 255;
      picture[k * 4 + 1] = (depth[k] / DEEPEST) * 255;
      picture[k * 4 + 2] = along[k] * 255;
      const end = Math.floor(k / (WIDE * HIGH));
      picture[k * 4 + 3] = end < LEFT ? (this.bulge[end as 0 | 1][k % WIDE] / FURTHEST) * 255 : 0;
    }
    this.worn = true;
    this.version++;
  }

  /** Flattens what is too steep. Says whether there is a dent at all. */
  private limit(side: Side): boolean {
    const { depth } = this;
    const { halfWidth, nose, tail } = this.shape;
    const steep = side < LEFT ? STEEP.end : STEEP.door;
    const across = (steep * (side < LEFT ? 2 * halfWidth : tail - nose)) / WIDE;
    const up = (steep * this.top) / HIGH;
    let deepest = 0;
    const from = (k: number, other: number, step: number): void => {
      if (depth[k] > depth[other] + step) depth[k] = depth[other] + step;
    };
    for (let j = 0; j < HIGH; j++) for (let i = 0; i < WIDE; i++) {
      const k = this.at(side, i, j);
      if (i > 0) from(k, k - 1, across);
      if (j > 0) from(k, k - WIDE, up);
    }
    for (let j = HIGH - 1; j >= 0; j--) for (let i = WIDE - 1; i >= 0; i--) {
      const k = this.at(side, i, j);
      if (i < WIDE - 1) from(k, k + 1, across);
      if (j < HIGH - 1) from(k, k + WIDE, up);
      deepest = Math.max(deepest, depth[k]);
    }
    return deepest > 0.002;
  }

  /** How deep a side is at a spot, and how that changes across and upward. */
  private readonly read = { deep: 0, across: 0, up: 0 };
  private look(side: Side, u: number, y: number): typeof this.read {
    const { depth, read } = this;
    const { halfWidth, nose, tail } = this.shape;
    const wide = side < LEFT ? 2 * halfWidth : tail - nose;
    const fi = clamp(((side < LEFT ? u + halfWidth : u - nose) / wide) * WIDE - 0.5, 0, WIDE - 1.001);
    const fj = clamp((y / this.top) * HIGH - 0.5, 0, HIGH - 1.001);
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    const s = fi - i;
    const t = fj - j;
    const k = this.at(side, i, j);
    const a = depth[k];
    const b = depth[k + 1];
    const c = depth[k + WIDE];
    const d = depth[k + WIDE + 1];
    read.deep = (a * (1 - s) + b * s) * (1 - t) + (c * (1 - s) + d * s) * t;
    read.across = (((b - a) * (1 - t) + (d - c) * t) * WIDE) / wide;
    read.up = (((c - a) * (1 - s) + (d - b) * s) * HIGH) / this.top;
    return read;
  }

  /**
   * Where a point of the car has gone: adds to x and z of `p`, and turns the normal `n` with the metal if there is one.
   * Says whether it moved at all. Runs for every point of the car at each crash, so it makes no lists, nor does look():
   * that alone was a pause one could feel.
   */
  public move(p: Float32Array | number[], n: Float32Array | number[] | null): boolean {
    const { used, reach } = this;
    const { halfWidth, nose, tail } = this.shape;
    const x = p[0];
    const y = p[1];
    const z = p[2];
    if (y > this.top) return false;
    let moved = false;
    const nx = n ? n[0] : 0;
    const ny = n ? n[1] : 0;
    const nz = n ? n[2] : 0;
    for (let side = 0 as Side; side < 4; side++) {
      if (!used[side]) continue;
      const end = side < LEFT;
      const into = side === FRONT || side === LEFT ? 1 : -1;
      let far = side === FRONT ? z - nose : side === REAR ? tail - z : side === LEFT ? x + halfWidth : halfWidth - x;
      let curve = 0;
      if (end) {
        const at = clamp(((x + halfWidth) / (2 * halfWidth)) * WIDE - 0.5, 0, WIDE - 1.001);
        const i = Math.floor(at);
        const line = this.bulge[side as 0 | 1];
        const a = line[i];
        const b = line[i + 1];
        far -= a + (b - a) * (at - i);
        curve = ((b - a) * WIDE) / (2 * halfWidth);
      }
      far = Math.max(0, far);
      const room = end ? reach[side as 0 | 1] : DOOR_REACH;
      if (far >= room) continue;
      const { deep, across, up } = this.look(side, end ? x : z, y);
      if (deep < 1e-4) continue;
      const t = far / room;
      const keep = 1 - t * t * (3 - 2 * t);
      moved = true;
      p[end ? 2 : 0] += into * deep * keep;
      if (!n) continue;
      const facing = (end ? nz : nx) * into;
      const fading = (deep * -6 * t * (1 - t)) / room;
      const slope = (across * keep - fading * curve) * facing;
      const rise = up * keep * facing;
      const deeper = into * fading * facing;
      n[0] -= end ? slope : deeper;
      n[1] -= rise;
      n[2] -= end ? deeper : slope;
    }
    if (moved && n) {
      const long = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
      const lost = long <= 1e-6;
      n[0] = lost ? nx : n[0] / long;
      n[1] = lost ? ny : n[1] / long;
      n[2] = lost ? nz : n[2] / long;
    }
    return moved;
  }

  /** As good as new. */
  public clear(): void {
    if (this.version === 0) return;
    for (const map of [this.depth, this.scraped, this.along, this.picture]) map.fill(0);
    this.lamps.fill(0);
    this.used.fill(false);
    this.worn = this.bent = false;
    this.version++;
  }
}
