/** What the legs move: cranks, chainring, pedals, chain and cog, and the guard over them. */
import { ARM_X, BRACKET, CHAIN_X, COG_TEETH, CRANK, PEDAL_X, PITCH, REAR_AXLE, RING_TEETH } from './plan.mjs';
import { Shape, along, bent, block, curve, dense, facing, flat, join, lathe, lengthOf, nut, plate, pointAt, rivet, rounded, sideways, sweep, tube, v } from './shapes.mjs';
import { turned } from './wheels.mjs';
import { Weld } from './weld.mjs';

const X = v(1, 0, 0);
const TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const pitchRadius = (teeth) => PITCH / 2 / Math.sin(Math.PI / teeth);
const RING = pitchRadius(RING_TEETH);
const COG = pitchRadius(COG_TEETH);

/** Outline of a toothed wheel. `at` is the angle of one gap between teeth. */
function teeth(count, at) {
  const r = pitchRadius(count);
  return flat(
    Array.from({ length: count }, (_, i) => {
      const a = at + (TAU * i) / count;
      const step = TAU / count;
      return [[a - step * 0.17, r - 0.004], [a + step * 0.17, r - 0.004], [a + step * 0.42, r + 0.003], [a + step * 0.58, r + 0.003]];
    }).flat().map(([a, d]) => [Math.cos(a) * d, Math.sin(a) * d])
  );
}

// ---------------------------------------------------------------- the chain's way

/** Where the chain runs, seen from the side as [z, y], starting on top of the cog and going forward. */
function chainPath() {
  const dz = BRACKET.z - REAR_AXLE.z;
  const dy = BRACKET.y - REAR_AXLE.y;
  const apart = Math.hypot(dz, dy);
  const line = Math.atan2(dy, dz);
  const open = Math.acos((COG - RING) / apart);
  const on = (c, r, a) => v(CHAIN_X, c.y + Math.sin(a) * r, c.z + Math.cos(a) * r);
  // Angles, seen from the right, where the straight runs leave the two wheels
  const top = line - open;
  const low = line + open;
  const out = [on(REAR_AXLE, COG, top)];
  const arc = (c, r, from, to) => {
    const n = Math.ceil(Math.abs(to - from) / 0.03);
    for (let i = 0; i <= n; i++) out.push(on(c, r, from + ((to - from) * i) / n));
  };
  arc(BRACKET, RING, top, low);
  // The lower run hangs a little
  const a = out[out.length - 1].clone();
  const b = on(REAR_AXLE, COG, low);
  arc(REAR_AXLE, COG, low, top + TAU);
  const total = lengthOf(out);
  const links = 2 * Math.round(total / PITCH / 2);
  const slack = links * PITCH - total;
  const span = a.distanceTo(b);
  const sag = Math.sqrt(Math.max(0, (3 * span * slack) / 8));
  const before = out.findIndex((p) => p.equals(a));
  const hang = Array.from({ length: 23 }, (_, i) => {
    const t = (i + 1) / 24;
    return a.clone().lerp(b, t).add(v(0, -4 * sag * t * (1 - t), 0));
  });
  out.splice(before + 1, 0, ...hang);
  return { path: dense(out, 0.004), links, sag, slack };
}

const route = chainPath();
if (process.env.DEBUG) console.log('chain', route.links, 'links, sag', route.sag, 'slack', route.slack);

/** Joints of the chain, one link apart, all the way round. */
const joints = (() => {
  const loop = [...route.path, route.path[0].clone()];
  const s = along(loop);
  return Array.from({ length: route.links }, (_, i) => pointAt(loop, i / route.links, s));
})();
const joint = (i) => joints[((i % joints.length) + joints.length) % joints.length];

/** Angle of a gap in the teeth, so that they sit between the chain's rollers. */
function gapAngle(middle) {
  const near = joints.filter((p) => Math.abs(Math.hypot(p.y - middle.y, p.z - middle.z) - (middle === BRACKET ? RING : COG)) < 2e-5);
  const p = near[near.length >> 1];
  return Math.atan2(p.y - middle.y, p.z - middle.z);
}

/**
 * The chain. All links are alike, wide at one end and narrow at the other, so when every link has moved to the
 * place of the next one the chain looks the same again: `slide` gives that step, and the game repeats it.
 */
export function chain() {
  const shape = new Shape();
  const owner = [];
  for (let i = 0; i < route.links; i++) {
    const link = new Shape();
    // Behind the guard nobody sees more than the plates
    const hidden = joint(i).y > BRACKET.y + 0.055 && joint(i).z > BRACKET.z - 0.03 && joint(i).z < REAR_AXLE.z - 0.03;
    const half = PITCH / 2;
    const outline = [[-half - 0.0042, 0], [-half - 0.0006, 0.0039], [0, 0.0027], [half + 0.0006, 0.0039], [half + 0.0042, 0]];
    const full = [...outline, ...outline.slice(1, -1).reverse().map(([a, b]) => [a, -b])];
    for (const side of [1, -1]) {
      const plateShape = new Shape();
      const wide = (a) => side * mix(0.0048, 0.0034, Math.min(1, Math.max(0, (a + half - 0.001) / (PITCH - 0.002))));
      plateShape.points.push(...full.map(([a, b]) => v(wide(a), b, a)));
      const n = full.length;
      const face = (a, b, c) => (side > 0 ? [a, b, c, 'chain'] : [a, c, b, 'chain']);
      for (let j = 1; j < n - 1; j++) plateShape.faces.push(face(0, j, j + 1));
      plateShape.smooth(50);
      if (!hidden) {
        const edge = new Shape();
        for (const inset of [0, 1]) edge.points.push(...full.map(([a, b]) => v(wide(a) - side * inset * 0.0011, b, a)));
        for (let j = 0; j < n; j++) {
          if (j === n / 2 || j === n / 2 - 1) continue; // under the wide end of the next link
          edge.faces.push(face(j, n + ((j + 1) % n), (j + 1) % n), face(j, n + j, n + ((j + 1) % n)));
        }
        link.add(edge.smooth(60));
        link.add(lathe([[0.0004, 0.0019], [0.0004, 0]], { sides: 5, finish: 'steel' }).move(facing(v(side * 0.0048, 0, -half), v(side, 0, 0))));
      }
      link.add(plateShape);
    }
    if (!hidden) link.add(tube([v(-0.0032, 0, -half), v(0.0032, 0, -half)], { r: 0.0036, sides: 5, finish: 'steel', ends: 'open' }));
    link.move(linkPlace(i));
    owner.push(...link.points.map(() => i));
    shape.add(link);
  }
  const steps = Array.from({ length: route.links }, (_, i) => linkPlace(i + 1).multiply(linkPlace(i).invert()));
  return { shape, slide: (k, p) => p.clone().applyMatrix4(steps[owner[k]]).sub(p) };
}

/** Puts a link, which lies along Z, between two joints. */
function linkPlace(i) {
  const a = joint(i);
  const b = joint(i + 1);
  const t = b.clone().sub(a).normalize();
  const up = v(0, 0, 0).crossVectors(t, X);
  const place = facing(a.clone().add(b).multiplyScalar(0.5), up, t);
  return place;
}

// ---------------------------------------------------------------- turning parts

export function cog() {
  const wheel = plate(teeth(COG_TEETH, gapAngle(REAR_AXLE)), { thick: 0.0028, finish: 'steel' }).move(sideways(0, 0, 0));
  wheel.shift(CHAIN_X, 0, 0);
  const boss = turned([[0.0365, 0.0236], [0.0452, 0.0236], [0.0452, 0.028], [0.0495, 0.028], [0.0502, 0.0205], [0.0528, 0.0195], [0.0528, 0.006]], { sides: 18, finish: 'chrome' });
  return join(wheel, boss);
}

/** Five openings that leave arms like those of a starfish. */
function starfish() {
  const inner = 0.0305;
  const outer = 0.0745;
  return Array.from({ length: 5 }, (_, k) => {
    const middle = (TAU * k) / 5 + 0.3;
    const reach = (r) => TAU / 10 - Math.asin(mix(0.0118, 0.0052, (r - inner) / (outer - inner)) / r);
    const at = (r, a) => [Math.cos(middle + a) * r, Math.sin(middle + a) * r];
    const side = [0.045, 0.055, 0.0655].map((r) => at(r, reach(r)));
    const far = [0.82, 0.42, 0, -0.42, -0.82].map((f) => at(outer + (Math.abs(f) > 0.7 ? -0.0016 : 0), f * reach(outer)));
    const back = [0.0655, 0.055, 0.045].map((r) => at(r, -reach(r)));
    return flat([at(inner + 0.004, 0), at(0.0375, reach(0.0375) * 0.62), ...side, ...far, ...back, at(0.0375, -reach(0.0375) * 0.62)]);
  });
}

/** One forged piece for both cranks, with the chainring bolted to it. Cranks level, the right one forward. */
export function crank() {
  const weld = new Weld(0.009);
  const arm = (side) => {
    const x = (d) => side * d;
    const path = bent([v(x(0.03), 0, 0), v(x(0.0612), 0, 0), v(x(0.0655), 0, -side * 0.05), v(x(ARM_X), 0, -side * (CRANK - 0.004))], [0.017, 0.12]);
    return weld.bar(path, { r: (s) => [mix(0.0122, 0.0098, s), mix(0.0076, 0.0058, s)] });
  };
  const right = arm(1);
  const left = arm(-1);
  const bosses = [1, -1].map((s) => weld.bar([v(s * (ARM_X - 0.0078), 0, -s * CRANK), v(s * ARM_X, 0, -s * CRANK), v(s * (ARM_X + 0.0078), 0, -s * CRANK)], { r: 0.0128, cut: true }));
  const forged = join(
    [right, left].map((b) => weld.skin(b, { sides: 11, finish: 'chrome', tolerance: 0.0004 })),
    bosses.map((b) => weld.skin(b, { sides: 14, finish: 'chrome', tolerance: 0.0004 }))
  );
  const ring = plate(teeth(RING_TEETH, gapAngle(BRACKET)), { thick: 0.0032, finish: 'chrome', holes: starfish() }).move(sideways(CHAIN_X));
  const rims = turned([[CHAIN_X + 0.0014, 0.0806], [CHAIN_X + 0.0032, 0.0792], [CHAIN_X + 0.0032, 0.0762], [CHAIN_X + 0.0014, 0.0752]], { sides: 40, finish: 'chrome', crease: 60 });
  const middle = turned([[0.0372, 0.0238], [0.0452, 0.026], [0.0488, 0.026], [0.0496, 0.0215], [0.0545, 0.0205], [0.0552, 0.0122]], { sides: 18, finish: 'chrome' });
  const leftCone = turned([[-0.0552, 0.0122], [-0.0545, 0.0192], [-0.0482, 0.0205], [-0.0474, 0.0238], [-0.0372, 0.0238]], { sides: 18, finish: 'chrome' });
  const pin = rivet(v(CHAIN_X + 0.0015, 0, -0.0345), X, { r: 0.005, high: 0.006, finish: 'chrome' });
  return join(forged, ring, rims, middle, leftCone, pin);
}

/** A rubber block pedal in a chrome cage, lying level, around its axle at the origin. `side` is 1 for the right. */
export function pedal(side) {
  const mid = PEDAL_X - ARM_X;
  const half = 0.0465;
  const ribs = [[-0.0098, -0.0092], [-0.0045, -0.0112], [0.0045, -0.0112], [0.0098, -0.0092], [0.0112, 0], [0.0098, 0.0092], [0.0062, 0.0118], [0.0036, 0.0096], [0.0013, 0.0118], [-0.0013, 0.0118], [-0.0036, 0.0096], [-0.0062, 0.0118], [-0.0098, 0.0092], [-0.0112, 0]];
  const bar = (z) =>
    sweep([v(mid - half, 0, z), v(mid + half, 0, z)], () => ribs.map(([a, b]) => [b, a]), { finish: 'rubber', closedRing: true, crease: 45, lids: true }).outward();
  const cage = [-1, 1].map((s) =>
    plate(rounded([[-0.0375, -0.0065], [-0.031, -0.0105], [0.031, -0.0105], [0.0375, -0.0065], [0.0375, 0.0065], [0.031, 0.0105], [-0.031, 0.0105], [-0.0375, 0.0065]], 0.003, 1), { thick: 0.0022, finish: 'chrome' }).move(
      sideways(mid + s * (half + 0.0012), 0, 0)
    )
  );
  const spindle = turned([[0.007, 0.0045], [0.0072, 0.0082], [0.0115, 0.0082], [0.012, 0.0062], [mid - half, 0.0068], [mid + half, 0.0068], [mid + half + 0.006, 0.0082], [mid + half + 0.0125, 0.0066], [mid + half + 0.014, 0]], { sides: 10, finish: 'chrome' });
  const glow = [-1, 1].map((s) => block(0.058, 0.0135, 0.0026, { finish: 'amber', round: 0.0014 }).shift(mid, 0, s * 0.0352));
  const shape = join(bar(-0.0225), bar(0.0225), ...cage, spindle, ...glow);
  return side > 0 ? shape : shape.mirrored();
}

/** Parts of the bottom bracket that stay put. */
export function bracket() {
  const cup = [[0.0325, 0.029], [0.0345, 0.0302], [0.0366, 0.0296], [0.0368, 0.0225]];
  const right = turned(cup, { sides: 24, finish: 'chrome' });
  return join(right, right.mirrored()).shift(BRACKET.x, BRACKET.y, BRACKET.z);
}

// ---------------------------------------------------------------- the guard

const GUARD_X = 0.0572;

/** Lines of the name, written by hand: [x, y] with small letters one unit high, joined up. */
const NAME = [
  [[0.1, 0], [0.32, 1.0], [0.5, 1.9]],
  [[0.05, 1.5], [0.35, 1.95], [0.95, 2.0], [1.25, 1.65], [1.05, 1.22], [0.45, 1.0], [0.75, 0.75], [1.05, 0.2], [1.35, 0.02], [1.65, 0.3], [2.0, 0.72], [1.98, 0.98], [1.75, 0.95], [1.62, 0.55], [1.72, 0.12], [2.05, 0.05], [2.4, 0.4], [2.62, 0.95], [2.78, 0.5], [2.9, 0.05], [3.15, 0.5], [3.32, 0.98], [3.5, 0.82], [3.72, 0.62], [4.05, 0.74], [4.05, 0.98], [3.82, 0.95], [3.68, 0.55], [3.78, 0.12], [4.1, 0.05], [4.42, 0.45], [4.62, 1.02], [4.72, 0.86], [4.98, 0.92], [4.92, 0.5], [5.0, 0.08], [5.3, 0.2], [5.62, 0.62], [5.95, 0.76], [5.92, 0.99], [5.7, 0.95], [5.56, 0.55], [5.66, 0.12], [5.98, 0.05], [6.4, 0.36]],
];

/** The pressed steel cover over the chain, shaped like a hockey stick, with the maker's name on it. */
export function guard() {
  const s = along(route.path);
  const from = s.findIndex((_, i) => route.path[i].z < REAR_AXLE.z - 0.045);
  const start = pointAt(route.path, s[from], s);
  const run = [start, ...route.path.slice(from + 1)].map((p) => p.clone().setX(0));
  const until = run.findIndex((p, i) => i > 5 && p.y < BRACKET.y - 0.052 && p.z < BRACKET.z);
  const path = run.slice(0, until);
  const long = lengthOf(path);
  const profile = (t) => {
    const at = t * long;
    const back = Math.min(1, at / 0.02);
    const front = Math.min(1, (long - at) / 0.05);
    const round = Math.sqrt(1 - (1 - back) ** 2) * Math.sqrt(1 - (1 - front) ** 2 * 0.985);
    const low = mix(0.0135, 0.0215, Math.min(1, Math.max(0, (at - 0.3) / 0.14)));
    const high = 0.0205;
    const middle = (high - low) / 2;
    const n = (x) => middle + (x - middle) * round;
    return [
      [n(-low + 0.0005), GUARD_X - 0.0024], [n(-low), GUARD_X - 0.0008], [n(-low + 0.0022), GUARD_X + 0.0002], [n(-0.0065), GUARD_X + 0.0012], [n(0.0065), GUARD_X + 0.0012],
      [n(0.0139), GUARD_X + 0.0006], [n(0.0151), GUARD_X + 0.0004], [n(high - 0.0045), GUARD_X + 0.0002], [n(high - 0.0012), GUARD_X - 0.0022], [n(high), GUARD_X - 0.0062], [n(high - 0.0005), GUARD_X - 0.0135],
    ].reverse();
  };
  const ends = [0.045 / long, 1 - 0.075 / long];
  // A line along the upper edge
  const line = (s, j) => (j === 5 && s > ends[0] && s < ends[1] ? 'cream' : 'paint');
  const cover = sweep(path, profile, { finish: line, crease: 48, tolerance: 0.00035, keep: ends });
  // The name follows the upper run
  const size = 0.0088;
  const base = pointAt(path, 0.215 / long);
  const next = pointAt(path, 0.235 / long);
  const ahead = next.clone().sub(base).normalize();
  const up = v(0, 0, 0).crossVectors(ahead, X).negate();
  const letters = NAME.map((line) =>
    tube(curve(line.map(([x, y]) => base.clone().addScaledVector(ahead, x * size).addScaledVector(up, (y - 1.22) * size).setX(GUARD_X + 0.0014)), false, line.length * 5), {
      r: [0.0011, 0.00095], sides: 3, finish: 'cream', tolerance: 0.0002, up: X, fade: 0,
    })
  );
  const mounts = [0.03, 0.4].map((d) => {
    const p = pointAt(path, d / long);
    return nut(v(GUARD_X + 0.0008, p.y - 0.001, p.z), X, { across: 0.0072, high: 0.0028, dome: 0.001 });
  });
  return [cover, join(...letters, ...mounts)];
}
// DEBUG
export const PARTS = { cog, crank, pedal: () => pedal(1), guard, bracket, chainOnly: () => chain().shape };
