// 전술 HUD 점검: 순항, 급선회(블랙아웃), 콕핏, PULL UP·실속 경고, 무장창 열림·외부 무장 레이더 범위 → shots/hud_*.png, shots/hud_sheet.png
// 레이더 탐지 거리 숫자도 함께 출력한다
import { open, shot, ROOT } from './lib.mjs';
import { execFileSync } from 'child_process';
const { browser, page, logs } = await open({ W: 1280, H: 720 });
const names = [];
const snap = async (n) => { await shot(page, n, 400); names.push(n); };
await page.evaluate(() => {
  const d = window.__dbg; d.Main.hold = true; d.Input.locked = true; d.Input.started = true; d.Input.showMenu(false);
  window.__go = (sec) => { const M = d.Main; for (let i = 0; i < sec * 120; i++) { M.advance(1, 1 / 120); if (i % 2 === 0) d.Fx.update(M.simTime, d.World.camera.position); } };
  window.__reset = (alt, spd, env) => { const M = d.Main, p = M.player; if (env) d.World.setEnv(env); M.respawn(); d.Flight.place(p.fs, 0, alt, 0, 200 * Math.PI / 180, spd); p.fs.thrust = 170000; p.inp.throttle = 0.85; d.Input.resetAim(p.fs); d.Input.keys = {}; d.Cam.ready = false; d.Cam.view = 0; d.Hud.black = 0; d.Hud.red = 0; };
  window.__aim = (dAz, el) => { const I = d.Input; I.aimAz += dAz * Math.PI / 180; I.aimEl = el * Math.PI / 180; I.updateAimDir(); };
});
// 1) 노을 순항, 조준 살짝 오른쪽 위
await page.evaluate(() => { window.__reset(1800, 230, 'sunset'); window.__aim(12, 6); window.__go(1.2); });
await snap('hud_cruise.png');
// 2) 주간 급선회 + 애프터버너 4초: 블랙아웃이 차오른다
await page.evaluate(() => { const d = window.__dbg; window.__reset(2500, 260, 'day'); window.__aim(150, 5); d.Input.keys.ShiftLeft = true; window.__go(4); });
await snap('hud_turn.png');
const turn = await page.evaluate(() => { const d = window.__dbg; return { g: d.Main.player.fs.gShow.toFixed(1), black: d.Hud.black.toFixed(2) }; });
// 3) 콕핏 상승
await page.evaluate(() => { const d = window.__dbg; window.__reset(1500, 250, 'day'); window.__aim(0, 25); window.__go(2.5); d.Cam.view = 1; d.Cam.ready = false; });
await snap('hud_cockpit.png');
// 4) 낮게 급강하 → PULL UP
await page.evaluate(() => { window.__reset(900, 240, 'day'); window.__aim(0, -35); window.__go(3.2); window.__dbg.Main.simTime = 0.1; });
await snap('hud_pullup.png');
// 5) 느린 속도 → 실속 경고 (스로틀 0 + 에어브레이크)
await page.evaluate(() => { const d = window.__dbg; window.__reset(3000, 120, 'day'); d.Input.keys.KeyS = true; d.Main.player.inp.throttle = 0; window.__aim(0, 10); window.__go(16); d.Input.keys.KeyS = false; });
await snap('hud_stall.png');
// 6) 무장창 열림: 가운데 무장창 미사일 1발을 내보내는 중 (문 열림) → 레이더 범위가 커진다
const radar = {};
await page.evaluate(() => { window.__reset(2500, 240, 'sunset'); window.__go(0.5); });
radar.loaded8 = await page.evaluate(() => { const d = window.__dbg, st = d.Radar.playerState(d.Main.player), e = d.Radar.envelope(st, 36, []); return { front: +(e[0] / 1000).toFixed(1), side: +(e[9] / 1000).toFixed(1), max: +(Math.max(...e) / 1000).toFixed(1) }; });
await page.evaluate(() => { const d = window.__dbg; d.Jet.release(d.Main.player.jet, 9, null); window.__go(0.45); });
radar.bayOpen = await page.evaluate(() => { const d = window.__dbg, st = d.Radar.playerState(d.Main.player), e = d.Radar.envelope(st, 36, []); return { bay: +st.bay.toFixed(2), front: +(e[0] / 1000).toFixed(1), max: +(Math.max(...e) / 1000).toFixed(1) }; });
await snap('hud_bay.png');
// 7) 외부 무장을 모두 떼면 스텔스: 범위가 확 줄어든다
await page.evaluate(() => { const d = window.__dbg, jet = d.Main.player.jet; for (let i = 0; i < 8; i++) d.Jet.release(jet, i, null); window.__go(2); });
radar.stealth = await page.evaluate(() => { const d = window.__dbg, st = d.Radar.playerState(d.Main.player), e = d.Radar.envelope(st, 36, []); return { stores: st.stores, front: +(e[0] / 1000).toFixed(1), side: +(e[9] / 1000).toFixed(1), rear: +(e[18] / 1000).toFixed(1), max: +(Math.max(...e) / 1000).toFixed(1) }; });
await snap('hud_stealth.png');
radar.bomber = await page.evaluate(() => { const d = window.__dbg, q = new THREE.Quaternion(), R = d.Radar, f = new THREE.Vector3(0, 0, -1), sd = new THREE.Vector3(1, 0, 0);
  return { front: +(R.range(R.rcs('bomber', q, 0, 0, f)) / 1000).toFixed(1), side: +(R.range(R.rcs('bomber', q, 0, 0, sd)) / 1000).toFixed(1) }; });
console.log('급선회', JSON.stringify(turn));
console.log('레이더 탐지 거리(km)', JSON.stringify(radar));
console.log(logs.join('\n') || '오류 없음');
await browser.close();
execFileSync('python3', ['-c', `
import sys
from PIL import Image
names = sys.argv[1:]
ims = [Image.open('${ROOT}/shots/' + n) for n in names]
w, h = ims[0].size; s = 0.5; tw, th = int(w * s), int(h * s); cols = 2
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (tw * cols, th * rows), (10, 14, 20))
for i, im in enumerate(ims): sheet.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
sheet.save('${ROOT}/shots/hud_sheet.png')
`, ...names]);
console.log('hud_sheet.png 저장');
