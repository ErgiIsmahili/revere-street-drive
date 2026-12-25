/**
 * Lets the autopilot (src/game/autopilot.ts) drive whole trips among traffic, lights and stop signs, without a browser.
 *
 *   npm run verify:autopilot           add -- --list for the trips with something wrong, --all for more trips, --lots for only those with a parking lot
 *
 * Traffic, lights and signs here are simple stand-ins that follow the same rules as the game's.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-autopilot-'));
const out = join(tmp, 'autopilot.mjs');
buildSync({
  stdin: {
    contents: `export * from './src/game/autopilot'; export * from './src/game/easyDriving'; export * from './src/game/streetNetwork'; export * from './src/game/gpsGuide'; export * from './src/game/trafficStreets'; export * from './src/game/lotPaths'; export * from './src/game/lotData'; export * from './src/game/gpsSearch'; export { REVERE_CITY, REVERE_LANDMARKS } from './src/data/revereCity';`,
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
const streets = G.joinStreets(roads);
const network = new G.StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);
const lots = new G.LotPaths(REVERE_CITY, network);
const surface = new G.RoadGuide(streets);
const DT = 1 / 30;
const MPH = 2.23694;
let seed = 5;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const traffic = new G.TrafficStreets(roads);
const laneOf = (r) => (r.ow ? 0 : G.guideLane(r));

// Lights where bigger streets meet, stop signs where a side street comes out onto a bigger one
const CELL = 64;
const lines = new Map();
const cell = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
const meets = new Map();
streets.forEach((r, i) => r.p.forEach((p, k) => {
  const key = `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  (meets.get(key) ?? meets.set(key, []).get(key)).push([i, k]);
}));
for (const here of meets.values()) {
  const ids = new Set(here.map(([i]) => i));
  if (ids.size < 2) continue;
  const names = new Set([...ids].map((i) => streets[i].n));
  const big = Math.min(...[...ids].map((i) => streets[i].t));
  if (names.size < 2 || [...names].some((n) => !n || /Circle$/.test(n))) continue;
  const second = [...ids].map((i) => streets[i].t).sort()[1];
  for (const [i, k] of here) {
    const r = streets[i];
    for (const d of [1, -1]) {
      const from = r.p[k - d];
      if (!from || (r.ow && d < 0)) continue;
      const [x, z] = r.p[k];
      const l = Math.hypot(x - from[0], z - from[1]);
      if (l < 14) continue;
      const [ux, uz] = [(x - from[0]) / l, (z - from[1]) / l];
      const kind = second <= 1 ? 'red' : r.t === 2 && big < 2 ? 'sign' : null;
      if (!kind) continue;
      const line = { x: x - ux * 11 - uz * laneOf(r), z: z - uz * 11 + ux * laneOf(r), ux, uz, kind, phase: Math.abs(ux) > Math.abs(uz) ? 0 : 1 };
      const key = cell(line.x, line.z);
      (lines.get(key) ?? lines.set(key, []).get(key)).push(line);
    }
  }
}
// Walls, fences and rows of parked cars, for the drives across parking lots
const around = new Map();
const spread = (what, pts) => {
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  for (let i = Math.floor((Math.min(...xs) - 2) / CELL); i <= Math.floor((Math.max(...xs) + 2) / CELL); i++) {
    for (let j = Math.floor((Math.min(...zs) - 2) / CELL); j <= Math.floor((Math.max(...zs) + 2) / CELL); j++) {
      const k = `${i},${j}`;
      (around.get(k) ?? around.set(k, []).get(k)).push({ what, pts });
    }
  }
};
for (const b of REVERE_CITY.buildings) spread('wall', [...b.p, b.p[0]]);
for (const f of REVERE_CITY.fences) spread('wall', f.p);
for (const lot of G.readLots()) {
  for (const r of lot.rows) {
    const at = (s, d) => [r.x + r.u[0] * s * G.STALL + r.v[0] * d, r.z + r.u[1] * s * G.STALL + r.v[1] * d];
    spread('cars', [at(0, 0), at(r.count, 0), at(r.count, G.DEPTH), at(0, G.DEPTH), at(0, 0)]);
  }
}
/** How close a spot is to the nearest wall or row of parked cars (m), negative inside the row. */
const closestTo = (what, x, z) => {
  let least = 9;
  for (const o of around.get(cell(x, z)) ?? []) {
    if (o.what !== what) continue;
    let d = 9;
    let inside = false;
    for (let i = 1; i < o.pts.length; i++) {
      const [a, b] = [o.pts[i - 1], o.pts[i]];
      const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / Math.max(1e-9, ex * ex + ez * ez)));
      d = Math.min(d, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
      if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    least = Math.min(least, inside && what === 'cars' ? -d : d);
  }
  return least;
};
let clock = 0;
/** Seconds this light has had to be stopped for; 0 = green. Same 16.4 s cycle as the game. */
const redFor = (phase) => {
  const t = (clock + (phase ? 8.2 : 0)) % 16.4;
  return t < 6 ? 0 : t - 6;
};
const near = function* (x, z) {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) yield* lines.get(`${Math.floor(x / CELL) + i},${Math.floor(z / CELL) + j}`) ?? [];
};
const found = { red: 0, sign: 0 };
const stopLines = (x, z, ux, uz) => {
  found.red = found.sign = Infinity;
  for (const e of near(x, z)) {
    const ahead = (e.x - x) * ux + (e.z - z) * uz;
    if (ahead < 1.5 || ahead > 16 || Math.abs(-(e.x - x) * uz + (e.z - z) * ux) > 5.4 || e.ux * ux + e.uz * uz < 0.62) continue;
    if (e.kind === 'red' ? redFor(e.phase) > 0 : true) found[e.kind] = Math.min(found[e.kind], ahead);
  }
  return found;
};

// Traffic, by the rules of traffic.ts, all within reach of the trip
const busy = traffic.roads.filter((r) => r.t <= 1 && r.p.length > 1);
const place = (c, road, k, dir, glide = true) => {
  const lane = G.trafficLane(road, dir, c.slot);
  const [a, b] = [road.p[k], road.p[k + 1]];
  const l = Math.max(0.001, Math.hypot(b[0] - a[0], b[1] - a[1]));
  const p = dir === 1 ? a : b;
  Object.assign(c, { road, k, dir, lane, t: dir === 1 ? 0 : 1 });
  c.shiftX = glide ? c.x - (p[0] - ((b[1] - a[1]) / l) * dir * lane) : 0;
  c.shiftZ = glide ? c.z - (p[1] + ((b[0] - a[0]) / l) * dir * lane) : 0;
};
const newCar = (slot) => ({ slot, waited: 0, yielded: 0, base: 11 + random() * 7, currentSpeed: 10, x: 0, z: 0, heading: 0, radius: random() < 0.15 ? 2.5 : 1.7, shiftX: 0, shiftZ: 0 });
const moveCar = (c, me, all) => {
  if (c.away) return;
  const [a, b] = [c.road.p[c.k], c.road.p[c.k + 1]];
  const l = Math.max(0.2, Math.hypot(b[0] - a[0], b[1] - a[1]));
  const [ux, uz] = [((b[0] - a[0]) / l) * c.dir, ((b[1] - a[1]) / l) * c.dir];
  let want = c.base;
  if (G.stopsForPlayer(c, (me.x - c.x) * ux + (me.z - c.z) * uz, -(me.x - c.x) * uz + (me.z - c.z) * ux, DT)) want = 0;
  if (want > 0 && stopLines(c.x, c.z, ux, uz).red < Infinity) want = 0;
  if (want > 0) want = Math.min(want, G.queueSpeed(all, c, ux, uz, DT));
  c.currentSpeed += (want - c.currentSpeed) * Math.min(1, DT * (want < c.currentSpeed ? 6.2 : 3.6));
  c.t += ((c.currentSpeed * DT) / l) * c.dir;
  if (c.t >= 1 && c.k < c.road.p.length - 2) [c.k, c.t] = [c.k + 1, 0];
  else if (c.t <= 0 && c.k > 0) [c.k, c.t] = [c.k - 1, 1];
  else if (c.t >= 1 || c.t <= 0) {
    const next = traffic.onward(c.road, c.dir, random());
    if (!next) return void Object.assign(c, { away: true, x: 1e6, z: 1e6 });
    place(c, next.road, next.segIdx, next.dir);
  }
  const [p, q] = [c.road.p[c.k], c.road.p[c.k + 1]];
  const m = Math.max(0.001, Math.hypot(q[0] - p[0], q[1] - p[1]));
  const [vx, vz] = [((q[0] - p[0]) / m) * c.dir, ((q[1] - p[1]) / m) * c.dir];
  const settle = Math.exp(-DT * (0.6 + c.currentSpeed * 0.16));
  c.shiftX *= settle;
  c.shiftZ *= settle;
  c.x = p[0] + (q[0] - p[0]) * c.t - vz * c.lane + c.shiftX;
  c.z = p[1] + (q[1] - p[1]) * c.t + vx * c.lane + c.shiftZ;
  c.heading += G.wrapAngle(G.headingOf(vx, vz) - c.heading) * (1 - Math.exp(-DT * (1.5 + c.currentSpeed * 0.7)));
};

function trip(from, to, trace = false) {
  // The same trip always meets the same lights and traffic
  seed = [...`${from.id}${to.id}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483647, 7);
  clock = random() * 16.4;
  const s = G.createEasyState();
  Object.assign(s, { x: from.x, z: from.z, heading: from.heading });
  const gps = new G.GpsGuide(network, roads, lots);
  if (!gps.start({ name: to.name, x: to.x, z: to.z }, s.x, s.z, s.heading)) return { ok: false, why: 'no way there' };
  const pilot = new G.Autopilot(gps, roads);
  const [cx, cz] = [(from.x + to.x) / 2, (from.z + to.z) / 2];
  const area = Math.hypot(from.x - to.x, from.z - to.z) / 2 + 500;
  const local = busy.filter((r) => r.p.some((p) => Math.hypot(p[0] - cx, p[1] - cz) < area));
  const cars = Array.from({ length: 60 }, (_, i) => {
    const r = local[Math.floor(random() * local.length)];
    const c = newCar(i);
    place(c, r, Math.floor(random() * (r.p.length - 1)), r.ow || random() < 0.5 ? 1 : -1, false);
    moveCar(c, { x: 1e6, z: 1e6 }, []);
    return c;
  }).filter((c) => Math.hypot(c.x - s.x, c.z - s.z) > 25);
  const world = { cars, people: [], stopLines };
  const goal = gps.route.points[gps.route.points.length - 1];
  const usesLot = gps.route.roads.includes(G.LOT);
  const r = { ok: false, usesLot, walls: 0, amongCars: 0, planned: gps.route.length, crashes: 0, redRun: 0, signRun: 0, off: 0, helped: 0, hard: 0, pull: 0, rerouted: 0, where: [] };
  let touching = -1;
  let lastV = 0;
  let said = '';
  const passed = new Map();
  for (let t = 0; t < 90 + r.planned / 3; t += DT) {
    clock += DT;
    r.time = t;
    const v = s.vx * Math.sin(s.heading) - s.vz * Math.cos(s.heading);
    const what = gps.update(DT, s.x, s.z, s.heading, Math.abs(v));
    if (what === 'rerouted') r.rerouted++;
    pilot.drive(DT, { x: s.x, z: s.z, heading: s.heading, speed: v }, world, false);
    if (trace && pilot.doing !== said) console.log(`${t.toFixed(1).padStart(6)} s  ${Math.round(s.x)},${Math.round(s.z)}  ${(v * MPH).toFixed(0)} mph  ${(said = pilot.doing)}`);
    if (pilot.parked) {
      r.ok = Math.hypot(s.x - goal[0], s.z - goal[1]) < 8;
      r.end = { x: s.x, z: s.z, heading: s.heading };
      r.why = 'parked elsewhere';
      return r;
    }
    if (pilot.hopeless) {
      r.helped++;
      r.where.push(`stuck at ${Math.round(s.x)},${Math.round(s.z)}`);
    }
    G.stepAutopilot(s, pilot.plan, DT);
    const [ox, oz] = [s.x, s.z];
    s.x += s.vx * DT;
    s.z += s.vz * DT;
    const now = s.vx * Math.sin(s.heading) - s.vz * Math.cos(s.heading);
    r.hard = Math.max(r.hard, (lastV - now) / DT);
    r.pull = Math.max(r.pull, Math.abs(s.yaw * now));
    lastV = now;
    const inLot = usesLot && Math.min(gps.along, gps.left) < 700 && gps.roadAt(gps.along) === G.LOT;
    if (!inLot && surface.edgeDistance(s.x, s.z) > 0.3) r.off += DT;
    if (usesLot) {
      // Like the game's: a circle around the car that walls push back
      if (closestTo('wall', s.x, s.z) < 1.45) {
        if (!r.atWall) r.where.push(`wall at ${Math.round(s.x)},${Math.round(s.z)}`);
        r.walls += r.atWall ? 0 : 1;
        r.atWall = true;
      } else r.atWall = false;
      if (closestTo('cars', s.x, s.z) < 0.6) {
        if (r.amongCars === 0) r.where.push(`parked cars at ${Math.round(s.x)},${Math.round(s.z)}`);
        r.amongCars += DT;
      }
    }
    // Did the nose go over a line?
    const [fx, fz] = [Math.sin(s.heading), -Math.cos(s.heading)];
    for (const e of near(s.x, s.z)) {
      if (e.ux * fx + e.uz * fz < 0.8 || Math.abs(-(e.x - s.x) * e.uz + (e.z - s.z) * e.ux) > 2.5) continue;
      const before = (e.x - ox) * e.ux + (e.z - oz) * e.uz - 2.4;
      const after = (e.x - s.x) * e.ux + (e.z - s.z) * e.uz - 2.4;
      if (!(before > 0 && after <= 0)) continue;
      // The second half of a divided street is part of the junction just waited at
      const sameJunction = e.kind === 'red' && Math.hypot(e.x - (r.lightX ?? 1e6), e.z - (r.lightZ ?? 1e6)) < 32 && t - r.lightT < 8;
      if (e.kind === 'red') Object.assign(r, { lightX: e.x, lightZ: e.z, lightT: t });
      if (e.kind === 'red' && redFor(e.phase) > 1.6 && !sameJunction) {
        r.redRun++;
        r.where.push(`red at ${Math.round(s.x)},${Math.round(s.z)}`);
      }
      if (e.kind === 'sign' && (passed.get(e) ?? 0) < t - 5 && now > 3.5) r.signRun++;
      passed.set(e, t);
    }
    let touch = false;
    for (const c of cars) {
      moveCar(c, s, cars);
      if (G.bump(c, s.x, s.z)) touch = true;
    }
    if (touch && t > touching) {
      r.crashes++;
      r.where.push(`touched a car at ${Math.round(s.x)},${Math.round(s.z)} doing ${(now * MPH).toFixed(0)} mph`);
    }
    if (touch) touching = t + 3;
  }
  r.why = `still ${G.sayDistance(gps.left)} to go`;
  return r;
}

const stops = REVERE_LANDMARKS;
// Shops with a parking lot, each driven to from a stop nearby and then away from again
const inLots = [];
for (const p of new G.GpsSearch().all()) {
  if (p.kind !== 'street' && lots.toDoor(p.x, p.z).length > 0) inLots.push({ ...p, id: `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}@${Math.round(p.x)},${Math.round(p.z)}` });
}
const only = process.argv.find((a) => a.startsWith('--trip='))?.slice(7);
if (only) {
  const [a, b] = only.split(':').map((id) => stops.find((l) => l.id === id) ?? inLots.find((l) => l.id.startsWith(id)));
  if (a.heading === undefined) Object.assign(a, trip(stops.find((l) => l.id === 'city-hall'), a).end);
  console.log(trip(a, b, true));
  process.exit();
}
const results = [];
for (let i = process.argv.includes('--lots') ? stops.length : 0; i < stops.length; i++) {
  for (let k = 1; k <= (process.argv.includes('--all') ? 7 : 3); k++) {
    const [a, b] = [stops[i], stops[(i + k * 4 + (k % 3)) % stops.length]];
    if (a !== b && Math.hypot(a.x - b.x, a.z - b.z) > 150) results.push({ a, b, ...trip(a, b) });
  }
}
const every = process.argv.includes('--all') ? 1 : 4;
for (let i = 0; i < inLots.length; i += every) {
  const shop = inLots[i];
  const others = stops.filter((l) => Math.hypot(l.x - shop.x, l.z - shop.z) > 350).sort((a, b) => Math.hypot(a.x - shop.x, a.z - shop.z) - Math.hypot(b.x - shop.x, b.z - shop.z));
  const there = trip(others[i % 4], shop);
  results.push({ a: others[i % 4], b: shop, ...there });
  if (!there.end) continue;
  const from = { ...shop, ...there.end };
  const to = i % 3 === 0 && inLots[i + 1] ? inLots[i + 1] : others[(i + 1) % 4];
  results.push({ a: from, b: to, ...trip(from, to) });
}
const sum = (f) => results.reduce((n, r) => n + (f(r) || 0), 0);
const miles = sum((r) => r.planned) / 1609.344;
const mid = (f) => results.map(f).sort((a, b) => a - b)[results.length >> 1];
const report = {
  'trips driven': results.length,
  'miles driven': Math.round(miles),
  'arrived %': +((results.filter((r) => r.ok).length / results.length) * 100).toFixed(1),
  'touched another car, per 100 miles': +((sum((r) => r.crashes) / miles) * 100).toFixed(1),
  'red lights run, per 100 miles': +((sum((r) => r.redRun) / miles) * 100).toFixed(1),
  'stop signs run, per 100 miles': +((sum((r) => r.signRun) / miles) * 100).toFixed(1),
  'had to be put back on the road': sum((r) => r.helped),
  'time off the pavement %': +((sum((r) => r.off) / sum((r) => r.time)) * 100).toFixed(2),
  'of these, to or from a parking lot': results.filter((r) => r.usesLot).length,
  'walls and fences touched there': sum((r) => r.walls),
  'seconds among parked cars, per trip there': +(sum((r) => r.amongCars) / Math.max(1, results.filter((r) => r.usesLot).length)).toFixed(2),
  'average mph with stops': Math.round((miles / sum((r) => r.time)) * 3600),
  'usual hardest braking g': +(mid((r) => r.hard) / 9.81).toFixed(2),
  'usual hardest cornering g': +(mid((r) => r.pull) / 9.81).toFixed(2),
};
console.table(report);
if (process.argv.includes('--list')) {
  for (const r of results) if (!r.ok || r.where?.length || r.rerouted) console.log(`${r.a.id}:${r.b.id}  ${r.ok ? 'arrived' : r.why}  new ways ${r.rerouted}  ${r.where?.slice(0, 4).join(' | ')}`);
}
const limits = [
  ['arrived %', (v) => v >= 99.5, 'at least 99.5'],
  ['touched another car, per 100 miles', (v) => v <= 4, 'at most 4'],
  ['red lights run, per 100 miles', (v) => v <= 2.5, 'at most 2.5'],
  ['stop signs run, per 100 miles', (v) => v <= 1, 'at most 1'],
  ['walls and fences touched there', (v) => v <= results.filter((r) => r.usesLot).length * 0.3, 'at most 3 in 10 of those trips'],
  ['seconds among parked cars, per trip there', (v) => v <= 0.8, 'at most 0.8'],
  ['time off the pavement %', (v) => v <= 1, 'at most 1'],
];
const failed = limits.filter(([k, ok]) => !ok(report[k]));
for (const [k, , want] of failed) console.error(`FAILED  ${k}: ${report[k]}, wanted ${want}`);
console.log(failed.length ? 'verify:autopilot FAILED' : 'verify:autopilot PASSED');
if (failed.length) process.exitCode = 1;
