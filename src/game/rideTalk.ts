import type { TimeOfDay } from './cityBuilder';
import type { WeatherMode } from './weather';
import { GOODBYE, HELLO, ON_THE_WAY, type Lines } from '../data/rideStories';
import { vehicleInfo } from '../data/vehicles';
import type { RideRequest } from './rideRequests';

/** The time and weather, which people like to talk about. */
export interface Outside {
  time: TimeOfDay;
  weather: WeatherMode;
}

/** How a ride went, for the goodbye. */
export type RideMood = 'great' | 'fine' | 'rough' | 'late' | 'autopilot';

/** Topics with how much they matter: the more a line has to do with this very ride, the better. */
type Topics = readonly (readonly [topic: string, weight: number])[];

/** Lines do not come back until this many others have been said. */
const REMEMBERED = 70;

/** Picks what passengers say, without repeating itself. */
export class RideTalk {
  private readonly said: string[] = [];

  constructor(private readonly random: () => number = Math.random) {}

  public hello(ride: RideRequest, vehicle: string, { time, weather }: Outside): string {
    const last = ride.to[ride.to.length - 1];
    const v = vehicleInfo(vehicle);
    const topics: Topics = [
      ['any', 3],
      [`from ${ride.from.name}`, 5],
      [`from ${ride.from.kind}`, 4],
      [`to ${last.name}`, 3],
      [`to ${last.kind}`, 2],
      [time, 2],
      [weather, 5],
      [v?.name ?? '', 4],
      [v?.kind ?? '', 5],
      [ride.party.length > 1 ? 'group' : '', 5],
    ];
    return this.pick(HELLO, topics, true)!;
  }

  /** Something to say about what is going on, or null when there is nothing for it. */
  public remark(...topics: string[]): string | null {
    return this.pick(ON_THE_WAY, topics.map((t) => [t, 1] as const));
  }

  public goodbye(ride: RideRequest, mood: RideMood, { time }: Outside): string {
    const good = mood === 'great' || mood === 'fine';
    const topics: Topics = [
      [mood, 6],
      [good ? `to ${ride.to[ride.to.length - 1].kind}` : '', 2],
      [good && time === 'night' ? time : '', 1],
      [good && ride.party.length > 1 ? 'group' : '', 3],
    ];
    return this.pick(GOODBYE, topics, true)!;
  }

  /** A line that has not been heard lately. If there is none, null, or with `must` the one heard longest ago. */
  private pick(lines: Lines, topics: Topics, must = false): string | null {
    const known = topics.filter(([t]) => Object.hasOwn(lines, t));
    const fresh = known.map(([t, weight]) => ({ weight, left: lines[t].filter((l) => !this.said.includes(l)) })).filter((t) => t.left.length > 0);
    let roll = this.random() * fresh.reduce((n, t) => n + t.weight, 0);
    const { left } = fresh.find((t) => (roll -= t.weight) < 0) ?? { left: [] };
    const line = left[Math.floor(this.random() * left.length)] ?? (must ? this.said.find((l) => known.some(([t]) => lines[t].includes(l))) : null);
    if (!line) return null;
    this.said.push(line);
    if (this.said.length > REMEMBERED) this.said.shift();
    return line;
  }
}
