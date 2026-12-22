import * as THREE from 'three';
import {
  REVERE_CITY,
  SIDEWALK_HEIGHT,
  RoadData,
  getCoastXAtZ,
  getEffectiveRoadWidth,
  getRoadSidewalkSpec,
  getSegmentSidewalkWidths,
} from '../data/revereCity';
import { assetManager } from './assetManager';

type NpcRole = 'walker' | 'jogger' | 'beach';

interface NpcAgent {
  root: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  body: THREE.Group;
  glbMixer?: THREE.AnimationMixer;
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
}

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

export class NpcSystem {
  public group = new THREE.Group();
  private agents: NpcAgent[] = [];
  private roadList: RoadData[] = [];
  private recycleTimer = 0;
  private getWalkSurfaceY: (x: number, z: number) => number;
  private maxVisibleDist = 125;
  private maxShadowDist = 45;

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
  private shadowGeom = new THREE.CircleGeometry(0.38, 12);

  constructor(
    scene: THREE.Scene,
    count = 64,
    getWalkSurfaceY?: (x: number, z: number) => number
  ) {
    this.getWalkSurfaceY = getWalkSurfaceY ?? (() => SIDEWALK_HEIGHT);
    this.shadowGeom.rotateX(-Math.PI / 2);
    this.shoulderGeom.rotateZ(Math.PI / 2);
    this.pelvisGeom.rotateZ(Math.PI / 2);
    this.shoeGeom.rotateX(Math.PI / 2);

    // Strictly filter to audited sidewalk-eligible roads (NEVER highways, Route 1/1A/60, ramps, or rotaries!)
    this.roadList = REVERE_CITY.roads.filter((r) => {
      if (r.p.length < 2) return false;
      if (!getRoadSidewalkSpec(r).hasSidewalk) return false;
      let len = 0;
      for (let i = 0; i < r.p.length - 1; i++) {
        len += Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1]);
      }
      return len >= 26;
    });

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x05080d,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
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

    // Upgrade 2 in 3 walking/jogging pedestrians to rigged skeletal GLB (1 draw call vs 18 procedural meshes!)
    void assetManager.loadGLB('pedestrian', './models/pedestrian.glb').then((asset) => {
      if (!asset) return;
      const glbTints = [0x9eb8d6, 0xd8b49c, 0xa8c4b0, 0xc8b29a, 0x9ca3af, 0xb8a4c4, 0xd4a5a5, 0x8fb8c9];
      for (let idx = 0; idx < this.agents.length; idx++) {
        const a = this.agents[idx];
        if (a.role === 'beach' || idx % 3 === 2) continue;
        const skinned = assetManager.cloneSkinned(asset);
        const hScale = 1.02 + ((idx * 19) % 11) * 0.01;
        skinned.scale.setScalar(hScale);
        skinned.rotation.y = Math.PI; // CesiumMan walks +Z -> align with -Z heading
        const tint = glbTints[idx % glbTints.length];
        const shadows: THREE.Mesh[] = [];
        skinned.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            const m = o as THREE.Mesh;
            m.castShadow = a.lastShadowOn;
            m.receiveShadow = true;
            if ((m.material as THREE.MeshStandardMaterial)?.isMeshStandardMaterial) {
              const mat = (m.material as THREE.MeshStandardMaterial).clone();
              mat.color.setHex(tint);
              mat.roughness = 0.82;
              mat.metalness = 0.04;
              m.material = mat;
            }
            shadows.push(m);
          }
        });
        a.body.visible = false;
        a.shadowMeshes = shadows;
        a.root.add(skinned);
        if (asset.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(skinned);
          const action = mixer.clipAction(asset.animations[0]);
          action.time = (idx * 0.37) % Math.max(0.5, asset.animations[0].duration);
          action.play();
          a.glbMixer = mixer;
        }
      }
    });

    scene.add(this.group);
  }

  public setViewDistanceScale(scale: number): void {
    this.maxVisibleDist = Math.round(125 * Math.max(0.5, Math.min(1.4, scale)));
    this.maxShadowDist = Math.round(45 * Math.max(0.0, Math.min(1.3, scale)));
  }

  private placeNear(agent: NpcAgent, px: number, pz: number, initial = false): void {
    // Recycled NPCs spawn outside visible ring so they walk smoothly into view
    const minDist = initial ? 20 : 120;
    const maxDist = initial ? 165 : 175;

    if (agent.role === 'beach') {
      const targetZ = pz + (Math.random() - 0.5) * 360;
      const coastX = getCoastXAtZ(targetZ);
      const bx = coastX - 24 - Math.random() * 20;
      const d = Math.hypot(bx - px, targetZ - pz);
      if (d >= minDist && d <= maxDist + 60) {
        agent.beachAnchorX = bx;
        agent.beachAnchorZ = targetZ;
        agent.x = bx;
        agent.z = targetZ;
        agent.renderX = bx;
        agent.renderY = 0.05;
        agent.renderZ = targetZ;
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

    let bestRoad: RoadData | null = null;
    let bestSeg = 0;
    for (let k = 0; k < 60; k++) {
      const road = this.roadList[Math.floor(Math.random() * this.roadList.length)];
      if (!road || road.p.length < 2) continue;
      const seg = Math.floor(Math.random() * (road.p.length - 1));
      const a = road.p[seg];
      const b = road.p[seg + 1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 3) continue;
      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[1] + b[1]) * 0.5;
      const d = Math.hypot(mx - px, mz - pz);
      if (d >= minDist && d <= maxDist) {
        bestRoad = road;
        bestSeg = seg;
        break;
      }
    }

    if (!bestRoad) {
      let closestD = Infinity;
      for (let i = 0; i < this.roadList.length; i += 4) {
        const road = this.roadList[i];
        const p0 = road.p[0];
        const d = Math.hypot(p0[0] - px, p0[1] - pz);
        if (d >= minDist * 0.7 && d < closestD) {
          closestD = d;
          bestRoad = road;
          bestSeg = 0;
        }
      }
    }

    if (bestRoad) {
      agent.road = bestRoad;
      agent.segIdx = bestSeg;
      agent.t = Math.random();
      agent.dir = Math.random() > 0.5 ? 1 : -1;
      agent.dodgeX = 0;
      agent.dodgeZ = 0;
      agent.targetDodgeX = 0;
      agent.targetDodgeZ = 0;
      agent.dodgeTimer = 0;

      const a = bestRoad.p[bestSeg];
      const b = bestRoad.p[bestSeg + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const { leftW, rightW } = getSegmentSidewalkWidths(bestRoad, nx);
      if (leftW <= 0.1 && rightW > 0.1) {
        agent.side = 1;
      } else if (rightW <= 0.1 && leftW > 0.1) {
        agent.side = -1;
      } else {
        agent.side = Math.random() > 0.5 ? 1 : -1;
      }
      const sideW = agent.side === 1 ? rightW : leftW;
      const sidewalkOff = getEffectiveRoadWidth(bestRoad) * 0.5 + Math.max(0.55, sideW * 0.5);
      agent.offX = nx * agent.side * sidewalkOff;
      agent.offZ = nz * agent.side * sidewalkOff;
      agent.x = a[0] + dx * agent.t + agent.offX;
      agent.z = a[1] + dz * agent.t + agent.offZ;
      agent.renderX = agent.x;
      agent.renderZ = agent.z;
      agent.renderY = this.getWalkSurfaceY(agent.renderX, agent.renderZ);
      agent.heading = Math.atan2((dx / len) * agent.dir, -(dz / len) * agent.dir);
    }
  }

  public initAround(playerX: number, playerZ: number): void {
    for (const a of this.agents) {
      this.placeNear(a, playerX, playerZ, true);
    }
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

  public update(dt: number, playerX: number, playerZ: number): void {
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

      const visible = distPlayer < this.maxVisibleDist;
      a.root.visible = visible;
      if (!visible) continue;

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
      } else {
        a.beachAngle += Math.sin(a.phase * 0.25) * dt * 0.45;
        const ux = Math.sin(a.beachAngle);
        const uz = -Math.cos(a.beachAngle);
        a.x += ux * a.speed * dt;
        a.z += uz * a.speed * dt;
        const coastX = getCoastXAtZ(a.z);
        if (a.x > coastX - 10) a.beachAngle = -Math.PI * 0.5;
        if (a.x < coastX - 52) a.beachAngle = Math.PI * 0.5;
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
      const dodgeLerp = Math.min(1, dt * 3.8);
      a.dodgeX += (a.targetDodgeX - a.dodgeX) * dodgeLerp;
      a.dodgeZ += (a.targetDodgeZ - a.dodgeZ) * dodgeLerp;

      // Smooth final render coordinates (clamped step speed guarantees zero visual teleports)
      const goalX = a.x + a.dodgeX;
      const goalZ = a.z + a.dodgeZ;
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

      if (a.glbMixer) {
        const animRate = (a.role === 'jogger' ? 1.55 : 1.0) * (a.dodgeTimer > 0 ? 1.25 : 1.0);
        a.glbMixer.update(dt * animRate);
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
        a.surfacePollTimer = 0.25;
        a.targetSurfaceY = a.road ? this.getWalkSurfaceY(a.renderX, a.renderZ) : 0.05;
      }
      a.renderY += (a.targetSurfaceY - a.renderY) * Math.min(1, dt * 9.0);
      a.root.position.set(a.renderX, a.renderY, a.renderZ);
      a.root.rotation.y = -a.heading;
    }
  }
}
