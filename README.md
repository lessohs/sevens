# Arcade

A small browser game site: a game menu at `/` with **Sevens** (the daily word game), **Boys Day** (a co-op zombie
road trip), **Dogfight** (last plane flying wins, with friends online) and more. Works on phones and computers;
controllers work on the menu and in Boys Day. Dogfight needs a keyboard and mouse.

Boys Day and the online-room code come from the Gambol site (michael-fourie/atrous), copied here with Michael's OK.

## What's where

- `src/client/`: the menu and the full-screen host games run in.
- `src/games/<id>/`: one folder per game. `channel.ts` puts it on the menu.
  - `boys-day/`: runs inside the site (a plug-in, three.js).
  - `dogfight/`: runs inside the site (three.js); how it works is in its own `AGENTS.md`.
  - `sevens/`: just the menu tile; the game itself is its own page, `public/sevens/index.html` (at `/sevens/`).
  - `_template/`: a starting point for a new game.
- `src/server/`: the only server code: online rooms with 4-letter codes (Boys Day co-op).
- `public/`: files served as-is (Sevens and its word list).

## Adding a game

1. Copy `src/games/_template/` to `src/games/<your-id>/` (lowercase letters, digits, dashes).
2. In `channel.ts`, set the id, title, tagline, about text and facts, and draw a banner.
3. Either write the game in `mount(root, api)` (it runs full screen inside the site, and can use online rooms
   with `api.party`), or, for a game that's its own web page, put the page in `public/<your-id>/` and give the
   channel `href: '/<your-id>/'` instead of `mount`.

It appears on the menu by itself. Full rules for people and coding agents: `AGENTS.md`.

## Hosting

Cloudflare Workers, free plan. Settings in Cloudflare: build command `npm run build`, deploy command
`npx wrangler deploy`. Every push to `main` goes live.

## Commands

```bash
npm install
npm run dev        # the whole site locally, co-op server included (http://localhost:5173)
npm test           # Boys Day and room tests
npm run typecheck
npm run build
```
