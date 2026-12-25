// Everything on screen during a run. Reads the simulation, never writes to it.

import * as THREE from 'three';
import type { CraftId } from '../core/craft.ts';
import { clamp, damp } from '../core/math.ts';
import { FLY, type Run } from '../core/run.ts';
import { newFrame, type Track } from '../core/track.ts';
import type { TrackDef } from '../core/tracks.ts';
import { Action } from './action.ts';
import { Rig } from './camera.ts';
import { CraftView } from './craft.ts';
import { trackMatrix } from './field.ts';
import { newShared, skyMaterial, type Shared } from './glsl.ts';
import { Hangar } from './hangar.ts';
import { Materials } from './materials.ts';
import { Post, TIERS, type Tier } from './post.ts';
import { applyMood, makeStage, type Stage } from './stage.ts';

/** How much of a blast reaches the camera: enough to feel, never enough to lose the road. */
const CALM = { shake: 0.4, ripple: 0.3 } as const;

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig = new Rig();
  readonly shared: Shared = newShared();
  readonly mats = new Materials(this.shared);
  post: Post;
  stage: Stage | null = null;
  craft: CraftView | null = null;
  action: Action | null = null;
  hangar: Hangar | null = null;
  private ghosts: CraftView[] = [];
  private tunnel: THREE.Mesh | null = null;
  private warping = false;
  /** The last world, until this one is up. (Not a closure: `show`'s would hold on to every world before it.) */
  private old: { stage: Stage | null; action: Action | null } | null = null;
  /** Everyone in the next world, made ahead of time. */
  private nextAction: Action | null = null;
  private evAt = 0;
  private lastCam = new THREE.Vector3();
  private camV = new THREE.Vector3();
  readonly sun = new THREE.DirectionalLight('#fff', 1);
  readonly fill = new THREE.HemisphereLight('#fff', '#000', 1);
  private f = newFrame();
  private m = new THREE.Matrix4();
  private r = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private heat = new THREE.Vector4();
  private w0 = 16;
  private h0 = 9;
  /** Dynamic resolution: multiplies the tier's pixel ratio. */
  res = 1;
  pinned = false;
  /** Somebody else is holding the camera (the replay, photo mode): called instead of the chase camera. */
  guide: ((run: Run, dt: number) => void) | null = null;
  /** Signs on the road (a setting). A replay or a photo never has them. */
  signs = true;

  constructor(
    root: HTMLElement,
    public tier: Tier,
    private reduced: boolean,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.domElement.className = 'cadets-canvas';
    root.append(this.renderer.domElement);
    this.post = new Post(this.renderer, tier);
    this.post.reduced = reduced;
    this.scene.add(this.sun, this.sun.target, this.fill);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.12;
    this.setTier(tier);
  }

  setTier(t: Tier) {
    if (t !== this.tier) {
      this.post.dispose();
      this.post = new Post(this.renderer, t);
      this.post.reduced = this.reduced;
      if (this.stage) this.post.setGrade(this.stage.world.mood.grade);
    }
    this.tier = t;
    const T = TIERS[t];
    this.renderer.shadowMap.enabled = T.shadow > 0;
    this.sun.castShadow = T.shadow > 0;
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.sun.shadow.mapSize.set(T.shadow || 1024, T.shadow || 1024);
    const c = this.sun.shadow.camera;
    c.left = -70;
    c.right = 70;
    c.top = 70;
    c.bottom = -70;
    c.near = 10;
    c.far = 620;
    c.updateProjectionMatrix();
    this.resize(this.w0, this.h0);
  }

  resize(w: number, h: number) {
    this.w0 = w;
    this.h0 = h;
    const dpr = Math.min(devicePixelRatio || 1, TIERS[this.tier].dpr) * this.res;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.max(8, Math.round(w * dpr)), Math.max(8, Math.round(h * dpr)), false);
    this.post.setSize(w * dpr, h * dpr);
    this.rig.cam.aspect = w / Math.max(1, h);
    this.rig.cam.updateProjectionMatrix();
    this.hangar?.resize(w, h);
  }

  build(def: TrackDef, track: Track) {
    return makeStage(this.renderer, this.mats, this.shared, this.tier, def, track);
  }
  show(stage: Stage) {
    this.warping = false;
    // The old world and everyone in it goes only once the new one has been drawn (`prime`, `warm`): the shaders they
    // share then carry straight over, where dropping them first meant building every one again, with the screen frozen.
    this.sweep();
    this.old = { stage: this.stage, action: this.action };
    this.stage?.group.removeFromParent();
    this.action?.group.removeFromParent();
    this.stage = stage;
    stage.group.visible = true;
    this.scene.add(stage.group);
    // The lowest level works its reflections out from the sky's colours instead (materials.ts): a fifth less work a pixel.
    this.scene.environment = this.tier === 'low' ? null : stage.env.texture;
    this.scene.environmentIntensity = stage.world.mood.env;
    applyMood(this.shared, this.sun, this.fill, stage.world, TIERS[this.tier].view);
    this.post.setGrade(stage.world.mood.grade);
    this.post.cut();
    this.action = this.nextAction ?? new Action(this.mats, this.shared, stage.def, this.tier, this.post.feel);
    this.nextAction = null;
    this.action.scenes = stage.scenes;
    const cue = stage.scenes.cue;
    const act = this.action;
    cue.flash = (p, c, w, t) => act.flash(p, c, w, t);
    const nudge = (k: number) => this.rig.kick(k * CALM.shake);
    const ripple = (p: THREE.Vector3, k: number) => this.post.addShock(p, k * CALM.ripple);
    cue.shockAt = ripple;
    cue.kick = nudge;
    this.action.shock = ripple;
    this.action.kick = nudge;
    this.scene.add(this.action.group);
  }
  private sweep() {
    this.old?.action?.dispose();
    this.old?.stage?.dispose();
    this.old = null;
  }
  /** Lets go of whoever was made for a world that won't be flown after all. */
  drop() {
    this.nextAction?.dispose();
    this.nextAction = null;
  }
  /** Forget everything in the air (a restart). */
  reset(run: Run) {
    this.evAt = run.evHead;
    this.action?.clear();
    this.rig.reset(run);
    this.craft?.resetTrail();
    this.post.cut();
    Object.assign(this.post.feel, { speed: 0, hurt: 0, over: 0, flash: 0, low: 0, dead: 0, white: 0, dark: 0 });
  }
  setCraft(id: CraftId, paint: string) {
    if (this.craft) {
      this.scene.remove(this.craft.root, this.craft.trail);
      this.craft.dispose();
    }
    this.craft = new CraftView(id, this.mats, this.shared, paint);
    this.scene.add(this.craft.root, this.craft.trail);
  }

  /**
   * Builds every shader before the first frame, without freezing the page where the browser allows, then draws one
   * frame nobody sees with everybody in it, so nothing is left to upload when they first appear.
   */
  async warm(run: Run) {
    this.reset(run);
    this.sync(run, 0.001);
    this.action?.prime(true);
    for (const g of this.ghosts) g.root.visible = true;
    this.tunnelMesh().visible = true;
    await this.renderer.compileAsync(this.scene, this.rig.cam);
    this.whole(() => this.render(0.016));
    this.action?.prime(false);
    this.tunnelMesh().visible = false;
    this.post.cut();
    this.sweep();
  }

  /** Milliseconds to draw what's in front of us, waiting for the graphics card to really finish: the middle of three. */
  probe(): number {
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    const t: number[] = [];
    for (let i = 0; i < 4; i++) {
      const at = performance.now();
      this.render(1 / 60);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (i) t.push(performance.now() - at);
    }
    this.post.cut();
    return t.sort((a, b) => a - b)[1];
  }

  /** Shaders for a world that isn't on screen yet, and for everyone in it (the Daily builds its next one inside the warp). */
  async prepare(stage: Stage) {
    this.drop();
    await this.renderer.compileAsync(stage.group, this.rig.cam, this.scene);
    // Left in the meantime: nobody to make anyone for.
    if (!stage.group.children.length) return;
    const act = (this.nextAction = new Action(this.mats, this.shared, stage.def, this.tier, this.post.feel));
    await this.renderer.compileAsync(act.group, this.rig.cam, this.scene);
    // A shader's first use waits for it to be finished. Browsers that can't say when that is would do all that waiting in
    // one frozen frame, so each gets its first use here, a frame apart, while the tunnel is streaming.
    for (const p of [...(this.renderer.info.programs ?? [])]) {
      if (this.nextAction !== act) return;
      const at = performance.now();
      p.getUniforms();
      if (performance.now() - at > 3) await new Promise((r) => setTimeout(r, 16));
    }
  }
  /** One frame with every villain in it, drawn while the screen is white, so none of them hitches later. */
  prime(dt: number) {
    this.action?.prime(true);
    this.whole(() => this.render(dt));
    this.action?.prime(false);
    this.post.cut();
    this.sweep();
  }
  /**
   * Draws with the entire world in it, however far off, one triangle of each: every piece of road and scenery reaches the
   * graphics card (and every shadow gets its shader) now, not one at a time as you race up to them.
   */
  private whole(paint: () => void) {
    const was: [THREE.Object3D, boolean, boolean][] = [];
    const cut = new Map<THREE.BufferGeometry, [number, number]>();
    const ready = (o: THREE.Object3D) => {
      // Lights stay as they are: another one lit would mean different shaders altogether.
      if ((o as THREE.Light).isLight) return;
      was.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
      const g = (o as THREE.Mesh).geometry;
      if (!g || cut.has(g)) return;
      cut.set(g, [g.drawRange.start, g.drawRange.count]);
      g.setDrawRange(g.drawRange.start, Math.min(3, g.drawRange.count));
    };
    this.stage?.group.traverse(ready);
    this.action?.group.traverse(ready);
    try {
      paint();
    } finally {
      for (const [o, seen, culled] of was) {
        o.visible = seen;
        o.frustumCulled = culled;
      }
      for (const [g, [from, n]] of cut) g.setDrawRange(from, n);
    }
  }

  // -------------------------------------------------------------------------------------- the hangar

  openHangar(craft: CraftId, paint: string) {
    this.hangar ??= new Hangar(this.mats, this.shared, this.renderer);
    this.hangar.mood();
    this.hangar.setCraft(craft, paint);
    this.hangar.resize(this.w0, this.h0);
    this.post.setGrade(this.hangar.grade);
    this.post.cut();
    Object.assign(this.post.feel, { speed: 0, hurt: 0, over: 0, flash: 0, low: 0, dead: 0, white: 0, dark: 0 });
  }
  closeHangar() {
    this.hangar?.dispose();
    this.hangar = null;
  }
  drawHangar(dt: number, w: number, h: number) {
    if (!this.hangar) return;
    this.shared.uTime.value += dt;
    this.hangar.update(dt, w, h);
    this.renderer.info.reset();
    this.post.render(this.hangar.scene, this.hangar.cam, this.shared.uSunDir.value, this.shared.uTime.value, dt, this.heat.set(0, 0, 0, 0));
  }

  /** See-through craft flying earlier runs: yours, your friends'. */
  setGhosts(list: { craft: CraftId; paint: string; color: string }[]) {
    for (const g of this.ghosts) {
      g.root.removeFromParent();
      g.dispose();
    }
    this.ghosts = list.map((g) => {
      const v = new CraftView(g.craft, this.mats, this.shared, g.paint, g.color);
      v.root.visible = false;
      v.root.matrixAutoUpdate = false;
      this.scene.add(v.root);
      return v;
    });
  }
  /** Leaving a run: lets go of the world and everyone in it. */
  clearStage() {
    this.setWarp(false);
    this.setGhosts([]);
    this.drop();
    this.sweep();
    this.action?.dispose();
    this.action = null;
    this.stage?.dispose();
    this.stage = null;
    this.scene.environment = null;
  }
  setRes(v: number) {
    this.res = v;
    this.resize(this.w0, this.h0);
  }

  private tunnelMesh(): THREE.Mesh {
    if (this.tunnel) return this.tunnel;
    // The warp: a throat of light, streaming.
    const m = skyMaterial(this.shared, {
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vL; void main(){ vL = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p; }',
      fragmentShader: `varying vec3 vL;
        void main(){ float a = atan(vL.x, vL.y) / 6.2832; float z = vL.z * .004; float t = uTime * 2.6;
          float s = 0.; vec3 c = vec3(.012, .02, .07);
          for (int i = 0; i < 4; i++) { float k = float(i); float n = 46. + k * 34.; float id = floor(a * n); float h = h11(id + k * 71.);
            float l = fract(z * (2. + k) + t * (1. + h) + h * 9.); float w = abs(fract(a * n) - .5) * 2.; s = smoothstep(1., .2, w) * pow(l, 7.) * step(.45, h);
            c += s * mix(vec3(.3, .9, 2.), mix(vec3(1.9, .5, 1.6), vec3(2., 1.6, .8), step(.8, h)), step(.62, h)) * 1.7; }
          float sw = fbm2(vec2(a * 12.566 + z * 3. + t * .2, z * 5. + t * 1.6)); c += mix(vec3(.05, .14, .5), vec3(.4, .1, .5), sw) * pow(sw, 2.) * 2.2;
          c += vec3(2.4, 2.8, 3.4) * smoothstep(-560., -1350., vL.z);
          gl_FragColor = vec4(c, 1.); }`,
    });
    const g = new THREE.CylinderGeometry(34, 34, 1500, 48, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 8, -640);
    this.tunnel = new THREE.Mesh(g, m);
    this.tunnel.frustumCulled = false;
    this.tunnel.matrixAutoUpdate = false;
    this.tunnel.visible = false;
    this.scene.add(this.tunnel);
    return this.tunnel;
  }
  setWarp(on: boolean) {
    this.warping = on;
    if (this.stage) this.stage.group.visible = !on;
    this.tunnelMesh().visible = on;
  }

  sync(run: Run, dt: number, ghosts: readonly (Float32Array | null)[] = []) {
    const st = this.stage;
    if (!st || !this.craft) return;
    this.shared.uTime.value += dt;
    const time = this.shared.uTime.value;
    const meet = this.action;
    if (this.guide) this.guide(run, dt);
    else {
      if (st.scenes.glanceK > 0 || !meet) this.rig.glance(st.scenes.glance, st.scenes.glanceK);
      else this.rig.glance(meet.meet, meet.meetK);
      this.rig.follow(run, dt);
    }
    // Looking back (or about to): keep what's behind.
    const behind = !!this.guide || run.state === 'intro' || run.state === 'finish';
    const c = this.craft;
    // The craft, posed on the track.
    trackMatrix(st.track, run.s, run.x, run.y, this.m, this.f);
    const roll = run.rollT > 0 ? (1 - run.rollT / (FLY.rollTime * (run.kit.perk === 'deflector' ? 1.4 : 1))) * Math.PI * 2 * run.rollDir : 0;
    const pitch = run.air ? clamp(run.vy * 0.012, -0.5, 0.32) : run.diving ? -0.05 : (run.boosting ? 0.04 : 0) - (run.braking ? 0.06 : 0);
    const yaw = -clamp(run.vx * 0.0052 + run.steerIn * 0.1, -0.4, 0.4) - (run.driftT > 0 ? run.steerIn * 0.22 : 0);
    this.r.makeRotationFromEuler(new THREE.Euler(pitch, yaw, -run.bank - roll, 'YXZ'));
    this.m.multiply(this.r);
    c.root.matrixAutoUpdate = false;
    if (this.warping && this.tunnel) {
      trackMatrix(st.track, run.s, 0, 0, this.tunnel.matrix, this.f);
      this.tunnel.matrixWorldNeedsUpdate = true;
    }
    c.root.matrix.copy(this.m);
    c.root.matrixWorldNeedsUpdate = true;
    c.root.updateMatrixWorld(true);
    c.root.visible = run.wreckT <= 0 && run.state !== 'dead' && !(run.grace > 0 && run.state === 'go' && Math.sin(time * 44) > 0.82);
    const thr = run.boosting || run.padT > 0 || run.overT > 0 ? 1.5 : run.braking ? 0.35 : 0.55 + (run.v / FLY.cruise) * 0.35;
    c.wear(dt, 1 - run.shield / run.kit.shield);
    c.drive(dt, thr, run.steerIn, run.braking ? 1 : 0, run.overT > 0 ? 1 : 0, clamp((run.v - 90) / 120, 0, 1) * (0.35 + Math.abs(run.bank) * 0.9), this.rig.cam.position);

    const n = run.ev.length;
    this.evAt = Math.max(this.evAt, run.evHead - n);
    for (; this.evAt < run.evHead; this.evAt++) this.action?.event(run, run.ev[this.evAt % n], this.m, c.shape.guns);
    this.camV.copy(this.rig.cam.position).sub(this.lastCam).divideScalar(Math.max(dt, 0.004));
    if (this.camV.length() > 900) this.camV.set(0, 0, 0);
    this.lastCam.copy(this.rig.cam.position);
    if (this.action) this.action.props.signs = this.signs && !this.guide;
    this.action?.sync(run, dt, time, TIERS[this.tier].view, this.m, c.glow, this.camV, this.rig.cam.position);

    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      const at = ghosts[i];
      const near = at ? Math.abs(at[0] - run.s) : 0;
      g.root.visible = !!at && near < 700 && at[0] - run.s > -9;
      if (!at || !g.root.visible) continue;
      trackMatrix(st.track, at[0], at[1], at[2], g.root.matrix, this.f);
      // A touch larger with distance, so one well ahead is still a craft; thinner as you come up on it, and gone in the lens.
      const d = at[0] - run.s;
      const size = 1 + clamp((d - 10) / 62, 0, 1.15);
      g.root.matrix.multiply(this.r.makeRotationZ(-at[3])).multiply(this.r.makeScale(size, size, size));
      g.fade.value = clamp((Math.abs(d) - 3) / 22, 0.12, 1);
      g.root.matrixWorldNeedsUpdate = true;
      g.drive(dt, 0.9, 0, 0, 0, 0);
    }
    if (this.ghosts.length) st.track.frame(run.s, this.f);

    this.sun.target.position.set(this.f.px, this.f.py, this.f.pz).addScaledVector(this.v.set(this.f.tx, this.f.ty, this.f.tz), 46);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.shared.uSunDir.value, 300);
    st.deck.update(behind ? run.s - 400 : run.s, TIERS[this.tier].view, run);
    st.world.tick(run.s, time, dt, this.rig.cam.position, behind ? 480 : 0);
    const f = this.post.feel;
    f.speed = damp(f.speed, this.guide ? 0 : clamp((run.v - 110) / 120, 0, 1), 4, dt);
    // Overdrive steps back while the sun is down: two colours at full strength is just white.
    f.over = damp(f.over, run.overT > 0 ? 1 - 0.85 * f.dark : 0, 5, dt);
    f.hurt = damp(f.hurt, 0, 3.4, dt);
    f.flash = damp(f.flash, 0, 7, dt);
    f.low = damp(f.low, run.state === 'go' && run.shield < run.kit.shield * 0.28 ? 1 : 0, 4, dt);
    f.dead = damp(f.dead, run.state === 'dead' ? 1 : 0, 2, dt);
    // Heat behind the engines, in screen space.
    this.v.set(0, 0.1, 4.6).applyMatrix4(this.m).project(this.rig.cam);
    this.heat.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5, 0.1, clamp(run.v / 200, 0, 1));
  }

  render(dt: number) {
    this.renderer.info.reset();
    this.post.render(this.scene, this.rig.cam, this.shared.uSunDir.value, this.shared.uTime.value, dt, this.heat);
  }

  /** World position of a spot on the track. */
  spot(s: number, x: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    const f = this.stage!.track.frame(s, this.f);
    return out.set(f.px + f.rx * x + f.ux * y, f.py + f.ry * x + f.uy * y, f.pz + f.rz * x + f.uz * y);
  }

  dispose() {
    this.clearStage();
    this.closeHangar();
    this.craft?.dispose();
    this.tunnel?.geometry.dispose();
    (this.tunnel?.material as THREE.Material | undefined)?.dispose();
    this.post.dispose();
    this.mats.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
