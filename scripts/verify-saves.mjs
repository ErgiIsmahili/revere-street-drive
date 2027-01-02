/**
 * Reads saves the way the game does (src/game/profile.ts), without a browser: whole ones, old ones, damaged
 * ones and ones made up to break something. Also sends saves through the link that moves them to another
 * device (saveLink.ts), and checks names, money, and where a player starts (startSpot.ts).
 *
 *   npm run verify:saves
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** What the game's code expects of a browser. */
const stored = new Map();
let refuses = false; // private browsing
const orRefuse = (value) => {
  if (refuses) throw new Error('Not allowed');
  return value;
};
globalThis.localStorage = {
  getItem: (k) => orRefuse(stored.get(k) ?? null),
  setItem: (k, v) => orRefuse(stored.set(k, String(v))),
  removeItem: (k) => orRefuse(stored.delete(k)),
};
const listeners = {};
globalThis.window = { addEventListener: (type, hear) => ((listeners[type] ??= []).push(hear)), setTimeout, clearTimeout };
globalThis.document = { addEventListener: () => {}, hidden: false };

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-saves-'));
const out = join(tmp, 'saves.mjs');
buildSync({
  stdin: {
    contents: `export { readProfile, ProfileStore } from './src/game/profile'; export { linkTo, saveIn } from './src/game/saveLink';
      export { dryLand, clearOfThings } from './src/game/startSpot'; export { cleanName, NAME_LENGTH } from './src/net/protocol';
      export { CHARACTERS } from './src/game/looks'; export { VEHICLES, STARTERS } from './src/data/vehicles'; export { GUNS } from './src/data/guns'; export { KINGS } from './src/data/kings';
      export { SpatialColliderGrid } from './src/game/spatialGrid'; export { REVERE_CITY, isOceanCoordinate, snapToNearestRoad } from './src/data/revereCity';`,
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

const failures = [];
/** Runs one group of checks. `fail` notes a problem and goes on. */
async function check(what, run) {
  const found = [];
  const t = performance.now();
  try {
    await run((problem) => found.push(problem));
  } catch (e) {
    found.push(`threw ${e.stack ?? e}`);
  }
  console.log(`${found.length ? 'FAIL' : 'ok  '} ${what} (${Math.round(performance.now() - t)} ms)`);
  for (const f of found.slice(0, 5)) console.log(`       ${f}`);
  if (found.length) failures.push(what);
}

const MOST = 99_999_999;
const wholeUpTo = (n) => Number.isInteger(n) && n >= 0 && n <= MOST;
/** What the rest of the game may take for granted about a save. Says what is wrong, or nothing. */
function unsound(p) {
  if (!/^[a-z2-9]{8,24}$/.test(p.id) || !/^[a-z2-9]{16,64}$/.test(p.key)) return 'id or key';
  if (typeof p.name !== 'string' || p.name === '' || G.cleanName(p.name) !== p.name) return `name ${JSON.stringify(p.name)}`;
  const who = G.CHARACTERS.find((c) => c.person === p.look.person);
  if (!who || (p.look.shirt !== undefined && !who.shirts.includes(p.look.shirt))) return `look ${JSON.stringify(p.look)}`;
  if (!wholeUpTo(p.cash)) return `cash ${p.cash}`;
  if (!Array.isArray(p.owned) || new Set(p.owned).size !== p.owned.length || !p.owned.every((id) => G.VEHICLES.some((v) => v.id === id))) return 'owned';
  if (!G.STARTERS.every((id) => p.owned.includes(id))) return 'the starting vehicles are missing';
  if (!p.owned.includes(p.vehicle.car)) return `drives a ${p.vehicle.car}`;
  for (const [car, paint] of Object.entries(p.paints)) if (!p.owned.includes(car) || !(Number.isInteger(paint) && paint >= 0 && paint <= 0xffffff)) return `${car} in ${paint}`;
  if (p.vehicle.paint !== (p.paints[p.vehicle.car] ?? null)) return `drives in ${p.vehicle.paint}, which is not paid for`;
  for (const [car, steps] of Object.entries(p.tunes)) if (!p.owned.includes(car) || car === 'bicycle' || ![1, 2, 3].includes(steps)) return `${car} tuned ${steps} times`;
  if (!Array.isArray(p.guns) || new Set(p.guns).size !== p.guns.length || !p.guns.every((id) => G.GUNS.some((g) => g.id === id))) return `guns ${p.guns}`;
  if (p.guns.length ? !p.guns.includes(p.gun) : p.gun !== null) return `takes out a ${p.gun}`;
  if (p.spot !== null && ![p.spot.x, p.spot.z, p.spot.heading].every(Number.isFinite)) return 'spot';
  if (!['new', 'made', 'done'].includes(p.intro) || !['todo', 'done', 'skipped'].includes(p.tutorial)) return 'intro or tutorial';
  if (!Number.isInteger(p.kings) || p.kings < (p.tutorial === 'done' ? 1 : 0) || p.kings > (p.tutorial === 'todo' ? 0 : G.KINGS.length)) return `${p.kings} beaten`;
  if (![p.rides.count, p.rides.earned].every(wholeUpTo)) return 'rides';
  if (![p.dispatch.busts, p.dispatch.earned, p.dispatch.bestStreak].every(wholeUpTo) || p.dispatch.bestStreak > p.dispatch.busts) return 'dispatch';
  for (const r of [p.hoops, p.tennis]) if (![r.won, r.lost, r.streak, r.bestStreak, r.friends].every(wholeUpTo)) return 'records';
  if (!Object.entries(p.medals).every(([course, medal]) => /^[a-z-]{1,24}$/.test(course) && ['bronze', 'silver', 'gold'].includes(medal))) return `medals ${JSON.stringify(p.medals)}`;
  if (JSON.stringify(p).length > 4000) return 'much too large';
  return null;
}

const DEE = {
  id: 'dee2345678',
  key: 'k'.repeat(32),
  name: 'Dee',
  look: { person: 'ped_f4', shirt: '#2e7d78' },
  cash: 4210,
  owned: ['camry', 'bicycle', 'yangwangu9', 'motorcycle'], // Michael's car, for who has beaten him
  vehicle: { car: 'motorcycle', paint: 0x1b3b6f },
  paints: { camry: 0xffffff, motorcycle: 0x1b3b6f },
  tunes: { camry: 3, motorcycle: 1 },
  guns: ['pistol', 'rifle'],
  gun: 'rifle',
  spot: { x: 120, z: 398, heading: 1.95 },
  intro: 'done',
  tutorial: 'done',
  kings: 3,
  rides: { count: 12, earned: 2310 },
  dispatch: { busts: 4, earned: 1920, bestStreak: 2 },
  hoops: { won: 5, lost: 3, streak: 2, bestStreak: 4, friends: 2 },
  tennis: { won: 1, lost: 0, streak: 1, bestStreak: 1, friends: 0 },
  medals: { 'beach-sprint': 'gold', 'route-one': 'bronze' },
};
const same = (a, b) => isDeepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

/** Things that have no business in a save. All of them can be written as JSON, except the last few. */
const ODD = [
  null, true, false, 0, -1, -0.5, 0.5, 1e9, 1e308, -1e308, 2 ** 53, '', ' ', 'x', '0', 'NaN', '__proto__', 'constructor', 'toString',
  '<img src=x onerror=alert(1)>', '\u202Eevil', '\u0000', 'a'.repeat(100_000), [], [[]], [null], ['camry', 'camry'], {}, { length: -1 },
  { toString: 1, valueOf: 1 }, { x: 1 }, JSON.parse('{"__proto__": {"cash": 5}}'), undefined, NaN, Infinity, -Infinity,
];

await check('a whole save comes back as it was', (fail) => {
  const read = G.readProfile(DEE);
  for (const field of Object.keys(DEE)) if (!same(read[field], DEE[field])) fail(`${field}: ${JSON.stringify(read[field])}`);
  if (!same(G.readProfile(JSON.parse(JSON.stringify(read))), read)) fail('changes when read a second time');
});

await check('anything can be read, and what is wrong is put right', (fail) => {
  const note = (what, from) => {
    const wrong = unsound(G.readProfile(from));
    if (wrong) fail(`${what}: ${wrong}`);
  };
  for (const odd of ODD) {
    const said = (JSON.stringify(odd) ?? String(odd)).slice(0, 40);
    note(`${said} for a save`, odd);
    for (const field of Object.keys(DEE)) {
      note(`${said} for ${field}`, { ...DEE, [field]: odd });
      if (typeof DEE[field] !== 'object') continue;
      for (const inner of Object.keys(DEE[field])) note(`${said} for ${field}.${inner}`, { ...DEE, [field]: Object.assign(Array.isArray(DEE[field]) ? [...DEE[field]] : { ...DEE[field] }, { [inner]: odd }) });
    }
  }
  if ('extra' in G.readProfile({ ...DEE, extra: 1 })) fail('keeps things it does not know');
  if ({}.cash !== undefined) fail('a save changed all objects');
});

await check('old and half-empty saves keep what they have', (fail) => {
  const bare = G.readProfile({ name: 'Dee', cash: 300 });
  if (bare.name !== 'Dee' || bare.cash !== 300 || bare.intro !== 'new' || bare.vehicle.car !== 'camry') fail(JSON.stringify(bare));
  // A vehicle that is no longer sold, or was never bought, turns into the first car. The money stays.
  const gone = G.readProfile({ ...DEE, owned: ['camry', 'hovercraft'], vehicle: { car: 'hovercraft', paint: null } });
  if (gone.vehicle.car !== 'camry' || gone.cash !== DEE.cash || gone.owned.length !== 3) fail(JSON.stringify(gone));
  const two = [G.readProfile(null), G.readProfile(null)];
  if (two[0].id === two[1].id || two[0].key === two[1].key) fail('two new players are the same one');
});

await check('huge saves are read quickly', (fail) => {
  const t = performance.now();
  const p = G.readProfile({ ...DEE, name: 'é'.repeat(2_000_000), owned: Array.from({ length: 300_000 }, (_, i) => (i % 2 ? 'camry' : `car${i}`)), look: { person: 'x'.repeat(1_000_000) } });
  if (unsound(p)) fail(unsound(p));
  if (performance.now() - t > 1500) fail(`took ${Math.round(performance.now() - t)} ms`);
});

await check('names', (fail) => {
  const expected = [
    ['Dee', 'Dee'], ['  Dee   Dee ', 'Dee Dee'], ["Nor'easter", "Nor'easter"], ['Nor\u2019easter', "Nor'easter"], ['José', 'José'], ['Jose\u0301', 'José'],
    ['Zoë-Ann_2.0', 'Zoë-Ann_2.0'], ['李小龙', '李小龙'], ['សុខា', 'សុខា'], ['Nguyễn Thị', 'Nguyễn Thị'], ['محمد', 'محمد'], ['हिन्दी', 'हिन्दी'],
    ['Dee 🚗💨', 'Dee'], ['<b>Dee</b>', 'bDeeb'], ['Dee\n\tDee', 'Dee Dee'], ['\u202EeeD', 'eeD'], ['a\u0300\u0301\u0302\u0303\u0304\u0305', 'à\u0301\u0302'],
    ['\u0301\u0301Dee', 'Dee'], ['ＤＥＥ', 'DEE'], ['Chowder the Magnificent', 'Chowder the Ma'], ['123456789012345', '12345678901234'], ['1234567890123 5', '1234567890123'],
    ['', 'Player'], ['   ', 'Player'], ['🚗', 'Player'], ['\u200B', 'Player'], [null, 'Player'], [undefined, 'Player'], [42, 'Player'], [{}, 'Player'],
  ];
  for (const [from, to] of expected) if (G.cleanName(from) !== to) fail(`${JSON.stringify(from)} became ${JSON.stringify(G.cleanName(from))}, not ${JSON.stringify(to)}`);
  for (const [, name] of expected) {
    if ([...name].length > G.NAME_LENGTH) fail(`${name} is too long`);
    if (G.cleanName(name) !== name) fail(`${name} changes when cleaned twice`);
  }
});

await check('money', (fail) => {
  const store = new G.ProfileStore(true);
  const news = [];
  store.on(({ money }) => money && news.push(money.amount));
  const is = (cash, after) => store.me.cash === cash || fail(`$${store.me.cash} after ${after}, not $${cash}`);
  is(0, 'starting');
  store.earn(250.4, 'ride');
  is(250, 'earning 250.4');
  for (const odd of [-100, NaN, Infinity, -Infinity, 0, '50', null, undefined, {}]) store.earn(odd, 'ride');
  is(250, 'earning nonsense');
  if (store.spend(251, 'car')) fail('spent more than there was');
  is(250, 'spending too much');
  for (const odd of [-100, NaN, Infinity, '50', null, undefined, {}]) if (store.spend(odd, 'car')) fail(`${String(odd)} counted as paid`);
  is(250, 'spending nonsense');
  if (!store.spend(0, 'paint') || !store.spend(250, 'car')) fail('could not pay what it costs');
  is(0, 'spending everything');
  store.earn(1e308, 'ride');
  store.earn(1e308, 'ride');
  is(MOST, 'earning more than fits');
  if (!isDeepStrictEqual(news, [250, -250, MOST, MOST])) fail(`told ${news}`);
  store.unlock('hovercraft');
  store.unlock('motorcycle');
  store.unlock('motorcycle');
  if (store.me.owned.filter((id) => id === 'motorcycle').length !== 1 || store.owns('hovercraft')) fail(`owns ${store.me.owned}`);
});

await check('kept on this device', (fail) => {
  const KEY = 'revere_player';
  const leave = () => listeners.pagehide.forEach((hear) => hear());
  for (const damaged of ['', '{', 'null', '[]', '"x"', '{"name":', 'undefined']) {
    stored.set(KEY, damaged);
    const wrong = unsound(new G.ProfileStore().me);
    if (wrong) fail(`${damaged}: ${wrong}`);
  }
  listeners.pagehide = [];
  stored.clear();
  const store = new G.ProfileStore();
  store.change({ name: 'Dee', look: DEE.look, intro: 'done', spot: DEE.spot });
  store.earn(500, 'tutorial');
  if (!stored.has(KEY)) fail('money is not saved at once');
  leave();
  const { me } = new G.ProfileStore();
  if (me.name !== 'Dee' || me.cash !== 500 || me.id !== store.me.id || !same(me.spot, DEE.spot)) fail(JSON.stringify(me));
  // Starting over leaves nothing behind, not even when the page closes
  listeners.pagehide.length = 1;
  store.replace(null);
  leave();
  const fresh = JSON.parse(stored.get(KEY));
  if (fresh.cash !== 0 || fresh.intro !== 'new' || fresh.id === me.id || fresh.key === me.key) fail('starting over kept something');
  refuses = true;
  const guest = new G.ProfileStore();
  guest.earn(100, 'ride');
  leave();
  if (guest.me.cash !== 100) fail('does not play without storage');
  refuses = false;
});

const PAGE = 'https://example.com/revere/?quality=low';
const link = await G.linkTo(G.readProfile(DEE), PAGE);

await check('a save that the page loads again with stays as it is', (fail) => {
  // The game goes on until the page is gone, and notes down where the car is
  const store = new G.ProfileStore();
  store.replace(null);
  store.close();
  store.change({ spot: DEE.spot, name: 'Dee' });
  store.earn(500, 'test');
  const { me } = new G.ProfileStore();
  if (me.spot !== null || me.cash !== 0 || me.name === 'Dee') fail(JSON.stringify(me));
});

await check('a save survives the trip through a link', async (fail) => {
  if (!/^https:\/\/example\.com\/revere\/\?quality=low#save=[\w-]+$/.test(link)) fail(link);
  if (link.length > 700) fail(`the link has ${link.length} letters`);
  for (let i = 0; i < 60; i++) {
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const who = pick(G.CHARACTERS);
    const paints = Object.fromEntries(G.VEHICLES.filter(() => Math.random() < 0.5).map((v) => [v.id, Math.floor(Math.random() * 0x1000000)]));
    const save = G.readProfile({
      ...DEE, id: undefined, key: undefined, name: pick(['Dee', 'Nguyễn Thị', '李小龙', "Nor'easter", 'សុខា']), cash: Math.floor(Math.random() * MOST),
      look: { person: who.person, shirt: pick(who.shirts) }, owned: G.VEHICLES.filter(() => Math.random() < 0.5).map((v) => v.id), paints,
      guns: G.GUNS.filter(() => Math.random() < 0.5).map((g) => g.id), gun: pick(G.GUNS).id,
      spot: { x: Math.random() * 6000 - 3000, z: Math.random() * 6000 - 3000, heading: Math.random() * 9 },
    });
    const back = await G.saveIn(await G.linkTo(save, `${PAGE}#something`));
    if (!same(back?.save, save)) fail(`${JSON.stringify(save)} came back as ${JSON.stringify(back)}`);
  }
  // As a mail program might send it
  const folded = link.replace(/(#save=.{40})/, '$1\r\n ');
  if (!same((await G.saveIn(folded))?.save, DEE)) fail('a line break in it is too much');
  if ((await G.saveIn(PAGE)) !== null || (await G.saveIn(`${PAGE}#room`)) !== null) fail('finds a save where there is none');
  // Browsers without the zip functions send and read it unpacked
  const { CompressionStream } = globalThis;
  delete globalThis.CompressionStream;
  const plain = await G.linkTo(G.readProfile(DEE), PAGE);
  globalThis.CompressionStream = CompressionStream;
  if (plain.length < link.length || !same((await G.saveIn(plain))?.save, DEE)) fail('the plain version does not work');
});

await check('broken and made-up links are recognized', async (fail) => {
  const from = link.indexOf('#save=') + 6;
  for (let end = from; end < link.length; end++) {
    const read = await G.saveIn(link.slice(0, end));
    if (read?.wrong !== 'cut') fail(`cut after ${end - from} letters: ${JSON.stringify(read).slice(0, 80)}`);
  }
  for (let at = from; at < link.length; at++) {
    const other = link[at] === 'A' ? 'B' : 'A';
    const read = await G.saveIn(link.slice(0, at) + other + link.slice(at + 1));
    // The last letter may hold bits that belong to no byte
    if (!read || (!read.wrong && at < link.length - 1)) fail(`letter ${at - from} changed: ${JSON.stringify(read).slice(0, 80)}`);
  }
  const crc = (bytes) => {
    let c = ~0;
    for (const b of bytes) for (let k = (c ^= b, 0); k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    return ~c >>> 0;
  };
  const made = async (kind, body) => {
    const bytes = new Uint8Array(await new Response(kind === 1 ? new Blob([body]).stream().pipeThrough(new CompressionStream('deflate-raw')) : new Blob([body])).arrayBuffer());
    const head = Buffer.alloc(5);
    head[0] = kind;
    head.writeUInt32BE(crc(bytes), 1);
    return `${PAGE}#save=${Buffer.concat([head, bytes]).toString('base64url')}`;
  };
  const reads = async (what, address, wrong) => {
    const t = performance.now();
    const read = await G.saveIn(address);
    if (read?.wrong !== wrong) fail(`${what}: ${JSON.stringify(read).slice(0, 100)}, not ${wrong}`);
    if (performance.now() - t > 600) fail(`${what} took ${Math.round(performance.now() - t)} ms`);
  };
  await reads('no save at all', `${PAGE}#save=`, 'cut');
  await reads('letters that do not belong', `${PAGE}#save=<script>`, 'broken');
  await reads('a million letters', `${PAGE}#save=${'A'.repeat(1e6)}`, 'broken');
  await reads('a later version', await made(3, '{}'), 'newer');
  await reads('random bytes', `${PAGE}#save=${Buffer.from(Array.from({ length: 300 }, () => 200)).toString('base64url')}`, 'broken');
  await reads('something that is not JSON', await made(1, 'hello'), 'broken');
  for (const json of ['null', '[]', '"Dee"', '7']) await reads(json, await made(2, json), 'broken');
  await reads('a small link that unpacks to 60 MB', await made(1, `{"name":"${'a'.repeat(1.2e7)}"}`), 'broken');
  await reads('very deep nesting', await made(1, '['.repeat(90_000)), 'broken');
  // Made up, but readable: it is used, within what a save can be
  const rich = await G.saveIn(await made(1, JSON.stringify({ name: '<b>Boss</b>', cash: 1e30, owned: ['camry', 'mclarenp1', 'tank'], vehicle: { car: 'tank' }, spot: { x: 1e300, z: 0, heading: 1e300 } })));
  if (!rich?.save || unsound(rich.save) || rich.save.cash !== MOST || rich.save.vehicle.car !== 'camry') fail(JSON.stringify(rich));
});

await check('everyone starts on dry land, clear of buildings', (fail) => {
  const { worldW, worldD } = G.REVERE_CITY.meta;
  const inside = ({ x, z, heading }) => Math.abs(x) < worldW / 2 && Math.abs(z) < worldD / 2 && Number.isFinite(heading);
  const shawmut = { x: 120, z: 398, heading: 1.95 };
  if (!same(G.dryLand(shawmut), shawmut)) fail('moves somebody who is fine');
  let wet = 0;
  for (let i = 0; i < 400; i++) {
    const far = i % 4 ? 1.2 : 1e6;
    const at = { x: (Math.random() - 0.5) * worldW * far, z: (Math.random() - 0.5) * worldD * far, heading: Math.random() * 100 - 50 };
    if (G.isOceanCoordinate(at.x, at.z)) wet++;
    const start = G.dryLand(at);
    if (!inside(start) || G.isOceanCoordinate(start.x, start.z)) fail(`${JSON.stringify(at)} starts at ${JSON.stringify(start)}`);
  }
  if (wet < 40) fail('never tried the water');
  for (const x of [1e300, -1e300, 0]) if (!inside(G.dryLand({ x, z: -x, heading: 1e300 }))) fail(`lost at ${x}`);

  const collider = new G.SpatialColliderGrid();
  const boxes = G.REVERE_CITY.buildings.filter((b) => b.p?.length > 2).map((b) => {
    const [xs, zs] = [b.p.map((p) => p[0]), b.p.map((p) => p[1])];
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts: b.p };
  });
  for (const box of boxes) collider.add(box);
  const world = { collider, parkedCars: [{ x: 700, z: 700 }] };
  let moved = 0;
  for (let i = 0; i < boxes.length; i += 25) {
    const at = { x: (boxes[i].minX + boxes[i].maxX) / 2, z: (boxes[i].minZ + boxes[i].maxZ) / 2, heading: 1 };
    const start = G.clearOfThings(at, world, 0);
    if (start !== at) moved++;
    const { x, z } = collider.resolveCircle(start.x, start.z, 0.6, 0);
    if (Math.hypot(x - start.x, z - start.z) > 0.8) fail(`still inside at ${start.x.toFixed(0)}, ${start.z.toFixed(0)}`);
    if (start !== at && G.snapToNearestRoad(start.x, start.z).distSq > 1) fail(`put next to the street at ${start.x.toFixed(0)}, ${start.z.toFixed(0)}`);
  }
  if (moved < 100) fail(`only ${moved} were inside a building`);
  if (G.clearOfThings({ x: 700.5, z: 700, heading: 0 }, world, 0).x === 700.5) fail('starts inside a parked car');
});

console.log(failures.length ? `\nverify:saves FAILED: ${failures.join('; ')}` : '\nverify:saves PASSED');
process.exit(failures.length ? 1 : 0);
