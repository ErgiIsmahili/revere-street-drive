/**
 * The place to try out guns: the open ground north of the steel frame at Suffolk Downs. Places are in meters from where the
 * player stands, `ahead` toward the frame and `right` across. No three.js, so that scripts/verify-aim.mjs can use it.
 */
export const RANGE = { x: 4, z: 2344, heading: 2.88 };
/** Where the car waits, beside the player. */
export const RANGE_CAR = { ahead: -7, right: -6 };

export interface TargetSpot {
  /** A board in the shape of somebody from the waist up, or a round steel plate. */
  kind: 'board' | 'plate';
  ahead: number;
  right: number;
  /** Slides to and fro: how far to each side (m), and how long there and back takes (s). */
  slides?: { by: number; every: number };
  /** Larger than the others by so much, to be seen from far away. */
  large?: number;
  /** How high its middle is (m), for a plate that has to be seen over a fence. */
  high?: number;
}

/** The near ones come first. Three of them move. */
export const TARGETS: readonly TargetSpot[] = [
  { kind: 'board', ahead: 9, right: -2.2 },
  { kind: 'board', ahead: 11.5, right: 3.4 },
  { kind: 'plate', ahead: 14, right: -6 },
  { kind: 'board', ahead: 17, right: 0.4, slides: { by: 3.2, every: 5.2 } },
  { kind: 'plate', ahead: 20, right: 6.8 },
  { kind: 'board', ahead: 23, right: -7.4 },
  { kind: 'board', ahead: 27, right: 3, slides: { by: 5, every: 6.4 } },
  { kind: 'plate', ahead: 30, right: -2.4 },
  { kind: 'board', ahead: 34, right: 9 },
  { kind: 'board', ahead: 39, right: -4.5, slides: { by: 4.2, every: 7.5 } },
];

/** For whoever has a scope: far out to the right, over the open ground. They are not part of a round, and get up again by themselves. */
export const FAR_TARGETS: readonly TargetSpot[] = [
  { kind: 'plate', ahead: 24.7, right: 76.1, large: 3.2, high: 5 },
  { kind: 'plate', ahead: 29, right: 116.4, large: 4.2, high: 5.8 },
  { kind: 'plate', ahead: 29.5, right: 167.4, large: 5.2, high: 6.6 },
];

/** Shipping containers behind it all, and concrete barriers to stand behind. `turn` is from across to ahead. */
export const CONTAINERS: readonly { ahead: number; right: number; turn: number; color: number; on?: boolean }[] = [
  { ahead: 48, right: -13, turn: 0.03, color: 0x8a3b2a },
  { ahead: 48.4, right: 0.2, turn: -0.02, color: 0x2f4a63 },
  { ahead: 47.8, right: 13.4, turn: 0.05, color: 0x5d6660 },
  { ahead: 48.2, right: -6, turn: -0.01, color: 0xa9762c, on: true },
  { ahead: 30, right: -16.5, turn: 1.5, color: 0x3c5a45 },
  { ahead: 24, right: 17.5, turn: 1.62, color: 0x8a3b2a },
];
export const CONTAINER = { long: 12.19, wide: 2.44, high: 2.59 };

export const BARRIERS: readonly { ahead: number; right: number; turn: number }[] = [
  { ahead: 3.2, right: 2.6, turn: 0.06 },
  { ahead: 6.4, right: -5.6, turn: -0.12 },
  { ahead: 13, right: 7.4, turn: 0.1 },
  { ahead: 19, right: -3.6, turn: -0.05 },
];
export const BARRIER = { long: 3.05, wide: 0.6, high: 0.81 };

/** A place on the range on the map. */
export function onRange(ahead: number, right: number): { x: number; z: number } {
  const [s, c] = [Math.sin(RANGE.heading), Math.cos(RANGE.heading)];
  return { x: RANGE.x + s * ahead + c * right, z: RANGE.z - c * ahead + s * right };
}
