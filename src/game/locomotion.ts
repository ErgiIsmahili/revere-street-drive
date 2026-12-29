import type { BallClipName, HumanAnimClipName } from './humanCharacter';

/**
 * Matches running and walking animations to how fast a character really moves, so planted
 * feet stay put instead of sliding. No three.js here, so it can be tested in plain Node.
 */

/** Meters per second each clip covers at normal speed, from the root motion in its GLB file. */
export const CLIP_GROUND_SPEED: Partial<Record<HumanAnimClipName, number>> = {
  walk: 1.67,
  jog: 3.59,
  run: 5.83,
  run_back: 4.54,
  run_strafe_left: 5.58,
  run_strafe_right: 5.8,
  def_left: 1.95,
  def_right: 1.91,
};

/** Point in each clip (0..1) when the left foot is planted. Used to switch clips mid-stride. */
const LEFT_FOOT_PHASE: Partial<Record<HumanAnimClipName, number>> = {
  walk: 0.94,
  jog: 0.05,
  run: 0.03,
  run_back: 0.06,
  run_strafe_left: 0.03,
  run_strafe_right: 0.52,
  def_left: 0.11,
  def_right: 0.15,
};

const MIN_RATE = 0.5;
const MAX_RATE = 1.9;

export interface Locomotion {
  anim: HumanAnimClipName;
  /** Playback rate. Negative plays the clip backwards, for a slow backpedal. */
  animSpeed: number;
}

const wasIn = (prev: HumanAnimClipName, ...clips: HumanAnimClipName[]): boolean => clips.includes(prev);

/**
 * Picks a clip from velocity relative to where the body faces.
 * Each switch point moves slightly in favor of the current clip, which stops flickering
 * between two clips when the speed hovers near a boundary.
 */
export function pickLocomotion(forward: number, right: number, prev: HumanAnimClipName): Locomotion {
  const speed = Math.hypot(forward, right);
  if (speed < (prev === 'idle' ? 0.3 : 0.2)) return { anim: 'idle', animSpeed: 1 };

  const wasSideways = wasIn(prev, 'def_left', 'def_right', 'run_strafe_left', 'run_strafe_right');
  let anim: HumanAnimClipName;
  if (Math.abs(right) > Math.abs(forward) * (wasSideways ? 0.9 : 1.2)) {
    const running = speed > (wasIn(prev, 'run_strafe_left', 'run_strafe_right') ? 2.9 : 3.4);
    if (running) anim = right < 0 ? 'run_strafe_left' : 'run_strafe_right';
    else anim = right < 0 ? 'def_left' : 'def_right';
  } else if (forward < 0) {
    anim = speed > (prev === 'run_back' ? 1.9 : 2.4) ? 'run_back' : 'walk';
  } else if (speed > (prev === 'run' ? 3.8 : 4.2)) {
    // Normal running pace is 4.9 m/s. A sped-up jog there makes the legs flutter
    anim = 'run';
  } else if (speed > (wasIn(prev, 'jog', 'run') ? 2.1 : 2.6)) {
    anim = 'jog';
  } else {
    anim = 'walk';
  }

  const rate = Math.max(MIN_RATE, Math.min(MAX_RATE, speed / CLIP_GROUND_SPEED[anim]!));
  return { anim, animSpeed: anim === 'walk' && forward < 0 ? -rate : rate };
}

/** No further than this do the legs turn away from the chest (radians). */
const LEGS_TURN = 1.15;
/** Standing with a gun up, the right foot is behind. */
const STANCE = -0.42;

/**
 * Aiming, the chest stays on the target while the legs walk any way: they turn to where they go and walk forward there, or backward
 * once that is behind. This is what keeps people upright, since the recorded side steps are those of a crouching defender.
 * `legsYaw` is to the left, `along` is the speed for the legs.
 */
export function stepsWithGun(ahead: number, aside: number, aims: boolean, back: boolean): { along: number; legsYaw: number; back: boolean } {
  const speed = Math.hypot(ahead, aside);
  // Running freely, the body is on its way around to where it goes
  if (!aims) return { along: speed, legsYaw: 0, back: false };
  if (speed < 0.3) return { along: 0, legsYaw: STANCE, back };
  const way = Math.atan2(aside, ahead);
  const behind = Math.abs(way) > (back ? 1.4 : 1.8);
  const turn = behind ? way - Math.sign(way) * Math.PI : way;
  return { along: behind ? -speed : speed, legsYaw: -Math.max(-LEGS_TURN, Math.min(LEGS_TURN, turn)), back: behind };
}

/**
 * Where to start the next clip so the same foot stays on the ground through the blend.
 * Returns 0 when either clip isn't a stride (idle or jump).
 */
export function matchStridePhase(
  prev: HumanAnimClipName,
  prevPhase: number,
  next: HumanAnimClipName
): number {
  const from = LEFT_FOOT_PHASE[prev];
  const to = LEFT_FOOT_PHASE[next];
  if (from === undefined || to === undefined) return 0;
  return (((prevPhase - from + to) % 1) + 1) % 1;
}

/**
 * Dribbling. Every ball_* clip holds the whole motion, ball included, for the right hand; the
 * `_lefty` version is its mirror image. Made by scripts/people/ball_moves.py.
 */

/** Meters per second each dribbling clip covers at normal speed on the 1.88 m athletes. */
const DRIBBLE_SPEED: Partial<Record<BallClipName, number>> = {
  ball_walk: 1.36,
  ball_drive: 3.05,
  ball_run: 5.18,
  ball_side: 1.45,
  ball_strafe_left: 4.96,
  ball_strafe_right: 5.15,
  ball_back: 1.25,
  ball_run_back: 4.03,
};

/** When the ball hits the floor, meets the hand and leaves it again, as points in the clip (0..1). */
const DRIBBLE_BEATS: Record<BallClipName, { floor: number; caught: number; pushed: number }> = {
  ball_idle: { floor: 0.822, caught: 0.025, pushed: 0.675 },
  ball_walk: { floor: 0.013, caught: 0.233, pushed: 0.85 },
  ball_drive: { floor: 0.907, caught: 0.129, pushed: 0.774 },
  ball_run: { floor: 0.927, caught: 0.143, pushed: 0.771 },
  ball_side: { floor: 0.681, caught: 0.889, pushed: 0.528 },
  ball_strafe_left: { floor: 0.823, caught: 0.033, pushed: 0.667 },
  ball_strafe_right: { floor: 0.023, caught: 0.233, pushed: 0.867 },
  ball_back: { floor: 0.535, caught: 0.815, pushed: 0.352 },
  ball_run_back: { floor: 0.541, caught: 0.75, pushed: 0.393 },
  ball_cross: { floor: 0.542, caught: 0.765, pushed: 0.324 },
};

const wrap01 = (x: number): number => ((x % 1) + 1) % 1;

export function isBallClip(clip: HumanAnimClipName): boolean {
  return clip.startsWith('ball_');
}

export function rightHandClip(clip: HumanAnimClipName): BallClipName {
  return clip.replace('_lefty', '') as BallClipName;
}

/** True for two moving or standing dribbles with the same hand, but not for a crossover. */
export function isSameHandDribble(a: HumanAnimClipName, b: HumanAnimClipName): boolean {
  if (!isBallClip(a) || !isBallClip(b)) return false;
  if (rightHandClip(a) === 'ball_cross' || rightHandClip(b) === 'ball_cross') return false;
  return a.endsWith('_lefty') === b.endsWith('_lefty');
}

/**
 * Picks the dribble for a speed and direction. `intent` is the speed the player is asking for: a
 * standing start goes straight to the running dribble instead of flashing through the slower ones.
 */
export function pickDribble(
  forward: number,
  right: number,
  prev: HumanAnimClipName,
  hand: 1 | -1,
  intent = 0
): Locomotion {
  const speed = Math.hypot(forward, right);
  // The clips are right-handed, so moving left with the ball in the left hand is their "right"
  const side = right * hand;
  const was = isBallClip(prev) ? rightHandClip(prev) : prev;
  const suffix = hand < 0 ? '_lefty' : '';
  const named = (clip: BallClipName): HumanAnimClipName => (clip + suffix) as HumanAnimClipName;
  if (speed < (was === 'ball_idle' ? 0.35 : 0.22)) return { anim: named('ball_idle'), animSpeed: 1 };

  const pace = Math.max(speed, intent);
  const wasSideways = wasIn(was, 'ball_side', 'ball_strafe_left', 'ball_strafe_right');
  let clip: BallClipName;
  if (Math.abs(side) > Math.abs(forward) * (wasSideways ? 0.9 : 1.2)) {
    if (pace > (wasIn(was, 'ball_strafe_left', 'ball_strafe_right') ? 2.4 : 2.9)) {
      clip = side < 0 ? 'ball_strafe_left' : 'ball_strafe_right';
    } else clip = 'ball_side';
  } else if (forward < 0) {
    clip = pace > (was === 'ball_run_back' ? 1.8 : 2.3) ? 'ball_run_back' : 'ball_back';
  } else if (pace > (was === 'ball_run' ? 3.9 : 4.3)) {
    clip = 'ball_run';
  } else {
    clip = pace > (was === 'ball_drive' ? 1.8 : 2.2) ? 'ball_drive' : 'ball_walk';
  }

  // Never so slow that the ball hangs in the air
  const rate = Math.max(0.72, Math.min(1.5, speed / DRIBBLE_SPEED[clip]!));
  // The recorded shuffle goes away from the ball. Played backwards, it goes toward it
  return { anim: named(clip), animSpeed: clip === 'ball_side' && side > 0 ? -rate : rate };
}

/**
 * A defender's slide. The two def_ clips crouch almost to the floor, so this uses the legs of the
 * recorded sideways shuffle instead; the guarding pose takes care of the arms.
 */
export function pickGuardStep(steps: Locomotion, sideSpeed: number): Locomotion {
  if (steps.anim !== 'def_left' && steps.anim !== 'def_right') return steps;
  return {
    anim: steps.anim === 'def_left' ? 'ball_side' : 'ball_side_lefty',
    animSpeed: Math.max(0.6, Math.min(MAX_RATE, sideSpeed / DRIBBLE_SPEED.ball_side!)),
  };
}

/** Where the ball is in its dribble: 0 on the floor, 1 meets the hand, 2 leaves it, 3 on the floor again. */
export function beatAt(clip: BallClipName, phase: number): number {
  const { floor, caught, pushed } = DRIBBLE_BEATS[clip];
  const t = wrap01(phase - floor);
  const catchAt = wrap01(caught - floor);
  const pushAt = wrap01(pushed - floor);
  if (t < catchAt) return t / catchAt;
  if (t < pushAt) return 1 + (t - catchAt) / (pushAt - catchAt);
  return 2 + (t - pushAt) / (1 - pushAt);
}

function phaseAt(clip: BallClipName, beat: number): number {
  const { floor, caught, pushed } = DRIBBLE_BEATS[clip];
  const catchAt = wrap01(caught - floor);
  const pushAt = wrap01(pushed - floor);
  if (beat < 1) return wrap01(floor + beat * catchAt);
  if (beat < 2) return wrap01(floor + catchAt + (beat - 1) * (pushAt - catchAt));
  return wrap01(floor + pushAt + (beat - 2) * (1 - pushAt));
}

/** Where to start the next dribbling clip so the ball carries on from where it is. */
export function matchDribblePhase(prev: HumanAnimClipName, prevPhase: number, next: HumanAnimClipName): number {
  const to = rightHandClip(next);
  const from = isBallClip(prev) ? rightHandClip(prev) : null;
  if (to === 'ball_cross') {
    const { floor, pushed } = DRIBBLE_BEATS.ball_cross;
    const beat = from && from !== 'ball_cross' ? beatAt(from, prevPhase) : 1;
    // A falling ball just gets thrown across; otherwise there is a short wind-up first
    if (beat >= 2) return pushed + (beat - 2) * (floor - pushed);
    return 0.1 + Math.max(0, beat - 1) * (pushed - 0.1);
  }
  // Anything else starts, and every crossover ends, with the ball coming up under the hand
  if (!from || from === 'ball_cross') return phaseAt(to, 1.3);
  return phaseAt(to, beatAt(from, prevPhase));
}

/** Height of the ball in its dribble, 0 on the floor to 1 in the hand. */
export function dribbleHeight(clip: HumanAnimClipName, phase: number): number {
  return Math.abs(Math.sin(Math.PI * (phase - DRIBBLE_BEATS[rightHandClip(clip)].floor)));
}

/** True if the ball touches the floor while the clip moves from one phase by `step`, which can be negative. */
export function hitsFloor(clip: HumanAnimClipName, phase: number, step: number): boolean {
  const { floor } = DRIBBLE_BEATS[rightHandClip(clip)];
  return step >= 0 ? wrap01(floor - phase) < step : wrap01(phase - floor) < -step;
}
