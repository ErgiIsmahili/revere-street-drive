/** Where the sun stands over Revere at any time of the day. Hours are what a clock in Revere shows, 0 to 24. */

const RAD = Math.PI / 180;
const LATITUDE = 42.41;
const LONGITUDE = -70.995;
/** The sun's upper edge touches the horizon while its middle is still this far below, as air bends the light. */
const RISE_AND_SET = -0.833;

const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });

/** The date in Revere, how late it is there, and how many hours its clocks are behind UTC. */
function inRevere(now: Date): { midnight: number; hour: number; behind: number } {
  const part = Object.fromEntries(clock.formatToParts(now).map((p) => [p.type, Number(p.value)]));
  const midnight = Date.UTC(part.year, part.month - 1, part.day);
  const hour = part.hour + part.minute / 60;
  return { midnight, hour, behind: Math.round((now.getTime() - midnight) / 36e5 - hour) };
}

export const hourInRevere = (now = new Date()): number => inRevere(now).hour;

/** The sun's tilt toward the north (radians), and the hour at which it stands highest on that day. */
function sunThatDay(now: Date): { tilt: number; noon: number } {
  const { midnight, behind } = inRevere(now);
  const year = new Date(midnight).getUTCFullYear();
  const g = ((2 * Math.PI) / 365) * ((midnight - Date.UTC(year, 0, 1)) / 864e5);
  const equation = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const tilt =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  return { tilt, noon: 12 - behind - (4 * LONGITUDE + equation) / 60 };
}

export interface SunSpot {
  /** Degrees above the horizon, below 0 when it is down. */
  height: number;
  /** Degrees clockwise from north. */
  bearing: number;
}

export function sunAt(hour: number, day = new Date()): SunSpot {
  const { tilt, noon } = sunThatDay(day);
  const turn = (hour - noon) * 15 * RAD;
  const lat = LATITUDE * RAD;
  const height = Math.asin(Math.sin(lat) * Math.sin(tilt) + Math.cos(lat) * Math.cos(tilt) * Math.cos(turn));
  const bearing = Math.atan2(-Math.cos(tilt) * Math.sin(turn), Math.sin(tilt) * Math.cos(lat) - Math.cos(tilt) * Math.sin(lat) * Math.cos(turn));
  return { height: height / RAD, bearing: (bearing / RAD + 360) % 360 };
}

/** Hours of sunrise and sunset on that day. */
export function sunTimes(day = new Date()): { rise: number; set: number } {
  const { tilt, noon } = sunThatDay(day);
  const lat = LATITUDE * RAD;
  const half = Math.acos((Math.sin(RISE_AND_SET * RAD) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt))) / RAD / 15;
  return { rise: noon - half, set: noon + half };
}

/** What it looks like outside in Revere: sunset colors within about an hour of sunrise and sunset. public/loading/film.js goes by the same rule. */
export function lookNow(now = new Date()): 'day' | 'golden' | 'night' {
  const { rise, set } = sunTimes(now);
  const fromNoon = Math.abs(hourInRevere(now) - (rise + set) / 2);
  const half = (set - rise) / 2;
  return fromNoon < half - 1 ? 'day' : fromNoon < half + 0.5 ? 'golden' : 'night';
}

/** 16.25 is "4:15 PM". */
export function clockText(hour: number): string {
  const minutes = ((Math.round(hour * 60) % 1440) + 1440) % 1440;
  const h = Math.floor(minutes / 60);
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
