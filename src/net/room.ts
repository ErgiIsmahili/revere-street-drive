import type { GameContext, Feature } from '../game/context';
import { RoomClock } from './clock';
import { Friend } from './friend';
import { CODE_LENGTH, CODE_LETTERS, PROTOCOL, type PartMessage, type PlayerCard, type PlayerId, type Pose } from './protocol';
import { roomServer } from './server';
import { packPose, unpackPose, type FromRoom, type Refusal, type ToRoom } from './wire';

export type RoomState = 'solo' | 'joining' | 'online' | 'lost';
export type JoinResult = 'joined' | 'full' | 'missing' | 'outdated' | 'unreachable';

export interface OtherPlayer {
  readonly id: PlayerId;
  readonly card: PlayerCard;
  /** Their place in the room, 0 to 5, the same on every device. PLAYER_COLORS goes by it. */
  readonly slot: number;
  /** Where to draw them now. Smoothed, so a moment behind the sender. Null until the first message. */
  readonly pose: Pose | null;
  /** Seconds since they were last heard from. */
  readonly silence: number;
  /** Their game is in the background, or their phone is locked. */
  readonly away: boolean;
}

export type RoomChange =
  | { type: 'state'; state: RoomState }
  | { type: 'joined'; player: OtherPlayer }
  | { type: 'left'; player: OtherPlayer }
  | { type: 'card'; player: OtherPlayer };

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
  /** `from` is null for messages from the referee. Returns a function that stops listening. */
  on(part: string, hear: (msg: PartMessage, from: PlayerId | null) => void): () => void;
  onChange(hear: (change: RoomChange) => void): () => void;
  /** Opens a new room and resolves to its code. */
  create(): Promise<string>;
  join(code: string): Promise<JoinResult>;
  leave(): void;
  /** A link that brings a friend straight into this room. */
  invite(): string;
}

/** Closer than this, others see every bit of steering, so poses go out more often (m). */
const NEAR = 160;
const OFTEN = 1 / 12;
const SELDOM = 1 / 3;
/** Someone standing still is still there (s). */
const SIGN_OF_LIFE = 3;
/** How long to wait for the room to answer, and how long to go on trying after losing it (s). */
const ANSWER = 8;
const GIVE_UP = 60;
const RETRY = [0.3, 1, 2, 3, 5];
const CLOCK_EVERY = 15;
const MOST_WAITING = 200;

const here = (): number => performance.now() / 1000;

class Room implements RoomClient {
  public state: RoomState = 'solo';
  public code: string | null = null;
  public slot = 0;
  public readonly others = new Map<PlayerId, Friend>();
  private socket: WebSocket | null = null;
  private readonly clock = new RoomClock();
  private readonly partEars = new Map<string, Set<(msg: PartMessage, from: PlayerId | null) => void>>();
  private readonly changeEars = new Set<(change: RoomChange) => void>();
  /** Messages for parts of the game, kept while the connection is gone. */
  private waiting: string[] = [];
  private lostAt = 0;
  private tries = 0;
  private retry = 0;
  private askClockAt = 0;
  private sentAt = 0;
  private sentPose = '';
  /** Settles the join() or create() that is under way. */
  private answer: ((result: 'in' | Refusal | 'unreachable') => void) | null = null;

  constructor(
    private readonly ctx: GameContext,
    private readonly server: string | null
  ) {
    ctx.profile.on(({ changed }) => {
      const shown = (['name', 'look', 'vehicle', 'hoops', 'tennis'] as const).some((key) => changed.has(key));
      if (shown) this.post({ t: 'c', card: ctx.profile.card() });
    });
    document.addEventListener('visibilitychange', () => {
      this.post({ t: 'z', z: document.hidden });
      // A phone that slept has lost track of the time
      if (!document.hidden) this.setClock();
    });
  }

  public get me(): PlayerId {
    return this.ctx.profile.me.id;
  }

  public get available(): boolean {
    return this.server !== null;
  }

  public now(): number | null {
    return this.state === 'online' || this.state === 'lost' ? this.clock.at(here()) : null;
  }

  public update(): void {
    if (this.state !== 'online' && this.state !== 'lost') return;
    const now = this.clock.at(here());
    for (const friend of this.others.values()) friend.update(now);
    if (this.state === 'online' && here() > this.askClockAt) this.setClock();
  }

  public move(pose: Pose): void {
    if (this.state !== 'online' || !this.others.size) return;
    const time = here();
    if (time - this.sentAt < (this.someoneNear(pose) ? OFTEN : SELDOM)) return;
    const packed = packPose(pose);
    const text = JSON.stringify(packed);
    if (text === this.sentPose && time - this.sentAt < SIGN_OF_LIFE) return;
    this.sentPose = text;
    this.sentAt = time;
    this.post({ t: 'p', at: Math.round(this.clock.at(time) * 1000) / 1000, p: packed });
  }

  public send(msg: PartMessage, to?: PlayerId): void {
    if (this.state !== 'online' && this.state !== 'lost') return;
    const text = JSON.stringify({ t: 'm', m: msg, ...(to !== undefined && { to }) } satisfies ToRoom);
    if (this.state === 'online' && this.socket?.readyState === WebSocket.OPEN) this.socket.send(text);
    else if (this.waiting.length < MOST_WAITING) this.waiting.push(text);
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
    for (let i = 0; i < 5; i++) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
      const result = await this.enter(code, true);
      if (result === 'in') return code;
      if (result !== 'taken') break;
    }
    throw new Error('The room server did not answer');
  }

  public async join(code: string): Promise<JoinResult> {
    const result = await this.enter(code, false);
    return result === 'in' ? 'joined' : result === 'taken' ? 'unreachable' : result;
  }

  public leave(): void {
    window.clearTimeout(this.retry);
    this.post({ t: 'bye' });
    const { socket } = this;
    this.socket = null;
    socket?.close(1000);
    for (const friend of [...this.others.values()]) this.drop(friend.id);
    this.waiting = [];
    this.code = null;
    this.become('solo');
  }

  public invite(): string {
    const { origin, pathname } = window.location;
    return `${origin}${pathname}?room=${this.code ?? ''}`;
  }

  private async enter(code: string, make: boolean): Promise<'in' | Refusal | 'unreachable'> {
    if (!this.server) return 'unreachable';
    if (this.state !== 'solo') this.leave();
    this.code = code;
    this.become('joining');
    const result = await this.connect(code, make);
    if (result !== 'in' && this.state === 'joining') {
      this.code = null;
      this.become('solo');
    }
    return result;
  }

  private connect(code: string, make: boolean): Promise<'in' | Refusal | 'unreachable'> {
    this.answer?.('unreachable');
    const socket = new WebSocket(`${this.server}/room/${code}`);
    this.socket = socket;
    return new Promise((resolve) => {
      const giveUp = window.setTimeout(() => settle('unreachable'), ANSWER * 1000);
      let settled = false;
      const settle = (result: 'in' | Refusal | 'unreachable') => {
        if (settled) return;
        settled = true;
        window.clearTimeout(giveUp);
        if (this.answer === settle) this.answer = null;
        if (result !== 'in') {
          if (this.socket === socket) this.socket = null;
          socket.close();
        }
        resolve(result);
      };
      this.answer = settle;
      socket.onopen = () => {
        const { profile } = this.ctx;
        socket.send(JSON.stringify({ t: 'hi', v: PROTOCOL, key: profile.me.key, card: profile.card(), make } satisfies ToRoom));
      };
      socket.onmessage = (e) => {
        if (this.socket === socket && typeof e.data === 'string') this.hear(JSON.parse(e.data) as FromRoom);
      };
      socket.onclose = (e) => {
        settle('unreachable');
        if (this.socket !== socket) return;
        this.socket = null;
        // 4003: the same player joined from another tab or device, which is where they are now
        if (e.code === 4003) this.leave();
        else if (this.state === 'online') this.lose();
      };
    });
  }

  private lose(): void {
    this.lostAt = here();
    this.tries = 0;
    this.become('lost');
    this.tryAgain();
  }

  private tryAgain(): void {
    this.retry = window.setTimeout(async () => {
      const { code } = this;
      if (this.state !== 'lost' || !code) return;
      let result = await this.connect(code, false);
      // The server started over and has forgotten the room
      if (result === 'missing') result = await this.connect(code, true);
      if (result === 'in' || this.state !== 'lost') return;
      if (here() - this.lostAt > GIVE_UP) this.leave();
      else this.tryAgain();
    }, RETRY[Math.min(this.tries++, RETRY.length - 1)] * 1000);
  }

  private hear(msg: FromRoom): void {
    switch (msg.t) {
      case 'in':
        return this.arrive(msg);
      case 'no':
        return this.answer?.(msg.why);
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
        if (friend) friend.away = msg.z;
        return;
      }
      case 'p': {
        const pose = unpackPose(msg.p);
        if (pose) this.others.get(msg.id)?.hear(msg.at, pose, this.clock.at(here()));
        return;
      }
      case 'm':
        for (const hear of [...(this.partEars.get(msg.m.part) ?? [])]) hear(msg.m, msg.id ?? null);
        return;
      case 'k':
        return this.clock.hear(msg.at, here(), msg.now);
    }
  }

  private arrive(msg: FromRoom & { t: 'in' }): void {
    if (this.state !== 'lost') this.clock.forget();
    // A first guess, without the way back. The answers to setClock() make it exact.
    this.clock.hear(here(), here(), msg.now);
    this.slot = msg.slot;
    const there = new Set(msg.players.map((p) => p.card.id));
    for (const id of [...this.others.keys()]) if (!there.has(id)) this.drop(id);
    this.become('online');
    this.answer?.('in');
    for (const p of msg.players) {
      const friend = this.others.get(p.card.id);
      if (friend) Object.assign(friend, { card: p.card, slot: p.slot, away: p.z });
      else this.meet(p.card, p.slot, p.z);
      const pose = p.p && unpackPose(p.p);
      if (pose && p.at !== undefined) this.others.get(p.card.id)!.hear(p.at, pose, msg.now);
    }
    for (const text of this.waiting.splice(0)) this.socket?.send(text);
    this.sentPose = '';
    for (const wait of [0, 250, 600, 1200]) window.setTimeout(() => this.setClock(), wait);
  }

  private meet(card: PlayerCard, slot: number, away: boolean): void {
    const friend = new Friend(card, slot, away, this.clock.at(here()));
    this.others.set(card.id, friend);
    this.sentPose = ''; // so that they see where the player is at once
    this.tell({ type: 'joined', player: friend });
  }

  private drop(id: PlayerId): void {
    const friend = this.others.get(id);
    if (!friend) return;
    this.others.delete(id);
    this.tell({ type: 'left', player: friend });
  }

  private setClock(): void {
    this.askClockAt = here() + CLOCK_EVERY;
    this.post({ t: 'k', at: here() });
  }

  private someoneNear(pose: Pose): boolean {
    // Riding along: the driver's poses are the ones that matter
    if (pose.kind === 'passenger') return false;
    for (const { pose: other } of this.others.values()) {
      if (!other || other.kind === 'passenger' || Math.hypot(other.x - pose.x, other.z - pose.z) < NEAR) return true;
    }
    return false;
  }

  private post(msg: ToRoom): void {
    if (this.state === 'online' && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
  }

  private become(state: RoomState): void {
    if (this.state === state) return;
    this.state = state;
    this.tell({ type: 'state', state });
  }

  private tell(change: RoomChange): void {
    for (const hear of [...this.changeEars]) hear(change);
  }
}

/** Playing alone until the player opens or joins a room. */
export function mountRoom(ctx: GameContext): RoomClient {
  return new Room(ctx, roomServer());
}
