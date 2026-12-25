import * as THREE from 'three';
import type { RiderMotion } from './riders';
import { Joint, type Posture, type Sitter, newPosture } from './sitting';

/**
 * How people drive, ride along, cycle and ride a motorcycle: where the hips, back, head, hands and feet go from
 * one moment to the next. sitting.ts then bends the joints to match. No models are loaded here, so that
 * scripts/verify-riders.mjs can try every person in every vehicle.
 */

/** What one seat offers. In the vehicle's own space: meters, x to the right, y up from the road, nose toward -Z. */
export interface Spot {
  role: 'driver' | 'passenger' | 'cyclist' | 'biker' | 'pillion';
  /** Where the hip joints are for somebody sitting upright. */
  hips: THREE.Vector3;
  /** How far the backrest leans back, in radians. */
  back: number;
  /** Height of the ceiling this far along the vehicle. */
  roof: (z: number) => number;
  /** Cars: the middle of the steering wheel, which way it faces, and the size of its rim. */
  wheel: { at: THREE.Vector3; facing: THREE.Vector3; radius: number } | null;
  /** Two-wheelers: what the hands hold, left then right, and which way the thumbs point. Moves with the bars. */
  grips: [THREE.Vector3, THREE.Vector3];
  thumbs: [THREE.Vector3, THREE.Vector3];
  /** Pedals, pegs or the floor, left then right. A driver's right foot is on the gas. */
  feet: [THREE.Vector3, THREE.Vector3];
  /** Where a driver's right foot goes to brake. */
  brake: THREE.Vector3;
  /** Hip joints of whoever is next to the driver, or in front of a pillion. */
  other: THREE.Vector3;
}

export interface Habit {
  /** Works out the next position. `roll` is how far the vehicle leans to the right on screen. */
  update(dt: number, motion: RiderMotion, roll: number): Posture;
  /** Drivers: how far the steering wheel is turned to the right, in radians. */
  readonly wheelTurn: number;
  /** Drivers: how far the steering wheel comes out of the dashboard to meet them, in meters. */
  readonly wheelOut: number;
}

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const ease = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));
/** Goes from 0 to 1 or back in this many seconds. Soft at both ends once smoothstep() is done with it. */
const ramp = (from: number, on: boolean, seconds: number, dt: number): number => clamp(from + (on ? dt : -dt) / seconds, 0, 1);

/** How fast a cyclist turns the cranks at this speed, in radians per second: about 35 to 90 turns a minute, as if changing gears. */
export function pedalPace(speed: number): number {
  return speed < 0.2 ? 0 : 2.6 + 6.8 * (1 - Math.exp(-speed / 4));
}

/** How far the steering wheel turns for each radian of the front wheels. */
const WHEEL_TURN = 3.2;
/** Hands at a quarter to three, a little above the middle. */
const HAND_UP = 0.2;
const RIM = 0.016;
const GRIP = 0.017;
/** Length of a bicycle's cranks. */
const CRANK = 0.17;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _up = new THREE.Vector3();

/** Never the same twice in a row, and never sudden: for breathing, small shifts and looking around. */
class Life {
  private t: number;
  private until = 0;
  private aim = 0;
  /** Where a glance out of the window has got to, -1 to 1. */
  public glance = 0;

  constructor(private readonly seed: number) {
    this.t = seed * 97;
    this.until = this.t + 2 + seed * 5;
  }

  /** `often`: seconds between glances. `side`: which way the window is, or 0 for either. */
  public update(dt: number, often: number, side: number): void {
    this.t += dt;
    if (this.t > this.until) {
      const luck = Math.abs(Math.sin(this.t * 12.9898 + this.seed * 78.233) * 43758.5453) % 1;
      if (this.aim !== 0) {
        this.aim = 0;
        this.until = this.t + often * (0.6 + luck);
      } else {
        this.aim = side !== 0 ? (luck < 0.78 ? side : -side * 0.7) : luck < 0.5 ? -1 : 1;
        this.until = this.t + 1.2 + luck * 2.4;
      }
    }
    this.glance = ease(this.glance, this.aim, 3.2, dt);
  }

  /** In and out, about fifteen times a minute. */
  public get breath(): number {
    return Math.sin(this.t * 1.6);
  }

  public sway(speed: number, offset: number): number {
    return (Math.sin(this.t * speed + offset) + Math.sin(this.t * speed * 0.617 + offset * 2.3)) * 0.5;
  }
}

/** What the body feels: pressed back, thrown forward, pushed to the side. Smoothed, in m/s². */
class Feel {
  public push = 0;
  /** Positive when turning right. */
  public side = 0;
  public steer = 0;
  private last = NaN;

  public update(dt: number, m: RiderMotion): void {
    const push = Number.isNaN(this.last) ? 0 : clamp((m.speed - this.last) / dt, -12, 12);
    this.last = m.speed;
    this.push = ease(this.push, push, 6, dt);
    this.steer = ease(this.steer, m.steer, 9, dt);
    this.side = ease(this.side, clamp((m.speed * m.speed * Math.tan(m.steer)) / 2.7, -9, 9), 5, dt);
  }
}

/** How somebody has to sit to fit into a car seat: lower, further forward, further back in the backrest, or bent. */
interface Fit {
  drop: number;
  forward: number;
  back: number;
  slouch: number;
}

/** Room between the hair and the ceiling. */
const HEADROOM = 0.03;
/** From the hip joints straight back to the backrest. */
const SEAT_BEHIND = 0.115;

/**
 * Sinks into the seat until the head is clear of the roof: hips lower, back further down, neck bent. Whoever is
 * still too tall for the car is made a little smaller, which nobody notices, where a head through the roof is.
 */
function fitUnderRoof(body: Sitter, spot: Spot, p: Posture): Fit {
  const fit: Fit = { drop: 0, forward: 0, back: spot.back, slouch: 0 };
  for (let smaller = 0; ; smaller++) {
    for (let k = 0; k <= 8; k++) {
      const s = k / 8;
      fit.drop = 0.035 * s;
      fit.back = spot.back + 0.13 * s;
      fit.slouch = 0.3 * s;
      fit.forward = 0;
      settle(p, spot, fit);
      body.sit(p);
      // The shoulders touch the backrest: by leaning back a little more, or by sliding forward on the seat
      body.joint(Joint.Spine2, _v);
      const rest = spot.hips.z + Math.tan(spot.back) * (_v.y - spot.hips.y) + SEAT_BEHIND / Math.cos(spot.back);
      const gap = rest - (_v.z + body.back);
      if (gap > 0) fit.back += Math.min(0.2, gap / (_v.y - p.hips.y));
      else fit.forward = -gap;
      settle(p, spot, fit);
      body.sit(p);
      body.topOfHead(_v);
      if (_v.y < spot.roof(_v.z) - HEADROOM) return fit;
    }
    if (smaller === 5) return fit;
    body.resize(0.975);
  }
}

/** How far ahead of the hips feet rest comfortably, with the knees bent. */
const footroom = (body: Sitter): number => body.leg * 0.9;

/** The part of the position that comes from the seat. */
function settle(p: Posture, spot: Spot, fit: Fit): void {
  p.hips.copy(spot.hips);
  p.hips.y -= fit.drop;
  p.hips.z -= fit.forward;
  p.pelvis = -(fit.back + 0.12 + fit.slouch * 0.6);
  p.chest = -(fit.back - 0.05 - fit.slouch * 0.4);
  p.nod = 0.05 + fit.slouch * 0.3;
}

/** In the driver's seat. */
class Driver implements Habit {
  public wheelTurn = 0;
  public wheelOut = 0;
  private readonly p = newPosture();
  private readonly feel = new Feel();
  private readonly life: Life;
  private readonly fit: Fit;
  /** Furthest forward the feet go. */
  private readonly feet: number;
  /** 0 looking ahead, 1 looking back over the shoulder. */
  private back = 0;
  private backing = 0;
  private gas = 0;
  private readonly up = new THREE.Vector3();

  constructor(
    body: Sitter,
    private readonly spot: Spot,
    seed: number
  ) {
    this.life = new Life(seed);
    this.fit = fitUnderRoof(body, spot, this.p);
    this.feet = this.p.hips.z - footroom(body);
    const { wheel } = spot;
    if (!wheel) return;
    // Straight up along the face of the wheel
    this.up.set(0, wheel.facing.z, -wheel.facing.y);
    // The wheel comes toward the driver until the elbows can stay bent, as real ones do
    body.joint(Joint.RightArm, _w);
    const reach = body.arm * 0.9;
    while (this.wheelOut < 0.24 && this.onRim(HAND_UP, _v).distanceTo(_w) > reach) this.wheelOut += 0.01;
  }

  /** A spot on the rim, counted from three o'clock and up over the top. */
  private onRim(angle: number, out: THREE.Vector3): THREE.Vector3 {
    const { at, facing, radius } = this.spot.wheel!;
    out.copy(at).addScaledVector(facing, this.wheelOut).addScaledVector(this.up, Math.sin(angle) * radius);
    out.x += Math.cos(angle) * radius;
    return out;
  }

  public update(dt: number, m: RiderMotion): Posture {
    const { p, feel, life, fit, spot } = this;
    feel.update(dt, m);
    life.update(dt, Math.abs(m.speed) > 1 ? 14 : 6, 0);
    this.backing = m.speed < -0.5 ? this.backing + dt : m.speed > -0.2 ? 0 : this.backing;
    this.back = ramp(this.back, this.backing > 0.25, 1.1, dt);
    const back = smoothstep(this.back, 0.1, 1);

    const brake = clamp(-feel.push / 9, -0.6, 1);
    const throw_ = clamp(feel.side / 9, -1, 1);
    settle(p, spot, fit);
    p.hips.x -= throw_ * 0.012;
    // Forward to help the arms when the wheel is turned far
    p.chest += life.breath * 0.006 + brake * 0.05 + back * 0.06 + Math.abs(feel.steer) * 0.12;
    p.turn = feel.steer * 0.12 + back * 0.55;
    p.tilt = -throw_ * 0.07 + life.sway(0.31, 1) * 0.008 + back * 0.05;
    // The eyes go where the car will be, and back over the shoulder in reverse
    p.look = lerp(feel.steer * 0.85 + life.glance * (Math.abs(m.speed) > 1 ? 0.3 : 0.75) + life.sway(0.43, 2) * 0.03, 1.95, back);
    p.nod += brake * 0.1 + life.sway(0.37, 0) * 0.015 + back * 0.05;
    p.headTilt = p.tilt * -0.5 + feel.steer * 0.08;

    this.wheelTurn = feel.steer * WHEEL_TURN;
    if (spot.wheel) this.steer();
    const foot = p.feet[1];
    this.gas = ease(this.gas, m.braking || brake > 0.3 ? 1 : 0, 12, dt);
    foot.at.lerpVectors(spot.feet[1], spot.brake, this.gas);
    foot.at.z = Math.max(foot.at.z, this.feet);
    foot.pitch = -0.75 + this.gas * 0.12;
    foot.out = 0.12;
    // Knees apart, on either side of the steering wheel
    foot.knee.set(0.25, 1, -0.55);
    p.feet[0].at.copy(spot.feet[0]);
    p.feet[0].at.z = Math.max(spot.feet[0].z, this.feet);
    p.feet[0].pitch = -0.6;
    p.feet[0].out = 0.15;
    p.feet[0].knee.set(-0.35, 1, -0.5);
    return p;
  }

  /**
   * Both hands hold the rim and go round with it. In reverse the right one slips back to three o'clock, lets go,
   * and lands on the next seat.
   */
  private steer(): void {
    const { p, up, spot } = this;
    const slip = smoothstep(this.back, 0, 0.3);
    const away = smoothstep(this.back, 0.25, 1);
    for (const side of [0, 1]) {
      const hand = p.hands[side];
      const s = side === 0 ? -1 : 1;
      const angle = side === 0 ? lerp(Math.PI - HAND_UP, Math.PI * 0.62, away) - this.wheelTurn : HAND_UP - this.wheelTurn * (1 - slip);
      this.onRim(angle, hand.at);
      // Along the rim, upward at a quarter to three
      hand.thumb.copy(up).multiplyScalar(Math.cos(angle) * s);
      hand.thumb.x -= Math.sin(angle) * s;
      const high = Math.max(0, Math.sin(angle));
      hand.elbow.set(s * (0.32 + high * 0.36), -1 + high * 0.35, 0.12);
      hand.hold = 1;
      hand.bar = RIM;
      hand.wrist = 0.12;
    }
    if (away === 0) return;
    const hand = p.hands[1];
    hand.at.lerp(_v.set(spot.other.x - 0.1, spot.other.y + 0.5, spot.hips.z + Math.tan(spot.back) * 0.5 + 0.13), away);
    // In front of the chest, not through it
    hand.at.y += Math.sin(away * Math.PI) * 0.12;
    hand.at.z -= Math.sin(away * Math.PI) * 0.16;
    hand.thumb.lerp(_v.set(-0.35, 0.3, -1), away);
    // The palm turns from the hub of the wheel to the top of the seat
    hand.palm.set(-1, 0.1, -0.2).lerp(_v.set(0.1, -1, -0.15), away);
    hand.elbow.lerp(_v.set(0.1, -1, 0.35), away);
    hand.hold = 1 - away;
  }
}

/** Anybody else in a car: at ease, hands in the lap, eyes on the world outside. */
class Passenger implements Habit {
  public readonly wheelTurn = 0;
  public readonly wheelOut = 0;
  private readonly p = newPosture();
  private readonly feel = new Feel();
  private readonly life: Life;
  private readonly fit: Fit;
  /** The nearest window. */
  private readonly window: number;
  private readonly folded: boolean;

  constructor(
    private readonly body: Sitter,
    private readonly spot: Spot,
    seed: number
  ) {
    this.life = new Life(seed);
    this.fit = fitUnderRoof(body, spot, this.p);
    this.window = Math.abs(spot.hips.x) < 0.1 ? 0 : Math.sign(spot.hips.x);
    this.folded = seed > 0.55;
    this.legs();
    for (const hand of this.p.hands) hand.at.copy(spot.hips).add(_v.set(0, 0.1, -0.2));
    body.pose(this.p);
  }

  private legs(): void {
    const { p, spot, body } = this;
    for (const side of [0, 1]) {
      const s = side === 0 ? -1 : 1;
      p.feet[side].at.copy(spot.feet[side]);
      p.feet[side].at.z = Math.max(spot.feet[side].z, spot.hips.z - this.fit.forward - footroom(body) * 0.94);
      p.feet[side].pitch = -0.12;
      p.feet[side].out = 0.14;
      p.feet[side].knee.set(s * 0.2, 1, -0.45);
    }
  }

  public update(dt: number, m: RiderMotion): Posture {
    const { p, feel, life, fit, spot, body } = this;
    feel.update(dt, m);
    life.update(dt, 7, this.window);
    const brake = clamp(-feel.push / 9, -0.6, 1);
    const throw_ = clamp(feel.side / 9, -1, 1);
    settle(p, spot, fit);
    p.hips.x -= throw_ * 0.015;
    p.chest += life.breath * 0.007 + brake * 0.07;
    p.turn = life.glance * 0.1;
    p.tilt = -throw_ * 0.1 + life.sway(0.27, 1) * 0.012;
    p.look = life.glance * 1.05 + life.sway(0.33, 2) * 0.05;
    p.nod += brake * 0.12 - Math.abs(life.glance) * 0.05 + life.sway(0.41, 0) * 0.02;
    p.headTilt = p.tilt * -0.4;
    this.legs();
    for (const side of [0, 1]) {
      const s = side === 0 ? -1 : 1;
      const hand = p.hands[side];
      // On top of the thigh, most of the way to the knee, or folded in the lap
      body.joint(side === 0 ? Joint.LeftLeg : Joint.RightLeg, _w);
      _v.copy(p.hips);
      _v.x += s * 0.09;
      const lap = this.folded ? 0.42 : 0.66;
      hand.at.lerpVectors(_v, _w, lap);
      hand.at.y += 0.085 + (this.folded ? side * 0.03 : 0);
      if (this.folded) hand.at.x = p.hips.x + s * 0.035;
      hand.at.x += life.sway(0.21, side) * 0.004;
      _up.subVectors(_w, _v).normalize();
      hand.palm.set(0, -1, 0).addScaledVector(_up, _up.y).normalize();
      hand.thumb.set(-s, 0, this.folded ? -0.75 : 0.25);
      hand.elbow.set(s * 0.8, -1, 0.5);
    }
    return p;
  }
}

/** How far the chest has to lean forward for the arms to reach the bars with this much bend left in them. */
function leanToReach(body: Sitter, spot: Spot, p: Posture, reach: number): number {
  let [upright, flat] = [-0.1, 1.25];
  for (let i = 0; i < 9; i++) {
    const lean = (upright + flat) / 2;
    p.chest = lean;
    p.pelvis = lean * 0.6;
    body.sit(p);
    body.joint(Joint.LeftArm, _v);
    const left = _v.distanceTo(spot.grips[0]);
    body.joint(Joint.RightArm, _w);
    if ((left + _w.distanceTo(spot.grips[1])) / 2 > body.arm * reach) upright = lean;
    else flat = lean;
  }
  return (upright + flat) / 2;
}

/** Holds both grips, elbows a little out. */
function hold(p: Posture, spot: Spot, out: number, wrist: number): void {
  for (const side of [0, 1]) {
    const s = side === 0 ? -1 : 1;
    const hand = p.hands[side];
    hand.at.copy(spot.grips[side]);
    hand.thumb.copy(spot.thumbs[side]);
    hand.elbow.set(s * out, -1, 0.35);
    hand.hold = 1;
    hand.bar = GRIP;
    hand.wrist = wrist;
  }
}

/** Puts the left foot on the road while the vehicle stands still. `down` goes from 0 to 1. */
function footDown(p: Posture, down: number, x: number, z: number, roll: number): void {
  const foot = p.feet[0];
  // The vehicle leans, and the road does not
  foot.at.lerp(_v.set(x, x * Math.tan(roll), z), down);
  foot.at.y += Math.sin(down * Math.PI) * 0.05;
  foot.pitch = lerp(foot.pitch, 0, down);
  foot.out = lerp(foot.out, 0.25, down);
  foot.knee.lerp(_v.set(-0.35, 0.3, -1), down);
}

/** On a bicycle. */
class Cyclist implements Habit {
  public readonly wheelTurn = 0;
  public readonly wheelOut = 0;
  private readonly p = newPosture();
  private readonly feel = new Feel();
  private readonly life: Life;
  /** Lean of the chest while sitting, standing on the pedals, and waiting with a foot on the road. */
  private readonly lean: { sit: number; stand: number; wait: number };
  private readonly waitHips = new THREE.Vector3();
  private stand = 0;
  private wait = 1;
  private still = 1;

  constructor(
    body: Sitter,
    private readonly spot: Spot,
    seed: number
  ) {
    this.life = new Life(seed);
    const { p } = this;
    p.nod = 0.05;
    const leanAt = (hips: THREE.Vector3, reach: number): number => {
      p.hips.copy(hips);
      return leanToReach(body, spot, p, reach);
    };
    // Off the saddle and astride the frame, low enough for a flat foot
    this.waitHips.copy(spot.hips);
    this.waitHips.y = Math.min(spot.hips.y, body.leg * 0.985);
    if (spot.hips.y - this.waitHips.y > 0.02) this.waitHips.z -= 0.2;
    this.lean = {
      sit: leanAt(spot.hips, 0.9),
      stand: leanAt(_up.copy(spot.hips).add(_v.set(0, 0.08, -0.12)), 0.88),
      wait: leanAt(this.waitHips, 0.9),
    };
  }

  public update(dt: number, m: RiderMotion, roll: number): Posture {
    const { p, feel, life, spot, lean } = this;
    feel.update(dt, m);
    life.update(dt, 9, 0);
    this.still = Math.abs(m.speed) < 0.3 ? this.still + dt : 0;
    this.wait = ramp(this.wait, this.still > 0.08, 0.45, dt);
    // Up on the pedals to get going
    const effort = clamp((feel.push - 1.1) / 2, 0, 1) * (1 - smoothstep(m.speed, 5.5, 8.5));
    this.stand = ease(this.stand, effort, effort > this.stand ? 5 : 2.6, dt);
    const wait = smoothstep(this.wait, 0, 1);
    const stand = this.stand * (1 - wait);
    const moving = 1 - wait;
    // Where the left pedal is: 1 at the top, -1 at the bottom, 0 halfway round or when they do not turn
    _w.addVectors(spot.feet[0], spot.feet[1]).multiplyScalar(0.5);
    const high = clamp((spot.feet[0].y - _w.y) / CRANK, -1, 1) * moving;

    p.hips.copy(spot.hips);
    p.hips.x += high * lerp(0.008, 0.03, stand);
    p.hips.y += stand * (0.08 - high * high * 0.015);
    p.hips.z -= stand * 0.12;
    p.hips.lerp(this.waitHips, wait);
    p.hips.x -= wait * 0.035;
    const fast = smoothstep(m.speed, 3, 10) * 0.1;
    p.chest = lerp(lerp(lean.sit + fast, lean.stand, stand), lean.wait - 0.04, wait) + life.breath * 0.008;
    p.pelvis = p.chest * 0.6;
    p.turn = high * 0.035 + feel.steer * 0.15;
    p.tilt = high * -0.025 - wait * 0.02 - stand * high * 0.05;
    p.look = feel.steer * 0.9 + life.glance * lerp(0.35, 0.9, wait) + life.sway(0.4, 2) * 0.04;
    p.nod = 0.06 + stand * 0.12 + life.sway(0.37, 0) * 0.02;
    p.headTilt = -roll * 0.6;
    hold(p, spot, 0.45, 0.2);
    for (const side of [0, 1]) {
      const s = side === 0 ? -1 : 1;
      const foot = p.feet[side];
      foot.at.copy(spot.feet[side]);
      // The heel comes up as the pedal goes round the back
      foot.pitch = 0.22 + (clamp((foot.at.z - _w.z) / CRANK, -1, 1) * 0.18 - high * (side === 0 ? 0.08 : -0.08)) * moving;
      foot.out = 0.06;
      foot.knee.set(s * 0.1, 0.4, -1);
    }
    footDown(p, wait, -0.21, this.waitHips.z - 0.02, roll);
    return p;
  }
}

/** On a motorcycle, in front. */
class Biker implements Habit {
  public readonly wheelTurn = 0;
  public readonly wheelOut = 0;
  private readonly p = newPosture();
  private readonly feel = new Feel();
  private readonly life: Life;
  private readonly lean: { sit: number; tuck: number };
  private tuck = 0;
  private wait = 1;
  private still = 1;

  constructor(
    body: Sitter,
    private readonly spot: Spot,
    seed: number
  ) {
    this.life = new Life(seed);
    this.p.nod = 0.05;
    this.p.hips.copy(spot.hips);
    const sit = leanToReach(body, spot, this.p, 0.84);
    this.lean = { sit, tuck: Math.min(1.1, sit + 0.42) };
  }

  public update(dt: number, m: RiderMotion, roll: number): Posture {
    const { p, feel, life, spot, lean } = this;
    feel.update(dt, m);
    life.update(dt, 9, 0);
    this.still = Math.abs(m.speed) < 0.4 ? this.still + dt : 0;
    this.wait = ramp(this.wait, this.still > 0.05, 0.5, dt);
    const wait = smoothstep(this.wait, 0, 1);
    this.tuck = ease(this.tuck, smoothstep(m.speed, 14, 42), 2.5, dt);
    const brake = clamp(-feel.push / 10, -0.7, 1);

    p.hips.copy(spot.hips);
    // Weight to the inside of the turn, further back when tucked in
    p.hips.x += roll * 0.12;
    p.hips.z += this.tuck * 0.05 - brake * 0.02;
    p.chest = lerp(lean.sit, lean.tuck, this.tuck) - wait * 0.06 + life.breath * 0.007 * (1 - this.tuck) - brake * 0.03;
    p.pelvis = p.chest * 0.62;
    p.turn = feel.steer * 0.2 + roll * 0.12;
    p.tilt = roll * 0.22 - wait * 0.02;
    // Eyes level and through the corner
    p.look = feel.steer * 0.8 + roll * 0.5 + life.glance * lerp(0.2, 0.9, wait);
    p.nod = 0.04 + this.tuck * 0.12 + brake * 0.08 + life.sway(0.37, 0) * 0.015;
    p.headTilt = -roll * 0.55;
    hold(p, spot, lerp(0.7, 0.95, this.tuck), 0.12);
    for (const side of [0, 1]) {
      const s = side === 0 ? -1 : 1;
      const foot = p.feet[side];
      foot.at.copy(spot.feet[side]);
      foot.pitch = 0.3;
      foot.out = 0.12;
      // Knees against the tank, the inside one out in a fast corner
      foot.knee.set(s * (0.08 + Math.max(0, s * roll) * 1.1), 0.75, -1);
    }
    footDown(p, wait, -0.3, spot.hips.z - 0.12, roll);
    return p;
  }
}

/** Behind the one who rides, holding on. */
class Pillion implements Habit {
  public readonly wheelTurn = 0;
  public readonly wheelOut = 0;
  private readonly p = newPosture();
  private readonly feel = new Feel();
  private readonly life: Life;

  constructor(
    _body: Sitter,
    private readonly spot: Spot,
    seed: number
  ) {
    this.life = new Life(seed);
  }

  public update(dt: number, m: RiderMotion, roll: number): Posture {
    const { p, feel, life, spot } = this;
    feel.update(dt, m);
    life.update(dt, 8, 0);
    const tuck = smoothstep(m.speed, 14, 42);
    const brake = clamp(-feel.push / 10, -0.7, 1);
    p.hips.copy(spot.hips);
    p.hips.x += roll * 0.08;
    p.chest = 0.22 + tuck * 0.3 + brake * 0.08 + life.breath * 0.007;
    p.pelvis = p.chest * 0.55;
    p.turn = roll * 0.1;
    p.tilt = roll * 0.15;
    p.look = life.glance * 0.8 + feel.steer * 0.4 + roll * 0.3;
    p.nod = 0.04 + brake * 0.06 + life.sway(0.4, 1) * 0.02;
    p.headTilt = -roll * 0.4;
    for (const side of [0, 1]) {
      const s = side === 0 ? -1 : 1;
      const hand = p.hands[side];
      // Flat on the sides of the rider's waist
      hand.at.copy(spot.other).add(_v.set(s * 0.175, 0.13, -0.05));
      hand.palm.set(-s, 0.05, 0.1);
      hand.thumb.set(0, 1, 0.35);
      hand.elbow.set(s * 0.8, -1, 0.3);
      const foot = p.feet[side];
      foot.at.copy(spot.feet[side]);
      foot.pitch = 0.1;
      foot.out = 0.15;
      foot.knee.set(s * 0.45, 0.8, -1);
    }
    return p;
  }
}

/** Gives somebody the habits of the seat they are in. `seed` from 0 to 1 keeps two people from moving alike. */
export function takeSeat(body: Sitter, spot: Spot, seed: number): Habit {
  body.realSize();
  const Kind = { driver: Driver, passenger: Passenger, cyclist: Cyclist, biker: Biker, pillion: Pillion }[spot.role];
  return new Kind(body, spot, seed);
}
