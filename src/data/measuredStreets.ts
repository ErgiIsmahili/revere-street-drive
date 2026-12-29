/**
 * Revere Street, Beach Street, Shirley Avenue, Ocean Avenue, Winthrop Avenue, North Shore Road, Squire Road, Bennington
 * Street, American Legion Highway, Revere Beach Parkway, the VFW Parkway, Lee Burbank Highway, Route 1 (the Northeast
 * Expressway and Cutler Highway), Copeland Circle, Mountain Avenue, Washington Avenue and Malden Street as measured on
 * the state's 2025 aerial photo (MassGIS, 15 cm, free to use): crosswalks, where along the curb nobody parks, and the
 * wall in the middle of Route 1. How wide each piece of these streets is and what is left for parking on either side, or
 * for a shoulder, are the `w`, `pk` and `sh` of the roads in revere-city.json. No three.js, so that the checks can load it.
 */
import type { Pt } from './measuredLine';
import measured from './measuredStreets.json';

export interface StreetCrossing {
  /** Its middle at one curb and at the other. On Revere Street, Beach Street and Shirley Avenue the first is the north side. */
  north: Pt;
  south: Pt;
  /** The way the street runs there. */
  u: Pt;
  /** Only two lines across, without bars. */
  plain: boolean;
}
let crossings: StreetCrossing[] | null = null;
export const streetCrossings = (): StreetCrossing[] =>
  (crossings ??= measured.crossings.map(([ax, az, bx, bz, ux, uz, plain]) => ({ north: [ax, az], south: [bx, bz], u: [ux, uz], plain: plain === 1 })));

/** Corners of the boxes to keep clear, in order around each. */
export const streetBoxes = (): Pt[][] => measured.boxes.map(([ax, az, bx, bz, cx, cz, dx, dz]) => [[ax, az], [bx, bz], [cx, cz], [dx, dz]]);

/** Other white lines on the street: the edges of turn lanes, dashes between two lanes, and stripes over asphalt that is not driven on. */
export const streetLines = (): { wide: number; dashed: boolean; line: Pt[] }[] =>
  (measured.lines as number[][]).map(([wide, dashed, ...p]) => ({ wide, dashed: dashed === 1, line: p.flatMap((x, i): Pt[] => (i % 2 === 0 ? [[x, p[i + 1]]] : [])) }));

/** The middle of each concrete wall between two directions. */
export const medianBarriers = (): Pt[][] =>
  (measured.barriers as number[][]).map((p) => p.flatMap((x, i): Pt[] => (i % 2 === 0 ? [[x, p[i + 1]]] : [])));

/** How far a point is from a straight piece. */
function away(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / Math.max(1e-6, ex * ex + ez * ez)));
  return Math.hypot(x - ax - ex * t, z - az - ez * t);
}

/** Whether nobody parks here: near a crosswalk, or along a curb where the photo shows a bus stop, a bridge or a lane to turn. */
export function noParkingOnStreet(x: number, z: number): boolean {
  if (streetCrossings().some((c) => away(x, z, ...c.north, ...c.south) < 6.2)) return true;
  return measured.closed.some((line) => {
    for (let i = 0; i + 3 < line.length; i += 2) if (away(x, z, line[i], line[i + 1], line[i + 2], line[i + 3]) < 2.6) return true;
    return false;
  });
}

/** Whether the crosswalks over the side streets at a corner of one of these streets have bars. Most are just two lines. */
export const barsAtCorner = (street: string, x: number, z: number): boolean => street === 'Shirley Avenue' || measured.bars.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 16);

/** Whether the photo shows no crosswalk over a side street here. The spot is the middle of the crosswalk. */
export const noSideCrosswalk = (x: number, z: number): boolean => measured.bare.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 9);

/**
 * Height of the asphalt along a crosswalk, by the height of the ground: it is laid straight across from curb to curb,
 * or from the middle to the curbs, where the ground below dips.
 */
export function asphaltAt(c: StreetCrossing, ground: (x: number, z: number) => number): (x: number, z: number) => number {
  const [ex, ez] = [c.south[0] - c.north[0], c.south[1] - c.north[1]];
  return (x, z) => {
    // How far across, and how far along the street from the middle line of the crosswalk
    const det = ex * c.u[1] - ez * c.u[0];
    const [px, pz] = [x - c.north[0], z - c.north[1]];
    const t = Math.max(0, Math.min(1, (px * c.u[1] - pz * c.u[0]) / det));
    const along = (ex * pz - ez * px) / det;
    const at = (k: number): number => ground(c.north[0] + ex * k + c.u[0] * along, c.north[1] + ez * k + c.u[1] * along);
    const [a, m, b] = [at(0), at(0.5), at(1)];
    return Math.max(ground(x, z), a + (b - a) * t, m + ((t < 0.5 ? a : b) - m) * Math.abs(2 * t - 1));
  };
}
