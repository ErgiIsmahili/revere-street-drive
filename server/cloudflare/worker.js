// Room server 8341166a30f0
// Made by server/build.mjs. Do not change it here.
// server/worker.ts
import { DurableObject } from "cloudflare:workers";

// src/net/letters.ts
var MOST = 400;
var MOST_SIZE = 2e5;
var Letters = class {
  kept = [];
  size = 0;
  /** The number of the last one sent, and of the last one received. */
  sent = 0;
  got = 0;
  constructor(saved) {
    if (!saved) return;
    this.sent = saved.sent;
    this.got = saved.got;
    for (const [n, text2] of saved.kept) this.keep(n, text2);
  }
  /** Numbers a message and keeps it. `write` makes the text that goes out. */
  put(write) {
    const text2 = write(++this.sent);
    this.keep(this.sent, text2);
    return text2;
  }
  /** Whether message `n` is new here. One that comes a second time is not. */
  take(n) {
    if (!Number.isSafeInteger(n) || n <= this.got) return false;
    this.got = n;
    return true;
  }
  /** The other end has everything up to number `n`. */
  arrived(n) {
    if (typeof n !== "number") return;
    while (this.kept.length && this.kept[0].n <= n) this.size -= this.kept.shift().text.length;
  }
  /** What the other end may not have, to send again. */
  open() {
    return this.kept.map(({ text: text2 }) => text2);
  }
  save() {
    return { sent: this.sent, got: this.got, kept: this.kept.map(({ n, text: text2 }) => [n, text2]) };
  }
  keep(n, text2) {
    this.kept.push({ n, text: text2 });
    this.size += text2.length;
    while (this.kept.length > MOST || this.size > MOST_SIZE) this.size -= this.kept.shift().text.length;
  }
};

// src/net/protocol.ts
var PROTOCOL = 1;
var MAX_PLAYERS = 6;
var EMOTES = [
  { id: "hey", text: "Hey!" },
  { id: "follow", text: "Follow me" },
  { id: "omw", text: "On my way" },
  { id: "hop-in", text: "Hop in" },
  { id: "race", text: "Race?" },
  { id: "next", text: "I got next" },
  { id: "nice", text: "Nice!" },
  { id: "gg", text: "Good game" },
  { id: "haha", text: "Haha" },
  { id: "sorry", text: "My bad" }
];
var CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";
var CODE_LENGTH = 5;
var NAME_LENGTH = 14;
function cleanName(text2) {
  const name = (typeof text2 === "string" ? text2.slice(0, 200) : "").normalize("NFKC").replace(/\s+/g, " ").replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{M}\p{N} ._'-]/gu, "").replace(/(^|[^\p{L}\p{M}])\p{M}+/gu, "$1").replace(/(\p{M}{2})\p{M}+/gu, "$1").replace(/ +/g, " ").trim();
  return [...name].slice(0, NAME_LENGTH).join("").trim() || "Player";
}

// src/net/wire.ts
var CLOSED = {
  left: 1e3,
  /** The page goes away: closed, reloaded, or another page is opened. */
  page: 4e3,
  refused: 4001,
  unreadable: 4002,
  /** The same player joined from another tab or device, which is where they are now. */
  elsewhere: 4003,
  tooMuch: 4004,
  /** Nothing was heard for long. Joining again is fine. */
  silent: 4005
};
var MOST_BYTES = 6e3;

// src/net/hub.ts
var GRACE = 25;
var SEAT = {
  /** Long enough to load the page again. */
  page: 90,
  lost: 150,
  away: 600
};
var DAY = 86400;
var SILENT = 20;
var PACE = 40;
var BURST = 120;
var FLOOD = 200;
var KNOCKS = 3;
var Hub = class {
  /** `now` is the clock everyone in the room follows, in seconds. `saved` is what save() gave before. */
  constructor(now2, parts, saved = null) {
    this.now = now2;
    this.open = saved !== null;
    this.watchedSince = now2();
    const services = {
      now: now2,
      players: () => new Map([...this.members].filter(([, m]) => !m.out).map(([id, m]) => [id, m.card])),
      send: (to, msg) => this.toMember(to, msg),
      sendAll: (msg, except) => {
        for (const [id, m] of this.members) if (id !== except && !m.out) this.toMember(id, msg);
      },
      bank: null
    };
    if (saved) {
      this.emptyAt = saved.emptyAt;
      for (const m of saved.members) this.members.set(m.card.id, { ...m, letters: new Letters(m.letters), line: null, unsure: false, ...this.attention() });
    }
    for (const make of parts) {
      const part = make(services);
      this.parts.set(part.part, part);
      const kept = saved?.parts[part.part];
      if (kept !== void 0) part.restore?.(kept);
    }
  }
  now;
  /** Something changed that save() has to be asked for again. */
  unsaved = false;
  members = /* @__PURE__ */ new Map();
  parts = /* @__PURE__ */ new Map();
  /** The room was made, so it can be joined although nobody is in it. */
  open;
  emptyAt = 0;
  /** When somebody last came who may notice that another has gone silent. */
  watchedSince;
  get size() {
    return this.members.size;
  }
  /** Nobody has been here for a day, so the room can be forgotten. */
  get over() {
    return !this.open || this.members.size === 0 && this.now() - this.emptyAt >= DAY;
  }
  /** Somebody is playing, and something is going on that needs tick() every second. */
  get busy() {
    return [...this.members.values()].some((m) => m.goneAt === null) && [...this.parts.values()].some(waits);
  }
  /** When tick() is needed even if nobody says anything, in seconds. Null when the room is not open. */
  get due() {
    if (!this.open) return null;
    if (!this.members.size) return this.emptyAt + DAY;
    let due = Infinity;
    for (const m of this.members.values()) {
      if (m.goneAt !== null && !m.out) due = Math.min(due, m.goneAt + GRACE);
      if (m.until !== null) due = Math.min(due, m.until);
    }
    return due === Infinity ? null : due;
  }
  /** A new connection. `whose` is given for one that stayed open while the room was forgotten. Without `mayOpen` it can only join. */
  connect(line, whose = null, mayOpen = true) {
    let me = whose;
    let knocks = 0;
    const known = me === null ? void 0 : this.members.get(me);
    if (known && !known.line) known.line = line;
    const mine = () => {
      const member = me === null ? void 0 : this.members.get(me);
      return member?.line === line ? member : null;
    };
    return {
      id: () => mine() ? me : null,
      hear: (text2) => {
        const msg = text2.length <= MOST_BYTES ? read(text2) : null;
        if (!msg) return line.close(CLOSED.unreadable, "not understood");
        const member = mine();
        if (member) {
          if (this.keepsPace(member, msg)) this.hear(member, msg);
        } else if (msg.t === "hi" && me === null) me = this.enter(line, msg, mayOpen);
        else if (++knocks > KNOCKS) line.close(CLOSED.tooMuch, "too many messages");
      },
      closed: (code) => {
        const member = mine();
        if (member) this.lose(member, code === CLOSED.page || code === 1001);
      }
    };
  }
  /** Call about once a second while something happens in the room, and when `due` has come. */
  tick() {
    const now2 = this.now();
    for (const [id, m] of [...this.members]) {
      if (!m.line && m.goneAt === null) {
        m.unsure = true;
        this.lose(m, false);
      } else if (this.fellSilent(m, now2)) {
        const { line } = m;
        this.lose(m, false);
        line?.close(CLOSED.silent, "nothing heard");
      }
      if (m.goneAt !== null && !m.out && now2 - m.goneAt > GRACE) this.tellParts(id, m, false);
      if (m.until !== null && now2 > m.until) this.leave(id);
    }
    for (const part of this.parts.values()) {
      if (!waits(part)) continue;
      part.tick();
      this.unsaved = true;
    }
  }
  save() {
    const parts = {};
    for (const [name, part] of this.parts) if (part.save) parts[name] = part.save();
    return {
      members: [...this.members.values()].map(({ key, card, slot, page, away, goneAt, until, out, pose, letters }) => ({
        ...{ key, card, slot, page, away, goneAt, until, out },
        // Those who are playing say again where they are as soon as somebody comes
        pose: goneAt === null ? null : pose,
        letters: letters.save()
      })),
      parts,
      emptyAt: this.emptyAt
    };
  }
  enter(line, hi, mayOpen) {
    const card = readCard(hi.card);
    const refuse = (why) => {
      line.send(JSON.stringify({ t: "no", why, v: PROTOCOL }));
      line.close(CLOSED.refused, why);
      return null;
    };
    if (hi.v !== PROTOCOL || !card || typeof hi.key !== "string" || hi.key.length < 16 || hi.key.length > 64) return refuse("outdated");
    const { id } = card;
    const page = text(hi.page, 32) ?? "";
    let member = this.members.get(id);
    if (member && member.key !== hi.key) return refuse("taken");
    if (!member) {
      if (!this.open && !(hi.make && mayOpen)) return refuse("missing");
      if (this.open && hi.make) return refuse("taken");
      if (this.members.size >= MAX_PLAYERS && !this.freeSeat()) return refuse("full");
    }
    this.open = true;
    this.unsaved = true;
    this.watchedSince = this.now();
    const goesOn = member?.page === page && !member.unsure;
    const old = member?.line;
    if (member) {
      member.line = null;
      old?.close(CLOSED.elsewhere, "joined from somewhere else");
      if (goesOn) member.letters.arrived(hi.got);
      else member.letters = new Letters();
      if (member.page !== page && !member.out) this.tellParts(id, member, false);
      if (JSON.stringify(card) !== JSON.stringify(member.card)) this.tellOthers(id, { t: "c", card });
      Object.assign(member, { line, card, page, away: false, goneAt: null, until: null, unsure: false }, this.attention());
      this.tellOthers(id, { t: "z", id, z: false, lost: false });
    } else {
      const slot = this.freeSlot();
      const here = { line, away: false, goneAt: null, until: null, out: true, unsure: false, pose: null, ...this.attention() };
      member = { key: hi.key, card, slot, page, letters: new Letters(), ...here };
      this.members.set(id, member);
      this.tellOthers(id, { t: "j", card, slot });
    }
    const players = [...this.members.values()].filter((m) => m !== member).map((m) => ({ card: m.card, slot: m.slot, z: m.away, lost: !m.line, at: m.pose?.at, p: m.pose?.p }));
    line.send(JSON.stringify({ t: "in", now: this.now(), slot: member.slot, players, got: member.letters.got, fresh: !goesOn }));
    for (const letter of member.letters.open()) line.send(letter);
    if (member.out) this.tellParts(id, member, true);
    return id;
  }
  /** Everything about somebody that starts over when the room hears from them again. */
  attention() {
    return { heardAt: this.now(), allowance: BURST, countedAt: this.now() };
  }
  freeSlot() {
    const taken = new Set([...this.members.values()].map((m) => m.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    return slot;
  }
  /** Somebody wants to come in and the room is full: whoever has been gone the longest makes room. */
  freeSeat() {
    const [longest] = [...this.members].filter(([, m]) => m.out).sort(([, a], [, b]) => a.goneAt - b.goneAt);
    if (longest) this.leave(longest[0]);
    return longest !== void 0;
  }
  hear(member, msg) {
    const { id } = member.card;
    member.heardAt = this.now();
    if ("got" in msg) member.letters.arrived(msg.got);
    switch (msg.t) {
      case "p":
        if (typeof msg.at !== "number" || !Array.isArray(msg.p) || msg.p.length > 24) return;
        member.pose = { at: msg.at, p: msg.p };
        return this.tellOthers(id, { t: "p", id, at: msg.at, p: msg.p });
      case "c": {
        const card = readCard(msg.card);
        if (!card || card.id !== id) return;
        member.card = card;
        this.unsaved = true;
        return this.tellOthers(id, { t: "c", card });
      }
      case "m":
        this.unsaved = true;
        return this.passOn(member, msg);
      case "k":
        if (typeof msg.at !== "number") return;
        return member.line?.send(JSON.stringify({ t: "k", at: msg.at, now: this.now(), got: member.letters.got }));
      case "z":
        return msg.z === true ? this.goAway(member) : this.comeBack(member);
      case "bye":
        return this.leave(id, CLOSED.left);
    }
  }
  /** A letter for the referee or for another player. */
  passOn(member, { n, m, to }) {
    const { id } = member.card;
    if (n !== void 0 && !member.letters.take(n)) return;
    if (member.letters.got % 8 === 0) member.line?.send(JSON.stringify({ t: "got", got: member.letters.got }));
    if (typeof m?.part !== "string" || typeof m.type !== "string") return;
    if (to === void 0) this.parts.get(m.part)?.hear(id, m);
    else if (to !== id) this.toMember(to, m, id);
  }
  goAway(m) {
    m.away = true;
    m.goneAt ??= this.now();
    m.until = this.now() + SEAT.away;
    this.tellGone(m);
  }
  comeBack(m) {
    Object.assign(m, { away: false, goneAt: null, until: null });
    this.watchedSince = this.now();
    this.tellGone(m);
    if (m.out) this.tellParts(m.card.id, m, true);
  }
  lose(m, page) {
    m.line = null;
    m.goneAt ??= this.now();
    if (page) m.until = this.now() + SEAT.page;
    else m.until ??= this.now() + SEAT.lost;
    this.tellGone(m);
  }
  tellGone(m) {
    const { id } = m.card;
    this.unsaved = true;
    this.tellOthers(id, { t: "z", id, z: m.away, lost: !m.line });
  }
  leave(id, why = CLOSED.silent) {
    const m = this.members.get(id);
    if (!m) return;
    if (!m.out) this.tellParts(id, m, false);
    this.members.delete(id);
    this.tellOthers(id, { t: "l", id });
    m.line?.close(why, "left");
    if (!this.members.size) this.emptyAt = this.now();
    this.unsaved = true;
  }
  tellParts(id, m, here) {
    m.out = !here;
    for (const part of this.parts.values()) (here ? part.joined : part.left)?.call(part, id);
  }
  /** A phone that lost its battery or drove into a tunnel does not say goodbye. Others only notice if they are there. */
  fellSilent(m, now2) {
    if (!m.line || m.away || now2 - Math.max(m.heardAt, this.watchedSince) < SILENT) return false;
    return [...this.members.values()].some((other) => other !== m && other.goneAt === null && now2 - other.heardAt < SILENT / 2);
  }
  /** Whoever is away or gone gets everything about the others again when they are back. */
  tellOthers(id, msg) {
    const text2 = JSON.stringify(msg);
    for (const [other, m] of this.members) if (other !== id && !(msg.t === "p" && m.away)) m.line?.send(text2);
  }
  /** Letters wait for somebody who has lost the connection. */
  toMember(to, m, id) {
    const member = this.members.get(to);
    if (!member) return;
    const text2 = member.letters.put((n) => JSON.stringify({ t: "m", n, m, id }));
    member.line?.send(text2);
    this.unsaved = true;
  }
  /**
   * Whether to listen to one more message. Of too many poses, some can go. Anything else is heard or ends the
   * connection: the game says again what was not, and a letter that went missing without a word never would be.
   */
  keepsPace(member, { t }) {
    const now2 = this.now();
    member.allowance = Math.min(BURST, member.allowance + (now2 - member.countedAt) * PACE) - 1;
    member.countedAt = now2;
    if (member.allowance >= -FLOOD) return t !== "p" || member.allowance >= 0;
    const { line } = member;
    this.lose(member, false);
    line?.close(CLOSED.tooMuch, "too many messages");
    return false;
  }
};
var waits = (part) => part.tick !== void 0 && (part.busy?.() ?? true);
function read(text2) {
  try {
    const msg = JSON.parse(text2);
    return msg && typeof msg === "object" && typeof msg.t === "string" ? msg : null;
  } catch {
    return null;
  }
}
var text = (v, most) => typeof v === "string" && v.length > 0 && v.length <= most ? v : null;
var word = (v) => typeof v === "string" && /^[a-z]\w{0,31}$/i.test(v) && !(v in {}) ? v : null;
var count = (v) => typeof v === "number" && v >= 0 && v < 1e7 ? Math.floor(v) : 0;
function readCard(from) {
  const c = from;
  const id = text(c?.id, 32);
  const person = word(c?.look?.person);
  const car = word(c?.vehicle?.car);
  if (!id || !/^[a-z0-9]+$/.test(id) || !person || !car) return null;
  const shirt = text(c?.look?.shirt, 9);
  const street = word(c?.vehicle?.street);
  const paint = c?.vehicle?.paint;
  return {
    id,
    name: cleanName(c?.name),
    look: shirt ? { person, shirt } : { person },
    vehicle: { car, paint: typeof paint === "number" && paint >= 0 && paint <= 16777215 ? Math.floor(paint) : null, ...street && { street } },
    park: { won: count(c?.park?.won), streak: count(c?.park?.streak) }
  };
}

// src/net/emotes.ts
var BURST2 = 3;
var EVERY = 2.5;
var EmotePace = class {
  constructor(every = EVERY) {
    this.every = every;
  }
  every;
  left = BURST2;
  countedAt = 0;
  /** Uses one up, or says false when there is none left. `now` is in seconds. */
  take(now2) {
    this.left = Math.min(BURST2, this.left + Math.max(0, now2 - this.countedAt) / this.every);
    this.countedAt = now2;
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
};
var emoteRelay = (room) => {
  const paces = /* @__PURE__ */ new Map();
  return {
    part: "emote",
    left: (id) => void paces.delete(id),
    hear: (from, { type, id }) => {
      if (type !== "say" || !EMOTES.some((e) => e.id === id)) return;
      const pace = paces.get(from) ?? new EmotePace(EVERY * 0.6);
      paces.set(from, pace);
      if (pace.take(room.now())) room.sendAll({ part: "emote", type: "say", id, by: from }, from);
    }
  };
};

// src/data/money.ts
var MONEY = {
  /** For finishing the tutorial, and for skipping it. */
  tutorial: 1e3,
  tutorialSkipped: 250,
  ride: {
    /** For getting in, then for each kilometer of the shortest way there. Times the vehicle's `fare`. */
    start: 40,
    perKm: 120,
    /** The most a happy passenger adds, as a share of the fare. Only for players who drive themselves. */
    tip: 0.3
  },
  /** For beating the bot. Less than rides pay in the same time, so that nobody has to farm it. */
  bot: { basketball: 150, tennis: 150 },
  /** What players can put on a game against each other. The winner takes both. */
  bets: [0, 50, 100, 250, 500, 1e3, 2500, 5e3, 1e4],
  /** Rides to finish before betting opens, so that nobody replays the tutorial for cash to lose to a friend. */
  ridesBeforeBets: 3,
  /** A new color. The vehicle's own color is free. */
  paint: 250
};

// src/data/parkRules.ts
var PARK_RULES = {
  basketball: { target: 11, by: 1, words: "First to 11" },
  tennis: { target: 7, by: 2, words: "Tiebreak to 7" }
};
function winnerWith(sport, [a, b], target = PARK_RULES[sport].target) {
  const { by } = PARK_RULES[sport];
  if (Math.max(a, b) < target || Math.abs(a - b) < by) return null;
  return a > b ? 0 : 1;
}

// src/net/matches.ts
var WRITTEN = 5;
var SOON = 2.5;
var LOCK_TIME = 10;
var SURELY = GRACE + 5;
var SECOND_WORD = 5;
var TURN = 45;
var LONGEST = 45 * 60;
var MOST_PAUSES = 3;
var KEEP = 24 * 3600;
var KEEP_SETTLED = 600;
var MOST_RESULTS = 60;
var MOST_OPEN = 40;
var MOST_OPEN_EACH = 3;
var MOST_POINTS = 99;
var VERSION = 1;
var COURT = /^(basketball|tennis)-\d{1,2}$/;
var sportOf = (court) => court.startsWith("tennis") ? "tennis" : "basketball";
var whole = (v, most) => typeof v === "number" && v >= 0 ? Math.min(most, Math.floor(v)) : 0;
var word2 = (v) => typeof v === "string" && v.length <= 40 ? v : "";
var random = () => Math.floor(Math.random() * 36 ** 8).toString(36);
function botScore(v) {
  const b = v;
  if (!b || typeof b !== "object") return null;
  return { mine: whole(b.mine, MOST_POINTS), theirs: whole(b.theirs, MOST_POINTS), warmUp: b.warmUp === true };
}
var MatchReferee = class {
  constructor(room) {
    this.room = room;
  }
  room;
  part = "match";
  courts = {};
  results = [];
  /** The news as last sent. */
  told = "";
  /** Something here has a deadline. Somebody waiting alone has none. */
  busy() {
    return this.results.some((r) => !r.sure) || Object.values(this.courts).some(({ game, card }) => game !== null || Boolean(card?.until));
  }
  save() {
    const { courts, results } = this;
    return results.length || Object.keys(courts).length ? { v: VERSION, courts, results } : null;
  }
  restore(state) {
    const saved = state;
    if (saved?.v !== VERSION) return;
    this.courts = saved.courts;
    this.results = saved.results;
  }
  /** Gone for long, or loading the page again. In that case joined() follows at once, before anybody can answer. */
  left(id) {
    this.decide();
    this.takeOut(id, "left");
    this.tellAll();
  }
  /** Back in the room, maybe with a page that knows nothing of the game it was in. */
  joined(id) {
    this.decide();
    const { game } = this.gameWith(id) ?? {};
    const i = game?.players.indexOf(id) ?? -1;
    if (game?.out[i] === "left" && game.pauses < MOST_PAUSES) {
      game.out[i] = null;
      this.holdUp(game, id);
    }
    this.tellAll();
  }
  hear(from, msg) {
    this.decide();
    const match = word2(msg.match);
    switch (msg.type) {
      case "sync":
        this.sync(from, msg);
        break;
      case "here":
        this.here(from, msg);
        break;
      case "gone":
        this.takeOut(from, "quit");
        break;
      case "bet":
        this.bet(from, msg);
        break;
      case "ready":
        this.ready(from, msg);
        break;
      case "locked":
        this.locked(from, match, msg.ok === true);
        break;
      case "score":
        this.score(from, match, msg);
        break;
      case "over":
        this.over(from, match, msg);
        break;
      case "there":
        this.there(from, match);
        break;
      case "quit":
        this.quit(from, match);
        break;
      case "settled":
        this.settled(from, match);
        break;
    }
    this.callOff(from);
    this.tellAll();
  }
  tick() {
    this.decide();
    this.tellAll();
  }
  // What players say
  sync(from, msg) {
    for (const pair of Array.isArray(msg.ended) ? msg.ended.slice(0, 5) : []) {
      if (Array.isArray(pair)) this.remember(word2(pair[0]), word2(pair[1]));
    }
    this.send(from, { type: "courts", courts: this.news() });
    const { key, game: playing } = this.gameWith(from) ?? {};
    const claimed = word2(msg.game);
    if (claimed && claimed !== playing?.id) this.tellEnd(from, claimed);
    if (key && playing?.at === null) {
      if (!playing.locked.includes(from)) this.askForStake(from, playing);
    } else if (key && playing && claimed !== playing.id && !playing.pause && !playing.out[playing.players.indexOf(from)]) {
      if (playing.pauses < MOST_PAUSES) this.holdUp(playing, from);
      else this.giveUp(key, from, "quit");
    }
    for (const result of this.results) if (result.owed.includes(from) && result.match !== claimed) this.sendResult(from, result);
  }
  here(from, msg) {
    const key = word2(msg.court);
    if (!COURT.test(key)) return;
    let mine = this.courts[key]?.line.find((w) => w.id === from);
    if (!mine) {
      if (this.gameWith(from)) return;
      this.takeOut(from, "quit");
      mine = { id: from, rank: 0, cash: 0, rides: 0, bot: null };
      (this.courts[key] ??= { line: [], card: null, game: null }).line.push(mine);
    }
    Object.assign(mine, { rank: whole(msg.rank, 20), cash: whole(msg.cash, 1e9), rides: whole(msg.rides, 1e9), bot: botScore(msg.bot) });
    this.arrange(key);
  }
  bet(from, msg) {
    const court = this.courtOfCard(word2(msg.card), from);
    if (!court) return;
    const [a, b] = court.line;
    const stake = this.betsFor(a, b).find((amount) => amount === msg.stake);
    if (stake !== void 0 && stake !== court.card.stake) Object.assign(court.card, { stake, by: from, ready: [] });
  }
  ready(from, msg) {
    const court = this.courtOfCard(word2(msg.card), from);
    const card = court?.card;
    if (!court || !card || msg.stake !== card.stake) return;
    card.ready = card.ready.filter((id) => id !== from);
    if (msg.on === true) card.ready.push(from);
    this.begin(court, card);
  }
  locked(from, match, ok) {
    const found = this.gameById(match);
    if (!found) return this.tellEnd(from, match);
    const { key, court, game } = found;
    if (!game.players.includes(from) || game.at !== null) return;
    if (!ok) return this.finish(key, null, "off");
    if (game.locked.includes(from)) return;
    game.locked.push(from);
    const mine = court.line.find((w) => w.id === from);
    if (mine) mine.cash = Math.max(0, mine.cash - game.stake);
    if (game.locked.length === 2) game.at = this.room.now() + SOON;
  }
  score(from, match, msg) {
    const { game } = this.gameById(match) ?? {};
    const i = game?.players.indexOf(from) ?? -1;
    if (!game || i < 0 || game.at === null || msg.leg !== game.leg) return;
    const points = [whole(msg.mine, MOST_POINTS), whole(msg.theirs, MOST_POINTS)];
    game.told[i] = i === 0 ? points : [points[1], points[0]];
    const [a, b] = game.told;
    game.score = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  }
  over(from, match, msg) {
    const found = this.gameById(match);
    if (!found) return this.tellEnd(from, match);
    const { key, game } = found;
    const i = game.players.indexOf(from);
    if (i < 0 || game.at === null || msg.leg !== game.leg || typeof msg.won !== "boolean") return;
    this.score(from, match, msg);
    if (game.said[1 - i] === null) game.saidAt = this.room.now();
    game.said[i] = msg.won;
    const [a, b] = game.said;
    if (a === null || b === null) return;
    if (a !== b) return this.finish(key, a ? 0 : 1, "played");
    if (game.again) return this.finish(key, null, "unclear");
    this.askWhoWon(game);
  }
  /** Whoever the game was held up for is ready to go on. */
  there(from, match) {
    const { key, game } = this.gameById(match) ?? {};
    if (!key || !game?.players.includes(from)) return this.tellEnd(from, match);
    if (game.pause?.id !== from) return;
    const winner = winnerWith(sportOf(key), game.score) ?? admitted(game);
    if (winner !== null) return this.finish(key, winner, "played");
    const { score, leg } = game;
    Object.assign(game, { pause: null, leg: leg + 1, at: this.room.now() + SOON, told: [score, score], said: [null, null], again: false });
  }
  quit(from, match) {
    const found = this.gameById(match);
    if (found?.game.players.includes(from)) this.giveUp(found.key, from, "quit");
    else this.tellEnd(from, match);
  }
  settled(from, match) {
    const result = this.results.find((r) => r.match === match);
    if (!result?.sure || !result.owed.includes(from)) return;
    result.owed = result.owed.filter((id) => id !== from);
    result.at = this.room.now();
  }
  /** The server has lost its last few seconds, but a player still knows what it said then. */
  remember(match, proof) {
    const found = this.gameById(match);
    const what = found?.game.proofs.indexOf(proof) ?? -1;
    if (!found || what < 0) return;
    if (what === 2) this.finish(found.key, null, "unclear");
    else this.finish(found.key, what, "played");
  }
  // The line and the card
  /** Off every court, and out of a game if there is one. */
  takeOut(id, how) {
    for (const [key, court] of Object.entries(this.courts)) {
      if (court.game?.players.includes(id)) this.giveUp(key, id, how);
      if (!court.game?.players.includes(id)) court.line = court.line.filter((w) => w.id !== id);
      this.arrange(key);
    }
  }
  /** Puts up a card for the first two in line, or takes it down. `last` is the game they have just played. */
  arrange(key, last) {
    const court = this.courts[key];
    if (!court) return;
    if (!court.line.length && !court.game) {
      delete this.courts[key];
      return;
    }
    const [a, b] = court.line;
    if (court.game || !b || a.bot && !a.bot.warmUp) {
      court.card = null;
      return;
    }
    const bets = this.betsFor(a, b);
    if (court.card?.who[0] !== a.id || court.card.who[1] !== b.id) {
      const rematch = last?.players.includes(a.id) && last.players.includes(b.id) && bets.includes(last.stake);
      court.card = { id: this.newId(), who: [a.id, b.id], stake: rematch ? last.stake : 0, by: null, ready: [], until: null };
    }
    const { card } = court;
    if (!bets.includes(card.stake)) Object.assign(card, { stake: 0, by: null, ready: [] });
    if (court.line.length < 3) card.until = null;
    else card.until ??= this.room.now() + TURN;
  }
  /** The amounts both can put up. Always at least 0. */
  betsFor(a, b) {
    const open = this.results.filter((r) => r.stake && r.owed.length);
    const owes = (id) => open.filter((r) => r.owed.includes(id)).length >= MOST_OPEN_EACH;
    const allowed = [a, b].every((w) => w.rides >= MONEY.ridesBeforeBets && !owes(w.id)) && open.length < MOST_OPEN;
    return MONEY.bets.filter((amount) => amount === 0 || allowed && amount <= Math.min(a.cash, b.cash));
  }
  // A game
  /** Starts the game once both are ready and have the money from their last one. */
  begin(court, { id: card, who, stake, ready }) {
    if (ready.length < 2 || this.results.some((r) => !r.sure && r.owed.some((id) => who.includes(id)))) return;
    const players = [who[1], who[0]];
    court.card = null;
    court.game = {
      id: this.newId(),
      card,
      players,
      stake,
      asked: this.room.now(),
      locked: [],
      at: null,
      score: [0, 0],
      leg: 0,
      pause: null,
      said: [null, null],
      saidAt: 0,
      again: false,
      told: [[0, 0], [0, 0]],
      out: [null, null],
      pauses: 0,
      proofs: [random(), random(), random()]
    };
    for (const id of players) this.askForStake(id, court.game);
  }
  askForStake(id, { id: match, card, stake, players }) {
    const { key: court } = this.gameById(match);
    this.send(id, { type: "lock", match, card, court, stake, opponent: players[players[0] === id ? 1 : 0] });
  }
  /** The game waits for somebody whose page has to start it over from the score so far. */
  holdUp(game, id) {
    game.pauses++;
    game.pause = { id, until: this.room.now() + SURELY };
    this.send(id, { type: "still", match: game.id, leg: game.leg });
  }
  askWhoWon(game) {
    Object.assign(game, { again: true, said: [null, null], saidAt: this.room.now() });
    for (const id of game.players) this.send(id, { type: "again", match: game.id });
  }
  giveUp(key, id, how) {
    const { game } = this.courts[key];
    if (!game) return;
    if (game.at === null || game.leg === 0 && this.room.now() < game.at) return this.finish(key, null, "off");
    const i = game.players.indexOf(id);
    if (game.out[i] !== "quit") game.out[i] = how;
    if (game.pause?.id === id) game.pause = null;
    if (game.out[1 - i]) this.finish(key, admitted(game), "left");
    else this.send(game.players[1 - i], { type: "still", match: game.id, leg: null });
  }
  /** Somebody has said something, so if the other one is out of their game, they have won it. */
  callOff(there) {
    const { key, game } = this.gameWith(there) ?? {};
    if (!key || !game) return;
    const i = game.players.indexOf(there);
    if (game.out[1 - i] && !game.out[i]) this.finish(key, admitted(game) ?? i, "left");
  }
  finish(key, winner, why) {
    const court = this.courts[key];
    const game = court.game;
    const { id: match, players, stake, score, locked, proofs, out } = game;
    court.game = null;
    court.line = court.line.filter((w) => !out[players.indexOf(w.id)]);
    const result = {
      match,
      court: key,
      players,
      stake,
      winner: winner === null ? null : players[winner],
      why,
      score,
      proof: proofs[winner ?? 2],
      sure: stake === 0,
      at: this.room.now(),
      owed: [...players]
    };
    this.keep(result);
    for (const w of court.line) {
      if (!locked.includes(w.id)) continue;
      if (winner === null) w.cash += stake;
      else if (w.id === result.winner) w.cash += 2 * stake;
    }
    if (winner !== null) {
      const place = (w) => w.id === result.winner ? -1 : players.includes(w.id) ? 1 : 0;
      court.line.sort((a, b) => place(a) - place(b));
    }
    this.arrange(key, winner === null ? void 0 : game);
    if (winner === null) for (const id of players) this.sendResult(id, result);
    else this.room.sendAll({ part: this.part, type: "result", ...resultNews(result) });
  }
  keep(result) {
    this.results.push(result);
    if (this.results.length <= MOST_RESULTS) return;
    const spare = this.results.findIndex((r) => !r.stake || !r.owed.length);
    if (spare >= 0) this.results.splice(spare, 1);
  }
  // Time
  /** Everything that is overdue. */
  decide() {
    const now2 = this.room.now();
    for (const result of this.results) {
      if (result.sure || now2 - result.at < WRITTEN) continue;
      result.sure = true;
      for (const id of result.owed) this.sendResult(id, result);
    }
    for (const [key, court] of Object.entries(this.courts)) {
      if (court.game) this.checkGame(key, court.game, now2);
      else if (court.card?.ready.length === 2) this.begin(court, court.card);
      else if (court.card?.until && now2 > court.card.until) {
        const { ready, who } = court.card;
        const slow = ready.includes(who[1]) ? who[0] : who[1];
        court.line.push(...court.line.splice(court.line.findIndex((w) => w.id === slow), 1));
        this.arrange(key);
      }
    }
    this.results = this.results.filter((r) => now2 - r.at < (r.stake && r.owed.length ? KEEP : KEEP_SETTLED));
  }
  checkGame(key, game, now2) {
    if (game.at === null) {
      if (now2 - game.asked > LOCK_TIME) this.finish(key, null, "off");
      return;
    }
    if (now2 - game.at > LONGEST) return this.finish(key, null, "unclear");
    if (game.pause && now2 > game.pause.until) return this.giveUp(key, game.pause.id, "left");
    const [a, b] = game.said;
    if (a === null === (b === null)) return;
    const quiet = a === null ? 0 : 1;
    const waited = now2 - game.saidAt;
    if (waited > SURELY) {
      const winner = admitted(game);
      this.finish(key, winner, winner === null ? "unclear" : "played");
    } else if (waited > SECOND_WORD && !game.again) {
      game.again = true;
      this.send(game.players[quiet], { type: "again", match: game.id });
    }
  }
  // Telling
  /** How a game ended, for somebody who still thinks it is on. */
  tellEnd(to, match) {
    const result = this.results.find((r) => r.match === match && r.players.includes(to));
    if (result) this.sendResult(to, result);
    else this.send(to, { type: "unknown", match });
  }
  sendResult(to, result) {
    this.send(to, { type: "result", ...resultNews(result) });
  }
  send(to, msg) {
    this.room.send(to, { part: this.part, ...msg });
  }
  tellAll() {
    const courts = this.news();
    const text2 = JSON.stringify(courts);
    if (text2 === this.told) return;
    this.told = text2;
    this.room.sendAll({ part: this.part, type: "courts", courts });
  }
  news() {
    return Object.entries(this.courts).map(([court, { line, card, game }]) => ({
      court,
      line: line.map(({ id, rank }) => ({ id, rank })),
      bot: game ? null : line[0]?.bot ?? null,
      card: card && {
        id: card.id,
        stake: card.stake,
        by: card.by,
        ready: card.ready,
        bets: this.betsFor(line[0], line[1]),
        rides: line.slice(0, 2).map((w) => Math.max(0, MONEY.ridesBeforeBets - w.rides)),
        until: card.until
      },
      game: game && { id: game.id, players: game.players, stake: game.stake, at: game.at, score: game.score, leg: game.leg, pause: game.pause }
    }));
  }
  // Finding
  gameWith(id) {
    for (const [key, { game }] of Object.entries(this.courts)) if (game?.players.includes(id)) return { key, game };
    return null;
  }
  gameById(id) {
    for (const [key, court] of Object.entries(this.courts)) if (court.game && court.game.id === id) return { key, court, game: court.game };
    return null;
  }
  /** The court whose card this is, if the player is on it. */
  courtOfCard(card, player) {
    return Object.values(this.courts).find((c) => c.card?.id === card && c.card.who.includes(player));
  }
  /** Never the same again, also after the server has started over. */
  newId() {
    return `${Math.floor(this.room.now() * 1e3).toString(36)}-${random()}`;
  }
};
function admitted({ said: [a, b] }) {
  if (a === false && b !== false) return 1;
  return b === false && a !== false ? 0 : null;
}
var resultNews = ({ match, court, players, stake, winner, why, score, proof, sure }) => ({ match, court, players, stake, winner, why, score, proof, sure });
var matchReferee = (room) => new MatchReferee(room);

// src/net/sky.ts
var TIMES = ["day", "golden", "night"];
var WEATHERS = ["clear", "mist", "rain"];
function readSky(from) {
  const { time, hour, weather } = from ?? {};
  if (!TIMES.includes(time) || !WEATHERS.includes(weather)) return null;
  return { time, hour: typeof hour === "number" && hour >= 0 && hour < 24 ? hour : null, weather };
}
var skyKeeper = (room) => {
  let sky = null;
  return {
    part: "sky",
    hear: (from, msg) => {
      const wanted = readSky(msg);
      if (!wanted) return;
      if (sky && msg.type === "hello") room.send(from, { part: "sky", type: "now", ...sky });
      else {
        sky = wanted;
        if (msg.type === "pick") room.sendAll({ part: "sky", type: "pick", by: from, ...sky }, from);
      }
    },
    save: () => sky,
    restore: (saved) => {
      sky = readSky(saved);
    }
  };
};

// src/net/parts.ts
var ROOM_PARTS = [matchReferee, skyKeeper, emoteRelay];

// server/frontPage.ts
var VERSION2 = "8341166a30f0";
function frontPage(host) {
  const address = `https://${host.replace(/[^\w.:-]/g, "")}`;
  return new Response(
    `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>02151 \xB7 Rooms</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0d131a; color: #f4f6f8; font: 17px/1.5 -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 26rem; padding: 2rem 1.5rem; }
  h1 { margin: 0 0 .5rem; font-size: 1.5rem; }
  p { margin: 0 0 1.25rem; color: #c3ccd6; }
  .game { margin: 0 0 .25rem; color: #e89b3c; font-size: .9rem; font-weight: 600; }
  code { display: block; padding: .9rem 1rem; border: 1px solid #ffffff47; border-radius: 12px; background: #0006; color: #fff; font-size: 1rem; overflow-wrap: anywhere; user-select: all; -webkit-user-select: all; }
  small { display: block; margin-top: 1.5rem; color: #8a96a3; }
  button { width: 100%; min-height: 48px; margin-top: .75rem; border: 0; border-radius: 12px; background: #e89b3c; color: #11161c; font: inherit; font-weight: 600; }
</style>
<main>
  <p class="game">02151 \xB7 Revere, Massachusetts</p>
  <h1>The room server works</h1>
  <p>This is its address. Send it to whoever works on the game, and friends can play together.</p>
  <code id="address">${address}</code>
  <button id="copy">Copy the address</button>
  <small>Version ${VERSION2}</small>
</main>
<script>
  const button = document.getElementById('copy');
  button.onclick = () => navigator.clipboard.writeText(document.getElementById('address').textContent).then(() => (button.textContent = 'Copied'));
<\/script>
</html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );
}

// server/visits.ts
var MINUTES = 10;
var MOST_VISITS = 300;
var MOST_ROOMS = 20;
var MOST_KNOWN = 5e3;
var visits = /* @__PURE__ */ new Map();
function welcome(address, makes2, now2) {
  let visitor = visits.get(address);
  if (!visitor || now2 - visitor.since > MINUTES * 60) {
    if (visits.size >= MOST_KNOWN) visits.clear();
    visitor = { since: now2, came: 0, made: 0 };
    visits.set(address, visitor);
  }
  visitor.came++;
  if (makes2) visitor.made++;
  return visitor.came <= MOST_VISITS && visitor.made <= MOST_ROOMS;
}

// server/worker.ts
var PAGES = [/^https:\/\/ergiismahili\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
var ROOM = new RegExp(`^/room/([${CODE_LETTERS}]{${CODE_LENGTH}})$`);
var worker_default = {
  async fetch(request, env) {
    const { pathname, host } = new URL(request.url);
    if (pathname === "/") return frontPage(host);
    const code = ROOM.exec(pathname)?.[1];
    if (!code) return new Response("There is nothing here.", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Only for the game.", { status: 426 });
    const page = request.headers.get("Origin") ?? "";
    if (!PAGES.some((known) => known.test(page))) return new Response("Only for the game.", { status: 403 });
    if (!welcome(request.headers.get("CF-Connecting-IP") ?? "", makes(request), now())) return new Response("Too often. Wait a few minutes.", { status: 429 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  }
};
var now = () => Date.now() / 1e3;
var makes = (request) => new URL(request.url).search === "?make";
var WRITE_EVERY = 3;
var SOONEST = 5;
var MOST_STRANGERS = MAX_PLAYERS;
var Room = class extends DurableObject {
  hub = new Hub(now, ROOM_PARTS);
  ears = /* @__PURE__ */ new Map();
  /** What the storage holds, when it was put there, and when the alarm goes off (ms, null for never). */
  written = "";
  writtenAt = 0;
  alarmAt = null;
  tickedAt = 0;
  beat = null;
  constructor(ctx, env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => this.remember());
  }
  /** A visitor. The Worker above has checked where they come from. */
  async fetch(request) {
    const strangers = [...this.ears].filter(([, ear]) => ear.id() === null);
    if (strangers.length >= MOST_STRANGERS) {
      this.ears.delete(strangers[0][0]);
      hangUp(strangers[0][0], CLOSED.tooMuch);
    }
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    this.listen(ours, null, makes(request));
    return new Response(null, { status: 101, webSocket: theirs });
  }
  webSocketMessage(socket, message) {
    const ear = this.ears.get(socket);
    if (!ear) return hangUp(socket, CLOSED.silent);
    const stranger = ear.id() === null;
    ear.hear(typeof message === "string" ? message : "");
    if (stranger && ear.id() !== null) socket.serializeAttachment(ear.id());
    this.after();
  }
  webSocketClose(socket, code) {
    this.ears.get(socket)?.closed(code);
    this.ears.delete(socket);
    hangUp(socket);
    this.after();
  }
  webSocketError(socket) {
    this.webSocketClose(socket, 1006);
  }
  /** Something is due although nobody says anything. */
  async alarm() {
    this.alarmAt = null;
    this.tick();
    if (this.hub.over) {
      this.hub = new Hub(now, ROOM_PARTS);
      this.written = "";
      for (const socket of [...this.ears.keys()]) this.listen(socket, null, false);
      return this.ctx.storage.deleteAll();
    }
    this.write();
    this.plan();
  }
  /** The object may have been forgotten in the middle of a game: who was in the room, and who is still connected. */
  async remember() {
    try {
      this.written = await this.ctx.storage.get("room") ?? "";
      this.alarmAt = await this.ctx.storage.getAlarm();
      if (this.written) this.hub = new Hub(now, ROOM_PARTS, JSON.parse(this.written));
    } catch {
      this.written = "";
    }
    for (const socket of this.ctx.getWebSockets()) this.listen(socket, socket.deserializeAttachment(), false);
    this.tick();
  }
  listen(socket, whose, mayOpen) {
    const line = {
      send: (text2) => {
        try {
          socket.send(text2);
        } catch {
        }
      },
      close: (code) => hangUp(socket, code)
    };
    this.ears.set(socket, this.hub.connect(line, whose, mayOpen));
  }
  /** Whatever was said may have to be written down, or start something that needs the clock. */
  after() {
    if (now() - this.tickedAt >= 1) this.tick();
    if (!this.beat && (this.hub.unsaved || this.hub.busy)) this.beat = setTimeout(() => this.next(), 1e3);
  }
  next() {
    this.beat = null;
    this.tick();
    if (now() - this.writtenAt >= WRITE_EVERY) this.write();
    this.plan();
    this.after();
  }
  tick() {
    this.tickedAt = now();
    this.hub.tick();
  }
  write() {
    if (!this.hub.unsaved) return;
    const text2 = JSON.stringify(this.hub.save());
    this.hub.unsaved = false;
    this.writtenAt = now();
    if (text2 === this.written) return;
    this.written = text2;
    void quietly(() => this.ctx.storage.put("room", text2, { allowUnconfirmed: true }));
  }
  /** Sets the alarm for whatever is due next. One that goes off too early does no harm. */
  plan() {
    const { due } = this.hub;
    if (due === null) return;
    const at = Math.max(due, now() + SOONEST) * 1e3;
    if (this.alarmAt !== null && this.alarmAt <= at && this.alarmAt > Date.now() - 6e4) return;
    this.alarmAt = at;
    void quietly(() => this.ctx.storage.setAlarm(at, { allowUnconfirmed: true }));
  }
};
async function quietly(write) {
  try {
    await write();
  } catch {
  }
}
function hangUp(socket, code = CLOSED.left) {
  try {
    socket.close(code);
  } catch {
  }
}
export {
  Room,
  worker_default as default
};
// The end
