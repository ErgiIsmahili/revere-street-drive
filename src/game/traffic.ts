import * as THREE from 'three';
import { REVERE_CITY, RoadData, getEffectiveRoadWidth } from '../data/revereCity';

interface TrafficCar {
  mesh: THREE.Group;
  road: RoadData;
  segIdx: number;
  t: number;
  dir: 1 | -1;
  baseSpeed: number;
  currentSpeed: number;
  laneOffset: number;
  x: number;
  z: number;
  heading: number;
  radius: number;
  headlightBeam: THREE.Mesh;
}

const TRAFFIC_COLORS = [
  0xdbe2ea, // silver
  0x2c3440, // charcoal
  0xf1f5f9, // pearl white
  0x254266, // navy
  0x7c2d2d, // burgundy
  0x365947, // forest green
  0x64748b, // slate
  0xd99b26, // Boston cab yellow
];

function buildTrafficMesh(
  color: number,
  isBus: boolean,
  isSuv: boolean
): { group: THREE.Group; headlightBeam: THREE.Mesh } {
  const group = new THREE.Group();
  const len = isBus ? 9.4 : isSuv ? 4.55 : 4.35;
  const wid = isBus ? 2.4 : isSuv ? 1.92 : 1.84;

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: isBus ? 0xeef2f6 : color,
    roughness: isBus ? 0.36 : 0.2,
    metalness: isBus ? 0.25 : 0.56,
    clearcoat: isBus ? 0.4 : 0.95,
    clearcoatRoughness: 0.08,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f1a24,
    roughness: 0.06,
    metalness: 0.8,
    clearcoat: 1.0,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1b2026, roughness: 0.65, metalness: 0.25 });

  if (isBus) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(wid, 2.4, len), paintMat);
    body.position.y = 1.62;
    body.castShadow = true;
    // Authentic MBTA yellow/blue transit stripe
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(wid + 0.04, 0.42, len + 0.02),
      new THREE.MeshStandardMaterial({ color: 0xf4b41a, roughness: 0.4 })
    );
    stripe.position.y = 1.1;
    const windows = new THREE.Mesh(
      new THREE.BoxGeometry(wid + 0.03, 0.88, len * 0.86),
      glassMat
    );
    windows.position.y = 1.98;
    group.add(body, stripe, windows);
  } else {
    // Sleek contoured sedan / SUV side silhouette extruded cleanly across vehicle width
    const bodyShape = new THREE.Shape();
    const hl = len * 0.5;
    const belt = isSuv ? 1.04 : 0.9;
    bodyShape.moveTo(-hl * 0.96, 0.3);
    bodyShape.lineTo(hl * 0.96, 0.3);
    bodyShape.lineTo(hl, 0.56);
    bodyShape.lineTo(hl * 0.94, belt - 0.08);
    bodyShape.lineTo(hl * 0.52, belt);
    bodyShape.lineTo(-hl * 0.6, belt);
    bodyShape.lineTo(-hl * 0.94, belt - 0.12);
    bodyShape.lineTo(-hl, 0.52);
    bodyShape.closePath();

    const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, {
      depth: wid - 0.08,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    bodyGeom.translate(0, 0, -(wid - 0.08) * 0.5);
    bodyGeom.rotateY(-Math.PI / 2);
    const body = new THREE.Mesh(bodyGeom, paintMat);
    body.castShadow = true;
    body.receiveShadow = true;

    const cabShape = new THREE.Shape();
    const roofY = isSuv ? 1.64 : 1.44;
    cabShape.moveTo(-hl * 0.52, belt - 0.04);
    cabShape.lineTo(hl * (isSuv ? 0.72 : 0.58), belt - 0.04);
    cabShape.lineTo(hl * (isSuv ? 0.54 : 0.36), roofY);
    cabShape.lineTo(-hl * 0.28, roofY);
    cabShape.closePath();

    const cabGeom = new THREE.ExtrudeGeometry(cabShape, {
      depth: wid * 0.82,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    cabGeom.translate(0, 0, -(wid * 0.82) * 0.5);
    cabGeom.rotateY(-Math.PI / 2);
    const cabin = new THREE.Mesh(cabGeom, glassMat);
    cabin.castShadow = true;

    // Front grille & bumpers
    const grille = new THREE.Mesh(new THREE.BoxGeometry(wid * 0.58, 0.24, 0.08), trimMat);
    grille.position.set(0, 0.56, -hl - 0.02);
    group.add(body, cabin, grille);
  }

  // Headlights & Taillights
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });
  const tlMat = new THREE.MeshBasicMaterial({ color: 0xef1d48 });
  const lightGeom = new THREE.BoxGeometry(0.38, 0.14, 0.08);
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(lightGeom, hlMat);
    hl.position.set(side * (wid * 0.34), 0.72, -len * 0.5 - 0.02);
    const tl = new THREE.Mesh(lightGeom, tlMat);
    tl.position.set(side * (wid * 0.34), 0.76, len * 0.5 + 0.02);
    group.add(hl, tl);
  }

  // Night headlight cone
  const headlightBeam = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 11),
    new THREE.MeshBasicMaterial({
      color: 0xffe9b5,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.2, -len * 0.5 - 5.6);
  group.add(headlightBeam);

  // Tires + alloy rims
  const wheelGeom = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 10);
  wheelGeom.rotateZ(Math.PI / 2);
  const rimGeom = new THREE.CylinderGeometry(0.21, 0.21, 0.26, 8);
  rimGeom.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.8 });
  for (const [wx, wz] of [
    [-wid * 0.47, -len * 0.31],
    [wid * 0.47, -len * 0.31],
    [-wid * 0.47, len * 0.31],
    [wid * 0.47, len * 0.31],
  ]) {
    const w = new THREE.Mesh(wheelGeom, wheelMat);
    w.position.set(wx, 0.35, wz);
    const r = new THREE.Mesh(rimGeom, rimMat);
    r.position.set(wx, 0.35, wz);
    group.add(w, r);
  }

  return { group, headlightBeam };
}

export class TrafficSystem {
  public group = new THREE.Group();
  private cars: TrafficCar[] = [];

  constructor(scene: THREE.Scene) {
    // Select long arterial/major Revere roads for smooth continuous traffic
    const goodRoads = REVERE_CITY.roads.filter((r) => {
      if (r.t > 1 || r.p.length < 5) return false;
      let len = 0;
      for (let i = 0; i < r.p.length - 1; i++) {
        len += Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1]);
      }
      return len > 160;
    });

    const count = Math.min(48, Math.max(18, goodRoads.length));
    for (let i = 0; i < count; i++) {
      const road = goodRoads[i % goodRoads.length];
      const isBus = i === 0 || i === 10 || i === 22;
      const isSuv = !isBus && i % 3 === 0;
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const { group, headlightBeam } = buildTrafficMesh(color, isBus, isSuv);
      this.group.add(group);

      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const segIdx = Math.floor((i * 3) % Math.max(1, road.p.length - 1));
      const car: TrafficCar = {
        mesh: group,
        road,
        segIdx,
        t: (i * 0.27) % 1,
        dir,
        baseSpeed: isBus ? 10.5 : 12.5 + (i % 5) * 1.6,
        currentSpeed: 12,
        laneOffset: Math.min(2.8, getEffectiveRoadWidth(road) * 0.2),
        x: road.p[segIdx][0],
        z: road.p[segIdx][1],
        heading: 0,
        radius: isBus ? 2.5 : 1.7,
        headlightBeam,
      };
      this.cars.push(car);
    }

    scene.add(this.group);
  }

  public setNightOpacity(opacity: number): void {
    for (const c of this.cars) {
      (c.headlightBeam.material as THREE.MeshBasicMaterial).opacity = opacity;
      c.headlightBeam.visible = opacity > 0.02;
    }
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number
  ): { hit: boolean; pushX: number; pushZ: number } {
    let hit = false;
    let pushX = 0;
    let pushZ = 0;

    for (const c of this.cars) {
      const pts = c.road.p;
      const a = pts[c.segIdx];
      const b = pts[c.segIdx + 1];
      if (!a || !b) continue;

      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.2) {
        c.segIdx = (c.segIdx + 1) % (pts.length - 1);
        continue;
      }

      const ux = (dx / segLen) * c.dir;
      const uz = (dz / segLen) * c.dir;
      // Right-hand lane normal
      const rx = -uz;
      const rz = ux;

      // Yield/slow down if player is right ahead
      const toPlayerX = playerX - c.x;
      const toPlayerZ = playerZ - c.z;
      const distPlayer = Math.hypot(toPlayerX, toPlayerZ);
      const aheadDot = (toPlayerX * ux + toPlayerZ * uz) / (distPlayer + 0.001);
      const targetSpeed = distPlayer < 14 && aheadDot > 0.55 ? 0 : c.baseSpeed;
      c.currentSpeed += (targetSpeed - c.currentSpeed) * Math.min(1, dt * 4.5);

      // Advance along segment
      const deltaT = (c.currentSpeed * dt) / segLen;
      c.t += deltaT * c.dir;

      if (c.t >= 1) {
        c.t = 0;
        if (c.segIdx < pts.length - 2) {
          c.segIdx++;
        } else {
          c.dir = -1;
          c.t = 1;
        }
      } else if (c.t <= 0) {
        c.t = 1;
        if (c.segIdx > 0) {
          c.segIdx--;
        } else {
          c.dir = 1;
          c.t = 0;
        }
      }

      const na = pts[c.segIdx];
      const nb = pts[c.segIdx + 1];
      c.x = na[0] + (nb[0] - na[0]) * c.t + rx * c.laneOffset;
      c.z = na[1] + (nb[1] - na[1]) * c.t + rz * c.laneOffset;
      c.heading = Math.atan2(ux, -uz);

      c.mesh.position.set(c.x, 0, c.z);
      c.mesh.rotation.y = -c.heading;

      // Soft collision with player car
      const minDist = c.radius + 1.45;
      const pdx = playerX - c.x;
      const pdz = playerZ - c.z;
      const pdSq = pdx * pdx + pdz * pdz;
      if (pdSq < minDist * minDist && pdSq > 0.001) {
        const pd = Math.sqrt(pdSq);
        const push = minDist - pd;
        pushX += (pdx / pd) * push;
        pushZ += (pdz / pd) * push;
        hit = true;
      }
    }

    return { hit, pushX, pushZ };
  }
}
