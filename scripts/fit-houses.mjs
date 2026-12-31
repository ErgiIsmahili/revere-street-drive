/**
 * Works out how each building that reaches into the street, or takes up its sidewalk, can stand beside it instead,
 * and writes the answers to src/data/streetRoom.json. The game applies them at load, so what is drawn, what cars
 * bump into and everything placed around buildings agree.
 *
 *   npm run fit:houses                 after changing streets, outlines or how houses are drawn
 *
 * Homes are drawn from the box around their outline, so that box is trimmed on the street side first, and moved
 * only when it would get too small. Then the porch, stairs, bays and fences are tried from most to least like the
 * usual ones until the drawn house leaves the street and enough of the sidewalk free. Shops, apartments and larger
 * buildings are drawn from the outline, which is cut back along the curb.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCity, where } from './draw-houses.mjs';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '../src/data');
const FILE = join(DATA, 'streetRoom.json');
const city = await openCity();
const { G, buildings, roads, curb, walkAt, around } = city;
const only = process.argv.find((a) => a.startsWith('--at='))?.slice(5).split(',').map(Number);
// The file goes by the numbers on the map, where the buildings that have been torn down still count
const onMap = JSON.parse(readFileSync(join(DATA, 'revere-city.json'), 'utf8')).buildings.flatMap((b, i) => (G.isGone(b) ? [] : [i]));
if (onMap.length !== buildings.length) throw new Error('The buildings are not those on the map');
const r2 = (v) => Math.round(v * 100) / 100;

// Start from the map's own shapes, not from an earlier fit
const world = buildings.map((b) => {
  if (!b.was && !b.room) return b;
  const { was, room, ...now } = b;
  return was ?? now;
});
const standing = world.map((b) => city.stands(b));

// ---------------------------------------------------------------- the ground

const CELL = 40;
const cells = new Map();
const put = (kind, x0, x1, z0, z1, v) => {
  for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
    const key = `${kind}${gx},${gz}`;
    if (cells.has(key)) cells.get(key).push(v);
    else cells.set(key, [v]);
  }
};
const at = (kind, x, z) => cells.get(`${kind}${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
roads.forEach((r) => {
  const half = Math.max(5, Math.min(20, r.w)) / 2;
  for (let i = 1; i < r.p.length; i++) {
    const [a, b] = [r.p[i - 1], r.p[i]];
    put('road', Math.min(a[0], b[0]) - 16, Math.max(a[0], b[0]) + 16, Math.min(a[1], b[1]) - 16, Math.max(a[1], b[1]) + 16, [a[0], a[1], b[0], b[1], half]);
  }
});
world.forEach((b, i) => {
  if (!standing[i]) return;
  const [xs, zs] = [b.p.map((p) => p[0]), b.p.map((p) => p[1])];
  put('home', Math.min(...xs) - 3, Math.max(...xs) + 3, Math.min(...zs) - 3, Math.max(...zs) + 3, i);
});

const outlines = world.map((b) => b.p);
const inside = (p, x, z) => {
  let odd = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd;
  return odd;
};
/** Distance to the nearest other building, 0 inside one. */
const neighbor = (x, z, self) => {
  let d = 3;
  for (const i of at('home', x, z)) {
    if (i === self) continue;
    const p = outlines[i];
    if (inside(p, x, z)) return 0;
    for (let k = 0; k < p.length; k++) {
      const [a, b] = [p[k], p[(k + 1) % p.length]];
      const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
      d = Math.min(d, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
    }
  }
  return d;
};
/**
 * The street that a point beside a building is most into: how far it must move, and in which direction to get
 * out on the side where the building's middle is, even when the point is past the middle of the street.
 */
const deepest = (x, z, mid, need) => {
  let worst = null;
  for (const [ax, az, bx, bz, half] of at('road', x, z)) {
    const [ex, ez] = [bx - ax, bz - az];
    const l = Math.hypot(ex, ez);
    if (l < 0.2) continue;
    const t = ((x - ax) * ex + (z - az) * ez) / l;
    const c = Math.max(0, Math.min(l, t));
    const [px, pz] = [ax + (ex * c) / l, az + (ez * c) / l];
    const d = Math.hypot(x - px, z - pz);
    if (d - half >= need) continue;
    let [nx, nz] = [-ez / l, ex / l];
    if ((mid[0] - px) * nx + (mid[1] - pz) * nz < 0) [nx, nz] = [-nx, -nz];
    if (t !== c && d > 0.01) [nx, nz] = [(x - px) / d, (z - pz) / d];
    const by = need + half - ((x - px) * nx + (z - pz) * nz);
    if (!worst || by > worst.by) worst = { by, nx, nz, x: px + nx * (half + need), z: pz + nz * (half + need) };
  }
  return worst;
};

// ---------------------------------------------------------------- homes

/** The box a home is drawn from: middle, direction to the right and to the front, half width, half depth. */
const boxOf = (b) => {
  const { frame, spec } = G.planHome(b);
  const f = spec.shift ? { ...frame, cx: frame.cx + frame.rx * spec.shift, cz: frame.cz + frame.rz * spec.shift } : frame;
  if (!spec.size) return { cx: f.cx, cz: f.cz, rx: f.rx, rz: f.rz, nx: f.nx, nz: f.nz, w: f.halfW, d: f.halfD };
  const d = spec.size[1] / 2;
  return { cx: f.cx + f.nx * (f.halfD - d), cz: f.cz + f.nz * (f.halfD - d), rx: f.rx, rz: f.rz, nx: f.nx, nz: f.nz, w: spec.size[0] / 2, d };
};
const cornersOf = ({ cx, cz, rx, rz, nx, nz, w, d }) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([s, t]) => [cx + rx * w * s + nx * d * t, cz + rz * w * s + nz * d * t]);

/**
 * Moves the sides of a box that face a street until its walls are `need(x, z)` from the pavement, then makes up
 * for what is lost on the far side where the yard has room for it.
 */
function fitBox(box, need, self) {
  const f = { ...box };
  const mid = [box.cx, box.cz];
  const lost = { front: 0, back: 0, right: 0, left: 0 };
  const moveSide = (side, by) => {
    lost[side] += by;
    const s = side === 'front' || side === 'right' ? -1 : 1;
    if (side === 'front' || side === 'back') {
      f.d -= by / 2;
      [f.cx, f.cz] = [f.cx + (s * f.nx * by) / 2, f.cz + (s * f.nz * by) / 2];
    } else {
      f.w -= by / 2;
      [f.cx, f.cz] = [f.cx + (s * f.rx * by) / 2, f.cz + (s * f.rz * by) / 2];
    }
  };
  for (let turn = 0; turn < 60; turn++) {
    let worst = null;
    around(cornersOf(f), (x, z) => {
      const hit = deepest(x, z, mid, need(x, z));
      if (hit && hit.by > 0.02 && (!worst || hit.by > worst.by)) worst = { ...hit, px: x, pz: z };
    });
    if (!worst) break;
    const [dx, dz] = [worst.px - f.cx, worst.pz - f.cz];
    const [u, v] = [dx * f.rx + dz * f.rz, dx * f.nx + dz * f.nz];
    // Of the sides this point is on, the one that costs the smaller share of the house
    const options = [
      ['front', v > f.d - 0.02, f.nx, f.nz, f.d], ['back', v < -f.d + 0.02, -f.nx, -f.nz, f.d],
      ['right', u > f.w - 0.02, f.rx, f.rz, f.w], ['left', u < -f.w + 0.02, -f.rx, -f.rz, f.w],
    ].flatMap(([side, on, ox, oz, half]) => {
      const gain = -(ox * worst.nx + oz * worst.nz);
      return on && gain > 0.25 ? [{ side, by: worst.by / gain, share: worst.by / gain / half }] : [];
    }).sort((p, q) => p.share - q.share);
    if (!options.length || options[0].by > 12) return null;
    moveSide(options[0].side, Math.min(options[0].by, 0.6) + 0.005);
    if (f.w < 1 || f.d < 1) return null;
  }
  // A house keeps a believable size: grow it away from the street while the yard behind is free
  const least = { w: Math.min(box.w, 2.9), d: Math.min(box.d, 3.6) };
  for (const [side, far, dim] of [['front', 'back', 'd'], ['back', 'front', 'd'], ['right', 'left', 'w'], ['left', 'right', 'w']]) {
    let want = Math.min(lost[side], Math.max(0, lost[side] - 0.9, 2 * (least[dim] - f[dim])));
    while (want > 0.05) {
      const by = Math.min(0.2, want);
      const next = { ...f };
      moveSide(far, -by);
      lost[far] += by;
      let free = true;
      const [ox, oz] = far === 'back' ? [-f.nx, -f.nz] : far === 'front' ? [f.nx, f.nz] : far === 'left' ? [-f.rx, -f.rz] : [f.rx, f.rz];
      around(cornersOf(f), (x, z) => {
        const beyond = (x - f.cx) * ox + (z - f.cz) * oz > f[dim] - 0.02;
        if (beyond && (neighbor(x, z, self) < 0.9 || curb(x, z) < need(x, z))) free = false;
      });
      if (!free) {
        Object.assign(f, next);
        break;
      }
      want -= by;
    }
  }
  return f.w >= Math.min(box.w, 1.9) && f.d >= Math.min(box.d, 2.4) ? f : null;
}

/** How bad a drawn home looks beside its street. Under 1 is fine. */
const trouble = (m) =>
  (m.solid < 0.05 ? 1000 + 100 * (0.05 - m.solid) : m.solid < 0.25 ? 3 : 0) +
  (m.outline < 0 ? 1000 - 100 * m.outline : 0) +
  (m.paving < -0.8 ? 50 : 0) +
  (m.onWalk > 0.15 ? 2 + 9 * m.onWalk : 0) +
  (m.left < 0.75 ? 1.2 + 6 * (0.75 - m.left) : 0);

/** Paving or a parked car past the curb. Measuring it against the street fixes that without changing the house. */
const spills = (m) => m.paving < -0.3 || m.cars < 0;

/** Ways to change the front of a home, each with how much it takes away from its look. */
function* fronts(spec) {
  const entry = spec.decks ? 'porch' : spec.entry ?? 'stoop';
  const without = spec.decks ? { decks: null, deckRoom: null, front: Array.from({ length: spec.floors }, (_, k) => spec.front?.[k] || (k ? '1@-.45 b@.45' : '')) } : {};
  if (spec.deckOut || spec.deckBase) Object.assign(without, { deckOut: null, deckBase: null });
  if (spec.sideDoor) without.sideDoor = null;
  if (spec.sideGarage) without.sideGarage = null;
  if (spec.sidePorch) without.sidePorch = null;
  if (spec.sideRooms) without.sideRooms = null;
  if (spec.columns) without.columns = null;
  if (spec.ramp) without.ramp = null;
  if (spec.hood) without.hood = 'none';
  if (spec.deckRows) without.deckRows = null;
  const entries = [[0, {}]];
  // A shallower deck is still more like it than none
  if (spec.decks && spec.deckOut > 1.6) for (const share of [0.75, 0.5]) entries.push([1.4 - share, { deckOut: Math.max(1.3, spec.deckOut * share) }]);
  if (spec.stairs?.startsWith('end')) entries.push([1, { stairs: 'front', deckOut: Math.min(spec.deckOut ?? 1.3, 1.3) }]);
  if (spec.ramp) entries.push([1.5, { ramp: null }]);
  if (spec.sidePorch) entries.push([1.6, { sidePorch: null }]);
  if (spec.sideRooms) entries.push([1.6, { sideRooms: null }]);
  if (entry !== 'stoop') entries.push([2, { entry: 'stoop', ...without }]);
  entries.push([2.6, { entry: 'stoop', tight: true, ...without }]);
  entries.push([4.5, { entry: 'stoop', tight: true, raise: 0.4, foyer: null, garage: null, lower: null, ...without }]);
  entries.push([5.5, { entry: 'ground', raise: 0.2, foyer: null, garage: null, lower: null, ...without }]);
  const stairs = [[0, {}], [0.6, { stairs: 'left' }], [0.6, { stairs: 'right' }]];
  const beside = spec.sideBays ? { sideBays: null } : {};
  const bays = [[0, {}], ...(spec.sideBays ? [[1.2, beside]] : []), ...(spec.bay || spec.bay2 || spec.tower ? [[2.4, { bay: null, bay2: null, ...(spec.tower ? { tower: null } : {}), ...beside }]] : [])];
  // A wall along the sidewalk goes with the fence on it
  const open = { fence: 'none', ...(spec.yardWall ? { yardWall: null } : {}) };
  const fences = [[0, {}], [0.4, open], [0.9, { ...open, bare: true }]];
  const all = [];
  for (const e of entries) for (const s of stairs) for (const b of bays) for (const f of fences) {
    if (e[1].entry === 'ground' && s[0]) continue;
    const look = { edge: true, ...e[1], ...s[1], ...b[1], ...f[1] };
    // A bay that goes leaves plain windows
    if (b[1].bay === null) {
      const rows = look.front ?? spec.front ?? [];
      look.front = Array.from({ length: spec.floors }, (_, k) =>
        [rows[k], ...[spec.bay, spec.bay2].map((v) => v && k < v[1] && k >= (v[2] ?? 0) && `${k ? '1' : '2'}@${v[0].toFixed(2)}`)].filter(Boolean).join(' '));
    }
    all.push([e[0] + s[0] + b[0] + f[0], look]);
  }
  yield* all.sort((p, q) => p[0] - q[0]);
}

const boxed = (b, f) => {
  const ob = [f.cx, f.cz, f.rx, f.rz, f.w, f.d].map((v, i) => (i === 2 || i === 3 ? Math.round(v * 1e5) / 1e5 : r2(v)));
  return { ...b, was: b, ob, p: cornersOf({ cx: ob[0], cz: ob[1], rx: ob[2], rz: ob[3], nx: -ob[3], nz: ob[2], w: ob[4], d: ob[5] }) };
};

// ---------------------------------------------------------------- larger buildings

/** Cuts an outline back along the streets it reaches into. */
function clip(outline, need) {
  let p = outline.map((q) => [...q]);
  const mid = [0, 1].map((k) => p.reduce((s, q) => s + q[k], 0) / p.length);
  for (let turn = 0; turn < 24; turn++) {
    let worst = null;
    around(p, (x, z) => {
      const hit = deepest(x, z, mid, need);
      if (hit && hit.by > 0.02 && (!worst || hit.by > worst.by)) worst = hit;
    });
    if (!worst) return p.map((q) => q.map(r2));
    const room = (q) => (q[0] - worst.x) * worst.nx + (q[1] - worst.z) * worst.nz - 0.01;
    const cut = [];
    p.forEach((a, i) => {
      const c = p[(i + 1) % p.length];
      const [ra, rc] = [room(a), room(c)];
      if (ra >= 0) cut.push(a);
      if (ra >= 0 !== rc >= 0) cut.push([a[0] + ((c[0] - a[0]) * ra) / (ra - rc), a[1] + ((c[1] - a[1]) * ra) / (ra - rc)]);
    });
    p = cut.filter((q, i) => Math.hypot(q[0] - cut[(i + 1) % cut.length][0], q[1] - cut[(i + 1) % cut.length][1]) > 0.05);
    if (p.length < 3) return null;
  }
  return null;
}
const area = (p) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;
const clipped = (b, p) => {
  if (!b.ob) return { ...b, was: b, p };
  const [, , ux, uz] = b.ob;
  const [us, vs] = [p.map(([x, z]) => x * ux + z * uz), p.map(([x, z]) => -x * uz + z * ux)];
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
  return { ...b, was: b, p, ob: [r2(u * ux - v * uz), r2(u * uz + v * ux), ux, uz, r2((u1 - u0) / 2), r2((v1 - v0) / 2)] };
};

// ---------------------------------------------------------------- the whole city

const site0 = city.siteOf(world.filter((_, i) => standing[i]));
const fits = new Map();
const middle = (b) => b.ob ?? b.p[0];
const wanted = (b) => !only || Math.hypot(middle(b)[0] - only[0], middle(b)[1] - only[1]) < 40;
const tell = [];

/** Best way to draw a home in a given box. */
function bestFront(b, site, most = Infinity) {
  const spec = G.planHome(b).spec;
  let best = null;
  for (const [cost, look] of fronts(spec)) {
    if (cost >= Math.min(best?.cost ?? Infinity, most)) break;
    const q = { ...b, room: look };
    const m = city.measure(q, city.draw(q, site));
    const total = cost + trouble(m);
    if (!best || total < best.cost) best = { cost: total, b: q, m, look };
  }
  return best;
}

/** Cuts back a shop, apartment house or larger building, no more than it takes. */
function fitLarge(i, kind, site) {
  const b = world[i];
  const m0 = city.measure(b, city.draw(b, site));
  if (m0.solid >= 0 && m0.outline >= 0.3) return;
  let best = null;
  const bare = kind === 'block' ? [{}, { bays: false, balconies: false }, { bays: false, balconies: false, flat: true, awning: 'none' }] : [{}];
  for (const need of [0, 0.45, 0.8, 1.2, 1.7, 2.2, 2.7]) for (const [k, look] of bare.entries()) {
    const p = need ? clip(b.p, need) : b.p;
    if (!p || p.length < 3 || area(p) < 15) continue;
    const q = { ...(need ? clipped(b, p) : b), ...(k ? { room: look } : {}) };
    if (city.kindOf(q) !== kind) continue;
    const m = city.measure(q, city.draw(q, site));
    const cost = trouble({ ...m, left: 9, onWalk: 0 }) + (m.outline < 0.3 ? 2 : 0) + 8 * (1 - area(p) / area(b.p)) + need * 0.4 + k * 0.7;
    if (!best || cost < best.cost) best = { cost, q, m, p };
  }
  fits.delete(i);
  if (best.q !== b) fits.set(i, best.q);
  tell.push([kind, m0.solid, best.m.solid, where(b), `outline ${area(b.p).toFixed(0)} to ${area(best.p).toFixed(0)} m2 ${JSON.stringify(best.q.room ?? {})}`]);
}

// First the boxes and outlines, so every house then sees its neighbors where they will stand
world.forEach((b, i) => {
  if (!standing[i] || !wanted(b)) return;
  const kind = city.kindOf(b);
  if (kind === 'own' || kind === 'school') return;
  if (kind !== 'home') return void fitLarge(i, kind, site0);
  const m0 = city.measure(b, city.draw(b, site0));
  if (trouble(m0) < 1) return; // paving is seen to later
  const box = boxOf(b);
  let best = bestFront(b, site0);
  for (const [level, need] of [
    [0, (x, z) => Math.max(0.75, walkAt(x, z) + 0.12)],
    [1, (x, z) => Math.max(0.75, walkAt(x, z) * 0.55)],
    [2, () => 0.75],
    [3, () => 0.55],
  ]) {
    const f = fitBox(box, need, i);
    if (!f) continue;
    const shrunk = 1 - (f.w * f.d) / (box.w * box.d);
    const moved = Math.hypot(f.cx - box.cx, f.cz - box.cz);
    if (shrunk < 0.002 && moved < 0.02) continue;
    const small = Math.max(0, 2.5 - f.w) * 3 + Math.max(0, 3 - f.d) * 2;
    const cost = 0.3 + level * 0.2 + shrunk * 7 + small;
    if (cost >= best.cost) continue;
    const q = boxed(b, f);
    if (city.kindOf(q) !== 'home') continue;
    const tried = bestFront(q, site0, best.cost - cost);
    if (tried && tried.cost + cost < best.cost) best = { ...tried, cost: tried.cost + cost };
  }
  if (best.b.was) fits.set(i, { ...best.b, room: undefined });
});

// Then the fronts, among neighbors that have been trimmed too
const now = world.map((b, i) => fits.get(i) ?? b);
now.forEach((b, i) => (outlines[i] = b.p));
const site = city.siteOf(now.filter((_, i) => standing[i]));
now.forEach((b, i) => {
  if (!standing[i] || !wanted(b)) return;
  const kind = city.kindOf(b);
  if (kind === 'block') {
    // Which walls touch a neighbor may have changed, and with it where the doors are
    if (city.measure(b, city.draw(b, site)).solid < 0) fitLarge(i, kind, site);
    return;
  }
  if (kind !== 'home') return;
  const m0 = city.measure(b, city.draw(b, site));
  if (trouble(m0) < 1 && !spills(m0)) {
    if (fits.has(i)) tell.push(['home', NaN, m0.solid, where(world[i]), 'box only']);
    return;
  }
  const best = bestFront(b, site);
  fits.set(i, best.b);
  tell.push(['home', m0.solid, best.m.solid, where(world[i]), `${best.cost.toFixed(1)} left ${best.m.left.toFixed(2)} over the sidewalk ${best.m.onWalk.toFixed(2)} ${JSON.stringify(best.look)}`]);
});

const rows = [...fits].sort((p, q) => p[0] - q[0]).map(([i, b]) => {
  const from = world[i];
  const row = { i: onMap[i], at: middle(from).slice(0, 2) };
  if (b.was && b.ob) row.ob = b.ob;
  if (b.was && city.kindOf(b) !== 'home') row.p = b.p;
  if (b.room) row.look = b.room;
  return row;
});
const worst = tell.sort((p, q) => p[2] - q[2]);
for (const [kind, before, after, name, how] of process.argv.includes('--list') || only ? worst : worst.slice(0, 12)) console.log(`${kind.padEnd(5)} ${before.toFixed(2).padStart(6)} -> ${after.toFixed(2).padStart(5)}  ${name}: ${how}`);
console.log(`${rows.length} buildings fitted: ${rows.filter((r) => r.ob && !r.p).length} homes in a trimmed box, ${rows.filter((r) => r.p).length} outlines cut back, ${rows.filter((r) => Object.keys(r.look ?? {}).length > 1).length} fronts changed, ${rows.filter((r) => r.look && Object.keys(r.look).length === 1).length} only had their paving cut at the curb`);
if (!only) writeFileSync(FILE, `{"note":"Written by npm run fit:houses. i: building, at: its middle on the map, ob: the box or p: the outline that fits, look: what changes out front",\n"buildings":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`);
process.exit(0); // the game's loading helpers keep a message channel open, which would keep node waiting
