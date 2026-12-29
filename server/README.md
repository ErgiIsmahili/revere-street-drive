# Where the game is online, and its server

**[revere-street-drive.ergi-ismahili.workers.dev](https://revere-street-drive.ergi-ismahili.workers.dev)** is the game, at Cloudflare. Everything
runs there, for free:

- **The game itself** is only files: the built game, which anybody can open.
- **Players with a name and a PIN.** Their money, vehicles, wins and place are kept, and they can go on from any phone or computer.
- **Rooms.** Friends meet there and drive around together.
- **The open city.** Whoever plays drives around with the others who are playing, without a link or a code.
- **The real weather in Revere,** which the server asks the National Weather Service for.

The last three need a small server. [/server](https://revere-street-drive.ergi-ismahili.workers.dev/server) says that it works, and which version it is.

## How it is set up

In the Cloudflare account of the game's owner is a Worker called `revere-street-drive`, which is connected to this
repository. [`wrangler.jsonc`](../wrangler.jsonc) at the top says what it runs. **Every push to `main` builds the game and puts it
online with its server**, in about two minutes. The address stays the same, and so do the players and the rooms.

GitHub shows how that went next to each commit, as **Workers Builds**. If it fails, the version from before stays online. In
[Cloudflare](https://dash.cloudflare.com), under **Workers & Pages**, **revere-street-drive**, **Deployments**, is what
happened, and **Retry build**.

The free plan has 3,000 minutes of building a month, one build at a time. That is plenty for `main`, but not for every push to every
branch, so builds for branches other than `main` should be off.

### To set it up again

For instance in another account. It takes five minutes, and no credit card:

1. Make an account at [dash.cloudflare.com](https://dash.cloudflare.com).
2. Open **Workers & Pages**, press **Create**, connect GitHub, and pick the repository `revere-street-drive`. Leave the name and
   everything else as they are. With another name, change it in `wrangler.jsonc` too.
3. When it is done, open the address it shows. The game has to start, and `/server` has to say **The server works**.
4. Put the address into `ROOM_SERVER` in [`src/net/server.ts`](../src/net/server.ts). While nothing is there, the game keeps players
   only on their own device, says that playing together is coming soon, and everything else works as always.

## What it costs

Nothing, and it cannot turn into a bill: there is no card, and when a day's free use is used up, Cloudflare simply
stops answering until the next day begins, at 7 in the evening in Revere (8 in summer). The files of the game are not
counted, so it can always be opened. Until then the Friends app says
that rooms cannot be reached, and what players earn stays on their device and goes along later. Driving alone, rides, the
Garage and the courts against the bot all go on as usual.

The free plan has 100,000 requests a day. **A player with a PIN** needs about 30 of them for an hour of playing, which
`npm run verify:accounts` measures, so players alone would never use it up.

**The weather** is asked for when the game starts, and then every 15 minutes: five requests for an hour of playing, or a few more while there
is no answer. The server itself asks the weather service at most every 15 minutes, for everybody together. It only remembers that in memory:
Cloudflare may run a few copies of it or start it anew, and then each asks for itself. When there is no answer, the sky is clear with a few clouds.

**Friends in a room** need more: what counts is how many messages the phones send to the server. This is measured with
`npm run verify:rooms`, for an hour of driving together, each on their own, hanging around, and a few games at the courts:

| Friends | Messages in an hour | Hours a day that fit | At the very least |
|---|---|---|---|
| 2 | 8,700 | 230 | 11.5 |
| 4 | 17,700 | 110 | 5.6 |
| 6 | 27,300 | 70 | 3.7 |

Cloudflare counts 20 of these messages as one request when it writes a bill, but does not say whether it does the same
for the free plan. The last column is for the case that it does not. All rooms of a day share these hours.

Messages while everybody is at the courts are about four times as many as while driving. While all phones are
locked, there are none, and the server sleeps.

**The open city** is made of rooms like these. Driving alone in it takes about 90 requests an hour, and with others as much as with
friends who each go their own way: 2,200 messages an hour for two, 4,200 for four, 8,100 for six, in all.

## Switch it off

In Cloudflare, open **Workers & Pages**, **revere-street-drive**, **Settings**, and delete it at the bottom. **This takes the game
offline and erases every player that is kept there.** Then empty `ROOM_SERVER` in `src/net/server.ts`, so that the game stops asking for PINs and the Friends
app goes back to "coming soon".

## What it knows about people

**About players with a PIN:** their name, their PIN in scrambled form, and their save: how they look, their money, vehicles
and records, and where their car is. No email address, no age, no real name unless somebody types it in. It stays until they
erase it themselves, under **Me**, **Start over**.

**About a room:** only what it needs while somebody is in it: the name and look they chose in the game, their car, where they
are on the map, and a random number that shows it is the same player when they come back. There is no chat. When
somebody leaves, what is known about them goes too, and a day after the last one has left, so does the room.

**The weather service** hears nothing about players, only that a browser game asks for the weather at the airport.

**About the open city:** the same as about a room, only that the others are not friends. They see the name somebody plays under, and that is
why the server does not pass on names nobody should have to read, or phone numbers (`src/net/names.ts`): then it says "Driver". There is no
chat there either, only the quick words. Whoever is a bother can be hidden, and everybody can switch the open city off, under **Friends**.

It writes no logs, and answers only the game's own page. A room's code has five letters, so there are over six million of
them, and nobody finds one by trying.

### How safe a PIN is

Good enough for a game, and for nothing else:

- After five wrong tries, a player's PIN can only be tried again after a minute, then five, then fifteen, then once an hour. To
  go through all of them that way takes more than a year. The ones everybody tries first, like 1234, cannot be picked.
- Devices that are signed in stay signed in and notice nothing of that.
- Whoever runs the server could find out a PIN of four digits, scrambled or not. That is why the game asks people not to use
  the one of their phone or their bank.
- A forgotten PIN cannot be looked up. On a device that is still signed in, it can be changed under **Me**.

---

## For whoever works on the code

| File | What it is |
|---|---|
| `player.ts` | One player: the PIN, the devices that are signed in, and the last save. One Durable Object for each name |
| `../src/net/accounts.ts` | What the game asks about a player, and what it is told |
| `../src/game/account.ts` | The game's side of it: when to save, and what happens without a connection or on two devices |
| `../src/net/hub.ts` | The room itself: who is in it, passing on messages, keeping places for those who lost the connection |
| `../src/net/city.ts`, `../src/game/openCity.ts` | The open city: asking `/city` where somebody is playing, and going there. Its rooms have codes that start with RVR, are always open, and fill up one after the other |
| `../src/net/parts.ts` | What the room takes part in: the referee of the games, the sky, the quick words |
| `weather.ts`, `../src/net/weather.ts` | Asks api.weather.gov about Logan airport (KBOS), and puts what it says into a few words and numbers |
| `worker.ts`, `answers.ts`, `visits.ts`, `frontPage.ts` | Runs all that on Cloudflare: one Durable Object for each room too, with WebSockets that outlast its sleep |
| `cloudflare/worker.js` | All of the above in one file, made by `npm run build:rooms`. This is what runs |
| `../wrangler.jsonc` | Cloudflare's settings for it |
| `stand-in.mjs` | Just enough of Cloudflare to run the server in Node |
| `local.mjs` | The server on your own computer |

- **To try it here:** `node server/local.mjs --port 8787`, then open the game with `?rooms=ws://127.0.0.1:8787`.
- **The open city** is only for the game that is online, so that nobody who is playing meets a test. To try it here, add `&city` to that address
  in two windows, one of them private, so that they are two players. `python3 scripts/try-server.py --city` does the same.
- **After changing what the server does:** run `npm run build:rooms` and commit `cloudflare/worker.js`. `npm run verify:rooms`
  fails until that is done. Once the change is on `main`, it runs within a minute or two.
- **The weather** here is the real one when the server is started by hand, and none in tests. A game opened from `localhost` only asks a
  server that is given with `?rooms=`. `/weather` shows what players get, for
  instance `{"kind":"snow","amount":0.35,"clouds":1,"lying":0.4,"wind":6,"temperature":-2}`. The weather service likes to know who asks:
  a way to reach the owner can be put into the `User-Agent` in `weather.ts`.
- **To try the real one:** put [server] into the commit message, and GitHub plays the built game on two phones against it, in
  Chrome and in Safari's engine (`scripts/try-server.py`). With [live] it plays the game that is online.
- **When old and new versions can no longer play together:** raise `PROTOCOL` in `src/net/protocol.ts`. Players with an old game
  are then asked to load the new one, and players with a new game are told to wait until the server is new too.
- **What is asked about players has no version:** a new game must get along with an old server, and the other way around. Only add to it.
- **Another kind of object** needs another entry under `migrations` in `wrangler.jsonc`. Never change one that has been
  on `main`: Cloudflare runs each only once, and players are kept in what the last ones made.
- **Which version runs:** `/server` shows it. It has to match the first line of `cloudflare/worker.js`.

### How it stays free

Checked against Cloudflare's documentation on December 25, 2026. The free plan has 100,000 requests, 13,000 GB-s and 100,000
written rows a day, and 5 GB of storage. A player takes up about 2 kB of it.

- **Saves.** Money and what it buys is sent within a few seconds, but not more often than every 20. Where the car is goes along, or
  is sent every two minutes, and once more when the page is closed or the phone is put away. Each is one request and one row.
- **Messages.** Everybody carries on what they last heard about a friend, with the same sums on both sides
  (`src/net/motion.ts`). Something is only sent when that would look wrong to whoever is nearest (`src/net/pace.ts`): about once a
  second in traffic, five times on a court, every eight seconds while standing still, and nothing when alone.
- **Memory.** An object that could sleep is not charged for being in memory, even before it falls asleep. So there is no
  timer while friends just drive. One runs for a few seconds after something changes, and while a part of the room says it is
  `busy()`.
- **Rows.** The room is one row, written at most every three seconds while something about it changes. A message of a game
  from one player to another changes it too, so a match writes about 1,000 rows an hour.
- **Sleep.** After ten seconds without a message, Cloudflare forgets the object and keeps the connections. The next
  message starts it again from that row. What was sent and has not arrived is in it as well.
