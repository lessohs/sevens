// IDOL HANDS: the menus, and what happens between them. Title -> (solo) run -> results, or title -> camp -> run -> results
// -> camp with friends.

import type { Party, PartyInfo } from '../party.ts';
import type { GameApi } from '../types.ts';
import { Sound } from './audio.ts';
import { Camp } from './camp.ts';
import { GOALS, multFor } from './core/goals.ts';
import { type Look4, type Msg, readMsg } from './core/net.ts';
import { el, Hud } from './hud.ts';
import './idol.css';
import { Input } from './input.ts';
import { FACES, HATS, type Outfit, SHIRTS, SKINS } from './render/runner.ts';
import { Stage } from './render/stage.ts';
import { HAT_COST, load, type Quality, store } from './save.ts';
import { type Pal, type Result, type Row, Session } from './session.ts';

type Mode = 'title' | 'camp' | 'run' | 'results';
const pack = (o: Outfit): Look4 => [o.skin, o.shirt, o.face, o.hat];
const unpack = (o: Look4): Outfit => ({ skin: o[0], shirt: o[1], face: o[2], hat: o[3] });
const freshSeed = () => 1 + Math.floor(Math.random() * 4294967294);

const ENDINGS: Record<string, string[]> = {
  fall: ['OUT OF HAND', 'SLIPPED THROUGH THEIR FINGERS', 'THEY WAVED GOODBYE'],
  edge: ['WRONG HAND TURN', 'ON THE OTHER HAND…', 'OUT OF HAND'],
  wall: ['TALK TO THE HAND', 'HIGH FIVE, WALL', 'HANDS DOWN, A WALL'],
  block: ['ROCK BEATS INTERN', 'HANDS-ON EXPERIENCE'],
  log: ['HEADS AND HANDS', 'KNUCKLE SANDWICH'],
  fire: ['HANDLE WITH CARE', 'HAND-BAKED'],
  caught: ['CAUGHT RED-HANDED', 'IN GOOD HANDS', 'A HELPING HAND'],
};

export function mount(root: HTMLElement, api: GameApi, onEscape: (f: () => void) => void): () => void {
  const save = load();
  const box = el('div', 'idol-hands');
  const ui = el('div', 'ih-ui');
  const loading = el('div', 'ih-loading', 'Waking the temple…');
  box.append(ui, loading);
  root.append(box);
  const input = new Input(box);
  const sound = new Sound(save.vol);
  let hud = new Hud();
  let stage: Stage | null = null;
  let mode: Mode = 'title';
  let session: Session | null = null;
  let camp: Camp | null = null;
  let party: Party | null = null;
  let offs: (() => void)[] = [];
  const looks = new Map<number, Outfit>();
  let raf = 0;
  let last = 0;
  let stop = false;
  let paused = false;
  let panel: HTMLElement | null = null;
  let endT = 0;
  let result: Result | null = null;
  let toldPause = 0;
  let table: HTMLElement | null = null;
  let revive: HTMLElement | null = null;
  let lateOk = false;
  input.onAny = () => sound.wake();

  const button = (text: string, fn: () => void, cls = '') => {
    const b = el('button', 'ih-btn ' + cls, text);
    b.type = 'button';
    b.onclick = (e) => {
      e.stopPropagation();
      sound.wake();
      sound.click();
      fn();
    };
    return b;
  };
  const meId = () => party?.id ?? 0;
  const self = (): Pal => ({ id: meId(), name: api.name, outfit: save.outfit });
  const pals = (): Pal[] => (party ? party.members.filter((m) => m.id !== party!.id && looks.has(m.id)).map((m) => ({ id: m.id, name: m.name, outfit: looks.get(m.id)! })) : []);
  const send = (m: Msg, to?: number) => party?.send(m, to);

  // ---------------------------------------------------------------------------------------------- scenes

  function clear() {
    session?.dispose();
    session = null;
    camp?.dispose();
    camp = null;
    hud.root.remove();
    hud = new Hud();
    ui.replaceChildren();
    panel = null;
    table = null;
    revive = null;
    result = null;
    paused = false;
    input.clear();
  }

  function demo() {
    session?.dispose();
    const s = new Session(stage!, hud, sound, save, freshSeed(), { ...self(), name: '' }, [], null, () => true, () => {});
    s.auto = s.demo = true;
    s.me.meter = 0;
    sound.playing = false;
    session = s;
  }

  function title(note = '') {
    if (!stage) return;
    clear();
    leaveParty();
    mode = 'title';
    input.active = false;
    input.wantLock = false;
    input.unlock();
    api.setMenuNav(true);
    demo();
    const side = el('div', 'ih-title');
    const logo = el('h1', 'ih-logo');
    logo.append(el('span', '', 'IDOL'), el('span', '', 'HANDS'));
    side.append(logo, el('p', 'ih-sub', 'You stole it. They want it back.'));
    const nav = el('div', 'ih-nav');
    nav.append(
      button('RUN', () => solo(), 'main'),
      button('RUN WITH FRIENDS', () => friends()),
      button('WARDROBE', () => wardrobe()),
      button('HOW TO PLAY', () => how()),
      button('SETTINGS', () => settings()),
    );
    side.append(nav);
    const st = el('p', 'ih-stats', `Best ${save.best.toLocaleString('en')}  ·  ${save.far.toLocaleString('en')} m  ·  ${save.bank.toLocaleString('en')} coins  ·  ×${multFor(save.done.length)}`);
    side.append(st);
    if (note) side.append(el('p', 'ih-note', note));
    if (matchMedia('(hover: none) and (pointer: coarse)').matches) side.append(el('p', 'ih-note', 'You’ll need a keyboard and a mouse for this one.'));
    side.append(button('← All games', () => api.exit(), 'quiet'));
    ui.append(side);
  }

  function solo() {
    startRun(freshSeed(), false);
  }

  function startRun(seed: number, late: boolean) {
    clear();
    mode = 'run';
    endT = 0;
    box.append(hud.root);
    api.setMenuNav(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
    session = new Session(stage!, hud, sound, save, seed, self(), pals(), party ? send : null, () => party?.isHost ?? true, ended, late);
    input.active = true;
    input.wantLock = true;
    input.lock();
    if (party) send({ t: 'hi', o: pack(save.outfit), run: seed, S: 0 });
  }

  function goCamp() {
    if (!party) return title();
    clear();
    mode = 'camp';
    box.append(hud.root);
    api.setMenuNav(false);
    input.active = true;
    input.wantLock = false;
    input.unlock();
    camp = new Camp(stage!, hud, sound, self(), pals(), send, () => (party?.isHost ? go() : send({ t: 'ask' }, party?.hostId)));
    const bar = el('div', 'ih-campbar');
    const code = el('div', 'ih-code');
    code.append(el('small', '', 'ROOM CODE'), el('b', '', party.code), el('small', '', 'friends: Run with friends → type this in'));
    const copy = button('COPY', () => {
      void navigator.clipboard?.writeText(party?.code ?? '').then(() => (copy.textContent = 'COPIED'), () => {});
    }, 'small');
    bar.append(code, copy, button('WARDROBE', () => wardrobe(), 'small'), button('SETTINGS', () => settings(), 'small'), button('LEAVE', () => title(), 'small quiet'));
    ui.append(bar);
    send({ t: 'hi', o: pack(save.outfit), run: 0, S: 0 });
  }

  function go() {
    if (!party?.isHost || mode === 'run') return;
    const seed = freshSeed();
    send({ t: 'go', seed });
    startRun(seed, false);
  }

  function ended(r: Result) {
    store(save);
    mode = 'results';
    result = r;
    endT = 0;
    revive?.remove();
    revive = null;
    input.wantLock = false;
    input.unlock();
    input.clear();
    api.setMenuNav(true);
    setTimeout(() => {
      if (!stop && mode === 'results' && result === r) results(r);
    }, 700);
  }

  // ---------------------------------------------------------------------------------------------- the end

  function awards(rows: Row[]): Map<number, string> {
    const out = new Map<number, string>();
    const give = (k: number, text: (n: number) => string, least = 1) => {
      const top = rows.filter((r) => !out.has(r.id) && r.sum[k] >= least).sort((a, b) => b.sum[k] - a.sum[k])[0];
      if (top) out.set(top.id, text(top.sum[k]));
    };
    give(4, (n) => `Guardian angel: ${n} saved`);
    give(5, (n) => `Menace: ${n} shoves`, 3);
    give(3, (n) => `Butterfeet: ${n} trips`, 2);
    give(6, (n) => `Most haunting: ${n} boos`, 2);
    give(7, (n) => `Hot potato: ${n} passes`, 2);
    give(1, (n) => `Light-fingered: ${n} coins`, 20);
    for (const r of rows) if (!out.has(r.id)) out.set(r.id, 'Attended');
    return out;
  }

  function fillTable() {
    if (!table || !session) return;
    const rows = session.rows();
    const a = awards(rows);
    table.replaceChildren(
      ...rows.map((r, i) => {
        const d = el('div', r.me ? 'me' : '');
        const dot = el('i');
        dot.style.background = SHIRTS[r.outfit.shirt % SHIRTS.length];
        const who = el('span');
        who.append(el('b', '', r.name), el('small', '', a.get(r.id)));
        d.append(el('em', '', String(i + 1)), dot, who, el('strong', '', r.sum[0].toLocaleString('en')), el('small', '', `${r.sum[2].toLocaleString('en')} m`));
        return d;
      }),
    );
  }

  function results(r: Result) {
    ui.replaceChildren();
    const p = el('div', 'ih-results');
    const pun = ENDINGS[r.why ?? 'fall'] ?? ENDINGS.fall;
    p.append(el('h2', '', pun[Math.floor(r.metres) % pun.length]));
    const mine = r.rows.find((q) => q.me)!;
    if (r.best) p.append(el('div', 'ih-best', 'NEW BEST'));
    const big = el('div', 'ih-total');
    big.append(el('b', '', mine.sum[0].toLocaleString('en')), el('span', '', `${mine.sum[2].toLocaleString('en')} m  ·  +${r.earned.toLocaleString('en')} coins`));
    p.append(big);
    if (party) {
      table = el('div', 'ih-table');
      p.append(table);
      fillTable();
    }
    for (const id of r.goals) p.append(el('div', 'ih-goal', '✓ ' + (GOALS.find((q) => q.id === id)?.text ?? '') + '   +1 multiplier'));
    const b = el('div', 'ih-nav row');
    b.append(button(party ? 'BACK TO CAMP  (E)' : 'RUN AGAIN  (E)', () => (party ? goCamp() : solo()), 'main'), button('WARDROBE', () => wardrobe()), button('MENU', () => title()));
    p.append(b);
    ui.append(p);
  }

  // ---------------------------------------------------------------------------------------------- panels

  function open(name: string, fill: (p: HTMLElement) => void, then?: () => void) {
    close();
    const p = el('div', 'ih-panel');
    const inner = el('div', 'ih-card');
    inner.append(el('h2', '', name));
    fill(inner);
    inner.append(button(name === 'RUN WITH FRIENDS' ? 'BACK' : mode === 'run' ? 'KEEP RUNNING' : 'DONE', () => {
      close();
      then?.();
    }, name === 'RUN WITH FRIENDS' ? 'quiet' : 'main'));
    p.append(inner);
    p.addEventListener('mousedown', (e) => e.stopPropagation());
    panel = p;
    ui.classList.add('has-panel');
    box.append(p);
    if (mode === 'camp') input.active = false;
  }
  function close() {
    panel?.remove();
    panel = null;
    ui.classList.remove('has-panel');
    if (mode === 'camp') input.active = true;
  }

  function wardrobe() {
    const wear = (o: Partial<Outfit>) => {
      Object.assign(save.outfit, o);
      const next = { ...save.outfit };
      save.outfit = next;
      store(save);
      session?.dress(next);
      camp?.dress(next);
      send({ t: 'look', o: pack(next) });
      sound.click();
      wardrobe();
    };
    open('WARDROBE', (p) => {
      p.classList.add('wide');
      const row = (label: string, items: HTMLElement[]) => {
        const d = el('div', 'ih-row');
        const s = el('div', 'ih-swatches');
        s.append(...items);
        d.append(el('span', '', label), s);
        p.append(d);
      };
      const dot = (c: string, on: boolean, name: string, fn: () => void) => {
        const b = el('button', 'ih-dot' + (on ? ' on' : ''));
        b.style.background = c;
        b.setAttribute('aria-label', name);
        b.onclick = fn;
        return b;
      };
      row('Skin', SKINS.map((c, i) => dot(c, save.outfit.skin === i, 'skin ' + (i + 1), () => wear({ skin: i }))));
      row('Shirt', SHIRTS.map((c, i) => dot(c, save.outfit.shirt === i, 'shirt ' + (i + 1), () => wear({ shirt: i }))));
      row('Face', FACES.map((n, i) => button(n, () => wear({ face: i }), 'chip' + (save.outfit.face === i ? ' on' : ''))));
      row(
        `Hat (you have ${save.bank.toLocaleString('en')} coins)`,
        HATS.map((n, i) => {
          const has = save.hats.includes(i);
          const b = button(has ? n : `${n} · ${HAT_COST[i]}`, () => {
            if (!has) {
              if (save.bank < HAT_COST[i]) return;
              save.bank -= HAT_COST[i];
              save.hats.push(i);
              sound.goal();
            }
            wear({ hat: i });
          }, 'chip' + (save.outfit.hat === i ? ' on' : '') + (has ? '' : ' buy'));
          if (!has && save.bank < HAT_COST[i]) b.disabled = true;
          return b;
        }),
      );
    });
  }

  function sliders(p: HTMLElement) {
    const slide = (label: string, v: number, lo: number, hi: number, fn: (v: number) => void) => {
      const l = el('label', 'ih-slide');
      const i = el('input');
      i.type = 'range';
      i.min = String(lo);
      i.max = String(hi);
      i.step = '0.01';
      i.value = String(v);
      i.oninput = () => {
        fn(Number(i.value));
        store(save);
      };
      l.append(el('span', '', label), i);
      p.append(l);
    };
    slide('Volume', save.vol, 0, 1, (v) => (sound.volume = save.vol = v));
    slide('Mouse speed', save.sens, 0.2, 3, (v) => (save.sens = v));
    const q = el('div', 'ih-row');
    const s = el('div', 'ih-swatches');
    for (const [k, n] of [['auto', 'Auto'], ['low', 'Fast'], ['medium', 'Medium'], ['high', 'Fancy']] as [Quality, string][])
      s.append(button(n, () => {
        save.quality = k;
        store(save);
        if (stage) stage.quality = k;
        s.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.textContent === n));
      }, 'chip' + (save.quality === k ? ' on' : '')));
    q.append(el('span', '', 'Graphics'), s);
    p.append(q);
  }
  const settings = () => open('SETTINGS', sliders);

  function how() {
    open('HOW TO PLAY', (p) => {
      p.classList.add('wide');
      p.append(el('p', '', 'You never stop running. Lean, jump, slide and take the corners. Trip once and the hands are on you; trip again and they’ve got you.'));
      const g = el('div', 'ih-keys');
      for (const [k, t] of [
        ['Mouse', 'lean side to side'], ['A  D', 'turn left or right at corners (hold to steer)'], ['W', 'jump'], ['S', 'slide (in the air: drop fast)'],
        ['Shift', 'ZOOMIES, when the coin bar is full'], ['Q', 'use the relic in your pocket'], ['E', 'save a friend, or throw them the idol'], ['F', 'shout (it knows what’s coming)'],
        ['Left click', 'smash boarded doors, shove friends'], ['Right click', 'hold to look behind you'],
      ])
        g.append(el('kbd', '', k), el('span', '', t));
      p.append(g);
      p.append(el('p', '', 'With friends: the idol pays its carrier double but gets hot, so keep passing it (every pass raises the score multiplier). If someone goes down, a friend nearby has about two seconds to press E. Miss it and they’re a ghost until the next shrine.'));
    });
  }

  function friends(note = '') {
    open('RUN WITH FRIENDS', (p) => {
      const err = el('p', 'ih-note', note);
      const busy = (t: string) => (err.textContent = t);
      p.append(button('MAKE A ROOM', () => {
        busy('Opening a room…');
        api.party.host().then(enter, (e: Error) => busy(e.message));
      }, 'main'));
      const f = el('form', 'ih-join');
      const i = el('input');
      i.maxLength = 6;
      i.placeholder = 'CODE';
      i.autocomplete = 'off';
      i.spellcheck = false;
      i.setAttribute('aria-label', 'Room code');
      const b = el('button', 'ih-btn', 'JOIN');
      b.type = 'submit';
      f.append(i, b);
      const join = (code: string) => {
        if (!code) return busy('Type the code your friend can see.');
        busy('Joining…');
        api.party.join(code).then(enter, (e: Error) => busy(e.message));
      };
      f.onsubmit = (e) => {
        e.preventDefault();
        join(i.value.trim().toUpperCase());
      };
      p.append(el('p', '', 'Or join a friend with their code:'), f, err);
      const list = el('div', 'ih-rooms');
      p.append(list);
      api.party.list().then((rooms: PartyInfo[]) => {
        if (rooms.length) list.append(el('p', '', 'Open rooms:'));
        for (const r of rooms.slice(0, 8)) list.append(button(`${r.host}  ·  ${r.players}/${r.max}`, () => join(r.code), 'chip'));
      }, () => {});
    });
  }

  // ---------------------------------------------------------------------------------------------- the room

  function enter(p: Party) {
    if (stop) return p.leave();
    if (party) party.leave();
    party = p;
    looks.clear();
    lateOk = true;
    close();
    offs = [
      p.onMessage((from, d) => {
        const m = readMsg(d);
        if (m && party === p) hear(from, m);
      }),
      p.onMembers(() => {
        if (party !== p) return;
        const ids = new Set(p.members.map((m) => m.id));
        for (const id of [...looks.keys()])
          if (!ids.has(id)) {
            looks.delete(id);
            session?.leave(id);
            camp?.leave(id);
          }
        // Somebody new may not know what we look like, or that we're mid-run.
        hello();
      }),
      p.onClose((why) => {
        if (party !== p) return;
        party = null;
        title(why || 'Disconnected.');
      }),
    ];
    goCamp();
  }
  let known = 0;
  function hello() {
    if (!party || party.members.length === known) return;
    if (party.members.length > known) send({ t: 'hi', o: pack(save.outfit), run: mode === 'run' && session && !session.over ? session.seed : 0, S: 0 });
    known = party.members.length;
  }

  function hear(from: number, m: Msg) {
    if (m.t === 'hi' || m.t === 'look') {
      looks.set(from, unpack(m.o));
      const p = pals().find((q) => q.id === from);
      if (p) {
        camp?.join(p);
        if (mode === 'run' && m.t === 'hi' && m.run === session?.seed) {
          session?.join(p);
          session?.tell();
        }
        else if (m.t === 'look') session?.hear(from, m);
      }
      // We've walked in on a run: join it as a ghost until the next shrine.
      if (m.t === 'hi' && m.run && mode === 'camp' && lateOk) {
        lateOk = false;
        startRun(m.run, true);
      }
      return;
    }
    if (m.t === 'ask') return go();
    if (m.t === 'go') {
      if (from !== party?.hostId) return;
      lateOk = false;
      startRun(m.seed, false);
      return;
    }
    camp?.hear(from, m);
    session?.hear(from, m);
    if (m.t === 'sum') fillTable();
  }

  function leaveParty() {
    offs.forEach((f) => f());
    offs = [];
    known = 0;
    const p = party;
    party = null;
    p?.leave();
  }

  // ---------------------------------------------------------------------------------------------- pausing

  function pause() {
    if (mode !== 'run' || paused || performance.now() - toldPause < 200) return;
    toldPause = performance.now();
    paused = true;
    input.unlock();
    input.active = false;
    api.setMenuNav(true);
    open(party ? 'STILL RUNNING…' : 'PAUSED', (p) => {
      sliders(p);
      p.append(button(party ? 'LEAVE THE ROOM' : 'QUIT TO MENU', () => title(), 'quiet'));
    }, resume);
  }
  function resume() {
    if (!paused) return;
    toldPause = performance.now();
    paused = false;
    close();
    api.setMenuNav(false);
    input.active = true;
    input.clear();
    input.lock();
  }
  input.onUnlock = () => {
    if (mode === 'run' && !session?.over && !session?.waiting) pause();
  };
  onEscape(() => {
    if (!stage) return api.exit();
    if (mode === 'run' && paused) {
      if (performance.now() - toldPause > 200) resume();
    } else if (panel) close();
    else if (mode === 'run') pause();
    else if (mode === 'results') {
      if (party) goCamp();
      else title();
    } else if (mode === 'camp') title();
    else api.exit();
  });

  // ---------------------------------------------------------------------------------------------- the loop

  function offerRevive() {
    const w = session?.waiting ?? null;
    if (!w) {
      revive?.remove();
      revive = null;
      return;
    }
    const total = save.bank + session!.me.coins;
    const can = total >= w.cost;
    if (!revive) {
      revive = el('div', 'ih-revive');
      const bar = el('div', 'ih-bar');
      bar.append(el('i'));
      revive.append(el('h3', '', can ? 'BRIBE THE HANDS?' : 'NO COINS, NO MERCY'));
      if (can) {
        const r = el('p');
        r.append(el('kbd', '', 'E'), el('span', '', `get back up for ${w.cost} coins (you have ${total.toLocaleString('en')})`));
        revive.append(r);
      }
      const q = el('p');
      q.append(el('kbd', '', 'F'), el('span', '', 'that’s enough'));
      revive.append(q, bar);
      ui.append(revive);
    }
    (revive.querySelector('.ih-bar i') as HTMLElement).style.transform = `scaleX(${(w.left / 6).toFixed(3)})`;
    if (input.hit('f')) session!.finish();
    else if (input.hit('e') && can && session!.payUp()) {
      store(save);
      if (!input.locked) input.lock();
    } else if (!can && w.left < 4) session!.finish();
  }

  function tick(now: number) {
    if (stop) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016);
    last = now;
    step(dt);
  }

  function step(dt: number) {
    const st = stage!;
    const s = session;
    if (mode === 'title' && s) {
      // The menu's runner has the hands on its heels for ever.
      s.me.nearT = 1.5;
      s.me.opening = true;
      s.tour = Math.PI * 0.86 + Math.sin(st.time * 0.17) * 0.22;
      s.frame(Math.min(dt, 0.05), input);
      if (!s.me.alive) demo();
    } else if (mode === 'camp') camp?.frame(dt, input);
    else if (mode === 'run' && s) {
      if (!paused || party) {
        if (session) offerRevive();
        if (mode === 'run') s.frame(dt, input);
      } else dt = 0;
    } else if (mode === 'results' && s) {
      endT += dt;
      s.idleFrame(dt);
      sound.heat = 0;
      sound.update(0);
      input.active = !panel;
      if (endT > 1.1 && input.hit('e') && !panel) {
        if (party) goCamp();
        else solo();
      }
    }
    const g = session?.me.seg;
    st.draw(dt, session && g ? g.y0 + (g.y1 - g.y0) * Math.min(1, Math.max(0, session.me.s / g.len)) : 0);
  }

  Stage.create(box, save.quality).then(
    (s) => {
      if (stop) return s.dispose();
      stage = s;
      loading.remove();
      title();
      raf = requestAnimationFrame(tick);
      if (import.meta.env.DEV) (window as unknown as { __idol: unknown }).__idol = { get session() { return session; }, get camp() { return camp; }, get mode() { return mode; }, get party() { return party; }, stage: s, save, step, solo, input, startRun, halt: () => cancelAnimationFrame(raf) };
    },
    (e: Error) => {
      console.error('[idol-hands]', e);
      loading.textContent = 'The temple didn’t load. Check your connection and try again.';
    },
  );

  return () => {
    stop = true;
    cancelAnimationFrame(raf);
    store(save);
    leaveParty();
    session?.dispose();
    camp?.dispose();
    input.dispose();
    sound.dispose();
    stage?.dispose();
    box.remove();
  };
}
