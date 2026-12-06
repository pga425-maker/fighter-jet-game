// 연습 표적 점검: 무리 구성, 드론 비행(속도·경사각), 배 이동, 피격 판정, 연기·격추·격침, 다음 무리·미사일 다시 채움, 충돌
// + 스크린샷: 드론·표적함·대형 표적함 가까이, HUD 표적 표시, 격침 중인 배 → shots/tgt_*.png, shots/tgt_sheet.png
// 사용: sh tools/mktest.sh && node tools/targettest.mjs
import { execFileSync } from 'child_process';
import { open, shot, ROOT } from './lib.mjs';
let fail = 0;
const check = (name, ok, info) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + name.padEnd(18), JSON.stringify(info)); if (!ok) fail++; };
const { browser, page, logs } = await open();
await page.evaluate(() => { const d = window.__dbg; d.Main.hold = true; d.Input.showMenu(false); d.Input.active = false; d.World.setEnv('day'); window.__camUpdate = d.Cam.update; });

// 1. 첫 무리 구성
let r = await page.evaluate(() => { const T = window.__dbg.Targets, n = {}; for (const t of T.list) n[t.kind] = (n[t.kind] || 0) + 1; return { wave: T.wave, n }; });
check('첫 무리', r.wave === 1 && r.n.air === 3 && r.n.ship === 2 && r.n.big === 1, r);

// 2. 드론 비행: 5초 뒤 속도·경사각(tanφ = ωV/g)·높이 / 배 속도
r = await page.evaluate(() => {
  const d = window.__dbg, T = d.Targets, M = d.Main;
  const drone = T.list.find(t => t.kind === 'air'), ship = T.list.find(t => t.kind === 'ship');
  const s0 = ship.pos.clone(), h0 = drone.heading;
  M.advance(600, 1 / 120);
  const w = (drone.heading - h0) / 5, want = Math.atan(Math.abs(w) * drone.speed / 9.81);
  return { speed: +drone.vel.length().toFixed(0), bankDeg: +(Math.abs(drone.bank) * 57.3).toFixed(1), wantDeg: +(want * 57.3).toFixed(1),
    alt: +drone.pos.y.toFixed(0), shipSpeed: +(ship.pos.distanceTo(s0) / 5).toFixed(1) };
});
check('드론 비행', r.speed > 165 && r.speed < 240 && Math.abs(r.bankDeg - r.wantDeg) < 6 && r.alt > 300, r);
check('배 이동', Math.abs(r.shipSpeed - 9) < 1, { shipSpeed: r.shipSpeed });

// 3. 피격 판정: 드론 한가운데를 지나는 선분 / 15m 옆 / 표적함 함교를 지나는 선분
r = await page.evaluate(() => {
  const d = window.__dbg, T = d.Targets, V = d.World.camera.position.constructor;
  const drone = T.list.find(t => t.kind === 'air'), ship = T.list.find(t => t.kind === 'ship');
  const thru = (p, off) => T.hit(p.clone().add(new V(-50, off, 0)), p.clone().add(new V(50, off, 0)));
  const bridge = T.local(ship, 0, 10, -8, new V());
  return { center: thru(drone.pos, 0) === drone, miss15: thru(drone.pos, 15), bridge: thru(bridge, 0) === ship };
});
check('피격 판정', r.center && r.miss15 === null && r.bridge, r);

// 4. 피해: 드론 절반 → 연기, 0 → 폭발하고 사라짐
r = await page.evaluate(() => {
  const d = window.__dbg, T = d.Targets, M = d.Main, drone = T.list.find(t => t.kind === 'air');
  const sm0 = d.Fx.pools.smoke.count();
  T.damage(drone, drone.hpMax * 0.6);
  M.advance(120, 1 / 120);
  const smoke = d.Fx.pools.smoke.count() - sm0;
  const fire0 = d.Fx.pools.fire.count();
  const killed = T.damage(drone, 1000);
  const fire = d.Fx.pools.fire.count() - fire0;
  M.advance(2, 1 / 120);
  return { smokeAdded: smoke, killed, fireAdded: fire, removed: !T.list.includes(drone), kills: T.kills };
});
check('드론 격추', r.smokeAdded > 5 && r.killed && r.fireAdded > 20 && r.removed && r.kills === 1, r);

// 5. 표적함 격침: 8초 뒤 가라앉는 중(기울고 물 아래로), 16초 뒤 사라짐
await page.evaluate(() => { const d = window.__dbg, T = d.Targets, ship = T.list.find(t => t.kind === 'ship'); window.__ship = ship; T.damage(ship, ship.hpMax * 0.7); });
// 격침 3초 뒤(불타며 기울기 시작)를 비춘다. 연기가 배를 다 덮기 전
await page.evaluate(() => { const d = window.__dbg, s = window.__ship, c = d.World.camera; document.getElementById('toast').style.display = 'none';
  d.Targets.damage(s, 99999); for (let i = 0; i < 360; i++) { d.Main.advance(1, 1 / 120); if (i % 2 === 0) d.Fx.update(d.Main.simTime, c.position); }
  d.Cam.update = () => {}; c.position.set(s.pos.x + 160, 40, s.pos.z + 160); c.up.set(0, 1, 0); c.lookAt(s.pos.x, 8, s.pos.z); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert(); });
await shot(page, 'tgt_sinking.png', 400);
r = await page.evaluate(() => { const d = window.__dbg, T = d.Targets; d.Main.advance(600, 1 / 120); const s = window.__ship; return { y: +s.pos.y.toFixed(1), rollDeg: +(s.bank * 57.3).toFixed(1), still: T.list.includes(s) }; });
check('배 가라앉는 중', r.y < -4 && Math.abs(r.rollDeg) > 5 && r.still, r);
r = await page.evaluate(() => { const d = window.__dbg, T = d.Targets; d.Main.advance(1000, 1 / 120); return { removed: !T.list.includes(window.__ship) }; });
check('배 사라짐', r.removed, r);

// 6. 나머지를 다 잡으면 5초 뒤 다음 무리(드론 4대) + 미사일 다시 채움
r = await page.evaluate(() => {
  const d = window.__dbg, T = d.Targets, M = d.Main, jet = M.player.jet;
  jet.slots[0].loaded = false; jet.slots[0].mesh.visible = false;
  for (const t of T.list.slice()) T.damage(t, 99999);
  M.advance(120 * 3, 1 / 120);
  const waiting = T.nextWaveT;
  M.advance(120 * 3, 1 / 120);
  const n = {}; for (const t of T.list) if (t.alive) n[t.kind] = (n[t.kind] || 0) + 1;
  return { waitingAt3s: +waiting.toFixed(1), wave: T.wave, n, reloaded: jet.slots[0].loaded, toast: document.getElementById('toast').textContent };
});
check('다음 무리', r.wave === 2 && r.n.air === 4 && r.n.ship === 2 && r.n.big === 1 && r.reloaded && r.waitingAt3s > 0, r);

// 7. 충돌: 내 기체를 대형 표적함 갑판 높이에 두면 추락
r = await page.evaluate(() => {
  const d = window.__dbg, T = d.Targets, M = d.Main, p = M.player, big = T.list.find(t => t.kind === 'big' && t.alive);
  const at = T.local(big, 0, 17, 0, big.pos.clone());
  if (p.dead) M.respawn();
  d.Flight.place(p.fs, at.x, at.y, at.z, 0, 150);
  const hitNow = T.collide(p.fs.pos, d.CONFIG.targets.bodyR);
  M.advance(2, 1 / 120);
  const dead = p.dead;
  M.respawn();
  return { dead, hitNow };
});
check('표적 충돌', r.dead, r);

// 스크린샷: 표적마다 가까이 (HUD 숨김)
await page.evaluate(() => { document.getElementById('hud').style.display = 'none'; window.__dbg.Main.player.jet.root.visible = false; });
const close = async (kind, dist, up, side, name) => {
  await page.evaluate(([kind, dist, up, side]) => {
    const d = window.__dbg, t = d.Targets.list.find(x => x.kind === kind && x.alive), c = d.World.camera, V = c.position.constructor;
    const p = d.Targets.local(t, side * dist, up, -dist * 0.55, new V());
    c.position.copy(p); c.up.set(0, 1, 0); c.lookAt(t.pos.x, t.pos.y + up * 0.25, t.pos.z); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  }, [kind, dist, up, side]);
  await shot(page, name, 400);
};
await close('air', 14, 4, 1, 'tgt_drone.png');
await close('ship', 120, 30, 1, 'tgt_ship.png');
await close('big', 260, 70, -1, 'tgt_big.png');
// HUD: 내 기체 뒤 3인칭, 표적 쪽을 본다
await page.evaluate(() => {
  const d = window.__dbg, M = d.Main, p = M.player, t = d.Targets.list.find(x => x.kind === 'ship');
  document.getElementById('hud').style.display = ''; p.jet.root.visible = true;
  const dir = t.pos.clone().sub(p.fs.pos); const hd = Math.atan2(dir.x, -dir.z) - 0.25;
  d.Flight.place(p.fs, p.fs.pos.x, 900, p.fs.pos.z, hd, 230);
  d.Input.resetAim(p.fs); d.Cam.update = window.__camUpdate; d.Cam.ready = false;
});
await shot(page, 'tgt_hud.png', 800);
console.log(logs.join('\n') || '오류 없음');
if (logs.length) fail++;
await browser.close();
execFileSync('python3', ['-c', `
import sys
from PIL import Image
ims = [Image.open('${ROOT}/shots/' + n).convert('RGB') for n in sys.argv[1:]]
w, h = ims[0].size; tw, th = int(w * 0.5), int(h * 0.5); cols = 3
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (tw * cols, th * rows), (10, 14, 20))
for i, im in enumerate(ims): sheet.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
sheet.save('${ROOT}/shots/tgt_sheet.png')
`, 'tgt_drone.png', 'tgt_ship.png', 'tgt_big.png', 'tgt_hud.png', 'tgt_sinking.png']);
console.log('tgt_sheet.png 저장');
process.exit(fail ? 1 : 0);
