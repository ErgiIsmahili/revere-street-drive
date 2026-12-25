/** Where name tags go on screen and what is left of them far away. Plain math, checked by scripts/verify-friends.mjs. */

/** Names are readable up to here, then only a small arrow is left, and further away nothing (m). */
export const NAME_REACH = 330;
export const ARROW_REACH = 900;
/** Closer than this a tag shows even with a house in between, so that friends find each other at the door (m). */
export const ALWAYS = 45;
/** Pixels between two tags. */
const GAP = 3;

export interface TagLook {
  /** Opacity of the name, 0 to 1. */
  name: number;
  /** Opacity of the arrow that is left when the name is gone. */
  arrow: number;
}

const ramp = (from: number, to: number, at: number): number => Math.max(0, Math.min(1, (at - from) / (to - from)));

/** What to show of a tag that far away (m). `hidden`: there is a house in between. */
export function tagLook(distance: number, hidden: boolean): TagLook {
  const name = (1 - ramp(NAME_REACH - 40, NAME_REACH, distance)) * (hidden && distance > ALWAYS ? 0 : 1);
  const arrow = (1 - ramp(ARROW_REACH - 200, ARROW_REACH, distance)) * (hidden ? 0.5 : 0.85);
  return { name, arrow: name > 0 ? 0 : arrow };
}

export interface TagBox {
  /** The point it hangs above, in pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  distance: number;
  /** Set by stackTags(): how far up it has to move to clear the others. */
  up: number;
}

/** Moves tags that would cover each other up, nearest at the bottom, where the eye expects it. */
export function stackTags(tags: TagBox[]): void {
  tags.sort((a, b) => a.distance - b.distance);
  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i];
    tag.up = 0;
    // Moving clear of one may bring it into another, so look again until nothing changes
    for (let again = true, tries = 0; again && tries < tags.length; tries++) {
      again = false;
      for (let j = 0; j < i; j++) {
        const below = tags[j];
        if (Math.abs(tag.x - below.x) >= (tag.width + below.width) / 2 + GAP) continue;
        const [bottom, top] = [tag.y - tag.up, tag.y - tag.up - tag.height];
        const [itsBottom, itsTop] = [below.y - below.up, below.y - below.up - below.height];
        if (bottom <= itsTop - GAP || top >= itsBottom + GAP) continue;
        tag.up = tag.y - itsTop + GAP;
        again = true;
      }
    }
  }
}
