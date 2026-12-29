/**
 * The street-level railroad crossing in Oak Island, where Bridge Street and Oak Island Road meet over the commuter rail.
 * What stands there, and how many of each, comes from the federal crossing inventory (crossing 053862F, public domain):
 * two gates, two masts with lights to the front and back, one pair to the side, crossbucks, track plaques, stop lines,
 * markings, lane dividers on both approaches, and a surface of asphalt and timber, 25 by 30 feet. The inventory gives no
 * distances, so everything stands where the national rules for signs put it. Gates and lights are at rest: no trains run
 * on this line in the game.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTerrainHeight } from '../data/elevation';
import { REVERE_CITY } from '../data/revereCity';
import { Faces, lettering, plain, tube } from './beachmontStation';
import { BLUE_LINE_RAILWAY_INDICES } from './blueLine';
import { snowHold } from './groundCover';
import type { SpatialChunkManager } from './spatialChunks';
import type { SpatialColliderGrid } from './spatialGrid';

type V3 = [number, number, number];
type P2 = [number, number];

/** The street through the crossing, from west to east. */
const STREET: P2[] = [[529, -766], [575, -740], [588, -734], [598.2, -727.9], [646, -704]];
/** Middle of the crossing along it, between the two tracks. */
const MIDDLE = 3;
/** Which way the tracks run, and the way square to them. */
const TRACK: P2 = [-0.486, 0.874];
const ACROSS: P2 = [0.874, 0.486];
const HALF_STREET = 3.95;
/** From the middle to the four rails. */
const RAILS = [-2.37, -0.93, 0.93, 2.37];
const ROAD_Y = 0.075;

const commuterTracks: [P2, P2][] = REVERE_CITY.railways.flatMap((line, i) =>
  BLUE_LINE_RAILWAY_INDICES.has(i) ? [] : line.slice(1).map((b, j): [P2, P2] => [[line[j][0], line[j][1]], [b[0], b[1]]])
);
/** On the commuter rail's tracks, or closer beside them than a train passes. */
export function onCommuterTracks(x: number, z: number, r = 2.4): boolean {
  return commuterTracks.some(([[ax, az], [bx, bz]]) => {
    if (x < Math.min(ax, bx) - r || x > Math.max(ax, bx) + r || z < Math.min(az, bz) - r || z > Math.max(az, bz) + r) return false;
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    return Math.hypot(x - ax - ex * t, z - az - ez * t) < r;
  });
}

/** A spot `s` meters along the street from the crossing (east is +) and `side` meters off its middle (south is +). */
function spot(s: number, side: number): { p: P2; along: P2 } {
  let i = MIDDLE;
  let rest = Math.abs(s);
  const step = s < 0 ? -1 : 1;
  for (;;) {
    const [a, b] = [STREET[i], STREET[i + step]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (rest <= l || !STREET[i + 2 * step]) {
      const d: P2 = [((b[0] - a[0]) / l) * step, ((b[1] - a[1]) / l) * step];
      return { p: [a[0] + d[0] * rest * step - d[1] * side, a[1] + d[1] * rest * step + d[0] * side], along: d };
    }
    rest -= l;
    i += step;
  }
}

function picture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const sign = (map: THREE.Texture): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.5, side: THREE.FrontSide });

function crossbuckPicture(words: boolean): THREE.CanvasTexture {
  return picture(512, 512, (g) => {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 62px Helvetica, Arial, sans-serif';
    for (const [turn, left, right] of [[-Math.PI / 4, 'RAIL', 'ROAD'], [Math.PI / 4, 'CROSS', 'ING']] as [number, string, string][]) {
      g.save();
      g.translate(256, 256);
      g.rotate(turn);
      g.fillStyle = '#f3f4f2';
      g.fillRect(-250, -46, 500, 92);
      if (words) {
        g.fillStyle = '#141414';
        g.fillText(left, -150, 4, 170);
        g.fillText(right, 150, 4, 170);
      }
      g.restore();
    }
  });
}
const tracksPicture = (): THREE.CanvasTexture => picture(270, 180, (g) => {
  g.fillStyle = '#f3f4f2';
  g.fillRect(75, 0, 120, 100);
  g.fillRect(0, 90, 270, 90);
  g.fillStyle = '#141414';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 92px Helvetica, Arial, sans-serif';
  g.fillText('2', 135, 52);
  g.font = '700 62px Helvetica, Arial, sans-serif';
  g.fillText('TRACKS', 135, 138, 252);
});
/** Round yellow warning ahead of the crossing. */
const aheadPicture = (): THREE.CanvasTexture => picture(256, 256, (g) => {
  for (const [r, color] of [[127, '#141414'], [121, '#f6c515']] as [number, string][]) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(128, 128, r, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = '#141414';
  g.lineWidth = 17;
  g.beginPath();
  for (const k of [-1, 1]) {
    g.moveTo(128 - 84 * k, 44);
    g.lineTo(128 + 84 * k, 212);
  }
  g.stroke();
  g.fillStyle = '#141414';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 76px Helvetica, Arial, sans-serif';
  g.fillText('R', 46, 132);
  g.fillText('R', 210, 132);
});
/** Yellow diamond: tracks beside this street, to the right (or the left), crossed by the street that turns off or goes through ahead. */
const besidePicture = (through: boolean, left: boolean): THREE.CanvasTexture => picture(256, 256, (g) => {
  if (left) {
    g.translate(256, 0);
    g.scale(-1, 1);
  }
  const diamond = (r: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(128, 128 - r);
    g.lineTo(128 + r, 128);
    g.lineTo(128, 128 + r);
    g.lineTo(128 - r, 128);
    g.fill();
  };
  diamond(128, '#141414');
  diamond(119, '#f6c515');
  g.fillStyle = '#141414';
  g.fillRect(96, 52, 16, 152);
  g.fillRect(through ? 48 : 96, 118, through ? 160 : 112, 16);
  g.fillRect(156, 74, 5, 108);
  g.fillRect(174, 82, 5, 92);
  for (let y = 80; y < 178; y += 14) if (Math.abs(y - 126) > 10) g.fillRect(150, y, 34, 5);
});
const stopHerePicture = (): THREE.CanvasTexture => picture(240, 360, (g) => {
  g.fillStyle = '#141414';
  g.fillRect(0, 0, 240, 360);
  g.fillStyle = '#f3f4f2';
  g.fillRect(7, 7, 226, 346);
  g.fillStyle = '#141414';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 58px Helvetica, Arial, sans-serif';
  ['STOP', 'HERE', 'WHEN'].forEach((w, i) => g.fillText(w, 120, 50 + i * 58, 210));
  g.fillText('FLASHING', 120, 224, 210);
  g.lineWidth = 15;
  g.strokeStyle = '#141414';
  g.beginPath();
  g.moveTo(178, 268);
  g.lineTo(178, 318);
  g.lineTo(92, 318);
  g.stroke();
  g.beginPath();
  g.moveTo(52, 318);
  g.lineTo(100, 292);
  g.lineTo(100, 344);
  g.fill();
});

/** Asphalt and timber around the rails. The picture runs 7.6 m along the street and 9.1 m across it. */
function surfacePicture(): THREE.CanvasTexture {
  const [W, H] = [608, 728];
  const m = W / 7.6;
  return picture(W, H, (g) => {
    g.fillStyle = '#54524f';
    g.fillRect(0, 0, W, H);
    let seed = 19;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 9000; i++) {
      const v = 62 + rnd() * 52;
      g.fillStyle = `rgba(${v},${v - 1},${v - 4},0.6)`;
      g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    for (const r of RAILS) {
      const x = W / 2 + r * m;
      for (const side of [-1, 1]) {
        // Beams about 2.4 m long lie along each rail, two inside and one outside
        const inside = Math.sign(side) !== Math.sign(r - (r < 0 ? -1.65 : 1.65));
        for (let n = 0; n < (inside ? 2 : 1); n++) {
          const x0 = x + side * (0.1 + n * 0.25) * m + (side < 0 ? -0.24 * m : 0);
          for (let k = 0; k < 4; k++) {
            const tone = 70 + rnd() * 26;
            g.fillStyle = `rgb(${tone + 12},${tone + 4},${tone - 8})`;
            g.fillRect(x0, (k * H) / 4 + 1, 0.235 * m, H / 4 - 2);
            g.fillStyle = 'rgba(38,33,28,0.5)';
            for (let l = 0; l < 7; l++) g.fillRect(x0 + rnd() * 0.22 * m, (k * H) / 4 + rnd() * 60, 1, 60 + rnd() * 60);
            for (const y of [0.12, 0.88]) g.fillRect(x0 + 0.1 * m, ((k + y) * H) / 4, 4, 4);
          }
        }
      }
      g.fillStyle = '#1d1b1a';
      g.fillRect(x - 0.1 * m, 0, 0.2 * m, H);
      const shine = g.createLinearGradient(x - 0.037 * m, 0, x + 0.037 * m, 0);
      shine.addColorStop(0, '#6d5b50');
      shine.addColorStop(0.3, '#d3d6d8');
      shine.addColorStop(0.7, '#d3d6d8');
      shine.addColorStop(1, '#6d5b50');
      g.fillStyle = shine;
      g.fillRect(x - 0.037 * m, 0, 0.075 * m, H);
    }
  });
}

/** The cross and two letters on the pavement of an approach, seen from the driver who comes up to it. */
const pavementPicture = (): THREE.CanvasTexture => picture(256, 640, (g) => {
  g.strokeStyle = g.fillStyle = '#e4e3dc';
  g.fillRect(0, 0, 256, 44);
  g.fillRect(0, 596, 256, 44);
  g.lineWidth = 30;
  g.beginPath();
  g.moveTo(30, 92);
  g.lineTo(226, 548);
  g.moveTo(226, 92);
  g.lineTo(30, 548);
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 100px Helvetica, Arial, sans-serif';
  for (const x of [48, 208]) {
    g.save();
    g.translate(x, 330);
    g.scale(0.85, 1.9);
    g.fillText('R', 0, 0);
    g.restore();
  }
  // Worn by tires
  g.globalCompositeOperation = 'destination-out';
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) g.fillRect(rnd() * 256, rnd() * 640, 1 + rnd() * 4, 1 + rnd() * 3);
});

export function buildOakIslandCrossing(parent: THREE.Group, collider: SpatialColliderGrid, chunks: SpatialChunkManager): void {
  const root = new THREE.Group();
  const ground = (x: number, z: number): number => getTerrainHeight(x, z);
  const k = {
    steel: plain(0xb4b9bd, 0.42, 0.55),
    black: plain(0x17191b, 0.7),
    base: plain(0xa7a49c, 0.92),
    lens: plain(0x4a0b0b, 0.18, 0.1),
    red: plain(0xc4231f, 0.55),
    white: plain(0xf0f0ec, 0.55),
    yellow: plain(0xe9b21c, 0.6),
    cabinet: plain(0xb9bfc3, 0.38, 0.5),
    paint: snowHold(new THREE.MeshStandardMaterial({ color: 0xe4e3dc, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0),
    back: plain(0x9ca2a6, 0.5, 0.4),
  };
  const f = new Faces();

  // ---- asphalt and timber between and beside the rails, sloping down to the street at both ends
  {
    const [cx, cz] = STREET[MIDDLE];
    const rows = [-5, -3.8, -2.4, -0.8, 0.8, 2.4, 3.8, 5];
    const cols = 6;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    rows.forEach((t, j) => {
      for (let i = 0; i <= cols; i++) {
        const w = (i / cols - 0.5) * 9.1;
        const [x, z] = [cx + ACROSS[0] * t + TRACK[0] * w, cz + ACROSS[1] * t + TRACK[1] * w];
        pos.push(x, ground(x, z) + (Math.abs(t) > 4 ? ROAD_Y - 0.03 : 0.185), z);
        uv.push(Math.min(1, Math.max(0, t / 7.6 + 0.5)), i / cols);
        if (i < cols && j) {
          const a = (j - 1) * (cols + 1) + i;
          idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    if ((g.attributes.normal as THREE.BufferAttribute).getY(10) < 0) {
      for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
      g.setIndex(idx);
      g.computeVertexNormals();
    }
    const m = new THREE.Mesh(g, snowHold(new THREE.MeshStandardMaterial({ map: surfacePicture(), roughness: 0.88 }), 0)); // plowed like the street
    m.receiveShadow = true;
    root.add(m);
  }

  /** Paint on the street: from `s0` to `s1` along it and from `a` to `b` off its middle. */
  const painted = (m: THREE.Material, s0: number, s1: number, a: number, b: number): void => {
    const n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / 1.5));
    const at = (s: number, side: number): V3 => {
      const { p } = spot(s, side);
      return [p[0], ground(...p) + ROAD_Y + 0.014, p[1]];
    };
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      pos.push(...at(s, a), ...at(s, b));
      uv.push(0, i / n, 1, i / n);
      // Faces up, whichever way it runs
      if (i) idx.push(...((s1 - s0) * (b - a) < 0 ? [2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1] : [2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, m);
    root.add(mesh);
  };

  /** A flat sign or lamp plate facing `to`, `w` by `h`, its middle at height `y` above the ground at `p`. */
  const face = (m: THREE.Material, p: P2, y: number, to: P2, w: number, h: number, out = 0.05, back: THREE.Material | null = k.back): void => {
    const g0 = ground(...p);
    const [rx, rz] = [to[1], -to[0]];
    const q = (u: number, v: number, o: number): V3 => [p[0] + rx * u * w * 0.5 + to[0] * o, g0 + y + (v * h) / 2, p[1] + rz * u * w * 0.5 + to[1] * o];
    f.quad(m, q(-1, -1, out), q(1, -1, out), q(1, 1, out), q(-1, 1, out), true);
    if (back) f.quad(back, q(1, -1, out - 0.012), q(-1, -1, out - 0.012), q(-1, 1, out - 0.012), q(1, 1, out - 0.012), true);
  };
  const disc = (m: THREE.Material, p: V3, to: P2, r: number, deep: number): void => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, deep, 20), m);
    mesh.position.set(...p);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(to[0], 0, to[1]));
    mesh.castShadow = true;
    root.add(mesh);
  };
  const post = (p: P2, h: number, r = 0.03): void => {
    const y = ground(...p);
    tube(root, k.steel, [p[0], y - 0.3, p[1]], [p[0], y + h, p[1]], r);
    collider.addBarrierSegment(p[0] - 0.09, p[1], p[0] + 0.09, p[1]);
  };
  /** Two red lamps side by side on black disks, with hoods. */
  const lamps = (p: P2, y: number, to: P2): void => {
    const g0 = ground(...p) + y;
    const [rx, rz] = [to[1], -to[0]];
    tube(root, k.steel, [p[0] - rx * 0.38, g0, p[1] - rz * 0.38], [p[0] + rx * 0.38, g0, p[1] + rz * 0.38], 0.025, 6);
    for (const u of [-0.38, 0.38]) {
      const at = (o: number): V3 => [p[0] + rx * u + to[0] * o, g0, p[1] + rz * u + to[1] * o];
      disc(k.black, at(0.13), to, 0.3, 0.015);
      disc(k.lens, at(0.15), to, 0.15, 0.03);
      const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.26, 16, 1, true, Math.PI * 0.75, Math.PI * 1.5), k.black);
      hood.material.side = THREE.DoubleSide;
      hood.position.set(...at(0.27));
      hood.rotation.set(Math.PI / 2, 0, 0, 'YXZ');
      hood.rotation.y = Math.atan2(to[0], to[1]);
      root.add(hood);
    }
  };

  const crossbuck = [sign(crossbuckPicture(true)), sign(crossbuckPicture(false))];
  const tracks = sign(tracksPicture());
  const ahead = sign(aheadPicture());
  const noHorn = sign(lettering([['NO', 74, '#141414'], ['TRAIN', 74, '#141414'], ['HORN', 74, '#141414']], '#f6c515', 300, 270, '#141414'));
  const stopHere = sign(stopHerePicture());
  const report = sign(lettering([['REPORT EMERGENCY', 34, '#ffffff'], ['CROSSING 053862F', 36, '#ffffff']], '#1a4c9c', 360, 150, '#ffffff'));
  const pavement = snowHold(new THREE.MeshStandardMaterial({ map: pavementPicture(), alphaTest: 0.4, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0);

  // ---- one side of the tracks after the other: what drivers coming from there meet. They keep right.
  for (const end of [-1, 1]) {
    const right = -end;
    const s = (d: number): number => end * d;

    // Mast: gate, crossbuck, plaque and lights
    const { p, along } = spot(s(6.1), right * (HALF_STREET + 1.15));
    const to: P2 = [along[0] * end, along[1] * end];
    const away: P2 = [-to[0], -to[1]];
    const y = ground(...p);
    f.box(k.base, p[0] - 0.35, p[0] + 0.35, y - 0.4, y + 0.12, p[1] - 0.35, p[1] + 0.35);
    tube(root, k.steel, [p[0], y, p[1]], [p[0], y + 4.5, p[1]], 0.065);
    collider.addBarrierSegment(p[0] - 0.3, p[1], p[0] + 0.3, p[1]);
    face(crossbuck[0], p, 3.95, to, 1.22, 1.22, 0.1, null);
    face(crossbuck[1], p, 3.95, away, 1.22, 1.22, 0.09, null);
    face(tracks, p, 3.12, to, 0.62, 0.41, 0.09);
    lamps(p, 2.5, to);
    lamps(p, 2.5, away);
    // The fifth pair looks up Hansen Terrace
    if (end < 0) lamps(p, 2.0, [to[0] * 0.5 + to[1] * 0.866, to[1] * 0.5 - to[0] * 0.866]);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.13, 14), k.cabinet);
    bell.position.set(p[0], y + 4.58, p[1]);
    root.add(bell);
    face(report, p, 1.5, to, 0.36, 0.15, 0.09);

    // Gate arm, raised: it swings down over the lane of the drivers it stops
    const over: P2 = [-along[1] * -right, along[0] * -right];
    const foot: V3 = [p[0] + over[0] * 0.42 + to[0] * 0.12, y + 1.15, p[1] + over[1] * 0.42 + to[1] * 0.12];
    f.box(k.cabinet, foot[0] - 0.24, foot[0] + 0.24, y + 0.75, y + 1.5, foot[2] - 0.24, foot[2] + 0.24);
    const lean = (8 * Math.PI) / 180;
    const arm = (d: number): V3 => [foot[0] + over[0] * Math.sin(lean) * d, foot[1] + Math.cos(lean) * d, foot[2] + over[1] * Math.sin(lean) * d];
    for (let i = 0; i < 12; i++) tube(root, i % 2 ? k.white : k.red, arm(0.5 + i * 0.4), arm(0.9 + i * 0.4), 0.05 - i * 0.0016, 6);
    tube(root, k.steel, arm(-0.9), arm(0.5), 0.05, 6);
    tube(root, k.black, arm(-1.0), arm(-0.62), 0.17, 10);
    for (const d of [2.1, 3.7, 5.2]) {
      const q = arm(d);
      disc(k.lens, [q[0] + to[0] * 0.09, q[1], q[2] + to[1] * 0.09], to, 0.055, 0.09);
    }

    // Stop line, and the sign beside it
    painted(k.paint, s(8.6), s(9.2), 0.25 * right, (HALF_STREET - 0.25) * right);
    const stop = spot(s(9.0), right * (HALF_STREET + 0.9)).p;
    post(stop, 2.6);
    face(stopHere, stop, 2.1, to, 0.61, 0.91, 0.04);

    // Cross and letters on the pavement, read by the driver coming up to them
    const [near, far] = end < 0 ? [22, 29.5] : [21, 28.5];
    painted(pavement, s(far), s(near), 0.45 * right, (HALF_STREET - 0.45) * right);

    // Warning well ahead
    const warn = spot(s(end < 0 ? 44 : 35), right * (HALF_STREET + 1.0)).p;
    const facing = spot(s(end < 0 ? 44 : 35), 0).along;
    const back: P2 = [facing[0] * end, facing[1] * end];
    post(warn, 2.75);
    face(ahead, warn, 2.3, back, 0.91, 0.91, 0.04);
    face(noHorn, warn, 1.5, back, 0.61, 0.5, 0.04);

    // Lane dividers: a low curb with bendable posts. On the west side they start past the turn into Hansen Terrace.
    for (let d = end < 0 ? 17.4 : 9.6, n = 0; n < 13; n++, d += 2.4) {
      const [a, b] = [spot(s(d), 0), spot(s(d + 2.1), 0)];
      const [ya, yb] = [ground(...a.p) + ROAD_Y, ground(...b.p) + ROAD_Y];
      const off: P2 = [-a.along[1] * 0.1, a.along[0] * 0.1];
      const c = (q: P2, h: number, w: number): V3 => [q[0] + off[0] * w, h, q[1] + off[1] * w];
      for (const w of [-1, 1]) {
        const quad: V3[] = [c(a.p, ya, w), c(b.p, yb, w), c(b.p, yb + 0.08, w * 0.6), c(a.p, ya + 0.08, w * 0.6)];
        if (w * end > 0) f.quad(k.yellow, quad[0], quad[1], quad[2], quad[3]);
        else f.quad(k.yellow, quad[1], quad[0], quad[3], quad[2]);
      }
      const lid: V3[] = [c(a.p, ya + 0.08, -0.6), c(a.p, ya + 0.08, 0.6), c(b.p, yb + 0.08, 0.6), c(b.p, yb + 0.08, -0.6)];
      if (end > 0) f.quad(k.yellow, lid[0], lid[1], lid[2], lid[3]);
      else f.quad(k.yellow, lid[3], lid[2], lid[1], lid[0]);
      const [x, z] = spot(s(d + 1.05), 0).p;
      const base = ground(x, z) + ROAD_Y + 0.07;
      tube(root, k.yellow, [x, base, z], [x, base + 0.86, z], 0.04, 8);
      for (const h of [0.5, 0.7]) tube(root, k.white, [x, base + h, z], [x, base + h + 0.08, z], 0.043, 8);
    }
  }

  // ---- signs on the side streets that run beside the tracks: Woodland Road and Glendale Street
  for (const [through, p, to] of [[true, [530.9, -779], [0.46, -0.888]], [false, [653.8, -727], [0.485, -0.874]]] as [boolean, P2, P2][]) {
    if (collider.touches(...p, 0.25)) continue;
    post(p, 2.75);
    face(sign(besidePicture(through, through)), p, 2.35, to, 0.95, 0.95, 0.04);
    if (through) face(noHorn, p, 1.55, to, 0.61, 0.5, 0.04);
  }

  // ---- cabinet with the gate's controls, on whichever side of the street has room
  for (const [t, w] of [[-6.4, 9], [6.4, 9], [6.4, -9], [-6.4, -9]]) {
    const [cx, cz] = STREET[MIDDLE];
    const [x, z] = [cx + ACROSS[0] * t + TRACK[0] * w, cz + ACROSS[1] * t + TRACK[1] * w];
    if (collider.touches(x, z, 1.7)) continue;
    const y = ground(x, z);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.1, 1.8), k.cabinet);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.08, 1.96), k.steel);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 2.3), k.base);
    for (const [m, h] of [[box, 1.2], [lid, 2.28], [slab, -0.1]] as [THREE.Mesh, number][]) {
      m.position.set(x, y + h, z);
      m.rotation.y = Math.atan2(TRACK[0], TRACK[1]);
      m.castShadow = m.receiveShadow = true;
      root.add(m);
    }
    const [hx, hz] = [TRACK[0] * 0.9, TRACK[1] * 0.9];
    for (const o of [-0.6, 0.6]) collider.addBarrierSegment(x - hx + ACROSS[0] * o, z - hz + ACROSS[1] * o, x + hx + ACROSS[0] * o, z + hz + ACROSS[1] * o);
    break;
  }
  f.finish(root);

  // ---- one mesh for each material, out of sight from far away
  const sets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const child of root.children as THREE.Mesh[]) {
    child.updateMatrix();
    const m = child.material as THREE.Material;
    sets.set(m, [...(sets.get(m) ?? []), child.geometry.applyMatrix4(child.matrix)]);
  }
  for (const [m, parts] of sets) {
    const mesh = new THREE.Mesh(mergeGeometries(parts, false), m);
    mesh.name = 'OakIslandCrossing';
    const paint = m === k.paint || m === pavement;
    mesh.castShadow = !paint;
    mesh.receiveShadow = true;
    mesh.renderOrder = paint ? 1 : 0;
    parent.add(mesh);
    chunks.register(mesh, STREET[MIDDLE][0], STREET[MIDDLE][1], 80, 420, paint ? 0 : 90);
  }
}
