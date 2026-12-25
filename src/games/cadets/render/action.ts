// The fight, drawn: villains and their capes, tracer, missiles, lightning, beams, and what every event in the
// simulation looks like when it lands.

import * as THREE from 'three';
import { BOSSES, FOES, type AnyFoe } from '../core/foes.ts';
import { clamp, damp, smooth } from '../core/math.ts';
import { type Ev, type Foe, type Run } from '../core/run.ts';
import { newFrame } from '../core/track.ts';
import type { TrackDef, WorldId } from '../core/tracks.ts';
import { trackMatrix } from './field.ts';
import { BEAM, Beams, FX, Motes, Particles } from './fx.ts';
import type { Shared } from './glsl.ts';
import type { Scenes } from './scenes.ts';
import { heroModel, HeroView, type HeroModel } from './heroes.ts';
import { Kit } from './kit.ts';
import { RivalsView } from './rivals.ts';
import { STREAK } from '../core/streak.ts';
import type { Materials } from './materials.ts';
import { TIERS, type Tier } from './post.ts';
import { Props } from './props.ts';

const AIR: Record<WorldId, [{ color: string; size: number; fall: number; streak: number; glow: number }, { color: string; size: number; fall: number; streak: number; glow: number }]> = {
  halcyon: [{ color: '#ffb890', size: 0.045, fall: 0.6, streak: 1, glow: 1.1 }, { color: '#9fb8ff', size: 0.03, fall: 34, streak: 1.4, glow: 0.9 }],
  halo: [{ color: '#cfe4ff', size: 0.04, fall: 0, streak: 1, glow: 1.2 }, { color: '#ffd0a0', size: 0.045, fall: 0, streak: 1, glow: 1.4 }],
  abyss: [{ color: '#5dffcf', size: 0.075, fall: -0.8, streak: 0.8, glow: 1.6 }, { color: '#9fe0ff', size: 0.03, fall: 38, streak: 1.4, glow: 0.8 }],
  ember: [{ color: '#ffd0a0', size: 0.05, fall: 0.4, streak: 1.2, glow: 0.8 }, { color: '#ff7a30', size: 0.06, fall: -2.2, streak: 1, glow: 2.4 }],
};

interface Zap { x: number; y: number; z: number; ex: number; ey: number; ez: number; t: number; life: number; w: number; c: THREE.Color; kind: number }

/** Ends that keep up with the player (muzzle flash and the like) need the craft's velocity. */
export class Action {
  readonly group = new THREE.Group();
  readonly parts: Particles;
  readonly beams: Beams;
  readonly motes: Motes;
  readonly props: Props;
  readonly light = new THREE.PointLight('#fff', 0, 140, 1.6);
  private models = new Map<AnyFoe, HeroModel>();
  private free = new Map<AnyFoe, HeroView[]>();
  private seat: (HeroView | null)[] = [];
  private seatId: string[] = [];
  private clones: HeroView[] = [];
  private whale: THREE.Mesh | null = null;
  private whaleAt = { d: 0, x: 0, y: 0, roll: 0, on: 0 };
  private zaps: Zap[] = Array.from({ length: 14 }, () => ({ x: 0, y: 0, z: 0, ex: 0, ey: 0, ez: 0, t: 9, life: 0.3, w: 1, c: new THREE.Color(), kind: 1 }));
  private zi = 0;
  private f = newFrame();
  private m = new THREE.Matrix4();
  private k = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Vector3();
  private v = new THREE.Vector3();
  private c = new THREE.Color();
  private lightT = 0;
  private lightP = 0;
  private dens: number;
  private lastS = 0;
  private eye = new THREE.Vector3();
  private aura = 0;
  /** The bubble: how much of it there is, and how hard it's just been hit. */
  private glass = 0;
  private pop = 0;
  private gunI = 0;
  private white = new THREE.Color('#ffffff');
  readonly rivals: RivalsView | null = null;
  private wing = 0;
  /** The stage's set pieces, run from here so they can throw sparks. */
  scenes: Scenes | null = null;
  private k2 = new THREE.Matrix4();
  /** Where to steal a look when somebody makes an entrance, and how hard. */
  readonly meet = new THREE.Vector3();
  meetK = 0;
  /** Rings running out across the road from wherever something landed. */
  private hoops = Array.from({ length: 8 }, () => ({ s: 0, x: 0, t: 9, life: 1, r: 1, c: new THREE.Color(), k: 1 }));
  private hi = 0;
  private smokeT = 0;
  shock: (p: THREE.Vector3, k: number) => void = () => {};
  kick: (k: number) => void = () => {};
  feel: { flash: number; impact: number; hurt: number; dark: number };

  private mats: Materials;

  constructor(all: Materials, private shared: Shared, def: TrackDef, tier: Tier, feel: { flash: number; impact: number; hurt: number; dark: number }) {
    this.feel = feel;
    const mats = (this.mats = all.fork());
    this.dens = TIERS[tier].parts;
    this.parts = new Particles(shared, Math.round(2600 * this.dens));
    this.beams = new Beams(shared);
    this.motes = new Motes(shared, Math.round(520 * this.dens), AIR[def.world][def.mood]);
    this.props = new Props(mats, shared, def.world);
    if (def.kind === 'sprint') this.group.add((this.rivals = new RivalsView(mats, tier)).mesh);
    this.group.add(this.props.group, this.parts.mesh, this.beams.mesh, this.motes.mesh, this.light);
    // Everyone this track needs, built and waiting before the start.
    const need = new Map<AnyFoe, number>();
    for (const f of def.fights) {
      const n = new Map<AnyFoe, number>();
      for (const id of f.foes) n.set(id, (n.get(id) ?? 0) + 1);
      for (const [id, k] of n) need.set(id, Math.max(need.get(id) ?? 0, k));
    }
    if (def.boss) need.set(def.boss.id, 1);
    for (const [id, n] of need) for (let i = 0; i < n + (id === 'sidekick' ? 2 : 0); i++) this.release(id, this.make(id));
    if (need.has('stutterstep') || need.has('aureon')) for (let i = 0; i < 4; i++) this.clones.push(this.make(need.has('stutterstep') ? 'stutterstep' : 'aureon'));
    if (need.has('fathom')) this.whale = this.makeWhale();
  }

  private make(id: AnyFoe): HeroView {
    let m = this.models.get(id);
    if (!m) this.models.set(id, (m = heroModel(id, this.mats)));
    const h = new HeroView(m, this.mats, Math.random() * 9);
    this.group.add(h.root);
    return h;
  }
  private release(id: AnyFoe, h: HeroView) {
    h.root.visible = false;
    const l = this.free.get(id);
    if (l) l.push(h);
    else this.free.set(id, [h]);
  }

  private makeWhale(): THREE.Mesh {
    const k = new Kit();
    const skin = { c: '#24525c', rough: 0.28, metal: 0.1, pat: 'organic' as const };
    const belly = { c: '#8fd0c0', rough: 0.4, pat: 'organic' as const };
    k.loft([{ z: 34, w: 2, h: 1.4, y: -1 }, { z: 31, w: 6.4, h: 4, y: -0.6, n: 2.6 }, { z: 22, w: 9.6, h: 7, n: 2.5 }, { z: 8, w: 10.6, h: 8.2, n: 2.3 }, { z: -8, w: 9, h: 7.2 }, { z: -24, w: 5.4, h: 4.6, y: 0.6 }, { z: -38, w: 2.4, h: 2.2, y: 1 }, { z: -47, w: 1, h: 0.9, y: 1.2 }], skin, { seg: 30 });
    k.loft([{ z: 32.6, w: 4.6, h: 2, y: -2.6 }, { z: 22, w: 8, h: 4, y: -4 }, { z: 6, w: 8.4, h: 4.4, y: -4.4 }, { z: -12, w: 5.4, h: 3, y: -3.8 }], belly, { seg: 24 });
    for (let i = 0; i < 7; i++) k.tube([[(i - 3) * 1.7, -5.6, 28], [(i - 3) * 2.2, -7.9 + Math.abs(i - 3) * 0.4, 14], [(i - 3) * 1.8, -7.6 + Math.abs(i - 3) * 0.4, -4]], 0.28, skin, { side: 5 });
    k.both(() => {
      k.loft([{ z: 7, w: 5, h: 1.1 }, { z: 16, w: 4.2, h: 0.8, x: 3 }, { z: 26, w: 2.6, h: 0.5, x: 8 }, { z: 33, w: 0.5, h: 0.2, x: 13 }], skin, { seg: 14, ry: Math.PI / 2, y: -3, z: 10, rz: -0.24 });
      k.loft([{ z: 0, w: 2.6, h: 0.7 }, { z: 7, w: 2.8, h: 0.5, x: 2.6 }, { z: 14, w: 0.7, h: 0.2, x: 6.6 }], skin, { seg: 12, ry: Math.PI / 2, y: 1.2, z: -46 });
      k.ball(0.95, { c: '#8affe0', glow: 7 }, 8.9, -0.4, 24, { seg: 12, sx: 0.5 });
      k.ring(1.4, 0.4, skin, 9.0, -0.4, 24, { ry: Math.PI / 2, seg: 18, side: 7 });
      // Rows of light down her flanks.
      for (let r = 0; r < 3; r++) for (let i = 0; i < 13; i++) { const z = 24 - i * 4.4; const w = Math.max(1, 10.4 - Math.pow(Math.abs(z - 8) / 42, 1.6) * 10); k.ball(0.55 - r * 0.1, { c: r === 1 ? '#ff6ad0' : '#45ffc8', glow: 4.5 }, w * Math.cos(-0.25 + r * 0.42), 7.3 * Math.sin(-0.25 + r * 0.42) * (w / 10.4), z + (r % 2) * 2, { seg: 7, sx: 0.5 }); }
    });
    // Barnacled armour, and a saddle that has seen some weather.
    for (let i = 0; i < 9; i++) k.box(3 + (i % 3), 1.2, 3.4, { c: '#7a6a3a', rough: 0.5, metal: 0.8, pat: 'panel' }, ((i % 3) - 1) * 3.4, 7.6 - Math.abs((i % 3) - 1) * 1.1, 18 - Math.floor(i / 3) * 4, { b: 0.3, rz: -((i % 3) - 1) * 0.35 });
    const geo = k.build();
    const mat = this.mats.uber({ rim: 1.1, env: 1, key2: 0.35, rock: 14, key: 'whale', vert: 'float wz = position.z; transformed.y += sin(wz * .055 - uTime * 2.1) * (1. - smoothstep(-10., 40., wz)) * 5.2; transformed.x += sin(wz * .04 - uTime * 1.3) * (1. - smoothstep(-10., 34., wz)) * 2.;' });
    const w = new THREE.Mesh(geo, mat);
    w.matrixAutoUpdate = false;
    w.frustumCulled = false;
    w.visible = false;
    w.castShadow = true;
    this.group.add(w);
    return w;
  }

  private spot(run: Run, s: number, x: number, y: number, o: THREE.Vector3): THREE.Vector3 {
    const f = run.track.frame(s, this.f);
    return o.set(f.px + f.rx * x + f.ux * y, f.py + f.ry * x + f.uy * y, f.pz + f.rz * x + f.uz * y);
  }
  /** The way the road is going at s, times `k`. */
  private along(run: Run, s: number, k: number, o: THREE.Vector3): THREE.Vector3 {
    const f = run.track.frame(s, this.f);
    return o.set(f.tx * k, f.ty * k, f.tz * k);
  }
  flash(p: THREE.Vector3, c: THREE.ColorRepresentation, power: number, t = 0.28) {
    // Right in front of you the same light would burn the whole road white.
    power *= clamp(p.distanceTo(this.eye) / 65, 0.1, 1);
    // There's one lamp. Don't carry it off to a muzzle flash while it's still fading from a blast up the road: that's
    // the blast's light at the muzzle's distance.
    if (power < this.lightP * (this.lightT > 0 ? 1 : 0) || power * 9 < this.light.intensity * 0.5) return;
    this.light.position.copy(p);
    this.light.color.set(c);
    this.lightP = power;
    this.lightT = t;
  }
  private hoop(s: number, x: number, r: number, life: number, c: THREE.ColorRepresentation, k = 1, wait = 0) {
    const h = this.hoops[this.hi++ % this.hoops.length];
    h.s = s;
    h.x = x;
    h.t = -wait;
    h.life = life;
    h.r = r;
    h.k = k;
    h.c.set(c);
  }
  private zap(kind: number, a: THREE.Vector3, b: THREE.Vector3, c: THREE.ColorRepresentation, w: number, life: number) {
    const z = this.zaps[this.zi++ % this.zaps.length];
    z.kind = kind;
    z.x = a.x;
    z.y = a.y;
    z.z = a.z;
    z.ex = b.x;
    z.ey = b.y;
    z.ez = b.z;
    z.c.set(c);
    z.w = w;
    z.t = 0;
    z.life = life;
  }

  // ------------------------------------------------------------------------------------------ events

  event(run: Run, e: Ev, craftM: THREE.Matrix4, guns: THREE.Vector3[], glow: THREE.Color) {
    const P = this.parts;
    const p = this.p;
    const v = this.v;
    const R = () => Math.random() * 2 - 1;
    switch (e.kind) {
      case 'missile':
        this.along(run, run.s, run.v, v);
        p.copy(guns[(this.gunI++ >> 0) % guns.length]).applyMatrix4(craftM);
        P.add(FX.star, p.x, p.y, p.z, v.x, v.y, v.z, 0.07, 0.9, 1.4, 1.5, 1.05, 0.55, 0);
        this.flash(p, '#ffb070', 5, 0.08);
        this.kick(0.05);
        break;
      case 'bubble':
        this.pop = 1;
        this.kick(0.06);
        break;
      case 'parry': {
        // It breaks on the glass: a ring, a spray of it, and white if you timed it.
        this.along(run, run.s, run.v, v);
        this.spot(run, run.s + clamp(e.s - run.s, 1, 7), run.x + clamp(e.x - run.x, -4, 4), e.y + 0.6, p);
        const c = this.c.set(e.b ? '#fff4c8' : '#8fe6ff');
        P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.34, 2, e.b ? 15 : 10, c.r * 0.9, c.g * 0.9, c.b * 0.9, 0);
        P.add(FX.star, p.x, p.y, p.z, v.x, v.y, v.z, 0.12, e.b ? 4.5 : 3, 2, c.r, c.g, c.b, 0);
        for (let i = 0; i < (e.b ? 26 : 14); i++) P.add(FX.spark, p.x, p.y, p.z, v.x + R() * 46, v.y + R() * 34 + 10, v.z + R() * 46, 0.3 + Math.random() * 0.4, 0.22, 0.05, c.r * 1.4, c.g * 1.4, c.b * 1.4, 1.5);
        this.flash(p, e.b ? '#fff0c0' : '#8fe6ff', e.b ? 34 : 18, 0.14);
        this.kick(e.b ? 0.35 : 0.22);
        this.pop = 1;
        break;
      }
      case 'hit': {
        this.spot(run, e.s, e.x, e.y, p);
        this.along(run, e.s, run.v * 0.86, v);
        const guard = e.id === 'guard';
        const n = guard ? 3 : e.id === 'body' ? 5 : 6;
        const c = guard ? this.c.set('#9fd8ff') : this.c.set('#ffd9a0');
        P.add(FX.star, p.x, p.y, p.z, v.x, v.y, v.z, 0.12, 2.6, 4.4, c.r * 1.6, c.g * 1.5, c.b * 1.3, 0);
        for (let i = 0; i < n; i++) P.add(FX.spark, p.x, p.y, p.z, v.x + R() * 30, v.y + R() * 26 + 8, v.z + R() * 30, 0.22 + Math.random() * 0.25, 0.16, 0.05, c.r, c.g * 0.8, c.b * 0.6, 1.5);
        if (guard) P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.25, 1, 6, 0.5, 0.9, 1.2, 0);
        break;
      }
      case 'boom': {
        const back = e.id === 'throw' ? 0.6 : 0.7;
        this.spot(run, e.s, e.x, e.y, p);
        this.along(run, e.s, run.v * back, v);
        // Yours come four a second, straight ahead: small enough to see the road through.
        const mine = e.id === 'missile';
        P.burst(p, v, mine ? 1.1 + e.a * 1.7 : 1.4 + e.a * 4, mine ? '#ff9a48' : '#ff8a5a', this.dens * (mine ? 0.45 : 0.4 + e.a * 0.5), false);
        this.flash(p, '#ffb070', (mine ? 55 : 160) * e.a, 0.2);
        break;
      }
      case 'pop': {
        this.spot(run, e.s, e.x, e.y, p);
        const c = e.id === 'mirror' ? '#ffa0e8' : e.id === 'shard' ? '#9fe8ff' : e.id === 'moon' ? '#c0a0ff' : e.id === 'clone' ? '#c8ff60' : '#ff8a40';
        this.along(run, e.s, run.v * 0.4, v);
        // Broken on the bubble, it's right in front of the lens: small, or it's all you see.
        const held = run.bubT > 0;
        P.burst(p, v, held ? 1.2 : e.id === 'clone' ? 2.6 : e.id === 'mine' ? 3 : 4, c, held ? this.dens * 0.4 : this.dens, !held && e.id !== 'clone');
        if (e.id === 'shard' || e.id === 'mirror') for (let i = 0; i < 16 * this.dens; i++) P.add(FX.chunk, p.x + R() * 2, p.y + R() * 3, p.z + R() * 2, v.x + R() * 26, v.y + R() * 20 + 8, v.z + R() * 26, 0.7 + Math.random() * 0.5, 0.5, 0.2, 0.8, 1.1, 1.4, 0.6);
        this.flash(p, c, held ? 26 : 190, 0.22);
        this.shock(p, 0.5);
        this.kick(0.18);
        break;
      }
      case 'kill':
      case 'bosskill': {
        const boss = e.kind === 'bosskill';
        const def = boss ? BOSSES[e.id as 'aureon'] : FOES[e.id as 'volta'];
        this.spot(run, e.s, e.x, e.y, p);
        this.along(run, e.s, run.v * 0.9, v);
        const size = boss ? 17 : e.id === 'sidekick' ? 3 : 8.5;
        P.burst(p, v, size, def.color, this.dens * (boss ? 2 : 1.2), true, 0.3);
        this.flash(p, def.color, boss ? 1100 : e.id === 'sidekick' ? 90 : 280, boss ? 0.9 : 0.4);
        this.shock(p, boss ? 2.4 : e.id === 'sidekick' ? 0.7 : 1.3);
        this.kick(boss ? 1.2 : e.id === 'sidekick' ? 0.22 : 0.55);
        this.feel.flash = Math.max(this.feel.flash, boss ? 0.6 : e.id === 'sidekick' ? 0.04 : 0.14);
        if (e.id !== 'sidekick') {
          this.feel.impact = 1;
          P.wreckage(p, v, size, def.color, this.dens * (boss ? 1.6 : 1));
          this.hoop(e.s, e.x, boss ? 120 : 62, boss ? 1.1 : 0.7, def.color, 1);
        }
        break;
      }
      case 'phase':
        this.spot(run, e.s, e.x, e.y, p);
        this.along(run, e.s, run.v * 0.95, v);
        P.burst(p, v, 11, BOSSES[e.id as 'aureon'].color, this.dens * 1.4);
        this.shock(p, 1.8);
        this.kick(0.8);
        this.feel.impact = 1;
        this.flash(p, BOSSES[e.id as 'aureon'].color, 1500, 0.6);
        break;
      case 'crash':
      case 'wreck':
      case 'dead': {
        this.spot(run, run.s + 2, run.x, run.y, p);
        this.along(run, run.s, run.v * (e.kind === 'crash' ? 0.85 : 0.35), v);
        P.burst(p, v, e.kind === 'crash' ? 2.6 : 7, '#ff9a50', this.dens * (e.kind === 'crash' ? 0.8 : 1.8));
        if (e.kind !== 'crash') P.wreckage(p, v, 5, '#ff9a50', this.dens);
        this.shock(p, e.kind === 'crash' ? 0.6 : 1.4);
        this.kick(e.kind === 'crash' ? 0.75 : 1.3);
        this.feel.hurt = 1;
        this.flash(p, '#ffa060', 420, 0.35);
        break;
      }
      case 'hurt':
        this.kick(0.3);
        this.feel.hurt = Math.max(this.feel.hurt, 0.6);
        break;
      case 'near': {
        this.along(run, run.s, run.v, v);
        for (let i = 0; i < 7; i++) {
          this.spot(run, run.s + R() * 2.5, run.x + e.b * 2.1, run.y + R() * 0.6, p);
          P.add(FX.spark, p.x, p.y, p.z, v.x * 0.7 + R() * 9, v.y * 0.7 + 6 + R() * 6, v.z * 0.7 + R() * 9, 0.3, 0.14, 0.04, 0.7, 1.1, 1.4, 1);
        }
        this.kick(0.1);
        break;
      }
      case 'cell': {
        this.spot(run, run.s + 3, e.x, e.y, p);
        this.along(run, run.s, run.v * 0.97, v);
        P.add(FX.star, p.x, p.y, p.z, v.x, v.y, v.z, 0.18, 1.3, 2.4, 0.5, 1.4, 1.6, 0);
        for (let i = 0; i < 3; i++) P.add(FX.spark, p.x, p.y, p.z, v.x + R() * 9, v.y + R() * 9, v.z + R() * 9, 0.3, 0.09, 0.03, 0.4, 1.2, 1.4, 1);
        break;
      }
      case 'ring':
      case 'pad':
      case 'repair':
      case 'ammo': {
        this.spot(run, run.s + 5, e.x, e.kind === 'pad' ? 1 : e.y, p);
        this.along(run, run.s, run.v * 1.05, v);
        const c = e.kind === 'repair' ? this.c.set('#6dff9a') : e.kind === 'ammo' ? this.c.set('#ffb347') : this.c.set('#6fe8ff');
        P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.4, 4, 11, c.r * 1.4, c.g * 1.4, c.b * 1.4, 0);
        for (let i = 0; i < 12; i++) P.add(FX.spark, p.x + R() * 3, p.y + R() * 2, p.z + R() * 3, v.x + R() * 18, v.y + R() * 14, v.z + R() * 18, 0.4, 0.13, 0.04, c.r, c.g, c.b, 1);
        break;
      }
      case 'slam':
      case 'land': {
        const k = e.kind === 'slam' ? 1.4 : e.a;
        if (k < 0.35) break;
        this.along(run, run.s, run.v * 0.92, v);
        const f = run.track.frame(run.s + 1, this.f);
        for (let i = 0; i < 26 * k * this.dens; i++) {
          const a = (i / (26 * k * this.dens)) * Math.PI * 2;
          const cx = Math.cos(a);
          const cz = Math.sin(a);
          this.spot(run, run.s + 1 + cz * 1.4, run.x + cx * 1.8, 0.3, p);
          const sp = 24 * k;
          P.add(i % 3 ? FX.spark : FX.smoke, p.x, p.y, p.z, v.x + (f.rx * cx + f.tx * cz) * sp + f.ux * 5, v.y + (f.ry * cx + f.ty * cz) * sp + f.uy * 5, v.z + (f.rz * cx + f.tz * cz) * sp + f.uz * 5, 0.45, i % 3 ? 0.18 : 0.9, i % 3 ? 0.04 : 2.4, i % 3 ? 0.6 : 0.2, i % 3 ? 1.2 : 0.2, i % 3 ? 1.6 : 0.22, 2);
        }
        if (e.kind === 'slam') {
          this.spot(run, run.s + 2, run.x, 0.6, p);
          this.shock(p, 0.9);
        }
        this.kick(0.22 * k);
        break;
      }
      case 'over':
        this.spot(run, run.s + 2, run.x, run.y, p);
        this.along(run, run.s, run.v, v);
        P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.6, 2, 26, 1.2, 0.5, 1.8, 0);
        P.add(FX.glow, p.x, p.y, p.z, v.x, v.y, v.z, 0.4, 8, 4, 0.7, 0.3, 1.3, 0);
        this.shock(p, 1.6);
        this.kick(0.7);
        this.feel.flash = Math.max(this.feel.flash, 0.5);
        break;
      case 'launch':
      case 'drift':
      case 'boost':
        this.spot(run, run.s - 3, run.x, run.y, p);
        this.along(run, run.s, run.v * 0.8, v);
        P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.35, 1.5, 9, glow.r, glow.g, glow.b, 0);
        this.kick(0.14);
        break;
      case 'deflect':
        this.spot(run, run.s + 2, e.x, e.y, p);
        this.along(run, run.s, run.v, v);
        P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.28, 1, 8, 1.4, 1.2, 0.6, 0);
        P.add(FX.star, p.x, p.y, p.z, v.x, v.y, v.z, 0.2, 5, 3, 2, 1.7, 1, 0);
        this.kick(0.2);
        break;
      case 'strike': {
        if (e.b === 0 && e.a === 1) break;
        this.spot(run, e.s, e.x, 0.4, p);
        this.along(run, e.s, 20, v);
        const meteor = e.id === '#ff7a2a';
        if (meteor) P.burst(p, v, 6.5, '#ff7a2a', this.dens * 1.1);
        else {
          this.q.copy(p);
          this.q.y += 150;
          this.q.x += R() * 30;
          this.zap(BEAM.zap, this.q, p, e.id, 9, 0.32);
          this.zap(BEAM.zap, this.q.setX(this.q.x + 14), p, e.id, 5, 0.24);
          P.add(FX.glow, p.x, p.y, p.z, 0, 0, 0, 0.3, 9, 5, 0.7, 0.85, 1.2, 0);
          for (let i = 0; i < 22 * this.dens; i++) P.add(FX.spark, p.x, p.y, p.z, v.x + R() * 50, v.y + 10 + Math.random() * 40, v.z + R() * 50, 0.4 + Math.random() * 0.4, 0.22, 0.05, 0.9, 1.2, 2, 1.2);
          this.shared.uBolt.value = 0.55;
        }
        this.flash(p, meteor ? '#ff9040' : '#cfe0ff', 190, 0.25);
        this.shock(p, 1.1);
        this.kick(0.42);
        break;
      }
      case 'quake': {
        this.kick(0.6);
        if (e.a === 1) break;
        this.along(run, e.s, 0, v);
        for (let i = 0; i < 6; i++) {
          this.spot(run, e.s - 45 + i * 18, e.x + R() * 5, 1, p);
          P.burst(p, v, 4.5, e.id, this.dens * 0.55);
        }
        this.shock(p, 1.8);
        this.flash(p, e.id, 220, 0.3);
        break;
      }
      case 'rip':
        for (let i = 0; i < 16 * this.dens; i++) {
          this.spot(run, e.s + R() * 20, e.x + R() * 6, 0.5, p);
          P.add(i % 2 ? FX.chunk : FX.smoke, p.x, p.y, p.z, R() * 10, 14 + Math.random() * 18, R() * 10, 1.1, i % 2 ? 0.7 : 2, i % 2 ? 0.4 : 6, 0.25, 0.2, 0.18, 0.5);
        }
        this.kick(0.35);
        break;
      case 'spike':
        for (let i = 0; i < 9 * this.dens; i++) {
          this.spot(run, e.s + R() * 2, e.x + R() * 2, 0.5, p);
          const ice = e.id === 'shard';
          P.add(i % 2 ? FX.chunk : FX.smoke, p.x, p.y, p.z, R() * 14, 10 + Math.random() * 16, R() * 14, 0.8, i % 2 ? 0.4 : 1.2, i % 2 ? 0.2 : 3.6, ice ? 0.7 : 0.1, ice ? 1 : 0.35, ice ? 1.2 : 0.35, 0.8);
        }
        break;
      case 'blink': {
        this.spot(run, e.s, e.x, e.y, p);
        this.along(run, e.s, run.v, v);
        const c = e.a === 2 ? this.c.set('#b6ff3a') : this.c.set('#ff8adf');
        P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.35, 8, 1, c.r * 1.4, c.g * 1.4, c.b * 1.4, 0);
        for (let i = 0; i < 14; i++) P.add(FX.chunk, p.x + R() * 3, p.y + R() * 4, p.z + R() * 3, v.x + R() * 16, v.y + R() * 16, v.z + R() * 16, 0.5, 0.4, 0.1, c.r, c.g, c.b, 1);
        break;
      }
      case 'reflect':
        this.spot(run, e.s, e.x, e.y, p);
        this.along(run, e.s, 0, v);
        P.add(FX.star, p.x, p.y, p.z, 0, 0, 0, 0.14, 3, 5, 1.6, 0.8, 1.4, 0);
        break;
      case 'spin': {
        // Somebody's race just got worse: their colour goes everywhere.
        const id = e.id.split(':')[0];
        const who = run.field?.rivals.find((q) => q.who.id === id);
        this.spot(run, e.s, e.x, e.y, p);
        this.along(run, e.s, run.v * 0.75, v);
        // A streak takes the lot of them at once: seven full fireballs in your face is a white screen.
        const many = /day|wave/.test(e.id);
        P.burst(p, v, many ? 1.8 : e.b ? 3.4 : 2.4, who?.who.tag ?? '#ffa060', this.dens * (many ? 0.35 : e.b ? 1 : 0.6), true);
        if (e.b && !/day|wave/.test(e.id)) this.hoop(e.s, e.x, 30, 0.5, who?.who.tag ?? '#ffa060', 0.7);
        // One ripple each when it's you and them; a streak takes several at once and has its own.
        if (e.b && !/day|wave/.test(e.id)) {
          this.shock(p, 0.55);
          this.kick(0.26);
        }
        break;
      }
      case 'swipe':
        this.spot(run, e.s, e.x, e.y, p);
        this.along(run, run.s, run.v * 0.8, v);
        for (let i = 0; i < 16 * this.dens; i++) P.add(FX.spark, p.x, p.y + R(), p.z, v.x + R() * 30, v.y + 6 + Math.random() * 20, v.z + R() * 30, 0.3 + Math.random() * 0.3, 0.2, 0.05, 2, 1.3, 0.6, 1);
        P.add(FX.star, p.x, p.y, p.z, v.x, v.y, v.z, 0.12, 3, 2, 2, 1.5, 1, 0);
        this.kick(0.3);
        break;
      case 'pass':
        // Air slapping off them as you go by.
        this.along(run, run.s, run.v * 0.6, v);
        for (let i = 0; i < 10 * this.dens; i++) {
          this.spot(run, run.s + 4 + R() * 6, run.x + e.b * 3.4, 1.5 + R() * 1.6, p);
          P.add(FX.spark, p.x, p.y, p.z, v.x, v.y, v.z, 0.3, 0.16, 0.05, 1, 1.3, 1.5, 0.4);
        }
        this.kick(0.12);
        break;
      case 'sling':
        this.spot(run, run.s - 2, run.x, run.y, p);
        this.along(run, run.s, run.v * 0.85, v);
        for (let i = 0; i < 3; i++) P.add(FX.ring, p.x - v.x * 0.01 * i, p.y - v.y * 0.01 * i, p.z - v.z * 0.01 * i, v.x, v.y, v.z, 0.3 + i * 0.1, 1.5, 8 + i * 3, 0.8 * e.b, 1.3 * e.b, 1.5 * e.b, 0);
        this.kick(0.25 * e.b);
        break;
      case 'streak':
        this.spot(run, run.s + 3, run.x, run.y + 0.5, p);
        this.along(run, run.s, run.v, v);
        if (e.a === 1) {
          this.shock(p, 0.7);
          this.kick(0.8);
          this.feel.flash = Math.max(this.feel.flash, 0.1);
          for (let i = 0; i < 2; i++) P.add(FX.ring, p.x, p.y, p.z, v.x * (1.15 + i * 0.3), v.y * (1.15 + i * 0.3), v.z * (1.15 + i * 0.3), 0.5 + i * 0.12, 3, 34 + i * 16, 0.3, 0.7, 1.1, 0);
          this.flash(p, '#6fd0ff', 160, 0.4);
        } else if (e.a === 0) P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.5, 3, 13, 0.6, 1.5, 0.9, 0);
        break;
      case 'thud': {
        // A piece of it lands: dust kicked out low and wide, and a shove you can feel.
        this.along(run, e.s, 0, v);
        const w = Math.min(9, e.b);
        for (let i = 0; i < 9 * this.dens; i++) {
          this.spot(run, e.s + R() * 4, e.x + R() * w, 0.8, p);
          P.add(i % 3 ? FX.smoke : FX.chunk, p.x, p.y, p.z, R() * 16, 5 + Math.random() * 12, R() * 16, 0.9 + Math.random() * 0.5, i % 3 ? 1.6 : 0.6, i % 3 ? 5 : 0.3, 0.24, 0.21, 0.21, 1.2);
        }
        for (let i = 0; i < 14 * this.dens; i++) {
          this.spot(run, e.s + R() * 4, e.x + R() * w, 0.6, p);
          P.add(FX.spark, p.x, p.y, p.z, R() * 40, 6 + Math.random() * 26, R() * 40, 0.5, 0.24, 0.05, 2.2, 1.1, 0.35, 1);
        }
        this.kick(0.35);
        break;
      }
      case 'leap':
        this.kick(0.5);
        this.along(run, run.s, run.v * 0.6, v);
        for (let i = 0; i < 26 * this.dens; i++) {
          this.spot(run, run.s + R() * 3, run.x + R() * 5, 0.4, p);
          P.add(FX.spark, p.x, p.y, p.z, v.x + R() * 34, v.y + Math.random() * 26, v.z + R() * 34, 0.5, 0.3, 0.05, 2.4, 1.2, 0.4, 1);
        }
        break;
      case 'dayhit': {
        // The ground under it: thrown road, fire left behind, and a ring you feel. No flashes: the light is the flash.
        this.along(run, e.s, run.v * 0.55, v);
        const n = this.dens;
        for (let i = 0; i < 4 * n; i++) {
          const x = R() * 13;
          this.spot(run, e.s + R() * 8, x, 0.6 + Math.random() * 2, p);
          P.add(FX.fire, p.x, p.y, p.z, v.x + R() * 14, v.y + 8 + Math.random() * 26, v.z + R() * 14, 0.6 + Math.random() * 0.4, 1.2, 3.4 + Math.random() * 2.6, 1.0, 0.36, 0.08, 1.2);
        }
        for (let i = 0; i < 20 * n; i++) {
          this.spot(run, e.s + R() * 10, R() * 14, 0.6, p);
          P.add(i % 3 ? FX.spark : FX.chunk, p.x, p.y, p.z, v.x + R() * 46, v.y + 26 + Math.random() * 70, v.z + R() * 46, 0.7 + Math.random() * 0.7, i % 3 ? 0.26 : 1.1, i % 3 ? 0.06 : 0.5, i % 3 ? 2 : 0.3, i % 3 ? 1 : 0.2, i % 3 ? 0.3 : 0.16, 0.6);
        }
        for (let i = 0; i < 3 * n; i++) {
          this.spot(run, e.s - 10 + R() * 8, R() * 12, 3, p);
          P.add(FX.smoke, p.x, p.y, p.z, v.x * 0.5, 12, v.z * 0.5, 1.5, 4, 13, 0.3, 0.17, 0.12, 0.8);
        }
        if (run.day < STREAK.dayWait + 0.2) {
          // It lands. The road jumps, everything loose goes up, and rings run out through the scenery.
          this.spot(run, e.s, 0, 1, p);
          this.shock(p, 1.6);
          this.kick(1.3);
          this.feel.flash = Math.max(this.feel.flash, 0.22);
          this.along(run, e.s, 0, v);
          P.wreckage(p, v, 8, '#ff9030', n);
          for (let i = 0; i < 3; i++) this.hoop(e.s, 0, 150 + i * 70, 1.1 + i * 0.35, i ? '#ff9a30' : '#fff0c0', 1.3 - i * 0.3, i * 0.12);
          for (let i = 0; i < 18 * n; i++) {
            const a = (i / (18 * n)) * Math.PI * 2;
            this.spot(run, e.s + Math.sin(a) * 17, Math.cos(a) * 17, 1, p);
            const f = run.track.frame(e.s, this.f);
            const go = 62 + Math.random() * 34;
            P.add(i % 3 ? FX.smoke : FX.fire, p.x, p.y, p.z, (f.rx * Math.cos(a) + f.tx * Math.sin(a)) * go, 7 + Math.random() * 10, (f.rz * Math.cos(a) + f.tz * Math.sin(a)) * go, 0.9 + Math.random() * 0.5, 3, i % 3 ? 11 : 6, i % 3 ? 0.42 : 1.1, i % 3 ? 0.24 : 0.4, i % 3 ? 0.13 : 0.1, 1.3);
          }
        } else this.kick(0.12);
        break;
      }
      case 'flip':
        this.kick(0.6);
        this.feel.flash = Math.max(this.feel.flash, 0.25);
        break;
      case 'respawn':
        this.spot(run, run.s + 2, run.x, run.y, p);
        this.along(run, run.s, run.v, v);
        P.add(FX.ring, p.x, p.y, p.z, v.x, v.y, v.z, 0.6, 14, 1, 0.6, 1.2, 1.6, 0);
        break;
      default:
    }
  }

  // ------------------------------------------------------------------------------------------ every frame

  sync(run: Run, dt: number, time: number, view: number, craftM: THREE.Matrix4, glow: THREE.Color, camV: THREE.Vector3, eye: THREE.Vector3) {
    const P = this.parts;
    P.now = time;
    this.eye.copy(eye);
    this.props.sync(run, time, view, this.scenes);
    this.beams.begin();
    this.rivals?.sync(run, dt, time, this.beams, P, eye);
    this.streaks(run, dt, time, craftM);
    if (this.scenes) {
      const c = this.scenes.cue;
      c.P = P;
      c.B = this.beams;
      c.dens = this.dens;
      this.scenes.sync(run, dt, time, view);
    }
    this.bolts(run, dt, glow);
    this.meetK = 0;
    this.villains(run, dt, time);
    this.damage(run, dt, craftM);
    for (const h of this.hoops) {
      if (h.t > h.life) continue;
      h.t += dt;
      const u = clamp(h.t / h.life, 0, 1);
      if (h.t <= 0 || u >= 1) continue;
      const w = h.r * (1 - Math.pow(1 - u, 2.4));
      trackMatrix(run.track, h.s, h.x, 0.5, this.m, this.f);
      this.k.makeRotationX(-Math.PI / 2);
      this.m.multiply(this.k);
      this.k.makeScale(w, w, 1);
      const a = h.k * (1 - u) * (1 - u);
      this.props.more('hoop', this.m.multiply(this.k), h.c.r, h.c.g, h.c.b, Math.min(1, a * 1.3));
    }
    this.clonesNow(run, dt, time);
    this.zonesNow(run);
    for (const z of this.zaps) {
      if (z.t > z.life) continue;
      z.t += dt;
      const k = 1 - z.t / z.life;
      this.beams.add(z.kind, z.x, z.y, z.z, z.ex, z.ey, z.ez, z.w * (0.6 + 0.4 * k), z.c.r * k * 1.6, z.c.g * k * 1.6, z.c.b * k * 1.6, Math.floor(time * 30));
    }
    // Scraping the rail throws a plume of sparks; boosting sheds light.
    const moved = Math.abs(run.s - this.lastS) > 0.01;
    this.lastS = run.s;
    if (run.scraping && moved && run.wreckT <= 0) {
      const side = Math.sign(run.x) * (Math.abs(run.x) < 12 && run.track.island(run.s) > 0 ? -1 : 1);
      this.along(run, run.s, run.v * 0.7, this.v);
      for (let i = 0; i < 3; i++) {
        this.spot(run, run.s + Math.random() * 3 - 1, run.x + side * 2, run.y, this.p);
        P.add(FX.spark, this.p.x, this.p.y, this.p.z, this.v.x + (Math.random() - 0.5) * 22, this.v.y + Math.random() * 16, this.v.z + (Math.random() - 0.5) * 22, 0.3 + Math.random() * 0.4, 0.2, 0.05, 1.8, 0.9, 0.35, 1);
      }
    }
    if (run.gustT > 0 && moved) {
      // The wind made visible: long pale streaks going the way it pushes.
      const f = run.track.frame(run.s + 20 + Math.random() * 60, this.f);
      const d = Math.sign(run.gust);
      for (let i = 0; i < 2; i++) {
        this.spot(run, run.s + 15 + Math.random() * 70, -d * 20 + Math.random() * 20 * d, 1 + Math.random() * 9, this.p);
        P.add(FX.spark, this.p.x, this.p.y, this.p.z, f.rx * d * 90 + f.tx * 90, f.ry * d * 90 + f.ty * 90, f.rz * d * 90 + f.tz * 90, 0.5, 0.22, 0.1, 0.35, 0.5, 0.75, 0.2);
      }
    }
    if (run.diving && !run.air && run.state === 'go' && moved && Math.random() < 0.8) {
      this.along(run, run.s, run.v * 0.75, this.v);
      this.spot(run, run.s - 2, run.x + (Math.random() - 0.5) * 3.6, 0.2, this.p);
      P.add(FX.spark, this.p.x, this.p.y, this.p.z, this.v.x, this.v.y + 5, this.v.z, 0.35, 0.12, 0.03, glow.r, glow.g, glow.b, 1);
    }
    this.aura = damp(this.aura, run.overT > 0 || run.rollT > 0 || (run.grace > 0 && run.wreckT <= 0 && run.state === 'go') ? 1 : 0, 9, dt);
    if (this.aura > 0.02) {
      this.k.makeScale(4.6, 2.6, 5.4);
      this.m.copy(craftM).multiply(this.k);
      this.c.set(run.overT > 0 ? '#c060ff' : run.rollT > 0 ? '#ffe9a0' : '#7fd8ff');
      this.props.bubble(this.m, this.c, this.aura * (run.overT > 0 ? 0.36 : run.rollT > 0 ? 0.6 : 0.24));
    }
    // The bubble: snaps up, holds, and flares when something breaks on it.
    this.pop = damp(this.pop, 0, 9, dt);
    this.glass = damp(this.glass, run.bubT > 0 ? 1 : 0, run.bubT > 0 ? 40 : 14, dt);
    if (this.glass > 0.02) {
      const w = 0.7 + 0.3 * this.glass + this.pop * 0.22;
      this.k.makeScale(4.1 * w, 2.7 * w, 4.9 * w);
      this.m.copy(craftM).multiply(this.k);
      this.c.set('#7fe4ff').lerp(this.white, this.pop * 0.6);
      this.props.bubble(this.m, this.c, this.glass * (0.4 + this.pop * 0.3));
    }
    this.beams.end();
    P.flush(time);
    this.motes.move(camV);
    this.lightT = Math.max(0, this.lightT - dt);
    this.light.intensity = damp(this.light.intensity, this.lightT > 0 ? this.lightP * 9 : 0, 26, dt);
    this.shared.uBolt.value = damp(this.shared.uBolt.value, 0, 7, dt);
  }

  /** Your own craft, the worse for wear: smoke from half a shield down, then sparks, then fire from the engine. */
  private damage(run: Run, dt: number, craftM: THREE.Matrix4) {
    const left = run.shield / run.kit.shield;
    if (dt <= 0 || left > 0.55 || run.state !== 'go' || run.wreckT > 0) return;
    const bad = clamp((0.55 - left) / 0.5, 0, 1);
    this.smokeT -= dt;
    if (this.smokeT > 0) return;
    this.smokeT = 0.05 - 0.022 * bad;
    const P = this.parts;
    this.along(run, run.s, run.v * 0.9, this.v);
    // From one side, so it reads as a wound and leaves the middle of the road clear.
    this.p.set(1.7, 0.5, 2.4).applyMatrix4(craftM);
    const R = () => Math.random() * 2 - 1;
    P.add(FX.smoke, this.p.x, this.p.y, this.p.z, this.v.x + R() * 3, this.v.y + 5, this.v.z + R() * 3, 0.6, 0.8, 2.6 + bad, 0.3, 0.28, 0.3, 0.25);
    if (left < 0.4 && Math.random() < 0.55) for (let i = 0; i < 3; i++) P.add(FX.spark, this.p.x, this.p.y, this.p.z, this.v.x + R() * 14, this.v.y + 4 + Math.random() * 12, this.v.z + R() * 14, 0.3 + Math.random() * 0.2, 0.13, 0.04, 2.2, 1.3, 0.5, 1);
    if (left < 0.26) P.add(FX.fire, this.p.x, this.p.y, this.p.z, this.v.x * 1.06, this.v.y + 2, this.v.z * 1.06, 0.26, 0.3, 0.95, 1.4, 0.55, 0.15, 1);
  }

  /** Drones on your wings, the wave going out, and the sun coming down. */
  private streaks(run: Run, dt: number, time: number, craftM: THREE.Matrix4) {
    const B = this.beams;
    const P = this.parts;
    // SPARROWS: they swoop in from behind, hold station, and peel off upward when their time's up.
    this.wing = damp(this.wing, run.wingT > 0.5 ? 1 : 0, run.wingT > 0.5 ? 4 : 2.5, dt);
    if (this.wing > 0.02) {
      const out = 1 - this.wing;
      const gone = run.wingT <= 0.5;
      for (const side of [-1, 1]) {
        this.k.makeRotationFromEuler(new THREE.Euler(gone ? out * 0.9 : 0, 0, side * (out * 1.6 + Math.sin(time * 2.2 + side) * 0.12)));
        this.k2.makeTranslation(side * (6.5 + out * 16), 1.6 + Math.sin(time * 3 + side) * 0.3 + (gone ? out * 26 : out * 5), 1 + (gone ? -out * 60 : out * 34));
        this.m.copy(craftM).multiply(this.k2).multiply(this.k);
        this.props.more('sparrow', this.m, 1, 1, 1, 0);
        for (const x of [-0.28, 0.28]) {
          this.p.set(x, 0, 1.3).applyMatrix4(this.m);
          this.q.set(x, 0, 4.4 + Math.sin(time * 60 + side) * 0.4).applyMatrix4(this.m);
          B.add(BEAM.bolt, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, 0.34, 0.5, 1.5, 0.8);
        }
      }
    }
    // HUSH: a wall of quiet going up the road, and the dome behind it.
    if (run.wave >= 0) {
      const u = run.wave / STREAK.waveReach;
      const a = 1 - u * u;
      for (let j = 0; j < 3; j++) {
        trackMatrix(run.track, run.s + run.wave - j * 5, 0, 7 - j * 1.5, this.m, this.f);
        this.k.makeScale(64, 14 - j * 3, 1);
        this.props.more('shock', this.m.multiply(this.k), 0.12, 0.42, 0.8, a * (0.8 - j * 0.24));
      }
      trackMatrix(run.track, run.s, run.x, 0, this.m, this.f);
      this.k.makeScale(12 + run.wave, 8 + run.wave * 0.42, 12 + run.wave);
      this.props.more('bubble', this.m.multiply(this.k), 0.16, 0.5, 1, a * 0.4);
      for (let i = 0; i < 3; i++) {
        const x = (Math.random() - 0.5) * 34;
        this.spot(run, run.s + run.wave, x, 0.4, this.p);
        this.spot(run, run.s + run.wave - 6, x + (Math.random() - 0.5) * 16, 9 * Math.random() + 2, this.q);
        B.add(BEAM.zap, this.p.x, this.p.y, this.p.z, this.q.x, this.q.y, this.q.z, 2.2, 0.4 * a, 1.1 * a, 1.8 * a, Math.floor(time * 30) + i);
      }
    }
    // DAYBREAK.
    const T = run.day;
    const over = STREAK.dayWait + STREAK.dayTime;
    if (T < 0) this.light.distance = 140;
    this.feel.dark = damp(this.feel.dark, T >= 0 && T < over - 0.7 ? 1 : 0, T >= 0 && T < over - 0.7 ? 3.4 : 2, dt);
    if (T < 0) return;
    const aim = clamp(T / STREAK.dayWait, 0, 1);
    const live = T >= STREAK.dayWait;
    const at = live ? run.dayAt : STREAK.dayNear;
    const f = run.track.frame(run.s + at, this.f);
    const px = f.px;
    const py = f.py;
    const pz = f.pz;
    const ux = f.ux;
    const uy = f.uy;
    const uz = f.uz;
    const rx = f.rx;
    const ry = f.ry;
    const rz = f.rz;
    const tx = f.tx;
    const ty = f.ty;
    const tz = f.tz;
    const up = (h: number, o: THREE.Vector3) => o.set(px + ux * h, py + uy * h, pz + uz * h);
    if (!live) {
      // Eight thin lines fall out of the sky and walk in to one point.
      const wide = 95 * Math.pow(1 - aim, 1.6) + 1.5;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + aim * 2.6;
        const cx = Math.cos(a) * wide;
        const cz = Math.sin(a) * wide;
        up(0.4, this.p);
        this.p.x += rx * cx + tx * cz;
        this.p.y += ry * cx + ty * cz;
        this.p.z += rz * cx + tz * cz;
        up(520, this.q);
        this.q.x += (rx * cx + tx * cz) * 0.4;
        this.q.y += (ry * cx + ty * cz) * 0.4;
        this.q.z += (rz * cx + tz * cz) * 0.4;
        B.add(BEAM.ray, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, 0.35 + aim * 0.9, 2 * aim, 1.3 * aim, 0.4 * aim);
      }
    } else {
      const t = T - STREAK.dayWait;
      const fat = Math.min(1, t * 7) * (1 - smooth((T - (over - 0.45)) / 0.45));
      up(-14, this.p);
      up(640, this.q);
      const w = 14 * fat * (1 + 0.03 * Math.sin(time * 47));
      B.add(BEAM.sun, this.p.x, this.p.y, this.p.z, this.q.x, this.q.y, this.q.z, w / 0.74, 0.95 * fat, 0.42 * fat, 0.09 * fat, 2);
      // A cage of light winding round it: eight strands, each in short lengths so they read as going round the back.
      for (let i = 0; i < 8; i++) {
        const way = i % 2 ? -1 : 1;
        for (let j = 0; j < 5; j++) {
          const end = (n: number, o: THREE.Vector3) => {
            const h = Math.pow(n / 5, 1.5) * 170;
            const a = way * (time * 3.4 + n * 0.62) + i * 0.785;
            const r = w * (1.34 + 0.5 * Math.exp(-h * 0.05));
            const cx = Math.cos(a) * r;
            const cz = Math.sin(a) * r;
            up(h, o);
            o.x += rx * cx + tx * cz;
            o.y += ry * cx + ty * cz;
            o.z += rz * cx + tz * cz;
            return cz;
          };
          const z = end(j, this.p) + end(j + 1, this.q);
          const e = (z > w * 0.5 ? 0.25 : 1) * fat * (1 - j * 0.15);
          B.add(BEAM.bolt, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, 0.5 + j * 0.1, 1.3 * e, 0.62 * e, 0.16 * e);
        }
      }
      // Lightning off it into whatever is standing beside the road.
      if (dt > 0 && Math.random() < 0.3 * this.dens) {
        const side = Math.random() < 0.5 ? -1 : 1;
        up(12 + Math.random() * 60, this.p);
        this.spot(run, run.s + at + (Math.random() - 0.5) * 90, side * (36 + Math.random() * 50), Math.random() * 24 - 6, this.q);
        this.zap(BEAM.zap, this.p, this.q, '#ffb84a', 4.5, 0.2);
        P.burst(this.q, this.v.set(0, 8, 0), 3.4, '#ffa040', this.dens * 0.5, false);
      }
      // Hoops of light dropping down it, and one lying on the ground.
      for (let i = 0; i < 4; i++) {
        const h = i ? 130 * (1 - ((time * 1.3 + i / 3) % 1)) : 0.9;
        const r = (i ? 19 + h * 0.05 : 40 + Math.sin(time * 9) * 2) * fat;
        trackMatrix(run.track, run.s + at, 0, h, this.m, this.f);
        this.k.makeRotationX(-Math.PI / 2);
        this.m.multiply(this.k);
        this.k.makeScale(r, r, 1);
        this.props.more('hoop', this.m.multiply(this.k), 1.5, 0.66, 0.14, fat * (i ? 0.7 : 1));
      }
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = w * (0.9 + Math.random() * 0.6);
        up(Math.random() * 14, this.p);
        P.add(FX.glow, this.p.x + (rx * Math.cos(a) + tx * Math.sin(a)) * r, this.p.y, this.p.z + (rz * Math.cos(a) + tz * Math.sin(a)) * r, tx * run.v * 0.4, 70 + Math.random() * 90, tz * run.v * 0.4, 0.8, 0.8, 0.1, 1.4, 0.7, 0.2, 0.4);
      }
      // It lights the whole valley, not just the road.
      this.light.distance = 520;
      this.lightT = 0;
      this.flash(up(26, this.v), '#ffb04a', 1500 * fat, 0.1);
      this.kick(dt * 1.4);
    }
  }

  private bolts(run: Run, dt: number, glow: THREE.Color) {
    const B = this.beams;
    for (const b of run.bolts) {
      if (!b.alive || (b.side === 1 && b.t < 0)) continue;
      const s = run.s + b.d;
      this.spot(run, s, b.x, b.y, this.p);
      if (b.side === 1) {
        this.c.set(b.color || '#ff5a4d');
        B.add(BEAM.orb, this.p.x, this.p.y, this.p.z, 0, 0, 0, 2.1, this.c.r, this.c.g, this.c.b, b.x);
        this.spot(run, s + 9, b.x - (b.vx * 9) / Math.max(40, b.vd), b.y - (b.vy * 9) / Math.max(40, b.vd), this.q);
        B.add(BEAM.bolt, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, 0.8, this.c.r * 0.7, this.c.g * 0.7, this.c.b * 0.7);
        continue;
      }
      if (b.missile) {
        this.spot(run, s - 3.2, b.x - (b.vx * 3.2) / b.vd, b.y - (b.vy * 3.2) / b.vd, this.q);
        B.add(BEAM.bolt, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, 0.42, 1.1, 0.6, 0.26);
        this.along(run, s, run.v * 0.9 + b.vd * 0.35, this.v);
        const n = dt > 0 ? 1 : 0;
        for (let i = 0; i < n; i++) {
          this.parts.add(FX.fire, this.q.x, this.q.y, this.q.z, this.v.x, this.v.y, this.v.z, 0.2, 0.24, 0.55, 0.34, 0.14, 0.05, 1);
          this.parts.add(FX.smoke, this.q.x, this.q.y, this.q.z, this.v.x * 0.9, this.v.y * 0.9, this.v.z * 0.9, 0.5, 0.3, 1.2, 0.2, 0.19, 0.22, 1);
        }
        continue;
      }
      const back = Math.min(b.side === 2 ? 14 : 10, b.d - 3);
      if (back <= 0.5) continue;
      this.spot(run, s - back, b.x - (b.vx * back) / b.vd, b.y - (b.vy * back) / b.vd, this.q);
      if (b.side === 2) this.c.set('#ffe9a0');
      else if (b.color) this.c.set(b.color);
      else if (run.overT > 0) this.c.set('#d070ff');
      else this.c.copy(glow);
      B.add(BEAM.bolt, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, b.side === 2 ? 0.6 : 0.36, this.c.r * 1.3, this.c.g * 1.3, this.c.b * 1.3);
    }
  }

  private villains(run: Run, dt: number, time: number) {
    for (let i = 0; i < run.foes.length; i++) {
      const f = run.foes[i];
      let h = this.seat[i] ?? null;
      if (h && (!f.alive || this.seatId[i] !== f.id + f.seed)) {
        this.release(this.seatId[i].match(/^[a-z]+/)![0] as AnyFoe, h);
        h = this.seat[i] = null;
      }
      if (!f.alive) continue;
      if (!h) {
        h = this.free.get(f.id)?.pop() ?? this.make(f.id);
        this.seat[i] = h;
        this.seatId[i] = f.id + f.seed;
        h.root.visible = true;
        h.root.matrixAutoUpdate = false;
        for (let j = 0; j < 20; j++) h.pose(0.05, time, '', 0, 0, 0, 0);
      }
      this.poseFoe(run, f, h, dt, time);
    }
  }

  private poseFoe(run: Run, f: Foe, h: HeroView, dt: number, time: number) {
    const spec = h.model.spec;
    const act = f.atk === 'shot' ? '' : f.atk;
    h.pose(dt, time + f.seed, act, act ? clamp(1 - f.atkT / 1.1, 0, 1) : 0, clamp(f.hitT * 6, 0, 1) * (f.boss ? 0.25 : 0.8), f.vx, f.state === 'dying' ? f.t : 0);
    let d = f.d;
    let x = f.x;
    let y = f.y;
    if (f.id === 'fathom') {
      // The whale: under him always, and over the road when she breaches.
      const W = this.whaleAt;
      let breach: number | null = null;
      for (const b of run.bodies) if (b.alive && b.kind === 'sweep') breach = b.s - run.s;
      W.on = damp(W.on, breach !== null ? 1 : 0, 3.4, dt);
      const wx = Math.sin(time * 0.5) * 10 + f.x * 0.6;
      const wy = 3 + Math.sin(time * 0.9) * 5;
      W.x = THREE.MathUtils.lerp(wx, 0, W.on);
      W.y = THREE.MathUtils.lerp(wy, 11, W.on);
      W.d = breach !== null ? damp(W.d, breach, 12, dt) : damp(W.d, f.d + 10, 2.4, dt);
      W.roll = damp(W.roll, f.vx * -0.01, 3, dt);
      d = W.d;
      x = W.x;
      y = W.y + 15.5;
      if (this.whale) {
        this.whale.visible = true;
        trackMatrix(run.track, run.s + W.d, W.x, W.y + (f.state === 'dying' ? -f.t * f.t * 14 : 0), this.m, this.f);
        this.k.makeRotationFromEuler(new THREE.Euler(-0.12 + Math.cos(time * 0.9) * 0.1 + W.on * 0.2, 0, W.roll + (f.state === 'dying' ? f.t * 0.6 : 0)));
        this.whale.matrix.copy(this.m).multiply(this.k);
        this.whale.matrixWorldNeedsUpdate = true;
      }
    } else if (f.id === 'highrise') {
      // He's standing in the street, far below; the road is at his ribs.
      y = f.y - 30 + (f.state === 'dying' ? -f.t * f.t * 9 : 0) - (f.state === 'enter' ? (1 - smooth(f.t / 2.4)) * 90 : 0);
      x = f.x * 1.1;
    }
    let lean = 0;
    const big = f.id !== 'highrise' && f.id !== 'fathom';
    if (f.state === 'enter' && big) {
      // The entrance: from behind you, right over your head, and away up the road to turn and face you. Only the picture
      // does this; nobody can hit or be hit until they're in place.
      const T = f.boss ? 1.9 : 1.3;
      const u = clamp(f.t / T, 0, 1);
      const go = Math.pow(u, 1.55);
      const side = f.x >= 0 ? 1 : -1;
      d = THREE.MathUtils.lerp(-16, f.d, go);
      x = THREE.MathUtils.lerp(run.x + side * (f.id === 'sidekick' ? 5 + f.slot * 3 : 3.5), f.x, go * go);
      y = THREE.MathUtils.lerp(spec.tall * 0.55 + 9, y, Math.min(1, go * 1.15));
      lean = (1 - go) * 1.15;
      if (u < 1) {
        this.c.set(f.def.color);
        const e = (1 - u) * (f.id === 'sidekick' ? 0.8 : 1.6);
        for (const w of [-1, 1]) {
          this.spot(run, run.s + d, x + w * spec.tall * 0.22, y, this.p);
          this.spot(run, run.s + d - 34 * (1 - u) - 4, x + w * spec.tall * 0.3, y + 2, this.q);
          this.beams.add(BEAM.bolt, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, spec.tall * 0.06, this.c.r * e, this.c.g * e, this.c.b * e);
        }
        if (f.id !== 'sidekick' && f.t - dt <= 0.12 && f.t > 0.12) this.kick(f.boss ? 0.7 : 0.4);
      } else if (f.t - dt < T && f.id !== 'sidekick') {
        // Stops dead and the air doesn't.
        this.spot(run, run.s + d, x, y, this.p);
        this.along(run, run.s + d, run.v, this.v);
        this.c.set(f.def.color);
        for (let i = 0; i < 2; i++) this.parts.add(FX.ring, this.p.x, this.p.y, this.p.z, this.v.x, this.v.y, this.v.z, 0.55, spec.tall * 0.3, spec.tall * (2.2 + i * 1.6), this.c.r * 1.3, this.c.g * 1.3, this.c.b * 1.3, 0, i * 0.1);
        this.parts.add(FX.star, this.p.x, this.p.y, this.p.z, this.v.x, this.v.y, this.v.z, 0.3, spec.tall * 1.5, spec.tall * 0.6, this.c.r * 1.5, this.c.g * 1.5, this.c.b * 1.5, 0);
        this.hoop(run.s + d, x, f.boss ? 80 : 40, 0.7, f.def.color, 0.9);
        this.kick(f.boss ? 0.6 : 0.3);
      }
    }
    const s = run.s + d;
    if (f.id !== 'sidekick' && f.state === 'enter' && f.t > 0.25 && this.meetK < 0.7) {
      this.spot(run, s, x, y, this.meet);
      this.meetK = 0.7;
    }
    if (big && f.id !== 'sidekick' && f.state !== 'dying' && f.state !== 'leave' && dt > 0) {
      // Their colour on the road under them, so you know where they are before you've read who.
      trackMatrix(run.track, s, x, 0.35, this.m, this.f);
      this.k.makeRotationX(-Math.PI / 2);
      this.m.multiply(this.k);
      this.k.makeScale(spec.tall * 0.75, spec.tall * 0.75, 1);
      this.c.set(f.def.color);
      this.props.more('hoop', this.m.multiply(this.k), this.c.r, this.c.g, this.c.b, 0.7);
    }
    trackMatrix(run.track, s, x, y, this.m, this.f);
    const tumble = f.state === 'dying' && !f.boss ? f.t * 9 : 0;
    const up = spec.stance === 'inverted' && f.state !== 'dying' ? Math.PI : 0;
    this.k.makeRotationFromEuler(new THREE.Euler(tumble + (f.state === 'leave' ? -0.9 : -lean), f.id === 'highrise' ? clamp(-x * 0.012, -0.6, 0.6) : clamp((run.x - f.x) * 0.012, -0.35, 0.35), up - clamp(f.vx * 0.014, -0.55, 0.55) + tumble * 0.4, 'YXZ'));
    this.m.multiply(this.k);
    // A touch larger the further off they are, so a figure up the road is still a figure.
    const sc = h.model.scale * (big ? 1 + clamp((d - 45) / 110, 0, 0.45) : 1) * (f.state === 'dying' && !f.boss ? Math.max(0.05, 1 - f.t * 0.4) : 1);
    this.k.makeScale(sc, sc, sc);
    h.root.matrix.copy(this.m).multiply(this.k);
    h.root.matrixWorldNeedsUpdate = true;
    const flash = (h.mat.userData.u as Record<string, { value: number }>).uFlash;
    // Sidekicks share one material: lighting one up would light up all of them.
    flash.value = f.hitT > 0 && f.id !== 'sidekick' ? Math.min(0.5, f.hitT * 5) * (f.boss ? 0.35 : 1) : 0;

    // What their powers do to the air round them.
    if (Math.random() > 0.75 * this.dens + 0.2) return;
    this.along(run, s, run.v * 0.97, this.v);
    const c = this.c.set(f.def.color);
    const r = spec.tall * 0.4;
    const R = () => Math.random() * 2 - 1;
    this.spot(run, s, x + R() * r, y + R() * r, this.p);
    if (f.state === 'dying') {
      if (f.boss) this.parts.burst(this.p, this.v, 6 + Math.random() * 5, f.def.color, this.dens * 0.5, false);
      else this.parts.add(FX.fire, this.p.x, this.p.y, this.p.z, this.v.x * 0.8, this.v.y * 0.8, this.v.z * 0.8, 0.6, 1.2, 3.6, 1.3, 0.5, 0.2, 1);
      return;
    }
    if (f.id === 'volta' || (f.id === 'fathom' && Math.random() < 0.4)) {
      this.spot(run, s + R() * 4, x + R() * r * 1.4, y + R() * r * 1.3, this.q);
      if (Math.random() < 0.5) this.zap(BEAM.zap, this.p, this.q, f.def.color, 1.1, 0.12);
    }
    if (f.id === 'stutterstep') this.parts.add(FX.spark, this.p.x, this.p.y, this.p.z, this.v.x * 1.25, this.v.y * 1.25, this.v.z * 1.25, 0.35, 0.3, 0.05, 1.0, 1.6, 0.4, 0);
    else if (f.id === 'highrise') {
      if (Math.random() < 0.3) this.parts.add(FX.smoke, this.p.x, this.p.y - 20, this.p.z, this.v.x * 0.9, 6, this.v.z * 0.9, 1.6, 6, 20, 0.3, 0.16, 0.24, 0.5);
    } else this.parts.add(Math.random() < 0.3 ? FX.glow : FX.spark, this.p.x, this.p.y, this.p.z, this.v.x + R() * 7, this.v.y + R() * 7 + 3, this.v.z + R() * 7, 0.5, 0.24, 0.05, c.r * 1.3, c.g * 1.3, c.b * 1.3, 0.4);
  }

  private clonesNow(run: Run, dt: number, time: number) {
    let n = 0;
    for (const b of run.bodies) {
      if (!b.alive || b.kind !== 'clone' || n >= this.clones.length) continue;
      const h = this.clones[n++];
      h.root.visible = b.t > 0.1;
      h.root.matrixAutoUpdate = false;
      h.pose(dt, time * 1.3 + b.seed * 9, '', 0, 0, 0, 0);
      const flick = b.t < b.arm ? 0.85 + 0.15 * Math.sin(time * 60 + b.seed * 30) : 1;
      trackMatrix(run.track, b.s, b.x, b.y + h.model.spec.tall * 0.2, this.m, this.f);
      const sc = h.model.scale * 0.85 * flick;
      this.k.makeScale(sc, sc, sc * (b.t > b.arm ? 1.5 : 1));
      h.root.matrix.copy(this.m).multiply(this.k);
      h.root.matrixWorldNeedsUpdate = true;
      if (b.t > b.arm) {
        this.spot(run, b.s + 26, b.x, b.y + 1, this.p);
        this.spot(run, b.s, b.x, b.y + 1, this.q);
        this.beams.add(BEAM.bolt, this.p.x, this.p.y, this.p.z, this.q.x, this.q.y, this.q.z, 1.8, 1.0, 1.6, 0.3);
      }
    }
    for (; n < this.clones.length; n++) this.clones[n].root.visible = false;
  }

  /** Beams from the sky, meteors falling, and the pull of a well. */
  private zonesNow(run: Run) {
    const boss = run.boss;
    for (const z of run.zones) {
      if (!z.alive || z.kind !== 'lane' || z.dmg <= 0 || Number.isNaN(z.x0) || !boss) continue;
      const x = (z.x0 + z.x1) / 2;
      this.c.set(z.color);
      this.spot(run, run.s + boss.d, boss.x, boss.y + 4, this.p);
      const live = z.t >= z.warn;
      const w = live ? 3.4 * (1 - (z.t - z.warn) / z.live) + 0.8 : 0.16;
      this.spot(run, run.s + 60, x, 0.6, this.q);
      this.beams.add(live ? BEAM.ray : BEAM.bolt, this.p.x, this.p.y, this.p.z, this.q.x, this.q.y, this.q.z, w, this.c.r, this.c.g, this.c.b);
      if (live) {
        this.spot(run, run.s - 12, x, 0.8, this.p);
        this.beams.add(BEAM.ray, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, w, this.c.r, this.c.g, this.c.b);
        this.spot(run, run.s + 8 + Math.random() * 50, x, 0.5, this.p);
        this.along(run, run.s, run.v * 0.7, this.v);
        for (let i = 0; i < 3; i++) this.parts.add(FX.spark, this.p.x, this.p.y, this.p.z, this.v.x + (Math.random() - 0.5) * 40, this.v.y + Math.random() * 30, this.v.z + (Math.random() - 0.5) * 40, 0.4, 0.25, 0.05, 1.8, 1.4, 0.6, 1);
      }
    }
    for (const b of run.bodies) {
      if (!b.alive || b.kind !== 'meteor') continue;
      this.spot(run, b.s, b.x, b.y, this.p);
      this.spot(run, b.s + 26, b.x + 14, b.y + 34, this.q);
      this.beams.add(BEAM.ray, this.q.x, this.q.y, this.q.z, this.p.x, this.p.y, this.p.z, 2.6, 1.6, 0.6, 0.15);
      this.beams.add(BEAM.orb, this.p.x, this.p.y, this.p.z, 0, 0, 0, 5.5, 1.6, 0.6, 0.15);
      this.parts.add(FX.fire, this.p.x, this.p.y, this.p.z, 4, 14, 0, 0.6, 1.6, 4.6, 1.4, 0.5, 0.15, 1);
    }
  }

  /** Shows everybody once, tiny and far away, so their shaders are built before they're needed. */
  prime(on: boolean) {
    for (const l of this.free.values()) for (const h of l) h.root.visible = on;
    for (const h of this.clones) h.root.visible = on;
    if (this.rivals) this.rivals.mesh.visible = on;
    this.scenes?.prime(on);
    if (this.whale) this.whale.visible = on;
  }

  clear() {
    this.parts.clear();
    for (const z of this.zaps) z.t = 9;
    for (const h of this.hoops) h.t = 9;
    for (let i = 0; i < this.seat.length; i++) {
      const h = this.seat[i];
      if (h) this.release(this.seatId[i].match(/^[a-z]+/)![0] as AnyFoe, h);
      this.seat[i] = null;
    }
    for (const h of this.clones) h.root.visible = false;
    if (this.whale) this.whale.visible = false;
    this.light.intensity = 0;
    this.feel.dark = this.wing = 0;
    this.rivals?.reset();
    this.whaleAt.on = 0;
    this.shared.uBolt.value = 0;
  }

  dispose() {
    this.clear();
    for (const l of this.free.values()) for (const h of l) h.dispose();
    for (const h of this.clones) h.dispose();
    for (const m of this.models.values()) m.dispose();
    this.whale?.geometry.dispose();
    this.parts.dispose();
    this.beams.dispose();
    this.motes.dispose();
    this.props.dispose();
    this.rivals?.dispose();
    this.light.dispose();
    this.mats.dispose();
    this.group.removeFromParent();
  }
}
