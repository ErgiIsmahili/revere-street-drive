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

## 6. Going Online, and Local-First Tests
- The game is online at https://revere-street-drive.ergi-ismahili.workers.dev. Cloudflare builds `main` after every push and puts it online within about two minutes (`wrangler.jsonc`, `server/README.md`), whether or not GitHub's tests have passed. So test **locally before** merging into `main`.
- **Tests are local-first:** `.github/workflows/checks.yml` never auto-runs on push (whether public or private). Run tests on your machine first:
  - `npm run verify:fast` (`tsc` + core fast gates in ~50 s, or ~20 s with `-- --no-tsc`)
  - `npm run verify:local -- --changed` (runs `tsc` + `verify:city` + only the `verify:*` suites touched by your diff)
  - `npm run verify:local` (full Node suite matching GitHub's `code` job; add `-- --build --smoke` to also build and smoke-test locally)
- **Opt-in GitHub Actions tags** (only use when you actually need GitHub runners—e.g. Safari/WebKit, live Cloudflare checks, or remote screenshots—since a private repo only gets 2,000 free minutes/month):
  - `[code]` — `tsc`, all Node `verify:*` suites, build & `verify:places` (~12 min, no browser matrix)
  - `[play]`, `[safari]`, `[aim]`, `[gps]` — `code` + only that specific browser job
  - `[test]` — full suite (~88 min; save for major finished branches)
  - `[look]` — quick visual pictures only via `.github/workflows/look.yml` (skips `checks.yml`)
  - Other single jobs (`[server]`, `[live]`, `[spots]`, `[courts]`, `[film]`, `[visual]`, `[compare]`, `[profile]`) are listed at the top of `.github/workflows/checks.yml`.
  - If free GitHub minutes are used up, rely on local tests and tell the user rather than pushing untested.
- Cloudflare's free builds are limited too (3,000 minutes a month): merge finished branches, not every small step.
