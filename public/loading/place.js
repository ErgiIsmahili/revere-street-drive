/*
 * Draws the place where the player is, for the loading screen: first as a line drawing, then in color, and once
 * from straight above. film.js runs it as a worker, so that nothing else has to wait for it.
 *
 * The streets come from public/loading/places/, which scripts/loading-places.mjs writes down from the game's own
 * map and houses. The camera is the game's own behind the car (src/game/cameraRig.ts), so the drawing turns
 * into the game without a jump. Faces are filled into a picture with the distance of each point next to it, and
 * a line only shows where nothing is in front of it.
 *
 * Gets { spot, vehicle, paint, look, width, height, plan }, and answers with where the camera is and the three
 * pictures, or with { failed }.
 */
(() => {
  'use strict';

  // ---- The three looks: the paper and ink of the drawing, and the light in the picture ----

  const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const LOOKS = {
    day: {
      paper: [rgb(0x2a71b3), rgb(0x2f6aac), rgb(0x1b497d)], ink: rgb(0xeaf6ff), street: rgb(0x2c68a6), accent: rgb(0xffd23f),
      sky: [rgb(0x4d72a3), rgb(0x86a3c6), rgb(0xc3ced9)], cloud: [rgb(0xe2e4e6), 0.85], haze: rgb(0xb4bfca), far: 0.0011,
      sun: [0.682, 0.562, 0.468], sunlight: [1.02, 0.97, 0.88], shade: [0.52, 0.53, 0.55], glass: 0, lamps: 0,
    },
    sunset: {
      paper: [rgb(0x451c3a), rgb(0x3a1831), rgb(0x200f21)], ink: rgb(0xffe9dc), street: rgb(0x4a1d2e), accent: rgb(0xff7a52),
      sky: [rgb(0x4a6aa0), rgb(0x8a90b8), rgb(0xddb9b4)], cloud: [rgb(0xe9bfa9), 0.6], haze: rgb(0xb9a5a6), far: 0.0014,
      sun: [-0.952, 0.172, 0.254], sunlight: [0.98, 0.7, 0.5], shade: [0.47, 0.47, 0.55], glass: 0.55, lamps: 0.12,
    },
    night: {
      paper: [rgb(0x0f1f2c), rgb(0x0d1d2a), rgb(0x0e1621)], ink: rgb(0xbfe4ff), street: rgb(0x15212c), accent: rgb(0xffa63d),
      sky: [rgb(0x05080f), rgb(0x0b1425), rgb(0x17233a)], cloud: [rgb(0x1c2a44), 0.4], haze: rgb(0x0c1320), far: 0.003,
      sun: [-0.624, 0.595, -0.51], sunlight: [0.05, 0.07, 0.11], shade: [0.1, 0.115, 0.15], glass: 1, lamps: 1,
    },
  };
  /** Yard, paving, water, sand, park and salt marsh. */
  const GROUND = [[104, 116, 78], [112, 112, 112], [62, 92, 114], [188, 170, 138], [92, 122, 70], [132, 126, 84]];
  /** Marks the player's own street on the drawing from above. */
  const OWN = 0xff0000ff;
  /** Tail lights, which are on when it is dark. */
  const TAIL = [176, 26, 28];
  /** The light of a street lamp, against white. */
  const LAMP = [1, 0.92, 0.78];
  const [ASPHALT, CONCRETE, PANE] = [[92, 85, 78], [160, 155, 146], [66, 82, 100]];

  // ---- Reading the squares of the map around the player ----

  async function unpack(url) {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    const bytes = await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return parse(bytes);
  }

  function parse(bytes) {
    const start = 4 + new DataView(bytes).getUint32(0, true);
    const { parts, ...square } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, start - 4)));
    let at = start;
    for (const [name, count, length] of parts) {
      square[name] = { n: count, d: new Int16Array(bytes, at, length) };
      at += length * 2;
    }
    return square;
  }

  /** The squares of one size that reach into a circle. */
  function around(index, kind, size, x, z, r) {
    const list = [];
    for (let i = Math.floor((x - r) / size); i <= Math.floor((x + r) / size); i++) {
      for (let j = Math.floor((z - r) / size); j <= Math.floor((z + r) / size); j++) {
        const [dx, dz] = [x - Math.max(i * size, Math.min((i + 1) * size, x)), z - Math.max(j * size, Math.min((j + 1) * size, z))];
        const name = `${kind}_${i}_${j}`;
        if (Math.hypot(dx, dz) < r && index.squares.includes(name)) list.push(name);
      }
    }
    return list;
  }

  /** One number of one item, for lists in which every kind of number stands by itself. */
  const get = (list, i, c) => list.d[c * list.n + i];

  // ---- Everything there is to draw, in meters around the player ----

  class Scene {
    /** `x`, `z`: where the middle of everything is. */
    constructor(squares, x, z) {
      this.squares = squares;
      this.x = x;
      this.z = z;
    }

    /** Height of the land, or of the street when there is one. */
    height(x, z) {
      for (const s of this.squares) {
        if (!s.roads) continue;
        const [px, pz] = [(x - s.x) * 100, (z - s.z) * 100];
        for (let i = 0; i < s.roads.n; i++) {
          let inside = true;
          for (let k = 0; k < 4 && inside; k++) {
            const n = (k + 1) % 4;
            const [ax, az, bx, bz] = [get(s.roads, i, k * 3), get(s.roads, i, k * 3 + 2), get(s.roads, i, n * 3), get(s.roads, i, n * 3 + 2)];
            inside = (bx - ax) * (pz - az) - (bz - az) * (px - ax) <= 100;
          }
          if (inside) return { y: get(s.roads, i, 1) / 100 - 0.08, street: s.names[get(s.roads, i, 14)] };
        }
      }
      for (const s of this.squares) {
        if (!s.heights) continue;
        const n = Math.sqrt(s.heights.n);
        const half = ((n - 1) * s.step) / 2;
        const [i, j] = [Math.round((x - s.x + half) / s.step), Math.round((z - s.z + half) / s.step)];
        if (i >= 0 && j >= 0 && i < n && j < n) return { y: lands(s)[j * n + i] / 100 + 0.1, street: '' };
      }
      return { y: 0, street: '' };
    }

    /** The name of the closest street that has one, for somebody parked beside it. */
    street(x, z) {
      let [best, name] = [70, ''];
      for (const s of this.squares) if (s.roads) for (let i = 0; i < s.roads.n; i++) {
        const own = s.names[get(s.roads, i, 14)];
        const d = own ? Math.hypot((get(s.roads, i, 0) + get(s.roads, i, 6)) / 200 + s.x - x, (get(s.roads, i, 2) + get(s.roads, i, 8)) / 200 + s.z - z) : Infinity;
        if (d < best) [best, name] = [d, own];
      }
      return name;
    }
  }

  /** Heights are written down as steps from one to the next. */
  function lands(s) {
    if (s.land) return s.land;
    s.land = new Int16Array(s.heights.n);
    for (let i = 0, h = 0; i < s.heights.n; i++) s.land[i] = h += s.heights.d[i];
    return s.land;
  }

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };

  /** A picture with a distance for every point. */
  class Picture {
    constructor(width, height, eye, target, fov, up = [0, 1, 0]) {
      this.w = width;
      this.h = height;
      this.eye = eye;
      this.ahead = unit([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
      this.right = unit(cross(this.ahead, up));
      this.up = cross(this.right, this.ahead);
      this.focal = height / 2 / Math.tan((fov * Math.PI) / 360);
      /** One over the distance. 0 is the sky. */
      this.near = new Float32Array(width * height);
      this.color = new Uint32Array(width * height);
      /** Which car or tree is seen at a point, so that each gets an outline. 0 is anything else. */
      this.which = new Uint16Array(width * height);
      this.mark = 0;
      this.lo = new Float32Array(height);
      this.hi = new Float32Array(height);
      // Room for one face while it is cut and flattened
      this.v = new Float64Array(36);
      this.c = new Float64Array(48);
      this.s = new Float64Array(24);
    }

    /** Fills a flat face with a color. `lift` pulls it this many meters toward the eye. */
    fill(pts, n, color, lift = 0) {
      const { v, c, s, eye, right: r, up: u, ahead: a, focal, w, h } = this;
      let behind = 0;
      for (let i = 0; i < n; i++) {
        const [x, y, z] = [pts[i * 3] - eye[0], pts[i * 3 + 1] - eye[1], pts[i * 3 + 2] - eye[2]];
        v[i * 3] = x * r[0] + y * r[1] + z * r[2];
        v[i * 3 + 1] = x * u[0] + y * u[1] + z * u[2];
        v[i * 3 + 2] = x * a[0] + y * a[1] + z * a[2];
        if (v[i * 3 + 2] < 0.2) behind++;
      }
      if (behind === n) return;
      // How it is turned, and with that one over the distance at every point of the picture
      let [nx, ny, nz] = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        const j = ((i + 1) % n) * 3;
        const k = i * 3;
        nx += (v[k + 1] - v[j + 1]) * (v[k + 2] + v[j + 2]);
        ny += (v[k + 2] - v[j + 2]) * (v[k] + v[j]);
        nz += (v[k] - v[j]) * (v[k + 1] + v[j + 1]);
      }
      const d = nx * v[0] + ny * v[1] + nz * v[2];
      if (Math.abs(d) < 1e-9) return;
      let m = 0;
      const put = (x, y, z) => {
        c[m * 2] = w / 2 + (x / z) * focal;
        c[m * 2 + 1] = h / 2 - (y / z) * focal;
        m++;
      };
      for (let i = 0; i < n; i++) {
        const [k, j] = [i * 3, ((i + 1) % n) * 3];
        if (v[k + 2] >= 0.2) put(v[k], v[k + 1], v[k + 2]);
        if (v[k + 2] < 0.2 !== v[j + 2] < 0.2) {
          const t = (0.2 - v[k + 2]) / (v[j + 2] - v[k + 2]);
          put(v[k] + (v[j] - v[k]) * t, v[k + 1] + (v[j + 1] - v[k + 1]) * t, 0.2);
        }
      }
      if (m < 3) return;
      const [A, B] = [nx / focal / d, -ny / focal / d];
      const C = nz / d - (A * w) / 2 - (B * h) / 2;
      this.paint(c, m, A, B, C, color, lift);
    }

    paint(c, m, A, B, C, color, lift) {
      const { lo, hi, near, color: out, which, mark, w, h } = this;
      let [top, end] = [Infinity, -Infinity];
      for (let i = 0; i < m; i++) {
        const y = c[i * 2 + 1];
        if (y < top) top = y;
        if (y > end) end = y;
      }
      const y0 = Math.max(0, Math.ceil(top - 0.5));
      const y1 = Math.min(h - 1, Math.floor(end - 0.5));
      if (y1 < y0) return;
      for (let y = y0; y <= y1; y++) {
        lo[y] = Infinity;
        hi[y] = -Infinity;
      }
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m;
        let [ax, ay, bx, by] = [c[i * 2], c[i * 2 + 1], c[j * 2], c[j * 2 + 1]];
        if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
        const from = Math.max(y0, Math.ceil(ay - 0.5));
        const to = Math.min(y1, Math.floor(by - 0.5));
        if (to < from) continue;
        const slope = (bx - ax) / (by - ay);
        let x = ax + (from + 0.5 - ay) * slope;
        for (let y = from; y <= to; y++, x += slope) {
          if (x < lo[y]) lo[y] = x;
          if (x > hi[y]) hi[y] = x;
        }
      }
      for (let y = y0; y <= y1; y++) {
        const x0 = Math.max(0, Math.ceil(lo[y] - 0.5));
        const x1 = Math.min(w - 1, Math.floor(hi[y] - 0.5));
        let q = A * (x0 + 0.5) + B * (y + 0.5) + C;
        for (let x = x0, at = y * w + x0; x <= x1; x++, at++, q += A) {
          const close = lift ? q / (1 - lift * q) : q;
          if (close > near[at]) {
            near[at] = close;
            out[at] = color;
            which[at] = mark;
          }
        }
      }
    }

    /** Where a point is in the picture: sideways, down, and one over its distance. */
    place(x, y, z) {
      const { eye, right: r, up: u, ahead: a, focal } = this;
      const [dx, dy, dz] = [x - eye[0], y - eye[1], z - eye[2]];
      const d = dx * a[0] + dy * a[1] + dz * a[2];
      return [(dx * r[0] + dy * r[1] + dz * r[2]) * focal, (dx * u[0] + dy * u[1] + dz * u[2]) * focal, d];
    }

    /** A thin line between two points into `ink`, where nothing is in front of it. */
    line(ink, ax, ay, az, bx, by, bz, strength, wide = 1, slack = 0.012) {
      const { w, h, near } = this;
      let [px, py, pd] = this.place(ax, ay, az);
      let [qx, qy, qd] = this.place(bx, by, bz);
      if (pd < 0.2 && qd < 0.2) return;
      if (pd < 0.2 || qd < 0.2) {
        const t = (0.2 - pd) / (qd - pd);
        const cut = [px + (qx - px) * t, py + (qy - py) * t, 0.2];
        if (pd < 0.2) [px, py, pd] = cut;
        else [qx, qy, qd] = cut;
      }
      let [x0, y0, i0] = [w / 2 + px / pd, h / 2 - py / pd, 1 / pd];
      let [x1, y1, i1] = [w / 2 + qx / qd, h / 2 - qy / qd, 1 / qd];
      const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
      const [long, lim, side] = steep ? [y1 - y0, h, w] : [x1 - x0, w, h];
      if (Math.abs(long) < 0.7) return;
      if (long < 0) [x0, y0, i0, x1, y1, i1] = [x1, y1, i1, x0, y0, i0];
      const [m0, m1, s0, s1] = steep ? [y0, y1, x0, x1] : [x0, x1, y0, y1];
      const [ds, di] = [(s1 - s0) / (m1 - m0), (i1 - i0) / (m1 - m0)];
      const from = Math.max(0, Math.round(m0));
      const to = Math.min(lim - 1, Math.round(m1));
      const half = wide / 2;
      const [across, along] = steep ? [1, w] : [w, 1];
      for (let m = from; m <= to; m++) {
        const s = s0 + (m + 0.5 - m0) * ds;
        if (s < 1 || s > side - 2) continue;
        const i = i0 + (m + 0.5 - m0) * di;
        const mid = m * along + (s | 0) * across;
        // Seen if it is in front of anything at the point itself or right beside it
        const close = i * (1 + slack) + 0.0004;
        if (close < near[mid] && close < near[mid - across] && close < near[mid + across]) continue;
        for (let k = Math.max(0, Math.floor(s - half)); k <= Math.min(side - 1, Math.floor(s + half)); k++) {
          const cover = Math.min(k + 1, s + half) - Math.max(k, s - half);
          const at = m * along + k * across;
          const v = strength * Math.min(1, cover) * 255;
          if (v > ink[at]) ink[at] = v;
        }
      }
    }
  }

  // ---- Shapes that are not on the map ----

  /** A car as corners [ahead, up, right] and colors. The proportions are of its kind, stretched to its size. */
  function carFaces({ kind, length, width }, paint, parked = false) {
    // Widths are with the mirrors, which are not drawn
    const [L, W] = [(length / 2) * 0.97, (width / 2) * ({ suv: 0.87, van: 0.92 }[kind] ?? 0.94)];
    const tall = { suv: 1.74, van: 2.1, supercar: 1.2 }[kind] ?? 1.45;
    const belt = { suv: 1.12, van: 1.16, supercar: 0.88 }[kind] ?? 0.98;
    const nose = { suv: 1.0, van: 1.05, supercar: 0.66 }[kind] ?? 0.78;
    // Along the car: the end of the rear window, the roof, and the foot of the windshield
    const [t0, r1, r0, w0] = { suv: [-0.94, -0.74, 0.14, 0.4], van: [-0.97, -0.92, 0.42, 0.64], supercar: [-0.8, -0.28, 0.08, 0.44] }[kind] ?? [-0.76, -0.4, 0.1, 0.4];
    const out = [];
    const add = (color, soft, ...p) => out.push([p, color, soft]);
    const [glass, black, red, plate, dark] = [[30, 36, 44], [24, 24, 26], parked ? [120, 22, 24] : TAIL, [214, 216, 218], paint.map((v) => v * 0.72)];
    /** The back of the car: `u` from left to right, `v` from the bumper up to the trunk. */
    const back = (u, v, far = 0) => [-L * (0.985 - 0.09 * u ** 4) + 0.16 * Math.max(0, v - 0.55) + 0.1 * Math.max(0, 0.3 - v) - far, 0.38 + (belt - 0.4) * v, u * W * (0.93 + 0.03 * v)];
    const patch = (color, soft, u0, u1, v0, v1, far, steps = 1) => {
      for (let k = 0; k < steps; k++) {
        const [a, b] = [u0 + ((u1 - u0) * k) / steps, u0 + ((u1 - u0) * (k + 1)) / steps];
        add(color, soft, back(a, v0, far), back(b, v0, far), back(b, v1, far), back(a, v1, far));
      }
    };
    patch(dark, 0.12, -1, 1, 0, 0.3, 0.01, 6);
    patch(paint, 0.08, -1, 1, 0.3, 0.62, 0, 6);
    patch(paint, 0.08, -1, 1, 0.62, 1, 0, 6);
    patch(black, 0.4, -0.62, 0.62, 0.03, 0.15, 0.05, 1);
    patch(plate, 0.9, -0.19, 0.19, 0.42, 0.6, 0.03, 1);
    for (const s of [-1, 1]) {
      if (s < 0) patch(red, 0.9, -0.99, -0.5, 0.66, 0.9, 0.025, 2);
      else patch(red, 0.9, 0.5, 0.99, 0.66, 0.9, 0.025, 2);
      const q = (color, soft, ...p) => {
        const side = p.map(([a, u, r]) => [a, u, r * s]);
        add(color, soft, ...(s > 0 ? side : side.reverse()));
      };
      const [x, , w] = back(1, 0.5);
      const line = [[x, belt - 0.03, w], [t0 * L, belt, W], [w0 * L, belt - 0.02, W], [L * 0.88, nose, W * 0.93], [L, nose - 0.14, W * 0.8]];
      for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i], line[i + 1]];
        q(paint, 0.12, [a[0], 0.62, a[2]], [b[0], 0.62, b[2]], [b[0], b[1], b[2] * 0.985], [a[0], a[1], a[2] * 0.985]);
        q(paint, 0.12, [a[0], 0.4, a[2] * 0.96], [b[0], 0.4, b[2] * 0.96], [b[0], 0.62, b[2]], [a[0], 0.62, a[2]]);
      }
      q(glass, 0.7, [t0 * L, belt, W * 0.93], [w0 * L, belt, W * 0.93], [r0 * L, tall - 0.06, W * 0.74], [r1 * L, tall - 0.06, W * 0.74]);
      q(paint, 0.3, [r1 * L, tall - 0.06, W * 0.74], [r0 * L, tall - 0.06, W * 0.74], [r0 * L, tall, W * 0.52], [r1 * L, tall, W * 0.52]);
      for (const at of [0.6, -0.6]) {
        const ring = (r, o) => Array.from({ length: 12 }, (_, i) => [at * L + Math.cos((i / 6) * Math.PI) * r, 0.34 + Math.sin((i / 6) * Math.PI) * r, W + o]);
        q(black, 0.8, ...ring(0.34, 0.005));
        q([128, 132, 136], 0.6, ...ring(0.2, 0.02));
      }
    }
    const wide = (color, soft, a, b, up0, up1, w0, w1) => add(color, soft, [a, up0, -w0], [a, up0, w0], [b, up1, w1], [b, up1, -w1]);
    wide(paint, 0.5, -L * 0.93, t0 * L, belt - 0.03, belt, W * 0.96, W * 0.98);
    wide(paint, 0.3, t0 * L, r1 * L, belt, tall, W * 0.93, W * 0.7);
    wide(glass, 0.8, t0 * L + 0.02 - 0.03, r1 * L - 0.03, belt + 0.05, tall - 0.05, W * 0.8, W * 0.62);
    wide(paint, 0.3, r1 * L, r0 * L, tall, tall, W * 0.52, W * 0.52);
    wide(glass, 0.8, r0 * L, w0 * L, tall, belt, W * 0.66, W * 0.88);
    wide(paint, 0.3, w0 * L, L * 0.88, belt - 0.02, nose, W * 0.97, W * 0.92);
    wide(paint, 0.3, L * 0.88, L, nose, nose - 0.14, W * 0.92, W * 0.8);
    wide(dark, 0.5, L, L, nose - 0.14, 0.27, W * 0.8, W * 0.8);
    return out;
  }

  /** Somebody on a bicycle or a motorcycle, in the same way as a car. */
  function riderFaces({ kind }, paint) {
    const motor = kind === 'motorcycle';
    const out = [];
    /** A square beam from one point to another. */
    const limb = (a, b, r, color, end = r) => {
      const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const p = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const q = cross(d, p);
      const ring = (c, size) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => [0, 1, 2].map((k) => c[k] + (p[k] * i + q[k] * j) * size));
      const [near, far] = [ring(a, r), ring(b, end)];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        out.push([[near[i], near[j], far[j], far[i]], color, 0.35], [[far[i], far[j], near[j], near[i]], color, 0.35]);
      }
      out.push([near, color, 0.35], [[...near].reverse(), color, 0.35], [far, color, 0.35], [[...far].reverse(), color, 0.35]);
    };
    const [skin, hair, shirt, jeans, tire, steel] = [[168, 124, 96], [48, 38, 32], [52, 56, 66], [54, 66, 96], [28, 28, 30], [120, 124, 128]];
    const wheel = (x, r, w) => {
      const at = (i) => [x + Math.cos((i / 8) * Math.PI) * r, r + Math.sin((i / 8) * Math.PI) * r];
      for (let i = 0; i < 16; i++) limb([...at(i), 0], [...at(i + 1), 0], w, tire);
    };
    const [saddle, grip, peg] = motor ? [[-0.25, 0.86], [0.37, 0.96, 0.28], [-0.25, 0.36, 0.24]] : [[-0.36, 0.97], [0.05, 1.03, 0.29], [-0.08, 0.32, 0.13]];
    wheel(motor ? 0.72 : 0.55, motor ? 0.31 : 0.335, motor ? 0.06 : 0.02);
    wheel(motor ? -0.72 : -0.55, motor ? 0.31 : 0.335, motor ? 0.08 : 0.02);
    if (motor) {
      limb([-0.75, 0.86, 0], [-0.1, 0.76, 0], 0.09, paint, 0.15);
      limb([-0.1, 0.74, 0], [0.45, 0.82, 0], 0.17, paint, 0.14);
      limb([0.45, 0.5, 0], [0.72, 0.95, 0], 0.16, paint, 0.1);
      limb([-0.3, 0.45, 0], [0.35, 0.45, 0], 0.15, steel);
      limb([-0.86, 0.82, 0], [-0.8, 0.86, 0], 0.06, TAIL);
    } else {
      for (const [a, b] of [[[-0.36, 0.86, 0], [-0.1, 0.3, 0]], [[-0.1, 0.3, 0], [0.42, 0.8, 0]], [[-0.33, 0.76, 0], [0.4, 0.88, 0]], [[-0.55, 0.335, 0], [-0.1, 0.3, 0]], [[0.38, 0.96, 0], [0.55, 0.335, 0]]]) limb(a, b, 0.018, paint);
      limb([-0.44, 0.9, 0], [-0.24, 0.92, 0], 0.07, tire);
    }
    limb([0.3, grip[1], 0], [grip[0], grip[1], grip[2]], 0.014, steel);
    limb([0.3, grip[1], 0], [grip[0], grip[1], -grip[2]], 0.014, steel);
    const [sx, sy] = saddle;
    const chest = motor ? [sx + 0.32, sy + 0.48, 0] : [sx + 0.16, sy + 0.56, 0];
    limb([sx, sy + 0.02, 0], [chest[0], chest[1] - 0.2, 0], 0.15, shirt, 0.17);
    limb([chest[0] - 0.06, chest[1] - 0.24, 0], chest, 0.17, shirt, 0.15);
    limb([chest[0], chest[1], 0], [chest[0] + 0.02, chest[1] + 0.12, 0], 0.05, skin);
    limb([chest[0] + 0.03, chest[1] + 0.09, 0], [chest[0] + 0.04, chest[1] + 0.2, 0], 0.058, hair, 0.086);
    limb([chest[0] + 0.04, chest[1] + 0.2, 0], [chest[0] + 0.05, chest[1] + 0.33, 0], 0.086, hair, 0.05);
    for (const s of [-1, 1]) {
      const [shoulder, elbow] = [[chest[0], chest[1] - 0.05, s * 0.18], [(chest[0] + grip[0]) / 2 - 0.02, (chest[1] + grip[1]) / 2 - 0.06, s * (grip[2] - 0.01)]];
      limb(shoulder, elbow, 0.05, shirt);
      limb(elbow, [grip[0], grip[1], s * grip[2]], 0.04, motor ? shirt : skin);
      const knee = [sx + (motor ? 0.42 : 0.4), sy - (s > 0 && !motor ? 0.22 : 0.08), s * 0.16];
      limb([sx, sy + 0.04, s * 0.09], knee, 0.08, jeans, 0.065);
      limb(knee, [peg[0], peg[1] + (s > 0 || motor ? 0 : 0.22), s * peg[2]], 0.06, jeans, 0.045);
      limb([peg[0] - 0.08, peg[1] + (s > 0 || motor ? -0.03 : 0.19), s * peg[2]], [peg[0] + 0.14, peg[1] + (s > 0 || motor ? -0.03 : 0.19), s * peg[2]], 0.045, [40, 40, 44]);
    }
    return out;
  }

  /** Puts such a shape on the street. */
  function standing(shape, x, y, z, heading) {
    const [s, c] = [Math.sin(heading), Math.cos(heading)];
    return shape.map(([p, color, soft]) => [p.flatMap(([ahead, up, right]) => [x + s * ahead + c * right, y + up, z - c * ahead + s * right]), color, soft]);
  }

  /** A tree: a trunk, and a crown of three rings. */
  function treeFaces(x, y, z, r, evergreen, seed) {
    const out = [];
    const tall = evergreen ? r * 3.2 + 2 : r * 1.9 + 2.2;
    const foot = evergreen ? 0.8 : Math.min(2.6, tall * 0.34);
    const wood = [92, 76, 62];
    const leaf = evergreen ? [52, 78, 54] : [84, 104, 58];
    const rings = evergreen ? [[foot, 1], [foot + (tall - foot) * 0.45, 0.62], [tall - 0.3, 0.12]] : [[foot, 0.45], [foot + (tall - foot) * 0.36, 1], [foot + (tall - foot) * 0.74, 0.78], [tall, 0.25]];
    const at = (k, i) => {
      const a = ((i % 7) / 7) * Math.PI * 2 + seed + k * 0.4;
      const wob = 0.84 + 0.3 * Math.abs(Math.sin(seed * 7 + (i % 7) * 12.9 + k * 4.1));
      return [x + Math.cos(a) * r * rings[k][1] * wob, y + rings[k][0], z + Math.sin(a) * r * rings[k][1] * wob];
    };
    const t = Math.min(0.24, 0.08 + r * 0.04);
    for (const [ax, az, bx, bz] of [[-t, t, t, t], [t, t, t, -t], [t, -t, -t, -t], [-t, -t, -t, t]]) out.push([[x + ax, y, z + az, x + bx, y, z + bz, x + bx, y + foot + 0.4, z + bz, x + ax, y + foot + 0.4, z + az], wood]);
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < 7; i++) {
      const shade = 0.86 + 0.28 * Math.abs(Math.sin(seed * 3 + i * 5.3 + k * 9.1));
      out.push([[...at(k, i + 1), ...at(k, i), ...at(k + 1, i), ...at(k + 1, i + 1)], leaf.map((v) => v * shade), 0.3]);
    }
    out.push([Array.from({ length: 7 }, (_, i) => at(rings.length - 1, 6 - i)).flat(), leaf, 0.3]);
    return out;
  }

  // ---- Drawing ----

  /**
   * Draws a scene as seen by `picture`. `ink` gets the lines; the colors are in the picture itself.
   * `from` is where the player is, around whom small things are drawn too.
   */
  function draw(picture, scene, look, { reach, car, plan = '' }) {
    const L = LOOKS[look];
    const { w, h, eye } = picture;
    const ink = new Uint8Array(w * h);
    const flat = Boolean(plan);
    const later = [];
    let marks = 0;
    const lamps = [];
    if (L.lamps) for (const s of scene.squares) if (s.poles) for (let i = 0; i < s.poles.n; i++) {
      if (!(get(s.poles, i, 5) & 2)) continue;
      const [x, y, z] = [get(s.poles, i, 0) / 100 + s.x, get(s.poles, i, 1) / 100, get(s.poles, i, 2) / 100 + s.z];
      if (Math.hypot(x - eye[0], z - eye[2]) < 130) lamps.push([x + (get(s.poles, i, 3) / 100) * 2.6, y + 8.1, z + (get(s.poles, i, 4) / 100) * 2.6]);
    }

    // Main roads have metal lamp posts, which are not on the list
    if (L.lamps && lamps.filter((l) => Math.hypot(l[0] - eye[0], l[2] - eye[2]) < 45).length < 2) {
      const [ax, , az] = picture.ahead;
      for (const d of [8, 42, 76, 110]) lamps.push([eye[0] + ax * d - az * 6, eye[1] + 7, eye[2] + az * d + ax * 6]);
    }

    /** What a color looks like in this light, on a face turned this way, at this distance. */
    const lit = (color, nx, ny, nz, x, y, z, glow = 0) => {
      const sun = Math.max(0, nx * L.sun[0] + ny * L.sun[1] + nz * L.sun[2]);
      const open = 0.78 + 0.22 * ny;
      let warm = 0;
      for (const [lx, ly, lz] of lamps) {
        const [dx, dy, dz] = [lx - x, ly - y, lz - z];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 1600) continue;
        warm += (Math.max(0.2, (dx * nx + dy * ny + dz * nz) / Math.sqrt(d2)) * 200) / (120 + d2);
      }
      warm = color === TAIL && L.lamps ? 1.1 : Math.min(1, warm) * L.lamps;
      const d = Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
      const far = 1 - Math.exp(-d * L.far * 1.6);
      let out = 0xff000000;
      for (let k = 0; k < 3; k++) {
        let v = color[k] * (L.shade[k] * open + L.sunlight[k] * sun + warm * LAMP[k]);
        if (glow) v = v * (1 - glow) + [255, 196, 112][k] * glow;
        // Bright colors come closer to white without getting there
        v = v > 200 ? 200 + 55 * (1 - Math.exp((200 - v) / 55)) : v;
        v += (L.haze[k] - v) * far;
        out |= (v & 255) << (8 * k);
      }
      return out >>> 0;
    };

    /** Lines fade with distance, or the far end of a street would be one white blot. */
    const strength = (x, y, z) => (flat ? 0.8 : Math.max(0.16, Math.min(1, 1.12 - Math.hypot(x - eye[0], y - eye[1], z - eye[2]) / 150)));
    const thick = Math.max(1, h / 720);

    /** Fills a face that shows its front, and notes down its edges. */
    const face = (p, n, color, { glass = false, soft = 0, wall = false, both = false, lift = 0 } = {}) => {
      let [nx, ny, nz] = [0, 0, 0];
      let [cx, cy, cz] = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        const [k, j] = [i * 3, ((i + 1) % n) * 3];
        nx += (p[k + 1] - p[j + 1]) * (p[k + 2] + p[j + 2]);
        ny += (p[k + 2] - p[j + 2]) * (p[k] + p[j]);
        nz += (p[k] - p[j]) * (p[k + 1] + p[j + 1]);
        cx += p[k];
        cy += p[k + 1];
        cz += p[k + 2];
      }
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-6) return;
      [nx, ny, nz, cx, cy, cz] = [nx / l, ny / l, nz / l, cx / n, cy / n, cz / n];
      if ((eye[0] - p[0]) * nx + (eye[1] - p[1]) * ny + (eye[2] - p[2]) * nz <= 0) {
        if (!both) return;
        [nx, ny, nz] = [-nx, -ny, -nz];
      }
      const glow = glass ? L.glass * [0, 0.95, 0.75, 0.2, 0.9, 0.08][Math.abs(Math.round(cx * 1.7 + cz * 2.3 + Math.floor(cy / 3) * 5)) % 6] : 0;
      picture.fill(p, n, lit(color, nx, ny, nz, cx, cy, cz), lift);
      if (glass && n === 4) {
        // A frame around two panes
        const at = (u, v) => [0, 1, 2].map((k) => p[k] + (p[k + 3] - p[k]) * u + (p[k + 9] - p[k]) * v);
        const far = Math.hypot(cx - eye[0], cy - eye[1], cz - eye[2]);
        for (const [a, b] of far < 60 ? [[0.07, 0.47], [0.53, 0.94]] : [[0.07, 0.94]]) {
          picture.fill([...at(0.09, a), ...at(0.91, a), ...at(0.91, b), ...at(0.09, b)], 4, lit(PANE, nx, ny, nz, cx, cy, cz, glow), 0.03 + far * 0.002);
        }
      }
      const s = strength(cx, cy, cz) * (soft || 1);
      later.push(() => {
        for (let i = 0; i < n; i++) {
          const [k, j] = [i * 3, ((i + 1) % n) * 3];
          picture.line(ink, p[k], p[k + 1], p[k + 2], p[j], p[j + 1], p[j + 2], s, thick);
        }
        if (glass && n === 4) picture.line(ink, (p[0] + p[9]) / 2, (p[1] + p[10]) / 2, (p[2] + p[11]) / 2, (p[3] + p[6]) / 2, (p[4] + p[7]) / 2, (p[5] + p[8]) / 2, s * 0.6, thick);
        // The boards of a wall nearby
        if (wall && Math.abs(ny) < 0.1 && n === 4 && Math.abs(p[1] - p[4]) < 0.05 && Math.hypot(cx - eye[0], cz - eye[2]) < 32) {
          for (let y = Math.min(p[1], p[10]) + 0.25; y < Math.max(p[1], p[10]); y += 0.25) {
            const t = (y - p[1]) / (p[10] - p[1] || 1);
            picture.line(ink, p[0] + (p[9] - p[0]) * t, y, p[2] + (p[11] - p[2]) * t, p[3] + (p[6] - p[3]) * t, y, p[5] + (p[8] - p[5]) * t, 0.17, thick);
          }
        }
      });
    };

    const p = new Float64Array(30);
    const near2 = (x, z, r) => (x - scene.x) ** 2 + (z - scene.z) ** 2 < r * r;

    for (const sq of scene.squares) {
      const [mx, mz] = [sq.x, sq.z];
      if (sq.heights) {
        const n = Math.sqrt(sq.heights.n);
        const land = lands(sq);
        const half = ((n - 1) * sq.step) / 2;
        const jump = flat ? 2 : 1;
        for (let j = 0; j + jump < n; j += jump) for (let i = 0; i + jump < n; i += jump) {
          const [x, z] = [mx - half + i * sq.step, mz - half + j * sq.step];
          if (!near2(x, z, reach)) continue;
          const e = sq.step * jump;
          const q = [x, land[j * n + i] / 100, z, x, land[(j + jump) * n + i] / 100, z + e, x + e, land[(j + jump) * n + i + jump] / 100, z + e, x + e, land[j * n + i + jump] / 100, z];
          const kind = sq.kinds.d[j * n + i];
          const speck = 0.94 + 0.12 * Math.abs(Math.sin(i * 12.9 + j * 78.2));
          const c = lit(GROUND[kind].map((v) => v * speck), 0, 1, 0, x + e / 2, q[1], z + e / 2);
          picture.fill(q, 3, c);
          picture.fill([q[0], q[1], q[2], q[6], q[7], q[8], q[9], q[10], q[11]], 3, c);
        }
      }
      if (sq.roads) for (let i = 0; i < sq.roads.n; i++) {
        for (let k = 0; k < 12; k++) p[k] = get(sq.roads, i, k) / 100 + (k % 3 === 0 ? mx : k % 3 === 2 ? mz : 0);
        if (!near2(p[0], p[2], reach)) continue;
        const own = flat && sq.names[get(sq.roads, i, 14)] === plan;
        // In short pieces near the camera at night, so that the lamps light the street in pools
        const pieces = lamps.length && Math.hypot(p[0] - eye[0], p[2] - eye[2]) < 60 ? 5 : 1;
        for (let piece = 0; piece < pieces; piece++) {
          const [t0, t1] = [piece / pieces, (piece + 1) / pieces];
          const at = (a, b, t) => [0, 1, 2].map((k) => p[a + k] + (p[b + k] - p[a + k]) * t);
          const q = [...at(0, 9, t0), ...at(3, 6, t0), ...at(3, 6, t1), ...at(0, 9, t1)];
          const [cx, cy, cz] = [(q[0] + q[6]) / 2, q[1], (q[2] + q[8]) / 2];
          const c = own ? OWN : lit(ASPHALT, 0, 1, 0, cx, cy, cz);
          // The player's own street runs on across the others on the drawing from above
          const lift = own ? 1 : 0.02;
          picture.fill(q, 3, c, lift);
          picture.fill([q[0], q[1], q[2], q[6], q[7], q[8], q[9], q[10], q[11]], 3, c, lift);
          // Sidewalks: from the curb outward on either side
          const wide = Math.hypot(q[3] - q[0], q[5] - q[2]) || 1;
          const [nx, nz] = [(q[3] - q[0]) / wide, (q[5] - q[2]) / wide];
          for (const [a, b, dir, walk] of [[0, 9, -1, get(sq.roads, i, 12) / 100], [3, 6, 1, get(sq.roads, i, 13) / 100]]) {
            if (walk < 0.4) continue;
            const [ox, oz] = [nx * dir * walk, nz * dir * walk];
            const g = [q[a], q[a + 1] + 0.05, q[a + 2], q[b], q[b + 1] + 0.05, q[b + 2], q[b] + ox, q[b + 1] + 0.1, q[b + 2] + oz, q[a] + ox, q[a + 1] + 0.1, q[a + 2] + oz];
            picture.fill(g, 4, lit(CONCRETE, 0, 1, 0, cx + ox * 4, cy, cz + oz * 4), -0.05);
          }
        }
      }
      for (let i = 0; i < sq.faces.n; i++) {
        const f = sq.faces;
        const [x, y, z] = [get(f, i, 0) / 100 + mx, get(f, i, 1) / 100, get(f, i, 2) / 100 + mz];
        if (!near2(x, z, sq.heights ? reach : Math.min(reach, 95))) continue;
        const q = [x, y, z];
        for (let k = 3; k < 12; k++) q.push(get(f, i, k) / 100 + q[k % 3]);
        const paint = get(f, i, 12) & 0xffff;
        const color = [10, 5, 0].map((s) => (((paint >> s) & 31) * 255) / 31);
        const three = q[6] === q[9] && q[7] === q[10] && q[8] === q[11];
        const glass = paint > 0x7fff;
        face(q, three ? 3 : 4, color, { glass, wall: Boolean(sq.heights) });
      }
      if (sq.trees) for (let i = 0; i < sq.trees.n; i++) {
        const [x, y, z, r] = [get(sq.trees, i, 0) / 100 + mx, get(sq.trees, i, 1) / 100, get(sq.trees, i, 2) / 100 + mz, get(sq.trees, i, 3) / 100];
        if (!near2(x, z, Math.min(reach, 170)) || Math.hypot(x - eye[0], y - eye[1], z - eye[2]) < r + 1.5) continue;
        picture.mark = ++marks;
        for (const [q, color, soft] of treeFaces(x, y, z, r, get(sq.trees, i, 4) === 1, (x * 7.3 + z * 3.1) % 6.28)) face(q, q.length / 3, color, { soft });
        picture.mark = 0;
      }
      if (sq.cars && !flat) for (let i = 0; i < sq.cars.n; i++) {
        const [x, y, z, turn] = [get(sq.cars, i, 0) / 100 + mx, get(sq.cars, i, 1) / 100, get(sq.cars, i, 2) / 100 + mz, get(sq.cars, i, 3) / 100];
        if (!near2(x, z, 90) || Math.hypot(x - eye[0], z - eye[2]) < 3) continue;
        const color = [[140, 144, 150], [58, 62, 70], [104, 30, 32], [214, 216, 218], [44, 62, 100], [92, 96, 100]][Math.abs(Math.round(x + z * 2)) % 6];
        const kind = Math.abs(Math.round(x * 3 + z)) % 2 ? 'suv' : 'car';
        picture.mark = ++marks;
        for (const [q, c, soft] of standing(carFaces({ kind, length: 4.6, width: 1.84 }, color, true), x, y, z, turn)) face(q, q.length / 3, c, { soft });
        picture.mark = 0;
      }
      if (sq.poles && !flat) for (let i = 0; i < sq.poles.n; i++) {
        const [x, y, z, ix, iz] = [get(sq.poles, i, 0) / 100 + mx, get(sq.poles, i, 1) / 100, get(sq.poles, i, 2) / 100 + mz, get(sq.poles, i, 3) / 100, get(sq.poles, i, 4) / 100];
        if (!near2(x, z, 200)) continue;
        const what = get(sq.poles, i, 5);
        const [dx, dz] = [eye[0] - x, eye[2] - z];
        const d = Math.hypot(dx, dz);
        const [sx, sz] = [(-dz / d) * 0.14, (dx / d) * 0.14];
        const wood = [118, 102, 86];
        face([x - sx, y, z - sz, x + sx, y, z + sz, x + sx * 0.8, y + 10.4, z + sz * 0.8, x - sx * 0.8, y + 10.4, z - sz * 0.8], 4, wood, { both: true });
        const beam = (oy, a, b, t, color) => face([x + ix * a, y + oy, z + iz * a, x + ix * b, y + oy, z + iz * b, x + ix * b, y + oy + t, z + iz * b, x + ix * a, y + oy + t, z + iz * a], 4, color, { both: true });
        if (what & 1) beam(10.05, -1.2, 1.2, 0.13, wood);
        if (what & 2) {
          beam(8.0, 0.1, 2.4, 0.06, [150, 156, 160]);
          beam(8.02, 2.3, 2.9, 0.12, L.lamps > 0.5 ? [255, 230, 180] : [150, 156, 160]);
        }
        if (what & 4) face([x - sx * 2 + ix * -0.4, y + 8.95, z - sz * 2 + iz * -0.4, x + sx * 2 + ix * -0.4, y + 8.95, z + sz * 2 + iz * -0.4, x + sx * 2 + ix * -0.4, y + 9.9, z + sz * 2 + iz * -0.4, x - sx * 2 + ix * -0.4, y + 9.9, z - sz * 2 + iz * -0.4], 4, [160, 166, 168], { both: true });
      }
    }
    if (car) {
      picture.mark = ++marks;
      for (const [q, c, soft] of car) face(q, q.length / 3, c, { soft, lift: 0.02 });
      picture.mark = 0;
    }

    for (const go of later) go();
    // Around each car and tree, and where the land meets the sky
    const { which, near } = picture;
    if (!flat) for (let y = 1; y < h - 1; y++) for (let at = y * w + 1; at < (y + 1) * w - 1; at++) {
      const m = which[at];
      let v = 0;
      if (m && (which[at - 1] !== m || which[at + 1] !== m || which[at - w] !== m || which[at + w] !== m)) v = 255 * Math.max(0.16, Math.min(1, 1.12 - 1 / near[at] / 150));
      else if (!m && near[at] && !near[at - w]) v = 70;
      if (v > ink[at]) ink[at] = v;
      if (m && v && thick >= 1.5 && v > ink[at + 1]) ink[at + 1] = v;
    }
    // Curbs, sidewalks, wires, fences and rails, which are only lines
    for (const sq of scene.squares) if (sq.lines) for (let i = 0; i < sq.lines.n; i++) {
      const q = [0, 1, 2, 3, 4, 5].map((k) => get(sq.lines, i, k) / 100 + (k % 3 === 0 ? sq.x : k % 3 === 2 ? sq.z : 0));
      const kind = get(sq.lines, i, 6);
      const wire = kind === 4 || kind === 5;
      if (!near2(q[0], q[2], wire ? 170 : reach) || (flat && kind !== 1 && kind < 7)) continue;
      const s = strength(q[0], q[1], q[2]) * [0, 0.95, 0.5, 0.75, 0.8, 1, 0.6, 0.6, 0.7, 0.95][kind];
      picture.line(ink, ...q, s, thick * (kind === 5 ? 1.5 : 1), wire ? 0 : 0.05);
      if (wire || kind === 6 || kind === 3 || kind > 7) {
        // These are thin in the picture as well
        const [nx, ny, nz] = [0, 1, 0];
        later[0] = null;
        (picture.thin ??= []).push([q, kind, lit(kind === 3 ? [206, 172, 70] : kind === 8 ? [226, 228, 228] : kind === 6 ? [104, 108, 110] : [34, 36, 40], nx, ny, nz, q[0], q[1], q[2])]);
      }
    }
    return ink;
  }

  /** Lays thin lines over the colors, softly. */
  function thinLines(picture, thick) {
    const mask = new Uint8Array(picture.w * picture.h);
    for (const [q, kind, color] of picture.thin ?? []) {
      mask.fill(0, 0, 0);
      const d = Math.min(...[0, 3].map((k) => Math.hypot(q[k] - picture.eye[0], q[k + 1] - picture.eye[1], q[k + 2] - picture.eye[2])));
      const wide = Math.max(0.8, Math.min(9, ([0, 0, 0, 0.12, 0.04, 0.07, 0.05, 0, 0.06, 0.1][kind] * picture.focal) / Math.max(4, d)));
      const own = { ink: mask, touched: [] };
      picture.line(new Proxy(mask, { get: (t, k) => t[k], set: (t, k, v) => (own.touched.push(+k, v), true) }), ...q, kind === 6 ? 0.55 : 0.8, wide * Math.min(1, thick), kind === 3 || kind === 8 ? 0.05 : 0);
      for (let i = 0; i < own.touched.length; i += 2) mix(picture.color, own.touched[i], color, own.touched[i + 1] / 255);
    }
  }

  function mix(out, at, color, t) {
    const a = out[at];
    let v = 0xff000000;
    for (let s = 0; s < 24; s += 8) v |= (((a >> s) & 255) + (((color >> s) & 255) - ((a >> s) & 255)) * t) << s;
    out[at] = v >>> 0;
  }

  /** Paper, streets and ink, as one opaque picture. */
  function drawing(picture, ink, look, plan) {
    const { paper, ink: pen, street, accent } = LOOKS[look];
    const { w, h, near, color } = picture;
    const out = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) {
      const t = y / h;
      const [a, b, s] = t < 0.45 ? [paper[0], paper[1], t / 0.45] : [paper[1], paper[2], (t - 0.45) / 0.55];
      for (let x = 0; x < w; x++) {
        const at = y * w + x;
        const own = plan && near[at] && color[at] === OWN;
        const i = ink[at] / 255;
        // Seen from above, it lies on the map without an edge
        const clear = plan ? Math.max(0, Math.min(1, (1 - Math.hypot(x / w - 0.5, y / h - 0.5) * 2) * 4)) : 1;
        let v = Math.round(255 * clear * clear * (3 - 2 * clear)) << 24;
        for (let k = 0; k < 3; k++) {
          let c = a[k] + (b[k] - a[k]) * s;
          if (own) c += (accent[k] - c) * 0.62;
          c += (pen[k] - c) * i;
          v |= c << (8 * k);
        }
        out[at] = v;
      }
    }
    return out;
  }

  /** How cloudy the sky is in each direction of a picture, from 0 to 1, in steps of `step` points. */
  function clouds({ w, h, ahead, right, up, focal }, step) {
    const [cols, rows] = [Math.ceil(w / step) + 2, Math.ceil(h / step) + 2];
    const out = new Float32Array(cols * rows);
    const spot = (i, j) => {
      let n = Math.imul(i, 374761393) + Math.imul(j, 668265263);
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };
    const soft = (x, y) => {
      const [i, j] = [Math.floor(x), Math.floor(y)];
      const [u, v] = [(x - i) ** 2 * (3 - 2 * (x - i)), (y - j) ** 2 * (3 - 2 * (y - j))];
      const [a, b] = [spot(i, j) + (spot(i + 1, j) - spot(i, j)) * u, spot(i, j + 1) + (spot(i + 1, j + 1) - spot(i, j + 1)) * u];
      return a + (b - a) * v;
    };
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const [a, b] = [(i * step - w / 2) / focal, (h / 2 - j * step) / focal];
      const d = [0, 1, 2].map((k) => ahead[k] + right[k] * a + up[k] * b);
      const l = Math.hypot(...d);
      if (d[1] / l < 0.015) continue;
      const far = d[1] / l + 0.16;
      const [x, z] = [(d[0] / l / far) * 1.5 + 40, (d[2] / l / far) * 1.5 + 40];
      const n = soft(x, z) * 0.52 + soft(x * 2.1, z * 2.1) * 0.27 + soft(x * 4.3, z * 4.3) * 0.14 + soft(x * 8.7, z * 8.7) * 0.07;
      const t = Math.max(0, Math.min(1, (n - 0.42) / 0.26));
      out[j * cols + i] = t * t * (3 - 2 * t);
    }
    return (x, y) => {
      const [i, j] = [(x / step) | 0, (y / step) | 0];
      const [u, v, at] = [x / step - i, y / step - j, j * cols + i];
      const [a, b] = [out[at] + (out[at + 1] - out[at]) * u, out[at + cols] + (out[at + cols + 1] - out[at + cols]) * u];
      return a + (b - a) * v;
    };
  }

  /** The sky behind everything, and softer edges. */
  function finish(picture, look, sea) {
    const { sky, cloud, haze, shade, sunlight, sun } = LOOKS[look];
    const cloudy = clouds(picture, Math.max(4, Math.round(picture.w / 160)));
    const { w, h, near, color, ahead, up, focal } = picture;
    for (let y = 0; y < h; y++) {
      const v = (h / 2 - y) / focal;
      const high = Math.max(0, (ahead[1] + up[1] * v) / Math.hypot(1, v));
      const t = Math.min(1, high / 0.62);
      const [a, b, s] = t < 0.35 ? [sky[2], sky[1], t / 0.35] : [sky[1], sky[0], (t - 0.35) / 0.65];
      let c = 0xff000000;
      for (let k = 0; k < 3; k++) c |= (a[k] + (b[k] - a[k]) * s) << (8 * k);
      // Below the horizon lies the land, or the sea, beyond what is drawn
      const down = ahead[1] + up[1] * v;
      if (down < 0) {
        const far = Math.max(0, 1 + down * 14);
        c = 0xff000000;
        for (let k = 0; k < 3; k++) {
          const land = GROUND[sea ? 2 : 0][k] * (shade[k] + sunlight[k] * sun[1]);
          c |= (land + (haze[k] - land) * (0.45 + 0.45 * far)) << (8 * k);
        }
      }
      c >>>= 0;
      const white = ((cloud[0][2] << 16) | (cloud[0][1] << 8) | cloud[0][0]) >>> 0;
      for (let at = y * w, x = 0; x < w; at++, x++) {
        if (near[at]) continue;
        color[at] = c;
        if (down < 0) continue;
        const t = cloudy(x, y) * cloud[1];
        if (t > 0.01) mix(color, at, white, t);
      }
    }
    const soft = new Uint32Array(color);
    for (let y = 1; y < h - 1; y++) for (let at = y * w + 1; at < (y + 1) * w - 1; at++) {
      const c = color[at];
      const [l, r, t, b] = [color[at - 1], color[at + 1], color[at - w], color[at + w]];
      if (c === l && c === r && c === t && c === b) continue;
      let v = 0xff000000;
      for (let s = 0; s < 24; s += 8) v |= ((((c >> s) & 255) * 4 + ((l >> s) & 255) + ((r >> s) & 255) + ((t >> s) & 255) + ((b >> s) & 255)) >> 3) << s;
      soft[at] = v;
    }
    picture.color = soft;
  }

  // ---- What film.js asks for ----

  /** The game's camera behind a car that stands still. */
  function cameraBehind(scene, spot, vehicle, aspect) {
    const [fx, fz] = [Math.sin(spot.heading), -Math.cos(spot.heading)];
    const { y, street } = scene.height(spot.x, spot.z);
    const [back, up, look, level] =
      vehicle.kind === 'bicycle' ? [3.85, 1.62, 10.5, 1.05] : vehicle.kind === 'motorcycle' ? [4.45, 1.72, 12.5, 1.05] : [6.15 + vehicle.back, 2.18 + vehicle.up, 13.5, 1.18];
    const eye = [spot.x - fx * back, 0, spot.z - fz * back];
    eye[1] = Math.max(y, scene.height(eye[0], eye[2]).y) + up;
    const target = [spot.x + fx * look, 0, spot.z + fz * look];
    target[1] = y * 0.55 + scene.height(target[0], target[2]).y * 0.45 + level;
    return { eye, target, fov: 60 + (aspect < 1 ? Math.min(16, (1 - aspect) * 24) : 0), y, street: street || scene.street(spot.x, spot.z) };
  }

  function render(squares, index, { spot, vehicle, paint, look, width, height, plan }) {
    const scene = new Scene(squares, spot.x + Math.sin(spot.heading) * 60, spot.z - Math.cos(spot.heading) * 60);
    const own = index.vehicles[vehicle] ?? index.vehicles.camry;
    const { eye, target, fov, y, street } = cameraBehind(scene, spot, own, width / height);
    const view = new Picture(width, height, eye, target, fov);
    const two = own.kind === 'bicycle' || own.kind === 'motorcycle';
    const car = standing((two ? riderFaces : carFaces)(own, rgb(paint ?? own.paint)), spot.x, y + 0.06, spot.z, spot.heading);
    const ink = draw(view, scene, look, { reach: 230, car });
    const line = drawing(view, ink, look, false);
    const sea = squares.some((q) => q.kinds && q.kinds.d.reduce((n, k) => n + (k === 2 ? 1 : 0), 0) > q.kinds.n / 12);
    finish(view, look, sea);
    thinLines(view, Math.max(1, height / 720));
    const answer = { street, y, eye, target, fov, line, color: view.color, plan: null };
    if (plan) {
      // From so high up that nothing leans
      const high = 3000;
      const over = new Picture(plan.size, plan.size, [spot.x, y + high, spot.z], [spot.x, y, spot.z], (Math.atan(plan.meters / 2 / high) * 360) / Math.PI, [0, 0, -1]);
      const about = new Scene(squares, spot.x, spot.z);
      answer.plan = drawing(over, draw(over, about, look, { reach: plan.meters * 0.71, car: null, plan: street || '-' }), look, true);
    }
    return answer;
  }

  /** The files that hold everything in sight: whole streets around the player, and front doors in front of them. */
  function squaresFor(index, { x, z, heading }) {
    const [s, c] = [Math.sin(heading), -Math.cos(heading)];
    return [...around(index, 'far', index.far, x + s * 60, z + c * 60, 190), ...around(index, 'near', index.near, x + s * 30, z + c * 30, 45)];
  }

  async function prepare(base, job) {
    const index = await (await fetch(`${base}index.json`)).json();
    const names = squaresFor(index, job.spot);
    if (!names.length) throw new Error('Nothing on the map here');
    return render(await Promise.all(names.map((n) => unpack(`${base}${n}.bin`))), index, job);
  }

  if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
    self.onmessage = ({ data }) => {
      prepare(new URL('./places/', self.location.href).href, data).then(
        (a) => self.postMessage(a, [a.line.buffer, a.color.buffer, ...(a.plan ? [a.plan.buffer] : [])]),
        (error) => self.postMessage({ failed: String(error) })
      );
    };
  } else globalThis.reverePlace = { squaresFor, parse, render };
})();
