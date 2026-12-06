// 구름층 점검: 구름 아래·구름 높이·구름 위·노을 역광·야간·구름 속 스크린샷 + 퍼프 수·구름 속 판정 숫자
// 사용: sh tools/mktest.sh && node tools/cloudshot.mjs   → shots/cloud_*.png, shots/cloud_sheet.png
import { execFileSync } from 'child_process';
import { open, shot, ROOT } from './lib.mjs';
let fail = 0;
const { browser, page, logs } = await open();
await page.evaluate(() => { const d = window.__dbg; d.Main.hold = true; d.Main.simTime = 10; d.Cam.update = () => {}; d.Input.showMenu(false); document.getElementById('hud').style.display = 'none'; d.Main.player.jet.root.visible = false; });
// [이름, 시간대, 높이, 해에서 돌린 방위(°), 내려다보는 각(°)]
const views = [['below', 'day', 600, 150, 6], ['level', 'day', 1900, 120, -2], ['above', 'day', 4200, 160, -16],
  ['sunset', 'sunset', 1100, 12, 3], ['night', 'night', 1100, 160, 4], ['farhigh', 'sunset', 9000, 60, -12]];
const names = [];
for (const [name, env, y, dAz, pitch] of views) {
  await page.evaluate(([env, y, dAz, pitch]) => { const W = window.__dbg.World; W.setEnv(env); W.camera.position.set(0, y, 0); W.lookAtSun(dAz, pitch); W.camera.updateMatrixWorld(); }, [env, y, dAz, pitch]);
  await shot(page, `cloud_${name}.png`, 500); names.push(`cloud_${name}.png`);
}
// 구름 속: 가장 큰 퍼프 한가운데에 카메라를 두고, 거기서 퍼프 반지름의 1.5배 바깥까지 물러나며 판정을 잰다
const ins = await page.evaluate(() => {
  const d = window.__dbg, C = d.Clouds, W = d.World, cam = W.camera;
  W.setEnv('day');
  let best = null;
  for (let i = 0; i < C.active; i++) for (const p of C.list[i].puffs) if (!best || p.r > best.p.r) best = { cl: C.list[i], p };
  cam.position.set(0, 0, 0);
  const c = C.wrap(best.cl, cam.position, cam.position.clone());
  const center = c.clone().add(new cam.position.constructor(best.p.x, best.p.y, best.p.z));
  const out = [], V = cam.position.constructor;
  for (const k of [0, 0.3, 0.6, 0.9]) {
    cam.position.copy(center).add(new V(k * best.p.r, 0, 0));
    out.push(['퍼프 가운데+' + k + 'r', +C.measureInside(cam.position).toFixed(2)]);
  }
  // 구름 밑면보다 (가장 큰 퍼프 반지름 절반 + 150m) 아래, 그리고 무리에서 옆으로 3km 떨어진 곳은 0이어야 한다
  let maxR = 0; for (const p of best.cl.puffs) maxR = Math.max(maxR, p.r);
  cam.position.set(c.x, c.y - maxR * 0.5 - 150, c.z); out.push(['밑면 아래', +C.measureInside(cam.position).toFixed(2)]);
  cam.position.set(c.x + best.cl.R + 3000, c.y + 300, c.z); out.push(['3km 옆', +C.measureInside(cam.position).toFixed(2)]);
  cam.position.copy(center).add(new cam.position.constructor(best.p.r * 0.2, 0, 0));
  cam.lookAt(cam.position.x + 1, cam.position.y, cam.position.z);
  return { r: Math.round(best.p.r), out, puffs: C.geo.instanceCount, clusters: C.active };
});
await shot(page, 'cloud_inside.png', 500); names.push('cloud_inside.png');
const cover = await page.evaluate(() => document.getElementById('cfx').style.opacity);
console.log('구름 무리', ins.clusters, '/ 그리는 퍼프', ins.puffs);
console.log('구름 속 판정 (가장 큰 퍼프 반지름 r =', ins.r + 'm):', ins.out.map(a => a[0] + ' ' + a[1]).join(' / '), '/ 화면 덮개', cover);
if (!(ins.out[0][1] > 0.9 && ins.out[4][1] === 0 && ins.out[5][1] === 0 && +cover > 0.5)) { console.log('구름 속 판정이 이상합니다'); fail++; }
const low = await page.evaluate(() => { const M = window.__dbg.Main; M.setQuality('low'); window.__dbg.Clouds.update(10); const n = window.__dbg.Clouds.geo.instanceCount; M.setQuality('high'); return n; });
console.log('저사양 퍼프 수', low);
if (!(low < ins.puffs)) { console.log('저사양에서 구름이 줄지 않습니다'); fail++; }
console.log(logs.join('\n') || '오류 없음');
if (logs.length) fail++;
await browser.close();
execFileSync('python3', ['-c', `
import sys
from PIL import Image
ims = [Image.open('${ROOT}/shots/' + n).convert('RGB') for n in sys.argv[1:]]
w, h = ims[0].size; tw, th = int(w * 0.4), int(h * 0.4); cols = 4
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (tw * cols, th * rows), (10, 14, 20))
for i, im in enumerate(ims): sheet.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
sheet.save('${ROOT}/shots/cloud_sheet.png')
`, ...names]);
console.log('cloud_sheet.png 저장');
process.exit(fail ? 1 : 0);
