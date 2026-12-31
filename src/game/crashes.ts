import { getHeightNear } from '../data/elevation';
import type { Ride, Solid } from './crashVoice';
import type { Feature, GameContext } from './context';
import { Impacts, type Touch } from './impacts';
import { Sparks } from './sparks';
import type { TrafficCar, TrafficHit } from './traffic';
import { bump } from './trafficStreets';

/** Seconds between looking which parked cars are near, and how near that is (m). */
const LOOK = 0.4;
const NEAR = 40;
/** Room around a parked car within which the player's brushes against it (m). */
const BRUSH = 0.95;
/** Sparks a second while metal is dragged along at full speed, which makes about twenty at a time. */
const SHOWER = 320;
/** What makes sparks when a car is dragged along it, and what crumbles instead. */
const METAL: ReadonlySet<Solid> = new Set(['car', 'rail', 'fence']);
const DUST: Partial<Record<Solid, number>> = { brick: 0xa89a8c, wood: 0xcfc8ba };

export interface Crashes extends Feature {
  /** Call right after the player's car has moved, with what the traffic says about it. */
  drove(dt: number, hit: TrafficHit): void;
}

/** Traffic does no damage for this long after the car was put somewhere (s). */
const GRACE = 4;

/** What happens when the player runs into something: how it sounds, and what it leaves on the car. */
export function mountCrashes({ scene, camera, car, audio, world }: GameContext): Crashes {
  const impacts = new Impacts();
  const sparks = new Sparks(scene, camera);
  let parked: typeof world.parkedCars = [];
  let sinceLook = LOOK;
  let due = 0;
  /** Meters slid since the last scratch, since drawing each inch of it would be a waste. */
  let slid = 0;
  const touch: Touch = { what: 'car', into: 0, along: 0, nx: 0, nz: 0 };

  /** Something that moves with vx, vz pushes the car toward px, pz. */
  const against = (px: number, pz: number, vx: number, vz: number): Touch => {
    const far = Math.hypot(px, pz) || 1;
    touch.nx = px / far;
    touch.nz = pz / far;
    const [dx, dz] = [car.vx - vx, car.vz - vz];
    touch.into = Math.max(0, -(dx * touch.nx + dz * touch.nz));
    touch.along = Math.abs(dx * touch.nz - dz * touch.nx);
    return touch;
  };

  const parkedTouch = (dt: number): Touch | null => {
    if ((sinceLook += dt) > LOOK) {
      sinceLook = 0;
      parked = world.parkedCars.filter((p) => Math.abs(p.x - car.x) < NEAR && Math.abs(p.z - car.z) < NEAR);
    }
    if (Math.abs(car.speed) < 1) return null;
    for (const p of parked) {
      if (Math.abs(p.x - car.x) + Math.abs(p.z - car.z) > 8) continue;
      const push = bump({ x: p.x, z: p.z, heading: p.heading, radius: 1.7 }, car.x, car.z, BRUSH);
      if (push) return against(push.x, push.z, 0, 0);
    }
    return null;
  };

  const drove = (dt: number, hit: TrafficHit): void => {
    let now = car.touch;
    /** Where on the car it was, seen from the car, if that is known. */
    let spot: [number, number] | null = null;
    const [fx, fz] = [Math.sin(car.heading), -Math.cos(car.heading)];
    const { body } = car.vehicle;
    const seen = (dx: number, dz: number): [number, number] => [-dx * fz + dz * fx, -(dx * fx + dz * fz)];
    // After a reset or a jump the car can stand right in front of others, who need a moment to see it
    car.sincePut += dt;
    if (hit.who && car.sincePut > GRACE) {
      const c = hit.who;
      now = against(hit.pushX, hit.pushZ, c.fx * c.currentSpeed, c.fz * c.currentSpeed);
      // About where the two of them meet
      const [x, z] = seen((c.x - car.x) * 0.5, (c.z - car.z) * 0.5);
      spot = [Math.min(1, Math.max(-1, x / (body.width / 2))) * (body.width / 2 - 0.2), Math.min(1, Math.max(-1, z / (body.length / 2))) * (body.length / 2 - 0.15)];
    }
    now ??= parkedTouch(dt);

    const hard = impacts.update(dt, now);
    const ride: Ride = car.isBicycle() ? 'bicycle' : car.isTwoWheeler() ? 'motorcycle' : 'car';
    if (now && hard !== null) {
      const [dx, dz] = seen(now.nx, now.nz);
      audio.say({ hit: { what: now.what, ride, hard, pan: -dx } });
      car.damage.hit(dx, dz, hard, spot?.[0], spot?.[1]);
      if (hit.who && car.sincePut > GRACE && ride !== 'bicycle') dent(hit.who, hard);
      burst(now, hard, ride);
    }

    const { sliding } = impacts;
    if (!sliding) return;
    const { touch: along, fast } = sliding;
    const [dx, dz] = seen(along.nx, along.nz);
    audio.say({ scrape: { what: along.what, ride, fast, pan: -dx } });
    if ((slid += along.along * dt) > 1.2) {
      car.damage.slide(dx, dz, slid);
      slid = 0;
    }
    if (!METAL.has(along.what) && along.what !== 'brick') return;
    // Only from about 15 mph on, and fewer from stone
    due += dt * SHOWER * Math.max(0, fast - 0.3) * (METAL.has(along.what) ? 1 : 0.3);
    if (due < 1) return;
    for (; due >= 1; due--) sparks.throw(1, ...meets(along, Math.random(), 0.1 + Math.random() * 0.25), car.vx, car.vz, along.nx, along.nz, car.y + 0.17);
  };

  /** The other car gets one as well, where the player's hit it. */
  const dent = (c: TrafficCar, hard: number): void => {
    if (c.big || hard < 0.1) return;
    const [x, z] = [car.x - c.x, car.z - c.z];
    const [side, back] = [(z * c.fx - x * c.fz) / c.wide, -(x * c.fx + z * c.fz) / c.long];
    const deep = 0.05 + 0.1 * hard;
    // Its nearest side is pushed in
    const flank = Math.abs(side) > Math.abs(back);
    c.dent[0] = (flank ? Math.sign(side) : Math.max(-0.8, Math.min(0.8, side))) * c.wide;
    c.dent[1] = (flank ? Math.max(-0.9, Math.min(0.9, back)) : Math.sign(back)) * c.long;
    c.dent[2] = flank ? -Math.sign(side) * deep * 0.7 : 0;
    c.dent[3] = flank ? 0 : -Math.sign(back) * deep;
  };

  /** A spot where the car touches something, at the height of its doors: its corner, or up to `back` of its length behind that and `off` it (m). */
  const meets = ({ nx, nz }: Touch, back = 0, off = 0): [number, number, number] => {
    const [fx, fz] = [Math.sin(car.heading), -Math.cos(car.heading)];
    const { body } = car.vehicle;
    const [front, side] = [-(nx * fx + nz * fz), nx * fz - nz * fx];
    // A car leans on a wall with a corner
    const ahead = Math.sign(front) * (body.length / 2) * Math.min(1, 0.35 + Math.abs(front) * 4) - back * body.length * 0.9 * (1 - Math.abs(front));
    const out = Math.sign(side) * ((body.width / 2) * Math.min(1, Math.abs(side) * 5) + off);
    return [car.x + fx * ahead - fz * out, car.y + 0.42 + Math.random() * 0.3, car.z + fz * ahead + fx * out];
  };

  const burst = (at: Touch, hard: number, ride: Ride): void => {
    const [x, y, z] = meets(at);
    if (METAL.has(at.what) && hard > 0.3 && ride !== 'bicycle') sparks.throw(Math.round(16 * hard), x, y, z, car.vx * 0.5, car.vz * 0.5, at.nx * 2, at.nz * 2, car.y + 0.17);
    const color = DUST[at.what];
    if (color === undefined || hard < 0.15) return;
    const size = ride === 'car' ? 1 : 0.5;
    for (let i = Math.round((1 + 4 * hard) * size); i > 0; i--) {
      const [ox, oz] = [(Math.random() - 0.5) * 1.3, (Math.random() - 0.5) * 1.3];
      car.puff(x + ox, getHeightNear(x, z, car.y) + 0.3 + Math.random() * 0.6, z + oz, (0.5 + 0.7 * hard) * size, color);
    }
  };

  const update = (dt: number): void => {
    sparks.update(dt);
    car.damage.update();
  };
  return { drove, update };
}
