import type { PartMessage, PlayerCard, PlayerId } from './protocol';

/**
 * The room's side of a part of the game, such as the matches at the courts. Runs on the room server, or on
 * one of the players' devices when friends play without a server, so it uses no browser or server features.
 *
 * The server's memory is not for keeps: it goes when nobody moves for a while, and when Cloudflare moves the room
 * to another machine. A part that has something to remember gives it out with save() and gets it back with restore().
 */
export interface RoomPart {
  /** The `part` of the messages it wants. */
  readonly part: string;
  /** Also when they come back after left(), and right after it when they reload the game, which forgets everything. */
  joined?(id: PlayerId): void;
  /** Gone for good, or for longer than a game can wait for them (GRACE in hub.ts). */
  left?(id: PlayerId): void;
  /** `msg` comes from another device: check everything in it. */
  hear(from: PlayerId, msg: PartMessage): void;
  /** About once a second while somebody is playing, for deadlines. */
  tick?(): void;
  /**
   * Whether tick() has anything to wait for, such as a game that is on or an open challenge. While no part has,
   * the room may doze between messages, which costs the free server nothing. A part without this always ticks.
   */
  busy?(): boolean;
  /** Everything it has to remember, as plain data. Asked for often, so it should be small. */
  save?(): unknown;
  /** What save() gave, after the server forgot it. Comes before anything else. */
  restore?(saved: unknown): void;
}

/** What a part can use. */
export interface RoomServices {
  /** Seconds, the same clock the players see as RoomClient.now(). */
  now(): number;
  players(): ReadonlyMap<PlayerId, PlayerCard>;
  send(to: PlayerId, msg: PartMessage): void;
  sendAll(msg: PartMessage, except?: PlayerId): void;
  /** The players' money, on a server that keeps it. Null when each device keeps its own. */
  readonly bank: Bank | null;
}

export interface Bank {
  /** Takes the money if the player has it. */
  take(id: PlayerId, amount: number, why: string): Promise<boolean>;
  give(id: PlayerId, amount: number, why: string): Promise<void>;
}

export type RoomPartMaker = (room: RoomServices) => RoomPart;
