/**
 * Tries playing together without a browser: the game's own side of a room on phones with bad connections, against the
 * real room server (server/cloudflare/worker.js) in a stand-in for Cloudflare. Hours go by in seconds.
 *
 *   npm run verify:rooms            add -- --only=sky for the checks with "sky" in their name, and -- --luck=1 (2, 3
 *                                   ...) for other lines, drives and people, to see whether something only fails by bad luck
 */
import { readFileSync } from 'node:fs';
import { buildWorker, WORKER } from '../server/build.mjs';
import { along, DT, footWork, streetDrive, wildDrive, wrapAngle } from './rooms-drives.mjs';
import { LINES, load, random, startOver, Stranger, World } from './rooms-world.mjs';

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const failed = [];
let name = '';
/** Notes a failure and goes on, so that one run shows everything that is wrong. */
const ok = (good, what) => good || failed.push(`${name}: ${what}`);
const same = (is, should, what) => ok(JSON.stringify(is) === JSON.stringify(should), `${what}: ${JSON.stringify(is)}, wanted ${JSON.stringify(should)}`);

const worker = readFileSync(WORKER, 'utf8');
const N = load(`export * from './src/net/hub'; export * from './src/net/wire'; export * from './src/net/protocol'; export { standings } from './src/net/race';`);

const worlds = [];
const world = () => {
  const w = new World(worker);
  worlds.push(w);
  return w;
};
const checks = [];
const check = (title, run) => checks.push([title, run]);
const standing = (x = 0, z = 0) => ({ kind: 'foot', x, y: 3, z, heading: 0, speed: 0, jump: 0, kit: false, racket: false, body: { anim: 'idle' } });
const changesOf = (phone) => {
  const all = [];
  phone.room.onChange((c) => all.push(c.type === 'state' ? `${c.state}${c.why ? ` (${c.why})` : ''}` : `${c.player.card.name} ${c.type === 'away' ? (c.player.lost ? 'lost' : c.player.away ? 'away' : 'back') : c.type}${c.already ? ' already' : ''}`));
  return all;
};

check('the built server is up to date', () => {
  const { version } = buildWorker();
  ok(worker.startsWith(`// Room server ${version}\n`), 'src/net or server/ changed since. Run npm run build:rooms and commit server/cloudflare/worker.js');
});

check('codes and names', () => {
  same(N.readCode('kwxrt'), 'KWXRT', 'typed small');
  same(N.readCode(' KW-XRT '), 'KWXRT', 'with a dash');
  same(N.readCode('https://ergiismahili.github.io/revere-street-drive/?room=kwxrt'), 'KWXRT', 'a pasted link');
  same(N.readCode('Join me: https://x.y/?a=1&room=KWXRT#top ok'), 'KWXRT', 'a link in a message');
  for (const bad of ['', 'KWXR', 'KWXRTT', 'KWXR1', 'KWXLO', 'https://x.y/?room=']) same(N.readCode(bad), null, `"${bad}"`);
  same(N.cleanName('  <b>Dee</b>\u0000\u202e  de la Cruz '), 'bDeeb de la Cr', 'a name with marks');
  same(N.cleanName({}), 'Player', 'not a name');
  same(N.cleanName('\u200b\u200b'), 'Player', 'an invisible name');
});

check('poses survive the trip, and wrong ones are turned away', () => {
  const how = { vx: 1.234, vz: -5, push: 0.5, turn: 0.1234, climb: 0, tempo: 2 };
  const drive = streetDrive(2, 4).at(-1);
  const shot = footWork(20, true).find((p) => p.body.sportsPose === 'shoot_release');
  for (const pose of [drive, shot, { kind: 'train', x: 1, y: 2, z: 3, heading: 4 }]) {
    const back = N.unpackPose(JSON.parse(JSON.stringify(N.packPose({ pose, how, quiet: 1.5, leaps: 7 }))));
    ok(back && Math.abs(back.pose.x - pose.x) < 0.006 && Math.abs(back.pose.heading - pose.heading) < 0.001 && back.leaps === 7 && back.how.vx === 1.23, `${pose.kind} came back as ${JSON.stringify(back)}`);
    if (pose.kind === 'foot') ok(back.pose.body.sportsPose === 'shoot_release' && back.pose.body.anim === pose.body.anim, 'the body came back differently');
  }
  same(N.unpackPose(N.packPose({ pose: { kind: 'passenger', driver: 'dee', seat: 1 }, how, quiet: 8, leaps: 0 })).pose, { kind: 'passenger', driver: 'dee', seat: 1 }, 'a passenger');
  const good = N.packPose({ pose: drive, how, quiet: 1, leaps: 0 });
  for (let i = 0; i < good.length; i++) {
    for (const wrong of [null, 'x', NaN, 1e9, -1e9, {}, [], [[]], true, '<img src=x>']) {
      const bad = good.map((v, k) => (k === i ? wrong : v));
      same(N.unpackPose(bad), null, `field ${i} as ${JSON.stringify(wrong)}`);
    }
  }
  for (const bad of [null, 5, 'c', {}, [], ['x'], ['r'], ['r', '../x', 1], ['r', 'a', 99]]) same(N.unpackPose(bad), null, JSON.stringify(bad));
});

check('joining and leaving', async () => {
  const w = world();
  const [ann, bob, cat] = ['ann', 'bob', 'cat'].map((id) => w.phone(id, { line: LINES.phone }));
  const seen = changesOf(ann);
  same([ann.room.state, ann.room.available, ann.room.now(), ann.room.others.size], ['solo', true, null, 0], 'before');
  const code = await w.together(ann, bob);
  ok(N.readCode(code) === code, `the code is ${code}`);
  same(ann.room.invite(), `https://ergiismahili.github.io/revere-street-drive/?room=${code}`, 'the link');
  const late = changesOf(cat);
  same(await w.until(cat.room.join(code)), 'joined', 'the third');
  await w.run(1);
  same([ann, bob, cat].map((p) => p.names()), [['bob', 'cat'], ['ann', 'cat'], ['ann', 'bob']], 'who sees whom');
  same([ann.room.slot, bob.room.slot, cat.room.slot, bob.friend(ann).slot], [0, 1, 2, 0], 'places');
  bob.change({ name: 'Bobby', won: 3 });
  await w.run(1);
  same([ann.friend(bob).card.name, ann.friend(bob).card.park.won], ['Bobby', 3], 'a new name');
  bob.room.leave();
  await w.run(1);
  same([ann.names(), bob.room.state, bob.room.others.size, bob.room.code], [['cat'], 'solo', 0, null], 'after leaving');
  same(seen, ['joining', 'online', 'bob joined', 'cat joined', 'Bobby card', 'Bobby left'], 'what Ann was told');
  same(late, ['joining', 'online', 'ann joined already', 'bob joined already', 'Bobby card', 'Bobby left'], 'what Cat was told');
  const dee = w.phone('dee');
  await w.until(dee.room.join(code));
  same(dee.room.slot, 1, 'the free place');
});

check('who may not come in', async () => {
  const w = world();
  const phones = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => w.phone(id));
  for (const p of phones) p.pose = standing();
  const code = await w.together(...phones);
  const late = w.phone('late');
  same(await w.until(late.room.join(code)), 'full', 'a seventh');
  same([late.room.state, late.room.code], ['solo', null], 'the seventh is alone again');
  same(await w.until(late.room.join('ZZZZZ')), 'missing', 'a code nobody has');
  same(await w.until(w.phone('far', { server: 'ws://127.0.0.1:1', page: 'https://evil.example' }).room.join(code)), 'unreachable', 'another page');
  // Somebody who has been gone for a while makes room, although their place would still be kept
  phones[3].die();
  await w.run(50);
  same(await w.until(late.room.join(code)), 'joined', 'when somebody is gone');
  await w.run(1);
  same([late.room.slot, phones[0].names()], [3, ['b', 'c', 'e', 'f', 'late']], 'takes the free place');

  const older = new Stranger(w, 'older');
  await older.connect(code);
  older.hi({ v: 0 });
  await w.run(1);
  same([older.last('no'), older.closed], [{ t: 'no', why: 'outdated', v: N.PROTOCOL }, N.CLOSED.refused], 'another version');
  const thief = new Stranger(w, 'a');
  await thief.connect(code);
  thief.hi({ key: 'not the key of player a' });
  await w.run(1);
  same([thief.last('no')?.why, phones[0].room.state], ['taken', 'online'], "somebody else's name without the key");
  for (const path of ['/room/kwxrt', '/room/KWXL1', '/room/KWXRTT', '/rooms/KWXRT', '/room/']) same((await w.cloud.fetch(`http://rooms${path}`, { upgrade: 'websocket', origin: 'http://localhost:5173' })).status, 404, path);
  same((await w.cloud.fetch('http://rooms/room/KWXRT', { origin: 'http://localhost:5173' })).status, 426, 'without a WebSocket');
  for (const [origin, status] of [['http://localhost:5173', 101], ['http://127.0.0.1:80', 101], ['http://localhost.evil.example', 403], ['https://ergiismahili.github.io.evil.example', 403], ['http://ergiismahili.github.io', 403], ['', 403]]) {
    same((await w.cloud.fetch('http://rooms/room/KWXRT', { upgrade: 'websocket', origin })).status, status, `from "${origin}"`);
  }
  for (const [origin, status] of [['https://revere.example', 101], ['http://revere.example', 403], ['https://other.revere.example', 403], ['https://revere.example.evil', 403], ['null', 403]]) {
    same((await w.cloud.fetch('https://revere.example/room/KWXRT', { upgrade: 'websocket', origin })).status, status, `at the game's own address from "${origin}"`);
  }
});

check('the address in a browser', async () => {
  const w = world();
  const { status, headers, body } = await w.cloud.fetch('https://revere-rooms.somebody.workers.dev/server', {});
  same([status, headers.get('Content-Type')], [200, 'text/html; charset=utf-8'], 'the page');
  same([headers.get('X-Content-Type-Options'), headers.get('X-Frame-Options')], ['nosniff', 'DENY'], 'security headers');
  ok(Boolean(headers.get('Content-Security-Policy')), 'CSP header on /server');
  ok(body.includes('>https://revere-rooms.somebody.workers.dev</code>'), 'it does not show its address');
  ok(body.includes(`Version ${worker.slice(15, 27)}<`), 'it does not show its version');
  same((await w.cloud.fetch('http://"><script>x</script>/server', {}).catch(() => ({ body: '' }))).body.includes('<script>x'), false, 'an address with something in it');
});

check('the game and the server are of different versions', async () => {
  const w = world();
  const newer = new World(worker.replace(/var PROTOCOL = \d+;/, 'var PROTOCOL = 99;'));
  const older = new World(worker.replace(/var PROTOCOL = \d+;/, 'var PROTOCOL = 0;'));
  worlds.push(newer, older);
  same(await newer.until(newer.phone('ann').room.join('KWXRT')), 'outdated', 'an old game');
  same(await older.until(older.phone('ann').room.join('KWXRT')), 'updating', 'an old server');
  const why = await newer.until(newer.phone('bob').room.create().then(() => 'made', (e) => e.why));
  same(why, 'outdated', 'opening a room with an old game');
  void w;
});

check('letters arrive once and in order, whatever happens to the connection', async () => {
  for (const [what, trouble] of Object.entries({
    'another network': (p) => p.switchNetwork(),
    'another network without a word': (p) => p.switchNetwork(false),
    'a tunnel': (p) => p.tunnel(9),
    'a dead spot': (p) => {
      p.network++;
      p.tunnel(12);
    },
    // All that was said meanwhile, up to 200 letters, goes off at once afterwards
    'a long tunnel': (p) => {
      p.network++;
      p.tunnel(40);
    },
    'the server starts over': (p, w) => w.cloud.room(p.room.code).crash(),
  })) {
    const w = world();
    const [ann, bob] = [w.phone('ann', { line: LINES.phone }), w.phone('bob', { line: LINES.phone })];
    ann.pose = along(streetDrive(1, 30));
    bob.pose = along(streetDrive(1, 30), 6);
    const seen = changesOf(ann);
    await w.together(ann, bob);
    const got = { ann: [], bob: [] };
    for (const p of [ann, bob]) p.room.on('test', (m, from) => got[p.id].push([m.n, from]));
    let n = 0;
    const talk = () => {
      if (n >= 200) return;
      n++;
      ann.room.send({ part: 'test', type: 'x', n }, 'bob');
      bob.room.send({ part: 'test', type: 'x', n }, 'ann');
      w.time.setTimeout(talk, 100);
    };
    talk();
    await w.run(5);
    trouble(bob, w);
    await w.run(3);
    trouble(ann, w);
    await w.run(60);
    for (const [p, other] of [[ann, bob], [bob, ann]]) {
      const numbers = got[p.id].map(([k]) => k);
      const inOrder = numbers.every((k, i) => i === 0 || k > numbers[i - 1]) && got[p.id].every(([, from]) => from === other.id);
      ok(inOrder, `${what}: ${p.id} got them twice or out of order`);
      // When the server itself starts over, whatever was on its way at that moment may be lost, but nothing comes twice
      ok(what === 'the server starts over' ? numbers.length > 150 : numbers.length === 200, `${what}: ${p.id} got ${numbers.length} of 200`);
      same([p.room.state, p.names()], ['online', [other.id]], `${what}: ${p.id} at the end`);
    }
    ok(!seen.some((s) => /left/.test(s)), `${what}: Ann was told ${seen.join(', ')}`);
  }
});

check('a phone in a pocket', async () => {
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  ann.pose = along(streetDrive(1, 60));
  bob.pose = along(streetDrive(1, 60), 8);
  await w.together(ann, bob);
  const seen = changesOf(ann);
  const before = { ...ann.friend(bob).pose };
  bob.hide();
  await w.run(2);
  same([ann.friend(bob).away, ann.friend(bob).lost], [true, false], 'Ann sees Bob');
  const parked = { ...ann.friend(bob).pose };
  ok(Math.hypot(parked.x - before.x, parked.z - before.z) < 6 && parked.speed === 0, `Bob's car went on for ${Math.hypot(parked.x - before.x, parked.z - before.z).toFixed(1)} m`);
  // The system closes the connection after a while, and says nothing to anyone
  await w.run(40);
  bob.network++;
  bob.skew -= 200; // and its clock stood still for a while
  await w.run(5 * 60 - 42);
  same(ann.names(), ['bob'], 'after five minutes');
  bob.hide(false);
  await w.run(4);
  same([bob.room.state, bob.names(), bob.room.slot, ann.friend(bob).away, ann.friend(bob).lost], ['online', ['ann'], 1, false, false], 'back again');
  ok(Math.abs(bob.room.now() - ann.room.now()) < 0.05, `their clocks are ${(bob.room.now() - ann.room.now()).toFixed(3)} s apart`);
  same(seen, ['bob away', 'bob lost', 'bob back'].filter((s) => s !== 'bob lost' || seen.includes(s)), 'what Ann was told');

  // Left in the pocket for good: the place is given up in the end
  bob.hide();
  await w.run(11 * 60);
  same(ann.names(), [], 'after eleven minutes');
  bob.hide(false);
  await w.run(5);
  same([bob.room.state, ann.names()], ['online', ['bob']], 'and still Bob gets back in by himself');
});

check('loading the page again', async () => {
  const w = world();
  const [ann, bob, cat] = [w.phone('ann'), w.phone('bob'), w.phone('cat')];
  for (const p of [ann, bob, cat]) p.pose = standing();
  const code = await w.together(ann, bob, cat);
  const seen = changesOf(ann);
  bob.close();
  await w.run(25);
  bob.load();
  same(await w.until(bob.room.join(code)), 'joined', 'Bob again');
  bob.play();
  await w.run(1);
  same([bob.room.slot, bob.names(), ann.names()], [1, ['ann', 'cat'], ['bob', 'cat']], 'in the same place');
  same(seen.filter((s) => s !== 'bob away'), ['bob lost', 'bob back'], 'what Ann was told');
  // The back button, and never again
  cat.close();
  await w.run(100);
  same([ann.names(), seen.at(-1)], [['bob'], 'cat left'], 'Cat went back to another page');
});

check('the same player twice', async () => {
  const w = world();
  const ann = w.phone('ann');
  const code = await w.together(ann, w.phone('bob'));
  const seen = changesOf(ann);
  const tablet = w.phone('ann');
  same(await w.until(tablet.room.join(code)), 'joined', 'on the tablet');
  tablet.play();
  await w.run(20);
  same([ann.room.state, seen.at(-1), tablet.room.state, tablet.room.slot], ['solo', 'solo (elsewhere)', 'online', 0], 'the newest one stays');
});

check('nobody at home', async () => {
  const w = world();
  const ann = w.phone('ann');
  const code = await w.together(ann, w.phone('bob'));
  const seen = changesOf(ann);
  // The server cannot be reached for a while, and then for good
  const ask = w.cloud.fetch;
  w.cloud.fetch = async () => ({ status: 503 });
  w.cloud.room(code).crash();
  await w.run(60);
  same([ann.room.state, ann.room.code, ann.room.others.size], ['lost', code, 1], 'still trying after a minute');
  w.cloud.fetch = ask;
  await w.run(12);
  same([ann.room.state, ann.names()], ['online', ['bob']], 'and back when it is');
  w.cloud.fetch = async () => ({ status: 503 });
  w.cloud.room(code).crash();
  await w.run(240);
  same([ann.room.state, seen.at(-1)], ['solo', 'solo (unreachable)'], 'given up in the end');
  same(await w.until(ann.room.create().then(() => 'made', (e) => e.why)), 'unreachable', 'a new room');
  same(await w.until(ann.room.join(code)), 'unreachable', 'the old room');
});

check('the clock', async () => {
  const w = world();
  const phones = [
    ['exact', {}],
    ['a day slow', { skew: -86_400 }],
    ['a year fast, and running fast', { skew: 31_536_000, drift: 0.0002 }],
    ['running slow on a bad line', { drift: -0.0002, line: LINES.bad }],
  ].map(([id, options]) => w.phone(id.replace(/\W/g, ''), { line: LINES.phone, ...options }));
  for (const p of phones) p.pose = standing();
  await w.together(...phones);
  const worst = phones.map(() => 0);
  let steps = 0;
  const last = new Map();
  for (const p of phones) {
    p.stop();
    p.play(20);
    p.onFrame = () => {
      const now = p.room.now();
      if (last.has(p) && now <= last.get(p)) steps++;
      last.set(p, now);
    };
  }
  for (let i = 0; i < 30; i++) {
    await w.run(15);
    phones.forEach((p, k) => (worst[k] = Math.max(worst[k], Math.abs(p.room.now() - w.time.now() / 1000))));
  }
  // Nobody can tell a slow way there from a slow way back, so on a bad line it cannot be exact
  phones.forEach((p, k) => ok(worst[k] < (p.line === LINES.bad ? 0.2 : 0.09), `${p.id} is off by up to ${(worst[k] * 1000).toFixed(0)} ms`));
  same(steps, 0, 'times it stood still or ran backward');
});

check('the sky is the same for games from before everybody had their own', async () => {
  const w = world();
  const [ann, bob, cat] = ['ann', 'bob', 'cat'].map((id) => w.phone(id));
  const code = await w.together(ann, bob);
  const heard = { ann: [], bob: [], cat: [] };
  const listen = (p) => p.room.on('sky', (m, from) => from === null && heard[p.id].push([m.type, m.by, m.time, m.weather].filter(Boolean).join(' ')));
  for (const p of [ann, bob, cat]) listen(p);
  ann.room.send({ part: 'sky', type: 'hello', time: 'day', weather: 'clear' });
  await w.run(1);
  bob.room.send({ part: 'sky', type: 'hello', time: 'golden', weather: 'mist' });
  await w.run(1);
  same(heard, { ann: [], bob: ['now day clear'], cat: [] }, 'Bob gets what Ann has');
  bob.room.send({ part: 'sky', type: 'pick', time: 'night', weather: 'rain' });
  for (const wrong of [{ time: 'noon', weather: 'rain' }, { time: 'night' }, {}, { time: ['night'], weather: { a: 1 } }]) bob.room.send({ part: 'sky', type: 'pick', ...wrong });
  await w.run(1);
  same(heard, { ann: ['pick bob night rain'], bob: ['now day clear'], cat: [] }, 'Ann gets what Bob picked');
  for (const p of [ann, bob]) {
    p.room.leave();
    p.stop();
  }
  await w.run(3 * 3600);
  await w.until(cat.room.join(code));
  cat.room.send({ part: 'sky', type: 'hello', time: 'day', weather: 'clear' });
  await w.run(1);
  same(heard.cat, ['now night rain'], 'Cat gets it three hours after they left');
});

check('clouds, snow and the real weather, also with an old game in the room', async () => {
  const w = world();
  const [ann, bob, old] = ['ann', 'bob', 'old'].map((id) => w.phone(id));
  await w.together(ann, bob, old);
  const heard = { ann: [], bob: [], old: [] };
  // The old game only knows `weather`
  for (const p of [ann, bob]) p.room.on('sky', (m) => heard[p.id].push([m.type, m.kind, m.real?.lying].filter((v) => v !== undefined).join(' ')));
  old.room.on('sky', (m) => heard.old.push(`${m.type} ${m.weather}`));
  const real = { kind: 'snow', amount: 0.35, clouds: 1, lying: 0.4, wind: 5, temperature: -2 };
  const snow = { part: 'sky', time: 'day', hour: null, weather: 'mist', kind: 'snow', real };
  ann.room.send({ ...snow, type: 'hello' });
  await w.run(1);
  bob.room.send({ part: 'sky', type: 'hello', time: 'day', weather: 'clear', kind: 'clear', real: null });
  old.room.send({ part: 'sky', type: 'hello', time: 'day', hour: null, weather: 'clear' });
  await w.run(1);
  same(heard, { ann: [], bob: ['now snow 0.4'], old: ['now mist'] }, 'they get what Ann has');
  bob.room.send({ ...snow, type: 'real', time: 'night', real: { ...real, lying: 0.8 } });
  await w.run(1);
  bob.room.send({ ...snow, type: 'real', real: { ...real, lying: 0.8 } });
  for (const odd of [null, 'snow', { kind: 'rain' }]) bob.room.send({ ...snow, type: 'real', real: odd });
  await w.run(1);
  same(heard, { ann: ['real snow 0.8'], bob: ['now snow 0.4'], old: ['now mist', 'real mist'] }, 'news of the weather, once, and nothing else changes');
  // Two copies of the server, one of which has not heard the news yet
  for (const [lying, at] of [[0.7, 2000], [0.8, 1000], [0.7, 2000], [0.8, 1000]]) bob.room.send({ ...snow, type: 'real', real: { ...real, lying, at } });
  await w.run(1);
  same(heard.ann, ['real snow 0.8', 'real snow 0.7'], 'older news does not come back');
  heard.ann.length = 1;
  old.room.send({ part: 'sky', type: 'pick', time: 'night', hour: null, weather: 'rain' });
  await w.run(1);
  same([heard.ann.at(-1), heard.bob.at(-1)], ['pick rain', 'pick rain'], 'the old game picks rain');
  bob.room.send({ ...snow, type: 'real' });
  await w.run(1);
  same(heard.ann.length, 2, 'the real weather stays out once somebody has picked');
});

check('the open city', async () => {
  const w = world();
  const phone = (id, more) => {
    const p = w.phone(id, { open: true, line: LINES.phone, ...more });
    p.pose = standing();
    p.play();
    return p;
  };
  const ann = phone('ann');
  await w.run(4);
  ok(ann.room.state === 'online' && N.isCity(ann.room.code), `Ann is ${ann.room.state} in ${ann.room.code}`);
  const bob = phone('bob', { name: 'sh1t head' });
  await w.run(4);
  same([bob.room.code, ann.names(), bob.names()], [ann.room.code, ['Driver'], ['ann']], 'the second one comes to the first, without a link');
  bob.change({ name: 'Bobby' });
  await w.run(1);
  same(ann.names(), ['Bobby'], 'a name for everybody');
  bob.change({ name: '781 555 1234' });
  await w.run(1);
  same(ann.names(), ['Driver'], 'a phone number');
  bob.change({ name: 'bob' });

  const more = ['cat', 'dee', 'eva', 'fay'].map((id) => phone(id));
  await w.run(5);
  same(new Set([ann, bob, ...more].map((p) => p.room.code)).size, 1, 'six in one place');
  const [gus, hal] = [phone('gus'), phone('hal')];
  await w.run(6);
  ok(gus.room.state === 'online' && gus.room.code !== ann.room.code && gus.room.code === hal.room.code, `the seventh is in ${gus.room.code}, the eighth in ${hal.room.code}`);

  // A place is free again, and the next one takes it
  more[3].close();
  await w.run(200);
  const ida = phone('ida');
  await w.run(5);
  same([ida.room.code, ann.names()], [ann.room.code, ['bob', 'cat', 'dee', 'eva', 'ida']], 'where somebody left');

  // Among friends, and back again
  const code = await w.until(bob.room.create());
  ok(!N.isCity(code), `a room of friends is ${code}`);
  same(await w.until(ida.room.join(code)), 'joined', 'a friend');
  await w.run(10);
  same([bob.names(), ann.names()], [['ida'], ['cat', 'dee', 'eva']], 'friends are by themselves');
  ida.room.leave();
  await w.run(5);
  same([ida.room.code, bob.room.code], [ann.room.code, code], 'who leaves friends is among the others again');

  // Loading the page again
  ida.close();
  await w.run(3);
  ida.load();
  ida.play();
  await w.run(4);
  same([ida.room.code, ann.names().includes('ida')], [ann.room.code, true], 'after loading the page again');

  // Without wanting to meet anybody
  ida.city.set(false);
  await w.run(60);
  same([ida.room.state, ann.names()], ['solo', ['cat', 'dee', 'eva']], 'switched off');
  ida.close();
  await w.run(3);
  ida.load();
  ida.play();
  await w.run(10);
  same(ida.room.state, 'solo', 'and it stays off');
  ida.city.set(true);
  await w.run(4);
  same(ida.room.code, ann.room.code, 'switched on again');

  // Somebody the player does not want to see
  const heard = [];
  ann.room.on('emote', (msg) => heard.push(msg.by ?? 'x'));
  ann.room.hide('cat');
  await w.run(2);
  same([ann.names(), ann.room.hidden, more[0].names()], [['dee', 'eva', 'ida'], 1, ['ann', 'dee', 'eva', 'ida']], 'hidden');
  more[0].room.send({ part: 'ride', type: 'ask' }, 'ann');
  const asked = [];
  ann.room.on('ride', (msg, from) => asked.push(from));
  more[0].switchNetwork();
  await w.run(20);
  same([ann.names(), asked], [['dee', 'eva', 'ida'], []], 'and stays hidden after coming back');
  ann.close();
  await w.run(3);
  ann.load();
  ann.play();
  await w.run(5);
  same([ann.names(), ann.room.hidden], [['dee', 'eva', 'ida'], 1], 'also after loading the page again');
  ann.room.hideNobody();
  await w.run(5);
  same([ann.names(), ann.room.hidden], [['cat', 'dee', 'eva', 'ida'], 0], 'shown again');

  // The same player on another device: the newer one stays, and they do not throw each other out in turns
  const twin = phone('dee');
  await w.run(60);
  same([twin.room.state, more[1].room.state], ['online', 'solo'], 'the same player twice');
});

check('the open city and its server', async () => {
  const w = world();
  const ask = (origin, who = 'x') => w.cloud.fetch('https://revere.example/city', { ...(origin && { origin }), 'cf-connecting-ip': who });
  const { status, headers, body } = await ask('https://revere.example');
  same([status, headers.get('Cache-Control'), N.isCity(JSON.parse(body).code)], [200, 'no-store', true], 'an answer');
  same([(await ask('')).status, (await ask('https://evil.example')).status], [200, 403], 'who may ask');
  for (let i = 0; i < 400; i++) await ask('', 'pest');
  same((await ask('', 'pest')).status, 429, 'somebody who asks all the time');

  // Nobody can take a room of the open city for themselves, and it needs no opening
  const [pat, kim] = [new Stranger(w, 'pat'), new Stranger(w, 'kim')];
  await pat.connect(N.cityCode(5), true);
  pat.hi({ make: true });
  await kim.connect(N.cityCode(5));
  kim.hi();
  await w.run(1);
  same([pat.last('no')?.why, kim.last('in')?.slot], ['taken', 0], 'making one, and coming into one');
  same(new Set(Array.from({ length: N.CITIES }, (_, n) => N.readCode(N.cityCode(n)))).size, N.CITIES, 'every code can be read');

  // The server forgets all about it, and still knows what kind of room it is
  await w.run(30);
  w.cloud.room(N.cityCode(5)).crash();
  const lee = new Stranger(w, 'lee');
  await lee.connect(N.cityCode(5));
  lee.hi();
  lee.say({ t: 'c', card: { id: 'lee', name: 'fuuuck', look: { person: 'hooper' }, vehicle: { car: 'camry', paint: null }, park: { won: 0, streak: 0 } } });
  await w.run(1);
  const max = new Stranger(w, 'max');
  await max.connect(N.cityCode(5));
  max.hi();
  await w.run(1);
  ok(max.last('in').players.some((p) => p.card.id === 'lee' && p.card.name === 'Driver'), 'a name after the server started over');

  // Waiting for somebody costs next to nothing
  const lone = w.phone('lone', { open: true });
  lone.pose = along(streetDrive(3, 120));
  lone.play();
  await w.run(5);
  const before = { ...w.cloud.used };
  await w.run(1800);
  const { used } = w.cloud;
  const hourly = (used.messages - before.messages + used.requests - before.requests) * 2;
  ok(hourly < 130, `driving alone in the open city: ${hourly} messages and requests an hour`);
  ok(used.rowsWritten - before.rowsWritten < 20, `${used.rowsWritten - before.rowsWritten} rows written in half an hour alone`);
});

check('a race', async () => {
  const w = world();
  const phones = ['ann', 'bob', 'cat'].map((id) => w.phone(id, { line: LINES.phone }));
  const [ann, bob, cat] = phones;
  for (const p of phones) {
    p.pose = standing();
    p.news = [];
    p.room.on('race', (msg, from) => p.news.push([msg.type === 'news' ? msg.race : msg.why, from]));
    p.race = () => p.news.at(-1)?.[0];
    p.tell = (msg) => p.room.send({ part: 'race', ...msg });
  }
  await w.together(...phones);
  const course = { course: 'test', gates: 4, length: 2000 };
  ann.tell({ type: 'call', ...course });
  await w.run(0.5);
  same([bob.race()?.stage, bob.race()?.by, bob.race()?.racers.map((r) => r.id), cat.news.at(-1)?.[1]], ['call', 'ann', ['ann'], null], 'everybody hears of it');
  const { id } = ann.race();
  bob.tell({ type: 'call', ...course });
  await w.run(0.5);
  same(bob.race(), 'busy', 'only one at a time');
  bob.tell({ type: 'in', race: id });
  await w.run(0.5);
  same([ann.race().stage, ann.race().racers.length], ['call', 2], 'one comes along, and one has said nothing yet');
  cat.tell({ type: 'out', race: id });
  await w.run(0.5);
  const start = ann.race().start;
  same([ann.race().stage, bob.race().start === start, ann.race().racers.map((r) => r.id).sort()], ['race', true, ['ann', 'bob']], 'everybody has answered, so it starts at once');
  ok(start - ann.room.now() > 6 && start - ann.room.now() < 8.5, `it starts in ${start - ann.room.now()} s`);

  // Through the gates, and what cannot be
  const pass = (p, n, at) => p.tell({ type: 'gate', race: id, gates: n, at });
  await w.run(9);
  pass(ann, 1, ann.room.now());
  pass(bob, 1, ann.room.now() + 20);
  pass(bob, 2, bob.room.now());
  pass(cat, 1, cat.room.now());
  await w.run(0.5);
  same(ann.race().racers.map((r) => `${r.id} ${r.gates}`).sort(), ['ann 0', 'bob 0'], 'half a kilometer in one second, a time to come, a gate left out');
  await w.run(12);
  // Bob is in a tunnel, and what he says comes late but counts
  bob.tunnel(9);
  pass(bob, 1, bob.room.now());
  await w.run(1);
  pass(ann, 1, ann.room.now());
  await w.run(9);
  same(N.standings(ann.race()).map((r) => `${r.id} ${r.gates}`), ['bob 1', 'ann 1'], 'who was there first, not who said so first');
  for (const n of [2, 3]) {
    await w.run(10);
    pass(ann, n, ann.room.now());
    pass(bob, n, bob.room.now());
  }
  await w.run(10);
  const [first, second] = [ann.room.now(), ann.room.now() + 0.05];
  pass(ann, 4, second);
  await w.run(0.2);
  pass(bob, 4, first);
  await w.run(1);
  same([cat.race().stage, N.standings(cat.race()).map((r) => r.id), +(N.standings(cat.race())[0].at - first).toFixed(3)], ['over', ['bob', 'ann'], 0], 'won by a twentieth of a second');
  await w.run(40);
  same(ann.race(), null, 'and then it is history');

  // Nobody comes along, and the one who called it gives up
  cat.tell({ type: 'call', ...course });
  await w.run(27);
  same([cat.race().stage, cat.race().racers.length], ['race', 1], 'alone after a while');
  cat.tell({ type: 'out', race: cat.race().id });
  await w.run(0.5);
  same([ann.race().stage, ann.race().racers[0].out], ['over', true], 'given up');

  // The one who called it leaves before it starts, another one in the middle of it, and the server forgets everything in between
  ann.tell({ type: 'call', ...course });
  await w.run(0.5);
  bob.tell({ type: 'in', race: ann.race().id });
  await w.run(0.5);
  ann.room.leave();
  await w.run(0.5);
  same([bob.race().by, bob.race().racers.map((r) => r.id)], ['bob', ['bob']], 'somebody else has the say');
  cat.tell({ type: 'in', race: bob.race().id });
  await w.run(5);
  same(bob.race().stage, 'race', 'and it starts');
  w.cloud.room(bob.room.code).crash();
  await w.run(20);
  same([bob.race()?.stage, cat.race()?.racers.length], ['race', 2], 'after the server started over');
  const late = w.phone('dee');
  late.room.on('race', (msg) => (late.race = msg.race));
  await w.until(late.room.join(bob.room.code));
  await w.run(1);
  same(late.race?.id, bob.race().id, 'somebody who comes later knows about it');
  const second4 = bob.race().id;
  for (let n = 1; n <= 4; n++) {
    await w.run(10);
    cat.tell({ type: 'gate', race: second4, gates: n, at: cat.room.now() });
  }
  await w.run(5);
  same([bob.race().stage, N.standings(bob.race())[0].id, bob.race().until - bob.room.now() < 60], ['race', 'cat', true], 'the last one has a minute');
  await w.run(65);
  ok(bob.race() === null || (bob.race().stage === 'over' && bob.race().racers.find((r) => r.id === 'bob').out), 'and then it is over without him');
  bob.tell({ type: 'call', course: '<b>', gates: 4, length: 2000 });
  bob.tell({ type: 'call', course: 'test', gates: 1e9, length: 2000 });
  await w.run(1);
  same(bob.race(), 'odd', 'a course that cannot be');
});

check('emotes', async () => {
  const w = world();
  const [ann, bob, cat] = ['ann', 'bob', 'cat'].map((id) => w.phone(id));
  await w.together(ann, bob, cat);
  const heard = [];
  for (const p of [bob, cat]) p.room.on('emote', (m, from) => heard.push(`${p.id}: ${m.by} ${m.id}${from ?? ''}`));
  ann.room.send({ part: 'emote', type: 'say', id: 'hey' });
  for (const id of ['nope', '', null, { a: 1 }, 'constructor']) ann.room.send({ part: 'emote', type: 'say', id });
  await w.run(1);
  same(heard.splice(0).sort(), ['bob: ann hey', 'cat: ann hey'], 'everybody else hears it');
  for (let i = 0; i < 50; i++) ann.room.send({ part: 'emote', type: 'say', id: 'haha' });
  await w.run(1);
  ok(heard.length <= 6, `${heard.length / 2} emotes in a second`);
  await w.run(10);
  heard.length = 0;
  ann.room.send({ part: 'emote', type: 'say', id: 'gg' });
  await w.run(1);
  same(heard.length, 2, 'and again after a while');
});

/** Anything somebody might send who means no good. */
const nonsense = [null, undefined, true, 0, -1, 1e308, NaN, '', 'x', '\u0000', '<img src=x onerror=alert(1)>', 'x'.repeat(500), [], [[]], {}, { a: { b: [] } }, { toString: 1 }, { __proto__: null }, ['c'], ['f', 1, 2, 3], { length: 5 }];
const pick = (list) => list[Math.floor(random() * list.length)];

check('hostile messages of every kind', async () => {
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  ann.pose = standing();
  bob.pose = standing(5);
  const code = await w.together(ann, bob);
  let heard = 0;
  for (const p of [ann, bob]) for (const part of ['sky', 'emote', 'match', 'ride', 'test']) p.room.on(part, () => heard++);
  const parts = ['sky', 'emote', 'match', 'ride', 'test', '__proto__', 'constructor', ''];
  const forms = [
    () => pick(nonsense),
    () => ({ t: pick(['p', 'c', 'm', 'k', 'z', 'hi', 'bye2', 'got', 'in', 'l', '', 'constructor']), ...Object.fromEntries(['at', 'p', 'card', 'n', 'm', 'to', 'got', 'z', 'id', 'now'].map((k) => [k, pick(nonsense)])) }),
    () => ({ t: 'p', at: pick([1, w.time.now() / 1000, w.time.now(), -5]), p: [pick(['c', 'f', 't', 'r', 'x']), ...Array.from({ length: Math.floor(random() * 23) }, () => pick(nonsense))], got: pick(nonsense) }),
    () => ({ t: 'c', card: { id: pick(['mallory', 'ann', 5]), name: pick(nonsense), look: pick([{ person: pick(nonsense), shirt: pick(nonsense) }, null]), vehicle: { car: pick(nonsense), paint: pick(nonsense), street: pick(nonsense) }, park: pick(nonsense) } }),
    () => ({ t: 'm', n: pick([undefined, 1, 2, 1e15, ...nonsense]), to: pick([undefined, 'ann', 'bob', 'mallory', 'nobody', '__proto__', 5]), m: { part: pick(parts), type: pick(['say', 'pick', 'hello', 'play', '', 5]), id: pick(['hey', ...nonsense]), time: pick(['day', ...nonsense]), event: pick(nonsense) } }),
    () => ({ t: 'z', z: pick([true, false, ...nonsense]) }),
    () => ({ t: 'k', at: pick(nonsense), got: pick([1e9, ...nonsense]) }),
  ];
  let closed = 0;
  for (let round = 0; round < 40; round++) {
    const mallory = new Stranger(w, `mallory${round % 3}`);
    await mallory.connect(code);
    if (round % 4) mallory.hi({ page: pick(nonsense), got: pick(nonsense) });
    for (let i = 0; i < 60; i++) {
      // Whatever cannot be read at all ends the connection, so half of them stay clear of that
      const msg = pick(round % 2 ? forms : forms.slice(1))();
      mallory.say(round % 2 && random() < 0.05 ? '{"t":' : (JSON.stringify(msg) ?? 'undefined'));
      if (i % 20 === 0) await w.run(1);
    }
    await w.run(1);
    if (mallory.closed !== null) closed++;
  }
  ok(closed > 10, `only ${closed} of 40 were shown out`);
  ok(heard > 0, 'nothing got through at all, so this shows nothing');
  same([...ann.errors, ...bob.errors], [], 'errors in the games of the others');
  same([ann.room.state, bob.room.state], ['online', 'online'], 'the others');
  ok(ann.friend(bob).pose.x === 5 && !ann.friend(bob).away, `Ann sees Bob at ${JSON.stringify(ann.friend(bob).pose)}`);
  // Longer than anything the game says
  const big = await new Stranger(w, 'big').connect(code);
  big.say('x'.repeat(100_000));
  await w.run(1);
  same(big.closed, N.CLOSED.unreadable, 'a message of 100 kB');
});

check('floods', async () => {
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  for (const p of [ann, bob]) p.pose = standing();
  const code = await w.together(ann, bob);
  let got = 0;
  ann.room.on('test', () => got++);
  const loud = await new Stranger(w, 'loud').connect(code);
  loud.hi();
  await w.run(1);
  for (let i = 0; i < 2000; i++) loud.say({ t: 'm', n: i + 1, m: { part: 'test', type: 'x' }, to: 'ann' });
  await w.run(1);
  ok(got <= 330, `${got} of 2000 got through`);
  same(loud.closed, N.CLOSED.tooMuch, 'the flood was cut off');
  // From then on nothing is heard on that connection, or what was left out would be missing without a word
  let time = 1000;
  const numbers = [];
  const hub = new N.Hub(() => time, [() => ({ part: 'test', hear: (_, m) => numbers.push(m.n) })]);
  const ear = hub.connect({ send: () => {}, close: () => {} });
  const card = { id: 'dee', name: 'Dee', look: { person: 'hooper' }, vehicle: { car: 'camry' } };
  ear.hear(JSON.stringify({ t: 'hi', v: N.PROTOCOL, key: 'k'.repeat(20), card, make: true, page: 'p', got: 0 }));
  for (let n = 1; n <= 800; n++) {
    ear.hear(JSON.stringify({ t: 'm', n, m: { part: 'test', type: 'x', n } }));
    time += n < 400 ? 0 : 0.1;
  }
  ok(numbers.length > 300 && numbers.length === numbers.at(-1), `heard ${numbers.length} letters, the last of them number ${numbers.at(-1)}`);
  // Many who say nothing do not keep friends out
  const silent = [];
  for (let i = 0; i < 30; i++) silent.push(await new Stranger(w, `s${i}`).connect(code));
  same(await w.until(w.phone('cat').room.join(code)), 'joined', 'a friend while others knock');
  ok(w.cloud.room(code).sockets.size < 12, `${w.cloud.room(code).sockets.size} connections`);
  const rude = await new Stranger(w, 'rude').connect(code);
  for (let i = 0; i < 10; i++) rude.say({ t: 'p', at: 1, p: [] });
  await w.run(1);
  same(rude.closed, N.CLOSED.tooMuch, 'talking before saying who they are');
  // One visitor cannot use up the day by opening rooms
  let opened = 0;
  for (let i = 0; i < 100; i++) opened += (await new Stranger(w, 'greedy').connect(`ABC${'DEFGHJKMNPQ'[i % 11]}${'RSTUVWXYZ'[i % 9]}`, true)).status === 101;
  ok(opened <= 20, `one visitor opened ${opened} rooms at once`);
  const sly = await new Stranger(w, 'sly').connect('QQQQQ');
  sly.hi({ make: true });
  await w.run(1);
  same(sly.last('no')?.why, 'missing', 'opening one without asking for it');
  same([ann.room.state, ann.errors], ['online', []], 'Ann');
});

check('the room sleeps when nothing happens', async () => {
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  ann.pose = along(streetDrive(1, 30));
  bob.pose = along(streetDrive(1, 30), 6);
  const code = await w.together(ann, bob);
  const room = w.cloud.room(code);
  await w.run(30);
  const { busy, timers } = w.cloud.used;
  await w.run(120);
  same([w.cloud.used.busy - busy, w.cloud.used.timers - timers], [0, 0], 'driving around needs no timer');
  // Alone in the room, somebody says nothing at all for a while, and the connection lives on through the sleep
  bob.room.leave();
  await w.run(5);
  const sent = w.sent.get('ann');
  const woken = room.woken;
  await w.run(600);
  ok(w.sent.get('ann') - sent <= 15, `Ann alone sent ${w.sent.get('ann') - sent} messages in ten minutes`);
  ok(room.woken > woken, 'the room never slept');
  same(await w.until(bob.room.join(code)), 'joined', 'Bob comes back');
  await w.run(1);
  same([ann.names(), bob.names(), bob.friend(ann).slot], [['bob'], ['ann'], 0], 'they see each other');
  ok(bob.friend(ann).pose !== null, 'Bob does not see where Ann is');

  // Everyone locks their phone, and nothing runs all night
  for (const p of [ann, bob]) p.hide();
  await w.run(15 * 60);
  const before = { ...w.cloud.used };
  await w.run(9 * 3600);
  const { requests, messages, rowsWritten } = w.cloud.used;
  same([w.cloud.used.busy - before.busy, messages - before.messages, requests - before.requests, rowsWritten - before.rowsWritten], [0, 0, 0, 0], 'over night');
  for (const p of [ann, bob]) p.hide(false);
  await w.run(5);
  same([ann.room.state, ann.names(), bob.names()], ['online', ['bob'], ['ann']], 'in the morning');
});

check('what the room knows survives a sleep', async () => {
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  for (const p of [ann, bob]) p.pose = standing();
  const code = await w.together(ann, bob);
  const room = w.cloud.room(code);
  const heard = [];
  bob.room.on('test', (m) => heard.push(m.n));
  bob.room.on('sky', (m) => heard.push(m.time));
  ann.room.send({ part: 'sky', type: 'hello', time: 'night', weather: 'clear' });
  ann.change({ name: 'Annie' });
  await w.run(5);
  // Bob's phone is locked and his connection open. Ann is there, but says nothing for long
  bob.hide();
  ann.stop();
  await w.run(20);
  const woken = room.woken;
  await w.run(40);
  for (let n = 1; n <= 3; n++) {
    ann.room.send({ part: 'test', type: 'x', n }, 'bob');
    await w.run(15);
  }
  ok(room.woken >= woken + 3, `the room slept ${room.woken - woken} times`);
  same(heard, [1, 2, 3], 'letters after a sleep');
  bob.network++; // gone while the room sleeps
  ann.room.send({ part: 'test', type: 'x', n: 4 }, 'bob');
  await w.run(30);
  bob.hide(false);
  ann.play();
  await w.run(5);
  bob.room.send({ part: 'sky', type: 'hello', time: 'day', weather: 'mist' });
  await w.run(1);
  same(heard, [1, 2, 3, 4, 'night'], 'a letter that waited, and the sky');
  same([bob.friend(ann).card.name, bob.room.slot, bob.friend(ann).slot], ['Annie', 1, 0], 'names and places');
  // A save from another version must not make the room unusable for ever
  room.storage.set('room', '{"members":[{"card":null}],"parts":{},"emptyAt":0}');
  room.crash();
  await w.run(10);
  same([ann.room.state, ann.names(), ann.room.code], ['online', ['bob'], code], 'after a save nobody can read');
});

check('a room stays good for a day', async () => {
  const w = world();
  const [ann, cat, bob] = [w.phone('ann'), w.phone('cat'), w.phone('bob')];
  const code = await w.together(ann, cat);
  const room = w.cloud.room(code);
  ann.room.leave();
  ann.stop();
  await w.run(5);
  // The other phone runs out of battery, and the connection only breaks hours later
  cat.die();
  await w.run(3600);
  for (const socket of room.sockets) socket.visitor.close(1006);
  await w.run(22 * 3600);
  same(await w.until(bob.room.join(code)), 'joined', 'after 23 hours');
  same(bob.names(), [], 'nobody is left in it');
  bob.room.leave();
  await w.run(23.5 * 3600);
  same(await w.until(bob.room.join(code)), 'joined', 'the day starts again with every visit');
  bob.room.leave();
  await w.run(24.5 * 3600);
  same([room.storage.size, room.alarmAt], [0, null], 'what is left of it after a day');
  same(await w.until(bob.room.join(code)), 'missing', 'after more than a day');
});

check('what somebody shows the others, such as a game they play', () => {
  let time = 1000;
  const hub = new N.Hub(() => time, []);
  const visitor = (id) => {
    const v = { got: [], closed: null };
    v.ear = hub.connect({ send: (t) => v.got.push(JSON.parse(t)), close: (c) => (v.closed = c) });
    v.say = (m) => v.ear.hear(JSON.stringify(m));
    v.seen = () => v.got.filter((m) => m.t === 'x');
    v.say({ t: 'hi', v: N.PROTOCOL, key: `${id}${'k'.repeat(20)}`, card: { id, name: id, look: { person: 'hooper' }, vehicle: { car: 'camry' } }, make: id === 'ann', page: 'p1', got: 0 });
    return v;
  };
  const [ann, bob, cat] = ['ann', 'bob', 'cat'].map(visitor);
  hub.unsaved = false;
  ann.say({ t: 'x', at: 5, x: { part: 'court', s: [1, 2] } });
  same(bob.seen(), [{ t: 'x', id: 'ann', at: 5, x: { part: 'court', s: [1, 2] } }], 'Bob sees it');
  same([ann.seen().length, cat.seen().length, hub.unsaved], [0, 1, false], 'so does Cat, Ann does not, and nothing is written down');
  cat.say({ t: 'z', z: true });
  bob.ear.closed(1006);
  ann.say({ t: 'x', at: 6, x: { part: 'court' } });
  same([bob.seen().length, cat.seen().length], [1, 1], 'nobody gets it later who is not there');
  for (const x of [null, 5, 'court', [], { part: 7 }]) ann.say({ t: 'x', at: 7, x });
  ann.say({ t: 'x', at: 'now', x: { part: 'court' } });
  cat.say({ t: 'z', z: false });
  same([cat.seen().length, ann.closed], [1, null], 'nonsense goes nowhere');
  for (let i = 0; i < 250; i++) ann.say({ t: 'x', at: 8, x: { part: 'court' } });
  ok(cat.seen().length < 125 && ann.closed === null, `of too many, some are left out: ${cat.seen().length}`);
});

check('the referee of a game', () => {
  let time = 1000;
  const log = [];
  let score = 0;
  let deadline = false;
  const part = (services) => ({
    part: 'match',
    joined: (id) => log.push(`${id} joined`),
    left: (id) => log.push(`${id} left, ${[...services.players().keys()].join('+') || 'nobody'} there`),
    hear: (from, m) => {
      score += m.points ?? 0;
      services.sendAll({ part: 'match', type: 'score', score });
    },
    tick: () => log.push('tick'),
    busy: () => deadline,
    save: () => ({ score }),
    restore: (saved) => (score = saved.score),
  });
  const visitor = (hub, id, page = 'p1', got = 0, whose) => {
    const v = { got: [], closed: null };
    v.ear = hub.connect({ send: (t) => v.got.push(JSON.parse(t)), close: (c) => (v.closed = c) }, whose);
    v.say = (m) => v.ear.hear(JSON.stringify(m));
    if (!whose) v.say({ t: 'hi', v: N.PROTOCOL, key: `${id}${'k'.repeat(20)}`, card: { id, name: id, look: { person: 'hooper' }, vehicle: { car: 'camry' } }, make: id === 'ann', page, got });
    return v;
  };
  let hub = new N.Hub(() => time, [part]);
  const ann = visitor(hub, 'ann');
  let bob = visitor(hub, 'bob');
  same(log.splice(0), ['ann joined', 'bob joined'], 'both come');
  hub.tick();
  same([log.splice(0), hub.busy], [[], false], 'nothing to wait for');
  deadline = true;
  hub.tick();
  same([log.splice(0), hub.busy], [['tick'], true], 'a deadline');
  deadline = false;
  bob.say({ t: 'm', n: 1, m: { part: 'match', type: 'point', points: 2 } });
  bob.say({ t: 'm', n: 1, m: { part: 'match', type: 'point', points: 2 } });
  same([score, ann.got.at(-1).m.score], [2, 2], 'a point that comes twice counts once');
  // Bob loses the connection: his game waits 25 seconds, and his place longer
  bob.ear.closed(1006);
  time += 20;
  hub.tick();
  ann.say({ t: 'k', at: 1 });
  same(log.splice(0), [], 'after 20 seconds');
  bob = visitor(hub, 'bob', 'p1', bob.got.filter((m) => m.t === 'm').at(-1).n);
  same([log.splice(0), bob.got[0].fresh, bob.got[0].got, bob.got.length], [[], false, 1, 1], 'Bob goes on where he was');
  bob.ear.closed(1006);
  time += 26;
  ann.say({ t: 'k', at: 1 });
  hub.tick();
  same([log.splice(0), hub.size], [['bob left, ann there'], 2], 'after 26 seconds');
  bob = visitor(hub, 'bob');
  same([log.splice(0), bob.got[0].fresh, bob.got[0].slot], [['bob joined'], false, 1], 'Bob is late for the game, but still himself');
  bob = visitor(hub, 'bob', 'p2');
  same([log.splice(0), bob.got[0].fresh, bob.got[0].got], [['bob left, ann there', 'bob joined'], true, 0], 'Bob loaded the page again');
  // The server forgets the room and gets it back
  const saved = JSON.parse(JSON.stringify(hub.save()));
  same(saved.parts, { match: { score: 2 } }, 'what is written down');
  score = 0;
  hub = new N.Hub(() => time, [part], saved);
  same([score, log.splice(0)], [2, []], 'the referee knows the score again');
  const annAgain = visitor(hub, 'ann', 'p1', 0, 'ann');
  hub.tick();
  time += 26;
  annAgain.say({ t: 'k', at: 1 });
  hub.tick();
  same(log.splice(0), ['bob left, ann there'], 'whose connection did not last through it');
  same(hub.due, time - 26 + 150, 'when his place is given up');
  // Loud and wrong things in the referee's own ear are its own business, but they must not reach the server
  same(typeof hub.save(), 'object', 'still there');
});

/** Remembers where somebody really was. Gives a function that tells for any moment on the room's clock, later and later ones. */
function trackOf(phone) {
  const track = [];
  let k = 0;
  phone.onFrame = (t) => {
    phone.at = phone.pose(t);
    track.push({ at: phone.room.now(), pose: phone.at });
  };
  return (time) => {
    while (k < track.length - 2 && track[k + 1].at <= time) k++;
    const [a, b] = [track[k], track[k + 1]];
    if (!b || a.at > time || b.at < time || Math.hypot(b.pose.x - a.pose.x, b.pose.z - a.pose.z) > 3) return null;
    const u = (time - a.at) / (b.at - a.at);
    return { x: a.pose.x + (b.pose.x - a.pose.x) * u, z: a.pose.z + (b.pose.z - a.pose.z) * u, heading: a.pose.heading };
  };
}

/** For this long after late news, somebody may still be on the way to where they should be (s). */
const CATCH_UP = 0.4;

/** Compares what one phone draws of another with what really happened. */
async function lookAt(poses, line, seconds) {
  const w = world();
  const [ann, bob] = [w.phone('ann', { line }), w.phone('bob', { line, skew: 400 })];
  ann.pose = along(poses);
  const first = poses[0];
  bob.pose = (t) => ({ ...standing(), x: (ann.at ?? first).x + 12, z: (ann.at ?? first).z, t });
  const really = trackOf(ann);
  await w.together(ann, bob);
  for (const p of [ann, bob]) {
    p.stop();
    p.play(60);
  }
  await w.run(4);
  const friend = bob.friend(ann);
  // News of something that Bob had already drawn by the time it came: a lost packet, or a line slower than usual
  const late = [];
  const hear = friend.hear.bind(friend);
  friend.hear = (heard, now) => {
    if (heard.at < friend.shownAt) late.push({ from: heard.at, until: now + CATCH_UP });
    hear(heard, now);
  };
  const frames = [];
  let last = null;
  bob.onFrame = () => {
    const at = friend.shownAt;
    const real = really(at);
    if (!real) return (last = null);
    const { x, z, heading } = friend.pose;
    const now = bob.room.now();
    const f = { at, now, off: Math.hypot(x - real.x, z - real.z), turned: Math.abs(wrapAngle(heading - real.heading)), backward: false, stuck: false };
    if (last) {
      const [rx, rz] = [real.x - last.real.x, real.z - last.real.z];
      const step = Math.hypot(rx, rz);
      const drawnStep = step > 0.01 ? ((x - last.x) * rx + (z - last.z) * rz) / step : 0;
      f.backward = step > 0.02 && drawnStep < -0.006;
      f.stuck = step > 0.06 && drawnStep < step * 0.25;
    }
    frames.push(f);
    last = { x, z, real };
  };
  const before = w.sent.get('ann');
  await w.run(seconds);
  const inTime = frames.filter((f) => !late.some((l) => f.at >= l.from && f.now <= l.until));
  const most = (list, part) => list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] ?? 0;
  const mean = (list) => list.reduce((n, x) => n + x, 0) / list.length;
  return {
    'messages/s': +((w.sent.get('ann') - before) / seconds).toFixed(2),
    'behind ms': Math.round(mean(frames.map((f) => f.now - f.at)) * 1000),
    'off by cm': +(mean(frames.map((f) => f.off)) * 100).toFixed(1),
    'frames in time %': Math.round((inTime.length / frames.length) * 100),
    '99% within cm': Math.round(most(inTime.map((f) => f.off), 0.99) * 100),
    '99% turned within °': +(most(inTime.map((f) => f.turned), 0.99) * 57.3).toFixed(1),
    backward: inTime.filter((f) => f.backward).length,
    stuck: inTime.filter((f) => f.stuck).length,
    frames: frames.length,
  };
}

/**
 * Nobody can know what a friend does while the news of it is stuck on the way, so that only counts for the average. In
 * all other frames, friends have to be where they really were, and move the way they did.
 */
check('friends move smoothly', async () => {
  const table = {};
  const street = streetDrive(1, 90);
  const looks = [
    ['a street, good line', street, LINES.good, { off: 8, most: 30, frames: 0, inTime: 95 }],
    ['a street, on cellular', street, LINES.phone, { off: 9, most: 30, frames: 0, inTime: 85 }],
    ['a street, bad line', street, LINES.bad, { off: 18, most: 40, frames: 0.002, inTime: 70 }],
    ['fooling around, on cellular', () => wildDrive(60), LINES.phone, { off: 16, most: 40, frames: 0.003, inTime: 85 }],
    ['walking, on cellular', () => footWork(60, false), LINES.phone, { off: 9, most: 30, frames: 0.005, inTime: 85 }],
    ['at the hoop, good line', () => footWork(60, true), LINES.good, { off: 9, most: 30, frames: 0.01, inTime: 95 }],
    ['at the hoop, on cellular', () => footWork(60, true), LINES.phone, { off: 20, most: 40, frames: 0.01, inTime: 80 }],
    ['at the hoop, bad line', () => footWork(60, true), LINES.bad, { off: 55, most: 50, frames: 0.015, inTime: 40 }],
  ];
  for (const [what, moves, line, limit] of looks) {
    startOver(); // or each would depend on the ones before, and on the map
    const poses = typeof moves === 'function' ? moves() : moves;
    const r = await lookAt(poses, line, poses.length * DT - 10);
    table[what] = r;
    ok(r.frames > 1000, `${what}: only ${r.frames} frames to look at`);
    ok(r['off by cm'] <= limit.off, `${what}: off by ${r['off by cm']} cm, at most ${limit.off}`);
    ok(r['frames in time %'] >= limit.inTime, `${what}: only ${r['frames in time %']}% of the frames had their news in time`);
    ok(r['99% within cm'] <= limit.most, `${what}: 99% within ${r['99% within cm']} cm, at most ${limit.most}`);
    ok(r.backward + r.stuck <= limit.frames * r.frames, `${what}: ${r.backward} frames backward and ${r.stuck} stuck`);
  }
  console.table(table);
});

check('when messages stop', async () => {
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  let t0 = null;
  ann.pose = (t) => ({ ...standing(), kind: 'car', x: (t0 ??= t, t - t0) * 14, heading: Math.PI / 2, speed: 14, steer: 0, pitch: 0, roll: 0, braking: false, drifting: false, boosting: false, siren: false });
  bob.pose = standing();
  await w.together(ann, bob);
  await w.run(5);
  const friend = bob.friend(ann);
  const from = friend.pose.x;
  same(friend.silence, 0, 'silence while all is well');
  ann.network++;
  ann.stop();
  let last = friend.pose.x;
  let backward = false;
  bob.onFrame = () => {
    backward ||= friend.pose.x < last - 1e-6;
    last = friend.pose.x;
  };
  await w.run(6);
  ok(!backward && friend.pose.speed < 0.1 && last - from < 14 * 4, `rolled ${Math.round(last - from)} m and still does ${friend.pose.speed.toFixed(1)} m/s`);
  ok(friend.silence > 2 && friend.silence < 6, `silence is ${friend.silence.toFixed(1)}`);
  await w.run(25);
  same([friend.lost, bob.names()], [true, ['ann']], 'the room noticed');
  // Somebody who was in the middle of a jump comes down
  const cat = w.phone('cat');
  cat.pose = { ...standing(4), jump: 0.8 };
  await w.until(cat.room.join(bob.room.code));
  cat.play();
  await w.run(1);
  ok(bob.friend(cat).pose.jump > 0.7, 'Cat is in the air');
  cat.network++;
  cat.stop();
  await w.run(3);
  ok(bob.friend(cat).pose.jump < 0.05, `Cat hangs in the air at ${bob.friend(cat).pose.jump}`);
});

check('running on after a jump', async () => {
  // What is said in the air only counts for a moment, and coming down is hardly news. So something has to follow
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  ann.pose = (t) => ({ ...standing(t * 5), heading: Math.PI / 2, speed: 5, jump: Math.max(0, 4.4 * (t % 1.9) - 6 * (t % 1.9) ** 2), body: { anim: 'run' } });
  bob.pose = standing(5, 5);
  await w.together(ann, bob);
  await w.run(3);
  const friend = bob.friend(ann);
  let slowest = Infinity;
  let last = null;
  bob.onFrame = (t) => {
    const { x } = friend.pose;
    if (last) slowest = Math.min(slowest, (x - last.x) / (t - last.t));
    last = { x, t };
  };
  await w.run(60);
  ok(slowest > 4, `Bob sees Ann slow down from 5 to ${slowest.toFixed(1)} m/s`);
});

check('late news of a turn on foot', async () => {
  // Ann runs to and fro, and whenever she turns back, nothing gets through for a moment. Bob sees her run on
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  ann.pose = (t) => ({ ...standing(Math.abs(((t + 2) % 4) - 2) * 6), heading: t % 4 < 2 ? Math.PI / 2 : -Math.PI / 2, speed: 6, body: { anim: 'run' } });
  bob.pose = standing(6, 5);
  const really = trackOf(ann);
  const { onFrame } = ann;
  ann.onFrame = (t) => {
    onFrame(t);
    if (Math.abs((t % 4) - 2) < 0.02) ann.tunnel(0.8);
  };
  await w.together(ann, bob);
  const friend = bob.friend(ann);
  const hear = friend.hear.bind(friend);
  let newsAt = Infinity;
  friend.hear = (heard, now) => {
    if (now - heard.at > 0.5) newsAt = now;
    hear(heard, now);
  };
  let wrong = 0;
  let after = 0;
  bob.onFrame = () => {
    const real = really(friend.shownAt);
    if (!real) return;
    const off = Math.abs(friend.pose.x - real.x);
    wrong = Math.max(wrong, off);
    const since = bob.room.now() - newsAt;
    if (since > CATCH_UP && since < 1.5) after = Math.max(after, off);
  };
  await w.run(40);
  ok(wrong > 4, `only ${wrong.toFixed(1)} m off, so this shows nothing`);
  ok(after < 0.4, `still ${after.toFixed(1)} m off when the news has been there for a while`);
});

check('moved somewhere else', async () => {
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  ann.pose = (t) => ({ ...standing(t > 6 ? 400 : 0), kind: 'car', steer: 0, pitch: 0, roll: 0, braking: false, drifting: false, boosting: false, siren: false });
  bob.pose = standing(3);
  await w.together(ann, bob);
  const seen = new Set();
  bob.onFrame = () => seen.add(Math.round(bob.friend(ann).pose.x / 10) * 10);
  await w.run(10);
  same([...seen], [0, 400], 'where Ann was drawn');
});

check('riding along', async () => {
  const w = world();
  const [ann, bob] = [w.phone('ann'), w.phone('bob')];
  ann.pose = along(streetDrive(3, 60));
  bob.pose = { kind: 'passenger', driver: 'ann', seat: 1 };
  await w.together(ann, bob);
  const before = w.sent.get('bob');
  await w.run(60);
  same(ann.friend(bob).pose, { kind: 'passenger', driver: 'ann', seat: 1 }, 'Ann sees Bob');
  ok(w.sent.get('bob') - before <= 12, `a passenger sent ${w.sent.get('bob') - before} messages in a minute`);
});

/** Messages an hour, for friends who do the same thing all the time. */
async function anHour(friends, doing) {
  const w = world();
  const phones = Array.from({ length: friends }, (_, i) => w.phone(`p${i}`, { line: LINES.phone }));
  phones.forEach((p, i) => (p.pose = doing(i)));
  await w.together(...phones);
  const before = { ...w.cloud.used };
  const seconds = 60;
  await w.run(seconds);
  const used = w.cloud.used;
  return { messages: ((used.messages - before.messages) * 3600) / seconds, rows: ((used.rowsWritten - before.rowsWritten) * 3600) / seconds, busy: ((used.busy - before.busy) * 3600) / seconds };
}

check('what an hour costs', async () => {
  const together = streetDrive(1, 120);
  const apart = Array.from({ length: 6 }, (_, i) => streetDrive(i + 2, 120));
  const hoops = Array.from({ length: 6 }, () => footWork(120, true));
  const ways = {
    'driving in a row': [0.35, (i) => (t) => along(together, i * 3)(Math.max(0, t + 5 - i * 1.5))],
    'each their own way': [0.35, (i) => along(apart[i])],
    'at the courts': [0.15, (i) => along(hoops[i], i * 5)],
    'standing around': [0.15, (i) => standing(i * 2)],
  };
  const table = {};
  for (const friends of [2, 4, 6]) {
    let sum = 0;
    const row = {};
    for (const [what, [share, doing]] of Object.entries(ways)) {
      const { messages, rows, busy } = await anHour(friends, doing);
      row[what] = Math.round(messages / 100) * 100;
      sum += messages * share;
      ok(rows < 400, `${what}: ${rows} rows written an hour`);
      ok(busy < 200, `${what}: kept in memory for ${busy} s an hour`);
    }
    row['a mixed hour'] = Math.round(sum / 100) * 100;
    row['hours a day, 20 messages as 1 request'] = Math.round((100_000 * 20) / sum);
    row['hours a day, if each counted'] = +(100_000 / sum).toFixed(1);
    table[`${friends} friends`] = row;
    ok(sum < friends * 6000, `${friends} friends send ${Math.round(sum)} messages an hour`);
  }
  console.table(table);
});

for (const [title, run] of checks) {
  if (only && !title.includes(only)) continue;
  name = title;
  startOver();
  const start = performance.now();
  const before = failed.length;
  try {
    await run();
  } catch (error) {
    failed.push(`${name}: ${error.stack}`);
  }
  for (const w of worlds.splice(0)) for (const error of w.cloud.errors) failed.push(`${name}: the server threw ${error?.stack ?? error}`);
  console.log(`${failed.length > before ? 'FAILED' : 'ok    '}  ${title}  (${((performance.now() - start) / 1000).toFixed(1)} s)`);
}
for (const f of failed) console.error(`FAILED  ${f}`);
console.log(failed.length ? 'verify:rooms FAILED' : 'verify:rooms PASSED');
if (failed.length) process.exitCode = 1;
