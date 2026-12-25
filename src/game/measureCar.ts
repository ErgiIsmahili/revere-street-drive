import * as THREE from 'three';
import { BIKE_SEATS, CAR_SEATS, type CarSeats, type Point } from '../data/seats';
import { STEERING_WHEEL } from './carInterior';
import type { CarModelId } from './carModels';

/**
 * Works out where people sit in a car that is not in src/data/seats.ts, from its windows and its roof. Every car
 * is built around people of the same size, so that says nearly everything. The numbers in seats.ts are better,
 * but a new car has people in it without them.
 */

/** How high the hip joints are above a car seat. */
export const ABOVE_CUSHION = 0.1;

const measured = new Map<CarModelId, CarSeats>();

/** The seats of a car: as listed, or as measured when its model came. Nothing for two-wheelers. */
export function seatsOf(car: CarModelId): CarSeats | undefined {
  return CAR_SEATS[car] ?? measured.get(car);
}

/** `people` is how many it carries. Does nothing for a car that is listed, or has no windows to see anybody through. */
export function measureSeats(car: CarModelId, model: THREE.Object3D, people: number): void {
  if (CAR_SEATS[car] || BIKE_SEATS[car] || measured.has(car)) return;
  const seats = measure(model, people);
  if (seats) measured.set(car, seats);
}

/** Where a knife went through the bodywork: lines from `at` to `at`, each with its height. */
type Cut = [at0: number, y0: number, at1: number, y1: number][];

/** Cuts the model across at `value` meters along an axis, through everything made of matching materials. */
function cut(model: THREE.Object3D, made: (material: string) => boolean, axis: 'x' | 'z', value: number): Cut {
  model.updateMatrixWorld(true);
  const intoCar = model.matrixWorld.clone().invert();
  const place = new THREE.Matrix4();
  const [p, q] = [new THREE.Vector3(), new THREE.Vector3()];
  const along = axis === 'x' ? 'z' : 'x';
  const found: Cut = [];
  model.traverse((obj) => {
    const { isMesh, geometry, material, matrixWorld } = obj as THREE.Mesh;
    if (!isMesh || !made((material as THREE.Material).name)) return;
    const at = geometry.getAttribute('position');
    const index = geometry.getIndex();
    place.multiplyMatrices(intoCar, matrixWorld);
    // Which side of the knife each point is on, so that most triangles need no further look
    const side = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) side[i] = p.fromBufferAttribute(at, i).applyMatrix4(place)[axis] - value;
    const count = index?.count ?? at.count;
    for (let t = 0; t < count; t += 3) {
      const [a, b, c] = index ? [index.getX(t), index.getX(t + 1), index.getX(t + 2)] : [t, t + 1, t + 2];
      const left = side[a] < 0;
      if (side[b] < 0 === left && side[c] < 0 === left) continue;
      const ends: number[] = [];
      for (const [i, j] of [[a, b], [b, c], [c, a]]) {
        if (side[i] < 0 === side[j] < 0) continue;
        p.fromBufferAttribute(at, i).lerp(q.fromBufferAttribute(at, j), side[i] / (side[i] - side[j])).applyMatrix4(place);
        ends.push(p[along], p.y);
      }
      found.push(ends as Cut[number]);
    }
  });
  return found;
}

const { clamp } = THREE.MathUtils;
const glass = (material: string): boolean => material === 'glass';
interface Spot {
  y: number;
  z: number;
}
const highest = (spots: Spot[]): Spot => spots.reduce((a, b) => (b.y > a.y ? b : a));

/** The upper edges of the windshield and of the rear window, and where the rear window ends. Null without a windshield. */
function windows(model: THREE.Object3D): { windshield: Spot; rear: Spot | null; end: number } | null {
  const [front, back]: Spot[][] = [[], []];
  const panes = cut(model, glass, 'x', 0.2)
    .map(([z0, y0, z1, y1]) => (y0 < y1 ? { low: { z: z0, y: y0 }, top: { z: z1, y: y1 } } : { low: { z: z1, y: y1 }, top: { z: z0, y: y0 } }))
    // A glass roof lies flat, and is neither
    .filter(({ low, top }) => top.y - low.y > Math.abs(top.z - low.z) * 0.2);
  const nose = Math.min(...panes.map(({ low }) => low.z));
  for (const { low, top } of panes) if (low.z < nose + 1.3 && top.z >= low.z - 0.01) front.push(top);
  if (front.length === 0) return null;
  const windshield = highest(front);
  for (const { low, top } of panes) if (top.z > windshield.z + 0.5) back.push(low, top);
  return { windshield, rear: back.length > 0 ? highest(back) : null, end: Math.max(...back.map((spot) => spot.z)) };
}

/** The model's own steering wheel: its middle, how far its top leans away from the driver, and its size. */
function wheelOf(model: THREE.Object3D): CarSeats['wheel'] | null {
  const wheel = model.getObjectByName(STEERING_WHEEL);
  if (!wheel) return null;
  const intoCar = model.matrixWorld.clone().invert();
  const points: THREE.Vector3[] = [];
  wheel.traverse((obj) => {
    const { isMesh, geometry, matrixWorld } = obj as THREE.Mesh;
    if (!isMesh) return;
    const at = geometry.getAttribute('position');
    const place = intoCar.clone().multiply(matrixWorld);
    for (let i = 0; i < at.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(place));
  });
  if (points.length === 0) return null;
  const box = new THREE.Box3().setFromPoints(points);
  const size = box.getSize(new THREE.Vector3());
  const depth = (rim: THREE.Vector3[]): number => rim.reduce((sum, p) => sum + p.z, 0) / rim.length;
  const [top, bottom] = [depth(points.filter((p) => p.y > box.max.y - size.y * 0.1)), depth(points.filter((p) => p.y < box.min.y + size.y * 0.1))];
  const { x, y } = box.getCenter(new THREE.Vector3());
  return { at: [x, y, (top + bottom) / 2], lean: THREE.MathUtils.radToDeg(Math.atan2(bottom - top, size.y)), radius: size.x / 2 - 0.016 };
}

function measure(model: THREE.Object3D, people: number): CarSeats | null {
  model.updateMatrixWorld(true);
  const panes = windows(model);
  if (!panes) return null;
  const { windshield, rear, end } = panes;
  const shell = cut(model, (name) => !name.endsWith('_int'), 'x', 0.3);
  const heightAt = (z: number): number => shell.reduce((most, [z0, y0, z1, y1]) => ((z0 - z) * (z1 - z) <= 0 ? Math.max(most, y0, y1) : most), 0);
  const top = heightAt(windshield.z + 0.45) || windshield.y;

  /** Hip joints over one of the cushions the model marks. */
  const cushion = (seat: number): Point | null => {
    const node = model.getObjectByName(`seat_${seat}`);
    if (!node) return null;
    const { x, y, z } = model.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
    return [x, y + ABOVE_CUSHION, z];
  };
  // The lower a car, the more people lie in it. In a van they sit up
  const driver = cushion(0);
  const y = driver?.[1] ?? top - clamp(0.93 + (top - 1.3) * 0.4, 0.86, 1.08);
  const z = driver?.[2] ?? windshield.z + 0.3 + clamp((top - 1.45) * 0.3, 0, 0.12);
  const floor = y - clamp(0.24 + (y - 0.455) * 0.9, 0.135, 0.36);
  const lean = clamp(23 - (y - 0.455) * 20, 14, 27);

  /** The lower edge of the side window here, and how far out it is. */
  const windowAt = (at: number): { x: number; y: number } | null => {
    const ends = cut(model, glass, 'z', at).flatMap(([x0, y0, x1, y1]) => [{ x: Math.abs(x0), y: y0 }, { x: Math.abs(x1), y: y1 }]).filter((p) => p.x > 0.45);
    return ends.length > 0 ? ends.reduce((a, b) => (b.y < a.y ? b : a)) : null;
  };
  // Rows behind the driver, as far back as the rear window leaves room for a head. In a limousine that is far
  const room = (rear?.z ?? windshield.z + 1.7) - 0.45;
  const rows = room < z + 0.6 ? 0 : Math.ceil((people - 2) / 3);
  const last = rows === 0 ? z : Math.max(z + 0.75, rows > 1 ? room : Math.min(z + 0.9, room));
  const edges: { at: number; x: number; y: number }[] = [];
  for (let at = z - 0.3; at < last + 0.3; at += 0.2) {
    const edge = windowAt(at);
    if (edge) edges.push({ at, ...edge });
  }
  if (edges.length === 0) return null;
  const sill = Math.min(...edges.map((e) => e.y));
  // Next to a pillar the glass ends further up, and further in
  const sides = edges.filter((e) => e.y < sill + 0.1).map((e): [number, number] => [e.at, e.x - 0.06]);
  const narrow = Math.min(...sides.map(([, wide]) => wide));
  sides.unshift([z - 0.95, narrow - 0.02]);

  const x = driver ? Math.abs(driver[0]) : clamp(narrow / 2, 0.3, 0.42);
  const seats: Point[] = [[-x, y, z], [x, y, z]];
  for (let row = 1, left = people - 2; row <= rows; row++) {
    const here = Math.floor(left / (rows - row + 1));
    left -= here;
    for (let k = 0; k < here; k++) seats.push([here === 1 ? 0 : x * ((2 * k) / (here - 1) - 1), y + 0.04, z + ((last - z) * row) / rows]);
  }
  for (let seat = 0; seat < people; seat++) seats[seat] = cushion(seat) ?? seats[seat];

  let furnished = false;
  model.traverse((obj) => (furnished ||= /_int$/.test(((obj as THREE.Mesh).material as THREE.Material | undefined)?.name ?? '')));
  const back = Math.max(...seats.map((seat) => seat[2]));
  const roof: [number, number][] = [];
  for (let at = z - 0.2; at < back + 0.7; at += 0.2) roof.push([at, (heightAt(at) || Infinity) - 0.06]);
  return {
    seats,
    lean: [lean, lean + 2],
    roof,
    wheel: wheelOf(model) ?? { at: [-x, y + 0.37, z - 0.39], lean: 23, radius: 0.18 },
    gas: [0.1 - x, floor + 0.105, z - 0.9],
    cabin: furnished ? undefined : {
      floor, front: z - 0.95, dash: z - 0.59, rear: back + 0.45, dashTop: Math.min(sill, y + 0.5), sill, rearWindow: rear ? end : undefined, sides, upholstery: 0x8b8f94,
      shelf: rows === 0 && end > z + 1.2 ? [z + 0.44, end - 0.1, sill - 0.1, sill - 0.01] : undefined,
    },
  };
}
