# Revere Street View Parity Ledger

Living state machine tracking real-world Street View accuracy across Revere corridors.
Agents work strictly off `needs-fix` and `unverified` entries and treat `verified` entries (backed by `locked: true` in `src/data/verified-businesses.json`) as read-only unless explicitly asked to revise an address.

## Corridor Status

| Corridor Slug | Area | Status | Golden Anchor(s) | Locked Overrides | Notes |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `broadway` | Broadway Civic Center & Downtown | `needs-fix` | `broadway-city-hall` | 3 | City Hall, Fire HQ, Volare locked; Santander (330 Broadway) & Murray's Tavern (118;122 Broadway) facing vectors need verification. |
| `northgate` | Squire Rd / Northgate Shopping Center | `needs-fix` | `northgate-squire-rd` | 6 | Core Northgate outparcels locked (McDonald's, Taco Bell, Popeyes, Market Basket, IHOP, Wendy's); Sunoco (15 Squire Rd) & Speedway (630 Squire Rd) facing vectors need audit. |
| `shirley-ave` | Shirley Avenue Commercial Strip | `unverified` | `shirley-ave` | 1 | Esquite locked; remaining storefronts, awnings & heights pending Street View pass. |
| `wonderland` | Wonderland Plaza · Ocean Ave · Blue Line | `verified` | `wonderland-plaza` | 2 | State Police Troop A-5 & SpringHill Suites locked; skybridge, clock & Dryft plaza anchored. |
| `revere-beach` | Revere Beach Blvd · Oak Island | `needs-fix` | `revere-beach-blvd`, `kellys-oak-island` | 1 | Kelly's locked, but its `f` facing angle points away from Revere Beach Blvd (`dot=-0.63`) — confirm storefront orientation vs Street View. |
| `beach-st` | Beach Street & Civic Core | `unverified` | — | 1 | Public Library locked; residential triple-deckers & churches pending corridor anchor. |
| `vfw-everett` | VFW Pkwy / Everett St / Bell Circle | `unverified` | — | 0 | Pizza Hut (5 Everett St) & Rodeway Inn (309 American Legion Hwy) flagged for facing mismatch. |
| `beachmont` | Beachmont · Short Beach · Bennington St | `unverified` | — | 0 | Pending Street View pass & golden anchor. |
| `point-of-pines` | Point of Pines · Lynnway | `unverified` | — | 0 | Pending Street View pass & golden anchor. |

---

## Active `needs-fix` Queue

Items surfaced by `npm run verify:city -- --verbose` (branded storefronts whose `f` vector currently points away from their named street, `dot < -0.2`) or user Street View notes:

| Address | Building / Brand | Corridor | Discrepancy | State |
| :--- | :--- | :--- | :--- | :--- |
| `410 Revere Beach Boulevard` | Kelly's Roast Beef (`kellys`) | `revere-beach` | Facing angle `f=-1.19` points away from Revere Beach Blvd (`dot=-0.63`); verify marquee/walk-up counter orientation against Street View. | `needs-fix` |
| `330 Broadway` | Santander Bank (`santander`) | `broadway` | Facing vector points away from Broadway (`dot=-0.44`); verify entrance wall and story count. | `needs-fix` |
| `118;122 Broadway` | Murray's Tavern (`murrays`) | `broadway` | Facing vector points away from Broadway (`dot=-0.68`); verify frontage & signage. | `needs-fix` |
| `15 Squire Road` | Sunoco (`sunoco`) | `northgate` | Facing vector points away from Squire Rd (`dot=-0.84`); verify canopy & store orientation. | `needs-fix` |
| `630 Squire Road` | Speedway (`speedway`) | `northgate` | Facing vector points away from Squire Rd (`dot=-0.87`); verify store orientation. | `needs-fix` |
| `309 American Legion Highway` | Rodeway Inn (`rodeway`) | `vfw-everett` | Facing vector inverted (`dot=-1.0`) vs American Legion Hwy. | `needs-fix` |
| `5 Everett Street` | Pizza Hut (`pizzahut`) | `vfw-everett` | Facing vector points away from Everett St (`dot=-0.69`). | `needs-fix` |
| `154 Bradstreet Avenue` | Broad Street Avenue School (`school`) | `beachmont` | Facing vector inverted (`dot=-1.0`) vs Bradstreet Ave. | `needs-fix` |
| `176 Garfield Avenue` | Garfield Elementary / Middle School (`school`) | `unverified` | Facing vector points away from Garfield Ave (`dot=-0.39`). | `needs-fix` |

---

## Workflow for Street View Fixes

1. **Feed an observation** (e.g. *"240 Broadway is 1 story, brick, faces east"*, or drop a reference image in `reference/<corridor>/`).
2. **Apply the fix in `src/data/verified-businesses.json`** with `"locked": true`, exact `match.centroid`, `source`, `corridor`, and `notes` (do not overwrite locked entries unless explicitly requested).
3. **Run fast gate**: `npx tsc --noEmit && npm run verify:city`. If facing outliers or counts improved, tighten the ratchet with `npm run verify:city -- --update-baseline`.
4. **Verify visually (scoped)**: `npm run build && npm run verify:visual -- --corridor <corridor>`. Update the golden PNG (`--update`) once the new frame matches Street View.
5. **Update this ledger**: move the item from `needs-fix` / `unverified` → `verified` with its `verified-businesses.json` record ID and golden anchor ID.
