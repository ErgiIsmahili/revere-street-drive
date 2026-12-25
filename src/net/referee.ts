import type { PartMessage, PlayerCard, PlayerId } from './protocol';

/**
 * The room's side of a part of the game, such as the matches at the courts. Runs on the room server, or on
 * one of the players' devices when friends play without a server, so it uses no browser or server features.
 */
export interface RoomPart {
  /** The `part` of the messages it wants. */
  readonly part: string;
  joined?(id: PlayerId): void;
  left?(id: PlayerId): void;
  /** `msg` comes from another device: check everything in it. */
  hear(from: PlayerId, msg: PartMessage): void;
  /** About once a second, for deadlines. */
  tick?(): void;
  /**
   * All it has to remember, as plain JSON, or null when that is nothing. A server that may forget between two
   * messages keeps it after each one, and keeps the room for as long as there is something, also when nobody is in it.
   */
  save?(): unknown;
  /** Called with what save() returned, before anything else, when the server starts over. */
  restore?(state: unknown): void;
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
