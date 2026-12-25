import type { CarPose, FootPose, PassengerPose, Pose, TrainPose } from '../net/protocol';
import type { GameContext } from './context';

// Filled in again each time, since this runs every frame
const car: CarPose = {
  kind: 'car',
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  speed: 0,
  steer: 0,
  pitch: 0,
  roll: 0,
  braking: false,
  drifting: false,
  boosting: false,
  siren: false,
};
const foot: FootPose = {
  kind: 'foot',
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  speed: 0,
  jump: 0,
  kit: false,
  racket: false,
  body: { anim: 'idle' },
};
const train: TrainPose = { kind: 'train', x: 0, y: 0, z: 0, heading: 0 };
const passenger: PassengerPose = { kind: 'passenger', driver: '', seat: 1 };

/** What the player is doing, as friends should see it. Good until the next call. */
export function ownPose(ctx: GameContext): Pose {
  const { aboard } = ctx.others.along;
  if (aboard) {
    passenger.driver = aboard.driver;
    passenger.seat = aboard.seat;
    return passenger;
  }
  const { x, y, z, heading, on } = ctx.focus();
  if (on === 'train') return Object.assign(train, { x, y, z, heading });
  if (on === 'foot') {
    const { player } = ctx;
    foot.jump = player.jump + ctx.tennis.hop;
    foot.speed = player.speed;
    foot.kit = player.humanActor.clothes === 'kit';
    foot.racket = ctx.tennis.holdsRacket;
    foot.body = player.humanActor.lastPose;
    return Object.assign(foot, { x, y, z, heading });
  }
  const c = ctx.car;
  car.speed = c.speed;
  car.steer = c.steerAngle;
  car.pitch = c.slopePitch + c.bodyPivot.rotation.x;
  car.roll = -c.slopeRoll + c.bodyPivot.rotation.z;
  car.braking = c.isBraking;
  car.drifting = c.isDrifting;
  car.boosting = c.isBoosting;
  car.siren = c.sirenActive;
  return Object.assign(car, { x, y, z, heading });
}
