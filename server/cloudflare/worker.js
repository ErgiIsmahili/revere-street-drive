// Room server bbe7e03e8991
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

// src/net/matches.ts
var matchReferee = () => ({ part: "match", hear: () => {
} });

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
var VERSION = "bbe7e03e8991";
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
  <small>Version ${VERSION}</small>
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
