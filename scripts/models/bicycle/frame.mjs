/** The frame, and what is bolted to it: seat post, stays, side stand, rear fender and rack. */
import * as THREE from 'three';
import { BRACKET, FENDER, HEAD_FROM, HEAD_TO, REAR_AXLE, SEAT_TOP, STAND, STEER_FORWARD, STEER_UP, bothSides, onAxis, onSeat } from './plan.mjs';
import { bent, bezier, block, curve, dense, facing, flat, join, lathe, mix, nut, plate, rivet, rounded, sideways, tube, v, X } from './shapes.mjs';
import { Weld } from './weld.mjs';
import { fender, stay } from './fenders.mjs';

/** A cream panel between two thin lines on the seat tube, as distances from the bottom bracket. */
const PANEL = [[0.1405, 0.1432], [0.1505, 0.2035], [0.2108, 0.2135]];

/** Curved tubes brazed into one piece: a cantilever frame, whose two thin tubes run from the head to the rear axle. */
function tubes() {
  const weld = new Weld(0.013);
  const head = weld.bar(dense([onAxis(HEAD_FROM), onAxis(HEAD_TO)], 0.0035), {
    // A thicker collar at each end, where the bearings press in
    r: (s) => 0.0183 + 0.0014 * (Math.max(0, 1 - s / 0.075) ** 0.3 + Math.max(0, 1 - (1 - s) / 0.075) ** 0.3),
    cut: true,
  });
  const shell = weld.bar(dense([v(-0.034, BRACKET.y, BRACKET.z), v(0.034, BRACKET.y, BRACKET.z)], 0.004), { r: 0.0272, cut: true });
  const seat = weld.bar([0, ...PANEL.flat(), SEAT_TOP].flatMap((t, i, all) => dense([onSeat(all[Math.max(0, i - 1)]), onSeat(t)], 0.004).slice(1)), { r: 0.0159, cut: true });

  const a = onAxis(0.52);
  const b = onSeat(0.392);
  const top = weld.bar(dense(bezier(a, a.clone().add(v(0, -0.011, 0.17)), b.clone().add(v(0, 0.083, -0.161)), b), 0.004), { r: 0.0159 });
  const c = onAxis(0.436);
  const down = weld.bar(dense(bezier(c, c.clone().add(v(0, -0.136, 0.086)), BRACKET.clone().add(v(0, 0.071, -0.157)), BRACKET), 0.004), { r: 0.0172 });

  const thin = curve([
    onAxis(0.462).add(v(0.0125, 0, 0)), v(0.017, 0.7265, -0.18), v(0.0215, 0.679, -0.02), v(0.0238, 0.5775, 0.194),
    v(0.0345, 0.5475, 0.2455), v(0.044, 0.5185, 0.292), v(0.0485, 0.4715, 0.364), v(0.0605, 0.35, 0.5415),
  ], false, 260);
  const stays = curve([
    v(0.02, BRACKET.y, BRACKET.z + 0.008), v(0.0275, 0.3035, 0.14), v(0.0405, 0.3085, 0.196), v(0.0482, 0.3125, 0.25),
    v(0.0522, 0.32, 0.35), v(0.0605, 0.3325, 0.532),
  ], false, 180);
  const flip = (path) => path.map((p) => v(-p.x, p.y, p.z));
  const thinSize = (s) => mix(0.0086, 0.0068, Math.max(0, (s - 0.55) / 0.45));
  const staySize = (s) => mix(0.0115, 0.0072, s);
  const sides = [thin, flip(thin)].map((p) => weld.bar(p, { r: thinSize }));
  const lower = [stays, flip(stays)].map((p) => weld.bar(p, { r: staySize }));
  const bridges = [
    weld.bar(dense([v(-0.036, 0.5605, 0.2335), v(0.036, 0.5605, 0.2335)], 0.003), { r: 0.0058 }),
    weld.bar(dense([v(-0.033, 0.3065, 0.1665), v(0.033, 0.3065, 0.1665)], 0.003), { r: 0.0062 }),
  ];
  const paint = { finish: 'paint' };
  return join(
    weld.skin(head, { ...paint, sides: 18, tolerance: 0.0005 }),
    weld.skin(shell, { ...paint, sides: 18, tolerance: 0.0005 }),
    weld.skin(seat, {
      sides: 14,
      tolerance: 0.0005,
      keep: PANEL.flat().map((t) => t / SEAT_TOP),
      finish: (s) => (PANEL.some(([a, b]) => s * SEAT_TOP > a && s * SEAT_TOP < b) ? 'cream' : 'paint'),
    }),
    weld.skin(top, { ...paint, sides: 14, tolerance: 0.0005 }),
    weld.skin(down, { ...paint, sides: 14, tolerance: 0.0005 }),
    sides.map((bar) => weld.skin(bar, { ...paint, sides: 9, tolerance: 0.0005 })),
    lower.map((bar) => weld.skin(bar, { ...paint, sides: 9, tolerance: 0.0005 })),
    bridges.map((bar) => weld.skin(bar, { ...paint, sides: 8 }))
  );
}

/** The plates that hold the rear axle, open toward the back so the wheel can be pulled tight. */
function dropouts() {
  const slot = [[0.0235, 0.0052], [0.001, 0.0052], [-0.0028, 0.0037], [-0.0045, 0], [-0.0028, -0.0037], [0.001, -0.0052], [0.0235, -0.0052]];
  const outline = flat([
    ...slot, [0.0215, -0.0135], [0.012, -0.0175], [-0.008, -0.017], [-0.026, -0.0125], [-0.0315, -0.006], [-0.029, 0.0045],
    [-0.0215, 0.0205], [-0.0135, 0.0275], [-0.004, 0.0265], [0.003, 0.0215], [0.009, 0.0245], [0.0155, 0.0225], [0.0175, 0.016], [0.0205, 0.011],
  ]).reverse();
  return bothSides(() => plate(outline, { thick: 0.0052, finish: 'paint', bevel: 0.0008 }).move(sideways(0.061, REAR_AXLE.y, REAR_AXLE.z)));
}

function seatPost() {
  const collar = lathe([[0, 0.0162], [0, 0.0188], [0.0014, 0.0199], [0.0116, 0.0199], [0.013, 0.0188], [0.013, 0.013]], { sides: 18, finish: 'chrome' });
  const ears = [-1, 1].map((s) => block(0.0052, 0.012, 0.012, { finish: 'chrome', round: 0.0018 }).shift(s * 0.0044, 0.0065, 0.0228));
  const bolt = tube([v(-0.0135, 0.0065, 0.0238), v(0.0135, 0.0065, 0.0238)], { r: 0.003, sides: 8, finish: 'chrome' });
  const heads = [rivet(v(0.0068, 0.0065, 0.0238), X, { r: 0.0052, high: 0.0045, finish: 'chrome' }), nut(v(-0.0068, 0.0065, 0.0238), X.clone().negate(), { across: 0.009, high: 0.0045 })];
  const base = facing(onSeat(SEAT_TOP - 0.0095), onSeat(1).sub(onSeat(0)), v(0, 0, 1));
  return join(
    join(collar, ...ears, bolt, ...heads).move(base),
    tube([onSeat(SEAT_TOP - 0.02), onSeat(0.592)], { r: 0.0128, sides: 18, finish: 'chrome', ends: 'round' })
  );
}

/** A badge on the head tube: the sun over two waves, in brass on enamel. */
function badge() {
  const oval = [[0, 0.0145], [0.0016, 0.0152], [0.0026, 0.0142], [0.0022, 0.0128]];
  const rim = lathe(oval, { sides: 20, finish: 'brass', crease: 50 });
  const face = lathe([[0.0021, 0.0129], [0.003, 0.0085], [0.0033, 0]], { sides: 20, finish: 'cream', crease: 60 });
  const wave = [0, 1].map((k) =>
    tube(curve([v(-0.0092, 0.003, 0.0012), v(-0.0046, 0.0033, -0.0012), v(0, 0.0036, 0.0012), v(0.0046, 0.0033, -0.0012), v(0.0092, 0.003, 0.0012)], false, 16).map((p) => p.add(v(0, 0, k * 0.0042 - 0.0002))), {
      r: 0.0009, sides: 3, finish: 'brass', tolerance: 0.00015,
    })
  );
  const sun = lathe([[0.0024, 0.0035], [0.0042, 0.003], [0.0048, 0]], { sides: 12, finish: 'brass', crease: 60 }).shift(0, 0, -0.0058);
  const place = facing(onAxis((HEAD_FROM + HEAD_TO) / 2 + 0.001, 0.0176), STEER_FORWARD, STEER_UP.clone().negate());
  return join(rim, face, ...wave, sun).move(place.multiply(facing(v(0, 0, 0), v(0, 1, 0), v(0, 0, 1)).scale(v(0.86, 1, 1.18))));
}

/** What the side stand is bolted to, between the chain stays. */
function standMount() {
  return join(
    block(0.05, 0.008, 0.032, { finish: 'chrome' }).shift(0, 0.2715, 0.152),
    lathe([[0, 0.012], [0.012, 0.012], [0.014, 0.0095]], { sides: 12, finish: 'chrome' }).move(facing(STAND.bolt.clone().setX(-0.018), v(-1, 0, 0))),
    nut(v(0, 0.2675, 0.152), v(0, -1, 0), { across: 0.013, high: 0.006, dome: 0.002 })
  );
}

/** The leg of the side stand, folded up. `hinge` has its X axis along the bolt, and `down` is how far the leg turns around that. */
export function stand() {
  const { bolt, up, down } = STAND;
  const leg = bent([bolt, v(-0.0465, 0.2675, 0.176), v(-0.0565, 0.283, 0.27), up], 0.045);
  const [from, to] = [up.clone().sub(bolt).normalize(), down.clone().sub(bolt).normalize()];
  const across = v(0, 0, 0).crossVectors(from, to).normalize();
  return {
    shape: join(
      tube(leg, { r: (s) => mix(0.0072, 0.0058, s), sides: 8, finish: 'chrome', ends: 'round', tolerance: 0.0005 }),
      tube([leg[leg.length - 4], up], { r: 0.0078, sides: 8, finish: 'rubber', ends: 'round' })
    ),
    hinge: new THREE.Matrix4().makeBasis(across, v(0, 0, 0).crossVectors(from, across), from).setPosition(bolt),
    down: from.angleTo(to),
  };
}

/** A carrier over the rear wheel: chrome tube with three oak slats. */
function rack() {
  const y = 0.722;
  const rail = 0.0052;
  const hoop = bent([
    v(0.0165, 0.6735, 0.2385), v(0.026, 0.688, 0.268), v(0.06, y, 0.345), v(0.06, y, 0.712), v(-0.06, y, 0.712), v(-0.06, y, 0.345),
    v(-0.026, 0.688, 0.268), v(-0.0165, 0.6735, 0.2385),
  ], [0.02, 0.05, 0.042, 0.042, 0.05, 0.02]);
  const band = lathe([[-0.006, 0.0162], [-0.006, 0.0178], [0.006, 0.0178], [0.006, 0.0162]], { sides: 18, finish: 'chrome' }).move(facing(onSeat(0.4005), onSeat(1).sub(onSeat(0))));
  const cross = [0.378, 0.53, 0.676].map((z) => tube([v(-0.059, y, z), v(0.059, y, z)], { r: 0.0042, sides: 7, finish: 'chrome', ends: 'open' }));
  const slats = [-0.0355, 0, 0.0355].map((x) => {
    const shade = 1 - 0.1 * Math.abs(Math.sin(x * 90 + 0.7));
    const wood = block(0.0275, 0.0085, 0.345, { finish: 'wood', round: 0.0022 }).shift(x, y + 0.0086, 0.529).tint(() => shade);
    const screws = [0.378, 0.53, 0.676].map((z) => rivet(v(x, y + 0.0126, z), v(0, 1, 0), { r: 0.0034, high: 0.001, finish: 'brass', sides: 6 }));
    return join(wood, ...screws);
  });
  const struts = bothSides(() =>
    tube(bent([v(0.0665, 0.3565, 0.56), v(0.069, 0.45, 0.566), v(0.0655, 0.66, 0.594), v(0.0605, y - 0.002, 0.599)], 0.05), { r: 0.0042, sides: 7, finish: 'chrome', ends: 'round' })
  );
  const feet = bothSides(() => rivet(v(0.069, 0.3575, 0.56), X, { r: 0.0056, high: 0.0055, finish: 'chrome' }));
  return join(tube(hoop, { r: rail, sides: 8, finish: 'chrome', ends: 'round', tolerance: 0.0008 }), band, ...cross, ...slats, ...struts, ...feet);
}

/** A red glass reflector in a chrome ring on the end of the rear fender. */
function reflector() {
  const a = (71 * Math.PI) / 180;
  const out = v(0, Math.cos(a), Math.sin(a));
  const place = facing(REAR_AXLE.clone().addScaledVector(out, FENDER + 0.0005), out, v(0, 1, 0));
  return join(
    lathe([[-0.004, 0.011], [0.004, 0.012], [0.0065, 0.0215], [0.0125, 0.0238], [0.0148, 0.0232], [0.0152, 0.0205]], { sides: 22, finish: 'chrome', crease: 50 }),
    lathe([[0.0146, 0.0208], [0.0182, 0.0158], [0.0203, 0.0085], [0.0208, 0]], { sides: 22, finish: 'tail', crease: 60 })
  ).move(place);
}

/** The arm that keeps the coaster brake from turning, clipped to the left chain stay. */
function brakeArm() {
  const arm = plate(rounded([[-0.128, -0.0052], [0.004, -0.0105], [0.0135, 0], [0.004, 0.0105], [-0.128, 0.0052], [-0.134, 0]], [0.004, 0.008, 0.008, 0.008, 0.004, 0.003]), {
    thick: 0.003, finish: 'chrome',
  }).move(sideways(-0.0475, REAR_AXLE.y - 0.0085, REAR_AXLE.z));
  const at = v(-0.0556, 0.3258, 0.4285);
  const stay = v(-0.0085, 0.0125, 0.182).normalize();
  const band = lathe([[-0.006, 0.0082], [-0.006, 0.0104], [0.006, 0.0104], [0.006, 0.0082]], { sides: 12, finish: 'chrome' }).move(facing(at, stay));
  return join(arm, band, nut(v(-0.0492, 0.3262, 0.4285), X, { across: 0.0095, high: 0.0065 }));
}

export function frame() {
  const rearFender = fender({ middle: REAR_AXLE, from: -83, to: 92, flare: 0.012 });
  const stays = [[32, 0.0625], [79, 0.0665]].flatMap(([angle, x]) => stay(REAR_AXLE, angle, x, 0.02, 0.012));
  return join(tubes(), ...dropouts(), rearFender, seatPost(), badge(), standMount(), rack(), reflector(), brakeArm(), ...stays);
}
