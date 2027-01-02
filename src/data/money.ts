/**
 * What things pay and cost, in in-game dollars. One place, so that they stay in proportion: a Midnight Ride in
 * the Camry comes to about $150 a minute, a first new vehicle takes about half an hour, and a supercar a few
 * hours. Vehicle prices are in vehicles.ts.
 */
export const MONEY = {
  /** For finishing the tutorial, and for skipping it. */
  tutorial: 1000,
  tutorialSkipped: 250,
  ride: {
    /** For getting in, then for each kilometer of the shortest way there. Times the vehicle's `fare`. */
    start: 40,
    perKm: 120,
    /** The most a happy passenger adds, as a share of the fare. Only for players who drive themselves. */
    tip: 0.3,
  },
  /** For beating the bot. Less than rides pay in the same time, so that nobody has to farm it. */
  bot: { basketball: 150, tennis: 150 },
  /**
   * For a race against others: for each one who was slower, up to so much, and something for everybody else who got there. And for a
   * medal (raceMedals.ts), once for each on every course.
   */
  race: { each: 75, most: 300, finished: 25, medals: { bronze: 250, silver: 750, gold: 1500 } },
  /** What players can put on a game against each other. The winner takes both. */
  bets: [0, 50, 100, 250, 500, 1000, 2500, 5000, 10000],
  /** Rides to finish before betting opens, so that nobody replays the tutorial for cash to lose to a friend. */
  ridesBeforeBets: 3,
  /** A new color. The vehicle's own color is free. */
  paint: 250,
  /** Revere PD Dispatch: base payout per callout tier, plus quick-bust and streak bonuses. */
  dispatch: {
    base: { speeder: 320, reckless: 480, hitrun: 550, racer: 750 },
    /** Bonus share for stopping the suspect quickly. */
    quickBonus: 0.35,
    /** Added share per consecutive bust on a shift, capped at maxStreakBonus. */
    streakStep: 0.15,
    maxStreakBonus: 0.6,
  },
} as const;
