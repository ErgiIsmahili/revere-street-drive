import { MONEY } from '../data/money';
import { winnerWith, type Points } from '../data/parkRules';
import type { Sport } from '../game/sportMatch';
import { GRACE } from './hub';
import type { PartMessage, PlayerId } from './protocol';
import type { RoomPart, RoomPartMaker, RoomServices } from './referee';

/** A court: its sport and its place in the world's list, such as 'basketball-0'. */
export type CourtKey = string;

/** A game against the bot, or against somebody of the story, as the others in the room see it. */
export interface BotScore {
  mine: number;
  theirs: number;
  /** Who it is against, when it is not the bot of the court. */
  who?: string;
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
  /** When it starts, or goes on. Null until both have put up their stake. */
  at: number | null;
  /** What both of them agree on. */
  score: Points;
  /** Goes up each time the game goes on after it was held up. Both devices then start over from the score so far. */
  leg: number;
  /** The game is held up: somebody was gone or is loading the page again, and has until then. */
  pause: { id: PlayerId; until: number } | null;
}

/** What everyone in the room knows about a court where somebody is. */
export interface CourtNews {
  court: CourtKey;
  /** In order. The first two are playing, or play next. Those with an opponent of their own come after the others. */
  line: { id: PlayerId; rank: number; own?: true }[];
  /** The first in line is playing the bot, or an opponent of their own. */
  bot: BotScore | null;
  /** The court is free for this player and their own opponent. Everybody else waits until they have started, or until then. */
  turn: { id: PlayerId; until: number } | null;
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
  /** 'left': gave up, walked away or did not come back. 'off': it never started. 'unclear': nobody can say who won. */
  why: 'played' | 'left' | 'off' | 'unclear';
  score: Points;
  /** Only the referee can have said this. Shown to a referee who has forgotten that the game is over. */
  proof: string;
  /** The server cannot forget it any more, so now it is paid out. Comes a few seconds after the news of the result. */
  sure: boolean;
}

/** What the players' games tell the referee. */
export type ToReferee =
  /**
   * Just connected: what is going on? `game` is the one this page is playing. `ended` are games it has settled, with
   * the proof, in case the server lost its last few seconds.
   */
  | { type: 'sync'; game: string | null; ended: [match: string, proof: string][] }
  /** At this court, and in line. Again whenever something in it changes. `own`: for somebody who waits for them there, and not for the others. */
  | { type: 'here'; court: CourtKey; cash: number; rides: number; rank: number; bot: BotScore | null; own: boolean }
  | { type: 'gone' }
  | { type: 'bet'; card: string; stake: number }
  | { type: 'ready'; card: string; stake: number; on: boolean }
  /** Has put up the stake, or cannot. */
  | { type: 'locked'; match: string; ok: boolean }
  | { type: 'score'; match: string; leg: number; mine: number; theirs: number }
  | { type: 'over'; match: string; leg: number; won: boolean; mine: number; theirs: number }
  /** The answer to `still`: here, and ready to go on. */
  | { type: 'there'; match: string }
  /** Gives up, or is not playing it any more. The answer says how it ended. */
  | { type: 'quit'; match: string }
  /** Has paid out what the result says, once that is sure. */
  | { type: 'settled'; match: string };

/** What the referee tells the players' games. */
export type FromReferee =
  | { type: 'courts'; courts: CourtNews[] }
  /** Put up your stake. */
  | { type: 'lock'; match: string; card: string; court: CourtKey; stake: number; opponent: PlayerId }
  /**
   * Are you still playing this? With `leg`, it is held up for this player, and goes on with the leg after that one
   * once they answer. Without, the other one has gone.
   */
  | { type: 'still'; match: string; leg: number | null }
  /** Who won, once more? */
  | { type: 'again'; match: string }
  | ({ type: 'result' } & GameResult)
  /** No such game. */
  | { type: 'unknown'; match: string };

/**
 * The server writes down what it knows every 3 seconds. What was decided before that it may forget, and decide in
 * another way (s).
 */
const WRITTEN = 5;
/** Seconds from the moment both have put up their stake until the game starts, so that both devices know in time. */
const SOON = 2.5;
/** Seconds to put up a stake. A game takes a moment for it, so longer means that something is wrong. */
const LOCK_TIME = 10;
/** Seconds until the room lets go of somebody who is gone, and a little more, so that it has done so by then. */
const SURELY = GRACE + 5;
/** Seconds to wait for the second word on who won before asking for it. */
const SECOND_WORD = 5;
/** Seconds to get ready while others are waiting for the court. */
const TURN = 45;
/** Seconds the court is kept for somebody whose own opponent waits there. */
const OWN_TURN = 25;
/** No game takes this long (s). */
const LONGEST = 45 * 60;
/** A game is held up this often at most, for somebody who loads the page again. */
const MOST_PAUSES = 3;
/** How long a result is kept while a stake waits for its player to come back, like the room itself, and afterwards (s). */
const KEEP = 24 * 3600;
const KEEP_SETTLED = 600;
/** So many results at most, and stakes waiting to be settled, for one player and for the room. Keeps floods small. */
const MOST_RESULTS = 60;
const MOST_OPEN = 40;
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
  /** They play somebody who waits for them there. */
  own?: boolean;
  /** They have had their turn at that, so now the others are up. */
  had?: boolean;
}

interface Card {
  id: string;
  who: [PlayerId, PlayerId];
  stake: number;
  by: PlayerId | null;
  ready: PlayerId[];
  until: number | null;
}

interface Game extends GameNews {
  card: string;
  /** When they were asked for their stakes, and who has put them up. */
  asked: number;
  locked: PlayerId[];
  /** Whether each says they won, and since when the first word is there. */
  said: [boolean | null, boolean | null];
  saidAt: number;
  /** They have contradicted each other once. */
  again: boolean;
  /** What each of them says the score is. */
  told: [Points, Points];
  /** Who is out of it: 'quit' on purpose, 'left' as far as the room can tell. */
  out: ['quit' | 'left' | null, 'quit' | 'left' | null];
  /** How often it was held up. */
  pauses: number;
  /** What proves that the first or the second has won, or that nobody has. */
  proofs: [string, string, string];
}

interface Court {
  line: Waiting[];
  card: Card | null;
  game: Game | null;
  turn?: CourtNews['turn'];
}

interface Kept extends GameResult {
  at: number;
  /** Who has not settled it yet. */
  owed: PlayerId[];
}

const sportOf = (court: CourtKey): Sport => (court.startsWith('tennis') ? 'tennis' : 'basketball');
const whole = (v: unknown, most: number): number => (typeof v === 'number' && v >= 0 ? Math.min(most, Math.floor(v)) : 0);
const word = (v: unknown): string => (typeof v === 'string' && v.length <= 40 ? v : '');
const random = (): string => Math.floor(Math.random() * 36 ** 8).toString(36);
/** The court is theirs: a game against the bot that nobody else ends by stepping up. */
const plays = ({ bot }: Waiting): boolean => bot !== null && !bot.warmUp;

function botScore(v: unknown): BotScore | null {
  const b = v as Partial<BotScore> | null;
  if (!b || typeof b !== 'object') return null;
  const who = word(b.who);
  return { mine: whole(b.mine, MOST_POINTS), theirs: whole(b.theirs, MOST_POINTS), warmUp: b.warmUp === true, ...(who && { who }) };
}

/**
 * The referee for games between players: who is in line at each court, what the next two play for, the running
 * score, and who won. It holds no money. The players' games put up their stakes and pay out on its word
 * (src/game/parkSeat.ts), which is why it never says two different things about one game.
 */
class MatchReferee implements RoomPart {
  public readonly part = 'match';
  private courts: Record<CourtKey, Court> = {};
  private results: Kept[] = [];
  /** The news as last sent. */
  private told = '';

  constructor(private readonly room: RoomServices) {}

  /** Something here has a deadline. Somebody waiting alone has none. */
  public busy(): boolean {
    return this.results.some((r) => !r.sure) || Object.values(this.courts).some(({ game, card, turn }) => game !== null || Boolean(card?.until ?? turn));
  }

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

  /** Gone for long, or loading the page again. In that case joined() follows at once, before anybody can answer. */
  public left(id: PlayerId): void {
    this.decide();
    this.takeOut(id, 'left');
    this.tellAll();
  }

  /** Back in the room, maybe with a page that knows nothing of the game it was in. */
  public joined(id: PlayerId): void {
    this.decide();
    const { game } = this.gameWith(id) ?? {};
    const i = game?.players.indexOf(id) ?? -1;
    if (game?.out[i] === 'left' && game.pauses < MOST_PAUSES) {
      game.out[i] = null;
      this.holdUp(game, id);
    }
    this.tellAll();
  }

  public hear(from: PlayerId, msg: PartMessage): void {
    // First whatever is overdue, in case the server slept
    this.decide();
    const match = word(msg.match);
    switch (msg.type) {
      case 'sync':
        this.sync(from, msg);
        break;
      case 'here':
        this.here(from, msg);
        break;
      case 'gone':
        this.takeOut(from, 'quit');
        break;
      case 'bet':
        this.bet(from, msg);
        break;
      case 'ready':
        this.ready(from, msg);
        break;
      case 'locked':
        this.locked(from, match, msg.ok === true);
        break;
      case 'score':
        this.score(from, match, msg);
        break;
      case 'over':
        this.over(from, match, msg);
        break;
      case 'there':
        this.there(from, match);
        break;
      case 'quit':
        this.quit(from, match);
        break;
      case 'settled':
        this.settled(from, match);
        break;
    }
    this.callOff(from);
    this.tellAll();
  }

  public tick(): void {
    this.decide();
    this.tellAll();
  }

  // What players say

  private sync(from: PlayerId, msg: PartMessage): void {
    for (const pair of Array.isArray(msg.ended) ? msg.ended.slice(0, 5) : []) {
      if (Array.isArray(pair)) this.remember(word(pair[0]), word(pair[1]));
    }
    this.send(from, { type: 'courts', courts: this.news() });
    const { key, game: playing } = this.gameWith(from) ?? {};
    const claimed = word(msg.game);
    if (claimed && claimed !== playing?.id) this.tellEnd(from, claimed);
    if (key && playing?.at === null) {
      if (!playing.locked.includes(from)) this.askForStake(from, playing);
    } else if (key && playing && claimed !== playing.id && !playing.pause && !playing.out[playing.players.indexOf(from)]) {
      // Their game has been put away, because the connection was gone for so long
      if (playing.pauses < MOST_PAUSES) this.holdUp(playing, from);
      else this.giveUp(key, from, 'quit');
    }
    for (const result of this.results) if (result.owed.includes(from) && result.match !== claimed) this.sendResult(from, result);
  }

  private here(from: PlayerId, msg: PartMessage): void {
    const key = word(msg.court);
    if (!COURT.test(key)) return;
    let mine = this.courts[key]?.line.find((w) => w.id === from);
    if (!mine) {
      // One court at a time, and not before their last game is decided
      if (this.gameWith(from)) return;
      this.takeOut(from, 'quit');
      mine = { id: from, rank: 0, cash: 0, rides: 0, bot: null };
      (this.courts[key] ??= { line: [], card: null, game: null }).line.push(mine);
    }
    const played = plays(mine);
    Object.assign(mine, { rank: whole(msg.rank, 20), cash: whole(msg.cash, 1e9), rides: whole(msg.rides, 1e9), bot: botScore(msg.bot), own: msg.own === true });
    if (played && !plays(mine)) this.hadTurn(this.courts[key], from);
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
    this.begin(court, card);
  }

  private locked(from: PlayerId, match: string, ok: boolean): void {
    const found = this.gameById(match);
    if (!found) return this.tellEnd(from, match);
    const { key, court, game } = found;
    if (!game.players.includes(from) || game.at !== null) return;
    if (!ok) return this.finish(key, null, 'off');
    if (game.locked.includes(from)) return;
    game.locked.push(from);
    const mine = court.line.find((w) => w.id === from);
    if (mine) mine.cash = Math.max(0, mine.cash - game.stake);
    if (game.locked.length === 2) game.at = this.room.now() + SOON;
  }

  private score(from: PlayerId, match: string, msg: PartMessage): void {
    const { game } = this.gameById(match) ?? {};
    const i = game?.players.indexOf(from) ?? -1;
    if (!game || i < 0 || game.at === null || msg.leg !== game.leg) return;
    const points = [whole(msg.mine, MOST_POINTS), whole(msg.theirs, MOST_POINTS)] as const;
    game.told[i] = i === 0 ? points : [points[1], points[0]];
    // A point counts once both have it
    const [a, b] = game.told;
    game.score = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  }

  private over(from: PlayerId, match: string, msg: PartMessage): void {
    const found = this.gameById(match);
    if (!found) return this.tellEnd(from, match);
    const { key, game } = found;
    const i = game.players.indexOf(from);
    if (i < 0 || game.at === null || msg.leg !== game.leg || typeof msg.won !== 'boolean') return;
    this.score(from, match, msg);
    if (game.said[1 - i] === null) game.saidAt = this.room.now();
    game.said[i] = msg.won;
    const [a, b] = game.said;
    if (a === null || b === null) return;
    if (a !== b) return this.finish(key, a ? 0 : 1, 'played');
    if (game.again) return this.finish(key, null, 'unclear');
    // Both think they won, or both that they lost: ask once more
    this.askWhoWon(game);
  }

  /** Whoever the game was held up for is ready to go on. */
  private there(from: PlayerId, match: string): void {
    const { key, game } = this.gameById(match) ?? {};
    if (!key || !game?.players.includes(from)) return this.tellEnd(from, match);
    if (game.pause?.id !== from) return;
    // It may have been over already
    const winner = winnerWith(sportOf(key), game.score) ?? admitted(game);
    if (winner !== null) return this.finish(key, winner, 'played');
    const { score, leg } = game;
    Object.assign(game, { pause: null, leg: leg + 1, at: this.room.now() + SOON, told: [score, score], said: [null, null], again: false });
  }

  private quit(from: PlayerId, match: string): void {
    const found = this.gameById(match);
    if (found?.game.players.includes(from)) this.giveUp(found.key, from, 'quit');
    else this.tellEnd(from, match);
  }

  private settled(from: PlayerId, match: string): void {
    const result = this.results.find((r) => r.match === match);
    if (!result?.sure || !result.owed.includes(from)) return;
    result.owed = result.owed.filter((id) => id !== from);
    result.at = this.room.now();
  }

  /** The server has lost its last few seconds, but a player still knows what it said then. */
  private remember(match: string, proof: string): void {
    const found = this.gameById(match);
    const what = found?.game.proofs.indexOf(proof) ?? -1;
    if (!found || what < 0) return;
    if (what === 2) this.finish(found.key, null, 'unclear');
    else this.finish(found.key, what as 0 | 1, 'played');
  }

  // The line and the card

  /** Off every court, and out of a game if there is one. */
  private takeOut(id: PlayerId, how: 'quit' | 'left'): void {
    for (const [key, court] of Object.entries(this.courts)) {
      if (court.game?.players.includes(id)) this.giveUp(key, id, how);
      // Until their game is decided they may come back to it, and to their place
      if (!court.game?.players.includes(id)) court.line = court.line.filter((w) => w.id !== id);
      this.arrange(key);
    }
  }

  /** Somebody has had their turn with their own opponent. Once everybody has, it starts over. */
  private hadTurn({ line }: Court, id: PlayerId): void {
    for (const w of line) if (w.id === id) w.had = true;
    if (line.every((w) => !w.own || w.had)) for (const w of line) w.had = w.id === id;
  }

  /**
   * Says who is up: the first two in line, who get a card, or somebody whose own opponent waits there. `last` is the
   * game that the first two have just played.
   */
  private arrange(key: CourtKey, last?: Game): void {
    const court = this.courts[key];
    if (!court) return;
    if (!court.line.length && !court.game) {
      delete this.courts[key];
      return;
    }
    if (!court.game) {
      const place = (w: Waiting) => (plays(w) ? 0 : w.own ? 2 : 1);
      court.line.sort((a, b) => place(a) - place(b));
    }
    const [a, b] = court.line;
    const taken = court.game !== null || plays(a);
    // Two who are about to agree come first
    const next = taken || court.card ? undefined : court.line.find((w) => w.own && !w.had);
    if (!next || court.line.length < 2) court.turn = null;
    else if (court.turn?.id !== next.id) court.turn = { id: next.id, until: this.room.now() + OWN_TURN };
    if (taken || court.turn || !b || a.own || b.own) {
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

  /** Starts the game once both are ready and have the money from their last one. */
  private begin(court: Court, { id: card, who, stake, ready }: Card): void {
    if (ready.length < 2 || this.results.some((r) => !r.sure && r.owed.some((id) => who.includes(id)))) return;
    // The one who stayed on lets the newcomer have the ball
    const players: Game['players'] = [who[1], who[0]];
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
      proofs: [random(), random(), random()],
    };
    for (const id of players) this.askForStake(id, court.game);
  }

  private askForStake(id: PlayerId, { id: match, card, stake, players }: Game): void {
    const { key: court } = this.gameById(match)!;
    this.send(id, { type: 'lock', match, card, court, stake, opponent: players[players[0] === id ? 1 : 0] });
  }

  /** The game waits for somebody whose page has to start it over from the score so far. */
  private holdUp(game: Game, id: PlayerId): void {
    game.pauses++;
    game.pause = { id, until: this.room.now() + SURELY };
    this.send(id, { type: 'still', match: game.id, leg: game.leg });
  }

  private askWhoWon(game: Game): void {
    Object.assign(game, { again: true, said: [null, null], saidAt: this.room.now() });
    for (const id of game.players) this.send(id, { type: 'again', match: game.id });
  }

  private giveUp(key: CourtKey, id: PlayerId, how: 'quit' | 'left'): void {
    const { game } = this.courts[key];
    if (!game) return;
    // Before the first ball nobody has lost anything yet
    if (game.at === null || (game.leg === 0 && this.room.now() < game.at)) return this.finish(key, null, 'off');
    const i = game.players.indexOf(id);
    if (game.out[i] !== 'quit') game.out[i] = how;
    if (game.pause?.id === id) game.pause = null;
    if (game.out[1 - i]) this.finish(key, admitted(game), 'left');
    // The other one has won, if they are there to say so
    else this.send(game.players[1 - i], { type: 'still', match: game.id, leg: null });
  }

  /** Somebody has said something, so if the other one is out of their game, they have won it. */
  private callOff(there: PlayerId): void {
    const { key, game } = this.gameWith(there) ?? {};
    if (!key || !game) return;
    const i = game.players.indexOf(there) as 0 | 1;
    if (game.out[1 - i] && !game.out[i]) this.finish(key, admitted(game) ?? i, 'left');
  }

  private finish(key: CourtKey, winner: 0 | 1 | null, why: GameResult['why']): void {
    const court = this.courts[key];
    const game = court.game!;
    const { id: match, players, stake, score, locked, proofs, out } = game;
    court.game = null;
    // Whoever gave up is not in line any more. Still at the court, they get back into it at the end
    court.line = court.line.filter((w) => !out[players.indexOf(w.id)]);
    const result: Kept = {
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
      owed: [...players],
    };
    this.keep(result);
    for (const w of court.line) {
      if (!locked.includes(w.id)) continue;
      if (winner === null) w.cash += stake;
      else if (w.id === result.winner) w.cash += 2 * stake;
    }
    if (winner !== null) {
      // Those with an opponent of their own have waited for this
      for (const w of court.line) if (w.own) w.had = false;
      // Winner stays on, loser to the end of the line
      const place = (w: Waiting) => (w.id === result.winner ? -1 : players.includes(w.id) ? 1 : 0);
      court.line.sort((a, b) => place(a) - place(b));
    }
    this.arrange(key, winner === null ? undefined : game);
    // Everyone hears who won. The two who played also settle it
    if (winner === null) for (const id of players) this.sendResult(id, result);
    else this.room.sendAll({ part: this.part, type: 'result', ...resultNews(result) });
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
    for (const result of this.results) {
      if (result.sure || now - result.at < WRITTEN) continue;
      result.sure = true;
      for (const id of result.owed) this.sendResult(id, result);
    }
    for (const [key, court] of Object.entries(this.courts)) {
      if (court.game) this.checkGame(key, court.game, now);
      else if (court.turn && now > court.turn.until) {
        // They let it pass, so the court is free until somebody has played
        for (const w of court.line) if (w.id === court.turn.id) w.had = true;
        this.arrange(key);
      }
      else if (court.card?.ready.length === 2) this.begin(court, court.card);
      else if (court.card?.until && now > court.card.until) {
        // Whoever holds up the others, the newer one first
        const { ready, who } = court.card;
        const slow = ready.includes(who[1]) ? who[0] : who[1];
        court.line.push(...court.line.splice(court.line.findIndex((w) => w.id === slow), 1));
        this.arrange(key);
      }
    }
    this.results = this.results.filter((r) => now - r.at < (r.stake && r.owed.length ? KEEP : KEEP_SETTLED));
  }

  private checkGame(key: CourtKey, game: Game, now: number): void {
    if (game.at === null) {
      if (now - game.asked > LOCK_TIME) this.finish(key, null, 'off');
      return;
    }
    if (now - game.at > LONGEST) return this.finish(key, null, 'unclear');
    if (game.pause && now > game.pause.until) return this.giveUp(key, game.pause.id, 'left');
    const [a, b] = game.said;
    if ((a === null) === (b === null)) return;
    // Only one of them has said who won
    const quiet = a === null ? 0 : 1;
    const waited = now - game.saidAt;
    if (waited > SURELY) {
      // The other one is there and says nothing
      const winner = admitted(game);
      this.finish(key, winner, winner === null ? 'unclear' : 'played');
    } else if (waited > SECOND_WORD && !game.again) {
      game.again = true;
      this.send(game.players[quiet], { type: 'again', match: game.id });
    }
  }

  // Telling

  /** How a game ended, for somebody who still thinks it is on. */
  private tellEnd(to: PlayerId, match: string): void {
    const result = this.results.find((r) => r.match === match && r.players.includes(to));
    if (result) this.sendResult(to, result);
    else this.send(to, { type: 'unknown', match });
  }

  private sendResult(to: PlayerId, result: Kept): void {
    this.send(to, { type: 'result', ...resultNews(result) });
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
    return Object.entries(this.courts).map(([court, { line, card, game, turn }]) => ({
      court,
      line: line.map(({ id, rank, own }) => ({ id, rank, ...(own && { own }) })),
      bot: game ? null : (line[0]?.bot ?? null),
      turn: turn ?? null,
      card: card && {
        id: card.id,
        stake: card.stake,
        by: card.by,
        ready: card.ready,
        bets: this.betsFor(line[0], line[1]),
        rides: line.slice(0, 2).map((w) => Math.max(0, MONEY.ridesBeforeBets - w.rides)),
        until: card.until,
      },
      game: game && { id: game.id, players: game.players, stake: game.stake, at: game.at, score: game.score, leg: game.leg, pause: game.pause },
    }));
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
    return `${Math.floor(this.room.now() * 1000).toString(36)}-${random()}`;
  }
}

/** The winner, if one of them says they lost and the other does not. Nobody claims a loss that was none. */
function admitted({ said: [a, b] }: Game): 0 | 1 | null {
  if (a === false && b !== false) return 1;
  return b === false && a !== false ? 0 : null;
}

const resultNews = ({ match, court, players, stake, winner, why, score, proof, sure }: Kept): GameResult => ({ match, court, players, stake, winner, why, score, proof, sure });

export const matchReferee: RoomPartMaker = (room) => new MatchReferee(room);
