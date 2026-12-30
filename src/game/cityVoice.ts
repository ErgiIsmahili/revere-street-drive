import { CrashVoice, type Hit, type Scrape, ScrapeVoice } from './crashVoice';
import { Dice, type Ears, PIECE, Ringing, Sieve, Tone, type Voice, clamp, leftOf, mix, rightOf } from './soundParts';

/** What there is to hear around the player, each from 0 to 1. Who decides that is listen() in cityPlaces.ts. */
export interface Around {
  /** Traffic on the big roads in the distance. */
  roads: number;
  /** People talking near by. */
  people: number;
  wind: number;
  leaves: number;
  /** How dry the leaves are. */
  dry: number;
  birds: number;
  crickets: number;
  dogs: number;
  sirens: number;
  /** Ropes that tap against the masts at the yacht club, and the bell buoy off it. */
  masts: number;
  buoy: number;
  /** How much of it stays outside, for somebody in a car. */
  shut: number;
}

export const SILENCE: Around = { roads: 0, people: 0, wind: 0, leaves: 0, dry: 0, birds: 0, crickets: 0, dogs: 0, sirens: 0, masts: 0, buoy: 0, shut: 0 };

/** A car that goes past, or 0 for `near` when there is none. */
export interface Passing {
  /** 1 right here, 0 out of hearing. */
  near: number;
  pan: number;
  speed: number;
  /** How much higher it sounds while it comes closer, and lower once it is past. */
  pitch: number;
  bus: boolean;
  wet: boolean;
}

export type Ground = 'hard' | 'grass' | 'sand';

export type CityWord =
  | { around: Around }
  | { cars: Passing[] }
  | { hit: Hit }
  | { scrape: Scrape | null }
  | { step: Ground; hard: number }
  /** A church strikes the hour. */
  | { bells: number; near: number; pan: number }
  /** A bus lets the air out of its brakes. */
  | { air: number; pan: number }
  /** A garbage truck lifts a cart, empties it and puts it down. */
  | { tip: number; pan: number }
  /** For phones: fewer voices at once. */
  | { few: boolean }
  /** The recordings of crashes. */
  | { reel: Float32Array }
  | { on: boolean };

/** How loud each thing is when there is as much of it as there can be. The engine at full throttle is about 0.05. */
const LOUD = { car: 0.1, roads: 0.03, people: 0.042, wind: 0.05, leaves: 0.026, bird: 0.014, cricket: 0.0032, dog: 0.05, siren: 0.008, mast: 0.009, buoy: 0.012, bell: 0.026, air: 0.032, tip: 0.085, step: 0.085 };

/** A value that is only told now and then, and gets there smoothly. */
class Gentle {
  public now = 0;
  public to = 0;

  constructor(private readonly keep: number) {}

  public next(): number {
    return (this.now += (this.to - this.now) * this.keep);
  }
}

/** Tires on the road and the air around a car, and a little of its motor. */
class CarVoice {
  private readonly near: Gentle;
  private readonly left: Gentle;
  private readonly right: Gentle;
  private readonly roar: Sieve;
  private readonly far: Sieve;
  private readonly hood: Sieve;
  private readonly motor: Tone;
  private speed = 0;
  private pitch = 1;
  private bus = false;
  private wet = 0;
  private flutter = 1;

  constructor(rate: number, private readonly dice: Dice) {
    const keep = 1 - Math.exp(-1 / (0.07 * rate));
    this.near = new Gentle(keep);
    this.left = new Gentle(keep);
    this.right = new Gentle(keep);
    this.roar = new Sieve(rate, 800, 0.5);
    this.far = new Sieve(rate, 1500, 0.7);
    this.hood = new Sieve(rate, 260, 0.8);
    this.motor = new Tone(rate);
  }

  public tell(car: Passing | undefined): void {
    this.near.to = car?.near ?? 0;
    if (!car) return;
    this.left.to = leftOf(car.pan);
    this.right.to = rightOf(car.pan);
    if (this.near.now < 1e-3) {
      // Somebody else than before
      this.left.now = this.left.to;
      this.right.now = this.right.to;
      this.speed = car.speed;
      this.pitch = car.pitch;
    }
    this.speed += (car.speed - this.speed) * 0.4;
    this.pitch += (car.pitch - this.pitch) * 0.4;
    this.bus = car.bus;
    this.wet = car.wet ? 1 : 0;
  }

  public run({ left, right }: Ears, count: number): void {
    const { near, speed, pitch, bus, dice, roar, far, hood } = this;
    if (near.now < 1e-4 && near.to === 0) return;
    roar.tune((520 + 24 * speed) * pitch * (bus ? 0.75 : 1), 0.5);
    far.tune((350 + 5200 * near.now ** 1.3) * pitch, 0.7);
    hood.tune(bus ? 420 : 280, 0.8);
    this.flutter += (0.75 + 0.5 * dice.roll() - this.flutter) * 0.05;
    // Tires are what is heard of a car, from walking pace on
    const tires = Math.min(1.5, (speed / 15) ** 1.35) * this.flutter * (bus ? 1.35 : 1) * (1 + 0.4 * this.wet);
    const motor = (bus ? 0.26 : 0.075) * (1 + speed * 0.02);
    const spray = 0.12 + 0.75 * this.wet;
    // It is in one gear or another, and never quite even
    const hz = (bus ? 27 + speed * 1.5 : 44 + ((speed * 3.1) % 46)) * pitch * (0.94 + 0.12 * this.flutter);
    for (let i = 0; i < count; i++) {
      roar.run(dice.noise());
      hood.run(this.motor.buzz(hz));
      far.run((roar.band * 1.1 + roar.high * spray) * tires + hood.low * motor);
      const y = far.low * near.next() * LOUD.car;
      left[i] += y * this.left.next();
      right[i] += y * this.right.next();
    }
  }
}

/** The big roads in the distance: a soft bed that swells and ebbs, out of which single trucks and cars rise and sink again. */
class FarRoads {
  public level = 0;
  private now = 0;
  private readonly beds: Sieve[];
  private readonly floors: Sieve[];
  private readonly rises: { in: number; long: number; t: number; pan: number; loud: number; sieve: Sieve }[];
  private t = 0;

  constructor(private readonly rate: number, private readonly dice: Dice) {
    this.beds = [0, 1].map(() => new Sieve(rate, 420, 0.5));
    this.floors = [0, 1].map(() => new Sieve(rate, 110, 0.7));
    this.rises = [0, 1, 2].map((i) => ({ in: i * 3 + dice.between(0, 4), long: 1, t: 0, pan: 0, loud: 0, sieve: new Sieve(rate, 700, 0.7) }));
  }

  public run({ left, right }: Ears, count: number): void {
    const { dice, beds, floors, rate } = this;
    const seconds = count / rate;
    this.now += (this.level - this.now) * (1 - Math.exp(-seconds / 1.2));
    if (this.now < 1e-3) return;
    this.t += seconds;
    const swell = 0.75 + 0.14 * Math.sin(this.t * 0.41) + 0.11 * Math.sin(this.t * 0.173 + 1.3);
    beds[0].tune(330 + 200 * swell, 0.5);
    beds[1].tune(350 + 190 * swell, 0.5);
    const loud = this.now * LOUD.roads;
    for (let i = 0; i < count; i++) {
      beds[0].run(dice.noise());
      beds[1].run(dice.noise());
      floors[0].run(beds[0].low);
      floors[1].run(beds[1].low);
      left[i] += (floors[0].high * 0.85 + floors[1].high * 0.2) * swell * loud * 2.2;
      right[i] += (floors[1].high * 0.85 + floors[0].high * 0.2) * swell * loud * 2.2;
    }
    for (const r of this.rises) {
      if ((r.in -= seconds) > 0) continue;
      if (r.t === 0) {
        r.long = dice.between(4, 11);
        r.pan = dice.between(-0.9, 0.9);
        r.loud = dice.between(0.3, 1.1);
      }
      const at = r.t / r.long;
      const shape = Math.sin(Math.PI * Math.min(1, at)) ** 2;
      r.sieve.tune(420 + 620 * shape * r.loud - 130 * at, 0.8);
      const pan = r.pan * (1 - 1.4 * at);
      const [l, m] = [leftOf(pan) * loud * shape * r.loud, rightOf(pan) * loud * shape * r.loud];
      for (let i = 0; i < count; i++) {
        r.sieve.run(dice.noise());
        left[i] += r.sieve.band * l * 1.6;
        right[i] += r.sieve.band * m * 1.6;
      }
      r.t += seconds;
      if (r.t < r.long) continue;
      r.t = 0;
      r.in = dice.between(1, 9);
    }
  }
}

/** Wind that comes in gusts, in the open and in the trees. */
class Air {
  public wind = 0;
  public leaves = 0;
  public dry = 0;
  private blows = 0;
  private rustles = 0;
  /** How strong it is right now, around 0.5, and where it is going. */
  private gust = 0.5;
  private slow = 0.5;
  private to = 0.5;
  private in = 0;
  private readonly lows: Sieve[];
  private readonly tops: Sieve[];
  private crackle = 0;
  private lean = 0;

  constructor(private readonly rate: number, private readonly dice: Dice) {
    this.lows = [0, 1].map(() => new Sieve(rate, 300, 0.75));
    this.tops = [0, 1].map(() => new Sieve(rate, 3600, 0.45));
  }

  /** Between 0 and 1, for whatever else moves in the wind. */
  public get strength(): number {
    return this.gust;
  }

  public run({ left, right }: Ears, count: number): void {
    const { dice, lows, tops, rate } = this;
    const seconds = count / rate;
    if ((this.in -= seconds) <= 0) {
      this.in = dice.between(1.2, 6);
      this.to = dice.roll() ** 1.4;
      this.lean = dice.between(-0.3, 0.3);
    }
    this.slow += (this.to - this.slow) * (1 - Math.exp(-seconds / 1.1));
    this.gust += (this.slow - this.gust) * (1 - Math.exp(-seconds / 0.6));
    const ease = 1 - Math.exp(-seconds / 1.2);
    this.blows += (this.wind - this.blows) * ease;
    this.rustles += (this.leaves - this.rustles) * ease;
    const { gust } = this;
    if (this.blows > 1e-3) {
      const loud = this.blows * LOUD.wind * (0.25 + 1.1 * gust * gust);
      lows[0].tune(190 + 420 * gust, 0.8);
      lows[1].tune(210 + 380 * gust, 0.8);
      const [l, r] = [loud * (1 + this.lean), loud * (1 - this.lean)];
      for (let i = 0; i < count; i++) {
        lows[0].run(dice.noise());
        lows[1].run(dice.noise());
        left[i] += lows[0].low * l;
        right[i] += lows[1].low * r;
      }
    }
    if (this.rustles > 1e-3) {
      const loud = this.rustles * LOUD.leaves * (0.12 + 1.5 * gust * gust);
      const hz = mix(2900, 4300, this.dry) * (0.8 + 0.4 * gust);
      tops[0].tune(hz, 0.45);
      tops[1].tune(hz * 1.09, 0.45);
      // Single leaves are heard once they are dry
      const chance = (this.dry * 260 * gust * gust + 20) / rate;
      for (let i = 0; i < count; i++) {
        if (dice.roll() < chance) this.crackle = 0.6 + 1.6 * dice.roll();
        this.crackle *= 0.9965;
        const flutter = 0.8 + this.crackle * (0.3 + 0.5 * this.dry);
        tops[0].run(dice.noise());
        tops[1].run(dice.noise());
        left[i] += tops[0].band * loud * flutter;
        right[i] += tops[1].band * loud * flutter;
      }
    }
  }
}

/** Two of the notes that make a vowel (Hz). */
const VOWELS = [[730, 1090], [570, 840], [440, 1020], [640, 1190], [490, 1350], [530, 1840], [390, 1990], [300, 870], [660, 1720]] as const;

/** Somebody who talks near by: the melody of speech, without words. */
class Talker {
  private readonly throat: Tone;
  private readonly one: Sieve;
  private readonly two: Sieve;
  private readonly room: Sieve;
  private readonly voice: number;
  private readonly brisk: number;
  private readonly left: number;
  private readonly right: number;
  private readonly loud: number;
  /** Syllables left in this sentence, and seconds left of this one or of the silence after it. */
  private syllables = 0;
  private many = 1;
  private wait = 0;
  private long = 0.2;
  private hz: number;
  private toHz: number;
  private f1 = 500;
  private f2 = 1300;
  private to1 = 500;
  private to2 = 1300;
  private open = 0;
  private stress = 1;
  private hush = 0;

  constructor(private readonly rate: number, private readonly dice: Dice, place: number) {
    this.throat = new Tone(rate);
    this.one = new Sieve(rate, 500, 5);
    this.two = new Sieve(rate, 1300, 7);
    this.room = new Sieve(rate, dice.between(1300, 2100), 0.7);
    // Men, women, and the odd child
    this.voice = dice.pick([dice.between(95, 135), dice.between(170, 225), dice.between(100, 150), dice.between(180, 240), dice.between(250, 310)]);
    this.brisk = dice.between(0.8, 1.25);
    const pan = place + dice.between(-0.15, 0.15);
    this.loud = dice.between(0.5, 1);
    this.left = leftOf(pan) * this.loud;
    this.right = rightOf(pan) * this.loud;
    this.hz = this.toHz = this.voice;
    this.wait = dice.between(0, 4);
  }

  public run({ left, right, echo }: Ears, count: number, loud: number): void {
    const { dice, rate, one, two, room } = this;
    this.wait -= count / rate;
    if (this.wait <= 0) this.goOn();
    const ease = 1 - Math.exp(-count / (0.045 * rate));
    this.hz += (this.toHz - this.hz) * ease;
    this.f1 += (this.to1 - this.f1) * ease;
    this.f2 += (this.to2 - this.f2) * ease;
    one.tune(this.f1, 5);
    two.tune(this.f2, 7);
    // Open in the middle of a syllable, nearly shut between two
    const wanted = this.syllables > 0 ? Math.sin(Math.PI * clamp(1 - this.wait / this.long)) ** 0.7 * this.stress : 0;
    const step = 1 - Math.exp(-1 / (0.012 * rate));
    this.hush *= Math.exp(-count / (0.05 * rate));
    if (wanted === 0 && this.open < 1e-4) return;
    for (let i = 0; i < count; i++) {
      this.open += (wanted - this.open) * step;
      const breath = dice.noise();
      const x = (this.throat.buzz(this.hz) + breath * 0.12) * this.open;
      one.run(x);
      two.run(x);
      room.run(one.band * 1.1 + two.band * 0.5 + breath * this.hush * 0.12);
      const y = room.low * loud;
      left[i] += y * this.left;
      right[i] += y * this.right;
      echo[i] += y * this.loud * 0.3;
    }
  }

  private goOn(): void {
    const { dice, voice } = this;
    if (this.syllables > 0) this.syllables--;
    else {
      this.many = this.syllables = dice.count(3, 15);
      this.stress = 1;
    }
    if (this.syllables === 0) {
      // The other one has the word now
      this.wait = this.long = dice.between(0.35, 1) + 4 * dice.roll() ** 3;
      return;
    }
    const at = 1 - this.syllables / this.many;
    const strong = dice.roll() < 0.35;
    this.wait = this.long = (dice.between(0.11, 0.2) + (strong ? 0.07 : 0)) / this.brisk;
    [this.to1, this.to2] = dice.pick(VOWELS);
    this.stress = strong ? 1 : dice.between(0.45, 0.8);
    // The voice sinks through a sentence, or rises at the end of a question
    this.toHz = voice * (1.12 - 0.24 * at + (strong ? 0.13 : 0) + dice.between(-0.05, 0.05) + (this.syllables === 1 && dice.roll() < 0.25 ? 0.35 : 0));
    if (dice.roll() < 0.55) this.hush = dice.between(0.3, 1);
  }
}

/** One note of a bird: from which pitch to which, how long, how long the pause after it, and how fast it trills. */
interface Note {
  from: number;
  to: number;
  long: number;
  rest: number;
  loud?: number;
  trill?: number;
}

const again = (n: number, note: (i: number) => Note): Note[] => Array.from({ length: n }, (_, i) => note(i));

/** The birds of Revere's back yards. No two of their songs are the same. */
const SONGS: readonly { often: number; sing: (d: Dice) => Note[] }[] = [
  // A robin: rich phrases, up and down
  {
    often: 4,
    sing: (d) => {
      const notes: Note[] = [];
      for (let phrases = d.count(2, 5); phrases > 0; phrases--) {
        for (let left = d.count(2, 4); left > 0; left--) {
          const hz = d.between(1900, 2900);
          notes.push({ from: hz, to: hz * d.between(0.78, 1.3), long: d.between(0.11, 0.2), rest: left > 1 ? d.between(0.03, 0.08) : d.between(0.35, 0.8) });
        }
      }
      return notes;
    },
  },
  // A house sparrow, which only knows one word
  { often: 5, sing: (d) => { const hz = d.between(3300, 4300); return again(d.count(3, 9), () => ({ from: hz * d.between(0.86, 0.96), to: hz * d.between(1.02, 1.14), long: d.between(0.05, 0.08), rest: d.between(0.18, 0.6), loud: d.between(0.5, 1) })); } },
  // A cardinal: long whistles that fall, then quick ones that rise
  {
    often: 2,
    sing: (d) => {
      const [high, low] = [d.between(3300, 4000), d.between(1700, 2100)];
      return [...again(d.count(2, 3), () => ({ from: high, to: low, long: d.between(0.3, 0.42), rest: 0.12 })), ...again(d.count(4, 9), () => ({ from: low, to: low * 1.5, long: 0.1, rest: 0.07, loud: 0.8 }))];
    },
  },
  // A chickadee: fee-bee
  { often: 2, sing: (d) => { const hz = d.between(3700, 4100); return [{ from: hz, to: hz * 0.97, long: 0.36, rest: 0.09, loud: 0.8 }, { from: hz * 0.84, to: hz * 0.83, long: 0.42, rest: 0.1, loud: 0.7 }]; } },
  // A song sparrow: three clear notes, a buzz and an afterthought
  {
    often: 2,
    sing: (d) => {
      const hz = d.between(3000, 3700);
      return [...again(3, () => ({ from: hz, to: hz * 1.03, long: 0.09, rest: 0.13 })), { from: hz * 1.25, to: hz * 1.18, long: d.between(0.35, 0.6), rest: 0.06, trill: d.between(24, 34), loud: 0.7 }, ...again(d.count(2, 4), () => ({ from: d.between(2600, 4600), to: d.between(2600, 4600), long: 0.06, rest: 0.05, loud: 0.7 }))];
    },
  },
  // A mourning dove, far away
  { often: 1, sing: (d) => { const hz = d.between(470, 540); return [{ from: hz, to: hz * 1.22, long: 0.4, rest: 0.05, loud: 0.8 }, ...again(3, () => ({ from: hz * 1.02, to: hz * 0.97, long: 0.45, rest: 0.22 }))]; } },
];
const OFTEN = SONGS.reduce((sum, { often }) => sum + often, 0);

class Bird implements Voice {
  private readonly notes: Note[];
  private readonly tone: Tone;
  private readonly left: number;
  private readonly right: number;
  private readonly loud: number;
  private i = 0;
  private t = 0;

  constructor(private readonly rate: number, dice: Dice) {
    let at = dice.between(0, OFTEN);
    this.notes = (SONGS.find(({ often }) => (at -= often) <= 0) ?? SONGS[0]).sing(dice);
    this.tone = new Tone(rate);
    const pan = dice.between(-1, 1);
    this.loud = LOUD.bird * dice.between(0.25, 1);
    this.left = leftOf(pan);
    this.right = rightOf(pan);
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { notes, rate, tone } = this;
    for (let i = 0; i < count; i++) {
      const note = notes[this.i];
      if (!note) return false;
      const at = this.t++ / rate / note.long;
      if (at < 1) {
        const swell = Math.sin(Math.PI * at) ** 2 * (note.trill ? 0.5 + 0.5 * Math.sin(this.t * ((Math.PI * 2 * note.trill) / rate)) : 1);
        const y = tone.pure(note.from + (note.to - note.from) * at) * swell * (note.loud ?? 1) * this.loud;
        left[i] += y * this.left;
        right[i] += y * this.right;
        echo[i] += y * 0.7;
      } else if (this.t >= (note.long + note.rest) * rate) {
        this.t = 0;
        this.i++;
      }
    }
    return this.i < notes.length;
  }
}

/** A cricket in the grass: three quick strokes, and again. Each one has its own pace and takes breaks. */
class Cricket {
  private readonly tone: Tone;
  private readonly hz: number;
  private readonly left: number;
  private readonly right: number;
  private pace: number;
  private t = 0;
  private sings: number;
  private level = 0;

  constructor(private readonly rate: number, private readonly dice: Dice, pan: number) {
    this.tone = new Tone(rate);
    this.hz = dice.between(3900, 4700);
    const loud = LOUD.cricket * dice.between(0.35, 1);
    this.left = leftOf(pan) * loud;
    this.right = rightOf(pan) * loud;
    this.pace = dice.between(0.42, 0.72);
    this.sings = dice.between(-8, 20);
  }

  public run({ left, right }: Ears, count: number, many: number): void {
    const { rate, dice } = this;
    this.sings -= count / rate;
    if (this.sings < -14) this.sings = dice.between(12, 50);
    const wanted = this.sings > 0 ? many : 0;
    if (wanted === 0 && this.level < 1e-3) return;
    this.level += (wanted - this.level) * (1 - Math.exp(-count / (0.8 * rate)));
    for (let i = 0; i < count; i++) {
      const at = this.t++ / rate;
      if (at > this.pace) {
        this.t = 0;
        this.pace = clamp(this.pace * dice.between(0.95, 1.05), 0.4, 0.8);
      }
      const stroke = at / 0.042;
      if (stroke >= 3) continue;
      const part = stroke % 1;
      if (part > 0.62) continue;
      const y = this.tone.pure(this.hz * (1 - 0.02 * part)) * Math.sin((Math.PI * part) / 0.62) ** 2 * this.level;
      left[i] += y * this.left;
      right[i] += y * this.right;
    }
  }
}

/** A dog behind some house that has heard something. */
class Dog implements Voice {
  private readonly throat: Tone;
  private readonly one: Sieve;
  private readonly two: Sieve;
  private readonly fence: Sieve;
  private readonly hz: number;
  private readonly left: number;
  private readonly right: number;
  private readonly loud: number;
  private barks: number;
  private t = 0;
  private long = 0.12;
  private rest: number;
  private strong = 1;

  constructor(private readonly rate: number, private readonly dice: Dice) {
    // From a big one to a terrier
    const small = dice.roll();
    this.hz = mix(170, 470, small * small);
    this.throat = new Tone(rate);
    this.one = new Sieve(rate, mix(560, 950, small), 3);
    this.two = new Sieve(rate, mix(1250, 2100, small), 4);
    this.fence = new Sieve(rate, dice.between(1200, 2200), 0.7);
    const pan = dice.between(-1, 1);
    this.loud = LOUD.dog * dice.between(0.3, 1);
    this.left = leftOf(pan) * this.loud;
    this.right = rightOf(pan) * this.loud;
    this.barks = dice.count(2, 7);
    this.rest = dice.between(0.16, 0.5);
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { rate, dice, one, two, fence, throat } = this;
    for (let i = 0; i < count; i++) {
      const at = this.t++ / rate / this.long;
      if (at >= 1 && this.t >= (this.long + this.rest) * rate) {
        this.t = 0;
        if (--this.barks <= 0) return false;
        this.long = dice.between(0.09, 0.17);
        this.strong = dice.between(0.6, 1);
        // Now and then it listens for an answer
        this.rest = dice.roll() < 0.2 ? dice.between(0.8, 1.8) : dice.between(0.14, 0.42);
      }
      const open = at < 1 ? Math.min(1, at * 9) * (1 - at) ** 0.8 * this.strong : 0;
      const x = (throat.buzz(this.hz * (0.8 + 0.75 * Math.sin(Math.PI * Math.min(1, at) ** 0.7))) * 0.8 + dice.noise() * 0.5) * open;
      one.run(x);
      two.run(x);
      fence.run(one.band * 1.2 + two.band * 0.8);
      left[i] += fence.low * this.left;
      right[i] += fence.low * this.right;
      echo[i] += fence.low * this.loud * 1.1;
    }
    return true;
  }
}

/** A siren many streets away, which comes a little closer and is gone again. */
class Siren implements Voice {
  private readonly tone: Tone;
  private readonly far: Sieve;
  private readonly long: number;
  private readonly pan: number;
  private readonly period: number;
  private readonly loud: number;
  private t = 0;

  constructor(private readonly rate: number, dice: Dice) {
    this.tone = new Tone(rate);
    this.far = new Sieve(rate, 950, 0.7);
    this.long = dice.between(13, 26);
    this.pan = dice.between(-1, 1);
    this.period = dice.pick([dice.between(3.6, 5.2), dice.between(3.6, 5.2), dice.between(0.5, 0.8)]);
    this.loud = LOUD.siren * dice.between(0.5, 1);
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { rate, tone, far, long, pan, period } = this;
    const at = this.t / rate / long;
    const swell = Math.sin(Math.PI * clamp(at)) ** 2 * this.loud;
    const where = pan * (1 - 1.3 * at);
    const [l, r] = [leftOf(where) * swell, rightOf(where) * swell];
    for (let i = 0; i < count; i++) {
      const turn = (this.t++ / rate / period) % 1;
      const rise = turn < 0.55 ? turn / 0.55 : 1 - (turn - 0.55) / 0.45;
      far.run(tone.buzz((620 + 760 * rise ** 0.8) * (1.02 - 0.05 * at)));
      left[i] += far.low * l;
      right[i] += far.low * r;
      echo[i] += far.low * swell * 0.9;
    }
    return at < 1;
  }
}

/** The notes of a bell next to the one it is named for, how loud each is and how long it stays. */
const BELL = [[0.5, 0.7, 1], [1, 1, 0.75], [1.19, 0.75, 0.6], [1.5, 0.35, 0.45], [2, 0.9, 0.42], [2.52, 0.3, 0.25], [3.01, 0.32, 0.18], [4.1, 0.22, 0.1]] as const;

class Bells implements Voice {
  private readonly bell: Ringing;
  private readonly tower: Sieve;
  private readonly left: number;
  private readonly right: number;
  private readonly loud: number;
  private wait = 0;
  private readonly every: number;

  constructor(private readonly rate: number, private readonly dice: Dice, private strikes: number, near: number, pan: number) {
    this.bell = new Ringing(rate, BELL.length);
    BELL.forEach(([times, , stays], i) => this.bell.tune(i, 349 * times, 9 * stays));
    this.tower = new Sieve(rate, 700 + 2300 * near, 0.7);
    this.loud = LOUD.bell * near;
    this.left = leftOf(pan) * this.loud;
    this.right = rightOf(pan) * this.loud;
    this.every = 2.4 * rate;
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { bell, tower, dice } = this;
    for (let i = 0; i < count; i++) {
      if (this.wait-- <= 0 && this.strikes > 0) {
        this.strikes--;
        // After the last one it only has to ring out
        this.wait = this.strikes > 0 ? this.every * dice.between(0.985, 1.015) : 10 * this.rate;
        const strong = dice.between(0.85, 1) * 0.4;
        BELL.forEach(([, loud], k) => bell.knock(k, loud * strong));
      }
      tower.run(bell.next());
      left[i] += tower.low * this.left;
      right[i] += tower.low * this.right;
      echo[i] += tower.low * this.loud * 0.6;
    }
    return this.strikes > 0 || this.wait > 0;
  }
}

/** Point of Pines: ropes that slap against hollow masts in the wind, and further out a bell buoy that rolls in the waves. */
class Harbor {
  public masts = 0;
  public buoy = 0;
  private readonly ropes: { ring: Ringing; in: number; taps: number; left: number; right: number }[];
  private readonly bell: Ringing;
  private readonly mist: Sieve;
  private in = 1;
  private rolls = 0;

  constructor(private readonly rate: number, private readonly dice: Dice) {
    this.ropes = [-0.6, 0.1, 0.7].map((pan) => {
      const ring = new Ringing(rate, 3);
      const hz = dice.between(1250, 2300);
      [1, 2.76, 5.4].forEach((times, i) => ring.tune(i, hz * times, 0.34 / (1 + i * 1.4)));
      return { ring, in: dice.between(0, 4), taps: 0, left: leftOf(pan) * dice.between(0.4, 1), right: rightOf(pan) * dice.between(0.4, 1) };
    });
    this.bell = new Ringing(rate, 4);
    [[1, 2.6], [2.1, 1.7], [2.9, 1.1], [4.3, 0.5]].forEach(([times, stays], i) => this.bell.tune(i, 587 * times, stays));
    this.mist = new Sieve(rate, 1500, 0.7);
  }

  public run({ left, right, echo }: Ears, count: number, gust: number): void {
    const { dice, rate, bell, mist } = this;
    const seconds = count / rate;
    if (this.masts > 0.01) {
      for (const rope of this.ropes) {
        if ((rope.in -= seconds) <= 0) {
          if (rope.taps <= 0) rope.taps = dice.count(1, 3 + Math.round(5 * gust));
          rope.taps--;
          const strong = this.masts * LOUD.mast * dice.between(0.3, 1) * (0.4 + 0.8 * gust);
          for (let k = 0; k < 3; k++) rope.ring.knock(k, strong / (1 + k));
          rope.in = rope.taps > 0 ? dice.between(0.16, 0.5) : dice.between(0.8, 5.5) * (1.4 - gust);
        }
        for (let i = 0; i < count; i++) {
          const y = rope.ring.next();
          left[i] += y * rope.left;
          right[i] += y * rope.right;
          echo[i] += y * 0.3;
        }
      }
    }
    if (this.buoy > 0.01) {
      if ((this.in -= seconds) <= 0) {
        if (this.rolls <= 0) this.rolls = dice.count(1, 4);
        this.rolls--;
        const strong = this.buoy * LOUD.buoy * dice.between(0.35, 1);
        [1, 0.6, 0.45, 0.25].forEach((loud, k) => bell.knock(k, loud * strong));
        this.in = this.rolls > 0 ? dice.between(0.7, 1.9) : dice.between(3, 9);
      }
      for (let i = 0; i < count; i++) {
        mist.run(bell.next());
        left[i] += mist.low * 0.55;
        right[i] += mist.low * 0.8;
        echo[i] += mist.low * 0.5;
      }
    }
  }
}

/** The brakes of a bus: a short squeal, then the air that is let out. */
class AirBrake implements Voice {
  private readonly tone: Tone;
  private readonly valve: Sieve;
  private readonly far: Sieve;
  private readonly left: number;
  private readonly right: number;
  private readonly squeals: number;
  private readonly blows: number;
  private readonly again: number;
  private t = 0;

  constructor(private readonly rate: number, private readonly dice: Dice, near: number, pan: number) {
    this.tone = new Tone(rate);
    this.valve = new Sieve(rate, dice.between(2600, 3800), 0.5);
    this.far = new Sieve(rate, 900 + 6000 * near, 0.7);
    const loud = LOUD.air * near;
    this.left = leftOf(pan) * loud;
    this.right = rightOf(pan) * loud;
    this.squeals = dice.between(0.2, 0.5);
    this.blows = dice.between(0.22, 0.5);
    this.again = dice.roll() < 0.5 ? dice.between(0.5, 0.9) : 9;
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { rate, tone, valve, far, dice, squeals, blows, again } = this;
    for (let i = 0; i < count; i++) {
      const t = this.t++ / rate;
      const squeal = t < squeals ? Math.sin((Math.PI * t) / squeals) ** 2 * 0.05 : 0;
      const puff = (from: number, long: number) => (t < from ? 0 : Math.min(1, (t - from) * 90) * (t < from + long ? 1 : Math.exp((from + long - t) * 11)));
      valve.run(dice.noise());
      far.run((valve.band + valve.high * 0.4) * (puff(squeals, blows) + 0.6 * puff(squeals + blows + again, 0.08)) + tone.pure(1870 + 60 * t) * squeal);
      left[i] += far.low * this.left;
      right[i] += far.low * this.right;
      echo[i] += far.low * (this.left + this.right) * 0.25;
    }
    return this.t / rate < squeals + blows + 0.7 + (again < 2 ? again + 0.4 : 0);
  }
}

/** The lift at the back of a garbage truck: the pump works while the cart goes up, it bangs against the stop, what is in it falls out, and it comes down again. As long as in pickupMoves.ts. */
class Tipper implements Voice {
  private readonly pump: Tone;
  private readonly wheel: Tone;
  private readonly hollow: Tone;
  private readonly body: Sieve;
  private readonly trash: Sieve;
  private readonly far: Sieve;
  private readonly left: number;
  private readonly right: number;
  private readonly bangs: number[];
  private t = 0;

  constructor(private readonly rate: number, private readonly dice: Dice, near: number, pan: number) {
    this.pump = new Tone(rate);
    this.wheel = new Tone(rate);
    this.hollow = new Tone(rate);
    this.body = new Sieve(rate, 620, 0.6);
    this.trash = new Sieve(rate, 1500, 0.8);
    this.far = new Sieve(rate, 700 + 5200 * near, 0.7);
    const loud = LOUD.tip * near;
    this.left = leftOf(pan) * loud;
    this.right = rightOf(pan) * loud;
    this.bangs = [0.18, 1.4, 1.62, 1.84, 3.2].map((at) => at + dice.between(-0.03, 0.03));
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { rate, pump, wheel, hollow, body, trash, far, dice, bangs } = this;
    for (let i = 0; i < count; i++) {
      const t = this.t++ / rate;
      const during = (from: number, to: number): number => Math.max(0, Math.min(1, (t - from) * 9, (to - t) * 7));
      const [up, down] = [during(0.2, 1.4), during(2.1, 3.2)];
      // The pump strains on the way up, and only lets the oil back on the way down
      const hz = 148 + 26 * up * Math.min(1, t) - 40 * down;
      body.run(pump.buzz(hz) * (0.5 * up + 0.16 * down) + wheel.buzz(hz * 3.98) * 0.16 * up + dice.noise() * (0.05 * up + 0.2 * down));
      let bang = 0;
      let rush = 0;
      for (const at of bangs) if (t > at) {
        const since = t - at;
        bang += Math.exp(-since * 26) * Math.min(1, since * 900);
        rush += Math.exp(-since * 55);
      }
      const falls = during(1.2, 2.2) ** 2;
      trash.run(dice.noise());
      far.run(body.band * 0.8 + body.low * 0.25 + hollow.pure(172) * bang * 0.75 + trash.band * (rush * 0.5 + falls * 0.34 * (0.6 + 0.4 * Math.sin(t * 37) * Math.sin(t * 23))));
      left[i] += far.low * this.left;
      right[i] += far.low * this.right;
      echo[i] += far.low * (this.left + this.right) * 0.2;
    }
    return this.t / rate < 3.7;
  }
}

/** One step of somebody on foot: heel and toe on a sidewalk, a rustle in the grass, a push and a slide in sand. */
class Footstep implements Voice {
  private readonly one: Sieve;
  private readonly two: Sieve;
  private readonly hz: number;
  private readonly toe: number;
  private readonly loud: number;
  private readonly tilt: number;
  private readonly tone: Tone;
  private t = 0;

  constructor(private readonly rate: number, private readonly dice: Dice, private readonly on: Ground, hard: number) {
    const [low, high] = on === 'hard' ? [900, 1700] : on === 'grass' ? [1700, 2900] : [650, 1200];
    this.one = new Sieve(rate, dice.between(low, high), on === 'hard' ? 0.9 : 0.55);
    this.two = new Sieve(rate, dice.between(low, high) * 0.8, 0.6);
    this.tone = new Tone(rate);
    this.hz = dice.between(82, 128);
    this.toe = dice.between(0.07, 0.11) * (1.3 - 0.5 * hard);
    this.loud = LOUD.step * (0.45 + 0.55 * hard) * dice.between(0.7, 1.1);
    this.tilt = dice.between(-0.12, 0.12);
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { rate, dice, on, one, two, toe } = this;
    for (let i = 0; i < count; i++) {
      const t = this.t++ / rate;
      const later = t - toe;
      const x = dice.noise();
      let y: number;
      if (on === 'hard') {
        one.run(x * Math.min(1, t * 1500) * Math.exp(-t * 130));
        two.run(later > 0 ? x * Math.min(1, later * 900) * Math.exp(-later * 90) : 0);
        y = one.band * 0.9 + two.band * 0.45 + this.tone.pure(this.hz) * Math.min(1, t * 500) * Math.exp(-t * 42) * 0.22;
      } else if (on === 'grass') {
        one.run(x * Math.min(1, t * 80) * Math.exp(-t * 30));
        two.run(later > 0 ? x * Math.min(1, later * 60) * Math.exp(-later * 26) : 0);
        y = one.band * 0.42 + two.band * 0.3;
      } else {
        one.run(x * Math.min(1, t * 45) * Math.exp(-t * 19));
        two.run(later > 0 ? x * Math.min(1, later * 28) * Math.exp(-later * 15) : 0);
        y = one.band * 0.5 + two.band * 0.45;
      }
      y *= this.loud;
      left[i] += y * (0.75 - this.tilt);
      right[i] += y * (0.75 + this.tilt);
      echo[i] += y * 0.12;
    }
    return this.t < rate * 0.42;
  }
}

/** Echo of the houses across the street: when it comes back (s) and how much of it. */
const BACK = [[0.061, 0.3, 0.12], [0.113, 0.12, 0.26], [0.197, 0.18, 0.1], [0.331, 0.06, 0.1]] as const;

/**
 * Everything that is heard besides the engine, the radio and the games at the courts, put together from what it is told.
 * Costs next to nothing while there is nothing to hear.
 */
export class CityMix {
  private readonly dice: Dice;
  /** The city goes through the windows of the car, crashes and steps do not. */
  private readonly outside: Ears;
  private readonly close: Ears;
  private readonly around: Around = { ...SILENCE };
  private readonly cars: CarVoice[];
  private readonly roads: FarRoads;
  private readonly air: Air;
  private readonly talkers: Talker[];
  private readonly crickets: Cricket[];
  private readonly harbor: Harbor;
  private readonly scrape: ScrapeVoice;
  private crashes: CrashVoice[] = [];
  /** The recordings of crashes (crashClips.ts), once they have arrived. */
  private reel: Float32Array | null = null;
  private closeBy: Voice[] = [];
  private singles: Voice[] = [];
  private birds: Bird[] = [];
  private people = 0;
  private readonly windows: Sieve[];
  private shut = 0;
  private readonly held: Float32Array;
  private readonly mask: number;
  private heldAt = 0;
  private dull = 0;
  private few = false;
  private on = true;
  private level = 1;
  /** Seconds until the next bird, dog and siren, if there are any. */
  private readonly due: { birds: number; dogs: number; sirens: number };

  constructor(private readonly rate: number, seed?: number) {
    const dice = (this.dice = new Dice(seed));
    const ears = (): Ears => ({ left: new Float32Array(PIECE), right: new Float32Array(PIECE), echo: new Float32Array(PIECE) });
    this.outside = ears();
    this.close = ears();
    this.cars = [0, 1, 2, 3].map(() => new CarVoice(rate, new Dice(dice.roll() * 1e9)));
    this.roads = new FarRoads(rate, dice);
    this.air = new Air(rate, dice);
    this.talkers = [-0.8, 0.5, -0.2, 0.9, 0.15, -0.5].map((place) => new Talker(rate, dice, place));
    this.crickets = [-0.8, 0.6, 0].map((pan) => new Cricket(rate, dice, pan));
    this.harbor = new Harbor(rate, dice);
    this.scrape = new ScrapeVoice(rate, dice);
    this.windows = [0, 1].map(() => new Sieve(rate, 15000, 0.7));
    const size = 2 ** Math.ceil(Math.log2(rate * 0.36));
    this.held = new Float32Array(size);
    this.mask = size - 1;
    this.due = { birds: dice.between(1, 6), dogs: dice.between(10, 50), sirens: dice.between(90, 500) };
  }

  public hear(word: CityWord): void {
    const { rate, dice } = this;
    if ('around' in word) Object.assign(this.around, word.around);
    else if ('cars' in word) this.cars.forEach((voice, i) => voice.tell(word.cars[i]));
    else if ('few' in word) this.few = word.few;
    else if ('on' in word) this.turn(word.on);
    else if ('reel' in word) this.reel = word.reel;
    else if (!this.on) return;
    else if ('hit' in word) {
      this.crashes.push(new CrashVoice(word.hit, rate, dice, this.reel));
      // Whatever was before that is drowned out
      if (this.crashes.length > (this.few ? 2 : 3)) this.crashes[0].end();
    } else if ('scrape' in word) this.scrape.tell(word.scrape);
    else if ('step' in word) this.closeBy.push(new Footstep(rate, dice, word.step, word.hard));
    else if ('bells' in word) this.singles.push(new Bells(rate, dice, word.bells, word.near, word.pan));
    else if ('air' in word) this.singles.push(new AirBrake(rate, dice, word.air, word.pan));
    else if ('tip' in word) this.singles.push(new Tipper(rate, dice, word.tip, word.pan));
  }

  private turn(on: boolean): void {
    this.on = on;
    if (on) return;
    Object.assign(this.around, SILENCE);
    for (const car of this.cars) car.tell(undefined);
    this.scrape.tell(null);
  }

  public fill(left: Float32Array, right: Float32Array): void {
    for (let from = 0; from < left.length; from += PIECE) this.piece(left, right, from, Math.min(PIECE, left.length - from));
  }

  private piece(left: Float32Array, right: Float32Array, from: number, count: number): void {
    const { rate, outside, close, around, dice, held, mask, windows } = this;
    if (!this.on && this.level < 1e-4) {
      // Switched off: whatever was still ringing is forgotten
      this.level = 0;
      this.crashes.length = this.closeBy.length = this.singles.length = this.birds.length = 0;
      held.fill(0);
      left.fill(0, from, from + count);
      right.fill(0, from, from + count);
      return;
    }
    for (const { left: l, right: r, echo } of [outside, close]) {
      l.fill(0);
      r.fill(0);
      echo.fill(0);
    }
    const seconds = count / rate;

    this.cars.forEach((car) => car.run(outside, count));
    this.roads.level = around.roads;
    this.roads.run(outside, count);
    this.air.wind = around.wind;
    this.air.leaves = around.leaves;
    this.air.dry = around.dry;
    this.air.run(outside, count);
    this.people += (around.people - this.people) * (1 - Math.exp(-seconds / 0.9));
    if (this.people > 2e-3) {
      // The more people, the more of them talk at once
      const most = this.few ? 3 : this.talkers.length;
      const many = Math.min(most, 1.2 + this.people * most);
      for (let i = 0; i < many; i++) this.talkers[i].run(outside, count, LOUD.people * this.people * Math.min(1, many - i));
    }
    for (let i = this.few ? 1 : 0; i < this.crickets.length; i++) this.crickets[i].run(outside, count, around.crickets);
    this.harbor.masts = around.masts;
    this.harbor.buoy = around.buoy;
    this.harbor.run(outside, count, this.air.strength);
    this.chance(seconds);
    this.birds = this.birds.filter((bird) => bird.run(outside, count));
    this.singles = this.singles.filter((voice) => voice.run(outside, count));

    this.crashes = this.crashes.filter((crash) => crash.run(close, count));
    this.closeBy = this.closeBy.filter((step) => step.run(close, count));
    this.scrape.run(close, count, this.reel);

    // Through the windows of a car the city is dull and quiet
    this.shut += (around.shut - this.shut) * (1 - Math.exp(-seconds / 0.25));
    const open = 1 - this.shut;
    for (const sieve of windows) sieve.tune(650 * 23 ** open, 0.7);
    const heard = mix(0.62, 1, open);
    const step = 1 - Math.exp(-1 / (0.05 * rate));
    const to = this.on ? 1 : 0;
    for (let i = 0; i < count; i++) {
      this.level += (to - this.level) * step;
      let l = outside.left[i];
      let r = outside.right[i];
      this.dull += (outside.echo[i] + close.echo[i] - this.dull) * 0.32;
      held[this.heldAt] = this.dull;
      for (let k = 0; k < BACK.length; k++) {
        const y = held[(this.heldAt - ((BACK[k][0] * rate) | 0)) & mask];
        l += y * BACK[k][1];
        r += y * BACK[k][2];
      }
      this.heldAt = (this.heldAt + 1) & mask;
      windows[0].run(l);
      windows[1].run(r);
      left[from + i] = soft((windows[0].low * heard + close.left[i]) * this.level);
      right[from + i] = soft((windows[1].low * heard + close.right[i]) * this.level);
    }
    // Numbers too small to hear would make some chips slow
    if (Math.abs(this.dull) < 1e-15) this.dull = dice.noise() * 1e-12;
  }

  /** Birds, dogs and sirens are heard when they feel like it. */
  private chance(seconds: number): void {
    const { around, due, dice, rate } = this;
    if (around.birds > 0.02 && (due.birds -= seconds * around.birds) <= 0) {
      due.birds = dice.between(1.2, 9);
      if (this.birds.length < (this.few ? 1 : 2)) this.birds.push(new Bird(rate, dice));
    }
    if (around.dogs > 0.02 && (due.dogs -= seconds * around.dogs) <= 0) {
      due.dogs = dice.between(35, 170);
      this.singles.push(new Dog(rate, dice));
    }
    if (around.sirens > 0.02 && (due.sirens -= seconds * around.sirens) <= 0) {
      due.sirens = dice.between(300, 900);
      this.singles.push(new Siren(rate, dice));
    }
  }
}

/** Leaves everything as it is up to about half of what a speaker can do, and never goes past it. */
function soft(x: number): number {
  const a = Math.abs(x);
  if (a < 0.4) return x;
  return Math.sign(x) * (0.4 + 0.35 * Math.tanh((a - 0.4) / 0.35));
}
