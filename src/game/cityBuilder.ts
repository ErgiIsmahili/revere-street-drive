import * as THREE from 'three';
import {
  REVERE_CITY,
  REVERE_LANDMARKS,
  SIDEWALK_HEIGHT,
  BuildingData,
  getCoastXAtZ,
  getEffectiveRoadWidth,
  getRoadLaneSpec,
  getRoadSidewalkSpec,
  getSegmentSidewalkWidths,
  isOceanCoordinate,
  latLngToWorld,
  snapToNearestRoad,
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
  createGroundDetailTexture,
  createOceanShaderMaterial,
  createRadialGradientTexture,
  createRealGrassTextures,
  createRealSandTextures,
  createRoadMarkingTexture,
  createShingleRoofTextures,
  createSidewalkTexture,
  createStripedAwningTexture,
  createSummerFlowerBushTexture,
  createTreeBarkTexture,
  createTreeFoliageTexture,
  createUrbanGroundTexture,
  createWoodPicketFenceTexture,
  createWroughtIronFenceTexture,
  getStyleDoorOffsetRatio,
  isPhotoTintStyleIndex,
  isTwoHalfCommercialStyle,
} from './textures';
import { buildBrandedBuildings, isBespokeStandaloneBrand } from './brandBuildings';
import { drawBlock, isBlock, isPhotoBlock } from './revereBlocks';
import { buildMappedTrees, leafGlow, mappedTrees } from './revereTrees';
import { hasStreetDetail, isRebuiltDistrict } from './streetRegions';
import { buildSideStreetHydrants, buildUtilityPoles, hasWoodenPoles } from './revereUtilities';
import { buildRevereHouses, drivewayCars, houseShrubs, isHouse, isPavedYard } from './revereHouses';
import {
  buildRevereHeroLandmarks,
  isHeroLandmarkFootprint,
  isWalkablePlazaCanopyFootprint,
} from './heroLandmarks';
import { BlueLineSystem, BLUE_LINE_RAILWAY_INDICES, isObstructingBlueLineCorridor } from './blueLine';
import { buildRevereParkingLots, REVERE_PARKING_LOTS } from './parkingBuilder';
import { NPC_CAR_FLEET, mountChunkedParkedGlbFleet } from './npcVehicleFleet';
import { buildRevereStreetDetails } from './streetDetails';
import { buildNaturalGroundDetails } from './groundDetails';
import {
  getFootprintElevationRange,
  getTerrainGridLines,
  getTerrainHeight,
  getTerrainPitchRoll,
} from '../data/elevation';
import {
  BuiltBasketballCourt,
  BuiltTennisCourt,
  buildRevereParksAndCourts,
  isInsideAthleticArea,
  isNearBasketballCourt,
  isNearTennisCourt,
  registerSportsTerracePads,
} from './parksAndCourts';
import { buildRevereTrafficAndSigns, TrafficControlState } from './trafficAndSigns';
import {
  SpatialChunkManager,
  batchStaticGroupByMaterial,
  buildChunkedBufferMeshes,
  buildChunkedInstancedMesh,
  InstancedPlacement,
} from './spatialChunks';
import { upgradeInstancedGltfProp } from './externalModels';
import aerialMapUrl from '../assets/revere-aerial.jpg';

export type MapLayerMode = 'hybrid' | 'satellite' | 'street';
export type TimeOfDay = 'golden' | 'day' | 'night';

export interface ParkedCarSpot {
  x: number;
  z: number;
  heading: number;
  colorHex: number;
  isSuv: boolean;
}

import {
  BuildingCollider,
  SpatialColliderGrid,
  RoadClearanceGrid,
} from './spatialGrid';
export type { BuildingCollider } from './spatialGrid';
export { SpatialColliderGrid, RoadClearanceGrid } from './spatialGrid';

import type { WeatherMode } from './weather';

export interface CityWorld {
  group: THREE.Group;
  buildingsGroup: THREE.Group;
  roadsMesh: THREE.Group;
  sidewalksMesh: THREE.Group;
  getWalkSurfaceY: (x: number, z: number, currentY?: number) => number;
  constrainWalkPosition: (x: number, z: number, y: number) => { x: number; z: number } | null;
  basketballCourts: BuiltBasketballCourt[];
  tennisCourts: BuiltTennisCourt[];
  blueLine: BlueLineSystem;
  parkedCars: ParkedCarSpot[];
  queryTrafficControl: (x: number, z: number, ux: number, uz: number) => TrafficControlState;
  aerialGround: THREE.Mesh;
  vectorGround: THREE.Mesh;
  oceanMesh: THREE.Mesh;
  beaconsGroup: THREE.Group;
  lampGlowMaterial: THREE.MeshBasicMaterial;
  buildingMaterials: THREE.MeshStandardMaterial[];
  collider: SpatialColliderGrid;
  checkpointMesh: THREE.Group;
  setMapLayer: (mode: MapLayerMode) => void;
  setTimeAtmosphere: (time: TimeOfDay) => void;
  setWeather: (mode: WeatherMode) => void;
  setViewDistanceScale: (viewScale: number, shadowScale?: number) => void;
  update: (dt: number, elapsed: number, focusX?: number, focusZ?: number) => void;
}

interface GeomBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors?: number[];
  indices: number[];
}

function createBuffers(withColors = false): GeomBuffers {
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

function pickFacadeStyle(b: BuildingData): number {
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

function appendBuildingArchitecture(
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
  buf.positions.push(cx, getTerrainHeight(cx, cz) + yOffset, cz);
  buf.normals.push(0, 1, 0);
  buf.uvs.push(u, v);
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI * 2;
    const vx = cx + Math.cos(a) * radius;
    const vz = cz + Math.sin(a) * radius;
    buf.positions.push(vx, getTerrainHeight(vx, vz) + yOffset, vz);
    buf.normals.push(0, 1, 0);
    buf.uvs.push(u, v);
  }
  for (let s = 0; s < segs; s++) {
    buf.indices.push(centerIdx, centerIdx + 1 + s + 1, centerIdx + 1 + s);
  }
}

/** Distance between road cross-sections, in meters. */
const ROAD_STEP = 5;

/**
 * The ground, drawn on grid lines that match the elevation data. Afterwards any corner that would
 * lift the ground through a road is lowered, so grass never shows on top of pavement.
 */
function buildTerrainGeometry(worldW: number, worldD: number): THREE.PlaneGeometry {
  const { xs, zs } = getTerrainGridLines(4, worldW / 2, worldD / 2);
  const nx = xs.length;
  const nz = zs.length;
  const h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = getTerrainHeight(xs[i], zs[j]);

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
        // The middle of the road is drawn flat between its two edges
        const surface = (f: number): number => {
          const [x, z] = [ax + (bx - ax) * f, az + (bz - az) * f];
          if (side !== 0) return getTerrainHeight(x + ox, z + oz);
          return (getTerrainHeight(x - tz * half, z + tx * half) + getTerrainHeight(x + tz * half, z - tx * half)) / 2;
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

  const geom = new THREE.PlaneGeometry(worldW, worldD, nx - 1, nz - 1);
  geom.rotateX(-Math.PI / 2);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    pos.setXYZ(k, xs[i], h[k], zs[j]);
    uv.setXY(k, xs[i] / worldW + 0.5, 0.5 - zs[j] / worldD);
  }
  geom.computeVertexNormals();
  return geom;
}

/** Middle of each yellow pad on a corner ramp, which street furniture has to leave clear. */
const cornerRamps: [number, number][] = [];

function buildRoadsAndSidewalks(
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  roadWetnessUniform: { value: number },
  timeUniform: { value: number },
  rainIntensityUniform: { value: number }
): { roadsMesh: THREE.Group; sidewalksMesh: THREE.Group } {
  const roadBufByStyle: Record<RoadMarkingStyle, ReturnType<typeof createBuffers>> = {
    local: createBuffers(),
    major2: createBuffers(),
    major2p: createBuffers(),
    major3_21: createBuffers(),
    major3_12: createBuffers(),
    major4: createBuffers(),
    oneway1: createBuffers(),
    oneway2: createBuffers(),
    oneway3: createBuffers(),
    oneway4: createBuffers(),
  };
  const walkTopBuf = createBuffers();
  const curbFaceBuf = createBuffers();
  const tactileBuf = createBuffers();
  const crosswalkBuf = createBuffers();

  // Authentic real-world elevation hierarchy:
  // Ground = 0.00 < Local street = 0.075 < Arterial = 0.095 < Major Blvd = 0.115 < Crosswalks (+0.014) < Raised 3D Sidewalks = 0.24!
  // Car shadows (0.165) & underglow (0.17) sit cleanly above road & crosswalks, while sidewalks rise 12.5-16.5cm with vertical granite curbs!
  const walkY = SIDEWALK_HEIGHT;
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
    side: 1 | -1
  ) => {
    const base = walkTopBuf.positions.length / 3;
    const ya0 = getTerrainHeight(a0x, a0z) + yA;
    const ya1 = getTerrainHeight(a1x, a1z) + yA;
    const yb1 = getTerrainHeight(b1x, b1z) + yB;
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
      walkTopBuf.uvs.push(0, v0, 1, v0, 1, v1, 0, v1);
    } else {
      walkTopBuf.positions.push(
        a0x, ya0, a0z,
        b0x, yb0, b0z,
        b1x, yb1, b1z,
        a1x, ya1, a1z
      );
      walkTopBuf.uvs.push(0, v0, 0, v1, 1, v1, 1, v0);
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
    const road = REVERE_CITY.roads[rIdx];
    const pts = road.p;
    if (pts.length < 2) continue;
    const laneSpec = getRoadLaneSpec(road);
    const effW = laneSpec.effW;
    const halfW = effW * 0.5;
    let roadStyle: RoadMarkingStyle = 'local';
    if (road.t <= 1 || laneSpec.lanes >= 3 || (laneSpec.oneWay && laneSpec.lanes >= 2)) {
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
    const roadY = road.t === 0 ? 0.115 : road.t === 1 ? 0.095 : 0.075;
    const swSpec = getRoadSidewalkSpec(road);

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

      // 1. Road asphalt strip (subdivided every ~5m so asphalt hugs Beachmont & West Revere hills smoothly!)
      const px = nx * halfW;
      const pz = nz * halfW;
      const segDistStart = distAcc;
      distAcc += len;
      const subN = Math.max(1, Math.ceil(len / ROAD_STEP));
      for (let sub = 0; sub < subN; sub++) {
        const f0 = sub / subN;
        const f1 = (sub + 1) / subN;
        const sx0 = ax + dx * f0;
        const sz0 = az + dz * f0;
        const sx1 = ax + dx * f1;
        const sz1 = az + dz * f1;
        const v0 = (segDistStart + len * f0) / 14;
        const v1 = (segDistStart + len * f1) / 14;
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

        roadBuf.positions.push(
          sx0 - px, y0L, sz0 - pz,
          sx0 + px, y0R, sz0 + pz,
          sx1 + px, y1R, sz1 + pz,
          sx1 - px, y1L, sz1 - pz
        );
        roadBuf.normals.push(rnx, rny, rnz, rnx, rny, rnz, rnx, rny, rnz, rnx, rny, rnz);
        roadBuf.uvs.push(0, v0, 1, v0, 1, v1, 0, v1);
        roadBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }

      // Smooth asphalt joint disc at interior vertices (keeps road asphalt seamless on bends — NO sidewalk blobs!)
      if (i > 0) {
        appendFlatDisc(roadBuf, ax, roadY - 0.002, az, halfW, 8, 0.15, 0.5);
      }

      // 2. TRUE RAISED 3D SIDEWALKS + CHELMSFORD GRANITE CURBS + ADA CURB RAMPS (only on sidewalk-eligible roads!)
      if (!swSpec.hasSidewalk) continue;
      const { leftW, rightW } = getSegmentSidewalkWidths(road, nx);
      const sides: readonly (1 | -1)[] = [-1, 1];
      const sampleStep = 1.35;
      const steps = Math.max(1, Math.ceil(len / sampleStep));

      for (const side of sides) {
        const baseW = side === 1 ? rightW : leftW;
        if (baseW <= 0.1) continue;

        const sNx = nx * side;
        const sNz = nz * side;
        // Classify each fine sub-cell along this sidewalk edge: 0 = ok, 1 = blocked by cross-street, 2 = blocked by building
        const cellState = new Uint8Array(steps);
        const cellWidth = new Float32Array(steps);

        for (let k = 0; k < steps; k++) {
          const tMid = (k + 0.5) / steps;
          const cx = ax + dx * tMid;
          const cz = az + dz * tMid;
          const inX = cx + sNx * halfW;
          const inZ = cz + sNz * halfW;
          const midX = cx + sNx * (halfW + baseW * 0.5);
          const midZ = cz + sNz * (halfW + baseW * 0.5);

          // Strict cross-street intersection clipping (prevents sidewalks from ever poking into intersecting roads!)
          const midClear = roadGrid.minOtherRoadClearance(midX, midZ, rIdx);
          const inClear = roadGrid.minOtherRoadClearance(inX, inZ, rIdx);
          if (midClear < 0.14 || inClear < -0.18) {
            cellState[k] = 1;
            continue;
          }

          // Building clearance audit: dynamically narrow tight sidewalks so concrete never slices inside a house wall!
          let wEff = baseW;
          const outerX = cx + sNx * (halfW + wEff);
          const outerZ = cz + sNz * (halfW + wEff);
          if (collider.resolveCircle(outerX, outerZ, 0.12).hit) {
            const shrunk = Math.max(0.85, baseW * 0.58);
            const sOutX = cx + sNx * (halfW + shrunk);
            const sOutZ = cz + sNz * (halfW + shrunk);
            if (collider.resolveCircle(sOutX, sOutZ, 0.12).hit) {
              const tightX = cx + sNx * (halfW + 0.45);
              const tightZ = cz + sNz * (halfW + 0.45);
              if (collider.resolveCircle(tightX, tightZ, 0.14).hit) {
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
          const tFlat0 = cutStart && rampLen > 0 ? t0 + rampLen / len : t0;
          const tFlat1 = cutEnd && rampLen > 0 ? t1 - rampLen / len : t1;

          const ptAt = (t: number, distFromCenter: number, useStartMiter: boolean, useEndMiter: boolean) => {
            const ox = useStartMiter ? off0x : useEndMiter ? off1x : sNx;
            const oz = useStartMiter ? off0z : useEndMiter ? off1z : sNz;
            return [ax + dx * t + ox * distFromCenter, az + dz * t + oz * distFromCenter] as const;
          };

          const emitSpan = (
            st0: number,
            st1: number,
            y0: number,
            y1: number,
            miterA: boolean,
            miterB: boolean,
            addTactileAtStart: boolean,
            addTactileAtEnd: boolean
          ) => {
            if (st1 - st0 < 1e-4) return;
            const spanLen = (st1 - st0) * len;
            const subN = Math.max(1, Math.ceil(spanLen / 9.5));
            for (let sub = 0; sub < subN; sub++) {
              const f0 = sub / subN;
              const f1 = (sub + 1) / subN;
              const u0 = st0 + (st1 - st0) * f0;
              const u1 = st0 + (st1 - st0) * f1;
              const sy0 = y0 + (y1 - y0) * f0;
              const sy1 = y0 + (y1 - y0) * f1;
              const useMA = sub === 0 && miterA;
              const useMB = sub === subN - 1 && miterB;
              const [a0x, a0z] = ptAt(u0, halfW, useMA, false);
              const [a1x, a1z] = ptAt(u0, halfW + minW, useMA, false);
              const [b0x, b0z] = ptAt(u1, halfW, false, useMB);
              const [b1x, b1z] = ptAt(u1, halfW + minW, false, useMB);

              const sv0 = (segDistStart + u0 * len) / 6.0; // 4 concrete slabs per 6m tile = crisp 1.5m slabs!
              const sv1 = (segDistStart + u1 * len) / 6.0;
              pushWalkTopQuad(a0x, a0z, a1x, a1z, b1x, b1z, b0x, b0z, sy0, sy1, sv0, sv1, side);

              // Vertical street-facing Chelmsford granite curb face (faces into the road!)
              pushVerticalCurb(
                a0x, a0z, b0x, b0z,
                curbBotY, sy0, sy1,
                -sNx, -sNz,
                sv0, sv1,
                side === 1
              );
              // Vertical outer concrete edge skirt (grounds the raised 3D slab cleanly into sloped grass/yards)
              pushVerticalCurb(
                a1x, a1z, b1x, b1z,
                curbBotY, sy0, sy1,
                sNx, sNz,
                sv0, sv1,
                side === -1
              );
            }

            // Authentic yellow Massachusetts ADA cast-iron tactile warning pad at bottom of curb ramps
            if (addTactileAtStart) {
              const padFrac = Math.min(0.55, 0.5 / Math.max(0.4, (st1 - st0) * len));
              const pt1 = st0 + (st1 - st0) * padFrac;
              const py1 = y0 + (y1 - y0) * padFrac;
              const [p0x, p0z] = ptAt(st0 + 0.08 / len, halfW + 0.16, false, false);
              const [p1x, p1z] = ptAt(st0 + 0.08 / len, halfW + Math.max(0.45, minW - 0.16), false, false);
              const [q0x, q0z] = ptAt(pt1, halfW + 0.16, false, false);
              const [q1x, q1z] = ptAt(pt1, halfW + Math.max(0.45, minW - 0.16), false, false);
              pushTactilePad(p0x, p0z, p1x, p1z, q1x, q1z, q0x, q0z, y0, py1, side);
            }
            if (addTactileAtEnd) {
              const padFrac = Math.min(0.55, 0.5 / Math.max(0.4, (st1 - st0) * len));
              const pt0 = st1 - (st1 - st0) * padFrac;
              const py0 = y1 - (y1 - y0) * padFrac;
              const [p0x, p0z] = ptAt(pt0, halfW + 0.16, false, false);
              const [p1x, p1z] = ptAt(pt0, halfW + Math.max(0.45, minW - 0.16), false, false);
              const [q0x, q0z] = ptAt(st1 - 0.08 / len, halfW + 0.16, false, false);
              const [q1x, q1z] = ptAt(st1 - 0.08 / len, halfW + Math.max(0.45, minW - 0.16), false, false);
              pushTactilePad(p0x, p0z, p1x, p1z, q1x, q1z, q0x, q0z, py0, y1, side);
            }
          };

          if (cutStart && rampLen > 0) {
            emitSpan(t0, tFlat0, rampLowY, walkY, false, false, true, false);
          }
          emitSpan(
            tFlat0,
            tFlat1,
            walkY,
            walkY,
            useMiter0 && !(cutStart && rampLen > 0),
            useMiter1 && !(cutEnd && rampLen > 0),
            false,
            false
          );
          if (cutEnd && rampLen > 0) {
            emitSpan(tFlat1, t1, walkY, rampLowY, false, false, false, true);
          }
        }
      }
    }

    // Smooth asphalt end caps ONLY (no polygonal sidewalk discs!)
    const pFirst = pts[0];
    const pLast = pts[pts.length - 1];
    appendFlatDisc(roadBuf, pFirst[0], roadY - 0.002, pFirst[1], halfW, 8, 0.25, 0.5);
    appendFlatDisc(roadBuf, pLast[0], roadY - 0.002, pLast[1], halfW, 8, 0.25, 0.5);
  }

  // 3. Real Massachusetts Painted Ladder Crosswalks at audited pedestrian street intersections!
  for (const junc of junctionMap.values()) {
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
      if (leg.segLen < setback + 1.5) continue;

      const cx = junc.x + leg.dirX * setback;
      const cz = junc.z + leg.dirZ * setback;
      // Verify crosswalk center sits strictly clear of any other crossing road's asphalt
      if (roadGrid.minOtherRoadClearance(cx, cz, leg.roadIdx) < 0.35) continue;

      const rx = -leg.dirZ;
      const rz = leg.dirX;
      const usableHalfW = leg.halfW - 0.85;
      if (usableHalfW < 1.5) continue;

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
        const p0x = bx - rx * hw - leg.dirX * barHalfLen;
        const p0z = bz - rz * hw - leg.dirZ * barHalfLen;
        const p1x = bx + rx * hw - leg.dirX * barHalfLen;
        const p1z = bz + rz * hw - leg.dirZ * barHalfLen;
        const p2x = bx + rx * hw + leg.dirX * barHalfLen;
        const p2z = bz + rz * hw + leg.dirZ * barHalfLen;
        const p3x = bx - rx * hw + leg.dirX * barHalfLen;
        const p3z = bz - rz * hw + leg.dirZ * barHalfLen;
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

  const roadsMesh = new THREE.Group();
  const roadStyleOrder: RoadMarkingStyle[] = [
    'local',
    'major2',
    'major2p',
    'major3_21',
    'major3_12',
    'major4',
    'oneway1',
    'oneway2',
    'oneway3',
    'oneway4',
  ];
  for (const style of roadStyleOrder) {
    const buf = roadBufByStyle[style];
    if (buf.indices.length === 0) continue;
    const isMajor = style !== 'local';
    const { map, roughnessMap, normalMap } = createRoadMarkingTexture(style);
    const roadMat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap,
      normalMap,
      normalScale: new THREE.Vector2(isMajor ? 0.65 : 0.60, isMajor ? 0.65 : 0.60),
      roughness: isMajor ? 0.90 : 0.92,
      metalness: isMajor ? 0.08 : 0.06,
      envMapIntensity: isMajor ? 1.55 : 1.32,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uRoadWetness = roadWetnessUniform;
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uRainRate = rainIntensityUniform;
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
          float rvRoadHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float rvRoadNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(rvRoadHash(i), rvRoadHash(i + vec2(1.0, 0.0)), f.x),
              mix(rvRoadHash(i + vec2(0.0, 1.0)), rvRoadHash(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec2 rvW = vRevereRoadPos.xz;
          // Crisp multi-scale world-space asphalt mineral aggregate (eliminates wide-road stretch!)
          float rvGrainHi = rvRoadNoise(rvW * 7.5);
          float rvGrainMid = rvRoadNoise(rvW * 1.9);
          float rvMacroWear = rvRoadNoise(rvW * 0.14);
          diffuseColor.rgb *= (0.86 + 0.14 * rvGrainHi + 0.09 * rvGrainMid + 0.08 * rvMacroWear);

          // Authentic New England tar crack-sealing ribbons across weathered asphalt
          float rvCrackField = rvRoadNoise(rvW * 0.42 + vec2(rvMacroWear * 2.1, -rvGrainMid * 1.3));
          float rvTarCrack = 1.0 - smoothstep(0.0, 0.022, abs(rvCrackField - 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.42, rvTarCrack * 0.55);

          // Grounded curb-gutter contact AO darkening along both street edges
          #ifdef USE_MAP
            float rvEdgeDist = min(vMapUv.x, 1.0 - vMapUv.x);
            float rvGutterAo = mix(0.62, 1.0, smoothstep(0.0, 0.085, rvEdgeDist));
            diffuseColor.rgb *= rvGutterAo;
          #endif

          // Rainwater puddles & wet tarmac darkening
          float rvPudN = rvRoadNoise(rvW * 0.068) * 0.65 + rvRoadNoise(rvW * 0.21) * 0.35;
          float rvPuddle = smoothstep(0.50, 0.74, rvPudN) * uRoadWetness;
          float rvDamp = clamp(uRoadWetness * 0.55, 0.0, 0.55);
          diffuseColor.rgb *= mix(1.0, 0.74, rvDamp);
          diffuseColor.rgb *= mix(1.0, 0.54, rvPuddle);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          #ifdef USE_MAP
            float rvTrack = 1.0 - smoothstep(0.04, 0.17, abs(fract(vMapUv.x * 2.0) - 0.5));
            roughnessFactor *= mix(1.0, 0.80, rvTrack);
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
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          // Flatten asphalt grain inside standing puddles + add live concentric raindrop ripples during Rain!
          if (rvPuddle > 0.02) {
            normal = normalize(mix(normal, vec3(0.0, 0.0, 1.0), rvPuddle * 0.72));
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
    roadMat.customProgramCacheKey = () => 'revere-pbr-road-v2';
    buildChunkedBufferMeshes(buf, roadMat, roadsMesh, chunkMgr, finalizeGeometry, {
      chunkSize: 380,
      fixWinding: true,
      maxDist: isMajor ? 1180 : 620,
      receiveShadow: true,
    });
  }

  // Assemble raised 3D sidewalk group: broom-finished concrete top + vertical Chelmsford granite curbs + ADA tactile pads + crosswalks
  const sidewalksMesh = new THREE.Group();
  const { map: walkMap, normalMap: walkNormal, roughnessMap: walkRough } = createSidewalkTexture();
  const walkTopMat = new THREE.MeshStandardMaterial({
    map: walkMap,
    normalMap: walkNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: walkRough,
    roughness: 0.92,
    metalness: 0.03,
    envMapIntensity: 0.72,
  });
  walkTopMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoadWetness = roadWetnessUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRoadWetness;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float swWet = clamp(uRoadWetness * 0.65, 0.0, 0.65);
        diffuseColor.rgb *= mix(1.0, 0.66, swWet);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.24, clamp(uRoadWetness * 0.65, 0.0, 0.65));`
      );
  };
  walkTopMat.customProgramCacheKey = () => 'revere-sidewalk-wet-v1';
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
    buildChunkedBufferMeshes(curbFaceBuf, curbMat, sidewalksMesh, chunkMgr, finalizeGeometry, {
      chunkSize: 360,
      fixWinding: true,
      maxDist: 340,
      castShadow: false,
      receiveShadow: true,
    });
  }

  if (tactileBuf.indices.length > 0) {
    const tactileMat = new THREE.MeshStandardMaterial({
      color: 0xdca81b,
      roughness: 0.68,
      metalness: 0.14,
    });
    buildChunkedBufferMeshes(tactileBuf, tactileMat, sidewalksMesh, chunkMgr, finalizeGeometry, {
      chunkSize: 360,
      fixWinding: true,
      maxDist: 200,
      receiveShadow: true,
    });
  }

  if (crosswalkBuf.indices.length > 0) {
    const crosswalkMat = new THREE.MeshStandardMaterial({
      color: 0xebe9e2,
      roughness: 0.82,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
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

  // Historic Revere Beach pavilions + Point of Pines waterfront pavilion (exact real lat/lng)
  const pavilionGeo: [number, number, number][] = [
    [42.4046, -70.9906, 0.14], // South Revere Beach Pavilion
    [42.4084, -70.9904, 0.04], // Shirley Ave / Central Pavilion
    [42.4126, -70.9896, -0.14], // Wonderland / Bandstand Pavilion
    [42.4182, -70.9866, -0.26], // Oak Island Pavilion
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
      const px = (-dz / len) * 1.4;
      const pz = (dx / len) * 1.4;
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
        railBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        railBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }
  if (railBuf.indices.length > 0) {
    parent.add(
      new THREE.Mesh(
        finalizeGeometry(railBuf),
        new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.5, metalness: 0.65 })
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
        if (collider.resolveCircle(hx, hz, 0.5).hit) continue;
        hydrantSpots.push([hx, hz]);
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
          if (!hasStreetDetail(hx, hz) || roadGrid.minCurbClearance(hx, hz) < 0.3 || collider.resolveCircle(hx, hz, 0.5).hit) continue;
          sideStreetHydrants.push([hx, hz]);
          until += 110;
        }
        until -= len;
      }
    }
  }

  buildSideStreetHydrants(parent, chunkMgr, sideStreetHydrants);

  if (hydrantSpots.length > 0) {
    const hydrantFallback = new THREE.Group();
    parent.add(hydrantFallback);
    buildChunkedInstancedMesh(
      new THREE.CylinderGeometry(0.16, 0.2, 0.78, 8),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.42, metalness: 0.28 }),
      hydrantSpots.map(([x, z]) => ({ x, y: getTerrainHeight(x, z) + SIDEWALK_HEIGHT + 0.38, z })),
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
        y: getTerrainHeight(x, z) + SIDEWALK_HEIGHT,
        z,
        rotY: (i * 1.618) % (Math.PI * 2),
      })),
      parent,
      [hydrantFallback],
      chunkMgr,
      { chunkSize: 120, maxDist: 55 }
    );
  }

  // Revere Beach seawall & promenade benches — audited so segments NEVER cut across waterfront streets!
  const wallBuf = createBuffers();
  const railBuf = createBuffers();
  const wallSteps = 180;
  for (let i = 0; i < wallSteps; i++) {
    const za = -2650 + (5100 * i) / wallSteps;
    const zb = -2650 + (5100 * (i + 1)) / wallSteps;
    const xa = getCoastXAtZ(za) - 42;
    const xb = getCoastXAtZ(zb) - 42;
    const dx = xb - xa;
    const dz = zb - za;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const mx = (xa + xb) * 0.5;
    const mz = (za + zb) * 0.5;
    if (
      roadGrid.minCurbClearance(mx, mz) < 1.5 ||
      roadGrid.minCurbClearance(xa, za) < 1.2 ||
      roadGrid.minCurbClearance(xb, zb) < 1.2 ||
      collider.resolveCircle(mx, mz, 1.2).hit
    ) {
      continue;
    }
    const tx = dx / len, tz = dz / len;
    const nx = -tz, nz = tx;
    const wy = getTerrainHeight(mx, mz);
    appendOrientedBox(wallBuf, mx, wy - 0.8, mz, tx, tz, nx, nz, len + 0.15, 1.52, 0.48);
    appendOrientedBox(railBuf, mx, wy + 1.02, mz, tx, tz, nx, nz, len + 0.15, 0.08, 0.08);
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

  const benchSpots: [number, number][] = [];
  for (let i = 0; i < 60; i++) {
    const z = -2650 + i * 86;
    const x = getCoastXAtZ(z) - 46;
    if (roadGrid.minCurbClearance(x, z) >= 1.2 && !collider.resolveCircle(x, z, 1.0).hit) {
      benchSpots.push([x, z]);
    }
  }
  if (benchSpots.length > 0) {
    buildChunkedInstancedMesh(
      new THREE.BoxGeometry(0.75, 0.55, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.85 }),
      benchSpots.map(([x, z]) => ({ x, y: getTerrainHeight(x, z) + 0.35, z })),
      parent,
      chunkMgr,
      { chunkSize: 400, maxDist: 260 }
    );
  }

  // Colorful beach umbrellas & towels strictly on the open sandy beach (clear of all roads & houses!)
  const umbSpots: [number, number, number][] = [];
  for (let i = 0; i < 115; i++) {
    const z = -2550 + i * 44 + Math.sin(i * 3.7) * 12;
    const x = getCoastXAtZ(z) - 18 - ((i * 19) % 18);
    if (roadGrid.minCurbClearance(x, z) < 3.0 || collider.resolveCircle(x, z, 2.2).hit) continue;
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
      parent,
      chunkMgr,
      { chunkSize: 400, maxDist: 340 }
    );
    buildChunkedInstancedMesh(
      new THREE.ConeGeometry(1.55, 0.62, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }),
      topPlacements,
      parent,
      chunkMgr,
      { chunkSize: 400, maxDist: 420, useColors: true }
    );
    const towelGeom = new THREE.PlaneGeometry(1.15, 2.05);
    towelGeom.rotateX(-Math.PI / 2);
    buildChunkedInstancedMesh(
      towelGeom,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }),
      towelPlacements,
      parent,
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
): ParkedCarSpot[] {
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

  const MAX_STREET_CARS = 1150;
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
      nl === 'winthrop avenue'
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

  for (let oi = 0; oi < roadOrder.length && streetSpots.length < MAX_STREET_CARS; oi++) {
    const rIdx = roadOrder[oi];
    const road = REVERE_CITY.roads[rIdx];
    const laneSpec = getRoadLaneSpec(road);
    const effW = laneSpec.effW;
    // Never park in active travel lanes on highways, 3+/4-lane arterials, or multi-lane one-way roads!
    if (laneSpec.lanes >= 3) continue;
    if (laneSpec.oneWay && laneSpec.lanes >= 2) continue;
    // Narrow streets (<7.8m) have no room for a parking lane without blocking traffic
    if (effW < 7.8) continue;

    const nameLow = road.n.toLowerCase();
    const isBeachBlvd = nameLow.includes('revere beach boulevard');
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
    const parkingLaneW = laneSpec.hasCurbParking ? Math.min(2.15, effW * 0.165) : 1.95;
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
        // On Revere Beach Blvd, keep oceanfront east curb densely parked (matches real promenade!), west curb lighter
        const sideIsEast = nx * side > 0;
        if (isBeachBlvd && !sideIsEast && effW < 12.2) continue;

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
            !collider.resolveCircle(px, pz, 1.55).hit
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
            const occ = isBeachBlvd && sideIsEast ? 0.76 : isPaintedCorridor ? 0.66 : 0.55;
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
    ...lotCarSpots.map(([x, z, ang]) => ({ x, z, ang, y: getTerrainHeight(x, z) + 0.07 })),
    ...drivewayCars.map(([x, z, ang]) => ({ x, z, ang, y: getTerrainHeight(x, z) + 0.05 })),
  ];

  if (allSpots.length === 0) return [];

  const parkedCars: ParkedCarSpot[] = [];
  const fallbackPlacements: InstancedPlacement[] = [];
  const glbPlacementsByFleet = new Map<number, InstancedPlacement[]>();

  for (let i = 0; i < allSpots.length; i++) {
    const sp = allSpots[i];
    // Deterministic hash across all 9 downloaded CC0 realistic vehicle archetypes
    const fleetIdx = (i * 7 + Math.abs(Math.round(sp.x + sp.z))) % NPC_CAR_FLEET.length;
    const spec = NPC_CAR_FLEET[fleetIdx];
    const slope = getTerrainPitchRoll(sp.x, sp.z, sp.ang, 1.9);
    parkedCars.push({
      x: sp.x,
      z: sp.z,
      heading: sp.ang,
      colorHex: spec.colorHex,
      isSuv: spec.isSuv,
    });

    const glbList = glbPlacementsByFleet.get(fleetIdx) ?? [];
    glbList.push({
      x: sp.x,
      y: sp.y,
      z: sp.z,
      rx: slope.pitch,
      ry: -sp.ang,
      rz: -slope.roll,
      sx: 1,
      sy: 1,
      sz: 1,
    });
    glbPlacementsByFleet.set(fleetIdx, glbList);

    const sc = spec.isSuv ? 1.04 : 0.98;
    const sy = spec.isSuv ? 1.14 : 0.96;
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
      colorHex: spec.colorHex,
    });
  }

  // Instant frame-0 procedural fallback group (automatically hidden once real 3D GLB car fleet mounts!)
  const fallbackGroup = new THREE.Group();
  parent.add(fallbackGroup);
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

  // Mount 100% downloaded realistic CC0 3D car GLBs across all street & parking-lot spots!
  mountChunkedParkedGlbFleet(glbPlacementsByFleet, parent, fallbackGroup, chunkMgr);

  return parkedCars;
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
const isPlainBlock = (b: BuildingData): boolean => (isPhotoBlock(b) || (isBlock(b) && !isHouse(b))) && !isBespokeStandaloneBrand(b) && !isHeroLandmarkFootprint(b);
const isPlainHouse = (b: BuildingData): boolean => isHouse(b) && !isPhotoBlock(b) && !isBespokeStandaloneBrand(b) && !isHeroLandmarkFootprint(b);

function buildResidentialYards(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  foliageTex: THREE.CanvasTexture,
  flowerBushTex: THREE.CanvasTexture,
  chunkMgr: SpatialChunkManager
): void {
  const driveSpots: [number, number, number, number, number][] = [];
  const fenceSpots: [number, number, number, number, number][] = [];
  const bushSpots: [number, number, number][] = [];
  const flowerSpots: [number, number, number][] = [];

  for (let i = 0; i < REVERE_CITY.buildings.length; i++) {
    const b = REVERE_CITY.buildings[i];
    const arch = b.a ?? 3;
    if (arch !== 2 && arch !== 3 && arch !== 4 && arch !== 7) continue;
    if (!b.ob || isPlainHouse(b)) continue;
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
        if (collider.resolveCircle(bx, bz, 0.25).hit) continue;
        bushSpots.push([bx, bz, 0.78 + ((i * 13 + (side > 0 ? 3 : 0)) % 7) * 0.09]);
      }
      // Side-yard privacy shrubs / hedges between neighboring Revere houses
      if (i % 2 === 0 && bushSpots.length < 4200) {
        const sSign = i % 4 === 0 ? 1 : -1;
        const sx = cx + ftx * (sHalf + 0.85) * sSign + fnx * (fHalf * 0.22);
        const sz = cz + ftz * (sHalf + 0.85) * sSign + fnz * (fHalf * 0.22);
        if (roadGrid.minCurbClearance(sx, sz) >= 2.2 && !collider.resolveCircle(sx, sz, 0.28).hit) {
          bushSpots.push([sx, sz, 0.92 + ((i * 17) % 6) * 0.11]);
        }
      }
    }

    // Summer flowering perennials & hydrangea shrubs along front porches & yards
    if (flowerSpots.length < 1500 && i % 2 === 1) {
      const fSide = i % 4 === 1 ? -0.38 : 0.38;
      const flx = cx + fnx * (fHalf + 1.05) + ftx * (sHalf * fSide);
      const flz = cz + fnz * (fHalf + 1.05) + ftz * (sHalf * fSide);
      if (roadGrid.minCurbClearance(flx, flz) >= 2.0 && !collider.resolveCircle(flx, flz, 0.22).hit) {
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
        !collider.resolveCircle(dx, dz, 1.2).hit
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
        !collider.resolveCircle(fcx, fcz, 0.35).hit
      ) {
        fenceSpots.push([fcx, fcz, rotY, fLen, isWhite]);
      }
    }
  }

  bushSpots.push(...houseShrubs);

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
    if (collider.resolveCircle(px, z, 0.4).hit) continue;
    flowerSpots.push([px, z, 0.76]);
    flowerSpots.push([px, z + 1.4, 0.68]);
  }

  const bushGeom = buildLeafyBushGeometry();
  if (bushSpots.length > 0) {
    const bushPalette = [0x6ea858, 0x7cb864, 0x5c9648, 0x86c26b, 0x64a04f];
    buildChunkedInstancedMesh(
      bushGeom,
      new THREE.MeshStandardMaterial({
        map: foliageTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        color: 0xffffff,
        roughness: 0.82,
      }),
      bushSpots.map(([x, z, sc], i) => ({
        x,
        y: getTerrainHeight(x, z) - 0.08,
        z,
        ry: i * 1.1,
        sx: sc * 1.22,
        sy: sc * 0.96,
        sz: sc * 1.22,
        colorHex: bushPalette[i % bushPalette.length],
      })),
      parent,
      chunkMgr,
      { chunkSize: 320, maxDist: 220, receiveShadow: true, useColors: true }
    );
  }

  if (flowerSpots.length > 0) {
    // Classic New England summer garden palette: blue/lavender hydrangea, pink rose, warm daylily, crisp white
    const flowerPalette = [0xcbe4ff, 0xffd1e0, 0xffe4b8, 0xf2f7ef, 0xd9ccff, 0xc8f0c8];
    buildChunkedInstancedMesh(
      bushGeom,
      new THREE.MeshStandardMaterial({
        map: flowerBushTex,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        color: 0xffffff,
        roughness: 0.80,
      }),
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
      parent,
      chunkMgr,
      { chunkSize: 320, maxDist: 175, receiveShadow: true, useColors: true }
    );
  }
}

function buildStreetlights(
  parent: THREE.Group,
  lampGlowMaterial: THREE.MeshBasicMaterial,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager
): THREE.MeshBasicMaterial {
  const beachLampPositions: [number, number, number][] = [];
  const arterialLampPositions: [number, number, number][] = [];
  const residentialPolePositions: [number, number, number][] = [];

  for (const road of REVERE_CITY.roads) {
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
        while (d < len && beachLampPositions.length + arterialLampPositions.length < 780) {
          const t = d / len;
          const totalPlaced = beachLampPositions.length + arterialLampPositions.length;
          const side = totalPlaced % 2 === 0 ? 1 : -1;
          const lx = ax + dx * t + nx * offset * side;
          const lz = az + dz * t + nz * offset * side;
          if (roadGrid.minCurbClearance(lx, lz) >= 0.7 && !collider.resolveCircle(lx, lz, 0.6).hit) {
            const inX = -nx * side;
            const inZ = -nz * side;
            const armRotY = Math.atan2(inX, inZ);
            // Ornate Victorian coastal lamps belong STRICTLY along Revere Beach Blvd / Ocean Ave waterfront!
            const isRevereBeachPromenade =
              lx >= getCoastXAtZ(lz) - 115 && lz >= -1650 && lz <= 1650;
            if (isRevereBeachPromenade) {
              beachLampPositions.push([lx, lz, armRotY]);
            } else if (!(hasWoodenPoles(road) && hasStreetDetail(lx, lz))) {
              arterialLampPositions.push([lx, lz, armRotY]);
            }
          }
          d += spacing;
        }
        accum += len;
      }
    } else if (road.t === 2 && residentialPolePositions.length < 520) {
      // Authentic New England treated-wood utility poles along residential side streets
      const spacing = 48;
      for (let i = 0; i < pts.length - 1 && residentialPolePositions.length < 520; i++) {
        const ax = pts[i][0];
        const az = pts[i][1];
        const bx = pts[i + 1][0];
        const bz = pts[i + 1][1];
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 12) continue;
        const nx = -dz / len;
        const nz = dx / len;
        const offset = halfW + 1.35;

        let d = spacing - (accum % spacing);
        while (d < len && residentialPolePositions.length < 520) {
          const t = d / len;
          const side = 1;
          const lx = ax + dx * t + nx * offset * side;
          const lz = az + dz * t + nz * offset * side;
          const isBeach = lx >= getCoastXAtZ(lz) - 115 && lz >= -1650 && lz <= 1650;
          if (
            !isBeach &&
            !hasStreetDetail(lx, lz) &&
            roadGrid.minCurbClearance(lx, lz) >= 0.65 &&
            !collider.resolveCircle(lx, lz, 0.6).hit
          ) {
            const inX = -nx * side;
            const inZ = -nz * side;
            residentialPolePositions.push([lx, lz, Math.atan2(inX, inZ)]);
          }
          d += spacing;
        }
        accum += len;
      }
    }
  }

  const { lights: woodenPoleLights } = buildUtilityPoles(parent, hasStreetDetail, roadGrid, collider, chunkMgr, lampGlowMaterial, cornerRamps);

  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: createRadialGradientTexture(
      'rgba(255, 214, 140, 0.92)',
      'rgba(255, 168, 76, 0.34)',
      'rgba(255, 128, 36, 0)'
    ),
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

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
        y: getTerrainHeight(x, z) + SIDEWALK_HEIGHT - 0.14,
        z,
        ry: ang,
      })),
      parent,
      chunkMgr,
      { chunkSize: 340, maxDist: 420 }
    );
    buildChunkedInstancedMesh(
      lensGeom,
      lampGlowMaterial,
      arterialLampPositions.map(([x, z, ang]) => ({
        x,
        y: getTerrainHeight(x, z) + SIDEWALK_HEIGHT - 0.14,
        z,
        ry: ang,
      })),
      parent,
      chunkMgr,
      { chunkSize: 340, maxDist: 460 }
    );
  }

  // 2. Residential Neighborhood Side Streets: Authentic New England wooden utility poles + side cobra-head arms
  if (residentialPolePositions.length > 0) {
    const woodBuf = createBuffers();
    const metalBuf = createBuffers();
    const idMat = new THREE.Matrix4();

    const timber = new THREE.CylinderGeometry(0.11, 0.16, 8.6, 7);
    timber.translate(0, 4.3, 0);
    appendGeometryToBuffers(woodBuf, timber, idMat);
    timber.dispose();

    // Horizontal timber utility crossarm near pole top (parallel to street = X axis)
    const crossarm = new THREE.BoxGeometry(1.75, 0.12, 0.12);
    crossarm.translate(0, 8.15, 0);
    appendGeometryToBuffers(woodBuf, crossarm, idMat);
    crossarm.dispose();

    // Curved galvanized aluminum streetlamp mast arm cantilevered out toward road (+Z)
    const armA = new THREE.CylinderGeometry(0.036, 0.044, 1.45, 6);
    armA.rotateX(Math.PI * 0.40);
    armA.translate(0, 6.72, 0.65);
    appendGeometryToBuffers(metalBuf, armA, idMat);
    armA.dispose();

    const cobraHead = new THREE.BoxGeometry(0.32, 0.11, 0.74);
    cobraHead.translate(0, 7.05, 1.52);
    appendGeometryToBuffers(metalBuf, cobraHead, idMat);
    cobraHead.dispose();

    const resLens = new THREE.BoxGeometry(0.24, 0.05, 0.46);
    resLens.translate(0, 6.98, 1.54);

    const resPlacements = residentialPolePositions.map(([x, z, ang]) => ({
      x,
      y: getTerrainHeight(x, z) + SIDEWALK_HEIGHT - 0.14,
      z,
      ry: ang,
    }));
    buildChunkedInstancedMesh(
      finalizeGeometry(woodBuf),
      new THREE.MeshStandardMaterial({ color: 0x5c4738, roughness: 0.9, metalness: 0.04 }),
      resPlacements,
      parent,
      chunkMgr,
      { chunkSize: 300, maxDist: 290 }
    );
    buildChunkedInstancedMesh(
      finalizeGeometry(metalBuf),
      new THREE.MeshStandardMaterial({ color: 0x8b949e, roughness: 0.42, metalness: 0.68 }),
      resPlacements,
      parent,
      chunkMgr,
      { chunkSize: 300, maxDist: 260 }
    );
    buildChunkedInstancedMesh(
      resLens,
      lampGlowMaterial,
      resPlacements,
      parent,
      chunkMgr,
      { chunkSize: 300, maxDist: 300 }
    );
  }

  // 3. Revere Beach Coastal Promenade ONLY: Ornate Victorian cast-iron coastal lamps (street_lamp_01.glb)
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
        y: getTerrainHeight(x, z) + SIDEWALK_HEIGHT - 0.1,
        z,
        ry: ang,
      })),
      beachFallback,
      chunkMgr,
      { chunkSize: 340, maxDist: 420 }
    );

    const beachLens = new THREE.SphereGeometry(0.22, 8, 6);
    beachLens.translate(0, 6.75, 0);
    buildChunkedInstancedMesh(
      beachLens,
      lampGlowMaterial,
      beachLampPositions.map(([x, z, ang]) => ({
        x,
        y: getTerrainHeight(x, z) + SIDEWALK_HEIGHT - 0.1,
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
        y: getTerrainHeight(x, z) + SIDEWALK_HEIGHT - 0.1,
        z,
        rotY: ang,
      })),
      parent,
      [beachFallback],
      chunkMgr,
      { chunkSize: 180, maxDist: 180 }
    );
  }

  // Soft warm night road-surface light pools under arterial & coastal streetlights
  const poolTargets = [...arterialLampPositions, ...beachLampPositions, ...woodenPoleLights];
  if (poolTargets.length > 0) {
    const poolGeom = new THREE.PlaneGeometry(14.5, 14.5);
    poolGeom.rotateX(-Math.PI / 2);
    buildChunkedInstancedMesh(
      poolGeom,
      lampPoolMat,
      poolTargets.map(([x, z, ang]) => {
        const px = x + Math.sin(ang) * 2.2;
        const pz = z + Math.cos(ang) * 2.2;
        // Lie on the slope of the street, or half the glow ends up under the road
        const { pitch, roll } = getTerrainPitchRoll(px, pz, 0, 4.5);
        return {
          x: px,
          y: getTerrainHeight(px, pz) + 0.24,
          z: pz,
          rx: pitch,
          rz: -roll,
        };
      }),
      parent,
      chunkMgr,
      { chunkSize: 340, maxDist: 360 }
    );
  }

  return lampPoolMat;
}

/**
 * Compound tapered trunk + 4 forked main limbs + 3 secondary upper branches (1 draw call via InstancedMesh!).
 */
function buildTreeWoodGeometry(): THREE.BufferGeometry {
  const buf = createBuffers();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);

  // Flared oak/maple trunk
  const trunk = new THREE.CylinderGeometry(0.19, 0.39, 3.8, 8);
  m.makeTranslation(0, 1.85, 0);
  appendGeometryToBuffers(buf, trunk, m);

  // 4 primary angled forked boughs reaching out into the leafy crown
  const bough = new THREE.CylinderGeometry(0.065, 0.145, 2.35, 6);
  const boughs: [number, number, number, number, number, number][] = [
    [0.52, 3.85, 0.15, 0.25, 0.2, -0.52],
    [-0.48, 3.95, 0.32, 0.45, 1.4, 0.50],
    [0.18, 4.10, -0.52, -0.54, 2.6, -0.22],
    [-0.28, 3.75, -0.45, -0.48, 4.1, 0.38],
  ];
  for (const [bx, by, bz, rx, ry, rz] of boughs) {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    p.set(bx, by, bz);
    m.compose(p, q, s);
    appendGeometryToBuffers(buf, bough, m);
  }

  // 2 smaller upper leader branches
  const upper = new THREE.CylinderGeometry(0.04, 0.08, 1.55, 5);
  for (const [ux, uy, uz, rx, rz] of [
    [0.22, 4.95, 0.12, 0.2, -0.24],
    [-0.25, 5.05, -0.18, -0.26, 0.28],
  ] as [number, number, number, number, number][]) {
    e.set(rx, 0, rz);
    q.setFromEuler(e);
    p.set(ux, uy, uz);
    m.compose(p, q, s);
    appendGeometryToBuffers(buf, upper, m);
  }

  return finalizeGeometry(buf);
}

/**
 * Volumetric 14-card alpha-cutout deciduous leaf-cluster crown with soft outward-smoothed canopy normals
 * so every oak & maple shows hundreds of individual crisp sunlit leaves (zero blocky icosahedrons!).
 */
function buildLeafyCrownGeometry(): THREE.BufferGeometry {
  const buf = createBuffers();
  const card = new THREE.PlaneGeometry(3.55, 3.55);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const crownCenter = new THREE.Vector3(0, 4.65, 0);

  // 10 lush intersecting leaf-spray cards: 5 lower perimeter boughs + 3 mid-canopy + 2 top crown caps
  const cards: [number, number, number, number, number, number, number][] = [
    [1.35, 4.35, 0.12, 0.28, 0.18, 0.18, 1.04],
    [0.42, 4.42, 1.30, 0.30, 1.32, -0.15, 1.02],
    [-1.08, 4.32, 0.88, -0.26, 2.48, 0.16, 1.04],
    [-1.12, 4.40, -0.84, 0.28, 3.72, -0.16, 1.02],
    [0.52, 4.44, -1.24, -0.28, 5.05, 0.15, 1.00],
    [0.72, 5.42, 0.48, -0.44, 0.65, 0.22, 0.96],
    [-0.76, 5.48, 0.36, 0.42, 2.25, -0.22, 0.96],
    [0.05, 5.52, -0.82, -0.46, 4.10, 0.18, 0.95],
    [0.10, 6.22, 0.08, 1.18, 0.42, 0.14, 1.00],
    [-0.08, 5.12, -0.06, 0.20, 1.65, -0.10, 0.96],
  ];

  for (const [cx, cy, cz, rx, ry, rz, sc] of cards) {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    p.set(cx, cy, cz);
    s.set(sc, sc * 0.95, sc);
    m.compose(p, q, s);
    appendGeometryToBuffers(buf, card, m, crownCenter);
  }
  return finalizeGeometry(buf);
}

/**
 * Detailed New England oaks, maples & coastal trees with alpha-cutout leafy crowns and
 * strict RoadClearanceGrid + building + coastline auditing (GUARANTEED 0 trees in roads or houses!).
 */
function buildParkTrees(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  foliageTex: THREE.CanvasTexture,
  chunkMgr: SpatialChunkManager,
  windTimeUniform: { value: number },
  isInsideParkingLot?: (x: number, z: number) => boolean,
  isGrassAt?: (x: number, z: number) => boolean
): void {
  const spots: [number, number, number][] = [];
  const understoryBushes: [number, number, number][] = [];
  let seed = 9001;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const canPlaceTree = (x: number, z: number, curbPad = 3.0): boolean => {
    if (isOceanCoordinate(x, z)) return false;
    if (x > getCoastXAtZ(z) - 56) return false;
    if (isGrassAt && !isGrassAt(x, z)) return false;
    if (isInsideAthleticArea(x, z, 4.2)) return false;
    if (isInsideParkingLot && isInsideParkingLot(x, z)) return false;
    if (roadGrid.minCurbClearance(x, z) < curbPad) return false;
    if (collider.resolveCircle(x, z, 2.2).hit) return false;
    return true;
  };

  // 1. Dense summer park groves (Hill Park, Gibson Park, Fredericks Park, Harmon Park, Rumney Marsh edges)
  for (const poly of REVERE_CITY.parks) {
    if (poly.length < 3) continue;
    let cx = 0;
    let cz = 0;
    for (const p of poly) {
      cx += p[0];
      cz += p[1];
    }
    cx /= poly.length;
    cz /= poly.length;
    if (isInsideAthleticArea(cx, cz, 1.0)) continue;
    const count = Math.min(22, Math.max(6, Math.floor(poly.length * 0.85)));
    for (let i = 0; i < count && spots.length < 1050; i++) {
      const p = poly[Math.floor(rand() * poly.length)];
      const mix = 0.28 + rand() * 0.66;
      const tx = cx + (p[0] - cx) * mix + (rand() - 0.5) * 6.0;
      const tz = cz + (p[1] - cz) * mix + (rand() - 0.5) * 6.0;
      if (!canPlaceTree(tx, tz, 3.0)) continue;
      const sc = 0.92 + rand() * 0.62;
      spots.push([tx, tz, sc]);
      if (understoryBushes.length < 1300 && rand() < 0.72) {
        const ba = rand() * Math.PI * 2;
        const br = 1.6 + rand() * 2.2;
        const bx = tx + Math.cos(ba) * br;
        const bz = tz + Math.sin(ba) * br;
        if (canPlaceTree(bx, bz, 2.2)) {
          understoryBushes.push([bx, bz, 0.95 + rand() * 0.55]);
        }
      }
    }
  }

  // 2. Continuous lush August shade treeline along Revere Beach Blvd's west parkway (matches real summer Mapillary!)
  for (let z = -2650; z <= 2450 && spots.length < 1460; z += 13) {
    const rowOff = (Math.floor((z + 2650) / 13) % 2 === 0 ? 63 : 71) + (rand() - 0.5) * 5;
    const tx = getCoastXAtZ(z) - rowOff;
    if (!canPlaceTree(tx, z, 2.8)) continue;
    spots.push([tx, z, 1.02 + rand() * 0.56]);
    if (understoryBushes.length < 1300 && rand() < 0.65) {
      const bx = tx + (rand() - 0.5) * 4.5;
      const bz = z + (rand() - 0.5) * 5.0;
      if (canPlaceTree(bx, bz, 2.0)) {
        understoryBushes.push([bx, bz, 1.0 + rand() * 0.45]);
      }
    }
  }

  // 3. Mature New England street trees along major corridors & neighborhood avenues
  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length && spots.length < 2250; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    const nl = road.n.toLowerCase();
    const isTreeCorridor =
      nl === 'beach street' ||
      nl === 'revere street' ||
      nl === 'winthrop avenue' ||
      nl === 'park avenue' ||
      nl === 'mountain avenue' ||
      nl === 'proctor avenue' ||
      nl === 'shirley avenue' ||
      nl === 'broadway' ||
      nl === 'malden street' ||
      nl === 'salem street' ||
      nl === 'washington avenue' ||
      nl === 'north shore road' ||
      nl === 'squire road' ||
      nl === 'american legion highway';
    if (!isTreeCorridor || road.p.length < 2) continue;
    const off = getEffectiveRoadWidth(road) * 0.5 + 3.6;
    for (let si = 0; si < road.p.length - 1 && spots.length < 2250; si++) {
      const a = road.p[si];
      const b = road.p[si + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      for (let d = 7; d < len - 5 && spots.length < 2250; d += 16 + rand() * 9) {
        const side = (rIdx + si + Math.round(d)) % 2 === 0 ? 1 : -1;
        const tx = a[0] + ux * d + nx * off * side;
        const tz = a[1] + uz * d + nz * off * side;
        if (!canPlaceTree(tx, tz, 2.9)) continue;
        spots.push([tx, tz, 0.94 + rand() * 0.56]);
      }
    }
  }

  // 4. Residential neighborhood street trees across ALL street segments (not just segment 0!)
  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length && spots.length < 2900; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    if (road.t !== 2 || road.p.length < 2) continue;
    const off = getEffectiveRoadWidth(road) * 0.5 + 3.8;
    for (let si = 0; si < road.p.length - 1 && spots.length < 2900; si++) {
      const a = road.p[si];
      const b = road.p[si + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 14) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      for (let d = 8; d < len - 6 && spots.length < 2900; d += 22 + rand() * 12) {
        const side = (rIdx + si + Math.round(d)) % 2 === 0 ? 1 : -1;
        const tx = a[0] + ux * d + nx * off * side;
        const tz = a[1] + uz * d + nz * off * side;
        if (!canPlaceTree(tx, tz, 2.9)) continue;
        spots.push([tx, tz, 0.88 + rand() * 0.52]);
      }
    }
  }

  // 5. Summer backyard & side-yard mature canopy trees rising behind/between Revere houses!
  for (let bi = 0; bi < REVERE_CITY.buildings.length && spots.length < 3650; bi += 2) {
    const b = REVERE_CITY.buildings[bi];
    const arch = b.a ?? 3;
    if (arch !== 2 && arch !== 3 && arch !== 4 && arch !== 7) continue;
    if (!b.ob) continue;
    const [cx, cz, ux, uz, hl, hw] = b.ob;
    const vx = -uz;
    const vz = ux;
    const fx = b.f !== undefined ? Math.sin(b.f) : vx;
    const fz = b.f !== undefined ? Math.cos(b.f) : vz;
    const backDist = Math.max(hl, hw) + 4.2 + rand() * 3.5;
    const sideShift = (rand() - 0.5) * 6.0;
    const tx = cx - fx * backDist + (-fz) * sideShift;
    const tz = cz - fz * backDist + fx * sideShift;
    if (!canPlaceTree(tx, tz, 2.8)) continue;
    spots.push([tx, tz, 0.96 + rand() * 0.62]);
    if (understoryBushes.length < 1300 && rand() < 0.35) {
      const bx = tx + (rand() - 0.5) * 3.2;
      const bz = tz + (rand() - 0.5) * 3.2;
      if (canPlaceTree(bx, bz, 2.0)) {
        understoryBushes.push([bx, bz, 0.9 + rand() * 0.45]);
      }
    }
  }

  // Rebuilt neighborhoods use the state's canopy map instead of evenly spaced trees
  buildMappedTrees(parent, chunkMgr, windTimeUniform, mappedTrees(isRebuiltDistrict).filter((t) => !isInsideAthleticArea(t.x, t.z, 1)));
  for (const list of [spots, understoryBushes]) {
    let kept = 0;
    for (const s of list) if (!hasStreetDetail(s[0], s[1])) list[kept++] = s;
    list.length = kept;
  }

  if (spots.length === 0) return;

  const barkTex = createTreeBarkTexture();
  const woodGeom = buildTreeWoodGeometry();
  const woodMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    roughness: 0.95,
    metalness: 0.01,
    envMapIntensity: 0.55,
  });

  const crownGeom = buildLeafyCrownGeometry();
  const crownMat = new THREE.MeshStandardMaterial({
    map: foliageTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.01,
    envMapIntensity: 0.52,
  });
  crownMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        varying float vCanopyAo;
        varying float vCanopyTop;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Volumetric canopy self-shadowing AO (rich dark shade under & inside crown, sunlit upper/outer tips!)
        float cRadial = clamp(length(position - vec3(0.0, 4.65, 0.0)) / 2.65, 0.0, 1.0);
        float cVert = clamp((position.y - 3.1) / 3.4, 0.0, 1.0);
        vCanopyAo = mix(0.48, 1.12, clamp(cVert * 0.62 + cRadial * 0.48, 0.0, 1.0));
        vCanopyTop = cVert;

        float windH = clamp((position.y - 2.2) * 0.22, 0.0, 1.0);
        vec3 instOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float phase = uWindTime * 1.65 + (instOrigin.x + position.x) * 0.23 + (instOrigin.z + position.z) * 0.19;
        float sway = sin(phase) * 0.14 + cos(phase * 1.7 + 0.6) * 0.05;
        transformed.x += sway * windH;
        transformed.z += sway * 0.65 * windH;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vCanopyAo;
        varying float vCanopyTop;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Rich shaded foliage core + warm translucent backlit leaf highlights on crown tips
        vec3 sssTint = mix(vec3(0.84, 0.92, 0.86), vec3(1.12, 1.08, 0.84), vCanopyTop);
        diffuseColor.rgb *= vCanopyAo * sssTint;`
      );
  };
  crownMat.customProgramCacheKey = () => 'revere-tree-wind-ao-v2';

  // Custom alpha-tested depth material so tree crowns cast real organic DAPPLED LEAF SHADOWS across Revere!
  const crownDepthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: foliageTex,
    alphaTest: 0.42,
  });

  // Authentic photographic New England summer oak, maple, linden & coastal sycamore hues (never neon!)
  const canopyTints = [
    0x5e7d4b,
    0x4e6e3e,
    0x6a8954,
    0x466638,
    0x728d58,
    0x547444,
  ];
  const placements: InstancedPlacement[] = spots.map(([x, z, scale], i) => {
    const yaw = i * 1.618;
    const tilt = ((i % 7) - 3) * 0.015;
    const lushScale = scale * 1.12;
    return {
      x,
      y: getTerrainHeight(x, z) - 0.22,
      z,
      rx: tilt,
      ry: yaw,
      rz: -tilt * 0.7,
      sx: lushScale,
      sy: lushScale * (0.94 + (i % 5) * 0.045),
      sz: lushScale,
      colorHex: canopyTints[i % canopyTints.length],
    };
  });

  buildChunkedInstancedMesh(woodGeom, woodMat, placements, parent, chunkMgr, {
    chunkSize: 280,
    maxDist: 620,
    shadowDist: 105,
    castShadow: true,
    receiveShadow: true,
  });
  const crownMeshes = buildChunkedInstancedMesh(crownGeom, crownMat, placements, parent, chunkMgr, {
    chunkSize: 280,
    maxDist: 680,
    shadowDist: 105,
    castShadow: true,
    receiveShadow: true,
    useColors: true,
  });
  for (let i = 0; i < crownMeshes.length; i++) {
    crownMeshes[i].customDepthMaterial = crownDepthMat;
  }

  // Park, treeline & backyard understory bushes (shared lightweight geometry + foliageTex)
  if (understoryBushes.length > 0) {
    const understoryGeom = buildLeafyBushGeometry();
    const understoryPalette = [0x3f6334, 0x4b703c, 0x35562c, 0x547842, 0x456938];
    buildChunkedInstancedMesh(
      understoryGeom,
      new THREE.MeshStandardMaterial({
        map: foliageTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        color: 0xffffff,
        roughness: 0.88,
        envMapIntensity: 0.5,
      }),
      understoryBushes.map(([x, z, sc], i) => ({
        x,
        y: getTerrainHeight(x, z) - 0.1,
        z,
        ry: i * 1.37,
        sx: sc * 1.38,
        sy: sc * 1.05,
        sz: sc * 1.38,
        colorHex: understoryPalette[i % understoryPalette.length],
      })),
      parent,
      chunkMgr,
      { chunkSize: 280, maxDist: 210, receiveShadow: true, useColors: true }
    );
  }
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
      if (collider.resolveCircle(px, pz, 1.6).hit) continue;
      if (tooClose(px, pz, 58)) continue;

      const yaw = Math.atan2(tx, tz) + (side > 0 ? 0 : Math.PI);
      placed.push([px, pz]);

      if (placed.length % 3 === 0) {
        // MBTA Bus Shelter (dark steel frame + glass back/sides + sloped canopy + bench)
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
function buildAuditedFencesAndBarriers(
  parent: THREE.Group,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  isInsideRailEnvelope?: (x: number, z: number) => boolean
): void {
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
    const pts = f.p;
    if (pts.length < 2) continue;
    const kind = f.k;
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

      // Keep all 13 playable Revere basketball courts & 8 tennis courts open for pedestrian walk-in access
      if (
        (kind === 0 || kind === 1) &&
        (isNearBasketballCourt(mx, mz, 7.5) || isNearTennisCourt(mx, mz, 5.5))
      ) {
        continue;
      }

      // Keep MBTA Blue Line double tracks and all 4 station platforms clear of misaligned OSM corridor fences
      if (isInsideRailEnvelope && (isInsideRailEnvelope(mx, mz) || isInsideRailEnvelope(ax, az) || isInsideRailEnvelope(bx, bz))) {
        continue;
      }

      // Register solid physical barrier collision (verified >= +1.25m clear of all road curbs)
      collider.addBarrierSegment(ax, az, bx, bz);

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
 *   G = Lush New England grass (parks, residential yards, lawns & marshlands)
 *   B = Paved urban / commercial lots (around storefronts, towers & brick apartments)
 */
function createLandUseMaskTexture(
  worldW: number,
  worldD: number,
  compact = false
): {
  tex: THREE.CanvasTexture;
  isGrassAt: (wx: number, wz: number) => boolean;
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

  // Paved urban courtyards & aprons around commercial plazas, towers, supermarkets & brick complexes
  ctx.fillStyle = 'rgba(0, 12, 245, 0.85)';
  for (const b of REVERE_CITY.buildings) {
    const arch = b.a ?? 3;
    if (arch !== 0 && arch !== 1 && arch !== 5 && arch !== 8) continue;
    let cx = 0;
    let cz = 0;
    let radiusM = 18;
    if (b.ob) {
      cx = b.ob[0];
      cz = b.ob[1];
      radiusM = Math.max(b.ob[4], b.ob[5]) + (arch === 1 ? 26 : 16);
    } else if (b.p.length >= 3) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const pt of b.p) {
        if (pt[0] < minX) minX = pt[0];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minZ) minZ = pt[1];
        if (pt[1] > maxZ) maxZ = pt[1];
      }
      cx = (minX + maxX) * 0.5;
      cz = (minZ + maxZ) * 0.5;
      radiusM = Math.max(maxX - minX, maxZ - minZ) * 0.58 + 30;
    } else {
      continue;
    }
    const rad = Math.max(2.6, (radiusM / worldW) * S);
    ctx.beginPath();
    ctx.arc(toX(cx), toY(cz), rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Exact real OpenStreetMap Revere surface parking lots (crisp paved asphalt in distant LOD too!)
  ctx.fillStyle = 'rgb(0, 0, 255)';
  for (const lot of REVERE_PARKING_LOTS) {
    const poly = lot.p;
    if (poly.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(toX(poly[0][0]), toY(poly[0][1]));
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(toX(poly[i][0]), toY(poly[i][1]));
    }
    ctx.closePath();
    ctx.fill();
  }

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

  // Revere Beach, Short Beach & Point of Pines sandy shoreline strip + beach polygons
  ctx.fillStyle = 'rgb(255, 0, 0)';
  for (const poly of REVERE_CITY.beaches) {
    if (poly.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(toX(poly[0][0]), toY(poly[0][1]));
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(toX(poly[i][0]), toY(poly[i][1]));
    }
    ctx.closePath();
    ctx.fill();
  }

  // Keep the Revere Beach Blvd grassy promenade verge (west of seawall at coastX - 42) lush green grass!
  ctx.fillStyle = 'rgb(0, 245, 10)';
  ctx.beginPath();
  const promSteps = 80;
  for (let i = 0; i <= promSteps; i++) {
    const wz = -1750 + (3500 * i) / promSteps;
    const wx = getCoastXAtZ(wz) - 68;
    if (i === 0) ctx.moveTo(toX(wx), toY(wz));
    else ctx.lineTo(toX(wx), toY(wz));
  }
  for (let i = promSteps; i >= 0; i--) {
    const wz = -1750 + (3500 * i) / promSteps;
    const wx = getCoastXAtZ(wz) - 42.6;
    ctx.lineTo(toX(wx), toY(wz));
  }
  ctx.closePath();
  ctx.fill();

  // Continuous sandy beach ribbon strictly EAST of the Revere Beach seawall (coastX - 42) along the true shoreline
  ctx.fillStyle = 'rgb(255, 0, 0)';
  ctx.beginPath();
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const wz = -worldD * 0.5 + (worldD * i) / steps;
    const wx = getCoastXAtZ(wz) - 41.2;
    if (i === 0) ctx.moveTo(toX(wx), toY(wz));
    else ctx.lineTo(toX(wx), toY(wz));
  }
  for (let i = steps; i >= 0; i--) {
    const wz = -worldD * 0.5 + (worldD * i) / steps;
    const wx = getCoastXAtZ(wz) + 60;
    ctx.lineTo(toX(wx), toY(wz));
  }
  ctx.closePath();
  ctx.fill();

  // Downsample into a lightweight 512x512 grass-only bitmap so 3D grass tufts & street trees NEVER spawn on paved plazas!
  const MS = 512;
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
    grassGrid[i] = g > 140 && b < 115 && r < 80 ? 1 : 0;
  }
  const isGrassAt = (wx: number, wz: number): boolean => {
    const px = Math.floor(((wx + worldW * 0.5) / worldW) * MS);
    const py = Math.floor(((wz + worldD * 0.5) / worldD) * MS);
    if (px < 0 || px >= MS || py < 0 || py >= MS) return false;
    return grassGrid[py * MS + px] === 1;
  };

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return { tex, isGrassAt };
}

export async function buildRevereWorld(
  renderer: THREE.WebGLRenderer,
  onProgress?: (pct: number, label: string) => void,
  compactTextures = false
): Promise<CityWorld> {
  // Register level graded terrace pads for all sports courts & Della Russo Stadium BEFORE displacing terrain or placing buildings/roads!
  registerSportsTerracePads();
  const group = new THREE.Group();
  const { worldW, worldD } = REVERE_CITY.meta;

  onProgress?.(16, 'Building lush New England grass, beach sand & Revere terrain…');

  const loader = new THREE.TextureLoader();
  const aerialTex = await new Promise<THREE.Texture>((resolve) => {
    loader.load(
      aerialMapUrl,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        resolve(tex);
      },
      undefined,
      () => {
        const c = document.createElement('canvas');
        c.width = 4;
        c.height = 4;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#3d6330';
        ctx.fillRect(0, 0, 4, 4);
        resolve(new THREE.CanvasTexture(c));
      }
    );
  });

  const groundDetailTex = createGroundDetailTexture();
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
  const { tex: landMaskTex, isGrassAt: isLandMaskGrass } = createLandUseMaskTexture(
    worldW,
    worldD,
    compactTextures
  );
  const proceduralGroundUniform = { value: 1.0 }; // 1 = crisp real grass/sand/urban PBR, 0 = raw MassGIS aerial

  const aerialGroundMat = new THREE.MeshStandardMaterial({
    map: aerialTex,
    roughness: 0.94,
    metalness: 0.01,
    envMapIntensity: 0.54,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  aerialGroundMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailTex = { value: groundDetailTex };
    shader.uniforms.uGrassTex = { value: grassMap };
    shader.uniforms.uGrassNor = { value: grassNor };
    shader.uniforms.uGrassRough = { value: grassRough };
    shader.uniforms.uSandTex = { value: sandMap };
    shader.uniforms.uSandNor = { value: sandNor };
    shader.uniforms.uSandRough = { value: sandRough };
    shader.uniforms.uUrbanTex = { value: urbanGroundMap };
    shader.uniforms.uLandMask = { value: landMaskTex };
    shader.uniforms.uProceduralMode = proceduralGroundUniform;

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
         uniform sampler2D uDetailTex;
         uniform sampler2D uGrassTex;
         uniform sampler2D uGrassNor;
         uniform sampler2D uGrassRough;
         uniform sampler2D uSandTex;
         uniform sampler2D uSandNor;
         uniform sampler2D uSandRough;
         uniform sampler2D uUrbanTex;
         uniform sampler2D uLandMask;
         uniform float uProceduralMode;
         varying vec3 vGroundWorld;
         varying vec3 vTerrainViewT;`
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
         if (uProceduralMode > 0.5) {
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
           wUrban = clamp(max(mask.b, satPaved * 0.42), 0.0, 1.0) * (1.0 - wSand);
           wGrass = max(0.0, 1.0 - wSand - wUrban);

           // Smooth coastal wet-sand darkening as beach slopes down toward the Atlantic waterline
           sandDamp = wSand * smoothstep(1.25, 0.02, vGroundWorld.y);
           realSand = mix(realSand, realSand * vec3(0.55, 0.51, 0.45), sandDamp * 0.85);

           diffuseColor.rgb = realSand * wSand + realGrass * wGrass + realUrban * wUrban;
         } else {
           float gFine = texture2D(uDetailTex, wp * 0.14).r;
           float gFade = 1.0 - smoothstep(45.0, 240.0, length(vViewPosition));
           diffuseColor.rgb *= mix(1.0, 0.82 + gFine * 0.36, gFade * 0.78);
         }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         if (uProceduralMode > 0.5) {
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
         if (uProceduralMode > 0.5) {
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
  const terrainGeom = buildTerrainGeometry(worldW, worldD);
  const aerialGround = new THREE.Mesh(terrainGeom, aerialGroundMat);
  aerialGround.receiveShadow = true;
  group.add(aerialGround);

  const vectorGround = new THREE.Mesh(
    terrainGeom,
    new THREE.MeshStandardMaterial({
      color: 0x385930,
      roughness: 0.95,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    })
  );
  vectorGround.position.y = -0.02;
  vectorGround.visible = false;
  group.add(vectorGround);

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
    new THREE.MeshStandardMaterial({ color: 0x3b5832, roughness: 1.0 })
  );
  group.add(westSkirt);

  // Build curving ocean ribbon east of Revere's actual shoreline (extends slightly inland under sloping sand so waterline meets seamlessly!)
  const oceanShader = createOceanShaderMaterial();
  oceanShader.uniforms.uShoreX.value = worldW / 2 - 40;
  const oceanBuf = createBuffers();
  const coastSteps = 44;
  const zMin = -worldD * 0.5 - 2400;
  const zMax = worldD * 0.5 + 2400;
  const oceanEastX = worldW * 0.5 + 5200;
  for (let i = 0; i < coastSteps; i++) {
    const za = zMin + ((zMax - zMin) * i) / coastSteps;
    const zb = zMin + ((zMax - zMin) * (i + 1)) / coastSteps;
    const xa = getCoastXAtZ(za) - 10;
    const xb = getCoastXAtZ(zb) - 10;
    const base = oceanBuf.positions.length / 3;
    oceanBuf.positions.push(
      xa, -0.14, za,
      oceanEastX, -0.14, za,
      oceanEastX, -0.14, zb,
      xb, -0.14, zb
    );
    oceanBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    oceanBuf.uvs.push(0, i, 1, i, 1, i + 1, 0, i + 1);
    oceanBuf.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const oceanMesh = new THREE.Mesh(finalizeGeometry(oceanBuf, true), oceanShader.material);
  group.add(oceanMesh);

  onProgress?.(
    42,
    `Constructing ${REVERE_CITY.buildings.length.toLocaleString()} Revere & Point of Pines homes…`
  );

  const chunkMgr = new SpatialChunkManager();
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

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of b.p) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    collider.add({ minX, maxX, minZ, maxZ, pts: b.p, addr: b.n || b.ad });
  }

  const interiorGlowUniform = { value: 0.55 };
  const buildingMaterials: THREE.MeshStandardMaterial[] = [];
  for (let s = 0; s < FACADE_STYLE_COUNT; s++) {
    if (wallBatches[s].indices.length === 0) continue;
    const { map, emissiveMap, roughnessMap, normalMap } = createBuildingFacadeTextures(
      s,
      compactTextures
    );
    const isGlassTower = s === 0 || s === 2;
    const isMetal = s === 9;
    const isTint = isPhotoTintStyle(s);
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
           vec3 balancedTint = clamp(vColor * ${(0.88 / PHOTO_TINT_BASE_LINEAR).toFixed(4)}, vec3(0.18), vec3(1.18));
           diffuseColor.rgb *= mix(vec3(1.0), balancedTint, sidingMask);
         #endif`
      : '';
    mat.onBeforeCompile = (shader) => {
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
    mat.customProgramCacheKey = () => (isTint ? 'revere-bldg-tint-v3' : 'revere-bldg-plain-v3');
    buildingMaterials.push(mat);
    buildChunkedBufferMeshes(wallBatches[s], mat, buildingsGroup, chunkMgr, finalizeGeometry, {
      chunkSize: 540,
      fixWinding: true,
      maxDist: isGlassTower ? 1150 : 720,
      shadowDist: 125,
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

  onProgress?.(72, 'Building Northgate chains, local restaurants, roads & leafy trees…');

  const roadGrid = new RoadClearanceGrid();
  const foliageTex = createTreeFoliageTexture();
  const flowerBushTex = createSummerFlowerBushTexture();

  const roadWetnessUniform = { value: 0.55 };
  const windTimeUniform = { value: 0 };
  const rainIntensityUniform = { value: 0 };
  const { roadsMesh, sidewalksMesh } = buildRoadsAndSidewalks(
    roadGrid,
    collider,
    chunkMgr,
    roadWetnessUniform,
    windTimeUniform,
    rainIntensityUniform
  );
  group.add(sidewalksMesh, roadsMesh);

  buildingMaterials.push(
    buildRevereHouses(houses, buildingsGroup, chunkMgr, { map: shingleMap, normalMap: shingleNormal }, {
      curb: (x, z) => roadGrid.minCurbClearance(x, z),
      blocked: (x, z, radius) => collider.resolveCircle(x, z, radius).hit,
    }, { list: blocks, draw: drawBlock })
  );

  const lampGlowMaterial = new THREE.MeshBasicMaterial({ color: 0xffd58a, toneMapped: false });
  const parksTempGroup = new THREE.Group();
  const parksAndCourts = buildRevereParksAndCourts(parksTempGroup, lampGlowMaterial);
  batchStaticGroupByMaterial(parksAndCourts.group, group, chunkMgr, {
    chunkSize: 320,
    maxDist: 560,
    shadowDist: 105,
  });

  const blueLine = new BlueLineSystem(group, roadGrid, collider, chunkMgr, lampGlowMaterial);

  const brandGroup = new THREE.Group();
  buildBrandedBuildings(brandGroup, roadGrid);
  batchStaticGroupByMaterial(brandGroup, buildingsGroup, chunkMgr, {
    chunkSize: 280,
    maxDist: 380,
    shadowDist: 75,
  });

  const pavilionsGroup = new THREE.Group();
  buildRevereBeachPavilions(pavilionsGroup, lampGlowMaterial);
  batchStaticGroupByMaterial(pavilionsGroup, group, chunkMgr, {
    chunkSize: 320,
    maxDist: 520,
    shadowDist: 95,
  });

  // Hero Revere landmarks (Wonderland bridge, Dryft plaza, Revere Beach Clock, Della Russo Stadium, churches...)
  const heroLandmarks = buildRevereHeroLandmarks(buildingsGroup, {
    lampGlowMaterial,
    collider,
    roadGrid,
    chunkMgr,
  });

  const getWalkSurfaceY = (x: number, z: number, currentY?: number): number => {
    const heroY = heroLandmarks.getWalkSurfaceY(x, z, currentY);
    if (heroY !== null) return heroY;
    const blY = blueLine.getWalkSurfaceY(x, z);
    if (blY !== null) return blY;
    for (const c of parksAndCourts.courts) {
      const dx = x - c.x;
      const dz = z - c.z;
      const lx = dx * c.cosA + dz * c.sinA;
      const lz = -dx * c.sinA + dz * c.cosA;
      if (Math.abs(lx) < c.length * 0.5 + 1.8 && Math.abs(lz) < c.width * 0.5 + 1.5) {
        return c.y + 0.11;
      }
    }
    for (const t of parksAndCourts.tennisCourts) {
      const dx = x - t.x;
      const dz = z - t.z;
      const lx = dx * t.cosA + dz * t.sinA;
      const lz = -dx * t.sinA + dz * t.cosA;
      if (Math.abs(lx) < t.length * 0.5 + 2.0 && Math.abs(lz) < t.width * 0.5 + 1.8) {
        return t.y + 0.095;
      }
    }
    const baseY = getTerrainHeight(x, z);
    const clear = roadGrid.minCurbClearance(x, z);
    if (clear < 0.05) return baseY + 0.10;
    if (clear < 4.2) return baseY + SIDEWALK_HEIGHT;
    return baseY + 0.05;
  };

  const trafficSignals = buildRevereTrafficAndSigns(group, roadGrid, collider);
  buildStreetProps(group, roadGrid, collider, chunkMgr);
  const parkingLots = buildRevereParkingLots(
    group,
    roadGrid,
    collider,
    chunkMgr,
    lampGlowMaterial
  );
  buildResidentialYards(group, roadGrid, collider, foliageTex, flowerBushTex, chunkMgr);
  const parkedCars = buildParkedCars(
    group,
    roadGrid,
    collider,
    chunkMgr,
    parkingLots.carSpots
  );

  const lampPoolMat = buildStreetlights(group, lampGlowMaterial, roadGrid, collider, chunkMgr);
  const isGrassTurf = (x: number, z: number): boolean =>
    isLandMaskGrass(x, z) && !blueLine.isInsideStationOrTrackEnvelope(x, z);
  buildParkTrees(
    group,
    roadGrid,
    collider,
    foliageTex,
    chunkMgr,
    windTimeUniform,
    parkingLots.isInsideParkingLot,
    isGrassTurf
  );
  const groundDetails = buildNaturalGroundDetails(group, {
    roadGrid,
    collider,
    chunkMgr,
    windTimeUniform,
    // Yards are mowed, so wild tufts stay away from buildings as well as pavement
    isInsideParkingLot: (x, z) =>
      parkingLots.isInsideParkingLot(x, z) || isPavedYard(x, z) || collider.resolveCircle(x, z, 9).hit,
    isGrassAt: isGrassTurf,
  });
  buildHeroStreetClutter(group, roadGrid, collider, chunkMgr);
  const streetDetails = buildRevereStreetDetails(
    group,
    roadGrid,
    collider,
    chunkMgr,
    parkingLots.isInsideParkingLot
  );
  buildAuditedFencesAndBarriers(group, collider, chunkMgr, (x, z) =>
    blueLine.isInsideStationOrTrackEnvelope(x, z)
  );

  const beaconsGroup = buildLandmarkBeacons();
  group.add(beaconsGroup);

  const checkpointMesh = buildCheckpointGate();
  group.add(checkpointMesh);

  onProgress?.(94, 'Ready to drive Revere!');

  const setMapLayer = (mode: MapLayerMode) => {
    if (mode === 'hybrid') {
      proceduralGroundUniform.value = 1.0;
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = true;
      sidewalksMesh.visible = true;
    } else if (mode === 'satellite') {
      proceduralGroundUniform.value = 0.0;
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = false;
      sidewalksMesh.visible = false;
    } else {
      proceduralGroundUniform.value = 1.0;
      aerialGround.visible = false;
      vectorGround.visible = true;
      roadsMesh.visible = true;
      sidewalksMesh.visible = true;
    }
  };

  let activeTimeOfDay: TimeOfDay = 'golden';
  let activeWeatherMode: WeatherMode = 'clear';

  const syncRoadWetness = () => {
    if (activeWeatherMode === 'rain') {
      roadWetnessUniform.value = 0.98;
      rainIntensityUniform.value = 1.0;
    } else if (activeWeatherMode === 'mist') {
      roadWetnessUniform.value = Math.max(0.56, activeTimeOfDay === 'night' ? 0.85 : 0.58);
      rainIntensityUniform.value = 0.0;
    } else {
      roadWetnessUniform.value =
        activeTimeOfDay === 'night' ? 0.72 : activeTimeOfDay === 'golden' ? 0.32 : 0.08;
      rainIntensityUniform.value = 0.0;
    }
  };

  const setWeather = (mode: WeatherMode) => {
    activeWeatherMode = mode;
    syncRoadWetness();
  };

  const setTimeAtmosphere = (time: TimeOfDay) => {
    activeTimeOfDay = time;
    leafGlow.value = time === 'night' ? 0.04 : time === 'golden' ? 0.7 : 1;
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
      lampPoolMat.opacity = 0.62;
      oceanShader.uniforms.uDeepColor.value.setHex(0x020914);
      oceanShader.uniforms.uShallowColor.value.setHex(0x061b2c);
      oceanShader.uniforms.uSkyColor.value.setHex(0x11223d);
      oceanShader.uniforms.uSunColor.value.setHex(0x74a4eb);
      oceanShader.uniforms.uSunDir.value.set(-220, 210, -180).normalize();
    } else if (time === 'golden') {
      lampGlowMaterial.color.setRGB(1.85, 1.28, 0.68);
      lampPoolMat.opacity = 0.28;
      oceanShader.uniforms.uDeepColor.value.setHex(0x072438);
      oceanShader.uniforms.uShallowColor.value.setHex(0x165e6b);
      oceanShader.uniforms.uSkyColor.value.setHex(0xe88656);
      oceanShader.uniforms.uSunColor.value.setHex(0xffbe6a);
      oceanShader.uniforms.uSunDir.value.set(480, 96, -240).normalize();
    } else {
      lampGlowMaterial.color.setHex(0x7c8690);
      lampPoolMat.opacity = 0.0;
      oceanShader.uniforms.uDeepColor.value.setHex(0x073b61);
      oceanShader.uniforms.uShallowColor.value.setHex(0x1c7d8f);
      oceanShader.uniforms.uSkyColor.value.setHex(0x9ecae8);
      oceanShader.uniforms.uSunColor.value.setHex(0xfff2da);
      oceanShader.uniforms.uSunDir.value.set(255, 210, 175).normalize();
    }
    const aerialMat = aerialGround.material as THREE.MeshStandardMaterial;
    aerialMat.color.setHex(
      time === 'night' ? 0x62738c : time === 'golden' ? 0xffe4c8 : 0xffffff
    );
  };

  const setViewDistanceScale = (viewScale: number, shadowScale = viewScale) => {
    chunkMgr.setScales(viewScale, shadowScale);
  };

  const update = (dt: number, elapsed: number, focusX?: number, focusZ?: number) => {
    if (focusX !== undefined && focusZ !== undefined) {
      chunkMgr.update(focusX, focusZ);
      groundDetails.update(focusX, focusZ);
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
    trafficSignals.update(elapsed);

    if (checkpointMesh.visible) {
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.07;
      checkpointMesh.scale.set(pulse, 1, pulse);
      checkpointMesh.children[2].position.y = 8.5 + Math.sin(elapsed * 3.0) * 1.4;
    }
  };

  setMapLayer('hybrid');
  setTimeAtmosphere('golden');

  return {
    group,
    buildingsGroup,
    roadsMesh,
    sidewalksMesh,
    getWalkSurfaceY,
    constrainWalkPosition: heroLandmarks.constrainWalkPosition,
    basketballCourts: parksAndCourts.courts,
    tennisCourts: parksAndCourts.tennisCourts,
    blueLine,
    parkedCars,
    queryTrafficControl: trafficSignals.queryControl,
    aerialGround,
    vectorGround,
    oceanMesh,
    beaconsGroup,
    lampGlowMaterial,
    buildingMaterials,
    collider,
    checkpointMesh,
    setMapLayer,
    setTimeAtmosphere,
    setWeather,
    setViewDistanceScale,
    update,
  };
}
