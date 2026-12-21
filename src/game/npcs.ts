import * as THREE from 'three';
import { REVERE_CITY, RoadData, getCoastXAtZ } from '../data/revereCity';

type NpcRole = 'walker' | 'jogger' | 'beach';

interface NpcAgent {
  root: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  body: THREE.Group;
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

  private headGeom = new THREE.SphereGeometry(0.16, 8, 7);
  private capGeom = new THREE.CylinderGeometry(0.165, 0.17, 0.08, 8);
  private torsoGeom = new THREE.BoxGeometry(0.42, 0.56, 0.24);
  private limbGeom = new THREE.BoxGeometry(0.13, 0.68, 0.14);
  private armGeom = new THREE.BoxGeometry(0.11, 0.54, 0.12);
  private shadowGeom = new THREE.CircleGeometry(0.36, 10);

  constructor(scene: THREE.Scene, count = 68) {
    this.shadowGeom.rotateX(-Math.PI / 2);
    // Only roads with meaningful length & valid segments (avoids zero-length segment jumps)
    this.roadList = REVERE_CITY.roads.filter((r) => {
      if (r.p.length < 2) return false;
      if (r.t === 0 && r.w >= 13 && !r.n.toLowerCase().includes('beach')) return false;
      let len = 0;
      for (let i = 0; i < r.p.length - 1; i++) {
        len += Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1]);
      }
      return len >= 24;
    });

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x05080d,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const skinMats = SKIN_TONES.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 })
    );
    const shirtMats = SHIRT_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 })
    );
    const pantsMats = PANTS_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 })
    );
    const hairMats = HAIR_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 })
    );

    for (let i = 0; i < count; i++) {
      const role: NpcRole = i % 7 === 0 ? 'beach' : i % 4 === 0 ? 'jogger' : 'walker';
      const root = new THREE.Group();
      const body = new THREE.Group();
      root.add(body);

      const scale = 0.92 + ((i * 37) % 17) * 0.011;
      body.scale.setScalar(scale);

      const skinMat = skinMats[i % skinMats.length];
      const shirtMat = shirtMats[(i * 5 + 3) % shirtMats.length];
      const pantsMat = pantsMats[(i * 3 + 1) % pantsMats.length];
      const hairMat = hairMats[(i * 7 + 2) % hairMats.length];

      const shadow = new THREE.Mesh(this.shadowGeom, shadowMat);
      shadow.position.y = 0.08;
      root.add(shadow);

      const leftLeg = new THREE.Mesh(this.limbGeom, pantsMat);
      leftLeg.position.set(-0.11, 0.36, 0);
      leftLeg.castShadow = true;
      const rightLeg = new THREE.Mesh(this.limbGeom, pantsMat);
      rightLeg.position.set(0.11, 0.36, 0);
      rightLeg.castShadow = true;

      const torso = new THREE.Mesh(this.torsoGeom, shirtMat);
      torso.position.set(0, 0.96, 0);
      torso.castShadow = true;

      const leftArm = new THREE.Mesh(this.armGeom, shirtMat);
      leftArm.position.set(-0.28, 0.94, 0);
      const rightArm = new THREE.Mesh(this.armGeom, shirtMat);
      rightArm.position.set(0.28, 0.94, 0);

      const head = new THREE.Mesh(this.headGeom, skinMat);
      head.position.set(0, 1.42, 0);
      head.castShadow = true;

      const hair = new THREE.Mesh(this.capGeom, i % 5 === 0 ? shirtMat : hairMat);
      hair.position.set(0, 1.51, 0);

      body.add(leftLeg, rightLeg, torso, leftArm, rightArm, head, hair);
      this.group.add(root);

      this.agents.push({
        root,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        body,
        role,
        road: null,
        segIdx: 0,
        t: 0.5,
        dir: i % 2 === 0 ? 1 : -1,
        side: i % 3 === 0 ? 1 : -1,
        speed: role === 'jogger' ? 2.9 + (i % 3) * 0.35 : role === 'beach' ? 1.15 : 1.45 + (i % 4) * 0.22,
        phase: i * 1.13,
        x: 0,
        z: 0,
        renderX: 0,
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
      });
    }

    scene.add(this.group);
  }

  private placeNear(agent: NpcAgent, px: number, pz: number, initial = false): void {
    // Recycled NPCs spawn far out (175-275m away) so they never visibly pop in right ahead of the car!
    const minDist = initial ? 22 : 175;
    const maxDist = initial ? 235 : 285;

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
      agent.side = Math.random() > 0.5 ? 1 : -1;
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
      const sidewalkOff = bestRoad.w * 0.5 + 1.35;
      agent.offX = (-dz / len) * agent.side * sidewalkOff;
      agent.offZ = (dx / len) * agent.side * sidewalkOff;
      agent.x = a[0] + dx * agent.t + agent.offX;
      agent.z = a[1] + dz * agent.t + agent.offZ;
      agent.renderX = agent.x;
      agent.renderZ = agent.z;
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

    for (const a of this.agents) {
      const distPlayer = Math.hypot(a.renderX - playerX, a.renderZ - playerZ);
      if (shouldRecycle && (distPlayer > 310 || (!a.road && a.role !== 'beach'))) {
        this.placeNear(a, playerX, playerZ, false);
        continue;
      }

      const visible = distPlayer < 265;
      a.root.visible = visible;
      if (!visible) continue;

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
          // Step cleanly to adjacent segment instead of wrapping back to seg 0!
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

        // Smoothly interpolate sidewalk offset so turning a corner NEVER teleports across the curb!
        const sidewalkOff = a.road.w * 0.5 + 1.35;
        const desiredOffX = (-ndz / nlen) * a.side * sidewalkOff;
        const desiredOffZ = (ndx / nlen) * a.side * sidewalkOff;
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

      // Smoothly step aside if player car approaches — NEVER snap instantly!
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

      const strideFreq = a.role === 'jogger' ? 11.5 : 7.2;
      a.phase += dt * strideFreq * (a.dodgeTimer > 0 ? 1.35 : 1.0);
      const swingAmp = a.role === 'jogger' ? 0.72 : 0.44;
      const swing = Math.sin(a.phase) * swingAmp;
      a.leftLeg.rotation.x = swing;
      a.rightLeg.rotation.x = -swing;
      a.leftArm.rotation.x = -swing * 0.85;
      a.rightArm.rotation.x = swing * 0.85;
      a.body.position.y = Math.abs(Math.cos(a.phase)) * (a.role === 'jogger' ? 0.11 : 0.045);

      a.root.position.set(a.renderX, 0.14, a.renderZ);
      a.root.rotation.y = -a.heading;
    }
  }
}
