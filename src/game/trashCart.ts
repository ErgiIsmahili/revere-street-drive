import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { snowHold } from './groundCover';

/**
 * What people in Revere put out for the garbage truck: the blue cart with the seal of the city that everybody got
 * (65 gallons), and the brown bin for recycling next to it. Made by code. Their front looks toward -z.
 */

const BLUE = 0x1c4a94;
const DARK = 0x12305f;
const BLACK = 0x17191b;
const BROWN = 0x5d3f2a;

/** Where the lid of the cart is hinged. */
export const HINGE = { up: 1.0, back: 0.3 };

function painted(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  const color = new THREE.Color(hex);
  const n = out.getAttribute('position').count;
  const list = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(list, i * 3);
  return out.setAttribute('color', new THREE.BufferAttribute(list, 3));
}

/** Walls around a rounded box that gets wider: for each height half its width, where its front and back are, and how round it is. */
function walls(rows: readonly (readonly [up: number, half: number, front: number, back: number, round: number])[], inward = false): THREE.BufferGeometry {
  const EACH = 3;
  const around = 4 * (EACH + 1);
  const at: number[] = [];
  for (const [y, half, front, back, r] of rows) {
    const corners = [[half - r, back - r, 0], [-half + r, back - r, 1], [-half + r, front + r, 2], [half - r, front + r, 3]];
    for (const [x, z, k] of corners) for (let i = 0; i <= EACH; i++) {
      const a = ((k + i / EACH) * Math.PI) / 2;
      at.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
    }
  }
  const index: number[] = [];
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < around; i++) {
    const [a, b] = [j * around + i, j * around + ((i + 1) % around)];
    const [c, d] = [a + around, b + around];
    index.push(...(inward ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
/** A flat lid or floor with the same outline. */
function flat(y: number, half: number, front: number, back: number, r: number, down = false): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const [x0, x1, z0, z1] = [-half, half, front, back];
  shape.moveTo(x0 + r, z0).lineTo(x1 - r, z0).quadraticCurveTo(x1, z0, x1, z0 + r).lineTo(x1, z1 - r).quadraticCurveTo(x1, z1, x1 - r, z1).lineTo(x0 + r, z1).quadraticCurveTo(x0, z1, x0, z1 - r).lineTo(x0, z0 + r).quadraticCurveTo(x0, z0, x0 + r, z0);
  const g = new THREE.ShapeGeometry(shape, 3).rotateX(Math.PI / 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, y);
  // Turned that way it looks down
  if (!down) {
    const index = g.index!;
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      index.setX(i, index.getX(i + 1));
      index.setX(i + 1, a);
    }
  }
  g.computeVertexNormals();
  return g;
}

const box = (hex: number, [x, y, z]: readonly number[], [w, h, d]: readonly number[]): THREE.BufferGeometry => painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);

function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return out;
}

export interface CartShapes {
  cart: THREE.BufferGeometry;
  /** Around its hinge. */
  lid: THREE.BufferGeometry;
  bin: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

export function buildCarts(): CartShapes {
  const body: THREE.BufferGeometry[] = [
    painted(walls([[0.05, 0.215, -0.24, 0.2, 0.05], [0.1, 0.225, -0.25, 0.21, 0.05], [0.82, 0.27, -0.31, 0.27, 0.06], [0.83, 0.295, -0.335, 0.295, 0.06], [0.98, 0.3, -0.34, 0.3, 0.06]]), BLUE),
    painted(flat(0.05, 0.215, -0.24, 0.2, 0.05, true), DARK),
    // Dark inside, for when it is open
    painted(walls([[0.7, 0.25, -0.29, 0.25, 0.05], [0.98, 0.285, -0.325, 0.285, 0.05]], true), 0x0b1c38),
    painted(flat(0.7, 0.25, -0.29, 0.25, 0.05), 0x0b1c38),
    painted(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 8).rotateZ(Math.PI / 2).translate(0, 0.98, 0.395), DARK),
    painted(new THREE.CylinderGeometry(0.014, 0.014, 0.56, 6).rotateZ(Math.PI / 2).translate(0, 0.12, 0.23), BLACK),
    // What the truck lifts it by
    painted(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 6).rotateZ(Math.PI / 2).translate(0, 0.5, -0.31), DARK),
    box(DARK, [0, 0.62, -0.3], [0.4, 0.05, 0.04]),
  ];
  for (const s of [-1, 1]) {
    body.push(box(DARK, [s * 0.23, 0.97, 0.345], [0.03, 0.045, 0.12]));
    body.push(painted(new THREE.CylinderGeometry(0.125, 0.125, 0.055, 14).rotateZ(Math.PI / 2).translate(s * 0.265, 0.125, 0.23), BLACK));
    body.push(painted(new THREE.CylinderGeometry(0.055, 0.055, 0.062, 10).rotateZ(Math.PI / 2).translate(s * 0.265, 0.125, 0.23), DARK));
    // The seal of the city: a ring and a shield, too far away to read
    const seal = (r: number, hex: number, out: number, sides = 18): THREE.BufferGeometry => painted(new THREE.CircleGeometry(r, sides).rotateY((s * Math.PI) / 2).rotateZ(s * -0.062).translate(s * (0.255 + out), 0.58, -0.02), hex);
    body.push(seal(0.1, 0xe9edf2, 0.004), seal(0.082, BLUE, 0.006), seal(0.05, 0xe9edf2, 0.008, 5));
  }
  const lid = [
    painted(walls([[-0.012, 0.31, -0.665, 0.03, 0.06], [0.02, 0.315, -0.67, 0.035, 0.06], [0.055, 0.285, -0.64, 0.0, 0.08], [0.068, 0.2, -0.56, -0.09, 0.08]]), BLUE),
    painted(flat(0.068, 0.2, -0.56, -0.09, 0.08), BLUE),
    painted(flat(-0.012, 0.31, -0.665, 0.03, 0.06, true), DARK),
    box(BLUE, [0, 0.0, -0.685], [0.24, 0.03, 0.05]),
  ];
  const bin = [
    painted(walls([[0.02, 0.19, -0.15, 0.15, 0.03], [0.3, 0.225, -0.18, 0.18, 0.04], [0.31, 0.25, -0.2, 0.2, 0.04], [0.345, 0.25, -0.2, 0.2, 0.04]]), BROWN),
    painted(walls([[0.2, 0.2, -0.16, 0.16, 0.03], [0.345, 0.235, -0.185, 0.185, 0.04]], true), 0x3c281a),
    painted(flat(0.24, 0.21, -0.17, 0.17, 0.03), 0x8b7a5e),
    // Flat boxes, a newspaper, bottles
    painted(new THREE.BoxGeometry(0.3, 0.36, 0.025).rotateX(0.24).rotateY(0.2).translate(-0.03, 0.36, 0.09), 0xa98a5f),
    painted(new THREE.BoxGeometry(0.26, 0.27, 0.02).rotateX(0.16).rotateY(-0.15).translate(0.05, 0.34, 0.02), 0xb89a70),
    painted(new THREE.BoxGeometry(0.2, 0.05, 0.13).rotateY(0.4).translate(-0.08, 0.3, -0.08), 0xd6d5cf),
    painted(new THREE.CylinderGeometry(0.034, 0.038, 0.2, 8).rotateX(0.5).translate(0.12, 0.35, -0.09), 0xdfe6ea),
    painted(new THREE.CylinderGeometry(0.03, 0.03, 0.19, 8).rotateZ(0.7).translate(0.04, 0.35, -0.11), 0x2f6b3f),
  ];
  const material = snowHold(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0 }), 1);
  return { cart: join(body), lid: join(lid), bin: join(bin), material };
}
