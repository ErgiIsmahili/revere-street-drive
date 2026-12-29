import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Cabin, CarSeats, Point } from '../data/seats';

/**
 * The inside of cars. Three of the garage's models came as shells with black paint for windows: here they get
 * glass to look through, and seats, a dashboard, doors and a steering wheel, built to fit from the numbers in
 * src/data/seats.ts. All of it is one mesh with colors instead of pictures, so it costs next to nothing.
 */

/** Name of the node that turns with the steering. Its own Z axis points at the driver. */
export const STEERING_WHEEL = 'steering_wheel';

const CARPET = 0x131416;
const METAL = 0x565a60;
const LEATHER = 0x17181a;

/** The colors of one interior. */
interface Trim {
  seat: number;
  seatMiddle: number;
  plastic: number;
  plasticLight: number;
}

function trimOf({ upholstery }: Cabin): Trim {
  const mix = (black: number): number => new THREE.Color(upholstery).lerp(new THREE.Color(LEATHER), black).getHex();
  return { seat: mix(0.25), seatMiddle: upholstery, plastic: mix(0.72), plasticLight: mix(0.45) };
}

type V = THREE.Vector3;
const v = (x: number, y: number, z: number): V => new THREE.Vector3(x, y, z);
const RAD = Math.PI / 180;

/** Collects shapes and turns them into one mesh. */
class Shapes {
  private readonly parts: THREE.BufferGeometry[] = [];

  public add(geometry: THREE.BufferGeometry, hex: number | ((x: number, y: number, z: number) => number)): void {
    const at = geometry.getAttribute('position');
    const color = new Float32Array(at.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < at.count; i++) {
      c.setHex(typeof hex === 'number' ? hex : hex(at.getX(i), at.getY(i), at.getZ(i))).toArray(color, i * 3);
    }
    geometry.deleteAttribute('uv');
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    this.parts.push(geometry);
  }

  /** A smooth skin over rows of points. `round` joins the ends of each row and closes the first and last. */
  public skin(rows: V[][], hex: number | ((x: number, y: number, z: number) => number), round = false): void {
    const across = rows[0].length;
    const position: number[] = rows.flatMap((row) => row.flatMap((p) => [p.x, p.y, p.z]));
    const index: number[] = [];
    for (let r = 0; r + 1 < rows.length; r++) {
      for (let i = 0; i < (round ? across : across - 1); i++) {
        const a = r * across + i;
        const b = r * across + ((i + 1) % across);
        index.push(a, b, b + across, a, b + across, a + across);
      }
    }
    if (round) {
      for (const [row, flip] of [[0, true], [rows.length - 1, false]] as const) {
        const middle = rows[row].reduce((sum, p) => sum.add(p), v(0, 0, 0)).divideScalar(across);
        const at = position.push(middle.x, middle.y, middle.z) / 3 - 1;
        for (let i = 0; i < across; i++) {
          const a = row * across + i;
          const b = row * across + ((i + 1) % across);
          index.push(...(flip ? [at, b, a] : [at, a, b]));
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    this.add(geometry, hex);
  }

  public box(size: Point, at: Point, hex: number, lean = 0): void {
    this.add(new THREE.BoxGeometry(...size).rotateX(lean).translate(...at), hex);
  }

  public build(): THREE.BufferGeometry {
    return mergeGeometries(this.parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
  }
}

/** One cross-section of a cushion: its middle, half its width and thickness, and how far its sides stick out in front. */
interface Slice {
  y: number;
  z: number;
  wide: number;
  thick: number;
  sides?: number;
}

/** A padded shape through cross-sections. `front` is the side people lean on: up for a cushion, forward for a backrest. */
function pad(shapes: Shapes, x: number, slices: Slice[], front: (i: number) => V, hex: number, middle = hex): void {
  const AROUND = 22;
  const power = 0.4;
  const rows = slices.map((s, i) => {
    const out = front(i);
    const row: V[] = [];
    for (let k = 0; k < AROUND; k++) {
      const a = (k / AROUND) * Math.PI * 2;
      const across = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** power;
      let depth = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** power * s.thick;
      if (depth > 0) depth += (s.sides ?? 0) * (Math.abs(across) ** 4 - 0.35 * (1 - across * across));
      row.push(v(x + across * s.wide, s.y + out.y * depth, s.z + out.z * depth));
    }
    return row;
  });
  const wide = Math.max(...slices.map((s) => s.wide));
  shapes.skin(rows, (px) => (Math.abs(px - x) < wide * 0.6 ? middle : hex), true);
}

/**
 * A seat for one, or a bench with `wide` as half its width. The backrests end below the shoulders and the headrests
 * at the neck, so that people are seen from behind the car.
 */
function seat(shapes: Shapes, hips: Point, lean: number, floor: number, wide: number, bench: readonly number[] | null, trim: Trim): void {
  const [x, y, z] = hips;
  const up = v(0, Math.cos(lean), Math.sin(lean));
  const ahead = v(0, Math.sin(lean), -Math.cos(lean));
  // Behind the hips by the thickness of a body, and up along the back
  const back = (along: number, behind: number): { y: number; z: number } => ({
    y: y - 0.03 + up.y * along - ahead.y * behind,
    z: z + up.z * along - ahead.z * behind,
  });
  const sides = bench ? 0.012 : 0.04;
  const top = bench ? 0.44 : 0.47;
  const tall = (part: number, w: number, thick: number, s = sides): Slice => ({ ...back(top * part, 0.115 + thick), wide: wide * w, thick, sides: s });
  pad(
    shapes, x,
    [tall(-0.12, 0.86, 0.045), tall(-0.06, 0.95, 0.07), tall(0.1, 1, 0.075), tall(0.4, 1, 0.07), tall(0.68, bench ? 0.98 : 0.94, 0.06), tall(0.87, bench ? 0.97 : 0.78, 0.05, sides * 0.4), tall(0.97, bench ? 0.95 : 0.6, 0.038, 0), tall(1, bench ? 0.92 : 0.5, 0.024, 0)],
    () => ahead, trim.seat, trim.seatMiddle
  );
  const base = y - 0.165;
  const flat = (from: number, high: number, w: number, thick: number, s = sides): Slice => ({ y: base + high, z: z + from, wide: wide * w, thick, sides: s });
  pad(
    shapes, x,
    [flat(0.13, 0, 0.9, 0.045), flat(0.08, 0, 0.98, 0.065), flat(-0.1, 0.005, 1, 0.07), flat(-0.26, 0.02, 1, 0.07), flat(-0.38, 0.035, 0.98, 0.06, sides * 0.5), flat(-0.43, 0.035, 0.94, 0.04, 0)],
    () => v(0, 1, 0), trim.seat, trim.seatMiddle
  );
  shapes.box([wide * 1.6, Math.max(0.04, base - 0.05 - floor), 0.42], [x, (floor + base - 0.05) / 2, z - 0.13], trim.plastic);
  for (const at of bench ?? [x]) {
    // Pushed down in the back, and on two posts in front
    const high = top + (bench ? 0.045 : 0.1);
    const w = 0.115;
    const rest = (along: number, size: number, thick: number): Slice => ({ ...back(high + along, 0.135), wide: w * size, thick });
    pad(shapes, at, [rest(-0.036, 0.8, 0.014), rest(-0.026, 0.96, 0.026), rest(0, 1, 0.032), rest(0.026, 0.92, 0.026), rest(0.036, 0.76, 0.013)], () => ahead, trim.seat);
    for (const s of [-0.062, 0.062]) {
      const post = back(top + 0.035, 0.14);
      shapes.box([0.012, 0.09, 0.012], [at + s, post.y, post.z], METAL, lean);
    }
  }
}

/** Half the width of the cabin this far along it. */
function sideAt({ sides }: Cabin, z: number): number {
  for (let i = 1; i < sides.length; i++) {
    if (z <= sides[i][0]) {
      const [[z0, x0], [z1, x1]] = [sides[i - 1], sides[i]];
      return THREE.MathUtils.lerp(x0, x1, THREE.MathUtils.clamp((z - z0) / (z1 - z0), 0, 1));
    }
  }
  return sides[sides.length - 1][1];
}

function dashboard(shapes: Shapes, cabin: Cabin, wheelX: number, trim: Trim): void {
  const { front, cowl = front, dash, dashTop: top, floor } = cabin;
  const high = top - floor;
  // From under the windshield over the edge and down to where the feet go. It is bowed like the windshield above it,
  // most of all where they meet
  const profile: [z: number, y: number, bow?: number][] = [
    [cowl, top - 0.02, 0.24], [Math.max(front, cowl + 0.1), top, 0.14], [dash - 0.2, top + 0.004], [dash - 0.05, top], [dash - 0.012, top - 0.012], [dash, top - 0.04],
    [dash - 0.004, top - 0.1], [dash - 0.03, top - high * 0.24], [dash - 0.09, top - high * 0.36], [dash - 0.2, top - high * 0.47],
    [Math.min(front + 0.08, dash - 0.24), top - high * 0.52], [front, floor + 0.06], [front, floor],
  ];
  const rows: V[][] = [];
  for (let i = 0; i <= 12; i++) {
    const across = i / 6 - 1;
    rows.push(profile.map(([z, y, bow = 0.05]) => v(across * (sideAt(cabin, z) - bow * 0.3), y, z + across ** 4 * bow)));
  }
  shapes.skin(rows, (_x, y) => (y > top - high * 0.3 ? trim.plasticLight : CARPET));
  // The hood over the dials
  pad(
    shapes, wheelX,
    [-0.17, -0.12, -0.04, 0.005, 0.02].map((dz, i) => ({ y: top - 0.006, z: dash + dz, wide: [0.13, 0.16, 0.175, 0.17, 0.15][i], thick: [0.02, 0.05, 0.062, 0.058, 0.045][i] })),
    () => v(0, 1, 0), trim.plastic
  );
  shapes.box([0.29, 0.17, 0.018], [0, top - 0.01, dash + 0.014], LEATHER, -12 * RAD);
}

/** How much closer together the walls are at the floor. Wheels and air ducts are behind them there. */
const NARROWER = 0.1;

function doorsAndFloor(shapes: Shapes, cabin: Cabin, elbow: number, trim: Trim): void {
  const { front, dash, rear, floor, sill } = cabin;
  const steps = 9;
  for (const side of [-1, 1]) {
    const rows: V[][] = [];
    for (let i = 0; i <= steps; i++) {
      const z = THREE.MathUtils.lerp(front + 0.12, rear, i / steps);
      const x = sideAt(cabin, z);
      const edge = z < dash ? Math.min(sill, cabin.hood ?? sill) : sill;
      // An armrest under the window, but not in the footwells
      const rest = 0.055 * Math.sin((i / steps) * Math.PI) ** 0.6;
      const row: [number, number][] = [
        [x + 0.04, edge], [x + 0.012, edge - 0.004], [x, edge - 0.03], [x - 0.012, (edge + elbow) / 2 + 0.03], [x - 0.02, elbow + 0.035],
        [x - 0.015 - rest, elbow + 0.012], [x - 0.018 - rest, elbow - 0.02], [x - 0.03, elbow - 0.055], [x - NARROWER * 0.8, (elbow + floor) / 2], [x - NARROWER, floor],
      ];
      rows.push(row.map(([px, y]) => v(px * side, y, z)));
    }
    if (side < 0) rows.reverse();
    shapes.skin(rows, (_x, y, z) => (y > sill - 0.05 ? trim.plasticLight : z < dash || y < elbow - 0.045 ? CARPET : y < elbow + 0.045 ? trim.seat : trim.plastic));
  }
  const rows: V[][] = [];
  for (const z of [rear, (front + rear) / 2, front]) {
    const x = sideAt(cabin, z) - NARROWER;
    const row: [number, number][] = [[-x, 0], [-0.17, 0], [-0.12, 0.13], [0.12, 0.13], [0.17, 0], [x, 0]];
    rows.push(row.map(([px, y]) => v(px, floor + y, z)));
  }
  shapes.skin(rows, CARPET);
}

function shelfAndWall(shapes: Shapes, cabin: Cabin, trim: Trim): void {
  const { rear, floor, shelf } = cabin;
  const x = sideAt(cabin, rear) + 0.02;
  const top = shelf ? shelf[2] : cabin.sill + 0.12;
  // Narrower toward the top, as every car is
  const wall = [[x - NARROWER, floor], [x - NARROWER, cabin.sill - 0.25], [x, cabin.sill], [x - Math.max(0, top - cabin.sill) * 1.3, top]] as const;
  shapes.skin(wall.map(([w, y]) => [v(-w, y, rear), v(w, y, rear)]), CARPET);
  if (!shelf) return;
  const [from, to, y0, y1] = shelf;
  shapes.skin([[v(-x, y0, from), v(x, y0, from)], [v(-x * 0.92, y1, to), v(x * 0.92, y1, to)]], trim.plasticLight);
}

function consoleBetween(shapes: Shapes, cabin: Cabin, hips: Point, trim: Trim): void {
  const y = hips[1] - 0.06;
  const from = cabin.dash - 0.06;
  const to = hips[2] + 0.22;
  const row = (z: number, high: number, w: number): V[] => [
    v(-w, cabin.floor, z), v(-w, high - 0.02, z), v(-w + 0.02, high, z), v(w - 0.02, high, z), v(w, high - 0.02, z), v(w, cabin.floor, z),
  ];
  const middle = hips[2] - 0.16;
  shapes.skin(
    [row(to + 0.01, cabin.floor + 0.05, 0.085), row(to, y + 0.05, 0.085), row(middle + 0.02, y + 0.06, 0.09), row(middle, y - 0.02, 0.1), row(from + 0.16, y + 0.02, 0.11), row(from, cabin.dashTop - 0.2, 0.13)],
    (_x, high) => (high > y + 0.035 ? trim.seat : trim.plastic)
  );
  // Gear lever
  shapes.box([0.045, 0.07, 0.05], [0, y + 0.03, middle - 0.1], METAL, 0.2);
}

function steeringWheel({ wheel }: CarSeats, material: THREE.Material, trim: Trim): THREE.Object3D {
  const shapes = new Shapes();
  const r = wheel.radius;
  shapes.add(new THREE.TorusGeometry(r, 0.0155, 10, 40), LEATHER);
  for (const angle of [8, 172, 270]) {
    const spoke = new THREE.BoxGeometry(r * 0.78, angle === 270 ? 0.05 : 0.034, 0.012).translate(r * 0.58, 0, -0.012);
    shapes.add(spoke.rotateZ(angle * RAD), angle === 270 ? METAL : trim.plastic);
  }
  shapes.add(new THREE.SphereGeometry(0.066, 16, 10).scale(1, 0.82, 0.36).translate(0, 0, -0.012), LEATHER);
  const node = new THREE.Group();
  node.name = STEERING_WHEEL;
  node.position.set(...wheel.at);
  node.rotation.x = -wheel.lean * RAD;
  const mesh = new THREE.Mesh(shapes.build(), material);
  mesh.name = 'steering_wheel_rim';
  node.add(mesh);
  return node;
}

/** Dials for the driver on the left half, a map for the middle of the dashboard on the right. */
function screenPicture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#05080c';
  g.fillRect(0, 0, 256, 64);
  g.lineWidth = 4;
  for (const [x, hue] of [[34, '#8fd0ff'], [94, '#ff9a5c']] as const) {
    g.strokeStyle = '#27425a';
    g.beginPath();
    g.arc(x, 36, 21, 2.4, 7);
    g.stroke();
    g.strokeStyle = hue;
    g.beginPath();
    g.arc(x, 36, 21, 2.4, 4.6);
    g.stroke();
  }
  g.fillStyle = '#10202c';
  g.fillRect(130, 2, 124, 60);
  g.strokeStyle = '#2f5a78';
  g.lineWidth = 3;
  for (const [a, b, c, d] of [[130, 44, 254, 18], [160, 2, 186, 62], [214, 2, 226, 62], [130, 20, 176, 40]]) {
    g.beginPath();
    g.moveTo(a, b);
    g.lineTo(c, d);
    g.stroke();
  }
  g.strokeStyle = '#59b7ff';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(176, 62);
  g.lineTo(168, 34);
  g.lineTo(222, 25);
  g.stroke();
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  return picture;
}

function screens(cabin: Cabin, wheelX: number): THREE.Mesh {
  const quad = (w: number, h: number, at: Point, lean: number, half: number): THREE.BufferGeometry => {
    const g = new THREE.PlaneGeometry(w, h).rotateX(lean).translate(...at);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + half) / 2);
    return g;
  };
  const { dash, dashTop } = cabin;
  const geometry = mergeGeometries([
    quad(0.25, 0.07, [wheelX, dashTop + 0.008, dash + 0.026], -14 * RAD, 0),
    quad(0.262, 0.146, [0, dashTop - 0.008, dash + 0.025], -12 * RAD, 1),
  ])!;
  // Bright enough to glow at night, and dull in daylight
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ name: 'screen_int', map: screenPicture(), color: 0x8a8f96 }));
  mesh.name = 'screens';
  return mesh;
}

/** Everything inside a car that is only a shell. */
export function furnish(car: CarSeats): THREE.Group {
  const inside = new THREE.Group();
  inside.name = 'cabin';
  const { cabin, seats, wheel } = car;
  if (!cabin) return inside;
  const shapes = new Shapes();
  const trim = trimOf(cabin);
  const [front, rear] = car.lean;
  for (const at of seats.slice(0, 2)) seat(shapes, at, front * RAD, cabin.floor, 0.255, null, trim);
  const benches = new Map<number, number[]>();
  for (const [x, , z] of seats.slice(2)) benches.set(z, [...(benches.get(z) ?? []), x]);
  for (const [z, row] of benches) seat(shapes, [0, seats[2][1], z], rear * RAD, cabin.floor, Math.max(...row) + 0.27, row, trim);
  dashboard(shapes, cabin, wheel.at[0], trim);
  doorsAndFloor(shapes, cabin, seats[0][1] + 0.13, trim);
  shelfAndWall(shapes, cabin, trim);
  consoleBetween(shapes, cabin, seats[0], trim);
  const material = new THREE.MeshStandardMaterial({ name: 'cabin_int', vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.5, side: THREE.DoubleSide });
  cabinLight(material, 1, 1);
  const mesh = new THREE.Mesh(shapes.build(), material);
  mesh.name = 'furniture';
  inside.add(mesh, steeringWheel(car, material, trim), screens(cabin, wheel.at[0]));
  return inside;
}

/** Hangs a node where the steering wheel is, so that it can turn, and moves the model's own wheel into it. */
export function freeSteeringWheel(root: THREE.Object3D, wheel: CarSeats['wheel']): void {
  const node = new THREE.Group();
  node.position.set(...wheel.at);
  node.rotation.x = -wheel.lean * RAD;
  node.updateMatrix();
  const intoWheel = node.matrix.clone().invert();
  root.updateMatrixWorld(true);
  const intoCar = root.matrixWorld.clone().invert();
  const own = root.getObjectByName(STEERING_WHEEL);
  const size = wheel.inModel ?? wheel.radius;
  node.name = STEERING_WHEEL;
  node.scale.setScalar(wheel.radius / size);
  if (own) {
    // A part by itself already, but its axes can point anywhere
    own.name = 'steering_wheel_rim';
    intoWheel.multiply(intoCar).multiply(own.matrixWorld).decompose(own.position, own.quaternion, own.scale);
    node.add(own);
    root.add(node);
    return;
  }
  const p = new THREE.Vector3();
  const parts: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && /_int$/.test((mesh.material as THREE.Material).name)) parts.push(mesh);
  });
  for (const mesh of parts) {
    const place = intoWheel.clone().multiply(intoCar).multiply(mesh.matrixWorld);
    const at = mesh.geometry.getAttribute('position');
    const near = new Uint8Array(at.count);
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i).applyMatrix4(place);
      if (p.z > -0.075 && p.z < 0.06 && Math.hypot(p.x, p.y) < size + 0.032) near[i] = 1;
    }
    const mine = takeTriangles(mesh, (a, b, c) => near[a] + near[b] + near[c] === 3);
    if (!mine) continue;
    const part = new THREE.Mesh(mine, mesh.material);
    place.decompose(part.position, part.quaternion, part.scale);
    node.add(part);
  }
  if (node.children.length > 0) root.add(node);
}

/** Moves some of a mesh's triangles into a shape of their own that shares its points. Null when there are none. */
function takeTriangles(mesh: THREE.Mesh, mine: (a: number, b: number, c: number) => boolean): THREE.BufferGeometry | null {
  const from = mesh.geometry;
  const index = from.getIndex()!.array;
  const [taken, left]: number[][] = [[], []];
  for (let i = 0; i < index.length; i += 3) {
    (mine(index[i], index[i + 1], index[i + 2]) ? taken : left).push(index[i], index[i + 1], index[i + 2]);
  }
  if (taken.length === 0) return null;
  const Kind = index.constructor as Uint32ArrayConstructor;
  from.setIndex(new THREE.BufferAttribute(new Kind(left), 1));
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(from.attributes)) out.setAttribute(name, attribute);
  out.setIndex(new THREE.BufferAttribute(new Kind(taken), 1));
  out.boundingBox = from.boundingBox?.clone() ?? null;
  out.boundingSphere = from.boundingSphere?.clone() ?? null;
  return out;
}

/** A piece of a mesh that hangs together, and the box around it in the car's space. */
interface LoosePart {
  box: THREE.Box3;
  points: number;
}
type Choice = (parts: LoosePart[]) => LoosePart[];

/** The part whose box has its middle here, on both sides of the car. The largest, if several share a middle. */
export function around(...middles: readonly Point[]): Choice {
  const p = new THREE.Vector3();
  return (parts) =>
    middles.flatMap(([x, y, z]) =>
      (x === 0 ? [1] : [1, -1]).flatMap((side) => {
        let best: LoosePart[] = [];
        let [near, most] = [0.045, 0];
        for (const part of parts) {
          part.box.getCenter(p);
          const off = Math.hypot(p.x - x * side, p.y - y, p.z - z);
          if (off < near - 0.008 || (off < near + 0.008 && part.points > most)) [best, near, most] = [[part], off, part.points];
        }
        return best;
      })
    );
}

/** Every part that is completely inside a box as wide as the cabin, from one corner to the other. */
export function between([y0, z0]: readonly [number, number], [y1, z1]: readonly [number, number]): Choice {
  const room = new THREE.Box3(v(-0.73, y0, z0), v(0.73, y1, z1));
  return (parts) => parts.filter((part) => room.containsBox(part.box));
}

/** Takes loose parts of a car out of the mesh they are in. */
export function takeParts(root: THREE.Object3D, material: string, choose: Choice): THREE.Mesh[] {
  root.updateMatrixWorld(true);
  const intoCar = root.matrixWorld.clone().invert();
  const found: THREE.Mesh[] = [];
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && (mesh.material as THREE.Material).name === material) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    const at = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex()!.array;
    // Points that share a triangle belong together
    const part = Uint32Array.from({ length: at.count }, (_, i) => i);
    const first = (i: number): number => {
      while (part[i] !== i) i = part[i] = part[part[i]];
      return i;
    };
    for (let i = 0; i < index.length; i += 3) {
      part[first(index[i])] = first(index[i + 1]);
      part[first(index[i + 1])] = first(index[i + 2]);
    }
    const parts = new Map<number, LoosePart>();
    const place = intoCar.clone().multiply(mesh.matrixWorld);
    const p = new THREE.Vector3();
    for (let i = 0; i < at.count; i++) {
      const id = first(i);
      let entry = parts.get(id);
      if (!entry) parts.set(id, (entry = { box: new THREE.Box3(), points: 0 }));
      entry.box.expandByPoint(p.fromBufferAttribute(at, i).applyMatrix4(place));
      entry.points++;
    }
    const picked = new Set(choose([...parts.values()]));
    const mine = takeTriangles(mesh, (a) => picked.has(parts.get(first(a))!));
    if (!mine) continue;
    const taken = new THREE.Mesh(mine, mesh.material);
    taken.position.copy(mesh.position);
    taken.quaternion.copy(mesh.quaternion);
    taken.scale.copy(mesh.scale);
    mesh.parent!.add(taken);
    found.push(taken);
  }
  return found;
}

/**
 * Tinted window glass. It lets the inside be seen from straight ahead and mirrors the sky more the flatter one
 * looks at it. The simplest graphics level has no picture of the sky to mirror, so there its colors do.
 */
export function windowGlass(): THREE.MeshStandardMaterial {
  const glass = new THREE.MeshStandardMaterial({
    name: 'glass',
    color: 0x0a0e12,
    roughness: 0.045,
    metalness: 0,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    envMapIntensity: 1.6,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      vec3 toEye = normalize( vViewPosition );
      float slant = 1.0 - abs( dot( normal, toEye ) );
      float mirror = 0.05 + 0.95 * slant * slant * slant * slant * slant;
      vec3 shine = totalSpecular;
      #if NUM_HEMI_LIGHTS > 0
        // A roof mirrors less than it should, or nobody could be seen through it from behind the car
        float lid = smoothstep( 0.94, 0.98, abs( dot( normal, hemisphereLights[ 0 ].direction ) ) );
        mirror *= 1.0 - 0.65 * lid;
        shine *= 1.0 - 0.65 * lid;
      #endif
      #if ! defined( USE_ENVMAP ) && NUM_HEMI_LIGHTS > 0
        vec3 bounce = reflect( - toEye, normal );
        float high = dot( bounce, hemisphereLights[ 0 ].direction );
        #ifdef USE_FOG
          vec3 low = fogColor;
        #else
          vec3 low = hemisphereLights[ 0 ].skyColor;
        #endif
        vec3 sky = high > 0.0 ? mix( low, hemisphereLights[ 0 ].skyColor * 1.2, min( 1.0, high * 1.6 ) ) : mix( low, min( hemisphereLights[ 0 ].groundColor, vec3( 0.06 ) ), min( 1.0, - high * 6.0 ) );
        shine += sky * mirror * 1.5;
      #endif
      float cover = 1.0 - ( 1.0 - diffuseColor.a ) * ( 1.0 - mirror );
      outgoingLight = ( totalDiffuse * diffuseColor.a + shine ) / cover;
      diffuseColor.a = cover;
      #include <opaque_fragment>`
    );
  };
  return glass;
}

/**
 * Some light of its own for whatever is inside a car: from dials and screens at night, and by day what comes in
 * through the windows. `night` and `day` say how much. People get more of it than the seats, because they are what
 * one looks for in there.
 */
export function cabinLight(material: THREE.MeshStandardMaterial, night: number, day: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.ownLight = { value: new THREE.Vector2(night, day) };
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 ownLight;').replace(
      '#include <lights_fragment_end>',
      /* glsl */ `#include <lights_fragment_end>
      #if NUM_HEMI_LIGHTS > 0
        float daylight = smoothstep( 0.06, 0.2, dot( hemisphereLights[ 0 ].skyColor, vec3( 1.0 ) ) );
        float fromAbove = 0.65 + 0.35 * dot( geometryNormal, hemisphereLights[ 0 ].direction );
        vec3 own = mix( ownLight.x * vec3( 1.2, 1.03, 0.84 ), ownLight.y * vec3( 1.7, 1.75, 1.8 ), daylight );
        reflectedLight.indirectDiffuse += fromAbove * own * BRDF_Lambert( material.diffuseColor );
      #endif`
    );
  };
}

/**
 * Paint is only on the outside: what faces into the cabin is dark trim. Paint that faces up only counts between
 * the dashboard and the last seats, since the hood and the trunk lid face up too, right next to the glass.
 */
export function lineCabin(paint: THREE.MeshPhysicalMaterial, painted: THREE.Object3D, root: THREE.Object3D, cabin: Cabin): void {
  root.updateMatrixWorld(true);
  const toCar = { value: root.matrixWorld.clone().invert().multiply(painted.matrixWorld) };
  const wide = Math.max(...cabin.sides.map(([, x]) => x)) + 0.07;
  const inside = { value: new THREE.Vector4(cabin.dash - 0.25, cabin.rearWindow ?? cabin.rear, wide, cabin.sill + 0.28) };
  const seats = { value: new THREE.Vector2(cabin.dash, cabin.rear + 0.1) };
  paint.needsUpdate = true; // it was on the simple car that is shown while the model loads
  paint.onBeforeCompile = (shader) => {
    shader.uniforms.toCar = toCar;
    shader.uniforms.inside = inside;
    shader.uniforms.seats = seats;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 toCar;\nvarying vec3 vCar;\nvarying vec3 vCarNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = ( toCar * vec4( position, 1.0 ) ).xyz;\nvCarNormal = normalize( mat3( toCar ) * normal );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 inside;\nuniform vec2 seats;\nvarying vec3 vCar;\nvarying vec3 vCarNormal;')
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec3 middle = normalize( vec3( - vCar.x, inside.w - vCar.y, 0.0 ) );
        vec3 faces = normalize( vCarNormal ) * ( gl_FrontFacing ? 1.0 : - 1.0 );
        float lined = step( inside.x, vCar.z ) * step( vCar.z, inside.y ) * step( abs( vCar.x ), inside.z ) * step( 0.12, dot( faces, middle ) )
          * max( step( faces.y, 0.35 ), step( seats.x, vCar.z ) * step( vCar.z, seats.y ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.016 ), lined );`
      )
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - lined;\nroughnessFactor = mix( roughnessFactor, 0.9, lined );')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - lined;\n#endif');
  };
}
