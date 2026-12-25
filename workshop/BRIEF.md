# Brief for everyone building the big update of Revere Street Drive

Read this first, then the files it points to, then your own task.

## The game and the update

A 3D driving game of Revere, Massachusetts, in the browser: Three.js r172, TypeScript, Vite, static files only, live
on GitHub Pages. The owner plays it mostly on an iPhone. He drives, walks, takes the Blue Line, and plays
basketball and tennis on real courts. This update adds:

- **Playing together**: 2 to 6 friends in one room, each driving on their own. Join by link or code. No accounts, no
  open chat, quick emotes instead. Cars of players pass through each other. Friends can ride along.
- **Money**: in-game credit only, never bought or cashed out. Earned with rides on the in-game app **Midnight Ride**.
  Bigger cars earn larger fares. Beating the bot pays a little. Between players nothing is created: they only win
  what the other put up. Farming with the autopilot is fine; tips are only for those who drive themselves.
- **Garage as a shop**: vehicles are unlocked by buying them, nothing else. Everybody starts with the Camry and a
  bicycle. New everyday cars, a better bicycle and motorcycle, and **a person visibly riding or driving everything**.
- **Making a character** at the start, and carrying on where you left off.
- **A short tutorial that can be skipped**: one memorable first ride instead of a story mode.
- **The courts**: the old basketball and tennis game modes go away. Instead, as in NBA 2K's MyPark: step on a spot
  to call next, play the bot or a friend, bet if both agree, winner stays on.
- **More cars driving around.**

Quality matters more than speed. The owner looks closely and has already turned down a bicycle and a motorcycle
for looking cheap. What you hand in should look and feel finished, on a phone first.

## Where you work

You have your own copy of the repository and branch, named in your task. Others work on the rest at the same time.

- Work only in your own folder. Commit there, in a few scoped commits (`feat(traffic): ...`), with messages that say
  what changed for players. **Never push, fetch, pull or merge**, and never touch another folder or `main`.
- Keep to the files your task names, plus new files of your own. When you must change a shared file (`main.ts`,
  `index.html`, `style.css`, `context.ts`, `carController.ts` ...), keep the change small and mention it in your report.
  Do not reformat or tidy code you did not need to change: it makes merging harder.
- The machine has 2 cores and 8 GB for about a dozen agents. Do not start agents of your own, do not leave
  anything running, and stop only what you started yourself.
- Nothing can be installed (`npm install`, `pip install` are refused), and the shell reaches only GitHub (public
  repositories, read-only) and package registries that are mostly refused. Do not look for ways around a refusal.
- WebFetch has to be approved by the owner each time, and he may be away, so a call can block you for a long time.
  Prefer WebSearch and what you know. Use WebFetch only for something you cannot do without, once.
- `AGENTS.md` in the repository has the standing rules. The important ones: never read all of
  `src/data/revere-city.json` or `verified-businesses.json`, and never change records with `"locked": true`.
- Another session is editing the schools, `verified-businesses.json`, `verifiedOverrides.ts` and `gpsSearch.ts`. Leave
  those files alone.

## Read before you write

These are the contracts. Several files are still stubs that somebody is filling in right now: write against the
interface, not against what the stub does.

| File | What it is |
|---|---|
| `src/game/context.ts` | `GameContext`, what every feature gets from `main.ts`; `Feature`, `Focus`, `Sky`, `MapDots` |
| `src/game/profile.ts` | the player's save: `me`, `change()`, `earn()`, `spend()`, `owns()`, `unlock()`, `on()` |
| `src/data/vehicles.ts`, `src/data/money.ts` | what can be bought, and what everything pays and costs |
| `src/net/protocol.ts`, `room.ts`, `referee.ts` | players, poses and messages in a room, and the room's own side |
| `src/game/phone.ts` | the phone in the corner; `ctx.phone.add()` makes an app with a page |
| `src/game/hud.ts` | where things go on screen; `ctx.hud.add('side' or 'cards', order, el)` |
| `src/game/dom.ts` | `h()` makes elements (text is always safe), `icon()` draws outline icons, `dollars()` |
| `src/game/riders.ts` | `seatRider(ride, seat, look)` puts a person in or on a vehicle |
| `src/game/otherPlayers.ts` | where friends are drawn |
| `src/game/sportMatch.ts` | what the park and the two sports engines tell each other |
| `src/game/midnightRide.ts`, `tutorial.ts`, `shop.ts`, `intro.ts`, `park.ts` | one feature each |
| `src/game/looks.ts` | the 17 people a player can be, `makeActor()` |
| `src/main.ts` | puts it all together; `simulate(dt)` moves everything, `tick()` also draws |

If a contract cannot do what you need, change it as little as possible, keep what is there working, and say so in
your report.

## Tools, in /home/claude/deps

- **Types**: `npx tsc --noEmit` in your folder, 4 s.
- **Checks**: `npm run verify:city` (always) and the others in `package.json`. Each feature has its own check script,
  such as `scripts/verify-rides.mjs`, which is empty so far. Fill in yours: it bundles the game's TypeScript with
  esbuild and runs it in Node without a browser, as `scripts/verify-gps.mjs` does. Test the logic there (rules,
  money, edge cases, bad input), and keep it under about 30 s. It also runs on GitHub, where only the packages in
  `package.json` exist. Write logic so that it can run without THREE or the DOM where that is natural.
- **`studio.py`**: renders models alone in 4 s, without the city. Best for people, vehicles and anything you build.
  Read its header. Entries go in `.scratch/`, which git ignores.
- **`play.py`**: plays the real game in headless Chrome. Read its header. Loading takes 15 to 30 s and 2 GB, and only
  two copies fit on the machine, so scripts wait for a turn: plan what you want to see, do it in one script, take
  the pictures, close. `g.step(20)` runs the whole game 20 s ahead in a moment, `__revereBench.game()` returns the
  `GameContext`. Models of people and cars load while the game draws, so use `g.run(4000)` before a picture of them.
- **Two players**: `game(folder, pages=2)` loads two games, starts a room server and puts both in one room. `g.live()`
  lets both go on in real time without drawing. It takes both places on the machine, so use it only for what needs
  two players, and test everything else alone or in Node (`src/net/hub.ts` runs there as it is).
- **`build.mjs`** stands in for `vite build`; `play.py` calls it.
- Look at every picture you take with the Read tool, and judge it as the owner would. Fix what looks off, then look
  again. Pictures from this machine are drawn in software at low quality: judge shape, layout and motion, not
  smoothness.

## On screen

- **Phone first**: 390 x 700 upright, then 760 x 360 sideways, then desktop. `g.shot()` with `device='phone'`,
  `'landscape'` and `'wide'`. Touch targets at least 44 px. Text at least 11.5 px; inputs 16 px, or iOS zooms in.
- Upright, the screen is already full: street name and buttons at the top (y 10 to 72), map left and speed right
  (y 92 to 176), GPS directions (y 190 to 258), messages under them, Autopilot (y 508 to 552), steering, phone and
  pedals (y 557 to 664). Put your things in `ctx.hud` or on a phone page, and nothing new directly on the screen
  unless your task says so. Never cover the pedals, the steering or the phone button.
- Use the look that is there: the variables at the top of `src/style.css`, the pieces in `src/styles/phone.css` (`ph-card`,
  `ph-row`, `ph-btn`, `ph-input`, `ph-label`, `ph-note`) and `src/styles/hud.css` (`hud-pill`, `hud-card`). Your own styles go in
  your own file in `src/styles/`, imported by your TypeScript.
- Icons are drawn with `icon()`, not emoji. (Older parts of the game use emoji. Leave those.)
- Words: short, plain and concrete, as on a good phone app. Sentence case. A button says what it does ("Buy for
  $4,500"). No exclamation marks in a row, no jargon, no instructions longer than a line. Where the game speaks as
  Revere people do, keep it dry and warm rather than cartoonish.
- Money is always written with `dollars()`. Names of other players always go in through `h()` as text.
- Keys in use on desktop: W A S D, arrows, Space, Shift, E, Q, R, C, T, M, N, P, F, G, H, U, Tab, Enter, Escape. New
  keys must not clash, must respect `isTyping()` and `isShortcut()` from `inputManager.ts`, and must have a button too.

## Code

- Match the newer files (`context.ts`, `phone.ts`, `profile.ts`, `gps.ts`): small modules, plain names, short functions, doc
  comments that say what something is for in everyday words. Comment on why, not what. No dead code, no
  leftovers from debugging, no options nobody uses.
- It has to run at 60 frames a second on a phone. In code that runs every frame: no allocations in loops, no
  layout reads, no DOM writes unless something changed (`setText()` in `frameSavers.ts`), no per-frame searches through
  all streets or buildings. Few draw calls and small textures: iPhones close the page when memory runs out
  (`phoneMode.ts`). Free what you add when it goes away.
- Files over the limit: models under about 1.5 MB, only downloaded when needed.
- Everything that comes from another player, a link or a save may be wrong or hostile. Check it.
- Three.js: y is up, x is east, z is south, in meters. A heading of 0 looks north (-Z) and grows clockwise.

## When you are done

1. `npx tsc --noEmit`, `npm run verify:city`, your own check and any other check your change could affect all pass.
2. You played it (or rendered it) and looked at the pictures.
3. Everything is committed on your branch, and `git status` is clean.
4. Your last message is a report for the person who merges, at most 40 lines: what works now, which shared files you
   changed and why, contracts you changed, what you could not finish or verify, and anything others must know. Be
   exact about what you tested and what you did not. Include the paths of two or three pictures worth looking at.
