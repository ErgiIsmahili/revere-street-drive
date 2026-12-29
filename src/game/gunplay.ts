import * as THREE from 'three';
import { gunFree } from '../data/gunFree';
import { RANGE, RANGE_CAR, onRange } from '../data/range';
import { getTerrainHeight } from '../data/elevation';
import { Aim, HELP, PISTOL, Trigger, toGround, wayOf, type Point } from './aim';
import type { CameraTargetOverride } from './cameraRig';
import type { Feature, GameContext } from './context';
import { h } from './dom';
import { GunHud, type GunView } from './gunHud';
import type { RiggedHumanActor } from './humanCharacter';
import { isShortcut, isTyping } from './inputManager';
import { ShotLook, buildPistol, type Landing } from './pistol';
import type { Armed } from './playerOnFoot';
import { RangeRound } from './rangeRound';
import { readBest, saveChoice } from './savedChoice';
import { ShootingRange } from './shootingRange';

/**
 * The pistol: taking it out, looking over the shoulder, aiming and shooting, and the range at Suffolk Downs to try it on. The
 * first step toward crew shootouts, and not for players yet: it is only in the game when the address has ?aim in it. Nobody can
 * be hit. How aiming works is in aim.ts, how the targets do in rangeRound.ts.
 */

const BEST = 'revere_range_best';
const DRAW_KEY = 'Digit1';
/** Past the right shoulder: how far back, how far to the side, how high (m), and how wide the view is. */
const VIEW = { back: 2.5, aside: 0.52, up: 1.6, fov: 58 };
const SIGHTS = { back: 1.25, aside: 0.42, up: 1.6, fov: 38 };
/** On an upright phone there is little room beside the player, so the camera is further back and still off to the side. */
const UPRIGHT = { back: 1.18, aside: 0.88 };
/** The camera stays this far from walls (m). */
const OFF_WALL = 0.28;
/** After a shot the gun stays up this long (s), then it is lowered on the way. */
const STAYS_UP = 1.8;
/** Walking slower through the sights. */
const SIGHTS_PACE = 0.55;
/** The range shows how the round goes up to this far from it (m). */
const NEAR_RANGE = 90;
const NO_GUNS = { court: 'No guns at the courts.', playground: 'No guns at the playground.', school: 'No guns near a school.' };

export interface Gunplay extends Feature {
  /** Call before the player moves: they face where they look. */
  before(dt: number): void;
  /** Where the camera is with a gun in hand, or null. */
  view(): CameraTargetOverride | null;
  /** For tests. */
  readonly aim: Aim;
  readonly round: RangeRound;
  readonly trigger: Trigger;
  readonly out: boolean;
  take(out: boolean): void;
  hold(down: boolean): void;
  sights(on: boolean): void;
  toRange(): void;
}

const _way: Point = { x: 0, y: 0, z: 0 };
const _look = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _muzzle = new THREE.Vector3();

export function mountGunplay(ctx: GameContext): Gunplay {
  const { player, world, camera, input, audio, renderer } = ctx;
  const canvas = renderer.domElement;
  const aim = new Aim();
  const trigger = new Trigger();
  const round = new RangeRound((x, z) => world.getWalkSurfaceY(x, z));
  const range = new ShootingRange(round, world);
  const shots = new ShotLook();
  const pistol = buildPistol();
  pistol.group.visible = false;
  void ctx
    .prepare(range.root)
    .catch(() => {})
    .then(() => ctx.scene.add(range.root));
  ctx.scene.add(shots.group);

  const armed: Armed = { heading: 0, pitch: 0, lowered: 1, kick: 0, pace: 1, sprints: true };
  /** Somebody who changes into another person gets the pistol in that hand too. */
  let holder: RiggedHumanActor | null = null;
  let out = false;
  let held = false;
  let zoomed = false;
  /** 0 past the shoulder, 1 through the sights. */
  let zoom = 0;
  let up = 0;
  let back = VIEW.back;
  /** What was used last, a thumb or a mouse. That decides how much help there is. */
  let by: 'touch' | 'mouse' = ctx.touch ? 'touch' : 'mouse';
  let lookedAt = 0;
  let clock = 0;
  let checked = 0;
  let clicks: number[] = [];
  let best = readBest(BEST);
  let news = false;
  /** Seconds since the last frame. */
  let step = 0;
  let trip = new URLSearchParams(window.location.search).get('aim') !== 'here';

  const pill = h('button', { class: 'hud-pill', title: 'Take the pistol out (1)', on: { click: () => (pill.blur(), take(!out)) } }, 'Pistol');
  ctx.hud.add('side', 60, pill);

  const hud = new GunHud(PISTOL.rounds, input, {
    look: (dx, dy) => {
      by = 'touch';
      lookedAt = clock;
      aim.look(dx, dy, 'touch');
    },
    trigger: (down) => {
      by = 'touch';
      hold(down);
    },
    aim: () => (zoomed = !zoomed),
    reload: () => reload(),
    away: () => take(false),
  });

  /** Why the pistol stays where it is, in words, or null. */
  const whyNot = (): string | null => {
    if (ctx.focus().on !== 'foot' || !player.active) return 'Get out of the car first.';
    if (player.activeCourt || ctx.tennis.activeCourt) return NO_GUNS.court;
    const place = gunFree(player.x, player.z);
    return place && NO_GUNS[place];
  };

  function take(on: boolean): void {
    if (on === out) return;
    if (on) {
      const why = whyNot();
      if (why) return ctx.toast(why, 2);
      aim.face(player.heading, -0.03);
      back = VIEW.back;
      up = STAYS_UP;
      [armed.heading, armed.lowered, armed.kick] = [player.heading, 1, 0];
      player.arm(armed);
      audio.playGunClick(true);
    } else {
      player.arm(null);
      held = zoomed = false;
      zoom = 0;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      // The camera behind the player looks along the body
      player.heading = aim.yaw;
    }
    out = on;
    pistol.group.visible = on;
    pill.classList.toggle('on', on);
    hud.setOn(on);
  }

  function hold(down: boolean): void {
    if (down && out && !held) trigger.press();
    held = down && out;
    if (down) up = STAYS_UP;
  }

  function reload(): void {
    if (!out || !trigger.reload()) return;
    clicks = [0.08, 0.72, 1.18];
  }

  function toRange(): void {
    const start = onRange(0, 0);
    ctx.jumpTo({ ...onRange(RANGE_CAR.ahead, RANGE_CAR.right), heading: RANGE.heading });
    ctx.setOnFoot(true);
    player.placeAt(start.x, world.getWalkSurfaceY(start.x, start.z), start.z, RANGE.heading);
    round.again();
    ctx.toast(ctx.touch ? 'Tap Pistol, then drag with your right thumb to look.' : 'Press 1 for the pistol, then click to aim.', 5);
  }

  // The mouse

  const locked = (): boolean => document.pointerLockElement === canvas;
  const map = document.getElementById('gps-panel')!;
  /** The phone, the map or a full page is open, and the mouse is for that. */
  const elsewhere = (): boolean => input.held || ctx.phone.isOpen || !map.classList.contains('hidden');
  /** Where a browser does not lend its mouse to the game, looking around takes a button held down. */
  let refused = false;
  let dragging = false;
  const press = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' || input.held || !player.active) return;
    by = 'mouse';
    if (e.button === 2 && !out) take(true);
    if (!out) return;
    dragging = true;
    if (!locked() && !refused) {
      // This click only starts the aiming
      try {
        void Promise.resolve(canvas.requestPointerLock()).catch(() => (refused = true));
      } catch {
        refused = true;
      }
      if (e.button === 0) return;
    }
    if (e.button === 0) hold(true);
    if (e.button === 2) zoomed = true;
  };
  for (const el of [canvas, hud.look] as HTMLElement[]) {
    el.addEventListener('pointerdown', press);
    el.addEventListener('contextmenu', (e) => player.active && e.preventDefault());
  }
  document.addEventListener('pointerlockerror', () => (refused = true));
  document.addEventListener('pointerlockchange', () => {
    if (!locked()) held = zoomed = false;
  });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse' || by !== 'mouse') return;
    if (e.button === 0) hold(false);
    if (e.button === 2) zoomed = false;
    dragging = e.buttons !== 0;
  });
  window.addEventListener('mousemove', (e) => {
    if (!out || !(locked() || (refused && dragging))) return;
    lookedAt = clock;
    aim.look(e.movementX, e.movementY, 'mouse');
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat || isShortcut(e) || isTyping(e) || input.held) return;
    if (e.code === DRAW_KEY && player.active) take(!out);
    else if (e.code === 'KeyR' && out) reload();
  });
  window.addEventListener('blur', () => (held = zoomed = false));
  ctx.onJump(() => take(false));

  // Shooting

  /** Where the crosshair is: from the player on, so that nothing between them and the camera is in the way. */
  function crosshair(): { yaw: number; pitch: number } {
    camera.getWorldDirection(_look);
    _from.copy(camera.position).addScaledVector(_look, back);
    return { yaw: Math.atan2(_look.x, -_look.z), pitch: Math.asin(THREE.MathUtils.clamp(_look.y, -1, 1)) };
  }

  /** What is there along a way: how far, and what it is. */
  function meets(from: Point, way: Point, grow: number): { far: number; landing: Landing; struck: ReturnType<RangeRound['strikes']> } {
    const wall = world.collider.reach(from.x, from.y, from.z, way, PISTOL.reach);
    const ground = toGround(from, way, wall, getTerrainHeight);
    const struck = round.strikes(from, way, ground, grow);
    if (struck) return { far: struck.far, landing: struck.part === 'plate' ? 'steel' : 'board', struck };
    return { far: ground, landing: ground >= PISTOL.reach ? null : ground < wall ? 'ground' : 'wall', struck };
  }

  function shoot(): void {
    const { yaw, pitch } = crosshair();
    aim.shot(_way, yaw, pitch);
    let { far, landing, struck } = meets(_from, _way, HELP[by].grow);
    _to.set(_from.x + _way.x * far, _from.y + _way.y * far, _from.z + _way.z * far);
    pistol.group.updateWorldMatrix(true, true);
    pistol.muzzle.getWorldPosition(_muzzle);
    // The eye may see past a corner that the gun is behind
    const gap = _muzzle.distanceTo(_to);
    if (gap > 0.5) {
      _look.subVectors(_to, _muzzle).divideScalar(gap);
      const free = world.collider.reach(_muzzle.x, _muzzle.y, _muzzle.z, _look, gap);
      if (free < gap - 0.4) {
        _to.copy(_muzzle).addScaledVector(_look, free);
        [far, landing, struck] = [free, 'wall', null];
      }
    }
    round.shot();
    shots.shot(_muzzle, _to, landing);
    audio.playShot();
    aim.kick();
    armed.kick = 1;
    up = STAYS_UP;
    if (by === 'touch') navigator.vibrate?.(12);
    ctx.npcs.reactToHorn(player.x, player.z);
    if (!struck) return;
    const down = round.hit(struck);
    hud.hit(down);
    audio.playTarget(struck.part === 'plate', far / 340);
    if (round.state === 'over') finish();
  }

  function finish(): void {
    news = best === 0 || round.seconds < best;
    if (news) saveChoice(BEST, (best = round.seconds).toFixed(2));
    audio.playWin();
  }

  // What the screen says

  const seconds = (s: number): string => `${s.toFixed(1)} s`;
  function roundView(): GunView['round'] {
    if (Math.hypot(player.x - RANGE.x, player.z - RANGE.z) > NEAR_RANGE) return null;
    const all = round.targets.length;
    if (round.state === 'over') {
      const hits = `${Math.round(round.accuracy * 100)}% hit`;
      return { big: seconds(round.seconds), small: news ? `New best, ${hits}` : `${hits}, best ${seconds(best)}`, best: news };
    }
    if (round.state === 'on') return { big: `${all - round.left} of ${all}`, small: seconds(round.seconds), best: false };
    return { big: `${all} targets`, small: best ? `Best ${seconds(best)}` : 'Shoot to start', best: false };
  }

  function show(): void {
    const { yaw, pitch } = crosshair();
    wayOf(yaw, pitch, _way);
    const perAngle = window.innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    hud.show({
      gap: aim.stray * perAngle,
      crosshair: armed.lowered < 0.5,
      onTarget: armed.lowered < 0.5 && meets(_from, _way, HELP[by].grow).struck !== null,
      zoomed,
      rounds: trigger.rounds,
      loaded: trigger.loading > 0 ? 1 - trigger.loading / PISTOL.reload : null,
      round: roundView(),
      words: by === 'mouse' && !locked() && !refused && !elsewhere() ? [{ key: 'Click' }, ' to aim'] : null,
    });
  }

  return {
    aim,
    round,
    trigger,
    take,
    hold,
    toRange,
    sights: (on) => (zoomed = on),
    get out() {
      return out;
    },

    before(dt) {
      clock += dt;
      step = dt;
      if (!out) return;
      if ((checked -= dt) <= 0) {
        checked = 0.4;
        const why = whyNot();
        if (why) {
          take(false);
          if (player.active) ctx.toast(why, 2);
          return;
        }
      }
      if (elsewhere()) {
        held = zoomed = false;
        if (locked()) document.exitPointerLock();
      }
      const { drive } = input;
      const walks = Boolean(input.stick) || drive.forward || drive.backward || drive.left || drive.right;
      const runs = drive.boost && drive.forward && !held && !zoomed;
      up = held || zoomed ? STAYS_UP : Math.max(0, up - dt);
      zoom += ((zoomed ? 1 : 0) - zoom) * (1 - Math.exp(-13 * dt));
      const lift = trigger.loading > 0 ? 0.75 : up > 0 && !runs ? 0 : 1;
      armed.lowered += (lift - armed.lowered) * (1 - Math.exp(-(lift < armed.lowered ? 20 : 9) * dt));
      armed.kick *= Math.exp(-16 * dt);
      armed.pace = 1 + (SIGHTS_PACE - 1) * zoom;
      armed.sprints = runs;
      const eye = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
      aim.update(dt, {
        eye,
        marks: round.standing(),
        help: HELP[by],
        zoomed,
        moving: Math.min(1, player.speed / 4.9),
        busy: walks || held || clock - lookedAt < 0.15,
        shooting: held,
      });
      armed.heading = aim.yaw;
      armed.pitch = aim.lookPitch;
    },

    view() {
      if (!out || !player.active) return null;
      const mix = (a: number, b: number): number => a + (b - a) * zoom;
      const upright = camera.aspect < 1;
      const tall = player.humanActor.height / 1.8;
      const [yaw, pitch] = [aim.lookYaw, aim.lookPitch];
      const aside = mix(VIEW.aside, SIGHTS.aside) * (upright ? UPRIGHT.aside : 1);
      // Not through a wall right beside the player either
      const { collider } = world;
      const [headY, sideX, sideZ] = [player.y + player.jump + mix(VIEW.up, SIGHTS.up) * tall, Math.cos(yaw), Math.sin(yaw)];
      const beside = Math.max(0, Math.min(aside, collider.reach(player.x, headY, player.z, { x: sideX, y: 0, z: sideZ }, aside + OFF_WALL) - OFF_WALL));
      const [px, pz] = [player.x + sideX * beside, player.z + sideZ * beside];
      wayOf(yaw, pitch, _way);
      const wanted = mix(VIEW.back, SIGHTS.back) * (upright ? UPRIGHT.back : 1);
      const free = collider.reach(px, headY, pz, { x: -_way.x, y: -_way.y, z: -_way.z }, wanted + OFF_WALL) - OFF_WALL;
      // At once in front of a wall, and slowly back again
      back = Math.min(Math.max(0.25, free), back + (wanted - back) * (1 - Math.exp(-9 * step)));
      const camX = px - _way.x * back;
      const camZ = pz - _way.z * back;
      const camY = Math.max(headY - _way.y * back, getTerrainHeight(camX, camZ) + 0.25);
      return { camX, camY, camZ, lookX: camX + _way.x * 20, lookY: camY + _way.y * 20, lookZ: camZ + _way.z * 20, fov: mix(VIEW.fov, SIGHTS.fov), steady: true };
    },

    update(dt) {
      const onFoot = ctx.focus().on === 'foot' && player.active;
      pill.classList.toggle('hidden', !onFoot || out);
      if (trip && ctx.hud.visible && ctx.profile.me.intro === 'done' && ctx.whyStay() === null) {
        trip = false;
        toRange();
      }
      if (out && !onFoot) take(false);
      if (holder !== player.humanActor) {
        holder = player.humanActor;
        holder.holdSidearm(pistol.group);
      }
      round.update(dt);
      const { x, z } = ctx.focus();
      range.update(x, z);
      shots.update(dt);
      if (!out) return;
      const loading = trigger.loading > 0;
      if (trigger.update(dt, held, armed.lowered < 0.2 && !elsewhere())) shoot();
      if (!loading && trigger.loading > 0 && clicks.length === 0) clicks = [0.08, 0.72, 1.18];
      if (trigger.loading > 0) {
        while (clicks.length && PISTOL.reload - trigger.loading >= clicks[0]) {
          audio.playGunClick(true);
          clicks.shift();
        }
      } else clicks = [];
      show();
    },
  };
}
