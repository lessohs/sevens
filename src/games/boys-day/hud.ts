// The HUD, in the DOM over the canvas: the bus's health and fuel, your own health and scrap, the wave (lull, horde,
// surge), the pit stop ahead (with an arrow and the distance), what you can do right here, a minimap, your gun, ammo
// and grenades, speed and the autopilot, the crew and their scrap, big banners, the leg's title card and the
// YEET!/FORE! popups.
// Player names only ever go in with textContent.

import type { ZView } from './director.ts';
import type { Route } from './route.ts';
import { CLING, KEG, WAVE_NAMES, tipOf, maxFuel, maxHp, type Bus, type RunState } from './rules.ts';


const div = (cls: string, parent: HTMLElement, text = '') => {
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = text;
  parent.append(d);
  return d;
};

/** Writes to the page only when something changed (every write can cost the browser a re-layout). */
const txt = (el: HTMLElement, s: string) => {
  if (el.textContent !== s) el.textContent = s;
};
const wrote = new WeakMap<HTMLElement, Record<string, string>>();
const css = (el: HTMLElement, k: 'width' | 'background' | 'display' | 'visibility' | 'transform' | 'color', v: string) => {
  let last = wrote.get(el);
  if (!last) wrote.set(el, (last = {}));
  if (last[k] === v) return;
  last[k] = v;
  el.style[k] = v;
};

export class Hud {
  private crewKey = '';
  readonly el: HTMLElement;
  private hp: HTMLElement;
  private hpText: HTMLElement;
  private money: HTMLElement;
  private kills: HTMLElement;
  private goal: HTMLElement;
  private arrow: HTMLElement;
  private dist: HTMLElement;
  private map: HTMLCanvasElement;
  private ammo: HTMLElement;
  private speed: HTMLElement;
  private hints: HTMLElement;
  private crew: HTMLElement;
  private keg!: HTMLElement;
  private kegText!: HTMLElement;
  private kegBar!: HTMLElement;
  private rolls!: HTMLElement;
  private fuel: HTMLElement;
  private fuelText: HTMLElement;
  private round: HTMLElement;
  /** The trial ahead (what it needs, how far), and the plane parts bolted on. */
  private trial: HTMLElement;
  private parts: HTMLElement;
  private prompt: HTMLElement;
  private me: HTMLElement;
  private meText: HTMLElement;
  private place: HTMLElement;
  private card: HTMLElement;
  private cardT = 0;
  private cross: HTMLElement;
  private banner: HTMLElement;
  private bannerT = 0;
  private lockHint: HTMLElement;
  private auto: HTMLElement;
  private waveEl: HTMLElement;
  private scareEl: HTMLElement;
  private waveT = 0;
  private pops: { el: HTMLElement; t: number }[] = [];

  constructor(parent: HTMLElement) {
    this.el = div('bd-hud', parent);
    const top = div('bd-top', this.el);
    const bus = div('bd-busbox', top);
    div('bd-label', bus, '🚌 BUS');
    const bar = div('bd-bar', bus);
    this.hp = div('bd-bar-fill', bar);
    this.hpText = div('bd-bar-text', bar);
    div('bd-label', bus, '⛽ FUEL');
    const fuelBar = div('bd-bar fuel', bus);
    this.fuel = div('bd-bar-fill', fuelBar);
    this.fuelText = div('bd-bar-text', fuelBar);
    div('bd-label', bus, '❤ YOU');
    const kegBar = div('bd-bar keg', bus);
    this.keg = div('bd-bar-fill', kegBar);
    this.kegText = div('bd-bar-text', kegBar);
    this.kegBar = kegBar;
    this.rolls = div('bd-rolls', bus);
    const meBar = div('bd-bar me', bus);
    this.me = div('bd-bar-fill', meBar);
    this.meText = div('bd-bar-text', meBar);
    const row = div('bd-row', bus);
    this.money = div('bd-money', row);
    this.kills = div('bd-kills', row);
    const goal = div('bd-goal', top);
    this.place = div('bd-place', goal);
    this.goal = div('bd-goal-text', goal);
    const where = div('bd-where', goal);
    this.arrow = div('bd-arrow', where, '➤');
    this.dist = div('bd-dist', where);
    this.round = div('bd-round', goal);
    this.trial = div('bd-trial', goal);
    this.parts = div('bd-parts', goal);
    this.map = document.createElement('canvas');
    this.map.className = 'bd-map';
    this.map.width = this.map.height = 170;
    top.append(this.map);
    this.cross = div('bd-cross', this.el);
    this.ammo = div('bd-ammo', this.el);
    this.speed = div('bd-speed', this.el);
    this.hints = div('bd-hints', this.el);
    this.crew = div('bd-crew', this.el);
    this.banner = div('bd-banner', this.el);
    this.lockHint = div('bd-lockhint', this.el, 'Click to aim');
    this.prompt = div('bd-prompt', this.el);
    this.card = div('bd-legcard', this.el);
    this.auto = div('bd-auto', this.el, '🤖 AUTOPILOT');
    this.waveEl = div('bd-wave', this.el);
    this.scareEl = div('bd-scare', this.el);
  }

  /** A jump scare: the edges of the screen flash red. */
  scare() {
    this.scareEl.classList.remove('show');
    void this.scareEl.offsetWidth;
    this.scareEl.classList.add('show');
  }

  /** The wave turning: a big word across the middle (SURGE! in red, the lull in calm blue). */
  wave(phase: number) {
    const text = phase === 0 ? 'LULL · BREATHE' : phase === 1 ? `${WAVE_NAMES[1]}!` : `${WAVE_NAMES[2]}!`;
    this.waveEl.textContent = text;
    this.waveEl.className = `bd-wave p${phase}`;
    void this.waveEl.offsetWidth;
    this.waveEl.classList.add('show');
    this.waveT = 2.2;
  }

  /** The title card over a new leg: the checkpoint's number, the world, where you're headed. */
  legCard(n: number, world: string, place: string, note: string) {
    this.card.replaceChildren();
    div('bd-legcard-n', this.card, `LEG ${n}`);
    div('bd-legcard-world', this.card, world.toUpperCase());
    div('bd-legcard-place', this.card, `Next stop: ${place}`);
    if (note) div('bd-legcard-note', this.card, note);
    this.card.classList.remove('show');
    void this.card.offsetWidth;
    this.card.classList.add('show');
    this.cardT = 4.5;
  }

  /** The health bar flashes green (a repair kit). */
  flashHp() {
    const bar = this.hp.parentElement!;
    bar.classList.remove('heal');
    void bar.offsetWidth;
    bar.classList.add('heal');
  }

  say(text: string) {
    this.banner.textContent = text;
    this.banner.classList.remove('show');
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
    this.bannerT = 3.2;
  }

  /** A word that pops out of a spot on screen and floats up. */
  private comboEl: HTMLElement | null = null;
  private nitroEl: HTMLElement | null = null;
  private chaosEl: HTMLElement | null = null;

  /**
   * The fun layer's readouts: the kill chain (with a bar draining until it breaks), the nitro meter (with the key when
   * you're the driver), and the wave's chaos rule.
   */
  extras(o: { chain: number; chainLeft: number; nitro: number; burning: boolean; driver: boolean; chaos: string }) {
    if (!this.comboEl) {
      this.comboEl = div('bd-combo', this.el, '');
      div('bd-combo-n', this.comboEl, '');
      div('bd-combo-t', this.comboEl, 'COMBO');
      div('bd-combo-bar', this.comboEl, '').append(document.createElement('i'));
      this.nitroEl = div('bd-nitro', this.el, '');
      div('bd-nitro-t', this.nitroEl, 'NITRO');
      div('bd-nitro-bar', this.nitroEl, '').append(document.createElement('i'));
      div('bd-nitro-k', this.nitroEl, '');
      this.chaosEl = div('bd-chaos', this.el, '');
    }
    const c = this.comboEl!;
    c.classList.toggle('on', o.chain >= 2);
    (c.children[0] as HTMLElement).textContent = `×${o.chain}`;
    (c.children[2].firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(1, o.chainLeft)) * 100}%`;
    const n = this.nitroEl!;
    n.classList.toggle('full', o.nitro >= 1 && !o.burning);
    n.classList.toggle('burn', o.burning);
    (n.children[1].firstElementChild as HTMLElement).style.width = `${(o.burning ? 1 : Math.min(1, o.nitro)) * 100}%`;
    (n.children[2] as HTMLElement).textContent = o.burning ? 'BURNING!' : o.nitro >= 1 ? (o.driver ? 'SHIFT / L3' : 'READY (driver)') : '';
    this.chaosEl!.textContent = o.chaos;
    this.chaosEl!.classList.toggle('on', !!o.chaos);
  }

  /** A comic-book word on a spiky starburst (kills, blasts, yeets): bigger, tilted, and it slams in. */
  comic(text: string, x: number, y: number, color: string, big = false) {
    const el = div(`bd-pop bd-comic${big ? ' big' : ''}`, this.el, '');
    const burst = div('bd-burst', el, '');
    burst.style.background = color;
    div('bd-word', el, text);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--tilt', `${(Math.random() * 24 - 12).toFixed(1)}deg`);
    this.pops.push({ el, t: 0 });
    if (this.pops.length > 30) this.pops.shift()!.el.remove();
  }

  pop(text: string, x: number, y: number, color: string, big = false) {
    const el = div(`bd-pop${big ? ' big' : ''}`, this.el, text);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = color;
    this.pops.push({ el, t: 0 });
    if (this.pops.length > 30) this.pops.shift()!.el.remove();
  }

  update(
    dt: number,
    o: {
      run: RunState;
      objective: string;
      /** The leg's trial: a line on what's ahead (empty once it's behind you), whether it's urgent; the parts. */
      trial: string;
      urgent: boolean;
      parts: string;
      toStop: number;
      /** Arrow angle on screen (radians, 0 = straight up). */
      arrow: number;
      /** How far over the bus is leaning (radians), for the warning. */
      lean: number;
      gunner: boolean;
      driver: boolean;
      chase: boolean;
      ammo: number;
      hopper: number;
      gun: string;
      nades: number;
      /** Your own health (0-1), scrap, and whether you're off the bus or knocked out. */
      hp: number;
      cash: number;
      onFoot: boolean;
      ko: number;
      /** The leg: its number and where it ends. */
      place: string;
      reloading: boolean;
      club: number;
      bus: Bus;
      crew: { name: string; driver: boolean; me: boolean; color: string; cash: number; off: boolean }[];
      locked: boolean;
      busy: boolean;
      prompt: string;
    },
  ) {
    const { run } = o;
    const k = Math.max(0, run.busHp / maxHp(run));
    css(this.hp, 'width', `${(k * 100).toFixed(1)}%`);
    css(this.hp, 'background', k > 0.5 ? '#5ee06a' : k > 0.25 ? '#ffc23f' : '#ff4a4a');
    txt(this.hpText, `${Math.ceil(run.busHp)} / ${maxHp(run)}`);
    txt(this.money, `🔩 ${o.cash}`);
    css(this.me, 'width', `${Math.max(0, o.hp) * 100}%`);
    css(this.me, 'background', o.hp > 0.5 ? '#ff6b8a' : o.hp > 0.25 ? '#ffc23f' : '#ff4a4a');
    txt(this.meText, o.ko > 0 ? `KNOCKED OUT ${Math.ceil(o.ko)}` : `${Math.ceil(o.hp * 100)}`);
    txt(this.place, o.place);
    // The rolls you've used up, and a warning while the weight on one side has the bus up on two wheels.
    this.kegBar.hidden = run.keg <= 0;
    if (run.keg > 0) {
      css(this.keg, 'width', `${Math.max(0, (run.keg / KEG.hp) * 100)}%`);
      txt(this.kegText, `🍺 THE KEG ${Math.ceil(run.keg)}`);
    }
    const tipping = Math.abs(o.lean) > tipOf(run) * 0.55;
    txt(this.rolls, run.rolls > 0 || tipping ? `${'🛞'.repeat(run.rolls)}${'·'.repeat(Math.max(0, CLING.rolls - run.rolls))}${tipping ? '  ⚠ TIPPING!' : ''}` : '');
    this.rolls.classList.toggle('warn', tipping);
    const fk = run.fuel / maxFuel(run);
    css(this.fuel, 'width', `${(fk * 100).toFixed(1)}%`);
    css(this.fuel, 'background', fk > 0.3 ? '#ffb03a' : '#ff4a4a');
    txt(this.fuelText, run.fuel <= 0 ? 'EMPTY! Shoot or drive over gas cans' : `${Math.ceil(run.fuel)}`);
    const quiet = run.phase === 'stop' && (run.done || run.keg <= 0);
    txt(this.round, run.phase === 'stop' ? (quiet ? 'Pit stop: no zombies here. Chill.' : `UNDER SIEGE · ${run.left} out there`) : `WAVE ${run.round + 1} · ${WAVE_NAMES[run.wave]}${run.wave === 0 ? ` · ${Math.ceil(run.calm)} s` : ''} · 🧟 ${run.left}`);
    this.round.classList.toggle('calm', quiet || (run.phase === 'drive' && run.wave === 0));
    this.round.classList.toggle('surge', run.phase === 'drive' && run.wave === 2);
    css(this.auto, 'display', run.auto && run.phase === 'drive' ? 'block' : 'none');
    txt(this.prompt, o.prompt);
    css(this.prompt, 'display', o.prompt ? 'block' : 'none');
    txt(this.kills, `🧟 ${run.kills}`);
    txt(this.goal, o.objective);
    txt(this.trial, o.trial);
    css(this.trial, 'display', o.trial ? 'block' : 'none');
    this.trial.classList.toggle('urgent', o.urgent);
    txt(this.parts, o.parts);
    txt(this.dist, run.phase === 'drive' ? (o.toStop >= 1000 ? `${(o.toStop / 1000).toFixed(1)} km` : `${Math.round(o.toStop)} m`) : '');
    css(this.arrow, 'visibility', run.phase === 'drive' ? 'visible' : 'hidden');
    css(this.arrow, 'transform', `rotate(${(o.arrow - Math.PI / 2).toFixed(2)}rad)`);
    css(this.cross, 'display', o.gunner && !o.busy ? 'block' : 'none');
    css(this.ammo, 'display', o.gunner ? 'block' : 'none');
    txt(this.ammo, `${o.gun}  ${o.reloading ? 'RELOADING…' : `🎨 ${o.ammo}/${o.hopper}`}  💣 ${o.nades}${run.club ? (o.club > 0 ? '  🏌 …' : '  🏌 READY') : ''}`);
    css(this.speed, 'display', o.driver ? 'block' : 'none');
    txt(this.speed, `${Math.round(Math.abs(o.bus.v) * 3.6)} km/h`);
    this.hints.textContent = o.driver
      ? `W/S or RT/LT drive · A/D steer · Space/Ⓧ handbrake · H/LB horn · C/View ${o.chase ? 'cab view' : 'chase cam'} · P autopilot · F/Ⓨ get up`
      : o.onFoot
        ? `WASD walk · Click/RT shoot · G/D-pad↓ grenade · Q gun${run.club ? ' · V/RB club' : ''} · E/Ⓐ use, or climb aboard at the bus`
        : `WASD walk · Click/RT shoot · G grenade · Q gun · B store · P/View autopilot${run.club ? ' · V/RB club' : ''} · Space/Ⓑ at the hatch: roof${run.phase === 'stop' ? ' · E/Ⓐ hop off' : ''}`;
    css(this.lockHint, 'display', o.gunner && !o.locked && !o.busy ? 'block' : 'none');
    // The crew list only changes now and then: rebuild it then, not every frame.
    const crewKey = o.crew.map((c) => `${c.name}|${c.driver}|${c.off}|${c.cash}|${c.me}`).join(';');
    if (crewKey !== this.crewKey) {
      this.crewKey = crewKey;
      this.crew.replaceChildren(
      ...o.crew.map((c) => {
        const d = document.createElement('div');
        d.className = `bd-crewrow${c.me ? ' me' : ''}`;
        const dot = document.createElement('span');
        dot.className = 'dot';
        dot.style.background = c.color;
        const n = document.createElement('span');
        n.textContent = `${c.driver ? '🚌 ' : c.off ? '🥾 ' : ''}${c.name}`;
        const w = document.createElement('span');
        w.className = 'cash';
        w.textContent = `🔩${c.cash}`;
        d.append(dot, n, w);
        return d;
      }),
      );
    }
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) this.banner.classList.remove('show');
    if (this.cardT > 0 && (this.cardT -= dt) <= 0) this.card.classList.remove('show');
    if (this.waveT > 0 && (this.waveT -= dt) <= 0) this.waveEl.classList.remove('show');
    this.pops = this.pops.filter((p) => {
      p.t += dt;
      if (p.el.classList.contains('bd-comic')) {
        // Slams in big, settles, drifts up a little.
        const k = p.t < 0.12 ? 2.6 - 1.6 * (p.t / 0.12) : 1 + (p.t - 0.12) * 0.12;
        p.el.style.transform = `translate(-50%, calc(-50% - ${p.t * 30}px)) rotate(var(--tilt)) scale(${k})`;
      } else p.el.style.transform = `translate(-50%, ${-p.t * 70}px) scale(${1 + Math.min(p.t * 4, 0.4)})`;
      p.el.style.opacity = String(Math.max(0, 1 - p.t / 1.1));
      if (p.t > 1.1) p.el.remove();
      return p.t <= 1.1;
    });
  }

  /** The minimap: the road round the bus, north is the bus's heading. */
  drawMap(route: Route, bus: Bus, zs: readonly ZView[], done: boolean, me: { x: number; z: number } | null) {
    const g = this.map.getContext('2d')!;
    const S = this.map.width;
    const scale = 0.55; // px per metre
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2 - 2, 0, 7);
    g.clip();
    g.fillStyle = 'rgba(40,60,30,0.75)';
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(bus.h);
    const P = (x: number, z: number) => [(x - bus.x) * scale, (z - bus.z) * scale] as const;
    g.strokeStyle = '#b8b8c4';
    g.lineWidth = 6;
    g.lineJoin = 'round';
    g.beginPath();
    let started = false;
    for (const p of route.road) {
      if (Math.abs(p.x - bus.x) > 220 || Math.abs(p.z - bus.z) > 220) {
        started = false;
        continue;
      }
      const [x, y] = P(p.x, p.z);
      if (started) g.lineTo(x, y);
      else g.moveTo(x, y);
      started = true;
    }
    g.stroke();
    // The checkpoint (until it's cleared), its job's things, and the gate.
    const dot = (wx: number, wz: number, r: number, color: string) => {
      const [x, y] = P(wx, wz);
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    };
    dot(route.stop.x, route.stop.z, 6, done ? '#7a7a7a' : '#ffe14a');
    dot(route.gate.x, route.gate.z, 5, done ? '#3aff8a' : '#ff5a5a');
    for (const s of route.sites) dot(s.x, s.z, 3, s.kind === 'keg' ? '#ffb03a' : '#58d0ff');
    if (me) dot(me.x, me.z, 3.5, '#ffffff');
    g.fillStyle = '#ff5a5a';
    for (const z of zs) {
      if (z.st === 'dead') continue;
      const [x, y] = P(z.x, z.z);
      g.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
    g.restore();
    g.fillStyle = '#f2a516';
    g.beginPath();
    g.moveTo(S / 2, S / 2 - 8);
    g.lineTo(S / 2 + 5, S / 2 + 6);
    g.lineTo(S / 2 - 5, S / 2 + 6);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2 - 2, 0, 7);
    g.stroke();
  }
}
