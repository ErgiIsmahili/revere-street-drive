import * as THREE from 'three';
import { gunFree } from '../data/gunFree';
import { gunInfo, keyOf, pressed, type GunId, type GunInfo } from '../data/guns';
import { RANGE, RANGE_CAR, onRange } from '../data/range';
import { getTerrainHeight } from '../data/elevation';
import { Aim, HELP, Trigger, toGround, wayOf, type Point } from './aim';
import { mountArmory, type Armory } from './armory';
import type { CameraTargetOverride } from './cameraRig';
import type { Feature, GameContext } from './context';
import { dollars, h } from './dom';
import { GunHud, type GunView } from './gunHud';
import { GunModel } from './gunModel';
import { LOADING_CLICKS, WORKING_CLICKS } from './gunMoves';
import type { RiggedHumanActor } from './humanCharacter';
import { isShortcut, isTyping } from './inputManager';
import { angleTo } from './smooth';
import type { Armed } from './playerOnFoot';
import { RangeRound, type Struck } from './rangeRound';
import { readBest, saveChoice } from './savedChoice';
import { ShootingRange } from './shootingRange';
import { ShotLook, type Landing } from './shotLook';

/**
 * Guns: taking one out, changing to another, looking over the shoulder, aiming and shooting, and the range at Suffolk Downs to try them
 * on. The first steps toward crew shootouts, and not for everybody yet: the test command /guns turns them on (testPage.ts). Nobody
 * can be hit. What there is and how each one handles is in src/data/guns.ts, where they come from in armory.ts, how aiming works in
 * aim.ts, what they look like in gunModel.ts, and how the targets work in rangeRound.ts.
 */

/** The best time at the range with each gun. That of the pistol was there first. */
const bestKey = (gun: GunId): string => (gun === 'pistol' ? 'revere_range_best' : `revere_range_best_${gun}`);
/** Turning the wheel by less than this is an accident, and one turn changes guns once in this time (s). */
const WHEEL = { least: 8, every: 0.22 };
/**
 * How far back the camera is (m), and how wide it sees: on the move, while shooting, and while aiming. It always stays the same way
 * past the right shoulder, so the crosshair keeps pointing at the same thing when the camera comes closer.
 */
const VIEW = { up: 1.7, aside: 0.55, free: { back: 3.3, fov: 58 }, shooting: { back: 2.35, fov: 55 }, aiming: { back: 1.55, fov: 40 } };
/** An upright phone sees little to the sides. Any closer, and the player would be off the screen. */
const UPRIGHT: typeof VIEW = { up: 1.7, aside: 0.4, free: { back: 3.7, fov: 58 }, shooting: { back: 2.75, fov: 55 }, aiming: { back: 2.25, fov: 43 } };
/** The eye is at the scope from this much of the way there on. */
const AT_SCOPE = 0.86;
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
/** Shots further to a side than this are not meant for the round (radians). */
const AT_ROUND = 0.75;
const NO_GUNS = { court: 'No guns at the courts.', playground: 'No guns at the playground.', school: 'No guns near a school.' };

export interface Gunplay extends Feature {
  /** Call before the player moves: they face where they look. */
  before(dt: number): void;
  /** Where the camera is with a gun in hand, or null. */
  view(): CameraTargetOverride | null;
  readonly armory: Armory;
  /** For tests. */
  readonly model: GunModel;
  readonly aim: Aim;
  readonly round: RangeRound;
  readonly trigger: Trigger;
  readonly out: boolean;
  /** Nobody has to load, for whoever tries things out. */
  endless: boolean;
  /** Takes the gun out that they had last, or puts it away. */
  take(out: boolean): void;
  /** Takes out another one of theirs. */
  change(gun: GunId): void;
  hold(down: boolean): void;
  sights(on: boolean): void;
  toRange(tells?: boolean): void;
}

const _way: Point = { x: 0, y: 0, z: 0 };
const _look = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _muzzle = new THREE.Vector3();

export function mountGunplay(ctx: GameContext): Gunplay {
  const { player, world, camera, input, audio, renderer, profile } = ctx;
  const canvas = renderer.domElement;
  const aim = new Aim();
  const round = new RangeRound((x, z) => world.getWalkSurfaceY(x, z));
  const range = new ShootingRange(round, world);
  const shots = new ShotLook();
  /** What is in the right hand, whichever it is. */
  const inHand = new THREE.Group();
  // Into the palm of a closed right hand
  inHand.position.set(-0.004, 0.083, 0.036);
  inHand.visible = false;
  /** What is left in a gun stays in it. */
  const triggers = new Map<GunId, Trigger>();
  const triggerOf = (of: GunInfo): Trigger => {
    if (!triggers.has(of.id)) triggers.set(of.id, new Trigger(of));
    return triggers.get(of.id)!;
  };
  let gun: GunInfo = gunInfo(profile.me.gun ?? 'pistol')!;
  let trigger = triggerOf(gun);
  let model = new GunModel(gun.id);
  inHand.add(model.group);
  void ctx
    .prepare(range.root)
    .catch(() => {})
    .then(() => ctx.scene.add(range.root));
  ctx.scene.add(shots.group);

  const armed: Armed = { heading: 0, aims: false, pitch: 0, lowered: 1, kick: 0, loading: null, pace: 1, sprints: true, hold: model.hold };
  /** Somebody who changes into another person gets the gun in that hand too. */
  let holder: RiggedHumanActor | null = null;
  let out = false;
  let held = false;
  let endless = false;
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
  /** Seconds since the last shot, and what still clicks of it: a pump, or a bolt. */
  let since = 9;
  let works: number[] = [];
  let clicks: number[] = [];
  let wheeled = 0;
  let best = readBest(bestKey(gun.id));
  let news = false;
  /** Seconds since the last frame. */
  let step = 0;

  // Without a gun it is the way to one
  const pill = h('button', { class: 'hud-pill', on: { click: () => (pill.blur(), profile.me.gun ? take(!out) : armory.open()) } });
  ctx.hud.add('side', 60, pill);
  const label = (): void => {
    const { name } = profile.me.gun ? gun : { name: 'Armory' };
    pill.textContent = name;
    pill.title = profile.me.gun ? `Take it out (${keyOf(gun)})` : 'Get a gun';
  };

  const hud = new GunHud(input, {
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
    pick: (id) => change(id),
    away: () => take(false),
  });

  /** Why guns stay where they are, in words, or null. */
  const whyNot = (): string | null => {
    if (ctx.focus().on !== 'foot' || !player.active) return 'Get out of the car first.';
    if (player.activeCourt || ctx.tennis.activeCourt) return NO_GUNS.court;
    const place = gunFree(player.x, player.z);
    return place && NO_GUNS[place];
  };

  function take(on: boolean): void {
    if (on === out) return;
    if (on) {
      const why = whyNot() ?? (profile.me.gun ? null : 'You don’t have a gun. The Armory is on your phone.');
      if (why) return ctx.toast(why, 2);
      aim.face(player.heading, -0.03);
      back = VIEW.free.back;
      up = raise = 0;
      Object.assign(armed, { heading: player.heading, aims: false, lowered: 1, kick: 0, loading: null });
      player.arm(armed);
      audio.playGunClick(true);
      bring();
    } else {
      player.arm(null);
      trigger.rest();
      held = zoomed = false;
      zoom = 0;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    }
    out = on;
    inHand.visible = on;
    pill.classList.toggle('on', on);
    hud.setOn(on);
  }

  /** Gets what it looks like, the first time. Until then the hand is empty, which takes a moment and keeps nobody from shooting. */
  function bring(): void {
    const mine = model;
    void mine.load().then((there) => {
      // One that was put away in the meantime is not missed
      if (!there && mine === model && out) ctx.toast(`The ${gun.name} did not load. Check your connection.`, 3);
    });
  }

  /** Puts one of theirs in the hand, which may be out or not. */
  function swap(to: GunInfo): void {
    if (to === gun) return;
    trigger.rest();
    const before = model;
    gun = to;
    trigger = triggerOf(gun);
    model = new GunModel(gun.id);
    inHand.add(model.group);
    aim.gun = gun;
    armed.hold = model.hold;
    [clicks, works, since] = [[], [], 9];
    best = readBest(bestKey(gun.id));
    hud.setGun(gun);
    label();
    if (round.state !== 'ready') round.again();
    if (out) bring();
    // After the new one has asked for its file, which may be the same one
    before.dispose();
    if (!out) return;
    // Comes up again
    held = zoomed = false;
    Object.assign(armed, { lowered: 1, kick: 0, loading: null });
    audio.playGunClick(true);
  }

  function change(id: GunId): void {
    const to = gunInfo(id)!;
    if (!profile.has(id)) return ctx.toast(`The ${to.name} is ${dollars(to.price)} at the Armory, on your phone.`, 3);
    if (out && to === gun) return take(false);
    profile.change({ gun: id });
    if (!out) take(true);
  }

  /** The one after (1) or before (-1), around in a circle. */
  function next(by: number): void {
    const { guns } = profile.me;
    if (guns.length > 1) change(guns[(guns.indexOf(gun.id) + by + guns.length) % guns.length]);
  }

  /** A key from 1 to 5. */
  function key(number: number): void {
    if (!out && profile.has(gun.id) && keyOf(gun) === number) return take(true);
    const to = pressed(number, profile.me.guns, gun.id);
    if (to) change(to.id);
    else take(!out);
  }

  profile.on(({ changed }) => {
    if (!changed.has('gun') && !changed.has('guns')) return;
    if (profile.me.gun) swap(gunInfo(profile.me.gun)!);
    else take(false);
    hud.setGuns(profile.me.guns);
    label();
  });
  aim.gun = gun;
  hud.setGun(gun);
  hud.setGuns(profile.me.guns);
  label();

  const armory = mountArmory(ctx, {
    whyNot,
    take,
    toRange: () => {
      toRange(false);
      take(true);
    },
    how: (of) => (ctx.touch ? `On foot, the ${of.name} button takes it out.` : `On foot, ${keyOf(of)} takes it out.`),
  });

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
    if (out) trigger.reload();
  }

  /** `tells` how to take the gun out there. */
  function toRange(tells = true): void {
    const start = onRange(0, 0);
    ctx.jumpTo({ ...onRange(RANGE_CAR.ahead, RANGE_CAR.right), heading: RANGE.heading });
    ctx.setOnFoot(true);
    player.placeAt(start.x, world.getWalkSurfaceY(start.x, start.z), start.z, RANGE.heading);
    round.again();
    if (!tells) return;
    if (!profile.me.gun) ctx.toast('First you need a gun. The Armory is on your phone.', 5);
    else ctx.toast(ctx.touch ? `Tap ${gun.name}, then drag with your right thumb to look.` : `Press ${keyOf(gun)} for the ${gun.name}, then click to aim.`, 5);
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
  window.addEventListener(
    'wheel',
    (e) => {
      if (!out || !locked() || Math.abs(e.deltaY) < WHEEL.least || clock - wheeled < WHEEL.every) return;
      wheeled = clock;
      next(Math.sign(e.deltaY));
    },
    { passive: true }
  );
  window.addEventListener('keydown', (e) => {
    if (e.repeat || isShortcut(e) || isTyping(e) || input.held) return;
    const digit = /^Digit([1-5])$/.exec(e.code);
    if (digit && player.active) key(Number(digit[1]));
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
  function meets(from: Point, way: Point, grow: number): { far: number; landing: Landing; struck: Struck | null } {
    const wall = world.collider.reach(from.x, from.y, from.z, way, gun.reach);
    const ground = toGround(from, way, wall, getTerrainHeight);
    const struck = round.strikes(from, way, ground, grow);
    if (struck) return { far: struck.far, landing: struck.part === 'plate' ? 'steel' : 'board', struck };
    return { far: ground, landing: ground >= gun.reach ? null : ground < wall ? 'ground' : 'wall', struck };
  }

  function shoot(): void {
    const { yaw, pitch } = crosshair();
    inHand.updateWorldMatrix(true, true);
    model.muzzle.getWorldPosition(_muzzle);
    if (gun.flash) shots.fire(_muzzle, gun.flash);
    const struck: Struck[] = [];
    for (let i = 0; i < gun.pellets; i++) {
      aim.shot(_way, yaw, pitch);
      const bullet = fly();
      if (bullet) struck.push(bullet);
    }
    const { x, z } = player;
    const off = Math.abs(angleTo(RANGE.heading, aim.yaw)) > AT_ROUND;
    round.shot(struck.length ? struck.every((s) => s.target.far) : round.state === 'ready' && (off || Math.hypot(x - RANGE.x, z - RANGE.z) > NEAR_RANGE));
    audio.playShot(gun.id);
    aim.kick();
    armed.kick = 1;
    since = 0;
    up = STAYS_UP;
    // What is worked by hand throws out the case with that, and everything else does by itself
    if (gun.works) works = [...WORKING_CLICKS[gun.works]];
    else shots.eject(model.port.getWorldPosition(_look), aim.yaw, player.y);
    if (by === 'touch') navigator.vibrate?.(gun.pellets > 1 ? 28 : 12);
    if (!gun.quiet) ctx.npcs.reactToHorn(x, z);
    if (struck.length === 0) return;
    hud.hit(round.hit(struck, gun) > 0);
    const [first] = struck;
    audio.playTarget(first.part === 'plate', first.far / 340);
    if (round.state === 'over') finish();
  }

  /** Looking through the scope, and not at the gun from outside. */
  const scoped = (): boolean => gun.scope === true && zoom > AT_SCOPE;

  /** One bullet, along `_way`. */
  function fly(): Struck | null {
    let { far, landing, struck } = meets(_from, _way, HELP[by].grow * aim.narrow);
    _to.set(_from.x + _way.x * far, _from.y + _way.y * far, _from.z + _way.z * far);
    // The eye may see past a corner that the gun is behind
    const gap = _muzzle.distanceTo(_to);
    if (gap > 0.5) {
      _look.subVectors(_to, _muzzle).divideScalar(gap);
      const free = world.collider.reach(_muzzle.x, _muzzle.y, _muzzle.z, _look, gap);
      if (free < gap - 0.4) {
        _to.copy(_muzzle).addScaledVector(_look, free);
        [landing, struck] = ['wall', null];
      }
    }
    shots.bullet(_muzzle, _to, landing);
    return struck;
  }

  function click(left: number[]): void {
    left.shift();
    audio.playGunClick(true);
  }

  function finish(): void {
    news = best === 0 || round.seconds < best;
    if (news) saveChoice(bestKey(gun.id), (best = round.seconds).toFixed(2));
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
      onTarget: meets(_from, _way, HELP[by].grow * aim.narrow).struck !== null,
      zoomed,
      scoped: scoped(),
      rounds: trigger.rounds,
      loaded: trigger.loaded,
      round: roundView(),
      words: by === 'mouse' && !locked() && !refused && !elsewhere() ? [{ key: 'Click' }, ' to aim'] : null,
    });
  }

  return {
    aim,
    round,
    armory,
    get model() {
      return model;
    },
    get trigger() {
      return trigger;
    },
    take,
    change,
    hold,
    toRange,
    sights,
    get out() {
      return out;
    },
    get endless() {
      return endless;
    },
    set endless(on) {
      endless = on;
      trigger.fill();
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
      armed.lowered = toward(armed.lowered, armed.aims ? 0 : 1, armed.aims ? gun.raises : 9);
      armed.kick *= Math.exp(-15 * dt);
      armed.loading = trigger.loaded;
      armed.pace = armed.aims ? (PACE.shooting + (PACE.aiming - PACE.shooting) * zoom) * gun.pace : 1;
      armed.sprints = !armed.aims;
      model.move(armed.kick, (since += dt), armed.loading);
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
        // A gun that looks closer has the camera further back, so that the player stays where they are on the screen, and a scope has it at their eye
        const closer = of === 'fov' ? gun.zoom : gun.scope ? 0 : 1 / gun.zoom;
        return past + (from.aiming[of] * closer - past) * zoom;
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
      armory.update(dt);
      const onFoot = ctx.focus().on === 'foot' && player.active;
      pill.classList.toggle('hidden', !onFoot || out);
      if (out && !onFoot) take(false);
      if (holder !== player.humanActor) {
        holder = player.humanActor;
        holder.holdSidearm(inHand);
      }
      round.update(dt);
      const { x, z } = ctx.focus();
      range.update(x, z);
      shots.update(dt);
      if (!out) return;
      const faces = Math.abs(Math.atan2(Math.sin(player.heading - aim.yaw), Math.cos(player.heading - aim.yaw))) < FACING;
      if (trigger.update(dt, held, armed.lowered < 0.2 && faces && !elsewhere())) shoot();
      if (endless) trigger.fill();
      const { loaded } = trigger;
      if (loaded === null) clicks = [];
      else if (clicks.length === 0 && loaded < 0.05) clicks = [...LOADING_CLICKS[model.hold?.shells ? 'shells' : 'magazine']];
      while (clicks.length && loaded! >= clicks[0]) click(clicks);
      while (works.length && since >= works[0]) {
        if (works.length === WORKING_CLICKS[gun.works!].length) shots.eject(model.port.getWorldPosition(_look), aim.yaw, player.y);
        click(works);
      }
      show();
    },
  };
}
