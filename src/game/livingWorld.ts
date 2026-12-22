import * as THREE from 'three';
import { getCoastXAtZ } from '../data/revereCity';
import { assetManager } from './assetManager';

interface LoganPlane {
  group: THREE.Group;
  strobeMesh: THREE.Mesh;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  altitude: number;
  progress: number;
  speed: number;
  bankAngle: number;
}

interface BeachBird {
  root: THREE.Group;
  fallbackWings: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  mixer?: THREE.AnimationMixer;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  altitude: number;
  angle: number;
  angSpeed: number;
  flapPhase: number;
}

function buildCommercialPlane(): { group: THREE.Group; strobeMesh: THREE.Mesh } {
  const group = new THREE.Group();
  const fuselageMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.35 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4, metalness: 0.25 });
  const engineMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.6 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.3, 28, 10), fuselageMat);
  body.rotation.x = Math.PI * 0.5;
  group.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.45, 4.8, 10), fuselageMat);
  nose.rotation.x = -Math.PI * 0.5;
  nose.position.z = -16.4;
  group.add(nose);

  // Swept main wings
  const wing = new THREE.Mesh(new THREE.BoxGeometry(27.5, 0.38, 4.4), fuselageMat);
  wing.position.set(0, -0.35, -1.2);
  group.add(wing);

  // Tail stabilizer + vertical fin
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.28, 2.4), fuselageMat);
  hTail.position.set(0, 0.4, 12.2);
  group.add(hTail);

  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5.2, 4.2), tailMat);
  vFin.position.set(0, 2.9, 11.8);
  group.add(vFin);

  // Twin underwing jet engines
  for (const sx of [-5.8, 5.8]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.78, 3.6, 8), engineMat);
    eng.rotation.x = Math.PI * 0.5;
    eng.position.set(sx, -1.25, -2.4);
    group.add(eng);
  }

  // Red (port) & Green (starboard) wingtip nav lights + white belly strobe
  const redNav = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xff2a38, toneMapped: false })
  );
  redNav.position.set(-13.8, -0.2, -1.2);
  const greenNav = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false })
  );
  greenNav.position.set(13.8, -0.2, -1.2);
  const strobeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.62, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
  );
  strobeMesh.position.set(0, -1.6, 2.0);
  group.add(redNav, greenNav, strobeMesh);

  return { group, strobeMesh };
}

function buildFallbackSeagull(): { root: THREE.Group; wings: THREE.Group; left: THREE.Mesh; right: THREE.Mesh } {
  const root = new THREE.Group();
  const wings = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75 });

  const body = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.72, 6), whiteMat);
  body.rotation.x = -Math.PI * 0.5;
  wings.add(body);

  const wGeom = new THREE.BoxGeometry(0.68, 0.04, 0.24);
  const left = new THREE.Mesh(wGeom, tipMat);
  left.position.set(-0.34, 0, 0);
  const right = new THREE.Mesh(wGeom, tipMat);
  right.position.set(0.34, 0, 0);
  wings.add(left, right);

  root.add(wings);
  return { root, wings, left, right };
}

/**
 * Brings Revere, MA to life with signature local details:
 * - Logan Airport commercial jets banking low over the Revere coastline with nav strobes
 * - Circling Revere Beach seagulls (upgraded asynchronously to animated stork.glb with procedural fallback)
 * (MBTA Blue Line trains, tracks, overhead catenary & rideable stations are in blueLine.ts!)
 */
export class LivingWorldSystem {
  public group = new THREE.Group();
  private planes: LoganPlane[] = [];
  private birds: BeachBird[] = [];

  constructor(scene: THREE.Scene) {
    this.initLoganPlanes();
    this.initRevereBeachSeagulls();
    scene.add(this.group);
  }

  private initLoganPlanes(): void {
    // Iconic Logan Airport Runway 22L / 4R approach & departure paths skimming over Revere!
    const paths = [
      { sx: 2600, sz: -2800, ex: -1900, ez: 3200, alt: 138, speed: 78, bank: 0.14, initP: 0.18 },
      { sx: -1600, sz: 3400, ex: 2700, ez: -2600, alt: 162, speed: 84, bank: -0.12, initP: 0.66 },
    ];
    for (const p of paths) {
      const { group, strobeMesh } = buildCommercialPlane();
      this.group.add(group);
      this.planes.push({
        group,
        strobeMesh,
        startX: p.sx,
        startZ: p.sz,
        endX: p.ex,
        endZ: p.ez,
        altitude: p.alt,
        progress: p.initP,
        speed: p.speed,
        bankAngle: p.bank,
      });
    }
  }

  private initRevereBeachSeagulls(): void {
    for (let i = 0; i < 10; i++) {
      const z = -1400 + i * 310;
      const coastX = getCoastXAtZ(z);
      const fb = buildFallbackSeagull();
      this.group.add(fb.root);
      this.birds.push({
        root: fb.root,
        fallbackWings: fb.wings,
        leftWing: fb.left,
        rightWing: fb.right,
        centerX: coastX + 18 + (i % 3) * 28,
        centerZ: z,
        radiusX: 38 + (i % 4) * 14,
        radiusZ: 52 + (i % 3) * 18,
        altitude: 16 + (i % 5) * 4.5,
        angle: i * 0.85,
        angSpeed: 0.22 + (i % 4) * 0.045,
        flapPhase: i * 1.3,
      });
    }

    // Asynchronously upgrade seagulls to animated rigged GLB birds (`stork.glb`) with procedural fallback!
    void assetManager.loadGLB('stork', './models/stork.glb').then((asset) => {
      if (!asset) return;
      for (let i = 0; i < this.birds.length; i++) {
        const b = this.birds[i];
        const birdModel = assetManager.cloneSkinned(asset);
        birdModel.scale.setScalar(0.015);
        birdModel.rotation.y = Math.PI; // align beak forward along -Z
        birdModel.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            const m = o as THREE.Mesh;
            m.castShadow = false;
            m.receiveShadow = false;
          }
        });
        b.fallbackWings.visible = false;
        b.root.add(birdModel);
        if (asset.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(birdModel);
          const act = mixer.clipAction(asset.animations[0]);
          act.time = (i * 0.29) % Math.max(0.5, asset.animations[0].duration);
          act.play();
          b.mixer = mixer;
        }
      }
    });
  }

  private audioCue = {
    nearestJetDistM: 9999,
    nearestTrainDistM: 9999,
    trainMoving: false,
    nearestSeagullDistM: 9999,
  };

  public update(
    dt: number,
    elapsed: number,
    focusX: number,
    focusZ: number
  ): {
    nearestJetDistM: number;
    nearestTrainDistM: number;
    trainMoving: boolean;
    nearestSeagullDistM: number;
  } {
    const minTrainD2 = 9999 * 9999;
    const trainMoving = false;
    let minJetD2 = 9999 * 9999;
    let minBirdD2 = 9999 * 9999;

    // 1. Update Logan Airport commercial jets
    const strobeOn = Math.floor(elapsed * 2.2) % 3 === 0;
    for (let i = 0; i < this.planes.length; i++) {
      const pl = this.planes[i];
      const pathLen = Math.hypot(pl.endX - pl.startX, pl.endZ - pl.startZ) || 1;
      pl.progress += (pl.speed * dt) / pathLen;
      if (pl.progress >= 1.15) pl.progress = -0.15;

      const u = THREE.MathUtils.clamp(pl.progress, 0, 1);
      const px = THREE.MathUtils.lerp(pl.startX, pl.endX, u);
      const pz = THREE.MathUtils.lerp(pl.startZ, pl.endZ, u);
      const dx = pl.endX - pl.startX;
      const dz = pl.endZ - pl.startZ;
      const heading = Math.atan2(dx, -dz);

      const inFlight = pl.progress >= 0 && pl.progress <= 1;
      pl.group.visible = inFlight;
      pl.group.position.set(px, pl.altitude + Math.sin(u * Math.PI) * 18, pz);
      pl.group.rotation.set(0.05, -heading, pl.bankAngle);
      pl.strobeMesh.visible = strobeOn;
      if (inFlight) {
        const jd2 = (px - focusX) * (px - focusX) + (pz - focusZ) * (pz - focusZ);
        if (jd2 < minJetD2) minJetD2 = jd2;
      }
    }

    // 3. Update Revere Beach circling seagulls
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      b.angle += b.angSpeed * dt;
      const bx = b.centerX + Math.cos(b.angle) * b.radiusX;
      const bz = b.centerZ + Math.sin(b.angle) * b.radiusZ;
      const d2 = (bx - focusX) * (bx - focusX) + (bz - focusZ) * (bz - focusZ);
      if (d2 < minBirdD2) minBirdD2 = d2;
      const vis = d2 < 580 * 580;
      b.root.visible = vis;
      if (!vis) continue;

      const vx = -Math.sin(b.angle) * b.radiusX * b.angSpeed;
      const vz = Math.cos(b.angle) * b.radiusZ * b.angSpeed;
      const heading = Math.atan2(vx, -vz);
      const bob = Math.sin(elapsed * 1.4 + i) * 1.2;
      b.root.position.set(bx, b.altitude + bob, bz);
      b.root.rotation.set(0, -heading, 0.14);

      if (b.mixer) {
        b.mixer.update(dt * 1.1);
      } else {
        b.flapPhase += dt * 7.2;
        const flap = Math.sin(b.flapPhase) * 0.42;
        b.leftWing.rotation.z = flap;
        b.rightWing.rotation.z = -flap;
      }
    }

    this.audioCue.nearestJetDistM = Math.sqrt(minJetD2);
    this.audioCue.nearestTrainDistM = Math.sqrt(minTrainD2);
    this.audioCue.trainMoving = trainMoving;
    this.audioCue.nearestSeagullDistM = Math.sqrt(minBirdD2);
    return this.audioCue;
  }
}
