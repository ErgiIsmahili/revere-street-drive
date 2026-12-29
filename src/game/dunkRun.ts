import * as THREE from 'three';
import type { BasketballHoop } from './parksAndCourts';
import type { DunkStyle } from './humanCharacter';
import type { HalfCourt } from './halfCourt';
import { foresee, type Fate, type Throw } from './hoopsFlight';

/** How far through the dunk the ball goes through the rim. */
export const SLAM = 0.7;
/** The ball as it leaves the hands at the rim: straight down, and a little away from the board. */
export const SLAMMED: Throw = { from: [0, 0, 0.06], v: [0.9, 0, -5.2] };

/** What it takes to dunk. The player, their friends and the bot all go by it. */
export const DUNK = {
  /** From how far out (m): at full speed, at a jog, and from where they stand. */
  sprint: 2.7,
  jog: 2.1,
  stand: 1.45,
  /** Turbo that has to be left for it, and what it takes. */
  needs: 0.18,
  costs: 0.3,
};

/** From how far out somebody gets up there who runs at the rim this fast (m/s). */
export const dunksFrom = (speed: number): number => (speed > 5.7 ? DUNK.sprint : speed > 3 ? DUNK.jog : DUNK.stand);

type Spot = { x: number; z: number };

/**
 * How much `other` bothers a dunk from `from`, 0 to 1: next to the way to the rim the most, and from behind less. Somebody
 * who fell for a move is still in the way when they are that close, so it takes a step past them for a free one.
 */
export function crowds(other: Spot, from: Spot, rim: Spot, beaten: boolean): number {
  const [wayX, wayZ] = [rim.x - from.x, rim.z - from.z];
  const [toX, toZ] = [other.x - from.x, other.z - from.z];
  const along = (toX * wayX + toZ * wayZ) / Math.max(0.01, wayX * wayX + wayZ * wayZ);
  const on = THREE.MathUtils.clamp(along, 0, 1);
  const off = Math.hypot(toX - wayX * on, toZ - wayZ * on);
  return THREE.MathUtils.clamp((2.1 - off) / 1.2, 0, 1) * (along < 0 ? 0.6 : 1) * (beaten ? 0.55 : 1);
}

/** Chance that a dunk goes down. With nobody around it always does. */
export const dunkDrops = (crowd: number): number => 1 - 0.45 * crowd;

/** A dunk that does not go down: onto the ring, and off it again. */
export function rimmed(court: HalfCourt, random: () => number): Throw {
  let thrown: Throw;
  let fate: Fate;
  let tries = 0;
  do {
    // The front of the ring or one of its sides. Behind it is the board
    const way = (random() - 0.5) * 2.6;
    const [out, side] = [Math.cos(way), Math.sin(way)];
    const speed = 0.4 + random() * 0.8;
    thrown = { from: [out * 0.21, side * 0.21, 0.24], v: [out * speed, side * speed, -4.6 - random() * 1.2] };
    fate = foresee(thrown, court);
    // Never in after all, and never straight out of bounds
  } while ((fate.inAt !== null || fate.outAt !== null) && ++tries < 12);
  return thrown;
}

/** The way of somebody who dunks: up from the floor to the rim, and down again. The player and the bot use it. */
export class DunkRun {
  public x: number;
  public z: number;
  public readonly heading: number;
  /** How far off the floor. */
  public jump = 0;
  /** 0 at takeoff, 1 back on the floor. */
  public phase = 0;
  public slammed = false;
  /** Seconds from takeoff to the slam. */
  public readonly hold: number;
  private readonly duration: number;
  private readonly peak: number;
  private readonly from: { x: number; z: number };
  private readonly to: { x: number; z: number };
  private elapsed = 0;

  constructor(
    public readonly hoop: BasketballHoop,
    x: number,
    floorY: number,
    z: number,
    public readonly style: DunkStyle,
    /** Their height as a share of 1.88 m. Shorter people jump higher. */
    size = 1,
    /** How far off the floor they already are: up for a rebound, and straight back in with it. */
    private readonly inAir = 0,
    /** How the ball leaves the hands up there. */
    public readonly slam: Throw = SLAMMED
  ) {
    const { rimPos, inwardX, inwardZ } = hoop;
    this.x = x;
    this.z = z;
    this.from = { x, z };
    this.to = { x: rimPos.x + inwardX * 0.54, z: rimPos.z + inwardZ * 0.54 };
    this.heading = Math.atan2(rimPos.x - x, -(rimPos.z - z));
    // High enough for the hands to come down through the ring
    this.peak = THREE.MathUtils.clamp(rimPos.y - floorY - 1.66 * size, 1.05, 1.7);
    const dist = Math.hypot(rimPos.x - x, rimPos.z - z);
    this.duration = THREE.MathUtils.clamp((style === 'windmill' ? 0.62 : 0.56) + dist * 0.032, 0.54, 0.72);
    this.hold = this.duration * SLAM;
  }

  /** True once they are back on the floor. */
  public get done(): boolean {
    return this.phase >= 1;
  }

  /** Returns true at the moment of the slam. */
  public advance(dt: number): boolean {
    this.elapsed += dt;
    this.phase = Math.min(1, this.elapsed / this.duration);
    // A quick takeoff that glides to the rim, and some hang time there
    const way = 1 - Math.pow(1 - Math.min(1, this.phase / 0.78), 1.85);
    this.x = THREE.MathUtils.lerp(this.from.x, this.to.x, way);
    this.z = THREE.MathUtils.lerp(this.from.z, this.to.z, way);
    this.jump = this.done ? 0 : Math.pow(Math.max(0, Math.sin(this.phase * Math.PI)), 0.8) * this.peak;
    if (this.phase < 0.5) this.jump = Math.max(this.jump, this.inAir);
    if (this.slammed || this.phase < SLAM) return false;
    this.slammed = true;
    return true;
  }

  /** Draws the ball out of the hand and into the ring just before the slam. */
  public pullToRim(ball: THREE.Vector3): void {
    if (this.phase <= SLAM - 0.12) return;
    const pull = THREE.MathUtils.clamp((this.phase - SLAM + 0.12) / 0.12, 0, 1);
    const { rimPos, inwardX, inwardZ } = this.hoop;
    const [out, side, up] = this.slam.from;
    ball.lerp(_rim.set(rimPos.x + inwardX * out - inwardZ * side, rimPos.y + up, rimPos.z + inwardZ * out + inwardX * side), pull * pull);
  }
}

const _rim = new THREE.Vector3();
