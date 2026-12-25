// Every screen that isn't the flight itself: home, events, the hangar, the Most Wanted file, settings, pause, results
// and the loading card. They're all real buttons over the live hangar, so a controller can walk them.

import type { Assist } from '../core/assist.ts';
import { CRAFT, loadout, NO_LEVELS, PAINTS, PERKS, RANKS, rankOf, UPGRADE_MAX, UPGRADES, type CraftId } from '../core/craft.ts';
import { dailyFor, dateOf, dayOf, fmtDay, fmtKm, fmtLeft, REACH, reachMedal, shareText, streakOf, untilNext, WEEKDAYS, weekOf, type Daily } from '../core/daily.ts';
import { BOSSES, FOES, foeDef, type AnyFoe } from '../core/foes.ts';
import { clamp01, fmtDelta, fmtInt, fmtTime } from '../core/math.ts';
import type { Stats } from '../core/run.ts';
import { LEVELS, RIVALS, type Level } from '../core/roster.ts';
import { flown, MEDALS, medalFor, unlocked, unlockNeeds, type Medal, type Outcome, type Quality, type Save, type Settings } from '../core/save.ts';
import { Track } from '../core/track.ts';
import { TRACKS, trackById, type TrackDef } from '../core/tracks.ts';
import { accentOf, paintWorld } from './art.ts';
import { pickNext, type Dir } from '../../../client/pad.ts';
import type { Crew, Mate } from '../crew.ts';
import { btn, el, icon, svg } from './dom.ts';
import { face } from './faces.ts';
import { KPH } from './hud.ts';

export type Screen = 'home' | 'daily' | 'events' | 'friends' | 'hangar' | 'wanted' | 'settings' | 'pause' | 'results' | 'loading' | '';
type Tab = 'craft' | 'paint' | 'perks' | 'upgrades';

export interface Host {
  save: Save;
  settings: Settings;
  touch: boolean;
  crew: Crew;
  /** Sends the crew any best of yours they haven't got. */
  share(): Promise<void>;
  /** A time trial. */
  fly(t: TrackDef): void;
  flyDaily(): void;
  photo(): void;
  /** Watch the run just flown. */
  replay(): void;
  exit(): void;
  resume(): void;
  restart(): void;
  quit(): void;
  /** Something in the save changed: store it and show it on the craft. */
  changed(): void;
  setsChanged(): void;
  /** Try something on before buying it. */
  preview(craft: CraftId, paint: string): void;
  showFoe(id: AnyFoe | ''): void;
  viewAt(v: 'home' | 'craft' | 'back' | 'hero' | 'wide', sx: number, sy: number): void;
  soundOf(k: 'tick' | 'press' | 'deny' | 'buy'): void;
  owns(id: string): boolean;
  buy(id: string, cost: number, rank?: number): boolean;
  level(id: (typeof UPGRADES)[number]['id']): boolean;
  quality(): string;
}

export interface RaceResult {
  def: TrackDef | null;
  /** Seen already: no need to count it all up again. */
  seen?: boolean;
  /** The Daily Run this was, if it was one. */
  day: Daily | null;
  title: string;
  time: number;
  penalty: number;
  splits: number[];
  prevSplits: number[];
  score: number;
  dist: number;
  stage: number;
  /** The finishing order of a race against the class (i is -1 for you), or null. */
  order: { i: number; time: number }[] | null;
  level: Level;
  stats: Stats;
  out: Outcome;
}

export class Menus {
  readonly root = el('div', 'cx-menu');
  screen: Screen = '';
  private body = el('div', 'cx-screen');
  private tab: Tab = 'craft';
  private pick: TrackDef = TRACKS[0];
  private back: Screen = 'home';
  private foe: AnyFoe = 'sidekick';
  private loadBar: HTMLElement | null = null;
  private raf = 0;
  /** Ticks the countdown to the next Daily Run. */
  private clock: ReturnType<typeof setInterval> | undefined;

  constructor(private host: Host) {
    this.root.append(this.body);
    this.root.addEventListener('pointerover', (e) => {
      if ((e.target as Element).closest?.('button')) this.host.soundOf('tick');
    });
    this.root.addEventListener('click', (e) => {
      const b = (e.target as Element).closest?.('button');
      if (b && !b.dataset.quiet) this.host.soundOf('press');
    });
  }

  /** Arrow keys walk the buttons the way a controller's D-pad does. */
  key(e: KeyboardEvent): boolean {
    const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as Record<string, Dir>)[e.key];
    const cur = document.activeElement as HTMLElement | null;
    if (!dir || !this.screen || (cur instanceof HTMLInputElement && (dir === 'left' || dir === 'right'))) return false;
    const all = [...this.body.querySelectorAll<HTMLElement>('button:not([disabled]), input')].filter((b) => b.offsetWidth > 0);
    const box = (b: HTMLElement) => {
      const r = b.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    if (!cur || !all.includes(cur)) (this.body.querySelector<HTMLElement>('[data-autofocus]') ?? all[0])?.focus();
    else {
      const rest = all.filter((b) => b !== cur);
      rest[pickNext(box(cur), rest.map(box), dir)]?.focus();
    }
    document.activeElement?.scrollIntoView({ block: 'nearest' });
    this.host.soundOf('tick');
    return true;
  }

  /** Esc. False when there's nowhere further back (the game leaves). */
  goBack(): boolean {
    if (this.screen === 'home') return false;
    if (this.screen === 'pause') this.host.resume();
    else if (this.screen === 'settings') this.open(this.back);
    else if (this.screen === 'results') this.host.quit();
    else if (this.screen === 'loading') return true;
    else this.open('home');
    return true;
  }

  open(s: Screen, arg?: unknown) {
    cancelAnimationFrame(this.raf);
    clearInterval(this.clock);
    if (s === 'settings' && this.screen !== 'settings') this.back = this.screen;
    const was = this.screen;
    this.screen = s;
    this.root.dataset.s = s;
    this.root.classList.toggle('on', s !== '');
    if (was === 'wanted' && s !== 'wanted') this.host.showFoe('');
    this.body.replaceChildren();
    if (!s) return;
    const b = this.body;
    b.className = `cx-screen s-${s}`;
    if (s === 'home') this.home(b);
    else if (s === 'daily') this.daily(b);
    else if (s === 'events') this.events(b);
    else if (s === 'friends') this.friends(b, arg as string | undefined);
    else if (s === 'hangar') this.hangar(b);
    else if (s === 'wanted') this.wanted(b);
    else if (s === 'settings') this.settings(b);
    else if (s === 'pause') this.pause(b, arg as { title: string; sub: string });
    else if (s === 'results') this.results(b, arg as RaceResult);
    else if (s === 'loading') this.loading(b, arg as { def: TrackDef; title: string; sub: string });
    b.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
  }

  private head(title: string, sub = ''): HTMLElement {
    const s = this.host.save;
    const r = rankOf(s.xp);
    const xp = el('div', 'cx-xp', '', el('i'));
    (xp.firstChild as HTMLElement).style.width = `${r.into * 100}%`;
    return el('header', 'cx-head', '',
      btn('cx-back', 'BACK', () => this.goBack()),
      el('div', 'cx-ht', '', el('h2', '', title), sub ? el('p', '', sub) : null),
      el('div', 'cx-who', '', el('div', '', '', el('b', '', r.name), xp), el('div', 'cx-cr', '', el('b', '', fmtInt(s.credits)), el('small', '', 'CREDITS'))),
    );
  }

  // -------------------------------------------------------------------------------------------------- home

  /** What the big button does: the first track you haven't finished, then the first you haven't taken gold on. */
  next(): TrackDef {
    const s = this.host.save;
    const open = TRACKS.filter((t) => unlocked(s, t));
    const done = (t: TrackDef) => s.best[t.id]?.medal === 3;
    return open.find((t) => !flown(s, t.id)) ?? open.find((t) => !done(t)) ?? open[open.length - 1];
  }

  private home(b: HTMLElement) {
    const h = this.host;
    const s = h.save;
    h.viewAt('home', h.touch && innerHeight > innerWidth ? 0 : 0.17, innerHeight > innerWidth ? -0.13 : 0.02);
    const next = this.next();
    const fresh = s.runs === 0;
    const r = rankOf(s.xp);
    const golds = TRACKS.filter((t) => s.best[t.id]?.medal === 3).length;
    const xp = el('div', 'cx-xp', '', el('i'));
    (xp.firstChild as HTMLElement).style.width = `${r.into * 100}%`;
    const logo = el('div', 'cx-logo', '', el('h1', '', 'CADETS'), el('p', '', 'FLIGHT ACADEMY  //  2500'));
    const fly = btn('cx-go', '', () => h.fly(next), el('b', '', 'FLY'), el('span', '', `${fresh ? 'FIRST FLIGHT' : 'TIME TRIAL'}: ${next.name}`));
    fly.dataset.autofocus = '';
    const nav = el('nav', 'cx-nav', '',
      fly,
      this.dayCard(),
      btn('cx-nb', 'TIME TRIALS', () => this.open('events'), el('small', '', `${golds} OF ${TRACKS.length} GOLD`)),
      btn('cx-nb', 'FRIENDS', () => this.open('friends'), el('small', '', h.crew.code ? `CREW ${h.crew.code}` : 'RACE THEIR GHOSTS')),
      btn('cx-nb', 'HANGAR', () => this.open('hangar'), el('small', '', `${fmtInt(s.credits)} CR`)),
      btn('cx-nb', 'MOST WANTED', () => this.open('wanted'), el('small', '', `${fmtInt(s.kills)} DOWNED`)),
      el('div', 'cx-nl', '', btn('cx-text', 'SETTINGS', () => this.open('settings')), btn('cx-text', 'LEAVE', () => h.exit())),
    );
    const id = el('div', 'cx-id', '', el('small', '', 'PILOT'), el('b', '', r.name), xp, el('small', '', r.next ? `${fmtInt(r.next)} XP TO ${RANKS[r.i + 1].name}` : 'TOP OF THE BOARD'));
    b.append(logo, nav, id);
  }

  // -------------------------------------------------------------------------------------------------- the Daily

  /** Runs `f` every second with the time left; if the day turns over while you're looking, the screen is drawn afresh. */
  private countdown(f: (left: string) => void, fresh = true) {
    const n = dayOf(new Date());
    const tick = () => {
      const now = new Date();
      if (fresh && dayOf(now) !== n) this.open(this.screen);
      else f(fmtLeft(untilNext(now)));
    };
    tick();
    this.clock = setInterval(tick, 1000);
  }
  /** Monday to Sunday: a medal, a dash for a day flown without one, nothing for a day missed. */
  private week(today: number): HTMLElement {
    const box = el('div', 'cx-week');
    weekOf(today).forEach((n, i) => {
      const d = this.host.save.daily.log[n];
      const c = el('div', `${n === today ? 'now' : ''} ${n > today ? 'later' : ''} ${d ? 'did' : ''}`, '', el('small', '', WEEKDAYS[i]), d?.m ? (icon('gold', `cx-i m${d.m}`) as unknown as Node) : el('i', '', d ? '–' : ''));
      c.title = `${fmtDay(n)}: ${d ? `${fmtKm(d.d)}, ${MEDALS[d.m] === 'none' ? 'no medal' : MEDALS[d.m]}` : n > today ? 'to come' : 'not flown'}`;
      box.append(c);
    });
    return box;
  }
  /** Today's, on the front page. */
  private dayCard(): HTMLElement {
    const s = this.host.save;
    const n = dayOf(new Date());
    const D = dailyFor(n);
    const did = s.daily.log[n];
    const run = streakOf(s.daily, n);
    const left = el('span', 'cx-dl');
    const card = btn(`cx-day ${did ? 'did' : ''}`, '', () => this.open('daily'),
      el('div', 'cx-dh', '', el('small', '', `THE DAILY #${n}`), left),
      el('b', '', 'HOW FAR CAN YOU GET?'),
      el('i', '', D.twists.map((t) => t.name).join(' + ')),
      el('div', 'cx-df', '', el('span', '', did?.d ? `${fmtKm(did.d)}${did.m ? `, ${MEDALS[did.m].toUpperCase()}` : ''}` : 'ONE ENDLESS ROAD, THE SAME FOR EVERYONE'), run > 1 || (run && !did) ? el('em', '', `${run} DAY${run > 1 ? 'S' : ''} IN A ROW`) : el('em')));
    card.style.setProperty('--c', accentOf(D.def.world, D.def.mood));
    this.countdown((t) => (left.textContent = `NEXT IN ${t}`));
    return card;
  }

  private daily(b: HTMLElement) {
    const h = this.host;
    const s = h.save;
    const n = dayOf(new Date());
    const D = dailyFor(n);
    const { def, kit } = D;
    const board = `day-${n}`;
    h.viewAt('wide', 0, 0);
    b.style.setProperty('--c', accentOf(def.world, def.mood));
    const did = s.daily.log[n];
    const run = streakOf(s.daily, n);
    const art = el('canvas', 'cx-dart');
    art.width = 900;
    art.height = 300;
    paintWorld(art, def.world, def.mood, def.seed);
    const twists = el('div', 'cx-tw');
    for (const t of D.twists) twists.append(el('div', '', '', el('b', '', t.name), el('span', '', t.does)));
    const med = (m: 1 | 2 | 3) => el('div', `cx-mt m${m} ${did && did.m >= m ? 'got' : ''}`, '', icon('gold') as unknown as Node, el('span', '', MEDALS[m].toUpperCase()), el('b', '', `${REACH[m - 1]} km`));
    const craft = CRAFT.find((c) => c.id === D.craft)!;
    const perk = PERKS.find((p) => p.id === kit.perk)!;
    const fly = btn('cx-go small', '', () => h.flyDaily(), el('b', '', did ? 'AGAIN' : 'FLY IT'), el('span', '', did ? 'YOUR BEST ONE COUNTS' : 'IT ENDS WHEN YOU DO'));
    fly.dataset.autofocus = '';
    const left = el('b');
    const stat = (name: string, v: string | HTMLElement) => el('div', '', '', el('small', '', name), typeof v === 'string' ? el('b', '', v) : v);
    b.append(this.head(`THE DAILY #${n}`, `${fmtDay(n)} ${dateOf(n).y}. One endless road, the same for everyone. It speeds up until it gets you.`),
      el('div', 'cx-two', '',
        el('div', 'cx-dmain', '', el('div', 'cx-dtop', '', art, el('span', 'cx-kind', 'NO FINISH LINE'), el('h3', '', 'HOW FAR CAN YOU GET?'), el('i', '', 'A new world every ten kilometres')), twists,
          el('p', 'cx-loan', '', el('small', '', 'TODAY’S LOANER'), el('b', '', craft.name), el('span', '', `${kit.rack} missiles, ${perk.name}. ${perk.about}`))),
        el('aside', 'cx-brief', '', el('div', 'cx-mts', '', med(3), med(2), med(1)),
          did?.d ? el('div', 'cx-dyou', '', stat('YOUR BEST', fmtKm(did.d)), stat('FIRST GO', fmtKm(did.first)), stat('GOES', String(did.goes))) : null,
          fly, this.mates(board), did?.d ? this.copyBtn(n) : null,
          this.week(n), el('div', 'cx-dyou', '', stat('IN A ROW', String(run)), stat('LONGEST', String(s.daily.best)), stat('NEXT ONE IN', left)))));
    this.countdown((t) => (left.textContent = t));
  }

  /** Puts the day's result on the clipboard; if the browser won't have it, shows the text ready to copy by hand. */
  private copyBtn(n: number): HTMLElement {
    const text = shareText(this.host.save.daily, n, dayOf(new Date()), this.link());
    const box = el('div', 'cx-copy');
    const done = (ok: boolean) => {
      if (ok) {
        b.firstElementChild!.textContent = 'COPIED';
        setTimeout(() => (b.firstElementChild!.textContent = 'COPY RESULT'), 1800);
        return;
      }
      const t = el('textarea');
      t.readOnly = true;
      t.rows = text.split('\n').length;
      t.value = text;
      t.setAttribute('aria-label', 'Your result');
      box.replaceChildren(t, el('small', '', this.host.touch ? 'Press and hold to copy this' : 'Press Ctrl+C (or Cmd+C) to copy this'));
      t.focus();
      t.select();
    };
    const b = btn('cx-nb', 'COPY RESULT', () => {
      // A refusal, or a browser with no clipboard at all: try the old way before giving up.
      const old = () => {
        const t = el('textarea');
        t.value = text;
        t.style.cssText = 'position:fixed;opacity:0';
        box.append(t);
        t.select();
        let ok = false;
        try {
          ok = document.execCommand('copy');
        } catch {
          /* by hand, then */
        }
        t.remove();
        b.focus();
        done(ok);
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => done(true), old);
      else old();
    }, el('small', '', 'FOR THE GROUP CHAT'));
    box.append(b);
    return box;
  }

  // -------------------------------------------------------------------------------------------------- events

  private events(b: HTMLElement) {
    const h = this.host;
    const s = h.save;
    h.viewAt('wide', 0, 0);
    if (!unlocked(s, this.pick)) this.pick = this.next();
    const grid = el('div', 'cx-cards');
    const side = el('aside', 'cx-brief');
    const cards = new Map<string, HTMLButtonElement>();
    const choose = (t: TrackDef) => {
      this.pick = t;
      for (const [id, c] of cards) c.classList.toggle('sel', id === t.id);
      this.brief(side, t);
    };
    for (const t of TRACKS) {
      const best = s.best[t.id];
      const open = unlocked(s, t);
      const top = h.crew.board(t.id)[0];
      const c = el('canvas');
      c.width = 420;
      c.height = 236;
      paintWorld(c, t.world, t.mood, t.seed);
      const card = btn(`cx-card2 ${open ? '' : 'locked'}`, '', () => (open && this.pick === t && matchMedia('(min-width:900px)').matches && card.dataset.twice ? h.fly(t) : (choose(t), (card.dataset.twice = '1'))), c, el('span', 'cx-kind', t.kind === 'hunt' ? 'BOSS' : 'SPRINT'), el('b', '', t.name), el('i', '', t.place));
      card.style.setProperty('--c', accentOf(t.world, t.mood));
      if (!open) card.append(el('span', 'cx-lock', '', icon('lock') as unknown as Node));
      else {
        if (best) card.append(el('span', `cx-med m${best.medal}`, '', icon('gold') as unknown as Node), el('span', 'cx-pb', fmtTime(best.time)));
        // Whose track it is: only worth saying once there's somebody to take it from.
        if (top && h.crew.board(t.id).length > 1) card.append(el('span', `cx-pl ${top.you ? 'won' : ''}`, top.you ? 'YOURS' : `${top.name} LEADS`));
      }
      cards.set(t.id, card);
      grid.append(card);
    }
    b.append(this.head('TIME TRIALS', 'You, the clock, and your friends’ ghosts.'), el('div', 'cx-two', '', grid, side));
    choose(this.pick);
    cards.get(this.pick.id)!.dataset.autofocus = '';
  }

  private brief(side: HTMLElement, t: TrackDef) {
    const h = this.host;
    const s = h.save;
    const best = s.best[t.id];
    const open = unlocked(s, t);
    side.style.setProperty('--c', accentOf(t.world, t.mood));
    const med = (m: Medal, time: number) => el('div', `cx-mt m${m} ${best && best.medal >= m ? 'got' : ''}`, '', icon('gold') as unknown as Node, el('span', '', MEDALS[m].toUpperCase()), el('b', '', fmtTime(time)));
    const who = [...new Set(t.fights.flatMap((f) => f.foes).filter((x) => x !== 'sidekick'))] as AnyFoe[];
    if (t.boss) who.push(t.boss.id);
    const chips = el('div', 'cx-chips');
    for (const id of who) {
      const known = s.met.includes(id);
      const c = el('span', id in BOSSES ? 'boss' : '', known ? foeDef(id).name : id in BOSSES ? 'BOSS: UNKNOWN' : 'UNKNOWN');
      if (known) c.style.setProperty('--c', foeDef(id).color);
      chips.append(c);
    }
    const needs = unlockNeeds(t);
    const others = h.crew.board(t.id).filter((m) => !m.you).length;
    const go = open
      ? btn('cx-go small', '', () => h.fly(t), el('b', '', 'RACE'), el('span', '', others ? `AGAINST ${others} FRIEND${others > 1 ? 'S' : ''}` : best ? `BEAT YOUR ${fmtTime(best.time)}` : 'SET THE FIRST TIME'))
      : el('p', 'cx-need', `Finish ${needs?.name ?? ''} to open this one.`);
    side.replaceChildren(el('small', 'cx-kind', t.kind === 'hunt' ? 'BOSS AT THE END' : 'SPRINT'), el('h3', '', t.name), el('p', 'cx-blurb', t.blurb), map(t), el('div', 'cx-mts', '', med(3, t.medals.gold), med(2, t.medals.silver), med(1, t.medals.bronze)), go, ...(open ? [this.mates(t.id)] : []), chips);
  }

  // -------------------------------------------------------------------------------------------------- friends

  private link(): string {
    return `${location.origin}/play/cadets${this.host.crew.code ? `?crew=${this.host.crew.code}` : ''}`;
  }
  /** Boards on screen now, so they can be filled in again when news arrives. */
  private live: { box: HTMLElement; board: string }[] = [];
  /** The crew's best on one board. */
  private mates(board: string): HTMLElement {
    const box = el('div', 'cx-mates');
    this.live.push({ box, board });
    this.fill(box, board);
    return box;
  }
  private fill(box: HTMLElement, board: string) {
    const c = this.host.crew;
    const far = board.startsWith('day-');
    const all = c.board(board);
    const row = (m: Mate, i: number) => el('div', m.you ? 'you' : '', '', el('i', '', String(i + 1)), el('b', '', m.you ? 'YOU' : m.name), el('span', '', far ? fmtKm(m.v) : fmtTime(m.v)));
    // Five is plenty; if you're further down, the last line is yours.
    const me = all.findIndex((m) => m.you);
    const rows = all.slice(0, 5).map(row);
    if (me >= 5) rows[4] = row(all[me], me);
    if (!rows.length) rows.push(el('p', '', c.code ? 'Nobody’s set one yet. Go first.' : 'Start a crew under FRIENDS to race their ghosts here.'));
    box.replaceChildren(el('small', '', c.code ? `CREW ${c.code}` : 'FRIENDS'), ...rows);
  }
  crewChanged() {
    this.live = this.live.filter((q) => q.box.isConnected);
    for (const q of this.live) this.fill(q.box, q.board);
    // Not while they're typing, or being asked if they're sure.
    if (this.screen === 'friends' && !this.body.querySelector('[data-asking]') && !this.body.contains(document.activeElement instanceof HTMLInputElement ? document.activeElement : null)) this.open('friends');
  }
  /** Opened from somebody's invitation. */
  invited(code: string) {
    this.open('friends', code);
  }

  private friends(b: HTMLElement, invite?: string) {
    const h = this.host;
    const c = h.crew;
    h.viewAt('wide', 0, 0);
    const box = el('div', 'cx-crew');
    const msg = el('p', 'cx-cmsg');
    msg.setAttribute('role', 'status');
    let busy = false;
    /** Does something that needs the server, and says how it went. */
    const go = (f: () => Promise<void>, doing: string) => {
      if (busy) return;
      busy = true;
      msg.className = 'cx-cmsg';
      msg.textContent = doing;
      f().then(() => {
        busy = false;
        if (this.screen === 'friends') this.open('friends');
      }, (e: Error) => {
        busy = false;
        msg.className = 'cx-cmsg bad';
        msg.textContent = e.message;
        h.soundOf('deny');
      });
    };
    const field = (label: string, value: string, max: number, hint: string) => {
      const i = el('input', 'cx-in');
      i.maxLength = max;
      i.value = value;
      i.placeholder = hint;
      i.autocomplete = 'off';
      i.spellcheck = false;
      i.setAttribute('aria-label', label);
      return i;
    };
    const name = field('Your name', c.name, 16, 'YOUR NAME');
    name.addEventListener('change', () => {
      c.name = name.value.trim();
      if (c.code) go(() => c.rename(name.value), 'Saving your name…');
    });
    const who = el('label', 'cx-cf', '', el('small', '', 'YOUR NAME, AS FRIENDS SEE IT'), name);
    const named = () => {
      if (name.value.trim()) return true;
      msg.className = 'cx-cmsg bad';
      msg.textContent = 'Put your name in first, so they know who beat them.';
      name.focus();
      return false;
    };
    const joined = async () => {
      await c.rename(name.value);
      await h.share();
    };
    if (!c.code || (invite && invite !== c.code)) {
      const code = field('Crew code', invite ?? '', 5, 'ABCDE');
      code.classList.add('code');
      code.addEventListener('input', () => (code.value = code.value.toUpperCase().replace(/[^A-Z]/g, '')));
      const join = btn('cx-go small', '', () => named() && go(() => c.join(code.value).then(joined), 'Joining…'), el('b', '', 'JOIN'), el('span', '', c.code ? `LEAVES YOUR PLACE IN ${c.code} AS IT IS` : 'THEIR TIMES, THEIR GHOSTS'));
      const start = btn('cx-nb', 'START A CREW', () => named() && go(() => c.start().then(joined), 'Starting a crew…'), el('small', '', 'GET A CODE TO SHARE'));
      for (const i of [name, code]) i.addEventListener('keydown', (e) => e.key === 'Enter' && join.click());
      if (invite) join.dataset.autofocus = '';
      else start.dataset.autofocus = '';
      box.append(who, el('label', 'cx-cf', '', el('small', '', invite ? 'YOU’VE BEEN INVITED TO CREW' : 'GOT A CODE FROM A FRIEND?'), code), join, msg);
      if (!c.code) box.append(el('div', 'cx-or', 'OR'), start);
      else box.append(btn('cx-nb', `STAY IN ${c.code}`, () => this.open('friends')));
      b.append(this.head('FRIENDS', 'Join a crew and race each other’s ghosts on every track, whenever you like.'), box);
      return;
    }
    const copy = btn('cx-go small', '', () => {
      const text = `Race me in CADETS: ${this.link()}`;
      const said = copy.lastElementChild!;
      const ok = () => (said.textContent = 'COPIED. PASTE IT IN THE GROUP CHAT');
      if (h.touch && navigator.share) navigator.share({ text }).catch(() => {});
      else if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(ok, () => (said.textContent = this.link()));
      else said.textContent = this.link();
    }, el('b', '', 'INVITE'), el('span', '', 'SEND THEM THIS LINK'));
    copy.dataset.autofocus = '';
    const people = el('div', 'cx-ppl');
    for (const m of c.info?.members ?? []) people.append(el('span', c.isYou(m.id) ? 'you' : '', c.isYou(m.id) ? `${m.name} (YOU)` : m.name));
    let sure = false;
    const leave = btn('cx-text', 'LEAVE THIS CREW', () => {
      if (!sure) {
        sure = true;
        leave.dataset.asking = '';
        leave.firstElementChild!.textContent = 'SURE? YOUR TIMES COME OFF THEIR BOARD';
        return;
      }
      go(() => c.leave(), 'Leaving…');
    });
    box.append(el('small', '', 'YOUR CREW’S CODE'), el('b', 'cx-code', c.code), copy, people, who, msg, leave);
    const boards = el('div', 'cx-cb');
    const n = dayOf(new Date());
    const add = (title: string, board: string, color: string) => {
      const q = el('section', '', '', el('h3', '', title), this.mates(board));
      q.style.setProperty('--c', color);
      boards.append(q);
    };
    add(`THE DAILY #${n}`, `day-${n}`, 'var(--hot)');
    for (const t of TRACKS) if (c.board(t.id).length) add(t.name, t.id, accentOf(t.world, t.mood));
    b.append(this.head('FRIENDS', 'Everybody’s best. Pick a track under TIME TRIALS and their ghosts fly with you.'), el('div', 'cx-two', '', boards, box));
    // The latest, once: it draws the page again only if something's new.
    if (Date.now() - this.asked > 5000) {
      this.asked = Date.now();
      c.refresh().catch((e: Error) => {
        msg.className = 'cx-cmsg bad';
        msg.textContent = e.message;
      });
    }
  }
  private asked = 0;

  // -------------------------------------------------------------------------------------------------- hangar

  private hangar(b: HTMLElement) {
    const h = this.host;
    const s = h.save;
    const tall = innerHeight > innerWidth;
    // Clear of the list: on a phone held sideways that takes up more of the screen.
    h.viewAt('craft', tall ? 0 : innerHeight < 480 ? 0.235 : 0.17, tall ? -0.24 : 0);
    const list = el('div', 'cx-list');
    const tabs = el('div', 'cx-tabs');
    const draw = () => {
      const keep = this.body.scrollTop;
      this.open('hangar');
      this.body.scrollTop = keep;
    };
    for (const [t, name] of [['craft', 'CRAFT'], ['paint', 'PAINT'], ['perks', 'PERKS'], ['upgrades', 'UPGRADES']] as const) {
      const q = btn(t === this.tab ? 'on' : '', name, () => {
        this.tab = t;
        draw();
      });
      if (t === this.tab) q.dataset.autofocus = '';
      tabs.append(q);
    }
    h.preview(s.craft, s.paint);
    /** A row you can wear if you own it and buy if you don't. */
    const row = (o: { id: string; name: string; about: string; cost: number; rank?: number; on: boolean; use: () => void; swatch?: [string, string, string]; look?: () => void }) => {
      const own = h.owns(o.id);
      const low = rankOf(s.xp).i < (o.rank ?? 0);
      const state = o.on ? 'FITTED' : own ? 'FIT' : low ? RANKS[o.rank ?? 0].name : `${fmtInt(o.cost)} CR`;
      const r = btn(`cx-it ${o.on ? 'on' : ''} ${own ? 'own' : ''} ${!own && (low || s.credits < o.cost) ? 'poor' : ''}`, '', () => {
        if (own) {
          o.use();
          h.changed();
          draw();
        } else if (h.buy(o.id, o.cost, o.rank)) {
          h.soundOf('buy');
          o.use();
          h.changed();
          draw();
        } else {
          h.soundOf('deny');
          r.classList.remove('nope');
          void r.offsetWidth;
          r.classList.add('nope');
          o.look?.();
        }
      }, el('b', '', o.name), el('i', '', o.about), el('span', 'cx-st', state));
      if (o.swatch) {
        const w = el('span', 'cx-sw', '', el('i'), el('i'), el('i'));
        o.swatch.forEach((c, i) => ((w.children[i] as HTMLElement).style.background = c));
        r.prepend(w);
      }
      if (o.look) for (const ev of ['pointerenter', 'focus']) r.addEventListener(ev, o.look);
      list.append(r);
    };
    if (this.tab === 'craft') {
      const card = el('div', 'cx-stats');
      const stats = (id: CraftId) => {
        const c = CRAFT.find((k) => k.id === id)!;
        const l = loadout(id, 'pulse', 'none', NO_LEVELS);
        const bar = (n: string, v: number) => {
          const i = el('i');
          i.style.width = `${clamp01(v) * 100}%`;
          return el('div', '', '', el('span', '', n), el('u', '', '', i));
        };
        card.replaceChildren(el('small', '', c.maker), bar('SPEED', (l.speed - 0.94) / 0.13), bar('PICK-UP', (l.accel - 0.7) / 0.5), bar('GRIP', (l.grip - 0.7) / 0.55), bar('SHIELD', l.shield / 150), bar('MISSILES', (l.power - 0.7) / 0.6));
      };
      for (const c of CRAFT)
        row({ id: c.id, name: c.name, about: c.about, cost: c.cost, rank: c.rank, on: s.craft === c.id, use: () => (s.craft = c.id), look: () => {
          stats(c.id);
          h.preview(c.id, s.paint);
        } });
      stats(s.craft);
      list.append(card);
    } else if (this.tab === 'paint') for (const p of PAINTS) row({ id: p.id, name: p.name, about: p.metal > 0.6 ? 'Metallic' : 'Gloss', cost: p.cost, on: s.paint === p.id, use: () => (s.paint = p.id), swatch: [p.a, p.b, p.glow], look: () => h.preview(s.craft, p.id) });
    else if (this.tab === 'perks') for (const p of PERKS) row({ id: p.id, name: p.name, about: p.about, cost: p.cost, on: s.perk === p.id, use: () => (s.perk = p.id) });
    else
      for (const u of UPGRADES) {
        const lv = s.levels[u.id];
        const max = lv >= UPGRADE_MAX;
        const pips = el('span', 'cx-lv');
        for (let i = 0; i < UPGRADE_MAX; i++) pips.append(el('i', i < lv ? 'on' : ''));
        const r = btn(`cx-it ${max ? 'on own' : ''} ${!max && s.credits < u.cost[lv] ? 'poor' : ''}`, '', () => {
          if (h.level(u.id)) {
            h.soundOf('buy');
            h.changed();
            draw();
          } else {
            h.soundOf('deny');
            r.classList.remove('nope');
            void r.offsetWidth;
            r.classList.add('nope');
          }
        }, el('b', '', u.name), el('i', '', u.about), pips, el('span', 'cx-st', max ? 'MAXED' : `${fmtInt(u.cost[lv])} CR`));
        list.append(r);
      }
    b.append(this.head('HANGAR', 'Drag the craft to turn it.'), el('div', 'cx-left', '', tabs, list));
  }

  // -------------------------------------------------------------------------------------------------- most wanted

  private wanted(b: HTMLElement) {
    const h = this.host;
    const s = h.save;
    const tall = innerHeight > innerWidth;
    h.viewAt('hero', tall ? 0 : 0.12, tall ? -0.2 : 0);
    const list = el('div', 'cx-rows');
    const info = el('div', 'cx-dossier');
    const all = [...Object.values(FOES), ...Object.values(BOSSES)];
    if (!s.met.includes(this.foe)) this.foe = (s.met.find((m) => all.some((a) => a.id === m)) as AnyFoe) ?? 'sidekick';
    const rows = new Map<string, HTMLElement>();
    const choose = (id: AnyFoe) => {
      this.foe = id;
      const d = foeDef(id);
      for (const [k, r] of rows) r.classList.toggle('on', k === id);
      info.style.setProperty('--c', d.color);
      info.replaceChildren(el('small', '', id in BOSSES ? 'PRIORITY TARGET' : 'THE EXALTED'), el('h3', '', d.name), el('i', '', d.title), el('p', '', d.tip), el('span', '', `WORTH ${fmtInt(d.score)}`));
      h.showFoe(id);
    };
    for (const d of all) {
      const known = d.id === 'sidekick' || s.met.includes(d.id);
      const r = btn(`cx-rw ${known ? '' : 'locked'}`, known ? d.name : 'NOT YET MET', () => (known ? choose(d.id) : h.soundOf('deny')), d.id in BOSSES ? (icon('skull') as unknown as Node) : el('em'));
      r.style.setProperty('--c', d.color);
      rows.set(d.id, r);
      list.append(r);
    }
    b.append(this.head('MOST WANTED', 'They used to be on lunchboxes.'), el('div', 'cx-left narrow', '', list), info);
    choose(this.foe);
    rows.get(this.foe)!.dataset.autofocus = '';
  }

  // -------------------------------------------------------------------------------------------------- settings, pause

  private controls(box: HTMLElement) {
    const h = this.host;
    const s = h.settings;
    const slide = (name: string, k: 'music' | 'sfx' | 'shake') => {
      const i = el('input');
      i.type = 'range';
      i.min = '0';
      i.max = '100';
      i.step = '5';
      i.value = String(Math.round(s[k] * 100));
      const v = el('b', '', i.value);
      i.setAttribute('aria-label', name);
      i.addEventListener('input', () => {
        s[k] = Number(i.value) / 100;
        v.textContent = i.value;
        h.setsChanged();
      });
      i.addEventListener('change', () => k === 'sfx' && h.soundOf('press'));
      box.append(el('label', 'cx-set', '', el('span', '', name), i, v));
    };
    slide('MUSIC', 'music');
    slide('EFFECTS', 'sfx');
    slide('SCREEN SHAKE', 'shake');
    const q = el('div', 'cx-seg');
    for (const t of ['auto', 'low', 'medium', 'high', 'ultra'] as Quality[]) {
      const o = btn(s.quality === t ? 'on' : '', t.toUpperCase(), () => {
        s.quality = t;
        h.setsChanged();
        for (const c of [...q.children]) c.classList.toggle('on', c === o);
        note.textContent = this.note();
      });
      q.append(o);
    }
    const note = el('small', 'cx-note', this.note());
    box.append(el('div', 'cx-set', '', el('span', '', 'GRAPHICS'), q), note);
    const flag = (name: string, k: 'autofire' | 'mouse' | 'fps' | 'replay' | 'signs', on: string, off: string) => {
      const o = btn(`cx-tg ${s[k] ? 'on' : ''}`, s[k] ? on : off, () => {
        s[k] = !s[k];
        o.classList.toggle('on', s[k]);
        o.firstElementChild!.textContent = s[k] ? on : off;
        h.setsChanged();
      });
      box.append(el('div', 'cx-set', '', el('span', '', name), o));
    };
    const a = el('div', 'cx-seg');
    const HELP = ['You’re on your own.', 'Leans you toward the gap when you’re about to hit something.', 'Steers you clear, and hops or dives for you if you leave it too late.'];
    const help = el('small', 'cx-note', HELP[s.assist]);
    (['OFF', 'SOME', 'FULL'] as const).forEach((name, i) => {
      const o = btn(s.assist === i ? 'on' : '', name, () => {
        s.assist = i as Assist;
        h.setsChanged();
        for (const c of [...a.children]) c.classList.toggle('on', c === o);
        help.textContent = HELP[i];
      });
      a.append(o);
    });
    box.append(el('div', 'cx-set', '', el('span', '', 'DODGE ASSIST'), a), help);
    flag('ROAD SIGNS', 'signs', 'ON', 'OFF');
    flag('AUTO-FIRE', 'autofire', 'ON', 'OFF');
    if (!h.touch) flag('MOUSE AIM', 'mouse', 'ON', 'OFF');
    flag('REPLAY BEHIND RESULTS', 'replay', 'ON', 'OFF');
    flag('SHOW FRAME RATE', 'fps', 'ON', 'OFF');
  }
  private note(): string {
    return this.host.settings.quality === 'auto' ? `Auto picked ${this.host.quality().toUpperCase()} for this machine and adjusts sharpness as you fly.` : 'New detail level takes effect from the next event. Sharpness still adjusts by itself.';
  }

  private settings(b: HTMLElement) {
    if (this.back !== 'pause') this.host.viewAt('wide', 0, 0);
    const box = el('div', 'cx-panel');
    box.append(el('h3', '', 'SETTINGS'));
    this.controls(box);
    const keys = el('div', 'cx-help');
    const rows: [string, string, string][] = [['STEER', 'A D or arrows', 'Left stick'], ['HOP', 'W or up', 'A'], ['DIVE / SLAM', 'S or down', 'B'], ['FIRE MISSILES', 'Space (hold)', 'RT'], ['BOOST', 'Shift', 'RB'], ['AIR BRAKE (DRIFT)', 'C', 'LT'], ['BARREL ROLL', 'Q E, or double-tap steer', 'LB'], ['BUBBLE (PARRY)', 'F', 'X'], ['OVERDRIVE', 'X', 'Y'], ['SPEND A STREAK', 'Z or V', 'Right stick click'], ['RESTART', 'R', 'View'], ['PAUSE', 'Esc or P', 'Menu']];
    for (const r of rows) keys.append(el('div', '', '', el('span', '', r[0]), el('b', '', r[1]), el('i', '', r[2])));
    const done = btn('cx-nb wide', 'DONE', () => this.goBack());
    done.dataset.autofocus = '';
    box.append(this.host.touch ? el('p', 'cx-note', 'Drag to steer. Swipe up to hop, down to dive. Missiles fire themselves. BUBBLE breaks whatever is about to hit you.') : keys, done);
    b.append(box);
  }

  private pause(b: HTMLElement, o: { title: string; sub: string }) {
    const h = this.host;
    const box = el('div', 'cx-panel');
    const go = btn('cx-go small', '', () => h.resume(), el('b', '', 'RESUME'));
    go.dataset.autofocus = '';
    box.append(el('small', 'cx-kind', o?.sub ?? ''), el('h3', '', o?.title ?? 'PAUSED'), go, el('div', 'cx-half', '', btn('cx-nb', 'RESTART', () => h.restart()), btn('cx-nb', 'QUIT', () => h.quit())), btn('cx-nb', 'PHOTO MODE', () => h.photo()));
    this.controls(box);
    b.append(box);
  }

  // -------------------------------------------------------------------------------------------------- loading

  private loading(b: HTMLElement, o: { def: TrackDef; title: string; sub: string }) {
    const c = el('canvas', 'cx-lart');
    c.width = 1280;
    c.height = 720;
    paintWorld(c, o.def.world, o.def.mood, o.def.seed);
    b.style.setProperty('--c', accentOf(o.def.world, o.def.mood));
    this.loadBar = el('i');
    const tips = ['Let go of the air brake after a corner for a free kick of speed.', 'Put the bubble up just before you’re hit: a perfect parry is ready again almost at once.', 'Dive in mid-air to slam: it clears the mines around you.', 'Scraping past things fills your boost.', 'Hold the hop to float a little further.', 'Overdrive flies straight through walls. Save it for the ugly bit.', 'Hold boost as the count hits GO.', 'Anything breaks on the bubble: walls, barriers, whatever they throw.', 'Five takedowns without wrecking and the Sparrows are yours.', 'Hold fire to empty the rack. It loads itself again in seconds.'];
    b.append(c, el('div', 'cx-lt', '', el('small', '', o.sub.toUpperCase()), el('h2', '', o.title), el('p', '', o.def.kind === 'hunt' || !o.def.blurb ? o.def.blurb || tips[Math.floor(Math.random() * tips.length)] : tips[Math.floor(Math.random() * tips.length)]), el('div', 'cx-lb', '', this.loadBar)));
  }
  progress(v: number) {
    if (this.loadBar) this.loadBar.style.transform = `scaleX(${v.toFixed(3)})`;
  }

  // -------------------------------------------------------------------------------------------------- results

  private last: RaceResult | null = null;
  private ready = false;
  private repBtn: HTMLElement | null = null;
  /** The replay has been checked and can be watched. */
  canReplay() {
    this.ready = true;
    this.repBtn?.classList.remove('off');
  }
  /** Back to the results after watching it. */
  again() {
    if (!this.last) return;
    const ready = this.ready;
    this.open('results', { ...this.last, seen: true });
    if (ready) this.canReplay();
  }

  private results(b: HTMLElement, r: RaceResult) {
    this.last = r;
    this.ready = false;
    const h = this.host;
    const s = h.save;
    const { out, stats, def, order, day } = r;
    const race = !!def;
    b.classList.toggle('field', !!order);
    if (def) b.style.setProperty('--c', accentOf(def.world, def.mood));
    const big = el('b', 'cx-rt', race ? fmtTime(0) : fmtKm(0));
    const flags = el('div', 'cx-flags');
    if (out.firstWin) flags.append(el('span', 'rec', `FIRST ${LEVELS[r.level]} WIN HERE`));
    else if (order && out.prevPlace && r.order!.findIndex((o) => o.i < 0) + 1 < out.prevPlace) flags.append(el('span', 'rec', 'BEST FINISH YET'));
    if (day) {
      if (out.record && out.prev) flags.append(el('span', 'rec', 'BEST TODAY'));
    } else if (out.record && out.prev) flags.append(el('span', order ? '' : 'rec', order ? 'BEST RACE TIME' : 'NEW RECORD'));
    else if (out.record && race && !order) flags.append(el('span', 'rec', 'FIRST TIME ON THE BOARD'));
    if (out.scoreRecord && out.prev) flags.append(el('span', '', 'BEST SCORE'));
    if (stats.crashes === 0 && race) flags.append(el('span', '', 'CLEAN RUN'));
    if (r.penalty) flags.append(el('span', 'bad', `TARGET ESCAPED +${r.penalty}.000`));
    const place = order ? order.findIndex((o) => o.i < 0) + 1 : 0;
    const left = el('div', 'cx-rl', '', el('small', 'cx-kind', order ? `${def?.name ?? ''}  //  ${LEVELS[r.level]} CLASS` : day ? `THE DAILY #${day.n}  //  ${fmtDay(day.n)}` : r.title), order ? null : el('h2', '', race ? def.name : 'HOW FAR YOU GOT'));
    if (order) {
      const verdict = place === 1 ? 'YOU WON' : place <= 3 ? 'ON THE PODIUM' : place <= 5 ? 'IN THE PACK' : 'LONG WAY BACK';
      left.append(el('div', `cx-vd p${place}`, '', el('b', '', `P${place}`), el('div', '', '', el('h2', '', verdict), big)), flags, this.podium(order));
    } else left.append(big, flags);
    if (order) {
      /* the podium says it */
    } else if (race) {
      const m = medalFor(def, r.time);
      const tgt = m === 3 ? null : m === 2 ? def.medals.gold : m === 1 ? def.medals.silver : def.medals.bronze;
      left.append(el('div', `cx-rm m${m}`, '', icon('gold') as unknown as Node, el('div', '', '', el('b', '', m ? MEDALS[m].toUpperCase() : 'NO MEDAL'), el('span', '', tgt === null ? 'Nothing left to take but your own time.' : `${(r.time - tgt).toFixed(2)}s off ${MEDALS[(m + 1) as Medal]}`))));
      const sp = el('div', 'cx-rs');
      let last = 0;
      r.splits.forEach((t, i) => {
        const seg = t - last;
        const pw = r.prevSplits[i];
        const pl = i ? r.prevSplits[i - 1] ?? 0 : 0;
        const d = pw ? seg - (pw - pl) : NaN;
        sp.append(el('div', '', '', el('span', '', `S${i + 1}`), el('b', '', seg.toFixed(2)), el('i', Number.isNaN(d) ? '' : d <= 0 ? 'good' : 'bad', Number.isNaN(d) ? '' : fmtDelta(d))));
        last = t;
      });
      left.append(sp);
    } else if (day) {
      const m = reachMedal(r.dist);
      left.append(el('div', `cx-rm m${m}`, '', icon('gold') as unknown as Node, el('div', '', '', el('b', '', m ? MEDALS[m].toUpperCase() : 'NO MEDAL'), el('span', '', m === 3 ? 'Now see how far it really goes.' : `${fmtKm(REACH[m] * 1000 - r.dist)} short of ${MEDALS[m + 1]}`))),
        el('p', 'cx-blurb', out.prev ? (out.record ? `${fmtKm(r.dist - out.prev)} further than your best today.` : `Your best today is ${fmtKm(out.prev)}.`) : 'That’s the mark to beat.'), this.mates(`day-${day.n}`));
    }
    const st = (n: string, v: string) => el('div', '', '', el('span', '', n), el('b', '', v));
    const acc = stats.shots ? Math.min(100, Math.round((stats.hits / stats.shots) * 100)) : 0;
    const grid = el('div', 'cx-rg', '',
      st('SCORE', fmtInt(r.score)), st('BEST CHAIN', `×${stats.bestMult}`), st('KILLS', String(stats.kills)), st('NEAR MISSES', String(stats.near)),
      st('TOP SPEED', `${Math.round(stats.topSpeed * KPH)}`), st('HIT RATE', `${acc}%`), st('PARRIES', String(stats.parries)), st('CRASHES', String(stats.crashes)));
    const rk = rankOf(s.xp);
    const xp = el('div', 'cx-xp', '', el('i'));
    const fill = xp.firstChild as HTMLElement;
    fill.style.width = `${rankOf(Math.max(0, s.xp - out.xp)).i === rk.i ? rankOf(Math.max(0, s.xp - out.xp)).into * 100 : 0}%`;
    const pay = el('div', 'cx-pay', '', el('div', '', '', el('b', '', `+${fmtInt(out.credits)}`), el('small', '', 'CREDITS')), el('div', '', '', el('b', '', `+${fmtInt(out.xp)}`), el('small', '', 'XP')), el('div', 'cx-prk', '', el('b', '', rk.name), xp));
    const right = el('div', 'cx-rr', '', order ? this.board(order, r.time) : grid, order || day ? null : this.mates(def!.id), pay);
    if (day) {
      const now = dayOf(new Date());
      const n = streakOf(s.daily, now);
      const left = el('b');
      this.countdown((t) => (left.textContent = t), false);
      right.append(el('div', 'cx-dend', '', this.week(now), el('div', 'cx-dyou', '', el('div', '', '', el('small', '', 'IN A ROW'), el('b', '', String(n))), el('div', '', '', el('small', '', 'GOES'), el('b', '', String(s.daily.log[day.n]?.goes ?? 1))), el('div', '', '', el('small', '', 'NEXT ONE IN'), left)), this.copyBtn(day.n)));
    }
    if (out.rankUp) right.append(el('div', 'cx-up', '', el('small', '', 'PROMOTED'), el('b', '', out.rankUp)));
    const nx = def && !day ? TRACKS[TRACKS.indexOf(trackById(def.id)!) + 1] : null;
    const again = btn('cx-go small', '', () => h.restart(), el('b', '', race ? 'AGAIN' : 'ONE MORE GO'), el('span', '', day ? 'SAME ROAD. YOU KNOW IT NOW' : order ? (place === 1 ? 'DEFEND IT' : 'YOU KNOW THEIR TRICKS NOW') : 'THE GHOSTS ARE WAITING'));
    again.dataset.autofocus = '';
    const foot = el('div', 'cx-rf', '', again);
    // Won it? The next class up is one press away.
    if (order && place === 1 && r.level < 2)
      foot.append(btn('cx-nb', `TRY ${LEVELS[r.level + 1]}`, () => {
        h.settings.level = (r.level + 1) as Level;
        h.setsChanged();
        h.restart();
      }, el('small', '', 'SAME ROAD, HARDER')));
    if (nx && unlocked(s, nx)) foot.append(btn('cx-nb', 'NEXT', () => h.fly(nx), el('small', '', nx.name)));
    foot.append(btn('cx-nb', 'MENU', () => h.quit(), el('small', '', `${fmtInt(s.credits)} CR`)));
    // Last, so there's no hole in the row while it's being checked.
    this.repBtn = btn('cx-nb off', 'REPLAY', () => h.replay(), el('small', '', 'WATCH IT BACK'));
    foot.append(this.repBtn);
    b.append(el('div', 'cx-res', '', left, right), foot);
    // The time runs up, then everything else lands.
    const t0 = performance.now() - (r.seen ? 9000 : 0);
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 900);
      const e = 1 - Math.pow(1 - k, 3);
      big.textContent = race ? fmtTime(r.time * e) : `${((r.dist / 1000) * e).toFixed(2)} km`;
      if (k < 1) this.raf = requestAnimationFrame(tick);
      else {
        b.classList.add('in');
        fill.style.width = `${rk.into * 100}%`;
      }
    };
    this.raf = requestAnimationFrame(tick);
  }
  /** The first three on their blocks, you among them if you earned it. */
  private podium(order: { i: number; time: number }[]): HTMLElement {
    const box = el('div', 'cx-pod');
    for (const n of [1, 0, 2]) {
      const o = order[n];
      const who = o.i < 0 ? null : RIVALS[o.i];
      const p = el('div', `cx-st${n + 1} ${who ? '' : 'you'}`);
      p.style.setProperty('--c', who?.tag ?? '#ff5a26');
      const top = who ? face(who.id, 160) : el('div', 'cx-helm', '', icon('over') as unknown as Node);
      p.append(top, el('b', '', who?.name ?? 'YOU'), el('i', '', String(n + 1)));
      box.append(p);
    }
    return box;
  }
  /** Everybody home, in order, with what they finished behind the winner by. */
  private board(order: { i: number; time: number }[], mine: number): HTMLElement {
    const box = el('div', 'cx-order');
    order.forEach((o, n) => {
      const who = o.i < 0 ? null : RIVALS[o.i];
      const row = el('div', who ? '' : 'you', '', el('i', '', String(n + 1)), who ? face(who.id, 64) : el('div', 'cx-helm', '', icon('over') as unknown as Node), el('b', '', who?.name ?? 'YOU'), el('span', '', n ? `+${(o.time - order[0].time).toFixed(2)}` : fmtTime(o.i < 0 ? mine : o.time)));
      row.style.setProperty('--c', who?.tag ?? '#ff5a26');
      row.style.setProperty('--n', String(n));
      box.append(row);
    });
    return box;
  }
  destroy() {
    clearInterval(this.clock);
    cancelAnimationFrame(this.raf);
  }
}

const maps = new Map<string, SVGSVGElement>();
/** The road from above, coloured where the trouble is. */
function map(t: TrackDef): SVGSVGElement {
  const had = maps.get(t.id);
  if (had) return had;
  const tr = new Track(t.segs);
  const pts: [number, number][] = [];
  const f = { s0: 0 };
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  const at = (s: number): [number, number] => {
    const i = Math.round((s + 640) / 4) * 3;
    return [-tr.pos[i + 2], tr.pos[i]];
  };
  for (let s = f.s0; s <= tr.length; s += 40) {
    const p = at(s);
    pts.push(p);
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  const W = 300;
  const H = 74;
  const k = Math.min((W - 24) / (x1 - x0), (H - 24) / Math.max(1, y1 - y0));
  const q = ([x, y]: [number, number]): [number, number] => [12 + (x - x0) * k, H / 2 + (y - (y0 + y1) / 2) * k];
  const path = 'M' + pts.map((p) => q(p).map((v) => v.toFixed(1)).join(' ')).join('L');
  const parts: [string, Record<string, string | number>][] = [['path', { d: path, class: 'o' }], ['path', { d: path, class: 'i' }]];
  for (const g of t.fights) if (g.foes.some((x) => x !== 'sidekick')) { const [x, y] = q(at(g.at * tr.length)); parts.push(['circle', { cx: x, cy: y, r: 3.4, class: 'v' }]); }
  if (t.boss) { const [x, y] = q(at(t.boss.at * tr.length)); parts.push(['circle', { cx: x, cy: y, r: 6, class: 'b' }]); }
  const [sx, sy] = q(pts[0]);
  parts.push(['circle', { cx: sx, cy: sy, r: 4, class: 's' }]);
  const m = svg(`0 0 ${W} ${H}`, 'cx-map', parts);
  maps.set(t.id, m);
  return m;
}
