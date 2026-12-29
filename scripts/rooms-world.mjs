/**
 * A small world to try rooms in, for verify-rooms.mjs: a clock that runs as fast as the machine allows, phones with
 * bad connections that run the game's own side of a room (src/net/room.ts), and the room server in between
 * (server/cloudflare/worker.js in server/stand-in.mjs).
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { Cloudflare } from '../server/stand-in.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite

/** The game's TypeScript in one file. */
function bundle(contents) {
  const { outputFiles } = buildSync({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'error' });
  return outputFiles[0].text;
}

/** What the game's TypeScript exports. */
export function load(contents) {
  const module = { exports: {} };
  new Function('module', 'exports', bundle(contents))(module, module.exports);
  return module.exports;
}

let seed = 1;
const luck = Number(process.argv.find((a) => a.startsWith('--luck='))?.slice(7) ?? 0);
/** The same numbers every time, so that a failure can be looked at again. With --luck=1, 2, 3 ... they are others. */
export const startOver = () => (seed = 20261224 + luck);
export function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Runs whatever is due in the right order, without waiting for it. In milliseconds. */
export class Time {
  #now = Date.UTC(2026, 11, 24, 23, 0, 0);
  /** Kept as a heap: the next one is always first. */
  #due = [];
  #count = 0;
  #off = new Set();

  now = () => this.#now;

  setTimeout = (work, ms) => {
    const id = ++this.#count;
    this.#due.push({ at: this.#now + Math.max(0, ms || 0), id, work });
    for (let i = this.#due.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (!this.#before(i, up)) break;
      [this.#due[i], this.#due[up]] = [this.#due[up], this.#due[i]];
      i = up;
    }
    return id;
  };

  clearTimeout = (id) => id && this.#off.add(id);

  /** Lets `seconds` go by. */
  async run(seconds) {
    const until = this.#now + seconds * 1000;
    const settled = () => new Promise(setImmediate);
    await settled();
    while (this.#due.length && this.#due[0].at <= until) {
      const next = this.#pop();
      if (this.#off.delete(next.id)) continue;
      this.#now = Math.max(this.#now, next.at);
      // Frames only do sums. Everything else may have started something that has to finish first
      if (next.work() !== 'frame') await settled();
    }
    this.#now = until;
  }

  #before(a, b) {
    const [x, y] = [this.#due[a], this.#due[b]];
    return x.at < y.at || (x.at === y.at && x.id < y.id);
  }

  #pop() {
    const due = this.#due;
    const first = due[0];
    const last = due.pop();
    if (due.length) {
      due[0] = last;
      for (let i = 0; ; ) {
        let least = i;
        for (const k of [2 * i + 1, 2 * i + 2]) if (k < due.length && this.#before(k, least)) least = k;
        if (least === i) break;
        [due[i], due[least]] = [due[least], due[i]];
        i = least;
      }
    }
    return first;
  }
}

/** How long things take on their way, in seconds. A stall is a lost packet that had to be sent again. */
export const LINES = {
  good: { delay: 0.03, jitter: 0.008, stall: 0 },
  phone: { delay: 0.06, jitter: 0.03, stall: 0.003 },
  bad: { delay: 0.22, jitter: 0.1, stall: 0.04 },
};

const GAME = 'https://ergiismahili.github.io';
let gameCode = null;

/** One player's phone. `room` is what the rest of the game would get. */
export class Phone {
  /** Changing to another network kills what goes over the old one, without telling anyone. */
  network = 0;
  /** Nothing gets through until then, and then all of it, as when driving through a tunnel (ms). */
  tunnelUntil = 0;
  hidden = false;
  /** What the game printed as an error. */
  errors = [];
  /** Poses of the others as they were drawn, for whoever wants to look. */
  onFrame = null;
  pose = null;
  #heard = { window: new Map(), document: new Map() };
  #bootAt;
  /** The frames being drawn, how many a second, or null while nothing is. */
  #playing = null;
  #paused = null;
  /** The page that is open. Once it is closed, nothing in it runs any more. */
  tab = null;

  /** What the browser keeps on it. */
  kept = new Map();
  /** Meeting whoever else is playing (src/game/openCity.ts), or null. */
  city = null;

  /** `skew` seconds is how wrong its clock is, and `drift` how much too fast it runs. `open`: it goes into the open city by itself. */
  constructor(world, id, { name = id, line = LINES.good, skew = 0, drift = 0, page = GAME, server = 'ws://127.0.0.1:1', open = false } = {}) {
    Object.assign(this, { world, id, line, skew, drift, page, server, open });
    this.#bootAt = world.time.now() - 5000 - random() * 60_000;
    this.profile = { id, key: `${id}${'k'.repeat(20)}`, name, look: { person: 'hooper' }, vehicle: { car: 'camry', paint: null }, won: 0 };
    this.changed = new Set();
    this.load();
  }

  /** Opens the page, or loads it again. */
  load() {
    const { world } = this;
    const { time } = world;
    const phone = this;
    const listen = (what) => (type, hear) => {
      const all = this.#heard[what];
      all.set(type, [...(all.get(type) ?? []), hear]);
    };
    this.#heard = { window: new Map(), document: new Map() };
    this.changed = new Set();
    const tab = (this.tab = { open: true });
    const window = {
      setTimeout: (work, ms) => time.setTimeout(() => void (tab.open && work()), ms),
      clearTimeout: time.clearTimeout,
      addEventListener: listen('window'),
      location: { origin: this.page, pathname: '/revere-street-drive/', search: `?rooms=${this.server}${this.open ? '&city' : ''}` },
    };
    const document = {
      get hidden() {
        return phone.hidden;
      },
      addEventListener: listen('document'),
    };
    const bytes = (into) => into.map(() => Math.floor(random() * 256));
    const module = { exports: {} };
    const context = vm.createContext({
      ...{ module, exports: module.exports, window, document, URLSearchParams, URL, AbortController },
      localStorage: { getItem: (key) => this.kept.get(key) ?? null, setItem: (key, value) => this.kept.set(key, String(value)), removeItem: (key) => this.kept.delete(key) },
      fetch: (url) =>
        new Promise((resolve, reject) =>
          time.setTimeout(async () => {
            const { status, body } = await world.cloud.fetch(url, { origin: this.page, 'cf-connecting-ip': this.address ?? this.id });
            if (this.network < 0) reject(new TypeError('Failed to fetch'));
            else resolve({ ok: status === 200, status, json: async () => JSON.parse(body) });
          }, 200)
        ),
      worldNow: () => time.now(),
      performance: { now: () => (time.now() - this.#bootAt) * (1 + this.drift) + this.skew * 1000 },
      crypto: { getRandomValues: (into) => (into.set(bytes(into)), into) },
      console: { ...console, error: (...what) => this.errors.push(what.map(String).join(' ')) },
      WebSocket: class extends Socket {
        constructor(url) {
          super(phone, url);
        }
      },
    });
    gameCode ??= bundle(`export { mountRoom } from './src/net/room'; export { findCity, hasCity } from './src/net/city'; export { OpenCity } from './src/game/openCity';`);
    vm.runInContext('Date.now = worldNow', context);
    vm.runInContext(gameCode, context);
    this.room = module.exports.mountRoom({
      profile: {
        me: this.profile,
        card: () => this.card(),
        on: (hear) => this.changed.add(hear),
      },
    });
    const { hasCity, findCity, OpenCity } = module.exports;
    this.city = hasCity(false) ? new OpenCity({ room: this.room, find: findCity, ready: () => true, changed: () => {} }) : null;
    this.city?.start();
  }

  card() {
    const { id, name, look, vehicle, won } = this.profile;
    return { id, name, look, vehicle, park: { won, streak: 0 } };
  }

  /** Something about the player that others see. */
  change(what) {
    Object.assign(this.profile, what);
    for (const hear of this.changed) hear({ changed: new Set(Object.keys(what)) });
  }

  /** Draws frames, as the game does while it is on the screen. */
  play(fps = 30) {
    if (this.#playing) return;
    const playing = (this.#playing = { fps });
    let elapsed = 0;
    const frame = () => {
      if (this.#playing !== playing) return 'frame';
      this.world.time.setTimeout(frame, 1000 / fps);
      elapsed += 1 / fps;
      this.room.update(1 / fps, elapsed);
      this.city?.update(1 / fps);
      if (this.pose) this.room.move(typeof this.pose === 'function' ? this.pose(elapsed) : this.pose);
      this.onFrame?.(elapsed);
      return 'frame';
    };
    this.world.time.setTimeout(frame, random() * 16);
  }

  stop() {
    this.#playing = null;
  }

  /** The screen goes dark, or shows another app. */
  hide(hidden = true) {
    this.hidden = hidden;
    this.tell('document', 'visibilitychange');
    if (!hidden && this.#paused) this.play(this.#paused.fps);
    this.#paused = hidden ? this.#playing : null;
    if (hidden) this.stop();
  }

  /** Wi-Fi to cellular. Browsers often say 'online' then, but not always. */
  switchNetwork(saysSo = true) {
    this.network++;
    if (saysSo) this.world.time.setTimeout(() => this.tell('window', 'online'), 800);
  }

  tunnel(seconds) {
    this.tunnelUntil = this.world.time.now() + seconds * 1000;
  }

  /** The page is closed, or about to be loaded again. */
  close() {
    this.hide();
    this.tell('window', 'pagehide');
    this.tab.open = false;
    this.hidden = false;
  }

  /** The battery is empty. Nobody is told. */
  die() {
    this.stop();
    this.network++;
    this.tab.open = false;
  }

  tell(what, type, event = {}) {
    for (const hear of this.#heard[what].get(type) ?? []) hear(event);
  }

  /** The other player as this phone draws them. */
  friend(other) {
    return this.room.others.get(other.id);
  }

  names() {
    return [...this.room.others.values()].map((o) => o.card.name).sort();
  }
}

/** What the browser on a phone calls a WebSocket. */
class Socket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  bufferedAmount = 0;
  onopen = null;
  onclose = null;
  onmessage = null;
  #server = null;
  #free = { up: 0, down: 0 };

  constructor(phone, url) {
    this.phone = phone;
    this.tab = phone.tab;
    this.network = phone.network;
    const { time, cloud } = phone.world;
    // Finding the server and agreeing on a secure line takes a few trips
    time.setTimeout(async () => {
      if (this.#dead) return;
      const { status, socket } = await cloud.fetch(url.replace('ws://', 'http://'), { upgrade: 'websocket', origin: phone.page, 'cf-connecting-ip': phone.address ?? phone.id });
      if (!socket) return this.#over(1006, status);
      if (this.readyState !== 0) return socket.close(1006);
      this.#server = socket;
      socket.onmessage = (text) => this.#travel('down', () => this.readyState === 1 && this.tab.open && this.onmessage?.({ data: text }));
      socket.onclose = (code) => this.#travel('down', () => this.#over(code));
      this.#travel('down', () => {
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this.onopen?.();
      });
    }, this.#trip() * 5);
  }

  send(text) {
    if (this.readyState !== 1) return;
    const { sent } = this.phone.world;
    sent.set(this.phone.id, (sent.get(this.phone.id) ?? 0) + 1);
    this.#travel('up', () => this.#server.send(text));
  }

  close(code = 1000) {
    if (this.readyState >= 2) return;
    const wasOpen = this.readyState === 1;
    this.readyState = 2;
    if (wasOpen) this.#travel('up', () => this.#server.close(code));
    this.phone.world.time.setTimeout(() => this.#over(1000), 50);
  }

  /** The phone has moved to another network, so nothing that goes over this one arrives any more. */
  get #dead() {
    return this.network !== this.phone.network;
  }

  #trip() {
    const { delay, jitter, stall } = this.phone.line;
    return (delay + Math.abs(random() + random() + random() - 1.5) * 1.3 * jitter + (random() < stall ? 0.25 + random() * 0.4 : 0)) * 1000;
  }

  /** In order, and never lost while the line lives. What follows a stalled message waits for it. */
  #travel(way, arrive) {
    if (this.#dead) return;
    const { time } = this.phone.world;
    const at = Math.max(time.now() + this.#trip(), this.#free[way], this.phone.tunnelUntil + this.#trip());
    this.#free[way] = at + 0.01;
    time.setTimeout(() => !this.#dead && arrive(), at - time.now());
  }

  #over(code) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    if (this.tab.open) this.onclose?.({ code });
  }
}

/** Somebody who talks to the server without the game, and may say anything. */
export class Stranger {
  got = [];
  closed = null;

  constructor(world, id = 'mallory') {
    this.world = world;
    this.id = id;
  }

  async connect(code, make = false, headers = {}) {
    const { status, socket } = await this.world.cloud.fetch(`http://rooms/room/${code}${make ? '?make' : ''}`, { upgrade: 'websocket', origin: GAME, 'cf-connecting-ip': this.id, ...headers });
    this.status = status;
    if (!socket) return this;
    this.socket = socket;
    socket.onmessage = (text) => this.got.push(JSON.parse(text));
    socket.onclose = (closed) => (this.closed = closed);
    return this;
  }

  say(msg) {
    this.socket.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  hi(more = {}) {
    const card = { id: this.id, name: this.id, look: { person: 'hooper' }, vehicle: { car: 'camry', paint: null }, park: { won: 0, streak: 0 } };
    this.say({ t: 'hi', v: 1, key: `${this.id}${'x'.repeat(20)}`, card, make: false, page: 'page', got: 0, ...more });
  }

  last(t) {
    return this.got.filter((m) => m.t === t).at(-1);
  }
}

/** One world with a server and as many phones as asked for. */
export class World {
  time = new Time();
  /** Messages each phone has sent. */
  sent = new Map();

  constructor(workerCode) {
    this.cloud = new Cloudflare(workerCode, this.time);
  }

  phone(id, options) {
    return new Phone(this, id, options);
  }

  run(seconds) {
    return this.time.run(seconds);
  }

  /** Waits for something to finish, letting time go by. */
  async until(promise, seconds = 30) {
    let done = false;
    const result = Promise.resolve(promise).finally(() => (done = true));
    result.catch(() => {});
    for (let waited = 0; !done && waited < seconds; waited += 0.05) await this.time.run(0.05);
    if (!done) throw new Error(`Still waiting after ${seconds} s`);
    return result;
  }

  /** A room with these phones in it, all playing. */
  async together(...phones) {
    const code = await this.until(phones[0].room.create());
    for (const phone of phones.slice(1)) {
      const result = await this.until(phone.room.join(code));
      if (result !== 'joined') throw new Error(`${phone.id} could not join: ${result}`);
    }
    for (const phone of phones) phone.play();
    await this.run(2);
    return code;
  }
}
