// Dogfight, put together: the lobby on the carrier, the loop, the room, and getting in and out of the pilot's seat.

import './style.css';
import type { Party } from '../party.ts';
import type { GameApi } from '../types.ts';
import { Sound, type Tune } from './audio.ts';
import { Core, type Link } from './core.ts';
import { Look } from './flight.ts';
import { el, Hud, planeIcon } from './hud.ts';
import { Input } from './input.ts';
import { MAX_PILOTS, PLANES, PODIUM } from './rules.ts';
import { colourOf, Stage } from './stage.ts';

interface Saved {
  plane: number;
  size: number;
  sens: number;
  vol: number;
}
const KEY = 'dogfight';
function load(): Saved {
  const s: Saved = { plane: 2, size: 6, sens: 1, vol: 0.7 };
  try {
    const had = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    for (const k of Object.keys(s) as (keyof Saved)[]) if (typeof had[k] === 'number' && Number.isFinite(had[k])) s[k] = had[k];
  } catch {
    // Private browsing, or someone's been in there: start fresh.
  }
  if (!PLANES[s.plane]) s.plane = 2;
  return s;
}

const wall = () => performance.now() / 1000;
const solo = (name: string): Link => ({ id: 1, host: true, hostId: 1, members: [{ id: 1, name }], send() {} });
const online = (p: Party): Link => ({
  get id() {
    return p.id;
  },
  get host() {
    return p.isHost;
  },
  get hostId() {
    return p.hostId;
  },
  get members() {
    return p.members;
  },
  send: (d, to) => p.send(d, to),
});

export async function start(root: HTMLElement, api: GameApi, gone: () => boolean): Promise<{ stop: () => void; escape: () => void } | null> {
  const saved = load(), save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      // Nowhere to keep it; fine.
    }
  };
  const box = el('div', 'dogfight', '', root), canvas = document.createElement('canvas');
  canvas.className = 'df-stage';
  box.append(canvas);
  const curtain = el('div', 'df-curtain', '', box);
  el('div', 'df-logo', 'Dogfight', curtain);
  el('div', 'df-wait', 'Fuelling up', curtain);
  const stops: (() => void)[] = [() => box.remove()];
  const stop = () => stops.splice(0).reverse().forEach((f) => f());
  // The signs on the island are painted with the game's own lettering.
  await Promise.race([Promise.all(['40px "Bowlby One"', '40px Shrikhand', '700 20px Barlow', '600 20px Barlow'].map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 4000))]);
  await new Promise((r) => setTimeout(r, 30));
  if (gone()) {
    stop();
    return null;
  }

  const name = api.name || 'You';
  let party: Party | null = null, busy = false, isle = undefined as Core['isle'] | undefined;
  const fresh = (link: Link, seed: number) => {
    const c = new Core(link, wall, seed, saved.size, isle);
    isle = c.isle;
    c.pick(saved.plane);
    return c;
  };
  let core = fresh(solo(name), Math.floor(Math.random() * 1e9));
  const stage = new Stage(canvas, core), look = new Look();
  stops.push(() => stage.dispose());
  let sound: Sound | null = null;
  const wake = () => {
    if (!sound) {
      try {
        sound = new Sound();
        sound.volume(saved.vol);
      } catch {
        // No sound card, no sound.
      }
    }
    sound?.wake();
  };
  stops.push(() => sound?.dispose());
  const hud = new Hud(box, (high) => sound?.beep(high));
  const input = new Input(canvas, () => pauseUi());
  input.sens = saved.sens;
  stops.push(() => input.dispose());
  const click = () => {
    wake();
    sound?.click();
  };

  // --- The lobby ------------------------------------------------------------------------------------------------

  const lobby = el('div', 'df-lobby', '', box), card = el('div', 'df-card', '', lobby);
  const button = (text: string, cls: string, to: Element, f: () => void) => {
    const b = el('button', cls, text, to) as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', () => {
      click();
      f();
    });
    return b;
  };
  const head = el('div', 'df-head', '', card);
  el('h1', 'df-logo', 'Dogfight', head);
  el('p', 'df-pitch', 'Three planes each. An obstacle course, a shooting range, then a dogfight. Last one flying wins.', head);

  const picker = el('div', 'df-picker', '', card);
  const prev = button('‹', 'df-step', picker, () => turn(-1)), what = el('div', 'df-plane', '', picker), next = button('›', 'df-step', picker, () => turn(1));
  prev.setAttribute('aria-label', 'Previous plane');
  next.setAttribute('aria-label', 'Next plane');
  const planeName = el('div', 'df-pname', '', what), bars = el('div', 'df-bars', '', what);
  const turn = (d: number) => {
    saved.plane = (saved.plane + d + PLANES.length) % PLANES.length;
    save();
    core.pick(saved.plane);
    planeUi();
  };
  const planeUi = () => {
    const p = PLANES[saved.plane];
    planeName.replaceChildren(el('b', '', p.name), el('span', '', String(p.year)));
    // Small differences, drawn big enough to choose by.
    bars.replaceChildren(...([['Speed', p.speed, 0.9, 1.09], ['Turning', p.turn, 0.88, 1.14], ['Armour', p.tough, 0.88, 1.1]] as const).map(([label, v, lo, hi]) => {
      const r = el('div', 'df-bar');
      el('span', '', label, r);
      const t = el('i', '', '', r);
      t.style.setProperty('--k', String((v - lo) / (hi - lo)));
      return r;
    }));
  };

  const room = el('div', 'df-room', '', card);
  const go = button('Take off', 'df-go', card, () => {
    if (!core.link.host) return;
    core.start();
    void input.lock();
  });
  const wait = el('p', 'df-waiting', '', card);
  const word = el('p', 'df-error', '', card);
  word.setAttribute('role', 'status');
  const foot = el('div', 'df-foot', '', card);
  const steps = el('div', 'df-size', '', foot);
  el('span', '', 'Planes in the sky', steps);
  const less = button('−', 'df-mini', steps, () => size(-1)), many = el('b', '', '', steps), more = button('+', 'df-mini', steps, () => size(1));
  less.setAttribute('aria-label', 'Fewer planes');
  more.setAttribute('aria-label', 'More planes');
  const size = (d: number) => {
    saved.size = Math.max(2, core.link.members.length, Math.min(MAX_PILOTS, core.match.size + d));
    save();
    core.resize(saved.size);
    roomUi();
  };
  button('Back to the menu', 'df-link', foot, () => api.exit());

  const how = el('div', 'df-how', '', lobby);
  for (const [k, w] of [['Mouse', 'steer'], ['W S', 'faster, slower'], ['A D', 'tip on your side'], ['Q E', 'barrel roll, dodges bullets'], ['Shift', 'boost: fly close to things to refill it'], ['Left click', 'guns'], ['Right click', 'aim'], ['F', 'plunger: grab a friend'], ['V', 'cockpit, hold to look back']] as const) {
    const r = el('div', 'df-hint', '', how);
    for (const x of k.includes('click') ? [k] : k.split(' ')) el('kbd', '', x, r);
    el('span', '', w, r);
  }

  let mode = '';
  const roomUi = () => {
    const host = core.link.host, people = core.link.members, key = JSON.stringify([!!party, party?.code, host, people, busy, core.match.size, core.ready, core.match.phase === 'lobby', core.match.pilots.map((p) => p.hue)]);
    if (key === mode) return;
    const same = !party && mode.startsWith('[false') && !busy;
    mode = key;
    go.hidden = !host;
    go.disabled = busy;
    wait.hidden = host;
    wait.textContent = !core.ready ? 'Finding the island' : `Waiting for ${people.find((p) => p.id === core.link.hostId)?.name ?? 'the host'} to take off`;
    steps.hidden = !host;
    many.textContent = String(core.match.size);
    less.disabled = core.match.size <= Math.max(2, people.length);
    more.disabled = core.match.size >= MAX_PILOTS;
    if (same && room.childElementCount) return;
    room.replaceChildren();
    if (party) {
      const p = party, stamp = el('div', 'df-stamp', '', room);
      el('span', '', 'Lobby code', stamp);
      const code = el('b', '', p.code, stamp);
      code.setAttribute('aria-label', p.code.split('').join(' '));
      const side = el('div', 'df-side', '', room), copy = button('Copy code', 'df-mini wide', side, () => {
        void navigator.clipboard?.writeText(p.code).then(() => (copy.textContent = 'Copied'), () => {});
      });
      button('Leave lobby', 'df-mini wide', side, () => leave());
      const ul = el('ul', 'df-people', '', room);
      for (const x of people) {
        const li = el('li', x.id === core.link.id ? 'me' : '', '', ul);
        li.append(planeIcon(colourOf(core.pilot(x.id))));
        el('span', '', x.name, li);
        if (x.id === core.link.hostId) el('em', '', 'host', li);
      }
      if (people.length < 2) el('li', 'df-empty', 'Give friends the code. Computer pilots fill the empty seats.', ul);
    } else {
      const a = button(busy ? 'One moment' : 'Make a lobby for friends', 'df-friends', room, () => void connect());
      a.disabled = busy;
      const f = el('form', 'df-join', '', room) as HTMLFormElement, i = el('input', '', '', f) as HTMLInputElement;
      i.placeholder = 'Lobby code';
      i.maxLength = 4;
      i.autocomplete = 'off';
      i.spellcheck = false;
      i.setAttribute('aria-label', 'Lobby code');
      const j = el('button', 'df-mini wide', 'Join', f) as HTMLButtonElement;
      j.disabled = busy;
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        click();
        if (i.value.trim().length === 4) void connect(i.value.trim().toUpperCase());
        else say('Lobby codes are four letters.');
      });
      const open = el('div', 'df-open', '', room);
      void api.party.list().then((l) => {
        if (!open.isConnected) return;
        for (const r of l.filter((x) => x.open && x.players < x.max).slice(0, 3)) button(`Join ${r.host} (${r.players} flying)`, 'df-link', open, () => void connect(r.code));
      }, () => {});
    }
  };
  const say = (s: string) => {
    word.textContent = s;
  };

  // --- The room -------------------------------------------------------------------------------------------------

  let drop: (() => void)[] = [];
  const swap = (c: Core) => {
    core = c;
    stage.core = c;
    c.news.push({ k: 'match' });
    planeUi();
    roomUi();
  };
  const leave = (why = '') => {
    drop.splice(0).forEach((f) => f());
    party?.leave();
    party = null;
    say(why);
    swap(fresh(solo(name), core.isle.seed));
  };
  const connect = async (code?: string) => {
    if (busy || party) return;
    busy = true;
    say('');
    roomUi();
    try {
      const p = await (code ? api.party.join(code) : api.party.host());
      if (gone()) return p.leave();
      party = p;
      busy = false;
      const c = fresh(online(p), core.isle.seed);
      drop = [p.onMessage((from, data) => c.receive(from, data)), p.onMembers(() => c.members()), p.onClose((why) => leave(why || 'The connection dropped.'))];
      swap(c);
    } catch (e) {
      busy = false;
      say(e instanceof Error && e.message ? e.message : 'Couldn’t reach the lobby. Try again.');
      roomUi();
    }
  };
  stops.push(() => {
    drop.forEach((f) => f());
    party?.leave();
  });

  // --- Taking a break -------------------------------------------------------------------------------------------

  const pause = el('div', 'df-pause', '', box), slip = el('div', 'df-slip', '', pause), shout = el('div', 'df-word', '', slip);
  button('Fly', 'df-go', slip, () => void input.lock());
  const slider = (label: string, min: number, max: number, v: number, f: (v: number) => void) => {
    const l = el('label', 'df-slide', '', slip), s = document.createElement('input');
    el('span', '', label, l);
    s.type = 'range';
    s.min = String(min);
    s.max = String(max);
    s.step = '0.01';
    s.value = String(v);
    s.addEventListener('input', () => {
      f(Number(s.value));
      save();
    });
    l.append(s);
  };
  slider('Mouse speed', 0.25, 2.5, saved.sens, (v) => (saved.sens = input.sens = v));
  slider('Volume', 0, 1, saved.vol, (v) => {
    saved.vol = v;
    sound?.volume(v);
  });
  button('Leave the match', 'df-link', slip, () => {
    if (party) leave();
    else core.toLobby();
  });
  let seenLock = false;
  const pauseUi = () => {
    if (input.locked) {
      wake();
      seenLock = true;
    }
    const on = (core.match.phase === 'live' || core.match.phase === 'board') && !input.locked;
    pause.hidden = !on;
    shout.textContent = seenLock ? 'Taking a break' : 'Climb in';
  };
  canvas.addEventListener('click', () => {
    if (core.match.phase === 'live' || core.match.phase === 'board') void input.lock();
  });

  // --- The loop -------------------------------------------------------------------------------------------------

  const fit = () => {
    const w = Math.max(1, box.clientWidth), h = Math.max(1, box.clientHeight);
    stage.size(w, h);
    hud.size(w, h);
    // On a wide screen the lobby card has the left side to itself; the picture moves over for it.
    stage.aside = w > 900 ? Math.min(0.42, 470 / w) : 0;
    box.classList.toggle('narrow', w <= 900);
  };
  const watch = new ResizeObserver(fit);
  watch.observe(box);
  stops.push(() => watch.disconnect());
  const touch = matchMedia('(hover: none) and (pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  if (touch) {
    say('Dogfight needs a keyboard and a mouse. Grab a computer to fly.');
    box.classList.add('touch');
  }

  let raf = 0, last = performance.now(), phase = '', dark = 2;
  const frame = (at: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (at - last) / 1000));
    last = at;
    core.advance();
    const m = core.match, live = m.phase === 'live', t = core.eventTime, out = !core.me || !!core.myPilot?.out;
    input.read(core.mine, look, dt, m.phase === 'board' || (live && t > -0.9));
    if (input.click() && out && live) stage.next();
    if (m.phase !== phase) {
      phase = m.phase;
      if (phase === 'lobby' || phase === 'podium') input.unlock();
      if (phase === 'lobby') seenLock = false;
      if (phase === 'podium') sound?.cheer();
      lobby.hidden = phase !== 'lobby';
      box.dataset.phase = phase;
      api.setMenuNav(phase === 'lobby');
      pauseUi();
    }
    roomUi();
    // A new island takes a moment to build: the lights go down for it.
    if (stage.stale) {
      if (dark === 0) curtain.classList.add('quick');
      curtain.classList.remove('up');
      dark++;
      if (dark < 3) return;
    } else dark = 0;
    const news = core.news.splice(0);
    for (const n of news) {
      stage.heard(n, look);
      hud.heard(n, core, stage);
      sound?.heard(n, core, stage.camera);
    }
    stage.frame(dt, { look, zoom: input.zoom, back: input.back, cockpit: input.cockpit });
    hud.watching = stage.watch;
    hud.frame(dt, core, stage, look, { back: input.back });
    const tune: Tune | null = m.phase === 'lobby' || m.phase === 'podium' ? 'deck' : m.ev === 2 ? 'fight' : 'chase';
    sound?.frame(dt, core, stage.camera, tune, live && t < 0);
    curtain.classList.toggle('up', !(m.phase === 'podium' && t > PODIUM - 0.6));
  };
  raf = requestAnimationFrame(frame);
  stops.push(() => cancelAnimationFrame(raf));

  // Browsers stop drawing a tab you're not looking at, but the host still has to run the match for everyone else.
  let ticker: Worker | null = null;
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 60)'], { type: 'text/javascript' }));
    ticker = new Worker(url);
    URL.revokeObjectURL(url);
    ticker.onmessage = () => {
      if (!document.hidden) return;
      core.advance();
      if (core.news.length > 60) core.news = core.news.filter((n) => n.k === 'match').slice(-1);
    };
  } catch {
    // Then it only runs while you're looking.
  }
  stops.push(() => ticker?.terminate());

  // A handle for trying things out in the browser console while developing.
  if (import.meta.env.DEV) Object.assign(window, { dogfight: { get core() { return core; }, stage, look, input, hud } });

  planeUi();
  roomUi();
  pauseUi();
  fit();
  return {
    stop,
    // Esc: out of the lobby, or a break in the middle of a flight.
    escape: () => {
      if (core.match.phase === 'lobby') {
        if (party) leave();
        else api.exit();
      } else if (core.match.phase === 'podium') {
        if (party) leave();
        else core.toLobby();
      } else if (input.locked) input.unlock();
      else void input.lock();
    },
  };
}
