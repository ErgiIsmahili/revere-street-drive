import type { BuildingData, RevereCityData } from './revereCity';
import sitesFile from './schoolSites.json';

export interface SchoolSite {
  name: string;
  /** Where the building is in the city data. */
  at: [number, number];
  /** The school's own frame, see the note in schoolSites.json. */
  origin: [number, number];
  angle: number;
  h: number;
  outline?: [number, number][];
}

export const SCHOOL_SITES = (sitesFile as unknown as { sites: Record<string, SchoolSite> }).sites;

/** Local (u, v) of a school to the map. */
export function schoolToWorld(site: SchoolSite, u: number, v: number): [number, number] {
  const a = (site.angle * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [site.origin[0] + u * c - v * s, site.origin[1] + u * s + v * c];
}

/**
 * Marks the schools modelled in `src/game/schoolBuildings.ts` and gives the made-up ones their real outline.
 * The raw city data is not touched.
 */
export function applySchoolSites(city: RevereCityData): RevereCityData {
  const buildings = city.buildings.slice();
  for (const [key, site] of Object.entries(SCHOOL_SITES)) {
    let best = -1;
    let bestDist = 12;
    buildings.forEach((b: BuildingData, i: number) => {
      if (b.bk !== 'school' || b.n !== site.name) return;
      const n = b.p.length;
      const x = b.ob ? b.ob[0] : b.p.reduce((t, p) => t + p[0], 0) / n;
      const z = b.ob ? b.ob[1] : b.p.reduce((t, p) => t + p[1], 0) / n;
      const d = Math.hypot(x - site.at[0], z - site.at[1]);
      if (d < bestDist) [best, bestDist] = [i, d];
    });
    if (best < 0) continue;
    const patch: Partial<BuildingData> = { sc: key, h: site.h };
    if (site.outline) {
      patch.p = site.outline.map(([u, v]) => {
        const [x, z] = schoolToWorld(site, u, v);
        return [Math.round(x * 10) / 10, Math.round(z * 10) / 10];
      });
    }
    buildings[best] = { ...buildings[best], ...patch };
  }
  return { ...city, buildings };
}
