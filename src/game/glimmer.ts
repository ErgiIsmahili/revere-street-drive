import * as THREE from 'three';
import { getHeightNear } from '../data/elevation';

/** Lamps and smoke for five friends, with room to spare. */
const MOST = 160;
const SMOKE = 64;
/** Seconds a puff of smoke lasts. */
const SMOKE_LIFE = 0.85;
const MARKS = 200;
/** Seconds a tire mark stays, and how long before that it starts to fade. */
const MARK_LIFE = 11.5;
const MARK_FADE = 2.5;
/** How dark a tire mark makes the street, from 0 for black to 1 for nothing. */
const MARK_DARK = 0.42;

const VERTEX = /* glsl */ `
  attribute float size;
  attribute vec4 tint;
  uniform float reach;
  uniform float haze;
  varying vec4 vTint;
  varying float vClear;
  void main() {
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    // As if it were a bit nearer, or the street and the bodywork would cut it off in a straight line
    gl_Position = projectionMatrix * vec4(seen.xyz * (1.0 - min(0.5, size * 0.45 / max(0.1, -seen.z))), 1.0);
    gl_PointSize = max(2.0, size * reach / max(0.1, -seen.z));
    vTint = tint;
    vClear = exp(-haze * haze * seen.z * seen.z);
  }
`;
const FRAGMENT = /* glsl */ `
  varying vec4 vTint;
  varying float vClear;
  void main() {
    float edge = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0);
    // Smoke is a soft ball, light is brightest in the middle
    float soft = vClear * (vTint.a > 0.0 ? edge * edge * (3.0 - 2.0 * edge) : edge * edge * edge);
    gl_FragColor = vec4(vTint.rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * soft * (vTint.a > 0.0 ? vTint.a : 1.0), soft * vTint.a);
  }
`;

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  hot: boolean;
}

/**
 * Everything soft around friends' cars: the glow of their lamps, tire smoke, the police lights, and the marks
 * tires leave. One draw call for all the light and smoke and one for the marks, however many friends there are.
 */
export class Glimmer {
  /** How bright it is outside, 0 to 1. Smoke has no light of its own. */
  public daylight = 1;
  private readonly shape = new THREE.BufferGeometry();
  private readonly position = new THREE.BufferAttribute(new Float32Array(MOST * 3), 3);
  private readonly size = new THREE.BufferAttribute(new Float32Array(MOST), 1);
  private readonly tint = new THREE.BufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private count = 0;

  private readonly smoke: Puff[] = [];

  private readonly marks: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly markAge = new Float32Array(MARKS).fill(MARK_LIFE);
  private nextMark = 0;
  private marksLeft = false;

  private readonly at = new THREE.Object3D();
  private readonly shade = new THREE.Color();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly canvas: HTMLCanvasElement
  ) {
    for (const [name, attribute] of Object.entries({ position: this.position, size: this.size, tint: this.tint })) {
      attribute.setUsage(THREE.DynamicDrawUsage);
      this.shape.setAttribute(name, attribute);
    }
    this.points = new THREE.Points(
      this.shape,
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { reach: { value: 1 }, haze: { value: 0 } },
        transparent: true,
        depthWrite: false,
        // Smoke covers what is behind it and lamps only add light, so each point brings its own mix
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      })
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.visible = false;

    this.marks = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      // Darkens the street by its color, so a mark fades by turning white
      new THREE.MeshBasicMaterial({ blending: THREE.MultiplyBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false }),
      MARKS
    );
    this.marks.frustumCulled = false;
    this.marks.visible = false;
    this.at.scale.setScalar(0);
    this.at.updateMatrix();
    for (let i = 0; i < MARKS; i++) {
      this.marks.setMatrixAt(i, this.at.matrix);
      this.marks.setColorAt(i, this.shade.setScalar(1));
    }
    scene.add(this.points, this.marks);
  }

  /** Smoke or marks are left that still have to go away. */
  public get busy(): boolean {
    return this.points.visible || this.marksLeft;
  }

  /** Light at a spot, `size` meters across. Add it again each frame. */
  public light(x: number, y: number, z: number, size: number, color: THREE.Color, strength: number): void {
    this.add(x, y, z, size, color.r * strength, color.g * strength, color.b * strength, 0);
  }

  /** A puff of tire smoke, warmer when it comes with the nitro. */
  public puff(x: number, y: number, z: number, size: number, hot: boolean): void {
    if (this.smoke.length >= SMOKE) this.smoke.shift();
    const push = () => (Math.random() - 0.5) * 1.3;
    this.smoke.push({ x, y, z, vx: push(), vy: 0.7 + Math.random() * 0.6, vz: push(), size, life: SMOKE_LIFE, hot });
  }

  /** A dark mark on the street, from one place to another, where a tire slides. */
  public mark(ax: number, az: number, bx: number, bz: number, y: number): void {
    const { at, marks } = this;
    const i = this.nextMark;
    this.nextMark = (i + 1) % MARKS;
    const long = Math.hypot(bx - ax, bz - az);
    const [ya, yb] = [getHeightNear(ax, az, y), getHeightNear(bx, bz, y)];
    at.position.set((ax + bx) / 2, (ya + yb) / 2 + 0.166, (az + bz) / 2);
    at.rotation.set(Math.atan2(yb - ya, long), Math.atan2(ax - bx, az - bz), 0, 'YXZ');
    at.scale.set(0.24, 1, long + 0.04);
    at.updateMatrix();
    marks.setMatrixAt(i, at.matrix);
    marks.setColorAt(i, this.shade.setScalar(MARK_DARK));
    marks.instanceMatrix.needsUpdate = true;
    marks.instanceColor!.needsUpdate = true;
    this.markAge[i] = 0;
    this.marksLeft = true;
  }

  /** Call once a frame, after everything was added. */
  public update(dt: number): void {
    this.updateSmoke(dt);
    if (this.marksLeft) this.updateMarks(dt);
    const { points, count } = this;
    points.visible = count > 0;
    this.marks.visible = this.marksLeft;
    if (count > 0) {
      const { uniforms } = points.material;
      uniforms.reach.value = this.canvas.height * 0.5 * this.camera.projectionMatrix.elements[5];
      uniforms.haze.value = (this.scene.fog as THREE.FogExp2 | null)?.density ?? 0;
      this.shape.setDrawRange(0, count);
      this.position.needsUpdate = this.size.needsUpdate = this.tint.needsUpdate = true;
    }
    this.count = 0;
  }

  /** `cover` is how much it hides what is behind it, 0 for light. */
  private add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, cover: number): void {
    const i = this.count;
    if (i >= MOST) return;
    this.count++;
    this.position.setXYZ(i, x, y, z);
    this.size.setX(i, size);
    this.tint.setXYZW(i, r, g, b, cover);
  }

  private updateSmoke(dt: number): void {
    const { smoke, daylight } = this;
    for (let i = smoke.length - 1; i >= 0; i--) {
      const p = smoke[i];
      p.life -= dt;
      if (p.life <= 0) {
        smoke.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const old = 1 - p.life / SMOKE_LIFE;
      const cover = 0.34 * (1 - old) * Math.min(1, old * 6);
      const [r, g, b] = p.hot ? [0.8, 0.5, 0.3] : [0.6, 0.63, 0.67];
      this.add(p.x, p.y, p.z, p.size * (1 + old * 2.4), r * daylight, g * daylight, b * daylight, cover);
    }
  }

  private updateMarks(dt: number): void {
    const { marks, markAge } = this;
    let left = false;
    let changed = false;
    for (let i = 0; i < MARKS; i++) {
      if (markAge[i] >= MARK_LIFE) continue;
      markAge[i] += dt;
      const fade = (markAge[i] - MARK_LIFE + MARK_FADE) / MARK_FADE;
      if (fade > 0) {
        marks.setColorAt(i, this.shade.setScalar(Math.min(1, MARK_DARK + fade * (1 - MARK_DARK))));
        changed = true;
      }
      left ||= markAge[i] < MARK_LIFE;
    }
    if (changed) marks.instanceColor!.needsUpdate = true;
    this.marksLeft = left;
  }
}
