// The picture: turns the match into planes, pilots, smoke and scenery, and flies the camera. It only ever reads the
// match; nothing here changes what happens.

import * as THREE from 'three';
import { Air, lightFor, type LIGHTS } from './air.ts';
import { Bail, Bean } from './bean.ts';
import type { Core, News, Plane } from './core.ts';
import { facing, type Look } from './flight.ts';
import { Fx, GLOW, PAPER, Trail, type Rope } from './fx.ts';
import { Land } from './land.ts';
import { CARRIER, type Island } from './map.ts';
import { dropSkins, PlaneModel } from './planes.ts';
import { Post } from './post.ts';
import { Kit, Props, sign } from './props.ts';
import { COLOURS, HOOK, HP, PLANES, ranking, stormRadius, type Pilot } from './rules.ts';
import { Clouds, makeDome, makeReflection, makeStorm, Sea } from './sky.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const v1 = V(), v2 = V(), v3 = V(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), Y = V(0, 1, 0);
const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);
const ease = (k: number) => {
  const x = Math.min(1, Math.max(0, k));
  return x * x * (3 - 2 * x);
};
export const colourOf = (p: Pilot | undefined) => COLOURS[p?.hue ?? 0] ?? COLOURS[0];

/** The same, bright enough to read as words on the dark panels. */
export const inkOf = (p: Pilot | undefined) => ({ '#3a3f55': '#a3abc9', '#8a5a34': '#d9a273', '#e8352b': '#ff6a5e', '#1f8fff': '#5cb0ff', '#a45cff': '#c08dff' } as Record<string, string>)[colourOf(p)] ?? colourOf(p);

/** One pilot as drawn: the plane, the bean, the trails, and the bean again when it's been thrown out. */
class Actor {
  model: PlaneModel;
  readonly bean: Bean;
  readonly spare: Bean;
  readonly trails = [new Trail(), new Trail()];
  readonly tint: THREE.Color;
  bail: Bail | null = null;
  readonly p = V();
  readonly q = new THREE.Quaternion();
  private v = V();
  readonly g = V();
  smoke = 0;
  fright = 0;
  hop = 0;
  born: number;
  power = 0;

  constructor(private air: Air, readonly id: number, public plane: number, readonly colour: string, readonly mine: boolean, now: number) {
    this.tint = new THREE.Color(colour);
    this.model = new PlaneModel(air, plane, colour, mine);
    this.bean = new Bean(air, colour, id * 31 + 7);
    this.spare = new Bean(air, colour, id * 31 + 7);
    this.model.seat.add(this.bean.group);
    this.born = now;
  }

  swap(plane: number) {
    const old = this.model;
    this.model = new PlaneModel(this.air, plane, this.colour, this.mine);
    this.plane = plane;
    this.model.group.position.copy(old.group.position);
    this.model.group.quaternion.copy(old.group.quaternion);
    old.group.parent?.add(this.model.group);
    old.group.removeFromParent();
    old.dispose();
  }

  /** How hard the pilot is being pushed about, in the plane's own frame. */
  feel(v: THREE.Vector3, dt: number) {
    if (dt > 0) {
      v1.copy(v).sub(this.v).divideScalar(Math.max(dt, 0.008)).clampLength(0, 260).multiplyScalar(-0.075).applyQuaternion(q1.copy(this.q).invert());
      this.g.lerp(v1, 1 - Math.exp(-10 * dt));
    }
    this.v.copy(v);
  }

  dispose() {
    this.model.group.removeFromParent();
    this.model.dispose();
    this.bean.dispose();
    this.spare.dispose();
    this.bail?.group.removeFromParent();
    this.bail?.dispose();
  }
}

export interface CamInput {
  look: Look;
  zoom: boolean;
  back: boolean;
  cockpit: boolean;
}

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(64, 1, 0.3, 12000);
  readonly fx: Fx;
  readonly actors = new Map<number, Actor>();
  private renderer: THREE.WebGLRenderer;
  private air = new Air();
  private post: Post;
  private sun = new THREE.DirectionalLight('#ffffff', 1);
  private fill = new THREE.HemisphereLight('#ffffff', '#ffffff', 1);
  private sea: Sea;
  private storm: THREE.Mesh;
  private isle: Island | null = null;
  private land: Land | null = null;
  private props: Props | null = null;
  private clouds: Clouds | null = null;
  private lit: keyof typeof LIGHTS | '' = '';
  private mirror: THREE.WebGLRenderTarget | null = null;
  private podium: THREE.Group;
  private junk: { dispose(): void }[] = [];
  private w = 1;
  private h = 1;
  private t = 0;
  private shake = 0;
  private boost = 0;
  private zoom = 0;
  private hurt = 0;
  private flash = 0;
  private grey = 0;
  private bolt = 4;
  private puffAt = 0;
  private smokeAt = 0;
  private party = 0;
  /** Who we're watching when we're out of planes. */
  watch = 0;
  private watchQ = new THREE.Quaternion();
  private camP = V();
  private camQ = new THREE.Quaternion();
  private misses: { id: number; t: number }[] = [];
  /** Where the lobby's camera is easing to. */
  private deckP = V();
  private deckT = V();
  private settled = false;
  /** How far back the camera has room to sit, 0..1. */
  private room = 1;
  /** Room taken by the menu on the left, as a fraction of the width. */
  aside = 0;

  constructor(readonly canvas: HTMLCanvasElement, public core: Core) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const s = this.sun.shadow;
    this.sun.castShadow = true;
    s.mapSize.set(2048, 2048);
    s.camera.near = 10;
    s.camera.far = 900;
    s.bias = -0.0006;
    s.normalBias = 0.35;
    this.sea = new Sea(this.air);
    this.storm = makeStorm(this.air);
    this.fx = new Fx(this.air);
    this.podium = this.makePodium();
    this.scene.add(makeDome(this.air), this.sea.mesh, this.storm, this.fx.group, this.podium, this.sun, this.sun.target, this.fill);
    this.post = new Post(this.renderer, this.scene, this.camera);
  }

  size(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.camera.aspect = w / Math.max(1, h);
    this.post.size(w, h);
  }

  /** The island on show isn't the match's any more: the next frame will take a moment. */
  get stale(): boolean {
    return this.isle !== this.core.isle;
  }

  /** A new island (or the first): everything on it is built again. Takes a moment. */
  build() {
    const isle = this.core.isle;
    if (this.isle === isle) return;
    this.isle = isle;
    for (const x of [this.land, this.props]) if (x) {
      x.group.removeFromParent();
      x.dispose();
    }
    this.clouds?.mesh.removeFromParent();
    this.clouds?.dispose();
    this.air.paint(isle.style);
    this.sea.chart(isle);
    this.land = new Land(this.air, isle);
    this.props = new Props(this.air, isle);
    this.clouds = new Clouds(this.air, isle.seed);
    this.scene.add(this.land.group, this.props.group, this.clouds.mesh);
    this.lit = '';
    this.settled = false;
    const c = isle.props[0];
    this.podium.position.copy(this.onDeck(0, 34, v1));
    this.podium.rotation.y = c.yaw;
  }

  private light(k: keyof typeof LIGHTS) {
    if (this.lit === k) return;
    this.lit = k;
    const l = lightFor(this.core.isle.style, k);
    this.air.set(l);
    this.sun.color.set(l.sunCol);
    this.sun.intensity = l.power;
    this.fill.color.set(l.sky);
    this.fill.groundColor.set(l.bounce);
    this.fill.intensity = l.fill;
    this.land?.shine();
    this.post.light(l, this.air.u.uSun.value);
    this.mirror?.dispose();
    this.mirror = makeReflection(this.renderer, this.air);
    this.scene.environment = this.mirror.texture;
  }

  /** A spot on the carrier's deck: metres right of the middle, and metres back from the bow. */
  private onDeck(x: number, back: number, out: THREE.Vector3): THREE.Vector3 {
    const c = this.core.isle.props[0];
    return out.set(x, CARRIER.deck, -CARRIER.length / 2 + back).applyAxisAngle(Y, c.yaw).add(c.p);
  }

  private makePodium(): THREE.Group {
    const g = new THREE.Group(), k = new Kit(), m = this.air.airy(new THREE.MeshLambertMaterial({ vertexColors: true }), undefined, 'podium');
    k.box(4.2, 2.6, 4, 0, 1.3, 0, '#e8b32a', '#ffd75a').box(4.2, 1.8, 4, 4.3, 0.9, 0, '#aeb8c0', '#dfe7ec').box(4.2, 1.2, 4, -4.3, 0.6, 0, '#a8683a', '#d9955c');
    const body = new THREE.Mesh(k.done(), m);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    this.junk.push(body.geometry, m);
    for (const [n, x, h, bg] of [['1', 0, 2.6, '#e8b32a'], ['2', 4.3, 1.8, '#c3ccd3'], ['3', -4.3, 1.2, '#c9824c']] as const) {
      const t = sign([n], bg, '#1c1d24', 128, 128), pm = this.air.airy(new THREE.MeshLambertMaterial({ map: t }), undefined, 'board'), pg = new THREE.PlaneGeometry(h * 0.72, h * 0.72);
      const o = new THREE.Mesh(pg, pm);
      o.position.set(x, h / 2, -2.02);
      o.rotation.y = Math.PI;
      g.add(o);
      this.junk.push(t, pm, pg);
    }
    g.visible = false;
    return g;
  }

  // --- What happened --------------------------------------------------------------------------------------------

  private near(p: THREE.Vector3): number {
    return Math.max(0, 1 - this.camera.position.distanceTo(p) / 260);
  }

  heard(n: News, look: Look) {
    const core = this.core, fx = this.fx, me = core.link.id;
    const plane = 'id' in n ? core.planes.get(n.id) : undefined, a = 'id' in n ? this.actors.get(n.id) : undefined;
    switch (n.k) {
      case 'match':
        this.watch = 0;
        for (const x of this.actors.values()) {
          if (x.bail) this.land_(x);
          for (const t of x.trails) t.knots.length = 0;
        }
        fx.clear();
        if (core.match.phase === 'live') {
          const mine = core.me;
          if (mine) look.set(v1.set(0, 0, -1).applyQuaternion(mine.body.q));
        }
        this.settled = false;
        break;
      case 'shot':
        if (plane && a) {
          v1.set(plane.gunSide * 2.3, -0.1, -3).applyQuaternion(a.q).add(a.p);
          fx.muzzle(v1, plane.body.v);
          if (n.id === me) this.shake = Math.max(this.shake, 0.1);
        }
        break;
      case 'hit':
        if (plane && a) {
          fx.hit(v1.set((Math.random() - 0.5) * 3, 0.4, (Math.random() - 0.5) * 4).applyQuaternion(a.q).add(a.p), plane.body.v);
          a.fright = 1;
          if (n.id === me) {
            this.shake = Math.max(this.shake, 0.4);
            this.hurt = Math.min(1, this.hurt + 0.35);
          }
        }
        break;
      case 'ping':
        fx.ping(n.p, plane?.body.v ?? v1.set(0, 0, 0));
        break;
      case 'dust':
        if (this.camera.position.distanceToSquared(n.p) < 500 * 500) fx.dust(n.p, n.water);
        break;
      case 'down':
        if (a) this.explode(a, n.p, n.v, n.how === 'splash');
        break;
      case 'pop': {
        const k = n.target.kind;
        fx.pop(n.p, k, '#ffffff');
        break;
      }
      case 'gate':
        if (n.id === me && n.ring) {
          const g = core.isle.gates[(n.n - 1) % core.isle.gates.length];
          fx.gate(g.p, q1.setFromUnitVectors(v1.set(0, 0, 1), g.dir), g.r, COLOURS[core.myPilot?.hue ?? 0]);
        }
        break;
      case 'finish':
        if (a) fx.confetti(a.p, 60, 10);
        break;
      case 'missed':
      case 'spawn':
        if (a) {
          for (const t of a.trails) t.knots.length = 0;
          if (plane) a.p.copy(plane.body.p);
        }
        if (n.id === me && plane) {
          look.set(v1.set(0, 0, -1).applyQuaternion(plane.body.q));
          this.flash = 0.5;
          this.boost = 0;
        }
        break;
      case 'hook':
        if (!n.to) this.misses.push({ id: n.id, t: 0 });
        else if (n.to === me) this.shake = Math.max(this.shake, 0.5);
        break;
      case 'rocket':
        if (a) fx.bits.add(v1.set(0, -1, 3).applyQuaternion(a.q).add(a.p), plane?.body.v ?? null, { life: 0.3, from: 5, to: 1, col: '#ffb45a', kind: GLOW });
        if (n.id === me) this.shake = Math.max(this.shake, 0.45);
        break;
      case 'blast':
        fx.burst(n.p);
        this.shake = Math.max(this.shake, this.near(n.p) * 0.9);
        break;
      case 'flare':
        if (a && plane) {
          fx.flares(a.p, a.q, plane.body.v);
          a.fright = 0.6;
        }
        break;
      case 'dodge':
        if (a) a.fright = 0.8;
        break;
      case 'scrape':
        if (n.water) fx.splash(n.p, 0.5);
        else {
          fx.spark(n.p, v1.copy(plane?.body.v ?? V()).multiplyScalar(0.6), 14, 26);
          fx.dust(n.p, false);
        }
        if (a) a.fright = 1;
        if (n.id === me) {
          this.shake = Math.max(this.shake, 0.7);
          this.hurt = Math.min(1, this.hurt + 0.3);
        }
        break;
    }
  }

  private explode(a: Actor, p: THREE.Vector3, v: THREE.Vector3, water: boolean) {
    this.fx.boom(p, v, a.colour, water);
    this.fx.wreck(a.model, p, v);
    this.shake = Math.max(this.shake, this.near(p) * 1.1);
    if (a.id === this.core.link.id) this.flash = 0.7;
    if (a.bail) this.land_(a);
    a.bail = new Bail(this.air, a.spare, a.colour, p, v);
    if (water) a.bail.v.y += 14;
    this.scene.add(a.bail.group);
  }

  /** The thrown pilot is done falling (or is needed back in a plane). */
  private land_(a: Actor) {
    a.bail?.group.removeFromParent();
    a.bail?.dispose();
    a.bail = null;
  }

  // --- Every frame ----------------------------------------------------------------------------------------------

  frame(dt: number, input: CamInput) {
    const core = this.core, m = core.match, now = core.now + core.ahead;
    this.t += dt;
    this.build();
    const flying = m.phase === 'live' || m.phase === 'board', ev = core.event;
    this.light(flying ? ev : 'deck');
    this.air.u.uTime.value = this.t;

    // The storm.
    const storm = flying && ev === 'fight' ? stormRadius(Math.max(0, core.eventTime)) : 0;
    this.storm.visible = storm > 0;
    this.air.u.uStorm.value = storm;
    this.bolt -= dt;
    if (this.bolt < 0) this.bolt = 3 + Math.random() * 7;
    this.air.u.uBolt.value = storm && this.bolt < 0.35 ? Math.max(0, Math.sin(this.bolt * 38)) * this.bolt * 2 : 0;

    this.cast(now);
    const ropes: Rope[] = [];
    this.podium.visible = m.phase === 'podium';
    if (flying) this.fly(dt, now, ropes);
    else if (m.phase === 'lobby') this.lobby(dt);
    else this.finale(dt);

    this.aim(dt, input);
    const eye = this.camera.position, f = v1.set(0, 0, -1).applyQuaternion(this.camera.quaternion), wide = flying ? 150 : 46;
    // The sun's shadow map follows the camera in whole texels, so shadows don't crawl.
    const s = this.sun.shadow.camera;
    if (s.right !== wide) {
      s.left = s.bottom = -wide;
      s.right = s.top = wide;
      s.updateProjectionMatrix();
    }
    const focus = v2.copy(eye).addScaledVector(f, wide * 0.7), step = (wide * 2) / 2048 * 4, sunQ = q1.setFromUnitVectors(v3.set(0, 0, 1), this.air.u.uSun.value);
    focus.applyQuaternion(q2.copy(sunQ).invert());
    focus.set(Math.round(focus.x / step) * step, Math.round(focus.y / step) * step, focus.z).applyQuaternion(sunQ);
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.air.u.uSun.value, 450);

    this.props?.update(core.clock + core.ahead, flying && ev === 'course' ? (core.me && !core.me.dead ? core.me.gate : 0) : -1, flying && ev === 'course');
    this.props?.targets(core.targets, core.popped, flying && core.targets.length ? core.eventTime + core.ahead : -99);
    if ((this.puffAt -= dt) < 0 && this.props) {
      this.puffAt = 0.12;
      for (const p of this.props.puffs) if (p.y > -50 && p.distanceToSquared(eye) < 700 * 700) this.fx.smoke(p, v3.set(0, 14, 0), '#e8e4de', 3.4, 0.7, 0, 3);
    }
    const trails: Trail[] = [];
    for (const a of this.actors.values()) trails.push(...a.trails);
    // The volcano smokes, all the time.
    if (core.isle.style.land.middle === 'volcano' && (this.smokeAt -= dt) < 0) {
      this.smokeAt = 0.3;
      this.fx.smoke(v1.set((Math.random() - 0.5) * 50, 58, (Math.random() - 0.5) * 50), v2.set(26, 74, 10), '#4a3a40', 17, 0.5, 0.35, 9);
    }
    this.fx.rockets(core.rockets, core.ahead, dt);
    this.fx.update(dt, core.isle, core.bullets, (id) => this.actors.get(id)?.tint ?? WHITE, trails, ropes);
    this.clouds?.update(eye, dt);
    this.sea.follow(eye);

    const u = this.post.u;
    this.hurt = Math.max(0, this.hurt - dt * 1.5);
    this.flash = Math.max(0, this.flash - dt * 2.4);
    const me = core.me, low = me && !me.dead && flying ? Math.max(0, 1 - me.hp / (HP.max * 0.42)) * (0.45 + 0.2 * Math.sin(this.t * 7)) : 0;
    const inStorm = me && !me.dead && storm ? Math.min(0.6, Math.max(0, (Math.hypot(me.body.p.x, me.body.p.z) - storm) / 60)) : 0;
    u.uHurt.value = Math.min(0.75, Math.max(this.hurt * 0.6, low, inStorm));
    u.uFlash.value = this.flash;
    u.uRush.value = this.boost;
    u.uZoom.value = this.zoom;
    this.grey += ((flying && me?.dead ? 0.45 : 0) - this.grey) * Math.min(1, dt * 4);
    u.uGrey.value = this.grey;
    if (this.post.pace(dt)) this.post.size(this.w, this.h);
    this.post.render(this.t);
  }

  /** The right planes for the pilots in the match. */
  private cast(now: number) {
    const ps = this.core.match.pilots;
    for (const p of ps) {
      let a = this.actors.get(p.id);
      if (a && a.colour !== colourOf(p)) {
        a.dispose();
        this.actors.delete(p.id);
        a = undefined;
      }
      if (!a) {
        a = new Actor(this.air, p.id, p.plane, colourOf(p), p.id === this.core.link.id, now);
        this.actors.set(p.id, a);
        this.scene.add(a.model.group);
      } else if (a.plane !== p.plane && PLANES[p.plane]) {
        a.swap(p.plane);
        a.model.seat.add(a.bean.group);
        a.hop = 1;
      }
    }
    for (const [id, a] of this.actors) if (!ps.some((p) => p.id === id)) {
      a.dispose();
      this.actors.delete(id);
    }
  }

  private fly(dt: number, now: number, ropes: Rope[]) {
    const core = this.core, t = core.eventTime, eye = this.camera.position, isle = core.isle;
    for (const p of core.planes.values()) {
      const a = this.actors.get(p.id);
      if (!a) continue;
      const b = p.body, pilot = core.pilot(p.id);
      // Draw it where it is right now, not where it was at the last step.
      a.p.copy(b.p).addScaledVector(b.v, core.ahead);
      v1.copy(b.w).addScaledVector(v2.set(0, 0, -1).applyQuaternion(b.q), b.rollRate);
      const w = v1.length();
      a.q.copy(b.q);
      if (w > 1e-4) a.q.premultiply(q1.setFromAxisAngle(v1.divideScalar(w), w * core.ahead));
      const g = a.model.group;
      g.visible = !p.dead;
      g.position.copy(a.p);
      g.quaternion.copy(a.q);
      if (a.bean.group.parent !== a.model.seat) {
        a.model.seat.add(a.bean.group);
        a.bean.group.position.set(0, 0, 0);
        a.bean.group.rotation.set(0, 0, 0);
      }
      const far = a.p.distanceTo(eye), onDeck = core.event === 'course' && t < 0.4;
      const power = onDeck ? Math.min(1, Math.max(0, (t + core.intro - 1.5) / 2)) : b.boosting ? 2 : b.braking ? 0.55 : 1;
      a.power += (power - a.power) * Math.min(1, dt * 5);
      a.model.update(this.t, dt, a.power, onDeck, now < p.safeTill && t > 1, far > 160);
      a.bean.group.visible = far < 420;
      if (a.bail) {
        const s = a.bail.update(this.t, dt, isle);
        if (s === 'splash') this.fx.splash(a.bail.group.position, 1);
        else if (s === 'thud') this.fx.dust(a.bail.group.position, false);
        // Back in the air (or long gone): the old one has served its purpose.
        if (!p.dead && far > 60 && a.bail.group.position.distanceTo(eye) > 160) this.land_(a);
      }
      a.feel(b.v, dt);
      if (p.dead) {
        for (const x of a.trails) x.update(a.p, dt, a.tint, 0, 0, false);
        continue;
      }

      a.fright = Math.max(0, a.fright - dt * 0.9);
      const speed = b.v.length(), dive = Math.max(0, -b.v.y / 90);
      if (far < 130) {
        // Whoever's nearest gets stared at.
        let look: THREE.Vector3 | null = null, best = 130;
        for (const o of core.planes.values()) if (o !== p && !o.dead) {
          const d = o.body.p.distanceTo(b.p);
          if (d < best) {
            best = d;
            look = v2.copy(o.body.p).sub(b.p).applyQuaternion(q1.copy(a.q).invert()).normalize();
          }
        }
        const fear = Math.min(1, Math.max(a.fright, dive * 0.7, b.boosting ? 0.5 : 0, b.load > 0.93 ? 0.45 : 0, p.hookedBy ? 1 : 0, p.hp < 35 ? 0.7 : 0, b.skim * 0.6));
        a.bean.sit(this.t, dt, { g: a.g, look, fear, wind: onDeck ? 0.25 + a.power * 0.4 : Math.min(1, speed / 95) });
      }

      // Off the wingtips: vapour when it's pulling, colour when it's boosting.
      const tip = a.model.tip;
      for (let i = 0; i < 2; i++) a.trails[i].update(v1.set(i ? tip.x : -tip.x, tip.y, tip.z + 0.6).applyQuaternion(a.q).add(a.p), dt, a.tint, b.boosting ? 1 : 0, speed > 45 ? b.load : 0, t > 0.2);
      if (b.boosting && far < 300) {
        v1.set(0, -0.1, 3.4).applyQuaternion(a.q).add(a.p);
        this.fx.smoke(v1, b.v, '#fff1d6', 1.1, 0.35, 0.9, 0.35);
      }
      // Hurt planes smoke, badly hurt ones burn.
      a.smoke -= dt;
      if (p.hp < HP.max * 0.6 && a.smoke < 0) {
        const bad = 1 - p.hp / (HP.max * 0.6);
        a.smoke = 0.075 - bad * 0.03;
        v1.set((Math.random() - 0.5) * 0.8, 0.5, -2).applyQuaternion(a.q).add(a.p);
        this.fx.smoke(v1, v2.copy(b.v).multiplyScalar(1.6), bad > 0.45 ? '#2e2a29' : '#a9a5a0', 1.1 + bad * 1.2, 0.35 + bad * 0.5, bad > 0.6 ? 1.2 : 0, 1.5);
      }
      if (b.skim > 0.15 && far < 260) {
        const g0 = isle.ground(a.p.x, a.p.z), water = g0 < 0 && a.p.y < 16;
        if (water) this.fx.spray(a.p, b.v, b.skim, true);
        else if (Math.random() < 0.5) this.fx.spray(v1.copy(a.p).addScaledVector(Y, -1.4), b.v, b.skim, false);
      }
      if (pilot?.done && Math.random() < dt * 8) this.fx.bits.add(a.p, v1.copy(b.v).multiplyScalar(0.4), { life: 2, from: 0.3, col: a.colour, kind: PAPER, drag: 1.5, fall: 8, spin: 7 });
    }

    // Ropes.
    for (const p of core.planes.values()) {
      if (!p.hookTo) continue;
      const a = this.actors.get(p.id), o = this.actors.get(p.hookTo);
      if (!a || !o) continue;
      const shot = Math.min(1, (now - (p.hookTill - HOOK.time)) / 0.16);
      ropes.push({ a: v1.set(0, -0.7, -2).applyQuaternion(a.q).add(a.p).clone(), b: a.p.clone().lerp(v2.set(0, 0.4, 3.4).applyQuaternion(o.q).add(o.p), shot), tight: shot });
    }
    for (const x of this.misses) {
      x.t += dt;
      const a = this.actors.get(x.id), p = core.planes.get(x.id);
      if (!a || !p) continue;
      const k = Math.sin(Math.min(1, x.t / 0.7) * Math.PI) * 60;
      const dir = x.id === core.link.id ? core.mine.aim : v2.set(0, 0, -1).applyQuaternion(a.q);
      ropes.push({ a: v1.set(0, -0.7, -2).applyQuaternion(a.q).add(a.p).clone(), b: v1.clone().addScaledVector(dir, k + 1), tight: 0.4 });
    }
    this.misses = this.misses.filter((x) => x.t < 0.7);
  }

  /** On the carrier: planes parked in rows, pilots standing about next to them. */
  private lobby(dt: number) {
    const core = this.core, isle = core.isle, eye = this.camera.position;
    core.match.pilots.forEach((pilot, i) => {
      const a = this.actors.get(pilot.id);
      if (!a) return;
      const s = isle.deckSpot(i), g = a.model.group;
      if (a.bail) this.land_(a);
      g.visible = true;
      g.position.copy(s.p);
      if (a.hop > 0.5) g.position.y += Math.sin((1 - a.hop) * 2 * Math.PI) * 0.5;
      facing(s.dir, g.quaternion);
      a.p.copy(s.p);
      a.q.copy(g.quaternion);
      a.model.update(this.t, dt, 0, true, false);
      for (const t of a.trails) t.knots.length = 0;
      a.hop = Math.max(0, a.hop - dt * 0.9);
      const b = a.bean.group;
      if (b.parent !== this.scene) this.scene.add(b);
      b.visible = true;
      a.bean.inside(false);
      a.model.glass.visible = true;
      v1.set(-2.9, 0, -4.6).applyQuaternion(a.q).add(s.p);
      b.position.set(v1.x, isle.props[0].p.y + CARRIER.deck, v1.z);
      b.quaternion.copy(a.q);
      const age = core.now - a.born, look = v2.copy(eye).sub(b.position).applyQuaternion(q1.copy(b.quaternion).invert()).normalize();
      look.y -= 0.25;
      a.bean.stand(this.t, dt, age < 3 || (i === 0 && Math.sin(this.t * 0.5) > 0.86) ? 1 : 0, a.hop > 0.1 ? 1 : 0, look);
    });
  }

  /** The podium: three beans who did well, and everyone else being nice about it. */
  private finale(dt: number) {
    const core = this.core, order = ranking(core.match.pilots, 'fight'), yaw = core.isle.props[0].yaw, eye = this.camera.position;
    order.forEach((pilot, i) => {
      const a = this.actors.get(pilot.id);
      if (!a) return;
      if (a.bail) this.land_(a);
      for (const t of a.trails) t.knots.length = 0;
      const g = a.model.group, b = a.bean.group;
      g.visible = i === 0;
      if (!i) {
        // The winner's plane, parked behind.
        this.onDeck(0, 47, g.position).y += 2.1;
        g.rotation.set(0, yaw + 0.5, 0);
        a.model.update(this.t, dt, 0, true, false);
      }
      if (b.parent !== this.scene) this.scene.add(b);
      b.visible = true;
      a.bean.inside(false);
      a.model.glass.visible = true;
      const top = i < 3, x = top ? [0, 4.3, -4.3][i] : (i % 2 ? 1 : -1) * (8.4 + Math.floor((i - 3) / 2) * 1.7), z = top ? 34 : 32.5 + (i % 3) * 1.1;
      this.onDeck(x, z, b.position).y += top ? [2.6, 1.8, 1.2][i] : 0;
      b.rotation.set(0, yaw + (top ? 0 : (i % 2 ? 1 : -1) * 0.5), 0);
      const look = v2.copy(top ? eye : this.onDeck(0, 34, v1).setY(v1.y + 3)).sub(b.position).applyQuaternion(q1.copy(b.quaternion).invert()).normalize();
      a.bean.stand(this.t, dt, 1, i === 0 ? 1 : top ? 0.45 : 0.16, look);
    });
    if ((this.party -= dt) < 0) {
      this.party = 0.5;
      for (const x of [-9, 9]) this.fx.confetti(this.onDeck(x, 36, v1), 16, 24);
    }
  }

  // --- The camera -----------------------------------------------------------------------------------------------

  /** The next plane to watch, once you're out. */
  next() {
    const up = [...this.core.planes.values()].filter((p) => !p.dead).map((p) => p.id);
    this.watch = up[(up.indexOf(this.watch) + 1) % Math.max(1, up.length)] ?? 0;
  }

  private aim(dt: number, i: CamInput) {
    const core = this.core, m = core.match, cam = this.camera, me = core.me, look = i.look;
    let fov = 64, rush = 0, zoom = 0, aside = 0;
    const P = this.camP, Q = this.camQ;
    const a = this.actors.get(core.link.id);
    a?.bean.inside(false);
    if (a) a.model.glass.visible = true;

    if (m.phase === 'lobby' || m.phase === 'podium') {
      const podium = m.phase === 'podium';
      aside = podium ? this.aside * -0.8 : this.aside;
      if (podium) {
        const sw = Math.sin(this.t * 0.25) * 6, on = ease((core.now - m.at) / 5);
        this.onDeck(sw, 34 - 26 + on * 11, v1).y += 5.5 - on * 1.6;
        this.onDeck(0, 34, v2).y += 3.1;
        fov = 50;
      } else {
        const n = Math.max(0, m.pilots.findIndex((p) => p.id === core.link.id)), s = core.isle.deckSpot(n);
        const back = Math.sin(this.t * 0.17) * 1.6;
        v3.copy(s.dir).cross(Y);
        v1.copy(s.p).addScaledVector(s.dir, 13.4).addScaledVector(v3, -5.4 + back).addScaledVector(Y, 2.1 + Math.sin(this.t * 0.23) * 0.4);
        v2.copy(s.p).addScaledVector(s.dir, 1.8).addScaledVector(v3, -0.9).addScaledVector(Y, 0.6);
        fov = 46;
      }
      const k = this.settled ? 1 - Math.exp(-3 * dt) : 1;
      this.settled = true;
      this.deckP.lerp(v1, k);
      this.deckT.lerp(v2, k);
      P.copy(this.deckP);
      Q.setFromRotationMatrix(M.lookAt(P, this.deckT, Y));
    } else {
      // Who we're looking at: me, my poor bean, or (once I'm out) someone who's still at it.
      const pilot = core.myPilot, out = !me || (pilot?.out && (!a?.bail || a.bail.down || core.now - pilot.out > 4));
      if (out) {
        const seen = core.planes.get(this.watch);
        if (!seen || (seen.dead && core.now - seen.hurtAt > 2)) this.next();
        const o = this.actors.get(this.watch), p = core.planes.get(this.watch);
        if (o && p) {
          facing(v1.copy(p.body.v).normalize(), q1);
          this.watchQ.slerp(q1, 1 - Math.exp(-3.2 * dt));
          Q.copy(this.watchQ);
          v1.set(0, 0, -1).applyQuaternion(Q);
          P.copy(o.p).addScaledVector(v1, -20).addScaledVector(Y, 6);
          Q.multiply(q1.setFromAxisAngle(v2.set(1, 0, 0), -0.14));
        }
      } else if (me && a) {
        this.watchQ.copy(look.q);
        const t = core.eventTime;
        zoom = i.zoom && !me.dead ? 1 : 0;
        if (me.dead && a.bail) {
          P.copy(a.bail.group.position).addScaledVector(look.aim, -11).addScaledVector(look.up, 2.4);
          Q.copy(look.q);
          fov = 58;
        } else if (me.dead) {
          P.copy(cam.position);
          Q.copy(look.q);
        } else {
          const b = me.body;
          rush = b.boosting ? 1 : Math.max(0, (b.v.length() - 112) / 60);
          const inside = i.cockpit && !i.back && t > 0;
          if (inside) {
            a.bean.inside(true);
            a.model.glass.visible = false;
            P.set(0, 1.5, -0.24).add(a.model.seat.position).applyQuaternion(a.q).add(a.p);
            // The view leans with the wings, but not all the way: you still have to aim.
            v1.set(0, 1, 0).applyQuaternion(a.q);
            v2.set(1, 0, 0).applyQuaternion(look.q);
            const lean = Math.atan2(v1.dot(v2), v1.dot(look.up));
            Q.copy(look.q).multiply(q1.setFromAxisAngle(v3.set(0, 0, 1), -lean * 0.42));
            fov = 74;
          } else {
            const far = 14.5 + this.boost * 3.2 - this.zoom * 3, up = 4.4 + this.zoom * 0.9;
            Q.copy(look.q);
            if (i.back) {
              P.copy(a.p).addScaledVector(look.aim, far + 1).addScaledVector(look.up, up);
              Q.multiply(HALF_TURN);
            } else {
              P.copy(a.p).addScaledVector(look.aim, -far).addScaledVector(look.up, up);
              // Tipped down a hair, so the middle of the screen is where the bullets go.
              Q.multiply(q1.setFromAxisAngle(v3.set(1, 0, 0), -Math.atan(up / (320 + far))));
            }
          }
          // The build-up: round from your pilot's face to behind your tail.
          if (t < 0) {
            const k = ease((t + core.intro - 0.4) / (core.intro - 1.6)), seat = m.pilots.findIndex((x) => x.id === me.id) % 3, turn = (1 - k) * (seat === 2 ? 2.75 : -2.75), d = 8.6 + k * 5.9;
            facing(v1.set(0, 0, -1).applyQuaternion(b.q), q1);
            v1.set(Math.sin(turn) * d, 1.7 + k * 2.7 + Math.sin(k * Math.PI) * 3, Math.cos(turn) * d).applyQuaternion(q1).add(a.p);
            v2.copy(a.p).addScaledVector(v3.set(0, 0.7 + k * 3.7, -60 * Math.max(0, (k - 0.72) / 0.28)).applyQuaternion(q1), 1);
            P.copy(v1);
            Q.setFromRotationMatrix(M.lookAt(P, v2, Y));
            fov = 52 + k * 12;
          }
        }
      }
      // Nothing solid between you and what you're looking at: the camera comes in closer instead.
      const from = out || !a || !me ? null : me.dead ? a.bail?.group.position : a.p;
      if (from && core.eventTime > 0 && !(i.cockpit && !i.back && !me!.dead)) {
        let clear = 1;
        for (let k = 1; k <= 7; k++) {
          core.isle.near(v1.lerpVectors(from, P, k / 7), core.clock, NEAR);
          if (NEAR.d < 1) {
            clear = Math.max(0.3, (k - 1) / 7);
            break;
          }
        }
        this.room = clear < this.room ? clear : Math.min(1, this.room + dt * 1.4);
        P.lerpVectors(v1.copy(from), P, this.room);
      }
      // Never inside a hill or under the sea.
      const g = Math.max(0, core.isle.ground(P.x, P.z)) + 1.2;
      if (P.y < g) P.y = g;
    }

    this.boost += (Math.min(1, rush) - this.boost) * Math.min(1, dt * 5);
    this.zoom += (zoom - this.zoom) * Math.min(1, dt * 12);
    this.shake = Math.max(0, this.shake - dt * 1.9);
    cam.position.copy(P);
    cam.quaternion.copy(Q);
    const s = this.shake * this.shake + this.boost * 0.012;
    if (s > 0.001) {
      const T = this.t * 31;
      cam.quaternion.multiply(q1.setFromEuler(E.set(Math.sin(T * 1.1) * s * 0.035, Math.sin(T * 1.37 + 2) * s * 0.035, Math.sin(T * 0.9 + 4) * s * 0.05)));
    }
    const f = fov + this.boost * 15 - this.zoom * (fov - 27);
    if (Math.abs(cam.fov - f) > 0.01) cam.fov = f;
    // The menu covers the left of the lobby: the picture shifts over so your plane isn't behind it.
    if (aside) cam.setViewOffset(this.w, this.h, -this.w * aside * 0.5, 0, this.w, this.h);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** Where something is on the screen, in pixels. `z` is how far in front of you (negative: behind). */
  project(p: THREE.Vector3, out: { x: number; y: number; z: number }) {
    v1.copy(p).applyMatrix4(this.camera.matrixWorldInverse);
    out.z = -v1.z;
    v1.applyMatrix4(this.camera.projectionMatrix);
    out.x = (v1.x * 0.5 + 0.5) * this.w;
    out.y = (0.5 - v1.y * 0.5) * this.h;
    return out;
  }

  /** Where `p` is drawn right now. */
  where(p: Plane): THREE.Vector3 {
    return this.actors.get(p.id)?.p ?? p.body.p;
  }

  /** Just above a pilot's head, when they're out of the plane. */
  head(id: number, out: THREE.Vector3): THREE.Vector3 | null {
    const a = this.actors.get(id);
    return a?.bean.group.parent === this.scene ? out.copy(a.bean.group.position).addScaledVector(Y, 2.75) : null;
  }

  dispose() {
    for (const a of this.actors.values()) a.dispose();
    this.fx.dispose();
    this.land?.dispose();
    this.props?.dispose();
    this.clouds?.dispose();
    this.sea.dispose();
    this.storm.geometry.dispose();
    (this.storm.material as THREE.Material).dispose();
    for (const j of this.junk) j.dispose();
    this.mirror?.dispose();
    this.post.dispose();
    dropSkins();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

const WHITE = new THREE.Color('#ffffff'), M = new THREE.Matrix4(), E = new THREE.Euler(), NEAR = { d: 99, n: V() };
