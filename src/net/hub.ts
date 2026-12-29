import { Letters, type SavedLetters } from './letters';
import { nameForAll } from './names';
import { MAX_PLAYERS, PROTOCOL, cleanName, type PartMessage, type PlayerCard, type PlayerId } from './protocol';
import type { RoomPart, RoomPartMaker, RoomServices } from './referee';
import { CLOSED, MOST_BYTES, type FromRoom, type PackedPose, type Refusal, type ToRoom } from './wire';

/** One player's connection, whatever carries it. */
export interface HubLine {
  send(text: string): void;
  close(code: number, why: string): void;
}

/** What the server calls for a connection. */
export interface HubEar {
  /** Whose it is, once they are in. */
  id(): PlayerId | null;
  hear(text: string): void;
  /** `code` is the reason the other end gave, if any. */
  closed(code?: number): void;
}

interface Member {
  key: string;
  card: PlayerCard;
  slot: number;
  /** Which opening of the game's page they are playing in. */
  page: string;
  letters: Letters;
  /** Null while they have lost the connection. */
  line: HubLine | null;
  /** Their game is in the background, or their phone is locked. */
  away: boolean;
  /** Since when they cannot be playing, because they are away or lost. Null while they can. */
  goneAt: number | null;
  /** When their place is given up. Null while they are playing. */
  until: number | null;
  /** The parts of the game have been told that they left. */
  out: boolean;
  /** The room forgot what happened last between them, so their letters have to start over. */
  unsure: boolean;
  heardAt: number;
  pose: { at: number; p: PackedPose } | null;
  /** Messages they may still send right now. Fills up again with time. */
  allowance: number;
  countedAt: number;
}

type SavedMember = Pick<Member, 'key' | 'card' | 'slot' | 'page' | 'away' | 'goneAt' | 'until' | 'out' | 'pose'> & { letters: SavedLetters };

/** Everything the room needs to go on after it was forgotten. */
export interface SavedRoom {
  members: SavedMember[];
  parts: Record<string, unknown>;
  emptyAt: number;
  /** A room of the open city. */
  city?: boolean;
}

/** How full a room of the open city is. */
export interface Crowd {
  /** How many are playing there right now. */
  playing: number;
  /** Whether one more fits in. */
  free: boolean;
}

/** Any game at a court waits this long for somebody who is away or has lost the connection (s). */
export const GRACE = 25;
/** Their place and color are kept for longer, so that they can come back to them (s). */
const SEAT = {
  /** Long enough to load the page again. */
  page: 90,
  lost: 150,
  away: 600,
};
/** Friends can come back to an empty room for a day (s). */
const DAY = 86_400;
/** Somebody who is playing with others is heard from more often than this, even when standing still (s). */
const SILENT = 20;
/** Messages per second, and at once. */
const PACE = 40;
const BURST = 120;
/** So many more end the connection. That is enough for all that a game may have to say again after it was cut off for a while. */
const FLOOD = 200;
/** What somebody may send before they are in. */
const KNOCKS = 3;

/**
 * One room: who is in it, and passing on what they tell each other. It knows nothing about the server around
 * it, so the same code runs on Cloudflare (server/), on a computer at home, and in tests.
 */
export class Hub {
  /** Something changed that save() has to be asked for again. */
  public unsaved = false;
  private readonly members = new Map<PlayerId, Member>();
  private readonly parts = new Map<string, RoomPart>();
  /** The room was made, so it can be joined although nobody is in it. */
  private open: boolean;
  private emptyAt = 0;
  /** A room of the open city: always open, and full of people who do not know each other. */
  private city: boolean;
  /** When somebody last came who may notice that another has gone silent. */
  private watchedSince: number;

  /** `now` is the clock everyone in the room follows, in seconds. `saved` is what save() gave before. */
  constructor(
    private readonly now: () => number,
    parts: readonly RoomPartMaker[],
    saved: SavedRoom | null = null
  ) {
    this.open = saved !== null;
    this.city = saved?.city === true;
    this.watchedSince = now();
    const services: RoomServices = {
      now,
      players: () => new Map([...this.members].filter(([, m]) => !m.out).map(([id, m]) => [id, m.card])),
      send: (to, msg) => this.toMember(to, msg),
      sendAll: (msg, except) => {
        for (const [id, m] of this.members) if (id !== except && !m.out) this.toMember(id, msg);
      },
      bank: null,
    };
    if (saved) {
      this.emptyAt = saved.emptyAt;
      for (const m of saved.members) this.members.set(m.card.id, { ...m, letters: new Letters(m.letters), line: null, unsure: false, ...this.attention() });
    }
    for (const make of parts) {
      const part = make(services);
      this.parts.set(part.part, part);
      const kept = saved?.parts[part.part];
      if (kept !== undefined) part.restore?.(kept);
    }
  }

  public get size(): number {
    return this.members.size;
  }

  public get crowd(): Crowd {
    const all = [...this.members.values()];
    return { playing: all.filter((m) => m.goneAt === null).length, free: all.length < MAX_PLAYERS || all.some((m) => m.out) };
  }

  /** Nobody has been here for a day, so the room can be forgotten. */
  public get over(): boolean {
    return !this.open || (this.members.size === 0 && this.now() - this.emptyAt >= DAY);
  }

  /** Somebody is playing, and something is going on that needs tick() every second. */
  public get busy(): boolean {
    return [...this.members.values()].some((m) => m.goneAt === null) && [...this.parts.values()].some(waits);
  }

  /** When tick() is needed even if nobody says anything, in seconds. Null when the room is not open. */
  public get due(): number | null {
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
  public connect(line: HubLine, whose: PlayerId | null = null, mayOpen = true, city = false): HubEar {
    this.city ||= city;
    let me = whose;
    let knocks = 0;
    const known = me === null ? undefined : this.members.get(me);
    if (known && !known.line) known.line = line;
    const mine = (): Member | null => {
      const member = me === null ? undefined : this.members.get(me);
      return member?.line === line ? member : null;
    };
    return {
      id: () => (mine() ? me : null),
      hear: (text) => {
        const msg = text.length <= MOST_BYTES ? read(text) : null;
        if (!msg) return line.close(CLOSED.unreadable, 'not understood');
        const member = mine();
        if (member) {
          if (this.keepsPace(member, msg)) this.hear(member, msg);
        } else if (msg.t === 'hi' && me === null) me = this.enter(line, msg, mayOpen);
        else if (++knocks > KNOCKS) line.close(CLOSED.tooMuch, 'too many messages');
      },
      closed: (code) => {
        const member = mine();
        if (member) this.lose(member, code === CLOSED.page || code === 1001);
      },
    };
  }

  /** Call about once a second while something happens in the room, and when `due` has come. */
  public tick(): void {
    const now = this.now();
    for (const [id, m] of [...this.members]) {
      if (!m.line && m.goneAt === null) {
        // Their connection went while the room was forgotten, and what it kept may be old by then
        m.unsure = true;
        this.lose(m, false);
      } else if (this.fellSilent(m, now)) {
        const { line } = m;
        this.lose(m, false);
        line?.close(CLOSED.silent, 'nothing heard');
      }
      if (m.goneAt !== null && !m.out && now - m.goneAt > GRACE) this.tellParts(id, m, false);
      if (m.until !== null && now > m.until) this.leave(id);
    }
    for (const part of this.parts.values()) {
      if (!waits(part)) continue;
      part.tick!();
      this.unsaved = true;
    }
  }

  public save(): SavedRoom {
    const parts: Record<string, unknown> = {};
    for (const [name, part] of this.parts) if (part.save) parts[name] = part.save();
    return {
      members: [...this.members.values()].map(({ key, card, slot, page, away, goneAt, until, out, pose, letters }) => ({
        ...{ key, card, slot, page, away, goneAt, until, out },
        // Those who are playing say again where they are as soon as somebody comes
        pose: goneAt === null ? null : pose,
        letters: letters.save(),
      })),
      parts,
      emptyAt: this.emptyAt,
      ...(this.city && { city: true }),
    };
  }

  private enter(line: HubLine, hi: ToRoom & { t: 'hi' }, mayOpen: boolean): PlayerId | null {
    const card = this.readCard(hi.card);
    const refuse = (why: Refusal) => {
      line.send(JSON.stringify({ t: 'no', why, v: PROTOCOL } satisfies FromRoom));
      line.close(CLOSED.refused, why);
      return null;
    };
    if (hi.v !== PROTOCOL || !card || typeof hi.key !== 'string' || hi.key.length < 16 || hi.key.length > 64) return refuse('outdated');
    const { id } = card;
    const page = text(hi.page, 32) ?? '';
    let member = this.members.get(id);
    if (member && member.key !== hi.key) return refuse('taken');
    if (!member) {
      if (!this.open && !this.city && !(hi.make && mayOpen)) return refuse('missing');
      // Two people picked the same code for a new room, or it is one of the open city
      if ((this.open || this.city) && hi.make) return refuse('taken');
      if (this.members.size >= MAX_PLAYERS && !this.freeSeat()) return refuse('full');
    }
    this.open = true;
    this.unsaved = true;
    this.watchedSince = this.now();
    const goesOn = member?.page === page && !member.unsure;
    const old = member?.line;
    if (member) {
      // The same player from another tab or device, or on a new connection: the newest one stays
      member.line = null;
      old?.close(CLOSED.elsewhere, 'joined from somewhere else');
      if (goesOn) member.letters.arrived(hi.got);
      else member.letters = new Letters();
      // A game that was loaded again has forgotten what it was playing
      if (member.page !== page && !member.out) this.tellParts(id, member, false);
      if (JSON.stringify(card) !== JSON.stringify(member.card)) this.tellOthers(id, { t: 'c', card });
      Object.assign(member, { line, card, page, away: false, goneAt: null, until: null, unsure: false }, this.attention());
      this.tellOthers(id, { t: 'z', id, z: false, lost: false });
    } else {
      const slot = this.freeSlot();
      const here = { line, away: false, goneAt: null, until: null, out: true, unsure: false, pose: null, ...this.attention() };
      member = { key: hi.key, card, slot, page, letters: new Letters(), ...here };
      this.members.set(id, member);
      this.tellOthers(id, { t: 'j', card, slot });
    }
    const players = [...this.members.values()]
      .filter((m) => m !== member)
      .map((m) => ({ card: m.card, slot: m.slot, z: m.away, lost: !m.line, at: m.pose?.at, p: m.pose?.p }));
    line.send(JSON.stringify({ t: 'in', now: this.now(), slot: member.slot, players, got: member.letters.got, fresh: !goesOn } satisfies FromRoom));
    for (const letter of member.letters.open()) line.send(letter);
    if (member.out) this.tellParts(id, member, true);
    return id;
  }

  /** Among friends a name is their own business. In the open city everybody has to read it. */
  private readCard(from: unknown): PlayerCard | null {
    const card = readCard(from);
    return card && this.city ? { ...card, name: nameForAll(card.name) } : card;
  }

  /** Everything about somebody that starts over when the room hears from them again. */
  private attention(): Pick<Member, 'heardAt' | 'allowance' | 'countedAt'> {
    return { heardAt: this.now(), allowance: BURST, countedAt: this.now() };
  }

  private freeSlot(): number {
    const taken = new Set([...this.members.values()].map((m) => m.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    return slot;
  }

  /** Somebody wants to come in and the room is full: whoever has been gone the longest makes room. */
  private freeSeat(): boolean {
    const [longest] = [...this.members].filter(([, m]) => m.out).sort(([, a], [, b]) => a.goneAt! - b.goneAt!);
    if (longest) this.leave(longest[0]);
    return longest !== undefined;
  }

  private hear(member: Member, msg: ToRoom): void {
    const { id } = member.card;
    member.heardAt = this.now();
    if ('got' in msg) member.letters.arrived(msg.got);
    switch (msg.t) {
      case 'p':
        if (typeof msg.at !== 'number' || !Array.isArray(msg.p) || msg.p.length > 24) return;
        member.pose = { at: msg.at, p: msg.p };
        return this.tellOthers(id, { t: 'p', id, at: msg.at, p: msg.p });
      case 'x':
        if (typeof msg.at !== 'number' || typeof msg.x?.part !== 'string') return;
        return this.tellOthers(id, { t: 'x', id, at: msg.at, x: msg.x });
      case 'c': {
        const card = this.readCard(msg.card);
        if (!card || card.id !== id) return;
        member.card = card;
        this.unsaved = true;
        return this.tellOthers(id, { t: 'c', card });
      }
      case 'm':
        this.unsaved = true;
        return this.passOn(member, msg);
      case 'k':
        if (typeof msg.at !== 'number') return;
        return member.line?.send(JSON.stringify({ t: 'k', at: msg.at, now: this.now(), got: member.letters.got } satisfies FromRoom));
      case 'z':
        return msg.z === true ? this.goAway(member) : this.comeBack(member);
      case 'bye':
        return this.leave(id, CLOSED.left);
    }
  }

  /** A letter for the referee or for another player. */
  private passOn(member: Member, { n, m, to }: ToRoom & { t: 'm' }): void {
    const { id } = member.card;
    if (n !== undefined && !member.letters.take(n)) return; // came a second time
    if (member.letters.got % 8 === 0) member.line?.send(JSON.stringify({ t: 'got', got: member.letters.got } satisfies FromRoom));
    if (typeof m?.part !== 'string' || typeof m.type !== 'string') return;
    if (to === undefined) this.parts.get(m.part)?.hear(id, m);
    else if (to !== id) this.toMember(to, m, id);
  }

  private goAway(m: Member): void {
    m.away = true;
    m.goneAt ??= this.now();
    m.until = this.now() + SEAT.away;
    this.tellGone(m);
  }

  private comeBack(m: Member): void {
    Object.assign(m, { away: false, goneAt: null, until: null });
    this.watchedSince = this.now();
    this.tellGone(m);
    if (m.out) this.tellParts(m.card.id, m, true);
  }

  private lose(m: Member, page: boolean): void {
    m.line = null;
    m.goneAt ??= this.now();
    if (page) m.until = this.now() + SEAT.page;
    else m.until ??= this.now() + SEAT.lost;
    this.tellGone(m);
  }

  private tellGone(m: Member): void {
    const { id } = m.card;
    this.unsaved = true;
    this.tellOthers(id, { t: 'z', id, z: m.away, lost: !m.line });
  }

  private leave(id: PlayerId, why: number = CLOSED.silent): void {
    const m = this.members.get(id);
    if (!m) return;
    if (!m.out) this.tellParts(id, m, false);
    this.members.delete(id);
    this.tellOthers(id, { t: 'l', id });
    m.line?.close(why, 'left');
    if (!this.members.size) this.emptyAt = this.now();
    this.unsaved = true;
  }

  private tellParts(id: PlayerId, m: Member, here: boolean): void {
    m.out = !here;
    for (const part of this.parts.values()) (here ? part.joined : part.left)?.call(part, id);
  }

  /** A phone that lost its battery or drove into a tunnel does not say goodbye. Others only notice if they are there. */
  private fellSilent(m: Member, now: number): boolean {
    if (!m.line || m.away || now - Math.max(m.heardAt, this.watchedSince) < SILENT) return false;
    return [...this.members.values()].some((other) => other !== m && other.goneAt === null && now - other.heardAt < SILENT / 2);
  }

  /** Whoever is away or gone gets everything about the others again when they are back. */
  private tellOthers(id: PlayerId, msg: FromRoom): void {
    const text = JSON.stringify(msg);
    for (const [other, m] of this.members) if (other !== id && !((msg.t === 'p' || msg.t === 'x') && m.away)) m.line?.send(text);
  }

  /** Letters wait for somebody who has lost the connection. */
  private toMember(to: PlayerId, m: PartMessage, id?: PlayerId): void {
    const member = this.members.get(to);
    if (!member) return;
    const text = member.letters.put((n) => JSON.stringify({ t: 'm', n, m, id } satisfies FromRoom));
    member.line?.send(text);
    this.unsaved = true;
  }

  /**
   * Whether to listen to one more message. Of too many poses, or of what else can be seen, some can go. Anything else is heard or ends the
   * connection: the game says again what was not, and a letter that went missing without a word never would be.
   */
  private keepsPace(member: Member, { t }: ToRoom): boolean {
    const now = this.now();
    member.allowance = Math.min(BURST, member.allowance + (now - member.countedAt) * PACE) - 1;
    member.countedAt = now;
    if (member.allowance >= -FLOOD) return (t !== 'p' && t !== 'x') || member.allowance >= 0;
    const { line } = member;
    this.lose(member, false);
    line?.close(CLOSED.tooMuch, 'too many messages');
    return false;
  }
}

/** Whether a part of the game has a deadline to look after. */
const waits = (part: RoomPart): boolean => part.tick !== undefined && (part.busy?.() ?? true);

function read(text: string): ToRoom | null {
  try {
    const msg = JSON.parse(text);
    return msg && typeof msg === 'object' && typeof msg.t === 'string' ? msg : null;
  } catch {
    return null;
  }
}

const text = (v: unknown, most: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= most ? v : null);
/** The name of a person or a car. Not one that every object in JavaScript answers to, such as "constructor". */
const word = (v: unknown): string | null => (typeof v === 'string' && /^[a-z]\w{0,31}$/i.test(v) && !(v in {}) ? v : null);
const count = (v: unknown): number => (typeof v === 'number' && v >= 0 && v < 1e7 ? Math.floor(v) : 0);

/** Takes only what belongs on a card, so that nobody can send anything else to the others with it. */
export function readCard(from: unknown): PlayerCard | null {
  const c = from as Partial<PlayerCard> | null;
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
    vehicle: { car, paint: typeof paint === 'number' && paint >= 0 && paint <= 0xffffff ? Math.floor(paint) : null, ...(street && { street }) },
    park: { won: count(c?.park?.won), streak: count(c?.park?.streak) },
  };
}
