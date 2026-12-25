import * as THREE from 'three';
import { nextPaint } from './startup';

/**
 * Light copies of the detailed vehicles, for when friends drive them. The real ones have up to 350,000
 * triangles in fifty meshes, which a phone draws once without trouble, but not six times. A copy has about a
 * tenth of that in nine meshes, and a few meters away it takes a close look to tell them apart.
 */

/** Parts that move by themselves, by their names in the model (see garageCars.ts). */
const MOVING = /^(wheel_(fl|fr|rl|rr|f|r)|steer|steering_wheel|crank|pedal_[lr])$/;
/** Empty nodes that say where people touch the vehicle. */
const TOUCHED = /^(seat|grip|foot)_/;
/** A sticker with more triangles than this is something else (it is left out). */
const STICKER = 1000;

/** Materials that every car has of its own, see buildGarageCar(). */
const OWN = /^(paint|glass|tail|head)$/;
/** Pictures are only looked at to find out what color a spot is. */
const SAMPLE = 128;
/** Milliseconds of work between two frames, and as a share of the frame where frames take long anyway. */
const SLICE = 4;
const SHARE = 0.15;
/** Numbers kept for each point: position, normal, color, metalness, roughness, how many were joined. */
const STRIDE = 12;

/** Everything without a material of the car's own. Colors, metalness and roughness are in its points. */
export const LIGHT_REST = new THREE.MeshStandardMaterial({ name: 'rest', vertexColors: true, side: THREE.DoubleSide });

interface Pixels {
  data: Uint8ClampedArray;
  /** From a point's place on the picture as the model has it to where that is in the picture. */
  place: THREE.Matrix3;
}

const linear = Float32Array.from({ length: 256 }, (_, i) => new THREE.Color().setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r);
const pixel = (v: number): number => Math.min(SAMPLE - 1, Math.floor((v - Math.floor(v)) * SAMPLE));

/** A picture's colors, small. Null when it cannot be read. */
function pixelsOf(map: THREE.Texture): Pixels | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SAMPLE;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  try {
    g.drawImage(map.image as CanvasImageSource, 0, 0, SAMPLE, SAMPLE);
    map.updateMatrix();
    return { data: g.getImageData(0, 0, SAMPLE, SAMPLE).data, place: map.matrix };
  } catch {
    return null;
  }
}

/** Pauses for the next frame whenever it has worked long enough. */
class Pace {
  private since = performance.now();
  private slice = SLICE;

  public async rest(): Promise<void> {
    const now = performance.now();
    if (now - this.since < this.slice) return;
    await nextPaint();
    this.since = performance.now();
    this.slice = Math.max(SLICE, (this.since - now) * SHARE);
  }
}

/** Collects the triangles that end up in one mesh, joining points that are close together. */
class Piece {
  private readonly cells = new Map<number, number>();
  private readonly seen = new Set<number>();
  private readonly sums: number[] = [];
  private readonly corners: number[] = [];
  private points = 0;

  /**
   * `cell` is how close points have to be to become one (m), or 0 to leave them all. With `sides`, only points
   * that face the same way are joined, which keeps the edges of the bodywork crisp.
   */
  public async add(mesh: THREE.Mesh, toPart: THREE.Matrix4, cell: number, sides: boolean, pixels: Pixels | null, pace: Pace): Promise<void> {
    const { attributes, index } = mesh.geometry;
    const { position, normal, uv, color } = attributes as Record<string, THREE.BufferAttribute | undefined>;
    if (!position || !normal) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const turn = new THREE.Matrix3().getNormalMatrix(toPart);
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const t = new THREE.Vector2();
    const joined = new Uint32Array(position.count);
    const { sums, cells } = this;
    for (let i = 0; i < position.count; i++) {
      if ((i & 1023) === 1023) await pace.rest();
      p.fromBufferAttribute(position, i).applyMatrix4(toPart);
      n.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      let at: number | undefined;
      if (cell > 0) {
        const facing = sides ? (n.x > 0 ? 1 : 0) | (n.y > 0 ? 2 : 0) | (n.z > 0 ? 4 : 0) : 0;
        const [x, y, z] = [Math.round(p.x / cell) + 128, Math.round(p.y / cell) + 64, Math.round(p.z / cell) + 128];
        const key = (x & 255) | ((y & 255) << 8) | ((z & 255) << 16) | (facing << 24);
        at = cells.get(key);
        if (at === undefined) cells.set(key, this.points);
      }
      if (at === undefined) {
        at = this.points++;
        for (let k = 0; k < STRIDE; k++) sums.push(0);
      }
      joined[i] = at;
      let { r, g, b } = mat.color;
      if (color && mat.vertexColors) {
        r *= color.getX(i);
        g *= color.getY(i);
        b *= color.getZ(i);
      }
      if (pixels && uv) {
        t.fromBufferAttribute(uv, i).applyMatrix3(pixels.place);
        const px = (pixel(t.y) * SAMPLE + pixel(t.x)) * 4;
        r *= linear[pixels.data[px]];
        g *= linear[pixels.data[px + 1]];
        b *= linear[pixels.data[px + 2]];
      }
      const o = at * STRIDE;
      sums[o] += p.x;
      sums[o + 1] += p.y;
      sums[o + 2] += p.z;
      sums[o + 3] += n.x;
      sums[o + 4] += n.y;
      sums[o + 5] += n.z;
      sums[o + 6] += r;
      sums[o + 7] += g;
      sums[o + 8] += b;
      sums[o + 9] += mat.metalness ?? 0;
      sums[o + 10] += mat.roughness ?? 1;
      sums[o + 11]++;
    }
    const corner = (i: number): number => joined[index ? index.getX(i) : i];
    for (let i = 0; i < corners(mesh.geometry); i += 3) {
      if ((i & 3071) === 3069) await pace.rest();
      const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
      if (a === b || b === c || a === c) continue;
      if (cell > 0) {
        // Layers of cloth and sheet metal become the same triangle many times over
        const [least, most] = [Math.min(a, b, c), Math.max(a, b, c)];
        const key = (least * 131072 + (a + b + c - least - most)) * 131072 + most;
        if (this.seen.has(key)) continue;
        this.seen.add(key);
      }
      this.corners.push(a, b, c);
    }
  }

  /** With `colors`, for LIGHT_REST. */
  public shape(colors: boolean): THREE.BufferGeometry {
    const { sums, points } = this;
    const position = new Float32Array(points * 3);
    const normal = new Int8Array(points * 4);
    const color = new Uint8Array(colors ? points * 4 : 0);
    const shine = new Uint8Array(colors ? points * 4 : 0);
    const byte = (v: number): number => Math.round(Math.min(1, v) * 255);
    for (let i = 0; i < points; i++) {
      const o = i * STRIDE;
      const share = 1 / sums[o + 11];
      const length = Math.hypot(sums[o + 3], sums[o + 4], sums[o + 5]) || 1;
      for (let k = 0; k < 3; k++) {
        position[i * 3 + k] = sums[o + k] * share;
        normal[i * 4 + k] = Math.round((sums[o + 3 + k] / length) * 127);
        if (colors) color[i * 4 + k] = byte(sums[o + 6 + k] * share);
      }
      if (!colors) continue;
      color[i * 4 + 3] = 255;
      shine[i * 4] = byte(sums[o + 9] * share);
      shine[i * 4 + 1] = byte(sums[o + 10] * share);
    }
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.BufferAttribute(position, 3));
    shape.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    if (colors) {
      shape.setAttribute('color', new THREE.BufferAttribute(color, 4, true));
      shape.setAttribute('shine', new THREE.BufferAttribute(shine, 4, true));
    }
    shape.setIndex(new THREE.BufferAttribute(points > 65535 ? new Uint32Array(this.corners) : new Uint16Array(this.corners), 1));
    shape.computeBoundingSphere();
    return shape;
  }
}

/** The moving parts and touch points of a model, one inside the other as they are there, without anything to see. */
function bones(from: THREE.Object3D, parts: Map<THREE.Object3D, THREE.Object3D>): THREE.Object3D {
  const root = new THREE.Group();
  root.name = from.name;
  Object.assign(root.userData, from.userData);
  parts.set(from, root);
  const visit = (node: THREE.Object3D, above: THREE.Object3D, into: THREE.Object3D): void => {
    let [part, bone] = [above, into];
    if (MOVING.test(node.name) || TOUCHED.test(node.name)) {
      part = node;
      bone = new THREE.Group();
      bone.name = node.name;
      above.matrixWorld.clone().invert().multiply(node.matrixWorld).decompose(bone.position, bone.quaternion, bone.scale);
      into.add(bone);
      parts.set(node, bone);
    }
    for (const child of node.children) visit(child, part, bone);
  };
  for (const child of from.children) visit(child, from, root);
  return root;
}

const corners = (shape: THREE.BufferGeometry): number => shape.index?.count ?? shape.attributes.position.count;

/** The part of the model that something in it moves with. */
export function partOf(node: THREE.Object3D, model: THREE.Object3D): THREE.Object3D {
  let part = node;
  while (part !== model && !MOVING.test(part.name) && part.parent) part = part.parent;
  return part;
}

/**
 * Makes the light copy, a few milliseconds at a time between frames. It has the same parts by the same names
 * and the same names for the materials, so buildGarageCar() puts it together just like the real one.
 */
export async function lightCopy(model: THREE.Object3D, cell: number): Promise<THREE.Group> {
  model.updateMatrixWorld(true);
  const parts = new Map<THREE.Object3D, THREE.Object3D>();
  const copy = bones(model, parts) as THREE.Group;
  const meshes: THREE.Mesh[] = [];
  model.traverse((node) => (node as THREE.Mesh).isMesh && meshes.push(node as THREE.Mesh));

  const pieces = new Map<string, { bone: THREE.Object3D; material: THREE.Material; piece: Piece }>();
  const pictures = new Map<THREE.Texture, Pixels | null>();
  const toPart = new THREE.Matrix4();
  const pace = new Pace();
  for (const mesh of meshes) {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.name === 'lens') continue; // clear covers over the lamps
    const part = partOf(mesh, model);
    toPart.copy(part.matrixWorld).invert().multiply(mesh.matrixWorld);
    const look = OWN.test(mat.name) ? mat.name : null;
    if (!look && (mat.transparent || mat.alphaTest > 0)) {
      // Lettering and badges with see-through edges stay as they are
      if (corners(mesh.geometry) > STICKER * 3) continue;
      const sticker = new THREE.Mesh(mesh.geometry, mat);
      toPart.decompose(sticker.position, sticker.quaternion, sticker.scale);
      parts.get(part)!.add(sticker);
      continue;
    }
    // The light bar of the police car flashes, so it stays by itself too
    const own = look ?? (mat.name.startsWith('siren_') ? mat.name : null);
    const key = `${part.id} ${own}`;
    let entry = pieces.get(key);
    if (!entry) {
      const material = look ? new THREE.MeshStandardMaterial({ name: look }) : own ? mat : LIGHT_REST;
      pieces.set(key, (entry = { bone: parts.get(part)!, material, piece: new Piece() }));
    }
    const { map } = mat;
    if (map && !own && !pictures.has(map)) pictures.set(map, pixelsOf(map));
    // Seats and dashboards are behind glass
    const size = mat.name.endsWith('_int') ? cell * 1.7 : cell;
    await entry.piece.add(mesh, toPart, size, own !== null, (map && !own && pictures.get(map)) || null, pace);
  }
  for (const { bone, material, piece } of pieces.values()) {
    await pace.rest();
    bone.add(new THREE.Mesh(piece.shape(material === LIGHT_REST), material));
  }
  return copy;
}
