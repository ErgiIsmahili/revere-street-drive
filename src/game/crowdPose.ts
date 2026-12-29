/**
 * How passersby hold themselves and move: a small skeleton, clips of it, and the matrices that bend a body to a pose.
 * Plain numbers without three.js, so that one person costs a few microseconds and the checks can run it.
 * What runs for every joint does without lists, even short ones: they would be megabytes of garbage a second.
 */

/** Joints that passersby have. The fingers of the models are part of the hand here. */
export const JOINTS = [
  'Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
  'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
  'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
] as const;
export type JointName = (typeof JOINTS)[number];
export const PARENTS: readonly number[] = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20];
export const JOINT_COUNT = JOINTS.length;
export const HEAD = 5;
export const LEFT_HAND = 9;
export const RIGHT_HAND = 13;
/** Numbers in one matrix: three rows of four, which is how the shader reads them. */
export const ROW = 12;

/** The bones of one person. */
export interface Bones {
  /** Where each joint sits on the one before it (model units), three numbers each. */
  at: Float32Array;
  /** From the model as it was drawn to each joint, `ROW` numbers each. */
  unbind: Float32Array;
}

export interface Clip {
  frames: number;
  /** How long one round takes. */
  seconds: number;
  /** How fast the ground goes by under somebody with legs of one meter, or 0 for standing still. */
  pace: number;
  /** Four numbers for the turn of each joint, joint by joint, frame by frame. */
  turns: Float32Array;
  /** Where the hips are, as a share of their height when standing straight. */
  hips: Float32Array;
}

/** One moment: a turn for each joint, and the hips. */
export interface Pose {
  turns: Float32Array;
  hips: Float32Array;
}

/** Nothing turned, hips at their height. */
export const newPose = (): Pose => ({ turns: Float32Array.from({ length: JOINT_COUNT * 4 }, (_, i) => (i % 4 === 3 ? 1 : 0)), hips: Float32Array.of(0, 1, 0) });

/** Moves `to` a share of the way to the turn at `from`, the short way around. */
function lean(to: Float32Array, o: number, from: Float32Array, i: number, share: number): void {
  const near = to[o] * from[i] + to[o + 1] * from[i + 1] + to[o + 2] * from[i + 2] + to[o + 3] * from[i + 3] < 0 ? -share : share;
  const stay = 1 - share;
  const x = to[o] * stay + from[i] * near;
  const y = to[o + 1] * stay + from[i + 1] * near;
  const z = to[o + 2] * stay + from[i + 2] * near;
  const w = to[o + 3] * stay + from[i + 3] * near;
  const long = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
  to[o] = x / long;
  to[o + 1] = y / long;
  to[o + 2] = z / long;
  to[o + 3] = w / long;
}

/** The pose at a moment of a clip, which goes round and round. `at` counts rounds: 1.25 is a quarter into the second. */
export function sample(clip: Clip, at: number, out: Pose): void {
  const f = (at - Math.floor(at)) * clip.frames;
  const a = Math.min(clip.frames - 1, Math.floor(f));
  const b = (a + 1) % clip.frames;
  const share = f - a;
  const n = JOINT_COUNT * 4;
  const { turns, hips } = clip;
  for (let k = 0; k < n; k++) out.turns[k] = turns[a * n + k];
  if (share > 0.001 && a !== b) for (let j = 0; j < n; j += 4) lean(out.turns, j, turns, b * n + j, share);
  for (let k = 0; k < 3; k++) out.hips[k] = hips[a * 3 + k] + (hips[b * 3 + k] - hips[a * 3 + k]) * share;
}

/** Goes a share of the way from one pose to another, with all joints or only those from `first` to `last`. */
export function mix(to: Pose, other: Pose, share: number, first = 0, last = JOINT_COUNT - 1): void {
  if (share <= 0) return;
  for (let j = first; j <= last; j++) lean(to.turns, j * 4, other.turns, j * 4, share);
  if (first === 0) for (let k = 0; k < 3; k++) to.hips[k] += (other.hips[k] - to.hips[k]) * share;
}

/** Turns one joint further, in its own axes (radians). Small angles only. */
export function bend(pose: Pose, joint: number, x: number, y: number, z: number): void {
  const t = pose.turns;
  const o = joint * 4;
  const ax = x / 2;
  const ay = y / 2;
  const az = z / 2;
  const aw = Math.sqrt(Math.max(0, 1 - ax * ax - ay * ay - az * az));
  const bx = t[o];
  const by = t[o + 1];
  const bz = t[o + 2];
  const bw = t[o + 3];
  t[o] = bw * ax + bx * aw + by * az - bz * ay;
  t[o + 1] = bw * ay - bx * az + by * aw + bz * ax;
  t[o + 2] = bw * az + bx * ay - by * ax + bz * aw;
  t[o + 3] = bw * aw - bx * ax - by * ay - bz * az;
}

export interface Stand {
  x: number;
  y: number;
  z: number;
  /** 0 looks north (-z), like everywhere in the game. */
  heading: number;
  /** Meters for one unit of the model. */
  scale: number;
  /** Size of the head against that. Children have larger ones. */
  head: number;
}

/** Where the joints are in the world, `ROW` numbers each. Overwritten by the next call of bendBody(). */
export const joints = new Float32Array(JOINT_COUNT * ROW);

/**
 * Works out where every point of a body goes: one matrix for each joint into `out`, from `first` on. `joints` then has
 * the joints themselves, for what somebody holds in their hands.
 */
export function bendBody(bones: Bones, pose: Pose, stand: Stand, out: Float32Array, first: number): void {
  const { at, unbind } = bones;
  const { turns, hips } = pose;
  const { scale } = stand;
  // The models look toward +z
  const s = Math.sin(Math.PI - stand.heading) * scale;
  const c = Math.cos(Math.PI - stand.heading) * scale;
  for (let j = 0; j < JOINT_COUNT; j++) {
    const o = j * ROW;
    const q = j * 4;
    const x = turns[q];
    const y = turns[q + 1];
    const z = turns[q + 2];
    const w = turns[q + 3];
    const r00 = 1 - 2 * (y * y + z * z);
    const r01 = 2 * (x * y - z * w);
    const r02 = 2 * (x * z + y * w);
    const r10 = 2 * (x * y + z * w);
    const r11 = 1 - 2 * (x * x + z * z);
    const r12 = 2 * (y * z - x * w);
    const r20 = 2 * (x * z - y * w);
    const r21 = 2 * (y * z + x * w);
    const r22 = 1 - 2 * (x * x + y * y);
    const p = PARENTS[j];
    let tx = at[j * 3];
    let ty = at[j * 3 + 1];
    let tz = at[j * 3 + 2];
    if (p < 0) {
      tx = hips[0] * at[1];
      ty = hips[1] * at[1];
      tz += hips[2] * at[1];
      for (let row = 0; row < 3; row++) {
        const a = row === 0 ? c : row === 1 ? 0 : -s;
        const b = row === 1 ? scale : 0;
        const d = row === 0 ? s : row === 1 ? 0 : c;
        const e = row === 0 ? stand.x : row === 1 ? stand.y : stand.z;
        const k = o + row * 4;
        joints[k] = a * r00 + b * r10 + d * r20;
        joints[k + 1] = a * r01 + b * r11 + d * r21;
        joints[k + 2] = a * r02 + b * r12 + d * r22;
        joints[k + 3] = a * tx + b * ty + d * tz + e;
      }
    } else {
      for (let row = 0; row < 3; row++) {
        const i = p * ROW + row * 4;
        const a = joints[i];
        const b = joints[i + 1];
        const d = joints[i + 2];
        const k = o + row * 4;
        joints[k] = a * r00 + b * r10 + d * r20;
        joints[k + 1] = a * r01 + b * r11 + d * r21;
        joints[k + 2] = a * r02 + b * r12 + d * r22;
        joints[k + 3] = a * tx + b * ty + d * tz + joints[i + 3];
      }
    }
  }
  for (let j = 0; j < JOINT_COUNT; j++) {
    const i = j * ROW;
    const o = first + i;
    const size = j === HEAD ? stand.head : 1;
    for (let row = 0; row < 12; row += 4) {
      const a = joints[i + row] * size;
      const b = joints[i + row + 1] * size;
      const d = joints[i + row + 2] * size;
      out[o + row] = a * unbind[i] + b * unbind[i + 4] + d * unbind[i + 8];
      out[o + row + 1] = a * unbind[i + 1] + b * unbind[i + 5] + d * unbind[i + 9];
      out[o + row + 2] = a * unbind[i + 2] + b * unbind[i + 6] + d * unbind[i + 10];
      out[o + row + 3] = a * unbind[i + 3] + b * unbind[i + 7] + d * unbind[i + 11] + joints[i + row + 3];
    }
  }
}

/** The four legs, tail and head of a dog, by the joints they take the place of (see crowd.mjs). Two joints each, upper and lower. */
const DOG_LEGS = [[7, 8, 0], [11, 12, Math.PI], [14, 15, Math.PI], [18, 19, 0]] as const;
const DOG_TAIL = 17;

/** A dog at a moment of its walk, where one round of `at` is one step with each leg, or standing with `going` at 0. */
export function dogPose(at: number, going: number, time: number, out: Pose): void {
  out.turns.fill(0);
  for (let j = 0; j < JOINT_COUNT; j++) out.turns[j * 4 + 3] = 1;
  const a = at * Math.PI * 2;
  for (const [upper, lower, shift] of DOG_LEGS) {
    const swing = Math.sin(a + shift);
    // The lower half folds while the leg comes forward
    bend(out, upper, -0.42 * swing * going, 0, 0);
    bend(out, lower, 0.5 * Math.max(0, Math.cos(a + shift)) * going, 0, 0);
  }
  bend(out, HEAD, 0.12 * Math.sin(a * 2) * going + 0.1 * Math.sin(time * 0.7), 0.35 * Math.sin(time * 0.43) * (1 - going * 0.6), 0);
  bend(out, DOG_TAIL, 0, 0.35 * Math.sin(time * (going > 0.5 ? 5 : 9)), 0);
  out.hips[0] = 0;
  out.hips[1] = 1 - 0.012 * Math.abs(Math.sin(a)) * going;
  out.hips[2] = 0;
}
