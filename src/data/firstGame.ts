/**
 * The first game, which shows new players around (src/game/tutorial.ts): a local at the Hill Park courts wants to
 * play them. He is made up.
 */
export const FIRST_GAME = {
  /** The basketball court, by its id in parksAndCourts.ts, and where the GPS goes: the curb next to it. */
  court: 'hill-park-east',
  stop: { name: 'Hill Park', x: -1685, z: 803 },
  /** Whoever of them does not look like the player. */
  locals: [
    { name: 'Dom', look: { person: 'ped_m8' } },
    { name: 'Manny', look: { person: 'ped_m2' } },
  ],
  /** Points to win. */
  target: 5,
  /** How good he is at first, and how much easier it gets with every game he wins. */
  level: -0.1,
  easier: 0.25,
  hello: 'You play, or do you just park?',
  /** What he says after he has won, one after the other. */
  won: ['That rim does it to everybody. Again.', 'Closer. I almost had to run.', 'My knee is acting up. Go now, while it hurts.', 'I skipped lunch. You did not hear that from me.'],
  lost: 'All right. You can park here.',
  /** On the way there, with this many meters to go. */
  text: { left: 1300, says: 'You coming, or did you stop for a roast beef?' },
} as const;
