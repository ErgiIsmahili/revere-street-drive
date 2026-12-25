import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { REVERE_CITY, RoadData } from '../data/revereCity';
import { getDeckHeight, getTerrainHeight, getTerrainPitchRoll } from '../data/elevation';
import { isUpperRoad } from '../data/parkwayBridge';
import { assetManager } from './assetManager';
import { TrafficControlState } from './trafficAndSigns';
import {
  NPC_CAR_FLEET,
  buildTrafficCarMeshFromAsset,
  getVehicleContactShadowAssets,
  loadNormalizedCarAsset,
} from './npcVehicleFleet';
import { createRadialGradientTexture } from './textures';
import { TrafficStreets, bump, queueSpeed, stopsForPlayer, trafficLane } from './trafficStreets';
import { wrapAngle } from './streetNetwork';

export interface TrafficCar {
  mesh: THREE.Group;
  bodyHolder: THREE.Group;
  taillightMesh: THREE.Mesh;
  blinkerMesh: THREE.Mesh;
  glowGroup: THREE.Group;
  shadowMeshes: THREE.Mesh[];
  mixer?: THREE.AnimationMixer;
  road: RoadData;
  segIdx: number;
  t: number;
  dir: 1 | -1;
  baseSpeed: number;
  currentSpeed: number;
  laneOffset: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  prevHeading: number;
  pitch: number;
  roll: number;
  radius: number;
  headlightBeam: THREE.Mesh;
  isBus: boolean;
  isSuv: boolean;
  isTruck: boolean;
  colorHex: number;
  lastShadowOn: boolean;
  stopSignWait: number;
  stopSignCooldown: number;
  isBraking: boolean;
  blinkerTimer: number;
  /** Seconds spent waiting for the player. */
  waited: number;
  /** Seconds spent waiting for cars that cross; below zero while it goes first. */
  yielded: number;
  /** Which of a street's lanes it likes. */
  slot: number;
  /** The street it comes back on after leaving the map. */
  home: { road: RoadData; dir: 1 | -1 };
  /** Left the map; comes back once the start of its street is out of the player's sight. */
  away: boolean;
  /** Still to be made up from where it was before it changed streets, so that it glides over. */
  shiftX: number;
  shiftZ: number;
}

/** A car that starts its street over does so at least this far from the player (m). */
const START_OVER = 130;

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

interface SharedVehicleTemplate {
  bodyGeom: THREE.BufferGeometry;
  cabinGeom: THREE.BufferGeometry;
  trimGeom: THREE.BufferGeometry;
  wheelsGeom: THREE.BufferGeometry;
  rimsGeom: THREE.BufferGeometry;
  headlightGeom: THREE.BufferGeometry;
  taillightGeom: THREE.BufferGeometry;
  beamGeom: THREE.BufferGeometry;
  beamZ: number;
}

function buildVehicleTemplate(isBus: boolean, isSuv: boolean): SharedVehicleTemplate {
  const len = isBus ? 9.4 : isSuv ? 4.55 : 4.35;
  const wid = isBus ? 2.4 : isSuv ? 1.92 : 1.84;
  const hl = len * 0.5;

  let bodyGeom: THREE.BufferGeometry;
  let cabinGeom: THREE.BufferGeometry;
  let trimGeom: THREE.BufferGeometry;

  if (isBus) {
    bodyGeom = new THREE.BoxGeometry(wid, 2.4, len);
    bodyGeom.translate(0, 1.62, 0);

    cabinGeom = new THREE.BoxGeometry(wid + 0.03, 0.88, len * 0.86);
    cabinGeom.translate(0, 1.98, 0);

    trimGeom = new THREE.BoxGeometry(wid + 0.04, 0.42, len + 0.02);
    trimGeom.translate(0, 1.1, 0);
  } else {
    const bodyShape = new THREE.Shape();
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

    bodyGeom = new THREE.ExtrudeGeometry(bodyShape, {
      depth: wid - 0.08,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    bodyGeom.translate(0, 0, -(wid - 0.08) * 0.5);
    bodyGeom.rotateY(-Math.PI / 2);

    const cabShape = new THREE.Shape();
    const roofY = isSuv ? 1.64 : 1.44;
    cabShape.moveTo(-hl * 0.52, belt - 0.04);
    cabShape.lineTo(hl * (isSuv ? 0.72 : 0.58), belt - 0.04);
    cabShape.lineTo(hl * (isSuv ? 0.54 : 0.36), roofY);
    cabShape.lineTo(-hl * 0.28, roofY);
    cabShape.closePath();

    cabinGeom = new THREE.ExtrudeGeometry(cabShape, {
      depth: wid * 0.82,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    cabinGeom.translate(0, 0, -(wid * 0.82) * 0.5);
    cabinGeom.rotateY(-Math.PI / 2);

    trimGeom = new THREE.BoxGeometry(wid * 0.58, 0.24, 0.08);
    trimGeom.translate(0, 0.56, -hl - 0.02);
  }

  // Merge all 4 tires & 4 rims into 2 shared geometries (cuts 8 draw calls -> 2 per car!)
  const wheelParts: THREE.BufferGeometry[] = [];
  const rimParts: THREE.BufferGeometry[] = [];
  for (const [wx, wz] of [
    [-wid * 0.47, -len * 0.31],
    [wid * 0.47, -len * 0.31],
    [-wid * 0.47, len * 0.31],
    [wid * 0.47, len * 0.31],
  ]) {
    const w = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 10);
    w.rotateZ(Math.PI / 2);
    w.translate(wx, 0.35, wz);
    wheelParts.push(w);

    const r = new THREE.CylinderGeometry(0.21, 0.21, 0.26, 8);
    r.rotateZ(Math.PI / 2);
    r.translate(wx, 0.35, wz);
    rimParts.push(r);
  }
  const wheelsGeom = mergeGeometries(wheelParts, false)!;
  const rimsGeom = mergeGeometries(rimParts, false)!;
  wheelParts.forEach((g) => g.dispose());
  rimParts.forEach((g) => g.dispose());

  // Merge left+right headlights and taillights (cuts 4 draw calls -> 2 per car!)
  const hlParts: THREE.BufferGeometry[] = [];
  const tlParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const h = new THREE.BoxGeometry(0.38, 0.14, 0.08);
    h.translate(side * (wid * 0.34), 0.72, -hl - 0.02);
    hlParts.push(h);

    const t = new THREE.BoxGeometry(0.38, 0.14, 0.08);
    t.translate(side * (wid * 0.34), 0.76, hl + 0.02);
    tlParts.push(t);
  }
  const headlightGeom = mergeGeometries(hlParts, false)!;
  const taillightGeom = mergeGeometries(tlParts, false)!;
  hlParts.forEach((g) => g.dispose());
  tlParts.forEach((g) => g.dispose());

  const beamGeom = new THREE.PlaneGeometry(3.6, 11);
  beamGeom.rotateX(-Math.PI / 2);

  return {
    bodyGeom,
    cabinGeom,
    trimGeom,
    wheelsGeom,
    rimsGeom,
    headlightGeom,
    taillightGeom,
    beamGeom,
    beamZ: -hl - 5.6,
  };
}

export class TrafficSystem {
  public group = new THREE.Group();
  public cars: TrafficCar[] = [];
  private streets = new TrafficStreets(REVERE_CITY.roads);
  private hitResult = { hit: false, pushX: 0, pushZ: 0 };
  private beamMat: THREE.MeshBasicMaterial;
  private tailMat: THREE.MeshBasicMaterial;
  private brakeMat: THREE.MeshBasicMaterial;
  private maxVisibleDistSq = 340 * 340;
  private maxShadowDistSq = 95 * 95;

  constructor(scene: THREE.Scene) {
    // Shared geometries & materials across all 48 vehicles (eliminates ~550 redundant geometries/materials!)
    const sedanTpl = buildVehicleTemplate(false, false);
    const suvTpl = buildVehicleTemplate(false, true);
    const busTpl = buildVehicleTemplate(true, false);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f1a24,
      roughness: 0.06,
      metalness: 0.8,
      clearcoat: 1.0,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1b2026, roughness: 0.65, metalness: 0.25 });
    const busStripeMat = new THREE.MeshStandardMaterial({ color: 0xf4b41a, roughness: 0.4 });
    const busPaintMat = new THREE.MeshPhysicalMaterial({
      color: 0xeef2f6,
      roughness: 0.36,
      metalness: 0.25,
      clearcoat: 0.4,
      clearcoatRoughness: 0.12,
    });
    const paintMats = TRAFFIC_COLORS.map(
      (color) =>
        new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.2,
          metalness: 0.56,
          clearcoat: 0.95,
          clearcoatRoughness: 0.08,
        })
    );
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });
    this.tailMat = new THREE.MeshBasicMaterial({ color: 0xb8142c });
    this.brakeMat = new THREE.MeshBasicMaterial({ color: 0xff2a3c, toneMapped: false });
    const blinkerMat = new THREE.MeshBasicMaterial({ color: 0xffaa1d, toneMapped: false });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.8 });
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xffe9b5,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // Shared soft contact AO shadow + additive night/sunset headlight & taillight glow sprites
    const { geom: shadowGeom, mat: shadowMat } = getVehicleContactShadowAssets();
    const headHaloMat = new THREE.SpriteMaterial({
      map: createRadialGradientTexture(
        'rgba(255, 244, 210, 0.95)',
        'rgba(255, 218, 145, 0.36)',
        'rgba(255, 195, 110, 0)'
      ),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const tailHaloMat = new THREE.SpriteMaterial({
      map: createRadialGradientTexture(
        'rgba(255, 58, 72, 0.9)',
        'rgba(230, 28, 42, 0.34)',
        'rgba(180, 15, 24, 0)'
      ),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const blinkerGeom = new THREE.BoxGeometry(0.18, 0.12, 0.08);

    const goodRoads = this.streets.roads.filter((r) => {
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
      const isTruck = !isBus && i % 6 === 1;
      const isSuv = !isBus && !isTruck && i % 3 === 0;
      const tpl = isBus ? busTpl : isSuv || isTruck ? suvTpl : sedanTpl;
      const colorIdx = i % TRAFFIC_COLORS.length;
      const colorHex = TRAFFIC_COLORS[colorIdx];

      const group = new THREE.Group();
      const bodyHolder = new THREE.Group();
      const body = new THREE.Mesh(tpl.bodyGeom, isBus ? busPaintMat : paintMats[colorIdx]);
      body.castShadow = true;
      body.receiveShadow = true;

      const cabin = new THREE.Mesh(tpl.cabinGeom, glassMat);
      const trim = new THREE.Mesh(tpl.trimGeom, isBus ? busStripeMat : trimMat);
      const wheels = new THREE.Mesh(tpl.wheelsGeom, wheelMat);
      const rims = new THREE.Mesh(tpl.rimsGeom, rimMat);
      const lightsH = new THREE.Mesh(tpl.headlightGeom, hlMat);
      const lightsT = new THREE.Mesh(tpl.taillightGeom, this.tailMat);

      bodyHolder.add(body, cabin, trim, wheels, rims, lightsH, lightsT);

      // Soft contact AO shadow seated right on road asphalt so traffic never floats at mid/far distance
      const contactAo = new THREE.Mesh(shadowGeom, shadowMat);
      contactAo.position.set(0, 0.155, 0);
      contactAo.scale.set(isBus ? 1.28 : isSuv ? 1.05 : 0.96, 1, isBus ? 2.0 : 1.0);
      group.add(contactAo);

      // Amber turn / hazard blinker indicator pair (mounted at outer rear corners)
      const hl = isBus ? 4.72 : isSuv ? 2.3 : 2.22;
      const hw = isBus ? 1.1 : 0.82;
      const blParts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        const g1 = blinkerGeom.clone();
        g1.translate(side * hw, 0.78, hl);
        blParts.push(g1);
        const g2 = blinkerGeom.clone();
        g2.translate(side * hw, 0.72, -hl);
        blParts.push(g2);
      }
      const blinkerMesh = new THREE.Mesh(mergeGeometries(blParts, false)!, blinkerMat);
      blParts.forEach((g) => g.dispose());
      blinkerMesh.visible = false;
      group.add(blinkerMesh);

      // Soft additive night/sunset headlight & taillight bloom halos
      const glowGroup = new THREE.Group();
      for (const side of [-1, 1]) {
        const hs = new THREE.Sprite(headHaloMat);
        hs.position.set(side * (hw * 0.85), 0.74, -hl - 0.12);
        hs.scale.set(1.05, 0.75, 1);
        glowGroup.add(hs);

        const ts = new THREE.Sprite(tailHaloMat);
        ts.position.set(side * (hw * 0.85), 0.78, hl + 0.12);
        ts.scale.set(0.95, 0.68, 1);
        glowGroup.add(ts);
      }
      glowGroup.visible = false;
      group.add(glowGroup);

      const headlightBeam = new THREE.Mesh(tpl.beamGeom, this.beamMat);
      headlightBeam.position.set(0, 0.2, tpl.beamZ);
      headlightBeam.visible = false;

      group.add(bodyHolder, headlightBeam);
      this.group.add(group);

      const dir: 1 | -1 = road.ow ? 1 : i % 2 === 0 ? 1 : -1;
      // Exact lateral lane center (positive = right of travel direction `dir`)
      const laneOffset = trafficLane(road, dir, i);

      const segIdx = Math.floor((i * 3) % Math.max(1, road.p.length - 1));
      this.cars.push({
        mesh: group,
        bodyHolder,
        taillightMesh: lightsT,
        blinkerMesh,
        glowGroup,
        shadowMeshes: [body],
        road,
        segIdx,
        t: (i * 0.27) % 1,
        dir,
        baseSpeed: isBus ? 10.5 : isTruck ? 11.4 : 12.5 + (i % 5) * 1.6,
        currentSpeed: 12,
        laneOffset,
        x: road.p[segIdx][0],
        y: getTerrainHeight(road.p[segIdx][0], road.p[segIdx][1]),
        z: road.p[segIdx][1],
        heading: 0,
        prevHeading: 0,
        pitch: 0,
        roll: 0,
        radius: isBus ? 2.5 : isTruck ? 2.0 : 1.7,
        headlightBeam,
        isBus,
        isSuv,
        isTruck,
        colorHex,
        lastShadowOn: true,
        stopSignWait: 0,
        stopSignCooldown: 0,
        isBraking: false,
        blinkerTimer: (i * 0.37) % 1.0,
        waited: 0,
        yielded: 0,
        slot: i,
        home: { road, dir },
        away: false,
        shiftX: 0,
        shiftZ: 0,
      });
    }

    // Upgrade designated delivery trucks to real 3D GLB models asynchronously (keeps procedural fallback offline)
    void assetManager.loadGLB('delivery_truck', './models/delivery_truck.glb').then((asset) => {
      if (!asset) return;
      for (const car of this.cars) {
        if (!car.isTruck) continue;
        const truck = assetManager.cloneStatic(asset);
        truck.rotation.y = Math.PI; // CesiumMilkTruck faces +Z -> rotate to -Z forward
        truck.scale.setScalar(0.98);
        truck.position.set(0, 0.16, 0);
        const shadows: THREE.Mesh[] = [];
        truck.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            const m = o as THREE.Mesh;
            m.castShadow = car.lastShadowOn;
            m.receiveShadow = true;
            shadows.push(m);
          }
        });
        car.mesh.remove(car.bodyHolder);
        car.bodyHolder = truck;
        car.shadowMeshes = shadows;
        car.mesh.add(truck);
        if (asset.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(truck);
          const action = mixer.clipAction(asset.animations[0]);
          action.play();
          car.mixer = mixer;
        }
      }
    });

    // Upgrade 100% of passenger NPC traffic cars (sedans, SUVs, pickups, hatchbacks, minivans)
    // to our 9 downloaded realistic CC0 3D GLB models while keeping working rear brake lights!
    void Promise.all(NPC_CAR_FLEET.map((spec) => loadNormalizedCarAsset(spec))).then((assets) => {
      const validAssets = assets.filter((a): a is NonNullable<typeof a> => a !== null);
      if (validAssets.length === 0) return;

      const sedanAssets = validAssets.filter((a) => !a.spec.isSuv);
      const suvAssets = validAssets.filter((a) => a.spec.isSuv);

      let sedanCursor = 0;
      let suvCursor = 0;
      for (let i = 0; i < this.cars.length; i++) {
        const car = this.cars[i];
        if (car.isBus || car.isTruck) continue;

        const pool = car.isSuv && suvAssets.length > 0
          ? suvAssets
          : !car.isSuv && sedanAssets.length > 0
            ? sedanAssets
            : validAssets;
        const idx = car.isSuv ? suvCursor++ : sedanCursor++;
        const chosen = pool[idx % pool.length];

        const { group: glbGroup, shadowMeshes } = buildTrafficCarMeshFromAsset(
          chosen,
          car.lastShadowOn
        );
        glbGroup.position.set(0, 0.14, 0);

        // Attach crisp rear taillight/brake-light lenses matched to this GLB's exact rear dimensions
        const tlParts: THREE.BufferGeometry[] = [];
        const tailZ = chosen.length * 0.492;
        const tailY = chosen.height * 0.48;
        const tailX = chosen.width * 0.33;
        for (const side of [-1, 1]) {
          const tBox = new THREE.BoxGeometry(0.34, 0.11, 0.06);
          tBox.translate(side * tailX, tailY, tailZ);
          tlParts.push(tBox);
        }
        const tlGeom = mergeGeometries(tlParts, false)!;
        tlParts.forEach((g) => g.dispose());
        const brakeMesh = new THREE.Mesh(tlGeom, car.isBraking ? this.brakeMat : this.tailMat);
        glbGroup.add(brakeMesh);

        car.mesh.remove(car.bodyHolder);
        car.bodyHolder = glbGroup;
        car.taillightMesh = brakeMesh;
        car.shadowMeshes = shadowMeshes;
        car.colorHex = chosen.spec.colorHex;
        car.mesh.add(glbGroup);
      }
    });

    scene.add(this.group);
  }

  public setViewDistanceScale(scale: number): void {
    const vis = 340 * Math.max(0.45, Math.min(1.4, scale));
    const sh = 95 * Math.max(0.0, Math.min(1.3, scale));
    this.maxVisibleDistSq = vis * vis;
    this.maxShadowDistSq = sh * sh;
  }

  public setNightOpacity(opacity: number): void {
    this.beamMat.opacity = opacity;
    const vis = opacity > 0.02;
    for (let i = 0; i < this.cars.length; i++) {
      this.cars[i].headlightBeam.visible = vis;
      this.cars[i].glowGroup.visible = vis;
    }
  }

  /** Puts a car at the beginning of a stretch of street, gliding over from where it is. */
  private place(c: TrafficCar, road: RoadData, segIdx: number, dir: 1 | -1): void {
    c.road = road;
    c.segIdx = segIdx;
    c.dir = dir;
    c.t = dir === 1 ? 0 : 1;
    c.laneOffset = trafficLane(road, dir, c.slot);
    const [ax, az] = road.p[segIdx];
    const [bx, bz] = road.p[segIdx + 1];
    const l = Math.max(0.001, Math.hypot(bx - ax, bz - az));
    const [px, pz] = dir === 1 ? [ax, az] : [bx, bz];
    c.shiftX = c.x - (px - ((bz - az) / l) * dir * c.laneOffset);
    c.shiftZ = c.z - (pz + ((bx - ax) / l) * dir * c.laneOffset);
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerY: number,
    queryControl?: (x: number, z: number, ux: number, uz: number) => TrafficControlState,
    /** Seconds, the same for everyone in a room. */
    _clock = 0,
    /** Cars that other players are driving. */
    _others: readonly { x: number; y: number; z: number; heading: number; speed: number }[] = []
  ): { hit: boolean; pushX: number; pushZ: number } {
    let hit = false;
    let pushX = 0;
    let pushZ = 0;

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.away) {
        const { road, dir } = c.home;
        const [sx, sz] = road.p[dir === 1 ? 0 : road.p.length - 1];
        if (Math.hypot(sx - playerX, sz - playerZ) < START_OVER) continue;
        c.away = false;
        this.place(c, road, dir === 1 ? 0 : road.p.length - 2, dir);
        c.shiftX = c.shiftZ = 0;
      }
      let pts = c.road.p;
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
      const toPlayerX = playerX - c.x;
      const toPlayerZ = playerZ - c.z;
      const distSq = toPlayerX * toPlayerX + toPlayerZ * toPlayerZ;
      const distPlayer = Math.sqrt(distSq);

      let targetSpeed = c.baseSpeed;
      // Whatever is on the bridge does not get in the way of what is under it
      const sameLevel = Math.abs(playerY - c.y) < 3;
      if (sameLevel && stopsForPlayer(c, toPlayerX * ux + toPlayerZ * uz, -toPlayerX * uz + toPlayerZ * ux, dt)) {
        targetSpeed = 0;
      }

      // Obey live Massachusetts red/yellow traffic signals & STOP signs!
      if (c.stopSignCooldown > 0) c.stopSignCooldown = Math.max(0, c.stopSignCooldown - dt);
      if (c.stopSignWait > 0) {
        c.stopSignWait = Math.max(0, c.stopSignWait - dt);
        targetSpeed = 0;
        if (c.stopSignWait === 0) c.stopSignCooldown = 5.5;
      } else if (queryControl && targetSpeed > 0) {
        const ctrl = queryControl(c.x, c.z, ux, uz);
        if (ctrl === 'red') {
          targetSpeed = 0;
        } else if (ctrl === 'stop_sign' && c.stopSignCooldown <= 0) {
          c.stopSignWait = 1.15;
          targetSpeed = 0;
        }
      }

      // Yield & slow respectfully through Bell Circle Rotary
      const bellD2 = (c.x - 42) * (c.x - 42) + (c.z - 224) * (c.z - 224);
      if (bellD2 < 52 * 52) {
        targetSpeed = Math.min(targetSpeed, 6.8);
      }

      // Queue cleanly behind slower/stopped traffic vehicles ahead in the same lane!
      if (targetSpeed > 0) targetSpeed = Math.min(targetSpeed, queueSpeed(this.cars, c, ux, uz, dt));

      const prevSpeed = c.currentSpeed;
      const rate = targetSpeed < c.currentSpeed ? 6.2 : 3.6;
      c.currentSpeed += (targetSpeed - c.currentSpeed) * Math.min(1, dt * rate);
      const accel = (c.currentSpeed - prevSpeed) / Math.max(0.016, dt);

      // Vivid working brake lights whenever decelerating or held at a signal/STOP sign!
      const brakingNow = targetSpeed < c.currentSpeed - 1.2 || c.currentSpeed < 1.1;
      if (brakingNow !== c.isBraking) {
        c.isBraking = brakingNow;
        c.taillightMesh.material = brakingNow ? this.brakeMat : this.tailMat;
      }

      const deltaT = (c.currentSpeed * dt) / segLen;
      c.t += deltaT * c.dir;

      if (c.t >= 1 && c.segIdx < pts.length - 2) {
        c.segIdx++;
        c.t = 0;
      } else if (c.t <= 0 && c.segIdx > 0) {
        c.segIdx--;
        c.t = 1;
      } else if (c.t >= 1 || c.t <= 0) {
        // The end of this street: carry on along the next one
        const next = this.streets.onward(c.road, c.dir, Math.random());
        if (next) {
          this.place(c, next.road, next.segIdx, next.dir);
          pts = c.road.p;
        } else if (c.road.ow || distPlayer > START_OVER) {
          // The edge of the map. It comes back on its own street, but never by appearing in front of the player
          c.away = true;
          c.mesh.visible = false;
          c.x = c.z = 1e6;
          c.currentSpeed = c.baseSpeed;
          continue;
        } else {
          c.dir = c.dir === 1 ? -1 : 1;
          c.t = c.dir === 1 ? 0 : 1;
        }
      }

      const na = pts[c.segIdx];
      const nb = pts[c.segIdx + 1];
      const nl = Math.max(0.001, Math.hypot(nb[0] - na[0], nb[1] - na[1]));
      const nux = ((nb[0] - na[0]) / nl) * c.dir;
      const nuz = ((nb[1] - na[1]) / nl) * c.dir;
      const settle = Math.exp(-dt * (0.6 + c.currentSpeed * 0.16));
      c.shiftX *= settle;
      c.shiftZ *= settle;
      c.x = na[0] + (nb[0] - na[0]) * c.t - nuz * c.laneOffset + c.shiftX;
      c.z = na[1] + (nb[1] - na[1]) * c.t + nux * c.laneOffset + c.shiftZ;
      c.y = (isUpperRoad(c.road) ? getDeckHeight(c.x, c.z) : null) ?? getTerrainHeight(c.x, c.z);
      c.prevHeading = c.heading;
      // Swing round into a new street rather than snapping to it
      const swing = wrapAngle(Math.atan2(nux, -nuz) - c.heading);
      c.heading = wrapAngle(c.heading + swing * (1 - Math.exp(-dt * (1.5 + c.currentSpeed * 0.7))));

      // Subtle suspension nose-dive when braking, squat when accelerating, and body roll on curves
      let dHdg = c.heading - c.prevHeading;
      if (dHdg > Math.PI) dHdg -= Math.PI * 2;
      if (dHdg < -Math.PI) dHdg += Math.PI * 2;
      const targetPitch = THREE.MathUtils.clamp(-accel * 0.0038, -0.045, 0.052);
      const targetRoll = THREE.MathUtils.clamp((dHdg / Math.max(0.016, dt)) * 0.04, -0.055, 0.055);
      c.pitch += (targetPitch - c.pitch) * Math.min(1, dt * 8);
      c.roll += (targetRoll - c.roll) * Math.min(1, dt * 7);

      // Distance & shadow culling
      const pdx = playerX - c.x;
      const pdz = playerZ - c.z;
      const pdSq = pdx * pdx + pdz * pdz;
      const visible = pdSq < this.maxVisibleDistSq;
      c.mesh.visible = visible;
      if (visible) {
        const sl = getTerrainPitchRoll(c.x, c.z, c.heading, 2.0, c.y);
        c.mesh.position.set(c.x, c.y, c.z);
        c.mesh.rotation.order = 'YXZ';
        c.mesh.rotation.set(sl.pitch, -c.heading, -sl.roll);
        if (!c.isTruck) {
          c.bodyHolder.rotation.x = c.pitch;
          c.bodyHolder.rotation.z = c.roll;
        }
        // Blinking amber hazards on stopped/slow delivery trucks & turn signals when braking into curves
        c.blinkerTimer += dt;
        const wantsBlinker =
          (c.isTruck && c.currentSpeed < 4.5) ||
          (c.isBraking && Math.abs(dHdg) > 0.015) ||
          (c.stopSignWait > 0);
        c.blinkerMesh.visible = wantsBlinker && Math.floor(c.blinkerTimer * 2.6) % 2 === 0;

        if (c.mixer && c.currentSpeed > 0.2) {
          c.mixer.update(dt * (c.currentSpeed / 6.5));
        }
        const shouldCast = pdSq < this.maxShadowDistSq;
        if (shouldCast !== c.lastShadowOn) {
          c.lastShadowOn = shouldCast;
          for (let j = 0; j < c.shadowMeshes.length; j++) {
            c.shadowMeshes[j].castShadow = shouldCast;
          }
        }
      }

      const push = pdSq < 60 && sameLevel ? bump(c, playerX, playerZ) : null;
      if (push) {
        pushX += push.x;
        pushZ += push.z;
        hit = true;
      }
    }

    this.hitResult.hit = hit;
    this.hitResult.pushX = pushX;
    this.hitResult.pushZ = pushZ;
    return this.hitResult;
  }
}
