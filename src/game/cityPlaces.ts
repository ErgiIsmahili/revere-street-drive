import type { RevereCityData } from '../data/revereCity';
import type { Around, Passing } from './cityVoice';
import type { Season } from './season';
import { clamp } from './soundParts';

/**
 * What is to be heard where, when and in which weather. Plain math without three.js, shared with the checks. What it
 * decides is played by cityVoice.ts.
 */

/** The roads that are heard from afar, how loud next to the loudest, and from how far (m). */
const BIG_ROADS: readonly { is: RegExp; loud: number; reach: number }[] = [
  { is: /^(Northeast Expressway|Samuel R\. Cutler Highway|Lee Burbank Highway)$/, loud: 1, reach: 520 },
  { is: /^(North Shore Road|Veterans of Foreign Wars Parkway|Squire Road|Revere Beach Parkway|American Legion Highway|Salem Turnpike|Robert M\. Copeland Circle|Bennett Highway)$/, loud: 0.8, reach: 340 },
  { is: /^Broadway$/, loud: 0.55, reach: 210 },
];
/** Kinds of business without people in front of the door. The other stores have some, named or not. */
const QUIET = /^(industrial|school|church|civic|fuel|fire|police|rowhouse|hotel)$/;
/** Churches with a bell. */
const CHURCHES = [[-477, 161], [-1190, 1356], [-1125, 1134]] as const;
const BELLS_REACH = 330;
const YACHT_CLUB = [2455, -2476] as const;
/** Off the point, where the Pines River meets the sea. */
const BUOY = [2700, -2640] as const;

const CELL = 48;
const key = (x: number, z: number): number => (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;

/** From 1 up close to 0 at `reach`. */
const fades = (d: number, reach: number): number => clamp(1 - d / reach);

/** What is around one spot, whatever the hour. */
export interface Place {
  roads: number;
  homes: number;
  /** Everything with walls: the more of it, the less wind. */
  built: number;
  trees: number;
  evergreens: number;
  shops: number;
  /** On the sand or on the promenade. */
  beach: number;
  open: number;
  masts: number;
  buoy: number;
}

export interface Moment {
  hour: number;
  season: Season;
  weather: string;
  /** How many people are near by, with those right next to the player counting the most. */
  people: number;
  /** In a car with its windows shut. */
  shut: boolean;
  /** Playing at a court, or busy with something else that has its own sounds. */
  playing: boolean;
}

export class CityPlaces {
  private readonly homes = new Map<number, number>();
  private readonly built = new Map<number, number>();
  private readonly leafy = new Map<number, number>();
  private readonly needles = new Map<number, number>();
  private readonly shops: (readonly [number, number])[] = [];
  private readonly roads: { ax: number; az: number; bx: number; bz: number; loud: number; reach: number }[] = [];
  private readonly sand: { poly: readonly [number, number][]; box: readonly [number, number, number, number] }[];

  constructor(city: Pick<RevereCityData, 'roads' | 'buildings' | 'beaches'>, trees: readonly { x: number; z: number; r: number; evergreen: boolean }[], private readonly coast: (z: number) => number, private readonly water: (x: number, z: number) => boolean) {
    const count = (in_: Map<number, number>, x: number, z: number, much = 1): void => void in_.set(key(x, z), (in_.get(key(x, z)) ?? 0) + much);
    for (const { p, a, bk, tn } of city.buildings) {
      const [x, z] = p[0];
      count(this.built, x, z);
      if (a === 2 || a === 3 || a === 4 || a === 7) count(this.homes, x, z);
      if ((a === 1 || bk) && !QUIET.test(bk ?? '')) this.shops.push(p[0]);
      for (const t of tn ?? []) this.shops.push([t.x, t.z]);
    }
    for (const { x, z, r, evergreen } of trees) count(evergreen ? this.needles : this.leafy, x, z, r * r * Math.PI);
    for (const { n, p } of city.roads) {
      const big = BIG_ROADS.find(({ is }) => is.test(n ?? ''));
      if (!big) continue;
      for (let i = 1; i < p.length; i++) this.roads.push({ ax: p[i - 1][0], az: p[i - 1][1], bx: p[i][0], bz: p[i][1], loud: big.loud, reach: big.reach });
    }
    this.sand = city.beaches.map((poly) => {
      const [xs, zs] = [poly.map((q) => q[0]), poly.map((q) => q[1])];
      return { poly, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as const };
    });
  }

  /** How much there is in the squares around a spot, without a jump from one square to the next. */
  private near(of: Map<number, number>, x: number, z: number): number {
    let sum = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const [cx, cz] = [x + i * CELL, z + j * CELL];
      const [mx, mz] = [(Math.floor(cx / CELL) + 0.5) * CELL, (Math.floor(cz / CELL) + 0.5) * CELL];
      sum += (of.get(key(cx, cz)) ?? 0) * clamp(1.5 - Math.abs(mx - x) / CELL) * clamp(1.5 - Math.abs(mz - z) / CELL);
    }
    return sum;
  }

  public onSand(x: number, z: number): boolean {
    return this.sand.some(({ poly, box }) => {
      if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return false;
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [[ax, az], [bx, bz]] = [poly[i], poly[j]];
        if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
      }
      return inside;
    });
  }

  public at(x: number, z: number): Place {
    let quiet = 1;
    let nearest = Infinity;
    for (const r of this.roads) {
      const [ex, ez] = [r.bx - r.ax, r.bz - r.az];
      const t = clamp(((x - r.ax) * ex + (z - r.az) * ez) / (ex * ex + ez * ez + 1e-6));
      const d = Math.hypot(x - r.ax - ex * t, z - r.az - ez * t);
      if (d < r.reach) quiet = Math.min(quiet, 1 - r.loud * fades(d, r.reach) ** 1.5);
    }
    for (const [sx, sz] of this.shops) nearest = Math.min(nearest, Math.hypot(sx - x, sz - z));
    const built = clamp(this.near(this.built, x, z) / 16);
    // The coast line runs 42 m out from the beach wall
    const beach = fades(Math.max(0, Math.abs(this.coast(z) - 25 - x) - 35), 60);
    // Nothing stops the wind on the water
    let wet = 0;
    for (let i = 0; i < 8; i++) if (this.water(x + 80 * Math.cos((i * Math.PI) / 4), z + 80 * Math.sin((i * Math.PI) / 4))) wet++;
    return {
      roads: 1 - quiet,
      homes: clamp(this.near(this.homes, x, z) / 12),
      built,
      trees: clamp(this.near(this.leafy, x, z) / 1700),
      evergreens: clamp(this.near(this.needles, x, z) / 1700),
      shops: fades(Math.max(0, nearest - 12), 45),
      beach,
      open: Math.max(beach, clamp(wet / 4), (1 - built) ** 2),
      masts: fades(Math.hypot(x - YACHT_CLUB[0], z - YACHT_CLUB[1]), 260) ** 1.4,
      buoy: fades(Math.hypot(x - BUOY[0], z - BUOY[1]), 900) ** 1.5,
    };
  }

  /** The church whose bells are heard here, how close it is, and where. */
  public church(x: number, z: number): { near: number; x: number; z: number } | null {
    let best: { near: number; x: number; z: number } | null = null;
    for (const [cx, cz] of CHURCHES) {
      const near = fades(Math.hypot(cx - x, cz - z), BELLS_REACH);
      if (near > (best?.near ?? 0)) best = { near, x: cx, z: cz };
    }
    return best;
  }
}

/** From 0 to 1 between two hours, and back between two others. Midnight may be in between. */
function during(hour: number, from: number, full: number, wanes: number, over: number): number {
  const h = hour < from ? hour + 24 : hour;
  return clamp((h - from) / (full - from)) * clamp((over - h) / (over - wanes));
}

/** How windy it is, and how much of what sings and talks outside stays out in this weather. */
const WEATHERS: Record<string, { wind: number; out: number }> = { clear: { wind: 0.5, out: 1 }, mist: { wind: 0.25, out: 0.7 }, rain: { wind: 0.8, out: 0.12 }, snow: { wind: 0.5, out: 0.1 } };
/** What birds there are, and how the trees sound. */
const SEASONS: Record<Season, { birds: number; leaves: number; dry: number; crickets: number }> = {
  spring: { birds: 1, leaves: 0.75, dry: 0, crickets: 0 },
  summer: { birds: 0.7, leaves: 1, dry: 0.15, crickets: 1 },
  fall: { birds: 0.12, leaves: 0.75, dry: 1, crickets: 0 },
  winter: { birds: 0, leaves: 0.06, dry: 0.4, crickets: 0 },
};

/** What is to be heard at a place at that moment. */
export function listen(place: Place, { hour, season, weather, people, shut, playing }: Moment): Around {
  const { wind, out } = WEATHERS[weather] ?? WEATHERS.clear;
  const s = SEASONS[season];
  const traffic = 0.32 + 0.68 * during(hour, 4.5, 7.5, 19, 25);
  const daylight = during(hour, 4.6, 6, 18.5, 20.5);
  // They sing the most right after sunrise
  const song = daylight * (0.55 + 0.45 * during(hour, 4.6, 5.5, 8, 11));
  const night = during(hour, 19.8, 21.5, 28, 29.5);
  const awake = 0.15 + 0.85 * during(hour, 6, 8, 21, 24);
  const green = clamp(place.trees + place.evergreens);
  const hush = playing ? 0.45 : 1;
  return {
    roads: place.roads * traffic * hush,
    people: clamp(people) * (0.3 + 0.7 * Math.max(place.shops, place.beach)) * (0.4 + 0.6 * out) * hush,
    wind: wind * (0.12 + 0.88 * place.open ** 1.5) * hush,
    leaves: clamp(wind * 1.6) * clamp(place.trees * s.leaves + place.evergreens * 0.3) * hush,
    dry: s.dry,
    birds: clamp(green * 1.3 + 0.15 * place.homes) * s.birds * song * out * hush,
    crickets: s.crickets * night * out * clamp(green + place.homes * 0.5 + place.open * 0.4) * (1 - place.beach) * hush,
    dogs: playing ? 0 : place.homes * awake * (0.4 + 0.6 * out),
    sirens: playing ? 0 : 0.35 + 0.65 * place.roads,
    masts: place.masts * clamp(0.3 + wind),
    buoy: place.buoy,
    shut: shut ? 1 : 0,
  };
}

/** The closest a car can be, and how far away it is still heard (m). */
const BESIDE = 4;
const HEARD = 75;
/** Sound in air (m/s). */
const SOUND = 343;

/** A car on the road that may be heard. */
export interface Rolling {
  x: number;
  y: number;
  z: number;
  currentSpeed: number;
  radius: number;
}

/**
 * The few cars closest to the player that are worth hearing. A car keeps its place on the list for as long as it is heard,
 * and one that goes away is silent before another one takes its place.
 */
export class PassingCars {
  public readonly list: Passing[];
  private readonly of: (Rolling | null)[];
  private readonly was: number[];

  constructor(places: number) {
    this.list = Array.from({ length: places }, () => ({ near: 0, pan: 0, speed: 0, pitch: 1, bus: false, wet: false }));
    this.of = this.list.map(() => null);
    this.was = this.list.map(() => 0);
  }

  /** `rx` and `rz` point to the right of whoever listens, and `dt` is the time since this was asked last. */
  public update(dt: number, x: number, y: number, z: number, rx: number, rz: number, wet: boolean, loud: number, ...cars: readonly (readonly Rolling[])[]): readonly Passing[] {
    const { list, of, was } = this;
    // Right on top of the player is the car they ride along in
    const heard = (c: Rolling): number => (Math.abs(c.y - y) > 12 || Math.hypot(c.x - x, c.z - z) < 1.2 ? 0 : fades(Math.hypot(c.x - x, c.z - z), HEARD) * (0.15 + Math.min(1, c.currentSpeed / 8)) * (c.radius > 2.2 ? 1.6 : 1));
    // The loudest ones, and those that are on already a bit longer than they would have to be
    const best: { car: Rolling; score: number }[] = [];
    for (const some of cars) {
      for (const car of some) {
        const score = heard(car) * (of.includes(car) ? 1.35 : 1);
        if (score < 0.04) continue;
        if (best.length < list.length) best.push({ car, score });
        else {
          const least = best.reduce((a, b) => (b.score < a.score ? b : a));
          if (score > least.score) Object.assign(least, { car, score });
        }
      }
    }
    for (let i = 0; i < list.length; i++) {
      const car = of[i];
      if (car && best.some((b) => b.car === car)) continue;
      // Silent for one turn, then free
      if (car) list[i].near = 0;
      of[i] = null;
      if (car) continue;
      const next = best.find((b) => !of.includes(b.car));
      if (!next) continue;
      of[i] = next.car;
      was[i] = Math.hypot(next.car.x - x, next.car.z - z);
    }
    for (let i = 0; i < list.length; i++) {
      const car = of[i];
      if (!car) continue;
      const [dx, dz] = [car.x - x, car.z - z];
      const d = Math.hypot(dx, dz);
      const away = clamp((d - was[i]) / Math.max(dt, 1e-3), -60, 60);
      was[i] = d;
      const p = list[i];
      p.near = clamp(BESIDE / Math.max(BESIDE, d)) * fades(d, HEARD) ** 0.6 * loud;
      p.pan = (dx * rx + dz * rz) / (d + 3);
      p.speed = car.currentSpeed;
      p.pitch = 1 / (1 + away / SOUND);
      p.bus = car.radius > 2.2;
      p.wet = wet;
    }
    return list;
  }
}
