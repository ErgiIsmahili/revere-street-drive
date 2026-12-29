/**
 * What verify-hoops.mjs plays basketball with, in Node and without a browser: the game's own engine on a court, lines
 * between two phones, and somebody at the controls who sees things a moment late and does not always hit the green.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-hoops-'));
const out = join(tmp, 'hoops.mjs');
buildSync({
  stdin: {
    contents: `
      export * from './src/data/kings';
      export * from './src/game/celebrations';
      export * from './src/game/dunkRun';
      export * from './src/game/halfCourt';
      export * from './src/game/hoopsFlight';
      export * from './src/game/hoopsMatch';
      export * from './src/game/rebound';
      export { HeldButtons } from './src/game/heldButtons';
      export { pressesOf } from './src/game/joystick';
      export { botSkill } from './src/game/hoopsBot';
      export { PlayerOnFoot, readPass } from './src/game/playerOnFoot';
      export { CourtCast, CourtTeller } from './src/game/courtCast';
      export { Crew, setupOf } from './src/game/crew';
      export { Friend } from './src/net/friend';
      export { MotionMeter, still } from './src/net/motion';
      export { PosePace } from './src/net/pace';
      export { packPose, unpackPose } from './src/net/wire';
      export { Scene, Vector3 } from 'three';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
// The ball is painted on a canvas, and people look at the address of the page
const nothing = () => {};
const paint = new Proxy({}, { get: () => nothing, set: () => true });
globalThis.document ??= { createElement: () => ({ getContext: () => paint, style: {} }), createElementNS: () => ({ style: {} }) };
globalThis.window ??= Object.assign(new EventTarget(), { location: { search: '' } });
export const G = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

/** The same numbers every time. */
export function dice(seed) {
  let s = Math.imul(seed, 0x9e3779b1) | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One way of a line between two phones: in order and once, but late by a changing amount, and dead while it is down. */
export class Line {
  #way = [];
  #last = 0;

  constructor({ delay, jitter, lose = 0 }, r) {
    Object.assign(this, { delay, jitter, lose, r });
  }

  send(message, now) {
    if (this.r() < this.lose) return;
    this.#last = Math.max(this.#last, now + this.delay + this.r() ** 3 * this.jitter);
    this.#way.push({ at: this.#last, sent: now, text: JSON.stringify(message) });
  }

  /** What has arrived by now, with how old it is. Clocks are never quite the same on both ends. */
  take(now, down) {
    const here = [];
    while (!down && this.#way.length && this.#way[0].at <= now) {
      const { sent, text } = this.#way.shift();
      here.push({ message: JSON.parse(text), sent, age: Math.min(2, Math.max(0, now - sent + (this.r() - 0.5) * 0.05)) });
    }
    return here;
  }
}

/** Somewhere in Revere, at an angle, as parksAndCourts.ts would build it. */
export function court() {
  const [x, z, y, length, width, angle] = [40, -25, 2, 27.4, 15.3, 0.7];
  const [cosA, sinA] = [Math.cos(angle), Math.sin(angle)];
  const hoop = (end) => {
    const far = end * (length / 2 - 1.58);
    return { rimPos: new G.Vector3(x + far * cosA, y + 0.11 + 3.05, z + far * sinA), inwardX: -end * cosA, inwardZ: -end * sinA, swishTimer: 0 };
  };
  return { id: 'test', name: 'Test', x, y, z, length, width, cosA, sinA, hoops: [hoop(-1), hoop(1)] };
}

const audio = new Proxy({}, { get: () => nothing });
const empty = { resolveCircle: (x, z) => ({ hit: false, x, z }), touches: () => false };

/** The game's own player, standing on the court with a ball. */
export function playerOn(where) {
  const player = new G.PlayerOnFoot(new G.Scene(), [where], () => where.y + 0.11, audio, { person: 'hooper' });
  player.exitCar(where.x + 1, where.z + 1, 0, empty, where.y);
  return player;
}

const HANDS_OFF = { forward: false, backward: false, left: false, right: false, sprint: false, shoot: false, special: false, jumpBlock: false, pass: false, stick: null, lag: 0 };
export function frame(player, keys, dt) {
  player.update(dt, { ...HANDS_OFF, ...keys }, empty, 9999, 9999);
  player.placeBall(dt);
}

/**
 * `timing`: how far off the middle of the green they usually let go. `sees`: seconds until they notice something.
 * `boards`: how far off they usually are when they go up for a rebound (s). The rest: how often.
 */
export const PRACTICED = { timing: 0.036, sees: 0.22, guards: 0.96, blocks: 0.75, steals: 0.3, moves: 0.85, boxes: 0.85, boards: 0.09, patient: true };
export const NEW = { timing: 0.085, sees: 0.36, guards: 0.45, blocks: 0.35, steals: 0.12, moves: 0.25, boxes: 0.25, boards: 0.2, patient: false };

/** Somebody with a phone in their hands. They go by what is on the screen, and press the buttons there are. */
export class Somebody {
  #t = 0;
  #keys = { ...HANDS_OFF };
  /** What was on the screen in the last moments. */
  #seen = [];
  #plan = null;
  #letGoAt = 0;
  #moveAt = 0;
  #guards = false;
  #jumpAt = null;
  #dunkTry = null;
  #reachAt = null;
  #reached = -9;
  #sawOpening = false;
  /** With teammates: where they wait for the ball, and until when. */
  #waits = { out: 6.2, side: 5.2, until: 0 };
  /** What they mean to do about the shot that is in the air. */
  #board = null;

  constructor(player, kind, r) {
    Object.assign(this, { player, kind, r });
  }

  /** What they hold down in this frame. */
  keys(dt) {
    const { player: p, kind } = this;
    this.#t += dt;
    Object.assign(this.#keys, HANDS_OFF);
    const { game } = p;
    if (!game || game.still) {
      this.#plan = this.#jumpAt = null;
      return this.#keys;
    }
    const [out, side] = [p.half.out(p.x, p.z), p.half.side(p.x, p.z)];
    const here = { out, side, rim: Math.hypot(out, side), away: Math.hypot(p.rival.x - p.x, p.rival.z - p.z) };
    this.#seen.push({
      t: this.#t,
      covered: p.contestPct,
      rising: p.ballState === 'theirs' && p.rival.rising,
      shaken: p.rival.stunned > 0,
      dunk: p.canDunk(p.activeCourt.hoops[0], here.rim),
    });
    while (this.#seen.length > 1 && this.#seen[1].t <= this.#t - kind.sees) this.#seen.shift();
    if (p.ballState !== 'mine') this.#plan = null;
    if (game.phase !== 'air') this.#board = null;
    if (p.ballState === 'mine') {
      this.#attack(dt, here);
      this.#lookForMate(dt, here);
    } else if (p.ballState === 'mates') this.#getOpen(dt);
    else if (p.ballState === 'theirs' || p.ballState === 'passed') this.#defend(dt);
    else if (game.phase === 'air') this.#chase(here);
    return this.#keys;
  }

  /** Runs toward a point: which of the four directions that is depends on the camera. */
  head(keys, x, z) {
    const { player: p } = this;
    const [dx, dz] = [x - p.x, z - p.z];
    const far = Math.hypot(dx, dz);
    if (far < 0.25) return;
    const ahead = (dx * p.courtCamAnchorDirX + dz * p.courtCamAnchorDirZ) / far;
    const right = (dz * p.courtCamAnchorDirX - dx * p.courtCamAnchorDirZ) / far;
    if (this.kind.stick) {
      keys.stick = { x: right, y: ahead };
      return void Object.assign(keys, G.pressesOf(keys.stick));
    }
    Object.assign(keys, { forward: ahead > 0.38, backward: ahead < -0.38, right: right > 0.38, left: right < -0.38 });
  }

  #go(x, z) {
    this.head(this.#keys, x, z);
  }

  #goTo(out, side) {
    const { half } = this.player;
    this.#go(half.x(out, side), half.z(out, side));
  }

  #shoot() {
    const { player: p, kind, r } = this;
    const running = Math.hypot(p.half.out(p.x, p.z), p.half.side(p.x, p.z)) < 3.65 && p.speed > 2.2;
    const off = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
    this.#keys.shoot = true;
    this.#letGoAt = 0.74 + off * kind.timing * (running ? 1.36 : 1.08);
  }

  /** Gives it up now and then, more often when they are covered. */
  #lookForMate(dt, { away }) {
    const { player: p, kind, r } = this;
    if (!p.team || p.charging || r() > dt * (away < 1.8 ? 0.9 : 0.25) * (kind.patient ? 1.4 : 1)) return;
    this.#keys.pass = true;
  }

  /** The teammate has it: go somewhere else, and ask for it. */
  #getOpen(dt) {
    const { r } = this;
    const waits = this.#waits;
    if (this.#t > waits.until) this.#waits = { out: 1 + r() * 6.5, side: (r() < 0.5 ? -1 : 1) * (3 + r() * 3), until: this.#t + 1.5 + r() * 2 };
    this.#goTo(waits.out, waits.side);
    this.#keys.pass = r() < dt * 0.8;
  }

  #attack(dt, { out, side, rim, away }) {
    const { player: p, kind, r } = this;
    const [t, keys, { game, half }] = [this.#t, this.#keys, p];
    this.#jumpAt = null;
    if (p.charging) {
      // Letting go happens at some moment within the frame, as on a real screen
      const end = p.shotMeter + dt * p.meterRate;
      keys.shoot = end < this.#letGoAt;
      keys.lag = keys.shoot ? 0 : Math.min(dt, (end - this.#letGoAt) / p.meterRate);
      keys.forward = p.isChargingLayup;
      return;
    }
    if (game.mustClear) {
      const far = 7.9 / Math.max(0.5, rim);
      this.#goTo(half.holdOut(Math.max(1, out) * far), half.holdSide(side * far));
      keys.sprint = true;
      this.#plan = null;
      return;
    }
    if (!game.canShoot) return;
    if (!this.#plan) {
      const roll = r();
      // Whoever has played for a while knows how hard it is from deep
      const what = roll < (kind.patient ? 0.2 : 0.34) ? 'deep' : roll < 0.65 ? 'drive' : 'pull up';
      this.#plan = { what, since: t, way: r() < 0.5 ? -1 : 1, spot: 3.2 + r() * 2 };
      this.#moveAt = t + 0.35 + r() * 0.8;
    }
    const plan = this.#plan;
    const saw = this.#seen[0];
    const passed = t - plan.since;
    if (p.putbackTimer > 0 && rim < 2.9) {
      // Right back up with it, once they have seen what they have
      if (p.putbackTimer < 1.4 - kind.sees && r() < 0.2) keys.shoot = true;
      if (keys.shoot && !p.canPutBack()) this.#letGoAt = 0.74;
      return;
    }
    if (rim < 2.5 || (rim < 4.1 && p.speed > 5)) {
      if (saw.dunk || rim < 2.2 || r() < 2 * dt) {
        keys.sprint = p.speed > 5;
        keys.forward = true;
        return this.#shoot();
      }
    }
    // Open, or no time to wait for it
    const hurry = game.clock < 3;
    const open = saw.covered < (kind.patient ? 0.22 : 0.6);
    const there =
      (plan.what !== 'drive' && (half.isDeep(p.x, p.z) || saw.shaken)) ||
      (plan.what === 'pull up' && rim < plan.spot + 0.4) ||
      (!kind.patient && r() < dt * 1.3);
    if (hurry || (open && passed > kind.sees && there && (rim > 2.6 || saw.covered < 0.3))) return this.#shoot();
    // Shake off somebody who is close
    if (away < 2.5 && t > this.#moveAt && r() < kind.moves * dt * 3) {
      this.#moveAt = t + 0.9 + r();
      keys.special = true;
      keys.backward = plan.what !== 'drive' && r() < 0.55;
      return;
    }
    if (plan.what === 'deep') {
      if (saw.shaken && rim > 6.9) return this.#goTo(7.9, side);
      const to = side + plan.way * 1.5;
      this.#goTo(7.7 - Math.abs(to) * 0.2, to);
      if (Math.abs(side) > 5) plan.way = -Math.sign(side);
      if (passed > 3.5) plan.what = 'drive';
      keys.sprint = r() < 0.5;
    } else if (plan.what === 'drive') {
      this.#goTo(0.6, saw.shaken || away > 2.2 ? 0 : plan.way * 2.6);
      keys.sprint = p.stamina > 0.15;
      if (passed > 3) Object.assign(plan, { what: 'pull up', since: t });
    } else {
      const to = side * 0.8 + plan.way * 0.8;
      this.#goTo(Math.max(1.5, plan.spot - Math.abs(to) * 0.4), to);
      keys.sprint = away < 2 && p.stamina > 0.4;
      if (passed > 3.2) this.#shoot();
    }
  }

  #defend(dt) {
    const { player: p, kind, r } = this;
    const [t, keys, saw, { rival, half }] = [this.#t, this.#keys, this.#seen[0], p];
    this.#dunkTry = null;
    this.#guards = r() < (this.#guards ? 0.995 : kind.guards * dt * 60);
    keys.sprint = this.#guards;
    if (!this.#guards) {
      const [out, side] = [half.out(rival.x, rival.z), half.side(rival.x, rival.z)];
      const share = 1 - Math.min(1.5 / Math.max(0.1, Math.hypot(out, side)), 0.5);
      this.#goTo(out * share, side * share);
    }
    if (!saw.rising) this.#jumpAt = null;
    else this.#jumpAt ??= r() < kind.blocks ? t + r() * 0.12 : Infinity;
    this.#jump();
    // They feel the rhythm of the dribble, and sometimes go for it
    if (p.stealOpen && !this.#sawOpening && r() < kind.steals && t - this.#reached > 1.4) this.#reachAt = t + 0.06 + r() * 0.14;
    this.#sawOpening = p.stealOpen;
    if (this.#reachAt !== null && t >= this.#reachAt) {
      keys.special = true;
      this.#reached = t;
      this.#reachAt = null;
    }
  }

  /** Up for a block, a moment after they saw the other one rise. */
  #jump() {
    const since = this.#t - (this.#jumpAt ?? Infinity);
    if (since >= 0 && since < 0.1) this.#keys.shoot = true;
  }

  #chase({ away }) {
    const { player: p, kind, r } = this;
    const { game, match } = p;
    if (p.boards) {
      this.#board ??= { of: p.flight, boxes: r() < kind.boxes, off: (r() + r() - 1) * 2 * kind.boards, seen: null, jumped: false };
      const board = this.#board;
      if (game.loose) board.seen ??= this.#t;
      const spot = game.loose && this.#t - board.seen > kind.sees * 0.6 ? p.reboundAt() : null;
      const { rimPos, inwardX, inwardZ } = p.activeCourt.hoops[0];
      const late = p.rebound && game.loose && game.flightT > p.rebound.low;
      const [x, z] = late ? [p.ball.at.x, p.ball.at.z] : spot ? [spot.x, spot.z] : [rimPos.x + inwardX * 1.3, rimPos.z + inwardZ * 1.3];
      const far = Math.hypot(x - p.x, z - p.z);
      this.#go(x, z);
      this.#keys.sprint = away < 2.3 ? board.boxes : true;
      if (p.boxedOut && r() < kind.moves * 0.06) this.#keys.special = true;
      const due = spot && game.flightT - G.takeOffAt(p.rebound) - board.off;
      if (spot && !board.jumped && due >= 0 && far < 3) {
        board.jumped = true;
        this.#keys.jumpBlock = true;
      }
      return;
    }
    if (game.shooter === match.side) {
      this.#go(p.ball.at.x, p.ball.at.z);
      this.#keys.sprint = true;
    } else if (game.shot.kind === 'dunk') {
      const since = game.flightT - kind.sees;
      if (since > 0 && since < 0.12 && away < 2.4 && (this.#dunkTry ??= r()) < kind.blocks * 0.7) this.#keys.shoot = true;
    } else if (game.flightT < 0.25) this.#jump();
  }
}

/** Somebody who presses anything, a small child for example. */
export const ANYTHING = { anything: true };
const OFTEN = { forward: 1.6, backward: 1.6, left: 1.6, right: 1.6, sprint: 1, shoot: 2.2, special: 1.6, jumpBlock: 1.6 };
class Child {
  #keys = { ...HANDS_OFF };

  constructor(r) {
    this.r = r;
  }

  keys(dt) {
    const { r } = this;
    const keys = this.#keys;
    for (const key in OFTEN) if (r() < dt * OFTEN[key]) keys[key] = !keys[key];
    // Toward the rim or the ball more often than away
    if (r() < dt * 1.2) Object.assign(keys, { forward: r() < 0.75, backward: r() < 0.15 });
    keys.lag = r() * dt;
    return keys;
  }
}

/** Whoever plays like this, at the controls of `player`. */
export const somebody = (player, kind, r) => (kind.anything ? new Child(r) : kind.trick ? new OneTrick(player, kind, r) : new Somebody(player, kind, r));

/**
 * Somebody who found one thing that works, and does nothing else whenever they have the ball, or whenever the other one
 * does. In everything else they are as good as somebody practiced.
 */
const TRICKS = {
  // With the ball
  'crossover, then a dunk': (p, say) => {
    say.to(0.5, 0);
    say.keys.special = say.rim > 3 && p.crossoverCooldown <= 0;
    // As soon as the button says so, and a layup when it never does
    if (p.hud.buttons.shoot === 'Dunk' || say.rim < 1.3) say.shoot();
  },
  'crossover, then to the rim': (p, say) => {
    say.to(0.5, 0);
    say.keys.special = say.rim > 3 && p.crossoverCooldown <= 0;
    if (say.rim < 3.6) say.shoot();
  },
  'step-back, then a deep shot': (p, say) => {
    if (p.stepBackWindowTimer > 0 && p.stepBackWindowTimer < 0.45) say.shoot();
    else if (p.crossoverCooldown <= 0) Object.assign(say.keys, { special: true, backward: true });
  },
  'fadeaway from close': (p, say) => {
    if (say.rim > 4.2) return say.to(3.4, 0);
    say.shoot();
    say.keys.backward = true;
  },
  // Without it
  'jumping all the time': (p, say) => Object.assign(say.keys, { sprint: true, shoot: true }),
  'reaching for the ball all the time': (p, say) => Object.assign(say.keys, { sprint: true, special: true }),
};
export const ATTACKS = Object.keys(TRICKS).slice(0, 4);
export const DEFENSES = Object.keys(TRICKS).slice(4);

class OneTrick extends Somebody {
  #was = {};
  #aim = 0;

  keys(dt) {
    const usual = super.keys(dt);
    const { player: p, kind, r } = this;
    const { game } = p;
    const attacks = ATTACKS.includes(kind.trick);
    let keys = usual;
    if (game && !game.still && p.ballState === (attacks ? 'mine' : 'theirs') && !(attacks && (game.mustClear || !game.canShoot))) {
      keys = { ...HANDS_OFF };
      if (p.charging) {
        const end = p.shotMeter + dt * p.meterRate;
        keys.shoot = end < this.#aim;
        keys.lag = keys.shoot ? 0 : Math.min(dt, (end - this.#aim) / p.meterRate);
        keys.backward = p.isChargingFadeaway;
      } else {
        const say = {
          keys,
          rim: Math.hypot(p.half.out(p.x, p.z), p.half.side(p.x, p.z)),
          to: (out, side) => {
            this.head(keys, p.half.x(out, side), p.half.z(out, side));
            keys.sprint = true;
          },
          shoot: () => {
            keys.shoot = true;
            this.#aim = 0.74 + Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()) * kind.timing * p.meterRate;
          },
        };
        TRICKS[kind.trick](p, say);
        // A button has to come up before it can go down again
        for (const key of ['shoot', 'special']) keys[key] &&= !this.#was[key];
      }
    }
    this.#was = { shoot: keys.shoot, special: keys.special };
    return keys;
  }
}

/** Looks for what nobody should ever see, frame after frame. */
export class Eye {
  #putback = false;
  /** What was wrong, and in how many frames. */
  seen = new Map();
  #last = null;

  constructor(player) {
    this.player = player;
  }

  #note(what) {
    this.seen.set(what, (this.seen.get(what) ?? 0) + 1);
  }

  look(dt) {
    const { player: p } = this;
    const { game, half, bot, hud, team } = p;
    if (!game) return;
    if (game.phase === 'air' && !game.blocked && game.shot.timing === 'green' && game.fate.inAt === null) this.#note('a perfect shot that cannot drop');
    const others = team ? team.bots : [bot];
    const now = { phase: game.phase, ball: game.ball, bodies: [p, ...others].map(({ x, z, jump = p.jumpY }) => ({ x, z, jump })) };
    const { at } = p.ball;
    for (const [i, { x, z, jump }] of now.bodies.entries()) {
      const who = !i ? 'the player' : team ? team.nameOf(others[i - 1]) : 'the bot';
      if (!Number.isFinite(x + z + jump + at.x + at.y + at.z)) this.#note(`${who} is nowhere`);
      const [out, side] = [half.out(x, z), half.side(x, z)];
      if (Math.abs(side) > half.sideLine + 0.4 || out > half.halfLine + 0.4 || out < -1.95) this.#note(`${who} is outside the lines`);
      if (jump < 0 || jump > 1.75) this.#note(`${who} is ${jump < 0 ? 'in the floor' : 'too high'}`);
      const was = this.#last?.bodies[i];
      // Everybody runs to their places for a check. Only for the first ball are they there at once
      if (!was || this.#last.phase === 'meet') continue;
      if (Math.hypot(x - was.x, z - was.z) > 0.12 + 14 * dt) this.#note(`${who} jumps to another place`);
      if (Math.abs(jump - was.jump) > 0.12 + 9 * dt) this.#note(`${who} pops up or down`);
    }
    if (p.stamina < 0 || p.stamina > 1.0001) this.#note('turbo out of range');
    if (p.charging && !game.canShoot) this.#note('a shot that is not allowed');
    // The buttons are a frame behind somebody who takes the ball away
    const putback = hud.buttons.shoot === 'Putback' && !game.canShoot;
    if (putback && this.#putback) this.#note('a putback on the button that is not allowed');
    this.#putback = putback;
    if (hud.buttons.shoot === 'Dunk' && hud.advice === 'clear') this.#note('Dunk on the button while the ball has to go back first');
    // A steal shows a frame later
    if (hud.defending && p.ballState === 'mine' && this.#last?.ball === now.ball) this.#note('on defense with the ball');
    if (p.mark.spot.visible && game.phase !== 'air') this.#note('the ring of a rebound that is over');
    this.#last = now;
  }
}
