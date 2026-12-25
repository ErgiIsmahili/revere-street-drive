/** Balloon tires on chrome rims, 36 crossed spokes, and hubs. Built around the X axis, axle at the origin. */
import { TIRE_CORE } from './plan.mjs';
import { facing, join, lathe, nut, plate, rounded, tube, v } from './shapes.mjs';

const X = v(1, 0, 0);
const ORIGIN = v(0, 0, 0);
const turned = (profile, options) => lathe(profile, options).move(facing(ORIGIN, X));
const both = (half) => [...half.map(([x, r]) => [-x, r]).reverse(), ...half];
const polar = (x, r, deg) => v(x, Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r);

/** A round tire with three ribs of tread and pale walls. */
function tire() {
  const round = (x, sink = 0) => [x, TIRE_CORE + Math.sqrt(0.027 ** 2 - x * x) - sink];
  const half = [
    round(0.0062), round(0.0066, 0.0016), round(0.0084, 0.0016), round(0.0088),
    round(0.0192), [0.0202, 0.3243], [0.0252, 0.3182], [0.027, 0.309], [0.026, 0.299], [0.0222, 0.2912], [0.0152, 0.2852],
  ];
  const profile = both(half);
  const wall = 5;
  return turned(profile, {
    sides: 60,
    crease: 38,
    finish: (_, i) => (i < wall || i >= profile.length - 1 - wall ? 'wall' : 'rubber'),
  }).tint((p) => {
    // Road dust works its way up from the tread
    const r = Math.hypot(p.y, p.z);
    return r > 0.3225 ? 1 : 1 - 0.16 * Math.max(0, (r - 0.31) / 0.0125) ** 2;
  });
}

function rim() {
  const half = [[0.0068, 0.2678], [0.0146, 0.2708], [0.0171, 0.2775], [0.0178, 0.2862], [0.0166, 0.2882], [0.0148, 0.2868]];
  return turned(both(half).reverse(), { sides: 48, finish: 'chrome', crease: 32 });
}

/**
 * Spokes run from the two hub flanges to the rim, each crossing three others on its side. `flange` gives x and
 * radius of the holes on the left and right.
 */
function spokes(flange) {
  const out = [];
  for (const side of [0, 1])
    for (let i = 0; i < 18; i++) {
      const at = i * 20 + side * 10;
      const pulling = i % 2 === 0;
      const { x, r } = flange[side];
      const away = Math.sign(x);
      const hub = polar(x + away * (pulling ? 0.0026 : -0.0026), r, at);
      const end = polar(away * 0.0028, 0.2682, at + (pulling ? 60 : -60));
      const way = end.clone().sub(hub).normalize();
      const nipple = end.clone().addScaledVector(way, -0.0125);
      out.push(
        tube([hub, nipple], { r: 0.00115, sides: 4, finish: 'steel', ends: 'open', fade: 0 }),
        tube([nipple, end], { r: 0.002, sides: 4, finish: 'steel', ends: 'open' })
      );
    }
  return join(out);
}

function valve() {
  const a = 5;
  return join(
    tube([polar(0, 0.268, a), polar(0, 0.2495, a)], { r: 0.0026, sides: 6, finish: 'brass' }),
    tube([polar(0, 0.2495, a), polar(0, 0.2375, a)], { r: 0.0036, sides: 6, finish: 'rubber', ends: 'round' })
  );
}

/** An amber reflector between the spokes. */
function reflector() {
  const lens = plate(rounded([[-0.0095, -0.029], [0.0095, -0.029], [0.0125, 0.029], [-0.0125, 0.029]], 0.005, 2), { thick: 0.0078, finish: 'amber', bevel: 0.0014 });
  const frame = plate(rounded([[-0.0115, -0.0325], [0.0115, -0.0325], [0.0148, 0.0325], [-0.0148, 0.0325]], 0.006, 2), { thick: 0.0052, finish: 'black' });
  return join(lens, frame).move(facing(polar(0, 0.196, 185), polar(0, 1, 185), X));
}

const axle = (half) => tube([v(-half, 0, 0), v(half, 0, 0)], { r: 0.0047, sides: 8, finish: 'steel' });
const nuts = (x) => [
  nut(v(x, 0, 0), X, { across: 0.0155, high: 0.0085 }),
  nut(v(-x, 0, 0), v(-1, 0, 0), { across: 0.0155, high: 0.0085 }),
  ...[1, -1].map((s) => lathe([[0, 0.0098], [0.0018, 0.0098], [0.0018, 0.004]], { sides: 14, finish: 'steel' }).move(facing(v(s * (x - 0.0018), 0, 0), v(s, 0, 0)))),
];

/** Both wheels come in two parts: what can be shaded, and the spokes, too thin for that. */
const wheel = (hub, half, flange) => [join(tire(), rim(), valve(), reflector(), hub, axle(half)), spokes(flange)];

/** The front hub has a drum brake inside its left end. */
export function frontWheel() {
  const hub = [
    [-0.0415, 0.0428], [-0.0415, 0.0462], [-0.0395, 0.0478], [-0.0262, 0.0478], [-0.0236, 0.0492], [-0.0212, 0.0492], [-0.0206, 0.0452],
    [-0.0182, 0.031], [-0.0105, 0.0182], [0, 0.0148], [0.0165, 0.0148], [0.0252, 0.0182], [0.0282, 0.0226], [0.0288, 0.0318], [0.0312, 0.0318], [0.0318, 0.0226], [0.0356, 0.0172], [0.043, 0.0138], [0.0432, 0.0055],
  ];
  const flange = [{ x: -0.0224, r: 0.0466 }, { x: 0.03, r: 0.0285 }];
  return wheel(turned(hub, { sides: 20, finish: 'steel', crease: 34 }), 0.0625, flange);
}

/** The rear hub brakes when pedaled backward, and carries the chain's cog, which turns on its own. */
export function rearWheel() {
  const hub = [
    [-0.0435, 0.0125], [-0.0432, 0.0205], [-0.0365, 0.0232], [-0.0322, 0.0242], [-0.0316, 0.0338], [-0.0288, 0.0338], [-0.0282, 0.0244], [-0.02, 0.0196],
    [0, 0.0182], [0.02, 0.0196], [0.0272, 0.0244], [0.0278, 0.0338], [0.0306, 0.0338], [0.0312, 0.0246], [0.036, 0.022], [0.0362, 0.012],
  ];
  const flange = [{ x: -0.0302, r: 0.0306 }, { x: 0.0292, r: 0.0306 }];
  return wheel(turned(hub, { sides: 20, finish: 'chrome', crease: 34 }), 0.0735, flange);
}

export { nuts, turned, polar };
// DEBUG
export const PARTS = { tire, rim, valve, reflector, spokes: () => spokes([{ x: -0.03, r: 0.03 }, { x: 0.03, r: 0.03 }]), frontWheel, rearWheel };
