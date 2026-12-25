/** Everything that turns with the handlebar: fork, front fender, lamp, stem, bar, grips, levers, cables and bell. */
import { CLAMP, FENDER, FRONT_AXLE, HEAD_FROM, HEAD_TO, STEER_FORWARD, STEER_UP, bothSides, onAxis } from './plan.mjs';
import { bent, bezier, block, curve, dense, facing, flat, join, lathe, lengthOf, nut, plate, pointAt, rivet, sweep, tube, v } from './shapes.mjs';
import { fender, stay } from './fenders.mjs';
import { Weld } from './weld.mjs';

const X = v(1, 0, 0);
const mix = (a, b, t) => a + (b - a) * t;
const alongAxis = (place) => facing(place, STEER_UP, STEER_FORWARD);

/** The right fork blade from the crown to the axle, raked forward at its foot. */
const BLADE = curve(
  [[0.004, 0.403, 0], [0.0225, 0.4, 0], [0.0405, 0.385, 0], [0.0482, 0.355, 0], [0.0495, 0.29, 0], [0.0503, 0.2, 0.0015], [0.0512, 0.11, 0.0125], [0.0522, 0.045, 0.031], [0.0528, 0.004, 0.047]].map(([x, t, f]) =>
    onAxis(t, f).add(v(x, 0, 0))
  ), false, 200
);
const bladeSize = (s) => [mix(0.0142, 0.0068, Math.max(0, (s - 0.12) / 0.88) ** 0.9), mix(0.0112, 0.0062, Math.max(0, (s - 0.12) / 0.88) ** 0.9)];

function fork() {
  const weld = new Weld(0.014);
  const steerer = weld.bar(dense([onAxis(0.383), onAxis(HEAD_FROM - 0.009)], 0.003), { r: 0.0165, cut: true });
  const left = BLADE.map((p) => v(-p.x, p.y, p.z));
  const blades = [BLADE, left].map((p) => weld.bar(p, { r: bladeSize, up: STEER_FORWARD }));
  // The feet are dipped in chrome
  const dipped = 0.745;
  const paint = (s) => (s > dipped ? 'chrome' : 'paint');
  const ends = bothSides(() =>
    plate(flat([[-0.0095, -0.0115], [0.0095, -0.0115], [0.0112, -0.002], [0.0088, 0.0125], [0.0052, 0.03], [-0.0052, 0.03], [-0.0088, 0.0125], [-0.0112, -0.002]]), { thick: 0.0046, finish: 'chrome', bevel: 0.0008 }).move(
      facing(FRONT_AXLE.clone().add(v(0.0525, 0, 0)), STEER_UP, X)
    )
  );
  return join(
    weld.skin(steerer, { finish: 'paint', sides: 18, tolerance: 0.0005 }),
    blades.map((b) => weld.skin(b, { finish: paint, sides: 12, keep: [dipped], tolerance: 0.0004 })),
    ...ends
  );
}

/** Bearing cups at both ends of the head tube. */
function headset() {
  const low = lathe([[-0.0105, 0.0162], [-0.0105, 0.0188], [-0.0078, 0.0198], [-0.0068, 0.0184], [-0.0058, 0.0205], [-0.0012, 0.0214], [0.0002, 0.0207], [0.0002, 0.0175]], { sides: 20, finish: 'chrome' }).move(alongAxis(onAxis(HEAD_FROM)));
  const high = lathe([[-0.0002, 0.0175], [-0.0002, 0.0207], [0.0012, 0.0214], [0.0058, 0.0205], [0.0068, 0.0186], [0.0086, 0.0196], [0.0122, 0.0186], [0.0132, 0.0172], [0.0132, 0.011]], { sides: 20, finish: 'chrome' }).move(alongAxis(onAxis(HEAD_TO)));
  const lock = lathe([[0.0132, 0.0178], [0.0138, 0.0186], [0.0205, 0.0186], [0.0212, 0.0176], [0.0215, 0.0112]], { sides: 8, finish: 'chrome', crease: 25 }).move(alongAxis(onAxis(HEAD_TO)));
  return join(low, high, lock);
}

/** A forged stem, its long foot inside the head tube. */
function stem() {
  const weld = new Weld(0.016);
  const foot = weld.bar(dense([onAxis(HEAD_TO + 0.018), onAxis(0.658)], 0.004), { r: 0.0112 });
  const neck = weld.bar(bezier(onAxis(0.636), onAxis(0.654), CLAMP.clone().add(v(0, -0.003, 0.03)), CLAMP, 40), { r: (s) => mix(0.0112, 0.0142, s) });
  const eye = weld.bar(dense([CLAMP.clone().add(v(-0.0215, 0, 0)), CLAMP.clone().add(v(0.0215, 0, 0))], 0.003), { r: 0.0182, cut: true });
  const top = onAxis(0.6675);
  const pinch = [
    nut(CLAMP.clone().add(v(0.0068, -0.0165, 0.0068)), v(0, -0.93, 0.36), { across: 0.0105, high: 0.0062, dome: 0.0015 }),
    nut(CLAMP.clone().add(v(-0.0068, -0.0165, 0.0068)), v(0, -0.93, 0.36), { across: 0.0105, high: 0.0062, dome: 0.0015 }),
  ];
  return join(
    [foot, neck].map((b) => weld.skin(b, { finish: 'chrome', sides: 14, tolerance: 0.0005 })),
    weld.skin(eye, { finish: 'chrome', sides: 18, tolerance: 0.0005 }),
    lathe([[0, 0.0112], [0.0018, 0.0098], [0.0032, 0.0086], [0.0032, 0.0048], [0.0008, 0.0044], [0.0008, 0]], { sides: 14, finish: 'chrome' }).move(alongAxis(top)),
    ...pinch
  );
}

/** Right half of the bar: up and out from the stem, then a long sweep back to the hand. */
const BAR = bent(
  [[0, 0, 0], [0.056, 0, -0.002], [0.158, 0.083, -0.022], [0.289, 0.1065, -0.014], [0.3435, 0.0815, 0.338]].map(([x, y, z]) => CLAMP.clone().add(v(x, y, z))),
  [0.075, 0.17, 0.088]
);
const BAR_LONG = lengthOf(BAR);
const fromEnd = (d) => pointAt(BAR, 1 - d / BAR_LONG);
export const GRIP = fromEnd(0.066);
/** Toward the rider, along the grip. */
const BACK = fromEnd(0).sub(fromEnd(0.1)).normalize();
/** Out and down from the grip, where the fingers reach for the lever. */
const LEVER_WAY = v(0.52, -0.85, 0).addScaledVector(BACK, -v(0.52, -0.85, 0).dot(BACK)).normalize();

function bar() {
  const whole = [...BAR.slice(1).reverse().map((p) => v(-p.x, p.y, p.z)), ...BAR];
  return tube(whole, { r: 0.0111, sides: 12, finish: 'chrome', tolerance: 0.0005 });
}

function grip() {
  const from = fromEnd(0.133);
  const way = fromEnd(-0.003).sub(from);
  const outline = [[0, 0.0135], [0, 0.0188], [0.0024, 0.0202], [0.005, 0.0186], [0.0058, 0.0162], [0.03, 0.016], [0.066, 0.0172], [0.102, 0.0161], [0.1225, 0.0162], [0.1238, 0.0182], [0.131, 0.0184], [0.1348, 0.0166], [0.1362, 0.0125], [0.1364, 0]];
  const wrap = lathe(outline, { sides: 16, finish: (_, i) => (i < 4 || i > 7 ? 'edge' : 'leather'), crease: 42 }).move(facing(from, way, v(0, 1, 0)));
  // The seam where the leather is sewn together, underneath
  const seam = [0.02, 0.037, 0.054, 0.071, 0.088, 0.105].map((d) =>
    plate(flat([[-0.0006, -0.0042], [0.0006, -0.0042], [0.0006, 0.0042], [-0.0006, 0.0042]]), { thick: 0.0014, finish: 'thread' }).move(facing(from.clone().addScaledVector(BACK, d).addScaledVector(LEVER_WAY, 0.0166), BACK, LEVER_WAY))
  );
  return join(wrap, ...seam);
}

/** Brake lever: a clip around the bar, and a polished blade that follows the grip. */
function lever() {
  const base = fromEnd(0.151);
  const at = (away, back) => base.clone().addScaledVector(LEVER_WAY, away).addScaledVector(BACK, back);
  const across = v(0, 0, 0).crossVectors(LEVER_WAY, BACK).normalize();
  const blade = curve([at(0.0285, -0.0095), at(0.0415, -0.0075), at(0.0492, 0.009), at(0.0478, 0.045), at(0.0445, 0.082), at(0.0462, 0.106)], false, 60);
  const metal = { finish: 'chrome', fade: 0 };
  return join(
    lathe([[-0.0065, 0.0112], [-0.0065, 0.0148], [-0.005, 0.016], [0.005, 0.016], [0.0065, 0.0148], [0.0065, 0.0112]], { sides: 14, finish: 'chrome' }).move(facing(base, BACK)),
    tube([at(0.012, -0.001), at(0.0245, -0.0035), at(0.0375, -0.0065)], { ...metal, r: (s) => [mix(0.0098, 0.0078, s), 0.0058], sides: 10, up: BACK, ends: 'round' }),
    tube([at(0.0315, 0.0075), at(0.0315, -0.0245)], { ...metal, r: 0.0053, sides: 9, ends: 'round' }),
    tube(blade, { ...metal, r: (s) => [mix(0.0034, 0.0027, s), mix(0.0072, 0.0052, s)], sides: 8, up: LEVER_WAY, tolerance: 0.0006 }),
    lathe([[-0.0062, 0], [-0.0044, 0.0044], [0, 0.0062], [0.0044, 0.0044], [0.0062, 0]], { sides: 9, finish: 'chrome', crease: 90 }).move(facing(at(0.046, 0.1055), BACK)),
    rivet(at(0.0305, -0.0045).addScaledVector(across, 0.0052), across, { r: 0.0042, high: 0.0022, finish: 'steel' }),
    lathe([[0, 0.0046], [0.002, 0.0055], [0.0082, 0.0055], [0.0095, 0.0042], [0.0095, 0.002]], { sides: 9, finish: 'steel' }).move(facing(at(0.0315, -0.0265), BACK.clone().negate()))
  );
}
const cableStart = () => fromEnd(0.151).addScaledVector(LEVER_WAY, 0.0315).addScaledVector(BACK, -0.0355);
const HOUSING = { r: 0.00245, sides: 5, finish: 'black', tolerance: 0.0006 };

const mirror = (p) => v(-p.x, p.y, p.z);

/** Both cables leave their levers forward, under the bar, and turn down in front of it. */
const cableHead = () => [cableStart(), v(0.313, 1.0135, -0.258), v(0.275, 0.998, -0.354)];

/** The left brake's cable goes down the back of the fork blade to the drum. */
function frontCable() {
  const behind = (s) => pointAt(BLADE, s).addScaledVector(STEER_FORWARD, -bladeSize(s)[0] - 0.0026).add(v(0.0012, 0, 0));
  const clips = [behind(0.36), behind(0.53)];
  const end = v(0.0535, 0.452, -0.4395);
  const down = clips[1].clone().sub(clips[0]).normalize();
  const loop = curve([...cableHead(), v(0.219, 0.938, -0.417), v(0.164, 0.848, -0.432), v(0.111, 0.748, -0.419), v(0.07, 0.65, -0.402), ...clips, end], false, 200);
  const ties = clips.map((p) => tube([p.clone().addScaledVector(down, -0.0045), p.clone().addScaledVector(down, 0.0045)], { r: 0.0038, sides: 8, finish: 'chrome' }));
  const stop = tube([end.clone().addScaledVector(down, -0.006), end.clone().addScaledVector(down, 0.007)], { r: 0.0036, sides: 8, finish: 'steel', ends: 'round' });
  return join(tube(loop, HOUSING), ...ties, stop, tube([end, DRUM_ARM[2].clone().setX(-DRUM_ARM[2].x)], { r: 0.0009, sides: 4, finish: 'steel' })).mirrored();
}

/** The right brake's cable goes through the headset and inside the frame, so steering never pulls on it. */
function rearCable() {
  const into = onAxis(HEAD_TO + 0.013, 0.0195).add(v(0.0075, 0, 0));
  const loop = curve([...cableHead(), v(0.212, 0.946, -0.42), v(0.142, 0.897, -0.436), v(0.076, 0.865, -0.418), v(0.031, 0.8505, -0.372), into], false, 200);
  return join(tube(loop, HOUSING), tube([into.clone().add(v(0.003, 0.001, -0.0075)), into.clone().addScaledVector(STEER_FORWARD, -0.004)], { r: 0.0042, sides: 8, finish: 'black', ends: 'round' }));
}

/** The drum brake's plate and arm, which the fork holds still. */
const DRUM_ARM = [v(-0.0515, 0.349, -0.521), v(-0.0535, 0.384, -0.489), v(-0.054, 0.4105, -0.4635)];
function drum() {
  const cover = lathe([[0, 0.0425], [0.0024, 0.0435], [0.0042, 0.0412], [0.0052, 0.026], [0.0068, 0.0165], [0.0088, 0.0128], [0.0088, 0.006]], { sides: 24, finish: 'steel', crease: 34 }).move(facing(FRONT_AXLE.clone().add(v(-0.0412, 0, 0)), v(-1, 0, 0)));
  const arm = tube(DRUM_ARM, { r: [0.0018, 0.0054], sides: 8, finish: 'chrome', up: X, ends: 'round' });
  return join(cover, arm, rivet(DRUM_ARM[0], v(-1, 0, 0), { r: 0.0064, high: 0.0042, finish: 'chrome' }), rivet(DRUM_ARM[2], v(-1, 0, 0), { r: 0.0042, high: 0.0036, finish: 'steel' }));
}

/** A brass bell on the left, within reach of the thumb. */
function bell() {
  const d = 0.212;
  const p = fromEnd(d);
  const t = fromEnd(d - 0.004).sub(fromEnd(d + 0.004)).normalize();
  const up = v(-0.25, 1, 0.1);
  up.addScaledVector(t, -up.dot(t)).normalize();
  const place = facing(p, up, t);
  const shape = join(
    lathe([[0.011, 0.0245], [0.0135, 0.027], [0.0165, 0.0272], [0.0235, 0.0252], [0.0305, 0.0195], [0.0345, 0.0115], [0.0362, 0]], { sides: 20, finish: 'brass', crease: 45 }),
    lathe([[0.036, 0.0036], [0.0385, 0.0034], [0.0392, 0]], { sides: 8, finish: 'chrome' }),
    lathe([[0.0075, 0.0095], [0.0125, 0.0235], [0.0145, 0.0242]], { sides: 18, finish: 'black' }),
    lathe([[-0.007, 0.0112], [-0.007, 0.0145], [0.007, 0.0145], [0.007, 0.0112]], { sides: 12, finish: 'black' }).move(facing(v(0, 0, 0), v(0, 0, 1))),
    tube(curve([v(0.0195, 0.0125, 0.012), v(0.03, 0.0125, 0.02), v(0.0365, 0.0115, 0.0315)], false, 12), { r: [0.0016, 0.0048], sides: 6, finish: 'chrome', ends: 'round' })
  ).move(place);
  return shape.mirrored();
}

/** A chrome bullet lamp on the front fender. */
function lamp() {
  const a = (-13 * Math.PI) / 180;
  const out = v(0, Math.cos(a), Math.sin(a));
  const base = FRONT_AXLE.clone().addScaledVector(out, FENDER);
  const middle = base.clone().addScaledVector(out, 0.0335);
  const ahead = v(0, -0.05, -1).normalize();
  const place = facing(middle.clone().addScaledVector(ahead, -0.062), ahead);
  const shell = lathe([[0, 0], [0.0025, 0.0052], [0.009, 0.0112], [0.022, 0.0188], [0.042, 0.0258], [0.064, 0.0298], [0.0845, 0.0312], [0.0868, 0.0335], [0.0905, 0.0345], [0.0955, 0.0342], [0.0978, 0.0322], [0.0974, 0.0304], [0.0868, 0.0215]], { sides: 24, finish: 'chrome', crease: 40 });
  const glass = lathe([[0.0866, 0.0216], [0.0935, 0.0182], [0.0978, 0.0102], [0.0992, 0]], { sides: 24, finish: 'head', crease: 60 });
  const foot = sweep([base.clone().addScaledVector(out, -0.001), base.clone().addScaledVector(out, 0.004), base.clone().addScaledVector(out, 0.0135)], (s) => {
    const w = mix(0.0165, 0.0095, Math.min(1, s * 1.7));
    const l = mix(0.026, 0.0165, Math.min(1, s * 1.7));
    return Array.from({ length: 14 }, (_, j) => [Math.cos((j / 14) * Math.PI * 2) * l, Math.sin((j / 14) * Math.PI * 2) * w]);
  }, { finish: 'chrome', closedRing: true, up: v(0, 0, -1), crease: 60 });
  return join(join(shell, glass).move(place), foot);
}

export function front() {
  const mudguard = fender({ middle: FRONT_AXLE, from: -44, to: 112, flare: 0.009 });
  const stays = [[58, 0.0585], [101, 0.0585]].flatMap(([angle, x]) => stay(FRONT_AXLE, angle, x, 0.017, 0.004));
  const right = join(grip(), lever());
  return [join(fork(), mudguard), join(headset(), stem(), bar(), right, right.mirrored(), frontCable(), rearCable(), drum(), bell(), lamp(), ...stays)];
}
// DEBUG
export const PARTS = { fork, headset, stem, bar, grip, lever, frontCable, rearCable, drum, bell, lamp };

