/** A leather saddle stretched over a steel frame, riding on two coil springs. */
import { SADDLE, bothSides, onSeat } from './plan.mjs';
import { Shape, bent, coil, curve, facing, join, lathe, nut, rivet, tube, v } from './shapes.mjs';

const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const step = (from, to, x) => ease(Math.min(1, Math.max(0, (x - from) / (to - from))));

/** Nose and rear end along Z, measured from the wide part. */
const NOSE = -0.195;
const REAR = 0.078;

/** Half the width at z. */
function halfWidth(z) {
  const nose = 0.0245 * Math.sqrt(Math.max(0, 1 - Math.min(1, Math.max(0, (NOSE + 0.026 - z) / 0.026)) ** 2));
  const body = mix(nose, 0.034, step(NOSE + 0.02, -0.095, z));
  const seat = mix(body, 0.112, step(-0.115, 0.012, z));
  const back = Math.sqrt(Math.max(0, 1 - Math.min(1, Math.max(0, (z - (REAR - 0.058)) / 0.058)) ** 2.4));
  return seat * back;
}

/** How high the middle is at z: it dips where one sits and rises to the back. */
const height = (z) => 0.004 * step(-0.1, NOSE, z) + 0.012 * step(0.0, REAR, z) - 0.0065 * Math.exp(-(((z + 0.045) / 0.06) ** 2));

/** How far the sides hang down at z. */
const skirt = (z) => mix(mix(0.034, 0.052, step(NOSE, -0.12, z)), 0.03, step(-0.08, 0.05, z));

/** The rim of the saddle seen from above, as points around it. */
function outline(count) {
  const half = [];
  for (let i = 0; i <= 200; i++) {
    const z = mix(NOSE, REAR, (1 - Math.cos((Math.PI * i) / 200)) / 2);
    half.push(v(halfWidth(z), 0, z));
  }
  const loop = [...half, ...half.slice(1, -1).reverse().map((p) => v(-p.x, 0, p.z))];
  const even = [];
  const total = loop.reduce((s, p, i) => s + p.distanceTo(loop[(i + 1) % loop.length]), 0);
  let at = 0;
  let gone = 0;
  for (let i = 0; i < count; i++) {
    const want = (total * i) / count;
    let d = loop[at].distanceTo(loop[(at + 1) % loop.length]);
    while (gone + d < want) {
      gone += d;
      at++;
      d = loop[at % loop.length].distanceTo(loop[(at + 1) % loop.length]);
    }
    even.push(loop[at % loop.length].clone().lerp(loop[(at + 1) % loop.length], (want - gone) / d));
  }
  return even;
}

function leather() {
  const rim = outline(56);
  const n = rim.length;
  const middleOf = (p) => v(0, 0, Math.min(REAR - 0.055, Math.max(NOSE + 0.02, p.z)));
  // From the spine out over the edge, down the skirt, and a little way back up inside
  const rings = [];
  const ring = (make) => rings.push(rim.map((p, i) => make(p, i)));
  const top = (p, f) => {
    const m = middleOf(p);
    const q = m.clone().lerp(p, f);
    return q.setY(height(q.z) - 0.0052 * f ** 3.2);
  };
  for (const f of [0, 0.35, 0.62, 0.82]) ring((p) => top(p, f));
  const outward = rim.map((p, i) => v(rim[(i + 1) % n].z - rim[(i + n - 1) % n].z, 0, -(rim[(i + 1) % n].x - rim[(i + n - 1) % n].x)).normalize());
  const edge = (inside, down) => ring((p, i) => {
    const q = p.clone().addScaledVector(outward[i], -inside);
    return q.setY(height(p.z) - 0.0052 - down);
  });
  edge(0.0062, 0.0006);
  edge(0.0022, 0.0042);
  edge(0.0002, 0.0098);
  ring((p, i) => p.clone().addScaledVector(outward[i], -0.0002).setY(height(p.z) - 0.005 - skirt(p.z) * 0.55));
  ring((p, i) => p.clone().addScaledVector(outward[i], -0.0035).setY(height(p.z) - 0.005 - skirt(p.z)));
  ring((p, i) => p.clone().addScaledVector(outward[i], -0.0082).setY(height(p.z) - 0.005 - skirt(p.z)));
  ring((p, i) => p.clone().addScaledVector(outward[i], -0.0062).setY(height(p.z) - 0.005 - skirt(p.z) * 0.5));
  const shape = new Shape();
  for (const r of rings) shape.points.push(...r);
  // The first ring lies on the spine, where left and right are the same points
  const at = (i, j) => (i > 0 ? i * n + j : spine[j]);
  const spine = rim.map((_, j) => rings[0].findIndex((p) => p.distanceTo(rings[0][j]) < 1e-4));
  const last = rings.length - 1;
  for (let i = 0; i < last; i++)
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const f = i >= last - 2 ? 'edge' : 'leather';
      shape.faces.push([at(i, j), at(i + 1, k), at(i, k), f], [at(i, j), at(i + 1, j), at(i + 1, k), f]);
    }
  shape.smooth(62).outward();
  // Worn lighter where people sit, darker along the edge
  return shape.tint((p, normal) => {
    const sits = Math.exp(-(((Math.abs(p.x) - 0.052) / 0.034) ** 2) - (((p.z - 0.018) / 0.04) ** 2)) + 0.6 * Math.exp(-((p.x / 0.02) ** 2) - (((p.z + 0.09) / 0.07) ** 2));
    const worn = normal.y > 0.6 ? sits : 0;
    const dark = normal.y < 0.75 ? 0.86 : 1;
    return [dark * (0.86 + 0.14 * worn), dark * (0.82 + 0.18 * worn), dark * (0.78 + 0.22 * worn)];
  });
}

function rivets() {
  const out = [];
  const place = (z, x) => {
    const e = 0.003;
    const n = v(1, 0, -(halfWidth(z + e) - halfWidth(z - e)) / (2 * e)).normalize();
    for (const s of [1, -1]) out.push(rivet(v(s * (x + 0.0001), height(z) - 0.0205, z), v(s * n.x, 0.06, n.z), { r: 0.0046, high: 0.0024, finish: 'copper', sides: 9 }));
  };
  place(0.0665, halfWidth(0.0665));
  place(0.0425, halfWidth(0.0425));
  out.push(rivet(v(0, height(REAR) - 0.0205, REAR), v(0, 0.06, 1), { r: 0.0046, high: 0.0024, finish: 'copper', sides: 9 }));
  place(NOSE + 0.0085, halfWidth(NOSE + 0.0085));
  return out;
}

/** Rails, springs and the clamp on the seat post. */
function chassis() {
  const post = onSeat(0.592).sub(SADDLE);
  const railY = -0.0575;
  const rails = bothSides(() =>
    tube(bent([v(0.007, -0.03, NOSE + 0.028), v(0.0115, railY - 0.002, -0.125), v(0.0215, railY, -0.055), v(0.0235, railY, 0.0), v(0.052, railY - 0.011, 0.046)], 0.03), { r: 0.0035, sides: 7, finish: 'chrome', ends: 'round' })
  );
  const springs = bothSides(() =>
    join(
      coil({ radius: 0.0155, wire: 0.0026, height: 0.0405, turns: 4.4, sides: 5, steps: 9, finish: 'chrome' }).shift(0.0555, -0.0675, 0.0455),
      lathe([[0, 0.0055], [0, 0.0135], [0.0022, 0.0135], [0.0036, 0.0055]], { sides: 12, finish: 'chrome' }).shift(0.0555, -0.0712, 0.0455),
      nut(v(0.0555, -0.0712, 0.0455), v(0, -1, 0), { across: 0.0105, high: 0.005 })
    )
  );
  // The bow under the back of the leather, from spring to spring
  const bow = tube(curve([v(-0.092, -0.0265, 0.026), v(-0.0555, -0.0258, 0.0455), v(0, -0.0235, 0.0575), v(0.0555, -0.0258, 0.0455), v(0.092, -0.0265, 0.026)], false, 40), { r: [0.0024, 0.0085], sides: 8, finish: 'chrome', ends: 'round' });
  const clamp = join(
    lathe([[-0.0255, 0.0098], [-0.0245, 0.0125], [-0.0135, 0.0125], [-0.0125, 0.0165], [0.0125, 0.0165], [0.0135, 0.0125], [0.0245, 0.0125], [0.0255, 0.0098], [0.0255, 0]], { sides: 16, finish: 'chrome' }).move(facing(v(0, 0, 0), v(1, 0, 0))),
    nut(v(0.0255, 0, 0), v(1, 0, 0), { across: 0.013, high: 0.0065, dome: 0.002 }),
    nut(v(-0.0255, 0, 0), v(-1, 0, 0), { across: 0.013, high: 0.0065, dome: 0.002 })
  ).move(facing(v(0, railY - 0.0006, post.z + 0.001), v(0, 1, 0)));
  const nose = tube([v(0, -0.0285, NOSE + 0.0245), v(0, -0.0365, NOSE + 0.034)], { r: [0.0075, 0.0115], sides: 10, finish: 'chrome', ends: 'round' });
  return [...rails, ...springs, bow, clamp, nose];
}

export function saddle() {
  return join(leather(), ...rivets(), ...chassis()).shift(SADDLE.x, SADDLE.y, SADDLE.z);
}
// DEBUG
export const PARTS = { leather, rivets, chassis };
