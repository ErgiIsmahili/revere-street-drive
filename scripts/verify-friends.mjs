/**
 * What drawing friends rests on, without a browser: who gets which seat, light copies of cars, wheels, name tags,
 * that nothing another device says can do harm, and that everybody in a room keeps a sky of their own.
 *
 *   npm run verify:friends
 */
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WORKER } from '../server/build.mjs';
import { World } from './rooms-world.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-friends-'));
const out = join(tmp, 'friends.mjs');
buildSync({
  stdin: {
    contents: `export * as THREE from 'three'; ${['seatBook', 'simplify', 'carMath', 'tagLayout', 'vehicleBody', 'friendOnFoot'].map((f) => `export * from './src/game/${f}';`).join(' ')}`,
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
const { THREE } = G;

let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(random() * list.length)];
const report = {};
const problems = [];
const expect = (ok, what) => ok || problems.push(what);
const same = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);

// ------------------------------------------------------------ seats

{
  const book = new G.SeatBook(6);
  same([book.give('dee', 5, 0), book.give('sam', 5, 0), book.give('dee', 5, 1)], [1, 2, 1], 'Two friends ask, one of them twice');
  same([book.give('jo', 3, 1), book.free(3), book.free(5)], [null, 0, 2], 'A third friend wants to get into a car with three seats');
  same([book.give('jo', 5, 1, [3]), book.free(5, [3])], [4, 0], 'A passenger of Midnight Ride has seat 3');
  same(book.check(new Map([['dee', 1]]), 5, 6.5), [], 'Sam and Jo asked, but only Jo is still on the way');
  same([...book.taken], [1, 4], 'Seats kept for those who are in or on the way');
  same(book.check(new Map([['dee', 1], ['jo', 4]]), 2, 7), ['jo'], 'The driver changes to a car with two seats');
  same(book.check(new Map(), 2, 7.2), [], 'Dee gets out');
  same([...book.taken], [], 'An empty car');
  same([book.check(new Map([['sam', 2]]), 5, 8), book.seatOf('sam')], [[], 2], 'The driver loaded the page again, and Sam is still inside');
  same(book.check(new Map([['sam', 2], ['jo', 2]]), 5, 9), ['jo'], 'Two say they are in one seat');
  same(book.check(new Map([['sam', 2], ['jo', 1.5], ['ann', 0], ['max', -1], ['bo', NaN]]), 5, 9), ['jo', 'ann', 'max', 'bo'], 'Seats that do not exist, and the driver’s');
}
{
  // Six people and Midnight Ride, all at once and in any order
  const book = new G.SeatBook(6);
  const people = ['dee', 'sam', 'jo', 'ann', 'max'];
  const aboard = new Map();
  const promised = new Map();
  let riders = [];
  let seats = 5;
  let given = 0;
  for (let now = 0; now < 4000; now += 0.2) {
    const who = pick(people);
    const chance = random();
    if (chance < 0.12 && !aboard.has(who)) {
      const seat = book.give(who, seats, now, riders);
      if (seat !== null) {
        given++;
        promised.set(who, seat);
        expect(seat > 0 && seat < seats && !riders.includes(seat), `Seat ${seat} of ${seats} was given away although ${riders} are taken`);
      }
    } else if (chance < 0.3 && promised.has(who) && book.seatOf(who) === promised.get(who)) aboard.set(who, promised.get(who));
    else if (chance < 0.36) aboard.delete(who);
    else if (chance < 0.4) {
      const taken = [...book.taken];
      riders = [1, 2, 3, 4].filter((s) => s < seats && !taken.includes(s)).slice(0, Math.floor(random() * 3));
    } else if (chance < 0.41) {
      seats = pick([2, 5, 5]);
      riders = riders.filter((s) => s < seats);
    }
    for (const id of book.check(aboard, seats, now, riders)) aboard.delete(id);
    const sitting = [...aboard.values(), ...riders];
    expect(new Set(sitting).size === sitting.length, `Two people in one seat: ${JSON.stringify([...aboard])} and Midnight Ride in ${riders}`);
    expect(sitting.every((s) => s < seats), `Somebody in a seat that is not there: ${sitting} of ${seats}`);
    expect(book.free(seats, riders) === seats - 1 - new Set([...book.taken, ...riders]).size, 'Free seats do not add up');
  }
  report.seatsGiven = given;
}

// ------------------------------------------------------------ light copies

const plain = (shape) => ({
  position: Float32Array.from(shape.attributes.position.array),
  normal: Float32Array.from(shape.attributes.normal.array),
  index: Uint32Array.from(shape.index?.array ?? Array.from({ length: shape.attributes.position.count }, (_, i) => i)),
});
const point = ({ position }, i) => new THREE.Vector3().fromArray(position, i * 3);
/** The furthest any corner of the first shape is from the surface of the second (m). */
function furthest(from, to) {
  const triangle = new THREE.Triangle();
  const near = new THREE.Vector3();
  let most = 0;
  for (const i of new Set(from.index)) {
    const p = point(from, i);
    let least = Infinity;
    for (let t = 0; t < to.index.length; t += 3) {
      triangle.set(point(to, to.index[t]), point(to, to.index[t + 1]), point(to, to.index[t + 2]));
      least = Math.min(least, triangle.closestPointToPoint(p, near).distanceTo(p));
    }
    most = Math.max(most, least);
  }
  return most;
}
/** How far corners of large triangles face away from them, in degrees. */
function dents(surface, light) {
  let most = 0;
  for (let t = 0; t < light.index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => point(surface, light.index[t + k]));
    const face = b.clone().sub(a).cross(c.clone().sub(a));
    if (face.length() / 2 < 0.02) continue;
    for (let k = 0; k < 3; k++) most = Math.max(most, (new THREE.Vector3().fromArray(light.facing, (t + k) * 3).angleTo(face) * 180) / Math.PI);
  }
  return most;
}
const pause = () => {};
{
  // A door: gently curved, with a rolled edge
  const door = new THREE.PlaneGeometry(1.2, 0.8, 90, 60);
  const at = door.attributes.position;
  for (let i = 0; i < at.count; i++) at.setZ(i, -0.06 * at.getY(i) ** 2 - 0.02 * at.getX(i) ** 2 - 8 * Math.max(0, Math.abs(at.getX(i)) - 0.56) ** 2);
  door.computeVertexNormals();
  const real = plain(door);
  const light = { ...real, ...(await G.simplify(real, { off: 0.0015, least: 0.02 }, pause)) };
  report.door = `${real.index.length / 3} triangles to ${light.index.length / 3}`;
  expect(light.index.length < real.index.length * 0.12, `A door keeps too many triangles: ${report.door}`);
  const off = Math.max(furthest(real, light), furthest(light, real));
  report.doorOff = `${(off * 1000).toFixed(1)} mm`;
  expect(off < 0.004, `The light door is ${report.doorOff} off`);
  const box = (s) => new THREE.Box3().setFromPoints([...new Set(s.index)].map((i) => point(s, i))).getSize(new THREE.Vector3());
  expect(box(real).distanceTo(box(light)) < 0.004, 'The light door shrank');

  // The same with each triangle there twice, as in the Ferrari, and with its own points for each triangle
  const both = { ...real, index: Uint32Array.from([...real.index, ...real.index.toReversed()]) };
  expect((await G.simplify(both, { off: 0.0015, least: 0.02 }, pause)).index.length < real.index.length * 0.12, 'A door with two sides keeps too many triangles');
  const loose = plain(door.toNonIndexed());
  expect((await G.simplify(loose, { off: 0.0015, least: 0.02 }, pause)).index.length < real.index.length * 0.12, 'A door made of single triangles keeps too many');
}
{
  // A box with small rounded edges: its large faces must not look dented
  const [w, r, n] = [0.5, 0.0012, 24];
  const box = new THREE.BoxGeometry(2 * w, 2 * w, 2 * w, n, n, n);
  const at = box.attributes.position;
  const p = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const normals = [];
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i);
    // Rows right next to the edges
    for (const k of ['x', 'y', 'z']) if (Math.abs(Math.abs(p[k]) - w * (1 - 2 / n)) < 1e-6) p[k] = Math.sign(p[k]) * (w - r);
    inner.copy(p).clampScalar(-(w - r), w - r);
    p.sub(inner).normalize();
    normals.push(...p.toArray());
    p.multiplyScalar(r).add(inner);
    at.setXYZ(i, p.x, p.y, p.z);
  }
  box.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  const real = plain(box);
  const light = await G.simplify(real, { off: 0.0015, least: 0.02 }, pause);
  report.box = `${light.index.length / 3} triangles`;
  const dent = dents(real, light);
  expect(dent < 4, `The large faces of a box look dented by ${dent.toFixed(1)} degrees`);
}
{
  const ball = (radius, x) => plain(new THREE.SphereGeometry(radius, 24, 16).translate(x, 0, 0));
  const [wheel, bolt] = [ball(0.33, 0), ball(0.004, 0.5)];
  const together = {
    position: Float32Array.from([...wheel.position, ...bolt.position]),
    normal: Float32Array.from([...wheel.normal, ...bolt.normal]),
    index: Uint32Array.from([...wheel.index, ...bolt.index.map((i) => i + wheel.position.length / 3)]),
  };
  const light = await G.simplify(together, { off: 0.0035, least: 0.02 }, pause);
  expect(light.index.length > 0 && light.index.every((i) => i < wheel.position.length / 3), 'A bolt smaller than 2 cm is still there, or the wheel is gone');
  const nothing = { position: new Float32Array(9), normal: new Float32Array(9), index: Uint32Array.from([0, 1, 2]) };
  expect((await G.simplify(nothing, { off: 0.01, least: 0 }, pause)).index.length === 0, 'A triangle without a size is kept');
}

// ------------------------------------------------------------ wheels, jumps, and one car inside another

{
  const [radius, wheel, speed, dt] = [18, 0.34, 11, 1 / 60];
  let turned = 0;
  let was = { x: radius, z: 0, heading: Math.PI };
  for (let t = dt; t <= 4 + 1e-9; t += dt) {
    const a = (speed * t) / radius;
    const now = { x: Math.cos(a) * radius, z: Math.sin(a) * radius, heading: a + Math.PI };
    turned += G.wheelTurn(G.rolled(was, now), wheel);
    expect(!G.jumped(was, now, dt, 110), 'Driving around a bend looks like a jump');
    was = now;
  }
  expect(Math.abs(turned * wheel + speed * 4) < 0.05, `Wheels turned ${(-turned * wheel).toFixed(2)} m on a way of ${speed * 4} m`);
  expect(G.wheelTurn(G.rolled({ x: 0, z: 0 }, { x: 0, z: 1, heading: 0 }), wheel) > 0, 'Wheels do not turn backward in reverse');
  expect(G.jumped({ x: 0, z: 0 }, { x: 60, z: 0 }, 1 / 60, 110) && !G.jumped({ x: 0, z: 0 }, { x: 25, z: 0 }, 0.25, 110), 'Jumps and slow frames are mixed up');

  const car = (x, z, heading = 0) => ({ x, z, heading, length: 4.6, width: 1.9 });
  expect(G.inside(car(0, 0), car(0, 0)) === 1, 'A car in the same place is not inside');
  expect(G.inside(car(0, 0), car(3.2, 0)) === 0 && G.inside(car(0, 0), car(3.2, 0, Math.PI)) === 0, 'Cars in two lanes count as inside each other');
  expect(G.inside(car(0, 0), car(0, 5)) === 0 && G.inside(car(0, 0), car(0, 3.5)) > 0.1, 'Bumper to bumper is wrong');
  expect(G.inside(car(0, 0), car(0, 0, Math.PI / 2)) > 0.5, 'A car across another one is not inside');
}

// ------------------------------------------------------------ name tags

{
  let was = 1;
  for (let d = 5; d < 1200; d += 5) {
    const [open, hidden] = [G.tagLook(d, false), G.tagLook(d, true)];
    expect(open.name <= was && (open.name === 0 || open.arrow === 0), `A name gets clearer further away, or has its arrow twice, at ${d} m`);
    expect(d <= G.ALWAYS ? hidden.name === 1 : hidden.name === 0, `A name behind a house at ${d} m`);
    expect(d < G.ARROW_REACH || open.arrow === 0, `An arrow at ${d} m`);
    expect(d > 250 || open.name === 1, `No name at ${d} m`);
    was = open.name;
  }
  for (let round = 0; round < 3000; round++) {
    const tags = Array.from({ length: 1 + Math.floor(random() * 6) }, () => ({ x: random() * 200, y: 200 + random() * 40, width: 30 + random() * 90, height: 26 + (random() < 0.2 ? 35 : 0), distance: random() * 300, up: 0 }));
    const nearest = tags.reduce((a, b) => (a.distance < b.distance ? a : b));
    G.stackTags(tags);
    expect(nearest.up === 0 && tags.every((t) => t.up >= 0), 'The nearest tag was moved, or one was moved down');
    for (const a of tags) {
      for (const b of tags) {
        if (a === b || Math.abs(a.x - b.x) >= (a.width + b.width) / 2) continue;
        expect(a.y - a.up <= b.y - b.up - b.height || b.y - b.up <= a.y - a.up - a.height, 'Two name tags cover each other');
      }
    }
  }
}

// ------------------------------------------------------------ what other devices say

{
  const junk = [undefined, null, '', 'nobody', '__proto__', 'constructor', -1, 1e99, NaN, {}, [], '<b>', 'camry\0'];
  for (const car of junk) {
    for (const extra of junk) {
      const vehicle = G.readVehicle({ car, paint: extra, street: extra });
      const paint = vehicle.paint === undefined || (Number.isInteger(vehicle.paint) && vehicle.paint >= 0 && vehicle.paint <= 0xffffff);
      expect(vehicle.id === 'camry' && vehicle.street === null && paint && vehicle.seats === 5, `Vehicle ${String(car)} with ${JSON.stringify(extra)} became ${vehicle.key}`);
      const body = {};
      G.readBody({ anim: car, stroke: extra, sportsPose: 'tennis_stroke', posePhase: 0.4 }, body);
      expect(body.anim === 'idle' && body.stroke === undefined && body.sportsPose === 'tennis_ready', `A body doing ${String(car)} and ${JSON.stringify(extra)}`);
    }
  }
  same([G.readVehicle({ car: 'porsche911', paint: 255 }).paint, G.readVehicle({ car: 'cruiser', paint: 255 }).paint], [255, undefined], 'Paint, which police cars do not take');
  const body = {};
  G.readBody({ anim: 'ball_cross_lefty', stroke: 'serve', sportsPose: 'tennis_stroke' }, body);
  same([body.anim, body.stroke, body.sportsPose], ['ball_cross_lefty', 'serve', 'tennis_stroke'], 'A body with a clip and a stroke there are');
  const holds = (anim, sportsPose, posePhase) => G.hasBall({ anim, sportsPose, posePhase });
  same([holds('ball_walk'), holds('idle', 'dribble_left'), holds('walk'), holds('jump', 'dunk', 0.4), holds('jump', 'dunk', 0.9)], [true, true, false, true, false], 'Who has the ball');
}

// ------------------------------------------------------------ everybody's own sky

{
  // The Friends app and the sky of two players of today, in a room with a game from when the sky was the same for all
  const file = join(tmpdir(), `revere-friends-sky-${process.pid}.mjs`);
  buildSync({
    stdin: { contents: "export { mountFriends } from './src/game/friends'; export { OwnSky } from './src/game/ownSky'; export { tellSky } from './src/net/sky';", resolveDir: root, loader: 'ts' },
    bundle: true, format: 'esm', platform: 'node', outfile: file, loader: { '.css': 'empty' }, logLevel: 'error',
  });
  /** Stands in for the page and for the parts of the game that do not matter here: whatever is asked of it, it is there and does nothing. */
  const anything = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? () => [].values() : anything), set: () => true, apply: () => anything });
  const w = new World(readFileSync(WORKER, 'utf8'));
  const page = { location: { href: 'https://revere.example/', search: '' }, history: { replaceState() {} }, addEventListener() {}, setTimeout: w.time.setTimeout, clearTimeout: w.time.clearTimeout };
  Object.assign(globalThis, { window: page, document: anything, HTMLElement: class {} });
  const { mountFriends, OwnSky, tellSky } = await import(pathToFileURL(file).href);
  rmSync(file);

  const [ann, bob, old] = ['ann', 'bob', 'old'].map((id) => w.phone(id));
  const seen = { ann: [], bob: [] };
  const [annSky, bobSky] = [ann, bob].map((phone) => {
    const sky = new OwnSky('day');
    const { room, id } = phone;
    const send = room.send.bind(room);
    room.send = (msg, to) => {
      if (msg.part === 'sky') seen[id].push(`says ${msg.type}`);
      send(msg, to);
    };
    sky.on((news) => seen[id].push(news));
    const own = { room, sky: { get time() { return sky.timeOfDay; }, get hour() { return sky.hour; }, get weather() { return sky.now.kind; } }, profile: { me: { name: id, intro: 'done' }, on() {} }, toast: (text) => seen[id].push(text) };
    mountFriends(new Proxy(own, { get: (it, key) => (key in it ? it[key] : anything) }));
    return sky;
  });
  const looks = ({ now, timeOfDay, hour, isReal }) => [now.kind, timeOfDay, hour, isReal];
  const real = { kind: 'cloudy', amount: 0, clouds: 1, lying: 0, wind: 4, temperature: 3, at: 1000 };
  for (const sky of [annSky, bobSky]) {
    sky.pickTime({ by: 'look', time: 'day' });
    sky.hear(real);
  }
  await w.together(ann, bob, old);
  await w.run(3);
  const heardByOld = [];
  old.room.on('sky', (msg) => heardByOld.push(msg.type));
  same(Object.values(seen).flat().filter((what) => /^says/.test(what)), [], 'Somebody who comes in says nothing about the sky');
  for (const all of Object.values(seen)) all.length = 0;

  annSky.pickWeather('rain');
  annSky.pickTime({ by: 'clock', hour: 22 });
  await w.run(3);
  same([looks(annSky), looks(bobSky)], [['rain', 'night', 22, false], ['cloudy', 'day', null, false]], 'Ann picks a rainy night, and Bob keeps his cloudy day');
  same([seen, heardByOld], [{ ann: ['weather', 'time'], bob: [] }, []], 'and nobody hears of it');
  old.room.send({ part: 'sky', type: 'hello', time: 'golden', hour: null, weather: 'clear' });
  old.room.send({ part: 'sky', type: 'pick', ...tellSky({ time: 'night', hour: 3, weather: 'snow', real: null }) });
  old.room.send({ part: 'sky', type: 'real', ...tellSky({ time: 'day', hour: null, weather: 'mist', real: { ...real, kind: 'mist', at: 2000 } }) });
  await w.run(3);
  same([looks(annSky), looks(bobSky), seen.ann.length, seen.bob], [['rain', 'night', 22, false], ['cloudy', 'day', null, false], 2, []], 'A game from before picks snow at three in the morning');
  annSky.backToReal();
  await w.run(3);
  same([annSky.now.kind, annSky.isReal, bobSky.now.kind, ann.friend(old) !== undefined, [...ann.errors, ...bob.errors]], ['cloudy', true, 'cloudy', true, []], 'Ann goes back to the real weather');
}

console.log(JSON.stringify(report, null, 1));
if (problems.length) {
  console.error([...new Set(problems)].slice(0, 25).join('\n'));
  console.error(`\nverify:friends FAILED: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log('verify:friends OK');
process.exit(0); // the game's own files keep a channel open, for which Node would wait
