import '../styles/rides.css';
import { vehicleInfo } from '../data/vehicles';
import { CAR_BODIES } from './carModels';
import type { Feature, GameContext } from './context';
import type { GpsPlace } from './gpsGuide';
import { isShortcut, isTyping } from './inputManager';
import { characterOf } from './looks';
import { seatsOf } from './measureCar';
import { Passengers } from './passengers';
import { curbSide } from './curbs';
import { RideApp } from './rideApp';
import { RideCard, midSentence, type Coach } from './rideCard';
import { RideMark } from './rideMarks';
import type { Seat } from './rideParty';
import { RideRequests, type RideStop, type WrittenStop } from './rideRequests';
import { RideShift, type DriverNow, type GuideStep, type RideGame } from './rideShift';

export interface MidnightRide extends Feature {
  /** Works out where people can wait. Takes a moment, so call it when nothing is moving. */
  prepare(): void;
  /** Puts a particular ride on offer, for the tutorial. Resolves when it is paid, or false if it was given up. */
  guide(ride: GuidedRide): Promise<boolean>;
  /** A passenger is waiting or aboard. */
  readonly busy: boolean;
  /** Has the passenger of a written ride say something. */
  say(line: string): void;
  /** What a written ride shows on the card besides. Change it at any time. */
  readonly coach: Coach;
  /** Calls a written ride off. */
  stopGuiding(): void;
  /** Hears that the player wants to do the first ride again. */
  onReplay(hear: () => void): void;
}

/** A ride that goes the way it was written, instead of one made up on the spot. */
export interface GuidedRide {
  rider: { name: string; person: string; shirt?: string };
  from: WrittenStop;
  /** Stops on the way, then the last one. */
  to: WrittenStop[];
  /** Said on getting in. */
  hello: string;
  /** Leave it out for the usual fare. */
  pays?: number;
  /** Hears how far it has come. */
  onStep?: (step: GuideStep) => void;
}

/** The dot on the map for whoever is waiting. */
const DOT = '#ffb347';
/** Parked cars this close are in the way of someone at the curb (m). */
const PARKED_ROOM = 0.95;

/** Midnight Ride: pick people up, drive them where they are going, and get paid. */
export function mountMidnightRide(ctx: GameContext): MidnightRide {
  const { gps, car, profile, world, audio } = ctx;

  /** Nobody can stand at a spot in a wall, or squeezed against a parked car. */
  const blocked = (x: number, z: number): boolean => {
    if (world.collider.touches(x, z, 0.35)) return true;
    return world.parkedCars.some((p) => {
      const [dx, dz] = [p.x - x, p.z - z];
      if (Math.abs(dx) > 5 || Math.abs(dz) > 5) return false;
      const along = Math.abs(dx * Math.sin(p.heading) - dz * Math.cos(p.heading));
      const side = Math.abs(dx * Math.cos(p.heading) + dz * Math.sin(p.heading));
      return Math.hypot(Math.max(0, along - 2.3), Math.max(0, side - 0.95)) < PARKED_ROOM;
    });
  };

  /** Kept for passengers, in the car or on the way to it. Friends sit elsewhere. */
  let kept: number[] = [];
  ctx.others.along.otherSeats = () => kept;
  /** Seats for so many passengers, the front one first, and where one gets into each. */
  const seats = (people: number): Seat[] => {
    const id = car.getModelId();
    const friends = [...ctx.others.along.seats.taken];
    kept = [];
    for (let seat = 1; seat < (vehicleInfo(id)?.seats ?? 1) && kept.length < people; seat++) if (!friends.includes(seat)) kept.push(seat);
    // Everybody in the back gets in by the same door
    return kept.map((seat) => ({ seat, back: seatsOf(id)?.seats[Math.min(seat, 2)]?.[2] ?? 0.4, side: CAR_BODIES[id].width / 2 + 0.4 }));
  };

  /** Where the GPS was sent last. */
  let going: { place: GpsPlace; stop: GpsPlace } | null = null;
  const game: RideGame = {
    go: (stop, autopilot) => {
      going = { place: { name: midSentence(stop.name), x: stop.x, z: stop.z }, stop };
      return gps.goToPlace(going.place, autopilot, true);
    },
    stopGoing: (stop) => going?.stop === stop && gps.place() === going.place && gps.stop(),
    blocked,
    seats,
    player: () => profile.me.look.person,
    earn: (fare, tip, gift) => {
      profile.earn(fare, gift ? 'tutorial' : 'ride');
      profile.earn(tip, 'tip');
      const { count, earned } = profile.me.rides;
      if (!gift) profile.change({ rides: { count: count + 1, earned: earned + fare + tip } });
    },
    sound: (which) => (which === 'ping' ? audio.playPing() : which === 'cash' ? audio.playCash() : car.isTwoWheeler() || audio.playDoor()),
    note: (text) => ctx.toast(text, 3.5),
  };
  const requests = new RideRequests(gps, (person) => characterOf({ person }).shirts);
  const shift = new RideShift(game, requests);
  const passengers = new Passengers(ctx);
  const mark = new RideMark(ctx.scene);

  let replay = () => {};
  const app = new RideApp(ctx, shift, () => replay());
  const card = new RideCard(shift, () => app.open(), !ctx.touch);
  // The lowest of the cards, since on the way it goes beside the Autopilot button
  ctx.hud.add('cards', 95, card.el);

  gps.onArrive((place) => shift.reached(place));
  ctx.onJump(() => shift.jumped());
  window.addEventListener('keydown', (e) => {
    if (e.repeat || isShortcut(e) || isTyping(e) || ctx.input.held || shift.stage !== 'offer') return;
    if (e.code === 'KeyY') shift.accept();
    else if (e.code === 'KeyX') shift.pass();
  });

  const now: DriverNow = { on: 'car', x: 0, z: 0, heading: 0, speed: 0, vehicle: '', off: 0, friends: 0, autopilot: false, hands: false, gps: null, engaged: false, drifting: false, wet: false, time: 'day', weather: 'clear' };
  const look = () => {
    const at = ctx.focus();
    const { drive } = ctx.input;
    now.on = at.on === 'passenger' ? 'train' : at.on; // taken along by a friend: not driving either way
    now.x = car.x;
    now.z = car.z;
    now.heading = car.heading;
    now.speed = car.speed;
    now.vehicle = car.getModelId();
    now.off = Math.hypot(at.x - car.x, at.z - car.z);
    now.autopilot = gps.onAutopilot();
    now.hands = drive.forward || drive.backward || drive.left || drive.right || drive.handbrake;
    now.gps = gps.place();
    now.engaged = ctx.racing() || ctx.input.held; // held while they are in the Garage, where they would not see a request
    now.drifting = car.isDrifting;
    now.wet = car.inWater;
    now.time = ctx.sky.time;
    now.weather = ctx.sky.weather;
    now.friends = ctx.others.along.passengers.size;
  };

  let marked: RideStop | null = null;
  let facing = 0;
  /** Shows where to go next, on the road and on the map. */
  const markNext = (elapsed: number) => {
    const stop = shift.next;
    const waiting = shift.stage === 'pickup' ? shift.party!.people.find((p) => p.state === 'waiting') : undefined;
    if (stop !== marked || shift.facing !== facing) {
      marked = stop;
      facing = shift.facing;
      ctx.dots.set('ride', stop && { x: stop.x, z: stop.z, color: DOT, label: stop.name, rim: true });
      if (stop) {
        mark.show(stop.curb, facing);
        const { x, z } = curbSide(stop.curb, facing, 4);
        mark.over(x, world.getWalkSurfaceY(x, z) + 2.2, z);
      } else mark.hide();
    }
    if (waiting) mark.over(waiting.x, passengers.headOf(waiting), waiting.z);
    // Everybody is on the way to the car
    else if (shift.stage === 'pickup') mark.hide();
    mark.update(elapsed, ctx.camera);
  };

  const screen = new ScreenOn();
  let locked = false;

  const update = (dt: number, elapsed: number) => {
    look();
    shift.update(dt, now);
    passengers.update(dt, shift.party, shift.leaving);
    markNext(elapsed);
    card.update(dt);
    app.update(dt);
    screen.keep(shift.keepGoing && shift.stage !== 'offline');
    if (shift.aboard === locked) return;
    locked = shift.aboard;
    ctx.blockJump(locked ? 'Drop off your passenger first' : null);
  };

  return {
    update,
    prepare: () => void requests.prepare(),
    get busy() {
      return shift.busy;
    },
    coach: card.coach,
    say: (line) => shift.guided && shift.say(line),
    stopGuiding: () => shift.guided && shift.giveUp(),
    onReplay: (hear) => (replay = hear),
    guide: ({ rider, from, to, hello, pays = null, onStep }) =>
      new Promise((resolve) => {
        look();
        const ride = requests.written(now, rider, [from, ...to]);
        const hear = (step: GuideStep) => {
          onStep?.(step);
          if (step === 'paid' || step === 'over') resolve(step === 'paid');
        };
        if (!ride || !shift.guide(ride, { hello, goodbye: to[to.length - 1].says ?? '', pays, hear })) resolve(false);
      }),
  };
}

/** Keeps a phone's screen on while the car earns by itself, since the game stops when it goes dark. */
class ScreenOn {
  private wanted = false;
  private lock: WakeLockSentinel | null = null;

  constructor() {
    // The browser lets go of it whenever the page is hidden
    document.addEventListener('visibilitychange', () => void this.ask());
  }

  public keep(on: boolean): void {
    if (on === this.wanted) return;
    this.wanted = on;
    void this.ask();
  }

  private async ask(): Promise<void> {
    try {
      if (this.wanted && !document.hidden && (!this.lock || this.lock.released)) this.lock = await navigator.wakeLock.request('screen');
      if (!this.wanted) await this.lock?.release();
    } catch {
      // Not every browser can, and a low battery may refuse. The screen then goes dark as usual
    }
  }
}
