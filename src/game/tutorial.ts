import type { Feature, GameContext } from './context';
import type { MidnightRide } from './midnightRide';

/** A first ride that shows new players around and earns them their first money. Can be skipped. */
export function mountTutorial(_ctx: GameContext, _rides: MidnightRide): Feature {
  return { update: () => {} };
}
