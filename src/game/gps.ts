import type * as THREE from 'three';
import { REVERE_CITY, REVERE_LANDMARKS } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { setText } from './frameSavers';
import { GpsGuide, GpsPlace, TurnKind, sayDistance, shortStreetName } from './gpsGuide';
import { GpsLine } from './gpsLine';
import { GpsMap, stopName } from './gpsMap';
import { isShortcut } from './inputManager';
import { StreetNetwork } from './streetNetwork';
import type { WantedTurn } from './easyDriving';

/** 16 m in from the edge of the map is where the car is stopped (carController.ts). */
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
  z: number;
  heading: number;
  speed: number;
  setWantedTurn(turn: WantedTurn | null): void;
}

export interface GpsOnMinimap {
  points: [number, number][];
  /** The first point of the route still ahead. */
  next: number;
  place: GpsPlace;
}

/** The GPS: pick a place on the map, then follow the line on the road and the turns in the banner. */
export function mountGps(deps: {
  scene: THREE.Scene;
  car: GpsCar;
  /** The tall marker that also shows race checkpoints. */
  marker: THREE.Object3D;
  showToast: (msg: string, duration?: number) => void;
  chime: () => void;
  /** Called before setting off, so that a race can end first. */
  onSetOff: () => void;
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

  const line = new GpsLine(deps.scene);
  // Sorting out which street leads where takes a moment, so it waits until someone opens the map
  let guide: GpsGuide | null = null;
  let network: StreetNetwork | null = null;
  const ready = (): GpsGuide => {
    if (guide && network) return guide;
    const { worldW, worldD } = REVERE_CITY.meta;
    network = new StreetNetwork(REVERE_CITY.roads, worldW / 2 - EDGE, worldD / 2 - EDGE);
    guide = new GpsGuide(network, REVERE_CITY.roads);
    return guide;
  };

  let picked: GpsPlace | null = null;
  let pickedRoute: [number, number][] | null = null;
  let shownTurn = '';

  const map = new GpsMap(
    el('gps-map') as HTMLCanvasElement,
    () => ({
      x: car.x,
      z: car.z,
      heading: car.heading,
      route: pickedRoute ?? guide?.route?.points ?? null,
      place: picked ?? guide?.place ?? null,
    }),
    (stop, x, z) => pick(stop, x, z)
  );

  const pick = (stop: GpsPlace | null, x: number, z: number) => {
    const g = ready();
    const spot = network!.nearest(stop?.x ?? x, stop?.z ?? z);
    if (!spot || (!stop && spot.away > PICK_REACH)) {
      showToast('No street there. Try closer to a road.', 1.8);
      return;
    }
    picked = stop ?? { name: shortStreetName(REVERE_CITY.roads[spot.road].n) || 'Dropped pin', x: spot.x, z: spot.z };
    const route = g.preview(picked, car.x, car.z, car.heading);
    pickedRoute = route?.points ?? null;
    if (pickedRoute) map.fit(pickedRoute);
    syncPanel(route ? sayDistance(route.length) : 'No way there');
    map.redraw();
  };

  const syncPanel = (distance = '') => {
    const going = guide?.place ?? null;
    const place = picked ?? going;
    setText(el('gps-pick-name'), place ? place.name : 'Where to?');
    setText(
      el('gps-pick-sub'),
      picked ? distance : going ? `${sayDistance(guide!.left)} to go` : 'Tap a place, or anywhere on the map'
    );
    startBtn.classList.toggle('hidden', !pickedRoute);
    endBtn.classList.toggle('hidden', !going || picked !== null);
  };

  const open = () => {
    ready();
    picked = null;
    pickedRoute = null;
    el('travel-panel').classList.add('hidden');
    el('settings-panel').classList.add('hidden');
    panel.classList.remove('hidden');
    syncPanel();
    map.open();
  };
  const close = () => {
    panel.classList.add('hidden');
    picked = null;
    pickedRoute = null;
  };
  const isOpen = () => !panel.classList.contains('hidden');

  const stop = () => {
    if (!guide?.place) return;
    guide.stop();
    marker.visible = false;
    car.setWantedTurn(null);
    banner.classList.add('hidden');
    document.body.classList.remove('gps-on');
    line.update(guide);
  };

  const setOff = (place: GpsPlace): boolean => {
    const g = ready();
    deps.onSetOff();
    if (!g.start(place, car.x, car.z, car.heading)) {
      showToast(`No way to ${place.name} from here`, 2.2);
      return false;
    }
    const end = g.route!.points[g.route!.points.length - 1];
    marker.position.set(end[0], getTerrainHeight(end[0], end[1]), end[1]);
    marker.visible = true;
    shownTurn = '';
    showToast(`${place.name}: ${sayDistance(g.route!.length)}. Follow the blue line.`, 2.6);
    return true;
  };

  const goTo = (stopId: string): boolean => {
    const lm = REVERE_LANDMARKS.find((l) => l.id === stopId);
    return lm ? setOff({ name: stopName(lm), x: lm.x, z: lm.z }) : false;
  };

  startBtn.addEventListener('click', () => {
    const place = picked;
    close();
    if (place) setOff(place);
  });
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
    if (e.repeat || isShortcut(e)) return;
    if (e.code === 'KeyN') {
      if (isOpen()) close();
      else open();
    } else if (e.code === 'Escape' && isOpen()) close();
  });

  /** Call every frame. `driving` is false on foot and on the train, when there is nothing to tell a driver. */
  const update = (dt: number, driving: boolean) => {
    if (!guide?.place) return;
    if (driving) {
      const what = guide.update(dt, car.x, car.z, car.heading, Math.abs(car.speed));
      if (what === 'arrived') {
        const { name } = guide.place;
        stop();
        deps.chime();
        showToast(`You have arrived: ${name}`, 3);
        return;
      }
    }
    marker.visible = true;
    line.update(guide);
    const said = driving ? guide.prompt() : null;
    car.setWantedTurn(said?.turn.wanted ?? null);
    banner.classList.toggle('hidden', !said);
    document.body.classList.toggle('gps-on', said !== null);
    if (!said) return;
    setText(el('gps-distance'), said.distance < 8 ? 'Now' : sayDistance(said.distance));
    setText(el('gps-text'), said.turn.text);
    setText(el('gps-left'), `${guide.place.name} · ${sayDistance(guide.left)}`);
    banner.classList.toggle('near', said.distance < 90 && said.turn.kind !== 'arrive');
    const shown = `${said.turn.kind} ${said.then?.kind ?? ''}`;
    if (shown !== shownTurn) {
      shownTurn = shown;
      arrow.setAttribute('d', ARROWS[said.turn.kind]);
      thenBox.classList.toggle('hidden', !said.then);
      if (said.then) thenArrow.setAttribute('d', ARROWS[said.then.kind]);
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
    turns: guide?.turns.map((t) => t.text) ?? [],
    open: isOpen(),
  });

  return { update, again, stop, goTo, open, close, onMinimap, state };
}
