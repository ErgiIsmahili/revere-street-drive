/**
 * Drives the real handling code (src/game/easyDriving.ts) over the game's own streets, without a browser.
 *
 *   npm run verify:driving
 *
 * Fails if the easy handling stops being easy: hands-off cars leaving the street, taps that throw the
 * car across the road, or steering that gets twitchy at speed.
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
    contents: `export * from './src/game/easyDriving'; export { joinStreets } from './src/game/streetNetwork'; export { REVERE_CITY } from './src/data/revereCity';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
const { RoadGuide, REVERE_CITY, joinStreets, createEasyState, stepEasyDriving } = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

const DT = 1 / 60;
const MPH = 2.23694;
const CARS = {
  ferrari: { accel: 33, maxSpeed: 88.5, grip: 9.6, isBicycle: false },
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
console.table(report);

const limits = [
  ['stayed on the road %', (v) => v >= 98.5, 'at least 98.5'],
  ['time near or past the edge %', (v) => v <= 0.4, 'at most 0.4'],
  ['median mph', (v) => v >= 60, 'at least 60 (easy must not mean slow)'],
  ['99th pct cornering g', (v) => v <= 1.9, 'at most 1.9'],
  ['99th pct jerk g/s', (v) => v <= 5, 'at most 5 (higher feels twitchy)'],
  ['tap at 90 mph moves m', (v) => v <= 1, 'at most 1 (a tap must stay a nudge at speed)'],
];
const failed = limits.filter(([k, ok]) => !ok(report[k]));
for (const [k, , want] of failed) console.error(`FAILED  ${k}: ${report[k]}, wanted ${want}`);
console.log(failed.length ? 'verify:driving FAILED' : 'verify:driving PASSED');
if (failed.length) process.exitCode = 1;
if (process.argv.includes('--worst')) console.log(worst.slice(0, 40).map((w) => w.join(' | ')).join('\n'));
