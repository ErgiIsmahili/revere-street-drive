import * as THREE from 'three';
import {
  REVERE_CITY,
  SIDEWALK_HEIGHT,
  RoadData,
  getCoastXAtZ,
  getEffectiveRoadWidth,
  getRoadSidewalkSpec,
  getSegmentSidewalkWidths,
  getStreetRecord,
} from '../data/revereCity';
import { isUpperRoad } from '../data/crossings';
import { RiggedHumanActor, HumanVariant } from './humanCharacter';
import { atMapEnd } from './mapEnd';
import { pedestrianLook, useOldPeople } from './people';
import { createRadialGradientTexture } from './textures';

type NpcRole = 'walker' | 'jogger' | 'beach';

interface NpcAgent {
  root: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  body: THREE.Group;
  humanActor?: RiggedHumanActor;
  role: NpcRole;
  road: RoadData | null;
  segIdx: number;
  t: number;
  dir: 1 | -1;
  side: 1 | -1;
  speed: number;
  phase: number;
  x: number;
  z: number;
  // Smoothed world position & sidewalk offset so NPCs NEVER teleport on corners or dodges!
  renderX: number;
  renderY: number;
  renderZ: number;
  offX: number;
  offZ: number;
  heading: number;
  dodgeX: number;
  dodgeZ: number;
  targetDodgeX: number;
  targetDodgeZ: number;
  dodgeTimer: number;
  beachAnchorX: number;
  beachAnchorZ: number;
  beachAngle: number;
  shadowMeshes: THREE.Mesh[];
  lastShadowOn: boolean;
  surfacePollTimer: number;
  targetSurfaceY: number;
  /** Near enough to be shown, whether or not the camera points that way. */
  inRange: boolean;
}

const viewSphere = new THREE.Sphere();

const SKIN_TONES = [0xf2c8a2, 0xe2b086, 0xc98f65, 0x9c6742, 0x6f472d, 0xf7d8bc];
const SHIRT_COLORS = [
  0x1e3a5f, // navy
  0x991b1b, // crimson
  0x2d5a43, // forest green
  0xd97706, // mustard/gold
  0xe2e8f0, // white/heather
  0x334155, // charcoal hoodie
  0x0f766e, // coastal teal
  0x7c2d12, // rust
  0x4c1d95, // plum
  0x2563eb, // royal blue
  0xbe185d, // berry
  0xca8a04, // yellow windbreaker
];
const PANTS_COLORS = [0x1e293b, 0x2b3e58, 0x3f3f46, 0x57534e, 0x172554, 0x6b5b47];
const HAIR_COLORS = [0x1a1412, 0x3b281c, 0x6b4423, 0xb88b4a, 0x8b8e94, 0x7c2d12];
const SHOE_COLORS = [0xf1f5f9, 0x1e293b, 0x991b1b, 0x3b82f6, 0x57534e];

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

interface SidewalkSegment {
  road: RoadData;
  segIdx: number;
  mx: number;
  mz: number;
  len: number;
}

export class NpcSystem {
  public group = new THREE.Group();
  private agents: NpcAgent[] = [];
  private roadList: RoadData[] = [];
  private sidewalkSegments: SidewalkSegment[] = [];
  private recycleTimer = 0;
  private walkSurfaceY: (x: number, z: number, currentY?: number) => number;
  private maxVisibleDist = 125;
  private maxShadowDist = 45;
  private animFrameCount = 0;
  /** People walk around this spot, because somebody has the camera on them there. */
  public keepClear: { x: number; z: number; radius: number } | null = null;

  // Shared smooth organic human geometries (realistic ~1.73m adult proportions, zero blocky boxes!)
  private headGeom = new THREE.SphereGeometry(0.108, 12, 10);
  private neckGeom = new THREE.CylinderGeometry(0.048, 0.056, 0.11, 8);
  private hairDomeGeom = new THREE.SphereGeometry(0.114, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
  private ponytailGeom = new THREE.CapsuleGeometry(0.036, 0.14, 4, 8);
  private capBrimGeom = new THREE.CylinderGeometry(0.11, 0.12, 0.018, 10, 1, false, -Math.PI * 0.4, Math.PI * 0.8);
  private torsoGeom = new THREE.CylinderGeometry(0.165, 0.135, 0.44, 10);
  private shoulderGeom = new THREE.CapsuleGeometry(0.064, 0.25, 5, 8);
  private pelvisGeom = new THREE.CapsuleGeometry(0.088, 0.11, 5, 8);
  private thighGeom = new THREE.CapsuleGeometry(0.066, 0.26, 5, 8);
  private calfGeom = new THREE.CapsuleGeometry(0.050, 0.27, 5, 8);
  private shoeGeom = new THREE.CapsuleGeometry(0.046, 0.11, 4, 8);
  private upperArmGeom = new THREE.CapsuleGeometry(0.046, 0.19, 4, 8);
  private forearmGeom = new THREE.CapsuleGeometry(0.036, 0.19, 4, 8);
  private handGeom = new THREE.SphereGeometry(0.038, 7, 6);
  private packGeom = new THREE.CapsuleGeometry(0.095, 0.22, 4, 8);
  private glassesGeom = new THREE.BoxGeometry(0.16, 0.035, 0.03);
  private shadowGeom = new THREE.PlaneGeometry(0.92, 0.92);

  /** Height of the sidewalk along a street. The parkway's is up on the bridge where it crosses the tracks. */
  private surfaceFor(road: RoadData | null, x: number, z: number): number {
    return this.walkSurfaceY(x, z, road && isUpperRoad(road, x, z) ? 99 : undefined);
  }

  constructor(
    scene: THREE.Scene,
    count = 64,
    getWalkSurfaceY?: (x: number, z: number, currentY?: number) => number
  ) {
    this.walkSurfaceY = getWalkSurfaceY ?? (() => SIDEWALK_HEIGHT);
    this.shadowGeom.rotateX(-Math.PI / 2);
    this.shoulderGeom.rotateZ(Math.PI / 2);
    this.pelvisGeom.rotateZ(Math.PI / 2);
    this.shoeGeom.rotateX(Math.PI / 2);

    // Strictly filter to audited sidewalk-eligible roads (NEVER highways, Route 1/1A/60, ramps, or rotaries!)
    this.roadList = REVERE_CITY.roads.filter((r) => {
      if (r.p.length < 2) return false;
      // Side streets the state lists without sidewalks still have people walking along the edge
      if (!getRoadSidewalkSpec(r).hasSidewalk && !(r.t === 2 && getStreetRecord(r).known)) return false;
      let len = 0;
      for (let i = 0; i < r.p.length - 1; i++) {
        len += Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1]);
      }
      return len >= 26;
    });
    for (const r of this.roadList) {
      for (let si = 0; si < r.p.length - 1; si++) {
        const a = r.p[si];
        const b = r.p[si + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 8) continue;
        this.sidewalkSegments.push({
          road: r,
          segIdx: si,
          mx: (a[0] + b[0]) * 0.5,
          mz: (a[1] + b[1]) * 0.5,
          len,
        });
      }
    }

    const shadowMat = new THREE.MeshBasicMaterial({
      map: createRadialGradientTexture(
        'rgba(6, 9, 15, 0.64)',
        'rgba(6, 9, 15, 0.24)',
        'rgba(6, 9, 15, 0)'
      ),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const skinMats = SKIN_TONES.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 })
    );
    const shirtMats = SHIRT_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.84 })
    );
    const pantsMats = PANTS_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 })
    );
    const hairMats = HAIR_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 })
    );
    const shoeMats = SHOE_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65 })
    );
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.35, metalness: 0.4 });

    for (let i = 0; i < count; i++) {
      const role: NpcRole = i % 7 === 0 ? 'beach' : i % 4 === 0 ? 'jogger' : 'walker';
      const root = new THREE.Group();
      const body = new THREE.Group();
      root.add(body);

      const heightScale = 0.94 + ((i * 37) % 15) * 0.01;
      body.scale.setScalar(heightScale);

      const skinMat = skinMats[i % skinMats.length];
      const shirtMat = shirtMats[(i * 5 + 3) % shirtMats.length];
      const pantsMat = pantsMats[(i * 3 + 1) % pantsMats.length];
      const hairMat = hairMats[(i * 7 + 2) % hairMats.length];
      const shoeMat = shoeMats[(i * 11 + 1) % shoeMats.length];
      const wearsShorts = role === 'beach' || (role === 'jogger' && i % 2 === 0);
      const longSleeve = role === 'walker' && i % 2 === 0;

      const shadow = new THREE.Mesh(this.shadowGeom, shadowMat);
      shadow.position.y = 0.02;
      root.add(shadow);

      // Smooth pelvis / hips
      const pelvis = new THREE.Mesh(this.pelvisGeom, pantsMat);
      pelvis.position.set(0, 0.88, 0);
      pelvis.scale.set(1.0, 0.82, 0.88);
      body.add(pelvis);

      // Sculpted torso + rounded shoulders
      const torso = new THREE.Mesh(this.torsoGeom, shirtMat);
      torso.position.set(0, 1.13, 0);
      torso.scale.set(1.08, 1.0, 0.72);
      torso.castShadow = true;
      const shoulders = new THREE.Mesh(this.shoulderGeom, shirtMat);
      shoulders.position.set(0, 1.32, 0);
      shoulders.scale.set(1.0, 0.92, 0.86);
      body.add(torso, shoulders);

      // Optional backpack on ~25% of walkers
      if (role === 'walker' && i % 4 === 1) {
        const pack = new THREE.Mesh(this.packGeom, darkMat);
        pack.position.set(0, 1.15, 0.14);
        pack.scale.set(1.15, 1.0, 0.65);
        body.add(pack);
      }

      // Neck & proportionally sized oval human head
      const neck = new THREE.Mesh(this.neckGeom, skinMat);
      neck.position.set(0, 1.40, 0);
      const head = new THREE.Mesh(this.headGeom, skinMat);
      head.position.set(0, 1.54, -0.01);
      head.scale.set(0.92, 1.14, 1.0);
      head.castShadow = true;
      body.add(neck, head);

      // Varied hair or coastal baseball cap
      const wearsCap = i % 5 === 0;
      const hair = new THREE.Mesh(this.hairDomeGeom, wearsCap ? shirtMat : hairMat);
      hair.position.set(0, 1.555, -0.005);
      hair.scale.set(0.95, 1.08, 1.03);
      body.add(hair);
      if (wearsCap) {
        const brim = new THREE.Mesh(this.capBrimGeom, shirtMat);
        brim.position.set(0, 1.59, -0.085);
        brim.rotation.y = Math.PI;
        body.add(brim);
      } else if (i % 3 === 1) {
        // Ponytail
        const pony = new THREE.Mesh(this.ponytailGeom, hairMat);
        pony.position.set(0, 1.50, 0.11);
        pony.rotation.x = 0.45;
        body.add(pony);
      }

      // Sunglasses on sunny Revere Beach walkers
      if (role === 'beach' || i % 4 === 2) {
        const shades = new THREE.Mesh(this.glassesGeom, darkMat);
        shades.position.set(0, 1.55, -0.105);
        body.add(shades);
      }

      // Hip-pivoted articulated legs (thigh + calf + sneaker)
      const makeLeg = (xOff: number): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.position.set(xOff, 0.87, 0);

        const thigh = new THREE.Mesh(this.thighGeom, pantsMat);
        thigh.position.set(0, -0.20, 0);
        thigh.castShadow = true;

        const calf = new THREE.Mesh(this.calfGeom, wearsShorts ? skinMat : pantsMat);
        calf.position.set(0, -0.57, 0.01);
        calf.castShadow = true;

        const shoe = new THREE.Mesh(this.shoeGeom, shoeMat);
        shoe.position.set(0, -0.81, -0.035);
        shoe.scale.set(1.0, 0.72, 1.05);

        pivot.add(thigh, calf, shoe);
        return pivot;
      };
      const leftLegPivot = makeLeg(-0.095);
      const rightLegPivot = makeLeg(0.095);
      body.add(leftLegPivot, rightLegPivot);

      // Shoulder-pivoted articulated arms (sleeve + forearm + hand)
      const makeArm = (xOff: number): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.position.set(xOff, 1.32, 0);

        const upper = new THREE.Mesh(this.upperArmGeom, shirtMat);
        upper.position.set(0, -0.14, 0);

        const fore = new THREE.Mesh(this.forearmGeom, longSleeve ? shirtMat : skinMat);
        fore.position.set(0, -0.37, -0.045);
        fore.rotation.x = role === 'jogger' ? 0.85 : 0.25;

        const hand = new THREE.Mesh(this.handGeom, skinMat);
        hand.position.set(0, role === 'jogger' ? -0.42 : -0.50, role === 'jogger' ? -0.16 : -0.08);

        pivot.add(upper, fore, hand);
        return pivot;
      };
      const leftArmPivot = makeArm(-0.215);
      const rightArmPivot = makeArm(0.215);
      body.add(leftArmPivot, rightArmPivot);

      this.group.add(root);

      const shadowMeshes: THREE.Mesh[] = [];
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj.castShadow) {
          shadowMeshes.push(obj as THREE.Mesh);
        }
      });

      this.agents.push({
        root,
        inRange: false,
        leftLegPivot,
        rightLegPivot,
        leftArmPivot,
        rightArmPivot,
        body,
        role,
        road: null,
        segIdx: 0,
        t: 0.5,
        dir: i % 2 === 0 ? 1 : -1,
        side: i % 3 === 0 ? 1 : -1,
        speed:
          role === 'jogger'
            ? 2.85 + (i % 3) * 0.35
            : role === 'beach'
              ? 1.15
              : 1.42 + (i % 4) * 0.2,
        phase: i * 1.13,
        x: 0,
        z: 0,
        renderX: 0,
        renderY: SIDEWALK_HEIGHT,
        renderZ: 0,
        offX: 0,
        offZ: 0,
        heading: 0,
        dodgeX: 0,
        dodgeZ: 0,
        targetDodgeX: 0,
        targetDodgeZ: 0,
        dodgeTimer: 0,
        beachAnchorX: 0,
        beachAnchorZ: 0,
        beachAngle: i * 0.7,
        shadowMeshes,
        lastShadowOn: true,
        surfacePollTimer: (i % 10) * 0.025,
        targetSurfaceY: SIDEWALK_HEIGHT,
      });
    }

    // Every pedestrian, jogger & beachgoer is one of 16 realistic people, each a single draw call
    const oldPeople = useOldPeople();
    const npcOutfits = [
      '#1d4ed8', // Royal Blue
      '#b91c1c', // Crimson
      '#0f766e', // Coastal Teal
      '#d97706', // Sunset Gold
      '#f1f5f9', // Clean White
      '#334155', // Charcoal
      '#15803d', // Emerald
      '#7c3aed', // Violet
      '#be185d', // Berry
      '#0369a1', // Ocean Blue
    ];
    for (let idx = 0; idx < this.agents.length; idx++) {
      const a = this.agents[idx];
      const look = pedestrianLook(idx);
      const variant: HumanVariant = (oldPeople ? idx % 2 === 0 : look.isMale) ? 'male' : 'female';
      const heightM = (variant === 'male' ? 1.74 : 1.65) + ((idx * 17) % 12) * 0.012;
      const actor = new RiggedHumanActor(
        variant,
        heightM,
        { jerseyHex: oldPeople ? npcOutfits[idx % npcOutfits.length] : look.shirt },
        a.body,
        look.id
      );
      a.root.add(actor.container);
      a.humanActor = actor;
    }

    scene.add(this.group);
  }

  public setViewDistanceScale(scale: number): void {
    this.maxVisibleDist = Math.round(125 * Math.max(0.5, Math.min(1.4, scale)));
    this.maxShadowDist = Math.round(45 * Math.max(0.0, Math.min(1.3, scale)));
  }

  private placeNear(agent: NpcAgent, px: number, pz: number, initial = false): void {
    // Recycled NPCs spawn outside visible ring so they walk smoothly into view
    const minDist = initial ? 22 : 122;
    const maxDist = initial ? 165 : 178;

    if (agent.role === 'beach') {
      for (let attempt = 0; attempt < 16; attempt++) {
        const targetZ = pz + (Math.random() - 0.5) * 340;
        const coastX = getCoastXAtZ(targetZ);
        const bx = coastX - 20 - Math.random() * 24;
        const d = Math.hypot(bx - px, targetZ - pz);
        if (d < minDist || d > maxDist + 55 || atMapEnd(bx, targetZ, 2)) continue;
        let tooClose = false;
        for (let j = 0; j < this.agents.length; j++) {
          const o = this.agents[j];
          if (o === agent || (!o.road && o.beachAnchorX === 0 && o.beachAnchorZ === 0)) continue;
          if (Math.hypot(o.renderX - bx, o.renderZ - targetZ) < 16) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        agent.beachAnchorX = bx;
        agent.beachAnchorZ = targetZ;
        agent.x = bx;
        agent.z = targetZ;
        agent.renderX = bx;
        agent.renderZ = targetZ;
        agent.renderY = this.walkSurfaceY(bx, targetZ);
        agent.targetSurfaceY = agent.renderY;
        agent.offX = 0;
        agent.offZ = 0;
        agent.beachAngle = Math.random() * Math.PI * 2;
        agent.heading = agent.beachAngle;
        agent.road = null;
        agent.dodgeX = 0;
        agent.dodgeZ = 0;
        agent.targetDodgeX = 0;
        agent.targetDodgeZ = 0;
        agent.dodgeTimer = 0;
        return;
      }
    }

    // Count active NPCs per angular octant around (px, pz) for unified 360-degree sidewalk distribution
    const octantCounts = [0, 0, 0, 0, 0, 0, 0, 0];
    const getOctant = (x: number, z: number) => {
      const ang = Math.atan2(z - pz, x - px) + Math.PI; // 0..2PI
      return Math.min(7, Math.floor((ang / (Math.PI * 2)) * 8));
    };
    for (let j = 0; j < this.agents.length; j++) {
      const o = this.agents[j];
      if (o === agent || !o.road) continue;
      if (Math.hypot(o.renderX - px, o.renderZ - pz) <= maxDist + 30) {
        octantCounts[getOctant(o.renderX, o.renderZ)]++;
      }
    }

    // Collect candidate sidewalk segments inside the target spatial ring, bucketed by octant
    const buckets: SidewalkSegment[][] = [[], [], [], [], [], [], [], []];
    const minDistSq = minDist * minDist;
    const maxDistSq = maxDist * maxDist;
    for (let i = 0; i < this.sidewalkSegments.length; i++) {
      const seg = this.sidewalkSegments[i];
      const dx = seg.mx - px;
      const dz = seg.mz - pz;
      const dSq = dx * dx + dz * dz;
      if (dSq >= minDistSq && dSq <= maxDistSq) {
        buckets[getOctant(seg.mx, seg.mz)].push(seg);
      }
    }

    // Order octants from least populated -> most populated (with tiny random tie-break)
    const octantOrder = [0, 1, 2, 3, 4, 5, 6, 7].sort(
      (a, b) => octantCounts[a] - octantCounts[b] || Math.random() - 0.5
    );

    const hasSpacing = (x: number, z: number, minSepSq: number): boolean => {
      for (let j = 0; j < this.agents.length; j++) {
        const o = this.agents[j];
        if (o === agent || (!o.road && o.beachAnchorX === 0 && o.beachAnchorZ === 0)) continue;
        const dx = o.renderX - x;
        const dz = o.renderZ - z;
        if (dx * dx + dz * dz < minSepSq) return false;
      }
      return true;
    };

    const isSegmentSideFree = (road: RoadData, segIdx: number, side: 1 | -1): boolean => {
      for (let j = 0; j < this.agents.length; j++) {
        const o = this.agents[j];
        if (o === agent || o.road !== road) continue;
        if (o.segIdx === segIdx && o.side === side) return false;
      }
      return true;
    };

    // Two-pass allocation: strict 16m spacing + unique (road, segIdx, side), then relax to 10m if ring is dense
    const tryPick = (minSep: number, requireUniqueSide: boolean): boolean => {
      const minSepSq = minSep * minSep;
      for (let oi = 0; oi < 8; oi++) {
        const list = buckets[octantOrder[oi]];
        if (list.length === 0) continue;
        const tries = Math.min(list.length, 28);
        const startOffset = Math.floor(Math.random() * list.length);
        for (let k = 0; k < tries; k++) {
          const seg = list[(startOffset + k * 7) % list.length];
          const a = seg.road.p[seg.segIdx];
          const b = seg.road.p[seg.segIdx + 1];
          const dx = b[0] - a[0];
          const dz = b[1] - a[1];
          const len = seg.len || 1;
          const nx = -dz / len;
          const nz = dx / len;
          const { leftW, rightW } = getSegmentSidewalkWidths(seg.road, nx);
          let side: 1 | -1;
          if (leftW <= 0.1 && rightW > 0.1) side = 1;
          else if (rightW <= 0.1 && leftW > 0.1) side = -1;
          else side = Math.random() > 0.5 ? 1 : -1;

          if (requireUniqueSide && !isSegmentSideFree(seg.road, seg.segIdx, side)) continue;

          const t = 0.15 + Math.random() * 0.7;
          const sideW = side === 1 ? rightW : leftW;
          const sidewalkOff = getEffectiveRoadWidth(seg.road) * 0.5 + Math.max(0.55, sideW * 0.5);
          const offX = nx * side * sidewalkOff;
          const offZ = nz * side * sidewalkOff;
          const cx = a[0] + dx * t + offX;
          const cz = a[1] + dz * t + offZ;

          if (atMapEnd(cx, cz, 2) || !hasSpacing(cx, cz, minSepSq)) continue;

          agent.road = seg.road;
          agent.segIdx = seg.segIdx;
          agent.t = t;
          agent.dir = Math.random() > 0.5 ? 1 : -1;
          agent.side = side;
          agent.offX = offX;
          agent.offZ = offZ;
          agent.x = cx;
          agent.z = cz;
          agent.renderX = cx;
          agent.renderZ = cz;
          agent.renderY = this.surfaceFor(agent.road, cx, cz);
          agent.targetSurfaceY = agent.renderY;
          agent.dodgeX = 0;
          agent.dodgeZ = 0;
          agent.targetDodgeX = 0;
          agent.targetDodgeZ = 0;
          agent.dodgeTimer = 0;
          agent.heading = Math.atan2((dx / len) * agent.dir, -(dz / len) * agent.dir);
          return true;
        }
      }
      return false;
    };

    if (tryPick(16, true)) return;
    if (tryPick(10, true)) return;
    if (tryPick(10, false)) return;

    // Last-resort wide fallback across all segments if player is deep in open water/marsh
    let bestSeg: SidewalkSegment | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.sidewalkSegments.length; i += 6) {
      const seg = this.sidewalkSegments[i];
      const d = Math.hypot(seg.mx - px, seg.mz - pz);
      if (d < minDist * 0.7 || atMapEnd(seg.mx, seg.mz, 2)) continue;
      if (d < bestScore && hasSpacing(seg.mx, seg.mz, 100)) {
        bestScore = d;
        bestSeg = seg;
      }
    }
    if (bestSeg) {
      const a = bestSeg.road.p[bestSeg.segIdx];
      const b = bestSeg.road.p[bestSeg.segIdx + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = bestSeg.len || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const { leftW, rightW } = getSegmentSidewalkWidths(bestSeg.road, nx);
      const side: 1 | -1 = rightW >= leftW ? 1 : -1;
      const sideW = side === 1 ? rightW : leftW;
      const sidewalkOff = getEffectiveRoadWidth(bestSeg.road) * 0.5 + Math.max(0.55, sideW * 0.5);
      agent.road = bestSeg.road;
      agent.segIdx = bestSeg.segIdx;
      agent.t = 0.5;
      agent.dir = Math.random() > 0.5 ? 1 : -1;
      agent.side = side;
      agent.offX = nx * side * sidewalkOff;
      agent.offZ = nz * side * sidewalkOff;
      agent.x = a[0] + dx * 0.5 + agent.offX;
      agent.z = a[1] + dz * 0.5 + agent.offZ;
      agent.renderX = agent.x;
      agent.renderZ = agent.z;
      agent.renderY = this.surfaceFor(agent.road, agent.x, agent.z);
      agent.targetSurfaceY = agent.renderY;
      agent.dodgeX = 0;
      agent.dodgeZ = 0;
      agent.targetDodgeX = 0;
      agent.targetDodgeZ = 0;
      agent.dodgeTimer = 0;
      agent.heading = Math.atan2((dx / len) * agent.dir, -(dz / len) * agent.dir);
    }
  }

  public initAround(playerX: number, playerZ: number): void {
    // Clear previous placements first so every agent checks spacing against freshly placed peers
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      a.road = null;
      a.beachAnchorX = 0;
      a.beachAnchorZ = 0;
      a.renderX = 0;
      a.renderZ = 0;
    }
    for (let i = 0; i < this.agents.length; i++) {
      this.placeNear(this.agents[i], playerX, playerZ, true);
    }
  }

  /** Everyone on foot, for the autopilot to look out for. */
  public get people(): readonly { renderX: number; renderZ: number }[] {
    return this.agents;
  }

  public reactToHorn(playerX: number, playerZ: number): void {
    for (const a of this.agents) {
      const dx = a.renderX - playerX;
      const dz = a.renderZ - playerZ;
      const d = Math.hypot(dx, dz);
      if (d > 0.5 && d < 28) {
        a.targetDodgeX = (dx / d) * 2.1;
        a.targetDodgeZ = (dz / d) * 2.1;
        a.dodgeTimer = 1.25;
      }
    }
  }

  public update(dt: number, playerX: number, playerZ: number, view: THREE.Frustum): void {
    this.animFrameCount = (this.animFrameCount + 1) | 0;
    this.recycleTimer += dt;
    const shouldRecycle = this.recycleTimer > 0.85;
    if (shouldRecycle) this.recycleTimer = 0;

    const recycleDist = Math.max(185, this.maxVisibleDist + 60);
    for (let idx = 0; idx < this.agents.length; idx++) {
      const a = this.agents[idx];
      const distPlayer = Math.hypot(a.renderX - playerX, a.renderZ - playerZ);
      if (shouldRecycle && (distPlayer > recycleDist || (!a.road && a.role !== 'beach'))) {
        this.placeNear(a, playerX, playerZ, false);
        continue;
      }

      a.inRange = distPlayer < this.maxVisibleDist;
      // People outside the picture keep walking, but are neither drawn nor animated. The generous size leaves
      // room for their shadows and for quick turns of the camera.
      viewSphere.center.set(a.renderX, a.renderY + 0.9, a.renderZ);
      viewSphere.radius = 6 + distPlayer * 0.05;
      a.root.visible = a.inRange && view.intersectsSphere(viewSphere);
      if (!a.inRange) continue;

      const shouldCast = this.maxShadowDist > 1 && distPlayer < this.maxShadowDist;
      if (shouldCast !== a.lastShadowOn) {
        a.lastShadowOn = shouldCast;
        for (let s = 0; s < a.shadowMeshes.length; s++) {
          a.shadowMeshes[s].castShadow = shouldCast;
        }
      }

      let targetHeading = a.heading;

      if (a.road && a.road.p.length >= 2) {
        const pts = a.road.p;
        if (a.segIdx >= pts.length - 1) a.segIdx = pts.length - 2;
        if (a.segIdx < 0) a.segIdx = 0;

        const p0 = pts[a.segIdx];
        const p1 = pts[a.segIdx + 1];
        const dx = p1[0] - p0[0];
        const dz = p1[1] - p0[1];
        const segLen = Math.hypot(dx, dz);

        if (segLen < 0.4) {
          if (a.dir === 1 && a.segIdx < pts.length - 2) {
            a.segIdx++;
            a.t = 0;
          } else if (a.dir === -1 && a.segIdx > 0) {
            a.segIdx--;
            a.t = 1;
          } else {
            a.dir = a.dir === 1 ? -1 : 1;
          }
          continue;
        }

        const walkSpeed = a.dodgeTimer > 0 ? a.speed * 1.45 : a.speed;
        a.t += ((walkSpeed * dt) / segLen) * a.dir;

        if (a.t >= 1) {
          if (a.segIdx < pts.length - 2) {
            a.segIdx++;
            a.t = 0;
          } else {
            a.dir = -1;
            a.t = 1;
          }
        } else if (a.t <= 0) {
          if (a.segIdx > 0) {
            a.segIdx--;
            a.t = 1;
          } else {
            a.dir = 1;
            a.t = 0;
          }
        }

        const na = pts[a.segIdx];
        const nb = pts[a.segIdx + 1];
        const ndx = nb[0] - na[0];
        const ndz = nb[1] - na[1];
        const nlen = Math.hypot(ndx, ndz) || 1;
        const ux = (ndx / nlen) * a.dir;
        const uz = (ndz / nlen) * a.dir;
        const nnx = -ndz / nlen;
        const nnz = ndx / nlen;

        // Smoothly interpolate exact sidewalk centerline offset (adapts to wide promenades, narrow lanes & outer-only arterials)
        const { leftW, rightW } = getSegmentSidewalkWidths(a.road, nnx);
        if (a.side === -1 && leftW <= 0.1 && rightW > 0.1) a.side = 1;
        else if (a.side === 1 && rightW <= 0.1 && leftW > 0.1) a.side = -1;
        const sideW = a.side === 1 ? rightW : leftW;
        const sidewalkOff = getEffectiveRoadWidth(a.road) * 0.5 + Math.max(0.55, sideW * 0.5);
        const desiredOffX = nnx * a.side * sidewalkOff;
        const desiredOffZ = nnz * a.side * sidewalkOff;
        const offLerp = Math.min(1, dt * 4.5);
        a.offX += (desiredOffX - a.offX) * offLerp;
        a.offZ += (desiredOffZ - a.offZ) * offLerp;

        a.x = na[0] + ndx * a.t + a.offX;
        a.z = na[1] + ndz * a.t + a.offZ;
        targetHeading = Math.atan2(ux, -uz);
        // Back again at the edge of the map
        if (atMapEnd(a.x, a.z, 1.2) && !atMapEnd(a.x - ux, a.z - uz, 1.2)) a.dir = a.dir === 1 ? -1 : 1;
      } else {
        a.beachAngle += Math.sin(a.phase * 0.25) * dt * 0.45;
        const ux = Math.sin(a.beachAngle);
        const uz = -Math.cos(a.beachAngle);
        a.x += ux * a.speed * dt;
        a.z += uz * a.speed * dt;
        const coastX = getCoastXAtZ(a.z);
        if (a.x > coastX - 10) a.beachAngle = -Math.PI * 0.5;
        if (a.x < coastX - 52) a.beachAngle = Math.PI * 0.5;
        if (atMapEnd(a.x, a.z, 1.2)) a.beachAngle = a.z > 0 ? 0 : Math.PI;
        targetHeading = Math.atan2(ux, -uz);
      }

      // Smoothly step aside if player car approaches — NEVER snap instantly
      if (distPlayer < 9.5 && distPlayer > 0.1) {
        const awayX = (a.renderX - playerX) / distPlayer;
        const awayZ = (a.renderZ - playerZ) / distPlayer;
        a.targetDodgeX = awayX * 2.0;
        a.targetDodgeZ = awayZ * 2.0;
        a.dodgeTimer = Math.max(a.dodgeTimer, 0.9);
      }
      if (a.dodgeTimer > 0) {
        a.dodgeTimer = Math.max(0, a.dodgeTimer - dt);
      } else {
        a.targetDodgeX = 0;
        a.targetDodgeZ = 0;
      }
      // Lightweight personal-space separation (2.2m) so pedestrians pass naturally without clumping
      for (let j = 0; j < this.agents.length; j++) {
        if (j === idx) continue;
        const other = this.agents[j];
        if (!other.inRange) continue;
        const sdx = a.renderX - other.renderX;
        const sdz = a.renderZ - other.renderZ;
        const sdSq = sdx * sdx + sdz * sdz;
        if (sdSq > 0.002 && sdSq < 4.84) {
          const sd = Math.sqrt(sdSq);
          const push = ((2.2 - sd) / 2.2) * 0.85;
          a.targetDodgeX = Math.max(-0.85, Math.min(0.85, a.targetDodgeX + (sdx / sd) * push));
          a.targetDodgeZ = Math.max(-0.85, Math.min(0.85, a.targetDodgeZ + (sdz / sd) * push));
        }
      }
      const spot = this.keepClear;
      const fromSpot = spot ? Math.hypot(a.x - spot.x, a.z - spot.z) : Infinity;
      if (spot && fromSpot < spot.radius) {
        const out = (spot.radius - fromSpot) / Math.max(0.1, fromSpot);
        a.targetDodgeX = (a.x - spot.x) * out;
        a.targetDodgeZ = (a.z - spot.z) * out;
      }
      const dodgeLerp = Math.min(1, dt * 3.8);
      a.dodgeX += (a.targetDodgeX - a.dodgeX) * dodgeLerp;
      a.dodgeZ += (a.targetDodgeZ - a.dodgeZ) * dodgeLerp;

      // Smooth final render coordinates (clamped step speed guarantees zero visual teleports)
      // No stepping aside over the railing of the parkway bridge
      const room = a.road && isUpperRoad(a.road, a.x, a.z) ? 0.35 : 1;
      const goalX = a.x + a.dodgeX * room;
      const goalZ = a.z + a.dodgeZ * room;
      const moveX = goalX - a.renderX;
      const moveZ = goalZ - a.renderZ;
      const moveD = Math.hypot(moveX, moveZ);
      const maxStep = (a.speed * 2.4 + 2.5) * dt;
      if (moveD > maxStep && moveD < 40) {
        a.renderX += (moveX / moveD) * maxStep;
        a.renderZ += (moveZ / moveD) * maxStep;
      } else {
        a.renderX = goalX;
        a.renderZ = goalZ;
      }

      // Smooth heading turn
      a.heading += shortestAngleDiff(a.heading, targetHeading) * Math.min(1, dt * 6.5);

      if (!a.root.visible) {
        // Nobody sees them move their legs
      } else if (a.humanActor && a.humanActor.ready) {
        const distSq = distPlayer * distPlayer;
        const stepEvery = distSq < 45 * 45 ? 1 : distSq < 85 * 85 ? 2 : 3;
        if ((this.animFrameCount + idx) % stepEvery === 0) {
          const animClip = a.role === 'jogger' ? 'jog' : 'walk';
          const animRate = (a.role === 'jogger' ? 1.08 : 0.95) * (a.dodgeTimer > 0 ? 1.25 : 1.0);
          a.humanActor.update({ dt: dt * stepEvery, anim: animClip, animSpeed: animRate });
        }
      } else {
        const strideFreq = a.role === 'jogger' ? 10.5 : 6.8;
        a.phase += dt * strideFreq * (a.dodgeTimer > 0 ? 1.3 : 1.0);
        const swingAmp = a.role === 'jogger' ? 0.68 : 0.42;
        const swing = Math.sin(a.phase) * swingAmp;
        a.leftLegPivot.rotation.x = swing;
        a.rightLegPivot.rotation.x = -swing;
        a.leftArmPivot.rotation.x = -swing * 0.78;
        a.rightArmPivot.rotation.x = swing * 0.78;
        a.body.position.y = Math.abs(Math.cos(a.phase)) * (a.role === 'jogger' ? 0.095 : 0.038);
      }

      // Stand flush on raised 0.24m sidewalks, stepping smoothly down to 0.10m crosswalk asphalt or 0.05m beach sand!
      a.surfacePollTimer -= dt;
      if (a.surfacePollTimer <= 0) {
        a.surfacePollTimer = 0.22;
        a.targetSurfaceY = this.surfaceFor(a.road, a.renderX, a.renderZ);
      }
      a.renderY += (a.targetSurfaceY - a.renderY) * Math.min(1, dt * 9.0);
      a.root.position.set(a.renderX, a.renderY, a.renderZ);
      a.root.rotation.y = -a.heading;
    }
  }
}
