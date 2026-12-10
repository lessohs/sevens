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

/** Which channel the TV was last on (remembered between visits). */
function lastChannel(): number {
  try {
    const i = CHANNELS.findIndex((c) => c.id === localStorage.getItem('arcade:ch'));
    return i < 0 ? 0 : i;
  } catch {
    return 0;
  }
}

const two = (n: number) => String(n).padStart(2, '0');

function menu() {
  document.title = SITE;
  app.replaceChildren();
  const wrap = document.createElement('main');
  wrap.className = 'den';
  wrap.innerHTML = `<div class="den-lamp" aria-hidden="true"></div>
  <div class="den-in">
    <section class="tv" aria-label="Television">
      <div class="tv-box">
        <button class="tv-screen" type="button" aria-label="Play this channel">
          <div class="tv-feed"></div>
          <canvas class="tv-static" width="160" height="120" aria-hidden="true"></canvas>
          <span class="osd osd-ch"></span>
          <span class="osd osd-title"></span>
          <span class="osd osd-hint">&#9654; PRESS PLAY</span>
          <span class="tv-glass" aria-hidden="true"></span>
        </button>
        <div class="tv-panel" aria-hidden="true">
          <span class="tv-brand"></span>
          <span class="tv-grille"></span>
          <span class="tv-knob"></span><span class="tv-knob small"></span>
          <span class="tv-led"></span>
        </div>
      </div>
      <div class="tv-legs" aria-hidden="true"><i></i><i></i></div>
    </section>
    <aside class="side">
      <div class="remote" aria-label="Remote control">
        <label class="remote-name"><span>Player</span><input id="name" maxlength="16" autocomplete="nickname" spellcheck="false" placeholder="your name"></label>
        <div class="remote-keys">
          <button class="rk" id="chDown" aria-label="Previous channel">CH &#8722;</button>
          <button class="rk play" id="playBtn">PLAY</button>
          <button class="rk" id="chUp" aria-label="Next channel">CH +</button>
        </div>
      </div>
      <div class="guide">
        <div class="guide-head"><span>TONIGHT ON</span><b class="guide-site"></b><span class="guide-clock"></span></div>
        <ol class="guide-list"></ol>
        <div class="guide-now">
          <p class="guide-about"></p>
          <div class="guide-facts"></div>
        </div>
      </div>
    </aside>
  </div>`;
  wrap.querySelector('.tv-brand')!.textContent = SITE.toUpperCase();
  wrap.querySelector('.guide-site')!.textContent = SITE.toUpperCase();
  const input = wrap.querySelector<HTMLInputElement>('#name')!;
  input.value = playerName() === 'player' ? '' : playerName();
  input.addEventListener('input', () => saveName(input.value.replace(/[\u0000-\u001f]/g, '').trim()));

  const feed = wrap.querySelector<HTMLElement>('.tv-feed')!;
  const noise = wrap.querySelector<HTMLCanvasElement>('.tv-static')!;
  const list = wrap.querySelector<HTMLOListElement>('.guide-list')!;
  const rows = CHANNELS.map((c, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = 'guide-row';
    const n = document.createElement('span');
    n.className = 'gr-n';
    n.textContent = two(i + 1);
    const t = document.createElement('span');
    t.className = 'gr-t';
    t.textContent = c.title;
    const tag = document.createElement('span');
    tag.className = 'gr-tag';
    tag.textContent = c.tagline;
    b.append(n, t, tag);
    b.addEventListener('click', () => (i === ch ? start() : tune(i)));
    li.append(b);
    list.append(li);
    return b;
  });

  let ch = lastChannel();
  let fuzz = 0;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** A burst of static between channels. */
  const crackle = () => {
    if (reduce) return;
    const g = noise.getContext('2d')!;
    const img = g.createImageData(noise.width, noise.height);
    const end = performance.now() + 260;
    noise.classList.add('on');
    cancelAnimationFrame(fuzz);
    const step = (now: number) => {
      if (now > end || !noise.isConnected) {
        noise.classList.remove('on');
        return;
      }
      for (let k = 0; k < img.data.length; k += 4) {
        const v = (Math.random() * 255) | 0;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = v;
        img.data[k + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      fuzz = requestAnimationFrame(step);
    };
    fuzz = requestAnimationFrame(step);
  };

  function tune(i: number, quiet = false) {
    ch = (i + CHANNELS.length) % CHANNELS.length;
    const c = CHANNELS[ch];
    try {
      localStorage.setItem('arcade:ch', c.id);
    } catch {
      /* ignore */
    }
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    feed.replaceChildren(canvas);
    requestAnimationFrame(() => {
      try {
        c.banner(canvas);
      } catch (e) {
        console.error(`[games] ${c.id} banner failed`, e);
      }
    });
    wrap.querySelector('.osd-ch')!.textContent = `CH ${two(ch + 1)}`;
    wrap.querySelector('.osd-title')!.textContent = c.title;
    wrap.querySelector('.guide-about')!.textContent = c.about;
    const facts = wrap.querySelector('.guide-facts')!;
    facts.replaceChildren(
      ...c.facts.map((f) => {
        const s = document.createElement('span');
        s.textContent = f;
        return s;
      }),
    );
    rows.forEach((r, k) => {
      r.classList.toggle('now', k === ch);
      r.setAttribute('aria-current', k === ch ? 'true' : 'false');
    });
    const osd = wrap.querySelector('.osd-ch')!;
    osd.classList.remove('blink');
    void (osd as HTMLElement).offsetWidth;
    osd.classList.add('blink');
    if (!quiet) crackle();
  }

  function start() {
    const c = CHANNELS[ch];
    wrap.classList.add('off');
    setTimeout(() => (c.href ? location.assign(c.href) : go(`/play/${c.id}`)), reduce ? 0 : 380);
  }

  wrap.querySelector('#chUp')!.addEventListener('click', () => tune(ch + 1));
  wrap.querySelector('#chDown')!.addEventListener('click', () => tune(ch - 1));
  wrap.querySelector('#playBtn')!.addEventListener('click', start);
  const screen = wrap.querySelector<HTMLButtonElement>('.tv-screen')!;
  screen.addEventListener('click', start);

  // Swipe the screen sideways to flip channels (phones).
  let sx = 0;
  let sy = 0;
  screen.addEventListener('pointerdown', (e) => ((sx = e.clientX), (sy = e.clientY)));
  screen.addEventListener('pointerup', (e) => {
    const dx = e.clientX - sx;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - sy)) {
      tune(ch + (dx < 0 ? 1 : -1));
      screen.dataset.swiped = '1';
    }
  });
  screen.addEventListener(
    'click',
    (e) => {
      if (screen.dataset.swiped) {
        delete screen.dataset.swiped;
        e.stopImmediatePropagation();
      }
    },
    { capture: true },
  );

  // Keyboard: arrows flip channels, numbers jump, Enter plays (not while typing a name).
  const onKey = (e: KeyboardEvent) => {
    if (!wrap.isConnected) return removeEventListener('keydown', onKey);
    if (document.activeElement === input) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'PageUp') tune(ch + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'PageDown') tune(ch - 1);
    else if (/^[1-9]$/.test(e.key) && +e.key <= CHANNELS.length) tune(+e.key - 1);
    else if (e.key === 'Enter' && (document.activeElement === document.body || document.activeElement === screen)) start();
    else return;
    e.preventDefault();
  };
  addEventListener('keydown', onKey);

  // The clock on the guide, like a real listings channel.
  const clock = wrap.querySelector('.guide-clock')!;
  const tickClock = () => {
    if (!clock.isConnected) return;
    clock.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setTimeout(tickClock, 15_000);
  };

  app.append(wrap);
  tickClock();
  tune(ch, true);
  wrap.querySelector<HTMLElement>('#playBtn')!.setAttribute('data-autofocus', '');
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
