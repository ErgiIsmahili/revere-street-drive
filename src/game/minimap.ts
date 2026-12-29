import { WATER } from '../data/water';
import { REVERE_CITY, REVERE_LANDMARKS } from '../data/revereCity';
import { REVERE_BASKETBALL_COURTS } from '../data/courts';
import type { MapDot } from './context';
import type { GpsOnMinimap } from './gps';

export class MinimapRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private mapCache: HTMLCanvasElement;
  private cacheScale = 0.22; // pixels per world meter in offscreen cache

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.mapCache = this.buildStaticMapCache();
  }

  private buildStaticMapCache(): HTMLCanvasElement {
    const { worldW, worldD } = REVERE_CITY.meta;
    this.cacheScale = Math.min(this.cacheScale, 768 / Math.max(worldW, worldD));
    const cw = Math.ceil(worldW * this.cacheScale);
    const ch = Math.ceil(worldD * this.cacheScale);
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d')!;

    const toX = (wx: number) => (wx + worldW / 2) * this.cacheScale;
    const toY = (wz: number) => (wz + worldD / 2) * this.cacheScale;

    // Land base
    ctx.fillStyle = '#151c24';
    ctx.fillRect(0, 0, cw, ch);

    // Real beach polygons
    ctx.fillStyle = 'rgba(210, 190, 145, 0.5)';
    for (const poly of REVERE_CITY.beaches) {
      if (poly.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(toX(poly[0][0]), toY(poly[0][1]));
      for (let i = 1; i < poly.length; i++) {
        ctx.lineTo(toX(poly[i][0]), toY(poly[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // Parks
    ctx.fillStyle = 'rgba(54, 114, 78, 0.55)';
    for (const poly of REVERE_CITY.parks) {
      if (poly.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(toX(poly[0][0]), toY(poly[0][1]));
      for (let i = 1; i < poly.length; i++) {
        ctx.lineTo(toX(poly[i][0]), toY(poly[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // The sea, the Pines River, creeks and ponds
    ctx.fillStyle = '#0f384d';
    for (const { shores } of WATER) {
      ctx.beginPath();
      for (const { points } of shores) {
        points.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(toX(x), toY(z)) : ctx.lineTo(toX(x), toY(z))));
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }

    // Roads sorted local -> major
    const sorted = [...REVERE_CITY.roads].sort((a, b) => b.t - a.t);
    for (const road of sorted) {
      if (road.p.length < 2) continue;
      ctx.strokeStyle =
        road.t === 0
          ? 'rgba(241, 200, 118, 0.85)'
          : road.t === 1
          ? 'rgba(198, 212, 224, 0.72)'
          : 'rgba(120, 140, 158, 0.36)';
      ctx.lineWidth = road.t === 0 ? 2.4 : road.t === 1 ? 1.7 : 0.9;
      ctx.beginPath();
      ctx.moveTo(toX(road.p[0][0]), toY(road.p[0][1]));
      for (let i = 1; i < road.p.length; i++) {
        ctx.lineTo(toX(road.p[i][0]), toY(road.p[i][1]));
      }
      ctx.stroke();
    }

    return c;
  }

  public render(
    focusX: number,
    focusZ: number,
    focusHeading: number,
    checkpoint: { x: number; z: number } | null,
    parkedCar?: { x: number; z: number } | null,
    gps?: GpsOnMinimap | null,
    dots?: Iterable<MapDot>
  ): void {
    const ctx = this.ctx;
    const size = this.canvas.width;
    const half = size / 2;
    const { worldW, worldD } = REVERE_CITY.meta;

    ctx.clearRect(0, 0, size, size);
    ctx.save();

    // Circular radar mask
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#0e1620';
    ctx.fillRect(0, 0, size, size);

    // Rotate map around player/car heading so "up" is always forward
    ctx.translate(half, half);
    ctx.rotate(-focusHeading);

    const zoom = 0.86;
    const px = (focusX + worldW / 2) * this.cacheScale;
    const py = (focusZ + worldD / 2) * this.cacheScale;

    ctx.scale(zoom, zoom);
    ctx.drawImage(this.mapCache, -px, -py);

    // The rest of the GPS route, from the car on
    if (gps) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let i = gps.next; i < gps.points.length; i++) {
        ctx.lineTo((gps.points[i][0] - focusX) * this.cacheScale, (gps.points[i][1] - focusZ) * this.cacheScale);
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(8, 20, 40, 0.9)';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = gps.color ?? '#2b87ff';
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    // Highlight all 12 real Revere basketball courts in bright basketball orange!
    for (const court of REVERE_BASKETBALL_COURTS) {
      const cx = (court.x - focusX) * this.cacheScale;
      const cz = (court.z - focusZ) * this.cacheScale;
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(cx, cz, 4.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff7ed';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Landmark pins
    for (const lm of REVERE_LANDMARKS) {
      const lx = (lm.x - focusX) * this.cacheScale;
      const lz = (lm.z - focusZ) * this.cacheScale;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.arc(lx, lz, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Show parked car marker in cyan when walking on foot!
    if (parkedCar) {
      const pcx = (parkedCar.x - focusX) * this.cacheScale;
      const pcz = (parkedCar.z - focusZ) * this.cacheScale;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(pcx, pcz, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Friends, people waiting for a ride, and whatever else is going on
    for (const dot of dots ?? []) {
      let dx = (dot.x - focusX) * this.cacheScale;
      let dz = (dot.z - focusZ) * this.cacheScale;
      const rim = (half - 8) / zoom;
      const d = Math.hypot(dx, dz);
      if (d > rim) {
        if (!dot.rim) continue;
        [dx, dz] = [(dx / d) * rim, (dz / d) * rim];
      }
      ctx.fillStyle = dot.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (dot.heading === undefined || d > rim) ctx.arc(dx, dz, 5, 0, Math.PI * 2);
      else {
        const [s, c] = [Math.sin(dot.heading), -Math.cos(dot.heading)];
        ctx.moveTo(dx + s * 8, dz + c * 8);
        ctx.lineTo(dx - s * 6 - c * 5.5, dz - c * 6 + s * 5.5);
        ctx.lineTo(dx - s * 3, dz - c * 3);
        ctx.lineTo(dx - s * 6 + c * 5.5, dz - c * 6 - s * 5.5);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
    }

    // Active checkpoint beacon
    if (checkpoint) {
      const cx = (checkpoint.x - focusX) * this.cacheScale;
      const cz = (checkpoint.z - focusZ) * this.cacheScale;
      ctx.fillStyle = '#f5b942';
      ctx.beginPath();
      ctx.arc(cx, cz, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Where the GPS is taking you; at the rim, in the right direction, while it is further than the map shows
    if (gps) {
      let gx = (gps.place.x - focusX) * this.cacheScale;
      let gz = (gps.place.z - focusZ) * this.cacheScale;
      const rim = (half - 9) / zoom;
      const d = Math.hypot(gx, gz);
      if (d > rim) [gx, gz] = [(gx / d) * rim, (gz / d) * rim];
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(gx, gz, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.restore();

    // Player chevron in center
    ctx.save();
    ctx.translate(half, half);
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Crisp circular border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, half - 1.5, 0, Math.PI * 2);
    ctx.stroke();
  }
}
