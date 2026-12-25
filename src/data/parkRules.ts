import type { Sport } from '../game/sportMatch';

/** Points of the one who has the ball or serves first, then of the other one. */
export type Points = readonly [number, number];

/** How the games at the courts are played. The game and the room's referee both go by this. */
export const PARK_RULES: Readonly<Record<Sport, { target: number; by: number; words: string }>> = {
  basketball: { target: 11, by: 1, words: 'First to 11' },
  tennis: { target: 7, by: 2, words: 'Tiebreak to 7' },
};

/** Who has won with these points, 0 or 1, or null while the game is still on. Short games have another `target`. */
export function winnerWith(sport: Sport, [a, b]: Points, target = PARK_RULES[sport].target): 0 | 1 | null {
  const { by } = PARK_RULES[sport];
  if (Math.max(a, b) < target || Math.abs(a - b) < by) return null;
  return a > b ? 0 : 1;
}
