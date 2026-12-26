import type { CourtKey } from '../net/matches';
import { COURT_STOPS, type BasketballCourtDef, type TennisCourtDef } from '../data/courts';
import type { Sport } from './sportMatch';

/** A court to play at, with the spot at its side where players call next. */
export interface ParkCourt {
  key: CourtKey;
  sport: Sport;
  /** Its place in world.basketballCourts or world.tennisCourts. */
  index: number;
  /** The park, such as "Hill Park". */
  place: string;
  /** Which of its courts, such as "East court". Empty when it has only one. */
  which: string;
  /** The middle of the spot. */
  x: number;
  z: number;
  /** Where the GPS leads: a car can stop there and somebody can walk to the spot. */
  stop: { x: number; z: number };
  /** There is no room to step back from it, away from the court. */
  tight: boolean;
  /** The court itself: its middle, the direction of its long side, and half its size (m). */
  mid: { x: number; z: number; cos: number; sin: number; halfLength: number; halfWidth: number };
}

/** The spot is a circle of this radius (m). */
export const SPOT_RADIUS = 1.3;
/** The spot is this far outside the lines, so that nobody steps on it while they play (m). */
const OUT = 4.7;
/** Up to this far outside the lines, somebody is still at the court (m). */
const AROUND = 6.5;

/**
 * Which long side of the court the spot is on, seen from its middle along +length: 1 is to the right. Picked by
 * hand from pictures: open ground, on the side people come from, clear of fences and of the court next door.
 */
interface Place {
  place: string;
  which?: string;
  side: 1 | -1;
  /** Meters from the middle of that side. */
  along?: number;
  out?: number;
  tight?: boolean;
}

const PLACES: Record<string, Place> = {
  // Between this court and the tennis courts there is only a strip of 4 m
  'hill-park-east': { place: 'Hill Park', which: 'East court', side: -1, out: 3.9, tight: true },
  'hill-park-west': { place: 'Hill Park', which: 'West court', side: 1 },
  'fredericks-park': { place: 'Fredericks Park', side: -1 },
  'harmon-park': { place: 'Harmon Park', side: 1 },
  'louis-pasteur-park': { place: 'Louis Pasteur Park', side: -1, along: 5 },
  'gibson-park': { place: 'Gibson Park', side: -1 },
  'whelan-sba-park': { place: 'Whelan School', side: 1, along: -1 },
  'garfield-community': { place: 'Garfield Ave Park', side: -1 },
  'garfield-school': { place: 'Garfield School', side: -1 },
  'central-broadway': { place: 'Central Revere Park', side: -1, along: -2 },
  'lincoln-park': { place: 'Lincoln Park', side: 1 },
  'north-revere-court': { place: 'North Revere Park', side: 1 },
  'gibson-tennis-1': { place: 'Gibson Park', which: 'Tennis 1', side: 1 },
  'gibson-tennis-2': { place: 'Gibson Park', which: 'Tennis 2', side: -1 },
  'gibson-tennis-3': { place: 'Gibson Park', which: 'Tennis 3', side: 1, out: 5.1 },
  'gibson-tennis-4': { place: 'Gibson Park', which: 'Tennis 4', side: -1, out: 5.1 },
  // Between two of the light poles, and close to the court: a bank comes up behind the one, and behind the other the ground drops to the field
  'hill-park-tennis-1': { place: 'Hill Park', which: 'North tennis', side: -1, along: 5.7, out: 3.2 },
  'hill-park-tennis-2': { place: 'Hill Park', which: 'South tennis', side: 1, along: 5.7, out: 3.2, tight: true },
  'north-revere-tennis-1': { place: 'Curtis Park', which: 'West tennis', side: 1 },
  'north-revere-tennis-2': { place: 'Curtis Park', which: 'East tennis', side: -1 },
};

type CourtDef = BasketballCourtDef | TennisCourtDef;

function parkCourt(sport: Sport, court: CourtDef, index: number): ParkCourt {
  const { place, which = '', side, along = 0, out = OUT, tight = false } = PLACES[court.id] ?? { place: court.name, side: 1 };
  const [cos, sin] = [Math.cos(court.angle), Math.sin(court.angle)];
  const across = side * (court.width / 2 + out);
  const [x, z] = [court.x + along * cos - across * sin, court.z + along * sin + across * cos];
  const [stopX, stopZ] = COURT_STOPS[court.id] ?? [x, z];
  return {
    key: `${sport}-${index}`,
    sport,
    index,
    place,
    which,
    x,
    z,
    stop: { x: stopX, z: stopZ },
    tight,
    mid: { x: court.x, z: court.z, cos, sin, halfLength: court.length / 2, halfWidth: court.width / 2 },
  };
}

/** Every court in the city, basketball first. */
export function parkCourts(basketball: readonly BasketballCourtDef[], tennis: readonly TennisCourtDef[]): ParkCourt[] {
  return [...basketball.map((c, i) => parkCourt('basketball', c, i)), ...tennis.map((c, i) => parkCourt('tennis', c, i))];
}

/** How far somebody is from the lines of a court, 0 inside them (m). */
export function outsideCourt({ mid }: ParkCourt, x: number, z: number): number {
  const [dx, dz] = [x - mid.x, z - mid.z];
  const along = Math.abs(dx * mid.cos + dz * mid.sin) - mid.halfLength;
  const across = Math.abs(dz * mid.cos - dx * mid.sin) - mid.halfWidth;
  return Math.max(0, along, across);
}

/** Whether somebody is on the court, next to it, or on its spot. */
export const isAtCourt = (court: ParkCourt, x: number, z: number): boolean => outsideCourt(court, x, z) < AROUND;

export const isOnSpot = (court: ParkCourt, x: number, z: number): boolean => Math.hypot(x - court.x, z - court.z) < SPOT_RADIUS;

/** "Hill Park, East court" */
export const courtName = ({ place, which }: ParkCourt): string => (which ? `${place}, ${which}` : place);
