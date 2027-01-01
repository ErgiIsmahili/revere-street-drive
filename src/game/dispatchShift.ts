import { CALL_SPECS, dispatchReward, RADIO_LINES, type CallSpec } from '../data/dispatchCalls';
import { MONEY } from '../data/money';
import type { RoadData } from '../data/revereCity';
import { DispatchSuspect, pickSuspectSpawn, type SuspectSpawn, type SuspectStep } from './dispatchSuspect';
import type { StreetNetwork } from './streetNetwork';

/**
 * A Revere PD patrol shift: going on duty in the police cruiser, answering radio callouts,
 * chasing fleeing suspects, landing PITs / box-ins, and earning bust rewards.
 * Pure logic (no three.js or DOM), checked headlessly by `npm run verify:dispatch`.
 */

export type DispatchStage = 'offline' | 'looking' | 'offer' | 'pursuit';

export interface SuspectCatalogCar {
  id: string;
  name: string;
  paints: readonly number[];
  paintName(paint: number): string;
}

export interface DispatchCall {
  spec: CallSpec;
  carId: string;
  carName: string;
  paint: number;
  /** Capitalized color word, e.g. "Red". */
  paintLabel: string;
  /** Full description, e.g. "Red Toyota Corolla". */
  vehicleLabel: string;
  /** Radio callout description. */
  line: string;
  spawn: SuspectSpawn;
  /** Distance when called in (m). */
  away: number;
  basePay: number;
}

export interface DispatchReceipt {
  outcome: 'busted' | 'escaped';
  code: string;
  title: string;
  vehicleLabel: string;
  street: string;
  elapsed: number;
  pits: number;
  base: number;
  quick: number;
  streakBonus: number;
  total: number;
  streak: number;
  radio: string;
}

export interface OfficerNow {
  on: 'car' | 'foot' | 'train';
  x: number;
  z: number;
  heading: number;
  speed: number;
  vehicle: string;
  siren: boolean;
  /** True while racing, in Garage, or carrying a Midnight Ride passenger. */
  engaged: boolean;
}

export interface DispatchGame {
  go(place: { name: string; x: number; z: number }): void;
  moveGps(x: number, z: number): void;
  stopGps(): void;
  turnSirenOn(): void;
  earn(total: number, streak: number): void;
  sound(which: 'callout' | 'pit' | 'bust' | 'escaped'): void;
  onPit?(x: number, y: number, z: number, vx: number, vz: number, force: number): void;
  note(text: string): void;
}

/** Seconds to respond to an incoming callout. */
export const DISPATCH_ANSWER = 15;
/** Ignored calls before unit is automatically set off duty. */
const IGNORED_LIMIT = 4;
/** Seconds a radio line stays on the HUD card. */
const RADIO_HOLD = 4.6;
/** Grace period (s) if officer steps out of the cruiser mid-pursuit. */
const OUT_OF_CRUISER_LIMIT = 15;
/** How often the GPS route refreshes to track the fleeing suspect (s). */
const GPS_REFRESH = 1.6;

const pick = <T>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length)];
const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : '');

export class DispatchShift {
  public stage: DispatchStage = 'offline';
  public call: DispatchCall | null = null;
  public suspect: DispatchSuspect | null = null;
  public receipt: DispatchReceipt | null = null;
  /** Seconds left to answer an offer. */
  public answer = 0;
  /** Current shift streak of consecutive busts. */
  public streak = 0;
  /** Goes off duty once the active pursuit finishes. */
  public lastOne = false;
  /** Active radio chatter line for the HUD card. */
  public radio = '';
  /** Last frame's suspect interaction step (push vector, distance, PIT). */
  public lastStep: SuspectStep = { pit: false, pitForce: 0, pushX: 0, pushZ: 0, boxing: false, distance: Infinity };

  private now!: OfficerNow;
  private wait = 0;
  private ignored = 0;
  private radioLeft = 0;
  private gpsIn = 0;
  private outTime = 0;
  private boxingChatterIn = 0;
  private lastKind = '';

  private readonly getNetwork: () => StreetNetwork;

  constructor(
    private readonly game: DispatchGame,
    network: StreetNetwork | (() => StreetNetwork),
    private readonly roads: readonly RoadData[],
    private readonly fleet: readonly SuspectCatalogCar[],
    private readonly random: () => number = Math.random
  ) {
    this.getNetwork = typeof network === 'function' ? network : () => network;
  }

  public get online(): boolean {
    return this.stage !== 'offline' && !this.lastOne;
  }

  public get pursuing(): boolean {
    return this.stage === 'pursuit' && this.suspect !== null;
  }

  public goOnDuty(): void {
    this.lastOne = false;
    this.ignored = 0;
    if (this.stage === 'offline') {
      this.stage = 'looking';
      this.wait = 2.2 + this.random() * 2;
    }
  }

  public goOffDuty(): void {
    if (this.pursuing) {
      this.lastOne = true;
    } else {
      this.rest();
    }
  }

  /** Accepts the offered callout and launches a live pursuit. */
  public accept(): void {
    if (this.stage !== 'offer' || !this.call) return;
    if (this.now && this.now.vehicle !== 'cruiser') {
      this.game.note('Get in your Police cruiser to respond.');
      return;
    }
    const call = this.call;
    this.stage = 'pursuit';
    this.ignored = 0;
    this.receipt = null;
    this.outTime = 0;
    this.gpsIn = GPS_REFRESH;
    this.boxingChatterIn = 3;
    this.suspect = new DispatchSuspect(this.getNetwork(), this.roads, call.spec, call.spawn, this.random);
    this.game.turnSirenOn();
    this.game.go({ name: `${call.spec.code} · ${call.vehicleLabel}`, x: this.suspect.x, z: this.suspect.z });
    this.say(pick(RADIO_LINES.accepted, this.random));
  }

  /** Passes on the current callout and returns to patrol. */
  public pass(): void {
    if (this.stage !== 'offer') return;
    this.ignored = 0;
    this.call = null;
    this.stage = 'looking';
    this.wait = 2.5 + this.random() * 2.5;
  }

  /** Calls off an active pursuit (resets shift streak). */
  public abort(): void {
    if (this.stage !== 'pursuit' && this.stage !== 'offer') return;
    const wasPursuit = this.stage === 'pursuit';
    this.game.stopGps();
    this.suspect = null;
    this.call = null;
    this.lastStep = { pit: false, pitForce: 0, pushX: 0, pushZ: 0, boxing: false, distance: Infinity };
    if (wasPursuit) {
      this.streak = 0;
      this.game.note('Pursuit called off. Returning to patrol.');
    }
    if (this.lastOne) this.rest();
    else {
      this.stage = 'looking';
      this.wait = 3.5 + this.random() * 2.5;
    }
  }

  /** Player teleported / fast-traveled. */
  public jumped(): void {
    if (this.stage === 'looking') {
      this.wait = Math.max(this.wait, 2.5);
    } else if (this.stage === 'offer') {
      this.call = null;
      this.stage = 'looking';
      this.wait = 2.5;
    } else if (this.stage === 'pursuit') {
      this.abort();
    }
  }

  public update(dt: number, now: OfficerNow): void {
    this.now = now;
    this.lastStep = { pit: false, pitForce: 0, pushX: 0, pushZ: 0, boxing: false, distance: Infinity };
    if (this.radio && (this.radioLeft -= dt) <= 0) this.radio = '';

    if (this.stage === 'looking') this.updateLooking(dt, now);
    else if (this.stage === 'offer') this.updateOffer(dt, now);
    else if (this.stage === 'pursuit') this.updatePursuit(dt, now);
  }

  private rest(): void {
    this.game.stopGps();
    this.stage = 'offline';
    this.call = null;
    this.suspect = null;
    this.lastOne = false;
    this.streak = 0;
    this.answer = 0;
  }

  private say(line: string): void {
    this.radio = line;
    this.radioLeft = RADIO_HOLD;
  }

  private updateLooking(dt: number, now: OfficerNow): void {
    if (now.engaged || now.on !== 'car' || now.vehicle !== 'cruiser') return;
    if ((this.wait -= dt) > 0) return;

    const call = this.makeCall(now);
    if (!call) {
      this.wait = 1.5;
      return;
    }
    this.call = call;
    this.stage = 'offer';
    this.answer = DISPATCH_ANSWER;
    this.game.sound('callout');
  }

  private updateOffer(dt: number, now: OfficerNow): void {
    if (now.engaged || now.vehicle !== 'cruiser') {
      this.call = null;
      this.stage = 'looking';
      this.wait = 2.5;
      return;
    }
    if ((this.answer -= dt) > 0) return;

    this.call = null;
    this.ignored++;
    if (this.ignored >= IGNORED_LIMIT) {
      this.rest();
      this.game.note('Revere PD Dispatch set you off duty after missed calls.');
    } else {
      this.stage = 'looking';
      this.wait = 4 + this.random() * 3;
    }
  }

  private updatePursuit(dt: number, now: OfficerNow): void {
    const { suspect, call } = this;
    if (!suspect || !call) {
      this.abort();
      return;
    }

    if (now.engaged) {
      this.abort();
      return;
    }

    // Check if officer left the cruiser mid-chase
    if (now.on !== 'car' || now.vehicle !== 'cruiser') {
      this.outTime += dt;
      if (this.outTime >= OUT_OF_CRUISER_LIMIT) {
        this.finishPursuit('escaped');
        return;
      }
    } else {
      this.outTime = 0;
    }

    const step = suspect.update(dt, {
      x: now.x,
      z: now.z,
      heading: now.heading,
      speed: now.speed,
      siren: now.siren,
      onCar: now.on === 'car' && now.vehicle === 'cruiser',
    });
    this.lastStep = step;

    if (step.pit) {
      this.game.sound('pit');
      const svx = Math.sin(suspect.heading) * suspect.speed;
      const svz = -Math.cos(suspect.heading) * suspect.speed;
      this.game.onPit?.(suspect.x, suspect.y + 0.55, suspect.z, svx, svz, step.pitForce);
      this.say(pick(RADIO_LINES.pit, this.random));
    } else if (step.boxing && (this.boxingChatterIn -= dt) <= 0 && !this.radio) {
      this.boxingChatterIn = 7;
      this.say(pick(RADIO_LINES.boxing, this.random));
    }

    if (suspect.stopped) {
      this.finishPursuit('busted');
      return;
    }
    if (suspect.escaped) {
      this.finishPursuit('escaped');
      return;
    }

    // Keep GPS line tracking the fleeing suspect
    if ((this.gpsIn -= dt) <= 0) {
      this.gpsIn = GPS_REFRESH;
      this.game.moveGps(suspect.x, suspect.z);
    }
  }

  private finishPursuit(outcome: 'busted' | 'escaped'): void {
    const { suspect, call } = this;
    this.game.stopGps();
    if (!suspect || !call) {
      this.rest();
      return;
    }

    if (outcome === 'busted') {
      this.streak++;
      const pay = dispatchReward(call.spec.kind, suspect.elapsed, this.streak);
      const radio = pick(RADIO_LINES.busted, this.random);
      this.receipt = {
        outcome: 'busted',
        code: call.spec.code,
        title: call.spec.title,
        vehicleLabel: call.vehicleLabel,
        street: suspect.street,
        elapsed: Math.round(suspect.elapsed),
        pits: suspect.pits,
        base: pay.base,
        quick: pay.quick,
        streakBonus: pay.streakBonus,
        total: pay.total,
        streak: this.streak,
        radio,
      };
      this.game.earn(pay.total, this.streak);
      this.game.sound('bust');
    } else {
      this.streak = 0;
      const radio = pick(RADIO_LINES.escaped, this.random);
      this.receipt = {
        outcome: 'escaped',
        code: call.spec.code,
        title: call.spec.title,
        vehicleLabel: call.vehicleLabel,
        street: suspect.street,
        elapsed: Math.round(suspect.elapsed),
        pits: suspect.pits,
        base: 0,
        quick: 0,
        streakBonus: 0,
        total: 0,
        streak: 0,
        radio,
      };
      this.game.sound('escaped');
    }

    this.call = null;
    if (this.lastOne) {
      this.stage = 'offline';
      this.lastOne = false;
      this.streak = 0;
    } else {
      this.stage = 'looking';
      this.wait = outcome === 'busted' ? 5.5 + this.random() * 2.5 : 4 + this.random() * 2.5;
    }
    // Keep the stopped suspect visible briefly if busted, clear immediately if escaped
    if (outcome === 'escaped') this.suspect = null;
  }

  /** Builds a fresh callout near the officer using Revere's real street network. */
  private makeCall(now: OfficerNow): DispatchCall | null {
    const spawn = pickSuspectSpawn(this.getNetwork(), this.roads, now, this.random);
    if (!spawn) return null;

    // Avoid repeating the exact same callout type twice in a row
    const pool = CALL_SPECS.filter((c) => c.kind !== this.lastKind);
    const spec = pick(pool.length > 0 ? pool : CALL_SPECS, this.random);
    this.lastKind = spec.kind;

    const matchingCars = this.fleet.filter((f) => spec.cars.includes(f.id));
    const car = pick(matchingCars.length > 0 ? matchingCars : this.fleet, this.random);
    const paint = pick(car.paints, this.random);
    const paintLabel = cap(car.paintName(paint)) || 'Dark';
    const vehicleLabel = `${paintLabel} ${car.name}`;

    return {
      spec,
      carId: car.id,
      carName: car.name,
      paint,
      paintLabel,
      vehicleLabel,
      line: pick(spec.calls, this.random),
      spawn,
      away: Math.round(Math.hypot(spawn.x - now.x, spawn.z - now.z)),
      basePay: MONEY.dispatch.base[spec.kind],
    };
  }
}
