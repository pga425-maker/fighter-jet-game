// 폭발·타격감·미사일 시점 점검: 폭발 종류별 모양(공중 연기 구름이 오래 남음, 배 연기 기둥, 물기둥), 불붙은 파편,
// 충격파가 음속으로 늦게 도착, 섬광, SPLASH 알림, 배 2차 폭발, 미사일 시점(건너뛰기·따라가기·폭발 보여 주기·돌아오기·다음 미사일), TTI, 다시 시작
// + 스크린샷: 공중 폭발 순간·3초 뒤 연기 구름, 격추 파편, 대함 명중, 바다 물기둥, 대형 표적함 격침, 미사일 시점, SPLASH → shots/fx_*.png, shots/fx_sheet.png
// 사용: sh tools/mktest.sh && node tools/fxtest.mjs
import { execFileSync } from 'child_process';
import { open, shot, ROOT } from './lib.mjs';
let fail = 0;
const check = (name, ok, info) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + name.padEnd(16), JSON.stringify(info)); if (!ok) fail++; };
const { browser, page, logs } = await open();
await page.evaluate(() => {
  const d = window.__dbg, V = d.World.camera.position.constructor;
  window.V = V;
  d.Main.hold = true; d.Input.showMenu(false); d.Input.active = false; d.World.setEnv('day');
  window.__camUpdate = d.Cam.update;
  document.getElementById('toast').style.display = 'none';
  // n번 계산. 효과는 2번마다(60fps처럼), 카메라는 cam이 true면 같이
  window.__run = (n, each, cam) => { for (let i = 0; i < n; i++) { d.Main.advance(1, 1 / 120); if (i % 2 === 0) d.Fx.update(d.Main.simTime, d.World.camera.position); if (cam) d.Cam.update(1 / 120, d.Main.player); if (each && each(i) === true) return i + 1; } return n; };
  window.__clearFx = () => { for (const k in d.Fx.pools) { const P = d.Fx.pools[k]; for (let i = 0; i < P.max; i++) if (P.p[i].alive) { P.p[i].alive = false; P.free.push(i); } } d.Fx.bits.length = 0; d.Cam.quakes.length = 0; d.Cam.quake = 0; d.Hud.flashA = 0; };
  window.__away = () => { let k = 0; for (const t of d.Targets.list) { t.pos.set(150000 + k * 3000, t.pos.y, 150000); k++; } };
  window.__look = (from, at) => { const c = d.World.camera; d.Cam.update = () => {}; c.position.copy(from); c.up.set(0, 1, 0); c.lookAt(at); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert(); };
  window.__live = (P) => P.p.filter(q => q.alive);
});

// 1. 폭발 종류: 공중(짧은 불덩이 + 10초 넘게 남는 검은 연기), 배(위로 솟는 연기 기둥), 바다(높이 솟는 물기둥)
let r = await page.evaluate(() => {
  const d = window.__dbg, F = d.Fx.pools.fire, S = d.Fx.pools.smoke, V = window.V, o = {};
  window.__away(); window.__clearFx();
  d.Fx.explode(new V(0, 3000, -5000), new V(0, 0, -200), 0.6, 'air');
  const fire = window.__live(F), smoke = window.__live(S);
  o.air = { fire: fire.length, fireMaxLife: +Math.max(...fire.filter(q => q.s0 > 1 && q.s0 < 10).map(q => q.life)).toFixed(2), smoke: smoke.length, smokeMinLife: +Math.min(...smoke.map(q => q.life)).toFixed(1), smokeDrift: +Math.max(...smoke.map(q => Math.abs(q.vz))).toFixed(0) };
  window.__run(120 * 8);
  o.air.fireAfter8 = F.count(); o.air.smokeAfter8 = window.__live(S).filter(q => q.life >= 9).length;
  window.__clearFx();
  d.Fx.explode(new V(0, 8, -5000), null, 1.3, 'hit');            // 갑판 높이: 물기둥 없음
  const hs = window.__live(S);
  o.hit = { rising: hs.filter(q => q.rise >= 3).length, waterCol: hs.filter(q => q.vy > 25 && q.grav > 0).length, fireMaxLife: +Math.max(...window.__live(F).map(q => q.life)).toFixed(2) };
  window.__clearFx();
  d.Fx.explode(new V(0, 0.2, -5000), null, 1.3, 'water');
  const ws = window.__live(S);
  o.water = { column: ws.filter(q => q.vy > 25 && Math.hypot(q.vx, q.vz) < q.vy * 0.25).length, maxUp: +Math.max(...ws.map(q => q.vy)).toFixed(0), darkSmoke: ws.filter(q => q.c1[0] < 0.2).length };
  window.__clearFx();
  return o;
});
check('공중 폭발', r.air.fire > 20 && r.air.fireMaxLife < 0.7 && r.air.smokeMinLife >= 9 && r.air.fireAfter8 === 0 && r.air.smokeAfter8 === r.air.smoke && r.air.smokeDrift < 60, r.air);
check('배 명중', r.hit.rising >= 25 && r.hit.waterCol === 0 && r.hit.fireMaxLife > 1.2, r.hit);
check('물기둥', r.water.column > 30 && r.water.maxUp > 70 && r.water.darkSmoke === 0, r.water);

// 2. 파편: 7개가 연기 꼬리를 남기며 떨어진다. 바다에 닿거나 수명이 끝나면 사라진다
r = await page.evaluate(() => {
  const d = window.__dbg, V = window.V, S = d.Fx.pools.smoke;
  window.__clearFx();
  d.Fx.explode(new V(0, 400, -5000), new V(0, 0, -200), 0.9, 'air', { debris: 7 });
  const n0 = d.Fx.bits.length, s0 = S.count();
  let top = 0;
  window.__run(120 * 2.5, () => { for (const b of d.Fx.bits) top = Math.max(top, b.y - 400); });
  const y1 = d.Fx.bits.map(b => b.vy), trail = S.count() - s0;
  window.__run(120 * 5.5);
  return { n0, fallingAt2_5s: y1.filter(v => v < 0).length, maxRise: Math.round(top), trailPuffs: trail, leftAfter8s: d.Fx.bits.length };
});
check('파편', r.n0 === 7 && r.fallingAt2_5s >= r.n0 - 1 && r.maxRise < 60 && r.trailPuffs > 60 && r.leftAfter8s === 0, r);

// 3. 충격파: 686m 밖 폭발 → 섬광은 바로, 흔들림은 2.0초 뒤(음속 343m/s). 가까울수록 세다. 뒤쪽 폭발은 섬광 없음
r = await page.evaluate(() => {
  const d = window.__dbg, V = window.V, c = d.World.camera, p = d.Main.player;
  window.__clearFx();
  d.Flight.place(p.fs, 0, 3000, 0, 0, 230);
  window.__run(2, null, true);
  const fwd = new V(0, 0, -1).applyQuaternion(c.quaternion), at = c.position.clone().addScaledVector(fwd, 686);
  d.Cam.update = () => {};                                    // 카메라를 그 자리에 둔다 (충격파 계산만 따로 돌린다)
  d.Fx.explode(at, null, 1.0, 'air');
  const flash = +d.Hud.flashA.toFixed(3);
  let arrive = -1;
  for (let i = 0; i < 400; i++) { d.Main.advance(1, 1 / 120); window.__camUpdate(1 / 120, p); if (d.Cam.quake > 0 && arrive < 0) arrive = (i + 1) / 120; }
  window.__clearFx();
  d.Cam.update = () => {};                                    // 아래는 카메라를 세워 두고 거리만 바꾼다
  const near = c.position.clone().addScaledVector(fwd, 60);
  d.Fx.explode(near, null, 1.0, 'air'); const ampNear = (d.Cam.quakes[0] || { amp: -1 }).amp;
  window.__clearFx();
  d.Fx.explode(c.position.clone().addScaledVector(fwd, 686), null, 1.0, 'air'); const ampFar = (d.Cam.quakes[0] || { amp: -1 }).amp;
  window.__clearFx();
  d.Fx.explode(c.position.clone().addScaledVector(fwd, -300), null, 1.0, 'air'); const flashBehind = d.Hud.flashA;
  window.__clearFx();
  d.Cam.update = window.__camUpdate;
  return { flash, arriveS: arrive, want: +(686 / 343).toFixed(2), ampNear: +ampNear.toFixed(4), ampFar: +ampFar.toFixed(4), flashBehind };
});
check('충격파 늦게', r.flash > 0 && Math.abs(r.arriveS - r.want) < 0.03 && r.ampNear > r.ampFar * 5 && r.flashBehind === 0, r);

// 4. SPLASH: 드론 격추 / 대함 미사일이 배에 맞음(안 가라앉음) / 배 격침 + 2차 폭발이 몇 초에 걸쳐
r = await page.evaluate(() => {
  const d = window.__dbg, T = d.Targets, W = d.Wep, H = d.Hud, V = window.V, o = {};
  const drone = T.list.find(t => t.kind === 'air' && t.alive), ship = T.list.find(t => t.kind === 'ship' && t.alive);
  T.damage(drone, 999); o.drone = [H.callText, H.callSub];
  H.callT = 0;
  ship.hp = ship.hpMax;
  const m = W.launch('as', T.aimPoint(ship, new V()).add(new V(0, 0, 60)), new V(0, 0, -280), new d.World.camera.quaternion.constructor(), ship, { guide: false });
  m.age = 1;
  window.__run(60, () => !m.alive);
  o.shipHit = [H.callText, H.callSub, ship.alive];
  T.damage(ship, 99999); o.sunk = [H.callText, H.callSub];
  const sec0 = ship.secondary.length;
  window.__run(120 * 1);
  const sec1 = ship.secondary.length;
  window.__run(120 * 2.5);
  o.secondary = [sec0, sec1, ship.secondary.length];
  window.__run(120 * 2.5);
  o.callGone = H.callT === 0;
  return o;
});
check('SPLASH', r.drone[0] === 'SPLASH' && r.drone[1] === 'DRONE DESTROYED' && r.shipHit[0] === 'SPLASH' && r.shipHit[1] === 'SHIP HIT' && r.shipHit[2] &&
  r.sunk[1] === 'SHIP SUNK' && r.callGone, r);
check('2차 폭발', r.secondary[0] === 3 && r.secondary[1] === 2 && r.secondary[2] === 0, r.secondary);

// 5. 미사일 시점: 날아가는 미사일이 없으면 건너뛴다 / 쏘면 미사일 뒤를 따라간다 / 터지면 그 자리에서 1.5초 보여 준다 / 원래 시점으로
//    두 발이면 첫 발이 터진 뒤 둘째 발로 / TTI는 실제 남은 시간과 맞는다
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, M = d.Main, Cm = d.Cam, V = window.V, c = d.World.camera, o = {};
  if (M.player.dead) M.respawn();
  W.reset(); d.Jet.reload(M.player.jet); d.Flight.place(M.player.fs, 0, 3000, 0, 0, 230);
  Cm.view = 0; Cm.next(); Cm.next();
  o.skip = Cm.VIEWS[Cm.view];
  const drone = T.make('air', { x: 0, y: 3000, z: -3000, heading: 1.57, speed: 0, turn: 0 });
  window.__run(150, () => { const P = M.player.fs, to = drone.pos.clone().sub(P.pos).normalize(); P.q.setFromUnitVectors(new V(0, 0, -1), to); P.vel.copy(to).multiplyScalar(230); return W.seek.locked; }, true);
  d.Input.pressed.KeyR = true; window.__run(2, null, true);
  const m = W.flying[0];
  Cm.view = 1; Cm.next();
  o.view = Cm.VIEWS[Cm.view]; o.follows = Cm.msl === m;
  window.__run(60, null, true);
  o.behind = +c.position.distanceTo(m.pos).toFixed(1);
  o.behindDot = +new V().subVectors(m.pos, c.position).normalize().dot(m.vel.clone().normalize()).toFixed(2);
  const tti0 = d.Hud.tti(m), t0 = M.simTime;
  window.__run(120 * 10, () => !m.alive, true);
  o.ttiPred = +tti0.toFixed(2); o.ttiReal = +(M.simTime - t0).toFixed(2);
  const camAt = c.position.clone();
  window.__run(120, null, true);
  o.holdStill = +c.position.distanceTo(camAt).toFixed(2); o.stillMissile = Cm.VIEWS[Cm.view];
  window.__run(60, null, true);
  o.back = Cm.VIEWS[Cm.view];
  // 두 발: 첫 발이 터지면 둘째 발로
  const d2 = T.make('air', { x: 300, y: 3000, z: -6000, heading: 1.57, speed: 0, turn: 0 });
  d.Flight.place(M.player.fs, 0, 3000, 0, 0, 230);
  const a = W.launch('sr', new V(0, 3000, -2900), new V(0, 0, -850), M.player.fs.q, null, { guide: false });
  const b = W.launch('sr', new V(0, 3000, -400), new V(0, 0, -850), M.player.fs.q, d2, {});
  Cm.view = 0; Cm.next(); Cm.next();
  o.secondFollows0 = Cm.msl === b;
  Cm.view = 0; Cm.msl = a; Cm.view = 2; Cm.prevView = 0;
  a.age = 7.9;                                         // 곧 수명이 끝나 터진다
  window.__run(60, null, true);
  window.__run(200, null, true);
  o.switched = Cm.msl === b && Cm.VIEWS[Cm.view] === 'missile';
  // 다시 시작하면 미사일 시점이 풀린다
  M.crash(); M.respawn(); window.__run(2, null, true);
  o.afterRespawn = Cm.VIEWS[Cm.view];
  return o;
});
check('미사일 시점', r.skip === 'chase' && r.view === 'missile' && r.follows && Math.abs(r.behind - 10.4) < 1.5 && r.behindDot > 0.95 &&
  r.holdStill < 0.01 && r.stillMissile === 'missile' && r.back === 'cockpit' && r.switched && r.afterRespawn === 'chase', r);
check('TTI', r.ttiPred > 0 && Math.abs(r.ttiPred - r.ttiReal) / r.ttiReal < 0.15, { pred: r.ttiPred, real: r.ttiReal });

/* ---------- 스크린샷 ---------- */
await page.evaluate(() => { document.getElementById('hud').style.display = 'none'; const d = window.__dbg; d.Main.player.jet.root.visible = false; });
// 공중 폭발: 0.12초 뒤(불덩이) / 3초 뒤(연기 구름). 같은 자리에서 본다
await page.evaluate(() => {
  const d = window.__dbg, V = window.V; window.__clearFx(); window.__away();
  const at = new V(0, 2500, -8000);
  window.__look(new V(28, 2505, -7950), at);
  d.Fx.explode(at, new V(0, 0, -180), 0.65, 'air'); window.__run(14); d.Hud.flashA = 0;
  window.__at = at;
});
await shot(page, 'fx_air.png', 400);
await page.evaluate(() => { window.__run(120 * 3); });
await shot(page, 'fx_cloud.png', 400);
// 격추 파편: 드론이 터지고 1.3초
await page.evaluate(() => {
  const d = window.__dbg, V = window.V, T = d.Targets; window.__clearFx();
  const dr = T.make('air', { x: 0, y: 2000, z: -12000, heading: 1.57, speed: 0, turn: 0 }); dr.vel.set(190, 0, 0);
  window.__look(new V(-160, 2030, -11780), new V(70, 1985, -12000));
  T.damage(dr, 999); window.__run(156);
});
await shot(page, 'fx_debris.png', 400);
// 대함 미사일 명중: 1.2초 뒤 (불덩이·연기 기둥·파편)
await page.evaluate(() => {
  const d = window.__dbg, V = window.V, T = d.Targets; window.__clearFx();
  const s = T.make('ship', { x: 0, y: 0, z: -20000, heading: 1.57, speed: 0 });
  window.__look(new V(-190, 38, -19830), new V(0, 18, -20000));
  d.Fx.explode(T.local(s, 0, 7, 10, new V()), null, 1.3, 'hit', { debris: 4 }); window.__run(144);
  window.__ship = s;
});
await shot(page, 'fx_hit.png', 400);
// 바다 물기둥: 빗나가 바다에 떨어지고 0.9초
await page.evaluate(() => {
  const d = window.__dbg, V = window.V; window.__clearFx();
  window.__look(new V(-220, 25, -24780), new V(0, 35, -25000));
  d.Fx.explode(new V(0, 0.2, -25000), null, 1.3, 'water'); window.__run(108);
});
await shot(page, 'fx_water.png', 400);
// 대형 표적함 격침: 큰 폭발 뒤 2.6초 (2차 폭발이 이어지는 중)
await page.evaluate(() => {
  const d = window.__dbg, V = window.V, T = d.Targets; window.__clearFx();
  const b = T.make('big', { x: 0, y: 0, z: -30000, heading: 1.57, speed: 0 });
  window.__look(new V(-560, 110, -29500), new V(0, 20, -30000));
  T.damage(b, 99999, T.local(b, 0, 12, -30, new V())); window.__run(312);
});
await shot(page, 'fx_sink.png', 400);
// 미사일 시점: 단거리 미사일이 드론을 쫓는 중 (HUD 켬)
await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, M = d.Main, V = window.V; window.__clearFx();
  document.getElementById('hud').style.display = ''; M.player.jet.root.visible = true;
  d.Cam.update = window.__camUpdate;
  if (M.player.dead) M.respawn();
  W.reset(); d.Jet.reload(M.player.jet); d.Flight.place(M.player.fs, 0, 2500, 0, 0, 230);
  const dr = T.make('air', { x: 900, y: 2600, z: -3400, heading: 1.2, speed: 190, turn: 1 / 3000 });
  window.__run(200, () => { const P = M.player.fs, to = dr.pos.clone().sub(P.pos).normalize(); P.q.setFromUnitVectors(new V(0, 0, -1), to); P.vel.copy(to).multiplyScalar(230); return W.seek.locked; }, true);
  d.Input.pressed.KeyR = true; window.__run(2, null, true);
  d.Cam.view = 0; d.Cam.next(); d.Cam.next(); d.Cam.ready = false;
  window.__run(150, null, true);
  window.__mslDrone = dr;
});
await shot(page, 'fx_mslcam.png', 600);
// SPLASH: 3인칭으로 돌아와 격추 알림
await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, M = d.Main;
  window.__run(120 * 6, () => !window.__mslDrone.alive, true);
  window.__run(30, null, true);
  d.Cam.view = 0; d.Cam.ready = false; d.Input.resetAim(M.player.fs); d.Hud.flashA = 0;
});
await shot(page, 'fx_splash.png', 600);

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
sheet.save('${ROOT}/shots/fx_sheet.png')
`, 'fx_air.png', 'fx_cloud.png', 'fx_debris.png', 'fx_hit.png', 'fx_water.png', 'fx_sink.png', 'fx_mslcam.png', 'fx_splash.png']);
console.log('fx_sheet.png 저장');
process.exit(fail ? 1 : 0);
