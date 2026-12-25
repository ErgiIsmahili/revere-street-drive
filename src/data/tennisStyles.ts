/**
 * How the players at the tennis courts like to win their points, and what beats each of them. The bot in
 * tennisBot.ts plays by these, and the player is told before the first serve.
 */
export interface TennisStyle {
  /** What they are like, and what to do about it. */
  says: string;
  beat: string;
  /** Times the usual: how fast they run, how hard they hit, and how often they miss. */
  runs: number;
  hits: number;
  misses: number;
  /** How often they go for the open court, and how often they come to the net behind a good shot (0..1). */
  attacks: number;
  nets: number;
  /** How often they slice, and how often they drop it short on somebody far back (0..1). */
  slices: number;
  drops: number;
  /** The side they would rather not hit from. */
  weak: 'forehand' | 'backhand';
}

export const TENNIS_STYLES = {
  steady: {
    says: 'plays it safe',
    beat: 'Pull them wide, then hit the other side',
    runs: 1, hits: 1, misses: 1, attacks: 0.5, nets: 0.1, slices: 0.16, drops: 0.04, weak: 'backhand',
  },
  hitter: {
    says: 'hits hard but hates running',
    beat: 'Keep them moving',
    runs: 0.9, hits: 1.1, misses: 1.25, attacks: 0.85, nets: 0.15, slices: 0.06, drops: 0.02, weak: 'backhand',
  },
  wall: {
    says: 'gets everything back',
    beat: 'Drop it short, or finish at the net',
    runs: 1.06, hits: 0.88, misses: 0.7, attacks: 0.3, nets: 0, slices: 0.2, drops: 0.02, weak: 'backhand',
  },
  rusher: {
    says: 'loves the net',
    beat: 'Lob them, or pass them down the line',
    runs: 1, hits: 1, misses: 1.05, attacks: 0.65, nets: 0.75, slices: 0.2, drops: 0.05, weak: 'backhand',
  },
  crafty: {
    says: 'likes slices and drop shots',
    beat: 'Step in on the short ones',
    runs: 1, hits: 0.94, misses: 0.9, attacks: 0.5, nets: 0.2, slices: 0.42, drops: 0.3, weak: 'forehand',
  },
} as const satisfies Record<string, TennisStyle>;

export type TennisStyleName = keyof typeof TENNIS_STYLES;

/** Who comes after whom, so that no two matches in a row are won the same way. */
const ORDER: readonly TennisStyleName[] = ['steady', 'hitter', 'rusher', 'wall', 'crafty'];

/** What the next opponent is like, for somebody who has played this many matches. */
export const styleFor = (played: number): TennisStyleName => ORDER[played % ORDER.length];
