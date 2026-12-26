# AGENTS.md — Revere Street Drive Guardrails

Keep changes monotonic: every Street View fix should permanently stick without silently overwriting prior work or wasting tokens.

## 1. Scope Context Before Reading (Token Discipline)
- **Never** read all of `src/data/revere-city.json` (2.9 MB) or all of `src/data/verified-businesses.json` up front. Query or grep only the specific address/corridor you are editing.
- For Street View parity tasks, read `docs/revere-parity-ledger.md` first and work strictly off `needs-fix` or `unverified` entries; treat `verified` items as read-only.

## 2. Protect Verified Street View Fixes (Immutability Contract)
- `src/data/revere-city.json` is the base GIS/OSM layer. Hand-verified real-world fixes belong in `src/data/verified-businesses.json` (applied deterministically at load time by `src/data/verifiedOverrides.ts`).
- **Never** delete, unlock, or modify a `"locked": true` record in `src/data/verified-businesses.json`, and **never** strip or mutate an existing `br` brand in `src/data/revere-city.json`, unless the user explicitly names that specific address to revise.
- When recording a new Street View fix:
  1. Add a record to `src/data/verified-businesses.json` with `"locked": true`, exact `match.centroid`, `corridor`, `source`, and concise `notes`.
  2. Update `docs/revere-parity-ledger.md`.
  3. If counts improved or facing outliers decreased, tighten `tests/city-baseline.json` with `npm run verify:city -- --update-baseline`.

## 3. Mandatory Fast Gate (Every Edit)
Before declaring work complete or committing, always run:
```bash
npx tsc --noEmit && npm run verify:city
```
- `npm run verify:city` runs in <1s and enforces lock immutability vs `HEAD`, brand/name monotonicity, `BRAND_STYLES` key validity, height/polygon/tenant invariants, and the storefront facing ratchet.
- After changing streets, outlines, `houseSpecs.json`, `blockSpecs.json` or how houses are drawn, also run `npm run verify:houses` (20 s): nothing a building is made of may stand in the street. If it fails, run `npm run fit:houses` (about 80 s) and commit `src/data/streetRoom.json`.
- Only use `--allow-unlock=<id>` or `--allow-brand-change` when the user explicitly asked to revise that exact address.

## 4. Scoped Visual Regression Gate (Visual / Corridor Changes)
Skip Playwright captures for non-visual code edits. When editing shaders, lighting, `cityBuilder.ts`, `brandBuildings.ts`, `heroLandmarks.ts`, or a verified corridor's layout:
```bash
npm run build
npm run verify:visual -- --corridor <corridor>   # or --anchor <id>
```
- Run the full suite (`npm run verify:visual`) only for global rendering/shader/`cityBuilder.ts` changes.
- `verify:visual` runs local pixel diffs first; **only** open/inspect screenshots (`tests/golden-actual/` & `tests/golden-diff/`) for anchors that fail their threshold.
- If a failure is a regression, fix it before committing. If it is an intentional visual improvement, refresh only the affected baseline(s):
  ```bash
  npm run verify:visual -- --update --anchor <id>
  ```

## 5. Scoped Commits
- Keep commits scoped by corridor or subsystem (e.g., `feat(broadway): ...`, `fix(northgate): ...`, `feat(graphics): ...`) so any visual regression is easy to `git bisect` or revert without losing unrelated Street View fixes.

## 6. Going Online, and Tests on GitHub
- The game is online at https://revere-street-drive.ergi-ismahili.workers.dev. Cloudflare builds `main` after every push and puts it online within about two minutes (`wrangler.jsonc`, `server/README.md`), whether or not GitHub's tests have passed. So test **before** merging into `main`.
- **While the repository is public,** GitHub runs its tests on every push. Read their result before merging.
- **Once it is private,** they no longer start by themselves, because only about 2,000 minutes a month are free and a full run takes 70. They have to be asked for:
  - Run the `verify:` scripts that fit the change on your own machine first.
  - Put `[test]` into the message of the last commit on the branch, and merge only when that run has passed. There is room for about 30 a month, so ask once, when the branch is finished.
  - Only text changed? Then no run is needed.
  - If the free minutes are used up, say so to the user instead of merging untested.
- The words for single jobs (`[server]`, `[live]`, `[spots]`, `[visual]`, ...) are at the top of `.github/workflows/checks.yml`.
- Cloudflare's free builds are limited too (3,000 minutes a month): merge finished branches, not every small step.
