import * as THREE from 'three';
import { BIKE_SEATS, type BikeSeats, type CarSeats, type Point } from '../data/seats';
import { STEERING_WHEEL } from './carInterior';
import { ABOVE_CUSHION, seatsOf } from './measureCar';
import type { Spot } from './posture';
import type { Ride } from './riders';

/**
 * Where somebody touches the vehicle they are in, worked out from the named parts of its model or else from
 * src/data/seats.ts. Handlebars, pedals and the steering wheel move, so those are followed.
 */
export interface Place {
  spot: Spot;
  /** Turns a bicycle's cranks to `pedal`, and notes where grips and pedals are now. */
  follow(pedal?: number): void;
  /** Turns the steering wheel, and brings it `out` toward the driver, in meters. */
  steer(turn: number, out: number): void;
}

/** How high the hip joints are above a saddle. */
const ABOVE_SADDLE = 0.085;

const { degToRad, lerp, clamp } = THREE.MathUtils;
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _still = (): void => {};

/** Where a point of a part is in the cabin. Walked by hand, since three.js only works out places while drawing. */
function inCabin({ cabin }: Ride, part: THREE.Object3D, point: THREE.Vector3): THREE.Vector3 {
  for (let o: THREE.Object3D | null = part; o && o !== cabin.parent; o = o.parent) {
    point.multiply(o.scale).applyQuaternion(o.quaternion).add(o.position);
  }
  return point.sub(cabin.position).applyQuaternion(_q.copy(cabin.quaternion).invert()).divide(cabin.scale);
}

function emptySpot(role: Spot['role']): Spot {
  const both = (): [THREE.Vector3, THREE.Vector3] => [new THREE.Vector3(), new THREE.Vector3()];
  return {
    role,
    hips: new THREE.Vector3(),
    back: 0,
    roof: () => Infinity,
    wheel: null,
    grips: both(),
    thumbs: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0)],
    feet: both(),
    brake: new THREE.Vector3(),
    other: new THREE.Vector3(),
  };
}

/** Where steering wheels were before anybody took hold of them. */
const wheelRest = new WeakMap<THREE.Object3D, { at: THREE.Vector3; turn: THREE.Quaternion; facing: THREE.Vector3 }>();

function restOf(wheel: THREE.Object3D): { at: THREE.Vector3; turn: THREE.Quaternion; facing: THREE.Vector3 } {
  let rest = wheelRest.get(wheel);
  if (!rest) {
    const turn = wheel.quaternion.clone();
    rest = { at: wheel.position.clone(), turn, facing: new THREE.Vector3(0, 0, 1).applyQuaternion(turn) };
    wheelRest.set(wheel, rest);
  }
  return rest;
}

function inCar(ride: Ride, seat: number, car: CarSeats): Place | null {
  const { body } = ride;
  const node = body.getObjectByName(`seat_${seat}`);
  const listed = car.seats[seat];
  if (!node && !listed) return null;
  const spot = emptySpot(seat === 0 ? 'driver' : 'passenger');
  const { hips, feet } = spot;
  if (node) inCabin(ride, node, hips).y += ABOVE_CUSHION;
  else hips.set(...listed);
  spot.back = degToRad(car.lean[seat < 2 ? 0 : 1]);
  if (car.roof) spot.roof = (z) => heightAt(car.roof!, z);
  const [gx, gy, gz] = car.gas;
  if (seat > 0) {
    // On the floor in front of the seat
    const [y, z] = seat === 1 ? [gy - 0.07, gz + 0.05] : [hips.y - 0.26, hips.z - 0.62];
    feet[0].set(hips.x - 0.12, y, z);
    feet[1].set(hips.x + 0.12, y, z);
    return { spot, follow: _still, steer: _still };
  }
  feet[1].set(gx, gy, gz);
  feet[0].set(2 * hips.x - gx - 0.03, gy - 0.02, gz + 0.02);
  for (const [side, name] of ['foot_l', 'foot_r'].entries()) {
    const pedal = body.getObjectByName(name);
    if (pedal) inCabin(ride, pedal, feet[side].set(0, 0, 0));
  }
  spot.brake.copy(feet[1]).add(_p.set(-0.12, 0.03, 0.02));
  spot.other.set(...(car.seats[1] ?? [-hips.x, hips.y, hips.z]));

  const lean = degToRad(car.wheel.lean);
  const wheel = { at: new THREE.Vector3(...car.wheel.at), facing: new THREE.Vector3(0, Math.sin(lean), Math.cos(lean)), radius: car.wheel.radius };
  spot.wheel = wheel;
  const part = body.getObjectByName(STEERING_WHEEL);
  if (!part) return { spot, follow: _still, steer: _still };
  const rest = restOf(part);
  part.position.copy(rest.at);
  part.quaternion.copy(rest.turn);
  inCabin(ride, part, wheel.at.set(0, 0, 0));
  inCabin(ride, part, wheel.facing.set(0, 0, 1)).sub(wheel.at).normalize();
  return {
    spot,
    follow: _still,
    steer: (turn, out) => {
      part.position.copy(rest.at).addScaledVector(rest.facing, out);
      part.quaternion.copy(rest.turn).multiply(_q.setFromAxisAngle(_p.set(0, 0, 1), -turn));
    },
  };
}

function heightAt(line: NonNullable<CarSeats['roof']>, z: number): number {
  let i = 1;
  while (i < line.length - 1 && line[i][0] < z) i++;
  const [[z0, y0], [z1, y1]] = [line[i - 1], line[i]];
  return lerp(y0, y1, clamp((z - z0) / (z1 - z0), 0, 1));
}

const ray = new THREE.Raycaster();

/** The top of the saddle at this spot, whether the model marks that itself or where the hips would be. */
function saddleTop({ body, cabin }: Ride, at: THREE.Vector3): number {
  cabin.updateWorldMatrix(true, false);
  body.updateWorldMatrix(true, true);
  ray.set(cabin.localToWorld(at.clone().add(_p.set(0, 0.12, 0))), new THREE.Vector3(0, -1, 0).transformDirection(cabin.matrixWorld));
  ray.far = 0.3;
  const hit = ray.intersectObject(body, true)[0];
  return hit ? at.y + 0.12 - hit.distance : at.y;
}

function onBike(ride: Ride, seat: number, bike: BikeSeats): Place | null {
  const { body, car } = ride;
  if (seat > 1 || (seat === 1 && car === 'bicycle')) return null;
  const spot = emptySpot(seat === 1 ? 'pillion' : car === 'bicycle' ? 'cyclist' : 'biker');
  const sit = (n: number, listed: Point, out: THREE.Vector3): void => {
    const node = body.getObjectByName(`seat_${n}`);
    if (node) {
      inCabin(ride, node, out.set(0, 0, 0));
      out.y = saddleTop(ride, out);
    } else out.set(...listed);
    out.y += ABOVE_SADDLE;
  };
  const pillion = bike.pillion ?? [0, bike.saddle[1] + 0.08, bike.saddle[2] + 0.3];
  sit(seat, seat === 0 ? bike.saddle : pillion, spot.hips);
  sit(1 - seat, seat === 0 ? pillion : bike.saddle, spot.other);

  /** Left and right parts of the model with this name, or the listed place for both. */
  const pair = (name: string, listed: Point, out: [THREE.Vector3, THREE.Vector3]): (THREE.Object3D | null)[] =>
    out.map((to, side) => {
      to.set(listed[0] * (side === 0 ? -1 : 1), listed[1], listed[2]);
      return body.getObjectByName(name.replace('*', side === 0 ? 'l' : 'r')) ?? null;
    });
  const { x, y, z } = spot.hips;
  const grips = pair('grip_*', bike.grip, spot.grips);
  const feet = seat === 0 ? pair('foot_*', bike.peg, spot.feet) : pair('foot_*1', bike.pillionPeg ?? [x + 0.2, y - 0.46, z - 0.12], spot.feet);
  const crank = seat === 0 ? body.getObjectByName('crank') : undefined;
  const pedals = [body.getObjectByName('pedal_l'), body.getObjectByName('pedal_r')];
  const place: Place = {
    spot,
    follow: (pedal) => {
      if (crank && pedal !== undefined) {
        crank.rotation.x = -pedal;
        for (const p of pedals) if (p) p.rotation.x = pedal;
      }
      for (let side = 0; side < 2; side++) {
        const foot = feet[side];
        if (foot) inCabin(ride, foot, spot.feet[side].set(0, 0, 0));
        const grip = grips[side];
        if (!grip) continue;
        inCabin(ride, grip, spot.grips[side].set(0, 0, 0));
        const thumb = inCabin(ride, grip, spot.thumbs[side].set(1, 0, 0)).sub(spot.grips[side]).normalize();
        // Thumbs point at each other, or forward on bars that run along the bicycle
        const inward = thumb.x * (side === 0 ? 1 : -1);
        if (Math.abs(inward) > 0.35 ? inward < 0 : thumb.z > 0) thumb.negate();
      }
    },
    steer: _still,
  };
  place.follow();
  return place;
}

/** A seat of a vehicle, or null when it has no such seat. Seat 0 is the driver's. */
export function findPlace(ride: Ride, seat: number): Place | null {
  const bike = BIKE_SEATS[ride.car];
  if (bike) return onBike(ride, seat, bike);
  const car = seatsOf(ride.car);
  return car ? inCar(ride, seat, car) : null;
}
