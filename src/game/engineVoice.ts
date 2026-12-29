import type { Bank, Loop } from '../data/engineLoops';
import type { Engine, Motor } from './engines';
import { MotorVoice } from './motorVoice';

/** What the engine does from moment to moment. */
export interface Told {
  rpm: number;
  /** 0 to 1, how hard it works. */
  load: number;
  /** The nitro is on. */
  nitro: boolean;
}

/** Sound in hot gas (m/s): close to the cylinders, and further down the pipe. */
const HOT = 560;
const WARM = 450;
const TAU = Math.PI * 2;
/** How loud a recording is played, before how hard the engine works (dB). */
const TAPED = -20;
/**
 * What is left of the whine of the gears and the whistle of the turbo next to a recording. They are pure notes, up where the
 * ear is sharpest, and the recording has its own: more than a hint of them is shrill.
 */
const HINT = 0.06;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const part = (v: number, from: number, to: number): number => Math.min(1, Math.max(0, (v - from) / (to - from)));

/** A pipe that is open at the far end: what arrives there comes back upside down and duller. */
class Pipe {
  private readonly held = new Float32Array(2048);
  private at = 0;
  private dull = 0;
  private readonly steps: number;

  constructor(meters: number, speed: number, rate: number, private readonly back: number, private readonly keep: number) {
    this.steps = Math.min(2040, Math.max(2, (2 * meters * rate) / speed));
  }

  public run(x: number): number {
    const { held, at, steps } = this;
    const whole = Math.floor(steps);
    const rest = steps - whole;
    const a = held[(at - whole) & 2047];
    const b = held[(at - whole - 1) & 2047];
    this.dull += (a + (b - a) * rest - this.dull) * this.keep;
    const y = x - this.back * this.dull;
    held[at] = y;
    this.at = (at + 1) & 2047;
    return y;
  }
}

/** A filter with its low, middle and high part at once. */
class Filter {
  public low = 0;
  public band = 0;
  public high = 0;
  private one = 0;
  private two = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;

  constructor(hz: number, q: number, private readonly rate: number) {
    this.tune(hz, q);
  }

  public tune(hz: number, q: number): void {
    const g = Math.tan((Math.PI * Math.min(hz, this.rate * 0.45)) / this.rate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  public run(x: number): void {
    const v3 = x - this.two;
    const v1 = this.a1 * this.one + this.a2 * v3;
    const v2 = this.two + this.a2 * this.one + this.a3 * v3;
    this.one = 2 * v1 - this.one;
    this.two = 2 * v2 - this.two;
    this.low = v2;
    this.band = v1 * this.k;
    this.high = x - this.k * v1 - v2;
  }
}

/** A recording of a real engine: its loops, and the sound they are cut from. */
export interface Tape {
  bank: Bank;
  rate: number;
  wave: Float32Array;
}

/**
 * Plays a real engine from recordings that each hold one speed. The two nearest to the speed it turns at play at once, a
 * little faster or slower than they were recorded, with the foot down and off the gas apart. All of them follow the same
 * crank, so that a bang in one falls on a bang in the next, and going from one to the other is not heard.
 */
class Player {
  /** How often a cylinder fired so far. */
  private fired = 0;
  private readonly loops: Loop[] = [];
  private readonly wants: number[] = [];
  private readonly gains: number[] = [];

  constructor(private readonly tape: Tape) {
    for (const loop of [...tape.bank.on, ...tape.bank.off]) {
      this.loops.push(loop);
      this.wants.push(0);
      this.gains.push(0);
    }
  }

  /** `open` is how far the throttle is open, 0 to 1. */
  public tell(rpm: number, open: number): void {
    const { on, off } = this.tape.bank;
    this.wants.fill(0);
    // An engine at rest is no engine that coasts: below the slowest of those, the one that was recorded at rest takes over
    const coasts = Math.cos((open * Math.PI) / 2) ** 2 * part(Math.log(rpm), Math.log(on[0][0]), Math.log(off[0][0]));
    this.pick(on, 0, rpm, Math.sqrt(1 - coasts));
    this.pick(off, on.length, rpm, Math.sqrt(coasts));
  }

  private pick(loops: readonly Loop[], from: number, rpm: number, much: number): void {
    if (much < 0.004) return;
    let i = 0;
    while (i < loops.length - 2 && loops[i + 1][0] < rpm) i++;
    const t = part(Math.log(rpm), Math.log(loops[i][0]), Math.log(loops[i + 1][0]));
    // Partly the same sound and partly noise, so between adding up and evening out
    this.wants[from + i] = much * (1 - t) ** 0.7;
    this.wants[from + i + 1] = much * t ** 0.7;
  }

  /** The next sample, after another part of the two turns in which every cylinder fires once. */
  public run(step: number, swift: number): number {
    this.fired += step * this.tape.bank.cylinders;
    const { wave } = this.tape;
    let out = 0;
    for (let i = 0; i < this.loops.length; i++) {
      const gain = (this.gains[i] += (this.wants[i] - this.gains[i]) * swift);
      if (gain < 0.0005) continue;
      const [, at, length, count] = this.loops[i];
      const x = ((this.fired % count) / count) * length;
      const n = Math.floor(x);
      const d = x - n;
      const a = wave[at + (n > 0 ? n - 1 : length - 1)];
      const b = wave[at + n];
      const c = wave[at + ((n + 1) % length)];
      const e = wave[at + ((n + 2) % length)];
      out += gain * (b + 0.5 * d * (c - a + d * (2 * a - 5 * b + 4 * c - e + d * (3 * (b - c) + e - a))));
    }
    return out;
  }
}

/**
 * The sound of an engine: played from recordings of a real one, and until those are there worked out from what makes it.
 * Every cylinder lets out a burst of hot gas each time it fires, the bursts run down the pipes and echo in them, the
 * muffler takes some of it away, and air rushes in at the other end. The starter, the turbo, the pops and the nitro are
 * always worked out. Plain math, so that it runs on the sound thread (engine.worklet.ts) and in a test.
 */
export class EngineVoice {
  /** Falls to 0 once nothing is left to hear. */
  public level = 0;
  private alive = false;
  private told: Told = { rpm: 0, load: 0, nitro: false };
  private rpm = 0;
  private load = 0;
  /** How hard it worked until just now. */
  private worked = 0;
  private nitro = 0;
  /** Seconds since the starter began to turn, or since the foot came off the pedal. */
  private started = 99;
  private lifted = 99;

  // The cylinders: where in its two turns each one is, how strong it is next to the others, and the way to where the pipes meet
  private readonly turn: Float64Array;
  private readonly strong: Float64Array;
  private readonly way: Float64Array;
  private readonly due: Float64Array;
  private readonly pipeOf: Uint8Array;

  // The burst in each pipe is the difference between these two, one slow and one quick to fade
  private readonly slow = [0, 0];
  private readonly quick = [0, 0];
  private readonly bang = [0, 0];
  private draw = 0;
  private tick = 0;
  private readonly headers: Pipe[];
  private readonly tails: Pipe[];
  private readonly mufflers: Filter[];
  private readonly roars: Filter[];
  private readonly thump = [0, 0];
  private readonly airbox: Filter;
  private readonly throat: Filter;
  private readonly rattle: Filter;
  private readonly breath: Filter;
  private readonly jet: Filter;
  private readonly soot: Filter;
  private readonly deep: Filter;

  private whined = 0;
  private whistled = 0;
  private spool = 0;
  private sigh = 0;
  private sighed = 0;
  private fwoomp = 0;
  private drift = 0;
  private seed = 0x2f6e2b1;

  // Walls along the street throw it back
  private readonly street = new Float32Array(8192);
  private streetAt = 0;
  private readonly far = [0, 0];
  private low = 0;
  private readonly lows: number;
  private readonly player: Player | null;
  private readonly recorded: number;
  private readonly body: Filter;
  private readonly floor: Filter;

  constructor(private readonly engine: Engine, private readonly rate: number, tape?: Tape) {
    this.player = tape ? new Player(tape) : null;
    this.body = new Filter(engine.tape.tone, 0.7, rate);
    this.floor = new Filter(45, 0.7, rate);
    this.recorded = tape ? engine.tape.loud * 10 ** ((TAPED - tape.bank.loud) / 20) : 0;
    const { fires, header, uneven, tail, muffler, airbox } = engine;
    const count = fires.length;
    this.turn = Float64Array.from(fires, ([when]) => 1 - when);
    this.pipeOf = Uint8Array.from(fires, ([, pipe]) => pipe);
    // No two cylinders are quite the same, which gives the note its grain
    this.strong = Float64Array.from({ length: count }, () => 1 + (this.chance() - 0.5) * (0.36 + uneven * 0.6));
    this.way = Float64Array.from({ length: count }, (_, i) => ((((i * 5) % count) / count) * uneven * 1.6 * rate) / HOT + 1);
    this.due = new Float64Array(count);
    const two = [0, 1];
    this.headers = two.map((i) => new Pipe(header * (1 + i * 0.03), HOT, rate, 0.34, 0.6));
    this.tails = two.map((i) => new Pipe(tail * (1 + i * 0.035), WARM, rate, 0.42, 0.3));
    this.mufflers = two.map(() => new Filter(muffler, 0.8, rate));
    this.roars = two.map(() => new Filter(1500, 0.6, rate));
    this.airbox = new Filter(airbox, 2.6, rate);
    this.throat = new Filter(airbox * 2.7, 1.8, rate);
    this.rattle = new Filter(3400, 0.9, rate);
    this.breath = new Filter(2600, 1.2, rate);
    this.jet = new Filter(900, 0.7, rate);
    this.soot = new Filter(1900, 0.6, rate);
    this.deep = new Filter(75, 1, rate);
    this.rpm = engine.idle;
    this.lows = 1 - Math.exp((-TAU * 330) / rate);
  }

  public tell(told: Told): void {
    this.told = told;
  }

  /** `crank` is whether the starter has to turn it over first. */
  public start(crank: boolean): void {
    if (this.alive) return;
    this.alive = true;
    this.started = crank ? 0 : 99;
    if (crank) this.rpm = 0;
  }

  public stop(): void {
    this.alive = false;
  }

  /** Fills both sides with the next stretch of sound. */
  public fill(left: Float32Array, right: Float32Array): void {
    const n = left.length;
    if (!this.alive && this.level < 1e-4) {
      left.fill(0);
      right.fill(0);
      return;
    }
    const { engine, rate, told, slow, quick, bang, player } = this;
    const { idle, redline, turbo } = engine;
    const second = n / rate;

    // What changes slowly is worked out once per stretch
    this.started += second;
    const cranking = this.started < 0.62;
    let goal = Math.max(told.rpm, idle * 0.9);
    if (cranking) goal = 230 + 40 * Math.sin(this.started * 52);
    else if (this.started < 1.5) goal = Math.max(goal, idle * (1 + 1.15 * Math.exp(-(this.started - 0.62) * 5)));
    this.drift += (this.chance() - 0.5) * 0.24 - this.drift * 0.06;
    goal *= 1 + this.drift * 0.03 * (1 - part(told.rpm, idle, idle * 3));
    const wants = cranking ? 0 : Math.max(told.load, told.nitro ? 0.9 : 0);
    this.load += (wants - this.load) * (1 - Math.exp(-second * 38));
    const lifts = wants < 0.15 && this.worked > 0.42;
    this.worked = lifts ? 0 : this.worked + (wants - this.worked) * (1 - Math.exp(-second * 7));
    if (lifts) this.lifted = 0;
    this.lifted += second;
    const revs = part(this.rpm, idle, redline);
    const { load } = this;

    if (told.nitro && this.nitro < 0.02) this.fwoomp = 1;
    this.nitro += ((told.nitro ? 1 : 0) - this.nitro) * (1 - Math.exp(-second * (told.nitro ? 20 : 9)));
    this.fwoomp *= Math.exp(-second * 6.5);

    if (turbo) {
      const spun = load * (0.25 + 0.75 * part(revs, 0.08, 0.55));
      if (lifts && this.spool > 0.35) {
        this.sigh = this.spool * turbo.blowOff;
        this.sighed = 0;
      }
      this.spool += (spun - this.spool) * (1 - Math.exp(-second / (spun > this.spool ? turbo.lag : 0.22)));
      this.sighed += second;
      this.sigh *= Math.exp(-second * (turbo.flutter ? 4.6 : 7.5));
      this.breath.tune((turbo.flutter ? 1500 : 2300) + this.sigh * 1500, 1.1);
    }

    const near = 1 - Math.exp(-1 / (0.012 * rate));
    const cycles = this.rpm / 120;
    const fade = Math.exp(-(280 + cycles / 0.055) / rate);
    const rise = Math.exp(-1 / (mix(0.00026, 0.00007, load) * rate));
    const pull = Math.exp(-1 / (0.0026 * rate));
    const clack = Math.exp(-1 / (0.0007 * rate));
    const boom = Math.exp(-1 / (0.016 * rate));
    const least = mix(0.52, 0.36, part(this.rpm, idle * 1.1, idle * 3.2));
    const strength = cranking ? 0.16 : least + (1 - least) * load ** 0.75;
    const rough = mix(0.17, 0.05, Math.max(load, revs));
    // Where one burst runs into the next, the rush of gas is steady, and would drown the note
    const hiss = (0.12 + 0.5 * load + 0.25 * revs) / (1 + (cycles * this.turn.length) / (280 + cycles / 0.055));
    const steep = 0.25 + 0.75 * load;
    // Some twenty a second at first, however many cylinders there are
    const popping = (engine.pops * part(revs, 0.18, 0.5) * (this.lifted < 1.6 && load < 0.3 ? 22 * (1 - this.lifted / 1.6) ** 1.5 : 0)) / (cycles * this.turn.length + 1);
    const airy = engine.intake * (0.22 + 0.78 * load) * (0.35 + 0.65 * revs);
    const ticking = engine.ticks * (cranking ? 0.3 : 0.13 + 0.08 * revs);
    const [teeth, loud] = engine.whine;
    const hint = player ? HINT : 1;
    const whine = hint * loud * (0.25 + revs) * (0.4 + 0.6 * load) + (cranking ? 0.03 : 0);
    // What takes the edge off the engine takes it off the nitro too
    const flame = Math.min(1, engine.open * 2.4);
    const whistle = turbo ? hint * turbo.whistle * 0.03 * this.spool ** 2 : 0;
    const whistleAt = (player ? 1500 + 3300 * this.spool : 1800 + 8200 * this.spool) / rate;
    const sighs = player ? 0.17 : 0.3;
    const flutter = turbo?.flutter ? mix(30, 17, Math.min(1, this.sighed * 1.6)) : 0;
    const swell = 1 - Math.exp(-1 / ((this.alive ? 0.02 : 0.09) * rate));
    const aim = this.alive ? 1 : 0;
    // Quiet at rest, loud at work: a real one is some twenty decibels apart, which would be lost on a phone
    const gain = engine.loud * (0.8 + 0.2 * Math.max(load, this.nitro)) * (1 - 0.18 * revs);

    // The recordings are all as loud as each other. Off the gas it is quieter, and at rest quieter still
    const open = load ** 0.7;
    const held = this.recorded * (cranking ? 0.3 : 10 ** (mix(6.5 * revs ** 0.6 - 15 - 2.5 * (1 - part(revs, 0, 0.1)), 5 * revs ** 0.6 - 5, open) / 20));
    player?.tell(Math.max(this.rpm, 60), open);
    const { tone, opens = 0.45 } = engine.tape;
    this.body.tune(tone * (1 + opens * (0.55 * load + 0.45 * revs)), 0.7);
    const swift = 1 - Math.exp(-1 / (0.02 * rate));

    for (let i = 0; i < n; i++) {
      this.level += (aim - this.level) * swell;
      this.rpm += (goal - this.rpm) * near;
      const step = this.rpm / (120 * rate);
      const noise = this.chance() * 2 - 1;

      for (let c = 0; c < this.turn.length; c++) {
        const was = this.turn[c];
        let now = was + step;
        if (now >= 1) {
          now -= 1;
          this.due[c] = this.way[c];
        }
        this.turn[c] = now;
        if (!player && was < 0.3 && now >= 0.3) {
          this.draw += 1;
          this.tick += 0.5 + this.chance() * 0.6;
        }
        if (this.due[c] > 0) {
          this.due[c] -= 1;
          if (this.due[c] <= 0) {
            const p = this.pipeOf[c];
            const some = this.chance() + this.chance() + this.chance() - 1.5;
            let a = player ? 0 : strength * this.strong[c] * (1 + some * rough * 2);
            if (popping > 0 && this.chance() < popping) {
              const hard = Math.max(1, engine.pops);
              a += (0.5 + this.chance() * 1.1) * hard;
              bang[p] += (0.5 + this.chance() * 0.9) * hard;
            }
            // Between two samples it already faded a little
            const late = -this.due[c];
            slow[p] += a * fade ** late;
            quick[p] += a * rise ** late;
            this.due[c] = 0;
            if (!player) this.tick += 0.3 + this.chance() * 0.7;
          }
        }
      }

      // A pop and the nitro are a bang and a roar, not a hiss
      this.soot.run(noise);
      const out0 = this.pipe(0, noise, hiss, steep);
      const out1 = this.pipe(1, noise, hiss, steep);
      for (let p = 0; p < 2; p++) {
        slow[p] *= fade;
        quick[p] *= rise;
        bang[p] *= boom;
      }
      const { cross } = engine;
      const gas0 = this.leave(0, out0 * (1 - cross) + out1 * cross);
      const gas1 = this.leave(1, out1 * (1 - cross) + out0 * cross);

      // The air that rushes in
      this.airbox.run(this.draw * (0.55 + noise * 0.5));
      this.throat.run(this.draw * (0.4 + noise * 0.8));
      const air = (this.airbox.band * 1.5 + this.throat.band * 1.1) * airy;
      this.draw *= pull;

      this.rattle.run(noise * this.tick);
      this.tick *= clack;
      let rest = this.rattle.band * ticking;
      this.whined = (this.whined + step * 2 * teeth) % 1;
      rest += Math.sin(this.whined * TAU) * whine;

      if (whistle > 0 || this.sigh > 0.004) {
        this.whistled = (this.whistled + whistleAt * (1 + noise * 0.02)) % 1;
        this.breath.run(noise);
        const puff = flutter > 0 ? Math.max(0, Math.sin(this.sighed * flutter * TAU + (i / rate) * flutter * TAU)) ** 1.5 * 1.5 : 1;
        rest += Math.sin(this.whistled * TAU) * whistle + this.breath.band * (whistle * 0.9 + this.sigh * sighs * puff);
      }
      if (this.nitro > 0.003) {
        // A flame out of the back: a dull roar, and a thump when it lights
        this.jet.run(this.soot.low);
        this.deep.run(noise);
        const roar = this.jet.band * (0.4 + 0.6 * flame);
        rest += (roar * 0.2 + this.jet.high * 0.06 * flame + this.deep.low * 0.5) * this.nitro + (this.deep.low * 2.2 + roar * 0.4) * this.fwoomp;
      }

      const mid = air * 0.5 + rest;
      let l = (gas0 * 0.72 + gas1 * 0.28 + mid) * gain;
      let r = (gas1 * 0.72 + gas0 * 0.28 + mid) * gain;
      if (player) {
        this.floor.run(player.run(step, swift));
        this.body.run(this.floor.high * held);
        const real = this.body.low + (this.body.band + this.body.high) * 0.12;
        l += real;
        r += real;
      }

      const { street } = this;
      const at = this.streetAt;
      // Low notes go around houses instead
      const both = (l + r) * 0.5;
      this.low += (both - this.low) * this.lows;
      street[at] = both - this.low;
      this.streetAt = (at + 1) & 8191;
      const back = (ms: number): number => street[(at - Math.floor(ms * 0.001 * rate)) & 8191];
      this.far[0] += (back(19) + back(43) * 0.7 + back(97) * 0.5 - this.far[0]) * 0.22;
      this.far[1] += (back(26) + back(58) * 0.7 + back(121) * 0.5 - this.far[1]) * 0.22;

      left[i] = Math.tanh((l + this.far[0] * 0.17) * this.level);
      right[i] = Math.tanh((r + this.far[1] * 0.17) * this.level);
    }
  }

  /** From the cylinders to where the pipes meet. */
  private pipe(p: number, noise: number, hiss: number, steep: number): number {
    const burst = this.slow[p] - this.quick[p];
    const roar = this.roars[p];
    roar.run(noise);
    const x = burst * (1 + roar.band * hiss * 1.4) + (roar.band * 1.3 + this.soot.low * 0.5) * this.bang[p];
    const y = this.headers[p].run(x);
    // A strong burst steepens on its way, which makes it brighter
    return (y * (1 + steep * 0.6 * Math.max(0, y))) / (1 + Math.abs(y) * 0.45 * steep);
  }

  /** Through the muffler and out at the back. */
  private leave(p: number, x: number): number {
    const muffler = this.mufflers[p];
    muffler.run(this.tails[p].run(x));
    // With a recording only the pops come this way, and they are to crack, not to hiss
    const y = muffler.low + (muffler.band + muffler.high) * this.engine.open * (this.player ? 0.16 : 1);
    // The slow push of the gas makes no sound
    this.thump[p] += (y - this.thump[p]) * (TAU * 120 / this.rate);
    return y - this.thump[p];
  }

  /** 0 to 1. */
  private chance(): number {
    this.seed ^= this.seed << 13;
    this.seed ^= this.seed >>> 17;
    this.seed ^= this.seed << 5;
    return (this.seed >>> 0) / 4294967296;
  }
}

/** What the game tells the sound thread. */
export type Word =
  | { engine: Engine | Motor; tape?: Tape }
  /** `crank` is whether the starter has to turn it over first. */
  | { run: true; crank: boolean }
  | { run: false }
  | Told;

/** The engine that runs, and the one before it while that dies away. */
export class EngineMix {
  private voice: EngineVoice | MotorVoice | null = null;
  private leaving: EngineVoice | MotorVoice | null = null;
  private one = new Float32Array(0);
  private two = new Float32Array(0);

  constructor(private readonly rate: number) {}

  public hear(word: Word): void {
    if ('engine' in word) {
      this.voice?.stop();
      this.leaving = this.voice;
      this.voice = 'electric' in word.engine ? new MotorVoice(word.engine, this.rate) : new EngineVoice(word.engine, this.rate, word.tape);
    } else if ('run' in word) {
      if (word.run) this.voice?.start(word.crank);
      else this.voice?.stop();
    } else this.voice?.tell(word);
  }

  public fill(left: Float32Array, right: Float32Array): void {
    if (this.voice) this.voice.fill(left, right);
    else {
      left.fill(0);
      right.fill(0);
    }
    if (!this.leaving) return;
    if (this.one.length !== left.length) {
      this.one = new Float32Array(left.length);
      this.two = new Float32Array(left.length);
    }
    this.leaving.fill(this.one, this.two);
    for (let i = 0; i < left.length; i++) {
      left[i] += this.one[i];
      right[i] += this.two[i];
    }
    if (this.leaving.level < 1e-3) this.leaving = null;
  }
}
