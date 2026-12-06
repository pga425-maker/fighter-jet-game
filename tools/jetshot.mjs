// 전투기 모델 점검: 360도 돌려 보기 8장 + 아래에서 본 무장창 열림 + 발사 순서 검사 → shots/jet_*.png, shots/jet_sheet.png
import { open, shot, adv, ROOT } from './lib.mjs';
import { execFileSync } from 'child_process';
const { browser, page, logs } = await open({ W: 960, H: 600 });
await page.evaluate(() => {
  const d = window.__dbg, j = d.Main.player.jet.root;
  d.Main.hold = true; d.Main.syncPlayer = () => {}; d.Cam.update = () => {}; d.Input.showMenu(false); document.getElementById('hud').style.display = 'none';
  d.World.setEnv('day');
  d.World.camera.fov = 34; d.World.camera.updateProjectionMatrix();
  j.position.set(0, 400, 0); j.rotation.set(0, 0, 0);
  window.__orbit = (azDeg, elDeg, r, ty) => {
    const a = azDeg * Math.PI / 180, e = elDeg * Math.PI / 180, c = d.World.camera;
    c.position.set(Math.sin(a) * Math.cos(e) * r, 400 + Math.sin(e) * r, Math.cos(a) * Math.cos(e) * r);
    c.lookAt(0, 400 + (ty || 0), 0);
  };
});
const names = [];
for (let k = 0; k < 8; k++) {
  await page.evaluate((k) => window.__orbit(200 + k * 45, 16, 30, 0), k);
  const n = `jet_turn_${k}.png`; await shot(page, n, 300); names.push(n);
}
// 무장창: 가운데 1발 + 오른쪽 옆 1발을 내보내는 중간(문 다 열리고 미사일이 밀려 내려가는 중)에 멈춘다
const seq = await page.evaluate(() => {
  const d = window.__dbg, J = d.Jet, jet = d.Main.player.jet, rel = [];
  J.release(jet, 9, (jt, s) => rel.push(s.i)); J.release(jet, 12, (jt, s) => rel.push(s.i));
  window.__rel = rel; return jet.seq.length;
});
await adv(page, Math.round(0.36 * 120), 1 / 120);       // 문 열림 (0.35초)
await adv(page, Math.round(0.15 * 120), 1 / 120);       // 밀어내는 중
await page.evaluate(() => window.__orbit(150, -38, 21, -0.6));
await shot(page, 'jet_bay_open.png', 300); names.push('jet_bay_open.png');
await page.evaluate(() => window.__orbit(235, -12, 22, -0.4));
await shot(page, 'jet_bay_side.png', 300); names.push('jet_bay_side.png');
// 끝까지 진행: 분리 → 문 닫힘
await adv(page, 120, 1 / 120);
const r = await page.evaluate(() => {
  const d = window.__dbg, jet = d.Main.player.jet;
  return { released: window.__rel, loaded: jet.slots.filter(s => s.loaded).length, seq: jet.seq.length,
    doors: Object.keys(jet.bays).map(k => k + ':' + jet.bays[k].open.toFixed(2)).join(' '),
    tris: jet.body.geometry.attributes.position.count / 3 };
});
console.log('발사 순서 시작', seq, '건 → 분리된 슬롯', JSON.stringify(r.released), '/ 남은 미사일', r.loaded, '/ 진행 중', r.seq, '/ 문', r.doors, '/ 동체 삼각형', r.tris);
const ext = await page.evaluate(() => { const d = window.__dbg; let n = 0; d.Jet.release(d.Main.player.jet, 0, () => n++); return n; });
console.log('외부 파일론 즉시 분리:', ext === 1 ? 'OK' : 'FAIL');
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
sheet.save('${ROOT}/shots/jet_sheet.png')
`, ...names]);
console.log('jet_sheet.png 저장');
