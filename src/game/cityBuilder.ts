import * as THREE from 'three';
import {
  REVERE_CITY,
  REVERE_LANDMARKS,
  BuildingData,
  snapToNearestRoad,
} from '../data/revereCity';
import {
  createBuildingFacadeTextures,
  createOceanNormalTexture,
  createRoadAsphaltTexture,
  createSidewalkTexture,
  createStorefrontSignTexture,
  createStripedAwningTexture,
} from './textures';
import aerialMapUrl from '../assets/revere-aerial.jpg';

export type MapLayerMode = 'hybrid' | 'satellite' | 'street';
export type TimeOfDay = 'golden' | 'day' | 'night';

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  pts: [number, number][];
}

export class SpatialColliderGrid {
  private cellSize = 32;
  private cells = new Map<string, BuildingCollider[]>();

  public add(col: BuildingCollider): void {
    const x0 = Math.floor(col.minX / this.cellSize);
    const x1 = Math.floor(col.maxX / this.cellSize);
    const z0 = Math.floor(col.minZ / this.cellSize);
    const z1 = Math.floor(col.maxZ / this.cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx},${cz}`;
        let list = this.cells.get(key);
        if (!list) {
          list = [];
          this.cells.set(key, list);
        }
        list.push(col);
      }
    }
  }

  public resolveCircle(
    x: number,
    z: number,
    radius: number
  ): { x: number; z: number; hit: boolean; nx: number; nz: number } {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let rx = x;
    let rz = z;
    let hit = false;
    let hitNx = 0;
    let hitNz = 0;
    const checked = new Set<BuildingCollider>();

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const col of list) {
          if (checked.has(col)) continue;
          checked.add(col);
          if (
            rx + radius < col.minX ||
            rx - radius > col.maxX ||
            rz + radius < col.minZ ||
            rz - radius > col.maxZ
          ) {
            continue;
          }

          const pts = col.pts;
          const n = pts.length;
          let minEdgeDistSq = Infinity;
          let closestX = rx;
          let closestZ = rz;
          let inside = false;

          for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = pts[i][0];
            const zi = pts[i][1];
            const xj = pts[j][0];
            const zj = pts[j][1];

            if (
              zi > rz !== zj > rz &&
              rx < ((xj - xi) * (rz - zi)) / (zj - zi + 1e-9) + xi
            ) {
              inside = !inside;
            }

            const ex = xj - xi;
            const ez = zj - zi;
            const lenSq = ex * ex + ez * ez;
            let t = 0;
            if (lenSq > 1e-6) {
              t = ((rx - xi) * ex + (rz - zi) * ez) / lenSq;
              if (t < 0) t = 0;
              else if (t > 1) t = 1;
            }
            const px = xi + t * ex;
            const pz = zi + t * ez;
            const dSq = (rx - px) * (rx - px) + (rz - pz) * (rz - pz);
            if (dSq < minEdgeDistSq) {
              minEdgeDistSq = dSq;
              closestX = px;
              closestZ = pz;
            }
          }

          if (inside || minEdgeDistSq < radius * radius) {
            const dist = Math.sqrt(minEdgeDistSq);
            let nx = 0;
            let nz = 0;
            if (dist > 1e-4) {
              nx = (rx - closestX) / dist;
              nz = (rz - closestZ) / dist;
              if (inside) {
                nx = -nx;
                nz = -nz;
              }
            } else {
              nx = 1;
              nz = 0;
            }
            const push = inside ? dist + radius : radius - dist;
            rx += nx * push;
            rz += nz * push;
            hit = true;
            hitNx = nx;
            hitNz = nz;
          }
        }
      }
    }

    return { x: rx, z: rz, hit, nx: hitNx, nz: hitNz };
  }
}

export interface CityWorld {
  group: THREE.Group;
  buildingsGroup: THREE.Group;
  roadsMesh: THREE.Mesh;
  sidewalksMesh: THREE.Mesh;
  aerialGround: THREE.Mesh;
  vectorGround: THREE.Mesh;
  oceanMesh: THREE.Mesh;
  beaconsGroup: THREE.Group;
  lampGlowMaterial: THREE.MeshBasicMaterial;
  buildingMaterials: THREE.MeshStandardMaterial[];
  collider: SpatialColliderGrid;
  checkpointMesh: THREE.Group;
  setMapLayer: (mode: MapLayerMode) => void;
  setTimeAtmosphere: (time: TimeOfDay) => void;
  update: (dt: number, elapsed: number) => void;
}

interface GeomBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function createBuffers(): GeomBuffers {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function finalizeGeometry(buf: GeomBuffers): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geom.setIndex(buf.indices);
  geom.computeBoundingSphere();
  return geom;
}

function ensureCCW(pts: [number, number][]): [number, number][] {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area > 0 ? pts : [...pts].reverse();
}

function appendBoxToBuf(
  buf: GeomBuffers,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number
): void {
  const x0 = cx - w * 0.5;
  const x1 = cx + w * 0.5;
  const y0 = cy;
  const y1 = cy + h;
  const z0 = cz - d * 0.5;
  const z1 = cz + d * 0.5;

  const faces: [number[], number[]][] = [
    [[x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0], [0, 1, 0]],
    [[x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1], [0, 0, 1]],
    [[x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0], [0, 0, -1]],
    [[x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1], [1, 0, 0]],
    [[x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0], [-1, 0, 0]],
  ];

  for (const [verts, norm] of faces) {
    const base = buf.positions.length / 3;
    buf.positions.push(...verts);
    for (let k = 0; k < 4; k++) {
      buf.normals.push(norm[0], norm[1], norm[2]);
    }
    buf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function appendBuildingToBuffers(
  b: BuildingData,
  wallBuf: GeomBuffers,
  flatRoofBuf: GeomBuffers,
  pitchedRoofBuf: GeomBuffers
): void {
  const pts = ensureCCW(b.p);
  const n = pts.length;
  if (n < 3) return;
  const h = b.h;
  const isStorefrontStyle = b.s === 0 || b.s === 1;

  // Compute centroid & span for pitched roof vs rooftop penthouse
  let cx = 0;
  let cz = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    cx += p[0];
    cz += p[1];
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  }
  cx /= n;
  cz /= n;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  // Walls: anchor v=0 at ground so storefront band sits right on the sidewalk!
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.25) continue;

    const nx = dz / segLen;
    const nz = -dx / segLen;
    const baseIdx = wallBuf.positions.length / 3;
    const uRepeat = Math.max(1, Math.round(segLen / 11.5));
    // For storefront styles (0, 1), fit 1 full texture cycle per ~14m so bottom 28% (~4m) is always ground retail
    const vTop = isStorefrontStyle ? Math.max(0.85, Math.min(2.0, h / 14.5)) : h / 11.0;

    wallBuf.positions.push(
      a[0], 0, a[1],
      c[0], 0, c[1],
      c[0], h, c[1],
      a[0], h, a[1]
    );
    wallBuf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    wallBuf.uvs.push(0, 0, uRepeat, 0, uRepeat, vTop, 0, vTop);
    wallBuf.indices.push(
      baseIdx, baseIdx + 1, baseIdx + 2,
      baseIdx, baseIdx + 2, baseIdx + 3
    );
  }

  // Pitched New England shingled roofs on compact residential buildings!
  const usePitched = b.s >= 3 && n <= 8 && h <= 11.5 && spanX < 24 && spanZ < 24;
  if (usePitched) {
    const peakH = h + Math.min(3.2, Math.max(1.5, Math.min(spanX, spanZ) * 0.22));
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % n];
      const base = pitchedRoofBuf.positions.length / 3;
      const ax = c[0] - a[0];
      const az = c[1] - a[1];
      const bx = cx - a[0];
      const by = peakH - h;
      const bz = cz - a[1];
      // Outward roof slope normal
      let rnx = -(az * by);
      let rny = ax * bz - az * bx;
      let rnz = ax * by;
      const rl = Math.hypot(rnx, rny, rnz) || 1;
      if (rny < 0) {
        rnx = -rnx;
        rny = -rny;
        rnz = -rnz;
      }
      rnx /= rl;
      rny /= rl;
      rnz /= rl;

      pitchedRoofBuf.positions.push(
        a[0], h, a[1],
        c[0], h, c[1],
        cx, peakH, cz
      );
      pitchedRoofBuf.normals.push(rnx, rny, rnz, rnx, rny, rnz, rnx, rny, rnz);
      pitchedRoofBuf.uvs.push(0, 0, 1, 0, 0.5, 1);
      pitchedRoofBuf.indices.push(base, base + 2, base + 1);
    }
  } else {
    // Flat architectural roof + mechanical penthouse on larger commercial/tower buildings
    const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const roofBase = flatRoofBuf.positions.length / 3;
    for (const p of pts) {
      flatRoofBuf.positions.push(p[0], h + 0.04, p[1]);
      flatRoofBuf.normals.push(0, 1, 0);
      flatRoofBuf.uvs.push(p[0] * 0.08, p[1] * 0.08);
    }
    for (const f of faces) {
      flatRoofBuf.indices.push(roofBase + f[0], roofBase + f[2], roofBase + f[1]);
    }
    if (h >= 12 && spanX > 14 && spanZ > 14) {
      appendBoxToBuf(
        flatRoofBuf,
        cx,
        h + 0.04,
        cz,
        Math.min(7, spanX * 0.34),
        Math.min(3.2, h * 0.14),
        Math.min(6, spanZ * 0.34)
      );
    }
  }
}

function buildRoadsAndSidewalks(): { roadsMesh: THREE.Mesh; sidewalksMesh: THREE.Mesh } {
  const roadBuf = createBuffers();
  const walkBuf = createBuffers();

  for (const road of REVERE_CITY.roads) {
    const pts = road.p;
    if (pts.length < 2) continue;
    const halfW = road.w * 0.5;
    const y = road.t === 0 ? 0.14 : road.t === 1 ? 0.12 : 0.09;
    const addSidewalk = road.t <= 1;
    const walkHalfW = halfW + 2.6;

    let distAcc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;

      const px = (-dz / len) * halfW;
      const pz = (dx / len) * halfW;
      const base = roadBuf.positions.length / 3;
      const v0 = distAcc / 14;
      const v1 = (distAcc + len) / 14;
      distAcc += len;

      roadBuf.positions.push(
        ax - px, y, az - pz,
        ax + px, y, az + pz,
        bx + px, y, bz + pz,
        bx - px, y, bz - pz
      );
      roadBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      roadBuf.uvs.push(0, v0, 1, v0, 1, v1, 0, v1);
      roadBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);

      if (addSidewalk) {
        const wpx = (-dz / len) * walkHalfW;
        const wpz = (dx / len) * walkHalfW;
        const wb = walkBuf.positions.length / 3;
        walkBuf.positions.push(
          ax - wpx, 0.06, az - wpz,
          ax + wpx, 0.06, az + wpz,
          bx + wpx, 0.06, bz + wpz,
          bx - wpx, 0.06, bz - wpz
        );
        walkBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        walkBuf.uvs.push(0, v0 * 2, 2, v0 * 2, 2, v1 * 2, 0, v1 * 2);
        walkBuf.indices.push(wb, wb + 1, wb + 2, wb, wb + 2, wb + 3);
      }
    }
  }

  const roadsMesh = new THREE.Mesh(
    finalizeGeometry(roadBuf),
    new THREE.MeshStandardMaterial({
      map: createRoadAsphaltTexture(),
      roughness: 0.88,
      metalness: 0.05,
      transparent: true,
      opacity: 0.44,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  roadsMesh.receiveShadow = true;

  const sidewalksMesh = new THREE.Mesh(
    finalizeGeometry(walkBuf),
    new THREE.MeshStandardMaterial({
      map: createSidewalkTexture(),
      roughness: 0.94,
      metalness: 0.02,
      transparent: true,
      opacity: 0.52,
    })
  );
  sidewalksMesh.receiveShadow = true;

  return { roadsMesh, sidewalksMesh };
}

/**
 * Mounts realistic 3D illuminated storefront signboards & striped awnings
 * for actual Revere businesses & landmarks facing their nearest street!
 */
function buildRealRevereStorefronts(parent: THREE.Group): THREE.MeshBasicMaterial[] {
  const awningTex = createStripedAwningTexture();
  const awningGeom = new THREE.BoxGeometry(7.2, 0.16, 2.2);
  const signGeom = new THREE.PlaneGeometry(7.4, 1.85);
  const backingGeom = new THREE.BoxGeometry(7.6, 2.0, 0.22);
  const backingMat = new THREE.MeshStandardMaterial({ color: 0x1a1f26, roughness: 0.6 });
  const signMats: THREE.MeshBasicMaterial[] = [];

  for (const poi of REVERE_CITY.pois) {
    const snapped = snapToNearestRoad(poi.x, poi.z, false);
    const dx = snapped.x - poi.x;
    const dz = snapped.z - poi.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 2 || dist > 65) continue;

    // Place signboard & awning along the street-facing edge of the storefront
    const ux = dx / dist;
    const uz = dz / dist;
    const pullFromRoad = Math.min(dist, 9.5);
    const sx = snapped.x - ux * pullFromRoad;
    const sz = snapped.z - uz * pullFromRoad;
    const faceAngle = Math.atan2(ux, uz);

    const { map, awningColor } = createStorefrontSignTexture(poi.name, poi.kind);
    const signMat = new THREE.MeshBasicMaterial({ map });
    signMats.push(signMat);

    const holder = new THREE.Group();
    holder.position.set(sx, 0, sz);
    holder.rotation.y = faceAngle;

    // Backlit signboard fascia at street level (y = 4.4m)
    const box = new THREE.Mesh(backingGeom, backingMat);
    box.position.set(0, 4.45, 0);
    const faceFront = new THREE.Mesh(signGeom, signMat);
    faceFront.position.set(0, 4.45, 0.13);
    const faceBack = new THREE.Mesh(signGeom, signMat);
    faceBack.position.set(0, 4.45, -0.13);
    faceBack.rotation.y = Math.PI;
    holder.add(box, faceFront, faceBack);

    // Striped fabric storefront awning tilted over the sidewalk
    const awningMat = new THREE.MeshStandardMaterial({
      color: awningColor,
      map: awningTex,
      roughness: 0.85,
    });
    const awning = new THREE.Mesh(awningGeom, awningMat);
    awning.position.set(0, 3.15, 0.95);
    awning.rotation.x = 0.34;
    awning.castShadow = true;
    holder.add(awning);

    // Sleek support posts flanking the entrance
    const postGeom = new THREE.CylinderGeometry(0.08, 0.09, 3.4, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x262c34, metalness: 0.5 });
    for (const side of [-3.5, 3.5]) {
      const post = new THREE.Mesh(postGeom, postMat);
      post.position.set(side, 1.7, 0);
      holder.add(post);
    }

    parent.add(holder);
  }

  return signMats;
}

/**
 * Handcrafted iconic Revere Beach arched colonnade pavilions & seawall promenade
 * positioned along real Revere Beach Boulevard!
 */
function buildRevereBeachPavilions(parent: THREE.Group): void {
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x9b4636, roughness: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xc9bfa8, roughness: 0.75 });

  // 4 historic Revere Beach pavilion locations along the real shoreline
  const pavilionSpots: [number, number, number][] = [
    [820, 620, 0.16],
    [814, 330, 0.04],
    [844, -35, -0.14],
    [932, -415, -0.26],
  ];

  for (const [px, pz, rotY] of pavilionSpots) {
    const pav = new THREE.Group();
    pav.position.set(px, 0, pz);
    pav.rotation.y = rotY;

    // Raised stone deck overlooking Massachusetts Bay
    const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.65, 28), stoneMat);
    deck.position.y = 0.32;
    deck.receiveShadow = true;
    pav.add(deck);

    // Colonnade pillars
    const colGeom = new THREE.CylinderGeometry(0.32, 0.38, 4.4, 8);
    for (let z = -11; z <= 11; z += 4.4) {
      for (const x of [-4.0, 4.0]) {
        const col = new THREE.Mesh(colGeom, stoneMat);
        col.position.set(x, 2.75, z);
        col.castShadow = true;
        pav.add(col);
      }
    }

    // Frieze entablature & iconic coastal terracotta pitched roof
    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.7, 25.5), trimMat);
    beam.position.y = 5.1;
    pav.add(beam);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.6, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.0, 1.0, 2.65);
    roof.position.y = 6.7;
    roof.castShadow = true;
    pav.add(roof);

    parent.add(pav);
  }

  // MBTA Blue Line twin rails + Wonderland & Revere Beach station canopies
  const railBuf = createBuffers();
  for (const seg of REVERE_CITY.railways) {
    for (let i = 0; i < seg.length - 1; i++) {
      const a = seg[i];
      const b = seg[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const px = (-dz / len) * 1.4;
      const pz = (dx / len) * 1.4;
      const base = railBuf.positions.length / 3;
      railBuf.positions.push(
        a[0] - px, 0.16, a[1] - pz,
        a[0] + px, 0.16, a[1] + pz,
        b[0] + px, 0.16, b[1] + pz,
        b[0] - px, 0.16, b[1] - pz
      );
      railBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      railBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      railBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  if (railBuf.indices.length > 0) {
    const rails = new THREE.Mesh(
      finalizeGeometry(railBuf),
      new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.5, metalness: 0.65 })
    );
    parent.add(rails);
  }

  // MBTA Blue Line Station Canopies (Wonderland & Revere Beach)
  const mbtaBlue = new THREE.MeshStandardMaterial({ color: 0x003da5, roughness: 0.4 });
  const stationSteel = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.45, metalness: 0.5 });
  for (const [sx, sz, rot] of [
    [746, -276, -0.18],
    [675, 355, 0.08],
  ]) {
    const canopy = new THREE.Group();
    canopy.position.set(sx, 0, sz);
    canopy.rotation.y = rot;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(10, 0.45, 34), stationSteel);
    roof.position.y = 5.4;
    const band = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.55, 34.2), mbtaBlue);
    band.position.y = 5.05;
    canopy.add(roof, band);
    for (let z = -12; z <= 12; z += 8) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.2, 0.45), stationSteel);
      pillar.position.set(0, 2.6, z);
      canopy.add(pillar);
    }
    parent.add(canopy);
  }
}

/**
 * Places live-cycling 3D traffic signals & crisp painted crosswalks at key Revere intersections.
 */
function buildIntersections(parent: THREE.Group): {
  redMat: THREE.MeshBasicMaterial;
  yellowMat: THREE.MeshBasicMaterial;
  greenMat: THREE.MeshBasicMaterial;
} {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a313a, metalness: 0.65, roughness: 0.4 });
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x181c20, roughness: 0.7 });
  const redMat = new THREE.MeshBasicMaterial({ color: 0x3f0a0a });
  const yellowMat = new THREE.MeshBasicMaterial({ color: 0x423007 });
  const greenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.85 });

  const spots = [
    [773, 415], // Revere Beach Blvd x Shirley Ave
    [776, 290], // Revere Beach Blvd mid
    [835, -245], // Wonderland Blvd
    [676, 405], // Shirley Ave x Revere Beach Station
    [-95, 185], // Bell Circle
    [-1055, 345], // Broadway x City Hall
    [-705, 318], // Beach St x Library
    [572, 383], // North Shore Rd x Shirley Ave
  ];

  for (const [ix, iz] of spots) {
    const snapped = snapToNearestRoad(ix, iz, true);
    const inter = new THREE.Group();
    inter.position.set(snapped.x, 0, snapped.z);
    inter.rotation.y = -snapped.heading;

    // White zebra crosswalk stripes across the street
    for (let s = -4.2; s <= 4.2; s += 1.4) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 3.2), stripeMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(s, 0.17, 5.5);
      inter.add(stripe);
    }

    // Cantilevered traffic signal mast
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6.4, 8), poleMat);
    mast.position.set(6.2, 3.2, 3.2);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 6.4, 8), poleMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(3.2, 6.1, 3.2);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.5, 0.45), boxMat);
    housing.position.set(0.8, 5.75, 3.2);

    const bulbGeom = new THREE.SphereGeometry(0.16, 8, 8);
    const rLamp = new THREE.Mesh(bulbGeom, redMat);
    rLamp.position.set(0.8, 6.22, 3.44);
    const yLamp = new THREE.Mesh(bulbGeom, yellowMat);
    yLamp.position.set(0.8, 5.75, 3.44);
    const gLamp = new THREE.Mesh(bulbGeom, greenMat);
    gLamp.position.set(0.8, 5.28, 3.44);

    inter.add(mast, arm, housing, rLamp, yLamp, gLamp);
    parent.add(inter);
  }

  return { redMat, yellowMat, greenMat };
}

/**
 * Adds ~110 instanced curbside parked cars along Revere Beach Blvd, Broadway, and Shirley Ave.
 */
function buildParkedCars(parent: THREE.Group): void {
  const spots: [number, number, number][] = [];
  for (const road of REVERE_CITY.roads) {
    if (road.t > 1) continue;
    const pts = road.p;
    for (let i = 0; i < pts.length - 1 && spots.length < 110; i += 2) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 16) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = road.w * 0.5 + 0.55;
      const side = spots.length % 2 === 0 ? 1 : -1;
      spots.push([
        (a[0] + b[0]) * 0.5 + nx * offset * side,
        (a[1] + b[1]) * 0.5 + nz * offset * side,
        Math.atan2(dx, -dz),
      ]);
    }
  }

  const count = spots.length;
  if (count === 0) return;

  const bodyGeom = new THREE.BoxGeometry(1.85, 0.72, 4.1);
  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.35 });
  const bodies = new THREE.InstancedMesh(bodyGeom, bodyMat, count);

  const cabinGeom = new THREE.BoxGeometry(1.56, 0.52, 2.0);
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: 0.18, metalness: 0.75 });
  const cabins = new THREE.InstancedMesh(cabinGeom, cabinMat, count);

  const palette = [0x3b4856, 0xcbd5e1, 0x1e293b, 0x7f1d1d, 0x264653, 0xe2e8f0, 0x475569];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  spots.forEach(([x, z, ang], i) => {
    dummy.position.set(x, 0.58, z);
    dummy.rotation.set(0, -ang, 0);
    dummy.updateMatrix();
    bodies.setMatrixAt(i, dummy.matrix);
    col.setHex(palette[i % palette.length]);
    bodies.setColorAt(i, col);

    dummy.position.set(x, 1.18, z);
    dummy.updateMatrix();
    cabins.setMatrixAt(i, dummy.matrix);
  });

  bodies.instanceMatrix.needsUpdate = true;
  if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  cabins.instanceMatrix.needsUpdate = true;
  parent.add(bodies, cabins);
}

function buildStreetlights(
  parent: THREE.Group,
  lampGlowMaterial: THREE.MeshBasicMaterial
): void {
  const lampPositions: [number, number, number][] = [];
  for (const road of REVERE_CITY.roads) {
    if (road.t > 1) continue;
    const pts = road.p;
    let accum = 0;
    const spacing = road.t === 0 ? 52 : 38;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = road.w * 0.5 + 2.0;

      let d = spacing - (accum % spacing);
      while (d < len && lampPositions.length < 400) {
        const t = d / len;
        const side = lampPositions.length % 2 === 0 ? 1 : -1;
        lampPositions.push([
          ax + dx * t + nx * offset * side,
          az + dz * t + nz * offset * side,
          Math.atan2(dx, -dz),
        ]);
        d += spacing;
      }
      accum += len;
    }
  }

  const count = lampPositions.length;
  if (count === 0) return;

  const poleGeom = new THREE.CylinderGeometry(0.1, 0.15, 7.2, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.55, metalness: 0.65 });
  const poles = new THREE.InstancedMesh(poleGeom, poleMat, count);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4, 8, 8), lampGlowMaterial, count);

  const dummy = new THREE.Object3D();
  lampPositions.forEach(([x, z, ang], i) => {
    dummy.position.set(x, 3.6, z);
    dummy.rotation.set(0, ang, 0);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 7.25, z);
    dummy.updateMatrix();
    bulbs.setMatrixAt(i, dummy.matrix);
  });

  poles.instanceMatrix.needsUpdate = true;
  bulbs.instanceMatrix.needsUpdate = true;
  parent.add(poles, bulbs);
}

function buildParkTrees(parent: THREE.Group): void {
  const spots: [number, number, number][] = [];
  let seed = 9001;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (const poly of REVERE_CITY.parks) {
    if (poly.length < 3) continue;
    let cx = 0;
    let cz = 0;
    for (const p of poly) {
      cx += p[0];
      cz += p[1];
    }
    cx /= poly.length;
    cz /= poly.length;
    const count = Math.min(6, Math.max(2, Math.floor(poly.length / 3)));
    for (let i = 0; i < count && spots.length < 250; i++) {
      const p = poly[Math.floor(rand() * poly.length)];
      const mix = 0.25 + rand() * 0.55;
      spots.push([cx + (p[0] - cx) * mix, cz + (p[1] - cz) * mix, 0.78 + rand() * 0.65]);
    }
  }

  for (let z = -720; z <= 780 && spots.length < 310; z += 56) {
    spots.push([806 + (rand() - 0.5) * 6, z, 0.8 + rand() * 0.4]);
  }

  const count = spots.length;
  if (count === 0) return;

  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.34, 3.0, 6),
    new THREE.MeshStandardMaterial({ color: 0x544030, roughness: 0.95 }),
    count
  );
  const canopies = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(2.6, 1),
    new THREE.MeshStandardMaterial({ color: 0x3b6c46, roughness: 0.86 }),
    count
  );

  const dummy = new THREE.Object3D();
  spots.forEach(([x, z, scale], i) => {
    dummy.position.set(x, 1.5 * scale, z);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 4.15 * scale, z);
    dummy.scale.set(scale * 1.15, scale, scale * 1.15);
    dummy.updateMatrix();
    canopies.setMatrixAt(i, dummy.matrix);
  });

  parent.add(trunks, canopies);
}

function buildLandmarkBeacons(): THREE.Group {
  const group = new THREE.Group();
  const ringGeom = new THREE.TorusGeometry(4.5, 0.3, 10, 28);
  const beamGeom = new THREE.CylinderGeometry(0.3, 1.4, 42, 10, 1, true);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (const lm of REVERE_LANDMARKS) {
    const holder = new THREE.Group();
    holder.position.set(lm.x, 0, lm.z);
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.55;
    const beam = new THREE.Mesh(beamGeom, beamMat);
    beam.position.y = 21;
    holder.add(ring, beam);
    group.add(holder);
  }
  return group;
}

function buildCheckpointGate(): THREE.Group {
  const group = new THREE.Group();
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(8.5, 0.55, 12, 36),
    new THREE.MeshBasicMaterial({ color: 0xf5b942, transparent: true, opacity: 0.92 })
  );
  outerRing.rotation.x = Math.PI / 2;
  outerRing.position.y = 0.8;

  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 8.2, 42, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xf5b942,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  column.position.y = 21;

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(7.5, 0.4, 10, 32),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.85 })
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 9.5;

  group.add(outerRing, column, halo);
  group.visible = false;
  return group;
}

export async function buildRevereWorld(
  renderer: THREE.WebGLRenderer,
  onProgress?: (pct: number, label: string) => void
): Promise<CityWorld> {
  const group = new THREE.Group();
  const { worldW, worldD } = REVERE_CITY.meta;

  onProgress?.(18, 'Loading ultra-HD 2023 MassGIS aerial orthophotos…');

  const loader = new THREE.TextureLoader();
  const aerialTex = await new Promise<THREE.Texture>((resolve) => {
    loader.load(
      aerialMapUrl,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        resolve(tex);
      },
      undefined,
      () => {
        const c = document.createElement('canvas');
        c.width = 4;
        c.height = 4;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#36423a';
        ctx.fillRect(0, 0, 4, 4);
        resolve(new THREE.CanvasTexture(c));
      }
    );
  });

  const aerialGround = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldD),
    new THREE.MeshStandardMaterial({ map: aerialTex, roughness: 0.94, metalness: 0.02 })
  );
  aerialGround.rotation.x = -Math.PI / 2;
  aerialGround.receiveShadow = true;
  group.add(aerialGround);

  const vectorGround = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldD),
    new THREE.MeshStandardMaterial({ color: 0x202830, roughness: 0.95, metalness: 0.02 })
  );
  vectorGround.rotation.x = -Math.PI / 2;
  vectorGround.position.y = -0.02;
  vectorGround.visible = false;
  group.add(vectorGround);

  const westSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(6500, 6500),
    new THREE.MeshStandardMaterial({ color: 0x2b3634, roughness: 1.0 })
  );
  westSkirt.rotation.x = -Math.PI / 2;
  westSkirt.position.set(-1600, -0.35, 0);
  group.add(westSkirt);

  const oceanTex = createOceanNormalTexture();
  oceanTex.repeat.set(38, 38);
  const oceanMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3800, 6500),
    new THREE.MeshStandardMaterial({
      color: 0x1a5e78,
      map: oceanTex,
      roughness: 0.22,
      metalness: 0.38,
      transparent: true,
      opacity: 0.88,
    })
  );
  oceanMesh.rotation.x = -Math.PI / 2;
  oceanMesh.position.set(worldW / 2 + 1890, -0.15, 0);
  group.add(oceanMesh);

  onProgress?.(44, 'Constructing 3,931 Revere storefronts & New England roofs…');

  const buildingsGroup = new THREE.Group();
  const wallBatches: GeomBuffers[] = Array.from({ length: 6 }, () => createBuffers());
  const flatRoofBuf = createBuffers();
  const pitchedRoofBuf = createBuffers();
  const collider = new SpatialColliderGrid();

  for (const b of REVERE_CITY.buildings) {
    const styleIdx = Math.max(0, Math.min(5, b.s | 0));
    appendBuildingToBuffers(b, wallBatches[styleIdx], flatRoofBuf, pitchedRoofBuf);

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of b.p) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    collider.add({ minX, maxX, minZ, maxZ, pts: b.p });
  }

  const buildingMaterials: THREE.MeshStandardMaterial[] = [];
  for (let s = 0; s < 6; s++) {
    if (wallBatches[s].indices.length === 0) continue;
    const { map, emissiveMap } = createBuildingFacadeTextures(s);
    const mat = new THREE.MeshStandardMaterial({
      map,
      emissive: new THREE.Color(0xffd088),
      emissiveMap,
      emissiveIntensity: 0.5,
      roughness: s === 0 ? 0.45 : 0.82,
      metalness: s === 0 ? 0.25 : 0.04,
    });
    buildingMaterials.push(mat);
    const mesh = new THREE.Mesh(finalizeGeometry(wallBatches[s]), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    buildingsGroup.add(mesh);
  }

  const flatRoofMesh = new THREE.Mesh(
    finalizeGeometry(flatRoofBuf),
    new THREE.MeshStandardMaterial({ color: 0x4c525a, roughness: 0.92, metalness: 0.06 })
  );
  flatRoofMesh.receiveShadow = true;
  buildingsGroup.add(flatRoofMesh);

  if (pitchedRoofBuf.indices.length > 0) {
    const pitchedRoofMesh = new THREE.Mesh(
      finalizeGeometry(pitchedRoofBuf),
      new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.92, metalness: 0.05 })
    );
    pitchedRoofMesh.castShadow = true;
    pitchedRoofMesh.receiveShadow = true;
    buildingsGroup.add(pitchedRoofMesh);
  }

  group.add(buildingsGroup);

  onProgress?.(68, 'Mounting real Revere business signs, awnings & Beach pavilions…');

  const { roadsMesh, sidewalksMesh } = buildRoadsAndSidewalks();
  group.add(sidewalksMesh, roadsMesh);

  buildRealRevereStorefronts(buildingsGroup);
  buildRevereBeachPavilions(group);
  const trafficSignals = buildIntersections(group);
  buildParkedCars(group);

  const lampGlowMaterial = new THREE.MeshBasicMaterial({ color: 0xffd58a });
  buildStreetlights(group, lampGlowMaterial);
  buildParkTrees(group);

  const beaconsGroup = buildLandmarkBeacons();
  group.add(beaconsGroup);

  const checkpointMesh = buildCheckpointGate();
  group.add(checkpointMesh);

  onProgress?.(90, 'Spawning Revere traffic & coastal atmosphere…');

  const setMapLayer = (mode: MapLayerMode) => {
    const roadMat = roadsMesh.material as THREE.MeshStandardMaterial;
    const walkMat = sidewalksMesh.material as THREE.MeshStandardMaterial;
    if (mode === 'hybrid') {
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = true;
      sidewalksMesh.visible = true;
      roadMat.opacity = 0.44;
      walkMat.opacity = 0.5;
    } else if (mode === 'satellite') {
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = false;
      sidewalksMesh.visible = false;
    } else {
      aerialGround.visible = false;
      vectorGround.visible = true;
      roadsMesh.visible = true;
      sidewalksMesh.visible = true;
      roadMat.opacity = 0.96;
      walkMat.opacity = 0.9;
    }
  };

  const setTimeAtmosphere = (time: TimeOfDay) => {
    const emitLevel = time === 'night' ? 1.45 : time === 'golden' ? 0.52 : 0.1;
    for (const mat of buildingMaterials) {
      mat.emissiveIntensity = emitLevel;
    }
    lampGlowMaterial.color.setHex(
      time === 'night' ? 0xffe49e : time === 'golden' ? 0xffcb7a : 0x9aa4ad
    );
    const aerialMat = aerialGround.material as THREE.MeshStandardMaterial;
    aerialMat.color.setHex(
      time === 'night' ? 0x62728e : time === 'golden' ? 0xffead4 : 0xffffff
    );
  };

  const update = (dt: number, elapsed: number) => {
    oceanTex.offset.x += dt * 0.04;
    oceanTex.offset.y += dt * 0.018;

    // Live traffic light cycling every 10 seconds
    const cycle = elapsed % 10;
    trafficSignals.greenMat.color.setHex(cycle < 5.5 ? 0x22c55e : 0x0d2b18);
    trafficSignals.yellowMat.color.setHex(cycle >= 5.5 && cycle < 7.2 ? 0xfacc15 : 0x332707);
    trafficSignals.redMat.color.setHex(cycle >= 7.2 ? 0xef4444 : 0x3b0d0d);

    if (checkpointMesh.visible) {
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.07;
      checkpointMesh.scale.set(pulse, 1, pulse);
      checkpointMesh.children[2].position.y = 8.5 + Math.sin(elapsed * 3.0) * 1.4;
    }
  };

  setMapLayer('hybrid');
  setTimeAtmosphere('golden');

  return {
    group,
    buildingsGroup,
    roadsMesh,
    sidewalksMesh,
    aerialGround,
    vectorGround,
    oceanMesh,
    beaconsGroup,
    lampGlowMaterial,
    buildingMaterials,
    collider,
    checkpointMesh,
    setMapLayer,
    setTimeAtmosphere,
    update,
  };
}
