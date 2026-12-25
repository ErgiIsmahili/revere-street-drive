/**
 * Plays Midnight Ride (src/game/rideShift.ts and what it uses) on the real streets, without a browser.
 *
 *   npm run verify:rides               add -- --list to see requests and what passengers say
 *
 * Four parts: the places and the lines, a few thousand requests, what a player earns by hand and on autopilot, and
 * everything that can come in between at every moment of a ride.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-rides-'));
const out = join(tmp, 'rides.mjs');
buildSync({
  stdin: {
    contents: ['game/rideRequests', 'game/rideShift', 'game/rideTalk', 'game/curbs', 'game/streetNetwork', 'game/gpsGuide', 'game/autopilot', 'game/easyDriving', 'game/trafficStreets', 'data/vehicles', 'data/money', 'data/rideStories', 'data/revereCity', 'data/water']
      .map((f) => `export * from './src/${f}';`)
      .join('\n'),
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

const { roads, meta, buildings } = G.REVERE_CITY;
const network = new G.StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);
const wayFinder = new G.GpsGuide(network, roads);
const streets = { street: (x, z) => network.nearest(x, z), trip: (a, b) => wayFinder.trip(a, b) };
let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const list = process.argv.includes('--list');
const report = {};
const problems = [];
const wrong = (what) => problems.push(what);
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const share = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
const START = { x: 120, z: 398, heading: 1.95 };

// ------------------------------------------------------------ places

const requests = new G.RideRequests(streets, () => [], random);
const hall = requests.stopAt({ name: 'City Hall', at: [-1477, 1297], street: 'Broadway', kind: 'work' });

/** Whether a wall stands where people wait. The game also looks for fences and parked cars there. */
const CELL = 60;
const walls = new Map();
for (const b of buildings) {
  const [x, z] = b.p[0];
  const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  (walls.get(key) ?? walls.set(key, []).get(key)).push(b.p);
}
const inWall = (x, z) => {
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const p of walls.get(`${Math.floor(x / CELL) + i},${Math.floor(z / CELL) + j}`) ?? []) {
        let inside = false;
        for (let a = 0, b = p.length - 1; a < p.length; b = a++) {
          if (p[a][1] > z !== p[b][1] > z && x < ((p[b][0] - p[a][0]) * (z - p[a][1])) / (p[b][1] - p[a][1]) + p[a][0]) inside = !inside;
        }
        if (inside) return true;
      }
    }
  }
  return false;
};

const halves = roads.map((r) => G.getEffectiveRoadWidth(r) / 2);
const [west, east, north, south] = [[0, -20], [0, 20], [1, -20], [1, 20]].map(([i, more]) => roads.map(({ p }) => Math[more < 0 ? 'min' : 'max'](...p.map((q) => q[i])) + more));
const toSegment = (x, z, [ax, az], [bx, bz]) => {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(x - ax - ex * t, z - az - ez * t);
};

/** Whoever waits stands beside this street and no other, whether they meet, run side by side or cross on a bridge. */
function tooClose(curb) {
  for (const heading of curb.oneWay ? [curb.heading] : [curb.heading, curb.heading + Math.PI]) {
    const { x, z } = G.curbSide(curb, heading);
    for (const [i, r] of roads.entries()) {
      if (i === curb.road || r.n === roads[curb.road].n || x < west[i] || x > east[i] || z < north[i] || z > south[i]) continue;
      const gap = r.p.reduce((least, b, k) => (k ? Math.min(least, toSegment(x, z, r.p[k - 1], b)) : least), Infinity) - halves[i];
      if (gap < 2.5) return `${gap.toFixed(1)} m from ${r.n || 'a ramp'}`;
    }
  }
  return null;
}

/** What is wrong with a stop, if anything. */
function trouble(stop) {
  const { curb } = stop;
  const road = roads[curb.road];
  const spot = network.nearest(stop.x, stop.z);
  if (!spot || spot.road !== curb.road || spot.away > 1) return 'the GPS would go to another street';
  if (!road.n || (road.ow && /Circle$/.test(road.n))) return 'on a ramp or a rotary';
  if (G.isWater(stop.x, stop.z) || G.onBridge(stop.x, stop.z)) return 'on a bridge or in the water';
  for (const heading of curb.oneWay ? [curb.heading] : [curb.heading, curb.heading + Math.PI]) {
    const side = G.curbSide(curb, heading);
    if (inWall(side.x, side.z)) return 'a building stands at the curb';
    // Beside the right-hand lane: to the right of a car that comes along
    if ((side.x - curb.x) * Math.cos(heading) + (side.z - curb.z) * Math.sin(heading) < 2) return 'not on the right side of the street';
    if (!streets.trip({ x: stop.x, z: stop.z, heading }, hall)) return 'no way back to City Hall';
  }
  if (!streets.trip(START, stop)) return 'no way there from Shawmut Street';
  return tooClose(curb);
}

for (const place of G.RIDE_PLACES) {
  const stop = requests.stopAt(place);
  if (!stop) wrong(`${place.name}: nowhere to pull over`);
  else {
    const bad = trouble(stop);
    if (bad) wrong(`${place.name}: ${bad}`);
    if (Math.hypot(stop.x - place.at[0], stop.z - place.at[1]) > 90) wrong(`${place.name}: the curb is too far from it`);
  }
}
const { from, food, show } = G.FIRST_RIDE;
for (const { name, x, z } of [from, food, show]) {
  const stop = requests.stopAt({ name, at: [x, z], kind: 'corner' });
  const bad = stop ? trouble(stop) : 'nowhere to pull over';
  if (bad || Math.hypot(stop.x - x, stop.z - z) > 2) wrong(`first ride, ${name}: ${bad ?? 'not at the curb it was written for'}`);
}
report['places to pick people up'] = G.RIDE_PLACES.length;

// Everywhere else in the city, since requests also come from ordinary addresses
let spots = 0;
for (const [i, { p }] of roads.entries()) {
  for (let k = i % 3; k < p.length; k += 3) {
    const curb = requests.curbs.near(p[k][0], p[k][1]);
    if (!curb) continue;
    spots++;
    const bad = tooClose(curb);
    if (bad) wrong(`${roads[curb.road].n} at ${Math.round(curb.x)}, ${Math.round(curb.z)}: ${bad}`);
  }
}
report['curbs looked at'] = spots;

// ------------------------------------------------------------ lines

const books = { HELLO: G.HELLO, ON_THE_WAY: G.ON_THE_WAY, GOODBYE: G.GOODBYE };
const lines = Object.entries(books).flatMap(([book, topics]) => Object.entries(topics).flatMap(([topic, said]) => said.map((line) => ({ book, topic, line }))));
const first = G.FIRST_RIDE;
const written = [first.hello, food.says, show.says, first.boost.touch, first.boost.keys, ...[...first.afterHello, ...first.afterFood].map(([, line]) => line)];
for (const line of [...lines.map((l) => l.line), ...written]) {
  if (line.length >= 60) wrong(`too long (${line.length}): ${line}`);
  if (/!|\b(drunk|kids?|child|beer|wasted)\b/i.test(line)) wrong(`not for a passenger: ${line}`);
}
const twice = lines.filter((l, i) => lines.findIndex((m) => m.line === l.line) !== i);
for (const l of twice) wrong(`said twice: ${l.line}`);
const names = new Set(G.RIDE_PLACES.map((p) => p.name));
const kinds = new Set(G.RIDE_PLACES.map((p) => p.kind));
kinds.add('home');
const known = new Set(['any', 'talk', 'group', 'day', 'golden', 'night', 'rain', 'mist', 'bump', 'drift', 'fast', 'slow', 'beach', 'autopilot', 'water', 'walk', 'great', 'fine', 'rough', 'late', 'motorcycle', 'supercar', 'suv', 'limo', 'van', ...G.VEHICLES.map((v) => v.name)]);
for (const { book, topic } of lines) {
  const about = /^(from|to|past) (.+)$/.exec(topic);
  const fits = !about ? known.has(topic) : about[1] === 'past' ? G.PASSING.some((p) => p.name === about[2]) : names.has(about[2]) || kinds.has(about[2]);
  if (!fits) wrong(`${book}: nobody ever gets to "${topic}"`);
}
for (const { name } of G.PASSING) if (!G.ON_THE_WAY[`past ${name}`]) wrong(`nothing to say when passing ${name}`);
report['lines passengers have'] = lines.length;

// ------------------------------------------------------------ requests

const away = [];
const length = [];
const tries = [];
const parties = {};
// Every kind of vehicle there is, and larger ones than that
const tested = [
  ...G.VEHICLES.filter((v, i, all) => v.fare > 0 && all.findIndex((w) => w.kind === v.kind && w.seats === v.seats) === i),
  { id: 'test van', kind: 'van', seats: 8, fare: 1.6 },
  { id: 'test limousine', kind: 'limo', seats: 10, fare: 2.2 },
];
for (const vehicle of tested) {
  const { id } = vehicle;
  const count = vehicle.price === 0 ? 900 : 160;
  const room = G.roomIn(vehicle);
  parties[id] = new Set();
  let car = START;
  for (let i = 0; i < count; i++) {
    // Mostly from where the last ride ended, now and then from anywhere in the city
    if (i % 12 === 11) {
      const [x, z] = roads[Math.floor(random() * roads.length)].p[0];
      const spot = network.nearest(x, z);
      car = { x: spot.x, z: spot.z, heading: random() * Math.PI * 2 };
    }
    let ride = null;
    let n = 0;
    while (!ride && n < 2000) ride = requests.find(car, vehicle, room, n++, 'ped_m1');
    if (!ride) {
      wrong(`nobody asks for a ride near ${Math.round(car.x)}, ${Math.round(car.z)}`);
      break;
    }
    tries.push(n);
    const [to] = ride.to;
    const what = `${ride.from.name} to ${to.name}`;
    for (const stop of [ride.from, to]) {
      const bad = i % 5 === 0 && trouble(stop);
      if (bad) wrong(`${stop.name}: ${bad}`);
    }
    if (ride.party.length < 1 || ride.party.length > room) wrong(`${what}: ${ride.party.length} people in a ${id}`);
    if (new Set(ride.party.map((p) => p.person)).size !== ride.party.length) wrong(`${what}: twins`);
    if (ride.party.some((p) => p.person === 'ped_m1')) wrong(`${what}: a passenger looks like the player`);
    const byRoad = streets.trip({ x: ride.from.x, z: ride.from.z, heading: G.lanePast(ride.from.curb, streets.trip(car, ride.from).to) }, to).length;
    if (Math.abs(byRoad - ride.length) > 1) wrong(`${what}: not the shortest way`);
    if (ride.fare !== Math.round((G.MONEY.ride.start + (G.MONEY.ride.perKm * byRoad) / 1000) * vehicle.fare)) wrong(`${what}: pays ${ride.fare}`);
    parties[id].add(ride.party.length);
    if (vehicle.price === 0) away.push(ride.away), length.push(ride.length);
    if (vehicle.kind === 'motorcycle' && ride.length > 2500) wrong(`${what}: ${Math.round(ride.length)} m on the back of a motorcycle`);
    if (list && i % 45 === 0) console.log(`${id}  ${ride.name} + ${ride.party.length - 1}  ${what}  ${Math.round(ride.away)} m away, ${(ride.length / 1000).toFixed(1)} km, $${ride.fare}`);
    car = { x: to.x, z: to.z, heading: to.curb.heading };
  }
  if (!parties[id].has(room)) wrong(`nobody fills up a ${id} with ${vehicle.seats} seats`);
}
if (requests.find(START, G.vehicleInfo('bicycle'), G.roomIn(G.vehicleInfo('bicycle')))) wrong('a bicycle got a passenger');
report['people who ride together'] = Object.entries(parties).map(([id, sizes]) => `${id} ${Math.min(...sizes)} to ${Math.max(...sizes)}`).join(', ');
report['usual pickup, meters away'] = Math.round(share(away, 0.5));
report['pickups within 650 m %'] = Math.round((away.filter((a) => a <= 650).length / away.length) * 100);
report['usual trip, km'] = +(share(length, 0.5) / 1000).toFixed(2);
report['usual and longest search, frames'] = `${share(tries, 0.5)}, ${Math.max(...tries)}`;

// ------------------------------------------------------------ a player

/**
 * Somebody with a car, a GPS and a shift. Subclasses say how the car moves. `now` is what the game would tell the
 * shift, and can be changed at any time.
 */
class Player {
  constructor({ auto = false, vehicle = 'camry', at = START } = {}) {
    this.auto = auto;
    this.car = { ...at, speed: 0 };
    this.guide = new G.GpsGuide(network, roads);
    this.t = 0;
    this.cash = 0;
    this.paid = [];
    this.said = [];
    this.notes = [];
    this.now = { on: 'car', off: 0, vehicle, friends: 0, autopilot: false, hands: false, engaged: false, drifting: false, wet: false, time: 'day', weather: 'clear' };
    this.requests = new G.RideRequests(streets, () => [], random, requests.curbs);
    this.shift = new G.RideShift(
      {
        go: (place, autopilot) => {
          if (!this.guide.start(place, this.car.x, this.car.z, this.car.heading)) return false;
          this.now.autopilot = autopilot;
          this.setOff();
          return true;
        },
        stopGoing: (place) => this.guide.place === place && this.stop(),
        blocked: () => false,
        seats: (people) => {
          const left = G.vehicleInfo(this.now.vehicle).seats - 1 - this.now.friends;
          this.kept = Math.max(0, Math.min(people, left));
          return Array.from({ length: this.kept }, (_, i) => ({ seat: i + 1, back: i ? 0.85 : -0.05, side: 1.3 }));
        },
        player: () => 'hooper',
        earn: (fare, tip, gift) => {
          this.cash += fare + tip;
          this.paid.push({ fare, tip, gift, at: this.t });
        },
        sound: () => {},
        note: (text) => this.notes.push(text),
      },
      this.requests,
      new G.RideTalk(random),
      random
    );
  }

  setOff() {}

  stop() {
    this.guide.stop();
    this.now.autopilot = false;
  }

  /** The GPS has brought the car to its place. */
  arrive() {
    const { place } = this.guide;
    this.stop();
    this.shift.reached(place);
  }

  step(dt) {
    this.t += dt;
    this.drive(dt);
    // Somebody who lets the car drive presses the button once
    if (this.auto && this.guide.place && this.now.on === 'car') this.now.autopilot = true;
    this.shift.update(dt, { ...this.now, ...this.car, gps: this.guide.place });
    const { line } = this.shift;
    if (line && line !== this.said[this.said.length - 1]) this.said.push(line);
  }

  run(seconds, until = () => false, dt = 1 / 15) {
    for (const end = this.t + seconds; this.t < end; ) {
      this.step(dt);
      if (until()) return true;
    }
    return false;
  }
}

// ------------------------------------------------------------ earnings, with the real handling of the car

/** Lights where bigger streets meet and stop signs where a side street comes out, as in verify-autopilot.mjs. */
const lineCells = new Map();
const cellAt = (x, z) => `${Math.floor(x / 64)},${Math.floor(z / 64)}`;
{
  const joined = G.joinStreets(roads);
  const meets = new Map();
  joined.forEach((r, i) => r.p.forEach((p, k) => {
    const key = `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
    (meets.get(key) ?? meets.set(key, []).get(key)).push([i, k]);
  }));
  for (const here of meets.values()) {
    const ids = [...new Set(here.map(([i]) => i))];
    const called = new Set(ids.map((i) => joined[i].n));
    if (ids.length < 2 || called.size < 2 || [...called].some((n) => !n || /Circle$/.test(n))) continue;
    const [big, second] = ids.map((i) => joined[i].t).sort();
    for (const [i, k] of here) {
      const r = joined[i];
      for (const d of [1, -1]) {
        const before = r.p[k - d];
        if (!before || (r.ow && d < 0)) continue;
        const [x, z] = r.p[k];
        const l = Math.hypot(x - before[0], z - before[1]);
        const kind = second <= 1 ? 'red' : r.t === 2 && big < 2 ? 'sign' : null;
        if (l < 14 || !kind) continue;
        const [ux, uz] = [(x - before[0]) / l, (z - before[1]) / l];
        const lane = r.ow ? 0 : G.guideLane(r);
        const line = { x: x - ux * 11 - uz * lane, z: z - uz * 11 + ux * lane, ux, uz, kind, phase: Math.abs(ux) > Math.abs(uz) ? 0 : 8.2 };
        const key = cellAt(line.x, line.z);
        (lineCells.get(key) ?? lineCells.set(key, []).get(key)).push(line);
      }
    }
  }
}
const found = { red: Infinity, sign: Infinity };
let clock = 0;
const stopLines = (x, z, ux, uz) => {
  found.red = found.sign = Infinity;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const e of lineCells.get(`${Math.floor(x / 64) + i},${Math.floor(z / 64) + j}`) ?? []) {
        const ahead = (e.x - x) * ux + (e.z - z) * uz;
        if (ahead < 1.5 || ahead > 16 || Math.abs(-(e.x - x) * uz + (e.z - z) * ux) > 5.4 || e.ux * ux + e.uz * uz < 0.62) continue;
        if (e.kind === 'sign' || (clock + e.phase) % 16.4 > 6) found[e.kind] = Math.min(found[e.kind], ahead);
      }
    }
  }
  return found;
};
const noLines = () => {
  found.red = found.sign = Infinity;
  return found;
};

/**
 * Drives the way the game moves the car. A good driver is taken to be the autopilot in a hurry: about 55 mph on
 * main streets, slowing for bends, and not one to wait for a light.
 */
class RealPlayer extends Player {
  constructor(options) {
    super(options);
    this.state = Object.assign(G.createEasyState(), START);
  }

  setOff() {
    this.pilot ??= new G.Autopilot(this.guide, roads);
    this.pilot.parked = false;
  }

  drive(dt) {
    clock += dt;
    const s = this.state;
    const speed = s.vx * Math.sin(s.heading) - s.vz * Math.cos(s.heading);
    this.now.hands = !this.auto;
    if (this.guide.place) {
      const what = this.guide.update(dt, s.x, s.z, s.heading, Math.abs(speed));
      this.pilot.drive(dt, { x: s.x, z: s.z, heading: s.heading, speed }, { cars: [], people: [], stopLines: this.auto ? stopLines : noLines }, !this.auto);
      G.stepAutopilot(s, this.pilot.plan, dt);
      if (this.auto ? this.pilot.parked : what === 'arrived') this.arrive();
    } else {
      // Brakes
      const most = Math.min(Math.abs(speed), 9 * dt) * Math.sign(speed);
      s.vx -= Math.sin(s.heading) * most;
      s.vz += Math.cos(s.heading) * most;
    }
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    Object.assign(this.car, { x: s.x, z: s.z, heading: s.heading, speed: s.vx * Math.sin(s.heading) - s.vz * Math.cos(s.heading) });
  }
}

function shiftOf(auto, minutes) {
  const player = new RealPlayer({ auto });
  player.shift.keepGoing = true;
  player.shift.goOnline();
  const took = [];
  let accepted = 0;
  let stage = '';
  player.run(minutes * 60, () => {
    if (player.shift.stage !== stage) {
      if (player.shift.stage === 'pickup') accepted = player.t;
      if (stage === 'riding') took.push(player.t - accepted);
      stage = player.shift.stage;
    }
    return false;
  }, 1 / 30);
  return { player, perMinute: player.cash / minutes, took };
}
const byHand = shiftOf(false, 75);
const alone = shiftOf(true, 75);
report['earned a minute, driving well'] = `$${Math.round(byHand.perMinute)}`;
report['earned a minute, autopilot'] = `$${Math.round(alone.perMinute)}`;
const minutes = (took, p) => (share(took, p) / 60).toFixed(1);
report['a ride takes, minutes'] = [[byHand, 'by hand'], [alone, 'on autopilot']].map(([{ took }, how]) => `${minutes(took, 0.5)} ${how} (nine in ten under ${minutes(took, 0.9)})`).join(', ');
if (byHand.perMinute < 125 || byHand.perMinute > 180) wrong(`driving well earns $${Math.round(byHand.perMinute)} a minute, wanted about $150`);
if (alone.perMinute > 97 || alone.perMinute < 50) wrong(`the autopilot earns $${Math.round(alone.perMinute)} a minute, wanted well under $100`);
for (const { took } of [byHand, alone]) {
  if (share(took, 0.1) < 60 || share(took, 0.5) < 90 || share(took, 0.9) > 240) wrong(`rides take ${took.map((s) => Math.round(s)).join(', ')} s, wanted 1.5 to 3.5 minutes`);
}
if (alone.player.paid.some((p) => p.tip > 0)) wrong('a tip for the autopilot');
if (byHand.player.paid.some((p) => p.tip > p.fare * G.MONEY.ride.tip + 1)) wrong('a tip above the most there is');
if (byHand.player.paid.filter((p) => p.tip > p.fare * 0.25).length < byHand.player.paid.length * 0.7) wrong('driving well hardly gets a tip');
if (list) for (const line of byHand.player.said) console.log(`“${line}”`);

// ------------------------------------------------------------ everything that can come in between

/** Moves along the GPS line at a steady pace and stops at its end: enough for the rules, and quick. */
class Glider extends Player {
  drive(dt) {
    const { car, guide } = this;
    if (!guide.place || this.stuck || this.now.on !== 'car') {
      car.speed = this.stuck || this.now.on !== 'car' ? 0 : Math.max(0, car.speed - 20 * dt);
      return;
    }
    // Slowing down for the stop, as brakes would
    car.speed = Math.min(16, car.speed + 6 * dt, Math.sqrt(2 * 8 * Math.max(0.05, guide.left - 2)));
    guide.along = Math.min(guide.route.length, guide.along + car.speed * dt);
    const at = guide.laneAhead(0.1);
    if (at) Object.assign(car, at);
    if (guide.left < 3) this.arrive();
  }
}

const REQUEST = { online: (p) => p.shift.goOnline(), until: (stage) => (p) => p.run(60, () => p.shift.stage === stage) };
/** The moments of a ride. Each brings a new player there. */
const MOMENTS = {
  'looking for riders': () => {},
  'a request on screen': REQUEST.until('offer'),
  'on the way to them': (p) => accept(p) && p.run(3),
  'almost there': (p) => accept(p) && p.run(400, () => apart(p.car, p.shift.ride.from) < 40),
  'people walking to the car': (p) => accept(p) && p.run(400, () => p.shift.party.people.some((q) => q.state === 'coming')),
  'some in, some out': (p) => accept(p) && p.run(400, () => p.shift.aboard),
  'just set off': (p) => accept(p) && p.run(400, () => p.shift.stage === 'riding'),
  'halfway there': (p) => accept(p) && p.run(400, () => p.shift.stage === 'riding' && p.guide.left < p.shift.ride.length / 2 && p.guide.left > 0),
  'pulling over': (p) => accept(p) && p.run(600, () => p.shift.stage === 'riding' && apart(p.car, p.shift.ride.to[0]) < 30),
  'people getting out': (p) => accept(p) && p.run(600, () => p.paid.length > 0),
};
const accept = (p) => {
  REQUEST.until('offer')(p);
  p.shift.accept();
  return p.shift.stage === 'pickup';
};
const elsewhere = (p) => {
  p.shift.jumped();
  Object.assign(p.car, { x: -1509, z: 1276, heading: 0.6, speed: 0 });
  if (p.guide.place) p.guide.again(p.car.x, p.car.z, p.car.heading);
};
/** What can happen. `after` puts things right again. `keeps` says the ride goes on. */
const EVENTS = {
  'gets on a bicycle': { do: (p) => (p.now.vehicle = 'bicycle'), after: (p) => (p.now.vehicle = 'camry') },
  'gets into a two-seater': { do: (p) => (p.now.vehicle = 'porsche911'), after: (p) => (p.now.vehicle = 'camry') },
  'gets into another five-seater': { do: (p) => (p.now.vehicle = 'cruiser'), keeps: true },
  'walks off': { do: (p) => Object.assign(p.now, { on: 'foot', off: 300 }), after: (p) => Object.assign(p.now, { on: 'car', off: 0 }) },
  'stands around outside': { do: (p) => (Object.assign(p.now, { on: 'foot', off: 5 }), p.run(90)), after: (p) => Object.assign(p.now, { on: 'car', off: 0 }) },
  'steps out for a moment': { do: (p) => (Object.assign(p.now, { on: 'foot', off: 4 }), p.run(8)), after: (p) => Object.assign(p.now, { on: 'car', off: 0 }), keeps: true },
  'takes the train': { do: (p) => (Object.assign(p.now, { on: 'train', off: 800 }), p.run(60)), after: (p) => Object.assign(p.now, { on: 'car', off: 0 }) },
  'jumps across the city': { do: elsewhere },
  'starts the race': { do: (p) => ((p.now.engaged = true), p.stop(), elsewhere(p), p.run(60)), after: (p) => (p.now.engaged = false) },
  'goes offline': { do: (p) => p.shift.goOffline(), keeps: true },
  'gives the ride up': { do: (p) => p.shift.giveUp() },
  'gets stuck': { do: (p) => ((p.stuck = true), p.run(70)), after: (p) => (p.stuck = false), keeps: true },
  'drives into the water': { do: (p) => ((p.now.wet = true), (p.stuck = true), p.run(20)), after: (p) => ((p.now.wet = false), (p.stuck = false)), keeps: true },
  'is put back on the road': { do: (p) => (p.car.speed = 0), keeps: true },
  'ends the GPS route': { do: (p) => p.guide.place && p.stop(), after: (p) => p.shift.next && p.guide.start(p.shift.next, p.car.x, p.car.z, p.car.heading), keeps: true },
  'sets the GPS to somewhere else': { do: (p) => (p.guide.start({ name: 'Elsewhere', x: 394, z: 2477 }, p.car.x, p.car.z, p.car.heading), p.run(10)), after: (p) => p.shift.next && p.guide.start(p.shift.next, p.car.x, p.car.z, p.car.heading), keeps: true },
  // Friends only get seats that passengers do not have
  'takes a friend along': { do: (p) => (p.now.friends = 1), after: (p) => (p.now.friends = 0), keeps: true },
  'fills up with friends': { do: (p) => (p.now.friends = 4 - (p.kept ?? 0)), after: (p) => (p.now.friends = 0), keeps: true },
  'lets the autopilot drive': { do: (p) => (p.auto = true), keeps: true },
};

let played = 0;
for (const [moment, getThere] of Object.entries(MOMENTS)) {
  for (const [event, { do: happen, after, keeps }] of Object.entries(EVENTS)) {
    played++;
    const what = `${event}, ${moment}`;
    const p = new Glider();
    // Always three people: groups have more that can go wrong
    p.requests.find = ((find) => (...a) => {
      const ride = find(...a);
      if (ride && p.now.vehicle === 'camry' && p.now.friends === 0) ride.party = [{ person: 'ped_m3' }, { person: 'ped_m2' }, { person: 'ped_f8' }];
      return ride;
    })(p.requests.find.bind(p.requests));
    REQUEST.online(p);
    getThere(p);
    const before = p.shift.stage;
    const paidBefore = p.paid.length;
    try {
      happen(p);
      p.run(2);
      if (p.shift.busy !== (p.shift.next !== null)) wrong(`${what}: does not know where to go`);
      if (p.shift.aboard && p.shift.stage !== 'riding' && p.shift.stage !== 'pickup') wrong(`${what}: somebody is still in the car`);
      after?.(p);
      const going = p.shift.busy;
      if (keeps && (before === 'pickup' || before === 'riding') && !going && p.paid.length === paidBefore) wrong(`${what}: lost the ride (${p.notes.at(-1) ?? 'without a word'})`);
      if (!keeps && before === 'riding' && going) wrong(`${what}: the passengers did not mind`);
      if (!going && p.paid.length > paidBefore && !keeps) wrong(`${what}: paid for nothing`);
      // However it went, the next ride has to work from here
      if (event === 'goes offline') {
        p.run(400, () => p.shift.stage === 'offline');
        if (p.shift.stage !== 'offline') wrong(`${what}: still online`);
        p.shift.goOnline();
      }
      const paid = p.paid.length;
      p.shift.keepGoing = true;
      if (!p.run(900, () => p.paid.length > paid)) wrong(`${what}: stuck in "${p.shift.stage}" afterwards`);
      if (p.paid.some((x) => !(x.fare > 0) || x.tip < 0)) wrong(`${what}: a strange sum`);
      p.run(60);
      if (p.shift.leaving && !p.shift.busy) wrong(`${what}: people never went home`);
    } catch (error) {
      wrong(`${what}: ${error.stack}`);
    }
  }
}
report['interruptions played'] = played;

// Nobody answers: the player goes offline by themselves
{
  const p = new Glider();
  p.shift.goOnline();
  p.run(400);
  if (p.shift.stage !== 'offline' || p.notes.length !== 1) wrong('requests keep coming though nobody answers');
}

// Crashes and dawdling cost the tip, and passengers say so
{
  const tips = {};
  for (const how of ['well', 'with a crash', 'with four crashes', 'slowly']) {
    const p = new Glider();
    p.shift.goOnline();
    accept(p);
    p.run(400, () => p.shift.stage === 'riding');
    for (let i = 0; i < (how === 'with a crash' ? 1 : how === 'with four crashes' ? 4 : 0); i++) {
      p.run(3);
      p.stuck = true;
      p.run(0.2);
      p.stuck = false;
    }
    if (how === 'slowly') (p.stuck = true), p.run(600), (p.stuck = false);
    p.run(600, () => p.paid.length > 0);
    const [{ fare, tip }] = p.paid;
    tips[how] = Math.round((tip / fare) * 100);
    const mood = { well: 'great', 'with a crash': 'fine', 'with four crashes': 'rough', slowly: 'late' }[how];
    const goodbyes = Object.entries(G.GOODBYE).filter(([, said]) => said.includes(p.shift.receipt.goodbye)).map(([topic]) => topic);
    if (mood !== goodbyes[0] && ['great', 'fine', 'rough', 'late', 'autopilot'].includes(goodbyes[0])) wrong(`driven ${how}: “${p.shift.receipt.goodbye}”`);
  }
  report['tip, % of the fare'] = Object.entries(tips).map(([how, tip]) => `${tip} ${how}`).join(', ');
  if (tips.well !== 30 || tips['with a crash'] >= 30 || tips['with a crash'] < 10 || tips['with four crashes'] > 0 || tips.slowly > 0) wrong('tips do not go by how the car was driven');
}

// The first ride: no hurry, no way to lose it but giving it up
{
  const ride = (p) => p.requests.written({ ...p.car }, first.rider, [from, food, { ...show, goes: [{ x: 326.8, z: 1362.4 }, { x: 332, z: 1362.4, top: 3 }] }]);
  const begin = (p, steps) => {
    p.run(0.1);
    return p.shift.guide(ride(p), { hello: first.hello, goodbye: show.says, pays: G.MONEY.tutorial, hear: (s) => steps.push(s) });
  };
  const p = new Glider();
  const steps = [];
  if (!begin(p, steps)) wrong('the first ride does not start');
  p.run(120);
  if (p.shift.stage !== 'offer') wrong('the first request does not wait for an answer');
  p.shift.accept();
  Object.assign(p.now, { on: 'train', off: 900 });
  p.run(300);
  Object.assign(p.now, { on: 'car', off: 0 });
  elsewhere(p);
  p.run(600, () => p.shift.stage === 'riding');
  Object.assign(p.now, { on: 'foot', off: 200 });
  p.run(200);
  Object.assign(p.now, { on: 'car', off: 0 });
  p.stop();
  p.run(900, () => p.paid.length > 0);
  if (steps.join() !== 'accepted,aboard,0,paid') wrong(`the first ride went ${steps.join()}`);
  if (p.paid[0]?.fare !== G.MONEY.tutorial || p.paid[0]?.tip !== 0 || !p.paid[0]?.gift) wrong('the first ride pays something else');
  if (!p.shift.online) wrong('offline after the first ride');
  p.run(20);
  const ruby = p.shift.leaving?.people[0];
  if (!ruby || ruby.climbed < 1) wrong('the singer is not on the stage');

  for (const [moment, until] of [['before the answer', () => true], ['on the way', () => p2.shift.stage === 'pickup'], ['aboard', () => p2.shift.stage === 'riding']]) {
    var p2 = new Glider();
    const heard = [];
    begin(p2, heard);
    if (moment !== 'before the answer') p2.shift.accept();
    p2.run(600, until);
    p2.shift.giveUp();
    p2.run(5);
    if (heard.at(-1) !== 'over' || p2.shift.stage !== 'offline' || p2.shift.aboard || p2.cash > 0) wrong(`skipping the first ride ${moment} leaves it ${p2.shift.stage}`);
  }
}

// Left alone for hours
{
  const p = new Glider({ auto: true });
  p.shift.keepGoing = true;
  p.shift.goOnline();
  let last = 0;
  let longest = 0;
  p.run(4 * 3600, () => {
    if (p.paid.length !== last) last = p.paid.length;
    longest = Math.max(longest, p.t - (p.paid.at(-1)?.at ?? 0));
    return false;
  });
  report['rides in four hours left alone'] = p.paid.length;
  if (longest > 900 || p.paid.length < 60) wrong(`left alone, the car did not get paid for ${Math.round(longest / 60)} minutes`);
  const heard = p.said.slice(-60);
  if (new Set(heard).size < heard.length * 0.9) wrong('passengers repeat themselves');
}

console.table(report);
for (const p of problems.slice(0, 40)) console.error(`FAILED  ${p}`);
if (problems.length > 40) console.error(`... and ${problems.length - 40} more`);
console.log(problems.length ? 'verify:rides FAILED' : 'verify:rides PASSED');
if (problems.length) process.exitCode = 1;
