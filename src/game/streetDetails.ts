import { WATER, isSea } from '../data/water';
import * as THREE from 'three';
import {
  REVERE_CITY,
  getEffectiveRoadWidth,
  isOceanCoordinate,
} from '../data/revereCity';
import { upgradeTextureFromUrl } from './externalModels';
import { standAt } from './revereGround';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import {
  buildChunkedInstancedMesh,
  InstancedPlacement,
  SpatialChunkManager,
} from './spatialChunks';
import {
  createManholeCoverTexture,
  createStormDrainGrateTexture,
} from './textures';
import {
  getFootprintElevationRange,
  getTerrainHeight,
  getTerrainPitchRoll,
  measureFor,
} from '../data/elevation';
import { isHeroLandmarkFootprint } from './heroLandmarks';

export interface StreetDetailsController {
  setTimeOfDay: (time: 'day' | 'golden' | 'night') => void;
}

/**
 * Adds authentic Greater Boston / Revere street-level realism details (all spatially chunked):
 * 1. Road surface decals: cast-iron manhole covers, curb storm drain grates & weathered tar patches
 * 2. Sagging catenary power lines connecting consecutive residential wooden utility poles
 * 3. Mirror-reflective dark wet-sand shoreline band curving along Revere Beach
 * 4. Residential curbside rolling trash/recycling barrels
 * 5. Warm glowing porch light sconces on Revere houses (brightening at Golden Hour & Night)
 */
export function buildRevereStreetDetails(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  isInsideParkingLot?: (x: number, z: number) => boolean
): StreetDetailsController {
  // ---------------------------------------------------------------------------
  // 1. Road Surface Decals (Manhole covers, curb storm drains & tar utility patches)
  // ---------------------------------------------------------------------------
  const manholeSpots: InstancedPlacement[] = [];
  const drainSpots: InstancedPlacement[] = [];
  const tarPatchSpots: InstancedPlacement[] = [];
  const trashBarrelSpots: InstancedPlacement[] = [];

  let seed = 7331;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    measureFor(road);
    const effW = getEffectiveRoadWidth(road);
    const halfW = effW * 0.5;
    const pts = road.p;

    let accum = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 10) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const roadHdg = Math.atan2(ux, -uz);

      // Cast-iron manhole covers down lane centers every ~34m
      if (manholeSpots.length < 780) {
        let d = 14 + (accum % 20);
        while (d < len - 6 && manholeSpots.length < 780) {
          const off = (rand() - 0.5) * Math.min(2.2, halfW * 0.45);
          const mx = a[0] + ux * d + nx * off;
          const mz = a[1] + uz * d + nz * off;
          const sl = getTerrainPitchRoll(mx, mz, roadHdg, 1.2);
          manholeSpots.push({
            x: mx,
            y: getTerrainHeight(mx, mz) + 0.149,
            z: mz,
            rx: sl.pitch,
            ry: -roadHdg,
            rz: -sl.roll,
          });
          d += 32 + rand() * 14;
        }
      }

      // Curb-gutter storm drain grates near segment ends & mid-blocks
      if (drainSpots.length < 760 && effW >= 6.2) {
        const dOff = halfW - 0.48;
        const side: 1 | -1 = (rIdx + i) % 2 === 0 ? 1 : -1;
        const d = Math.min(len * 0.5, 9.5);
        const gx = a[0] + ux * d + nx * dOff * side;
        const gz = a[1] + uz * d + nz * dOff * side;
        const sl = getTerrainPitchRoll(gx, gz, roadHdg, 1.2);
        drainSpots.push({
          x: gx,
          y: getTerrainHeight(gx, gz) + 0.149,
          z: gz,
          rx: sl.pitch,
          ry: -roadHdg,
          rz: -sl.roll,
        });
      }

      // Weathered asphalt utility tar patches breaking up uniform pavement
      if (tarPatchSpots.length < 520 && len >= 22 && rand() < 0.45) {
        const d = 8 + rand() * (len - 16);
        const off = (rand() - 0.5) * Math.max(1.0, halfW - 1.4);
        const tx = a[0] + ux * d + nx * off;
        const tz = a[1] + uz * d + nz * off;
        const hdg = roadHdg + (rand() - 0.5) * 0.16;
        const sl = getTerrainPitchRoll(tx, tz, hdg, 1.5);
        tarPatchSpots.push({
          x: tx,
          y: getTerrainHeight(tx, tz) + 0.147,
          z: tz,
          rx: sl.pitch,
          ry: -hdg,
          rz: -sl.roll,
          sx: 0.8 + rand() * 0.9,
          sy: 1,
          sz: 0.75 + rand() * 1.15,
        });
      }

      // Curbside rolling residential trash barrels tucked neatly near residential sidewalks
      if (road.t === 2 && trashBarrelSpots.length < 440 && len >= 18 && rand() < 0.42) {
        const side: 1 | -1 = rand() < 0.5 ? 1 : -1;
        const d = 7 + rand() * (len - 14);
        const curbOff = halfW + 1.15;
        const tx = a[0] + ux * d + nx * curbOff * side;
        const tz = a[1] + uz * d + nz * curbOff * side;
        if (
          !isOceanCoordinate(tx, tz) &&
          !(isInsideParkingLot && isInsideParkingLot(tx, tz)) &&
          roadGrid.minCurbClearance(tx, tz) >= 0.4 &&
          !collider.touches(tx, tz, 0.55)
        ) {
          const isGreen = rand() < 0.58;
          trashBarrelSpots.push({
            x: tx,
            y: standAt(tx, tz, roadGrid),
            z: tz,
            ry: -roadHdg + (rand() - 0.5) * 0.35,
            colorHex: isGreen ? 0x1e5638 : 0x262c34,
          });
        }
      }

      accum += len;
    }
  }
  measureFor(null);

  if (manholeSpots.length > 0) {
    const mhGeom = new THREE.PlaneGeometry(0.84, 0.84);
    mhGeom.rotateX(-Math.PI / 2);
    const mhMat = new THREE.MeshStandardMaterial({
      map: createManholeCoverTexture(),
      transparent: true,
      roughness: 0.58,
      metalness: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    buildChunkedInstancedMesh(mhGeom, mhMat, manholeSpots, parent, chunkMgr, {
      chunkSize: 220,
      maxDist: 135,
    });
  }

  if (drainSpots.length > 0) {
    const drGeom = new THREE.PlaneGeometry(0.56, 0.88);
    drGeom.rotateX(-Math.PI / 2);
    const drMat = new THREE.MeshStandardMaterial({
      map: createStormDrainGrateTexture(),
      transparent: true,
      roughness: 0.62,
      metalness: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    buildChunkedInstancedMesh(drGeom, drMat, drainSpots, parent, chunkMgr, {
      chunkSize: 220,
      maxDist: 125,
    });
  }

  if (tarPatchSpots.length > 0) {
    const tpGeom = new THREE.PlaneGeometry(1.55, 2.3);
    tpGeom.rotateX(-Math.PI / 2);
    const tpMat = new THREE.MeshStandardMaterial({
      color: 0x25282e,
      transparent: true,
      opacity: 0.38,
      roughness: 0.72,
      metalness: 0.05,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    buildChunkedInstancedMesh(tpGeom, tpMat, tarPatchSpots, parent, chunkMgr, {
      chunkSize: 240,
      maxDist: 165,
    });
  }

  if (trashBarrelSpots.length > 0) {
    const binGeom = new THREE.BoxGeometry(0.54, 0.96, 0.58);
    binGeom.translate(0, 0.48, 0);
    const binMat = new THREE.MeshStandardMaterial({
      roughness: 0.68,
      metalness: 0.08,
    });
    buildChunkedInstancedMesh(binGeom, binMat, trashBarrelSpots, parent, chunkMgr, {
      chunkSize: 200,
      maxDist: 130,
      useColors: true,
      receiveShadow: true,
    });

    const lidGeom = new THREE.BoxGeometry(0.58, 0.07, 0.62);
    lidGeom.translate(0, 0.99, 0);
    const lidMat = new THREE.MeshStandardMaterial({
      color: 0x181c22,
      roughness: 0.55,
      metalness: 0.12,
    });
    buildChunkedInstancedMesh(lidGeom, lidMat, trashBarrelSpots, parent, chunkMgr, {
      chunkSize: 200,
      maxDist: 130,
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Revere Beach Mirror-Reflective Wet-Sand Shoreline Strip
  // ---------------------------------------------------------------------------
  const wetPos: number[] = [];
  const wetNorm: number[] = [];
  const wetUv: number[] = [];
  const wetAcross: number[] = [];
  const wetIdx: number[] = [];
  // Follows the edge of the sea wherever the shore is a gentle beach
  for (const body of WATER) {
    if (body.kind !== 'sea') continue;
    const line = body.shores[0].points;
    const sea = [...line.keys()].map((i) => line[(i + 1) % line.length]);
    let joined = false;
    let along = 0;
    line.forEach(([ax, az], i) => {
      const [bx, bz] = sea[i];
      const len = Math.hypot(bx - ax, bz - az);
      const parts = Math.max(1, Math.ceil(len / 12));
      for (let k = 0; k < parts; k++) {
        const f = k / parts;
        const [x, z] = [ax + (bx - ax) * f, az + (bz - az) * f];
        let [nx, nz] = [(bz - az) / len, -(bx - ax) / len];
        if (isSea(x + nx * 6, z + nz * 6)) [nx, nz] = [-nx, -nz];
        const beach = len > 0.5 && Math.abs(x) < 3040 && Math.abs(z) < 3200 && !isSea(x + nx * 9, z + nz * 9) && getTerrainHeight(x + nx * 9, z + nz * 9) < 0.55;
        if (!beach) {
          joined = false;
          continue;
        }
        const [ix, iz, ox, oz] = [x + nx * 13, z + nz * 13, x - nx * 5, z - nz * 5];
        wetPos.push(ix, Math.max(-0.08, getTerrainHeight(ix, iz) + 0.03), iz, ox, Math.max(-0.11, getTerrainHeight(ox, oz) + 0.03), oz);
        wetNorm.push(0, 1, 0, 0, 1, 0);
        along += len / parts;
        wetUv.push(0, along * 0.28, 4.6, along * 0.28);
        wetAcross.push(0, 0, 1, 0);
        const at = wetPos.length / 3 - 2;
        if (joined) wetIdx.push(at - 2, at - 1, at, at - 1, at + 1, at);
        joined = true;
      }
    });
  }
  const wetGeom = new THREE.BufferGeometry();
  wetGeom.setAttribute('position', new THREE.Float32BufferAttribute(wetPos, 3));
  wetGeom.setAttribute('normal', new THREE.Float32BufferAttribute(wetNorm, 3));
  wetGeom.setAttribute('uv', new THREE.Float32BufferAttribute(wetUv, 2));
  wetGeom.setAttribute('uv1', new THREE.Float32BufferAttribute(wetAcross, 2));
  wetGeom.setIndex(wetIdx);
  wetGeom.computeBoundingSphere();

  const wetDiffTex = new THREE.Texture();
  upgradeTextureFromUrl(wetDiffTex, './assets/polyhaven/tex/sand_diff.jpg', true);
  wetDiffTex.wrapS = THREE.RepeatWrapping;
  wetDiffTex.wrapT = THREE.RepeatWrapping;
  wetDiffTex.colorSpace = THREE.SRGBColorSpace;
  wetDiffTex.anisotropy = 8;
  const wetNorTex = new THREE.Texture();
  upgradeTextureFromUrl(wetNorTex, './assets/polyhaven/tex/sand_nor.jpg');
  wetNorTex.wrapS = THREE.RepeatWrapping;
  wetNorTex.wrapT = THREE.RepeatWrapping;
  wetNorTex.anisotropy = 8;

  // Soft gradient alpha map so dry beach sand transitions smoothly into glossy wet tidal sand
  const wetAlphaCanvas = document.createElement('canvas');
  wetAlphaCanvas.width = 64;
  wetAlphaCanvas.height = 4;
  const wactx = wetAlphaCanvas.getContext('2d')!;
  const grad = wactx.createLinearGradient(0, 0, 64, 0);
  grad.addColorStop(0.0, 'rgb(0,0,0)');
  grad.addColorStop(0.35, 'rgb(70,70,70)');
  grad.addColorStop(0.75, 'rgb(225,225,225)');
  grad.addColorStop(1.0, 'rgb(245,245,245)');
  wactx.fillStyle = grad;
  wactx.fillRect(0, 0, 64, 4);
  const wetAlphaTex = new THREE.CanvasTexture(wetAlphaCanvas);
  wetAlphaTex.channel = 1;
  wetAlphaTex.wrapS = THREE.ClampToEdgeWrapping;
  wetAlphaTex.wrapT = THREE.RepeatWrapping;

  const wetSandMat = new THREE.MeshPhysicalMaterial({
    side: THREE.DoubleSide,
    color: 0x8f7a62,
    map: wetDiffTex,
    normalMap: wetNorTex,
    normalScale: new THREE.Vector2(0.45, 0.45),
    alphaMap: wetAlphaTex,
    roughness: 0.3,
    metalness: 0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.2,
    envMapIntensity: 0.9,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const wetShoreMesh = new THREE.Mesh(wetGeom, wetSandMat);
  wetShoreMesh.receiveShadow = true;
  parent.add(wetShoreMesh);

  // ---------------------------------------------------------------------------
  // 4. Warm Residential Porch Light Sconces (cozy amber glow at Sunset & Night)
  // ---------------------------------------------------------------------------
  const porchLightSpots: InstancedPlacement[] = [];
  for (let i = 0; i < REVERE_CITY.buildings.length && porchLightSpots.length < 900; i += 4) {
    const b = REVERE_CITY.buildings[i];
    const arch = b.a ?? 3;
    if (arch !== 2 && arch !== 3 && arch !== 4 && arch !== 7) continue;
    if (!b.ob || b.f === undefined) continue;
    if (isHeroLandmarkFootprint(b)) continue;
    const [cx, cz, ux, uz, halfLen, halfWid] = b.ob;
    const faceX = Math.sin(b.f);
    const faceZ = -Math.cos(b.f);
    // Project front wall distance along street-facing normal
    const dotU = Math.abs(faceX * ux + faceZ * uz);
    const frontDist = dotU > 0.7 ? halfLen : halfWid;
    const px = cx + faceX * (frontDist + 0.16);
    const pz = cz + faceZ * (frontDist + 0.16);
    const elev = getFootprintElevationRange(b.p);
    const baseY = elev.avgY + (elev.maxY - elev.avgY) * 0.45;
    porchLightSpots.push({
      x: px,
      y: baseY + Math.min(2.65, Math.max(2.1, b.h * 0.42)),
      z: pz,
    });
  }

  const porchLightMat = new THREE.MeshBasicMaterial({
    color: 0xffd28c,
    toneMapped: false,
  });
  // A group of their own, since each chunk's own visibility follows the distance to the player
  const porchLights = new THREE.Group();
  parent.add(porchLights);
  if (porchLightSpots.length > 0) {
    const sconceGeom = new THREE.SphereGeometry(0.14, 6, 5);
    buildChunkedInstancedMesh(
      sconceGeom,
      porchLightMat,
      porchLightSpots,
      porchLights,
      chunkMgr,
      { chunkSize: 260, maxDist: 210 }
    );
  }

  const setTimeOfDay = (time: 'day' | 'golden' | 'night') => {
    if (time === 'night') {
      porchLightMat.color.setRGB(2.1, 1.48, 0.72);
      wetSandMat.color.setHex(0x2d2822);
    } else if (time === 'golden') {
      porchLightMat.color.setRGB(1.55, 1.08, 0.56);
      wetSandMat.color.setHex(0x7c634b);
    } else {
      porchLightMat.color.setRGB(0.68, 0.66, 0.62);
      wetSandMat.color.setHex(0x75614a);
    }
    porchLights.visible = time !== 'day';
  };

  setTimeOfDay('golden');
  return { setTimeOfDay };
}
