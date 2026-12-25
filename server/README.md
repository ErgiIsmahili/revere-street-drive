# Room server

Friends who drive together meet in a room. The room itself is `src/net/hub.ts`; this folder only connects it to
the outside.

- `local.mjs` runs it on your own computer: `node server/local.mjs --port 8787`, then open the game with
  `?rooms=ws://127.0.0.1:8787`.
