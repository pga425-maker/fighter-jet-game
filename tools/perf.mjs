// 성능 점검: 높음 / 저사양에서 한 프레임에 드는 시간을 구간별로 잰다 + '자동' 그래픽이 느릴 때 저사양으로 바뀌는지
// 사용: sh tools/mktest.sh && node tools/perf.mjs   → shots/perf_sheet.png (높음 / 저사양 / 자동 전환 알림)
// 주의: 테스트 브라우저는 그래픽 카드 없이 CPU로 그리기(swiftshader) 때문에 '3D 그리기' 숫자는 실제 기기보다 훨씬 크다.
//       실제 fps가 아니라 높음과 저사양의 차이(몇 배 가벼워지는지)를 보는 용도다. JS 계산 시간은 실제와 비슷하다
import { execFileSync } from 'child_process';
import { open, shot, ROOT } from './lib.mjs';
let fail = 0;
const bench = (page) => page.evaluate(() => {
  const d = window.__dbg, M = d.Main, W = d.World, gl = W.renderer.getContext();
  M.hold = true;
  // 픽셀 하나를 읽으면 GPU가 앞의 그리기를 다 끝낼 때까지 기다린다 (gl.finish는 크롬에서 기다려 주지 않는다)
  const px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const ms = (fn, n, each) => { fn(); sync(); const t = performance.now(); for (let i = 0; i < n; i++) { fn(); if (each) sync(); } sync(); return (performance.now() - t) / n; };
  // 앞 측정에서 남은 폭발 파티클을 비운다
  for (const k in d.Fx.pools) { const P = d.Fx.pools[k]; P.free.length = 0; for (let i = 0; i < P.max; i++) { P.p[i].alive = false; P.free.push(i); P.colArr[i * 4 + 3] = 0; } P.dirty = true; }
  d.Fx.update(M.simTime, W.camera.position);
  const p = M.player;
  const r = {};
  // 게임 계산: 60fps면 한 프레임에 1/120초 계산이 두 번
  r.sim = ms(() => { M.update(d.CONFIG.sim.step); M.update(d.CONFIG.sim.step); }, 60);
  r.hud = ms(() => d.Hud.update(1 / 60, p), 60);
  r.view = ms(() => { M.syncPlayer(); d.Cam.update(1 / 60, p); d.Fx.update(M.simTime, W.camera.position); W.update(M.simTime); }, 60);
  r.draw = ms(() => W.render(), 12, true);
  // 폭발 파티클이 가득할 때
  d.Fx.explode(p.fs.pos.clone().addScaledVector(new d.THREE_V(0, 0, -1).applyQuaternion(p.fs.q), 120), null, 1.4);
  r.fxN = d.Fx.pools.fire.count() + d.Fx.pools.smoke.count();
  r.fxUpd = ms(() => d.Fx.update(M.simTime += 1 / 600, W.camera.position), 30);
  r.drawFx = ms(() => W.render(), 12, true);
  r.px = W.renderer.domElement.width + 'x' + W.renderer.domElement.height;
  r.hudPx = d.Hud.cv.width + 'x' + d.Hud.cv.height;
  r.sea = W.sea.geometry.index.count / 3;
  r.rip = W.sea.material.uniforms.uRipN.value;
  M.hold = false;
  return r;
});
const f = (x) => x.toFixed(2).padStart(7);
for (const dpr of [1, 2]) {
  const { browser, page, logs } = await open({ dpr });
  await page.evaluate(() => { window.__dbg.THREE_V = window.__dbg.World.camera.position.constructor; window.__dbg.Input.showMenu(false); });
  const res = {};
  for (const q of ['high', 'low']) {
    await page.evaluate(q => { const M = window.__dbg.Main; M.setQuality(q); M.respawn(); }, q);
    await page.waitForTimeout(300);
    res[q] = await bench(page);
    await shot(page, `perf_${q}_dpr${dpr}.png`, 200);
  }
  console.log(`\n[화면 1280x720, 기기 배율 ${dpr}]          높음      저사양   (ms, 한 프레임)`);
  const row = (name, k) => console.log(name.padEnd(28), f(res.high[k]), f(res.low[k]));
  row('게임 계산 (1/120초 x2)', 'sim'); row('HUD 그리기', 'hud'); row('카메라·효과·바다 준비', 'view');
  row('3D 그리기 (CPU 그래픽)', 'draw'); row('3D 그리기 + 폭발', 'drawFx'); row('폭발 파티클 갱신', 'fxUpd');
  console.log('그리는 해상도'.padEnd(28), res.high.px.padStart(9), res.low.px.padStart(9));
  console.log('HUD 해상도'.padEnd(28), res.high.hudPx.padStart(9), res.low.hudPx.padStart(9));
  console.log('바다 삼각형 / 잔물결'.padEnd(28), (res.high.sea + '/' + res.high.rip).padStart(9), (res.low.sea + '/' + res.low.rip).padStart(9));
  console.log('폭발 파티클 수'.padEnd(28), String(res.high.fxN).padStart(9), String(res.low.fxN).padStart(9));
  console.log('저사양이 3D 그리기에서', (res.high.draw / res.low.draw).toFixed(1) + '배 가볍다');
  if (!(res.low.draw < res.high.draw)) { console.log('저사양이 더 가볍지 않습니다'); fail++; }
  if (logs.length) { console.log(logs.join('\n')); fail++; }
  await browser.close();
}
// '자동' 그래픽: 테스트 브라우저는 느리므로(약 10fps) 7초쯤 지나면 저사양으로 바뀌고 알림이 떠야 한다
{
  const { browser, page, logs } = await open({ quality: 'auto' });
  const before = await page.evaluate(() => window.__dbg.Main.low);
  await page.waitForTimeout(9000);
  const r = await page.evaluate(() => { const M = window.__dbg.Main; return { low: M.low, fps: M.perf.fps.toFixed(1), toast: document.getElementById('toast').textContent, shown: !document.getElementById('toast').classList.contains('off'), btn: document.getElementById('gfx-btn').textContent }; });
  await shot(page, 'perf_auto.png', 0);
  console.log('\n[자동 그래픽] 처음 저사양:', before, '→ 9초 뒤 저사양:', r.low, '/ 잰 fps', r.fps, '/ 알림', r.shown ? '"' + r.toast + '"' : '없음', '/ 버튼', '"' + r.btn + '"');
  if (before || !r.low || !r.shown) { console.log('자동 전환이 안 됐습니다'); fail++; }
  // 버튼으로 자동 → 높음 → 낮음 → 자동
  const seq = await page.evaluate(() => { const out = []; for (let i = 0; i < 3; i++) { document.getElementById('gfx-btn').click(); out.push(window.__dbg.Main.quality + ':' + window.__dbg.Main.low); } return out; });
  console.log('그래픽 버튼 3번 누름:', seq.join(' → '));
  if (seq.join() !== 'high:false,low:true,auto:false') { console.log('버튼 순서가 다릅니다'); fail++; }
  if (logs.length) { console.log(logs.join('\n')); fail++; }
  await browser.close();
}
execFileSync('python3', ['-c', `
import sys
from PIL import Image
ims = [Image.open('${ROOT}/shots/' + n).convert('RGB') for n in sys.argv[1:]]
w, h = ims[0].size; tw, th = int(w * 0.5), int(h * 0.5)
sheet = Image.new('RGB', (tw * len(ims), th), (10, 14, 20))
for i, im in enumerate(ims): sheet.paste(im.resize((tw, th)), (i * tw, 0))
sheet.save('${ROOT}/shots/perf_sheet.png')
`, 'perf_high_dpr1.png', 'perf_low_dpr1.png', 'perf_auto.png']);
console.log('perf_sheet.png 저장');
process.exit(fail ? 1 : 0);
