import { afterGame, parkPoints, rankOf } from '../data/parkRanks';
import type { Points } from '../data/parkRules';
import type { BotScore, CardNews, CourtKey, CourtNews, FromReferee, GameNews, GameResult, ToReferee } from '../net/matches';
import type { PlayerId } from '../net/protocol';
import type { OtherPlayer, RoomClient, RoomState } from '../net/room';
import type { Answer } from '../net/visit';
import type { ProfileStore } from './profile';

/** A game this player has put a stake on, kept on the device until it is settled, even when the page closes. */
export interface Slip {
  match: string;
  /** The code of the room it is played in. */
  room: string;
  court: CourtKey;
  stake: number;
  opponent: { id: PlayerId; name: string };
  /** Both have put up their stake, so leaving now loses the game. */
  started: boolean;
  /** The other one was there when this was written down. Whoever goes away then has walked out on them. */
  left: boolean;
  /** What the player gets, once the game is over and the referee has said how. */
  due: number | null;
  /** When this was written down last, in milliseconds since 1970. */
  at: number;
}

/** How a game ended for this player. */
export interface GameEnd {
  match: string;
  court: CourtKey;
  opponent: Slip['opponent'];
  /** Null when there is no winner, and the stake is back. */
  won: boolean | null;
  why: GameResult['why'];
  stake: number;
  /** The player's own points first. Null when nobody knows them. */
  score: Points | null;
  /** It was cut off before, on this visit or an earlier one, and has only now been settled. */
  late: boolean;
}

/** What the seat needs from the rest of the game. */
export interface SeatDeps {
  room: Pick<RoomClient, 'state' | 'code' | 'me' | 'others' | 'send' | 'join' | 'on' | 'onChange'>;
  wallet: Pick<ProfileStore, 'me' | 'spend' | 'earn' | 'change' | 'on'>;
  /** Seconds, on this device. */
  clock(): number;
  /** Something written down on the device. Null when there is nothing. */
  notes: { read(): string | null; write(text: string): void };
  /** Asks a room the player is not in how a game ended. */
  ask(room: string, match: string): Promise<Answer>;
  /** Nothing covers the game, so that it can go on after the page was loaded again. */
  canPlay(): boolean;
  ended(end: GameEnd): void;
}

/** How often a slip is written down again while its game is on (s). */
const WRITE_EVERY = 5;
/** Coming back this soon after the page went away, the game may still be on (ms). */
const JUST_NOW = 60_000;
/** Seconds to wait before asking about a game that was cut off, the first time and after that. */
const ASK_AFTER = [6, 20, 60, 300];
/** After this long the room has forgotten how a game ended (ms). */
const FORGOTTEN = 24 * 3600 * 1000;
/** So many settled games are remembered. */
const MOST_CLOSED = 20;

/**
 * The player's side of the talks with the referee (src/net/matches.ts): where they are in line, what they agreed
 * to play for, and their stake. The stake leaves their money when both are ready, and comes back, doubled or not
 * at all, only on the referee's word.
 */
export class ParkSeat {
  /** What the referee last said about each court where somebody is. */
  public courts: ReadonlyMap<CourtKey, CourtNews> = new Map();
  /** The court where this player is in line. */
  public court: CourtKey | null = null;
  /** They are there for somebody who waits for them, and not for the others in line. */
  private own = false;
  private bot: BotScore | null = null;
  private slips: Slip[];
  /** The games being played on this page. The others were cut off. */
  private readonly live = new Set<string>();
  /** Games settled on this page, so that nothing is paid twice. */
  private readonly closed: string[] = [];
  /** What the referee said about the last few games, and how that can be proved to it. */
  private readonly proofs = new Map<string, string>();
  /** What the player said Ready to. */
  private agreed: { card: string; stake: number } | null = null;
  private lastWord: { match: string; leg: number; won: boolean; mine: number; theirs: number } | null = null;
  /** Given up here. The referee may not have heard it yet. */
  private gaveUp: string | null = null;
  /** The referee wants to know whether this game is still being played. */
  private question: { match: string; leg: number | null } | null = null;
  /** A game that was held up goes on only after this leg. */
  private heldUp: { match: string; leg: number } | null = null;
  /** Something the referee should know has changed. */
  private changed = true;
  private asked = 0;
  private askAt: number;
  private writeAt = 0;
  private rejoined = false;
  private was: RoomState;

  constructor(private readonly deps: SeatDeps) {
    const { room, wallet } = deps;
    this.slips = readSlips(deps.notes.read(), room.me);
    this.askAt = deps.clock() + ASK_AFTER[0];
    this.was = room.state;
    // Other players can send anything under this name. The referee's messages come from nobody
    room.on('match', (msg, from) => from === null && this.hear(msg as unknown as FromReferee));
    room.onChange((change) => change.type === 'state' && this.roomChanged(change.state));
    wallet.on(() => (this.changed = true));
  }

  /** The court they are at, as the referee sees it. */
  public get table(): CourtNews | null {
    return (this.court && this.courts.get(this.court)) || null;
  }

  /** The card of the next game, when they are one of the two. */
  public get card(): CardNews | null {
    const table = this.table;
    return table?.line.slice(0, 2).some((w) => w.id === this.deps.room.me) ? table.card : null;
  }

  /** The court of the game they are in. */
  public get gameCourt(): CourtKey | null {
    return this.slips.length ? (this.slips.find((s) => this.live.has(s.match))?.court ?? null) : null;
  }

  /** The game they are in, from the moment they have put up their stake. */
  public get game(): GameNews | null {
    const court = this.gameCourt;
    const game = court && this.courts.get(court)?.game;
    if (!game || !this.live.has(game.id)) return null;
    return this.heldUp?.match === game.id && game.leg <= this.heldUp.leg ? null : game;
  }

  /** A game from before the page was loaded again is waiting for them. */
  public get wanted(): boolean {
    return this.question !== null && !this.live.has(this.question.match);
  }

  /** Whether a game is still going on here. Not once it is settled, or cut off because the player left the room. */
  public plays(match: string): boolean {
    return this.live.has(match);
  }

  /** Games that were cut off, until it is known how they ended. */
  public get pending(): readonly Slip[] {
    return this.slips.filter((s) => s.due === null && !this.live.has(s.match));
  }

  /** Call every frame. While the page is in the background nothing calls it, and nothing is answered. */
  public update(): void {
    const { room, clock } = this.deps;
    if (this.court && this.changed && room.state === 'online') this.sayHere();
    if (this.question) this.answer(this.question);
    if (!this.slips.length) return;
    const now = clock();
    if (now > this.writeAt) this.writeDown(now);
    if (room.state === 'solo' && !this.rejoined) this.rejoin();
    if (now > this.askAt) void this.askAbout(now);
  }

  /** Gets in line at a court. `own`: only to play somebody who waits for them there. */
  public come(court: CourtKey, own = false): void {
    if (this.court === court && this.own === own) return;
    this.court = court;
    this.own = own;
    this.changed = true;
  }

  /** Whether the court is somebody else's right now, so that the player's own opponent has to wait. */
  public taken(court: CourtKey): boolean {
    const news = this.courts.get(court);
    if (!news) return false;
    const { me } = this.deps.room;
    const { game, card, turn, bot, line } = news;
    if (game || card) return true;
    return bot && !bot.warmUp ? line[0].id !== me : turn !== null && turn.id !== me;
  }

  /** Leaves the line. */
  public go(): void {
    if (!this.court) return;
    this.court = null;
    this.own = false;
    this.bot = null;
    this.agreed = null;
    this.send({ type: 'gone' });
  }

  /** Tells the others about a game against the bot, or that it is over. */
  public playsBot(bot: BotScore | null): void {
    this.bot = bot;
    this.changed = true;
  }

  public bet(stake: number): void {
    const { card } = this;
    if (card) this.send({ type: 'bet', card: card.id, stake });
  }

  /** Ready to play for the amount on the card, or not any more. */
  public ready(on: boolean): void {
    const { card } = this;
    if (!card) return;
    this.agreed = on ? { card: card.id, stake: card.stake } : null;
    this.send({ type: 'ready', card: card.id, stake: card.stake, on });
  }

  public score(match: string, leg: number, mine: number, theirs: number): void {
    if (this.live.has(match)) this.send({ type: 'score', match, leg, mine, theirs });
  }

  /** The game on this device is over. The referee compares it with what the other one says. */
  public over(match: string, leg: number, won: boolean, mine: number, theirs: number): void {
    if (!this.live.has(match)) return;
    this.lastWord = { match, leg, won, mine, theirs };
    this.send({ type: 'over', ...this.lastWord });
  }

  /** Gives up the game that is on. */
  public quit(match: string): void {
    if (!this.live.has(match)) return;
    this.gaveUp = match;
    this.send({ type: 'quit', match });
  }

  /**
   * The connection has been gone for so long that the game is over here. If the room still has it on once the player
   * is back, it asks, and the game goes on from the score so far.
   */
  public putAway(match: string): void {
    this.live.delete(match);
  }

  /** The page was in the background, long enough maybe for the room to take the player out of the line. */
  public wake(): void {
    if (this.deps.room.state === 'online') this.sync();
  }

  private sayHere(): void {
    const { me } = this.deps.wallet;
    this.changed = false;
    // The money for the last game is on its way
    const cash = this.slips.reduce((sum, s) => sum + (s.due ?? 0), me.cash);
    this.send({ type: 'here', court: this.court!, cash, rides: me.rides.count, rank: rankOf(parkPoints(me)), bot: this.bot, own: this.own });
  }

  /** Asks what is going on, and says what the server may have forgotten. */
  private sync(): void {
    const live = this.slips.find((s) => this.live.has(s.match))?.match ?? null;
    this.send({ type: 'sync', game: live, ended: [...this.proofs].slice(-3) });
    if (live && live === this.gaveUp) this.send({ type: 'quit', match: live });
    else if (live && live === this.lastWord?.match) this.send({ type: 'over', ...this.lastWord });
    this.changed = true;
  }

  private hear(msg: FromReferee): void {
    switch (msg.type) {
      case 'courts':
        this.courts = new Map(msg.courts.map((c) => [c.court, c]));
        for (const slip of this.slips) {
          const game = this.courts.get(slip.court)?.game;
          if (slip.started || game?.id !== slip.match || game.at === null) continue;
          slip.started = true;
          this.writeAt = 0;
        }
        return;
      case 'lock':
        return this.lock(msg);
      case 'still':
        this.question = msg;
        return;
      case 'again':
        if (this.lastWord?.match === msg.match) this.send({ type: 'over', ...this.lastWord });
        return;
      case 'result':
        if (msg.players.includes(this.deps.room.me)) this.settle(msg);
        return;
      case 'unknown': {
        const slip = this.slips.find((s) => s.match === msg.match);
        if (slip) this.callOff(slip);
      }
    }
  }

  /** Both are ready: the stake leaves the player's money. Asked again for the same game, it is not taken twice. */
  private lock({ match, card, court, stake, opponent }: FromReferee & { type: 'lock' }): void {
    const { room, wallet } = this.deps;
    const known = this.slips.some((s) => s.match === match) || this.closed.includes(match);
    const agreed = this.court === court && this.agreed?.card === card && this.agreed.stake === stake;
    if (!known && agreed && room.code && wallet.spend(stake, 'bet')) {
      const name = room.others.get(opponent)?.card.name ?? 'your friend';
      this.slips.push({ match, room: room.code, court, stake, opponent: { id: opponent, name }, started: false, left: false, due: null, at: Date.now() });
      this.live.add(match);
      this.agreed = null;
      this.lastWord = null;
      this.keep();
    }
    this.send({ type: 'locked', match, ok: this.live.has(match) });
  }

  /** Still playing it, also after the page was loaded again, once nothing covers the game. */
  private answer({ match, leg }: { match: string; leg: number | null }): void {
    if (match === this.gaveUp || !this.slips.some((s) => s.match === match)) this.send({ type: 'quit', match });
    else if (!this.deps.canPlay()) return;
    else {
      this.live.add(match);
      if (leg !== null) this.heldUp = { match, leg };
      this.send({ type: 'there', match });
    }
    this.question = null;
  }

  /** The referee says how a game ended: first the news, and once the server cannot forget it any more, the money. */
  private settle({ match, players, winner, why, score, proof, sure }: GameResult): void {
    const slip = this.slips.find((s) => s.match === match);
    if (slip) {
      const { me } = this.deps.room;
      this.proofs.set(match, proof);
      this.end(slip, winner === null ? null : winner === me, why, players[0] === me ? score : [score[1], score[0]]);
      if (sure) this.payOut(slip);
    }
    if (sure) this.send({ type: 'settled', match });
  }

  /** The referee never heard of the game, or lost it when the server started over. The other one is told the same. */
  private callOff(slip: Slip): void {
    this.end(slip, null, 'unclear', null);
    this.payOut(slip);
  }

  /** The room itself is gone, and with it whoever knew. Walking out on a game is not worth the stake even then. */
  private nobodyKnows(slip: Slip): void {
    this.end(slip, slip.left ? false : null, 'unclear', null);
    this.payOut(slip);
  }

  private end(slip: Slip, won: boolean | null, why: GameResult['why'], score: Points | null): void {
    const { wallet, ended } = this.deps;
    const { match, court, stake, opponent } = slip;
    const known = slip.due !== null;
    slip.due = won === null ? stake : won ? 2 * stake : 0;
    const late = !this.live.delete(match);
    this.keep();
    this.changed = true;
    if (known) return;
    const which = court.startsWith('tennis') ? 'tennis' : 'hoops';
    if (won !== null) wallet.change({ [which]: afterGame(wallet.me[which], won, true) });
    ended({ match, court, opponent, won, why, stake, score, late });
  }

  private payOut(slip: Slip): void {
    const { stake, due, match } = slip;
    this.slips = this.slips.filter((s) => s !== slip);
    this.closed.push(match);
    if (this.closed.length > MOST_CLOSED) this.proofs.delete(this.closed.shift()!);
    this.keep();
    this.deps.wallet.earn(due!, due === stake ? 'refund' : 'bet');
  }

  private roomChanged(state: RoomState): void {
    const before = this.was;
    this.was = state;
    if (state === 'lost') return;
    // First the referee has its say
    this.askAt = Math.max(this.askAt, this.deps.clock() + ASK_AFTER[0]);
    if (state === 'online') this.sync();
    if (state !== 'solo') return;
    this.courts = new Map();
    this.agreed = null;
    this.question = null;
    this.rejoined = true;
    for (const slip of this.slips) {
      // Leaving on purpose gives up the game. Only the referee knows whether the other one had left before
      if (this.live.delete(slip.match)) slip.left = before === 'online' && slip.started;
    }
    if (this.slips.length) this.keep();
  }

  /** Writes down that the game is still on, in case the page goes away without a word. */
  private writeDown(now: number): void {
    this.writeAt = now + WRITE_EVERY;
    const { room } = this.deps;
    let live = false;
    for (const slip of this.slips) {
      if (!this.live.has(slip.match)) continue;
      const other = room.others.get(slip.opponent.id);
      slip.left = slip.started && room.state === 'online' && other !== undefined && !isGone(other);
      slip.at = Date.now();
      live = true;
    }
    if (live) this.keep();
  }

  /** The page was loaded again in the middle of a game: back into its room, where the other one is waiting. */
  private rejoin(): void {
    this.rejoined = true;
    const slip = this.slips.find((s) => s.started && Date.now() - s.at < JUST_NOW);
    if (slip) void this.deps.room.join(slip.room);
  }

  /** Finds out how a game ended that was cut off. */
  private async askAbout(now: number): Promise<void> {
    const slip = this.slips.find((s) => !this.live.has(s.match));
    this.askAt = now + ASK_AFTER[Math.min(++this.asked, ASK_AFTER.length - 1)];
    if (!slip) return;
    const { room, ask } = this.deps;
    // Nothing at stake: whoever goes away gives up
    if (!slip.stake) {
      this.end(slip, slip.started ? false : null, 'left', null);
      return this.payOut(slip);
    }
    if (room.code === slip.room) {
      if (room.state === 'online' && this.question?.match !== slip.match) this.send({ type: 'quit', match: slip.match });
      return;
    }
    const answer = await ask(slip.room, slip.match);
    if (!this.slips.includes(slip) || this.live.has(slip.match)) return;
    if (typeof answer === 'object') this.settle(answer);
    else if (answer === 'unknown') this.callOff(slip);
    else if (answer === 'missing' || Date.now() - slip.at > FORGOTTEN) this.nobodyKnows(slip);
  }

  private keep(): void {
    this.deps.notes.write(JSON.stringify({ me: this.deps.room.me, slips: this.slips }));
  }

  private send(msg: ToReferee): void {
    this.deps.room.send({ part: 'match', ...msg });
  }
}

/** Whether somebody's game is in the background, or their connection is gone. */
export const isGone = ({ away, lost }: Pick<OtherPlayer, 'away' | 'lost'>): boolean => away || lost;

/** Reads the slips written down before, if they are this player's. */
function readSlips(text: string | null, me: PlayerId): Slip[] {
  try {
    const saved = JSON.parse(text ?? 'null') as { me?: unknown; slips?: unknown } | null;
    if (saved?.me !== me || !Array.isArray(saved.slips)) return [];
    return (saved.slips as Slip[]).filter(
      (s) => typeof s?.match === 'string' && typeof s.room === 'string' && typeof s.court === 'string' && Number.isSafeInteger(s.stake) && s.stake >= 0
    );
  } catch {
    return [];
  }
}
