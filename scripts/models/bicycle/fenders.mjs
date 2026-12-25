/** Mudguards: pressed steel with a raised, striped ridge, rolled edges and round ends, held by thin rods. */
import { FENDER } from './plan.mjs';
import { join, rivet, sweep, tube, v, wheelArc } from './shapes.mjs';

const X = v(1, 0, 0);
const HALF = 0.0352;
/** Length of the round ends. */
const ROUND = 0.032;

/** Half of the cross section from the ridge to the rolled edge, as [out from the wheel, across]. */
const SECTION = [[0.0017, 0.0036], [0.0002, 0.0062], [-0.0024, 0.0145], [-0.0084, 0.0236], [-0.0172, 0.0305], [-0.0276, 0.0341], [-0.0322, HALF], [-0.0338, HALF + 0.0016], [-0.0351, HALF]];
const PROFILE = [...SECTION.map(([n, b]) => [n, -b]).reverse(), ...SECTION];
const RIDGE = SECTION.length - 1;

/**
 * Around the wheel from one angle to another, in degrees back from straight up. The end at the back can
 * flare away from the tire.
 */
export function fender({ middle, from, to, flare = 0 }) {
  const length = ((to - from) * Math.PI * FENDER) / 180;
  const tip = ((ROUND / length) * (to - from)) / 16;
  const near = [0, 0.35, 1.2, 2.6, 4.6, 7.2, 10.4, 14].map((k) => k * tip);
  const angles = [...near.map((a) => from + a), ...Array.from({ length: Math.ceil(to - from - 32 * tip) }, (_, i) => from + 16 * tip + i), ...near.map((a) => to - a).reverse()];
  const path = angles.map((a) => {
    const late = Math.max(0, (a - from) / (to - from) - 0.86) / 0.14;
    return wheelArc(middle, FENDER + flare * late * late, a, a)[0];
  });
  const profile = (s) => {
    // Round ends: narrower over the last few centimeters
    const end = Math.min(s, 1 - s) * length;
    const wide = end < ROUND ? Math.sqrt(Math.max(0.0004, 1 - (1 - end / ROUND) ** 2)) : 1;
    return PROFILE.map(([out, b]) => [out * (0.35 + 0.65 * wide), b * wide]);
  };
  const stripe = (s, j) => (j === RIDGE && s * length > 0.05 && (1 - s) * length > 0.05 ? 'cream' : 'paint');
  return sweep(path, profile, { finish: stripe, up: v(0, Math.cos((from * Math.PI) / 180), Math.sin((from * Math.PI) / 180)), crease: 60, tolerance: 0.0005, keep: [0.05 / length, 1 - 0.05 / length] });
}

/** Rods on both sides from beside the axle to the fender's edge, with a clip at the end. */
export function stay(axle, angle, x, up, back) {
  const a = (angle * Math.PI) / 180;
  const out = v(0, Math.cos(a), Math.sin(a));
  const edge = axle.clone().addScaledVector(out, FENDER - 0.03).add(v(HALF + 0.0032, 0, 0));
  const foot = axle.clone().add(v(x, up, back));
  const side = () =>
    join(
      tube([foot, edge.clone().addScaledVector(out, 0.008)], { r: 0.0021, sides: 6, finish: 'chrome' }),
      rivet(foot.clone().add(v(-0.002, 0, 0)), X, { r: 0.0052, high: 0.0062, finish: 'chrome' }),
      rivet(edge.clone().add(v(-0.0028, 0, 0)), X, { r: 0.0058, high: 0.0052, finish: 'chrome' })
    );
  return [side(), side().mirrored()];
}
