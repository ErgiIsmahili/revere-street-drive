import { REVERE_CITY, getCoastXAtZ, getEffectiveRoadWidth, snapToNearestRoad } from '../data/revereCity';
import { isWater } from '../data/water';
import { CAR_BODIES } from './carModels';
import { CityPlaces, PassingCars, type Place, listen } from './cityPlaces';
import type { Ground } from './cityVoice';
import type { Feature, GameContext } from './context';
import { isPhoneMode } from './phoneMode';
import { mappedTrees } from './revereTrees';
import { season } from './season';
import { hourInRevere, lookNow } from './sunOverRevere';

/** Seconds between looking around, and between telling where the cars are. */
const LOOK = 0.5;
const CARS = 1 / 15;
/** People further away than this are not heard (m). */
const TALK = 26;
/** How far away the brakes of a bus or a truck are heard (m). */
const BRAKES = 60;
/** Half of the widest street with its sidewalks (m). */
const CURB = 3.2;
/** When a church strikes the hour. Nobody wants to hear it at night. */
const STRIKES = { from: 8, to: 21 };

/** The sounds of the city around the player: works out what there is to hear, for cityVoice.ts to play. */
export function mountCityAround(ctx: GameContext): Feature {
  const { audio, car, player, tennis, traffic, npcs, world, camera, others, sky } = ctx;
  const passing = new PassingCars(isPhoneMode() ? 2 : 4);
  /** Made when the sound is switched on for the first time. */
  let places: CityPlaces | null = null;
  let place: Place | null = null;
  let sinceLook = LOOK;
  let sinceCars = 0;
  /** Meters walked since the last step. */
  let walked = 0;
  let struck = -1;
  const rolling = new WeakSet<object>();

  /** What the clock in the game shows, near enough for birds and crickets. */
  const hourNow = (): number => sky.hour ?? (sky.time === lookNow() ? hourInRevere() : sky.time === 'day' ? 13 : sky.time === 'golden' ? 18.5 : 23);

  const people = (x: number, z: number): number => {
    let sum = 0;
    for (const { renderX, renderZ } of npcs.people) {
      const [dx, dz] = [renderX - x, renderZ - z];
      if (Math.abs(dx) < TALK && Math.abs(dz) < TALK) sum += Math.max(0, 1 - Math.hypot(dx, dz) / TALK);
    }
    return sum / 4;
  };

  const underfoot = (x: number, z: number): Ground => {
    if (places!.onSand(x, z)) return 'sand';
    if (!world.isGrassAt(x, z)) return 'hard';
    // The map of lawns is too coarse to know a sidewalk
    const { distSq, roadName } = snapToNearestRoad(x, z);
    const road = REVERE_CITY.roads.find((r) => r.n === roadName);
    const half = (road ? getEffectiveRoadWidth(road) / 2 : 5) + CURB;
    return distSq < half * half ? 'hard' : 'grass';
  };

  /** Where something is, from the left to the right of the picture. */
  const panOf = (dx: number, dz: number): number => {
    const { elements } = camera.matrixWorld;
    return (dx * elements[0] + dz * elements[2]) / (Math.hypot(dx, dz) + 3);
  };

  const update = (dt: number): void => {
    if (!audio.isEnabled()) return;
    places ??= new CityPlaces(REVERE_CITY, mappedTrees(), getCoastXAtZ, isWater);
    const { x, y, z, on } = ctx.focus();
    const playing = Boolean(player.activeCourt || tennis.activeCourt);
    const { aboard } = others.along;
    const shut = ctx.input.held || on === 'train' || (on === 'car' && !car.isTwoWheeler()) || (on === 'passenger' && aboard !== null && !CAR_BODIES[aboard.car].isTwoWheeler);

    if ((sinceLook += dt) >= LOOK) {
      sinceLook = 0;
      place = places.at(x, z);
      audio.say({ around: listen(place, { hour: hourNow(), season: season(), weather: sky.weather, people: people(x, z), shut, playing }) });

      // The hour is the same for everybody in a room, since it is the real one
      const now = new Date();
      const hour = Math.floor(hourInRevere(now));
      if (now.getMinutes() === 0 && now.getSeconds() < 20 && struck !== hour) {
        struck = hour;
        const church = places.church(x, z);
        if (church && hour >= STRIKES.from && hour <= STRIKES.to) audio.say({ bells: hour % 12 || 12, near: church.near, pan: panOf(church.x - x, church.z - z) });
      }
    }

    if ((sinceCars += dt) >= CARS) {
      const { elements } = camera.matrixWorld;
      audio.say({ cars: [...passing.update(sinceCars, x, y, z, elements[0], elements[2], sky.weather === 'rain', playing ? 0.5 : 1, traffic.cars, others.cars)] });
      sinceCars = 0;
      for (const c of traffic.cars) {
        if (!c.big) continue;
        if (c.currentSpeed > 2) rolling.add(c);
        else if (c.currentSpeed < 0.2 && rolling.delete(c)) {
          const far = Math.hypot(c.x - x, c.z - z);
          if (far < BRAKES) audio.say({ air: (1 - far / BRAKES) ** 1.5, pan: panOf(c.x - x, c.z - z) });
        }
      }
    }

    if (on !== 'foot' || playing || player.speed < 0.4) return;
    // Longer steps the faster somebody goes
    if ((walked += player.speed * dt) < 0.56 + 0.13 * player.speed) return;
    walked = 0;
    audio.say({ step: underfoot(x, z), hard: Math.min(1, player.speed / 6) });
  };

  return { update };
}
