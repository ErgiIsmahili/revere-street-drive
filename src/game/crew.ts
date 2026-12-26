import { KINGS, kingName, type King } from '../data/kings';
import type { CourtKey } from '../net/matches';
import type { LookChoice, PartMessage, PlayerId } from '../net/protocol';
import type { GameContext } from './context';
import type { CastInfo } from './courtCast';
import type { CourtShows } from './courtShows';
import { characterOf } from './looks';
import { isGone } from './parkSeat';
import { loadPerson } from './people';
import type { CrewLink, MadeUp, MatchEvent, MatchSetup, Seen, Sides } from './sportMatch';

/** Somebody who has lost the connection or put their phone away is waited for this long: a friend, and whoever's game it is (s). */
const WAITS = { friend: 5, leader: 14 };
/** Without a word from the leader's device for this long, the game stands still (s). */
const QUIET = 2;
/** Said before the engine was there to hear it. More than that is never lost on a good day. */
const MOST_EARLY = 200;

/** Everybody in a game by their seat (see CrewLink in sportMatch.ts). Friends have an id. */
export type Person = MadeUp;

/** A friend's final that still has room for this player, or that they are in for. */
export interface Invite {
  from: PlayerId;
  game: string;
  /** Which game of the story, by its place in KINGS. */
  king: number;
  /** They have won it before, so there is no prize. */
  fun: boolean;
  court: CourtKey;
  /** Who is in already, in the order of the seats. */
  in: PlayerId[];
  /** Everybody made up, by seat. Empty seats at the start are taken by whoever is in. */
  people: (Person | null)[];
  /** It has started, so nobody can come in until there is another one. */
  on: boolean;
}

/** A game that is about to start on this device, together with others. */
export interface CrewGame {
  /** The same on every device. */
  match: string;
  leader: PlayerId;
  king: King;
  fun: boolean;
  court: CourtKey;
  people: Person[];
  /** The player's own seat. */
  seat: number;
  link: CrewLink;
}

interface Offer {
  game: string;
  king: number;
  fun: boolean;
  court: CourtKey;
  /** Everybody made up by seat, with somebody in every place but the first. */
  people: (Person | null)[];
}

/** A game that is on, on either side. */
interface Live extends CrewGame {
  startedAt: number;
  early: [event: MatchEvent, from: number, age: number][];
  ears: Set<(event: MatchEvent, from: number, age: number) => void>;
  /** Who used to be in a friend's place, and takes over when they go. */
  spare: (Person | null)[];
  /** For how long each friend has been gone (s). */
  gone: Map<PlayerId, number>;
  close(): void;
}

/** What the crew tells the park. */
export interface CrewEars {
  /** Whose game it is has started it, and this player is in it. */
  starts(game: CrewGame): void;
  /** It cannot go on: whose game it is has left it, or is gone. */
  stops(text: string): void;
}

const other = (way: 'game' | 'match'): string => `${way}-${Math.floor(Math.random() * 36 ** 6).toString(36)}`;

/** Which of the seats a friend gets: the first in takes the first teammate's. */
export const seatFor = (place: number): number => place + 1;

/**
 * Friends who take the places of teammates in a three on three of the story. Whoever stands before it asks everybody in
 * the room. Whoever says yes is taken to the court. With the first ball, the device of the one whose game it is plays
 * everybody made up and says what happens (playerOnFoot.ts). The room only passes on what they tell each other.
 */
export class Crew {
  /** Who is in for the player's own game, in the order of the seats. */
  public readonly friends: PlayerId[] = [];
  private offered: Offer | null = null;
  /** Nobody can come in: the game is on, or has just been. */
  private shut = false;
  private readonly invites = new Map<PlayerId, Invite>();
  /** Whose game the player has said yes to. */
  private side: PlayerId | null = null;
  /** Invitations the player does not want, until the next game. */
  private readonly declined = new Set<string>();
  private live: Live | null = null;

  constructor(
    private readonly ctx: GameContext,
    private readonly shows: CourtShows,
    private readonly tell: CrewEars
  ) {
    const { room } = ctx;
    room.on('crew', (msg, from) => from !== null && this.hear(msg, from));
    room.onChange((change) => {
      if (change.type === 'joined') this.sayOffer(change.player.id);
      else if (change.type === 'left') this.lose(change.player.id);
      else if (change.type === 'state' && change.state === 'solo') for (const id of [...this.invites.keys(), ...this.friends]) this.lose(id);
    });
  }

  // For whoever's game it is

  /** Asks the others to play along, for as long as this is called with somebody. Null when the player walks away from it. */
  public offer(king: number, fun: boolean, court: CourtKey, who: MadeUp, team: Sides): void {
    if (this.live || (this.offered && !this.shut)) return;
    this.shut = false;
    this.offered ??= { game: other('game'), king, fun, court, people: [null, ...team.mates, who, ...team.partners] };
    this.sayOffer();
  }

  /** `done`: it has been won, so nobody has walked away from anything. */
  public withdraw(done = false): void {
    if (!this.offered) return;
    this.sayAll({ type: 'shut', game: this.offered.game, done });
    this.offered = null;
    this.shut = false;
    this.friends.length = 0;
  }

  public get offers(): boolean {
    return this.offered !== null && !this.shut;
  }

  /** Whose place each friend takes, in words: "Sam plays for Jason". */
  public get places(): { name: string; instead: string }[] {
    const { offered, ctx } = this;
    return this.friends.map((id, i) => ({ name: ctx.room.others.get(id)?.card.name ?? '', instead: offered?.people[seatFor(i)]?.name ?? '' }));
  }

  /** Starts the game with whoever is in. Null when nobody is, and the player plays with the usual ones. */
  public start(): CrewGame | null {
    const { offered, friends, ctx } = this;
    if (!offered || !friends.length) return null;
    const { room, profile } = ctx;
    const spare = [...offered.people];
    const people = offered.people.map((person, seat): Person => {
      const id = seat === 0 ? room.me : friends[seat - 1];
      const card = id === room.me ? profile.card() : id === undefined ? undefined : room.others.get(id)?.card;
      return card && seat <= friends.length ? { name: card.name, look: card.look, id: card.id } : person!;
    });
    const match = other('match');
    const { game, king, fun, court } = offered;
    for (const id of friends) room.send({ part: 'crew', type: 'start', game, match, king, fun, court, people: people.map(pack) }, id);
    // Nobody else can come in any more
    this.shut = true;
    this.sayAll({ type: 'shut', game, on: true });
    return this.open({ match, leader: room.me, king, fun, court, people, seat: 0 }, spare);
  }

  // For a friend

  /** Somebody else's game with a place for this player, or the one they are in for. */
  public get invite(): Invite | null {
    if (this.side) return this.invites.get(this.side) ?? null;
    for (const invite of this.invites.values()) {
      const room = invite.in.length < KINGS[invite.king].team!.mates.length;
      if (room && !invite.on && !this.declined.has(invite.game)) return invite;
    }
    return null;
  }

  /** They have said yes, and wait for the game to start. */
  public get isIn(): boolean {
    return this.side !== null;
  }

  public join({ from, game, people }: Invite): void {
    this.side = from;
    this.ctx.room.send({ part: 'crew', type: 'in', game }, from);
    for (const person of people) if (person && !person.id) void loadPerson(characterOf(person.look).person);
  }

  public decline({ from, game }: Invite): void {
    if (this.side === from) this.ctx.room.send({ part: 'crew', type: 'out', game }, from);
    this.side = null;
    this.declined.add(game);
  }

  // For both, while the game is on

  /** Whose game the player is in without it being theirs. */
  public get along(): PlayerId | null {
    return this.live && this.live.seat > 0 ? this.live.leader : null;
  }

  /** Everybody in the game, for those who watch. Empty when it is not a game with friends. */
  public get cast(): CastInfo[] {
    return this.live ? this.live.people.map(({ name, look, height, id }, seat) => ({ seat, name, look, height, id })) : [];
  }

  /** Every frame. Whoever is gone for too long is replaced, or ends the game. */
  public update(dt: number): void {
    const { live, ctx } = this;
    if (!live) return;
    for (const { id } of live.people) {
      if (!id || id === ctx.room.me || (live.seat > 0 && id !== live.leader)) continue;
      const friend = ctx.room.others.get(id);
      const gone = friend && !isGone(friend) && ctx.room.state === 'online' ? 0 : (live.gone.get(id) ?? 0) + dt;
      live.gone.set(id, gone);
      const leads = live.seat === 0;
      if (!friend || gone > (leads ? WAITS.friend : WAITS.leader)) leads ? this.replace(id) : this.stop(`${this.nameOf(live, id)} is gone, so the game is over.`);
      if (this.live !== live) return;
    }
  }

  /** The game is over here. `early`: before the last point, so the others have to know. */
  public over(early: boolean): void {
    const { live, ctx } = this;
    if (!live) return;
    this.live = null;
    live.close();
    if (!early) return;
    if (live.seat === 0) {
      for (const { id } of live.people) if (id && id !== ctx.room.me) ctx.room.send({ part: 'crew', type: 'stop', match: live.match }, id);
      this.friends.length = 0;
    } else {
      ctx.room.send({ part: 'crew', type: 'quit', match: live.match }, live.leader);
      this.side = null;
    }
  }

  private open(game: Omit<CrewGame, 'link' | 'king'> & { king: number }, spare: (Person | null)[]): CrewGame {
    const { ctx } = this;
    this.live?.close();
    const live: Live = { ...game, king: KINGS[game.king], startedAt: ctx.clock(), early: [], ears: new Set(), spare, gone: new Map(), link: null!, close: () => live.ears.clear() };
    live.link = this.linkOf(live);
    this.live = live;
    return live;
  }

  private linkOf(live: Live): CrewLink {
    const { ctx, shows } = this;
    const seen: Seen = { x: 0, z: 0, heading: 0, jump: 0, actor: null, stunned: false };
    return {
      leads: live.seat === 0,
      seat: live.seat,
      send: (event, to, ago = 0) => {
        const at = Math.round((ctx.clock() - ago) * 1000) / 1000;
        live.people.forEach(({ id }, seat) => {
          if (!id || id === ctx.room.me || (to === undefined ? live.seat > 0 && seat > 0 : seat !== to)) return;
          ctx.room.send({ part: 'crew', type: 'play', match: live.match, at, event }, id);
        });
      },
      on: (hear) => {
        live.ears.add(hear);
        for (const early of live.early.splice(0)) hear(...early);
        return () => live.ears.delete(hear);
      },
      seen: (seat) => {
        const { id } = live.people[seat] ?? {};
        const cast = id ? null : shows.castOf(live.leader);
        const pose = id ? ctx.room.others.get(id)?.pose : cast?.poseOf(seat);
        if (pose?.kind !== 'foot') return null;
        const { x, z, heading, jump } = pose;
        return Object.assign(seen, { x, z, heading, jump, actor: id ? ctx.others.actorOf(id) : shows.actorOf(live.leader, seat), stunned: cast?.people.get(seat)?.stunned ?? false });
      },
      quiet: () => {
        const leader = ctx.room.others.get(live.leader);
        if (!leader || isGone(leader)) return true;
        return ctx.clock() - Math.max(shows.castOf(live.leader)?.heardAt ?? 0, live.startedAt) > QUIET;
      },
    };
  }

  /** A friend is gone from the player's game: whoever was in their place before takes over. */
  private replace(id: PlayerId): void {
    const { live, ctx } = this;
    const seat = live?.people.findIndex((person) => person.id === id) ?? -1;
    const person = live?.spare[seat];
    const i = this.friends.indexOf(id);
    if (i >= 0) this.friends.splice(i, 1);
    if (!live || seat < 1 || !person) return;
    const name = live.people[seat].name;
    live.people[seat] = person;
    ctx.player.replaceFriend(seat, person);
    this.shows.again();
    ctx.toast(`${name} is out. ${person.name} is back in.`, 3);
  }

  private stop(text: string): void {
    this.live?.close();
    this.live = null;
    this.side = null;
    this.tell.stops(text);
  }

  private nameOf({ people }: Live, id: PlayerId): string {
    return people.find((person) => person.id === id)?.name ?? 'Your friend';
  }

  /** Somebody has left the room. */
  private lose(id: PlayerId): void {
    this.invites.delete(id);
    if (this.live) {
      // The next update() sees that they are gone
      return;
    }
    if (this.side === id) this.side = null;
    this.drop(id);
  }

  /** A friend does not play along after all, before the game has started. */
  private drop(id: PlayerId): void {
    const i = this.friends.indexOf(id);
    if (i < 0) return;
    this.friends.splice(i, 1);
    this.sayOffer();
  }

  private sayAll(msg: Omit<PartMessage, 'part'> & { type: string }): void {
    for (const id of this.ctx.room.others.keys()) this.ctx.room.send({ part: 'crew', ...msg }, id);
  }

  private sayOffer(to?: PlayerId): void {
    const { offered, ctx } = this;
    if (!offered || this.shut) return;
    const { game, king, fun, court, people } = offered;
    const msg = { type: 'open', game, king, fun, court, in: [...this.friends], people: people.map((person) => person && pack(person)) };
    if (to === undefined) this.sayAll(msg);
    else ctx.room.send({ part: 'crew', ...msg }, to);
  }

  private hear(msg: PartMessage, from: PlayerId): void {
    const { ctx, offered, live } = this;
    const game = typeof msg.game === 'string' ? msg.game.slice(0, 40) : '';
    switch (msg.type) {
      case 'open': {
        const invite = readInvite(msg, game, from);
        if (!invite) return;
        const before = this.invites.get(from);
        this.invites.set(from, invite);
        // Somebody else was faster
        if (this.side === from && before && !invite.in.includes(ctx.room.me) && before.in.includes(ctx.room.me)) this.side = null;
        return;
      }
      case 'shut': {
        const invite = this.invites.get(from);
        if (invite?.game !== game) return;
        if (msg.on === true) {
          invite.on = true;
          return;
        }
        this.invites.delete(from);
        if (this.side !== from) return;
        this.side = null;
        if (!live && msg.done !== true) this.tell.stops(`${ctx.room.others.get(from)?.card.name ?? 'Your friend'} has walked away from the game.`);
        return;
      }
      case 'full':
        if (this.side === from && this.invites.get(from)?.game === game) {
          this.side = null;
          this.tell.stops('Somebody else was faster. The team is full.');
        }
        return;
      case 'in': {
        if (offered?.game !== game) return;
        const seats = KINGS[offered.king].team!.mates.length;
        if (this.shut || (this.friends.length >= seats && !this.friends.includes(from))) return ctx.room.send({ part: 'crew', type: 'full', game }, from);
        if (!this.friends.includes(from)) this.friends.push(from);
        return this.sayOffer();
      }
      case 'out':
        if (offered?.game === game) this.drop(from);
        return;
      case 'start':
        return this.hearStart(msg, game, from);
      case 'quit':
        if (live?.match === msg.match && live?.seat === 0) this.replace(from);
        return;
      case 'stop':
        if (live?.match === msg.match && live?.leader === from) this.stop(`${this.nameOf(live, from)} has left the game.`);
        return;
      case 'play':
        return this.hearPlay(msg, from);
    }
  }

  private hearStart(msg: PartMessage, game: string, from: PlayerId): void {
    const { ctx } = this;
    const invite = this.invites.get(from);
    const people = Array.isArray(msg.people) ? msg.people.map(readPerson) : [];
    const seat = people.findIndex((person) => person?.id === ctx.room.me);
    const match = typeof msg.match === 'string' ? msg.match.slice(0, 40) : '';
    const sound = invite?.game === game && match && people.length === invite.people.length && people.every((person) => person !== null) && people[0]?.id === from;
    if (this.side !== from || !sound || seat < 1) return ctx.room.send({ part: 'crew', type: 'quit', match }, from);
    const { king, fun, court } = invite;
    this.tell.starts(this.open({ match, leader: from, king, fun, court, people: people as Person[], seat }, []));
  }

  private hearPlay({ match, at, event }: PartMessage, from: PlayerId): void {
    const { live, ctx } = this;
    const what = event as MatchEvent | undefined;
    if (!live || live.match !== match || typeof what?.type !== 'string') return;
    const seat = live.people.findIndex((person) => person.id === from);
    if (seat < 0) return;
    const age = typeof at === 'number' ? Math.min(2, Math.max(0, ctx.clock() - at)) : 0;
    // A friend's place is taken by somebody made up
    if (live.seat > 0 && seat === 0 && what.type === 'instead') this.swap(live, what);
    if (live.ears.size) for (const hear of [...live.ears]) hear(what, seat, age);
    else if (live.early.length < MOST_EARLY) live.early.push([what, seat, age]);
  }

  private swap(live: Live, { seat, name }: MatchEvent): void {
    const person = typeof seat === 'number' && seat > 0 ? live.people[seat] : undefined;
    if (person?.id && typeof name === 'string') live.people[seat as number] = { name: name.slice(0, 20), look: person.look };
  }
}

/** The game as the engine needs it: everybody else, seen from this player's seat. */
export function setupOf({ match, king, people, seat, link }: CrewGame, court: number, target = king.target): MatchSetup {
  const half = people.length / 2;
  const [opponent, ...partners] = people.slice(half);
  return {
    id: match,
    sport: 'basketball',
    court,
    side: 0,
    target,
    opponent: { ...opponent, id: null },
    team: { mates: people.slice(0, half).filter((_, i) => i !== seat), partners },
    crew: link,
  };
}

/** "Cris, Mike and Will" */
export const rivalsOf = ({ king }: Invite): string => kingName(KINGS[king]);

const pack = ({ name, look, height, id }: Person): unknown[] => [name, look.person, look.shirt ?? null, height ?? null, id ?? null];

/** Everything from another device is checked. */
function readPerson(raw: unknown): Person | null {
  if (!Array.isArray(raw)) return null;
  const [name, person, shirt, height, id] = raw as unknown[];
  if (typeof name !== 'string' || typeof person !== 'string' || !/^\w{1,32}$/.test(person)) return null;
  const look: LookChoice = typeof shirt === 'string' && /^#[0-9a-f]{6}$/i.test(shirt) ? { person, shirt } : { person };
  return {
    name: name.slice(0, 20),
    look,
    ...(typeof height === 'number' && height > 1.4 && height < 2.3 && { height }),
    ...(typeof id === 'string' && /^[a-z0-9]{1,32}$/.test(id) && { id }),
  };
}

function readInvite(msg: PartMessage, game: string, from: PlayerId): Invite | null {
  const { king, fun, court } = msg;
  const known = Number.isInteger(king) ? KINGS[king as number] : undefined;
  if (!game || !known?.team || typeof court !== 'string' || !/^basketball-\d{1,2}$/.test(court)) return null;
  const people = Array.isArray(msg.people) ? msg.people.map((person) => (person === null ? null : readPerson(person))) : [];
  if (people.length !== 2 + known.team.mates.length + known.team.partners.length || people.slice(1).some((person) => !person)) return null;
  const friends = Array.isArray(msg.in) ? msg.in.filter((id): id is string => typeof id === 'string').slice(0, known.team.mates.length) : [];
  return { from, game, king: king as number, fun: fun !== false, court, in: friends, people, on: false };
}
