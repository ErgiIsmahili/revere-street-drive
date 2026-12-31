/**
 * Draws every house, shop and apartment building in the city with the game's own code, without a browser,
 * and checks that nothing they are made of stands in the street.
 *
 *   npm run verify:houses              add -- --list to see every building near the edge
 *                                      add -- --at=x,z to see how one building stands
 *
 * Fails if a wall, porch, stair, bay, railing, fence or roof edge of any building is past the curb, if the
 * outline cars bump into is, if a number in its shapes is not one (a field in houseSpecs.json that cannot be), if a field of a building matched to
 * a photo has a value the drawing code does not know, or if a wall takes up a sidewalk that has room beside it. After changing streets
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

// ---- values that the fields of the homes and blocks matched to photos can have, for those that the drawing code takes apart
const num = (v, a, b) => typeof v === 'number' && v >= a && v <= b;
const color = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v);
const paint = (v) => color(v) || ['white', 'iron', 'red', 'brown', 'gray', 'none'].includes(v);
const list = (v, a, b) => Array.isArray(v) && v.length >= a && v.length <= b;
/** A list whose entries, as far as there are any, pass one test each. null stands for one left out, except where a number has to be. */
const row = (v, least, ...tests) => list(v, least, tests.length) && v.every((e, i) => (e === null && i >= least) || tests[i](e));
const of1 = (...names) => (v) => names.includes(v);
const across = (v) => num(v, -1, 1);
const m = (a, b) => (v) => num(v, a, b);
const masonry = (kinds) => (v) => typeof v === 'string' && kinds.test(v);
/** From one place across the front to another. */
const piece = (v) => row(v, 2, across, across) && v[0] < v[1];
/** A row of windows with their places, like one of `front`. */
const windows = (v) => typeof v === 'string' && /^([123abdsvroghB]@-?\d*\.?\d+( |$))*$/.test(v) && v.split(' ').every((t) => !t || across(Number(t.slice(2))));
/** What a porch or a room stands on. */
const under = (v) => typeof v === 'string' && /^(posts|base|wall|(lattice|slats|boards|brick|block|concrete|stone)( #[0-9a-f]{6})?)$/.test(v);
/** A front door: where it is, and the glass around it. */
const frontDoor = (v) => v !== null && typeof v === 'object' && across(v.at) && (v.pane === undefined || /^[th]?(\/(l|r|lr))?( half| grid| door)*$/.test(v.pane));
const side = of1('left', 'right', 'front', 'back');
/** Words in any order that say how something looks: what it is made of, its color, and a size in meters. */
const words = (kinds, most) => (v) => typeof v === 'string' && v.split(' ').every((w) => new RegExp(`^(${kinds})$`).test(w) || color(w) || (/^[0-9.]+$/.test(w) && num(Number(w), 0.1, most)));
const post = words('square|round|brick|stone|concrete|wood', 1);
const HOMES = {
  clip: (v) => num(v, 0.1, 0.7) || row(v, 2, m(0.1, 0.7), (w) => typeof w === 'string' && w.split(' ').every(of1('roof', 'deck', 'gables', 'dormers', 'fore', 'bay'))),
  overhang: (v) => row(v, 1, m(0.1, 1.5), across, across) && v.length !== 2 && (v.length < 3 || v[1] < v[2]),
  hood: (v) => ['none', 'gable', 'flat', 'lean'].includes(v) || row(v, 1, of1('gable', 'flat', 'lean'), m(1.2, 6), m(0.4, 2), color),
  roofDormers: (v) => list(v, 1, 6) && v.every((e) => row(e, 2, across, m(0.8, 14), of1('gable', 'hip', 'shed', 'flat'), (w) => /^[123abdsvorh]{0,6}$/.test(w), color, m(0, 3), m(0.7, 3.4))),
  columns: (v) => list(v, 1, 4) && v.every((e) => row(e, 3, across, across, m(0.4, 4), (k) => k === 'flat' || num(k, 0.15, 1.5), (n) => num(n, 2, 12) || (list(n, 1, 12) && n.every(across)), post, words('brick|stone|concrete|wood', 2.6), words('siding|brick|stone|stucco|[vsohr1]', 0)) && e[0] < e[1]),
  roofStrip: (v) => row(v, 2, across, across, of1(0, 1, 2, 3), m(0.2, 3), post) && v[0] < v[1],
  foyerPane: (v) => /^[12bsohr]?(\/(l|r|lr)?)?$/.test(v),
  door: frontDoor,
  door2: frontDoor,
  lowDoors: (v) => list(v, 1, 3) && v.every(frontDoor),
  solar: (v) => of1(true, false, 'none')(v) || (typeof v === 'string' ? v.split(' ').every(side) : list(v, 1, 4) && v.every((e) => row(e, 1, side, across, across) && !(e[1] >= e[2]))),
  deckBase: (v) => under(v),
  deckRoof: color,
  bay: (v) => row(v, 2, across, m(1, 5), m(0, 3)) && !(v[2] >= v[1]),
  bay2: (v) => HOMES.bay(v),
  deckSolid: of1(true, 'all', 'ground'),
  deckPosts: (v) => /^(brick|stone|concrete|wood|iron)( #[0-9a-f]{6})?$/.test(v),
  upRail: paint,
  upPosts: (v) => paint(v) || /^iron #[0-9a-f]{6}$/.test(v),
  garageWidth: m(2, 7),
  sideGarage: (v) => row(v, 1, of1('left', 'right'), m(0, 25), m(2, 7)),
  foyerTop: m(2.2, 6),
  ramp: (v) => row(v, 1, of1('left', 'right', 'front'), paint, of1(0, 1)),
  type: of1('gable', 'gambrel', 'hip', 'side', 'flat', 'mansard', 'dutch'),
  dormer: (v) => of1(true, false, 'full', 'none')(v) || (row(v, 2, across, across) && v[0] < v[1]),
  behind: (v) => rear(v, 1.2, 20),
  above: (v) => rear(v, 0, 10),
  ridge: m(-0.8, 0.8),
  saltbox: (v) => row(v, 2, of1('left', 'right', 'back'), m(-6, 6)) && (v[0] === 'back' ? v[1] !== 0 : v[1] > 0),
  inset: (v) => row(v, 3, across, across, m(0.2, 4)) && v[0] < v[1],
  timber: (v) => row(v, 2, (w) => typeof w === 'string' && w.split(' ').every((s) => /^(all|attic|[0-4])$/.test(s)), color),
  sidePorch: (v) => row(v, 4, of1('left', 'right'), m(-3, 20), m(0.8, 24), of1(0, 1, 2, 3), m(0.9, 6), of1('front', 'back', 'out', 'none'), of1(0, 1, 2)) && v[1] < v[2],
  shuttersOn: (v) => typeof v === 'string' && v.split(' ').every((s) => /^(all|door|low|side|bay|bays|bow|attic|dormers|-?[0-5]|(-1|[0-5]|bow)@-?[0-9.]+)$/.test(s)),
  arches: (v) => typeof v === 'string' && v.split(' ').every(of1('door', 'porch', 'round', 'dormers')),
  fence: of1('vinyl', 'chain', 'iron', 'picket', 'board', 'rail', 'hedge', 'brick', 'stone', 'none'),
  fore: (v) => row(v, 4, across, across, m(0.2, 5), (k) => k === 'flat' || k === 'lean' || num(k, 0.15, 2), of1(0, 1)) && v[0] < v[1],
  panels: (v) => list(v, 1, 20) && v.every((e) => row(e, 4, across, across, of1('siding', 'brick', 'stone', 'stucco'), color, m(-1, 5), (h) => h === 'gable' || num(h, -1, 5)) && e[0] < e[1]),
  gables: (v) => list(v, 1, 8) && v.every((e) => row(e, 2, across, m(0.03, 1), color, (k) => k === 'hip' || num(k, 0.15, 2), m(0, 4), (w) => /^[123abdsvorh]?$/.test(w))),
  skin: of1('clapboard', 'brick', 'stucco'),
  facing: (v) => row(v, 2, of1('brick', 'stone', 'stucco'), color, m(0, 5)),
  attic: (v) => typeof v === 'string' && /^[123abdsvorhg]{0,4}$/.test(v),
  bayColor: color,
  dormerColor: color,
  balconies: (v) => list(v, 1, 6) && v.every((e) => row(e, 3, across, across, (k) => k === 'attic' || of1(0, 1, 2, 3, 4)(k), m(-4, 3), (k) => (e[2] === 'attic' ? num(k, -1.6, 4) : k === 'gable' && e[3] < 0)) && e[0] < e[1]),
  sideDormers: (v) => v === 'none' || (list(v, 1, 6) && v.every((e) => row(e, 3, of1('left', 'right', 'both'), m(0, 40), m(0.7, 40), of1('shed', 'gable', 'hip', 'flat', 'cross'), (w) => /^[123abdsvorh]{0,7}(\/[123abdsvorh])?$/.test(w), color, m(-1.5, 3), m(0.7, 4)) && e[2] - e[1] >= 0.7)),
  slopes: (v) => row(v, 1, color, m(0.1, 1), of1('gable')) || (list(v, 2, 3) && v[0] === null && row(['#000000', ...v.slice(1)], 1, color, m(0.1, 1), of1('gable'))),
  skylights: (v) => list(v, 1, 8) && v.every((e) => row(e, 2, across, m(0, 1)) || row(e, 3, of1('left', 'right'), m(0, 40), m(0, 1))),
  corner: (v) => row(v, 2, of1('left', 'right'), m(0.5, 4), (w) => w === 'door' || /^[123abdsvg]{0,5}$/.test(w)),
  frontGarage: (v) => row(v, 1, across, m(1, 4), (w) => /^(#[0-9a-f]{6}|(brick|stone|concrete)( #[0-9a-f]{6})?)$/.test(w), paint),
  shift: m(-8, 8),
  sideDoor: (v) => row(v, 1, of1('left', 'right'), m(-6, 20), of1(-1, 0, 1, 2, 3)) && !(v[1] < 0 && v[2]),
  tower: (v) => row(v, 4, across, of1('round', 'square', 'eight'), m(1.4, 7), m(1, 5), m(0, 3), m(0.4, 7)) && !(v[4] >= v[3]),
  yardWall: (v) => row(v, 2, masonry(/^(#[0-9a-f]{6}|(brick|stone|concrete|block)( #[0-9a-f]{6})?)$/), m(0.3, 1.8), m(0, 1.7), of1(0, 1)) && !(v[2] > v[1]),
  sideFence: (v) => row(v, 1, of1('left', 'right'), m(0.8, 2.4), paint),
  fenceAt: (v) => piece(v) || (list(v, 1, 4) && v.every(piece)),
  sideBays: (v) => list(v, 1, 4) && v.every((e) => row(e, 2, of1('left', 'right'), m(0, 40), of1('bay', 'turret', 'box'), m(1, 5), of1(0, 1, 2, 3), m(1.6, 5)) && !((e[4] ?? 0) >= (e[3] ?? 9))),
  deckRows: (v) => list(v, 1, 5) && v.every((r) => r === null || windows(r)),
  baseFoot: (v) => row(v, 1, m(0.15, 2.6), masonry(/^(#[0-9a-f]{6}|(brick|stone|concrete|block)( #[0-9a-f]{6})?)$/)),
  cellar: (v) => windows(v) && v !== '',
  garageArch: of1(true),
  roundAwning: of1(true),
  foreColor: color,
  foreBase: (v) => under(v) && v !== 'posts' && v !== 'base',
  chimney: (v) => v === 'none' || HOMES.chimney2(v),
  chimney2: (v) => row(v, 2, across, m(0, 24), color, m(0.4, 4)),
  foyerSill: m(0, 2.2),
  sideRooms: (v) => list(v, 1, 4) && v.every((e) => row(e, 3, of1('left', 'right'), m(0, 40), m(0.7, 44), m(0.95, 6), of1('flat', 'lean', 'gable', 'front'), of1('front', 'side', 'none'), (w) => w === 'glass' || /^[123abdsv]{0,5}(\/[123abdsv]{0,3})?$/.test(w), of1(-1, 0, 1, 2), under, of1(1, 2, 3)) && e[2] - e[1] >= 0.7),
  roomColor: color,
  shrubs: (v) => v === 'none' || (list(v, 1, 8) && v.every((e) => row(e, 3, of1('round', 'tall', 'hedge', 'bush'), across, across, m(0.3, 6), m(1, 20), color) && e[1] <= e[2])),
  porchGables: (v) => HOMES.gables(v) && v.every((e) => typeof e[3] !== 'string' && !e[4]),
  deckGableColor: color,
  frames: (v) => typeof v === 'string' && /^(#[0-9a-f]{6}|white|iron|red|brown|gray)( (door|[0-5](@-?[0-9.]+)?))*$/.test(v),
  stairs: of1('front', 'left', 'right', 'both', 'end left', 'end right', 'end both'),
  hoodPosts: (v) => HOMES.upPosts(v),
  balconyPosts: (v) => HOMES.upPosts(v),
  upStairs: (v) => row(v, 1, of1('left', 'right', 'front'), of1(1, 2, 3, 4), across),
  topRoom: (v) => row(v, 3, across, across, m(0.6, 5), (k) => ['flat', 'hip', 'lean'].includes(k) || num(k, 0.15, 1.5), windows, color) && v[0] < v[1],
};
/** A part behind the house or on top of it: from where to where, and how many meters behind the front it begins. */
const rear = (v, least, most) => v !== null && typeof v === 'object' && row(v.span, 2, m(-1.3, 1.3), m(-1.3, 1.3)) && v.span[0] < v.span[1] && (v.back === undefined || num(v.back, least, most)) && !v.door && !v.decks && !v.garage;
const BLOCKS = {
  blank: of1(true, false, 'front', 'all'),
  arched: of1('all', 'ground', 'top'),
  corner: (v) => row(v, 2, of1('left', 'right'), m(0.8, 5)),
  fields: (v) => list(v, 1, 8) && v.every((e) => row(e, 3, across, across, color, m(-4, 20), m(0, 20)) && e[0] < e[1]),
  hip: of1(true),
  awnings: (v) => list(v, 1, 8) && v.every((e) => row(e, 4, across, across, m(1, 12), color, color) && e[0] < e[1]),
};
const strange = [];
const look = (spec, rules, at) => {
  for (const [k, ok] of Object.entries(rules)) if (spec[k] !== undefined && !ok(spec[k])) strange.push(`${at}: ${k} ${JSON.stringify(spec[k])}`);
  for (const part of spec.parts ?? []) look(Array.isArray(part) ? part[1] : part, rules, at);
  for (const part of [spec.behind, spec.above]) if (part) look(part, rules, at);
};
const read = (name) => JSON.parse(readFileSync(new URL(`../src/data/${name}.json`, import.meta.url), 'utf8'));
for (const s of read('houseSpecs').houses) look(s, HOMES, `home at ${s.at}`);
for (const s of read('blockSpecs').blocks) look(s, BLOCKS, `block at ${s.at}`);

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
if (strange.length) console.log(`${strange.length} fields with values that are not possible: ${strange.slice(0, 20).join('; ')}`);
const failed = bad.length || lost.length || broken.length || strange.length;
console.log(failed ? 'verify:houses FAILED' : 'verify:houses PASSED');
// The game's loading helpers keep a message channel open, which would keep node waiting
process.exit(failed ? 1 : 0);
