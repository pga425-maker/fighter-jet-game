// 폭격기 모델 점검: 360도 8장 + 위에서 본 모양 + 폭탄창 열림 + 기관총 → shots/bomber_*.png, shots/bomber_sheet.png
import { open, shot, ROOT } from './lib.mjs';
import { execFileSync } from 'child_process';
const { browser, page, logs } = await open({ W: 960, H: 600 });
const info = await page.evaluate(() => {
  const d = window.__dbg;
  d.Main.hold = true; d.Main.syncPlayer = () => {}; d.Cam.update = () => {}; d.Input.showMenu(false); document.getElementById('hud').style.display = 'none';
  d.Main.player.jet.root.visible = false;
  d.World.setEnv('day');
  d.World.camera.fov = 34; d.World.camera.updateProjectionMatrix();
  const bm = d.Bomber.create();
  bm.root.position.set(0, 400, 0);
  d.World.scene.add(bm.root);
  window.__bm = bm;
  window.__orbit = (azDeg, elDeg, r, tx, ty, tz) => {
    const a = azDeg * Math.PI / 180, e = elDeg * Math.PI / 180, c = d.World.camera;
    tx = tx || 0; ty = ty || 0; tz = tz || 0;
    c.up.set(0, 1, 0);
    if (Math.abs(elDeg) > 85) c.up.set(0, 0, -1);
    c.position.set(tx + Math.sin(a) * Math.cos(e) * r, 400 + ty + Math.sin(e) * r, tz + Math.cos(a) * Math.cos(e) * r);
    c.lookAt(tx, 400 + ty, tz);
  };
  // 크기 확인 (실제 B-2: 날개폭 52.4m, 길이 21.0m)
  const box = new THREE.Box3().setFromObject(bm.body), s = box.getSize(new THREE.Vector3());
  return { span: s.x.toFixed(2), len: s.z.toFixed(2), height: s.y.toFixed(2), tris: bm.body.geometry.attributes.position.count / 3, guns: d.Bomber.GUNS.map(g => g.map(v => v.toFixed(2)).join(',')) };
});
console.log('크기', JSON.stringify(info));
const names = [];
for (let k = 0; k < 8; k++) {
  await page.evaluate((k) => window.__orbit(200 + k * 45, 16, 92), k);
  const n = `bomber_turn_${k}.png`; await shot(page, n, 300); names.push(n);
}
await page.evaluate(() => window.__orbit(0, 89.9, 98));
await shot(page, 'bomber_top.png', 300); names.push('bomber_top.png');
// 폭탄창 열기 (2초 진행)
await page.evaluate(() => { const d = window.__dbg; d.Bomber.setBays(window.__bm, true); for (let i = 0; i < 240; i++) d.Bomber.update(window.__bm, 1 / 120); });
await page.evaluate(() => window.__orbit(160, -34, 40, 0, -1, -0.5));
await shot(page, 'bomber_bay_open.png', 300); names.push('bomber_bay_open.png');
await page.evaluate(() => window.__orbit(215, -8, 15, 9, -0.4, -3.5));
await shot(page, 'bomber_gun.png', 300); names.push('bomber_gun.png');
await page.evaluate(() => window.__orbit(25, 22, 30, 0, 0.8, -4));
await shot(page, 'bomber_cockpit.png', 300); names.push('bomber_cockpit.png');
const r = await page.evaluate(() => {
  const d = window.__dbg, bm = window.__bm;
  const open = bm.bay.open, rot = bm.doors.map(x => (x.rotation.z * 57.3).toFixed(0)).join(',');
  d.Bomber.setBays(bm, false); for (let i = 0; i < 240; i++) d.Bomber.update(bm, 1 / 120);
  return { open: open, doorDeg: rot, closedAfter: bm.bay.open, darkHidden: !bm.bayDark.visible };
});
console.log('폭탄창', JSON.stringify(r));
console.log(logs.join('\n') || '오류 없음');
await browser.close();
execFileSync('python3', ['-c', `
import sys
from PIL import Image
names = sys.argv[1:]
ims = [Image.open('${ROOT}/shots/' + n) for n in names]
w, h = ims[0].size; s = 0.5; tw, th = int(w * s), int(h * s); cols = 4
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (tw * cols, th * rows), (10, 14, 20))
for i, im in enumerate(ims): sheet.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
sheet.save('${ROOT}/shots/bomber_sheet.png')
`, ...names]);
console.log('bomber_sheet.png 저장');
