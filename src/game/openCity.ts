import { isCity } from '../net/protocol';
import type { LeaveReason, RoomClient } from '../net/room';
import { readChoice, saveChoice } from './savedChoice';

const SWITCH = 'revere_open_city';
const LAST = 'revere_last_city';
/** Loading the page again leads back to the same people for this long, which is about how long a place is kept (s). */
const KEPT = 100;
/** How often that is written down (s). */
const NOTE_EVERY = 20;
/** After leaving a room of friends, or not getting into one (s). */
const SOON = 1.5;
/** When there was no answer: how long to wait before the next try, longer each time (s). */
const LATER = [20, 60, 300, 900];

interface CityDeps {
  room: RoomClient;
  /** Asks the server for a room of the open city with a free place. */
  find(): Promise<string | null>;
  /** Whether now is a good moment to come in. */
  ready(): boolean;
  /** Something the Friends page shows has changed. */
  changed(): void;
}

/**
 * The open city: whoever plays drives around with the others who are playing, without a link or a code. It is a room like any other
 * (src/net/room.ts), only that the server picks it. The player is in it whenever they are in no room of friends, unless they switch it off.
 */
export class OpenCity {
  /** Whether the player wants to meet others. */
  public on = readChoice(SWITCH) !== 'off';
  /** On the way in. */
  public looking = false;
  /** Until the next try (s). */
  private due = Infinity;
  private misses = 0;
  private sinceNote = 0;

  constructor(private readonly deps: CityDeps) {
    deps.room.onChange((change) => {
      if (change.type !== 'state' || this.looking) return;
      if (change.state === 'solo') this.alone(change.why);
      else if (this.here) this.note();
    });
  }

  /** Whether the player is in it right now. */
  public get here(): boolean {
    const { state, code } = this.deps.room;
    return (state === 'online' || state === 'lost') && isCity(code);
  }

  /** In as soon as it can be. */
  public start(): void {
    this.due = 0;
    this.misses = 0;
  }

  public set(on: boolean): void {
    this.on = on;
    saveChoice(SWITCH, on ? 'on' : 'off');
    if (on) this.start();
    else if (isCity(this.deps.room.code)) this.deps.room.leave();
    this.deps.changed();
  }

  public update(dt: number): void {
    const { room, ready } = this.deps;
    if (this.here) {
      this.sinceNote += dt;
      if (this.sinceNote > NOTE_EVERY) this.note();
    }
    if (!this.on || this.looking || room.state !== 'solo') return;
    this.due -= dt;
    if (this.due <= 0 && ready()) void this.enter();
  }

  private async enter(): Promise<void> {
    const { room, find, changed } = this.deps;
    this.looking = true;
    changed();
    let result: Awaited<ReturnType<RoomClient['join']>> = 'unreachable';
    // Somebody else may take the last place on the way there
    for (let tries = 0; tries < 3; tries++) {
      const code = (tries === 0 && lastCity()) || (await find());
      // Meanwhile the player went to friends, or thought better of it
      if (room.state !== 'solo' || !this.on) break;
      if (!code) break;
      result = await room.join(code);
      if (result !== 'full') break;
    }
    this.looking = false;
    if (result === 'joined') {
      this.misses = 0;
      if (this.on) this.note();
      else room.leave();
    } else if (result === 'outdated') this.due = Infinity;
    else this.miss();
    changed();
  }

  private alone(why?: LeaveReason): void {
    // The same player is in from another tab or phone. Coming back in here would throw them out there
    if (why === 'elsewhere' || why === 'outdated') this.due = Infinity;
    else if (why === 'unreachable' || why === 'updating') this.miss();
    else this.due = SOON;
  }

  private miss(): void {
    this.due = LATER[Math.min(this.misses++, LATER.length - 1)];
  }

  private note(): void {
    this.sinceNote = 0;
    if (this.here) saveChoice(LAST, JSON.stringify({ code: this.deps.room.code, at: Date.now() / 1000 }));
  }
}

/** Where the player was a moment ago, before the page was loaded again. */
function lastCity(): string | null {
  try {
    const { code, at } = JSON.parse(readChoice(LAST) ?? 'null') ?? {};
    return typeof at === 'number' && Math.abs(Date.now() / 1000 - at) < KEPT && isCity(String(code)) ? String(code) : null;
  } catch {
    return null;
  }
}
