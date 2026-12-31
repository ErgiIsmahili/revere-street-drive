import type { Season } from './season';
import { type CrowdLook, PIECE } from './crowdFile';

/** Who is on the street, and what they have on at that time of the year. No three.js. */

export type Age = 'child' | 'teen' | 'adult' | 'old';

/** What somebody is out for, as far as it shows in their clothes. */
export interface Errand {
  age: Age;
  jogs?: boolean;
  beach?: boolean;
  bag?: boolean;
  pack?: boolean;
}

export interface Person {
  /** Among `Crowd.looks`. */
  look: number;
  /** Meters, and the size of the head against the rest. */
  tall: number;
  head: number;
  /** Radians that an old back is bent. */
  stoop: number;
  /** For the shader, see crowdDraw.ts: `DRESS` groups of four numbers. */
  dress: Float32Array;
}

/** Groups of four numbers: shirt, pants, coat, hat, hair and bag with one more each, and the pieces that are on. */
export const DRESS = 7;
const AT = { shirt: 0, pants: 4, coat: 8, hat: 12, hair: 16, extra: 20, pieces: 24 };

const linear = (hex: number): [number, number, number] => [16, 8, 0].map((s) => (((hex >> s) & 255) / 255) ** 2.2) as [number, number, number];
const colors = (...list: number[]): [number, number, number][] => list.map(linear);
/** Winter in New England: mostly dark, and now and then somebody in red. */
const COATS = colors(0x15171c, 0x15171c, 0x1d2536, 0x23303f, 0x2c2f33, 0x3b3f45, 0x4a4030, 0x39412f, 0x5a4632, 0x6d1f26, 0x2f4d6b, 0x7a7466, 0x8c7a5e, 0x472a3d, 0x9a3a22, 0xb9b4a8);
const JACKETS = colors(0x2a3446, 0x3d4a3a, 0x6b6f75, 0x7a6a52, 0x1c1e22, 0x4c6a86, 0x8a3b32, 0xa08a5c);
const BRIGHT = colors(0xc2352f, 0x2f6fb5, 0xd98a1f, 0x3b8a57, 0x8a4fa3, 0xd14f82, 0x2fa3a3);
const SHIRTS = colors(0xe8e6e0, 0x1d2430, 0x2f4f7f, 0x8a2f34, 0x55585c, 0x2f5a46, 0xb8a27a, 0x6f8fae, 0xc9c7c0, 0x3a2f45, 0xc46a3a, 0x7d8a5a);
const PANTS = colors(0x24324a, 0x2f435f, 0x3f5878, 0x1a1b1f, 0x1a1b1f, 0x33353a, 0x5c5342, 0x7a6d56, 0x4a4d45);
const SHORTS = colors(0x2a3446, 0x7a6d56, 0x1d1f24, 0x55585c, 0x8a8472, 0x365a7a, 0x5a6b4a);
const HATS = colors(0x17191d, 0x3a3d42, 0x6d1f26, 0x1f3354, 0xb0aca2, 0x2f4a3a, 0x8f4a26, 0xc9b48a);
const GRAYS = colors(0x9a9a98, 0xb9b8b4, 0x7c7b79, 0xd0cec8);
const BAGS = colors(0xd9d4c8, 0x8a6a45, 0xf0eee8, 0x2f5a46, 0x9a2f2c, 0x2b2d31);
const FUR = colors(0x8a5c30, 0x1c1a19, 0xc9a56a, 0xe6ddcc, 0x5a3a22, 0x8f8a84);
const PACKS = colors(0x1b1d22, 0x24344f, 0x5a1f28, 0x39414a, 0x2f4a3a, 0x3a5f8a);

export type Dice = () => number;
const pick = <T>(list: readonly T[], dice: Dice): T => list[Math.min(list.length - 1, Math.floor(dice() * list.length))];

const bit = (...pieces: number[]): number => pieces.reduce((sum, p) => sum | (1 << p), 0);
const OWN_TOP = bit(PIECE.torso, PIECE.arms);
const OWN_LEGS = bit(PIECE.legs, PIECE.thighs);
const OTHER_LEGS = bit(PIECE.otherLegs, PIECE.otherThighs);

/** The looks that come in shorts, a short skirt or with bare calves, whose other legs are long pants. */
const BARE = new Set(['ped_m2', 'ped_m4', 'ped_f2', 'ped_f3', 'ped_f4']);
/** Those who come in long sleeves. */
const SLEEVES = new Set(['ped_f1', 'ped_f3', 'ped_f6', 'ped_f8', 'ped_m8']);
/** Whose long hair would lie over a hat. */
const LONG_HAIR = new Set(['ped_f3', 'ped_f4', 'ped_f7']);
/** Looks with a plain coat, which can be a light jacket too, and a long one. */
const PLAIN = new Set(['ped_m1', 'ped_m8', 'ped_f3', 'ped_f4', 'ped_f8', 'ped_m5', 'ped_f1']);

function put(dress: Float32Array, at: number, color: readonly number[], more: number): void {
  dress.set(color, at);
  dress[at + 3] = more;
}

/** Dresses somebody. The same dice give the same person. */
export function dressUp(looks: readonly CrowdLook[], look: number, { age, jogs, beach, bag, pack }: Errand, season: Season, dice: Dice): Person {
  const { id, shirt, pants, hair } = looks[look];
  const female = id.startsWith('ped_f');
  const own = (hex: string): [number, number, number] => linear(parseInt(hex.slice(1), 16));
  const child = age === 'child';
  const dress = new Float32Array(DRESS * 4);
  const cold = season === 'winter';
  const cool = season === 'spring' || season === 'fall';
  const plain = PLAIN.has(id);

  // ---- which pieces
  let pieces = bit(PIECE.always);
  // In between only some take a jacket
  const coat = cold || (cool && !jogs && dice() < (plain ? 0.7 : 0.15));
  pieces |= coat ? bit(PIECE.coat) : OWN_TOP;
  const bareLegs = !cold && (season === 'summer' ? dice() < (jogs || beach ? 0.95 : child ? 0.8 : age === 'old' ? 0.3 : 0.5) : dice() < (jogs ? 0.5 : 0.06));
  const ownLegs = bareLegs === BARE.has(id);
  pieces |= ownLegs ? OWN_LEGS : OTHER_LEGS;
  if (coat && cold && plain && !child && dice() < (female ? 0.7 : 0.4)) {
    // A long coat covers the upper half of the legs
    pieces = (pieces | bit(PIECE.skirt)) & ~bit(PIECE.thighs, PIECE.otherThighs);
  }
  if (season === 'summer' && (SLEEVES.has(id) ? dice() < 0.85 : dice() < (jogs || beach ? 0.6 : 0.18))) pieces = (pieces & ~bit(PIECE.arms)) | bit(PIECE.otherArms);
  if (cold && !LONG_HAIR.has(id) && dice() < (child ? 0.85 : age === 'old' ? 0.65 : 0.42)) pieces |= bit(PIECE.hat) | (dice() < (child ? 0.8 : 0.4) ? bit(PIECE.pom) : 0);
  if (cold && !jogs && dice() < 0.32) pieces |= bit(PIECE.scarf);
  if (bag) pieces |= bit(PIECE.bag);
  if (pack) pieces |= bit(PIECE.pack);

  // ---- and in which colors. Half of them wear what they were photographed in
  const dyed = dice() < 0.62;
  put(dress, AT.shirt, dyed ? pick(child ? BRIGHT : SHIRTS, dice) : own(shirt), dyed ? 1 : 0);
  const others = !ownLegs || dice() < 0.55;
  put(dress, AT.pants, others ? pick(bareLegs ? SHORTS : PANTS, dice) : own(pants), others ? 1 : 0);
  // Shirt under a coat shows at the collar only. A belly shows either way
  const heavy = dice();
  const girth = child ? 0 : age === 'teen' ? heavy * 0.012 - 0.006 : heavy ** 2.2 * 0.062 - 0.006;
  put(dress, AT.coat, pick(child && dice() < 0.7 ? BRIGHT : cold ? COATS : JACKETS, dice), girth);
  put(dress, AT.hat, pick(child ? BRIGHT : HATS, dice), cold && dice() < 0.55 ? 1 : 0);
  const gray = age === 'old' || (age === 'adult' && dice() < 0.12);
  put(dress, AT.hair, gray ? pick(GRAYS, dice) : own(hair), gray ? 1 : 0);
  put(dress, AT.extra, pick(pack ? PACKS : BAGS, dice), 0);
  dress[AT.pieces] = pieces;

  const usual = child ? 1.02 + dice() * 0.42 : age === 'teen' ? 1.52 + dice() * 0.18 : (female ? 1.62 : 1.75) + (dice() + dice() - 1) * 0.11 - (age === 'old' ? 0.05 : 0);
  return { look, tall: usual, head: child ? 1.5 - usual * 0.26 : age === 'teen' ? 1.05 : 1, stoop: age === 'old' ? 0.03 + dice() * 0.09 : 0, dress };
}

/** Whoever collects the trash: a vest that nobody overlooks, work pants, gloves and a cap. */
export function dressCrew(looks: readonly CrowdLook[], number: number, season: Season): Person {
  // Those without a pattern on their shirt
  const look = Math.max(0, looks.findIndex(({ id }) => id === ['ped_m1', 'ped_m5', 'ped_m8'][number % 3]));
  let at = 0.31 + number * 0.27;
  const person = dressUp(looks, look, { age: 'adult' }, season, () => (at = (at * 9301 + 0.49297) % 1));
  const { dress } = person;
  const lime = linear(0xc3d82c);
  put(dress, AT.shirt, lime, 1);
  put(dress, AT.coat, lime, dress[AT.coat + 3]);
  put(dress, AT.pants, linear(0x252a33), 1);
  put(dress, AT.hat, linear(0x7d1c20), 1);
  const bare = !BARE.has(looks[person.look].id);
  dress[AT.pieces] = (dress[AT.pieces] & ~(OWN_LEGS | OTHER_LEGS | bit(PIECE.skirt, PIECE.scarf, PIECE.pom, PIECE.bag, PIECE.pack))) | (bare ? OWN_LEGS : OTHER_LEGS) | (season === 'winter' ? bit(PIECE.hat) : 0);
  return person;
}

/** Everything that anybody may have on in a season. The rest does not even have to be sent to the graphics chip. */
export function wornIn(season: Season): number {
  const always = bit(PIECE.always, PIECE.pack, PIECE.bag, PIECE.phone) | OWN_LEGS | OTHER_LEGS;
  if (season === 'winter') return always | bit(PIECE.coat, PIECE.skirt, PIECE.hat, PIECE.pom, PIECE.scarf);
  return always | OWN_TOP | (season === 'summer' ? bit(PIECE.otherArms) : bit(PIECE.coat));
}
/** Whether somebody could go for a run in what they wear then: not in a quilted jacket. */
export const canJog = (id: string, season: Season): boolean => season !== 'winter' || PLAIN.has(id);

/** Takes something into the hand, or puts it away. */
export function hold(person: Person, piece: number, on: boolean): void {
  const pieces = person.dress[AT.pieces];
  person.dress[AT.pieces] = on ? pieces | (1 << piece) : pieces & ~(1 << piece);
}

export const holds = ({ dress }: Person, piece: number): boolean => ((dress[AT.pieces] >> piece) & 1) === 1;

/** A dog's fur and collar, or a stroller's cloth and blanket. */
export function dressThing(look: number, what: 'dog' | 'stroller', dice: Dice): Person {
  const dress = new Float32Array(DRESS * 4);
  put(dress, AT.coat, what === 'dog' ? pick(FUR, dice) : pick(COATS, dice), 0);
  put(dress, AT.hat, pick(BRIGHT, dice), 0);
  dress[AT.pieces] = bit(PIECE.always, PIECE.bag);
  // From a terrier to a shepherd
  return { look, tall: what === 'dog' ? 0.55 + dice() * 0.6 : 1, head: 1, stoop: 0, dress };
}
