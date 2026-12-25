import type * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import { assetManager } from './assetManager';
import { RiggedHumanActor } from './humanCharacter';
import { PEOPLE, type PersonId, type PersonLook, loadPerson, personMaterial } from './people';

/** The people a player can be. */
export interface Character {
  person: PersonId;
  female: boolean;
  /** Meters. */
  height: number;
  /** Shirt colors to choose from, their own first. Empty when they always wear the same clothes. */
  shirts: readonly string[];
}

const character = (person: PersonId, female: boolean, height: number): Character => ({
  person,
  female,
  height,
  shirts: (PEOPLE[person] as PersonLook).shirts ?? [],
});

export const CHARACTERS: readonly Character[] = [
  character('hooper', false, 1.88),
  character('ped_f1', true, 1.68),
  character('ped_m3', false, 1.8),
  character('ped_f5', true, 1.66),
  character('ped_m5', false, 1.78),
  character('ped_f4', true, 1.7),
  character('ped_m1', false, 1.77),
  character('ped_f2', true, 1.65),
  character('ped_m7', false, 1.82),
  character('ped_f3', true, 1.67),
  character('ped_m2', false, 1.76),
  character('ped_f8', true, 1.69),
  character('ped_m6', false, 1.79),
  character('ped_f7', true, 1.66),
  character('ped_m4', false, 1.75),
  character('ped_f6', true, 1.68),
  character('ped_m8', false, 1.81),
];

export const DEFAULT_LOOK: LookChoice = { person: 'hooper' };

/** The character for a look. Looks come from other players too, so an unknown one gets the default. */
export function characterOf(look: LookChoice): Character {
  return CHARACTERS.find((c) => c.person === look.person) ?? CHARACTERS[0];
}

/** The look with anything unknown taken out. */
export function cleanLook(look: unknown): LookChoice {
  const from = (look ?? {}) as Partial<LookChoice>;
  const who = CHARACTERS.find((c) => c.person === from.person);
  if (!who) return DEFAULT_LOOK;
  return from.shirt && who.shirts.includes(from.shirt) ? { person: who.person, shirt: from.shirt } : { person: who.person };
}

/**
 * Somebody who looks like that: the player, a friend, or whoever is in the passenger seat. Loads by itself
 * and shows `standIn` until then. Move `container`, and call `update()` every frame.
 */
export function makeActor(look: LookChoice, standIn?: THREE.Object3D): RiggedHumanActor {
  const who = characterOf(look);
  if (who.person === 'hooper') {
    // The only one with a team kit as well as street clothes
    const actor = new RiggedHumanActor(
      'athlete_male',
      who.height,
      { jerseyHex: '#1d4ed8', number: '13', accentHex: '#facc15', shortsHex: '#1e3a8a', hideGlasses: true },
      standIn,
      'hooper',
      'hooper_street'
    );
    actor.wearKit(false);
    return actor;
  }
  return new RiggedHumanActor(who.female ? 'female' : 'male', who.height, { jerseyHex: look.shirt }, standIn, who.person);
}

/** Only the body of somebody who looks like that, in everyday clothes, standing with the arms out. */
export interface Figure {
  person: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  /** Meters. */
  height: number;
  /** The box around the model, in its own units. */
  size: THREE.Box3;
}

/** For people who sit still and need none of what makes makeActor()'s walk and play. Null when it cannot be had. */
export async function loadFigure(look: LookChoice): Promise<Figure | null> {
  const { person: like, shirt } = cleanLook(look);
  const who = characterOf({ person: like });
  const id = who.person === 'hooper' ? 'hooper_street' : who.person;
  const asset = await loadPerson(id, true);
  if (!asset) return null;
  const person = assetManager.cloneSkinned(asset);
  const mesh = person.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
  if (!mesh) return null;
  mesh.material = personMaterial(id, mesh.material as THREE.MeshStandardMaterial, { shirt });
  return { person, mesh, height: who.height, size: asset.bounds };
}
