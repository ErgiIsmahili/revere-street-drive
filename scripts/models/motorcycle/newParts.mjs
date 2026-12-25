/** What the source model does not have: a passenger's seat, a number plate, round lamps, and discs with clean holes. */
import { ShapeUtils, Vector2 } from 'three';
import { FRONT, REAR } from './pieces.mjs';
import { crisp, gridOf } from './shapes.mjs';

const TURN = 2 * Math.PI;

/** Half the width of the passenger's seat from front to back, as [z, half width]. */
const SEAT = [[0.512, 0.062], [0.522, 0.094], [0.545, 0.113], [0.58, 0.119], [0.63, 0.112], [0.69, 0.096], [0.745, 0.074], [0.782, 0.052], [0.798, 0.028]];

/** A pad on the tail, thickest in the middle and rolled in at its edge. `tailAt(x, z)` is how high the tail is there. */
export function passengerSeat(tailAt) {
  const around = 44;
  const rings = [0, 0.35, 0.62, 0.8, 0.9, 0.96, 0.99, 1];
  const edge = Array.from({ length: around }, (_, i) => {
    // Down one side and up the other
    const t = (i / around) * 2;
    const along = (t < 1 ? t : 2 - t) * (SEAT.length - 1);
    const n = Math.min(SEAT.length - 2, Math.floor(along));
    const [z, x] = SEAT[n].map((v, a) => v + (SEAT[n + 1][a] - v) * (along - n));
    return { x: t < 1 ? x : -x, z, y: Math.max(0.9, tailAt(x * 0.97 * (t < 1 ? 1 : -1), z)) - 0.006 };
  });
  return gridOf(around, rings.length, (i, j) => {
    const s = rings[j];
    const [x, z] = [edge[i].x * s, 0.65 + (edge[i].z - 0.65) * s];
    const top = 0.99 + 0.02 * (z - 0.6) - 0.35 * x * x;
    return [x, edge[i].y + (top - edge[i].y) * (1 - s ** 4) ** 0.25, z, x * 3, z * 3];
  }, { id: 'passenger seat', group: 'body', look: 'leather', closed: true });
}

/** A thin sheet of metal on the plate bracket, with the picture on it. `place` is where that is on the sticker sheet. */
export function numberPlate([left, top, right, bottom]) {
  const [w, h] = [0.0889, 0.0508];
  // The bracket leans back by 30 degrees
  const on = (across, up, out) => [across, 0.7065 + 0.864 * up + 0.503 * out, 1.0225 - 0.503 * up + 0.864 * out];
  const about = { group: 'body', look: 'cast' };
  const metal = [0.0058, 0.0072].map((out, k) =>
    gridOf(2, 2, (i, j) => on((i ? 1 : -1) * (w - 0.002), (j === k ? 1 : -1) * (h - 0.002), out), { id: `plate ${k}`, ...about })
  );
  const face = gridOf(2, 2, (i, j) => [...on(i ? w : -w, j ? -h : h, 0.0078), i ? right : left, j ? bottom : top], { id: 'plate picture', group: 'body', look: 'decal' });
  return [face, ...metal];
}

/** A dark ring inside each side of a wheel, so that no light falls through between tire and rim. */
export function rimSeals() {
  const ring = (group, { y, z }, x, inner, outer) =>
    gridOf(36, 2, (i, j) => {
      const angle = (i / 36) * TURN * -Math.sign(x);
      const r = j ? outer : inner;
      return [x, y + Math.cos(angle) * r, z + Math.sin(angle) * r];
    }, { id: `seal ${group} ${x}`, group, look: 'matte', closed: true });
  return [-1, 1].flatMap((side) => [ring('wheel_f', FRONT, side * 0.0475, 0.219, 0.241), ring('wheel_r', REAR, side * 0.0795, 0.222, 0.247)]);
}

/** A round lamp in each half of the headlight, like a lens with the light behind it. */
export function headlamps() {
  return [-1, 1].map((side) =>
    gridOf(16, 5, (i, j) => {
      const angle = (i / 16) * TURN;
      const [out, r] = [[0, 0.019], [0.004, 0.0184], [0.008, 0.0155], [0.0105, 0.009], [0.0115, 0]][j];
      return [side * 0.121 - Math.cos(angle) * r, 0.7445 + Math.sin(angle) * r, -0.725 - out];
    }, { id: `lamp ${side}`, group: 'body', look: 'head', closed: true })
  );
}

/** Screws for the recesses in the front fender. */
export function fenderScrews() {
  return [[0.1299, 0.5036, -0.7136], [0.1291, 0.4266, -0.7409]].flatMap(([x, y, z]) =>
    [-1, 1].map((side) =>
      crisp(gridOf(8, 4, (i, j) => {
        const angle = (i / 8) * TURN * -side;
        const [out, r] = [[0, 0.0088], [0.004, 0.0084], [0.0055, 0.006], [0.0055, 0]][j];
        return [side * (x + out), y + Math.cos(angle) * r, z + Math.sin(angle) * r];
      }, { id: `screw ${side} ${y}`, group: 'steer', look: 'silencer', closed: true }))
    )
  );
}

/**
 * A drilled brake disc: one slice of it is cut out of the plane and then repeated all around. `holes` are those of
 * a slice, as [distance from the axle, place in the slice from 0 to 1].
 */
function brakeDisc({ group, axle: { y, z }, x, thick, inner, outer, slices, holes }) {
  const [steps, hole] = [5, 0.0036];
  const slice = TURN / slices;
  const at = (r, angle) => new Vector2(Math.cos(angle) * r, Math.sin(angle) * r);
  const arc = (r, from, to) => Array.from({ length: steps + 1 }, (_, i) => at(r, from + ((to - from) * i) / steps));
  const outline = [...arc(outer, 0, slice), ...arc(inner, slice, 0)];
  const cuts = holes.map(([r, part]) => Array.from({ length: 6 }, (_, i) => at(hole, -(i / 6) * TURN).add(at(r, part * slice))));
  const faces = ShapeUtils.triangulateShape(outline, cuts);
  const flat = [...outline, ...cuts.flat()];
  const [position, index] = [[], []];
  const add = (points, triangles) => {
    index.push(...triangles.flat().map((v) => v + position.length / 3));
    position.push(...points.flat());
  };
  for (const side of [1, -1]) {
    for (let k = 0; k < slices; k++) {
      const turned = flat.map((p) => p.clone().rotateAround(new Vector2(), k * slice));
      add(turned.map((p) => [x + (side * thick) / 2, y + p.y, z + p.x]), faces.map(([a, b, c]) => (side > 0 ? [a, c, b] : [a, b, c])));
    }
  }
  const around = slices * steps;
  for (const [r, outside] of [[outer, true], [inner, false]]) {
    for (let i = 0; i < around; i++) {
      const [p, q] = [at(r, (i / around) * TURN), at(r, ((i + 1) / around) * TURN)];
      const edge = [p, q].flatMap((v) => [thick / 2, -thick / 2].map((out) => [x + out, y + v.y, z + v.x]));
      add(edge, outside ? [[0, 2, 1], [1, 2, 3]] : [[0, 1, 2], [1, 3, 2]]);
    }
  }
  return crisp({ id: `disc ${group} ${x}`, group, look: 'disc', index: Uint32Array.from(index), position: Float32Array.from(position) });
}

export function brakeDiscs() {
  const front = {
    group: 'wheel_f', axle: FRONT, thick: 0.0042, inner: 0.1125, outer: 0.1622, slices: 10,
    holes: [[0.1215, 0.2], [0.131, 0.36], [0.1405, 0.52], [0.15, 0.68], [0.1265, 0.72], [0.1545, 0.18]],
  };
  const rear = {
    group: 'wheel_r', axle: REAR, x: 0, thick: 0.005, inner: 0.079, outer: 0.1315, slices: 9,
    holes: [[0.09, 0.25], [0.1, 0.42], [0.11, 0.59], [0.12, 0.76], [0.121, 0.2]],
  };
  return [brakeDisc({ ...front, x: -0.0591 }), brakeDisc({ ...front, x: 0.0591 }), brakeDisc(rear)];
}
