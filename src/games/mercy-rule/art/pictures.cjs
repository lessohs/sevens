// Photographs the fighters for the posters, bars and cards: assets/art/<fighter>_<face|full>_<l|r>.webp.
// Needs `npm run dev` running and Playwright's Chromium: node art/pictures.cjs [fighter ...]   (about a minute each)
// Each picture is taken twice, in front of black and in front of white; the difference says how see-through every dot is.
const { chromium } = require('playwright'), { execFileSync } = require('node:child_process'), path = require('node:path'), os = require('node:os'), fs = require('node:fs');

const OUT = path.join(__dirname, '../assets/art');
// Clip, frame, distance, angle, camera height, height looked at, lens. `flip`: the left-hand picture is the right-hand one mirrored.
const POSES = {
  cormac: { full: ['h', 9, 3, 0.62, 1, 1.02, 40], face: ['win', 130], flip: true },
  nightjar: { full: ['s1', 9, 3, 0.55, 1.25, 1.22, 40], face: ['win', 80] },
  anvil: { full: ['win', 60, 3.3, 0.45, 1, 1.18, 42], face: ['win', 110] },
  blackout: { full: ['h', 9, 3, 0.6, 1.1, 1, 42], face: ['win', 110], flip: true },
};

/** Runs in the page: puts one fighter in one frame of one clip against a flat backdrop. */
async function stand({ s, white }) {
  const G = document.querySelector('.mercy-rule').__mercy, w = G.world;
  G.hold = true;
  window.realDraw ??= w.draw.bind(w);
  w.draw = () => {};
  if (!white) {
    await G.pose(s.id);
    const m = w.post.final;
    if (!m.flat) { m.flat = true; m.fragmentShader = m.fragmentShader.replace(/bg \*= mix\( 1\.08[^;]+;/, 'bg = pA;').replace('.018', '.0'); m.needsUpdate = true; }
    const p = G.fight.state.p[0], a = w.actors[0];
    G.fight.brains = [{ think: () => 0 }, { think: () => 0 }];
    for (const o of w.stage.scene.children) if (o.isMesh && o.renderOrder === 7) o.visible = false; // no rain
    a.clip = () => [s.clip, s.frame / 30, false];
    for (let i = 0; i < 300; i++) { p.st = 'free'; p.t = 0; G.run(1, 0); }
  }
  const p = G.fight.state.p[0], c = w.cam, film = w.film.bind(w), angle = Math.atan2(p.fx, p.fz) + s.angle;
  w.film = (at) => {
    film(at);
    const h = w.actors[0].headAt, o = s.face ? h : { x: p.x, y: 0, z: p.z };
    c.position.set(o.x + Math.sin(angle) * s.far, o.y + s.y, o.z + Math.cos(angle) * s.far);
    c.lookAt(o.x, o.y + s.at, o.z);
    w.post.lens.focus = 0;
    return s.fov;
  };
  w.shot = { kind: 'pose', who: 0, t: 0 };
  w.look.blur = false; w.black = 0;
  // They look at whoever's looking: let the head come round before the first of the two pictures.
  if (!white) for (let i = 0; i < 90; i++) w.frame(G.fight.prev, G.fight.state, 1, 1 / 60);
  w.draw = () => { const L = w.post.lens, k = white ? 1 : 0; L.paint = 1.4; L.black = L.lines = L.shock = 0; L.ca.setRGB(k, k, k); window.realDraw(0.0001); };
  w.frame(G.fight.prev, G.fight.state, 1, 0.0001);
  w.draw = () => {}; w.film = film;
}

const CUT = `
import cv2, sys, numpy as np
a, b = [cv2.imread(f).astype(float) / 255 for f in sys.argv[1:3]]; out, size, flips = sys.argv[3], int(sys.argv[4]), sys.argv[5]
al = np.clip(1 - (b - a).mean(2), 0, 1); al = np.where(al < .04, 0, al); al = np.maximum(al, cv2.morphologyEx(al, cv2.MORPH_CLOSE, np.ones((5, 5))))
p = (np.dstack([np.clip(a / np.maximum(al, 1e-3)[..., None], 0, 1), al]) * 255).round().astype(np.uint8)
if size > 500: ys, xs = np.where(p[..., 3] > 20); p = p[ys.min():ys.max() + 1, max(0, xs.min() - 4):xs.max() + 5]
k = size / p.shape[0]; p = cv2.resize(p, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
cv2.imwrite(out, p, [cv2.IMWRITE_WEBP_QUALITY, 81])
if flips: cv2.imwrite(flips, p[:, ::-1], [cv2.IMWRITE_WEBP_QUALITY, 81])
`;

(async () => {
  const names = process.argv.slice(2), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mercy-')), browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('mercy-rule:settings', JSON.stringify({ quality: 3 })));
  await page.goto('http://localhost:5173/play/mercy-rule');
  await page.waitForFunction(() => document.querySelector('.mr-title'), null, { timeout: 60000 });
  await page.addStyleTag({ content: '.mr-screen, .mr-hud, .mr-load { display: none !important; }' });
  for (const id of names.length ? names : Object.keys(POSES)) for (const kind of ['full', 'face']) for (const side of ['r', 'l']) {
    const q = POSES[id], [clip, frame, ...cam] = q[kind], face = kind === 'face', flip = q.flip && !face;
    if (flip && side === 'l') continue;
    const [far, angle, y, at, fov] = face ? [1, 0.36, 0, -0.02, 27] : cam, size = face ? 480 : 1100, file = (d) => path.join(tmp, `${id}_${kind}_${d}.webp`);
    await page.setViewportSize({ width: size, height: size });
    const shots = [];
    for (const white of [false, true]) {
      await page.evaluate(stand, { s: { id, clip, frame, face, far, angle: side === 'r' ? angle : -angle, y, at, fov }, white });
      shots.push(path.join(tmp, `${white}.png`));
      await page.screenshot({ path: shots.at(-1) });
    }
    execFileSync('python3', ['-c', CUT, ...shots, file(side), String(face ? 260 : 900), flip ? file('l') : '']);
    console.log(path.basename(file(side)));
  }
  await browser.close();
  // Only now: the running site reloads itself whenever one of these changes.
  for (const f of fs.readdirSync(tmp)) if (f.endsWith('.webp')) fs.copyFileSync(path.join(tmp, f), path.join(OUT, f));
  fs.rmSync(tmp, { recursive: true });
})().catch((e) => { console.error(e); process.exit(1); });
