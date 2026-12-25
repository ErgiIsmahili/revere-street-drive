import * as THREE from 'three';
import { BIKE_SEATS, CAR_SEATS, type CarSeats, type Point } from '../data/seats';
import { STEERING_WHEEL } from './carInterior';
import type { CarModelId } from './carModels';

/**
 * Works out where people sit in a car that is not in src/data/seats.ts, from its windows and its roof. Every car
 * is built around people of the same size, so that says nearly everything. The numbers in seats.ts are better,
 * but a new car has people in it without them.
 */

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

/** Where a node of the model is, if it has one by that name. */
function placeOf(model: THREE.Object3D, name: string): THREE.Vector3 | null {
  const node = model.getObjectByName(name);
  return node ? model.worldToLocal(node.getWorldPosition(new THREE.Vector3())) : null;
}

const { clamp } = THREE.MathUtils;
const glass = (material: string): boolean => material === 'glass';

function measure(model: THREE.Object3D, people: number): CarSeats | null {
  // Windshield and rear window lean, and a glass roof lies flat
  const panes = cut(model, glass, 'x', 0.2).filter(([z0, y0, z1, y1]) => Math.abs(y1 - y0) > Math.abs(z1 - z0) * 0.2);
  if (panes.length === 0) return null;
  const points = panes.flatMap(([z0, y0, z1, y1]) => [{ z: z0, y: y0 }, { z: z1, y: y1 }]);
  const from = Math.min(...points.map((p) => p.z));
  const to = Math.max(...points.map((p) => p.z));
  const upper = (part: typeof points) => part.reduce((a, b) => (b.y > a.y ? b : a));
  const both = to - from > 1.4;
  const windshield = upper(both ? points.filter((p) => p.z <= (from + to) / 2) : points);
  const rearWindow = both ? upper(points.filter((p) => p.z > (from + to) / 2)) : { z: windshield.z + 1.4, y: 0 };

  const shell = cut(model, (name) => !name.endsWith('_int'), 'x', 0.3);
  const heightAt = (z: number): number => shell.reduce((most, [z0, y0, z1, y1]) => ((z0 - z) * (z1 - z) <= 0 ? Math.max(most, y0, y1) : most), 0);
  const top = heightAt(windshield.z + 0.45) || windshield.y;

  // The lower a car, the more people lie in it. In a van they sit up
  const cushion = placeOf(model, 'seat_0');
  const y = cushion ? cushion.y + 0.1 : top - clamp(0.93 + (top - 1.3) * 0.4, 0.86, 1.08);
  const z = cushion?.z ?? windshield.z + 0.3 + clamp((top - 1.45) * 0.3, 0, 0.12);
  const floor = y - clamp(0.24 + (y - 0.455) * 0.9, 0.135, 0.36);
  const lean = clamp(23 - (y - 0.455) * 20, 14, 27);

  /** The lower edge of the side window here, and how far out it is. */
  const windowAt = (at: number): { x: number; y: number } | null => {
    const ends = cut(model, glass, 'z', at).flatMap(([x0, y0, x1, y1]) => [{ x: Math.abs(x0), y: y0 }, { x: Math.abs(x1), y: y1 }]).filter((p) => p.x > 0.45);
    return ends.length > 0 ? ends.reduce((a, b) => (b.y < a.y ? b : a)) : null;
  };
  const rows = Math.ceil((people - 2) / 3);
  // As far back as the rear window leaves room for a head, and in a limousine that is far
  const last = rows === 0 ? z : Math.max(z + 0.8, Math.min(z + 0.9 * rows, rearWindow.z - 0.45), rows > 1 ? rearWindow.z - 0.6 : 0);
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

  const x = cushion ? Math.abs(cushion.x) : clamp(narrow / 2, 0.3, 0.42);
  const seats: Point[] = [[-x, y, z], [x, y, z]];
  for (let row = 1, left = people - 2; row <= rows; row++) {
    const here = Math.floor(left / (rows - row + 1));
    left -= here;
    for (let k = 0; k < here; k++) seats.push([here === 1 ? 0 : x * ((2 * k) / (here - 1) - 1), y + 0.04, z + ((last - z) * row) / rows]);
  }

  const hub = placeOf(model, STEERING_WHEEL);
  const rim = hub && new THREE.Box3().setFromObject(model.getObjectByName(STEERING_WHEEL)!).getSize(new THREE.Vector3());
  let furnished = false;
  model.traverse((obj) => (furnished ||= /_int$/.test(((obj as THREE.Mesh).material as THREE.Material | undefined)?.name ?? '')));
  const roof: [number, number][] = [];
  for (let at = z - 0.2; at < last + 0.7; at += 0.2) roof.push([at, (heightAt(at) || Infinity) - 0.06]);
  return {
    seats,
    lean: [lean, lean + 2],
    roof,
    wheel: { at: hub ? [hub.x, hub.y, hub.z] : [-x, y + 0.37, z - 0.39], lean: 23, radius: rim ? rim.x / 2 - 0.016 : 0.18 },
    gas: [0.1 - x, floor + 0.105, z - 0.9],
    cabin: furnished ? undefined : {
      floor, front: z - 0.95, dash: z - 0.59, rear: last + 0.45, dashTop: Math.min(sill, y + 0.5), sill, rearWindow: both ? to : undefined, sides, upholstery: 0x8b8f94,
      shelf: rows === 0 && both ? [z + 0.44, to - 0.1, sill - 0.1, sill + 0.02] : undefined,
    },
  };
}
