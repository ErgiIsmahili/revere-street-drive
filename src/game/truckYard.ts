import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { CarCrowd, sendFirst } from './carCrowd';
import { KINDS, type TruckKind, buildTrucks } from './garbageTruck';
import { snowHold } from './groundCover';
import { seeded } from './landmarkKit';
import { getVehicleContactShadowAssets } from './npcVehicleFleet';
import { isPhoneMode } from './phoneMode';
import { type InstancedPlacement, type SpatialChunkManager, buildChunkedInstancedMesh, manyShadows, showOnlyShadow, unseen } from './spatialChunks';
import type { SpatialColliderGrid } from './spatialGrid';
import { NUMBERS } from './truckPicture';

/**
 * The lot by the railroad off Revere Beach Parkway where the garbage trucks stand when they are not out: red cabs, yellow and
 * white bodies, row by row as on the state's aerial photo of spring 2023 (MassGIS, 15 cm, no restrictions), which shows it full.
 */

type Pt = [x: number, z: number];
/** Y and W are loaded from the back, yellow and white; h and H the same with a hood; S and s from the side; R carries a container. */
const LOOKS: Record<string, [kind: TruckKind, white: number]> = { Y: ['rear', 0], W: ['rear', 1], h: ['hood', 0], H: ['hood', 1], S: ['side', 0], s: ['side', 1], R: ['roll', 0] };
/** Middles of the first and the last truck of each row, and which way their noses point. */
const ROWS: { from: Pt; to?: Pt; nose: Pt; trucks: string }[] = [
  // Along the wall in the west
  { from: [-756.1, 1674.2], to: [-789.5, 1741.8], nose: [0.63, 0.78], trucks: 'WWYYYYYYYYYYYYYYYYYYY' },
  { from: [-792.0, 1748.9], to: [-797.4, 1758.9], nose: [0.65, 0.76], trucks: 'YYYY' },
  { from: [-799.3, 1766.9], nose: [0.6, 0.8], trucks: 'Y' },
  { from: [-803.4, 1779.4], nose: [-0.81, 0.58], trucks: 'Y' },
  // At the north end
  { from: [-750.2, 1681.7], to: [-744.2, 1684.5], nose: [-0.47, 0.88], trucks: 'YYY' },
  // Along the fence in the east
  { from: [-740.0, 1690.0], to: [-732.9, 1712.7], nose: [-0.86, 0.51], trucks: 'YYYYYYYY' },
  { from: [-731.2, 1718.8], to: [-725.5, 1738.2], nose: [-0.99, -0.13], trucks: 'YYYYYYY' },
  { from: [-724.2, 1744.9], to: [-722.1, 1755.1], nose: [-0.985, -0.17], trucks: 'YYYY' },
  { from: [-722.0, 1758.6], to: [-720.2, 1768.6], nose: [-0.985, -0.17], trucks: 'WYWW' },
  // In the middle, back to back
  { from: [-753.1, 1717.2], nose: [-0.99, -0.11], trucks: 'Y' },
  { from: [-757.9, 1724.8], to: [-768.2, 1750.4], nose: [-0.99, 0.1], trucks: 'sSSSSSSS' },
  { from: [-771.8, 1758.0], to: [-773.7, 1761.6], nose: [-0.99, 0.1], trucks: 'Ys' },
  { from: [-746.1, 1732.2], nose: [0.94, 0.35], trucks: 'h' },
  { from: [-750.3, 1734.9], to: [-758.3, 1752.8], nose: [0.94, 0.34], trucks: 'HHHHHHH' },
  { from: [-747.5, 1753.2], to: [-748.4, 1756.6], nose: [0.94, 0.34], trucks: 'HH' },
  { from: [-759.6, 1762.4], to: [-762.5, 1768.6], nose: [0.94, 0.34], trucks: 'RRR' },
  { from: [-749.3, 1769.2], to: [-756.1, 1774.0], nose: [0.94, 0.34], trucks: 'RRR' },
  { from: [-783.4, 1772.5], to: [-780.3, 1773.7], nose: [-0.35, 0.94], trucks: 'YY' },
];
/** Containers that stand on the ground north of the building next to it: their middle, and how far they are turned (degrees). */
const CONTAINERS: [x: number, z: number, turn: number][] = [
  [-727.3, 1686.0, 25], [-728.8, 1689.4, 25], [-722.0, 1692.0, 28], [-716.4, 1689.2, 28], [-715.4, 1692.6, 28], [-708.9, 1691.4, 28],
  [-709.7, 1694.7, 28], [-702.9, 1693.4, 52], [-703.9, 1698.0, 28], [-697.6, 1699.2, 50], [-692.6, 1701.6, 80], [-689.4, 1702.2, 86], [-686.1, 1703.0, 95],
];

/** Drawn in full up to here (m), and at all up to there. */
const NEAR = 36;
const NEAR_ON_PHONES = 21;
const FAR = 420;
const SHADOWS = 80;

interface Spot {
  kind: number;
  x: number;
  y: number;
  z: number;
  matrix: THREE.Matrix4;
  tone: [white: number, number: number];
}
type Crowd = { crowd: CarCrowd; tones: THREE.InstancedBufferAttribute };

export class TruckYard {
  private readonly spots: Spot[] = [];
  private readonly near: Crowd[];
  private readonly far: Crowd[];
  private readonly shade: CarCrowd[];
  private readonly middle = new THREE.Vector3();
  private readonly full = isPhoneMode() ? NEAR_ON_PHONES : NEAR;

  constructor(parent: THREE.Group, private readonly chunks: SpatialChunkManager, collider: SpatialColliderGrid) {
    const rnd = seeded(31);
    const shades: InstancedPlacement[] = [];
    const park = (kind: TruckKind, x: number, z: number, ry: number, white: number): void => {
      const [fx, fz] = [-Math.sin(ry), -Math.cos(ry)];
      const [front, back] = kind === 'box' ? [3.4, 3.4] : [4.95, 5.05];
      const half = kind === 'box' ? 1.24 : 1.27;
      const [ahead, behind] = [getTerrainHeight(x + fx * 3, z + fz * 3), getTerrainHeight(x - fx * 3, z - fz * 3)];
      const y = (ahead + behind) / 2 + 0.05;
      const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.atan2(ahead - behind, 6), ry, 0, 'YXZ')).setPosition(x, y, z);
      this.spots.push({ kind: KINDS.indexOf(kind), x, y, z, matrix, tone: [white, Math.floor(rnd() * NUMBERS)] });
      shades.push({ x, y: y + 0.018, z, ry, sx: half / 0.84, sz: (front + back) / 4.5 });
      const corner = (along: number, right: number): Pt => [x + fx * along - fz * right, z + fz * along + fx * right];
      const ring = [corner(front, -half), corner(front, half), corner(-back, half), corner(-back, -half)];
      ring.forEach((p, i) => collider.addBarrierSegment(...p, ...ring[(i + 1) % 4]));
    };
    for (const { from, to = from, nose, trucks } of ROWS) {
      const turn = Math.atan2(-nose[0], -nose[1]);
      [...trucks].forEach((look, k) => {
        // Now and then one is out on its round
        const t = k / Math.max(1, trucks.length - 1);
        const out = trucks.length > 4 && rnd() < 0.05;
        const [dx, dz, dr] = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
        if (!out) park(LOOKS[look][0], from[0] + (to[0] - from[0]) * t + dx * 0.25, from[1] + (to[1] - from[1]) * t + dz * 0.25, turn + dr * 0.035, LOOKS[look][1]);
      });
    }
    for (const [x, z, turn] of CONTAINERS) park('box', x, z, Math.PI / 2 - (turn * Math.PI) / 180, 0);
    for (const { x, z } of this.spots) this.middle.add(new THREE.Vector3(x / this.spots.length, 0, z / this.spots.length));

    const group = new THREE.Group();
    group.name = 'garbage trucks';
    const { shapes, material } = buildTrucks();
    snowHold(material, 1);
    const most = KINDS.map((_, kind) => Math.max(1, this.spots.filter((s) => s.kind === kind).length));
    const crowds = (which: 'near' | 'far'): Crowd[] =>
      KINDS.map((kind, k) => {
        const geometry = shapes[kind][which];
        const tones = new THREE.InstancedBufferAttribute(new Float32Array(most[k] * 2), 2).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
        geometry.setAttribute('tone', tones);
        const crowd = CarCrowd.make(geometry, material, most[k], false, group);
        crowd.mesh.receiveShadow = true;
        return { crowd, tones };
      });
    this.near = crowds('near');
    this.far = crowds('far');
    // The light shapes throw the shadows of all of them
    this.shade = KINDS.map((kind, k) => {
      const crowd = CarCrowd.make(shapes[kind].far, unseen, most[k], false, group);
      crowd.mesh.castShadow = true;
      crowd.mesh.customDepthMaterial = manyShadows;
      showOnlyShadow(crowd.mesh, () => crowd.count);
      return crowd;
    });
    parent.add(group);
    const { geom, mat } = getVehicleContactShadowAssets();
    buildChunkedInstancedMesh(geom, mat, shades, parent, chunks, { chunkSize: 140, maxDist: 160 });
  }

  private readonly view = new THREE.Frustum();
  private readonly toScreen = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 6.4);
  private shown = true;

  /** Call once the camera is where it will be in this frame. */
  public draw(camera: THREE.Camera): void {
    const { near, far, shade, view, toScreen, ball, chunks, middle } = this;
    const eye = camera.position;
    const scale = Math.max(0.6, Math.min(1.3, chunks.getViewScale()));
    const away = Math.hypot(eye.x - middle.x, eye.z - middle.z);
    const here = away < FAR * scale + 70;
    if (!here && !this.shown) return;
    this.shown = here;
    for (const { crowd } of near) crowd.begin();
    for (const { crowd } of far) crowd.begin();
    for (const crowd of shade) crowd.begin();
    if (here) {
      view.setFromProjectionMatrix(toScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const s of this.spots) {
        const d = Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z);
        if (d < SHADOWS * scale) shade[s.kind].add(s.matrix);
        ball.center.set(s.x, s.y + 1.7, s.z);
        if (!view.intersectsSphere(ball)) continue;
        const { crowd, tones } = (d < this.full * scale ? near : far)[s.kind];
        (tones.array as Float32Array).set(s.tone, crowd.count * 2);
        crowd.add(s.matrix);
      }
    }
    for (const list of [near, far]) {
      for (const { crowd, tones } of list) {
        crowd.end();
        if (crowd.count > 0) sendFirst(tones, crowd.count);
      }
    }
    for (const crowd of shade) {
      crowd.end();
      crowd.mesh.count = 0; // until its shadow is drawn
    }
  }
}
