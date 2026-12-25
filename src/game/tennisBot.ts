import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import { RiggedHumanActor, type HumanAnimClipName } from './humanCharacter';
import { pickGuardStep, pickLocomotion } from './locomotion';
import { CHARACTERS, makeActor } from './looks';
import {
  BASELINE,
  DOUBLES_LINE,
  FLOOR_Y,
  SERVICE_LINE,
  SINGLES_LINE,
  aimBall,
  hurryIn,
  landing,
  newBall,
  spoilBall,
  type BallNow,
  type ShotStyle,
} from './tennisBall';
import { headingOf, worldX, worldZ, type CourtView } from './tennisCourt';
import { buildTennisRacket, gripRacket } from './tennisGear';
import { standX, standZ, type TennisMatch } from './tennisMatch';
import { READY_TO_HIT } from './tennisStrokes';
import {
  HIGHEST_HIT,
  HIT_AHEAD_M,
  HIT_ASIDE_M,
  SERVE_SWING_S,
  advanceSwing,
  hopNow,
  lastSteps,
  newSwing,
  restSwing,
  serveContact,
  startServeSwing,
  startSwing,
  strokeOnSide,
  tossStroke,
} from './tennisSwing';

/** Seconds before the bot throws the ball up, and from then until it hits it. */
const SERVE_PAUSE_S = 0.7;
const SERVE_S = 0.85;

const { clamp, lerp } = THREE.MathUtils;

/**
 * How good the bot is against somebody with these games behind them, from 0 to 1. It gets a little better with every
 * game they win and worse with every one they lose, so that in the end they win about half of them.
 */
export function botLevel({ won, lost }: { won: number; lost: number }): number {
  return 0.15 + 0.65 * (1 - Math.exp(-Math.max(0, won - lost) / 8));
}

/** Stands in until the real person has loaded. */
function buildStandIn(): {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
} {
  const root = new THREE.Group();
  const body = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe2b18d, roughness: 0.72 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 }); // Wimbledon White polo
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.55 }); // Championship Green trim
  const shortsMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.76 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x2c1e16, roughness: 0.85 });

  const shadowGeom = new THREE.CircleGeometry(0.42, 14);
  shadowGeom.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeom,
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
  );
  shadow.position.y = 0.02;
  root.add(shadow);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.48, 12), shirtMat);
  torso.position.y = 1.15;
  torso.scale.set(1.1, 1, 0.72);
  torso.castShadow = true;
  body.add(torso);

  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.06, 0.24), accentMat);
  collar.position.y = 1.33;
  body.add(collar);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), skinMat);
  head.position.y = 1.58;
  head.castShadow = true;
  body.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.116, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hair.position.y = 1.6;
  body.add(hair);

  const visor = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.015, 6, 14), accentMat);
  visor.rotation.x = Math.PI / 2;
  visor.position.y = 1.615;
  body.add(visor);

  const makeLeg = (side: -1 | 1): THREE.Group => {
    const p = new THREE.Group();
    p.position.set(side * 0.1, 0.88, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.24, 4, 8), shortsMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.28, 4, 8), skinMat);
    calf.position.y = -0.54;
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.12, 4, 8), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.82, -0.04);
    p.add(thigh, calf, shoe);
    return p;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  body.add(leftLeg, rightLeg);

  const makeArm = (side: -1 | 1): THREE.Group => {
    const p = new THREE.Group();
    p.position.set(side * 0.22, 1.35, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.19, 4, 8), skinMat);
    upper.position.y = -0.15;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.19, 4, 8), skinMat);
    fore.position.set(0, -0.37, -0.04);
    fore.rotation.x = 0.22;
    p.add(upper, fore);
    return p;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  const aiRacket = buildTennisRacket(0x16a34a);
  aiRacket.position.set(0, -0.49, -0.07);
  aiRacket.rotation.x = -Math.PI * 0.42;
  rightArm.add(aiRacket);
  body.add(leftArm, rightArm);

  root.add(body);
  root.visible = false;
  return { root, body, leftLeg, rightLeg, leftArm, rightArm };
}

/**
 * The bot across the net: its legs, eyes and nerves, and a body to show them. All of it is as the bot sees the court,
 * so its own half is at -x, just as the player's own half is for the player.
 */
export class TennisBot {
  public x = -(BASELINE - 1.3);
  public z = 0;
  /** From 0, somebody who plays now and then, to 1, hard to beat. Null only keeps the ball in play. */
  public level: number | null = null;
  public readonly root: THREE.Group;
  public actor: RiggedHumanActor;
  private readonly standIn = buildStandIn();
  private readonly racket = buildTennisRacket(0x16a34a);
  private look: LookChoice | null = null;
  private size = 1;
  private vx = 0;
  private vz = 0;
  private readonly swing = newSwing();
  private readonly steps = { right: 0, ahead: 0 };
  private readonly ball = newBall();
  private locoAnim: HumanAnimClipName = 'idle';
  private stride = 0;
  private servesIn = SERVE_PAUSE_S;
  private served = false;

  constructor(scene: THREE.Scene) {
    this.root = this.standIn.root;
    gripRacket(this.racket);
    this.actor = this.makeBody(null);
    this.root.visible = false;
    scene.add(this.root);
  }

  /** Who the bot looks like. Without a look, or with an unknown one, it is the usual tennis player. */
  public dress(look: LookChoice | null): void {
    const known = look && CHARACTERS.some((c) => c.person === look.person) ? look : null;
    if (known?.person === this.look?.person && known?.shirt === this.look?.shirt) return;
    this.look = known;
    this.root.remove(this.actor.container);
    this.actor.container.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    this.standIn.body.visible = true;
    this.actor = this.makeBody(known);
  }

  private makeBody(look: LookChoice | null): RiggedHumanActor {
    const actor = look
      ? makeActor(look, this.standIn.body)
      : new RiggedHumanActor(
          'athlete_female',
          1.75,
          { jerseyHex: '#15803d', accentHex: '#f8fafc', shortsHex: '#f8fafc', shoesHex: '#f8fafc', hideGlasses: true },
          this.standIn.body,
          'kit_tennis'
        );
    actor.wearKit(true);
    actor.attachToRightHand(this.racket);
    this.size = actor.height / 1.88;
    this.root.add(actor.container);
    return actor;
  }

  /** Puts it where it belongs before a serve. */
  public place(serves: boolean, court: 1 | -1): void {
    this.x = standX(serves);
    this.z = standZ(serves, court);
    this.vx = 0;
    this.vz = 0;
    restSwing(this.swing);
  }

  /** `foeX` and `foeZ`: where the player is, as the player sees it. `court` is the court as the bot sees it. */
  public update(dt: number, match: TennisMatch, court: CourtView, foeX: number, foeZ: number): void {
    const ball = this.watch(match);
    this.run(dt, match, ball);
    if (ball) this.hitBack(match, ball, -foeX, -foeZ);
    this.serve(dt, match);
    this.moveRacket(dt, match, ball);
    this.show(dt, match, court);
  }

  /** The ball while it is coming to the bot. */
  private watch({ shown, stage, t }: TennisMatch): BallNow | null {
    if (stage !== 'rally' || shown?.by !== 'me') return null;
    const { ball } = this;
    shown.flight.at(t, ball);
    ball.x = -ball.x;
    ball.z = -ball.z;
    ball.vx = -ball.vx;
    ball.vz = -ball.vz;
    return ball.vx < -0.5 ? ball : null;
  }

  /** On the nearer side of a ball that passes at `z`, a bit more often for a forehand. */
  private beside(z: number): number {
    return clamp(this.z < z + 0.35 ? z - HIT_ASIDE_M : z + HIT_ASIDE_M, -(DOUBLES_LINE + 0.4), DOUBLES_LINE + 0.4);
  }

  private get speed(): number {
    return this.level === null ? 6.4 : lerp(5.6, 7.4, this.level);
  }

  private get reach(): number {
    return this.level === null ? 2.95 : lerp(2.15, 2.55, this.level);
  }

  private run(dt: number, match: TennisMatch, ball: BallNow | null): void {
    let toX = -(BASELINE - 1.3);
    let toZ = 0;
    if (ball) {
      const down = landing(ball);
      toX = -clamp((down.x < 0 ? -down.x + 0.85 : -ball.x), 2.2, BASELINE + 0.9);
      toZ = this.beside(down.x < 0 ? down.z : ball.z);
    } else if (match.stage !== 'rally') {
      // Walks to its place during the break, and stands still to serve
      const next = match.stage === 'between' ? match.upNext : match;
      toX = standX(next.server === 'them');
      toZ = standZ(next.server === 'them', next.court);
    }
    const dx = toX - this.x;
    const dz = toZ - this.z;
    const d = Math.hypot(dx, dz);
    const speed = d > 0.14 ? Math.min(this.speed, d * 5.2) / d : 0;
    const quick = 1 - Math.exp(-12.5 * dt);
    this.vx += (dx * speed - this.vx) * quick;
    this.vz += (dz * speed - this.vz) * quick;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
  }

  private hitBack(match: TennisMatch, ball: BallNow, foeX: number, foeZ: number): void {
    if (this.swing.toHit > 0 || ball.x > -0.3 || ball.bounces > 1 || ball.y > 2.65) return;
    const away = Math.hypot(ball.x - this.x, ball.z - this.z);
    // Long balls are left to bounce out
    if (away > this.reach || (ball.bounces === 0 && ball.x > this.x + 0.6)) return;
    const { flight } = match.shown!;
    const at = flight.meet(match.t, -this.x - HIT_AHEAD_M, 0.42, HIGHEST_HIT);
    if (at === null || !match.canHit('them', at)) return;

    // How much trouble the shot is: reaching, running, pace, and a low slice
    const strain = clamp(
      0.4 * (away / this.reach) ** 2 +
        0.35 * Math.min(1, Math.hypot(this.vx, this.vz) / this.speed) +
        0.25 * clamp((Math.abs(ball.vx) - 7) / 7, 0, 1) +
        (ball.spin < 0 ? 0.12 : 0),
      0,
      1
    );
    const [toX, toZ, style, power] = this.pickShot(foeX, foeZ);
    const from = flight.at(at, _contact);
    from.x = -from.x;
    from.z = -from.z;
    let shot = aimBall(from, toX, toZ, style, power, { hurry: this.level === null ? 1 : hurryIn(match.rally) });
    if (this.level !== null) {
      const miss = lerp(0.05, 0.01, this.level) + lerp(0.5, 0.2, this.level) * strain * strain + 0.003 * match.rally;
      if (Math.random() < miss) shot = spoilBall(shot, Math.random(), Math.random());
    }
    const { t } = match;
    match.strike('them', shot, at);
    startSwing(this.swing, at - t, from.z - this.z, from.y - FLOOR_Y, from.x - this.x, style === 'slice', this.size);
  }

  /** Where to, how, and how hard. */
  private pickShot(foeX: number, foeZ: number): [number, number, ShotStyle, number] {
    const wide = SINGLES_LINE - 0.38;
    const chance = Math.random;
    if (this.level === null) {
      // Friendly, close to where the player is
      return [BASELINE * (0.58 + chance() * 0.2), clamp(foeZ * 0.4 + (chance() - 0.5) * 2.8, -wide, wide), 'topspin', 0.4];
    }
    if (chance() > lerp(0.3, 1, this.level)) {
      const side = chance() > 0.5 ? 1 : -1;
      return [BASELINE * (0.54 + chance() * 0.3), side * (1.1 + chance() * 2.2), chance() < 0.2 ? 'slice' : 'topspin', 0.48 + chance() * 0.16];
    }
    // Over somebody at the net, or away from them, with more pace
    if (foeX < 5.5 && chance() < 0.45) return [BASELINE - 1.3, clamp(-foeZ * 0.6, -wide, wide), 'lob', 0.62];
    const side = foeZ > 0 ? -1 : 1;
    return [BASELINE * (0.64 + chance() * 0.26), side * (1.9 + chance() * 1.6), chance() < 0.28 ? 'slice' : 'topspin', 0.64 + chance() * 0.18];
  }

  private serve(dt: number, match: TennisMatch): void {
    if (match.stage !== 'serve' || match.server !== 'them') {
      this.servesIn = SERVE_PAUSE_S;
      this.served = false;
      return;
    }
    if (match.toss === null) {
      this.servesIn -= dt;
      const ready = Math.hypot(this.x - standX(true), this.z - standZ(true, match.court)) < 0.3;
      if (this.servesIn <= 0 && ready) match.throwUp('them', this.z);
      return;
    }
    if (this.served || match.toss < SERVE_S - SERVE_SWING_S) return;
    this.served = true;
    const level = this.level ?? 0;
    // First serves are riskier than second serves, as in real play
    const long = Math.random() < (match.second ? 0.04 : lerp(0.3, 0.22, level));
    const toX = long ? SERVICE_LINE + 0.35 + Math.random() * 0.9 : SERVICE_LINE * lerp(0.74, 0.86, level);
    const toZ = -match.court * lerp(0.45, SINGLES_LINE - 0.45, 0.25 + Math.random() * 0.55);
    const from = serveContact(this.x, this.z, match.toss + SERVE_SWING_S, this.size);
    startServeSwing(this.swing, SERVE_SWING_S, from.y - FLOOR_Y, match.toss, this.size);
    match.serve('them', aimBall(from, toX, toZ, 'topspin', lerp(0.46, 0.68, level), { serve: true }), SERVE_SWING_S);
  }

  private moveRacket(dt: number, match: TennisMatch, ball: BallNow | null): void {
    const w = this.swing;
    if (w.toHit > 0) {
      if (match.stage === 'rally') {
        const { steps } = this;
        lastSteps(w, dt, this.size, steps);
        this.x += steps.ahead;
        this.z += steps.right;
        w.ball[0] -= steps.right + this.vz * dt;
        w.ball[2] += steps.ahead + this.vx * dt;
      }
      advanceSwing(w, dt);
    } else if (w.follow > 0) advanceSwing(w, dt);
    else if (match.stage === 'over' && !match.won) {
      w.name = 'cheer';
      w.t = 1 - match.left / match.cheer;
    } else if (match.toss !== null && match.server === 'them') {
      w.name = 'serve';
      w.t = tossStroke(match.toss);
    } else {
      // Takes the racket back on the side the ball is coming to
      const at = ball && match.shown!.flight.meet(match.t, -this.x - HIT_AHEAD_M, 1.2, HIGHEST_HIT);
      if (at !== null && at - match.t < 0.85) {
        w.name = strokeOnSide(-match.shown!.flight.at(at, _contact).z - this.z, false);
        w.t = Math.min(READY_TO_HIT.back, w.t + dt * 1.2);
      } else w.t = Math.max(0, w.t - dt * 2);
    }
  }

  private show(dt: number, match: TennisMatch, court: CourtView): void {
    this.root.position.set(worldX(court, this.x, this.z), court.y + FLOOR_Y + hopNow(this.swing), worldZ(court, this.x, this.z));
    this.root.rotation.y = -headingOf(court);
    const { actor, swing: w } = this;
    if (!actor.ready) return this.moveStandIn(dt);
    let steps = pickLocomotion(this.vx, this.vz, this.locoAnim);
    this.locoAnim = steps.anim;
    if (actor.canSidestep) steps = pickGuardStep(steps, Math.abs(this.vz));
    const beaten = match.stage === 'over' && match.won;
    actor.update({
      dt,
      anim: steps.anim,
      animSpeed: steps.animSpeed,
      sportsPose: beaten ? 'none' : w.t > 0 ? 'tennis_stroke' : 'tennis_ready',
      posePhase: w.t > 0 ? w.t : performance.now() * 0.001 + 2,
      stroke: w.name,
      strikePoint: w.hasBall ? w.ball : null,
      stretch: w.stretch,
    });
  }

  private moveStandIn(dt: number): void {
    const { leftLeg, rightLeg, leftArm, rightArm } = this.standIn;
    const speed = Math.hypot(this.vx, this.vz);
    this.stride += speed > 0.3 ? dt * (speed * 2.1 + 2.2) : 0;
    const swing = speed > 0.3 ? Math.sin(this.stride) * 0.55 : 0;
    leftLeg.rotation.x = swing;
    rightLeg.rotation.x = -swing;
    leftArm.rotation.x = -swing * 0.65;
    rightArm.rotation.x = -Math.sin(Math.max(0, this.swing.t) * Math.PI) * 1.95;
  }
}

const _contact = newBall();
