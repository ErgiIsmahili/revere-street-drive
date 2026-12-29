import type * as THREE from 'three';
import { REVERE_CITY, REVERE_LANDMARKS } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { Autopilot, PilotPlan, PilotWorld } from './autopilot';
import type { DriveInputs } from './carController';
import { setText } from './frameSavers';
import { GpsGuide, GpsPlace, GpsTrip, TurnKind, sayDistance, shortStreetName } from './gpsGuide';
import { GpsLine } from './gpsLine';
import { GpsMap, stopPlace } from './gpsMap';
import { mountSearchBox } from './gpsSearchBox';
import { isShortcut, isTyping } from './inputManager';
import { LotPaths } from './lotPaths';
import { StreetNetwork } from './streetNetwork';
import type { WantedTurn } from './easyDriving';
import type { MapDot } from './context';

/** Streets are used up to this far from the edge of the ground (m). A car has its nose at the barrier there (mapEnd.ts). */
const EDGE = 16;
/** A tap further than this from any street picks nothing (m). */
const PICK_REACH = 150;

/** Arrows, drawn in a 24 x 24 box. */
const ARROWS: Record<TurnKind, string> = {
  straight: 'M12 21V4M6 10l6-6 6 6',
  right: 'M6 21v-8a4 4 0 0 1 4-4h9M14 4l5 5-5 5',
  left: 'M18 21v-8a4 4 0 0 0-4-4H5M10 4L5 9l5 5',
  'slight-right': 'M8 21v-7l9-9M10 5h7v7',
  'slight-left': 'M16 21v-7L7 5M14 5H7v7',
  about: 'M17 21V9a5 5 0 0 0-10 0v7M3 12l4 4 4-4',
  circle: 'M12 21v-4M12 17a5 5 0 1 1 4.6-3M20 11l-3.4 3L14 10.5',
  arrive: 'M6 21V4M6 5h11l-3 4 3 4H6',
};

export interface GpsCar {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  setWantedTurn(turn: WantedTurn | null): void;
  setPilot(plan: PilotPlan | null): void;
  isBicycle(): boolean;
  teleport(x: number, z: number, heading: number): void;
}

export interface GpsOnMinimap {
  points: [number, number][];
  /** The first point of the route still ahead. */
  next: number;
  place: GpsPlace;
  /** Instead of the blue of the GPS. */
  color?: string;
}

/** The GPS: pick a place on the map, then follow the line on the road and the turns in the banner. */
export function mountGps(deps: {
  scene: THREE.Scene;
  car: GpsCar;
  /** The tall marker that also shows race checkpoints. */
  marker: THREE.Object3D;
  showToast: (msg: string, duration?: number) => void;
  chime: () => void;
  /** What the autopilot has to look out for. */
  world: PilotWorld;
  honk: () => void;
  /** Called before setting off, so that a race can end first. */
  onSetOff: () => void;
  /** Shown on the map. */
  dots: () => Iterable<MapDot>;
  /** Where the player is on the map: in their car, or in that of a friend. */
  where: () => { x: number; z: number; heading: number };
}) {
  const { car, marker, showToast } = deps;
  const el = (id: string) => document.getElementById(id)!;
  const panel = el('gps-panel');
  const banner = el('gps-banner');
  const arrow = el('gps-arrow');
  const thenBox = el('gps-then');
  const thenArrow = el('gps-then-arrow');
  const startBtn = el('gps-start');
  const endBtn = el('gps-end');
  const autoBtn = el('btn-autopilot');
  const autoStartBtn = el('gps-start-auto');

  const line = new GpsLine(deps.scene);
  // Sorting out which street leads where takes a moment, so it waits until someone opens the map
  let guide: GpsGuide | null = null;
  let network: StreetNetwork | null = null;
  let lots: LotPaths | null = null;
  const ready = (): GpsGuide => {
    if (guide && network) return guide;
    const { worldW, worldD } = REVERE_CITY.meta;
    network = new StreetNetwork(REVERE_CITY.roads, worldW / 2 - EDGE, worldD / 2 - EDGE);
    lots = new LotPaths(REVERE_CITY, network);
    guide = new GpsGuide(network, REVERE_CITY.roads, lots);
    return guide;
  };

  let picked: GpsPlace | null = null;
  let pickedRoute: [number, number][] | null = null;
  let shownTurn = '';
  let pilot: Autopilot | null = null;
  /** The wheel and brakes only take over once they have been let go of since the autopilot came on. */
  let handsOff = false;
  let said = '';
  let saidFor = 0;
  /** Whoever set this route shows the way there in their own words. */
  let quiet = false;

  const map = new GpsMap(
    el('gps-map') as HTMLCanvasElement,
    () => {
      const { x, z, heading } = deps.where();
      return {
        x,
        z,
        heading,
        route: pickedRoute ?? guide?.route?.points ?? null,
        place: picked ?? guide?.place ?? null,
        dots: deps.dots(),
      };
    },
    (stop, x, z) => {
      searchBox.reset(false);
      pick(stop, x, z);
    }
  );

  const pick = (stop: GpsPlace | null, x: number, z: number) => {
    const g = ready();
    const spot = network!.nearest(stop?.x ?? x, stop?.z ?? z);
    if (!spot || (!stop && spot.away > PICK_REACH)) {
      showToast('No street there. Try closer to a road.', 1.8);
      return;
    }
    const street = shortStreetName(REVERE_CITY.roads[spot.road].n);
    picked = stop ?? { name: street || 'Dropped pin', x: spot.x, z: spot.z };
    // A tap in a parking lot means that spot, not the street next to it
    if (!stop && lots!.toDoor(x, z).length > 0) picked = { name: street ? `Parking off ${street}` : 'Parking lot', x, z };
    const route = g.preview(picked, car.x, car.z, car.heading);
    pickedRoute = route?.points ?? null;
    if (pickedRoute) map.fit(pickedRoute);
    syncPanel(route ? sayDistance(route.length) : 'No way there');
    map.redraw();
  };

  const searchBox = mountSearchBox({
    from: () => car,
    streetAt: (x, z) => {
      ready();
      const spot = network!.nearest(x, z);
      return spot ? shortStreetName(REVERE_CITY.roads[spot.road].n) : '';
    },
    onPick: (place) => {
      pick(place, place.x, place.z);
      // Enter once more sets off
      if (pickedRoute) autoStartBtn.focus({ preventScroll: true });
    },
    onEscape: () => close(),
  });

  const syncPanel = (distance = '') => {
    const going = guide?.place ?? null;
    const place = picked ?? going;
    setText(el('gps-pick-name'), place ? place.name : 'Where to?');
    setText(
      el('gps-pick-sub'),
      picked ? distance : going ? `${sayDistance(guide!.left)} to go` : 'Search, or tap anywhere on the map'
    );
    startBtn.classList.toggle('hidden', !pickedRoute);
    autoStartBtn.classList.toggle('hidden', !pickedRoute);
    endBtn.classList.toggle('hidden', !going || picked !== null);
  };

  const open = () => {
    ready();
    picked = null;
    pickedRoute = null;
    el('travel-panel').classList.add('hidden');
    panel.classList.remove('hidden');
    syncPanel();
    map.open();
    searchBox.reset();
  };
  const close = () => {
    panel.classList.add('hidden');
    searchBox.reset(false);
    picked = null;
    pickedRoute = null;
  };
  const isOpen = () => !panel.classList.contains('hidden');

  /** Hands the car back to the player. */
  const takeOver = (message = '') => {
    if (!pilot) return;
    pilot = null;
    car.setPilot(null);
    autoBtn.classList.remove('on');
    setText(autoBtn, 'Autopilot');
    if (message) showToast(message, 2.4);
  };

  const engage = (hush = false) => {
    if (!guide?.place) {
      open();
      showToast('Pick a place first, then press Autopilot', 2.4);
      return;
    }
    pilot = new Autopilot(guide, REVERE_CITY.roads);
    handsOff = false;
    said = '';
    autoBtn.classList.add('on');
    if (!hush) showToast('Autopilot on. Hold GAS to go faster and pass, steer or brake to take over.', 3.6);
  };

  const toggleAutopilot = () => (pilot ? takeOver('Autopilot off. You are driving.') : engage());

  const stop = () => {
    if (!guide?.place) return;
    takeOver();
    autoBtn.classList.add('hidden');
    guide.stop();
    marker.visible = false;
    car.setWantedTurn(null);
    banner.classList.add('hidden');
    document.body.classList.remove('gps-on');
    line.update(guide, car.y);
  };

  const putMarker = (g: GpsGuide) => {
    const end = g.route!.points[g.route!.points.length - 1];
    marker.position.set(end[0], getTerrainHeight(end[0], end[1]), end[1]);
  };

  const setOff = (place: GpsPlace, hush = false): boolean => {
    const g = ready();
    quiet = hush;
    deps.onSetOff();
    if (!g.start(place, car.x, car.z, car.heading)) {
      if (!quiet) showToast(`No way to ${place.name} from here`, 2.2);
      return false;
    }
    putMarker(g);
    marker.visible = !quiet;
    shownTurn = '';
    if (!quiet) showToast(`${place.name}: ${sayDistance(g.route!.length)}. Follow the blue line.`, 2.6);
    return true;
  };

  const goTo = (stopId: string): boolean => {
    const lm = REVERE_LANDMARKS.find((l) => l.id === stopId);
    return lm ? setOff(stopPlace(lm)) : false;
  };

  startBtn.addEventListener('click', () => {
    const place = picked;
    close();
    if (place) setOff(place);
  });
  autoStartBtn.addEventListener('click', () => {
    const place = picked;
    close();
    if (place && setOff(place) && !pilot) engage();
  });
  autoBtn.addEventListener('click', toggleAutopilot);
  endBtn.addEventListener('click', () => {
    stop();
    close();
  });
  el('gps-banner-end').addEventListener('click', stop);
  el('gps-close').addEventListener('click', close);
  el('gps-zoom-in').addEventListener('click', () => map.zoomBy(1.6));
  el('gps-zoom-out').addEventListener('click', () => map.zoomBy(1 / 1.6));
  el('gps-center').addEventListener('click', () => map.center());
  el('btn-gps').addEventListener('click', open);
  for (const id of ['btn-fast-travel', 'btn-settings']) el(id).addEventListener('click', close);
  window.addEventListener('resize', () => isOpen() && map.redraw());
  window.addEventListener('keydown', (e) => {
    if (e.repeat || isShortcut(e) || isTyping(e)) return;
    if (e.code === 'KeyN') {
      e.preventDefault(); // or the N would land in the search box
      if (isOpen()) close();
      else open();
    } else if (e.code === 'KeyP') toggleAutopilot();
    else if (e.code === 'Escape' && isOpen()) close();
  });

  /** Lets the autopilot drive for a frame. True once it has parked at the place. */
  const drive = (dt: number, inputs: DriveInputs): boolean => {
    if (!pilot || !guide) return false;
    // Nobody gets past anybody on a bicycle
    pilot.drive(dt, car, deps.world, inputs.forward && !car.isBicycle());
    if (pilot.hopeless) {
      const spot = guide.laneAhead(6);
      if (spot) car.teleport(spot.x, spot.z, spot.heading);
    }
    if (pilot.wantsHorn) deps.honk();
    car.setPilot(pilot.plan);
    // Say what it is waiting for, without flickering
    saidFor += dt;
    const { doing, haste } = pilot;
    let now = '';
    if (Math.abs(car.speed) < 1.5 && (doing === 'red light' || doing === 'traffic')) now = doing;
    else if (doing === 'passing') now = doing;
    else if (haste > 0.5) now = 'in a hurry';
    if (now !== said && saidFor > 0.6) {
      said = now;
      saidFor = 0;
    }
    setText(autoBtn, said ? `Autopilot: ${said}` : 'Autopilot on');
    return pilot.parked;
  };

  const arrivals = new Set<(place: GpsPlace) => void>();
  let mapAge = 0;

  /**
   * Call every frame. `driving` is false on foot and on the train, when there is nothing to tell a driver.
   * `inputs` is what the player is holding.
   */
  const update = (dt: number, driving: boolean, inputs: DriveInputs) => {
    // The open map keeps up with everyone who moves on it
    mapAge += dt;
    if (mapAge > 0.25 && isOpen()) {
      mapAge = 0;
      map.redraw();
    }
    if (!guide?.place) return;
    if (pilot) {
      const hands = inputs.left || inputs.right || inputs.backward || inputs.handbrake;
      if (!driving) takeOver();
      else if (!hands) handsOff = true;
      else if (handsOff) takeOver('You are driving. The GPS stays on.');
    }
    autoBtn.classList.toggle('hidden', !driving);
    if (driving) {
      const what = guide.update(dt, car.x, car.z, car.heading, Math.abs(car.speed));
      if (pilot ? drive(dt, inputs) : what === 'arrived') {
        const place = guide.place;
        stop();
        deps.chime();
        if (!quiet) showToast(`You have arrived: ${place.name}`, 3);
        for (const hear of [...arrivals]) hear(place);
        return;
      }
    }
    marker.visible = !quiet;
    line.update(guide, car.y);
    const next = driving ? guide.prompt() : null;
    car.setWantedTurn(next?.turn.wanted ?? null);
    banner.classList.toggle('hidden', !next);
    document.body.classList.toggle('gps-on', next !== null);
    if (!next) return;
    setText(el('gps-distance'), next.distance < 8 ? 'Now' : sayDistance(next.distance));
    setText(el('gps-text'), next.turn.text);
    setText(el('gps-left'), `${guide.place.name} · ${sayDistance(guide.left)}`);
    banner.classList.toggle('near', next.distance < 90 && next.turn.kind !== 'arrive');
    const shown = `${next.turn.kind} ${next.then?.kind ?? ''}`;
    if (shown !== shownTurn) {
      shownTurn = shown;
      arrow.setAttribute('d', ARROWS[next.turn.kind]);
      thenBox.classList.toggle('hidden', !next.then);
      if (next.then) thenArrow.setAttribute('d', ARROWS[next.then.kind]);
    }
  };

  /** After jumping somewhere else, the way there starts from the new spot. */
  const again = () => {
    if (guide?.place) guide.again(car.x, car.z, car.heading);
  };

  const onMinimap = (): GpsOnMinimap | null =>
    guide?.route && guide.place ? { points: guide.route.points, next: guide.nextPoint, place: guide.place } : null;

  const state = () => ({
    place: guide?.place?.name ?? null,
    left: Math.round(guide?.left ?? 0),
    /** Meters to the next turn. */
    toTurn: guide?.prompt()?.distance ?? Infinity,
    autopilot: pilot?.doing ?? null,
    turns: guide?.turns.map((t) => t.text) ?? [],
    open: isOpen(),
  });

  return {
    update,
    again,
    stop,
    goTo,
    /**
     * Sets off to any place. `autopilot` also lets the car drive there itself. `hush` leaves out the messages and
     * the tall marker, for whoever shows the way in their own words.
     */
    goToPlace: (place: GpsPlace, autopilot = false, hush = false): boolean => {
      if (!setOff(place, hush)) return false;
      if (autopilot && !pilot) engage(hush);
      return true;
    },
    /** Where the GPS is going. */
    place: (): GpsPlace | null => guide?.place ?? null,
    /** The place it is going to is somewhere else now, such as a friend who drives on. */
    placeMoved: (x: number, z: number): void => {
      if (guide?.place && guide.start({ ...guide.place, x, z }, car.x, car.z, car.heading)) putMarker(guide);
    },
    /** The autopilot is driving. */
    onAutopilot: (): boolean => pilot !== null,
    /** Hears each arrival. Returns a function that stops it. */
    onArrive: (hear: (place: GpsPlace) => void): (() => void) => {
      arrivals.add(hear);
      return () => arrivals.delete(hear);
    },
    /** How far it is from one place to another by road, or null without a way there. */
    trip: (from: { x: number; z: number; heading: number }, to: { x: number; z: number }): GpsTrip | null => ready().trip(from, to),
    /** The closest point on a street, and which way it runs. */
    street: (x: number, z: number) => {
      ready();
      return network!.nearest(x, z);
    },
    open,
    close,
    toggleAutopilot,
    onMinimap,
    state,
  };
}
