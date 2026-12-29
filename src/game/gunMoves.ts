import { ramp } from './smooth';

/** What moves on a gun and when, for its model (gunModel.ts) and for the hands (humanCharacter.ts). No three.js here. */

/** How a gun is held in both hands. Meters from the fist around its handle: along the barrel, and up. */
export interface TwoHands {
  fore: readonly [number, number];
  /** The left hand holds it like the handle, not from below. */
  upright: boolean;
  well: readonly [number, number];
  bolt: readonly [number, number];
  stock: number;
  /** Shells go in one after the other, instead of a magazine. */
  shells: boolean;
  /** How far back the left hand has the pump right now (m). */
  pump: number;
  /** How hard it kicks, against the pistol. */
  jolt: number;
}

/** Up and down again between two moments. */
const bump = (at: number, from: number, up: number, down: number, to: number): number => ramp(at, from, up) * (1 - ramp(at, down, to));

/** Where the left hand is while loading, `load` going from 0 to 1: on the way to each place, from 0 to 1. What is left of 1 is where it usually holds the gun. */
export function loadingHand(load: number, shells: boolean): { well: number; belt: number; bolt: number; pull: number } {
  if (shells) {
    // Three times to the belt and back
    const turn = (load / 0.8) * 3;
    const belt = load < 0.8 ? (1 - Math.cos((turn % 1) * Math.PI * 2)) / 2 : 0;
    return { well: ramp(load, 0, 0.06) * (1 - ramp(load, 0.8, 0.86)), belt, bolt: ramp(load, 0.8, 0.86), pull: bump(load, 0.88, 0.92, 0.93, 0.98) };
  }
  return {
    well: ramp(load, 0.02, 0.1) * (1 - ramp(load, 0.6, 0.7)),
    belt: bump(load, 0.16, 0.27, 0.36, 0.49),
    bolt: ramp(load, 0.6, 0.7) * (1 - ramp(load, 0.88, 0.97)),
    pull: bump(load, 0.73, 0.79, 0.82, 0.86),
  };
}

/** How far out of the gun the magazine is, from 0 to 1, and null while there is none. */
export function magazineAt(load: number | null): number | null {
  if (load === null || load > 0.57) return 0;
  if (load < 0.17) return ramp(load, 0.09, 0.17);
  return load < 0.48 ? null : 1 - ramp(load, 0.49, 0.57);
}

/** The pump after a shot, `since` that many seconds: 0 in front, 1 all the way back. */
export const pumpAt = (since: number): number => bump(since, 0.24, 0.37, 0.41, 0.56);

/** When something clicks while loading, as shares of the way, and after a shot of a gun with a pump (s). */
export const LOADING_CLICKS = { magazine: [0.1, 0.54, 0.8], shells: [0.25, 0.51, 0.78, 0.9, 0.96] } as const;
export const PUMP_CLICKS = [0.33, 0.5] as const;
