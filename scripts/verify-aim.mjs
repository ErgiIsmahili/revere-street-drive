/**
 * Aiming and shooting (src/game/aim.ts, rangeRound.ts) with every gun (src/data/guns.ts), without a browser: that the view turns the same at any speed of the phone,
 * how much a thumb is helped, how quickly the gun shoots, what stops a bullet, and that the range is a place where all of it works.
 *
 *   npm run verify:aim
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { loadGame } from './traffic-map.mjs';

const G = await loadGame(`
  export * from './src/game/aim';
  export * from './src/game/rangeRound';
  export * from './src/data/guns';
  export * from './src/game/gunMoves';
  export { holdLong } from './src/game/gunHold';
  export { GUN_FITS } from './src/data/gunFits';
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
const [PISTOL, SHOTGUN] = ['pistol', 'shotgun'].map(G.gunInfo);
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
    const gun = new G.Trigger(PISTOL);
    let shots = 0;
    for (let i = 0; i < fps * 60; i++) if (gun.update(1 / fps, true, true)) shots++;
    return shots;
  });
  check(Math.max(...perMinute) - Math.min(...perMinute) <= 6, 'held down, it shoots as often at any number of frames', perMinute.join(', '));
  const gun = new G.Trigger(PISTOL);
  let taps = 0;
  for (let i = 0; i < 60; i++) {
    if (i % 10 === 0) gun.press();
    if (gun.update(1 / 60, false, true)) taps++;
  }
  check(taps === 6, 'quick taps each count', String(taps));
  const empty = new G.Trigger(PISTOL);
  let first = 0;
  for (let i = 0; i < 60 * 3.2; i++) if (empty.update(1 / 60, true, true)) first++;
  check(first === PISTOL.rounds && empty.loading > 0, 'after the last round it loads by itself', `${first} shots`);
  for (let i = 0; i < 60 * 1.5; i++) empty.update(1 / 60, false, true);
  check(empty.rounds === PISTOL.rounds && empty.loading === 0, 'and is full again');
  const low = new G.Trigger(PISTOL);
  low.press();
  check(!low.update(1 / 60, true, false) && low.rounds === PISTOL.rounds, 'nothing goes off while it is lowered');
}

console.log('Every gun');
{
  const drops = (gun, far) => Math.ceil(G.TAKES / (G.damageAt(gun, far) * gun.pellets));
  for (const gun of G.GUNS) {
    const counts = [25, 30, 60, 144].map((fps) => {
      const trigger = new G.Trigger(gun);
      let shots = 0;
      // As long as a magazine lasts, or a minute's worth of single shots
      for (let i = 0; i < fps * gun.held * (gun.rounds - 1); i++) if (trigger.update(1 / fps, true, true)) shots++;
      return shots;
    });
    check(Math.max(...counts) - Math.min(...counts) <= 2, `the ${gun.name} shoots as often on a slow phone as on a fast one`, `${counts.join(', ')} of ${gun.rounds}`);
    // Somebody holds the trigger, and how far that carries the view off, without pulling against it
    const aim = new G.Aim(dice(6));
    aim.gun = gun;
    const trigger = new G.Trigger(gun);
    let [top, open] = [0, 0];
    for (let i = 0; i < 60 && trigger.loading === 0; i++) {
      if (trigger.update(1 / 60, true, true)) aim.kick();
      aim.update(1 / 60, now({ shooting: true }));
      [top, open] = [Math.max(top, aim.lookPitch), Math.max(open, aim.stray)];
    }
    check(deg(top) > 0.4 && deg(top) < 6, '  it kicks, and can still be held on somebody', `${deg(top).toFixed(1)} degrees up after a second, ${(Math.tan(open) * 2000).toFixed(0)} cm wide at 20 m, ${[5, 20, 50].map((m) => drops(gun, m)).join('/')} hits at 5/20/50 m`);
    aim.gun = gun;
    for (let i = 0; i < 200; i++) aim.update(1 / 60, now({ zoomed: true }));
    const zoomed = aim.stray;
    for (let i = 0; i < 200; i++) aim.update(1 / 60, now());
    check(zoomed < aim.stray && gun.least <= 1 && gun.full < gun.far && gun.far <= gun.reach && gun.tapped <= gun.held, '  and aiming makes it surer');
  }
  // Against somebody with all of their 100
  const time = (gun, far) => (Math.ceil(100 / (G.damageAt(gun, far) * gun.pellets)) - 1) * gun.held;
  const best = (guns, far) => guns.map((g) => [g.id, time(g, far)]).sort((a, b) => a[1] - b[1])[0][0];
  const times = [4, 14, 80, 150].map((far) => `${far} m: ${G.GUNS.map((g) => time(g, far).toFixed(2)).join('/')}`).join(', ');
  check([4, 14, 80].map((far) => best(G.GUNS, far)).join() === 'shotgun,assault,battle', 'nothing beats the shotgun close up, the assault rifle a little further away, and the battle rifle far away', times);
  check(best(G.GUNS.filter((g) => g.price < 9000), 14) === 'smg', 'and until the assault rifle, the SMG');
  check(G.GUNS.every((g) => time(g, 4) > 0 || g === SHOTGUN), 'only the shotgun up close drops somebody with one shot to the chest');
  check(G.GUNS.filter((g) => g.scope).every((g) => g.stray.still * g.stray.aiming < 0.0009 && g.stray.still > 0.01 && g.zoom <= 0.5), 'a scope is sure at any distance, and without it such a gun is not');
  // Each is worth its price for something
  const good = [(g) => 1 / (time(g, 10) + 0.01), (g) => 1 / (time(g, 80) + 0.01), (g) => g.damage * g.pellets, (g) => g.full, (g) => 1 / g.held, (g) => (g.quiet ? 1 : 0)];
  const idle = G.GUNS.slice(1).filter((g, i) => !good.some((of) => G.GUNS.slice(0, i + 1).every((cheaper) => of(cheaper) < of(g))));
  check(idle.length === 0 && G.GUNS.every((g, i) => i === 0 || g.price > G.GUNS[i - 1].price), 'each is better at something than all that cost less', idle.map((g) => g.name).join(', '));
  check(drops(PISTOL, 5) === 2 && G.damageAt(SHOTGUN, 40) * 8 < G.TAKES, 'the pistol takes two to drop a board, and a shotgun does little across a street');
  const other = new G.Trigger(SHOTGUN);
  other.rounds = 2;
  other.reload();
  other.update(1, false, true);
  other.rest();
  check(other.loading === 0 && other.rounds === 2, 'a gun that is put away while loading is not loaded');
  other.reload();
  other.fill();
  check(other.loading === 0 && other.rounds === SHOTGUN.rounds, 'with the test command nobody has to load');
}

console.log('Keys');
{
  const all = G.GUNS.map((g) => g.id);
  const go = (key, guns, inHand) => G.pressed(key, guns, inHand)?.id ?? null;
  check(new Set(G.GUNS.map(G.keyOf)).size === 5 && G.GUNS.every((g) => G.keyOf(g) >= 1), 'every gun is on one of the keys 1 to 5');
  check(go(1, ['pistol'], 'pistol') === null && go(1, ['pistol'], 'smg') === 'pistol' && go(2, ['pistol'], 'pistol') === 'smg', 'a key takes a gun out, puts it away again, or says which one there is to buy');
  const round = [];
  for (let i = 0, at = 'smg'; i < 4; i++) round.push((at = go(4, all, at)));
  check(round.join() === 'assault,rifle,battle,assault' && go(5, ['hunter', 'sniper'], 'hunter') === 'sniper', 'or goes through those of its kind', round.join(' '));
}

console.log('In both hands');
{
  const turned = ([x, y, z], a) => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
  const m = ([along, up]) => [along / 100, up / 100];
  for (const gun of G.GUNS.filter((g) => g.hands === 2)) {
    const fit = G.GUN_FITS[gun.id];
    const hold = { fore: m(fit.fore), well: m(fit.well), bolt: m(fit.bolt), stock: fit.stock / 100, shells: gun.pellets > 1, pump: 0, jolt: gun.kick.up / PISTOL.kick.up };
    let [far, jump, nan] = [0, 0, false];
    let last = null;
    const pose = (more) => {
      const now = { raised: 1, kick: 0, up: 0, load: null, stride: 0, bounce: 0, ...more };
      const p = G.holdLong(hold, now);
      // The chest turns while the gun is up, which brings the left shoulder forward
      for (const [hand, x] of [[p.right, 0.19], [p.left, -0.19]]) {
        const shoulder = turned([x, 1.5, 0], -0.46 * now.raised);
        far = Math.max(far, Math.hypot(...hand.at.map((v, i) => v - shoulder[i])));
        nan ||= [...hand.at, ...hand.elbow, ...hand.fingers, ...hand.palm].some((v) => !Number.isFinite(v));
      }
      if (last) jump = Math.max(jump, Math.hypot(...p.left.at.map((v, i) => v - last[i])));
      last = p.left.at;
    };
    for (let i = 0; i <= 40; i++) pose({ up: -0.9 + i * 0.05 });
    last = null;
    for (let i = 0; i <= 60; i++) pose({ raised: i / 60, stride: i / 4, bounce: 1.3 });
    last = null;
    for (let i = 0; i <= gun.reload * 60; i++) pose({ load: i / (gun.reload * 60) });
    // An arm is about 0.6 m long from the shoulder to the wrist
    check(!nan && far < 0.62 && jump < 0.09, `the arms are long enough for the ${gun.name}, carried, raised and while loading`, `${far.toFixed(2)} m at most, ${(jump * 100).toFixed(1)} cm from frame to frame`);
  }
  check(G.magazineAt(null) === 0 && G.magazineAt(0) === 0 && G.magazineAt(0.3) === null && G.magazineAt(1) === 0, 'the magazine comes out and goes back in');
  const bolt = [0, 0.4, 0.65, 0.88, 1.05].map(G.boltAt);
  const last = (works) => G.WORKING_CLICKS[works].at(-1);
  check(G.pumpAt(0) === 0 && G.pumpAt(0.39) === 1 && G.pumpAt(SHOTGUN.held) === 0 && last('pump') < SHOTGUN.tapped, 'the pump is back in front before the next shot');
  check(bolt[0].turn === 0 && bolt[1].turn > 0.3 && bolt[1].back === 0 && bolt[2].back === 1 && bolt[3].turn === 1 && bolt[3].back === 0 && bolt[4].turn === 0 && G.GUNS.every((g) => g.works !== 'bolt' || last('bolt') < g.tapped), 'a bolt turns up, comes back, goes forward and turns down again before the next shot');
}

console.log('Their models');
{
  const folder = new URL('../public/models/guns/', import.meta.url);
  const ids = G.GUNS.map((g) => g.id);
  const files = readdirSync(folder).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4));
  check([...files].sort().join() === [...ids].sort().join() && Object.keys(G.GUN_FITS).sort().join() === [...ids].sort().join(), 'each gun has its file, and no file is left over', `${files.length}`);
  const credits = readFileSync(new URL('../public/models/CREDITS.md', import.meta.url), 'utf8');
  const wrong = [];
  let [large, all] = [0, 0];
  const lengths = {};
  for (const id of ids) {
    const fit = G.GUN_FITS[id];
    const raw = readFileSync(new URL(`${id}.glb`, folder));
    const json = JSON.parse(raw.toString('utf8', 20, 20 + raw.readUInt32LE(12)));
    const names = new Set(json.nodes.map((n) => n.name));
    const picture = new URL(`thumbs/${id}.webp`, folder);
    const info = G.gunInfo(id);
    const [from, to, low, high] = fit.box;
    lengths[id] = to - from;
    large = Math.max(large, raw.length);
    all += raw.length;
    const say = (ok, what) => ok || wrong.push(`${id}: ${what}`);
    say(raw.length === fit.bytes, `${fit.bytes} bytes are noted, but it has ${raw.length}`);
    say(names.has('body') && (names.has('mag') || info.pellets > 1), 'no body or no magazine');
    say(!info.works || (info.works === 'pump' ? names.has('pump') && fit.pump > 5 : names.has('slide') && fit.slide > 5), 'nothing to work by hand');
    say(existsSync(picture) && statSync(picture).size > 3000 && fit.picture?.[0] > 600, 'no small picture');
    say(json.asset.extras?.source && json.asset.extras?.author && json.asset.extras?.license, 'nobody is named as its maker');
    say(credits.includes(`guns/${id}.glb`) && credits.includes(json.asset.extras?.source), 'not in CREDITS.md');
    say(from < 0 && low < 0 && high > 0 && Math.abs(fit.muzzle[0] - to) < 3 && fit.muzzle[1] > 0 && fit.muzzle[1] < high, 'the muzzle is not at its front end');
    say(info.hands === 1 ? !fit.fore : fit.fore[0] > 15 && Math.abs(fit.stock + from) < 3, 'the hands are not on it');
  }
  check(wrong.length === 0, 'made as they should be, and with their makers named', wrong.join('; '));
  check(large < 900_000 && all < 7_000_000, 'and small enough for a phone', `${(large / 1e6).toFixed(2)} MB at most, ${(all / 1e6).toFixed(1)} MB for all of them`);
  check(lengths.pistol < 21 && lengths.magnum < 30 && lengths.smg < 75 && lengths.rifle < 90 && lengths.sniper < 125 && lengths.sniper > lengths.rifle, 'as long as they should be', Object.entries(lengths).map(([id, cm]) => `${id} ${cm.toFixed(0)}`).join(', ') + ' cm');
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
      const wait = Math.round((guard === 1 || next.hurt === 0 ? 0.55 : 0.33) * fps);
      for (let i = 0; i < wait; i++) round.update(1 / fps);
      t += wait / fps;
      const m = next.mark;
      const [dx, dy, dz] = [m.x - from.x, m.y - from.y, m.z - from.z];
      const way = G.wayOf(Math.atan2(dx, -dz) + (r() - 0.5) * off, Math.atan2(dy, Math.hypot(dx, dz)) + (r() - 0.5) * off, { x: 0, y: 0, z: 0 });
      round.shot();
      const struck = round.strikes(from, way, PISTOL.reach, 0);
      if (struck) round.hit([struck], PISTOL);
    }
    return { seconds: round.seconds, accuracy: round.accuracy, over: round.state === 'over', t };
  };
  const good = play(0.004, 60, 1);
  const shaky = play(0.035, 60, 2);
  check(good.over && good.accuracy === 1 && Math.abs(good.seconds - good.t) < 1, 'all ten can be hit from the start', `${good.seconds.toFixed(1)} s`);
  check(shaky.over && shaky.accuracy < 0.95 && shaky.seconds > good.seconds, 'a shaky hand takes longer', `${shaky.seconds.toFixed(1)} s, ${Math.round(shaky.accuracy * 100)}%`);
  for (let i = 0; i < 60 * 5; i++) round.update(1 / 60);
  check(round.state === 'ready' && round.left === round.targets.length && round.targets.every((o) => o.down === 0), 'then they all get up again');
  // The far ones, for whoever has a scope
  const long = round.all.filter((o) => o.far);
  const seen = long.map((o) => {
    const m = o.mark;
    const far = Math.hypot(m.x - from.x, m.y - from.y, m.z - from.z);
    const way = { x: (m.x - from.x) / far, y: (m.y - from.y) / far, z: (m.z - from.z) / far };
    const struck = round.strikes(from, way, far + 5, 0);
    return { far, free: grid.reach(from.x, from.y, from.z, way, far) >= far - 0.01 && G.toGround(from, way, far, height) >= far - 0.6, hit: struck?.target === o, ok: !grid.touches(o.x, o.z, 2) && roads.minCurbClearance(o.x, o.z) > 1.5 && G.pastMapEnd(o.x, o.z) < -40 };
  });
  check(seen.length === 3 && seen.every((s) => s.free && s.hit && s.ok) && seen[2].far > 160 && seen[2].far < G.gunInfo('silent').reach, 'three more stand far out, with nothing in the way', seen.map((s) => `${s.far.toFixed(0)} m`).join(', '));
  const scoped = G.gunInfo('sniper');
  const misses = Math.atan(0.19 * 5 / seen[2].far);
  check(scoped.stray.still * scoped.stray.aiming < misses, 'and through a scope they can be hit every time', `${(scoped.stray.still * scoped.stray.aiming * seen[2].far * 100).toFixed(0)} cm off at most`);
  round.again();
  round.shot(true);
  check(round.state === 'ready' && round.hit([{ target: long[0], part: 'plate', far: 80 }], scoped) === 1 && !long[0].up && round.left === round.targets.length && round.hits === 0, 'they are not part of a round');
  for (let i = 0; i < 60 * 5; i++) round.update(1 / 60);
  check(long[0].up && long[0].down === 0, 'and get up again');
  // A shotgun hits one board several times, and may drop two
  round.again();
  round.shot();
  const boards = round.targets.filter((o) => o.spot.kind !== 'plate');
  const near = (target) => ({ target, part: 'chest', far: 6 });
  check(round.hit([...Array(5).fill(near(boards[0])), ...Array(3).fill(near(boards[1]))], SHOTGUN) === 1 && round.hits === 1 && boards[1].hurt === 48, 'the pellets of one shot count together, as one hit');
  round.again();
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
