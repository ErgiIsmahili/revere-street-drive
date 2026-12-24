/**
 * Neighborhoods whose streets have been rebuilt with mapped trees, wooden utility poles and full street signs.
 * The rest of the city keeps the earlier evenly spaced props until its turn.
 */
import { getDistrictName } from '../data/revereCity';

const DONE = new Set<string>([
  'Shirley Avenue',
  'Wonderland · North Beach',
  'Revere Beach Promenade',
  'Broadway · Civic Center',
  'Central Revere',
  'Bell Circle · Route 1A',
  'Beachmont · Short Beach',
  'Suffolk Downs',
  'Point of Pines',
  'Oak Island · North Beach',
  'West Revere · Northgate',
  'North Revere · Rumney Marsh',
]);

export const isRebuiltDistrict = (district: string): boolean => DONE.has(district);

export const hasStreetDetail = (x: number, z: number): boolean => DONE.has(getDistrictName(x, z));
