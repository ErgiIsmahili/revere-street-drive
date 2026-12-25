import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import type { CarModelId } from './carModels';
import type { Feature, GameContext } from './context';

/** What the vehicle is doing, for the body of whoever sits on it. */
export interface RiderMotion {
  /** m/s, negative in reverse. */
  speed: number;
  /** Front wheels, like CarController.steerAngle. */
  steer: number;
  braking: boolean;
  /** Bicycles: how far the cranks have turned, in radians. */
  pedal?: number;
}

/** Somebody sitting in or on a vehicle. */
export interface Rider {
  update(dt: number, motion: RiderMotion): void;
  /** Takes them out of the vehicle again. */
  leave(): void;
}

/** A vehicle to sit in: the player's own (see CarController.cabin) or another player's. */
export interface Ride {
  car: CarModelId;
  /** People are added to this. Meters, nose toward -Z, tires on y = 0, moving with the suspension. */
  cabin: THREE.Object3D;
  /** The model, whose named parts say where people touch it. */
  body: THREE.Object3D;
}

/**
 * Sits somebody in a vehicle. Seat 0 is the driver's.
 *
 * A model can say where people touch it with empty nodes named seat_0, seat_1 (hip points), grip_l and
 * grip_r (hands), foot_l and foot_r (feet). For models without them, src/data/seats.ts does.
 */
export function seatRider(_ride: Ride, _seat: number, _look: LookChoice): Rider {
  return { update: () => {}, leave: () => {} };
}

/** Shows the player in their own vehicle. */
export function mountRiders(_ctx: GameContext): Feature {
  return { update: () => {} };
}
