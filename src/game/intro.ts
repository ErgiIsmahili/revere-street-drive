import type { GameContext } from './context';

export interface Intro {
  /** Shown over the game once it has loaded: a new player makes a character, others carry on. Settles when they play. */
  welcome(): Promise<void>;
}

export function mountIntro(_ctx: GameContext): Intro {
  return { welcome: () => Promise.resolve() };
}
