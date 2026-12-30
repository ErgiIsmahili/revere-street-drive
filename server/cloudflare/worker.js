// Room server 6887c91d2221
// Made by server/build.mjs. Do not change it here.
// server/worker.ts
import { DurableObject as DurableObject2 } from "cloudflare:workers";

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
    for (const [n, text4] of saved.kept) this.keep(n, text4);
  }
  /** Numbers a message and keeps it. `write` makes the text that goes out. */
  put(write) {
    const text4 = write(++this.sent);
    this.keep(this.sent, text4);
    return text4;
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
    return this.kept.map(({ text: text4 }) => text4);
  }
  save() {
    return { sent: this.sent, got: this.got, kept: this.kept.map(({ n, text: text4 }) => [n, text4]) };
  }
  keep(n, text4) {
    this.kept.push({ n, text: text4 });
    this.size += text4.length;
    while (this.kept.length > MOST || this.size > MOST_SIZE) this.size -= this.kept.shift().text.length;
  }
};

// src/net/names.ts
var NOBODY = "Driver";
var MOST_DIGITS = 6;
var plain = (words) => words.replace(/[a-z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97)).split(" ");
var ANYWHERE = plain(
  "shpx shx fuvg avttre avttn snttbg sntbg phag ovgpu juber fyhg ergneq uvgyre cbea cravf intvan chffl nffubyr nefrubyr pbpxfhpx oybjwbo unaqwbo genaal encvfg crqbcuvy zbyrfg wrexbss qvyqb phzfubg qvpxurnq fhpxzl xvyylbh xvyyhe juvgrcbjre fvrturvy jrgonpx ornare gbjryurnq fnaqavt obbof gvggvrf ahqrf baylsnaf fancpung"
);
var ALONE = new Set(
  plain(
    "snt sntf xvxr fcvp fcvpx puvax tbbx pbba anmv anmvf encr encrq crqb phz pbpx pbpxf qvpxf gjng jnax jnaxre gvgf ubzb qlxr xlf urvy kkk frk frkl nany nahf nff nefr avt avtf avtn xxx wvmm ubr ubrf gubg ahqr ubeal zvys fanc vafgn"
  )
);
var LOOKS_LIKE = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" };
function nameForAll(name) {
  if (name.replace(/\P{N}/gu, "").length > MOST_DIGITS) return NOBODY;
  const letters = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const read3 = letters.replace(/\d/g, (digit) => LOOKS_LIKE[digit] ?? "");
  const ways = [read3, read3.replace(/(.)\1+/g, "$1$1"), read3.replace(/(.)\1+/g, "$1")];
  const bad = ways.some((way) => {
    const joined = way.replace(/[^a-z]/g, "");
    return ALONE.has(joined) || ANYWHERE.some((word3) => joined.includes(word3)) || way.split(/[^a-z]+/).some((word3) => ALONE.has(word3));
  });
  return bad ? NOBODY : name;
}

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
var CITY = "RVR";
var CITIES = 40;
var cityCode = (n) => CITY + CODE_LETTERS[Math.floor(n / CODE_LETTERS.length)] + CODE_LETTERS[n % CODE_LETTERS.length];
var isCity = (code) => code !== null && code.startsWith(CITY);
var NAME_LENGTH = 14;
function cleanName(text4) {
  const name = (typeof text4 === "string" ? text4.slice(0, 200) : "").normalize("NFKC").replace(/\s+/g, " ").replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{M}\p{N} ._'-]/gu, "").replace(/(^|[^\p{L}\p{M}])\p{M}+/gu, "$1").replace(/(\p{M}{2})\p{M}+/gu, "$1").replace(/ +/g, " ").trim();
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
  constructor(now3, parts, saved = null) {
    this.now = now3;
    this.open = saved !== null;
    this.city = saved?.city === true;
    this.watchedSince = now3();
    const services = {
      now: now3,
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
  /** A room of the open city: always open, and full of people who do not know each other. */
  city;
  /** When somebody last came who may notice that another has gone silent. */
  watchedSince;
  get size() {
    return this.members.size;
  }
  get crowd() {
    const all = [...this.members.values()];
    return { playing: all.filter((m) => m.goneAt === null).length, free: all.length < MAX_PLAYERS || all.some((m) => m.out) };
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
  /** A new connection. `whose` is given for one that stayed open while the room was forgotten. Without `mayOpen` it can only join. `city`: this is a room of the open city. */
  connect(line, whose = null, mayOpen = true, city = false) {
    this.city ||= city;
    let me = whose;
    let knocks = 0;
    const known2 = me === null ? void 0 : this.members.get(me);
    if (known2 && !known2.line) known2.line = line;
    const mine = () => {
      const member = me === null ? void 0 : this.members.get(me);
      return member?.line === line ? member : null;
    };
    return {
      id: () => mine() ? me : null,
      hear: (text4) => {
        const msg = text4.length <= MOST_BYTES ? read(text4) : null;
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
    const now3 = this.now();
    for (const [id, m] of [...this.members]) {
      if (!m.line && m.goneAt === null) {
        m.unsure = true;
        this.lose(m, false);
      } else if (this.fellSilent(m, now3)) {
        const { line } = m;
        this.lose(m, false);
        line?.close(CLOSED.silent, "nothing heard");
      }
      if (m.goneAt !== null && !m.out && now3 - m.goneAt > GRACE) this.tellParts(id, m, false);
      if (m.until !== null && now3 > m.until) this.leave(id);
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
      emptyAt: this.emptyAt,
      ...this.city && { city: true }
    };
  }
  enter(line, hi, mayOpen) {
    const card = this.readCard(hi.card);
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
      if (!this.open && !this.city && !(hi.make && mayOpen)) return refuse("missing");
      if ((this.open || this.city) && hi.make) return refuse("taken");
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
  /** Among friends a name is their own business. In the open city everybody has to read it. */
  readCard(from) {
    const card = readCard(from);
    return card && this.city ? { ...card, name: nameForAll(card.name) } : card;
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
      case "x":
        if (typeof msg.at !== "number" || typeof msg.x?.part !== "string") return;
        return this.tellOthers(id, { t: "x", id, at: msg.at, x: msg.x });
      case "c": {
        const card = this.readCard(msg.card);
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
  fellSilent(m, now3) {
    if (!m.line || m.away || now3 - Math.max(m.heardAt, this.watchedSince) < SILENT) return false;
    return [...this.members.values()].some((other) => other !== m && other.goneAt === null && now3 - other.heardAt < SILENT / 2);
  }
  /** Whoever is away or gone gets everything about the others again when they are back. */
  tellOthers(id, msg) {
    const text4 = JSON.stringify(msg);
    for (const [other, m] of this.members) if (other !== id && !((msg.t === "p" || msg.t === "x") && m.away)) m.line?.send(text4);
  }
  /** Letters wait for somebody who has lost the connection. */
  toMember(to, m, id) {
    const member = this.members.get(to);
    if (!member) return;
    const text4 = member.letters.put((n) => JSON.stringify({ t: "m", n, m, id }));
    member.line?.send(text4);
    this.unsaved = true;
  }
  /**
   * Whether to listen to one more message. Of too many poses, or of what else can be seen, some can go. Anything else is heard or ends the
   * connection: the game says again what was not, and a letter that went missing without a word never would be.
   */
  keepsPace(member, { t }) {
    const now3 = this.now();
    member.allowance = Math.min(BURST, member.allowance + (now3 - member.countedAt) * PACE) - 1;
    member.countedAt = now3;
    if (member.allowance >= -FLOOD) return t !== "p" && t !== "x" || member.allowance >= 0;
    const { line } = member;
    this.lose(member, false);
    line?.close(CLOSED.tooMuch, "too many messages");
    return false;
  }
};
var waits = (part) => part.tick !== void 0 && (part.busy?.() ?? true);
function read(text4) {
  try {
    const msg = JSON.parse(text4);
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
  take(now3) {
    this.left = Math.min(BURST2, this.left + Math.max(0, now3 - this.countedAt) / this.every);
    this.countedAt = now3;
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
  /**
   * For a race against others: for each one who was slower, up to so much, and something for everybody else who got there. And for a
   * medal (raceMedals.ts), once for each on every course.
   */
  race: { each: 75, most: 300, finished: 25, medals: { bronze: 250, silver: 750, gold: 1500 } },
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
var OWN_TURN = 25;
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
var plays = ({ bot }) => bot !== null && !bot.warmUp;
function botScore(v) {
  const b = v;
  if (!b || typeof b !== "object") return null;
  const who = word2(b.who);
  return { mine: whole(b.mine, MOST_POINTS), theirs: whole(b.theirs, MOST_POINTS), warmUp: b.warmUp === true, ...who && { who } };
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
    return this.results.some((r) => !r.sure) || Object.values(this.courts).some(({ game, card, turn }) => game !== null || Boolean(card?.until ?? turn));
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
    const played = plays(mine);
    Object.assign(mine, { rank: whole(msg.rank, 20), cash: whole(msg.cash, 1e9), rides: whole(msg.rides, 1e9), bot: botScore(msg.bot), own: msg.own === true });
    if (played && !plays(mine)) this.hadTurn(this.courts[key], from);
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
  /** Somebody has had their turn with their own opponent. Once everybody has, it starts over. */
  hadTurn({ line }, id) {
    for (const w of line) if (w.id === id) w.had = true;
    if (line.every((w) => !w.own || w.had)) for (const w of line) w.had = w.id === id;
  }
  /**
   * Says who is up: the first two in line, who get a card, or somebody whose own opponent waits there. `last` is the
   * game that the first two have just played.
   */
  arrange(key, last) {
    const court = this.courts[key];
    if (!court) return;
    if (!court.line.length && !court.game) {
      delete this.courts[key];
      return;
    }
    if (!court.game) {
      const place = (w) => plays(w) ? 0 : w.own ? 2 : 1;
      court.line.sort((a2, b2) => place(a2) - place(b2));
    }
    const [a, b] = court.line;
    const taken = court.game !== null || plays(a);
    const next = taken || court.card ? void 0 : court.line.find((w) => w.own && !w.had);
    if (!next || court.line.length < 2) court.turn = null;
    else if (court.turn?.id !== next.id) court.turn = { id: next.id, until: this.room.now() + OWN_TURN };
    if (taken || court.turn || !b || a.own || b.own) {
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
      for (const w of court.line) if (w.own) w.had = false;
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
    const now3 = this.room.now();
    for (const result of this.results) {
      if (result.sure || now3 - result.at < WRITTEN) continue;
      result.sure = true;
      for (const id of result.owed) this.sendResult(id, result);
    }
    for (const [key, court] of Object.entries(this.courts)) {
      if (court.game) this.checkGame(key, court.game, now3);
      else if (court.turn && now3 > court.turn.until) {
        for (const w of court.line) if (w.id === court.turn.id) w.had = true;
        this.arrange(key);
      } else if (court.card?.ready.length === 2) this.begin(court, court.card);
      else if (court.card?.until && now3 > court.card.until) {
        const { ready, who } = court.card;
        const slow = ready.includes(who[1]) ? who[0] : who[1];
        court.line.push(...court.line.splice(court.line.findIndex((w) => w.id === slow), 1));
        this.arrange(key);
      }
    }
    this.results = this.results.filter((r) => now3 - r.at < (r.stake && r.owed.length ? KEEP : KEEP_SETTLED));
  }
  checkGame(key, game, now3) {
    if (game.at === null) {
      if (now3 - game.asked > LOCK_TIME) this.finish(key, null, "off");
      return;
    }
    if (now3 - game.at > LONGEST) return this.finish(key, null, "unclear");
    if (game.pause && now3 > game.pause.until) return this.giveUp(key, game.pause.id, "left");
    const [a, b] = game.said;
    if (a === null === (b === null)) return;
    const quiet = a === null ? 0 : 1;
    const waited = now3 - game.saidAt;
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
    const text4 = JSON.stringify(courts);
    if (text4 === this.told) return;
    this.told = text4;
    this.room.sendAll({ part: this.part, type: "courts", courts });
  }
  news() {
    return Object.entries(this.courts).map(([court, { line, card, game, turn }]) => ({
      court,
      line: line.map(({ id, rank, own }) => ({ id, rank, ...own && { own } })),
      bot: game ? null : line[0]?.bot ?? null,
      turn: turn ?? null,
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

// src/net/race.ts
var CALL = 25;
var GRID = 8;
var LATE = 60;
var SHOWN = 30;
var FASTEST = 112;
var SLOWEST = 5;
var SLACK = 90;
var EARLY = 1;
var DELAYED = 40;
var inRange = (n, least, most) => typeof n === "number" && n >= least && n <= most;
var raceDirector = (room) => {
  let race = null;
  let passed = /* @__PURE__ */ new Set();
  const tell = (to) => {
    const news = { part: "race", type: "news", race };
    if (to === void 0) room.sendAll(news);
    else room.send(to, news);
  };
  const refuse = (to, why) => room.send(to, { part: "race", type: "no", why });
  const racing = (r) => !r.out && r.gates < race.gates;
  const start = () => {
    const { racers } = race;
    for (let i = racers.length - 1; i > 0; i--) {
      const k = Math.floor(Math.random() * (i + 1));
      [racers[i], racers[k]] = [racers[k], racers[i]];
    }
    const at = room.now() + GRID;
    Object.assign(race, { stage: "race", start: at, until: at + race.length / SLOWEST + SLACK });
    for (const r of racers) r.at = at;
    tell();
  };
  const settle = () => {
    if (race.stage !== "race") return;
    if (race.racers.some(racing) && room.now() < race.until) return;
    for (const r of race.racers) r.out ||= racing(r);
    race.stage = "over";
    race.until = room.now() + SHOWN;
  };
  const drop = (id) => {
    if (!race || race.stage === "over") return;
    const racer = race.racers.find((r) => r.id === id);
    if (race.stage === "race") {
      if (!racer || !racing(racer)) return;
      racer.out = true;
      settle();
    } else {
      race.racers = race.racers.filter((r) => r !== racer);
      if (!race.racers.length) race = null;
      else if (race.by === id) race.by = race.racers[0].id;
      else if (!racer) return;
    }
    tell();
  };
  const everybodyKnows = () => [...room.players().keys()].every((id) => passed.has(id) || race.racers.some((r) => r.id === id));
  const call = (from, { course, gates, length }) => {
    if (race && race.stage !== "over") return refuse(from, "busy");
    if (typeof course !== "string" || !/^[a-z0-9-]{1,24}$/.test(course) || !Number.isInteger(gates) || !inRange(gates, 1, 200) || !inRange(length, 200, 3e4)) return refuse(from, "odd");
    const now3 = room.now();
    passed = /* @__PURE__ */ new Set();
    race = {
      ...{ id: `${Math.floor(now3 * 1e3).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, course, gates, length, by: from, stage: "call" },
      ...{ racers: [{ id: from, gates: 0, at: 0, out: false }], until: now3 + CALL, start: null }
    };
    tell();
  };
  const gate = (from, n, at) => {
    const racer = race.racers.find((r) => r.id === from);
    if (race.stage !== "race" || !racer || !racing(racer) || n !== racer.gates + 1) return;
    const now3 = room.now();
    const each = race.length / race.gates;
    if (!inRange(at, now3 - DELAYED, now3 + EARLY) || at < racer.at || at - race.start < n * each / FASTEST - 3) return;
    Object.assign(racer, { gates: n, at });
    if (n === race.gates) {
      race.until = Math.min(race.until, now3 + LATE);
      settle();
    }
    tell();
  };
  return {
    part: "race",
    joined: (id) => race && tell(id),
    left: drop,
    hear: (from, msg) => {
      const said = msg;
      if (said.type === "call") return call(from, said);
      if (!race || said.race !== race.id) return;
      switch (said.type) {
        case "in":
          if (race.stage !== "call" || race.racers.some((r) => r.id === from)) return;
          race.racers.push({ id: from, gates: 0, at: 0, out: false });
          passed.delete(from);
          tell();
          break;
        case "out":
          if (race.stage === "call") passed.add(from);
          drop(from);
          break;
        case "go":
          if (race.stage === "call" && race.by === from) start();
          return;
        case "gate":
          return gate(from, said.gates, said.at);
      }
      if (race?.stage === "call" && race.racers.length > 1 && everybodyKnows()) start();
    },
    tick: () => {
      if (!race) return;
      if (race.stage === "race") {
        settle();
        if (race.stage === "over") tell();
      } else if (room.now() < race.until) return;
      else if (race.stage === "call") start();
      else {
        race = null;
        tell();
      }
    },
    busy: () => race !== null,
    save: () => race && { race, passed: [...passed] },
    restore: (saved) => {
      const kept = saved;
      if (!kept) return;
      race = kept.race;
      passed = new Set(kept.passed);
    }
  };
};

// src/net/weather.ts
var WEATHERS = ["clear", "cloudy", "mist", "rain", "snow"];
var isLater = (now3, before) => now3.at === void 0 || before.at === void 0 || now3.at > before.at;
var thing = (v) => v && typeof v === "object" ? v : {};
var list = (v) => Array.isArray(v) ? v : [];
var text2 = (v) => typeof v === "string" ? v : "";
var number = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
var clamp = (v, low = 0, high = 1) => Math.max(low, Math.min(high, v));
var short = (v) => Math.round(v * 100) / 100;
function readWeather(from) {
  const w = thing(from);
  const kind = WEATHERS.find((k) => k === w.kind);
  if (!kind) return null;
  const share = (v) => clamp(number(v) ?? 0);
  const temperature = number(w.temperature);
  const at = number(w.at);
  return {
    kind,
    amount: share(w.amount),
    clouds: share(w.clouds),
    lying: share(w.lying),
    wind: clamp(number(w.wind) ?? 0, 0, 40),
    temperature: temperature === null ? null : clamp(temperature, -40, 45),
    ...at !== null && { at }
  };
}
var OLDEST = 3 * 36e5;
var COVER = { CLR: 0, SKC: 0, FEW: 0.2, SCT: 0.4, BKN: 0.75, OVC: 1, VV: 1 };
var HIGH = 3700;
var covers = (amount, base) => base !== null && base > HIGH ? Math.min(0.4, COVER[amount] ?? 0) : COVER[amount] ?? 0;
var HARD = { light: 0.35, moderate: 0.65, heavy: 1 };
var FOGGY = 5e3;
var IN_SHORT = /^([-+]|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)*((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|HZ|DU|SA)*)$/;
var LONG = [[/SN|SG|IC|PL/, "snow"], [/DZ/, "drizzle"], [/RA|GR|GS|UP/, "rain"], [/BR|FG|FU|HZ|DU|SA/, "fog"]];
function measured(v) {
  const { value, unitCode } = thing(v);
  const n = number(value);
  if (n === null) return null;
  const unit = text2(unitCode);
  if (unit.endsWith("degF")) return (n - 32) / 1.8;
  return unit.endsWith("km_h-1") ? n / 3.6 : n;
}
function readObservation(from) {
  const p = thing(thing(from).properties);
  const at = Date.parse(text2(p.timestamp));
  if (Number.isNaN(at)) return null;
  const words = text2(p.textDescription).toLowerCase();
  const seen = { snow: 0, rain: 0, fog: false };
  const note = (what, hard) => {
    if (/snow|ice_pellets|ice pellets/.test(what)) seen.snow = Math.max(seen.snow, hard);
    else if (/drizzle/.test(what)) seen.rain = Math.max(seen.rain, hard * 0.6);
    else if (/rain|thunder|hail|showers/.test(what)) seen.rain = Math.max(seen.rain, hard);
    else if (/fog|mist|haze|smoke|dust/.test(what)) seen.fog = true;
  };
  const present = list(p.presentWeather).map(thing).filter((w) => text2(w.weather) && w.inVicinity !== true);
  for (const w of present) {
    if (/blowing|drifting/.test(text2(w.modifier))) continue;
    note(text2(w.weather).toLowerCase(), HARD[text2(w.intensity)] ?? HARD.moderate);
  }
  const short2 = text2(p.rawMessage).split(" RMK")[0].split(" ").slice(2);
  let found = present.length > 0;
  if (!found) for (const word3 of short2) {
    const [, hard, how, what] = IN_SHORT.exec(word3) ?? [];
    if (hard === "VC" || !(what || how === "TS") || how === "BL" || how === "DR") continue;
    for (const [is, long] of LONG) if (is.test(what || "RA")) note(long, hard === "-" ? HARD.light : hard === "+" ? HARD.heavy : HARD.moderate);
    found = true;
  }
  if (!found) for (const part of words.split(/ and |,|\//)) note(part, /light/.test(part) ? HARD.light : /heavy/.test(part) ? HARD.heavy : HARD.moderate);
  const layers = list(p.cloudLayers).map((l) => covers(text2(thing(l).amount), measured(thing(l).base)));
  if (!layers.length) for (const word3 of short2) {
    const [, amount, feet] = /^(CLR|SKC|FEW|SCT|BKN|OVC|VV)(\d{3})?/.exec(word3) ?? [];
    if (amount) layers.push(covers(amount, feet ? Number(feet) * 30.48 : null));
  }
  const clouds = layers.length ? Math.max(...layers) : /partly|scattered/.test(words) ? 0.4 : /mostly cloudy|broken/.test(words) ? 0.75 : /cloudy|overcast/.test(words) ? 1 : 0;
  const deep = /\b4\/(\d{3})\b/.exec(text2(p.rawMessage));
  return { at, ...seen, tells: found || layers.length > 0 || words !== "", clouds, temperature: measured(p.temperature), wind: measured(p.windSpeed), sight: measured(p.visibility), depth: deep ? Number(deep[1]) : null };
}
var readAll = (observations, now3) => list(thing(observations).features).map(readObservation).filter((o) => o !== null && o.tells && o.at <= now3 + 6e5).sort((a, b) => a.at - b.at);
function snowLeft(observations, now3) {
  const known2 = readAll(observations, now3);
  let lies = 0;
  known2.forEach((o, i) => {
    const hours = Math.min(1.5, Math.max(0, ((known2[i + 1]?.at ?? now3) - o.at) / 36e5));
    if (o.depth !== null) lies = clamp(o.depth / 4);
    const t = o.temperature;
    if (o.snow > 0 && (t === null || t < 1.5)) lies += o.snow * 0.45 * hours;
    if (t !== null && t > 1) lies -= (t - 1) * 0.02 * hours;
    if (o.rain > 0) lies -= 0.12 * o.rain * hours;
    lies = clamp(lies);
  });
  return lies < 0.05 ? 0 : lies;
}
function needsMore(latest) {
  const o = readObservation(latest);
  return !o?.tells || (o.temperature ?? 0) < 7;
}
function readStation(latest, before, now3) {
  const newest2 = readObservation(latest);
  const o = newest2?.tells ? newest2 : readAll(before, now3).at(-1);
  if (!o || now3 - o.at > OLDEST) return null;
  const cold = o.temperature !== null && o.temperature < 1;
  const snows = o.snow > 0 && (cold || o.snow >= o.rain);
  const kind = snows ? "snow" : o.rain > 0 ? "rain" : o.fog && (o.sight === null || o.sight < FOGGY) ? "mist" : o.clouds >= 0.75 ? "cloudy" : "clear";
  return {
    kind,
    amount: short(snows ? o.snow : o.rain),
    clouds: short(kind === "rain" || kind === "snow" ? Math.max(0.75, o.clouds) : o.clouds),
    lying: short(snowLeft(before, now3)),
    wind: Math.round(clamp(o.wind ?? 3, 0, 40)),
    temperature: o.temperature === null ? null : Math.round(o.temperature),
    at: o.at
  };
}

// src/net/sky.ts
var TIMES = ["day", "golden", "night"];
var BEFORE = { clear: "clear", cloudy: "clear", mist: "mist", rain: "rain", snow: "mist" };
var tellSky = ({ time, hour, weather, real }) => ({ time, hour, weather: BEFORE[weather], kind: weather, real });
function readSky(from) {
  const { time, hour, weather: old, kind, real } = from ?? {};
  const weather = WEATHERS.find((w) => w === kind) ?? WEATHERS.find((w) => w === old);
  if (!TIMES.includes(time) || !weather) return null;
  const now3 = readWeather(real);
  return { time, hour: typeof hour === "number" && hour >= 0 && hour < 24 ? hour : null, weather, real: now3?.kind === weather ? now3 : null };
}
var skyKeeper = (room) => {
  let sky = null;
  return {
    part: "sky",
    hear: (from, msg) => {
      const wanted = readSky(msg);
      if (!wanted) return;
      if (msg.type === "real") {
        if (!sky?.real || !wanted.real || !isLater(wanted.real, sky.real) || JSON.stringify(sky.real) === JSON.stringify(wanted.real)) return;
        sky = { ...sky, weather: wanted.weather, real: wanted.real };
        room.sendAll({ part: "sky", type: "real", ...tellSky(sky) }, from);
      } else if (sky && msg.type === "hello") room.send(from, { part: "sky", type: "now", ...tellSky(sky) });
      else {
        sky = wanted;
        if (msg.type === "pick") room.sendAll({ part: "sky", type: "pick", by: from, ...tellSky(sky) }, from);
      }
    },
    save: () => sky,
    restore: (saved) => {
      sky = readSky(saved);
    }
  };
};

// src/net/parts.ts
var ROOM_PARTS = [matchReferee, skyKeeper, emoteRelay, raceDirector];

// src/net/accounts.ts
var LARGEST_SAVE = 2e4;
function nameKey(name) {
  const key = cleanName(name).normalize("NFKD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").toLowerCase().replace(/[ ._'-]/g, "").normalize("NFKC");
  return key || null;
}
var isPin = (pin) => typeof pin === "string" && /^\d{4}$/.test(pin);
function isEasyPin(pin) {
  const [a, b, c, d] = [...pin].map(Number);
  const step = b - a;
  const steady = c - b === step && d - c === step && Math.abs(step) <= 1;
  return steady || a === c && b === d || ["2580", "0852", "0215", "2151"].includes(pin);
}

// server/player.ts
import { DurableObject } from "cloudflare:workers";
var FREE_TRIES = 5;
var WAITS = [60, 300, 900, 3600];
var MOST_DEVICES = 8;
var MOST_STAMPS = 12;
var ROUNDS = 5e4;
var no = (why, wait) => ({ ok: false, why, wait });
var now = () => Date.now() / 1e3;
var isId = (text4) => typeof text4 === "string" && /^[a-z0-9]{8,40}$/.test(text4);
var hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
var random2 = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
var text3 = (from) => new TextEncoder().encode(from);
function sameHex(a, b) {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function hasDevice(devices, candidate) {
  let found = 0;
  for (let i = 0; i < devices.length; i++) found |= sameHex(devices[i], candidate) ? 1 : 0;
  return found === 1;
}
async function scramble(pin, salt) {
  const key = await crypto.subtle.importKey("raw", text3(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: text3(salt), iterations: ROUNDS }, key, 256));
}
var digest = async (token) => hex(await crypto.subtle.digest("SHA-256", text3(token)));
var Player = class extends DurableObject {
  known = null;
  constructor(ctx, env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.known = await ctx.storage.get("player") ?? null;
    });
  }
  /** Everything but a new name, which takes two of these objects (accounts.ts). One at a time, so that nobody can try two PINs at once. */
  ask(ask2) {
    return this.ctx.blockConcurrencyWhile(() => this.answer(ask2));
  }
  async answer(ask2) {
    if (ask2.do === "make") return this.make(ask2);
    const me = this.known;
    if (!me) return no(ask2.do === "enter" ? "unknown" : "out");
    if (ask2.do === "enter") return this.enter(me, ask2.pin);
    const device = isId(ask2.token) ? await digest(ask2.token) : "";
    if (!hasDevice(me.devices, device)) return no("out");
    switch (ask2.do) {
      case "open":
        if (!isId(ask2.page)) return no("odd");
        await this.keep({ ...me, page: ask2.page });
        return { ok: true, name: me.name, save: me.save, stamp: newest(me), yours: sameHex(me.from, device), had: Array.isArray(ask2.last) && me.stamps.some((stamp) => ask2.last.includes(stamp)) };
      case "save":
        if (me.page !== ask2.page) return no("elsewhere");
        if (!isSave(ask2.save) || !isId(ask2.stamp)) return no("odd");
        await this.keep({ ...me, save: ask2.save, from: device, stamps: [...me.stamps, ask2.stamp].slice(-MOST_STAMPS) });
        return { ok: true, name: me.name, stamp: ask2.stamp };
      case "pin":
        if (!isPin(ask2.pin) || isEasyPin(ask2.pin)) return no("odd");
        await this.keep({ ...me, ...await newPin(ask2.pin), devices: [device], wrong: 0, until: 0 });
        return { ok: true, name: me.name };
      case "leave":
        await this.keep({ ...me, devices: me.devices.filter((d) => !sameHex(d, device)) });
        return { ok: true, name: me.name };
      case "erase":
        await this.forget();
        return { ok: true, name: me.name };
      default:
        return no("odd");
    }
  }
  async make(ask2) {
    if (this.known) return no("taken");
    if (!isPin(ask2.pin) || isEasyPin(ask2.pin) || !isId(ask2.page) || !isId(ask2.stamp) || !isSave(ask2.save)) return no("odd");
    const token = random2(20);
    const name = cleanName(ask2.name);
    const from = await digest(token);
    await this.keep({ name, ...await newPin(ask2.pin), devices: [from], page: ask2.page, save: ask2.save, from, stamps: [ask2.stamp], wrong: 0, until: 0 });
    return { ok: true, name, token, stamp: ask2.stamp };
  }
  async enter(me, pin) {
    if (now() < me.until) return no("wait", Math.ceil(me.until - now()));
    if (!isPin(pin)) return no("odd");
    if (!sameHex(await scramble(pin, me.salt), me.pin)) {
      const wrong = me.wrong + 1;
      const wait = wrong < FREE_TRIES ? 0 : WAITS[Math.min(wrong - FREE_TRIES, WAITS.length - 1)];
      await this.keep({ ...me, wrong, until: wait ? now() + wait : 0 });
      return wait ? no("wait", wait) : no("wrong");
    }
    const token = random2(20);
    await this.keep({ ...me, devices: [...me.devices, await digest(token)].slice(-MOST_DEVICES), wrong: 0, until: 0 });
    return { ok: true, name: me.name, token, save: me.save, stamp: newest(me) };
  }
  /** Whoever has this token takes another name: the whole record, to be put under that one. Null when they may not. */
  async handOver(token) {
    const me = this.known;
    return me && isId(token) && hasDevice(me.devices, await digest(token)) ? me : null;
  }
  /** Moves in under this name, unless somebody else has it. The same player may write it another way. */
  async moveIn(record, name) {
    if (this.known && !sameHex(this.known.salt, record.salt)) return false;
    await this.keep({ ...record, name });
    return true;
  }
  async forget() {
    this.known = null;
    await this.ctx.storage.deleteAll();
  }
  async keep(record) {
    this.known = record;
    await this.ctx.storage.put("player", record);
  }
};
var newest = ({ stamps }) => stamps[stamps.length - 1];
async function newPin(pin) {
  const salt = random2(16);
  return { salt, pin: await scramble(pin, salt) };
}
var FORBIDDEN_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function hasForbiddenKey(value, depth = 0) {
  if (depth > 10 || typeof value !== "object" || value === null) return depth > 10;
  if (Array.isArray(value)) return value.some((item) => hasForbiddenKey(item, depth + 1));
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key) || hasForbiddenKey(value[key], depth + 1)) return true;
  }
  return false;
}
var isSave = (save) => typeof save === "object" && save !== null && !Array.isArray(save) && !hasForbiddenKey(save) && JSON.stringify(save).length <= LARGEST_SAVE;
async function askPlayer(ask2, env) {
  const find = (name2) => {
    const key = nameKey(name2);
    return key === null ? null : env.PLAYERS.get(env.PLAYERS.idFromName(key));
  };
  const player = find(ask2.name);
  if (!player) return no("odd");
  if (ask2.do !== "rename") return player.ask(ask2);
  const other = find(ask2.to);
  if (!other) return no("odd");
  const record = await player.handOver(ask2.token);
  if (!record) return no("out");
  const name = cleanName(ask2.to);
  if (!await other.moveIn(record, name)) return no("taken");
  if (nameKey(ask2.name) !== nameKey(ask2.to)) await player.forget();
  return { ok: true, name };
}

// server/visits.ts
var WINDOW = 600;
var MOST2 = { room: 300, newRoom: 15, ask: 900, try: 60, newPlayer: 20 };
var MOST_KNOWN = 5e3;
var MOST_TARGET_TRIES = 12;
var MOST_TARGET_KNOWN = 1e4;
var visits = /* @__PURE__ */ new Map();
var targetTries = /* @__PURE__ */ new Map();
function makeSpace(map, limit, now3, weight) {
  if (map.size < limit) return;
  for (const [key, entry] of map) {
    if (now3 - entry.since > WINDOW) map.delete(key);
  }
  if (map.size >= limit) {
    for (const [key, entry] of map) {
      if (weight(entry) <= 2) {
        map.delete(key);
        if (map.size < limit) return;
      }
    }
  }
  while (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (oldest === void 0) break;
    map.delete(oldest);
  }
}
var totalCount = ({ count: count2 }) => count2.room + count2.newRoom + count2.ask + count2.try + count2.newPlayer;
function welcome(address, visit, now3) {
  let visitor = visits.get(address);
  if (!visitor || now3 - visitor.since > WINDOW) {
    if (visitor) visits.delete(address);
    makeSpace(visits, MOST_KNOWN, now3, totalCount);
    visitor = { since: now3, count: { room: 0, newRoom: 0, ask: 0, try: 0, newPlayer: 0 } };
    visits.set(address, visitor);
  }
  const { count: count2 } = visitor;
  if (visit === "newRoom") count2.room++;
  return ++count2[visit] <= MOST2[visit] && count2.room <= MOST2.room;
}
function welcomeTarget(address, target, now3) {
  const key = `${address}\0${target}`;
  let entry = targetTries.get(key);
  if (!entry || now3 - entry.since > WINDOW) {
    if (entry) targetTries.delete(key);
    makeSpace(targetTries, MOST_TARGET_KNOWN, now3, (e) => e.count);
    entry = { since: now3, count: 0 };
    targetTries.set(key, entry);
  }
  return ++entry.count <= MOST_TARGET_TRIES;
}

// server/answers.ts
var LARGEST_ASK = 24e3;
var VISITS = { make: "newPlayer", enter: "try", open: "ask", save: "ask", rename: "newPlayer", pin: "ask", leave: "ask", erase: "ask" };
async function answerGame(request, page, address, env) {
  const say = (answer, status = 200) => new Response(JSON.stringify(answer), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": page,
      Vary: "Origin",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
  if (request.method !== "POST") return say(null, 405);
  const ask2 = read2(await request.text());
  if (!ask2) return say(null, 400);
  const at = Date.now() / 1e3;
  if (!welcome(address, VISITS[ask2.do], at)) return say({ ok: false, why: "wait", wait: WINDOW }, 429);
  if (ask2.do === "enter") {
    const key = nameKey(ask2.name);
    if (key && !welcomeTarget(address, key, at)) return say({ ok: false, why: "wait", wait: WINDOW }, 429);
  }
  try {
    return say(await askPlayer(ask2, env));
  } catch {
    return say(null, 503);
  }
}
function read2(body) {
  if (body.length > LARGEST_ASK) return null;
  try {
    const ask2 = JSON.parse(body);
    return ask2 && typeof ask2 === "object" && Object.hasOwn(VISITS, String(ask2.do)) ? ask2 : null;
  } catch {
    return null;
  }
}

// server/frontPage.ts
var VERSION2 = "6887c91d2221";
function frontPage(host) {
  const address = `https://${host.replace(/[^\w.:-]/g, "")}`;
  return new Response(
    `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>02151 \xB7 Server</title>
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
  <h1>The server works</h1>
  <p>Players can keep their game with a name and a PIN, and friends can drive together. This is the address of the game:</p>
  <code id="address">${address}</code>
  <button id="copy">Copy the address</button>
  <small>Version ${VERSION2}</small>
</main>
<script>
  const button = document.getElementById('copy');
  button.onclick = () => navigator.clipboard.writeText(document.getElementById('address').textContent).then(() => (button.textContent = 'Copied'));
<\/script>
</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
      }
    }
  );
}

// server/weather.ts
var STATION = "https://api.weather.gov/stations/KBOS/observations";
var FRESH = 900;
var USABLE = 7200;
var PAUSE = 120;
var PATIENCE = 6e3;
var known = null;
var failedAt = -Infinity;
async function ask(path) {
  const answer = await fetch(STATION + path, {
    headers: { "User-Agent": "browser-game-weather/1.0", Accept: "application/geo+json" },
    signal: AbortSignal.timeout(PATIENCE)
  });
  if (!answer.ok) throw new Error(`The weather service says ${answer.status}`);
  return answer.json();
}
async function look(now3) {
  const latest = await ask("/latest");
  const before = needsMore(latest) ? await ask("?limit=100").catch(() => null) : null;
  return readStation(latest, before, now3 * 1e3);
}
async function weatherNow(now3) {
  if (!(known && now3 - known.at < FRESH) && now3 - failedAt >= PAUSE) {
    try {
      const weather = await look(now3);
      if (weather) known = { weather, at: now3 };
      failedAt = weather ? -Infinity : now3;
    } catch {
      failedAt = now3;
    }
  }
  const age = known ? now3 - known.at : Infinity;
  return age < USABLE ? { weather: known.weather, left: Math.max(60, FRESH - age) } : { weather: null, left: 60 };
}

// server/worker.ts
var PAGES = [/^https:\/\/ergiismahili\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
var ROOM = new RegExp(`^/room/([${CODE_LETTERS}]{${CODE_LENGTH}})$`);
var SAFE_HEADERS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
var allowedPage = (page, origin) => page === origin || PAGES.some((known2) => known2.test(page));
var worker_default = {
  async fetch(request, env) {
    const { pathname, host, origin } = new URL(request.url);
    if (pathname === "/server") return frontPage(host);
    if (pathname === "/weather") return tellWeather(request, origin);
    if (pathname === "/city") return tellCity(request, origin, env);
    const code = ROOM.exec(pathname)?.[1];
    if (!code && pathname !== "/player") return new Response("There is nothing here.", { status: 404, headers: SAFE_HEADERS });
    if (code && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Only for the game.", { status: 426, headers: SAFE_HEADERS });
    const page = request.headers.get("Origin") ?? "";
    if (!allowedPage(page, origin)) return new Response("Only for the game.", { status: 403, headers: SAFE_HEADERS });
    const address = request.headers.get("CF-Connecting-IP") ?? "";
    if (!code) return answerGame(request, page, address, env);
    if (!welcome(address, makes(request) ? "newRoom" : "room", now2())) return new Response("Too often. Wait a few minutes.", { status: 429, headers: SAFE_HEADERS });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  }
};
async function tellWeather(request, origin) {
  const page = request.headers.get("Origin") ?? origin;
  if (!allowedPage(page, origin)) return new Response("Only for the game.", { status: 403, headers: SAFE_HEADERS });
  if (!welcome(request.headers.get("CF-Connecting-IP") ?? "", "ask", now2())) return new Response("Too often. Wait a few minutes.", { status: 429, headers: SAFE_HEADERS });
  const { weather, left } = await weatherNow(now2());
  return new Response(JSON.stringify(weather), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": `public, max-age=${Math.round(left)}`,
      "Access-Control-Allow-Origin": page,
      Vary: "Origin",
      ...SAFE_HEADERS
    }
  });
}
var FULL_FOR = 15;
var QUIET = 3;
var full = /* @__PURE__ */ new Map();
async function tellCity(request, origin, env) {
  const page = request.headers.get("Origin") ?? origin;
  if (!allowedPage(page, origin)) return new Response("Only for the game.", { status: 403, headers: SAFE_HEADERS });
  if (!welcome(request.headers.get("CF-Connecting-IP") ?? "", "room", now2())) return new Response("Too often. Wait a few minutes.", { status: 429, headers: SAFE_HEADERS });
  const say = (code, status) => new Response(JSON.stringify({ code }), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": page,
      Vary: "Origin",
      ...SAFE_HEADERS
    }
  });
  try {
    const code = await findCity(env);
    return say(code, code ? 200 : 503);
  } catch {
    return say(null, 503);
  }
}
async function findCity(env) {
  let empty = null;
  let quiet = 0;
  for (let n = 0; n < CITIES && quiet < QUIET; n++) {
    if (now2() < (full.get(n) ?? 0)) continue;
    const code = cityCode(n);
    const { playing, free } = await env.ROOMS.get(env.ROOMS.idFromName(code)).crowd();
    if (!free) full.set(n, now2() + FULL_FOR);
    else if (playing > 0) return code;
    else {
      empty ??= code;
      quiet++;
    }
  }
  return empty;
}
var now2 = () => Date.now() / 1e3;
var makes = (request) => new URL(request.url).search === "?make";
var WRITE_EVERY = 3;
var SOONEST = 5;
var MOST_STRANGERS = MAX_PLAYERS;
var Room = class extends DurableObject2 {
  hub = new Hub(now2, ROOM_PARTS);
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
    this.listen(ours, null, makes(request), isCity(ROOM.exec(new URL(request.url).pathname)?.[1] ?? null));
    return new Response(null, { status: 101, webSocket: theirs });
  }
  /** For the open city: whether somebody else could play here. */
  async crowd() {
    this.after();
    return this.hub.crowd;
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
      this.hub = new Hub(now2, ROOM_PARTS);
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
      if (this.written) this.hub = new Hub(now2, ROOM_PARTS, JSON.parse(this.written));
    } catch {
      this.written = "";
    }
    for (const socket of this.ctx.getWebSockets()) this.listen(socket, socket.deserializeAttachment(), false);
    this.tick();
  }
  listen(socket, whose, mayOpen, city = false) {
    const line = {
      send: (text4) => {
        try {
          socket.send(text4);
        } catch {
        }
      },
      close: (code) => hangUp(socket, code)
    };
    this.ears.set(socket, this.hub.connect(line, whose, mayOpen, city));
  }
  /** Whatever was said may have to be written down, or start something that needs the clock. */
  after() {
    if (now2() - this.tickedAt >= 1) this.tick();
    if (!this.beat && (this.hub.unsaved || this.hub.busy)) this.beat = setTimeout(() => this.next(), 1e3);
  }
  next() {
    this.beat = null;
    this.tick();
    if (now2() - this.writtenAt >= WRITE_EVERY) this.write();
    this.plan();
    this.after();
  }
  tick() {
    this.tickedAt = now2();
    this.hub.tick();
  }
  write() {
    if (!this.hub.unsaved) return;
    const text4 = JSON.stringify(this.hub.save());
    this.hub.unsaved = false;
    this.writtenAt = now2();
    if (text4 === this.written) return;
    this.written = text4;
    void quietly(() => this.ctx.storage.put("room", text4, { allowUnconfirmed: true }));
  }
  /** Sets the alarm for whatever is due next. One that goes off too early does no harm. */
  plan() {
    const { due } = this.hub;
    if (due === null) return;
    const at = Math.max(due, now2() + SOONEST) * 1e3;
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
  Player,
  Room,
  worker_default as default
};
// The end
