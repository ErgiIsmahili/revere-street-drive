import * as THREE from 'three';

/**
 * Work the game can skip or do ahead of time, so that frames stay even while driving.
 */

const placeObject = THREE.Object3D.prototype.updateMatrixWorld;

function placeVisible(object: THREE.Object3D, force: boolean): void {
  if (!object.visible) {
    // Its parent moved, so it has to be placed again when it comes back into view
    if (force) object.matrixWorldNeedsUpdate = true;
    return;
  }
  if (object.updateMatrixWorld !== placeObject && object.parent) {
    // Cameras, skinned characters and lights do more than this
    object.updateMatrixWorld(force);
    return;
  }
  if (object.matrixAutoUpdate) object.updateMatrix();
  if (object.matrixWorldNeedsUpdate || force) {
    if (object.matrixWorldAutoUpdate) {
      if (object.parent) object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
      else object.matrixWorld.copy(object.matrix);
    }
    object.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const children = object.children;
  for (let i = 0; i < children.length; i++) placeVisible(children[i], force);
}

/**
 * three.js works out where every object is on every frame, hidden or not. The city has over 20,000 and only
 * a few thousand are near enough to be shown, so hidden ones are left alone until they come into view.
 */
export function skipHiddenObjects(scene: THREE.Scene): void {
  scene.updateMatrixWorld = (force = false) => placeVisible(scene, force);
}

/** Objects handed to `renderer.compile`, which only asks for a way to visit them. */
class Batch extends THREE.Object3D {
  constructor(private readonly items: THREE.Object3D[]) {
    super();
  }
  public traverse(visit: (object: THREE.Object3D) => unknown): void {
    for (const item of this.items) visit(item);
  }
  public traverseVisible(): void {}
}

/** What about an object, besides its material, changes the shader it needs. */
function shaderTraits(mesh: THREE.Mesh): number {
  const a = mesh.geometry?.attributes ?? {};
  const inst = mesh as unknown as THREE.InstancedMesh;
  return (
    (inst.isInstancedMesh ? 1 : 0) |
    (inst.isInstancedMesh && inst.instanceColor ? 2 : 0) |
    ((mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh ? 4 : 0) |
    (a.color ? 8 : 0) |
    (a.color?.itemSize === 4 ? 16 : 0) |
    (a.uv1 ? 32 : 0) |
    (a.tangent ? 64 : 0) |
    (mesh.morphTargetInfluences?.length ? 128 : 0)
  );
}

/** Milliseconds a frame may spend preparing shaders ahead of time. Most turn out to be ready already. */
const BUDGET = 2.5;
/** Seconds after the start at which to look for materials that arrived since, such as models that load late. */
const LOOKS = [0.5, 5, 12, 25, 45];

/**
 * Prepares shaders before they are needed. A material's shader is otherwise compiled the moment something
 * using it first comes into view, which freezes the game for a blink in the middle of driving.
 */
export class ShaderWarmUp {
  private done = new WeakMap<THREE.Material, Set<number>>();
  private queue: THREE.Object3D[] = [];
  private looks = 0;
  /** When play began, or when the graphics settings last changed. */
  private since = 0;
  private first: 'waiting' | 'ready' | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    /** Where the scene is drawn before post-processing, or null for straight to the screen. */
    private readonly target: () => THREE.WebGLRenderTarget | null
  ) {}

  /**
   * Ask before drawing the first frame. Starts every shader in view at once and answers false until they
   * are ready, so the graphics chip works on them side by side and the page stays responsive.
   */
  public readyForFirstFrame(): boolean {
    if (this.first === null) {
      this.first = 'waiting';
      const ready = (): void => {
        this.first = 'ready';
      };
      this.scene.updateMatrixWorld();
      this.camera.updateMatrixWorld();
      const view = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
      );
      this.asDrawn(this.find(view), (batch) => this.renderer.compileAsync(batch, this.camera, this.scene)).then(ready, ready);
      setTimeout(ready, 5_000);
    }
    return this.first === 'ready';
  }

  /** Call after each frame. Works through what is left, a little at a time. */
  public afterFrame(): void {
    const now = performance.now();
    this.since ||= now;
    if (this.looks < LOOKS.length && now - this.since > LOOKS[this.looks] * 1000) {
      this.looks++;
      this.queue.push(...this.find(null));
      this.nearestFirst();
    }
    const until = now + BUDGET;
    while (this.queue.length > 0 && performance.now() < until) {
      try {
        this.asDrawn(this.queue.splice(0, 4), (batch) => this.renderer.compile(batch, this.camera, this.scene));
      } catch {
        // They are compiled when first drawn instead, as usual
      }
    }
  }

  private nearestFirst(): void {
    const here = this.camera.position;
    const spot = new THREE.Vector3();
    const distance = new Map<THREE.Object3D, number>();
    for (const object of this.queue) {
      const mesh = object as THREE.InstancedMesh;
      const sphere = mesh.isInstancedMesh ? mesh.boundingSphere : mesh.geometry?.boundingSphere;
      distance.set(object, sphere ? spot.copy(sphere.center).applyMatrix4(object.matrixWorld).distanceTo(here) : 0);
    }
    this.queue.sort((a, b) => distance.get(a)! - distance.get(b)!);
  }

  /** The graphics settings changed, and with them the shaders. */
  public startOver(): void {
    this.looks = 0;
    this.since = 0;
    this.queue = [];
    this.done = new WeakMap();
  }

  /** Runs a compile call as if drawing the scene, since shaders depend on where the result goes. */
  private asDrawn<T>(items: THREE.Object3D[], compile: (batch: THREE.Object3D) => T): T {
    const before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target());
    try {
      return compile(new Batch(items));
    } finally {
      this.renderer.setRenderTarget(before);
    }
  }

  /** One object for each different shader, in view or anywhere. */
  private find(view: THREE.Frustum | null): THREE.Object3D[] {
    const found: THREE.Object3D[] = [];
    const visit = (object: THREE.Object3D): void => {
      if (view && !object.visible) return;
      const mesh = object as THREE.Mesh;
      if (
        (mesh.isMesh || (object as THREE.Points).isPoints || (object as THREE.Line).isLine) &&
        mesh.material &&
        (!view || !object.frustumCulled || view.intersectsObject(object))
      ) {
        const traits = shaderTraits(mesh);
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          let known = this.done.get(material);
          if (!known) this.done.set(material, (known = new Set()));
          if (known.has(traits)) continue;
          known.add(traits);
          found.push(object);
        }
      }
      for (const child of object.children) visit(child);
    };
    visit(this.scene);
    return found;
  }
}

/** Changes text only when it is different, since setting even the same text makes the browser lay out the page again. */
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
