/**
 * Plays thousands of made-up evenings at the courts, without a browser: the referee (src/net/matches.ts), up to six
 * players with the game's own side of it (src/game/parkSeat.ts), and between them a room that keeps to what
 * src/net/referee.ts promises and nothing more.
 *
 *   npm run verify:park            add -- --stories=5000 for more evenings, -- --story=123 to follow one of them
 *                                  (with --heard=1 all that is said), or -- --rule=bet for one of the exact ones
 *
 * Connections break at any moment, phones are locked, pages crash and load again, the server sleeps or loses its last
 * few seconds, two games disagree about who won, and somebody sends nonsense. Whatever happens, the money has to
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
      export { GRACE } from './src/net/hub';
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
const { GRACE, ParkSeat, MONEY, matchReferee } = P;

const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const COURTS = ['basketball-0', 'basketball-1', 'tennis-4'];
const START = 1_800_000_000;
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

const before = (a, b) => a.at < b.at || (a.at === b.at && a.n < b.n);

/** Time that passes as fast as the computer can follow, and everybody in it. */
class World {
  constructor(seed) {
    Object.assign(this, { now: START, random: randomFrom(seed), events: [], count: 0, players: [], twins: new Map(), log: [], asking: 0 });
    /** Put on games and paid out for them, by all players together. */
    this.books = { staked: 0, paid: 0 };
    /** Seconds without a connection after which a game puts away the match it was playing. */
    this.patience = GRACE;
    /** How each game ended for each player: match -> { stake, by: { [player]: won } }. */
    this.ends = new Map();
    Math.random = this.random;
    Date.now = () => Math.round(this.now * 1000);
    this.server = new Server(this);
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
    this.log.push(`${(this.now - START).toFixed(1).padStart(8)}  ${text}`);
  }
  /** Keeps what is to come as a heap: the next one is always first. */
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

/** Messages that have to arrive once and in order, whatever happens to the connection. */
class Mailbox {
  letters = [];
  /** Sends one, or all that have not arrived yet. */
  send(letter, wire, way, open) {
    this.letters.push(letter);
    if (wire) this.carry(letter, wire, way, open);
  }
  again(wire, way, open) {
    for (const letter of this.letters) this.carry(letter, wire, way, open);
  }
  carry(letter, wire, way, open) {
    wire.carry(way, letter.text, () => {
      if (this.letters[0] !== letter) return;
      this.letters.shift();
      open(letter);
    });
  }
}

/**
 * A room on a computer that forgets. It does what referee.ts promises to a part of the game: left() after GRACE
 * without somebody, joined() when they are back, both at once when their page was loaded again, tick() only while
 * the part is busy, and save() written down every 3 seconds at most.
 */
class Server {
  constructor(world) {
    Object.assign(this, { world, members: new Map(), open: false, written: null, writtenAt: 0, emptyAt: 0 });
    /** False for a server that does not write anything down. */
    this.keeps = true;
    this.part = matchReferee(this.services());
    const tick = () => {
      this.tick();
      world.after(1, tick);
    };
    world.after(1, tick);
  }
  services() {
    return {
      now: () => this.world.now,
      players: () => new Map([...this.members].filter(([, m]) => !m.out).map(([id, m]) => [id, m.card])),
      send: (to, msg) => this.toMember(to, msg),
      sendAll: (msg, except) => {
        for (const [id, m] of this.members) if (id !== except && !m.out) this.toMember(id, msg);
      },
      bank: null,
    };
  }
  toMember(to, msg, from) {
    const m = this.members.get(to);
    assert(JSON.stringify(msg).length < 5800, 'a message that is too long for the room');
    m?.mail.send({ text: JSON.stringify({ msg, from }) }, m.wire, 'down', (letter) => m.hear(JSON.parse(letter.text)));
  }
  tick() {
    const { now } = this.world;
    for (const [id, m] of [...this.members]) {
      if (m.goneAt !== null && !m.out && now - m.goneAt > GRACE) this.tellPart(id, m, false);
      if (m.goneAt !== null && now > m.until) this.leave(id);
    }
    if (this.part.busy()) this.part.tick();
    if (this.keeps && now - this.writtenAt >= 3) this.write();
    if (this.open && !this.members.size && now - this.emptyAt > 24 * 3600) this.forget();
  }
  write() {
    this.writtenAt = this.world.now;
    const members = [...this.members].map(([id, { key, card, page, goneAt, until, out }]) => [id, { key, card, page, goneAt, until, out }]);
    this.written = JSON.stringify({ members, part: this.part.save() ?? null });
  }
  forget() {
    Object.assign(this, { open: false, written: null });
    this.part = matchReferee(this.services());
  }
  /** Nothing is lost: it wrote everything down before. */
  sleep() {
    const kept = JSON.parse(JSON.stringify(this.part.save() ?? null));
    this.part = matchReferee(this.services());
    this.part.restore(kept);
  }
  /** Starts over with what it last wrote down. All connections break. */
  crash() {
    this.world.say('the server starts over');
    const wires = [...this.members.values()].map((m) => m.wire).filter(Boolean);
    const { members, part } = JSON.parse((this.keeps && this.written) || '{"members":[],"part":null}');
    this.crashes = [...(this.crashes ?? []), this.world.now];
    this.part = matchReferee(this.services());
    this.part.restore(part);
    this.open = this.keeps && this.written !== null;
    this.members = new Map(members.map(([id, m]) => [id, { ...m, wire: null, unsure: true, goneAt: m.goneAt ?? this.world.now, until: m.until ?? this.world.now + 150, mail: new Mailbox() }]));
    for (const wire of wires) wire.cut(true);
  }
  tellPart(id, m, here) {
    m.out = !here;
    if (here) this.part.joined(id);
    else this.part.left(id);
  }
  /** Somebody knocks. */
  enter(wire, { id, key, card, page, make, hear }) {
    let m = this.members.get(id);
    if (!m && !this.open && !make) return { refused: 'missing' };
    if (!m && this.open && make) return { refused: 'taken' };
    this.open = true;
    const goesOn = m?.page === page && !m.unsure;
    if (m) {
      const old = m.wire;
      m.wire = null;
      old?.hangUp('elsewhere');
      if (!goesOn) m.mail = new Mailbox();
      if (m.page !== page && !m.out) this.tellPart(id, m, false);
    } else this.members.set(id, (m = { out: true, mail: new Mailbox() }));
    Object.assign(m, { key, card, page, wire, hear, goneAt: null, until: null, unsure: false, allowance: 120, countedAt: this.world.now });
    wire.carry('down', '', () => wire.entered({ fresh: !goesOn, others: [...this.members].filter(([other]) => other !== id) }));
    m.mail.again(wire, 'down', (letter) => m.hear(JSON.parse(letter.text)));
    if (m.out) this.tellPart(id, m, true);
    this.tellOthers();
    return { member: m };
  }
  hear(m, { msg, to }) {
    const { now } = this.world;
    const id = m.card.id;
    m.allowance = Math.min(120, m.allowance + (now - m.countedAt) * 40) - 1;
    m.countedAt = now;
    if (m.allowance < -200) m.wire?.hangUp('too much');
    if (m.allowance < 0) return;
    if (to === undefined) this.part.hear(id, msg);
    else if (to !== id) this.toMember(to, msg, id);
  }
  lose(m, page) {
    m.wire = null;
    m.goneAt ??= this.world.now;
    m.until = this.world.now + (page ? 90 : 150);
    this.tellOthers();
  }
  setAway(m, away) {
    m.goneAt = away ? (m.goneAt ?? this.world.now) : null;
    m.until = away ? this.world.now + 600 : null;
    if (!away && m.out) this.tellPart(m.card.id, m, true);
    this.tellOthers();
  }
  leave(id) {
    const m = this.members.get(id);
    if (!m) return;
    if (!m.out) this.tellPart(id, m, false);
    this.members.delete(id);
    if (!this.members.size) this.emptyAt = this.world.now;
    m.wire?.hangUp('left');
    this.tellOthers();
  }
  tellOthers() {
    for (const m of this.members.values()) m.wire?.sees?.([...this.members].filter(([, other]) => other !== m));
  }
}

/** The messages that move money. */
const CRITICAL = /"type":"(ready|lock|locked|over|again|result|settled|still|there)"/;

/** A connection. Things take a moment on it and stay in order, until it breaks and takes them with it. */
class Wire {
  constructor(world, player, { opened, closed }) {
    Object.assign(this, { world, player, closed, broken: false, last: { up: 0, down: 0 } });
    world.after(this.delay() * 3, () => !this.broken && opened());
  }
  delay() {
    const { world } = this;
    return world.slow && world.chance(0.03) ? world.between(0.3, 2) : world.between(0.01, 0.15);
  }
  carry(way, text, arrive) {
    const { world, last, player } = this;
    if (world.heard) world.say(`${player.name} ${way === 'up' ? '>' : '<'} ${text.slice(0, 400)}`);
    if (world.mishaps && CRITICAL.test(text) && world.chance(world.mishaps)) world.after(world.between(0, 0.4), () => mishap(player));
    last[way] = Math.max(last[way], world.now + this.delay());
    world.after(last[way] - world.now, () => !this.broken && arrive());
  }
  /** Both ends notice, but not at once. `served`: the server has forgotten this connection already. */
  cut(served = false) {
    if (this.broken) return;
    this.broken = true;
    const { world } = this;
    if (!served) world.after(world.between(0, 5), () => this.member?.wire === this && world.server.lose(this.member, false));
    world.after(world.between(0, 5), () => this.closed('broken'));
  }
  /** Closed by the server. What it said before still arrives. */
  hangUp(why) {
    this.carry('down', '', () => {
      this.broken = true;
      this.closed(why);
    });
    if (this.member?.wire === this) this.member.wire = null;
  }
}

/** The game's connection to a room, as src/net/room.ts promises it. */
class Room {
  constructor(player) {
    Object.assign(this, { player, world: player.world, state: 'solo', code: null, others: new Map(), ears: [], changes: [], mail: new Mailbox(), wire: null });
    this.page = `page${player.world.count}`;
  }
  get me() {
    return this.player.wallet.me.id;
  }
  get closed() {
    return this.player.room !== this;
  }
  on(part, hear) {
    this.ears.push(hear);
  }
  onChange(hear) {
    this.changes.push(hear);
  }
  become(state) {
    if (this.state === state || this.closed) return;
    this.player.say(`is ${state}`);
    this.state = state;
    for (const hear of this.changes) hear({ type: 'state', state });
  }
  send(msg, to) {
    if (this.state !== 'online' && this.state !== 'lost') return;
    this.mail.send({ text: JSON.stringify({ msg, to }) }, this.state === 'online' ? this.wire : null, 'up', this.arrives);
  }
  /** One of the player's messages has reached the server. */
  arrives = (letter) => this.member && this.world.server.hear(this.member, JSON.parse(letter.text));
  join(code) {
    if (this.state !== 'solo') return;
    this.code = code;
    this.become('joining');
    this.connect(false);
  }
  connect(make) {
    const { world, player } = this;
    const wire = new Wire(world, player, {
      opened: () => {
        const hello = { ...player.hello(), page: this.page, make, hear: ({ msg, from }) => !this.closed && this.wire === wire && this.hear(msg, from) };
        const arrive = () => {
          const { refused, member } = world.server.enter(wire, hello);
          if (refused) return wire.carry('down', '', () => (refused === 'missing' ? this.connect(true) : this.connect(false)));
          wire.member = this.member = member;
        };
        wire.carry('up', '', arrive);
      },
      closed: (why) => {
        if (this.closed || this.wire !== wire) return;
        this.wire = null;
        if (why === 'elsewhere' || why === 'left') this.stop();
        else if (this.state === 'joining') this.stop();
        else {
          if (this.state === 'online') {
            this.lostAt = world.now;
            this.become('lost');
          }
          world.after(world.between(0.2, 5), () => this.tryAgain());
        }
      },
    });
    wire.entered = ({ fresh }) => {
      if (this.closed || this.wire !== wire) return;
      if (fresh) this.mail = new Mailbox();
      this.become('online');
      this.mail.again(wire, 'up', this.arrives);
      if (player.hidden) this.setAway(true);
    };
    wire.sees = (others) => {
      if (this.closed || this.wire !== wire) return;
      this.others = new Map(others.map(([id, m]) => [id, { card: m.card, away: m.goneAt !== null, lost: m.wire === null, silence: 0 }]));
    };
    this.wire = wire;
    if (player.offlineUntil > world.now) wire.cut();
  }
  tryAgain() {
    if (this.closed || this.state !== 'lost' || this.wire) return;
    if (this.world.now - this.lostAt > 180) this.stop();
    else this.connect(false);
  }
  setAway(away) {
    if (this.state !== 'online') return;
    const { wire } = this;
    wire.carry('up', '', () => this.member?.wire === wire && this.world.server.setAway(this.member, away));
  }
  leave() {
    const { wire, member } = this;
    if (this.state === 'online') wire.carry('up', '', () => member.wire === wire && this.world.server.leave(this.me));
    this.stop();
  }
  stop() {
    this.wire = null;
    this.others = new Map();
    this.code = null;
    this.member = null;
    this.mail = new Mailbox();
    this.become('solo');
  }
  hear(msg, from) {
    for (const ear of this.ears) ear(msg, from ?? null);
  }
}

/** Both devices playing one game by themselves, as the sports engines do. */
class Twin {
  constructor(world, { players, score }) {
    Object.assign(this, { world, points: [], played: 0, engines: [] });
    const now = [...score];
    while (Math.max(...now) < TARGET) {
      const side = world.winner ? players.indexOf(world.winner) : world.chance(0.5) ? 0 : 1;
      now[side]++;
      this.points.push(side);
    }
  }
  add(side, engine) {
    this.engines[side] = engine;
    if (this.engines[0] && this.engines[1]) this.world.after(1, () => this.point());
  }
  point() {
    const { world, engines } = this;
    if (engines.some((e) => e.stopped) || !this.points.length) return;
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
    Object.assign(this, { world, name, offlineUntil: 0, note: null, room: null, seat: null, engine: null, hidden: false });
    const record = { won: 0, lost: 0, streak: 0, bestStreak: 0, friends: 0 };
    let hear = null;
    const wallet = {
      me: { id: name.toLowerCase(), cash, rides: { count: rides, earned: 0 }, hoops: record, tennis: record },
      change: (what) => {
        wallet.me = { ...wallet.me, ...what };
        hear?.();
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
      on: (ear) => (hear = ear),
    };
    this.wallet = wallet;
    world.players.push(this);
  }
  say(text) {
    this.world.say(`${this.name} ${text}`);
  }
  hello() {
    const { id } = this.wallet.me;
    return { id, key: `${id}-key`, card: { id, name: this.name } };
  }
  openPage() {
    const { world, wallet } = this;
    this.say('opens the page');
    const room = new Room(this);
    this.room = room;
    this.hidden = false;
    // Loading takes a while
    this.readyAt = world.now + (world.slow ? world.between(0, 12) : 1);
    this.seat = new ParkSeat({
      room,
      wallet,
      clock: () => world.now,
      notes: { read: () => this.note, write: (text) => (this.note = text) },
      ask: (code, match) => this.visit(match),
      canPlay: () => world.now > this.readyAt,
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
  /** Closes the page, or it crashes, which the room only notices later. */
  closePage(warned = true) {
    this.say(warned ? 'closes the page' : 'is thrown out: the page crashes');
    const { wire } = this.room;
    this.stopEngine();
    this.room = this.seat = null;
    if (!warned) return wire?.cut();
    wire?.carry('up', '', () => wire.member?.wire === wire && this.world.server.lose(wire.member, true));
  }
  hide(hidden = true) {
    if (!this.seat || this.hidden === hidden) return;
    this.say(hidden ? 'locks the phone' : 'is back at the phone');
    this.hidden = hidden;
    this.room.setAway(hidden);
    if (!hidden) this.seat.wake();
  }
  loop() {
    const { seat, world, room } = this;
    seat.update();
    // Playing on alone makes no sense after a while
    if (seat.game && room.state === 'lost' && world.now - room.lostAt > world.patience) seat.putAway(seat.game.id);
    const { game } = seat;
    const id = game && `${game.id}/${game.leg}`;
    if (this.engine && (this.engine.id !== id || game.pause)) this.stopEngine();
    if (!game || this.engine || game.pause || game.at === null || world.now < game.at) return;
    const mine = game.players.indexOf(this.room.me);
    const engine = {
      id,
      score: [game.score[mine], game.score[1 - mine]],
      stopped: false,
      connected: () => room.state === 'online' && !this.hidden && this.offlineUntil <= world.now,
      told: (a, b) => seat.score(game.id, game.leg, a, b),
      over: (won) => {
        this.say(`says ${won ? 'won' : 'lost'}`);
        seat.over(game.id, game.leg, won, ...engine.score);
      },
    };
    this.engine = engine;
    // It was held up after the last point
    if (Math.max(...engine.score) >= TARGET) return engine.over(engine.score[0] >= TARGET);
    if (!world.twins.has(id)) world.twins.set(id, new Twin(world, game));
    world.twins.get(id).add(mine, engine);
  }
  stopEngine() {
    if (this.engine) this.engine.stopped = true;
    this.engine = null;
  }
  gameEnded(end) {
    this.say(`ends ${end.match}: ${end.won === null ? 'no winner' : end.won ? 'won' : 'lost'} (${end.why}) for ${end.stake}`);
    const { ends } = this.world;
    if (!ends.has(end.match)) ends.set(end.match, { stake: end.stake, by: {}, at: this.world.now });
    const { by } = ends.get(end.match);
    assert(!(this.name in by), `${this.name} settles ${end.match} twice`);
    by[this.name] = end.won;
    this.lastEnd = end;
  }
  /** What src/net/visit.ts does. */
  visit(match) {
    const { world } = this;
    world.asking++;
    return new Promise((resolve) => {
      let answered = false;
      const say = (type) => wire.carry('up', `{"type":"${type}"}`, () => world.server.hear(wire.member, { msg: { part: 'match', type, match } }));
      const done = (answer) => {
        if (answered) return;
        answered = true;
        this.say(`asked about ${match}: ${typeof answer === 'object' ? (answer.winner ?? 'no winner') : answer}`);
        wire.carry('up', '', () => wire.member?.wire === wire && world.server.leave(this.wallet.me.id));
        world.after(1, () => world.asking--);
        resolve(answer);
      };
      const hear = ({ msg, from }) => {
        if (from !== undefined || msg.match !== match) return;
        if (msg.type === 'unknown') done('unknown');
        if (msg.type !== 'result' || !msg.sure) return;
        say('settled');
        done(msg);
      };
      const wire = new Wire(world, this, {
        closed: () => done('later'),
        opened: () =>
          wire.carry('up', '', () => {
            const { refused, member } = world.server.enter(wire, { ...this.hello(), page: `visit${world.count}`, make: false, hear });
            if (refused) return done(refused === 'missing' ? 'missing' : 'later');
            wire.member = member;
          }),
      });
      wire.entered = () => say('quit');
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

/** Things go wrong most often just when a stake is put up or paid out. */
function mishap(player) {
  const { world } = player;
  if (!player.seat || !world.mishaps) return;
  const roll = world.random();
  if (roll < 0.3) player.loseConnection(world.between(0.5, 45));
  else if (roll < 0.4) player.closePage(world.chance(0.5));
  else if (roll < 0.6) {
    player.closePage(world.chance(0.5));
    world.after(world.between(0, 20), () => player.seat ?? player.openPage());
  } else if (roll < 0.7) player.room.leave();
  else if (roll < 0.85) {
    player.hide();
    world.after(world.between(1, 60), () => player.hide(false));
  } else world.server.crash();
}

/** Something a player might do now, more or less sensible. */
function act(player) {
  const { world, seat, room } = player;
  const roll = world.random();
  if (!seat) return roll < 0.4 && player.openPage();
  if (player.hidden) return roll < 0.1 && player.hide(false);
  if (room.state === 'solo') return roll < 0.5 ? room.join('KWXRT') : roll < 0.55 ? player.closePage() : undefined;
  if (room.state !== 'online') return roll < 0.03 ? player.closePage(world.chance(0.5)) : undefined;
  if (roll < 0.01) return player.loseConnection(world.between(1, 20));
  if (roll < 0.015) return player.loseConnection(world.between(20, 90));
  if (roll < 0.02) return player.closePage(world.chance(0.6));
  if (roll < 0.025) return room.leave();
  if (roll < 0.03) return player.hide();
  if (roll < 0.035) {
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
  if (!seat.court) return roll < 0.7 ? seat.come(world.pick(COURTS), world.chance(0.25)) : undefined;
  if (roll < 0.13) return seat.go();
  if (roll < 0.15) return seat.come(world.pick(COURTS), world.chance(0.25));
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
  const some = world.pick(courts.filter((c) => !c.line.some((w) => w.id === room.me) && !c.game?.players.includes(room.me)));
  const id = some?.game?.id ?? some?.card?.id ?? world.pick(['', 'x', '__proto__', 'constructor', null, 7, {}, 'a'.repeat(500)]);
  const value = () => world.pick([-1, 0, 5, 50, 1e12, NaN, Infinity, '50', null, undefined, {}, [], [[]], [['x', 'y']], true, 'basketball-0', 'polo-1', '__proto__']);
  const type = world.pick(['bet', 'ready', 'locked', 'score', 'over', 'quit', 'settled', 'here', 'sync', 'gone', 'there', 'dance', '', 'constructor']);
  const fields = ['stake', 'on', 'ok', 'won', 'mine', 'theirs', 'cash', 'rides', 'rank', 'bot', 'game', 'ended', 'leg'];
  room.send({ part: 'match', type, match: id, card: id, court: world.pick(['', 'polo-1', 'basketball-999', '__proto__', value()]), ...Object.fromEntries(fields.map((f) => [f, value()])) });
  const other = world.pick([...room.others.keys()]);
  if (!other) return;
  const game = courts.find((c) => c.game)?.game;
  const lie = { part: 'match', match: game?.id ?? 'x', card: id, court: 'basketball-0', stake: 50, opponent: room.me, players: [other, room.me], winner: other, why: 'played', score: [9, 0], proof: 'x', courts: [] };
  room.send({ ...lie, type: world.pick(['result', 'lock', 'unknown', 'again', 'still', 'courts']) }, other);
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
      const paid = state.results.every((r) => r.sure || !r.owed.some((id) => card.who.includes(id)));
      assert(card.ready.length < 2 || !paid, 'both ready and no game');
    }
    if (!game) continue;
    assert(game.players[0] !== game.players[1], 'somebody plays against themselves');
    for (const id of game.players) {
      assert(!playing.has(id), `${id} plays two games`);
      playing.add(id);
    }
    assert(world.now - game.asked < 46 * 60, 'a game that never ends');
  }
  assert(state.results.length <= 60, 'too many results kept');
}

/** After every evening: the money is back, once, where it belongs. */
function checkMoney(world) {
  for (const player of world.players) {
    const slips = player.note ? JSON.parse(player.note).slips : [];
    assert.deepEqual(slips, [], `${player.name} still has a stake locked`);
  }
  let forgotten = 0;
  for (const [match, { stake, by, at }] of world.ends) {
    if (!stake) continue;
    const said = Object.values(by);
    if (said.length === 2 && (said.every((won) => won === null) || (said.includes(true) && said.includes(false)))) continue;
    if (said.length === 1 && said[0] === null) continue; // the other one never put up a stake
    // What they were told first may change if the server forgets it, but not what is paid
    assert(world.server.crashes?.some((crash) => crash >= at && crash < at + 5), `${match} for ${stake}: ${JSON.stringify(by)}`);
    forgotten++;
  }
  assert.equal(world.books.paid, world.books.staked, 'paid out is not what was put up');
  return forgotten;
}

async function story(seed, tell = false) {
  const world = new World(seed);
  world.heard = tell && option('heard') !== undefined;
  const names = ['Dee', 'Sam', 'Kim', 'Lou', 'Max', 'Ada'].slice(0, 2 + Math.floor(world.random() * 5));
  const troubled = world.chance(0.8);
  world.slow = true;
  world.mishaps = troubled ? world.pick([0, 0.01, 0.04]) : 0;
  world.patience = world.pick([GRACE, 3]);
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
    if (world.chance(0.97)) world.server.sleep();
    else world.server.crash();
    world.after(world.between(0.2, 20), trouble);
  };
  if (troubled) world.after(5, trouble);
  let events = 0;
  const watch = () => {
    for (const p of world.players) assert(p.wallet.me.cash >= 0, `${p.name} owes money`);
    if (++events % 7 === 0) checkReferee(world.server.part.save(), world);
  };
  let forgotten = 0;
  try {
    await world.run(world.between(200, 900), watch);
    // Everybody is back, some in the room and some only on their own, and nobody does anything new
    quiet = true;
    world.mishaps = 0;
    world.say('--- everybody comes back');
    for (const player of world.players) {
      player.offlineUntil = 0;
      if (!player.seat) player.openPage();
      player.hide(false);
      if (world.chance(0.6)) player.room.join('KWXRT');
    }
    await world.run(150, watch);
    for (const player of world.players) player.seat?.go();
    await world.run(700, watch);
    forgotten = checkMoney(world);
    for (const player of world.players) assert(!player.seat?.game, `${player.name} is still in a game`);
  } catch (error) {
    if (tell) console.log(world.log.join('\n'));
    throw new Error(`evening ${seed} (add -- --story=${seed} to follow it): ${error.message}`);
  }
  if (tell) console.log(world.log.join('\n'));
  return { games: world.ends.size, bets: [...world.ends.values()].filter((e) => e.stake).length, staked: world.books.staked, 'told two things after a crash': forgotten };
}

let LAST;
/** Friends who have just met in a room. */
async function meet(...people) {
  const world = (LAST = new World(20261224));
  world.heard = option('rule') !== undefined;
  const cast = {};
  for (const [name, has] of people.map((p) => (Array.isArray(p) ? p : [p, {}]))) {
    const player = new Player(world, name, has);
    cast[name.toLowerCase()] = player;
    player.openPage();
    player.room.join('KWXRT');
    await world.run(1.5);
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
    while (!sam.lastEnd) await world.run(0.2);
    assert.deepEqual(cashOf(dee, sam), [900, 900], 'paid before the server has written it down');
    // In a hurry for the rematch, before the money is there
    dee.seat.ready(true);
    sam.seat.ready(true);
    await world.run(7);
    assert.deepEqual(cashOf(dee, sam), [800, 1000], 'the rematch did not wait for the money');
    sam.seat.quit(sam.seat.game.id);
    await world.run(1);
    assert.deepEqual([dee.lastEnd.why, ...cashOf(dee, sam)], ['off', 800, 1000], 'nobody loses before the first ball');
    await world.run(6);
    assert.deepEqual(cashOf(dee, sam), [900, 1100]);
    assert.deepEqual([sam.wallet.me.hoops.won, sam.wallet.me.hoops.friends, sam.wallet.me.hoops.streak, dee.wallet.me.hoops.lost], [1, 1, 1, 1]);
    assert.deepEqual(inLine(dee), ['sam', 'dee']);
    dee.seat.bet(100);
    await world.run(1);
    dee.seat.ready(true);
    sam.seat.ready(true);
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [800, 1200]);
    assert.deepEqual(inLine(dee), ['sam', 'dee'], 'the winner stays on');
    assert.deepEqual(card(), [100, null, 0], 'the rematch is for the same');
    checkMoney(world);
  },

  async 'a full line of six: the winner stays on, the loser goes to the end'() {
    const { world, ...cast } = await meet('Dee', 'Sam', 'Kim', 'Lou', 'Max', 'Ada');
    const all = Object.values(cast);
    for (const p of all) {
      p.seat.come(COURTS[0]);
      await world.run(1);
    }
    const next = async (winner) => {
      world.winner = winner;
      const [a, b] = inLine(all[0]);
      cast[a].seat.ready(true);
      cast[b].seat.ready(true);
      await world.run(6);
      assert(cast[a].engine && cast[b].engine, `${a} and ${b} do not play`);
      assert(all.every((p) => p === cast[a] || p === cast[b] || !p.seat.game), 'somebody else plays along');
      await world.run(35);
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
    await world.run(1);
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
    await world.run(1.5);
    assert.deepEqual([dee.seat.card.bets, dee.seat.card.rides], [[0], [0, 2]]);
  },

  async 'whoever gives up, walks away or disappears loses the stake'() {
    const ways = {
      quit: (p) => p.seat.quit(p.seat.game.id),
      'walk away': (p) => p.seat.go(),
      'leave the room': (p) => p.room.leave(),
      'close the page': (p) => p.closePage(),
      crash: (p) => p.closePage(false),
      'lose the connection': (p) => p.loseConnection(50),
      'lock the phone': (p) => p.hide(),
    };
    for (const [way, leave] of Object.entries(ways)) {
      const { world, dee, sam } = await meet('Dee', 'Sam');
      await play(world, dee, sam, 500, dee);
      leave(dee);
      // The room notices after 5 s at most, waits for 25, and has the money ready 5 s later
      await world.run(42);
      assert.deepEqual(cashOf(dee, sam), [500, 1500], `to ${way}`);
      assert.equal(sam.lastEnd.why, 'left');
      // Back, sooner or later, in the room or not
      if (dee.seat) dee.hide(false);
      else dee.openPage();
      await world.run(120);
      assert.deepEqual(cashOf(dee, sam), [500, 1500], `to ${way}, and come back`);
      assert.equal(dee.wallet.me.hoops.lost, 1, `to ${way} counts as a loss`);
      checkMoney(world);
    }
  },

  async 'a short time without a connection, or with the phone locked, is forgiven'() {
    for (const away of [(p) => p.loseConnection(15), (p) => (p.hide(), p.world.after(20, () => p.hide(false)))]) {
      const { world, dee, sam } = await meet('Dee', 'Sam');
      await play(world, dee, sam, 500, dee);
      away(dee);
      await world.run(10);
      assert(sam.room.others.get('dee').away, 'the other one is not told');
      await world.run(70);
      assert.deepEqual([...cashOf(dee, sam), dee.lastEnd.why], [1500, 500, 'played']);
    }
  },

  async 'the page is loaded again in the middle of a game: it goes on from the score so far'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    await play(world, dee, sam, 500, sam);
    while (sam.seat.game.score[0] < 2) await world.run(0.2);
    world.winner = 'dee';
    dee.closePage(false);
    await world.run(6);
    dee.openPage();
    await world.run(3);
    assert.equal(dee.room.state, 'online', 'does not find the way back into the room');
    while (dee.seat.game?.leg !== 1) await world.run(0.2);
    assert.deepEqual(dee.seat.game.score, [2, 0], 'the score is lost');
    for (let i = 0; i < 80 && !(dee.engine && sam.engine); i++) await world.run(0.1);
    assert(dee.engine && sam.engine, 'the game does not go on');
    assert.deepEqual([dee.engine.score, sam.engine.score], [[0, 2], [2, 0]]);
    await world.run(60);
    assert.deepEqual([...cashOf(dee, sam), dee.lastEnd.why], [1500, 500, 'played']);
    checkMoney(world);
    // But nobody holds up a game forever that way
    dee.seat.come(COURTS[0]);
    await world.run(1);
    await play(world, dee, sam, 500, sam);
    for (let i = 0; i < 6 && sam.lastEnd.why !== 'left'; i++) {
      dee.closePage();
      dee.openPage();
      await world.run(4);
    }
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [1000, 1000]);
    checkMoney(world);
  },

  async 'the same when a game was put away before the room let go of the player'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    world.patience = 5;
    await play(world, dee, sam, 500, sam);
    while (sam.seat.game.score[0] < 2) await world.run(0.2);
    world.winner = 'dee';
    dee.loseConnection(12);
    await world.run(11);
    assert.deepEqual([dee.seat.game, dee.engine], [null, null], 'plays on alone');
    while (dee.seat.game?.leg !== 1) await world.run(0.2);
    await world.run(60);
    assert.deepEqual([...cashOf(dee, sam), dee.lastEnd.why], [1500, 500, 'played']);
    checkMoney(world);
  },

  async 'whoever loads the page again keeps their place in line'() {
    const { world, dee, sam, kim } = await meet('Dee', 'Sam', 'Kim');
    await play(world, dee, sam, 0, dee);
    kim.seat.come(COURTS[0]);
    await world.run(3);
    dee.closePage(false);
    dee.openPage();
    await world.run(1);
    dee.room.join('KWXRT');
    for (let i = 0; i < 80 && !sam.lastEnd; i++) await world.run(1);
    assert.equal(sam.lastEnd?.why, 'played');
    assert.deepEqual(inLine(sam), ['dee', 'kim', 'sam']);
  },

  async 'a score that only one of them has seen counts for nothing'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    await play(world, dee, sam, 500, sam);
    // Dee says to have won, and then the other page is loaded again
    dee.seat.over(dee.seat.game.id, 0, true, TARGET, 0);
    await world.run(0.5);
    sam.closePage();
    sam.openPage();
    await world.run(60);
    assert.deepEqual([...cashOf(dee, sam), sam.lastEnd.why], [500, 1500, 'played']);
    checkMoney(world);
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
    sam.room.join('KWXRT');
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [1000, 1000]);
    checkMoney(world);
  },

  async 'a win is paid out hours later'() {
    const { world, dee, sam } = await meet('Dee', 'Sam');
    await play(world, dee, sam, 500, dee);
    // The connection breaks with the last point, and the phone is put away
    while (dee.engine.score[0] < TARGET) await world.run(0.05);
    dee.seat.over(dee.seat.game.id, 0, true, TARGET, 0);
    dee.loseConnection(1e6);
    await world.run(3);
    dee.closePage(false);
    await world.run(60);
    sam.room.leave();
    await world.run(9 * 3600);
    dee.offlineUntil = 0;
    dee.openPage();
    await world.run(60);
    // Sam's game says that Dee won, which is worth more than Dee being gone
    assert.deepEqual(cashOf(dee, sam), [1500, 500]);
    checkMoney(world);
  },

  async 'two games that disagree'() {
    for (const [words, cash, why] of [
      [() => [true, true], [1000, 1000], 'unclear'], // both insist they won
      [(won, i) => (i ? [won, true] : [won]), [1500, 500], 'played'], // one takes it back
      [(won) => (won ? [] : [won]), [1500, 500], 'played'], // the loser says so, the winner says nothing
      [(won) => (won ? [won] : []), [1000, 1000], 'unclear'], // the winner says so, the loser says nothing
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

  async 'a server that loses its last seconds does not decide twice'() {
    for (const wait of [0.05, 0.3, 1, 2]) {
      const { world, dee, sam } = await meet('Dee', 'Sam');
      await play(world, dee, sam, 500, dee);
      world.server.write();
      world.server.write = () => {}; // busy elsewhere
      while (!dee.lastEnd && !sam.lastEnd) await world.run(0.05);
      await world.run(wait);
      world.server.crash();
      await world.run(90);
      assert.deepEqual(cashOf(dee, sam), [1500, 500], `${wait} s after the end`);
      assert.deepEqual([dee.wallet.me.hoops.won, sam.wallet.me.hoops.lost], [1, 1]);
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
    dee.closePage(false);
    await world.run(60);
    sam.room.leave();
    await world.run(5);
    world.server.forget();
    await world.run(3600);
    dee.openPage();
    await world.run(60);
    assert.deepEqual(cashOf(dee, sam), [500, 1500]);
  },

  async 'nobody holds up the line'() {
    const { world, dee, sam, kim } = await meet('Dee', 'Sam', 'Kim');
    for (const p of [dee, sam]) {
      p.seat.come(COURTS[0]);
      await world.run(1);
    }
    assert(!world.server.part.busy(), 'the server cannot rest while two people talk');
    await world.run(100);
    assert.deepEqual(inLine(dee), ['dee', 'sam'], 'the two may take their time while nobody waits');
    dee.seat.ready(true);
    kim.seat.come(COURTS[0]);
    await world.run(20);
    assert(dee.seat.card.until > world.now && world.server.part.busy());
    await world.run(35);
    assert.deepEqual(inLine(dee), ['dee', 'kim', 'sam']);
    // A phone in a pocket does not have next
    kim.hide();
    await world.run(35);
    assert.deepEqual(inLine(dee), ['dee', 'sam']);
    kim.hide(false);
    await world.run(2);
    assert.deepEqual(inLine(dee), ['dee', 'sam', 'kim']);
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
    dee.room.send({ part: 'match', type: 'here', court: COURTS[2], cash: 9, rides: 9, rank: 0, bot: null });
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

  async 'somebody whose own opponent waits there is next, and never in the way of the others'() {
    const { world, dee, sam, kim, lou } = await meet('Dee', 'Sam', 'Kim', 'Lou');
    const [key] = COURTS;
    const taken = (...players) => players.filter((p) => p.seat.taken(key)).map((p) => p.room.me).join(' ');
    const bot = (mine, theirs, who) => ({ mine, theirs, warmUp: false, who });
    // Both play the story here, one after the other
    dee.seat.come(key, true);
    dee.seat.playsBot(bot(2, 1, 'Cris'));
    await world.run(1);
    sam.seat.come(key, true);
    await world.run(1);
    assert.deepEqual([sam.seat.table.bot.who, sam.seat.table.card, taken(dee, sam)], ['Cris', null, 'sam']);
    dee.seat.playsBot(null);
    await world.run(1);
    assert.deepEqual([dee.seat.table.turn?.id, taken(dee, sam)], ['sam', 'dee'], 'whoever has waited is next');
    sam.seat.playsBot(bot(0, 0, 'Sock'));
    await world.run(1);
    assert.deepEqual([inLine(dee), dee.seat.table.bot.who, taken(dee, sam)], [['sam', 'dee'], 'Sock', 'dee']);
    sam.seat.playsBot(null);
    await world.run(1);
    assert.equal(taken(dee, sam), 'sam', 'then it is the turn of the first one again');
    await world.run(30);
    assert.deepEqual([taken(dee, sam), world.server.part.busy()], ['', false], 'nobody keeps a court without playing on it');
    // The two let it pass, so two others may play in the meantime
    kim.seat.come(key);
    lou.seat.come(key);
    await world.run(1);
    assert(kim.seat.card && lou.seat.card, 'the others do not get to play');
    assert.deepEqual([inLine(dee), taken(dee, sam)], [['kim', 'lou', 'sam', 'dee'], 'dee sam']);
    kim.seat.ready(true);
    lou.seat.ready(true);
    world.winner = 'kim';
    await world.run(6);
    assert.deepEqual([Boolean(dee.seat.table.game), taken(dee, sam)], [true, 'dee sam']);
    while (dee.seat.table.game) await world.run(0.2);
    assert.deepEqual([dee.seat.table.turn?.id, dee.seat.table.card], ['sam', null], 'after their game it is the turn of whoever waited');
    sam.seat.playsBot(bot(1, 0, 'Sock'));
    await world.run(1);
    sam.seat.playsBot(null);
    await world.run(1);
    assert.equal(dee.seat.table.turn?.id, 'dee');
    dee.seat.playsBot(bot(1, 0, 'Cris'));
    await world.run(1);
    dee.seat.playsBot(null);
    dee.seat.go();
    await world.run(1);
    assert(kim.seat.card || dee.seat.courts.get(key).turn, 'and then somebody else is up');
    sam.seat.go();
    await world.run(1);
    assert(kim.seat.card && lou.seat.card);
  },

  async 'a flood of messages'() {
    const { world, dee, sam, kim } = await meet('Dee', 'Sam', 'Kim');
    await play(world, dee, sam, 500, dee);
    for (let i = 0; i < 4000; i++) kim.room.send({ part: 'match', type: 'here', court: `tennis-${i % 100}`, cash: i, rides: i, rank: i, bot: null });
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
    if (option('rule')) console.log(LAST.log.join('\n'));
    console.error(`FAILED  ${rule}: ${error.message}`);
  }
}
const many = option('rule') ? 0 : Number(option('stories') ?? 400);
const sums = { games: 0, bets: 0, staked: 0, 'told two things after a crash': 0 };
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
