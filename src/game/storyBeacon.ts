import * as THREE from 'three';

/** How high the light goes, and how wide it is up close and per meter further away (m). */
const HIGH = 85;
const WIDE = { least: 0.7, perMeter: 0.0062, most: 5 };
/** From nearer than this there is no need for it, and from here on it is all there (m). */
const GONE = 28;
const FULL = 85;
const BRIGHT = 0.5;

/** A light into the sky over the court where the next one of the story waits, to be seen over the houses. */
export class StoryBeacon {
  private light: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial> | null = null;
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
    const far = Math.hypot(camera.position.x - light.position.x, camera.position.z - light.position.z);
    const wide = THREE.MathUtils.clamp(far * WIDE.perMeter, WIDE.least, WIDE.most);
    light.scale.set(wide, HIGH, wide);
    light.material.opacity = BRIGHT * THREE.MathUtils.smoothstep(far, GONE, FULL) * (0.86 + 0.14 * Math.sin(this.time * 2.2));
  }

  private make(): THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial> {
    const shape = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0);
    const { count } = shape.attributes.position;
    const color = new Float32Array(count * 4).fill(1);
    for (let i = 0; i < count; i++) color[i * 4 + 3] = shape.attributes.position.getY(i) > 0.5 ? 0 : 1;
    shape.setAttribute('color', new THREE.BufferAttribute(color, 4));
    const light = new THREE.Mesh(
      shape,
      new THREE.MeshBasicMaterial({
        color: '#ffa245', vertexColors: true, transparent: true, opacity: 0,
        depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide,
      })
    );
    light.name = 'StoryBeacon';
    light.renderOrder = 3;
    this.scene.add(light);
    return light;
  }
}
