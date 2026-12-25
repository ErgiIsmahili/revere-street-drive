import * as THREE from 'three';
import type { Points } from '../data/parkRules';
import { FLAME } from './parkIcons';
import { keepCrisp } from './phoneMode';
import { SPOT_RADIUS, type ParkCourt } from './parkSpots';
import type { Sport } from './sportMatch';

/** What the sign over a spot says: a line with a smaller one below, or a running score between two names. */
export interface SignText {
  title: string;
  sub: string;
  /** Points of the two whose names are in `title`, as "Dee|Sam". */
  score?: Points;
  /** A flame next to the first line, for a winning streak. */
  hot?: boolean;
}

export const SPORT_COLOR: Record<Sport, string> = { basketball: '#ffa245', tennis: '#d4f04c' };

/** Spots are shown up to this far away (m), and freed a little further out. */
const SHOW = 130;
const FREE = 170;
/** Height above the ground of the painted light, and of the lower edge of the sign (m). */
const LIFT = 0.07;
const SIGN_UP = 2.35;
/** The sign grows with the distance, so that it can be read from the street and is not in the way close up (m). */
const SIGN = { perMeter: 0.17, least: 1.35, most: 5.6 };
const CURTAIN = 1.15;

const FONT = "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, sans-serif";
const SIGN_SIZE = [512, 176] as const;

function canvas(width: number, height: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c.getContext('2d')!;
}

function texture(ctx: CanvasRenderingContext2D): THREE.CanvasTexture {
  keepCrisp(ctx.canvas); // lettering, and signs are painted again
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** A ball in outline, `r` pixels across from the middle. */
function drawBall(ctx: CanvasRenderingContext2D, sport: Sport, x: number, y: number, r: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.clip();
  ctx.beginPath();
  if (sport === 'basketball') {
    ctx.rotate(-0.35);
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.moveTo(0, -r);
    ctx.lineTo(0, r);
    for (const side of [-1, 1]) {
      ctx.moveTo(side * r * 1.55 + r * 0.92, 0);
      ctx.arc(side * r * 1.55, 0, r * 0.92, 0, Math.PI * 2);
    }
  } else {
    ctx.rotate(0.6);
    for (const side of [-1, 1]) {
      ctx.moveTo(side * r * 1.35 + r * 0.95, 0);
      ctx.arc(side * r * 1.35, 0, r * 0.95, 0, Math.PI * 2);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** The light on the ground: a ring that says GOT NEXT, and the ball in the middle. */
function paintSpot(sport: Sport): THREE.CanvasTexture {
  const size = 512;
  const ctx = canvas(size, size);
  const color = SPORT_COLOR[sport];
  const mid = size / 2;
  ctx.translate(mid, mid);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, mid);
  glow.addColorStop(0, `${color}1c`);
  glow.addColorStop(0.62, `${color}2a`);
  glow.addColorStop(0.9, `${color}58`);
  glow.addColorStop(1, `${color}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(-mid, -mid, size, size);
  ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  ctx.strokeStyle = color;
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.arc(0, 0, 232, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 162, 0, Math.PI * 2);
  ctx.stroke();
  // The words run around twice, so that they can be read from both sides
  ctx.shadowBlur = 8;
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 46px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = [...'GOT NEXT'];
  for (const half of [0, Math.PI]) {
    words.forEach((letter, i) => {
      ctx.save();
      ctx.rotate(half + (i - (words.length - 1) / 2) * 0.235);
      ctx.fillText(letter, 0, -196);
      ctx.restore();
    });
  }
  for (const angle of [Math.PI / 2, -Math.PI / 2]) {
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.arc(0, -196, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 9;
  drawBall(ctx, sport, 0, 0, 78);
  return texture(ctx);
}

/** The largest size up to `most` at which the text fits. */
function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, most: number, width: number): void {
  ctx.font = `${weight} ${most}px ${FONT}`;
  const wide = ctx.measureText(text).width;
  if (wide > width) ctx.font = `${weight} ${Math.floor((most * width) / wide)}px ${FONT}`;
}

const FIRE = new Path2D(FLAME);

function paintSign(ctx: CanvasRenderingContext2D, sport: Sport, { title, sub, score, hot }: SignText): void {
  const [w, h] = SIGN_SIZE;
  const color = SPORT_COLOR[sport];
  const plate = h - 26;
  ctx.clearRect(0, 0, w, h);
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, plate - 8, 34);
  // The pointer down to the spot
  ctx.moveTo(w / 2 - 22, plate - 5);
  ctx.lineTo(w / 2, h - 4);
  ctx.lineTo(w / 2 + 22, plate - 5);
  ctx.fillStyle = 'rgba(11, 16, 23, 0.9)';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, plate - 8, 34);
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  if (score) {
    const [left, right] = title.split('|');
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `800 74px ${FONT}`;
    ctx.fillText(`${score[0]} – ${score[1]}`, w / 2, 62);
    const side = w / 2 - 34 - ctx.measureText('00 –').width;
    fit(ctx, left, 700, 40, side);
    ctx.textAlign = 'left';
    ctx.fillText(left, 28, 62);
    fit(ctx, right, 700, 40, side);
    ctx.textAlign = 'right';
    ctx.fillText(right, w - 28, 62);
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    fit(ctx, sub, 600, 31, w - 60);
    ctx.fillText(sub, w / 2, 119);
    return;
  }
  ctx.lineWidth = 6;
  drawBall(ctx, sport, 74, plate / 2, 40);
  const x = 138;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  fit(ctx, title, 800, 52, w - x - 28 - (hot ? 50 : 0));
  ctx.fillText(title, x, 52);
  if (hot) {
    ctx.save();
    ctx.translate(x + ctx.measureText(title).width + 6, 26);
    ctx.scale(2.1, 2.1);
    ctx.fillStyle = '#ff7a2f';
    ctx.fill(FIRE);
    ctx.restore();
  }
  ctx.fillStyle = color;
  fit(ctx, sub, 600, 33, w - x - 28);
  ctx.fillText(sub, x, 102);
}

/** A wall of light that fades out upward, one for all spots. */
function curtainShape(): THREE.BufferGeometry {
  const shape = new THREE.CylinderGeometry(SPOT_RADIUS * 0.9, SPOT_RADIUS * 0.9, 1, 40, 1, true);
  shape.translate(0, 0.5, 0);
  const { count } = shape.attributes.position;
  const color = new Float32Array(count * 4).fill(1);
  for (let i = 0; i < count; i++) color[i * 4 + 3] = shape.attributes.position.getY(i) > 0.5 ? 0 : 0.34;
  shape.setAttribute('color', new THREE.BufferAttribute(color, 4));
  return shape;
}

/** An arrow lying on the ground, pointing to -Z. */
function arrowShape(): THREE.BufferGeometry {
  const outline = new THREE.Shape([
    [0, 0.62], [0.42, 0.12], [0.17, 0.12], [0.17, -0.5], [-0.17, -0.5], [-0.17, 0.12], [-0.42, 0.12],
  ].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ShapeGeometry(outline).rotateX(-Math.PI / 2);
}

interface Shown {
  court: ParkCourt;
  group: THREE.Group;
  light: THREE.Mesh;
  curtain: THREE.Mesh;
  sign: THREE.Sprite;
  paper: CanvasRenderingContext2D;
  /** What the sign says, as JSON. */
  says: string;
}

/** What the park puts into the world: a light on the ground with a sign over it at each court, and an arrow to it. */
export class ParkMarks {
  private readonly shown = new Map<string, Shown>();
  private readonly paint = new Map<Sport, { spot: THREE.MeshBasicMaterial; light: THREE.MeshBasicMaterial }>();
  private readonly curtain = curtainShape();
  private arrow: THREE.Mesh | null = null;
  private time = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly courts: readonly ParkCourt[],
    private readonly ground: (x: number, z: number) => number
  ) {}

  /** Shows the spots around here, with what their signs say, and forgets those far away. Call a few times a second. */
  public around(x: number, z: number, text: (court: ParkCourt) => SignText): void {
    for (const court of this.courts) {
      const far = Math.hypot(court.x - x, court.z - z);
      let mark = this.shown.get(court.key);
      if (!mark && far < SHOW) mark = this.show(court);
      else if (mark && far > FREE) {
        this.free(mark);
        continue;
      }
      if (mark) this.write(mark, text(court));
    }
  }

  /** Whether the sign over a spot is up. Standing on it, the card says the same. */
  public setSign(key: string, on: boolean): void {
    const mark = this.shown.get(key);
    if (mark) mark.sign.visible = on;
  }

  /** Every frame. `busy` is the court where something is going on for the player, whose light is stronger. */
  public update(dt: number, camera: THREE.Camera, busy: string | null): void {
    this.time += dt;
    for (const { spot } of this.paint.values()) spot.map!.rotation = -this.time * 0.12;
    for (const { court, group, curtain, sign } of this.shown.values()) {
      const wave = 0.5 + 0.5 * Math.sin(this.time * (court.key === busy ? 3.4 : 1.7));
      curtain.scale.y = CURTAIN * (court.key === busy ? 1.15 + 0.35 * wave : 0.75 + 0.2 * wave);
      const width = Math.min(SIGN.most, Math.max(SIGN.least, camera.position.distanceTo(group.position) * SIGN.perMeter));
      const height = (width * SIGN_SIZE[1]) / SIGN_SIZE[0];
      sign.scale.set(width, height, 1);
      sign.position.y = SIGN_UP + height / 2 + 0.05 * wave;
    }
  }

  /** An arrow on the ground at `from`, toward a place. Null takes it away. */
  public point(from: { x: number; y: number; z: number } | null, to?: { x: number; z: number }): void {
    if (!from || !to) {
      if (this.arrow) this.arrow.visible = false;
      return;
    }
    this.arrow ??= this.makeArrow();
    const [dx, dz] = [to.x - from.x, to.z - from.z];
    const far = Math.hypot(dx, dz) || 1;
    const reach = Math.min(far, 1.5 + 0.22 * Math.sin(this.time * 5));
    this.arrow.visible = far > 2;
    this.arrow.position.set(from.x + (dx / far) * reach, from.y + 0.17, from.z + (dz / far) * reach);
    this.arrow.rotation.y = Math.atan2(-dx, -dz);
  }

  private makeArrow(): THREE.Mesh {
    const arrow = new THREE.Mesh(
      arrowShape(),
      new THREE.MeshBasicMaterial({ color: '#ffb454', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    );
    arrow.name = 'ParkArrow';
    arrow.renderOrder = 4;
    this.scene.add(arrow);
    return arrow;
  }

  private materials(sport: Sport): { spot: THREE.MeshBasicMaterial; light: THREE.MeshBasicMaterial } {
    let made = this.paint.get(sport);
    if (made) return made;
    const map = paintSpot(sport);
    map.center.set(0.5, 0.5);
    made = {
      spot: new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
      light: new THREE.MeshBasicMaterial({
        color: SPORT_COLOR[sport],
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    };
    this.paint.set(sport, made);
    return made;
  }

  private show(court: ParkCourt): Shown {
    const { spot, light } = this.materials(court.sport);
    const y = this.ground(court.x, court.z);
    const group = new THREE.Group();
    group.name = `ParkSpot ${court.key}`;
    group.position.set(court.x, y, court.z);
    const ground = new THREE.Mesh(this.drape(court, y), spot);
    ground.renderOrder = 2;
    const curtain = new THREE.Mesh(this.curtain, light);
    curtain.position.y = LIFT;
    curtain.renderOrder = 3;
    const paper = canvas(...SIGN_SIZE);
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(paper), transparent: true, depthWrite: false, toneMapped: false }));
    sign.renderOrder = 5;
    group.add(ground, curtain, sign);
    this.scene.add(group);
    const mark: Shown = { court, group, light: ground, curtain, sign, paper, says: '' };
    this.shown.set(court.key, mark);
    return mark;
  }

  /** A disc that follows the ground, since not every spot is level. */
  private drape(court: ParkCourt, y: number): THREE.BufferGeometry {
    const disc = new THREE.RingGeometry(0.001, SPOT_RADIUS, 40, 5).rotateX(-Math.PI / 2);
    const place = disc.attributes.position;
    for (let i = 0; i < place.count; i++) {
      place.setY(i, this.ground(court.x + place.getX(i), court.z + place.getZ(i)) - y + LIFT);
    }
    disc.computeBoundingSphere();
    return disc;
  }

  private write(mark: Shown, text: SignText): void {
    const says = JSON.stringify(text);
    if (says === mark.says) return;
    mark.says = says;
    paintSign(mark.paper, mark.court.sport, text);
    mark.sign.material.map!.needsUpdate = true;
  }

  private free({ court, group, light, sign }: Shown): void {
    this.scene.remove(group);
    light.geometry.dispose();
    sign.material.map!.dispose();
    sign.material.dispose();
    this.shown.delete(court.key);
  }
}
