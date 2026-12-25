// Development only (never in the built site): `window.__cadets` drives the game without a graphics card or a player.
// Stop the loop, step the simulation, jump anywhere, call up any villain, let the autopilot fly, and draw exactly one
// frame when asked. The query string can pin a graphics level: /play/cadets?tier=high

import * as THREE from 'three';
import { bot } from './core/bot.ts';
import { newInput, type Run } from './core/run.ts';
import { survivalStage, trackById, type TrackDef } from './core/tracks.ts';
import type { App } from './game.ts';
import { heroModel, HeroView } from './render/heroes.ts';
import { trackMatrix } from './render/field.ts';
import type { AnyFoe } from './core/foes.ts';

export function install(app: App, q: URLSearchParams) {
  const input = newInput();
  const STEP = 1 / 60;
  /** The autopilot takes over the controls object the game reads. */
  let auto = q.has('bot');
  const read = app.controls.read.bind(app.controls);
  app.controls.read = (run: Run, dt: number) => {
    const real = read(run, dt);
    return auto ? Object.assign(app.controls.out, bot(run, input)) : real;
  };
  const info = () => {
    const r = app.view.renderer.info;
    return { calls: r.render.calls, tris: r.render.triangles, geos: r.memory.geometries, tex: r.memory.textures, progs: r.programs?.length ?? 0 };
  };
  const api = {
    app,
    THREE,
    hold(on = true) {
      app.held = on;
    },
    bot(on: boolean) {
      auto = on;
    },
    async load(id: string | TrackDef, solo = false) {
      const def = typeof id === 'string' ? trackById(id)! : id;
      app.held = true;
      app.fly(def, solo);
      while ((app.mode as string) !== 'run') await new Promise((r) => setTimeout(r, 20));
    },
    async daily(n?: number) {
      app.held = true;
      app.flyDaily(n);
      while ((app.mode as string) !== 'run') await new Promise((r) => setTimeout(r, 20));
    },
    stage: survivalStage,
    /** Moves to s metres with everything reset, as if you'd flown there. */
    jump(s: number) {
      const r = app.run!;
      r.state = 'go';
      r.introT = r.introLen;
      r.clearTrouble();
      r.s = s;
      r.x = 0;
      r.v = 150;
      while (r.def.fights[r.fight] && r.def.fights[r.fight].at * r.track.length < s) r.fight++;
      r.cursor = 0;
      r.field?.rivals.forEach((q, i) => {
        q.s = q.true = s + 18 + i * 17;
        q.x = ((i % 3) - 1) * 6;
        q.v = 170;
        q.cursor = 0;
        q.state = 'race';
        q.ahead = true;
        q.time = 0;
      });
      app.view.reset(r);
    },
    /** Winds set piece n back and puts you `back` metres short of it. */
    scene(n = 0, back = 1000) {
      const r = app.run!;
      const q = r.scenes[n];
      api.jump(q.s - back);
      q.phase = 0;
      q.t = -99;
      for (let i = q.i0; i < q.i1; i++) r.gone[i] = 2;
      return [q.def.id, q.s];
    },
    /** Advances `sec` seconds of game with the picture following along but not drawn. */
    go(sec: number, dt = STEP) {
      for (let t = 0; t < sec && app.run; t += dt) {
        if (app.mode !== 'run') break;
        app.advance(app.run, dt);
        if (app.mode === 'run') app.view.sync(app.run, dt);
        // Ripples age when drawn: keep them honest when nothing is.
        for (const q of (app.view.post as unknown as { shocks: { t: number }[] }).shocks) q.t += dt;
        app.hud.frame(app.run, dt, app.view.rig.cam, (s, x, y, o) => app.view.spot(s, x, y, o), NaN, '', [], app.run.tutorial);
      }
    },
    /** Exactly one frame. */
    draw() {
      if (app.mode === 'menu') app.view.drawHangar(STEP, app.box.clientWidth, app.box.clientHeight);
      else if (app.run) app.draw(app.run, STEP);
      return info();
    },
    hangar(sec = 2) {
      const n = Math.round(sec / 0.05);
      for (let i = 0; i < n; i++) app.view.hangar?.update(0.05, app.box.clientWidth, app.box.clientHeight);
      app.view.post.cut();
      return api.draw();
    },
    foe(id: AnyFoe, attack = '') {
      const r = app.run!;
      r.clearTrouble();
      r.fight = 99;
      r.bossMet = true;
      const f = r.spawnFoe(id, 0, 1)!;
      if (attack) {
        f.def = { ...f.def, attacks: [attack as 'slam'] };
        f.next = 0;
      }
      return f;
    },
    /** Villains on parade in front of the camera. */
    line(ids: AnyFoe[], tall = 10, act = '', k = 0.4) {
      const v = app.view;
      v.scene.getObjectByName('line')?.removeFromParent();
      const g = new THREE.Group();
      g.name = 'line';
      v.scene.add(g);
      g.matrixAutoUpdate = false;
      trackMatrix(v.stage!.track, app.run!.s, 0, 0, g.matrix);
      ids.forEach((id, i) => {
        const m = heroModel(id, v.mats);
        const h = new HeroView(m, v.mats, i);
        h.root.visible = true;
        h.root.scale.multiplyScalar(tall / m.spec.tall);
        h.root.position.set((i - (ids.length - 1) / 2) * tall * 0.95, tall * 0.62, 0);
        for (let j = 0; j < 60; j++) h.pose(STEP, 1.2 + i, act, k, 0, 0, 0);
        g.add(h.root);
      });
      v.craft!.root.visible = false;
      g.updateMatrixWorld(true);
      const c = v.rig.cam;
      c.position.set(0, tall * 0.7, tall * (0.72 * ids.length + 0.5)).applyMatrix4(g.matrix);
      c.up.set(0, 1, 0);
      c.lookAt(new THREE.Vector3(0, tall * 0.58, 0).applyMatrix4(g.matrix));
      c.fov = 40;
      c.updateProjectionMatrix();
      c.updateMatrixWorld(true);
      v.post.cut();
      v.render(STEP);
    },
    info,
    get run() {
      return app.run;
    },
  };
  (window as unknown as { __cadets: unknown }).__cadets = api;
}
