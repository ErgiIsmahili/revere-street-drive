import '../styles/gunPicture.css';
import { GUN_FITS } from '../data/gunFits';
import type { GunId } from '../data/guns';
import { h } from './dom';

/** This many centimeters take up all the room there is. Shorter ones look smaller, though not as small as they are. */
const LONGEST = 105;

/** Small pictures of the guns, from the right side. scripts/models/gun_pictures.py takes them of the models. */
export const gunPictureUrl = (id: GunId): string => `./models/guns/thumbs/${id}.webp`;

/** One to put on a page. `plain` is only its shape, in the color of the text around it. */
export function pictureOf(id: GunId, plain = false): HTMLElement {
  const { box, picture } = GUN_FITS[id];
  const el = h('span', { class: `gun-picture${plain ? ' plain' : ''}`, data: { gun: id } });
  el.style.setProperty('--long', Math.min(1, 0.5 + (0.5 * (box[1] - box[0])) / LONGEST).toFixed(3));
  el.style.setProperty('--shape', `${picture[0]} / ${picture[1]}`);
  if (plain) {
    const shape = h('i');
    // A style sheet would look for it next to itself
    shape.style.setProperty('--gun', `url("${new URL(gunPictureUrl(id), document.baseURI).href}")`);
    el.append(shape);
  } else el.append(h('img', { src: gunPictureUrl(id), alt: '', width: picture[0], height: picture[1], decoding: 'async', draggable: false }));
  return el;
}
