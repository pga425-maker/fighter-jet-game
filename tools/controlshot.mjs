// 조작·카메라 화면 점검: 처음 화면, 3인칭 선회(조준원·기수 표시), 애프터버너 시야각, 콕핏, 코브라, 바다 추락 폭발, 일시정지
// → shots/ctl_*.png, shots/ctl_sheet.png
import { open, shot, ROOT } from './lib.mjs';
import { execFileSync } from 'child_process';
const { browser, page, logs } = await open({ W: 1280, H: 720 });
const names = [];
const snap = async (n) => { await shot(page, n, 350); names.push(n); };
await snap('ctl_menu.png');
await page.evaluate(() => {
  const d = window.__dbg; d.Main.hold = true; d.Input.locked = true; d.Input.started = true; d.Input.showMenu(false);
  d.World.setEnv('day');
  window.__go = (sec) => { const M = d.Main; for (let i = 0; i < sec * 120; i++) { M.advance(1, 1 / 120); if (i % 2 === 0) d.Fx.update(M.simTime, d.World.camera.position); } };
  window.__reset = (alt, spd) => { const M = d.Main, p = M.player; M.respawn(); d.Flight.place(p.fs, 0, alt, 0, 200 * Math.PI / 180, spd); p.fs.thrust = 170000; p.inp.throttle = 0.9; d.Input.resetAim(p.fs); d.Input.keys = {}; d.Cam.ready = false; };
  window.__reset(1200, 240);
});
// 오른쪽 70°, 조금 위를 조준하고 1.6초 뒤: 기체가 기울며 도는 중
await page.evaluate(() => { const d = window.__dbg, I = d.Input; I.aimAz += 70 * Math.PI / 180; I.aimEl = 8 * Math.PI / 180; I.updateAimDir(); window.__go(1.6); });
await snap('ctl_turn.png');
// 애프터버너 2초 (시야각 넓어짐·흔들림)
await page.evaluate(() => { const d = window.__dbg; d.Input.keys.ShiftLeft = true; window.__go(2.0); });
await snap('ctl_ab.png');
const fov = await page.evaluate(() => window.__dbg.World.camera.fov.toFixed(1));
await page.evaluate(() => { const d = window.__dbg; d.Input.keys.ShiftLeft = false; d.Cam.next(); window.__go(1.0); });
await snap('ctl_cockpit.png');
// 코브라: 3인칭 옆에서
await page.evaluate(() => { const d = window.__dbg; d.Cam.view = 0; window.__reset(1500, 140); d.Main.player.inp.throttle = 0.6; d.Input.pressed.Space = true; window.__go(0.75); });
await page.evaluate(() => { const d = window.__dbg, fs = d.Main.player.fs, c = d.World.camera;
  d.Cam.update = function () {};
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(fs.q); side.y = 0; side.normalize();
  c.position.copy(fs.pos).addScaledVector(side, 30).add(new THREE.Vector3(0, 3, 0)); c.up.set(0, 1, 0); c.lookAt(fs.pos); });
await snap('ctl_cobra.png');
const cob = await page.evaluate(() => { const fs = window.__dbg.Main.player.fs; return { aoa: Math.round(fs.aoa * 57.3), kt: Math.round(fs.speed * 1.944) }; });
// 바다 추락: 폭발 0.5초 뒤
await page.evaluate(() => { const d = window.__dbg; window.__cu = d.Cam.update; });
await page.evaluate(() => { const d = window.__dbg; window.__reset(120, 230); d.Input.aimEl = -40 * Math.PI / 180; d.Input.updateAimDir();
  for (let i = 0; i < 120 * 6 && !d.Main.player.dead; i++) d.Main.advance(1, 1 / 120);
  window.__go(0.5); });
await page.evaluate(() => { const d = window.__dbg, c = d.World.camera, p = d.Main.player.deadPos;
  c.position.set(p.x + 120, 40, p.z + 120); c.up.set(0, 1, 0); c.lookAt(p.x, 20, p.z); });
await snap('ctl_crash.png');
await page.evaluate(() => window.__go(1.5));
await snap('ctl_crash2.png');
// 일시정지 화면 (다시 시작 뒤)
await page.evaluate(() => { const d = window.__dbg; d.Cam.update = window.__cu; window.__go(3); d.Main.setPaused(true); d.Input.showMenu(true); });
await snap('ctl_pause.png');
console.log('애프터버너 시야각', fov, '/ 코브라 중', JSON.stringify(cob));
console.log(logs.join('\n') || '오류 없음');
await browser.close();
execFileSync('python3', ['-c', `
import sys
from PIL import Image
names = sys.argv[1:]
ims = [Image.open('${ROOT}/shots/' + n) for n in names]
w, h = ims[0].size; s = 0.4; tw, th = int(w * s), int(h * s); cols = 3
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (tw * cols, th * rows), (10, 14, 20))
for i, im in enumerate(ims): sheet.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
sheet.save('${ROOT}/shots/ctl_sheet.png')
`, ...names]);
console.log('ctl_sheet.png 저장');
