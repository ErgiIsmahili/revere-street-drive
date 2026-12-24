import * as THREE from 'three';
import {
  REVERE_CITY,
  SIDEWALK_HEIGHT,
  getCoastXAtZ,
  getEffectiveRoadWidth,
  isOceanCoordinate,
} from '../data/revereCity';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import {
  buildChunkedInstancedMesh,
  InstancedPlacement,
  SpatialChunkManager,
  getChunkKey,
  getChunkCenter,
} from './spatialChunks';
import {
  createManholeCoverTexture,
  createStormDrainGrateTexture,
} from './textures';
import {
  getFootprintElevationRange,
  getTerrainHeight,
  getTerrainPitchRoll,
} from '../data/elevation';
import { isHeroLandmarkFootprint } from './heroLandmarks';
import { hasStreetDetail } from './streetRegions';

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
          !collider.resolveCircle(tx, tz, 0.55).hit
        ) {
          const isGreen = rand() < 0.58;
          trashBarrelSpots.push({
            x: tx,
            y: getTerrainHeight(tx, tz) + SIDEWALK_HEIGHT,
            z: tz,
            ry: -roadHdg + (rand() - 0.5) * 0.35,
            colorHex: isGreen ? 0x1e5638 : 0x262c34,
          });
        }
      }

      accum += len;
    }
  }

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
  // 2. Sagging Catenary Overhead Power Lines Between Residential Wooden Utility Poles
  // ---------------------------------------------------------------------------
  const wireBuckets = new Map<string, number[]>();
  const WIRE_CHUNK = 260;

  const pushCatenarySpan = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    sag: number
  ) => {
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const key = getChunkKey(mx, mz, WIRE_CHUNK);
    let verts = wireBuckets.get(key);
    if (!verts) {
      verts = [];
      wireBuckets.set(key, verts);
    }
    const segs = 5;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const sag0 = 4 * t0 * (1 - t0) * sag;
      const sag1 = 4 * t1 * (1 - t1) * sag;
      verts.push(
        x0 + (x1 - x0) * t0,
        y0 + (y1 - y0) * t0 - sag0,
        z0 + (z1 - z0) * t0,
        x0 + (x1 - x0) * t1,
        y0 + (y1 - y0) * t1 - sag1,
        z0 + (z1 - z0) * t1
      );
    }
  };

  let poleCount = 0;
  for (const road of REVERE_CITY.roads) {
    if (road.t !== 2 || poleCount >= 520) continue;
    const pts = road.p;
    const halfW = getEffectiveRoadWidth(road) * 0.5;
    let accum = 0;
    const spacing = 48;
    const roadPoles: { x: number; z: number; rx: number; rz: number }[] = [];

    for (let i = 0; i < pts.length - 1 && poleCount < 520; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = halfW + 1.35;

      let d = spacing - (accum % spacing);
      while (d < len && poleCount < 520) {
        const t = d / len;
        const lx = ax + dx * t + nx * offset;
        const lz = az + dz * t + nz * offset;
        const isBeach = lx >= getCoastXAtZ(lz) - 115 && lz >= -1650 && lz <= 1650;
        if (
          !isBeach &&
          !hasStreetDetail(lx, lz) &&
          roadGrid.minCurbClearance(lx, lz) >= 0.65 &&
          !collider.resolveCircle(lx, lz, 0.6).hit
        ) {
          // Crossarm runs perpendicular to inward road vector (= parallel to road tangent)
          roadPoles.push({ x: lx, z: lz, rx: nx, rz: nz });
          poleCount++;
        }
        d += spacing;
      }
      accum += len;
    }

    for (let p = 0; p < roadPoles.length - 1; p++) {
      const p0 = roadPoles[p];
      const p1 = roadPoles[p + 1];
      const span = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      if (span < 12 || span > 62) continue;
      const sag = Math.min(1.15, span * 0.022);
      const base0 = getTerrainHeight(p0.x, p0.z) + SIDEWALK_HEIGHT - 0.14;
      const base1 = getTerrainHeight(p1.x, p1.z) + SIDEWALK_HEIGHT - 0.14;
      const topY0 = base0 + 8.15;
      const topY1 = base1 + 8.15;
      // Two upper primary phase wires on crossarm tips + one lower neutral/telecom cable
      for (const armOff of [-0.62, 0.62]) {
        pushCatenarySpan(
          p0.x + p0.rx * armOff,
          topY0,
          p0.z + p0.rz * armOff,
          p1.x + p1.rx * armOff,
          topY1,
          p1.z + p1.rz * armOff,
          sag
        );
      }
      pushCatenarySpan(
        p0.x,
        base0 + 6.4,
        p0.z,
        p1.x,
        base1 + 6.4,
        p1.z,
        sag * 1.18
      );
    }
  }

  if (wireBuckets.size > 0) {
    const wireMat = new THREE.LineBasicMaterial({
      color: 0x161a20,
      transparent: true,
      opacity: 0.72,
    });
    for (const [key, verts] of wireBuckets.entries()) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geom.computeBoundingSphere();
      const lines = new THREE.LineSegments(geom, wireMat);
      parent.add(lines);
      const [cx, cz] = getChunkCenter(key, WIRE_CHUNK);
      chunkMgr.register(lines, cx, cz, WIRE_CHUNK * 0.72, 220, 0);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Revere Beach Mirror-Reflective Wet-Sand Shoreline Strip
  // ---------------------------------------------------------------------------
  const wetPos: number[] = [];
  const wetNorm: number[] = [];
  const wetUv: number[] = [];
  const wetIdx: number[] = [];
  const zMin = -2900;
  const zMax = 2900;
  const wetSteps = 160;
  for (let i = 0; i <= wetSteps; i++) {
    const wz = zMin + ((zMax - zMin) * i) / wetSteps;
    const coastX = getCoastXAtZ(wz);
    const xInner = coastX - 10.5; // feathered dry-to-wet sand edge
    const xOuter = coastX + 4.5; // meets rolling ocean surf foam at sea level
    const yInner = Math.max(-0.08, getTerrainHeight(xInner, wz) + 0.032);
    const yOuter = Math.max(-0.11, getTerrainHeight(xOuter, wz) + 0.032);
    wetPos.push(xInner, yInner, wz, xOuter, yOuter, wz);
    wetNorm.push(0, 1, 0, 0, 1, 0);
    // World-scale UVs (~4m per repeat) so wet sand grain & ripples match dry sand cleanly
    wetUv.push(0, wz * 0.28, 3.8, wz * 0.28);
    if (i < wetSteps) {
      const b = i * 2;
      wetIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const wetGeom = new THREE.BufferGeometry();
  wetGeom.setAttribute('position', new THREE.Float32BufferAttribute(wetPos, 3));
  wetGeom.setAttribute('normal', new THREE.Float32BufferAttribute(wetNorm, 3));
  wetGeom.setAttribute('uv', new THREE.Float32BufferAttribute(wetUv, 2));
  wetGeom.setIndex(wetIdx);
  wetGeom.computeBoundingSphere();

  const wetLoader = new THREE.TextureLoader();
  const wetDiffTex = wetLoader.load('./assets/polyhaven/tex/sand_diff.jpg');
  wetDiffTex.wrapS = THREE.RepeatWrapping;
  wetDiffTex.wrapT = THREE.RepeatWrapping;
  wetDiffTex.colorSpace = THREE.SRGBColorSpace;
  wetDiffTex.anisotropy = 8;
  const wetNorTex = wetLoader.load('./assets/polyhaven/tex/sand_nor.jpg');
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
  grad.addColorStop(0.32, 'rgb(150,150,150)');
  grad.addColorStop(0.75, 'rgb(225,225,225)');
  grad.addColorStop(1.0, 'rgb(245,245,245)');
  wactx.fillStyle = grad;
  wactx.fillRect(0, 0, 64, 4);
  const wetAlphaTex = new THREE.CanvasTexture(wetAlphaCanvas);
  wetAlphaTex.wrapS = THREE.ClampToEdgeWrapping;
  wetAlphaTex.wrapT = THREE.RepeatWrapping;

  const wetSandMat = new THREE.MeshPhysicalMaterial({
    color: 0x7b6752,
    map: wetDiffTex,
    normalMap: wetNorTex,
    normalScale: new THREE.Vector2(0.45, 0.45),
    alphaMap: wetAlphaTex,
    roughness: 0.16,
    metalness: 0.14,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.45,
    transparent: true,
    opacity: 0.84,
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
  const porchMeshes: THREE.InstancedMesh[] = [];
  if (porchLightSpots.length > 0) {
    const sconceGeom = new THREE.SphereGeometry(0.14, 6, 5);
    const built = buildChunkedInstancedMesh(
      sconceGeom,
      porchLightMat,
      porchLightSpots,
      parent,
      chunkMgr,
      { chunkSize: 260, maxDist: 210 }
    );
    porchMeshes.push(...built);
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
    for (let i = 0; i < porchMeshes.length; i++) {
      porchMeshes[i].visible = time !== 'day';
    }
  };

  setTimeOfDay('golden');
  return { setTimeOfDay };
}
