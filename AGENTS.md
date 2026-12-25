# AGENTS.md

Instructions for any coding agent working here (Codex reads this file; Claude reads it through CLAUDE.md).
Each game folder can have its own AGENTS.md with more detail (src/games/boys-day/AGENTS.md).

**Arcade**: a browser game site (repo `lessohs/sevens`, branch `main`, hosted on Cloudflare Workers, free plan).
The owner is new to coding: explain things to him in plain language, without jargon.

## Layout

- `src/client/main.ts`: the menu at `/` and `/play/<id>`, which runs a plug-in game full screen. `menu.css` styles both.
- `src/games/registry.ts` finds every `src/games/<id>/channel.ts` at build time (folders starting with `_` are skipped).
- `src/games/types.ts` (`GameChannel`, `GameApi`), `party.ts` (online rooms, client side), `src/client/pad.ts`
  (controllers): the contract with games, kept identical to Gambol's (michael-fourie/atrous) so games move between
  the two sites unchanged. Change them only if asked.
- `src/server/`: the Worker. Only `/ws` (room sockets), `/api/parties` and `/api/crew` (friends' shared times, used by CADETS) run code; everything else is static files.
  `Directory` (one per game: codes, open rooms) and `PartyRoom` (one per room: roster + message relay) are SQLite
  Durable Objects. Keep server work small: on the free plan Worker requests are capped per day for the whole account.
- `public/sevens/`: Sevens is a single self-contained page (plus `words.txt`), linked from the menu by
  `src/games/sevens/channel.ts` (`href`). Its scores live in each player's localStorage.

## Adding a game

Copy `src/games/_template/` to `src/games/<id>/`. Rules (same as Gambol's plug-ins):
- Stay in your folder. Scope CSS under a class unique to the game; never style bare elements.
- `three` is the only runtime dependency. Use `new THREE.WebGLRenderer`.
- Render inside `root` only; return a cleanup that stops every loop, timer, listener and renderer.
- Esc / Ⓑ / Back leave the game; to use Esc yourself, listen in the capture phase and `stopImmediatePropagation()`.
- Never put player names or other players' data into HTML strings: use `textContent`.
- A game that's its own page instead: put it in `public/<id>/` and give the channel `href` instead of `mount`.

## How changes go live

Every push to `main` goes live on the site within a few minutes (Cloudflare builds it). So:
- Work on a branch and open a pull request. The owner reviews and merges; merging is what publishes it.
- Don't push straight to `main` unless the owner asks.

## Setting up

`npm ci` installs everything (Node 20+). `npm run dev` runs the whole site, co-op server included, at
http://localhost:5173. Pages: `/` the menu, `/play/<id>` a plug-in game, `/sevens/` Sevens.

## Before pushing

`npm run typecheck`, `npm test`, and for anything visual, look at it in a browser (phone and desktop widths).
New test files must be added by name to the `test` script in package.json.
