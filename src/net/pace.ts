import { carryOn, turnBetween, type Motion, type Place, type Placed } from './motion';
import type { BodyPose } from './protocol';

/** Never more often than this near by (s). */
const LEAST = 1 / 15;
/** While moving, friends near by hear something at least this often, so that they notice soon when it stops (s). */
const MOST = 1.5;
/** Somebody standing still is still there (s). Short enough that the room does not fall asleep under them. */
const SIGN_OF_LIFE = 8;
/** Nobody hangs in the air for long after their messages stop (s). */
const IN_THE_AIR = 0.25;
/** What a friend's guess may be off by, near by (m and radians). People turn all the time, and nobody can tell exactly where to. */
const OFF = 0.16;
const TURNED = { car: 0.035, foot: 0.14, train: 0.035 };
/** A friend sees less from far away. This many meters more for each meter between them, up to a dot on the map. */
const FAR_OFF = 0.004;
const MOST_OFF = 12;
/** Further away than this, small things about a car or body cannot be seen (m). */
const DETAILS = 90;

/** How the others have to be told: how near the nearest of them is decides it. */
interface Pace {
  least: number;
  most: number;
  off: number;
}

/**
 * Decides when the others have to hear where the player is. They carry on what they heard last, so nothing has
 * to be said until that looks wrong to whoever is nearest. This keeps the number of messages low, which is what
 * the free room server is short of.
 */
export class PosePace {
  /** What the others know, and by when they expect to hear more. Null when they know nothing. */
  private known: { pose: Placed; how: Motion; at: number; quiet: number } | null = null;
  private readonly guess: Place = { x: 0, y: 0, z: 0, heading: 0 };
  private readonly pace: Pace = { least: 0, most: 0, off: 0 };

  /** Whether to tell the others now. `away` is how far the nearest of them is, in meters. */
  public due(pose: Placed, how: Motion, now: number, away: number): boolean {
    const { known, guess } = this;
    if (!known) return true;
    const pace = this.set(away);
    const since = now - known.at;
    if (since < pace.least) return false;
    if (known.pose.kind !== pose.kind) return true;
    if (since >= Math.min(known.quiet, this.quiet(pose, how, away))) return true;
    carryOn(known.pose, known.how, since, guess);
    if (Math.hypot(guess.x - pose.x, guess.z - pose.z) > pace.off || Math.abs(guess.y - pose.y) > pace.off * 1.5) return true;
    if (Math.abs(turnBetween(guess.heading, pose.heading)) > TURNED[pose.kind] * (1 + away / 40)) return true;
    return away < DETAILS && looksDifferent(known.pose, pose, known.how.tempo * since);
  }

  /** The others are being told now. Gives how long they may hear nothing after that although all is well, in seconds. */
  public told(pose: Placed, how: Motion, now: number, away: number): number {
    const copy = pose.kind === 'foot' ? { ...pose, body: { ...pose.body } } : { ...pose };
    const quiet = this.quiet(pose, how, away);
    this.known = { pose: copy, how: { ...how }, at: now, quiet };
    return quiet;
  }

  /** Somebody new is there, who knows nothing yet. */
  public forget(): void {
    this.known = null;
  }

  private quiet(pose: Placed, how: Motion, away: number): number {
    if (pose.kind === 'foot' && pose.jump > 0.05) return IN_THE_AIR;
    return Math.hypot(how.vx, how.vz) > 0.3 || Math.abs(how.turn) > 0.3 ? this.set(away).most : SIGN_OF_LIFE;
  }

  private set(away: number): Pace {
    this.pace.least = Math.min(2.5, Math.max(LEAST, away * 0.0008));
    this.pace.most = Math.min(5, MOST + away / 250);
    this.pace.off = Math.min(MOST_OFF, OFF + Math.max(0, away - 25) * FAR_OFF);
    return this.pace;
  }
}

/** Anything a friend near by would notice besides the place. `phase` is how far the movement should have gone on. */
function looksDifferent(a: Placed, b: Placed, phase: number): boolean {
  if (a.kind === 'car' && b.kind === 'car') {
    return (
      a.braking !== b.braking ||
      a.drifting !== b.drifting ||
      a.boosting !== b.boosting ||
      a.siren !== b.siren ||
      Math.abs(a.steer - b.steer) > 0.14 ||
      Math.abs(a.pitch - b.pitch) > 0.04 ||
      Math.abs(a.roll - b.roll) > 0.04
    );
  }
  if (a.kind === 'foot' && b.kind === 'foot') {
    return a.kit !== b.kit || a.racket !== b.racket || Math.abs(a.jump - b.jump) > 0.12 || movesDifferently(a.body, b.body, phase);
  }
  return false;
}

function movesDifferently(a: BodyPose, b: BodyPose, phase: number): boolean {
  if (a.anim !== b.anim || Math.abs((a.animSpeed ?? 1) - (b.animSpeed ?? 1)) > 0.3 || a.sportsPose !== b.sportsPose) return true;
  if (!b.sportsPose || b.sportsPose === 'none') return false;
  return (
    a.stroke !== b.stroke ||
    a.poseSide !== b.poseSide ||
    a.dunkStyle !== b.dunkStyle ||
    a.isFadeaway !== b.isFadeaway ||
    Math.abs((a.posePhase ?? 0) + phase - (b.posePhase ?? 0)) > 0.08 ||
    Math.abs((a.posePower ?? 0) - (b.posePower ?? 0)) > 0.15
  );
}
