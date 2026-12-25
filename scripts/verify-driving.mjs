/**
 * Drives the real handling code (src/game/easyDriving.ts) over the game's own streets, without a browser.
 *
 *   npm run verify:driving
 *
 * Fails if the easy handling stops being easy: hands-off cars leaving the street, taps that throw the
 * car across the road, steering that gets twitchy at speed, or turns that come late or not at all.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-driving-'));
const out = join(tmp, 'driving.mjs');
buildSync({
  stdin: {
    contents: `export * from './src/game/easyDriving'; export { joinStreets } from './src/game/streetNetwork'; export { REVERE_CITY } from './src/data/revereCity'; export { drivesWith } from './src/game/joystick';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
const { RoadGuide, REVERE_CITY, drivesWith, joinStreets, createEasyState, stepEasyDriving } = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

const DT = 1 / 60;
const MPH = 2.23694;
const CARS = {
  porsche: { accel: 34, maxSpeed: 91.6, grip: 9.8, isBicycle: false },
  mclaren: { accel: 36, maxSpeed: 97.0, grip: 10.0, isBicycle: false }, // the fastest
  ferrari: { accel: 33, maxSpeed: 88.5, grip: 9.6, isBicycle: false }, // the car everybody starts in
  camry: { accel: 21, maxSpeed: 60.4, grip: 8.8, isBicycle: false },
};
const keys = (o = {}) => ({ forward: false, backward: false, left: false, right: false, handbrake: false, ...o });
const start = (x, z, heading, mph) => {
  const s = createEasyState();
  Object.assign(s, { x, z, heading, vx: (Math.sin(heading) * mph) / MPH, vz: (-Math.cos(heading) * mph) / MPH });
  return s;
};
const step = (s, k, car, guide, boost = false) => {
  stepEasyDriving(s, k, car, boost, 0, guide, DT);
  s.x += s.vx * DT;
  s.z += s.vz * DT;
};
const mph = (s) => Math.hypot(s.vx, s.vz) * MPH;
const median = (a) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];
const pct = (a, p) => [...a].sort((q, r) => q - r)[Math.floor(a.length * p)];

const report = {};
for (const [name, car] of Object.entries(CARS)) {
  let s = start(0, 0, 0, 0);
  let t = 0;
  while (mph(s) < 60 && t < 20) { step(s, keys({ forward: true }), car, null); t += DT; }
  report[`${name} 0-60 s`] = +t.toFixed(1);
  for (let i = 0; i < 1800; i++) step(s, keys({ forward: true }), car, null);
  report[`${name} top mph`] = Math.round(mph(s));
  s = start(0, 0, 0, 60);
  t = 0;
  while (mph(s) > 1 && t < 20) { step(s, keys({ backward: true }), car, null); t += DT; }
  report[`${name} 60-0 m`] = Math.round(-s.z);
}
for (const v of [30, 60, 90]) {
  const s = start(0, 0, 0, v);
  for (let i = 0; i < 60; i++) {
    step(s, keys({ right: i * DT < 0.15, forward: false }), CARS.ferrari, null);
    const k = v / MPH / Math.hypot(s.vx, s.vz); s.vx *= k; s.vz *= k;
  }
  report[`tap at ${v} mph moves m`] = +s.x.toFixed(1);
}

// Hands off the wheel, foot flat, from every named street: does the car hold the road?
const streets = joinStreets(REVERE_CITY.roads); // as the game does
const guide = new RoadGuide(streets);
const roads = streets.filter((r) => r.n && r.p.length >= 2);
let held = 0;
let total = 0;
let offSeconds = 0;
let seconds = 0;
const speeds = [];
const pulls = [];
const wiggles = [];
const worst = [];
for (const r of roads) {
  const [a, b] = r.p;
  const h = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
  const s = start(a[0] + (b[0] - a[0]) * 0.3, a[1] + (b[1] - a[1]) * 0.3, h, 30);
  guide.release();
  let off = false;
  let lastYaw = 0;
  let t = 0;
  for (; t < 40; t += DT) {
    step(s, keys({ forward: true }), CARS.ferrari, guide);
    if (guide.roadIdx < 0) break;
    if (guide.pathEndsWithin(6)) break; // reached a dead end
    const d = guide.edgeDistance(s.x, s.z);
    seconds += DT;
    if (d > -0.6) offSeconds += DT;
    if (d > 0.4) { off = true; break; }
    const v = Math.hypot(s.vx, s.vz);
    speeds.push(v * MPH);
    pulls.push((v * Math.abs(s.yaw)) / 9.81);
    wiggles.push(Math.abs(s.yaw - lastYaw) / DT * v / 9.81);
    lastYaw = s.yaw;
  }
  if (t < 1) continue;
  total++;
  if (!off) held++;
  else worst.push([r.n, Math.round(s.x), Math.round(s.z), Math.round(mph(s)), +t.toFixed(1)]);
}
report['streets driven hands-off'] = total;
report['stayed on the road %'] = +((held / total) * 100).toFixed(1);
report['time near or past the edge %'] = +((offSeconds / seconds) * 100).toFixed(2);
report['median mph'] = Math.round(median(speeds));
report['90th pct mph'] = Math.round(pct(speeds, 0.9));
report['99th pct cornering g'] = +pct(pulls, 0.99).toFixed(2);
report['99th pct jerk g/s'] = +pct(wiggles, 0.99).toFixed(1);

// Turning: foot flat, press toward a side street this long before the corner. Does the car take it, and how soon?
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const headingOf = (a, b) => Math.atan2(b[0] - a[0], -(b[1] - a[1]));
const lengthFrom = (r, i, dir) => {
  let sum = 0;
  for (; r.p[i + dir]; i += dir) sum += Math.hypot(r.p[i + dir][0] - r.p[i][0], r.p[i + dir][1] - r.p[i][1]);
  return sum;
};
const meets = new Map();
for (const r of roads) {
  r.p.forEach((p, i) => {
    const k = `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
    if (!meets.has(k)) meets.set(k, []);
    meets.get(k).push([r, i]);
  });
}
const corners = [];
for (const here of meets.values()) {
  for (const [r, i] of here) {
    if (i === 0 || lengthFrom(r, i, -1) < 80) continue;
    const before = headingOf(r.p[i - 1], r.p[i]);
    for (const [q, j] of here) {
      if (q === r || !q.p[j + 1] || lengthFrom(q, j, 1) < 80) continue;
      const after = headingOf(q.p[j], q.p[j + 1]);
      if (Math.abs(Math.abs(wrap(after - before)) - Math.PI / 2) < 0.3) corners.push({ at: r.p[i], before, after, side: Math.sign(wrap(after - before)), w: q.w });
    }
  }
}
const START = 45;
const steer = (side) => keys({ forward: true, left: side < 0, right: side > 0 });
const holdSpeed = (s, v) => { const k = v / MPH / Math.hypot(s.vx, s.vz); s.vx *= k; s.vz *= k; };
for (const early of [0.3, 0.6, 1.2]) {
  let taken = 0;
  const took = [];
  for (const c of corners) {
    const fx = Math.sin(c.before);
    const fz = -Math.cos(c.before);
    const back = (START / MPH) * 2.6;
    const s = start(c.at[0] - fx * back - fz * 1.8, c.at[1] - fz * back + fx * 1.8, c.before, START);
    guide.release();
    let pressed = 0; // seconds since the press
    let done = false; // key released: the car is round
    let onStreet = 0;
    for (let t = 0; t < 8 && onStreet < 0.8; t += DT) {
      const left = (c.at[0] - s.x) * fx + (c.at[1] - s.z) * fz;
      if (pressed > 0 || left < (START / MPH) * early) pressed += DT;
      else holdSpeed(s, START);
      const off = Math.abs(wrap(c.after - s.heading));
      if (pressed > 0 && off < 0.3) done = true;
      step(s, pressed > 0 && !done ? steer(c.side) : keys({ forward: true }), CARS.ferrari, guide);
      const aside = Math.abs((s.x - c.at[0]) * Math.cos(c.after) + (s.z - c.at[1]) * Math.sin(c.after));
      if (done && off < 0.3 && aside < c.w / 2 + 1) onStreet += DT;
      else onStreet = 0;
      if (onStreet >= 0.8) { taken++; took.push(pressed - onStreet); }
    }
  }
  report[`corner, pressed ${early} s before: taken %`] = Math.round((taken / corners.length) * 100);
  report[`corner, pressed ${early} s before: round in s`] = +median(took).toFixed(2);
}

// Setting off from the middle of a two-way street, as after a jump: the car belongs on the right
let right = 0;
let settled = 0;
for (const r of roads) {
  if (r.ow) continue;
  const i = r.p.findIndex((p, k) => r.p[k + 1] && Math.hypot(r.p[k + 1][0] - p[0], r.p[k + 1][1] - p[1]) > 90);
  if (i < 0) continue;
  const h = headingOf(r.p[i], r.p[i + 1]);
  const s = start(r.p[i][0], r.p[i][1], h, 0);
  guide.release();
  for (let t = 0; t < 4; t += DT) step(s, keys({ forward: mph(s) < 30 }), CARS.ferrari, guide);
  settled++;
  if ((s.x - r.p[i][0]) * Math.cos(h) + (s.z - r.p[i][1]) * Math.sin(h) > 0.8) right++;
}
report['set off from the middle: on the right %'] = Math.round((right / settled) * 100);

// No side street near: holding the wheel must still turn the car, and quickly
const swings = [];
for (const r of roads) {
  if (r.ow) continue;
  const i = r.p.findIndex((p, k) => r.p[k + 1] && Math.hypot(r.p[k + 1][0] - p[0], r.p[k + 1][1] - p[1]) > 130);
  if (i < 0) continue;
  const h = headingOf(r.p[i], r.p[i + 1]);
  const s = start(r.p[i][0] + (r.p[i + 1][0] - r.p[i][0]) * 0.35, r.p[i][1] + (r.p[i + 1][1] - r.p[i][1]) * 0.35, h, START);
  guide.release();
  for (let k = 0; k < 15; k++) { step(s, keys({ forward: true }), CARS.ferrari, guide); holdSpeed(s, START); }
  let t = 0;
  while (t < 5 && Math.abs(wrap(s.heading - h)) < Math.PI / 4) { step(s, steer(-1), CARS.ferrari, guide); t += DT; }
  swings.push(t);
}
report['mid-street, wheel held: 45 degrees in s'] = +median(swings).toFixed(2);

// A thumb on the joystick (src/game/joystick.ts): never quite straight, and it takes a moment to get to where it is meant
const thumb = (seed) => {
  let [angle, t, was] = [0, seed * 1.7, keys()];
  return (meant) => {
    t += DT;
    angle += (meant - angle) * (1 - Math.exp(-DT / 0.05));
    const at = angle + (6 * Math.sin(t * 2.3) + 5 * Math.sin(t * 5.1 + seed)) * (Math.PI / 180);
    was = { ...drivesWith({ x: Math.sin(at), y: Math.cos(at) }, was.left || was.right), handbrake: false };
    return was;
  };
};
{
  let steers = 0;
  let straight = 0;
  let stays = 0;
  let driven = 0;
  roads.forEach((r, n) => {
    if (n % 3) return;
    const [a, b] = r.p;
    const s = start(a[0] + (b[0] - a[0]) * 0.3, a[1] + (b[1] - a[1]) * 0.3, headingOf(a, b), 30);
    const hand = thumb(n);
    guide.release();
    let off = false;
    let t = 0;
    for (; t < 20 && !off; t += DT) {
      const k = hand(0);
      straight++;
      if (k.left || k.right) steers++;
      step(s, k, CARS.ferrari, guide);
      if (guide.roadIdx < 0 || guide.pathEndsWithin(6)) break;
      off = guide.edgeDistance(s.x, s.z) > 0.4;
    }
    if (t < 1) return;
    driven++;
    if (!off) stays++;
  });
  report['joystick up: stays on the road %'] = +((stays / driven) * 100).toFixed(1);
  report['joystick up: steers by accident %'] = +((steers / straight) * 100).toFixed(2);

  let taken = 0;
  const took = [];
  corners.forEach((c, n) => {
    const [fx, fz] = [Math.sin(c.before), -Math.cos(c.before)];
    const back = (START / MPH) * 2.6;
    const s = start(c.at[0] - fx * back - fz * 1.8, c.at[1] - fz * back + fx * 1.8, c.before, START);
    const hand = thumb(n);
    guide.release();
    let [pushed, done, onStreet] = [0, false, 0];
    for (let t = 0; t < 8 && onStreet < 0.8; t += DT) {
      const left = (c.at[0] - s.x) * fx + (c.at[1] - s.z) * fz;
      if (pushed > 0 || left < (START / MPH) * 0.7) pushed += DT;
      else holdSpeed(s, START);
      const off = Math.abs(wrap(c.after - s.heading));
      if (pushed > 0 && off < 0.3) done = true;
      // To the upper corner of the stick, as a thumb does without looking
      step(s, hand(pushed > 0 && !done ? c.side * 0.95 : 0), CARS.ferrari, guide);
      const aside = Math.abs((s.x - c.at[0]) * Math.cos(c.after) + (s.z - c.at[1]) * Math.sin(c.after));
      onStreet = done && off < 0.3 && aside < c.w / 2 + 1 ? onStreet + DT : 0;
      if (onStreet >= 0.8) { taken++; took.push(pushed - onStreet); }
    }
  });
  report['joystick, corner 0.7 s before: taken %'] = Math.round((taken / corners.length) * 100);
  report['joystick, corner 0.7 s before: round in s'] = +median(took).toFixed(2);

  // Without a street around: a little to the side is a wide bend at speed, all the way is a tight one
  const bend = (x, y) => {
    const s = start(0, 0, 0, START);
    for (let i = 0; i < 90; i++) step(s, { ...drivesWith({ x, y }), handbrake: false }, CARS.ferrari, null);
    return { turned: Math.abs(s.heading), mph: mph(s) };
  };
  const [little, much] = [bend(0.38, 0.92), bend(1, 0)];
  report['joystick, a little to the side: degrees in 1.5 s'] = Math.round((little.turned * 180) / Math.PI);
  report['joystick, all the way: degrees in 1.5 s'] = Math.round((much.turned * 180) / Math.PI);
  report['joystick, a little to the side: mph after'] = Math.round(little.mph);
  // Down brakes and then backs up, and from a stand to a side the car gets going
  const s = start(0, 0, 0, START);
  let t = 0;
  while (mph(s) > 1 && t < 9) { step(s, { ...drivesWith({ x: 0.2, y: -0.9 }), handbrake: false }, CARS.ferrari, null); t += DT; }
  report['joystick down: stops in s'] = +t.toFixed(1);
  const from = start(0, 0, 0, 0);
  for (let i = 0; i < 60; i++) step(from, { ...drivesWith({ x: 1, y: -0.1 }), handbrake: false }, CARS.ferrari, null);
  report['joystick to a side from a stand: mph after 1 s'] = Math.round(mph(from));
}
console.table(report);

const limits = [
  ['stayed on the road %', (v) => v >= 98.5, 'at least 98.5'],
  ['time near or past the edge %', (v) => v <= 0.4, 'at most 0.4'],
  ['median mph', (v) => v >= 60, 'at least 60 (easy must not mean slow)'],
  ['99th pct cornering g', (v) => v <= 1.9, 'at most 1.9'],
  ['99th pct jerk g/s', (v) => v <= 5, 'at most 5 (higher feels twitchy)'],
  ['tap at 90 mph moves m', (v) => v <= 1, 'at most 1 (a tap must stay a nudge at speed)'],
  ['corner, pressed 0.3 s before: taken %', (v) => v >= 85, 'at least 85 (a late press must still work)'],
  ['corner, pressed 0.6 s before: taken %', (v) => v >= 90, 'at least 90'],
  ['corner, pressed 1.2 s before: taken %', (v) => v >= 90, 'at least 90'],
  ['corner, pressed 0.6 s before: round in s', (v) => v <= 1, 'at most 1 (higher feels sluggish)'],
  ['set off from the middle: on the right %', (v) => v >= 97, 'at least 97 (the other side is for oncoming cars)'],
  ['mid-street, wheel held: 45 degrees in s', (v) => v <= 1, 'at most 1 (higher feels stuck to the street)'],
  ['joystick up: stays on the road %', (v) => v >= 98.5, 'at least 98.5'],
  ['joystick up: steers by accident %', (v) => v <= 0.5, 'at most 0.5 (a thumb is never quite straight)'],
  ['joystick, corner 0.7 s before: taken %', (v) => v >= 88, 'at least 88'],
  ['joystick, corner 0.7 s before: round in s', (v) => v <= 1.3, 'at most 1.3'],
  ['joystick, all the way: degrees in 1.5 s', (v) => v >= 2 * report['joystick, a little to the side: degrees in 1.5 s'], 'at least twice as many as a little to the side'],
  ['joystick, a little to the side: mph after', (v) => v >= START * 0.9, 'hardly slower than before'],
  ['joystick down: stops in s', (v) => v <= 2.5, 'at most 2.5'],
  ['joystick to a side from a stand: mph after 1 s', (v) => v >= 8, 'at least 8 (it must not feel broken)'],
];
const failed = limits.filter(([k, ok]) => !ok(report[k]));
for (const [k, , want] of failed) console.error(`FAILED  ${k}: ${report[k]}, wanted ${want}`);
console.log(failed.length ? 'verify:driving FAILED' : 'verify:driving PASSED');
if (failed.length) process.exitCode = 1;
if (process.argv.includes('--worst')) console.log(worst.slice(0, 40).map((w) => w.join(' | ')).join('\n'));
