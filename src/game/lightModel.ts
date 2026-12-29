import * as THREE from 'three';
import { type Light, type Loss, type Surface, simplify } from './simplify';
import { nextPaint } from './startup';

/**
 * Light copies of the detailed vehicles, for when friends drive them. The real ones have up to 350,000
 * triangles in fifty meshes, which a phone draws once without trouble, but not six times. A copy has about a
 * tenth of that in ten meshes, and from a few steps away nobody can tell them apart.
 */

/** Parts that move by themselves, by their names in the model (see garageCars.ts). */
const MOVING = /^(wheel_(fl|fr|rl|rr|f|r)|caliper_f[lr]|steer|steering_wheel|crank|pedal_[lr]|cog)$/;
/** Empty nodes that say where people touch the vehicle. */
const TOUCHED = /^(seat|grip|foot)_/;
/** A sticker with more triangles than this is something else (it is left out). */
const STICKER = 1000;

/** What may be lost of the shell, where the sky mirrors every dent, of everything else outside, and behind glass (m). */
const SHELL: Loss = { off: 0.0015, least: 0.02 };
const OUTSIDE: Loss = { off: 0.0035, least: 0.02 };
const INSIDE: Loss = { off: 0.009, least: 0.04 };

/** Materials that every car has of its own, see buildGarageCar(). */
const OWN = /^(paint|glass|tail|head)$/;
/** Pictures are only looked at to find out what color a spot is. */
const SAMPLE = 128;
/** Milliseconds of work between two frames, and as a share of the frame where frames take long anyway. */
const SLICE = 4;
const SHARE = 0.15;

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

  public rest(): void | Promise<void> {
    const now = performance.now();
    if (now - this.since < this.slice) return;
    return nextPaint().then(() => {
      this.since = performance.now();
      this.slice = Math.max(SLICE, (this.since - now) * SHARE);
    });
  }
}

/** A mesh as plain numbers, where it is in the part it moves with. */
function surfaceOf({ geometry }: THREE.Mesh, toPart: THREE.Matrix4): Surface | null {
  const { position: at, normal: facing } = geometry.attributes;
  if (!at || !facing) return null;
  const turn = new THREE.Matrix3().getNormalMatrix(toPart);
  const v = new THREE.Vector3();
  const position = new Float32Array(at.count * 3);
  const normal = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    v.fromBufferAttribute(at, i).applyMatrix4(toPart).toArray(position, i * 3);
    v.fromBufferAttribute(facing, i).applyMatrix3(turn).normalize().toArray(normal, i * 3);
  }
  const index = geometry.index ? Uint32Array.from(geometry.index.array) : Uint32Array.from({ length: at.count }, (_, i) => i);
  return { position, normal, index };
}

/** Collects what ends up in one mesh. */
class Piece {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly shine: number[] = [];
  private readonly corners: number[] = [];

  /** `pixels` is the picture on it, for its colors. */
  public add({ position }: Surface, { index, facing }: Light, mesh: THREE.Mesh, pixels: Pixels | null): void {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const { uv, color } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute | undefined>;
    const byte = (v: number): number => Math.round(Math.min(1, v) * 255);
    const shine = [byte(mat.metalness ?? 0), byte(mat.roughness ?? 1), 0, 0];
    const t = new THREE.Vector2();
    /** Points by their number and the way they face, since corners in one place can face several ways. */
    const known = new Map<number, number>();
    for (let c = 0; c < index.length; c++) {
      const i = index[c];
      const [nx, ny, nz] = [facing[c * 3], facing[c * 3 + 1], facing[c * 3 + 2]].map((n) => Math.round(n * 127));
      const key = ((i * 256 + nx + 128) * 256 + ny + 128) * 256 + nz + 128;
      let at = known.get(key);
      if (at === undefined) {
        known.set(key, (at = this.position.length / 3));
        for (let k = 0; k < 3; k++) this.position.push(position[i * 3 + k]);
        this.normal.push(nx, ny, nz, 0);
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
        this.color.push(byte(r), byte(g), byte(b), 255);
        this.shine.push(...shine);
      }
      this.corners.push(at);
    }
  }

  /** With `colors`, for LIGHT_REST. */
  public shape(colors: boolean): THREE.BufferGeometry {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.position), 3));
    shape.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.normal), 4, true));
    if (colors) {
      shape.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.color), 4, true));
      shape.setAttribute('shine', new THREE.BufferAttribute(new Uint8Array(this.shine), 4, true));
    }
    const { corners } = this;
    shape.setIndex(new THREE.BufferAttribute(this.position.length / 3 > 65535 ? new Uint32Array(corners) : new Uint16Array(corners), 1));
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
export async function lightCopy(model: THREE.Object3D): Promise<THREE.Group> {
  model.updateMatrixWorld(true);
  const parts = new Map<THREE.Object3D, THREE.Object3D>();
  const copy = bones(model, parts) as THREE.Group;
  const meshes: THREE.Mesh[] = [];
  model.traverse((node) => (node as THREE.Mesh).isMesh && meshes.push(node as THREE.Mesh));

  const pieces = new Map<string, { bone: THREE.Object3D; material: THREE.Material; piece: Piece }>();
  const pictures = new Map<THREE.Texture, Pixels | null>();
  const toPart = new THREE.Matrix4();
  const pace = new Pace();
  const rest = (): void | Promise<void> => pace.rest();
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
    const surface = surfaceOf(mesh, toPart);
    if (!surface) continue;
    await rest();
    const left = await simplify(surface, /^(paint|glass)/.test(mat.name) ? SHELL : mat.name.endsWith('_int') ? INSIDE : OUTSIDE, rest);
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
    entry.piece.add(surface, left, mesh, (map && !own && pictures.get(map)) || null);
  }
  for (const { bone, material, piece } of pieces.values()) {
    await rest();
    bone.add(new THREE.Mesh(piece.shape(material === LIGHT_REST), material));
  }
  return copy;
}
