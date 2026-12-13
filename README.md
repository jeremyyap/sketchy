# Sketchy

A party game for 3–10 players on the same screen. Everyone gets three titles
of real photo posts from [Lemmy](https://join-lemmy.org/), picks one, and has
75 seconds (picking included) to sketch it on their phone. Then, one sketch at
a time, everyone else writes a fake title for it, everyone votes for the title
they think is real, and the real photo is revealed.

While writing, the big screen shows the sketch as a post in a feed, between the
posts the artist didn't pick (with their photos), so writers can match the
source's voice. Phones stay simple: everyone can see the big screen.

## Scoring

| | Points |
|---|---|
| You vote for the real title | 1000 |
| Someone votes for your fake title (each) | 500 |
| Someone finds the real title from your sketch (each) | 500 |

A fake that's too close to the real title is refused. Players who write the
same fake share one option. With few players, the house adds up to two real
titles from other posts as decoys, so there are always at least four options.

## How it works

- **Host screen** (`/host/CODE`) on a TV or laptop shows the code and QR code,
  the sketches, the options and the reveal. It runs the room but doesn't play.
- **Phones** (`/CODE`) join, draw, write fakes and vote.
- **Rooms** are Cloudflare Durable Objects using
  [PartyServer](https://github.com/cloudflare/partykit/tree/main/packages/partyserver)
  over WebSockets ([src/worker/room.ts](src/worker/room.ts)). Phones reconnect
  with the same id, so a phone that falls asleep keeps its place.
- **Rules** live in [src/shared/game.ts](src/shared/game.ts) with no platform
  code, and each client only gets the view it's allowed to see.
- **Prompts** are fetched when the host presses Start, and nothing is stored
  beyond the game. Each player draws from a different **source** while there
  are enough; a source that fails or is empty is swapped for another, so a game
  only fails to start if every source does
  ([src/worker/sources/](src/worker/sources/index.ts)). Leftover posts become
  house decoys from the sketch's own source, so they read in the same voice.
  Cloudflare caches each source's response for an hour (when deployed).
- **Sources** for now are Lemmy photo communities, one source per community.
  Titles that don't describe the photo ("True", questions, mostly emoji,
  sensitive topics) are filtered out ([src/shared/titles.ts](src/shared/titles.ts)).
  `GET /api/sources` shows how many usable posts each source has right now.
  To add a source, implement `Source` and list it in `SOURCES`.

## Development

```bash
npm install
```

```bash
npm run dev
```

The dev server runs the Worker, rooms and pool locally. To play with real
phones on the same wifi, open the host screen at the **Network** URL the dev
server prints (not `localhost`), so the QR code points somewhere phones can
reach.

```bash
npm test
```

## Deploy

```bash
npx wrangler login
```

```bash
npm run deploy
```

After changing `wrangler.jsonc`, regenerate the Worker types with `npm run types`.
