import * as THREE from 'three';
import { snapToNearestRoad } from '../data/revereCity';
import { CAR_BODIES } from './carModels';
import type { GameContext } from './context';

/** Meters from the camera to the person. */
export const AWAY = 2.9;

/** A place to stand, and which way from there the camera is. */
export interface Mark {
  x: number;
  y: number;
  z: number;
  toCamera: number;
}

/** The same, as seen from the car: meters ahead of its middle and to its left, and radians to the left of where it points. */
export interface Spot {
  ahead: number;
  left: number;
  toCamera: number;
}

export const headingTo = (dx: number, dz: number): number => Math.atan2(dx, -dz);

export function nextToCar({ car, world }: GameContext, { ahead, left, toCamera }: Spot): Mark {
  const [fx, fz] = [Math.sin(car.heading), -Math.cos(car.heading)];
  const [x, z] = [car.x + fx * ahead + fz * left, car.z + fz * ahead - fx * left];
  return { x, y: world.getWalkSurfaceY(x, z, car.y), z, toCamera: car.heading - toCamera };
}

/** Somewhere to look at the player's character: where they stand, or next to their car, with room, light and a clear view. */
export function findPlace(ctx: GameContext, ignore: THREE.Object3D): Mark {
  const marks = candidates(ctx);
  const hidden = covered(ctx, marks, ignore);
  let best = 0;
  for (let i = 1; i < marks.length; i++) if (hidden[i] < hidden[best] - 0.04) best = i;
  return marks[best];
}

/** Places worth a look, the best first. */
function candidates(ctx: GameContext): Mark[] {
  const { car, player, world } = ctx;
  const { collider } = world;
  const sun = sunHeading(ctx);
  const found: { mark: Mark; score: number }[] = [];
  const consider = (mark: Mark, bonus: number): void => {
    const { x, z, toCamera } = mark;
    let score = bonus + (sun === null ? 0 : 0.8 * Math.cos(toCamera - sun));
    if (collider.touches(x, z, 0.35)) score -= 4;
    for (const d of [1, 2, AWAY]) if (collider.touches(x + Math.sin(toCamera) * d, z - Math.cos(toCamera) * d, 0.3)) score -= 2;
    if (world.parkedCars.some((p) => Math.abs(p.x - x) < 2 && Math.hypot(p.x - x, p.z - z) < 2)) score -= 2;
    found.push({ mark, score });
  };
  if (player.active) {
    const { x, y, z, heading } = player;
    for (let turn = 0; turn < Math.PI * 2 - 0.1; turn += Math.PI / 6) consider({ x, y, z, toCamera: heading + turn }, 0.7 * Math.cos(turn));
  } else {
    const { length, width } = CAR_BODIES[car.getModelId()];
    // In front of a corner of the car first, then next to it, then behind
    for (const [ahead, side, turns, bonus] of [
      [length / 2 + 1.04, width / 2 + 0.68, [0.31, 0.6, 0, 1], 1],
      [0.5, width / 2 + 1.1, [1.57, 1.1, 2], 0.3],
      [-length / 2 - 0.95, width / 2 + 0.68, [2.8, 2.4], 0],
    ] as const) {
      for (const s of [1, -1]) {
        const { x, z } = nextToCar(ctx, { ahead, left: side * s, toCamera: 0 });
        // Off the street rather than in the middle of it
        const curb = Math.min(1, Math.sqrt(snapToNearestRoad(x, z).distSq) / 4);
        turns.forEach((toCamera, i) => consider(nextToCar(ctx, { ahead, left: side * s, toCamera: toCamera * s }), bonus + curb - i * 0.2));
      }
    }
  }
  return found
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((f) => f.mark);
}

/** Which way the sun is, or null at night. */
function sunHeading({ scene, sky }: GameContext): number | null {
  const sun = scene.children.find((o): o is THREE.DirectionalLight => (o as THREE.DirectionalLight).isDirectionalLight);
  if (!sun || sky.time === 'night') return null;
  return headingTo(sun.position.x - sun.target.position.x, sun.position.z - sun.target.position.z);
}

/**
 * How much of the person something else would hide, from 0 to 1, for each place. Trees, poles and steps are
 * not in the collision grid, so this looks: whatever is drawn between the camera and the person is in the way.
 */
function covered({ renderer, scene }: GameContext, marks: readonly Mark[], ignore: THREE.Object3D): number[] {
  const [w, h] = [14, 28];
  const all = w * marks.length;
  const target = new THREE.WebGLRenderTarget(all, h);
  target.scissorTest = true;
  const eye = new THREE.PerspectiveCamera(34, w / h, 0.15, AWAY - 0.5);

  // Glows, wires and shadows on the ground hide nobody
  const out: THREE.Object3D[] = [ignore];
  scene.traverseVisible((o) => {
    const { material, isMesh } = o as THREE.Mesh;
    if (material && (!isMesh || (!Array.isArray(material) && material.transparent))) out.push(o);
  });
  for (const o of out) o.visible = false;
  const { background, overrideMaterial } = scene;
  const plain = new THREE.MeshBasicMaterial({ fog: false, side: THREE.DoubleSide });
  const before = renderer.getRenderTarget();
  const clear = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  const shadows = renderer.shadowMap.autoUpdate;
  scene.background = null;
  scene.overrideMaterial = plain;
  renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(0, 0);

  const pixels = new Uint8Array(all * h * 4);
  marks.forEach((m, i) => {
    eye.position.set(m.x + Math.sin(m.toCamera) * AWAY, m.y + 1.1, m.z - Math.cos(m.toCamera) * AWAY);
    eye.lookAt(m.x, m.y + 1.1, m.z);
    eye.updateMatrixWorld();
    target.viewport.set(i * w, 0, w, h);
    target.scissor.set(i * w, 0, w, h);
    renderer.setRenderTarget(target);
    renderer.render(scene, eye);
  });
  renderer.readRenderTargetPixels(target, 0, 0, all, h, pixels);

  renderer.setRenderTarget(before);
  renderer.setClearColor(clear, alpha);
  renderer.shadowMap.autoUpdate = shadows;
  scene.overrideMaterial = overrideMaterial;
  scene.background = background;
  for (const o of out) o.visible = true;
  plain.dispose();
  target.dispose();
  return marks.map((_, i) => {
    let hidden = 0;
    for (let y = 0; y < h; y++) for (let x = i * w; x < i * w + w; x++) if (pixels[(y * all + x) * 4 + 3] > 40) hidden++;
    return hidden / (w * h);
  });
}
