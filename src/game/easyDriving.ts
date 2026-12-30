import { RoadData, besideLanes, getRoadLaneSpec } from '../data/revereCity';
import { type Drive, HANDBRAKE, coast, driveOf, pressBrake, push, stops, topSpeed } from './drive';

/**
 * "Easy" driving model: real momentum with a forgiving tire-grip limit, and a road guide that follows the
 * street for you whenever you let go of the steering. A tap changes lanes. Holding the wheel over is a
 * clear wish to turn, so then the car slows and turns quickly, into a side street if there is one.
 *
 * Everything here is plain math (no three.js) so it can be run and measured outside the browser:
 *   npm run verify:driving
 *
 * The original handling still lives in carController.ts and is one key press away (G).
 */
export type HandlingMode = 'easy' | 'classic';

/** All the knobs in one place. Speeds are m/s, accelerations m/s². */
export const EASY_TUNING = {
  /** Sideways grip before the tires slide (9.81 = 1 g). About what GTA gives its muscle cars. */
  grip: 19.5,
  /** Extra grip while the driver is turning, so that turns are quick without making the cruise twitchy. */
  turnGrip: 34,
  /** How quickly a small sideways slide is cleaned up (1/s). */
  slideRecovery: 9,
  /** Tightest turning circle at walking pace (m) and the fastest the car may rotate (rad/s), cruising / turning. */
  minTurnRadius: 3.6,
  maxYawRate: 1.8,
  turnYawRate: 2.9,
  /** Steering wheel speed: seconds to full lock when slow / when fast. */
  steerTimeSlow: 0.12,
  steerTimeFast: 0.26,
  steerReturnTime: 0.12,
  /** A press shorter than this (s) is a lane change; longer is a turn. */
  tapTime: 0.2,
  /** Speed for taking a street corner, and how hard the car may brake for one you asked for. */
  cornerSpeed: 14,
  turnBrake: 30,
  /** With no side street near, the street's edge holds the car this long (s) before a held wheel turns it off. */
  letGoTime: 0.25,
  /** Holding the wheel over slows the car this hard, down to this speed, since slower turns are tighter. */
  turnEase: 20,
  turnSpeed: 10,
  /** Guide: comfortable cornering, and how hard it may slow for a bend. */
  guideCorner: 14.5,
  guideBrake: 10,
};

/** What the grip numbers above are for: a Ferrari. The others hold more or less. */
const USUAL_SIDE = driveOf('ferrari458').side;

const SAMPLE_STEP = 4;
/** How far ahead the guide sees at most: enough to slow down for a bend from 250 mph. */
const MAX_SAMPLES = 156;
const CELL = 40;
const CAR_HALF_WIDTH = 1.0;
/** How far down a street to look to see which way it leads (m). */
const LOOK_DOWN = 20;

/** How hard the guide slows for a bend (m/s²): gently in town, and like anybody would who comes in fast. */
const guideBrake = (speed: number): number => EASY_TUNING.guideBrake + Math.max(0, speed - 35) * 0.12;

const cellKey = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
const nodeKey = (p: [number, number]) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a: number) => {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  else if (r < -Math.PI) r += Math.PI * 2;
  return r;
};
/** Game heading: 0 = north (-z), +PI/2 = east (+x). */
const headingOf = (dx: number, dz: number) => Math.atan2(dx, -dz);

interface GuideRoad {
  pts: [number, number][];
  name: string;
  oneWay: boolean;
  halfW: number;
  /** Divided highway: exits and ramps only, no turning around. */
  highway: boolean;
  /** Lane centers for travel along the point order; mirrored for the other way. + = right. */
  lanes: number[];
  /** Furthest a car center may sit from the middle and stay clear of the curb and parked cars, left and right along the points. */
  maxOff: [number, number];
}

/** The same to the left (-1) or right (1) of somebody who drives along the points or against them. */
const mostTo = (r: GuideRoad, dir: number, side: number): number => r.maxOff[side * dir > 0 ? 1 : 0];

interface NodeLink {
  road: number;
  idx: number;
}

interface RoadLink {
  road: number;
  idx: number;
  dir: 1 | -1;
}

/** A turn the driver asked for by holding the wheel: leave `from` at `at`, join `road` at `idx`. */
interface PlannedTurn {
  from: number;
  at: number;
  road: number;
  idx: number;
  dir: 1 | -1;
  heading: number;
  /** Heading of the old street where it reaches the corner. */
  inHeading: number;
}

/** The next turn the GPS wants: at which point, to which side, and which way the street there leads. */
export interface WantedTurn {
  x: number;
  z: number;
  side: 1 | -1;
  heading: number;
}

/** Lane centers used by the game's own traffic (traffic.ts), so guided cars line up with it. */
function laneCenters(road: RoadData): number[] {
  const s = getRoadLaneSpec(road);
  const w = s.effW;
  if (s.oneWay) {
    if (s.lanes === 1) return [s.shift];
    if (s.hasCurbParking && s.lanes === 3) return [-1, 0, 1].map((k) => s.shift + (k * s.parkedLane * 4) / 3);
    if (s.hasCurbParking) return [s.shift - s.parkedLane, s.shift + s.parkedLane];
    if (s.lanes === 2) return [-0.23 * w, 0.23 * w];
    if (s.lanes === 3) return [-0.32 * w, 0, 0.32 * w];
    return [-0.37 * w, -0.125 * w, 0.125 * w, 0.37 * w];
  }
  const right = s.hasCurbParking ? (s.lanes >= 4 ? [0.5 * s.parkedLane, 1.5 * s.parkedLane] : [s.parkedLane]) : s.lanes >= 4 ? [0.13 * w, 0.35 * w] : [Math.min(2.4, w * 0.23)];
  return [...right.map((v) => s.shift - v), ...right.map((v) => s.shift + v)];
}

/** Knows every street: which one you are on, where it goes next, and how sharply it bends. */
export class RoadGuide {
  private roads: GuideRoad[] = [];
  private cells = new Map<number, number[]>();
  private nodes = new Map<string, NodeLink[]>();

  // Current road lock
  public roadIdx = -1;
  private seg = 0;
  private dir: 1 | -1 = 1;
  /** Signed distance right of the street's middle (in travel direction). */
  public offset = 0;
  private targetOff = 0;

  // Path ahead, resampled every SAMPLE_STEP meters
  private rawX = new Float64Array(MAX_SAMPLES);
  private rawZ = new Float64Array(MAX_SAMPLES);
  private px = new Float64Array(MAX_SAMPLES);
  private pz = new Float64Array(MAX_SAMPLES);
  private room = [new Float64Array(MAX_SAMPLES), new Float64Array(MAX_SAMPLES)]; // how far left and right one can keep at each sample
  private count = 0;
  /** The street runs out (dead end or T junction) within view. */
  private ends = false;
  private endDist = Infinity;
  private turn: PlannedTurn | null = null;
  /** With the GPS on, holding the wheel to the side it asked for takes the street it means, not one just before. */
  public wanted: WantedTurn | null = null;
  /** The driver asked for this turn (as opposed to the end of a street), so take it briskly. */
  private quick = false;

  constructor(roads: RoadData[]) {
    roads.forEach((r, i) => {
      const spec = getRoadLaneSpec(r);
      const halfW = spec.effW / 2;
      const beside = besideLanes(r);
      const oneSide = beside[0] !== beside[1];
      const most = (k: 0 | 1): number => Math.max(0.3, halfW - CAR_HALF_WIDTH - 0.35 - (spec.hasCurbParking && (!oneSide || beside[k] > 0) ? 2.3 : 0));
      this.roads.push({
        pts: r.p,
        name: (r.n ?? '').trim(),
        oneWay: spec.oneWay,
        halfW,
        highway: spec.oneWay && r.t === 0,
        lanes: laneCenters(r),
        maxOff: [most(0), most(1)],
      });
      for (let s = 0; s < r.p.length - 1; s++) {
        const [ax, az] = r.p[s];
        const [bx, bz] = r.p[s + 1];
        const pad = halfW + 8;
        const x1 = Math.floor((Math.max(ax, bx) + pad) / CELL);
        const z1 = Math.floor((Math.max(az, bz) + pad) / CELL);
        for (let cx = Math.floor((Math.min(ax, bx) - pad) / CELL); cx <= x1; cx++) {
          for (let cz = Math.floor((Math.min(az, bz) - pad) / CELL); cz <= z1; cz++) {
            const k = cellKey(cx, cz);
            const list = this.cells.get(k);
            if (list) list.push(i, s);
            else this.cells.set(k, [i, s]);
          }
        }
      }
      r.p.forEach((p, idx) => {
        const k = nodeKey(p);
        const list = this.nodes.get(k);
        if (list) list.push({ road: i, idx });
        else this.nodes.set(k, [{ road: i, idx }]);
      });
    });
  }

  /** The street being followed when the driver last took over, so a tap knows which lane it came from. */
  private lastRoad = -1;

  public release(): void {
    if (this.roadIdx >= 0) this.lastRoad = this.roadIdx;
    this.roadIdx = -1;
    this.turn = null;
    this.quick = false;
  }

  /** Distance past the pavement edge at a point (negative = on the pavement). */
  public edgeDistance(x: number, z: number): number {
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    let best = Infinity;
    if (!list) return best;
    for (let i = 0; i < list.length; i += 2) {
      const r = this.roads[list[i]];
      const a = r.pts[list[i + 1]];
      const b = r.pts[list[i + 1] + 1];
      const ex = b[0] - a[0];
      const ez = b[1] - a[1];
      const l2 = ex * ex + ez * ez;
      const t = l2 > 1e-6 ? clamp(((x - a[0]) * ex + (z - a[1]) * ez) / l2, 0, 1) : 0;
      const d = Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t) - r.halfW;
      if (d < best) best = d;
    }
    return best;
  }

  /**
   * Finds the street that best matches where the car is and which way it points.
   * `sticky` keeps the current street through junctions instead of flickering to a cross street.
   */
  private locate(x: number, z: number, heading: number, maxAngle: number): boolean {
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    let best = Infinity;
    let bRoad = -1;
    let bSeg = 0;
    let bDir: 1 | -1 = 1;
    if (list) {
      for (let i = 0; i < list.length; i += 2) {
        const ri = list[i];
        const si = list[i + 1];
        const r = this.roads[ri];
        const a = r.pts[si];
        const b = r.pts[si + 1];
        const ex = b[0] - a[0];
        const ez = b[1] - a[1];
        const l2 = ex * ex + ez * ez;
        if (l2 < 0.04) continue;
        const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / l2, 0, 1);
        const dist = Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t);
        const over = dist - r.halfW;
        if (over > 4) continue;
        const along = Math.abs(wrap(headingOf(ex, ez) - heading));
        const dir: 1 | -1 = along <= Math.PI / 2 ? 1 : -1;
        const ang = dir === 1 ? along : Math.PI - along;
        if (ang > maxAngle) continue;
        let cost = dist * 0.55 + Math.max(0, over) * 2 + ang * 9;
        if (r.oneWay && dir === -1) cost += 2.5;
        if (ri === this.roadIdx) cost -= 2.2;
        if (cost < best) {
          best = cost;
          bRoad = ri;
          bSeg = si;
          bDir = dir;
        }
      }
    }
    if (bRoad < 0) return false;
    this.roadIdx = bRoad;
    this.seg = bSeg;
    this.dir = bDir;
    return true;
  }

  /** At the end of a street, carry on along whichever connected street is straightest. */
  private nextRoad(road: number, atIdx: number, heading: number): RoadLink | null {
    const key = road * 4096 + atIdx;
    let link = this.nextCache.get(key);
    if (link === undefined) {
      link = this.findNextRoad(road, atIdx, heading);
      this.nextCache.set(key, link);
    }
    return link;
  }
  private nextCache = new Map<number, RoadLink | null>();

  private findNextRoad(road: number, atIdx: number, heading: number): RoadLink | null {
    const links = this.nodes.get(nodeKey(this.roads[road].pts[atIdx]));
    if (!links) return null;
    let best = 1.15; // about 65 degrees: anything sharper is a real turn, and that is the driver's call
    let found: RoadLink | null = null;
    let against = 1.15;
    let wrongWay: RoadLink | null = null;
    let legal = false; // there is some street here that may be taken, however sharp the turn
    const name = this.roads[road].name;
    for (const l of links) {
      if (l.road === road && l.idx === atIdx && this.roads[road].pts.length > 1) {
        // A loop can come back to its own start; the plain end of this street cannot continue itself.
        if (l.idx !== 0 && l.idx !== this.roads[road].pts.length - 1) continue;
      }
      const r = this.roads[l.road];
      for (const dir of [1, -1] as const) {
        const n = l.idx + dir;
        if (n < 0 || n >= r.pts.length) continue;
        const a = r.pts[l.idx];
        const b = r.pts[n];
        const ang = Math.abs(wrap(headingOf(b[0] - a[0], b[1] - a[1]) - heading));
        const cost = ang - (name && r.name === name ? 0.3 : 0);
        const wrong = r.oneWay && dir === -1;
        if (!wrong && l.road !== road && ang < 2.2) legal = true;
        if (ang >= 1.6 || cost >= (wrong ? against : best)) continue;
        if (wrong) {
          against = cost;
          wrongWay = { road: l.road, idx: l.idx, dir };
        } else {
          best = cost;
          found = { road: l.road, idx: l.idx, dir };
        }
      }
    }
    // The wrong way down a one-way street only where the map leaves nothing else
    return found ?? (legal ? null : wrongWay);
  }

  /**
   * Which way a street leads from a point, looking a little way down it. Exits often leave so gently that their
   * first few meters run the same way as the street they leave.
   */
  private leads(road: number, idx: number, dir: 1 | -1): number {
    const [x, z] = this.roads[road].pts[idx];
    let to = this.roads[road].pts[idx + dir];
    let left = LOOK_DOWN;
    for (let guard = 0; guard < 24; guard++) {
      const pts = this.roads[road].pts;
      const a = pts[idx];
      const b = pts[idx + dir];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len >= left) {
        const t = left / len;
        to = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        break;
      }
      left -= len;
      to = b;
      idx += dir;
      if (idx + dir >= 0 && idx + dir < pts.length) continue;
      const nx = this.nextRoad(road, idx, headingOf(b[0] - a[0], b[1] - a[1]));
      if (!nx) break;
      ({ road, idx, dir } = nx);
    }
    return headingOf(to[0] - x, to[1] - z);
  }

  /** The easiest legal way on from the end of a street: wide streets and gentle turns first. */
  private pickAtEnd(road: number, atIdx: number, heading: number): PlannedTurn | null {
    const links = this.nodes.get(nodeKey(this.roads[road].pts[atIdx]));
    let best = Infinity;
    let found: PlannedTurn | null = null;
    for (const l of links ?? []) {
      if (l.road === road) continue;
      const r = this.roads[l.road];
      for (const dir of [1, -1] as const) {
        const n = l.idx + dir;
        if (n < 0 || n >= r.pts.length || (r.oneWay && dir === -1)) continue;
        const h = headingOf(r.pts[n][0] - r.pts[l.idx][0], r.pts[n][1] - r.pts[l.idx][1]);
        const swing = wrap(h - heading);
        if (Math.abs(swing) > 2.2) continue;
        // A right turn is slightly preferred: it never crosses oncoming traffic
        const cost = Math.abs(swing) - r.halfW * 0.12 - (swing > 0 ? 0.15 : 0);
        if (cost < best) {
          best = cost;
          found = { from: road, at: atIdx, road: l.road, idx: l.idx, dir, heading: h, inHeading: heading };
        }
      }
    }
    return found;
  }

  /** Lays out the path ahead from the car's position on the street, smoothed so corners in the map data round off. */
  private trace(x: number, z: number, length: number, choose = false): void {
    let road = this.roadIdx;
    let dir = this.dir;
    let r = this.roads[road];
    let i = dir === 1 ? this.seg : this.seg + 1;
    let a = r.pts[i];
    let b = r.pts[i + dir];
    let ex = b[0] - a[0];
    let ez = b[1] - a[1];
    let len = Math.hypot(ex, ez);
    const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / Math.max(1e-6, len * len), 0, 1);
    let at = t * len;
    const mx = a[0] + ex * t;
    const mz = a[1] + ez * t;
    // Right of travel = (-ez, ex) in this game's axes (x east, z south).
    this.offset = ((x - mx) * -ez + (z - mz) * ex) / Math.max(1e-6, len);

    const want = Math.min(MAX_SAMPLES, Math.ceil(length / SAMPLE_STEP) + 3);
    this.rawX[0] = mx;
    this.rawZ[0] = mz;
    const keep = (k: number): void => {
      this.room[0][k] = mostTo(r, dir, -1);
      this.room[1][k] = mostTo(r, dir, 1);
    };
    keep(0);
    let n = 1;
    let need = SAMPLE_STEP;
    let hops = 0;
    this.ends = false;
    while (n < want) {
      if (at + need <= len) {
        at += need;
        this.rawX[n] = a[0] + (ex / len) * at;
        this.rawZ[n] = a[1] + (ez / len) * at;
        keep(n);
        n++;
        need = SAMPLE_STEP;
        continue;
      }
      need -= len - at;
      i += dir;
      const turning = this.turn !== null && road === this.turn.from && i === this.turn.at;
      if (turning || i + dir < 0 || i + dir >= r.pts.length) {
        const nx = turning ? this.turn : hops++ < 24 ? this.nextRoad(road, i, headingOf(ex, ez)) : null;
        if (!nx) {
          this.ends = true;
          this.endDist = (n - 1) * SAMPLE_STEP + (SAMPLE_STEP - need);
          // T junction and nobody has chosen: line up the easiest way on. Holding the wheel overrides it.
          if (choose && road === this.roadIdx) this.turn = this.pickAtEnd(road, i, headingOf(ex, ez));
          break;
        }
        road = nx.road;
        dir = nx.dir;
        i = nx.idx;
        r = this.roads[road];
      }
      a = r.pts[i];
      b = r.pts[i + dir];
      ex = b[0] - a[0];
      ez = b[1] - a[1];
      len = Math.max(1e-6, Math.hypot(ex, ez));
      at = 0;
    }
    // Past a dead end, carry the line straight on so the last few meters still steer smoothly
    if (this.ends && len > 0) {
      const ux = ex / len;
      const uz = ez / len;
      for (let more = 0; more < 5 && n < MAX_SAMPLES; more++, n++) {
        const px = n === 1 ? mx : this.rawX[n - 1];
        const pz = n === 1 ? mz : this.rawZ[n - 1];
        this.rawX[n] = px + ux * SAMPLE_STEP;
        this.rawZ[n] = pz + uz * SAMPLE_STEP;
        keep(n);
      }
    }
    this.count = n;
    const X = this.px;
    const Z = this.pz;
    for (let k = 0; k < n; k++) {
      if (k === 0 || k === n - 1) {
        X[k] = this.rawX[k];
        Z[k] = this.rawZ[k];
      } else {
        const k0 = Math.max(0, k - 2);
        const k1 = Math.min(n - 1, k + 2);
        X[k] = (this.rawX[k0] + 2 * this.rawX[k - 1] + 3 * this.rawX[k] + 2 * this.rawX[k + 1] + this.rawX[k1]) / 9;
        Z[k] = (this.rawZ[k0] + 2 * this.rawZ[k - 1] + 3 * this.rawZ[k] + 2 * this.rawZ[k + 1] + this.rawZ[k1]) / 9;
      }
    }
  }

  private nearestLane(off: number, rightSideOnly: boolean): number {
    const r = this.roads[this.roadIdx];
    let best = Infinity;
    const [left, right] = [-mostTo(r, this.dir, -1), mostTo(r, this.dir, 1)];
    let lane = clamp(off, left, right);
    for (const raw of r.lanes) {
      const c = clamp(raw * this.dir, left, right);
      if (rightSideOnly && !r.oneWay && c < 0) continue;
      const d = Math.abs(c - off);
      if (d < best) {
        best = d;
        lane = c;
      }
    }
    return lane;
  }

  /** One lane over from the current one, or the same lane when there is none on that side. */
  private laneBeside(side: number): number {
    const r = this.roads[this.roadIdx];
    let best = Infinity;
    let lane = this.targetOff;
    for (const raw of r.lanes) {
      const c = clamp(raw * this.dir, -mostTo(r, this.dir, -1), mostTo(r, this.dir, 1));
      const d = (c - this.targetOff) * side;
      if (d > 0.8 && d < best) {
        best = d;
        lane = c;
      }
    }
    return lane;
  }

  /**
   * Picks up the street after the driver lets go. `tap` (-1 / 1) is a quick flick of the wheel and moves
   * exactly one lane over. After a longer steer the car settles into the lane it is heading for, and
   * after a real turn it takes the right-hand side of the new street. So it does when it is only just setting
   * off (`fresh`), or when it is about in the middle: the oncoming side is for a driver who clearly went there.
   */
  public capture(x: number, z: number, heading: number, speed: number, turned: boolean, tap = 0, fresh = false): boolean {
    const was = this.lastRoad;
    this.roadIdx = -1;
    if (!this.locate(x, z, heading, turned ? 0.95 : 0.7)) return false;
    this.trace(x, z, 24);
    if (tap !== 0 && was === this.roadIdx) {
      this.targetOff = this.laneBeside(tap);
      return true;
    }
    const lean = wrap(heading - this.roadHeading());
    const drift = this.offset + Math.sin(lean) * speed * 0.45;
    this.targetOff = this.nearestLane(drift, turned || fresh || drift > -1);
    return true;
  }

  /** True when the street runs out (dead end or T junction) inside this distance. */
  public pathEndsWithin(meters: number): boolean {
    return this.roadIdx < 0 || (this.ends && this.endDist < meters);
  }

  public cancelTurn(): void {
    this.turn = null;
    this.quick = false;
  }

  /** True from the moment the driver asks for a turn until the car has settled on the new street. */
  public get isQuick(): boolean {
    return this.quick;
  }

  /**
   * The driver has turned by hand and is now pointing down a street: follow it, so the turn ends straight
   * instead of swinging past. False when no street runs this way here.
   */
  public catchStreet(x: number, z: number, heading: number, side: number): boolean {
    const was = this.roadIdx;
    const seg = this.seg;
    const dir = this.dir;
    this.roadIdx = -1;
    if (this.locate(x, z, heading, 0.5)) {
      this.trace(x, z, 24);
      const r = this.roads[this.roadIdx];
      const left = wrap(this.roadHeading() - heading) * side;
      if (Math.abs(this.offset) < r.halfW + 4 && left > -0.12 && left < 0.5) {
        this.targetOff = this.nearestLane(this.offset, true);
        this.turn = null;
        this.quick = true;
        this.settling = 1.4;
        return true;
      }
    }
    this.roadIdx = was;
    this.seg = seg;
    this.dir = dir;
    return false;
  }

  public get onHighway(): boolean {
    return this.roadIdx >= 0 && this.roads[this.roadIdx].highway;
  }

  /** Meters to the corner of the planned turn; 0 when already in it. */
  public turnDistance(x: number, z: number): number {
    if (!this.turn) return 0;
    const p = this.roads[this.turn.road].pts[this.turn.idx];
    return Math.hypot(x - p[0], z - p[1]);
  }

  public get isTurning(): boolean {
    return this.turn !== null;
  }

  /** How far the car still is from pointing down the street it is following (radians). */
  public headingError(heading: number): number {
    return this.roadIdx < 0 ? 0 : wrap((this.turn ? this.turn.heading : this.roadHeading()) - heading);
  }

  /**
   * The driver is holding the wheel toward `side` (-1 left, 1 right). Finds the next street or ramp on
   * that side that the car can still slow down for, and plans the turn into it.
   */
  public planTurn(x: number, z: number, heading: number, speed: number, side: number): boolean {
    if (this.roadIdx < 0 && !this.locate(x, z, heading, 0.7)) return false;
    const T = EASY_TUNING;
    let road = this.roadIdx;
    let dir = this.dir;
    let i = dir === 1 ? this.seg : this.seg + 1;
    let r = this.roads[road];
    // Signed distance from the car to the first corner point, starting just behind it for late presses
    let a = r.pts[i];
    let b = r.pts[i + dir];
    let h = headingOf(b[0] - a[0], b[1] - a[1]);
    let gone = (a[0] - x) * Math.sin(h) - (a[1] - z) * Math.cos(h);
    // About two and a half seconds ahead at any speed, and less when creeping along looking for a driveway
    const reach = Math.max(0, speed * speed - T.cornerSpeed * T.cornerSpeed) / (2 * T.turnBrake) + speed * 2 + clamp(speed - 5, 0, 8);
    let inHeading = h;
    const wanted = this.wanted && this.wanted.side === side && Math.hypot(this.wanted.x - x, this.wanted.z - z) < reach ? this.wanted : null;
    for (let guard = 0; guard < 60 && gone < reach; guard++) {
      const isWanted = wanted !== null && Math.hypot(wanted.x - r.pts[i][0], wanted.z - r.pts[i][1]) < 0.5;
      if (gone > -4.5 && (!wanted || isWanted)) {
        const links = this.nodes.get(nodeKey(r.pts[i]));
        if (links && links.length > 1) {
          // Where the car would go if left alone
          const stays = i + dir >= 0 && i + dir < r.pts.length ? { road, idx: i, dir } : this.nextRoad(road, i, inHeading);
          const cont = stays ? this.leads(stays.road, stays.idx, stays.dir) : inHeading;
          let best = Infinity;
          let found: PlannedTurn | null = null;
          for (const l of links) {
            const q = this.roads[l.road];
            for (const d of [1, -1] as const) {
              const n = l.idx + d;
              if (n < 0 || n >= q.pts.length || (q.oneWay && d === -1)) continue;
              if (l.road === road && d === dir && l.idx === i) continue;
              if (stays && l.road === stays.road && l.idx === stays.idx && d === stays.dir) continue;
              const lh = headingOf(q.pts[n][0] - q.pts[l.idx][0], q.pts[n][1] - q.pts[l.idx][1]);
              const swing = wrap(lh - inHeading) * side;
              // What counts is that it leaves the way the car would go by itself, toward the side being held. The
              // exit of a rotary runs straight on while the circle bends away, so it need not turn that way itself.
              if (isWanted) {
                if (Math.abs(wrap(lh - wanted.heading)) > 0.05) continue;
              } else if (wrap(this.leads(l.road, l.idx, d) - cont) * side < 0.15 || swing < -0.6 || swing > 2.2) continue;
              // Sharp turns have to be slowed for; gentle ramps do not
              const need = swing < 0.6 ? 0 : (speed * speed - T.cornerSpeed * T.cornerSpeed) / (2 * T.turnBrake);
              if (gone + 10 < need) continue;
              const cost = Math.abs(swing - Math.PI / 2);
              if (cost < best) {
                best = cost;
                found = { from: road, at: i, road: l.road, idx: l.idx, dir: d, heading: lh, inHeading };
              }
            }
          }
          if (found) {
            this.turn = found;
            this.quick = true;
            // Move over to that side at once, so the car answers the wheel well before the corner
            this.targetOff = side * mostTo(this.roads[this.roadIdx], this.dir, side);
            if (gone < 1) this.enterTurn(); // already at the corner: go for the new street right away
            return true;
          }
        }
      }
      // Walk on to the next corner point, continuing onto the next street at the end of this one
      if (i + dir < 0 || i + dir >= r.pts.length) {
        const nx = this.nextRoad(road, i, inHeading);
        if (!nx) return false;
        road = nx.road;
        dir = nx.dir;
        i = nx.idx;
        r = this.roads[road];
      }
      a = r.pts[i];
      b = r.pts[i + dir];
      inHeading = h = headingOf(b[0] - a[0], b[1] - a[1]);
      gone += Math.hypot(b[0] - a[0], b[1] - a[1]);
      i += dir;
    }
    return false;
  }

  private roadHeading(): number {
    return this.count > 1 ? headingOf(this.px[1] - this.px[0], this.pz[1] - this.pz[0]) : 0;
  }

  private justJoined = false;
  private settling = 0; // seconds left to finish swinging onto a street just turned into

  /**
   * Moves along the current street, rolling onto the next one at its end. Streets are only chosen afresh
   * when the driver takes over, so passing a junction can never tug the car toward a cross street.
   * Returns false when the car has clearly left the street it was on.
   */
  private advance(x: number, z: number, heading: number): boolean {
    for (let hop = 0; hop < 4; hop++) {
      const r = this.roads[this.roadIdx];
      const last = r.pts.length - 2;
      let best = Infinity;
      let bestT = 0;
      let seg = this.seg;
      for (let s = Math.max(0, this.seg - 3); s <= Math.min(last, this.seg + 3); s++) {
        const a = r.pts[s];
        const b = r.pts[s + 1];
        const ex = b[0] - a[0];
        const ez = b[1] - a[1];
        const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / Math.max(1e-6, ex * ex + ez * ez), 0, 1);
        const d = Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t);
        if (d < best) {
          best = d;
          bestT = t;
          seg = s;
        }
      }
      this.seg = seg;
      const a = r.pts[seg];
      const b = r.pts[seg + 1];
      const h = this.dir === 1 ? headingOf(b[0] - a[0], b[1] - a[1]) : headingOf(a[0] - b[0], a[1] - b[1]);
      const atEnd = this.dir === 1 ? seg === last && bestT > 0.999 : seg === 0 && bestT < 0.001;
      if (atEnd && !(this.turn && this.turn.from === this.roadIdx)) {
        const nx = this.nextRoad(this.roadIdx, this.dir === 1 ? last + 1 : 0, h);
        if (nx) {
          this.roadIdx = nx.road;
          this.dir = nx.dir;
          this.seg = nx.dir === 1 ? nx.idx : nx.idx - 1;
          continue;
        }
      }
      if (this.turn || this.settling > 0) return best < r.halfW + 14;
      return best < r.halfW + 4.5 && Math.abs(wrap(h - heading)) < 1.15;
    }
    return true;
  }

  /** Swaps to the new street once the car has reached it and is pointing more its way than the old one's. */
  private joinTurn(x: number, z: number, heading: number): boolean {
    const t = this.turn!;
    const r = this.roads[t.road];
    const p = r.pts[t.idx];
    const past = (x - p[0]) * Math.sin(t.heading) - (z - p[1]) * Math.cos(t.heading);
    const near = Math.hypot(x - p[0], z - p[1]);
    const left = Math.abs(wrap(t.heading - heading));
    // Overshooting the corner is no reason to give up on it: from there on, steer for the new street
    const beyond = (x - p[0]) * Math.sin(t.inHeading) - (z - p[1]) * Math.cos(t.inHeading);
    const overshot = this.quick && beyond > 0 && near < 26;
    if (!overshot && (near > 26 || left > 0.95 || (past < 1.5 && (near > 9 || left > 0.75)))) return false;
    this.enterTurn();
    return true;
  }

  private enterTurn(): void {
    const t = this.turn!;
    this.roadIdx = t.road;
    this.dir = t.dir;
    this.seg = t.dir === 1 ? t.idx : t.idx - 1;
    this.turn = null;
    this.justJoined = true;
    this.settling = 1.4;
  }

  // Outputs of follow()
  public yawRate = 0;
  public safeSpeed = Infinity;

  /** Steering and a comfortable speed for the street ahead. Returns false when there is no street to follow. */
  public follow(x: number, z: number, heading: number, speed: number, dt: number, edgeSide = 0): boolean {
    const before = this.roadIdx;
    if (this.turn && this.joinTurn(x, z, heading)) {
      // Now on the new street: take its right-hand side
      this.trace(x, z, 12);
      this.targetOff = this.nearestLane(this.offset, true);
    } else if (!this.advance(x, z, heading) && !this.locate(x, z, heading, 0.95)) {
      this.roadIdx = -1;
      this.cancelTurn();
      return false;
    }
    if (this.settling > 0) this.settling -= dt;
    else if (!this.turn) this.quick = false;
    const v = Math.max(3, speed);
    const gentle = guideBrake(v * 0.7);
    this.trace(x, z, Math.max(12 + v * 2.9, 60 + (v * v) / (1.6 * gentle)), edgeSide === 0);
    if (this.count < 4) return false;

    if (this.roadIdx !== before && !this.turn && !this.justJoined) {
      // New street (or the same one under a new name): ease over to its nearest lane.
      this.targetOff = this.nearestLane(this.offset, false);
    }

    this.justJoined = false;

    // Aim at a point ahead in the chosen lane
    const ahead = clamp(v * (this.quick ? 0.5 : 0.62), this.quick ? 6.5 : 8, 34);
    const fi = Math.min(this.count - 2, ahead / SAMPLE_STEP);
    const k = Math.floor(fi);
    const f = fi - k;
    const cx = this.px[k] + (this.px[k + 1] - this.px[k]) * f;
    const cz = this.pz[k] + (this.pz[k + 1] - this.pz[k]) * f;
    const k0 = Math.max(0, k - 1);
    const k1 = Math.min(this.count - 1, k + 2);
    const tx = this.px[k1] - this.px[k0];
    const tz = this.pz[k1] - this.pz[k0];
    const tl = Math.max(1e-6, Math.hypot(tx, tz));
    // Glide across to the lane rather than snapping to it
    const maxShift = (1.1 + ahead * 0.085) * (edgeSide !== 0 ? 1.9 : 1);
    // Tuck in early when the street narrows ahead
    const [left, right] = this.room.map((room) => Math.min(room[k], room[k + 1], room[Math.min(this.count - 1, k + 3)]));
    const lane = edgeSide !== 0 ? edgeSide * (edgeSide < 0 ? left : right) : clamp(this.targetOff, -left, right);
    const off = this.offset + clamp(lane - this.offset, -maxShift, maxShift);
    const gx = cx + (-tz / tl) * off - x;
    const gz = cz + (tx / tl) * off - z;
    const dist = Math.max(4, Math.hypot(gx, gz));
    const err = clamp(wrap(headingOf(gx, gz) - heading), -1.2, 1.2);
    this.yawRate = (2 * v * Math.sin(err)) / dist;

    // Look for bends and work out how fast to be going now to take them comfortably
    // (starting with the one the car is already in)
    const now = Math.abs(Math.sin(err)) * (2 / dist);
    const cornering = this.quick ? EASY_TUNING.turnGrip * 0.85 : EASY_TUNING.guideCorner;
    const braking = this.quick ? EASY_TUNING.turnBrake : gentle;
    let safe = now > 0.004 ? Math.sqrt(cornering / now) : Infinity;
    for (let q = 1; q < this.count - 4; q++) {
      const h0 = headingOf(this.px[q + 2] - this.px[q], this.pz[q + 2] - this.pz[q]);
      const h1 = headingOf(this.px[q + 4] - this.px[q + 2], this.pz[q + 4] - this.pz[q + 2]);
      const bend = Math.abs(wrap(h1 - h0)) / (SAMPLE_STEP * 2);
      if (bend < 0.002) continue;
      const corner = Math.max(this.quick ? 110 : this.turn ? 70 : 40, cornering / bend);
      const room = Math.max(0, q * SAMPLE_STEP - 2);
      const s = Math.sqrt(corner + 2 * braking * 0.8 * room);
      if (s < safe) safe = s;
    }
    if (this.ends) {
      // Dead end: roll up to it slowly instead of flying off the end
      if (this.endDist < 1.5) {
        this.roadIdx = -1;
        return false;
      }
      safe = Math.min(safe, Math.sqrt(12 + 2 * gentle * 0.7 * Math.max(0, this.endDist - 3)));
      this.safeSpeed = safe;
      return true;
    }
    this.safeSpeed = Math.max(7, safe);
    return true;
  }
}

export interface EasySpec {
  drive: Drive;
  isBicycle: boolean;
}

export interface EasyInputs {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
}

/** The car's motion state. carController copies its own fields in and out of this. */
export interface EasyState {
  x: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
  steer: number; // -1..1, what the front wheels show
  yaw: number; // rad/s
  throttle: number;
  brake: number;
  waits: number; // seconds it still stands after braking to a stop, before it backs up
  drift: number; // 0..1
  steerHeld: number; // seconds the wheel has been held
  auto: boolean; // the guide is making a turn the driver asked for
  turnDone: number; // seconds since that turn finished with the wheel still held
  lastSteer: number; // -1 / 1, which way it was last held
  turnFrom: number; // heading when the driver started steering
  assist: number; // 0..1 how much the guide is steering
  accelNow: number; // for body pitch
}

export function createEasyState(): EasyState {
  return {
    x: 0, z: 0, heading: 0, vx: 0, vz: 0, steer: 0, yaw: 0, throttle: 0, brake: 0, waits: 0, drift: 0,
    steerHeld: 0, auto: false, turnDone: 0, lastSteer: 0, turnFrom: 0, assist: 0, accelNow: 0,
  };
}

/**
 * How firmly (0..1) the street's edge keeps a car on the pavement while the driver steers and there is no side
 * street to take. A short press only ever moves the car within the street. Keep holding and the car slows,
 * the edge lets go, and it swings round as tightly as it can. A highway never lets go at speed.
 */
function edgeGrip(speed: number, held: number, highway: boolean): number {
  if (highway) return clamp((speed - 8) / 4, 0, 1);
  const T = EASY_TUNING;
  const tooFast = clamp((speed - T.turnSpeed - 2) / 6, 0, 1);
  const tooSoon = 1 - clamp((held - T.letGoTime) / 0.25, 0, 1);
  return Math.max(tooFast, tooSoon) * (1 - clamp((held - 0.8) / 0.3, 0, 1)) * clamp(speed - 7, 0, 1);
}

/** Updates heading and velocity for one frame. Position, walls and hills stay in carController. */
export function stepEasyDriving(
  s: EasyState,
  inp: EasyInputs,
  spec: EasySpec,
  boost: boolean,
  slopeAccel: number,
  guide: RoadGuide | null,
  dt: number
): void {
  const T = EASY_TUNING;
  const { drive } = spec;
  const ease = (rate: number) => 1 - Math.exp(-rate * dt);
  const input = (inp.left ? -1 : 0) + (inp.right ? 1 : 0);

  let fx = Math.sin(s.heading);
  let fz = -Math.cos(s.heading);
  let vf = s.vx * fx + s.vz * fz;
  const speed = Math.hypot(s.vx, s.vz);
  const fast = clamp((speed - 9) / 32, 0, 1);

  // --- Drift (Space): the back end lets go, but never far enough to spin
  const wantsDrift = inp.handbrake && Math.abs(vf) > 5.5 && !spec.isBicycle;
  s.drift += ((wantsDrift && (input !== 0 || s.drift > 0.3) ? 1 : 0) - s.drift) * ease(wantsDrift ? 7 : 4);

  // --- Steering wheel: a tap is a nudge, holding is a turn
  const lockTime = T.steerTimeSlow + (T.steerTimeFast - T.steerTimeSlow) * fast;
  if (input === 0) {
    const back = dt / T.steerReturnTime;
    s.steer = Math.abs(s.steer) <= back ? 0 : s.steer - Math.sign(s.steer) * back;
  } else {
    const against = s.steer !== 0 && Math.sign(s.steer) !== input;
    s.steer = clamp(s.steer + input * dt * (against ? 1 / T.steerReturnTime : 1 / lockTime), -1, 1);
  }

  // --- Road guide: on when your hands are off the wheel, off the moment you steer
  if (input !== 0) {
    if (s.steerHeld === 0 || input !== s.lastSteer) {
      s.turnFrom = s.heading;
      s.steerHeld = 0;
      s.turnDone = 0;
      s.auto = false;
      guide?.cancelTurn();
    }
    s.steerHeld += dt;
    s.lastSteer = input;
    // Holding the wheel near a side street or ramp means "take it". Get going right away; if it turns out
    // to be a tap, letting go calls the turn off again.
    if (guide && !s.auto && s.turnDone === 0 && vf > 5 && !inp.handbrake && s.drift < 0.25 && Math.abs(wrap(s.heading - s.turnFrom)) < 0.35) {
      s.auto = guide.planTurn(s.x, s.z, s.heading, vf, input);
    }
    // Turned by hand onto another street: catch it, so the turn ends pointing down it
    if (guide && !s.auto && s.turnDone === 0 && vf > 5 && !inp.handbrake && s.drift < 0.25 && Math.abs(wrap(s.heading - s.turnFrom)) > 0.8) {
      s.auto = guide.catchStreet(s.x, s.z, s.heading, input);
    }
    if (s.auto && guide && !guide.isTurning && Math.abs(guide.headingError(s.heading)) < 0.3) {
      // Turn finished: keep following for a moment while the finger comes off the key. Still held after
      // that means "keep turning": the next street on that side, or right round.
      s.turnDone += dt;
      if (s.turnDone > 1.2) {
        s.auto = false;
        s.turnDone = 0;
        s.turnFrom = s.heading;
        s.steerHeld = T.tapTime;
      }
    }
    if (inp.handbrake) s.auto = false;
    if (!s.auto) s.assist = Math.max(0, s.assist - dt * 6);
  } else {
    const justLetGo = s.steerHeld > 0;
    if (guide && vf > 2.5 && s.drift < 0.25 && !inp.handbrake) {
      const lost = guide.roadIdx < 0;
      // A short hold well before a corner was only a nudge to the side; otherwise the turn is a promise
      const meant = s.steerHeld >= 0.6 || (s.steerHeld >= T.tapTime && guide.turnDistance(s.x, s.z) < vf + 6);
      if (justLetGo && s.auto && guide.roadIdx >= 0 && meant) {
        // Let the planned turn finish by itself
      } else if (justLetGo) {
        const swung = wrap(s.heading - s.turnFrom);
        guide.release();
        guide.capture(s.x, s.z, s.heading, vf, Math.abs(swung) > 0.7, s.steerHeld < T.tapTime ? s.lastSteer : 0);
      } else if (lost) {
        guide.capture(s.x, s.z, s.heading, vf, false, 0, true);
      }
    }
    s.steerHeld = 0;
    s.auto = false;
  }
  const guided = input === 0 || s.auto;

  // How much the driver means it: 0 for a tap, 1 once the wheel is clearly being held over
  const turning = input === 0 ? (guide?.isQuick ? 1 : 0) : s.auto ? clamp(s.steerHeld / 0.1, 0, 1) : clamp((s.steerHeld - T.tapTime * 0.6) / 0.15, 0, 1);
  const grip = (T.grip + (T.turnGrip - T.grip) * turning) * clamp(drive.side / USUAL_SIDE, 0.8, 1.15);

  // The speed a held wheel slows the car to (a bicycle does everything at under half a car's pace)
  const pace = spec.isBicycle ? 0.45 : 1;
  const easeTo = T.turnSpeed * pace;
  let guideYaw = 0;
  let safeSpeed = Infinity;
  let edgeHold = 0; // 0..1 how firmly the street's edge holds the car while it is being steered
  if (guide && guide.roadIdx >= 0 && vf > 2.5 && s.drift < 0.25 && !inp.handbrake) {
    if (guide.follow(s.x, s.z, s.heading, vf, dt, guided ? 0 : input)) {
      if (!guided) edgeHold = edgeGrip(vf / pace, s.steerHeld, guide.onHighway);
      if (guided) s.assist = Math.min(1, s.assist + dt * (s.auto ? 9 : 4.5));
      guideYaw = guide.yawRate;
      if (guided) safeSpeed = guide.safeSpeed;
    } else if (guided) {
      s.auto = false;
      s.assist = Math.max(0, s.assist - dt * 4);
    }
  } else if (guided) {
    s.assist = Math.max(0, s.assist - dt * 4);
  }

  // --- Gas and brakes
  const gas = inp.forward && !inp.backward;
  s.throttle += ((gas ? 1 : 0) - s.throttle) * ease(gas ? 4.5 : inp.backward ? 20 : 9);
  const stopping = pressBrake(s, dt, inp.backward, inp.forward, vf);
  const pulls = push(drive, vf, boost);
  let accel = 0;
  if (s.throttle > 0.01) accel += (vf < -0.5 ? drive.brake : pulls) * s.throttle;
  else if (vf > topSpeed(drive, boost)) accel += pulls;
  if (s.brake > 0.01) accel -= stopping ? stops(drive, vf) * s.brake : inp.backward ? Math.min(5, drive.launch * 0.4) * s.brake : 0;
  if (!inp.forward && !inp.backward) accel -= Math.sign(vf) * Math.min(coast(vf), Math.abs(vf) / dt);

  // Holding the wheel over slows the car, because a slower car turns tighter
  if (input !== 0 && !s.auto && vf > easeTo && !wantsDrift) {
    accel -= ((guide?.onHighway ? 5.5 : T.turnEase) + Math.max(0, pulls) * s.throttle) * clamp((s.steerHeld - T.tapTime * 0.8) / 0.16, 0, 1) * clamp((vf - easeTo) / 3, 0, 1);
  }
  // The guide slows for bends it can see coming, more gently than the brake pedal
  if (safeSpeed < Infinity && vf > safeSpeed) {
    const over = vf - safeSpeed;
    accel = Math.min(accel, 0) - Math.min(guide?.isQuick ? T.turnBrake * 1.1 * turning : guide?.isTurning ? 20.9 : guideBrake(vf), over * 5);
  } else if (safeSpeed < Infinity && accel > 0) {
    accel *= clamp((safeSpeed - vf) / 3, 0, 1);
  }
  if (inp.handbrake) {
    // In a slide it keeps its pace. Straight on it stops almost as hard as with the pedal, and no harder with both
    const drag = input !== 0 && Math.abs(vf) > 6 ? 3.2 : HANDBRAKE * stops(drive, Math.abs(vf)) * (stopping ? 1 - s.brake : 1);
    accel -= Math.sign(vf) * Math.min(drag, Math.abs(vf) / dt);
  }
  // Brakes bring it to a stop, and not further
  if (stopping || (inp.handbrake && vf > 0)) accel = Math.max(accel, -vf / dt);
  s.accelNow = accel;

  // --- Turn the car. The rate is limited by grip, so faster always means wider and calmer.
  const absV = Math.max(0.1, Math.abs(vf));
  const lowSpeed = absV / T.minTurnRadius;
  const gripLimit = (grip * 0.9) / absV;
  const topYaw = T.maxYawRate + (T.turnYawRate - T.maxYawRate) * turning;
  const yawMax = Math.min(topYaw, lowSpeed, gripLimit) * (1 + s.drift * 0.45);
  const shaped = s.steer;
  const own = shaped * yawMax * (vf >= -0.1 ? 1 : -1);
  const guideMax = Math.min(topYaw, lowSpeed, (grip * 0.95) / absV);
  const helped = clamp(guideYaw, -guideMax, guideMax);
  let targetYaw: number;
  if (guided) {
    targetYaw = own + (helped - own) * s.assist;
  } else {
    // Steering by hand: full control inside the street, but at speed the car will not dive off it
    const capped = input > 0 ? Math.min(own, helped) : Math.max(own, helped);
    targetYaw = own + (capped - own) * edgeHold;
  }
  s.yaw += (targetYaw - s.yaw) * ease(s.drift > 0.2 ? 5.5 : 10 + 6 * turning);

  // Never let the nose swing more than ~35 degrees away from where the car is actually going
  if (speed > 5 && vf > 0) {
    const slip = wrap(s.heading - headingOf(s.vx, s.vz));
    if (Math.abs(slip) > 0.6 && Math.sign(slip) === Math.sign(s.yaw)) s.yaw *= Math.exp(-10 * dt);
  }
  s.heading += s.yaw * dt;

  // --- Momentum: the car keeps going where it was going until the tires pull it round
  fx = Math.sin(s.heading);
  fz = -Math.cos(s.heading);
  const rx = -fz;
  const rz = fx;
  vf = s.vx * fx + s.vz * fz;
  let vl = s.vx * rx + s.vz * rz;
  const before = vf;
  if (!stopping || vf > 0) vf += (accel - slopeAccel) * dt;
  if (accel < 0 && before > 0 && vf < 0 && (stopping || !inp.backward)) vf = 0;
  if (!inp.forward && !inp.backward && Math.abs(vf) < 0.25) vf = 0;
  vf = Math.max(vf, spec.isBicycle ? -2.5 : -9);
  const hold = grip * (1 - s.drift * 0.52) * dt;
  vl -= clamp(vl * ease(T.slideRecovery * (1 - s.drift * 0.6)), -hold, hold);

  s.vx = fx * vf + rx * vl;
  s.vz = fz * vf + rz * vl;
}

