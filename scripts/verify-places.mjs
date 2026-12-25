/**
 * Draws streets all over the city for the loading screen, as public/loading/place.js does it for players who come
 * back, and checks that there is something to see on each, under the right name.
 *
 *   npm run build:places && npm run verify:places
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const folder = join(root, 'public/loading/places');
if (!existsSync(join(folder, 'index.json'))) {
  console.error('public/loading/places/ not found. Run `npm run build:places` first.');
  process.exit(1);
}
await import('../public/loading/place.js');
const { squaresFor, parse, render } = globalThis.reverePlace;
const index = JSON.parse(readFileSync(join(folder, 'index.json'), 'utf8'));
const { roads } = JSON.parse(readFileSync(join(root, 'src/data/revere-city.json'), 'utf8'));

const known = new Map();
let bytes = 0;
const square = (name) => {
  const packed = readFileSync(join(folder, `${name}.bin`));
  bytes += packed.length;
  if (!known.has(name)) {
    const u = gunzipSync(packed);
    known.set(name, parse(u.buffer.slice(u.byteOffset, u.byteOffset + u.length)));
  }
  return known.get(name);
};

const looks = ['day', 'sunset', 'night'];
const vehicles = Object.keys(index.vehicles);
const failures = [];
let [drawn, slowest, most] = [0, 0, 0];
// Every twentieth street that has a name, from its middle on
roads.filter((r) => r.n && r.p.length > 1).forEach((road, i) => {
  if (i % 20) return;
  const at = road.p.length >> 1;
  const [[ax, az], [bx, bz]] = [road.p[at - 1], road.p[at]];
  const spot = { x: (ax + bx) / 2, z: (az + bz) / 2, heading: Math.atan2(bx - ax, az - bz) };
  const where = `${road.n} at ${spot.x.toFixed(0)}, ${spot.z.toFixed(0)}`;
  const fail = (what) => failures.push(`${where}: ${what}`);
  bytes = 0;
  const squares = squaresFor(index, spot).map(square);
  most = Math.max(most, bytes);
  const begun = performance.now();
  const [width, height] = i % 40 ? [390, 700] : [800, 380];
  const a = render(squares, index, { spot, vehicle: vehicles[i % vehicles.length], look: looks[i % 3], width, height, plan: { meters: 440, size: 400 } });
  slowest = Math.max(slowest, performance.now() - begun);
  drawn++;
  if (!a.street) fail('no street name');
  if ([...a.eye, ...a.target, a.fov, a.y].some((v) => !Number.isFinite(v))) fail('the camera is nowhere');
  if (Math.abs(a.eye[1] - a.y) > 12) fail(`the camera is ${(a.eye[1] - a.y).toFixed(1)} m above the street`);
  for (const name of ['line', 'color', 'plan']) {
    const colors = new Set();
    for (let k = 0; k < a[name].length; k += 7) colors.add(a[name][k]);
    if (colors.size < 40) fail(`hardly anything on the ${name} picture`);
  }
});

console.log(`${drawn} streets drawn; at most ${(most / 1024).toFixed(0)} KB to load and ${slowest.toFixed(0)} ms to draw`);
for (const f of failures.slice(0, 20)) console.log(`  ${f}`);
console.log(failures.length ? 'verify:places FAILED' : 'verify:places PASSED');
process.exit(failures.length ? 1 : 0);
