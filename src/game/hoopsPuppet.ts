import * as THREE from 'three';
import type { Trick } from './hoopsBot';
import type { RiggedHumanActor } from './humanCharacter';
import type { CrewLink, MadeUp } from './sportMatch';

/** Going up for a shot, or so it looks. */
const RISES = new Set(['shoot_charge', 'pump_fake', 'layup']);
/** After a word that somebody goes up for a shot, it is taken for true this long until it can be seen (s). */
const SAID = 0.9;

/**
 * Somebody in a game with friends who is played on another device: a friend, or in the friend's game also everybody
 * made up. This device only sees where they are and what they do. For the rest of the game they are the same as the bot
 * (hoopsBot.ts), except that nobody here decides anything for them.
 */
export class Puppet {
  public x = 0;
  public z = 0;
  public heading = 0;
  public jump = 0;
  public velX = 0;
  public velZ = 0;
  /** They were sent the wrong way. Their own device says so. */
  public stunned = 0;
  public sealed = false;
  public readonly dunk = null;
  public readonly strong = false;
  /** Nobody's hands but their own get to a pass. */
  public readonly reads = 0;
  public actor: RiggedHumanActor | null = null;
  /** A friend, and nobody made up. */
  public human: boolean;
  public height: number;
  private risen = 0;
  private said = 0;
  private known = false;

  constructor(
    private readonly crew: CrewLink,
    public readonly seat: number,
    person: MadeUp,
    /** Meters, when they are as tall as people who look like them. */
    usual: number
  ) {
    this.human = person.id !== undefined;
    this.height = person.height ?? usual;
  }

  /** How much taller than everybody else they are, from 0 to 1. */
  public get tall(): number {
    return THREE.MathUtils.clamp((this.height - 1.88) / 0.17, 0, 1);
  }

  public get rising(): boolean {
    return this.said > 0 || RISES.has(this.actor?.lastPose.sportsPose ?? '');
  }

  public get risingFor(): number {
    return this.risen;
  }

  public get boxing(): boolean {
    return this.actor?.lastPose.sportsPose === 'defense_clamp';
  }

  /** Both hands up. */
  public get handsUp(): boolean {
    return this.jump > 0.15 || this.actor?.lastPose.sportsPose === 'defense_block';
  }

  public get headsFor(): { x: number; z: number } {
    return this;
  }

  /** Their device says that they go up for a shot, or that it was only a fake, before it can be seen. */
  public rises(up: boolean): void {
    this.said = up ? SAID : 0;
  }

  /** Every frame: to where they are seen now. */
  public goAlong(dt: number): void {
    this.said = Math.max(0, this.said - dt);
    const seen = this.crew.seen(this.seat);
    if (!seen) return;
    if (dt > 0 && this.known) {
      const share = 1 - Math.exp(-dt * 14);
      this.velX += (THREE.MathUtils.clamp((seen.x - this.x) / dt, -11, 11) - this.velX) * share;
      this.velZ += (THREE.MathUtils.clamp((seen.z - this.z) / dt, -11, 11) - this.velZ) * share;
    }
    this.known = true;
    this.x = seen.x;
    this.z = seen.z;
    this.heading = seen.heading;
    this.jump = seen.jump;
    this.stunned = seen.stunned ? 0.2 : 0;
    this.actor = seen.actor?.ready ? seen.actor : null;
    this.risen = this.rising ? this.risen + dt : 0;
  }

  /** Where they start from. For the first ball they are there `atOnce`, later their own device has them run there. */
  public place(x: number, z: number, towardX: number, towardZ: number, atOnce: boolean): void {
    if (atOnce) this.put(x, z, Math.atan2(towardX - x, -(towardZ - z)));
  }

  public put(x: number, z: number, heading: number): void {
    Object.assign(this, { x, z, heading, jump: 0, velX: 0, velZ: 0, said: 0, risen: 0 });
  }

  // What the bot makes up its own mind about

  public expects(_trick: Trick): number {
    return 0.35;
  }
  public learns(_trick: Trick): void {}
  public bites(_distance: number, _trick: 'cross' | 'stepback'): boolean {
    return false;
  }
  public throws(): void {}
  public caught(): void {}
  public newBall(): void {}
  public newPossession(): void {}
  public tookBoard(_own: boolean): void {}
  public dispose(): void {}
}
