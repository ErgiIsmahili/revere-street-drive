import * as THREE from 'three';
import { LIGHT_REST } from './lightModel';
import { createRadialGradientTexture } from './textures';

/** Everything is below this, so nothing is cut off (m). */
const WHOLE = 1e5;
/** How long building up takes (s), and the light on the ground around it. */
const ARRIVE = 0.6;
const RING = 0.95;
/** Share of the opacity gained or lost per second. */
const FADE = 3.2;

const VERTEX = /* glsl */ `
  friendUp = (modelMatrix * vec4(transformed, 1.0)).y;
`;
const FRAGMENT = /* glsl */ `
  float friendBelow = friendLine - friendUp;
  gl_FragColor.rgb += friendGlow * (1.0 - smoothstep(0.0, 0.32, friendBelow));
  gl_FragColor.a *= friendShown * step(0.0, friendBelow);
`;

/** Only takes up room, so that what is behind it in the same body does not show through. */
const UNDER = new THREE.MeshBasicMaterial({
  colorWrite: false,
  transparent: true,
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
});
UNDER.forceSinglePass = true;

let ringShape: THREE.PlaneGeometry | null = null;

/**
 * How much of a friend's car or body there is to see. It builds up from the ground when they arrive, under a
 * bright line in their color, and can be half transparent: while they are away, or inside the player's own car.
 *
 * It draws with copies of the materials that follow a few numbers it changes. Going see-through needs no new
 * shaders then, which would stop the game for a moment.
 */
export class Presence {
  private readonly shownUniform = { value: 1 };
  private readonly lineUniform = { value: WHOLE };
  private readonly glowUniform = { value: new THREE.Color(0, 0, 0) };
  private readonly color: THREE.Color;
  private readonly copies = new Map<THREE.Material, THREE.Material>();
  private readonly mine = new Set<THREE.Material>();
  private readonly ring: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private age = WHOLE;
  private drawn: 'solid' | 'building' | 'through' = 'solid';
  /** 0 when there is nothing to see, 1 when it is all there. */
  public shown = 0;

  constructor(
    private readonly root: THREE.Object3D,
    color: string,
    /** Across the light on the ground, and up to where it builds (m). */
    private readonly size: { wide: number; high: number }
  ) {
    this.color = new THREE.Color(color);
    ringShape ??= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(
      ringShape,
      new THREE.MeshBasicMaterial({
        map: createRadialGradientTexture('rgba(255,255,255,0)', 'rgba(255,255,255,0.95)', 'rgba(255,255,255,0)'),
        color,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    this.ring.position.y = 0.2;
    this.ring.visible = false;
    this.ring.userData.free = true;
    root.add(this.ring);
    root.visible = false;
  }

  /** The copy of a material that goes with this body. Changes to its look belong on the copy. */
  public take<M extends THREE.Material>(from: M): M {
    if (this.mine.has(from)) return from;
    const known = this.copies.get(from);
    if (known) return known as M;
    const copy = from.clone() as M;
    const shine = (from as THREE.Material) === LIGHT_REST;
    copy.forceSinglePass = true;
    copy.onBeforeCompile = (shader, renderer) => {
      from.onBeforeCompile.call(copy, shader, renderer);
      Object.assign(shader.uniforms, { friendShown: this.shownUniform, friendLine: this.lineUniform, friendGlow: this.glowUniform });
      const [pass, into] = shine ? ['attribute vec2 shine; varying vec2 friendShine;', 'friendShine = shine;'] : ['', ''];
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying float friendUp; ${pass}`)
        .replace('#include <project_vertex>', `#include <project_vertex>${VERTEX}${into}`);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nvarying float friendUp; uniform float friendShown; uniform float friendLine; uniform vec3 friendGlow; ${shine ? 'varying vec2 friendShine;' : ''}`
        )
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>${shine ? '\nmetalnessFactor = friendShine.x; roughnessFactor = friendShine.y;' : ''}`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>${FRAGMENT}`);
    };
    copy.customProgramCacheKey = () => `friend ${shine} ${from.customProgramCacheKey()}`;
    this.copies.set(from, copy);
    this.mine.add(copy);
    return copy;
  }

  /** Takes over whatever has been added below the root. */
  public adopt(root: THREE.Object3D = this.root): void {
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.free) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => this.take(m)) : this.take(mesh.material);
    });
    if (this.drawn !== 'solid') this.draw(this.drawn);
  }

  /** Starts building up from the ground. */
  public arrive(): void {
    this.adopt();
    this.age = 0;
    this.shown = 1;
  }

  /** `want` is how much should be seen, 0 to 1; `ground` the height it stands on. */
  public update(dt: number, ground: number, want: number): void {
    this.age += dt;
    const step = FADE * dt;
    this.shown += Math.max(-step, Math.min(step, want - this.shown));
    const building = this.age < ARRIVE;
    const drawn = this.shown < 0.995 ? 'through' : building ? 'building' : 'solid';
    if (drawn !== this.drawn) this.draw(drawn);
    this.shownUniform.value = this.shown;
    const u = Math.min(1, this.age / ARRIVE);
    this.lineUniform.value = building ? ground - 0.1 + (this.size.high + 0.3) * (1 - (1 - u) ** 2) : WHOLE;
    // The line fades as it leaves over the top
    this.glowUniform.value.copy(this.color).multiplyScalar(building ? 3.4 * (1 - u * u * 0.8) : 0);
    this.root.visible = this.shown > 0.01;

    const r = this.age / RING;
    this.ring.visible = r < 1;
    if (r < 1) {
      const out = 1 - (1 - r) ** 3;
      const across = this.size.wide * (0.35 + out * 0.9);
      this.ring.scale.set(across, 1, across * 1.25);
      this.ring.material.opacity = (1 - r) ** 1.5 * this.shown;
    }
  }

  /** Whether it is building up at the moment. */
  public get arriving(): boolean {
    return this.age < ARRIVE;
  }

  /**
   * Solid, or mixed with what is behind it. To be seen through, each mesh first draws only its depth, so that
   * one sees the street behind a car and not the inside of its doors.
   */
  private draw(how: 'solid' | 'building' | 'through'): void {
    this.drawn = how;
    const mixed = how !== 'solid';
    this.root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.free) return;
      let clear = false;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        clear ||= (mat.userData.clear ??= mat.transparent) as boolean;
        mat.transparent = mixed || (mat.userData.clear as boolean);
      }
      mesh.renderOrder = !mixed ? 0 : clear ? 3 : 2;
      if (!clear) this.under(mesh, how === 'through');
    });
  }

  private under(mesh: THREE.Mesh, on: boolean): void {
    let under = mesh.userData.under as THREE.Mesh | undefined;
    if (!under) {
      if (!on) return;
      const skinned = mesh as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh) {
        const twin = new THREE.SkinnedMesh(mesh.geometry, UNDER);
        twin.bind(skinned.skeleton, skinned.bindMatrix);
        under = twin;
      } else under = new THREE.Mesh(mesh.geometry, UNDER);
      under.userData.free = true;
      under.frustumCulled = mesh.frustumCulled;
      under.renderOrder = 1;
      mesh.userData.under = under;
      mesh.add(under);
    }
    under.visible = on;
  }

  /** Frees the materials. What they were copied from stays. */
  public dispose(): void {
    for (const copy of this.mine) copy.dispose();
    this.ring.material.dispose();
  }
}
