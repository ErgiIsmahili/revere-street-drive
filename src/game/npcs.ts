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
  heading: number;
  dodgeX: number;
  dodgeZ: number;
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

export class NpcSystem {
  public group = new THREE.Group();
  private agents: NpcAgent[] = [];
  private roadList: RoadData[] = [];
  private recycleTimer = 0;

  // Shared geometries for ultra-fast mobile rendering
  private headGeom = new THREE.SphereGeometry(0.16, 8, 7);
  private capGeom = new THREE.CylinderGeometry(0.165, 0.17, 0.08, 8);
  private torsoGeom = new THREE.BoxGeometry(0.42, 0.56, 0.24);
  private limbGeom = new THREE.BoxGeometry(0.13, 0.68, 0.14);
  private armGeom = new THREE.BoxGeometry(0.11, 0.54, 0.12);
  private shadowGeom = new THREE.CircleGeometry(0.36, 10);

  constructor(scene: THREE.Scene, count = 68) {
    this.shadowGeom.rotateX(-Math.PI / 2);
    // Keep roads with decent sidewalk segments
    this.roadList = REVERE_CITY.roads.filter((r) => r.p.length >= 2);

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

      // Legs pivoted at hip
      const leftLeg = new THREE.Mesh(this.limbGeom, pantsMat);
      leftLeg.position.set(-0.11, 0.36, 0);
      leftLeg.castShadow = true;
      const rightLeg = new THREE.Mesh(this.limbGeom, pantsMat);
      rightLeg.position.set(0.11, 0.36, 0);
      rightLeg.castShadow = true;

      // Torso
      const torso = new THREE.Mesh(this.torsoGeom, shirtMat);
      torso.position.set(0, 0.96, 0);
      torso.castShadow = true;

      // Arms
      const leftArm = new THREE.Mesh(this.armGeom, shirtMat);
      leftArm.position.set(-0.28, 0.94, 0);
      const rightArm = new THREE.Mesh(this.armGeom, shirtMat);
      rightArm.position.set(0.28, 0.94, 0);

      // Head + hair/cap
      const head = new THREE.Mesh(this.headGeom, skinMat);
      head.position.set(0, 1.42, 0);
      head.castShadow = true;

      const hair = new THREE.Mesh(this.capGeom, i % 5 === 0 ? shirtMat : hairMat);
      hair.position.set(0, 1.51, 0);

      body.add(leftLeg, rightLeg, torso, leftArm, rightArm, head, hair);
      this.group.add(root);

      const agent: NpcAgent = {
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
        heading: 0,
        dodgeX: 0,
        dodgeZ: 0,
        dodgeTimer: 0,
        beachAnchorX: 0,
        beachAnchorZ: 0,
        beachAngle: i * 0.7,
      };
      this.agents.push(agent);
    }

    scene.add(this.group);
  }

  private placeNear(agent: NpcAgent, px: number, pz: number, initial = false): void {
    const minDist = initial ? 18 : 65;
    const maxDist = 230;

    if (agent.role === 'beach') {
      const targetZ = pz + (Math.random() - 0.5) * 300;
      const coastX = getCoastXAtZ(targetZ);
      // Only place beachgoers if player is reasonably near the coast
      if (Math.abs(px - coastX) < 380) {
        agent.beachAnchorX = coastX - 18 - Math.random() * 24;
        agent.beachAnchorZ = targetZ;
        agent.x = agent.beachAnchorX;
        agent.z = agent.beachAnchorZ;
        agent.beachAngle = Math.random() * Math.PI * 2;
        agent.road = null;
        return;
      }
    }

    // Pick a nearby road segment for authentic sidewalk walking/jogging
    let bestRoad: RoadData | null = null;
    let bestSeg = 0;
    const tries = 45;
    for (let k = 0; k < tries; k++) {
      const road = this.roadList[Math.floor(Math.random() * this.roadList.length)];
      if (!road || road.p.length < 2) continue;
      // Avoid highways (t === 0 with very wide asphalt like Route 1) unless Revere Beach Blvd
      if (road.t === 0 && road.w >= 13 && !road.n.toLowerCase().includes('beach')) continue;
      const seg = Math.floor(Math.random() * (road.p.length - 1));
      const mx = (road.p[seg][0] + road.p[seg + 1][0]) * 0.5;
      const mz = (road.p[seg][1] + road.p[seg + 1][1]) * 0.5;
      const d = Math.hypot(mx - px, mz - pz);
      if (d >= minDist && d <= maxDist) {
        bestRoad = road;
        bestSeg = seg;
        break;
      }
    }

    // Fallback: deterministic scan for nearest road inside range
    if (!bestRoad) {
      let closestD = Infinity;
      for (let i = 0; i < this.roadList.length; i += 3) {
        const road = this.roadList[i];
        if (road.p.length < 2) continue;
        const p0 = road.p[0];
        const d = Math.hypot(p0[0] - px, p0[1] - pz);
        if (d > 14 && d < closestD) {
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
      agent.dodgeTimer = 0;
      const a = bestRoad.p[bestSeg];
      const b = bestRoad.p[bestSeg + 1];
      agent.x = a[0] + (b[0] - a[0]) * agent.t;
      agent.z = a[1] + (b[1] - a[1]) * agent.t;
    }
  }

  public initAround(playerX: number, playerZ: number): void {
    for (const a of this.agents) {
      this.placeNear(a, playerX, playerZ, true);
    }
  }

  public reactToHorn(playerX: number, playerZ: number): void {
    for (const a of this.agents) {
      const dx = a.x - playerX;
      const dz = a.z - playerZ;
      const d = Math.hypot(dx, dz);
      if (d > 0.5 && d < 28) {
        a.dodgeX = (dx / d) * 2.4;
        a.dodgeZ = (dz / d) * 2.4;
        a.dodgeTimer = 1.1;
      }
    }
  }

  public update(dt: number, playerX: number, playerZ: number): void {
    this.recycleTimer += dt;
    const shouldRecycle = this.recycleTimer > 0.7;
    if (shouldRecycle) this.recycleTimer = 0;

    for (const a of this.agents) {
      const distPlayer = Math.hypot(a.x - playerX, a.z - playerZ);
      if (shouldRecycle && (distPlayer > 270 || (!a.road && a.role !== 'beach'))) {
        this.placeNear(a, playerX, playerZ, false);
        continue;
      }

      // Cull distant NPC animations for crisp mobile performance
      const visible = distPlayer < 245;
      a.root.visible = visible;
      if (!visible) continue;

      let ux = 0;
      let uz = -1;

      if (a.road && a.road.p.length >= 2) {
        const pts = a.road.p;
        if (a.segIdx >= pts.length - 1) a.segIdx = 0;
        const p0 = pts[a.segIdx];
        const p1 = pts[a.segIdx + 1];
        const dx = p1[0] - p0[0];
        const dz = p1[1] - p0[1];
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.25) {
          a.segIdx = (a.segIdx + 1) % (pts.length - 1);
          continue;
        }
        ux = (dx / segLen) * a.dir;
        uz = (dz / segLen) * a.dir;

        const walkSpeed = a.dodgeTimer > 0 ? a.speed * 1.55 : a.speed;
        a.t += ((walkSpeed * dt) / segLen) * a.dir;
        if (a.t >= 1) {
          a.t = 0;
          if (a.segIdx < pts.length - 2) {
            a.segIdx++;
          } else {
            a.dir = -1;
            a.t = 1;
          }
        } else if (a.t <= 0) {
          a.t = 1;
          if (a.segIdx > 0) {
            a.segIdx--;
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
        // Sidewalk normal offset cleanly outside asphalt curb
        const nx = (-ndz / nlen) * a.side;
        const nz = (ndx / nlen) * a.side;
        const sidewalkOff = a.road.w * 0.5 + 1.35;

        a.x = na[0] + ndx * a.t + nx * sidewalkOff;
        a.z = na[1] + ndz * a.t + nz * sidewalkOff;
        a.heading = Math.atan2(ux, -uz);
      } else {
        // Beach stroller meandering along Revere Beach / Point of Pines sand
        a.beachAngle += Math.sin(a.phase * 0.25) * dt * 0.45;
        ux = Math.sin(a.beachAngle);
        uz = -Math.cos(a.beachAngle);
        a.x += ux * a.speed * dt;
        a.z += uz * a.speed * dt;
        // Keep within beach strip near anchor
        const coastX = getCoastXAtZ(a.z);
        if (a.x > coastX - 6) a.beachAngle = -Math.PI * 0.5;
        if (a.x < coastX - 48) a.beachAngle = Math.PI * 0.5;
        a.heading = Math.atan2(ux, -uz);
      }

      // Dodge away smoothly if player car drives right up to them
      if (distPlayer < 8.5 && distPlayer > 0.05) {
        const awayX = (a.x - playerX) / distPlayer;
        const awayZ = (a.z - playerZ) / distPlayer;
        a.dodgeX = awayX * 2.2;
        a.dodgeZ = awayZ * 2.2;
        a.dodgeTimer = Math.max(a.dodgeTimer, 0.85);
      }
      if (a.dodgeTimer > 0) {
        a.dodgeTimer = Math.max(0, a.dodgeTimer - dt);
      } else {
        a.dodgeX *= Math.max(0, 1 - dt * 3.5);
        a.dodgeZ *= Math.max(0, 1 - dt * 3.5);
      }

      const drawX = a.x + a.dodgeX;
      const drawZ = a.z + a.dodgeZ;

      // Animate walk / jog stride
      const strideFreq = a.role === 'jogger' ? 11.5 : 7.2;
      a.phase += dt * strideFreq * (a.dodgeTimer > 0 ? 1.4 : 1.0);
      const swingAmp = a.role === 'jogger' ? 0.72 : 0.44;
      const swing = Math.sin(a.phase) * swingAmp;
      a.leftLeg.rotation.x = swing;
      a.rightLeg.rotation.x = -swing;
      a.leftArm.rotation.x = -swing * 0.85;
      a.rightArm.rotation.x = swing * 0.85;
      a.body.position.y = Math.abs(Math.cos(a.phase)) * (a.role === 'jogger' ? 0.11 : 0.045);

      a.root.position.set(drawX, 0.14, drawZ);
      a.root.rotation.y = -a.heading;
    }
  }
}
