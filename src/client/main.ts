// The site shell: the game menu at `/`, and `/play/<id>` running a plug-in game full screen. A game that is its own
// page (`href`, like Sevens) is simply linked to. Esc / Ⓑ / browser Back leave a plug-in game (unless it handles
// Escape itself, as Boys Day does).

import { CHANNELS, type Channel } from '../games/registry.ts';
import { listParties, openParty } from '../games/party.ts';
import type { GameApi } from '../games/types.ts';
import { readPad, rumble, setMenuNav, startMenuNav } from './pad.ts';
import './menu.css';

const SITE = 'Arcade';
const app = document.getElementById('app')!;
let stop: (() => void) | null = null;
/** We pushed the game's page from the menu, so Back (history) returns there. */
let fromMenu = false;

/** The guest name a player types on the menu (used in co-op rooms). */
function playerName(): string {
  try {
    const n = localStorage.getItem('arcade:name');
    if (n) return n;
  } catch {
    /* storage blocked: fall through */
  }
  return 'player';
}
function saveName(n: string) {
  try {
    localStorage.setItem('arcade:name', n);
  } catch {
    /* ignore */
  }
}

function go(path: string) {
  fromMenu = path !== '/';
  history.pushState(null, '', path);
  route();
}

function route() {
  stop?.();
  stop = null;
  const m = location.pathname.match(/^\/play\/([a-z0-9-]{1,24})\/?$/);
  const ch = m && CHANNELS.find((c) => c.id === m[1]);
  if (ch?.mount) stop = play(ch);
  else {
    if (m) history.replaceState(null, '', '/');
    menu();
  }
}

function menu() {
  document.title = SITE;
  app.replaceChildren();
  const wrap = document.createElement('main');
  wrap.className = 'menu';
  wrap.innerHTML = `<div class="menu-in">
    <header class="menu-top">
      <div><h1></h1><p>Pick a game.</p></div>
      <label class="menu-name">Your name (for online games)<input id="name" maxlength="16" autocomplete="nickname" spellcheck="false"></label>
    </header>
    <div class="menu-grid"></div>
    <p class="menu-foot">Controllers work too: D-pad to move, Ⓐ to pick.</p>
  </div>`;
  wrap.querySelector('h1')!.textContent = SITE;
  const input = wrap.querySelector<HTMLInputElement>('#name')!;
  input.value = playerName() === 'player' ? '' : playerName();
  input.placeholder = 'player';
  input.addEventListener('input', () => saveName(input.value.replace(/[\u0000-\u001f]/g, '').trim()));
  const grid = wrap.querySelector('.menu-grid')!;
  for (const c of CHANNELS) grid.append(tile(c));
  app.append(wrap);
  (grid.firstElementChild as HTMLElement | null)?.setAttribute('data-autofocus', '');
}

function tile(c: Channel): HTMLElement {
  const a = document.createElement('a');
  a.className = 'tile';
  a.href = c.href ?? `/play/${c.id}`;
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const body = document.createElement('div');
  body.className = 'tile-body';
  const h = document.createElement('h2');
  h.textContent = c.title;
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.textContent = c.tagline;
  const about = document.createElement('div');
  about.className = 'about';
  about.textContent = c.about;
  const pills = document.createElement('div');
  pills.className = 'pills';
  for (const f of c.facts) {
    const s = document.createElement('span');
    s.textContent = f;
    pills.append(s);
  }
  const goBtn = document.createElement('span');
  goBtn.className = 'go';
  goBtn.textContent = 'Play';
  body.append(h, tag, about, pills, goBtn);
  a.append(canvas, body);
  if (!c.href)
    a.addEventListener('click', (e) => {
      e.preventDefault();
      go(`/play/${c.id}`);
    });
  // Draw once it's on the page (banners stop when their canvas leaves it).
  requestAnimationFrame(() => {
    try {
      c.banner(canvas);
    } catch (e) {
      console.error(`[games] ${c.id} banner failed`, e);
    }
  });
  return a;
}

function play(channel: Channel): () => void {
  document.title = `${channel.title} · ${SITE}`;
  app.replaceChildren();
  const host = document.createElement('main');
  host.className = 'game-host';
  host.setAttribute('aria-label', channel.title);
  app.append(host);
  const parties = new Set<{ leave(): void }>();
  const back = () => {
    if (fromMenu) history.back();
    else {
      history.replaceState(null, '', '/');
      route();
    }
  };
  const api: GameApi = {
    name: playerName(),
    signedIn: false,
    exit: back,
    readPad,
    rumble,
    setMenuNav,
    party: {
      host: async () => {
        const p = await openParty(channel.id, playerName());
        parties.add(p);
        return p;
      },
      join: async (code) => {
        const p = await openParty(channel.id, playerName(), code);
        parties.add(p);
        return p;
      },
      list: () => listParties(channel.id),
    },
  };
  // Esc leaves, unless the game took it first (games listen in the capture phase and stop it).
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') back();
  };
  let cleanup: (() => void) | void;
  try {
    cleanup = channel.mount!(host, api);
  } catch (e) {
    console.error(`[games] ${channel.id} failed to start`, e);
    const p = document.createElement('p');
    p.className = 'game-host-error';
    p.textContent = `${channel.title} hit an error starting up. Press Esc to go back.`;
    host.append(p);
  }
  addEventListener('keydown', onKey);
  return () => {
    removeEventListener('keydown', onKey);
    try {
      cleanup?.();
    } catch (e) {
      console.error(`[games] ${channel.id} cleanup failed`, e);
    }
    for (const p of parties) p.leave();
    setMenuNav(true);
  };
}

addEventListener('popstate', route);
startMenuNav();
route();
