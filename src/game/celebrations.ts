/**
 * What players do after a basket, or whenever they feel like it. Each celebration is a function of the seconds since
 * it started, so that friends and the bot do exactly the same one: only its name and that time go over the line.
 *
 * Plain math, no three.js. Lengths are for somebody of 1.88 m and in their own frame: right, up, and minus forward.
 * humanCharacter.ts puts it on a body, see scripts/verify-celebrations.mjs for what is checked.
 */
export type P3 = [x: number, y: number, z: number];

/** One arm: where the wrist is, where the elbow points, and which way the fingers and the palm face. */
export interface Arm {
  at: P3;
  elbow: P3;
  fingers: P3;
  palm: P3;
  /** How far the fingers are closed, 0 to 1. */
  fist: number;
  /** The index finger stays straight. */
  points: boolean;
}

export interface Party {
  /** How much of each arm is posed: at 0 it hangs down as in the clip. */
  right: number;
  left: number;
  r: Arm;
  l: Arm;
  /** Hips down (m), and the back forward, the chest to the left and over to the right side (rad). */
  drop: number;
  lean: number;
  twist: number;
  tilt: number;
  /** The head down, to the left, and over to the right shoulder (rad). */
  nod: number;
  look: number;
  cock: number;
  /** Thighs up in front and knees bent, left and right (rad). */
  thighL: number;
  kneeL: number;
  thighR: number;
  kneeR: number;
  /** The whole body: turned to the left, over backward, and off the ground (rad, rad, m). */
  turn: number;
  flip: number;
  hop: number;
  /** A crown, by its size: 0 is none. And how far over the head it is held (m). */
  crown: number;
  above: number;
}

const arm = (): Arm => ({ at: [0, 0, 0], elbow: [0, 0, 0], fingers: [0, 1, 0], palm: [0, 0, -1], fist: 0, points: false });
export const newParty = (): Party => ({
  right: 0, left: 0, r: arm(), l: arm(), drop: 0, lean: 0, twist: 0, tilt: 0, nod: 0, look: 0, cock: 0,
  thighL: 0, kneeL: 0, thighR: 0, kneeR: 0, turn: 0, flip: 0, hop: 0, crown: 0, above: 0,
});

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;
/** 0 before `from`, 1 after `to`, and smooth in between. */
const ease = (from: number, to: number, t: number): number => {
  const u = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return u * u * (3 - 2 * u);
};
/** Up from `from` and down again by `to`. */
const bump = (from: number, to: number, t: number): number => (t <= from || t >= to ? 0 : Math.sin(((t - from) / (to - from)) * Math.PI));

function set(a: Arm, at: P3, elbow: P3, fingers: P3, palm: P3, fist = 0, points = false): void {
  Object.assign(a, { at, elbow, fingers, palm, fist, points });
}
/** The left arm does what the right one does, the other way around. */
function both(p: Party): void {
  const turned = ([x, y, z]: P3): P3 => [-x, y, z];
  const { at, elbow, fingers, palm, fist, points } = p.r;
  set(p.l, turned(at), turned(elbow), turned(fingers), turned(palm), fist, points);
  p.right = p.left = 1;
}
/** Low on both feet, as before a jump. `deep` is about how far the knees are bent. */
function crouch(p: Party, deep: number): void {
  p.drop = 0.17 * deep;
  p.thighL = p.thighR = 0.75 * deep;
  p.kneeL = p.kneeR = 1.2 * deep;
}

interface Celebration {
  id: string;
  name: string;
  /** Seconds, with the way back to standing. */
  lasts: number;
  pose(t: number, p: Party): void;
}

/** The flip leaves the ground this long after its start, and is back on it after that much more (s). */
const FLIP_UP = 0.42;
const FLIP_AIR = 0.82;

const ALL = [
  {
    id: 'flex',
    name: 'Flex',
    lasts: 2.6,
    pose(t, p) {
      // Down and together first, then both arms up at once
      const up = ease(0.3, 0.55, t);
      const pump = 0.5 + 0.5 * Math.sin((t - 0.55) * 7.5);
      crouch(p, 0.7 * (1 - up) + 0.16);
      p.lean = mix(0.4, -0.12, up);
      p.nod = mix(0.3, -0.04, up);
      p.look = up * 0.55 * (ease(0.8, 1.05, t) * 2 - 1) * (1 - ease(1.7, 1.95, t)) * ease(0.5, 0.65, t);
      set(
        p.r,
        [mix(0.12, 0.38, up), mix(1.02, 1.78 + 0.03 * pump, up), mix(-0.34, -0.06, up)],
        [mix(0.5, 0.75, up), mix(1.1, 1.5, up), 0],
        [mix(-0.3, -0.55, up), mix(-0.4, 0.8, up), mix(-0.8, -0.05, up)],
        [mix(-0.9, -0.75, up), mix(0, -0.55, up), mix(0.3, 0.35, up)],
        1
      );
      both(p);
    },
  },
  {
    id: 'ice',
    name: 'Ice cold',
    lasts: 2.7,
    pose(t, p) {
      // One arm out with the palm up, and a finger that taps on its veins
      const tap = 0.5 - 0.5 * Math.cos((t - 0.55) * 12);
      const off = 0.055 * tap * (1 - ease(1.7, 1.8, t));
      p.lean = 0.05;
      p.twist = -0.12;
      p.nod = mix(0.36, -0.12, ease(1.45, 1.7, t));
      p.look = 0.22 * (1 - ease(1.45, 1.7, t));
      p.tilt = 0.05;
      p.thighL = 0.06;
      p.kneeL = 0.12;
      set(p.l, [-0.5, 1.34, -0.36], [-0.5, 0.95, -0.02], [-0.45, 0.3, -0.75], [0.2, 0.9, -0.3], 0.8);
      set(p.r, [-0.13 + off * 0.8, 1.35 + off, -0.32], [0.5, 1.12, -0.35], [-0.8, -0.55, 0.12], [-0.3, -0.55, -0.75], 1, true);
      p.right = p.left = 1;
    },
  },
  {
    id: 'shimmy',
    name: 'Shimmy',
    lasts: 2.5,
    pose(t, p) {
      const on = ease(0.2, 0.45, t) * (1 - ease(2.0, 2.25, t));
      const beat = Math.sin((t - 0.2) * 17) * on;
      crouch(p, 0.4 + 0.12 * Math.sin((t - 0.2) * 9.5) * on);
      p.lean = -0.1 - 0.1 * Math.sin((t - 0.2) * 4.6) * on;
      p.twist = beat * 0.5;
      p.tilt = beat * 0.2;
      // The head stays where it is while the shoulders go
      p.look = -beat * 0.45;
      p.cock = -beat * 0.16;
      set(p.r, [0.36, 1.14 + beat * 0.07, -0.28 - beat * 0.13], [0.8, 1.2, 0.1], [-0.35, 0, -0.95], [0, -1, 0.1], 0.15);
      set(p.l, [-0.36, 1.14 - beat * 0.07, -0.28 + beat * 0.13], [-0.8, 1.2, 0.1], [0.35, 0, -0.95], [0, -1, 0.1], 0.15);
      p.right = p.left = 1;
    },
  },
  {
    id: 'sleep',
    name: 'Good night',
    lasts: 2.8,
    pose(t, p) {
      // Two hands for a pillow, and slowly from side to side
      const down = ease(0.25, 0.6, t) * (1 - ease(2.4, 2.65, t));
      const sway = Math.sin((t - 0.6) * 2.7) * down;
      p.cock = 0.42 * down;
      p.nod = 0.1 * down;
      p.tilt = 0.1 * down + 0.05 * sway;
      p.lean = 0.02;
      p.thighL = 0.1;
      p.kneeL = 0.2;
      set(p.r, [0.2 + sway * 0.03, 1.49, -0.06], [0.62, 1.22, -0.1], [-0.16, 0.95, 0.16], [-0.95, -0.12, 0.12]);
      set(p.l, [0.14 + sway * 0.03, 1.47, -0.11], [-0.3, 1.2, -0.32], [-0.14, 0.96, 0.16], [0.95, 0.12, -0.12]);
      p.right = p.left = 1;
    },
  },
  {
    id: 'small',
    name: 'Too small',
    lasts: 2.5,
    pose(t, p) {
      // This tall, no more
      const down = ease(0.15, 0.45, t) * (1 - ease(2.05, 2.35, t));
      const pat = 0.5 - 0.5 * Math.cos((t - 0.45) * 10.5);
      crouch(p, 1.0 * down);
      p.lean = 0.85 * down;
      p.tilt = -0.12 * down;
      p.nod = -0.72 * down;
      set(p.r, [0.46, mix(1.0, 0.44 + 0.1 * pat, down), -0.5], [0.8, 0.95, 0.05], [0.12, -0.06, -1], [0, -1, 0]);
      set(p.l, [-0.24, mix(1.0, 0.6, down), -0.4], [-0.6, 0.95, 0.05], [0.3, -0.4, -0.85], [0.1, -0.9, 0.3], 0.35);
      p.right = p.left = 1;
    },
  },
  {
    id: 'crown',
    name: 'Crown',
    lasts: 3,
    pose(t, p) {
      // Held up with both hands for everybody to see, set down on the head, and then: well?
      const up = ease(0.2, 0.65, t);
      const on = ease(0.8, 1.15, t);
      const out = ease(1.35, 1.7, t);
      p.crown = ease(0.4, 0.62, t);
      p.above = 0.3 * (1 - on);
      p.lean = -0.06 * up;
      p.nod = mix(-0.2 * up * (1 - on), -0.12, out) + 0.12 * bump(0.95, 1.3, t);
      const height = mix(mix(1.3, 2.13, up), 1.93, on);
      set(
        p.r,
        [mix(0.17, 0.6, out), mix(height, 1.24, out), mix(mix(-0.4, -0.06, up), -0.28, out)],
        [mix(0.6, 0.55, out), mix(1.55, 0.95, out), mix(-0.1, 0.1, out)],
        [mix(-0.45, 0.55, out), mix(0.86, 0.12, out), mix(-0.1, -0.8, out)],
        [mix(-0.85, -0.12, out), mix(-0.4, 1, out), mix(-0.2, -0.1, out)],
        mix(0.4, 0.05, out)
      );
      both(p);
      p.thighL = 0.08 * out;
      p.kneeL = 0.16 * out;
    },
  },
  {
    id: 'shush',
    name: 'Quiet',
    lasts: 2.4,
    pose(t, p) {
      // A finger on the lips, and a slow look around at everybody
      const on = ease(0.2, 0.45, t) * (1 - ease(2.0, 2.2, t));
      p.lean = 0.1 * on;
      p.nod = 0.06 * on;
      p.look = 0.42 * Math.sin((t - 0.45) * 3.4) * ease(0.6, 0.9, t) * on;
      p.twist = p.look * 0.3;
      const [sin, cos] = [Math.sin(p.look * 1.3), Math.cos(p.look * 1.3)];
      const front = -0.225;
      set(p.r, [front * sin + 0.008, 1.49, front * cos], [0.42, 1.0, -0.3], [-0.05, 1, 0.14], [-0.7, 0.05, 0.7], 1, true);
      p.right = 1;
      p.thighR = 0.06;
      p.kneeR = 0.12;
    },
  },
  {
    id: 'brush',
    name: 'Brush it off',
    lasts: 2.5,
    pose(t, p) {
      // Twice off the left shoulder, once off the right one
      const other = ease(1.25, 1.45, t);
      const wipe = t < 1.35 ? (((t - 0.35) % 0.48) + 0.48) % 0.48 / 0.48 : (t - 1.45) / 0.5;
      const swipe = ease(0.15, 0.65, wipe);
      const lift = bump(0.5, 1, wipe) * 0.06;
      p.look = mix(0.6, -0.6, other) * (1 - ease(2, 2.2, t));
      p.nod = 0.16 * (1 - ease(2, 2.2, t));
      p.cock = mix(0.1, -0.1, other);
      p.twist = mix(-0.14, 0.14, other);
      const hand: P3 = [-0.02 - 0.17 * swipe, 1.5 + 0.05 * swipe + lift, -0.22 + 0.03 * swipe];
      if (other < 0.5) {
        set(p.r, hand, [0.4, 1.12, -0.42], [-0.85, 0.55 * swipe - 0.1, 0.4], [-0.1 - 0.5 * swipe, -0.6, 0.6], 0.12);
        p.right = 1 - ease(1.25, 1.35, t);
      } else {
        set(p.l, [-hand[0], hand[1], hand[2]], [-0.4, 1.12, -0.42], [0.85, 0.55 * swipe - 0.1, 0.4], [0.1 + 0.5 * swipe, -0.6, 0.6], 0.12);
        p.left = ease(1.35, 1.45, t);
      }
    },
  },
  {
    id: 'baby',
    name: 'Rock the baby',
    lasts: 2.9,
    pose(t, p) {
      const on = ease(0.2, 0.5, t) * (1 - ease(2.5, 2.75, t));
      const rock = Math.sin((t - 0.35) * 5.2) * on;
      crouch(p, 0.18 + 0.1 * Math.abs(rock));
      p.lean = 0.08 * on;
      p.twist = rock * 0.34;
      p.tilt = -rock * 0.08;
      p.nod = 0.34 * on;
      p.look = -rock * 0.12 + 0.12;
      const x = -rock * 0.12;
      set(p.r, [0.0 + x, 1.13 + 0.035 * rock, -0.3], [0.75, 1.0, 0.25], [-0.97, 0.2, 0.05], [0.15, 0.9, 0.4], 0.35);
      set(p.l, [0.03 + x, 1.2 - 0.035 * rock, -0.25], [-0.75, 1.0, 0.25], [0.97, 0.2, 0.05], [-0.15, 0.9, 0.4], 0.35);
      p.right = p.left = 1;
    },
  },
  {
    id: 'flip',
    name: 'Backflip',
    lasts: 2.6,
    pose(t, p) {
      // Arms back and down, up and over with the knees held tight, and a landing that sticks
      const air = (t - FLIP_UP) / FLIP_AIR;
      const flying = air > 0 && air < 1;
      const tuck = flying ? ease(0.08, 0.32, air) * (1 - ease(0.66, 0.92, air)) : 0;
      const swing = ease(0.26, FLIP_UP + 0.06, t);
      const land = bump(FLIP_UP + FLIP_AIR - 0.05, FLIP_UP + FLIP_AIR + 0.42, t);
      const show = ease(FLIP_UP + FLIP_AIR + 0.12, FLIP_UP + FLIP_AIR + 0.4, t);
      const load = bump(0, FLIP_UP + 0.04, t);
      crouch(p, load + 0.95 * land);
      p.lean = 0.5 * load + 0.4 * land + 0.35 * tuck - 0.1 * show;
      p.nod = -0.2 * load + 0.3 * tuck - 0.12 * show;
      p.thighL += 1.75 * tuck;
      p.thighR += 1.75 * tuck;
      p.kneeL += 2.0 * tuck;
      p.kneeR += 2.0 * tuck;
      p.hop = flying ? 3.4 * air * (1 - air) : 0;
      p.flip = Math.PI * 2 * ease(0.04, 0.96, air);
      const low = Math.max(tuck, land * 0.6);
      const up = Math.max(swing * (1 - ease(0.1, 0.35, air)), show);
      const back = 1 - swing;
      set(
        p.r,
        [mix(0.3, mix(0.32, 0.4, show), up), mix(mix(1.0, 0.78, low), 2.02, up), mix(mix(-0.34, 0.34, back * (1 - low)), -0.12, up)],
        [0.6, mix(1.1, 1.7, up), 0.1],
        [mix(0, 0.2, up), mix(-0.8, 1, up), mix(-0.5, -0.1, up)],
        [mix(-1, -0.3, up), 0, mix(0, -0.9, up)],
        0.7 * (1 - show)
      );
      both(p);
    },
  },
] as const satisfies readonly Celebration[];

export type CelebrationId = (typeof ALL)[number]['id'];
export const CELEBRATIONS: readonly { id: CelebrationId; name: string; lasts: number; pose(t: number, p: Party): void }[] = ALL;

const byId = new Map<string, (typeof CELEBRATIONS)[number]>(CELEBRATIONS.map((c) => [c.id, c]));

/** What the button for a move does right after a basket. */
export const CELEBRATE = 'Celebrate';

/** For a body, `sportsPose` is this and the name. An older game that does not know it leaves the body standing. */
const PREFIX = 'party_';
export type PartyPose = `party_${CelebrationId}`;
export const partyPose = (id: CelebrationId): PartyPose => `${PREFIX}${id}`;
/** Whether that is one of these, whoever sent it. */
export const isParty = (pose: string | undefined): pose is PartyPose => pose !== undefined && pose.startsWith(PREFIX) && byId.has(pose.slice(PREFIX.length));

export const celebration = (id: string): (typeof CELEBRATIONS)[number] | undefined => byId.get(id);
/** Any of them, but not the same one twice in a row. */
export function anyOf(random: () => number, but: CelebrationId | null): CelebrationId {
  const others = CELEBRATIONS.filter(({ id }) => id !== but);
  return others[Math.floor(random() * others.length)].id;
}

/** Turning around takes this long (s). */
const TURNS = 0.34;
/** Seen from the side, somebody going over backward is easier to follow. */
const SIDEWAYS = Math.PI * 0.42;

/**
 * The body `t` seconds into a celebration. `around`: they turn around for it, to whoever is behind them, which is where
 * the player sees them from.
 */
export function partyAt(pose: PartyPose, t: number, around: boolean, p: Party): void {
  const it = byId.get(pose.slice(PREFIX.length))!;
  p.right = p.left = 0;
  p.drop = p.lean = p.twist = p.tilt = p.nod = p.look = p.cock = 0;
  p.thighL = p.kneeL = p.thighR = p.kneeR = 0;
  p.turn = p.flip = p.hop = p.crown = p.above = 0;
  it.pose(Math.max(0, t), p);
  const end = it.lasts;
  // Arms go up at the start and back down at the end
  const shown = ease(0, 0.12, t) * (1 - ease(end - 0.3, end, t));
  p.right *= shown;
  p.left *= shown;
  p.crown *= 1 - ease(end - 0.22, end - 0.04, t);
  for (const k of ['drop', 'lean', 'twist', 'tilt', 'nod', 'look', 'cock', 'thighL', 'kneeL', 'thighR', 'kneeR'] as const) {
    p[k] *= 1 - ease(end - 0.3, end, t);
  }
  const back = 1 - ease(end - TURNS, end, t);
  if (it.id === 'flip') {
    const face = around ? Math.PI : 0;
    const landed = FLIP_UP + FLIP_AIR;
    p.turn = mix(SIDEWAYS * ease(0, 0.3, t), face, ease(landed + 0.02, landed + 0.4, t)) * back;
  } else if (around) p.turn = Math.PI * ease(0, TURNS, t) * back;
}

/** They cannot stop halfway through the air. */
export const isMidair = (id: CelebrationId, t: number): boolean => id === 'flip' && t < FLIP_UP + FLIP_AIR + 0.1;
