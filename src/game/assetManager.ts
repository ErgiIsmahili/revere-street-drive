import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { gameStarted } from './startup';

/** The car the player starts in. Every other model waits until the game is on screen. */
const NEEDED_AT_START = new Set(['ferrari']);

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
  private textureLoader = new THREE.TextureLoader();

  constructor() {
    this.draco = new DRACOLoader();
    this.draco.setDecoderPath('./draco/');
    this.draco.setDecoderConfig({ type: 'wasm' });

    this.loader = new GLTFLoader();
    this.loader.setDRACOLoader(this.draco);
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  public async loadGLB(key: string, url: string): Promise<LoadedGLB | null> {
    if (this.cache.has(key)) {
      return this.cache.get(key) ?? null;
    }
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const promise = (async (): Promise<LoadedGLB | null> => {
      try {
        if (!NEEDED_AT_START.has(key)) await gameStarted;
        const gltf: GLTF = await this.loader.loadAsync(url);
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
        // Graceful fallback to procedural geometry in offline / build:single mode
        this.cache.set(key, null);
        return null;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  public async loadTexture(url: string): Promise<THREE.Texture | null> {
    try {
      return await this.textureLoader.loadAsync(url);
    } catch {
      return null;
    }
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
      this.loadGLB('ferrari', './models/ferrari.glb'),
      this.loadGLB('delivery_truck', './models/delivery_truck.glb'),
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
