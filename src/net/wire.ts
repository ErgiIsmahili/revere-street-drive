import type { Heard } from './friend';
import { still, type Motion, type Placed } from './motion';
import type { BodyPose, PartMessage, PlayerCard, PlayerId } from './protocol';

/**
 * What goes over the line between a game and the room, as JSON. The names are short because some of it is sent
 * many times a second. Like protocol.ts, this runs anywhere.
 *
 * `got` is the number of the last letter that arrived, see letters.ts.
 */

/** From a player's game to the room. */
export type ToRoom =
  | {
      t: 'hi';
      v: number;
      key: string;
      card: PlayerCard;
      /** Opens the room if it is not there yet. */
      make: boolean;
      /** One opening of the game's page. After a reload it is another one, which knows nothing of before. */
      page: string;
      got: number;
    }
  | { t: 'p'; at: number; p: PackedPose; got?: number }
  | { t: 'c'; card: PlayerCard }
  /** Something for all to see that changes all the time, like a pose. Not kept for anybody, so it may get lost. */
  | { t: 'x'; at: number; x: Shown }
  /** Without `to`, for the referee. */
  | { t: 'm'; n: number; m: PartMessage; to?: PlayerId; got?: number }
  | { t: 'k'; at: number; got?: number }
  | { t: 'z'; z: boolean }
  /** Leaving for good, instead of having lost the connection. */
  | { t: 'bye' };

/** Why the room does not let somebody in. */
export type Refusal = 'full' | 'missing' | 'outdated' | 'taken';

/** Somebody who is there already. `z`: they are away. `lost`: their connection is gone, and may come back. */
export interface Present {
  card: PlayerCard;
  slot: number;
  z: boolean;
  lost: boolean;
  at?: number;
  p?: PackedPose;
}

/** From the room to a player's game. */
export type FromRoom =
  /** `fresh`: the room starts over with this player, so what was on its way before does not count any more. */
  | { t: 'in'; now: number; slot: number; players: Present[]; got: number; fresh: boolean }
  /** `v` is the version the room runs. */
  | { t: 'no'; why: Refusal; v: number }
  | { t: 'j'; card: PlayerCard; slot: number }
  | { t: 'l'; id: PlayerId }
  | { t: 'c'; card: PlayerCard }
  | { t: 'z'; id: PlayerId; z: boolean; lost: boolean }
  | { t: 'p'; id: PlayerId; at: number; p: PackedPose }
  | { t: 'x'; id: PlayerId; at: number; x: Shown }
  /** Without `id`, from the referee. */
  | { t: 'm'; n: number; m: PartMessage; id?: PlayerId }
  | { t: 'k'; at: number; now: number; got: number }
  | { t: 'got'; got: number };

/** Why a connection was closed. */
export const CLOSED = {
  left: 1000,
  /** The page goes away: closed, reloaded, or another page is opened. */
  page: 4000,
  refused: 4001,
  unreadable: 4002,
  /** The same player joined from another tab or device, which is where they are now. */
  elsewhere: 4003,
  tooMuch: 4004,
  /** Nothing was heard for long. Joining again is fine. */
  silent: 4005,
} as const;

/** What somebody shows the others next to themselves, for the `part` of the game that knows how to read it. */
export interface Shown {
  part: string;
  [field: string]: unknown;
}

/** Longer messages are not sent, and close the connection when the room receives them. */
export const MOST_BYTES = 6000;

/** The kind, then numbers and words in a fixed order. */
export type PackedPose = (string | number | null | (string | number | null)[])[];

/** A pose with everything friends need to carry on drawing it, but without the time. */
export type Said = Omit<Heard, 'at'>;

const cm = (n: number) => Math.round(n * 100) / 100;
const mm = (n: number) => Math.round(n * 1000) / 1000;

export function packPose({ pose, how, quiet, leaps }: Said): PackedPose {
  if (pose.kind === 'passenger') return ['r', pose.driver, pose.seat];
  const moving = [cm(how.vx), cm(how.vz), cm(how.push), mm(how.turn), cm(how.climb), cm(how.tempo), cm(quiet), leaps];
  const place = [cm(pose.x), cm(pose.y), cm(pose.z), mm(pose.heading), moving];
  switch (pose.kind) {
    case 'car': {
      const flags = (pose.braking ? 1 : 0) | (pose.drifting ? 2 : 0) | (pose.boosting ? 4 : 0) | (pose.siren ? 8 : 0);
      return ['c', ...place, cm(pose.speed), mm(pose.steer), mm(pose.pitch), mm(pose.roll), flags];
    }
    case 'foot': {
      const flags = (pose.kit ? 1 : 0) | (pose.racket ? 2 : 0);
      return ['f', ...place, cm(pose.speed), cm(pose.jump), flags, ...packBody(pose.body)];
    }
    case 'train':
      return ['t', ...place];
  }
}

function packBody(b: BodyPose): PackedPose {
  const all: PackedPose = [
    b.anim,
    b.animSpeed === undefined ? null : cm(b.animSpeed),
    b.sportsPose && b.sportsPose !== 'none' ? b.sportsPose : null,
    b.posePhase === undefined ? null : mm(b.posePhase),
    b.posePower === undefined ? null : cm(b.posePower),
    b.poseSide ?? null,
    b.isFadeaway ? 1 : null,
    b.dunkStyle ?? null,
    b.stroke ?? null,
    b.strikePoint ? b.strikePoint.map(cm) : null,
    b.stretch === undefined ? null : cm(b.stretch),
  ];
  // While walking only the first two matter
  let used = all.length;
  while (used > 1 && all[used - 1] === null) used--;
  return all.slice(0, b.sportsPose && b.sportsPose !== 'none' ? used : Math.min(used, 2));
}

/** Nothing in Revere is further from the middle of the map than this. */
const FAR = 20000;
const num = (v: unknown, least = -FAR, most = FAR): number => {
  if (typeof v !== 'number' || !(v >= least && v <= most)) throw new Error('not a number in range');
  return v;
};
const word = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[\w-]{1,24}$/.test(v)) throw new Error('not a word');
  return v;
};
const maybe = <T>(v: unknown, read: (v: unknown) => T): T | undefined => (v === null || v === undefined ? undefined : read(v));

/** Reads a pose another player sent. Null when anything about it is wrong. */
export function unpackPose(raw: unknown): Said | null {
  if (!Array.isArray(raw)) return null;
  try {
    if (raw[0] === 'r') {
      return { pose: { kind: 'passenger', driver: word(raw[1]), seat: num(raw[2], 1, 12) }, how: still(), quiet: PASSENGER_QUIET, leaps: 0 };
    }
    const m = raw[5];
    if (!Array.isArray(m)) return null;
    const how: Motion = {
      vx: num(m[0], -200, 200),
      vz: num(m[1], -200, 200),
      push: num(m[2], -50, 50),
      turn: num(m[3], -60, 60),
      climb: num(m[4], -99, 99),
      tempo: num(m[5], -99, 99),
    };
    return { pose: unpackPlaced(raw), how, quiet: num(m[6], 0, 20), leaps: num(m[7], 0, 99) };
  } catch {
    return null;
  }
}

/** Passengers only say that they are still there. */
export const PASSENGER_QUIET = 8;

function unpackPlaced(raw: unknown[]): Placed {
  const place = { x: num(raw[1]), y: num(raw[2], -100, 1000), z: num(raw[3]), heading: num(raw[4], -1e4, 1e4) };
  switch (raw[0]) {
    case 'c': {
      const flags = num(raw[10], 0, 15);
      return {
        kind: 'car',
        ...place,
        speed: num(raw[6], -200, 200),
        steer: num(raw[7], -2, 2),
        pitch: num(raw[8], -2, 2),
        roll: num(raw[9], -2, 2),
        braking: (flags & 1) > 0,
        drifting: (flags & 2) > 0,
        boosting: (flags & 4) > 0,
        siren: (flags & 8) > 0,
      };
    }
    case 'f': {
      const flags = num(raw[8], 0, 3);
      return {
        kind: 'foot',
        ...place,
        speed: num(raw[6], -50, 50),
        jump: num(raw[7], -1, 20),
        kit: (flags & 1) > 0,
        racket: (flags & 2) > 0,
        body: unpackBody(raw.slice(9)),
      };
    }
    case 't':
      return { kind: 'train', ...place };
    default:
      throw new Error('not a pose');
  }
}

/** Always names every field, so that one pose can be written over another. */
function unpackBody(body: unknown[]): BodyPose {
  return {
    anim: word(body[0]),
    animSpeed: maybe(body[1], (v) => num(v, -5, 5)),
    sportsPose: maybe(body[2], word),
    posePhase: maybe(body[3], (v) => num(v, -1e6, 1e6)),
    posePower: maybe(body[4], (v) => num(v, -2, 2)),
    poseSide: maybe(body[5], (v) => (v === -1 ? -1 : 1)),
    isFadeaway: body[6] === 1,
    dunkStyle: maybe(body[7], word),
    stroke: maybe(body[8], word),
    strikePoint: maybe(body[9], (v) => {
      if (!Array.isArray(v) || v.length !== 3) throw new Error('not a point');
      return [num(v[0], -9, 9), num(v[1], -9, 9), num(v[2], -9, 9)] as [number, number, number];
    }),
    stretch: maybe(body[10], (v) => num(v, -2, 2)),
  };
}
