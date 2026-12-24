// The academy hangar: where the menus live. Your craft on a lift under the lights, the city through the open door, and
// (in the Most Wanted file) whoever you're reading about, standing where the craft was.

import * as THREE from 'three';
import type { CraftId } from '../core/craft.ts';
import type { AnyFoe } from '../core/foes.ts';
import { damp } from '../core/math.ts';
import { CraftView } from './craft.ts';
import type { Shared } from './glsl.ts';
import { skyMaterial } from './glsl.ts';
import { heroModel, HeroView, type HeroModel } from './heroes.ts';
import { Kit, type Look } from './kit.ts';
import type { Materials } from './materials.ts';
import type { Grade } from './post.ts';
import { Sky } from './sky.ts';

const GRADE: Grade = { exposure: 1.12, lift: '#04060e', gain: '#f8faff', sat: 1.12, contrast: 0.5, bloom: 0.75, rays: 0, raysCol: '#ffb080' };
const STEEL: Look = { c: '#4c525f', rough: 0.45, metal: 0.7, pat: 'panel' };
const DARK: Look = { c: '#1d2028', rough: 0.55, metal: 0.6, pat: 'panel' };
const PALE: Look = { c: '#a4abb8', rough: 0.4, metal: 0.5, pat: 'panel' };
const HAZ: Look = { c: '#e0a020', rough: 0.5, metal: 0.2, pat: 'panel' };
const LIT = (c: string, g: number): Look => ({ c, glow: g, rough: 0.4 });

export class Hangar {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(34, 1, 0.1, 900);
  readonly grade = GRADE;
  private craft: CraftView | null = null;
  private twin: CraftView | null = null;
  private craftKey = '';
  private lift = new THREE.Group();
  private hero: HeroView | null = null;
  private heroId: AnyFoe | '' = '';
  private models = new Map<AnyFoe, HeroModel>();
  private sky: Sky;
  private env: THREE.WebGLRenderTarget;
  private own: { dispose(): void }[] = [];
  private spin = 0.6;
  private spinV = 0;
  private at = { x: 0, y: 1.1, z: 0, d: 15, h: 2.5, side: 0 };
  private goal = { ...this.at };
  private key = new THREE.DirectionalLight('#fff2e2', 3.4);
  private time = 0;
  private in = 0;
  private portrait = false;
  /** Nudges the picture to leave room for the menu: fraction of the width / height. */
  shift = { x: 0, y: 0 };
  private shiftNow = { x: 0, y: 0 };

  private mats: Materials;

  constructor(all: Materials, private shared: Shared, renderer: THREE.WebGLRenderer) {
    this.mats = all.fork();
    this.mood();
    this.sky = new Sky(shared, 'halcyon', 0);
    // Reflections come from a studio: soft boxes, a warm door and a dark floor.
    const st = new THREE.Scene();
    const box = (w: number, h: number, x: number, y: number, z: number, c: string, k: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      st.add(m);
      this.own.push(m.geometry, m.material);
    };
    st.background = new THREE.Color(0.018, 0.024, 0.045);
    for (let i = -2; i <= 2; i++) box(1.1, 9, i * 3.2, 7, 0, '#dcecff', 6);
    box(16, 6, 0, 1.5, -11, '#ff9058', 2.4);
    box(5, 5, -10, 2.5, 4, '#3fb8ff', 2.2);
    box(5, 5, 10, 2.5, 4, '#ff4f8a', 1.2);
    box(30, 30, 0, -5, 0, '#0a0f1c', 1);
    const pm = new THREE.PMREMGenerator(renderer);
    this.env = pm.fromScene(st, 0.02, 0.1, 60, { size: 128 });
    pm.dispose();
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.95;
    this.scene.add(this.sky.mesh, new THREE.HemisphereLight('#6f8fc8', '#2a2230', 0.7), this.key, this.key.target, this.lift);
    this.key.position.set(7, 14, 8);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    const c = this.key.shadow.camera;
    c.left = c.bottom = -9;
    c.right = c.top = 9;
    c.far = 40;
    this.key.shadow.bias = -0.0008;
    this.key.shadow.normalBias = 0.04;
    const rim = new THREE.PointLight('#48c4ff', 260, 40);
    rim.position.set(-9, 4, -5);
    const rim2 = new THREE.PointLight('#ff7a3a', 340, 40);
    rim2.position.set(7, 3, -9);
    this.scene.add(rim, rim2);
    this.build();
  }

  /** The hangar's own air: thin and blue. */
  mood() {
    const s = this.shared;
    s.uSunDir.value.set(0.1, 0.075, -1).normalize();
    s.uSunCol.value.set('#ffb27a').multiplyScalar(4);
    s.uZenith.value.set('#0d3f8f');
    s.uHorizon.value.set('#ff9468');
    s.uNadir.value.set('#1c2350');
    s.uGlow.value.set('#ff5f22');
    s.uFog.value.set(0.004, 0.02, 0, 0.8);
    s.uFogTint.value.set('#7a86c0');
    s.uRimCol.value.set('#7fb8ff');
    s.uFar.value = 2000;
  }

  private build() {
    const k = new Kit();
    // Ribs marching to the door, with the lights slung under them.
    for (let i = 0; i < 9; i++) {
      const z = 16 - i * 7;
      k.both(() => {
        k.box(1.4, 15, 1.6, STEEL, 17, 6.5, z, { b: 0.25, rz: -0.05 });
        k.box(0.5, 13, 2, DARK, 18.2, 6.5, z, { b: 0.1 });
        k.box(8, 1.3, 1.5, STEEL, 13.2, 15.4, z, { b: 0.25, rz: -0.36 });
        k.box(0.14, 9, 0.2, LIT(i % 2 ? '#48c4ff' : '#ff7a3a', 3.4), 16.2, 6, z + 0.6, { b: 0.03 });
        k.cyl(0.22, 0.22, 7.2, HAZ, 15.4, 11.6, z + 3.5, { rx: Math.PI / 2, seg: 8 });
      });
      k.box(20, 1.2, 1.4, STEEL, 0, 17, z, { b: 0.25 });
      for (const x of [-6, 0, 6]) {
        k.box(3.6, 0.35, 1.1, DARK, x, 15.6, z, { b: 0.1 });
        k.box(3.2, 0.12, 0.8, LIT('#e8f2ff', 7), x, 15.38, z, { b: 0.03 });
      }
    }
    k.both(() => {
      // Catwalks, gantries and the everyday mess of a working bay.
      k.box(3, 0.25, 62, DARK, 14.6, 7.4, -12, { b: 0.05 });
      for (let i = 0; i < 22; i++) k.box(0.07, 1.2, 0.07, HAZ, 13.2, 8.1, 17 - i * 2.8);
      k.box(0.08, 0.08, 62, HAZ, 13.2, 8.7, -12);
      k.box(0.08, 0.08, 62, HAZ, 13.2, 8.2, -12);
      k.box(1.2, 14, 62, DARK, 19.4, 6.5, -12, { b: 0.2 });
    });
    let q = 5;
    const r = () => ((q = (q * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 26; i++) {
      const s = r() < 0.5 ? -1 : 1;
      const x = s * (10.4 + r() * 4);
      const z = 10 - r() * 44;
      const w = 1 + r() * 1.5;
      const l = r() < 0.4 ? HAZ : r() < 0.5 ? PALE : STEEL;
      k.box(w, w * 0.85, w * 1.3, l, x, w * 0.42, z, { b: 0.1, ry: r() * 0.6 });
      if (r() < 0.45) k.box(w * 0.8, w * 0.7, w, DARK, x + r() * 0.3, w * 1.2, z, { b: 0.08, ry: r() });
      if (r() < 0.3) k.box(0.5, 0.08, 0.06, LIT('#5fff9a', 5), x, w * 0.6, z + w * 0.67, { ry: 0 });
    }
    // Hoses to the lift, an arm over it, a tool trolley.
    k.tube([[-11, 0.3, 3], [-7, 0.12, 4.4], [-4.6, 0.12, 2.6], [-3.9, 0.3, 1.4]], 0.11, { c: '#20242c', rough: 0.8 }, { side: 7 });
    k.tube([[11, 0.3, -2], [8, 0.12, -3.8], [5.2, 0.12, -2.6], [4.2, 0.3, -1]], 0.11, { c: '#c0501c', rough: 0.7 }, { side: 7 });
    k.box(1.1, 6, 1.1, HAZ, -10.5, 3, -4, { b: 0.15 });
    k.box(0.7, 0.7, 7, HAZ, -8.2, 6.2, -2.4, { b: 0.12, ry: -0.9, rx: 0.12 });
    k.cyl(0.3, 0.2, 1.8, STEEL, -5.6, 5.2, -0.6, { seg: 10 });
    k.ball(0.2, LIT('#48c4ff', 7), -5.6, 4.2, -0.6, { seg: 8 });
    // The door: a frame the size of a street, the city beyond.
    k.box(44, 3, 3, STEEL, 0, 19, -48, { b: 0.4 });
    k.box(40, 0.4, 0.4, LIT('#ff7a3a', 6), 0, 17.3, -46.6);
    k.both(() => k.box(4, 20, 3, HAZ, 20, 9, -48, { b: 0.4 }));
    k.box(60, 0.8, 26, STEEL, 0, -0.45, -62, { b: 0.2 });
    for (let i = 0; i < 9; i++) k.both(() => k.ball(0.22, LIT('#48c4ff', 8), 7, 0.1, -50 - i * 2.8, { seg: 6 }));
    const mat = this.mats.uber({ panel: 5, rim: 0.12, env: 0.8 });
    const g = k.build();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    this.scene.add(m);
    this.own.push(g);

    // The city outside, a few towers deep.
    const t = new Kit();
    const wall: Look = { c: '#2a2c38', rough: 0.5, metal: 0.4, pat: 'window' };
    for (let i = 0; i < 46; i++) {
      const w = 16 + r() * 26;
      const h = 90 + r() * 260;
      const x = (r() - 0.5) * 760;
      const z = -170 - r() * 460;
      if (Math.abs(x) < 34 && z > -430) continue;
      t.box(w, h, w * (0.7 + r() * 0.5), wall, x, h / 2 - 150, z, { b: 1.2, tx: 0.8 + r() * 0.2, tz: 0.85 });
      if (r() < 0.6) t.box(w * 0.94, 1, w, LIT(r() < 0.5 ? '#ff4f9a' : '#38d8ff', 3), x, h - 150, z + 1);
      t.cyl(0.5, 0.2, 30, STEEL, x, h - 135, z, { seg: 5 });
    }
    const tg = t.build();
    const tm = new THREE.Mesh(tg, this.mats.uber({ windows: true, rim: 0.3 }));
    this.scene.add(tm);
    this.own.push(tg);

    // The lift.
    const l = new Kit();
    l.cyl(5.5, 5.2, 0.5, STEEL, 0, 0.02, 0, { seg: 64 });
    l.cyl(4.7, 4.7, 0.05, { c: '#14161d', rough: 0.24, metal: 0.8, pat: 'panel' }, 0, 0.29, 0, { seg: 64 });
    l.ring(5.05, 0.05, LIT('#48c4ff', 3.6), 0, 0.28, 0, { rx: Math.PI / 2, seg: 90, side: 6 });
    l.ring(3.3, 0.02, LIT('#48c4ff', 2.4), 0, 0.32, 0, { rx: Math.PI / 2, seg: 80, side: 4 });
    for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; l.box(0.04, 0.02, i % 3 ? 0.2 : 0.5, LIT('#48c4ff', 2.4), Math.cos(a) * 3.8, 0.325, Math.sin(a) * 3.8, { ry: -a + Math.PI / 2, b: 0.005 }); }
    const lg = l.build();
    const lm = new THREE.Mesh(lg, mat);
    lm.receiveShadow = true;
    this.lift.add(lm);
    this.own.push(lg);

    // Polished floor you can see the bay in: dark glass over a mirror image.
    const floor = skyMaterial(this.shared, {
      transparent: true,
      vertexShader: 'varying vec3 vP; void main(){ vP = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }',
      fragmentShader: `varying vec3 vP; void main(){
        vec2 p = vP.xz; vec3 v = normalize(vP - cameraPosition); float fr = pow(1. - abs(v.y), 3.);
        vec2 g = abs(fract(p / 3.) - .5) * 3.; float fw = fwidth(p.x) + fwidth(p.y); float line = smoothstep(1.47 - fw, 1.5, max(g.x, g.y));
        float worn = fbm2(p * .35); vec3 c = vec3(.012, .014, .02) * (1. + worn);
        // Light boxes and the door, smeared down the floor toward you.
        float lane = 0.; for (int i = -1; i <= 1; i++) lane += exp(-pow((p.x - float(i) * 6.) * .8, 2.)); lane *= .6 + .4 * cos(p.y * .9);
        c += vec3(.5, .62, .8) * lane * .05 * (.4 + worn) * (.3 + fr);
        c += vec3(1.3, .5, .22) * exp(-p.x * p.x * .012) * smoothstep(8., -46., p.y) * (.25 + fr) * (.5 + .7 * worn);
        c += vec3(.12, .4, .6) * exp(-abs(length(p) - 5.6) * 1.3) * .3;
        float haz = step(.5, fract((p.x + p.y) * .7)) * step(abs(length(p) - 7.2), .28); c = mix(c, vec3(.95, .52, .05), haz * (.35 + .5 * worn));
        gl_FragColor = vec4(haze(c + line * .006, vP), .80 - .34 * fr * (1. - worn * .5) + line * .15);
      }`,
    });
    const fg = new THREE.PlaneGeometry(40, 74);
    fg.rotateX(-Math.PI / 2);
    fg.translate(0, 0, -14);
    // What's under the glass is a mirror image, so nothing real may show through from below.
    const pit = new THREE.Mesh(new THREE.PlaneGeometry(90, 130).rotateX(-Math.PI / 2).translate(0, -3.4, -20), new THREE.MeshBasicMaterial({ color: 0x05070c }));
    this.scene.add(pit);
    this.own.push(pit.geometry, pit.material);
    const fm = new THREE.Mesh(fg, floor);
    fm.renderOrder = 5;
    this.scene.add(fm);
    this.own.push(fg, floor);
    // Dust in the light: soft cones down from the lamps.
    const cone = skyMaterial(this.shared, {
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vQ; varying vec3 vN, vV; void main(){ vQ = uv; vec4 w = modelMatrix * vec4(position, 1.); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying vec2 vQ; varying vec3 vN, vV; void main(){ float e = pow(abs(dot(vN, vV)), 2.2); gl_FragColor = vec4(vec3(.55, .7, 1.) * e * pow(clamp(vQ.y, 0., 1.), 1.7) * .13, 1.); }',
    });
    const cg = new THREE.CylinderGeometry(1.5, 6.4, 15, 40, 1, true);
    const cm = new THREE.Mesh(cg, cone);
    cm.position.set(0, 7.8, 2);
    cm.renderOrder = 40;
    this.scene.add(cm);
    this.own.push(cg, cone);
  }

  setCraft(id: CraftId, paint: string) {
    this.setHero('');
    if (this.craftKey !== id) {
      this.craftKey = id;
      this.dropCraft();
      this.craft = new CraftView(id, this.mats, this.shared, paint);
      this.twin = new CraftView(id, this.mats, this.shared, paint);
      this.twin.mesh.castShadow = false;
      this.lift.add(this.craft.root);
      this.scene.add(this.twin.root);
      this.in = 1;
    }
    this.craft?.setPaint(paint);
    this.twin?.setPaint(paint);
    if (this.craft) this.craft.root.visible = true;
  }
  private dropCraft() {
    this.craft?.root.removeFromParent();
    this.twin?.root.removeFromParent();
    this.craft?.dispose();
    this.twin?.dispose();
    this.craft = this.twin = null;
  }
  setHero(id: AnyFoe | '') {
    if (id === this.heroId) return;
    this.heroId = id;
    this.hero?.root.removeFromParent();
    this.hero?.dispose();
    this.hero = null;
    if (this.craft) this.craft.root.visible = !id;
    if (this.twin) this.twin.root.visible = !id;
    if (!id) return;
    let m = this.models.get(id);
    if (!m) this.models.set(id, (m = heroModel(id, this.mats)));
    this.hero = new HeroView(m, this.mats, 3);
    this.hero.root.visible = true;
    this.hero.root.scale.setScalar(4.6 / (m.spec.tall / m.scale));
    this.hero.root.position.set(0, 3.0, 0);
    this.lift.add(this.hero.root);
    this.spin = 0;
    this.in = 1;
  }

  /** Where the camera sits for each screen. */
  frame(view: 'home' | 'craft' | 'back' | 'hero' | 'wide') {
    const g = this.goal;
    if (view === 'home') Object.assign(g, { y: 1.3, d: 15.5, h: 2.3, side: -0.35 });
    else if (view === 'craft') Object.assign(g, { y: 1.0, d: 20, h: 5.2, side: 0.2 });
    else if (view === 'back') Object.assign(g, { y: 1.0, d: 13, h: 3.2, side: 0.1 });
    else if (view === 'hero') Object.assign(g, { y: 2.9, d: 12.5, h: 2.6, side: 0 });
    else Object.assign(g, { y: 1.8, d: 21, h: 3, side: 0.5 });
  }
  drag(dx: number) {
    this.spinV = -dx * 0.55;
  }
  resize(w: number, h: number) {
    this.cam.aspect = w / Math.max(1, h);
    this.portrait = h > w * 1.05;
  }

  update(dt: number, w: number, h: number) {
    this.time += dt;
    const t = this.time;
    this.spinV = damp(this.spinV, this.heroId ? 0.1 : 0.16, 2.4, dt);
    this.spin += this.spinV * dt;
    this.in = damp(this.in, 0, 3.2, dt);
    this.lift.rotation.y = this.heroId ? Math.sin(this.spin * 2) * 0.35 + 0.1 : this.spin;
    if (this.craft && this.twin) {
      const y = 1.42 + Math.sin(t * 1.3) * 0.05 + this.in * 1.6;
      for (const [c, s] of [[this.craft, 1], [this.twin, -1]] as const) {
        c.root.position.set(0, s > 0 ? y : -y + 0.1, 0);
        c.root.scale.set(1, s, 1);
        if (s < 0) c.root.rotation.y = this.spin;
        c.drive(dt, 0.16 + 0.02 * Math.sin(t * 9), Math.sin(t * 0.6) * 0.5, Math.max(0, Math.sin(t * 0.37) - 0.7) * 3, 0, 0);
      }
    }
    this.hero?.pose(dt, t, '', 0, 0, 0, 0);
    if (this.hero) this.hero.root.position.y = 3.0 + Math.sin(t * 1.2) * 0.12 + this.in * 1.4;
    const a = this.at;
    const g = this.goal;
    for (const k of ['x', 'y', 'z', 'd', 'h', 'side'] as const) a[k] = damp(a[k], g[k], 3, dt);
    const d = a.d * (this.portrait ? 1.5 : Math.max(1, 1.35 / this.cam.aspect));
    this.cam.position.set(Math.sin(a.side) * d + Math.sin(t * 0.21) * 0.3, a.h + Math.sin(t * 0.17) * 0.12, Math.cos(a.side) * d);
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(a.x, a.y, a.z);
    this.shiftNow.x = damp(this.shiftNow.x, this.shift.x, 5, dt);
    this.shiftNow.y = damp(this.shiftNow.y, this.shift.y, 5, dt);
    this.cam.setViewOffset(w, h, -this.shiftNow.x * w, -this.shiftNow.y * h, w, h);
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld(true);
  }

  dispose() {
    this.dropCraft();
    this.setHero('');
    for (const m of this.models.values()) m.dispose();
    for (const o of this.own) o.dispose();
    this.sky.dispose();
    this.env.dispose();
    this.key.dispose();
    this.mats.dispose();
  }
}
