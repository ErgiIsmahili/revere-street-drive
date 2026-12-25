import type { CameraTargetOverride } from './cameraRig';
import type { GameContext } from './context';
import type { ParkCourt } from './parkSpots';

/** Meters from the player, and how wide it looks. */
const FAR = 6.4;
const FOV = 50;
/** Seconds without a hand on the controls until the camera moves. After a game it cuts right to the player. */
const STILL = { spot: 0.4, result: 0.05, face: 0.05 };
/** A face is seen from closer, and three of them from a little further away (m). */
const CLOSE = 3.6;
const TOGETHER = 5.4;

/** Somebody who waits on a court. */
interface Other {
  x: number;
  z: number;
  /** How tall they are (m). */
  height: number;
  /** They are not alone. */
  together: boolean;
}

/** A picture of somebody standing still, with room for the card: the player, or for 'face' whoever wants to play them. */
interface Pose {
  of: 'spot' | 'result' | 'face';
  /** From the camera to them. */
  dx: number;
  dz: number;
  /** Where there is more to see: 1 to the right of them, -1 to the left. */
  side: 1 | -1;
}

/**
 * The camera while the player stands on a spot, meets a challenger or looks at a result: it moves around so that
 * somebody is in the picture next to the card. The first step gives it back.
 */
export class ParkCamera {
  private pose: Pose | null = null;
  private still = 0;
  private other: Other | null = null;
  private readonly picture: CameraTargetOverride = { camX: 0, camY: 0, camZ: 0, lookX: 0, lookY: 0, lookZ: 0, fov: FOV, instant: false };

  constructor(private readonly ctx: GameContext) {}

  /** Call every frame. `of` is what the card is about, or null when there is none, and `other` where the challenger is. */
  public update(dt: number, of: Pose['of'] | null, court: ParkCourt | null, other: Other | null): void {
    const { forward, backward, left, right, handbrake } = this.ctx.input.drive;
    this.still = of && !(forward || backward || left || right || handbrake) ? this.still + dt : 0;
    if (!of || !court || this.still < STILL[of]) return this.letGo();
    this.picture.instant = false;
    if (this.pose?.of !== of) {
      this.other = of === 'face' ? other : null;
      this.pose = this.pickFree(of === 'spot' ? this.alongside(court) : of === 'face' ? toFace(other!, court) : this.faceOn());
      this.picture.instant = of !== 'spot';
      document.body.classList.add('park-pose');
    }
    if (of === 'spot') this.lookAt(dt, court.mid);
  }

  /** Where the camera should be, or null to follow the player as usual. */
  public view(): CameraTargetOverride | null {
    const { pose, picture, ctx } = this;
    if (!pose) return null;
    const { x, z } = this.other ?? ctx.player;
    const y = this.other ? ctx.world.getWalkSurfaceY(x, z) : ctx.player.y;
    const far = pose.of !== 'face' ? FAR : this.other?.together ? TOGETHER : CLOSE;
    // Heads are at about the same height in the picture, however tall somebody is
    const taller = pose.of === 'face' && this.other ? this.other.height - 1.8 : 0;
    const { aspect } = ctx.camera;
    const upright = aspect < 1;
    picture.camX = x - pose.dx * far;
    picture.camZ = z - pose.dz * far;
    picture.camY = Math.max(y + (pose.of === 'face' ? 1.65 + taller : upright ? 2.4 : 1.7), ctx.world.getWalkSurfaceY(picture.camX, picture.camZ) + 1.2);
    if (upright) {
      // Looking down a little puts the player between the card and what is at the top of the screen
      picture.lookX = x - pose.dx * 1.5;
      picture.lookY = y + (pose.of === 'face' ? 0.95 + taller : 0.28);
      picture.lookZ = z - pose.dz * 1.5;
      return picture;
    }
    // Sideways the player stands next to it
    const aside = aspect < 2 ? 0.5 : pose.of === 'result' ? 0.77 : 0.66;
    const turn = pose.side * Math.atan(aside * aspect * Math.tan((FOV * Math.PI) / 360));
    picture.lookX = picture.camX + (pose.dx * Math.cos(turn) - pose.dz * Math.sin(turn)) * far;
    picture.lookZ = picture.camZ + (pose.dz * Math.cos(turn) + pose.dx * Math.sin(turn)) * far;
    picture.lookY = y + (pose.of === 'face' ? 1.35 + taller : 1);
    return picture;
  }

  private letGo(): void {
    if (!this.pose) return;
    this.pose = null;
    document.body.classList.remove('park-pose');
  }

  /** Turns the player to look at something. */
  public lookAt(dt: number, { x, z }: { x: number; z: number }): void {
    const { player } = this.ctx;
    const wanted = Math.atan2(x - player.x, -(z - player.z));
    const off = Math.atan2(Math.sin(wanted - player.heading), Math.cos(wanted - player.heading));
    player.heading += off * (1 - Math.exp(-5 * dt));
  }

  /** From the front, or a little from one side. */
  private faceOn(): Pose[] {
    const { heading } = this.ctx.player;
    return [0, 0.6, -0.6, 1.2, -1.2].map((turn) => ({ of: 'result', dx: -Math.sin(heading + turn), dz: Math.cos(heading + turn), side: 1 }));
  }

  /** Along the side of the court, from either end. */
  private alongside({ mid, x, z, tight }: ParkCourt): Pose[] {
    // A little from outside, so that the court is in the picture
    const lean = tight ? 0 : 0.24;
    const far = Math.hypot(x - mid.x, z - mid.z);
    const [outX, outZ] = [(x - mid.x) / far, (z - mid.z) / far];
    return [1, -1].map((end) => {
      const [dx, dz] = [mid.cos * end * 0.97 - outX * lean, mid.sin * end * 0.97 - outZ * lean];
      return { of: 'spot', dx, dz, side: -outX * -dz + -outZ * dx > 0 ? 1 : -1 };
    });
  }

  /** The first one with nothing between the camera and the player. */
  private pickFree(poses: Pose[]): Pose {
    const { player, world } = this.ctx;
    const { x, z } = this.other ?? player;
    const free = ({ of, dx, dz }: Pose) => [0.5, 1].every((part) => !world.collider.touches(x - dx * (of === 'face' ? CLOSE : FAR) * part, z - dz * (of === 'face' ? CLOSE : FAR) * part, 0.4));
    return poses.find(free) ?? poses[0];
  }
}

/** What the player sees of a challenger: from the middle of the court, where no fence is in the way. */
function toFace({ x, z }: { x: number; z: number }, { mid }: ParkCourt): Pose[] {
  const inward = Math.atan2(mid.x - x, -(mid.z - z));
  return [0, 0.5, -0.5].map((turn) => ({ of: 'face', dx: -Math.sin(inward + turn), dz: Math.cos(inward + turn), side: 1 }));
}
