/**
 * Plays thousands of made-up evenings at the courts, without a browser: the referee (src/net/matches.ts) in the
 * real room (src/net/hub.ts), and up to six players with the game's own side of it (src/game/parkSeat.ts).
 *
 *   npm run verify:park            add -- --story=123 to follow one evening, or -- --stories=5000 for more of them
 *
 * Connections break at any moment and take messages with them, pages close and open again, the server sleeps or
 * starts over, two games disagree about who won, and somebody sends nonsense. Whatever happens, the money has to
 * add up: what was put up is paid out, once, to the right one, and nothing stays locked.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-park-'));
const out = join(tmp, 'park.mjs');
buildSync({
  stdin: {
    contents: `
      export { Hub } from './src/net/hub';
      export { matchReferee } from './src/net/matches';
      export { ParkSeat } from './src/game/parkSeat';
      export * from './src/data/parkRanks';
      export { MONEY } from './src/data/money';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
const P = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });
const { Hub, ParkSeat, MONEY, matchReferee } = P;

const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const COURTS = ['basketball-0', 'basketball-1', 'tennis-4'];
/** Points to win here, so that a game is soon over. */
const TARGET = 3;

function randomFrom(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Time that passes as fast as the computer can follow. */
class World {
  constructor(seed) {
    this.now = 1_800_000_000;
    this.random = randomFrom(seed);
    this.events = [];
    this.count = 0;
    this.server = new Server(this);
    this.players = [];
    this.twins = new Map();
    /** Put on games and paid out for them, by all players together. */
    this.books = { staked: 0, paid: 0 };
    /** How each game ended for each player: match -> { stake, [player]: won }. */
    this.ends = new Map();
    this.log = [];
    Math.random = this.random;
  }
  between(a, b) {
    return a + this.random() * (b - a);
  }
  chance(p) {
    return this.random() < p;
  }
  pick(list) {
    return list[Math.floor(this.random() * list.length)];
  }
  say(text) {
    this.log.push(`${(this.now - 1_800_000_000).toFixed(1).padStart(7)}  ${text}`);
  }
  after(seconds, what) {
    const event = { at: this.now + seconds, n: this.count++, what };
    const { events } = this;
    let i = events.length;
    events.push(event);
    for (let up = (i - 1) >> 1; i > 0 && before(event, events[up]); i = up, up = (i - 1) >> 1) [events[i], events[up]] = [events[up], event];
  }
  next() {
    const { events } = this;
    const first = events[0];
    const last = events.pop();
    if (!events.length) return first;
    events[0] = last;
    for (let i = 0; ; ) {
      let least = i;
      for (const child of [2 * i + 1, 2 * i + 2]) if (child < events.length && before(events[child], events[least])) least = child;
      if (least === i) return first;
      [events[i], events[least]] = [events[least], events[i]];
      i = least;
    }
  }
  async run(seconds, watch) {
    const until = this.now + seconds;
    while (this.events.length && this.events[0].at <= until) {
      const event = this.next();
      this.now = event.at;
      event.what();
      if (this.asking) await null;
      watch?.();
    }
    this.now = until;
  }
}
const before = (a, b) => a.at < b.at || (a.at === b.at && a.n < b.n);

/** The room's computer. It may forget everything between two messages and get back what it saved. */
class Server {
  constructor(world) {
    this.world = world;
    this.hub = null;
    this.saved = null;
    /** False for a server that does not keep anything. */
    this.keeps = true;
    this.wires = new Set();
    const tick = () => {
      this.hub?.tick();
      if (this.hub && !this.hub.size && !this.wires.size) {
        this.saved = this.keeps ? this.save() : null;
        this.hub = null;
      }
      world.after(1, tick);
    };
    world.after(1, tick);
  }
  save() {
    const state = this.part.save();
    return state === null ? null : JSON.stringify(state);
  }
  open() {
    const { world } = this;
    const maker = (room) => {
      const restored = (text) => {
        const part = matchReferee(room);
        if (text) part.restore(JSON.parse(text));
        return part;
      };
      this.part = restored(this.saved);
      this.sleep = () => (this.part = restored(this.save()));
      return {
        part: 'match',
        joined: (id) => this.part.joined?.(id),
        left: (id) => this.part.left(id),
        hear: (from, msg) => this.part.hear(from, msg),
        tick: () => this.part.tick(),
      };
    };
    this.hub = new Hub(() => world.now, [maker], this.saved !== null);
  }
  /** All connections break, and the server starts over with what it saved. */
  crash() {
    if (!this.hub) return;
    this.saved = this.keeps ? this.save() : null;
    this.hub = null;
    for (const wire of [...this.wires]) wire.cut(true);
  }
  connect(wire) {
    if (!this.hub) this.open();
    this.wires.add(wire);
    return this.hub.connect({ send: (text) => wire.down(text), close: (code) => wire.closeAt('client', code) });
  }
}

/** The messages that move money. */
const CRITICAL = /"type":"(ready|lock|locked|over|again|result|settled)"/;

/** A connection. Messages take a moment, stay in order, and are lost when it breaks. */
class Wire {
  constructor(world, { player = null, hear, closed, opened }) {
    Object.assign(this, { world, player, hear, closed, broken: false, lastUp: 0, lastDown: 0 });
    world.after(this.delay(), () => {
      if (this.broken) return;
      this.ear = world.server.connect(this);
      opened();
    });
  }
  delay() {
    const { world } = this;
    return world.slow && world.chance(0.03) ? world.between(0.3, 2) : world.between(0.01, 0.15);
  }
  up(text) {
    const { world } = this;
    this.mishap(text);
    this.lastUp = Math.max(this.lastUp, world.now + this.delay());
    world.after(this.lastUp - world.now, () => !this.broken && this.ear.hear(text));
  }
  down(text) {
    const { world } = this;
    this.mishap(text);
    this.lastDown = Math.max(this.lastDown, world.now + this.delay());
    world.after(this.lastDown - world.now, () => !this.broken && this.hear(text));
  }
  /** Things go wrong most often just when a stake is put up or paid out. */
  mishap(text) {
    const { world, player } = this;
    if (!world.mishaps || !player || !CRITICAL.test(text) || !world.chance(world.mishaps)) return;
    world.after(world.between(0, 0.4), () => {
      if (!player.seat) return;
      const roll = world.random();
      if (roll < 0.4) player.loseConnection(world.between(0.5, 45));
      else if (roll < 0.6) player.closePage(world.chance(0.5));
      else if (roll < 0.75) {
        player.closePage(world.chance(0.5));
        player.openPage();
      } else if (roll < 0.9) player.room.leave();
      else {
        world.say('the server starts over');
        world.server.crash();
      }
    });
  }
  /** Both ends notice, but not at once. */
  cut(serverKnows = false) {
    if (this.broken) return;
    this.broken = true;
    const { world } = this;
    world.server.wires.delete(this);
    if (!serverKnows) world.after(world.between(0, 4), () => this.ear?.closed());
    world.after(world.between(0, 4), () => this.closed(1006));
  }
  /** Closed on purpose: what was sent before still arrives. */
  closeAt(end, code = 1000) {
    const { world } = this;
    const wait = Math.max(0, (end === 'client' ? this.lastDown : this.lastUp) - world.now) + 0.01;
    world.after(wait, () => {
      if (this.broken) return;
      this.broken = true;
      world.server.wires.delete(this);
      if (end === 'client') this.closed(code);
      else this.ear?.closed();
    });
  }
}

/** The game's connection to a room, as in src/net/room.ts. */
class Room {
  constructor(player) {
    Object.assign(this, { player, world: player.world, state: 'solo', code: null, others: new Map(), waiting: [], ears: [], changes: [] });
  }
  get me() {
    return this.player.wallet.me.id;
  }
  on(part, hear) {
    this.ears.push(hear);
  }
  onChange(hear) {
    this.changes.push(hear);
  }
  become(state) {
    if (this.state === state || this.player.room !== this) return;
    this.player.say(`is ${state}`);
    this.state = state;
    for (const hear of this.changes) hear({ type: 'state', state });
  }
  send(msg, to) {
    const text = JSON.stringify({ t: 'm', m: msg, ...(to !== undefined && { to }) });
    if (this.state === 'online') this.wire.up(text);
    else if (this.state === 'lost' && this.waiting.length < 200) this.waiting.push(text);
  }
  join() {
    if (this.state !== 'solo') return;
    this.code = 'KWXRT';
    this.become('joining');
    this.connect(false);
  }
  connect(make) {
    const { world, player } = this;
    const failed = () => {
      if (this.wire !== wire || player.room !== this) return;
      this.wire = null;
      if (this.state === 'joining') {
        this.code = null;
        this.become('solo');
      } else if (this.state === 'online') {
        this.lostAt = world.now;
        this.become('lost');
        world.after(0.3, () => this.tryAgain());
      } else if (this.state === 'lost') world.after(3, () => this.tryAgain());
    };
    const wire = new Wire(world, {
      player,
      opened: () => wire.up(JSON.stringify(player.hello(make))),
      hear: (text) => this.wire === wire && player.room === this && this.hear(JSON.parse(text)),
      closed: (code) => (code === 4003 && this.wire === wire && player.room === this ? this.leave() : failed()),
    });
    this.wire = wire;
    if (player.offlineUntil > world.now) wire.cut();
  }
  tryAgain() {
    if (this.state !== 'lost' || this.player.room !== this) return;
    if (this.world.now - this.lostAt > 60) this.leave();
    else this.connect(false);
  }
  leave() {
    if (this.state === 'online') this.wire.up(JSON.stringify({ t: 'bye' }));
    this.wire?.closeAt('server');
    this.wire = null;
    this.waiting = [];
    this.others.clear();
    this.code = null;
    this.become('solo');
  }
  hear(msg) {
    const friend = (card) => ({ card, get silence() { return 0; } });
    if (msg.t === 'in') {
      this.others = new Map(msg.players.map((p) => [p.card.id, friend(p.card)]));
      this.become('online');
      for (const text of this.waiting.splice(0)) this.wire.up(text);
    } else if (msg.t === 'no' && msg.why === 'missing') this.connect(true);
    else if (msg.t === 'j') this.others.set(msg.card.id, friend(msg.card));
    else if (msg.t === 'l') this.others.delete(msg.id);
    else if (msg.t === 'm') for (const hear of this.ears) hear(msg.m, msg.id ?? null);
  }
}

/** Both devices playing one game by themselves, as the sports engines do. */
class Twin {
  constructor(world, { players }) {
    this.world = world;
    this.points = [];
    const score = [0, 0];
    while (Math.max(...score) < TARGET) {
      const side = world.winner ? players.indexOf(world.winner) : world.chance(0.5) ? 0 : 1;
      score[side]++;
      this.points.push(side);
    }
    this.played = 0;
    this.engines = [];
  }
  add(side, engine) {
    this.engines[side] = engine;
    if (this.engines[0] && this.engines[1]) this.world.after(1, () => this.point());
  }
  point() {
    const { world, engines } = this;
    if (engines.some((e) => e.stopped)) return;
    // A game waits while one of them has no connection
    if (!engines.every((e) => e.connected())) return world.after(1, () => this.point());
    const side = this.points[this.played++];
    const last = this.played === this.points.length;
    for (const [i, engine] of engines.entries()) {
      world.after(world.between(0, 0.6), () => {
        if (engine.stopped) return;
        engine.score[side === i ? 0 : 1]++;
        engine.told(...engine.score);
        if (!last) return;
        // What each of them says about the end, one after the other. Usually just the truth
        const said = world.lastWords?.(side === i, i) ?? [side === i];
        for (const [n, won] of said.entries()) world.after(world.between(0, 2) + 3 * n, () => !engine.stopped && engine.over(won));
      });
    }
    if (!last) world.after(world.between(1, 6), () => this.point());
  }
}

/** Somebody with a phone: the save stays, the page comes and goes. */
class Player {
  constructor(world, name, { cash = 1000, rides = 5 } = {}) {
    Object.assign(this, { world, name, offlineUntil: 0, note: null, room: null, seat: null, engine: null });
    const record = { won: 0, lost: 0, streak: 0, bestStreak: 0, friends: 0 };
    const ears = new Set();
    const wallet = {
      me: { id: name.toLowerCase(), key: `${name.toLowerCase()}-0123456789abcdef`, cash, rides: { count: rides, earned: 0 }, hoops: record, tennis: record },
      change: (what) => {
        wallet.me = { ...wallet.me, ...what };
        for (const hear of ears) hear();
      },
      spend: (amount, why) => {
        assert(Number.isInteger(amount) && amount >= 0, `${name} spends ${amount}`);
        if (amount > wallet.me.cash) return false;
        if (why === 'bet') world.books.staked += amount;
        wallet.change({ cash: wallet.me.cash - amount });
        return true;
      },
      earn: (amount, why) => {
        assert(Number.isInteger(amount) && amount >= 0, `${name} earns ${amount}`);
        if (why === 'bet' || why === 'refund') world.books.paid += amount;
        wallet.change({ cash: wallet.me.cash + amount });
      },
      on: (hear) => ears.add(hear),
    };
    this.wallet = wallet;
    this.forget = () => ears.clear();
    world.players.push(this);
  }
  say(text) {
    this.world.say(`${this.name} ${text}`);
  }
  hello(make) {
    const { me } = this.wallet;
    const card = { id: me.id, name: this.name, look: { person: 'hooper' }, vehicle: { car: 'camry', paint: null }, park: { won: 0, streak: 0 } };
    return { t: 'hi', v: 1, key: me.key, card, make };
  }
  openPage() {
    const { world, wallet } = this;
    this.say('opens the page');
    const room = new Room(this);
    this.room = room;
    this.seat = new ParkSeat({
      room,
      wallet,
      clock: () => world.now,
      notes: { read: () => this.note, write: (text) => (this.note = text) },
      ask: (code, match) => this.visit(match),
      ended: (end) => this.gameEnded(end),
    });
    const loop = () => {
      if (this.room !== room) return;
      // In the background nothing moves
      if (!this.hidden) this.loop();
      world.after(0.7, loop);
    };
    loop();
  }
  closePage(warned = true) {
    this.say(warned ? 'closes the page' : "'s page crashes");
    if (warned) this.seat.pageCloses(true);
    this.stopEngine();
    this.room.wire?.closeAt('server');
    this.forget();
    this.room = this.seat = null;
  }
  loop() {
    const { seat, world } = this;
    seat.update();
    const { game } = seat;
    if (this.engine && this.engine.match !== game?.id) this.stopEngine();
    if (!game || this.engine || game.at === null || world.now < game.at) return;
    const { id } = game;
    const engine = {
      match: id,
      score: [0, 0],
      stopped: false,
      connected: () => this.room?.state === 'online' && !this.hidden,
      told: (mine, theirs) => seat.score(id, mine, theirs),
      over: (won) => {
        this.say(`says ${won ? 'won' : 'lost'}`);
        seat.over(id, won, ...engine.score);
      },
    };
    this.engine = engine;
    if (!world.twins.has(id)) world.twins.set(id, new Twin(world, game));
    world.twins.get(id).add(game.players.indexOf(this.room.me), engine);
  }
  stopEngine() {
    if (this.engine) this.engine.stopped = true;
    this.engine = null;
  }
  gameEnded(end) {
    this.say(`ends ${end.match}: ${end.won === null ? 'no winner' : end.won ? 'won' : 'lost'} (${end.why}) for ${end.stake}`);
    const { ends } = this.world;
    if (!ends.has(end.match)) ends.set(end.match, { stake: end.stake, by: {} });
    const { by } = ends.get(end.match);
    assert(!(this.name in by), `${this.name} settles ${end.match} twice`);
    by[this.name] = end.won;
    this.lastEnd = end;
  }
  /** What src/net/visit.ts does. */
  visit(match) {
    const { world } = this;
    world.asking = (world.asking ?? 0) + 1;
    return new Promise((resolve) => {
      let answered = false;
      const done = (answer) => {
        if (answered) return;
        answered = true;
        this.say(`asked about ${match}: ${typeof answer === 'object' ? (answer.winner ?? 'no winner') : answer}`);
        wire.up(JSON.stringify({ t: 'bye' }));
        wire.closeAt('server');
        world.after(1, () => world.asking--);
        resolve(answer);
      };
      const say = (m) => wire.up(JSON.stringify({ t: 'm', m: { part: 'match', match, ...m } }));
      const wire = new Wire(world, {
        opened: () => wire.up(JSON.stringify(this.hello(false))),
        closed: () => done('later'),
        hear: (text) => {
          const msg = JSON.parse(text);
          if (msg.t === 'no') return done(msg.why === 'missing' ? 'unknown' : 'later');
          if (msg.t === 'in') return say({ type: 'quit' });
          if (msg.t !== 'm' || msg.id !== undefined || msg.m.match !== match) return;
          if (msg.m.type === 'unknown') return done('unknown');
          if (msg.m.type !== 'result') return;
          say({ type: 'settled' });
          done(msg.m);
        },
      });
      if (this.offlineUntil > world.now) wire.cut();
      world.after(10, () => done('later'));
    });
  }
  /** A few seconds, or longer than the room waits. */
  loseConnection(seconds) {
    this.say(`has no connection for ${seconds.toFixed(0)} s`);
    this.offlineUntil = this.world.now + seconds;
    this.room?.wire?.cut();
  }
}

/** Something a player might do now, more or less sensible. */
function act(player) {
  const { world, seat, room } = player;
  const roll = world.random();
  if (!seat) return roll < 0.4 && player.openPage();
  if (room.state === 'solo') return roll < 0.5 ? room.join() : roll < 0.55 ? player.closePage() : undefined;
  if (room.state !== 'online') return roll < 0.03 ? player.closePage(world.chance(0.5)) : undefined;
  if (roll < 0.01) return player.loseConnection(world.between(1, 20));
  if (roll < 0.015) return player.loseConnection(world.between(20, 90));
  if (roll < 0.02) return player.closePage(world.chance(0.6));
  if (roll < 0.025) return room.leave();
  if (roll < 0.03) {
    player.closePage();
    return player.openPage();
  }
  if (seat.game) {
    if (roll < 0.05) return seat.quit(seat.game.id);
    if (roll < 0.06) return seat.go();
    return;
  }
  if (roll < 0.08) return player.wallet.earn(world.pick([40, 150, 700]), 'ride');
  if (roll < 0.1) return player.wallet.change({ cash: Math.floor(player.wallet.me.cash * world.random()) });
  if (!seat.court) return roll < 0.7 ? seat.come(world.pick(COURTS)) : undefined;
  if (roll < 0.13) return seat.go();
  if (roll < 0.15) return seat.come(world.pick(COURTS));
  const { card } = seat;
  if (!card) return roll < 0.3 ? seat.playsBot(world.chance(0.5) ? null : { mine: 1, theirs: 2, warmUp: world.chance(0.5) }) : undefined;
  if (roll < 0.4) return seat.bet(world.pick(world.chance(0.1) ? [75, -50, 1e9, 0.5, NaN] : MONEY.bets));
  if (roll < 0.45) return seat.ready(false);
  if (roll < 0.9) return seat.ready(true);
}

/** Messages no game would send: to the referee, and to other players in the referee's name. */
function nonsense(player) {
  const { world, room } = player;
  if (room?.state !== 'online') return;
  const courts = [...player.seat.courts.values()];
  const theirs = courts.filter((c) => !c.line.some((w) => w.id === room.me));
  const some = world.pick(theirs);
  const id = some?.game?.id ?? some?.card?.id ?? world.pick(['', 'x', '__proto__', 'constructor', null, 7, {}, 'a'.repeat(500)]);
  const value = () => world.pick([-1, 0, 5, 50, 1e12, NaN, Infinity, '50', null, undefined, {}, [], true, 'basketball-0', 'polo-1', '__proto__']);
  const type = world.pick(['bet', 'ready', 'locked', 'score', 'over', 'quit', 'settled', 'here', 'sync', 'gone', 'dance', '', 'constructor']);
  const msg = { part: 'match', type, match: id, card: id, court: world.pick(['', 'polo-1', 'basketball-999', '__proto__', value()]), stake: value(), on: value(), ok: value(), won: value(), mine: value(), theirs: value(), cash: value(), rides: value(), rank: value(), bot: value(), game: value() };
  room.send(msg);
  const other = world.pick([...room.others.keys()]);
  if (!other) return;
  const game = courts.find((c) => c.game)?.game;
  const lie = { part: 'match', match: game?.id ?? 'x', card: id, court: 'basketball-0', stake: 50, opponent: room.me, players: [other, room.me], winner: other, why: 'played', score: [9, 0], courts: [] };
  room.send({ ...lie, type: world.pick(['result', 'lock', 'unknown', 'again', 'courts']) }, other);
}

/** What must be true of the referee's books at any moment. */
function checkReferee(state, world) {
  if (!state) return;
  const seen = new Set();
  const playing = new Set();
  for (const [key, { line, card, game }] of Object.entries(state.courts)) {
    assert(COURTS.includes(key), `a court called ${key}`);
    assert(line.length || game, 'an empty court is kept');
    for (const w of line) {
      assert(!seen.has(w.id), `${w.id} is in line twice`);
      seen.add(w.id);
    }
    if (card) {
      assert(!game, 'a card during a game');
      assert.deepEqual(card.who, line.slice(0, 2).map((w) => w.id), 'the card is not for the first two');
      assert(MONEY.bets.includes(card.stake), `a stake of ${card.stake}`);
      assert(card.stake <= Math.min(line[0].cash, line[1].cash), 'a stake somebody cannot pay');
      assert(!card.stake || line.slice(0, 2).every((w) => w.rides >= MONEY.ridesBeforeBets), 'a bet before enough rides');
      assert(card.ready.length < 2, 'both ready and no game');
    }
    if (!game) continue;
    assert(game.players[0] !== game.players[1], 'somebody plays against themselves');
    for (const id of game.players) {
      assert(!playing.has(id), `${id} plays two games`);
      playing.add(id);
    }
    assert(world.now - game.asked < 46 * 60, 'a game that never ends');
  }
  assert(state.results.length <= 100, 'too many results kept');
}

/** After every evening: the money is back, once, where it belongs. */
function checkMoney(world) {
  for (const player of world.players) {
    const slips = player.note ? JSON.parse(player.note).slips : [];
    assert.deepEqual(slips, [], `${player.name} still has a stake locked`);
  }
  assert.equal(world.books.paid, world.books.staked, 'paid out is not what was put up');
  for (const [match, { stake, by }] of world.ends) {
    const said = Object.values(by);
    assert(said.filter((won) => won === true).length <= 1, `${match} has two winners`);
    // Whoever walks out on a friendly game does not ask the referee what became of it
    if (stake && said.includes(true)) assert(said.length === 2 && said.includes(false), `${match} for ${stake}: ${JSON.stringify(by)}`);
  }
}

async function story(seed, tell = false) {
  const world = new World(seed);
  const names = ['Dee', 'Sam', 'Kim', 'Lou', 'Max', 'Ada'].slice(0, 2 + Math.floor(world.random() * 5));
  const troubled = world.chance(0.8);
  world.slow = true;
  world.mishaps = troubled ? world.pick([0, 0.01, 0.05]) : 0;
  world.lastWords = (won) => {
    if (world.chance(0.02)) return [];
    if (world.chance(0.04)) return world.chance(0.5) ? [!won, won] : [!won];
    return [won];
  };
  for (const name of names) new Player(world, name, { cash: world.pick([60, 500, 3000, 20000, 20000]), rides: world.chance(0.9) ? 9 : world.pick([0, 2]) });
  const liar = world.chance(0.3) ? world.pick(world.players) : null;
  let quiet = false;
  for (const player of world.players) {
    const live = () => {
      if (quiet) return;
      act(player);
      if (player === liar) nonsense(player);
      world.after(world.between(0.5, 5), live);
    };
    world.after(world.between(0, 5), live);
  }
  const trouble = () => {
    if (quiet) return;
    if (world.server.hub) {
      if (world.chance(0.97)) world.server.sleep();
      else {
        world.say('the server starts over');
        world.server.crash();
      }
    }
    world.after(world.between(0.2, 20), trouble);
  };
  if (troubled) world.after(5, trouble);
  let events = 0;
  const watch = () => {
    for (const p of world.players) assert(p.wallet.me.cash >= 0, `${p.name} owes money`);
    assert(world.books.paid <= world.books.staked, 'more was paid out than put up');
    if (++events % 7 === 0 && world.server.hub) checkReferee(world.server.part.save(), world);
  };
  try {
    await world.run(world.between(200, 900), watch);
    // Everybody is back, some in the room and some only on their own, and nobody does anything new
    quiet = true;
    world.mishaps = 0;
    world.say('--- everybody comes back');
    for (const player of world.players) {
      player.offlineUntil = 0;
      if (!player.seat) player.openPage();
      if (world.chance(0.6)) player.room.join();
    }
    await world.run(150, watch);
    for (const player of world.players) player.seat.go();
    await world.run(700, watch);
    checkMoney(world);
    for (const player of world.players) assert(!player.seat.game, `${player.name} is still in a game`);
  } catch (error) {
    if (tell) console.log(world.log.join('\n'));
    throw new Error(`evening ${seed} (add -- --story=${seed} to follow it): ${error.message}`);
  }
  if (tell) console.log(world.log.join('\n'));
  return { games: world.ends.size, bets: [...world.ends.values()].filter((e) => e.stake).length, staked: world.books.staked };
}

/** Friends who have just met in a room. */
let LAST;
async function meet(...people) {
  const world = (LAST = new World(20261224));
  const cast = {};
  for (const [name, has] of people.map((p) => (Array.isArray(p) ? p : [p, {}]))) {
    const player = new Player(world, name, has);
    cast[name.toLowerCase()] = player;
    player.openPage();
    player.room.join();
    await world.run(1);
  }
  return { world, ...cast };
}

const inLine = (player, court = COURTS[0]) => player.seat.courts.get(court)?.line.map((w) => w.id) ?? [];
const cashOf = (...players) => players.map((p) => p.wallet.me.cash);

/** Two of them on the first court, for so much, up to the first ball. */
async function play(world, a, b, stake, winner) {
  world.winner = winner?.wallet.me.id;
  for (const p of [a, b]) {
    p.seat.come(COURTS[0]);
    await world.run(1);
  }
  if (stake) a.seat.bet(stake);
  await world.run(1);
  a.seat.ready(true);
  b.seat.ready(true);
  await world.run(6);
  assert(a.engine && b.engine, 'the game did not start');
}

const RULES = {
  async 'a bet, from calling next to the payout and the rematch'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    dee.seat.come(COURTS[0]);
    await world.run(1);
    assert.deepEqual(inLine(sam), ['dee'], 'the others do not see who has next');
    assert.equal(dee.seat.card, null);
    sam.seat.come(COURTS[0]);
    await world.run(1);
    const card = () => { const { stake, by, ready } = dee.seat.card; return [stake, by, ready.length]; };
    assert.deepEqual(card(), [0, null, 0], 'a friendly game comes first');
    assert.deepEqual(dee.seat.card.bets, [0, 50, 100, 250, 500, 1000]);
    dee.seat.ready(true);
    await world.run(1);
    assert.deepEqual(card(), [0, null, 1]);
    sam.seat.bet(250);
    await world.run(1);
    assert.deepEqual(card(), [250, 'sam', 0], 'a new amount takes back Ready');
    dee.seat.ready(true);
    await world.run(1);
    dee.seat.bet(100);
    await world.run(1);
    assert.deepEqual(card(), [100, 'dee', 0]);
    world.winner = 'sam';
    dee.seat.ready(true);
    sam.seat.ready(true);
    await world.run(1);
    assert.deepEqual(cashOf(dee, sam), [900, 900], 'both put up their stake before the first ball');
    assert.equal(dee.seat.game.players[0], 'sam', 'the newcomer has the ball');
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [900, 1100]);
    assert.deepEqual([sam.wallet.me.hoops.won, sam.wallet.me.hoops.friends, sam.wallet.me.hoops.streak, dee.wallet.me.hoops.lost], [1, 1, 1, 1]);
    assert.deepEqual(inLine(dee), ['sam', 'dee'], 'the winner stays on');
    assert.deepEqual(card(), [100, null, 0], 'the rematch is for the same');
    dee.seat.ready(true);
    sam.seat.ready(true);
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [800, 1200]);
    checkMoney(world);
  },

  async 'a full line of six: the winner stays on, the loser goes to the end'() {
    const { world, ...cast } = await meet('Dee', 'Sam', 'Kim', 'Lou', 'Max', 'Ada');
    const all = Object.values(cast);
    for (const p of all) {
      p.seat.come(COURTS[0]);
      await world.run(0.5);
    }
    const next = async (winner) => {
      world.winner = winner;
      const [a, b] = inLine(all[0]);
      cast[a].seat.ready(true);
      cast[b].seat.ready(true);
      await world.run(6);
      assert(cast[a].engine && cast[b].engine, `${a} and ${b} do not play`);
      assert(all.every((p) => p.engine || p === cast[a] || p === cast[b] || !p.seat.game), 'somebody else plays along');
      await world.run(40);
      return inLine(all[0]).join(' ');
    };
    assert.equal(inLine(all[5]).join(' '), 'dee sam kim lou max ada');
    assert.equal(await next('dee'), 'dee kim lou max ada sam');
    assert.equal(await next('kim'), 'kim lou max ada sam dee');
    cast.lou.seat.go();
    await world.run(1);
    assert.equal(await next('max'), 'max ada sam dee kim');
    for (let i = 0; i < 12; i++) await next(inLine(all[0])[i % 2]);
    assert.equal(new Set(inLine(all[0])).size, 5);
  },

  async 'nobody bets what they do not have, or before three rides'() {
    const { world, dee, sam, kim } = await meet(['Dee', { cash: 5000 }], ['Sam', { cash: 120 }], ['Kim', { cash: 5000, rides: 1 }]);
    dee.seat.come(COURTS[0]);
    sam.seat.come(COURTS[0]);
    await world.run(1);
    assert.deepEqual(dee.seat.card.bets, [0, 50, 100]);
    for (const amount of [250, 5000, 75, -50, 0.5, NaN, '50', null]) dee.seat.bet(amount);
    await world.run(1);
    assert.equal(dee.seat.card.stake, 0, 'an amount one of them cannot pay');
    dee.seat.bet(100);
    await world.run(1);
    dee.seat.ready(true);
    await world.run(1);
    sam.wallet.change({ cash: 60 });
    await world.run(2);
    assert.deepEqual([dee.seat.card.stake, dee.seat.card.ready.length], [0, 0], 'spent in the meantime');
    sam.seat.go();
    kim.seat.come(COURTS[0]);
    await world.run(1);
    assert.deepEqual([dee.seat.card.bets, dee.seat.card.rides], [[0], [0, 2]]);
  },

  async 'whoever gives up, walks away or disappears loses the stake'() {
    const ways = {
      quit: (p) => p.seat.quit(p.seat.game.id),
      'walk away': (p) => p.seat.go(),
      'leave the room': (p) => p.room.leave(),
      'close the page': (p) => p.closePage(),
      'crash': (p) => p.closePage(false),
      'lose the connection': (p) => p.loseConnection(50),
      'lock the phone': (p) => (p.hidden = true),
    };
    for (const [way, leave] of Object.entries(ways)) {
      const { world, dee, sam } = await meet('Dee', 'Sam');
      await play(world, dee, sam, 500, dee);
      leave(dee);
      await world.run(35);
      assert.deepEqual(cashOf(dee, sam), [500, 1500], `to ${way}`);
      assert.equal(sam.lastEnd.why, 'left');
      // Back, sooner or later, in the room or not
      dee.hidden = false;
      if (!dee.seat) dee.openPage();
      await world.run(120);
      assert.deepEqual(cashOf(dee, sam), [500, 1500], `to ${way}, and come back`);
      assert.equal(dee.wallet.me.hoops.lost, 1, `to ${way} counts as a loss`);
      checkMoney(world);
    }
  },

  async 'a short time without a connection is forgiven'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    await play(world, dee, sam, 500, dee);
    dee.loseConnection(15);
    await world.run(14);
    assert.equal(sam.seat.game?.away?.id, 'dee', 'the other one is not told');
    await world.run(60);
    assert.deepEqual([...cashOf(dee, sam), dee.lastEnd.why], [1500, 500, 'played']);
  },

  async 'both gone: both have it back, even the next day'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    await play(world, dee, sam, 500, dee);
    dee.closePage(false);
    sam.closePage(false);
    await world.run(20 * 3600);
    dee.openPage();
    await world.run(60);
    sam.openPage();
    sam.room.join();
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [1000, 1000]);
    checkMoney(world);
  },

  async 'a win is paid out hours later'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    await play(world, dee, sam, 500, dee);
    while (dee.engine.score[0] < TARGET) await world.run(0.1);
    // Says it won, and is gone before the referee answers
    dee.seat.over(dee.engine.match, true, TARGET, 0);
    await world.run(0.2);
    if (dee.lastEnd) assert.fail('the referee was too quick for this test');
    dee.closePage(false);
    await world.run(20);
    assert.deepEqual(cashOf(dee, sam), [500, 500]);
    sam.room.leave();
    await world.run(9 * 3600);
    dee.openPage();
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [1500, 500]);
    checkMoney(world);
  },

  async 'two games that disagree'() {
    for (const [words, cash, why] of [
      [() => [true, true], [1000, 1000], 'unclear'], // both insist they won
      [(won, i) => (i ? [won, true] : [won]), [1500, 500], 'played'], // one takes it back
      [(won, i) => (won ? [] : [won]), [1500, 500], 'played'], // the loser says so, the winner says nothing
      [(won, i) => (won ? [won] : []), [1000, 1000], 'unclear'], // the winner says so, the loser says nothing
      [(won) => [!won], [500, 1500], 'played'],
    ]) {
      const { world, dee, sam } = await meet('Dee', 'Sam');
      world.lastWords = words;
      await play(world, dee, sam, 500, dee);
      await world.run(90);
      assert.deepEqual([...cashOf(dee, sam), dee.lastEnd?.why], [...cash, why], String(words));
      checkMoney(world);
    }
  },

  async 'a server that forgets everything leaves nothing locked'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    world.server.keeps = false;
    await play(world, dee, sam, 500, dee);
    world.server.crash();
    await world.run(120);
    assert.deepEqual(cashOf(dee, sam), [1000, 1000]);
    // Walking out on a game is never worth it, whatever the server remembers
    dee.seat.go();
    sam.seat.go();
    await world.run(5);
    await play(world, dee, sam, 500, dee);
    dee.closePage();
    await world.run(60);
    sam.room.leave();
    await world.run(3600);
    dee.openPage();
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [500, 1500]);
    checkMoney(world);
  },

  async 'nobody holds up the line'() {
    const { world, dee, sam, kim } = await meet('Dee', 'Sam', 'Kim');
    for (const p of [dee, sam]) {
      p.seat.come(COURTS[0]);
      await world.run(1);
    }
    await world.run(100);
    assert.deepEqual(inLine(dee), ['dee', 'sam'], 'the two may take their time while nobody waits');
    dee.seat.ready(true);
    kim.seat.come(COURTS[0]);
    await world.run(20);
    assert(dee.seat.card.until > world.now);
    await world.run(35);
    assert.deepEqual(inLine(dee), ['dee', 'kim', 'sam']);
    // A phone in a pocket does not have next
    kim.hidden = true;
    await world.run(35);
    assert.deepEqual(inLine(dee), ['dee', 'sam']);
  },

  async 'one court at a time'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    dee.seat.come(COURTS[0]);
    await world.run(1);
    dee.seat.come(COURTS[1]);
    await world.run(1);
    assert.deepEqual([inLine(sam), inLine(sam, COURTS[1])], [[], ['dee']]);
    dee.seat.go();
    await play(world, dee, sam, 50, dee);
    dee.room.send({ part: 'match', type: 'here', court: COURTS[2], cash: 9, rides: 9, rank: 0, bot: null, game: dee.seat.game.id });
    await world.run(1);
    assert.deepEqual([inLine(sam), inLine(sam, COURTS[2])], [['dee', 'sam'], []]);
  },

  async 'a game against the bot keeps the court, warming up does not'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    dee.seat.come(COURTS[0]);
    dee.seat.playsBot({ mine: 4, theirs: 2, warmUp: false });
    await world.run(1);
    sam.seat.come(COURTS[0]);
    await world.run(1);
    const { bot, card } = sam.seat.table;
    assert.deepEqual([bot.mine, bot.theirs, card], [4, 2, null]);
    dee.seat.playsBot({ mine: 0, theirs: 2, warmUp: true });
    await world.run(1);
    assert(sam.seat.card && dee.seat.card);
  },

  async 'a flood of messages'() {
    const { world, dee, sam, kim } = await meet('Dee', 'Sam', 'Kim');
    await play(world, dee, sam, 500, dee);
    for (let i = 0; i < 4000; i++) kim.room.send({ part: 'match', type: 'here', court: `tennis-${i % 100}`, cash: i, rides: i, rank: i, bot: null, game: `x${i}` });
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [1500, 500]);
    assert(JSON.stringify(world.server.part.save() ?? '').length < 3000);
  },

  'the ladder'() {
    const { PARK_RANKS: ranks, climbOf, rankOf, parkPoints, afterGame } = P;
    const none = { won: 0, lost: 0, streak: 0, bestStreak: 0, friends: 0 };
    const after = (friends, bots) => {
      let hoops = none;
      for (let i = 0; i < friends; i++) hoops = afterGame(hoops, true, true);
      let tennis = none;
      for (let i = 0; i < bots; i++) tennis = afterGame(tennis, true, false);
      return { hoops, tennis };
    };
    assert.equal(ranks.length, 8);
    assert.equal(new Set(ranks.map((r) => r.name)).size, 8);
    for (let i = 1; i < 8; i++) assert(ranks[i].from > ranks[i - 1].from);
    assert.deepEqual(climbOf(after(0, 0)), { rank: 0, part: 0, wins: 1, botWins: 2 });
    assert(rankOf(parkPoints(after(0, 100000))) < 5, 'the bot alone takes you too far');
    assert.equal(climbOf(after(0, 100000)).botWins, null);
    assert(parkPoints(after(10, 0)) > parkPoints(after(0, 10)), 'a win against a player counts more');
    assert.deepEqual(climbOf(after(1000, 0)), { rank: 7, part: 1, wins: 0, botWins: null });
    for (let friends = 0, bots = 0; friends < 40; friends++, bots += 3) {
      const { rank, part, wins, botWins } = climbOf(after(friends, bots));
      assert(part >= 0 && part <= 1);
      if (rank === 7) continue;
      assert(climbOf(after(friends + wins, bots)).rank > rank && climbOf(after(friends + wins - 1, bots)).rank === rank);
      if (botWins) assert(climbOf(after(friends, bots + botWins)).rank > rank && climbOf(after(friends, bots + botWins - 1)).rank === rank);
    }
    const lost = afterGame(afterGame(afterGame(none, true, false), true, true), false, true);
    assert.deepEqual(lost, { won: 2, lost: 1, streak: 0, bestStreak: 2, friends: 1 });
  },
};

const only = option('story');
if (only) {
  console.log(await story(Number(only), true));
  process.exit();
}

const started = performance.now();
let failed = 0;
for (const [rule, check] of Object.entries(RULES)) {
  if (option('rule') && !rule.includes(option('rule'))) continue;
  try {
    await check();
    console.log(`ok      ${rule}`);
  } catch (error) {
    failed++;
    console.error(`FAILED  ${rule}: ${error.message}`);
    if (option('rule')) console.log(LAST.log.join('\n'));
  }
}
const many = Number(option('stories') ?? 400);
const sums = { games: 0, bets: 0, staked: 0 };
try {
  for (let seed = 1; seed <= many; seed++) {
    const seen = await story(seed);
    for (const key of Object.keys(sums)) sums[key] += seen[key];
  }
} catch (error) {
  failed++;
  console.error(`FAILED  ${error.message}`);
}
console.table({ evenings: many, ...sums, seconds: +((performance.now() - started) / 1000).toFixed(1) });
console.log(failed ? 'verify:park FAILED' : 'verify:park PASSED');
if (failed) process.exitCode = 1;
