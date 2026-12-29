/**
 * What players in a room tell each other. The game and the room server both use this file, so it imports
 * nothing and needs no browser.
 */

/** Goes up when old and new versions of the game can no longer play together. */
export const PROTOCOL = 1;
export const MAX_PLAYERS = 6;

/** Everyone's color on the map and next to their name, by their place in the room. Readable on dark and on sky. */
export const PLAYER_COLORS = ['#38bdf8', '#fb7185', '#4ade80', '#c084fc', '#facc15', '#fb923c'] as const;

/** Anyone in the room may see it. The same person keeps it between visits. */
export type PlayerId = string;

/** Which person somebody plays as. Ids are those of src/game/people.ts. */
export interface LookChoice {
  person: string;
  /** Hex color, for people whose shirt can be recolored. */
  shirt?: string;
}

/** What somebody drives. Ids are those of src/data/vehicles.ts. */
export interface VehicleChoice {
  car: string;
  /** Null leaves the car in its own color. */
  paint: number | null;
  /** A car taken off the street looks like this one of NPC_CAR_FLEET, and drives like `car`. */
  street?: string;
}

/** Sent on joining and whenever it changes. */
export interface PlayerCard {
  id: PlayerId;
  name: string;
  look: LookChoice;
  vehicle: VehicleChoice;
  /** Shown next to the name at the courts. */
  park: { won: number; streak: number };
}

/** How a body moves: what RiggedHumanActor.update() needs, without the time. */
export interface BodyPose {
  anim: string;
  animSpeed?: number;
  sportsPose?: string;
  posePhase?: number;
  posePower?: number;
  poseSide?: 1 | -1;
  isFadeaway?: boolean;
  dunkStyle?: string;
  stroke?: string;
  strikePoint?: readonly [number, number, number] | null;
  stretch?: number;
}

export interface CarPose {
  kind: 'car';
  x: number;
  y: number;
  z: number;
  /** 0 is north, clockwise, like CarController.heading. */
  heading: number;
  /** m/s, negative in reverse. */
  speed: number;
  /** Front wheels, like CarController.steerAngle. */
  steer: number;
  /** Tilt of the body on screen, in radians: the slope, squat and lean together. */
  pitch: number;
  roll: number;
  braking: boolean;
  drifting: boolean;
  boosting: boolean;
  siren: boolean;
}

export interface FootPose {
  kind: 'foot';
  x: number;
  y: number;
  z: number;
  heading: number;
  /** m/s along the heading. */
  speed: number;
  /** How far a jump has lifted the feet above y. */
  jump: number;
  /** Team kit instead of street clothes. */
  kit: boolean;
  racket: boolean;
  body: BodyPose;
}

/** Riding along in somebody else's car. Seat 0 is the driver's. */
export interface PassengerPose {
  kind: 'passenger';
  driver: PlayerId;
  seat: number;
}

/** On the Blue Line. */
export interface TrainPose {
  kind: 'train';
  x: number;
  y: number;
  z: number;
  heading: number;
}

export type Pose = CarPose | FootPose | PassengerPose | TrainPose;

/**
 * A message for one part of the game. The room passes it on without looking inside. Parts in use:
 * 'emote', 'sky', 'match', 'ride', 'crew', 'race'.
 */
export interface PartMessage {
  part: string;
  type: string;
  [field: string]: unknown;
}

/** Quick things to say. There is no open chat, so nobody has to moderate one. */
export const EMOTES = [
  { id: 'hey', text: 'Hey!' },
  { id: 'follow', text: 'Follow me' },
  { id: 'omw', text: 'On my way' },
  { id: 'hop-in', text: 'Hop in' },
  { id: 'race', text: 'Race?' },
  { id: 'next', text: 'I got next' },
  { id: 'nice', text: 'Nice!' },
  { id: 'gg', text: 'Good game' },
  { id: 'haha', text: 'Haha' },
  { id: 'sorry', text: 'My bad' },
] as const;
export type EmoteId = (typeof EMOTES)[number]['id'];

/** No I, L or O, which look like numbers when read out or typed from a screenshot. */
export const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 5;

/** A room code as typed, or from a pasted link, tidied up. Null when it cannot be one. */
export function readCode(text: string): string | null {
  const code = (/[?&]room=([^&#\s]*)/i.exec(text)?.[1] ?? text).toUpperCase().replace(/[^A-Z]/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c)) ? code : null;
}

/** The rooms of the open city start with these letters. Anybody who plays may be in them, not only who has the code. */
const CITY = 'RVR';
/** So many of them the server sends players to, one after the other as they fill up. */
export const CITIES = 40;

export const cityCode = (n: number): string => CITY + CODE_LETTERS[Math.floor(n / CODE_LETTERS.length)] + CODE_LETTERS[n % CODE_LETTERS.length];

/** Whether this is a room of the open city. It is always open, and nobody has to make it. */
export const isCity = (code: string | null): boolean => code !== null && code.startsWith(CITY);

export const NAME_LENGTH = 14;

/** A player's name as others see it: letters of any script, numbers and simple marks, never empty. */
export function cleanName(text: unknown): string {
  const name = (typeof text === 'string' ? text.slice(0, 200) : '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'") // what a phone types for '
    .replace(/[^\p{L}\p{M}\p{N} ._'-]/gu, '')
    .replace(/(^|[^\p{L}\p{M}])\p{M}+/gu, '$1') // accents and vowel signs only belong on a letter,
    .replace(/(\p{M}{2})\p{M}+/gu, '$1') // and not in towers that reach over the line above
    .replace(/ +/g, ' ')
    .trim();
  return [...name].slice(0, NAME_LENGTH).join('').trim() || 'Player';
}
