import rawCity from './revere-city.json';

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
}

export interface RoadData {
  n: string;
  t: number; // 0=major, 1=arterial, 2=local
  w: number;
  p: [number, number][];
}

export interface BuildingData {
  h: number;
  s: number; // 0..5 architectural style
  p: [number, number][];
  n?: string;
}

export interface PoiData {
  name: string;
  kind: string;
  x: number;
  z: number;
}

export interface RevereCityData {
  meta: CityMeta;
  roads: RoadData[];
  buildings: BuildingData[];
  parks: [number, number][][];
  beaches: [number, number][][];
  railways: [number, number][][];
  pois: PoiData[];
}

export interface LandmarkStop {
  id: string;
  name: string;
  district: string;
  blurb: string;
  x: number;
  z: number;
  heading: number;
}

export const REVERE_CITY: RevereCityData = rawCity as unknown as RevereCityData;

export interface SnappedPoint {
  x: number;
  z: number;
  heading: number;
  roadName: string;
  distSq: number;
}

/**
 * Finds the closest point and tangent heading on any real Revere road segment.
 */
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
  if (x > 845) return 'Revere Beach Shoreline';
  if (x > 640 && z < -100) return 'Wonderland / North Beach';
  if (x > 640 && z >= -100 && z < 560) return 'Revere Beach Promenade';
  if (x > 640 && z >= 560) return 'South Revere Beach';
  if (x > 200 && z > 180 && z < 560) return 'Shirley Avenue';
  if (x < -760) return 'Broadway · Civic Center';
  if (x >= -260 && x <= 140 && z >= -120 && z <= 320) return 'Bell Circle · Route 1A';
  if (z < -420) return 'North Revere';
  if (z > 620) return 'Beachmont · Parkway';
  return 'Central Revere';
}

const RAW_LANDMARKS: Omit<LandmarkStop, 'heading'>[] = [
  {
    id: 'revere-beach-blvd',
    name: 'Revere Beach Blvd',
    district: 'Revere Beach Promenade',
    blurb: "America's first public beach straightaway along Massachusetts Bay",
    x: 772,
    z: 425,
  },
  {
    id: 'wonderland',
    name: 'Wonderland Station',
    district: 'Wonderland / North Beach',
    blurb: 'MBTA Blue Line terminus, rotary & beachfront hotels',
    x: 760,
    z: -255,
  },
  {
    id: 'north-beach',
    name: 'The Eliot · North Beach',
    district: 'Wonderland / North Beach',
    blurb: 'High-rise oceanfront towers and coastal cruise stretch',
    x: 910,
    z: -685,
  },
  {
    id: 'shirley-ave',
    name: 'Shirley Avenue',
    district: 'Shirley Avenue',
    blurb: 'Lively neighborhood strip leading directly from the beach',
    x: 590,
    z: 385,
  },
  {
    id: 'bell-circle',
    name: 'Bell Circle Rotary',
    district: 'Bell Circle · Route 1A',
    blurb: 'Classic North Shore rotary linking American Legion Hwy & Beach St',
    x: -95,
    z: 185,
  },
  {
    id: 'city-hall',
    name: 'Revere City Hall · Broadway',
    district: 'Broadway · Civic Center',
    blurb: 'Historic civic heart of Revere along bustling Broadway',
    x: -990,
    z: 365,
  },
  {
    id: 'library',
    name: 'Revere Public Library',
    district: 'Central Revere',
    blurb: 'Beach Street corridor near the historic library and youth center',
    x: -700,
    z: 320,
  },
  {
    id: 'south-beach',
    name: 'South Revere Beach',
    district: 'South Revere Beach',
    blurb: 'Southern beachfront curve heading toward Beachmont',
    x: 825,
    z: 810,
  },
];

export const REVERE_LANDMARKS: LandmarkStop[] = RAW_LANDMARKS.map((lm) => {
  const snapped = snapToNearestRoad(lm.x, lm.z, true);
  // Orient Revere Beach Blvd spawn facing North (-Z, heading near 0) for dramatic coastal view
  let heading = snapped.heading;
  if (lm.id === 'revere-beach-blvd' && Math.cos(heading) < 0) {
    heading += Math.PI;
  }
  return {
    ...lm,
    x: snapped.x,
    z: snapped.z,
    heading,
  };
});
