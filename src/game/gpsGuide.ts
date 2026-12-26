import { getRoadLaneSpec, type RoadData } from '../data/revereCity';
import type { WantedTurn } from './easyDriving';
import type { LotPaths, LotWay } from './lotPaths';
import { LOT, StreetNetwork, StreetRoute, StreetSpot, headingOf, wrapAngle } from './streetNetwork';
import { guideLane, wayAlong } from './trafficStreets';

/**
 * GPS guidance: the way to a place, how far along it the car is, what the next turn is, and when to look for
 * another way. Plain math (no three.js and no page), so it can be driven outside the browser:
 *   npm run verify:gps
 */

export interface GpsPlace {
  name: string;
  x: number;
  z: number;
}

/** The way from one place to another. */
export interface GpsTrip {
  /** Meters by road. */
  length: number;
  /** The way the car faces as it sets off, and as it arrives. */
  from: number;
  to: number;
}

export type TurnKind = 'left' | 'right' | 'slight-left' | 'slight-right' | 'about' | 'circle' | 'straight' | 'arrive';

export interface GpsTurn {
  /** Meters from the start of the route. */
  at: number;
  kind: TurnKind;
  text: string;
  /** For Easy Cruise: the street to take there. */
  wanted?: WantedTurn;
}

export interface GpsPrompt {
  turn: GpsTurn;
  /** Meters to go until the turn. */
  distance: number;
  /** The turn after it, if it follows at once. */
  then: GpsTurn | null;
}

/** Further from the line than this (m) for this long (s) means the car has gone another way. */
const OFF_ROUTE = 24;
const OFF_ROUTE_TIME = 0.6;
/** Driving the wrong way along the route for this long (s) means the same. */
const WRONG_WAY_TIME = 1.2;
/** Never look for another way more often than this (s). */
const REROUTE_PAUSE = 1.5;
const ARRIVE_WITHIN = 20;
/** Turns closer together than this (m) are one turn, as when crossing a divided road. */
const ONE_TURN = 24;
const THEN_WITHIN = 90;
/** What a meter across a parking lot counts for next to one on the street, as it is slower going. */
const LOT_COST = 1.6;

/** What people here call a street, where the map has its official name. */
export const LOCAL_NAMES: Record<string, string> = { 'Mahoney Circle': 'Bell Circle', 'Robert M. Copeland Circle': 'Copeland Circle' };
const SHORT: [RegExp, string][] = [
  [/^Veterans of Foreign Wars\b/, 'VFW'],
  [/\bStreet\b/, 'St'],
  [/\bAvenue\b/, 'Ave'],
  [/\bBoulevard\b/, 'Blvd'],
  [/\bParkway\b/, 'Pkwy'],
  [/\bHighway\b/, 'Hwy'],
  [/\bExpressway\b/, 'Expy'],
  [/\bRoad\b/, 'Rd'],
  [/\bDrive\b/, 'Dr'],
  [/\bExtension\b/, 'Ext'],
];

export function shortStreetName(name: string): string {
  let out = LOCAL_NAMES[name] ?? name;
  for (const [word, short] of SHORT) out = out.replace(word, short);
  return out;
}

/** Feet when near and miles when far, rounded the way a GPS says them. */
export function sayDistance(meters: number): string {
  const feet = meters * 3.28084;
  if (feet < 1000) return `${Math.max(0, feet < 100 ? Math.round(feet / 10) * 10 : Math.round(feet / 50) * 50)} ft`;
  const miles = meters / 1609.344;
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
}

/** The way a line runs at its first point. */
function firstHeading(points: [number, number][]): number {
  const [x, z] = points[0];
  const next = points.find((p) => Math.hypot(p[0] - x, p[1] - z) > 0.5) ?? points[points.length - 1];
  return headingOf(next[0] - x, next[1] - z);
}

const isCircle = (r: RoadData | undefined) => Boolean(r?.ow && /\bCircle$/.test(r.n));
const nth = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export class GpsGuide {
  public place: GpsPlace | null = null;
  public route: StreetRoute | null = null;
  public turns: GpsTurn[] = [];
  /** Meters driven along the route. */
  public along = 0;
  /** Goes up whenever there is a new line to draw. */
  public version = 0;
  /** Where the route comes out of a parking lot onto the middle of a street, in meters along it. -1 = it does not. */
  public outOfLot = -1;

  private far: number[] = []; // meters from the start at each point of the route
  private step = 0;
  private offFor = 0;
  private wrongFor = 0;
  private sinceRoute = 0;

  constructor(
    private readonly network: StreetNetwork,
    private readonly roads: RoadData[],
    /** The ways in and out of parking lots. Without it every trip starts and ends on a street. */
    private readonly lots?: LotPaths
  ) {}

  public get left(): number {
    return this.route ? Math.max(0, this.route.length - this.along) : 0;
  }

  /** The point of the route the car is driving toward. */
  public get nextPoint(): number {
    return this.step + 1;
  }

  /** Room to turn at a spot in a parking lot (m). */
  public roomAt(x: number, z: number): number {
    return this.lots?.roomAt(x, z) ?? 0;
  }

  /** The way to a place without setting off, for showing how far it is. */
  public preview(place: GpsPlace, x: number, z: number, heading: number): StreetRoute | null {
    type End = { spot: StreetSpot; way: LotWay | null };
    const { network, lots } = this;
    const atGates = (ways: LotWay[]): End[] =>
      ways.flatMap((way) => {
        const spot = network.nearest(way.gate[0], way.gate[1]);
        return spot ? [{ spot, way }] : [];
      });
    const onStreet = (spot: StreetSpot | null): End[] => (spot ? [{ spot, way: null }] : []);
    let starts = atGates(lots?.toCar(x, z, heading) ?? []);
    const inLot = starts.length > 0;
    if (!inLot) starts = onStreet(network.nearest(x, z, heading));
    let ends = atGates(lots?.toDoor(place.x, place.z) ?? []);
    if (ends.length === 0) ends = onStreet(network.nearest(place.x, place.z));

    let best: { route: StreetRoute; from: LotWay | null; to: LotWay | null } | null = null;
    let least = Infinity;
    for (const from of starts) {
      for (const to of ends) {
        const lotCost = ((from.way?.length ?? 0) + (to.way?.length ?? 0)) * LOT_COST;
        if (lotCost >= least) continue;
        const route = network.route(from.spot, to.spot, from.way ? undefined : heading);
        if (!route || route.length + lotCost >= least) continue;
        least = route.length + lotCost;
        best = { route, from: from.way, to: to.way };
      }
    }
    // From one shop to another in the same lot there is no need to go out on the street
    const across = inLot ? lots!.across(x, z, heading, place.x, place.z) : null;
    if (across && across.length * LOT_COST < least) {
      const n = across.points.length;
      return { points: across.points, roads: new Array(n - 1).fill(LOT), nodes: new Array(n).fill(-1), length: across.length };
    }
    if (!best) return null;
    const { from, to } = best;
    if (!from && !to) return best.route;
    let route: { points: [number, number][]; roads: number[]; nodes: number[] } = best.route;
    let before = from ? [...from.points].reverse() : [];
    let after = to?.points ?? [];
    if (from && to && Math.hypot(from.gate[0] - to.gate[0], from.gate[1] - to.gate[1]) < 3) {
      // Out and straight back in by the same entrance: stay in the lot
      route = { points: [from.gate], roads: [], nodes: [-1] };
      before = before.slice(0, -1);
      after = after.slice(1);
    }
    const points = [...before, ...route.points, ...after];
    let length = 0;
    for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    return {
      points,
      roads: [...before.map(() => LOT), ...route.roads, ...after.map(() => LOT)],
      nodes: [...before.map(() => -1), ...route.nodes, ...after.map(() => -1)],
      length,
    };
  }

  /** How far it is by street from one place to another, without setting off. Parking lots are left out, as they take longer to look into. */
  public trip(from: { x: number; z: number; heading: number }, to: { x: number; z: number }): GpsTrip | null {
    const start = this.network.nearest(from.x, from.z, from.heading);
    const end = this.network.nearest(to.x, to.z);
    const route = start && end && this.network.route(start, end, from.heading);
    if (!route) return null;
    const back = route.points.slice().reverse();
    return { length: route.length, from: firstHeading(route.points), to: firstHeading(back) + Math.PI };
  }

  public start(place: GpsPlace, x: number, z: number, heading: number): boolean {
    const route = this.preview(place, x, z, heading);
    if (!route) return false;
    this.place = place;
    this.follow(route, heading);
    return true;
  }

  public stop(): void {
    if (this.route) this.version++;
    this.place = null;
    this.route = null;
    this.turns = [];
    this.along = 0;
  }

  /** Looks for the way again from where the car is now, for instance after jumping somewhere else. */
  public again(x: number, z: number, heading: number): boolean {
    return this.place ? this.start(this.place, x, z, heading) : false;
  }

  private follow(route: StreetRoute, heading: number): void {
    this.route = route;
    this.far = [0];
    for (let i = 1; i < route.points.length; i++) {
      const [a, b] = [route.points[i - 1], route.points[i]];
      this.far.push(this.far[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.step = 0;
    this.along = 0;
    this.offFor = 0;
    this.wrongFor = 0;
    this.sinceRoute = 0;
    this.turns = this.findTurns(heading);
    this.version++;
  }

  /** Call every frame while driving. Says so when the route has changed or the place is reached. */
  public update(dt: number, x: number, z: number, heading: number, speed: number): 'rerouted' | 'arrived' | null {
    const { route, far } = this;
    if (!route) return null;
    this.sinceRoute += dt;

    // Where on the route is the car? Only look near where it was, as a route can pass the same corner twice
    let best = Infinity;
    let at = this.along;
    let step = this.step;
    const reach = 60 + speed * dt * 2;
    for (let i = Math.max(0, this.step - 4); i < route.points.length - 1; i++) {
      if (far[i] > this.along + reach) break;
      const [ax, az] = route.points[i];
      const ex = route.points[i + 1][0] - ax;
      const ez = route.points[i + 1][1] - az;
      const l2 = ex * ex + ez * ez;
      const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
      const d = Math.hypot(x - ax - ex * t, z - az - ez * t);
      // Of two stretches equally near, the one the car is pointing along
      const cost = d + (l2 > 1e-9 ? (1 - Math.cos(headingOf(ex, ez) - heading)) * 4 : 0);
      if (cost < best) {
        best = cost;
        at = far[i] + Math.sqrt(l2) * t;
        step = i;
      }
    }
    const [ax, az] = route.points[step];
    const [bx, bz] = route.points[step + 1];
    const l = Math.max(1e-6, Math.hypot(bx - ax, bz - az));
    const t = (at - far[step]) / l;
    const away = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);

    if (away < OFF_ROUTE) {
      this.along = at;
      this.step = step;
      this.offFor = 0;
      const toPlace = Math.hypot(x - route.points[route.points.length - 1][0], z - route.points[route.points.length - 1][1]);
      if (this.left < ARRIVE_WITHIN && toPlace < ARRIVE_WITHIN + 8) return 'arrived';
    } else {
      this.offFor += dt;
    }
    const wrongWay = speed > 4 && Math.cos(headingOf(bx - ax, bz - az) - heading) < -0.5;
    this.wrongFor = wrongWay ? this.wrongFor + dt : 0;

    if ((this.offFor > OFF_ROUTE_TIME || this.wrongFor > WRONG_WAY_TIME) && this.sinceRoute > REROUTE_PAUSE) {
      this.sinceRoute = 0;
      return this.again(x, z, heading) ? 'rerouted' : null;
    }
    return null;
  }

  /** What to tell the driver now. */
  public prompt(): GpsPrompt | null {
    const i = this.turns.findIndex((t) => t.at > this.along - 4);
    if (i < 0) return null;
    const turn = this.turns[i];
    const next = this.turns[i + 1];
    return {
      turn,
      distance: Math.max(0, turn.at - this.along),
      then: next && next.kind !== 'arrive' && next.at - turn.at < THEN_WITHIN ? next : null,
    };
  }

  /** A spot in the car's lane a little way along the route, and the way the road runs there. */
  public laneAhead(meters: number): { x: number; z: number; heading: number } | null {
    const line = { x: new Float32Array(12), z: new Float32Array(12), s: new Float32Array(12) };
    const n = this.lineAhead(line, 3, 3, meters + 12);
    if (n < 3) return null;
    const i = Math.min(n - 2, Math.round(meters / 3) + 1);
    return { x: line.x[i], z: line.z[i], heading: headingOf(line.x[i + 1] - line.x[i], line.z[i + 1] - line.z[i]) };
  }

  /** The street this far along the route (m); -1 for a turnaround at the edge of the map, LOT in a parking lot. */
  public roadAt(meters: number): number {
    return this.route ? this.route.roads[this.spotAt(meters, this.step).i] : -1;
  }

  /** The spot this far along the route (m). */
  private spotAt(meters: number, hint = 0): { x: number; z: number; i: number } {
    const { points } = this.route!;
    const m = Math.max(0, Math.min(this.far[this.far.length - 1], meters));
    let i = hint;
    while (i > 0 && this.far[i] > m) i--;
    while (i < points.length - 2 && this.far[i + 1] < m) i++;
    const l = this.far[i + 1] - this.far[i];
    const t = l > 1e-9 ? (m - this.far[i]) / l : 0;
    return { x: points[i][0] + (points[i + 1][0] - points[i][0]) * t, z: points[i][1] + (points[i + 1][1] - points[i][1]) * t, i };
  }

  /** The way the route runs over the few meters before (or after) a point, so kinks in the map do not count. */
  private headingNear(point: number, side: -1 | 1): number {
    const at = this.far[point];
    const near = this.spotAt(at + side * 2, point);
    const off = this.spotAt(at + side * 14, point);
    return side < 0 ? headingOf(near.x - off.x, near.z - off.z) : headingOf(off.x - near.x, off.z - near.z);
  }

  /** The next street with a name from this step on: what a ramp leads to. */
  private nameFrom(step: number): string {
    const { roads } = this.route!;
    for (let i = step; i < roads.length; i++) {
      const n = this.roads[roads[i]]?.n;
      if (n) return shortStreetName(n);
    }
    return '';
  }

  private findTurns(heading: number): GpsTurn[] {
    const { points, roads, nodes, length } = this.route!;
    this.outOfLot = -1;
    const found: { point: number; into: number; swing: number; side: number; first: number }[] = [];

    for (let i = 1; i < points.length - 1; i++) {
      const from = roads[i - 1];
      const to = roads[i];
      if ((from < 0 && to < 0) || from === LOT || to === LOT) continue;
      if (to < 0) {
        found.push({ point: i, into: i, swing: Math.PI, side: 1, first: this.headingNear(i, -1) });
        continue;
      }
      const ways = this.network.waysOn(nodes[i], nodes[i - 1]);
      if (from < 0 || ways.length === 0) continue;
      const came = headingOf(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      const goes = headingOf(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
      const before = this.headingNear(i, -1);
      const swing = wrapAngle(this.headingNear(i, 1) - before);

      // Left alone, the car stays on its street, or takes the straightest one where that ends (RoadGuide.nextRoad)
      let usual = ways.find((w) => w.road === from && Math.abs(wrapAngle(w.heading - came)) < 1.6);
      if (!usual) {
        let least = 1.15;
        for (const w of ways) {
          const cost = Math.abs(wrapAngle(w.heading - came)) - (this.roads[w.road].n && this.roads[w.road].n === this.roads[from].n ? 0.3 : 0);
          if (cost < least) [least, usual] = [cost, w];
        }
      }
      const isUsual = usual !== undefined && Math.abs(wrapAngle(usual.heading - goes)) < 0.02;
      const joinsCircle = isCircle(this.roads[to]) && !isCircle(this.roads[from]);
      // Nothing to do, though a sharp corner onto a street with another name is worth saying
      const samePlace = Math.abs(swing) < 0.7 || this.roads[to].n === this.roads[from].n;
      if ((isUsual || ways.length < 2) && samePlace && !(joinsCircle && ways.length > 1)) continue;
      const side = usual && !isUsual ? wrapAngle(goes - usual.heading) : swing;
      found.push({ point: i, into: i, swing, side, first: before });
    }

    // Crossing both halves of a divided road is one turn to the driver
    for (let i = 1; i < found.length; i++) {
      const [a, b] = [found[i - 1], found[i]];
      if (this.far[b.point] - this.far[a.into] > ONE_TURN || isCircle(this.roads[roads[a.into]]) || isCircle(this.roads[roads[b.into]])) continue;
      const total = wrapAngle(this.headingNear(b.into, 1) - a.first);
      // Right and then left again is two turns, unless both are so small that it is hardly either
      if (a.swing * b.swing < 0 && Math.abs(total) < 0.5 && Math.max(Math.abs(a.swing), Math.abs(b.swing)) > 0.5) continue;
      a.into = b.into;
      a.swing = Math.abs(total) > 2.6 ? Math.PI * Math.sign(a.swing || total) : total;
      a.side = Math.abs(total) > 0.2 ? total : a.side;
      found.splice(i--, 1);
    }

    const turns: GpsTurn[] = [];
    const first = headingOf(points[1][0] - points[0][0], points[1][1] - points[0][1]);
    if (Math.cos(first - heading) < -0.3) turns.push({ at: 0, kind: 'about', text: roads[0] === LOT ? 'Turn around' : 'Make a U-turn' });

    for (const f of found) {
      const into = this.roads[roads[f.into]];
      const name = this.nameFrom(f.into);
      const onto = name ? ` onto ${name}` : '';
      const right = f.side >= 0;
      const big = Math.abs(f.swing);
      const at = this.far[f.point];
      if (isCircle(into) && !isCircle(this.roads[roads[f.point - 1]])) {
        // Some streets cut through the middle of a rotary and join it from the inside, by a left turn
        if (f.side < 0) turns.push({ at, kind: 'left', text: `Turn left onto ${shortStreetName(into.n)}` });
        else turns.push({ at, kind: 'circle', text: this.circleText(f.into) });
      } else if (isCircle(this.roads[roads[f.point - 1]])) {
        turns.push({ at, kind: right ? 'right' : 'left', text: `Exit${onto}` });
      } else if (big > 2.6) {
        turns.push({ at, kind: 'about', text: `Make a U-turn${onto}` });
      } else if (into && !into.n && big < 1.1) {
        turns.push({ at, kind: right ? 'slight-right' : 'slight-left', text: `Take the ramp${name ? ` to ${name}` : ''}` });
      } else if (big < 0.35) {
        turns.push({ at, kind: right ? 'slight-right' : 'slight-left', text: `Keep ${right ? 'right' : 'left'}${onto}` });
      } else if (big < 0.8) {
        turns.push({ at, kind: f.swing > 0 ? 'slight-right' : 'slight-left', text: `Bear ${f.swing > 0 ? 'right' : 'left'}${onto}` });
      } else {
        turns.push({ at, kind: f.swing > 0 ? 'right' : 'left', text: `Turn ${f.swing > 0 ? 'right' : 'left'}${onto}` });
      }
    }
    found.forEach((f, i) => {
      const turn = turns[turns.length - found.length + i];
      const [p, q] = [points[f.point], points[f.point + 1]];
      if (turn.kind !== 'about') {
        turn.wanted = { x: p[0], z: p[1], side: turn.kind.includes('left') ? -1 : 1, heading: headingOf(q[0] - p[0], q[1] - p[1]) };
      }
    });
    // In and out of parking lots
    for (let i = 1; i < points.length - 1; i++) {
      const enters = roads[i] === LOT;
      if (enters === (roads[i - 1] === LOT)) continue;
      const swing = wrapAngle(this.headingNear(i, 1) - this.headingNear(i, -1));
      const kind = Math.abs(swing) < 0.5 ? 'straight' : swing > 0 ? 'right' : 'left';
      const way = kind === 'straight' ? (enters ? 'Go ahead' : 'Continue') : `Turn ${kind}`;
      const name = enters ? '' : this.nameFrom(i);
      turns.push({ at: this.far[i], kind, text: enters ? `${way} into the parking lot` : `${way}${name ? ` onto ${name}` : ' out of the parking lot'}` });
      if (!enters) this.outOfLot = this.far[i];
    }
    turns.sort((a, b) => a.at - b.at);
    turns.push({ at: length, kind: 'arrive', text: `Arrive at ${this.place!.name}` });
    return turns;
  }

  /** "At Bell Circle, take the 2nd exit onto Beach St" */
  private circleText(into: number): string {
    const { roads, nodes } = this.route!;
    const circle = shortStreetName(this.roads[roads[into]].n);
    let exits = 0;
    let i = into + 1;
    for (; i < roads.length && isCircle(this.roads[roads[i]]); i++) {
      if (this.network.waysOn(nodes[i], nodes[i - 1]).some((w) => !isCircle(this.roads[w.road]))) exits++;
    }
    const name = i < roads.length ? this.nameFrom(i) : '';
    return `At ${circle}, take the ${nth(exits + 1)} exit${name ? ` onto ${name}` : ''}`;
  }

  /**
   * The middle of the line to draw on the road: from `behind` meters back to `ahead` meters on, in the lane the
   * car drives in, with corners rounded. Fills x, z and meters-along for each point and returns how many.
   */
  public lineAhead(out: { x: Float32Array; z: Float32Array; s: Float32Array }, spacing: number, behind: number, ahead: number): number {
    if (!this.route) return 0;
    const from = Math.max(0, Math.floor((this.along - behind) / spacing) * spacing);
    const to = Math.min(this.route.length, this.along + ahead);
    const n = Math.min(out.x.length, Math.floor((to - from) / spacing) + 1);
    if (n < 3) return 0;
    const off = new Float32Array(n);
    const inLot = new Uint8Array(n);
    const lane = (i: number): number => {
      const road = this.roads[this.route!.roads[i]];
      if (!road) return 0;
      const [a, b] = [this.route!.points[i], this.route!.points[i + 1]];
      // Where cars park along one side only, it depends on which way we go
      return guideLane(road, getRoadLaneSpec(road).shift && !road.ow ? wayAlong(road, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[0] - a[0], b[1] - a[1]) : 1);
    };
    let hint = this.step;
    let was = -1;
    for (let i = 0; i < n; i++) {
      out.s[i] = from + i * spacing;
      const p = this.spotAt(out.s[i], hint);
      hint = p.i;
      out.x[i] = p.x;
      out.z[i] = p.z;
      off[i] = i > 0 && p.i === was ? off[i - 1] : lane(p.i);
      was = p.i;
      inLot[i] = this.route.roads[p.i] === LOT ? 1 : 0;
    }
    const smooth = (v: Float32Array, times: number) => {
      const was = new Float32Array(n);
      for (let k = 0; k < times; k++) {
        was.set(v.subarray(0, n));
        // Tight corners between parked cars are rounded only a little
        for (let i = 1; i < n - 1; i++) if (k === 0 || !inLot[i]) v[i] = (was[i - 1] + 2 * was[i] + was[i + 1]) / 4;
      }
    };
    smooth(out.x, 3);
    smooth(out.z, 3);
    smooth(off, 4);
    const x = out.x.slice(0, n);
    const z = out.z.slice(0, n);
    for (let i = 0; i < n; i++) {
      const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
      const l = Math.max(1e-6, Math.hypot(x[b] - x[a], z[b] - z[a]));
      out.x[i] = x[i] - ((z[b] - z[a]) / l) * off[i];
      out.z[i] = z[i] + ((x[b] - x[a]) / l) * off[i];
    }
    smooth(out.x, 2);
    smooth(out.z, 2);
    return n;
  }
}
