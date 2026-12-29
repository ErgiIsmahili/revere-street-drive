import type { GameContext, Feature } from '../game/context';
import { FrameClock, RoomClock } from './clock';
import { Friend } from './friend';
import { Letters } from './letters';
import { Line, here } from './line';
import { Hidden } from './hidden';
import { MotionMeter, still, type Placed } from './motion';
import { PosePace } from './pace';
import { CODE_LENGTH, CODE_LETTERS, PROTOCOL, isCity, type PartMessage, type PlayerCard, type PlayerId, type Pose } from './protocol';
import { roomServer } from './server';
import { CLOSED, MOST_BYTES, PASSENGER_QUIET, packPose, unpackPose, type FromRoom, type Refusal, type Said, type Shown, type ToRoom } from './wire';

export type RoomState = 'solo' | 'joining' | 'online' | 'lost';
/** 'outdated': the room runs a newer version of the game, so loading the page again helps. 'updating': an older one, so only waiting does. */
export type JoinResult = 'joined' | 'full' | 'missing' | 'outdated' | 'updating' | 'unreachable';
/** Why the player is not in a room any more: they left, joined from somewhere else, or could not get back in. */
export type LeaveReason = 'left' | 'elsewhere' | Exclude<JoinResult, 'joined'>;

export interface OtherPlayer {
  readonly id: PlayerId;
  readonly card: PlayerCard;
  /** Their place in the room, 0 to 5, the same on every device. PLAYER_COLORS goes by it. */
  readonly slot: number;
  /** Where to draw them now. Smoothed, so a moment behind the sender. Null until the first message. */
  readonly pose: Pose | null;
  /** How far behind them that is, in seconds. Changes slowly, with the connection. */
  readonly behind: number;
  /**
   * How long they have been quiet beyond what is normal, in seconds. Somebody standing still has little to say,
   * so this stays 0 until something is wrong. By about 2 they have rolled to a stop, and can fade.
   */
  readonly silence: number;
  /** Their game is in the background, or their phone is locked. */
  readonly away: boolean;
  /** Their connection is gone. They have a while to come back. */
  readonly lost: boolean;
}

export type RoomChange =
  /** `why` is there when the state becomes 'solo'. */
  | { type: 'state'; state: RoomState; why?: LeaveReason }
  /** `already`: they were there when the player came in. */
  | { type: 'joined'; player: OtherPlayer; already: boolean }
  | { type: 'left'; player: OtherPlayer }
  | { type: 'card'; player: OtherPlayer }
  /** Their `away` or `lost` changed. */
  | { type: 'away'; player: OtherPlayer };

/** The people you are driving with. Playing alone is a room with nobody else in it. */
export interface RoomClient extends Feature {
  readonly state: RoomState;
  readonly code: string | null;
  readonly me: PlayerId;
  /** The player's own place in the room. */
  readonly slot: number;
  readonly others: ReadonlyMap<PlayerId, OtherPlayer>;
  /** False when this build has no room server, so there is nothing to join. */
  readonly available: boolean;
  /** Seconds, the same for everyone in the room. Null when alone. */
  now(): number | null;
  /** Call every frame with what you are doing. The room decides when to send it. */
  move(pose: Pose): void;
  /** To one player, or without `to` to the room's referee (see referee.ts). Arrives once and in order. */
  send(msg: PartMessage, to?: PlayerId): void;
  /** Something everybody can see that changes all the time, such as a game going on. The newest counts, and one may get lost. */
  show(what: Shown): void;
  /** Hears what friends show. `at` is when that was, on the room's clock. */
  onShow(part: string, hear: (what: Shown, from: PlayerId, at: number) => void): void;
  /** `from` is null for messages from the referee. Returns a function that stops listening. */
  on(part: string, hear: (msg: PartMessage, from: PlayerId | null) => void): () => void;
  onChange(hear: (change: RoomChange) => void): () => void;
  /** Opens a new room and resolves to its code, or throws a RoomError. */
  create(): Promise<string>;
  join(code: string): Promise<JoinResult>;
  leave(): void;
  /** Somebody the player does not want to see any more, in any room. Also after the page is loaded again. */
  hide(player: PlayerId): void;
  /** How many the player has hidden. */
  readonly hidden: number;
  /** Shows everybody again. */
  hideNobody(): void;
  /** A link that brings a friend straight into this room. */
  invite(): string;
}

/** A new room could not be opened. */
export class RoomError extends Error {
  constructor(public readonly why: Exclude<JoinResult, 'joined'>) {
    super(`No new room: ${why}`);
  }
}

type Answer = 'in' | Refusal | 'updating' | 'unreachable';

/** How long to wait for the room to let somebody in (s). */
const ANSWER = 12;
/** After losing the connection: when to try again, how long to wait each time, and when to give up. Only counts while the game is on screen (s). */
const RETRY = [0.2, 1, 2, 3, 5];
const RETRY_ANSWER = [5, 8, 12];
const GIVE_UP = 180;
/** How often to check the clock and the connection, and how soon again when a friend falls silent (s). */
const ASK_EVERY = 45;
const ASK_AGAIN = 6;

/** This opening of the page. The room keeps apart a game that lost its connection and one that was loaded again. */
const PAGE = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(36)).join('');

class Room implements RoomClient {
  public state: RoomState = 'solo';
  public code: string | null = null;
  public slot = 0;
  public readonly others = new Map<PlayerId, Friend>();
  private line: Line | null = null;
  private letters = new Letters();
  /** The last letter the room was told has arrived. */
  private toldGot = 0;
  private readonly clock = new RoomClock();
  private readonly frames = new FrameClock();
  /** When the current frame began: on this device's clock, evened out, and on the room's. */
  private frame = { real: -1, even: 0, room: 0 };
  private readonly meter = new MotionMeter();
  private readonly pace = new PosePace();
  private readonly how = still();
  /** What the player was doing in the last frame. */
  private doing: Pose | null = null;
  private saidAt = 0;
  private saidPassenger = '';
  private readonly partEars = new Map<string, Set<(msg: PartMessage, from: PlayerId | null) => void>>();
  private readonly showEars = new Map<string, (what: Shown, from: PlayerId, at: number) => void>();
  private readonly changeEars = new Set<(change: RoomChange) => void>();
  private lostAt = 0;
  private tries = 0;
  private retry = 0;
  private readonly unseen = new Hidden();
  /** Settles the join() or create() that is under way. */
  private answer: ((result: Answer) => void) | null = null;

  constructor(
    private readonly ctx: GameContext,
    private readonly server: string | null
  ) {
    if (!server) return;
    ctx.profile.on(({ changed }) => {
      const shown = (['name', 'look', 'vehicle', 'hoops', 'tennis'] as const).some((key) => changed.has(key));
      if (shown) this.post({ t: 'c', card: ctx.profile.card() });
    });
    document.addEventListener('visibilitychange', () => (document.hidden ? this.fallAsleep() : this.wakeUp()));
    window.addEventListener('pageshow', (e) => e.persisted && this.wakeUp());
    // Another network, often without the old connection noticing
    window.addEventListener('online', () => this.check());
    window.addEventListener('pagehide', () => this.line?.close(CLOSED.page));
  }

  public get me(): PlayerId {
    return this.ctx.profile.me.id;
  }

  public get available(): boolean {
    return this.server !== null;
  }

  public now(): number | null {
    if (this.state !== 'online' && this.state !== 'lost') return null;
    const time = here();
    // The same for a whole frame, and even from one to the next, so that whatever goes by it moves smoothly
    return time - this.frame.real < 0.25 ? this.frame.room : this.clock.at(time);
  }

  public update(_dt: number, elapsed: number): void {
    if (this.state !== 'online' && this.state !== 'lost') return;
    this.frame.real = here();
    this.frame.even = this.frames.tick(elapsed, this.frame.real);
    this.frame.room = this.clock.at(this.frame.even);
    let silent = false;
    for (const friend of this.others.values()) {
      friend.update(this.frame.room);
      silent ||= friend.silence > 0.5 && !friend.away && !friend.lost;
    }
    const { line } = this;
    if (this.state !== 'online' || !line) return;
    if (line.dead) this.lose();
    // A friend who has fallen silent may be gone, or the connection here is
    else if (line.sinceAsked > (silent ? ASK_AGAIN : ASK_EVERY)) this.ask(silent);
  }

  public move(pose: Pose): void {
    const { line, frame } = this;
    this.doing = pose;
    if (this.state !== 'online' || !line?.open) return;
    const away = this.nearest(pose);
    if (away === null) return;
    if (pose.kind === 'passenger') {
      const said = `${pose.driver} ${pose.seat}`;
      if (said !== this.saidPassenger || frame.even - this.saidAt > PASSENGER_QUIET) this.say({ pose, how: still(), quiet: PASSENGER_QUIET, leaps: 0 });
      this.saidPassenger = said;
      return;
    }
    this.saidPassenger = '';
    const { meter, how, pace } = this;
    meter.measure(pose, frame.even, how);
    // Rather a late word than a queue of old ones
    if (line.jammed || !pace.due(pose, how, frame.even, away)) return;
    this.say({ pose, how, quiet: pace.told(pose, how, frame.even, away), leaps: meter.leaps });
  }

  public send(msg: PartMessage, to?: PlayerId): void {
    if (this.state !== 'online' && this.state !== 'lost') return;
    if (JSON.stringify(msg).length > MOST_BYTES - 200) return console.error('Too long for the room:', msg.part, msg.type);
    const text = this.letters.put((n) => JSON.stringify({ t: 'm', n, m: msg, ...(to !== undefined && { to }), got: this.letters.got } satisfies ToRoom));
    if (this.state === 'online') this.line?.send(text);
  }

  public show(what: Shown): void {
    // Rather nothing than a queue of old ones
    if (this.state !== 'online' || !this.line?.open || this.line.jammed) return;
    this.post({ t: 'x', at: Math.round(this.frame.room * 1000) / 1000, x: what });
  }

  public onShow(part: string, hear: (what: Shown, from: PlayerId, at: number) => void): void {
    this.showEars.set(part, hear);
  }

  public on(part: string, hear: (msg: PartMessage, from: PlayerId | null) => void): () => void {
    const ears = this.partEars.get(part) ?? new Set();
    this.partEars.set(part, ears.add(hear));
    return () => ears.delete(hear);
  }

  public onChange(hear: (change: RoomChange) => void): () => void {
    this.changeEars.add(hear);
    return () => this.changeEars.delete(hear);
  }

  public async create(): Promise<string> {
    let result: Answer = 'taken';
    for (let i = 0; i < 5 && result === 'taken'; i++) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
      if (isCity(code)) continue;
      result = await this.enter(code, true);
      if (result === 'in') return code;
    }
    throw new RoomError(reason(result));
  }

  public async join(code: string): Promise<JoinResult> {
    if (this.code === code && (this.state === 'online' || this.state === 'lost')) return 'joined';
    const result = await this.enter(code, false);
    return result === 'in' ? 'joined' : reason(result);
  }

  public leave(): void {
    this.post({ t: 'bye' });
    this.stop('left');
  }

  public get hidden(): number {
    return this.unseen.size;
  }

  public hide(player: PlayerId): void {
    this.unseen.add(player);
    this.drop(player);
  }

  public hideNobody(): void {
    this.unseen.clear();
    // Whoever is here is told about again on coming back in
    this.lose();
  }

  public invite(): string {
    const { origin, pathname } = window.location;
    return `${origin}${pathname}?room=${this.code ?? ''}`;
  }

  /** Out of the room, for whatever reason. */
  private stop(why: LeaveReason): void {
    window.clearTimeout(this.retry);
    const { line } = this;
    this.line = null;
    line?.close();
    for (const id of [...this.others.keys()]) this.drop(id);
    this.code = null;
    this.answer?.('unreachable');
    this.become('solo', why);
  }

  private async enter(code: string, make: boolean): Promise<Answer> {
    if (!this.server) return 'unreachable';
    if (this.state !== 'solo') this.leave();
    this.code = code;
    this.tries = 0;
    this.become('joining');
    const result = await this.connect(code, make);
    if (result !== 'in' && this.state === 'joining' && this.code === code) this.stop(reason(result));
    return result;
  }

  private connect(code: string, make: boolean): Promise<Answer> {
    this.answer?.('unreachable');
    this.line?.close();
    const patience = this.state === 'joining' ? ANSWER : RETRY_ANSWER[Math.min(this.tries - 1, RETRY_ANSWER.length - 1)];
    return new Promise((resolve) => {
      let line: Line | null = null;
      let askedAt = here();
      const settle = (result: Answer): void => {
        if (this.answer !== settle) return;
        this.answer = null;
        window.clearTimeout(giveUp);
        if (result !== 'in' && this.line === line) {
          this.line = null;
          line?.close();
        }
        resolve(result);
      };
      const giveUp = window.setTimeout(() => settle('unreachable'), patience * 1000);
      this.answer = settle;
      line = this.line = new Line(`${this.server}/room/${code}${make ? '?make' : ''}`, {
        opened: () => {
          const { profile } = this.ctx;
          askedAt = here();
          line?.send(JSON.stringify({ t: 'hi', v: PROTOCOL, key: profile.me.key, card: profile.card(), make, page: PAGE, got: this.letters.got } satisfies ToRoom));
        },
        heard: (msg) => {
          if (this.line !== line) return;
          if (msg.t === 'in') this.arrive(msg, askedAt);
          else if (msg.t === 'no') settle(msg.why === 'outdated' && msg.v < PROTOCOL ? 'updating' : msg.why);
          else this.hear(msg);
        },
        closed: (code) => {
          settle('unreachable');
          if (this.line !== line) return;
          if (code === CLOSED.elsewhere) this.stop('elsewhere');
          else this.lose();
        },
      });
    });
  }

  /** The connection is gone. The player is still in the room, and tries to get back to it. */
  private lose(): void {
    if (this.state !== 'online') return;
    const { line } = this;
    this.line = null;
    line?.close();
    this.lostAt = here();
    this.tries = 0;
    this.become('lost');
    this.tryAgain();
  }

  private tryAgain(): void {
    window.clearTimeout(this.retry);
    this.retry = window.setTimeout(async () => {
      const { code } = this;
      // A phone in a pocket tries again when it is taken out
      if (this.state !== 'lost' || !code || document.hidden) return;
      this.tries++;
      let result = await this.connect(code, false);
      // The server has forgotten the room
      if (result === 'missing') result = await this.connect(code, true);
      if (result === 'in' || this.state !== 'lost' || this.code !== code) return;
      // 'taken': a friend was quicker in opening it again
      if (result !== 'unreachable' && result !== 'taken') this.stop(reason(result));
      else if (here() - this.lostAt > GIVE_UP) this.stop('unreachable');
      else this.tryAgain();
    }, RETRY[Math.min(this.tries, RETRY.length - 1)] * 1000);
  }

  private hear(msg: FromRoom): void {
    switch (msg.t) {
      case 'j':
        return this.meet(msg.card, msg.slot, false);
      case 'l':
        return this.drop(msg.id);
      case 'c': {
        const friend = this.others.get(msg.card.id);
        if (!friend) return;
        friend.card = msg.card;
        return this.tell({ type: 'card', player: friend });
      }
      case 'z': {
        const friend = this.others.get(msg.id);
        return friend && this.mark(friend, msg.z, msg.lost);
      }
      case 'p': {
        const said = unpackPose(msg.p);
        if (said) this.others.get(msg.id)?.hear({ ...said, at: msg.at }, this.clock.at(here()));
        return;
      }
      case 'x': {
        const hear = this.others.has(msg.id) && typeof msg.at === 'number' ? this.showEars.get(msg.x?.part) : undefined;
        return hear && this.safely(() => hear(msg.x, msg.id, msg.at));
      }
      case 'm':
        if (!this.letters.take(msg.n)) return;
        if (msg.id !== undefined && this.unseen.has(msg.id)) return;
        for (const hear of [...(this.partEars.get(msg.m.part) ?? [])]) this.safely(() => hear(msg.m, msg.id ?? null));
        return;
      case 'k':
        this.letters.arrived(msg.got);
        return this.clock.hear(msg.at, here(), msg.now);
      case 'got':
        return this.letters.arrived(msg.got);
    }
  }

  private arrive(msg: FromRoom & { t: 'in' }, askedAt: number): void {
    if (this.state !== 'lost') this.clock.forget();
    this.clock.hear(askedAt, here(), msg.now);
    this.slot = msg.slot;
    this.tries = 0;
    if (msg.fresh) this.letters = new Letters();
    else this.letters.arrived(msg.got);
    this.toldGot = this.letters.got;
    const there = new Set(msg.players.map((p) => p.card.id));
    for (const id of [...this.others.keys()]) if (!there.has(id)) this.drop(id);
    for (const letter of this.letters.open()) this.line?.send(letter);
    this.become('online');
    for (const { card, slot, z, lost, at, p } of msg.players) {
      const friend = this.others.get(card.id);
      if (friend) {
        Object.assign(friend, { card, slot });
        this.mark(friend, z, lost);
      } else this.meet(card, slot, true, z, lost);
      const said = p && unpackPose(p);
      if (said && at !== undefined) this.others.get(card.id)?.hear({ ...said, at }, msg.now);
    }
    this.sayAgain();
    if (document.hidden) this.post({ t: 'z', z: true });
    this.answer?.('in');
    // A few more looks at the clock, since any one answer may have been slow
    for (const wait of [250, 700, 1500]) window.setTimeout(() => this.ask(), wait);
  }

  private meet(card: PlayerCard, slot: number, already: boolean, away = false, lost = false): void {
    this.drop(card.id);
    if (this.unseen.has(card.id)) return;
    const friend = new Friend(card, slot, away, this.clock.at(here()));
    friend.lost = lost;
    this.others.set(card.id, friend);
    this.sayAgain();
    this.tell({ type: 'joined', player: friend, already });
  }

  private mark(friend: Friend, away: boolean, lost: boolean): void {
    if (friend.away === away && friend.lost === lost) return;
    Object.assign(friend, { away, lost });
    if (!away && !lost) this.sayAgain();
    this.tell({ type: 'away', player: friend });
  }

  private drop(id: PlayerId): void {
    const friend = this.others.get(id);
    if (!friend) return;
    this.others.delete(id);
    this.tell({ type: 'left', player: friend });
  }

  /** The screen went dark or shows something else. The game stops there, so the others see the player stop too. */
  private fallAsleep(): void {
    if (this.state !== 'online') return;
    const pose = this.doing;
    if (pose && pose.kind !== 'passenger' && this.nearest(pose) !== null) {
      this.say({ pose: { ...pose, ...('speed' in pose && { speed: 0 }) }, how: still(), quiet: PASSENGER_QUIET, leaps: this.meter.leaps });
    }
    this.post({ t: 'z', z: true });
  }

  private wakeUp(): void {
    // A device that slept has lost track of the time
    this.clock.forget();
    this.lostAt = here();
    this.post({ t: 'z', z: false });
    this.sayAgain();
    this.check();
  }

  /** Something happened that often breaks a connection. */
  private check(): void {
    if (this.state === 'lost') {
      this.tries = 0;
      this.tryAgain();
    } else if (this.line?.open) this.ask(true);
    else this.lose();
  }

  private ask(hurry = false): void {
    if (this.state !== 'online') return;
    this.toldGot = this.letters.got;
    this.line?.ask(this.letters.got, hurry);
  }

  private say(said: Said): void {
    this.saidAt = this.frame.even;
    const got = this.letters.got !== this.toldGot && { got: (this.toldGot = this.letters.got) };
    this.post({ t: 'p', at: Math.round(this.frame.room * 1000) / 1000, p: packPose(said), ...got });
  }

  /** Somebody does not know yet where the player is. */
  private sayAgain(): void {
    this.pace.forget();
    this.saidPassenger = '';
  }

  /** Meters to the nearest friend who may be looking, or null when nobody is. */
  private nearest(pose: Pose): number | null {
    let least: number | null = null;
    for (const friend of this.others.values()) {
      if (friend.away || friend.lost) continue;
      const eyes = this.placeOf(friend.pose);
      // Riding along, or nobody knows yet where they are: they may be right here
      const mine = this.placeOf(pose);
      const away = !eyes || !mine || (friend.pose?.kind === 'passenger' && friend.pose.driver === this.me) ? 0 : Math.hypot(eyes.x - mine.x, eyes.z - mine.z);
      if (least === null || away < least) least = away;
    }
    return least;
  }

  private placeOf(pose: Pose | null): Placed | null {
    if (pose?.kind !== 'passenger') return pose;
    const driver = this.others.get(pose.driver)?.pose ?? null;
    return driver?.kind === 'passenger' ? null : driver;
  }

  private post(msg: ToRoom): void {
    if (this.state === 'online') this.line?.send(JSON.stringify(msg));
  }

  private become(state: RoomState, why?: LeaveReason): void {
    if (this.state === state) return;
    this.state = state;
    this.tell({ type: 'state', state, ...(why && { why }) });
  }

  private tell(change: RoomChange): void {
    for (const hear of [...this.changeEars]) this.safely(() => hear(change));
  }

  /** Whatever goes wrong with one message must not stop the others from being heard. */
  private safely(hear: () => void): void {
    try {
      hear();
    } catch (error) {
      console.error(error);
    }
  }
}

const reason = (result: Answer): Exclude<JoinResult, 'joined'> => (result === 'in' || result === 'taken' ? 'unreachable' : result);

/** Playing alone until the player opens or joins a room. */
export function mountRoom(ctx: GameContext): RoomClient {
  return new Room(ctx, roomServer());
}
