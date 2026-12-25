import { MONEY } from '../data/money';
import { GRACE } from './hub';
import type { PartMessage, PlayerId } from './protocol';
import type { RoomPart, RoomPartMaker, RoomServices } from './referee';

/** A court: its sport and its place in the world's list, such as 'basketball-0'. */
export type CourtKey = string;

/** A game against the bot, as the others in the room see it. */
export interface BotScore {
  mine: number;
  theirs: number;
  /** For nothing, and over as soon as somebody else steps up. */
  warmUp: boolean;
}

/** What the next two in line have agreed on so far. */
export interface CardNews {
  id: string;
  /** What each of them puts up. 0 for a friendly game. */
  stake: number;
  /** Who named that amount. Null while nobody has. */
  by: PlayerId | null;
  ready: PlayerId[];
  /** What both of them can pay, out of MONEY.bets. */
  bets: number[];
  /** Rides each of them has to finish before betting, in the order of the line. */
  rides: number[];
  /** Others are waiting: whoever is not ready by then goes to the end of the line. */
  until: number | null;
}

/** A game between two players. */
export interface GameNews {
  id: string;
  /** The first has the ball first. */
  players: [PlayerId, PlayerId];
  stake: number;
  /** When it starts. Null until both have put up their stake. */
  at: number | null;
  score: [number, number];
  /** Somebody who has gone quiet, and when that counts as giving up. */
  away: { id: PlayerId; until: number } | null;
}

/** What everyone in the room knows about a court where somebody is. */
export interface CourtNews {
  court: CourtKey;
  /** In order. The first two are playing, or play next. */
  line: { id: PlayerId; rank: number }[];
  /** The first in line is playing the bot. */
  bot: BotScore | null;
  card: CardNews | null;
  game: GameNews | null;
}

/** How a game ended. */
export interface GameResult {
  match: string;
  court: CourtKey;
  players: [PlayerId, PlayerId];
  stake: number;
  /** Null when there is no winner, and both get their stake back. */
  winner: PlayerId | null;
  /** 'left': gave up, walked away or lost the connection. 'off': it never started. 'unclear': nobody can say who won. */
  why: 'played' | 'left' | 'off' | 'unclear';
  score: [number, number];
}

/** What the players' games tell the referee. */
export type ToReferee =
  /** Just joined, or back after losing the connection: what is going on? */
  | { type: 'sync' }
  /** At this court, and in line. Again every few seconds, which is also how the referee knows they are still there. */
  | { type: 'here'; court: CourtKey; cash: number; rides: number; rank: number; bot: BotScore | null; game: string | null }
  | { type: 'gone' }
  | { type: 'bet'; card: string; stake: number }
  | { type: 'ready'; card: string; stake: number; on: boolean }
  /** Has put up the stake, or cannot. */
  | { type: 'locked'; match: string; ok: boolean }
  | { type: 'score'; match: string; mine: number; theirs: number }
  | { type: 'over'; match: string; won: boolean; mine: number; theirs: number }
  /** Gives up, or is not playing it any more. The answer says how it ended. */
  | { type: 'quit'; match: string }
  /** Has paid out what the result says. */
  | { type: 'settled'; match: string };

/** What the referee tells the players' games. */
export type FromReferee =
  | { type: 'courts'; courts: CourtNews[] }
  /** Put up your stake. */
  | { type: 'lock'; match: string; card: string; court: CourtKey; stake: number; opponent: PlayerId }
  /** Who won, once more? */
  | { type: 'again'; match: string }
  | ({ type: 'result' } & GameResult)
  /** No such game. */
  | { type: 'unknown'; match: string };

/** Seconds from the moment both have put up their stake until the first ball. */
const COUNTDOWN = 4;
/** Seconds to put up a stake. A game takes a moment for it, so longer means that something is wrong. */
const LOCK_TIME = 10;
/** Seconds without a sign of life that count as giving up. The room itself lets go of a player after GRACE. */
const AWAY = GRACE + 5;
/** Games send one every 4 seconds. Heard from this recently, somebody is surely there; not for this long, the others are told. */
const FRESH = 10;
/** Seconds to wait for the second word on who won, then to insist on it. */
const SECOND_WORD = 5;
const LAST_WORD = 20;
/** Seconds to get ready while others are waiting for the court. */
const TURN = 45;
/** No game takes this long (s). */
const LONGEST = 45 * 60;
/** How long a result is kept while a stake waits for its player to come back, and once everybody has settled (s). */
const KEEP = 7 * 24 * 3600;
const KEEP_SETTLED = 600;
const RESEND = 5;
/** So many results at most, and stakes waiting to be settled, for one player and for the room. Keeps floods small. */
const MOST_RESULTS = 100;
const MOST_OPEN = 60;
const MOST_OPEN_EACH = 3;
const MOST_POINTS = 99;

const VERSION = 1;
const COURT = /^(basketball|tennis)-\d{1,2}$/;

interface Waiting {
  id: PlayerId;
  rank: number;
  cash: number;
  rides: number;
  bot: BotScore | null;
  seen: number;
}

interface Card {
  id: string;
  who: [PlayerId, PlayerId];
  stake: number;
  by: PlayerId | null;
  ready: PlayerId[];
  until: number | null;
}

interface Game {
  id: string;
  card: string;
  players: [PlayerId, PlayerId];
  stake: number;
  /** When they were asked for their stakes. */
  asked: number;
  locked: PlayerId[];
  at: number | null;
  score: [number, number];
  /** Whether each says they won. */
  said: [boolean | null, boolean | null];
  saidAt: number;
  /** They have contradicted each other once. */
  again: boolean;
  seen: [number, number];
  out: [boolean, boolean];
}

interface Court {
  line: Waiting[];
  card: Card | null;
  game: Game | null;
}

interface Kept extends GameResult {
  at: number;
  sent: number;
  /** Who has not settled it yet. */
  owed: PlayerId[];
}

const whole = (v: unknown, most: number): number => (typeof v === 'number' && v >= 0 ? Math.min(most, Math.floor(v)) : 0);
const word = (v: unknown): string => (typeof v === 'string' && v.length <= 40 ? v : '');

function botScore(v: unknown): BotScore | null {
  const b = v as Partial<BotScore> | null;
  if (!b || typeof b !== 'object') return null;
  return { mine: whole(b.mine, MOST_POINTS), theirs: whole(b.theirs, MOST_POINTS), warmUp: b.warmUp === true };
}

/**
 * The referee for games between players: who is in line at each court, what the next two play for, the running
 * score, and who won. It holds no money. The players' games put up their stakes and pay out on its word
 * (src/game/parkSeat.ts), and tell it again and again where they stand, so that a lost message does no harm.
 */
class MatchReferee implements RoomPart {
  public readonly part = 'match';
  private courts: Record<CourtKey, Court> = {};
  private results: Kept[] = [];
  /** The news as last sent. */
  private told = '';

  constructor(private readonly room: RoomServices) {}

  public save(): unknown {
    const { courts, results } = this;
    return results.length || Object.keys(courts).length ? { v: VERSION, courts, results } : null;
  }

  public restore(state: unknown): void {
    const saved = state as { v?: number; courts: Record<CourtKey, Court>; results: Kept[] } | null;
    if (saved?.v !== VERSION) return;
    this.courts = saved.courts;
    this.results = saved.results;
  }

  public left(id: PlayerId): void {
    this.decide();
    this.takeOut(id);
    this.tellAll();
  }

  public hear(from: PlayerId, msg: PartMessage): void {
    // First whatever is overdue, in case the server slept
    this.decide();
    this.markSeen(from);
    switch (msg.type) {
      case 'sync':
        this.catchUp(from);
        break;
      case 'here':
        this.here(from, msg);
        break;
      case 'gone':
        this.takeOut(from);
        break;
      case 'bet':
        this.bet(from, msg);
        break;
      case 'ready':
        this.ready(from, msg);
        break;
      case 'locked':
        this.locked(from, msg);
        break;
      case 'score':
        this.score(from, msg);
        break;
      case 'over':
        this.over(from, msg);
        break;
      case 'quit':
        this.quit(from, word(msg.match));
        break;
      case 'settled':
        this.settled(from, word(msg.match));
        break;
    }
    this.tellAll();
  }

  public tick(): void {
    this.decide();
    this.remind();
    this.tellAll();
  }

  // What players say

  private here(from: PlayerId, msg: PartMessage): void {
    const key = word(msg.court);
    if (!COURT.test(key)) return;
    const claimed = word(msg.game);
    const playing = this.gameWith(from);
    if (claimed && claimed !== playing?.game.id) this.tellEnd(from, claimed);
    if (playing) {
      const { game } = playing;
      const gone = game.at !== null && this.room.now() > game.at + FRESH && claimed !== game.id;
      if (gone) this.giveUp(playing.key, from);
      if (gone || playing.key !== key) return;
    }
    let mine = this.courts[key]?.line.find((w) => w.id === from);
    if (!mine) {
      // Their last game is not decided yet, so they wait a moment
      if (playing) return;
      this.takeOut(from);
      mine = { id: from, rank: 0, cash: 0, rides: 0, bot: null, seen: 0 };
      (this.courts[key] ??= { line: [], card: null, game: null }).line.push(mine);
    }
    Object.assign(mine, {
      rank: whole(msg.rank, 20),
      cash: whole(msg.cash, 1e9),
      rides: whole(msg.rides, 1e9),
      bot: botScore(msg.bot),
      seen: this.room.now(),
    });
    this.arrange(key);
  }

  private bet(from: PlayerId, msg: PartMessage): void {
    const court = this.courtOfCard(word(msg.card), from);
    if (!court) return;
    const [a, b] = court.line;
    const stake = this.betsFor(a, b).find((amount) => amount === msg.stake);
    if (stake !== undefined && stake !== court.card!.stake) Object.assign(court.card!, { stake, by: from, ready: [] });
  }

  private ready(from: PlayerId, msg: PartMessage): void {
    const court = this.courtOfCard(word(msg.card), from);
    const card = court?.card;
    // The amount may have changed on the way here
    if (!court || !card || msg.stake !== card.stake) return;
    card.ready = card.ready.filter((id) => id !== from);
    if (msg.on === true) card.ready.push(from);
    if (card.ready.length === 2) this.begin(court, card);
  }

  private locked(from: PlayerId, msg: PartMessage): void {
    const match = word(msg.match);
    const found = this.gameById(match);
    if (!found) return this.tellEnd(from, match);
    const { key, court, game } = found;
    if (!game.players.includes(from) || game.at !== null) return;
    if (msg.ok !== true) return this.finish(key, null, 'off');
    if (game.locked.includes(from)) return;
    game.locked.push(from);
    const mine = court.line.find((w) => w.id === from);
    if (mine) mine.cash = Math.max(0, mine.cash - game.stake);
    if (game.locked.length === 2) game.at = this.room.now() + COUNTDOWN;
  }

  private score(from: PlayerId, msg: PartMessage): void {
    const { game } = this.gameById(word(msg.match)) ?? {};
    const i = game?.players.indexOf(from) ?? -1;
    if (!game || i < 0 || game.at === null) return;
    game.score[i] = whole(msg.mine, MOST_POINTS);
    game.score[1 - i] = whole(msg.theirs, MOST_POINTS);
  }

  private over(from: PlayerId, msg: PartMessage): void {
    const match = word(msg.match);
    const found = this.gameById(match);
    if (!found) return this.tellEnd(from, match);
    const { key, game } = found;
    const i = game.players.indexOf(from);
    if (i < 0 || game.at === null || typeof msg.won !== 'boolean') return;
    this.score(from, msg);
    if (game.said[1 - i] === null) game.saidAt = this.room.now();
    game.said[i] = msg.won;
    const [a, b] = game.said;
    if (a === null || b === null) return;
    if (a !== b) return this.finish(key, a ? 0 : 1, 'played');
    if (game.again) return this.finish(key, null, 'unclear');
    // Both think they won, or both that they lost: ask once more
    Object.assign(game, { again: true, said: [null, null], saidAt: this.room.now() });
    for (const id of game.players) this.send(id, { type: 'again', match });
  }

  private quit(from: PlayerId, match: string): void {
    const found = this.gameById(match);
    if (found?.game.players.includes(from)) this.giveUp(found.key, from);
    else this.tellEnd(from, match);
  }

  private settled(from: PlayerId, match: string): void {
    const result = this.results.find((r) => r.match === match);
    if (!result?.owed.includes(from)) return;
    result.owed = result.owed.filter((id) => id !== from);
    result.at = this.room.now();
  }

  // The line and the card

  /** Off every court, and out of a game if there is one. */
  private takeOut(id: PlayerId): void {
    for (const [key, court] of Object.entries(this.courts)) {
      if (court.game?.players.includes(id)) this.giveUp(key, id);
      court.line = court.line.filter((w) => w.id !== id);
      this.arrange(key);
    }
  }

  /** Puts up a card for the first two in line, or takes it down. `last` is the game they have just played. */
  private arrange(key: CourtKey, last?: Game): void {
    const court = this.courts[key];
    if (!court) return;
    if (!court.line.length && !court.game) {
      delete this.courts[key];
      return;
    }
    const [a, b] = court.line;
    if (court.game || !b || (a.bot && !a.bot.warmUp)) {
      court.card = null;
      return;
    }
    const bets = this.betsFor(a, b);
    if (court.card?.who[0] !== a.id || court.card.who[1] !== b.id) {
      const rematch = last?.players.includes(a.id) && last.players.includes(b.id) && bets.includes(last.stake);
      court.card = { id: this.newId(), who: [a.id, b.id], stake: rematch ? last!.stake : 0, by: null, ready: [], until: null };
    }
    const { card } = court;
    if (!bets.includes(card.stake)) Object.assign(card, { stake: 0, by: null, ready: [] });
    if (court.line.length < 3) card.until = null;
    else card.until ??= this.room.now() + TURN;
  }

  /** The amounts both can put up. Always at least 0. */
  private betsFor(a: Waiting, b: Waiting): number[] {
    const open = this.results.filter((r) => r.stake && r.owed.length);
    const owes = (id: PlayerId) => open.filter((r) => r.owed.includes(id)).length >= MOST_OPEN_EACH;
    const allowed = [a, b].every((w) => w.rides >= MONEY.ridesBeforeBets && !owes(w.id)) && open.length < MOST_OPEN;
    return MONEY.bets.filter((amount) => amount === 0 || (allowed && amount <= Math.min(a.cash, b.cash)));
  }

  // A game

  private begin(court: Court, card: Card): void {
    const now = this.room.now();
    // The one who stayed on lets the newcomer have the ball
    const players: Game['players'] = [card.who[1], card.who[0]];
    const { id: cardId, stake } = card;
    court.card = null;
    court.game = {
      id: this.newId(),
      card: cardId,
      players,
      stake,
      asked: now,
      locked: [],
      at: null,
      score: [0, 0],
      said: [null, null],
      saidAt: 0,
      again: false,
      seen: [now, now],
      out: [false, false],
    };
    for (const id of players) this.askForStake(id, court.game);
  }

  private askForStake(id: PlayerId, game: Game): void {
    const { key } = this.gameById(game.id)!;
    const opponent = game.players[game.players[0] === id ? 1 : 0];
    this.send(id, { type: 'lock', match: game.id, card: game.card, court: key, stake: game.stake, opponent });
  }

  private giveUp(key: CourtKey, id: PlayerId): void {
    const court = this.courts[key];
    const { game } = court;
    if (!game) return;
    if (game.at === null) return this.finish(key, null, 'off');
    game.out[game.players.indexOf(id)] = true;
    // Still at the court, they get back in line at the end
    court.line = court.line.filter((w) => w.id !== id);
    this.checkPlayers(key, game);
  }

  /** Ends the game once somebody is out, as soon as it is clear whether the other one is still there. */
  private checkPlayers(key: CourtKey, game: Game): void {
    const quiet = game.seen.map((seen) => this.room.now() - seen);
    const gone = quiet.map((seconds, i) => game.out[i] || seconds > AWAY);
    if (gone[0] && gone[1]) return this.finish(key, null, 'left');
    for (const i of [0, 1] as const) if (gone[1 - i] && quiet[i] <= FRESH) return this.finish(key, i, 'left');
  }

  /** Only one of the two has said who won. */
  private checkLastWord(key: CourtKey, game: Game): void {
    const quiet = game.said[0] === null ? 0 : 1;
    const { now } = this.room;
    if (now() - game.saidAt < LAST_WORD || now() - game.seen[quiet] > FRESH) return;
    // Nobody claims a loss that was none
    if (game.said[1 - quiet] === false) this.finish(key, quiet, 'played');
    else this.finish(key, null, 'unclear');
  }

  private finish(key: CourtKey, winner: 0 | 1 | null, why: GameResult['why']): void {
    const court = this.courts[key];
    const game = court.game!;
    const { players, stake, score, locked } = game;
    const now = this.room.now();
    court.game = null;
    const result: Kept = {
      match: game.id,
      court: key,
      players,
      stake,
      winner: winner === null ? null : players[winner],
      why,
      score,
      at: now,
      sent: now,
      owed: [...players],
    };
    this.keep(result);
    for (const w of court.line) {
      if (!locked.includes(w.id)) continue;
      if (winner === null) w.cash += stake;
      else if (w.id === result.winner) w.cash += 2 * stake;
    }
    if (winner !== null) {
      // Winner stays on, loser to the end of the line
      const loser = players[1 - winner];
      const place = (w: Waiting) => (w.id === result.winner ? -1 : w.id === loser ? 1 : 0);
      court.line.sort((a, b) => place(a) - place(b));
    }
    this.arrange(key, winner === null ? undefined : game);
    // Everyone hears who won. The two who played also settle it
    if (winner === null) for (const id of players) this.sendResult(id, result);
    else this.room.sendAll({ part: this.part, type: 'result', ...news(result) });
  }

  private keep(result: Kept): void {
    this.results.push(result);
    if (this.results.length <= MOST_RESULTS) return;
    const spare = this.results.findIndex((r) => !r.stake || !r.owed.length);
    if (spare >= 0) this.results.splice(spare, 1);
  }

  // Time

  /** Everything that is overdue. */
  private decide(): void {
    const now = this.room.now();
    for (const key of Object.keys(this.courts)) {
      const court = this.courts[key];
      const { game, card } = court;
      if (game) {
        if (game.at === null) {
          if (now - game.asked > LOCK_TIME) this.finish(key, null, 'off');
        } else if (now - game.at > LONGEST) this.finish(key, null, 'unclear');
        else {
          this.checkPlayers(key, game);
          if (court.game && (game.said[0] === null) !== (game.said[1] === null)) this.checkLastWord(key, game);
        }
      } else if (card?.until && now > card.until) {
        // Whoever holds up the others, the newer one first
        const slow = card.ready.includes(card.who[1]) ? card.who[0] : card.who[1];
        court.line.push(...court.line.splice(court.line.findIndex((w) => w.id === slow), 1));
      }
      const players: readonly PlayerId[] = court.game?.players ?? [];
      court.line = court.line.filter((w) => now - w.seen <= AWAY || players.includes(w.id));
      this.arrange(key);
    }
    this.results = this.results.filter((r) => now - r.at < (r.stake && r.owed.length ? KEEP : KEEP_SETTLED));
  }

  /** Asks again for what has not been answered, since a message can get lost with a connection. */
  private remind(): void {
    const now = this.room.now();
    for (const { game } of Object.values(this.courts)) {
      if (!game) continue;
      for (const [i, id] of game.players.entries()) {
        if (game.at === null) {
          if (!game.locked.includes(id)) this.askForStake(id, game);
        } else if (game.said[i] === null && game.said[1 - i] !== null && now - game.saidAt > SECOND_WORD) {
          this.send(id, { type: 'again', match: game.id });
        }
      }
    }
    const there = this.room.players();
    for (const result of this.results) {
      if (now - result.sent < RESEND) continue;
      const owed = result.owed.filter((id) => there.has(id));
      if (owed.length) result.sent = now;
      for (const id of owed) this.sendResult(id, result);
    }
  }

  private markSeen(id: PlayerId): void {
    const now = this.room.now();
    for (const { line, game } of Object.values(this.courts)) {
      for (const w of line) if (w.id === id) w.seen = now;
      const i = game?.players.indexOf(id) ?? -1;
      if (game && i >= 0) game.seen[i] = now;
    }
  }

  // Telling

  private catchUp(id: PlayerId): void {
    this.send(id, { type: 'courts', courts: this.news() });
    const playing = this.gameWith(id);
    if (playing && playing.game.at === null && !playing.game.locked.includes(id)) this.askForStake(id, playing.game);
    for (const result of this.results) if (result.owed.includes(id)) this.sendResult(id, result);
  }

  /** How a game ended, for somebody who still thinks it is on. */
  private tellEnd(to: PlayerId, match: string): void {
    const result = this.results.find((r) => r.match === match && r.players.includes(to));
    if (result) this.sendResult(to, result);
    else this.send(to, { type: 'unknown', match });
  }

  private sendResult(to: PlayerId, result: Kept): void {
    this.send(to, { type: 'result', ...news(result) });
  }

  private send(to: PlayerId, msg: FromReferee): void {
    this.room.send(to, { part: this.part, ...msg });
  }

  private tellAll(): void {
    const courts = this.news();
    const text = JSON.stringify(courts);
    if (text === this.told) return;
    this.told = text;
    this.room.sendAll({ part: this.part, type: 'courts', courts });
  }

  private news(): CourtNews[] {
    return Object.entries(this.courts).map(([court, { line, card, game }]) => ({
      court,
      line: line.map(({ id, rank }) => ({ id, rank })),
      bot: game ? null : (line[0]?.bot ?? null),
      card: card && {
        id: card.id,
        stake: card.stake,
        by: card.by,
        ready: card.ready,
        bets: this.betsFor(line[0], line[1]),
        rides: line.slice(0, 2).map((w) => Math.max(0, MONEY.ridesBeforeBets - w.rides)),
        until: card.until,
      },
      game: game && { id: game.id, players: game.players, stake: game.stake, at: game.at, score: game.score, away: this.whoIsAway(game) },
    }));
  }

  private whoIsAway({ at, players, seen }: Game): GameNews['away'] {
    const i = at === null ? -1 : seen.findIndex((time) => this.room.now() - time > FRESH);
    return i < 0 ? null : { id: players[i], until: seen[i] + AWAY };
  }

  // Finding

  private gameWith(id: PlayerId): { key: CourtKey; game: Game } | null {
    for (const [key, { game }] of Object.entries(this.courts)) if (game?.players.includes(id)) return { key, game };
    return null;
  }

  private gameById(id: string): { key: CourtKey; court: Court; game: Game } | null {
    for (const [key, court] of Object.entries(this.courts)) if (court.game && court.game.id === id) return { key, court, game: court.game };
    return null;
  }

  /** The court whose card this is, if the player is on it. */
  private courtOfCard(card: string, player: PlayerId): Court | undefined {
    return Object.values(this.courts).find((c) => c.card?.id === card && c.card.who.includes(player));
  }

  /** Never the same again, also after the server has started over. */
  private newId(): string {
    const random = Math.floor(Math.random() * 36 ** 6).toString(36);
    return `${Math.floor(this.room.now() * 1000).toString(36)}-${random}`;
  }
}

const news = ({ match, court, players, stake, winner, why, score }: Kept): GameResult => ({ match, court, players, stake, winner, why, score });

export const matchReferee: RoomPartMaker = (room) => new MatchReferee(room);
