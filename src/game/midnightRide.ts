import type { Feature, GameContext } from './context';

export interface MidnightRide extends Feature {
  /** Puts a particular ride on offer and accepts it, for the tutorial. Resolves when it is paid, or false if it was given up. */
  guide(ride: GuidedRide): Promise<boolean>;
  /** A passenger is waiting or aboard. */
  readonly busy: boolean;
}

/** A ride that goes the way it was written, instead of one made up on the spot. */
export interface GuidedRide {
  rider: { name: string; person: string; shirt?: string };
  from: { name: string; x: number; z: number };
  /** Stops on the way, then the last one. */
  to: { name: string; x: number; z: number; /** Said on reaching it. */ says?: string }[];
  /** Said on getting in. */
  hello: string;
  pays: number;
}

/** Midnight Ride: pick people up, drive them where they are going, and get paid. */
export function mountMidnightRide(_ctx: GameContext): MidnightRide {
  return { busy: false, guide: () => Promise.resolve(false), update: () => {} };
}
