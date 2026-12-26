# The game's server

02151 itself is only files on GitHub. Two things need a small server of their own:

- **Players with a name and a PIN.** Their money, vehicles, wins and place are kept, and they can go on from any phone or computer.
- **Rooms.** Friends meet there and drive around together.

The server runs at Cloudflare and costs nothing. Until it is there, the game keeps a player only on the device they play
on, the Friends app says that playing together is coming soon, and everything else works as always.

## Set it up

It takes about five minutes, on a phone or a laptop. You need the GitHub account that has the game. You do not need a
credit card, and you never have to look at any code.

1. Press this button:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ErgiIsmahili/revere-street-drive/tree/main/server/cloudflare)

2. **Make a Cloudflare account.** It is free. Press **Sign up**, then **GitHub**, and you need no new password. With an
   email address instead, Cloudflare sends you an email: open it and confirm. If you end up on some other page after that,
   come back here and press the button again.
3. The page **Set up your application** opens. Under **Git account**, connect GitHub. GitHub asks whether Cloudflare
   may use your account: press **Install & Authorize**. Cloudflare needs this because it keeps a small copy of the
   server in your GitHub, called `revere-rooms`.
4. Leave everything else on the page as it is, and press the button at the bottom to deploy.
5. Wait a minute or two, until it says that it is done. Then press the address it shows. It looks like
   `https://revere-rooms.something.workers.dev`.
6. A dark page opens that says **The server works**, with the address on it. Press **Copy the address** and send
   it to Claude, or whoever works on the game for you.

That is all you have to do. The address goes into one line of the game (`ROOM_SERVER` in `src/net/server.ts`), and with
the next version of the game, new players are offered a PIN, everybody else finds it under **Me** on the phone, and **Start
a room** appears in the Friends app.

### If something is in the way

- **The address shows an error right after step 5.** A new address can take a few minutes to work. Try again.
- **It says that the name is taken.** Type `revere-rooms-2` in both places where it says `revere-rooms`.
- **It says that the build failed.** Press **Retry build** on that page. If it says something about a `workers.dev`
  subdomain, open **Workers & Pages** in Cloudflare once, which picks one for you, and then retry. If it still fails,
  take a screenshot and send it to Claude.

## What it costs

Nothing, and it cannot turn into a bill: there is no card, and when a day's free use is used up, Cloudflare simply
stops answering until the next day begins, at 7 in the evening in Revere (8 in summer). Until then the Friends app says
that rooms cannot be reached, and what players earn stays on their device and goes along later. Driving alone, rides, the
Garage and the courts against the bot all go on as usual.

The free plan has 100,000 requests a day. **A player with a PIN** needs about 30 of them for an hour of playing, which
`npm run verify:accounts` measures, so players alone would never use it up.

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

## Bring it up to date

Some updates of the game need a newer server. The Friends app then says that rooms are being updated, until you do this:

1. Open [dash.cloudflare.com](https://dash.cloudflare.com), then **Workers & Pages**, then **revere-rooms**.
2. Open **Deployments**, then **View build history** at the bottom.
3. Open the newest build and press **Retry build**.

The server gets its newest version from the game's repository by itself. Its address stays the same, and so do the
players and the rooms.

## Switch it off

In Cloudflare, open **Workers & Pages**, **revere-rooms**, **Settings**, and delete it at the bottom. **This erases every
player that is kept there.** You can also delete the repository `revere-rooms` in your GitHub. Tell whoever works on the
game, so that it stops asking for PINs and the Friends app goes back to "coming soon".

## What it knows about people

**About players with a PIN:** their name, their PIN in scrambled form, and their save: how they look, their money, vehicles
and records, and where their car is. No email address, no age, no real name unless somebody types it in. It stays until they
erase it themselves, under **Me**, **Start over**.

**About a room:** only what it needs while somebody is in it: the name and look they chose in the game, their car, where they
are on the map, and a random number that shows it is the same player when they come back. There is no chat. When
somebody leaves, what is known about them goes too, and a day after the last one has left, so does the room.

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
| `../src/net/parts.ts` | What the room takes part in: the referee of the games, the sky, the quick words |
| `worker.ts`, `answers.ts`, `visits.ts`, `frontPage.ts` | Runs all that on Cloudflare: one Durable Object for each room too, with WebSockets that outlast its sleep |
| `cloudflare/` | What gets deployed. The button copies only this folder, so it has to be complete |
| `cloudflare/worker.js` | All of the above in one file, made by `npm run build:rooms` |
| `cloudflare/newest.mjs` | Runs before each deployment, and gets the newest `worker.js` and its settings from the `main` branch |
| `stand-in.mjs` | Just enough of Cloudflare to run the server in Node |
| `local.mjs` | The server on your own computer |

- **To try it here:** `node server/local.mjs --port 8787`, then open the game with `?rooms=ws://127.0.0.1:8787`.
- **After changing what the server does:** run `npm run build:rooms` and commit `cloudflare/worker.js`. `npm run verify:rooms`
  fails until that is done. When the change is on `main`, somebody has to press **Retry build**, as above.
- **When old and new versions can no longer play together:** raise `PROTOCOL` in `src/net/protocol.ts`. Players with an old game
  are then asked to load the new one, and players with a new game are told to wait while the server is still old.
- **What is asked about players has no version:** a new game must get along with an old server, and the other way around. Only add to it.
- **Another kind of object** needs another entry under `migrations` in `cloudflare/wrangler.jsonc`. Never change one that has been
  on `main`: Cloudflare runs each only once, and players are kept in what the last ones made.
- **Which version runs:** the server's address shows it. It has to match the first line of `cloudflare/worker.js`.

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
