import * as THREE from 'three';
import type { BasketballHoop } from './parksAndCourts';
import type { DunkStyle } from './humanCharacter';
import type { Throw } from './hoopsFlight';

/** How far through the dunk the ball goes through the rim. */
export const SLAM = 0.7;
/** The ball as it leaves the hands at the rim: straight down, and a little away from the board. */
export const SLAMMED: Throw = { from: [0, 0, 0.06], v: [0.9, 0, -5.2] };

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
    private readonly inAir = 0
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
    const { x, y, z } = this.hoop.rimPos;
    ball.lerp(_rim.set(x, y + SLAMMED.from[2], z), pull * pull);
  }
}

const _rim = new THREE.Vector3();
