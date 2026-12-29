import type { GameContext } from './context';
import type { Mover } from './crowdPaths';
import type { Surroundings } from './npcs';
import type { Player, Traffic } from './streetPeople';
import { hourInRevere, lookNow } from './sunOverRevere';

/** The hour for each of the looks made by hand, when it does not look like that outside right now. */
const USUAL = { day: 13, golden: 17.5, night: 21.5 } as const;
/** Asking what time it is in Revere takes a moment, so it is not done on every frame (ms). */
const AGAIN = 10_000;

/** What the people on the street go by: the player, the clock, the weather and the cars. */
export function peopleAround(ctx: GameContext): Surroundings {
  const { car, sky, traffic } = ctx;
  const others: Mover[] = [];
  const player: Player = { x: 0, z: 0, heading: 0, speed: 0, driving: false };
  const seen: Traffic = { plan: traffic.plan, clock: 0, others };
  let real: { hour: number; look: string } | null = null;
  let asked = -Infinity;
  return {
    player: () => {
      const at = ctx.focus();
      player.x = at.x;
      player.z = at.z;
      player.heading = at.heading;
      player.driving = at.on === 'car' || at.on === 'passenger';
      player.speed = at.on === 'car' ? car.speed : 0;
      return player;
    },
    hour: () => {
      if (sky.hour !== null) return sky.hour;
      if (ctx.bench) return USUAL[sky.time];
      const now = Date.now();
      if (!real || now - asked > AGAIN) {
        asked = now;
        real = { hour: hourInRevere(), look: lookNow() };
      }
      return real.look === sky.time ? real.hour : USUAL[sky.time];
    },
    rain: () => sky.weather === 'rain',
    dark: () => (sky.time === 'night' ? 1 : sky.time === 'golden' ? 0.35 : 0),
    traffic: () => {
      seen.clock = ctx.clock();
      others.length = 0;
      // Everybody that the timetable does not know of
      if (ctx.focus().on === 'car') others.push(car);
      for (const c of traffic.cars) if (c.late) others.push({ x: c.x, z: c.z, heading: c.heading, speed: c.currentSpeed });
      for (const c of ctx.others.cars) others.push(c);
      return seen;
    },
  };
}
