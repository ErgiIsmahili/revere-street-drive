import type { TennisStyleName } from '../data/tennisStyles';
import type { LookChoice, PlayerId } from '../net/protocol';
import type { RiggedHumanActor } from './humanCharacter';

export type Sport = 'basketball' | 'tennis';

/**
 * How somebody made up plays basketball, next to how good they are. The numbers for one side of their game say how much
 * better or worse than the rest it is, on the scale of `level`.
 */
export interface PlayStyle {
  defense?: number;
  /** Getting to the rim and scoring there. */
  drives?: number;
  midrange?: number;
  threes?: number;
  /** Crossovers, step-backs and fakes. */
  handles?: number;
  /** The share of their spots that are behind the arc. Left out, they go anywhere. */
  outside?: number;
  /** How often they shoot from a spot as soon as they are there, unless somebody is all over them. */
  trigger?: number;
  /** A defender in the way does not stop them. */
  strong?: boolean;
}

/** Somebody the bot plays. */
export interface MadeUp {
  name: string;
  look: LookChoice;
  /** How good they are: 0 for a first game, 1 at the most, and below 0 they go easy. Left out, the player's record says. */
  level?: number;
  style?: PlayStyle;
  /** Meters, for those who are not as tall as people who look like them. */
  height?: number;
}

/** One game at a court, as both engines get it. */
export interface MatchSetup {
  /** The same on both devices. */
  id: string;
  sport: Sport;
  /** Which court, by its place in world.basketballCourts or world.tennisCourts. */
  court: number;
  /** 0 has the ball or serves first. In tennis, 0 plays on the court's -X side. */
  side: 0 | 1;
  /** Points to win: 11 for basketball, a tiebreak to 7 (by 2) for tennis. */
  target: number;
  /** Points side 0 and side 1 already have, when a game goes on after somebody had to load the page again. */
  score?: readonly [number, number];
  opponent: MadeUp & {
    /** Null for the bot. */
    id: PlayerId | null;
    /** How the bot plays tennis, see src/data/tennisStyles.ts. Left out, it is somebody else every match. */
    tennis?: TennisStyleName;
  };
  /** Basketball two on two, against the bot only: who plays with the player, and who with the opponent. */
  team?: { mate: MadeUp; partner: MadeUp };
}

/** Straight to the other player's engine. Arrives once and in order. */
export interface MatchLink {
  send(event: MatchEvent): void;
  /** `age` is about how many seconds ago it was sent. */
  on(hear: (event: MatchEvent, age: number) => void): () => void;
  /** Where the opponent is drawn, a moment behind where they are. */
  opponent(): { x: number; y: number; z: number; heading: number; jump: number; speed: number } | null;
  /** How big that moment is, in seconds. What they do with the ball is shown that much later, so that it fits their body. */
  behind(): number;
  /** Their body, whose hands hold the ball. */
  opponentActor(): RiggedHumanActor | null;
}

/** Whatever the engine needs to tell its twin. `type` says which. */
export interface MatchEvent {
  type: string;
  [field: string]: unknown;
}

export interface MatchCallbacks {
  score(mine: number, theirs: number): void;
  over(won: boolean): void;
}

/** What the basketball and tennis engines can do for the park. */
export interface SportEngine {
  /** The game being played, or null while just practicing. */
  readonly match: MatchSetup | null;
  /** Puts both players in place and starts. `link` is null against the bot. */
  startMatch(setup: MatchSetup, link: MatchLink | null, tell: MatchCallbacks): void;
  /** Stops without a winner: someone left, or lost their connection. */
  endMatch(): void;
}
