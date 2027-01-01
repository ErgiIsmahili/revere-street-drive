import * as THREE from 'three';
import { cloneTransformableGeometry, sharedGltfLoader } from './gltfLoader';
import { REVERE_CITY } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { inRailCut, nearDeck, wireShare } from '../data/crossings';
import { beachmontFloor, buildBeachmontStation, buildRaisedLine, buildWelcomeSign, HALF_LENGTH, setStationLamps } from './beachmontStation';
import { buildRevereBeachStation, REVERE_BEACH, REVERE_BEACH_LENGTH, revereBeachFloor, revereBeachMachines } from './revereBeachStation';
import { loadModel } from './downloads';
import { snowHold } from './groundCover';
import { gameStarted } from './startup';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import {
  SpatialChunkManager,
  batchStaticGroupByMaterial,
  buildChunkedInstancedMesh,
  InstancedPlacement,
  getChunkKey,
  getChunkCenter,
} from './spatialChunks';
import { CameraTargetOverride } from './cameraRig';
import { createRadialGradientTexture } from './textures';

/**
 * Working, realistic, rideable MBTA Blue Line system for Revere, MA:
 * - Stitches exact OSM double-track Blue Line segments (Suffolk Downs <-> Beachmont <-> Revere Beach <-> Wonderland)
 * - Crushed granite ballast, concrete railroad ties, gleaming twin steel rails, and authentic overhead catenary (OCS)
 * - 4 track-aligned side-platform MBTA stations with walkable ramps, tactile edges, canopies, LED arrival boards,
 *   and downloaded CC0 3D station models (CharlieCard fare kiosks, subway turnstiles, Wonderland buffer stops)
 * - 4 live 4-car articulated Blue Line trains powered by downloaded CC0 3D electric metro railcar GLBs
 *   with raised scissor pantographs, working headlights/tail lights, glowing LED destination headsigns,
 *   station stops with door-open glow + MBTA chimes, smooth terminal crossovers, and full player rideability!
 */

export type BlueLineDirection = 'outbound' | 'inbound';
export type BlueLineCamView = 'chase' | 'cab' | 'window';

export interface BlueLineStationInfo {
  id: 'wonderland' | 'revere-beach' | 'beachmont' | 'suffolk-downs';
  name: string;
  shortName: string;
  x: number;
  z: number;
  tx: number; // unit track tangent pointing North (Outbound)
  tz: number;
  rx: number; // unit right normal pointing East (Outbound platform side)
  rz: number;
  platformLen: number;
  outboundDist: number; // distance along Outbound track
  inboundDist: number; // distance along Inbound track
}

export interface BlueLineStationProximity {
  station: BlueLineStationInfo;
  distM: number;
  onPlatform: boolean;
  boardingTrainIdx: number; // -1 if none currently boarding
  boardingDirection: BlueLineDirection | null;
  nextOutboundSec: number;
  nextInboundSec: number;
}

export interface BlueLineRideState {
  riding: boolean;
  trainIdx: number;
  direction: BlueLineDirection;
  destination: 'WONDERLAND' | 'BOWDOIN';
  speedMps: number;
  nextStationName: string;
  nextStationDistM: number;
  atStationName: string | null;
  doorsOpen: boolean;
  stopRequested: boolean;
  camView: BlueLineCamView;
  x: number;
  y: number;
  z: number;
  heading: number;
}

export interface BlueLineUpdateResult {
  nearestTrainDistM: number;
  trainMoving: boolean;
  chimeTriggered: boolean;
  autoDisembark: { x: number; y: number; z: number; heading: number; stationName: string } | null;
}

// Exact OSM railway indices belonging to the MBTA Blue Line in Revere (used to skip legacy flat ribbon)
export const BLUE_LINE_RAILWAY_INDICES = new Set<number>([
  0, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26,
  40, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59,
]);

// Generic OSM station overpass/canopy footprints that sit directly across the Blue Line tracks (minD < 3.4m)
const OBSTRUCTING_TRACK_CENTERS: [number, number][] = [
  [223.2, 2483.2], // Beachmont station overpass
  [216.5, 2470.5], // Beachmont station building
  [233.2, 1285.0], // Revere Beach station lobby and the health center joined to it, drawn by healthCenter.ts
  [265.7, 2354.2], // Trackside shed clipping track envelope
];

export function isObstructingBlueLineCorridor(pts: [number, number][]): boolean {
  if (!pts || pts.length === 0) return false;
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < pts.length; i++) {
    sx += pts[i][0];
    sz += pts[i][1];
  }
  const cx = sx / pts.length;
  const cz = sz / pts.length;
  for (const [ox, oz] of OBSTRUCTING_TRACK_CENTERS) {
    if (Math.abs(cx - ox) < 3.0 && Math.abs(cz - oz) < 3.0) return true;
  }
  return false;
}

// Connected double-track chains (verified gap = 0.00m in src/data/revere-city.json)
const OUTBOUND_SEG_IDS = [0, 58, 24, 13, 17, 12, 16, 55, 54]; // East track: Suffolk Downs -> Wonderland
const INBOUND_SEG_IDS = [53, 56, 57, 14, 46, 15, 18, 26, 59, 45]; // West track: Wonderland -> Suffolk Downs

const STATION_SEEDS: {
  id: BlueLineStationInfo['id'];
  name: string;
  shortName: string;
  x: number;
  z: number;
  platformLen: number;
}[] = [
  { id: 'suffolk-downs', name: 'Suffolk Downs', shortName: 'SUFFOLK DOWNS', x: -61.0, z: 3054.5, platformLen: 60 },
  { id: 'beachmont', name: 'Beachmont', shortName: 'BEACHMONT', x: 220.5, z: 2474.8, platformLen: HALF_LENGTH * 2 },
  { id: 'revere-beach', name: 'Revere Beach', shortName: 'REVERE BEACH', x: REVERE_BEACH.x, z: REVERE_BEACH.z, platformLen: REVERE_BEACH_LENGTH },
  { id: 'wonderland', name: 'Wonderland', shortName: 'WONDERLAND', x: 293.9, z: 670.3, platformLen: 70 },
];

const CAR_LEN = 13.4;
const CAR_SPACING = 14.15; // leaves 0.75m for rubber inter-car gangway
const CAR_WIDTH = 2.84;
const CAR_HEIGHT = 3.52;
const RAIL_TOP_Y = 0.19;
const CATENARY_WIRE_Y = 5.45;
const PLATFORM_Y = 1.02;
const PLATFORM_INNER_X = 3.52; // clear of 2.84m cars on ±1.98m track centers (2.0 + 1.42 = 3.42m -> 10cm boarding gap!)
const PLATFORM_OUTER_X = 7.05;
const RAMP_LEN = 8.5;

const MAX_SPEED_MPS = 19.6; // ~44 mph authentic MBTA Blue Line cruising speed
const ACCEL_MPS2 = 1.45;
const DECEL_MPS2 = 1.65;
const STATION_DWELL_SEC = 8.5;
const CROSSOVER_LEN = 28.0;
const CROSSOVER_SPEED = 7.2;
const MIN_TRACK_SEP = 3.96; // enforce clean 3.96m center-to-center double-track spacing

const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';
const gltfLoader = sharedGltfLoader();

interface TrackPolyline {
  pts: [number, number][];
  cum: number[];
  total: number;
}

function dist2D(a: [number, number], b: [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function stitchSegments(ids: number[]): TrackPolyline {
  const pts: [number, number][] = [];
  for (const idx of ids) {
    const raw = REVERE_CITY.railways[idx];
    if (!raw || raw.length < 2) continue;
    const seg: [number, number][] = raw.map((p) => [p[0], p[1]]);
    if (pts.length > 0) {
      const dStart = dist2D(pts[pts.length - 1], seg[0]);
      const dEnd = dist2D(pts[pts.length - 1], seg[seg.length - 1]);
      if (dEnd < dStart) seg.reverse();
      const gap = dist2D(pts[pts.length - 1], seg[0]);
      for (let i = gap < 0.5 ? 1 : 0; i < seg.length; i++) pts.push(seg[i]);
    } else {
      for (const p of seg) pts.push(p);
    }
  }
  const cum: number[] = [0];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    total += dist2D(pts[i], pts[i + 1]);
    cum.push(total);
  }
  return { pts, cum, total };
}

function sampleTrack(tr: TrackPolyline, dist: number): { x: number; z: number; tx: number; tz: number } {
  const d = Math.max(0, Math.min(tr.total, dist));
  const cum = tr.cum;
  let lo = 0;
  let hi = cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid + 1] < d) lo = mid + 1;
    else hi = mid;
  }
  const segLen = Math.max(1e-4, cum[lo + 1] - cum[lo]);
  const f = (d - cum[lo]) / segLen;
  const a = tr.pts[lo];
  const b = tr.pts[lo + 1];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  return { x: a[0] + dx * f, z: a[1] + dz * f, tx: dx / len, tz: dz / len };
}

function nearestOnTrack(tr: TrackPolyline, sx: number, sz: number): { dist: number; s: number; x: number; z: number; tx: number; tz: number } {
  let bestD = Infinity;
  let bestS = 0;
  let bestX = tr.pts[0][0];
  let bestZ = tr.pts[0][1];
  let bestTx = 0;
  let bestTz = -1;
  for (let i = 0; i < tr.pts.length - 1; i++) {
    const a = tr.pts[i];
    const b = tr.pts[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1e-5;
    const u = Math.max(0, Math.min(1, ((sx - a[0]) * dx + (sz - a[1]) * dz) / (len * len)));
    const px = a[0] + dx * u;
    const pz = a[1] + dz * u;
    const dd = Math.hypot(px - sx, pz - sz);
    if (dd < bestD) {
      bestD = dd;
      bestS = tr.cum[i] + u * len;
      bestX = px;
      bestZ = pz;
      bestTx = dx / len;
      bestTz = dz / len;
    }
  }
  return { dist: bestD, s: bestS, x: bestX, z: bestZ, tx: bestTx, tz: bestTz };
}

/** Whether a point is within `reach` meters of a track. The quick form of `nearestOnTrack`, for lawns and yards. */
function isNearTrack(tr: TrackPolyline, x: number, z: number, reach: number): boolean {
  const pts = tr.pts;
  const reachSq = reach * reach;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0];
    const az = pts[i][1];
    const bx = pts[i + 1][0];
    const bz = pts[i + 1][1];
    if (x < Math.min(ax, bx) - reach || x > Math.max(ax, bx) + reach) continue;
    if (z < Math.min(az, bz) - reach || z > Math.max(az, bz) + reach) continue;
    const dx = bx - ax;
    const dz = bz - az;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-10)));
    const ox = ax + dx * u - x;
    const oz = az + dz * u - z;
    if (ox * ox + oz * oz < reachSq) return true;
  }
  return false;
}

/**
 * Ensures clean parallel double-track separation (>= MIN_TRACK_SEP) everywhere along the corridor
 * by resampling the corridor centerline every 8m and generating crisp parallel East/West tracks.
 */
function buildCleanDoubleTracks(): {
  centerline: TrackPolyline;
  outbound: TrackPolyline; // East track, Northbound (Suffolk Downs -> Wonderland)
  inbound: TrackPolyline;  // West track, Southbound (Wonderland -> Suffolk Downs)
} {
  const rawOut = stitchSegments(OUTBOUND_SEG_IDS);
  const rawIn = stitchSegments(INBOUND_SEG_IDS);

  const step = 10.0;
  const count = Math.max(20, Math.floor(rawOut.total / step));
  const centerPts: [number, number][] = [];
  const eastPts: [number, number][] = [];
  const westPts: [number, number][] = [];

  for (let i = 0; i <= count; i++) {
    const s = (rawOut.total * i) / count;
    const po = sampleTrack(rawOut, s);
    const pi = nearestOnTrack(rawIn, po.x, po.z);
    const mx = (po.x + pi.x) * 0.5;
    const mz = (po.z + pi.z) * 0.5;
    // East normal = right of Northbound tangent (po.tx, po.tz)
    const rx = -po.tz;
    const rz = po.tx;
    const rawSep = Math.hypot(po.x - pi.x, po.z - pi.z);
    const halfSep = Math.max(MIN_TRACK_SEP * 0.5, Math.min(2.35, rawSep * 0.5));
    centerPts.push([mx, mz]);
    eastPts.push([mx + rx * halfSep, mz + rz * halfSep]);
    westPts.push([mx - rx * halfSep, mz - rz * halfSep]);
  }
  // Inbound runs North -> South (Wonderland -> Suffolk Downs), so reverse westPts
  westPts.reverse();

  const makePoly = (pts: [number, number][]): TrackPolyline => {
    const cum: number[] = [0];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      total += dist2D(pts[i], pts[i + 1]);
      cum.push(total);
    }
    return { pts, cum, total };
  };

  return {
    centerline: makePoly(centerPts),
    outbound: makePoly(eastPts),
    inbound: makePoly(westPts),
  };
}

// ---------------------------------------------------------------------------
// Procedural Canvas Textures (ballast, MBTA signs, destination LEDs)
// ---------------------------------------------------------------------------
function createBallastTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5a5650';
  g.fillRect(0, 0, 256, 256);
  let seed = 1337;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    const r = 1.1 + rnd() * 2.4;
    const v = 64 + Math.floor(rnd() * 82);
    g.fillStyle = `rgb(${v + 4},${v},${v - 5})`;
    g.fillRect(x, y, r, r);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createMbtaStationBanner(stationName: string, subtitle = 'MBTA BLUE LINE · BOWDOIN — WONDERLAND'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const g = c.getContext('2d')!;
  g.scale(0.5, 0.5);
  g.fillStyle = '#003da5';
  g.fillRect(0, 0, 1024, 224);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 1024, 14);
  g.fillRect(0, 210, 1024, 14);

  // Iconic white circular 'T' roundel
  g.beginPath();
  g.arc(108, 112, 66, 0, Math.PI * 2);
  g.fillStyle = '#ffffff';
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = '#0f172a';
  g.stroke();
  g.fillStyle = '#0f172a';
  g.fillRect(66, 76, 84, 20);
  g.fillRect(96, 86, 24, 74);

  g.fillStyle = '#ffffff';
  g.font = 'bold 74px Helvetica, Arial, sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(stationName.toUpperCase(), 202, 92, 790);

  g.fillStyle = '#cfe4ff';
  g.font = 'bold 30px Helvetica, Arial, sans-serif';
  g.fillText(subtitle, 204, 162, 790);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPlatformDirSign(text: string, sub: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b1220';
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#003da5';
  g.fillRect(0, 0, 512, 18);
  g.fillStyle = '#f8fafc';
  g.font = 'bold 36px Helvetica, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 54, 480);
  g.fillStyle = '#fbbf24';
  g.font = 'bold 26px "Courier New", monospace';
  g.fillText(sub, 256, 98, 480);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDestinationLedTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#05080d';
  g.fillRect(0, 0, 512, 96);
  g.shadowColor = '#ffaa22';
  g.shadowBlur = 12;
  g.fillStyle = '#ffbe3d';
  g.font = 'bold 62px "Courier New", monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 52, 480);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMbtaRoundelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fillStyle = '#ffffff';
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = '#0f172a';
  g.stroke();
  g.fillStyle = '#0f172a';
  g.fillRect(28, 32, 72, 18);
  g.fillRect(54, 40, 20, 62);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Scissor Pantograph + Fallback Procedural Car + Online GLB Upgrade
// ---------------------------------------------------------------------------
/** How much the overhead wire comes down (m) to pass under the streets that cross the line on bridges. */
const wireDip = (x: number, z: number): number => (CATENARY_WIRE_Y - 4.25) * wireShare(x, z);

function buildPantograph(metalMat: THREE.Material, darkMat: THREE.Material): THREE.Group {
  const p = new THREE.Group();
  // Base insulator frame on car roof (y=0 here = car roof ~3.52m, contact wire at 5.45m -> height ~1.72m)
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 1.4), darkMat);
  base.position.y = 0.06;
  p.add(base);

  const reachH = CATENARY_WIRE_Y - (RAIL_TOP_Y + CAR_HEIGHT);
  const midY = reachH * 0.52;

  // Lower diamond arms (angled forward/back to mid joint)
  for (const sx of [-0.36, 0.36]) {
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 1.35), metalMat);
    lower.position.set(sx, midY * 0.52, -0.35);
    lower.rotation.x = Math.atan2(midY, 1.05);
    p.add(lower);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 1.35), metalMat);
    upper.position.set(sx, midY + (reachH - midY) * 0.5, -0.35);
    upper.rotation.x = -Math.atan2(reachH - midY, 1.05);
    p.add(upper);
  }
  // Carbon collector bow touching the overhead contact wire
  const bow = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 0.14), darkMat);
  bow.position.set(0, reachH - 0.03, 0.15);
  p.add(bow);
  const hornL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.06), metalMat);
  hornL.position.set(-0.78, reachH - 0.09, 0.15);
  hornL.rotation.z = 0.45;
  const hornR = hornL.clone();
  hornR.position.x = 0.78;
  hornR.rotation.z = -0.45;
  p.add(hornL, hornR);
  return p;
}

interface TrainCarRig {
  root: THREE.Group;
  fallbackGroup: THREE.Group;
  glbSlot: THREE.Group;
  headlightsFront: THREE.Group;
  taillightsFront: THREE.Group;
  headsignFrontMat: THREE.MeshBasicMaterial | null;
  doorGlowLeft: THREE.Mesh;
  doorGlowRight: THREE.Mesh;
  isNorthEnd: boolean;
  isSouthEnd: boolean;
}

interface ActiveTrain {
  idx: number;
  cars: TrainCarRig[];
  gangways: THREE.Mesh[];
  direction: BlueLineDirection;
  phase: 'running' | 'dwelling' | 'crossover';
  dist: number; // lead position along current track
  speed: number;
  dwellTimer: number;
  currentStationIdx: number; // index into ordered stops for current direction
  crossoverProgress: number; // 0..1 during terminal switch
  crossoverStart: [number, number];
  crossoverEnd: [number, number];
  crossoverStartT: [number, number];
  crossoverEndT: [number, number];
  nextDirection: BlueLineDirection;
  headsignDest: 'WONDERLAND' | 'BOWDOIN';
}

// ---------------------------------------------------------------------------
// Main BlueLineSystem class
// ---------------------------------------------------------------------------
export class BlueLineSystem {
  public readonly group = new THREE.Group();
  public readonly stations: BlueLineStationInfo[] = [];

  private outboundTrack: TrackPolyline;
  private inboundTrack: TrackPolyline;
  private centerlineTrack: TrackPolyline;
  private trains: ActiveTrain[] = [];

  private wonderTex: THREE.CanvasTexture;
  private bowdoinTex: THREE.CanvasTexture;
  private roundelTex: THREE.CanvasTexture;
  private haloTex: THREE.CanvasTexture;
  private stationGlowMats: THREE.MeshBasicMaterial[] = [];
  private headlightHalos: THREE.MeshBasicMaterial[] = [];

  /**
   * The line climbs onto a bridge over Winthrop Avenue at Beachmont. Distances are measured along the middle of the
   * tracks: level between `from` and `to`, then down at `grade` until the bed is back on the ground.
   */
  private bridge: { track: TrackPolyline; offset: number; from: number; to: number; top: number } | null = null;

  // Player ride state
  private ridingTrainIdx = -1;
  private rideStopRequested = false;
  private rideCamView: BlueLineCamView = 'chase';

  constructor(
    parent: THREE.Group,
    roadGrid: RoadClearanceGrid,
    collider: SpatialColliderGrid,
    chunkMgr: SpatialChunkManager,
    lampGlowMaterial: THREE.MeshBasicMaterial
  ) {
    const tracks = buildCleanDoubleTracks();
    this.centerlineTrack = tracks.centerline;
    this.outboundTrack = tracks.outbound;
    this.inboundTrack = tracks.inbound;

    this.wonderTex = createDestinationLedTexture('WONDERLAND');
    this.bowdoinTex = createDestinationLedTexture('BOWDOIN');
    this.roundelTex = createMbtaRoundelTexture();
    this.haloTex = createRadialGradientTexture(
      'rgba(255, 245, 210, 0.92)',
      'rgba(255, 224, 150, 0.36)',
      'rgba(255, 210, 120, 0)'
    );

    this.initStations();
    this.initBridge();
    this.buildTrackInfrastructure(parent, chunkMgr);
    this.buildStations(parent, roadGrid, collider, chunkMgr, lampGlowMaterial);
    this.buildBridge(parent, roadGrid, collider, chunkMgr);
    this.initFleet();
    void gameStarted.then(() => this.loadOnlineTransitModels(parent, chunkMgr));

    parent.add(this.group);
  }

  private initStations(): void {
    for (const s of STATION_SEEDS) {
      const no = nearestOnTrack(this.outboundTrack, s.x, s.z);
      const ni = nearestOnTrack(this.inboundTrack, s.x, s.z);
      const mx = (no.x + ni.x) * 0.5;
      const mz = (no.z + ni.z) * 0.5;
      // Tangent pointing North (Outbound)
      const { tx, tz } = s.id === 'revere-beach' ? REVERE_BEACH : no;
      const rx = -tz;
      const rz = tx;
      // Center the 4-car consist (half-span = 1.5 * CAR_SPACING ≈ 21.2m) squarely inside the station platform
      const leadOff = 1.5 * CAR_SPACING;
      const outD = Math.max(3 * CAR_SPACING + 5, Math.min(this.outboundTrack.total - 14, no.s + leadOff));
      const inD = Math.max(3 * CAR_SPACING + 5, Math.min(this.inboundTrack.total - 14, ni.s + leadOff));
      this.stations.push({
        id: s.id,
        name: s.name,
        shortName: s.shortName,
        x: mx,
        z: mz,
        tx,
        tz,
        rx,
        rz,
        platformLen: s.platformLen,
        outboundDist: outD,
        inboundDist: inD,
      });
    }
  }

  private initBridge(): void {
    const st = this.stations.find((s) => s.id === 'beachmont');
    if (!st) return;
    const s = nearestOnTrack(this.centerlineTrack, st.x, st.z).s;
    const cum = this.centerlineTrack.cum;
    // Only this stretch is searched when something asks for the height of the tracks
    const a = Math.max(0, cum.findIndex((d) => d > s - 330) - 1);
    const b = cum.findIndex((d) => d > s + 330);
    const pts = this.centerlineTrack.pts.slice(a, b);
    const part = cum.slice(a, b).map((d) => d - cum[a]);
    const over = sampleTrack(this.centerlineTrack, s + HALF_LENGTH + 12);
    this.bridge = {
      track: { pts, cum: part, total: part[part.length - 1] },
      offset: cum[a],
      from: s - HALF_LENGTH - 5,
      to: s + HALF_LENGTH + 32,
      // Room for trucks under the beams
      top: getTerrainHeight(over.x, over.z) + 5.35,
    };
  }

  /** Height of the raised track bed at a distance along the line, never below the ground there. */
  private bedAt(s: number, ground: number): number {
    const b = this.bridge!;
    const u = s < b.from ? b.from - s : s > b.to ? s - b.to : 0;
    const y = b.top - 0.038 * (Math.sqrt(u * u + 400) - 20);
    const d = y - ground;
    // Eases onto the ground instead of meeting it at a corner
    return ground + (d + Math.sqrt(d * d + 0.09)) / 2;
  }

  /** Ground under the tracks: the terrain, or the raised bed on the way to and over the Beachmont bridge. */
  private trackHeight(x: number, z: number): number {
    const ground = getTerrainHeight(x, z);
    const b = this.bridge;
    if (!b || x < 40 || x > 340 || z < 2150 || z > 2800) return ground;
    const near = nearestOnTrack(b.track, x, z);
    if (near.dist > 12 || near.s < 1 || near.s > b.track.total - 1) return ground;
    return this.bedAt(near.s + b.offset, ground);
  }

  private stationFrame(st: BlueLineStationInfo): { x: number; z: number; tx: number; tz: number; y: number } {
    return { x: st.x, z: st.z, tx: st.tx, tz: st.tz, y: this.trackHeight(st.x, st.z) };
  }

  private buildBridge(parent: THREE.Group, roadGrid: RoadClearanceGrid, collider: SpatialColliderGrid, chunkMgr: SpatialChunkManager): void {
    const b = this.bridge;
    if (!b) return;
    const g = new THREE.Group();
    const at = (s: number): { x: number; z: number; tx: number; tz: number } => sampleTrack(b.track, s - b.offset);
    buildRaisedLine(
      g,
      {
        middle: (b.from + b.to - 27) / 2,
        from: b.offset + 2,
        to: b.offset + b.track.total - 2,
        at,
        bed: (s) => {
          const p = at(s);
          return this.bedAt(s, getTerrainHeight(p.x, p.z));
        },
        ground: getTerrainHeight,
      },
      roadGrid,
      collider
    );
    buildWelcomeSign(g, 267.2, getTerrainHeight(267.2, 2464) + 0.13, 2464, 1.4, collider);
    batchStaticGroupByMaterial(g, parent, chunkMgr, { chunkSize: 160, maxDist: 760, shadowDist: 120 });
  }

  /**
   * Builds crushed granite ballast bed, concrete ties, twin gleaming steel rails,
   * galvanized steel overhead catenary portals, and overhead contact/messenger wires — all chunked!
   */
  private buildTrackInfrastructure(parent: THREE.Group, chunkMgr: SpatialChunkManager): void {
    // 1. Ballast bed ribbon (8.4m wide centered on double-track corridor)
    const ballastTex = createBallastTexture();
    const ballastMat = new THREE.MeshStandardMaterial({
      map: ballastTex,
      roughness: 0.94,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const ballastStatic = new THREE.Group();
    const cPts = this.centerlineTrack.pts;
    const bPos: number[] = [];
    const bNorm: number[] = [];
    const bUv: number[] = [];
    const bIdx: number[] = [];
    let vAcc = 0;
    const halfW = 4.3;
    for (let i = 0; i < cPts.length - 1; i++) {
      const a = cPts[i];
      const b = cPts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const nx = (-dz / len) * halfW;
      const nz = (dx / len) * halfW;
      const subN = Math.max(1, Math.ceil(len / 10));
      for (let sub = 0; sub < subN; sub++) {
        const f0 = sub / subN;
        const f1 = (sub + 1) / subN;
        const sx0 = a[0] + dx * f0;
        const sz0 = a[1] + dz * f0;
        const sx1 = a[0] + dx * f1;
        const sz1 = a[1] + dz * f1;
        const v0 = vAcc + (len * f0) / 3.2;
        const v1 = vAcc + (len * f1) / 3.2;
        const base = bPos.length / 3;
        bPos.push(
          sx0 - nx, this.trackHeight(sx0 - nx, sz0 - nz) + 0.055, sz0 - nz,
          sx0 + nx, this.trackHeight(sx0 + nx, sz0 + nz) + 0.055, sz0 + nz,
          sx1 + nx, this.trackHeight(sx1 + nx, sz1 + nz) + 0.055, sz1 + nz,
          sx1 - nx, this.trackHeight(sx1 - nx, sz1 - nz) + 0.055, sz1 - nz
        );
        bNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        bUv.push(0, v0, 2.5, v0, 2.5, v1, 0, v1);
        bIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      vAcc += len / 3.2;
    }
    if (bIdx.length > 0) {
      const bGeom = new THREE.BufferGeometry();
      bGeom.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
      bGeom.setAttribute('normal', new THREE.Float32BufferAttribute(bNorm, 3));
      bGeom.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
      bGeom.setIndex(bIdx);
      const bMesh = new THREE.Mesh(bGeom, ballastMat);
      bMesh.receiveShadow = true;
      ballastStatic.add(bMesh);
    }

    // 2. Twin gleaming steel rails along BOTH tracks (4 ribbons total, standard gauge 1.435m)
    const railMat = snowHold(new THREE.MeshStandardMaterial({
      color: 0xb8c2cc,
      roughness: 0.24,
      metalness: 0.88,
    }), 0);
    const rPos: number[] = [];
    const rNorm: number[] = [];
    const rUv: number[] = [];
    const rIdx: number[] = [];
    const railHalfW = 0.045;
    const addRailRibbon = (tr: TrackPolyline, latOff: number) => {
      for (let i = 0; i < tr.pts.length - 1; i++) {
        const a = tr.pts[i];
        const b = tr.pts[i + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.2) continue;
        const rx = -dz / len;
        const rz = dx / len;
        const subN = Math.max(1, Math.ceil(len / 10));
        for (let sub = 0; sub < subN; sub++) {
          const f0 = sub / subN;
          const f1 = (sub + 1) / subN;
          const ax = a[0] + dx * f0 + rx * latOff;
          const az = a[1] + dz * f0 + rz * latOff;
          const bx = a[0] + dx * f1 + rx * latOff;
          const bz = a[1] + dz * f1 + rz * latOff;
          const yA = this.trackHeight(ax, az) + RAIL_TOP_Y;
          const yB = this.trackHeight(bx, bz) + RAIL_TOP_Y;
          const base = rPos.length / 3;
          rPos.push(
            ax - rx * railHalfW, yA, az - rz * railHalfW,
            ax + rx * railHalfW, yA, az + rz * railHalfW,
            bx + rx * railHalfW, yB, bz + rz * railHalfW,
            bx - rx * railHalfW, yB, bz - rz * railHalfW
          );
          rNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
          rUv.push(0, 0, 1, 0, 1, 1, 0, 1);
          rIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
    };
    for (const tr of [this.outboundTrack, this.inboundTrack]) {
      addRailRibbon(tr, -0.72);
      addRailRibbon(tr, 0.72);
    }
    if (rIdx.length > 0) {
      const rGeom = new THREE.BufferGeometry();
      rGeom.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
      rGeom.setAttribute('normal', new THREE.Float32BufferAttribute(rNorm, 3));
      rGeom.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
      rGeom.setIndex(rIdx);
      ballastStatic.add(new THREE.Mesh(rGeom, railMat));
    }
    batchStaticGroupByMaterial(ballastStatic, parent, chunkMgr, {
      chunkSize: 280,
      maxDist: 560,
      shadowDist: 0,
    });

    // 3. Concrete/Timber Railroad Ties (Sleepers) — instanced & spatially chunked
    const tieSpots: InstancedPlacement[] = [];
    for (const tr of [this.outboundTrack, this.inboundTrack]) {
      for (let d = 0; d < tr.total; d += 1.25) {
        const s = sampleTrack(tr, d);
        tieSpots.push({
          x: s.x,
          y: this.trackHeight(s.x, s.z) + 0.11,
          z: s.z,
          ry: Math.atan2(s.tx, s.tz),
        });
      }
    }
    buildChunkedInstancedMesh(
      new THREE.BoxGeometry(2.38, 0.11, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x4b433c, roughness: 0.92 }),
      tieSpots,
      parent,
      chunkMgr,
      { chunkSize: 260, maxDist: 230, receiveShadow: true }
    );

    // 4. MBTA Overhead Catenary Portal Gantries (iconic Revere Blue Line overhead power!)
    const mastSpots: InstancedPlacement[] = [];
    const boomSpots: InstancedPlacement[] = [];
    const mastMat = new THREE.MeshStandardMaterial({
      color: 0x8e98a4,
      roughness: 0.48,
      metalness: 0.68,
    });
    const portalSpan = 44.0;
    const mastHalfW = 4.45;
    const isNearStation = (x: number, z: number): boolean => {
      for (const st of this.stations) {
        if (Math.hypot(x - st.x, z - st.z) < st.platformLen * 0.56) return true;
      }
      return false;
    };
    for (let d = 22; d < this.centerlineTrack.total - 16; d += portalSpan) {
      const s = sampleTrack(this.centerlineTrack, d);
      if (isNearStation(s.x, s.z) || nearDeck(s.x, s.z, 6)) continue; // stations carry catenary under their canopies!
      const rx = -s.tz;
      const rz = s.tx;
      const ry = Math.atan2(s.tx, s.tz);
      const gy = this.trackHeight(s.x, s.z);
      mastSpots.push({ x: s.x - rx * mastHalfW, y: gy + 3.1, z: s.z - rz * mastHalfW, ry });
      mastSpots.push({ x: s.x + rx * mastHalfW, y: gy + 3.1, z: s.z + rz * mastHalfW, ry });
      boomSpots.push({ x: s.x, y: gy + 6.38, z: s.z, ry });
    }
    buildChunkedInstancedMesh(
      new THREE.BoxGeometry(0.26, 7.4, 0.26),
      mastMat,
      mastSpots,
      parent,
      chunkMgr,
      { chunkSize: 320, maxDist: 440, castShadow: true }
    );
    buildChunkedInstancedMesh(
      new THREE.BoxGeometry(mastHalfW * 2 + 0.4, 0.22, 0.24),
      mastMat,
      boomSpots,
      parent,
      chunkMgr,
      { chunkSize: 320, maxDist: 440 }
    );

    // 5. Overhead Catenary Contact Wire (5.45m) + Sagging Messenger Wire (6.25m -> 5.72m)
    const wireBuckets = new Map<string, number[]>();
    const pushSeg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
      const key = getChunkKey((ax + bx) * 0.5, (az + bz) * 0.5, 320);
      let arr = wireBuckets.get(key);
      if (!arr) {
        arr = [];
        wireBuckets.set(key, arr);
      }
      arr.push(ax, ay, az, bx, by, bz);
    };
    for (const tr of [this.outboundTrack, this.inboundTrack]) {
      const step = 11.0;
      const n = Math.floor(tr.total / step);
      for (let i = 0; i < n; i++) {
        const d0 = i * step;
        const d1 = Math.min(tr.total, (i + 1) * step);
        const p0 = sampleTrack(tr, d0);
        const p1 = sampleTrack(tr, d1);
        const g0 = this.trackHeight(p0.x, p0.z);
        const g1 = this.trackHeight(p1.x, p1.z);
        // Contact wire at +5.45m above track grade
        const [w0, w1] = [g0 + CATENARY_WIRE_Y - wireDip(p0.x, p0.z), g1 + CATENARY_WIRE_Y - wireDip(p1.x, p1.z)];
        pushSeg(p0.x, w0, p0.z, p1.x, w1, p1.z);
        // Parabolic sagging messenger wire between portal spans
        const f0 = (d0 % portalSpan) / portalSpan;
        const f1 = (d1 % portalSpan) / portalSpan;
        const sag0 = Math.sin(f0 * Math.PI) * 0.48;
        const sag1 = Math.sin(f1 * Math.PI) * 0.48;
        // Where the wire comes down, the one that carries it comes down on top of it
        const carry = (y: number, wire: number, dip: number): number => y + (wire + 0.12 - y) * Math.min(1, dip / 1.1);
        const mY0 = carry(g0 + 6.26 - sag0, w0, wireDip(p0.x, p0.z));
        const mY1 = carry(g1 + 6.26 - sag1, w1, wireDip(p1.x, p1.z));
        if (f1 > f0) {
          pushSeg(p0.x, mY0, p0.z, p1.x, mY1, p1.z);
        }
        // Vertical dropper wire connecting messenger to contact wire
        if (i % 2 === 1) {
          pushSeg(p0.x, w0, p0.z, p0.x, mY0, p0.z);
        }
      }
    }
    const wireMat = new THREE.LineBasicMaterial({
      color: 0x1e2530,
      transparent: true,
      opacity: 0.78,
    });
    for (const [key, coords] of wireBuckets.entries()) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
      const lines = new THREE.LineSegments(geom, wireMat);
      lines.frustumCulled = true;
      parent.add(lines);
      const [cx, cz] = getChunkCenter(key, 320);
      chunkMgr.register(lines, cx, cz, 260, 420);
    }
  }

  /**
   * Builds 4 realistic track-aligned MBTA Blue Line stations (Wonderland, Revere Beach,
   * Beachmont, Suffolk Downs) with side platforms clear of both tracks, walkable ramps,
   * tactile yellow safety strips, steel/glass canopies, MBTA 'T' signage & outer colliders.
   */
  private buildStations(
    parent: THREE.Group,
    roadGrid: RoadClearanceGrid,
    collider: SpatialColliderGrid,
    chunkMgr: SpatialChunkManager,
    lampGlowMaterial: THREE.MeshBasicMaterial
  ): void {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc8cdd4, roughness: 0.86 });
    const concreteDarkMat = new THREE.MeshStandardMaterial({ color: 0x6c7580, roughness: 0.9 });
    const tactileYellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.62 });
    const mbtaBlueMat = new THREE.MeshStandardMaterial({ color: 0x003da5, roughness: 0.38, metalness: 0.18 });
    const whiteSteelMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf2, roughness: 0.4, metalness: 0.55 });
    const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x2a3441, roughness: 0.45, metalness: 0.65 });
    const brickMat = new THREE.MeshStandardMaterial({ color: 0x8d3a2f, roughness: 0.84 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x9ad1ea,
      roughness: 0.1,
      metalness: 0.25,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const benchWoodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.72 });

    const staticGroup = new THREE.Group();

    for (const st of this.stations) {
      const stY = this.trackHeight(st.x, st.z);
      if (st.id === 'beachmont') {
        const sign = (map: THREE.Texture): THREE.MeshBasicMaterial => {
          const m = new THREE.MeshBasicMaterial({ map, toneMapped: false });
          this.stationGlowMats.push(m);
          return m;
        };
        buildBeachmontStation(staticGroup, this.stationFrame(st), getTerrainHeight, roadGrid, collider, {
          name: sign(createMbtaStationBanner(st.name)),
          outbound: sign(createPlatformDirSign('OUTBOUND → WONDERLAND', 'BLUE LINE · NEXT TRAIN LIVE')),
          inbound: sign(createPlatformDirSign('INBOUND → BOWDOIN', 'BLUE LINE · NEXT TRAIN LIVE')),
          light: lampGlowMaterial,
        });
        continue;
      }
      if (st.id === 'revere-beach') {
        const sign = (map: THREE.Texture): THREE.MeshBasicMaterial => {
          const m = new THREE.MeshBasicMaterial({ map, toneMapped: false });
          this.stationGlowMats.push(m);
          return m;
        };
        buildRevereBeachStation(staticGroup, roadGrid, collider, {
          name: sign(createMbtaStationBanner(st.name)),
          outbound: sign(createPlatformDirSign('OUTBOUND → WONDERLAND', 'BLUE LINE · NEXT TRAIN LIVE')),
          inbound: sign(createPlatformDirSign('INBOUND → BOWDOIN', 'BLUE LINE · NEXT TRAIN LIVE')),
          roundel: this.roundelTex,
          light: lampGlowMaterial,
        });
        continue;
      }
      const g = new THREE.Group();
      g.position.set(st.x, stY, st.z);
      // Local +Z aligns with Northbound tangent (st.tx, st.tz), local +X aligns with East normal (-st.tz, st.tx)
      // Check: for rotY = atan2(st.tx, st.tz), local +Z -> (sin, cos) = (st.tx, st.tz), local +X -> (cos, -sin) = (st.tz, -st.tx) = WEST!
      // So local +X is WEST (Inbound platform), local -X is EAST (Outbound platform)!
      const rotY = Math.atan2(st.tx, st.tz);
      g.rotation.y = rotY;

      const pLen = st.platformLen;
      const pWid = PLATFORM_OUTER_X - PLATFORM_INNER_X;
      const pMidX = (PLATFORM_INNER_X + PLATFORM_OUTER_X) * 0.5;

      const bannerTex = createMbtaStationBanner(st.name);
      const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, toneMapped: false });
      this.stationGlowMats.push(bannerMat);

      const outDirMat = new THREE.MeshBasicMaterial({
        map: createPlatformDirSign(
          st.id === 'wonderland' ? 'ARRIVALS · TERMINUS' : 'OUTBOUND → WONDERLAND',
          'BLUE LINE · NEXT TRAIN LIVE'
        ),
        toneMapped: false,
      });
      const inDirMat = new THREE.MeshBasicMaterial({
        map: createPlatformDirSign(
          st.id === 'suffolk-downs' ? 'INBOUND → BOWDOIN / BOSTON' : 'INBOUND → BOWDOIN',
          'BLUE LINE · NEXT TRAIN LIVE'
        ),
        toneMapped: false,
      });
      this.stationGlowMats.push(outDirMat, inDirMat);

      // Build BOTH side platforms (side = +1 West/Inbound, side = -1 East/Outbound)
      for (const side of [-1, 1]) {
        const cx = side * pMidX;

        // Main concrete platform slab (extended 1.2m downward so slight corridor grades never gap!)
        const slab = new THREE.Mesh(new THREE.BoxGeometry(pWid, PLATFORM_Y + 1.2, pLen), concreteMat);
        slab.position.set(cx, PLATFORM_Y * 0.5 - 0.6, 0);
        slab.castShadow = true;
        slab.receiveShadow = true;
        g.add(slab);

        // Dark concrete platform apron/edge shadow lip
        const lip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, pLen), concreteDarkMat);
        lip.position.set(side * (PLATFORM_INNER_X + 0.08), PLATFORM_Y - 0.07, 0);
        g.add(lip);

        // Yellow tactile warning strip along trackside edge
        const tactile = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, pLen - 0.4), tactileYellowMat);
        tactile.position.set(side * (PLATFORM_INNER_X + 0.34), PLATFORM_Y + 0.015, 0);
        g.add(tactile);

        // Outer glass windscreen railing along back edge of platform (leaving center entry gap open!)
        for (const zHalf of [-1, 1]) {
          const segLen = pLen * 0.36;
          const segZ = zHalf * (pLen * 0.28);
          const railPost = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.35, segLen), glassMat);
          railPost.position.set(side * (PLATFORM_OUTER_X - 0.12), PLATFORM_Y + 0.72, segZ);
          const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, segLen), darkSteelMat);
          topBar.position.set(side * (PLATFORM_OUTER_X - 0.12), PLATFORM_Y + 1.42, segZ);
          g.add(railPost, topBar);
        }

        // Walkable concrete ramps at BOTH ends of the platform
        for (const endDir of [-1, 1]) {
          const ramp = new THREE.Mesh(new THREE.BoxGeometry(pWid, 0.24, RAMP_LEN + 0.3), concreteMat);
          ramp.position.set(cx, PLATFORM_Y * 0.5 - 0.08, endDir * (pLen * 0.5 + RAMP_LEN * 0.5));
          ramp.rotation.x = endDir * Math.atan2(PLATFORM_Y, RAMP_LEN);
          ramp.receiveShadow = true;
          g.add(ramp);
        }

        // Sweeping MBTA steel & glass canopy over each platform (columns on outer edge, ZERO track obstruction!)
        const canopyLen = pLen * 0.78;
        const canopyRoof = new THREE.Mesh(new THREE.BoxGeometry(pWid + 0.85, 0.22, canopyLen), whiteSteelMat);
        canopyRoof.position.set(cx - side * 0.2, 4.65, 0);
        canopyRoof.castShadow = true;
        const skylight = new THREE.Mesh(new THREE.BoxGeometry(pWid * 0.46, 0.28, canopyLen - 4), glassMat);
        skylight.position.set(cx - side * 0.2, 4.72, 0);
        const blueBand = new THREE.Mesh(new THREE.BoxGeometry(pWid + 0.96, 0.36, canopyLen + 0.14), mbtaBlueMat);
        blueBand.position.set(cx - side * 0.2, 4.44, 0);
        // Under-canopy linear LED strip
        const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, canopyLen - 6), lampGlowMaterial);
        ledStrip.position.set(cx - side * 0.1, 4.3, 0);
        g.add(canopyRoof, skylight, blueBand, ledStrip);

        // Outer structural steel columns (well clear of train envelope)
        for (let z = -canopyLen * 0.44; z <= canopyLen * 0.44 + 0.1; z += 9.5) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.6, 8), darkSteelMat);
          col.position.set(side * (PLATFORM_OUTER_X - 0.55), PLATFORM_Y + 1.8, z);
          col.castShadow = true;
          g.add(col);
        }

        // Hanging MBTA Blue Line station name banners (outward & trackside)
        const outSign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.55), bannerMat);
        outSign.position.set(side * (PLATFORM_OUTER_X + 0.35), 4.05, 0);
        outSign.rotation.y = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        g.add(outSign);

        const inSign = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.2), bannerMat);
        inSign.position.set(side * (PLATFORM_INNER_X + 0.18), 3.92, 0);
        inSign.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
        g.add(inSign);

        // Hanging digital arrival / direction board above platform
        const dirBoard = new THREE.Mesh(
          new THREE.PlaneGeometry(3.2, 0.8),
          side > 0 ? inDirMat : outDirMat
        );
        dirBoard.position.set(cx, 3.62, 10.0);
        const dirBoardBack = dirBoard.clone();
        dirBoardBack.rotation.y = Math.PI;
        dirBoardBack.position.z = 9.96;
        g.add(dirBoard, dirBoardBack);

        // Platform waiting benches
        for (const bz of [-14, 14]) {
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.1, 2.6), benchWoodMat);
          seat.position.set(side * (PLATFORM_OUTER_X - 1.15), PLATFORM_Y + 0.48, bz);
          const legA = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.46, 0.12), darkSteelMat);
          legA.position.set(side * (PLATFORM_OUTER_X - 1.15), PLATFORM_Y + 0.23, bz - 1.0);
          const legB = legA.clone();
          legB.position.z = bz + 1.0;
          g.add(seat, legA, legB);
        }
      }

      // Overhead catenary support portal integrated at both ends of station canopy
      for (const ez of [-pLen * 0.38, pLen * 0.38]) {
        const tieBeam = new THREE.Mesh(
          new THREE.BoxGeometry(PLATFORM_OUTER_X * 2 - 0.8, 0.26, 0.28),
          darkSteelMat
        );
        tieBeam.position.set(0, 6.22, ez);
        g.add(tieBeam);
      }

      // Brick & glass MBTA entrance headhouse outside the West platform (only if clear of roads!)
      const hhLocalX = PLATFORM_OUTER_X + 4.4;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const hhWorldX = st.x + hhLocalX * cosR;
      const hhWorldZ = st.z - hhLocalX * sinR;
      if (roadGrid.minCurbClearance(hhWorldX, hhWorldZ) > 5.0) {
        const hh = new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.2, 14.5), brickMat);
        hh.position.set(hhLocalX, 2.6, 0);
        hh.castShadow = true;
        hh.receiveShadow = true;
        const hhGlass = new THREE.Mesh(new THREE.BoxGeometry(7.36, 3.0, 9.5), glassMat);
        hhGlass.position.set(hhLocalX, 2.4, 0);
        const hhRoof = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.42, 15.6), whiteSteelMat);
        hhRoof.position.set(hhLocalX, 5.4, 0);
        const hhBand = new THREE.Mesh(new THREE.BoxGeometry(8.3, 0.56, 15.7), mbtaBlueMat);
        hhBand.position.set(hhLocalX, 5.05, 0);
        const hhSign = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 1.85), bannerMat);
        hhSign.position.set(hhLocalX + 3.68, 4.15, 0);
        hhSign.rotation.y = Math.PI * 0.5;
        g.add(hh, hhGlass, hhRoof, hhBand, hhSign);

        // Register solid collider ONLY on the headhouse (platforms remain walkable!)
        const hw = 3.8;
        const hd = 7.4;
        const corners: [number, number][] = [
          [hhLocalX - hw, -hd],
          [hhLocalX + hw, -hd],
          [hhLocalX + hw, hd],
          [hhLocalX - hw, hd],
        ].map(([lx, lz]) => [st.x + lx * cosR + lz * sinR, st.z - lx * sinR + lz * cosR]);
        collider.add({
          minX: Math.min(...corners.map((p) => p[0])),
          maxX: Math.max(...corners.map((p) => p[0])),
          minZ: Math.min(...corners.map((p) => p[1])),
          maxZ: Math.max(...corners.map((p) => p[1])),
          pts: corners,
          addr: `${st.name} MBTA Station`,
        });
      }

      staticGroup.add(g);
    }

    batchStaticGroupByMaterial(staticGroup, parent, chunkMgr, {
      chunkSize: 320,
      maxDist: 680,
      shadowDist: 100,
    });
  }

  /**
   * Builds 4 active 4-car articulated Blue Line trains (2 Outbound + 2 Inbound staggered evenly).
   * Starts with clean procedural fallback meshes, then upgrades seamlessly when blue_line_car.glb loads.
   */
  private initFleet(): void {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xd5dde5, roughness: 0.34, metalness: 0.68 });
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x003da5, roughness: 0.38, metalness: 0.22 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x627080, roughness: 0.62, metalness: 0.35 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x162230,
      emissive: 0xffe4a8,
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.45,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b212a, roughness: 0.85, metalness: 0.2 });
    const pantoMetal = new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.35, metalness: 0.8 });
    const headLightMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc, toneMapped: false });
    const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff2828, toneMapped: false });
    const haloMat = new THREE.MeshBasicMaterial({
      map: this.haloTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    this.headlightHalos.push(haloMat);

    const shadowGeom = new THREE.PlaneGeometry(CAR_WIDTH + 0.75, CAR_LEN + 1.0);
    shadowGeom.rotateX(-Math.PI * 0.5);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: createRadialGradientTexture(
        'rgba(6, 9, 14, 0.76)',
        'rgba(6, 9, 14, 0.35)',
        'rgba(6, 9, 14, 0)'
      ),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const doorGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffe8a3,
      transparent: true,
      opacity: 0.82,
      toneMapped: false,
    });
    const roundelMat = new THREE.MeshBasicMaterial({ map: this.roundelTex, transparent: true });
    const gangwayMat = new THREE.MeshStandardMaterial({ color: 0x20262f, roughness: 0.9 });

    const createCarRig = (isNorthEnd: boolean, isSouthEnd: boolean): TrainCarRig => {
      const root = new THREE.Group();
      const fallbackGroup = new THREE.Group();
      const glbSlot = new THREE.Group();
      root.add(fallbackGroup, glbSlot);

      // Soft contact shadow right above ballast
      const ao = new THREE.Mesh(shadowGeom, shadowMat);
      ao.position.y = 0.09;
      root.add(ao);

      // Procedural fallback railcar (shown immediately while GLB streams or in offline file:// mode)
      const body = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH, CAR_HEIGHT - 0.62, CAR_LEN), steelMat);
      body.position.y = RAIL_TOP_Y + 0.62 + (CAR_HEIGHT - 0.62) * 0.5;
      body.castShadow = true;
      fallbackGroup.add(body);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH + 0.04, 0.52, CAR_LEN + 0.02), blueMat);
      stripe.position.y = RAIL_TOP_Y + 1.48;
      fallbackGroup.add(stripe);
      const winBand = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH + 0.03, 0.94, CAR_LEN * 0.88), winMat);
      winBand.position.y = RAIL_TOP_Y + 2.34;
      fallbackGroup.add(winBand);
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH * 0.76, 0.3, CAR_LEN * 0.82), roofMat);
      hvac.position.y = RAIL_TOP_Y + CAR_HEIGHT + 0.1;
      fallbackGroup.add(hvac);
      for (const bz of [-4.2, 4.2]) {
        const bogie = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH * 0.8, 0.62, 2.4), darkMat);
        bogie.position.set(0, RAIL_TOP_Y + 0.31, bz);
        fallbackGroup.add(bogie);
      }

      // Raised authentic MBTA scissor pantograph touching the overhead catenary wire!
      const panto = buildPantograph(pantoMetal, darkMat);
      panto.position.set(0, RAIL_TOP_Y + CAR_HEIGHT - 0.06, 0);
      root.add(panto);
      root.userData.panto = panto;

      // MBTA 'T' roundel decals on both flanks of every car
      for (const sx of [-1, 1]) {
        const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.68), roundelMat);
        badge.position.set(sx * (CAR_WIDTH * 0.5 + 0.035), RAIL_TOP_Y + 1.56, 0);
        badge.rotation.y = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        root.add(badge);
      }

      // Platform-side door-open warm glow bar (lights up when dwelling at a station!)
      const doorGlowLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, CAR_LEN * 0.78), doorGlowMat);
      doorGlowLeft.position.set(-CAR_WIDTH * 0.5 - 0.04, RAIL_TOP_Y + 0.92, 0);
      doorGlowLeft.visible = false;
      const doorGlowRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, CAR_LEN * 0.78), doorGlowMat);
      doorGlowRight.position.set(CAR_WIDTH * 0.5 + 0.04, RAIL_TOP_Y + 0.92, 0);
      doorGlowRight.visible = false;
      root.add(doorGlowLeft, doorGlowRight);

      // Front cab headlights, red tail lights & glowing amber LED destination headsign
      const headlightsFront = new THREE.Group();
      const taillightsFront = new THREE.Group();
      let headsignFrontMat: THREE.MeshBasicMaterial | null = null;

      if (isNorthEnd || isSouthEnd) {
        const endZ = CAR_LEN * 0.5 + 0.05; // local +Z is forward nose of each end car!
        for (const sx of [-0.88, 0.88]) {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.08), headLightMat);
          hl.position.set(sx, RAIL_TOP_Y + 1.25, endZ);
          const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), haloMat);
          halo.position.set(sx, RAIL_TOP_Y + 1.25, endZ + 0.1);
          headlightsFront.add(hl, halo);

          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.08), tailLightMat);
          tl.position.set(sx, RAIL_TOP_Y + 1.25, endZ);
          taillightsFront.add(tl);
        }
        headsignFrontMat = new THREE.MeshBasicMaterial({
          map: this.wonderTex,
          toneMapped: false,
        });
        const hs = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 0.34), headsignFrontMat);
        hs.position.set(0, RAIL_TOP_Y + CAR_HEIGHT - 0.34, endZ + 0.03);
        root.add(headlightsFront, taillightsFront, hs);
      }

      this.group.add(root);
      return {
        root,
        fallbackGroup,
        glbSlot,
        headlightsFront,
        taillightsFront,
        headsignFrontMat,
        doorGlowLeft,
        doorGlowRight,
        isNorthEnd,
        isSouthEnd,
      };
    };

    // Spawn 4 staggered 4-car Blue Line trains (2 Outbound, 2 Inbound)
    // Start Train 0 right near Revere Beach / approaching Wonderland so players immediately see trains!
    const configs: { dir: BlueLineDirection; startDist: number; startStation: number }[] = [
      { dir: 'outbound', startDist: this.stations[3].outboundDist - 22, startStation: 3 }, // arriving at Wonderland!
      { dir: 'outbound', startDist: this.stations[1].outboundDist - 85, startStation: 1 }, // approaching Beachmont!
      { dir: 'inbound', startDist: this.stations[2].inboundDist - 35, startStation: 2 },   // arriving at Revere Beach!
      { dir: 'inbound', startDist: this.stations[1].inboundDist - 120, startStation: 1 },  // heading to Beachmont!
    ];

    configs.forEach((cfg, idx) => {
      const cars: TrainCarRig[] = [
        createCarRig(true, false),
        createCarRig(false, false),
        createCarRig(false, false),
        createCarRig(false, true),
      ];
      const gangways: THREE.Mesh[] = [];
      for (let k = 0; k < 3; k++) {
        const gw = new THREE.Mesh(new THREE.BoxGeometry(CAR_WIDTH * 0.72, CAR_HEIGHT - 0.9, 1.05), gangwayMat);
        this.group.add(gw);
        gangways.push(gw);
      }
      this.trains.push({
        idx,
        cars,
        gangways,
        direction: cfg.dir,
        phase: 'running',
        dist: Math.max(70, Math.min((cfg.dir === 'outbound' ? this.outboundTrack.total : this.inboundTrack.total) - 45, cfg.startDist)),
        speed: 12.0,
        dwellTimer: 0,
        currentStationIdx: cfg.startStation,
        crossoverProgress: 0,
        crossoverStart: [0, 0],
        crossoverEnd: [0, 0],
        crossoverStartT: [0, -1],
        crossoverEndT: [0, 1],
        nextDirection: cfg.dir === 'outbound' ? 'inbound' : 'outbound',
        headsignDest: cfg.dir === 'outbound' ? 'WONDERLAND' : 'BOWDOIN',
      });
    });

    this.syncAllTrainMeshes(99999, 99999);
  }

  /**
   * Asynchronously downloads & attaches our online CC0 3D models:
   * - blue_line_car.glb (Mint.gg CC0 Commuter Electric Train) -> all 16 live train cars!
   * - fare_kiosk.glb (Mint.gg CC0 Ticket Vending Machine) -> CharlieCard kiosks at all 4 stations!
   * - turnstile.glb (Mint.gg CC0 Subway Turnstile) -> fare gates at all 4 stations!
   * - buffer_stop.glb (Mint.gg CC0 Railroad Buffer Stop) -> Wonderland terminus bumpers!
   */
  private loadOnlineTransitModels(parent: THREE.Group, chunkMgr: SpatialChunkManager): void {
    if (isFileProtocol) return;

    // 1. Hero online 3D MBTA Blue Line Railcar GLB
    void loadModel(gltfLoader, './models/transit/blue_line_car.glb').then(
      (gltf) => {
        const raw = gltf.scene;
        raw.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(raw);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        if (size.z < 0.01) return;

        // Normalize to authentic MBTA Blue Line #0700 series proportions, grounded on rail top!
        const sx = CAR_WIDTH / size.x;
        const sy = CAR_HEIGHT / size.y;
        const sz = CAR_LEN / size.z;

        const template = new THREE.Group();
        raw.traverse((obj) => {
          if (!(obj as THREE.Mesh).isMesh) return;
          const m = obj as THREE.Mesh;
          if (!m.geometry) return;
          const g = cloneTransformableGeometry(m.geometry);
          g.applyMatrix4(m.matrixWorld);
          g.translate(-center.x, -box.min.y, -center.z);
          g.scale(sx, sy, sz);
          g.translate(0, RAIL_TOP_Y, 0);
          g.computeVertexNormals();

          const srcMat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
          const tuned = srcMat.clone();
          tuned.roughness = Math.min(tuned.roughness ?? 0.6, 0.36);
          tuned.metalness = Math.max(tuned.metalness ?? 0.1, 0.34);
          tuned.envMapIntensity = 1.25;
          if (tuned.map) {
            tuned.map.colorSpace = THREE.SRGBColorSpace;
            tuned.map.anisotropy = 4;
          }

          const mesh = new THREE.Mesh(g, tuned);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          template.add(mesh);
        });

        for (const tr of this.trains) {
          for (const car of tr.cars) {
            car.glbSlot.clear();
            car.glbSlot.add(template.clone(true));
            car.fallbackGroup.visible = false;
          }
        }
      },
      () => {
        // Keep procedural fallback silently if offline
      }
    );

    // Helper to load a normalized GLB prop and place chunked instances at stations/tracks
    const placeChunkedGlbProp = (
      url: string,
      targetHeight: number,
      placements: InstancedPlacement[],
      maxDist: number
    ) => {
      if (placements.length === 0) return;
      void loadModel(gltfLoader, url).then(
        (gltf) => {
          const raw = gltf.scene;
          raw.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(raw);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          if (size.y < 0.001) return;
          const scale = targetHeight / size.y;

          raw.traverse((obj) => {
            if (!(obj as THREE.Mesh).isMesh) return;
            const m = obj as THREE.Mesh;
            if (!m.geometry) return;
            const g = cloneTransformableGeometry(m.geometry);
            g.applyMatrix4(m.matrixWorld);
            g.translate(-center.x, -box.min.y, -center.z);
            g.scale(scale, scale, scale);
            const mat = ((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial).clone();
            mat.roughness = Math.min(mat.roughness ?? 0.65, 0.45);
            mat.metalness = Math.max(mat.metalness ?? 0.15, 0.3);
            mat.envMapIntensity = 1.15;
            buildChunkedInstancedMesh(g, mat, placements, parent, chunkMgr, {
              chunkSize: 320,
              maxDist,
              castShadow: true,
              receiveShadow: true,
            });
          });
        },
        () => {}
      );
    };

    // 2. Blue MBTA CharlieCard Fare Kiosks + Subway Turnstiles on all 4 station platforms
    const kioskSpots: InstancedPlacement[] = [];
    const turnstileSpots: InstancedPlacement[] = [];
    for (const st of this.stations) {
      const stY = this.trackHeight(st.x, st.z);
      const rotY = Math.atan2(st.tx, st.tz);
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const toW = (lx: number, lz: number): [number, number] => [
        st.x + lx * cosR + lz * sinR,
        st.z - lx * sinR + lz * cosR,
      ];

      if (st.id === 'beachmont') {
        // Fare machines and gates are down in the hall under the tracks
        for (const [lx, lz, face] of [[7.9, 21, -Math.PI * 0.5], [7.9, 18.6, -Math.PI * 0.5], [-7.9, 21, Math.PI * 0.5]]) {
          const [wx, wz] = toW(lx, lz);
          kioskSpots.push({ x: wx, y: getTerrainHeight(wx, wz) + 0.05, z: wz, ry: rotY + face });
        }
        for (const lx of [-3.3, -1.1, 1.1, 3.3]) {
          const [wx, wz] = toW(lx, 16);
          turnstileSpots.push({ x: wx, y: getTerrainHeight(wx, wz) + 0.05, z: wz, ry: rotY + Math.PI * 0.5 });
        }
        continue;
      }
      if (st.id === 'revere-beach') {
        // Up in the lobby over the tracks
        const { machines, gates, y } = revereBeachMachines();
        for (const [lx, lz, face] of machines) {
          const [wx, wz] = toW(lx, lz);
          kioskSpots.push({ x: wx, y, z: wz, ry: rotY + face });
        }
        for (const [lx, lz, face] of gates) {
          const [wx, wz] = toW(lx, lz);
          turnstileSpots.push({ x: wx, y, z: wz, ry: rotY + face });
        }
        continue;
      }

      // 2 CharlieCard kiosks on West (Inbound) platform & 1 on East (Outbound) platform (front screens facing passengers!)
      for (const [lx, lz, faceOff] of [
        [PLATFORM_OUTER_X - 0.85, -3.5, Math.PI * 0.5],
        [PLATFORM_OUTER_X - 0.85, 3.5, Math.PI * 0.5],
        [-(PLATFORM_OUTER_X - 0.85), 0.0, -Math.PI * 0.5],
      ] as [number, number, number][]) {
        const [wx, wz] = toW(lx, lz);
        kioskSpots.push({ x: wx, y: stY + PLATFORM_Y, z: wz, ry: rotY + faceOff });
      }

      // Row of 3 subway turnstiles near the north entry of West platform
      for (const tz of [-2.2, 0, 2.2]) {
        const [wx, wz] = toW(PLATFORM_OUTER_X - 0.25, tz + 18.0);
        turnstileSpots.push({ x: wx, y: stY + PLATFORM_Y, z: wz, ry: rotY });
      }
    }
    placeChunkedGlbProp('./models/transit/fare_kiosk.glb', 1.95, kioskSpots, 240);
    placeChunkedGlbProp('./models/transit/turnstile.glb', 1.08, turnstileSpots, 220);

    // 3. Heavy Steel Railroad Buffer Stops at Wonderland northern terminus ends
    const bufferSpots: InstancedPlacement[] = [];
    const outEnd = sampleTrack(this.outboundTrack, this.outboundTrack.total - 3.5);
    bufferSpots.push({
      x: outEnd.x,
      y: this.trackHeight(outEnd.x, outEnd.z) + 0.08,
      z: outEnd.z,
      ry: Math.atan2(-outEnd.tx, -outEnd.tz),
    });
    const inStart = sampleTrack(this.inboundTrack, 3.5);
    bufferSpots.push({
      x: inStart.x,
      y: this.trackHeight(inStart.x, inStart.z) + 0.08,
      z: inStart.z,
      ry: Math.atan2(inStart.tx, inStart.tz),
    });
    placeChunkedGlbProp('./models/transit/buffer_stop.glb', 1.45, bufferSpots, 300);
  }

  /**
   * Returns walkable surface height if (x, z) is on any Blue Line station platform or ramp,
   * else null so cityBuilder falls back to standard sidewalk/ground height.
   */
  public getWalkSurfaceY(x: number, z: number, currentY?: number): number | null {
    if (this.bridge && currentY !== undefined && x > 40 && x < 340 && z > 2150 && z < 2800) {
      const st = this.stations.find((s) => s.id === 'beachmont')!;
      const floor = beachmontFloor(this.stationFrame(st), getTerrainHeight, x, z, currentY);
      if (floor !== null) return floor;
      // Walking on the raised track bed itself
      const near = nearestOnTrack(this.bridge.track, x, z);
      if (near.dist < 4.9) {
        const bed = this.trackHeight(x, z) + 0.06;
        if (bed - getTerrainHeight(x, z) > 0.12 && currentY > bed - 1.1) return bed;
      }
    }
    const beach = revereBeachFloor(x, z, currentY);
    if (beach !== null) return beach;
    for (const st of this.stations) {
      if (st.id === 'beachmont' || st.id === 'revere-beach') continue;
      const dx = x - st.x;
      const dz = z - st.z;
      const halfL = st.platformLen * 0.5;
      if (Math.abs(dx) > halfL + RAMP_LEN + 10 || Math.abs(dz) > halfL + RAMP_LEN + 10) continue;
      // Local +Z along st.tx, st.tz; local +X = West = (st.tz, -st.tx)
      const lz = dx * st.tx + dz * st.tz;
      const lx = dx * st.tz - dz * st.tx;
      const absX = Math.abs(lx);
      if (absX < PLATFORM_INNER_X - 0.2 || absX > PLATFORM_OUTER_X + 0.35) continue;
      const stY = this.trackHeight(st.x, st.z);
      if (Math.abs(lz) <= halfL) return stY + PLATFORM_Y;
      if (Math.abs(lz) <= halfL + RAMP_LEN) {
        const t = 1 - (Math.abs(lz) - halfL) / RAMP_LEN;
        return stY + 0.08 + t * (PLATFORM_Y - 0.08);
      }
    }
    return null;
  }

  /**
   * Returns true if (x, z) falls inside any Blue Line station footprint (platforms + ramps)
   * or inside the double-track dynamic envelope (used to prune misplaced OSM chain-link fences!).
   */
  public isInsideStationOrTrackEnvelope(x: number, z: number): boolean {
    for (const st of this.stations) {
      const dx = x - st.x;
      const dz = z - st.z;
      const halfL = st.platformLen * 0.5 + RAMP_LEN + 2.5;
      if (Math.abs(dx) > halfL + 14 || Math.abs(dz) > halfL + 14) continue;
      const lz = dx * st.tx + dz * st.tz;
      const lx = dx * st.tz - dz * st.tx;
      if (Math.abs(lz) <= halfL && Math.abs(lx) <= PLATFORM_OUTER_X + 2.2) return true;
    }
    if (inRailCut(x, z, 0.3)) return true;
    // Quick bbox reject before centerline check
    if (x < -120 || x > 380 || z < 560 || z > 3130) return false;
    return isNearTrack(this.centerlineTrack, x, z, 4.55);
  }

  public setTimeOfDay(time: 'day' | 'golden' | 'night'): void {
    const signBright = time === 'night' ? 1.45 : time === 'golden' ? 1.15 : 0.96;
    for (const m of this.stationGlowMats) m.color.setScalar(signBright);
    const haloOp = time === 'night' ? 0.85 : time === 'golden' ? 0.45 : 0.14;
    for (const m of this.headlightHalos) m.opacity = haloOp;
    setStationLamps(time === 'night' ? 1 : time === 'golden' ? 0.35 : 0.1);
  }

  /** Ordered station list for a given direction. */
  private getStopsForDirection(dir: BlueLineDirection): { stIdx: number; dist: number }[] {
    if (dir === 'outbound') {
      // Suffolk Downs (0) -> Beachmont (1) -> Revere Beach (2) -> Wonderland (3)
      return [0, 1, 2, 3].map((i) => ({ stIdx: i, dist: this.stations[i].outboundDist }));
    }
    // Wonderland (3) -> Revere Beach (2) -> Beachmont (1) -> Suffolk Downs (0)
    return [3, 2, 1, 0].map((i) => ({ stIdx: i, dist: this.stations[i].inboundDist }));
  }

  private getStopIndexAfter(dir: BlueLineDirection, currentDist: number): number {
    const stops = this.getStopsForDirection(dir);
    for (let i = 0; i < stops.length; i++) {
      if (stops[i].dist >= currentDist - 1.5) return i;
    }
    return stops.length - 1;
  }

  /**
   * Checks proximity to any Blue Line station and calculates live ETAs + boarding availability.
   */
  public getStationProximity(x: number, z: number, y?: number): BlueLineStationProximity | null {
    let bestSt: BlueLineStationInfo | null = null;
    let bestD = Infinity;
    for (const st of this.stations) {
      const d = Math.hypot(x - st.x, z - st.z);
      if (d < bestD) {
        bestD = d;
        bestSt = st;
      }
    }
    if (!bestSt || bestD > 56) return null;

    const onPlatform = this.getWalkSurfaceY(x, z, y) !== null;
    let boardingTrainIdx = -1;
    let boardingDirection: BlueLineDirection | null = null;
    let nextOutboundSec = 999;
    let nextInboundSec = 999;

    const stIdx = this.stations.indexOf(bestSt);

    for (const tr of this.trains) {
      const stops = this.getStopsForDirection(tr.direction);
      const targetPos = stops.find((s) => s.stIdx === stIdx);
      if (!targetPos) continue;

      // Check if currently dwelling at this station
      if (
        tr.phase === 'dwelling' &&
        Math.abs(tr.dist - targetPos.dist) < 12.0
      ) {
        boardingTrainIdx = tr.idx;
        boardingDirection = tr.direction;
        if (tr.direction === 'outbound') nextOutboundSec = 0;
        else nextInboundSec = 0;
        continue;
      }

      // Estimate ETA in seconds
      const avgSpeed = 14.5;
      let eta = 999;
      if (tr.dist < targetPos.dist) {
        eta = (targetPos.dist - tr.dist) / avgSpeed;
      } else {
        // Wrap around through opposite direction
        const curLen = tr.direction === 'outbound' ? this.outboundTrack.total : this.inboundTrack.total;
        const oppLen = tr.direction === 'outbound' ? this.inboundTrack.total : this.outboundTrack.total;
        eta = (curLen - tr.dist + oppLen + targetPos.dist) / avgSpeed + 22;
      }
      if (tr.direction === 'outbound') nextOutboundSec = Math.min(nextOutboundSec, eta);
      else nextInboundSec = Math.min(nextInboundSec, eta);
    }

    return {
      station: bestSt,
      distM: bestD,
      onPlatform,
      boardingTrainIdx,
      boardingDirection,
      nextOutboundSec: Math.round(nextOutboundSec),
      nextInboundSec: Math.round(nextInboundSec),
    };
  }

  /**
   * Summons the nearest train heading to this station so it glides smoothly into the platform in ~3 seconds!
   */
  public summonTrainToStation(stationId: BlueLineStationInfo['id'], dir?: BlueLineDirection): boolean {
    const stIdx = this.stations.findIndex((s) => s.id === stationId);
    if (stIdx < 0) return false;
    const targetDir: BlueLineDirection =
      dir ?? (stationId === 'wonderland' ? 'inbound' : 'outbound');
    // Pick a non-ridden train on that direction
    const tr = this.trains.find((t) => t.direction === targetDir && t.idx !== this.ridingTrainIdx)
      ?? this.trains.find((t) => t.idx !== this.ridingTrainIdx);
    if (!tr) return false;

    const st = this.stations[stIdx];
    const stopDist = targetDir === 'outbound' ? st.outboundDist : st.inboundDist;
    tr.direction = targetDir;
    tr.phase = 'running';
    tr.dist = Math.max(58, stopDist - 36);
    tr.speed = 11.5;
    tr.dwellTimer = 0;
    tr.headsignDest = targetDir === 'outbound' ? 'WONDERLAND' : 'BOWDOIN';
    tr.currentStationIdx = this.getStopIndexAfter(targetDir, tr.dist);
    return true;
  }

  /**
   * Boards the specified train (or any currently boarding train near x,z).
   */
  public boardTrain(trainIdx: number): boolean {
    const tr = this.trains[trainIdx];
    if (!tr) return false;
    this.ridingTrainIdx = tr.idx;
    this.rideStopRequested = false;
    // If train is at a station, trim remaining dwell so player departs promptly within 3.5s
    if (tr.phase === 'dwelling' && tr.dwellTimer > 3.5) {
      tr.dwellTimer = 3.5;
    }
    return true;
  }

  public cycleRideCamera(): BlueLineCamView {
    const order: BlueLineCamView[] = ['chase', 'cab', 'window'];
    this.rideCamView = order[(order.indexOf(this.rideCamView) + 1) % order.length];
    return this.rideCamView;
  }

  public get isRiding(): boolean {
    return this.ridingTrainIdx >= 0;
  }

  /**
   * Requests exit or immediately steps off onto the platform if the train is stopped at a station.
   * Returns disembark world pose when immediately exiting, or null if "Stop Requested" was toggled.
   */
  public requestOrExitTrain(forceNow = false): {
    exited: boolean;
    stopRequested: boolean;
    pose?: { x: number; y: number; z: number; heading: number; stationName: string };
  } {
    if (this.ridingTrainIdx < 0) return { exited: false, stopRequested: false };
    const tr = this.trains[this.ridingTrainIdx];
    const stops = this.getStopsForDirection(tr.direction);
    const stopInfo = stops[tr.currentStationIdx];
    const st = stopInfo ? this.stations[stopInfo.stIdx] : this.stations[0];

    if (tr.phase === 'dwelling' || forceNow) {
      const pose = this.computePlatformExitPose(st, tr.direction);
      this.ridingTrainIdx = -1;
      this.rideStopRequested = false;
      return { exited: true, stopRequested: false, pose };
    }
    this.rideStopRequested = !this.rideStopRequested;
    return { exited: false, stopRequested: this.rideStopRequested };
  }

  public forceExitSilent(): void {
    this.ridingTrainIdx = -1;
    this.rideStopRequested = false;
  }

  private computePlatformExitPose(
    st: BlueLineStationInfo,
    dir: BlueLineDirection
  ): { x: number; y: number; z: number; heading: number; stationName: string } {
    // Outbound (East track) boards on East platform (+rx); Inbound (West track) boards on West platform (-rx)
    const sideSign = dir === 'outbound' ? 1 : -1;
    const lat = (PLATFORM_INNER_X + PLATFORM_OUTER_X) * 0.5;
    const px = st.x + st.rx * sideSign * lat;
    const pz = st.z + st.rz * sideSign * lat;
    // Face away from the tracks toward the station plaza
    const heading = Math.atan2(st.rx * sideSign, -(st.rz * sideSign));
    return { x: px, y: this.trackHeight(st.x, st.z) + PLATFORM_Y, z: pz, heading, stationName: st.name };
  }

  public getRideState(): BlueLineRideState | null {
    if (this.ridingTrainIdx < 0) return null;
    const tr = this.trains[this.ridingTrainIdx];
    const leadCar = tr.direction === 'outbound' ? tr.cars[0] : tr.cars[tr.cars.length - 1];
    const stops = this.getStopsForDirection(tr.direction);
    const curStop = stops[tr.currentStationIdx] ?? stops[stops.length - 1];
    const st = this.stations[curStop.stIdx];
    const distToStop = Math.max(0, curStop.dist - tr.dist);
    const p = leadCar.root.position;
    // Lead car forward is local +Z -> world direction = (sin(rotY), cos(rotY))
    // Game heading convention: forward = (sin(h), -cos(h)) => h = atan2(dx, -dz)
    const ry = leadCar.root.rotation.y;
    const fwdX = Math.sin(ry);
    const fwdZ = Math.cos(ry);
    const heading = Math.atan2(fwdX, -fwdZ);

    return {
      riding: true,
      trainIdx: tr.idx,
      direction: tr.direction,
      destination: tr.headsignDest,
      speedMps: tr.speed,
      nextStationName: st.name,
      nextStationDistM: Math.round(distToStop),
      atStationName: tr.phase === 'dwelling' ? st.name : null,
      doorsOpen: tr.phase === 'dwelling',
      stopRequested: this.rideStopRequested,
      camView: this.rideCamView,
      x: p.x,
      y: p.y + 1.8,
      z: p.z,
      heading,
    };
  }

  /**
   * Computes smooth rail camera override while riding the Blue Line (Chase / Cab / Window).
   */
  public getRideCameraOverride(): CameraTargetOverride | null {
    if (this.ridingTrainIdx < 0) return null;
    const tr = this.trains[this.ridingTrainIdx];
    const leadCar = tr.direction === 'outbound' ? tr.cars[0] : tr.cars[tr.cars.length - 1];
    const midCar = tr.cars[1];
    const ry = leadCar.root.rotation.y;
    const fx = Math.sin(ry);
    const fz = Math.cos(ry);
    const rx = -fz;
    const rz = fx;
    const lp = leadCar.root.position;
    const mp = midCar.root.position;

    if (this.rideCamView === 'cab') {
      // Operator cab windshield view right down the steel rails & catenary (clear of nose headlights!)
      const lookAheadX = lp.x + fx * 54;
      const lookAheadZ = lp.z + fz * 54;
      return {
        camX: lp.x + fx * (CAR_LEN * 0.56),
        camY: lp.y + RAIL_TOP_Y + 2.65,
        camZ: lp.z + fz * (CAR_LEN * 0.56),
        lookX: lookAheadX,
        lookY: this.trackHeight(lookAheadX, lookAheadZ) + RAIL_TOP_Y + 2.1,
        lookZ: lookAheadZ,
        fov: 64,
      };
    }

    if (this.rideCamView === 'window') {
      // Scenic passenger window view looking toward Revere Beach / Ocean!
      const coastSign = rx >= 0 ? 1 : -1;
      return {
        camX: mp.x + rx * coastSign * 1.55,
        camY: mp.y + RAIL_TOP_Y + 2.35,
        camZ: mp.z + rz * coastSign * 1.55,
        lookX: mp.x + rx * coastSign * 36 + fx * 18,
        lookY: mp.y + RAIL_TOP_Y + 2.2,
        lookZ: mp.z + rz * coastSign * 36 + fz * 18,
        fov: 62,
      };
    }

    // Default: Cinematic Rail Chase Cam gliding outside & slightly above the gleaming Blue Line consist
    return {
      camX: lp.x - fx * 22.5 + rx * 6.8,
      camY: lp.y + 5.8,
      camZ: lp.z - fz * 22.5 + rz * 6.8,
      lookX: lp.x + fx * 12,
      lookY: lp.y + 2.4,
      lookZ: lp.z + fz * 12,
      fov: 58,
    };
  }

  public update(dt: number, focusX: number, focusZ: number): BlueLineUpdateResult {
    let chimeTriggered = false;
    let autoDisembark: BlueLineUpdateResult['autoDisembark'] = null;

    for (const tr of this.trains) {
      const track = tr.direction === 'outbound' ? this.outboundTrack : this.inboundTrack;
      const stops = this.getStopsForDirection(tr.direction);

      if (tr.phase === 'dwelling') {
        tr.speed = 0;
        tr.dwellTimer -= dt;
        if (tr.dwellTimer <= 0) {
          // Chime right before doors close if player is onboard or nearby
          const p = sampleTrack(track, tr.dist);
          if (tr.idx === this.ridingTrainIdx || Math.hypot(p.x - focusX, p.z - focusZ) < 95) {
            chimeTriggered = true;
          }
          // Check if we finished the terminal stop -> enter smooth terminal crossover!
          if (tr.currentStationIdx >= stops.length - 1) {
            tr.phase = 'crossover';
            tr.crossoverProgress = 0;
            tr.nextDirection = tr.direction === 'outbound' ? 'inbound' : 'outbound';
            const nextTrack = tr.nextDirection === 'outbound' ? this.outboundTrack : this.inboundTrack;
            const curS = sampleTrack(track, tr.dist);
            // Keep the current lead car's end aligned to the rear end of the reversed train on nextTrack (zero jump!)
            const nextStops = this.getStopsForDirection(tr.nextDirection);
            const nextFirstStopDist = nextStops[0]?.dist ?? (3 * CAR_SPACING + 6);
            const targetRearDist = Math.max(4, nextFirstStopDist - 3 * CAR_SPACING);
            const nxtRear = sampleTrack(nextTrack, targetRearDist);
            tr.crossoverStart = [curS.x, curS.z];
            tr.crossoverEnd = [nxtRear.x, nxtRear.z];
            tr.crossoverStartT = [curS.tx, curS.tz];
            tr.crossoverEndT = [-nxtRear.tx, -nxtRear.tz];
          } else {
            tr.currentStationIdx++;
            tr.phase = 'running';
          }
        }
      } else if (tr.phase === 'crossover') {
        // Smoothly glide across the 4m lateral terminal switch to the opposite track
        const crossDist = Math.max(
          CROSSOVER_LEN,
          Math.hypot(tr.crossoverEnd[0] - tr.crossoverStart[0], tr.crossoverEnd[1] - tr.crossoverStart[1])
        );
        tr.speed = CROSSOVER_SPEED;
        tr.crossoverProgress += (CROSSOVER_SPEED * dt) / crossDist;
        if (tr.crossoverProgress >= 1.0) {
          tr.direction = tr.nextDirection;
          tr.headsignDest = tr.direction === 'outbound' ? 'WONDERLAND' : 'BOWDOIN';
          const nextStops = this.getStopsForDirection(tr.direction);
          tr.dist = nextStops[0]?.dist ?? (3 * CAR_SPACING + 6);
          // Depart from the terminal platform onto the next station along the return line
          tr.currentStationIdx = Math.min(1, nextStops.length - 1);
          tr.phase = 'running';
          tr.speed = 3.5;
        }
      } else {
        // Running smoothly along real track with realistic braking into upcoming station stop
        const nextStop = stops[tr.currentStationIdx];
        const distRemaining = nextStop ? nextStop.dist - tr.dist : 999;
        // Desired speed from braking envelope v = sqrt(2 * a * d)
        const brakeTargetSpeed =
          distRemaining <= 0.4 ? 0 : Math.sqrt(2 * DECEL_MPS2 * distRemaining);
        const targetSpeed = Math.min(MAX_SPEED_MPS, brakeTargetSpeed);

        if (tr.speed < targetSpeed) {
          tr.speed = Math.min(targetSpeed, tr.speed + ACCEL_MPS2 * dt);
        } else {
          tr.speed = Math.max(targetSpeed, tr.speed - DECEL_MPS2 * 1.15 * dt);
        }
        tr.dist += tr.speed * dt;

        if (nextStop && tr.dist >= nextStop.dist - 0.35) {
          tr.dist = nextStop.dist;
          tr.speed = 0;
          tr.phase = 'dwelling';
          tr.dwellTimer = STATION_DWELL_SEC;
          const p = sampleTrack(track, tr.dist);
          if (tr.idx === this.ridingTrainIdx || Math.hypot(p.x - focusX, p.z - focusZ) < 95) {
            chimeTriggered = true;
          }
          // Auto-disembark player cleanly onto platform if Stop Requested!
          if (tr.idx === this.ridingTrainIdx && this.rideStopRequested) {
            const st = this.stations[nextStop.stIdx];
            autoDisembark = this.computePlatformExitPose(st, tr.direction);
            this.ridingTrainIdx = -1;
            this.rideStopRequested = false;
          }
        }
      }
    }

    const { nearestTrainDistM, trainMoving } = this.syncAllTrainMeshes(focusX, focusZ);
    return { nearestTrainDistM, trainMoving, chimeTriggered, autoDisembark };
  }

  private syncAllTrainMeshes(
    focusX: number,
    focusZ: number
  ): { nearestTrainDistM: number; trainMoving: boolean } {
    let minD2 = 9999 * 9999;
    let trainMoving = false;

    for (const tr of this.trains) {
      const track = tr.direction === 'outbound' ? this.outboundTrack : this.inboundTrack;
      const headTex = tr.headsignDest === 'WONDERLAND' ? this.wonderTex : this.bowdoinTex;
      const isOutbound = tr.direction === 'outbound';
      const doorsOpen = tr.phase === 'dwelling';

      // Determine visibility and audio distance from lead car
      const refSample = sampleTrack(track, tr.dist);
      const d2 = (refSample.x - focusX) ** 2 + (refSample.z - focusZ) ** 2;
      if (d2 < minD2) {
        minD2 = d2;
        trainMoving = tr.speed > 0.6;
      }
      const visible = tr.idx === this.ridingTrainIdx || d2 < 1050 * 1050;

      for (let c = 0; c < tr.cars.length; c++) {
        const car = tr.cars[c];
        car.root.visible = visible;
        if (!visible) continue;

        // Car ordering along travel direction:
        // Outbound: car[0] is lead (north), car[3] is rear (south)
        // Inbound:  car[3] is lead (south), car[0] is rear (north)
        const orderFromLead = isOutbound ? c : tr.cars.length - 1 - c;
        let cx: number;
        let cz: number;
        let tx: number;
        let tz: number;

        if (tr.phase === 'crossover') {
          const u = THREE.MathUtils.clamp(tr.crossoverProgress, 0, 1);
          const s = u * u * (3 - 2 * u); // smoothstep S-curve across switch
          const baseX = THREE.MathUtils.lerp(tr.crossoverStart[0], tr.crossoverEnd[0], s);
          const baseZ = THREE.MathUtils.lerp(tr.crossoverStart[1], tr.crossoverEnd[1], s);
          tx = tr.crossoverStartT[0];
          tz = tr.crossoverStartT[1];
          cx = baseX - tx * (orderFromLead * CAR_SPACING);
          cz = baseZ - tz * (orderFromLead * CAR_SPACING);
        } else {
          const carDist = Math.max(0, Math.min(track.total, tr.dist - orderFromLead * CAR_SPACING));
          const sp = sampleTrack(track, carDist);
          cx = sp.x;
          cz = sp.z;
          tx = sp.tx;
          tz = sp.tz;
        }

        const cy = this.trackHeight(cx, cz);
        car.root.position.set(cx, cy, cz);
        // Folds down with the wire under the parkway bridge
        const roof = CATENARY_WIRE_Y - RAIL_TOP_Y - CAR_HEIGHT;
        (car.root.userData.panto as THREE.Object3D | undefined)?.scale.setY((roof - wireDip(cx, cz)) / roof);
        // GLB +Z is front nose! Point car[0] toward North (Outbound) and car[3] toward South (Inbound)
        // so both ends of the married-pair consist have proper front cabs!
        let rotY = Math.atan2(tx, tz);
        if ((isOutbound && car.isSouthEnd) || (!isOutbound && car.isNorthEnd)) {
          rotY += Math.PI;
        }
        car.root.rotation.order = 'YXZ';
        car.root.rotation.y = rotY;
        const dirX = Math.sin(rotY);
        const dirZ = Math.cos(rotY);
        const hAhead = this.trackHeight(cx + dirX * 6.0, cz + dirZ * 6.0);
        const hBehind = this.trackHeight(cx - dirX * 6.0, cz - dirZ * 6.0);
        car.root.rotation.x = -Math.atan2(hAhead - hBehind, 12.0);

        // Swap headlights / red tail lights & LED destination sign based on travel direction
        if (car.isNorthEnd || car.isSouthEnd) {
          const isLeadingCab = (isOutbound && car.isNorthEnd) || (!isOutbound && car.isSouthEnd);
          car.headlightsFront.visible = isLeadingCab;
          car.taillightsFront.visible = !isLeadingCab;
          if (car.headsignFrontMat && car.headsignFrontMat.map !== headTex) {
            car.headsignFrontMat.map = headTex;
            car.headsignFrontMat.needsUpdate = true;
          }
        }

        // Light up platform-side door glow bar when stopped at a station!
        // With rotY pointing along travel dir, local -X is East when facing North, +X is West!
        // On Outbound (East track): platform is on East side (right of travel = local -X)
        // On Inbound (West track): platform is on West side (right of travel = local -X)
        const flipped = (isOutbound && car.isSouthEnd) || (!isOutbound && car.isNorthEnd);
        car.doorGlowLeft.visible = doorsOpen && !flipped;
        car.doorGlowRight.visible = doorsOpen && flipped;
      }

      // Position inter-car rubber articulated gangways mid-way between adjacent cars
      for (let k = 0; k < tr.gangways.length; k++) {
        const gw = tr.gangways[k];
        gw.visible = visible;
        if (!visible) continue;
        const pA = tr.cars[k].root.position;
        const pB = tr.cars[k + 1].root.position;
        gw.position.set(
          (pA.x + pB.x) * 0.5,
          (pA.y + pB.y) * 0.5 + RAIL_TOP_Y + 1.85,
          (pA.z + pB.z) * 0.5
        );
        gw.rotation.y = Math.atan2(pA.x - pB.x, pA.z - pB.z);
      }
    }

    return { nearestTrainDistM: Math.sqrt(minD2), trainMoving };
  }
}
