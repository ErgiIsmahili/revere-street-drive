import { type Bones, type Clip, JOINT_COUNT } from './crowdPose';

/**
 * Reads the people of the street, made by scripts/people/crowd.mjs out of the 16 pedestrians in public/models/people.
 * Plain numbers without three.js, so that the checks can load it.
 */

/** Pieces of a body and of what it wears. Everybody has all of them, and shows some. */
export const PIECE = { always: 0, torso: 1, arms: 2, legs: 3, coat: 4, skirt: 5, hat: 6, scarf: 7, otherLegs: 8, otherArms: 9, pack: 10, bag: 11, phone: 12, thighs: 13, otherThighs: 14, pom: 15 } as const;
/** Whose color a point takes: its own, or that of the wearer's shirt, pants, coat, hat, hair, gloves or bag. */
export const PART = { keep: 0, shirt: 1, pants: 2, coat: 3, hat: 4, hair: 5, hand: 6, extra: 7, glow: 8 } as const;
/** How far the first joint of each finger is bent in a hand that hangs (radians). */
export const FINGER_BEND: Record<string, number> = { Index: 0.34, Middle: 0.4, Ring: 0.45, Pinky: 0.5 };
/** Model units that the largest number in the file stands for. */
export const REACH = 2.4;

export const CLIPS = ['walk', 'jog', 'stand', 'phone', 'call', 'push', 'leash', 'pockets', 'crossed', 'carry', 'talk', 'listen', 'sit', 'sitPhone'] as const;
export type ClipName = (typeof CLIPS)[number];

/** Points and triangles, as the graphics chip takes them. */
export interface CrowdShape {
  /** x, y, z as shares of `REACH`, and nothing. */
  position: Int16Array;
  /** Three for the direction, and nothing. */
  normal: Int8Array;
  /** Color as on a screen, and nothing. */
  paint: Uint8Array;
  joints: Uint8Array;
  weights: Uint8Array;
  /** `PIECE`, `PART`, how much rounder a rounder person is here, and 1 where the texture of the real model is. */
  about: Uint8Array;
  index: Uint16Array;
}

export interface CrowdLook {
  id: string;
  /** Height of the model. */
  top: number;
  bones: Bones;
  /** The colors they came in, and how light those are on the texture on average, 0 to 1. */
  shirt: string;
  pants: string;
  hair: string;
  means: [number, number, number];
  /** Color of the skin, as light. */
  skin: [number, number, number];
  /** Where on the texture the shirt begins. */
  torso: [number, number];
  /** For a distance of some ten meters, and for further away. */
  levels: CrowdShape[];
}

export interface Crowd {
  clips: Record<ClipName, Clip>;
  looks: CrowdLook[];
}

interface Stored {
  points: number;
  corners: number;
  place: number;
  rest: number;
  index: number;
}
interface Head {
  clips: { name: ClipName; frames: number; seconds: number; pace: number; turns: number; hips: number }[];
  looks: { id: string; top: number; at: number[]; unbind: number; shirt: string; pants: string; hair: string; means: [number, number, number]; skin: [number, number, number]; torso: [number, number]; levels: Stored[] }[];
}

function open<T>(file: ArrayBuffer): { head: T; data: ArrayBuffer } {
  const long = new DataView(file).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, long))) as T, data: file.slice(4 + long) };
}

function unpack(data: ArrayBuffer, { points, corners, place, rest, index }: Stored): CrowdShape {
  const from = new Int16Array(data, place, points * 3);
  const more = new Uint8Array(data, rest, points * 14);
  const [position, normal, paint] = [new Int16Array(points * 4), new Int8Array(points * 4), new Uint8Array(points * 4)];
  const [joints, weights, about] = [new Uint8Array(points * 4), new Uint8Array(points * 4), new Uint8Array(points * 4)];
  for (let i = 0; i < points; i++) {
    const [o, k] = [i * 4, i * 14];
    for (let e = 0; e < 3; e++) {
      position[o + e] = from[i * 3 + e];
      normal[o + e] = more[k + e] > 127 ? more[k + e] - 256 : more[k + e];
      paint[o + e] = more[k + 3 + e];
      joints[o + e] = more[k + 6 + e];
    }
    weights[o] = more[k + 9];
    weights[o + 1] = more[k + 10];
    weights[o + 2] = 255 - more[k + 9] - more[k + 10];
    about[o] = more[k + 11];
    about[o + 1] = more[k + 12];
    about[o + 2] = more[k + 13];
  }
  return { position, normal, paint, joints, weights, about, index: new Uint16Array(data.slice(index, index + corners * 2)) };
}

/** crowd.bin: everybody from a few meters away, and how they move. */
export function readCrowd(file: ArrayBuffer): Crowd {
  const { head, data } = open<Head>(file);
  const clips = {} as Record<ClipName, Clip>;
  for (const { name, frames, seconds, pace, turns, hips } of head.clips) {
    clips[name] = {
      frames,
      seconds,
      pace,
      turns: Float32Array.from(new Int16Array(data, turns, frames * JOINT_COUNT * 4), (v) => v / 32767),
      hips: Float32Array.from(new Int16Array(data, hips, frames * 3), (v) => v / 16384),
    };
  }
  const looks = head.looks.map(({ at, unbind, levels, ...more }) => ({
    ...more,
    bones: { at: Float32Array.from(at), unbind: new Float32Array(data.slice(unbind, unbind + JOINT_COUNT * 48)) },
    levels: levels.map((l) => unpack(data, l)),
  }));
  return { clips, looks };
}

export interface CloseUp {
  id: string;
  clothes: CrowdShape;
  /** For each point of their model: `PIECE`, `PART` and how much rounder. */
  parts: Uint8Array;
}

/** crowd_close.bin: what goes over the real models of people right beside the player. In the order of `Crowd.looks`. */
export function readCloseUp(file: ArrayBuffer): CloseUp[] {
  const { head, data } = open<{ looks: (Stored & { id: string; parts: number; count: number })[] }>(file);
  return head.looks.map((l) => ({ id: l.id, clothes: unpack(data, l), parts: new Uint8Array(data, l.parts, l.count * 3) }));
}
