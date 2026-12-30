import type { CarModelId } from '../game/carModels';
import { FIGURES } from './performance';

/**
 * Tuning: whatever has an engine or a motor can be made as fast as the fastest, for money and in steps. Each step brings it
 * a third of the way from the top speed it is sold with to the one that all of them end up with. It gets more power and
 * larger brakes, and stays what it is otherwise: how it takes off, turns and stops is its own (src/game/drive.ts).
 */
export const TUNES = 3;
/** Where all of them end up (mph). */
export const TUNED_TOP = 250;
/** Dollars for each cubic mph, since that is how the power for a speed grows: the last few are the most expensive. */
const DOLLARS = 0.0015;

/** How many steps of tuning each vehicle has had. */
export type Tunes = Readonly<Partial<Record<CarModelId, number>>>;

export const canTune = (car: CarModelId): boolean => car in FIGURES;

/** How fast a vehicle goes after so many steps (mph). */
export function topAt(car: Exclude<CarModelId, 'bicycle'>, tune: number): number {
  const { top } = FIGURES[car];
  return Math.round(top + ((TUNED_TOP - top) * tune) / TUNES);
}

/** What the next step costs a vehicle that has had `tune` of them. Null when there is none. */
export function tunePrice(car: CarModelId, tune: number): number | null {
  if (car === 'bicycle' || !canTune(car) || tune >= TUNES) return null;
  const more = topAt(car, tune + 1) ** 3 - topAt(car, tune) ** 3;
  return Math.round((more * DOLLARS) / 100) * 100;
}
