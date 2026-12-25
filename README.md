# 02151 · Revere, Massachusetts

A 100% free, zero-API-call 3D coastal driving game set in **Revere, Massachusetts**—built with Three.js, public-domain **MassGIS 2023** aerial orthophotos & property parcel records, and **OpenStreetMap** road & building footprints.

## Play Live
- **Play on Phone or Desktop:** https://ergiismahili.github.io/revere-street-drive/

## Highlights
- **3,931 real Revere buildings** enriched from MassGIS assessor records (`STORIES`, `STYLE`, `SITE_ADDR`) and 2023 aerial orthophotos (real sampled roof colors & exact oriented gable roof axes).
- Authentic New England architecture: 3-tier Revere Triple-Decker porches & bay windows, Colonial & Cape Cod gable roofs with dormers and brick chimneys, Broadway/Shirley Ave brick storefronts with awnings & 43 real backlit business signs, beachfront balcony towers, Revere Beach arched pavilions, MBTA Blue Line stations, traffic lights, stop signs, and a city full of cars and buses that obey both.
- **A loading screen that is Revere:** the map lights up, the camera drops onto Shawmut Street, and the street builds itself into the running game. It comes in day, sunset and night, matched to where the sun is over Revere right now, and the game starts at that time of day. It keeps moving however busy the page is, and paces itself to how long loading took last time (`public/loading/film.js`; try `?time=day`, `?time=sunset` or `?time=night`). Players who come back see the camera drop onto the street where they left off, drawn on the spot with their own car (`public/loading/place.js`, from files that `scripts/loading-places.mjs` writes with every build; try `?place=-204,1253,2.2`). Its last picture lines up with the first one of the game; `[film]` in a commit message writes both into the test log, side by side (`scripts/film-pictures.py`).
- **You are somebody:** a new player picks one of 17 people and a name on Shawmut Street, next to the car, in the game itself (`src/game/characterScreen.ts`, `characterStage.ts`). Everyone else carries on where they left off, in the vehicle they were in. The save stays on the device; "Me" on the phone changes the character, moves the save to another device with a link, or starts over.
- **The first game:** Dom at the Hill Park courts wants to play new players. They learn to drive on the way there and to shoot while playing him, one line of help at a time, and he gets easier until they beat him. "Skip" is always there, and the Park app plays it again (`src/game/tutorial.ts`, his words in `src/data/firstGame.ts`).
- **Zero external APIs, zero billing, works offline.** Only playing with friends needs a small free server.

## Controls
- **Phone / Touch:** Multi-touch thumb pedals (`◀` / `▶` steer, `GAS`, `REV`, `Drift`, `Boost`, `Horn`, `Reset`), `Cam`, `Jump ▾`, `Garage`, `Roam / Race`.
- **Phones and tablets** run in phone mode (`src/game/phoneMode.ts`): smaller pictures, models loaded one at a time, far houses dropped. Add `?phone=1` to try it on a computer.
- **Desktop:** `W A S D` / Arrow keys to drive, `Space` drift, `Shift` boost, `N` GPS, `C` camera, `T` time of day, `M` map surface, `H` horn, `R` reset, `G` driving feel.
- **Easy Cruise (default driving feel):** let go of the steering and the car follows the street, slowing for bends. Tap left / right to change lanes. Hold to turn: into the next street on that side, or right where you are if there is none near. `Space` to drift. `G`, or Settings on the phone, switches to the original handling. Tuning lives in `EASY_TUNING` in `src/game/easyDriving.ts`; run `npm run verify:driving` after changing it.
- **Midnight Ride:** the ride app on the phone. Go online, accept a request, pick people up and drop them off. Bigger cars earn larger fares, careful driving earns tips, and with "Keep accepting rides" the Autopilot earns by itself. What everything pays is in `src/data/money.ts`, what passengers say in `src/data/rideStories.ts`.
- **Courts:** step on the light next to a basketball or tennis court to call next, then play the bot or a friend, just for fun or for a bet both agree on. The winner stays on. Wins move you up the ranks (`src/data/parkRanks.ts`). Money is play money: it cannot be bought or cashed out.
- **Traffic:** where every car is at any moment is a timetable that is the same for everyone in a room (`src/data/trafficPlan.json`). Cars leave it only to get around players, and then find back. After changing streets, lights or stop signs, run `npm run plan:traffic` (about a minute).
- **Garage:** vehicles are bought with money from rides, and nothing else unlocks them. The button at the top, the money on screen or the phone opens it. Swipe, tap or use the arrow keys to look at every vehicle, try any color for free, and buy or drive the one on show. What there is to buy, for how much, is one list: `src/data/vehicles.ts` (prices, seats, fares) with `src/data/paints.ts` for the colors. Graphics, camera, radio, weather and the rest are under Settings on the phone.
- **GPS:** tap the small map (or press `N`), search for a place, a street or a corner such as "Broadway and Revere" (or tap the map), and press Start, or use Drive in the Jump list. A blue line shows the way on the road and the small map, the banner shows the next turn, and a wrong turn finds a new way. **Autopilot** (the button at the bottom, or `P`) drives there itself: it keeps to its lane, waits at red lights, stops at stop signs, keeps its distance and parks at the end. Steer or brake to take over, hold the gas to hurry. With the GPS on, holding the wheel toward the turn it asks for takes exactly that street. Directions are in `src/game/gpsGuide.ts`.
- **Friends:** open the phone (the button at the bottom, or `Tab`), then **Friends**. Start a room and share the link, or type a friend's code. Up to six drive around the same Revere, each on their own. The speech bubble (or `B`) says something quick. Rooms need a small free server: [`server/README.md`](server/README.md) has the button that sets it up, and how it all works.
- **Time of day:** the clock at the top shows it. Auto follows the real sun over Revere. Drag the slider to any time, or pick Day, Sunset or Night (`T` goes through them). A choice lasts 12 hours on that device. The sky is in `src/game/atmosphere.ts`, the light of the street lamps in `src/game/lampLight.ts`.
- **Test commands:** under Settings on the phone, tap the word "Driving" five times. The phone then has a **Test** app, which `/` opens on a computer: `/money 5000`, `/unlock all`, `/rides 3`, `/go hill park`, `/reset tutorial` (or `money`, `vehicles`, `records`, `everything`). `/restore` brings back the save from before the first command, `/off` puts them away. The list is in `src/game/testCommands.ts`.

## Checks
GitHub runs these on every push (`.github/workflows/checks.yml`). The desktop and the phone are played at the same time, each in a job of its own:
- `npx tsc --noEmit`, `npm run verify:city`, `npm run verify:driving`, `npm run verify:streets` and the build.
- `npm run verify:streets`: every street joins the ones it touches, and there is a way from anywhere to anywhere. Add `--list` to see the exceptions.
- `npm run verify:houses`: draws all 11,800 or so buildings with the game's own code and fails if a wall, porch, stair, fence or roof edge of any of them is in the street. Add `--list` to see the ones closest to it. After changing a street or how houses are drawn, run `npm run fit:houses` first: it works out again how each building near a street fits (`src/data/streetRoom.json`).
- `npm run verify:gps`: over 200 trips driven by a driver who only does what the GPS says. Every one has to arrive. It also types into the search (`src/game/gpsSearch.ts`) and checks what comes up first, and that places set back from their street are reached at the door, across the parking lot (`src/game/lotPaths.ts`). `python3 scripts/play-gps.py` then uses it in the built game.
- `npm run verify:autopilot`: lets the autopilot drive about 140 trips among traffic, lights and stop signs, a third of them in or out of a parking lot (`--all` for over 400, `--lots` for only those).
- `npm run verify:traffic`: that the timetable still fits the streets and the lights, that there are cars where people drive, that everyone sees the same ones, and that they stop at red and touch nobody, even when somebody parks in their lane.
- `npm run verify:rides`: Midnight Ride in every kind of vehicle, with everything that can come in between, and what a shift earns by hand and on Autopilot.
- `npm run verify:park`: hundreds of evenings at the courts with lost connections, closed pages and walkouts. Bets always have to add up.
- `npm run verify:money`: the Garage's list, every way to buy and paint, double taps, damaged saves, that money and vehicles never come from nowhere, and the test commands.
- `npm run verify:saves`: reads whole, old, damaged and made-up saves, sends them through the link that moves them to another device, and checks names, money and where a player starts.
- `npm run verify:rooms`: friends in a room, on phones that lose their connection, change networks, sleep or reload, against the room server itself. It measures how smoothly friends move, and how many messages an hour of play takes. After changing `src/net/` or `server/`, run `npm run build:rooms` first. Add `-- --luck=1` (2, 3 ...) to try it with other lines, drives and people.
- `npm run verify:hoops`: hundreds of games of basketball between two phones, on good lines, bad ones and through tunnels. Both have to agree on the ball, the score and the winner every time. Then somebody at the controls plays whole games against a friend, against the bot, who should lose about half of them, and against Dom, who has to be beatable.
- `npm run verify:tennis`: the same for tennis, and `npm run verify:riders` that somebody sits properly in and on every vehicle.
- `npm run verify:places`: draws streets all over the city the way the loading screen does for players who come back, in all three lights, and checks that there is something to see on each. Needs the files from `npm run build` or `npm run build:places`.
- `npm run verify:friends`: who gets which seat when friends ride along, the light copies of cars that friends are drawn with (`src/game/simplify.ts`), name tags, and nonsense from other devices.
- `npm run verify:sky`: the sky at every minute of the clock. The sun has to rise and set when it does in Revere, and the light may not jump while the clock is dragged.
- `npm run verify:play`: plays the built game as a desktop and as a phone (driving, walking, a parked car, the Garage, the first game, the courts, the race, the train, night) and fails on any script or shader error. Another job does the same in Safari's engine, which every browser on an iPhone uses.

Slower ones run when the commit message asks:
- `[compare]`: pictures of 16 spots (desktop on High, phone on Low) against the version of `main` the branch started from. Use it to show that a cleanup or speed-up did not change the look.
- `[profile]`: where the time goes while loading and driving, by function (`npm run profile`).
- `[visual]`: the saved reference pictures in `tests/golden` (`npm run verify:visual`).
- `[spots]`: pictures of any place, one `spot: name x z yaw` line each, written into the log (`scripts/spot-pictures.py`, read back with `scripts/read-pictures.py`).

## Attribution
- Aerial Imagery & Property Parcels: MassGIS 2023 (Public Domain)
- Street & Building Footprints: © OpenStreetMap contributors
- Loading screen lettering: Overpass, © The Overpass Project Authors, SIL Open Font License 1.1 (`src/assets/fonts/OFL.txt`)
