import type * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import { assetManager } from './assetManager';
import { RiggedHumanActor } from './humanCharacter';
import { PEOPLE, loadPerson, personMaterial, type PersonId, type PersonLook } from './people';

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
export function makeActor(look: LookChoice, standIn?: THREE.Object3D, height?: number): RiggedHumanActor {
  const known = characterOf(look);
  const who = height ? { ...known, height } : known;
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

/** Who to load for somebody in everyday clothes. */
function streetClothes(look: LookChoice): PersonId {
  const { person } = characterOf(look);
  return person === 'hooper' ? 'hooper_street' : person;
}

/** The same person as makeActor(), in everyday clothes only and loaded ahead of everything else, to be looked at up close. */
export function closeUpActor(look: LookChoice): RiggedHumanActor {
  const who = characterOf(look);
  const person = streetClothes(look);
  void loadPerson(person, true);
  return new RiggedHumanActor(who.female ? 'female' : 'male', who.height, { jerseyHex: look.shirt }, undefined, person);
}

/** What closeUpActor() wears, to change only the color of a shirt. Null while that person is not loaded. */
export function clothesOf(look: LookChoice): THREE.MeshStandardMaterial | null {
  const person = streetClothes(look);
  const mesh = assetManager.getCached(`person_${person}`)?.scene.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
  return mesh ? personMaterial(person, mesh.material as THREE.MeshStandardMaterial, { shirt: look.shirt }) : null;
}

/** A small picture of somebody from the chest up, 240 x 300 with nothing behind them. Made by scripts/people/portraits.py. */
export function portraitOf(look: LookChoice): string {
  const { person, shirts } = characterOf(look);
  const dyed = look.shirt && shirts.indexOf(look.shirt) > 0 ? `-${look.shirt.slice(1)}` : '';
  return `./models/people/portraits/${person}${dyed}.webp`;
}
