import * as THREE from 'three';
import { REVERE_CITY, REVERE_LANDMARKS, BuildingData } from '../data/revereCity';
import {
  createBuildingFacadeTextures,
  createOceanNormalTexture,
  createRoadAsphaltTexture,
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

  /**
   * Resolves a car's bounding circle against nearby real Revere building polygons.
   */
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

          // Check distance to every polygon edge
          const pts = col.pts;
          const n = pts.length;
          let minEdgeDistSq = Infinity;
          let closestX = rx;
          let closestZ = rz;

          // Also ray-cast for point-inside-polygon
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
  // In XZ where +Z goes down, positive signed area means CW in standard XY.
  // We want outward wall normals facing away from the polygon interior.
  return area > 0 ? pts : [...pts].reverse();
}

function appendBuildingToBuffers(
  b: BuildingData,
  wallBuf: GeomBuffers,
  roofBuf: GeomBuffers
): void {
  const pts = ensureCCW(b.p);
  const n = pts.length;
  if (n < 3) return;
  const h = b.h;

  // Walls
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.25) continue;

    // Outward normal for CW-in-XZ polygon
    const nx = dz / segLen;
    const nz = -dx / segLen;

    const baseIdx = wallBuf.positions.length / 3;
    const uRepeat = segLen / 10.5;
    const vRepeat = h / 11.0;

    wallBuf.positions.push(
      a[0], 0, a[1],
      c[0], 0, c[1],
      c[0], h, c[1],
      a[0], h, a[1]
    );
    wallBuf.normals.push(
      nx, 0, nz,
      nx, 0, nz,
      nx, 0, nz,
      nx, 0, nz
    );
    wallBuf.uvs.push(
      0, 0,
      uRepeat, 0,
      uRepeat, vRepeat,
      0, vRepeat
    );
    wallBuf.indices.push(
      baseIdx, baseIdx + 1, baseIdx + 2,
      baseIdx, baseIdx + 2, baseIdx + 3
    );
  }

  // Roof triangulation
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const faces = THREE.ShapeUtils.triangulateShape(contour, []);
  const roofBase = roofBuf.positions.length / 3;
  for (const p of pts) {
    roofBuf.positions.push(p[0], h + 0.04, p[1]);
    roofBuf.normals.push(0, 1, 0);
    roofBuf.uvs.push(p[0] * 0.08, p[1] * 0.08);
  }
  for (const f of faces) {
    // Flip winding so normal points +Y
    roofBuf.indices.push(roofBase + f[0], roofBase + f[2], roofBase + f[1]);
  }
}

function buildMergedRoadsMesh(): THREE.Mesh {
  const buf = createBuffers();

  for (const road of REVERE_CITY.roads) {
    const pts = road.p;
    if (pts.length < 2) continue;
    const halfW = road.w * 0.5;
    const y = road.t === 0 ? 0.14 : road.t === 1 ? 0.12 : 0.09;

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

      const base = buf.positions.length / 3;
      const v0 = distAcc / 14;
      const v1 = (distAcc + len) / 14;
      distAcc += len;

      buf.positions.push(
        ax - px, y, az - pz,
        ax + px, y, az + pz,
        bx + px, y, bz + pz,
        bx - px, y, bz - pz
      );
      buf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      buf.uvs.push(0, v0, 1, v0, 1, v1, 0, v1);
      buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  const geom = finalizeGeometry(buf);
  const tex = createRoadAsphaltTexture();
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.9,
    metalness: 0.04,
    transparent: true,
    opacity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  return mesh;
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
    const spacing = road.t === 0 ? 55 : 42;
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
      const offset = road.w * 0.5 + 1.6;

      let d = spacing - (accum % spacing);
      while (d < len && lampPositions.length < 380) {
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
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x2a313a,
    roughness: 0.55,
    metalness: 0.6,
  });
  const poles = new THREE.InstancedMesh(poleGeom, poleMat, count);

  const bulbGeom = new THREE.SphereGeometry(0.38, 8, 8);
  const bulbs = new THREE.InstancedMesh(bulbGeom, lampGlowMaterial, count);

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
    for (let i = 0; i < count && spots.length < 240; i++) {
      const p = poly[Math.floor(rand() * poly.length)];
      const mix = 0.25 + rand() * 0.55;
      spots.push([
        cx + (p[0] - cx) * mix,
        cz + (p[1] - cz) * mix,
        0.75 + rand() * 0.65,
      ]);
    }
  }

  // Coastal trees along Revere Beach Promenade edge
  for (let z = -720; z <= 780 && spots.length < 300; z += 58) {
    spots.push([812 + (rand() - 0.5) * 8, z, 0.8 + rand() * 0.45]);
  }

  const count = spots.length;
  if (count === 0) return;

  const trunkGeom = new THREE.CylinderGeometry(0.22, 0.34, 3.0, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x564332, roughness: 0.95 });
  const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, count);

  const canopyGeom = new THREE.DodecahedronGeometry(2.6, 1);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x3b6b46, roughness: 0.88 });
  const canopies = new THREE.InstancedMesh(canopyGeom, canopyMat, count);

  const dummy = new THREE.Object3D();
  spots.forEach(([x, z, scale], i) => {
    dummy.position.set(x, 1.5 * scale, z);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 4.1 * scale, z);
    dummy.scale.set(scale * 1.15, scale * 1.0, scale * 1.15);
    dummy.updateMatrix();
    canopies.setMatrixAt(i, dummy.matrix);
  });

  parent.add(trunks, canopies);
}

function buildLandmarkBeacons(): THREE.Group {
  const group = new THREE.Group();
  const ringGeom = new THREE.TorusGeometry(4.5, 0.32, 10, 28);
  const beamGeom = new THREE.CylinderGeometry(0.35, 1.6, 46, 10, 1, true);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (const lm of REVERE_LANDMARKS) {
    const holder = new THREE.Group();
    holder.position.set(lm.x, 0, lm.z);

    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.6;

    const beam = new THREE.Mesh(beamGeom, beamMat);
    beam.position.y = 23;

    holder.add(ring, beam);
    group.add(holder);
  }
  return group;
}

function buildCheckpointGate(): THREE.Group {
  const group = new THREE.Group();
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(8.5, 0.55, 12, 36),
    new THREE.MeshBasicMaterial({
      color: 0xf5b942,
      transparent: true,
      opacity: 0.92,
    })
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
    new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
      transparent: true,
      opacity: 0.85,
    })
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

  onProgress?.(20, 'Loading real USGS aerial imagery of Revere…');

  // 1. Real Aerial Satellite Ground Plane aligned 1:1 with EPSG:3857 bbox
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
        // Fallback canvas if image fails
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
    new THREE.MeshStandardMaterial({
      map: aerialTex,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  aerialGround.rotation.x = -Math.PI / 2;
  aerialGround.receiveShadow = true;
  group.add(aerialGround);

  // Clean Vector Stylized Ground (visible in Clean Vector mode)
  const vectorGround = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldD),
    new THREE.MeshStandardMaterial({
      color: 0x202830,
      roughness: 0.95,
      metalness: 0.02,
    })
  );
  vectorGround.rotation.x = -Math.PI / 2;
  vectorGround.position.y = -0.02;
  vectorGround.visible = false;
  group.add(vectorGround);

  // Outer horizon skirt (western Greater Boston landmass + endless Atlantic Ocean east)
  const westSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(6500, 6500),
    new THREE.MeshStandardMaterial({ color: 0x2b3634, roughness: 1.0 })
  );
  westSkirt.rotation.x = -Math.PI / 2;
  westSkirt.position.set(-1600, -0.35, 0);
  group.add(westSkirt);

  const oceanTex = createOceanNormalTexture();
  oceanTex.repeat.set(36, 36);
  const oceanMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3800, 6500),
    new THREE.MeshStandardMaterial({
      color: 0x1a5e78,
      map: oceanTex,
      roughness: 0.25,
      metalness: 0.35,
      transparent: true,
      opacity: 0.88,
    })
  );
  oceanMesh.rotation.x = -Math.PI / 2;
  oceanMesh.position.set(worldW / 2 + 1890, -0.15, 0);
  group.add(oceanMesh);

  onProgress?.(48, 'Extruding 3,931 real Revere building footprints…');

  // 2. Merged 3D Buildings (6 style batches + 1 roof batch = 7 draw calls total!)
  const buildingsGroup = new THREE.Group();
  const wallBatches: GeomBuffers[] = Array.from({ length: 6 }, () => createBuffers());
  const roofBuf = createBuffers();
  const collider = new SpatialColliderGrid();

  for (const b of REVERE_CITY.buildings) {
    const styleIdx = Math.max(0, Math.min(5, b.s | 0));
    appendBuildingToBuffers(b, wallBatches[styleIdx], roofBuf);

    // Register spatial collider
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
      emissive: new THREE.Color(0xffcf82),
      emissiveMap,
      emissiveIntensity: 0.45,
      roughness: s === 0 ? 0.55 : 0.84,
      metalness: s === 0 ? 0.18 : 0.04,
    });
    buildingMaterials.push(mat);
    const mesh = new THREE.Mesh(finalizeGeometry(wallBatches[s]), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    buildingsGroup.add(mesh);
  }

  const roofMesh = new THREE.Mesh(
    finalizeGeometry(roofBuf),
    new THREE.MeshStandardMaterial({
      color: 0x4b5158,
      roughness: 0.92,
      metalness: 0.05,
    })
  );
  roofMesh.receiveShadow = true;
  buildingsGroup.add(roofMesh);
  group.add(buildingsGroup);

  onProgress?.(74, 'Laying Revere Beach Blvd, Broadway & Shirley Ave…');

  // 3. Merged Road Ribbons
  const roadsMesh = buildMergedRoadsMesh();
  group.add(roadsMesh);

  // 4. Coastal Streetlights & Park Trees
  const lampGlowMaterial = new THREE.MeshBasicMaterial({ color: 0xffd58a });
  buildStreetlights(group, lampGlowMaterial);
  buildParkTrees(group);

  // 5. Landmark Beacons & Checkpoint Gate
  const beaconsGroup = buildLandmarkBeacons();
  group.add(beaconsGroup);

  const checkpointMesh = buildCheckpointGate();
  group.add(checkpointMesh);

  onProgress?.(92, 'Tuning coastal lighting & car suspension…');

  const setMapLayer = (mode: MapLayerMode) => {
    const roadMat = roadsMesh.material as THREE.MeshStandardMaterial;
    if (mode === 'hybrid') {
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = true;
      roadMat.opacity = 0.62;
    } else if (mode === 'satellite') {
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = false;
    } else {
      aerialGround.visible = false;
      vectorGround.visible = true;
      roadsMesh.visible = true;
      roadMat.opacity = 0.96;
    }
  };

  const setTimeAtmosphere = (time: TimeOfDay) => {
    const emitLevel = time === 'night' ? 1.35 : time === 'golden' ? 0.42 : 0.05;
    for (const mat of buildingMaterials) {
      mat.emissiveIntensity = emitLevel;
    }
    lampGlowMaterial.color.setHex(
      time === 'night' ? 0xffe19c : time === 'golden' ? 0xffc978 : 0x9aa4ad
    );
    const aerialMat = aerialGround.material as THREE.MeshStandardMaterial;
    aerialMat.color.setHex(
      time === 'night' ? 0x6a7894 : time === 'golden' ? 0xffe9d2 : 0xffffff
    );
  };

  const update = (dt: number, elapsed: number) => {
    oceanTex.offset.x += dt * 0.04;
    oceanTex.offset.y += dt * 0.018;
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
