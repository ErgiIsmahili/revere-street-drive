import type { GameContext, Feature } from '../game/context';
import type { PartMessage, PlayerCard, PlayerId, Pose } from './protocol';

export type RoomState = 'solo' | 'joining' | 'online' | 'lost';
export type JoinResult = 'joined' | 'full' | 'missing' | 'outdated' | 'unreachable';

export interface OtherPlayer {
  readonly id: PlayerId;
  readonly card: PlayerCard;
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

/** Playing alone. */
export function mountRoom(ctx: GameContext): RoomClient {
  const nobody: ReadonlyMap<PlayerId, OtherPlayer> = new Map();
  return {
    state: 'solo',
    code: null,
    me: ctx.profile.me.id,
    others: nobody,
    available: false,
    now: () => null,
    move: () => {},
    send: () => {},
    on: () => () => {},
    onChange: () => () => {},
    create: () => Promise.reject(new Error('No room server')),
    join: () => Promise.resolve('unreachable'),
    leave: () => {},
    invite: () => '',
    update: () => {},
  };
}
