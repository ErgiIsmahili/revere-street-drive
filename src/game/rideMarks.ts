import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { getRoadLaneSpec, REVERE_CITY } from '../data/revereCity';
import { lanePast, type Curb } from './curbs';
import { guideLane, wayAlong } from './trafficStreets';

/** A lantern, for the man who made the first midnight ride. On a 24 x 24 grid. */
export const LANTERN = 'M10.2 5.400V4.200a1.800 1.800 0 0 1 3.600 0v1.200M6.600 9.200l3-3.800h4.800l3 3.800zM8 9.200l.6 9.200h6.800l.6-9.200M6.400 21.400h11.200l-.9-3H7.300zM12 11.400v3.800';

const AMBER = '#ffb347';
/** The box on the road is as long as a car needs, and as wide as a lane (m). */
const BOX = { long: 8.4, wide: 2.7 };
/** From this far away on (m) the pin grows, so that it stays easy to see. */
const PIN_SIZE = 0.062;

function picture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A map pin with a lantern in it. */
const pinPicture = () =>
  picture(128, 160, (c) => {
    c.beginPath();
    c.arc(64, 60, 52, Math.PI * 0.8, Math.PI * 2.2);
    c.lineTo(64, 152);
    c.closePath();
    c.fillStyle = '#121b28';
    c.fill();
    c.lineWidth = 8;
    c.lineJoin = 'round';
    c.strokeStyle = AMBER;
    c.stroke();
    c.translate(28, 23);
    c.scale(3, 3);
    c.lineWidth = 1.6;
    c.lineCap = 'round';
    c.strokeStyle = '#fff3dc';
    c.fillStyle = 'rgba(255, 179, 71, 0.55)';
    const lantern = new Path2D(LANTERN);
    c.fill(lantern);
    c.stroke(lantern);
  });

/** Four corners and a light fill, like the lines of a parking space. */
const boxPicture = () =>
  picture(64, 192, (c) => {
    c.fillStyle = 'rgba(255, 179, 71, 0.2)';
    c.fillRect(5, 5, 54, 182);
    c.strokeStyle = AMBER;
    c.lineWidth = 6;
    for (const [x, sx] of [[5, 1], [59, -1]]) {
      for (const [y, sy] of [[5, 1], [187, -1]]) {
        c.beginPath();
        c.moveTo(x, y + sy * 34);
        c.lineTo(x, y);
        c.lineTo(x + sx * 18, y);
        c.stroke();
      }
    }
  });

/** Shows where to pull over: a pin overhead and a box on the road. */
export class RideMark {
  private readonly pin: THREE.Sprite;
  private readonly box: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private top = 0;

  constructor(scene: THREE.Scene) {
    this.pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: pinPicture(), depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.pin.center.set(0.5, 0);
    this.pin.renderOrder = 30;
    this.box = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1, 2, 8),
      new THREE.MeshBasicMaterial({ map: boxPicture(), transparent: true, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    );
    this.box.renderOrder = 3;
    this.box.frustumCulled = false;
    this.hide();
    scene.add(this.pin, this.box);
  }

  public hide(): void {
    this.pin.visible = this.box.visible = false;
  }

  /** Marks a curb for cars that come along at `heading`. */
  public show(curb: Curb, heading: number): void {
    const road = REVERE_CITY.roads[curb.road];
    const lane = lanePast(curb, heading);
    const [fx, fz] = [Math.sin(lane), -Math.cos(lane)];
    // The lane is drawn where the GPS line runs. On one-way streets that is to the right of the middle, or on it
    const right = getRoadLaneSpec(road).oneWay && Math.cos(lane - curb.heading) < 0 ? -guideLane(road) : guideLane(road, wayAlong(road, curb.x, curb.z, fx, fz));
    const { position, uv } = this.box.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const side = right + (uv.getX(i) - 0.5) * BOX.wide;
      const along = (uv.getY(i) - 0.5) * BOX.long;
      const x = curb.x + fx * along - fz * side;
      const z = curb.z + fz * along + fx * side;
      position.setXYZ(i, x, getTerrainHeight(x, z) + 0.19, z);
    }
    position.needsUpdate = true;
    this.box.visible = this.pin.visible = true;
  }

  /** Moves the pin over somebody's head, or over the curb. */
  public over(x: number, y: number, z: number): void {
    this.pin.position.set(x, y, z);
    this.top = y;
  }

  public update(elapsed: number, camera: THREE.Camera): void {
    if (!this.pin.visible) return;
    const far = this.pin.position.distanceTo(camera.position);
    const size = Math.min(16, Math.max(0.75, far * PIN_SIZE));
    this.pin.scale.set(size * 0.8, size, 1);
    this.pin.position.y = this.top + Math.abs(Math.sin(elapsed * 2.4)) * size * 0.12;
    this.box.material.opacity = 0.75 + Math.sin(elapsed * 4) * 0.25;
  }
}
