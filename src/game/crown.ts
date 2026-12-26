import * as THREE from 'three';

const POINTS = 7;
/** Around the head and up to the tips (m). */
const RADIUS = 0.108;
const BAND = 0.045;
const TIPS = 0.075;
/** On top of the hair, from the 'Head' joint (m). */
export const CROWN_Y = 0.165;

let shape: THREE.BufferGeometry | null = null;
let gold: THREE.MeshStandardMaterial | null = null;

/** A plain gold band with points, for whoever has just won the court. It goes on the 'Head' joint. */
export function buildCrown(): THREE.Mesh {
  if (!shape) {
    const at: number[] = [];
    const n = POINTS * 2;
    const ring = (i: number, up: number, out: number): void => {
      const a = (i / n) * Math.PI * 2;
      at.push(Math.sin(a) * out, up, Math.cos(a) * out * 1.12);
    };
    for (let i = 0; i < n; i++) {
      const [here, next] = [i % 2 === 0 ? BAND + TIPS : BAND, i % 2 === 0 ? BAND : BAND + TIPS];
      const wide = (up: number): number => RADIUS + up * 0.18;
      ring(i, 0, RADIUS);
      ring(i + 1, 0, RADIUS);
      ring(i + 1, next, wide(next));
      ring(i, 0, RADIUS);
      ring(i + 1, next, wide(next));
      ring(i, here, wide(here));
    }
    shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    shape.computeVertexNormals();
    gold = new THREE.MeshStandardMaterial({ color: 0xf2b632, metalness: 0.75, roughness: 0.32, emissive: 0x5a3a05, side: THREE.DoubleSide });
  }
  const crown = new THREE.Mesh(shape, gold!);
  crown.castShadow = true;
  crown.position.set(0, CROWN_Y, 0.012);
  crown.rotation.x = -0.1;
  return crown;
}
