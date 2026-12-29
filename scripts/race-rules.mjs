/** What makes a race course a good one, for making them (plan-races.mjs) and checking them (verify-races.mjs). All in meters. */

export const GATE = {
  least: 9,
  most: 26,
  /** From one gate to the next. */
  apart: [120, 420],
  /** How soon there has to be a gate after a turn onto another street. */
  afterTurn: [14, 75],
  /** The most that another way along the streets, even against the traffic, may be shorter than the course between two gates. */
  shortcut: 45,
};

export const GRID = {
  /** From the start line to the middle of the first cars, from row to row, and side by side. */
  first: 5,
  row: 8.5,
  side: 3,
};

/** A turn bends at least this much (radians) within this length. */
const TURN = 0.75;
const TURN_LENGTH = 26;
/** Turns closer together than this are one. */
const ONE_TURN = 45;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** How the line runs at a spot, over the few meters around it. */
export function headingAt({ line, far }, m) {
  const at = (s) => {
    let i = 0;
    while (i < line.length - 2 && far[i + 1] < s) i++;
    const t = Math.max(0, Math.min(1, (s - far[i]) / (far[i + 1] - far[i])));
    return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t];
  };
  const [p, q] = [at(Math.max(0, m - 2)), at(Math.min(far[far.length - 1], m + 2))];
  return Math.atan2(q[0] - p[0], -(q[1] - p[1]));
}

/** How much the line turns from one spot to another (radians). */
export const bendOver = (course, from, to) => wrap(headingAt(course, to) - headingAt(course, from));

/** Turns onto another street: where each begins and ends along the line. The long bends of a rotary or a highway are none. */
export function turnsOf(_G, course, roads) {
  const { lap, route, steps } = course;
  const nameAt = (m) => roads[route.roads[steps(Math.max(0, Math.min(lap, m)))]].n;
  const found = [];
  for (let m = 0; m < lap; m += 3) {
    const swing = bendOver(course, m, m + TURN_LENGTH);
    if (Math.abs(swing) < TURN) continue;
    const last = found[found.length - 1];
    if (last && m < last.ends + 3) {
      last.ends = m + TURN_LENGTH;
      if (Math.abs(swing) > Math.abs(last.swing)) Object.assign(last, { swing, peak: m + TURN_LENGTH / 2 });
    } else found.push({ at: m, ends: m + TURN_LENGTH, swing, peak: m + TURN_LENGTH / 2 });
  }
  const turns = found
    .map(({ swing, peak }) => ({ at: peak - 10, ends: Math.min(lap, peak + 10), swing, from: nameAt(peak - 25), name: nameAt(peak + 25) }))
    .filter((t) => t.from !== t.name);
  for (let i = 1; i < turns.length; i++) {
    if (turns[i].at - turns[i - 1].ends > ONE_TURN) continue;
    turns[i - 1] = { ...turns[i - 1], ends: turns[i].ends, name: turns[i].name, swing: turns[i - 1].swing + turns[i].swing };
    turns.splice(i--, 1);
  }
  return turns;
}

/** Finds out whether there is a shorter way from one spot of a course to another along any streets, also against the traffic. */
export class Shortcuts {
  constructor(network) {
    this.network = network;
    this.known = new Map();
  }

  /** The streets from a node on, as far as `reach` meters. */
  from(node, reach) {
    let far = this.known.get(node);
    if (far && far.reach >= reach) return far;
    const { touching, stretches } = this.network;
    far = new Map([[node, 0]]);
    far.reach = reach;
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
        if (d > reach || d >= (far.get(v) ?? Infinity)) continue;
        far.set(v, d);
        open.push(v);
      }
    }
    this.known.set(node, far);
    return far;
  }

  /** Meters that somebody would save who takes the shortest way from one spot along the course to another. */
  saved({ route, reach, along }, from, to) {
    const [s, e] = [along(from), along(to)];
    const step = (m) => {
      let i = 0;
      while (i < reach.length - 2 && reach[i + 1] < m) i++;
      return i;
    };
    const [i, j] = [step(s), step(e)];
    if (i === j) return 0;
    const ends = (k, m) => [[route.nodes[k], m - reach[k]], [route.nodes[k + 1], reach[k + 1] - m]].filter(([n]) => n >= 0);
    let least = e - s;
    for (const [a, da] of ends(i, s)) {
      const far = this.from(a, 450);
      for (const [b, db] of ends(j, e)) least = Math.min(least, da + (far.get(b) ?? Infinity) + db);
    }
    return e - s - least;
  }
}
