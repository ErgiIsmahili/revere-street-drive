# Where the big update stands, and how to go on

Written December 25, 2026, 00:10. The work was paused because the owner's usage limit was nearly reached; he asked to go on at
2 am. Read `workshop/BRIEF.md` too: it explains the game, the update, the rules and the tools. This branch (`mp/workshop`) only
holds these notes and tools. It is never merged into the game.

## The owner

He plays on an iPhone, writes short messages, and wants short, plain answers. Everything stays on branches: **never merge or push
to `main`** (that is the live game) before he says so. Money in the game is play credit only. He allowed several agents at once,
but watch the usage: few agents at a time, only for work that is really separate. The machine has 2 cores and 8 GB.

## Branches

`feat/multiplayer` (c6c0441) is the merged version. In it, tested together and working: the live version as of Dec 24, 21:50,
bicycle, riders, Garage, Midnight Ride with the old tutorial, character screen and saves, rooms with the Friends app, friends on
the street, tennis, basketball. Played there: the whole tutorial, a paid ride on autopilot, two players in one room, the full
play test (`scripts/smoke.py`, one failure, fixed on mp/intro).

Every `mp/<name>` branch already contains that and goes further. All of them type check. Merge them into `feat/multiplayer` one by
one with `/home/claude/deps/merge.sh <name>` (after `git branch mp/<name> origin/mp/<name>`), newest state of each:

| Branch | State | Left to do |
|---|---|---|
| `mp/tennis` | match, two-player game, faster checks | last check with two pages |
| `mp/hoops` | match, two-player game, `verify:hoops` | a pending block question can swallow a rebound; `made` may be unused; a stale celebration timer |
| `mp/riders` | driver visible from behind the Camry, unmeasured cars | light on people outdoors a touch too strong on white shirts |
| `mp/others` | friends, tags, riding along, `verify:friends` | cost of five friends, final look at night |
| `mp/rooms` | server, Friends app, `verify:rooms`, README for the owner | done apart from a last two-page run |
| `mp/shop` | Garage, settings, money pill | done apart from a last run |
| `mp/bicycle` | finished model | done |
| `mp/motorcycle` | Ducati SuperSport S (CC BY 4.0, evidence in CREDITS.md), leans with its rider | Garage picture, report |
| `mp/cars` | BMW X5 (7 seats) and a Chevy passenger van (8 seats) in the game | look at both in the game by day and night; a pickup, a cheap small car or a stretch limousine only if there is time |
| `mp/intro` | character screen, saves, moving a save, welcome line | the end of the loading film with the Camry |
| `mp/rides` | Midnight Ride, slim card, groups for every vehicle | the tutorial has to be replaced, see below |
| `mp/traffic` | a city full of cars, the same for everyone; lights and stop signs are obeyed | `verify:autopilot`: the autopilot pulls into the denser traffic without looking far enough, at a few corners |
| `mp/park` | referee and money rules tested, first version of the cards and spots worked | the visible part was being split into smaller files after merging; then a whole match against the bot and between friends with the real engines |

`main` moves on because of other sessions (bridges, GPS, shorter checks): merge `origin/main` into `feat/multiplayer` again before the
end. Do not touch `verified-businesses.json`, `verifiedOverrides.ts` or school files yourself.

## New: the tutorial (the owner's words, Dec 24, 23:55)

"I don't love the tutorial instead make it so that I go play pickup at hill park and someone challenges me and I must beat them."

So Ruby the singer goes, with everything only she needed (`FIRST_RIDE`, `MidnightRide.guide`, the show's clock and music, "Play the
first ride again"). Instead, short, skippable, one line of help at a time, everything learned by doing:

1. After the character screen, in the Camry on Shawmut Street: "Hold GAS to drive. Steer with the arrows." Done by driving.
2. "There's a pickup game at Hill Park." The GPS leads to Hill Park Courts (basketball court around x -1693, z 826), about two
   minutes away. If that feels long, find a closer start or a quicker way, but he should drive there himself.
3. At the park: get out, walk onto the court. A local with a name, a face (one of the 17 people) and one dry line challenges him.
4. A real one-on-one with the basketball engine against that person (`opponent.id === null`, their name and look), first to a small
   number (5 or so), easy at first, with a hint only when it is needed: how to shoot ("let go in the green"), how to defend.
5. He must win. After a loss: "Run it back" at once, and the opponent gets a little easier each time. "Skip" is always there.
6. Winning pays $1,000 (`MONEY.tutorial`; skipping $250), the local says something, and the next things to want are shown: the
   Garage ("The motorcycle is $4,500"), Midnight Ride to earn it, and that this spot is where to call next at any court.
7. It can be played again from the phone (the Park app or Me). Leaving, closing the page and coming back must all work.

It belongs with the park and the basketball engine (`mp/park`, `mp/hoops`), so do it after those are merged.

## Order of work

1. Merge the finished branches (tennis, hoops, riders, others, rooms, shop, bicycle, motorcycle, cars, intro, rides), then traffic,
   then finish and merge the park. Type check after each, run its own `verify:` script.
2. Build the new tutorial.
3. Merge `origin/main`. Run every `verify:` script, `scripts/smoke.py`, and play it: `tour.py phone`, `landscape`, `wide`, a new player from
   the character screen to the first $1,000, a ride, buying the motorcycle, a match with a bet between two pages, riding along.
   Look at every picture as he would. Measure the cost on a phone (`cost.py`) against `main`: it was the same before traffic.
4. Update README.md and CREDITS.md. Push `feat/multiplayer` without `[skip ci]` and read the checks on GitHub.
5. Make a private page he can try on his phone: `python3 /home/claude/deps/preview.py <repo> <out>` packs the build (about 150 files,
   60 MiB, .glb files as JSON), then publish the folder with the artifacts tool `publish_files` (title "02151, the big update", private).
   Friends cannot meet there, since such pages may not connect to a server.
6. Tell him in a few lines what to try, and the two things only he can do: say yes to going live, and afterwards set up the free
   room server (`server/README.md`, about five minutes, needs `main` to have it). Then its address goes into `src/net/server.ts`.
