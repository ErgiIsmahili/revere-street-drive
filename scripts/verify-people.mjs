/**
 * The people on the street, without a browser: that there are many where and when Revere is busy, that nobody walks
 * into a car or crosses on red, that they stay on sidewalks and on their feet, and how long working them out takes.
 *
 *   npm run verify:people             add -- --list for where something was found
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGame } from './traffic-map.mjs';

const G = await loadGame(`
  export * from './src/game/streetPeople';
  export { pastMapEnd } from './src/game/mapEnd';
  export { Paths } from './src/game/crowdPaths';
  export { readCrowd, readCloseUp, PIECE } from './src/game/crowdFile';
  export { canJog } from './src/game/crowdDress';
  export * from './src/game/crowdPose';
  export { TrafficPlan } from './src/game/trafficPlan';
  export { TrafficFlow } from './src/game/trafficFlow';
  export { cornerCrosswalks } from './src/game/streetSpots';`);
const list = process.argv.includes('--list');
const failed = [];
const report = {};
const check = (what, value, ok, want, where = []) => {
  report[what] = value;
  if (!ok) failed.push(`${what}: ${value}, wanted ${want}`);
  if (list && where.length) console.log(`${what}\n  ${[...new Set(where)].slice(0, 12).join('\n  ')}`);
};
const file = (name) => {
  const b = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../public/models/people', name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const crowd = G.readCrowd(file('crowd.bin'));

// --- The city, as far as people on foot care

const collider = new G.SpatialColliderGrid();
for (const b of G.REVERE_CITY.buildings) {
  const [xs, zs] = [b.p.map((p) => p[0]), b.p.map((p) => p[1])];
  collider.add({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts: b.p });
}
const streets = new G.RoadClearanceGrid();
const { lines } = G.buildRevereTrafficAndSigns({ add() {} }, streets, collider);
const ground = {
  height: () => 0,
  touches: (x, z, r) => collider.touches(x, z, r),
  toStreet: (x, z, but) => streets.minOtherRoadClearance(x, z, but),
  streetAt: (x, z) => streets.nearestRoad(x, z)?.road ?? -1,
  stopLines: lines,
  stations: [{ id: 'wonderland', x: 293.9, z: 670.3, tx: 0.24, tz: -0.97, platformLen: 70 }],
};
const plan = new G.TrafficPlan(G.REVERE_CITY.roads);
const paths = await G.Paths.lay(() => {});
function randomFrom(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const standing = (x, z) => ({ x, z, heading: 0, speed: 0, driving: false });

const PLACES = { broadway: [-1500, 1335], shirley: [-139, 1283], boulevard: [652, 142], kellys: [905, -440], wonderland: [300, 660], shawmut: [168, 420], 'north revere': (({ x, z }) => [x, z])(G.REVERE_LANDMARKS.find((l) => l.id === 'north-revere')), 'revere street': [-71, 108], beachmont: [200, 2440] };

// --- How many, where and when
{
  const count = (place, hour, season, rain = false) => {
    let sum = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const street = new G.StreetPeople(paths, ground, crowd.looks, 300, randomFrom(seed));
      street.settle(...PLACES[place], { hour, season, rain });
      sum += street.walkers.filter((w) => w.active && !w.thing).length;
    }
    return Math.round(sum / 3);
  };
  const at = Object.fromEntries(Object.keys(PLACES).map((p) => [p, [count(p, 13, 'summer'), count(p, 18, 'winter'), count(p, 23, 'summer'), count(p, 3, 'winter')]]));
  console.log('people within 135 m: a summer noon, a winter evening, a summer night at 11, a winter night at 3');
  for (const [p, n] of Object.entries(at)) console.log(`  ${p.padEnd(14)}${n.map((v) => String(v).padStart(5)).join('')}`);
  check('people on Broadway at noon against a side street', `${at.broadway[0]} to ${at.shawmut[0]}`, at.broadway[0] > at.shawmut[0] * 1.8, 'about twice as many or more');
  check('people out at 3 in the morning, at most', Math.max(...Object.values(at).map((n) => n[3])), Object.values(at).every((n) => n[3] <= 6), 'up to 6');
  check('the boulevard in winter against summer', `${at.boulevard[1]} to ${at.boulevard[0]}`, at.boulevard[1] < at.boulevard[0] * 0.5, 'less than half');
}

// --- At the barrier around the map
{
  const past = new Set();
  const noon = { hour: 13, season: 'summer', rain: false };
  for (let seed = 1; seed <= 6; seed++) {
    const street = new G.StreetPeople(paths, ground, crowd.looks, 300, randomFrom(seed));
    street.settle(-3000, 800, noon);
    for (let i = 0; i < 40 * 30; i++) {
      street.update(1 / 30, standing(-3000, 800), noon, null);
      for (const w of street.walkers) if (w.active && G.pastMapEnd(w.renderX, w.renderZ) > 0) past.add(`${w.act} at ${w.renderX.toFixed(0)}, ${w.renderZ.toFixed(0)}`);
    }
  }
  check('people who walked off the map', past.size, past.size === 0, 'nobody', [...past]);
}

// --- How they move, with real traffic
{
  const DT = 1 / 30;
  const [hits, near, onStreet, red, jumps, astray] = [[], [], [], [], [], []];
  let led = 0;
  const signals = lines.filter((l) => l.kind === 'signal');
  let crossed = 0;
  let waited = 0;
  let took = 0;
  let frames = 0;
  let steps = 0;
  for (const [name, [x, z]] of Object.entries(PLACES)) {
    for (const [hour, season, seed] of [[13, 'summer', 1], [17.5, 'winter', 2]]) {
      const street = new G.StreetPeople(paths, ground, crowd.looks, 300, randomFrom(seed * 77));
      const flow = new G.TrafficFlow(plan, 80);
      const now = { hour, season, rain: false };
      const player = standing(x, z);
      let clock = seed * 1000;
      const before = new Map();
      for (let t = 0; t < 150; t += DT) {
        clock += DT;
        flow.update(DT, clock, x, z, []);
        const others = flow.cars.filter((c) => c.late).map((c) => ({ x: c.x, z: c.z, heading: c.heading, speed: c.v }));
        const start = performance.now();
        street.update(DT, player, now, { plan, clock, others }, null);
        took += performance.now() - start;
        frames++;
        for (const w of street.walkers) {
          if (w.active && w.thing) {
            led++;
            const d = Math.hypot(w.renderX - w.leader.renderX, w.renderZ - w.leader.renderZ);
            if (d > 2.2 || d < 0.25) astray.push(`${name} ${w.thing} ${d.toFixed(1)} m from its owner, ${w.leader.act}`);
          }
          if (!w.active || w.thing) continue;
          const at = `${name} ${Math.round(w.renderX)},${Math.round(w.renderZ)} ${w.act} at ${t.toFixed(1)} s`;
          const b = before.get(w);
          if (b?.person === w.person) {
            const d = Math.hypot(w.renderX - b.x, w.renderZ - b.z);
            if (d > 6 * DT + 0.01) jumps.push(`${at} ${d.toFixed(2)} m`);
            if (b.act === 'wait' && w.act === 'cross') {
              crossed++;
              // The cars that have their stop line right before this crosswalk must have red
              const { ax, az, bx, bz } = w.crossing;
              const long = Math.hypot(bx - ax, bz - az);
              for (const l of signals) {
                const over = ((l.x - ax) * (bx - ax) + (l.z - az) * (bz - az)) / long;
                const ahead = ((ax + bx) / 2 - l.x) * l.dirX + ((az + bz) / 2 - l.z) * l.dirZ;
                if (over > 0 && over < long && ahead > 0.5 && ahead < 6 && Math.abs(l.dirX * (bx - ax) + l.dirZ * (bz - az)) < long * 0.4 && G.lightAt(clock, l.phase) !== 'red') red.push(at);
              }
            }
            if (b.act !== 'wait' && w.act === 'wait') waited++;
          }
          before.set(w, { person: w.person, x: w.renderX, z: w.renderZ, act: w.act });
          if (w.distance > 145) continue;
          steps++;
          const asphalt = streets.minCurbClearance(w.renderX, w.renderZ);
          const crossing = w.act === 'cross' || w.leader?.act === 'cross' || w.leader?.act === 'wait' || w.leader;
          if (asphalt < -0.6 && !crossing) onStreet.push(at);
          if (asphalt > 0.4) continue;
          for (const c of flow.cars) {
            const [dx, dz] = [w.renderX - c.x, w.renderZ - c.z];
            const front = dx * Math.sin(c.heading) - dz * Math.cos(c.heading);
            const off = Math.abs(dx * -Math.cos(c.heading) - dz * Math.sin(c.heading));
            if (Math.abs(front) < c.long + 0.2 && off < c.wide + 0.15) hits.push(`${at} ${c.late ? 'late' : ''} car at ${c.v.toFixed(1)} m/s`);
            else if (front > 0 && front < c.long + c.v * 0.9 && off < c.wide + 0.3 && c.v > 2) near.push(at);
          }
        }
      }
    }
  }
  const people = new Set(hits.map((h) => h.split(' at ')[0]));
  check('times that somebody and a car were in the same place', people.size, people.size === 0, 'none', hits);
  check('moments with a car less than a second away', near.length, near.length < steps * 0.0005, 'hardly any', near);
  check('moments on the asphalt without crossing, of 1000', Number(((onStreet.length / steps) * 1000).toFixed(2)), onStreet.length < steps * 0.004, 'under 4', onStreet);
  check('people who crossed while the cars had green', red.length, red.length === 0, 'nobody', red);
  check('dogs and strollers, and moments that one was not beside its owner, of 1000', `${(led / frames).toFixed(1)}, ${((astray.length / led) * 1000).toFixed(1)}`, led > frames && astray.length < led * 0.02, 'at least one at a time, under 20', astray);
  check('jumps', jumps.length, jumps.length === 0, 'none', jumps);
  check('waits at a curb, and how many of them got across', `${waited}, ${crossed}`, crossed > 20 && crossed > waited * 0.45, 'about half or more');
  check('ms for one frame of everybody, without drawing', Number((took / frames).toFixed(3)), took / frames < 0.6, 'under 0.6');
}

// --- Whether they keep out of the player's way
{
  const DT = 1 / 30;
  const [touched, held] = [[], []];
  let driven = 0;
  for (const [name, near, speed] of [['Broadway', [-1480, 1250], 13], ['Shirley Avenue', [-60, 1275], 9], ['Beach Street', [-900, 1290], 12], ['Revere Beach Boulevard', [640, 160], 13]]) for (let seed = 1; seed <= 3; seed++) {
    const road = G.REVERE_CITY.roads.filter((r) => r.n === name).sort((a, b) => Math.min(...a.p.map(([x, z]) => Math.hypot(x - near[0], z - near[1]))) - Math.min(...b.p.map(([x, z]) => Math.hypot(x - near[0], z - near[1]))))[0];
    const street = new G.StreetPeople(paths, ground, crowd.looks, 300, randomFrom(seed * 31));
    const now = { hour: 13, season: 'summer', rain: false };
    const player = { ...standing(...road.p[0]), driving: true, speed };
    let clock = seed * 700;
    let [i, s] = [0, 0];
    while (i + 1 < road.p.length) {
      const [a, b] = [road.p[i], road.p[i + 1]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (s > long) { s -= long; i++; continue; }
      const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      Object.assign(player, { x: a[0] + ux * s - uz * 1.8, z: a[1] + uz * s + ux * 1.8, heading: Math.atan2(ux, -uz) });
      s += speed * DT;
      driven += speed * DT;
      clock += DT;
      street.update(DT, player, now, { plan, clock, others: [player] }, null);
      for (const w of street.walkers) {
        if (!w.active || w.distance > 16) continue;
        const [dx, dz] = [w.renderX - player.x, w.renderZ - player.z];
        const [front, off] = [dx * ux + dz * uz, Math.abs(dz * ux - dx * uz)];
        const at = `${name} ${Math.round(w.renderX)},${Math.round(w.renderZ)} ${w.act}`;
        if (Math.abs(front) < 2.3 && off < 0.95) touched.push(at);
        else if (front > 0 && front < 14 && off < 1.3) held.push(at);
      }
    }
  }
  check('people that the player ran into, driving along busy streets', new Set(touched).size, touched.length === 0, 'nobody', touched);
  check('moments with somebody in front of the player, per km', Number((held.length / (driven / 1000)).toFixed(1)), held.length / (driven / 1000) < 12, 'under 12', held);
}

// --- Whether they leave the way to the train doors free
{
  const { x, z, tx, tz } = ground.stations[0];
  const street = new G.StreetPeople(paths, ground, crowd.looks, 300, randomFrom(5));
  street.settle(x, z, { hour: 17.5, season: 'winter', rain: false });
  const waiting = street.walkers.filter((w) => w.active && w.stay?.what === 'train');
  // The platform begins 3.52 m from the middle of the tracks, and is 3.5 m wide
  const off = waiting.map((w) => Math.abs((w.renderX - x) * tz - (w.renderZ - z) * tx) - 3.52);
  check('people waiting at Wonderland at half past five', waiting.length, waiting.length > 10, 'more than 10');
  check('meters between them and the edge of the platform, at least', Number(Math.min(...off).toFixed(2)), Math.min(...off) > 1.8 && Math.max(...off) < 3.2, '1.8 to 3.2');
}

// --- Whether their feet stay where they step
{
  const pose = G.newPose();
  const out = new Float32Array(G.JOINT_COUNT * G.ROW);
  const slides = [];
  for (const [clip, v] of [['walk', 1.25], ['walk', 0.9], ['jog', 2.9]]) for (const look of crowd.looks.slice(0, 16)) {
    const { pace, seconds } = crowd.clips[clip];
    const scale = 1.72 / look.top;
    const leg = scale * look.bones.at[1];
    const DT = 1 / 60;
    let [step, z] = [0, 0];
    let last = null;
    const [slid, low] = [[], []];
    for (let t = 0; t < 2.4; t += DT) {
      step += (v * DT) / (pace * seconds * leg);
      z -= v * DT;
      G.sample(crowd.clips[clip], step, pose);
      G.bendBody(look.bones, pose, { x: 0, y: 0, z, heading: 0, scale, head: 1 }, out, 0);
      const feet = [17, 21].map((j) => [G.joints[j * 12 + 3], G.joints[j * 12 + 7], G.joints[j * 12 + 11]]);
      low.push(Math.min(...feet.map((f) => f[1])));
      const [a, b] = feet[0][1] < feet[1][1] ? [feet[0], last?.[0]] : [feet[1], last?.[1]];
      if (b && a[1] < 0.05 * scale * 1.1) slid.push(Math.abs(a[2] - b[2]) / DT / v);
      last = feet;
    }
    slides.push({ what: `${clip} ${v} ${look.id}`, slid: slid.sort((a, b) => a - b)[slid.length >> 1] ?? 0, low: Math.min(...low), high: Math.max(...low) });
  }
  const worst = slides.reduce((a, b) => (b.slid > a.slid ? b : a));
  check('how much of their speed a standing foot slides, at worst', Number(worst.slid.toFixed(2)), worst.slid < 0.2, 'under 0.2', slides.map((s) => `${s.what} ${s.slid.toFixed(2)}, toes ${(s.low * 100).toFixed(1)} to ${(s.high * 100).toFixed(1)} cm`));
}

// --- What they wear, and who runs
{
  const wrong = [];
  let runners = 0;
  for (const [season, hour] of [['winter', 3], ['winter', 13], ['summer', 13], ['summer', 2], ['fall', 9]]) for (let seed = 1; seed < 4; seed++) {
    const street = new G.StreetPeople(paths, ground, crowd.looks, 300, randomFrom(seed * 9));
    for (const p of Object.values(PLACES)) {
      street.settle(...p, { hour, season, rain: false });
      const out = street.walkers.filter((w) => w.active && !w.thing);
      for (const w of out) {
        const on = (piece) => ((w.person.dress[24] >> piece) & 1) === 1;
        const { PIECE } = G;
        if (w.jogs && (hour < 5 || hour > 21)) wrong.push(`somebody jogs at ${hour}`);
        if (w.jogs) runners++;
        if (season === 'winter' && (!on(PIECE.coat) || on(PIECE.otherArms))) wrong.push('no coat in winter');
        if (season === 'summer' && (on(PIECE.coat) || on(PIECE.hat) || on(PIECE.scarf))) wrong.push('a coat in summer');
        if (on(PIECE.torso) === on(PIECE.coat) || on(PIECE.legs) === on(PIECE.otherLegs)) wrong.push('two of something, or none');
      }
      for (const a of out) for (const b of out) if (a.row < b.row && a.person.look === b.person.look && Math.hypot(a.renderX - b.renderX, a.renderZ - b.renderZ) < 3) wrong.push('twins side by side');
    }
  }
  const twins = wrong.filter((w) => w.startsWith('twins')).length;
  check('people with the same face side by side', twins, twins < 12, 'hardly any');
  const clothes = wrong.filter((w) => !w.startsWith('twins'));
  check('wrong clothes for the season, or running at night', clothes.length, clothes.length === 0, 'none', clothes);
  check('people out for a run', runners, runners > 10, 'some');
}

console.log(Object.entries(report).map(([k, v]) => `${String(v).padStart(12)}  ${k}`).join('\n'));
if (failed.length) {
  console.error(`\nFAILED\n${failed.join('\n')}`);
  process.exit(1);
}
console.log('\nPASSED: the people on the street');
