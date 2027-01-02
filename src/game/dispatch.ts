import '../styles/dispatch.css';
import { REVERE_CITY, snapToNearestRoad } from '../data/revereCity';
import type { Feature, GameContext } from './context';
import { DispatchApp } from './dispatchApp';
import { DispatchCar } from './dispatchCar';
import { DispatchCard } from './dispatchCard';
import { DispatchShift, type DispatchGame, type OfficerNow } from './dispatchShift';
import type { GpsPlace } from './gpsGuide';
import { isShortcut, isTyping } from './inputManager';
import { NPC_CAR_FLEET, paintName } from './npcVehicleFleet';
import { StreetNetwork } from './streetNetwork';

/** Margin from the map edge (m), matching gps.ts. */
const EDGE = 16;

/** Revere PD Dispatch: patrol in the Police cruiser, answer callouts, PIT or box in suspects, and earn rewards. */
export function mountDispatch(ctx: GameContext): Feature {
  const { gps, car, profile, audio } = ctx;

  let cachedNetwork: StreetNetwork | null = null;
  const getNetwork = (): StreetNetwork => {
    if (cachedNetwork) return cachedNetwork;
    const { worldW, worldD } = REVERE_CITY.meta;
    cachedNetwork = new StreetNetwork(REVERE_CITY.roads, worldW / 2 - EDGE, worldD / 2 - EDGE);
    return cachedNetwork;
  };

  let trackedPlace: GpsPlace | null = null;
  const carView = new DispatchCar(ctx.scene, ctx.camera);

  const fleet = NPC_CAR_FLEET.map((spec) => ({
    id: spec.id,
    name: spec.name,
    paints: spec.paints,
    paintName,
  }));

  const game: DispatchGame = {
    go: (place) => {
      trackedPlace = { name: place.name, x: place.x, z: place.z };
      gps.goToPlace(trackedPlace, false, true);
    },
    moveGps: (x, z) => {
      if (trackedPlace && gps.place()?.name === trackedPlace.name) {
        gps.placeMoved(x, z);
      }
    },
    stopGps: () => {
      if (trackedPlace && gps.place()?.name === trackedPlace.name) gps.stop();
      trackedPlace = null;
    },
    turnSirenOn: () => {
      if (car.hasSiren() && !car.sirenActive) {
        car.toggleSiren();
        audio.playSirenChirp();
      }
    },
    earn: (total, streak) => {
      profile.earn(total, 'dispatch');
      const cur = profile.me.dispatch;
      profile.change({
        dispatch: {
          busts: cur.busts + 1,
          earned: cur.earned + total,
          bestStreak: Math.max(cur.bestStreak, streak),
        },
      });
    },
    sound: (which) => {
      if (which === 'callout') {
        audio.playPing();
        ctx.phone.buzz();
      } else if (which === 'pit') {
        audio.playBoard(true);
      } else if (which === 'bust') {
        audio.playCash();
        audio.playWin();
      } else if (which === 'escaped') {
        audio.playBuzzer();
      }
    },
    onPit: (x, y, z, vx, vz, force) => {
      carView.throwPitSparks(x, y, z, vx, vz, force);
    },
    note: (text) => ctx.toast(text, 3.2),
  };

  const shift = new DispatchShift(game, getNetwork, REVERE_CITY.roads, fleet);

  const switchToCruiser = async (): Promise<void> => {
    const why = ctx.whyStay();
    if (why) {
      ctx.toast(why, 2.6);
      return;
    }
    if (!profile.owns('cruiser')) return;
    const needSwitch = car.getModelId() !== 'cruiser' || car.onLoan();
    if (needSwitch) {
      await car.pickCar('cruiser', profile.paintOf('cruiser') ?? undefined);
      profile.change({ vehicle: { car: 'cruiser', paint: null } });
    }
    const focus = ctx.focus();
    if (focus.on !== 'car') {
      const nearCar = Math.hypot(car.x - focus.x, car.z - focus.z) < 40;
      if (nearCar) ctx.setOnFoot(false);
      else ctx.jumpTo(snapToNearestRoad(focus.x, focus.z));
    }
    ctx.phone.close();
    ctx.toast(`Police cruiser ready · ${ctx.touch ? 'Siren' : 'H'} toggles lightbar.`, 3);
  };

  const app = new DispatchApp(ctx, shift, switchToCruiser);
  const card = new DispatchCard(shift, () => app.open(), !ctx.touch);
  ctx.hud.add('cards', 92, card.el);

  ctx.onJump(() => shift.jumped());

  window.addEventListener('keydown', (e) => {
    if (e.repeat || isShortcut(e) || isTyping(e) || ctx.input.held || shift.stage !== 'offer') return;
    if (e.code === 'KeyY') shift.accept();
    else if (e.code === 'KeyX') shift.pass();
  });

  const now: OfficerNow = {
    on: 'car',
    x: 0,
    z: 0,
    heading: 0,
    speed: 0,
    vehicle: '',
    siren: false,
    engaged: false,
  };

  let lastCarId = '';
  let lastPaint = 0;

  const update = (dt: number, elapsed: number) => {
    const at = ctx.focus();
    now.on = at.on === 'passenger' ? 'train' : at.on;
    now.x = car.x;
    now.z = car.z;
    now.heading = car.heading;
    now.speed = car.speed;
    now.vehicle = car.getModelId();
    now.siren = car.sirenActive;
    now.engaged = ctx.racing() || ctx.input.held || document.body.classList.contains('on-ride');

    shift.update(dt, now);

    // Apply physical bounce when cruiser contacts suspect
    const { pushX, pushZ } = shift.lastStep;
    if (pushX !== 0 || pushZ !== 0) {
      car.x += pushX * 0.55;
      car.z += pushZ * 0.55;
    }

    // Track last active suspect vehicle appearance while stopped for bust receipt
    if (shift.call) {
      lastCarId = shift.call.carId;
      lastPaint = shift.call.paint;
    }
    // Hide the stopped suspect once the receipt finishes and we move on
    const visibleSuspect = shift.pursuing || shift.receipt?.outcome === 'busted' ? shift.suspect : null;
    carView.update(dt, elapsed, ctx.camera, visibleSuspect, lastCarId, lastPaint);

    // Flashing red/blue suspect dot on minimap and GPS map
    if (shift.pursuing && shift.suspect && shift.call) {
      const blue = Math.floor(elapsed * 4.5) % 2 === 0;
      ctx.dots.set('dispatch', {
        x: shift.suspect.x,
        z: shift.suspect.z,
        color: blue ? '#3b82f6' : '#ef4444',
        label: shift.call.spec.code,
        heading: shift.suspect.heading,
        rim: true,
      });
    } else if (shift.stage === 'offer' && shift.call) {
      ctx.dots.set('dispatch', {
        x: shift.call.spawn.x,
        z: shift.call.spawn.z,
        color: '#ef4444',
        label: shift.call.spec.code,
        rim: true,
      });
    } else {
      ctx.dots.set('dispatch', null);
    }

    card.update(dt);
    app.update(dt);
  };

  return { update };
}
