/**
 * Checks the race courses (src/data/raceCourses.ts) on the streets as the game builds them, and drives every one of them
 * from the grid to the finish with the player's car, without a browser.
 *
 *   npm run verify:races               takes about a minute; add -- --list for where each course is tightest, --only=id for one course
 *
 * Fails if a line leaves the pavement, goes against a one-way street or comes too close to anything a car can hit, if a
 * gate stands in a lane or can be driven around, if somebody on the grid would not have room, or if a course cannot be
 * driven: by hand, with the gas held and the wheel touched only where the car would leave the course, and exactly along the line.
 * The times these drives take also have to fit the medals (src/data/raceMedals.ts).
 */
import { buildCity, loadGame } from './city-world.mjs';
import { GATE, GRID, Ground, Line, Shortcuts, offStraight, turnsOf, wayThrough } from './race-rules.mjs';

const G = await loadGame(`
  export { RACE_COURSES } from './src/data/raceCourses';
  export * from './src/data/raceMedals';
  export * from './src/game/gpsGuide';
  export { CarController } from './src/game/carController';
  export { NPC_CAR_FLEET } from './src/game/npcVehicleFleet';
  export { bump } from './src/game/trafficStreets';
  export { nearDeck } from './src/data/crossings';
  export { RoadClearanceGrid } from './src/game/spatialGrid';
  export { Scene } from 'three';`);
const { REVERE_CITY, RACE_COURSES, headingOf, wrapAngle } = G;
const { roads, meta } = REVERE_CITY;
const began = performance.now();
const world = await buildCity(G);
const network = new G.StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);
const ground = new Ground(G, world);
const { pavement, curbs } = ground;
const shortcuts = new Shortcuts(network);
const list = process.argv.includes('--list');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const MPH = 2.23694;

const failed = [];
let course = null;
const check = (ok, what) => {
  if (!ok && !failed.includes(`${course.id}: ${what}`)) failed.push(`${course.id}: ${what}`);
  return ok;
};
const spot = ([x, z]) => `${Math.round(x)}, ${Math.round(z)}`;

const spotOn = (line, m) => network.nearest(...line.at(m), line.heading(m));
const nameOn = (line) => (m) => roads[spotOn(line, line.closed ? m : Math.max(1, Math.min(line.length - 1, m))).road].n;

/** The line itself: on the pavement, with the traffic, on the right side and clear of everything. */
function checkLine(line, turns) {
  const { points, length } = line;
  const report = { wall: 9, parked: 9, edge: -9 };
  check(points.length > 10 && length > 500, 'has a line');
  const longest = Math.max(...line.far.slice(1).map((f, i) => f - line.far[i]));
  check(longest <= 25, `points of the line are ${longest.toFixed(0)} m apart`);
  let y = G.getStartHeight(...points[0], line.heading(0));
  for (let m = 0; m <= length; m += 1.5) {
    const [x, z] = line.at(m);
    const heading = line.heading(m);
    y = G.getHeightNear(x, z, y);
    const edge = pavement.edgeDistance(x, z);
    report.edge = Math.max(report.edge, edge);
    check(edge < -0.95, `the line leaves the pavement at ${spot([x, z])} (${edge.toFixed(1)} m)`);
    const free = ground.room(x, z, y);
    if (free < report.wall) Object.assign(report, { wall: free, wallAt: spot([x, z]) });
    check(free >= 1.5, `the line is ${free.toFixed(1)} m from something solid at ${spot([x, z])}`);
    for (const c of ground.parkedNear(x, z)) {
      // From the side of our car to the side of that one
      const side = Math.abs(-(x - c.x) * -Math.cos(c.heading) + (z - c.z) * Math.sin(c.heading));
      const long = Math.abs((x - c.x) * Math.sin(c.heading) - (z - c.z) * Math.cos(c.heading));
      const gap = long < 3 ? side - 1.9 : Math.hypot(Math.max(0, long - 2.3), Math.max(0, side - 0.95)) - 1;
      if (gap < report.parked) Object.assign(report, { parked: gap, parkedAt: spot([x, z]) });
      check(gap > 0.15, `the line touches a parked car at ${spot([x, z])}`);
    }
    check(!G.isOceanCoordinate(x, z), `the line is in the sea at ${spot([x, z])}`);
    if (turns.some((t) => m > t.at - 14 && m < t.ends + 14)) continue;
    const here = ground.streetsAt(x, z, heading);
    if (!check(here.length > 0, `the line follows no street at ${spot([x, z])}`)) continue;
    check(here.some((s) => !s.against), `the line goes against a one-way street at ${spot([x, z])}`);
    check(here.some((s) => !s.against && (s.road.ow || s.right > (Math.abs(line.bend(m - 14, m + 14)) > 0.25 ? -0.8 : 0.2))), `the line is on the wrong side of the street at ${spot([x, z])}`);
    check(Math.abs(line.bend(m - 3, m + 3)) < 0.9, `the line has a kink at ${spot([x, z])}`);
  }
  return report;
}

function checkGates(line, turns) {
  const { gates, lap } = course;
  let before = 0;
  let beforeSpot = spotOn(line, 0);
  let saved = 0;
  let cut = 0;
  gates.forEach((g, i) => {
    const what = `gate ${i + 1} (${spot([g.x, g.z])})`;
    check(g.width >= GATE.least && g.width <= GATE.most, `${what} is ${g.width} m wide`);
    const d = g.at - before;
    check(d >= GATE.apart[0] - 0.5 && d <= GATE.apart[1] + 0.5, `${what} is ${Math.round(d)} m from the one before`);
    // On the line, across it, and with room on both sides
    const [x, z] = line.at(Math.min(g.at, line.length - 0.001));
    const along = (g.x - x) * Math.sin(g.heading) - (g.z - z) * Math.cos(g.heading);
    const side = (x - g.x) * Math.cos(g.heading) + (z - g.z) * Math.sin(g.heading);
    check(Math.abs(along) < 0.6, `${what} is ${along.toFixed(1)} m from where it says it is`);
    check(g.width / 2 - Math.abs(side) > 1.6, `${what} has the line next to its post`);
    check(Math.abs(wrapAngle(g.heading - line.heading(g.at, 5))) < 0.12, `${what} is not across the line`);
    for (const s of [-1, 1]) {
      const [px, pz] = [g.x + (Math.cos(g.heading) * g.width * s) / 2, g.z + (Math.sin(g.heading) * g.width * s) / 2];
      check(curbs.minCurbClearance(px, pz) >= 0, `${what} has a post on the pavement`);
      check(!world.collider.touches(px, pz, 0.25, 'walking'), `${what} has a post in a wall`);
      check(!ground.touchesParked(px, pz, 0.15), `${what} has a post in a parked car`);
    }
    const here = spotOn(line, Math.min(g.at, line.length - 0.5));
    const less = d - shortcuts.shortest(beforeSpot, here);
    saved = Math.max(saved, less);
    check(less <= GATE.shortcut + 3, `another way to ${what} is ${Math.round(less)} m shorter`);
    const across = ground.cut(line, before, Math.min(g.at, line.length));
    cut = Math.max(cut, across);
    check(across <= GATE.cut, `a way across lots or yards to ${what} is ${Math.round(across)} m shorter`);
    check(!G.nearDeck(g.x, g.z, 6), `${what} is on a bridge or under one`);
    [before, beforeSpot] = [g.at, here];
  });
  check(Math.abs(gates.at(-1).at - lap) < 0.06, 'the last gate is not the finish');
  for (const t of turns) check(gates.some((g) => g.at > t.ends && g.at <= t.ends + GATE.afterTurn[1] + 2) || gates.some((g) => line.closed && g.at + lap <= t.ends + GATE.afterTurn[1]), `no gate soon after the turn onto ${t.name} (${Math.round(t.ends)} m)`);
  return { saved, cut };
}

/** The grid, and the straight it stands on. */
function checkGrid(line) {
  const { grid } = course;
  const [sx, sz] = line.points[0];
  const heading = line.heading(0.01, line.closed ? 2 : 1.5);
  const ahead = (p) => (p.x - sx) * Math.sin(heading) - (p.z - sz) * Math.cos(heading);
  const right = (p) => (p.x - sx) * Math.cos(heading) + (p.z - sz) * Math.sin(heading);
  check(grid.length === 6, 'has room for six');
  for (let i = 0; i < grid.length; i++) {
    const p = grid[i];
    const what = `place ${i + 1} on the grid (${spot([p.x, p.z])})`;
    check(ahead(p) < -2.5 && ahead(p) > -40, `${what} is ${ahead(p).toFixed(1)} m past the start line`);
    check(Math.abs(wrapAngle(p.heading - heading)) < 0.12, `${what} does not face down the course`);
    const wrong = ground.noPlace(p);
    check(!wrong, `${what} ${wrong}`);
    if (i % 2) {
      const q = grid[i - 1];
      check(Math.abs(right(p) - right(q)) >= 2.9 && Math.abs(ahead(p) - ahead(q)) < 1.5, `${what} is ${Math.abs(right(p) - right(q)).toFixed(1)} m beside its neighbor`);
    }
    if (i > 1) check(ahead(grid[i - 2]) - ahead(p) >= 8, `${what} is ${(ahead(grid[i - 2]) - ahead(p)).toFixed(1)} m behind the one in front`);
  }
  check(offStraight(line) < GRID.bow, `the start is not on a straight: ${offStraight(line).toFixed(1)} m off`);
}

const DT = 1 / 60;
const NONE = { forward: false, backward: false, left: false, right: false, handbrake: false, boost: false };
const scene = new G.Scene();

/** Keeps count of the gates driven through, and of everything touched on the way. */
class Ride {
  constructor(line, id, place) {
    this.line = line;
    this.car = new G.CarController(scene, id);
    this.car.teleport(place.x, place.z, place.heading);
    this.next = 0;
    this.lap = 0;
    this.time = 0;
    this.touched = [];
    this.still = 0;
    this.top = 0;
    this.along = 0;
    this.lastTouch = -9;
  }

  /** Finds out how far along the line it is, and returns how far from it. Looks only a little ahead, as a line can pass the same corner again. */
  follow() {
    const { car, line } = this;
    let best = Infinity;
    let at = this.along;
    for (let s = at - 4; s < this.along + 14; s += 0.5) {
      const [x, z] = line.at(s);
      const d = Math.hypot(x - car.x, z - car.z);
      if (d < best) [best, at] = [d, s];
    }
    this.along = at;
    return best;
  }

  /** How fast one can be here for the bends ahead, with this much pull to the side and this much braking (m/s²). */
  safeSpeed(pull, brake) {
    let speed = Infinity;
    for (let s = 0; s < 130; s += 4) speed = Math.min(speed, Math.sqrt(pull / Math.max(1e-4, Math.abs(this.line.bend(this.along + s - 5, this.along + s + 5)) / 10) + 2 * brake * Math.max(0, s - 4)));
    return speed;
  }

  step(inputs) {
    const { car } = this;
    const { gates, laps } = course;
    const [ox, oz] = [car.x, car.z];
    car.update(DT, this.time, inputs, world.collider, null);
    this.time += DT;
    this.top = Math.max(this.top, car.speed);
    this.still = car.speed < 1.5 ? this.still + DT : 0;
    const what = car.touch ? car.touch.what : ground.touchesParked(car.x, car.z, 0.95) ? 'parked car' : null;
    if (what) {
      if (this.time - this.lastTouch > 2) this.touched.push(`${what} at ${spot([car.x, car.z])}`);
      this.lastTouch = this.time;
    }
    const g = gates[this.next];
    const past = (x, z) => (x - g.x) * Math.sin(g.heading) - (z - g.z) * Math.cos(g.heading);
    if (past(ox, oz) < 0 && past(car.x, car.z) >= 0 && Math.hypot(car.x - g.x, car.z - g.z) < 30) {
      const side = Math.abs((car.x - g.x) * Math.cos(g.heading) + (car.z - g.z) * Math.sin(g.heading));
      if (side > g.width / 2) return `passed gate ${this.next + 1} on the outside`;
      if (++this.next === gates.length) {
        this.next = 0;
        if (++this.lap === laps) return 'finished';
      }
    }
    if (this.still > 6) return `stuck at ${spot([car.x, car.z])}`;
    return this.time > 600 ? 'took more than ten minutes' : null;
  }
}

/** The way of all laps, from the grid to a little past the finish. */
function wholeWay(line) {
  const { gates, laps, grid } = course;
  const at = (m) => {
    const [x, z] = line.at(m);
    return { x, z, heading: line.heading(m) };
  };
  const spots = [grid[4]];
  for (let lap = 0; lap < laps; lap++) for (const g of gates) spots.push(at(line.closed ? g.at + lap * line.length : g.at - 0.5));
  if (line.closed) spots.push(at(gates[0].at));
  return wayThrough(network, spots);
}

/** How somebody drives: how much pull to the side they trust the car with in a bend, how late they brake (m/s²), and whether they use nitro. */
const CAREFUL = { pull: 20, brake: 12, nitro: false };
const ALL_OUT = { pull: 26, brake: 16, nitro: true };

/** By hand: foot on the gas, and the wheel turned only where the GPS says so or the car is off the line. */
function driveByHand(line, id, place, route, { pull, brake, nitro } = CAREFUL) {
  const ride = new Ride(line, id, place);
  const { car } = ride;
  const gps = new G.GpsGuide(network, roads);
  gps.place = { name: 'the finish', x: 0, z: 0 };
  gps.follow(route, place.heading);
  gps.again = () => false;
  let steering = null;
  let turned = null;
  for (;;) {
    const v = car.speed;
    const said = gps.prompt();
    const inputs = { ...NONE, forward: true };
    const off = ride.follow();
    car.setWantedTurn(said?.turn.wanted ?? null);
    if (steering) {
      steering.t += DT;
      if (steering.t > 0.5 && (Math.abs(wrapAngle(steering.heading - car.heading)) < 0.35 || steering.t > 2.4)) steering = null;
    }
    if (!steering && said?.turn.wanted && said.turn !== turned && said.distance < Math.max(9, v * 0.8)) {
      turned = said.turn;
      const i = gps.far.findIndex((f) => f >= said.turn.at + 16);
      const [p, q] = [route.points[i - 1], route.points[i]];
      steering = { side: said.turn.wanted.side, heading: headingOf(q[0] - p[0], q[1] - p[1]), t: 0 };
    }
    if (steering) inputs[steering.side < 0 ? 'left' : 'right'] = true;
    else {
      // Left alone the car follows the street. Where that leads away from the line, turn back to it like anybody who sees it
      const [tx, tz] = line.at(ride.along + 8 + v * 0.5);
      const err = wrapAngle(headingOf(tx - car.x, tz - car.z) - car.heading);
      if (off > 4.5 && Math.abs(err) > 0.12 && v > 5) {
        inputs[err < 0 ? 'left' : 'right'] = true;
        inputs.forward = Math.abs(err) < 0.4;
      }
    }
    // And nobody goes into a sharp bend at full speed
    const safe = ride.safeSpeed(pull, brake);
    if (v > safe) Object.assign(inputs, { forward: false, backward: true });
    else inputs.boost = nitro && inputs.forward && v > 8 && safe > v * 1.25;
    const end = ride.step(inputs);
    if (end) return Object.assign(ride, { end });
    gps.update(DT, car.x, car.z, car.heading, v);
  }
}

/** Exactly along the line, as fast as its bends allow. */
function driveTheLine(line, id, place) {
  const ride = new Ride(line, id, place);
  const { car } = ride;
  const plan = { yaw: 0, speed: 0, brake: 11, accel: 9 };
  car.setPilot(plan);
  let off = 0;
  for (;;) {
    const best = ride.follow();
    const m = ride.along;
    if (m > 5) off = Math.max(off, best);
    const v = Math.max(3, car.speed);
    const [tx, tz] = line.at(m + 4 + v * 0.32);
    const err = wrapAngle(headingOf(tx - car.x, tz - car.z) - car.heading);
    plan.yaw = (2 * v * Math.sin(err)) / Math.max(3, Math.hypot(tx - car.x, tz - car.z));
    plan.speed = Math.min(48, car.drive.top, ride.safeSpeed(8.5, 8));
    const end = ride.step(NONE);
    if (end) return Object.assign(ride, { end, off });
    if (best > 8) return Object.assign(ride, { end: `left the line at ${spot([car.x, car.z])}`, off });
  }
}

const rows = {};
const notes = [];
const ids = RACE_COURSES.map((c) => c.id);
for (course of RACE_COURSES.filter((c) => !only || c.id === only)) {
  const line = new Line(course.line);
  check(/^[a-z]+(-[a-z]+)*$/.test(course.id) && ids.filter((i) => i === course.id).length === 1, 'has an id of its own, letters and dashes');
  check(course.name.length <= 24 && course.blurb.length <= 95, 'has a short name and one line about it');
  check(Math.abs(line.length - course.lap) < 0.1, `a lap is ${line.length.toFixed(1)} m, not ${course.lap}`);
  check(course.laps === 1 || line.closed, 'is a circuit that does not come back to its start');
  const turns = turnsOf(line, nameOn(line));
  // Every street the menu mentions is on the way
  const passed = new Set();
  for (let m = 0; m < line.length; m += 10) for (const s of ground.streetsAt(...line.at(m), line.heading(m))) passed.add(G.LOCAL_NAMES[s.road.n] ?? s.road.n);
  for (const [name] of course.blurb.matchAll(/(?:[A-Z][\w.]* )+(?:Street|Avenue|Road|Boulevard|Parkway)\b/g)) check(passed.has(name.replace(/^(?:Up|Down|All|Around) /, '')), `does not go along ${name}`);
  const near = checkLine(line, turns);
  const { saved, cut } = checkGates(line, turns);
  checkGrid(line);

  let route = null;
  try {
    route = wholeWay(line);
  } catch (e) {
    check(false, `the GPS does not find the way from gate to gate: ${e.message}`);
  }
  const start = course.grid[0];
  const planned = course.laps * line.length;
  if (route) check(Math.abs(route.length - planned - 30 - (line.closed ? course.gates[0].at : 0)) < planned * 0.02 + 30, `the GPS goes another way: ${Math.round(route.length)} m instead of ${Math.round(planned)}`);
  const rides = {};
  if (route) {
    rides['fast car'] = driveByHand(line, 'ferrari458', start, route);
    rides['last on the grid'] = driveByHand(line, 'camry', course.grid[5], route);
  }
  rides['on the line'] = driveTheLine(line, 'ferrari458', start);
  for (const [who, r] of Object.entries(rides)) {
    check(r.end === 'finished', `${who}: ${r.end} after ${Math.round(r.time)} s, ${r.lap} laps and ${r.next} gates`);
    check(r.touched.length === 0, `${who}: hit ${r.touched.slice(0, 4).join(', ')}`);
    check(r.time > 50 && r.time < 380, `${who}: takes ${Math.round(r.time)} s`);
  }
  // Every medal can be won, and none comes by itself
  const medals = G.MEDAL_TIMES[course.id];
  if (check(medals, 'has no times for its medals') && route) {
    const camry = driveByHand(line, 'camry', start, route, ALL_OUT);
    const ferrari = driveByHand(line, 'ferrari458', start, route, ALL_OUT);
    const spare = (r, medal) => medals[medal] / r.time - 1;
    const says = (r) => `${r.time.toFixed(1)} s`;
    check(medals.gold < medals.silver && medals.silver < medals.bronze, 'gold is not the hardest of its medals');
    for (const r of [camry, ferrari]) check(r.end === 'finished', `all out: ${r.end}`);
    check(spare(rides['last on the grid'], 'bronze') > 0.1, `a careful drive in the Camry has little to spare for bronze: ${says(rides['last on the grid'])}`);
    check(spare(camry, 'silver') > 0.03 && spare(camry, 'silver') < 0.12, `silver does not fit the Camry all out: ${says(camry)}`);
    check(spare(camry, 'gold') < -0.02, `gold comes too easily in the Camry: ${says(camry)}`);
    check(spare(rides['fast car'], 'gold') > 0.01 && spare(rides['fast car'], 'gold') < 0.05, `gold does not fit a careful drive in the Ferrari: ${says(rides['fast car'])}`);
    check(spare(ferrari, 'gold') > 0.05, `gold is hardly possible in the Ferrari: ${says(ferrari)}`);
    rides['Camry all out'] = camry;
  }
  const clock = (r) => (r ? `${Math.floor(r.time / 60)}:${String(Math.round(r.time % 60)).padStart(2, '0')}` : '-');
  rows[course.name] = { 'lap m': Math.round(line.length), laps: course.laps, gates: course.gates.length, turns: turns.length, 'solid m': +near.wall.toFixed(1), 'parked m': near.parked > 8 ? '-' : +near.parked.toFixed(1), 'saved m': Math.max(0, Math.round(saved)), 'cut m': Math.round(cut), 'fast car': clock(rides['fast car']), 'Camry, last': clock(rides['last on the grid']), 'Camry all out': clock(rides['Camry all out']), 'on the line': clock(rides['on the line']), ...(medals && { medals: G.MEDALS.map((m) => clock({ time: medals[m] })).join(' ') }), 'top mph': Math.round((rides['fast car']?.top ?? 0) * MPH) };
  notes.push(`${course.id}: closest to something solid at ${near.wallAt}, to a parked car at ${near.parkedAt}, ${rides['on the line'].off.toFixed(1)} m off the line at most; turns ${turns.map((t) => `${Math.round(t.at)} ${t.name}`).join(', ') || 'none'}`);
}
for (const id of Object.keys(G.MEDAL_TIMES)) if (!ids.includes(id)) failed.push(`${id}: has medals, but is no course`);
{
  // Each medal pays once, together with those below it
  const pays = (had, won) => G.medalMoney(G.newMedals(had, won));
  const { bronze, silver, gold } = { bronze: pays(undefined, 'bronze'), silver: pays('bronze', 'silver'), gold: pays('silver', 'gold') };
  const right = bronze > 0 && silver > bronze && gold > silver && pays(undefined, 'gold') === bronze + silver + gold && pays('bronze', 'gold') === silver + gold && !pays('gold', 'gold') && !pays('gold', 'bronze') && !pays('silver', null);
  if (!right) failed.push(`${ids[0]}: the medals do not pay once each`);
  const { bronze: least, gold: best } = G.MEDAL_TIMES[ids[0]];
  if (G.medalFor(ids[0], best) !== 'gold' || G.medalFor(ids[0], best + 0.01) !== 'silver' || G.medalFor(ids[0], least + 0.01) !== null || G.medalFor('nowhere', 1) !== null) failed.push(`${ids[0]}: a time is good for the wrong medal`);
}
{
  // No electric car has a boost, also not one borrowed off the street, and everything else has
  const car = new G.CarController(scene, 'yangwangu9');
  if (car.tank) failed.push(`${ids[0]}: the electric car has a boost`);
  for (const spec of G.NPC_CAR_FLEET) {
    car.setCarModel('camry', undefined, spec);
    if (/tesla/i.test(spec.name) ? car.tank : !car.tank) failed.push(`${ids[0]}: the ${spec.name} has ${car.tank ? 'a' : 'no'} boost`);
  }
}
console.table(rows);
if (list) for (const n of notes) console.log(n);
for (const id of ids) {
  const mine = failed.filter((f) => f.startsWith(`${id}: `));
  for (const f of mine.slice(0, 10)) console.error(`FAILED  ${f}`);
  if (mine.length > 10) console.error(`FAILED  ${id}: and ${mine.length - 10} more`);
}
console.log(`${failed.length ? `verify:races FAILED: ${failed.length}` : 'verify:races PASSED'} (${((performance.now() - began) / 1000).toFixed(0)} s)`);
process.exit(failed.length ? 1 : 0);
