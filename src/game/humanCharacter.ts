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
  | 'shoot_charge'
  | 'shoot_release'
  | 'pump_fake'
  | 'dunk'
  | 'defense_clamp'
  | 'defense_steal'
  | 'defense_block'
  | 'tennis_ready'
  | 'tennis_charge'
  | 'tennis_forehand'
  | 'tennis_backhand'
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
}

/**
 * Drives a realistic downloaded 3D Ready Player Me human character with studio
 * motion-capture locomotion + live procedural upper-body sports bone overrides
 * (2K dribble, jump shot, dunk, lockdown defensive hands, steal swipe, shot block,
 * and tennis racket swings attached directly to the real RightHand bone!).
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

  // Cached upper-body bones for zero-GC live sports pose layering
  private spineBone: THREE.Bone | null = null;
  private spine1Bone: THREE.Bone | null = null;
  private leftArmBone: THREE.Bone | null = null;
  private leftForeArmBone: THREE.Bone | null = null;
  private rightArmBone: THREE.Bone | null = null;
  private rightForeArmBone: THREE.Bone | null = null;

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
        if (b.name === 'Spine') this.spineBone = b;
        else if (b.name === 'Spine1') this.spine1Bone = b;
        else if (b.name === 'LeftArm') this.leftArmBone = b;
        else if (b.name === 'LeftForeArm') this.leftForeArmBone = b;
        else if (b.name === 'LeftHand') this.leftHandBone = b;
        else if (b.name === 'RightArm') this.rightArmBone = b;
        else if (b.name === 'RightForeArm') this.rightForeArmBone = b;
        else if (b.name === 'RightHand') this.rightHandBone = b;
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
          prevAct.crossFadeTo(nextAct, 0.16, false);
        }
        this.activeAnim = desired;
      }
    }

    const activeAction = this.actions[this.activeAnim];
    if (activeAction) {
      activeAction.timeScale = input.animSpeed ?? 1.0;
    }

    this.mixer.update(input.dt);

    // 2. Layer subtle additive upper-body sports deltas right over the studio mocap skeleton
    // (Never overwrite to absolute 0 -> prevents snapping RPM bones back toward T-pose!)
    const pose = input.sportsPose ?? 'none';
    if (pose === 'none') return;

    const ph = input.posePhase ?? 0;
    const pwr = input.posePower ?? 0;

    if (pose === 'dribble_right' || pose === 'dribble_left') {
      const bounce = Math.abs(Math.sin(ph));
      const isRight = pose === 'dribble_right';
      const dribArm = isRight ? this.rightArmBone : this.leftArmBone;
      const dribFore = isRight ? this.rightForeArmBone : this.leftForeArmBone;
      const guardArm = isRight ? this.leftArmBone : this.rightArmBone;
      const guardFore = isRight ? this.leftForeArmBone : this.rightForeArmBone;

      if (this.spineBone) this.spineBone.rotation.x += 0.1;
      if (dribArm) {
        dribArm.rotation.x -= 0.45 - (1 - bounce) * 0.25;
      }
      if (dribFore) {
        dribFore.rotation.z += isRight ? 0.55 + bounce * 0.35 : -(0.55 + bounce * 0.35);
      }
      if (guardArm) {
        guardArm.rotation.x -= 0.28;
      }
      if (guardFore) {
        guardFore.rotation.z += isRight ? -0.45 : 0.45;
      }
    } else if (pose === 'shoot_charge' || pose === 'pump_fake') {
      const lift = pose === 'pump_fake' ? 0.65 : 0.45 + pwr * 0.75;
      if (this.spine1Bone) this.spine1Bone.rotation.x -= 0.06 * lift;
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 0.85 + lift * 0.48;
        this.rightArmBone.rotation.y += 0.36;
        this.rightArmBone.rotation.z += 0.22;
      }
      if (this.rightForeArmBone) {
        this.rightForeArmBone.rotation.z += 0.82;
      }
      if (this.leftArmBone) {
        this.leftArmBone.rotation.x -= 0.8 + lift * 0.42;
        this.leftArmBone.rotation.y -= 0.36;
        this.leftArmBone.rotation.z -= 0.22;
      }
      if (this.leftForeArmBone) {
        this.leftForeArmBone.rotation.z -= 0.78;
      }
    } else if (pose === 'shoot_release') {
      // High NBA jump-shot release with tucked forward follow-through
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 1.45;
        this.rightArmBone.rotation.y += 0.3;
        this.rightArmBone.rotation.z += 0.18;
      }
      if (this.leftArmBone) {
        this.leftArmBone.rotation.x -= 1.25;
        this.leftArmBone.rotation.y -= 0.3;
        this.leftArmBone.rotation.z -= 0.18;
      }
    } else if (pose === 'dunk') {
      // Explosive rim-rocking slam dunk pose!
      if (this.spine1Bone) this.spine1Bone.rotation.x += 0.14;
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 2.35 - ph * 0.95;
      }
      if (this.leftArmBone) {
        this.leftArmBone.rotation.x -= 2.15 - ph * 0.85;
      }
    } else if (pose === 'defense_clamp') {
      // Classic 2K Lockdown D: athletic knees-bent stance with active perimeter hands!
      if (this.spineBone) this.spineBone.rotation.x += 0.08;
      const sway = Math.sin(ph * 6.5) * 0.12;
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 0.55;
        this.rightArmBone.rotation.z -= 0.35 + sway;
      }
      if (this.rightForeArmBone) {
        this.rightForeArmBone.rotation.z += 0.45;
      }
      if (this.leftArmBone) {
        this.leftArmBone.rotation.x -= 0.55;
        this.leftArmBone.rotation.z += 0.35 + sway;
      }
      if (this.leftForeArmBone) {
        this.leftForeArmBone.rotation.z -= 0.45;
      }
    } else if (pose === 'defense_steal') {
      // Quick reach-in swipe across the lane!
      const swipe = Math.sin(Math.min(1, ph) * Math.PI);
      if (this.spine1Bone) this.spine1Bone.rotation.y -= 0.38 * swipe;
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 0.95 * swipe + 0.25;
      }
    } else if (pose === 'defense_block') {
      // Full-wingspan vertical contest / chase-down block swat!
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 2.35;
      }
      if (this.leftArmBone) {
        this.leftArmBone.rotation.x -= 2.25;
      }
    } else if (pose === 'tennis_ready') {
      if (this.spineBone) this.spineBone.rotation.x += 0.08;
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 0.38;
      }
      if (this.rightForeArmBone) {
        this.rightForeArmBone.rotation.z += 0.55;
      }
      if (this.leftArmBone) {
        this.leftArmBone.rotation.x -= 0.32;
      }
      if (this.leftForeArmBone) {
        this.leftForeArmBone.rotation.z -= 0.45;
      }
    } else if (pose === 'tennis_charge') {
      // Backswing windup
      if (this.spine1Bone) this.spine1Bone.rotation.y -= 0.42 * (0.4 + pwr * 0.6);
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 0.25;
        this.rightArmBone.rotation.z -= 0.45 + pwr * 0.35;
      }
      if (this.rightForeArmBone) {
        this.rightForeArmBone.rotation.z += 0.45;
      }
    } else if (pose === 'tennis_forehand' || pose === 'tennis_backhand') {
      const s = Math.sin(Math.min(1, ph) * Math.PI);
      const isFh = pose === 'tennis_forehand';
      if (this.spine1Bone) this.spine1Bone.rotation.y += (isFh ? 0.48 : -0.48) * s;
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 0.45 + s * 1.15;
      }
      if (this.rightForeArmBone) {
        this.rightForeArmBone.rotation.z += 0.35;
      }
    } else if (pose === 'tennis_serve') {
      const s = Math.sin(Math.min(1, ph) * Math.PI);
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 2.25 - s * 1.35;
      }
      if (this.leftArmBone) {
        this.leftArmBone.rotation.x -= 1.25 * (1 - s);
      }
    } else if (pose === 'tennis_lunge') {
      // Dramatic full-stretch diving lunge reach!
      if (this.spineBone) this.spineBone.rotation.x += 0.32;
      if (this.rightArmBone) {
        this.rightArmBone.rotation.x -= 1.25;
      }
    }
  }
}
