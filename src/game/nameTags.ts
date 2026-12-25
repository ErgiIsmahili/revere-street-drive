import '../styles/others.css';
import * as THREE from 'three';
import type { PlayerId } from '../net/protocol';
import { h } from './dom';
import { type TagBox, stackTags, tagLook } from './tagLayout';

/** How long a few words stay up (s), and how long before that they start to fade. */
const SAY = 4;
const SAY_END = 0.3;

interface Tag {
  el: HTMLElement;
  name: HTMLElement;
  say: HTMLElement | null;
  sayLeft: number;
  text: string;
  color: string;
  box: TagBox;
  /** Set by place(), and used up by the next update(). */
  at: THREE.Vector3;
  placed: boolean;
  hidden: boolean;
  quiet: boolean;
  shown: number;
  /** What the page has now, so that it is only told about changes. */
  up: number;
  move: string;
  look: string;
}

/**
 * Names over friends' cars and heads, and the few words they say. Drawn by the page rather than in the
 * picture, so they stay sharp on phones, where the picture has fewer pixels than the screen.
 */
export class NameTags {
  private readonly layer = h('div', { class: 'tags', aria: { hidden: 'true' } });
  private readonly tags = new Map<PlayerId, Tag>();
  private readonly boxes: TagBox[] = [];
  private readonly spot = new THREE.Vector3();
  private readonly screen = new THREE.Vector2();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly renderer: THREE.WebGLRenderer
  ) {
    document.getElementById('app')!.append(this.layer);
  }

  /**
   * Hangs somebody's tag over a point. Call it on every frame it should be there. `hidden`: a house is in
   * between. `quiet`: only what they say is shown, since the player knows who they are with.
   */
  public place(id: PlayerId, name: string, color: string, x: number, y: number, z: number, hidden: boolean, quiet: boolean, shown: number): void {
    let tag = this.tags.get(id);
    if (!tag) {
      const label = h('span', { class: 'tag-name' });
      const el = h('div', { class: 'tag' }, label, h('i', { class: 'tag-arrow' }));
      this.layer.append(el);
      const box: TagBox = { x: 0, y: 0, width: 0, height: 0, distance: 0, up: 0 };
      tag = { el, name: label, say: null, sayLeft: 0, text: '', color: '', box, at: new THREE.Vector3(), placed: false, hidden, quiet: false, shown, up: 0, move: '', look: '' };
      this.tags.set(id, tag);
    }
    if (tag.quiet !== quiet) {
      tag.quiet = quiet;
      tag.el.classList.toggle('quiet', quiet);
      this.measure(tag);
    }
    if (tag.color !== color) tag.el.style.setProperty('--who', (tag.color = color));
    if (tag.text !== name) {
      tag.name.textContent = tag.text = name;
      this.measure(tag);
    }
    tag.at.set(x, y, z);
    tag.hidden = hidden;
    tag.shown = shown;
    tag.placed = true;
  }

  /** Shows a few words over somebody for a moment. */
  public say(id: PlayerId, text: string): void {
    const tag = this.tags.get(id);
    if (!tag) return;
    tag.say?.remove();
    tag.say = h('span', { class: 'tag-say' }, text);
    tag.sayLeft = SAY;
    tag.el.prepend(tag.say);
    this.measure(tag);
  }

  private measure(tag: Tag): void {
    tag.el.classList.remove('far');
    tag.look = '';
    tag.box.width = tag.el.offsetWidth;
    tag.box.height = tag.el.offsetHeight;
  }

  /** Call once a frame, after the camera has moved and every place(). Tags that were not placed go away. */
  public update(dt: number): void {
    if (this.tags.size === 0) return;
    const { camera, screen, boxes, spot } = this;
    this.renderer.getSize(screen);
    boxes.length = 0;
    for (const [id, tag] of this.tags) {
      if (!tag.placed) {
        tag.el.remove();
        this.tags.delete(id);
        continue;
      }
      tag.placed = false;
      if (tag.say) this.sayOn(tag, dt);
      const distance = tag.at.distanceTo(camera.position);
      spot.copy(tag.at).applyMatrix4(camera.matrixWorldInverse);
      const behind = spot.z > -0.5;
      spot.applyMatrix4(camera.projectionMatrix);
      if (behind || Math.abs(spot.x) > 1.15 || Math.abs(spot.y) > 1.3 || (tag.quiet && !tag.say)) {
        this.show(tag, 0, false);
        continue;
      }
      // What somebody says can be read from anywhere they are in sight of
      const look = tagLook(tag.say ? distance * 0.4 : distance, tag.hidden && !tag.say);
      tag.box.x = (spot.x * 0.5 + 0.5) * screen.x;
      tag.box.y = (0.5 - spot.y * 0.5) * screen.y;
      tag.box.distance = distance;
      const far = look.name === 0;
      this.show(tag, (far ? look.arrow : look.name) * tag.shown, far && !tag.say);
      if (!far) boxes.push(tag.box);
      else tag.box.up = 0;
    }
    stackTags(boxes);
    for (const tag of this.tags.values()) {
      if (tag.look.startsWith('0 ')) continue;
      tag.up += (tag.box.up - tag.up) * Math.min(1, dt * 14);
      const move = `translate3d(${tag.box.x.toFixed(1)}px, ${(tag.box.y - tag.up).toFixed(1)}px, 0) translate(-50%, -100%)`;
      if (move !== tag.move) tag.el.style.transform = tag.move = move;
    }
  }

  private sayOn(tag: Tag, dt: number): void {
    const before = tag.sayLeft;
    tag.sayLeft -= dt;
    if (before > SAY_END && tag.sayLeft <= SAY_END) tag.say!.classList.add('ending');
    if (tag.sayLeft > 0) return;
    tag.say!.remove();
    tag.say = null;
    this.measure(tag);
  }

  private show(tag: Tag, opacity: number, far: boolean): void {
    const look = `${opacity.toFixed(2).replace(/\.?0+$/, '')} ${far}`;
    if (look === tag.look) return;
    tag.look = look;
    tag.el.style.opacity = look.split(' ')[0];
    tag.el.classList.toggle('far', far);
  }
}
