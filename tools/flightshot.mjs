// 비행 연출 점검: 애프터버너 화염(보통 출력/애프터버너), 급선회 날개 끝 베이퍼 → shots/fl_*.png, shots/fl_sheet.png
import { open, shot, ROOT } from './lib.mjs';
import { execFileSync } from 'child_process';
const { browser, page, logs } = await open({ W: 960, H: 600 });
// n프레임 동안 물리 2걸음 + 화면 동기화 (실제 게임 프레임과 같은 흐름을 손으로 돌린다)
const fly = (frames, setup) => page.evaluate(([frames, setup]) => {
  const d = window.__dbg, M = d.Main, p = M.player;
  Object.assign(p.inp, setup);
  for (let i = 0; i < frames; i++) { M.advance(2, 1 / 120); window.__sync(); d.Fx.update(M.simTime, d.World.camera.position); }
}, [frames, setup]);
await page.evaluate(() => {
  const d = window.__dbg; d.Main.hold = true;
  window.__sync = d.Main.syncPlayer; d.Main.syncPlayer = function () {};   // 게임 화면이 카메라를 덮어쓰지 않게
  window.__cam = d.Cam.update; d.Cam.update = function () {};
  d.Input.active = false; d.Input.showMenu(false); document.getElementById('hud').style.display = 'none';                     // 조종 입력은 이 도구가 p.inp에 직접 넣는다
  d.World.setEnv('sunset');
  d.Flight.place(d.Main.player.fs, 0, 1500, 0, 250 * Math.PI / 180, 240); d.Main.player.fs.thrust = 150000;
});
const view = (az, el, r) => page.evaluate(([az, el, r]) => {
  const d = window.__dbg, fs = d.Main.player.fs, c = d.World.camera;
  const off = new THREE.Vector3(Math.sin(az * Math.PI / 180) * Math.cos(el * Math.PI / 180) * r, Math.sin(el * Math.PI / 180) * r, Math.cos(az * Math.PI / 180) * Math.cos(el * Math.PI / 180) * r).applyQuaternion(fs.q);
  c.position.copy(fs.pos).add(off); c.up.set(0, 1, 0).applyQuaternion(fs.q); c.lookAt(fs.pos);
}, [az, el, r]);
const names = [];
await fly(60, { throttle: 1, ab: false, pitch: 0 });
await view(160, 8, 22); await shot(page, 'fl_mil.png', 200); names.push('fl_mil.png');
await fly(40, { ab: true });
await view(160, 8, 22); await shot(page, 'fl_ab.png', 200); names.push('fl_ab.png');
await view(110, 4, 30); await shot(page, 'fl_ab_side.png', 200); names.push('fl_ab_side.png');
await fly(70, { ab: true, pitch: 1, roll: 0 });
await page.evaluate(() => { const d = window.__dbg; window.__sync(); d.Cam.ready = false; window.__cam(1 / 60, d.Main.player); });   // 게임의 3인칭 카메라
await shot(page, 'fl_pull_chase.png', 200); names.push('fl_pull_chase.png');
await view(200, 25, 34); await shot(page, 'fl_pull_vapor.png', 200); names.push('fl_pull_vapor.png');
const st = await page.evaluate(() => { const fs = window.__dbg.Main.player.fs; return { g: fs.gShow.toFixed(1), kt: Math.round(fs.speed * 1.944), vapor: window.__dbg.Flight.vapor(fs).toFixed(2), ab: fs.abK.toFixed(2) }; });
console.log('급선회 상태', JSON.stringify(st));
console.log(logs.join('\n') || '오류 없음');
await browser.close();
execFileSync('python3', ['-c', `
import sys
from PIL import Image
names = sys.argv[1:]
ims = [Image.open('${ROOT}/shots/' + n) for n in names]
w, h = ims[0].size; s = 0.5; tw, th = int(w * s), int(h * s); cols = 3
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (tw * cols, th * rows), (10, 14, 20))
for i, im in enumerate(ims): sheet.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
sheet.save('${ROOT}/shots/fl_sheet.png')
`, ...names]);
