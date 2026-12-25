import { MAX_PLAYERS, PROTOCOL, cleanName, type PartMessage, type PlayerCard, type PlayerId } from './protocol';
import type { RoomPart, RoomPartMaker, RoomServices } from './referee';
import { MOST_BYTES, type FromRoom, type PackedPose, type Refusal, type ToRoom } from './wire';

/** One player's connection, whatever carries it. */
export interface HubLine {
  send(text: string): void;
  close(code: number, why: string): void;
}

/** What the server calls for a connection. */
export interface HubEar {
  hear(text: string): void;
  closed(): void;
}

interface Member {
  key: string;
  card: PlayerCard;
  slot: number;
  /** Null while they have lost the connection. */
  line: HubLine | null;
  /** When they lost it, in seconds. */
  lostAt: number;
  away: boolean;
  pose: { at: number; p: PackedPose } | null;
  /** Kept for them until they are back. */
  waiting: string[];
  /** Messages they may still send right now. Fills up again with time. */
  allowance: number;
  countedAt: number;
}

/** Somebody who lost the connection keeps their place, and any game at a court, for this long. */
export const GRACE = 25;
const MOST_WAITING = 300;
/** Per second, and at once. A game sends about 12 poses a second. */
const PACE = 40;
const BURST = 120;

/**
 * One room: who is in it, and passing on what they tell each other. It knows nothing about the server around
 * it, so the same code runs on Cloudflare (server/), on a computer at home, and in tests.
 */
export class Hub {
  private readonly members = new Map<PlayerId, Member>();
  private readonly parts = new Map<string, RoomPart>();

  constructor(
    /** Seconds. The clock everyone in the room follows. */
    private readonly now: () => number,
    parts: readonly RoomPartMaker[],
    /** The room was made before, so it can be joined although nobody is in it. */
    private open = false
  ) {
    const services: RoomServices = {
      now,
      players: () => new Map([...this.members].map(([id, m]) => [id, m.card])),
      send: (to, msg) => this.toMember(to, { t: 'm', m: msg }),
      sendAll: (msg, except) => {
        for (const id of this.members.keys()) if (id !== except) this.toMember(id, { t: 'm', m: msg });
      },
      bank: null,
    };
    for (const make of parts) {
      const part = make(services);
      this.parts.set(part.part, part);
    }
  }

  public get size(): number {
    return this.members.size;
  }

  public connect(line: HubLine): HubEar {
    let me: PlayerId | null = null;
    const mine = (): Member | null => {
      const member = me === null ? undefined : this.members.get(me);
      return member?.line === line ? member : null;
    };
    return {
      hear: (text) => {
        const msg = text.length <= MOST_BYTES ? read(text) : null;
        if (!msg) return line.close(4002, 'not understood');
        const member = mine();
        if (!member) {
          if (msg.t === 'hi' && me === null) me = this.enter(line, msg);
          return;
        }
        if (this.tooFast(member)) return;
        this.hear(member, msg);
      },
      closed: () => {
        const member = mine();
        if (!member) return;
        member.line = null;
        member.lostAt = this.now();
      },
    };
  }

  /** Call about once a second. */
  public tick(): void {
    for (const [id, m] of this.members) if (!m.line && this.now() - m.lostAt > GRACE) this.leave(id);
    for (const part of this.parts.values()) part.tick?.();
  }

  private enter(line: HubLine, hi: ToRoom & { t: 'hi' }): PlayerId | null {
    const card = readCard(hi.card);
    const refuse = (why: Refusal) => {
      line.send(JSON.stringify({ t: 'no', why } satisfies FromRoom));
      line.close(4001, why);
      return null;
    };
    if (hi.v !== PROTOCOL || !card || typeof hi.key !== 'string' || hi.key.length < 16) return refuse('outdated');
    const { id } = card;
    const known = this.members.get(id);
    if (known && known.key !== hi.key) return refuse('taken');
    if (!known) {
      if (!this.open && !hi.make) return refuse('missing');
      // Two people picked the same code for a new room
      if (hi.make && this.members.size > 0) return refuse('taken');
      if (this.members.size >= MAX_PLAYERS) return refuse('full');
    }
    this.open = true;
    const waiting = known?.waiting ?? [];
    const member: Member = known ?? {
      key: hi.key,
      card,
      slot: this.freeSlot(),
      line,
      lostAt: 0,
      away: false,
      pose: null,
      waiting: [],
      allowance: BURST,
      countedAt: this.now(),
    };
    // The same player from another tab or device: the newest one stays
    if (known?.line) known.line.close(4003, 'joined from somewhere else');
    Object.assign(member, { line, card, away: false, waiting: [] });
    this.members.set(id, member);
    const players = [...this.members]
      .filter(([other]) => other !== id)
      .map(([, m]) => ({ card: m.card, slot: m.slot, z: m.away || !m.line, at: m.pose?.at, p: m.pose?.p }));
    this.toMember(id, { t: 'in', now: this.now(), slot: member.slot, players });
    for (const text of waiting) line.send(text);
    this.tellOthers(id, known ? { t: 'c', card } : { t: 'j', card, slot: member.slot });
    if (known) this.tellOthers(id, { t: 'z', id, z: false });
    else for (const part of this.parts.values()) part.joined?.(id);
    return id;
  }

  private freeSlot(): number {
    const taken = new Set([...this.members.values()].map((m) => m.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    return slot;
  }

  private hear(member: Member, msg: ToRoom): void {
    const { id } = member.card;
    switch (msg.t) {
      case 'p':
        if (typeof msg.at !== 'number' || !Array.isArray(msg.p) || msg.p.length > 24) return;
        member.pose = { at: msg.at, p: msg.p };
        return this.tellOthers(id, { t: 'p', id, at: msg.at, p: msg.p });
      case 'c': {
        const card = readCard(msg.card);
        if (!card || card.id !== id) return;
        member.card = card;
        return this.tellOthers(id, { t: 'c', card });
      }
      case 'm': {
        const m = msg.m as PartMessage | undefined;
        if (typeof m?.part !== 'string' || typeof m.type !== 'string') return;
        if (msg.to === undefined) this.parts.get(m.part)?.hear(id, m);
        else if (msg.to !== id) this.toMember(msg.to, { t: 'm', m, id });
        return;
      }
      case 'k':
        return this.toMember(id, { t: 'k', at: msg.at, now: this.now() });
      case 'z':
        member.away = msg.z === true;
        return this.tellOthers(id, { t: 'z', id, z: member.away });
      case 'bye': {
        const { line } = member;
        this.leave(id);
        return line?.close(1000, 'left');
      }
    }
  }

  private leave(id: PlayerId): void {
    if (!this.members.delete(id)) return;
    this.tellOthers(id, { t: 'l', id });
    for (const part of this.parts.values()) part.left?.(id);
  }

  private tellOthers(id: PlayerId, msg: FromRoom): void {
    const text = JSON.stringify(msg);
    for (const [other, m] of this.members) if (other !== id) m.line?.send(text);
  }

  /** Messages for a part of the game wait for somebody who has lost the connection. Everything else is sent again anyway. */
  private toMember(id: PlayerId, msg: FromRoom): void {
    const member = this.members.get(id);
    if (!member) return;
    const text = JSON.stringify(msg);
    if (member.line) member.line.send(text);
    else if (msg.t === 'm' && member.waiting.length < MOST_WAITING) member.waiting.push(text);
  }

  private tooFast(member: Member): boolean {
    const now = this.now();
    member.allowance = Math.min(BURST, member.allowance + (now - member.countedAt) * PACE) - 1;
    member.countedAt = now;
    if (member.allowance < -200) member.line?.close(4004, 'too many messages');
    return member.allowance < 0;
  }
}

function read(text: string): ToRoom | null {
  try {
    const msg = JSON.parse(text);
    return msg && typeof msg === 'object' && typeof msg.t === 'string' ? msg : null;
  } catch {
    return null;
  }
}

const text = (v: unknown, most: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= most ? v : null);
const count = (v: unknown): number => (typeof v === 'number' && v >= 0 && v < 1e7 ? Math.floor(v) : 0);

/** Takes only what belongs on a card, so that nobody can send anything else to the others with it. */
export function readCard(from: unknown): PlayerCard | null {
  const c = from as Partial<PlayerCard> | null;
  const id = text(c?.id, 32);
  const person = text(c?.look?.person, 32);
  const car = text(c?.vehicle?.car, 32);
  if (!id || !/^[a-z0-9]+$/.test(id) || !person || !car) return null;
  const shirt = text(c?.look?.shirt, 9);
  const street = text(c?.vehicle?.street, 32);
  const paint = c?.vehicle?.paint;
  return {
    id,
    name: cleanName(c?.name),
    look: shirt ? { person, shirt } : { person },
    vehicle: { car, paint: typeof paint === 'number' && paint >= 0 && paint <= 0xffffff ? Math.floor(paint) : null, ...(street && { street }) },
    park: { won: count(c?.park?.won), streak: count(c?.park?.streak) },
  };
}
