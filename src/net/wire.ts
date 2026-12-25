import type { BodyPose, PartMessage, PlayerCard, PlayerId, Pose } from './protocol';

/**
 * What goes over the line between a game and the room, as JSON. The names are short because poses are sent
 * many times a second. Like protocol.ts, this runs anywhere.
 */

/** From a player's game to the room. */
export type ToRoom =
  | { t: 'hi'; v: number; key: string; card: PlayerCard; /** Opens the room if it is not there yet. */ make: boolean }
  | { t: 'p'; at: number; p: PackedPose }
  | { t: 'c'; card: PlayerCard }
  /** Without `to`, for the referee. */
  | { t: 'm'; m: PartMessage; to?: PlayerId }
  | { t: 'k'; at: number }
  | { t: 'z'; z: boolean }
  /** Leaving for good, instead of having lost the connection. */
  | { t: 'bye' };

/** Why the room does not let somebody in. */
export type Refusal = 'full' | 'missing' | 'outdated' | 'taken';

/** From the room to a player's game. */
export type FromRoom =
  | { t: 'in'; now: number; slot: number; players: { card: PlayerCard; slot: number; z: boolean; at?: number; p?: PackedPose }[] }
  | { t: 'no'; why: Refusal }
  | { t: 'j'; card: PlayerCard; slot: number }
  | { t: 'l'; id: PlayerId }
  | { t: 'c'; card: PlayerCard }
  | { t: 'z'; id: PlayerId; z: boolean }
  | { t: 'p'; id: PlayerId; at: number; p: PackedPose }
  /** Without `id`, from the referee. */
  | { t: 'm'; m: PartMessage; id?: PlayerId }
  | { t: 'k'; at: number; now: number };

/** Longer messages are not sent, and close the connection when received. */
export const MOST_BYTES = 6000;

/** The kind, then numbers and words in a fixed order. */
export type PackedPose = (string | number | null | (string | number | null)[])[];

const cm = (n: number) => Math.round(n * 100) / 100;
const mm = (n: number) => Math.round(n * 1000) / 1000;

export function packPose(pose: Pose): PackedPose {
  switch (pose.kind) {
    case 'car': {
      const flags = (pose.braking ? 1 : 0) | (pose.drifting ? 2 : 0) | (pose.boosting ? 4 : 0) | (pose.siren ? 8 : 0);
      return ['c', cm(pose.x), cm(pose.y), cm(pose.z), mm(pose.heading), cm(pose.speed), mm(pose.steer), mm(pose.pitch), mm(pose.roll), flags];
    }
    case 'foot': {
      const flags = (pose.kit ? 1 : 0) | (pose.racket ? 2 : 0);
      return ['f', cm(pose.x), cm(pose.y), cm(pose.z), mm(pose.heading), cm(pose.speed), cm(pose.jump), flags, ...packBody(pose.body)];
    }
    case 'passenger':
      return ['r', pose.driver, pose.seat];
    case 'train':
      return ['t', cm(pose.x), cm(pose.y), cm(pose.z), mm(pose.heading)];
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
export function unpackPose(raw: unknown): Pose | null {
  if (!Array.isArray(raw)) return null;
  try {
    const place = () => ({ x: num(raw[1]), y: num(raw[2], -100, 1000), z: num(raw[3]), heading: num(raw[4], -1e4, 1e4) });
    switch (raw[0]) {
      case 'c': {
        const flags = num(raw[9], 0, 15);
        return {
          kind: 'car',
          ...place(),
          speed: num(raw[5], -200, 200),
          steer: num(raw[6], -2, 2),
          pitch: num(raw[7], -2, 2),
          roll: num(raw[8], -2, 2),
          braking: (flags & 1) > 0,
          drifting: (flags & 2) > 0,
          boosting: (flags & 4) > 0,
          siren: (flags & 8) > 0,
        };
      }
      case 'f': {
        const flags = num(raw[7], 0, 3);
        const body = raw.slice(8);
        return {
          kind: 'foot',
          ...place(),
          speed: num(raw[5], -50, 50),
          jump: num(raw[6], -1, 20),
          kit: (flags & 1) > 0,
          racket: (flags & 2) > 0,
          body: {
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
          },
        };
      }
      case 'r':
        return { kind: 'passenger', driver: word(raw[1]), seat: num(raw[2], 1, 12) };
      case 't':
        return { kind: 'train', ...place() };
      default:
        return null;
    }
  } catch {
    return null;
  }
}
