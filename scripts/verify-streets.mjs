/**
 * Checks that the streets connect (src/game/streetNetwork.ts), without a browser.
 *
 *   npm run verify:streets             add -- --list to see the streets that need special treatment
 *
 * Fails if streets that touch are not joined, or if there is no way between two places in the city.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-streets-'));
const out = join(tmp, 'streets.mjs');
buildSync({
  stdin: {
    contents: `export * from './src/game/streetNetwork'; export { REVERE_CITY, REVERE_LANDMARKS } from './src/data/revereCity';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
const { StreetNetwork, joinStreets, REVERE_CITY, REVERE_LANDMARKS } = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

const { roads, meta } = REVERE_CITY;
const nameOf = (i) => (i < 0 ? 'turnaround' : roads[i].n || 'ramp');
const report = {};

const before = JSON.stringify(roads);
const joined = joinStreets(roads);
const again = joinStreets(joined);
report['missing junctions added'] = joined.reduce((n, r, i) => n + r.p.length - roads[i].p.length, 0);
report['touching streets still apart'] = again.filter((r, i) => r !== joined[i]).length;
report['map data left as it was'] = JSON.stringify(roads) === before;

// 16 m in from the edge is where the car is stopped (carController.ts)
const net = new StreetNetwork(roads, meta.worldW / 2 - 16, meta.worldD / 2 - 16);
const survey = net.survey();
report['streets that connect both ways %'] = +((survey.reachable / survey.total) * 100).toFixed(2);
report['one-way streets opened both ways m'] = Math.round(survey.against.reduce((n, s) => n + s.len, 0));
report['turnarounds at the edge of the map'] = survey.turnarounds.length;

/** What is wrong with a route, if anything. */
const flaw = (r, a, b) => {
  if (!r) return 'no way there';
  const { points: p, roads: on } = r;
  if (on.length !== p.length - 1) return 'steps do not match points';
  const [s, e] = [p[0], p[p.length - 1]];
  if (Math.hypot(s[0] - a.x, s[1] - a.z) > 0.01 || Math.hypot(e[0] - b.x, e[1] - b.z) > 0.01) return 'wrong start or end';
  for (let i = 1; i < p.length; i++) {
    if (on[i - 1] < 0) continue;
    // Every step has to lie on the street it says it is on
    const mx = (p[i][0] + p[i - 1][0]) / 2;
    const mz = (p[i][1] + p[i - 1][1]) / 2;
    const pts = joined[on[i - 1]].p;
    let d = Infinity;
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1];
      const ex = pts[k][0] - ax;
      const ez = pts[k][1] - az;
      const t = Math.max(0, Math.min(1, ((mx - ax) * ex + (mz - az) * ez) / Math.max(1e-9, ex * ex + ez * ez)));
      d = Math.min(d, Math.hypot(mx - ax - ex * t, mz - az - ez * t));
    }
    if (d > 0.3) return `leaves ${nameOf(on[i - 1])} by ${d.toFixed(1)} m`;
  }
  return null;
};

const flaws = [];
const times = [];
const detours = [];
let trips = 0;
const drive = (a, b, label) => {
  const t = performance.now();
  const r = net.route(a, b);
  times.push(performance.now() - t);
  trips++;
  const wrong = flaw(r, a, b);
  if (wrong) flaws.push(`${label()}: ${wrong}`);
  else {
    const line = Math.hypot(a.x - b.x, a.z - b.z);
    if (line > 200) detours.push(r.length / line);
  }
};
const stops = REVERE_LANDMARKS.map((l) => ({ name: l.name, spot: net.nearest(l.x, l.z) }));
for (const a of stops) for (const b of stops) if (a !== b) drive(a.spot, b.spot, () => `${a.name} to ${b.name}`);
let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const anywhere = () => {
  const r = roads[Math.floor(random() * roads.length)];
  const [x, z] = r.p[Math.floor(random() * r.p.length)];
  return net.nearest(x + random() * 30 - 15, z + random() * 30 - 15);
};
for (let i = 0; i < 2000; i++) {
  const a = anywhere();
  const b = anywhere();
  drive(a, b, () => `${nameOf(a.road)} to ${nameOf(b.road)}`);
}
times.sort((a, b) => a - b);
detours.sort((a, b) => a - b);
report['trips tried'] = trips;
report['trips that work %'] = +(((trips - flaws.length) / trips) * 100).toFixed(2);
report['typical route vs straight line'] = +detours[detours.length >> 1].toFixed(2);
report['median ms to find a route'] = +times[times.length >> 1].toFixed(2);
report['slowest ms'] = +times[times.length - 1].toFixed(1);
console.table(report);

if (process.argv.includes('--list')) {
  const names = (ids) => [...new Set(ids.map(nameOf))].sort().join(', ');
  console.log(`Not connected to the rest: ${names(survey.cutOff)}`);
  console.log(`One-way, but opened both ways: ${names(survey.against.map((s) => s.road))}`);
  for (const t of survey.turnarounds) console.log(`Turnaround: ${t.from.map(Math.round)} to ${t.to.map(Math.round)}`);
}
const limits = [
  ['touching streets still apart', (v) => v === 0, '0'],
  ['map data left as it was', (v) => v, 'true'],
  ['streets that connect both ways %', (v) => v >= 99.3, 'at least 99.3'],
  ['one-way streets opened both ways m', (v) => v <= 900, 'at most 900'],
  ['trips that work %', (v) => v === 100, '100'],
];
const failed = limits.filter(([k, ok]) => !ok(report[k]));
for (const [k, , want] of failed) console.error(`FAILED  ${k}: ${report[k]}, wanted ${want}`);
for (const f of flaws.slice(0, 10)) console.error(`  ${f}`);
console.log(failed.length ? 'verify:streets FAILED' : 'verify:streets PASSED');
if (failed.length) process.exitCode = 1;
