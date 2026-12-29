import { EMPTY_LOT, isGone } from './goneBuildings';
import { isSea, isWater } from './water';
import rawCity from './revere-city.json';
import streetsFile from './revereStreets.json';
import verifiedBusinesses from './verified-businesses.json';
import streetRoom from './streetRoom.json';
import {
  applyVerifiedBusinessOverrides,
  type VerifiedBusinessesFile,
} from './verifiedOverrides';
import { applySchoolSites } from './schoolSites';

export interface CityMeta {
  name: string;
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
  centerLat: number;
  centerLon: number;
  worldW: number;
  worldD: number;
  minMercX: number;
  minMercY: number;
  maxMercX: number;
  maxMercY: number;
  coast?: [number, number][]; // [x, z] shoreline points sorted north -> south (ascending z)
}

export interface RoadData {
  n: string;
  t: number; // 0=major, 1=arterial, 2=local
  w: number;
  ow?: number; // 1=one-way street or divided highway carriageway
  ln?: number; // real OSM travel lane count (audited against OpenStreetMap)
  lf?: number; // asymmetric forward lanes along p[] direction (e.g. 2+1 arterials)
  lb?: number; // asymmetric backward lanes opposite p[] direction
  pk?: [number, number]; // measured on the aerial photo: parking lanes left and right of the driving lanes along p[] (m)
  sh?: 1; // what `pk` leaves beside the lanes is paved shoulder, where nobody parks
  nw?: 1; // the photo shows no sidewalk
  mk?: 'none' | 'middle'; // what the photo shows of lines along it, where that is not usual: none, or only a double one in the middle
  p: [number, number][];
}

export interface TenantData {
  n: string;
  br?: string;
  x: number;
  z: number;
}

export interface BuildingData {
  h: number;
  s?: number; // legacy style
  a?: number; // 0=tower, 1=commercial, 2=triple-decker, 3=colonial/2-fam, 4=cape/beach-cottage, 5=brick-apt, 6=garage, 7=ranch/split-level, 8=industrial, 9=fuel-canopy
  c?: number; // deterministic architectural variation seed 0..31
  f?: number; // street-facing angle (radians)
  ad?: string; // street address
  rc?: number; // MassGIS/USGS aerial sampled roof RGB hex
  wc?: number; // siding RGB hex audited from Mapillary street-level photos (CC BY-SA)
  ob?: [number, number, number, number, number, number]; // [cx, cz, ux, uz, halfLen, halfWid]
  p: [number, number][];
  n?: string; // real OSM building / business name
  br?: string; // normalized real chain / brand ID (e.g. mcdonalds, tacobell, dunkin, kellys, marketbasket)
  bk?: string; // business / building category (fast_food, restaurant, supermarket, fuel, civic, church, school...)
  tn?: TenantData[]; // multi-tenant shopping center / plaza bays at exact GPS coords
  /** The map's own record, for buildings trimmed to the room beside their street. Anything looked up by position goes by this one. */
  was?: BuildingData;
  /** What had to change out front so nothing stands in the street, on top of the usual look. See streetRoom.json. */
  room?: Record<string, unknown>;
  sc?: string; // school with its own model (key in schoolSites.json)
}

export interface PoiData {
  name: string;
  kind: string;
  br?: string;
  x: number;
  z: number;
}

export interface FenceData {
  k: number; // 0=chain_link, 1=athletic_tall, 2=construction_mesh, 3=wrought_iron, 4=retaining_wall, 5=guardrail
  h: number;
  p: [number, number][];
}

export interface RevereCityData {
  meta: CityMeta;
  roads: RoadData[];
  buildings: BuildingData[];
  parks: [number, number][][];
  beaches: [number, number][][];
  railways: [number, number][][];
  fences?: FenceData[];
  pois: PoiData[];
}

export interface LandmarkStop {
  id: string;
  name: string;
  district: string;
  blurb: string;
  x: number;
  z: number;
  lat: number;
  lng: number;
  heading: number; // radians, 0 = North, +PI/2 = East
  /** Where a car gets to it from, if that is a parking lot rather than the street above. The GPS and the jump menu go there. */
  stand?: { x: number; z: number; heading: number };
}

/**
 * Lanes lined with houses on both sides, which the map has wider than the gap between them:
 * name, an end of the piece that no other piece shares, and the width that fits.
 */
const NARROW_LANES: [string, number, number, number][] = [
  ['Pier View Avenue', 818.7, 2011.0, 5.2],
  ['Dashwood Street', 796.4, -599.1, 5.4],
  ['Adams Court', -1756.3, 294.0, 5.2],
  ['Walnut Place', -150.7, 1351.6, 5.6],
  ['Crest Avenue', 904.7, 2720.7, 5.4],
  ['Aucella Court', -1419.0, 1082.4, 5.0],
  ['Alice Street', 692.5, -786.5, 6.0],
  ['Waitt Court', -1827.5, -2192.6, 5.0],
  ['Ocean View Avenue', 844.0, 2291.8, 5.6],
  ['Emmet Terrace', -1178.0, 1054.5, 5.0],
  ['Bowman Street', -1830.1, -1974.5, 5.8],
  ['Beverly Street', 744.7, -545.8, 5.2],
  ['Avon Street', 402.3, -16.8, 5.6],
  ['Agneous Avenue', 846.2, 2209.4, 5.6],
  ['Neponset Street', 72.1, 313.0, 5.6],
  ['Lowe Street Place', -1181.6, 1491.8, 5.0],
  ['', -669.8, 470.8, 5.4], // the lane between Stowers Street and the next one over
];

/** A driveway into the Overlook Ridge apartments is mapped right up to their wall. It stops half its width short. */
const WALL_END = { name: 'Parkside Place', at: [-2078.7, -2383.0], stop: [-2081.7, -2379.0] as [number, number] };

function narrowLanes(roads: RoadData[]): RoadData[] {
  const ends = (r: RoadData, name: string, x: number, z: number): boolean => r.n === name && [r.p[0], r.p[r.p.length - 1]].some((p) => Math.abs(p[0] - x) < 1 && Math.abs(p[1] - z) < 1);
  return roads.map((r) => {
    if (ends(r, WALL_END.name, WALL_END.at[0], WALL_END.at[1])) return { ...r, p: [WALL_END.stop, ...r.p.slice(1)] };
    const lane = NARROW_LANES.find(([n, x, z, w]) => r.w > w && ends(r, n, x, z));
    // Under 5.8 m there is one lane, shared by both directions, as on the map's other courts
    return lane ? { ...r, w: lane[3], ln: lane[3] < 5.8 ? 1 : r.ln } : r;
  });
}

interface StreetRoomFile {
  buildings: { i: number; at: [number, number]; ob?: number[]; p?: number[][]; look?: Record<string, unknown> }[];
}

/**
 * Trims the few buildings whose map outline, or the box drawn around it, stands in the street or on its sidewalk.
 * Worked out ahead of time by scripts/fit-houses.mjs, because it takes drawing each of them several ways.
 */
function fitToStreets(city: RevereCityData, { buildings: fits }: StreetRoomFile): RevereCityData {
  const buildings = city.buildings.slice();
  for (const { i, at, ob, p, look } of fits) {
    const b = buildings[i];
    const from = b?.ob ?? b?.p[0];
    if (!from || Math.abs(from[0] - at[0]) > 0.1 || Math.abs(from[1] - at[1]) > 0.1) continue;
    const fitted: BuildingData = { ...b };
    if (look) fitted.room = look;
    if (ob || p) fitted.was = b;
    if (ob) {
      const [cx, cz, ux, uz, hl, hw] = ob;
      const corner = (s: number, t: number): [number, number] => [cx + ux * hl * s - uz * hw * t, cz + uz * hl * s + ux * hw * t];
      fitted.ob = [cx, cz, ux, uz, hl, hw];
      fitted.p = [corner(1, 1), corner(-1, 1), corner(-1, -1), corner(1, -1)];
    }
    if (p) fitted.p = p.map(([x, z]): [number, number] => [x, z]);
    buildings[i] = fitted;
  }
  return { ...city, roads: narrowLanes(city.roads), buildings };
}

/** Leaves out what has been torn down, and fences the empty lot where the trailer park was. */
const asItStands = (city: RevereCityData): RevereCityData => ({
  ...city,
  buildings: city.buildings.filter((b) => !isGone(b)),
  fences: [...(city.fences ?? []), { k: 0, h: 1.85, p: EMPTY_LOT }],
});

export const REVERE_CITY: RevereCityData = asItStands(
  applySchoolSites(
    fitToStreets(
      applyVerifiedBusinessOverrides(rawCity as unknown as RevereCityData, verifiedBusinesses as unknown as VerifiedBusinessesFile),
      streetRoom as unknown as StreetRoomFile
    )
  )
);

const EARTH_R = 6378137.0;
const CENTER_MERC_X = (REVERE_CITY.meta.minMercX + REVERE_CITY.meta.maxMercX) * 0.5;
const CENTER_MERC_Y = (REVERE_CITY.meta.minMercY + REVERE_CITY.meta.maxMercY) * 0.5;
const COS_CENTER_LAT = Math.cos((REVERE_CITY.meta.centerLat * Math.PI) / 180);

export function worldToLatLng(x: number, z: number): { lat: number; lng: number } {
  const mx = CENTER_MERC_X + x / COS_CENTER_LAT;
  const my = CENTER_MERC_Y - z / COS_CENTER_LAT;
  const lng = ((mx / EARTH_R) * 180) / Math.PI;
  const lat = ((2 * Math.atan(Math.exp(my / EARTH_R)) - Math.PI / 2) * 180) / Math.PI;
  return { lat, lng };
}

export function latLngToWorld(lat: number, lng: number): { x: number; z: number } {
  const mx = EARTH_R * ((lng * Math.PI) / 180);
  const my = EARTH_R * Math.log(Math.tan(Math.PI / 4 + ((lat * Math.PI) / 180) / 2));
  return {
    x: (mx - CENTER_MERC_X) * COS_CENTER_LAT,
    z: -(my - CENTER_MERC_Y) * COS_CENTER_LAT,
  };
}

// The shoreline as flat lists, north to south. Asked for thousands of times a frame, so no pairs are unpacked.
const COAST_X = Float64Array.from(REVERE_CITY.meta.coast ?? [], (p) => p[0]);
const COAST_Z = Float64Array.from(REVERE_CITY.meta.coast ?? [], (p) => p[1]);

/**
 * Where the beach wall stands at a given world Z, plus 42 m. The benches, lamps, umbrellas and walkers of the
 * promenade are placed from it. The water's edge itself is in `water.ts`.
 */
export function getCoastXAtZ(z: number): number {
  const last = COAST_Z.length - 1;
  if (last < 1) return REVERE_CITY.meta.worldW * 0.45;
  if (z <= COAST_Z[0]) return COAST_X[0];
  if (z >= COAST_Z[last]) return COAST_X[last];
  // First point at or past z
  let lo = 1;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (COAST_Z[mid] >= z) hi = mid;
    else lo = mid + 1;
  }
  const z0 = COAST_Z[lo - 1];
  const t = (z - z0) / Math.max(0.001, COAST_Z[lo] - z0);
  return COAST_X[lo - 1] + (COAST_X[lo] - COAST_X[lo - 1]) * t;
}

/** Whether a spot is in the sea, a river or a pond, and not on a bridge. */
export const isOceanCoordinate = isWater;

/**
 * Real-world curb-to-curb road width (meters) for Revere, MA streets,
 * audited from OpenStreetMap lanes, oneway/divided-carriageway tags,
 * curbside parking norms, and actual building-to-building setbacks.
 */
export function getEffectiveRoadWidth(road: RoadData): number {
  if (Number.isFinite(road.w) && road.w > 0) {
    return Math.max(5.0, Math.min(20, road.w));
  }
  if (road.t === 0) return road.ow ? 8.6 : 13.5;
  if (road.t === 1) return road.ow ? 8.2 : 10.6;
  return road.ow ? 6.8 : 8.2;
}

export interface RoadLaneSpec {
  lanes: number;
  oneWay: boolean;
  forwardLanes: number;
  backwardLanes: number;
  hasCurbParking: boolean;
  /** From the middle of all driving lanes to the middle of the one, or of the two together, on either side, on streets with parking lanes. */
  parkedLane: number;
  /** How far the middle of the driving lanes lies to the right of the middle of the street, along its points. */
  shift: number;
  effW: number;
}

/** Revere Beach Boulevard, one way or not: 12.2 m from curb to curb on the state's aerial photo of 2025, 2.6 m of it for parking on each side. */
export const isBeachBoulevard = (road: RoadData): boolean => road.n === 'Revere Beach Boulevard';
export const PARKING_LANE = 2.6;
/** Broadway inside Revere: 13.7 m wide on the same photo, two lanes of 3.5 m and what is left beside them for parking and the bus lane. */
export const isMeasuredBroadway = (road: RoadData): boolean => road.n === 'Broadway' && !road.ow && road.w === 13.7;
/** Whether width, parking and crosswalks of a street were measured on the photo. Streets other than those two have `pk`. */
export const isMeasuredStreet = (road: RoadData): boolean => road.pk !== undefined || isBeachBoulevard(road) || isMeasuredBroadway(road);
const NONE: readonly [number, number] = [0, 0];
/** What lies between the driving lanes and the curb on those streets, left and right along the points of the road (m). */
export const besideLanes = (road: RoadData): readonly [number, number] =>
  road.pk ?? (isBeachBoulevard(road) ? [PARKING_LANE, PARKING_LANE] : isMeasuredBroadway(road) && road.ln === 2 ? [3.35, 3.35] : NONE);

/**
 * Single source of truth for real-world lane count & configuration on every Revere road,
 * derived directly from OpenStreetMap `lanes`, `lanes:forward`, `lanes:backward`, and `oneway`.
 */
export function getRoadLaneSpec(road: RoadData): RoadLaneSpec {
  const effW = getEffectiveRoadWidth(road);
  const oneWay = Boolean(road.ow);
  const lanes =
    road.ln && road.ln >= 1
      ? Math.min(6, Math.round(road.ln))
      : oneWay
      ? effW >= 13.8
        ? 4
        : effW >= 10.8
        ? 3
        : effW >= 7.6
        ? 2
        : 1
      : effW >= 13.2
      ? 4
      : 2;

  let forwardLanes = oneWay ? lanes : Math.max(1, Math.ceil(lanes / 2));
  let backwardLanes = oneWay ? 0 : Math.max(1, lanes - forwardLanes);
  if (!oneWay && road.lf && road.lb) {
    forwardLanes = road.lf;
    backwardLanes = road.lb;
  }

  // Wide 2-lane two-way streets (e.g., Broadway, Revere Beach Blvd) have dedicated curb parking shoulders
  const [left, right] = besideLanes(road);
  const hasCurbParking = left + right > 0 || (!oneWay && lanes === 2 && effW >= 11.8);
  const parkedLane = left + right > 0 ? (effW - left - right) / 4 : effW * 0.175;

  return { lanes, oneWay, forwardLanes, backwardLanes, hasCurbParking, parkedLane, shift: (left - right) / 2, effW };
}

/** Raised top elevation (meters) of Revere concrete sidewalks & Chelmsford granite curbing (~13-16cm above road asphalt). */
export const SIDEWALK_HEIGHT = 0.24;

export interface RoadSidewalkSpec {
  hasSidewalk: boolean;
  leftW: number;
  rightW: number;
  isRevereBeachBlvd?: boolean;
}

const NO_SIDEWALK_HIGHWAY_KEYS = [
  'northeast expressway',
  'samuel r. cutler highway',
  'bennett highway',
  'william f. mcclellan highway',
  'lee burbank highway',
  'american legion highway',
  'veterans of foreign wars',
  'robert m. copeland circle',
  'mahoney circle',
  'butler circle',
  'albert j. brown circle',
  'eliot circle',
];

/** What the state's road inventory says about a street. Pairs are [left, right] looking along its points. */
export interface StreetRecord {
  /** False for streets the inventory has nothing on, mostly private ways. */
  known: boolean;
  surface: 'asphalt' | 'treated' | 'gravel' | 'earth' | 'unknown';
  /** 1 good, 2 fair, 3 deficient, 4 intolerable, 0 not recorded. */
  condition: number;
  curb: [boolean, boolean];
  /** Sidewalk width in meters, 0 for none, null where the record cannot be read. */
  walk: [number | null, number | null];
}

const streetRecords = new Map<RoadData, StreetRecord>();

/** The road inventory's record for a street. Streets without one get a fair, curbed street with `known` false. */
export function getStreetRecord(road: RoadData): StreetRecord {
  if (streetRecords.size === 0) {
    const codes = (streetsFile as { streets: number[] }).streets;
    const feet = (v: number): number | null => (v === 31 ? null : v * 0.3048);
    REVERE_CITY.roads.forEach((r, i) => {
      const code = codes.length === REVERE_CITY.roads.length ? codes[i] : 0;
      const type = code & 15;
      streetRecords.set(r, code
        ? {
            known: true,
            surface: type === 1 ? 'earth' : type === 2 ? 'gravel' : type === 5 ? 'treated' : type === 0 ? 'unknown' : 'asphalt',
            condition: (code >> 4) & 7,
            curb: [((code >> 7) & 1) === 1, ((code >> 8) & 1) === 1],
            walk: [feet((code >> 9) & 31), feet((code >> 14) & 31)],
          }
        : { known: false, surface: 'unknown', condition: 0, curb: [true, true], walk: [null, null] });
    });
  }
  return streetRecords.get(road) ?? { known: false, surface: 'unknown', condition: 0, curb: [true, true], walk: [null, null] };
}

/** Usual width of the two walks of Revere Beach Boulevard, by the aerial photo. */
const BEACH_WALKS = { west: 5, east: 5.2 };

/**
 * Audited real-world Revere sidewalk classification:
 * - Excludes limited-access expressways, Route 1/1A/60 highways, highway ramps, and rotaries.
 * - Omits median-side sidewalks on divided one-way arterials (Squire Rd, Revere Beach Pkwy, Lynnway, North Shore Rd).
 * - Gives Revere Beach Boulevard its wide promenade on the east side; `beachBoulevard.ts` has its width at each spot.
 */
export function getRoadSidewalkSpec(road: RoadData): RoadSidewalkSpec {
  const name = (road.n ?? '').trim();
  const nl = name.toLowerCase();
  const effW = getEffectiveRoadWidth(road);

  if (road.nw) return { hasSidewalk: false, leftW: 0, rightW: 0 };
  // Unnamed major/arterial highway on-ramps, off-ramps & rotary connectors have NO pedestrian sidewalks
  if (!name && road.t <= 1) {
    return { hasSidewalk: false, leftW: 0, rightW: 0 };
  }
  for (const key of NO_SIDEWALK_HIGHWAY_KEYS) {
    if (nl.includes(key)) {
      return { hasSidewalk: false, leftW: 0, rightW: 0 };
    }
  }

  // Revere Beach Boulevard: iconic wide concrete oceanfront promenade on the east (beach) side
  if (nl.includes('revere beach boulevard')) {
    return { hasSidewalk: true, leftW: BEACH_WALKS.west, rightW: BEACH_WALKS.east, isRevereBeachBlvd: true };
  }

  // Divided one-way commercial/arterial highways: outer (right) sidewalk only — never along the median!
  if (
    road.ow &&
    (nl.includes('squire road') ||
      nl.includes('revere beach parkway') ||
      nl.includes('lynnway') ||
      (nl.includes('north shore') && road.t === 0))
  ) {
    return { hasSidewalk: true, leftW: 0, rightW: 1.95 };
  }

  // The recorded width on each side, or the usual one where the record is silent:
  // main streets, narrow courts, then Revere's standard five-foot walk
  const { walk } = getStreetRecord(road);
  const usual = road.t === 0 || (road.t === 1 && effW >= 10.0) ? 2.05 : effW < 7.0 ? 1.15 : 1.55;
  const leftW = walk[0] ?? usual;
  const rightW = walk[1] ?? usual;
  return { hasSidewalk: leftW > 0 || rightW > 0, leftW, rightW };
}

/**
 * Returns actual left (-nx,-nz) and right (+nx,+nz) sidewalk widths for a specific road segment,
 * ensuring Revere Beach Boulevard's promenade ALWAYS sits on the East (ocean) side regardless of polyline direction.
 */
export function getSegmentSidewalkWidths(
  road: RoadData,
  nx: number
): { leftW: number; rightW: number } {
  const spec = getRoadSidewalkSpec(road);
  if (!spec.hasSidewalk) return { leftW: 0, rightW: 0 };
  if (spec.isRevereBeachBlvd) {
    // +nx points East if nx > 0; -nx points East if nx < 0
    return nx >= 0 ? { leftW: spec.leftW, rightW: spec.rightW } : { leftW: spec.rightW, rightW: spec.leftW };
  }
  return { leftW: spec.leftW, rightW: spec.rightW };
}

export interface SnappedPoint {
  x: number;
  z: number;
  heading: number;
  roadName: string;
  distSq: number;
}

export function snapToNearestRoad(
  tx: number,
  tz: number,
  preferMajor = false
): SnappedPoint {
  let bestDistSq = Infinity;
  let bestX = tx;
  let bestZ = tz;
  let bestHeading = 0;
  let bestName = 'Revere Street';

  for (const road of REVERE_CITY.roads) {
    if (preferMajor && road.t > 1) continue;
    const pts = road.p;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 0.01) continue;
      let t = ((tx - ax) * dx + (tz - az) * dz) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = ax + t * dx;
      const pz = az + t * dz;
      const dSq = (tx - px) * (tx - px) + (tz - pz) * (tz - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = px;
        bestZ = pz;
        bestHeading = Math.atan2(dx, -dz);
        bestName = road.n || 'Revere Street';
      }
    }
  }

  return {
    x: bestX,
    z: bestZ,
    heading: bestHeading,
    roadName: bestName,
    distSq: bestDistSq,
  };
}

export function getDistrictName(x: number, z: number): string {
  const { lat, lng } = worldToLatLng(x, z);
  if (isSea(x, z)) return 'Massachusetts Bay';
  if (lat > 42.432 && lng > -70.978) return 'Point of Pines';
  if (lat > 42.421 && lat <= 42.433 && lng > -70.992) return 'Oak Island · North Beach';
  if (lng < -71.006 && lat >= 42.415 && lat <= 42.434) return 'West Revere · Northgate';
  if (lat > 42.426 && lng <= -70.992 && lng > -71.015) return 'North Revere · Rumney Marsh';
  if (lat > 42.412 && lat <= 42.422 && lng > -70.995) return 'Wonderland · North Beach';
  if (lat >= 42.402 && lat <= 42.413 && lng > -70.994) return 'Revere Beach Promenade';
  if (lat < 42.402 && lng > -70.996) return 'Beachmont · Short Beach';
  if (lat < 42.401 && lng <= -70.996 && lng > -71.008) return 'Suffolk Downs';
  if (lat >= 42.404 && lat <= 42.412 && lng > -71.001 && lng <= -70.993) return 'Shirley Avenue';
  if (lng < -71.014 && lat > 42.414) return 'West Revere · Northgate';
  if (lng < -71.009 && lat <= 42.414) return 'Broadway · Civic Center';
  if (lat >= 42.407 && lat <= 42.413 && lng >= -71.006 && lng <= -70.999) return 'Bell Circle · Route 1A';
  return 'Central Revere';
}

const RAW_LANDMARKS: {
  id: string;
  name: string;
  district: string;
  blurb: string;
  lat: number;
  lng: number;
  preferMajor?: boolean;
  /** Center of the building and the street it faces: the stop is placed so you can see its front. */
  facing?: { x: number; z: number; road: string };
  /** See LandmarkStop. */
  stand?: { x: number; z: number; heading: number };
}[] = [
  {
    id: 'revere-beach-blvd',
    name: 'Revere Beach Blvd',
    district: 'Revere Beach Promenade',
    blurb: "America's first public beach straightaway along Massachusetts Bay",
    lat: 42.4080,
    lng: -70.9904,
    preferMajor: true,
  },
  {
    id: 'point-of-pines',
    name: 'Point of Pines',
    district: 'Point of Pines',
    blurb: 'Coastal peninsula neighborhood of beach cottages, yacht club & Pines River views',
    lat: 42.4414,
    lng: -70.9675,
    preferMajor: false,
  },
  {
    id: 'oak-island',
    name: "Kelly's · Oak Island Beach",
    district: 'Oak Island · North Beach',
    blurb: "Historic Kelly's Roast Beef (est. 1951) along northern Revere Beach",
    lat: 42.4235,
    lng: -70.9844,
    preferMajor: true,
  },
  {
    id: 'wonderland',
    name: '🚇 Wonderland · MBTA Blue Line',
    district: 'Wonderland · North Beach',
    blurb: 'Rideable MBTA Blue Line terminus, walkable skybridge, Dryft Plaza & beachfront towers',
    lat: 42.4134,
    lng: -70.9916,
    preferMajor: true,
  },
  {
    id: 'revere-beach-clock',
    name: '🕐 Revere Beach Clock · Dryft & Bridge',
    district: 'Wonderland · North Beach',
    blurb: 'Iconic Revere Beach Clock at Peter McCauley Plaza, walkable Wonderland Skybridge & Dryft patio',
    lat: 42.41325,
    lng: -70.98949,
    preferMajor: true,
    facing: { x: 468.2, z: 697.5, road: 'Revere Beach Boulevard' },
  },
  {
    id: 'revere-beach-station',
    name: '🚇 Revere Beach T Station',
    district: 'Shirley Ave · MBTA Blue Line',
    blurb: 'Board the live Blue Line trains north to Wonderland or south to Beachmont & Suffolk Downs',
    lat: 42.4078,
    lng: -70.9926,
    preferMajor: true,
  },
  {
    id: 'shirley-ave',
    name: 'Shirley Avenue',
    district: 'Shirley Avenue',
    blurb: 'Bustling Revere storefronts, restaurants & neighborhood triple-deckers',
    lat: 42.4076,
    lng: -70.9938,
    preferMajor: true,
  },
  {
    id: 'beachmont',
    name: 'Beachmont · Short Beach',
    district: 'Beachmont · Short Beach',
    blurb: 'Southern coastal hillside neighborhood, Beachmont Square & Short Beach',
    lat: 42.3972,
    lng: -70.9905,
    preferMajor: false,
  },
  {
    id: 'city-hall',
    name: 'Broadway · City Hall',
    district: 'Broadway · Civic Center',
    blurb: 'Historic Revere City Hall, downtown brick storefronts, CVS & Walgreens',
    lat: 42.4084,
    lng: -71.0124,
    preferMajor: true,
    facing: { x: -1477.2, z: 1297.2, road: 'Broadway' },
  },
  {
    id: 'library',
    name: 'Beach Street Houses',
    district: 'Central Revere',
    blurb: 'Classic Northeast Revere residential homes near Revere Public Library',
    lat: 42.4086,
    lng: -71.0072,
    preferMajor: false,
  },
  {
    id: 'west-revere',
    name: 'Northgate · Taco Bell & McDonald’s',
    district: 'West Revere · Northgate',
    blurb: "Northgate Shopping Center on Squire Rd: McDonald's, Taco Bell, Popeyes, Market Basket & CVS",
    lat: 42.4272,
    lng: -71.0133,
    preferMajor: true,
  },
  {
    id: 'north-revere',
    name: 'North Revere · Salem St',
    district: 'North Revere · Rumney Marsh',
    blurb: 'Quiet residential hillside streets overlooking Rumney Marsh',
    lat: 42.4342,
    lng: -71.0082,
    preferMajor: false,
  },
  {
    id: 'bell-circle',
    name: 'Bell Circle Rotary',
    district: 'Bell Circle · Route 1A',
    blurb: 'Classic North Shore rotary linking American Legion Hwy & Beach St',
    lat: 42.4094,
    lng: -71.0019,
    preferMajor: true,
  },
  {
    id: 'hill-park-courts',
    name: '🏀 Hill Park Courts · Della Russo',
    district: 'Hill Park · Harry Della Russo',
    blurb: 'Twin full outdoor basketball courts, tennis courts & Harry Della Russo Stadium — park & walk on!',
    lat: 42.4123,
    lng: -71.0156,
    preferMajor: false,
  },
  {
    id: 'hill-park-tennis',
    name: '🎾 Hill Park Tennis Courts',
    district: 'Hill Park · Harry Della Russo',
    blurb: 'Twin playable hardcourts with live AI match play — walk on to serve!',
    lat: 42.4123,
    lng: -71.0151,
    preferMajor: false,
  },
  {
    id: 'fredericks-park-court',
    name: '🏀 Fredericks Park Court',
    district: 'Beachmont · Everard St',
    blurb: '#1 outdoor Revere basketball court & twin baseball diamonds off Everard St',
    lat: 42.3951,
    lng: -70.9912,
    preferMajor: false,
  },
  {
    id: 'gibson-park-court',
    name: '🏀 Gibson Park · Point of Pines',
    district: 'Point of Pines · Gibson Park',
    blurb: 'Waterfront basketball court, 4 tennis courts & baseball diamond on Pines River',
    lat: 42.4411,
    lng: -70.9696,
    preferMajor: false,
    stand: { x: 2114.8, z: -2450, heading: -1.25 },
  },
  {
    id: 'gibson-park-tennis',
    name: '🎾 Gibson Park Waterfront Tennis',
    district: 'Point of Pines · Gibson Park',
    blurb: '4 waterfront tennis courts overlooking Pines River — Rally, Casual & Pro AI!',
    lat: 42.4414,
    lng: -70.9693,
    preferMajor: false,
    stand: { x: 2136.4, z: -2410.4, heading: -0.79 },
  },
  {
    id: 'harmon-park-court',
    name: '🏀 Oak Island · Harmon Park',
    district: 'Oak Island · Dashwood St',
    blurb: 'Coastal neighborhood basketball court & baseball diamond steps from Revere Beach',
    lat: 42.4246,
    lng: -70.9845,
    preferMajor: false,
    stand: { x: 913.6, z: -580.6, heading: 0 },
  },
  {
    id: 'della-russo-stadium',
    name: '🏟️ Harry Della Russo Stadium',
    district: 'Hill Park · Park Ave',
    blurb: 'Home of the Revere Patriots: walk in through the gate on Park Avenue and climb the stands',
    lat: 42.4109,
    lng: -71.01581,
    preferMajor: false,
    facing: { x: -1685, z: 946, road: 'Park Avenue' },
  },
  {
    id: 'immaculate-conception',
    name: '⛪ Immaculate Conception · Beach St',
    district: 'Central Revere · Beach St',
    blurb: 'Historic brick church with rose window & slate spire at 133 Beach Street',
    lat: 42.40732,
    lng: -71.00974,
    preferMajor: false,
    facing: { x: -1190.8, z: 1356.1, road: 'Beach Street' },
  },
  {
    id: 'fire-hq-broadway',
    name: '🚒 Revere Fire HQ · Broadway',
    district: 'Broadway · Civic Center',
    blurb: 'Central Fire Station: three arched red doors and a corner lookout tower',
    lat: 42.41047,
    lng: -71.01248,
    preferMajor: true,
    facing: { x: -1407.6, z: 1009.6, road: 'Broadway' },
  },
  {
    id: 'bianchis',
    name: "🍕 Bianchi's Pizza · Revere Beach",
    district: 'Oak Island · Revere Beach Blvd',
    blurb: "Beach pizza spot with a whitewashed brick front and sidewalk tables",
    lat: 42.42244,
    lng: -70.98478,
    preferMajor: true,
    facing: { x: 860.7, z: -326.1, road: 'Revere Beach Boulevard' },
  },
  {
    id: 'st-anthony',
    name: "⛪ St. Anthony's · Revere St",
    district: 'Revere Street',
    blurb: 'Gray fieldstone church with a white rose window, tile roofs and bell tower',
    lat: 42.41821,
    lng: -71.00105,
    preferMajor: false,
    facing: { x: -477, z: 161, road: 'Revere Street' },
  },
  {
    id: 'state-police-revere',
    name: '🚔 State Police Barracks A-5',
    district: 'Revere Beach Blvd · Wonderland',
    blurb: 'Historic red-brick barracks with tile roofs and a square bell tower',
    lat: 42.41429,
    lng: -70.98950,
    preferMajor: true,
    facing: { x: 472.5, z: 580.7, road: 'Revere Beach Boulevard' },
  },
  {
    id: 'kellys-roast-beef',
    name: "🥪 Kelly's Roast Beef · Est. 1951",
    district: 'Oak Island · Revere Beach Blvd',
    blurb: "Original 1951 walk-up stand with its shingled skirt roof and white oval sign",
    lat: 42.42351,
    lng: -70.98398,
    preferMajor: true,
    facing: { x: 925.8, z: -445.2, road: 'Revere Beach Boulevard' },
  },
  {
    id: 'revere-bandstand',
    name: '🎶 Reinstein Bandstand · Beach',
    district: 'Revere Beach · Shirley Ave',
    blurb: 'Eight-sided beach pavilion with slim iron posts and curled brackets',
    lat: 42.40727,
    lng: -70.99137,
    preferMajor: true,
  },
  {
    id: 'revere-police-hq',
    name: '🛡️ Revere Police Headquarters',
    district: 'Beachmont · Revere Beach Pkwy',
    blurb: 'Modern gray-panel and brick headquarters with three flagpoles out front',
    lat: 42.40169,
    lng: -70.99977,
    preferMajor: true,
    facing: { x: -371.8, z: 1982.8, road: 'Revere Beach Parkway' },
  },
  {
    id: 'revere-post-office',
    name: '📮 Revere U.S. Post Office',
    district: 'Broadway · Civic Center',
    blurb: 'Old brick post office with white columns, a gable and a small copper-topped cupola',
    lat: 42.40864,
    lng: -71.01371,
    preferMajor: true,
    facing: { x: -1517.1, z: 1209.7, road: 'Broadway' },
  },
  {
    id: 'suffolk-downs',
    name: 'Suffolk Downs',
    district: 'Suffolk Downs',
    blurb: 'The old racetrack turning into a neighborhood: Amaya, the Amp by its pond, and a tower crane',
    lat: 42.39641,
    lng: -70.99493,
    preferMajor: false,
    facing: { x: 55.5, z: 2535, road: 'Salt Street' },
  },
];

/** True when the straight line from a to b passes through a building other than the one at b. */
function viewBlocked(ax: number, az: number, bx: number, bz: number, near: BuildingData[]): boolean {
  const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  for (const b of near) {
    for (let i = 0; i < b.p.length; i++) {
      const [cx, cz] = b.p[i];
      const [dx, dz] = b.p[(i + 1) % b.p.length];
      if (side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0) return true;
    }
  }
  return false;
}

/** Spot on the named street, short of a building and pointed along the road, with the building in view. */
function stopFacing(target: { x: number; z: number; road: string }): { x: number; z: number; heading: number } | null {
  const near: BuildingData[] = [];
  let own: BuildingData | null = null;
  let ownDist = Infinity;
  for (const b of REVERE_CITY.buildings) {
    const d = Math.hypot((b.ob ? b.ob[0] : b.p[0][0]) - target.x, (b.ob ? b.ob[1] : b.p[0][1]) - target.z);
    if (d > 110) continue;
    near.push(b);
    if (d < ownDist) [own, ownDist] = [b, d];
  }
  const others = near.filter((b) => b !== own);
  let best: { x: number; z: number; heading: number } | null = null;
  let bestScore = Infinity;
  for (const road of REVERE_CITY.roads) {
    if (road.n !== target.road) continue;
    for (let i = 0; i + 1 < road.p.length; i++) {
      const [ax, az] = road.p[i];
      const [bx, bz] = road.p[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      for (let t = 0; t <= len; t += 4) {
        const [x, z] = [ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len];
        const [dx, dz] = [target.x - x, target.z - z];
        const d = Math.hypot(dx, dz);
        if (d < 26 || d > 105) continue;
        for (const s of [1, -1]) {
          const ahead = ((bx - ax) * s * dx + (bz - az) * s * dz) / (len * d);
          const angle = Math.acos(Math.max(-1, Math.min(1, ahead))) * (180 / Math.PI);
          if (angle > 50) continue;
          const score = Math.abs(d - 46) + angle * 1.8 + (viewBlocked(x, z, target.x, target.z, others) ? 60 : 0);
          if (score >= bestScore) continue;
          bestScore = score;
          best = { x, z, heading: Math.atan2((bx - ax) * s, -(bz - az) * s) };
        }
      }
    }
  }
  return best;
}

export const REVERE_LANDMARKS: LandmarkStop[] = RAW_LANDMARKS.map((lm) => {
  const raw = latLngToWorld(lm.lat, lm.lng);
  const snapped = (lm.facing && stopFacing(lm.facing)) || snapToNearestRoad(raw.x, raw.z, lm.preferMajor ?? false);
  let heading = snapped.heading;
  if (lm.id === 'revere-beach-blvd' && Math.cos(heading) < 0) {
    heading += Math.PI;
  }
  const { lat, lng } = worldToLatLng(snapped.x, snapped.z);
  return {
    id: lm.id,
    name: lm.name,
    district: lm.district,
    blurb: lm.blurb,
    x: snapped.x,
    z: snapped.z,
    lat,
    lng,
    heading,
    stand: lm.stand,
  };
});
