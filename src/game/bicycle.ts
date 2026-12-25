import * as THREE from 'three';

/** How a bicycle is pedaled. The model itself is made by scripts/models/bicycle.mjs. */

/** Teeth of the chainring at the pedals and of the cog on the rear wheel. */
const RING_TEETH = 44;
const COG_TEETH = 18;
const WHEEL_RADIUS = 0.335;

/** The parts of a bicycle that move besides its wheels and bars. */
export interface Drivetrain {
  crank: THREE.Object3D | null;
  pedals: THREE.Object3D[];
  cog: THREE.Object3D | null;
  /** Its shape key moves every link to the place of the next one. */
  chain: THREE.Mesh | null;
  /** The side stand. Its model says how far it swings down. */
  stand?: THREE.Object3D | null;
}

/** Shows a drivetrain after the cranks have turned this far, in radians. The pedals stay level. */
export function turnCranks(d: Drivetrain, turned: number): void {
  if (d.crank) d.crank.rotation.x = -turned;
  for (const pedal of d.pedals) pedal.rotation.x = turned;
  if (d.cog) d.cog.rotation.x = (-turned * RING_TEETH) / COG_TEETH;
  const links = (turned * RING_TEETH) / (2 * Math.PI);
  if (d.chain?.morphTargetInfluences) d.chain.morphTargetInfluences[0] = links - Math.floor(links);
}

/** Swings the side stand down for a bicycle that is left alone, and up again for its rider. */
export function swingStand({ stand }: Drivetrain, down: boolean, dt: number): void {
  if (stand) stand.rotation.x += ((down ? Number(stand.userData.down) : 0) - stand.rotation.x) * (1 - Math.exp(-9 * dt));
}

/**
 * How fast people turn the cranks at a speed in m/s, in radians a second. The hub changes gear on the way up:
 * some 35 turns a minute at 7 mph, 50 at 11 mph, and close to 90 at full tilt.
 */
export function cadence(speed: number): number {
  const v = Math.max(0, speed);
  const t = Math.min(1, v / 8);
  const gear = 0.78 + 0.58 * t * t * (3 - 2 * t);
  return (v * COG_TEETH) / (WHEEL_RADIUS * RING_TEETH * gear);
}

/**
 * The soft shade on the road under a two-wheeler: dark where each tire stands, and faint under the rest. `heavy` is
 * for motorcycles, which let less light through. Lies flat, for a material with a round picture that fades out, and
 * `vertexColors`.
 */
export function roadShade(frontZ: number, rearZ: number, heavy = false): THREE.BufferGeometry {
  const [width, dark, tire] = heavy ? [0.8, 0.8, 0.26] : [0.62, 0.55, 0.15];
  const spots: [z: number, width: number, length: number, dark: number][] = [
    [(frontZ + rearZ) / 2, width, 2.0, dark],
    [frontZ, tire, 0.44, 1],
    [rearZ, tire, 0.44, 1],
  ];
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  const geometry = new THREE.BufferGeometry();
  const floats = (size: number, values: number[]) => new THREE.Float32BufferAttribute(values, size);
  geometry.setAttribute('position', floats(3, spots.flatMap(([z, w, l]) => corners.flatMap(([x, y]) => [x * w, y * l - z, 0]))));
  geometry.setAttribute('uv', floats(2, spots.flatMap(() => corners.flatMap(([x, y]) => [x + 0.5, y + 0.5]))));
  geometry.setAttribute('color', floats(4, spots.flatMap(([, , , dark]) => corners.flatMap(() => [1, 1, 1, dark]))));
  geometry.setIndex(spots.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => k + i * 4)));
  return geometry;
}

let bold: THREE.MeshDepthMaterial | null = null;

/**
 * Draws a bicycle for the sun's shadow. One dot of that shadow covers about 8 cm of road, more than any tube is
 * thick, so everything is drawn 3 cm fatter, and set back a little to keep it from shading itself. Spokes, which
 * would run together into a disc, are left out; the model marks them with see-through vertex colors.
 */
export function boldShadow(): THREE.MeshDepthMaterial {
  if (bold) return bold;
  bold = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  bold.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 color;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position + normal * 0.03;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        gl_Position = color.a < 0.5 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * ( mvPosition - vec4( 0.0, 0.0, 0.08, 0.0 ) );`
      );
  };
  return bold;
}

/**
 * A rider's legs: they push while asked to, and rest with the pedals level while the bicycle rolls. Rolling
 * backward, the hub takes the pedals along.
 */
export class Legs {
  /** How far the cranks have turned, in radians. Level at every half turn. */
  public turned = 0;
  private rate = 0;
  private restAt = 0;
  private sincePush = 1;

  public step(dt: number, speed: number, pushing: boolean): void {
    this.sincePush = pushing && speed > 0.2 ? 0 : this.sincePush + dt;
    if (this.sincePush < 0.3 || speed < -0.2) {
      this.rate += (Math.sign(speed) * cadence(Math.abs(speed)) - this.rate) * (1 - Math.exp(-6 * dt));
      this.restAt = Math.ceil((this.turned + this.rate * 0.4) / Math.PI) * Math.PI;
    } else {
      // Finish the stroke, then stop
      this.rate = Math.min(Math.max(this.rate, 1.6), (this.restAt - this.turned) * 5);
    }
    this.turned += this.rate * dt;
  }
}
