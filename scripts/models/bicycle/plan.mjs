/**
 * The bicycle's measurements. A classic beach cruiser: 26 inch balloon tires, relaxed angles, an upright seat.
 * World coordinates in meters: x to the right, y up, z back, the nose toward -Z, the tires on y = 0.
 */
import { v } from './shapes.mjs';

const rad = (deg) => (deg * Math.PI) / 180;

/** Distances from the axle: the road, the middle of the tire's round section, and the crown of the fender. */
const TIRE = 0.335; // `wheelR` in src/game/carModels.ts
export const TIRE_CORE = 0.308;
export const FENDER = 0.3535;

export const FRONT_AXLE = v(0, TIRE, -0.55);
export const REAR_AXLE = v(0, TIRE, 0.55);

export const RING_TEETH = 44;
export const COG_TEETH = 18;
export const PITCH = 0.0127;
/** The bottom bracket, where the cranks turn. Set so that a chain of 104 links fits with a little slack. */
export const BRACKET = v(0, 0.3, 0.0913);
export const CHAIN_X = 0.047;
export const CRANK = 0.17;
/** How far out the ends of the cranks are, and the middle of the pedals. */
export const ARM_X = 0.0775;
export const PEDAL_X = 0.138;

/** The steering axis leans back; the wheel sits `RAKE` in front of it, which lets it follow by itself. */
const HEAD_ANGLE = rad(68.5);
const RAKE = 0.048;
export const STEER_UP = v(0, Math.sin(HEAD_ANGLE), Math.cos(HEAD_ANGLE));
export const STEER_FORWARD = v(0, Math.cos(HEAD_ANGLE), -Math.sin(HEAD_ANGLE));
/** A point `t` up the steering axis, measured from beside the axle. */
export const onAxis = (t, forward = 0) =>
  FRONT_AXLE.clone().addScaledVector(STEER_FORWARD, forward - RAKE).addScaledVector(STEER_UP, t);
export const HEAD_FROM = 0.405;
export const HEAD_TO = 0.546;

const SEAT_ANGLE = rad(69);
const SEAT_UP = v(0, Math.sin(SEAT_ANGLE), Math.cos(SEAT_ANGLE));
/** A point `t` up the seat tube from the bottom bracket. */
export const onSeat = (t) => BRACKET.clone().addScaledVector(SEAT_UP, t);
export const SEAT_TOP = 0.43;

/** Top of the saddle over its wide part. */
export const SADDLE = v(0, 0.9, 0.375);

/**
 * The side stand turns on a bolt behind the bottom bracket. Folded up, its foot is beside the left chain stay; down, it
 * is on the road, for a bicycle that leans on it by 0.075 to the left (`RESTING` in src/game/carController.ts).
 */
export const STAND = { bolt: v(-0.03, 0.2665, 0.151), up: v(-0.081, 0.3065, 0.43), down: v(-0.1651, 0.0202, 0.095) };

/** Middle of the handlebar, where the stem holds it. */
export const CLAMP = v(0, 0.941, -0.306);

/** A part made for the right side, and its mirror image for the left. */
export const bothSides = (make) => [make(), make().mirrored()];
