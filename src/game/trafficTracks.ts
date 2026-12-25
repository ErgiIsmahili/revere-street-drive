import { type RoadData, getRoadLaneSpec } from '../data/revereCity';
import { isUpperRoad } from '../data/crossings';
import { trafficLane } from './trafficStreets';

/**
 * The lines traffic drives along: a track for every lane between two corners, and one for every way across a corner.
 * A trip is a row of tracks, like a toy railway.
 *
 * A lane ends where the first car waits, with its bumper just short of the stop line. Where nothing is painted that
 * is a little before the street being crossed.
 */

export type Pt = [number, number];

/** Speeds in m/s: divided highway, divided road with lights, parkway, big two-way street, through street, side street, ramp, rotary. */
const PACE = { highway: 24, divided: 16, parkway: 14, big: 13, through: 12.5, side: 9, ramp: 12.5, circle: 8.5 };
const HIGHWAY = /Expressway|Cutler|Bennett Highway|Burbank|McClellan|Salem Turnpike/;

/** The tightest bend a car can take (m), and from how far before the corner a wide turn begins. */
const TIGHT = 3.3;
const WIDE = 9.5;
/** Between the points of a track (m). */
const STEP = 1.7;

/** What stops cars at the end of a way: a light (green first or second in the cycle), a stop sign, or nothing. */
export type Stop = 'none' | 'sign' | 'light0' | 'light1';

/** A stretch of street from one corner to the next, driven one way. */
export interface Way {
  id: number;
  road: RoadData;
  /** The middle of the street, in the direction of travel. */
  line: Pt[];
  len: number;
  /** How far right of the middle each lane is, from left to right. */
  lanes: number[];
  half: number;
  speed: number;
  /** How much of either end belongs to the corners there (m). */
  start: number;
  end: number;
  stop: Stop;
}

/** A way of getting from one way onto another. */
export interface Turn {
  from: Way;
  to: Way;
  /** Short pieces of street passed in between. */
  via: Way[];
  /** Turns around at the edge of the map. */
  about: boolean;
}

export interface Track {
  /** x, z, x, z ... at even steps. */
  pts: Float32Array;
  step: number;
  len: number;
  /** The most cars do on it where it is straight, and the radius of its sharpest bend. */
  speed: number;
  radius: number;
  /** The way it follows, or for a corner the one it leads to. */
  way: Way;
  /** Only for corners. */
  turn: Turn | null;
}

const dist = (a: Pt, b: Pt): number => Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));

function paceOf(road: RoadData): number {
  if (/Circle$/.test(road.n)) return PACE.circle;
  if (!road.n && road.t < 2) return PACE.ramp;
  if (road.t === 0) return !road.ow ? PACE.big : HIGHWAY.test(road.n) ? PACE.highway : PACE.divided;
  if (road.t === 1) return road.ow && /Parkway|North Shore/.test(road.n) ? PACE.parkway : PACE.through;
  return PACE.side;
}

/** How far right of the middle the lanes are, from left to right. `index` is the number of the street on the map. */
function lanesOf(road: RoadData, index: number, dir: 1 | -1): number[] {
  const spec = getRoadLaneSpec(road);
  const count = spec.oneWay ? Math.min(4, spec.lanes) : Math.min(2, dir === 1 ? spec.forwardLanes : spec.backwardLanes);
  const lanes = Array.from({ length: count }, (_, i) => trafficLane(road, dir, i));
  if (road.t < 2 || count > 1) return lanes;
  // Side streets with parked cars, on the sides where buildParkedCars() in cityBuilder.ts puts them
  const some = spec.effW >= 7.8 && spec.lanes < (spec.oneWay ? 2 : 3);
  const both = some && spec.effW >= 9.6;
  const onRight = some && (both || (index % 2 === 0) === (dir === 1));
  const onLeft = some && (both || !onRight);
  if (spec.oneWay) return [onRight === onLeft ? 0 : onRight ? -0.55 : 0.55];
  const beside = spec.effW / 2 - 3.15; // clear of a parked car
  if (onRight) return [Math.min(lanes[0], beside)];
  return [onLeft ? Math.min(spec.effW / 2 - 1.75, Math.max(lanes[0], 2.75 - beside)) : lanes[0]];
}

/** A stretch of a street between two of its points, driven from the first to the second. `index` is its number on the map. */
export function layWay(id: number, road: RoadData, index: number, first: number, last: number): Way {
  const dir = last > first ? 1 : -1;
  const line = road.p.slice(Math.min(first, last), Math.max(first, last) + 1);
  if (dir < 0) line.reverse();
  let len = 0;
  for (let i = 1; i < line.length; i++) len += dist(line[i - 1], line[i]);
  return { id, road, line, len, lanes: lanesOf(road, index, dir), half: getRoadLaneSpec(road).effW / 2, speed: paceOf(road), start: 0, end: 0, stop: 'none' };
}

/** The track along a way that starts in one lane and ends in another. */
export function laneTrack(way: Way, first: number, last: number): Track | null {
  const [a, b] = [way.lanes[first], way.lanes[last]];
  const len = way.len - way.start - way.end;
  // Changing lanes takes a few seconds, in the middle of the way
  const over = Math.min(way.speed * 3.4, len * 0.85);
  const line = beside(piece(way, way.start, way.len - way.end), a === b ? a : (d) => a + (b - a) * smooth((d - (len - over) / 2) / over));
  return track(line.length > 2 ? soften(line, 7, 1) : line, way.speed, way, null);
}

/** The track across a corner, from a lane of one way to a lane of another. Null if a car cannot make that turn. */
export function cornerTrack(turn: Turn, first: number, last: number): Track | null {
  const { from, to, via, about } = turn;
  const line = about ? turnAbout(turn, first, last) : across(turn, first, last);
  const streets = [from, ...via, to];
  if (!line || (!about && line.some((p, i) => i % 3 === 0 && !streets.some((w) => pastCurb(p, w) < -0.75)))) return null;
  return track(line, Math.min(from.speed, to.speed), to, turn);
}

function track(line: Pt[], speed: number, way: Way, turn: Turn | null): Track | null {
  const { pts, step, len } = evenly(line, STEP);
  const radius = tightest(pts, step);
  if (radius < TIGHT) return null;
  return { pts: Float32Array.from(pts), step, len, speed, radius, way, turn };
}

/** Whether a track goes over a bridge at a spot, rather than under it. */
export function isUpper({ way, turn }: Track, x: number, z: number): boolean {
  return isUpperRoad(way.road, x, z) || (turn !== null && isUpperRoad(turn.from.road, x, z));
}

// --- Shapes

/** From 0 to 1, starting and ending gently. */
function smooth(t: number): number {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return u * u * (3 - 2 * u);
}

function unit(a: Pt, b: Pt): Pt {
  const l = Math.max(1e-6, dist(a, b));
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

/** The direction a line sets off in, measured over a few meters so that kinks in the map do not count. */
export function heading(line: Pt[]): Pt {
  let left = 9;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const l = dist(a, b);
    if (l >= left) return unit(line[0], [a[0] + ((b[0] - a[0]) * left) / l, a[1] + ((b[1] - a[1]) * left) / l]);
    left -= l;
  }
  return unit(line[0], line[line.length - 1]);
}

/** The middle of a way between two distances along it. */
function piece(way: Way, from: number, to: number): Pt[] {
  const out: Pt[] = [];
  let at = 0;
  for (let i = 1; i < way.line.length; i++) {
    const [a, b] = [way.line[i - 1], way.line[i]];
    const l = dist(a, b);
    const point = (d: number): Pt => [a[0] + ((b[0] - a[0]) * (d - at)) / l, a[1] + ((b[1] - a[1]) * (d - at)) / l];
    if (from >= at && from < at + l) out.push(point(from));
    if (at + l > from + 0.05 && at + l < to - 0.05) out.push(b);
    if (out.length > 0 && to <= at + l + 1e-6) {
      out.push(point(to));
      break;
    }
    at += l;
  }
  return out;
}

/** A line to the right of another. The offset may change along the way: it is asked for with the distance so far. */
function beside(line: Pt[], offset: number | ((d: number) => number)): Pt[] {
  let points = line;
  const at: number[] = [];
  if (typeof offset !== 'number') {
    points = [line[0]];
    at.push(0);
    for (let i = 1, d = 0; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const l = dist(a, b);
      const n = Math.max(1, Math.ceil(l / 4));
      for (let k = 1; k <= n; k++) {
        points.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
        at.push(d + (l * k) / n);
      }
      d += l;
    }
  }
  return points.map((p, i) => {
    const [u, v] = unit(points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]);
    const o = typeof offset === 'number' ? offset : offset(at[i]);
    return [p[0] - v * o, p[1] + u * o];
  });
}

/** Rounds off the bends of a line, each over `reach` meters before and after it. Both ends stay where they are. */
function soften(line: Pt[], reach: number, every: number): Pt[] {
  const { pts } = evenly(line, every);
  const n = pts.length / 2;
  const sumX = new Float64Array(n + 1);
  const sumZ = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    sumX[i + 1] = sumX[i] + pts[i * 2];
    sumZ[i + 1] = sumZ[i] + pts[i * 2 + 1];
  }
  const most = Math.round(reach / every);
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.min(most, i, n - 1 - i);
    const [a, b] = [i - r, i + r];
    // The average of the line around this point
    if (r === 0) out.push([pts[i * 2], pts[i * 2 + 1]]);
    else out.push([(sumX[b + 1] - sumX[a] - (pts[a * 2] + pts[b * 2]) / 2) / (2 * r), (sumZ[b + 1] - sumZ[a] - (pts[a * 2 + 1] + pts[b * 2 + 1]) / 2) / (2 * r)]);
  }
  return out;
}

/** Which way a turn goes. `cos` is 1 for straight on, `sin` is above zero to the right. */
export function bearing({ from, to, about }: Turn): { cos: number; sin: number } {
  if (about) return { cos: -1, sin: -0.01 };
  const [x, z] = heading(from.line.slice().reverse());
  const [u, v] = heading(to.line);
  return { cos: -x * u - z * v, sin: z * u - x * v };
}

/** The line from one lane to another across a corner. Null where the lanes do not meet. */
function across(turn: Turn, first: number, last: number): Pt[] | null {
  const { from, to, via } = turn;
  const { cos, sin } = bearing(turn);
  const [a, b] = [from.lanes[first], to.lanes[last]];
  const start = piece(from, from.len - from.end, from.len);
  const end = piece(to, 0, to.start);
  if (via.length === 0 && cos > 0.9) {
    // Straight on, moving over to the other lane on the way
    const total = from.end + to.start;
    return soften(beside([...start, ...end.slice(1)], (d) => a + (b - a) * smooth(d / total)), 7, 1);
  }
  let line = beside(start, a);
  let reach = WIDE;
  let [way, off] = [from, a];
  const carryOn = (street: Pt[], next: Way, lane: number): boolean => {
    const more = beside(street, lane);
    const u = unit(line[line.length - 2], line[line.length - 1]);
    const v = unit(more[0], more[1]);
    const turning = u[0] * v[0] + u[1] * v[1];
    const cross = u[0] * v[1] - u[1] * v[0];
    if (turning < -0.6) return false;
    if (turning > 0.94) {
      line = [...line, ...more];
    } else {
      // Where the two lanes, drawn on, meet each other
      const [p, q] = [line[line.length - 1], more[0]];
      const t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / cross;
      const meet: Pt = [p[0] + u[0] * t, p[1] + u[1] * t];
      const lead = line.filter((o) => (meet[0] - o[0]) * u[0] + (meet[1] - o[1]) * u[1] > 0.5);
      const rest = more.filter((o) => (o[0] - meet[0]) * v[0] + (o[1] - meet[1]) * v[1] > 0.5);
      if (lead.length === 0 || rest.length === 0) return false;
      line = [...lead, meet, ...rest];
      // Right turns hug the curb, left turns swing wide
      if (cross > 0) reach = Math.min(reach, besideCurb(way.half - off, next.half - lane, turning));
    }
    [way, off] = [next, lane];
    return true;
  };
  for (const v of via) {
    // A stub says little about where to drive
    if (v.len < 4) continue;
    // The left lane for going left, the right one for going right
    const lane = v.lanes[sin < -0.35 ? 0 : sin > 0.35 ? v.lanes.length - 1 : Math.min(first, v.lanes.length - 1)];
    if (!carryOn(v.line, v, lane)) return null;
  }
  return carryOn(end, to, b) ? soften(line, reach, 0.5) : null;
}

/** Over how many meters a right turn can be rounded off before the car touches the curb on the inside. */
function besideCurb(a: number, b: number, cos: number): number {
  const half = Math.sqrt((1 + cos) / 2);
  // From the point where the lanes meet to the corner of the sidewalk, less half a car and a hand's breadth
  const room = (a + b) / 2 / Math.max(0.3, half) - 1.3;
  // Rounding over r meters cuts the corner by r / 2 times the sine of half the turn
  return Math.max(4, Math.min(WIDE, (room * 2) / Math.max(0.2, Math.sqrt((1 - cos) / 2))));
}

/** From one side of a divided highway to the other: half a circle, as far as a curve can be one. */
function turnAbout({ from, to }: Turn, first: number, last: number): Pt[] {
  const one = beside(piece(from, from.len - from.end, from.len), from.lanes[first]);
  const two = beside(piece(to, 0, to.start), to.lanes[last]);
  const u = unit(one[one.length - 2], one[one.length - 1]);
  const v = unit(two[0], two[1]);
  const [begin, end] = [one[0], two[two.length - 1]];
  // The bend begins where the later of the two sides ends, and is straight up to there
  const ahead = (end[0] - begin[0]) * u[0] + (end[1] - begin[1]) * u[1];
  const p: Pt = [begin[0] + u[0] * Math.max(0, ahead), begin[1] + u[1] * Math.max(0, ahead)];
  const q: Pt = [end[0] + v[0] * Math.min(0, ahead), end[1] + v[1] * Math.min(0, ahead)];
  const reach = (Math.abs((q[1] - p[1]) * u[0] - (q[0] - p[0]) * u[1]) * 2) / 3;
  const out: Pt[] = ahead > 0.5 ? [begin] : [];
  for (let k = 0; k <= 20; k++) {
    const t = k / 20;
    const s = 1 - t;
    const [a, b, c, d] = [s * s * s, 3 * t * s * s, 3 * t * t * s, t * t * t];
    out.push([
      a * p[0] + b * (p[0] + u[0] * reach) + c * (q[0] - v[0] * reach) + d * q[0],
      a * p[1] + b * (p[1] + u[1] * reach) + c * (q[1] - v[1] * reach) + d * q[1],
    ]);
  }
  if (ahead < -0.5) out.push(end);
  return out;
}

/** How far a spot is past the curb of a way. Below zero on the street. */
function pastCurb(p: Pt, way: Way): number {
  let best = Infinity;
  for (let i = 1; i < way.line.length; i++) {
    const [[ax, az], [bx, bz]] = [way.line[i - 1], way.line[i]];
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * ex + (p[1] - az) * ez) / Math.max(1e-9, ex * ex + ez * ez)));
    best = Math.min(best, dist(p, [ax + ex * t, az + ez * t]));
  }
  return best - way.half;
}

/** The same line with points at even steps of about `every` meters. */
function evenly(line: Pt[], every: number): { pts: Float64Array; step: number; len: number } {
  let len = 0;
  for (let i = 1; i < line.length; i++) len += dist(line[i - 1], line[i]);
  const n = Math.max(1, Math.ceil(len / every));
  const step = len / n;
  const pts = new Float64Array((n + 1) * 2);
  let i = 1;
  let at = 0;
  let l = dist(line[0], line[1]);
  for (let k = 0; k <= n; k++) {
    const d = k * step;
    while (i < line.length - 1 && d > at + l) {
      at += l;
      i++;
      l = dist(line[i - 1], line[i]);
    }
    const f = l > 1e-9 ? Math.min(1, (d - at) / l) : 0;
    pts[k * 2] = line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f;
    pts[k * 2 + 1] = line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f;
  }
  return { pts, step, len };
}

/** The tightest radius of a line, measured over a few meters so that a single kink does not count as a hairpin. */
function tightest(pts: Float64Array, step: number): number {
  let sharpest = 1e-3;
  const n = pts.length / 2;
  const far = Math.max(1, Math.round(2.6 / step));
  for (let i = far; i < n - far; i++) {
    const ax = pts[i * 2] - pts[(i - far) * 2];
    const az = pts[i * 2 + 1] - pts[(i - far) * 2 + 1];
    const bx = pts[(i + far) * 2] - pts[i * 2];
    const bz = pts[(i + far) * 2 + 1] - pts[i * 2 + 1];
    const la = Math.sqrt(ax * ax + az * az);
    const lb = Math.sqrt(bx * bx + bz * bz);
    if (la > 0.5 && lb > 0.5) sharpest = Math.max(sharpest, Math.abs(ax * bz - az * bx) / (la * lb * ((la + lb) / 2)));
  }
  return 1 / sharpest;
}
