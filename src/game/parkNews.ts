import type { CourtKey, CourtNews, GameResult } from '../net/matches';
import type { GameContext } from './context';
import { dollars } from './dom';
import { lineCard } from './parkCards';
import type { GameEnd, ParkSeat } from './parkSeat';
import type { ParkCourt } from './parkSpots';
import type { ParkWords } from './parkWords';
import type { Sport } from './sportMatch';

/** How long a line stays, and how long until the next one about the same person at the same court (s). */
const STAYS = 12;
const AGAIN = 90;
const DOT = '#e89b3c';

/** What goes on at the courts, for somebody who is not there: who has next, who won, and what became of a stake. */
export class ParkNews {
  private courts: ReadonlyMap<CourtKey, CourtNews> = new Map();
  private line: { el: HTMLElement; left: number } | null = null;
  /** When it last said that somebody has next. */
  private readonly told = new Map<string, number>();
  private time = 0;
  private busy = false;

  constructor(
    private readonly ctx: GameContext,
    private readonly seat: ParkSeat,
    private readonly words: ParkWords,
    private readonly places: ReadonlyMap<CourtKey, ParkCourt>,
    private readonly goTo: (court: ParkCourt) => void
  ) {
    ctx.room.on('match', (msg, from) => {
      if (from === null && msg.type === 'result') this.tellResult(msg as unknown as GameResult);
    });
  }

  public update(dt: number): void {
    this.time += dt;
    if (this.line && (this.line.left -= dt) < 0) this.clear();
  }

  /** Looks at who is where. `busy` while the player is in a game, `at` is the court they are at. */
  public look(busy: boolean, at: ParkCourt | null): void {
    const before = this.courts;
    this.busy = busy;
    this.courts = this.seat.courts;
    if (this.courts === before) return;
    const { ctx, time, told } = this;
    for (const court of this.places.values()) {
      const { line = [], bot = null } = this.courts.get(court.key) ?? {};
      const [first] = line;
      const waits = line.length === 1 && first.id !== ctx.room.me && !first.own;
      ctx.dots.set(`park ${court.key}`, waits ? { x: court.x, z: court.z, color: DOT, label: `${this.words.nameOf(first.id)} has next` } : null);
      const about = waits ? `${first.id} ${court.key}` : '';
      if (!waits || bot || before.get(court.key)?.line.length || time - (told.get(about) ?? -AGAIN) < AGAIN) continue;
      told.set(about, time);
      ctx.others.say(first.id, 'I got next');
      if (busy || at === court) continue;
      ctx.audio.playPing();
      this.say(court.sport, `${this.words.nameOf(first.id)} has next at ${court.place}`, { text: 'GPS', act: () => this.goTo(court) });
    }
  }

  /** A line above the driving controls, for a while. */
  public say(sport: Sport, text: string, button: { text: string; act: () => void } | null = null): void {
    this.clear();
    this.line = { el: lineCard(sport, text, button), left: STAYS };
    this.ctx.hud.add('cards', 41, this.line.el);
  }

  public clear(): void {
    this.line?.el.remove();
    this.line = null;
  }

  /** A game that was cut off has been settled, maybe only the next day. */
  public tellLate({ court, won, stake, opponent: { name } }: GameEnd): void {
    const text = won
      ? `You won your last game against ${name}${stake ? `: ${dollars(2 * stake)}` : ''}`
      : won === false
        ? `You left your last game, so ${name} won${stake ? ` the ${dollars(2 * stake)}` : ''}`
        : stake
          ? `Your last game against ${name} had no winner. Your ${dollars(stake)} is back.`
          : null;
    if (text) this.say(this.places.get(court)?.sport ?? 'basketball', text);
  }

  private tellResult({ players, winner, stake, score, court }: GameResult): void {
    if (winner === null || this.busy || players.includes(this.ctx.room.me)) return;
    const won = players.indexOf(winner);
    const takes = stake ? ` and takes ${dollars(2 * stake)}` : '';
    this.ctx.toast(`${this.words.nameOf(winner)} beats ${this.words.nameOf(players[1 - won])} ${score[won]} – ${score[1 - won]} at ${this.places.get(court)?.place ?? 'the park'}${takes}`, 3.5);
  }
}
