/** Things on the street that people use, noted down by whatever draws them (cityBuilder.ts), for npcs.ts to send people there. */

export interface Crosswalk {
  /** Its middle at one curb and at the other. */
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface Seat {
  x: number;
  z: number;
  /** Which way one looks from it, as headings are everywhere: 0 north, clockwise. */
  heading: number;
}

/** Crosswalks at corners. Those of measured streets are in src/data. */
export const cornerCrosswalks: Crosswalk[] = [];
export const benchSeats: Seat[] = [];
/** Bus shelters, by the middle of their open front. */
export const busShelters: Seat[] = [];

/** Poles, trunks and the like that people walk around: x, z and radius, one after the other. */
export const posts: number[] = [];
export const notePost = (x: number, z: number, radius: number): void => void posts.push(x, z, radius);

/** Seats on a bench. `turned` is how far its model, which looks toward +z, was turned around. */
export function noteBench(x: number, z: number, turned: number, seats: readonly number[] = [-0.52, 0.5]): void {
  for (const s of seats) benchSeats.push({ x: x + Math.cos(turned) * s, z: z - Math.sin(turned) * s, heading: Math.PI - turned });
}
