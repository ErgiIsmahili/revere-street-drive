import { type Moment, KELLYS_LINE, PLATFORMS, PLAYGROUNDS, howBusy, howBusyBeach, howMany, joggersOut } from '../data/streetLife';
import { REVERE_CITY } from '../data/revereCity';
import { type Age, type Errand, type Person, canJog, dressThing, dressUp, hold, holds } from './crowdDress';
import { type ClipName, type CrowdLook, PIECE } from './crowdFile';
import { type Mover, type Path, type PathSpot, type Paths, Crosswalks, along, isClear } from './crowdPaths';
import { LIGHTS, sinceGreen } from './lightCycle';
import { atMapEnd, pastMapEnd } from './mapEnd';
import { angleTo } from './smooth';
import { type Crosswalk, benchSeats, busShelters, posts } from './streetSpots';
import type { StopLine } from './trafficAndSigns';
import type { TrafficPlan } from './trafficPlan';

/**
 * Everybody on foot around the player: where they walk, wait, sit and stand, and how they get across the street. More of
 * them where and when Revere is busy (src/data/streetLife.ts). Everyone in a room sees people of their own.
 * No three.js in here, so that scripts/verify-people.mjs can run it.
 */

/** What they need to know of the city. */
export interface Ground {
  /** How high one stands at a place. `level` helps where a bridge is over it. */
  height(x: number, z: number, level?: number): number;
  /** Whether a circle touches a building, a fence or anything else solid. */
  touches(x: number, z: number, radius: number): boolean;
  /** Meters to the asphalt of the closest street but one, below zero on it. */
  toStreet(x: number, z: number, but: number): number;
  /** The street whose edge is closest, among REVERE_CITY.roads. */
  streetAt(x: number, z: number): number;
  stopLines: readonly StopLine[];
  stations: readonly { x: number; z: number; tx: number; tz: number; platformLen: number; id: string }[];
}

/** The player, however they get around. */
export interface Player {
  x: number;
  z: number;
  heading: number;
  speed: number;
  driving: boolean;
}

export interface Traffic {
  plan: TrafficPlan;
  /** The clock it runs on (s). */
  clock: number;
  /** Cars that are not where the plan has them, and those that players drive. */
  others: readonly Mover[];
}

type Act = 'walk' | 'follow' | 'wait' | 'cross' | 'stay' | 'play' | 'lead';

/** Somewhere to be: a seat, a place in a line, a spot at the bus stop. */
interface Stay {
  x: number;
  z: number;
  heading: number;
  what: 'bus' | 'train' | 'bench' | 'kellys' | 'play';
  sits: boolean;
  /** For heights where one floor is over another. */
  level?: number;
  /** A number from 0 to 1, by which it is one of the first or the last to be taken. */
  turn: number;
  who: Walker | null;
}

export class Walker {
  /** Where they are. Far away while they are nobody. */
  public renderX = AWAY;
  public renderY = 0;
  public renderZ = AWAY;
  public heading = 0;
  public active = false;
  public person: Person | null = null;
  /** Their clothes have changed since they were drawn last. */
  public fresh = true;
  public thing: 'dog' | 'stroller' | null = null;
  public age: Age = 'adult';
  public jogs = false;
  public act: Act = 'walk';
  public sits = false;
  /** What their arms and head do, whatever the legs do. */
  public arms: ClipName | null = null;
  /** How fast they really move (m/s), and how far they have come since they are there. */
  public pace = 0;
  public gone = 0;
  /** Different for everybody, so that nobody moves in step. */
  public readonly seed: number;
  /** Who they walk with. */
  public leader: Walker | null = null;

  /** @internal */ path: Path | null = null;
  /** @internal */ s = 0;
  /** @internal */ dir: 1 | -1 = 1;
  /** @internal */ side = 0;
  /** @internal */ speed = 1.3;
  /** @internal */ beside = 0;
  /** @internal */ behind = 0;
  /** @internal */ pair = false;
  /** @internal */ goalX = 0;
  /** @internal */ goalZ = 0;
  /** @internal */ face = 0;
  /** @internal */ level: number | undefined;
  /** @internal */ dodgeX = 0;
  /** @internal */ dodgeZ = 0;
  /** @internal */ toX = 0;
  /** @internal */ toZ = 0;
  /** @internal */ dodging = 0;
  /** @internal */ floor = 0;
  /** @internal */ poll = 0;
  /** @internal */ think = 0;
  /** @internal */ crossing: Crosswalk | null = null;
  /** @internal */ through = 0;
  /** @internal */ after: { path: Path; s: number; dir: 1 | -1 } | null = null;
  /** @internal */ patience = 0;
  /** @internal */ last: Crosswalk | null = null;
  /** @internal */ stay: Stay | null = null;
  /** @internal */ until = 0;
  /** @internal */ distance = 0;
  /** @internal */ seen = false;

  constructor(public readonly row: number) {
    this.seed = (row * 0.61803) % 1;
  }
}

/** Where nobody ever is. */
const AWAY = 1e6;
/** People are around the player up to here (m), where there are many of them and where there are few, as on a phone. */
const REACH = { many: 135, few: 90 };
/** They come and go this far from there (m). */
const EDGE = { from: -30, to: 18, gone: 38 };
/** Not much more than this many in one crossing at a time. */
const CHECKS = 2;
const CURB = 0.7;
const SQUARE = 4;
const squareOf = (x: number, z: number): number => (Math.floor(x / SQUARE) + 2048) * 8192 + Math.floor(z / SQUARE) + 2048;

export class StreetPeople {
  public readonly walkers: Walker[];
  private readonly crosswalks = new Crosswalks();
  private readonly stays: Stay[] = [];
  private readonly spot: PathSpot = { x: 0, z: 0, ux: 0, uz: 0 };
  private readonly lights = new Map<Crosswalk, 0 | 1 | null>();
  private readonly signals: readonly StopLine[];
  private readonly dog: number;
  private readonly stroller: number;
  private readonly people: number;
  private sinceCount = Infinity;
  private shortBy = 0;
  private checked = 0;
  private line = 0;
  private playerX = NaN;
  private playerZ = NaN;
  private readonly free: Walker[] = [];
  private picks: { path: Path; s: number; weight: number }[] = [];
  private frame = 0;
  private readonly reach: number;
  /** Poles, trunks and hydrants by the square of 4 m they are in: x, z and radius. */
  private readonly posts = new Map<number, number[]>();

  constructor(
    private readonly paths: Paths,
    private readonly ground: Ground,
    private readonly looks: readonly CrowdLook[],
    most: number,
    private readonly dice: () => number = Math.random
  ) {
    this.walkers = Array.from({ length: most }, (_, i) => new Walker(i));
    this.free = this.walkers.slice().reverse();
    this.people = looks.filter((l) => l.id.startsWith('ped')).length;
    this.dog = looks.findIndex((l) => l.id === 'dog');
    this.stroller = looks.findIndex((l) => l.id === 'stroller');
    this.signals = ground.stopLines.filter((l) => l.kind === 'signal');
    this.reach = most > 40 ? REACH.many : REACH.few;
    for (let i = 0; i < posts.length; i += 3) {
      const at = squareOf(posts[i], posts[i + 1]);
      const list = this.posts.get(at);
      if (list) list.push(posts[i], posts[i + 1], posts[i + 2]);
      else this.posts.set(at, [posts[i], posts[i + 1], posts[i + 2]]);
    }
    this.findStays();
  }

  /** Whether a pole or a tree stands within `room` of a place. */
  private postAt(x: number, z: number, room: number): boolean {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = this.posts.get(squareOf(x + i * SQUARE, z + j * SQUARE));
      if (list) for (let k = 0; k < list.length; k += 3) if (Math.hypot(list[k] - x, list[k + 1] - z) < room + list[k + 2]) return true;
    }
    return false;
  }

  /** How many are out there right now, with their dogs. */
  public get count(): number {
    return this.walkers.length - this.free.length;
  }

  // ---------------------------------------------------------------- places to be

  private findStays(): void {
    const { stays, ground } = this;
    let n = 0;
    const add = (x: number, z: number, heading: number, what: Stay['what'], sits = false, level?: number): void => {
      if (atMapEnd(x, z, 2)) return;
      // Spread evenly over 0 to 1, and not one bench after the other
      stays.push({ x, z, heading, what, sits, level, turn: (++n * 0.754877) % 1, who: null });
    };
    for (const { x, z, heading } of benchSeats) add(x, z, heading, 'bench', true);
    for (const { x, z, heading } of busShelters) {
      const [fx, fz] = [Math.sin(heading), -Math.cos(heading)];
      const at = (right: number, front: number): [number, number] => [x - fz * right + fx * front, z + fx * right + fz * front];
      add(...at(-0.6, -0.05), heading, 'bus', true);
      add(...at(1.1, 0.9), heading + 0.3, 'bus');
      add(...at(-1.5, 1.05), heading - 0.5, 'bus');
      add(...at(0.4, -0.05), heading, 'bus', true);
      add(...at(2.3, 0.35), heading + 0.8, 'bus');
      add(...at(-2.5, 0.2), heading - 0.2, 'bus');
    }
    for (const st of ground.stations) {
      const platform = PLATFORMS[st.id];
      if (!platform) continue;
      const { out, along: stretches, seats, level } = platform;
      const at = (off: number, s: number): [number, number] => [st.x + st.tx * s + st.tz * off, st.z + st.tz * s - st.tx * off];
      // Looking at the tracks, more or less
      const toTracks = (side: number): number => Math.atan2(-st.tz * side, -st.tx * side);
      for (const [off, s] of seats) add(...at(off, s), toTracks(Math.sign(off)), 'train', true, level);
      for (const side of [1, -1]) stretches.forEach(([from, to], i) => {
        for (let s = from + 0.8 + i * 0.3, k = i; s < to; s += 1.9 + ((k * 0.618) % 1) * 1.6, k++) {
          add(...at(side * (out[0] + ((k * 0.37) % 1) * (out[1] - out[0])), s), toTracks(side) + (((k * 0.71) % 1) - 0.5) * 0.9, 'train', false, level);
        }
      });
    }
    for (let k = 0; k < 9; k++) {
      const { x, z, ux, uz } = KELLYS_LINE;
      const heading = k === 0 ? Math.atan2(-ux, uz) - Math.PI / 2 : Math.atan2(-ux, uz);
      stays.push({ x: x + ux * k * 0.95, z: z + uz * k * 0.95, heading, what: 'kellys', sits: false, turn: k / 9, who: null });
    }
    for (const { x, z } of PLAYGROUNDS) for (let k = 0; k < 7; k++) add(x + Math.cos(k * 2.4) * (3 + k), z + Math.sin(k * 2.4) * (3 + k), k * 1.7, 'play');
  }

  /** Fills and empties benches, bus stops, platforms and lines near the player. */
  private tendStays(now: Moment, x: number, z: number, arrived: boolean): void {
    for (const stay of this.stays) {
      const d = Math.hypot(stay.x - x, stay.z - z);
      if (stay.who) {
        // They get up when their time is over, or are gone when nobody looks
        if (d > this.reach + EDGE.gone) this.leave(stay.who);
        else if (stay.turn > howMany(stay.what, now) + 0.08 && !stay.who.seen && d > 40) this.leave(stay.who);
        continue;
      }
      if (d > this.reach || stay.turn > howMany(stay.what, now) || (!arrived && d < this.reach + EDGE.from)) continue;
      if (!stay.sits && stay.what !== 'train' && this.ground.touches(stay.x, stay.z, 0.2)) {
        stay.turn = 2; // something stands there
        continue;
      }
      const child = stay.what === 'play' && stay.turn > 0.45;
      const who = this.appear({ age: child ? 'child' : this.someAge(), pack: stay.what === 'train' && this.dice() < 0.4, bag: stay.what === 'bus' && this.dice() < 0.25 }, stay.x, stay.z);
      if (!who) return;
      who.stay = stay;
      stay.who = who;
      who.act = child ? 'play' : 'stay';
      who.sits = stay.sits;
      who.level = stay.level;
      who.speed = child ? 2.3 : 1.2;
      this.standAt(who, stay.x, stay.z, stay.heading + (stay.sits ? 0 : (this.dice() - 0.5) * 0.7));
      this.idle(who, stay.what === 'play' ? 0.3 : 0.45);
      who.until = 6 + this.dice() * 20;
    }
  }

  // ---------------------------------------------------------------- who is out

  private someAge(): Age {
    const d = this.dice();
    return d < 0.07 ? 'teen' : d < 0.24 ? 'old' : 'adult';
  }

  /** Somebody new at a place, or null when there are enough. */
  private appear(errand: Errand, x: number, z: number): Walker | null {
    const { free, looks, walkers, dice } = this;
    const who = free.pop();
    if (!who) return null;
    // Nobody near them looks the same
    let look = 0;
    let best = -1;
    const start = Math.floor(dice() * this.people);
    for (let k = 0; k < 6; k++) {
      const at = (start + k * 5) % this.people;
      if (errand.jogs && !canJog(looks[at].id, this.moment.season)) continue;
      let nearest = Infinity;
      for (const o of walkers) if (o.active && !o.thing && o.person!.look === at) nearest = Math.min(nearest, Math.hypot(o.renderX - x, o.renderZ - z));
      if (nearest <= best) continue;
      best = nearest;
      look = at;
      if (nearest > 60) break;
    }
    if (best < 0) for (look = 0; !canJog(looks[look].id, this.moment.season); ) look++;
    who.person = dressUp(looks, look, errand, this.moment.season, dice);
    who.age = errand.age;
    who.jogs = Boolean(errand.jogs);
    this.enter(who, null);
    return who;
  }

  private bring(what: 'dog' | 'stroller', owner: Walker): void {
    const it = this.free.pop();
    if (!it) return;
    it.person = dressThing(what === 'dog' ? this.dog : this.stroller, what, this.dice);
    this.enter(it, what);
    it.leader = owner;
    it.act = 'lead';
    it.beside = what === 'dog' ? -0.45 : 0;
    it.behind = what === 'dog' ? -1.05 : -0.86;
    owner.arms = what === 'dog' ? 'leash' : 'push';
    const [fx, fz] = [Math.sin(owner.heading), -Math.cos(owner.heading)];
    this.standAt(it, owner.renderX - fz * it.beside - fx * it.behind, owner.renderZ + fx * it.beside - fz * it.behind, owner.heading);
  }

  private enter(who: Walker, thing: Walker['thing']): void {
    Object.assign(who, { active: true, fresh: true, thing, leader: null, pair: false, path: null, stay: null, crossing: null, after: null, last: null, level: undefined, arms: null, sits: false, seen: false });
    who.pace = who.gone = who.dodgeX = who.dodgeZ = who.toX = who.toZ = who.dodging = 0;
    who.think = this.dice() * 0.3;
    who.poll = 0;
  }

  private leave(who: Walker): void {
    if (!who.active) return;
    if (who.stay) who.stay.who = null;
    who.stay = null;
    who.active = false;
    who.renderX = who.renderZ = AWAY;
    this.free.push(who);
    // Nobody walks on without the one they follow, nor a dog without its owner
    for (const o of this.walkers) if (o.active && o.leader === who) this.leave(o);
  }

  private standAt(who: Walker, x: number, z: number, heading: number): void {
    who.renderX = who.goalX = x;
    who.renderZ = who.goalZ = z;
    who.heading = who.face = heading;
    who.renderY = who.floor = this.ground.height(x, z, who.level ?? (who.path?.upper ? 99 : undefined));
  }

  /** Something to do for somebody who stands or sits, a phone more often than not. */
  private idle(who: Walker, phones: number): void {
    const { dice } = this;
    const bag = holds(who.person!, PIECE.bag);
    const phone = !bag && who.age !== 'child' && dice() < phones;
    const cold = this.moment.season === 'winter';
    who.arms = bag && !who.sits ? 'carry' : phone ? (who.sits ? null : dice() < 0.18 ? 'call' : 'phone') : who.sits ? null : cold ? (dice() < 0.65 ? 'pockets' : 'crossed') : dice() < 0.25 ? 'crossed' : dice() < 0.3 ? 'pockets' : 'listen';
    this.take(who, PIECE.phone, phone);
  }

  private take(who: Walker, piece: number, on: boolean): void {
    hold(who.person!, piece, on);
    who.fresh = true;
  }

  private moment: Moment = { hour: 12, season: 'summer', rain: false };

  /** Sets out a few people who belong together, somewhere on a path. */
  private setOut(path: Path, s: number): boolean {
    const { dice, spot, moment } = this;
    const dir = dice() < 0.5 ? 1 : -1;
    along(path, s, 0, spot);
    const { x, z } = spot;
    if (atMapEnd(x, z, 2) || this.ground.touches(x, z, 0.3) || (path.kind === 'walk' && this.ground.toStreet(x, z, path.road) < 0.4)) return false;
    for (const o of this.walkers) if (o.active && Math.hypot(o.renderX - x, o.renderZ - z) < 2.4) return false;
    const busy = path.kind === 'sand' ? 2 : this.busyOn(path, x, z);

    // Some just stand there and talk, where there is room for it and other people about
    if (path.kind !== 'sand' && busy > 2 && path.room > 0.55 && dice() < 0.24 * howMany('talk', moment) && this.gather(path, s, x, z)) return true;
    along(path, s, 0, spot);

    const joggers = joggersOut(moment) ? (path.kind === 'sand' || path.name === 'Revere Beach Boulevard' ? 0.16 : path.busy < 0.8 ? 0.12 : 0.03) : 0;
    const what = dice();
    const jogs = what < joggers;
    const beach = path.kind === 'sand';
    const dogs = beach ? (moment.season === 'summer' ? 0.05 : 0.5) : path.busy < 1 || (path.name === 'Revere Beach Boulevard' && moment.season !== 'summer') ? 0.24 : 0.07;
    const dog = !jogs && dice() < dogs;
    const stroller = !jogs && !dog && !beach && moment.hour > 8 && moment.hour < 20 && dice() < 0.05;
    const child = !jogs && !dog && moment.hour > 7 && moment.hour < 20.5 && dice() < 0.1;
    const pair = !jogs && !child && dice() < (beach ? 0.45 : dog || stroller ? 0.15 : 0.24);
    const school = moment.hour > 7 && moment.hour < 16.5 && busy - path.busy > 2.5;
    const age = school && dice() < 0.5 ? 'teen' : jogs || stroller ? 'adult' : this.someAge();
    const bag = !jogs && !dog && !stroller && !beach && busy > 1.4 && dice() < 0.24;
    const first = this.appear({ age, jogs, beach, bag, pack: !jogs && !bag && !stroller && (age === 'teen' ? dice() < 0.8 : dice() < 0.14) }, x, z);
    if (!first) return false;
    first.act = 'walk';
    first.path = path;
    first.s = s;
    first.dir = dir;
    // Everybody keeps to the right, some more and some less
    first.side = path.room * (0.25 + dice() * 0.6);
    first.speed = jogs ? 2.7 + dice() * 0.8 : age === 'old' ? 0.8 + dice() * 0.25 : child ? 1.05 : 1.2 + dice() * 0.38;
    this.follow(first);
    this.standAt(first, first.goalX, first.goalZ, Math.atan2(spot.ux * dir, -spot.uz * dir));
    if (bag) first.arms = 'carry';
    else if (!jogs && !dog && !stroller) {
      const cold = moment.season === 'winter' && dice() < 0.5;
      const phone = age !== 'old' && dice() < 0.12;
      first.arms = phone ? 'phone' : cold ? 'pockets' : null;
      if (phone) this.take(first, PIECE.phone, true);
    }
    if (dog) this.bring('dog', first);
    if (stroller) this.bring('stroller', first);
    if (pair || child) {
      const second = this.appear({ age: child ? 'child' : first.age === 'old' ? 'old' : this.someAge(), beach, pack: child && dice() < 0.4 }, x, z);
      if (second) {
        second.act = 'follow';
        second.leader = first;
        second.speed = first.speed;
        // Side by side, or one after the other where the walk is narrow
        const wide = path.room > 0.5;
        second.beside = (wide ? 0.66 : 0.12) * (dog ? 1 : dice() < 0.5 ? 1 : -1);
        second.behind = wide ? dice() * 0.2 : 0.95;
        first.pair = wide;
        if (moment.season === 'winter' && dice() < 0.4) second.arms = 'pockets';
        const [fx, fz] = [Math.sin(first.heading), -Math.cos(first.heading)];
        this.standAt(second, first.renderX - fz * second.beside - fx * second.behind, first.renderZ + fx * second.beside - fz * second.behind, first.heading);
      }
    }
    return true;
  }

  /** Two to four people who talk, on the side of the walk away from the street. */
  private gather(path: Path, s: number, x: number, z: number): boolean {
    const { dice, spot } = this;
    // One alone looks at a phone, or waits for somebody in a shop
    const n = dice() < 0.34 ? 1 : dice() < 0.55 ? 2 : dice() < 0.7 ? 3 : 4;
    const reach = n === 1 ? 0 : n === 2 ? 0.42 : 0.5 + n * 0.06;
    along(path, s, -path.curb * Math.max(0, path.room - 0.35), spot);
    const [cx, cz] = [spot.x, spot.z];
    if (this.ground.touches(cx, cz, reach + 0.2) || this.postAt(cx, cz, reach + 0.3) || this.ground.toStreet(cx, cz, -1) < reach + 0.35) return false;
    for (const o of this.walkers) if (o.active && Math.hypot(o.renderX - cx, o.renderZ - cz) < 5) return false;
    const turn = dice() * 6.28;
    for (let k = 0; k < n; k++) {
      const a = turn + ((k + (dice() - 0.5) * 0.3) / n) * Math.PI * 2;
      const who = this.appear({ age: this.someAge(), bag: dice() < 0.12, pack: dice() < 0.12 }, x, z);
      if (!who) return k > 0;
      who.act = 'stay';
      who.speed = 1.2;
      this.standAt(who, cx + Math.sin(a) * reach, cz - Math.cos(a) * reach, a + Math.PI + (dice() - 0.5) * 0.4);
      who.arms = holds(who.person!, PIECE.bag) ? 'carry' : k === 0 || dice() < 0.4 ? 'talk' : 'listen';
      who.until = Infinity;
      if (n > 1) continue;
      const out = Math.atan2(-spot.uz * path.curb, -spot.ux * path.curb);
      this.standAt(who, cx, cz, out + (dice() - 0.5) * 1.6);
      this.idle(who, 0.7);
      who.until = 10 + dice() * 20;
    }
    return true;
  }

  // ---------------------------------------------------------------- how many

  private busyOn(path: Path, x: number, z: number): number {
    // Of the two sidewalks of the boulevard it is the wide one by the sea that people go for
    const share = path.name === 'Revere Beach Boulevard' ? (path.room > 1.9 ? 1.4 : 0.6) : 1;
    return howBusy(path.busy * share, path.name, x, z, this.moment);
  }

  /** Weighs up all paths around the player, by how many people there would be on them. */
  private survey(x: number, z: number, least: number, most: number): number {
    const { picks, moment, spot } = this;
    picks.length = 0;
    let sum = 0;
    const round = ++this.paths.round;
    this.paths.near(x, z, most, (path, i) => {
      if (path.asked[i] === round) return;
      path.asked[i] = round;
      const long = path.at[i + 1] - path.at[i];
      const parts = Math.max(1, Math.round(long / 24));
      for (let k = 0; k < parts; k++) {
        const s = path.at[i] + ((k + 0.5) * long) / parts;
        along(path, s, 0, spot);
        const d = Math.hypot(spot.x - x, spot.z - z);
        if (d > most) continue;
        const weight = (path.kind === 'sand' ? howBusyBeach(moment) / 3 : this.busyOn(path, spot.x, spot.z)) * (long / parts / 100);
        sum += weight;
        if (d >= least) picks.push({ path, s: s + ((this.dice() - 0.5) * long) / parts, weight });
      }
    });
    return sum;
  }

  private pick(): { path: Path; s: number; weight: number } | null {
    const { picks } = this;
    let at = this.dice() * picks.reduce((sum, p) => sum + p.weight, 0);
    for (const p of picks) if ((at -= p.weight) <= 0) return p;
    return picks[picks.length - 1] ?? null;
  }

  /** Everybody anew around a place, as if the player had always been there. */
  public settle(x: number, z: number, now: Moment): void {
    this.moment = now;
    for (const w of this.walkers) this.leave(w);
    const wanted = this.survey(x, z, 7, this.reach);
    this.tendStays(now, x, z, true);
    const most = Math.min(this.walkers.length - 4, this.count + wanted);
    for (let tries = 0; this.count < most && tries < most * 5; tries++) {
      const p = this.pick();
      if (!p) break;
      this.setOut(p.path, p.s + (this.dice() - 0.5) * 12);
    }
    this.playerX = x;
    this.playerZ = z;
    this.sinceCount = 0;
    this.shortBy = 0;
  }

  /** Lets people come and go at the edge of what can be seen. */
  private balance(x: number, z: number, now: Moment): void {
    this.moment = now;
    for (const w of this.walkers) if (w.active && !w.leader && !w.stay && w.distance > this.reach + EDGE.gone) this.leave(w);
    this.tendStays(now, x, z, false);
    const wanted = this.survey(x, z, this.reach + EDGE.from, this.reach + EDGE.to);
    let walking = 0;
    for (const w of this.walkers) if (w.active && !w.stay && !w.thing && w.distance < this.reach + EDGE.to) walking++;
    this.shortBy = Math.min(this.walkers.length - 3, wanted) - walking;
    // Too many, as it got late: those whom nobody sees go home
    if (this.shortBy < -4) for (const w of this.walkers) if (this.shortBy < -2 && w.active && !w.leader && !w.stay && !w.seen && w.distance > 60) {
      this.leave(w);
      this.shortBy++;
    }
  }

  // ---------------------------------------------------------------- every frame

  public update(dt: number, player: Player, now: Moment, traffic: Traffic | null, clearSpot: { x: number; z: number; radius: number } | null): void {
    const { walkers } = this;
    if (!(Math.hypot(player.x - this.playerX, player.z - this.playerZ) < 70)) this.settle(player.x, player.z, now);
    this.playerX = player.x;
    this.playerZ = player.z;
    this.sinceCount += dt;
    if (this.sinceCount > 0.7) {
      this.sinceCount = 0;
      this.balance(player.x, player.z, now);
    } else if (this.shortBy >= 1 && this.picks.length > 0) {
      // One at a time, so that no frame has much to do
      const p = this.pick()!;
      along(p.path, p.s, 0, this.spot);
      this.setOut(p.path, p.s);
      this.shortBy--;
    }
    this.checked = 0;
    this.frame++;
    this.moveLine(dt);
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      if (!w.active) continue;
      w.distance = Math.hypot(w.renderX - player.x, w.renderZ - player.z);
      this.decide(w, dt, player, traffic);
      this.dodge(w, dt, player, clearSpot, (i + this.frame) % 4 === 0);
      this.move(w, dt);
    }
  }

  private decide(w: Walker, dt: number, player: Player, traffic: Traffic | null): void {
    w.think -= dt;
    if (w.act === 'walk') {
      const path = w.path!;
      // Not on ahead while they have not caught up
      if (Math.hypot(w.goalX - w.renderX, w.goalZ - w.renderZ) < 0.6) w.s += w.speed * dt * w.dir;
      this.follow(w);
      if (w.think > 0) return;
      w.think = 0.22;
      const end = w.dir === 1 ? path.len - w.s : w.s;
      if (end < 0.8) this.turnOff(w, 12) || this.turnBack(w);
      else if (this.leavesMap(w)) this.turnBack(w);
      else if (path.kind === 'walk') this.lookOut(w, path);
      return;
    }
    if (w.act === 'follow' || w.act === 'lead') {
      const l = w.leader!;
      const fx = Math.sin(l.heading);
      const fz = -Math.cos(l.heading);
      // On the side away from the street
      const beside = w.act === 'follow' && l.path?.curb ? -Math.abs(w.beside) * l.path.curb * l.dir : w.beside;
      w.goalX = l.renderX - fz * beside - fx * w.behind;
      w.goalZ = l.renderZ + fx * beside - fz * w.behind;
      w.face = l.heading;
      return;
    }
    if (w.act === 'wait') {
      w.patience -= dt;
      if (w.think > 0 || this.checked >= CHECKS) return;
      w.think = 0.45;
      const c = w.crossing!;
      if (w.patience < 0) {
        w.crossing = null;
        w.act = 'walk';
        this.turnBack(w);
        return;
      }
      if (!traffic || Math.hypot(w.goalX - w.renderX, w.goalZ - w.renderZ) > 0.5) return;
      const pace = this.mayGo(c, traffic.clock, w.speed);
      if (pace === null) return;
      this.checked++;
      const together = this.walkers.some((o) => o.active && o.leader === w);
      if (!isClear(traffic.plan, traffic.clock, c, pace, together ? 1.1 : 0, traffic.others)) return;
      w.act = 'cross';
      w.through = 0;
      w.until = pace;
      return;
    }
    if (w.act === 'cross') {
      const c = w.crossing!;
      const long = Math.hypot(c.bx - c.ax, c.bz - c.az);
      // Nobody lets the player wait
      const hurry = player.driving && w.distance < 24 && player.speed > 1 ? 1.5 : 1;
      w.through = Math.min(1 + CURB / long, w.through + (w.until * hurry * dt) / long);
      const t = w.through - (CURB / long) * (1 - Math.min(1, w.through));
      w.goalX = c.ax + (c.bx - c.ax) * t;
      w.goalZ = c.az + (c.bz - c.az) * t;
      if (w.through < 1 + (CURB / long) * 0.9) return;
      w.crossing = null;
      w.act = 'walk';
      if (w.after) {
        Object.assign(w, w.after);
        w.after = null;
        return;
      }
      const next = this.paths.closest(w.goalX, w.goalZ, 7, (p, x, z) => p !== w.path && p.kind === 'walk' && this.isOpen(w.goalX, w.goalZ, x, z));
      // Nowhere to go on: back over the street, once that is free again
      if (!next) return this.waitAt(w, { ax: c.bx, az: c.bz, bx: c.ax, bz: c.az }, { path: w.path!, s: w.s, dir: w.dir });
      w.path = next.path;
      w.s = next.s;
      w.dir = next.s < 8 ? 1 : next.s > next.path.len - 8 ? -1 : this.dice() < 0.5 ? 1 : -1;
      w.side = Math.min(w.side, next.path.room);
      return;
    }
    if (w.act === 'play') {
      w.until -= dt;
      if (w.until > 0 || !w.stay) return;
      w.until = 1.5 + this.dice() * 7;
      const a = this.dice() * 6.28;
      const r = 1.5 + this.dice() * 6;
      const [x, z] = [w.stay.x + Math.cos(a) * r, w.stay.z + Math.sin(a) * r];
      for (let k = 1; k <= 4; k++) if (this.ground.touches(w.renderX + ((x - w.renderX) * k) / 4, w.renderZ + ((z - w.renderZ) * k) / 4, 0.4)) return;
      if (this.ground.toStreet(x, z, -1) < 2) return;
      w.goalX = x;
      w.goalZ = z;
      return;
    }
    // Whoever waits or sits finds something else to do now and then
    if (w.until === Infinity) return;
    w.until -= dt;
    if (w.until > 0) return;
    w.until = 9 + this.dice() * 24;
    this.idle(w, 0.45);
  }

  /** The line at Kelly's moves up. */
  private moveLine(dt: number): void {
    if ((this.line -= dt) > 0) return;
    this.line = 14 + this.dice() * 16;
    const line = this.stays.filter((s) => s.what === 'kellys');
    const first = line[0].who;
    if (!first || first.distance > this.reach) return;
    // The first one has their food and goes for a walk with it
    const next = this.paths.closest(first.renderX, first.renderZ, 14, (p, x, z) => p.kind === 'walk' && this.isOpen(first.renderX, first.renderZ, x, z));
    if (!next || line.filter((s) => s.who).length < 2) return;
    line[0].who = null;
    first.stay = null;
    Object.assign(first, { act: 'walk', path: next.path, s: next.s, dir: this.dice() < 0.5 ? 1 : -1, side: next.path.room * 0.5, speed: 1.3, arms: 'carry' });
    this.take(first, PIECE.phone, false);
    this.take(first, PIECE.bag, true);
    for (let k = 1; k < line.length; k++) {
      const who = line[k].who;
      if (!who || line[k - 1].who) continue;
      line[k].who = null;
      line[k - 1].who = who;
      who.stay = line[k - 1];
      who.goalX = who.stay.x;
      who.goalZ = who.stay.z;
      who.face = who.stay.heading;
    }
  }

  // ---------------------------------------------------------------- finding the way

  /** The next step along the path. */
  private follow(w: Walker): void {
    const path = w.path!;
    // Two side by side take up the whole walk
    along(path, w.s, w.pair && path.curb ? path.curb * Math.min(0.33, path.room) : w.side * w.dir, this.spot);
    w.goalX = this.spot.x;
    w.goalZ = this.spot.z;
  }

  /** Whether the way they are going ends past the barrier. The other way is only better when it leads back inside. */
  private leavesMap(w: Walker): boolean {
    const { spot } = this;
    along(w.path!, w.s + w.dir * 0.8, 0, spot);
    const there = pastMapEnd(spot.x, spot.z);
    if (there < -1.5) return false;
    along(w.path!, w.s - w.dir * 0.8, 0, spot);
    return pastMapEnd(spot.x, spot.z) < there;
  }

  private turnBack(w: Walker): void {
    w.dir = w.dir === 1 ? -1 : 1;
    w.s = Math.min(w.path!.len - 1, Math.max(1, w.s));
  }

  /** Whether one can walk straight from one place to another without setting foot on a street. */
  private isOpen(x: number, z: number, tx: number, tz: number): boolean {
    for (let k = 1; k <= 5; k++) if (this.ground.toStreet(x + ((tx - x) * k) / 5, z + ((tz - z) * k) / 5, -1) < 0.1) return false;
    return true;
  }

  /** Goes on along another sidewalk that begins here, without setting foot on a street. */
  private turnOff(w: Walker, reach: number): boolean {
    const own = w.path!;
    const { spot, ground } = this;
    const next = this.paths.closest(w.renderX, w.renderZ, reach, (p, x, z) => p !== own && p.kind === own.kind && this.isOpen(w.renderX, w.renderZ, x, z));
    if (!next) return false;
    // Away from the corner
    const room = (dir: number): number => {
      const s = next.s + dir * 9;
      if (s < 0 || s > next.path.len) return -1;
      along(next.path, s, 0, spot);
      return ground.toStreet(spot.x, spot.z, next.path.road);
    };
    const [there, back] = [room(1), room(-1)];
    if (Math.max(there, back) < 0.3) return false;
    w.path = next.path;
    w.s = next.s;
    w.dir = Math.abs(there - back) < 0.5 ? (this.dice() < 0.5 ? 1 : -1) : there > back ? 1 : -1;
    w.side = Math.min(w.side, next.path.room);
    return true;
  }

  /** At every corner: whether to go straight on over the side street, around the corner, or over a crosswalk. */
  private lookOut(w: Walker, path: Path): void {
    const { spot, ground, dice } = this;
    // The crosswalk one walks past
    const c = this.crosswalks.from(w.renderX, w.renderZ, 2.4 + path.room);
    if (c && w.last !== c && !(w.last && w.last.ax === c.bx && w.last.az === c.bz)) {
      w.last = c;
      const long = Math.hypot(c.bx - c.ax, c.bz - c.az);
      // It has to begin and end on a sidewalk, and not on yet another street
      const lands = (x: number, z: number, by: number): boolean => ground.toStreet(x + ((c.bx - c.ax) / long) * by, z + ((c.bz - c.az) / long) * by, -1) > 0.35;
      if (dice() < 0.3 && lands(c.ax, c.az, -CURB) && lands(c.bx, c.bz, CURB)) return this.waitAt(w, c, null);
    }
    along(path, w.s + w.dir * 1.5, 0, spot);
    const [x, z] = [spot.x, spot.z];
    if (ground.toStreet(x, z, path.road) > 0.3) return;
    along(path, w.s, 0, spot);
    if (ground.toStreet(spot.x, spot.z, path.road) < 0.12) {
      // Too far already: back to where the walk is a walk
      this.turnBack(w);
      for (let d = 0.4; d < 8; d += 0.4) {
        along(path, w.s + d * w.dir, 0, spot);
        if (ground.toStreet(spot.x, spot.z, path.road) < 0.4) continue;
        w.s += d * w.dir;
        break;
      }
      return;
    }
    // How far it is to the other side
    let over = 0;
    for (let d = 2.2; d < 24; d += 0.6) {
      const s = w.s + d * w.dir;
      if (s < 0.5 || s > path.len - 0.5) break;
      along(path, s, 0, spot);
      if (ground.toStreet(spot.x, spot.z, path.road) > 0.45) {
        over = d;
        break;
      }
    }
    const street = REVERE_CITY.roads[ground.streetAt((x + spot.x) / 2, (z + spot.z) / 2)];
    const painted = over > 0 && this.crosswalks.from(x, z, 5) !== null;
    // Only a small side street is crossed where nothing is painted
    if (over > 0 && (painted || (street?.t === 2 && over < 13.5)) && dice() < 0.72) {
      const s = w.s + (over + 0.2) * w.dir;
      along(path, w.s + 0.7 * w.dir, w.side * w.dir, spot);
      const from = { ax: spot.x, az: spot.z, bx: 0, bz: 0 };
      along(path, s, w.side * w.dir, spot);
      from.bx = spot.x;
      from.bz = spot.z;
      this.waitAt(w, from, { path, s, dir: w.dir });
      return;
    }
    if (!this.turnOff(w, 8)) this.turnBack(w);
  }

  private waitAt(w: Walker, c: Crosswalk, after: Walker['after']): void {
    const long = Math.hypot(c.bx - c.ax, c.bz - c.az);
    const [ux, uz] = [(c.bx - c.ax) / long, (c.bz - c.az) / long];
    w.act = 'wait';
    w.crossing = c;
    w.after = after;
    w.goalX = c.ax - ux * CURB;
    w.goalZ = c.az - uz * CURB;
    w.face = Math.atan2(ux, -uz);
    w.patience = 34;
    w.think = 0.1;
  }

  /** How fast to go over a street right now, or null while its light says no. */
  private mayGo(c: Crosswalk, clock: number, speed: number): number | null {
    let phase = this.lights.get(c);
    const long = Math.hypot(c.bx - c.ax, c.bz - c.az);
    if (phase === undefined) {
      const [ux, uz] = [(c.bx - c.ax) / long, (c.bz - c.az) / long];
      const line = this.signals.find((l) => {
        const [dx, dz] = [l.x - c.ax, l.z - c.az];
        const across = dx * ux + dz * uz;
        return Math.abs(l.dirX * ux + l.dirZ * uz) < 0.6 && across > -2 && across < long + 2 && Math.abs(dx * uz - dz * ux) < 9;
      });
      phase = line ? line.phase : null;
      this.lights.set(c, phase);
    }
    // Nobody dawdles there, each as well as they can
    if (phase === null) return Math.max(1.05, speed * 1.12);
    // Theirs is green while the cars have red, and one is over before that ends
    const red = sinceGreen(clock, phase) - LIGHTS.green - LIGHTS.yellow;
    const left = LIGHTS.cycle - LIGHTS.green - LIGHTS.yellow - red;
    const pace = Math.max(speed, 1.4, long / Math.max(0.1, left - 0.2));
    return red > 0.2 && pace < 2.1 ? pace : null;
  }

  // ---------------------------------------------------------------- moving

  /** Steps out of the way of the player and of each other. */
  private dodge(w: Walker, dt: number, player: Player, clearSpot: { x: number; z: number; radius: number } | null, others: boolean): void {
    if (w.sits) return;
    const dx = w.renderX - player.x;
    const dz = w.renderZ - player.z;
    if (w.distance < 32 && w.dodging <= 0.4) {
      if (!player.driving) {
        if (w.distance < 1.25 && w.distance > 0.01) this.stepAside(w, dx / w.distance, dz / w.distance, 0.75, 0.7);
      } else {
        const [fx, fz] = [Math.sin(player.heading), -Math.cos(player.heading)];
        const v = Math.abs(player.speed);
        const way = player.speed < 0 ? -1 : 1;
        const ahead = (dx * fx + dz * fz) * way;
        const off = dz * fx - dx * fz;
        // On the way of the car within the next second and a half, or nearly touching it
        if (ahead > -3 && ahead < 3.4 + v * 1.5 && Math.abs(off) < (v > 1 ? 1.9 : 1.45)) {
          const side = off >= 0 ? 1 : -1;
          this.stepAside(w, -fz * side, fx * side, 2.5 - Math.abs(off), 1);
        }
      }
    }
    if (w.dodging > 0) w.dodging -= dt;
    else {
      w.toX *= 0.94;
      w.toZ *= 0.94;
      if (others && (w.act === 'walk' || w.act === 'follow')) {
        const fx = Math.sin(w.heading);
        const fz = -Math.cos(w.heading);
        // Room for each other, sideways only so that nobody is held up
        if (!this.passPost(w, fx, fz)) for (const o of this.walkers) {
          if (o === w || !o.active || o.leader === w || Math.abs(o.renderX - w.renderX) > 2.6 || Math.abs(o.renderZ - w.renderZ) > 2.6) continue;
          const ox = o.renderX - w.renderX;
          const oz = o.renderZ - w.renderZ;
          const ahead = ox * fx + oz * fz;
          const off = oz * fx - ox * fz;
          if (ahead < -0.3 || ahead > 2.6 || Math.abs(off) > 0.62) continue;
          const side = off > 0 ? -1 : 1;
          const by = 0.68 - Math.abs(off);
          this.stepAround(w, -fz * side, fx * side, by, 1.36 - by);
          break;
        }
      }
    }
    if (clearSpot) {
      const [cx, cz] = [w.goalX - clearSpot.x, w.goalZ - clearSpot.z];
      const d = Math.hypot(cx, cz);
      if (d < clearSpot.radius) {
        w.toX = (cx / Math.max(0.1, d)) * (clearSpot.radius - d);
        w.toZ = (cz / Math.max(0.1, d)) * (clearSpot.radius - d);
      }
    }
    // Not over the railing of a bridge
    const most = w.path?.upper ? 0.35 : 3;
    const long = Math.hypot(w.toX, w.toZ);
    const cut = long > most ? most / long : 1;
    const share = Math.min(1, dt * 4);
    w.dodgeX += (w.toX * cut - w.dodgeX) * share;
    w.dodgeZ += (w.toZ * cut - w.dodgeZ) * share;
  }

  /** Around a pole or a tree that is in the way. */
  private passPost(w: Walker, fx: number, fz: number): boolean {
    for (const d of [0.6, 3]) {
      const list = this.posts.get(squareOf(w.renderX + fx * d, w.renderZ + fz * d));
      if (!list) continue;
      for (let k = 0; k < list.length; k += 3) {
        const ox = list[k] - w.renderX;
        const oz = list[k + 1] - w.renderZ;
        const ahead = ox * fx + oz * fz;
        const off = oz * fx - ox * fz;
        const room = list[k + 2] + 0.34;
        if (ahead < -0.4 || ahead > 3 || Math.abs(off) > room) continue;
        // On the side away from the street, unless they are nearly past it on the other
        const inner = -(w.path?.curb ?? 0) * w.dir;
        const side = Math.abs(off) > 0.25 || inner === 0 ? (off > 0 ? -1 : 1) : inner;
        this.stepAround(w, -fz * side, fx * side, room + off * side, room - off * side);
        return true;
      }
    }
    return false;
  }

  /** Around something, on this side by so much or on the other by `other`, but never onto the street for it. */
  private stepAround(w: Walker, x: number, z: number, by: number, other: number): void {
    const isWalk = (d: number): boolean => this.ground.toStreet(w.renderX + x * d, w.renderZ + z * d, -1) > 0.12;
    if (isWalk(by)) this.stepAside(w, x, z, by, 0.8);
    else if (isWalk(-other)) this.stepAside(w, x, z, -other, 0.8);
  }

  private stepAside(w: Walker, x: number, z: number, by: number, seconds: number): void {
    w.toX = w.dodgeX + x * by;
    w.toZ = w.dodgeZ + z * by;
    w.dodging = seconds;
  }

  /** Everybody gets dressed anew, for another season. */
  public forget(): void {
    this.playerX = NaN;
  }

  /** The horn: everybody close by gets out of the way. */
  public hearHorn(x: number, z: number): void {
    for (const w of this.walkers) {
      const d = Math.hypot(w.renderX - x, w.renderZ - z);
      if (w.active && !w.sits && d > 0.5 && d < 16) this.stepAside(w, (w.renderX - x) / d, (w.renderZ - z) / d, 1.4, 1.2);
    }
  }

  private move(w: Walker, dt: number): void {
    // Runs for everybody on each frame, so no lists here, nor in dodge() and passPost(): they would be garbage right away
    const mx = w.goalX + w.dodgeX - w.renderX;
    const mz = w.goalZ + w.dodgeZ - w.renderZ;
    const d = Math.hypot(mx, mz);
    // Everybody moves on their own feet, however far behind they are
    const most = (w.dodging > 0 ? Math.max(2.8, w.speed * 1.5) : w.act === 'follow' || w.act === 'lead' ? (w.leader!.pace + 0.5) * 1.35 : w.act === 'cross' ? w.until * 1.6 : w.speed * 1.45) * dt;
    const step = d > most ? most / d : 1;
    if (d > 0.0005) {
      w.renderX += mx * step;
      w.renderZ += mz * step;
    }
    const v = dt > 0 ? (d * step) / dt : 0;
    w.pace += (v - w.pace) * Math.min(1, dt * 9);
    w.gone += d * step;
    // The dog and the stroller are always right in front of their owner
    const turn = w.act === 'lead' ? w.face : w.pace > 0.35 && d * step > 0.002 ? Math.atan2(mx, -mz) : w.act === 'walk' || w.act === 'play' ? w.heading : w.face;
    w.heading += angleTo(w.heading, turn) * Math.min(1, dt * (w.act === 'lead' ? 9 : 5.5));
    w.poll -= dt;
    if (w.poll <= 0) {
      w.poll = w.pace > 0.2 ? 0.2 : 1.5;
      w.floor = this.ground.height(w.renderX, w.renderZ, w.level ?? (w.path?.upper ? 99 : undefined));
    }
    w.renderY += (w.floor - w.renderY) * Math.min(1, dt * 9);
  }
}
