import * as THREE from 'three';
import { type Moment } from '../data/streetLife';
import { dressCrew, holds, wornIn } from './crowdDress';
import { CrowdDraw, Detail } from './crowdDraw';
import { Paths } from './crowdPaths';
import { type CloseUp, type Crowd, PIECE, readCloseUp, readCrowd } from './crowdFile';
import { HEAD, LEFT_HAND, ROW, bend, bendBody, dogPose, mix, newPose, sample } from './crowdPose';
import { keepAsking } from './downloads';
import { type PersonId, loadPerson } from './people';
import { isLightMode, isPhoneMode } from './phoneMode';
import { onSeason, season } from './season';
import { angleTo, ramp } from './smooth';
import { gameStarted } from './startup';
import { type Ground, type Player, StreetPeople, type Traffic, Walker } from './streetPeople';

/** Everything the people on the street go by. main.ts hands it over once the game is put together. */
export interface Surroundings {
  /** Where the player is and how fast they go. */
  player(): Player;
  /** The clock in Revere, 0 to 24, and whether it rains. */
  hour(): number;
  rain(): boolean;
  /** From 0 by day to 1 at night. */
  dark(): number;
  traffic(): Traffic;
}

/** How many are drawn with their real faces, and up to which distance from the camera (m), by how far the graphics settings let one see. */
const closeUps = (scale: number): { most: number; reach: number } => (scale < 0.7 ? { most: 0, reach: 0 } : scale < 1 ? { most: 6, reach: 24 } : scale < 1.2 ? { most: 9, reach: 30 } : { most: 14, reach: 36 });
/** From here on they have few triangles, and no shadow but a dark spot (m, at the usual view distance). */
const FAR = 38;
/** The most who are drawn at a time. */
const MOST_SHOWN = 110;
/** How many garbage trucks have somebody on the back at a time. */
const CREW = 3;
/** Seconds that a change of what the arms do takes. */
const CHANGE = 0.35;
/** The hands of the dog's leash, see crowd.mjs: where its last joint was drawn. */
const LEASH = { joint: 21, x: 0, y: 0.6, z: 0.3 };

/** Where somebody is, and for the checks what they are up to: walk, cross, bus, bench... */
export interface Passerby {
  renderX: number;
  renderZ: number;
  heading: number;
  doing: string;
}

/** What only the drawing knows of somebody. */
interface Figure {
  /** Their row in the picture that crowdDraw.ts keeps, or -1 while nobody can see them. */
  row: number;
  /** Rounds of their walk so far, and of what they do standing still. */
  step: number;
  arms: number;
  doing: Walker['arms'];
  before: Walker['arms'];
  changed: number;
  gone: number;
  /** Where the bones in the picture are right now. */
  x: number;
  y: number;
  z: number;
  waited: number;
  glance: number;
  close: boolean;
}

/**
 * The people on the street: what they do is worked out in streetPeople.ts, how they hold themselves here, and
 * crowdDraw.ts draws them. The files with their bodies are loaded once the game runs, and until then nobody is out.
 */
export class NpcSystem {
  public readonly group = new THREE.Group();
  /** People walk around this spot, because somebody has the camera on them there. */
  public keepClear: { x: number; z: number; radius: number } | null = null;
  /** Everyone on foot, for the autopilot to look out for. The same list from the start, and nobody in it until they are there. */
  public readonly people: readonly Passerby[];
  private readonly places: Passerby[];
  /** Who works on the back of garbage trucks. trashPickups.ts moves them, and here they are only drawn. */
  public readonly crew: readonly Walker[];
  private everybody: readonly Walker[] = [];

  private crowd: Crowd | null = null;
  private street: StreetPeople | null = null;
  private draw: CrowdDraw | null = null;
  private closeFile: CloseUp[] | 'asked' | null = null;
  private readonly asked = new Set<number>();
  private figures: Figure[] = [];
  private around: Surroundings | null = null;
  private start: { x: number; z: number } | null = null;
  private scale = 1;
  private frame = 0;
  private readonly now: Moment = { hour: 12, season: season(), rain: false };
  private readonly pose = newPose();
  private readonly other = newPose();
  private readonly ball = new THREE.Sphere();
  private readonly inView: { w: Walker; d: number }[] = [];
  private readonly rows: number[] = [];

  constructor(
    scene: THREE.Scene,
    private readonly count: number,
    private readonly ground: Ground
  ) {
    this.people = this.places = Array.from({ length: count }, () => ({ renderX: 1e6, renderZ: 1e6, heading: 0, doing: '' }));
    this.crew = Array.from({ length: CREW }, (_, i) => new Walker(count + i));
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);
    onSeason((now) => {
      this.draw?.setWorn(wornIn(now));
      this.asked.clear();
      this.street?.forget();
      this.dressCrew();
    });
    void this.load();
  }

  private async load(): Promise<void> {
    await gameStarted;
    try {
      this.crowd = readCrowd(await fetchFile('crowd'));
    } catch {
      return; // the streets stay empty
    }
    const paths = await Paths.lay(() => new Promise((go) => setTimeout(go, 0)));
    this.street = new StreetPeople(paths, this.ground, this.crowd.looks, this.count);
    this.everybody = [...this.street.walkers, ...this.crew];
    this.dressCrew();
    this.figures = this.everybody.map(({ seed }) => ({ row: -1, step: seed, arms: seed, doing: null, before: null, changed: 1, gone: 0, x: 0, y: 0, z: 0, waited: 1, glance: 0, close: false }));
    const shown = Math.min(MOST_SHOWN, this.count + CREW);
    for (let row = shown - 1; row >= 0; row--) this.rows.push(row);
    this.draw = new CrowdDraw(this.group, this.crowd.looks, shown, wornIn(season()));
  }

  private dressCrew(): void {
    if (!this.crowd) return;
    for (const [i, who] of this.crew.entries()) {
      who.person = dressCrew(this.crowd.looks, i, season());
      who.fresh = true;
    }
  }

  public meet(around: Surroundings): void {
    this.around = around;
  }

  public setViewDistanceScale(scale: number): void {
    this.scale = Math.max(0.5, Math.min(1.4, scale));
  }

  /** The player is somewhere else now, and so everybody is new. */
  public initAround(x: number, z: number): void {
    this.start = { x, z };
  }

  public reactToHorn(x: number, z: number): void {
    this.street?.hearHorn(x, z);
  }

  public update(dt: number, view: THREE.Frustum, eye: THREE.Vector3): void {
    const { street, draw, around, now } = this;
    if (!street || !draw || !around) return;
    now.hour = around.hour();
    now.season = season();
    now.rain = around.rain();
    if (this.start) street.settle(this.start.x, this.start.z, now);
    this.start = null;
    street.update(dt, around.player(), now, around.traffic(), this.keepClear);
    draw.setGlow(0.12 + 0.7 * around.dark());
    this.frame++;

    const { inView } = this;
    inView.length = 0;
    const reach = 125 * this.scale;
    for (const w of this.everybody) {
      if (w.row < this.count) {
        const place = this.places[w.row];
        place.renderX = w.renderX;
        place.renderZ = w.renderZ;
        place.heading = w.heading;
        place.doing = w.thing ?? w.stay?.what ?? w.act;
      }
      w.seen = false;
      if (!w.active) continue;
      const d = Math.hypot(w.renderX - eye.x, w.renderY + 1 - eye.y, w.renderZ - eye.z);
      if (d > reach) continue;
      // Generous, for their shadows and for quick turns of the camera
      this.ball.center.set(w.renderX, w.renderY + 0.9, w.renderZ);
      this.ball.radius = 4 + d * 0.05;
      if (!view.intersectsSphere(this.ball)) continue;
      w.seen = true;
      inView.push({ w, d });
    }
    inView.sort((a, b) => a.d - b.d);
    for (let i = MOST_SHOWN; i < inView.length; i++) inView[i].w.seen = false;
    inView.length = Math.min(inView.length, MOST_SHOWN);
    for (const { seen, row } of this.everybody) {
      const f = this.figures[row];
      if (seen || f.row < 0) continue;
      this.rows.push(f.row);
      f.row = -1;
    }
    const { most, reach: near } = closeUps(this.scale);
    let faces = isPhoneMode() ? 0 : most;
    draw.begin();
    for (const { w, d } of inView) {
      const figure = this.figures[w.row];
      if (w.fresh || figure.row < 0) {
        if (figure.row < 0) figure.row = this.rows.pop()!;
        draw.dress(figure.row, w.person!);
        w.fresh = false;
        figure.waited = 1;
      }
      this.hold(w, figure, d, dt, eye);
      const { look, tall } = w.person!;
      // A little further out once they are close, so that nobody changes back and forth
      const close = faces > 0 && !w.thing && d < near * (figure.close ? 1.1 : 1) && this.comeClose(look);
      if (close) faces--;
      figure.close = close;
      draw.show(figure.row, look, close ? Detail.Close : d < FAR * this.scale ? Detail.Near : Detail.Far);
      if (d < 70) draw.blob(w.renderX, w.renderY, w.renderZ, w.thing ? 0.9 : 0.45 + tall * 0.3);
    }
    draw.end();
  }

  /** Has the real model of somebody ready, or asks for it. */
  private comeClose(look: number): boolean {
    const { draw, closeFile, asked, crowd } = this;
    if (draw!.hasClose(look)) return true;
    if (closeFile === null) {
      this.closeFile = 'asked';
      fetchFile('crowd_close').then(
        (file) => (this.closeFile = readCloseUp(file)),
        () => {} // they stay as they are from afar
      );
    } else if (closeFile !== 'asked' && !asked.has(look)) {
      asked.add(look);
      const { clothes, parts } = closeFile[look];
      void loadPerson(crowd!.looks[look].id as PersonId).then((model) => model && draw!.addClose(look, model, clothes, parts));
    }
    return false;
  }

  // ---------------------------------------------------------------- how they hold themselves

  /** Bends the bones of somebody in view. Further away that happens less often, and in between they only move along. */
  private hold(w: Walker, f: Figure, d: number, dt: number, eye: THREE.Vector3): void {
    const { draw, frame, pose, crowd } = this;
    f.waited += dt;
    const every = d < 22 ? 1 : d < 50 ? 2 : 4;
    const at = draw!.rowOf(f.row);
    const { numbers } = draw!;
    if (f.waited < 0.9 && (frame + w.row) % every !== 0) {
      const x = w.renderX - f.x;
      const y = w.renderY - f.y;
      const z = w.renderZ - f.z;
      if (x === 0 && y === 0 && z === 0) return;
      for (let k = at + 3; k < at + 22 * ROW; k += 12) {
        numbers[k] += x;
        numbers[k + 4] += y;
        numbers[k + 8] += z;
      }
      f.x = w.renderX;
      f.y = w.renderY;
      f.z = w.renderZ;
      return;
    }
    const passed = Math.min(0.5, f.waited);
    f.waited = 0;
    f.x = w.renderX;
    f.y = w.renderY;
    f.z = w.renderZ;
    const person = w.person!;
    const look = crowd!.looks[person.look];
    const scale = person.tall / look.top;
    const stand = { x: w.renderX, y: w.renderY, z: w.renderZ, heading: w.heading, scale, head: person.head };
    const come = w.gone - f.gone;
    f.gone = w.gone;
    if (w.thing) {
      if (w.thing === 'dog') {
        f.step += Math.max(0, come) / (0.72 * scale);
        f.arms += passed;
        dogPose(f.step, ramp(w.pace, 0.05, 0.5), f.arms + w.seed * 40, pose);
      } else {
        // Rolls as it is
        pose.turns.fill(0);
        for (let k = 3; k < pose.turns.length; k += 4) pose.turns[k] = 1;
        pose.hips.set([0, 1, 0]);
      }
      bendBody(look.bones, pose, stand, numbers, at);
      if (w.thing === 'dog') this.leash(w, at, scale);
      return;
    }
    this.stance(w, f, passed, come, scale * look.bones.at[1]);
    if (person.stoop > 0) {
      bend(pose, 1, person.stoop, 0, 0);
      bend(pose, 2, person.stoop, 0, 0);
      bend(pose, HEAD, -person.stoop * 1.2, 0, 0);
    }
    this.glance(w, f, d, passed, eye);
    bendBody(look.bones, pose, stand, numbers, at);
  }

  /** The pose for how fast somebody goes and what they do with their arms, into `pose`. */
  private stance(w: Walker, f: Figure, passed: number, come: number, leg: number): void {
    const { pose, other } = this;
    const { clips } = this.crowd!;
    f.arms += passed;
    if (w.sits) sample(clips[holds(w.person!, PIECE.phone) ? 'sitPhone' : 'sit'], f.arms / 7 + w.seed * 5, pose);
    else {
      const jogs = w.pace > 1.95 && (w.jogs || w.act === 'play' || w.pace > 2.2);
      const clip = jogs ? clips.jog : clips.walk;
      // As far as they have come, so that no foot slides
      f.step += (w.row < this.count ? Math.max(0, come) : come) / (clip.pace * clip.seconds * leg);
      const going = ramp(w.pace, 0.04, 0.55);
      if (going < 1) sample(clips.stand, f.arms / clips.stand.seconds + w.seed * 3, pose);
      if (going > 0) {
        sample(clip, f.step, going < 1 ? other : pose);
        if (going < 1) mix(pose, other, going);
      }
      // Running takes both arms
      const arms = jogs ? null : w.arms;
      if (arms !== f.doing) {
        f.before = f.doing;
        f.doing = arms;
        f.changed = 0;
      }
      f.changed = Math.min(1, f.changed + passed / CHANGE);
      this.addArms(f.before, f, 1 - f.changed);
      this.addArms(f.doing, f, f.changed);
    }
  }

  private addArms(arms: Walker['arms'], f: Figure, share: number): void {
    if (!arms || share <= 0) return;
    const clip = this.crowd!.clips[arms];
    sample(clip, f.arms / clip.seconds, this.other);
    // A hand with a bag or a leash leaves the other one free to swing, and the head alone
    const [first, last] = arms === 'carry' ? [10, 13] : arms === 'leash' ? [6, 9] : [4, 13];
    mix(this.pose, this.other, ramp(share, 0, 1), first, last);
  }

  /** People look up when somebody comes by. */
  private glance(w: Walker, f: Figure, d: number, passed: number, eye: THREE.Vector3): void {
    let turn = 0;
    if (d < 9 && !w.arms?.startsWith('phone') && w.seed > 0.35) {
      const side = angleTo(w.heading, Math.atan2(eye.x - w.renderX, -(eye.z - w.renderZ)));
      if (Math.abs(side) < 1.5) turn = Math.max(-0.75, Math.min(0.75, side));
    }
    f.glance += (turn - f.glance) * Math.min(1, passed * 3);
    if (Math.abs(f.glance) < 0.01) return;
    bend(this.pose, HEAD - 1, 0, -f.glance * 0.4, 0);
    bend(this.pose, HEAD, 0, -f.glance * 0.6, 0);
  }

  /** Puts the end of the leash into the hand of whoever walks the dog. */
  private leash(dog: Walker, at: number, scale: number): void {
    const { numbers } = this.draw!;
    const owner = dog.leader!;
    const look = this.crowd!.looks[owner.person!.look];
    // The hand itself, from the matrix that bends it: where the wrist was drawn
    const { unbind } = look.bones;
    const i = LEFT_HAND * ROW;
    const theirs = this.figures[owner.row].row;
    if (theirs < 0) return; // out of the picture, and the end of the leash with them
    const from = this.draw!.rowOf(theirs) + i;
    const wrist = [0, 1, 2].map((k) => -(unbind[i + k] * unbind[i + 3] + unbind[i + 4 + k] * unbind[i + 7] + unbind[i + 8 + k] * unbind[i + 11]));
    const hand = [0, 4, 8].map((r) => numbers[from + r] * (wrist[0] + 0.07) + numbers[from + r + 1] * wrist[1] + numbers[from + r + 2] * wrist[2] + numbers[from + r + 3]);
    const o = at + LEASH.joint * ROW;
    numbers.fill(0, o, o + ROW);
    numbers[o] = numbers[o + 5] = numbers[o + 10] = scale;
    numbers[o + 3] = hand[0] - LEASH.x * scale;
    numbers[o + 7] = hand[1] - LEASH.y * scale;
    numbers[o + 11] = hand[2] - LEASH.z * scale;
  }

  /** What the people cost in the last frame, for checks. */
  public get cost(): { calls: number; triangles: number; people: number; shown: number } {
    return { calls: 0, triangles: 0, ...this.draw?.cost, people: this.street?.count ?? 0, shown: this.inView.length };
  }
}

async function fetchFile(name: string): Promise<ArrayBuffer> {
  return keepAsking(async () => {
    const response = await fetch(`./models/people/${name}.bin`);
    if (!response.ok) throw Object.assign(new Error(`No ${name}`), { response });
    return response.arrayBuffer();
  });
}

/** How many can be out at once. */
export function mostPeople(touch: boolean): number {
  return isLightMode() ? 14 : isPhoneMode() ? 30 : touch ? 58 : 300;
}
