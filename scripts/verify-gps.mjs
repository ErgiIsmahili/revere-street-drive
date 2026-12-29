/**
 * Follows the GPS (src/game/gpsGuide.ts) with the game's own handling, without a browser.
 *
 *   npm run verify:gps                 add -- --list to see the trips that needed another way
 *
 * The driver here is blind: foot on the gas, and the wheel only touched when the GPS says so. If a turn is
 * missing, late or to the wrong side, the car ends up somewhere else and the trip counts as not followed.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-gps-'));
const out = join(tmp, 'gps.mjs');
buildSync({
  stdin: {
    contents: `export * from './src/game/easyDriving'; export { driveOf } from './src/game/drive'; export * from './src/game/streetNetwork'; export * from './src/game/gpsGuide'; export * from './src/game/gpsSearch'; export * from './src/game/lotPaths'; export * from './src/game/parkSpots'; export * from './src/data/courts'; export { REVERE_CITY, REVERE_LANDMARKS } from './src/data/revereCity';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
const G = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });
const { REVERE_CITY, REVERE_LANDMARKS } = G;

const { roads, meta } = REVERE_CITY;
const network = new G.StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);
const guide = new G.RoadGuide(G.joinStreets(roads));
const DT = 1 / 60;
const MPH = 2.23694;
const CAR = { drive: G.driveOf('camry'), isBicycle: false };
const CRUISE = 40; // mph: lifts off the gas above this
const only = process.argv.find((a) => a.startsWith('--trip='))?.slice(7);

const line = { x: new Float32Array(128), z: new Float32Array(128), s: new Float32Array(128) };

/** Which way a route runs this many meters along. */
function headingPast({ points }, meters) {
  let i = 0;
  for (let m = 0; i < points.length - 2; i++) {
    m += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    if (m >= meters) break;
  }
  return G.headingOf(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
}

/** Drives to a place on prompts alone. */
function trip(from, to, trace = false) {
  const s = G.createEasyState();
  Object.assign(s, { x: from.x, z: from.z, heading: from.heading, vx: 0, vz: 0 });
  guide.release();
  const gps = new G.GpsGuide(network, roads);
  if (!gps.start({ name: to.name, x: to.x, z: to.z }, s.x, s.z, s.heading)) return { ok: false, why: 'no way there', lost: 0 };
  const planned = gps.route.length;
  const lost = [];
  let steering = null;
  let turned = null;
  let turningAround = 0;
  let last = '';
  for (let t = 0; t < 40 + planned / 6; t += DT) {
    const v = Math.hypot(s.vx, s.vz);
    const said = gps.prompt();
    const keys = { forward: v * MPH < CRUISE, backward: false, left: false, right: false, handbrake: false };
    if (trace && said && said.turn.text !== last) {
      last = said.turn.text;
      console.log(`${t.toFixed(1).padStart(6)} s  ${Math.round(s.x)},${Math.round(s.z)}  in ${G.sayDistance(said.distance)}: ${said.turn.text}`);
    }
    guide.wanted = said?.turn.wanted ?? null; // as the game does
    if (steering) {
      const off = Math.abs(G.wrapAngle(steering.heading - s.heading));
      steering.t += DT;
      // Half a second is a hold; anything much shorter is a tap, which only changes lanes
      if (steering.t > 0.5 && (off < 0.35 || steering.t > 2.2)) steering = null;
    }
    // Prompts cannot say how to turn around, nor how to get back onto a street: for that, look at the line on the road
    const offStreet = guide.edgeDistance(s.x, s.z) > 1.5;
    if (offStreet || (said?.turn.kind === 'about' && said.distance < 6) || turningAround > 0) {
      turningAround = offStreet || said?.turn.kind === 'about' ? 0.5 : turningAround - DT;
      const n = gps.lineAhead(line, 4, 0, 40);
      const k = Math.min(n - 1, 5);
      if (k > 0) {
        const off = G.wrapAngle(G.headingOf(line.x[k] - s.x, line.z[k] - s.z) - s.heading);
        keys.forward = v * MPH < 14;
        if (Math.abs(off) > 0.25) keys[off < 0 ? 'left' : 'right'] = true;
      }
      steering = null;
    } else if (!steering && said?.turn.wanted && said.turn !== turned && said.distance < Math.max(9, v * 0.8)) {
      turned = said.turn;
      steering = { side: said.turn.wanted.side, heading: headingPast(gps.route, said.turn.at + 16), t: 0 };
    }
    if (steering) {
      keys.left = steering.side < 0;
      keys.right = steering.side > 0;
    }
    G.stepEasyDriving(s, keys, CAR, false, 0, guide, DT);
    s.x += s.vx * DT;
    s.z += s.vz * DT;
    const what = gps.update(DT, s.x, s.z, s.heading, v);
    if (what === 'arrived') return { ok: true, lost: lost.length, where: lost, planned, time: t };
    if (what === 'rerouted') {
      lost.push(`${last} at ${Math.round(s.x)},${Math.round(s.z)}`);
      steering = null;
      last = '';
      if (trace) console.log(`${t.toFixed(1).padStart(6)} s  ${Math.round(s.x)},${Math.round(s.z)}  ** another way`);
    }
  }
  return { ok: false, why: `still ${G.sayDistance(gps.left)} to go`, lost: lost.length, where: lost, planned };
}

const stops = REVERE_LANDMARKS;
if (only) {
  const [a, b] = only.split(':').map((id) => stops.find((l) => l.id === id));
  console.log(trip(a, b, true));
  process.exit();
}
const report = {};
const results = [];
for (let i = 0; i < stops.length; i++) {
  for (let k = 1; k <= 8; k++) {
    const a = stops[i];
    const b = stops[(i + k * 3 + (k % 2)) % stops.length];
    if (a === b || Math.hypot(a.x - b.x, a.z - b.z) < 150) continue;
    results.push({ a, b, ...trip(a, b) });
  }
}
report['trips driven on prompts alone'] = results.length;
report['arrived %'] = +((results.filter((r) => r.ok).length / results.length) * 100).toFixed(1);
report['never needed another way %'] = +((results.filter((r) => r.ok && r.lost === 0).length / results.length) * 100).toFixed(1);
report['wrong turns per 10 miles'] = +((results.reduce((n, r) => n + r.lost, 0) / results.reduce((n, r) => n + (r.planned ?? 0), 0)) * 16093).toFixed(2);

// The line on the road: smooth, and always on the street
let off = 0;
let total = 0;
let sharpest = 0;
for (const { a, b } of results) {
  const gps = new G.GpsGuide(network, roads);
  gps.start({ name: b.name, x: b.x, z: b.z }, a.x, a.z, a.heading);
  for (gps.along = 0; gps.along < gps.route.length; gps.along += 200) {
    const n = gps.lineAhead(line, 4, 4, 380);
    for (let i = 1; i < n - 1; i++) {
      total++;
      if (guide.edgeDistance(line.x[i], line.z[i]) > 0.5) off++;
      const h0 = G.headingOf(line.x[i] - line.x[i - 1], line.z[i] - line.z[i - 1]);
      const h1 = G.headingOf(line.x[i + 1] - line.x[i], line.z[i + 1] - line.z[i]);
      sharpest = Math.max(sharpest, Math.abs(G.wrapAngle(h1 - h0)));
    }
  }
}
report['line past the edge of the street %'] = +((off / total) * 100).toFixed(2);

// Typing a place: what comes up first, and whether there is a way there
const search = new G.GpsSearch();
const hall = stops.find((l) => l.id === 'city-hall');
const TYPED = [
  ['kellys', "Kelly's Roast Beef"], ['Kelly’s roast', "Kelly's Roast Beef"], ['kelleys', "Kelly's Roast Beef"], ['dunkin donuts', "Dunkin'"],
  ['starbuks', 'Starbucks'], ['stop and shop', 'Stop & Shop'], ['market bask', 'Market Basket'], ['saint anthonys', "St. Anthony's"], ['city hall', 'City Hall'],
  ['revere high', 'Revere High School'], ['library', 'Revere Public Library'], ['suffolk downs', 'Suffolk Downs'], ['bell circle', /^Bell Circle/],
  ['wonderland', 'Wonderland'], ['gas', /^(Sunoco|Shell|Mobil|Speedway|Gulf)/], ['pizza', /Pizz/i], ['coffee', /Dunkin|Starbucks/], ['supermarket', /Stop|Market|Food|Shaw/i], ['restaurant', /./], ['pharmacy', /CVS|Walgreens|Pharm/], ['hill park', /^Hill Park/],
  ['broadway', 'Broadway'], ['beach st', 'Beach St'], ['revere st', 'Revere St'], ['Shawmut Street', 'Shawmut St'], ['123 shawmut st', 'Shawmut St'], ['vfw parkway', 'VFW Pkwy'], ['route 60', /^(Squire Rd|American Legion)/],
  ['broadway and revere', 'Broadway & Revere St'], ['shirley ave & ocean', 'Shirley Ave & Ocean Ave'], ['Revere St at Broadway', 'Revere St & Broadway'],
];
const searchMisses = [];
for (const [typed, want] of TYPED) {
  const first = search.find(typed, hall.x, hall.z)[0];
  const right = first && (want instanceof RegExp ? want.test(first.name) : first.name === want);
  if (!right) searchMisses.push(`"${typed}" gave ${first?.name ?? 'nothing'}`);
}
for (const typed of ['', '   ', '!!', 'zzzzqq', '&', 'and', 'broadway and', '12']) search.find(typed, 0, 0); // must not throw
report['searches that find the right thing'] = `${TYPED.length - searchMisses.length} of ${TYPED.length}`;
// Everything that can be found can be driven to
const everything = search.all();
const noWay = everything.filter((p) => {
  const from = network.nearest(hall.x, hall.z, hall.heading);
  const to = network.nearest(p.x, p.z);
  return !from || !to || !network.route(from, to, hall.heading);
});
report['places and streets to search'] = everything.length;
report['of those with no way there'] = noWay.length;
// Where a shop stands well back from its street, the route goes through the parking lot to the door
const lots = new G.LotPaths(REVERE_CITY, network);
const withLots = new G.GpsGuide(network, roads, lots);
const farBack = [];
const notAtDoor = [];
for (const p of everything) {
  if (p.kind === 'street') continue;
  const door = lots.doorOf(p.x, p.z);
  const street = network.nearest(door.x, door.z);
  if (street.away < 45) continue;
  farBack.push(p);
  const way = withLots.preview(p, hall.x, hall.z, hall.heading);
  const end = way?.points[way.points.length - 1];
  if (!end || Math.hypot(end[0] - door.x, end[1] - door.z) > 30) notAtDoor.push(p);
}
report['places far from their street'] = farBack.length;
report['of those, not driven up to the door'] = notAtDoor.length;

// Every court has a stop with an open way on foot to the spot where players call next, on squares of 1 m around fences and buildings
const { playgrounds } = JSON.parse(readFileSync(join(root, 'src/data/playgrounds.json'), 'utf8'));
const toLine = (x, z, [ax, az], [bx, bz]) => {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(x - ax - ex * t, z - az - ez * t);
};
const sides = (ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]]);
const inside = (x, z, ring) => sides(ring).reduce((odd, [[ax, az], [bx, bz]]) => (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax ? !odd : odd), false);
const barriers = [...G.courtSolids()];
for (const { p, k } of REVERE_CITY.fences) {
  // Playgrounds have their own fence with gates, and courts are open: see cityBuilder.ts
  if (playgrounds.some(({ outline }) => p.every(([x, z]) => sides(outline).some(([a, b]) => toLine(x, z, a, b) < 4.3)))) continue;
  for (let i = 1; i < p.length; i++) {
    const [x, z] = [(p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2];
    if (k > 1 || !(G.isNearBasketballCourt(x, z, 7.5) || G.isNearTennisCourt(x, z, 5.5))) barriers.push([p[i - 1], p[i]]);
  }
}
for (const { outline, gates } of playgrounds) {
  for (const [a, b] of sides(outline)) {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
    const at = (i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
    for (let i = 0; i < n; i++) if (!gates.some(([x, z]) => toLine(x, z, at(i), at(i + 1)) < 1.2)) barriers.push([at(i), at(i + 1)]);
  }
}
/** Meters on foot, or Infinity. */
function onFoot([x0, z0], x1, z1) {
  const [n, half] = [200, 100];
  const [mx, mz] = [(x0 + x1) / 2 - half, (z0 + z1) / 2 - half];
  const close = (p, by) => p.some(([x, z]) => x > mx - by && x < mx + n + by && z > mz - by && z < mz + n + by);
  const lines = barriers.filter((l) => close(l, 60));
  const homes = REVERE_CITY.buildings.filter((b) => close(b.p, 60));
  const open = new Map();
  const isOpen = (i, j) => {
    const k = i * n + j;
    if (!open.has(k)) open.set(k, i >= 0 && j >= 0 && i < n && j < n && !lines.some(([a, b]) => toLine(mx + i + 0.5, mz + j + 0.5, a, b) < 0.75) && !homes.some((b) => inside(mx + i + 0.5, mz + j + 0.5, b.p)));
    return open.get(k);
  };
  const start = [Math.floor(x0 - mx), Math.floor(z0 - mz)];
  const far = new Map([[start[0] * n + start[1], 0]]);
  for (let edge = [start]; edge.length; ) {
    const next = [];
    for (const [i, j] of edge) {
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const k = (i + a) * n + j + b;
          const d = far.get(i * n + j) + Math.hypot(a, b);
          if (!isOpen(i + a, j + b) || (far.get(k) ?? Infinity) <= d + 1e-6) continue;
          far.set(k, d);
          next.push([i + a, j + b]);
        }
      }
    }
    edge = next;
  }
  const [i1, j1] = [Math.floor(x1 - mx), Math.floor(z1 - mz)];
  let best = Infinity;
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) best = Math.min(best, (far.get((i1 + a) * n + j1 + b) ?? Infinity) + Math.hypot(a, b));
  return best;
}
const walks = [];
for (const court of G.parkCourts(G.REVERE_BASKETBALL_COURTS, G.REVERE_TENNIS_COURTS)) {
  for (const from of stops.filter((_, i) => i % 9 === 0)) {
    const way = withLots.preview({ name: '', ...court.stop }, from.x, from.z, from.heading);
    const end = way?.points[way.points.length - 1];
    const missed = end ? Math.hypot(end[0] - court.stop.x, end[1] - court.stop.z) : Infinity;
    walks.push({ court: G.courtName(court), from: from.id, missed, walk: end ? onFoot(end, court.x, court.z) : Infinity });
  }
}
report['longest walk from a stop to its court, m'] = Math.round(Math.max(...walks.map((w) => w.walk)));
report['farthest the GPS ends from such a stop, m'] = +Math.max(...walks.map((w) => w.missed)).toFixed(1);
if (process.argv.includes('--list')) for (const w of walks) console.log(`${w.court.padEnd(28)} from ${w.from.padEnd(22)} ${w.missed.toFixed(1)} m off, then ${w.walk.toFixed(0)} m on foot`);

const t0 = performance.now();
const gps = new G.GpsGuide(network, roads);
gps.start({ name: '', x: stops[1].x, z: stops[1].z }, stops[11].x, stops[11].z, 0);
for (let i = 0; i < 2000; i++) gps.lineAhead(line, 4, 4, 380);
report['ms to lay out the line'] = +((performance.now() - t0) / 2000).toFixed(3);
console.table(report);

if (process.argv.includes('--list')) {
  for (const r of results) if (!r.ok || r.lost) console.log(`${r.a.id}:${r.b.id}  ${r.ok ? 'arrived' : r.why}  ${r.where?.slice(0, 3).join(' | ')}`);
}
const limits = [
  ['arrived %', (v) => v >= 99.5, 'at least 99.5'],
  ['never needed another way %', (v) => v >= 85, 'at least 85'],
  ['line past the edge of the street %', (v) => v <= 1, 'at most 1'],
  ['searches that find the right thing', () => searchMisses.length === 0, 'all'],
  ['of those, not driven up to the door', (v) => v <= 2, 'at most 2'],
  ['longest walk from a stop to its court, m', (v) => v <= 60, 'at most 60'],
  ['farthest the GPS ends from such a stop, m', (v) => v <= 3, 'at most 3'],
  ['of those with no way there', (v) => v <= everything.length * 0.02, 'at most 2%'],
];
const failed = limits.filter(([k, ok]) => !ok(report[k]));
for (const miss of searchMisses) console.error(`FAILED  search: ${miss}`);
if (process.argv.includes('--list')) for (const p of [...noWay, ...notAtDoor]) console.log(`no way ${noWay.includes(p) ? '' : 'to the door '}for ${p.name}`);
for (const [k, , want] of failed) console.error(`FAILED  ${k}: ${report[k]}, wanted ${want}`);
console.log(failed.length ? 'verify:gps FAILED' : 'verify:gps PASSED');
if (failed.length) process.exitCode = 1;
