import { loadingHand, type TwoHands } from './gunMoves';
import { ramp } from './smooth';

/**
 * Where both hands go with a long gun, for humanCharacter.ts: the gun is put where it belongs, and each hand goes to its place on it.
 * No three.js here, so that scripts/verify-aim.mjs can check that the arms are long enough.
 *
 * From the feet of somebody 1.88 m tall: right, up, and minus forward (m).
 */

type V = [number, number, number];
/** One hand: where the wrist is, where the elbow points, and which ways the fingers and the palm do. */
export interface Hand {
  at: V;
  elbow: V;
  fingers: V;
  palm: V;
}
export interface LongPose {
  right: Hand;
  left: Hand;
  /** Which way the barrel points. */
  barrel: V;
}

export interface LongNow {
  /** 0 carried in front of the body, 1 at the shoulder. */
  raised: number;
  /** 1 right after a shot, then down to 0. */
  kick: number;
  /** How far up the eyes look (radians). */
  up: number;
  /** How far loading has come, 0 to 1, or null. */
  load: number | null;
  /** Where the legs are in their stride (radians, one turn for two steps), and how much of it the arms go along with. */
  stride: number;
  bounce: number;
}

/** How high the shoulders are, and where the gun is in a closed hand: along the fingers, up, and out of the palm. */
const SHOULDERS = 1.52;
const IN_HAND = { along: 0.083, up: -0.004, palm: 0.036 };

const add = (a: V, b: V, by = 1): V => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const mix = (a: V, b: V, share: number): V => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share];
const unit = ([x, y, z]: V): V => {
  const long = Math.hypot(x, y, z) || 1;
  return [x / long, y / long, z / long];
};
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mixed = (a: Hand, b: Hand, share: number): Hand => ({ at: mix(a.at, b.at, share), elbow: mix(a.elbow, b.elbow, share), fingers: mix(a.fingers, b.fingers, share), palm: mix(a.palm, b.palm, share) });

export function holdLong(hold: TwoHands, { raised, kick, up, load, stride, bounce }: LongNow): LongPose {
  const jolt = kick * Math.min(1.7, hold.jolt);
  const [s, c] = [Math.sin(up), Math.cos(up)];
  // Carried across the body with the muzzle down to the left, going along with the steps
  let at: V = [0.24 + Math.sin(stride) * 0.022 * bounce, 1.15 + Math.sin(stride * 2) * 0.02 * bounce, -0.16];
  let barrel: V = unit([-0.78, -0.24, -0.58]);
  let elbow: V = [0.52, 1.02, 0.12];
  // At the shoulder, all of it tilted as far as the eyes look up
  const ahead = hold.stock - 0.045 - 0.05 * jolt;
  const above = 0.03 + 0.012 * jolt;
  const lift = up + 0.11 * jolt;
  at = mix(at, [0.15, SHOULDERS + above * c + ahead * s, above * s - ahead * c], raised);
  barrel = unit(mix(barrel, [-0.02, Math.sin(lift), -Math.cos(lift)], raised));
  elbow = mix(elbow, [0.52, 1.16, 0.02], raised);
  const loads = load === null ? 0 : ramp(load, 0, 0.09) * (1 - ramp(load, 0.9, 1));
  if (loads > 0) {
    // Far enough to the right to be seen from behind
    at = mix(at, [0.27, 1.33, -0.26], loads);
    barrel = unit(mix(barrel, [-0.42, 0.2, -0.88], loads));
    elbow = mix(elbow, [0.52, 1.02, 0.08], loads);
  }
  // Upright: its left side is where the palm of the right hand looks
  const side = unit([barrel[2], 0, -barrel[0]]);
  const top = cross(barrel, side);
  const right: Hand = { at, elbow, fingers: barrel, palm: side };

  /** A place on the gun, from its handle. */
  const on = ([along, high]: readonly [number, number]): V => add(add(add(at, barrel, IN_HAND.along + along), top, IN_HAND.up + high), side, IN_HAND.palm);
  /** The left hand around something there. `thick` is how far its middle is from the palm. */
  const around = (place: V, fingers: V, palm: V, thick: number): Hand => {
    const [f, p] = [unit(fingers), unit(palm)];
    return { at: add(add(place, f, -IN_HAND.along), p, -thick), elbow: [-0.4 + 0.1 * raised, 1.0, -0.06 - 0.12 * raised], fingers: f, palm: p };
  };
  const way = (across: number, high: number, along: number): V => add(add(add([0, 0, 0], side, -across), top, high), barrel, along);
  const below = (place: readonly [number, number], back = 0): Hand => around(on([place[0] - back, place[1]]), way(0.7, 0.3, 0.62), way(0.12, 0.95, -0.3), 0.02);
  let left = hold.upright ? around(on(hold.fore), way(0.35, 0.05, 0.93), way(0.93, 0, -0.35), IN_HAND.palm) : below(hold.fore, hold.pump);
  if (load !== null) {
    const { well, belt, bolt, pull } = loadingHand(load, hold.shells);
    left = mixed(left, below(hold.well), well);
    left = mixed(left, { at: [-0.22, 0.98, -0.07], elbow: [-0.44, 1.12, 0.12], fingers: [0.12, -0.95, -0.25], palm: [0.95, 0.1, 0.1] }, belt);
    // Pulls the pump, or the bolt from above
    const back = 0.05 * pull;
    left = mixed(left, hold.shells ? below(hold.fore, hold.pump) : around(on([hold.bolt[0] - back, hold.bolt[1]]), way(0.9, 0.05, 0.35), way(0.05, -0.95, 0.1), 0.03), bolt);
  }
  return { right, left, barrel };
}
