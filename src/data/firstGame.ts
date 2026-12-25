/**
 * The first game, which shows new players around (src/game/tutorial.ts): Jason at the Hill Park courts taunts them
 * until it comes to a game, one on one. He is made up.
 */
export const FIRST_GAME = {
  /** The basketball court, by its id in parksAndCourts.ts, and where the GPS goes: the curb next to it. */
  court: 'hill-park-east',
  stop: { name: 'Hill Park', x: -1685, z: 803 },
  name: 'Jason',
  /** The second one is for players who look like the first. */
  looks: [{ person: 'ped_m5' }, { person: 'ped_m5', shirt: '#2b4a78' }],
  /** Points to win. */
  target: 5,
  /** How good he is at first, and how much easier it gets with every game he wins. */
  level: -0.1,
  easier: 0.25,
  /** A message, out of nowhere. It is why the player drives to Hill Park at all. */
  taunt: 'Nice ride. Can you play, or do you just park?',
  /** On the way there, with this many meters to go. */
  text: { left: 1300, says: 'You coming, or did you stop for a roast beef?' },
  /** Face to face, one after the other. */
  hello: ['You really came. Bold.', "One on one, right now. I'll try not to embarrass you."],
  /** After he has won, one after the other. */
  won: ['Too easy. I was texting the whole time.', 'Closer. I almost had to run.', 'My knee is acting up. Go now, while it hurts.', "I skipped lunch. You didn't hear that from me."],
  lost: 'All right. You can park here.',
} as const;
