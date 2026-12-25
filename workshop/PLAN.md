# Where the big update stands, and how to go on

Written December 25, 2026, 04:25. **The update is finished on `feat/multiplayer` and waits for the owner's yes.** Everything in the
old plan is done. Read `workshop/BRIEF.md` for the game, the rules and the tools. This branch (`mp/workshop`) only holds these notes and
tools. It is never merged into the game.

## The owner

He plays on an iPhone, writes short messages, and wants short, plain answers. **Never merge or push to `main`** (that is the live game)
before he says so. Money in the game is play credit only.

## What is on feat/multiplayer

All `mp/*` branches, the live version as of December 25, 00:57 (`main` at 47b7438), and:

- Traffic: a timetable for the newest streets and bridges, cars that give way to players, a more careful autopilot.
- The tutorial he asked for: a pickup game against Dom at Hill Park (`src/game/tutorial.ts`, `src/data/firstGame.ts`, `Challenger` in
  `src/game/parkWords.ts`). The singer and everything only she needed are gone.
- The clock at the top (from `main`) is shared by everyone in a room.

All 17 `verify:` checks pass here, and all checks pass on GitHub for fe01a99, Safari's engine included. On a phone it costs the
same memory as the live version and draws fewer triangles.

The private page to try it: https://claude.ai/artifact/GGqhcMtJzkLRQcaRYWHXBo (slug 7baf3fbe-0ecc-40e3-b843-70df3ccc39da). After changes: pack it
again with `preview.py`, and publish only the files that changed (usually `assets/index.js`, `assets/index.css`, `index.html`) with `publish_files`.

## Left

1. **He says yes to going live.** Then: merge the newest `origin/main` into `feat/multiplayer`, run `npm run plan:traffic` if streets, lights or
   stop signs changed, run the checks, and merge into `main`.
2. **He sets up the free room server** (`server/README.md`, about five minutes, needs `main` to have it). Then its address goes into
   `src/net/server.ts`. Until then the Friends app says that playing together is coming.
3. The slow picture comparison with the live version (`[compare]`) had not finished on GitHub after 55 minutes, and it stops at 60. Pictures taken here
   by day and at night look like the live version. Find out why it takes so long before asking for it again.
4. Not tried: a real iPhone, two real phones in one room, and what five friends at once cost a phone.
5. Ideas, only if he wants them: the drive to Hill Park takes about three minutes (1.7 miles); a pickup, a cheap small car or a limousine.

## Tools that are new

`tut.py` plays the new tutorial (phone, landscape, wide), `pair.py` two friends with a ride and a game for money, `film.py` the first minute
of a new player, `ap-debug.mjs` the autopilot check with `DBG=1` (every touch) and `TRACE=from,to --trip=a:b` (copy it into `scripts/`).
