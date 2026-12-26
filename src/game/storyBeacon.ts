import * as THREE from 'three';

/** How high the light goes, and how wide it is from the middle to its soft edge, up close and per meter further away (m). */
const HIGH = 90;
const WIDE = { least: 1.6, perMeter: 0.016, most: 11 };
/** From nearer than this there is no need for it, and from here on it is all there (m). */
const GONE = 28;
const FULL = 85;
/** How bright it is across, and going up. */
const ACROSS = [0, 0.3, 1, 1, 0.3, 0];
const ACROSS_AT = [-1, -0.42, -0.14, 0.14, 0.42, 1];
const UP = [1, 0.85, 0];
const UP_AT = [0, 0.6, 1];
const BRIGHT = 0.88;

/** A light into the sky over the court where the next one of the story waits, to be seen over the houses. */
export class StoryBeacon {
  private light: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  private time = 0;

  constructor(private readonly scene: THREE.Scene) {}

  /** Null puts it out. */
  public put(at: { x: number; y: number; z: number } | null): void {
    if (!at) {
      if (this.light) this.light.visible = false;
      return;
    }
    this.light ??= this.make();
    this.light.position.set(at.x, at.y, at.z);
    this.light.visible = true;
  }

  public update(dt: number, camera: THREE.Camera): void {
    const { light } = this;
    if (!light?.visible) return;
    this.time += dt;
    const [dx, dz] = [camera.position.x - light.position.x, camera.position.z - light.position.z];
    const far = Math.hypot(dx, dz);
    light.scale.set(THREE.MathUtils.clamp(far * WIDE.perMeter, WIDE.least, WIDE.most), HIGH, 1);
    // Flat, and always facing the camera
    light.rotation.y = Math.atan2(dx, dz);
    light.material.opacity = BRIGHT * THREE.MathUtils.smoothstep(far, GONE, FULL) * (0.88 + 0.12 * Math.sin(this.time * 2.2));
  }

  private make(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const position: number[] = [];
    const color: number[] = [];
    const index: number[] = [];
    UP.forEach((up, row) =>
      ACROSS.forEach((across, i) => {
        position.push(ACROSS_AT[i], UP_AT[row], 0);
        color.push(1, 1, 1, up * across);
        if (row === 0 || i === 0) return;
        const at = row * ACROSS.length + i;
        const under = at - ACROSS.length;
        index.push(under - 1, under, at, under - 1, at, at - 1);
      })
    );
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    shape.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
    shape.setIndex(index);
    const light = new THREE.Mesh(
      shape,
      new THREE.MeshBasicMaterial({ color: '#ffae00', vertexColors: true, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false })
    );
    light.name = 'StoryBeacon';
    light.renderOrder = 3;
    this.scene.add(light);
    return light;
  }
}
