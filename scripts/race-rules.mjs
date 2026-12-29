/** What makes a race course a good one, for laying them out (plan-races.mjs) and checking them (verify-races.mjs). All in meters. */

export const GATE = {
  least: 9,
  most: 26,
  /** From one gate to the next. */
  apart: [120, 420],
  /** How soon there has to be a gate after a turn onto another street. */
  afterTurn: [12, 90],
  /** The most that any other way along the streets, even against the traffic, may be shorter than the course from one gate to the next. */
  shortcut: 25,
  /** The same for the best way across lots, yards and the middle of rotaries. */
  cut: 45,
};

export const GRID = {
  /** From the start line to the middle of the first cars, from row to row, and side by side. */
  first: 5,
  row: 8.5,
  side: 3,
  /** How far it goes on straight after the start line. */
  straight: 60,
  /** That far (m) may the middle of it be off a line from end to end. */
  bow: 1.2,
};

/** A turn bends at least this much (radians) within this length. */
const TURN = 0.75;
const TURN_LENGTH = 26;
/** Turns closer together than this are one, with a gate after the last. There may be one in between too. */
const ONE_TURN = 60;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const headingOf = (dx, dz) => Math.atan2(dx, -dz);

/** Which of these rising numbers is the last one up to a value. Never the last of all, as it is about the stretch after it. */
export function stretchAt(far, m) {
  let [lo, hi] = [0, far.length - 2];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (far[mid] <= m) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** A written line, by how far along it one is. */
export class Line {
  constructor(points) {
    this.points = points;
    this.far = [0];
    for (let i = 1; i < points.length; i++) this.far.push(this.far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    this.length = this.far.at(-1);
    this.closed = points.length > 2 && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1];
  }

  /** On a circuit it goes round and round. Otherwise it goes straight on at both ends. */
  at(m) {
    const { points, far, length, closed } = this;
    if (closed) m = ((m % length) + length) % length;
    const i = stretchAt(far, m);
    const [a, b] = [points[i], points[i + 1]];
    const t = (m - far[i]) / (far[i + 1] - far[i]);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  /** Which way it runs there, over a few meters. */
  heading(m, over = 2) {
    const [p, q] = [this.at(m - over), this.at(m + over)];
    return headingOf(q[0] - p[0], q[1] - p[1]);
  }

  /** How much it turns from one spot to another (radians). */
  bend(from, to) {
    return wrap(this.heading(to) - this.heading(from));
  }
}

/** Turns onto another street: where each begins and ends along the line. The long bends of a rotary or a highway are none. */
export function turnsOf(line, nameAt) {
  const found = [];
  for (let m = 0; m < line.length; m += 3) {
    const swing = line.bend(m, m + TURN_LENGTH);
    if (Math.abs(swing) < TURN) continue;
    const last = found.at(-1);
    if (last && m < last.ends + 3) {
      last.ends = m + TURN_LENGTH;
      if (Math.abs(swing) > Math.abs(last.swing)) Object.assign(last, { swing, peak: m + TURN_LENGTH / 2 });
    } else found.push({ ends: m + TURN_LENGTH, swing, peak: m + TURN_LENGTH / 2 });
  }
  const turns = found
    .map(({ swing, peak }) => ({ at: peak - 10, ends: Math.min(line.length, peak + 10), swing, from: nameAt(peak - 25), name: nameAt(peak + 25) }))
    .filter((t) => t.from !== t.name)
    .map((t) => ({ ...t, parts: [[t.at, t.ends]] }));
  for (let i = 1; i < turns.length; i++) {
    if (turns[i].at - turns[i - 1].ends > ONE_TURN) continue;
    turns[i - 1] = { ...turns[i - 1], ends: turns[i].ends, name: turns[i].name, swing: turns[i - 1].swing + turns[i].swing, parts: [...turns[i - 1].parts, ...turns[i].parts] };
    turns.splice(i--, 1);
  }
  return turns;
}

/** Joins the quickest ways from spot to spot into one route of the street network. Each spot has the way one faces there. */
export function wayThrough(network, spots) {
  const whole = { points: [], roads: [], nodes: [], length: 0 };
  const at = spots.map(({ x, z, heading }) => ({ heading, spot: network.nearest(x, z, heading) }));
  for (let i = 1; i < at.length; i++) {
    const [from, to] = [at[i - 1], at[i]];
    const leg = network.route(from.spot, to.spot, from.heading);
    if (!leg || leg.roads.some((r) => r < 0)) throw new Error(`no way to spot ${i + 1}`);
    whole.length += leg.length;
    if (i === 1) {
      whole.points.push(...leg.points);
      whole.nodes.push(...leg.nodes);
      whole.roads.push(...leg.roads);
      continue;
    }
    // Spots are in the middle of a stretch of street, where the way has to go straight on
    const [a, b, c] = [whole.points.at(-2), whole.points.at(-1), leg.points[1]];
    if (Math.cos(headingOf(b[0] - a[0], b[1] - a[1]) - headingOf(c[0] - b[0], c[1] - b[1])) < 0.5) throw new Error(`turns around at spot ${i} (${b.map(Math.round)})`);
    if (whole.roads.at(-1) === leg.roads[0]) {
      whole.points.pop();
      whole.nodes.pop();
      whole.roads.pop();
    }
    whole.points.push(...leg.points.slice(1));
    whole.nodes.push(...leg.nodes.slice(1));
    whole.roads.push(...leg.roads);
  }
  return whole;
}

/** Finds out whether there is a shorter way from one spot to another along any streets, also against the traffic. */
export class Shortcuts {
  constructor(network) {
    this.network = network;
    this.known = new Map();
  }

  /** The streets from a node on, as far as one gate may be from the next. */
  from(node) {
    let far = this.known.get(node);
    if (far) return far;
    const { touching, stretches } = this.network;
    far = new Map([[node, 0]]);
    const open = [node];
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (far.get(open[i]) < far.get(open[k])) k = i;
      const u = open.splice(k, 1)[0];
      for (const id of touching[u]) {
        const s = stretches[id];
        if (s.road < 0) continue;
        const v = s.a === u ? s.b : s.a;
        const d = far.get(u) + s.len;
        if (d > GATE.apart[1] + 30 || d >= (far.get(v) ?? Infinity)) continue;
        far.set(v, d);
        open.push(v);
      }
    }
    this.known.set(node, far);
    return far;
  }

  /** The shortest way between two spots (from StreetNetwork.nearest), in meters. */
  shortest(p, q) {
    const { stretches } = this.network;
    const ends = ({ stretch, t }) => [[stretches[stretch].a, stretches[stretch].len * t], [stretches[stretch].b, stretches[stretch].len * (1 - t)]];
    let least = p.stretch === q.stretch ? Math.abs(p.t - q.t) * stretches[p.stretch].len : Infinity;
    for (const [a, da] of ends(p)) for (const [b, db] of ends(q)) least = Math.min(least, da + (this.from(a).get(b) ?? Infinity) + db);
    return least;
  }
}

/** Looking for a way across lots goes in steps like a king's and a knight's in chess, on squares of this size (m). */
const SQUARE = 2;
const MOVES = [-2, -1, 0, 1, 2].flatMap((a) => [-2, -1, 0, 1, 2].map((b) => [a, b, Math.hypot(a, b) * SQUARE])).filter(([a, b]) => Math.abs(a) + Math.abs(b) === 3 || (Math.max(Math.abs(a), Math.abs(b)) === 1));

const toLine = (x, z, [ax, az], [bx, bz]) => {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / Math.max(1e-9, ex * ex + ez * ez)));
  return [x - ax - ex * t, z - az - ez * t];
};

/** What is where on the streets, once the city is built. `G` is the game and `world` what buildCity made of it. */
export class Ground {
  constructor(G, world) {
    this.G = G;
    this.world = world;
    this.roads = G.REVERE_CITY.roads;
    this.pavement = new G.RoadGuide(G.joinStreets(this.roads));
    this.curbs = new G.RoadClearanceGrid();
    this.parked = new Map();
    for (const c of world.parkedCars) this.put(this.parked, 20, c.x, c.z, { x: c.x, z: c.z, heading: c.heading, radius: 1.7 });
    this.open = new Map();
    this.streets = new Map();
    for (const road of this.roads) {
      for (let i = 1; i < road.p.length; i++) {
        const [a, b] = [road.p[i - 1], road.p[i]];
        for (let x = Math.floor((Math.min(a[0], b[0]) - 14) / 50); x <= Math.floor((Math.max(a[0], b[0]) + 14) / 50); x++) {
          for (let z = Math.floor((Math.min(a[1], b[1]) - 14) / 50); z <= Math.floor((Math.max(a[1], b[1]) + 14) / 50); z++) this.put(this.streets, 1, x, z, [road, a, b]);
        }
      }
    }
  }

  put(squares, size, x, z, what) {
    const key = `${Math.floor(x / size)},${Math.floor(z / size)}`;
    if (!squares.has(key)) squares.set(key, []);
    squares.get(key).push(what);
  }

  *parkedNear(x, z) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) yield* this.parked.get(`${Math.floor(x / 20) + i},${Math.floor(z / 20) + j}`) ?? [];
  }

  /** Whether something this big (a radius) would touch a parked car. */
  touchesParked(x, z, radius) {
    for (const c of this.parkedNear(x, z)) if (this.G.bump(c, x, z, radius)) return true;
    return false;
  }

  /** How far anything a car can run into is from a spot, up to 6 m. `y` is how high the road is there. */
  room(x, z, y) {
    const { collider } = this.world;
    let [lo, hi] = [0, 6];
    if (!collider.resolveCircle(x, z, hi, y).hit) return hi;
    while (hi - lo > 0.02) {
      const mid = (lo + hi) / 2;
      if (collider.resolveCircle(x, z, mid, y).hit) hi = mid;
      else lo = mid;
    }
    return lo;
  }

  /** The streets somebody at a spot may be on who faces this way, and how far right of their middle that is. */
  streetsAt(x, z, heading) {
    const out = [];
    for (const [road, a, b] of this.streets.get(`${Math.floor(x / 50)},${Math.floor(z / 50)}`) ?? []) {
      const [dx, dz] = toLine(x, z, a, b);
      if (Math.hypot(dx, dz) > this.G.getEffectiveRoadWidth(road) / 2) continue;
      const along = Math.cos(headingOf(b[0] - a[0], b[1] - a[1]) - heading);
      if (Math.abs(along) > 0.76) out.push({ road, against: Boolean(road.ow) && along < 0, right: dx * Math.cos(heading) + dz * Math.sin(heading) });
    }
    return out;
  }

  /** Whether a car fits there, on a grid of squares of 2 m. */
  fits(i, j) {
    const key = i * 65536 + j;
    let yes = this.open.get(key);
    if (yes === undefined) this.open.set(key, (yes = !this.world.collider.touches(i * SQUARE, j * SQUARE, 1.45, 'walking') && !this.G.isOceanCoordinate(i * SQUARE, j * SQUARE)));
    return yes;
  }

  /** The shortest way a car can take over any ground from one spot to another, in meters. Infinity if it is not shorter than `most`. */
  across([x0, z0], [x1, z1], most) {
    const [ei, ej] = [Math.round(x1 / SQUARE), Math.round(z1 / SQUARE)];
    const left = (i, j) => Math.hypot(i - ei, j - ej) * SQUARE;
    const far = new Map();
    const open = [];
    const reach = (i, j, d) => {
      const key = i * 65536 + j;
      if (d >= (far.get(key) ?? Infinity) || !this.fits(i, j)) return;
      far.set(key, d);
      (open[Math.floor(d + left(i, j))] ??= []).push([i, j, d]);
    };
    reach(Math.round(x0 / SQUARE), Math.round(z0 / SQUARE), 0);
    for (let b = 0; b < Math.min(open.length, most); b++) {
      for (const [i, j, d] of open[b] ?? []) {
        if (d > far.get(i * 65536 + j)) continue;
        if (Math.abs(i - ei) + Math.abs(j - ej) <= 1) return d;
        for (const [a, c, long] of MOVES) if (long < 4 || this.fits(i + Math.sign(a) * (Math.abs(a) - 1), j + Math.sign(c) * (Math.abs(c) - 1))) reach(i + a, j + c, d + long);
      }
    }
    return Infinity;
  }

  /** Meters somebody saves who leaves the street between two gates and takes the shortest way there is. Not over or under bridges. */
  cut(line, from, to) {
    const way = to - from - 10;
    return Math.max(0, way - this.across(line.at(from + 5), line.at(to - 5), way + 1));
  }

  /** What is wrong with a place on the grid, if anything. */
  noPlace({ x, z, heading }) {
    const { G } = this;
    for (const [f, r] of [[2.4, -1], [2.4, 1], [-2.4, -1], [-2.4, 1]]) {
      const [wx, wz] = [x + Math.sin(heading) * f + Math.cos(heading) * r, z - Math.cos(heading) * f + Math.sin(heading) * r];
      if (this.pavement.edgeDistance(wx, wz) > -0.05) return 'has a wheel off the pavement';
      if (this.touchesParked(wx, wz, 0.5)) return 'is too close to a parked car';
    }
    const here = this.streetsAt(x, z, heading);
    if (!here.length) return 'is on no street';
    if (here.some((s) => s.against)) return 'faces the traffic of a one-way street';
    if (here.some((s) => !s.road.ow && s.right < 1)) return 'is on the other side of the street';
    const mine = new Set(here.map((s) => s.road.n));
    for (const [road, a, b] of this.streets.get(`${Math.floor(x / 50)},${Math.floor(z / 50)}`) ?? []) {
      if (!mine.has(road.n) && Math.hypot(...toLine(x, z, a, b)) < G.getEffectiveRoadWidth(road) / 2 + 1) return 'is in a junction';
    }
    const free = this.room(x, z, G.getStartHeight(x, z, heading));
    if (free < 1.6) return `is ${free.toFixed(1)} m from something solid`;
    if (this.touchesParked(x, z, 1.3)) return 'touches a parked car';
    return null;
  }
}

/** How far the first meters after the start line are from a straight. */
export function offStraight(line) {
  const [[sx, sz], [ex, ez]] = [line.at(0), line.at(GRID.straight)];
  let most = 0;
  for (let m = 2; m < GRID.straight; m += 2) {
    const [x, z] = line.at(m);
    most = Math.max(most, Math.abs((ex - sx) * (z - sz) - (ez - sz) * (x - sx)) / Math.hypot(ex - sx, ez - sz));
  }
  return most;
}
