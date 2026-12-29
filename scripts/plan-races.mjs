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
import { GATE, GRID, Shortcuts, bendOver, turnsOf } from './race-rules.mjs';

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
    via: [[640, 2070, 142], [1080, 2800, 165], [857, 2886, -60], [299, 2335, 20]],
  },
  {
    id: 'route-1-to-the-sea',
    name: 'Route 1 to the Sea',
    blurb: 'All around Revere: Route 1, Squire Road, Bell Circle, Wonderland and the beach',
    via: [[-2690, 1046, -41], [-2952, 440, 4], [-2468, -473, 44], [-1088, -376, 128], [-610, 184, 170], [-295, 1013, 48], [230, 640, 15], [560, -263, 28], [1010, -560, 25]],
  },
];

/** In front of a course from A to B there has to be room for the cars, and after it to slow down (m). */
const LEAD = 42;
const RUN_OUT = 90;
/** Meters between the points the line is worked out with, and at most between those written down. */
const STEP = 3;
const FAR = 24;
/** How far the written line may be from the one worked out (m). */
const CLOSE = 0.12;

const G = await loadGame(`export * from './src/game/gpsGuide'; export { posts } from './src/game/streetSpots'; export { nearDeck } from './src/data/crossings'; export { RoadClearanceGrid } from './src/game/spatialGrid';`);
const { roads, meta } = G.REVERE_CITY;
const network = new G.StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);
const world = await buildCity(G);
const curbs = new G.RoadClearanceGrid();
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

/** The way through all spots, as one route of the street network. */
function wayThrough({ id, via, laps = 1 }) {
  const spots = (laps > 1 ? [...via, via[0]] : via).map(([x, z, deg]) => ({ heading: (deg * Math.PI) / 180, at: network.nearest(x, z, (deg * Math.PI) / 180), asked: [x, z] }));
  const whole = { points: [], roads: [], nodes: [], marks: [] };
  for (let i = 1; i < spots.length; i++) {
    const leg = network.route(spots[i - 1].at, spots[i].at, spots[i - 1].heading);
    if (!leg || leg.roads.some((r) => r < 0)) throw new Error(`${id}: no way to spot ${i + 1}`);
    if (spots[i].at.away > 20) throw new Error(`${id}: spot ${i + 1} is ${Math.round(spots[i].at.away)} m from the street`);
    // Spots are in the middle of a stretch, where the way must go straight on
    const from = whole.points.length ? 1 : 0;
    if (from) {
      const [a, b, c] = [whole.points.at(-2), whole.points.at(-1), leg.points[1]];
      if (Math.cos(G.headingOf(b[0] - a[0], b[1] - a[1]) - G.headingOf(c[0] - b[0], c[1] - b[1])) < 0.5) throw new Error(`${id}: turns around at spot ${i} (${b.map(Math.round)})`);
    }
    if (from && whole.roads.at(-1) === leg.roads[0]) {
      whole.points.pop();
      whole.nodes.pop();
      whole.roads.pop();
    }
    whole.points.push(...leg.points.slice(from));
    whole.nodes.push(...leg.nodes.slice(from));
    whole.roads.push(...leg.roads);
  }
  return whole;
}

const lengthOf = (points) => points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);

/** The line the GPS would draw along a route, a point every STEP meters. */
function lineOn(route, heading) {
  const guide = new G.GpsGuide(network, roads);
  guide.place = { name: '', x: 0, z: 0 };
  guide.follow({ ...route, length: lengthOf(route.points) }, heading);
  const n = Math.floor(guide.route.length / STEP) + 1;
  const out = { x: new Float32Array(n), z: new Float32Array(n), s: new Float32Array(n) };
  guide.lineAhead(out, STEP, 0, guide.route.length);
  const step = [];
  for (let i = 0; i < n; i++) step.push(guide.spotAt(out.s[i], step.at(-1) ?? 0).i);
  return Array.from({ length: n }, (_, i) => ({ x: out.x[i], z: out.z[i], step: step[i], s: out.s[i] }));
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

/** Where along a written line, and how it runs there. */
function placeAt(line, far, m) {
  let i = 0;
  while (i < line.length - 2 && far[i + 1] < m) i++;
  const [a, b] = [line[i], line[i + 1]];
  const t = (m - far[i]) / (far[i + 1] - far[i]);
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, i };
}

/** The gate across the street there, or null where its posts would stand in the way. */
function gateAt(course, m) {
  const { line, far, steps, route } = course;
  const at = placeAt(line, far, m);
  const [p, q] = [placeAt(line, far, Math.max(0, m - 5)), placeAt(line, far, Math.min(far.at(-1), m + 5))];
  const heading = G.headingOf(q.x - p.x, q.z - p.z);
  const [rx, rz] = [Math.cos(heading), Math.sin(heading)];
  // The middle of the street right there
  const k = steps(m);
  let best = Infinity;
  let middle = 0;
  let road = null;
  for (let i = Math.max(0, k - 3); i <= Math.min(route.roads.length - 1, k + 3); i++) {
    const [[ax, az], [bx, bz]] = [route.points[i], route.points[i + 1]];
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((at.x - ax) * ex + (at.z - az) * ez) / Math.max(1e-6, ex * ex + ez * ez)));
    const [dx, dz] = [ax + ex * t - at.x, az + ez * t - at.z];
    if (Math.hypot(dx, dz) >= best) continue;
    best = Math.hypot(dx, dz);
    middle = dx * rx + dz * rz;
    road = roads[route.roads[i]];
  }
  if (Math.abs(Math.abs(middle) - best) > 1) return null;
  const half = Math.max(G.getEffectiveRoadWidth(road) / 2, GATE.least / 2 - 0.35);
  const sides = [-1, 1].map((side) => {
    for (let o = half + 0.35; o < half + 3; o += 0.15) if (isFree(at.x + rx * (middle + side * o), at.z + rz * (middle + side * o))) return middle + side * o;
    return null;
  });
  if (sides.includes(null)) return null;
  const width = sides[1] - sides[0];
  if (width < GATE.least || width > GATE.most || -sides[0] < 2 || sides[1] < 2) return null;
  const c = (sides[0] + sides[1]) / 2;
  return { x: round(at.x + rx * c), z: round(at.z + rz * c), heading: round(heading, 1000), width: Math.floor(width * 10) / 10, at: round(m) };
}

/** Sets the gates: one after each turn, none too close or too far apart, and no shorter way between them. */
function setGates(course) {
  const { lap, turns, closed } = course;
  const options = [];
  for (let m = GATE.apart[0]; m <= lap - GATE.apart[0]; m += 4) {
    const gate = gateAt(course, m);
    if (gate) options.push({ m, gate, bend: Math.abs(bendOver(course, m - 14, m + 14)) });
  }
  const finish = gateAt(course, lap);
  if (!finish) throw new Error(`${course.id}: no room for the finish`);
  options.push({ m: lap, gate: finish, bend: 0 });
  /** Turns that would be passed without a gate shortly after them. */
  const missed = (from, to) => turns.filter((t) => t.ends > from && t.ends + GATE.afterTurn[1] < to).length;
  const early = (m) => turns.some((t) => m > t.at - 6 && m < t.ends + GATE.afterTurn[0]);
  const cost = (from, o) => {
    const d = o.m - from;
    if (d < GATE.apart[0] || d > GATE.apart[1]) return Infinity;
    if (o.m < lap && early(o.m)) return Infinity;
    const after = turns.find((t) => o.m >= t.ends && o.m <= t.ends + GATE.afterTurn[1]);
    return ((d - 250) / 100) ** 2 + missed(from, o.m) * 1000 + o.bend * 6 + (after ? (o.m - after.ends) / 60 : 0) + (shortcuts.saved(course, from, o.m) > GATE.shortcut ? 300 : 0);
  };
  const best = options.map((o) => ({ sum: cost(0, o), before: -1 }));
  options.forEach((o, i) => {
    for (let k = i - 1; k >= 0 && o.m - options[k].m <= GATE.apart[1]; k--) {
      const sum = best[k].sum + cost(options[k].m, o);
      if (sum < best[i].sum) best[i] = { sum, before: k };
    }
  });
  if (!Number.isFinite(best.at(-1).sum)) throw new Error(`${course.id}: gates do not fit`);
  const out = [];
  for (let i = options.length - 1; i >= 0; i = best[i].before) out.unshift(options[i].gate);
  if (best.at(-1).sum > 300) console.warn(`${course.id}: a turn without a gate, or a shorter way between two (${Math.round(best.at(-1).sum)})`);
  void closed;
  return out;
}

/** Six places behind the start line, side by side in the lanes of the street. */
function setGrid(course, behind) {
  const out = [];
  for (let row = 0; row < 3; row++) {
    const m = GRID.first + row * GRID.row;
    const p = behind(m);
    const spec = G.getRoadLaneSpec(p.road);
    const [left, right] = G.besideLanes(p.road);
    const [mineL, mineR] = p.dir > 0 ? [left, right] : [right, left];
    // From the middle of the street: how far left and right the middle of a car may be
    const from = spec.oneWay ? -(spec.effW / 2 - mineL - 1.2) : 1.15;
    const to = spec.effW / 2 - mineR - 1.2;
    const room = to - from;
    const middle = room >= GRID.side ? (spec.oneWay ? Math.max(from + GRID.side / 2, Math.min(to - GRID.side / 2, p.lane)) : (from + to) / 2) : to - GRID.side / 2;
    const gap = Math.max(GRID.side, Math.min(3.5, room));
    for (const side of [1, -1]) {
      const o = Math.min(to - gap / 2, Math.max(from + gap / 2, middle)) + (side * gap) / 2;
      out.push({ x: round(p.x + Math.cos(p.heading) * o, 100), z: round(p.z + Math.sin(p.heading) * o, 100), heading: round(p.heading, 1000) });
    }
  }
  return out;
}

const made = [];
for (const plan of COURSES) {
  const { id, name, blurb, laps = 1, via } = plan;
  const closed = laps > 1;
  const heading = (via[0][2] * Math.PI) / 180;
  const one = wayThrough(plan);
  let route = one;
  let begin = LEAD;
  if (closed) {
    // A little of the last lap before it and of the next one after it, so that the corners there are rounded too
    const again = (a, b) => ({ points: [...a.points.slice(0, -1), ...b.points.slice(1)], nodes: [...a.nodes.slice(0, -1), ...b.nodes.slice(1)], roads: [...a.roads.slice(0, -1), ...b.roads] });
    route = again(again(one, one), one);
    begin = lengthOf(one.points);
  }
  const drawn = lineOn(route, heading);
  const until = closed ? begin * 2 : lengthOf(route.points) - RUN_OUT;
  const cut = (s) => {
    const i = Math.min(drawn.length - 2, Math.floor(s / STEP));
    const t = s / STEP - i;
    return { x: drawn[i].x + (drawn[i + 1].x - drawn[i].x) * t, z: drawn[i].z + (drawn[i + 1].z - drawn[i].z) * t, step: drawn[i].step, s };
  };
  const inside = drawn.filter((p) => p.s > begin + 1 && p.s < until - 1);
  const points = thinOut([cut(begin), ...inside, cut(until)]);
  const line = points.map((p) => [round(p.x), round(p.z)]);
  if (closed) line[line.length - 1] = [...line[0]];
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const lap = far.at(-1);
  /** Which step of the route this many meters along the line is, and how far along the route itself. */
  const along = (m) => {
    let i = 0;
    while (i < far.length - 2 && far[i + 1] < m) i++;
    return points[i].s + (points[i + 1].s - points[i].s) * Math.max(0, Math.min(1, (m - far[i]) / (far[i + 1] - far[i])));
  };
  const reach = [0];
  for (let i = 1; i < route.points.length; i++) reach.push(reach[i - 1] + Math.hypot(route.points[i][0] - route.points[i - 1][0], route.points[i][1] - route.points[i - 1][1]));
  const steps = (m) => {
    const s = along(m);
    let i = 0;
    while (i < reach.length - 2 && reach[i + 1] < s) i++;
    return i;
  };
  const course = { id, line, far, lap, closed, route, reach, along, steps };
  course.turns = turnsOf(G, course, roads);
  course.gates = setGates(course);
  const behind = (m) => {
    const s = begin - m;
    let i = 0;
    while (i < reach.length - 2 && reach[i + 1] < s) i++;
    const [[ax, az], [bx, bz]] = [route.points[i], route.points[i + 1]];
    const t = (s - reach[i]) / (reach[i + 1] - reach[i]);
    const road = roads[route.roads[i]];
    const h = G.headingOf(bx - ax, bz - az);
    const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
    const c = cut(s);
    const dir = Math.sign(road.p.slice(1).reduce((most, p, k) => {
      const [ex, ez] = [p[0] - road.p[k][0], p[1] - road.p[k][1]];
      const l = Math.hypot(ex, ez);
      const u = Math.max(0, Math.min(1, ((x - road.p[k][0]) * ex + (z - road.p[k][1]) * ez) / (l * l)));
      const d = Math.hypot(x - road.p[k][0] - ex * u, z - road.p[k][1] - ez * u);
      return d < most.d ? { d, along: (ex * Math.sin(h) - ez * Math.cos(h)) / l } : most;
    }, { d: Infinity, along: 1 }).along);
    return { x, z, road, heading: h, dir, lane: (c.x - x) * Math.cos(h) + (c.z - z) * Math.sin(h) };
  };
  course.grid = setGrid(course, behind);
  made.push({ id, name, blurb, laps, line, lap: round(lap), gates: course.gates.map((g, i, all) => (i === all.length - 1 ? { ...g, at: round(lap) } : g)), grid: course.grid });
  console.log(`${name}: ${Math.round(lap)} m, ${laps} lap${laps > 1 ? 's' : ''}, ${line.length} points, ${course.gates.length} gates, ${course.turns.length} turns`);
  if (process.argv.includes('--list')) {
    let last = '';
    route.roads.forEach((r, i) => {
      if (reach[i + 1] < begin || reach[i] > until || roads[r].n === last) return;
      last = roads[r].n;
      console.log(`    ${String(Math.max(0, Math.round(reach[i] - begin))).padStart(5)} m  ${last || 'ramp'} (${route.points[i].map(Math.round)})`);
    });
    for (const t of course.turns) console.log(`    turn at ${Math.round(t.at)} to ${Math.round(t.ends)}: ${t.name}, ${Math.round((t.swing * 180) / Math.PI)} degrees`);
    console.log(`    gates at ${course.gates.map((g) => Math.round(g.at)).join(', ')}`);
  }
}

const text = (o) => JSON.stringify(o).replace(/"(\w+)":/g, '$1:').replace(/"/g, "'").replace(/([,:])(?=[^,\s])/g, (c) => c);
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
