/**
 * Lays out the race courses and writes them to src/data/raceCourses.ts. Run it after changing streets, or the list below:
 *
 *   npm run plan:races                 takes about half a minute; add -- --json=file for the same as plain data, --list for the streets
 *
 * A course is a list of spots to drive through. The way between them comes from the game's own street network, and the
 * line on it is the one the GPS draws: in the lane one drives in, with rounded corners. Gates are set so that each turn
 * has one shortly after it and no other street is a shorter way from one gate to the next. Their posts stand on the
 * sidewalk or the median. `npm run verify:races` then checks all of it and drives every course.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCity, loadGame } from './city-world.mjs';
import { GATE, GRID, Ground, Line, Shortcuts, offStraight, turnsOf, wayThrough } from './race-rules.mjs';

/** Spots to drive through, each with the way one faces there: degrees, 0 is north, clockwise. */
const COURSES = [
  {
    id: 'beach-sprint',
    name: 'Beach Sprint',
    blurb: 'Flat out up Revere Beach Boulevard, from Eliot Circle to Point of Pines',
    via: [[420, 1838, -22], [335, 1240, 5], [660, 140, 20], [919, -393, 25], [2075, -1772, 50]],
  },
  {
    id: 'shirley-circuit',
    name: 'Shirley Circuit',
    blurb: 'Around the block at Revere Beach station: Ocean Avenue, Beach Street, Shirley Avenue',
    laps: 3,
    via: [[270, 1318, 5], [60, 1207, -85], [-280, 1200, 125], [60, 1318, 100]],
  },
  {
    id: 'broadway-run',
    name: 'Broadway Run',
    blurb: 'Up Broadway past City Hall, down Revere Street and Ocean Avenue, and back along the beach',
    via: [[-1925, 1850, 40], [-1534, 1334, 25], [560, 83, 90], [500, 380, 197], [560, 380, 17]],
  },
  {
    id: 'squire-road',
    name: 'Squire Road Loop',
    blurb: 'Two rotaries and the long straights of Squire Road between them',
    laps: 2,
    via: [[-960, -297, -58], [-1640, -1240, -5], [-1088, -376, 128]],
  },
  {
    id: 'beachmont-hill',
    name: 'Beachmont Hill',
    blurb: 'Winthrop Parkway along Short Beach, and back over the hill on Crescent Avenue',
    laps: 2,
    via: [[752, 2222, 148], [1080, 2800, 165], [857, 2886, -60], [299, 2335, 20], [440, 1990, 23]],
  },
  {
    id: 'route-one',
    name: 'Route 1 to the Sea',
    blurb: 'All around Revere: Route 1, Squire Road, Bell Circle, Wonderland and the beach',
    via: [[-2690, 1046, -41], [-2952, 440, 4], [-2468, -473, 44], [-1088, -376, 128], [-610, 184, 170], [-569, 1150, 182], [-295, 1013, 48], [230, 640, 15], [560, -263, 28], [1002, -546, 25]],
  },
];

/** In front of a course from A to B there has to be room for the cars, and after it to slow down (m). */
const LEAD = 42;
const RUN_OUT = 90;
/** How far after its first spot a course may start (m). */
const SEARCH = 90;
/** Meters between the points the line is worked out with, and at most between those written down. */
const STEP = 3;
const FAR = 24;
/** How far the written line may be from the one worked out (m). */
const CLOSE = 0.12;

const G = await loadGame(`export * from './src/game/gpsGuide'; export { bump, wayAlong } from './src/game/trafficStreets'; export { posts } from './src/game/streetSpots'; export { nearDeck } from './src/data/crossings'; export { RoadClearanceGrid } from './src/game/spatialGrid';`);
const { roads, meta } = G.REVERE_CITY;
const network = new G.StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);
const world = await buildCity(G);
const ground = new Ground(G, world);
const { curbs } = ground;
const shortcuts = new Shortcuts(network);
const round = (v, by = 10) => Math.round(v * by) / by;

/** Things a post must not stand in. Poles and trunks are in squares of 16 m. */
const poles = new Map();
const square = (x, z) => `${Math.floor(x / 16)},${Math.floor(z / 16)}`;
const put = (x, z, r) => (poles.get(square(x, z)) ?? poles.set(square(x, z), []).get(square(x, z))).push([x, z, r]);
for (let i = 0; i < G.posts.length; i += 3) put(G.posts[i], G.posts[i + 1], G.posts[i + 2] + 0.25);
for (const c of world.parkedCars) for (const s of [-1.4, 0, 1.4]) put(c.x + Math.sin(c.heading) * s, c.z - Math.cos(c.heading) * s, 1.15);
const isFree = (x, z) => {
  if (world.collider.touches(x, z, 0.35, 'walking') || curbs.minCurbClearance(x, z) < 0.1) return false;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, pz, r] of poles.get(square(x + i * 16, z + j * 16)) ?? []) if (Math.hypot(x - px, z - pz) < r) return false;
  return true;
};

const lengthOf = (points) => points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);

/** The line the GPS would draw along a route, a point every STEP meters. */
function lineOn(route, heading) {
  const guide = new G.GpsGuide(network, roads);
  guide.place = { name: '', x: 0, z: 0 };
  guide.follow({ ...route, length: lengthOf(route.points) }, heading);
  const n = Math.floor(guide.route.length / STEP) + 1;
  const out = { x: new Float32Array(n), z: new Float32Array(n), s: new Float32Array(n) };
  guide.lineAhead(out, STEP, 0, guide.route.length);
  return Array.from({ length: n }, (_, i) => ({ x: out.x[i], z: out.z[i], s: out.s[i] }));
}

/** Leaves out what a straight line between its neighbors shows just as well. */
function thinOut(points) {
  const keep = [0];
  const off = (p, a, b) => Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / Math.max(1e-6, Math.hypot(b.x - a.x, b.z - a.z));
  while (keep.at(-1) < points.length - 1) {
    const from = keep.at(-1);
    let to = from + 1;
    while (to + 1 < points.length && Math.hypot(points[to + 1].x - points[from].x, points[to + 1].z - points[from].z) <= FAR && points.slice(from + 1, to + 1).every((p) => off(p, points[from], points[to + 1]) < CLOSE)) to++;
    keep.push(to);
  }
  return keep.map((i) => points[i]);
}

/** The gate across the street there, or null where its posts would stand in the way. */
function gateAt({ line, route, stepAt }, m) {
  const [x, z] = line.at(m);
  const heading = line.heading(m, 5);
  const [rx, rz] = [Math.cos(heading), Math.sin(heading)];
  // The middle of the street right there
  const k = stepAt(m);
  let best = Infinity;
  let middle = 0;
  let road = null;
  for (let i = Math.max(0, k - 3); i <= Math.min(route.roads.length - 1, k + 3); i++) {
    const [[ax, az], [bx, bz]] = [route.points[i], route.points[i + 1]];
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / Math.max(1e-6, ex * ex + ez * ez)));
    const [dx, dz] = [ax + ex * t - x, az + ez * t - z];
    if (Math.hypot(dx, dz) >= best) continue;
    best = Math.hypot(dx, dz);
    middle = dx * rx + dz * rz;
    road = roads[route.roads[i]];
  }
  if (Math.abs(Math.abs(middle) - best) > 1) return null;
  const half = Math.max(G.getEffectiveRoadWidth(road) / 2, GATE.least / 2 - 0.35);
  // A little way from the curb, as cars run wide there. Where that is taken, wherever there is room
  const [left, right] = [-1, 1].map((side) => {
    for (const o of [1.4, 1.1, 0.8, 0.5, 0.35, 1.7, 2, 2.3, 2.6, 2.9]) if (isFree(x + rx * (middle + side * (half + o)), z + rz * (middle + side * (half + o)))) return middle + side * (half + o);
    return NaN;
  });
  const width = right - left;
  if (!(width >= GATE.least && width <= GATE.most && left < -2 && right > 2) || G.nearDeck(x, z, 9)) return null;
  const c = (left + right) / 2;
  return { x: round(x + rx * c), z: round(z + rz * c), heading: round(heading, 1000), width: Math.floor(width * 10) / 10, at: round(m) };
}

/** Sets the gates: one after each turn, none too close or too far apart, and no shorter way between them. */
function setGates(course) {
  const { id, line, turns, route, stepAt } = course;
  const lap = line.length;
  const spotAt = (m) => network.nearest(...line.at(m), line.heading(m));
  const options = [{ m: 0, spot: spotAt(0) }];
  for (let m = GATE.apart[0]; m <= lap - GATE.apart[0]; m += 4) {
    const gate = turns.some((t) => m > t.at - 6 && m < t.ends + GATE.afterTurn[0]) ? null : gateAt(course, m);
    const spot = gate && spotAt(m);
    // Where streets run into each other, whoever looks for the way to the gate has to find it on the right one
    if (gate && spot.road === route.roads[stepAt(m)]) options.push({ m, gate, spot, bend: Math.abs(line.bend(m - 14, m + 14)) });
  }
  const finish = gateAt(course, lap);
  if (!finish) return null;
  options.push({ m: lap, gate: finish, spot: spotAt(lap), bend: 0 });
  const known = new Map();
  /** What it costs to have these two follow each other, but for ways across lots. */
  const costOf = (from, to) => {
    const d = to.m - from.m;
    if (d < GATE.apart[0] || d > GATE.apart[1]) return Infinity;
    const missed = turns.filter((t) => t.ends > from.m && t.ends + GATE.afterTurn[1] < to.m).length;
    const after = turns.find((t) => to.m >= t.ends && to.m <= t.ends + GATE.afterTurn[1]);
    const saved = d - shortcuts.shortest(from.spot, to.spot);
    // Not too many of them, on straight pieces of street, and early after a turn
    return ((d - 280) / 100) ** 2 + to.bend * 6 + (after ? (to.m - after.ends) / 60 : 0) + missed * 1000 + (saved > GATE.shortcut ? 100 + saved : 0);
  };
  const cuts = new Map();
  const cost = (from, to) => {
    const key = from.m * 100000 + to.m;
    if (!known.has(key)) known.set(key, costOf(from, to));
    return known.get(key) + ((cuts.get(key) ?? 0) / 18) ** 2;
  };
  // Looking for ways across lots takes a while, so only where a gate is about to be set. Then all are set again, until none is new
  let chosen = [];
  for (let again = true; again; ) {
    const best = options.map((_, i) => ({ sum: i ? Infinity : 0, before: -1 }));
    options.forEach((o, i) => {
      for (let k = i - 1; k >= 0 && o.m - options[k].m <= GATE.apart[1]; k--) {
        const sum = best[k].sum + cost(options[k], o);
        if (sum < best[i].sum) best[i] = { sum, before: k };
      }
    });
    if (!Number.isFinite(best.at(-1).sum)) return null;
    chosen = [];
    for (let i = options.length - 1; i > 0; i = best[i].before) chosen.unshift([options[best[i].before], options[i]]);
    again = false;
    for (const [from, to] of chosen) {
      const key = from.m * 100000 + to.m;
      if (cuts.has(key)) continue;
      cuts.set(key, ground.cut(line, from.m, to.m));
      again = true;
    }
  }
  const out = [];
  for (const [from, to] of chosen) {
    if (cost(from, to) > 100) console.warn(`${id}: between ${Math.round(from.m)} and ${Math.round(to.m)} m a turn has no gate, or another way is ${Math.round(to.m - from.m - shortcuts.shortest(from.spot, to.spot))} m shorter`);
    out.push(to.gate);
  }
  return out;
}

/** Six places behind the start line, side by side in the lanes of the street. */
function setGrid(behind) {
  const out = [];
  for (let row = 0; row < 3; row++) {
    const m = GRID.first + row * GRID.row;
    const p = behind(m);
    const spec = G.getRoadLaneSpec(p.road);
    const lanes = G.besideLanes(p.road);
    const [left, right] = p.dir > 0 ? lanes : [lanes[1], lanes[0]];
    // From the middle of the street: how far left and right the middle of a car may be. Not on the other side of the street
    const from = spec.oneWay ? -(spec.effW / 2 - left - 1.2) : 1.15;
    let to = spec.effW / 2 - right - 1.2;
    // Where nobody parks there is room beside the lane too
    if (to - from < GRID.side) to = Math.min(from + GRID.side, spec.effW / 2 - 1.2);
    const room = to - from;
    const middle = spec.oneWay ? p.lane : (from + to) / 2;
    const gap = Math.max(GRID.side, Math.min(3.5, room));
    for (const side of [1, -1]) {
      const o = Math.min(to - gap / 2, Math.max(from + gap / 2, middle)) + (side * gap) / 2;
      out.push({ x: round(p.x + Math.cos(p.heading) * o, 100), z: round(p.z + Math.sin(p.heading) * o, 100), heading: round(p.heading, 1000) });
    }
  }
  return out;
}

/** Everything about a course that starts `by` meters after its first spot, or what is wrong with that. */
function layOut({ id, laps = 1, via }, route, drawn, by) {
  const closed = laps > 1;
  const whole = lengthOf(route.points);
  const begin = (closed ? whole / 3 : LEAD) + by;
  const until = closed ? begin + whole / 3 : whole - RUN_OUT;
  const cut = (s) => {
    const i = Math.min(drawn.length - 2, Math.floor(s / STEP));
    const t = s / STEP - i;
    return { x: drawn[i].x + (drawn[i + 1].x - drawn[i].x) * t, z: drawn[i].z + (drawn[i + 1].z - drawn[i].z) * t, s };
  };
  const reach = [0];
  for (let i = 1; i < route.points.length; i++) reach.push(reach[i - 1] + Math.hypot(route.points[i][0] - route.points[i - 1][0], route.points[i][1] - route.points[i - 1][1]));
  const stepOf = (s) => {
    let i = 0;
    while (i < reach.length - 2 && reach[i + 1] < s) i++;
    return i;
  };
  const grid = setGrid((m) => {
    const s = begin - m;
    const i = stepOf(s);
    const [[ax, az], [bx, bz]] = [route.points[i], route.points[i + 1]];
    const t = (s - reach[i]) / (reach[i + 1] - reach[i]);
    const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
    const road = roads[route.roads[i]];
    const c = cut(s);
    const heading = G.headingOf(cut(s + 4).x - cut(s - 4).x, cut(s + 4).z - cut(s - 4).z);
    return { x, z, road, heading, dir: G.wayAlong(road, x, z, bx - ax, bz - az), lane: (c.x - x) * Math.cos(heading) + (c.z - z) * Math.sin(heading) };
  });
  for (const p of grid) {
    const wrong = ground.noPlace(p);
    if (wrong) return { wrong: `a place on the grid ${wrong}` };
  }

  const points = thinOut([cut(begin), ...drawn.filter((p) => p.s > begin + 1 && p.s < until - 1), cut(until)]);
  const written = points.map((p) => [round(p.x), round(p.z)]);
  if (closed) written[written.length - 1] = [...written[0]];
  const line = new Line(written);
  if (offStraight(line) > GRID.bow - 0.1) return { wrong: 'the start is not on a straight' };
  /** Which step of the route this many meters along the line is. */
  const stepAt = (m) => {
    const i = Math.max(0, line.far.findLastIndex((f, k) => f <= m && k < line.far.length - 1));
    return stepOf(points[i].s + ((points[i + 1].s - points[i].s) * (m - line.far[i])) / (line.far[i + 1] - line.far[i]));
  };
  const turns = turnsOf(line, (m) => roads[route.roads[stepAt(Math.max(0, Math.min(line.length, m)))]].n);
  const gates = setGates({ id, line, route, stepAt, turns });
  if (!gates) return { wrong: 'there is no room for the gates' };
  const lap = round(line.length);
  gates.at(-1).at = lap;
  if (process.argv.includes('--list')) {
    let last = '';
    route.roads.forEach((r, i) => {
      if (reach[i + 1] < begin || reach[i] > until || roads[r].n === last) return;
      last = roads[r].n;
      console.log(`    ${String(Math.max(0, Math.round(reach[i] - begin))).padStart(5)} m  ${last || 'ramp'} (${route.points[i].map(Math.round)})`);
    });
    for (const t of turns) console.log(`    turn at ${Math.round(t.at)} to ${Math.round(t.ends)}: ${t.name}, ${Math.round((t.swing * 180) / Math.PI)} degrees`);
    console.log(`    gates at ${gates.map((g) => Math.round(g.at)).join(', ')}`);
  }
  return { lap, gates, grid, line: written, turns };
}

const made = [];
for (const plan of COURSES) {
  const { id, name, blurb, laps = 1, via } = plan;
  const spots = via.map(([x, z, deg]) => ({ x, z, heading: (deg * Math.PI) / 180 }));
  let route;
  try {
    // Around a circuit there is a lap before it and one after it, so that the corners there are rounded too
    route = wayThrough(network, laps > 1 ? [...spots, ...spots, ...spots, spots[0]] : spots);
  } catch (e) {
    throw new Error(`${id}: ${e.message}`);
  }
  const drawn = lineOn(route, spots[0].heading);
  // The first spot is only about where it starts: a little further on, there may be nobody parked
  let best = null;
  let first = '';
  for (let by = 0; by <= SEARCH && !best; by += 2) {
    const course = layOut(plan, route, drawn, by);
    if (course.wrong) first ||= course.wrong;
    else best = { ...course, by };
  }
  if (!best) throw new Error(`${id}: no good start within ${SEARCH} m: ${first}`);
  const { lap, gates, grid, line, turns, by } = best;
  made.push({ id, name, blurb, laps, lap, gates, grid, line });
  console.log(`${name}: ${Math.round(lap)} m, ${laps} lap${laps > 1 ? 's' : ''}, ${line.length} points, ${gates.length} gates, ${turns.length} turns${by ? `; starts ${by} m further on, as ${first}` : ''}`);
}

const text = (o) => `{ ${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join(', ')} }`;
const quote = (s) => `'${s.replace(/'/g, "\\'")}'`;
const ts = `// Made by scripts/plan-races.mjs, checked by scripts/verify-races.mjs. Change the list of courses there, not this file.

/** One gate: drive between its posts. */
export interface RaceGate {
  x: number;
  z: number;
  /** The way through, 0 is north (-z), clockwise, radians: like CarController.heading. */
  heading: number;
  /** Between the posts (m). */
  width: number;
  /** From the start line along one lap (m). */
  at: number;
}

export interface RaceCourse {
  id: string;
  name: string;
  /** One short line for the menu. */
  blurb: string;
  /** 1 for a course from A to B. */
  laps: number;
  /** The way of one lap, on the side of the street one drives on. On a circuit the last point is the first again. */
  line: readonly (readonly [number, number])[];
  /** One lap (m). */
  lap: number;
  /** In order. The last one is the finish; on a circuit it is also the start line, and stands at \`at\` = lap. */
  gates: readonly RaceGate[];
  /** Where six cars start, the best place first: two next to each other, three rows, behind the start line, all facing down the course. */
  grid: readonly { x: number; z: number; heading: number }[];
}

export const RACE_COURSES: readonly RaceCourse[] = [
${made
  .map(
    (c) => `  {
    id: ${quote(c.id)},
    name: ${quote(c.name)},
    blurb: ${quote(c.blurb)},
    laps: ${c.laps},
    lap: ${c.lap},
    gates: [
${c.gates.map((g) => `      ${text(g)},`).join('\n')}
    ],
    grid: [
${c.grid.map((g) => `      ${text(g)},`).join('\n')}
    ],
    // prettier-ignore
    line: ${JSON.stringify(c.line)},
  },`
  )
  .join('\n')}
];
`;
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/data/raceCourses.ts'), ts);
console.log(`src/data/raceCourses.ts: ${(ts.length / 1000).toFixed(1)} kB`);
const json = process.argv.find((a) => a.startsWith('--json='))?.slice(7);
if (json) writeFileSync(json, JSON.stringify(made));
process.exit(0);
