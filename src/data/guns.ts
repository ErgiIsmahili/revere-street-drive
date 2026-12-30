export type GunId = 'pistol' | 'heavy' | 'magnum' | 'smg' | 'shotgun' | 'assault' | 'rifle' | 'battle' | 'hunter' | 'silent' | 'sniper';

/** One thing the Armory sells, and how it handles. */
export interface GunInfo {
  id: GunId;
  name: string;
  /** Which key it is on, see KINDS. */
  kind: 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper';
  /** In-game dollars. */
  price: number;
  /** Who gives it to the player for free once beaten, see kings.ts. */
  from?: string;
  /** A few words under the name. */
  note: string;

  /** Shots before it has to be loaded, and how long that takes (s). Ammunition is free. */
  rounds: number;
  reload: number;
  /** Seconds between two shots: with a tap for each, and while the trigger is held. */
  tapped: number;
  held: number;

  /** What one bullet takes, of the 100 that a player will have. A shotgun shoots several at once. */
  damage: number;
  pellets: number;
  /** Full power up to `full` meters. From there it goes down to the share `least` at `far`, and stays there up to `reach`. */
  full: number;
  far: number;
  least: number;
  reach: number;

  /** Each shot lifts the view by `up` and moves it `aside`, and `stays` is left of that afterwards (radians). */
  kick: { up: number; aside: number; stays: number };
  /** How far shots may be off the middle of the crosshair (radians): standing, running, more with each shot, and at most. Aiming leaves this share of it. */
  stray: { still: number; running: number; each: number; most: number; aiming: number };

  /** Held in one hand on the move, or always in both. */
  hands: 1 | 2;
  /** How quickly it comes up (1/s), and how fast the player walks with it up, against the pistol. */
  raises: number;
  pace: number;
  /** How wide the camera sees while aiming, against the pistol. Less is closer. */
  zoom: number;
  /** Aiming looks through the scope on it, instead of over the shoulder. */
  scope?: true;
  /** What has to be done by hand between two shots. All others do it by themselves. */
  works?: 'pump' | 'bolt';
  /** How large the flash is, against the pistol's. */
  flash: number;
  /** Passersby do not hear it. */
  quiet?: true;
}

/**
 * Everything the player can own, cheapest first, which is the order the Armory shows it in. The prices go by about $150 a minute of Midnight
 * Rides in the Camry: 2 minutes for the pistol, an hour for a rifle, and four for the best there is. What each looks like is a file in
 * public/models/guns, and where hands go on it is in gunFits.json. scripts/models/guns.py makes both.
 */
export const GUNS: readonly GunInfo[] = [
  {
    id: 'pistol', name: 'Pistol', kind: 'pistol', price: 250, from: 'Jason', note: 'A little of everything',
    rounds: 12, reload: 1.35, tapped: 0.15, held: 0.24,
    damage: 34, pellets: 1, full: 22, far: 60, least: 0.5, reach: 140,
    kick: { up: 0.019, aside: 0.006, stays: 0.0025 },
    stray: { still: 0.0035, running: 0.021, each: 0.0065, most: 0.03, aiming: 0.35 },
    hands: 1, raises: 24, pace: 1, zoom: 1, flash: 1,
  },
  {
    id: 'heavy', name: 'Heavy pistol', kind: 'pistol', price: 1500, note: 'Fewer rounds that hit harder',
    rounds: 8, reload: 1.4, tapped: 0.17, held: 0.27,
    damage: 45, pellets: 1, full: 26, far: 64, least: 0.55, reach: 140,
    kick: { up: 0.027, aside: 0.008, stays: 0.0035 },
    stray: { still: 0.0032, running: 0.022, each: 0.008, most: 0.034, aiming: 0.33 },
    hands: 1, raises: 22, pace: 1, zoom: 0.97, flash: 1.1,
  },
  {
    id: 'smg', name: 'SMG', kind: 'smg', price: 3000, note: 'Close up and on the run',
    rounds: 30, reload: 1.9, tapped: 0.075, held: 0.075,
    damage: 22, pellets: 1, full: 14, far: 42, least: 0.4, reach: 120,
    kick: { up: 0.0075, aside: 0.0045, stays: 0.0011 },
    stray: { still: 0.007, running: 0.017, each: 0.0036, most: 0.026, aiming: 0.5 },
    hands: 2, raises: 21, pace: 1, zoom: 1, flash: 0.9,
  },
  {
    id: 'magnum', name: 'Magnum', kind: 'pistol', price: 4500, note: 'One is enough, if it hits',
    rounds: 7, reload: 1.7, tapped: 0.32, held: 0.38,
    damage: 66, pellets: 1, full: 26, far: 70, least: 0.55, reach: 150,
    kick: { up: 0.052, aside: 0.014, stays: 0.007 },
    stray: { still: 0.004, running: 0.03, each: 0.016, most: 0.044, aiming: 0.3 },
    hands: 1, raises: 17, pace: 0.97, zoom: 0.93, flash: 1.6,
  },
  {
    id: 'shotgun', name: 'Shotgun', kind: 'shotgun', price: 6000, note: 'Nobody wants to be near it',
    rounds: 6, reload: 2.5, tapped: 0.82, held: 0.82, works: 'pump',
    damage: 16, pellets: 8, full: 8, far: 26, least: 0.3, reach: 70,
    kick: { up: 0.06, aside: 0.012, stays: 0.006 },
    stray: { still: 0.045, running: 0.058, each: 0.01, most: 0.07, aiming: 0.75 },
    hands: 2, raises: 16, pace: 0.94, zoom: 0.96, flash: 1.7,
  },
  {
    id: 'assault', name: 'Assault rifle', kind: 'rifle', price: 9000, note: 'Loud, strong and hard to hold',
    rounds: 30, reload: 2.2, tapped: 0.11, held: 0.11,
    damage: 36, pellets: 1, full: 42, far: 100, least: 0.6, reach: 180,
    kick: { up: 0.017, aside: 0.0078, stays: 0.0031 },
    stray: { still: 0.0068, running: 0.034, each: 0.0056, most: 0.04, aiming: 0.3 },
    hands: 2, raises: 15, pace: 0.92, zoom: 0.8, flash: 1.3,
  },
  {
    id: 'hunter', name: 'Hunting rifle', kind: 'sniper', price: 12000, note: 'Take your time and shoot once',
    rounds: 5, reload: 2.6, tapped: 1.25, held: 1.25, works: 'bolt', scope: true,
    damage: 80, pellets: 1, full: 110, far: 200, least: 0.8, reach: 260,
    kick: { up: 0.05, aside: 0.008, stays: 0.006 },
    stray: { still: 0.018, running: 0.055, each: 0.02, most: 0.06, aiming: 0.03 },
    hands: 2, raises: 11, pace: 0.86, zoom: 0.33, flash: 1.4,
  },
  {
    id: 'rifle', name: 'Carbine', kind: 'rifle', price: 15000, note: 'Fast, and it goes where you look',
    rounds: 30, reload: 2, tapped: 0.085, held: 0.085,
    damage: 31, pellets: 1, full: 55, far: 120, least: 0.7, reach: 200,
    kick: { up: 0.0105, aside: 0.0045, stays: 0.0018 },
    stray: { still: 0.005, running: 0.028, each: 0.0036, most: 0.03, aiming: 0.2 },
    hands: 2, raises: 17, pace: 0.94, zoom: 0.76, flash: 1.2,
  },
  {
    id: 'battle', name: 'Battle rifle', kind: 'rifle', price: 20000, note: 'For across the parking lot',
    rounds: 20, reload: 2.2, tapped: 0.125, held: 0.125,
    damage: 47, pellets: 1, full: 80, far: 150, least: 0.75, reach: 230,
    kick: { up: 0.0185, aside: 0.0062, stays: 0.0032 },
    stray: { still: 0.0052, running: 0.036, each: 0.0056, most: 0.038, aiming: 0.16 },
    hands: 2, raises: 14, pace: 0.89, zoom: 0.68, flash: 1.3,
  },
  {
    id: 'silent', name: 'Silent rifle', kind: 'sniper', price: 26000, note: 'Nobody hears where it comes from',
    rounds: 10, reload: 2.2, tapped: 0.16, held: 0.2, scope: true, quiet: true,
    damage: 48, pellets: 1, full: 60, far: 140, least: 0.6, reach: 220,
    kick: { up: 0.013, aside: 0.005, stays: 0.0024 },
    stray: { still: 0.012, running: 0.04, each: 0.007, most: 0.045, aiming: 0.06 },
    hands: 2, raises: 14, pace: 0.9, zoom: 0.4, flash: 0,
  },
  {
    id: 'sniper', name: 'Sniper rifle', kind: 'sniper', price: 40000, note: 'From one end of the beach to the other',
    rounds: 5, reload: 3, tapped: 1.4, held: 1.4, works: 'bolt', scope: true,
    damage: 95, pellets: 1, full: 220, far: 320, least: 0.9, reach: 340,
    kick: { up: 0.062, aside: 0.009, stays: 0.008 },
    stray: { still: 0.022, running: 0.065, each: 0.024, most: 0.07, aiming: 0.012 },
    hands: 2, raises: 9, pace: 0.8, zoom: 0.2, flash: 1.8,
  },
]; // prettier-ignore

/** The keys 1 to 5 each stand for one kind, and go through what the player has of it. */
export const KINDS: readonly GunInfo['kind'][] = ['pistol', 'smg', 'shotgun', 'rifle', 'sniper'];
export const keyOf = (gun: GunInfo): number => KINDS.indexOf(gun.kind) + 1;

/**
 * The gun a press of a key takes out, or null to put away what is out: the next one of its kind that the player has. One they do not have
 * is given back too, so that they can be told.
 */
export function pressed(key: number, guns: readonly GunId[], inHand: GunId | null): GunInfo | null {
  const all = GUNS.filter((g) => keyOf(g) === key);
  const mine = all.filter((g) => guns.includes(g.id));
  if (mine.length === 0) return all[0];
  const at = mine.findIndex((g) => g.id === inHand);
  return at >= 0 && mine.length === 1 ? null : mine[(at + 1) % mine.length];
}

const BY_ID = new Map<string, GunInfo>(GUNS.map((g) => [g.id, g]));

export const gunInfo = (id: string): GunInfo | undefined => BY_ID.get(id);

/** What one bullet takes after so many meters. */
export function damageAt({ damage, full, far, least }: GunInfo, meters: number): number {
  const gone = Math.min(1, Math.max(0, (meters - full) / (far - full)));
  return damage * (1 - gone * (1 - least));
}
