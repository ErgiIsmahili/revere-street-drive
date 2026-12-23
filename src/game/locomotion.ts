import type { HumanAnimClipName } from './humanCharacter';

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
