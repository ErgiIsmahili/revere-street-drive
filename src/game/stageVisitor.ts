import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import { Gestures } from './gestures';
import type { RiggedHumanActor } from './humanCharacter';
import { pickLocomotion } from './locomotion';
import { closeUpActor, clothesOf } from './looks';
import { createRadialGradientTexture } from './textures';

/** Light that only people who are looked at up close get: from the front, and along their edges. Linear color times strength. */
export type StageLight = Record<'uKey' | 'uRim', THREE.IUniform<THREE.Color>>;

const CLOSE_UP = 'close-up';

/** Somebody's clothes with the stage's light added, that can also fade in and out without sorting. */
export function closeUp(from: THREE.MeshStandardMaterial, light: StageLight, shown: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const mat = from.clone();
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, { uShown: shown });
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uKey;
        uniform vec3 uRim;
        uniform float uShown;`
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (uShown < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > uShown) discard;`
      )
      .replace(
        '#include <opaque_fragment>',
        `float key = max(0.0, dot(normal, normalize(vec3(-0.5, 0.45, 0.75))) * 0.8 + 0.2);
        float rim = pow(1.0 - max(0.0, dot(normal, normalize(vViewPosition))), 3.0) * smoothstep(-0.2, 0.7, normal.y + abs(normal.x) * 0.6);
        outgoingLight += diffuseColor.rgb * uKey * key + uRim * rim * (0.12 + diffuseColor.rgb);
        #include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => CLOSE_UP;
  return mat;
}

let shadowShape: THREE.PlaneGeometry | null = null;
let shadowMat: THREE.MeshBasicMaterial | null = null;
/** A soft dark patch under the feet. The lower graphics levels draw no other shadows. */
function footShadow(): THREE.Mesh {
  shadowShape ??= new THREE.PlaneGeometry(1.25, 1.25).rotateX(-Math.PI / 2);
  shadowMat ??= new THREE.MeshBasicMaterial({
    map: createRadialGradientTexture('rgba(6, 9, 15, 0.7)', 'rgba(6, 9, 15, 0.26)', 'rgba(6, 9, 15, 0)'),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const shadow = new THREE.Mesh(shadowShape, shadowMat);
  shadow.position.y = 0.02;
  return shadow;
}

/** Somebody on the character screen: on their way in, standing there, or on their way out. */
export class Visitor {
  public readonly root = new THREE.Group();
  public readonly gestures: Gestures;
  /** Their model is here. */
  public ready = false;
  public state: 'waiting' | 'coming' | 'here' | 'going' | 'driving' = 'waiting';
  /** Seconds in this state, once they are ready. */
  public age = 0;
  /** Meters to the right of the mark, as the camera sees it. */
  public side = 0;
  /** Which way they are coming from or going to: 1 is the right of the picture, -1 the left. */
  public way = 1;
  private readonly shown = { value: 0 };
  private readonly actor: RiggedHumanActor;

  constructor(
    public look: LookChoice,
    private readonly light: StageLight
  ) {
    this.actor = closeUpActor(look);
    this.gestures = new Gestures(this.actor);
    this.root.visible = false;
    this.root.add(this.actor.container, footShadow());
  }

  /** True once, when their model has arrived. */
  public arrive(): boolean {
    if (this.ready || !this.actor.ready) return false;
    this.ready = true;
    this.wear(this.look);
    return true;
  }

  /** Puts on a shirt in another color. */
  public wear(look: LookChoice): void {
    this.look = look;
    const clothes = this.ready && clothesOf(look);
    if (!clothes) return;
    this.eachMesh((mesh) => {
      const old = mesh.material as THREE.Material;
      mesh.material = closeUp(clothes, this.light, this.shown);
      if (old.customProgramCacheKey() === CLOSE_UP) old.dispose();
    });
  }

  public enter(state: Visitor['state'], way = 1): void {
    this.state = state;
    this.age = 0;
    this.way = way;
  }

  /** `shown` is 0 when they cannot be seen, 1 when all of them can. */
  public pose(dt: number, x: number, y: number, z: number, heading: number, shown: number, speed: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = -heading;
    this.shown.value = shown;
    this.root.visible = this.ready && shown > 0.01;
    if (!this.root.visible) return;
    if (speed > 0.25) this.gestures.update({ dt, ...pickLocomotion(speed, 0, 'walk') }, 0.25);
    else this.gestures.update({ dt, anim: 'idle' });
  }

  /** Lets go of what is theirs alone. The shape and the pictures belong to everyone who looks like this. */
  public dispose(): void {
    this.root.removeFromParent();
    if (!this.ready) return;
    this.eachMesh((mesh) => {
      (mesh.material as THREE.Material).dispose();
      mesh.skeleton.dispose();
    });
  }

  private eachMesh(visit: (mesh: THREE.SkinnedMesh) => void): void {
    this.actor.container.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && visit(o as THREE.SkinnedMesh));
  }
}
