/**
 * Draws every house, shop and apartment building in the city with the game's own code, without a browser,
 * and checks that nothing they are made of stands in the street.
 *
 *   npm run verify:houses              add -- --list to see every building near the edge
 *                                      add -- --at=x,z to see how one building stands
 *
 * Fails if a wall, porch, stair, bay, railing, fence or roof edge of any building is past the curb, if the
 * outline cars bump into is, if a number in its shapes is not one (a field in houseSpecs.json that cannot be), or if a wall takes up a sidewalk that has room beside it. After changing streets
 * or houses, `npm run fit:houses` works out again how each building fits.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { openCity, where } from './draw-houses.mjs';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
/** How far past the curb a corner may be, for rounding. */
const SLACK = 0.05;
/** Paving slips a little under the edge of the asphalt, so no grass shows between them. */
const TUCK = 0.8;

const started = performance.now();
const city = await openCity(arg('root'));
const { buildings } = city;
const standing = buildings.map((b) => city.stands(b));
const site = city.siteOf(buildings.filter((_, i) => standing[i]));
const near = arg('at')?.split(',').map(Number);
const rows = [];
const own = [];
const prints = {};
const broken = [];
buildings.forEach((b, i) => {
  if (!standing[i] || (near && Math.hypot((b.ob ?? b.p[0])[0] - near[0], (b.ob ?? b.p[0])[1] - near[1]) > 4)) return;
  const kind = city.kindOf(b);
  if (kind === 'school') return; // drawn from models of their own
  if (kind === 'own') return void own.push({ b, ...city.measure(b, { bufs: [], cars: [], walls: 0 }) });
  const drawn = city.draw(b, site, 'with');
  rows.push({ b, i, kind, ...city.measure(b, drawn) });
  if (drawn.bufs.some(({ positions, normals, uvs, colors }) => [positions, normals, uvs, colors].some((list) => !list.every(Number.isFinite)))) broken.push(where(b));
  if (arg('prints')) prints[i] = createHash('md5').update(JSON.stringify(drawn.bufs)).digest('hex').slice(0, 12);
});
if (arg('prints')) writeFileSync(arg('prints'), JSON.stringify(prints));
if (arg('rows')) writeFileSync(arg('rows'), JSON.stringify(rows.map(({ b, ...r }) => ({ ...r, name: where(b) }))));

const count = (list, test) => list.filter(test).length;
const inStreet = (r) => r.solid < -SLACK;
const line = (list) => ({
  buildings: list.length,
  'in the street': count(list, inStreet),
  'worst m': Math.min(0, +Math.min(...list.map((r) => r.solid)).toFixed(2)),
  'outline in the street': count(list, (r) => r.outline < -SLACK),
  'paving in the street': count(list, (r) => r.paving < -TUCK),
  'parked in the street': count(list, (r) => r.cars < -SLACK),
  'wall on the sidewalk': count(list, (r) => r.onWalk > 0.1),
  'under 0.6 m left to walk': count(list, (r) => r.left < 0.6),
});
const of = (kind) => rows.filter((r) => r.kind === kind);
console.table({ homes: line(of('home')), 'shops and apartments': line(of('block')), 'large buildings': line(of('large')), all: line(rows) });
if (!near) console.log(`${own.length} brands and landmarks have models of their own; ${count(own, (r) => r.outline < -SLACK)} of their outlines cross the curb`);

const bad = rows.filter((r) => inStreet(r) || r.outline < -SLACK || r.paving < -TUCK).sort((p, q) => Math.min(p.solid, p.outline) - Math.min(q.solid, q.outline));
const show = near ? rows : process.argv.includes('--list') ? rows.filter((r) => r.solid < 0.3 || r.onWalk > 0.1 || r.left < 0.6).sort((p, q) => p.solid - q.solid) : bad.slice(0, 20);
for (const r of show) {
  const m = (v) => (v > 9 ? '-' : v.toFixed(2));
  const at = r.spot ?? { x: r.b.p[0][0], z: r.b.p[0][1], above: 0 };
  console.log(`${r.kind.padEnd(5)} ${m(r.solid).padStart(6)} m  ${where(r.b)}, beside ${city.nameAt(at.x, at.z)} (${at.above.toFixed(1)} m up; walls ${m(r.wall)}, outline ${m(r.outline)}, paving ${m(r.paving)}, left to walk ${m(r.left)}, walls over the sidewalk ${r.onWalk.toFixed(2)})`);
}
// Every roof read from the aerial photo belongs to a building on the map
const roofsAt = JSON.parse(readFileSync(new URL('../src/data/homeRoofs.json', import.meta.url), 'utf8')).at;
const mapped = new Set(city.buildings.flatMap((b) => ((b.was ?? b).ob ? [(b.was ?? b).ob.slice(0, 2).map(Math.round).join()] : [])));
const lost = Object.entries(roofsAt).filter(([at, roof]) => !mapped.has(at) || !/^(?:[gshfbcm][123d]?|\?)z?(?:#[0-9a-f]{6})?$/.test(roof));
console.log(`${Object.keys(roofsAt).length} roofs from the aerial photo, ${lost.length} without a building or not readable ${lost.slice(0, 5).join(' ')}`);
console.log(`${rows.length} buildings drawn and measured in ${((performance.now() - started) / 1000).toFixed(1)} s`);
if (broken.length) console.log(`${broken.length} drawn with numbers that are none: ${broken.slice(0, 10).join('; ')}`);
console.log(bad.length || lost.length || broken.length ? 'verify:houses FAILED' : 'verify:houses PASSED');
// The game's loading helpers keep a message channel open, which would keep node waiting
process.exit(bad.length || lost.length || broken.length ? 1 : 0);
