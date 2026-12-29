import { FIGURES } from '../data/performance';
import { TUNED_TOP, TUNES, topAt } from '../data/tuning';
import type { Tank } from './boost';
import type { CarModelId } from './carModels';

/**
 * How each vehicle takes off, stops and holds the road, from what the real one does (src/data/performance.ts) and how far it
 * is tuned. Both ways of driving use it. Plain math, so that the checks can run it.
 *
 * - Taking off, the tires are the limit: a heavy car with a lot of power does no better than they do.
 * - From there on it is power for its weight, which gives less and less push the faster it goes.
 * - Every one of them really gets to its top speed, given enough road.
 */

/**
 * Taking off and braking are this many times as hard as in reality. The blocks in Revere are short, and nobody wants to wait
 * seven seconds. It is the same for all of them, so they compare as the real ones do.
 */
export const PACE = 2;
/** The same for bends, which in a game are taken faster still. */
const BENDS = 2.6;

const G = 9.81;
const MPH = 2.23694;
/** What of the power gets to the road, and who sits in it (kg). */
const ARRIVES = 0.8;
const DRIVER = 80;
/** How fast a foot goes down (1/s), as in carController.ts. */
const FOOT = 7.5;
/** What the boost does to push and top speed. Nothing goes faster than a tuned one, with or without it. */
const NITRO = { push: 1.45, top: 1.12, most: TUNED_TOP / MPH };

export interface Drive {
  /** Top speed (m/s). */
  top: number;
  /** The hardest it takes off (m/s²), and power for its weight (W/kg, or m²/s³). */
  launch: number;
  power: number;
  /** How hard it brakes (m/s²). */
  brake: number;
  /** How hard it goes around a bend (m/s²), and how much more of that there is for each m²/s² of speed. */
  side: number;
  press: number;
  /** How far the nose follows the wheel (rad/s), how soon (1/s), and how soon a slide is over (1/s). */
  turn: number;
  answer: number;
  hold: number;
  /** How much it leans in a bend, against a sports car. */
  lean: number;
  /** With the foot down, how much of the hold at the back is gone (rear wheels pull), and how much of the turn (front wheels pull). */
  loose: number;
  wide: number;
  /** Its boost, or null without one. */
  boost: Tank | null;
}

const within = (n: number, least: number, most: number): number => Math.min(most, Math.max(least, n));

/** How much faster it gets in a second with the foot down, at a speed (m/s²). */
export function push(d: Drive, speed: number, boost = false): number {
  const top = topSpeed(d, boost);
  const v = Math.max(0, speed);
  // Above it after the boost, the air slows it down
  if (v >= top) return Math.max(-8, (top - v) * 0.9);
  const most = Math.min(d.launch, d.power / Math.max(1, v)) * (boost ? NITRO.push : 1);
  return most * (1 - 0.6 * (v / top) ** 6);
}

/** How much slower it gets in a second with the foot off, at a speed (m/s²). */
export const coast = (speed: number): number => 0.9 + Math.abs(speed) * 0.14;

/** As fast as it goes (m/s). */
export const topSpeed = (d: Drive, boost: boolean): number => (boost ? Math.min(NITRO.most, d.top * NITRO.top) : d.top);

/** How much of what the tires hold is used up by the push, from 0 to 1. */
export const spent = (d: Drive, speed: number): number => within(d.power / Math.max(1, speed) / d.launch, 0, 1);

/** How hard it holds in a bend, as the magazines measure it (g). */
export const grips = (d: Drive): number => d.side / G / BENDS;

/** Seconds from standing to a speed (mph), foot down. Infinity when it never gets there. */
export function timeTo(d: Drive, mph: number, boost = false): number {
  const dt = 1 / 240;
  let v = 0;
  let foot = 0;
  for (let t = 0; t < 120; t += dt) {
    if (v * MPH >= mph - 0.01) return t;
    foot += (1 - foot) * (1 - Math.exp(-FOOT * dt));
    v += push(d, v, boost) * foot * dt;
  }
  return Infinity;
}

/** Legs. The boost is standing up on the pedals. */
const BICYCLE: Drive = { top: 10.2, launch: 7, power: 42, brake: 14, side: 15, press: 0, turn: 3.25, answer: 11.5, hold: 11.8, lean: 1, loose: 0, wide: 0, boost: { lasts: 4, refills: 12 } };

function workOut(car: Exclude<CarModelId, 'bicycle'>, tune: number): Drive {
  const f = FIGURES[car];
  const kg = f.lbs * 0.4536;
  const stock: Drive = {
    top: f.top / MPH,
    launch: 0,
    power: ((f.hp * 745.7 * ARRIVES) / (kg + DRIVER)) * PACE,
    brake: ((60 / MPH) ** 2 / 2 / (f.stop * 0.3048)) * PACE,
    side: f.side * G * BENDS,
    press: ((f.press ?? 0) * G * BENDS) / (150 / MPH) ** 2,
    turn: f.turn,
    answer: within(11.5 * Math.sqrt(3450 / f.lbs), 9, 13),
    hold: f.hold,
    lean: within(f.side ** -2, 0.5, 2),
    loose: f.drive === 'rear' ? 0.3 : f.drive === 'all' ? 0.1 : 0,
    wide: f.drive === 'front' ? 0.12 : 0,
    boost: f.boost,
  };
  // As hard as it has to take off to get to 60 in that time
  let [low, high] = [2, 90];
  for (let i = 0; i < 24; i++) {
    stock.launch = (low + high) / 2;
    if (timeTo(stock, 60) > f.sixty / PACE) low = stock.launch;
    else high = stock.launch;
  }
  if (!tune) return stock;
  const top = topAt(car, tune) / MPH;
  // More power, and tires that can do a little more with it
  return { ...stock, top, power: stock.power * (top / stock.top) ** 1.3, launch: stock.launch * (1 + 0.05 * tune) };
}

const known = new Map<string, Drive>();

/** How a vehicle drives after so many steps of tuning. */
export function driveOf(car: CarModelId, tune = 0): Drive {
  if (car === 'bicycle') return BICYCLE;
  const steps = within(Math.floor(tune) || 0, 0, TUNES);
  const key = `${car} ${steps}`;
  let d = known.get(key);
  if (!d) known.set(key, (d = workOut(car, steps)));
  return d;
}
