import * as THREE from 'three';
import { REVERE_CITY, BuildingData } from '../data/revereCity';
import { getFootprintElevationRange, getTerrainHeight } from '../data/elevation';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import {
  SpatialChunkManager,
  batchStaticGroupByMaterial,
  buildChunkedInstancedMesh,
  InstancedPlacement,
} from './spatialChunks';
import {
  addBoxCollider,
  archOpening,
  createMats,
  finishTex,
  frameFor,
  frameGroup,
  frontClearance,
  gablePrism,
  makeCanvas,
  neonMat,
  northgatePylonTexture,
  put,
  pyramidRoof,
  scoreboardTexture,
  signTexture,
  texCache,
  tiledBox,
  toWorld,
  type Frame,
  type HeroMats,
} from './landmarkKit';
import {
  buildBeachmontGables,
  buildBianchis,
  buildCityHall,
  buildFireHQ,
  buildKellys,
  buildLibrary,
  buildPoliceHQ,
  buildPostOffice,
  buildStAnthony,
  buildStatePolice,
  buildWonderlandGarage,
  setLandmarkWindowGlow,
} from './landmarkBuildings';
import { buildSchools, setSchoolWindowGlow } from './schoolBuildings';

/**
 * Hero Revere landmarks (all procedural, low-poly, merged per spatial chunk):
 * - Wonderland cable-stayed footbridge (Markey bridge) over Ocean Ave (exact OSM footbridge way 564190629)
 * - Harry Della Russo Stadium grandstand, press box, scoreboard, visitor bleachers & floodlight towers
 * - Immaculate Conception Church (133 Beach St)
 * - Revere Beach Blvd waterfront condo towers (balconies, glass rails, crowns) + DRYFT sign
 * - Northgate Shopping Center colonnade facades + Squire Rd tenant pylon
 * - William G. Reinstein Bandstand (Revere Beach seawall promenade at Shirley Ave)
 * Buildings modelled after real photos (City Hall, library, fire station, Kelly's...) are in landmarkBuildings.ts.
 */

export type HeroTimeOfDay = 'day' | 'golden' | 'night';

export interface HeroLandmarksController {
  setTimeOfDay: (time: HeroTimeOfDay) => void;
  getWalkSurfaceY: (x: number, z: number, currentY?: number) => number | null;
  constrainWalkPosition: (x: number, z: number, y: number) => { x: number; z: number } | null;
}

// ---------------------------------------------------------------------------
// Footprints replaced by bespoke hero geometry (matched by OSM oriented-box center)
// ---------------------------------------------------------------------------
type HeroKey =
  | 'immaculate'
  | 'stanthony'
  | 'bianchis'
  | 'dellarusso'
  | 'library'
  | 'firehq'
  | 'statepolice'
  | 'kellys'
  | 'policehq'
  | 'postoffice'
  | 'cityhall'
  | 'beachmont'
  | 'garage';

const HERO_FOOTPRINTS: { key: HeroKey; cx: number; cz: number }[] = [
  { key: 'immaculate', cx: -1190.8, cz: 1356.1 }, // 133 Beach Street
  { key: 'stanthony', cx: -493.3, cz: 150.0 }, // 250 Revere Street
  { key: 'bianchis', cx: 860.7, cz: -326.1 }, // 381 Revere Beach Blvd
  { key: 'dellarusso', cx: -1686.9, cz: 941.8 }, // Della Russo home grandstand
  { key: 'library', cx: -1143.8, cz: 1280.5 }, // 179 Beach St
  { key: 'firehq', cx: -1416.3, cz: 1005.7 }, // 400 Broadway
  { key: 'statepolice', cx: 472.5, cz: 580.7 }, // Mass. State Police Troop A-5 Revere
  { key: 'kellys', cx: 925.8, cz: -445.2 }, // Kelly's Roast Beef (Original 1951)
  { key: 'policehq', cx: -371.8, cz: 1982.8 }, // Revere Police Department HQ
  { key: 'postoffice', cx: -1517.1, cz: 1209.7 }, // Historic Revere Post Office
  { key: 'cityhall', cx: -1477.2, cz: 1297.2 }, // 281 Broadway
  { key: 'beachmont', cx: 248.2, cz: 2454.1 }, // Gabled coffee shop beside Beachmont station
  { key: 'garage', cx: 232.0, cz: 729.4 }, // MBTA Wonderland garage
];

function getHeroKey(b: BuildingData): HeroKey | null {
  if (!b.ob) return null;
  for (const h of HERO_FOOTPRINTS) {
    if (Math.abs(b.ob[0] - h.cx) < 1.2 && Math.abs(b.ob[1] - h.cz) < 1.2) return h.key;
  }
  return null;
}

/** True when the generic OSM extrusion should be skipped (collision is still registered!). */
export function isHeroLandmarkFootprint(b: BuildingData): boolean {
  return b.sc !== undefined || getHeroKey(b) !== null;
}

/**
 * True for open-air pedestrian plaza canopies (e.g. the Dryft / Wonderland Plaza canopy at
 * [356.4, 672.0]) whose OSM footprint should NOT be extruded as a solid wall or collider.
 */
export function isWalkablePlazaCanopyFootprint(b: BuildingData): boolean {
  if (!b.ob) return false;
  return b.h <= 4.5 && Math.abs(b.ob[0] - 356.4) < 3.0 && Math.abs(b.ob[1] - 672.0) < 3.0;
}

// Overlay-only towers (keep generic facade, add balconies / crowns)
const CONDO_TOWER_CENTERS: [number, number][] = [
  [440.3, 414.9],
  [407.6, 504.8],
  [476.2, 329.5],
  [263.8, 586.1],
  [523.6, 230.4], // The Eliot on Ocean
  [369.8, 607.0], // Dryft tower
];
const NORTHGATE_PLAZA_CENTERS: [number, number][] = [
  [-1142.8, -904.4],
  [-1169.4, -836.4],
];
const NORTHGATE_LOT_TARGET: [number, number] = [-1206, -801];

// Harry Della Russo Stadium field frame (matches parksAndCourts DELLA_RUSSO_STADIUM)
const STADIUM = { x: -1676.0, z: 896.0, angle: (20.2 * Math.PI) / 180 };

// Wonderland footbridge (OSM way 564190629) endpoints
const WONDERLAND_BRIDGE_A: [number, number] = [385.2, 673.7];
const WONDERLAND_BRIDGE_B: [number, number] = [432.3, 686.8];

// ---------------------------------------------------------------------------
// Churches
// ---------------------------------------------------------------------------
interface ChurchOpts {
  name: string;
  wall: THREE.Material;
  spire: THREE.Material;
  roof: THREE.Material;
  campanile: boolean;
  towerSide: 1 | -1;
}

function buildChurch(
  parent: THREE.Group,
  fr: Frame,
  o: ChurchOpts,
  M: HeroMats,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const g = frameGroup(fr);
  const W = fr.width;
  const D = fr.depth;
  const naveW = Math.min(19, W * 0.5);
  const naveD = D * 0.94;
  const wallH = Math.max(11, Math.min(14.5, fr.h + 1.5));
  const frontZ = D / 2 - 0.3;
  const naveCz = frontZ - naveD / 2;

  // Granite plinth + nave
  put(g, tiledBox(naveW + 0.4, 0.9, naveD + 0.4), M.granite, 0, 0.45, naveCz, 0, true);
  put(g, tiledBox(naveW, wallH, naveD), o.wall, 0, wallH / 2 + 0.6, naveCz, 0, true);
  const ridgeH = naveW * 0.42;
  put(g, gablePrism(naveW + 1.2, ridgeH, naveD + 0.6), o.roof, 0, wallH + 0.6, naveCz, 0, true);
  // Front gable parapet (masonry) + stone coping band + cornice
  put(g, gablePrism(naveW + 0.3, ridgeH + 0.8, 0.9), o.wall, 0, wallH + 0.6, frontZ - 0.15);
  put(g, tiledBox(naveW + 0.7, 0.55, naveD + 0.7), M.limestone, 0, wallH + 0.55, naveCz);
  put(g, tiledBox(naveW + 0.5, 0.45, naveD + 0.5), M.limestone, 0, 1.25, naveCz);

  // Side aisles with lean-to slate roofs + stained-glass windows
  const aisleW = Math.min(11, Math.max(0, ((W - naveW) / 2) * 0.86));
  const aisleH = wallH * 0.52;
  if (aisleW > 2.5) {
    for (const side of [-1, 1]) {
      const ax = side * (naveW / 2 + aisleW / 2);
      put(g, tiledBox(aisleW, aisleH, naveD * 0.86), o.wall, ax, aisleH / 2 + 0.6, naveCz - naveD * 0.05, 0, true);
      const lean = put(g, tiledBox(aisleW + 0.8, 0.35, naveD * 0.86 + 0.6), o.roof, ax, aisleH + 1.4, naveCz - naveD * 0.05);
      lean.rotation.z = side * -0.24;
      const winCount = Math.max(3, Math.floor((naveD * 0.8) / 5.2));
      for (let i = 0; i < winCount; i++) {
        const wz = naveCz - naveD * 0.42 + ((i + 0.5) * naveD * 0.8) / winCount;
        archOpening(g, M.stained, side * (naveW / 2 + aisleW + 0.02), 2.0, wz, 1.3, aisleH - 2.2, 0.2, Math.PI / 2);
        // Clerestory lancets above the aisle roof
        archOpening(g, M.stained, side * (naveW / 2 + 0.02), aisleH + 2.4, wz, 1.0, wallH - aisleH - 2.8, 0.2, Math.PI / 2);
      }
    }
  }

  // Rose window + stone ring
  const roseY = wallH * 0.74 + 0.6;
  const rose = new THREE.CylinderGeometry(2.4, 2.4, 0.25, 20);
  rose.rotateX(Math.PI / 2);
  put(g, rose, M.stained, 0, roseY, frontZ + 0.08);
  const ring = new THREE.TorusGeometry(2.55, 0.28, 6, 24);
  put(g, ring, M.limestone, 0, roseY, frontZ + 0.12);

  // Three arched portals with limestone surrounds
  const portals: [number, number, number][] = [
    [0, 2.8, 4.9],
    [-naveW * 0.3, 1.9, 3.7],
    [naveW * 0.3, 1.9, 3.7],
  ];
  for (const [px, pw, ph] of portals) {
    archOpening(g, M.limestone, px, 0.9, frontZ + 0.06, pw + 0.8, ph + 0.5, 0.22);
    archOpening(g, M.wood, px, 0.9, frontZ + 0.16, pw, ph, 0.2);
  }
  // Carved name plaque above the central portal
  const plaqueTex = signTexture(o.name.toUpperCase(), {
    w: 1024,
    h: 112,
    bg: '#ddd5c2',
    fg: '#4a3f30',
    font: 'bold 64px Georgia, "Times New Roman", serif',
  });
  put(g, new THREE.PlaneGeometry(Math.min(naveW * 0.82, 15), 1.05), new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.7 }), 0, 6.75, frontZ + 0.2);

  // Granite front steps (fit inside free sidewalk depth)
  const free = frontClearance(fr, roadGrid);
  const stepCount = Math.min(3, Math.floor(free / 0.55));
  for (let s = 0; s < stepCount; s++) {
    const sh = 0.9 * (1 - s / (stepCount + 1));
    put(g, tiledBox(naveW * 0.8, sh, 0.55), M.granite, 0, sh / 2, D / 2 + 0.28 + s * 0.55);
  }

  // Bell tower at the front corner
  const tW = o.campanile ? 6.0 : 6.6;
  const tH = wallH + (o.campanile ? 19 : 15);
  const tx = o.towerSide * (naveW / 2 + tW / 2 - 0.4);
  const tz = frontZ - tW / 2 + 1.0;
  put(g, tiledBox(tW, tH, tW), o.wall, tx, tH / 2 + 0.6, tz, 0, true);
  for (let y = 6; y < tH - 4; y += 6.5) {
    put(g, tiledBox(tW + 0.35, 0.4, tW + 0.35), M.limestone, tx, y + 0.6, tz);
  }
  // Belfry openings on all four faces
  const belfryY = tH - (o.campanile ? 6.2 : 5.4) + 0.6;
  for (let f = 0; f < 4; f++) {
    const ang = (f * Math.PI) / 2;
    const n = o.campanile ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * (tW / (n + 0.6));
      const ox = Math.sin(ang) * (tW / 2 + 0.02) + Math.cos(ang) * off;
      const oz = Math.cos(ang) * (tW / 2 + 0.02) - Math.sin(ang) * off;
      archOpening(g, M.steelDark, tx + ox, belfryY, tz + oz, o.campanile ? 1.1 : 1.4, 3.6, 0.2, ang);
    }
  }
  // Clock face on the front of the tower
  const clock = new THREE.CylinderGeometry(1.25, 1.25, 0.18, 20);
  clock.rotateX(Math.PI / 2);
  put(g, clock, M.white, tx, belfryY - 2.6, tz + tW / 2 + 0.06);
  put(g, tiledBox(tW + 0.6, 0.6, tW + 0.6), M.limestone, tx, tH + 0.9, tz);
  if (o.campanile) {
    const cap = new THREE.ConeGeometry(tW * 0.78, 3.4, 4);
    cap.rotateY(Math.PI / 4);
    put(g, cap, o.spire, tx, tH + 2.9, tz, 0, true);
    put(g, new THREE.BoxGeometry(0.16, 2.0, 0.16), M.gold, tx, tH + 5.4, tz);
    put(g, new THREE.BoxGeometry(0.9, 0.16, 0.16), M.gold, tx, tH + 5.7, tz);
  } else {
    // Octagonal drum + tall spire + corner pinnacles
    put(g, new THREE.CylinderGeometry(tW * 0.42, tW * 0.46, 2.2, 8), M.limestone, tx, tH + 2.3, tz);
    put(g, new THREE.ConeGeometry(tW * 0.44, 14, 8), o.spire, tx, tH + 10.4, tz, 0, true);
    for (const [px, pz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      put(g, new THREE.ConeGeometry(0.42, 2.6, 4), M.limestone, tx + px * (tW / 2 - 0.1), tH + 2.5, tz + pz * (tW / 2 - 0.1));
    }
    put(g, new THREE.BoxGeometry(0.18, 2.4, 0.18), M.gold, tx, tH + 18.4, tz);
    put(g, new THREE.BoxGeometry(1.1, 0.18, 0.18), M.gold, tx, tH + 18.8, tz);
  }
  // Rear apse (half cylinder) behind the altar
  const apseR = naveW * 0.36;
  const apse = new THREE.CylinderGeometry(apseR, apseR, wallH * 0.85, 12, 1, false, Math.PI / 2, Math.PI);
  put(g, apse, o.wall, 0, (wallH * 0.85) / 2 + 0.6, frontZ - naveD, 0, true);
  const apseRoof = new THREE.SphereGeometry(apseR, 12, 6, Math.PI, Math.PI, 0, Math.PI / 2);
  put(g, apseRoof, o.roof, 0, wallH * 0.85 + 0.6, frontZ - naveD);

  parent.add(g);
  // Tower already inside OSM footprint collider; add the apse if it pokes out
  const [ax, az] = toWorld(fr.cx, fr.cz, fr.rotY, 0, frontZ - naveD - apseR * 0.5);
  addBoxCollider(collider, ax, az, fr.rotY, apseR * 2, apseR, `${o.name} Church`);
}

// ---------------------------------------------------------------------------
// Harry Della Russo Stadium hero upgrade
// ---------------------------------------------------------------------------
function buildDellaRussoStadium(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  neonList: THREE.MeshBasicMaterial[],
  collider: SpatialColliderGrid
): void {
  const rotY = -STADIUM.angle; // local +X = field long axis (east), local +Z = south (home side)
  const g = new THREE.Group();
  g.position.set(STADIUM.x, getTerrainHeight(STADIUM.x, STADIUM.z), STADIUM.z);
  g.rotation.y = rotY;

  // Home grandstand occupying the OSM grandstand footprint (local center x 5.6, z 46.7)
  const gsX = 5.6;
  const gsLen = 92;
  const frontZ = 40.6;
  const rows = 11;
  put(g, tiledBox(gsLen, 1.2, 0.35), M.concrete, gsX, 0.6, frontZ);
  const seatMats = [M.red, M.navy];
  const sections = 6;
  const aisle = 1.3;
  const secLen = (gsLen - aisle * (sections - 1)) / sections;
  for (let r = 0; r < rows; r++) {
    const top = 1.15 + r * 0.5;
    const z = frontZ + 0.7 + r * 1.0;
    put(g, tiledBox(gsLen, top, 1.0), M.concrete, gsX, top / 2, z, 0, r % 3 === 0);
    for (let s = 0; s < sections; s++) {
      const sx = gsX - gsLen / 2 + secLen / 2 + s * (secLen + aisle);
      put(g, new THREE.BoxGeometry(secLen, 0.4, 0.42), seatMats[(s + (r > 6 ? 1 : 0)) % 2], sx, top + 0.2, z + 0.22);
    }
  }
  const backZ = frontZ + 0.7 + rows * 1.0 + 0.1;
  const backH = 1.15 + rows * 0.5 + 1.6;
  put(g, tiledBox(gsLen + 0.4, backH, 0.5), M.concrete, gsX, backH / 2, backZ, 0, true);
  // Aluminum guard rail along the front
  put(g, new THREE.BoxGeometry(gsLen, 0.06, 0.06), M.aluminum, gsX, 2.15, frontZ - 0.05);
  for (let x = -gsLen / 2; x <= gsLen / 2; x += 4) {
    put(g, new THREE.BoxGeometry(0.06, 1.0, 0.06), M.aluminum, gsX + x, 1.65, frontZ - 0.05);
  }
  // Press box perched over the top rows
  const pbY = backH;
  const pbZ = backZ - 2.1;
  for (const px of [-11, -4, 4, 11]) {
    put(g, new THREE.BoxGeometry(0.3, 1.2, 0.3), M.steelDark, gsX + px, pbY - 0.6, pbZ - 1.8);
  }
  put(g, tiledBox(26, 3.6, 4.4), M.white, gsX, pbY + 1.8, pbZ, 0, true);
  put(g, new THREE.BoxGeometry(25, 1.9, 0.1), M.darkGlass, gsX, pbY + 2.0, pbZ - 2.22);
  put(g, new THREE.BoxGeometry(28, 0.35, 5.4), M.steelDark, gsX, pbY + 3.78, pbZ);
  const pbTex = signTexture('HARRY DELLA RUSSO STADIUM', {
    w: 1024,
    h: 96,
    bg: '#1e3a8a',
    fg: '#ffffff',
    font: 'bold 60px Arial Black, Arial, sans-serif',
    border: '#b91c1c',
    borderW: 10,
  });
  put(g, new THREE.BoxGeometry(28, 1.3, 0.3), M.navy, gsX, pbY + 4.6, pbZ - 2.6);
  put(g, new THREE.PlaneGeometry(26.5, 1.15), neonMat(pbTex, neonList), gsX, pbY + 4.6, pbZ - 2.77, Math.PI);
  // "REVERE PATRIOTS" banner on the outside of the back wall (faces Park Ave)
  const patTex = signTexture('REVERE PATRIOTS', {
    w: 1024,
    h: 128,
    bg: '#b91c1c',
    fg: '#ffffff',
    font: 'bold 84px Arial Black, Arial, sans-serif',
    border: '#1e3a8a',
    borderW: 12,
  });
  put(g, new THREE.PlaneGeometry(24, 2.6), new THREE.MeshStandardMaterial({ map: patTex, roughness: 0.6 }), gsX, backH - 2.2, backZ + 0.27);

  // Visitor aluminum bleachers on the north sideline
  const vX = 25;
  const vLen = 30;
  for (let r = 0; r < 5; r++) {
    const hgt = 0.55 + r * 0.45;
    put(g, new THREE.BoxGeometry(vLen, hgt, 0.95), M.aluminum, vX, hgt / 2, -40.6 - r * 0.95, 0, r === 4);
  }
  {
    const [wx, wz] = toWorld(STADIUM.x, STADIUM.z, rotY, vX, -42.5);
    addBoxCollider(collider, wx, wz, rotY, vLen, 4.8, 'Harry Della Russo Stadium');
  }

  // Video scoreboard beyond the east end zone
  const sbX = 80;
  for (const pz of [-5.2, 5.2]) {
    put(g, new THREE.BoxGeometry(0.55, 7.2, 0.55), M.steelDark, sbX, 3.6, pz, 0, true);
  }
  put(g, new THREE.BoxGeometry(0.7, 6.8, 15.4), M.steelDark, sbX, 10.4, 0, 0, true);
  put(g, new THREE.PlaneGeometry(14.6, 6.0), neonMat(scoreboardTexture(), neonList), sbX - 0.37, 10.4, 0, -Math.PI / 2);
  {
    const [wx, wz] = toWorld(STADIUM.x, STADIUM.z, rotY, sbX, 0);
    addBoxCollider(collider, wx, wz, rotY, 1.2, 11.2, 'Harry Della Russo Stadium');
  }

  // Four floodlight towers aimed at midfield
  const towers: [number, number][] = [
    [-62, 41],
    [56, 41],
    [-55, -42],
    [55, -42],
  ];
  for (const [lx, lz] of towers) {
    const poleH = 26;
    put(g, new THREE.CylinderGeometry(0.32, 0.58, poleH, 8), M.aluminum, lx, poleH / 2, lz, 0, true);
    put(g, new THREE.CylinderGeometry(0.9, 1.0, 0.6, 8), M.concrete, lx, 0.3, lz);
    const head = new THREE.Group();
    head.position.set(lx, poleH + 1.2, lz);
    head.rotation.y = Math.atan2(-lx, -lz);
    head.rotation.x = 0; // keep upright; lamps tilt individually
    put(head, new THREE.BoxGeometry(7.2, 3.6, 0.35), M.steelDark, 0, 0, 0, 0, true);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) {
        const lamp = put(head, new THREE.BoxGeometry(1.05, 0.8, 0.4), lampGlow, -2.8 + c * 1.4, -1.15 + r * 1.15, 0.35);
        lamp.rotation.x = 0.35;
      }
    }
    put(head, new THREE.PlaneGeometry(16, 11), M.glow, 0, 0, 1.2);
    g.add(head);
    const [wx, wz] = toWorld(STADIUM.x, STADIUM.z, rotY, lx, lz);
    addBoxCollider(collider, wx, wz, rotY, 1.6, 1.6, 'Harry Della Russo Stadium');
  }

  // Entry gate arch on Park Ave side (west of grandstand)
  const gateTex = signTexture('HARRY DELLA RUSSO STADIUM', {
    w: 1024,
    h: 128,
    bg: '#1e3a8a',
    fg: '#ffffff',
    font: 'bold 70px Arial Black, Arial, sans-serif',
    sub: 'HOME OF THE REVERE PATRIOTS',
    subFont: 'bold 34px Arial, sans-serif',
    subColor: '#fca5a5',
  });
  const gx = gsX - gsLen / 2 - 6;
  const gz = 47;
  for (const off of [-3.6, 3.6]) {
    put(g, tiledBox(1.1, 5.4, 1.1), M.brickRed, gx + off, 2.7, gz, 0, true);
  }
  put(g, new THREE.BoxGeometry(8.6, 1.4, 0.5), M.navy, gx, 5.6, gz);
  put(g, new THREE.PlaneGeometry(8.2, 1.2), neonMat(gateTex, neonList), gx, 5.6, gz + 0.27);
  put(g, new THREE.PlaneGeometry(8.2, 1.2), neonMat(gateTex, neonList), gx, 5.6, gz - 0.27, Math.PI);
  for (const off of [-3.6, 3.6]) {
    const [wx, wz] = toWorld(STADIUM.x, STADIUM.z, rotY, gx + off, gz);
    addBoxCollider(collider, wx, wz, rotY, 1.2, 1.2, 'Harry Della Russo Stadium');
  }

  parent.add(g);
}

// ---------------------------------------------------------------------------
// Wonderland cable-stayed footbridge over Ocean Ave (WALKABLE!)
// ---------------------------------------------------------------------------
interface WalkableBridgeSpec {
  midX: number;
  midZ: number;
  ux: number;
  uz: number;
  baseY: number;
  deckTopY: number;
  westFootX: number;
  westTopX: number;
  eastTopX: number;
  eastFootX: number;
  halfWidth: number;
  westGroundY: number;
  eastGroundY: number;
}

interface WalkableDeckZone {
  cx: number;
  cz: number;
  ux: number;
  uz: number;
  halfL: number;
  halfW: number;
  surfaceY: number;
  radius?: number;
}

function buildWonderlandBridge(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): WalkableBridgeSpec {
  const [ax, az] = WONDERLAND_BRIDGE_A;
  const [bx, bz] = WONDERLAND_BRIDGE_B;
  const dx = bx - ax;
  const dz = bz - az;
  const L = Math.hypot(dx, dz);
  const ux = dx / L;
  const uz = dz / L;
  const midX = (ax + bx) / 2;
  const midZ = (az + bz) / 2;
  const rotY = Math.atan2(-dz, dx); // local +X -> A→B

  // Push the portal landings outward until they clear the Ocean Ave curb
  const towerHalf = 2.9;
  const towerX: number[] = [];
  for (const s of [-1, 1]) {
    let off = L / 2 + towerHalf;
    for (let k = 0; k < 14; k++) {
      const wx = midX + ux * off * s;
      const wz = midZ + uz * off * s;
      if (roadGrid.minCurbClearance(wx, wz) >= towerHalf + 0.6) break;
      off += 1.0;
    }
    towerX.push(off * s);
  }
  const deckStart = towerX[0] + towerHalf;
  const deckEnd = towerX[1] - towerHalf;
  const deckLen = deckEnd - deckStart;

  const baseY = getTerrainHeight(midX, midZ);
  const g = new THREE.Group();
  g.position.set(midX, baseY, midZ);
  g.rotation.y = rotY;

  const deckY = 6.4;
  const deckTopLocalY = deckY + 0.35;
  const totalDeckLen = towerX[1] - towerX[0] + 5.2;
  const totalDeckMid = (towerX[0] + towerX[1]) * 0.5;

  // Continuous walkable deck slab over the avenue and both landings
  put(g, new THREE.BoxGeometry(totalDeckLen, 0.7, 4.8), M.concrete, totalDeckMid, deckY, 0, 0, true);
  put(g, new THREE.BoxGeometry(totalDeckLen, 0.25, 5.2), M.steelWhite, totalDeckMid, deckY - 0.45, 0);

  // Open steel railings: posts, a top rail and thin wires
  for (const side of [-1, 1]) {
    const z = side * 2.35;
    put(g, new THREE.BoxGeometry(totalDeckLen, 0.09, 0.12), M.steelWhite, totalDeckMid, deckTopLocalY + 1.2, z);
    for (const y of [0.25, 0.5, 0.75, 1.0]) put(g, new THREE.BoxGeometry(totalDeckLen, 0.025, 0.025), M.aluminum, totalDeckMid, deckTopLocalY + y, z);
    for (let x = totalDeckMid - totalDeckLen / 2; x <= totalDeckMid + totalDeckLen / 2 + 0.01; x += 2) put(g, new THREE.BoxGeometry(0.07, 1.2, 0.1), M.steelWhite, x, deckTopLocalY + 0.6, z);
    put(g, new THREE.BoxGeometry(totalDeckLen, 0.05, 0.05), lampGlow, totalDeckMid, deckTopLocalY + 1.12, side * 2.28);
  }

  // Two leaning white towers with fans of cables, as on the real Markey footbridge. They stand on the
  // beach side of the avenue, one on each side of the deck.
  let mastX = deckStart + deckLen * 0.64;
  for (let k = 0; k < 16; k++) {
    const [wx, wz] = toWorld(midX, midZ, rotY, mastX, 0);
    if (roadGrid.minCurbClearance(wx, wz) >= 4.6) break;
    mastX += 1;
  }
  const mastH = 25;
  const lean = -2.4; // tops tip back over the avenue
  for (const side of [-1, 1]) {
    const z = side * 3.35;
    const mast = put(g, new THREE.CylinderGeometry(0.42, 0.72, Math.hypot(mastH, lean), 6), M.white, mastX + lean / 2, mastH / 2, z, 0, true);
    mast.rotation.z = Math.atan2(-lean, mastH);
    put(g, new THREE.ConeGeometry(0.5, 0.7, 6), M.white, mastX + lean, mastH + 0.3, z);
    put(g, tiledBox(2.6, 1.3, 2.2), M.granite, mastX, 0.2, z, 0, true);
    put(g, new THREE.BoxGeometry(0.7, 0.5, 1.3), M.steelWhite, mastX + (lean * deckY) / mastH, deckY - 0.2, side * 2.8);
    const [cx, cz] = toWorld(midX, midZ, rotY, mastX, z);
    addBoxCollider(collider, cx, cz, rotY, 2.4, 2.0, 'Markey Footbridge Tower');
    const cable = (x: number, topY: number): void => {
      const from = new THREE.Vector3(mastX + (lean * topY) / mastH, topY, z);
      const to = new THREE.Vector3(x, deckY + 0.1, side * 2.55);
      const len = from.distanceTo(to);
      const c = put(g, new THREE.CylinderGeometry(0.045, 0.045, len, 5), M.steelDark, 0, 0, 0);
      c.position.copy(from).add(to).multiplyScalar(0.5);
      c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
    };
    const [west, east] = [totalDeckMid - totalDeckLen / 2 + 1.5, totalDeckMid + totalDeckLen / 2 - 0.4];
    for (let i = 0; i < 9; i++) {
      const topY = mastH - 0.6 - i * 0.55;
      cable(west + ((mastX - 4 - west) * i) / 9, topY);
      cable(east - ((east - mastX - 4) * i) / 11, topY);
    }
  }

  // Landings stand on piers; the station side has a glass elevator tower with a lit hipped roof
  for (const tx of towerX) {
    for (const cx of [-1.9, 1.9]) for (const cz of [-1.7, 1.7]) put(g, new THREE.CylinderGeometry(0.24, 0.28, deckY, 10), M.concrete, tx + cx, deckY / 2 - 0.3, cz, 0, true);
  }
  {
    const tx = towerX[0];
    const tH = deckY + 6.4;
    const ez = -4.35;
    put(g, tiledBox(3.5, 3.4, 3.3), M.brickRed, tx, 1.7, ez, 0, true);
    put(g, new THREE.BoxGeometry(3.1, tH - 3.4, 2.9), M.railGlass, tx, (tH + 3.4) / 2, ez);
    put(g, new THREE.BoxGeometry(1.6, tH - 0.4, 1.5), M.steelDark, tx, (tH - 0.4) / 2, ez);
    for (const cx of [-1.6, 1.6]) for (const cz of [-1.5, 1.5]) put(g, new THREE.BoxGeometry(0.18, tH, 0.18), M.steelDark, tx + cx, tH / 2, ez + cz, 0, true);
    for (let y = 3.4; y < tH; y += 1.55) {
      for (const cz of [-1.5, 1.5]) put(g, new THREE.BoxGeometry(3.3, 0.1, 0.1), M.steelDark, tx, y, ez + cz);
      for (const cx of [-1.6, 1.6]) put(g, new THREE.BoxGeometry(0.1, 0.1, 3.1), M.steelDark, tx + cx, y, ez);
    }
    put(g, new THREE.BoxGeometry(4.6, 0.18, 4.4), M.steelDark, tx, tH + 0.1, ez, 0, true);
    put(g, new THREE.BoxGeometry(3.4, 0.08, 3.2), lampGlow, tx, tH - 0.05, ez);
    put(g, pyramidRoof(4.8, 1.5, 4.6), M.slate, tx, tH + 0.18, ez, 0, true);
    const [wx, wz] = toWorld(midX, midZ, rotY, tx, ez);
    addBoxCollider(collider, wx, wz, rotY, 3.5, 3.3, 'Wonderland Bridge Elevator');
  }

  // Smooth, wide walkable pedestrian ramps at BOTH ends (West -> Dryft Plaza, East -> Revere Beach Blvd)
  const rampLen = 15.0;
  const westTopX = towerX[0] - 2.6;
  const westFootX = westTopX - rampLen;
  const eastTopX = towerX[1] + 2.6;
  const eastFootX = eastTopX + rampLen;

  const [wfx, wfz] = toWorld(midX, midZ, rotY, westFootX, 0);
  const [efx, efz] = toWorld(midX, midZ, rotY, eastFootX, 0);
  const westGroundY = getTerrainHeight(wfx, wfz) + 0.1;
  const eastGroundY = getTerrainHeight(efx, efz) + 0.1;

  const buildRamp = (footX: number, topX: number, footLocalY: number) => {
    const rise = deckTopLocalY - footLocalY;
    const run = Math.abs(topX - footX);
    const slant = Math.hypot(run, rise);
    const dir = topX > footX ? 1 : -1; // +1 for west ramp rising toward +X, -1 for east ramp
    const pitchZ = dir * Math.atan2(rise, run);
    const rx = (footX + topX) * 0.5;
    const ry = (footLocalY + deckTopLocalY) * 0.5;

    const rg = new THREE.Group();
    rg.position.set(rx, ry, 0);
    rg.rotation.z = pitchZ;

    // Walkable concrete ramp deck + steel side stringers
    put(rg, new THREE.BoxGeometry(slant + 0.4, 0.34, 4.3), M.concrete, 0, -0.17, 0, 0, true);
    for (const side of [-1, 1]) {
      put(rg, new THREE.BoxGeometry(slant + 0.4, 0.42, 0.18), M.steelWhite, 0, -0.14, side * 2.22);
      // Clear glass guardrail + white steel handrail
      put(rg, new THREE.BoxGeometry(slant, 1.12, 0.06), M.railGlass, 0, 0.58, side * 2.12);
      put(rg, new THREE.BoxGeometry(slant + 0.2, 0.09, 0.12), M.steelWhite, 0, 1.15, side * 2.12);
      // Warm low LED guidance strip along ramp edge
      put(rg, new THREE.BoxGeometry(slant - 0.6, 0.06, 0.06), lampGlow, 0, 0.18, side * 2.04);
    }
    // Subtle architectural non-slip tread ribs along ramp surface
    for (let s = -slant * 0.46; s <= slant * 0.46; s += 1.35) {
      put(rg, new THREE.BoxGeometry(0.14, 0.03, 3.9), M.steelWhite, s, 0.015, 0);
    }
    g.add(rg);

    // Clean vertical support columns under the ramp (tucked on outer edges, no walkway obstruction)
    for (const frac of [0.35, 0.7]) {
      const px = footX + (topX - footX) * frac;
      const py = footLocalY + rise * frac - 0.25;
      if (py < 0.7) continue;
      for (const side of [-1, 1]) {
        put(g, new THREE.CylinderGeometry(0.2, 0.24, py, 8), M.concrete, px, py * 0.5, side * 1.85, 0, true);
      }
    }
  };

  buildRamp(westFootX, westTopX, westGroundY - baseY);
  buildRamp(eastFootX, eastTopX, eastGroundY - baseY);

  // Illuminated pedestrian wayfinding arch signs at both ramp entries
  const entryTex = signTexture('WONDERLAND SKYBRIDGE', {
    w: 512,
    h: 96,
    bg: '#003da5',
    fg: '#ffffff',
    font: 'bold 34px Helvetica, Arial, sans-serif',
    sub: 'WALKWAY TO REVERE BEACH  ·  DRYFT PLAZA',
    subFont: 'bold 18px Helvetica, Arial, sans-serif',
  });
  const entryMat = neonMat(entryTex, neonList);
  for (const [fx, signRot] of [
    [westFootX, -Math.PI / 2],
    [eastFootX, Math.PI / 2],
  ] as const) {
    for (const side of [-1, 1]) {
      put(g, new THREE.CylinderGeometry(0.08, 0.09, 3.2, 8), M.steelWhite, fx, 1.6, side * 2.25);
    }
    put(g, new THREE.BoxGeometry(0.18, 0.62, 4.7), M.mbtaBlue, fx, 3.15, 0);
    put(g, new THREE.PlaneGeometry(4.2, 0.54), entryMat, fx + (fx < 0 ? -0.11 : 0.11), 3.15, 0, signRot);
  }

  parent.add(g);

  return {
    midX,
    midZ,
    ux,
    uz,
    baseY,
    deckTopY: baseY + deckTopLocalY,
    westFootX,
    westTopX,
    eastTopX,
    eastFootX,
    halfWidth: 2.35,
    westGroundY,
    eastGroundY,
  };
}

// ---------------------------------------------------------------------------
// Dryft Waterfront Patio & Wonderland Pedestrian Plaza (500 Ocean Ave)
// ---------------------------------------------------------------------------
function buildDryftPlaza(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial
): WalkableDeckZone[] {
  const zones: WalkableDeckZone[] = [];

  // Aligned to the Wonderland Plaza corridor between Dryft (500 Ocean) & SpringHill Suites (400 Ocean)
  const ux = 0.963;
  const uz = 0.27;
  const rotY = Math.atan2(-uz, ux);

  // 1. Open-air slatted pergola replacing the old blocking solid OSM box B[11879] at (356.4, 672.0)
  const px = 356.4;
  const pz = 672.0;
  const pBaseY = getTerrainHeight(px, pz);
  const pg = new THREE.Group();
  pg.position.set(px, pBaseY, pz);
  pg.rotation.y = rotY;

  // Walkable architectural stone promenade paving linking Wonderland Station -> Dryft -> Bridge ramp
  put(pg, new THREE.BoxGeometry(44.0, 0.12, 11.4), M.limestone, -6.5, 0.04, -0.4);
  // Subtle accent granite border runners
  for (const side of [-1, 1]) {
    put(pg, new THREE.BoxGeometry(44.0, 0.13, 0.55), M.granite, -6.5, 0.045, -0.4 + side * 5.6);
  }

  // Open-air modern steel & teak pergola (completely walk-through, ZERO walls or blocking colliders!)
  const pW = 10.6;
  const pD = 4.2;
  const pH = 3.55;
  for (const [cx, cz] of [
    [-pW * 0.48, -pD * 0.45],
    [pW * 0.48, -pD * 0.45],
    [pW * 0.48, pD * 0.45],
    [-pW * 0.48, pD * 0.45],
  ]) {
    put(pg, new THREE.BoxGeometry(0.18, pH, 0.18), M.steelDark, cx, pH * 0.5, cz, 0, true);
  }
  put(pg, new THREE.BoxGeometry(pW + 0.3, 0.18, 0.2), M.steelDark, 0, pH, -pD * 0.45);
  put(pg, new THREE.BoxGeometry(pW + 0.3, 0.18, 0.2), M.steelDark, 0, pH, pD * 0.45);
  for (let x = -pW * 0.46; x <= pW * 0.46; x += 0.72) {
    put(pg, new THREE.BoxGeometry(0.14, 0.12, pD + 0.2), M.wood, x, pH + 0.12, 0);
  }
  // Warm under-pergola string-light globes
  for (let x = -4.2; x <= 4.2; x += 2.1) {
    put(pg, new THREE.SphereGeometry(0.11, 8, 6), lampGlow, x, pH - 0.18, 0);
  }
  parent.add(pg);

  zones.push({
    cx: px - 6.5 * ux - -0.4 * uz,
    cz: pz - 6.5 * uz + -0.4 * ux,
    ux,
    uz,
    halfL: 22.0,
    halfW: 5.7,
    surfaceY: pBaseY + 0.10,
  });

  // 2. Dryft Waterfront Teak Outdoor Dining Terrace (tucked right along Dryft's south plaza front!)
  const dx = 365.5;
  const dz = 664.2;
  const dBaseY = getTerrainHeight(dx, dz);
  const dg = new THREE.Group();
  dg.position.set(dx, dBaseY, dz);
  dg.rotation.y = rotY;

  const deckW = 14.2;
  const deckD = 4.6;
  // Low, smoothly step-on teak patio deck (0.14m above terrain, completely open walk-in!)
  put(dg, new THREE.BoxGeometry(deckW, 0.16, deckD), M.wood, 0, 0.06, 0, 0, true);
  put(dg, new THREE.BoxGeometry(deckW + 0.25, 0.12, deckD + 0.25), M.granite, 0, 0.02, 0);

  // Low glass coastal windbreak only on east/west edges (wide-open south plaza entry!)
  for (const side of [-1, 1]) {
    put(dg, new THREE.BoxGeometry(0.06, 1.0, deckD - 0.5), M.railGlass, side * (deckW * 0.5 - 0.08), 0.64, 0);
    put(dg, new THREE.BoxGeometry(0.1, 0.06, deckD - 0.4), M.steelDark, side * (deckW * 0.5 - 0.08), 1.15, 0);
  }

  // Warm café string-light posts + coastal patio tables/umbrellas tucked neatly along the back half
  for (const pxOff of [-6.4, 0, 6.4]) {
    put(dg, new THREE.CylinderGeometry(0.05, 0.06, 3.1, 6), M.steelDark, pxOff, 1.65, -deckD * 0.42);
    put(dg, new THREE.SphereGeometry(0.12, 8, 6), lampGlow, pxOff, 3.22, -deckD * 0.42);
  }
  const umbrellaMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.8 });
  for (const txOff of [-4.2, 0.0, 4.2]) {
    put(dg, new THREE.CylinderGeometry(0.55, 0.55, 0.06, 10), M.white, txOff, 0.88, -0.75);
    put(dg, new THREE.CylinderGeometry(0.05, 0.07, 0.78, 6), M.steelDark, txOff, 0.48, -0.75);
    put(dg, new THREE.CylinderGeometry(0.03, 0.03, 2.35, 6), M.steelDark, txOff, 1.45, -0.75);
    put(dg, new THREE.ConeGeometry(1.32, 0.42, 8), umbrellaMat, txOff, 2.68, -0.75);
  }

  parent.add(dg);

  zones.push({
    cx: dx,
    cz: dz,
    ux,
    uz,
    halfL: deckW * 0.5,
    halfW: deckD * 0.5,
    surfaceY: dBaseY + 0.14,
  });

  return zones;
}

// ---------------------------------------------------------------------------
// Revere Beach Blvd waterfront condo towers (overlay balconies & crowns)
// ---------------------------------------------------------------------------
function findBuildingAt(cx: number, cz: number): BuildingData | null {
  for (const b of REVERE_CITY.buildings) {
    if (b.ob && Math.abs(b.ob[0] - cx) < 1.2 && Math.abs(b.ob[1] - cz) < 1.2) return b;
  }
  return null;
}

function buildCondoTowers(
  parent: THREE.Group,
  instParent: THREE.Group,
  chunkMgr: SpatialChunkManager,
  M: HeroMats,
  neonList: THREE.MeshBasicMaterial[]
): void {
  const slabs: InstancedPlacement[] = [];
  const rails: InstancedPlacement[] = [];
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xbfe9ff, toneMapped: false });
  neonList.push(ledMat);

  for (const [tcx, tcz] of CONDO_TOWER_CENTERS) {
    const b = findBuildingAt(tcx, tcz);
    if (!b || !b.ob) continue;
    const [cx, cz] = b.ob;
    const elev = getFootprintElevationRange(b.p);
    const baseY = elev.avgY + (elev.maxY - elev.avgY) * 0.45;
    const h = b.h;
    let seed = Math.floor(Math.abs(cx * 13 + cz * 7));
    let area = 0;
    b.p.forEach(([x, z], i) => {
      const [qx, qz] = b.p[(i + 1) % b.p.length];
      area += x * qz - qx * z;
    });
    const out = Math.sign(area);
    const crown = new THREE.Group();
    crown.position.set(0, baseY + h, 0);
    let longest = { len: 0, x: cx, z: cz, ry: 0 };

    // Follow the building's real outline, so balconies and the roof line always touch a wall
    b.p.forEach(([ax, az], i) => {
      const [qx, qz] = b.p[(i + 1) % b.p.length];
      const len = Math.hypot(qx - ax, qz - az);
      if (len < 0.5) return;
      const [tx, tz] = [(qx - ax) / len, (qz - az) / len];
      const [nx, nz] = [tz * out, -tx * out];
      const ry = Math.atan2(nx, nz);
      put(crown, new THREE.BoxGeometry(len + 0.2, 0.22, 0.22), ledMat, (ax + qx) / 2 + nx * 0.1, 0.55, (az + qz) / 2 + nz * 0.1, ry);
      if (len > longest.len) longest = { len, x: (ax + qx) / 2 - nx * 8, z: (az + qz) / 2 - nz * 8, ry };
      if (len < 9) return;
      const count = Math.floor((len - 3.4) / 4.4) + 1;
      for (let y = 4.7; y < h - 2.0; y += 3.05) {
        for (let k = 0; k < count; k++) {
          seed = (seed * 1103515245 + 12345) >>> 0;
          if (seed % 9 === 0) continue;
          const o = len / 2 + (k - (count - 1) / 2) * 4.4;
          const [bx, bz] = [ax + tx * o, az + tz * o];
          slabs.push({ x: bx + nx * 0.7, y: baseY + y, z: bz + nz * 0.7, ry });
          rails.push({ x: bx + nx * 1.36, y: baseY + y + 0.6, z: bz + nz * 1.36, ry });
        }
      }
    });
    // Rooftop machine room, set back from the longest wall
    const roomW = Math.min(26, longest.len * 0.5);
    put(crown, new THREE.BoxGeometry(roomW, 3.4, 8), M.darkGlass, longest.x, 1.7, longest.z, longest.ry, true);
    put(crown, new THREE.BoxGeometry(roomW + 0.8, 0.35, 8.8), M.steelWhite, longest.x, 3.55, longest.z, longest.ry);
    parent.add(crown);
  }

  if (slabs.length > 0) {
    buildChunkedInstancedMesh(new THREE.BoxGeometry(3.1, 0.22, 1.4), M.concrete, slabs, instParent, chunkMgr, {
      chunkSize: 320,
      maxDist: 460,
    });
    buildChunkedInstancedMesh(new THREE.BoxGeometry(3.1, 1.05, 0.06), M.railGlass, rails, instParent, chunkMgr, {
      chunkSize: 320,
      maxDist: 360,
    });
  }

  // DRYFT rooftop sign facing the ocean
  const dryft = findBuildingAt(369.8, 607.0);
  if (dryft && dryft.ob) {
    const fr = frameFor(dryft);
    const g = frameGroup(fr);
    const tex = signTexture('DRYFT', {
      w: 1024,
      h: 256,
      bg: null,
      fg: '#e0fbff',
      font: 'bold 200px Futura, "Trebuchet MS", Arial, sans-serif',
      glow: '#38bdf8',
    });
    const mat = neonMat(tex, neonList);
    mat.transparent = true;
    put(g, new THREE.PlaneGeometry(16, 4), mat, 0, fr.h - 3.2, fr.depth / 2 + 1.9);
    parent.add(g);
  }
}

// ---------------------------------------------------------------------------
// Northgate Shopping Center colonnades + Squire Rd tenant pylon
// ---------------------------------------------------------------------------
function buildNorthgate(
  parent: THREE.Group,
  M: HeroMats,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const fasciaMat = new THREE.MeshStandardMaterial({ color: 0xece4d2, roughness: 0.7 });
  const ngTex = signTexture('NORTHGATE SHOPPING CENTER', {
    w: 1024,
    h: 112,
    bg: '#166534',
    fg: '#ffffff',
    font: 'bold 64px Georgia, serif',
    border: '#d4af37',
    borderW: 8,
  });
  const ngMat = neonMat(ngTex, neonList);
  for (const [pcx, pcz] of NORTHGATE_PLAZA_CENTERS) {
    const b = findBuildingAt(pcx, pcz);
    if (!b || !b.ob) continue;
    const [cx, cz, ux, uz, hl, hw] = b.ob;
    const elev = getFootprintElevationRange(b.p);
    const baseY = elev.avgY + (elev.maxY - elev.avgY) * 0.45;
    let nx = -uz;
    let nz = ux;
    const toX = NORTHGATE_LOT_TARGET[0] - cx;
    const toZ = NORTHGATE_LOT_TARGET[1] - cz;
    if (nx * toX + nz * toZ < 0) {
      nx = -nx;
      nz = -nz;
    }
    const g = new THREE.Group();
    g.position.set(cx, baseY, cz);
    g.rotation.y = Math.atan2(nx, nz); // local +Z = storefront normal, local X = along façade
    const len = hl * 2 - 1.0;
    const fz = hw;
    put(g, new THREE.BoxGeometry(len, 0.4, 3.3), fasciaMat, 0, 4.45, fz + 1.65, 0, true);
    put(g, new THREE.BoxGeometry(len, 1.5, 0.4), fasciaMat, 0, 5.2, fz + 3.15);
    put(g, new THREE.BoxGeometry(len + 0.1, 0.18, 0.45), M.green, 0, 5.98, fz + 3.15);
    for (let x = -len / 2 + 0.4; x <= len / 2 - 0.4 + 0.01; x += 6.5) {
      put(g, tiledBox(0.55, 5.1, 0.55), M.brickRed, x, 1.75, fz + 3.0);
    }
    put(g, new THREE.PlaneGeometry(Math.min(len * 0.6, 24), 1.15), ngMat, 0, 5.2, fz + 3.37);
    // Storefront glazing band under the colonnade
    put(g, new THREE.BoxGeometry(len - 2, 2.6, 0.1), M.warmWindow, 0, 1.7, fz + 0.06);
    parent.add(g);
  }

  // Tall double-sided tenant pylon at the Squire Rd entrance
  const sA: [number, number] = [-1459.3, -779.7];
  const sB: [number, number] = [-1421.0, -717.2];
  const tx = sB[0] - sA[0];
  const tz = sB[1] - sA[1];
  const tl = Math.hypot(tx, tz);
  const tdx = tx / tl;
  const tdz = tz / tl;
  let nx = tdz;
  let nz = -tdx;
  const mx = (sA[0] + sB[0]) / 2;
  const mz = (sA[1] + sB[1]) / 2;
  if (nx * (-1396 - mx) + nz * (-838 - mz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  let px = mx;
  let pz = mz;
  for (let k = 0; k < 30; k++) {
    if (roadGrid.minCurbClearance(px, pz) >= 2.6 && !collider.touches(px, pz, 2.2)) break;
    px += nx;
    pz += nz;
  }
  const pg = new THREE.Group();
  pg.position.set(px, getTerrainHeight(px, pz) - 0.15, pz);
  pg.rotation.y = Math.atan2(tdx, tdz); // faces along Squire Rd so both directions see it
  for (const lx of [-2.1, 2.1]) {
    put(pg, tiledBox(0.9, 11.5, 0.9), M.brickRed, lx, 5.75, 0, 0, true);
  }
  put(pg, new THREE.BoxGeometry(3.6, 8.6, 0.7), M.white, 0, 6.9, 0, 0, true);
  const pylon = neonMat(northgatePylonTexture(), neonList);
  put(pg, new THREE.PlaneGeometry(3.4, 8.4), pylon, 0, 6.9, 0.36);
  put(pg, new THREE.PlaneGeometry(3.4, 8.4), pylon, 0, 6.9, -0.36, Math.PI);
  const crown = new THREE.CylinderGeometry(2.6, 2.6, 0.8, 16, 1, false, -Math.PI / 2, Math.PI);
  crown.rotateX(-Math.PI / 2);
  put(pg, crown, M.green, 0, 11.4, 0);
  put(pg, tiledBox(5.4, 0.6, 1.4), M.granite, 0, 0.3, 0);
  parent.add(pg);
  addBoxCollider(collider, px, pz, pg.rotation.y, 5.4, 1.4, 'Northgate Shopping Center');
}

// ---------------------------------------------------------------------------
// William G. Reinstein Bandstand (Revere Beach seawall promenade at Shirley Ave)
// ---------------------------------------------------------------------------
function buildRevereBandstand(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  // Directly across from Shirley Ave on the east seawall promenade (clear of RBB carriageway!)
  let bx = 336.0;
  const bz = 1362.4;
  for (let k = 0; k < 28; k++) {
    if (roadGrid.minCurbClearance(bx, bz) >= 8.2) break;
    bx += 1.0;
  }
  const baseY = getTerrainHeight(bx, bz);
  const g = new THREE.Group();
  g.position.set(bx, baseY, bz);

  const R = 6.2;
  const deckH = 1.15;
  // Deep granite foundation skirt so promenade edge never floats
  put(g, new THREE.CylinderGeometry(R + 0.35, R + 0.65, deckH + 1.8, 8), M.granite, 0, (deckH - 1.8) * 0.5, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(R + 0.48, R + 0.48, 0.22, 8), M.limestone, 0, deckH + 0.05, 0, Math.PI / 8);

  // West (blvd) & East (ocean) broad granite entry steps
  for (const sDir of [-1, 1]) {
    for (let s = 0; s < 3; s++) {
      const sh = deckH * (1 - (s + 1) / 4);
      put(g, tiledBox(1.1, sh, 3.6), M.granite, sDir * (R + 0.35 + s * 0.55), sh * 0.5, 0);
    }
  }

  // 8 slim iron posts with curled brackets, and an iron railing, as in photos of the beach pavilion
  const iron = new THREE.MeshStandardMaterial({ color: 0x2c3f46, roughness: 0.55, metalness: 0.3 });
  const roofDark = new THREE.MeshStandardMaterial({ color: 0x3d3831, roughness: 0.92 });
  const colH = 4.2;
  const colR = R - 0.55;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const cx = Math.cos(a) * colR;
    const cz = Math.sin(a) * colR;
    put(g, new THREE.CylinderGeometry(0.11, 0.15, colH, 10), iron, cx, deckH + colH / 2, cz, 0, true);
    for (const y of [0.12, 2.5]) put(g, new THREE.CylinderGeometry(0.2, 0.22, 0.2, 10), iron, cx, deckH + y, cz);
    for (const side of [1, 7]) {
      // Curl under the roof beam toward each neighbouring post
      const b = ((i + side) * Math.PI) / 4 + Math.PI / 8;
      const [ex, ez] = [Math.cos(b) * colR - cx, Math.sin(b) * colR - cz];
      const turn = Math.atan2(-ez, ex);
      const [dx, dz] = [ex / Math.hypot(ex, ez), ez / Math.hypot(ex, ez)];
      put(g, new THREE.TorusGeometry(1.25, 0.05, 5, 12, Math.PI / 2).rotateZ(Math.PI / 2), iron, cx + dx * 1.3, deckH + colH - 1.3, cz + dz * 1.3, turn);
      for (const [o, y, q] of [[0.42, 0.42, 0.22], [0.8, 0.24, 0.13], [0.24, 0.85, 0.13]]) put(g, new THREE.TorusGeometry(q, 0.035, 5, 12), iron, cx + dx * o, deckH + colH - y, cz + dz * o, turn);
    }

    // Railings on all sides except West (i=3->4) & East (i=7->0) stair openings
    if (i !== 3 && i !== 7) {
      const aNext = ((i + 1) * Math.PI) / 4 + Math.PI / 8;
      const nx = Math.cos(aNext) * colR;
      const nz = Math.sin(aNext) * colR;
      const mx = (cx + nx) * 0.5;
      const mz = (cz + nz) * 0.5;
      const segLen = Math.hypot(nx - cx, nz - cz);
      const segRot = Math.atan2(nx - cx, nz - cz);
      put(g, new THREE.BoxGeometry(0.14, 0.14, segLen), iron, mx, deckH + 0.96, mz, segRot);
      put(g, new THREE.BoxGeometry(0.16, 0.12, segLen), iron, mx, deckH + 0.22, mz, segRot);
      for (const f of [0.22, 0.4, 0.6, 0.78]) {
        put(g, new THREE.CylinderGeometry(0.035, 0.035, 0.72, 6), iron, cx + (nx - cx) * f, deckH + 0.58, cz + (nz - cz) * f);
      }
    }
  }

  // White board ceiling, exposed rafter ends, low wide roof and copper finials
  put(g, new THREE.CylinderGeometry(R - 0.3, R - 0.3, 0.14, 8), M.white, 0, deckH + colH + 0.12, 0, Math.PI / 8);
  put(g, new THREE.CylinderGeometry(R - 0.15, R - 0.15, 0.34, 8, 1, true), iron, 0, deckH + colH + 0.14, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(R + 0.95, R + 1.05, 0.24, 8), roofDark, 0, deckH + colH + 0.44, 0, Math.PI / 8, true);
  put(g, new THREE.ConeGeometry(R + 1.1, 1.75, 8), roofDark, 0, deckH + colH + 1.42, 0, Math.PI / 8, true);
  for (let i = 0; i < 40; i++) {
    const a = (i * Math.PI) / 20;
    put(g, new THREE.BoxGeometry(1.1, 0.12, 0.1), roofDark, Math.cos(a) * (R + 0.2), deckH + colH + 0.3, Math.sin(a) * (R + 0.2), -a);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    put(g, new THREE.ConeGeometry(0.17, 0.62, 5), M.copper, Math.cos(a + Math.PI / 8) * (R + 0.95), deckH + colH + 0.85, Math.sin(a + Math.PI / 8) * (R + 0.95));
  }
  put(g, new THREE.ConeGeometry(0.34, 1.1, 6), M.copper, 0, deckH + colH + 2.7, 0);

  // "REINSTEIN BANDSTAND" plaque facing Revere Beach Blvd (west) and Ocean (east)
  const bandTex = signTexture('REINSTEIN BANDSTAND', {
    w: 1024,
    h: 112,
    bg: '#1b4332',
    fg: '#fef3c7',
    font: 'bold 62px Georgia, "Times New Roman", serif',
    border: '#d4af37',
    borderW: 8,
  });
  const bandMat = neonMat(bandTex, neonList);
  put(g, new THREE.PlaneGeometry(4.2, 0.52), bandMat, -(R - 0.2), deckH + colH - 0.16, 0, -Math.PI / 2);
  put(g, new THREE.PlaneGeometry(4.2, 0.52), bandMat, R - 0.2, deckH + colH - 0.16, 0, Math.PI / 2);

  // Warm interior stage light fixture + soft night glow halo
  put(g, new THREE.SphereGeometry(0.32, 10, 8), lampGlow, 0, deckH + colH - 0.25, 0);
  put(g, new THREE.PlaneGeometry(6.5, 6.5), M.glow, 0, deckH + 1.8, 0, Math.PI / 2);

  parent.add(g);
  addBoxCollider(collider, bx, bz, 0, R * 1.65, R * 1.65, 'William G. Reinstein Bandstand');
}

// ---------------------------------------------------------------------------
// Iconic Revere Beach Clock at Peter McCauley Plaza (ocean side of RBB,
// directly aligned with the Wonderland Pedestrian Bridge east landing!)
// ---------------------------------------------------------------------------
function revereClockFaceTexture(): THREE.CanvasTexture {
  const hit = texCache.get('revere-beach-clock-face');
  if (hit) return hit;
  const [c, ctx] = makeCanvas(512, 512);
  const cx = 256;
  const cy = 256;

  // Dark bronze/forest outer bezel ring
  ctx.fillStyle = '#1b3a2d';
  ctx.fillRect(0, 0, 512, 512);

  // Warm illuminated vintage ivory clock dial
  const grad = ctx.createRadialGradient(cx, cy, 24, cx, cy, 236);
  grad.addColorStop(0, '#fffdf5');
  grad.addColorStop(0.82, '#f9f1dc');
  grad.addColorStop(1, '#e4d4b0');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 236, 0, Math.PI * 2);
  ctx.fill();

  // Inner brass bezel & minute rail track
  ctx.strokeStyle = '#9a7b3c';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 230, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 212, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 198, 0, Math.PI * 2);
  ctx.stroke();

  // 60 minute tick marks
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const major = i % 5 === 0;
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = major ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (major ? 194 : 200), cy + Math.sin(a) * (major ? 194 : 200));
    ctx.lineTo(cx + Math.cos(a) * 212, cy + Math.sin(a) * 212);
    ctx.stroke();
  }

  // Classic Roman numerals
  const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const rx = cx + Math.cos(a) * 165;
    const ry = cy + Math.sin(a) * 165;
    ctx.fillText(numerals[i], rx, ry);
  }

  // Historic Revere Beach dial lettering
  ctx.fillStyle = '#1b4332';
  ctx.font = 'bold 24px Georgia, "Times New Roman", serif';
  ctx.fillText('REVERE BEACH', cx, cy - 68);
  ctx.fillStyle = '#7c5c26';
  ctx.font = 'bold 17px Georgia, "Times New Roman", serif';
  ctx.fillText('EST. 1896', cx, cy + 78);

  // Ornate spade hour hand (10:10) & minute hand
  const drawHand = (angleRad: number, length: number, width: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(-width * 0.65, 22);
    ctx.lineTo(width * 0.65, 22);
    ctx.lineTo(width * 0.35, -length);
    ctx.lineTo(0, -length - 18);
    ctx.lineTo(-width * 0.35, -length);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawHand((-55 * Math.PI) / 180, 102, 13);
  drawHand((60 * Math.PI) / 180, 148, 9);

  // Brass center hub
  ctx.fillStyle = '#c8a24a';
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 3;
  ctx.stroke();

  const tex = finishTex(c, false);
  texCache.set('revere-beach-clock-face', tex);
  return tex;
}

function buildRevereBeachClock(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): WalkableDeckZone {
  // Peter McCauley Plaza on the ocean side of Revere Beach Blvd, aligned with Wonderland Bridge
  let cx = 473.5;
  const cz = 696.0;
  for (let k = 0; k < 14; k++) {
    if (roadGrid.minCurbClearance(cx, cz) >= 5.2) break;
    cx += 0.8;
  }
  const baseY = getTerrainHeight(cx, cz);
  const g = new THREE.Group();
  g.position.set(cx, baseY, cz);
  const rotY = -0.27;
  g.rotation.y = rotY;

  const castIronMat = new THREE.MeshStandardMaterial({
    color: 0x16382b,
    roughness: 0.42,
    metalness: 0.68,
  });

  // 1. Walkable circular stepped granite & brick plaza apron (radius 4.6m)
  const plazaR = 4.6;
  put(g, new THREE.CylinderGeometry(plazaR + 0.35, plazaR + 0.55, 0.55, 20), M.granite, 0, -0.18, 0);
  put(g, new THREE.CylinderGeometry(plazaR, plazaR + 0.12, 0.16, 20), M.limestone, 0, 0.14, 0, 0, true);
  put(g, new THREE.CylinderGeometry(2.15, 2.25, 0.05, 16), M.brickRed, 0, 0.24, 0);

  // 2. Iconic dark-green Victorian cast-iron clock pedestal & fluted post (~6.4m tall)
  const py = 0.26;
  put(g, new THREE.CylinderGeometry(0.68, 0.82, 0.32, 8), M.granite, 0, py + 0.16, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(0.46, 0.62, 1.45, 8), castIronMat, 0, py + 1.02, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(0.56, 0.5, 0.18, 8), M.gold, 0, py + 1.78, 0, Math.PI / 8);

  // Tapered fluted shaft
  put(g, new THREE.CylinderGeometry(0.22, 0.34, 2.35, 12), castIronMat, 0, py + 3.0, 0, 0, true);
  put(g, new THREE.CylinderGeometry(0.32, 0.26, 0.14, 12), M.gold, 0, py + 2.55, 0);
  put(g, new THREE.CylinderGeometry(0.34, 0.24, 0.18, 12), M.gold, 0, py + 4.18, 0);

  // Ornate decorative scroll brackets under the clock head
  for (const s of [-1, 1]) {
    put(g, new THREE.BoxGeometry(0.14, 0.55, 0.72), castIronMat, 0, py + 4.02, s * 0.42);
    put(g, new THREE.SphereGeometry(0.09, 8, 6), M.gold, 0, py + 3.74, s * 0.72);
  }

  // 3. Double-sided illuminated classic clock drum (faces West to RBB & East to the Atlantic!)
  const headY = py + 5.05;
  const drum = new THREE.CylinderGeometry(0.96, 0.96, 0.52, 24);
  drum.rotateZ(Math.PI / 2);
  put(g, drum, castIronMat, 0, headY, 0, 0, true);

  // Gold bezel trim rings on both West (-X) and East (+X) faces
  for (const side of [-1, 1]) {
    const bezel = new THREE.TorusGeometry(0.9, 0.065, 8, 24);
    bezel.rotateY(Math.PI / 2);
    put(g, bezel, M.gold, side * 0.27, headY, 0);
  }

  // Crisp illuminated Roman-numeral clock faces (glow warmly at golden hour & night!)
  const clockTex = revereClockFaceTexture();
  const clockMat = neonMat(clockTex, neonList);
  const faceGeom = new THREE.CircleGeometry(0.87, 24);
  put(g, faceGeom, clockMat, -0.275, headY, 0, -Math.PI / 2);
  put(g, faceGeom, clockMat, 0.275, headY, 0, Math.PI / 2);

  // Ornamental Victorian crown crest + tall gold finial spire on top
  put(g, new THREE.CylinderGeometry(0.28, 0.48, 0.32, 8), castIronMat, 0, headY + 1.04, 0, Math.PI / 8);
  put(g, new THREE.SphereGeometry(0.18, 10, 8), M.gold, 0, headY + 1.32, 0);
  put(g, new THREE.ConeGeometry(0.11, 0.62, 8), M.gold, 0, headY + 1.72, 0);

  // Commemorative "REVERE BEACH" bronze plaques on West & East pedestal faces
  const plaqueTex = signTexture('REVERE BEACH', {
    w: 512,
    h: 128,
    bg: '#16382b',
    fg: '#fef3c7',
    font: 'bold 46px Georgia, "Times New Roman", serif',
    sub: "AMERICA'S FIRST PUBLIC BEACH  ·  1896",
    subFont: 'bold 20px Georgia, "Times New Roman", serif',
    border: '#d4af37',
    borderW: 8,
  });
  const plaqueMat = neonMat(plaqueTex, neonList);
  put(g, new THREE.PlaneGeometry(0.84, 0.24), plaqueMat, -0.56, py + 1.15, 0, -Math.PI / 2);
  put(g, new THREE.PlaneGeometry(0.84, 0.24), plaqueMat, 0.56, py + 1.15, 0, Math.PI / 2);

  // 4. Flanking Victorian promenade globe lamps + granite memorial benches on the plaza edge
  for (const s of [-1, 1]) {
    put(g, new THREE.CylinderGeometry(0.06, 0.1, 3.2, 8), castIronMat, -1.25, py + 1.6, s * 3.55, 0, true);
    put(g, new THREE.SphereGeometry(0.24, 10, 8), lampGlow, -1.25, py + 3.3, s * 3.55);
    put(g, new THREE.BoxGeometry(1.75, 0.14, 0.56), M.granite, 0.65, py + 0.46, s * 3.45, 0, true);
    put(g, new THREE.BoxGeometry(0.22, 0.42, 0.48), M.granite, 0.0, py + 0.21, s * 3.45);
    put(g, new THREE.BoxGeometry(0.22, 0.42, 0.48), M.granite, 1.3, py + 0.21, s * 3.45);
  }

  parent.add(g);

  // Only collide with the slim central pedestal so players can walk freely all around the clock plaza!
  addBoxCollider(collider, cx, cz, rotY, 1.3, 1.3, 'Revere Beach Clock · Peter McCauley Plaza');

  return {
    cx,
    cz,
    ux: 1,
    uz: 0,
    halfL: plazaR,
    halfW: plazaR,
    surfaceY: baseY + 0.22,
    radius: plazaR,
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
export function buildRevereHeroLandmarks(
  parent: THREE.Group,
  opts: {
    lampGlowMaterial: THREE.MeshBasicMaterial;
    collider: SpatialColliderGrid;
    roadGrid: RoadClearanceGrid;
    chunkMgr: SpatialChunkManager;
  }
): HeroLandmarksController {
  const { lampGlowMaterial, collider, roadGrid, chunkMgr } = opts;
  const M = createMats();
  const neonList: THREE.MeshBasicMaterial[] = [];
  const beaconList: THREE.MeshBasicMaterial[] = [];
  const blueBeaconList: THREE.MeshBasicMaterial[] = [];
  const staticGroup = new THREE.Group();

  const heroBuildings = new Map<HeroKey, BuildingData>();
  for (const b of REVERE_CITY.buildings) {
    const k = getHeroKey(b);
    if (k) heroBuildings.set(k, b);
  }

  const safe = (label: string, fn: () => void) => {
    try {
      fn();
    } catch (err) {
      console.warn(`[heroLandmarks] ${label} skipped`, err);
    }
  };

  const ic = heroBuildings.get('immaculate');
  if (ic) {
    safe('Immaculate Conception', () =>
      buildChurch(
        staticGroup,
        frameFor(ic),
        { name: 'Immaculate Conception', wall: M.brickRed, spire: M.slate, roof: M.slate, campanile: false, towerSide: -1 },
        M,
        roadGrid,
        collider
      )
    );
  }
  // Modelled after photos. The second value is the direction of the street each one faces.
  const fromPhotos: [HeroKey, [number, number], (fr: Frame) => void][] = [
    ['cityhall', [-0.92, -0.4], (fr) => buildCityHall(staticGroup, fr, M)],
    ['library', [-0.8, -0.6], (fr) => buildLibrary(staticGroup, fr, M, lampGlowMaterial, roadGrid, collider)],
    ['firehq', [0.91, 0.42], (fr) => buildFireHQ(staticGroup, fr, M, beaconList)],
    ['postoffice', [0.61, 0.79], (fr) => buildPostOffice(staticGroup, fr, M)],
    ['stanthony', [0.94, 0.34], (fr) => buildStAnthony(staticGroup, fr, M)],
    ['statepolice', [-0.96, -0.29], (fr) => buildStatePolice(staticGroup, fr, M, blueBeaconList)],
    ['policehq', [0.6, -0.8], (fr) => buildPoliceHQ(staticGroup, fr, M, roadGrid, collider)],
    ['kellys', [0.88, 0.47], (fr) => buildKellys(staticGroup, fr, M, neonList, roadGrid)],
    ['bianchis', [0.89, 0.45], (fr) => buildBianchis(staticGroup, fr, M, roadGrid)],
    ['beachmont', [0.9, 0.43], (fr) => buildBeachmontGables(staticGroup, fr, M)],
    ['garage', [0.96, 0.29], (fr) => buildWonderlandGarage(staticGroup, fr, M)],
  ];
  for (const [key, street, build] of fromPhotos) {
    const b = heroBuildings.get(key);
    if (b) safe(key, () => build(frameFor(b, street)));
  }

  let bridgeSpec: WalkableBridgeSpec | null = null;
  const deckZones: WalkableDeckZone[] = [];

  safe('Reinstein Bandstand', () => buildRevereBandstand(staticGroup, M, lampGlowMaterial, neonList, roadGrid, collider));
  safe('Della Russo Stadium', () => buildDellaRussoStadium(staticGroup, M, lampGlowMaterial, neonList, collider));
  safe('Wonderland bridge', () => {
    bridgeSpec = buildWonderlandBridge(staticGroup, M, lampGlowMaterial, neonList, roadGrid, collider);
  });
  safe('Dryft plaza', () => {
    deckZones.push(...buildDryftPlaza(staticGroup, M, lampGlowMaterial));
  });
  safe('Revere Beach Clock', () => {
    deckZones.push(buildRevereBeachClock(staticGroup, M, lampGlowMaterial, neonList, roadGrid, collider));
  });
  safe('Condo towers', () => buildCondoTowers(staticGroup, parent, chunkMgr, M, neonList));
  safe('Schools', () => buildSchools(parent, chunkMgr, roadGrid, collider));
  safe('Northgate', () => buildNorthgate(staticGroup, M, neonList, roadGrid, collider));

  batchStaticGroupByMaterial(staticGroup, parent, chunkMgr, {
    chunkSize: 320,
    maxDist: 720,
    shadowDist: 110,
  });

  const getWalkSurfaceY = (x: number, z: number, currentY?: number): number | null => {
    // 1. Walkable Wonderland Pedestrian Bridge (ramps + elevated skybridge over Ocean Ave)
    if (bridgeSpec && currentY !== undefined) {
      const b = bridgeSpec;
      const dx = x - b.midX;
      const dz = z - b.midZ;
      if (Math.abs(dx) < 62 && Math.abs(dz) < 42) {
        const lx = dx * b.ux + dz * b.uz;
        const lz = -dx * b.uz + dz * b.ux;
        if (Math.abs(lz) <= b.halfWidth) {
          if (lx >= b.westFootX - 0.6 && lx <= b.westTopX) {
            const t = Math.max(0, Math.min(1, (lx - b.westFootX) / (b.westTopX - b.westFootX)));
            const rampY = b.westGroundY + t * (b.deckTopY - b.westGroundY);
            if (Math.abs(currentY - rampY) <= 2.6 || t <= 0.28) return rampY;
          }
          if (lx >= b.eastTopX && lx <= b.eastFootX + 0.6) {
            const t = Math.max(0, Math.min(1, (b.eastFootX - lx) / (b.eastFootX - b.eastTopX)));
            const rampY = b.eastGroundY + t * (b.deckTopY - b.eastGroundY);
            if (Math.abs(currentY - rampY) <= 2.6 || t <= 0.28) return rampY;
          }
          if (lx > b.westTopX && lx < b.eastTopX && currentY >= b.baseY + 3.2) {
            return b.deckTopY;
          }
        }
      }
    }

    // 2. Walkable Dryft teak patio, Wonderland promenade & Revere Beach Clock plaza apron
    let bestDeckY: number | null = null;
    for (const d of deckZones) {
      const dx = x - d.cx;
      const dz = z - d.cz;
      if (d.radius !== undefined) {
        if (dx * dx + dz * dz <= d.radius * d.radius) {
          if (bestDeckY === null || d.surfaceY > bestDeckY) bestDeckY = d.surfaceY;
        }
      } else {
        const lx = dx * d.ux + dz * d.uz;
        const lz = -dx * d.uz + dz * d.ux;
        if (Math.abs(lx) <= d.halfL && Math.abs(lz) <= d.halfW) {
          if (bestDeckY === null || d.surfaceY > bestDeckY) bestDeckY = d.surfaceY;
        }
      }
    }
    return bestDeckY;
  };

  const constrainWalkPosition = (
    x: number,
    z: number,
    y: number
  ): { x: number; z: number } | null => {
    if (!bridgeSpec) return null;
    const b = bridgeSpec;
    if (y < b.baseY + 1.35) return null;
    const dx = x - b.midX;
    const dz = z - b.midZ;
    if (Math.abs(dx) > 62 || Math.abs(dz) > 42) return null;
    const lx = dx * b.ux + dz * b.uz;
    const lz = -dx * b.uz + dz * b.ux;
    if (lx < b.westFootX || lx > b.eastFootX) return null;
    const maxLz = 1.92;
    if (Math.abs(lz) > maxLz && Math.abs(lz) < 4.2) {
      const clampedLz = Math.sign(lz) * maxLz;
      return {
        x: b.midX + lx * b.ux - clampedLz * b.uz,
        z: b.midZ + lx * b.uz + clampedLz * b.ux,
      };
    }
    return null;
  };

  const setTimeOfDay = (time: HeroTimeOfDay) => {
    const neon = time === 'night' ? 1.55 : time === 'golden' ? 1.18 : 0.94;
    for (const m of neonList) m.color.setScalar(neon);
    const beacon = time === 'night' ? 2.2 : time === 'golden' ? 1.4 : 0.8;
    for (const m of beaconList) m.color.setRGB(beacon, 0.12 * beacon, 0.12 * beacon);
    for (const m of blueBeaconList) m.color.setRGB(0.18 * beacon, 0.45 * beacon, beacon);
    M.stained.emissiveIntensity = time === 'night' ? 1.25 : time === 'golden' ? 0.45 : 0.12;
    M.warmWindow.emissiveIntensity = time === 'night' ? 1.35 : time === 'golden' ? 0.5 : 0.04;
    setLandmarkWindowGlow(time === 'night' ? 1.1 : time === 'golden' ? 0.35 : 0.03);
    setSchoolWindowGlow(time === 'night' ? 0.8 : time === 'golden' ? 0.25 : 0.02);
    M.glow.opacity = time === 'night' ? 0.85 : time === 'golden' ? 0.28 : 0.0;
  };
  setTimeOfDay('golden');

  return { setTimeOfDay, getWalkSurfaceY, constrainWalkPosition };
}
