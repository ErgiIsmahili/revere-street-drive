import * as THREE from 'three';
import {
  beatAt,
  dribbleHeight,
  hitsFloor,
  isBallClip,
  isSameHandDribble,
  matchDribblePhase,
  matchStridePhase,
  rightHandClip,
} from './locomotion';
import { isParty, newParty, partyAt, type Arm, type PartyPose } from './celebrations';
import { CROWN_Y, buildCrown } from './crown';
import { fingersFor, leftWristOnRacket, newStrokePose, strokeAt, StrokeName, V3 } from './tennisStrokes';
import { holdLong, type Hand } from './gunHold';
import type { TwoHands } from './gunMoves';
import { assetManager, LoadedGLB } from './assetManager';
import { loadPerson, personMaterial, PersonId, useOldPeople } from './people';

export type HumanVariant = 'male' | 'female' | 'athlete_male' | 'athlete_female';
type BodyClipName =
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
/** Whole-body dribbling clips that also move the ball, for the right hand. */
export type BallClipName =
  | 'ball_idle'
  | 'ball_walk'
  | 'ball_drive'
  | 'ball_run'
  | 'ball_side'
  | 'ball_strafe_left'
  | 'ball_strafe_right'
  | 'ball_back'
  | 'ball_run_back'
  | 'ball_cross';
export type HumanAnimClipName = BodyClipName | BallClipName | `${BallClipName}_lefty`;

export type SportsPoseMode =
  | 'none'
  | 'wave'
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
  | 'aim_pistol'
  | 'tennis_stroke'
  /** A celebration (celebrations.ts), where `posePhase` is how long it has been on (s) and `posePower` 1 turns them around for it. */
  | PartyPose;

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

const ANIM_URLS: Record<BodyClipName, string> = {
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

const BALL_CLIPS: readonly BallClipName[] = [
  'ball_idle',
  'ball_walk',
  'ball_drive',
  'ball_run',
  'ball_side',
  'ball_strafe_left',
  'ball_strafe_right',
  'ball_back',
  'ball_run_back',
  'ball_cross',
];
/**
 * The dribbling clips were made for the exact arm and leg lengths of these two, who have the same body, and they
 * always know them. Everybody else can learn them, see learnToDribble().
 */
const BALL_HANDLERS: readonly PersonId[] = ['hooper', 'rival'];
const BALL_HANDLER_HIPS_Y = 1.019;
/** Others who borrow only the sideways steps, resized to their legs. */
const SIDESTEPPERS: readonly PersonId[] = ['kit_tennis'];

// Previous characters. Loaded only with ?people=old, or if one of the new people fails to load.
const HUMAN_URLS = {
  male: './models/humans/rpm_male.glb',
  female: './models/humans/rpm_fem_tpose.glb',
  athlete_female: './models/humans/rpm_female.glb',
} as const;

let sharedClipMap: Partial<Record<HumanAnimClipName, THREE.AnimationClip>> = {};
let sharedHumanPromise: Promise<void> | null = null;
const jerseyTextureCache = new Map<string, THREE.CanvasTexture>();

/**
 * How far to straighten the back in clips that lean too much, in degrees. As recorded, the
 * defensive slides bend the torso 65 degrees forward and strafing 45. Jog and run are already
 * clean, see scripts/people/clean_run.py.
 */
const STRAIGHTEN_DEG: Partial<Record<HumanAnimClipName, number>> = {
  def_left: 32,
  def_right: 30,
  run_strafe_left: 20,
  run_strafe_right: 20,
};
const STRAIGHTEN_SHARE: Record<string, number> = { Spine: 0.45, Spine1: 0.33, Spine2: 0.22, Neck: -0.2 };

function straightenBack(clip: THREE.AnimationClip, degrees: number): void {
  const turn = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const sideways = new THREE.Vector3(1, 0, 0);
  for (const track of clip.tracks) {
    const share = STRAIGHTEN_SHARE[track.name.replace(/\.quaternion$/, '')];
    if (share === undefined || !track.name.endsWith('.quaternion')) continue;
    turn.setFromAxisAngle(sideways, THREE.MathUtils.degToRad(-degrees * share));
    for (let k = 0; k < track.values.length; k += 4) {
      q.fromArray(track.values, k).premultiply(turn).toArray(track.values, k);
    }
  }
}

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

const FALLBACK_HUMAN: Record<HumanVariant, readonly [string, string]> = {
  male: ['human_male', HUMAN_URLS.male],
  athlete_male: ['human_male', HUMAN_URLS.male],
  female: ['human_female', HUMAN_URLS.female],
  athlete_female: ['human_athlete_female', HUMAN_URLS.athlete_female],
};

const DEFAULT_LOOK: Record<HumanVariant, PersonId> = {
  male: 'ped_m3',
  female: 'ped_f1',
  athlete_male: 'hooper',
  athlete_female: 'kit_wing',
};

// Hip height as a share of full height on the skeleton the mocap clips were recorded for
const CLIP_HIP_RATIO = 1.02 / 1.84;

/** Loads all 10 studio mocap clips once. People are loaded one by one as they are needed. */
export function preloadHumanAssets(): Promise<void> {
  if (sharedHumanPromise) return sharedHumanPromise;
  sharedHumanPromise = (async () => {
    const animKeys = Object.keys(ANIM_URLS) as BodyClipName[];
    const animAssets = await Promise.all(
      animKeys.map((k) => assetManager.loadGLB(`human_anim_${k}`, ANIM_URLS[k]))
    );
    for (let i = 0; i < animKeys.length; i++) {
      const a = animAssets[i];
      if (a && a.animations.length > 0) {
        const clip = sanitizeInPlaceClip(a.animations[0], animKeys[i]);
        const degrees = STRAIGHTEN_DEG[animKeys[i]];
        if (degrees) straightenBack(clip, degrees);
        sharedClipMap[animKeys[i]] = clip;
      }
    }
  })();
  return sharedHumanPromise;
}

/** Has the clips ready before the game is on screen, for somebody who is seen first thing. */
export function hurryHumanAssets(): Promise<void> {
  for (const k of Object.keys(ANIM_URLS) as BodyClipName[]) void assetManager.loadGLB(`human_anim_${k}`, ANIM_URLS[k], { now: true, patient: true });
  return preloadHumanAssets();
}

let ballClipPromise: Promise<Partial<Record<HumanAnimClipName, THREE.AnimationClip>>> | null = null;

/** The same motion for the other hand. */
function mirrorClip(clip: THREE.AnimationClip, name: string): THREE.AnimationClip {
  const twin = clip.clone();
  twin.name = name;
  for (const track of twin.tracks) {
    track.name = track.name.replace(/^(Left|Right)/, (s) => (s === 'Left' ? 'Right' : 'Left'));
    const v = track.values;
    if (track.name.endsWith('.quaternion')) {
      for (let k = 0; k < v.length; k += 4) {
        v[k + 1] = -v[k + 1];
        v[k + 2] = -v[k + 2];
      }
    } else if (track.name.endsWith('.position')) {
      for (let k = 0; k < v.length; k += 3) v[k] = -v[k];
    }
  }
  return twin;
}

/** Loads the dribbling clips once, for both hands. Nothing waits for them while the game starts. */
function loadBallClips(): Promise<Partial<Record<HumanAnimClipName, THREE.AnimationClip>>> {
  ballClipPromise ??= (async () => {
    const files = await Promise.all(
      BALL_CLIPS.map((k) => assetManager.loadGLB(`human_anim_${k}`, `./models/anims/${k}.glb`))
    );
    const clips: Partial<Record<HumanAnimClipName, THREE.AnimationClip>> = {};
    files.forEach((file, i) => {
      const clip = file?.animations[0];
      if (!clip) return;
      const lefty = `${BALL_CLIPS[i]}_lefty` as const;
      clip.name = BALL_CLIPS[i];
      clips[BALL_CLIPS[i]] = clip;
      clips[lefty] = mirrorClip(clip, lefty);
    });
    return clips;
  })();
  return ballClipPromise;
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

export type DunkStyle = 'tomahawk' | 'twohand' | 'windmill';

export interface RiggedHumanPoseInput {
  dt: number;
  anim: HumanAnimClipName;
  animSpeed?: number;
  sportsPose?: SportsPoseMode;
  posePhase?: number; // 0..1 progress or continuous dribble phase
  posePower?: number; // 0..1 charge / swing intensity
  poseSide?: 1 | -1;  // 1 right/forehand, -1 left/backhand
  isFadeaway?: boolean;
  dunkStyle?: DunkStyle;
  /** For 'tennis_stroke', where `posePhase` is the point in the stroke. */
  stroke?: StrokeName;
  /** Where the strings should meet the ball, from the player's feet: right, up, and minus forward. */
  strikePoint?: V3 | null;
  /** 0..1, how far the player throws himself at a wide ball. With 'aim_pistol', the kick of a shot. */
  stretch?: number;
  /** For 'aim_pistol': how far loading it has come, 0..1. */
  loading?: number | null;
  /** For 'aim_pistol': a gun that takes both hands, or null for one that hangs in the right one. */
  hold?: TwoHands | null;
  /** For 'aim_pistol': how far the legs are turned away from where the gun points, to the left (radians). */
  legsYaw?: number;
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

// Zero-GC scratch objects for analytical 2-bone arm IK
const _ikContainerQuat = new THREE.Quaternion();
const _ikShoulderW = new THREE.Vector3();
const _ikElbowW = new THREE.Vector3();
const _ikHandW = new THREE.Vector3();
const _ikTargetW = new THREE.Vector3();
const _ikPoleW = new THREE.Vector3();
const _ikAimW = new THREE.Vector3();
const _ikPalmW = new THREE.Vector3();
const _ikToTarget = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPoleDir = new THREE.Vector3();
const _ikElbowTargetW = new THREE.Vector3();
const _ikDesiredUpper = new THREE.Vector3();
const _ikDesiredFore = new THREE.Vector3();
const _ikCurY = new THREE.Vector3();
const _ikCurZ = new THREE.Vector3();
const _ikProjCurZ = new THREE.Vector3();
const _ikProjTgtZ = new THREE.Vector3();
const _ikCross = new THREE.Vector3();
const _ikQCur = new THREE.Quaternion();
const _ikQParent = new THREE.Quaternion();
const _ikQSwing = new THREE.Quaternion();
const _ikQNewW = new THREE.Quaternion();
const _ikQNewLocal = new THREE.Quaternion();
const _ikQTwist = new THREE.Quaternion();
const _ikTgtRPos = new THREE.Vector3();
const _ikTgtRPole = new THREE.Vector3();
const _ikTgtRAim = new THREE.Vector3();
const _ikTgtRPalm = new THREE.Vector3();
const _ikTgtLPos = new THREE.Vector3();
const _ikTgtLPole = new THREE.Vector3();
const _ikTgtLAim = new THREE.Vector3();
const _ikTgtLPalm = new THREE.Vector3();
const _palm = new THREE.Vector3();
// Zero-GC scratch objects for planting the feet
const _legAnkleL = new THREE.Vector3();
const _legAnkleR = new THREE.Vector3();
const _legFootQL = new THREE.Quaternion();
const _legFootQR = new THREE.Quaternion();
const _legHip = new THREE.Vector3();
const _legKnee = new THREE.Vector3();
const _legAnkle = new THREE.Vector3();
const _legTarget = new THREE.Vector3();
const _legDir = new THREE.Vector3();
const _legPole = new THREE.Vector3();
const _legFrom = new THREE.Vector3();
const _legTo = new THREE.Vector3();
const _stroke = newStrokePose();
const _party = newParty();
const _strikePoint: [number, number, number] = [0, 0, 0];
const _strokeFingers: [number, number, number] = [0, 0, 0];
const _strokeLeftFingers: [number, number, number] = [0, 0, 0];
const _strokeLeftPalm: [number, number, number] = [0, 0, 0];
const _strokeLeftWrist: [number, number, number] = [0, 0, 0];
const _handX = new THREE.Vector3();
const _handY = new THREE.Vector3();
const _handZ = new THREE.Vector3();
const _handBasis = new THREE.Matrix4();
const _bentFinger = new THREE.Quaternion();
/** How far each finger joint closes around a handle, in radians. */
/** Height of the shoulders of somebody 1.88 m tall. */
const SHOULDERS_Y = 1.52;
const GRIP_BEND: readonly number[] = [1.0, 1.25, 0.75];
const _ikUpAxis = new THREE.Vector3(0, 1, 0);
const _ikFwdAxis = new THREE.Vector3(0, 0, 1);
const _ikRightAxis = new THREE.Vector3(1, 0, 0);

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Drives a realistic downloaded 3D Ready Player Me human character with studio
 * motion-capture locomotion + smooth full-body procedural sports kinetic chains
 * (2K dribble, crossover, step-back, jump shot, fadeaway, layup, multi-style dunk,
 * lockdown D, steal swipe, shot block, and tennis racket swings attached directly
 * to the RightHand bone!). Uses analytical 2-bone Arm IK in container space so arms
 * and hands land with millimeter precision across all RPM/Mixamo character rigs.
 */
export class RiggedHumanActor {
  public readonly container = new THREE.Group();
  /** Between the container and the person: where a celebration turns them, and tips them over. */
  private readonly frame = new THREE.Group();
  private frameTurn = 0;
  public ready = false;
  public rightHandBone: THREE.Bone | null = null;
  public leftHandBone: THREE.Bone | null = null;
  /** True once the dribbling clips are loaded and `anim` can be one of them. */
  public canDribble = false;
  /** True once this person knows the low sideways steps, see pickGuardStep(). */
  public canSidestep = false;
  /** True on the frame where a dribbled ball hits the floor. */
  public ballBounced = false;
  /** How far a jump has lifted this person off the floor, in meters. The feet are only planted near 0. */
  public heightOffFloor = 0;
  /** What update() was last told, so that other players can be shown the same. */
  public lastPose: RiggedHumanPoseInput = { dt: 0, anim: 'idle' };

  private variant: HumanVariant;
  private targetHeight: number;
  private jerseyStyle?: JerseyStyle;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<HumanAnimClipName, THREE.AnimationAction>> = {};
  private activeAnim: HumanAnimClipName = 'idle';
  private clipAge = 0;
  private rightHandAttachment: THREE.Object3D | null = null;
  private sidearm: THREE.Object3D | null = null;
  private person: THREE.Object3D | null = null;
  // Both sets of clothes hang on the same joints, so changing only means showing the other one
  private kitMesh: THREE.SkinnedMesh | null = null;
  private streetMesh: THREE.SkinnedMesh | null = null;
  private inKit = true;
  private bodyYaw = 0;
  private tgtBodyYaw = 0;
  // Fingers close around a racket. `clip` is what the animation alone does with the joint
  private fingerJoints: { bone: THREE.Object3D; bend: number; right: boolean; index: boolean; clip: THREE.Quaternion }[] = [];
  /** How far a celebration closes each hand, and leaves the index finger out. */
  private readonly fists = { right: 0, left: 0, rightPoints: false, leftPoints: false };
  private crown: THREE.Mesh | null = null;
  private leftGrip = 0;
  private fingersBent = false;
  // Moved by the dribbling clips, so the ball always fits the hand
  private ballPoint: THREE.Object3D | null = null;
  /** For people with other arms than in the clips: how far their hand is from where the clip has the ball. */
  private ballShift: THREE.Vector3 | null = null;
  private learning = false;
  private hipsY = BALL_HANDLER_HIPS_Y;

  // Cached full-body bones & zero-GC smooth additive pose-blend buffers
  private poseBones: (THREE.Bone | null)[] = new Array(PoseBoneIdx.Count).fill(null);
  private curRotX = new Float32Array(PoseBoneIdx.Count);
  private curRotY = new Float32Array(PoseBoneIdx.Count);
  private curRotZ = new Float32Array(PoseBoneIdx.Count);
  private tgtRotX = new Float32Array(PoseBoneIdx.Count);
  private tgtRotY = new Float32Array(PoseBoneIdx.Count);
  private tgtRotZ = new Float32Array(PoseBoneIdx.Count);
  private footBones: { left: THREE.Bone | null; right: THREE.Bone | null } = { left: null, right: null };
  private plantW = 1;
  // The clip's own rotation for every bone the poses touch, see restoreClipPose()
  private clipQuats: THREE.Quaternion[] = [];
  private clipHipsPos = new THREE.Vector3();
  private posedLastFrame = false;
  private restHipsY = 1;
  private toeBones: { left: THREE.Bone | null; right: THREE.Bone | null } = { left: null, right: null };
  private restAnkleY = 0.08;
  private restToeY = 0.03;
  private blendTimer = 0;
  private curHipsY = 0;
  private tgtHipsY = 0;

  // Zero-GC Analytical 2-Bone Arm IK state (container-local meters: +X right, +Y up, -Z forward!)
  private curRightIkW = 0;
  private curLeftIkW = 0;
  private curRightHandPos = new THREE.Vector3(0.24, 1.05, -0.18);
  private curRightElbowPole = new THREE.Vector3(0.32, 1.15, 0.14);
  private curRightHandAim = new THREE.Vector3(0, -1, 0);
  private curRightPalmNormal = new THREE.Vector3(-1, 0, 0);
  private curLeftHandPos = new THREE.Vector3(-0.24, 1.05, -0.18);
  private curLeftElbowPole = new THREE.Vector3(-0.32, 1.15, 0.14);
  private curLeftHandAim = new THREE.Vector3(0, -1, 0);
  private curLeftPalmNormal = new THREE.Vector3(1, 0, 0);

  private fallbackToHide?: THREE.Object3D;
  private look: PersonId;
  /** Plays clips slightly faster on people with shorter legs, so their feet do not slide. */
  private strideRate = 1;

  constructor(
    variant: HumanVariant,
    targetHeight: number,
    jerseyStyle?: JerseyStyle,
    fallbackToHide?: THREE.Object3D,
    look: PersonId = DEFAULT_LOOK[variant],
    /** The same person in everyday clothes, built on the same joints. See wearKit(). */
    private readonly streetLook?: PersonId
  ) {
    this.look = look;
    this.variant = variant;
    this.targetHeight = targetHeight;
    this.jerseyStyle = jerseyStyle;
    this.fallbackToHide = fallbackToHide;
    this.frame.rotation.order = 'YXZ';
    this.container.add(this.frame);

    void this.initAsync();
  }

  /** The player is looking at them, so they are loaded ahead of everybody else. */
  public hurry(): void {
    void loadPerson(this.look, true);
    if (this.streetLook) void loadPerson(this.streetLook, true);
  }

  /** Team kit or everyday clothes. People without everyday clothes always wear what they came in. */
  public wearKit(kit: boolean): void {
    this.inKit = kit;
    if (!this.kitMesh || !this.streetMesh) return;
    this.kitMesh.visible = kit;
    this.streetMesh.visible = !kit;
  }

  /** Meters. */
  public get height(): number {
    return this.targetHeight;
  }

  /** What this person has on, or null while still loading. */
  public get clothes(): 'kit' | 'street' | null {
    if (!this.ready) return null;
    return this.streetMesh?.visible ? 'street' : 'kit';
  }

  private packStreetClothes(id: PersonId, asset: LoadedGLB): void {
    const kit = this.kitMesh;
    const source = asset.scene.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
    if (!kit?.parent || !source) return;
    const street = new THREE.SkinnedMesh(source.geometry, personMaterial(id, source.material as THREE.MeshStandardMaterial, {}));
    street.name = 'StreetClothes';
    street.castShadow = true;
    street.receiveShadow = true;
    street.frustumCulled = false;
    street.bind(kit.skeleton, kit.bindMatrix);
    kit.parent.add(street);
    this.streetMesh = street;
    this.wearKit(this.inKit);
  }

  public attachToRightHand(obj: THREE.Object3D): void {
    this.rightHandAttachment = obj;
    this.mountAttachment();
  }

  /** The pistol, next to the racket. The hand closes around it while it is `visible`. */
  public holdSidearm(obj: THREE.Object3D): void {
    this.sidearm = obj;
    this.mountAttachment();
  }

  private mountAttachment(): void {
    if (!this.rightHandBone || !this.person) return;
    for (const obj of [this.rightHandAttachment, this.sidearm]) {
      if (!obj) continue;
      // People are scaled to their height, but a racket is always the same size
      obj.scale.setScalar(1 / this.person.scale.x);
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

  /** Where the dribble has the ball, in world space. False if this person isn't dribbling right now. */
  public getBallWorldPosition(out: THREE.Vector3): boolean {
    if (!this.ballPoint || !isBallClip(this.activeAnim)) return false;
    this.ballPoint.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(this.ballPoint.matrixWorld);
    if (this.ballShift) this.fitToHand(out, this.ballShift);
    return true;
  }

  /** Moves the ball of a recorded dribble into this person's own hand, and onto the way to and from it. */
  private fitToHand(ball: THREE.Vector3, shift: THREE.Vector3): void {
    const act = this.actions[this.activeAnim];
    if (!act || !this.person) return;
    const clip = rightHandClip(this.activeAnim);
    const phase = act.time / Math.max(0.01, act.getClip().duration);
    const beat = beatAt(clip, phase);
    // A crossover starts in one hand and ends in the other
    const crossed = clip === 'ball_cross' && (beat < 1 || phase > 0.5);
    const right = this.activeAnim.endsWith('_lefty') === crossed;
    const hand = right ? this.rightHandBone : this.leftHandBone;
    const inHand = beat >= 1 && beat <= 2;
    if (hand && beat <= 2) {
      // From the wrist: along the fingers and out of the palm, rolling back and forth as in the clips
      const u = inHand ? beat - 1 : 0;
      _palm.set(right ? 0.02 : -0.02, 0.11 - 0.23 * u + 0.26 * u * u, 0.145 + 0.135 * u - 0.17 * u * u);
      hand.updateWorldMatrix(true, false);
      _palm.divideScalar(this.person.scale.x).applyMatrix4(hand.matrixWorld).sub(ball);
      if (inHand) shift.copy(_palm);
      else shift.lerp(_palm, smoothstep01(0.3, 1, beat));
    }
    // On the floor it is as high as in the clip
    const up = inHand ? 1 : smoothstep01(0, 1, beat < 1 ? beat : 3 - beat);
    ball.set(ball.x + shift.x, ball.y + shift.y * up, ball.z + shift.z);
  }

  /** Height of the dribbled ball, 0 on the floor to 1 in the hand. */
  public getDribbleHeight(): number {
    const act = this.actions[this.activeAnim];
    return act && isBallClip(this.activeAnim) ? dribbleHeight(this.activeAnim, act.time / act.getClip().duration) : 1;
  }

  /** True when a crossover has played to its end. */
  public get crossoverDone(): boolean {
    const act = this.actions[this.activeAnim];
    return Boolean(act) && this.activeAnim.startsWith('ball_cross') && act!.time >= act!.getClip().duration - 0.03;
  }

  /** Loads the recorded dribbles for this person. `canDribble` says when they know them. */
  public learnToDribble(): void {
    if (this.person && this.mixer && this.kitMesh) void this.learnBallClips(this.person, this.mixer, this.hipsY, true);
  }

  private async learnBallClips(person: THREE.Object3D, mixer: THREE.AnimationMixer, hipsY: number, dribbles: boolean): Promise<void> {
    if (this.learning) return;
    this.learning = true;
    const clips = await loadBallClips();
    const names = Object.keys(clips) as HumanAnimClipName[];
    if (names.length < BALL_CLIPS.length * 2) return;
    if (dribbles) {
      if (!BALL_HANDLERS.includes(this.look)) this.ballShift = new THREE.Vector3();
      this.ballPoint = new THREE.Object3D();
      this.ballPoint.name = 'Ball';
      this.ballPoint.position.set(0, 1, 0.4);
      person.add(this.ballPoint);
    }
    for (const name of names) {
      let clip = clips[name]!;
      if (!dribbles) {
        if (!name.startsWith('ball_side')) continue;
        clip = clip.clone();
        clip.tracks = clip.tracks.filter((t) => !t.name.startsWith('Ball'));
        for (const t of clip.tracks) {
          if (t.name === 'Hips.position') t.values = t.values.map((v) => (v * hipsY) / BALL_HANDLER_HIPS_Y);
        }
      }
      const act = mixer.clipAction(clip);
      if (name.startsWith('ball_cross')) {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      }
      this.actions[name] = act;
    }
    this.canDribble = dribbles;
    this.canSidestep = true;
  }

  private async initAsync(): Promise<void> {
    await preloadHumanAssets();
    // Both sets of clothes at once, so nobody is seen in the wrong ones first
    const [personAsset, streetAsset] = useOldPeople()
      ? [null, null]
      : await Promise.all([loadPerson(this.look), this.streetLook ? loadPerson(this.streetLook) : null]);
    let loaded: LoadedGLB | null = personAsset;
    if (!loaded) {
      const [key, url] = FALLBACK_HUMAN[this.variant];
      loaded = assetManager.getCached(key) ?? (await assetManager.loadGLB(key, url));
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
    const restHips = clone.getObjectByName('Hips');
    const hipsY = restHips?.position.y ?? BALL_HANDLER_HIPS_Y;
    const hipRatio = restHips && size.y > 0.2 ? restHips.position.y / size.y : CLIP_HIP_RATIO;
    this.restHipsY = hipRatio * this.targetHeight;
    if (personAsset) {
      this.strideRate = THREE.MathUtils.clamp(CLIP_HIP_RATIO / hipRatio, 0.85, 1.2);
    }
    // These characters face +Z locally; rotate PI so local -Z matches our world forward (sin(h), -cos(h))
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
        if (personAsset) {
          const style = this.jerseyStyle;
          sm.material = personMaterial(this.look, sm.material as THREE.MeshStandardMaterial, {
            shirt: style?.jerseyHex,
            shorts: style?.shortsHex,
            number: style?.number,
            numberHex: style?.accentHex,
          });
          this.kitMesh = sm;
          return;
        }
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
        const joint = /^(Left|Right)Hand(Index|Middle|Ring|Pinky)([123])$/.exec(b.name);
        if (joint) {
          this.fingerJoints.push({
            bone: b,
            bend: GRIP_BEND[Number(joint[3]) - 1],
            right: joint[1] === 'Right',
            index: joint[2] === 'Index',
            clip: b.quaternion.clone(),
          });
        }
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
          case 'LeftFoot':
            this.footBones.left = b;
            break;
          case 'RightFoot':
            this.footBones.right = b;
            break;
          case 'LeftToeBase':
            this.toeBones.left = b;
            break;
          case 'RightToeBase':
            this.toeBones.right = b;
            break;
        }
      }
    });

    clone.updateMatrixWorld(true);
    if (this.footBones.left) this.restAnkleY = _legAnkle.setFromMatrixPosition(this.footBones.left.matrixWorld).y;
    if (this.toeBones.left) this.restToeY = _legAnkle.setFromMatrixPosition(this.toeBones.left.matrixWorld).y;

    if (this.streetLook && streetAsset) this.packStreetClothes(this.streetLook, streetAsset);

    this.frame.add(clone);

    this.person = clone;
    this.mountAttachment();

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
    this.hipsY = hipsY;
    if (personAsset && (BALL_HANDLERS.includes(this.look) || SIDESTEPPERS.includes(this.look))) {
      void this.learnBallClips(clone, mixer, hipsY, BALL_HANDLERS.includes(this.look));
    }
    if (this.fallbackToHide) {
      this.fallbackToHide.visible = false;
    }
  }

  /**
   * Analytical 2-Bone Arm IK solver operating in container-local meters
   * (+X player right, +Y up, -Z forward toward basket). Uses exact live bone lengths
   * and Law of Cosines + forearm-distributed palm twist so arms, elbows, and hands
   * land accurately on every RPM/Mixamo character rig with zero T-pose artifacts.
   */
  private solveArmIK(
    side: 'right' | 'left',
    handTargetLocal: THREE.Vector3,
    elbowPoleLocal: THREE.Vector3,
    handAimLocal: THREE.Vector3,
    palmNormalLocal: THREE.Vector3,
    weight: number
  ): void {
    if (weight <= 0.002) return;
    const armBone = this.poseBones[side === 'right' ? PoseBoneIdx.RightArm : PoseBoneIdx.LeftArm];
    const foreBone = this.poseBones[side === 'right' ? PoseBoneIdx.RightForeArm : PoseBoneIdx.LeftForeArm];
    const handBone = this.poseBones[side === 'right' ? PoseBoneIdx.RightHand : PoseBoneIdx.LeftHand];
    if (!armBone || !foreBone || !handBone || !armBone.parent || !foreBone.parent || !handBone.parent) {
      return;
    }

    const hScale = this.targetHeight / 1.88;
    const w = THREE.MathUtils.clamp(weight, 0, 1);

    // Transform container-local IK targets to world space
    this.frame.getWorldQuaternion(_ikContainerQuat);
    _ikTargetW.copy(handTargetLocal).multiplyScalar(hScale).applyMatrix4(this.frame.matrixWorld);
    _ikPoleW.copy(elbowPoleLocal).multiplyScalar(hScale).applyMatrix4(this.frame.matrixWorld);
    _ikAimW.copy(handAimLocal).normalize().applyQuaternion(_ikContainerQuat);
    _ikPalmW.copy(palmNormalLocal).normalize().applyQuaternion(_ikContainerQuat);

    // Read exact live world-space bone positions & lengths
    armBone.getWorldPosition(_ikShoulderW);
    foreBone.getWorldPosition(_ikElbowW);
    handBone.getWorldPosition(_ikHandW);

    const L1 = Math.max(0.05, _ikShoulderW.distanceTo(_ikElbowW));
    const L2 = Math.max(0.05, _ikElbowW.distanceTo(_ikHandW));

    _ikToTarget.subVectors(_ikTargetW, _ikShoulderW);
    const rawDist = _ikToTarget.length();
    if (rawDist < 1e-4) return;
    _ikDir.copy(_ikToTarget).divideScalar(rawDist);

    // Clamp reach distance inside triangle inequality to guarantee NaN-free Law of Cosines
    const minReach = Math.abs(L1 - L2) + 0.02;
    const maxReach = (L1 + L2) * 0.992;
    const dist = THREE.MathUtils.clamp(rawDist, minReach, maxReach);

    // Project elbow pole perpendicular to shoulder->target axis
    _ikPoleDir.subVectors(_ikPoleW, _ikShoulderW);
    _ikPoleDir.addScaledVector(_ikDir, -_ikPoleDir.dot(_ikDir));
    if (_ikPoleDir.lengthSq() < 1e-6) {
      _ikPoleDir.set(side === 'right' ? 1 : -1, -0.3, 0.5).applyQuaternion(_ikContainerQuat);
      _ikPoleDir.addScaledVector(_ikDir, -_ikPoleDir.dot(_ikDir));
    }
    _ikPoleDir.normalize();

    // Analytical Law of Cosines for exact elbow point
    const cosAngle = THREE.MathUtils.clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
    const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

    _ikElbowTargetW
      .copy(_ikShoulderW)
      .addScaledVector(_ikDir, L1 * cosAngle)
      .addScaledVector(_ikPoleDir, L1 * sinAngle);

    // Desired unit directions for upper arm and forearm
    _ikDesiredUpper.subVectors(_ikElbowTargetW, _ikShoulderW).normalize();
    _ikDesiredFore
      .copy(_ikShoulderW)
      .addScaledVector(_ikDir, dist)
      .sub(_ikElbowTargetW)
      .normalize();

    // 1. Swing Upper Arm (+Y bone axis -> _ikDesiredUpper)
    armBone.getWorldQuaternion(_ikQCur);
    _ikCurY.copy(_ikUpAxis).applyQuaternion(_ikQCur).normalize();
    _ikQSwing.setFromUnitVectors(_ikCurY, _ikDesiredUpper);
    _ikQNewW.copy(_ikQSwing).multiply(_ikQCur);
    armBone.parent.getWorldQuaternion(_ikQParent);
    _ikQNewLocal.copy(_ikQParent).invert().multiply(_ikQNewW);
    armBone.quaternion.slerp(_ikQNewLocal, w);
    armBone.updateWorldMatrix(false, true);

    // 2. Swing Forearm (+Y bone axis -> _ikDesiredFore)
    foreBone.getWorldQuaternion(_ikQCur);
    _ikCurY.copy(_ikUpAxis).applyQuaternion(_ikQCur).normalize();
    _ikQSwing.setFromUnitVectors(_ikCurY, _ikDesiredFore);
    _ikQNewW.copy(_ikQSwing).multiply(_ikQCur);
    foreBone.parent.getWorldQuaternion(_ikQParent);
    _ikQNewLocal.copy(_ikQParent).invert().multiply(_ikQNewW);
    foreBone.quaternion.slerp(_ikQNewLocal, w);
    foreBone.updateWorldMatrix(false, true);

    // 3. Forearm-distributed pronation/supination so palm (+Z on Hand bone) faces _ikPalmW without wrist pinch
    handBone.getWorldQuaternion(_ikQCur);
    _ikCurZ.copy(_ikFwdAxis).applyQuaternion(_ikQCur).normalize();
    _ikProjCurZ.copy(_ikCurZ).addScaledVector(_ikDesiredFore, -_ikCurZ.dot(_ikDesiredFore));
    _ikProjTgtZ.copy(_ikPalmW).addScaledVector(_ikDesiredFore, -_ikPalmW.dot(_ikDesiredFore));
    if (_ikProjCurZ.lengthSq() > 1e-4 && _ikProjTgtZ.lengthSq() > 1e-4) {
      _ikProjCurZ.normalize();
      _ikProjTgtZ.normalize();
      const dotP = THREE.MathUtils.clamp(_ikProjCurZ.dot(_ikProjTgtZ), -1, 1);
      _ikCross.crossVectors(_ikProjCurZ, _ikProjTgtZ);
      const twistRad = THREE.MathUtils.clamp(
        Math.atan2(_ikCross.dot(_ikDesiredFore), dotP),
        -2.25,
        2.25
      );
      // Apply 65% of forearm roll to ForeArm bone
      _ikQTwist.setFromAxisAngle(_ikDesiredFore, twistRad * 0.65);
      foreBone.getWorldQuaternion(_ikQCur);
      _ikQNewW.copy(_ikQTwist).multiply(_ikQCur);
      foreBone.parent.getWorldQuaternion(_ikQParent);
      _ikQNewLocal.copy(_ikQParent).invert().multiply(_ikQNewW);
      foreBone.quaternion.slerp(_ikQNewLocal, w);
      foreBone.updateWorldMatrix(false, true);

      // Apply remaining 35% to Hand bone before finger flexion
      _ikQTwist.setFromAxisAngle(_ikDesiredFore, twistRad * 0.35);
      handBone.getWorldQuaternion(_ikQCur);
      _ikQNewW.copy(_ikQTwist).multiply(_ikQCur);
      handBone.parent.getWorldQuaternion(_ikQParent);
      _ikQNewLocal.copy(_ikQParent).invert().multiply(_ikQNewW);
      handBone.quaternion.slerp(_ikQNewLocal, w);
      handBone.updateWorldMatrix(false, true);
    }

    // 4. Aim Hand fingers (+Y bone axis -> _ikAimW) for crisp wrist cock-back or goose-neck snap
    handBone.getWorldQuaternion(_ikQCur);
    _ikCurY.copy(_ikUpAxis).applyQuaternion(_ikQCur).normalize();
    _ikQSwing.setFromUnitVectors(_ikCurY, _ikAimW);
    _ikQNewW.copy(_ikQSwing).multiply(_ikQCur);
    handBone.parent.getWorldQuaternion(_ikQParent);
    _ikQNewLocal.copy(_ikQParent).invert().multiply(_ikQNewW);
    handBone.quaternion.slerp(_ikQNewLocal, w);
    handBone.updateWorldMatrix(false, true);
  }

  /** Turns the body as a celebration has it, makes fists and puts on the crown. Afterwards all of that goes back. */
  private celebrate(on: boolean, dt: number): void {
    const { frame, fists } = this;
    const { turn, flip, hop, crown, above, r, l, right, left } = _party;
    const share = 1 - Math.exp(-14 * Math.min(0.05, dt));
    if (on) this.frameTurn = turn;
    else {
      // The short way back, for somebody who did not wait for the end
      this.frameTurn = Math.atan2(Math.sin(this.frameTurn), Math.cos(this.frameTurn));
      this.frameTurn = Math.abs(this.frameTurn) < 0.002 ? 0 : this.frameTurn * (1 - share);
    }
    // Around the hips, not around the feet
    const middle = 0.96 * (this.targetHeight / 1.88);
    const over = on ? flip : 0;
    const back = -middle * Math.sin(over);
    frame.rotation.set(over, this.frameTurn, 0);
    frame.position.set(back * Math.sin(this.frameTurn), (on ? hop : 0) + middle * (1 - Math.cos(over)), back * Math.cos(this.frameTurn));
    fists.right += ((on ? r.fist * right : 0) - fists.right) * share;
    fists.left += ((on ? l.fist * left : 0) - fists.left) * share;
    fists.rightPoints = on && r.points;
    fists.leftPoints = on && l.points;
    const size = on ? crown : 0;
    const head = this.poseBones[PoseBoneIdx.Head];
    if (size > 0.01 && !this.crown && head) head.add((this.crown = buildCrown()));
    if (this.crown) {
      this.crown.visible = size > 0.01;
      this.crown.scale.setScalar(Math.max(0.01, size));
      this.crown.position.y = CROWN_Y + above;
    }
  }

  /** Closes the right hand around whatever it carries, and the left hand while it helps. A celebration makes fists. */
  private closeFingers(): void {
    const right = this.rightHandAttachment?.visible || this.sidearm?.visible ? 1 : 0;
    const { fists } = this;
    this.fingersBent = right > 0 || fists.right + fists.left > 0.01;
    if (!this.fingersBent) return;
    for (const f of this.fingerJoints) {
      f.clip.copy(f.bone.quaternion);
      const fist = f.right ? fists.right : fists.left;
      const straight = f.index && (f.right ? fists.rightPoints : fists.leftPoints);
      const grip = Math.max(fist, right ? (f.right ? right : this.leftGrip) : 0);
      if (grip < 0.01) continue;
      f.bone.quaternion.slerp(_bentFinger.setFromAxisAngle(_ikRightAxis, straight ? 0 : f.bend), grip);
    }
  }

  /** Points the fingers and the palm exactly where asked, after the arm has reached its place. */
  private turnHand(side: 'right' | 'left', fingers: THREE.Vector3, palm: THREE.Vector3, weight: number): void {
    const hand = side === 'right' ? this.rightHandBone : this.leftHandBone;
    if (!hand?.parent || weight < 0.01) return;
    this.frame.getWorldQuaternion(_ikContainerQuat);
    _handY.copy(fingers).normalize().applyQuaternion(_ikContainerQuat);
    _handZ.copy(palm).applyQuaternion(_ikContainerQuat);
    _handZ.addScaledVector(_handY, -_handZ.dot(_handY)).normalize();
    _handX.crossVectors(_handY, _handZ);
    _ikQNewW.setFromRotationMatrix(_handBasis.makeBasis(_handX, _handY, _handZ));
    hand.parent.getWorldQuaternion(_ikQParent);
    _ikQNewLocal.copy(_ikQParent).invert().multiply(_ikQNewW);
    hand.quaternion.slerp(_ikQNewLocal, weight);
    hand.updateWorldMatrix(false, true);
  }

  private posedBone(i: number): THREE.Bone | null {
    if (i < PoseBoneIdx.Count) return this.poseBones[i];
    return i === PoseBoneIdx.Count ? this.footBones.left : this.footBones.right;
  }

  /**
   * Undoes last frame's stance before the mixer runs. The mixer only writes a bone when the clip's
   * value changes, so on a repeated mocap frame the stance would otherwise be added on top of
   * itself and the limb would jerk for one frame.
   */
  private restoreClipPose(): void {
    if (!this.posedLastFrame) return;
    for (let i = 0; i < this.clipQuats.length; i++) this.posedBone(i)?.quaternion.copy(this.clipQuats[i]);
    this.poseBones[PoseBoneIdx.Hips]?.position.copy(this.clipHipsPos);
  }

  private saveClipPose(): void {
    for (let i = 0; i < PoseBoneIdx.Count + 2; i++) {
      const bone = this.posedBone(i);
      const q = (this.clipQuats[i] ??= new THREE.Quaternion());
      if (bone) q.copy(bone.quaternion);
    }
    const hips = this.poseBones[PoseBoneIdx.Hips];
    if (hips) this.clipHipsPos.copy(hips.position);
    this.posedLastFrame = true;
  }

  /** Turns a bone so that the direction `from` (world space) points along `to`. */
  private swingBone(bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3): void {
    _ikQSwing.setFromUnitVectors(from.normalize(), to.normalize());
    bone.getWorldQuaternion(_ikQCur);
    _ikQNewW.copy(_ikQSwing).multiply(_ikQCur);
    bone.parent!.getWorldQuaternion(_ikQParent);
    bone.quaternion.copy(_ikQParent.invert().multiply(_ikQNewW));
    bone.updateWorldMatrix(false, true);
  }

  /**
   * Sports stances bend the legs on top of the mocap clip, which on its own lifts the shoes off
   * the floor or pushes them through it. This lowers the hips to suit the bend, then bends each
   * knee so that both feet are back at the height and tilt the clip had them (`_legAnkle*`, `_legFootQ*`).
   */
  private plantFeet(weight: number): void {
    const hips = this.poseBones[PoseBoneIdx.Hips];
    const { left, right } = this.footBones;
    if (weight < 0.002 || !hips?.parent || !left || !right) return;

    hips.updateWorldMatrix(false, true);
    const dl = _legAnkleL.y - _legAnkle.setFromMatrixPosition(left.matrixWorld).y;
    const dr = _legAnkleR.y - _legAnkle.setFromMatrixPosition(right.matrixWorld).y;
    const scale = Math.max(1e-4, hips.parent.matrixWorld.getMaxScaleOnAxis());
    // Sink no more than 20 cm below the clip, and never into a full squat; the knees do the rest
    const clipY = (hips.position.y - this.curHipsY) * scale;
    const lowest = Math.max(clipY - 0.2, Math.min(clipY - 0.03, this.restHipsY * 0.74));
    const wanted = hips.position.y * scale + Math.min(dl, dr) * 0.7 + Math.max(dl, dr) * 0.3;
    const shift = (THREE.MathUtils.clamp(wanted, lowest, clipY + 0.02) - hips.position.y * scale) * weight;
    hips.position.y += shift / scale;
    hips.updateWorldMatrix(false, true);

    for (let i = 0; i < 2; i++) {
      const foot = i === 0 ? left : right;
      const thigh = this.poseBones[i === 0 ? PoseBoneIdx.LeftUpLeg : PoseBoneIdx.RightUpLeg];
      const shin = this.poseBones[i === 0 ? PoseBoneIdx.LeftLeg : PoseBoneIdx.RightLeg];
      if (!thigh?.parent || !shin?.parent || !foot.parent) continue;
      _legHip.setFromMatrixPosition(thigh.matrixWorld);
      _legKnee.setFromMatrixPosition(shin.matrixWorld);
      _legAnkle.setFromMatrixPosition(foot.matrixWorld);
      const L1 = _legHip.distanceTo(_legKnee);
      const L2 = _legKnee.distanceTo(_legAnkle);
      _legTarget.copy(_legAnkle);
      _legTarget.y += ((i === 0 ? _legAnkleL.y : _legAnkleR.y) - _legAnkle.y) * weight;

      _legDir.subVectors(_legTarget, _legHip);
      const dist = THREE.MathUtils.clamp(_legDir.length(), Math.abs(L1 - L2) + 0.03, (L1 + L2) * 0.998);
      _legDir.normalize();
      // Keep the knee pointing the way it already does; a straight leg bends toward the front
      _legPole.subVectors(_legKnee, _legHip);
      _legPole.addScaledVector(_legDir, -_legPole.dot(_legDir));
      if (_legPole.lengthSq() < 4e-4) {
        _legPole.set(0, 0, -1).applyQuaternion(this.frame.getWorldQuaternion(_ikContainerQuat));
        _legPole.addScaledVector(_legDir, -_legPole.dot(_legDir));
      }
      _legPole.normalize();
      const cos = THREE.MathUtils.clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
      _legTarget.copy(_legHip).addScaledVector(_legDir, dist);

      _legFrom.subVectors(_legKnee, _legHip);
      _legTo.copy(_legDir).multiplyScalar(cos).addScaledVector(_legPole, Math.sqrt(1 - cos * cos));
      this.swingBone(thigh, _legFrom, _legTo);
      _legKnee.setFromMatrixPosition(shin.matrixWorld);
      _legFrom.setFromMatrixPosition(foot.matrixWorld).sub(_legKnee);
      _legTo.subVectors(_legTarget, _legKnee);
      this.swingBone(shin, _legFrom, _legTo);

      foot.parent.getWorldQuaternion(_ikQParent);
      _ikQNewLocal.copy(_ikQParent).invert().multiply(i === 0 ? _legFootQL : _legFootQR);
      foot.quaternion.slerp(_ikQNewLocal, weight);
      foot.updateWorldMatrix(false, true);
    }
  }

  /** Blending two clips can average the legs into the ground, so raise the body until no shoe is below it. */
  private liftOutOfFloor(): void {
    const hips = this.poseBones[PoseBoneIdx.Hips];
    if (!hips?.parent) return;
    this.container.updateWorldMatrix(true, true);
    const floorY = this.container.matrixWorld.elements[13] - this.heightOffFloor;
    let low = 0;
    for (const [bone, rest] of [
      [this.footBones.left, this.restAnkleY],
      [this.footBones.right, this.restAnkleY],
      [this.toeBones.left, this.restToeY],
      [this.toeBones.right, this.restToeY],
    ] as const) {
      if (bone) low = Math.min(low, bone.matrixWorld.elements[13] - rest - floorY);
    }
    if (low < -0.001) hips.position.y -= low / Math.max(1e-4, hips.parent.matrixWorld.getMaxScaleOnAxis());
  }

  public update(input: RiggedHumanPoseInput): void {
    this.lastPose = input;
    if (!this.ready || !this.mixer) return;

    // 1. Cross-fade motion-capture locomotion state
    if (!this.learning && isBallClip(input.anim)) this.learnToDribble();
    let desired = this.actions[input.anim] ? input.anim : 'idle';
    this.clipAge += input.dt;
    // Turning passes through other directions for a moment; don't start a new dribble for each one
    if (this.clipAge < 0.14 && isBallClip(desired) && isSameHandDribble(desired, this.activeAnim)) {
      desired = this.activeAnim;
    }
    if (desired !== this.activeAnim) {
      this.clipAge = 0;
      const prevAct = this.actions[this.activeAnim];
      const nextAct = this.actions[desired];
      if (nextAct) {
        // Enter the new clip on the same foot, so a walk turns into a jog without a hop
        const prevPhase = prevAct ? prevAct.time / Math.max(0.01, prevAct.getClip().duration) : 0;
        nextAct.reset().setEffectiveWeight(1).play();
        const phase = isBallClip(desired)
          ? matchDribblePhase(this.activeAnim, prevPhase, desired)
          : matchStridePhase(this.activeAnim, prevPhase, desired);
        nextAct.time = phase * nextAct.getClip().duration;
        if (prevAct) {
          prevAct.crossFadeTo(nextAct, desired.startsWith('ball_cross') ? 0.1 : 0.18, false);
        }
        this.activeAnim = desired;
        this.blendTimer = 0.25;
      }
    }

    const activeAction = this.actions[this.activeAnim];
    if (activeAction) {
      const dribbling = isBallClip(this.activeAnim);
      activeAction.timeScale = (input.animSpeed ?? 1.0) * (dribbling ? 1 : this.strideRate);
      const length = Math.max(0.01, activeAction.getClip().duration);
      this.ballBounced =
        dribbling && hitsFloor(this.activeAnim, activeAction.time / length, (activeAction.timeScale * input.dt) / length);
    }

    this.restoreClipPose();
    if (this.fingersBent) for (const f of this.fingerJoints) f.bone.quaternion.copy(f.clip);
    this.mixer.update(input.dt);
    this.saveClipPose();
    this.closeFingers();

    // 2. Reset target deltas to zero each frame, then author full-body sports kinetic chain.
    // Verified RPM/Mixamo bone axes:
    //   UpLeg: +rotX lifts thigh FORWARD (squat/knee drive), -rotX kicks thigh BACKWARD
    //   Leg:   -rotX bends knee BACKWARD (natural knee flex)
    //   Spine: +rotX leans forward, -rotX arches back; +rotY turns chest LEFT, -rotY turns RIGHT
    //   Head:  -rotX tilts chin UP toward rim
    const tx = this.tgtRotX;
    const ty = this.tgtRotY;
    const tz = this.tgtRotZ;
    tx.fill(0);
    ty.fill(0);
    tz.fill(0);
    this.tgtHipsY = 0;
    this.tgtBodyYaw = 0;

    const pose = input.sportsPose ?? 'none';
    const ph = input.posePhase ?? 0;
    const pwr = input.posePower ?? 0;
    const side: 1 | -1 = input.poseSide ?? 1;
    const isFade = Boolean(input.isFadeaway);
    const dunkStyle: DunkStyle = input.dunkStyle ?? 'tomahawk';

    let blendSpeed = 18;
    let ikBlendSpeed = 24;
    let tgtRightIkW = 0;
    let tgtLeftIkW = 0;

    if (pose === 'wave') {
      // One arm up and the hand going from side to side, to be seen from down the street
      const sway = Math.sin(ph * Math.PI * 2);
      blendSpeed = 8;
      ikBlendSpeed = 9;
      ty[PoseBoneIdx.Spine2] = -0.08;
      tx[PoseBoneIdx.Head] = -0.08;
      tgtRightIkW = 1;
      _ikTgtRPos.set(0.36 + sway * 0.13, 1.9 - Math.abs(sway) * 0.03, -0.12);
      _ikTgtRPole.set(0.58, 1.5, 0.02);
      _ikTgtRAim.set(sway * 0.45, 0.9, -0.08);
      _ikTgtRPalm.set(0, 0.1, -1);
    } else if (pose === 'aim_pistol' && input.hold) {
      // A long gun always takes both hands: carried across the body, and raised to the right shoulder (gunHold.ts)
      const raised = 1 - smoothstep01(0, 1, pwr);
      const up = THREE.MathUtils.clamp(ph, -1.1, 1.2);
      blendSpeed = 16;
      ikBlendSpeed = 28;
      // The left foot is ahead, more so than with a pistol, which brings the left hand forward
      const hips = (input.legsYaw ?? 0) * raised;
      const chest = -0.46 * raised;
      this.tgtBodyYaw = hips;
      ty[PoseBoneIdx.Spine] = ty[PoseBoneIdx.Spine1] = ty[PoseBoneIdx.Spine2] = (chest - hips) / 3;
      ty[PoseBoneIdx.Head] = -chest;
      this.tgtHipsY = -0.03 * raised;
      tx[PoseBoneIdx.Spine1] = (0.08 - up * 0.2) * raised;
      tx[PoseBoneIdx.Spine2] = (0.07 - up * 0.2) * raised;
      tx[PoseBoneIdx.Head] = (-0.02 - up * 0.36) * raised;
      const clip = this.actions[this.activeAnim];
      const { right, left } = holdLong(input.hold, {
        raised,
        kick: THREE.MathUtils.clamp(input.stretch ?? 0, 0, 1),
        up,
        load: input.loading ?? null,
        stride: clip ? (clip.time / Math.max(0.01, clip.getClip().duration)) * Math.PI * 2 : 0,
        bounce: { walk: 0.5, jog: 1, run: 1.3 }[this.activeAnim as string] ?? 0,
      });
      const set = (hand: Hand, at: THREE.Vector3, elbow: THREE.Vector3, fingers: THREE.Vector3, palm: THREE.Vector3): void => {
        at.fromArray(hand.at);
        elbow.fromArray(hand.elbow);
        fingers.fromArray(hand.fingers);
        palm.fromArray(hand.palm);
      };
      set(right, _ikTgtRPos, _ikTgtRPole, _ikTgtRAim, _ikTgtRPalm);
      set(left, _ikTgtLPos, _ikTgtLPole, _ikTgtLAim, _ikTgtLPalm);
      tgtRightIkW = tgtLeftIkW = 1;
      this.leftGrip = 0.85;
    } else if (pose === 'aim_pistol') {
      // Lowered (`pwr` 1), the arms do what they do without a gun: it hangs in the right hand and swings along. Raised, it is
      // beside the right cheek with both arms out, where it can be seen from behind, and goes up and down with the eyes (`ph`)
      const raised = 1 - smoothstep01(0, 1, pwr);
      const kick = THREE.MathUtils.clamp(input.stretch ?? 0, 0, 1);
      const up = THREE.MathUtils.clamp(ph, -1.1, 1.2);
      const load = input.loading ?? null;
      const loads = load === null ? 0 : smoothstep01(0, 0.1, load) * (1 - smoothstep01(0.88, 1, load));
      blendSpeed = 16;
      ikBlendSpeed = 28;
      // The left foot is ahead. The hips go where the legs walk, and the chest turns back to where the gun points
      const hips = (input.legsYaw ?? 0) * raised;
      const chest = -0.2 * raised;
      this.tgtBodyYaw = hips;
      const twist = (chest - hips) / 3;
      ty[PoseBoneIdx.Spine] = ty[PoseBoneIdx.Spine1] = ty[PoseBoneIdx.Spine2] = twist;
      ty[PoseBoneIdx.Head] = -chest;
      this.tgtHipsY = -0.025 * raised;
      tx[PoseBoneIdx.Spine1] = (0.06 - up * 0.2) * raised;
      tx[PoseBoneIdx.Spine2] = (0.05 - up * 0.2) * raised;
      tx[PoseBoneIdx.Head] = (-0.06 - up * 0.36) * raised;
      const weight = Math.max(raised, loads);
      tgtRightIkW = weight;
      tgtLeftIkW = weight;
      // `across`, `above` and `ahead` of a point between the shoulders, all of it tilted as far as the eyes look up
      const [s, c] = [Math.sin(up), Math.cos(up)];
      const tilt = (out: THREE.Vector3, across: number, above: number, ahead: number, from = SHOULDERS_Y): THREE.Vector3 =>
        out.set(across, from + above * c + ahead * s, above * s - ahead * c);
      const back = 0.075 * kick;
      const lift = 0.46 * kick;
      tilt(_ikTgtRPos, 0.15, 0.065 + kick * 0.02, 0.5 - back);
      _ikTgtRPole.set(0.46, 1.12, -0.05);
      tilt(_ikTgtRAim, -0.03, Math.sin(lift), Math.cos(lift), 0);
      _ikTgtRPalm.set(-1, 0, 0);
      // Around the fingers of the right hand from the left and from below
      tilt(_ikTgtLPos, 0.062, -0.012 + kick * 0.012, 0.44 - back);
      _ikTgtLPole.set(-0.34, 1.02, -0.12);
      tilt(_ikTgtLAim, 0.6, 0.14 + lift * 0.6, 0.78, 0);
      tilt(_ikTgtLPalm, 0.79, 0.1, -0.6, 0);
      this.leftGrip = 0.9 * weight;
      if (load !== null && loads > 0) {
        // The gun comes in to the chest. The left hand gets a magazine from the belt, pushes it in from below and pulls the slide
        const near = (out: THREE.Vector3, x: number, y: number, z: number, share = loads): THREE.Vector3 => out.lerp(_handX.set(x, y, z), share);
        near(_ikTgtRPos, 0.17, 1.36, -0.33);
        near(_ikTgtRPole, 0.5, 1.0, 0.08);
        near(_ikTgtRAim, -0.28, 0.42, -0.86);
        near(_ikTgtRPalm, -0.92, -0.25, 0.18);
        const toBelt = smoothstep01(0.06, 0.24, load) * (1 - smoothstep01(0.34, 0.52, load));
        const toSlide = smoothstep01(0.6, 0.72, load);
        const pull = smoothstep01(0.74, 0.82, load) * (1 - smoothstep01(0.84, 0.9, load));
        near(_ikTgtLPos, 0.11, 1.24, -0.33);
        near(_ikTgtLPole, -0.42, 0.98, 0.06);
        near(_ikTgtLAim, 0.35, 0.62, -0.7);
        near(_ikTgtLPalm, 0.4, 0.78, 0.3);
        near(_ikTgtLPos, -0.2, 0.99, -0.06, toBelt * loads);
        near(_ikTgtLAim, 0.1, -0.95, -0.25, toBelt * loads);
        near(_ikTgtLPalm, 0.95, 0.1, 0.1, toBelt * loads);
        near(_ikTgtLPos, 0.03, 1.47 - pull * 0.02, -0.38 + pull * 0.07, toSlide * loads);
        near(_ikTgtLAim, 0.9, 0.05, -0.35, toSlide * loads);
        near(_ikTgtLPalm, 0.1, -0.95, 0.1, toSlide * loads);
        ikBlendSpeed = 20;
      }
    } else if (pose === 'dribble_right' || pose === 'dribble_left') {
      const bounce = Math.abs(Math.sin(ph));
      const pump = 1 - bounce; // 1 when pushing ball down, 0 at apex
      const isRight = pose === 'dribble_right';
      const sign = isRight ? 1 : -1;

      this.tgtHipsY = -0.055 - pump * 0.02;
      tx[PoseBoneIdx.LeftUpLeg] = 0.24 + pump * 0.05;
      tx[PoseBoneIdx.RightUpLeg] = 0.24 + pump * 0.05;
      tx[PoseBoneIdx.LeftLeg] = -0.42 - pump * 0.06;
      tx[PoseBoneIdx.RightLeg] = -0.42 - pump * 0.06;

      tx[PoseBoneIdx.Spine] = 0.14 + pump * 0.04;
      tx[PoseBoneIdx.Spine1] = 0.08;
      ty[PoseBoneIdx.Spine1] = sign * 0.12; // subtle protective shoulder angle
      tx[PoseBoneIdx.Head] = -0.16; // eyes up scanning court & rim

      tgtRightIkW = 1;
      tgtLeftIkW = 1;
      const dribY = 0.94 + bounce * 0.24;
      if (isRight) {
        _ikTgtRPos.set(0.32, dribY, -0.32);
        _ikTgtRPole.set(0.46, 1.24, 0.06);
        _ikTgtRAim.set(0.05, -0.25 - pump * 0.45, -0.88);
        _ikTgtRPalm.set(-0.15, -0.95, -0.25);

        _ikTgtLPos.set(-0.32, 1.18, -0.28);
        _ikTgtLPole.set(-0.48, 1.24, 0.08);
        _ikTgtLAim.set(0.35, -0.15, -0.92);
        _ikTgtLPalm.set(0.85, -0.3, -0.42);
      } else {
        _ikTgtLPos.set(-0.32, dribY, -0.32);
        _ikTgtLPole.set(-0.46, 1.24, 0.06);
        _ikTgtLAim.set(-0.05, -0.25 - pump * 0.45, -0.88);
        _ikTgtLPalm.set(0.15, -0.95, -0.25);

        _ikTgtRPos.set(0.32, 1.18, -0.28);
        _ikTgtRPole.set(0.48, 1.24, 0.08);
        _ikTgtRAim.set(-0.35, -0.15, -0.92);
        _ikTgtRPalm.set(-0.85, -0.3, -0.42);
      }
    } else if (pose === 'dribble_crossover') {
      blendSpeed = 26;
      ikBlendSpeed = 30;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const snap = Math.sin(u * Math.PI);
      this.tgtHipsY = -0.095 * snap - 0.045;
      tx[PoseBoneIdx.LeftUpLeg] = 0.34 * snap + 0.16;
      tx[PoseBoneIdx.RightUpLeg] = 0.34 * snap + 0.16;
      tx[PoseBoneIdx.LeftLeg] = -0.54 * snap - 0.24;
      tx[PoseBoneIdx.RightLeg] = -0.54 * snap - 0.24;

      tx[PoseBoneIdx.Spine] = 0.24 * snap + 0.08;
      ty[PoseBoneIdx.Spine1] = -side * 0.32 * snap;
      tz[PoseBoneIdx.Spine2] = -side * 0.12 * snap;
      tx[PoseBoneIdx.Head] = -0.22 * snap;

      tgtRightIkW = 1;
      tgtLeftIkW = 1;
      const sweepX = THREE.MathUtils.lerp(-0.24 * side, 0.24 * side, u);
      _ikTgtRPos.set(side > 0 ? Math.max(0.06, sweepX + 0.08) : 0.22, 0.88 + 0.16 * (1 - snap), -0.36);
      _ikTgtRPole.set(0.46, 1.18, 0.06);
      _ikTgtRAim.set(-0.35, -0.45, -0.82);
      _ikTgtRPalm.set(-0.3, -0.92, -0.25);

      _ikTgtLPos.set(side < 0 ? Math.min(-0.06, sweepX - 0.08) : -0.22, 0.88 + 0.16 * (1 - snap), -0.36);
      _ikTgtLPole.set(-0.46, 1.18, 0.06);
      _ikTgtLAim.set(0.35, -0.45, -0.82);
      _ikTgtLPalm.set(0.3, -0.92, -0.25);
    } else if (pose === 'dribble_stepback') {
      blendSpeed = 24;
      ikBlendSpeed = 28;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const snap = Math.sin(u * Math.PI);
      this.tgtHipsY = -0.04 * snap;
      tx[PoseBoneIdx.LeftUpLeg] = 0.12 * snap;
      tx[PoseBoneIdx.RightUpLeg] = 0.08 * snap;
      tx[PoseBoneIdx.LeftLeg] = -0.18 * snap;
      tx[PoseBoneIdx.RightLeg] = -0.12 * snap;

      tx[PoseBoneIdx.Spine] = 0.14 - 0.08 * snap;
      tx[PoseBoneIdx.Spine1] = 0.06;
      ty[PoseBoneIdx.Spine2] = 0.1 * snap;
      tx[PoseBoneIdx.Head] = -0.16;

      // Both hands bring the ball to the right hip, ready to go up
      tgtRightIkW = 1;
      tgtLeftIkW = 1;
      _ikTgtRPos.set(0.17, 1.07 + 0.1 * u, -0.25);
      _ikTgtRPole.set(0.42, 1.06, 0.2);
      _ikTgtRAim.set(-0.08, 0.05, -1);
      _ikTgtRPalm.set(-0.95, -0.25, -0.1);

      _ikTgtLPos.set(-0.07, 1.05 + 0.1 * u, -0.28);
      _ikTgtLPole.set(-0.44, 1.06, 0.1);
      _ikTgtLAim.set(0.18, 0.05, -0.98);
      _ikTgtLPalm.set(0.95, 0.25, 0.1);
    } else if (pose === 'shoot_charge' || pose === 'pump_fake') {
      blendSpeed = 24;
      ikBlendSpeed = 28;
      const lift = pose === 'pump_fake' ? 0.72 : THREE.MathUtils.clamp(pwr, 0, 1);
      // Smooth S-curve rise from shot pocket (hip/chest) up to textbook high forehead set point
      const rise = smoothstep01(0.04, 0.70, lift);
      const dip =
        pose === 'pump_fake'
          ? 0.35
          : Math.sin(THREE.MathUtils.clamp(lift / 0.42, 0, 1) * Math.PI) * (1 - rise * 0.68);

      // Authentic athletic knee load before jumping, then graceful aerial leg balance
      this.tgtHipsY = -0.095 * dip;
      tx[PoseBoneIdx.LeftUpLeg] = 0.36 * dip + (isFade ? 0.26 * rise : 0.10 * rise);
      tx[PoseBoneIdx.RightUpLeg] = 0.32 * dip + (isFade ? 0.14 * rise : 0.08 * rise);
      tx[PoseBoneIdx.LeftLeg] = -0.60 * dip - (isFade ? 0.26 * rise : 0.14 * rise);
      tx[PoseBoneIdx.RightLeg] = -0.54 * dip - (isFade ? 0.18 * rise : 0.12 * rise);

      // Slight turn of torso left (+rotY) aligns right shooting shoulder/elbow/wrist straight at rim!
      tx[PoseBoneIdx.Spine] = 0.12 * dip - (isFade ? 0.14 * rise : 0.04 * rise);
      tx[PoseBoneIdx.Spine1] = 0.06 * dip - (isFade ? 0.16 * rise : 0.05 * rise);
      ty[PoseBoneIdx.Spine2] = 0.16 * rise;
      tx[PoseBoneIdx.Head] = -(0.10 + 0.14 * rise); // eyes locked directly on rim

      tgtRightIkW = 1;
      tgtLeftIkW = 1;

      // Right (Shooting) Hand: rises from shot pocket to high forehead set point with tucked elbow & cocked wrist
      _ikTgtRPos.set(
        THREE.MathUtils.lerp(0.12, 0.09, rise),
        THREE.MathUtils.lerp(1.26, 1.80, rise),
        THREE.MathUtils.lerp(-0.32, -0.25, rise)
      );
      _ikTgtRPole.set(
        THREE.MathUtils.lerp(0.22, 0.15, rise),
        THREE.MathUtils.lerp(1.16, 1.50, rise),
        THREE.MathUtils.lerp(-0.22, -0.44, rise)
      );
      // Cocked wrist ("waiter's tray"): fingers tilted up & back under the ball
      _ikTgtRAim.set(0.0, THREE.MathUtils.lerp(0.65, 0.40, rise), THREE.MathUtils.lerp(-0.76, 0.91, rise));
      _ikTgtRPalm.set(-0.08, 0.92, -0.38);

      // Left (Guide) Hand: cups the left side of the basketball symmetrically through the rise
      _ikTgtLPos.set(
        THREE.MathUtils.lerp(-0.12, -0.10, rise),
        THREE.MathUtils.lerp(1.28, 1.82, rise),
        THREE.MathUtils.lerp(-0.32, -0.25, rise)
      );
      _ikTgtLPole.set(
        THREE.MathUtils.lerp(-0.38, -0.42, rise),
        THREE.MathUtils.lerp(1.22, 1.54, rise),
        THREE.MathUtils.lerp(-0.16, -0.22, rise)
      );
      _ikTgtLAim.set(0.10, 0.92, -0.36);
      _ikTgtLPalm.set(0.95, 0.22, -0.20);
    } else if (pose === 'shoot_release') {
      blendSpeed = 28;
      ikBlendSpeed = 34;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const snap = smoothstep01(0.0, 0.26, u); // explosive wrist flick in first 0.14s, held cleanly!

      tx[PoseBoneIdx.Spine] = isFade ? -0.14 : -0.03;
      tx[PoseBoneIdx.Spine1] = isFade ? -0.20 : -0.06;
      ty[PoseBoneIdx.Spine2] = 0.12;
      tx[PoseBoneIdx.Head] = -0.18;

      if (isFade) {
        // Classic Kobe/Dirk airborne fadeaway leg kick for balance
        tx[PoseBoneIdx.LeftUpLeg] = 0.36;
        tx[PoseBoneIdx.LeftLeg] = -0.30;
        tx[PoseBoneIdx.RightUpLeg] = 0.16;
        tx[PoseBoneIdx.RightLeg] = -0.20;
      } else {
        tx[PoseBoneIdx.LeftUpLeg] = 0.10;
        tx[PoseBoneIdx.RightUpLeg] = 0.08;
        tx[PoseBoneIdx.LeftLeg] = -0.16;
        tx[PoseBoneIdx.RightLeg] = -0.14;
      }

      tgtRightIkW = 1;
      tgtLeftIkW = 1;

      // High extension follow-through + crisp downward goose-neck wrist snap ("hand in the cookie jar")
      _ikTgtRPos.set(
        THREE.MathUtils.lerp(0.09, 0.07, snap),
        THREE.MathUtils.lerp(1.82, 2.04, snap),
        THREE.MathUtils.lerp(-0.25, -0.34, snap)
      );
      _ikTgtRPole.set(0.12, 1.84, -0.36);
      _ikTgtRAim.set(
        0.0,
        THREE.MathUtils.lerp(0.40, -0.82, snap),
        THREE.MathUtils.lerp(0.91, -0.57, snap)
      );
      _ikTgtRPalm.set(
        0.0,
        THREE.MathUtils.lerp(0.90, -0.35, snap),
        THREE.MathUtils.lerp(-0.42, -0.94, snap)
      );

      // Guide hand releases cleanly and stays poised high alongside shooting arm
      _ikTgtLPos.set(-0.18, 1.80, -0.29);
      _ikTgtLPole.set(-0.40, 1.56, -0.20);
      _ikTgtLAim.set(0.06, 0.92, -0.38);
      _ikTgtLPalm.set(0.94, 0.10, -0.32);
    } else if (pose === 'layup') {
      blendSpeed = 24;
      ikBlendSpeed = 28;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      const reach = smoothstep01(0.0, 0.72, u);

      // Classic right-hand layup: right knee drives high ("string from right elbow to right knee"), left leg trails
      tx[PoseBoneIdx.Spine] = 0.08 * (1 - reach) - 0.04 * reach;
      tx[PoseBoneIdx.Spine1] = -0.08 * reach;
      ty[PoseBoneIdx.Spine2] = 0.18 * reach;
      tx[PoseBoneIdx.Head] = -0.22 * reach;

      tx[PoseBoneIdx.RightUpLeg] = 1.22 * reach + 0.14 * (1 - reach);
      tx[PoseBoneIdx.RightLeg] = -1.38 * reach - 0.22 * (1 - reach);
      tx[PoseBoneIdx.LeftUpLeg] = -0.16 * reach;
      tx[PoseBoneIdx.LeftLeg] = -0.20 * reach;

      tgtRightIkW = 1;
      tgtLeftIkW = 1;

      // Graceful high right-hand finger-roll scoop toward backboard/rim
      _ikTgtRPos.set(
        THREE.MathUtils.lerp(0.14, 0.09, reach),
        THREE.MathUtils.lerp(1.28, 2.04, reach),
        THREE.MathUtils.lerp(-0.30, -0.36, reach)
      );
      _ikTgtRPole.set(0.22, THREE.MathUtils.lerp(1.18, 1.78, reach), -0.30);
      _ikTgtRAim.set(0.0, THREE.MathUtils.lerp(0.55, 0.62, reach), THREE.MathUtils.lerp(-0.84, -0.78, reach));
      _ikTgtRPalm.set(-0.08, 0.92, -0.38);

      // Left arm shields defender cleanly across torso
      _ikTgtLPos.set(-0.28, 1.46, -0.28);
      _ikTgtLPole.set(-0.46, 1.38, -0.04);
      _ikTgtLAim.set(0.25, 0.45, -0.86);
      _ikTgtLPalm.set(0.86, 0.20, -0.46);
    } else if (pose === 'dunk') {
      blendSpeed = 30;
      ikBlendSpeed = 36;
      const u = THREE.MathUtils.clamp(ph, 0, 1);
      tgtRightIkW = 1;
      tgtLeftIkW = 1;

      if (dunkStyle === 'twohand') {
        // STYLE B: SYMMETRIC TWO-HAND POWER JAM
        if (u < 0.46) {
          const k = smoothstep01(0.0, 0.46, u);
          tx[PoseBoneIdx.Spine] = -0.12 * k;
          tx[PoseBoneIdx.Spine1] = -0.22 * k;
          tx[PoseBoneIdx.Head] = -0.24 * k;
          // Athletic double knee tuck mid-flight
          tx[PoseBoneIdx.LeftUpLeg] = 0.56 * k;
          tx[PoseBoneIdx.RightUpLeg] = 0.52 * k;
          tx[PoseBoneIdx.LeftLeg] = -1.16 * k;
          tx[PoseBoneIdx.RightLeg] = -1.12 * k;

          _ikTgtRPos.set(
            THREE.MathUtils.lerp(0.14, 0.11, k),
            THREE.MathUtils.lerp(1.42, 1.98, k),
            THREE.MathUtils.lerp(-0.28, 0.14, k)
          );
          _ikTgtRPole.set(0.36, 1.82, -0.08);
          _ikTgtRAim.set(-0.15, 0.42, 0.89);
          _ikTgtRPalm.set(-0.84, 0.24, -0.48);

          _ikTgtLPos.set(
            THREE.MathUtils.lerp(-0.14, -0.11, k),
            THREE.MathUtils.lerp(1.42, 1.98, k),
            THREE.MathUtils.lerp(-0.28, 0.14, k)
          );
          _ikTgtLPole.set(-0.36, 1.82, -0.08);
          _ikTgtLAim.set(0.15, 0.42, 0.89);
          _ikTgtLPalm.set(0.84, 0.24, -0.48);
        } else if (u < 0.74) {
          const s = smoothstep01(0.46, 0.70, u);
          const arcLift = Math.sin(s * Math.PI) * 0.18;
          tx[PoseBoneIdx.Spine] = THREE.MathUtils.lerp(-0.12, 0.20, s);
          tx[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(-0.22, 0.24, s);
          tx[PoseBoneIdx.Head] = THREE.MathUtils.lerp(-0.24, 0.04, s);
          tx[PoseBoneIdx.LeftUpLeg] = THREE.MathUtils.lerp(0.56, 0.22, s);
          tx[PoseBoneIdx.RightUpLeg] = THREE.MathUtils.lerp(0.52, 0.18, s);
          tx[PoseBoneIdx.LeftLeg] = THREE.MathUtils.lerp(-1.16, -0.46, s);
          tx[PoseBoneIdx.RightLeg] = THREE.MathUtils.lerp(-1.12, -0.42, s);

          const handY = THREE.MathUtils.lerp(1.98, 1.70, s) + arcLift;
          const handZ = THREE.MathUtils.lerp(0.14, -0.46, s);
          _ikTgtRPos.set(0.11, handY, handZ);
          _ikTgtRPole.set(0.32, 1.86, -0.24);
          _ikTgtRAim.set(-0.1, THREE.MathUtils.lerp(0.35, -0.88, s), THREE.MathUtils.lerp(0.5, -0.46, s));
          _ikTgtRPalm.set(-0.55, -0.68, -0.48);

          _ikTgtLPos.set(-0.11, handY, handZ);
          _ikTgtLPole.set(-0.32, 1.86, -0.24);
          _ikTgtLAim.set(0.1, THREE.MathUtils.lerp(0.35, -0.88, s), THREE.MathUtils.lerp(0.5, -0.46, s));
          _ikTgtLPalm.set(0.55, -0.68, -0.48);
        } else {
          const l = smoothstep01(0.74, 1.0, u);
          this.tgtHipsY = -0.07 * l;
          tx[PoseBoneIdx.Spine] = THREE.MathUtils.lerp(0.20, 0.10, l);
          tx[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(0.24, 0.06, l);
          tx[PoseBoneIdx.LeftUpLeg] = THREE.MathUtils.lerp(0.22, 0.34, l);
          tx[PoseBoneIdx.RightUpLeg] = THREE.MathUtils.lerp(0.18, 0.30, l);
          tx[PoseBoneIdx.LeftLeg] = THREE.MathUtils.lerp(-0.46, -0.58, l);
          tx[PoseBoneIdx.RightLeg] = THREE.MathUtils.lerp(-0.42, -0.54, l);

          _ikTgtRPos.set(THREE.MathUtils.lerp(0.11, 0.24, l), THREE.MathUtils.lerp(1.68, 1.24, l), THREE.MathUtils.lerp(-0.44, -0.22, l));
          _ikTgtRPole.set(0.36, 1.48, -0.06);
          _ikTgtRAim.set(0, -0.85, -0.52);
          _ikTgtRPalm.set(-0.6, -0.6, -0.5);

          _ikTgtLPos.set(THREE.MathUtils.lerp(-0.11, -0.24, l), THREE.MathUtils.lerp(1.68, 1.24, l), THREE.MathUtils.lerp(-0.44, -0.22, l));
          _ikTgtLPole.set(-0.36, 1.48, -0.06);
          _ikTgtLAim.set(0, -0.85, -0.52);
          _ikTgtLPalm.set(0.6, -0.6, -0.5);
        }
      } else if (dunkStyle === 'windmill') {
        // STYLE C: 270° SHOWTIME WINDMILL DUNK
        if (u < 0.72) {
          const wProg = smoothstep01(0.0, 0.70, u);
          const openChest = Math.sin(wProg * Math.PI);
          // Circular 270° right-arm sweep: front-low -> down past hip -> wide back -> high overhead -> rim slam!
          const angle = THREE.MathUtils.lerp(-0.32 * Math.PI, -1.97 * Math.PI, wProg);
          const rad = 0.49;
          const handX = THREE.MathUtils.lerp(0.24, 0.06, smoothstep01(0.50, 0.70, u)) + Math.sin(wProg * Math.PI) * 0.10;
          const handY = 1.54 + Math.sin(angle) * rad + smoothstep01(0.55, 0.70, u) * 0.14;
          const handZ = -0.04 - Math.cos(angle) * rad;

          tx[PoseBoneIdx.Spine] = -0.10 * openChest + 0.18 * smoothstep01(0.55, 0.70, u);
          tx[PoseBoneIdx.Spine1] = -0.18 * openChest + 0.22 * smoothstep01(0.55, 0.70, u);
          ty[PoseBoneIdx.Spine2] = -0.42 * openChest + 0.18 * smoothstep01(0.58, 0.72, u);
          tx[PoseBoneIdx.Head] = -0.22 * (1 - smoothstep01(0.60, 0.72, u));

          // Explosive Jordan split-leg hang
          const split = Math.sin(THREE.MathUtils.clamp(u / 0.72, 0, 1) * Math.PI * 0.85);
          tx[PoseBoneIdx.LeftUpLeg] = 0.74 * split;
          tx[PoseBoneIdx.LeftLeg] = -1.12 * split;
          tx[PoseBoneIdx.RightUpLeg] = -0.32 * split;
          tx[PoseBoneIdx.RightLeg] = -0.56 * split;

          _ikTgtRPos.set(handX, handY, handZ);
          _ikTgtRPole.set(handX + 0.22, handY - 0.08, handZ + 0.12);
          const slamming = smoothstep01(0.52, 0.70, u);
          _ikTgtRAim.set(0.0, THREE.MathUtils.lerp(0.2, -0.92, slamming), THREE.MathUtils.lerp(-0.95, -0.38, slamming));
          _ikTgtRPalm.set(-0.25, THREE.MathUtils.lerp(0.25, -0.82, slamming), THREE.MathUtils.lerp(-0.92, -0.52, slamming));

          // Left off-arm sweeps wide for showtime aerial balance
          _ikTgtLPos.set(-0.42, 1.50 - 0.18 * slamming, THREE.MathUtils.lerp(-0.28, 0.12, slamming));
          _ikTgtLPole.set(-0.54, 1.38, 0.14);
          _ikTgtLAim.set(-0.45, -0.25, -0.85);
          _ikTgtLPalm.set(0.45, -0.75, -0.45);
        } else {
          const l = smoothstep01(0.72, 1.0, u);
          this.tgtHipsY = -0.07 * l;
          tx[PoseBoneIdx.Spine] = THREE.MathUtils.lerp(0.18, 0.08, l);
          tx[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(0.22, 0.06, l);
          tx[PoseBoneIdx.LeftUpLeg] = THREE.MathUtils.lerp(0.32, 0.34, l);
          tx[PoseBoneIdx.RightUpLeg] = THREE.MathUtils.lerp(0.16, 0.28, l);
          tx[PoseBoneIdx.LeftLeg] = THREE.MathUtils.lerp(-0.48, -0.56, l);
          tx[PoseBoneIdx.RightLeg] = THREE.MathUtils.lerp(-0.38, -0.50, l);

          _ikTgtRPos.set(THREE.MathUtils.lerp(0.06, 0.24, l), THREE.MathUtils.lerp(1.66, 1.24, l), THREE.MathUtils.lerp(-0.44, -0.22, l));
          _ikTgtRPole.set(0.36, 1.48, -0.06);
          _ikTgtRAim.set(0, -0.88, -0.46);
          _ikTgtRPalm.set(-0.3, -0.8, -0.5);

          _ikTgtLPos.set(-0.34, THREE.MathUtils.lerp(1.32, 1.18, l), THREE.MathUtils.lerp(0.10, -0.14, l));
          _ikTgtLPole.set(-0.46, 1.28, 0.14);
          _ikTgtLAim.set(0, -0.7, -0.7);
          _ikTgtLPalm.set(0.8, -0.4, -0.4);
        }
      } else {
        // STYLE A: ICONIC ONE-HAND TOMAHAWK POSTERIZER (Jordan / LeBron cock-back & hammer slam!)
        if (u < 0.44) {
          const k = smoothstep01(0.0, 0.44, u);
          tx[PoseBoneIdx.Spine] = -0.10 * k;
          tx[PoseBoneIdx.Spine1] = -0.18 * k;
          ty[PoseBoneIdx.Spine2] = -0.34 * k; // coil right shoulder back to load power!
          tx[PoseBoneIdx.Head] = -0.24 * k;

          // Iconic Jordan split-leg hang: left knee high forward, right leg trailing dynamically back
          tx[PoseBoneIdx.LeftUpLeg] = 0.78 * k;
          tx[PoseBoneIdx.LeftLeg] = -1.14 * k;
          tx[PoseBoneIdx.RightUpLeg] = -0.36 * k;
          tx[PoseBoneIdx.RightLeg] = -0.60 * k;

          // Right hand cocks HIGH & WIDE behind right ear
          _ikTgtRPos.set(
            THREE.MathUtils.lerp(0.18, 0.30, k),
            THREE.MathUtils.lerp(1.44, 1.96, k),
            THREE.MathUtils.lerp(-0.24, 0.16, k)
          );
          _ikTgtRPole.set(0.46, 1.78, 0.08);
          _ikTgtRAim.set(0.15, 0.48, 0.86);
          _ikTgtRPalm.set(-0.20, 0.52, -0.83);

          // Left arm extends out forward/left for athletic aerial balance
          _ikTgtLPos.set(
            THREE.MathUtils.lerp(-0.24, -0.42, k),
            THREE.MathUtils.lerp(1.36, 1.52, k),
            THREE.MathUtils.lerp(-0.26, -0.30, k)
          );
          _ikTgtLPole.set(-0.52, 1.38, 0.10);
          _ikTgtLAim.set(-0.40, 0.10, -0.90);
          _ikTgtLPalm.set(0.42, -0.78, -0.46);
        } else if (u < 0.74) {
          const s = smoothstep01(0.44, 0.70, u);
          const arcLift = Math.sin(s * Math.PI) * 0.22; // high tomahawk whip arc over the head!
          tx[PoseBoneIdx.Spine] = THREE.MathUtils.lerp(-0.10, 0.20, s);
          tx[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(-0.18, 0.24, s);
          ty[PoseBoneIdx.Spine2] = THREE.MathUtils.lerp(-0.34, 0.22, s);
          tx[PoseBoneIdx.Head] = THREE.MathUtils.lerp(-0.24, 0.04, s);

          tx[PoseBoneIdx.LeftUpLeg] = THREE.MathUtils.lerp(0.78, 0.32, s);
          tx[PoseBoneIdx.LeftLeg] = THREE.MathUtils.lerp(-1.14, -0.50, s);
          tx[PoseBoneIdx.RightUpLeg] = THREE.MathUtils.lerp(-0.36, 0.24, s);
          tx[PoseBoneIdx.RightLeg] = THREE.MathUtils.lerp(-0.60, -0.38, s);

          // Whip right hand over top and hammer straight down THROUGH the rim!
          _ikTgtRPos.set(
            THREE.MathUtils.lerp(0.30, 0.05, s),
            THREE.MathUtils.lerp(1.96, 1.72, s) + arcLift,
            THREE.MathUtils.lerp(0.16, -0.46, s)
          );
          _ikTgtRPole.set(
            THREE.MathUtils.lerp(0.44, 0.24, s),
            1.94,
            THREE.MathUtils.lerp(0.04, -0.26, s)
          );
          _ikTgtRAim.set(0.0, THREE.MathUtils.lerp(0.40, -0.92, s), THREE.MathUtils.lerp(0.55, -0.38, s));
          _ikTgtRPalm.set(-0.15, THREE.MathUtils.lerp(0.40, -0.84, s), THREE.MathUtils.lerp(-0.88, -0.52, s));

          // Left arm pulls back to drive explosive shoulder torque
          _ikTgtLPos.set(-0.38, THREE.MathUtils.lerp(1.52, 1.24, s), THREE.MathUtils.lerp(-0.30, 0.14, s));
          _ikTgtLPole.set(-0.48, 1.32, 0.24);
          _ikTgtLAim.set(-0.2, -0.5, 0.84);
          _ikTgtLPalm.set(0.85, -0.35, -0.35);
        } else {
          const l = smoothstep01(0.74, 1.0, u);
          this.tgtHipsY = -0.075 * l;
          tx[PoseBoneIdx.Spine] = THREE.MathUtils.lerp(0.20, 0.10, l);
          tx[PoseBoneIdx.Spine1] = THREE.MathUtils.lerp(0.24, 0.06, l);
          ty[PoseBoneIdx.Spine2] = THREE.MathUtils.lerp(0.22, 0.0, l);
          tx[PoseBoneIdx.LeftUpLeg] = THREE.MathUtils.lerp(0.32, 0.36, l);
          tx[PoseBoneIdx.RightUpLeg] = THREE.MathUtils.lerp(0.24, 0.32, l);
          tx[PoseBoneIdx.LeftLeg] = THREE.MathUtils.lerp(-0.50, -0.60, l);
          tx[PoseBoneIdx.RightLeg] = THREE.MathUtils.lerp(-0.38, -0.54, l);

          _ikTgtRPos.set(THREE.MathUtils.lerp(0.05, 0.22, l), THREE.MathUtils.lerp(1.66, 1.24, l), THREE.MathUtils.lerp(-0.44, -0.22, l));
          _ikTgtRPole.set(0.34, 1.48, -0.08);
          _ikTgtRAim.set(0, -0.88, -0.46);
          _ikTgtRPalm.set(-0.3, -0.8, -0.5);

          _ikTgtLPos.set(-0.34, THREE.MathUtils.lerp(1.24, 1.18, l), THREE.MathUtils.lerp(0.14, -0.14, l));
          _ikTgtLPole.set(-0.46, 1.28, 0.14);
          _ikTgtLAim.set(0, -0.7, -0.7);
          _ikTgtLPalm.set(0.8, -0.4, -0.4);
        }
      }
    } else if (pose === 'defense_clamp') {
      const sway = Math.sin(ph * 6.5) * 0.12;
      this.tgtHipsY = -0.09;
      tx[PoseBoneIdx.LeftUpLeg] = 0.36;
      tx[PoseBoneIdx.RightUpLeg] = 0.36;
      tx[PoseBoneIdx.LeftLeg] = -0.56;
      tx[PoseBoneIdx.RightLeg] = -0.56;

      tx[PoseBoneIdx.Spine] = 0.18;
      tx[PoseBoneIdx.Spine1] = 0.06;
      tx[PoseBoneIdx.Head] = -0.18;

      tgtRightIkW = 1;
      tgtLeftIkW = 1;
      _ikTgtRPos.set(0.5, 1.08 + sway, -0.36);
      _ikTgtRPole.set(0.46, 1.08, 0.06);
      _ikTgtRAim.set(0.42, 0.24, -0.88);
      _ikTgtRPalm.set(-0.25, -0.15, -0.95);

      _ikTgtLPos.set(-0.5, 1.08 - sway, -0.36);
      _ikTgtLPole.set(-0.46, 1.08, 0.06);
      _ikTgtLAim.set(-0.42, 0.24, -0.88);
      _ikTgtLPalm.set(0.25, -0.15, -0.95);
    } else if (pose === 'defense_steal') {
      blendSpeed = 28;
      ikBlendSpeed = 34;
      const swipe = Math.sin(THREE.MathUtils.clamp(ph, 0, 1) * Math.PI);
      this.tgtHipsY = -0.08 * swipe;
      tx[PoseBoneIdx.LeftUpLeg] = 0.34 * swipe;
      tx[PoseBoneIdx.RightUpLeg] = 0.26 * swipe;
      tx[PoseBoneIdx.LeftLeg] = -0.52 * swipe;
      tx[PoseBoneIdx.RightLeg] = -0.42 * swipe;
      tx[PoseBoneIdx.Spine] = 0.24 * swipe;
      ty[PoseBoneIdx.Spine1] = 0.38 * swipe;
      tx[PoseBoneIdx.Head] = -0.16 * swipe;

      tgtRightIkW = 1;
      tgtLeftIkW = 1;
      _ikTgtRPos.set(THREE.MathUtils.lerp(0.42, -0.06, swipe), 1.12, THREE.MathUtils.lerp(-0.32, -0.56, swipe));
      _ikTgtRPole.set(0.36, 1.22, -0.12);
      _ikTgtRAim.set(-0.35, -0.20, -0.92);
      _ikTgtRPalm.set(-0.55, -0.55, -0.62);

      _ikTgtLPos.set(-0.44, 1.24, -0.20);
      _ikTgtLPole.set(-0.52, 1.26, 0.14);
      _ikTgtLAim.set(-0.3, -0.2, -0.92);
      _ikTgtLPalm.set(0.4, -0.4, -0.82);
    } else if (pose === 'defense_block') {
      blendSpeed = 28;
      ikBlendSpeed = 34;
      tx[PoseBoneIdx.Spine1] = -0.10;
      tx[PoseBoneIdx.Head] = -0.20;
      tx[PoseBoneIdx.LeftUpLeg] = 0.14;
      tx[PoseBoneIdx.RightUpLeg] = 0.14;
      tx[PoseBoneIdx.LeftLeg] = -0.24;
      tx[PoseBoneIdx.RightLeg] = -0.24;

      tgtRightIkW = 1;
      tgtLeftIkW = 1;
      // Straight-up vertical shot contest without fouling!
      _ikTgtRPos.set(0.18, 2.08, -0.22);
      _ikTgtRPole.set(0.28, 1.76, -0.14);
      _ikTgtRAim.set(0.0, 0.96, -0.28);
      _ikTgtRPalm.set(0.0, 0.25, -0.96);

      _ikTgtLPos.set(-0.18, 2.04, -0.22);
      _ikTgtLPole.set(-0.28, 1.74, -0.14);
      _ikTgtLAim.set(0.0, 0.96, -0.28);
      _ikTgtLPalm.set(0.0, 0.25, -0.96);
    } else if (pose === 'tennis_ready' || pose === 'tennis_stroke') {
      const striking = pose === 'tennis_stroke';
      const reach = striking ? THREE.MathUtils.clamp(input.stretch ?? 0, 0, 1) : 0;
      // Strokes are written for a 1.88 m player
      const size = this.targetHeight / 1.88;
      if (input.strikePoint) for (let a = 0; a < 3; a++) _strikePoint[a] = input.strikePoint[a] / size;
      strokeAt(
        striking ? (input.stroke ?? 'forehand') : 'forehand',
        striking ? ph : 0,
        _stroke,
        input.strikePoint ? _strikePoint : null
      );
      // Slow to settle back into the ready position, quick through a stroke
      blendSpeed = striking ? 26 : 11;
      ikBlendSpeed = striking ? 42 : 11;
      this.tgtBodyYaw = _stroke.body;

      const sink = _stroke.sink + reach * 0.1 + (striking ? 0 : Math.sin(ph * 4.5) * 0.01);
      // The sideways steps are low already
      const upright = isBallClip(this.activeAnim) || this.activeAnim.startsWith('def_') ? 0.35 : 1;
      const bend = (0.16 + Math.max(0, sink) * 1.6) * upright;
      tx[PoseBoneIdx.LeftUpLeg] = bend;
      tx[PoseBoneIdx.RightUpLeg] = bend;
      tx[PoseBoneIdx.LeftLeg] = -bend * 1.7;
      tx[PoseBoneIdx.RightLeg] = -bend * 1.7;

      this.tgtHipsY = -Math.max(0, sink) * upright;
      const lean = _stroke.lean * upright + reach * 0.3;
      tx[PoseBoneIdx.Spine] = lean * 0.6;
      tx[PoseBoneIdx.Spine1] = lean * 0.4;
      ty[PoseBoneIdx.Spine] = _stroke.turn * 0.25;
      ty[PoseBoneIdx.Spine1] = _stroke.turn * 0.35;
      ty[PoseBoneIdx.Spine2] = _stroke.turn * 0.4;
      // Eyes stay on the ball
      tx[PoseBoneIdx.Head] = -lean * 0.7;
      ty[PoseBoneIdx.Head] = -(_stroke.turn + _stroke.body) * 0.6;

      tgtRightIkW = 1;
      tgtLeftIkW = 1;
      fingersFor(_stroke.racket, _stroke.palm, 1, _strokeFingers);
      _ikTgtRPos.fromArray(_stroke.hand);
      _ikTgtRPole.fromArray(_stroke.elbow);
      _ikTgtRAim.fromArray(_strokeFingers);
      _ikTgtRPalm.fromArray(_stroke.palm);

      // The left hand moves between its own path and the racket handle
      for (let a = 0; a < 3; a++) _strokeLeftPalm[a] = -_stroke.palm[a];
      fingersFor(_stroke.racket, _strokeLeftPalm, -1, _strokeLeftFingers);
      leftWristOnRacket(
        _stroke.hand, _strokeFingers, _stroke.palm, _stroke.racket, _stroke.grabAt,
        _strokeLeftFingers, _strokeLeftPalm, _strokeLeftWrist
      );
      const grab = smoothstep01(0, 1, _stroke.grab);
      // The free arm swings out behind for balance on a dive
      _stroke.left[0] += (-0.52 - _stroke.left[0]) * reach;
      _stroke.left[1] += (1.2 - _stroke.left[1]) * reach;
      _stroke.left[2] += (0.18 - _stroke.left[2]) * reach;
      _ikTgtLPos.fromArray(_stroke.left).lerp(_handX.fromArray(_strokeLeftWrist), grab);
      _ikTgtLPole.set(-0.46, _stroke.left[1] - 0.22, 0.12);
      _ikTgtLAim.set(0.25, 0.3, -0.9).lerp(_handX.fromArray(_strokeLeftFingers), grab);
      _ikTgtLPalm.set(0.8, -0.5, -0.1).lerp(_handX.fromArray(_strokeLeftPalm), grab);
      this.leftGrip = grab > 0.8 ? 1 : 0.35;
    } else if (isParty(pose)) {
      blendSpeed = 20;
      ikBlendSpeed = 22;
      partyAt(pose, ph, pwr > 0.5, _party);
      const p = _party;
      this.tgtHipsY = -p.drop;
      tx[PoseBoneIdx.Spine] = p.lean * 0.45;
      tx[PoseBoneIdx.Spine1] = p.lean * 0.35;
      tx[PoseBoneIdx.Spine2] = p.lean * 0.2;
      ty[PoseBoneIdx.Spine] = p.twist * 0.3;
      ty[PoseBoneIdx.Spine1] = p.twist * 0.35;
      ty[PoseBoneIdx.Spine2] = p.twist * 0.35;
      tz[PoseBoneIdx.Spine] = p.tilt * 0.5;
      tz[PoseBoneIdx.Spine1] = p.tilt * 0.5;
      tx[PoseBoneIdx.Head] = p.nod;
      ty[PoseBoneIdx.Head] = p.look;
      tz[PoseBoneIdx.Head] = p.cock;
      tx[PoseBoneIdx.LeftUpLeg] = p.thighL;
      tx[PoseBoneIdx.RightUpLeg] = p.thighR;
      tx[PoseBoneIdx.LeftLeg] = -p.kneeL;
      tx[PoseBoneIdx.RightLeg] = -p.kneeR;
      const aims = (arm: Arm, pos: THREE.Vector3, pole: THREE.Vector3, aim: THREE.Vector3, palm: THREE.Vector3) => {
        pos.fromArray(arm.at);
        pole.fromArray(arm.elbow);
        aim.fromArray(arm.fingers);
        palm.fromArray(arm.palm);
      };
      tgtRightIkW = p.right;
      tgtLeftIkW = p.left;
      aims(p.r, _ikTgtRPos, _ikTgtRPole, _ikTgtRAim, _ikTgtRPalm);
      aims(p.l, _ikTgtLPos, _ikTgtLPole, _ikTgtLAim, _ikTgtLPalm);
    }
    this.celebrate(isParty(pose), input.dt);


    // 3. Smoothly interpolate additive spine/head/leg deltas toward target deltas (zero snapping!)
    const dtClamped = Math.max(0.001, Math.min(0.05, input.dt));
    const alpha = 1 - Math.exp(-blendSpeed * dtClamped);
    const cx = this.curRotX;
    const cy = this.curRotY;
    const cz = this.curRotZ;

    this.bodyYaw += (this.tgtBodyYaw - this.bodyYaw) * (1 - Math.exp(-16 * dtClamped));
    if (this.person) this.person.rotation.y = Math.PI + this.bodyYaw;

    // Note where the clip alone puts the feet, before the stance bends the legs
    const inAir = pose === 'dunk' || input.anim === 'jump' || (isParty(pose) && _party.hop > 0.01);
    const plantTarget = inAir ? 0 : 1 - smoothstep01(0.02, 0.14, this.heightOffFloor);
    this.plantW += (plantTarget - this.plantW) * (1 - Math.exp(-30 * dtClamped));
    let legsPosed = pose !== 'none' || Math.abs(this.curHipsY) > 0.002;
    for (let i = PoseBoneIdx.LeftUpLeg; i <= PoseBoneIdx.RightLeg && !legsPosed; i++) {
      legsPosed = Math.abs(cx[i]) + Math.abs(cy[i]) + Math.abs(cz[i]) > 0.004;
    }
    const { left: footL, right: footR } = this.footBones;
    const plant = legsPosed && this.plantW > 0.002 && footL !== null && footR !== null;
    if (plant) {
      this.container.updateWorldMatrix(true, true);
      _legAnkleL.setFromMatrixPosition(footL!.matrixWorld);
      _legAnkleR.setFromMatrixPosition(footR!.matrixWorld);
      footL!.getWorldQuaternion(_legFootQL);
      footR!.getWorldQuaternion(_legFootQR);
    }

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
      // Thighs hang down, so turning them the same way as the spine would lift them backward
      const isThigh = i === PoseBoneIdx.LeftUpLeg || i === PoseBoneIdx.RightUpLeg;
      if (Math.abs(cx[i]) > 0.0005) bone.rotation.x += isThigh ? -cx[i] : cx[i];
      if (Math.abs(cy[i]) > 0.0005) bone.rotation.y += cy[i];
      if (Math.abs(cz[i]) > 0.0005) bone.rotation.z += cz[i];
    }

    if (plant) this.plantFeet(this.plantW);
    this.blendTimer = Math.max(0, this.blendTimer - input.dt);
    if (!inAir && (plant || this.blendTimer > 0)) this.liftOutOfFloor();

    // 4. Smoothly interpolate & solve Analytical 2-Bone Arm IK (post-spine so shoulder origins are exact!)
    const ikAlpha = 1 - Math.exp(-ikBlendSpeed * dtClamped);
    if (tgtRightIkW > 0.01) {
      if (this.curRightIkW < 0.02) {
        this.curRightHandPos.copy(_ikTgtRPos);
        this.curRightElbowPole.copy(_ikTgtRPole);
        this.curRightHandAim.copy(_ikTgtRAim);
        this.curRightPalmNormal.copy(_ikTgtRPalm);
      } else {
        this.curRightHandPos.lerp(_ikTgtRPos, ikAlpha);
        this.curRightElbowPole.lerp(_ikTgtRPole, ikAlpha);
        this.curRightHandAim.lerp(_ikTgtRAim, ikAlpha);
        this.curRightPalmNormal.lerp(_ikTgtRPalm, ikAlpha);
      }
    }
    if (tgtLeftIkW > 0.01) {
      if (this.curLeftIkW < 0.02) {
        this.curLeftHandPos.copy(_ikTgtLPos);
        this.curLeftElbowPole.copy(_ikTgtLPole);
        this.curLeftHandAim.copy(_ikTgtLAim);
        this.curLeftPalmNormal.copy(_ikTgtLPalm);
      } else {
        this.curLeftHandPos.lerp(_ikTgtLPos, ikAlpha);
        this.curLeftElbowPole.lerp(_ikTgtLPole, ikAlpha);
        this.curLeftHandAim.lerp(_ikTgtLAim, ikAlpha);
        this.curLeftPalmNormal.lerp(_ikTgtLPalm, ikAlpha);
      }
    }

    this.curRightIkW += (tgtRightIkW - this.curRightIkW) * ikAlpha;
    this.curLeftIkW += (tgtLeftIkW - this.curLeftIkW) * ikAlpha;

    // The racket and the pistol have to point exactly where they should
    const exact = pose === 'tennis_ready' || pose === 'tennis_stroke' || pose === 'aim_pistol' || isParty(pose);
    if (this.curRightIkW > 0.005 || this.curLeftIkW > 0.005) {
      this.container.updateWorldMatrix(true, true);
      if (this.curRightIkW > 0.005) {
        this.solveArmIK(
          'right',
          this.curRightHandPos,
          this.curRightElbowPole,
          this.curRightHandAim,
          this.curRightPalmNormal,
          this.curRightIkW
        );
        if (exact) this.turnHand('right', this.curRightHandAim, this.curRightPalmNormal, this.curRightIkW);
      }
      if (this.curLeftIkW > 0.005) {
        this.solveArmIK(
          'left',
          this.curLeftHandPos,
          this.curLeftElbowPole,
          this.curLeftHandAim,
          this.curLeftPalmNormal,
          this.curLeftIkW
        );
        if (exact) this.turnHand('left', this.curLeftHandAim, this.curLeftPalmNormal, this.curLeftIkW);
      }
    }
  }
}
