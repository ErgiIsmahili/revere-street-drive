import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  type RoadData,
  REVERE_CITY,
  REVERE_LANDMARKS,
  BuildingData,
  getCoastXAtZ,
  getEffectiveRoadWidth,
  getRoadLaneSpec,
  getRoadSidewalkSpec,
  PARKING_LANE,
  isBeachBoulevard,
  besideLanes,
  isMeasuredBroadway,
  isMeasuredStreet,
  getSegmentSidewalkWidths,
  getStreetRecord,
  isOceanCoordinate,
  latLngToWorld,
} from '../data/revereCity';
import {
  ADDRESS_DIGIT_CHARS,
  FACADE_STYLE_COUNT,
  PHOTO_TINT_BASE_LINEAR,
  RoadMarkingStyle,
  createAddressDigitAtlasTexture,
  createAddressPlaqueBackTexture,
  createBuildingFacadeTextures,
  createChainLinkFenceTexture,
  createConcreteWallTexture,
  createConstructionFenceTexture,
  createGraniteCurbTexture,
  createOceanShaderMaterial,
  createRealGrassTextures,
  createRealSandTextures,
  createRoadMarkingTexture,
  createShingleRoofTextures,
  createSidewalkTexture,
  createStripedAwningTexture,
  createSummerFlowerBushTexture,
  createTreeFoliageTexture,
  createUrbanGroundTexture,
  createWoodPicketFenceTexture,
  createWroughtIronFenceTexture,
  getStyleDoorOffsetRatio,
  isPhotoTintStyleIndex,
  isTwoHalfCommercialStyle,
  createTrackTexture,
} from './textures';
import { buildBrandedBuildings, isBespokeStandaloneBrand } from './brandBuildings';
import { buildShopSigns } from './shopSigns';
import { WAITING, loadPicture } from './downloads';
import { drawBlock, isBlock, isPhotoBlock } from './revereBlocks';
import { type Lamp, layLampLight } from './lampLight';
import { bareShrub, buildMappedTrees, mappedTrees } from './revereTrees';
import { grows, letSnowLie, snowHold } from './groundCover';
import { inSeason, onSeason, season } from './season';
import { buildSideStreetHydrants, buildUtilityPoles, hasWoodenPoles } from './revereUtilities';
import { breathe, nextPaint } from './startup';
import { CURB_ONLY, drivewayGaps, extraWalk, pavementCode, standAt, roadLook, ROAD_PARS, StreetEdges, walkLook, WALK_PARS, walkCode, walkTop } from './revereGround';
import { buildRevereLots, lotRise, planRevereLots } from './revereLots';
import { onStrandTrail } from '../data/strandTrail';
import { buildStrandTrail } from './strandTrail';
import { CutGround, buildRevereWater, cutWaterFromGround, seaSurface, shoreTexture } from './revereWater';
import { buildFarTowns, loadFarTowns } from './farTowns';
import { SEA_LEVEL, isInlandWater, isSea, isWater, wadeDepth } from '../data/water';
import { buildRevereHouses, drivewayCars, houseShrubs, isHouse, isPavedYard } from './revereHouses';
import {
  buildRevereHeroLandmarks,
  isHeroLandmarkFootprint,
  isWalkablePlazaCanopyFootprint,
} from './heroLandmarks';
import { isFieldOutline } from '../data/ballFields';
import { BUMP, PROMENADE_ENDS, boulevardCrossings, closedToParking, hatching, onMiddle, promenadeEdge, promenadeHasEnd, promenadeWalls, walkWidthAt } from '../data/beachBoulevard';
import { noParkingOnBroadway, overAsphalt } from '../data/broadway';
import { pointAlong } from '../data/measuredLine';
import { barsAtCorner, noParkingOnStreet, noSideCrosswalk } from '../data/measuredStreets';
import { CIRCLE_CARS, CIRCLE_LAMPS, CIRCLE_TREES, onCircleAsphalt, onEliotCircle, pastBeachWall } from '../data/eliotCircle';
import { isOldSiteFence, onSchoolSite } from '../data/highSchool';
import { busShelters, cornerCrosswalks, noteBench, notePost } from './streetSpots';
import { busWords, ladder, paintBroadway, paintStreets, twoLines, type Lay } from './streetPaint';
import { buildEliotCircle, circlePavement } from './eliotCircle';
import { buildHighSchoolSite } from './highSchoolSite';
import { buildBreakwater } from './breakwater';
import { buildPlaygrounds, cutsPlayground, isInsidePlayground, isPlaygroundFence, schoolyardCourtLimits, SCHOOLYARD_TREES } from './playgrounds';
import { buildSchools, courtyardTrees, schoolShrubs } from './schoolBuildings';
import { BlueLineSystem, BLUE_LINE_RAILWAY_INDICES, isObstructingBlueLineCorridor } from './blueLine';
import { NPC_CAR_FLEET, NpcCarSpec, kindOf, paintOf } from './npcVehicleFleet';
import { ParkedFleet, type ParkedSpot } from './parkedFleet';
import { buildRevereStreetDetails } from './streetDetails';
import { buildStreetWear, wornPaint } from './streetWear';
import { wearInputs, wearLook, wearSwitch } from './wear';
import { isPhoneMode } from './phoneMode';
import { attachWindSway, buildNaturalGroundDetails } from './groundDetails';
import { inBarrier } from './mapEnd';
import { MapEndBarriers } from './mapEndBarriers';
import {
  getFootprintElevationRange,
  getRawTerrainHeight,
  getTerrainGridLines,
  getTerrainHeight,
  getTerrainPitchRoll,
  getDeckHeight,
  getHeightNear,
  measureFor,
} from '../data/elevation';
import { crossingAt, deckStep, inRailCut, isUpperRoad, nearDeck } from '../data/crossings';
import { buildCrossings } from './crossings';
import { buildMedianBarriers } from './medianBarrier';
import { buildOakIslandCrossing, onCommuterTracks } from './railCrossing';
import { onStadium } from './stadiumField';
import { onPromenade } from './beachPavilions';
import { NORTHGATE_TREES, isNorthgateRow, northgateWalls, onNorthgate } from './northgate';
import { SUFFOLK_TREES, clearedAtSuffolk, onSuffolkSite, suffolkLamps } from './suffolkDowns';
import { buildHealthCenter } from './healthCenter';
import {
  BuiltBasketballCourt,
  BuiltTennisCourt,
  buildRevereParksAndCourts,
  isInsideAthleticArea,
  isNearBasketballCourt,
  isNearTennisCourt,
  registerSportsTerracePads,
} from './parksAndCourts';
import { refineAroundCourts } from './courtGround';
import { slabOf } from '../data/courts';
import { buildRevereTrafficAndSigns, TrafficControlState } from './trafficAndSigns';
import { TruckYard } from './truckYard';
import {
  SpatialChunkManager,
  batchStaticGroupByMaterial,
  buildChunkedBufferMeshes,
  buildChunkedInstancedMesh,
  buildChunkedShadows,
  InstancedPlacement,
} from './spatialChunks';
import { upgradeInstancedGltfProp } from './externalModels';
import aerialMapUrl from '../assets/revere-aerial.jpg';

export type TimeOfDay = 'golden' | 'day' | 'night';

export interface ParkedCarSpot {
  x: number;
  z: number;
  heading: number;
  car: NpcCarSpec;
  paint: number;
  /** Takes the car off the street, for when the player drives away in it. */
  take: () => void;
}

import {
  SpatialColliderGrid,
  RoadClearanceGrid,
} from './spatialGrid';
export type { BuildingCollider } from './spatialGrid';
export { SpatialColliderGrid, RoadClearanceGrid } from './spatialGrid';

import { PICKED, type WeatherNow } from '../net/weather';
import type { Ground } from './streetPeople';

export interface CityWorld {
  group: THREE.Group;
  buildingsGroup: THREE.Group;
  roadsMesh: THREE.Group;
  sidewalksMesh: THREE.Group;
  getWalkSurfaceY: (x: number, z: number, currentY?: number) => number;
  /** Whether the map has a lawn, a park or a marsh there. To within a few meters. */
  isGrassAt: (x: number, z: number) => boolean;
  constrainWalkPosition: (x: number, z: number, y: number) => { x: number; z: number } | null;
  /** What passersby need to know of the city. */
  footing: Ground;
  basketballCourts: BuiltBasketballCourt[];
  tennisCourts: BuiltTennisCourt[];
  blueLine: BlueLineSystem;
  parkedCars: ParkedCarSpot[];
  /** Call once the camera is where it will be in this frame. */
  drawParkedCars: (camera: THREE.Camera) => void;
  queryTrafficControl: (x: number, z: number, ux: number, uz: number) => TrafficControlState;
  /** Meters to the closest red light and stop sign lines ahead, for the autopilot. */
  queryStopLines: (x: number, z: number, ux: number, uz: number) => { red: number; sign: number; light: number };
  aerialGround: THREE.Mesh;
  oceanMesh: THREE.Mesh;
  beaconsGroup: THREE.Group;
  lampGlowMaterial: THREE.MeshBasicMaterial;
  buildingMaterials: THREE.MeshStandardMaterial[];
  collider: SpatialColliderGrid;
  checkpointMesh: THREE.Group;
  /** `sun` is where the sun or moon is seen, when it is not where it usually is at that time of day. */
  setTimeAtmosphere: (time: TimeOfDay, sun?: [number, number, number]) => void;
  setWeather: (now: WeatherNow) => void;
  setViewDistanceScale: (viewScale: number, shadowScale?: number) => void;
  /** Finishes all houses in view on each update, so test pictures never catch the city half drawn. */
  setInstantHouses: (on: boolean) => void;
  /** `clock` runs the traffic lights. Everyone in a room has the same one. */
  update: (dt: number, elapsed: number, focusX?: number, focusZ?: number, clock?: number) => void;
}

interface GeomBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors?: number[];
  indices: number[];
}

export function createBuffers(withColors = false): GeomBuffers {
  return {
    positions: [],
    normals: [],
    uvs: [],
    ...(withColors ? { colors: [] } : {}),
    indices: [],
  };
}

function finalizeGeometry(buf: GeomBuffers, fixWinding = false): THREE.BufferGeometry {
  if (fixWinding) {
    // Make every triangle's front face (CCW) agree with its declared outward normal, so
    // single-sided building materials never cull the outside of walls, roofs and boxes.
    const P = buf.positions;
    const N = buf.normals;
    const I = buf.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const gx = uy * vz - uz * vy;
      const gy = uz * vx - ux * vz;
      const gz = ux * vy - uy * vx;
      if (gx * N[a] + gy * N[a + 1] + gz * N[a + 2] < 0) {
        const tmp = I[t + 1];
        I[t + 1] = I[t + 2];
        I[t + 2] = tmp;
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  if (buf.colors && buf.colors.length > 0) {
    geom.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3));
  }
  geom.setIndex(buf.indices);
  geom.computeBoundingSphere();
  return geom;
}

function hexToLinearRgb(hex: number): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function pushColorVerts(buf: GeomBuffers, count: number, rgb: [number, number, number]): void {
  if (!buf.colors) return;
  for (let i = 0; i < count; i++) {
    buf.colors.push(rgb[0], rgb[1], rgb[2]);
  }
}

function ensureCCW(pts: [number, number][]): [number, number][] {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area > 0 ? pts : [...pts].reverse();
}

function appendOrientedBox(
  buf: GeomBuffers,
  cx: number,
  yBottom: number,
  cz: number,
  tx: number,
  tz: number,
  nx: number,
  nz: number,
  widthAlongT: number,
  height: number,
  depthAlongN: number,
  colorRgb?: [number, number, number],
  uvRect?: [number, number, number, number]
): void {
  const hw = widthAlongT * 0.5;
  const hd = depthAlongN * 0.5;
  const y0 = yBottom;
  const y1 = yBottom + height;

  const c0x = cx - tx * hw - nx * hd;
  const c0z = cz - tz * hw - nz * hd;
  const c1x = cx + tx * hw - nx * hd;
  const c1z = cz + tz * hw - nz * hd;
  const c2x = cx + tx * hw + nx * hd;
  const c2z = cz + tz * hw + nz * hd;
  const c3x = cx - tx * hw + nx * hd;
  const c3z = cz - tz * hw + nz * hd;

  const faces: [number[], number[]][] = [
    [[c0x, y1, c0z, c3x, y1, c3z, c2x, y1, c2z, c1x, y1, c1z], [0, 1, 0]],
    [[c3x, y0, c3z, c2x, y0, c2z, c2x, y1, c2z, c3x, y1, c3z], [nx, 0, nz]],
    [[c1x, y0, c1z, c0x, y0, c0z, c0x, y1, c0z, c1x, y1, c1z], [-nx, 0, -nz]],
    [[c2x, y0, c2z, c1x, y0, c1z, c1x, y1, c1z, c2x, y1, c2z], [tx, 0, tz]],
    [[c0x, y0, c0z, c3x, y0, c3z, c3x, y1, c3z, c0x, y1, c0z], [-tx, 0, -tz]],
  ];

  const [u0, v0, u1, v1] = uvRect ?? [0, 0, 1, 1];
  for (const [verts, norm] of faces) {
    const base = buf.positions.length / 3;
    buf.positions.push(...verts);
    for (let k = 0; k < 4; k++) {
      buf.normals.push(norm[0], norm[1], norm[2]);
    }
    buf.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    if (colorRgb) pushColorVerts(buf, 4, colorRgb);
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function appendQuad(
  buf: GeomBuffers,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  uScale: number,
  vScale: number,
  colorRgb?: [number, number, number],
  outFrom?: [number, number, number]
): void {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  let l = Math.hypot(nx, ny, nz) || 1;
  if (outFrom) {
    // Point the normal away from the building's interior (winding is fixed in finalizeGeometry).
    const dx = (p0[0] + p2[0]) * 0.5 - outFrom[0];
    const dy = (p0[1] + p2[1]) * 0.5 - outFrom[1];
    const dz = (p0[2] + p2[2]) * 0.5 - outFrom[2];
    if (nx * dx + ny * dy + nz * dz < 0) l = -l;
  }
  nx /= l; ny /= l; nz /= l;

  const base = buf.positions.length / 3;
  buf.positions.push(...p0, ...p1, ...p2, ...p3);
  buf.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  buf.uvs.push(0, 0, uScale, 0, uScale, vScale, 0, vScale);
  if (colorRgb) pushColorVerts(buf, 4, colorRgb);
  buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function appendTri(
  buf: GeomBuffers,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  colorRgb?: [number, number, number],
  outFrom?: [number, number, number],
  uvTri?: [number, number, number, number, number, number]
): void {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  let l = Math.hypot(nx, ny, nz) || 1;
  if (outFrom) {
    const dx = (p0[0] + p1[0] + p2[0]) / 3 - outFrom[0];
    const dy = (p0[1] + p1[1] + p2[1]) / 3 - outFrom[1];
    const dz = (p0[2] + p1[2] + p2[2]) / 3 - outFrom[2];
    if (nx * dx + ny * dy + nz * dz < 0) l = -l;
  }
  nx /= l; ny /= l; nz /= l;

  const base = buf.positions.length / 3;
  buf.positions.push(...p0, ...p1, ...p2);
  buf.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  if (uvTri) {
    buf.uvs.push(...uvTri);
  } else {
    buf.uvs.push(0, 0, 1, 0, 0.5, 0.45);
  }
  if (colorRgb) pushColorVerts(buf, 3, colorRgb);
  buf.indices.push(base, base + 1, base + 2);
}

// Upgraded 512x512 dimensional roof shingle albedo + tangent-space normalMap imported from ./textures

// Authentic Northeast Massachusetts / North Shore siding color palette for homes without a Mapillary photo (18 distinct tones)
const NEW_ENGLAND_SIDING_PALETTE = [
  0xe8e5dc, // crisp New England white
  0xdcd4c4, // warm clapboard cream
  0xbcc4ca, // coastal light gray
  0x8a97a2, // weathered slate gray
  0x718598, // Cape Cod blue-gray
  0xc9bfaa, // sandy beige
  0x96a494, // muted coastal sage
  0xe0d1a6, // pale butter yellow
  0xa29380, // weathered cedar taupe
  0xb2bac2, // cool mist gray
  0xc4af98, // warm driftwood tan
  0x667482, // classic Revere charcoal-blue
  0x8fa7b3, // dusty seafoam blue
  0x8c9282, // colonial olive-gray
  0xe2dccb, // warm linen ivory
  0x9b5a52, // weathered barn-red clapboard
  0x5b6c7e, // colonial slate-navy
  0xb8ad9c, // warm pebble khaki
];

/** Strong spatial anti-repetition integer hash so adjacent homes on the same street get uncorrelated styles, colors, porches & flips. */
function buildingSpatialHash(cx: number, cz: number, salt = 0): number {
  let h = (Math.round(cx * 2) * 374761393 + Math.round(cz * 2) * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function isPhotoTintStyle(styleIdx: number): boolean {
  return isPhotoTintStyleIndex(styleIdx);
}

const MODERN_DARK_BRANDS = new Set([
  'mcdonalds',
  'tacobell',
  'wendys',
  'starbucks',
  'verizon',
  'harley',
  'dryft',
  'fineline',
  'nicksbistro',
  'missionbeach',
  'amazon',
]);

const PLAZA_STUCCO_BRANDS = new Set([
  'marketbasket',
  'stopandshop',
  'target',
  'bjs',
  'burlington',
  'marshalls',
  'pricerite',
  'cvs',
  'walgreens',
  'dollartree',
  'dollargeneral',
  'dunkin',
  'popeyes',
  'ihop',
  'kellys',
  'seveneleven',
  'boa',
  'easternbank',
  'tmobile',
  'pearlevision',
  'extraspace',
  'planetfitness',
  'advanceauto',
]);

export function pickFacadeStyle(b: BuildingData): number {
  const arch = b.a ?? 3;
  const col = b.c ?? 0;
  const br = b.br;
  const bk = b.bk;
  const cx = b.ob ? b.ob[0] : b.p[0][0];
  const cz = b.ob ? b.ob[1] : b.p[0][1];
  const hHash = buildingSpatialHash(cx, cz, col * 17 + 3);
  const h = b.h;

  // 1. Branded civic, fire, church, school, hotel & chain architectural matches
  if (br === 'fire') return 10; // Classic red-brick Revere firehouse with red bay doors
  if (br === 'cityhall' || br === 'library' || br === 'police' || bk === 'civic') return 8; // Limestone civic
  if (br === 'church' || bk === 'church') return 13; // Stone & stained-glass church
  if (br === 'school' || bk === 'school') return 12; // Warm ochre institutional brick school
  if (arch === 8 || bk === 'industrial') return 9; // Corrugated steel warehouse / auto shop

  // 2. Beachfront Towers & Hotels (4 distinct designs!)
  if (arch === 0) {
    if (bk === 'hotel' || br === 'springhill' || br === 'fourpoints' || br === 'hampton' || br === 'comfortinn' || br === 'holidayinn') {
      return 1; // Warm sand/limestone coastal hotel
    }
    const lowerName = (b.n ?? '').toLowerCase();
    if (lowerName.includes('eliot') || lowerName.includes('ryder') || lowerName.includes('beachmont')) return 2;
    if (lowerName.includes('modera') || lowerName.includes('amaya') || lowerName.includes('point of pines')) return 3;
    return hHash % 4; // 0=white glass, 1=sand limestone, 2=dark slate glass, 3=coastal brick tower
  }

  // 3. Commercial, Chains, Plazas & Storefronts — strictly match 1-story vs multi-story!
  if (arch === 1) {
    if (br === 'santander') return 39; // 330 Broadway: 1-story warm red-brick bank
    if (br === 'volare') return 6; // 388 Broadway: 1-story crisp cream/off-white stucco corner restaurant
    if (br === 'rodeway') return 11; // 309 American Legion Hwy: 2-story warm red-brick motel
    if (br && MODERN_DARK_BRANDS.has(br)) return 7; // Dark slate & cedar wood-slat modern commercial
    if (br && PLAZA_STUCCO_BRANDS.has(br)) return 6; // Northgate / Squire Rd cream EIFS plaza stucco
    if (b.tn && b.tn.length >= 2) return 6; // Multi-tenant shopping center plaza
    const isNorthgateCorridor = cz < -700 && cx < -200;
    const isLargeFootprint = Boolean(b.ob && b.ob[4] * b.ob[5] > 160);
    if (h < 7.8) {
      // 1-story commercial buildings NEVER get 3-story storefront textures!
      if (isNorthgateCorridor || isLargeFootprint) {
        const plaza1Styles = [6, 7, 40, 39, 6, 7];
        return plaza1Styles[hHash % plaza1Styles.length];
      }
      // Broadway, Shirley Ave & Beachmont varied 1-story local shops (red brick, buff brick, clapboard, stucco, modern)
      const shop1Styles = [39, 40, 41, 6, 7, 39, 40, 41];
      return shop1Styles[hHash % shop1Styles.length];
    }
    // Multi-story commercial (2-3 story mixed-use Broadway / Shirley Ave brick storefronts)
    const rowStyles = [4, 5, 4, 5, 7];
    return rowStyles[hHash % rowStyles.length];
  }

  // 4. Brick Apartments & Multi-Unit Buildings (3 distinct masonry styles!)
  if (arch === 5) {
    if (br === 'rodeway') return 11; // 309 American Legion Hwy: 2-story red-brick motel
    if (bk === 'hotel') return 1;
    const aptStyles = [11, 12, 3, 11, 12];
    return aptStyles[hHash % aptStyles.length];
  }

  // 5. Detached Garage / Carriage Shed
  if (arch === 6) return 25;

  // 6. RESIDENTIAL HOMES — STRICTLY match facade story count to actual building height b.h,
  // with strong spatial anti-clumping across 25 distinct residential architectural styles!
  const isPointOfPines = cz < -1200 && cx > 350;
  const maxDim = b.ob ? Math.max(b.ob[4], b.ob[5]) * 2 : 9.0;

  // 3-story homes (Revere Triple-Deckers, h >= 8.8m) -> 3 distinct triple-decker layouts (17, 37, 38)!
  if (h >= 8.8) {
    const tripleStyles = [17, 37, 38];
    return tripleStyles[hHash % tripleStyles.length];
  }

  // 1-story homes (h < 5.9m): 11 distinct 1-story layouts (18, 22, 24, 26, 27, 28, 29, 30, 31, 32, 33)
  if (h < 5.9) {
    if (isPointOfPines) {
      const popStyles = [24, 18, 27, 30, 31, 33, 28, 26, 32];
      return popStyles[hHash % popStyles.length];
    }
    if (arch === 7 || maxDim >= 11.2) {
      // Wider ranches & capes: favor ranch, bay-window, garage-ranch & modern ranch mixed with cottages
      const ranch1Styles =
        b.wc !== undefined
          ? [26, 28, 29, 32, 18, 30, 31, 33, 27]
          : [26, 28, 29, 22, 32, 18, 30, 31, 33, 27];
      return ranch1Styles[hHash % ranch1Styles.length];
    }
    // Compact Capes & cottages across Revere neighborhoods
    const cape1Styles =
      b.wc !== undefined
        ? [18, 27, 28, 30, 31, 33, 26, 29, 32]
        : [18, 27, 28, 30, 31, 33, 26, 24, 22, 32, 29];
    return cape1Styles[hHash % cape1Styles.length];
  }

  // 2-story homes (5.9m <= h < 8.8m): 10 distinct 2-story layouts (14, 15, 16, 19, 20, 21, 23, 34, 35, 36)
  if (arch === 7) {
    const raisedStyles =
      b.wc !== undefined
        ? [15, 19, 34, 35, 36, 14, 23]
        : [23, 15, 19, 34, 35, 36, 14, 21];
    return raisedStyles[hHash % raisedStyles.length];
  }
  if (arch === 2) {
    const twoFamStyles = [16, 36, 15, 35, 19, 14, 34];
    return twoFamStyles[hHash % twoFamStyles.length];
  }
  if (b.wc !== undefined) {
    const photo2Styles = [14, 15, 16, 19, 34, 35, 36, 21];
    return photo2Styles[hHash % photo2Styles.length];
  }
  const colonial2Mix = [14, 15, 16, 19, 20, 21, 23, 34, 35, 36];
  return colonial2Mix[hHash % colonial2Mix.length];
}

function extractHouseNumber(ad?: string): string | null {
  if (!ad) return null;
  const trimmed = ad.trim();
  const m = trimmed.match(/^(\d{1,5}[A-DRa-dr]?)(?:\s*[;-]\s*(\d{1,5}[A-DRa-dr]?))?/);
  if (!m) return null;
  // Keep plaque concise & realistic (single primary number, e.g. "28", "77R", "418", "921")
  return m[1].toUpperCase();
}

function appendPlaqueQuad(
  buf: GeomBuffers,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  rz: number,
  nx: number,
  nz: number,
  w: number,
  h: number,
  u0: number,
  u1: number
): void {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const base = buf.positions.length / 3;
  // Left-to-right along viewer's right vector (rx, rz) = (nz, -nx)
  buf.positions.push(
    cx - rx * hw, cy - hh, cz - rz * hw,
    cx + rx * hw, cy - hh, cz + rz * hw,
    cx + rx * hw, cy + hh, cz + rz * hw,
    cx - rx * hw, cy + hh, cz - rz * hw
  );
  buf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
  buf.uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
  buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function appendHouseAddressPlaque(
  numStr: string,
  px: number,
  py: number,
  pz: number,
  nx: number,
  nz: number,
  plaqueBackBuf: GeomBuffers,
  plaqueDigitBuf: GeomBuffers
): void {
  const chars = numStr.slice(0, 6);
  if (chars.length === 0) return;
  const rx = nz;
  const rz = -nx;
  const charW = 0.175;
  const plaqueH = 0.34;
  const plaqueW = Math.max(0.46, chars.length * charW + 0.20);

  appendPlaqueQuad(plaqueBackBuf, px, py, pz, rx, rz, nx, nz, plaqueW, plaqueH, 0, 1);

  const slotStep = 1 / ADDRESS_DIGIT_CHARS.length;
  const digitH = 0.27;
  const totalDigitW = chars.length * charW;
  const startOff = -totalDigitW * 0.5 + charW * 0.5;
  const dx = px + nx * 0.014;
  const dz = pz + nz * 0.014;

  for (let i = 0; i < chars.length; i++) {
    const idx = ADDRESS_DIGIT_CHARS.indexOf(chars[i]);
    if (idx < 0) continue;
    const off = startOff + i * charW;
    const u0 = idx * slotStep + 0.002;
    const u1 = (idx + 1) * slotStep - 0.002;
    appendPlaqueQuad(
      plaqueDigitBuf,
      dx + rx * off,
      py,
      dz + rz * off,
      rx,
      rz,
      nx,
      nz,
      charW * 0.96,
      digitH,
      u0,
      u1
    );
  }
}

/**
 * Grounded New England poured-concrete / granite entry stoop with graded steps (extended -0.55m
 * below grade so zero steps ever float on hills) and slim dark wrought-iron handrails!
 */
function appendConcreteSteps(
  stoopBuf: GeomBuffers,
  trimBuf: GeomBuffers,
  metalBuf: GeomBuffers,
  dmx: number,
  dmz: number,
  tx: number,
  tz: number,
  nx: number,
  nz: number,
  width: number,
  depth: number,
  topY: number,
  stepCount: number,
  railSides: -1 | 0 | 1 | 2 // -1=left, 1=right, 2=both, 0=none
): void {
  const bury = 0.55;
  const lx = dmx + nx * (depth * 0.5);
  const lz = dmz + nz * (depth * 0.5);
  // Solid concrete landing base anchored deep into hillside
  appendOrientedBox(stoopBuf, lx, -bury, lz, tx, tz, nx, nz, width, topY + bury - 0.055, depth);
  // Crisp bullnose granite/concrete landing cap slab
  appendOrientedBox(trimBuf, lx, topY - 0.055, lz, tx, tz, nx, nz, width + 0.08, 0.065, depth + 0.07);

  // Graded concrete treads descending smoothly from landing to yard/walkway
  const treadD = 0.30;
  const stepW = Math.min(width - 0.14, 1.38);
  for (let s = 1; s <= stepCount; s++) {
    const sy = Math.max(0.08, topY * (1 - s / (stepCount + 1)));
    const dist = depth + (s - 0.5) * treadD;
    const sx = dmx + nx * dist;
    const sz = dmz + nz * dist;
    appendOrientedBox(stoopBuf, sx, -bury, sz, tx, tz, nx, nz, stepW, sy + bury, treadD + 0.03);
  }

  // Slim matte-black New England wrought-iron newel posts & sloped handrails (0.04m profile — never chunky blocks!)
  if (railSides !== 0) {
    const sides = railSides === 2 ? [-1, 1] : [railSides];
    const railH = 0.84;
    const totalStepOut = depth + stepCount * treadD - 0.08;
    const halfSpan = stepW * 0.48;
    for (const side of sides) {
      const rx0 = dmx + tx * (halfSpan * side) + nx * 0.14;
      const rz0 = dmz + tz * (halfSpan * side) + nz * 0.14;
      const rx1 = dmx + tx * (halfSpan * side) + nx * Math.max(0.32, depth - 0.10);
      const rz1 = dmz + tz * (halfSpan * side) + nz * Math.max(0.32, depth - 0.10);
      const rx2 = dmx + tx * (halfSpan * side) + nx * totalStepOut;
      const rz2 = dmz + tz * (halfSpan * side) + nz * totalStepOut;

      // Landing corner post + bottom newel post
      appendOrientedBox(metalBuf, rx1, topY, rz1, tx, tz, nx, nz, 0.042, railH, 0.042);
      appendOrientedBox(metalBuf, rx2, 0.0, rz2, tx, tz, nx, nz, 0.044, railH + 0.14, 0.044);
      // Level landing top rail back to wall
      if (depth > 0.45) {
        const lmX = (rx0 + rx1) * 0.5;
        const lmZ = (rz0 + rz1) * 0.5;
        appendOrientedBox(metalBuf, lmX, topY + railH - 0.04, lmZ, tx, tz, nx, nz, 0.04, 0.042, depth - 0.22);
        // Subtle mid-landing picket
        appendOrientedBox(metalBuf, lmX, topY, lmZ, tx, tz, nx, nz, 0.025, railH - 0.04, 0.025);
      }
      // Smooth continuous diagonally-sloped wrought-iron handrail prism from landing post to bottom newel post
      const y1 = topY + railH - 0.02;
      const y2 = railH + 0.12;
      const hr = 0.021; // half-thickness of forged iron bar
      const pBase = metalBuf.positions.length / 3;
      const ptsRail: [number, number, number][] = [
        [rx1 - tx * hr, y1 - hr, rz1 - tz * hr],
        [rx1 + tx * hr, y1 - hr, rz1 + tz * hr],
        [rx1 + tx * hr, y1 + hr, rz1 + tz * hr],
        [rx1 - tx * hr, y1 + hr, rz1 - tz * hr],
        [rx2 - tx * hr, y2 - hr, rz2 - tz * hr],
        [rx2 + tx * hr, y2 - hr, rz2 + tz * hr],
        [rx2 + tx * hr, y2 + hr, rz2 + tz * hr],
        [rx2 - tx * hr, y2 + hr, rz2 - tz * hr],
      ];
      for (const p of ptsRail) {
        metalBuf.positions.push(p[0], p[1], p[2]);
        metalBuf.normals.push(0, 1, 0);
        metalBuf.uvs.push(0, 0);
      }
      // 4 side quads (top, bottom, left, right) along the diagonal bar
      const qFaces: [number, number, number, number][] = [
        [3, 2, 6, 7], // top
        [0, 4, 5, 1], // bottom
        [0, 3, 7, 4], // left
        [1, 5, 6, 2], // right
      ];
      for (const [a, b, c, d] of qFaces) {
        metalBuf.indices.push(pBase + a, pBase + b, pBase + c, pBase + a, pBase + c, pBase + d);
      }
      // Intermediate vertical iron baluster cleanly meeting the diagonal handrail
      const midX = (rx1 + rx2) * 0.5;
      const midZ = (rz1 + rz2) * 0.5;
      const midFootY = topY * 0.45;
      const midTopY = (y1 + y2) * 0.5;
      appendOrientedBox(metalBuf, midX, midFootY, midZ, tx, tz, nx, nz, 0.024, Math.max(0.2, midTopY - midFootY), 0.024);
    }
  }
}

/**
 * True sloped shingled shed porch/entry roof (angled roof surface + crisp thin white fascia — never a flat block!).
 */
function appendSlopedShedRoof(
  pitchedRoofBuf: GeomBuffers,
  trimBuf: GeomBuffers,
  mx: number,
  mz: number,
  tx: number,
  tz: number,
  nx: number,
  nz: number,
  width: number,
  depth: number,
  eaveY: number,
  rise: number,
  roofRgb: [number, number, number]
): void {
  const hw = width * 0.5 + 0.16;
  const dOut = depth + 0.20;
  const yBack = eaveY + rise;
  const pBL: [number, number, number] = [mx - tx * hw, yBack, mz - tz * hw];
  const pBR: [number, number, number] = [mx + tx * hw, yBack, mz + tz * hw];
  const pFR: [number, number, number] = [mx + tx * hw + nx * dOut, eaveY, mz + tz * hw + nz * dOut];
  const pFL: [number, number, number] = [mx - tx * hw + nx * dOut, eaveY, mz - tz * hw + nz * dOut];
  const ctr: [number, number, number] = [mx + nx * (dOut * 0.5), eaveY - 0.5, mz + nz * (dOut * 0.5)];
  appendQuad(pitchedRoofBuf, pBL, pBR, pFR, pFL, Math.max(1, width / 2.6), Math.max(0.6, depth / 2.2), roofRgb, ctr);
  // Slim front fascia trim & soffit closure under eave
  appendOrientedBox(trimBuf, mx + nx * (dOut - 0.05), eaveY - 0.11, mz + nz * (dOut - 0.05), tx, tz, nx, nz, width + 0.30, 0.12, 0.10);
  appendOrientedBox(trimBuf, mx + nx * (depth * 0.5), eaveY - 0.09, mz + nz * (depth * 0.5), tx, tz, nx, nz, width + 0.12, 0.08, depth);
}

/**
 * True pitched triangular shingled gable entry portico hood (two sloped shingle planes + crisp white triangular pediment!).
 */
function appendGableHoodRoof(
  pitchedRoofBuf: GeomBuffers,
  trimBuf: GeomBuffers,
  dmx: number,
  dmz: number,
  tx: number,
  tz: number,
  nx: number,
  nz: number,
  width: number,
  depth: number,
  eaveY: number,
  peakRise: number,
  roofRgb: [number, number, number]
): void {
  const hw = width * 0.5 + 0.18;
  const dOut = depth + 0.20;
  const yPeak = eaveY + peakRise;
  const bL: [number, number, number] = [dmx - tx * hw, eaveY, dmz - tz * hw];
  const bR: [number, number, number] = [dmx + tx * hw, eaveY, dmz + tz * hw];
  const bP: [number, number, number] = [dmx, yPeak, dmz];
  const fL: [number, number, number] = [dmx - tx * hw + nx * dOut, eaveY, dmz - tz * hw + nz * dOut];
  const fR: [number, number, number] = [dmx + tx * hw + nx * dOut, eaveY, dmz + tz * hw + nz * dOut];
  const fP: [number, number, number] = [dmx + nx * dOut, yPeak, dmz + nz * dOut];
  const ctr: [number, number, number] = [dmx + nx * (dOut * 0.5), eaveY - 0.4, dmz + nz * (dOut * 0.5)];
  const slopeLen = Math.hypot(hw, peakRise);
  appendQuad(pitchedRoofBuf, bL, fL, fP, bP, Math.max(0.6, dOut / 2.2), Math.max(0.6, slopeLen / 2.2), roofRgb, ctr);
  appendQuad(pitchedRoofBuf, fR, bR, bP, fP, Math.max(0.6, dOut / 2.2), Math.max(0.6, slopeLen / 2.2), roofRgb, ctr);
  // Crisp white triangular front gable pediment + slim soffit beam
  const pedIn = depth + 0.12;
  const pedW = width * 0.5 + 0.04;
  const pedL: [number, number, number] = [dmx - tx * pedW + nx * pedIn, eaveY, dmz - tz * pedW + nz * pedIn];
  const pedR: [number, number, number] = [dmx + tx * pedW + nx * pedIn, eaveY, dmz + tz * pedW + nz * pedIn];
  const pedP: [number, number, number] = [dmx + nx * pedIn, yPeak - 0.05, dmz + nz * pedIn];
  appendTri(trimBuf, pedL, pedR, pedP, undefined, ctr);
  appendOrientedBox(trimBuf, dmx + nx * (depth * 0.5), eaveY - 0.10, dmz + nz * (depth * 0.5), tx, tz, nx, nz, width + 0.10, 0.11, depth);
}

/**
 * Authentic windowed gabled Cape Cod / Colonial roof dormer (real residential window UV + pitched gable shingle roof!).
 */
function appendGableDormer(
  wallBuf: GeomBuffers,
  pitchedRoofBuf: GeomBuffers,
  trimBuf: GeomBuffers,
  dmx: number,
  dmz: number,
  ux: number,
  uz: number,
  dnx: number,
  dnz: number,
  baseY: number,
  dormerW: number,
  dormerH: number,
  dormerD: number,
  wallRgb: [number, number, number] | undefined,
  roofRgb: [number, number, number],
  isResidentialAtlas: boolean
): void {
  // Side/rear dormer cheeks in solid siding, front face mapped to single residential window bay!
  const bodyUV: [number, number, number, number] | undefined = isResidentialAtlas
    ? [0.53, 0.18, 0.72, 0.82]
    : undefined;
  appendOrientedBox(wallBuf, dmx, baseY, dmz, ux, uz, dnx, dnz, dormerW, dormerH, dormerD, wallRgb, bodyUV);
  // Front windowed facade panel cleanly offset +0.025m in front of dormer box
  if (isResidentialAtlas) {
    const hw = dormerW * 0.46;
    const fx = dmx + dnx * (dormerD * 0.5 + 0.025);
    const fz = dmz + dnz * (dormerD * 0.5 + 0.025);
    const p0: [number, number, number] = [fx - ux * hw, baseY + 0.06, fz - uz * hw];
    const p1: [number, number, number] = [fx + ux * hw, baseY + 0.06, fz + uz * hw];
    const p2: [number, number, number] = [fx + ux * hw, baseY + dormerH - 0.06, fz + uz * hw];
    const p3: [number, number, number] = [fx - ux * hw, baseY + dormerH - 0.06, fz - uz * hw];
    const base = wallBuf.positions.length / 3;
    wallBuf.positions.push(...p0, ...p1, ...p2, ...p3);
    wallBuf.normals.push(dnx, 0, dnz, dnx, 0, dnz, dnx, 0, dnz, dnx, 0, dnz);
    // Single-window zone [0.76..0.99] upper half of residential atlas
    wallBuf.uvs.push(0.775, 0.54, 0.975, 0.54, 0.975, 0.96, 0.775, 0.96);
    if (wallRgb) pushColorVerts(wallBuf, 4, wallRgb);
    wallBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // Pitched triangular gable roof over dormer
  const eaveY = baseY + dormerH;
  const peakRise = dormerW * 0.34;
  const backX = dmx - dnx * (dormerD * 0.5);
  const backZ = dmz - dnz * (dormerD * 0.5);
  appendGableHoodRoof(pitchedRoofBuf, trimBuf, backX, backZ, ux, uz, dnx, dnz, dormerW + 0.04, dormerD, eaveY, peakRise, roofRgb);
}

export function appendBuildingArchitecture(
  b: BuildingData,
  styleIdx: number,
  wallBuf: GeomBuffers,
  flatRoofBuf: GeomBuffers,
  pitchedRoofBuf: GeomBuffers,
  trimPorchBuf: GeomBuffers,
  chimneyBrickBuf: GeomBuffers,
  awningBuf: GeomBuffers,
  plaqueBackBuf: GeomBuffers,
  plaqueDigitBuf: GeomBuffers,
  foundationBuf: GeomBuffers,
  stoopStoneBuf: GeomBuffers,
  metalRailBuf: GeomBuffers
): void {
  const pts = ensureCCW(b.p);
  const n = pts.length;
  if (n < 3) return;
  const elev = getFootprintElevationRange(pts);
  const baseY = elev.avgY + (elev.maxY - elev.avgY) * 0.45;
  const wallStart = wallBuf.positions.length;
  const flatStart = flatRoofBuf.positions.length;
  const pitchStart = pitchedRoofBuf.positions.length;
  const trimStart = trimPorchBuf.positions.length;
  const chimStart = chimneyBrickBuf.positions.length;
  const awnStart = awningBuf.positions.length;
  const pbStart = plaqueBackBuf.positions.length;
  const pdStart = plaqueDigitBuf.positions.length;
  const stoopStart = stoopStoneBuf.positions.length;
  const metalStart = metalRailBuf.positions.length;
  const h = b.h;
  const arch = b.a ?? 3;
  const variant = b.c ?? 0;
  const isResidentialAtlas = styleIdx >= 14 && styleIdx <= 38;
  const isTwoHalfComm = isTwoHalfCommercialStyle(styleIdx);
  const roofRgb = hexToLinearRgb(b.rc ?? 0x585d63);

  let cx = 0;
  let cz = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    cx += p[0];
    cz += p[1];
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  }
  cx /= n;
  cz /= n;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  // Spatial per-building hash decorrelates siding tint, front mirroring, side windows, porch type & roof shape!
  const bHash = buildingSpatialHash(cx, cz, variant * 31 + 7);
  const bHash2 = buildingSpatialHash(cx + 41, cz - 29, variant * 13 + 19);

  // Determine per-house linear tint color when using one of the photo-tintable facade batches
  let wallRgb: [number, number, number] | undefined;
  if (isPhotoTintStyle(styleIdx)) {
    const wallHex =
      b.wc !== undefined
        ? b.wc
        : NEW_ENGLAND_SIDING_PALETTE[bHash2 % NEW_ENGLAND_SIDING_PALETTE.length];
    wallRgb = hexToLinearRgb(wallHex);
  }

  // Horizontally mirror ~50% of asymmetrical 1- and 2-story houses so neighboring homes never clone door/window sides
  const flipFront = isResidentialAtlas && arch !== 2 && styleIdx !== 25 && (bHash & 1) === 1;

  const faceDirX = b.f !== undefined ? Math.sin(b.f) : 0;
  const faceDirZ = b.f !== undefined ? Math.cos(b.f) : 1;

  // Pass 1: identify which polygon edge faces the street (preferring substantial facade walls >= 4.2m
  // so small bump-outs never steal the house front facade!)
  let frontEdgeIdx = -1;
  let frontEdge: {
    mx: number;
    mz: number;
    tx: number;
    tz: number;
    nx: number;
    nz: number;
    len: number;
  } | null = null;
  let bestFrontScore = -Infinity;

  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 2.6) continue;
    const tx = dx / segLen;
    const tz = dz / segLen;
    const nx = dz / segLen;
    const nz = -dx / segLen;
    const dot = nx * faceDirX + nz * faceDirZ;
    const lenBonus = segLen >= 4.2 ? Math.min(segLen, 14) * 0.32 + 2.5 : segLen * 0.25;
    const score = dot * 10 + lenBonus;
    if (score > bestFrontScore) {
      bestFrontScore = score;
      frontEdgeIdx = i;
      frontEdge = {
        mx: (a[0] + c[0]) * 0.5,
        mz: (a[1] + c[1]) * 0.5,
        tx,
        tz,
        nx,
        nz,
        len: segLen,
      };
    }
  }

  const pushWallPanel = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    nx: number,
    nz: number,
    u0: number,
    u1: number,
    vTop: number
  ) => {
    const baseIdx = wallBuf.positions.length / 3;
    wallBuf.positions.push(x0, 0, z0, x1, 0, z1, x1, h, z1, x0, h, z0);
    wallBuf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    wallBuf.uvs.push(u0, 0, u1, 0, u1, vTop, u0, vTop);
    if (wallRgb) pushColorVerts(wallBuf, 4, wallRgb);
    wallBuf.indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
  };

  // Pass 2: Extruded Walls — non-repeating 3-zone residential & 2-half commercial UV mapping!
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.25) continue;

    const tx = dx / segLen;
    const tz = dz / segLen;
    const nx = dz / segLen;
    const nz = -dx / segLen;

    const pushSeg = (t0: number, t1: number, u0: number, u1: number, vTop = 1.0) => {
      if (t1 - t0 < 1e-4) return;
      pushWallPanel(
        a[0] + dx * t0,
        a[1] + dz * t0,
        a[0] + dx * t1,
        a[1] + dz * t1,
        nx,
        nz,
        u0,
        u1,
        vTop
      );
    };

    if (isResidentialAtlas) {
      if (i === frontEdgeIdx) {
        const frontU0 = flipFront ? 0.495 : 0.005;
        const frontU1 = flipFront ? 0.005 : 0.495;
        if (segLen > 12.6) {
          // Wide front wall (ranch / large 2-family): center a true-scale 9.8m entry facade flanked
          // by pure solid siding wings (with at most ONE asymmetrical accent window on one side — never cloned wings!)
          const mainSpan = 9.8;
          const wingLen = (segLen - mainSpan) * 0.5;
          const f0 = wingLen / segLen;
          const f1 = (wingLen + mainSpan) / segLen;
          const addWindowSide = wingLen >= 4.8 ? ((bHash >> 2) & 1) : -1;

          if (addWindowSide === 0) {
            const winFrac = 3.0 / segLen;
            const wMid = f0 * 0.5;
            pushSeg(0, wMid - winFrac * 0.5, 0.51, 0.74, 1.0);
            pushSeg(wMid - winFrac * 0.5, wMid + winFrac * 0.5, 0.76, 0.99, 1.0);
            pushSeg(wMid + winFrac * 0.5, f0, 0.51, 0.74, 1.0);
          } else {
            pushSeg(0, f0, 0.51, 0.74, 1.0);
          }

          pushSeg(f0, f1, frontU0, frontU1, 1.0);

          if (addWindowSide === 1) {
            const winFrac = 3.0 / segLen;
            const wMid = f1 + (1 - f1) * 0.5;
            pushSeg(f1, wMid - winFrac * 0.5, 0.51, 0.74, 1.0);
            pushSeg(wMid - winFrac * 0.5, wMid + winFrac * 0.5, 0.76, 0.99, 1.0);
            pushSeg(wMid + winFrac * 0.5, 1.0, 0.51, 0.74, 1.0);
          } else {
            pushSeg(f1, 1.0, 0.51, 0.74, 1.0);
          }
        } else {
          pushSeg(0, 1.0, frontU0, frontU1, 1.0);
        }
      } else if (styleIdx === 25) {
        // Detached garage side & rear walls: pure solid siding (or 1 single small side window if >= 6.5m)
        if (segLen >= 6.5 && ((bHash + i) & 1) === 0) {
          const wHalf = 1.4 / segLen;
          pushSeg(0, 0.5 - wHalf, 0.51, 0.74, 1.0);
          pushSeg(0.5 - wHalf, 0.5 + wHalf, 0.76, 0.99, 1.0);
          pushSeg(0.5 + wHalf, 1.0, 0.51, 0.74, 1.0);
        } else {
          pushSeg(0, 1.0, 0.51, 0.74, 1.0);
        }
      } else if (segLen < 5.2) {
        // Short bump-outs / alcoves / narrow sides: 100% pure windowless solid siding!
        pushSeg(0, 1.0, 0.51, 0.74, 1.0);
      } else if (segLen <= 11.4) {
        // Standard house side/rear wall: pure solid siding + ONE modest architectural window bay at hash-varied offset!
        const bayW = Math.min(3.1, segLen * 0.42);
        const halfFrac = (bayW * 0.5) / segLen;
        const rawCenter = 0.36 + (((bHash >> 3) + i * 5) % 6) * 0.055; // 0.36..0.635
        const center = Math.max(halfFrac + 0.08, Math.min(1 - halfFrac - 0.08, rawCenter));
        pushSeg(0, center - halfFrac, 0.51, 0.74, 1.0);
        pushSeg(center - halfFrac, center + halfFrac, 0.76, 0.99, 1.0);
        pushSeg(center + halfFrac, 1.0, 0.51, 0.74, 1.0);
      } else {
        // Long house side/rear wall (>11.4m): 2 (or at most 3 on 24m+ rows) spaced single-window bays separated by wide pure siding!
        const winCount = segLen >= 22.0 ? 3 : 2;
        const bayW = 3.0;
        const halfFrac = (bayW * 0.5) / segLen;
        const jitter = ((((bHash >> 4) + i * 3) % 5) - 2) * 0.018;
        let cursor = 0;
        for (let wi = 0; wi < winCount; wi++) {
          const baseCenter = (wi + 0.5) / winCount;
          const cPos = Math.max(
            cursor + halfFrac + 0.06,
            Math.min(1 - halfFrac - 0.06, baseCenter + jitter)
          );
          const w0 = cPos - halfFrac;
          const w1 = cPos + halfFrac;
          if (w0 > cursor + 0.005) {
            pushSeg(cursor, w0, 0.51, 0.74, 1.0);
          }
          pushSeg(w0, w1, 0.76, 0.99, 1.0);
          cursor = w1;
        }
        if (cursor < 0.995) {
          pushSeg(cursor, 1.0, 0.51, 0.74, 1.0);
        }
      }
    } else if (isTwoHalfComm) {
      // 2-HALF COMMERCIAL & INDUSTRIAL ATLAS:
      //   [0.00..0.50] = street-facing glass storefront / garage bay
      //   [0.50..0.75] = solid pilastered brick / stucco / steel masonry (ZERO windows!)
      //   [0.75..1.00] = solid masonry + single steel service door & louver vent
      const isMultiStoryComm = styleIdx === 4 || styleIdx === 5;
      const vTop = isMultiStoryComm ? Math.max(0.64, Math.min(1.0, h / 10.6)) : 1.0;
      const faceDot = nx * faceDirX + nz * faceDirZ;
      const isCommFront = i === frontEdgeIdx || (faceDot > 0.35 && segLen >= 7.5);

      if (!isCommFront) {
        // Side & rear commercial walls (e.g., Northgate's 291m rear & side walls): solid pilastered masonry!
        // Insert at most one steel service-door bay every ~38m on long back walls — ZERO fake storefront windows!
        const panels = Math.max(1, Math.round(segLen / 14.0));
        const serviceStep = segLen >= 20.0 ? Math.max(3, Math.round(38.0 / (segLen / panels))) : 999;
        for (let pi = 0; pi < panels; pi++) {
          const t0 = pi / panels;
          const t1 = (pi + 1) / panels;
          const wantServiceDoor = segLen >= 20.0 && pi > 0 && pi < panels - 1 && pi % serviceStep === 1;
          if (wantServiceDoor) {
            const pLen = (t1 - t0) * segLen;
            const doorFrac = Math.min((t1 - t0) * 0.45, 4.4 / segLen);
            const mid = (t0 + t1) * 0.5;
            if (pLen > 5.5) {
              pushSeg(t0, mid - doorFrac * 0.5, 0.51, 0.74, vTop);
              pushSeg(mid - doorFrac * 0.5, mid + doorFrac * 0.5, 0.76, 0.99, vTop);
              pushSeg(mid + doorFrac * 0.5, t1, 0.51, 0.74, vTop);
            } else {
              pushSeg(t0, t1, 0.76, 0.99, vTop);
            }
          } else {
            pushSeg(t0, t1, 0.51, 0.74, vTop);
          }
        }
      } else if (segLen <= 14.5) {
        // Single retail storefront facade
        pushSeg(0, 1.0, 0.005, 0.495, vTop);
      } else {
        // Long strip-plaza front wall (Northgate / Squire Rd): alternate distinct ~10.5m storefronts
        // with ~2.6m solid masonry divider piers so suites never blur into endless copy-pasted glass!
        const endPierM = 1.4;
        const innerLen = Math.max(6.0, segLen - endPierM * 2);
        const numShops = Math.max(2, Math.round(innerLen / 13.0));
        const pierM = 2.5;
        const shopM = Math.max(5.5, (innerLen - pierM * (numShops - 1)) / numShops);
        let dist = 0;
        pushSeg(0, endPierM / segLen, 0.515, 0.62, vTop);
        dist += endPierM;
        for (let si = 0; si < numShops; si++) {
          const s0 = dist / segLen;
          const s1 = Math.min(1.0, (dist + shopM) / segLen);
          pushSeg(s0, s1, 0.005, 0.495, vTop);
          dist += shopM;
          if (si < numShops - 1) {
            const p0 = dist / segLen;
            const p1 = Math.min(1.0, (dist + pierM) / segLen);
            pushSeg(p0, p1, 0.515, 0.64, vTop);
            dist += pierM;
          }
        }
        if (dist < segLen - 0.1) {
          pushSeg(dist / segLen, 1.0, 0.515, 0.62, vTop);
        }
      }
    } else {
      // Multi-story apartments, schools, civic buildings, firehouses, churches & beachfront towers:
      // Exact floor-count vertical cropping so 2-story brick apts never squash 4 floors & 4-story apts never double to 8!
      let vTop = 1.0;
      if (styleIdx === 11) {
        // brickApt (4-story atlas)
        vTop = Math.max(0.25, Math.min(1.0, Math.round(h / 3.25) / 4));
      } else if (styleIdx === 12) {
        // schoolBrick (3-story atlas)
        vTop = Math.max(0.33, Math.min(1.0, Math.round(h / 3.6) / 3));
      } else if (styleIdx <= 3) {
        // Beachfront towers & hotels (~6 upper floors + lobby = ~21m per tile)
        vTop = Math.max(0.45, Math.min(1.9, h / 21.0));
      } else {
        // Civic stone (8), firehouse (10), church (13)
        vTop = 1.0;
      }
      const u1 = segLen < 5.0 ? 0.5 : Math.max(1, Math.round(segLen / 12.0));
      pushWallPanel(a[0], a[1], c[0], c[1], nx, nz, 0, u1, vTop);
    }

    // Beachfront Condo projecting 3D balconies (safely inset from corners; skip flush glass hotels like SpringHill Suites!)
    const bNameLow = (b.n ?? '').toLowerCase();
    const isFlushHotel =
      bNameLow.includes('suites') ||
      bNameLow.includes('hotel') ||
      bNameLow.includes('marriott') ||
      bNameLow.includes('hampton') ||
      bNameLow.includes('inn');
    if (arch === 0 && !isFlushHotel && segLen >= 8.2 && h >= 15) {
      const bW = Math.min(segLen - 2.8, 13.5);
      for (let by = 4.4; by < h - 2.0; by += 3.5) {
        appendOrientedBox(
          trimPorchBuf,
          (a[0] + c[0]) * 0.5 + nx * 0.52,
          by,
          (a[1] + c[1]) * 0.5 + nz * 0.52,
          tx,
          tz,
          nx,
          nz,
          bW,
          0.22,
          1.05
        );
        // Dark metal/glass balcony balustrade rail along outer slab edge
        appendOrientedBox(
          metalRailBuf,
          (a[0] + c[0]) * 0.5 + nx * 0.98,
          by + 0.22,
          (a[1] + c[1]) * 0.5 + nz * 0.98,
          tx,
          tz,
          nx,
          nz,
          bW - 0.1,
          0.86,
          0.08
        );
      }
    }

    // Brick Commercial / Apartment projecting cornice
    if ((arch === 1 || arch === 5) && segLen >= 3.0) {
      appendOrientedBox(
        trimPorchBuf,
        (a[0] + c[0]) * 0.5 + nx * 0.24,
        h - 0.18,
        (a[1] + c[1]) * 0.5 + nz * 0.24,
        tx,
        tz,
        nx,
        nz,
        segLen + 0.35,
        0.42,
        0.55
      );
    }
  }

  // 2. Street-Facing Architectural Facade Details (Door-Aligned Porches, Sunrooms, Stoops, Bay Windows & Address Plaques)
  if (frontEdge) {
    const { mx, mz, tx, tz, nx, nz, len } = frontEdge;
    const facadeSpan = Math.min(len, 9.8);
    const rawDoorOff = isResidentialAtlas ? getStyleDoorOffsetRatio(styleIdx) : 0;
    const doorShift = (flipFront ? -rawDoorOff : rawDoorOff) * facadeSpan;
    const dmx = mx + tx * doorShift;
    const dmz = mz + tz * doorShift;

    // Track where to mount this house's realistic street-facing address plaque (centered cleanly above door lintel!)
    let plaqueX = dmx + nx * 0.13;
    let plaqueY = Math.min(h - 0.48, 2.66);
    let plaqueZ = dmz + nz * 0.13;

    if (arch === 2) {
      // CLASSIC REVERE TRIPLE-DECKER: 3 realistic, non-blocky Greater Boston architectural variants (ZERO pixel stick scaffolding!)
      const isRightEntry = styleIdx === 37;
      const isCenterEntry = styleIdx === 38;
      const tdVariant = bHash % 3;
      const hasBay = !isCenterEntry && len >= 6.8;

      if (tdVariant === 0) {
        // Variant 0: Clean Bay-Front Triple-Decker + Pitched Gable Door Portico + Graded Granite/Concrete Steps & Iron Handrails
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.85, 1.05, 0.56, 3, 2);
        const hoodY = Math.min(2.85, h - 1.2);
        appendGableHoodRoof(pitchedRoofBuf, trimPorchBuf, dmx, dmz, tx, tz, nx, nz, 1.95, 1.05, hoodY, 0.55, roofRgb);
        // Slim diagonal architectural corbel brackets supporting gable hood
        for (const s of [-0.42, 0.42]) {
          appendOrientedBox(
            trimPorchBuf,
            dmx + tx * (1.95 * s) + nx * 0.36,
            hoodY - 0.38,
            dmz + tz * (1.95 * s) + nz * 0.36,
            tx,
            tz,
            nx,
            nz,
            0.09,
            0.34,
            0.52
          );
        }
        plaqueX = dmx + nx * 1.18;
        plaqueY = hoodY + 0.16;
        plaqueZ = dmz + nz * 1.18;
      } else if (tdVariant === 1) {
        // Variant 1: Classic Enclosed 3-Story Windowed New England Sun-Porch Stack + Concrete Entry Steps
        const sunW = Math.min(len * 0.40, 3.6);
        const sunD = 1.25;
        const sunShift = isCenterEntry ? 0 : isRightEntry ? len * 0.20 : -len * 0.20;
        const smx = mx + tx * sunShift;
        const smz = mz + tz * sunShift;
        const spx = smx + nx * (sunD * 0.5);
        const spz = smz + nz * (sunD * 0.5);
        const sunH = h - 0.45;
        const sunUv: [number, number, number, number] = isRightEntry
          ? [0.255, 0.04, 0.415, 0.96]
          : [0.066, 0.04, 0.234, 0.96];
        // Concrete foundation under sunroom
        appendOrientedBox(stoopStoneBuf, spx, -0.55, spz, tx, tz, nx, nz, sunW, 1.05, sunD);
        // Windowed enclosed 3-story sun-porch volume
        appendOrientedBox(wallBuf, spx, 0.50, spz, tx, tz, nx, nz, sunW, Math.max(2.2, sunH - 0.50), sunD, wallRgb, sunUv);
        // Clean horizontal white belt courses between floors + sloped shingle cap
        const tiers = h >= 8.8 ? 3 : 2;
        const flH = (sunH - 0.50) / tiers;
        for (let t = 1; t < tiers; t++) {
          appendOrientedBox(trimPorchBuf, spx, 0.50 + t * flH - 0.06, spz, tx, tz, nx, nz, sunW + 0.10, 0.11, sunD + 0.08);
        }
        appendSlopedShedRoof(pitchedRoofBuf, trimPorchBuf, smx, smz, tx, tz, nx, nz, sunW, sunD, sunH, 0.42, roofRgb);
        // Clean concrete entry steps aligned to the entry door (opposite or front of sunroom)
        const stepX = isCenterEntry ? smx + nx * sunD : dmx;
        const stepZ = isCenterEntry ? smz + nz * sunD : dmz;
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, stepX, stepZ, tx, tz, nx, nz, 1.72, 0.95, 0.52, 3, 2);
        plaqueX = stepX + nx * 0.12 + tx * 0.72;
        plaqueY = 2.38;
        plaqueZ = stepZ + nz * 0.12 + tz * 0.72;
      } else {
        // Variant 2: Solid-Parapet Stacked Triple-Decker Balcony (solid clapboard knee walls, slim 0.095m posts & sloped shingle roof!)
        const porchW = Math.min(len * 0.44, 3.9);
        const porchD = 1.40;
        const porchShift = hasBay ? (isRightEntry ? len * 0.19 : -len * 0.19) : 0;
        const pmx = mx + tx * porchShift;
        const pmz = mz + tz * porchShift;
        const px = pmx + nx * (porchD * 0.5);
        const pz = pmz + nz * (porchD * 0.5);
        const tiers = h >= 8.8 ? 3 : 2;
        const floorH = Math.min(3.05, (h - 0.85) / tiers);

        // Grounded poured-concrete base pier under the balcony stack (no floating gap!)
        appendOrientedBox(stoopStoneBuf, px, -0.55, pz, tx, tz, nx, nz, porchW, 1.13, porchD);
        // Graded concrete steps with matte-black wrought-iron handrails descending from ground-floor deck
        appendConcreteSteps(
          stoopStoneBuf,
          trimPorchBuf,
          metalRailBuf,
          pmx + nx * porchD,
          pmz + nz * porchD,
          tx,
          tz,
          nx,
          nz,
          1.62,
          0.42,
          0.58,
          3,
          2
        );

        for (let t = 0; t < tiers; t++) {
          const yFloor = 0.58 + t * floorH;
          // Deck fascia band
          appendOrientedBox(trimPorchBuf, px, yFloor - 0.06, pz, tx, tz, nx, nz, porchW + 0.10, 0.14, porchD + 0.08);
          // Solid siding knee-wall front & sides (0.86m tall — authentic Boston enclosed-rail triple-decker!)
          const kneeH = 0.86;
          appendOrientedBox(
            wallBuf,
            pmx + nx * (porchD - 0.07),
            yFloor + 0.08,
            pmz + nz * (porchD - 0.07),
            tx,
            tz,
            nx,
            nz,
            porchW,
            kneeH,
            0.14,
            wallRgb,
            [0.52, 0.18, 0.72, 0.48]
          );
          for (const side of [-1, 1]) {
            appendOrientedBox(
              wallBuf,
              pmx + tx * (porchW * 0.5 * side - 0.07 * side) + nx * (porchD * 0.5),
              yFloor + 0.08,
              pmz + tz * (porchW * 0.5 * side - 0.07 * side) + nz * (porchD * 0.5),
              tx,
              tz,
              nx,
              nz,
              0.14,
              kneeH,
              porchD,
              wallRgb,
              [0.52, 0.18, 0.72, 0.48]
            );
          }
          // Crisp white rail coping cap on top of knee-wall
          appendOrientedBox(trimPorchBuf, pmx + nx * (porchD - 0.07), yFloor + 0.08 + kneeH, pmz + nz * (porchD - 0.07), tx, tz, nx, nz, porchW + 0.10, 0.07, 0.20);
          // Slender corner columns (0.095m — architectural, never thick white pixel blocks!)
          for (const s of [-0.46, 0.46]) {
            appendOrientedBox(
              trimPorchBuf,
              pmx + tx * (porchW * s) + nx * (porchD - 0.09),
              yFloor + 0.08 + kneeH,
              pmz + tz * (porchW * s) + nz * (porchD - 0.09),
              tx,
              tz,
              nx,
              nz,
              0.095,
              Math.max(0.6, floorH - kneeH - 0.12),
              0.095
            );
          }
        }
        // True sloped shingle awning roof over top balcony!
        const topY = 0.58 + tiers * floorH;
        appendSlopedShedRoof(pitchedRoofBuf, trimPorchBuf, pmx, pmz, tx, tz, nx, nz, porchW, porchD, topY, 0.48, roofRgb);
        plaqueX = pmx + nx * (porchD + 0.08);
        plaqueY = 0.58 + floorH + 0.02;
        plaqueZ = pmz + nz * (porchD + 0.08);
      }

      // Iconic stacked bay window on triple-deckers (variants 0 & 2) with crisp trim & sloped roof cap!
      if (hasBay && tdVariant !== 1) {
        const bayShift = isRightEntry ? -len * 0.22 : len * 0.22;
        const bayUv: [number, number, number, number] = isRightEntry
          ? [0.066, 0.02, 0.234, 0.98]
          : [0.255, 0.02, 0.415, 0.98];
        const bayW = Math.min(2.35, len * 0.27);
        const bayD = 0.65;
        const bmx = mx + tx * bayShift;
        const bmz = mz + tz * bayShift;
        appendOrientedBox(stoopStoneBuf, bmx + nx * (bayD * 0.5), -0.55, bmz + nz * (bayD * 0.5), tx, tz, nx, nz, bayW, 1.15, bayD);
        appendOrientedBox(wallBuf, bmx + nx * (bayD * 0.5), 0.60, bmz + nz * (bayD * 0.5), tx, tz, nx, nz, bayW, h - 0.95, bayD, wallRgb, bayUv);
        appendSlopedShedRoof(pitchedRoofBuf, trimPorchBuf, bmx, bmz, tx, tz, nx, nz, bayW, bayD, h - 0.35, 0.32, roofRgb);
      }
    } else if (arch === 3) {
      // COLONIAL / TWO-FAMILY: 5 distinct, realistic New England residential entries (ZERO pixel stick scaffolding or red-brick cubes!)
      const entryStyle = (bHash >> 1) % 5;
      if (entryStyle === 0) {
        // 0: Classic Gabled Entry Portico + Slim 0.10m Columns + Graded Concrete Steps & Black Wrought-Iron Handrails
        const stoW = Math.min(len * 0.30, 2.25);
        const stoD = 1.15;
        const hoodY = Math.min(2.75, h - 0.75);
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, stoW, stoD, 0.52, 3, 2);
        for (const s of [-0.43, 0.43]) {
          appendOrientedBox(
            trimPorchBuf,
            dmx + tx * (stoW * s) + nx * (stoD - 0.10),
            0.52,
            dmz + tz * (stoW * s) + nz * (stoD - 0.10),
            tx,
            tz,
            nx,
            nz,
            0.105,
            hoodY - 0.60,
            0.105
          );
        }
        appendGableHoodRoof(pitchedRoofBuf, trimPorchBuf, dmx, dmz, tx, tz, nx, nz, stoW, stoD, hoodY, 0.62, roofRgb);
        plaqueX = dmx + nx * (stoD + 0.15);
        plaqueY = hoodY + 0.14;
        plaqueZ = dmz + nz * (stoD + 0.15);
      } else if (entryStyle === 1) {
        // 1: Cantilevered Sloped Entry Canopy with Architectural Brackets + Concrete Steps & Iron Handrails
        const hoodW = 1.72;
        const hoodD = 0.82;
        const hoodY = Math.min(2.72, h - 0.72);
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.78, 1.02, 0.48, 3, 2);
        appendSlopedShedRoof(pitchedRoofBuf, trimPorchBuf, dmx, dmz, tx, tz, nx, nz, hoodW, hoodD, hoodY, 0.38, roofRgb);
        for (const s of [-0.42, 0.42]) {
          appendOrientedBox(
            metalRailBuf,
            dmx + tx * (hoodW * s) + nx * 0.32,
            hoodY - 0.36,
            dmz + tz * (hoodW * s) + nz * 0.32,
            tx,
            tz,
            nx,
            nz,
            0.055,
            0.34,
            0.52
          );
        }
        plaqueX = dmx + nx * (hoodD + 0.09);
        plaqueY = hoodY - 0.04;
        plaqueZ = dmz + nz * (hoodD + 0.09);
      } else if (entryStyle === 2) {
        // 2: Compact Covered Front Stoop with Solid Clapboard Knee-Wall, Slim Posts & Sloped Shingle Roof
        const porchW = Math.min(len * 0.48, 3.7);
        const porchD = 1.42;
        const px = mx + nx * (porchD * 0.5);
        const pz = mz + nz * (porchD * 0.5);
        const porchH = Math.min(2.85, h * 0.52);
        appendOrientedBox(stoopStoneBuf, px, -0.55, pz, tx, tz, nx, nz, porchW, 1.07, porchD);
        appendOrientedBox(trimPorchBuf, px, 0.48, pz, tx, tz, nx, nz, porchW + 0.08, 0.07, porchD + 0.06);
        // Solid clapboard side & partial front knee-walls (leaving crisp open stair entrance!)
        const kneeH = 0.78;
        for (const side of [-1, 1]) {
          appendOrientedBox(
            wallBuf,
            mx + tx * (porchW * 0.5 * side - 0.07 * side) + nx * (porchD * 0.5),
            0.55,
            mz + tz * (porchW * 0.5 * side - 0.07 * side) + nz * (porchD * 0.5),
            tx,
            tz,
            nx,
            nz,
            0.14,
            kneeH,
            porchD,
            wallRgb,
            [0.52, 0.18, 0.72, 0.48]
          );
          appendOrientedBox(
            trimPorchBuf,
            mx + tx * (porchW * 0.45 * side) + nx * (porchD - 0.10),
            0.55 + kneeH,
            mz + tz * (porchW * 0.45 * side) + nz * (porchD - 0.10),
            tx,
            tz,
            nx,
            nz,
            0.10,
            Math.max(0.7, porchH - 0.55 - kneeH - 0.08),
            0.10
          );
        }
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx + nx * porchD, dmz + nz * porchD, tx, tz, nx, nz, 1.56, 0.35, 0.52, 3, 2);
        appendSlopedShedRoof(pitchedRoofBuf, trimPorchBuf, mx, mz, tx, tz, nx, nz, porchW, porchD, porchH, 0.52, roofRgb);
        plaqueX = mx + nx * (porchD + 0.12);
        plaqueY = porchH - 0.02;
        plaqueZ = mz + nz * (porchD + 0.12);
      } else if (entryStyle === 3) {
        // 3: Clean Flush Entry with Granite/Concrete Stoop, Graded Steps & Slim Black Wrought-Iron Handrails + Door Pediment
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.88, 1.05, 0.48, 3, 2);
        // Subtle architectural crown molding over front door
        appendOrientedBox(trimPorchBuf, dmx + nx * 0.12, Math.min(2.65, h - 0.6), dmz + nz * 0.12, tx, tz, nx, nz, 1.38, 0.14, 0.22);
      } else {
        // 4: Ground-Floor Projecting Bay Window + Clean Concrete Steps & Wrought-Iron Handrail at Door
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.72, 0.96, 0.46, 3, 1);
        if (len >= 7.2) {
          const baySide = doorShift >= 0 ? -1 : 1;
          const bmx = mx + tx * (len * 0.24 * baySide);
          const bmz = mz + tz * (len * 0.24 * baySide);
          const bayW = Math.min(2.4, len * 0.28);
          const bayD = 0.58;
          const bayTop = Math.min(2.85, h - 0.65);
          appendOrientedBox(stoopStoneBuf, bmx + nx * (bayD * 0.5), -0.55, bmz + nz * (bayD * 0.5), tx, tz, nx, nz, bayW, 1.08, bayD);
          appendOrientedBox(
            wallBuf,
            bmx + nx * (bayD * 0.5),
            0.53,
            bmz + nz * (bayD * 0.5),
            tx,
            tz,
            nx,
            nz,
            bayW,
            bayTop - 0.53,
            bayD,
            wallRgb,
            [0.77, 0.08, 0.98, 0.48]
          );
          appendSlopedShedRoof(pitchedRoofBuf, trimPorchBuf, bmx, bmz, tx, tz, nx, nz, bayW, bayD, bayTop, 0.30, roofRgb);
        }
      }
    } else if (arch === 4) {
      // CAPE COD / POINT OF PINES BEACH COTTAGE: 3 authentic refined New England entries (zero bulky boxes!)
      const capeStyle = (bHash >> 2) % 3;
      if (capeStyle === 0) {
        // Crisp Gabled Entry Portico + Concrete Steps & Iron Rail
        const hoodY = Math.min(2.65, h - 0.55);
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.80, 1.05, 0.44, 2, 2);
        appendGableHoodRoof(pitchedRoofBuf, trimPorchBuf, dmx, dmz, tx, tz, nx, nz, 1.85, 1.0, hoodY, 0.52, roofRgb);
        for (const s of [-0.42, 0.42]) {
          appendOrientedBox(trimPorchBuf, dmx + tx * (1.85 * s) + nx * 0.90, 0.44, dmz + tz * (1.85 * s) + nz * 0.90, tx, tz, nx, nz, 0.095, hoodY - 0.52, 0.095);
        }
        plaqueX = dmx + nx * 1.12;
        plaqueY = hoodY + 0.14;
        plaqueZ = dmz + nz * 1.12;
      } else if (capeStyle === 1) {
        // Clean Granite Steps + Wrought-Iron Handrail + Subtle Bracketed Door Canopy
        const hoodY = Math.min(2.58, h - 0.50);
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.74, 0.98, 0.42, 2, 1);
        appendSlopedShedRoof(pitchedRoofBuf, trimPorchBuf, dmx, dmz, tx, tz, nx, nz, 1.60, 0.72, hoodY, 0.32, roofRgb);
      } else {
        // Classic Understated Cape Cod Flush Granite Stoop (2 steps + iron handrail + door lintel trim)
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.78, 0.96, 0.40, 2, 2);
        appendOrientedBox(trimPorchBuf, dmx + nx * 0.10, Math.min(2.55, h - 0.45), dmz + nz * 0.10, tx, tz, nx, nz, 1.32, 0.12, 0.18);
      }
    } else if (arch === 7) {
      // POST-WAR RANCH / SPLIT-LEVEL: 3 authentic suburban concrete/granite entries (no red-brick Minecraft blocks!)
      const ranchStyle = (bHash >> 2) % 3;
      if (ranchStyle === 0) {
        // Wide Concrete Entry Landing + 2 Graded Steps + Mid-Century Black Wrought-Iron Handrails
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 2.05, 1.04, 0.38, 2, 2);
      } else if (ranchStyle === 1) {
        // Compact Sloped Overhang + Slim Black Iron Corner Column + Concrete Steps
        const hoodY = Math.min(2.58, h - 0.42);
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.92, 1.08, 0.38, 2, -1);
        appendSlopedShedRoof(pitchedRoofBuf, trimPorchBuf, dmx, dmz, tx, tz, nx, nz, 1.92, 1.05, hoodY, 0.28, roofRgb);
        appendOrientedBox(metalRailBuf, dmx + tx * 0.84 + nx * 0.96, 0.38, dmz + tz * 0.84 + nz * 0.96, tx, tz, nx, nz, 0.075, hoodY - 0.45, 0.075);
      } else {
        // Clean Low Flush Granite Step + Single Wrought-Iron Handrail
        appendConcreteSteps(stoopStoneBuf, trimPorchBuf, metalRailBuf, dmx, dmz, tx, tz, nx, nz, 1.72, 0.88, 0.32, 2, 1);
      }
    } else if (arch === 1 && len >= 4.5 && h >= 4.2 && !b.br && !b.n && !b.tn) {
      const awnW = Math.min(len * 0.78, 12.0);
      appendOrientedBox(awningBuf, mx + nx * 0.85, 3.22, mz + nz * 0.85, tx, tz, nx, nz, awnW, 0.34, 1.55);
      // Crisp storefront fascia sign-band molding above the awning
      appendOrientedBox(trimPorchBuf, mx + nx * 0.14, 3.68, mz + nz * 0.14, tx, tz, nx, nz, Math.min(len * 0.82, 12.6), 0.24, 0.22);
      plaqueX = mx + nx * 0.08;
      plaqueY = Math.min(h - 0.45, 4.02);
      plaqueZ = mz + nz * 0.08;
    } else if (arch === 5 && len >= 5.0) {
      const canW = Math.min(len * 0.36, 4.2);
      appendOrientedBox(trimPorchBuf, mx + nx * 0.85, 3.3, mz + nz * 0.85, tx, tz, nx, nz, canW, 0.32, 1.65);
      plaqueX = mx + nx * 1.72;
      plaqueY = 3.46;
      plaqueZ = mz + nz * 1.72;
    }

    // Crisp New England vertical white corner trim boards on residential clapboard/shingle homes!
    if (isResidentialAtlas && arch !== 6 && len >= 4.2) {
      for (const side of [-1, 1]) {
        appendOrientedBox(
          trimPorchBuf,
          mx + tx * (len * 0.5 * side - 0.05 * side) + nx * 0.03,
          0.0,
          mz + tz * (len * 0.5 * side - 0.05 * side) + nz * 0.03,
          tx,
          tz,
          nx,
          nz,
          0.11,
          h,
          0.08
        );
      }
    }

    // Address plaques on apartment and commercial buildings. Homes don't show numbers
    if (arch !== 6 && arch !== 9 && !isResidentialAtlas && !b.br && len >= 3.2) {
      const houseNum = extractHouseNumber(b.ad);
      if (houseNum) {
        const alongT = (plaqueX - mx) * tx + (plaqueZ - mz) * tz;
        const maxAlong = Math.max(0, len * 0.5 - 0.58);
        const clampedT = Math.max(-maxAlong, Math.min(maxAlong, alongT));
        const shift = clampedT - alongT;
        appendHouseAddressPlaque(
          houseNum,
          plaqueX + tx * shift,
          plaqueY,
          plaqueZ + tz * shift,
          nx,
          nz,
          plaqueBackBuf,
          plaqueDigitBuf
        );
      }
    }
  }

  // 3. VARIED NEW ENGLAND ROOFS (Gable, Hip, Twin-Dormer Cape, and Flat with Bracketed Cornice)
  const wantsPitched =
    arch === 3 || arch === 4 || arch === 6 || arch === 7 || (arch === 2 && (bHash2 % 3) !== 0);
  // Real Revere mix: ~40% of colonials/ranches/triple-deckers have 4-sided hip roofs instead of gables!
  const wantsHipRoof =
    wantsPitched &&
    ((arch === 7 && (bHash2 & 1) === 0) ||
      (arch === 3 && (bHash2 % 3) === 1) ||
      (arch === 2 && (bHash2 % 3) === 1));

  // Pure solid-siding UV triangle strictly inside [0.50..0.75] of 3-zone residential atlas -> ZERO sliced windows in gables!
  const gableUv: [number, number, number, number, number, number] | undefined = isResidentialAtlas
    ? [0.52, 0.16, 0.73, 0.16, 0.625, 0.86]
    : undefined;

  // Compute exact shoelace polygon area so L-shaped/notched footprints NEVER receive a floating rectangular OBB roof!
  let signedArea2 = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    signedArea2 += a[0] * c[1] - c[0] * a[1];
  }
  const polyArea = Math.abs(signedArea2) * 0.5;
  const obbFillRatio =
    b.ob && b.ob[4] > 0.5 && b.ob[5] > 0.5 ? polyArea / (4 * b.ob[4] * b.ob[5]) : 0;

  // Star-shaped test around (cx, cz) for footprint-hugging hip roof on moderately irregular homes
  let isStarShaped = n >= 3 && n <= 12 && spanX < 24 && spanZ < 24;
  if (isStarShaped) {
    const expectedSign = signedArea2 >= 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % n];
      const cross = (a[0] - cx) * (c[1] - cz) - (a[1] - cz) * (c[0] - cx);
      const edgeLen = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (cross * expectedSign <= edgeLen * 0.55) {
        isStarShaped = false;
        break;
      }
    }
  }

  if (wantsPitched && b.ob && obbFillRatio >= 0.90) {
    const [ocx, ocz, ux, uz, hl, hw] = b.ob;
    const vx = -uz;
    const vz = ux;
    const eaveOver = arch === 6 ? 0.26 : 0.40;
    const ehl = hl + eaveOver;
    const ehw = hw + eaveOver;
    const slopeRatio =
      arch === 4 ? 0.56 : arch === 7 ? 0.28 : arch === 6 ? 0.3 : arch === 2 ? 0.26 : 0.42;
    const ridgeH = Math.min(4.2, Math.max(1.25, hw * slopeRatio));
    const yBase = h - 0.08;
    const yPeak = h + ridgeH;

    const eA: [number, number, number] = [ocx - ux * ehl - vx * ehw, yBase, ocz - uz * ehl - vz * ehw];
    const eB: [number, number, number] = [ocx + ux * ehl - vx * ehw, yBase, ocz + uz * ehl - vz * ehw];
    const eC: [number, number, number] = [ocx + ux * ehl + vx * ehw, yBase, ocz + uz * ehl + vz * ehw];
    const eD: [number, number, number] = [ocx - ux * ehl + vx * ehw, yBase, ocz - uz * ehl + vz * ehw];

    if (wantsHipRoof) {
      // 4-SIDED HIP ROOF (classic Revere 2-family, ranch & hipped triple-decker!)
      const ridgeHalf = Math.max(0.4, ehl - ehw * 0.78);
      const r0: [number, number, number] = [ocx - ux * ridgeHalf, yPeak, ocz - uz * ridgeHalf];
      const r1: [number, number, number] = [ocx + ux * ridgeHalf, yPeak, ocz + uz * ridgeHalf];
      const uRep = Math.max(1, (ehl * 2) / 4.2);
      const vRep = Math.max(1, Math.hypot(ehw, ridgeH) / 3.4);

      appendQuad(pitchedRoofBuf, eA, eB, r1, r0, uRep, vRep, roofRgb, [ocx, h, ocz]);
      appendQuad(pitchedRoofBuf, eC, eD, r0, r1, uRep, vRep, roofRgb, [ocx, h, ocz]);
      appendTri(pitchedRoofBuf, eD, eA, r0, roofRgb, [ocx, h, ocz]);
      appendTri(pitchedRoofBuf, eB, eC, r1, roofRgb, [ocx, h, ocz]);
      appendOrientedBox(trimPorchBuf, ocx, yPeak - 0.05, ocz, ux, uz, vx, vz, ridgeHalf * 2.02, 0.14, 0.2);
    } else {
      // TRUE ORIENTED GABLE ROOF with clean windowless clapboard/shingle gable ends
      const r0: [number, number, number] = [ocx - ux * ehl, yPeak, ocz - uz * ehl];
      const r1: [number, number, number] = [ocx + ux * ehl, yPeak, ocz + uz * ehl];
      const uRep = Math.max(1, (ehl * 2) / 4.2);
      const vRep = Math.max(1, Math.hypot(ehw, ridgeH) / 3.4);

      appendQuad(pitchedRoofBuf, eA, eB, r1, r0, uRep, vRep, roofRgb, [ocx, h, ocz]);
      appendQuad(pitchedRoofBuf, eC, eD, r0, r1, uRep, vRep, roofRgb, [ocx, h, ocz]);
      appendOrientedBox(trimPorchBuf, ocx, yPeak - 0.06, ocz, ux, uz, vx, vz, ehl * 2.01, 0.15, 0.22);

      // Two triangular solid-siding gable end walls (mapped strictly to windowless siding!)
      const gA: [number, number, number] = [ocx - ux * hl - vx * hw, h, ocz - uz * hl - vz * hw];
      const gD: [number, number, number] = [ocx - ux * hl + vx * hw, h, ocz - uz * hl + vz * hw];
      const gR0: [number, number, number] = [ocx - ux * hl, yPeak - 0.05, ocz - uz * hl];
      appendTri(wallBuf, gD, gA, gR0, wallRgb, [ocx, h, ocz], gableUv);

      const gB: [number, number, number] = [ocx + ux * hl - vx * hw, h, ocz + uz * hl - vz * hw];
      const gC: [number, number, number] = [ocx + ux * hl + vx * hw, h, ocz + uz * hl + vz * hw];
      const gR1: [number, number, number] = [ocx + ux * hl, yPeak - 0.05, ocz + uz * hl];
      appendTri(wallBuf, gB, gC, gR1, wallRgb, [ocx, h, ocz], gableUv);

      // Authentic windowed gabled Cape Cod / Colonial roof dormers facing the street (zero blank white cubes!)
      if ((arch === 4 || (arch === 3 && (bHash2 % 4) === 0)) && hl >= 4.2 && hw >= 3.0) {
        const sideSign = vx * faceDirX + vz * faceDirZ >= 0 ? 1 : -1;
        const dnx = vx * sideSign;
        const dnz = vz * sideSign;
        const dormerOffsets = arch === 4 && hl >= 5.2 ? [-hl * 0.42, hl * 0.42] : [0];
        const dormerH = Math.min(1.55, Math.max(1.05, ridgeH * 0.56));
        for (const uOff of dormerOffsets) {
          const dmx = ocx + ux * uOff + vx * (hw * 0.46 * sideSign);
          const dmz = ocz + uz * uOff + vz * (hw * 0.46 * sideSign);
          appendGableDormer(
            wallBuf,
            pitchedRoofBuf,
            trimPorchBuf,
            dmx,
            dmz,
            ux,
            uz,
            dnx,
            dnz,
            h + 0.14,
            1.58,
            dormerH,
            1.65,
            wallRgb,
            roofRgb,
            isResidentialAtlas
          );
        }
      }
    }

    // Real 3D Massachusetts red-brick chimney with concrete crown cap & dark flue pipe (not a bare rectangle!)
    if ((arch === 3 || arch === 4 || arch === 7) && (bHash2 % 3) !== 2) {
      const chSide = (bHash2 & 2) === 0 ? 1 : -1;
      const chimX = ocx + ux * (hl * 0.34 * chSide) + vx * (hw * 0.24);
      const chimZ = ocz + uz * (hl * 0.34 * chSide) + vz * (hw * 0.24);
      const chimTop = h + 0.35 + ridgeH + 0.78;
      appendOrientedBox(chimneyBrickBuf, chimX, h + 0.35, chimZ, ux, uz, vx, vz, 0.72, ridgeH + 0.78, 0.72);
      appendOrientedBox(stoopStoneBuf, chimX, chimTop, chimZ, ux, uz, vx, vz, 0.84, 0.09, 0.84);
      appendOrientedBox(metalRailBuf, chimX, chimTop + 0.09, chimZ, ux, uz, vx, vz, 0.28, 0.22, 0.28);
    }
  } else if (wantsPitched && isStarShaped) {
    // True footprint-hugging hip roof for star-shaped irregular residential footprints (ZERO floating overhang!)
    const peakH = h + Math.min(3.1, Math.max(1.25, Math.min(spanX, spanZ) * 0.20));
    const eavePts: [number, number][] = pts.map(([px, pz]) => {
      const dx = px - cx;
      const dz = pz - cz;
      const d = Math.hypot(dx, dz) || 1;
      return [px + (dx / d) * 0.26, pz + (dz / d) * 0.26];
    });
    for (let i = 0; i < n; i++) {
      const a = eavePts[i];
      const c = eavePts[(i + 1) % n];
      appendTri(
        pitchedRoofBuf,
        [a[0], h - 0.06, a[1]],
        [cx, peakH, cz],
        [c[0], h - 0.06, c[1]],
        roofRgb,
        [cx, h - 0.5, cz]
      );
    }
  } else {
    // Exact footprint-hugging architectural roof (tinted with REAL aerial sampled roof color!) + clean eave fascia
    const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const roofBase = flatRoofBuf.positions.length / 3;
    for (const p of pts) {
      flatRoofBuf.positions.push(p[0], h + 0.05, p[1]);
      flatRoofBuf.normals.push(0, 1, 0);
      flatRoofBuf.uvs.push(p[0] * 0.08, p[1] * 0.08);
    }
    pushColorVerts(flatRoofBuf, pts.length, roofRgb);
    for (const f of faces) {
      flatRoofBuf.indices.push(roofBase + f[0], roofBase + f[2], roofBase + f[1]);
    }

    // Crisp perimeter fascia trim along every wall edge for L-shaped/flat residential homes (never overhangs empty air!)
    if (arch === 2 || wantsPitched) {
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const c = pts[(i + 1) % n];
        const edx = c[0] - a[0];
        const edz = c[1] - a[1];
        const eLen = Math.hypot(edx, edz);
        if (eLen < 0.8) continue;
        const etx = edx / eLen;
        const etz = edz / eLen;
        const enx = edz / eLen;
        const enz = -edx / eLen;
        appendOrientedBox(
          trimPorchBuf,
          (a[0] + c[0]) * 0.5 + enx * 0.14,
          h - 0.14,
          (a[1] + c[1]) * 0.5 + enz * 0.14,
          etx,
          etz,
          enx,
          enz,
          eLen + 0.18,
          0.24,
          0.32
        );
      }
    } else if (h >= 11 && spanX > 13 && spanZ > 13 && obbFillRatio >= 0.72) {
      appendOrientedBox(
        flatRoofBuf,
        cx,
        h + 0.05,
        cz,
        1,
        0,
        0,
        1,
        Math.min(7.5, spanX * 0.34),
        Math.min(3.4, h * 0.14),
        Math.min(6.5, spanZ * 0.34),
        roofRgb
      );
    }
  }
  // Elevate entire building (walls, porches, steps, roofs, chimneys, awnings, plaques, stoops & handrails) to real terrain elevation
  if (Math.abs(baseY) > 1e-4) {
    const shiftY = (buf: GeomBuffers, start: number) => {
      const pos = buf.positions;
      for (let k = start + 1; k < pos.length; k += 3) {
        pos[k] += baseY;
      }
    };
    shiftY(wallBuf, wallStart);
    shiftY(flatRoofBuf, flatStart);
    shiftY(pitchedRoofBuf, pitchStart);
    shiftY(trimPorchBuf, trimStart);
    shiftY(chimneyBrickBuf, chimStart);
    shiftY(awningBuf, awnStart);
    shiftY(plaqueBackBuf, pbStart);
    shiftY(plaqueDigitBuf, pdStart);
    shiftY(stoopStoneBuf, stoopStart);
    shiftY(metalRailBuf, metalStart);
  }

  // Solid New England poured-concrete foundation skirt extending into the hillside so ZERO corners float on slopes!
  const skirtBot = elev.minY - 2.2;
  const skirtTop = baseY + 0.14;
  if (skirtTop > skirtBot + 0.05) {
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % n];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.25) continue;
      const nx = dz / segLen;
      const nz = -dx / segLen;
      const fBase = foundationBuf.positions.length / 3;
      foundationBuf.positions.push(
        a[0], skirtBot, a[1],
        c[0], skirtBot, c[1],
        c[0], skirtTop, c[1],
        a[0], skirtTop, a[1]
      );
      foundationBuf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
      foundationBuf.uvs.push(0, 0, segLen * 0.25, 0, segLen * 0.25, 1, 0, 1);
      foundationBuf.indices.push(fBase, fBase + 1, fBase + 2, fBase, fBase + 2, fBase + 3);
    }
  }
}

function appendFlatDisc(
  buf: GeomBuffers,
  cx: number,
  yOffset: number,
  cz: number,
  radius: number,
  segs: number,
  u: number,
  v: number
): void {
  const centerIdx = buf.positions.length / 3;
  const middle = getTerrainHeight(cx, cz);
  // On curved ground it takes rings to follow the streets it joins, and lies a little deeper so it never covers them
  let bend = 0;
  for (let k = 0; k < 4; k++) {
    const [ox, oz] = [Math.cos((k * Math.PI) / 4) * radius, Math.sin((k * Math.PI) / 4) * radius];
    bend = Math.max(bend, Math.abs((getTerrainHeight(cx + ox, cz + oz) + getTerrainHeight(cx - ox, cz - oz)) / 2 - middle));
  }
  const rings = bend < ROAD_BEND ? 1 : bend < ROAD_BEND * 4 ? 2 : 3;
  if (rings > 2) segs *= 2;
  yOffset -= Math.min(0.033, bend * 3);
  buf.positions.push(cx, middle + yOffset, cz);
  buf.normals.push(0, 1, 0);
  buf.uvs.push(u, v);
  for (let r = 1; r <= rings; r++) {
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const vx = cx + (Math.cos(a) * radius * r) / rings;
      const vz = cz + (Math.sin(a) * radius * r) / rings;
      buf.positions.push(vx, getTerrainHeight(vx, vz) + yOffset, vz);
      buf.normals.push(0, 1, 0);
      buf.uvs.push(u, v);
    }
  }
  for (let s = 0; s < segs; s++) {
    buf.indices.push(centerIdx, centerIdx + 1 + s + 1, centerIdx + 1 + s);
    for (let r = 1; r < rings; r++) {
      const inner = centerIdx + 1 + (r - 1) * (segs + 1) + s;
      const outer = inner + segs + 1;
      buf.indices.push(inner, inner + 1, outer, inner + 1, outer + 1, outer);
    }
  }
}

/** From where to where across the street a look has no lines, as far as that is not the usual place. */
const PLAIN_FROM_TO: Partial<Record<RoadMarkingStyle, [number, number]>> = {
  park1: [0.64, 0.85],
  park1s: [0.64, 0.85],
  park4: [0.17, 0.3],
  shoulder30: [0.75, 0.96],
  shoulder38: [0.75, 0.96],
  shoulders1: [0.34, 0.6],
  shoulders2: [0.22, 0.44],
  shoulders3: [0.81, 0.96],
};

/** Distance between road cross-sections, in meters. */
const ROAD_STEP = 5;
/** Where the ground bends more than this (m) under a street, its pavement is drawn in smaller pieces. */
const ROAD_BEND = 0.012;

/**
 * The ground, drawn on grid lines that match the elevation data. Afterwards any corner that would
 * lift the ground through a road is lowered, so grass never shows on top of pavement.
 */
async function buildTerrainGeometry(worldW: number, worldD: number): Promise<CutGround & { besideBank: (x: number, z: number) => number }> {
  const { xs, zs } = getTerrainGridLines(1, worldW / 2, worldD / 2);
  const nx = xs.length;
  const nz = zs.length;
  const h = new Float32Array(nx * nz);
  // The sea bed does not follow a bridge up, and neither do the corners it shares with the river
  const step = xs[2] - xs[1];
  const isSeaBed = (x: number, z: number): boolean =>
    isSea(x, z) || (isInlandWater(x, z) && [-step, 0, step].some((dx) => [-step, 0, step].some((dz) => isSea(x + dx, z + dz))));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (i === 0) await breathe();
      const [raw, y] = [getRawTerrainHeight(xs[i], zs[j]), getTerrainHeight(xs[i], zs[j])];
      h[j * nx + i] = y > raw && isSeaBed(xs[i], zs[j]) ? Math.min(raw, SEA_LEVEL - 0.9) : y;
    }

  const cell = (lines: number[], v: number): number => {
    let lo = 0;
    let hi = lines.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lines[mid] <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const keepBelow = (x: number, z: number, limit: number): void => {
    if (Math.abs(x) >= worldW / 2 || Math.abs(z) >= worldD / 2) return;
    const i = cell(xs, x);
    const j = cell(zs, z);
    const u = (x - xs[i]) / (xs[i + 1] - xs[i]);
    const v = (z - zs[j]) / (zs[j + 1] - zs[j]);
    const a = j * nx + i;
    const near = u + v <= 1;
    const corner = near ? a : a + nx + 1;
    const [cu, cv] = near ? [u, v] : [1 - u, 1 - v];
    const [pu, pv] = near ? [a + 1, a + nx] : [a + nx, a + 1];
    const y = h[corner] + (h[pu] - h[corner]) * cu + (h[pv] - h[corner]) * cv;
    if (y <= limit) return;
    for (const k of [corner, pu, pv]) h[k] -= y - limit;
  };
  for (const road of REVERE_CITY.roads) {
    await breathe();
    const lift = (road.t === 0 ? 0.115 : road.t === 1 ? 0.095 : 0.075) - 0.045;
    const half = getEffectiveRoadWidth(road) * 0.5;
    for (let k = 0; k + 1 < road.p.length; k++) {
      const [ax, az] = road.p[k];
      const [bx, bz] = road.p[k + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.1) continue;
      const [tx, tz] = [(bx - ax) / len, (bz - az) / len];
      const n = Math.max(1, Math.ceil(len / ROAD_STEP));
      for (const side of [-1, 0, 1]) {
        const [ox, oz] = [-tz * half * side, tx * half * side];
        // The middle of the road is drawn flat between its two edges, or follows the ground where that bends
        const surface = (f: number): number => {
          const [x, z] = [ax + (bx - ax) * f, az + (bz - az) * f];
          if (side !== 0) return getTerrainHeight(x + ox, z + oz);
          return Math.min(getTerrainHeight(x, z), (getTerrainHeight(x - tz * half, z + tx * half) + getTerrainHeight(x + tz * half, z - tx * half)) / 2);
        };
        let y0 = surface(0);
        for (let q = 0; q < n; q++) {
          const y1 = surface((q + 1) / n);
          for (const g of [0, 0.5]) {
            const f = (q + g) / n;
            keepBelow(ax + (bx - ax) * f + ox, az + (bz - az) * f + oz, y0 + (y1 - y0) * g + lift);
          }
          y0 = y1;
        }
      }
    }
  }

  for (const [x, z, y] of schoolyardCourtLimits()) keepBelow(x, z, y);

  // Bridge crossings have finer ground of their own. This one meets it along its rim and stays out of sight under it.
  const rim = h.slice();
  const besideBank = (x: number, z: number): number => {
    const [i, j] = [cell(xs, x), cell(zs, z)];
    const [u, v] = [(x - xs[i]) / (xs[i + 1] - xs[i]), (z - zs[j]) / (zs[j + 1] - zs[j])];
    const a = j * nx + i;
    return u + v <= 1 ? rim[a] + (rim[a + 1] - rim[a]) * u + (rim[a + nx] - rim[a]) * v : rim[a + nx + 1] + (rim[a + nx] - rim[a + nx + 1]) * (1 - u) + (rim[a + 1] - rim[a + nx + 1]) * (1 - v);
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if ([-1, 1].every((dx) => [-1, 1].every((dz) => crossingAt(xs[i] + dx, zs[j] + dz)))) h[j * nx + i] -= 6;
  }

  const geom = new THREE.PlaneGeometry(worldW, worldD, nx - 1, nz - 1);
  geom.rotateX(-Math.PI / 2);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    pos.setXYZ(k, xs[i], h[k], zs[j]);
    uv.setXY(k, xs[i] / worldW + 0.5, 0.5 - zs[j] / worldD);
  }
  await breathe();
  geom.computeVertexNormals();
  await breathe();
  const ground = refineAroundCourts(await cutWaterFromGround(geom, xs, zs, h), xs, zs, h);
  return { ...ground, besideBank: (x, z) => ground.beside(x, z) ?? besideBank(x, z) };
}

/** Middle of each yellow pad on a corner ramp, which street furniture has to leave clear. */
const cornerRamps: [number, number][] = [];

async function buildRoadsAndSidewalks(
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  roadWetnessUniform: { value: number },
  timeUniform: { value: number },
  rainIntensityUniform: { value: number },
  groundMaterial: THREE.Material
): Promise<{ roadsMesh: THREE.Group; sidewalksMesh: THREE.Group }> {
  const roadBufByStyle: Record<RoadMarkingStyle, ReturnType<typeof createBuffers>> = {
    local: createBuffers(true),
    major2: createBuffers(true),
    major2p: createBuffers(true),
    beach1: createBuffers(true),
    beach2: createBuffers(true),
    broadway: createBuffers(true),
    park1: createBuffers(true),
    park1s: createBuffers(true),
    park4: createBuffers(true),
    shoulder30: createBuffers(true),
    shoulder38: createBuffers(true),
    shoulders1: createBuffers(true),
    shoulders2: createBuffers(true),
    shoulders3: createBuffers(true),
    major3_21: createBuffers(true),
    major3_12: createBuffers(true),
    major4: createBuffers(true),
    oneway1: createBuffers(true),
    oneway2: createBuffers(true),
    oneway3: createBuffers(true),
    oneway4: createBuffers(true),
  };
  const walkTopBuf = createBuffers(true);
  const edges = new StreetEdges(roadGrid, collider, REVERE_CITY.meta.worldW, REVERE_CITY.meta.worldD);
  /** Gives every point added since the last call the same street facts. */
  const paint = (buf: GeomBuffers, code: [number, number, number]): void => {
    for (let n = buf.colors!.length / 3; n < buf.positions.length / 3; n++) buf.colors!.push(...code);
  };
  const curbFaceBuf = createBuffers();
  const tactileBuf = createBuffers();
  const crosswalkBuf = createBuffers();

  // Authentic real-world elevation hierarchy:
  // Ground = 0.00 < Local street = 0.075 < Arterial = 0.095 < Major Blvd = 0.115 < Crosswalks (+0.014) < Raised 3D Sidewalks = 0.24!
  // Car shadows (0.165) & underglow (0.17) sit cleanly above road & crosswalks, while sidewalks rise 12.5-16.5cm with vertical granite curbs!
  const curbBotY = -0.45;
  const rampLowY = 0.095;

  const pushWalkTopQuad = (
    a0x: number,
    a0z: number,
    a1x: number,
    a1z: number,
    b1x: number,
    b1z: number,
    b0x: number,
    b0z: number,
    yA: number,
    yB: number,
    v0: number,
    v1: number,
    side: 1 | -1,
    yA1 = yA,
    yB1 = yB,
    u0 = 0,
    u1 = 1
  ) => {
    const base = walkTopBuf.positions.length / 3;
    const ya0 = getTerrainHeight(a0x, a0z) + yA;
    const ya1 = getTerrainHeight(a1x, a1z) + yA1;
    const yb1 = getTerrainHeight(b1x, b1z) + yB1;
    const yb0 = getTerrainHeight(b0x, b0z) + yB;
    // Compute exact surface normal including hillside slope & ADA ramps
    let ny = 1;
    let snx = 0;
    let snz = 0;
    if (Math.abs(yb0 - ya0) > 1e-4) {
      const fx = b0x - a0x;
      const fz = b0z - a0z;
      const fl = Math.hypot(fx, fz) || 1;
      const slope = (yb0 - ya0) / fl;
      snx = -(fx / fl) * slope;
      snz = -(fz / fl) * slope;
      const nl = Math.hypot(snx, 1, snz);
      snx /= nl;
      ny = 1 / nl;
      snz /= nl;
    }
    if (side === 1) {
      walkTopBuf.positions.push(
        a0x, ya0, a0z,
        a1x, ya1, a1z,
        b1x, yb1, b1z,
        b0x, yb0, b0z
      );
      walkTopBuf.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    } else {
      walkTopBuf.positions.push(
        a0x, ya0, a0z,
        b0x, yb0, b0z,
        b1x, yb1, b1z,
        a1x, ya1, a1z
      );
      walkTopBuf.uvs.push(u0, v0, u0, v1, u1, v1, u1, v0);
    }
    walkTopBuf.normals.push(snx, ny, snz, snx, ny, snz, snx, ny, snz, snx, ny, snz);
    walkTopBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const pushVerticalCurb = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    yBotOff: number,
    yTopOff0: number,
    yTopOff1: number,
    outNx: number,
    outNz: number,
    u0: number,
    u1: number,
    reverseWinding: boolean
  ) => {
    const base = curbFaceBuf.positions.length / 3;
    const h0 = getTerrainHeight(x0, z0);
    const h1 = getTerrainHeight(x1, z1);
    const yb0 = h0 + yBotOff;
    const yb1 = h1 + yBotOff;
    const yt0 = h0 + yTopOff0;
    const yt1 = h1 + yTopOff1;
    if (!reverseWinding) {
      curbFaceBuf.positions.push(
        x0, yb0, z0,
        x1, yb1, z1,
        x1, yt1, z1,
        x0, yt0, z0
      );
      curbFaceBuf.uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
    } else {
      curbFaceBuf.positions.push(
        x1, yb1, z1,
        x0, yb0, z0,
        x0, yt0, z0,
        x1, yt1, z1
      );
      curbFaceBuf.uvs.push(u1, 0, u0, 0, u0, 1, u1, 1);
    }
    curbFaceBuf.normals.push(
      outNx, 0, outNz,
      outNx, 0, outNz,
      outNx, 0, outNz,
      outNx, 0, outNz
    );
    curbFaceBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  cornerRamps.length = 0;
  const pushTactilePad = (
    a0x: number,
    a0z: number,
    a1x: number,
    a1z: number,
    b1x: number,
    b1z: number,
    b0x: number,
    b0z: number,
    yA: number,
    yB: number,
    side: 1 | -1
  ) => {
    cornerRamps.push([(a0x + b1x) / 2, (a0z + b1z) / 2]);
    const base = tactileBuf.positions.length / 3;
    const lift = 0.014;
    const ya0 = getTerrainHeight(a0x, a0z) + yA + lift;
    const ya1 = getTerrainHeight(a1x, a1z) + yA + lift;
    const yb1 = getTerrainHeight(b1x, b1z) + yB + lift;
    const yb0 = getTerrainHeight(b0x, b0z) + yB + lift;
    if (side === 1) {
      tactileBuf.positions.push(
        a0x, ya0, a0z,
        a1x, ya1, a1z,
        b1x, yb1, b1z,
        b0x, yb0, b0z
      );
    } else {
      tactileBuf.positions.push(
        a0x, ya0, a0z,
        b0x, yb0, b0z,
        b1x, yb1, b1z,
        a1x, ya1, a1z
      );
    }
    tactileBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    tactileBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    tactileBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Track snapped intersection vertices so we can paint real Massachusetts ladder crosswalks accurately
  interface LegEntry {
    roadIdx: number;
    roadName: string;
    roadType: number;
    halfW: number;
    roadY: number;
    hasSidewalk: boolean;
    dirX: number;
    dirZ: number;
    segLen: number;
  }
  const junctionMap = new Map<string, { x: number; z: number; legs: LegEntry[] }>();
  const registerLeg = (x: number, z: number, leg: LegEntry) => {
    const key = `${Math.round(x)},${Math.round(z)}`;
    let entry = junctionMap.get(key);
    if (!entry) {
      entry = { x, z, legs: [] };
      junctionMap.set(key, entry);
    }
    entry.legs.push(leg);
  };

  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    measureFor(null);
    await breathe();
    const road = REVERE_CITY.roads[rIdx];
    measureFor(road);
    const pts = road.p;
    if (pts.length < 2) continue;
    const laneSpec = getRoadLaneSpec(road);
    const effW = laneSpec.effW;
    const halfW = effW * 0.5;
    let roadStyle: RoadMarkingStyle = 'local';
    if (isBeachBoulevard(road)) roadStyle = laneSpec.oneWay ? 'beach1' : 'beach2';
    else if (isMeasuredBroadway(road) && laneSpec.lanes === 2) roadStyle = 'broadway';
    else if (road.mk) roadStyle = road.mk === 'none' ? 'local' : 'broadway';
    else if (road.sh && road.pk![0] > 0) roadStyle = laneSpec.lanes === 1 ? 'shoulders1' : laneSpec.lanes === 2 ? 'shoulders2' : 'shoulders3';
    else if (road.sh) roadStyle = laneSpec.shift < -0.17 * effW ? 'shoulder38' : 'shoulder30';
    // One-way streets with cars along both sides have no lines at all, two-way ones only those in the middle
    else if (road.pk && laneSpec.hasCurbParking) roadStyle = laneSpec.oneWay ? 'local' : road.pk[0] > 0 && road.pk[1] > 0 ? (laneSpec.lanes >= 4 ? 'park4' : 'broadway') : road.n === 'Revere Street' ? 'park1s' : 'park1';
    else if (road.t <= 1 || laneSpec.lanes >= 3) {
      if (laneSpec.oneWay) {
        roadStyle =
          laneSpec.lanes >= 4
            ? 'oneway4'
            : laneSpec.lanes === 3
            ? 'oneway3'
            : laneSpec.lanes === 2
            ? 'oneway2'
            : 'oneway1';
      } else if (laneSpec.lanes >= 4) {
        roadStyle = 'major4';
      } else if (laneSpec.lanes === 3) {
        roadStyle = laneSpec.forwardLanes >= laneSpec.backwardLanes ? 'major3_21' : 'major3_12';
      } else if (laneSpec.hasCurbParking) {
        roadStyle = 'major2p';
      } else if (laneSpec.lanes >= 2 && effW >= 7.8) {
        roadStyle = 'major2';
      }
    } else if (laneSpec.oneWay && (road.n ?? '').toLowerCase().includes('parkway')) {
      roadStyle = 'oneway1';
    }
    const roadBuf = roadBufByStyle[roadStyle];
    // Where cars park on the left instead of the right, the lines are the other way around
    const u0 = road.pk && laneSpec.shift > 0 ? 1 : 0;
    const roadY = road.t === 0 ? 0.115 : road.t === 1 ? 0.095 : 0.075;
    const swSpec = getRoadSidewalkSpec(road);
    const record = getStreetRecord(road);
    const pavement = pavementCode(road, rIdx);
    // Eliot Circle is one sheet of asphalt without lines, with a parking bay; eliotCircle.ts draws its curbs
    const inCircle = road.n === 'Eliot Circle';
    const slide = pavement[2] * 97; // starts each street at a different spot of the asphalt photo

    // Precompute segment geometry & mitered vertex offsets so curved sidewalks & granite curbs join smoothly
    const segCount = pts.length - 1;
    const segDx = new Float32Array(segCount);
    const segDz = new Float32Array(segCount);
    const segLen = new Float32Array(segCount);
    const segNx = new Float32Array(segCount);
    const segNz = new Float32Array(segCount);

    for (let i = 0; i < segCount; i++) {
      const dx = pts[i + 1][0] - pts[i][0];
      const dz = pts[i + 1][1] - pts[i][1];
      const l = Math.hypot(dx, dz);
      segDx[i] = dx;
      segDz[i] = dz;
      segLen[i] = l;
      if (l >= 0.25) {
        segNx[i] = -dz / l;
        segNz[i] = dx / l;
      }
    }

    // Smooth miter vectors at interior polyline vertices (clamped to avoid spikes on hairpin bends)
    const vertMx = new Float32Array(pts.length);
    const vertMz = new Float32Array(pts.length);
    const vertMiterValid = new Uint8Array(pts.length);
    for (let i = 1; i < pts.length - 1; i++) {
      if (segLen[i - 1] < 0.25 || segLen[i] < 0.25) continue;
      const nAx = segNx[i - 1];
      const nAz = segNz[i - 1];
      const nBx = segNx[i];
      const nBz = segNz[i];
      const dot = nAx * nBx + nAz * nBz;
      if (dot > 0.35) {
        const bx = nAx + nBx;
        const bz = nAz + nBz;
        const bl = Math.hypot(bx, bz);
        if (bl > 0.01) {
          const ux = bx / bl;
          const uz = bz / bl;
          const cosHalf = ux * nAx + uz * nAz;
          const scale = Math.min(1.38, 1 / Math.max(0.65, cosHalf));
          vertMx[i] = ux * scale;
          vertMz[i] = uz * scale;
          vertMiterValid[i] = 1;
        }
      }
    }

    let distAcc = 0;
    for (let i = 0; i < segCount; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = segDx[i];
      const dz = segDz[i];
      const len = segLen[i];
      if (len < 0.25) continue;

      const nx = segNx[i];
      const nz = segNz[i];
      const tx = dx / len;
      const tz = dz / len;

      // Register both ends for crosswalk detection
      const roadName = (road.n ?? '').trim();
      registerLeg(ax, az, {
        roadIdx: rIdx,
        roadName,
        roadType: road.t,
        halfW,
        roadY,
        hasSidewalk: swSpec.hasSidewalk,
        dirX: tx,
        dirZ: tz,
        segLen: len,
      });
      registerLeg(bx, bz, {
        roadIdx: rIdx,
        roadName,
        roadType: road.t,
        halfW,
        roadY,
        hasSidewalk: swSpec.hasSidewalk,
        dirX: -tx,
        dirZ: -tz,
        segLen: len,
      });

      if (inCircle) continue;

      // 1. Road asphalt strip (subdivided every ~5m so asphalt hugs Beachmont & West Revere hills smoothly!)
      const px = nx * halfW;
      const pz = nz * halfW;
      const segDistStart = distAcc;
      distAcc += len;
      const pieces = Math.max(1, Math.ceil(len / ROAD_STEP));
      let bendAcross = 0;
      let bendAlong = 0;
      for (let q = 0; q < pieces; q++) {
        const [f, h] = [(q + 0.5) / pieces, 0.5 / pieces];
        const [mx, mz] = [ax + dx * f, az + dz * f];
        const middle = getTerrainHeight(mx, mz);
        bendAcross = Math.max(bendAcross, Math.abs((getTerrainHeight(mx - px, mz - pz) + getTerrainHeight(mx + px, mz + pz)) / 2 - middle));
        bendAlong = Math.max(bendAlong, Math.abs((getTerrainHeight(mx - dx * h, mz - dz * h) + getTerrainHeight(mx + dx * h, mz + dz * h)) / 2 - middle));
      }
      const across = Math.min(6, Math.max(1, Math.ceil(bendAcross / ROAD_BEND)));
      const subN = pieces * Math.min(4, Math.max(1, Math.ceil(bendAlong / ROAD_BEND)));
      for (let sub = 0; sub < subN; sub++) {
        const f0 = sub / subN;
        const f1 = (sub + 1) / subN;
        const sx0 = ax + dx * f0;
        const sz0 = az + dz * f0;
        const sx1 = ax + dx * f1;
        const sz1 = az + dz * f1;
        if (onCircleAsphalt(sx0 - px, sz0 - pz) && onCircleAsphalt(sx0 + px, sz0 + pz) && onCircleAsphalt(sx1 - px, sz1 - pz) && onCircleAsphalt(sx1 + px, sz1 + pz)) continue;
        const v0 = (segDistStart + slide + len * f0) / 14;
        const v1 = (segDistStart + slide + len * f1) / 14;
        const base = roadBuf.positions.length / 3;

        const y0L = getTerrainHeight(sx0 - px, sz0 - pz) + roadY;
        const y0R = getTerrainHeight(sx0 + px, sz0 + pz) + roadY;
        const y1R = getTerrainHeight(sx1 + px, sz1 + pz) + roadY;
        const y1L = getTerrainHeight(sx1 - px, sz1 - pz) + roadY;

        // Compute slope normal so hills catch golden-hour sunlight realistically
        const subLen = len / subN;
        const slopeFwd = ((y1L + y1R) - (y0L + y0R)) * 0.5 / Math.max(0.25, subLen);
        let rnx = -tx * slopeFwd;
        let rny = 1;
        let rnz = -tz * slopeFwd;
        const rnl = Math.hypot(rnx, rny, rnz);
        rnx /= rnl;
        rny /= rnl;
        rnz /= rnl;

        if (across > 1) {
          for (const [x, z, v] of [[sx0, sz0, v0], [sx1, sz1, v1]]) {
            for (let c = 0; c <= across; c++) {
              const o = (c / across) * 2 - 1;
              roadBuf.positions.push(x + px * o, getTerrainHeight(x + px * o, z + pz * o) + roadY, z + pz * o);
              roadBuf.normals.push(rnx, rny, rnz);
              roadBuf.uvs.push(c / across, v);
            }
          }
          for (let c = 0; c < across; c++) {
            const [a, b] = [base + c, base + c + across + 1];
            roadBuf.indices.push(a, a + 1, b + 1, a, b + 1, b);
          }
          continue;
        }
        roadBuf.positions.push(
          sx0 - px, y0L, sz0 - pz,
          sx0 + px, y0R, sz0 + pz,
          sx1 + px, y1R, sz1 + pz,
          sx1 - px, y1L, sz1 - pz
        );
        roadBuf.normals.push(rnx, rny, rnz, rnx, rny, rnz, rnx, rny, rnz, rnx, rny, rnz);
        roadBuf.uvs.push(u0, v0, 1 - u0, v0, 1 - u0, v1, u0, v1);
        roadBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }

      // Smooth asphalt joint disc at interior vertices (keeps road asphalt seamless on bends — NO sidewalk blobs!)
      if (i > 0) {
        appendFlatDisc(roadBuf, ax, roadY - (crossingAt(ax, az) || (isMeasuredStreet(road) && !isBeachBoulevard(road)) ? 0.035 : 0.002), az, halfW, 8, 0.15, -0.5);
      }
      paint(roadBuf, pavement);

      // 2. TRUE RAISED 3D SIDEWALKS + CHELMSFORD GRANITE CURBS + ADA CURB RAMPS (only on sidewalk-eligible roads!)
      if (!swSpec.hasSidewalk && !record.known) continue;
      const { leftW, rightW } = getSegmentSidewalkWidths(road, nx);
      const sides: readonly (1 | -1)[] = [-1, 1];
      const sampleStep = 1.35;
      const steps = Math.max(1, Math.ceil(len / sampleStep));

      for (const side of sides) {
        let baseW = side === 1 ? rightW : leftW;
        const sNx = nx * side;
        const sNz = nz * side;
        const curb = record.curb[side === 1 ? 1 : 0];
        if (record.known && baseW <= 0.1) {
          if (curb && road.n) baseW = CURB_ONLY;
          else if (road.t === 2 || !curb) {
            // The pavement just stops: gravel and grass creep over its edge
            const n = Math.max(1, Math.round(len / 4));
            for (let k = 0; k < n; k++) {
              const [d0, d1] = [(len * k) / n, (len * (k + 1)) / n];
              const [ex, ez] = [ax + sNx * halfW, az + sNz * halfW];
              edges.shoulder(ex + tx * d0, ez + tz * d0, ex + tx * d1, ez + tz * d1, sNx, sNz, roadY, segDistStart + d0, rIdx);
            }
          }
        }
        if (baseW <= 0.1) continue;
        // Classify each fine sub-cell along this sidewalk edge: 0 = ok, 1 = blocked by cross-street, 2 = blocked by building
        const cellState = new Uint8Array(steps);
        const cellWidth = new Float32Array(steps);

        const usualW = baseW;
        const beach = isBeachBoulevard(road);
        for (let k = 0; k < steps; k++) {
          const tMid = (k + 0.5) / steps;
          const cx = ax + dx * tMid;
          const cz = az + dz * tMid;
          // The promenade is as wide as the way to its wall
          const toWall = beach && sNx > 0 && cz < PROMENADE_ENDS.south && promenadeHasEnd(cz) ? 0.2 : 0;
          const baseW = beach ? walkWidthAt(road, nx, side, cx, cz) + toWall : usualW;
          const inX = cx + sNx * halfW;
          const inZ = cz + sNz * halfW;
          const midX = cx + sNx * (halfW + baseW * 0.5);
          const midZ = cz + sNz * (halfW + baseW * 0.5);

          // Strict cross-street intersection clipping (prevents sidewalks from ever poking into intersecting roads!)
          const midClear = roadGrid.minOtherRoadClearance(midX, midZ, rIdx);
          const inClear = roadGrid.minOtherRoadClearance(inX, inZ, rIdx);
          if (midClear < 0.14 || inClear < -0.18 || onEliotCircle(midX, midZ)) {
            cellState[k] = 1;
            continue;
          }

          // Building clearance audit: dynamically narrow tight sidewalks so concrete never slices inside a house wall!
          let wEff = baseW;
          const outerX = cx + sNx * (halfW + wEff);
          const outerZ = cz + sNz * (halfW + wEff);
          if (isMeasuredStreet(road)) {
            // Up to the fronts of the buildings, a little at a time; toward the ocean its edge is measured
            const level = isUpperRoad(road, cx, cz) ? 'over' : 'under';
            while ((sNx < 0 || !beach) && wEff > 0.8 && collider.touches(cx + sNx * (halfW + wEff), cz + sNz * (halfW + wEff), 0.12, level)) wEff -= 0.4;
          } else if (baseW > 0.3 && collider.touches(outerX, outerZ, 0.12, isUpperRoad(road, outerX, outerZ) ? 'over' : 'under')) {
            const shrunk = Math.max(0.85, baseW * 0.58);
            const sOutX = cx + sNx * (halfW + shrunk);
            const sOutZ = cz + sNz * (halfW + shrunk);
            if (collider.touches(sOutX, sOutZ, 0.12, isUpperRoad(road, sOutX, sOutZ) ? 'over' : 'under')) {
              const tightX = cx + sNx * (halfW + 0.45);
              const tightZ = cz + sNz * (halfW + 0.45);
              if (collider.touches(tightX, tightZ, 0.14, isUpperRoad(road, tightX, tightZ) ? 'over' : 'under')) {
                cellState[k] = 2;
                continue;
              }
              wEff = 0.72;
            } else {
              wEff = shrunk;
            }
          }
          cellWidth[k] = wEff;
        }

        const looks = walkCode(road, rIdx, side);
        const bare = baseW === CURB_ONLY;
        const top = walkTop(road, side);
        /** Lays one stretch of sidewalk: driveway cuts, corner ramps, curbstone, slabs and the yard edge. */
        const layWalk = (
          t0: number,
          t1: number,
          rampAtStart: boolean,
          rampAtEnd: boolean,
          rampLen: number,
          width: number,
          miter0: boolean,
          miter1: boolean,
          ptAt: (t: number, d: number, m0: boolean, m1: boolean) => readonly [number, number]
        ): void => {
          // Heights of the street edge and the yard edge along the walk
          const low = roadY + 0.02;
          const keys: { s: number; inner: number; outer: number; pad?: 'start' | 'end' }[] = [];
          const [s0, s1] = [t0 * len, t1 * len];
          const ease = 0.45;
          const flat0 = rampAtStart && !bare ? s0 + rampLen : s0;
          const flat1 = rampAtEnd && !bare ? s1 - rampLen : s1;
          const edgeX = ax + sNx * (halfW + width);
          const edgeZ = az + sNz * (halfW + width);
          keys.push(rampAtStart && !bare ? { s: s0, inner: rampLowY, outer: rampLowY, pad: 'start' } : { s: s0, inner: top, outer: top });
          if (flat0 > s0) keys.push({ s: flat0, inner: top, outer: top });
          for (const [g0, g1] of drivewayGaps(edgeX, edgeZ, tx, tz, sNx, sNz, s0, s1)) {
            const last = keys[keys.length - 1];
            if (g0 - ease > last.s + 0.02) keys.push({ s: g0 - ease, inner: top, outer: top });
            else if (g0 <= last.s) Object.assign(last, { inner: low, outer: Math.min(last.outer, 0.075) });
            if (g0 > last.s) keys.push({ s: Math.min(g0, s1), inner: low, outer: 0.075 });
            if (g1 < s1) {
              keys.push({ s: g1, inner: low, outer: 0.075 });
              keys.push({ s: Math.min(g1 + ease, s1), inner: top, outer: top });
            } else keys.push({ s: s1, inner: low, outer: 0.075 });
          }
          const end = keys[keys.length - 1];
          if (rampAtEnd && !bare) {
            if (flat1 > end.s + 0.02) keys.push({ s: flat1, inner: top, outer: top });
            if (s1 > keys[keys.length - 1].s + 0.02) keys.push({ s: s1, inner: rampLowY, outer: rampLowY, pad: 'end' });
          } else if (s1 > end.s + 0.02) keys.push({ s: s1, inner: top, outer: top });

          const stone = curb ? Math.min(width, 0.16) : 0;
          for (let i = 0; i < keys.length - 1; i++) {
            const [a, b] = [keys[i], keys[i + 1]];
            const long = b.s - a.s;
            if (long < 0.01) continue;
            const n = Math.max(1, Math.ceil(long / 6));
            for (let k = 0; k < n; k++) {
              const [f0, f1] = [k / n, (k + 1) / n];
              const [q0, q1] = [a.s + long * f0, a.s + long * f1];
              const mix = (u: number, v: number, f: number): number => u + (v - u) * f;
              const [i0, i1] = [mix(a.inner, b.inner, f0), mix(a.inner, b.inner, f1)];
              const [o0, o1] = [mix(a.outer, b.outer, f0), mix(a.outer, b.outer, f1)];
              const m0 = miter0 && i === 0 && k === 0;
              const m1 = miter1 && i === keys.length - 2 && k === n - 1;
              const [sv0, sv1] = [(segDistStart + q0) / 6, (segDistStart + q1) / 6];
              const at = (d: number): [readonly [number, number], readonly [number, number]] => [ptAt(q0 / len, halfW + d, m0, false), ptAt(q1 / len, halfW + d, false, m1)];
              const row = (d0: number, d1: number, u0: number, u1: number): void => {
                const [p0, r0] = at(d0);
                const [p1, r1] = at(d1);
                const [h0, h1] = [d0 / width, d1 / width];
                pushWalkTopQuad(
                  p0[0], p0[1], p1[0], p1[1], r1[0], r1[1], r0[0], r0[1],
                  mix(i0, o0, h0), mix(i1, o1, h0), sv0, sv1, side, mix(i0, o0, h1), mix(i1, o1, h1), u0, u1
                );
              };
              if (stone) row(0, stone, 0, 0.105);
              if (width > stone + 0.05) {
                const columns = Math.max(1, Math.round((width - stone) / 1.6));
                for (let c = 0; c < columns; c++) row(stone + ((width - stone) * c) / columns, stone + ((width - stone) * (c + 1)) / columns, c + 0.115, c + 0.995);
              }
              paint(walkTopBuf, looks);
              const [p, r] = at(0);
              pushVerticalCurb(p[0], p[1], r[0], r[1], curbBotY, i0, i1, -sNx, -sNz, sv0, sv1, side === 1);
              const [e, g] = at(width);
              pushVerticalCurb(e[0], e[1], g[0], g[1], curbBotY, o0, o1, sNx, sNz, sv0, sv1, side === -1);
              if (!beach || sNx < 0 || !promenadeHasEnd(e[1])) edges.yard(e[0], e[1], g[0], g[1], sNx, sNz, o0, o1, rIdx);
            }
          }
          for (const key of keys) {
            if (!key.pad || width < 0.8) continue;
            const [d0, d1] = key.pad === 'start' ? [key.s + 0.04, key.s + Math.min(0.65, rampLen * 0.68)] : [key.s - Math.min(0.65, rampLen * 0.68), key.s - 0.04];
            const h = (s: number): number => rampLowY + (top - rampLowY) * (Math.abs(s - key.s) / rampLen);
            const c = (s: number, d: number): readonly [number, number] => ptAt(s / len, halfW + d, false, false);
            const [p0, p1, r1, r0] = [c(d0, 0.18), c(d0, width - 0.12), c(d1, width - 0.12), c(d1, 0.18)];
            pushTactilePad(p0[0], p0[1], p1[0], p1[1], r1[0], r1[1], r0[0], r0[1], h(d0), h(d1), side);
          }
        };

        // Merge consecutive valid cells into clean continuous raised concrete runs (fast & low-poly!)
        let k = 0;
        while (k < steps) {
          if (cellState[k] !== 0) {
            k++;
            continue;
          }
          const kStart = k;
          let minW = cellWidth[k];
          while (k + 1 < steps && cellState[k + 1] === 0 && Math.abs(cellWidth[k + 1] - minW) < 0.35) {
            k++;
            if (cellWidth[k] < minW) minW = cellWidth[k];
          }
          const kEnd = k;
          k++;

          const t0 = kStart / steps;
          const t1 = (kEnd + 1) / steps;
          const runLen = (t1 - t0) * len;
          // Skip tiny stray slivers (< 1.1m) stuck between complex multi-lane intersections
          if (runLen < 1.1) continue;

          // Detect whether start/end of this run borders an intersection (for sloped ADA curb ramps!)
          let cutStart = kStart > 0 && cellState[kStart - 1] === 1;
          let cutEnd = kEnd < steps - 1 && cellState[kEnd + 1] === 1;
          if (!cutStart && kStart === 0 && i === 0) {
            const eMidX = ax + sNx * (halfW + minW * 0.5);
            const eMidZ = az + sNz * (halfW + minW * 0.5);
            if (roadGrid.minOtherRoadClearance(eMidX, eMidZ, rIdx) < 1.8) cutStart = true;
          }
          if (!cutEnd && kEnd === steps - 1 && i === segCount - 1) {
            const eMidX = bx + sNx * (halfW + minW * 0.5);
            const eMidZ = bz + sNz * (halfW + minW * 0.5);
            if (roadGrid.minOtherRoadClearance(eMidX, eMidZ, rIdx) < 1.8) cutEnd = true;
          }

          // Smooth mitered corner offset at interior vertices (only when run extends to the vertex cleanly!)
          const useMiter0 = kStart === 0 && vertMiterValid[i] === 1 && !cutStart;
          const useMiter1 = kEnd === steps - 1 && vertMiterValid[i + 1] === 1 && !cutEnd;
          const off0x = (useMiter0 ? vertMx[i] : nx) * side;
          const off0z = (useMiter0 ? vertMz[i] : nz) * side;
          const off1x = (useMiter1 ? vertMx[i + 1] : nx) * side;
          const off1z = (useMiter1 ? vertMz[i + 1] : nz) * side;

          const rampLen = runLen >= 2.2 ? Math.min(0.95, runLen * 0.25) : 0;

          const ptAt = (t: number, distFromCenter: number, useStartMiter: boolean, useEndMiter: boolean) => {
            const ox = useStartMiter ? off0x : useEndMiter ? off1x : sNx;
            const oz = useStartMiter ? off0z : useEndMiter ? off1z : sNz;
            return [ax + dx * t + ox * distFromCenter, az + dz * t + oz * distFromCenter] as const;
          };

          layWalk(t0, t1, cutStart && rampLen > 0, cutEnd && rampLen > 0, rampLen, minW, useMiter0, useMiter1, ptAt);
        }
      }
    }

    // Smooth asphalt end caps ONLY (no polygonal sidewalk discs!)
    const pFirst = pts[0];
    const pLast = pts[pts.length - 1];
    if (inCircle) {
      if (rIdx === REVERE_CITY.roads.findIndex((r) => r.n === road.n)) {
        const sheet = circlePavement();
        const [at, first] = [sheet.getAttribute('position'), roadBuf.positions.length / 3];
        for (let i = 0; i < at.count; i++) {
          roadBuf.positions.push(at.getX(i), at.getY(i), at.getZ(i));
          roadBuf.normals.push(0, 1, 0);
          roadBuf.uvs.push(0.15, -0.5);
        }
        for (const i of sheet.getIndex()!.array) roadBuf.indices.push(first + i);
        sheet.dispose();
        paint(roadBuf, pavement);
      }
      continue;
    }
    // Finer ground bends a little within a street's width, so there the discs that fill corners and bends lie deeper
    for (const [x, z] of [pFirst, pLast]) if (!onCircleAsphalt(x, z)) appendFlatDisc(roadBuf, x, roadY - (crossingAt(x, z) ? 0.035 : 0.002), z, halfW, 8, 0.15, -0.5);
    // On a bridge the deck covers those discs, so where the next piece of the street goes on at an angle the gap is closed
    if (road.pk) for (const [at, from] of [[pFirst, pts[1]], [pLast, pts[pts.length - 2]]]) {
      if (!crossingAt(at[0], at[1])) continue;
      const next = REVERE_CITY.roads.slice(rIdx + 1).filter((r) => r.pk && r.n === road.n).flatMap((r) => [[r.p[0], r.p[1]], [r.p[r.p.length - 1], r.p[r.p.length - 2]]]).find(([p]) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 0.3);
      if (!next) continue;
      const across = ([x, z]: [number, number], way: 1 | -1): [number, number] => {
        const l = Math.hypot(x - at[0], z - at[1]);
        return [(-(z - at[1]) / l) * halfW * way, ((x - at[0]) / l) * halfW * way];
      };
      for (const side of [1, -1] as const) {
        const base = roadBuf.positions.length / 3;
        for (const [ox, oz] of [[0, 0], across(from, side), across(next[1], side === 1 ? -1 : 1)]) {
          const [x, z] = [at[0] + ox, at[1] + oz];
          roadBuf.positions.push(x, getTerrainHeight(x, z) + roadY, z);
          roadBuf.normals.push(0, 1, 0);
          roadBuf.uvs.push(0.15, -0.5);
        }
        roadBuf.indices.push(base, base + 1, base + 2);
      }
    }
    paint(roadBuf, pavement);
  }
  measureFor(null);

  const layOn = (buf: GeomBuffers, y: number, height = getTerrainHeight): Lay => (corners, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) => {
    const base = buf.positions.length / 3;
    corners.forEach(([x, z], i) => {
      buf.positions.push(x, height(x, z) + y, z);
      buf.normals.push(0, 1, 0);
      buf.uvs.push(...uv[i]);
    });
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // 3. Real Massachusetts Painted Ladder Crosswalks at audited pedestrian street intersections!
  for (const junc of junctionMap.values()) {
    await breathe();
    const distinctNames = new Set<string>();
    let hasMajorOrArterial = false;
    let hasAnySidewalk = false;
    for (const l of junc.legs) {
      if (l.roadName) distinctNames.add(l.roadName);
      if (l.hasSidewalk) {
        hasAnySidewalk = true;
        if (l.roadType <= 1) hasMajorOrArterial = true;
      }
    }
    if (!hasAnySidewalk || distinctNames.size < 2) continue;
    // Paint crosswalks at all arterial/major intersections + 4-way neighborhood intersections
    if (!hasMajorOrArterial && junc.legs.length < 4) continue;

    // Deduplicate incident legs by heading angle (within 26 deg)
    const uniqueLegs: LegEntry[] = [];
    for (const leg of junc.legs) {
      if (!leg.hasSidewalk) continue;
      const dup = uniqueLegs.some((u) => u.dirX * leg.dirX + u.dirZ * leg.dirZ > 0.9);
      if (!dup) uniqueLegs.push(leg);
    }
    if (uniqueLegs.length < 2) continue;

    for (const leg of uniqueLegs) {
      // The crosswalks of measured streets are laid where the aerial photo shows them
      if (isMeasuredStreet(REVERE_CITY.roads[leg.roadIdx])) continue;
      // Find widest crossing leg to set clean crosswalk setback right outside the intersection box
      let maxCrossHalfW = 4.2;
      for (const other of junc.legs) {
        if (other.roadIdx === leg.roadIdx) continue;
        const absDot = Math.abs(other.dirX * leg.dirX + other.dirZ * leg.dirZ);
        if (absDot < 0.72 && other.halfW > maxCrossHalfW) {
          maxCrossHalfW = other.halfW;
        }
      }
      const setback = maxCrossHalfW + 1.65;
      const measured = junc.legs.find((l) => REVERE_CITY.roads[l.roadIdx].pk);
      let [cx, cz] = [junc.x + leg.dirX * setback, junc.z + leg.dirZ * setback];
      let [dirX, dirZ] = [leg.dirX, leg.dirZ];
      if (leg.segLen < setback + 1.5) {
        // The next bend comes before the crosswalk
        const far = measured && pointAlong(REVERE_CITY.roads[leg.roadIdx].p, junc, leg, setback, 1.5);
        if (!far) continue;
        [cx, cz, dirX, dirZ] = far;
      }
      // Verify crosswalk center sits strictly clear of any other crossing road's asphalt
      if (roadGrid.minOtherRoadClearance(cx, cz, leg.roadIdx) < 0.35) continue;
      if (measured && noSideCrosswalk(cx, cz)) continue;

      const rx = -dirZ;
      const rz = dirX;
      const usableHalfW = leg.halfW - 0.85;
      if (usableHalfW < 1.5) continue;
      cornerCrosswalks.push({ ax: cx - rx * leg.halfW, az: cz - rz * leg.halfW, bx: cx + rx * leg.halfW, bz: cz + rz * leg.halfW });

      if (measured && !barsAtCorner(measured.roadName, junc.x, junc.z)) {
        const half = leg.halfW - 0.2;
        twoLines(layOn(crosswalkBuf, leg.roadY + 0.015), [cx - rx * half, cz - rz * half], [cx + rx * half, cz + rz * half], [dirX, dirZ]);
        continue;
      }

      const cwY = leg.roadY + 0.015;
      const barW = 0.52;
      const barHalfLen = 1.22;
      const spacing = 1.18;
      const count = Math.max(2, Math.floor((usableHalfW * 2) / spacing));
      const totalSpan = (count - 1) * spacing;
      const startOff = -totalSpan * 0.5;

      for (let b = 0; b < count; b++) {
        const off = startOff + b * spacing;
        const bx = cx + rx * off;
        const bz = cz + rz * off;
        const hw = barW * 0.5;
        const base = crosswalkBuf.positions.length / 3;
        const p0x = bx - rx * hw - dirX * barHalfLen;
        const p0z = bz - rz * hw - dirZ * barHalfLen;
        const p1x = bx + rx * hw - dirX * barHalfLen;
        const p1z = bz + rz * hw - dirZ * barHalfLen;
        const p2x = bx + rx * hw + dirX * barHalfLen;
        const p2z = bz + rz * hw + dirZ * barHalfLen;
        const p3x = bx - rx * hw + dirX * barHalfLen;
        const p3z = bz - rz * hw + dirZ * barHalfLen;
        crosswalkBuf.positions.push(
          p0x, getTerrainHeight(p0x, p0z) + cwY, p0z,
          p1x, getTerrainHeight(p1x, p1z) + cwY, p1z,
          p2x, getTerrainHeight(p2x, p2z) + cwY, p2z,
          p3x, getTerrainHeight(p3x, p3z) + cwY, p3z
        );
        crosswalkBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        crosswalkBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        crosswalkBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  const busRedBuf = createBuffers();
  const busWordBuf = createBuffers();
  const asphalt = (x: number, z: number): number => overAsphalt(x, z, getTerrainHeight) + 0.115;
  paintBroadway(layOn(crosswalkBuf, 0.034, asphalt), layOn(busRedBuf, 0.026, asphalt), layOn(busWordBuf, 0.034, asphalt));
  paintStreets((height) => layOn(crosswalkBuf, 0.095 + 0.034, height), getTerrainHeight);
  // The crosswalks of Revere Beach Boulevard, and the curbs that stand out into its parking lanes beside them
  const beachRoad = REVERE_CITY.roads.find(isBeachBoulevard);
  if (beachRoad) {
    const half = getEffectiveRoadWidth(beachRoad) / 2;
    const top = walkTop(beachRoad, 1);
    const low = 0.115;
    for (const c of boulevardCrossings()) {
      const at = (a: number, off: number): [number, number] => [c.x + c.u[0] * a + c.n[0] * off, c.z + c.u[1] * a + c.n[1] * off];
      // Ladder: two lines across, and bars between them along the way the cars go
      const [west, east] = c.out.map((o) => (o ? half - BUMP.deep : half) - 0.15);
      ladder(layOn(crosswalkBuf, 0.095 + 0.015), at(0, -west), at(0, east), c.u);
      c.out.forEach((stands, k) => {
        if (!stands) return;
        const side = k === 1 ? 1 : -1;
        // Along the street: the slant, the ramp down to the crosswalk in the middle, and the slant back
        const front = half - BUMP.deep;
        const keys: [number, number, number][] = [
          [-BUMP.half - BUMP.slant, half, top], [-BUMP.half, front, top], [-1.7, front, top], [-1.1, front, low], [1.1, front, low], [1.7, front, top], [BUMP.half, front, top], [BUMP.half + BUMP.slant, half, top],
        ];
        for (let i = 0; i + 1 < keys.length; i++) {
          const [[a0, o0, h0], [a1, o1, h1]] = [keys[i], keys[i + 1]];
          const [p0, p1] = [at(a0, o0 * side), at(a1, o1 * side)];
          // Level at the back, where it joins the walk
          const [m0, m1] = [Math.max(o0, front + 1.3), Math.max(o1, front + 1.3)];
          const [q0, q1, r0, r1] = [at(a0, m0 * side), at(a1, m1 * side), at(a0, (half + 0.02) * side), at(a1, (half + 0.02) * side)];
          const [v0, v1] = [a0 / 6, a1 / 6];
          if (o0 !== m0 || o1 !== m1) pushWalkTopQuad(p0[0], p0[1], q0[0], q0[1], q1[0], q1[1], p1[0], p1[1], h0, h1, v0, v1, side, top, top, 0.115, 0.995);
          pushWalkTopQuad(q0[0], q0[1], r0[0], r0[1], r1[0], r1[1], q1[0], q1[1], top, top, v0, v1, side, top, top, 1.115, 1.995);
          const l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          const out = [((p1[1] - p0[1]) / l) * side, (-(p1[0] - p0[0]) / l) * side];
          pushVerticalCurb(p0[0], p0[1], p1[0], p1[1], -0.05, h0, h1, out[0], out[1], v0, v1, side === 1);
        }
        const [t0, t1, t2, t3] = [at(-1, (front + 0.2) * side), at(-1, (front + 0.85) * side), at(1, (front + 0.85) * side), at(1, (front + 0.2) * side)];
        const rise = low + ((top - low) * 0.5) / 1.3;
        pushTactilePad(t0[0], t0[1], t1[0], t1[1], t2[0], t2[1], t3[0], t3[1], rise, rise, side);
      });
    }
    paint(walkTopBuf, walkCode(beachRoad, REVERE_CITY.roads.indexOf(beachRoad), 1));
    // Diagonal stripes in the parking lanes by the clock
    for (const h of hatching()) {
      for (const side of [-1, 1]) {
        const [from, to] = [half - PARKING_LANE + 0.15, half - 0.2];
        const base = crosswalkBuf.positions.length / 3;
        for (const [a, off] of [[-1.15, from], [-0.85, from], [1.15, to], [0.85, to]]) {
          const [x, z] = [h.x + h.u[0] * a + h.n[0] * off * side, h.z + h.u[1] * a + h.n[1] * off * side];
          crosswalkBuf.positions.push(x, getTerrainHeight(x, z) + 0.11, z);
          crosswalkBuf.normals.push(0, 1, 0);
        }
        crosswalkBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        crosswalkBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  const roadsMesh = new THREE.Group();
  const roadStyleOrder: RoadMarkingStyle[] = [
    'local',
    'major2',
    'major2p',
    'beach1',
    'beach2',
    'broadway',
    'park1',
    'park1s',
    'park4',
    'shoulder30',
    'shoulder38',
    'shoulders1',
    'shoulders2',
    'shoulders3',
    'major3_21',
    'major3_12',
    'major4',
    'oneway1',
    'oneway2',
    'oneway3',
    'oneway4',
  ];
  for (const style of roadStyleOrder) {
    await breathe();
    const buf = roadBufByStyle[style];
    if (buf.indices.length === 0) continue;
    const isMajor = style !== 'local';
    const parking = style === 'beach1' || style === 'beach2' ? PARKING_LANE / 12.2 : 0;
    const { map, roughnessMap, normalMap } = createRoadMarkingTexture(style);
    const roadMat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap,
      normalMap,
      normalScale: new THREE.Vector2(isMajor ? 0.65 : 0.60, isMajor ? 0.65 : 0.60),
      roughness: isMajor ? 0.90 : 0.92,
      metalness: 0.02,
      envMapIntensity: isMajor ? 1.0 : 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      vertexColors: true,
    });
    roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWear = wearSwitch;
      shader.uniforms.uRoadWetness = roadWetnessUniform;
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uRainRate = rainIntensityUniform;
      shader.uniforms.uParking = { value: parking };
      shader.uniforms.uPlain = { value: new THREE.Vector2(...(PLAIN_FROM_TO[style] ?? [0.15, 0.37])) };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vRevereRoadPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vRevereRoadPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vRevereRoadPos;
          uniform float uRoadWetness;
          uniform float uTime;
          uniform float uRainRate;
          uniform float uParking;
          uniform vec2 uPlain; // where across the street there are no lines
          ${ROAD_PARS}
          float rvRoadHash(vec2 p) { return wearHash(p); }
          float rvRoadNoise(vec2 p) { return wearNoise(p); }`
        )
        .replace(
          '#include <color_fragment>',
          `vec2 rvW = vRevereRoadPos.xz;
          // Crisp multi-scale world-space asphalt mineral aggregate (eliminates wide-road stretch!)
          // Each kind of grain only as far as the screen can show it: beyond that it turns into a pattern like woven cloth
          float rvFoot = max(fwidth(rvW.x), fwidth(rvW.y));
          float rvGrainHi = mix(rvRoadNoise(rvW * 7.5), 0.5, smoothstep(0.04, 0.12, rvFoot));
          float rvGrainMid = mix(rvRoadNoise(rvW * 1.9), 0.5, smoothstep(0.18, 0.5, rvFoot));
          float rvMacroWear = rvRoadNoise(rvW * 0.14);
          ${roadLook(!isPhoneMode())}
          #ifdef USE_MAP
            // Parking lanes in older, paler asphalt than the lanes between them
            diffuseColor.rgb *= 1.0 + 0.5 * step(0.001, uParking) * (1.0 - smoothstep(uParking - 0.008, uParking - 0.004, min(vMapUv.x, 1.0 - vMapUv.x)));
          #endif

          // Grounded curb-gutter contact AO darkening along both street edges
          #ifdef USE_MAP
            float rvEdgeDist = min(vMapUv.x, 1.0 - vMapUv.x);
            float rvGutterAo = mix(0.62, 1.0, smoothstep(0.0, 0.085, rvEdgeDist));
            diffuseColor.rgb *= rvGutterAo;
          #endif

          // Rainwater puddles & wet tarmac darkening
          float rvPudN = rvRoadNoise(rvW * 0.068) * 0.65 + rvRoadNoise(rvW * 0.21) * 0.35;
          float rvPuddle = smoothstep(0.50, 0.74, rvPudN) * uRoadWetness;
          #ifndef USE_ENVMAP
            rvPuddle *= 0.25; // with no sky to mirror it would be a black hole
          #endif
          float rvDamp = clamp(uRoadWetness * 0.55, 0.0, 0.55);
          diffuseColor.rgb *= mix(1.0, 0.74, rvDamp);
          diffuseColor.rgb *= mix(1.0, 0.54, rvPuddle);
          // Plows leave snow along the curb
          float rvPlow = 1.0 - smoothstep(0.03, 0.095, min(vMapUv.x, 1.0 - vMapUv.x) + (rvRoadNoise(rvW * 0.33) - 0.5) * 0.07 + (rvGrainMid - 0.5) * 0.022);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `// The scan at its real size, not stretched over the width of the street, and only the part of it without cracks
          vec2 rvStone = vec2(0.19 + 0.30 * abs(fract(rvW.x / 1.8) * 2.0 - 1.0), rvW.y / 3.0);
          float roughnessFactor = roughness * (0.72 + 0.34 * texture2D(roughnessMap, rvStone).g);
          #ifdef USE_MAP
            float rvTrack = 1.0 - smoothstep(0.04, 0.17, abs(fract(vMapUv.x * 2.0) - 0.5));
            roughnessFactor *= mix(1.0, 0.93, rvTrack);
          #endif
          roughnessFactor = mix(roughnessFactor, 0.38, clamp(uRoadWetness * 0.55, 0.0, 0.55));
          roughnessFactor = mix(roughnessFactor, 0.045, rvPuddle);`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, 0.44, rvPuddle);`
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          // Dry asphalt is all pits and hardly shines, even toward the sun
          float rvShine = mix(0.3, 1.0, smoothstep(0.1, 0.6, uRoadWetness));
          material.specularColor *= rvShine;
          material.specularF90 *= rvShine;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `vec3 rvBump = texture2D(normalMap, rvStone).xyz * 2.0 - 1.0;
          normal = normalize(tbn * vec3(rvBump.xy * normalScale, rvBump.z));
          normal = normalize(mix(nonPerturbedNormal, normal, vColor.g > 0.75 ? 1.0 : 0.25 + 0.75 * vColor.r));
          // Flatten asphalt grain inside standing puddles + add live concentric raindrop ripples during Rain!
          if (rvPuddle > 0.02) {
            normal = normalize(mix(normal, nonPerturbedNormal, rvPuddle * 0.72));
            if (uRainRate > 0.1) {
              vec2 rCell = floor(vRevereRoadPos.xz * 2.2);
              vec2 rLocal = fract(vRevereRoadPos.xz * 2.2) - 0.5;
              float rSeed = rvRoadHash(rCell);
              float rCycle = fract(uTime * 1.45 + rSeed * 6.28);
              float rDist = length(rLocal);
              float rRing = sin((rDist - rCycle * 0.45) * 48.0) * exp(-rDist * 7.5) * (1.0 - rCycle) * smoothstep(0.02, 0.14, rCycle);
              vec2 rGrad = normalize(rLocal + vec2(1e-4)) * rRing * 0.14 * rvPuddle * uRainRate;
              normal = normalize(vec3(normal.xy + rGrad, normal.z));
            }
          }`
        );
    };
    roadMat.customProgramCacheKey = () => 'revere-pbr-road-v8';
    snowHold(roadMat, 'rvPlow');
    buildChunkedBufferMeshes(buf, roadMat, roadsMesh, chunkMgr, finalizeGeometry, {
      chunkSize: 380,
      fixWinding: true,
      maxDist: isMajor ? 1180 : 620,
      receiveShadow: true,
    });
  }

  // Assemble raised 3D sidewalk group: broom-finished concrete top + vertical Chelmsford granite curbs + ADA tactile pads + crosswalks
  const sidewalksMesh = new THREE.Group();
  await breathe();
  edges.build(sidewalksMesh, chunkMgr, groundMaterial, finalizeGeometry);
  await breathe();
  const { map: walkMap, normalMap: walkNormal, roughnessMap: walkRough } = createSidewalkTexture();
  const walkTopMat = new THREE.MeshStandardMaterial({
    map: walkMap,
    normalMap: walkNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: walkRough,
    roughness: 0.92,
    metalness: 0.03,
    envMapIntensity: 0.72,
    vertexColors: true,
  });
  walkTopMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWear = wearSwitch;
    shader.uniforms.uRoadWetness = roadWetnessUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRevereWalkPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRevereWalkPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uRoadWetness;\nvarying vec3 vRevereWalkPos;\n${WALK_PARS}`)
      .replace(
        '#include <color_fragment>',
        `${walkLook(!isPhoneMode())}
        float swWet = clamp(uRoadWetness * 0.65, 0.0, 0.65);
        diffuseColor.rgb *= mix(1.0, 0.66, swWet);
        // Banks along the curb, and a shoveled path with what is left on it
        float swSnow = 0.5 + 0.5 * (1.0 - smoothstep(0.22, 0.42, vMapUv.x));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.24, clamp(uRoadWetness * 0.65, 0.0, 0.65));`
      );
  };
  walkTopMat.customProgramCacheKey = () => 'revere-sidewalk-wet-v4';
  snowHold(walkTopMat, 'swSnow');
  buildChunkedBufferMeshes(walkTopBuf, walkTopMat, sidewalksMesh, chunkMgr, finalizeGeometry, {
    chunkSize: 360,
    fixWinding: true,
    maxDist: 520,
    receiveShadow: true,
  });

  if (curbFaceBuf.indices.length > 0) {
    const { map: curbMap, normalMap: curbNormal } = createGraniteCurbTexture();
    const curbMat = new THREE.MeshStandardMaterial({
      map: curbMap,
      normalMap: curbNormal,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughness: 0.88,
      metalness: 0.04,
    });
    await breathe();
    buildChunkedBufferMeshes(curbFaceBuf, curbMat, sidewalksMesh, chunkMgr, finalizeGeometry, {
      chunkSize: 360,
      fixWinding: true,
      maxDist: 340,
      castShadow: false,
      receiveShadow: true,
    });
  }

  if (tactileBuf.indices.length > 0) {
    const tactileMat = snowHold(new THREE.MeshStandardMaterial({
      color: 0xdca81b,
      roughness: 0.68,
      metalness: 0.14,
    }), 0);
    await breathe();
    buildChunkedBufferMeshes(tactileBuf, tactileMat, sidewalksMesh, chunkMgr, finalizeGeometry, {
      chunkSize: 360,
      fixWinding: true,
      maxDist: 200,
      receiveShadow: true,
    });
  }

  // The bus lane's red, worn enough for the asphalt to show through, and the words on it
  for (const [buf, mat, far] of [
    [busRedBuf, { color: 0x7d3229, transparent: true, opacity: 0.74, roughness: 0.92, polygonOffsetFactor: -2 }, 420],
    [busWordBuf, { map: busWords(), transparent: true, opacity: 0.9, roughness: 0.85, polygonOffsetFactor: -3 }, 160],
  ] as const) {
    const painted = snowHold(new THREE.MeshStandardMaterial({ ...mat, metalness: 0.02, polygonOffset: true, depthWrite: false }), 0);
    for (const m of buildChunkedBufferMeshes(buf, painted, sidewalksMesh, chunkMgr, finalizeGeometry, { chunkSize: 360, fixWinding: true, maxDist: far, receiveShadow: true })) m.renderOrder = buf === busRedBuf ? 1 : 2;
  }
  if (crosswalkBuf.indices.length > 0) {
    const crosswalkMat = snowHold(wornPaint(new THREE.MeshStandardMaterial({
      color: 0xebe9e2,
      roughness: 0.82,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })), 0);
    await breathe();
    buildChunkedBufferMeshes(crosswalkBuf, crosswalkMat, sidewalksMesh, chunkMgr, finalizeGeometry, {
      chunkSize: 360,
      fixWinding: true,
      maxDist: 280,
      receiveShadow: true,
    });
  }

  return { roadsMesh, sidewalksMesh };
}

function buildRevereBeachPavilions(
  parent: THREE.Group,
  lampGlowMat: THREE.MeshBasicMaterial
): void {
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x9b4636, roughness: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xc9bfa8, roughness: 0.75 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.72 });

  // The gazebo at Point of Pines. The eight pavilions of Revere Beach are in beachPavilions.ts.
  const pavilionGeo: [number, number, number][] = [
    [42.4416, -70.9646, -0.35], // Point of Pines Waterfront Gazebo
  ];

  const colGeom = new THREE.CylinderGeometry(0.32, 0.38, 4.4, 8);
  const capGeom = new THREE.BoxGeometry(0.95, 0.28, 0.95);
  const globeGeom = new THREE.SphereGeometry(0.24, 8, 6);

  for (const [lat, lng, rotY] of pavilionGeo) {
    const { x: px, z: pz } = latLngToWorld(lat, lng);
    const pav = new THREE.Group();
    pav.position.set(px, getTerrainHeight(px, pz), pz);
    pav.rotation.y = rotY;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(10.8, 1.36, 28.8), trimMat);
    plinth.position.y = -0.32;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.65, 28), stoneMat);
    deck.position.y = 0.38;
    deck.receiveShadow = true;
    pav.add(plinth, deck);

    for (let z = -11; z <= 11; z += 4.4) {
      for (const x of [-4.0, 4.0]) {
        const col = new THREE.Mesh(colGeom, stoneMat);
        col.position.set(x, 2.8, z);
        col.castShadow = true;
        const cap = new THREE.Mesh(capGeom, trimMat);
        cap.position.set(x, 4.95, z);
        pav.add(col, cap);
      }
      // Warm under-canopy Victorian pendant lanterns along center spine
      const globe = new THREE.Mesh(globeGeom, lampGlowMat);
      globe.position.set(0, 4.48, z);
      pav.add(globe);
    }

    // Cast-iron coastal railings on both ends
    for (const endZ of [-13.4, 13.4]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.1, 0.1), ironMat);
      rail.position.set(0, 1.55, endZ);
      pav.add(rail);
    }

    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.74, 25.8), trimMat);
    beam.position.y = 5.18;
    pav.add(beam);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.3, 2.65, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.0, 1.0, 2.65);
    roof.position.y = 6.75;
    roof.castShadow = true;
    pav.add(roof);

    parent.add(pav);
  }

  // Iconic Revere Beach Blvd Cast-Iron Promenade Acorn Globe Lamps & Seawall Bollards!
  const postGeom = new THREE.CylinderGeometry(0.08, 0.13, 3.6, 7);
  const acornGeom = new THREE.SphereGeometry(0.24, 8, 6);
  const bollardGeom = new THREE.CylinderGeometry(0.11, 0.13, 0.92, 7);
  for (let z = -1480; z <= 1480; z += 26) {
    const wx = getCoastXAtZ(z) - 43.2;
    if (isOceanCoordinate(wx, z)) continue;
    if (onPromenade(wx, z, 0.5) || onPromenade(getCoastXAtZ(z + 13) - 43.2, z + 13, 0.5)) continue;
    const wy = getTerrainHeight(wx, z);
    const post = new THREE.Mesh(postGeom, ironMat);
    post.position.set(wx, wy + 1.98, z);
    const acorn = new THREE.Mesh(acornGeom, lampGlowMat);
    acorn.position.set(wx, wy + 3.92, z);
    parent.add(post, acorn);

    // Intermediate seawall promenade bollard
    const bwx = getCoastXAtZ(z + 13) - 43.2;
    const bwy = getTerrainHeight(bwx, z + 13);
    const bollard = new THREE.Mesh(bollardGeom, ironMat);
    bollard.position.set(bwx, bwy + 0.68, z + 13);
    parent.add(bollard);
  }

  const railBuf = createBuffers();
  for (let rIdx = 0; rIdx < REVERE_CITY.railways.length; rIdx++) {
    // Real MBTA Blue Line ballast, ties, steel rails, overhead catenary & stations are built by BlueLineSystem
    if (BLUE_LINE_RAILWAY_INDICES.has(rIdx)) continue;
    const seg = REVERE_CITY.railways[rIdx];
    for (let i = 0; i < seg.length - 1; i++) {
      const a = seg[i];
      const b = seg[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const px = (-dz / len) * 1.6;
      const pz = (dx / len) * 1.6;
      const subN = Math.max(1, Math.ceil(len / 10));
      for (let sub = 0; sub < subN; sub++) {
        const f0 = sub / subN;
        const f1 = (sub + 1) / subN;
        const sx0 = a[0] + dx * f0;
        const sz0 = a[1] + dz * f0;
        const sx1 = a[0] + dx * f1;
        const sz1 = a[1] + dz * f1;
        const base = railBuf.positions.length / 3;
        railBuf.positions.push(
          sx0 - px, getTerrainHeight(sx0 - px, sz0 - pz) + 0.16, sz0 - pz,
          sx0 + px, getTerrainHeight(sx0 + px, sz0 + pz) + 0.16, sz0 + pz,
          sx1 + px, getTerrainHeight(sx1 + px, sz1 + pz) + 0.16, sz1 + pz,
          sx1 - px, getTerrainHeight(sx1 - px, sz1 - pz) + 0.16, sz1 - pz
        );
        railBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        railBuf.uvs.push(0, (len * f0) / 2.4, 1, (len * f0) / 2.4, 1, (len * f1) / 2.4, 0, (len * f1) / 2.4);
        railBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }
  if (railBuf.indices.length > 0) {
    parent.add(
      new THREE.Mesh(
        finalizeGeometry(railBuf),
        new THREE.MeshStandardMaterial({ map: createTrackTexture(), roughness: 0.9 })
      )
    );
  }
}

function buildStreetProps(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager
): void {
  const hydrantSpots: [number, number][] = [];
  const sideStreetHydrants: [number, number][] = [];

  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    const pts = road.p;
    const swSpec = getRoadSidewalkSpec(road);
    if (!swSpec.hasSidewalk) continue;
    const halfW = getEffectiveRoadWidth(road) * 0.5;
    if (road.t <= 1) {
      for (let i = 0; i < pts.length - 1 && hydrantSpots.length < 240; i += 4) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 14) continue;
        const nx = -dz / len;
        const nz = dx / len;
        const { rightW } = getSegmentSidewalkWidths(road, nx);
        if (rightW <= 0.1) continue;
        const off = halfW + Math.min(0.65, rightW * 0.35);
        const hx = a[0] + dx * 0.3 + nx * off;
        const hz = a[1] + dz * 0.3 + nz * off;
        if (roadGrid.minCurbClearance(hx, hz) < 0.35) continue;
        if (collider.touches(hx, hz, 0.5)) continue;
        hydrantSpots.push([hx, hz]);
        notePost(hx, hz, 0.2);
      }
    } else if (road.t === 2) {
      // Side streets: about one per block
      let until = 38;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az, bx, bz] = [pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]];
        const len = Math.hypot(bx - ax, bz - az);
        while (until < len) {
          const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
          const side = (rIdx + Math.round(until)) % 2 ? 1 : -1;
          const hx = ax + ux * until - uz * (halfW + 0.5) * side;
          const hz = az + uz * until + ux * (halfW + 0.5) * side;
          until += 6;
          if (roadGrid.minCurbClearance(hx, hz) < 0.3 || collider.touches(hx, hz, 0.5)) continue;
          sideStreetHydrants.push([hx, hz]);
          notePost(hx, hz, 0.2);
          until += 110;
        }
        until -= len;
      }
    }
  }

  buildSideStreetHydrants(parent, chunkMgr, sideStreetHydrants, roadGrid);

  if (hydrantSpots.length > 0) {
    const hydrantFallback = new THREE.Group();
    parent.add(hydrantFallback);
    buildChunkedInstancedMesh(
      new THREE.CylinderGeometry(0.16, 0.2, 0.78, 8),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.42, metalness: 0.28 }),
      hydrantSpots.map(([x, z]) => ({ x, y: standAt(x, z, roadGrid) + 0.38, z })),
      hydrantFallback,
      chunkMgr,
      { chunkSize: 160, maxDist: 120 }
    );
    // Upgrade to Poly Haven CC0 photogrammetry cast-iron fire hydrant (E2), spatially chunked!
    upgradeInstancedGltfProp(
      './assets/polyhaven/models/fire_hydrant.glb',
      0.84,
      hydrantSpots.map(([x, z], i) => ({
        x,
        y: standAt(x, z, roadGrid),
        z,
        rotY: (i * 1.618) % (Math.PI * 2),
      })),
      parent,
      [hydrantFallback],
      chunkMgr,
      { skip: /aged/, chunkSize: 120, maxDist: 55 }
    );
  }

  // Revere Beach seawall & promenade benches — audited so segments NEVER cut across waterfront streets!
  const wallBuf = createBuffers();
  const railBuf = createBuffers();
  const wallSteps = 180;
  const wallPiece = (xa: number, za: number, xb: number, zb: number): void => {
    const [dx, dz, mx, mz] = [xb - xa, zb - za, (xa + xb) / 2, (za + zb) / 2];
    const len = Math.hypot(dx, dz);
    const [tx, tz] = [dx / len, dz / len];
    const wy = getTerrainHeight(mx, mz);
    appendOrientedBox(wallBuf, mx, wy - 0.8, mz, tx, tz, -tz, tx, len + 0.15, 1.52, 0.48);
    appendOrientedBox(railBuf, mx, wy + 1.02, mz, tx, tz, -tz, tx, len + 0.15, 0.08, 0.08);
  };
  // Along the boulevard it stands where the aerial photo shows it
  for (const wall of promenadeWalls()) {
    for (let i = 0; i + 1 < wall.length; i++) {
      const [[xa, za], [xb, zb]] = [wall[i], wall[i + 1]];
      if (!onPromenade((xa + xb) / 2, (za + zb) / 2, 0.5) && !collider.touches((xa + xb) / 2, (za + zb) / 2, 0.6)) wallPiece(xa, za, xb, zb);
    }
  }
  for (let i = 0; i < wallSteps; i++) {
    let za = -2650 + (5100 * i) / wallSteps;
    const zb = -2650 + (5100 * (i + 1)) / wallSteps;
    let xa = getCoastXAtZ(za) - 42;
    const xb = getCoastXAtZ(zb) - 42;
    // Past the promenade at Eliot Circle it starts again where the stones of Roughan's Point begin
    if (pastBeachWall(xa, za) && xb > 610) {
      za += ((612 - xa) / (xb - xa)) * (zb - za);
      xa = 612;
    }
    const dx = xb - xa;
    const dz = zb - za;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const mx = (xa + xb) * 0.5;
    const mz = (za + zb) * 0.5;
    if (
      pastBeachWall(mx, mz) ||
      (mz < PROMENADE_ENDS.south && mz > PROMENADE_ENDS.north) ||
      roadGrid.minCurbClearance(mx, mz) < 1.5 ||
      roadGrid.minCurbClearance(xa, za) < 1.2 ||
      roadGrid.minCurbClearance(xb, zb) < 1.2 ||
      collider.touches(mx, mz, 1.2)
    ) {
      continue;
    }
    wallPiece(xa, za, xb, zb);
  }
  if (wallBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      wallBuf,
      new THREE.MeshStandardMaterial({ color: 0xc8c2b6, roughness: 0.88 }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 420, fixWinding: true, maxDist: 560, receiveShadow: true }
    );
    buildChunkedBufferMeshes(
      railBuf,
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.65 }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 420, fixWinding: true, maxDist: 420 }
    );
  }

  // Benches near the wall, their backs to the street: a seat and a back of brown slats on dark legs
  const benchSpots: [number, number, number][] = [];
  const bench = (x: number, z: number, facing: number): void => {
    if (!pastBeachWall(x, z) && !onPromenade(x, z, 1) && roadGrid.minCurbClearance(x, z) >= 1.2 && !collider.touches(x, z, 1.0)) benchSpots.push([x, z, facing]);
  };
  for (let z = PROMENADE_ENDS.south - 24; z > PROMENADE_ENDS.north; z -= 58) {
    const m = onMiddle(z);
    const off = promenadeEdge(z) - 1.9;
    bench(m.x + m.n[0] * off, z + m.n[1] * off, Math.atan2(m.n[0], m.n[1]));
  }
  for (let z = -2650; z < 2450; z += 86) {
    const x = getCoastXAtZ(z) - 46;
    if ((z < PROMENADE_ENDS.north || z > PROMENADE_ENDS.south) && !isOceanCoordinate(x, z)) bench(x, z, Math.PI / 2);
  }
  if (benchSpots.length > 0) {
    for (const spot of benchSpots) noteBench(...spot);
    const parts: [number, number, number, number, number, number, number][] = [
      [1.9, 0.05, 0.12, 0, 0.45, -0.1, 0], [1.9, 0.05, 0.12, 0, 0.45, 0.06, 0], [1.9, 0.05, 0.12, 0, 0.45, 0.22, 0],
      [1.9, 0.12, 0.05, 0, 0.64, -0.22, 0], [1.9, 0.12, 0.05, 0, 0.82, -0.25, 0],
      [0.06, 0.45, 0.42, -0.78, 0.22, 0.04, 1], [0.06, 0.45, 0.42, 0.78, 0.22, 0.04, 1], [0.06, 0.5, 0.05, -0.78, 0.66, -0.26, 1], [0.06, 0.5, 0.05, 0.78, 0.66, -0.26, 1],
    ];
    for (const steel of [0, 1]) {
      const pieces = parts.filter((p) => p[6] === steel).map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z));
      buildChunkedInstancedMesh(
        mergeGeometries(pieces),
        new THREE.MeshStandardMaterial({ color: steel ? 0x1f2933 : 0x6b4c35, roughness: 0.82 }),
        benchSpots.map(([x, z, facing]) => ({ x, y: standAt(x, z, roadGrid), z, ry: facing })),
        parent,
        chunkMgr,
        { chunkSize: 400, maxDist: 220 }
      );
    }
  }

  // Colorful beach umbrellas & towels strictly on the open sandy beach (clear of all roads & houses!)
  const summer = new THREE.Group();
  parent.add(summer);
  inSeason(summer, ['summer']);
  const umbSpots: [number, number, number][] = [];
  for (let i = 0; i < 115; i++) {
    const z = -2550 + i * 44 + Math.sin(i * 3.7) * 12;
    // The sand is only a narrow strip south of Revere Beach
    const x = getCoastXAtZ(z) - 18 - (z > 1760 ? 0 : (i * 19) % 18);
    if (roadGrid.minCurbClearance(x, z) < 3.0 || collider.touches(x, z, 2.2)) continue;
    umbSpots.push([x, z, i]);
  }
  if (umbSpots.length > 0) {
    const beachPalette = [0xe11d48, 0x0284c7, 0xf59e0b, 0x10b981, 0x6366f1, 0xf97316, 0xec4899, 0x14b8a6];
    const polePlacements: InstancedPlacement[] = [];
    const topPlacements: InstancedPlacement[] = [];
    const towelPlacements: InstancedPlacement[] = [];
    for (const [x, z, seed] of umbSpots) {
      const ty = getTerrainHeight(x, z);
      const tilt = ((seed % 5) - 2) * 0.07;
      polePlacements.push({ x, y: ty + 1.15, z, rx: tilt, ry: seed * 1.1, rz: tilt * 0.6 });
      topPlacements.push({
        x,
        y: ty + 2.32,
        z,
        rx: tilt,
        ry: seed * 1.1,
        rz: tilt * 0.6,
        colorHex: beachPalette[seed % beachPalette.length],
      });
      towelPlacements.push({
        x: x + 0.9,
        y: getTerrainHeight(x + 0.9, z + 0.5) + 0.06,
        z: z + 0.5,
        ry: seed * 0.8,
        colorHex: beachPalette[(seed + 3) % beachPalette.length],
      });
    }
    buildChunkedInstancedMesh(
      new THREE.CylinderGeometry(0.035, 0.04, 2.35, 6),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.4, roughness: 0.4 }),
      polePlacements,
      summer,
      chunkMgr,
      { chunkSize: 400, maxDist: 340 }
    );
    buildChunkedInstancedMesh(
      new THREE.ConeGeometry(1.55, 0.62, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }),
      topPlacements,
      summer,
      chunkMgr,
      { chunkSize: 400, maxDist: 420, useColors: true }
    );
    const towelGeom = new THREE.PlaneGeometry(1.15, 2.05);
    towelGeom.rotateX(-Math.PI / 2);
    buildChunkedInstancedMesh(
      towelGeom,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }),
      towelPlacements,
      summer,
      chunkMgr,
      { chunkSize: 400, maxDist: 220, useColors: true }
    );
  }
}

/**
 * Helper to append a transformed THREE.BufferGeometry into a GeomBuffers accumulator.
 */
function appendGeometryToBuffers(
  dst: GeomBuffers,
  src: THREE.BufferGeometry,
  mat4: THREE.Matrix4,
  customNormalCenter?: THREE.Vector3
): void {
  const posAttr = src.getAttribute('position');
  const normAttr = src.getAttribute('normal');
  const uvAttr = src.getAttribute('uv');
  const idx = src.getIndex();
  const base = dst.positions.length / 3;
  const normalMat = new THREE.Matrix3().getNormalMatrix(mat4);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(mat4);
    dst.positions.push(v.x, v.y, v.z);
    if (customNormalCenter) {
      n.copy(v).sub(customNormalCenter);
      n.y += 1.4; // soft upward sky bias so leafy crowns catch warm daylight naturally
      if (n.lengthSq() < 1e-5) n.set(0, 1, 0);
      else n.normalize();
    } else if (normAttr) {
      n.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
    } else {
      n.set(0, 1, 0);
    }
    dst.normals.push(n.x, n.y, n.z);
    if (uvAttr) {
      dst.uvs.push(uvAttr.getX(i), uvAttr.getY(i));
    } else {
      dst.uvs.push(0, 0);
    }
  }
  if (idx) {
    for (let i = 0; i < idx.count; i++) {
      dst.indices.push(base + idx.getX(i));
    }
  } else {
    for (let i = 0; i < posAttr.count; i++) {
      dst.indices.push(base + i);
    }
  }
}

/**
 * Builds sleek contoured parked-car geometry (sloped hood, windshield, greenhouse, trunk & ROUND tires)
 * so curbside parked cars look realistic and proportionate to our Porsche 911 & Camry!
 */
function createContouredCarGeometry(): {
  bodyGeom: THREE.BufferGeometry;
  cabinGeom: THREE.BufferGeometry;
  wheelsGeom: THREE.BufferGeometry;
} {
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.2, 0.26);
  bodyShape.lineTo(2.2, 0.26);
  bodyShape.lineTo(2.26, 0.56);
  bodyShape.lineTo(2.12, 0.85);
  bodyShape.lineTo(1.22, 0.94);
  bodyShape.lineTo(-1.32, 0.94);
  bodyShape.lineTo(-2.14, 0.80);
  bodyShape.lineTo(-2.26, 0.52);
  bodyShape.closePath();

  const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.80,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  bodyGeom.translate(0, 0, -0.90);
  bodyGeom.rotateY(-Math.PI / 2);

  const cabShape = new THREE.Shape();
  cabShape.moveTo(-1.16, 0.90);
  cabShape.lineTo(1.26, 0.90);
  cabShape.lineTo(0.82, 1.44);
  cabShape.lineTo(-0.74, 1.44);
  cabShape.closePath();
  const cabinGeom = new THREE.ExtrudeGeometry(cabShape, {
    depth: 1.50,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  cabinGeom.translate(0, 0, -0.75);
  cabinGeom.rotateY(-Math.PI / 2);

  // Real cylindrical tires instead of blocky wheel boxes!
  const wheelBuf = createBuffers();
  const singleTire = new THREE.CylinderGeometry(0.32, 0.32, 0.23, 12);
  singleTire.rotateZ(Math.PI / 2);
  const m = new THREE.Matrix4();
  const wheelPos: [number, number][] = [
    [-0.86, -1.36],
    [0.86, -1.36],
    [-0.86, 1.36],
    [0.86, 1.36],
  ];
  for (const [wx, wz] of wheelPos) {
    m.makeTranslation(wx, 0.33, wz);
    appendGeometryToBuffers(wheelBuf, singleTire, m);
  }
  const wheelsGeom = finalizeGeometry(wheelBuf);

  return { bodyGeom, cabinGeom, wheelsGeom };
}

function buildParkedCars(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  lotCarSpots: [number, number, number][] = []
): { parkedCars: ParkedCarSpot[]; fleet: ParkedFleet | null } {
  const streetSpots: [number, number, number][] = [];
  const curbLineBuf = createBuffers();
  let rng = 4219;
  const nextRand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  // Helper to paint subtle white parallel-parking curb bay ticks along Broadway & Revere Beach Blvd
  const pushParkingTick = (x0: number, z0: number, x1: number, z1: number, w = 0.11, yOff = 0.148) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return;
    const hw = w * 0.5;
    const nx = (-dz / len) * hw;
    const nz = (dx / len) * hw;
    const base = curbLineBuf.positions.length / 3;
    const p0x = x0 - nx, p0z = z0 - nz;
    const p1x = x0 + nx, p1z = z0 + nz;
    const p2x = x1 + nx, p2z = z1 + nz;
    const p3x = x1 - nx, p3z = z1 - nz;
    curbLineBuf.positions.push(
      p0x, getTerrainHeight(p0x, p0z) + yOff, p0z,
      p1x, getTerrainHeight(p1x, p1z) + yOff, p1z,
      p2x, getTerrainHeight(p2x, p2z) + yOff, p2z,
      p3x, getTerrainHeight(p3x, p3z) + yOff, p3z
    );
    curbLineBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    curbLineBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    const ax = (x0 + nx) - (x0 - nx);
    const az = (z0 + nz) - (z0 - nz);
    const bx = (x1 + nx) - (x0 - nx);
    const bz = (z1 + nz) - (z0 - nz);
    if (az * bx - ax * bz >= 0) {
      curbLineBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      curbLineBuf.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  };

  const MAX_STREET_CARS = 2030;
  // Pass 1: Iconic Revere parking corridors FIRST (Revere Beach Blvd oceanfront, Broadway, Shirley Ave, Beach St, Ocean Ave, Revere St)
  // Pass 2: Distributed residential streets city-wide via coprime stride so every neighborhood gets curbside parking!
  const roadOrder: number[] = [];
  const addedRoad = new Uint8Array(REVERE_CITY.roads.length);
  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    const nl = REVERE_CITY.roads[rIdx].n.toLowerCase();
    if (
      nl.includes('revere beach boulevard') ||
      nl === 'broadway' ||
      nl.includes('shirley ave') ||
      nl === 'beach street' ||
      nl.includes('ocean ave') ||
      nl === 'revere street' ||
      nl === 'winthrop avenue' ||
      besideLanes(REVERE_CITY.roads[rIdx]).some((wide) => wide > 0)
    ) {
      roadOrder.push(rIdx);
      addedRoad[rIdx] = 1;
    }
  }
  const nRoads = REVERE_CITY.roads.length;
  const stride = 7;
  for (let pass = 0; pass < stride; pass++) {
    for (let rIdx = pass; rIdx < nRoads; rIdx += stride) {
      if (!addedRoad[rIdx]) {
        roadOrder.push(rIdx);
        addedRoad[rIdx] = 1;
      }
    }
  }

  /** How much of the parking lanes is taken on the aerial photo; Beach Street is emptier in the west. */
  const FULLNESS: Record<string, number> = { 'Revere Street': 0.42, 'Shirley Avenue': 0.8, 'Ocean Avenue': 0.7, 'Winthrop Avenue': 0.55, 'North Shore Road': 0.5, 'Bennington Street': 0.6, 'Mountain Avenue': 0.36, 'Washington Avenue': 0.22, 'Malden Street': 0.25, 'Malden Street, one way': 0.65 };
  /** Along the sides where the aerial photo shows parked cars, about as full as it does. */
  const parkMeasured = (road: RoadData, rIdx: number): void => {
    const { effW, oneWay } = getRoadLaneSpec(road);
    // Numbers of their own, so that the rest of the city keeps its cars
    let seed = rIdx * 7919 + 101;
    const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const full = (oneWay ? FULLNESS[`${road.n}, one way`] : undefined) ?? FULLNESS[road.n] ?? (road.p[0][0] < -500 ? 0.45 : 0.75);
    const bay = 6.6;
    besideLanes(road).forEach((wide, k) => {
      if (wide <= 0) return;
      const side = k === 1 ? 1 : -1;
      const [curb, line, offset] = [effW / 2 - 0.14, effW / 2 - wide, effW / 2 - 0.98];
      const open = (x: number, z: number): boolean =>
        !noParkingOnStreet(x, z) && roadGrid.minOtherRoadClearance(x, z, rIdx, (i) => REVERE_CITY.roads[i].n === road.n) > 5.4 && !collider.touches(x, z, 1.4);
      let next = bay / 2;
      let before = false;
      let gone = 0;
      for (let i = 0; i + 1 < road.p.length; i++) {
        const [a, b] = [road.p[i], road.p[i + 1]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        for (; next < gone + len; next += bay) {
          const at = (along: number, off: number): [number, number] => [a[0] + ux * (next - gone + along) - uz * off * side, a[1] + uz * (next - gone + along) + ux * off * side];
          const [x, z] = at(0, offset);
          const free = open(x, z);
          const taken = rand() < full;
          // The bays are marked on Shirley Avenue only
          if (road.n === 'Shirley Avenue' && (free || before)) {
            pushParkingTick(...at(-bay / 2, curb), ...at(-bay / 2, line));
            pushParkingTick(...at(-bay / 2 - 0.5, line), ...at(-bay / 2 + 0.5, line));
          }
          before = free;
          if (free && taken && streetSpots.length < MAX_STREET_CARS) streetSpots.push([x, z, Math.atan2(ux, -uz) + (!oneWay && side < 0 ? Math.PI : 0)]);
        }
        gone += len;
      }
    });
  };

  for (let oi = 0; oi < roadOrder.length && streetSpots.length < MAX_STREET_CARS; oi++) {
    const rIdx = roadOrder[oi];
    const road = REVERE_CITY.roads[rIdx];
    if (road.pk) {
      if (!road.sh) parkMeasured(road, rIdx);
      continue;
    }
    const laneSpec = getRoadLaneSpec(road);
    const effW = laneSpec.effW;
    // Never park in active travel lanes on highways, 3+/4-lane arterials, or multi-lane one-way roads!
    if (laneSpec.lanes >= 3) continue;
    if (laneSpec.oneWay && laneSpec.lanes >= 2 && !laneSpec.hasCurbParking) continue;
    // Narrow streets (<7.8m) have no room for a parking lane without blocking traffic
    if (effW < 7.8) continue;

    const nameLow = road.n.toLowerCase();
    const isBeachBlvd = isBeachBoulevard(road);
    if (road.t === 0 && !laneSpec.hasCurbParking) continue;
    // On arterials (t === 1), only allow curb parking when the road actually has dedicated curb parking lanes
    if (road.t === 1 && !laneSpec.hasCurbParking) continue;

    const isPaintedCorridor =
      laneSpec.hasCurbParking &&
      (isBeachBlvd ||
        nameLow === 'broadway' ||
        nameLow.includes('shirley ave') ||
        nameLow.includes('ocean ave'));

    // Single-side parking on medium local streets (7.8–9.5m); both curbs on wide local streets (>=9.6m) or major2p
    const sides: (1 | -1)[] =
      laneSpec.hasCurbParking || effW >= 9.6 ? [1, -1] : [rIdx % 2 === 0 ? 1 : -1];
    const pts = road.p;

    // Exact parking bay width: on major2p roads the white parking stripe sits at 0.165 * effW from the curb
    const parkingLaneW = isBeachBlvd ? PARKING_LANE : isMeasuredBroadway(road) ? 2.5 : laneSpec.hasCurbParking ? Math.min(2.15, effW * 0.165) : 1.95;
    // Tuck car flush against the granite curb (0.95m from curb edge -> outer wheel ~0.05m from curb, never spilling into travel lane!)
    const offset = effW * 0.5 - Math.min(0.95, parkingLaneW * 0.48);

    for (let i = 0; i < pts.length - 1 && streetSpots.length < MAX_STREET_CARS; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 16) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;

      for (const side of sides) {
        const sideIsEast = nx * side > 0;

        // Keep 10m clear of intersections/crosswalks at both segment ends
        let dist = 10.0 + nextRand() * 2.5;
        const maxDist = len - 10.0;
        while (dist < maxDist && streetSpots.length < MAX_STREET_CARS) {
          const px = a[0] + ux * dist + nx * offset * side;
          const pz = a[1] + uz * dist + nz * offset * side;
          // Also check front & rear bumper positions (±2.2m along road) so bumpers never poke into cross-streets
          const fx = px + ux * 2.2;
          const fz = pz + uz * 2.2;
          const rx = px - ux * 2.2;
          const rz = pz - uz * 2.2;

          if (
            !roadGrid.isNearOtherRoad(px, pz, rIdx, 11.5) &&
            !roadGrid.isNearOtherRoad(fx, fz, rIdx, 9.5) &&
            !roadGrid.isNearOtherRoad(rx, rz, rIdx, 9.5) &&
            !(isBeachBlvd && closedToParking(px, pz)) &&
            !(isMeasuredBroadway(road) && noParkingOnBroadway(px, pz)) &&
            !collider.touches(px, pz, 1.55)
          ) {
            // Paint crisp parallel-parking bay tick marks strictly inside the major2p parking lane
            if (isPaintedCorridor) {
              const curbOff = effW * 0.5 - 0.14;
              const laneOff = effW * 0.5 - parkingLaneW;
              const tickDist = dist - 3.35;
              if (tickDist > 7.5) {
                pushParkingTick(
                  a[0] + ux * tickDist + nx * curbOff * side,
                  a[1] + uz * tickDist + nz * curbOff * side,
                  a[0] + ux * tickDist + nx * laneOff * side,
                  a[1] + uz * tickDist + nz * laneOff * side
                );
                // Short L-corner longitudinal dash aligned right on the outer parking-lane stripe
                pushParkingTick(
                  a[0] + ux * (tickDist - 0.5) + nx * laneOff * side,
                  a[1] + uz * (tickDist - 0.5) + nz * laneOff * side,
                  a[0] + ux * (tickDist + 0.5) + nx * laneOff * side,
                  a[1] + uz * (tickDist + 0.5) + nz * laneOff * side
                );
              }
            }

            // Natural Revere curb occupancy (~72% on beach/commercial corridors, ~55% on residential streets)
            const occ = isBeachBlvd ? (sideIsEast ? 0.62 : 0.5) : isPaintedCorridor ? 0.66 : 0.55;
            if (nextRand() < occ) {
              // On one-way streets, both curbs park facing WITH the one-way traffic direction
              const hdg = Math.atan2(ux, -uz) + (!laneSpec.oneWay && side < 0 ? Math.PI : 0);
              streetSpots.push([px, pz, hdg]);
            }
          }
          // Standard parallel parking bay pitch (~6.9m..9.4m)
          dist += isPaintedCorridor ? 6.9 : 7.6 + nextRand() * 2.2;
        }
      }
    }
  }

  // Render painted Broadway / Beach Blvd parallel parking bay ticks (spatially chunked!)
  if (curbLineBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      curbLineBuf,
      new THREE.MeshStandardMaterial({
        color: 0xe8edf3,
        roughness: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 280, maxDist: 260, receiveShadow: true }
    );
  }

  const allSpots: { x: number; z: number; ang: number; y: number }[] = [
    ...streetSpots.map(([x, z, ang]) => ({ x, z, ang, y: getTerrainHeight(x, z) + 0.14 })),
    // Nobody parks across the engine bays of the Point of Pines fire station
    ...lotCarSpots.filter(([x, z]) => Math.hypot(x - 2221, z + 2260) > 11).map(([x, z, ang]) => ({ x, z, ang, y: getTerrainHeight(x, z) + 0.07 })),
    // Nobody parks on the bank of a cut
    ...drivewayCars.filter(([x, z, ang]) => !crossingAt(x, z) || Math.abs(getTerrainPitchRoll(x, z, ang, 1.9).pitch) + Math.abs(getTerrainPitchRoll(x, z, ang, 1.9).roll) < 0.24).map(([x, z, ang]) => ({ x, z, ang, y: getTerrainHeight(x, z) + 0.05 })),
  ];

  if (allSpots.length === 0) return { parkedCars: [], fleet: null };

  const parkedCars: ParkedCarSpot[] = [];
  const parkedGroup = new THREE.Group();
  parent.add(parkedGroup);
  const fallbackPlacements: InstancedPlacement[] = [];
  const placements: ParkedSpot[] = [];

  for (let i = 0; i < allSpots.length; i++) {
    const sp = allSpots[i];
    if (inBarrier(sp.x, sp.z, 3.3)) continue;
    // Always the same car in the same place, for everybody
    const kind = kindOf(chanceAt(sp.x, sp.z, 1));
    const spec = NPC_CAR_FLEET[kind];
    const paint = paintOf(spec, chanceAt(sp.x, sp.z, 2));
    const slope = getTerrainPitchRoll(sp.x, sp.z, sp.ang, 1.9);
    const placement: ParkedSpot = {
      kind,
      paint,
      x: sp.x,
      y: sp.y,
      z: sp.z,
      rx: slope.pitch,
      ry: -sp.ang,
      rz: -slope.roll,
      sx: 1,
      sy: 1,
      sz: 1,
    };
    placements.push(placement);
    parkedCars.push({
      x: sp.x,
      z: sp.z,
      heading: sp.ang,
      car: spec,
      paint,
      take: () => {
        placement.sx = placement.sy = placement.sz = 0; // in case its model is still loading
        parkedCars.splice(parkedCars.findIndex((c) => c.car === spec && c.x === sp.x && c.z === sp.z), 1);
        chunkMgr.removeInstancesAt(parkedGroup, sp.x, sp.z);
      },
    });

    const sc = spec.shape === 'sedan' ? 0.98 : 1.04;
    const sy = spec.height / 1.55;
    fallbackPlacements.push({
      x: sp.x,
      y: sp.y,
      z: sp.z,
      rx: slope.pitch,
      ry: -sp.ang,
      rz: -slope.roll,
      sx: sc,
      sy,
      sz: sc,
      colorHex: paint,
    });
  }

  // Instant frame-0 procedural fallback group (automatically hidden once real 3D GLB car fleet mounts!)
  const fallbackGroup = new THREE.Group();
  parkedGroup.add(fallbackGroup);
  const { bodyGeom, cabinGeom, wheelsGeom } = createContouredCarGeometry();
  buildChunkedInstancedMesh(
    bodyGeom,
    new THREE.MeshPhysicalMaterial({
      roughness: 0.22,
      metalness: 0.55,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    }),
    fallbackPlacements,
    fallbackGroup,
    chunkMgr,
    { chunkSize: 220, maxDist: 235, shadowDist: 82, castShadow: true, receiveShadow: true, useColors: true }
  );
  buildChunkedInstancedMesh(
    cabinGeom,
    new THREE.MeshPhysicalMaterial({
      color: 0x111a24,
      roughness: 0.08,
      metalness: 0.78,
      clearcoat: 1.0,
    }),
    fallbackPlacements,
    fallbackGroup,
    chunkMgr,
    { chunkSize: 220, maxDist: 235 }
  );
  buildChunkedInstancedMesh(
    wheelsGeom,
    new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.88 }),
    fallbackPlacements,
    fallbackGroup,
    chunkMgr,
    { chunkSize: 220, maxDist: 200 }
  );

  // The real models take their places as soon as they are here
  return { parkedCars, fleet: new ParkedFleet(placements, parkedGroup, fallbackGroup, chunkMgr) };
}

/** A number from 0 to 1 that belongs to a place. */
function chanceAt(x: number, z: number, salt: number): number {
  const v = Math.sin(Math.round(x * 4) * 12.9898 + Math.round(z * 4) * 78.233 + salt * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Multi-card alpha-cutout organic bush geometry (zero blocky dodecahedrons!).
 */
function buildLeafyBushGeometry(): THREE.BufferGeometry {
  const buf = createBuffers();
  const card = new THREE.PlaneGeometry(1.35, 1.12);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const center = new THREE.Vector3(0, 0.35, 0);

  const specs: [number, number, number, number, number, number][] = [
    [0, 0.48, 0, 0.15, 0.0, 1.0],
    [0, 0.48, 0, -0.15, Math.PI / 3, 1.0],
    [0, 0.48, 0, 0.18, (Math.PI * 2) / 3, 0.96],
    [0.24, 0.42, 0.16, 0.45, 0.5, 0.85],
    [-0.24, 0.42, -0.16, -0.45, 2.2, 0.85],
    [0, 0.72, 0, 1.25, 0.9, 0.88],
  ];
  for (const [x, y, z, rx, ry, sc] of specs) {
    e.set(rx, ry, 0);
    q.setFromEuler(e);
    p.set(x, y, z);
    s.set(sc, sc, sc);
    m.compose(p, q, s);
    appendGeometryToBuffers(buf, card, m, center);
  }
  return finalizeGeometry(buf);
}

/**
 * Adds authentic Northeast Revere residential yard details: asphalt driveways,
 * white picket & wood privacy fences, and leafy green front-yard shrubs — strictly audited
 * against RoadClearanceGrid so ZERO fences, bushes, or driveways intrude into roads!
 */
/** Ordinary homes, drawn by revereHouses.ts together with their yards and fences. */
export const isPlainBlock = (b: BuildingData): boolean => (isPhotoBlock(b) || (isBlock(b) && !isHouse(b))) && !isBespokeStandaloneBrand(b) && !isHeroLandmarkFootprint(b);
export const isPlainHouse = (b: BuildingData): boolean => isHouse(b) && !isPhotoBlock(b) && !isBespokeStandaloneBrand(b) && !isHeroLandmarkFootprint(b);

function buildResidentialYards(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  foliageTex: THREE.CanvasTexture,
  flowerBushTex: THREE.CanvasTexture,
  chunkMgr: SpatialChunkManager,
  wind: { value: number }
): void {
  const driveSpots: [number, number, number, number, number][] = [];
  const fenceSpots: [number, number, number, number, number][] = [];
  /** x, z, size, and how far the ground is filled up there. */
  const bushSpots: [number, number, number, number?, string?][] = [];
  const flowerSpots: [number, number, number][] = [];

  for (let i = 0; i < REVERE_CITY.buildings.length; i++) {
    const b = REVERE_CITY.buildings[i];
    const arch = b.a ?? 3;
    if (arch !== 2 && arch !== 3 && arch !== 4 && arch !== 7) continue;
    // Blocks and landmarks matched to photos have no made-up shrubs, yard fence or driveway
    if (!b.ob || isPlainHouse(b) || isPhotoBlock(b) || isHeroLandmarkFootprint(b)) continue;
    const [cx, cz, ux, uz, hl, hw] = b.ob;
    const vx = -uz;
    const vz = ux;
    const fx = b.f !== undefined ? Math.sin(b.f) : vx;
    const fz = b.f !== undefined ? Math.cos(b.f) : vz;
    const vDot = vx * fx + vz * fz;
    const uDot = ux * fx + uz * fz;
    let fnx = vx, fnz = vz, ftx = ux, ftz = uz, fHalf = hw, sHalf = hl;
    if (Math.abs(uDot) > Math.abs(vDot)) {
      const s = uDot >= 0 ? 1 : -1;
      fnx = ux * s; fnz = uz * s; ftx = -vz * s; ftz = vx * s; fHalf = hl; sHalf = hw;
    } else if (vDot < 0) {
      fnx = -vx; fnz = -vz; ftx = -ux; ftz = -uz;
    }
    const rotY = Math.atan2(ftx, ftz);

    // Lush summer front-yard, corner & side-yard leafy shrubs strictly outside roads & buildings
    if (bushSpots.length < 4200) {
      for (const side of [-0.72, 0.72]) {
        const bx = cx + fnx * (fHalf + 0.78) + ftx * (sHalf * side);
        const bz = cz + fnz * (fHalf + 0.78) + ftz * (sHalf * side);
        if (roadGrid.minCurbClearance(bx, bz) < 2.0) continue;
        if (collider.touches(bx, bz, 0.25)) continue;
        bushSpots.push([bx, bz, 0.78 + ((i * 13 + (side > 0 ? 3 : 0)) % 7) * 0.09]);
      }
      // Side-yard privacy shrubs / hedges between neighboring Revere houses
      if (i % 2 === 0 && bushSpots.length < 4200) {
        const sSign = i % 4 === 0 ? 1 : -1;
        const sx = cx + ftx * (sHalf + 0.85) * sSign + fnx * (fHalf * 0.22);
        const sz = cz + ftz * (sHalf + 0.85) * sSign + fnz * (fHalf * 0.22);
        if (roadGrid.minCurbClearance(sx, sz) >= 2.2 && !collider.touches(sx, sz, 0.28)) {
          bushSpots.push([sx, sz, 0.92 + ((i * 17) % 6) * 0.11]);
        }
      }
    }

    // Summer flowering perennials & hydrangea shrubs along front porches & yards
    if (flowerSpots.length < 1500 && i % 2 === 1) {
      const fSide = i % 4 === 1 ? -0.38 : 0.38;
      const flx = cx + fnx * (fHalf + 1.05) + ftx * (sHalf * fSide);
      const flz = cz + fnz * (fHalf + 1.05) + ftz * (sHalf * fSide);
      if (roadGrid.minCurbClearance(flx, flz) >= 2.0 && !collider.touches(flx, flz, 0.22)) {
        flowerSpots.push([flx, flz, 0.68 + ((i * 19) % 6) * 0.08]);
      }
    }

    // Asphalt driveway apron strictly between house and sidewalk (never jutting into road asphalt!)
    if (driveSpots.length < 900 && (arch === 7 || i % 4 === 0)) {
      const side = i % 2 === 0 ? 1 : -1;
      const dLen = Math.min(7.5, fHalf * 1.2 + 2.2);
      const dx = cx + ftx * (sHalf + 1.85) * side + fnx * (fHalf * 0.45);
      const dz = cz + ftz * (sHalf + 1.85) * side + fnz * (fHalf * 0.45);
      const tipX = dx + fnx * (dLen * 0.5);
      const tipZ = dz + fnz * (dLen * 0.5);
      if (
        roadGrid.minCurbClearance(dx, dz) >= 2.0 &&
        roadGrid.minCurbClearance(tipX, tipZ) >= 1.55 &&
        !collider.touches(dx, dz, 1.2)
      ) {
        driveSpots.push([dx, dz, Math.atan2(fnx, fnz), 2.9, dLen]);
      }
    }

    // Front white picket or cedar fence — verify center AND both endpoints are well clear of sidewalks/roads!
    if (fenceSpots.length < 850 && i % 3 === 0) {
      const isWhite = arch === 4 || i % 2 === 0 ? 1 : 0;
      const fLen = Math.min(7.8, sHalf * 1.45);
      const fcx = cx + fnx * (fHalf + 2.8);
      const fcz = cz + fnz * (fHalf + 2.8);
      const e0x = fcx - ftx * (fLen * 0.5), e0z = fcz - ftz * (fLen * 0.5);
      const e1x = fcx + ftx * (fLen * 0.5), e1z = fcz + ftz * (fLen * 0.5);
      if (
        roadGrid.minCurbClearance(fcx, fcz) >= 2.1 &&
        roadGrid.minCurbClearance(e0x, e0z) >= 2.0 &&
        roadGrid.minCurbClearance(e1x, e1z) >= 2.0 &&
        !collider.touches(fcx, fcz, 0.35)
      ) {
        fenceSpots.push([fcx, fcz, rotY, fLen, isWhite]);
      }
    }
  }

  bushSpots.push(...houseShrubs, ...schoolShrubs());

  if (driveSpots.length > 0) {
    const driveBuf = createBuffers();
    for (const [x, z, rot, w, l] of driveSpots) {
      const fx = Math.sin(rot);
      const fz = Math.cos(rot);
      const rx = fz;
      const rz = -fx;
      const hw = w * 0.5;
      const hl = l * 0.5;
      const p0x = x - rx * hw - fx * hl, p0z = z - rz * hw - fz * hl;
      const p1x = x + rx * hw - fx * hl, p1z = z + rz * hw - fz * hl;
      const p2x = x + rx * hw + fx * hl, p2z = z + rz * hw + fz * hl;
      const p3x = x - rx * hw + fx * hl, p3z = z - rz * hw + fz * hl;
      const base = driveBuf.positions.length / 3;
      driveBuf.positions.push(
        p0x, getTerrainHeight(p0x, p0z) + 0.055, p0z,
        p1x, getTerrainHeight(p1x, p1z) + 0.055, p1z,
        p2x, getTerrainHeight(p2x, p2z) + 0.055, p2z,
        p3x, getTerrainHeight(p3x, p3z) + 0.055, p3z
      );
      driveBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      driveBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      driveBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    buildChunkedBufferMeshes(
      driveBuf,
      new THREE.MeshStandardMaterial({
        color: 0x3b4048,
        roughness: 0.92,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, fixWinding: true, maxDist: 280, receiveShadow: true }
    );
  }

  if (fenceSpots.length > 0) {
    const picketBuf = createBuffers();
    const picketPostBuf = createBuffers();
    const cedarSpots: [number, number, number, number][] = [];

    for (const [x, z, rot, len, isWhite] of fenceSpots) {
      if (isWhite === 1) {
        const tx = Math.sin(rot);
        const tz = Math.cos(rot);
        const nx = -tz;
        const nz = tx;
        const half = len * 0.5;
        const ax = x - tx * half;
        const az = z - tz * half;
        const bx = x + tx * half;
        const bz = z + tz * half;
        const ya = getTerrainHeight(ax, az);
        const yb = getTerrainHeight(bx, bz);
        const h = 0.96;
        appendQuad(
          picketBuf,
          [ax, ya + 0.02, az],
          [bx, yb + 0.02, bz],
          [bx, yb + h, bz],
          [ax, ya + h, az],
          Math.max(1, len / 1.35),
          1
        );
        appendOrientedBox(picketPostBuf, ax, ya - 0.15, az, tx, tz, nx, nz, 0.11, h + 0.21, 0.11);
        appendOrientedBox(picketPostBuf, bx, yb - 0.15, bz, tx, tz, nx, nz, 0.11, h + 0.21, 0.11);
      } else {
        cedarSpots.push([x, z, rot, len]);
      }
    }

    if (picketBuf.indices.length > 0) {
      const picketTex = createWoodPicketFenceTexture();
      buildChunkedBufferMeshes(
        picketBuf,
        new THREE.MeshStandardMaterial({
          map: picketTex,
          alphaTest: 0.4,
          side: THREE.DoubleSide,
          roughness: 0.82,
          metalness: 0.02,
        }),
        parent,
        chunkMgr,
        finalizeGeometry,
        { chunkSize: 360, maxDist: 220, receiveShadow: true }
      );
      buildChunkedBufferMeshes(
        picketPostBuf,
        new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.8 }),
        parent,
        chunkMgr,
        finalizeGeometry,
        { chunkSize: 360, fixWinding: true, maxDist: 220, receiveShadow: true }
      );
    }

    if (cedarSpots.length > 0) {
      buildChunkedInstancedMesh(
        new THREE.BoxGeometry(0.14, 1.0, 1.0),
        new THREE.MeshStandardMaterial({ color: 0x8f775d, roughness: 0.88 }),
        cedarSpots.map(([x, z, rot, len]) => ({
          x,
          y: getTerrainHeight(x, z) + 0.58,
          z,
          ry: rot,
          sx: 1,
          sy: 1.54,
          sz: len,
        })),
        parent,
        chunkMgr,
        { chunkSize: 360, maxDist: 220, receiveShadow: true }
      );
    }
  }

  // Revere Beach Blvd promenade coastal flower & shrub beds (matches real August Mapillary street view!)
  for (let z = -2200; z <= 2200 && flowerSpots.length < 1800; z += 36) {
    const px = getCoastXAtZ(z) - 44.2;
    if (roadGrid.minCurbClearance(px, z) < 1.6) continue;
    if (collider.touches(px, z, 0.4)) continue;
    flowerSpots.push([px, z, 0.76]);
    flowerSpots.push([px, z + 1.4, 0.68]);
  }

  const bushGeom = buildLeafyBushGeometry();
  const bushMat = grows(new THREE.MeshStandardMaterial({
    map: foliageTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    color: 0xffffff,
    roughness: 0.82,
  }));
  attachWindSway(bushMat, wind, 0.02, 0.9);
  let bareTex: THREE.CanvasTexture | null = null;
  const dressBushes = (): void => {
    bushMat.map = season() === 'winter' ? (bareTex ??= bareShrub()) : foliageTex;
  };
  dressBushes();
  onSeason(dressBushes);
  if (bushSpots.length > 0) {
    const bushPalette = [0x6ea858, 0x7cb864, 0x5c9648, 0x86c26b, 0x64a04f];
    // The picture has green leaves, so another color has to take out their green. About as dark as the green ones, which are tinted too
    const leaf = new THREE.Color(0x508c36);
    const dye = (color: string): number => {
      const c = new THREE.Color(color);
      const by = [c.r / leaf.r, c.g / leaf.g, c.b / leaf.b];
      const k = Math.max(1, ...by) ** 0.75;
      return c.setRGB(...(by.map((v) => Math.min(1, v / k) * 0.4) as [number, number, number])).getHex();
    };
    buildChunkedInstancedMesh(
      bushGeom,
      bushMat,
      bushSpots.map(([x, z, sc, up = 0, color], i) => ({
        x,
        y: getTerrainHeight(x, z) - 0.08 + up,
        z,
        ry: i * 1.1,
        sx: sc * 1.22,
        sy: sc * 0.96,
        sz: sc * 1.22,
        colorHex: color ? dye(color) : bushPalette[i % bushPalette.length],
      })),
      parent,
      chunkMgr,
      { chunkSize: 320, maxDist: 220, receiveShadow: true, useColors: true }
    );
  }

  if (flowerSpots.length > 0) {
    const flowers = new THREE.Group();
    parent.add(flowers);
    inSeason(flowers, ['spring', 'summer', 'fall']);
    // Classic New England summer garden palette: blue/lavender hydrangea, pink rose, warm daylily, crisp white
    const flowerPalette = [0xcbe4ff, 0xffd1e0, 0xffe4b8, 0xf2f7ef, 0xd9ccff, 0xc8f0c8];
    const flowerMat = new THREE.MeshStandardMaterial({
      map: flowerBushTex,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      color: 0xffffff,
      roughness: 0.80,
    });
    attachWindSway(flowerMat, wind, 0.02, 0.9);
    buildChunkedInstancedMesh(
      bushGeom,
      flowerMat,
      flowerSpots.map(([x, z, sc], i) => ({
        x,
        y: getTerrainHeight(x, z) - 0.08,
        z,
        ry: i * 1.7,
        sx: sc * 1.12,
        sy: sc * 0.88,
        sz: sc * 1.12,
        colorHex: flowerPalette[i % flowerPalette.length],
      })),
      flowers,
      chunkMgr,
      { chunkSize: 320, maxDist: 175, receiveShadow: true, useColors: true }
    );
  }
}

async function buildStreetlights(
  parent: THREE.Group,
  lampGlowMaterial: THREE.MeshBasicMaterial,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  /** Lamps built elsewhere, in parking lots and over ball courts. */
  others: Lamp[]
): Promise<void> {
  const beachLampPositions: [number, number, number][] = [];
  const arterialLampPositions: [number, number, number][] = [];

  for (const road of REVERE_CITY.roads) {
    await breathe();
    const pts = road.p;
    const halfW = getEffectiveRoadWidth(road) * 0.5;
    let accum = 0;

    if (road.t <= 1) {
      const spacing = road.t === 0 ? 50 : 40;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0];
        const az = pts[i][1];
        const bx = pts[i + 1][0];
        const bz = pts[i + 1][1];
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 1) continue;
        const nx = -dz / len;
        const nz = dx / len;
        const offset = halfW + 1.5;

        let d = spacing - (accum % spacing);
        while (d < len && beachLampPositions.length + arterialLampPositions.length < 860) {
          const t = d / len;
          const totalPlaced = beachLampPositions.length + arterialLampPositions.length;
          // Between the two directions of a highway there is often no room for one, so it goes on the outside
          const spots = (road.sh ? [-1, 1] : [totalPlaced % 2 === 0 ? 1 : -1]).map((side) => ({ side, lx: ax + dx * t + nx * offset * side, lz: az + dz * t + nz * offset * side }));
          const spot = spots.find(({ lx, lz }) => roadGrid.minCurbClearance(lx, lz) >= 0.7 && !collider.touches(lx, lz, 0.6));
          if (spot) {
            const { side, lx, lz } = spot;
            const inX = -nx * side;
            const inZ = -nz * side;
            const armRotY = Math.atan2(inX, inZ);
            // Ornate Victorian coastal lamps belong STRICTLY along Revere Beach Blvd / Ocean Ave waterfront!
            const isRevereBeachPromenade =
              lx >= getCoastXAtZ(lz) - 115 && lz >= -1650 && lz <= 1650;
            if (isRevereBeachPromenade) {
              beachLampPositions.push([lx, lz, armRotY]);
            } else if (!hasWoodenPoles(road)) {
              arterialLampPositions.push([lx, lz, armRotY]);
            }
          }
          d += spacing;
        }
        accum += len;
      }
    }
  }

  const { lights: woodenPoleLights } = await buildUtilityPoles(parent, roadGrid, collider, chunkMgr, lampGlowMaterial, cornerRamps);

  // 1. Inland Arterials & Broadway: Authentic Massachusetts galvanized steel cantilevered cobra-head street poles
  if (arterialLampPositions.length > 0) {
    const poleBuf = createBuffers();
    const idMat = new THREE.Matrix4();
    const baseCyl = new THREE.CylinderGeometry(0.17, 0.22, 0.72, 8);
    baseCyl.translate(0, 0.36, 0);
    appendGeometryToBuffers(poleBuf, baseCyl, idMat);
    baseCyl.dispose();

    const shaft = new THREE.CylinderGeometry(0.082, 0.138, 7.6, 8);
    shaft.translate(0, 4.0, 0);
    appendGeometryToBuffers(poleBuf, shaft, idMat);
    shaft.dispose();

    const arm1 = new THREE.CylinderGeometry(0.048, 0.06, 1.45, 6);
    arm1.rotateX(Math.PI * 0.36);
    arm1.translate(0, 7.72, 0.65);
    appendGeometryToBuffers(poleBuf, arm1, idMat);
    arm1.dispose();

    const arm2 = new THREE.CylinderGeometry(0.042, 0.048, 1.2, 6);
    arm2.rotateX(Math.PI * 0.46);
    arm2.translate(0, 8.1, 1.72);
    appendGeometryToBuffers(poleBuf, arm2, idMat);
    arm2.dispose();

    const hood = new THREE.BoxGeometry(0.38, 0.14, 0.92);
    hood.translate(0, 8.2, 2.42);
    appendGeometryToBuffers(poleBuf, hood, idMat);
    hood.dispose();

    const poleGeom = finalizeGeometry(poleBuf);
    const lensGeom = new THREE.BoxGeometry(0.28, 0.06, 0.56);
    lensGeom.translate(0, 8.11, 2.44);

    buildChunkedInstancedMesh(
      poleGeom,
      new THREE.MeshStandardMaterial({ color: 0x7c8691, roughness: 0.38, metalness: 0.72 }),
      arterialLampPositions.map(([x, z, ang]) => ({
        x,
        y: standAt(x, z, roadGrid) - 0.14,
        z,
        ry: ang,
      })),
      parent,
      chunkMgr,
      { chunkSize: 340, maxDist: 420, castShadow: true, shadowDist: 120 }
    );
    buildChunkedInstancedMesh(
      lensGeom,
      lampGlowMaterial,
      arterialLampPositions.map(([x, z, ang]) => ({
        x,
        y: standAt(x, z, roadGrid) - 0.14,
        z,
        ry: ang,
      })),
      parent,
      chunkMgr,
      { chunkSize: 340, maxDist: 460 }
    );
  }

  // 2. Revere Beach Coastal Promenade ONLY: Ornate Victorian cast-iron coastal lamps (street_lamp_01.glb)
  if (beachLampPositions.length > 0) {
    const beachFallback = new THREE.Group();
    parent.add(beachFallback);
    const bPole = new THREE.CylinderGeometry(0.09, 0.16, 6.4, 8);
    bPole.translate(0, 3.2, 0);
    buildChunkedInstancedMesh(
      bPole,
      new THREE.MeshStandardMaterial({ color: 0x252d36, roughness: 0.48, metalness: 0.7 }),
      beachLampPositions.map(([x, z, ang]) => ({
        x,
        y: standAt(x, z, roadGrid) - 0.1,
        z,
        ry: ang,
      })),
      beachFallback,
      chunkMgr,
      { chunkSize: 340, maxDist: 420 }
    );
    // A plain pole throws the shadow of the ornate one
    buildChunkedShadows(bPole, beachLampPositions.map(([x, z]) => ({ x, y: standAt(x, z, roadGrid) - 0.1, z })), parent, chunkMgr, { chunkSize: 180, maxDist: 120 });

    const beachLens = new THREE.SphereGeometry(0.22, 8, 6);
    beachLens.translate(0, 6.75, 0);
    buildChunkedInstancedMesh(
      beachLens,
      lampGlowMaterial,
      beachLampPositions.map(([x, z, ang]) => ({
        x,
        y: standAt(x, z, roadGrid) - 0.1,
        z,
        ry: ang,
      })),
      parent,
      chunkMgr,
      { chunkSize: 340, maxDist: 460 }
    );

    upgradeInstancedGltfProp(
      './assets/polyhaven/models/street_lamp_01.glb',
      7.2,
      beachLampPositions.map(([x, z, ang]) => ({
        x,
        y: standAt(x, z, roadGrid) - 0.1,
        z,
        rotY: ang,
      })),
      parent,
      [beachFallback],
      chunkMgr,
      { chunkSize: 180, maxDist: 180 }
    );
  }

  // Arms reach out over the street; the lamps on the beach stand straight
  const over = ([x, z, ang]: [number, number, number]): Lamp => ({ x: x + Math.sin(ang) * 2.4, z: z + Math.cos(ang) * 2.4, y: standAt(x, z, roadGrid), top: 8.1, power: 1 });
  const beach = beachLampPositions.map(([x, z]): Lamp => ({ x, z, y: standAt(x, z, roadGrid), top: 6.7, power: 0.85 }));
  const slim = suffolkLamps().map(([x, z]): Lamp => ({ x, z, y: getTerrainHeight(x, z), top: 7.6, power: 0.9 }));
  for (const [x, z] of [...arterialLampPositions, ...beachLampPositions]) notePost(x, z, 0.16);
  layLampLight([...arterialLampPositions.map(over), ...woodenPoleLights.map(over), ...beach, ...slim, ...others], parent);
}

/**
 * Adds spatially chunked hero street clutter along Revere Beach, Broadway, and major arteries:
 * Revere Beach elevated lifeguard towers, MBTA glass bus shelters, USPS blue mailboxes,
 * and street trash receptacles (all verified clear of roads & buildings).
 */
function buildHeroStreetClutter(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager
): void {
  const metalBuf = createBuffers();
  const whiteWoodBuf = createBuffers();
  const redAccentBuf = createBuffers();
  const blueMailBuf = createBuffers();
  const glassBuf = createBuffers();

  const mat4 = new THREE.Matrix4();
  const rot4 = new THREE.Matrix4();
  const trans4 = new THREE.Matrix4();
  const part4 = new THREE.Matrix4();
  const addBox = (
    buf: ReturnType<typeof createBuffers>,
    w: number,
    h: number,
    d: number,
    lx: number,
    ly: number,
    lz: number,
    wx: number,
    wz: number,
    yaw: number
  ) => {
    const g = new THREE.BoxGeometry(w, h, d);
    part4.makeTranslation(lx, ly, lz);
    rot4.makeRotationY(yaw);
    trans4.makeTranslation(wx, getTerrainHeight(wx, wz), wz);
    mat4.copy(trans4).multiply(rot4).multiply(part4);
    appendGeometryToBuffers(buf, g, mat4);
    g.dispose();
  };

  // 1. Revere Beach Lifeguard Towers along the sandy shoreline
  for (let z = -1480; z <= 1480; z += 250) {
    const lx = getCoastXAtZ(z) - 21;
    if (isOceanCoordinate(lx, z)) continue;
    const yaw = -Math.PI * 0.5; // face ocean (+X)
    // 4 stilted wooden legs + cross bracing
    for (const sx of [-0.95, 0.95]) {
      for (const sz of [-0.95, 0.95]) {
        addBox(whiteWoodBuf, 0.14, 2.35, 0.14, sx, 1.18, sz, lx, z, yaw);
      }
    }
    // Elevated deck + railing + seat + ladder
    addBox(whiteWoodBuf, 2.3, 0.14, 2.3, 0, 2.28, 0, lx, z, yaw);
    addBox(whiteWoodBuf, 2.3, 0.85, 0.1, 0, 2.75, 1.1, lx, z, yaw);
    addBox(whiteWoodBuf, 0.1, 0.85, 2.3, -1.1, 2.75, 0, lx, z, yaw);
    addBox(whiteWoodBuf, 0.1, 0.85, 2.3, 1.1, 2.75, 0, lx, z, yaw);
    // Corner roof posts + red rescue pitched roof + rescue buoy box
    for (const sx of [-1.05, 1.05]) {
      for (const sz of [-1.05, 1.05]) {
        addBox(whiteWoodBuf, 0.1, 1.85, 0.1, sx, 3.25, sz, lx, z, yaw);
      }
    }
    addBox(redAccentBuf, 2.65, 0.22, 2.65, 0, 4.24, 0, lx, z, yaw);
    addBox(redAccentBuf, 0.95, 0.26, 0.12, 0, 2.68, -1.14, lx, z, yaw);
    collider.add({
      minX: lx - 1.2,
      maxX: lx + 1.2,
      minZ: z - 1.2,
      maxZ: z + 1.2,
      pts: [
        [lx - 1.2, z - 1.2],
        [lx + 1.2, z - 1.2],
        [lx + 1.2, z + 1.2],
        [lx - 1.2, z + 1.2],
      ],
      of: 'wood',
    });
  }

  // 2. MBTA Glass Bus Shelters, USPS Blue Mailboxes & Trash Bins along major sidewalks
  const placed: [number, number][] = [];
  const tooClose = (x: number, z: number, minD: number): boolean => {
    const d2 = minD * minD;
    for (let i = 0; i < placed.length; i++) {
      const dx = placed[i][0] - x;
      const dz = placed[i][1] - z;
      if (dx * dx + dz * dz < d2) return true;
    }
    return false;
  };

  for (const r of REVERE_CITY.roads) {
    if (r.t > 1 || r.p.length < 3) continue;
    const isHeroCorridor = /broadway|revere beach|beach st|squire|north shore/i.test(r.n || '');
    if (!isHeroCorridor) continue;
    const hw = getEffectiveRoadWidth(r) * 0.5;
    let distAcc = 45;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i];
      const b = r.p[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 8) continue;
      distAcc += segLen;
      if (distAcc < 95) continue;
      distAcc = 0;

      const tx = dx / segLen;
      const tz = dz / segLen;
      const nx = -tz;
      const nz = tx;
      const side = i % 2 === 0 ? 1 : -1;
      const offset = hw + 2.05;
      const px = a[0] + dx * 0.5 + nx * side * offset;
      const pz = a[1] + dz * 0.5 + nz * side * offset;

      if (isOceanCoordinate(px, pz)) continue;
      if (roadGrid.minCurbClearance(px, pz) < 1.35) continue;
      if (collider.touches(px, pz, 1.6)) continue;
      if (tooClose(px, pz, 58)) continue;

      const yaw = Math.atan2(tx, tz) + (side > 0 ? 0 : Math.PI);
      placed.push([px, pz]);

      if (placed.length % 3 === 0) {
        // MBTA Bus Shelter (dark steel frame + glass back/sides + sloped canopy + bench)
        busShelters.push({ x: px, z: pz, heading: Math.PI - yaw });
        addBox(metalBuf, 0.1, 2.4, 0.1, -1.65, 1.44, -0.55, px, pz, yaw);
        addBox(metalBuf, 0.1, 2.4, 0.1, 1.65, 1.44, -0.55, px, pz, yaw);
        addBox(metalBuf, 0.1, 2.35, 0.1, -1.65, 1.42, 0.55, px, pz, yaw);
        addBox(metalBuf, 0.1, 2.35, 0.1, 1.65, 1.42, 0.55, px, pz, yaw);
        addBox(metalBuf, 3.6, 0.14, 1.45, 0, 2.66, 0, px, pz, yaw);
        // Bench inside shelter
        addBox(metalBuf, 2.2, 0.08, 0.44, 0, 0.72, -0.18, px, pz, yaw);
        addBox(metalBuf, 0.08, 0.46, 0.36, -0.9, 0.47, -0.18, px, pz, yaw);
        addBox(metalBuf, 0.08, 0.46, 0.36, 0.9, 0.47, -0.18, px, pz, yaw);
        // Tinted glass walls
        addBox(glassBuf, 3.2, 2.05, 0.05, 0, 1.48, -0.55, px, pz, yaw);
        addBox(glassBuf, 0.05, 2.05, 1.05, -1.65, 1.48, 0, px, pz, yaw);
        // Blue MBTA header stripe
        addBox(blueMailBuf, 3.55, 0.16, 0.12, 0, 2.52, 0.68, px, pz, yaw);
        collider.add({
          minX: px - 0.85,
          maxX: px + 0.85,
          minZ: pz - 0.85,
          maxZ: pz + 0.85,
          pts: [
            [px - 0.85, pz - 0.85],
            [px + 0.85, pz - 0.85],
            [px + 0.85, pz + 0.85],
            [px - 0.85, pz + 0.85],
          ],
          of: 'fence',
        });
      } else if (placed.length % 3 === 1) {
        // USPS Blue Collection Mailbox
        addBox(blueMailBuf, 0.58, 0.96, 0.56, 0, 0.92, 0, px, pz, yaw);
        addBox(blueMailBuf, 0.56, 0.18, 0.54, 0, 1.44, 0, px, pz, yaw);
        for (const sx of [-0.22, 0.22]) {
          for (const sz of [-0.22, 0.22]) {
            addBox(metalBuf, 0.06, 0.24, 0.06, sx, 0.36, sz, px, pz, yaw);
          }
        }
        addBox(whiteWoodBuf, 0.46, 0.16, 0.04, 0, 1.08, 0.29, px, pz, yaw);
      } else {
        // Dark ribbed street trash receptacle
        addBox(metalBuf, 0.56, 0.92, 0.56, 0, 0.70, 0, px, pz, yaw);
        addBox(metalBuf, 0.62, 0.14, 0.62, 0, 1.20, 0, px, pz, yaw);
      }
    }
  }

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x262d36,
    roughness: 0.45,
    metalness: 0.68,
  });
  const whiteWoodMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.72,
    metalness: 0.05,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xc81e2b,
    roughness: 0.46,
    metalness: 0.12,
  });
  const blueMat = new THREE.MeshStandardMaterial({
    color: 0x18488a,
    roughness: 0.36,
    metalness: 0.38,
  });
  const shelterGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xaad4e8,
    roughness: 0.08,
    metalness: 0.15,
    transparent: true,
    opacity: 0.46,
    clearcoat: 1.0,
  });

  const opts = { chunkSize: 320, maxDist: 280, shadowDist: 85, castShadow: true, receiveShadow: true };
  if (metalBuf.positions.length > 0) {
    buildChunkedBufferMeshes(metalBuf, metalMat, parent, chunkMgr, finalizeGeometry, opts);
  }
  if (whiteWoodBuf.positions.length > 0) {
    buildChunkedBufferMeshes(whiteWoodBuf, whiteWoodMat, parent, chunkMgr, finalizeGeometry, opts);
  }
  if (redAccentBuf.positions.length > 0) {
    buildChunkedBufferMeshes(redAccentBuf, redMat, parent, chunkMgr, finalizeGeometry, opts);
  }
  if (blueMailBuf.positions.length > 0) {
    buildChunkedBufferMeshes(blueMailBuf, blueMat, parent, chunkMgr, finalizeGeometry, opts);
  }
  if (glassBuf.positions.length > 0) {
    buildChunkedBufferMeshes(glassBuf, shelterGlassMat, parent, chunkMgr, finalizeGeometry, {
      chunkSize: 320,
      maxDist: 260,
      castShadow: false,
      receiveShadow: false,
    });
  }
}

/**
 * Renders all 402 audited real Revere fenced-off areas & barriers from OpenStreetMap
 * (MBTA Blue Line corridor, schools, athletic fields/stadiums, playgrounds, dog parks,
 * cemeteries, Suffolk Downs construction zones, industrial yards, retaining walls & guardrails)
 * in 7 batched draw calls and registers every segment as a solid vehicle collider.
 */
async function buildAuditedFencesAndBarriers(
  parent: THREE.Group,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  isInsideRailEnvelope?: (x: number, z: number) => boolean
): Promise<void> {
  const fences = REVERE_CITY.fences;
  if (!fences || fences.length === 0) return;

  const chainBuf = createBuffers();
  const constBuf = createBuffers();
  const ironBuf = createBuffers();
  const wallBuf = createBuffers();
  const railBuf = createBuffers();
  const steelPostBuf = createBuffers();
  const ironPostBuf = createBuffers();

  for (const f of fences) {
    await breathe();
    const pts = f.p;
    // Playgrounds draw their own fence, with gates
    if (pts.length < 2 || isPlaygroundFence(pts) || isFieldOutline(pts) || isOldSiteFence(pts)) continue;
    const kind = f.k;
    // The map still has the fence from when the Point of Pines fire station was being built
    if (kind === 2 && Math.hypot(pts[0][0] - 2228, pts[0][1] + 2275) < 40) continue;
    const h = Math.max(0.75, f.h || 2.0);
    const postSpacing = kind === 5 ? 2.8 : kind === 3 ? 3.2 : 3.8;

    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.25) continue;

      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;

      // Keep all 12 playable Revere basketball courts & 8 tennis courts open for pedestrian walk-in access
      if (
        (kind === 0 || kind === 1) &&
        (isNearBasketballCourt(mx, mz, 7.5) || isNearTennisCourt(mx, mz, 5.5))
      ) {
        continue;
      }

      if ((kind === 0 || kind === 1) && cutsPlayground(ax, az, bx, bz)) continue;

      // Keep MBTA Blue Line double tracks and all 4 station platforms clear of misaligned OSM corridor fences
      if (isInsideRailEnvelope && (isInsideRailEnvelope(mx, mz) || isInsideRailEnvelope(ax, az) || isInsideRailEnvelope(bx, bz))) {
        continue;
      }

      // The map also draws a few fences right on the commuter rail's tracks
      if (onCommuterTracks(mx, mz) || onCommuterTracks(ax, az) || onCommuterTracks(bx, bz)) continue;
      // The outline of the football field is no fence
      if (onStadium(mx, mz)) continue;
      // The building sites and the amphitheater at Suffolk Downs have their own
      if (onSuffolkSite(mx, mz, 5)) continue;

      // Register solid physical barrier collision (verified >= +1.25m clear of all road curbs)
      const overWater = kind !== 4 && isWater(mx, mz);
      if (!overWater) collider.addBarrierSegment(ax, az, bx, bz, undefined, undefined, kind === 4 ? 'brick' : kind === 5 ? 'rail' : 'fence');

      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;

      const subN = Math.max(1, Math.ceil(len / 10));
      for (let sub = 0; sub < subN; sub++) {
        const f0 = sub / subN;
        const f1 = (sub + 1) / subN;
        const sax = ax + dx * f0;
        const saz = az + dz * f0;
        const sbx = ax + dx * f1;
        const sbz = az + dz * f1;
        const smx = (sax + sbx) * 0.5;
        const smz = (saz + sbz) * 0.5;
        const subLen = len / subN;
        // Fences stop at the water's edge
        if (kind !== 4 && isWater(smx, smz)) continue;
        const ya = getTerrainHeight(sax, saz);
        const yb = getTerrainHeight(sbx, sbz);
        const ym = getTerrainHeight(smx, smz);

        if (kind === 0 || kind === 1) {
          // Galvanized chain-link fence (k=0 standard 2.0-2.2m, k=1 tall 3.4m athletic/stadium)
          appendQuad(
            chainBuf,
            [sax, ya + 0.02, saz],
            [sbx, yb + 0.02, sbz],
            [sbx, yb + h, sbz],
            [sax, ya + h, saz],
            Math.max(1, subLen / 2.2),
            1
          );
          if (kind === 1) {
            // Mid-height steel stabilizer rail on tall athletic/stadium fences
            appendOrientedBox(steelPostBuf, smx, ym + h * 0.52, smz, tx, tz, nx, nz, subLen, 0.07, 0.07);
          }
        } else if (kind === 2) {
          // Construction site dark-green privacy mesh + hi-vis caution stripe (Suffolk Downs, etc.)
          appendQuad(
            constBuf,
            [sax, ya + 0.02, saz],
            [sbx, yb + 0.02, sbz],
            [sbx, yb + h, sbz],
            [sax, ya + h, saz],
            Math.max(1, subLen / 3.0),
            1
          );
        } else if (kind === 3) {
          // Black wrought-iron cemetery & historic park fencing
          appendQuad(
            ironBuf,
            [sax, ya + 0.02, saz],
            [sbx, yb + 0.02, sbz],
            [sbx, yb + h, sbz],
            [sax, ya + h, saz],
            Math.max(1, subLen / 1.8),
            1
          );
        } else if (kind === 4) {
          // Solid 3D concrete / granite retaining wall (extended downward into hillside so zero gaps!)
          const minEndY = Math.min(ya, yb) - 0.85;
          const topY = Math.max(ya, yb) + h;
          appendOrientedBox(
            wallBuf,
            smx,
            minEndY,
            smz,
            tx,
            tz,
            nx,
            nz,
            subLen + 0.16,
            Math.max(h, topY - minEndY),
            0.42,
            undefined,
            [0, 0, Math.max(1, subLen / 2.6), 1]
          );
        } else if (kind === 5) {
          // Highway galvanized W-beam guardrail
          appendOrientedBox(railBuf, smx, ym + 0.46, smz, tx, tz, nx, nz, subLen + 0.08, 0.32, 0.16);
        }
      }

      // Batched vertical posts along every fence/guardrail segment (except solid walls)
      if (kind !== 4) {
        const pBuf = kind === 3 ? ironPostBuf : steelPostBuf;
        const pSize = kind === 3 ? 0.11 : 0.09;
        const pH = kind === 5 ? 0.86 : h + 0.07;
        const steps = Math.max(1, Math.round(len / postSpacing));
        const startS = i === 0 ? 0 : 1; // avoid duplicating shared joint post
        for (let s = startS; s <= steps; s++) {
          const frac = s / steps;
          const px = ax + dx * frac;
          const pz = az + dz * frac;
          if (isWater(px, pz)) continue;
          appendOrientedBox(pBuf, px, getTerrainHeight(px, pz) - 0.18, pz, tx, tz, nx, nz, pSize, pH + 0.18, pSize);
        }
      }
    }
  }

  if (chainBuf.indices.length > 0) {
    const chainTex = createChainLinkFenceTexture();
    buildChunkedBufferMeshes(
      chainBuf,
      new THREE.MeshStandardMaterial({
        map: chainTex,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
        roughness: 0.42,
        metalness: 0.48,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, maxDist: 320, receiveShadow: true }
    );
  }

  if (constBuf.indices.length > 0) {
    const constTex = createConstructionFenceTexture();
    buildChunkedBufferMeshes(
      constBuf,
      new THREE.MeshStandardMaterial({
        map: constTex,
        side: THREE.DoubleSide,
        roughness: 0.86,
        metalness: 0.04,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, maxDist: 360, shadowDist: 105, castShadow: true, receiveShadow: true }
    );
  }

  if (ironBuf.indices.length > 0) {
    const ironTex = createWroughtIronFenceTexture();
    buildChunkedBufferMeshes(
      ironBuf,
      new THREE.MeshStandardMaterial({
        map: ironTex,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.38,
        metalness: 0.65,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, maxDist: 280, receiveShadow: true }
    );
  }

  if (wallBuf.indices.length > 0) {
    const wallTex = createConcreteWallTexture();
    buildChunkedBufferMeshes(
      wallBuf,
      new THREE.MeshStandardMaterial({
        map: wallTex,
        roughness: 0.92,
        metalness: 0.04,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, fixWinding: true, maxDist: 420, shadowDist: 110, castShadow: true, receiveShadow: true }
    );
  }

  if (railBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      railBuf,
      new THREE.MeshStandardMaterial({
        color: 0xc0c8d0,
        roughness: 0.34,
        metalness: 0.72,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, fixWinding: true, maxDist: 340, receiveShadow: true }
    );
  }

  if (steelPostBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      steelPostBuf,
      new THREE.MeshStandardMaterial({
        color: 0x9aa4ae,
        roughness: 0.42,
        metalness: 0.65,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, fixWinding: true, maxDist: 260, receiveShadow: true }
    );
  }

  if (ironPostBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      ironPostBuf,
      new THREE.MeshStandardMaterial({
        color: 0x1b2026,
        roughness: 0.42,
        metalness: 0.65,
      }),
      parent,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, fixWinding: true, maxDist: 240, receiveShadow: true }
    );
  }
}

function buildLandmarkBeacons(): THREE.Group {
  const group = new THREE.Group();
  const ringGeom = new THREE.TorusGeometry(4.5, 0.3, 10, 28);
  const beamGeom = new THREE.CylinderGeometry(0.3, 1.4, 42, 10, 1, true);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    forceSinglePass: true, // both sides look the same, so it does not matter which is drawn first
    depthWrite: false,
  });

  for (const lm of REVERE_LANDMARKS) {
    const holder = new THREE.Group();
    holder.position.set(lm.x, getTerrainHeight(lm.x, lm.z), lm.z);
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.55;
    const beam = new THREE.Mesh(beamGeom, beamMat);
    beam.position.y = 21;
    holder.add(ring, beam);
    group.add(holder);
  }
  return group;
}

function buildCheckpointGate(): THREE.Group {
  const group = new THREE.Group();
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(8.5, 0.55, 12, 36),
    new THREE.MeshBasicMaterial({ color: 0xf5b942, transparent: true, opacity: 0.92 })
  );
  outerRing.rotation.x = Math.PI / 2;
  outerRing.position.y = 0.8;

  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 8.2, 42, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xf5b942,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    })
  );
  column.position.y = 21;

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(7.5, 0.4, 10, 32),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.85 })
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 9.5;

  group.add(outerRing, column, halo);
  group.visible = false;
  return group;
}

/**
 * Bakes a 512x512 linear land-use splat mask covering all of Revere:
 *   R = Beach sand (Revere Beach, Short Beach, Point of Pines Beach & shoreline strip)
 *   G = Lush New England grass (parks, residential yards & lawns); with a quarter of R it is salt marsh
 *   B = Paved urban / commercial lots (around storefronts, towers & brick apartments)
 */
function createLandUseMaskTexture(
  worldW: number,
  worldD: number,
  compact = false,
  cover: HTMLImageElement | null = null
): {
  tex: THREE.CanvasTexture;
  isGrassAt: (wx: number, wz: number) => boolean;
  isMarshAt: (wx: number, wz: number) => boolean;
} {
  const S = compact ? 1024 : 2048;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;

  const toX = (wx: number) => ((wx + worldW * 0.5) / worldW) * S;
  const toY = (wz: number) => ((wz + worldD * 0.5) / worldD) * S;

  // Base Revere land: cohesive New England residential lawn grass!
  ctx.fillStyle = 'rgb(0, 235, 20)';
  ctx.fillRect(0, 0, S, S);

  // Lush vibrant park polygons (pure green grass!)
  ctx.fillStyle = 'rgb(0, 255, 0)';
  for (const poly of REVERE_CITY.parks) {
    if (poly.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(toX(poly[0][0]), toY(poly[0][1]));
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(toX(poly[i][0]), toY(poly[i][1]));
    }
    ctx.closePath();
    ctx.fill();
  }

  // Real paving, lawns and bare ground, from the state's one-metre land cover map
  if (cover) ctx.drawImage(cover, 0, 0, S, S);

  // A smaller copy says where lawns (1) and salt marsh (2) are, so grass never grows on paving
  const MS = 1024;
  const mc = document.createElement('canvas');
  mc.width = MS;
  mc.height = MS;
  const mctx = mc.getContext('2d', { willReadFrequently: true })!;
  mctx.drawImage(c, 0, 0, MS, MS);
  const mData = mctx.getImageData(0, 0, MS, MS).data;
  mc.width = 0;
  mc.height = 0;
  const grassGrid = new Uint8Array(MS * MS);
  for (let i = 0; i < MS * MS; i++) {
    const r = mData[i * 4];
    const g = mData[i * 4 + 1];
    const b = mData[i * 4 + 2];
    grassGrid[i] = g > 140 && b < 115 && r < 80 ? (r > 40 && g > 180 && b < 40 ? 2 : 1) : 0;
  }
  const growsAt = (wx: number, wz: number): number => {
    const px = Math.floor(((wx + worldW * 0.5) / worldW) * MS);
    const py = Math.floor(((wz + worldD * 0.5) / worldD) * MS);
    if (px < 0 || px >= MS || py < 0 || py >= MS) return 0;
    return grassGrid[py * MS + px];
  };

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return { tex, isGrassAt: (x, z) => growsAt(x, z) > 0, isMarshAt: (x, z) => growsAt(x, z) === 2 };
}

export async function buildRevereWorld(
  renderer: THREE.WebGLRenderer,
  onProgress?: (pct: number, label: string) => void,
  compactTextures = false,
  start: { x: number; z: number; viewScale: number; shadowScale: number } = { x: 0, z: 0, viewScale: 1, shadowScale: 1 }
): Promise<CityWorld> {
  /** Moves the loading bar and gives the page a moment to show it. */
  const stage = async (pct: number, label: string): Promise<void> => {
    onProgress?.(pct, label);
    await nextPaint();
  };
  // Register level graded terrace pads for all sports courts & Della Russo Stadium BEFORE displacing terrain or placing buildings/roads!
  registerSportsTerracePads();
  const group = new THREE.Group();
  const { worldW, worldD } = REVERE_CITY.meta;

  await stage(16, 'Building lush New England grass, beach sand & Revere terrain…');

  // Without the ground cover map the city still loads, with lawns where it would show paving
  const coverLoading = loadPicture('./assets/ground/cover-map.png', WAITING);
  // So do the towns around it, which are only a backdrop
  const farLoading = loadFarTowns();
  // The aerial photo downloads while the city is built, and is waited for at the end
  const aerialTexture = (img: HTMLImageElement): THREE.Texture => {
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };
  const aerialLoading = loadPicture(aerialMapUrl, WAITING);

  const {
    map: grassMap,
    normalMap: grassNor,
    roughnessMap: grassRough,
  } = createRealGrassTextures();
  const {
    map: sandMap,
    normalMap: sandNor,
    roughnessMap: sandRough,
  } = createRealSandTextures();
  const urbanGroundMap = createUrbanGroundTexture();
  const { tex: landMaskTex, isGrassAt: isLandMaskGrass, isMarshAt } = createLandUseMaskTexture(
    worldW,
    worldD,
    compactTextures,
    await coverLoading
  );
  const aerialGroundMat = new THREE.MeshStandardMaterial({
    roughness: 0.94,
    metalness: 0.01,
    envMapIntensity: 0.54,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  // Snow stays off the wet sand, and is mostly shoveled off paved yards
  snowHold(grows(aerialGroundMat), '((1.0 - 0.6 * wUrban) * (1.0 - sandDamp))');
  aerialGroundMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassTex = { value: grassMap };
    shader.uniforms.uGrassNor = { value: grassNor };
    shader.uniforms.uGrassRough = { value: grassRough };
    shader.uniforms.uSandTex = { value: sandMap };
    shader.uniforms.uSandNor = { value: sandNor };
    shader.uniforms.uSandRough = { value: sandRough };
    shader.uniforms.uUrbanTex = { value: urbanGroundMap };
    shader.uniforms.uLandMask = { value: landMaskTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vGroundWorld;\nvarying vec3 vTerrainViewT;'
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrainViewT = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uGrassTex;
         uniform sampler2D uGrassNor;
         uniform sampler2D uGrassRough;
         uniform sampler2D uSandTex;
         uniform sampler2D uSandNor;
         uniform sampler2D uSandRough;
         uniform sampler2D uUrbanTex;
         uniform sampler2D uLandMask;
         varying vec3 vGroundWorld;
         varying vec3 vTerrainViewT;
         float marshHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
         float marshNoise(vec2 p) {
           vec2 i = floor(p), f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(mix(marshHash(i), marshHash(i + vec2(1.0, 0.0)), f.x), mix(marshHash(i + vec2(0.0, 1.0)), marshHash(i + vec2(1.0, 1.0)), f.x), f.y);
         }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec2 wp = vGroundWorld.xz;
         vec2 wpRot = vec2(wp.x * 0.7986 - wp.y * 0.6018, wp.x * 0.6018 + wp.y * 0.7986);
         float wSand = 0.0;
         float wUrban = 0.0;
         float wGrass = 1.0;
         float sandDamp = 0.0;
         float gBlend = 0.34;
         float sBlend = 0.34;
         float macroField = 0.5;
         {
           // True multi-layer 1K PBR grass, sculpted wind-rippled beach sand & urban tarmac
           vec3 sat = diffuseColor.rgb;
           vec3 mask = texture2D(uLandMask, vMapUv).rgb;

           // Organic anti-tiling multi-frequency modulation (eliminates repeat grids & flat gradients)
           macroField = 0.5 + 0.25 * sin(wp.x * 0.043 + sin(wp.y * 0.031) * 1.6) + 0.25 * cos(wp.y * 0.051 - wp.x * 0.027);
           float clumpField = 0.5 + 0.28 * sin(wp.x * 0.52 + cos(wp.y * 0.44) * 1.4) + 0.22 * cos(wp.y * 0.63 - wp.x * 0.39);
           float edgeNoise = (sin(wp.x * 0.41 + wp.y * 0.33) + cos(wp.y * 0.67 - wp.x * 0.29)) * 0.08;
           gBlend = clamp(0.22 + macroField * 0.36, 0.18, 0.58);
           sBlend = clamp(0.22 + (1.0 - macroField) * 0.34, 0.18, 0.56);

           // 1. Photorealistic rich New England Grass (-0.75 LOD bias keeps individual blades razor sharp at street angles!)
           vec3 grassHi = texture2D(uGrassTex, wp * 0.34, -0.75).rgb;
           vec3 grassLo = texture2D(uGrassTex, wpRot * 0.105, -0.55).rgb;
           vec3 grassPatchTint = mix(vec3(0.56, 0.68, 0.44), vec3(0.74, 0.78, 0.50), macroField);
           vec3 realGrass = mix(grassHi, grassLo, gBlend) * grassPatchTint * (0.82 + 0.28 * clumpField);

           // 2. Photorealistic Atlantic Beach Sand (bold wind-ripples + granular sand + natural coastal warmth)
           vec3 sandHi = texture2D(uSandTex, wp * 0.28, -0.75).rgb;
           vec3 sandLo = texture2D(uSandTex, wpRot * 0.088, -0.55).rgb;
           float windWave = 0.90 + 0.11 * sin(wp.x * 0.65 + sin(wp.y * 0.18) * 1.8);
           vec3 realSand = mix(sandHi, sandLo, sBlend) * windWave * vec3(0.88, 0.85, 0.78);

           // 3. Commercial / parking lot urban tarmac
           float satLum = dot(sat, vec3(0.299, 0.587, 0.114));
           vec3 urbanHi = texture2D(uUrbanTex, wp * 0.16, -0.45).rgb;
           vec3 urbanLo = texture2D(uUrbanTex, wpRot * 0.052).rgb;
           vec3 realUrban = mix(urbanHi, urbanLo, 0.38) * clamp(0.88 + satLum * 0.26, 0.86, 1.06);

           float satMax = max(sat.r, max(sat.g, sat.b));
           float satMin = min(sat.r, min(sat.g, sat.b));
           float satChroma = satMax - satMin;
           float greenExcess = sat.g - max(sat.r, sat.b) * 0.96;
           float isPark = smoothstep(0.90, 0.99, mask.g) * (1.0 - smoothstep(0.02, 0.14, mask.b));
           float satPaved = smoothstep(0.008, -0.010, greenExcess)
             * smoothstep(0.048, 0.020, satChroma)
             * smoothstep(0.24, 0.38, satLum)
             * (1.0 - isPark);

           // Crisp yet organic sand-to-grass boundary (no blurry airbrushed bleed!)
           wSand = smoothstep(0.42, 0.58, mask.r + edgeNoise);
           float marsh = smoothstep(0.10, 0.20, mask.r) * (1.0 - wSand) * smoothstep(0.45, 0.75, mask.g);
           if (marsh > 0.01) {
             // Salt marsh: a mosaic of olive, gold and brown, crossed by the narrow ditches dug to drain it
             vec2 bend = vec2(marshNoise(wp * 0.05), marshNoise(wp * 0.05 + 40.0)) * 9.0;
             float broad = marshNoise((wp + bend) * 0.021) * 0.6 + marshNoise((wp + bend) * 0.083) * 0.4;
             float tuft = marshNoise(wp * 0.55) * 0.55 + marshNoise(wp * 2.1) * 0.45;
             vec3 straw = mix(vec3(0.086, 0.122, 0.030), vec3(0.178, 0.182, 0.056), smoothstep(0.30, 0.66, broad + (tuft - 0.5) * 0.35));
             straw = mix(straw, vec3(0.150, 0.118, 0.058), 0.6 * smoothstep(0.62, 0.80, marshNoise((wp - bend) * 0.047 + 90.0) + (tuft - 0.5) * 0.3));
             float blades = dot(mix(grassHi, grassLo, gBlend), vec3(0.333));
             straw *= (0.30 + 1.5 * blades) * (0.55 + 0.80 * tuft);
             float turn = floor(marshNoise(wp * 0.0016) * 3.0) * 0.6 + 0.35;
             float across = wp.x * cos(turn) + wp.y * sin(turn) + 3.0 * marshNoise(wp * 0.03);
             float px = fwidth(across);
             float dug = step(0.42, marshHash(vec2(floor(across / 31.0), turn))) * step(0.3, marshNoise(vec2((wp.y * cos(turn) - wp.x * sin(turn)) * 0.012, floor(across / 31.0) * 7.0)));
             straw *= 1.0 - 0.55 * dug * (1.0 - smoothstep(0.25, 0.55 + px, abs(fract(across / 31.0) - 0.5) * 31.0)) * min(1.0, 1.2 / (0.6 + px));
             realGrass = mix(realGrass, straw, marsh);
           }
           wUrban = clamp(max(mask.b, satPaved * 0.42 * (1.0 - marsh)), 0.0, 1.0) * (1.0 - wSand);
           wGrass = max(0.0, 1.0 - wSand - wUrban);

           // Smooth coastal wet-sand darkening as beach slopes down toward the Atlantic waterline
           sandDamp = wSand * smoothstep(0.62, 0.04, vGroundWorld.y + (edgeNoise + clumpField - 0.5) * 0.10);
           realSand = mix(realSand, realSand * vec3(0.55, 0.51, 0.45), sandDamp * 0.85);

           diffuseColor.rgb = realSand * wSand + realGrass * wGrass + realUrban * wUrban;
         }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         {
           float rGrass = mix(
             texture2D(uGrassRough, wp * 0.34, -0.6).g,
             texture2D(uGrassRough, wpRot * 0.105).g,
             gBlend
           );
           float rSand = mix(
             texture2D(uSandRough, wp * 0.28, -0.6).g,
             texture2D(uSandRough, wpRot * 0.088).g,
             sBlend
           );
           // Sunlit dry beach quartz/mica micro-sparkle vs glossy wet tidal shoreline!
           float quartzGlint = smoothstep(0.91, 0.985, fract(sin(dot(floor(wp * 24.0), vec2(12.9898, 78.233))) * 43758.5453));
           float sandRoughFinal = mix(clamp(0.74 + rSand * 0.24 - quartzGlint * 0.40, 0.34, 0.97), 0.20, sandDamp);
           float grassRoughFinal = clamp(0.72 + rGrass * 0.26, 0.68, 0.97);
           float urbanRoughFinal = 0.88;
           roughnessFactor = sandRoughFinal * wSand + grassRoughFinal * wGrass + urbanRoughFinal * wUrban;
         }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         {
           float distFade = 1.0 - smoothstep(32.0, 210.0, length(vViewPosition));
           if (distFade > 0.01) {
             vec3 gNHi = texture2D(uGrassNor, wp * 0.34, -0.8).xyz * 2.0 - 1.0;
             vec3 gNLoRaw = texture2D(uGrassNor, wpRot * 0.105, -0.5).xyz * 2.0 - 1.0;
             vec2 gNLoXY = vec2(gNLoRaw.x * 0.7986 + gNLoRaw.y * 0.6018, -gNLoRaw.x * 0.6018 + gNLoRaw.y * 0.7986);
             // Analytical turf-clump relief that never mipmaps flat at grazing street angles!
             vec2 gProcN = vec2(
               cos(wp.x * 0.52 + cos(wp.y * 0.44) * 1.4) * 0.18 + sin(wp.x * 1.45 - wp.y * 1.1) * 0.12,
               -sin(wp.y * 0.63 - wp.x * 0.39) * 0.18 + cos(wp.y * 1.35 + wp.x * 0.95) * 0.12
             );
             vec3 gNor = normalize(vec3(mix(gNHi.xy, gNLoXY, gBlend) * 1.65 + gProcN, mix(gNHi.z, gNLoRaw.z, gBlend)));

             vec3 sNHi = texture2D(uSandNor, wp * 0.28, -0.8).xyz * 2.0 - 1.0;
             vec3 sNLoRaw = texture2D(uSandNor, wpRot * 0.088, -0.5).xyz * 2.0 - 1.0;
             vec2 sNLoXY = vec2(sNLoRaw.x * 0.7986 + sNLoRaw.y * 0.6018, -sNLoRaw.x * 0.6018 + sNLoRaw.y * 0.7986);
             // Sculpted wind-blown Atlantic beach ripple normals that stay crisp from 1m to 100m!
             float rPhase = wp.x * 0.65 + sin(wp.y * 0.18) * 1.8;
             vec2 sProcN = vec2(cos(rPhase) * 0.26, cos(wp.y * 0.18) * 0.10) * (1.0 - sandDamp * 0.65);
             float sandNorStrength = mix(1.95, 0.70, sandDamp);
             vec3 sNor = normalize(vec3(mix(sNHi.xy, sNLoXY, sBlend) * sandNorStrength + sProcN, mix(sNHi.z, sNLoRaw.z, sBlend)));

             vec3 uNor = vec3(0.0, 0.0, 1.0);
             vec3 blendedN = normalize(sNor * wSand + gNor * wGrass + uNor * wUrban);
             vec3 mapN = normalize(mix(vec3(0.0, 0.0, 1.0), blendedN, distFade));

             vec3 tT = normalize(vTerrainViewT - normal * dot(vTerrainViewT, normal));
             vec3 tB = normalize(cross(normal, tT));
             normal = normalize(tT * mapN.x + tB * mapN.y + normal * mapN.z);
           }
         }`
      );
  };
  // 3D Real-World Revere Topography Mesh (USGS 3DEP DEM: sea-level Revere Beach -> 28m Beachmont Hill -> 56m West Revere / Overlook Ridge!)
  const { geometry: terrainGeom, heightAt: drawnGround, besideBank } = await buildTerrainGeometry(worldW, worldD);
  const aerialGround = new THREE.Mesh(terrainGeom, aerialGroundMat);
  aerialGround.receiveShadow = true;
  group.add(aerialGround);

  // Outer-only horizon skirt strictly outside Revere's bounds (never overlaps interior hills, roads, or courts!)
  const skirtBuf = createBuffers();
  const addSkirtRibbon = (
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    nx: number,
    nz: number
  ) => {
    const base = skirtBuf.positions.length / 3;
    for (let iz = 0; iz <= nz; iz++) {
      const vz = z0 + ((z1 - z0) * iz) / nz;
      for (let ix = 0; ix <= nx; ix++) {
        const vx = x0 + ((x1 - x0) * ix) / nx;
        const vy = getTerrainHeight(vx, vz) - 0.55;
        skirtBuf.positions.push(vx, vy, vz);
        skirtBuf.normals.push(0, 1, 0);
        skirtBuf.uvs.push(ix / nx, iz / nz);
      }
    }
    const stride = nx + 1;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = base + iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        skirtBuf.indices.push(a, c, b, b, c, d);
      }
    }
  };
  const halfW = worldW * 0.5;
  const halfD = worldD * 0.5;
  // West horizon beyond Route 1 / Malden / Everett
  addSkirtRibbon(-9200, -halfW, -7200, 7200, 14, 36);
  // North horizon beyond Saugus / Lynn (inland west of shoreline)
  addSkirtRibbon(-halfW, halfW, -7200, -halfD, 24, 12);
  // South horizon beyond East Boston / Winthrop (inland west of shoreline)
  addSkirtRibbon(-halfW, halfW, halfD, 7200, 24, 12);
  const westSkirt = new THREE.Mesh(
    finalizeGeometry(skirtBuf, true),
    grows(new THREE.MeshStandardMaterial({ color: 0x3b5832, roughness: 1.0 }))
  );
  group.add(westSkirt);

  // The sea meets the beach along the real shoreline. The sand slopes under it, so the edge is where they cross.
  const oceanShader = createOceanShaderMaterial(shoreTexture(), new THREE.Vector2(worldW, worldD));
  const oceanMesh = new THREE.Mesh(seaSurface(), oceanShader.material);
  oceanMesh.position.y = SEA_LEVEL;
  group.add(oceanMesh);

  await stage(
    24,
    `Constructing ${REVERE_CITY.buildings.length.toLocaleString()} Revere & Point of Pines homes…`
  );

  const chunkMgr = new SpatialChunkManager();
  chunkMgr.setScales(start.viewScale, start.shadowScale);
  const buildingsGroup = new THREE.Group();
  const wallBatches: GeomBuffers[] = Array.from({ length: FACADE_STYLE_COUNT }, (_, s) =>
    createBuffers(isPhotoTintStyle(s))
  );
  const flatRoofBuf = createBuffers(true);
  const pitchedRoofBuf = createBuffers(true);
  const trimPorchBuf = createBuffers(false);
  const chimneyBrickBuf = createBuffers(false);
  const awningBuf = createBuffers(false);
  const plaqueBackBuf = createBuffers(false);
  const plaqueDigitBuf = createBuffers(false);
  const foundationBuf = createBuffers(false);
  const stoopStoneBuf = createBuffers(false);
  const metalRailBuf = createBuffers(false);
  const collider = new SpatialColliderGrid();
  // Parked cars, poles, bushes and hydrants stay out of playgrounds and schoolyards
  collider.setKeepOut((x, z, r) => isInsidePlayground(x, z, r) || nearDeck(x, z, r) || inRailCut(x, z, r) || onPromenade(x, z, r) || onNorthgate(x, z, r) || onSuffolkSite(x, z, r) || onStrandTrail(x, z, r) || onSchoolSite(x, z, r) || onEliotCircle(x, z, r), isInsidePlayground);
  const houses: BuildingData[] = [];
  const blocks: BuildingData[] = [];

  for (const b of REVERE_CITY.buildings) {
    if (b.a === 9) continue;
    // Skip legacy OSM station-overpass boxes that extrude solidly across the Blue Line tracks
    if (isObstructingBlueLineCorridor(b.p)) continue;
    // Skip open-air pedestrian plaza canopies (e.g. Dryft / Wonderland Plaza) replaced by walk-through pergolas
    if (isWalkablePlazaCanopyFootprint(b)) continue;

    if (isPlainHouse(b)) houses.push(b);
    else if (isPlainBlock(b)) blocks.push(b);
    else if (!isBespokeStandaloneBrand(b) && !isHeroLandmarkFootprint(b)) {
      const styleIdx = pickFacadeStyle(b);
      appendBuildingArchitecture(
        b,
        styleIdx,
        wallBatches[styleIdx],
        flatRoofBuf,
        pitchedRoofBuf,
        trimPorchBuf,
        chimneyBrickBuf,
        awningBuf,
        plaqueBackBuf,
        plaqueDigitBuf,
        foundationBuf,
        stoopStoneBuf,
        metalRailBuf
      );
    }

    // The covered walk along the shops of Northgate is open, only the walls behind it are solid
    const pts = isNorthgateRow(b) ? northgateWalls(b) : b.p;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    // Houses and garages are wood, big buildings and shops are not
    collider.add({ minX, maxX, minZ, maxZ, pts, addr: b.n || b.ad, of: b.a === 2 || b.a === 3 || b.a === 4 || b.a === 6 || b.a === 7 ? 'wood' : 'brick' });
  }

  const interiorGlowUniform = { value: 0.55 };
  const buildingMaterials: THREE.MeshStandardMaterial[] = [];
  for (let s = 0; s < FACADE_STYLE_COUNT; s++) {
    if (wallBatches[s].indices.length === 0) continue;
    if (s % 6 === 0) await stage(26 + Math.round((s / FACADE_STYLE_COUNT) * 12), 'Painting Revere storefronts & brick…');
    await breathe();
    const { map, emissiveMap, roughnessMap, normalMap } = createBuildingFacadeTextures(
      s,
      compactTextures
    );
    const isGlassTower = s === 0 || s === 2;
    const isMetal = s === 9;
    const isTint = isPhotoTintStyle(s);
    // Towers and hotels at the beach are new or well kept, and phones do without
    const worn = s > 3 && !isPhoneMode();
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap,
      normalMap,
      normalScale: new THREE.Vector2(isGlassTower ? 0.34 : 0.44, isGlassTower ? 0.34 : 0.44),
      emissive: new THREE.Color(0xffc978),
      emissiveMap,
      emissiveIntensity: 0.08,
      roughness: 1.0,
      metalness: isGlassTower ? 0.34 : isMetal ? 0.42 : 0.04,
      envMapIntensity: isGlassTower ? 1.85 : 0.82,
    });
    if (isTint) {
      mat.vertexColors = true;
    }
    const tintSnippet = isTint
      ? `#ifdef USE_COLOR
           float sidingMask = texture2D(roughnessMap, vRoughnessMapUv).r;
           // Clamp residential siding brightness so sunlit walls stay photographic & never clip flat white
           vec3 balancedTint = clamp(vColor.rgb * ${(0.88 / PHOTO_TINT_BASE_LINEAR).toFixed(4)}, vec3(0.18), vec3(1.18));
           diffuseColor.rgb *= mix(vec3(1.0), balancedTint, sidingMask);
         #endif`
      : '';
    mat.onBeforeCompile = (shader) => {
      if (worn) wearInputs(shader);
      shader.uniforms.uInteriorGlow = interiorGlowUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vRevereBldgPos;
          varying vec3 vRevereBldgNorm;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vRevereBldgPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vRevereBldgNorm = normalize(mat3(modelMatrix) * objectNormal);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vRevereBldgPos;
          varying vec3 vRevereBldgNorm;
          uniform float uInteriorGlow;
          float rvBldgHash(vec3 p) {
            return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
          }
          float rvWallNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
            float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
            float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
            float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }`
        )
        .replace(
          '#include <color_fragment>',
          `${tintSnippet}
          // Subtle macro architectural weathering patina so large walls feel real & hand-crafted
          float rvPatina = rvWallNoise((vRevereBldgPos.xz + vRevereBldgPos.y * 0.4) * 0.22);
          float rvFineGrime = rvWallNoise((vRevereBldgPos.xz - vRevereBldgPos.y * 0.7) * 0.85);
          diffuseColor.rgb *= (0.91 + 0.13 * rvPatina + 0.04 * rvFineGrime);
          ${worn ? wearLook('facade') : ''}

          // Elevation-independent foundation contact AO & upper eave shadow AO (works on sea-level & 50m hills!)
          #ifdef USE_MAP
            float rvBaseAo = mix(0.66, 1.0, smoothstep(0.0, 0.14, fract(vMapUv.y)));
            float rvEaveAo = mix(0.76, 1.0, smoothstep(1.0, 0.88, fract(vMapUv.y)));
            diffuseColor.rgb *= rvBaseAo * rvEaveAo;
          #endif

          float rvRoughSample = texture2D(roughnessMap, vRoughnessMapUv).g;
          float rvGlassMask = 1.0 - smoothstep(0.16, 0.40, rvRoughSample);
          vec3 rvRoomEmit = vec3(0.0);
          if (rvGlassMask > 0.02) {
            vec3 rvView = normalize(vRevereBldgPos - cameraPosition);
            vec3 rvCellId = floor(vRevereBldgPos * vec3(0.28, 0.31, 0.28));
            float rvRoomSeed = rvBldgHash(rvCellId);
            // Deeper 3D parallax interior room mapping (back wall, ceiling fixture, warm drapes)
            float rvHoriz = fract((vRevereBldgPos.x + vRevereBldgPos.z) * 0.28 + (rvView.x + rvView.z) * 0.34);
            float rvVert = clamp(fract(vRevereBldgPos.y * 0.31) + rvView.y * 0.36, 0.0, 1.0);
            float rvBackWall = smoothstep(0.10, 0.34, rvHoriz) * (1.0 - smoothstep(0.66, 0.90, rvHoriz));
            float rvCeiling = smoothstep(0.72, 0.94, rvVert);
            float rvFloor = 1.0 - smoothstep(0.06, 0.26, rvVert);
            vec3 rvWallTone = mix(vec3(0.08, 0.11, 0.15), vec3(0.24, 0.20, 0.15), step(0.45, rvRoomSeed));
            vec3 rvRoomCol = rvWallTone * (0.42 + 0.58 * rvBackWall);
            rvRoomCol += vec3(0.20, 0.18, 0.14) * rvCeiling * (0.3 + 0.7 * step(0.52, rvRoomSeed));
            rvRoomCol *= mix(1.0, 0.45, rvFloor);
            // Crisp Fresnel glazing sheen at oblique driving angles
            float rvNdotV = max(dot(normalize(vRevereBldgNorm), -rvView), 0.0);
            float rvFresnel = pow(1.0 - rvNdotV, 3.5);
            vec3 rvGlassTint = mix(rvRoomCol, vec3(0.18, 0.26, 0.36), rvFresnel * 0.65);
            diffuseColor.rgb = mix(diffuseColor.rgb, rvGlassTint, rvGlassMask * 0.72);
            float rvIsLit = step(0.56, rvRoomSeed);
            vec3 rvLampColor = mix(vec3(1.0, 0.76, 0.42), vec3(0.86, 0.92, 1.0), step(0.86, rvRoomSeed));
            rvRoomEmit = rvLampColor * rvIsLit * (0.24 + 0.76 * rvCeiling + 0.38 * rvBackWall) * rvGlassMask;
          }`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += rvRoomEmit * uInteriorGlow;`
        );
    };
    mat.customProgramCacheKey = () => `revere-bldg-${isTint ? 'tint' : 'plain'}-${worn ? 'worn' : 'clean'}`;
    buildingMaterials.push(mat);
    buildChunkedBufferMeshes(wallBatches[s], mat, buildingsGroup, chunkMgr, finalizeGeometry, {
      chunkSize: 540,
      fixWinding: true,
      maxDist: isGlassTower ? 1150 : 720,
      shadowDist: 150,
      castShadow: true,
      receiveShadow: true,
    });
  }
  wallBatches.length = 0;

  // Vertex-colored flat & shingle gable roofs matching each house's REAL MassGIS 2023 roof color
  buildChunkedBufferMeshes(
    flatRoofBuf,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: 0xb8bac0,
      roughness: 0.94,
      metalness: 0.03,
      envMapIntensity: 0.65,
    }),
    buildingsGroup,
    chunkMgr,
    finalizeGeometry,
    { chunkSize: 380, fixWinding: true, maxDist: 1050, receiveShadow: true }
  );

  const { map: shingleMap, normalMap: shingleNormal } = createShingleRoofTextures();
  if (pitchedRoofBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      pitchedRoofBuf,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: 0xc2c5ca,
        map: shingleMap,
        normalMap: shingleNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.90,
        metalness: 0.04,
        envMapIntensity: 0.65,
      }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 380, fixWinding: true, maxDist: 760, shadowDist: 125, castShadow: true, receiveShadow: true }
    );
  }

  if (trimPorchBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      trimPorchBuf,
      new THREE.MeshStandardMaterial({ color: 0xd8d4cb, roughness: 0.78, metalness: 0.04, envMapIntensity: 0.72 }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 340, fixWinding: true, maxDist: 250, shadowDist: 0, castShadow: false, receiveShadow: true }
    );
  }

  if (chimneyBrickBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      chimneyBrickBuf,
      new THREE.MeshStandardMaterial({ color: 0x8b4437, roughness: 0.9, metalness: 0.02 }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 360, fixWinding: true, maxDist: 290, shadowDist: 0, castShadow: false, receiveShadow: true }
    );
  }

  if (awningBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      awningBuf,
      new THREE.MeshStandardMaterial({
        color: 0x1e4e5f,
        map: createStripedAwningTexture(),
        roughness: 0.85,
      }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 340, fixWinding: true, maxDist: 220, shadowDist: 0, castShadow: false }
    );
  }

  // Batched street-facing New England house address plaques & crisp brass numerals (chunked for near-camera visibility!)
  if (plaqueBackBuf.indices.length > 0 && plaqueDigitBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      plaqueBackBuf,
      new THREE.MeshStandardMaterial({
        map: createAddressPlaqueBackTexture(),
        roughness: 0.42,
        metalness: 0.55,
      }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 320, fixWinding: true, maxDist: 105 }
    );
    buildChunkedBufferMeshes(
      plaqueDigitBuf,
      new THREE.MeshStandardMaterial({
        map: createAddressDigitAtlasTexture(),
        alphaTest: 0.35,
        roughness: 0.35,
        metalness: 0.4,
        emissive: new THREE.Color(0xfff1c8),
        emissiveIntensity: 0.26,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 320, fixWinding: true, maxDist: 105 }
    );
  }

  if (foundationBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      foundationBuf,
      new THREE.MeshStandardMaterial({ color: 0x7b7a75, roughness: 0.94, metalness: 0.04 }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 420, fixWinding: true, maxDist: 560, receiveShadow: true }
    );
  }

  if (stoopStoneBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      stoopStoneBuf,
      new THREE.MeshStandardMaterial({ color: 0xaba8a0, roughness: 0.90, metalness: 0.04 }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 320, fixWinding: true, maxDist: 230, shadowDist: 95, castShadow: true, receiveShadow: true }
    );
  }

  if (metalRailBuf.indices.length > 0) {
    buildChunkedBufferMeshes(
      metalRailBuf,
      new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.42, metalness: 0.68 }),
      buildingsGroup,
      chunkMgr,
      finalizeGeometry,
      { chunkSize: 280, fixWinding: true, maxDist: 140, shadowDist: 0, castShadow: false }
    );
  }

  group.add(buildingsGroup);

  const roadGrid = new RoadClearanceGrid();
  buildCrossings(group, roadGrid, collider, aerialGroundMat, besideBank);
  buildMedianBarriers(group, collider);
  buildOakIslandCrossing(group, collider, chunkMgr);
  const foliageTex = createTreeFoliageTexture();
  const flowerBushTex = createSummerFlowerBushTexture();

  const roadWetnessUniform = { value: 0.55 };
  const windTimeUniform = { value: 0 };
  const rainIntensityUniform = { value: 0 };
  await stage(38, 'Laying out homes, driveways & yards…');
  const { material: houseMaterial, stream: houseStream } = await buildRevereHouses(
    houses,
    buildingsGroup,
    chunkMgr,
    { map: shingleMap, normalMap: shingleNormal },
    {
      curb: (x, z) => roadGrid.minCurbClearance(x, z) - extraWalk(x, z, roadGrid),
      blocked: (x, z, radius) => collider.touches(x, z, radius),
      street: (x, z) => roadGrid.minCurbClearance(x, z),
    },
    { list: blocks, draw: drawBlock },
    nextPaint
  );
  buildingMaterials.push(houseMaterial, buildShopSigns(buildingsGroup, chunkMgr));

  // Driveways are known now, so the curbs can drop for them
  planRevereLots();
  await stage(48, 'Paving Revere roads & sidewalks…');
  const { roadsMesh, sidewalksMesh } = await buildRoadsAndSidewalks(
    roadGrid,
    collider,
    chunkMgr,
    roadWetnessUniform,
    windTimeUniform,
    rainIntensityUniform,
    aerialGroundMat
  );
  group.add(sidewalksMesh, roadsMesh);

  await stage(60, 'Building Northgate chains, local restaurants & the Blue Line…');

  const lampGlowMaterial = new THREE.MeshBasicMaterial({ color: 0xffd58a, toneMapped: false });
  const parksTempGroup = new THREE.Group();
  const parksAndCourts = buildRevereParksAndCourts(parksTempGroup, lampGlowMaterial, collider);
  // Floodlights over the ball courts
  const courtLamps: Lamp[] = [];
  parksAndCourts.group.updateMatrixWorld(true);
  parksAndCourts.group.traverse((o) => {
    if ((o as THREE.Mesh).material !== lampGlowMaterial) return;
    const [at, court] = [o.getWorldPosition(new THREE.Vector3()), o.parent!.getWorldPosition(new THREE.Vector3())];
    courtLamps.push({ x: at.x, z: at.z, y: court.y, top: at.y - court.y, power: 1.1 });
  });
  batchStaticGroupByMaterial(parksAndCourts.group, group, chunkMgr, {
    chunkSize: 320,
    maxDist: 560,
    shadowDist: 105,
  });
  await breathe();
  const playgrounds = await buildPlaygrounds(group, chunkMgr, collider, drawnGround, roadWetnessUniform, windTimeUniform);

  await nextPaint();
  const blueLine = new BlueLineSystem(group, roadGrid, collider, chunkMgr, lampGlowMaterial);
  buildHealthCenter(buildingsGroup, chunkMgr, collider);

  const brandGroup = new THREE.Group();
  await breathe();
  await buildBrandedBuildings(brandGroup, roadGrid);
  await breathe();
  batchStaticGroupByMaterial(brandGroup, buildingsGroup, chunkMgr, {
    chunkSize: 280,
    maxDist: 380,
    shadowDist: 130,
  });

  await nextPaint();
  const pavilionsGroup = new THREE.Group();
  buildRevereBeachPavilions(pavilionsGroup, lampGlowMaterial);
  batchStaticGroupByMaterial(pavilionsGroup, group, chunkMgr, {
    chunkSize: 320,
    maxDist: 520,
    shadowDist: 95,
  });

  await stage(68, 'Raising Revere landmarks…');

  // Hero Revere landmarks (Wonderland bridge, Dryft plaza, Revere Beach Clock, Della Russo Stadium, churches...)
  const heroLandmarks = buildRevereHeroLandmarks(buildingsGroup, {
    lampGlowMaterial,
    collider,
    roadGrid,
    chunkMgr,
  });
  await buildSchools(buildingsGroup, chunkMgr, roadGrid, collider);

  const getWalkSurfaceY = (x: number, z: number, currentY?: number): number => {
    const heroY = heroLandmarks.getWalkSurfaceY(x, z, currentY);
    if (heroY !== null) return heroY;
    // Over tracks people are on the bridge unless they are known to be below it
    const level = currentY ?? (inRailCut(x, z) ? 99 : null);
    if (level !== null) {
      const deck = getDeckHeight(x, z);
      if (deck !== null && getHeightNear(x, z, level) === deck) return deck + deckStep(x, z);
    }
    const blY = blueLine.getWalkSurfaceY(x, z, currentY);
    if (blY !== null) return blY;
    for (const c of parksAndCourts.courts) {
      const dx = x - c.x;
      const dz = z - c.z;
      const lx = dx * c.cosA + dz * c.sinA;
      const lz = -dx * c.sinA + dz * c.cosA;
      const [length, width] = slabOf(c);
      if (Math.abs(lx) < length / 2 && Math.abs(lz) < width / 2) return c.y + 0.11;
    }
    for (const t of parksAndCourts.tennisCourts) {
      const dx = x - t.x;
      const dz = z - t.z;
      const lx = dx * t.cosA + dz * t.sinA;
      const lz = -dx * t.sinA + dz * t.cosA;
      const [length, width] = slabOf(t);
      if (Math.abs(lx) < length / 2 && Math.abs(lz) < width / 2) return t.y + 0.095;
    }
    const playY = playgrounds.surfaceY(x, z);
    if (playY !== null) return playY;
    const ground = getTerrainHeight(x, z);
    const wade = wadeDepth(x, z, ground);
    if (wade > 0) return ground - wade;
    const lot = lotRise(x, z);
    return lot === null ? standAt(x, z, roadGrid) : Math.max(getTerrainHeight(x, z) + lot, standAt(x, z, roadGrid));
  };

  await stage(72, 'Placing signs, parking lots & yards…');
  const trafficSignals = buildRevereTrafficAndSigns(group, roadGrid, collider, chunkMgr);
  await breathe();
  buildStreetProps(group, roadGrid, collider, chunkMgr);
  await breathe();
  const lots = await buildRevereLots(group, roadGrid, collider, chunkMgr, lampGlowMaterial, roadWetnessUniform);
  await nextPaint();
  buildResidentialYards(group, roadGrid, collider, foliageTex, flowerBushTex, chunkMgr, windTimeUniform);
  await breathe();
  const { parkedCars, fleet: parkedFleet } = buildParkedCars(
    group,
    roadGrid,
    collider,
    chunkMgr,
    [...lots.carSpots, ...CIRCLE_CARS]
  );

  await stage(80, 'Wiring up streetlights & planting trees…');
  await buildStreetlights(group, lampGlowMaterial, roadGrid, collider, chunkMgr, [
    ...lots.lamps.map(({ x, z }) => ({ x, z, y: getTerrainHeight(x, z), top: 8.65, power: 1.25 })),
    ...courtLamps,
    ...CIRCLE_LAMPS.map(([x, z]) => ({ x, z, y: getTerrainHeight(x, z), top: 8.6, power: 1 })),
  ]);
  await nextPaint();
  const isGrassTurf = (x: number, z: number): boolean =>
    isLandMaskGrass(x, z) && !blueLine.isInsideStationOrTrackEnvelope(x, z);
  // Every tree stands where the state's canopy map shows one
  buildRevereWater(group, chunkMgr, roadGrid, collider, drawnGround, oceanShader.river, windTimeUniform);
  buildStrandTrail(group, chunkMgr);
  buildHighSchoolSite(group, chunkMgr, collider);
  buildBreakwater(group, chunkMgr);
  buildEliotCircle(group, chunkMgr, lampGlowMaterial);
  const truckYard = new TruckYard(group, chunkMgr, collider);
  await breathe();
  // A few of the mapped crowns have their middle over a street
  const trees = [...mappedTrees().filter((t) => roadGrid.minCurbClearance(t.x, t.z) > -0.3 && !isInsideAthleticArea(t.x, t.z, 1) && !inRailCut(t.x, t.z, 0.8) && !nearDeck(t.x, t.z) && !clearedAtSuffolk(t.x, t.z) && !onStrandTrail(t.x, t.z, 0.4) && !onSchoolSite(t.x, t.z) && !onEliotCircle(t.x, t.z)), ...CIRCLE_TREES, ...SCHOOLYARD_TREES, ...courtyardTrees(), ...NORTHGATE_TREES, ...SUFFOLK_TREES];
  for (const { x, z, r } of trees) notePost(x, z, r > 1.5 ? 0.28 : 0.18);
  buildMappedTrees(group, chunkMgr, windTimeUniform, trees);
  await breathe();
  const farFiles = await farLoading;
  const farTowns = farFiles && await buildFarTowns(farFiles, group, chunkMgr, collider, oceanShader.material, { houses: new Set([...houses, ...blocks]), trees });
  if (farTowns) group.remove(westSkirt);
  await nextPaint();
  const mapEndBarriers = new MapEndBarriers(group, getWalkSurfaceY);
  const groundDetails = buildNaturalGroundDetails(group, {
    roadGrid,
    collider,
    chunkMgr,
    windTimeUniform,
    // Yards are mowed, so wild tufts stay away from buildings as well as pavement
    isInsideParkingLot: (x, z) =>
      lots.isInsideLot(x, z) || isPavedYard(x, z) || onStrandTrail(x, z, 0.3) || onSchoolSite(x, z) || onEliotCircle(x, z, 0.3) || collider.touches(x, z, 9),
    isGrassAt: isGrassTurf,
    isMarshAt,
    walkHeight: getWalkSurfaceY,
    trees,
  });
  await stage(86, 'Adding the finishing touches…');
  buildHeroStreetClutter(group, roadGrid, collider, chunkMgr);
  await breathe();
  const streetDetails = buildRevereStreetDetails(group, chunkMgr);
  buildStreetWear(group, roadGrid, collider, chunkMgr, trafficSignals.lines, lots.isInsideLot);
  await breathe();
  await buildAuditedFencesAndBarriers(group, collider, chunkMgr, (x, z) =>
    blueLine.isInsideStationOrTrackEnvelope(x, z)
  );

  const beaconsGroup = buildLandmarkBeacons();
  group.add(beaconsGroup);

  const checkpointMesh = buildCheckpointGate();
  group.add(checkpointMesh);

  await stage(90, 'Building the houses around you…');
  await houseStream.fill(start.x, start.z, nextPaint);
  const aerial = await aerialLoading;
  if (aerial) aerialGroundMat.map = aerialTexture(aerial);
  else {
    // Plain green, until the photo is here after all
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 4;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#3d6330';
    ctx.fillRect(0, 0, 4, 4);
    aerialGroundMat.map = new THREE.CanvasTexture(c);
    void loadPicture(aerialMapUrl).then((img) => img && (aerialGroundMat.map = aerialTexture(img)));
  }
  await stage(94, 'Ready to drive Revere!');

  let activeTimeOfDay: TimeOfDay = 'golden';
  let activeWeather = PICKED.clear;

  const syncRoadWetness = () => {
    if (activeWeather.kind === 'rain') {
      roadWetnessUniform.value = 0.98;
      rainIntensityUniform.value = 1.0;
    } else if (activeWeather.kind === 'mist') {
      roadWetnessUniform.value = Math.max(0.56, activeTimeOfDay === 'night' ? 0.85 : 0.58);
      rainIntensityUniform.value = 0.0;
    } else {
      roadWetnessUniform.value =
        activeTimeOfDay === 'night' ? 0.72 : activeTimeOfDay === 'golden' ? 0.32 : 0.08;
      // Plowed streets stay dark and wet
      if (activeWeather.kind === 'snow' || activeWeather.lying > 0.1) roadWetnessUniform.value = Math.max(0.5, roadWetnessUniform.value);
      rainIntensityUniform.value = 0.0;
    }
  };

  const setWeather = (now: WeatherNow) => {
    activeWeather = now;
    syncRoadWetness();
  };

  const setTimeAtmosphere = (time: TimeOfDay, sun?: [number, number, number]) => {
    activeTimeOfDay = time;
    farTowns?.setTimeOfDay(time);
    streetDetails.setTimeOfDay(time);
    heroLandmarks.setTimeOfDay(time);
    blueLine.setTimeOfDay(time);
    const emitLevel = time === 'night' ? 1.85 : time === 'golden' ? 0.55 : 0.0;
    for (const mat of buildingMaterials) {
      mat.emissiveIntensity = emitLevel;
    }
    interiorGlowUniform.value = time === 'night' ? 1.48 : time === 'golden' ? 0.48 : 0.0;
    syncRoadWetness();
    if (time === 'night') {
      lampGlowMaterial.color.setRGB(2.65, 1.95, 1.05);
      oceanShader.uniforms.uDeepColor.value.setHex(0x020914);
      oceanShader.uniforms.uShallowColor.value.setHex(0x061b2c);
      oceanShader.uniforms.uSkyColor.value.setHex(0x11223d);
      oceanShader.uniforms.uSunColor.value.setHex(0x74a4eb);
      oceanShader.uniforms.uSunDir.value.set(-220, 210, -180).normalize();
    } else if (time === 'golden') {
      lampGlowMaterial.color.setRGB(1.85, 1.28, 0.68);
      oceanShader.uniforms.uDeepColor.value.setHex(0x072438);
      oceanShader.uniforms.uShallowColor.value.setHex(0x165e6b);
      oceanShader.uniforms.uSkyColor.value.setHex(0xb9b3c2);
      oceanShader.uniforms.uSunColor.value.setHex(0xffcf9c);
      oceanShader.uniforms.uSunDir.value.set(-477, 38, 128).normalize();
    } else {
      lampGlowMaterial.color.setHex(0x7c8690);
      oceanShader.uniforms.uDeepColor.value.setHex(0x0f3b47);
      oceanShader.uniforms.uShallowColor.value.setHex(0x3a6b68);
      oceanShader.uniforms.uSkyColor.value.setHex(0x9ecae8);
      oceanShader.uniforms.uSunColor.value.setHex(0xfff2da);
      oceanShader.uniforms.uSunDir.value.set(255, 210, 175).normalize();
    }
    if (sun) oceanShader.uniforms.uSunDir.value.set(...sun).normalize();
    const aerialMat = aerialGround.material as THREE.MeshStandardMaterial;
    aerialMat.color.setHex(
      time === 'night' ? 0x62738c : time === 'golden' ? 0xfff2e4 : 0xffffff
    );
  };

  const setViewDistanceScale = (viewScale: number, shadowScale = viewScale) => {
    chunkMgr.setScales(viewScale, shadowScale);
  };

  const update = (dt: number, elapsed: number, focusX?: number, focusZ?: number, clock = elapsed) => {
    if (focusX !== undefined && focusZ !== undefined) {
      houseStream.update(focusX, focusZ);
      chunkMgr.update(focusX, focusZ);
      farTowns?.update();
      groundDetails.update(focusX, focusZ);
      mapEndBarriers.update(focusX, focusZ, clock);
      // Hide landmark beacons when close (<42m) or far (>950m) so they guide cleanly from afar without covering your car
      if (beaconsGroup.visible) {
        const bChildren = beaconsGroup.children;
        for (let i = 0; i < bChildren.length; i++) {
          const b = bChildren[i];
          const dx = b.position.x - focusX;
          const dz = b.position.z - focusZ;
          const d2 = dx * dx + dz * dz;
          b.visible = d2 > 42 * 42 && d2 < 950 * 950;
        }
      }
    }
    oceanShader.uniforms.uTime.value = elapsed;
    windTimeUniform.value = elapsed;
    parksAndCourts.updateNets(dt);
    trafficSignals.update(clock);

    if (checkpointMesh.visible) {
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.07;
      checkpointMesh.scale.set(pulse, 1, pulse);
      checkpointMesh.children[2].position.y = 8.5 + Math.sin(elapsed * 3.0) * 1.4;
    }
  };

  setTimeAtmosphere('golden');
  letSnowLie(group);

  return {
    group,
    buildingsGroup,
    roadsMesh,
    sidewalksMesh,
    getWalkSurfaceY,
    isGrassAt: isGrassTurf,
    constrainWalkPosition: heroLandmarks.constrainWalkPosition,
    footing: {
      height: getWalkSurfaceY,
      touches: (x, z, r) => collider.touches(x, z, r, 'walking'),
      toStreet: (x, z, but) => roadGrid.minOtherRoadClearance(x, z, but),
      streetAt: (x, z) => roadGrid.nearestRoad(x, z)?.road ?? -1,
      stopLines: trafficSignals.lines,
      stations: blueLine.stations,
    },
    basketballCourts: parksAndCourts.courts,
    tennisCourts: parksAndCourts.tennisCourts,
    blueLine,
    parkedCars,
    drawParkedCars: (camera) => {
      parkedFleet?.draw(camera);
      truckYard.draw(camera);
    },
    queryTrafficControl: trafficSignals.queryControl,
    queryStopLines: trafficSignals.stopLines,
    aerialGround,
    oceanMesh,
    beaconsGroup,
    lampGlowMaterial,
    buildingMaterials,
    collider,
    checkpointMesh,
    setTimeAtmosphere,
    setWeather,
    setViewDistanceScale,
    setInstantHouses: (on) => {
      houseStream.instant = on;
    },
    update,
  };
}
