import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { BACKGROUND, WAITING, keepAsking, loadModel } from './downloads';
import { gameStarted } from './startup';

/** The only file that is packed with Draco. */
const PACKED = './models/ferrari.glb';

export interface LoadOptions {
  /** Start right away, even if someone else asked for it before. Every other model waits until the game is on screen. */
  now?: boolean;
  /** Keeps trying for minutes when the connection is bad. Goes without saying for models that are not needed `now`. */
  patient?: boolean;
  onProgress?: (bytesLoaded: number) => void;
}

export interface LoadedGLB {
  key: string;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  bounds: THREE.Box3;
  size: THREE.Vector3;
}

/**
 * Central GLTF/GLB asset pipeline with local Draco WASM decoding, Meshopt support,
 * in-flight request deduplication, SkeletonUtils cloning for rigged characters,
 * spatially chunked instanced GLB rendering, and graceful null fallback for offline/singlefile builds.
 */
export class AssetManager {
  private loader: GLTFLoader;
  private draco: DRACOLoader;
  private cache = new Map<string, LoadedGLB | null>();
  private inFlight = new Map<string, Promise<LoadedGLB | null>>();
  /** Starts a model that is still waiting for the game to be on screen, or for its next try. */
  private hurry = new Map<string, () => void>();
  private listeners = new Map<string, Set<(bytesLoaded: number) => void>>();
  private textures = new Map<string, Promise<THREE.Texture | null>>();
  private textureLoader = new THREE.TextureLoader();

  constructor() {
    this.loader = new GLTFLoader();
    this.draco = this.renewDraco();
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  /** One that did not get its own files never asks for them again, so it takes a new one for another try. */
  private renewDraco(): DRACOLoader {
    this.draco?.dispose();
    this.draco = new DRACOLoader();
    this.draco.setDecoderPath('./draco/');
    this.draco.setDecoderConfig({ type: 'wasm' });
    this.loader.setDRACOLoader(this.draco);
    return this.draco;
  }

  public async loadGLB(key: string, url: string, options: LoadOptions = {}): Promise<LoadedGLB | null> {
    const known = this.cache.get(key);
    // Something the player asked for is tried again if it could not be had before
    if (known || (this.cache.has(key) && !options.now)) return known ?? null;
    // Several callers can wait for the same download, and each hears how far along it is
    const listeners = this.listeners.get(key) ?? new Set();
    this.listeners.set(key, listeners);
    if (options.onProgress) listeners.add(options.onProgress);
    const existing = this.inFlight.get(key);
    if (existing) {
      if (options.now) this.hurry.get(key)?.();
      return existing;
    }

    const promise = (async (): Promise<LoadedGLB | null> => {
      try {
        if (!options.now) await Promise.race([gameStarted, new Promise<void>((go) => this.hurry.set(key, go))]);
        const gltf: GLTF = await loadModel(this.loader, url, options.now && !options.patient ? WAITING : BACKGROUND, {
          onProgress: (e) => listeners.forEach((tell) => tell(e.loaded)),
          // Somebody who needs it now does not have to wait for the next try
          onNap: (go) => this.hurry.set(key, go),
        });
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        bounds.getSize(size);

        // Normalize shadows & environment intensity on all meshes
        root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const sm = m as THREE.MeshStandardMaterial;
                if (sm.envMapIntensity === undefined || sm.envMapIntensity < 1.0) {
                  sm.envMapIntensity = 1.2;
                }
              }
            }
          }
        });

        const loaded: LoadedGLB = {
          key,
          scene: root,
          animations: gltf.animations ?? [],
          bounds,
          size,
        };
        this.cache.set(key, loaded);
        return loaded;
      } catch {
        // Graceful fallback to procedural geometry in offline / build:single mode.
        // Something the player asked for is tried again next time instead.
        if (!options.now) this.cache.set(key, null);
        if (url === PACKED) this.renewDraco();
        return null;
      } finally {
        this.inFlight.delete(key);
        this.hurry.delete(key);
        this.listeners.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  public loadTexture(url: string): Promise<THREE.Texture | null> {
    let texture = this.textures.get(url);
    if (!texture) {
      texture = keepAsking(() => this.textureLoader.loadAsync(url), WAITING).catch(() => {
        this.textures.delete(url);
        return null;
      });
      this.textures.set(url, texture);
    }
    return texture;
  }

  /** Lets go of a model and its pictures. Nothing made from it may still be on screen. */
  public release(key: string): void {
    const asset = this.cache.get(key);
    this.cache.delete(key);
    asset?.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        mat.dispose();
      }
    });
  }

  public getCached(key: string): LoadedGLB | null {
    return this.cache.get(key) ?? null;
  }

  /** Clones a rigged/skinned GLB properly using SkeletonUtils so skeletons are independent. */
  public cloneSkinned(asset: LoadedGLB): THREE.Object3D {
    return SkeletonUtils.clone(asset.scene);
  }

  /** Clones a static or hierarchical non-skinned GLB (e.g., driveable vehicle with spinning wheel nodes). */
  public cloneStatic(asset: LoadedGLB): THREE.Group {
    return asset.scene.clone(true) as THREE.Group;
  }

  public preloadCoreModels(): Promise<(LoadedGLB | null)[]> {
    return Promise.all([
      this.loadGLB('stork', './models/stork.glb'),
      this.loadGLB('pedestrian', './models/pedestrian.glb'),
      this.loadGLB('human_anim_idle', './models/anims/idle.glb'),
      this.loadGLB('human_anim_walk', './models/anims/walk.glb'),
      this.loadGLB('human_anim_jog', './models/anims/jog.glb'),
      this.loadGLB('human_anim_run', './models/anims/run.glb'),
      this.loadGLB('human_anim_def_left', './models/anims/def_left.glb'),
      this.loadGLB('human_anim_def_right', './models/anims/def_right.glb'),
      this.loadGLB('human_anim_jump', './models/anims/jump.glb'),
    ]);
  }

  public dispose(): void {
    this.draco.dispose();
  }
}

export const assetManager = new AssetManager();
