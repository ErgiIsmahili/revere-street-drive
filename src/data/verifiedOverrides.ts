import type { BuildingData, RevereCityData, TenantData } from './revereCity';

export type CardinalFacing =
  | 'north'
  | 'northeast'
  | 'east'
  | 'southeast'
  | 'south'
  | 'southwest'
  | 'west'
  | 'northwest';

export interface VerifiedBusinessMatch {
  centroid: [number, number];
  address?: string;
  name?: string;
  maxDistM?: number;
}

export interface VerifiedBusinessOverrideFields {
  n?: string;
  name?: string;
  br?: string;
  brand?: string;
  bk?: string;
  kind?: string;
  h?: number;
  floors?: number;
  a?: number;
  c?: number;
  f?: number;
  facing?: number | CardinalFacing;
  ad?: string;
  wc?: number;
  rc?: number;
  tn?: TenantData[];
}

export interface VerifiedBusinessRecord {
  locked: boolean;
  verifiedAt: string;
  source: string;
  corridor: string;
  anchorId?: string;
  match: VerifiedBusinessMatch;
  override: VerifiedBusinessOverrideFields;
  /** The base map put this name on the building at this spot by mistake. That building goes back to having no name. */
  movedFrom?: [number, number];
  /** The base map named this building by mistake. It goes back to having no name, and the name comes off the map and the GPS search. */
  noName?: boolean;
  /** The building is no longer what the base map says. It loses that kind and brand, and its old name comes off the map and the GPS search. */
  former?: boolean;
  notes?: string;
}

export interface VerifiedBusinessesFile {
  version: number;
  description?: string;
  records: Record<string, VerifiedBusinessRecord>;
}

// Convention matching cityBuilder.ts & brandBuildings.ts: fx = Math.sin(f), fz = Math.cos(f)
// World axes: +X = East, -X = West, +Z = South, -Z = North
const CARDINAL_FACING_RAD: Record<CardinalFacing, number> = {
  south: 0,
  southeast: Math.PI * 0.25,
  east: Math.PI * 0.5,
  northeast: Math.PI * 0.75,
  north: Math.PI,
  northwest: -Math.PI * 0.75,
  west: -Math.PI * 0.5,
  southwest: -Math.PI * 0.25,
};

export function facingToRadians(facing: number | CardinalFacing): number {
  if (typeof facing === 'number') return facing;
  const rad = CARDINAL_FACING_RAD[facing];
  return Number.isFinite(rad) ? rad : 0;
}

export function getBuildingCentroid(b: BuildingData): [number, number] {
  if (b.ob && b.ob.length >= 2) {
    return [b.ob[0], b.ob[1]];
  }
  const pts = b.p;
  if (!pts || pts.length === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < pts.length; i++) {
    sx += pts[i][0];
    sz += pts[i][1];
  }
  return [sx / pts.length, sz / pts.length];
}

export function findMatchingBuildingIndex(
  buildings: BuildingData[],
  match: VerifiedBusinessMatch
): number {
  const [tx, tz] = match.centroid;
  const maxDist = match.maxDistM ?? 20;
  const addrFilter = match.address?.trim().toLowerCase();
  const nameFilter = match.name?.trim().toLowerCase();

  let bestIdx = -1;
  let bestDist = Infinity;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const [cx, cz] = getBuildingCentroid(b);
    const d = Math.hypot(cx - tx, cz - tz);
    if (d > maxDist) continue;
    if (addrFilter && !(b.ad ?? '').toLowerCase().includes(addrFilter)) continue;
    if (nameFilter && !(b.n ?? '').toLowerCase().includes(nameFilter)) continue;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }

  return bestIdx;
}

export function normalizeOverrideToPatch(
  ov: VerifiedBusinessOverrideFields
): Partial<BuildingData> {
  const patch: Partial<BuildingData> = {};
  const n = ov.n ?? ov.name;
  const br = ov.br ?? ov.brand;
  const bk = ov.bk ?? ov.kind;

  if (n !== undefined) patch.n = n;
  if (br !== undefined) patch.br = br;
  if (bk !== undefined) patch.bk = bk;
  if (ov.h !== undefined) {
    patch.h = ov.h;
  } else if (ov.floors !== undefined) {
    patch.h = Math.round((ov.floors * 3.4 + 1.4) * 10) / 10;
  }
  if (ov.a !== undefined) patch.a = ov.a;
  if (ov.c !== undefined) patch.c = ov.c;
  if (ov.f !== undefined) {
    patch.f = ov.f;
  } else if (ov.facing !== undefined) {
    patch.f = Math.round(facingToRadians(ov.facing) * 1000) / 1000;
  }
  if (ov.ad !== undefined) patch.ad = ov.ad;
  if (ov.wc !== undefined) patch.wc = ov.wc;
  if (ov.rc !== undefined) patch.rc = ov.rc;
  if (ov.tn !== undefined) patch.tn = ov.tn;

  return patch;
}

/**
 * Applies hand-verified Street View business overrides deterministically on top of raw city data.
 * Never mutates the raw imported JSON array in place; returns a merged RevereCityData object.
 */
export function applyVerifiedBusinessOverrides(
  baseCity: RevereCityData,
  overridesFile: VerifiedBusinessesFile
): RevereCityData {
  const entries = Object.entries(overridesFile?.records ?? {});
  if (entries.length === 0) return baseCity;

  const buildings = baseCity.buildings.slice();
  const wrongNames = new Set<string | undefined>();
  for (const [id, rec] of entries) {
    const idx = findMatchingBuildingIndex(buildings, rec.match);
    if (idx < 0) {
      if (typeof console !== 'undefined') {
        console.warn(`[verified-businesses] Unmatched override record "${id}" near`, rec.match.centroid);
      }
      continue;
    }
    const patch = normalizeOverrideToPatch(rec.override);
    if (rec.former) {
      const { n: oldName, br: _brand, bk: _kind, ...rest } = buildings[idx];
      wrongNames.add(oldName);
      buildings[idx] = rest;
    }
    buildings[idx] = { ...buildings[idx], ...patch };
    if (rec.noName) {
      const { n: name, br: _brand, bk: _kind, ...plain } = buildings[idx];
      wrongNames.add(name);
      buildings[idx] = plain;
    }
    if (!rec.movedFrom) continue;
    const from = findMatchingBuildingIndex(buildings, { centroid: rec.movedFrom, maxDistM: 2 });
    if (from >= 0 && from !== idx) {
      const { n: _name, br: _brand, bk: _kind, ...plain } = buildings[from];
      buildings[from] = plain;
    }
  }

  return {
    ...baseCity,
    buildings,
    pois: baseCity.pois.filter((p) => !wrongNames.has(p.name)),
  };
}
