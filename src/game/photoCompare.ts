import { REVERE_CITY } from '../data/revereCity';
import type * as THREE from 'three';
import stopsFile from '../data/photoStops.json';
import {
  DoorSide,
  ENTRY_LABELS,
  ENTRY_VARIANTS,
  EntryKind,
  FRONT_DESIGNS,
  FacadeRecipe,
  FloorCount,
  RecipeMap,
  RecipeStatus,
  RoofKind,
  floorsForHeight,
  loadRecipes,
  readDraftRecipes,
  writeDraftRecipes,
} from '../data/facadeRecipes';

/**
 * Photo comparison page, opened with ?compare=1. It shows a real street photo beside the
 * game camera at the same house and records what matches as a facade recipe.
 *
 * Loaded only on request, so normal play still makes no outside requests. The photo is
 * Mapillary's own embedded viewer, which carries the photographer's credit.
 */

interface PhotoPose {
  x: number;
  z: number;
  deg: number;
  fov?: number;
  pano?: boolean;
  date?: string;
  by?: string;
}

interface PhotoStop {
  ad: string;
  street: string;
  h: number;
  photos: string[];
  cam: number[];
  look: number[];
  eye: number;
  poses?: Record<string, PhotoPose>;
}

export interface PhotoCompareHooks {
  /** Move the player here so nearby streets and shadows load. */
  goTo: (x: number, z: number, headingRad: number) => void;
  groundY: (x: number, z: number) => number;
  /** Siding color the building has right now, as #rrggbb. */
  currentWall: (address: string) => string | null;
}

const STATUS_LABELS: Record<RecipeStatus, string> = {
  unreviewed: 'Not checked',
  'photo-matched': 'Matches the photo',
  'stand-in': 'Best guess',
};

const STYLE = `
body.photo-compare #app > :not(#revere-canvas):not(#loading-overlay):not(#webgl-error) { display: none !important; }
body.photo-compare #revere-canvas { left: 50%; width: 50% !important; }
.pc-photo, .pc-panel { position: fixed; left: 0; width: 50%; z-index: 20; }
.pc-photo { top: 0; height: 50%; background: #0d131a; }
.pc-photo iframe { width: 100%; height: 100%; border: 0; display: block; }
.pc-photo p { margin: 0; padding: 32px 24px; color: var(--ink-muted); line-height: 1.5; }
.pc-panel { top: 50%; bottom: 0; overflow-y: auto; touch-action: pan-y; background: #131b24; border-top: 1px solid var(--border);
  padding: 14px 18px 24px; font-size: 14px; line-height: 1.4; }
.pc-panel h1 { font-size: 18px; line-height: 1.25; margin: 0; }
.pc-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.pc-head { justify-content: space-between; position: sticky; top: -14px; z-index: 1; margin: -14px -18px 4px; padding: 14px 18px 8px; background: #131b24; }
.pc-muted { color: var(--ink-muted); font-size: 13px; }
.pc-panel fieldset { border: 0; margin: 14px 0 0; padding: 0; min-width: 0; }
.pc-panel legend { padding: 0; margin-bottom: 6px; font-weight: 600; }
.pc-panel button, .pc-panel select, .pc-panel a.pc-link { font: inherit; color: var(--ink); background: #1e2935; border: 1px solid var(--border);
  border-radius: 8px; min-height: 40px; padding: 6px 12px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
.pc-panel select { max-width: 100%; }
.pc-panel button[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: #1a1206; font-weight: 600; }
.pc-panel button.pc-main { background: #f4f6f8; border-color: #f4f6f8; color: #131b24; font-weight: 600; }
.pc-panel button:disabled { opacity: 0.45; cursor: default; }
.pc-panel :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pc-panel input[type='color'] { width: 52px; height: 40px; padding: 2px; border: 1px solid var(--border); border-radius: 8px; background: #1e2935; }
.pc-foot { margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--border); }
@media (max-width: 860px) {
  body.photo-compare #revere-canvas { left: 0; top: 30%; width: 100% !important; height: 28% !important; }
  .pc-photo, .pc-panel { width: 100%; }
  .pc-photo { height: 30%; }
  .pc-panel { top: 58%; }
}
`;

/** Same one-line-per-house layout as scripts/build-photo-stops.py, so diffs stay small. */
export function formatRecipes(recipes: RecipeMap): string {
  const spaced = (v: unknown): string => {
    if (Array.isArray(v)) return `[${v.map(spaced).join(', ')}]`;
    if (v && typeof v === 'object') {
      const parts = Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .map(([k, x]) => `${JSON.stringify(k)}: ${spaced(x)}`);
      return `{${parts.join(', ')}}`;
    }
    return JSON.stringify(v);
  };
  const rows = Object.entries(recipes).map(([k, v]) => `    ${JSON.stringify(k)}: ${spaced(v)}`);
  return `{\n  "recipes": {\n${rows.join(',\n')}\n  }\n}\n`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export class PhotoCompare {
  private readonly stops = stopsFile.stops as unknown as PhotoStop[];
  private readonly saved = loadRecipes(false);
  private drafts = readDraftRecipes();
  private index = 0;
  private photo = 0;
  private nudge = { right: 0, forward: 0, up: 0, fov: 0 };
  private captureRequested = false;
  private saveFailed = false;
  private readonly photoBox = el('div', { className: 'pc-photo' });
  private readonly panel = el('div', { className: 'pc-panel' });

  constructor(private readonly hooks: PhotoCompareHooks) {
    document.head.append(el('style', { textContent: STYLE }));
    document.body.classList.add('photo-compare');
    document.body.append(this.photoBox, this.panel);
    // Typing here must not drive the car
    for (const type of ['keydown', 'keyup'] as const) {
      this.panel.addEventListener(type, (e) => e.stopPropagation());
    }
    const wanted = Number(new URLSearchParams(window.location.search).get('stop') ?? 1);
    this.show(Number.isInteger(wanted) ? wanted - 1 : 0);
  }

  private get stop(): PhotoStop {
    return this.stops[this.index];
  }

  private get photoId(): string | undefined {
    return this.stop.photos[this.photo];
  }

  private get pose(): PhotoPose | undefined {
    return this.photoId ? this.stop.poses?.[this.photoId] : undefined;
  }

  private get recipe(): FacadeRecipe {
    return this.drafts[this.stop.ad] ?? this.saved[this.stop.ad];
  }

  private show(index: number): void {
    this.index = Math.max(0, Math.min(this.stops.length - 1, index));
    this.photo = 0;
    this.nudge = { right: 0, forward: 0, up: 0, fov: 0 };
    const url = new URL(window.location.href);
    url.searchParams.set('stop', String(this.index + 1));
    window.history.replaceState(null, '', url);
    const [x, z] = this.stop.cam;
    const [lx, lz] = this.stop.look;
    this.hooks.goTo(x, z, Math.atan2(lx - x, -(lz - z)));
    this.renderPhoto();
    this.renderPanel();
    this.panel.scrollTop = 0;
  }

  /**
   * Without the photo's exact camera, step back (up to 6 m, about the far sidewalk) and widen the
   * view until the whole front fits.
   */
  private fitHouse(x: number, z: number, fx: number, fz: number, dist: number, aspect: number): { back: number; fov: number } {
    const footprint = REVERE_CITY.buildings.find((b) => b.ad === this.stop.ad)?.p ?? [];
    let best = { back: 0, fov: 80 };
    for (let back = 0; back <= 6; back += 0.5) {
      let half = ((this.stop.h + 3) * 0.5) / Math.max(dist + back, 6);
      for (const [cx, cz] of footprint) {
        const ahead = (cx - x) * fx + (cz - z) * fz + back;
        const aside = Math.abs((cz - z) * fx - (cx - x) * fz);
        // Corners well behind the front wall are hidden, so only those near it count
        if (ahead > 2 && ahead < dist + back + 6) half = Math.max(half, (aside + 0.8) / ahead / aspect);
      }
      best = { back, fov: Math.max(45, Math.min(85, (2 * Math.atan(half) * 180) / Math.PI)) };
      if (best.fov <= 68) break;
    }
    return best;
  }

  /** Runs every frame after the normal camera, so this view always wins. */
  public applyCamera(camera: THREE.PerspectiveCamera): void {
    const { look, h, eye } = this.stop;
    const pose = this.pose;
    const x = pose?.x ?? this.stop.cam[0];
    const z = pose?.z ?? this.stop.cam[1];
    const sameView = pose && !pose.pano;
    // Unit vector the camera faces. Heading 0 is north, which is -z.
    let fx = sameView ? Math.sin((pose.deg * Math.PI) / 180) : look[0] - x;
    let fz = sameView ? -Math.cos((pose.deg * Math.PI) / 180) : look[1] - z;
    const dist = Math.hypot(fx, fz) || 1;
    fx /= dist;
    fz /= dist;

    const fit = sameView ? { back: 0, fov: 50 } : this.fitHouse(x, z, fx, fz, dist, camera.aspect);
    const forward = this.nudge.forward - fit.back;
    const px = x + fx * forward - fz * this.nudge.right;
    const pz = z + fz * forward + fx * this.nudge.right;
    const py = this.hooks.groundY(x, z) + eye + this.nudge.up;
    const fov = (sameView ? pose.fov ?? 50 : fit.fov) + this.nudge.fov;
    const aimY = sameView ? py : this.hooks.groundY(look[0], look[1]) + h * 0.5 + this.nudge.up;

    camera.position.set(px, py, pz);
    camera.up.set(0, 1, 0);
    camera.lookAt(px + fx * dist, aimY, pz + fz * dist);
    camera.fov = Math.max(15, Math.min(100, fov));
    camera.updateProjectionMatrix();
  }

  /** Call right after rendering: the frame is only readable until the browser presents it. */
  public afterRender(canvas: HTMLCanvasElement): void {
    if (!this.captureRequested) return;
    this.captureRequested = false;
    const name = `${this.stop.ad.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-game.png`;
    canvas.toBlob((blob) => blob && this.download(blob, name), 'image/png');
  }

  private download(blob: Blob, name: string): void {
    const href = URL.createObjectURL(blob);
    el('a', { href, download: name }).click();
    window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
  }

  private update(change: Partial<FacadeRecipe>): void {
    const next: FacadeRecipe = { ...this.recipe, ...change };
    // A recipe marked "not checked" is ignored by the game, so any answer marks it checked
    if (next.status === 'unreviewed' && !('status' in change)) {
      next.status = this.stop.photos.length ? 'photo-matched' : 'stand-in';
    }
    const floors = next.floors ?? floorsForHeight(this.stop.h);
    if (next.front && FRONT_DESIGNS.find((f) => f.id === next.front)?.floors !== floors) delete next.front;
    if (next.entry && ENTRY_VARIANTS[floors][next.entry] === undefined) delete next.entry;
    for (const key of Object.keys(next) as (keyof FacadeRecipe)[]) {
      if (next[key] === undefined) delete next[key];
    }
    this.drafts[this.stop.ad] = next;
    this.saveFailed = !writeDraftRecipes(this.drafts);
    this.renderPanel();
  }

  private renderPhoto(): void {
    const id = this.photoId;
    if (!id) {
      this.photoBox.replaceChildren(
        el('p', { textContent: `No Mapillary photo is saved for ${this.stop.ad}. Fill in what you know and mark it "Best guess".` })
      );
      return;
    }
    const src = `https://www.mapillary.com/embed?${new URLSearchParams({ image_key: id, style: 'photo' })}`;
    this.photoBox.replaceChildren(el('iframe', { src, title: `Street photo near ${this.stop.ad}`, allowFullscreen: true }));
  }

  private button(label: string, onClick: () => void, pressed?: boolean): HTMLButtonElement {
    const b = el('button', { type: 'button', textContent: label, onclick: onClick });
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
    return b;
  }

  private choices<T>(legend: string, options: [T | undefined, string][], value: T | undefined, set: (v: T | undefined) => void): HTMLElement {
    return el(
      'fieldset',
      {},
      el('legend', { textContent: legend }),
      el('div', { className: 'pc-row' }, ...options.map(([v, label]) => this.button(label, () => set(v), v === value)))
    );
  }

  private renderPanel(): void {
    const { stop, recipe: r } = this;
    const floors = r.floors ?? floorsForHeight(stop.h);
    const designs = FRONT_DESIGNS.filter((f) => f.floors === floors);
    const design = designs.find((f) => f.id === r.front);
    const checked = this.stops.filter((s) => (this.drafts[s.ad] ?? this.saved[s.ad]).status !== 'unreviewed').length;
    const onStreet = this.stops.length;
    const pose = this.pose;
    const keep = 'Not sure';

    const front = el('select', { onchange: () => this.update({ front: front.value || undefined }) });
    front.setAttribute('aria-label', 'Front of the house');
    front.append(el('option', { value: '', textContent: keep }));
    for (const f of designs) front.append(el('option', { value: f.id, textContent: f.label, selected: f.id === r.front }));

    const wall = el('input', {
      type: 'color',
      value: r.wall ?? this.hooks.currentWall(stop.ad) ?? '#c8c8c8',
      onchange: () => this.update({ wall: wall.value }),
    });
    wall.setAttribute('aria-label', 'Siding color');

    const move = (label: string, key: keyof typeof this.nudge, by: number) =>
      this.button(label, () => {
        this.nudge[key] += by;
      });

    const nodes: (HTMLElement | null)[] = [
      el(
        'div',
        { className: 'pc-row pc-head' },
        el('h1', { textContent: stop.ad }),
        el(
          'div',
          { className: 'pc-row' },
          Object.assign(this.button('Previous', () => this.show(this.index - 1)), { disabled: this.index === 0 }),
          Object.assign(this.button('Next', () => this.show(this.index + 1)), { disabled: this.index === onStreet - 1 })
        )
      ),
      el('div', { className: 'pc-muted', textContent: `House ${this.index + 1} of ${onStreet}. ${checked} checked so far.` }),
      stop.photos.length
        ? el(
            'fieldset',
            {},
            el('legend', { textContent: 'Photo' }),
            el(
              'div',
              { className: 'pc-row' },
              ...stop.photos.map((_, i) =>
                this.button(String(i + 1), () => {
                  this.photo = i;
                  this.renderPhoto();
                  this.renderPanel();
                }, i === this.photo)
              ),
              el('a', {
                className: 'pc-link',
                textContent: 'Open in Mapillary',
                href: `https://www.mapillary.com/app/?pKey=${this.photoId}&focus=photo`,
                target: '_blank',
                rel: 'noopener',
              })
            ),
            el('div', {
              className: 'pc-muted',
              textContent: `${pose?.by ? `Photo by ${pose.by}` : 'Photo by Mapillary contributors'}, CC BY-SA${pose?.date ? `, ${pose.date}` : ''}. ${
                pose ? 'The game camera is where the photo was taken.' : 'The game camera position is estimated from the road.'
              }`,
            })
          )
        : null,
      this.choices<FloorCount>('Floors', [[undefined, keep], [1, '1'], [2, '2'], [3, '3']], r.floors, (v) => this.update({ floors: v })),
      el('fieldset', {}, el('legend', { textContent: 'Closest front' }), front),
      floors === 3 || design?.door === 'center'
        ? null
        : this.choices<DoorSide>(
            'Front door, facing the house',
            [[undefined, keep], ['left', 'Left'], ['right', 'Right']],
            r.door,
            (v) => this.update({ door: v })
          ),
      this.choices<EntryKind>(
        'Entrance',
        [[undefined, keep], ...(Object.keys(ENTRY_VARIANTS[floors]) as EntryKind[]).map((k): [EntryKind, string] => [k, ENTRY_LABELS[k]])],
        r.entry,
        (v) => this.update({ entry: v })
      ),
      this.choices<RoofKind>(
        'Roof',
        [[undefined, keep], ['gable', 'Peaked, two sides'], ['hip', 'Slopes on all four sides'], ['flat', 'Flat']],
        r.roof,
        (v) => this.update({ roof: v })
      ),
      r.roof === 'hip' || r.roof === 'flat'
        ? null
        : this.choices<0 | 1 | 2>('Roof windows (dormers)', [[undefined, keep], [0, 'None'], [1, '1'], [2, '2']], r.dormers, (v) => this.update({ dormers: v })),
      this.choices<boolean>('Chimney', [[undefined, keep], [true, 'Yes'], [false, 'No']], r.chimney, (v) => this.update({ chimney: v })),
      el(
        'fieldset',
        {},
        el('legend', { textContent: 'Siding color' }),
        el(
          'div',
          { className: 'pc-row' },
          wall,
          r.wall ? this.button('Undo color', () => this.update({ wall: undefined })) : el('span', { className: 'pc-muted', textContent: 'Color in the game now' })
        )
      ),
      this.choices<RecipeStatus>(
        'Result',
        (Object.keys(STATUS_LABELS) as RecipeStatus[]).map((s): [RecipeStatus, string] => [s, STATUS_LABELS[s]]),
        r.status,
        (v) => this.update({ status: v })
      ),
      el(
        'fieldset',
        {},
        el('legend', { textContent: 'Move the game camera' }),
        el(
          'div',
          { className: 'pc-row' },
          move('Left', 'right', -1),
          move('Right', 'right', 1),
          move('Closer', 'forward', 1),
          move('Back', 'forward', -1),
          move('Up', 'up', 0.3),
          move('Down', 'up', -0.3),
          move('Zoom in', 'fov', -4),
          move('Zoom out', 'fov', 4)
        )
      ),
      el(
        'div',
        { className: 'pc-row pc-foot' },
        Object.assign(this.button('Rebuild with my changes', () => window.location.reload()), { className: 'pc-main' }),
        this.button('Save game picture', () => {
          this.captureRequested = true;
        }),
        this.button('Download all recipes', () =>
          this.download(new Blob([formatRecipes({ ...this.saved, ...this.drafts })], { type: 'application/json' }), 'facadeRecipes.json')
        ),
        Object.assign(
          this.button('Undo this house', () => {
            delete this.drafts[stop.ad];
            this.saveFailed = !writeDraftRecipes(this.drafts);
            this.renderPanel();
          }),
          { disabled: !this.drafts[stop.ad] }
        )
      ),
      el('p', {
        className: 'pc-muted',
        textContent: this.saveFailed
          ? 'This browser is blocking storage, so changes will be lost when you leave. Download the recipes before closing.'
          : 'Answers are saved in this browser. To keep them in the game, download the file and replace src/data/facadeRecipes.json.',
      }),
    ];
    // Re-rendering replaces every control, so put keyboard focus back where it was
    const controls = () => [...this.panel.querySelectorAll<HTMLElement>('button, select, input, a')];
    const focused = controls().indexOf(document.activeElement as HTMLElement);
    this.panel.replaceChildren(...nodes.filter((n): n is HTMLElement => n !== null));
    if (focused >= 0) controls()[focused]?.focus({ preventScroll: true });
  }
}
