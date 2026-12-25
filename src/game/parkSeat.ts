import { afterGame, parkPoints, rankOf } from '../data/parkRanks';
import type { BotScore, CardNews, CourtKey, CourtNews, FromReferee, GameNews, GameResult, ToReferee } from '../net/matches';
import type { PlayerId } from '../net/protocol';
import type { RoomClient, RoomState } from '../net/room';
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
  /** The player walked out on it: closed the page or left the room with the other one still there. */
  left: boolean;
  /** Milliseconds since 1970. */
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
  score: [number, number] | null;
  /** It was cut off before, on this visit or an earlier one, and has only now been settled. */
  late: boolean;
}

/** What the seat needs from the rest of the game. */
export interface SeatDeps {
  room: Pick<RoomClient, 'state' | 'code' | 'me' | 'others' | 'send' | 'on' | 'onChange'>;
  wallet: Pick<ProfileStore, 'me' | 'spend' | 'earn' | 'change' | 'on'>;
  /** Seconds, on this device. */
  clock(): number;
  /** Something written down on the device. Null when there is nothing. */
  notes: { read(): string | null; write(text: string): void };
  /** Asks a room the player is not in how a game ended. 'later' when it cannot be reached now. */
  ask(room: string, match: string): Promise<GameResult | 'unknown' | 'later'>;
  ended(end: GameEnd): void;
}

/** Seconds between two signs of life. The referee gives up on somebody after 30 without one. */
const BEAT = 4;
/** Seconds to wait before asking about a game that was cut off, the first time and after that. */
const ASK_AFTER = [8, 20, 60, 300];
/** After this long nobody will know any more how a game ended (ms). */
const FORGOTTEN = 7 * 24 * 3600 * 1000;
const MOST_CLOSED = 30;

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
  private bot: BotScore | null = null;
  private slips: Slip[];
  /** The games being played on this page. The others were cut off. */
  private readonly live = new Set<string>();
  /** Games already settled, so that nothing is paid twice. */
  private readonly closed: string[] = [];
  /** What the player said Ready to. */
  private agreed: { card: string; stake: number } | null = null;
  private lastWord: { match: string; won: boolean; mine: number; theirs: number } | null = null;
  /** Something the referee should know has changed. */
  private changed = true;
  private toldAt = -Infinity;
  private asked = 0;
  private askAt: number;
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

  /** The game they are in, from the moment they have put up their stake. */
  public get game(): GameNews | null {
    const game = this.table?.game;
    return game && this.live.has(game.id) ? game : null;
  }

  /** Stakes on games that were cut off, until it is known how those ended. */
  public get pending(): readonly Slip[] {
    return this.slips.filter((s) => s.stake > 0 && !this.live.has(s.match));
  }

  /** Call every frame. */
  public update(): void {
    const { room, clock } = this.deps;
    const now = clock();
    if (this.court && room.state === 'online' && (this.changed || now - this.toldAt > BEAT)) this.sayHere(now);
    if (this.slips.length && now > this.askAt) void this.askAbout(now);
  }

  /** Gets in line at a court. */
  public come(court: CourtKey): void {
    if (this.court === court) return;
    this.court = court;
    this.changed = true;
  }

  /** Leaves the line. */
  public go(): void {
    if (!this.court) return;
    this.court = null;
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

  public score(match: string, mine: number, theirs: number): void {
    if (this.live.has(match)) this.send({ type: 'score', match, mine, theirs });
  }

  /** The game on this device is over. The referee compares it with what the other one says. */
  public over(match: string, won: boolean, mine: number, theirs: number): void {
    if (!this.live.has(match)) return;
    this.lastWord = { match, won, mine, theirs };
    this.send({ type: 'over', ...this.lastWord });
  }

  /** Gives up the game that is on. */
  public quit(match: string): void {
    if (this.live.has(match)) this.send({ type: 'quit', match });
  }

  /** The page is closing, or was brought back after all. */
  public pageCloses(closing: boolean): void {
    const { room } = this.deps;
    for (const slip of this.slips) {
      if (!this.live.has(slip.match)) continue;
      const opponent = room.others.get(slip.opponent.id);
      slip.left = closing && slip.started && room.state === 'online' && opponent !== undefined && opponent.silence < BEAT;
    }
    if (this.live.size) this.keep();
  }

  private sayHere(now: number): void {
    const { me } = this.deps.wallet;
    this.changed = false;
    this.toldAt = now;
    this.send({
      type: 'here',
      court: this.court!,
      cash: me.cash,
      rides: me.rides.count,
      rank: rankOf(parkPoints(me)),
      bot: this.bot,
      game: this.slips.find((s) => this.live.has(s.match))?.match ?? null,
    });
  }

  private hear(msg: FromReferee): void {
    switch (msg.type) {
      case 'courts':
        this.courts = new Map(msg.courts.map((c) => [c.court, c]));
        for (const slip of this.slips) {
          const game = this.courts.get(slip.court)?.game;
          if (slip.started || game?.id !== slip.match || game.at === null) continue;
          slip.started = true;
          this.keep();
        }
        return;
      case 'lock':
        return this.lock(msg);
      case 'again':
        if (this.lastWord?.match === msg.match) this.send({ type: 'over', ...this.lastWord });
        return;
      case 'result':
        if (!msg.players.includes(this.deps.room.me)) return;
        this.settle(msg);
        return this.send({ type: 'settled', match: msg.match });
      case 'unknown': {
        const slip = this.slips.find((s) => s.match === msg.match);
        if (slip) this.nobodyKnows(slip);
      }
    }
  }

  /** Both are ready: the stake leaves the player's money. Asked again for the same game, it is not taken twice. */
  private lock({ match, card, court, stake, opponent }: FromReferee & { type: 'lock' }): void {
    const { room, wallet } = this.deps;
    if (!this.slips.some((s) => s.match === match) && !this.closed.includes(match) && room.code) {
      const agreed = this.court === court && this.agreed?.card === card && this.agreed.stake === stake;
      if (agreed && wallet.spend(stake, 'bet')) {
        const name = room.others.get(opponent)?.card.name ?? 'your friend';
        this.slips.push({ match, room: room.code, court, stake, opponent: { id: opponent, name }, started: false, left: false, at: Date.now() });
        this.live.add(match);
        this.agreed = null;
        this.keep();
        this.changed = true;
      }
    }
    this.send({ type: 'locked', match, ok: this.live.has(match) });
  }

  private settle({ match, players, winner, why, score }: GameResult): void {
    const slip = this.slips.find((s) => s.match === match);
    if (!slip) return;
    const { me } = this.deps.room;
    this.close(slip, winner === null ? null : winner === me, why, players[0] === me ? score : [score[1], score[0]]);
  }

  /** The room has forgotten the game, so nobody can say who won. */
  private nobodyKnows(slip: Slip): void {
    // Whoever walked out on a game does not get the stake back for it
    this.close(slip, slip.left ? false : null, 'unclear', null);
  }

  private close(slip: Slip, won: boolean | null, why: GameResult['why'], score: [number, number] | null): void {
    const { wallet, ended } = this.deps;
    const { match, court, stake, opponent } = slip;
    const late = !this.live.delete(match);
    this.slips = this.slips.filter((s) => s !== slip);
    this.closed.push(match);
    if (this.closed.length > MOST_CLOSED) this.closed.shift();
    this.keep();
    if (won === null) wallet.earn(stake, 'refund');
    else {
      if (won) wallet.earn(2 * stake, 'bet');
      const which = court.startsWith('tennis') ? 'tennis' : 'hoops';
      wallet.change({ [which]: afterGame(wallet.me[which], won, true) });
    }
    this.changed = true;
    ended({ match, court, opponent, won, why, stake, score, late });
  }

  private roomChanged(state: RoomState): void {
    const { room } = this.deps;
    const before = this.was;
    this.was = state;
    if (state === 'online') {
      this.send({ type: 'sync' });
      for (const slip of this.slips) {
        // Played on a page that was closed since
        if (slip.room === room.code && !this.live.has(slip.match)) this.send({ type: 'quit', match: slip.match });
      }
      // It may have got lost with the connection
      if (this.lastWord && this.live.has(this.lastWord.match)) this.send({ type: 'over', ...this.lastWord });
      this.changed = true;
    } else if (state === 'solo') {
      this.courts = new Map();
      this.agreed = null;
      for (const slip of this.slips) {
        // Leaving on purpose gives up the game. Only the referee knows whether the other one had left before
        if (this.live.delete(slip.match)) slip.left = before === 'online' && slip.started;
      }
      this.keep();
      this.askAt = Math.max(this.askAt, this.deps.clock() + ASK_AFTER[0]);
    }
  }

  /** Finds out how a game ended that was cut off. */
  private async askAbout(now: number): Promise<void> {
    const slip = this.slips.find((s) => !this.live.has(s.match));
    this.askAt = now + ASK_AFTER[Math.min(++this.asked, ASK_AFTER.length - 1)];
    if (!slip) return;
    const { room, ask } = this.deps;
    // Nothing at stake: whoever closes the page gives up
    if (!slip.stake) return this.close(slip, slip.started ? false : null, 'left', null);
    if (room.code === slip.room) {
      if (room.state === 'online') this.send({ type: 'quit', match: slip.match });
      return;
    }
    const answer = await ask(slip.room, slip.match);
    if (!this.slips.includes(slip)) return;
    if (typeof answer === 'object') this.settle(answer);
    else if (answer === 'unknown' || Date.now() - slip.at > FORGOTTEN) this.nobodyKnows(slip);
  }

  private keep(): void {
    this.deps.notes.write(JSON.stringify({ me: this.deps.room.me, slips: this.slips }));
  }

  private send(msg: ToReferee): void {
    this.deps.room.send({ part: 'match', ...msg });
  }
}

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
