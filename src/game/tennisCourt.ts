import type { BuiltTennisCourt } from './parksAndCourts';

/**
 * A court as somebody playing on it sees it: they are at -x and look toward +x, with +z to their right. Built courts
 * are laid out for the player at one end; for the other end the same court is turned half a circle.
 */
export type CourtView = Pick<BuiltTennisCourt, 'x' | 'y' | 'z' | 'cosA' | 'sinA'>;

export function fromOtherEnd({ x, y, z, cosA, sinA }: CourtView): CourtView {
  return { x, y, z, cosA: -cosA, sinA: -sinA };
}

export const worldX = (c: CourtView, x: number, z: number): number => c.x + x * c.cosA - z * c.sinA;
export const worldZ = (c: CourtView, x: number, z: number): number => c.z + x * c.sinA + z * c.cosA;
export const courtX = (c: CourtView, wx: number, wz: number): number => (wx - c.x) * c.cosA + (wz - c.z) * c.sinA;
export const courtZ = (c: CourtView, wx: number, wz: number): number => (wz - c.z) * c.cosA - (wx - c.x) * c.sinA;
/** Which way they face. */
export const headingOf = (c: CourtView): number => Math.atan2(c.cosA, -c.sinA);
