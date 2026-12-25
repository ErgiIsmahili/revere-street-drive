/**
 * The rhythm of the city's traffic lights. All of them run on the same clock, and each is green in one half of the
 * cycle: phase 0 first, then phase 1. Times are in seconds.
 */
export const LIGHTS = { cycle: 16.4, half: 8.2, green: 6, yellow: 1.5 };

/** Seconds since a light of this phase last turned green. */
export function sinceGreen(clock: number, phase: 0 | 1): number {
  const t = (clock - phase * LIGHTS.half) % LIGHTS.cycle;
  return t < 0 ? t + LIGHTS.cycle : t;
}

export type LightColor = 'green' | 'yellow' | 'red';

export function lightAt(clock: number, phase: 0 | 1): LightColor {
  const t = sinceGreen(clock, phase);
  return t < LIGHTS.green ? 'green' : t < LIGHTS.green + LIGHTS.yellow ? 'yellow' : 'red';
}
