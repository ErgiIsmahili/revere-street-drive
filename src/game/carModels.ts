import * as THREE from 'three';
import type { CarView } from './cameraRig';

export type CarModelId =
  | 'porsche911'
  | 'amggt'
  | 'mclarenp1'
  | 'aventador'
  | 'ferrari458'
  | 'camry'
  | 'supra'
  | 'cruiser'
  | 'chevyvan'
  | 'bmwx5'
  | 'motorcycle'
  | 'bicycle'
  | 'shelbygt500'
  | 'jaguarftype'
  | 'yangwangu9';

export interface BodyDef {
  id: CarModelId;
  length: number;
  width: number;
  wheelR: number;
  wheelFracs: [number, number];
  headY: number;
  tailY: number;
  exhaustY: number;
  /** Where exhaust pipes end that are not one on each side at the back: [y, z, how far up they point], from the road. */
  pipes?: readonly (readonly [y: number, z: number, up: number])[];
  /** How much of the usual red glow the rear lamps throw. Less where white paint around a deep plate would turn pink. */
  tailGlow?: number;
  sportCalipers: boolean;
  centerExhaust: boolean;
  isTwoWheeler?: boolean;
  isBicycle?: boolean;
  /** How far the bars turn for each radian of CarController.steerAngle, which is worked out for the length of a car. */
  barTurn?: number;
  /** For those the usual camera places do not suit. */
  view?: CarView;
}

export interface CarMats {
  paint: THREE.Material;
  glass: THREE.Material;
  trim: THREE.Material;
  chrome: THREE.Material;
  head: THREE.Material;
  tail: THREE.Material;
}

export interface BuiltCar {
  wheels: { pivot: THREE.Group; tire: THREE.Object3D; front: boolean }[];
  roofY: number;
  frontZ: number;
  rearZ: number;
  exhaustY: number;
  headY: number;
  pedalCrank?: THREE.Group;
  pedals?: THREE.Object3D[];
}

export const CAR_BODIES: Record<CarModelId, BodyDef> = {
  ferrari458: {
    id: 'ferrari458',
    length: 4.58,
    width: 1.96,
    wheelR: 0.36,
    wheelFracs: [0.22, 0.81],
    headY: 0.68,
    tailY: 0.82,
    exhaustY: 0.34,
    sportCalipers: true,
    centerExhaust: true,
  },
  porsche911: {
    id: 'porsche911',
    length: 4.56,
    width: 1.92,
    wheelR: 0.345,
    wheelFracs: [0.22, 0.76],
    headY: 0.72,
    tailY: 0.82,
    exhaustY: 0.47,
    sportCalipers: true,
    centerExhaust: false, // 992 twin outer-inner sport oval tips
  },
  amggt: {
    id: 'amggt',
    length: 4.55,
    width: 1.96,
    wheelR: 0.348,
    wheelFracs: [0.2, 0.77],
    headY: 0.68,
    tailY: 0.82,
    exhaustY: 0.46,
    sportCalipers: true,
    centerExhaust: false,
  },
  mclarenp1: {
    id: 'mclarenp1',
    length: 4.65,
    width: 1.98,
    wheelR: 0.325,
    wheelFracs: [0.23, 0.8],
    headY: 0.62,
    tailY: 0.76,
    exhaustY: 0.74,
    sportCalipers: true,
    centerExhaust: true,
  },
  aventador: {
    id: 'aventador',
    length: 4.78,
    width: 2.04,
    wheelR: 0.345,
    wheelFracs: [0.24, 0.8],
    headY: 0.64,
    tailY: 0.8,
    exhaustY: 0.46,
    sportCalipers: true,
    centerExhaust: true,
  },
  camry: {
    id: 'camry',
    length: 4.92,
    width: 1.84,
    wheelR: 0.337,
    wheelFracs: [0.203, 0.777],
    headY: 0.68,
    tailY: 0.86,
    exhaustY: 0.34,
    sportCalipers: false,
    centerExhaust: false,
  },
  supra: {
    id: 'supra',
    length: 4.51,
    width: 1.81,
    wheelR: 0.334,
    wheelFracs: [0.212, 0.775],
    headY: 0.62,
    tailY: 0.73,
    exhaustY: 0.27,
    pipes: [[0.27, 2.2, 0]],
    tailGlow: 0.35,
    sportCalipers: true,
    centerExhaust: false,
  },
  cruiser: {
    id: 'cruiser',
    length: 4.92,
    width: 1.84,
    wheelR: 0.337,
    wheelFracs: [0.203, 0.777],
    headY: 0.68,
    tailY: 0.86,
    exhaustY: 0.34,
    sportCalipers: false,
    centerExhaust: false,
  },
  chevyvan: {
    id: 'chevyvan',
    length: 5.03,
    width: 2.0,
    wheelR: 0.357,
    wheelFracs: [0.142, 0.779],
    headY: 1.04,
    tailY: 0.97,
    exhaustY: 0.38,
    sportCalipers: false,
    centerExhaust: false,
    view: { back: 0.35, up: 0.45, nose: 2.45, hood: [1.98, 1.42], eyes: 2.2 },
  },
  bmwx5: {
    id: 'bmwx5',
    length: 4.95,
    width: 2.0,
    wheelR: 0.375,
    wheelFracs: [0.181, 0.786],
    headY: 0.86,
    tailY: 1.08,
    exhaustY: 0.33,
    sportCalipers: false,
    centerExhaust: false,
    view: { back: 0.2, up: 0.2, nose: 2.42, hood: [1.2, 1.34], eyes: 1.9 },
  },
  motorcycle: {
    id: 'motorcycle',
    length: 2.12,
    width: 0.82,
    wheelR: 0.307,
    wheelFracs: [0.1514, 0.8486],
    headY: 0.75,
    tailY: 0.92,
    exhaustY: 0.42,
    pipes: [[0.46, 0.536, 0.587], [0.39, 0.591, 0.587]],
    sportCalipers: true,
    centerExhaust: false,
    isTwoWheeler: true,
    barTurn: 0.6,
  },
  bicycle: {
    id: 'bicycle',
    length: 1.77,
    width: 0.7,
    wheelR: 0.335,
    wheelFracs: [0.189, 0.811],
    headY: 0.73,
    tailY: 0.45,
    exhaustY: 0.35,
    sportCalipers: false,
    centerExhaust: false,
    isTwoWheeler: true,
    isBicycle: true,
    barTurn: 0.55,
  },
  shelbygt500: {
    id: 'shelbygt500',
    length: 4.81,
    width: 1.95,
    wheelR: 0.348,
    wheelFracs: [0.199, 0.768],
    headY: 0.69,
    tailY: 0.83,
    exhaustY: 0.47,
    tailGlow: 0.45,
    sportCalipers: true,
    centerExhaust: false,
  },
  jaguarftype: {
    id: 'jaguarftype',
    length: 4.48,
    width: 1.92,
    wheelR: 0.352,
    wheelFracs: [0.212, 0.795],
    headY: 0.71,
    tailY: 0.78,
    exhaustY: 0.51,
    tailGlow: 0.6,
    sportCalipers: true,
    centerExhaust: false,
  },
  yangwangu9: {
    id: 'yangwangu9',
    length: 4.966,
    width: 2.029,
    wheelR: 0.364,
    wheelFracs: [0.229, 0.813],
    headY: 0.62,
    tailY: 0.86,
    exhaustY: 0.3,
    pipes: [], // electric
    tailGlow: 0.6,
    sportCalipers: true,
    centerExhaust: false,
  },
};

/**
 * Longitudinal cross-section station for smooth 3D sculpted lofted car bodies.
 * zFrac: 0 = front nose (-L/2), 1 = rear tail (+L/2).
 */
interface LoftStation {
  zFrac: number;
  botY: number;    // lower sill / bumper height
  beltY: number;   // fender / shoulder line height
  topY: number;    // center hood / roof / deck height
  botW: number;    // half-width at rocker / lower bumper
  midW: number;    // max half-width at wheel arch / haunch
  beltW: number;   // half-width at shoulder line (tumblehome start)
  topW: number;    // half-width at roof / hood crown
  hoodDip?: number; // negative = dipped center frunk between raised 911 fenders!
}

/**
 * Builds a silky-smooth multi-station sculpted 3D car body shell with continuous vertex normals,
 * curved fenders, flared 911 rear haunches, rounded tumblehome greenhouse, and dipped frunk hood.
 */
function buildLoftedShell(stations: LoftStation[], length: number): THREE.BufferGeometry {
  // Smooth closed cross-section profile (u = 0..1 around perimeter: right-bottom -> right-side -> top -> left-side -> left-bottom)
  const ringPts = (s: LoftStation): [number, number][] => {
    const z = (s.zFrac - 0.5) * length;
    void z;
    const dip = s.hoodDip ?? 0;
    const midY = s.botY + (s.beltY - s.botY) * 0.52;
    const shY = s.beltY + (s.topY - s.beltY) * 0.35;
    const crY = s.topY;
    const crownCenterY = crY + dip;

    // 17 symmetric perimeter points from bottom-center -> right -> roof center -> left -> bottom-center
    return [
      [0, s.botY],
      [s.botW * 0.72, s.botY],
      [s.botW, s.botY + 0.05],
      [s.midW, midY],
      [s.beltW, s.beltY],
      [s.beltW * 0.78 + s.topW * 0.22, shY],
      [s.topW, crY - 0.03],
      [s.topW * 0.52, crY + dip * 0.25],
      [0, crownCenterY],
      [-s.topW * 0.52, crY + dip * 0.25],
      [-s.topW, crY - 0.03],
      [-(s.beltW * 0.78 + s.topW * 0.22), shY],
      [-s.beltW, s.beltY],
      [-s.midW, midY],
      [-s.botW, s.botY + 0.05],
      [-s.botW * 0.72, s.botY],
      [0, s.botY],
    ];
  };

  // Subdivide longitudinal stations smoothly via Catmull-Rom interpolation for organic curves
  const dense: LoftStation[] = [];
  const sub = 2;
  for (let i = 0; i < stations.length - 1; i++) {
    const s0 = stations[Math.max(0, i - 1)];
    const s1 = stations[i];
    const s2 = stations[i + 1];
    const s3 = stations[Math.min(stations.length - 1, i + 2)];
    const cr = (a: number, b: number, c: number, d: number, t: number) => {
      const t2 = t * t;
      const t3 = t2 * t;
      return (
        0.5 *
        (2 * b +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3)
      );
    };
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      dense.push({
        zFrac: THREE.MathUtils.lerp(s1.zFrac, s2.zFrac, t),
        botY: cr(s0.botY, s1.botY, s2.botY, s3.botY, t),
        beltY: cr(s0.beltY, s1.beltY, s2.beltY, s3.beltY, t),
        topY: cr(s0.topY, s1.topY, s2.topY, s3.topY, t),
        botW: Math.max(0.05, cr(s0.botW, s1.botW, s2.botW, s3.botW, t)),
        midW: Math.max(0.06, cr(s0.midW, s1.midW, s2.midW, s3.midW, t)),
        beltW: Math.max(0.05, cr(s0.beltW, s1.beltW, s2.beltW, s3.beltW, t)),
        topW: Math.max(0.04, cr(s0.topW, s1.topW, s2.topW, s3.topW, t)),
        hoodDip: cr(s0.hoodDip ?? 0, s1.hoodDip ?? 0, s2.hoodDip ?? 0, s3.hoodDip ?? 0, t),
      });
    }
  }
  dense.push(stations[stations.length - 1]);

  const rings = dense.map((s) => ({
    z: (s.zFrac - 0.5) * length,
    pts: ringPts(s),
  }));
  const P = rings[0].pts.length;
  const positions: number[] = [];
  const indices: number[] = [];

  for (const r of rings) {
    for (const [x, y] of r.pts) {
      positions.push(x, y, r.z);
    }
  }

  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = i * P;
    const r1 = (i + 1) * P;
    for (let j = 0; j < P - 1; j++) {
      const a = r0 + j;
      const b = r0 + j + 1;
      const c = r1 + j + 1;
      const d = r1 + j;
      // Outward CCW winding: (b-a) x (c-a) points outward (+X on right side, +Y on roof, -X on left side)
      indices.push(a, b, c, a, c, d);
    }
  }

  // Front cap (nose, normal -Z) & rear cap (tail, normal +Z)
  const frontCenterIdx = positions.length / 3;
  const fRing = rings[0];
  let fCy = 0;
  for (const [, y] of fRing.pts) fCy += y;
  fCy /= P;
  positions.push(0, fCy, fRing.z - 0.03);
  for (let j = 0; j < P - 1; j++) {
    indices.push(frontCenterIdx, j + 1, j);
  }

  const rearCenterIdx = positions.length / 3;
  const rRing = rings[rings.length - 1];
  const rOff = (rings.length - 1) * P;
  let rCy = 0;
  for (const [, y] of rRing.pts) rCy += y;
  rCy /= P;
  positions.push(0, rCy, rRing.z + 0.03);
  for (let j = 0; j < P - 1; j++) {
    indices.push(rearCenterIdx, rOff + j, rOff + j + 1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a sleek sculpted greenhouse / glass canopy that hugs the lofted beltline cleanly
 * with curved windshield, curved side glass, and sweeping fastback / sedan rear window.
 */
function buildLoftedCanopy(stations: LoftStation[], length: number): THREE.BufferGeometry {
  const rings = stations.map((s) => {
    const z = (s.zFrac - 0.5) * length;
    const y0 = s.beltY;
    const y1 = s.topY;
    const ym = y0 + (y1 - y0) * 0.58;
    const w0 = s.beltW;
    const wm = s.beltW * 0.52 + s.topW * 0.48;
    const w1 = s.topW;
    return {
      z,
      pts: [
        [w0, y0],
        [wm, ym],
        [w1, y1 - 0.02],
        [w1 * 0.5, y1 + 0.012],
        [0, y1 + 0.02],
        [-w1 * 0.5, y1 + 0.012],
        [-w1, y1 - 0.02],
        [-wm, ym],
        [-w0, y0],
      ] as [number, number][],
    };
  });

  const P = rings[0].pts.length;
  const positions: number[] = [];
  const indices: number[] = [];

  for (const r of rings) {
    for (const [x, y] of r.pts) {
      positions.push(x, y, r.z);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = i * P;
    const r1 = (i + 1) * P;
    for (let j = 0; j < P - 1; j++) {
      // Outward CCW winding so glass & roof catch sky reflection properly
      indices.push(r0 + j, r0 + j + 1, r1 + j + 1, r0 + j, r1 + j + 1, r1 + j);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function makePlateTex(plateText: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 118);
  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MASSACHUSETTS', 128, 30);
  ctx.fillStyle = '#b91c1c';
  ctx.font = 'bold 54px monospace';
  ctx.fillText(plateText, 128, 86);
  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('The Spirit of America', 128, 112);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBadgeTex(kind: 'porsche' | 'toyota'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  if (kind === 'porsche') {
    // Classic gold/red/black Stuttgart shield crest
    ctx.beginPath();
    ctx.moveTo(22, 14);
    ctx.lineTo(106, 14);
    ctx.lineTo(102, 74);
    ctx.quadraticCurveTo(64, 118, 64, 118);
    ctx.quadraticCurveTo(26, 74, 26, 74);
    ctx.closePath();
    ctx.fillStyle = '#d4af37';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#18181b';
    ctx.stroke();

    // Red/black quadrants
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(64, 34, 32, 34);
    ctx.fillRect(32, 68, 32, 26);
    ctx.fillStyle = '#111827';
    ctx.fillRect(32, 34, 32, 10);
    ctx.fillRect(32, 52, 32, 10);
    ctx.fillRect(64, 72, 28, 8);
    // Center emblem dot
    ctx.fillStyle = '#f5d061';
    ctx.fillRect(50, 50, 28, 28);
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(64, 64, 8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Chrome three-ellipse Toyota emblem
    ctx.strokeStyle = '#eef2f6';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(64, 64, 48, 32, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.ellipse(64, 66, 13, 28, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(64, 52, 34, 11, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeScriptTex(text: string, color = '#e5e7eb', tracking = 8): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 64);
  ctx.fillStyle = color;
  ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const spaced = tracking > 0 ? text.split('').join(' ') : text;
  ctx.fillText(spaced, 256, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildDetailedWheel(
  radius: number,
  width: number,
  spokes: number,
  sportCalipers: boolean,
  isLeft: boolean
): THREE.Group {
  const g = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.88, metalness: 0.06 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: sportCalipers ? 0xdbe2ea : 0xcbd5e1,
    roughness: 0.18,
    metalness: 0.9,
  });
  const darkRimMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.45, metalness: 0.6 });
  const rotorMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.35, metalness: 0.85 });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: sportCalipers ? 0xdc2626 : 0x64748b,
    roughness: 0.3,
    metalness: 0.4,
  });

  // Rounded tire carcass
  const tireGeom = new THREE.CylinderGeometry(radius, radius, width, 20);
  tireGeom.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeom, tireMat);
  tire.castShadow = true;
  g.add(tire);

  // Outer metallic rim lip + recessed dark barrel
  const lipGeom = new THREE.TorusGeometry(radius * 0.72, 0.025, 8, 20);
  lipGeom.rotateY(Math.PI / 2);
  const faceSign = isLeft ? -1 : 1;
  const lip = new THREE.Mesh(lipGeom, rimMat);
  lip.position.x = faceSign * (width * 0.48);
  g.add(lip);

  const barrelGeom = new THREE.CylinderGeometry(radius * 0.7, radius * 0.7, width * 0.96, 16);
  barrelGeom.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(barrelGeom, darkRimMat));

  // Ventilated brake rotor + Porsche red / Camry silver caliper tucked behind spokes
  const rotorGeom = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.04, 16);
  rotorGeom.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeom, rotorMat);
  rotor.position.x = faceSign * (width * 0.24);
  g.add(rotor);

  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.08, radius * 0.42, radius * 0.24), caliperMat);
  caliper.position.set(faceSign * (width * 0.28), 0.02, -radius * 0.34);
  g.add(caliper);

  // Sculpted alloy spokes + center cap
  const spokeGeom = new THREE.BoxGeometry(0.032, radius * 0.68, 0.038);
  for (let i = 0; i < spokes; i++) {
    const sp = new THREE.Mesh(spokeGeom, rimMat);
    const ang = (i / spokes) * Math.PI * 2;
    sp.position.set(
      faceSign * (width * 0.44),
      Math.cos(ang) * radius * 0.34,
      Math.sin(ang) * radius * 0.34
    );
    sp.rotation.x = ang;
    g.add(sp);
  }

  const capGeom = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, 0.04, 12);
  capGeom.rotateZ(Math.PI / 2);
  const cap = new THREE.Mesh(capGeom, sportCalipers ? caliperMat : rimMat);
  cap.position.x = faceSign * (width * 0.46);
  g.add(cap);

  return g;
}

function buildPorsche911(parent: THREE.Group, def: BodyDef, mats: CarMats, plate: string): BuiltCar {
  const L = def.length;
  const halfL = L * 0.5;
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.72, metalness: 0.25 });
  const ventMat = new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.85, metalness: 0.18 });
  const drlMat = new THREE.MeshBasicMaterial({ color: 0xf8fbff });
  const barGlowMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  // 1. Iconic 992 Porsche 911 sculpted body: low pointed nose, raised front fenders w/ dipped frunk,
  // waisted doors, WIDE flared rear 911 haunches (midW = 0.98m -> 1.96m wide!), and smooth sloping tail!
  const bodyStations: LoftStation[] = [
    { zFrac: 0.00, botY: 0.22, beltY: 0.46, topY: 0.52, botW: 0.68, midW: 0.78, beltW: 0.74, topW: 0.58, hoodDip: -0.02 },
    { zFrac: 0.05, botY: 0.20, beltY: 0.60, topY: 0.66, botW: 0.82, midW: 0.90, beltW: 0.86, topW: 0.72, hoodDip: -0.07 },
    { zFrac: 0.14, botY: 0.20, beltY: 0.70, topY: 0.78, botW: 0.86, midW: 0.94, beltW: 0.90, topW: 0.76, hoodDip: -0.10 },
    { zFrac: 0.24, botY: 0.20, beltY: 0.74, topY: 0.80, botW: 0.86, midW: 0.93, beltW: 0.89, topW: 0.76, hoodDip: -0.06 },
    { zFrac: 0.34, botY: 0.21, beltY: 0.79, topY: 0.84, botW: 0.85, midW: 0.90, beltW: 0.87, topW: 0.76, hoodDip: -0.02 },
    { zFrac: 0.52, botY: 0.21, beltY: 0.82, topY: 0.86, botW: 0.85, midW: 0.91, beltW: 0.88, topW: 0.76, hoodDip: 0 },
    { zFrac: 0.68, botY: 0.22, beltY: 0.88, topY: 0.92, botW: 0.89, midW: 0.97, beltW: 0.93, topW: 0.78, hoodDip: 0 },
    { zFrac: 0.80, botY: 0.23, beltY: 0.90, topY: 0.94, botW: 0.91, midW: 0.99, beltW: 0.94, topW: 0.76, hoodDip: 0 },
    { zFrac: 0.91, botY: 0.25, beltY: 0.88, topY: 0.92, botW: 0.86, midW: 0.94, beltW: 0.88, topW: 0.70, hoodDip: 0 },
    { zFrac: 0.97, botY: 0.27, beltY: 0.84, topY: 0.88, botW: 0.76, midW: 0.86, beltW: 0.80, topW: 0.62, hoodDip: 0 },
    { zFrac: 1.00, botY: 0.29, beltY: 0.76, topY: 0.80, botW: 0.64, midW: 0.74, beltW: 0.68, topW: 0.52, hoodDip: 0 },
  ];
  const bodyMesh = new THREE.Mesh(buildLoftedShell(bodyStations, L), mats.paint);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  parent.add(bodyMesh);

  // 2. Iconic 911 teardrop fastback roofline & wraparound dark glasshouse
  const glassStations: LoftStation[] = [
    { zFrac: 0.29, botY: 0.78, beltY: 0.80, topY: 0.84, botW: 0.76, midW: 0.76, beltW: 0.76, topW: 0.62 },
    { zFrac: 0.36, botY: 0.80, beltY: 0.82, topY: 1.06, botW: 0.78, midW: 0.78, beltW: 0.78, topW: 0.62 },
    { zFrac: 0.46, botY: 0.82, beltY: 0.84, topY: 1.28, botW: 0.79, midW: 0.79, beltW: 0.79, topW: 0.58 },
    { zFrac: 0.57, botY: 0.84, beltY: 0.85, topY: 1.29, botW: 0.79, midW: 0.79, beltW: 0.79, topW: 0.56 },
    { zFrac: 0.70, botY: 0.87, beltY: 0.88, topY: 1.17, botW: 0.78, midW: 0.78, beltW: 0.78, topW: 0.52 },
    { zFrac: 0.83, botY: 0.89, beltY: 0.90, topY: 1.00, botW: 0.72, midW: 0.72, beltW: 0.72, topW: 0.48 },
    { zFrac: 0.92, botY: 0.88, beltY: 0.89, topY: 0.91, botW: 0.62, midW: 0.62, beltW: 0.62, topW: 0.44 },
  ];
  const glassCanopy = new THREE.Mesh(buildLoftedCanopy(glassStations, L), mats.glass);
  glassCanopy.castShadow = true;
  parent.add(glassCanopy);

  // Painted roof skin arch + flowing 911 C-pillars framing the rear fastback glass
  const roofStations: LoftStation[] = [
    { zFrac: 0.45, botY: 1.26, beltY: 1.26, topY: 1.295, botW: 0.58, midW: 0.58, beltW: 0.58, topW: 0.48 },
    { zFrac: 0.58, botY: 1.27, beltY: 1.27, topY: 1.305, botW: 0.56, midW: 0.56, beltW: 0.56, topW: 0.46 },
    { zFrac: 0.69, botY: 1.18, beltY: 1.18, topY: 1.20, botW: 0.52, midW: 0.52, beltW: 0.52, topW: 0.42 },
  ];
  const roofCap = new THREE.Mesh(buildLoftedCanopy(roofStations, L), mats.paint);
  parent.add(roofCap);

  // Sculpted body-colored A & C pillars hugging the curved teardrop side glass
  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.84), mats.paint);
    aPillar.position.set(side * 0.66, 1.06, -0.58);
    aPillar.rotation.set(0.56, side * 0.14, side * 0.22);
    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 1.18), mats.paint);
    cPillar.position.set(side * 0.65, 1.08, 0.88);
    cPillar.rotation.set(-0.32, -side * 0.12, -side * 0.24);
    parent.add(aPillar, cPillar);

    // Aerodynamic Porsche wing mirrors mounted on doors
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.08), darkMat);
    arm.position.set(side * 0.88, 0.88, -0.45);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), mats.paint);
    cap.scale.set(1.35, 0.68, 1.15);
    cap.position.set(side * 0.99, 0.91, -0.43);
    parent.add(arm, cap);

    // Flush side door handle & lower black rocker skirt
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16), mats.chrome);
    handle.position.set(side * 0.90, 0.78, 0.14);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 2.05), darkMat);
    skirt.position.set(side * 0.87, 0.22, 0.02);
    parent.add(handle, skirt);
  }

  // 3. ICONIC 911 OVAL FROG-EYE HEADLIGHT PODS + 4-POINT LED DRLs
  for (const side of [-1, 1]) {
    const podGroup = new THREE.Group();
    podGroup.position.set(side * 0.68, 0.72, -halfL + 0.42);
    podGroup.rotation.set(0.32, side * 0.14, -side * 0.08);

    const bezel = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), darkMat);
    bezel.scale.set(0.88, 0.65, 1.38);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.148, 14, 10), mats.head);
    lens.scale.set(0.84, 0.58, 1.34);
    lens.position.set(0, 0.015, -0.02);
    podGroup.add(bezel, lens);

    // Signature 4-point Porsche LED DRL dots
    const dotGeom = new THREE.SphereGeometry(0.02, 6, 6);
    for (const [dx, dy] of [
      [-0.05, 0.04],
      [0.05, 0.04],
      [-0.05, -0.02],
      [0.05, -0.02],
    ]) {
      const dot = new THREE.Mesh(dotGeom, drlMat);
      dot.position.set(dx, dy + 0.02, -0.17);
      podGroup.add(dot);
    }
    parent.add(podGroup);

    // Lower front bumper LED turn/DRL blade
    const lowerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.032, 0.05), drlMat);
    lowerBlade.position.set(side * 0.62, 0.48, -halfL + 0.08);
    lowerBlade.rotation.y = side * 0.2;
    parent.add(lowerBlade);
  }

  // Front tri-intake sport bumper grilles + black lip splitter + Porsche Crest on hood
  const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.2, 0.12), ventMat);
  frontGrille.position.set(0, 0.34, -halfL + 0.09);
  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.05, 0.24), darkMat);
  frontSplitter.position.set(0, 0.21, -halfL + 0.14);
  const hoodCrest = new THREE.Mesh(
    new THREE.PlaneGeometry(0.11, 0.13),
    new THREE.MeshBasicMaterial({ map: makeBadgeTex('porsche'), transparent: true })
  );
  hoodCrest.rotation.x = -Math.PI / 2 + 0.18;
  hoodCrest.position.set(0, 0.66, -halfL + 0.34);
  parent.add(frontGrille, frontSplitter, hoodCrest);

  // 4. ICONIC 992 REAR VIEW: vertical engine intake louvers, full-width 3D glowing crimson LED lightbar,
  // P O R S C H E script, ducktail lip, black diffuser, license plate & twin oval chrome exhausts!
  const engineGrille = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 0.56), ventMat);
  engineGrille.position.set(0, 0.94, halfL - 0.56);
  engineGrille.rotation.x = -0.18;
  parent.add(engineGrille);
  for (let slat = -4; slat <= 4; slat++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.055, 0.54), darkMat);
    bar.position.set(slat * 0.092, 0.945, halfL - 0.56);
    bar.rotation.x = -0.18;
    parent.add(bar);
  }
  // Vertical 3rd brake light between rear slats (pure 992 signature!)
  const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.06, 0.16), barGlowMat);
  thirdBrake.position.set(0, 0.96, halfL - 0.68);
  thirdBrake.rotation.x = -0.18;
  parent.add(thirdBrake);

  // Subtle sculpted rear spoiler deck lip
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.055, 0.24), mats.paint);
  spoiler.position.set(0, 0.91, halfL - 0.24);
  spoiler.rotation.x = 0.08;
  parent.add(spoiler);

  // Recessed black rear lightbar housing + FULL-WIDTH GLOWING 992 CRIMSON LIGHTBAR!
  const lightHousing = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.11, 0.09), ventMat);
  lightHousing.position.set(0, 0.80, halfL - 0.04);
  const lightBar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.048, 0.06), mats.tail);
  lightBar.position.set(0, 0.81, halfL - 0.01);
  parent.add(lightHousing, lightBar);

  // Wrapped crimson corner blades on rear haunches
  for (const side of [-1, 1]) {
    const cornerGlow = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.22), mats.tail);
    cornerGlow.position.set(side * 0.82, 0.80, halfL - 0.12);
    cornerGlow.rotation.y = side * 0.22;
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.032, 0.04), amberMat);
    reflector.position.set(side * 0.64, 0.45, halfL - 0.03);
    parent.add(cornerGlow, reflector);
  }

  // P O R S C H E + 911 Carrera rear script
  const porscheScript = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92, 0.11),
    new THREE.MeshBasicMaterial({ map: makeScriptTex('PORSCHE', '#f1f5f9', 8), transparent: true })
  );
  porscheScript.position.set(0, 0.72, halfL + 0.005);
  const modelScript = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.08),
    new THREE.MeshBasicMaterial({ map: makeScriptTex('911 Carrera', '#cbd5e1', 0), transparent: true })
  );
  modelScript.position.set(0, 0.64, halfL + 0.01);
  parent.add(porscheScript, modelScript);

  // Sculpted black rear diffuser + twin oval chrome sport exhaust tips + MA plate
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.24, 0.22), darkMat);
  diffuser.position.set(0, 0.34, halfL - 0.08);
  parent.add(diffuser);
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.072, 0.2, 12), mats.chrome);
    pipe.rotation.x = Math.PI / 2;
    pipe.scale.set(1.38, 1.0, 1.0); // iconic Porsche oval sport exhaust!
    pipe.position.set(side * 0.42, def.exhaustY, halfL - 0.01);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.21, 10), ventMat);
    inner.rotation.x = Math.PI / 2;
    inner.scale.set(1.35, 1.0, 1.0);
    inner.position.set(side * 0.42, def.exhaustY, halfL);
    parent.add(pipe, inner);
  }

  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.18),
    new THREE.MeshBasicMaterial({ map: makePlateTex(plate) })
  );
  plateMesh.position.set(0, 0.46, halfL + 0.02);
  parent.add(plateMesh);

  // Dark underbody tray & wheel well liners
  const underbody = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, L * 0.88), ventMat);
  underbody.position.set(0, 0.22, 0);
  parent.add(underbody);

  // 5. Staggered Porsche 911 Carrera S 10-spoke wheels (wider rear rubber!)
  const wheels: BuiltCar['wheels'] = [];
  const wheelZ = [
    (def.wheelFracs[0] - 0.5) * L,
    (def.wheelFracs[1] - 0.5) * L,
  ];
  for (let wi = 0; wi < 2; wi++) {
    const isFront = wi === 0;
    const r = isFront ? def.wheelR * 0.96 : def.wheelR * 1.03;
    const w = isFront ? 0.26 : 0.31;
    const trackX = isFront ? 0.81 : 0.85;
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * trackX, r, wheelZ[wi]);
      const tire = buildDetailedWheel(r, w, 10, true, side < 0);
      pivot.add(tire);
      parent.add(pivot);
      wheels.push({ pivot, tire, front: isFront });
    }
  }

  return {
    wheels,
    roofY: 1.31,
    frontZ: -halfL,
    rearZ: halfL,
    exhaustY: def.exhaustY,
    headY: def.headY,
  };
}

function buildToyotaCamry(parent: THREE.Group, def: BodyDef, mats: CarMats, plate: string): BuiltCar {
  const L = def.length;
  const halfL = L * 0.5;
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x13171d, roughness: 0.65, metalness: 0.3 });
  const grilleMat = new THREE.MeshStandardMaterial({ color: 0x0b0e12, roughness: 0.8, metalness: 0.25 });
  const drlMat = new THREE.MeshBasicMaterial({ color: 0xf8fbff });

  // 1. Sleek 2025 Toyota Camry XSE sculpted 3-box sedan body: sharp hammerhead nose, crisp shoulder line,
  // generous cabin, distinct sculpted trunk deck!
  const bodyStations: LoftStation[] = [
    { zFrac: 0.00, botY: 0.24, beltY: 0.56, topY: 0.62, botW: 0.72, midW: 0.82, beltW: 0.78, topW: 0.64 },
    { zFrac: 0.06, botY: 0.23, beltY: 0.70, topY: 0.76, botW: 0.84, midW: 0.90, beltW: 0.86, topW: 0.74 },
    { zFrac: 0.16, botY: 0.23, beltY: 0.78, topY: 0.83, botW: 0.86, midW: 0.92, beltW: 0.88, topW: 0.78 },
    { zFrac: 0.28, botY: 0.23, beltY: 0.84, topY: 0.88, botW: 0.86, midW: 0.92, beltW: 0.89, topW: 0.80 },
    { zFrac: 0.52, botY: 0.23, beltY: 0.88, topY: 0.91, botW: 0.86, midW: 0.92, beltW: 0.89, topW: 0.80 },
    { zFrac: 0.74, botY: 0.24, beltY: 0.93, topY: 0.96, botW: 0.87, midW: 0.92, beltW: 0.89, topW: 0.78 },
    { zFrac: 0.86, botY: 0.25, beltY: 0.94, topY: 0.97, botW: 0.85, midW: 0.90, beltW: 0.86, topW: 0.74 },
    { zFrac: 0.96, botY: 0.27, beltY: 0.90, topY: 0.94, botW: 0.78, midW: 0.84, beltW: 0.80, topW: 0.68 },
    { zFrac: 1.00, botY: 0.29, beltY: 0.82, topY: 0.86, botW: 0.68, midW: 0.74, beltW: 0.70, topW: 0.58 },
  ];
  const bodyMesh = new THREE.Mesh(buildLoftedShell(bodyStations, L), mats.paint);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  parent.add(bodyMesh);

  // 2. Classic sleek 3-box sedan greenhouse with distinct rear trunk deck behind C-pillar
  const glassStations: LoftStation[] = [
    { zFrac: 0.28, botY: 0.85, beltY: 0.86, topY: 0.90, botW: 0.80, midW: 0.80, beltW: 0.80, topW: 0.68 },
    { zFrac: 0.39, botY: 0.87, beltY: 0.88, topY: 1.38, botW: 0.80, midW: 0.80, beltW: 0.80, topW: 0.64 },
    { zFrac: 0.63, botY: 0.90, beltY: 0.91, topY: 1.40, botW: 0.80, midW: 0.80, beltW: 0.80, topW: 0.62 },
    { zFrac: 0.76, botY: 0.93, beltY: 0.94, topY: 1.18, botW: 0.79, midW: 0.79, beltW: 0.79, topW: 0.60 },
    { zFrac: 0.84, botY: 0.94, beltY: 0.95, topY: 0.98, botW: 0.74, midW: 0.74, beltW: 0.74, topW: 0.58 },
  ];
  const glassCanopy = new THREE.Mesh(buildLoftedCanopy(glassStations, L), mats.glass);
  glassCanopy.castShadow = true;
  parent.add(glassCanopy);

  // Painted Camry roof panel + shark-fin antenna
  const roofStations: LoftStation[] = [
    { zFrac: 0.39, botY: 1.37, beltY: 1.37, topY: 1.41, botW: 0.65, midW: 0.65, beltW: 0.65, topW: 0.56 },
    { zFrac: 0.63, botY: 1.39, beltY: 1.39, topY: 1.425, botW: 0.63, midW: 0.63, beltW: 0.63, topW: 0.54 },
    { zFrac: 0.71, botY: 1.30, beltY: 1.30, topY: 1.32, botW: 0.60, midW: 0.60, beltW: 0.60, topW: 0.50 },
  ];
  parent.add(new THREE.Mesh(buildLoftedCanopy(roofStations, L), mats.paint));

  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 4), darkMat);
  sharkFin.rotation.x = -0.35;
  sharkFin.scale.set(0.55, 1, 1.8);
  sharkFin.position.set(0, 1.46, 0.52);
  parent.add(sharkFin);

  // Pillars, chrome window trim, mirrors & door handles
  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.82), mats.paint);
    aPillar.position.set(side * 0.70, 1.15, -0.78);
    aPillar.rotation.set(0.68, side * 0.1, side * 0.18);
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.11), darkMat);
    bPillar.position.set(side * 0.73, 1.15, 0.04);
    bPillar.rotation.z = side * 0.25;
    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.82), mats.paint);
    cPillar.position.set(side * 0.70, 1.19, 1.04);
    cPillar.rotation.set(-0.52, -side * 0.08, -side * 0.2);
    const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 2.38), mats.chrome);
    beltTrim.position.set(side * 0.82, 0.90, 0.12);
    parent.add(aPillar, bPillar, cPillar, beltTrim);

    // Side mirrors + front/rear door handles
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.07), darkMat);
    arm.position.set(side * 0.87, 0.94, -0.62);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), mats.paint);
    cap.scale.set(1.25, 0.72, 1.1);
    cap.position.set(side * 0.97, 0.97, -0.60);
    const hF = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16), mats.chrome);
    hF.position.set(side * 0.90, 0.82, -0.18);
    const hR = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16), mats.chrome);
    hR.position.set(side * 0.90, 0.84, 0.66);
    parent.add(arm, cap, hF, hR);
  }

  // 3. ICONIC CAMRY XSE HAMMERHEAD FRONT: wide black honeycomb grille, C-shaped LED DRLs & Toyota badge!
  const lowerGrille = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.28, 0.12), grilleMat);
  lowerGrille.position.set(0, 0.42, -halfL + 0.08);
  const upperSlot = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.08), darkMat);
  upperSlot.position.set(0, 0.66, -halfL + 0.10);
  const frontLogo = new THREE.Mesh(
    new THREE.PlaneGeometry(0.17, 0.12),
    new THREE.MeshBasicMaterial({ map: makeBadgeTex('toyota'), transparent: true })
  );
  frontLogo.rotation.y = Math.PI;
  frontLogo.position.set(0, 0.68, -halfL + 0.04);
  parent.add(lowerGrille, upperSlot, frontLogo);

  for (const side of [-1, 1]) {
    // Sleek swept Camry hammerhead headlights with C-shaped DRL signature
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.16), mats.head);
    hl.position.set(side * 0.64, 0.68, -halfL + 0.14);
    hl.rotation.y = side * 0.26;
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.025, 0.05), drlMat);
    drl.position.set(side * 0.65, 0.72, -halfL + 0.08);
    drl.rotation.y = side * 0.26;
    parent.add(hl, drl);
  }

  // 4. ICONIC CAMRY XSE REAR: gloss-black trunk lip spoiler, wraparound C-shaped crimson taillights,
  // Toyota oval badge + C A M R Y spaced script, MA plate, sporty diffuser & dual chrome exhausts!
  const trunkLip = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.045, 0.14), darkMat);
  trunkLip.position.set(0, 0.96, halfL - 0.12);
  const trunkBar = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.08, 0.06), darkMat);
  trunkBar.position.set(0, 0.84, halfL - 0.02);
  parent.add(trunkLip, trunkBar);

  for (const side of [-1, 1]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.095, 0.16), mats.tail);
    tl.position.set(side * 0.58, 0.84, halfL - 0.05);
    tl.rotation.y = -side * 0.16;
    const tlAccent = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.032, 0.06), mats.tail);
    tlAccent.position.set(side * 0.60, 0.78, halfL - 0.02);
    parent.add(tl, tlAccent);
  }

  const rearLogo = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.11),
    new THREE.MeshBasicMaterial({ map: makeBadgeTex('toyota'), transparent: true })
  );
  rearLogo.position.set(0, 0.84, halfL + 0.015);
  const camryScript = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.09),
    new THREE.MeshBasicMaterial({ map: makeScriptTex('CAMRY', '#f1f5f9', 8), transparent: true })
  );
  camryScript.position.set(0, 0.74, halfL + 0.012);
  const xseScript = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.06),
    new THREE.MeshBasicMaterial({ map: makeScriptTex('XSE', '#ef4444', 2), transparent: true })
  );
  xseScript.position.set(0.54, 0.72, halfL + 0.01);
  parent.add(rearLogo, camryScript, xseScript);

  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.2, 0.18), darkMat);
  rearDiffuser.position.set(0, 0.34, halfL - 0.06);
  parent.add(rearDiffuser);

  // Dual XSE chrome exhaust tips
  for (const side of [-1, 1]) {
    for (const off of [-0.055, 0.055]) {
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.18, 10), mats.chrome);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(side * 0.56 + off, def.exhaustY, halfL - 0.01);
      parent.add(tip);
    }
  }

  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.18),
    new THREE.MeshBasicMaterial({ map: makePlateTex(plate) })
  );
  plateMesh.position.set(0, 0.56, halfL + 0.015);
  parent.add(plateMesh);

  const underbody = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.14, L * 0.9), grilleMat);
  underbody.position.set(0, 0.24, 0);
  parent.add(underbody);

  // 5. Machined 5-twin-spoke Camry XSE wheels
  const wheels: BuiltCar['wheels'] = [];
  const wheelZ = [
    (def.wheelFracs[0] - 0.5) * L,
    (def.wheelFracs[1] - 0.5) * L,
  ];
  for (let wi = 0; wi < 2; wi++) {
    const isFront = wi === 0;
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.80, def.wheelR, wheelZ[wi]);
      const tire = buildDetailedWheel(def.wheelR, 0.24, 10, false, side < 0);
      pivot.add(tire);
      parent.add(pivot);
      wheels.push({ pivot, tire, front: isFront });
    }
  }

  return {
    wheels,
    roofY: 1.43,
    frontZ: -halfL,
    rearZ: halfL,
    exhaustY: def.exhaustY,
    headY: def.headY,
  };
}

function addTubeBetween(
  parent: THREE.Object3D,
  a: [number, number, number],
  b: [number, number, number],
  radius: number,
  mat: THREE.Material,
  radialSegments = 8
): THREE.Mesh {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, len, radialSegments),
    mat
  );
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function buildSpokedBikeWheel(
  radius: number,
  tireTube: number,
  rimMat: THREE.Material,
  chromeMat: THREE.Material,
  spokeCount = 8,
  hasBrakeDisc = false
): THREE.Group {
  const wheel = new THREE.Group();
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x17191d,
    roughness: 0.86,
    metalness: 0.05,
  });
  const tire = new THREE.Mesh(new THREE.TorusGeometry(radius - tireTube * 0.65, tireTube, 10, 26), rubberMat);
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  wheel.add(tire);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(radius - tireTube * 1.45, Math.max(0.012, tireTube * 0.28), 8, 24),
    rimMat
  );
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, Math.max(0.075, tireTube * 1.6), 10), chromeMat);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  const spokeLen = (radius - tireTube * 1.45) * 2;
  for (let i = 0; i < spokeCount / 2; i++) {
    const sp = new THREE.Mesh(
      new THREE.CylinderGeometry(hasBrakeDisc ? 0.008 : 0.004, hasBrakeDisc ? 0.008 : 0.004, spokeLen, 5),
      chromeMat
    );
    sp.rotation.x = (i / (spokeCount / 2)) * Math.PI;
    wheel.add(sp);
  }

  if (hasBrakeDisc) {
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.44, radius * 0.44, 0.012, 18),
      new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.28, metalness: 0.9 })
    );
    disc.rotation.z = Math.PI / 2;
    disc.position.x = 0.055;
    wheel.add(disc);
  }
  return wheel;
}

/**
 * Stands in for models/garage/motorcycle.glb while that downloads: the same motorcycle in plain shapes, with seat,
 * grips and pegs where src/data/seats.ts says.
 */
function buildMotorcycleBody(parent: THREE.Group, def: BodyDef, mats: CarMats): BuiltCar {
  const L = def.length;
  const frontZ = (def.wheelFracs[0] - 0.5) * L; // -0.739
  const rearZ = (def.wheelFracs[1] - 0.5) * L; // +0.739
  const black = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.42, metalness: 0.72 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc79a3d, roughness: 0.3, metalness: 0.9 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.88, metalness: 0.04 });
  const add = (to: THREE.Object3D, shape: THREE.BufferGeometry, mat: THREE.Material, at: Point, tilt = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(shape, mat);
    mesh.position.set(...at);
    mesh.rotation.x = tilt;
    mesh.castShadow = true;
    to.add(mesh);
    return mesh;
  };
  /** A panel cut out along these points as seen from the right, [z, y], from one side of the motorcycle to the other. */
  const panel = (mat: THREE.Material, width: number, outline: [z: number, y: number][]): void => {
    const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
    const solid = new THREE.ExtrudeGeometry(shape, { depth: width - 0.03, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
    add(parent, solid.translate(0, 0, 0.015 - width / 2).rotateY(-Math.PI / 2), mat, [0, 0, 0]);
  };

  const rearPivot = new THREE.Group();
  rearPivot.position.set(0, 0.317, rearZ);
  const rearWheel = buildSpokedBikeWheel(0.317, 0.085, mats.paint, mats.chrome, 10, true);
  rearPivot.add(rearWheel);
  parent.add(rearPivot);

  // Engine, swing arm and frame, seats, and the two silencers on the right
  add(parent, new THREE.BoxGeometry(0.3, 0.42, 0.44), black, [0, 0.44, -0.02]);
  for (const s of [-1, 1]) {
    addTubeBetween(parent, [s * 0.12, 0.317, rearZ], [s * 0.1, 0.42, 0.2], 0.035, black);
    addTubeBetween(parent, [s * 0.1, 0.42, 0.2], [s * 0.11, 0.75, 0.42], 0.022, black);
    addTubeBetween(parent, [s * 0.11, 0.7, 0.18], [s * 0.1, 0.78, -0.42], 0.02, mats.paint);
    addTubeBetween(parent, [s * 0.14, 0.36, 0.255], [s * 0.3, 0.36, 0.255], 0.012, mats.chrome);
    addTubeBetween(parent, [s * 0.16, 0.535, 0.459], [s * 0.34, 0.535, 0.459], 0.012, mats.chrome);
  }
  for (const [y, z] of def.pipes ?? []) addTubeBetween(parent, [0.155, y - 0.145, z - 0.22], [0.166, y, z], 0.045, mats.chrome, 12);
  panel(leather, 0.26, [[-0.02, 0.8], [0.12, 0.83], [0.26, 0.812], [0.42, 0.86], [0.52, 0.94], [0.46, 0.84], [0.3, 0.76], [0, 0.76]]);
  panel(leather, 0.2, [[0.53, 0.94], [0.56, 0.98], [0.74, 0.98], [0.8, 0.96], [0.78, 0.94]]);

  // Tank, fairing, and the tail with its lamp and the plate
  panel(mats.paint, 0.3, [[-0.4, 0.88], [-0.32, 0.98], [-0.12, 1.0], [0.04, 0.92], [0.12, 0.82], [-0.1, 0.76], [-0.36, 0.8]]);
  panel(mats.paint, 0.4, [[-0.88, 0.76], [-0.62, 0.92], [-0.36, 0.9], [-0.1, 0.62], [0.03, 0.38], [-0.24, 0.17], [-0.4, 0.2], [-0.56, 0.62]]);
  panel(mats.paint, 0.24, [[0.3, 0.76], [0.5, 0.94], [0.84, 0.97], [0.82, 0.93], [0.52, 0.82], [0.4, 0.7]]);
  add(parent, new THREE.BoxGeometry(0.15, 0.04, 0.06), mats.tail, [0, 0.9, 0.8]);
  addTubeBetween(parent, [0, 0.87, 0.66], [0, 0.75, 1.0], 0.03, black);
  add(parent, new THREE.BoxGeometry(0.178, 0.102, 0.006), mats.chrome, [0, 0.707, 1.026], -0.53);
  add(parent, new THREE.BoxGeometry(0.3, 0.05, 0.05), mats.head, [0, 0.755, -0.87], 0.4);
  add(parent, new THREE.BoxGeometry(0.26, 0.24, 0.008), mats.glass, [0, 1.02, -0.66], 0.85);

  // Turns with the bars: wheel, fork, fender, bars and grips
  const frontPivot = new THREE.Group();
  frontPivot.position.set(0, 0, frontZ);
  parent.add(frontPivot);
  const frontWheel = buildSpokedBikeWheel(0.298, 0.06, mats.paint, mats.chrome, 10, true);
  frontWheel.position.y = 0.298;
  frontPivot.add(frontWheel);
  for (const s of [-1, 1]) {
    addTubeBetween(frontPivot, [s * 0.1, 0.298, 0], [s * 0.1, 0.92, 0.257], 0.026, gold);
    addTubeBetween(frontPivot, [s * 0.1, 0.94, 0.24], [s * 0.21, 0.95, 0.34], 0.013, black);
    addTubeBetween(frontPivot, [s * 0.21, 0.955, 0.33], [s * 0.345, 0.955, 0.4], 0.018, leather);
  }
  add(frontPivot, new THREE.BoxGeometry(0.26, 0.04, 0.08), black, [0, 0.92, 0.257]);
  add(frontPivot, new THREE.CylinderGeometry(0.33, 0.33, 0.14, 16, 1, true, 0.9, 1.5).rotateZ(Math.PI / 2), mats.paint, [0, 0.298, 0]);

  return {
    wheels: [
      { pivot: frontPivot, tire: frontWheel, front: true },
      { pivot: rearPivot, tire: rearWheel, front: false },
    ],
    roofY: 1.56,
    frontZ: -L * 0.5,
    rearZ: L * 0.5,
    exhaustY: def.exhaustY,
    headY: def.headY,
  };
}

type Point = [number, number, number];

/**
 * Stands in for models/garage/bicycle.glb while that downloads: the same bicycle in a few plain tubes, with the same
 * names for what riders touch and turn.
 */
function buildBicycleBody(
  parent: THREE.Group,
  def: BodyDef,
  mats: CarMats
): BuiltCar {
  const L = def.length;
  const frontZ = (def.wheelFracs[0] - 0.5) * L; // -0.55
  const rearZ = (def.wheelFracs[1] - 0.5) * L;  // +0.55
  const r = def.wheelR;
  const leather = new THREE.MeshStandardMaterial({ color: 0x844a26, roughness: 0.5 });
  const paleRubber = new THREE.MeshStandardMaterial({ color: 0xe6dcc3, roughness: 0.75 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xb07d45, roughness: 0.5 });
  const pipe = (to: THREE.Object3D, mat: THREE.Material, radius: number, ...points: Point[]): void => {
    for (let i = 1; i < points.length; i++) addTubeBetween(to, points[i - 1], points[i], radius, mat);
  };
  const onBothSides = (to: THREE.Object3D, mat: THREE.Material, radius: number, ...points: Point[]): void => {
    for (const s of [-1, 1]) pipe(to, mat, radius, ...points.map(([x, y, z]): Point => [x * s, y, z]));
  };
  const wheel = (): THREE.Group => {
    const made = buildSpokedBikeWheel(r, 0.026, mats.chrome, mats.chrome, 12, false);
    const wall = new THREE.Mesh(new THREE.TorusGeometry(r - 0.03, 0.0265, 8, 28), paleRubber);
    wall.rotation.y = Math.PI / 2;
    made.add(wall);
    return made;
  };
  /** Angles in degrees, from straight ahead over the top to the back. */
  const fender = (to: THREE.Object3D, z: number, from: number, arc: number): void => {
    const shape = new THREE.TorusGeometry(r + 0.005, 0.03, 6, 20, THREE.MathUtils.degToRad(arc));
    const mesh = new THREE.Mesh(shape.rotateZ(THREE.MathUtils.degToRad(from)).rotateY(Math.PI / 2), mats.paint);
    mesh.position.set(0, r, z);
    to.add(mesh);
  };

  // Frame
  const bracket: Point = [0, 0.3, 0.0913];
  pipe(parent, mats.paint, 0.0185, [0, 0.694, -0.357], [0, 0.825, -0.305]);
  pipe(parent, mats.paint, 0.016, [0, 0.8, -0.315], [0, 0.765, -0.04], [0, 0.666, 0.231]);
  pipe(parent, mats.paint, 0.017, [0, 0.719, -0.347], [0, 0.52, -0.21], [0, 0.36, -0.045], bracket);
  pipe(parent, mats.paint, 0.016, bracket, [0, 0.7, 0.245]);
  onBothSides(parent, mats.paint, 0.0075, [0.013, 0.738, -0.34], [0.022, 0.679, -0.02], [0.024, 0.578, 0.194], [0.0485, 0.47, 0.364], [0.06, 0.35, 0.54]);
  onBothSides(parent, mats.paint, 0.009, [0.02, 0.3, 0.1], [0.048, 0.3125, 0.25], [0.06, 0.333, 0.53]);
  fender(parent, rearZ, 7, 175);

  /** Marks where a rider touches it. */
  const mark = (to: THREE.Object3D, name: string, ...at: Point): THREE.Object3D => {
    const spot = new THREE.Object3D();
    spot.name = name;
    spot.position.set(...at);
    to.add(spot);
    return spot;
  };

  // Saddle, carrier and reflector
  pipe(parent, mats.chrome, 0.0128, [0, 0.7, 0.245], [0, 0.85, 0.302]);
  const saddle = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), leather);
  saddle.scale.set(0.11, 0.032, 0.075);
  saddle.position.set(0, 0.872, 0.385);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), leather);
  nose.scale.set(0.036, 0.03, 0.13);
  nose.position.set(0, 0.868, 0.3);
  const carrier = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.012, 0.36), wood);
  carrier.position.set(0, 0.728, 0.53);
  onBothSides(parent, mats.chrome, 0.004, [0.067, 0.357, 0.56], [0.06, 0.72, 0.6]);
  const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.02), mats.tail);
  reflector.position.set(0, 0.452, 0.904);
  parent.add(saddle, nose, carrier, reflector);
  mark(parent, 'seat_0', 0, 0.99, 0.375);

  // Cranks, level
  const pedalCrank = new THREE.Group();
  pedalCrank.name = 'crank';
  pedalCrank.position.set(...bracket);
  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.006, 24), mats.chrome);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = 0.047;
  pedalCrank.add(chainring);
  const pedals = [-1, 1].map((s) => {
    pipe(pedalCrank, mats.chrome, 0.009, [s * 0.03, 0, 0], [s * 0.063, 0, 0], [s * 0.0775, 0, -s * 0.17]);
    const pedal = mark(pedalCrank, s < 0 ? 'pedal_l' : 'pedal_r', s * 0.0775, 0, -s * 0.17);
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.022, 0.07), mats.trim);
    block.position.x = s * 0.0605;
    pedal.add(block);
    mark(pedal, s < 0 ? 'foot_l' : 'foot_r', s * 0.0605, 0.013, 0);
    return pedal;
  });

  const rearPivot = new THREE.Group();
  rearPivot.position.set(0, r, rearZ);
  const rearWheel = wheel();
  rearPivot.add(rearWheel);
  parent.add(rearPivot, pedalCrank);

  // What turns with the bars, around the tilted steering axis. `front` undoes the tilt for the parts in it.
  const axis = new THREE.Group();
  axis.position.set(0, 0.317, -0.505);
  axis.rotation.x = 0.375;
  axis.updateMatrix();
  const frontPivot = new THREE.Group();
  const front = new THREE.Group();
  front.applyMatrix4(axis.matrix.clone().invert());
  frontPivot.add(front);
  axis.add(frontPivot);
  parent.add(axis);
  onBothSides(front, mats.paint, 0.011, [0, 0.69, -0.359], [0.047, 0.66, -0.37], [0.05, 0.5, -0.434], [0.0525, r, frontZ]);
  fender(front, frontZ, 46, 156);
  pipe(front, mats.chrome, 0.012, [0, 0.82, -0.307], [0, 0.93, -0.264], [0, 0.941, -0.306]);
  onBothSides(front, mats.chrome, 0.011, [0, 0.941, -0.306], [0.056, 0.941, -0.308], [0.158, 1.024, -0.328], [0.289, 1.047, -0.31], [0.3435, 1.0225, 0.032]);
  onBothSides(front, leather, 0.0172, [0.3225, 1.032, -0.1], [0.344, 1.022, 0.035]);
  for (const s of [-1, 1]) mark(front, s < 0 ? 'grip_l' : 'grip_r', s * 0.3334, 1.027, -0.033).rotation.y = Math.PI / 2 + s * 0.15;
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.01, 0.1, 14), mats.chrome);
  lamp.rotation.x = -Math.PI / 2;
  lamp.position.set(0, 0.712, -0.645);
  const light = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.006, 14), mats.head);
  light.rotation.x = Math.PI / 2;
  light.position.set(0, 0.712, -0.695);
  const frontWheel = wheel();
  frontWheel.position.set(0, r, frontZ);
  front.add(lamp, light, frontWheel);

  return {
    wheels: [
      { pivot: frontPivot, tire: frontWheel, front: true },
      { pivot: rearPivot, tire: rearWheel, front: false },
    ],
    roofY: 1.1,
    frontZ: -L * 0.5,
    rearZ: L * 0.5,
    exhaustY: def.exhaustY,
    headY: def.headY,
    pedalCrank,
    pedals,
  };
}

export function buildCarBody(
  parent: THREE.Group,
  def: BodyDef,
  mats: CarMats,
  plate: string
): BuiltCar {
  if (def.id === 'motorcycle') {
    return buildMotorcycleBody(parent, def, mats);
  }
  if (def.id === 'bicycle') {
    return buildBicycleBody(parent, def, mats);
  }
  if (def.sportCalipers) {
    return buildPorsche911(parent, def, mats, plate);
  }
  return buildToyotaCamry(parent, def, mats, plate);
}
