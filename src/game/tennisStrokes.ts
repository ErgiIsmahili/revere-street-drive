/**
 * Tennis strokes as a path for the racket hand. Everything is in meters for a 1.88 m player standing
 * at the origin: +x is his right, +y up and -z toward the net. No three.js here, so it runs in plain Node.
 *
 * Each stroke runs from 0 to 1. The racket is taken back by `READY_TO_HIT.back`, hits the ball at
 * `READY_TO_HIT.hit` and has finished at 1.
 */

type HitName = 'forehand' | 'backhand' | 'slice' | 'chop' | 'serve';
/** 'cheer' is what the winner does with the racket after match point. */
export type StrokeName = HitName | 'cheer';
export type V3 = readonly [number, number, number];

/** Racket fully back, and racket on the ball. The same for every stroke. */
export const READY_TO_HIT = { back: 0.32, hit: 0.56 } as const;

/** Angle between the fingers and the racket in the hand. */
export const GRIP_ANGLE = 0.95;
/** From the middle of the hand to the middle of the strings, and from the wrist to the middle of the hand. */
const HAND_TO_STRINGS = 0.45;
const WRIST_TO_PALM = 0.085;
const PALM_TO_HANDLE = 0.035;

interface Key {
  t: number;
  /** Wrist of the racket hand. */
  hand: V3;
  /** Where the racket points, from the hand to the tip. */
  racket: V3;
  /** Where the palm faces. On a forehand this is also the side of the strings that hits. */
  palm: V3;
  elbow: V3;
  /** Free hand, used while it is not on the racket. */
  left: V3;
  /** How much the left hand holds the racket (0..1), and how far up the handle. */
  grab: number;
  grabAt?: number;
  /** Turn of the whole body and of the upper body on top, in radians. Positive turns to the left. */
  body: number;
  turn: number;
  lean: number;
  /** How far the knees let the hips sink. */
  sink: number;
}

const READY: Key = {
  t: 0,
  hand: [0.13, 1.03, -0.36],
  racket: [-0.42, 0.42, -0.8],
  palm: [-0.85, -0.45, 0.2],
  elbow: [0.44, 0.98, 0.12],
  left: [-0.16, 1.1, -0.4],
  grab: 1,
  grabAt: 0.24,
  body: 0,
  turn: 0,
  lean: 0.24,
  sink: 0.08,
};

const STROKES: Record<StrokeName, readonly Key[]> = {
  // Turn sideways, racket up; drop it below the ball; swing up through it and over the other shoulder
  forehand: [
    READY,
    { t: 0.16, hand: [0.34, 1.2, -0.2], racket: [0.1, 0.92, -0.2], palm: [-0.55, 0.1, -0.85], elbow: [0.62, 1.1, 0.18], left: [0.02, 1.28, -0.46], grab: 0.4, grabAt: 0.24, body: -0.4, turn: -0.35, lean: 0.14, sink: 0.08 },
    { t: 0.32, hand: [0.56, 1.32, 0.14], racket: [0.25, 0.72, 0.55], palm: [0.2, -0.6, -0.75], elbow: [0.78, 1.26, 0.42], left: [0.3, 1.3, -0.46], grab: 0, body: -0.75, turn: -0.6, lean: 0.14, sink: 0.11 },
    { t: 0.46, hand: [0.58, 0.98, 0.12], racket: [0.5, -0.28, 0.75], palm: [0.55, -0.6, -0.6], elbow: [0.62, 1.12, 0.4], left: [0.2, 1.24, -0.48], grab: 0, body: -0.5, turn: -0.42, lean: 0.17, sink: 0.13 },
    { t: 0.56, hand: [0.46, 1.02, -0.26], racket: [0.94, -0.06, -0.2], palm: [-0.16, -0.04, -1], elbow: [0.42, 1.12, 0.05], left: [-0.16, 1.24, -0.36], grab: 0, body: -0.12, turn: -0.02, lean: 0.14, sink: 0.08 },
    { t: 0.7, hand: [0.16, 1.4, -0.5], racket: [0.2, 0.75, -0.62], palm: [-0.85, -0.3, -0.55], elbow: [0.46, 1.3, -0.3], left: [-0.34, 1.26, -0.24], grab: 0, body: 0.12, turn: 0.3, lean: 0.08, sink: 0.03 },
    { t: 0.85, hand: [-0.2, 1.53, -0.3], racket: [-0.45, 0.35, 0.8], palm: [-0.75, -0.5, -0.3], elbow: [0.3, 1.5, -0.55], left: [-0.36, 1.3, -0.24], grab: 0.25, grabAt: 0.12, body: 0.25, turn: 0.52, lean: 0.06, sink: 0.03 },
    { t: 1, hand: [-0.24, 1.46, -0.22], racket: [-0.4, -0.15, 0.9], palm: [-0.8, -0.5, -0.4], elbow: [0.26, 1.42, -0.52], left: [-0.36, 1.2, -0.28], grab: 0.25, grabAt: 0.12, body: 0.22, turn: 0.52, lean: 0.08, sink: 0.05 },
  ],
  // Two hands: both shoulders turn away, then unwind, finishing over the right shoulder
  backhand: [
    READY,
    { t: 0.16, hand: [-0.12, 1.12, -0.32], racket: [-0.45, 0.8, -0.2], palm: [-0.5, -0.4, 0.75], elbow: [0.3, 1.06, -0.2], left: [-0.3, 1.2, -0.2], grab: 1, grabAt: 0.12, body: 0.4, turn: 0.35, lean: 0.16, sink: 0.08 },
    { t: 0.32, hand: [-0.36, 1.14, -0.08], racket: [-0.42, 0.55, 0.72], palm: [-0.35, -0.75, 0.4], elbow: [0.05, 1.08, -0.34], left: [-0.5, 1.2, 0.1], grab: 1, grabAt: 0.1, body: 0.8, turn: 0.55, lean: 0.16, sink: 0.11 },
    { t: 0.46, hand: [-0.4, 0.92, -0.12], racket: [-0.6, -0.3, 0.7], palm: [-0.65, -0.45, 0.55], elbow: [0, 1.02, -0.38], left: [-0.5, 1, 0.1], grab: 1, grabAt: 0.1, body: 0.6, turn: 0.45, lean: 0.18, sink: 0.13 },
    { t: 0.56, hand: [-0.26, 0.98, -0.4], racket: [-0.96, -0.08, -0.16], palm: [-0.14, 0.05, 1], elbow: [0.16, 1.1, -0.3], left: [-0.4, 1, -0.3], grab: 1, grabAt: 0.1, body: 0.2, turn: 0.18, lean: 0.14, sink: 0.08 },
    { t: 0.7, hand: [0.06, 1.3, -0.54], racket: [-0.4, 0.62, -0.62], palm: [0.65, 0.3, 0.6], elbow: [0.42, 1.2, -0.3], left: [-0.2, 1.3, -0.5], grab: 1, grabAt: 0.1, body: -0.1, turn: -0.12, lean: 0.08, sink: 0.03 },
    { t: 0.85, hand: [0.3, 1.5, -0.34], racket: [0.45, 0.5, 0.72], palm: [0.6, 0.5, -0.5], elbow: [0.6, 1.36, -0.1], left: [0.05, 1.44, -0.45], grab: 1, grabAt: 0.1, body: -0.25, turn: -0.35, lean: 0.06, sink: 0.03 },
    { t: 1, hand: [0.32, 1.46, -0.28], racket: [0.4, 0.2, 0.88], palm: [0.5, 0.6, -0.4], elbow: [0.6, 1.3, -0.05], left: [0.05, 1.4, -0.4], grab: 1, grabAt: 0.1, body: -0.22, turn: -0.32, lean: 0.08, sink: 0.05 },
  ],
  // One-handed backhand slice: high to low, strings open, arms spread apart at the end
  slice: [
    READY,
    { t: 0.16, hand: [-0.1, 1.24, -0.32], racket: [-0.2, 0.95, -0.05], palm: [-0.4, -0.1, 0.9], elbow: [0.3, 1.2, -0.3], left: [-0.26, 1.4, -0.24], grab: 1, grabAt: 0.26, body: 0.4, turn: 0.35, lean: 0.14, sink: 0.08 },
    { t: 0.32, hand: [-0.3, 1.42, -0.12], racket: [0.05, 0.72, 0.68], palm: [-0.35, -0.6, 0.65], elbow: [0.06, 1.3, -0.42], left: [-0.36, 1.6, 0.1], grab: 1, grabAt: 0.26, body: 0.8, turn: 0.55, lean: 0.12, sink: 0.1 },
    { t: 0.46, hand: [-0.28, 1.3, -0.24], racket: [-0.45, 0.55, 0.6], palm: [-0.25, -0.65, 0.7], elbow: [0.08, 1.24, -0.42], left: [-0.36, 1.36, 0.16], grab: 0.3, grabAt: 0.26, body: 0.7, turn: 0.45, lean: 0.16, sink: 0.12 },
    { t: 0.56, hand: [-0.2, 1.04, -0.46], racket: [-0.95, 0.12, -0.2], palm: [-0.2, -0.4, 0.9], elbow: [0.1, 1.22, -0.42], left: [-0.42, 1.2, 0.2], grab: 0, body: 0.5, turn: 0.28, lean: 0.18, sink: 0.12 },
    { t: 0.75, hand: [0.16, 0.86, -0.58], racket: [-0.45, 0.1, -0.88], palm: [0.2, -0.85, 0.3], elbow: [0.36, 1.06, -0.36], left: [-0.5, 1.12, 0.32], grab: 0, body: 0.35, turn: 0.12, lean: 0.18, sink: 0.1 },
    { t: 1, hand: [0.4, 0.98, -0.44], racket: [0.1, 0.35, -0.92], palm: [0.4, -0.75, -0.1], elbow: [0.56, 1.06, -0.1], left: [-0.5, 1.1, 0.26], grab: 0, body: 0.2, turn: 0, lean: 0.14, sink: 0.07 },
  ],
  // Forehand slice
  chop: [
    READY,
    { t: 0.16, hand: [0.34, 1.26, -0.22], racket: [0.1, 0.95, -0.1], palm: [-0.5, 0.05, -0.85], elbow: [0.62, 1.14, 0.12], left: [0.02, 1.28, -0.46], grab: 0.3, grabAt: 0.24, body: -0.35, turn: -0.3, lean: 0.14, sink: 0.08 },
    { t: 0.32, hand: [0.5, 1.5, 0.04], racket: [0.1, 0.9, 0.38], palm: [-0.2, 0.35, -0.9], elbow: [0.72, 1.3, 0.3], left: [0.24, 1.3, -0.46], grab: 0, body: -0.65, turn: -0.5, lean: 0.12, sink: 0.1 },
    { t: 0.46, hand: [0.56, 1.28, -0.08], racket: [0.7, 0.55, 0.3], palm: [-0.1, 0.5, -0.85], elbow: [0.62, 1.16, 0.26], left: [0.1, 1.24, -0.46], grab: 0, body: -0.45, turn: -0.35, lean: 0.16, sink: 0.12 },
    { t: 0.56, hand: [0.46, 1.04, -0.32], racket: [0.94, 0.12, -0.2], palm: [-0.15, 0.4, -0.9], elbow: [0.44, 1.06, 0], left: [-0.14, 1.22, -0.36], grab: 0, body: -0.2, turn: -0.1, lean: 0.18, sink: 0.12 },
    { t: 0.75, hand: [0.2, 0.92, -0.56], racket: [0.45, 0.12, -0.86], palm: [-0.35, 0.85, -0.1], elbow: [0.42, 1, -0.2], left: [-0.36, 1.2, -0.2], grab: 0, body: 0, turn: 0.15, lean: 0.18, sink: 0.1 },
    { t: 1, hand: [-0.08, 1.04, -0.48], racket: [-0.4, 0.4, -0.8], palm: [-0.5, 0.7, 0.3], elbow: [0.36, 1.04, -0.2], left: [-0.36, 1.2, -0.24], grab: 0.2, grabAt: 0.14, body: 0.08, turn: 0.25, lean: 0.14, sink: 0.07 },
  ],
  // Toss, racket up; drop it behind the back; reach up and hit; follow through past the left hip
  serve: [
    { t: 0, hand: [0.14, 1.08, -0.34], racket: [-0.2, 0.45, -0.85], palm: [-0.9, -0.2, 0.1], elbow: [0.44, 1, 0.12], left: [-0.1, 1.04, -0.42], grab: 0, body: -0.55, turn: -0.15, lean: 0.08, sink: 0.02 },
    { t: 0.12, hand: [0.4, 0.96, -0.02], racket: [0.35, -0.3, 0.6], palm: [-0.7, 0.1, 0.5], elbow: [0.62, 1.1, 0.2], left: [-0.14, 1.5, -0.5], grab: 0, body: -0.7, turn: -0.25, lean: 0.02, sink: 0.05 },
    { t: 0.32, hand: [0.5, 1.62, 0.16], racket: [-0.15, 0.95, -0.25], palm: [-0.55, -0.05, -0.8], elbow: [0.72, 1.36, 0.24], left: [-0.1, 2.02, -0.24], grab: 0, body: -0.8, turn: -0.35, lean: -0.16, sink: 0.13 },
    { t: 0.45, hand: [0.32, 1.74, 0.14], racket: [0.1, -0.85, 0.5], palm: [-0.75, 0.05, 0.45], elbow: [0.62, 1.78, 0], left: [-0.16, 1.66, -0.4], grab: 0, body: -0.5, turn: -0.1, lean: -0.1, sink: 0.04 },
    { t: 0.56, hand: [0.2, 2.02, -0.16], racket: [0.05, 0.96, -0.24], palm: [-0.1, -0.22, -0.96], elbow: [0.34, 1.76, -0.1], left: [-0.2, 1.3, -0.34], grab: 0, body: -0.1, turn: 0.12, lean: 0.06, sink: -0.02 },
    { t: 0.7, hand: [0.02, 1.62, -0.56], racket: [-0.1, -0.35, -0.92], palm: [0.4, -0.85, 0.3], elbow: [0.4, 1.56, -0.4], left: [-0.24, 1.18, -0.22], grab: 0, body: 0.1, turn: 0.35, lean: 0.28, sink: 0.04 },
    { t: 0.85, hand: [-0.26, 1.02, -0.4], racket: [-0.45, -0.75, -0.2], palm: [0.5, -0.35, 0.75], elbow: [0.2, 1.2, -0.5], left: [-0.3, 1.16, -0.2], grab: 0, body: 0.2, turn: 0.45, lean: 0.34, sink: 0.08 },
    { t: 1, hand: [-0.3, 1, -0.32], racket: [-0.5, -0.45, 0.5], palm: [0.4, -0.5, 0.6], elbow: [0.18, 1.14, -0.46], left: [-0.32, 1.18, -0.22], grab: 0.2, grabAt: 0.14, body: 0.2, turn: 0.4, lean: 0.26, sink: 0.08 },
  ],
  // Gather, both arms up, and once more
  cheer: [
    READY,
    { t: 0.12, hand: [0.32, 1.02, -0.3], racket: [0.1, 0.9, -0.35], palm: [-0.9, -0.1, -0.3], elbow: [0.55, 1.05, 0.12], left: [-0.32, 1.05, -0.3], grab: 0, body: 0, turn: 0, lean: 0.3, sink: 0.14 },
    { t: 0.24, hand: [0.4, 1.98, -0.08], racket: [0.2, 0.97, 0.05], palm: [-0.25, 0, -0.95], elbow: [0.52, 1.66, 0.02], left: [-0.42, 1.98, -0.08], grab: 0, body: 0, turn: 0, lean: -0.12, sink: -0.02 },
    { t: 0.42, hand: [0.44, 1.74, -0.2], racket: [0.15, 0.95, -0.25], palm: [-0.35, 0, -0.9], elbow: [0.58, 1.4, 0], left: [-0.46, 1.72, -0.2], grab: 0, body: 0.12, turn: 0.12, lean: 0.02, sink: 0.08 },
    { t: 0.56, hand: [0.42, 2, -0.06], racket: [0.25, 0.95, 0.08], palm: [-0.25, 0, -0.95], elbow: [0.54, 1.68, 0.04], left: [-0.44, 2, -0.06], grab: 0, body: -0.1, turn: -0.12, lean: -0.14, sink: -0.02 },
    { t: 0.78, hand: [0.42, 1.94, -0.08], racket: [0.22, 0.96, 0.02], palm: [-0.25, 0, -0.95], elbow: [0.54, 1.62, 0.04], left: [-0.44, 1.92, -0.08], grab: 0, body: 0, turn: 0, lean: -0.1, sink: 0 },
    { t: 1, hand: [0.36, 1.2, -0.26], racket: [0.3, 0.6, -0.7], palm: [-0.8, -0.2, -0.3], elbow: [0.56, 1.1, 0.1], left: [-0.34, 1.16, -0.26], grab: 0, body: 0, turn: 0, lean: 0.06, sink: 0.02 },
  ],
};

/** Middle of the strings when each stroke meets the ball, if nobody says where the ball is. */
export const HIT_POINT: Record<HitName, V3> = {
  forehand: [0.95, 0.98, -0.45],
  backhand: [-0.74, 0.95, -0.5],
  slice: [-0.66, 1.1, -0.62],
  chop: [0.95, 1.1, -0.48],
  serve: [0.25, 2.56, -0.4],
};

/** Each stroke at the moment of the hit. */
const AT_HIT = Object.fromEntries(
  Object.entries(STROKES).map(([name, keys]) => [name, keys.find((k) => k.t === READY_TO_HIT.hit)!])
) as Record<HitName, Key>;
const _racket: [number, number, number] = [0, 0, 0];
const _palm: [number, number, number] = [0, 0, 0];
const _fingers: [number, number, number] = [0, 0, 0];

/** A pose along a stroke. Reused between calls, so nothing is allocated while playing. */
export interface StrokePose {
  hand: [number, number, number];
  racket: [number, number, number];
  palm: [number, number, number];
  elbow: [number, number, number];
  left: [number, number, number];
  grab: number;
  grabAt: number;
  body: number;
  turn: number;
  lean: number;
  sink: number;
}

export function newStrokePose(): StrokePose {
  const v = (): [number, number, number] => [0, 0, 0];
  return { hand: v(), racket: v(), palm: v(), elbow: v(), left: v(), grab: 0, grabAt: 0, body: 0, turn: 0, lean: 0, sink: 0 };
}

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

/** A smooth curve through the values at four neighboring keys. */
function curve(a: number, b: number, c: number, d: number, ta: number, tb: number, tc: number, td: number, t: number): number {
  const span = tc - tb;
  const u = (t - tb) / span;
  const m0 = tb > ta ? ((c - a) / (tc - ta)) * span : 0;
  const m1 = td > tc ? ((d - b) / (td - tb)) * span : 0;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * b + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * c + (u3 - u2) * m1;
}

/**
 * Fills `out` with the pose at point `t` (0..1) of a stroke. `ball`, if given, is where the ball gets
 * hit, and the swing bends to put the strings there as far as the arm reaches.
 */
export function strokeAt(name: StrokeName, t: number, out: StrokePose, ball?: V3 | null): void {
  // Names come from other players too
  if (!Object.hasOwn(STROKES, name)) name = 'forehand';
  const keys = STROKES[name];
  const at = clamp(t, 0, 1);
  let i = 0;
  while (i < keys.length - 2 && at > keys[i + 1].t) i++;
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k0 = keys[Math.max(0, i - 1)];
  const k3 = keys[Math.min(keys.length - 1, i + 2)];
  const mix = (get: (k: Key) => number): number => curve(get(k0), get(k1), get(k2), get(k3), k0.t, k1.t, k2.t, k3.t, at);
  for (let a = 0; a < 3; a++) {
    out.hand[a] = mix((k) => k.hand[a]);
    out.racket[a] = mix((k) => k.racket[a]);
    out.palm[a] = mix((k) => k.palm[a]);
    out.elbow[a] = mix((k) => k.elbow[a]);
    out.left[a] = mix((k) => k.left[a]);
  }
  out.grab = clamp(mix((k) => k.grab), 0, 1);
  out.grabAt = mix((k) => k.grabAt ?? 0.14);
  out.body = mix((k) => k.body);
  out.turn = mix((k) => k.turn);
  out.lean = mix((k) => k.lean);
  out.sink = mix((k) => k.sink);
  squareUp(out.racket, out.palm);

  if (!ball || name === 'cheer') return;
  // Bend the swing around the hit, fading out toward the take-back and the finish
  const d = at < READY_TO_HIT.hit ? (READY_TO_HIT.hit - at) / 0.2 : (at - READY_TO_HIT.hit) / 0.3;
  const w = d < 1 ? (1 - d * d) * (1 - d * d) : 0;
  if (w <= 0) return;
  const hit = AT_HIT[name];
  const lift = ball[1] - HIT_POINT[name][1];
  // The racket head goes up or down with the ball, and the arm does the rest
  const tilt = name === 'serve' ? 0 : clamp(lift * 0.9, -0.8, 1.1);
  for (let a = 0; a < 3; a++) {
    _racket[a] = hit.racket[a];
    _palm[a] = hit.palm[a];
  }
  tiltRacket(_racket, _palm, tilt);
  tiltRacket(out.racket, out.palm, tilt * w);
  fingersFor(_racket, _palm, 1, _fingers);
  for (let a = 0; a < 3; a++) {
    const strings = hit.hand[a] + _fingers[a] * WRIST_TO_PALM + _palm[a] * PALM_TO_HANDLE + _racket[a] * HAND_TO_STRINGS;
    const shift = clamp(ball[a] - strings, -0.75, 0.75) * w;
    out.hand[a] += shift;
    out.elbow[a] += shift * 0.6;
  }
  // Down to a low ball, and up on straight legs to a high one
  if (lift < 0) {
    out.sink -= lift * 0.3 * w;
    out.lean -= lift * 0.45 * w;
  } else {
    out.sink *= 1 - Math.min(1, lift * 1.4) * w;
    out.lean *= 1 - Math.min(0.7, lift) * w;
  }
}

/** Raises the head of the racket, or lowers it, and turns the palm with it. */
function tiltRacket(racket: [number, number, number], palm: [number, number, number], tilt: number): void {
  squareUp(racket, palm);
  racket[1] += tilt;
  squareUp(racket, palm);
}

/** Makes both unit length, and the palm face at a right angle to the racket. */
function squareUp(racket: [number, number, number], palm: [number, number, number]): void {
  const n = Math.hypot(racket[0], racket[1], racket[2]) || 1;
  for (let a = 0; a < 3; a++) racket[a] /= n;
  const along = palm[0] * racket[0] + palm[1] * racket[1] + palm[2] * racket[2];
  for (let a = 0; a < 3; a++) palm[a] -= racket[a] * along;
  const m = Math.hypot(palm[0], palm[1], palm[2]) || 1;
  for (let a = 0; a < 3; a++) palm[a] /= m;
}

/** Which way the fingers point when the hand holds the racket like this. `side` is 1 for the right hand. */
export function fingersFor(racket: V3, palm: V3, side: 1 | -1, out: [number, number, number]): void {
  const c = Math.cos(GRIP_ANGLE);
  const s = Math.sin(GRIP_ANGLE) * side;
  out[0] = c * racket[0] - s * (racket[1] * palm[2] - racket[2] * palm[1]);
  out[1] = c * racket[1] - s * (racket[2] * palm[0] - racket[0] * palm[2]);
  out[2] = c * racket[2] - s * (racket[0] * palm[1] - racket[1] * palm[0]);
}

/** Middle of the strings for a wrist, fingers, palm and racket direction. */
export function stringsAt(pose: StrokePose, fingers: V3, out: [number, number, number]): void {
  for (let a = 0; a < 3; a++) {
    out[a] = pose.hand[a] + fingers[a] * WRIST_TO_PALM + pose.palm[a] * PALM_TO_HANDLE + pose.racket[a] * HAND_TO_STRINGS;
  }
}

/** Wrist of the left hand when it holds the handle `up` meters above the right hand. */
export function leftWristOnRacket(
  wrist: V3,
  fingers: V3,
  palm: V3,
  racket: V3,
  up: number,
  leftFingers: V3,
  leftPalm: V3,
  out: [number, number, number]
): void {
  for (let a = 0; a < 3; a++) {
    out[a] =
      wrist[a] +
      fingers[a] * WRIST_TO_PALM +
      palm[a] * PALM_TO_HANDLE +
      racket[a] * up -
      leftFingers[a] * WRIST_TO_PALM -
      leftPalm[a] * PALM_TO_HANDLE;
  }
}
