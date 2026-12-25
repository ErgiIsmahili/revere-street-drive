import * as THREE from 'three';
import { assetManager, LoadedGLB } from './assetManager';
import { loadFirst } from './phoneMode';

/**
 * Realistic people, converted from the VALID avatar library (MIT, see public/models/CREDITS.md)
 * by scripts/people/make.py. They share the skeleton the mocap clips were made for, so any clip
 * or sports pose works on any of them.
 */
export interface PersonLook {
  url: string;
  /**
   * Shirt colors for people whose shirt can be recolored. The first is the color they were
   * photographed in. People without this keep their original clothes.
   */
  shirts?: readonly string[];
}

const person = (file: string, shirts?: readonly string[]): PersonLook => ({
  url: `./models/people/${file}.glb`,
  shirts,
});

export const PEOPLE = {
  // Athletes: more detail, and both shirt and shorts take team colors
  hooper: person('hooper'),
  hooper_street: person('hooper_street'), // the same man in a hoodie and jeans, on the same joints
  rival: person('rival'),
  kit_guard: person('kit_guard'),
  kit_wing: person('kit_wing'),
  kit_tennis: person('kit_tennis'),
  // Pedestrians
  ped_m1: person('ped_m1'),
  ped_m2: person('ped_m2', ['#18233d', '#7a2430', '#e4e0d6']),
  ped_m3: person('ped_m3', ['#66676a', '#2f5d50']),
  ped_m4: person('ped_m4', ['#1a1a1c', '#a8442f', '#3c5a80']),
  ped_m5: person('ped_m5', ['#f2f1ee', '#2b4a78', '#8b8f94']),
  ped_m6: person('ped_m6'),
  ped_m7: person('ped_m7', ['#232225', '#5b3a2e']),
  ped_m8: person('ped_m8'),
  ped_f1: person('ped_f1'),
  ped_f2: person('ped_f2', ['#e6e1dc', '#b9606b']),
  ped_f3: person('ped_f3'),
  ped_f4: person('ped_f4', ['#a98fdc', '#e9e6df', '#2e7d78']),
  ped_f5: person('ped_f5', ['#5d8ed6', '#c9a24a']),
  ped_f6: person('ped_f6'),
  ped_f7: person('ped_f7', ['#a4a4a3', '#97293b', '#243247']),
  ped_f8: person('ped_f8'),
} satisfies Record<string, PersonLook>;

export type PersonId = keyof typeof PEOPLE;

// Alternates men and women, ordered so that neighbors in the list look nothing alike
const PEDESTRIANS: readonly PersonId[] = [
  'ped_m3', 'ped_f1', 'ped_m5', 'ped_f5', 'ped_m1', 'ped_f4', 'ped_m7', 'ped_f2',
  'ped_m2', 'ped_f3', 'ped_m6', 'ped_f8', 'ped_m4', 'ped_f7', 'ped_m8', 'ped_f6',
];

/** Picks who pedestrian number `i` is. Each full pass through the cast moves on to the next shirt color. */
export function pedestrianLook(i: number): { id: PersonId; isMale: boolean; shirt?: string } {
  const id = PEDESTRIANS[i % PEDESTRIANS.length];
  const shirts = (PEOPLE[id] as PersonLook).shirts;
  const pass = Math.floor(i / PEDESTRIANS.length);
  return { id, isMale: id.startsWith('ped_m'), shirt: shirts?.[pass % shirts.length] };
}

/** `?people=old` brings back the previous characters, for comparing the two. */
export function useOldPeople(): boolean {
  return new URLSearchParams(window.location.search).get('people') === 'old';
}

/** `now` does not wait for the game to be on screen first, and goes ahead of all other models. */
export function loadPerson(id: PersonId, now = false): Promise<LoadedGLB | null> {
  if (now) loadFirst(PEOPLE[id].url);
  return assetManager.loadGLB(`person_${id}`, PEOPLE[id].url, { now });
}

export interface KitStyle {
  shirt?: string;
  shorts?: string;
  number?: string;
  numberHex?: string;
}

/**
 * Where the chest or back is on the texture: center u, v, then change per meter right, then per
 * meter up. The back is split down the spine, so it ends with the step from one half to the other.
 */
type NumberFrame = [number, number, number, number, number, number, number?, number?];

type Picture = HTMLImageElement | ImageBitmap | HTMLCanvasElement;

const kitTextures = new Map<string, THREE.Texture>();
const kitMasks = new Map<PersonId, { shirt: HTMLCanvasElement; shorts: HTMLCanvasElement }>();

function makeCanvas(w: number, h: number, readBack = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d', { willReadFrequently: readBack })!];
}

/** Splits the packed mask (green = shirt, blue = shorts) into two stencils. */
function stencils(id: PersonId, mask: Picture): { shirt: HTMLCanvasElement; shorts: HTMLCanvasElement } {
  let entry = kitMasks.get(id);
  if (entry) return entry;
  const [w, h] = [mask.width, mask.height];
  // Kept off the graphics chip: reading a picture back from there waits for everything it still has to draw
  const [, src] = makeCanvas(w, h, true);
  src.drawImage(mask, 0, 0);
  const packed = src.getImageData(0, 0, w, h).data;
  const stencil = (channel: number): HTMLCanvasElement => {
    const [canvas, ctx] = makeCanvas(w, h);
    const out = ctx.createImageData(w, h);
    for (let i = 0; i < packed.length; i += 4) out.data[i + 3] = packed[i + channel];
    ctx.putImageData(out, 0, 0);
    return canvas;
  };
  entry = { shirt: stencil(1), shorts: stencil(2) };
  kitMasks.set(id, entry);
  return entry;
}

/**
 * Colors a person's shirt and shorts and prints their number. The cloth in the source texture is
 * white with its folds baked in, so multiplying keeps the folds and gives the exact team color.
 */
function kitTexture(id: PersonId, mat: THREE.MeshStandardMaterial, kit: KitStyle): THREE.Texture {
  const base = mat.map!;
  const mask = mat.aoMap;
  if (!mask) return base;
  const key = [id, kit.shirt, kit.shorts, kit.number, kit.numberHex].join('|');
  const cached = kitTextures.get(key);
  if (cached) return cached;

  const img = base.image as Picture;
  const [w, h] = [img.width, img.height];
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.drawImage(img, 0, 0);
  const cut = stencils(id, mask.image as Picture);
  const dye = (stencil: HTMLCanvasElement, hex?: string): void => {
    if (!hex) return;
    const [layer, l] = makeCanvas(w, h);
    l.drawImage(stencil, 0, 0, w, h);
    l.globalCompositeOperation = 'source-in';
    l.fillStyle = hex;
    l.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(layer, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  };
  dye(cut.shirt, kit.shirt ?? (mat.userData.shirt as string | undefined));
  dye(cut.shorts, kit.shorts ?? (mat.userData.shorts as string | undefined));

  if (kit.number) {
    const [layer, l] = makeCanvas(w, h);
    l.textAlign = 'center';
    l.textBaseline = 'middle';
    l.lineJoin = 'round';
    l.lineWidth = 1.6;
    l.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    l.fillStyle = kit.numberHex ?? '#f8fafc';
    // The torso is everything right of and below this corner; without it digits spill onto a sleeve
    const [left, top] = (mat.userData.torso as [number, number] | undefined) ?? [0, 0];
    l.beginPath();
    l.rect(left * w, top * h, w, h);
    l.clip();
    const print = (frame: NumberFrame | undefined, heightCm: number): void => {
      if (!frame) return;
      const [u, v, ux, vx, uy, vy, stepU, stepV] = frame;
      l.font = `900 ${heightCm}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
      const halves = stepU === undefined || stepV === undefined ? [[0, 0]] : [[0, 0], [stepU, stepV]];
      for (const [du, dv] of halves) {
        // One canvas unit is a centimeter on the shirt, so the digits keep their shape on the body
        l.setTransform((ux * w) / 100, (vx * h) / 100, (-uy * w) / 100, (-vy * h) / 100, (u + du) * w, (v + dv) * h);
        l.strokeText(kit.number!, 0, 0);
        l.fillText(kit.number!, 0, 0);
      }
    };
    print(mat.userData.numberFront as NumberFrame | undefined, 17);
    print(mat.userData.numberBack as NumberFrame | undefined, 24);
    l.resetTransform();
    l.globalCompositeOperation = 'destination-in';
    l.drawImage(cut.shirt, 0, 0, w, h);
    ctx.globalAlpha = 0.95;
    ctx.drawImage(layer, 0, 0);
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = base.flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = base.wrapS;
  tex.wrapT = base.wrapT;
  tex.anisotropy = 4;
  kitTextures.set(key, tex);
  return tex;
}

const personMaterials = new Map<string, THREE.MeshStandardMaterial>();

/** The finished material for a person in a given kit. Pedestrians dressed alike share one. */
export function personMaterial(id: PersonId, source: THREE.MeshStandardMaterial, kit: KitStyle): THREE.MeshStandardMaterial {
  const key = [id, kit.shirt, kit.shorts, kit.number, kit.numberHex].join('|');
  let mat = personMaterials.get(key);
  if (!mat) {
    mat = source.clone();
    if (mat.map) {
      mat.map = kitTexture(id, source, kit);
      mat.map.anisotropy = 4;
    }
    mat.aoMap = null; // that slot only carried the shirt and shorts mask
    mat.roughness = 0.72;
    mat.metalness = 0;
    mat.envMapIntensity = 1.0;
    personMaterials.set(key, mat);
  }
  return mat;
}
