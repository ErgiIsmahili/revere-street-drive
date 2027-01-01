#!/usr/bin/env node
/**
 * Fast (<1s) monotonicity, lock-immutability, and spatial-invariant gate for Revere Street Drive.
 *
 * Usage:
 *   npm run verify:city
 *   npm run verify:city -- --verbose
 *   npm run verify:city -- --update-baseline
 *   npm run verify:city -- --allow-unlock=281-broadway-city-hall
 *   npm run verify:city -- --allow-brand-change
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const CITY_PATH = path.join(ROOT, 'src/data/revere-city.json');
const OVERRIDES_PATH = path.join(ROOT, 'src/data/verified-businesses.json');
const BRANDS_TS_PATH = path.join(ROOT, 'src/data/brandStyles.ts');
const BASELINE_PATH = path.join(ROOT, 'tests/city-baseline.json');

const GENERIC_ARCHITECTURAL_BRANDS = new Set(['bank', 'church', 'civic', 'convenient', 'school']);
const VALID_SOURCES = new Set(['streetview', 'mapillary', 'aerial', 'field', 'osm-audit']);

const CARDINAL_FACING_RAD = {
  south: 0,
  southeast: Math.PI * 0.25,
  east: Math.PI * 0.5,
  northeast: Math.PI * 0.75,
  north: Math.PI,
  northwest: -Math.PI * 0.75,
  west: -Math.PI * 0.5,
  southwest: -Math.PI * 0.25,
};

function parseArgs(argv) {
  const opts = {
    verbose: false,
    updateBaseline: false,
    allowBrandChange: false,
    skipGit: false,
    allowUnlock: new Set(),
  };
  for (const arg of argv) {
    if (arg === '--verbose' || arg === '-v') opts.verbose = true;
    else if (arg === '--update-baseline') opts.updateBaseline = true;
    else if (arg === '--allow-brand-change') opts.allowBrandChange = true;
    else if (arg === '--skip-git') opts.skipGit = true;
    else if (arg.startsWith('--allow-unlock=')) {
      for (const id of arg.slice('--allow-unlock='.length).split(',')) {
        const trimmed = id.trim();
        if (trimmed) opts.allowUnlock.add(trimmed);
      }
    }
  }
  return opts;
}

function getCentroid(b) {
  if (Array.isArray(b.ob) && b.ob.length >= 2) {
    return [b.ob[0], b.ob[1]];
  }
  const pts = b.p || [];
  if (pts.length === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  for (const [x, z] of pts) {
    sx += x;
    sz += z;
  }
  return [sx / pts.length, sz / pts.length];
}

function normalizeOverride(ov) {
  const patch = {};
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
    const rad = typeof ov.facing === 'number' ? ov.facing : CARDINAL_FACING_RAD[ov.facing];
    if (Number.isFinite(rad)) patch.f = Math.round(rad * 1000) / 1000;
  }
  if (ov.ad !== undefined) patch.ad = ov.ad;
  if (ov.wc !== undefined) patch.wc = ov.wc;
  if (ov.rc !== undefined) patch.rc = ov.rc;
  if (ov.tn !== undefined) patch.tn = ov.tn;
  return patch;
}

function loadGitJson(relPath) {
  try {
    const raw = execFileSync('git', ['show', `HEAD:${relPath}`], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function parseBrandStyleKeys() {
  const ts = fs.readFileSync(BRANDS_TS_PATH, 'utf8');
  const m = ts.match(/(?:export\s+)?const BRAND_STYLES:\s*Record<string,\s*BrandStyle>\s*=\s*\{([\s\S]*?)\n\};/);
  if (!m) {
    throw new Error(`Could not parse BRAND_STYLES from ${path.relative(ROOT, BRANDS_TS_PATH)}`);
  }
  const keys = new Set(GENERIC_ARCHITECTURAL_BRANDS);
  const re = /^\s{2}([a-zA-Z0-9_]+):\s*\{/gm;
  let match;
  while ((match = re.exec(m[1])) !== null) {
    keys.add(match[1]);
  }
  return keys;
}

function buildRoadIndex(roads) {
  const byName = new Map();
  for (const r of roads) {
    const key = (r.n || '').trim().toLowerCase();
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(r.p);
  }
  return byName;
}

function extractStreetName(ad, roadIndex) {
  if (!ad) return null;
  const trimmed = ad.trim().toLowerCase();
  const stripped = trimmed.replace(/^[0-9a-z;/-]+\s+/i, '').trim();
  if (roadIndex.has(stripped)) return stripped;
  if (roadIndex.has(trimmed)) return trimmed;
  return null;
}

function nearestVecToPolylines(cx, cz, polylines) {
  let bestD = Infinity;
  let bestVx = 0;
  let bestVz = 0;
  for (const pts of polylines) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz;
      if (l2 < 1e-4) continue;
      let t = ((cx - ax) * dx + (cz - az) * dz) / l2;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = ax + t * dx;
      const pz = az + t * dz;
      const vx = px - cx;
      const vz = pz - cz;
      const d = Math.hypot(vx, vz);
      if (d < bestD) {
        bestD = d;
        bestVx = vx;
        bestVz = vz;
      }
    }
  }
  return { dist: bestD, vx: bestVx, vz: bestVz };
}

function main() {
  const t0 = performance.now();
  const opts = parseArgs(process.argv.slice(2));
  const errors = [];
  const warnings = [];

  const rawCity = JSON.parse(fs.readFileSync(CITY_PATH, 'utf8'));
  const overridesFile = JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8'));
  const baseline = fs.existsSync(BASELINE_PATH)
    ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
    : null;
  const validBrands = parseBrandStyleKeys();

  const rawBuildings = rawCity.buildings || [];
  const buildings = rawBuildings.map((b) => ({ ...b }));
  const centroids = buildings.map(getCentroid);

  // 1. Validate and apply verified-businesses.json overrides
  if (overridesFile.version !== 1 || typeof overridesFile.records !== 'object') {
    errors.push('src/data/verified-businesses.json must have version: 1 and a records object.');
  }

  const records = overridesFile.records || {};
  const overriddenBuildingIndices = new Map(); // idx -> recordId
  let lockedCount = 0;

  for (const [id, rec] of Object.entries(records)) {
    if (typeof rec.locked !== 'boolean') {
      errors.push(`verified-businesses[${id}]: missing boolean "locked".`);
    } else if (rec.locked) {
      lockedCount++;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.verifiedAt || '')) {
      errors.push(`verified-businesses[${id}]: invalid "verifiedAt" (expected YYYY-MM-DD).`);
    }
    if (!VALID_SOURCES.has(rec.source)) {
      errors.push(`verified-businesses[${id}]: invalid "source" (${rec.source}).`);
    }
    if (!rec.corridor || typeof rec.corridor !== 'string') {
      errors.push(`verified-businesses[${id}]: missing "corridor".`);
    }
    if (
      !rec.match ||
      !Array.isArray(rec.match.centroid) ||
      rec.match.centroid.length !== 2 ||
      !Number.isFinite(rec.match.centroid[0]) ||
      !Number.isFinite(rec.match.centroid[1])
    ) {
      errors.push(`verified-businesses[${id}]: match.centroid must be [x, z].`);
      continue;
    }
    if (!rec.override || typeof rec.override !== 'object' || Object.keys(rec.override).length === 0) {
      errors.push(`verified-businesses[${id}]: override must be a non-empty object.`);
      continue;
    }
    if (
      rec.override.facing !== undefined &&
      typeof rec.override.facing !== 'number' &&
      !(rec.override.facing in CARDINAL_FACING_RAD)
    ) {
      errors.push(`verified-businesses[${id}]: invalid facing "${rec.override.facing}".`);
    }

    const [tx, tz] = rec.match.centroid;
    const maxDist = rec.match.maxDistM ?? 20;
    const addrFilter = rec.match.address?.trim().toLowerCase();
    const nameFilter = rec.match.name?.trim().toLowerCase();

    const matches = [];
    for (let i = 0; i < buildings.length; i++) {
      const [cx, cz] = centroids[i];
      const d = Math.hypot(cx - tx, cz - tz);
      if (d > maxDist) continue;
      if (addrFilter && !(buildings[i].ad || '').toLowerCase().includes(addrFilter)) continue;
      if (nameFilter && !(buildings[i].n || '').toLowerCase().includes(nameFilter)) continue;
      matches.push({ idx: i, dist: d });
    }
    matches.sort((a, b) => a.dist - b.dist);

    if (matches.length === 0) {
      errors.push(
        `verified-businesses[${id}]: matched 0 buildings near (${tx}, ${tz}) within ${maxDist}m` +
          (addrFilter ? ` addr~"${addrFilter}"` : '')
      );
      continue;
    }
    if (matches.length > 1 && matches[1].dist - matches[0].dist < 1.5) {
      errors.push(
        `verified-businesses[${id}]: ambiguous match between building #${matches[0].idx} (${matches[0].dist.toFixed(1)}m) and #${matches[1].idx} (${matches[1].dist.toFixed(1)}m). Tighten centroid/maxDistM.`
      );
      continue;
    }

    const targetIdx = matches[0].idx;
    if (overriddenBuildingIndices.has(targetIdx)) {
      errors.push(
        `verified-businesses[${id}]: targets same building #${targetIdx} as "${overriddenBuildingIndices.get(targetIdx)}".`
      );
      continue;
    }
    overriddenBuildingIndices.set(targetIdx, id);
    buildings[targetIdx] = { ...buildings[targetIdx], ...normalizeOverride(rec.override) };
  }

  // 2. Git HEAD immutability checks (locked records + branded buildings)
  if (!opts.skipGit) {
    const headOverrides = loadGitJson('src/data/verified-businesses.json');
    if (headOverrides && headOverrides.records) {
      for (const [id, prev] of Object.entries(headOverrides.records)) {
        if (!prev.locked) continue;
        if (opts.allowUnlock.has(id)) {
          warnings.push(`Allowed unlock/edit on locked record "${id}" via --allow-unlock.`);
          continue;
        }
        const curr = records[id];
        if (!curr) {
          errors.push(
            `LOCK VIOLATION: locked record "${id}" was deleted from verified-businesses.json. Pass --allow-unlock=${id} only if explicitly requested.`
          );
          continue;
        }
        if (!curr.locked) {
          errors.push(
            `LOCK VIOLATION: locked record "${id}" was unlocked (locked: false). Pass --allow-unlock=${id} only if explicitly requested.`
          );
        }
        if (
          JSON.stringify(prev.match) !== JSON.stringify(curr.match) ||
          JSON.stringify(prev.override) !== JSON.stringify(curr.override)
        ) {
          errors.push(
            `LOCK VIOLATION: locked record "${id}" had its match or override modified. Pass --allow-unlock=${id} only if explicitly requested.`
          );
        }
      }
    }

    const headCity = loadGitJson('src/data/revere-city.json');
    if (headCity && Array.isArray(headCity.buildings)) {
      // Build spatial bucket index of current merged buildings for O(1) lookup by centroid
      const CELL = 25;
      const grid = new Map();
      for (let i = 0; i < buildings.length; i++) {
        const [cx, cz] = centroids[i];
        const key = `${Math.floor(cx / CELL)},${Math.floor(cz / CELL)}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(i);
      }

      const lostBrands = [];
      const changedBrands = [];
      for (const hb of headCity.buildings) {
        if (!hb.br) continue;
        const [hx, hz] = getCentroid(hb);
        const gx = Math.floor(hx / CELL);
        const gz = Math.floor(hz / CELL);
        let bestIdx = -1;
        let bestD = 8.0;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const bucket = grid.get(`${gx + dx},${gz + dz}`);
            if (!bucket) continue;
            for (const idx of bucket) {
              const [cx, cz] = centroids[idx];
              const d = Math.hypot(cx - hx, cz - hz);
              if (d < bestD) {
                bestD = d;
                bestIdx = idx;
              }
            }
          }
        }
        if (bestIdx < 0) {
          lostBrands.push(`${hb.ad || '(no addr)'} [${hb.br}] near (${hx.toFixed(1)}, ${hz.toFixed(1)})`);
        } else {
          const cb = buildings[bestIdx];
          if (!cb.br) {
            lostBrands.push(`${hb.ad || '(no addr)'} [${hb.br} -> removed]`);
          } else if (cb.br !== hb.br && !overriddenBuildingIndices.has(bestIdx)) {
            changedBrands.push(`${hb.ad || '(no addr)'} [${hb.br} -> ${cb.br}]`);
          }
        }
      }

      if (lostBrands.length > 0 && !opts.allowBrandChange) {
        errors.push(
          `BRAND REGRESSION: ${lostBrands.length} previously branded building(s) lost their brand vs HEAD: ${lostBrands.slice(0, 5).join('; ')}`
        );
      }
      if (changedBrands.length > 0 && !opts.allowBrandChange) {
        errors.push(
          `BRAND MUTATION: ${changedBrands.length} branded building(s) changed brand outside verified-businesses.json: ${changedBrands.slice(0, 5).join('; ')} (record intentional fixes in verified-businesses.json or pass --allow-brand-change).`
        );
      }
    }
  }

  // 3. Structural, brand, height, tenant & facing invariants on merged city
  const roadIndex = buildRoadIndex(rawCity.roads || []);
  let brandedCount = 0;
  let namedCount = 0;
  let multiTenantCount = 0;
  let tenantBayCount = 0;
  const facingMisaligned = [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.br) brandedCount++;
    if (b.n) namedCount++;

    // Height bounds
    if (typeof b.h !== 'number' || !Number.isFinite(b.h) || b.h < 2.2 || b.h > 65.0) {
      errors.push(`Building #${i} (${b.ad || b.n || 'unnamed'}): invalid height h=${b.h} (expected 2.2..65.0m).`);
    }

    // Polygon validity
    if (!Array.isArray(b.p) || b.p.length < 3) {
      errors.push(`Building #${i} (${b.ad || 'unnamed'}): polygon p must have >= 3 vertices.`);
    } else {
      for (const pt of b.p) {
        if (!Array.isArray(pt) || pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
          errors.push(`Building #${i}: non-finite polygon vertex.`);
          break;
        }
      }
    }

    // Facing finiteness
    if (b.f !== undefined && (typeof b.f !== 'number' || !Number.isFinite(b.f))) {
      errors.push(`Building #${i} (${b.ad || 'unnamed'}): non-finite facing angle f=${b.f}.`);
    }

    // Brand key validity
    if (b.br && !validBrands.has(b.br)) {
      errors.push(`Building #${i} (${b.ad || b.n || 'unnamed'}): unknown brand key "${b.br}" not in BRAND_STYLES.`);
    }

    // Multi-tenant checks
    if (Array.isArray(b.tn) && b.tn.length > 0) {
      multiTenantCount++;
      tenantBayCount += b.tn.length;
      for (let t = 0; t < b.tn.length; t++) {
        const tn = b.tn[t];
        if (!tn.n || !Number.isFinite(tn.x) || !Number.isFinite(tn.z)) {
          errors.push(`Building #${i} (${b.ad || 'unnamed'}): invalid tenant entry #${t}.`);
        }
        if (tn.br && !validBrands.has(tn.br)) {
          errors.push(`Building #${i} (${b.ad || 'unnamed'}) tenant "${tn.n}": unknown brand key "${tn.br}".`);
        }
        for (let u = t + 1; u < b.tn.length; u++) {
          const other = b.tn[u];
          const d = Math.hypot(tn.x - other.x, tn.z - other.z);
          if (d < 2.0) {
            errors.push(
              `Building #${i} (${b.ad || 'unnamed'}): overlapping tenant portals "${tn.n}" & "${other.n}" (${d.toFixed(2)}m apart).`
            );
          }
        }
      }
    }

    // Storefront facing vs named street check (for branded buildings)
    if (b.br && typeof b.f === 'number' && Number.isFinite(b.f)) {
      const street = extractStreetName(b.ad, roadIndex);
      if (street) {
        const [cx, cz] = centroids[i];
        const { dist, vx, vz } = nearestVecToPolylines(cx, cz, roadIndex.get(street));
        if (dist >= 1.0 && dist <= 90.0) {
          const fx = Math.sin(b.f);
          const fz = Math.cos(b.f);
          const dot = (fx * vx + fz * vz) / dist;
          if (dot < -0.2) {
            facingMisaligned.push({
              idx: i,
              ad: b.ad,
              br: b.br,
              n: b.n || '',
              dot: Number(dot.toFixed(2)),
              dist: Number(dist.toFixed(1)),
            });
          }
        }
      }
    }
  }

  // 4. Compare against monotonic baseline ratchet (tests/city-baseline.json)
  const stats = {
    totalBuildings: buildings.length,
    brandedBuildings: brandedCount,
    namedBuildings: namedCount,
    multiTenantBuildings: multiTenantCount,
    tenantBays: tenantBayCount,
    lockedOverrides: lockedCount,
    facingMisalignedBranded: facingMisaligned.length,
  };

  if (opts.updateBaseline) {
    const nextBaseline = {
      description: 'Monotonic quality ratchet enforced by npm run verify:city. Update only after intentional improvements.',
      updatedAt: new Date().toISOString().slice(0, 10),
      minTotalBuildings: stats.totalBuildings,
      minBrandedBuildings: stats.brandedBuildings,
      minNamedBuildings: stats.namedBuildings,
      minMultiTenantBuildings: stats.multiTenantBuildings,
      minTenantBays: stats.tenantBays,
      minLockedOverrides: stats.lockedOverrides,
      maxFacingMisalignedBranded: stats.facingMisalignedBranded,
    };
    fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(nextBaseline, null, 2) + '\n');
    console.log(`Updated ${path.relative(ROOT, BASELINE_PATH)}.`);
  } else if (baseline) {
    if (stats.totalBuildings < baseline.minTotalBuildings) {
      errors.push(`Total buildings regressed: ${stats.totalBuildings} < baseline ${baseline.minTotalBuildings}.`);
    }
    if (stats.brandedBuildings < baseline.minBrandedBuildings) {
      errors.push(`Branded buildings regressed: ${stats.brandedBuildings} < baseline ${baseline.minBrandedBuildings}.`);
    }
    if (stats.namedBuildings < baseline.minNamedBuildings) {
      errors.push(`Named buildings regressed: ${stats.namedBuildings} < baseline ${baseline.minNamedBuildings}.`);
    }
    if (stats.multiTenantBuildings < baseline.minMultiTenantBuildings) {
      errors.push(`Multi-tenant plazas regressed: ${stats.multiTenantBuildings} < baseline ${baseline.minMultiTenantBuildings}.`);
    }
    if (stats.tenantBays < baseline.minTenantBays) {
      errors.push(`Tenant bays regressed: ${stats.tenantBays} < baseline ${baseline.minTenantBays}.`);
    }
    if (stats.lockedOverrides < baseline.minLockedOverrides && opts.allowUnlock.size === 0) {
      errors.push(`Locked overrides regressed: ${stats.lockedOverrides} < baseline ${baseline.minLockedOverrides}.`);
    }
    if (stats.facingMisalignedBranded > baseline.maxFacingMisalignedBranded) {
      errors.push(
        `Facing regression: ${stats.facingMisalignedBranded} branded buildings face away from their named street (ratchet ceiling: ${baseline.maxFacingMisalignedBranded}). Run with --verbose to inspect.`
      );
    }
  }

  if (facingMisaligned.length > 0) {
    warnings.push(
      `${facingMisaligned.length} branded building(s) face away from their named street (ratchet ceiling: ${baseline?.maxFacingMisalignedBranded ?? facingMisaligned.length}).`
    );
  }

  const elapsedMs = Math.round(performance.now() - t0);
  console.log(
    `verify:city (${elapsedMs}ms) | buildings=${stats.totalBuildings} branded=${stats.brandedBuildings} named=${stats.namedBuildings} plazas=${stats.multiTenantBuildings} (${stats.tenantBays} bays) locked=${stats.lockedOverrides} facingOutliers=${stats.facingMisalignedBranded}`
  );

  for (const w of warnings) {
    console.log(`  WARN: ${w}`);
  }
  if (opts.verbose && facingMisaligned.length > 0) {
    console.log('  Facing outliers (dot < -0.2 against named street):');
    for (const f of facingMisaligned) {
      console.log(`    - #${f.idx} ${f.ad} (${f.n || f.br}) dot=${f.dot} dist=${f.dist}m`);
    }
  }

  if (errors.length > 0) {
    console.error(`\nverify:city FAILED with ${errors.length} error(s):`);
    for (const e of errors) {
      console.error(`  ✗ ${e}`);
    }
    process.exit(1);
  }

  console.log('verify:city PASSED');
}

main();
