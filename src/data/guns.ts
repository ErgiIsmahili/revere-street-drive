export type GunId = 'pistol' | 'smg' | 'shotgun' | 'rifle';

/** One thing the Armory sells, and how it handles. All of them are made up, of no brand. */
export interface GunInfo {
  id: GunId;
  name: string;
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
}

/**
 * Everything the player can own, in the order the Armory shows it, which is also that of the keys 1 to 4. The prices go by about
 * $150 a minute of Midnight Rides in the Camry: 2 minutes, 20, 40, and an hour and 40 minutes.
 */
export const GUNS: readonly GunInfo[] = [
  {
    id: 'pistol', name: 'Pistol', price: 250, from: 'Jason', note: 'A little of everything',
    rounds: 12, reload: 1.35, tapped: 0.15, held: 0.24,
    damage: 34, pellets: 1, full: 22, far: 60, least: 0.5, reach: 140,
    kick: { up: 0.019, aside: 0.006, stays: 0.0025 },
    stray: { still: 0.0035, running: 0.021, each: 0.0065, most: 0.03, aiming: 0.35 },
    hands: 1, raises: 24, pace: 1, zoom: 1,
  },
  {
    id: 'smg', name: 'SMG', price: 3000, note: 'Close up and on the run',
    rounds: 30, reload: 1.9, tapped: 0.075, held: 0.075,
    damage: 22, pellets: 1, full: 14, far: 42, least: 0.4, reach: 120,
    kick: { up: 0.0075, aside: 0.0045, stays: 0.0011 },
    stray: { still: 0.007, running: 0.017, each: 0.0036, most: 0.026, aiming: 0.5 },
    hands: 2, raises: 21, pace: 1, zoom: 1,
  },
  {
    id: 'shotgun', name: 'Shotgun', price: 6000, note: 'Nobody wants to be near it',
    rounds: 6, reload: 2.5, tapped: 0.82, held: 0.82,
    damage: 16, pellets: 8, full: 8, far: 26, least: 0.2, reach: 60,
    kick: { up: 0.06, aside: 0.012, stays: 0.006 },
    stray: { still: 0.045, running: 0.058, each: 0.01, most: 0.07, aiming: 0.75 },
    hands: 2, raises: 16, pace: 0.94, zoom: 0.96,
  },
  {
    id: 'rifle', name: 'Rifle', price: 15000, note: 'For across the parking lot',
    rounds: 30, reload: 2.1, tapped: 0.155, held: 0.155,
    damage: 35, pellets: 1, full: 60, far: 120, least: 0.7, reach: 200,
    kick: { up: 0.015, aside: 0.0055, stays: 0.0026 },
    stray: { still: 0.005, running: 0.032, each: 0.0048, most: 0.034, aiming: 0.18 },
    hands: 2, raises: 15, pace: 0.9, zoom: 0.68,
  },
]; // prettier-ignore

const BY_ID = new Map<string, GunInfo>(GUNS.map((g) => [g.id, g]));

export const gunInfo = (id: string): GunInfo | undefined => BY_ID.get(id);

/** What one bullet takes after so many meters. */
export function damageAt({ damage, full, far, least }: GunInfo, meters: number): number {
  const gone = Math.min(1, Math.max(0, (meters - full) / (far - full)));
  return damage * (1 - gone * (1 - least));
}
