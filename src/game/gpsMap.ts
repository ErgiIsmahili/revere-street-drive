import { REVERE_CITY, REVERE_LANDMARKS, type LandmarkStop } from '../data/revereCity';
import { WATER } from '../data/water';
import type { MapDot } from './context';
import type { GpsPlace } from './gpsGuide';

/** Stops whose name is not simply what comes before the dot. */
const STOP_NAMES: Record<string, string> = { 'city-hall': 'City Hall', 'harmon-park-court': 'Harmon Park', 'oak-island': 'Oak Island Beach' };

/** "🏀 Hill Park Courts · Della Russo" is "Hill Park Courts" on the map and in directions. */
export function stopName(stop: { id: string; name: string }): string {
  return STOP_NAMES[stop.id] ?? stop.name.replace(/^[^\p{L}]+/u, '').split(' · ')[0];
}

/** Where the GPS goes for one of the stops. */
export function stopPlace(stop: LandmarkStop): GpsPlace {
  const { x, z } = stop.stand ?? stop;
  return { name: stopName(stop), x, z };
}

export interface MapView {
  /** Where the car is and the way it points. */
  x: number;
  z: number;
  heading: number;
  route: [number, number][] | null;
  place: GpsPlace | null;
  /** Friends, people waiting for a ride, and whatever else is going on. */
  dots: Iterable<MapDot>;
}

interface StreetLabel {
  name: string;
  x: number;
  z: number;
  angle: number;
  length: number;
  t: number;
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, sans-serif";
const MOST_ZOOM = 3.2; // pixels per meter
/** How close to a stop a tap has to be to mean it (pixels). */
const TAP_REACH = 22;

/** The whole city on one screen: drag to move, pinch or scroll to zoom, tap to pick a place. North is up. */
export class GpsMap {
  private readonly ctx: CanvasRenderingContext2D;
  private shapes: { water: Path2D; beach: Path2D; park: Path2D; roads: Path2D[] } | null = null;
  private labels: StreetLabel[] = [];
  private scale = 0.1;
  private cx = 0;
  private cz = 0;
  private width = 1;
  private height = 1;
  private drawing = 0;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private moved = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly view: () => MapView,
    private readonly onPick: (stop: GpsPlace | null, x: number, z: number) => void
  ) {
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('pointercancel', (e) => this.fingers.delete(e.pointerId));
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        this.zoomBy(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false }
    );
  }

  /** Shows the car with the streets around it, or the whole route if there is one. */
  public open(): void {
    this.measure();
    const { x, z, route } = this.view();
    if (route) this.fit(route);
    else {
      this.scale = Math.max(this.leastZoom(), Math.min(this.width, this.height) / 2400);
      this.cx = x;
      this.cz = z;
    }
    this.redraw();
  }

  /** Brings a whole route into view. */
  public fit(route: [number, number][]): void {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of route) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    // Clear of the search box at the top, the bar at the bottom and the buttons on the right
    const [top, right, bottom] = [58, 64, 92];
    this.scale = Math.max(this.leastZoom(), Math.min(1.2, (this.width - right - 70) / (x1 - x0 + 1), (this.height - top - bottom - 70) / (z1 - z0 + 1)));
    this.cx = (x0 + x1) / 2 + right / 2 / this.scale;
    this.cz = (z0 + z1) / 2 + (bottom - top) / 2 / this.scale - 12 / this.scale; // the pin stands above its spot
    this.redraw();
  }

  public center(): void {
    const { x, z } = this.view();
    this.cx = x;
    this.cz = z;
    this.scale = Math.max(this.scale, 0.35);
    this.redraw();
  }

  public zoomBy(factor: number, px = this.width / 2, py = this.height / 2): void {
    const x = this.cx + (px - this.width / 2) / this.scale;
    const z = this.cz + (py - this.height / 2) / this.scale;
    this.scale = Math.max(this.leastZoom(), Math.min(MOST_ZOOM, this.scale * factor));
    this.cx = x - (px - this.width / 2) / this.scale;
    this.cz = z - (py - this.height / 2) / this.scale;
    this.redraw();
  }

  public redraw(): void {
    this.drawing ||= requestAnimationFrame(() => {
      this.drawing = 0;
      this.draw();
    });
  }

  private leastZoom(): number {
    return Math.min(this.width / REVERE_CITY.meta.worldW, this.height / REVERE_CITY.meta.worldD) * 0.95;
  }

  private measure(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    const [w, h] = [Math.round(this.width * dpr), Math.round(this.height * dpr)];
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private onDown(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId);
    if (this.fingers.size === 0) this.moved = 0;
    else this.moved = Infinity; // two fingers never mean a tap
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  private onMove(e: PointerEvent): void {
    const was = this.fingers.get(e.pointerId);
    if (!was) return;
    const other = [...this.fingers.entries()].find(([id]) => id !== e.pointerId)?.[1];
    const [dx, dy] = [e.clientX - was.x, e.clientY - was.y];
    if (other) {
      const r = this.canvas.getBoundingClientRect();
      const before = Math.hypot(was.x - other.x, was.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      this.cx -= dx / 2 / this.scale;
      this.cz -= dy / 2 / this.scale;
      if (before > 10) this.zoomBy(after / before, (e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top);
    } else {
      this.moved += Math.hypot(dx, dy);
      // A finger is never quite still, so the map stays put until it is clearly being dragged
      if (this.moved > 7) {
        this.cx -= dx / this.scale;
        this.cz -= dy / this.scale;
      }
    }
    const { worldW, worldD } = REVERE_CITY.meta;
    this.cx = Math.max(-worldW / 2, Math.min(worldW / 2, this.cx));
    this.cz = Math.max(-worldD / 2, Math.min(worldD / 2, this.cz));
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.redraw();
  }

  private onUp(e: PointerEvent): void {
    if (!this.fingers.delete(e.pointerId) || this.fingers.size > 0 || this.moved > 7) return;
    const r = this.canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    let near = TAP_REACH;
    let stop: GpsPlace | null = null;
    for (const lm of REVERE_LANDMARKS) {
      const d = Math.hypot((lm.x - this.cx) * this.scale + this.width / 2 - px, (lm.z - this.cz) * this.scale + this.height / 2 - py);
      if (d < near) {
        near = d;
        stop = stopPlace(lm);
      }
    }
    this.onPick(stop, this.cx + (px - this.width / 2) / this.scale, this.cz + (py - this.height / 2) / this.scale);
  }

  /** Shapes in meters, drawn at any zoom without working them out again. */
  private build(): NonNullable<GpsMap['shapes']> {
    const area = (rings: [number, number][][]) => {
      const p = new Path2D();
      for (const ring of rings) {
        ring.forEach(([x, z], i) => (i === 0 ? p.moveTo(x, z) : p.lineTo(x, z)));
        p.closePath();
      }
      return p;
    };
    const roads = [new Path2D(), new Path2D(), new Path2D()];
    const longest = new Map<string, StreetLabel>();
    for (const r of REVERE_CITY.roads) {
      r.p.forEach(([x, z], i) => (i === 0 ? roads[r.t].moveTo(x, z) : roads[r.t].lineTo(x, z)));
      if (!r.n) continue;
      let length = 0;
      for (let i = 1; i < r.p.length; i++) length += Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]);
      if (length <= (longest.get(r.n)?.length ?? 0)) continue;
      let m = length / 2;
      let i = 1;
      let l = 0;
      for (; i < r.p.length - 1; i++) {
        l = Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]);
        if (m <= l) break;
        m -= l;
      }
      const [a, b] = [r.p[i - 1], r.p[i]];
      l = Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]));
      let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      longest.set(r.n, { name: r.n, x: a[0] + ((b[0] - a[0]) * m) / l, z: a[1] + ((b[1] - a[1]) * m) / l, angle, length, t: r.t });
    }
    this.labels = [...longest.values()].sort((a, b) => a.t - b.t || b.length - a.length);
    return {
      water: area(WATER.flatMap(({ shores }) => shores.map(({ points }) => points as unknown as [number, number][]))),
      beach: area(REVERE_CITY.beaches),
      park: area(REVERE_CITY.parks),
      roads,
    };
  }

  private draw(): void {
    this.measure();
    const shapes = (this.shapes ??= this.build());
    const { ctx, scale: k, width: w, height: h } = this;
    const dpr = this.canvas.width / w;
    const { x, z, heading, route, place } = this.view();
    const inMeters = () => ctx.setTransform(k * dpr, 0, 0, k * dpr, (w / 2 - this.cx * k) * dpr, (h / 2 - this.cz * k) * dpr);
    const inPixels = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const at = (wx: number, wz: number): [number, number] => [(wx - this.cx) * k + w / 2, (wz - this.cz) * k + h / 2];

    inPixels();
    ctx.fillStyle = '#18202a';
    ctx.fillRect(0, 0, w, h);
    inMeters();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(210, 190, 145, 0.45)';
    ctx.fill(shapes.beach);
    ctx.fillStyle = 'rgba(54, 114, 78, 0.5)';
    ctx.fill(shapes.park);
    ctx.fillStyle = '#0f384d';
    ctx.fill(shapes.water, 'evenodd');
    // Never thinner than a hairline, nor wider than the street
    const roadStyle: [string, number, number][] = [
      ['#e3bd6e', 2.6, 11],
      ['#a9b9c8', 1.7, 9],
      ['#5d6f80', 0.8, 7],
    ];
    for (let t = 2; t >= 0; t--) {
      const [color, least, meters] = roadStyle[t];
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(least / k, meters);
      ctx.stroke(shapes.roads[t]);
    }
    if (route && route.length > 1) {
      ctx.beginPath();
      route.forEach(([rx, rz], i) => (i === 0 ? ctx.moveTo(rx, rz) : ctx.lineTo(rx, rz)));
      ctx.strokeStyle = 'rgba(8, 20, 40, 0.85)';
      ctx.lineWidth = 9 / k;
      ctx.stroke();
      ctx.strokeStyle = '#2b87ff';
      ctx.lineWidth = 5.5 / k;
      ctx.stroke();
    }

    inPixels();
    const taken: [number, number, number, number][] = [];
    const free = (x0: number, y0: number, x1: number, y1: number) => {
      if (x1 < 0 || y1 < 0 || x0 > w || y0 > h || taken.some((b) => x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1])) return false;
      taken.push([x0, y0, x1, y1]);
      return true;
    };
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(13, 19, 26, 0.9)';

    // Stops first, then as many street names as fit
    ctx.textAlign = 'left';
    ctx.font = `600 11.5px ${FONT}`;
    const dots = REVERE_LANDMARKS.map((lm) => at(lm.x, lm.z));
    REVERE_LANDMARKS.forEach((lm, i) => {
      const [px, py] = dots[i];
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#e89b3c';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(13, 19, 26, 0.9)';
      const name = stopName(lm);
      const tw = ctx.measureText(name).width;
      // To the right of its dot, or to the left if another stop is in the way there
      for (const x0 of [px + 9, px - 9 - tw]) {
        const covers = dots.some(([dx, dy], j) => j !== i && dx > x0 - 5 && dx < x0 + tw + 5 && Math.abs(dy - py) < 11);
        if (covers || x0 < 2 || x0 + tw > w - 2 || !free(x0 - 3, py - 8, x0 + tw + 3, py + 8)) continue;
        ctx.strokeText(name, x0, py);
        ctx.fillStyle = '#ffe9cb';
        ctx.fillText(name, x0, py);
        break;
      }
    });
    for (const [dx, dy] of dots) taken.push([dx - 6, dy - 6, dx + 6, dy + 6]);
    for (const dot of this.view().dots) {
      const [px, py] = at(dot.x, dot.z);
      if (px < -20 || py < -20 || px > w + 20 || py > h + 20) continue;
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fillStyle = dot.color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      taken.push([px - 9, py - 9, px + 9, py + 9]);
      if (!dot.label) continue;
      const tw = ctx.measureText(dot.label).width;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(13, 19, 26, 0.9)';
      ctx.strokeText(dot.label, px + 12, py);
      ctx.fillStyle = '#fff';
      ctx.fillText(dot.label, px + 12, py);
      taken.push([px + 9, py - 8, px + 15 + tw, py + 8]);
    }
    ctx.textAlign = 'center';
    ctx.font = `500 10.5px ${FONT}`;
    for (const s of this.labels) {
      if (s.t === 2 && k < 0.42) break;
      const [px, py] = at(s.x, s.z);
      if (px < -80 || py < -80 || px > w + 80 || py > h + 80) continue;
      const tw = ctx.measureText(s.name).width;
      if (s.length * k < tw * 0.7) continue;
      const bw = Math.abs(Math.cos(s.angle)) * tw * 0.5 + 7;
      const bh = Math.abs(Math.sin(s.angle)) * tw * 0.5 + 7;
      if (!free(px - bw, py - bh, px + bw, py + bh)) continue;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(s.angle);
      ctx.strokeText(s.name, 0, 0);
      ctx.fillStyle = s.t === 2 ? '#aebccb' : '#e6edf4';
      ctx.fillText(s.name, 0, 0);
      ctx.restore();
    }

    if (place) {
      const [px, py] = at(place.x, place.z);
      ctx.beginPath();
      ctx.arc(px, py - 17, 9, Math.PI * 0.82, Math.PI * 2.18);
      ctx.lineTo(px, py);
      ctx.closePath();
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py - 17, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
    }

    ctx.save();
    ctx.translate(...at(x, z));
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(43, 135, 255, 0.28)';
    ctx.fill();
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7.5, 8);
    ctx.lineTo(0, 4.5);
    ctx.lineTo(-7.5, 8);
    ctx.closePath();
    ctx.fillStyle = '#2b87ff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.restore();
  }
}
