import * as THREE from 'three';
import { getHeightNear } from '../data/elevation';

/** Meters between points of the line, how far ahead it shows, and how wide it is. */
const SPACING = 4;
const AHEAD = 380;
const HALF_WIDTH = 0.8;
/** Meters the line fades in over at the car, and out over at the far end. */
const FADE_IN = 9;
const FADE_OUT = 90;
/** Painted road markings are 0.15 above the ground, the road itself up to 0.115. */
const LIFT = 0.18;
const MAX_POINTS = Math.ceil(AHEAD / SPACING) + 6;

/** What the line needs to know: the way to somewhere, which GpsGuide has, or a race. */
export interface WayAhead {
  /** Null when there is none. */
  readonly route: { readonly length: number } | null;
  /** Meters driven along it. */
  readonly along: number;
  /** Another number for another way. */
  readonly version: number;
  lineAhead(out: { x: Float32Array; z: Float32Array; s: Float32Array }, spacing: number, behind: number, ahead: number): number;
}

/** A soft-edged band, blue for the GPS, with arrowheads pointing the way. */
function paintLine(paint: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const edge = ctx.createLinearGradient(0, 0, 64, 0);
  edge.addColorStop(0, 'rgba(255,255,255,0)');
  edge.addColorStop(0.14, 'rgba(255,255,255,1)');
  edge.addColorStop(0.86, 'rgba(255,255,255,1)');
  edge.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 64, 128);
  // The color is kept in the texture, so that the arrowheads can be white
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, 64, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(19, 72);
  ctx.lineTo(32, 54);
  ctx.lineTo(45, 72);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** The line on the road, one ribbon that is laid out again every few meters. */
export class GpsLine {
  private readonly mesh: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;
  private readonly color: THREE.BufferAttribute;
  private readonly line = { x: new Float32Array(MAX_POINTS), z: new Float32Array(MAX_POINTS), s: new Float32Array(MAX_POINTS) };
  private version = -1;
  private laidAt = -1;

  constructor(scene: THREE.Scene, paint = '#2b87ff') {
    const geometry = new THREE.BufferGeometry();
    const attribute = (size: number) => new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 2 * size), size).setUsage(THREE.DynamicDrawUsage);
    this.position = attribute(3);
    this.uv = attribute(2);
    this.color = attribute(4);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('uv', this.uv);
    geometry.setAttribute('color', this.color);
    const index: number[] = [];
    for (let i = 0; i < MAX_POINTS - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    geometry.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        map: paintLine(paint),
        vertexColors: true,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    this.mesh.name = 'GpsLine';
    this.mesh.frustumCulled = false; // it is always right in front of the car
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** `y` is the height the car is at, so that the line stays on its level where streets cross on a bridge. */
  public update(guide: WayAhead, y: number): void {
    this.mesh.visible = guide.route !== null;
    if (!guide.route) return;
    const at = Math.floor(guide.along / SPACING);
    if (guide.version === this.version && at === this.laidAt) return;
    this.version = guide.version;
    this.laidAt = at;

    const { x, z, s } = this.line;
    const n = guide.lineAhead(this.line, SPACING, SPACING, AHEAD);
    const pos = this.position.array as Float32Array;
    const uv = this.uv.array as Float32Array;
    const color = this.color.array as Float32Array;
    const start = s[0] ?? 0;
    const end = n > 0 ? s[n - 1] : 0;
    const more = guide.route.length - end > SPACING;
    let level = y;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      const l = Math.max(1e-6, Math.hypot(x[b] - x[a], z[b] - z[a]));
      const rx = (-(z[b] - z[a]) / l) * HALF_WIDTH;
      const rz = ((x[b] - x[a]) / l) * HALF_WIDTH;
      const fade = Math.min(1, (s[i] - start) / FADE_IN) * (more ? Math.min(1, (end - s[i]) / FADE_OUT) : 1);
      for (let side = 0; side < 2; side++) {
        const k = i * 2 + side;
        const px = x[i] + (side ? rx : -rx);
        const pz = z[i] + (side ? rz : -rz);
        pos[k * 3] = px;
        const ground = getHeightNear(px, pz, level);
        if (side) level = ground;
        pos[k * 3 + 1] = ground + LIFT;
        pos[k * 3 + 2] = pz;
        uv[k * 2] = side;
        uv[k * 2 + 1] = s[i] / 8;
        color[k * 4] = color[k * 4 + 1] = color[k * 4 + 2] = 1;
        color[k * 4 + 3] = fade;
      }
    }
    this.position.needsUpdate = true;
    this.uv.needsUpdate = true;
    this.color.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
  }
}
