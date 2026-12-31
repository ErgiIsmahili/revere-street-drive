import fits from './gunFits.json';
import type { GunId } from './guns';

/**
 * How large each gun is and where hands go on it, in centimeters from the middle of the fist around its handle: [along the barrel, up].
 * scripts/models/guns.py writes gunFits.json together with the models.
 */
type Place = readonly [number, number];
export interface GunFit {
  /** Size of its file, for the progress bar. */
  bytes: number;
  /** From where to where along the barrel, and up. */
  box: readonly [from: number, to: number, low: number, high: number];
  muzzle: Place;
  /** Where empty cases fly out. */
  port: Place;
  /** Where the left hand has the magazine, or puts in shells, and what it pulls afterwards. */
  well: Place;
  bolt: Place;
  /** Where the left hand holds it, from below, and how far it is from the handle to the end of the stock. Pistols have neither. */
  fore?: Place;
  stock?: number;
  /** How far the slide or the bolt goes back, and the pump. */
  slide: number;
  pump: number;
  /** How large its small picture is, in pixels. */
  picture: Place;
}

export const GUN_FITS = fits as unknown as Readonly<Record<GunId, GunFit>>;
