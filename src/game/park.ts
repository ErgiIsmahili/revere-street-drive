import type { Feature, GameContext } from './context';

/** Challenges at the basketball and tennis courts: call next, bet, winner stays on. */
export function mountPark(_ctx: GameContext): Feature {
  return { update: () => {} };
}
