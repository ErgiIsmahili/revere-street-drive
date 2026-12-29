/**
 * Tries players with a name and a PIN without a browser: the game's own side (src/game/account.ts) on several devices, against
 * the real server (server/cloudflare/worker.js) in a stand-in for Cloudflare. Hours go by in seconds.
 *
 *   npm run verify:accounts
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { WORKER } from '../server/build.mjs';
import { Cloudflare } from '../server/stand-in.mjs';
import { load, Time } from './rooms-world.mjs';

const GAME = 'https://ergiismahili.github.io';
const time = new Time();
const cloud = new Cloudflare(readFileSync(WORKER, 'utf8'), time);
/** Questions the server is thinking about. Scrambling a PIN takes real time, in which the clock here stands still. */
let thinking = 0;
const settled = async () => {
  do await new Promise(setImmediate);
  while (thinking > 0);
};

const running = new AsyncLocalStorage();

/** One browser: what it stores, whether it has a connection, and the page that is open. */
class Device {
  stored = new Map();
  online = true;
  /** Answers get lost on the way back. */
  deaf = false;
  asked = 0;
  sent = [];

  /** Opens the game, as main.ts does. */
  async start(patience = 3) {
    this.page = null;
    this.listeners = {};
    this.document = { hidden: false, addEventListener: (type, hear) => ((this.listeners[type] ??= []).push(hear)) };
    const page = this.as(() => {
      const profile = new G.ProfileStore();
      return { profile, account: new G.Account(profile, 'wss://rooms.example'), told: [], open: true };
    });
    this.page = page;
    page.account.on((state, why) => page.told.push(why ?? state));
    page.profile.on(({ money }) => money && page.told.push(`$${money.amount}`));
    page.opened = await wait(this.as(() => page.account.start(patience)));
    if (page.opened.is === 'newer' && !page.opened.apart) this.as(() => page.account.choose(page.opened.save));
    return page.opened;
  }

  /** Browser things belong to whichever device is running, also in what it does later. */
  as(work) {
    return running.run(this, work);
  }

  get me() {
    return this.page.profile.me;
  }
  earn(sum) {
    this.as(() => this.page.profile.earn(sum, 'ride'));
  }
  drive(x) {
    this.as(() => this.page.profile.change({ spot: { x, z: 0, heading: 0 } }));
  }
  do(what, ...args) {
    return wait(this.as(() => this.page.account[what](...args)));
  }
  /** The phone is put away, or the page is closed. */
  hide() {
    this.document.hidden = true;
    this.as(() => [...(this.listeners.visibilitychange ?? []), ...(this.listeners.pagehide ?? [])].forEach((hear) => hear()));
  }
  show() {
    this.document.hidden = false;
    this.as(() => this.listeners.visibilitychange.forEach((hear) => hear()));
  }
  /** What the server has of the player. */
  static onServer(key) {
    return cloud.players.get(key)?.storage.get('player') ?? null;
  }
}

/** Lets time go by until a promise is settled. */
async function wait(promise, most = 60) {
  let done = false;
  let value;
  promise.then((v) => ((done = true), (value = v)));
  for (let t = 0; !done && t < most; t += 0.05) {
    await settled();
    if (!done) await time.run(0.05);
  }
  if (!done) throw new Error('no answer');
  return value;
}
/** Lets time go by. */
async function run(seconds) {
  for (let t = 0; t < seconds; t += 0.1) {
    await time.run(0.1);
    if (thinking) await settled();
  }
  await settled();
}

// The browser, as the device that is running sees it
const device = () => running.getStore() ?? nobody;
/** While the game's code is read. */
const nobody = { stored: new Map(), document: { hidden: false, addEventListener: () => {} } };
globalThis.localStorage = {
  getItem: (k) => device().stored.get(k) ?? null,
  setItem: (k, v) => device().stored.set(k, String(v)),
  removeItem: (k) => device().stored.delete(k),
};
globalThis.window = {
  addEventListener: (type, hear) => device().document.addEventListener(type, hear),
  setTimeout: (work, ms) => {
    const on = device();
    const page = on.page;
    return time.setTimeout(() => (on.page === page || !page) && on.as(work), ms);
  },
  clearTimeout: (id) => time.clearTimeout(id),
};
globalThis.document = { addEventListener: (type, hear) => device().document.addEventListener(type, hear), get hidden() { return device().document.hidden; } };
const realNow = performance.now.bind(performance);
Object.defineProperty(performance, 'now', { value: () => time.now() - Date.UTC(2026, 11, 24) });
globalThis.fetch = (url, { method, body, signal }) => {
  const on = device();
  on.asked++;
  on.sent.push(JSON.parse(body));
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
    if (!on.online) return void time.setTimeout(() => reject(new TypeError('Load failed')), 50);
    // The trip there and back takes a moment
    time.setTimeout(async () => {
      thinking++;
      const { status, headers, body: answer } = await cloud.fetch(url, { origin: GAME, 'CF-Connecting-IP': on.address ?? '1.1.1.1' }, method === 'POST' ? body : undefined);
      thinking--;
      if (on.deaf) return;
      if (headers.get('Access-Control-Allow-Origin') !== GAME) return reject(new TypeError('Not allowed'));
      resolve({ ok: status < 400, status, json: async () => JSON.parse(answer) });
    }, 80);
  });
};

const G = load(`export { Account } from './src/game/account'; export { ProfileStore } from './src/game/profile';
  export { nameKey, isEasyPin, isPin, LARGEST_SAVE } from './src/net/accounts';`);

const failed = [];
let name = '';
const ok = (good, what) => good || failed.push(`${name}: ${what}`);
const same = (is, should, what) => ok(isDeepStrictEqual(JSON.parse(JSON.stringify(is ?? null)), JSON.parse(JSON.stringify(should ?? null))), `${what}: ${JSON.stringify(is)}, wanted ${JSON.stringify(should)}`);
const checks = [];
const check = (title, work) => checks.push([title, work]);
/** Somebody new, with a character. */
async function newcomer(called) {
  const d = new Device();
  await d.start();
  d.as(() => d.page.profile.change({ name: called, intro: 'done', tutorial: 'done' }));
  return d;
}
/** The same player on another device: signs in, and the page loads again. */
async function signIn(called, pin) {
  const d = new Device();
  await d.start();
  const reply = await d.do('enter', called, pin);
  if (!reply.ok) return reply;
  d.as(() => d.page.account.accept(reply));
  await d.start();
  return d;
}

check('names and PINs', () => {
  for (const same of [['Roast Beef', 'roast beef', 'ROAST-BEEF', ' Roast  Beef.', 'roastbeef', 'Róast Beef']]) for (const n of same) ok(G.nameKey(n) === 'roastbeef', `${n} is ${G.nameKey(n)}`);
  ok(G.nameKey('José') === G.nameKey('jose'), 'José is not Jose');
  const others = ['សុខា', 'សុខ', 'हिन्दी', 'हन्द', '李小龙', '李小', 'محمد', 'Dee', 'Dee 2', 'Dеe'];
  ok(new Set(others.map(G.nameKey)).size === others.length, `different names are the same player: ${others.map(G.nameKey)}`);
  for (const none of ['...', "'-'", ' . ']) ok(G.nameKey(none) === null, `${none} is a name`);
  for (const easy of ['1111', '0000', '1234', '2345', '6789', '4321', '3210', '1212', '6969', '2580', '2151', '0215']) ok(G.isEasyPin(easy), `${easy} is allowed`);
  for (const fine of ['4071', '1357', '8264', '1112', '9031', '1123']) ok(!G.isEasyPin(fine), `${fine} is not allowed`);
  let easy = 0;
  for (let i = 0; i < 10_000; i++) if (G.isEasyPin(String(i).padStart(4, '0'))) easy++;
  ok(easy < 150, `${easy} PINs are not allowed`);
  for (const no of ['123', '12345', '12a4', '', ' 1234', 1234, null, '१२३४']) ok(!G.isPin(no), `${no} is a PIN`);
});

check('the same player on two devices, one after the other', async () => {
  const phone = await newcomer('Roast Beef');
  same(phone.page.opened, { is: 'guest' }, 'a new device');
  same(phone.page.account.state, 'guest', 'before');
  same(await phone.do('make', 'Roast Beef', '4071'), { ok: true, name: 'Roast Beef' }, 'picking a PIN');
  same([phone.page.account.state, phone.page.account.name], ['saved', 'Roast Beef'], 'after');
  phone.earn(1000);
  await run(30);
  same(Device.onServer('roastbeef').save.cash, 1000, 'money on the server');
  phone.earn(250);
  phone.drive(-500);
  phone.hide();
  await run(1);
  const laptop = await signIn('roast beef', '4071');
  same([laptop.me.name, laptop.me.cash, laptop.me.spot.x, laptop.me.id === phone.me.id, laptop.me.key === phone.me.key], ['Roast Beef', 1250, -500, true, true], 'on the laptop');
  laptop.earn(5000);
  await run(30);
  laptop.hide();
  await run(5);
  // Back on the phone, without a question
  await phone.start();
  same([phone.page.opened.is, phone.page.opened.apart, phone.me.cash], ['newer', false, 6250], 'back on the phone');
  // And once more on the same device
  phone.earn(1);
  phone.hide();
  await run(1);
  await phone.start();
  same([phone.page.opened.is, phone.me.cash, phone.page.account.state], ['same', 6251, 'saved'], 'the phone again');
});

check('two at once: the one opened last has the player', async () => {
  const phone = await newcomer('Fried Clam');
  await phone.do('make', 'Fried Clam', '8264');
  phone.earn(100);
  await run(30);
  const laptop = await signIn('Fried Clam', '8264');
  laptop.earn(50);
  await run(30);
  phone.earn(7);
  await run(30);
  same([phone.page.account.state, laptop.page.account.state], ['elsewhere', 'saved'], 'who plays');
  phone.earn(1000);
  same(phone.me.cash, 107, 'money after it stopped');
  same(Device.onServer('friedclam').save.cash, 150, 'on the server');
  // "Go on here" loads the page again. $7 were earned after the laptop had started, so there is a choice
  const opened = await phone.start();
  same([opened.is, opened.apart, opened.save.cash, phone.me.cash], ['newer', true, 150, 107], 'going on on the phone');
  phone.as(() => phone.page.account.choose(opened.save));
  laptop.earn(5);
  await run(30);
  same([phone.me.cash, laptop.page.account.state], [150, 'elsewhere'], 'then the laptop stops');
  // Two tabs are two pages as well
  const page = phone.page;
  await phone.start();
  same(phone.page.opened.is, 'same', 'a second tab');
  ok(page !== phone.page, 'the same page');
});

check('no connection', async () => {
  const phone = await newcomer('Chowder');
  phone.online = false;
  same((await phone.do('make', 'Chowder', '9031')).why, 'offline', 'picking a PIN');
  same(phone.page.account.state, 'guest', 'still a guest');
  phone.online = true;
  await phone.do('make', 'Chowder', '9031');
  await run(10);
  phone.online = false;
  phone.earn(500);
  await run(600);
  same([phone.page.account.state, phone.me.cash], ['behind', 500], 'after ten minutes without');
  ok(phone.asked < 16, `asked ${phone.asked} times`);
  // The page is closed and opened again, still without
  phone.hide();
  await run(2);
  same((await phone.start()).is, 'offline', 'starting without');
  same(phone.me.cash, 500, 'the money is still here');
  phone.earn(20);
  await run(60);
  phone.online = true;
  phone.as(() => phone.listeners.online.forEach((hear) => hear()));
  await run(400);
  same([phone.page.account.state, Device.onServer('chowder').save.cash], ['saved', 520], 'when it is back');
  // An hour alone, while nobody else played: no question
  phone.online = false;
  phone.earn(30);
  phone.hide();
  await run(2);
  phone.online = true;
  same([(await phone.start()).is, phone.me.cash], ['same', 550], 'later');
  await run(20);
  same(Device.onServer('chowder').save.cash, 550, 'and it arrives');
});

check('played apart from each other', async () => {
  const phone = await newcomer('Cannoli');
  await phone.do('make', 'Cannoli', '1357');
  phone.earn(100);
  await run(30);
  phone.online = false;
  phone.earn(400);
  phone.hide();
  await run(2);
  const laptop = await signIn('Cannoli', '1357');
  same(laptop.me.cash, 100, 'the laptop knows nothing of it');
  laptop.earn(1);
  await run(30);
  phone.online = true;
  let opened = await phone.start();
  same([opened.is, opened.apart], ['newer', true], 'the phone asks');
  phone.as(() => phone.page.account.choose(null));
  await run(20);
  same([phone.me.cash, Device.onServer('cannoli').save.cash], [500, 500], 'keeping the one on the phone');
  // Only moved about: nothing to ask
  phone.online = false;
  phone.drive(77);
  phone.hide();
  await run(2);
  phone.online = true;
  await laptop.start();
  laptop.earn(10);
  await run(30);
  opened = await phone.start();
  same([opened.is, opened.apart, phone.me.cash], ['newer', false, 510], 'only the car was somewhere else');
  // A page that started without a connection and hears later that the player was elsewhere
  await laptop.start();
  laptop.earn(10);
  await run(30);
  phone.online = false;
  await phone.start();
  phone.online = true;
  phone.earn(1);
  await run(400);
  same(phone.page.account.state, 'elsewhere', 'finds out later');
});

check('an answer that comes late', async () => {
  const phone = await newcomer('Cyclone');
  await phone.do('make', 'Cyclone', '4071');
  await run(5);
  const laptop = await signIn('Cyclone', '4071');
  laptop.earn(9);
  await run(30);
  same((await phone.start(0.01)).is, 'offline', 'the game does not wait');
  await run(3);
  same(phone.page.account.state, 'elsewhere', 'and says so afterward');
});

check('an answer that never comes', async () => {
  const phone = await newcomer('Seagull');
  phone.deaf = true;
  same((await phone.do('make', 'Seagull', '4071')).why, 'offline', 'the first try');
  ok(Device.onServer('seagull'), 'the server has the player');
  phone.deaf = false;
  same(await phone.do('make', 'Seagull', '4071'), { ok: true, name: 'Seagull' }, 'the second try');
  phone.earn(3);
  await run(30);
  same([Device.onServer('seagull').save.cash, phone.page.account.state], [3, 'saved'], 'and it goes on');
  // The server got the save, the phone never heard, and the page is gone
  phone.earn(3);
  phone.deaf = true;
  phone.hide();
  await run(2);
  phone.deaf = false;
  const laptop = await signIn('Seagull', '4071');
  laptop.earn(4);
  await run(30);
  const opened = await phone.start();
  same([opened.is, opened.apart, phone.me.cash], ['newer', false, 10], 'nothing to ask');
});

check('names that are taken', async () => {
  const [a, b] = [await newcomer('Slush'), await newcomer('Slush')];
  await a.do('make', 'Slush', '4071');
  same((await b.do('make', 'SLUSH!', '4071')).why, 'taken', 'even with the same PIN');
  same((await b.do('make', '...', '4071')).why, 'odd', 'no name');
  same((await b.do('make', 'Slush 2', '1234')).why, 'odd', 'an easy PIN');
  same((await b.do('make', 'Slush 2', '8264')).ok, true, 'another name');
  same(b.me.name, 'Slush 2', 'which is theirs now');
  same((await b.do('rename', 'slush')).why, 'taken', 'renaming to a taken one');
  same(await b.do('rename', 'SLUSH 2'), { ok: true, name: 'SLUSH 2' }, 'writing it another way');
  b.earn(80);
  same((await b.do('rename', 'Onion Rings')).ok, true, 'renaming');
  b.as(() => b.page.profile.change({ name: 'Onion Rings' }));
  await run(30);
  same([Device.onServer('slush2'), Device.onServer('onionrings').save.cash, Device.onServer('onionrings').save.name], [null, 80, 'Onion Rings'], 'the old name is free');
  const other = await signIn('Onion Rings', '8264');
  same(other.me.cash, 80, 'the PIN stays the same');
  same((await a.do('make', 'Slush 2', '8264')).ok, true, 'somebody else takes the old one');
});

check('wrong PINs', async () => {
  const owner = await newcomer('Lighthouse');
  await owner.do('make', 'Lighthouse', '4071');
  const thief = new Device();
  await thief.start();
  same((await thief.do('enter', 'Nobody', '4071')).why, 'unknown', 'a name nobody has');
  const said = [];
  for (let i = 0; i < 7; i++) said.push(await thief.do('enter', 'Lighthouse', String(5000 + i)));
  same(said.map((r) => r.why), ['wrong', 'wrong', 'wrong', 'wrong', 'wait', 'wait', 'wait'], 'seven tries');
  same((await thief.do('enter', 'Lighthouse', '4071')).why, 'wait', 'the right one has to wait too');
  owner.earn(5);
  await run(30);
  same(owner.page.account.state, 'saved', 'the owner notices nothing');
  await run(60);
  // How many tries a day are left
  let tries = 0;
  const day = time.now() + 86_400_000;
  while (time.now() < day) {
    const { why, wait } = await thief.do('enter', 'Lighthouse', String(6000 + tries));
    if (why === 'wait' && wait > 60) await run(Math.min(wait, 3600));
    tries++;
    if (tries > 80) break;
  }
  ok(tries < 40, `${tries} tries in a day`);
  await run(3700);
  same((await thief.do('enter', 'Lighthouse', '4071')).ok, true, 'the right one, later');
  same(Device.onServer('lighthouse').wrong, 0, 'and it starts over');
});

check('trying one PIN on many players', async () => {
  const thief = new Device();
  thief.address = '6.6.6.6';
  await thief.start();
  let answered = 0;
  for (let i = 0; i < 80; i++) if ((await thief.do('enter', `Player ${i}`, '4071')).why !== 'wait') answered++;
  same(answered, 60, 'names tried in ten minutes');
  const other = await newcomer('Sea Breeze');
  same((await other.do('make', 'Sea Breeze', '4071')).ok, true, 'others are not in the way');
  // Per-target throttle caps rapid attempts against one username from one IP even on unknown names
  const sniper = new Device();
  sniper.address = '7.7.7.7';
  await sniper.start();
  let targetAnswered = 0;
  for (let i = 0; i < 16; i++) if ((await sniper.do('enter', 'Target Name', '4071')).why !== 'wait') targetAnswered++;
  same(targetAnswered, 12, 'tries against one target name in ten minutes');
  // 5,000+ other visitors must not flush an already rate-limited visitor
  for (let i = 0; i < 5100; i++) {
    await cloud.fetch('https://rooms.example/player', { origin: GAME, 'CF-Connecting-IP': `10.0.${Math.floor(i / 256)}.${i % 256}` }, JSON.stringify({ do: 'enter', name: 'Nobody', pin: '4071' }));
  }
  const afterFlood = await cloud.fetch('https://rooms.example/player', { origin: GAME, 'CF-Connecting-IP': '6.6.6.6' }, JSON.stringify({ do: 'enter', name: 'Player 999', pin: '4071' }));
  same(afterFlood.status, 429, 'flood of other IPs does not flush rate limit for 6.6.6.6');
});

check('a new PIN, signing out, and starting over', async () => {
  const phone = await newcomer('Big Dipper');
  await phone.do('make', 'Big Dipper', '4071');
  phone.earn(60);
  await run(30);
  const laptop = await signIn('Big Dipper', '4071');
  same((await laptop.do('changePin', '1111')).why, 'odd', 'an easy one');
  same((await laptop.do('changePin', '9031')).ok, true, 'a new PIN');
  await phone.start();
  same([phone.page.opened.is, phone.page.account.state, phone.me.cash], ['out', 'guest', 60], 'the phone is signed out, and keeps what it has');
  same((await phone.do('enter', 'Big Dipper', '4071')).why, 'wrong', 'the old PIN');
  laptop.earn(1);
  same(await laptop.do('save'), true, 'saving before signing out');
  laptop.as(() => laptop.page.account.forget());
  await run(2);
  same([laptop.page.account.state, laptop.stored.get('revere_account'), Device.onServer('bigdipper').save.cash, Device.onServer('bigdipper').devices.length], ['guest', undefined, 61, 0], 'signed out');
  const again = await signIn('big dipper', '9031');
  same(again.me.cash, 61, 'back in');
  again.online = false;
  same((await again.do('erase')).why, 'offline', 'erasing without a connection');
  same(again.page.account.name, 'Big Dipper', 'nothing is gone');
  again.online = true;
  same((await again.do('erase')).ok, true, 'erasing');
  same([again.page.account.state, Device.onServer('bigdipper')], ['guest', null], 'nothing stays');
  same((await phone.do('make', 'Big Dipper', '8264')).ok, true, 'the name is free');
  // Somebody asked for the player, and then thought better of it
  const guest = await newcomer('Guest');
  const reply = await guest.do('enter', 'Big Dipper', '8264');
  guest.as(() => guest.page.account.decline(reply));
  await run(2);
  same([guest.me.name, Device.onServer('bigdipper').devices.length], ['Guest', 1], 'changed their mind');
});

check('the server is restarted, and its free day ends', async () => {
  const phone = await newcomer('Rip Tide');
  await phone.do('make', 'Rip Tide', '4071');
  cloud.players.get('riptide').crash();
  phone.earn(10);
  await run(30);
  same(Device.onServer('riptide').save.cash, 10, 'after a restart');
  cloud.usedUp = true;
  phone.earn(10);
  await run(300);
  same([phone.page.account.state, Device.onServer('riptide').save.cash], ['behind', 10], 'nothing can be written');
  cloud.usedUp = false;
  await run(400);
  same([phone.page.account.state, Device.onServer('riptide').save.cash], ['saved', 20], 'the next day');
  cloud.errors.length = 0;
});

check('what the server turns away', async () => {
  const ask = async (body, headers = { origin: GAME }) => cloud.fetch('https://rooms.example/player', headers, body);
  same((await ask('{"do":"enter"}', { origin: 'https://evil.example' })).status, 403, 'another page');
  same((await ask('{"do":"enter"}', {})).status, 403, 'no page');
  same((await cloud.fetch('https://rooms.example/player', { origin: GAME })).status, 405, 'only looking');
  for (const odd of ['', '{', 'null', '[]', '7', '"make"', '{"do":"toString"}', '{"do":"handOver"}', '{"do":"moveIn"}', '{"do":"forget"}', `{"do":"save","save":"${'x'.repeat(30_000)}"}`]) same((await ask(odd)).status, 400, odd.slice(0, 30));
  const good = { do: 'make', name: 'Dee', pin: '4071', page: 'p'.repeat(16), stamp: 's'.repeat(16), save: { cash: 1 } };
  const tell = async (what) => JSON.parse((await ask(JSON.stringify({ ...good, ...what }))).body);
  for (const what of [{ name: 5 }, { name: null }, { name: {} }]) ok((await tell({ ...what, pin: 'x' })).ok === false, JSON.stringify(what));
  for (const what of [{ pin: 1234 }, { pin: '12345' }, { pin: null }, { page: 5 }, { page: '' }, { stamp: null }, { save: null }, { save: [] }, { save: 'x' }, { save: { x: 'x'.repeat(G.LARGEST_SAVE) } }]) same((await tell(what)).why, 'odd', JSON.stringify(what).slice(0, 40));
  same(Device.onServer('dee'), null, 'and nothing was written');
  const { token } = await tell({});
  for (const what of [{ token: 'x' }, { token: null }, { token: ['a'] }, { token: 'a'.repeat(40) }]) for (const does of ['open', 'save', 'pin', 'leave', 'erase', 'rename']) same((await tell({ ...what, do: does, to: 'Dee 5' })).why, 'out', `${does} with ${JSON.stringify(what)}`);
  same((await tell({ do: 'save', token, save: { x: 'x'.repeat(G.LARGEST_SAVE) } })).why, 'odd', 'a huge save');
  same(Device.onServer('dee').save, { cash: 1 }, 'the save is still there');
  const kept = JSON.stringify(Device.onServer('dee'));
  ok(!kept.includes('4071') && !kept.includes(token), 'the PIN or the token can be read');
  // Nobody can put a record of their own in place, use an easy PIN directly against the server, or inject prototype keys
  same((await tell({ do: 'make', name: 'Dee 6', salt: 'x', devices: ['x'], pin: 'x' })).why, 'odd', 'made up');
  const tellFresh = async (what) => JSON.parse((await ask(JSON.stringify({ ...good, ...what }), { origin: GAME, 'CF-Connecting-IP': '8.8.8.8' })).body);
  for (const easy of ['1234', '0000', '2151']) {
    same((await tellFresh({ do: 'make', name: 'Dee 7', pin: easy })).why, 'odd', `easy PIN on make (${easy})`);
    same((await tellFresh({ do: 'pin', name: 'Dee', token, pin: easy })).why, 'odd', `easy PIN on pin (${easy})`);
  }
  same((await tellFresh({ do: 'make', name: 'Dee 8', save: JSON.parse('{"__proto__":{"admin":true}}') })).why, 'odd', 'prototype key on make');
  same((await tellFresh({ do: 'save', name: 'Dee', token, save: JSON.parse('{"nested":{"constructor":{}}}') })).why, 'odd', 'prototype key on save');
  const enterRes = await ask(JSON.stringify({ do: 'enter', name: 'Dee', pin: '4071' }));
  same(enterRes.headers.get('Cache-Control'), 'no-store', 'nothing is kept on the way');
  same(enterRes.headers.get('X-Content-Type-Options'), 'nosniff', 'nosniff on /player');
});

check('what an hour of playing costs', async () => {
  const phone = await newcomer('Sunscreen');
  await phone.do('make', 'Sunscreen', '4071');
  const before = { ...cloud.used };
  const asked = phone.asked;
  // Drives all the time, and is paid every other minute
  for (let s = 0; s < 3600; s += 2) {
    phone.drive(s * 10);
    if (s % 120 === 0) phone.earn(40);
    await time.run(2);
    await settled();
  }
  await run(5);
  const rows = cloud.used.rowsWritten - before.rowsWritten;
  console.log(`       an hour: ${phone.asked - asked} requests, ${rows} rows written`);
  ok(phone.asked - asked < 90 && rows < 90, 'too much');
  ok(Math.abs(Device.onServer('sunscreen').save.spot.x - phone.me.spot.x) < 1300, 'the place is an old one');
  phone.sent.length = 0;
  await run(1800);
  ok(phone.sent.length <= 1, `standing still sends ${phone.sent.length} times`);
});

for (const [title, work] of checks) {
  name = title;
  const before = failed.length;
  const t = realNow();
  try {
    await work();
  } catch (error) {
    failed.push(`${title}: threw ${error.stack}`);
  }
  for (const error of cloud.errors.splice(0)) failed.push(`${title}: the server threw ${error.stack ?? error}`);
  console.log(`${failed.length > before ? 'FAILED' : 'ok    '}  ${title}  (${((realNow() - t) / 1000).toFixed(1)} s)`);
}
if (failed.length) console.log(`\n${failed.map((f) => `  ${f}`).join('\n')}`);
console.log(failed.length ? '\nverify:accounts FAILED' : '\nverify:accounts PASSED');
process.exit(failed.length ? 1 : 0);
