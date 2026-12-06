// 특수 기동 연속 장면: 쿨비트(T)를 옆에서 0.3초 간격으로, 코브라(Space) 정점 → shots/man_*.png, shots/man_sheet.png
// 카메라는 기체 왼쪽 40m를 (돌지 않고) 나란히 따라가며 기체를 본다
// 사용: sh tools/mktest.sh && node tools/maneuvershot.mjs
import { execFileSync } from 'child_process';
import { open, shot, ROOT } from './lib.mjs';
const { browser, page, logs } = await open({ W: 1280, H: 720 });
await page.evaluate(() => {
  const d = window.__dbg; d.Main.hold = true; d.Input.locked = true; d.Input.started = true; d.Input.showMenu(false);
  d.World.setEnv('day'); d.Cam.update = () => {};
  document.getElementById('hud').style.display = 'none'; document.getElementById('toast').style.display = 'none';
  window.__go = (sec) => { const M = d.Main; for (let i = 0; i < Math.round(sec * 120); i++) { M.advance(1, 1 / 120); d.Fx.update(M.simTime, d.World.camera.position); } };
  window.__start = (key) => {
    const M = d.Main, p = M.player; M.respawn(); d.Flight.place(p.fs, 0, 1600, 0, 0, 140); p.fs.thrust = 160000; p.inp.throttle = 0.6;
    d.Input.resetAim(p.fs); d.Input.keys = {}; d.Input.man = null; d.Input.manCool = 0;
    const c = d.World.camera; c.position.set(-42, 1606, -40); window.__look();
    d.Input.pressed[key] = true;
  };
  window.__look = () => { const c = d.World.camera, fs = d.Main.player.fs; c.position.set(fs.pos.x - 40, fs.pos.y + 5, fs.pos.z + 6); c.up.set(0, 1, 0); c.lookAt(fs.pos); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert(); d.Main.syncPlayer(); d.Wep.draw(c.position); };
});
const names = [];
await page.evaluate(() => window.__start(window.__dbg.CONFIG.maneuver.kulbitKey));
let prev = 0;
for (const t of [0.15, 0.45, 0.75, 1.05, 1.35, 1.65, 1.95]) {
  await page.evaluate((dt) => { window.__go(dt); window.__look(); }, t - prev); prev = t;
  const n = 'man_kulbit_' + Math.round(t * 100) + '.png'; await shot(page, n, 300); names.push(n);
}
await page.evaluate(() => { window.__start('Space'); window.__go(0.75); window.__look(); });
await shot(page, 'man_cobra.png', 300); names.push('man_cobra.png');
console.log(logs.join('\n') || '오류 없음');
await browser.close();
execFileSync('python3', ['-c', `
import sys
from PIL import Image
ims = [Image.open('${ROOT}/shots/' + n).convert('RGB') for n in sys.argv[1:]]
w, h = ims[0].size
# 가운데를 잘라 크게 (기체가 가운데에 있다)
cw, ch = int(w * 0.5), int(h * 0.62)
ims = [im.crop(((w - cw) // 2, (h - ch) // 2, (w + cw) // 2, (h + ch) // 2)) for im in ims]
tw, th = int(cw * 0.75), int(ch * 0.75); cols = 4
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (tw * cols, th * rows), (10, 14, 20))
for i, im in enumerate(ims): sheet.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
sheet.save('${ROOT}/shots/man_sheet.png')
`, ...names]);
console.log('man_sheet.png 저장');
