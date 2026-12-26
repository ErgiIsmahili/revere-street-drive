/**
 * Lets the autopilot (src/game/autopilot.ts) drive whole trips among traffic, lights and stop signs, without a browser.
 *
 *   npm run verify:autopilot           add -- --list for the trips with something wrong, --all for more trips, --lots for only those with a parking lot
 *
 * A third of the trips are driven again with the gas held, when it is in a hurry and passes people: --hurried for all of
 * them, --calm for none. --trip=from:to shows one trip step by step, with --hurry for that one in a hurry.
 *
 * Traffic, lights and signs are the game's own.
 */
import { lightsAndSigns, loadGame } from './traffic-map.mjs';

const G = await loadGame(`export * from './src/game/autopilot'; export * from './src/game/easyDriving'; export * from './src/game/streetNetwork'; export * from './src/game/gpsGuide'; export * from './src/game/trafficStreets'; export * from './src/game/lotPaths'; export * from './src/game/lotData'; export * from './src/game/gpsSearch'; export { COURT_STOPS, courtSolids } from './src/data/courts'; export * from './src/game/trafficPlan'; export * from './src/game/trafficFlow'; export { getHeightNear, getTerrainHeight } from './src/data/elevation';`);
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
const plan = new G.TrafficPlan(roads);
const signals = lightsAndSigns(G);
const CELL = 64;
const lines = new Map();
const cell = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
for (const line of signals.lines) (lines.get(cell(line.x, line.z)) ?? lines.set(cell(line.x, line.z), []).get(cell(line.x, line.z))).push(line);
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
for (const f of G.courtSolids()) spread('wall', f);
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
/** Seconds this light has had to be stopped for; 0 = green. */
const redFor = (phase) => Math.max(0, G.sinceGreen(clock, phase) - G.LIGHTS.green);
const near = function* (x, z) {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) yield* lines.get(`${Math.floor(x / CELL) + i},${Math.floor(z / CELL) + j}`) ?? [];
};
/** Only cars this close to the player matter here (m). */
const REACH = 170;
/** In a hurry it looks further ahead. */
const FAR = 290;

function trip(from, to, trace = false, hurry = false) {
  // The same trip always meets the same lights and traffic
  seed = [...`${from.id}${to.id}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483647, 7);
  clock = Math.floor(random() * 3000);
  const s = G.createEasyState();
  Object.assign(s, { x: from.x, z: from.z, heading: from.heading });
  const gps = new G.GpsGuide(network, roads, lots);
  if (!gps.start({ name: to.name, x: to.x, z: to.z }, s.x, s.z, s.heading)) return { ok: false, why: 'no way there' };
  const pilot = new G.Autopilot(gps, roads);
  const flow = new G.TrafficFlow(plan, 70);
  flow.setReach(hurry ? FAR : REACH);
  const { cars } = flow;
  const me = { x: s.x, y: G.getTerrainHeight(s.x, s.z), z: s.z, heading: s.heading, speed: 0, long: 2.3, wide: 0.95 };
  const world = { cars, people: [], stopLines: signals.stopLines, get sight() { return flow.sight; } };
  const goal = gps.route.points[gps.route.points.length - 1];
  const usesLot = gps.route.roads.includes(G.LOT);
  const r = { ok: false, usesLot, walls: 0, amongCars: 0, planned: gps.route.length, crashes: 0, redRun: 0, signRun: 0, off: 0, helped: 0, hard: 0, pull: 0, rerouted: 0, passed: 0, wrongSide: 0, top: 0, where: [] };
  const ahead = new Map();
  let touching = -1;
  let lastV = 0;
  let said = '';
  const passed = new Map();
  for (let t = 0; t < 90 + r.planned / 3; t += DT) {
    clock += DT;
    r.time = t;
    const v = s.vx * Math.sin(s.heading) - s.vz * Math.cos(s.heading);
    signals.update(clock);
    const what = gps.update(DT, s.x, s.z, s.heading, Math.abs(v));
    if (what === 'rerouted') r.rerouted++;
    pilot.drive(DT, { x: s.x, z: s.z, heading: s.heading, speed: v }, world, hurry);
    r.top = Math.max(r.top, v);
    if (pilot.passing.over) r.wrongSide += DT;
    if (trace && pilot.doing !== said) console.log(`${t.toFixed(1).padStart(6)} s  ${Math.round(s.x)},${Math.round(s.z)}  ${(v * MPH).toFixed(0)} mph  ${(said = pilot.doing)}${pilot.passing.over ? ' (oncoming lane)' : ''}  lane ${pilot.passing.target.toFixed(1)}`);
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
      if (e.dirX * fx + e.dirZ * fz < 0.8 || Math.abs(-(e.x - s.x) * e.dirZ + (e.z - s.z) * e.dirX) > 2.5) continue;
      const before = (e.x - ox) * e.dirX + (e.z - oz) * e.dirZ - 2.4;
      const after = (e.x - s.x) * e.dirX + (e.z - s.z) * e.dirZ - 2.4;
      if (!(before > 0 && after <= 0)) continue;
      // The second half of a divided street is part of the junction just waited at
      const sameJunction = e.kind === 'signal' && Math.hypot(e.x - (r.lightX ?? 1e6), e.z - (r.lightZ ?? 1e6)) < 32 && t - r.lightT < 8;
      if (e.kind === 'signal') Object.assign(r, { lightX: e.x, lightZ: e.z, lightT: t });
      if (e.kind === 'signal' && redFor(e.phase) > 1.6 && !sameJunction) {
        r.redRun++;
        r.where.push(`red at ${Math.round(s.x)},${Math.round(s.z)}`);
      }
      if (e.kind === 'stop_sign' && (passed.get(e) ?? 0) < t - 5 && now > 3.5) r.signRun++;
      passed.set(e, t);
    }
    Object.assign(me, { x: s.x, y: G.getHeightNear(s.x, s.z, me.y), z: s.z, heading: s.heading, speed: now });
    flow.update(DT, clock, s.x, s.z, [me]);
    // Cars going our way that were in front and are now behind us
    for (const c of cars) {
      const [dx, dz] = [c.x - s.x, c.z - s.z];
      const [along, across] = [dx * fx + dz * fz, Math.abs(dz * fx - dx * fz)];
      if (Math.sin(c.heading) * fx - Math.cos(c.heading) * fz < 0.8 || across > 9 || Math.abs(along) > 40 || c.currentSpeed < 1) ahead.delete(c);
      else if (along > 5) ahead.set(c, true);
      else if (along < -5 && ahead.delete(c)) r.passed++;
    }
    let touch = false;
    for (const c of cars) {
      const push = Math.abs(c.y - me.y) > 3 ? null : G.bump(c, s.x, s.z);
      if (!push) continue;
      flow.hit(c);
      // As in main.ts
      s.x += push.x * 0.65;
      s.z += push.z * 0.65;
      s.vx *= 0.65;
      s.vz *= 0.65;
      touch = true;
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
// And the courts where the car waits in one, all of them
const courts = Object.entries(G.COURT_STOPS).flatMap(([id, [x, z]]) => (lots.toDoor(x, z).length > 0 ? [{ id, name: id, x, z }] : []));
const only = process.argv.find((a) => a.startsWith('--trip='))?.slice(7);
if (only) {
  const [a, b] = only.split(':').map((id) => stops.find((l) => l.id === id) ?? [...courts, ...inLots].find((l) => l.id.startsWith(id)));
  if (a.heading === undefined) Object.assign(a, trip(stops.find((l) => l.id === 'city-hall'), a).end);
  console.log(trip(a, b, true, process.argv.includes('--hurry')));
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
const waits = [...inLots, ...courts];
for (const [i, shop] of waits.entries()) {
  if (i < inLots.length && i % every !== 0) continue;
  const others = stops.filter((l) => Math.hypot(l.x - shop.x, l.z - shop.z) > 350).sort((a, b) => Math.hypot(a.x - shop.x, a.z - shop.z) - Math.hypot(b.x - shop.x, b.z - shop.z));
  const there = trip(others[i % 4], shop);
  results.push({ a: others[i % 4], b: shop, ...there });
  if (!there.end) continue;
  const from = { ...shop, ...there.end };
  const to = i % 3 === 0 && waits[i + 1] ? waits[i + 1] : others[(i + 1) % 4];
  results.push({ a: from, b: to, ...trip(from, to) });
}
// The same with the gas held: in a hurry. A third of them unless --hurried or --all asks for more
const third = process.argv.includes('--all') || process.argv.includes('--hurried') ? 1 : 3;
const hurried = process.argv.includes('--calm') ? [] : results.filter((r, i) => r.ok && i % third === 0).map((r) => ({ a: r.a, b: r.b, calm: r.time, ...trip(r.a, r.b, false, true) }));
const sumOf = (list, f) => list.reduce((n, r) => n + (f(r) || 0), 0);
const sum = (f) => sumOf(results, f);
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
const fast = {};
if (hurried.length) {
  const far = sumOf(hurried, (r) => r.planned) / 1609.344;
  const per = (f) => +((sumOf(hurried, f) / far) * 100).toFixed(1);
  Object.assign(fast, {
    'arrived %': +((hurried.filter((r) => r.ok).length / hurried.length) * 100).toFixed(1),
    'time saved %': +((1 - sumOf(hurried, (r) => r.time) / sumOf(hurried, (r) => r.calm)) * 100).toFixed(1),
    'average mph with stops': Math.round((far / sumOf(hurried, (r) => r.time)) * 3600),
    'usual top mph': Math.round(hurried.map((r) => r.top).sort((a, b) => a - b)[hurried.length >> 1] * MPH),
    'cars passed, per 100 miles': per((r) => r.passed),
    'cars passed without a hurry, per 100 miles': +((sum((r) => r.passed) / miles) * 100).toFixed(1),
    'seconds in the oncoming lane, per 100 miles': per((r) => r.wrongSide),
    'touched another car, per 100 miles': per((r) => r.crashes),
    'red lights run, per 100 miles': per((r) => r.redRun),
    'had to be put back on the road': sumOf(hurried, (r) => r.helped),
    'time off the pavement %': +((sumOf(hurried, (r) => r.off) / sumOf(hurried, (r) => r.time)) * 100).toFixed(2),
    'walls and fences touched by lots': sumOf(hurried, (r) => r.walls),
  });
  console.log('With the gas held:');
  console.table(fast);
}
if (process.argv.includes('--list')) {
  for (const [r, how] of [...results.map((r) => [r, '']), ...hurried.map((r) => [r, 'hurry  '])]) if (!r.ok || r.where?.length || r.rerouted) console.log(`${how}${r.a.id}:${r.b.id}  ${r.ok ? 'arrived' : r.why}  new ways ${r.rerouted}  ${r.where?.slice(0, 4).join(' | ')}`);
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
const inAHurry = [
  ['arrived %', (v) => v >= 97, 'at least 97'],
  ['time saved %', (v) => v >= 10, 'at least 10'],
  ['cars passed, per 100 miles', (v) => v >= 1.6 * fast['cars passed without a hurry, per 100 miles'], 'well more than without a hurry'],
  ['touched another car, per 100 miles', (v) => v <= 13, 'at most 13'],
  ['red lights run, per 100 miles', (v) => v <= 4, 'at most 4'],
  ['time off the pavement %', (v) => v <= 1, 'at most 1'],
];
for (const [k, ok, want] of hurried.length ? inAHurry : []) {
  if (ok(fast[k])) continue;
  failed.push(k);
  console.error(`FAILED  in a hurry, ${k}: ${fast[k]}, wanted ${want}`);
}
console.log(failed.length ? 'verify:autopilot FAILED' : 'verify:autopilot PASSED');
if (failed.length) process.exitCode = 1;
