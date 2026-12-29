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
/**
 * How far back the camera is (m), and how wide it sees: on the move, while shooting, and while aiming. It always stays the same way
 * past the right shoulder, so the crosshair keeps pointing at the same thing when the camera comes closer.
 */
const VIEW = { up: 1.7, aside: 0.55, free: { back: 3.3, fov: 58 }, shooting: { back: 2.35, fov: 55 }, aiming: { back: 1.55, fov: 40 } };
/** An upright phone sees little to the sides. Any closer, and the player would be off the screen. */
const UPRIGHT: typeof VIEW = { up: 1.7, aside: 0.4, free: { back: 3.7, fov: 58 }, shooting: { back: 2.75, fov: 55 }, aiming: { back: 2.25, fov: 43 } };
/** The camera stays this far from walls (m). */
const OFF_WALL = 0.28;
/** After a shot the gun stays up this long (s) on the move, and this much longer while standing. */
const STAYS_UP = 1.6;
const STANDING = 3;
/** Walking while the gun is up, against running freely: slower, and slower still while aiming. */
const PACE = { shooting: 0.68, aiming: 0.46 };
/** The body has to face about where the shot goes (radians). */
const FACING = 0.6;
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

  const armed: Armed = { heading: 0, aims: false, pitch: 0, lowered: 1, kick: 0, loading: null, pace: 1, sprints: true };
  /** Somebody who changes into another person gets the pistol in that hand too. */
  let holder: RiggedHumanActor | null = null;
  let out = false;
  let held = false;
  let zoomed = false;
  /** 0 past the shoulder, 1 while aiming. */
  let zoom = 0;
  /** 0 on the move, 1 while the gun is up. */
  let raise = 0;
  let up = 0;
  let back = VIEW.free.back;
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
    aim: () => sights(!zoomed),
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
      back = VIEW.free.back;
      up = raise = 0;
      Object.assign(armed, { heading: player.heading, aims: false, lowered: 1, kick: 0, loading: null });
      player.arm(armed);
      audio.playGunClick(true);
    } else {
      player.arm(null);
      held = zoomed = false;
      zoom = 0;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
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

  function sights(on: boolean): void {
    if (on === zoomed || (on && !out)) return;
    zoomed = on;
    if (on) aim.snap(camera.position, round.standing(), HELP[by]);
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
    if (e.button === 2) sights(true);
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
    shots.eject(_look.setFromMatrixPosition(pistol.slide.matrixWorld), aim.yaw, player.y);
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
      onTarget: meets(_from, _way, HELP[by].grow).struck !== null,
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
    sights,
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
      up = held || zoomed ? STAYS_UP : Math.max(0, up - (walks ? dt : (dt * STAYS_UP) / (STAYS_UP + STANDING)));
      if (drive.boost && walks && !held && !zoomed) up = 0;
      armed.aims = up > 0;
      const toward = (now: number, to: number, rate: number): number => now + (to - now) * (1 - Math.exp(-rate * dt));
      zoom = toward(zoom, zoomed ? 1 : 0, 14);
      raise = toward(raise, armed.aims ? 1 : 0, armed.aims ? 14 : 6);
      armed.lowered = toward(armed.lowered, armed.aims ? 0 : 1, armed.aims ? 24 : 9);
      armed.kick *= Math.exp(-15 * dt);
      armed.loading = trigger.loading > 0 ? 1 - trigger.loading / PISTOL.reload : null;
      armed.pace = armed.aims ? PACE.shooting + (PACE.aiming - PACE.shooting) * zoom : 1;
      armed.sprints = !armed.aims;
      // The slide goes back and forth faster than the arms
      pistol.slide.position.y = -0.042 * Math.min(1, armed.kick * 1.4) * (armed.kick > 0.3 ? 1 : armed.kick / 0.3);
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
      const from = camera.aspect < 1 ? UPRIGHT : VIEW;
      const mix = (of: 'back' | 'fov'): number => {
        const past = from.free[of] + (from.shooting[of] - from.free[of]) * raise;
        return past + (from.aiming[of] - past) * zoom;
      };
      const tall = player.humanActor.height / 1.8;
      const [yaw, pitch] = [aim.lookYaw, aim.lookPitch];
      const { aside } = from;
      // Not through a wall right beside the player either
      const { collider } = world;
      const [headY, sideX, sideZ] = [player.y + player.jump + from.up * tall, Math.cos(yaw), Math.sin(yaw)];
      const beside = Math.max(0, Math.min(aside, collider.reach(player.x, headY, player.z, { x: sideX, y: 0, z: sideZ }, aside + OFF_WALL) - OFF_WALL));
      const [px, pz] = [player.x + sideX * beside, player.z + sideZ * beside];
      wayOf(yaw, pitch, _way);
      const wanted = mix('back');
      const free = collider.reach(px, headY, pz, { x: -_way.x, y: -_way.y, z: -_way.z }, wanted + OFF_WALL) - OFF_WALL;
      // At once in front of a wall, and slowly back again
      back = Math.min(Math.max(0.25, free), back + (wanted - back) * (1 - Math.exp(-16 * step)));
      const camX = px - _way.x * back;
      const camZ = pz - _way.z * back;
      const camY = Math.max(headY - _way.y * back, getTerrainHeight(camX, camZ) + 0.25);
      return { camX, camY, camZ, lookX: camX + _way.x * 20, lookY: camY + _way.y * 20, lookZ: camZ + _way.z * 20, fov: mix('fov'), steady: true };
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
      const faces = Math.abs(Math.atan2(Math.sin(player.heading - aim.yaw), Math.cos(player.heading - aim.yaw))) < FACING;
      if (trigger.update(dt, held, armed.lowered < 0.2 && faces && !elsewhere())) shoot();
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
