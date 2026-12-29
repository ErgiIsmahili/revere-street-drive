/**
 * Aiming and shooting (src/game/aim.ts, rangeRound.ts) without a browser: that the view turns the same at any speed of the phone,
 * how much a thumb is helped, how quickly the gun shoots, what stops a bullet, and that the range is a place where all of it works.
 *
 *   npm run verify:aim
 */
import { loadGame } from './traffic-map.mjs';

const G = await loadGame(`
  export * from './src/game/aim';
  export * from './src/game/rangeRound';
  export { stepsWithGun } from './src/game/locomotion';
  export * from './src/data/range';
  export { gunFree } from './src/data/gunFree';
  export { PLAYGROUNDS } from './src/data/streetLife';
  export { SCHOOL_SITES } from './src/data/schoolSites';
  export { REVERE_BASKETBALL_COURTS, REVERE_TENNIS_COURTS } from './src/data/courts';
  export { getTerrainHeight } from './src/data/elevation';
  export { mappedTrees } from './src/game/revereTrees';
  export { pastMapEnd } from './src/game/mapEnd';`);

let failures = 0;
function check(ok, what, detail = '') {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  ${detail}` : ''}`);
}
const dice = (seed) => {
  let s = Math.imul(seed, 0x9e3779b1) | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const deg = (r) => (r * 180) / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const eye = { x: 0, y: 1.6, z: 0 };
const NONE = { near: 0, slow: 0, follow: 0, pull: 0, grow: 0, snap: 0 };
const now = (more) => ({ eye, marks: [], help: NONE, zoomed: false, moving: 0, busy: true, shooting: false, ...more });

console.log('Looking around');
{
  // The same swipe in frames of every length
  const turned = [25, 60, 120].map((fps) => {
    const aim = new G.Aim(dice(1));
    for (let i = 0; i < fps * 0.4; i++) {
      aim.look(160 / (fps * 0.4), 0, 'touch');
      aim.update(1 / fps, now());
    }
    return deg(aim.yaw);
  });
  check(Math.max(...turned) - Math.min(...turned) < 0.5, 'a swipe turns as far at 25 frames a second as at 120', turned.map((t) => t.toFixed(1)).join(', '));
  check(turned[0] > 40 && turned[0] < 100, 'a swipe across half a phone turns by a good part of a right angle');
  const quick = new G.Aim();
  for (let i = 0; i < 6; i++) (quick.look(160 / 6, 0, 'touch'), quick.update(1 / 60, now()));
  check(deg(quick.yaw) > turned[1] * 1.25, 'and a quick one further', deg(quick.yaw).toFixed(1));
  const up = new G.Aim();
  for (let i = 0; i < 200; i++) (up.look(0, -60, 'touch'), up.update(1 / 60, now()));
  const top = up.lookPitch;
  for (let i = 0; i < 400; i++) (up.look(0, 60, 'touch'), up.update(1 / 60, now()));
  check(top > 0.9 && top < 1.4 && up.lookPitch < -0.8 && up.lookPitch > -1.3, 'nobody looks over backward', `${deg(top).toFixed(0)} to ${deg(up.lookPitch).toFixed(0)}`);
}

console.log('Help for a thumb');
/** Somebody who sees a target 0.18 s late, corrects about as well as people do, and trembles. How much of the time they are on it. */
function follows(help, by, { seconds = 12, fps = 60, seed = 3, hands = true, shooting = false } = {}) {
  const r = dice(seed);
  const aim = new G.Aim(dice(9));
  const mark = { x: 0, y: 1.3, z: -18, radius: 0.25 };
  const seen = [];
  let on = 0;
  let [push, tremble] = [0, 0];
  for (let i = 0; i < seconds * fps; i++) {
    const t = i / fps;
    mark.x = Math.sin(t * 1.3) * 4;
    const want = Math.atan2(mark.x, 18);
    seen.push(wrap(want - aim.yaw));
    const off = seen[Math.max(0, i - Math.round(0.18 * fps))];
    if (hands) {
      // A thumb moves in small jerks, about seven a second
      if (i % Math.round(fps / 7) === 0) [push, tremble] = [off, (r() - 0.5) * 0.045];
      aim.look(((push * 4.2 + tremble * 7) / fps) / (by === 'touch' ? 0.0046 : 0.0021), 0, by);
    }
    aim.update(1 / fps, now({ marks: [mark], help, busy: hands, shooting }));
    if (Math.abs(wrap(want - aim.yaw)) < Math.atan(0.25 / 18)) on++;
  }
  return { on: on / (seconds * fps), yaw: aim.yaw };
}
{
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const seeds = [1, 2, 3, 4, 5, 6];
  const plain = mean(seeds.map((seed) => follows(NONE, 'touch', { seed }).on));
  const helped = mean(seeds.map((seed) => follows(G.HELP.touch, 'touch', { seed }).on));
  const shooting = mean(seeds.map((seed) => follows(G.HELP.touch, 'touch', { seed, shooting: true }).on));
  const say = (n) => `${Math.round(n * 100)}%`;
  check(helped > plain * 1.3, 'a thumb stays on somebody who runs past for longer', `${say(plain)} without, ${say(helped)} with it, ${say(shooting)} while shooting`);
  check(shooting < 0.93, 'and still has to aim');
  check(follows(G.HELP.touch, 'touch', { hands: false }).yaw === 0, 'whoever lets go of the screen is not turned');
  check(follows(G.HELP.mouse, 'mouse').on === follows(NONE, 'mouse').on, 'a mouse gets no help');
  const slow = [30, 60, 120].map((fps) => mean(seeds.map((seed) => follows(G.HELP.touch, 'touch', { seed, fps }).on)));
  check(Math.max(...slow) - Math.min(...slow) < 0.12, 'as much on a slow phone as on a fast one', slow.map(say).join(', '));
}

{
  // Starting to aim close to a target swings onto it. Further away, or with a mouse, it does not
  const mark = { x: 0, y: 1.6, z: -15, radius: 0.25 };
  const starts = (off, help) => {
    const aim = new G.Aim(dice(2));
    aim.face(off);
    aim.snap(eye, [mark], help);
    for (let i = 0; i < 24; i++) aim.update(1 / 60, now({ marks: [mark], help, busy: false }));
    return Math.abs(aim.yaw);
  };
  check(starts(0.13, G.HELP.touch) < 0.01, 'starting to aim with a thumb swings onto a target close by', `${deg(0.13).toFixed(0)} degrees off, then ${deg(starts(0.13, G.HELP.touch)).toFixed(1)}`);
  check(starts(0.5, G.HELP.touch) === 0.5 && starts(0.13, G.HELP.mouse) === 0.13, 'but not across half the screen, and not with a mouse');
}

console.log('The legs while aiming');
{
  const ways = Array.from({ length: 36 }, (_, i) => (i * Math.PI) / 18 - Math.PI);
  const all = ways.map((w) => ({ w, s: G.stepsWithGun(Math.cos(w) * 2.2, Math.sin(w) * 2.2, true, false) }));
  // Where the legs carry the body, against where it goes
  const slides = all.map(({ w, s }) => Math.abs(wrap(w - (-s.legsYaw + (s.along < 0 ? Math.PI : 0)))));
  check(Math.max(...slides) < 0.7 && all.every(({ s }) => Math.abs(s.legsYaw) < 1.2 && Math.abs(Math.abs(s.along) - 2.2) < 1e-9), 'they go wherever the player does, and the hips never twist too far', `${deg(Math.max(...slides)).toFixed(0)} degrees off at most`);
  const forth = G.stepsWithGun(-0.2, 2, true, false);
  check(!forth.back && G.stepsWithGun(-0.2, 2, true, true).back, 'straight to the side they keep what they were doing');
}

console.log('The trigger');
{
  const perMinute = [25, 30, 60, 144].map((fps) => {
    const gun = new G.Trigger();
    let shots = 0;
    for (let i = 0; i < fps * 60; i++) if (gun.update(1 / fps, true, true)) shots++;
    return shots;
  });
  check(Math.max(...perMinute) - Math.min(...perMinute) <= 6, 'held down, it shoots as often at any number of frames', perMinute.join(', '));
  const gun = new G.Trigger();
  let taps = 0;
  for (let i = 0; i < 60; i++) {
    if (i % 10 === 0) gun.press();
    if (gun.update(1 / 60, false, true)) taps++;
  }
  check(taps === 6, 'quick taps each count', String(taps));
  const empty = new G.Trigger();
  let first = 0;
  for (let i = 0; i < 60 * 3.2; i++) if (empty.update(1 / 60, true, true)) first++;
  check(first === G.PISTOL.rounds && empty.loading > 0, 'after the last round it loads by itself', `${first} shots`);
  for (let i = 0; i < 60 * 1.5; i++) empty.update(1 / 60, false, true);
  check(empty.rounds === G.PISTOL.rounds && empty.loading === 0, 'and is full again');
  const low = new G.Trigger();
  low.press();
  check(!low.update(1 / 60, true, false) && low.rounds === G.PISTOL.rounds, 'nothing goes off while it is lowered');
}

console.log('Where shots go');
{
  const aim = new G.Aim(dice(4));
  const spread = (zoomed, moving) => {
    for (let i = 0; i < 90; i++) aim.update(1 / 60, now({ zoomed, moving }));
    let most = 0;
    for (let i = 0; i < 400; i++) {
      const w = aim.shot({ x: 0, y: 0, z: 0 }, 0, 0);
      most = Math.max(most, Math.acos(-w.z));
      if (Math.abs(Math.hypot(w.x, w.y, w.z) - 1) > 1e-6) most = 9;
    }
    return most;
  };
  const [still, running, sights] = [spread(false, 0), spread(false, 1), spread(true, 0)];
  check(sights < still && still < running && running < 0.03, 'closest through the sights, widest while running', [sights, still, running].map((a) => `${(Math.tan(a) * 2000).toFixed(0)} cm`).join(', ') + ' at 20 m');
  for (let i = 0; i < 90; i++) aim.update(1 / 60, now());
  const calm = aim.lookPitch;
  let top = calm;
  for (let i = 0; i < 6; i++) {
    aim.kick();
    top = Math.max(top, aim.lookPitch);
    for (let k = 0; k < 14; k++) aim.update(1 / 60, now());
  }
  const lifted = deg(top - calm);
  for (let i = 0; i < 60; i++) aim.update(1 / 60, now());
  check(lifted > 1.2 && lifted < 4 && deg(aim.lookPitch - calm) < lifted * 0.6, 'each shot lifts the view, and most of that comes back down', `${lifted.toFixed(1)}, then ${deg(aim.lookPitch - calm).toFixed(1)} degrees`);
}

console.log('What stops a bullet');
const grid = new G.SpatialColliderGrid();
{
  const { reach } = { reach: (g, x, y, z, yaw, pitch, far) => g.reach(x, y, z, G.wayOf(yaw, pitch, { x: 0, y: 0, z: 0 }), far) };
  const g = new G.SpatialColliderGrid();
  const base = G.getTerrainHeight(0, -10);
  const box = (x0, x1, z0, z1, top) => g.add({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], top });
  box(-5, 5, -22, -20);
  box(-5, 5, -10.4, -10, 0.81);
  const y = base + 1.6;
  check(Math.abs(reach(g, 0, y, 0, 0, 0, 100) - 20) < 0.01, 'the wall of a house, to the centimeter');
  check(reach(g, 0, base + 0.5, 0, 0, 0, 100) < 10.5, 'a concrete barrier for whoever shoots low');
  check(reach(g, 0, y, 0, 0, 0.5, 100) === 100, 'nothing over the roof');
  check(reach(g, 0, y, 0, Math.PI, 0, 100) === 100, 'nor the other way');
  g.addBarrierSegment(-5, -5, 5, -5);
  check(Math.abs(reach(g, 0, y, 0, 0, 0, 100) - 20) < 0.01, 'fences let it through');
  const flat = G.toGround({ x: 0, y: 2, z: 0 }, G.wayOf(0, -0.1, { x: 0, y: 0, z: 0 }), 140, () => 0);
  check(Math.abs(flat - 2 / Math.sin(0.1)) < 0.05 && G.toGround({ x: 0, y: 2, z: 0 }, G.wayOf(0, 0.1, { x: 0, y: 0, z: 0 }), 140, () => 0) === 140, 'the ground', flat.toFixed(2));
  // Against the same question asked by between(), all over the city
  for (const b of G.REVERE_CITY.buildings) {
    const [xs, zs] = [b.p.map((p) => p[0]), b.p.map((p) => p[1])];
    grid.add({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts: b.p });
  }
  const r = dice(7);
  let [asked, wrong, stopped] = [0, 0, 0];
  for (let i = 0; i < 20000; i++) {
    const [x, z] = [-2200 + r() * 3000, -800 + r() * 3200];
    const [yaw, far] = [r() * 7, 5 + r() * 130];
    const [bx, bz] = [x + Math.sin(yaw) * far, z - Math.cos(yaw) * far];
    const y = G.getTerrainHeight(x, z) + 1.6;
    const got = grid.reach(x, y, z, G.wayOf(yaw, 0, { x: 0, y: 0, z: 0 }), far);
    asked++;
    if (got < far) stopped++;
    if (got < far - 0.001 !== grid.between(x, y, z, bx, y, bz)) wrong++;
  }
  check(wrong <= 2 && stopped > 2000, 'as between() has it, all over the city', `${wrong} of ${asked} differ, ${stopped} were stopped`);
}

console.log('Places without guns');
{
  const all = [...G.REVERE_BASKETBALL_COURTS, ...G.REVERE_TENNIS_COURTS, ...G.PLAYGROUNDS];
  check(all.every((c) => G.gunFree(c.x, c.z)), `every court and playground (${all.length})`);
  const schools = Object.values(G.SCHOOL_SITES).map(({ at }) => ({ x: at[0], z: at[1] }));
  const built = G.REVERE_CITY.buildings.filter((b) => b.bk === 'school');
  // Some of a yard may be nearer to a court or a playground, which is as good
  check(schools.every((s) => G.gunFree(s.x, s.z)) && built.every((b) => b.p.every(([x, z]) => G.gunFree(x, z) && G.gunFree(x + 20, z) && G.gunFree(x, z - 20))), `every school and what is around it (${built.length} buildings)`);
  const open = [[-1490, 1300], [926, -445], [285, 700], [G.RANGE.x, G.RANGE.z]];
  check(open.every(([x, z]) => G.gunFree(x, z) === null), 'but not Broadway, the beach, Wonderland or the range', open.map(([x, z]) => G.gunFree(x, z)).join(' '));
  const start = performance.now();
  for (let i = 0; i < 2000; i++) G.gunFree(-2000 + i, 500);
  check(performance.now() - start < 400, 'asking takes no time', `${((performance.now() - start) / 2).toFixed(1)} µs`);
}

console.log('The range');
{
  const height = (x, z) => G.getTerrainHeight(x, z);
  const round = new G.RangeRound(height);
  const spots = [[0, 0], [G.RANGE_CAR.ahead, G.RANGE_CAR.right], ...G.TARGETS.map((t) => [t.ahead, t.right]), ...G.CONTAINERS.map((c) => [c.ahead, c.right]), ...G.BARRIERS.map((b) => [b.ahead, b.right])];
  const at = spots.map(([a, r]) => G.onRange(a, r));
  const highs = at.map(({ x, z }) => height(x, z));
  check(Math.max(...highs) - Math.min(...highs) < 0.5, 'the ground is level', `${(Math.max(...highs) - Math.min(...highs)).toFixed(2)} m`);
  check(at.every(({ x, z }) => !grid.touches(x, z, 3) && G.pastMapEnd(x, z) < -40), 'nothing of the city stands in it');
  const roads = new G.RoadClearanceGrid();
  check(at.every(({ x, z }) => roads.minCurbClearance(x, z) > 1.5), 'nor does a street go through', Math.min(...at.map(({ x, z }) => roads.minCurbClearance(x, z))).toFixed(1));
  const trees = G.mappedTrees().filter((t) => Math.hypot(t.x - G.RANGE.x, t.z - G.RANGE.z) < 70).map((t) => {
    const [dx, dz] = [t.x - G.RANGE.x, t.z - G.RANGE.z];
    const [s, c] = [Math.sin(G.RANGE.heading), Math.cos(G.RANGE.heading)];
    return { ahead: dx * s - dz * c, right: dx * c + dz * s, r: t.r };
  }).filter((t) => t.ahead > -9 && t.ahead < 50 && Math.abs(t.right) < 15 + t.r);
  check(trees.length === 0, 'and no tree is in the way', trees.map((t) => `${t.ahead.toFixed(0)},${t.right.toFixed(0)}`).join(' '));

  // Somebody who stands at the start and aims at one after the other
  const from = { x: G.RANGE.x, y: height(G.RANGE.x, G.RANGE.z) + 1.6, z: G.RANGE.z };
  const low = G.BARRIERS.map((b) => ({ ...G.onRange(b.ahead, b.right), b }));
  const play = (off, fps, seed) => {
    const r = dice(seed);
    round.again();
    let t = 0;
    let guard = 0;
    while (round.state !== 'over' && guard++ < 4000) {
      const next = round.targets.find((o) => o.up);
      // Swinging over takes a while, then a shot every third of a second
      const wait = Math.round((guard === 1 || next.hits === 0 ? 0.55 : 0.33) * fps);
      for (let i = 0; i < wait; i++) round.update(1 / fps);
      t += wait / fps;
      const m = next.mark;
      const [dx, dy, dz] = [m.x - from.x, m.y - from.y, m.z - from.z];
      const way = G.wayOf(Math.atan2(dx, -dz) + (r() - 0.5) * off, Math.atan2(dy, Math.hypot(dx, dz)) + (r() - 0.5) * off, { x: 0, y: 0, z: 0 });
      round.shot();
      const struck = round.strikes(from, way, G.PISTOL.reach, 0);
      if (struck) round.hit(struck);
    }
    return { seconds: round.seconds, accuracy: round.accuracy, over: round.state === 'over', t };
  };
  const good = play(0.004, 60, 1);
  const shaky = play(0.035, 60, 2);
  check(good.over && good.accuracy === 1 && Math.abs(good.seconds - good.t) < 1, 'all ten can be hit from the start', `${good.seconds.toFixed(1)} s`);
  check(shaky.over && shaky.accuracy < 0.95 && shaky.seconds > good.seconds, 'a shaky hand takes longer', `${shaky.seconds.toFixed(1)} s, ${Math.round(shaky.accuracy * 100)}%`);
  for (let i = 0; i < 60 * 5; i++) round.update(1 / 60);
  check(round.state === 'ready' && round.left === round.targets.length && round.targets.every((o) => o.down === 0), 'then they all get up again');
  check(round.strikes(from, G.wayOf(G.RANGE.heading + Math.PI, 0, { x: 0, y: 0, z: 0 }), 100, 0) === null, 'nothing is hit behind the player');
  check(G.partAt('board', 0, 1.72, 0) === 'head' && G.partAt('board', 0.2, 1.3, 0) === 'chest' && G.partAt('board', 0.2, 1.72, 0) === null && G.partAt('board', 0, 0.4, 0) === null, 'the head, the chest, and nothing beside them');
  // Barriers are low enough to shoot over
  const yard = new G.SpatialColliderGrid();
  for (const { x, z } of low) yard.add({ minX: x - 1.6, maxX: x + 1.6, minZ: z - 1.6, maxZ: z + 1.6, pts: [[x - 1.6, z - 1.6], [x + 1.6, z - 1.6], [x + 1.6, z + 1.6], [x - 1.6, z + 1.6]], top: G.BARRIER.high });
  const hidden = round.targets.filter(({ mark: m }) => {
    const far = Math.hypot(m.x - from.x, m.y - from.y, m.z - from.z);
    return yard.reach(from.x, from.y, from.z, { x: (m.x - from.x) / far, y: (m.y - from.y) / far, z: (m.z - from.z) / far }, far) < far - 0.01;
  });
  check(hidden.length === 0, 'and no barrier hides one', hidden.map((o) => o.spot.ahead).join(' '));
}

console.log(failures ? `verify:aim FAILED (${failures})` : 'verify:aim PASSED');
if (failures) process.exitCode = 1;
