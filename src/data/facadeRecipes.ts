import recipeFile from './facadeRecipes.json';
import type { BuildingData } from './revereCity';

/**
 * Facade recipes: a short record of what a real building looks like from the street.
 *
 * Without a recipe, a house front is picked by hashing its position. With one, the
 * game uses what someone saw in a photo. Every field is optional: anything left out
 * keeps the generated look, so a half-finished recipe is still an improvement.
 *
 * This file must stay free of three.js so it can be tested in plain Node.
 */

/** unreviewed = nobody has compared it yet, so it changes nothing in the game. */
export type RecipeStatus = 'unreviewed' | 'photo-matched' | 'stand-in';
/** Sides are always as seen from the street, facing the house. */
export type DoorSide = 'left' | 'center' | 'right';
export type EntryKind =
  | 'portico'
  | 'canopy'
  | 'porch'
  | 'stoop'
  | 'bay'
  | 'sunporch'
  | 'balconies';
export type RoofKind = 'gable' | 'hip' | 'flat';
export type FloorCount = 1 | 2 | 3;

export interface FacadeRecipe {
  /** Building center in world meters. Guards against duplicate addresses. */
  at: [number, number];
  status: RecipeStatus;
  /** Mapillary image IDs (CC BY-SA), kept so each photo can be credited. */
  photos: string[];
  floors?: FloorCount;
  front?: string;
  door?: DoorSide;
  entry?: EntryKind;
  roof?: RoofKind;
  dormers?: 0 | 1 | 2;
  chimney?: boolean;
  /** Siding color, #rrggbb. */
  wall?: string;
  note?: string;
}

export type RecipeMap = Record<string, FacadeRecipe>;

/** Resolved choices that cityBuilder reads instead of its position hash. */
export interface FacadeOverrides {
  style?: number;
  door?: DoorSide;
  entry?: number;
  roof?: RoofKind;
  dormers?: number;
  chimney?: boolean;
}

export interface FrontDesign {
  id: string;
  /** Index into STYLE_SPECS in textures.ts. */
  style: number;
  floors: FloorCount;
  label: string;
  /** 'either' means the design can be mirrored to put the door on either side. */
  door: DoorSide | 'either';
}

/**
 * Residential fronts that take a per-house siding color. Three-story designs cannot be
 * mirrored, so each has a fixed door side.
 */
export const FRONT_DESIGNS: FrontDesign[] = [
  { id: 'cape', style: 18, floors: 1, label: 'Shingle cape', door: 'center' },
  { id: 'cottage-shutters', style: 27, floors: 1, label: 'Shingle cottage, shutters', door: 'center' },
  { id: 'cottage-four-window', style: 31, floors: 1, label: 'Four windows, green shutters', door: 'center' },
  { id: 'ranch-picture-window', style: 26, floors: 1, label: 'Wide picture window', door: 'either' },
  { id: 'cape-bay-window', style: 28, floors: 1, label: 'Bay window', door: 'either' },
  { id: 'bungalow', style: 30, floors: 1, label: 'Bungalow, paired windows', door: 'either' },
  { id: 'cottage-twin-window', style: 33, floors: 1, label: 'Shingle cottage, twin windows', door: 'either' },
  { id: 'ranch-black-trim', style: 32, floors: 1, label: 'Renovated, black window frames', door: 'either' },
  { id: 'ranch-garage', style: 29, floors: 1, label: 'Built-in garage', door: 'center' },
  { id: 'colonial', style: 14, floors: 2, label: 'Colonial, shutters', door: 'center' },
  { id: 'gambrel', style: 34, floors: 2, label: 'Dutch colonial, dark shutters', door: 'center' },
  { id: 'side-hall', style: 15, floors: 2, label: 'Side door, wide bay window', door: 'either' },
  { id: 'victorian', style: 35, floors: 2, label: 'Tall paired windows', door: 'either' },
  { id: 'modern-black-trim', style: 19, floors: 2, label: 'Renovated, black window frames', door: 'either' },
  { id: 'two-family', style: 16, floors: 2, label: 'Two front doors', door: 'either' },
  { id: 'two-family-black-trim', style: 36, floors: 2, label: 'Two front doors, dark trim', door: 'either' },
  { id: 'triple-right', style: 17, floors: 3, label: 'Triple-decker, door on right', door: 'right' },
  { id: 'triple-left', style: 37, floors: 3, label: 'Triple-decker, door on left', door: 'left' },
  { id: 'triple-center', style: 38, floors: 3, label: 'Triple-decker, center door', door: 'center' },
];

/** Entry choices available at each height, with the variant number cityBuilder uses. */
export const ENTRY_VARIANTS: Record<FloorCount, Partial<Record<EntryKind, number>>> = {
  1: { portico: 0, canopy: 1, porch: 2, stoop: 3, bay: 4 },
  2: { portico: 0, canopy: 1, porch: 2, stoop: 3, bay: 4 },
  3: { portico: 0, sunporch: 1, balconies: 2 },
};

export const ENTRY_LABELS: Record<EntryKind, string> = {
  portico: 'Peaked roof over door',
  canopy: 'Small awning over door',
  porch: 'Covered front porch',
  stoop: 'Plain steps',
  bay: 'Steps and bay window',
  sunporch: 'Enclosed porches',
  balconies: 'Open porches, stacked',
};

/** Wall heights used when a recipe corrects the number of floors. */
const FLOOR_HEIGHT: Record<FloorCount, number> = { 1: 5.0, 2: 7.5, 3: 10.0 };

export const DRAFT_STORAGE_KEY = 'revere_facade_drafts_v1';
const MATCH_RADIUS_M = 3;

/** Same height bands cityBuilder uses to choose a one, two or three-story front. */
export function floorsForHeight(h: number): FloorCount {
  return h >= 8.8 ? 3 : h >= 5.9 ? 2 : 1;
}

/**
 * Decide whether to mirror a front so its door lands on the requested side.
 *
 * Wall edges run right-to-left when you face the house, so a positive door offset puts
 * the door on the viewer's left. Mirroring flips the sign.
 */
export function flipForDoor(doorOffset: number, door: DoorSide | undefined, fallback: boolean): boolean {
  if (!door || door === 'center' || doorOffset === 0) return fallback;
  const naturallyLeft = doorOffset > 0;
  return door === 'left' ? !naturallyLeft : naturallyLeft;
}

function parseHexColor(hex: string | undefined): number | undefined {
  return hex && /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : undefined;
}

/** Writes one recipe onto its building. Returns false when there is nothing to apply. */
export function applyRecipe(b: BuildingData, r: FacadeRecipe): boolean {
  if (r.status === 'unreviewed') return false;

  if (r.floors && r.floors !== floorsForHeight(b.h)) {
    b.h = FLOOR_HEIGHT[r.floors];
  }
  const floors = floorsForHeight(b.h);
  if (floors === 3) b.a = 2;
  else if (b.a === 2) b.a = 3;

  const wall = parseHexColor(r.wall);
  if (wall !== undefined) b.wc = wall;

  const fx: FacadeOverrides = {};
  const design = FRONT_DESIGNS.find((f) => f.id === r.front && f.floors === floors);
  if (design) {
    fx.style = design.style;
  } else if (floors === 3 && r.door) {
    fx.style = FRONT_DESIGNS.find((f) => f.floors === 3 && f.door === r.door)!.style;
  }
  if (r.door) fx.door = r.door;
  if (r.entry) fx.entry = ENTRY_VARIANTS[floors][r.entry];
  if (r.roof) fx.roof = r.roof;
  if (r.dormers !== undefined) fx.dormers = r.dormers;
  if (r.chimney !== undefined) fx.chimney = r.chimney;
  b.fx = fx;
  return true;
}

export function readDraftRecipes(): RecipeMap {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as RecipeMap) : {};
  } catch {
    return {};
  }
}

export function writeDraftRecipes(drafts: RecipeMap): boolean {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
    return true;
  } catch {
    return false;
  }
}

export function isCompareMode(): boolean {
  try {
    return new URLSearchParams(window.location.search).has('compare');
  } catch {
    return false;
  }
}

/** Saved recipes, plus this browser's unsaved drafts when the comparison page is open. */
export function loadRecipes(includeDrafts: boolean): RecipeMap {
  const saved = recipeFile.recipes as unknown as RecipeMap;
  return includeDrafts ? { ...saved, ...readDraftRecipes() } : saved;
}

/** Applies every reviewed recipe. Call once, before anything reads the building list. */
export function applyFacadeRecipes(buildings: BuildingData[], recipes: RecipeMap): number {
  let applied = 0;
  for (const b of buildings) {
    const r = b.ad ? recipes[b.ad] : undefined;
    if (!r) continue;
    const [cx, cz] = b.ob ?? b.p[0];
    if (Math.hypot(cx - r.at[0], cz - r.at[1]) > MATCH_RADIUS_M) continue;
    if (applyRecipe(b, r)) applied++;
  }
  return applied;
}
