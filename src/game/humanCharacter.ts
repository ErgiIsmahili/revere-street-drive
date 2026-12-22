import * as THREE from 'three';
import { assetManager, LoadedGLB } from './assetManager';

export type HumanVariant = 'male' | 'female' | 'athlete_male' | 'athlete_female';
export type HumanAnimClipName =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'run'
  | 'run_back'
  | 'run_strafe_left'
  | 'run_strafe_right'
  | 'def_left'
  | 'def_right'
  | 'jump';

export type SportsPoseMode =
  | 'none'
  | 'dribble_right'
  | 'dribble_left'
  | 'dribble_crossover'
  | 'dribble_stepback'
  | 'shoot_charge'
  | 'shoot_release'
  | 'layup'
  | 'pump_fake'
  | 'dunk'
  | 'defense_clamp'
  | 'defense_steal'
  | 'defense_block'
  | 'tennis_ready'
  | 'tennis_charge'
  | 'tennis_forehand'
  | 'tennis_backhand'
  | 'tennis_slice'
  | 'tennis_serve'
  | 'tennis_lunge';

export interface JerseyStyle {
  /** Hex fill color painted cleanly onto the jersey/top UV region (preserving face, hair, skin & sneakers!) */
  jerseyHex?: string;
  /** Optional jersey number painted on front & back (e.g. "23", "11") */
  number?: string;
  /** Accent trim/number color */
  accentHex?: string;
  /** Optional athletic shorts/bottom tint (applies cleanly on multi-mesh models like athlete_female) */
  shortsHex?: string;
  /** Optional sneaker tint (applies cleanly on multi-mesh models like athlete_female) */
  shoesHex?: string;
  /** Hide eyewear on multi-mesh models when playing sports */
  hideGlasses?: boolean;
}

const ANIM_URLS: Record<HumanAnimClipName, string> = {
  idle: './models/anims/idle.glb',
  walk: './models/anims/walk.glb',
  jog: './models/anims/jog.glb',
  run: './models/anims/run.glb',
  run_back: './models/anims/run_back.glb',
  run_strafe_left: './models/anims/run_strafe_left.glb',
  run_strafe_right: './models/anims/run_strafe_right.glb',
  def_left: './models/anims/def_left.glb',
  def_right: './models/anims/def_right.glb',
  jump: './models/anims/jump.glb',
};

const HUMAN_URLS = {
  male: './models/humans/rpm_male.glb',
  female: './models/humans/rpm_fem_tpose.glb',
  athlete_female: './models/humans/rpm_female.glb',
} as const;

let sharedClipMap: Partial<Record<HumanAnimClipName, THREE.AnimationClip>> = {};
let sharedHumanPromise: Promise<void> | null = null;
const jerseyTextureCache = new Map<string, THREE.CanvasTexture>();

/**
 * Strips horizontal (X, Z) root-motion drift from Hips.position tracks while keeping
 * vertical Y bounce so locomotion clips loop seamlessly in-place under physics control.
 */
function sanitizeInPlaceClip(raw: THREE.AnimationClip, name: string): THREE.AnimationClip {
  const clip = raw.clone();
  clip.name = name;
  for (let i = 0; i < clip.tracks.length; i++) {
    const track = clip.tracks[i];
    // Retarget Mixamo animation clips (mixamorig:Hips -> Hips) onto existing Ready Player Me skeletons.
    track.name = track.name.replace(/^mixamorig:?/i, '');
    if (track.name.endsWith('Hips.position')) {
      const vals = track.values;
      if (vals.length >= 3) {
        const baseX = vals[0];
        const baseZ = vals[2];
        for (let k = 0; k < vals.length; k += 3) {
          vals[k] = baseX;
          vals[k + 2] = baseZ;
        }
      }
    }
  }
  return clip;
}

/**
 * Preloads the realistic Ready Player Me human meshes (including multi-mesh PBR athlete_female)
 * + all 10 studio mocap clips once.
 */
export function preloadHumanAssets(): Promise<void> {
  if (sharedHumanPromise) return sharedHumanPromise;
  sharedHumanPromise = (async () => {
    const animKeys = Object.keys(ANIM_URLS) as HumanAnimClipName[];
    const [male, female, ...animAssets] = await Promise.all([
      assetManager.loadGLB('human_male', HUMAN_URLS.male),
      assetManager.loadGLB('human_female', HUMAN_URLS.female),
      ...animKeys.map((k) => assetManager.loadGLB(`human_anim_${k}`, ANIM_URLS[k])),
    ]);
    void male;
    void female;
    for (let i = 0; i < animKeys.length; i++) {
      const a = animAssets[i];
      if (a && a.animations.length > 0) {
        sharedClipMap[animKeys[i]] = sanitizeInPlaceClip(a.animations[0], animKeys[i]);
      }
    }
  })();
  return sharedHumanPromise;
}

/**
 * Creates a cached custom-colored jersey texture for `rpm_male.glb` / `rpm_fem_tpose.glb`.
 * Only tints the bottom-left UV quadrant (where the sleeveless jersey front & back live),
 * keeping the realistic face, eyes, hair, skin, pants, and sneakers 100% untouched!
 */
function getCustomJerseyTexture(
  variant: HumanVariant,
  baseTex: THREE.Texture,
  style: JerseyStyle
): THREE.Texture {
  const key = `${variant}|${style.jerseyHex ?? ''}|${style.number ?? ''}|${style.accentHex ?? ''}`;
  const cached = jerseyTextureCache.get(key);
  if (cached) return cached;

  const img = baseTex.image as HTMLImageElement | ImageBitmap | HTMLCanvasElement | undefined;
  if (!img || !style.jerseyHex) return baseTex;

  const w = (img as HTMLImageElement).width || 1024;
  const h = (img as HTMLImageElement).height || 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);

  // Bottom-left quadrant (x: 0..w*0.5, y: h*0.5..h) holds the sleeveless athletic jersey!
  const jx = 0;
  const jy = Math.floor(h * 0.5);
  const jw = Math.floor(w * 0.5);
  const jh = h - jy;

  ctx.save();
  ctx.beginPath();
  ctx.rect(jx, jy, jw, jh);
  ctx.clip();

  // Preserve fabric folds & shading while cleanly recoloring the jersey fabric
  ctx.globalCompositeOperation = 'color';
  ctx.fillStyle = style.jerseyHex;
  ctx.fillRect(jx, jy, jw, jh);

  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = variant === 'female' ? 0.82 : 0.45;
  ctx.fillStyle = style.jerseyHex;
  ctx.fillRect(jx, jy, jw, jh);

  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = variant === 'male' ? 0.28 : 0.08;
  ctx.fillStyle = style.jerseyHex;
  ctx.fillRect(jx, jy, jw, jh);

  // Paint crisp NBA-style jersey number on front (left panel) & back (right panel)
  if (style.number) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.94;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = Math.round(w * 0.072);
    ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = style.accentHex || '#f8fafc';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = Math.max(2, Math.round(w * 0.005));

    // Front chest number
    const fx = Math.round(w * 0.13);
    const fy = Math.round(h * 0.78);
    ctx.strokeText(style.number, fx, fy);
    ctx.fillText(style.number, fx, fy);

    // Back jersey number (slightly larger!)
    const backFontSize = Math.round(w * 0.088);
    ctx.font = `900 ${backFontSize}px system-ui, -apple-system, sans-serif`;
    const bx = Math.round(w * 0.375);
    const by = Math.round(h * 0.79);
    ctx.strokeText(style.number, bx, by);
    ctx.fillText(style.number, bx, by);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = baseTex.flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  jerseyTextureCache.set(key, tex);
  return tex;
}

/**
 * Creates a cached custom-colored jersey texture for the dedicated `Wolf3D_Outfit_Top`
 * mesh on multi-mesh PBR characters (`rpm_female.glb`).
 */
function getMultiMeshTopTexture(
  baseTex: THREE.Texture,
  style: JerseyStyle
): THREE.Texture {
  const key = `mm_top|${style.jerseyHex ?? ''}|${style.number ?? ''}|${style.accentHex ?? ''}`;
  const cached = jerseyTextureCache.get(key);
  if (cached) return cached;

  const img = baseTex.image as HTMLImageElement | ImageBitmap | HTMLCanvasElement | undefined;
  if (!img || !style.jerseyHex) return baseTex;

  const w = (img as HTMLImageElement).width || 512;
  const h = (img as HTMLImageElement).height || 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);

  ctx.save();
  ctx.globalCompositeOperation = 'color';
  ctx.fillStyle = style.jerseyHex;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.52;
  ctx.fillStyle = style.jerseyHex;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = style.jerseyHex;
  ctx.fillRect(0, 0, w, h);

  if (style.number) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.96;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = style.accentHex || '#f8fafc';
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = Math.max(2, Math.round(w * 0.008));

    // Front chest panel on rpm_female Wolf3D_Outfit_Top UV
    ctx.font = `900 ${Math.round(w * 0.11)}px system-ui, -apple-system, sans-serif`;
    ctx.strokeText(style.number, Math.round(w * 0.72), Math.round(h * 0.36));
    ctx.fillText(style.number, Math.round(w * 0.72), Math.round(h * 0.36));

    // Back panel on rpm_female Wolf3D_Outfit_Top UV
    ctx.font = `900 ${Math.round(w * 0.125)}px system-ui, -apple-system, sans-serif`;
    ctx.strokeText(style.number, Math.round(w * 0.18), Math.round(h * 0.76));
    ctx.fillText(style.number, Math.round(w * 0.18), Math.round(h * 0.76));
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = baseTex.flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  jerseyTextureCache.set(key, tex);
  return tex;
}

export interface RiggedHumanPoseInput {
  dt: number;
  anim: HumanAnimClipName;
  animSpeed?: number;
  sportsPose?: SportsPoseMode;
  posePhase?: number; // 0..1 progress or continuous dribble phase
  posePower?: number; // 0..1 charge / swing intensity
  poseSide?: 1 | -1;  // 1 right/forehand, -1 left/backhand
  isFadeaway?: boolean;
}

const enum PoseBoneIdx {
  Hips = 0,
  Spine = 1,
  Spine1 = 2,
  Spine2 = 3,
  Head = 4,
  LeftShoulder = 5,
  LeftArm = 6,
  LeftForeArm = 7,
  LeftHand = 8,
  RightShoulder = 9,
  RightArm = 10,
  RightForeArm = 11,
  RightHand = 12,
  LeftUpLeg = 13,
  LeftLeg = 14,
  RightUpLeg = 15,
  RightLeg = 16,
  Count = 17,
}

/**
 * Drives a realistic downloaded 3D Ready Player Me human character with studio
 * motion-capture locomotion + smooth full-body procedural sports kinetic chains
 * (2K dribble, crossover, step-back, jump shot, fadeaway, layup, dunk, lockdown D,
 * steal swipe, shot block, and tennis racket swings attached directly to the RightHand bone!).
 */
export class RiggedHumanActor {
  public readonly container = new THREE.Group();
  public ready = false;
  public rightHandBone: THREE.Bone | null = null;
  public leftHandBone: THREE.Bone | null = null;

  private variant: HumanVariant;
  private targetHeight: number;
  private jerseyStyle?: JerseyStyle;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<HumanAnimClipName, THREE.AnimationAction>> = {};
  private activeAnim: HumanAnimClipName = 'idle';
  private rightHandAttachment: THREE.Object3D | null = null;

  // Cached full-body bones & zero-GC smooth additive pose-blend buffers
  private poseBones: (THREE.Bone | null)[] = new Array(PoseBoneIdx.Count).fill(null);
  private curRotX = new Float32Array(PoseBoneIdx.Count);
  private curRotY = new Float32Array(PoseBoneIdx.Count);
  private curRotZ = new Float32Array(PoseBoneIdx.Count);
  private tgtRotX = new Float32Array(PoseBoneIdx.Count);
  private tgtRotY = new Float32Array(PoseBoneIdx.Count);
  private tgtRotZ = new Float32Array(PoseBoneIdx.Count);
  private curHipsY = 0;
  private tgtHipsY = 0;

  private fallbackToHide?: THREE.Object3D;

  constructor(
    variant: HumanVariant,
    targetHeight: number,
    jerseyStyle?: JerseyStyle,
    fallbackToHide?: THREE.Object3D
  ) {
    this.variant = variant;
    this.targetHeight = targetHeight;
    this.jerseyStyle = jerseyStyle;
    this.fallbackToHide = fallbackToHide;

    void this.initAsync();
  }

  public attachToRightHand(obj: THREE.Object3D): void {
    this.rightHandAttachment = obj;
    if (this.rightHandBone) {
      this.rightHandBone.add(obj);
    }
  }

  /**
   * Writes the live world-space position of the character's LeftHand or RightHand bone
   * into `out`, forcing an up-to-date bone world matrix so ball attachments have zero 1-frame lag.
   */
  public getHandWorldPosition(side: 'left' | 'right', out: THREE.Vector3): boolean {
    if (!this.ready) return false;
    const bone = side === 'right' ? this.rightHandBone : this.leftHandBone;
    if (!bone) return false;
    bone.updateWorldMatrix(true, false);
    bone.getWorldPosition(out);
    return true;
  }

  private async initAsync(): Promise<void> {
    await preloadHumanAssets();
    const key =
      this.variant === 'athlete_female'
        ? 'human_athlete_female'
        : this.variant === 'female'
        ? 'human_female'
        : 'human_male';
    let loaded: LoadedGLB | null = assetManager.getCached(key);
    if (!loaded && this.variant === 'athlete_female') {
      loaded = await assetManager.loadGLB('human_athlete_female', HUMAN_URLS.athlete_female);
    }
    if (!loaded) return;

    const clone = assetManager.cloneSkinned(loaded);
    clone.updateMatrixWorld(true);

    // Measure & normalize height cleanly to real-world meters with sneakers seated on y=0
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    box.getSize(size);
    const scale = size.y > 0.2 ? this.targetHeight / size.y : 1;
    clone.scale.setScalar(scale);
    clone.position.y = -box.min.y * scale;
    // RPM avatars face +Z locally; rotate PI so local -Z matches our world forward (sin(h), -cos(h))
    clone.rotation.y = Math.PI;

    const isMultiMesh = this.variant === 'athlete_female';
    clone.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = obj as THREE.SkinnedMesh;
        if (sm.name === 'Wolf3D_Glasses' && this.jerseyStyle?.hideGlasses) {
          sm.visible = false;
          return;
        }
        sm.castShadow = true;
        sm.receiveShadow = true;
        sm.frustumCulled = false; // prevents skinned bounds popping during jumps/dunks
        const mats = Array.isArray(sm.material) ? sm.material : [sm.material];
        const clonedMats = mats.map((rawMat) => {
          const mat = rawMat.clone() as THREE.MeshStandardMaterial;
          if (isMultiMesh) {
            if (sm.name === 'Wolf3D_Outfit_Top') {
              if (mat.map && this.jerseyStyle?.jerseyHex) {
                mat.map = getMultiMeshTopTexture(mat.map, this.jerseyStyle);
              } else if (this.jerseyStyle?.jerseyHex) {
                mat.color.set(this.jerseyStyle.jerseyHex);
              }
              mat.roughness = 0.84;
              mat.envMapIntensity = 0.85;
            } else if (sm.name === 'Wolf3D_Outfit_Bottom') {
              if (this.jerseyStyle?.shortsHex) {
                mat.color.set(this.jerseyStyle.shortsHex);
              }
              mat.roughness = 0.86;
              mat.envMapIntensity = 0.8;
            } else if (sm.name === 'Wolf3D_Outfit_Footwear') {
              if (this.jerseyStyle?.shoesHex) {
                mat.color.set(this.jerseyStyle.shoesHex);
              }
              mat.roughness = 0.48;
              mat.envMapIntensity = 1.05;
            } else if (sm.name === 'Wolf3D_Head' || sm.name === 'Wolf3D_Body') {
              mat.roughness = 0.68;
              mat.envMapIntensity = 0.95;
            } else if (sm.name === 'EyeLeft' || sm.name === 'EyeRight') {
              mat.roughness = 0.14;
              mat.envMapIntensity = 1.3;
            } else if (sm.name === 'Wolf3D_Hair') {
              mat.roughness = 0.65;
              mat.envMapIntensity = 0.9;
            } else {
              mat.roughness = Math.min(0.88, Math.max(0.45, mat.roughness ?? 0.68));
              mat.envMapIntensity = 1.0;
            }
          } else {
            if (mat.map && this.jerseyStyle?.jerseyHex) {
              mat.map = getCustomJerseyTexture(this.variant, mat.map, this.jerseyStyle);
            }
            mat.roughness = 0.68;
            mat.envMapIntensity = 1.05;
          }
          mat.needsUpdate = true;
          return mat;
        });
        sm.material = Array.isArray(sm.material) ? clonedMats : clonedMats[0];
      }
      if ((obj as THREE.Bone).isBone) {
        const b = obj as THREE.Bone;
        switch (b.name) {
          case 'Hips':
            this.poseBones[PoseBoneIdx.Hips] = b;
            break;
          case 'Spine':
            this.poseBones[PoseBoneIdx.Spine] = b;
            break;
          case 'Spine1':
            this.poseBones[PoseBoneIdx.Spine1] = b;
            break;
          case 'Spine2':
            this.poseBones[PoseBoneIdx.Spine2] = b;
            break;
          case 'Head':
            this.poseBones[PoseBoneIdx.Head] = b;
            break;
          case 'LeftShoulder':
            this.poseBones[PoseBoneIdx.LeftShoulder] = b;
            break;
          case 'LeftArm':
            this.poseBones[PoseBoneIdx.LeftArm] = b;
            break;
          case 'LeftForeArm':
            this.poseBones[PoseBoneIdx.LeftForeArm] = b;
            break;
          case 'LeftHand':
            this.poseBones[PoseBoneIdx.LeftHand] = b;
            this.leftHandBone = b;
            break;
          case 'RightShoulder':
            this.poseBones[PoseBoneIdx.RightShoulder] = b;
            break;
          case 'RightArm':
            this.poseBones[PoseBoneIdx.RightArm] = b;
            break;
          case 'RightForeArm':
            this.poseBones[PoseBoneIdx.RightForeArm] = b;
            break;
          case 'RightHand':
            this.poseBones[PoseBoneIdx.RightHand] = b;
            this.rightHandBone = b;
            break;
          case 'LeftUpLeg':
            this.poseBones[PoseBoneIdx.LeftUpLeg] = b;
            break;
          case 'LeftLeg':
            this.poseBones[PoseBoneIdx.LeftLeg] = b;
            break;
          case 'RightUpLeg':
            this.poseBones[PoseBoneIdx.RightUpLeg] = b;
            break;
          case 'RightLeg':
            this.poseBones[PoseBoneIdx.RightLeg] = b;
            break;
        }
      }
    });

    this.container.add(clone);

    if (this.rightHandAttachment && this.rightHandBone) {
      this.rightHandBone.add(this.rightHandAttachment);
    }

    // Bind studio motion-capture clips
    const mixer = new THREE.AnimationMixer(clone);
    this.mixer = mixer;
    const clipNames = Object.keys(sharedClipMap) as HumanAnimClipName[];
    for (const cname of clipNames) {
      const clip = sharedClipMap[cname];
      if (!clip) continue;
      const act = mixer.clipAction(clip);
      if (cname === 'jump') {
        act.setLoop(THREE.LoopRepeat, Infinity);
      }
      this.actions[cname] = act;
    }

    const startAct = this.actions.idle || this.actions.walk;
    if (startAct) {
      startAct.reset().play();
      this.activeAnim = startAct === this.actions.idle ? 'idle' : 'walk';
    }

    this.ready = true;
    if (this.fallbackToHide) {
      this.fallbackToHide.visible = false;
    }
  }

  public update(input: RiggedHumanPoseInput): void {
    if (!this.ready || !this.mixer) return;

    // 1. Cross-fade motion-capture locomotion state
    const desired = this.actions[input.anim] ? input.anim : 'idle';
    if (desired !== this.activeAnim) {
      const prevAct = this.actions[this.activeAnim];
      const nextAct = this.actions[desired];
      if (nextAct) {
        nextAct.reset().setEffectiveWeight(1).play();
        if (prevAct) {
          prevAct.crossFadeTo(nextAct, 0.14, false);
        }
        this.activeAnim = desired;
      }
    }

    const activeAction = this.actions[this.activeAnim];
    if (activeAction) {
      activeAction.timeScale = input.animSpeed ?? 1.0;
    }

    this.mixer.update(input.dt);

    // 2. Reset target deltas to zero each frame, then author full-body sports kinetic chain
    const tx = this.tgtRotX;
    const ty = this.tgtRotY;
    const tz = this.tgtRotZ;
    tx.fill(0);
    ty.fill(0);
    tz.fill(0);
    this.tgtHipsY = 0;

    const pose = input.sportsPose ?? 'none';
    const ph = input.posePhase ?? 0;
    const pwr = input.posePower ?? 0;
    const side: 1 | -1 = input.poseSide ?? 1;
    const isFade = Boolean(input.isFadeaway);

    let blendSpeed = 18;

    if (pose === 'dribble_right' || pose === 'dribble_left') {
      const bounce = Math.abs(Math.sin(ph));
      const pump = 1 - bounce; // 1 when pushing ball down, 0 at apex
      const isRight = pose === 'dribble_right';
      const dribArm = isRight ? PoseBoneIdx.RightArm : PoseBoneIdx.LeftArm;
      const dribFore = isRight ? PoseBoneIdx.RightForeArm : PoseBoneIdx.LeftForeArm;
      const dribHand = isRight ? PoseBoneIdx.RightHand : PoseBoneIdx.LeftHand;
      const guardArm = isRight ? PoseBoneIdx.LeftArm : PoseBoneIdx.RightArm;
      const guardFore = isRight ? PoseBoneIdx.LeftForeArm : PoseBoneIdx.RightForeArm;
      const sign = isRight ? 1 : -1;

      this.tgtHipsY = -0.045 - pump * 0.015;
      tx[PoseBoneIdx.LeftUpLeg] = -0.18;
      tx[PoseBoneIdx.RightUpLeg] = -0.18;
      tx[PoseBoneIdx.LeftLeg] = -0.22;
      tx[PoseBoneIdx.RightLeg] = -0.22;

      tx[PoseBoneIdx.Spine] = 0.12 + pump * 0.03;
      tx[PoseBoneIdx.Spine1] = 0.06;
      ty[PoseBoneIdx.Spine1] = -sign * 0.10;
      tx[PoseBoneIdx.Head] = -0.12; // keep eyes up on rim!

      tx[dribArm] = -(0.48 - pump * 0.28);
      tz[dribArm] = -sign * (0.14 + bounce * 0.08);
      tz[dribFore] = sign * (0.58 + bounce * 0.34);
      tx[dribHand] = pump * 0.42 - 0.12;

      tx[guardArm] = -0.34;
      tz[guardArm] = sign * 0.22;
      tz[guardFore] = -sign * 0.56;
    } else if (pose === 'dribble_crossover') {
      blendSpeed = 24;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const snap = Math.sin(u * Math.PI);
      this.tgtHipsY = -0.085 * snap - 0.045;
      tx[PoseBoneIdx.LeftUpLeg] = -0.28 * snap - 0.12;
      tx[PoseBoneIdx.RightUpLeg] = -0.28 * snap - 0.12;
      tx[PoseBoneIdx.LeftLeg] = -0.34 * snap - 0.14;
      tx[PoseBoneIdx.RightLeg] = -0.34 * snap - 0.14;

      tx[PoseBoneIdx.Spine] = 0.22 * snap + 0.08;
      ty[PoseBoneIdx.Spine1] = side * 0.34 * snap;
      tz[PoseBoneIdx.Spine2] = -side * 0.14 * snap;
      tx[PoseBoneIdx.Head] = -0.18 * snap;

      tx[PoseBoneIdx.RightArm] = -(0.62 + 0.22 * (1 - u));
      tz[PoseBoneIdx.RightArm] = 0.28 * snap;
      tz[PoseBoneIdx.RightForeArm] = 0.68 + 0.26 * snap;

      tx[PoseBoneIdx.LeftArm] = -(0.62 + 0.22 * u);
      tz[PoseBoneIdx.LeftArm] = -0.28 * snap;
      tz[PoseBoneIdx.LeftForeArm] = -(0.68 + 0.26 * snap);
    } else if (pose === 'dribble_stepback') {
      blendSpeed = 24;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const snap = Math.sin(u * Math.PI);
      this.tgtHipsY = -0.075 * snap - 0.03;
      tx[PoseBoneIdx.LeftUpLeg] = -0.26 * snap;
      tx[PoseBoneIdx.RightUpLeg] = -0.22 * snap;
      tx[PoseBoneIdx.LeftLeg] = -0.32 * snap;
      tx[PoseBoneIdx.RightLeg] = -0.24 * snap;

      tx[PoseBoneIdx.Spine] = -0.06 * snap;
      tx[PoseBoneIdx.Spine1] = -0.16 * snap;
      tx[PoseBoneIdx.Head] = 0.14 * snap;

      // Tuck ball tightly into shooting pocket off the step-back hop
      tx[PoseBoneIdx.RightArm] = -(0.72 + 0.2 * snap);
      ty[PoseBoneIdx.RightArm] = 0.28;
      tz[PoseBoneIdx.RightForeArm] = 0.85;
      tx[PoseBoneIdx.LeftArm] = -(0.68 + 0.2 * snap);
      ty[PoseBoneIdx.LeftArm] = -0.28;
      tz[PoseBoneIdx.LeftForeArm] = -0.82;
    } else if (pose === 'shoot_charge' || pose === 'pump_fake') {
      blendSpeed = 22;
      const lift = pose === 'pump_fake' ? 0.68 : THREE.MathUtils.clamp(pwr, 0, 1);
      const dip = pose === 'pump_fake' ? 0.25 : Math.sin(Math.min(1, lift / 0.48) * Math.PI) * (1 - lift * 0.6);

      this.tgtHipsY = -0.07 * dip;
      tx[PoseBoneIdx.LeftUpLeg] = -0.24 * dip;
      tx[PoseBoneIdx.RightUpLeg] = -0.24 * dip;
      tx[PoseBoneIdx.LeftLeg] = -0.30 * dip;
      tx[PoseBoneIdx.RightLeg] = -0.30 * dip;

      tx[PoseBoneIdx.Spine] = 0.08 * dip - (isFade ? 0.12 * lift : 0);
      tx[PoseBoneIdx.Spine1] = -0.08 * lift - (isFade ? 0.14 * lift : 0);
      ty[PoseBoneIdx.Spine2] = -0.12 * lift; // classic shooting shoulder slight turn
      tx[PoseBoneIdx.Head] = -(0.08 + 0.08 * lift);

      // High L-shape shooting pocket above forehead + cocked wrist
      tx[PoseBoneIdx.RightArm] = -(0.92 + lift * 0.62);
      ty[PoseBoneIdx.RightArm] = 0.34;
      tz[PoseBoneIdx.RightArm] = 0.22;
      tz[PoseBoneIdx.RightForeArm] = 0.86 - lift * 0.16;
      tx[PoseBoneIdx.RightHand] = -0.38 * lift;

      // Guide hand cupping side of ball
      tx[PoseBoneIdx.LeftArm] = -(0.86 + lift * 0.50);
      ty[PoseBoneIdx.LeftArm] = -0.36;
      tz[PoseBoneIdx.LeftArm] = -0.22;
      tz[PoseBoneIdx.LeftForeArm] = -0.78;
    } else if (pose === 'shoot_release') {
      blendSpeed = 26;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const flick = Math.min(1, u * 3.0);

      tx[PoseBoneIdx.Spine1] = isFade ? -0.22 : -0.05;
      tx[PoseBoneIdx.Spine2] = isFade ? -0.10 : 0.0;
      ty[PoseBoneIdx.Spine2] = -0.08;
      tx[PoseBoneIdx.Head] = -0.14;

      if (isFade) {
        tx[PoseBoneIdx.RightUpLeg] = -0.18;
        tx[PoseBoneIdx.LeftUpLeg] = -0.32;
        tx[PoseBoneIdx.LeftLeg] = -0.28;
      }

      // High follow-through extension + crisp goose-neck wrist flick
      tx[PoseBoneIdx.RightArm] = -(1.65 + flick * 0.2);
      ty[PoseBoneIdx.RightArm] = 0.24;
      tz[PoseBoneIdx.RightArm] = 0.16;
      tz[PoseBoneIdx.RightForeArm] = 0.26 * (1 - flick * 0.55);
      tx[PoseBoneIdx.RightHand] = 0.55 * flick;

      // Guide hand stays poised alongside release
      tx[PoseBoneIdx.LeftArm] = -1.32;
      ty[PoseBoneIdx.LeftArm] = -0.28;
      tz[PoseBoneIdx.LeftArm] = -0.20;
      tz[PoseBoneIdx.LeftForeArm] = -0.34;
    } else if (pose === 'layup') {
      blendSpeed = 24;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const reach = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5);

      // Driving finger-roll with high opposite knee
      tx[PoseBoneIdx.Spine] = 0.10 * (1 - reach);
      tx[PoseBoneIdx.Spine1] = -0.08 * reach;
      ty[PoseBoneIdx.Spine2] = -0.18 * reach;
      tx[PoseBoneIdx.LeftUpLeg] = -0.52 * reach;
      tx[PoseBoneIdx.LeftLeg] = -0.58 * reach;
      tx[PoseBoneIdx.RightUpLeg] = 0.12 * reach;

      tx[PoseBoneIdx.RightArm] = -(1.45 + reach * 0.72);
      ty[PoseBoneIdx.RightArm] = 0.22;
      tz[PoseBoneIdx.RightArm] = 0.14;
      tz[PoseBoneIdx.RightForeArm] = 0.24 * (1 - reach * 0.7);
      tx[PoseBoneIdx.RightHand] = 0.34 * reach;

      tx[PoseBoneIdx.LeftArm] = -0.78;
      tz[PoseBoneIdx.LeftArm] = -0.26;
      tz[PoseBoneIdx.LeftForeArm] = -0.62;
    } else if (pose === 'dunk') {
      blendSpeed = 28;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      if (u < 0.55) {
        // Phase 1: Explosive flight cock-back behind head
        const k = u / 0.55;
        tx[PoseBoneIdx.Spine] = -0.14 * k;
        tx[PoseBoneIdx.Spine1] = -0.24 * k;
        tx[PoseBoneIdx.LeftUpLeg] = -0.45 * k;
        tx[PoseBoneIdx.RightUpLeg] = -0.35 * k;
        tx[PoseBoneIdx.LeftLeg] = -0.62 * k;
        tx[PoseBoneIdx.RightLeg] = -0.55 * k;

        tx[PoseBoneIdx.RightArm] = -(2.15 + 0.45 * k);
        tz[PoseBoneIdx.RightArm] = -0.12 * k;
        tz[PoseBoneIdx.RightForeArm] = 0.35 * k;
        tx[PoseBoneIdx.LeftArm] = -(1.95 + 0.32 * k);
        tz[PoseBoneIdx.LeftForeArm] = -0.32 * k;
      } else {
        // Phase 2: Rim-rocking smash down + torso crunch
        const k = (u - 0.55) / 0.45;
        const slam = Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.5);
        tx[PoseBoneIdx.Spine] = 0.18 * slam;
        tx[PoseBoneIdx.Spine1] = 0.22 * slam;
        tx[PoseBoneIdx.LeftUpLeg] = -0.28 * (1 - k);
        tx[PoseBoneIdx.RightUpLeg] = -0.24 * (1 - k);
        tx[PoseBoneIdx.LeftLeg] = -0.35 * (1 - k);
        tx[PoseBoneIdx.RightLeg] = -0.32 * (1 - k);

        tx[PoseBoneIdx.RightArm] = -(2.55 - slam * 1.38);
        tx[PoseBoneIdx.RightHand] = 0.6 * slam;
        tx[PoseBoneIdx.LeftArm] = -(2.25 - slam * 1.2);
      }
    } else if (pose === 'defense_clamp') {
      const sway = Math.sin(ph * 6.5) * 0.14;
      this.tgtHipsY = -0.075;
      tx[PoseBoneIdx.LeftUpLeg] = -0.28;
      tx[PoseBoneIdx.RightUpLeg] = -0.28;
      tx[PoseBoneIdx.LeftLeg] = -0.34;
      tx[PoseBoneIdx.RightLeg] = -0.34;

      tx[PoseBoneIdx.Spine] = 0.16;
      tx[PoseBoneIdx.Spine1] = 0.05;
      tx[PoseBoneIdx.Head] = -0.14;

      tx[PoseBoneIdx.RightArm] = -0.58;
      tz[PoseBoneIdx.RightArm] = -(0.42 + sway);
      tz[PoseBoneIdx.RightForeArm] = 0.44;
      tx[PoseBoneIdx.LeftArm] = -0.58;
      tz[PoseBoneIdx.LeftArm] = 0.42 + sway;
      tz[PoseBoneIdx.LeftForeArm] = -0.44;
    } else if (pose === 'defense_steal') {
      blendSpeed = 28;
      const swipe = Math.sin(Math.min(1, ph) * Math.PI);
      this.tgtHipsY = -0.07 * swipe;
      tx[PoseBoneIdx.Spine] = 0.24 * swipe;
      ty[PoseBoneIdx.Spine1] = -0.44 * swipe;
      tx[PoseBoneIdx.RightArm] = -(1.05 * swipe + 0.25);
      tz[PoseBoneIdx.RightArm] = 0.28 * swipe;
      tz[PoseBoneIdx.RightForeArm] = 0.25 * (1 - swipe);
      tx[PoseBoneIdx.LeftArm] = -0.42;
      tz[PoseBoneIdx.LeftArm] = 0.35;
    } else if (pose === 'defense_block') {
      blendSpeed = 26;
      tx[PoseBoneIdx.Spine1] = -0.10;
      tx[PoseBoneIdx.Head] = -0.16;
      tx[PoseBoneIdx.RightArm] = -2.42;
      tz[PoseBoneIdx.RightArm] = 0.08;
      tx[PoseBoneIdx.LeftArm] = -2.32;
      tz[PoseBoneIdx.LeftArm] = -0.08;
    } else if (pose === 'tennis_ready') {
      const splitBob = Math.sin(ph * 4.5) * 0.012;
      this.tgtHipsY = -0.055 + splitBob;
      tx[PoseBoneIdx.LeftUpLeg] = -0.22;
      tx[PoseBoneIdx.RightUpLeg] = -0.22;
      tx[PoseBoneIdx.LeftLeg] = -0.28;
      tx[PoseBoneIdx.RightLeg] = -0.28;

      tx[PoseBoneIdx.Spine] = 0.14;
      tx[PoseBoneIdx.Head] = -0.10;

      tx[PoseBoneIdx.RightArm] = -0.48;
      tz[PoseBoneIdx.RightArm] = 0.12;
      tz[PoseBoneIdx.RightForeArm] = 0.62;
      tx[PoseBoneIdx.LeftArm] = -0.42;
      tz[PoseBoneIdx.LeftArm] = -0.12;
      tz[PoseBoneIdx.LeftForeArm] = -0.52;
    } else if (pose === 'tennis_charge') {
      blendSpeed = 20;
      const coil = 0.4 + THREE.MathUtils.clamp(pwr, 0, 1) * 0.6;
      const isFh = side >= 0;
      this.tgtHipsY = -0.065 * coil;
      tx[PoseBoneIdx.LeftUpLeg] = -0.24 * coil;
      tx[PoseBoneIdx.RightUpLeg] = -0.24 * coil;
      tx[PoseBoneIdx.LeftLeg] = -0.30 * coil;
      tx[PoseBoneIdx.RightLeg] = -0.30 * coil;

      tx[PoseBoneIdx.Spine] = 0.14;
      ty[PoseBoneIdx.Spine1] = (isFh ? -0.48 : 0.48) * coil;
      ty[PoseBoneIdx.Spine2] = (isFh ? -0.24 : 0.24) * coil;
      ty[PoseBoneIdx.Head] = (isFh ? 0.36 : -0.36) * coil; // keep eyes locked on incoming ball!

      if (isFh) {
        tx[PoseBoneIdx.RightArm] = -0.30;
        tz[PoseBoneIdx.RightArm] = -(0.52 + coil * 0.42);
        tz[PoseBoneIdx.RightForeArm] = 0.46;
        tx[PoseBoneIdx.LeftArm] = -0.68 * coil;
        tz[PoseBoneIdx.LeftArm] = -0.28 * coil;
      } else {
        tx[PoseBoneIdx.RightArm] = -(0.52 + coil * 0.22);
        tz[PoseBoneIdx.RightArm] = 0.56 * coil;
        tz[PoseBoneIdx.RightForeArm] = 0.64;
        tx[PoseBoneIdx.LeftArm] = -(0.46 + coil * 0.22);
        tz[PoseBoneIdx.LeftArm] = -0.42 * coil;
        tz[PoseBoneIdx.LeftForeArm] = -0.52;
      }
    } else if (pose === 'tennis_forehand') {
      blendSpeed = 28;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const whip = Math.sin(u * Math.PI);
      const follow = Math.min(1, u * 1.45);
      this.tgtHipsY = -0.05 * (1 - u * 0.5);
      tx[PoseBoneIdx.Spine] = 0.10;
      ty[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(-0.46, 0.54, follow);
      ty[PoseBoneIdx.Spine2] = THREE.MathUtils.lerp(-0.22, 0.30, follow);
      ty[PoseBoneIdx.Head] = -0.24 * follow;

      // Low-to-high topspin whip finishing across the left shoulder
      tx[PoseBoneIdx.RightArm] = -(0.35 + whip * 1.38 + follow * 0.25);
      tz[PoseBoneIdx.RightArm] = THREE.MathUtils.lerp(-0.72, 0.52, follow);
      tz[PoseBoneIdx.RightForeArm] = 0.42 + follow * 0.38;
      tx[PoseBoneIdx.RightHand] = -0.28 * whip;

      tx[PoseBoneIdx.LeftArm] = -0.42;
      tz[PoseBoneIdx.LeftArm] = -0.35 * follow;
    } else if (pose === 'tennis_backhand') {
      blendSpeed = 28;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const whip = Math.sin(u * Math.PI);
      const follow = Math.min(1, u * 1.45);
      this.tgtHipsY = -0.05 * (1 - u * 0.5);
      tx[PoseBoneIdx.Spine] = 0.10;
      ty[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(0.46, -0.52, follow);
      ty[PoseBoneIdx.Spine2] = THREE.MathUtils.lerp(0.22, -0.28, follow);
      ty[PoseBoneIdx.Head] = 0.24 * follow;

      // Two-handed backhand feel finishing high over right shoulder
      tx[PoseBoneIdx.RightArm] = -(0.48 + whip * 1.25 + follow * 0.22);
      tz[PoseBoneIdx.RightArm] = THREE.MathUtils.lerp(0.58, -0.62, follow);
      tz[PoseBoneIdx.RightForeArm] = 0.52;

      tx[PoseBoneIdx.LeftArm] = -(0.42 + whip * 1.15);
      tz[PoseBoneIdx.LeftArm] = THREE.MathUtils.lerp(-0.48, 0.32, follow);
      tz[PoseBoneIdx.LeftForeArm] = -0.55;
    } else if (pose === 'tennis_slice') {
      blendSpeed = 26;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const carve = Math.sin(u * Math.PI);
      const follow = Math.min(1, u * 1.35);
      this.tgtHipsY = -0.07 * follow;
      tx[PoseBoneIdx.Spine] = 0.16;
      ty[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(-0.34, 0.28, follow);

      // High-to-low carving drop-slice motion
      tx[PoseBoneIdx.RightArm] = THREE.MathUtils.lerp(-1.35, -0.28, follow);
      tz[PoseBoneIdx.RightArm] = THREE.MathUtils.lerp(-0.48, 0.38, follow);
      tz[PoseBoneIdx.RightForeArm] = 0.32 + carve * 0.22;
      tx[PoseBoneIdx.LeftArm] = -0.52;
      tz[PoseBoneIdx.LeftArm] = -0.28;
    } else if (pose === 'tennis_serve') {
      blendSpeed = 26;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      if (u < 0.38) {
        // Phase 1: Left-arm ball toss upward + slight knee load
        const k = u / 0.38;
        this.tgtHipsY = -0.055 * k;
        tx[PoseBoneIdx.LeftUpLeg] = -0.20 * k;
        tx[PoseBoneIdx.RightUpLeg] = -0.20 * k;
        tx[PoseBoneIdx.LeftLeg] = -0.24 * k;
        tx[PoseBoneIdx.RightLeg] = -0.24 * k;
        tx[PoseBoneIdx.LeftArm] = -1.65 * k;
        tx[PoseBoneIdx.RightArm] = -0.55 * k;
        tz[PoseBoneIdx.RightArm] = -0.35 * k;
        tx[PoseBoneIdx.Head] = -0.25 * k;
      } else if (u < 0.56) {
        // Phase 2: Trophy pose with elbow dropped behind head
        const k = (u - 0.38) / 0.18;
        this.tgtHipsY = -0.07;
        tx[PoseBoneIdx.LeftUpLeg] = -0.28;
        tx[PoseBoneIdx.RightUpLeg] = -0.28;
        tx[PoseBoneIdx.LeftLeg] = -0.34;
        tx[PoseBoneIdx.RightLeg] = -0.34;
        tx[PoseBoneIdx.Spine1] = -0.18 * k;
        ty[PoseBoneIdx.Spine1] = -0.28 * k;
        tx[PoseBoneIdx.LeftArm] = -1.95;
        tx[PoseBoneIdx.RightArm] = -(0.55 + 1.55 * k);
        tz[PoseBoneIdx.RightArm] = -0.42;
        tz[PoseBoneIdx.RightForeArm] = 1.05 * k;
        tx[PoseBoneIdx.Head] = -0.32;
      } else {
        // Phase 3: Explosive overhead smash + pike follow-through
        const k = (u - 0.56) / 0.44;
        const strike = Math.sin(Math.min(1, k * 1.45) * Math.PI * 0.5);
        this.tgtHipsY = -0.07 * (1 - strike);
        tx[PoseBoneIdx.Spine] = 0.22 * strike;
        tx[PoseBoneIdx.Spine1] = 0.26 * strike;
        ty[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(-0.28, 0.36, strike);
        tx[PoseBoneIdx.RightArm] = THREE.MathUtils.lerp(-2.45, -0.52, strike);
        tz[PoseBoneIdx.RightArm] = THREE.MathUtils.lerp(-0.28, 0.46, strike);
        tz[PoseBoneIdx.RightForeArm] = 0.9 * (1 - strike);
        tx[PoseBoneIdx.RightHand] = 0.42 * strike;
        tx[PoseBoneIdx.LeftArm] = -1.95 * (1 - strike * 0.85);
      }
    } else if (pose === 'tennis_lunge') {
      blendSpeed = 28;
      this.tgtHipsY = -0.11;
      tx[PoseBoneIdx.LeftUpLeg] = -0.36;
      tx[PoseBoneIdx.RightUpLeg] = 0.24;
      tx[PoseBoneIdx.LeftLeg] = -0.42;
      tx[PoseBoneIdx.Spine] = 0.36;
      ty[PoseBoneIdx.Spine1] = side * 0.36;
      tx[PoseBoneIdx.RightArm] = -1.42;
      tz[PoseBoneIdx.RightArm] = -side * 0.28;
      tx[PoseBoneIdx.LeftArm] = 0.22;
      tz[PoseBoneIdx.LeftArm] = -0.42;
    }

    // 3. Smoothly interpolate current additive deltas toward target deltas (zero snapping!)
    const alpha = 1 - Math.exp(-blendSpeed * Math.max(0.001, input.dt));
    const cx = this.curRotX;
    const cy = this.curRotY;
    const cz = this.curRotZ;

    this.curHipsY += (this.tgtHipsY - this.curHipsY) * alpha;
    const hips = this.poseBones[PoseBoneIdx.Hips];
    if (hips && Math.abs(this.curHipsY) > 0.0005) {
      hips.position.y += this.curHipsY;
    }

    for (let i = 1; i < PoseBoneIdx.Count; i++) {
      cx[i] += (tx[i] - cx[i]) * alpha;
      cy[i] += (ty[i] - cy[i]) * alpha;
      cz[i] += (tz[i] - cz[i]) * alpha;
      const bone = this.poseBones[i];
      if (!bone) continue;
      if (Math.abs(cx[i]) > 0.0005) bone.rotation.x += cx[i];
      if (Math.abs(cy[i]) > 0.0005) bone.rotation.y += cy[i];
      if (Math.abs(cz[i]) > 0.0005) bone.rotation.z += cz[i];
    }
  }
}
