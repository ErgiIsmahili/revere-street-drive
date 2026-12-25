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

function isDrawn(object: THREE.Object3D): boolean {
  return (object as THREE.Mesh).isMesh || (object as THREE.Points).isPoints || (object as THREE.Line).isLine || (object as THREE.Sprite).isSprite;
}

/** The scene with only a few of its things in it, but the same light, so they are drawn by the same shaders. */
class SceneSlice extends THREE.Scene {
  constructor(
    private readonly whole: THREE.Scene,
    private readonly lights: THREE.Object3D[]
  ) {
    super();
    this.matrixWorldAutoUpdate = false;
  }

  public show(items: THREE.Object3D[], sky: boolean): void {
    const { whole } = this;
    this.background = sky ? whole.background : null;
    this.backgroundIntensity = whole.backgroundIntensity;
    this.environment = whole.environment;
    this.environmentIntensity = whole.environmentIntensity;
    this.fog = whole.fog;
    // Listed here without being added, which would take them out of the real scene
    this.children = [...this.lights, ...items];
  }
}

/** Milliseconds each picture may spend sending things to the graphics chip before the game starts. */
const SENDING = 14;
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
  private toStart: THREE.Object3D[] | null = null;
  private started: Promise<unknown>[] = [];
  /** What the first frame will draw and has not been handed to the graphics chip yet. */
  private unsent: THREE.Object3D[] | null = null;
  private sendable: SceneSlice | null = null;
  /** What prepare() still has to hand over, and whom to tell when that is done. */
  private readonly pending: { items: THREE.Object3D[]; done: () => void }[] = [];

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    /** Where the scene is drawn before post-processing, or null for straight to the screen. */
    private readonly target: () => THREE.WebGLRenderTarget | null
  ) {}

  /**
   * Ask before drawing the first frame. Starts every shader in view, a few each time it is asked, and answers
   * false until they are ready, so the graphics chip works on them side by side and the page stays responsive.
   */
  public readyForFirstFrame(): boolean {
    if (this.first === null) {
      this.first = 'waiting';
      this.toStart = this.find(this.view());
    }
    if (this.toStart) {
      const until = performance.now() + SENDING;
      while (this.toStart.length > 0 && performance.now() < until) {
        this.started.push(this.asDrawn(this.toStart.splice(0, 2), (batch) => this.renderer.compileAsync(batch, this.camera, this.scene)));
      }
      if (this.toStart.length === 0) {
        this.toStart = null;
        const ready = (): void => {
          this.first = 'ready';
        };
        Promise.all(this.started).then(ready, ready);
        setTimeout(ready, 5_000);
      }
    }
    return this.first === 'ready';
  }

  /**
   * Ask after readyForFirstFrame(). Hands the shapes and pictures of the first frame to the graphics chip a
   * few at a time, and answers true once that is done. Sent all at once, they stop the screen for a moment,
   * and the loading film with it.
   */
  public sentForFirstFrame(): boolean {
    if (!this.unsent) {
      const view = this.view();
      const [lights, items]: THREE.Object3D[][] = [[], []];
      this.scene.traverseVisible((object) => {
        if ((object as THREE.Light).isLight) lights.push(object);
        else if (isDrawn(object) && (!object.frustumCulled || view.intersectsObject(object))) items.push(object);
      });
      this.unsent = items;
      this.sendable = new SceneSlice(this.scene, lights);
      // The sky first, by itself: it may be a photo that still has to be wrapped around the world
      this.send([], true);
      return false;
    }
    const until = performance.now() + SENDING;
    while (this.unsent.length > 0 && performance.now() < until) this.send(this.unsent.splice(0, 6), false);
    if (this.unsent.length > 0) return false;
    this.sendable = null;
    return true;
  }

  /**
   * Gets something new ready to be drawn, a little on each frame, so that it can come into view without a pause:
   * a friend's car, say. Put it in the scene once this settles.
   */
  public async prepare(root: THREE.Object3D): Promise<void> {
    root.updateMatrixWorld(true);
    const items: THREE.Object3D[] = [];
    root.traverse((object) => isDrawn(object) && items.push(object));
    if (items.length === 0) return;
    try {
      await this.asDrawn(items, (batch) => this.renderer.compileAsync(batch, this.camera, this.scene));
    } catch {
      return; // compiled when first drawn instead, as usual
    }
    await new Promise<void>((done) => this.pending.push({ items, done }));
  }

  /** Call right before drawing each frame, which covers up what this draws. Hands over a little of what prepare() was asked for. */
  public beforeFrame(): void {
    const next = this.pending[0];
    if (!next) return;
    const lights: THREE.Object3D[] = [];
    this.scene.traverseVisible((object) => (object as THREE.Light).isLight && lights.push(object));
    const slice = new SceneSlice(this.scene, lights);
    const until = performance.now() + BUDGET;
    do {
      const some = next.items.splice(0, 2);
      const culled = some.map((object) => object.frustumCulled);
      some.forEach((object) => (object.frustumCulled = false)); // not in view, but wanted all the same
      this.send(some, false, slice);
      some.forEach((object, i) => (object.frustumCulled = culled[i]));
    } while (next.items.length > 0 && performance.now() < until);
    if (next.items.length > 0) return;
    this.pending.shift();
    next.done();
  }

  /** Draws a few things where nobody sees them, into a single pixel, which is what makes them ready. */
  private send(items: THREE.Object3D[], sky: boolean, slice = this.sendable!): void {
    const { renderer } = this;
    slice.show(items, sky);
    const target = this.target();
    const before = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    const oldTest = target ? target.scissorTest : renderer.getScissorTest();
    const oldBox = target ? target.scissor.clone() : renderer.getScissor(new THREE.Vector4());
    if (target) {
      target.scissor.set(0, 0, 1, 1);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
    } else {
      renderer.setScissor(0, 0, 1, 1);
      renderer.setScissorTest(true);
    }
    try {
      renderer.render(slice, this.camera);
    } catch {
      // They are sent when first drawn instead, as usual
    } finally {
      if (target) {
        target.scissor.copy(oldBox);
        target.scissorTest = oldTest;
      } else {
        renderer.setScissor(oldBox);
        renderer.setScissorTest(oldTest);
      }
      renderer.setRenderTarget(before);
      renderer.shadowMap.autoUpdate = shadows;
    }
  }

  private view(): THREE.Frustum {
    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    return new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
    );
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
