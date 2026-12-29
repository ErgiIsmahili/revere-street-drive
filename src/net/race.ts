import type { PartMessage, PlayerId } from './protocol';
import type { RoomPart, RoomPartMaker, RoomServices } from './referee';

/** What everybody has to know about a course to race on it. The course itself is on every device (src/data/raceCourses.ts). */
export interface RaceSetup {
  /** Its id. */
  course: string;
  /** Gates to drive through until the finish, in all laps together. */
  gates: number;
  /** All laps together (m). */
  length: number;
}

export interface Racer {
  id: PlayerId;
  /** Gates they are through. */
  gates: number;
  /** When they went through the last one, on the room's clock (s). */
  at: number;
  /** They have given up, or have left. */
  out: boolean;
}

/** A race as everyone in the room knows it. */
export interface RaceNews extends RaceSetup {
  id: string;
  /** Who called it. */
  by: PlayerId;
  /** 'call': others can still come along. 'race': from the moment everybody is put on the grid. 'over': there are results. */
  stage: 'call' | 'race' | 'over';
  /** While it is called, in the order they came. Then in that of the grid, the best place first. */
  racers: Racer[];
  /** When the call ends; when it starts; and once it is on, when whoever is not there yet does not count any more. */
  until: number;
  start: number | null;
}

/** What the players' games say. */
export type ToRace =
  /** Shall we race? */
  | ({ type: 'call' } & RaceSetup)
  | { type: 'in'; race: string }
  /** Not this time, or not any more. Gives up a race that is on. */
  | { type: 'out'; race: string }
  /** Whoever called it does not want to wait any longer. */
  | { type: 'go'; race: string }
  /** Through another gate, at this time on the room's clock. The last one is the finish. */
  | { type: 'gate'; race: string; gates: number; at: number };

/** What the room says. Null when there is no race. */
export type FromRace = { type: 'news'; race: RaceNews | null } | { type: 'no'; why: 'busy' | 'odd' };

/** How long others have to come along (s). */
export const CALL = 25;
/** From the end of the call to the start: getting everybody to the grid, and the countdown (s). */
export const GRID = 8;
/** After the first one is there, how long the others still have (s). */
export const LATE = 60;
/** Results are kept for this long, for whoever had no connection when they came (s). */
const SHOWN = 30;
/** Nobody is faster than this on average: it is as fast as a tuned car goes, 250 mph (m/s). */
const FASTEST = 112;
/** Nobody needs longer than at this speed (m/s), and this much on top (s). */
const SLOWEST = 5;
const SLACK = 90;
/** How far a time may be from when it arrives: a little early, as clocks differ, and late after a dead spot (s). */
const EARLY = 1;
const DELAYED = 40;

const inRange = (n: unknown, least: number, most: number): n is number => typeof n === 'number' && n >= least && n <= most;

/** Whoever is in front comes first: by the time at the finish, then by gates and when they were there. Who gave up is last. */
export function standings({ racers, gates }: Pick<RaceNews, 'racers' | 'gates'>): Racer[] {
  const done = (r: Racer) => r.gates >= gates;
  return [...racers].sort((a, b) => Number(done(b)) - Number(done(a)) || (done(a) ? 0 : Number(a.out) - Number(b.out)) || b.gates - a.gates || a.at - b.at);
}

/**
 * The one who starts the races and says who won. There is one race at a time in a room. Runs in the room, and on the player's own device for
 * a race against the clock. Every game measures its own times, since only it knows to the hundredth when its car was there, and this makes
 * sure they are possible.
 */
export const raceDirector: RoomPartMaker = (room: RoomServices): RoomPart => {
  let race: RaceNews | null = null;
  /** Who has said no to the call. */
  let passed = new Set<PlayerId>();

  const tell = (to?: PlayerId): void => {
    const news = { part: 'race', type: 'news', race } satisfies PartMessage;
    if (to === undefined) room.sendAll(news);
    else room.send(to, news);
  };
  const refuse = (to: PlayerId, why: 'busy' | 'odd'): void => room.send(to, { part: 'race', type: 'no', why });

  const racing = (r: Racer): boolean => !r.out && r.gates < race!.gates;

  const start = (): void => {
    const { racers } = race!;
    // Whoever called it has no better place for that
    for (let i = racers.length - 1; i > 0; i--) {
      const k = Math.floor(Math.random() * (i + 1));
      [racers[i], racers[k]] = [racers[k], racers[i]];
    }
    const at = room.now() + GRID;
    Object.assign(race!, { stage: 'race', start: at, until: at + race!.length / SLOWEST + SLACK });
    for (const r of racers) r.at = at;
    tell();
  };

  const settle = (): void => {
    if (race!.stage !== 'race') return;
    if (race!.racers.some(racing) && room.now() < race!.until) return;
    for (const r of race!.racers) r.out ||= racing(r);
    race!.stage = 'over';
    race!.until = room.now() + SHOWN;
  };

  /** Somebody does not come along, or not any further. */
  const drop = (id: PlayerId): void => {
    if (!race || race.stage === 'over') return;
    const racer = race.racers.find((r) => r.id === id);
    if (race.stage === 'race') {
      if (!racer || !racing(racer)) return;
      racer.out = true;
      settle();
    } else {
      race.racers = race.racers.filter((r) => r !== racer);
      if (!race.racers.length) race = null;
      else if (race.by === id) race.by = race.racers[0].id;
      else if (!racer) return;
    }
    tell();
  };

  /** Nobody is left who could still say yes. */
  const everybodyKnows = (): boolean => [...room.players().keys()].every((id) => passed.has(id) || race!.racers.some((r) => r.id === id));

  const call = (from: PlayerId, { course, gates, length }: RaceSetup): void => {
    if (race && race.stage !== 'over') return refuse(from, 'busy');
    if (typeof course !== 'string' || !/^[a-z0-9-]{1,24}$/.test(course) || !Number.isInteger(gates) || !inRange(gates, 1, 200) || !inRange(length, 200, 30_000)) return refuse(from, 'odd');
    const now = room.now();
    passed = new Set();
    race = {
      ...{ id: `${Math.floor(now * 1000).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, course, gates, length, by: from, stage: 'call' },
      ...{ racers: [{ id: from, gates: 0, at: 0, out: false }], until: now + CALL, start: null },
    };
    tell();
  };

  const gate = (from: PlayerId, n: number, at: number): void => {
    const racer = race!.racers.find((r) => r.id === from);
    if (race!.stage !== 'race' || !racer || !racing(racer) || n !== racer.gates + 1) return;
    const now = room.now();
    const each = race!.length / race!.gates;
    if (!inRange(at, now - DELAYED, now + EARLY) || at < racer.at || at - race!.start! < (n * each) / FASTEST - 3) return;
    Object.assign(racer, { gates: n, at });
    if (n === race!.gates) {
      race!.until = Math.min(race!.until, now + LATE);
      settle();
    }
    tell();
  };

  return {
    part: 'race',
    joined: (id) => race && tell(id),
    left: drop,
    hear: (from, msg) => {
      const said = msg as unknown as ToRace;
      if (said.type === 'call') return call(from, said);
      if (!race || said.race !== race.id) return;
      switch (said.type) {
        case 'in':
          if (race.stage !== 'call' || race.racers.some((r) => r.id === from)) return;
          race.racers.push({ id: from, gates: 0, at: 0, out: false });
          passed.delete(from);
          tell();
          break;
        case 'out':
          if (race.stage === 'call') passed.add(from);
          drop(from);
          break;
        case 'go':
          if (race.stage === 'call' && race.by === from) start();
          return;
        case 'gate':
          return gate(from, said.gates, said.at);
      }
      // No need to wait for anybody else. Whoever called it alone may still hope for somebody to change their mind
      if (race?.stage === 'call' && race.racers.length > 1 && everybodyKnows()) start();
    },
    tick: () => {
      if (!race) return;
      if (race.stage === 'race') {
        settle();
        if ((race.stage as string) === 'over') tell();
      } else if (room.now() < race.until) return;
      else if (race.stage === 'call') start();
      else {
        race = null;
        tell();
      }
    },
    busy: () => race !== null,
    save: () => race && { race, passed: [...passed] },
    restore: (saved) => {
      const kept = saved as { race: RaceNews; passed: PlayerId[] } | null;
      if (!kept) return;
      race = kept.race;
      passed = new Set(kept.passed);
    },
  };
};
