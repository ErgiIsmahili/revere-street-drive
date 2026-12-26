/**
 * Broadway from the creek at the Chelsea line to Brown Circle, as measured on the state's 2025 aerial photo (MassGIS,
 * 15 cm, free to use): 13.7 m from curb to curb, crosswalks, and the bus and bike lane along the west side, which is red
 * in places and where cars may park once it ends at 9 in the morning. The numbers are in `broadway.json`.
 */
import { MeasuredLine, type Spot } from './measuredLine';
import measured from './broadway.json';

const street = new MeasuredLine((r) => r.n === 'Broadway' && !r.ow);
export const BROADWAY_HALF = 6.85;

/**
 * The asphalt is laid straight across from curb to curb, or from the middle to the curbs, where the ground below dips.
 * Height of paint on top of it, by the height of the ground.
 */
export function overAsphalt(x: number, z: number, ground: (x: number, z: number) => number): number {
  const at = street.place(x, z);
  if (!at) return ground(x, z);
  const m = street.at(at.z);
  const edge = (side: number): number => ground(m.x + m.n[0] * BROADWAY_HALF * side, m.z + m.n[1] * BROADWAY_HALF * side);
  const [west, east, t] = [edge(-1), edge(1), Math.max(-1, Math.min(1, at.off / BROADWAY_HALF))];
  const middle = ground(m.x, m.z);
  return Math.max(ground(x, z), west + ((east - west) * (t + 1)) / 2, middle + ((t < 0 ? west : east) - middle) * Math.abs(t));
}

/** Crosswalks, by the spots of the street where they start on the west and end on the east side. Some run at a slant. */
export const broadwayCrossings = (): { west: Spot; east: Spot }[] => measured.crossings.map(([w, e]) => ({ west: street.at(w), east: street.at(e) }));

const stretches = (list: number[][], step: number): Spot[][] =>
  list.map(([from, to]) => {
    const n = Math.max(1, Math.ceil((from - to) / step));
    return Array.from({ length: n + 1 }, (_, i) => street.at(from + ((to - from) * i) / n));
  });

/** Stretches of the bus lane that are painted red, the white line beside it, and where that line is dotted. */
export const busLane = (): { red: Spot[][]; line: Spot[][]; dotted: Spot[][] } => ({
  red: stretches(measured.red, 1.6),
  line: stretches(measured.line, 2),
  dotted: stretches(measured.dotted, 1.8),
});
/** Corners where nobody may stop on the crossing: a box with an X in it. */
export const keepClear = (): { south: Spot; north: Spot }[] => measured.boxes.map(([s, n]) => ({ south: street.at(s), north: street.at(n) }));

/** Whether nobody parks here: near a crosswalk, at the bus stops, and along the curbs where the photo shows no parking. */
export function noParkingOnBroadway(x: number, z: number): boolean {
  const at = street.place(x, z);
  if (!at) return false;
  const west = at.off < 0;
  if (measured.crossings.some(([w, e]) => Math.abs((west ? w : e) - at.z) < 6)) return true;
  return measured.closed.some(([from, to, side]) => at.z <= from && at.z >= to && side === (west ? -1 : 1));
}
