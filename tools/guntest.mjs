// 기관총 점검: 연사 속도·예광탄 비율·좌우 번갈아, 두 탄줄 수렴, 과열(약 8초)·4초 사격 불가, 식기, 리드 조준 계산과 실제 명중,
// 드론 격추, 바다 물보라, 표적함 피해, 다시 시작하면 초기화
// + 스크린샷: 쏘는 장면(예광탄·리드 조준원), 총구 가까이, 표적함 사격, 과열 HUD, 물보라 → shots/gun_*.png, shots/gun_sheet.png
// 사용: sh tools/mktest.sh && node tools/guntest.mjs
import { execFileSync } from 'child_process';
import { open, shot, ROOT } from './lib.mjs';
let fail = 0;
const check = (name, ok, info) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + name.padEnd(16), JSON.stringify(info)); if (!ok) fail++; };
const { browser, page, logs } = await open();
await page.evaluate(() => {
  const d = window.__dbg, V = d.World.camera.position.constructor;
  d.Main.hold = true; d.Input.showMenu(false); d.Input.active = false; d.World.setEnv('day');
  window.__camUpdate = d.Cam.update;
  document.getElementById('toast').style.display = 'none';
  // n번 계산 + 효과도 같이 진행
  window.__run = (n) => { for (let i = 0; i < n; i++) { d.Main.advance(1, 1 / 120); if (i % 2 === 0) d.Fx.update(d.Main.simTime, d.World.camera.position); } };
  // 다른 표적은 멀리 치운다 (keep만 남긴다)
  window.__clear = (keep) => { let k = 0; for (const t of d.Targets.list) if (!keep.includes(t)) { t.pos.set(90000 + k * 3000, t.pos.y, 90000); k++; } };
  // 내 기체를 dir 방향으로 speed로 날게 둔다 (조종 입력 없이 직선)
  window.__point = (dir, speed) => {
    const fs = d.Main.player.fs;
    fs.q.setFromUnitVectors(new V(0, 0, -1), dir.clone().normalize());
    fs.vel.copy(dir).normalize().multiplyScalar(speed); fs.speed = speed; fs.rate.set(0, 0, 0);
  };
  // 리드 방향으로 기수를 맞춘다 (기체 속도가 바뀌면 리드도 바뀌므로 몇 번 되풀이)
  window.__lead = (speed) => { const fs = d.Main.player.fs; for (let k = 0; k < 4; k++) { d.Wep.aim(fs); if (!d.Wep.lead.on) return false; window.__point(d.Wep.lead.dir, speed); } return true; };
});

// 1. 연사: 1초 동안 쏜 탄 수, 예광탄 비율, 좌우 번갈아
let r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, p = d.Main.player, fs = p.fs;
  d.Flight.place(fs, 0, 3000, 0, 0, 230);
  const s0 = W.shots; d.Input.fire = true;
  let right = 0, left = 0;
  const q = fs.q.clone().invert(), V = fs.pos.constructor;
  for (let i = 0; i < 120; i++) {
    const before = W.shots;
    d.Main.advance(1, 1 / 120);
    if (W.shots > before) {
      // 방금 쏜 탄: 나이가 가장 적은 탄의 처음 위치 쪽 (몸체 좌표 x 부호)
      let b = null; for (const x of W.bullets) if (x.alive && (!b || x.age < b.age)) b = x;
      const loc = new V().copy(b.prev).sub(fs.pos).applyQuaternion(q);
      if (loc.x > 0) right++; else left++;
    }
  }
  d.Input.fire = false;
  const tracers = W.bullets.filter(b => b.alive && b.tracer).length, alive = W.bullets.filter(b => b.alive).length;
  return { shots: W.shots - s0, alive, tracers, right, left, heat: +W.heat.toFixed(3) };
});
check('연사·예광탄', r.shots >= 59 && r.shots <= 62 && Math.abs(r.tracers - r.alive / 5) <= 1 && Math.abs(r.right - r.left) <= 1 && Math.abs(r.heat - 1 / 8) < 0.01, r);

// 2. 수렴: 흩어짐 없이 좌우 한 발씩 → 기체 기준 600m 앞에서 두 탄의 거리
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, G = d.CONFIG.gun, p = d.Main.player, fs = p.fs, V = fs.pos.constructor;
  W.reset(); const sp = G.spread; G.spread = 0;
  d.Flight.place(fs, 0, 3000, 0, 0.7, 230);
  W.side = 0; W.fire(p); W.fire(p); G.spread = sp;
  const a = W.bullets.filter(b => b.alive);
  const fwd = new V(0, 0, -1).applyQuaternion(fs.q), rel = (b, t) => b.p.clone().sub(fs.pos).addScaledVector(fs.vel, -t);
  let t = 0, best = null;
  for (let i = 0; i < 240; i++) {
    for (const b of a) { b.p.addScaledVector(b.v, 1 / 120); }   // 중력은 두 탄에 똑같아 거리에 영향이 없으므로 빼고 직선으로
    t += 1 / 120;
    const along = rel(a[0], t).dot(fwd);
    if (along >= 600) { best = { along: +along.toFixed(0), gap: +a[0].p.distanceTo(a[1].p).toFixed(2) }; break; }
  }
  W.reset();
  return best;
});
check('두 탄줄 수렴', r && r.gap < 0.6, r);

// 3. 과열: 계속 쏘면 약 8초 뒤 잠김 → 4초 동안 안 나감 → 다시 쏠 수 있음
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, fs = d.Main.player.fs;
  W.reset(); d.Flight.place(fs, 0, 3000, 0, 0, 230);
  d.Input.fire = true;
  let t = 0;
  while (W.lock <= 0 && t < 20) { d.Main.advance(1, 1 / 120); t += 1 / 120; d.Flight.place(fs, 0, 3000, 0, 0, 230); }
  const lockAt = t, s0 = W.shots;
  let lockedFor = 0;
  while (W.lock > 0 && lockedFor < 10) { d.Main.advance(1, 1 / 120); lockedFor += 1 / 120; d.Flight.place(fs, 0, 3000, 0, 0, 230); }
  const shotsDuringLock = W.shots - s0, heatAfter = W.heat;
  d.Main.advance(12, 1 / 120);
  const again = W.shots - s0;
  d.Input.fire = false;
  return { lockAt: +lockAt.toFixed(2), lockedFor: +lockedFor.toFixed(2), shotsDuringLock, heatAfter: +heatAfter.toFixed(3), firesAgain: again };
});
check('과열·4초 잠김', Math.abs(r.lockAt - 8) < 0.05 && Math.abs(r.lockedFor - 4) < 0.05 && r.shotsDuringLock === 0 && r.heatAfter === 0 && r.firesAgain > 0, r);

// 4. 식기: 4초 쏘면 열 50% → 손 떼고 1초에 30%, 2.5초에 0%
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, fs = d.Main.player.fs;
  W.reset(); d.Flight.place(fs, 0, 3000, 0, 0, 230);
  d.Input.fire = true; d.Main.advance(480, 1 / 120); const h4 = W.heat;
  d.Input.fire = false; d.Main.advance(120, 1 / 120); const h1 = W.heat; d.Main.advance(180, 1 / 120); const h25 = W.heat;
  return { after4s: +h4.toFixed(3), cool1s: +h1.toFixed(3), cool25s: +h25.toFixed(3) };
});
check('식기', Math.abs(r.after4s - 0.5) < 0.01 && Math.abs(r.cool1s - 0.3) < 0.01 && r.cool25s === 0, r);

// 5. 리드 조준: 옆으로 지나가는 드론(직선 200m/s), 800m. 리드 방향으로 쏘면 맞고, 드론을 바로 겨누면 빗나간다
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, p = d.Main.player, fs = p.fs, G = d.CONFIG.gun, V = fs.pos.constructor;
  W.reset();
  const drone = T.list.find(t => t.kind === 'air' && t.alive); window.__drone = drone;
  window.__clear([drone]);
  const setup = () => {
    d.Flight.place(fs, 0, 2000, 0, 0, 220);
    drone.turn = 0; drone.heading = Math.PI / 2; drone.speed = 200; drone.alt = 2000; drone.phase = 0;
    drone.pos.set(-60, 2000, -800); drone.vel.set(200, 0, 0); drone.hp = 1e9; drone.hpMax = 1e9;
  };
  // 리드 계산이 운동 방정식을 만족하는지 (탄 위치 = 표적 위치)
  setup(); window.__lead(220);
  const L = W.lead, t = L.tof;
  const bullet = fs.pos.clone().addScaledVector(fs.vel, t).addScaledVector(L.dir, G.speed * t); bullet.y -= 0.5 * 9.81 * t * t;
  const target = drone.pos.clone().addScaledVector(drone.vel, t);
  const resid = bullet.distanceTo(target);
  // 실제로 쏘기: 기체는 직선으로 날고, 4계산마다 다시 리드에 맞추며 30발
  const burst = (useLead) => {
    setup(); const h0 = W.hits; G.spread = 0;
    for (let i = 0; i < 240; i++) {
      if (i % 4 === 0 && i < 120) {
        if (useLead) window.__lead(220); else window.__point(drone.pos.clone().sub(fs.pos), 220);
        W.fire(p);
      }
      fs.pos.addScaledVector(fs.vel, 1 / 120);
      T.flyDrone(drone, 1 / 120);
      W.move(1 / 120);
    }
    G.spread = 0.003;
    return W.hits - h0;
  };
  const hitLead = burst(true), hitDirect = burst(false);
  return { tofS: +t.toFixed(3), residM: +resid.toFixed(3), leadDeg: +(Math.acos(L.dir.dot(drone.pos.clone().sub(fs.pos).normalize())) * 57.3).toFixed(1), hitLead, hitDirect };
});
check('리드 조준', r.residM < 0.3 && r.hitLead >= 24 && r.hitDirect === 0, r);

// 6. 드론 격추: 리드에 맞춰 쏘기(흩어짐 있음)
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, p = d.Main.player, fs = p.fs, drone = window.__drone;
  d.Flight.place(fs, 0, 2000, 0, 0, 220);
  drone.hp = drone.hpMax = 60; drone.pos.set(-60, 2000, -700); drone.vel.set(200, 0, 0);
  const k0 = T.kills, f0 = d.Fx.pools.fire.count();
  let t = 0;
  for (let i = 0; i < 360 && drone.alive; i++) {
    if (i % 2 === 0) window.__lead(220);
    d.Input.fire = true; W.step(1 / 120, p); t += 1 / 120;
    fs.pos.addScaledVector(fs.vel, 1 / 120); T.flyDrone(drone, 1 / 120);
  }
  d.Input.fire = false;
  return { killed: !drone.alive, timeS: +t.toFixed(2), kills: T.kills - k0, sparks: d.Fx.pools.fire.count() - f0 };
});
check('드론 격추', r.killed && r.timeS < 1.5 && r.kills === 1 && r.sparks > 20, r);

// 7. 바다 물보라: 아래로 쏘면 물보라가 생긴다
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, p = d.Main.player, fs = p.fs, V = fs.pos.constructor;
  W.reset(); window.__clear([]);
  d.Flight.place(fs, 0, 400, 0, 0, 200); window.__point(new V(0, -0.6, -1), 200);
  const s0 = d.Fx.pools.smoke.count(), h0 = W.hits;
  d.Input.fire = true; for (let i = 0; i < 30; i++) { W.step(1 / 120, p); fs.pos.addScaledVector(fs.vel, 1 / 120); }
  d.Input.fire = false; for (let i = 0; i < 120; i++) W.step(1 / 120, p);
  return { splash: d.Fx.pools.smoke.count() - s0, hits: W.hits - h0 };
});
check('바다 물보라', r.splash >= 30 && r.hits === 0, r);

// 8. 표적함: 500m에서 1초 쏘면 체력이 준다 (한 발 8)
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, p = d.Main.player, fs = p.fs, V = fs.pos.constructor;
  W.reset();
  const ship = T.list.find(t => t.kind === 'ship' && t.alive); window.__ship = ship;
  const at = T.local(ship, 0, 6, 0, new V());
  d.Flight.place(fs, at.x + 400, 300, at.z + 300, 0, 180); window.__point(at.clone().sub(fs.pos), 180);
  const hp0 = ship.hp, h0 = W.hits;
  d.Input.fire = true;
  for (let i = 0; i < 120; i++) { if (i % 4 === 0) { window.__lead(180); } W.step(1 / 120, p); fs.pos.addScaledVector(fs.vel, 1 / 120); }
  d.Input.fire = false; for (let i = 0; i < 120; i++) W.step(1 / 120, p);
  return { hits: W.hits - h0, hpLost: hp0 - ship.hp, alive: ship.alive };
});
check('표적함 피해', r.hits > 30 && r.hpLost === r.hits * 8 && r.alive, r);

// 9. 다시 시작: 열·날아가던 탄이 지워진다
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, p = d.Main.player;
  W.reset(); d.Flight.place(p.fs, 0, 3000, 0, 0, 230);
  d.Input.fire = true; d.Main.advance(240, 1 / 120); d.Input.fire = false;
  const before = { heat: +W.heat.toFixed(2), alive: W.bullets.filter(b => b.alive).length };
  d.Main.respawn();
  return { before, heat: W.heat, alive: W.bullets.filter(b => b.alive).length };
});
check('다시 시작 초기화', r.before.heat > 0.2 && r.before.alive > 0 && r.heat === 0 && r.alive === 0, r);

// ---------- 스크린샷 ----------
// ① 드론을 쫓으며 쏘는 장면 (3인칭, HUD 리드 조준원·예광탄)
await page.evaluate(() => {
  const d = window.__dbg, T = d.Targets, p = d.Main.player, fs = p.fs, drone = window.__drone && window.__drone.alive ? window.__drone : T.list.find(t => t.kind === 'air' && t.alive);
  d.Cam.update = window.__camUpdate; d.Cam.ready = false;
  drone.hp = drone.hpMax = 1e9; drone.turn = 0.00012; drone.heading = 0.4; drone.speed = 190; drone.alt = 1500; drone.pos.set(180, 1500, -650); drone.vel.set(0, 0, 0);
  window.__clear([drone]);
  d.Flight.place(fs, 0, 1480, 0, 0.1, 210); fs.thrust = d.CONFIG.flight.thrustMil * 0.8;
  for (let i = 0; i < 110; i++) { if (i % 3 === 0) window.__lead(210); d.Input.fire = i > 10; window.__run(1); }
  d.Input.resetAim(fs);
});
await shot(page, 'gun_fire.png', 600);
// ② 총구 가까이: 오른쪽 앞에서 날개 뿌리를 본다 (쏘는 중)
await page.evaluate(() => {
  const d = window.__dbg, p = d.Main.player, fs = p.fs, c = d.World.camera;
  document.getElementById('hud').style.display = 'none';
  d.Input.fire = true; window.__run(3);
  d.Main.syncPlayer();
  d.Cam.update = () => {};
  const eye = p.jet.root.localToWorld(new fs.pos.constructor(4.5, 1.6, -7.5)), at = p.jet.root.localToWorld(new fs.pos.constructor(1.2, 0, -2.4));
  c.position.copy(eye); c.up.set(0, 1, 0).applyQuaternion(fs.q); c.lookAt(at); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  d.Wep.draw(c.position);
});
await shot(page, 'gun_muzzle.png', 500);
// ③ 표적함 사격: 옆에서 본 탄착 불티
await page.evaluate(() => {
  const d = window.__dbg, T = d.Targets, p = d.Main.player, fs = p.fs, c = d.World.camera, V = fs.pos.constructor, ship = window.__ship;
  d.Input.fire = false; d.Wep.reset();
  window.__clear([ship]);
  const at = T.local(ship, 0, 6, 0, new V());
  d.Flight.place(fs, at.x + 300, 160, at.z + 450, 0, 170); window.__point(at.clone().sub(fs.pos), 170);
  for (let i = 0; i < 70; i++) { if (i % 3 === 0) window.__lead(170); d.Input.fire = true; d.Wep.step(1 / 120, p); fs.pos.addScaledVector(fs.vel, 1 / 120); if (i % 2 === 0) d.Fx.update(d.Main.simTime += 1 / 60, c.position); }
  d.Main.syncPlayer();
  // 사격선 옆에서 본다: 기체와 배 가운데를 비스듬히
  const mid = fs.pos.clone().add(at).multiplyScalar(0.5), line = at.clone().sub(fs.pos), side = new V().crossVectors(line, new V(0, 1, 0)).normalize();
  c.position.copy(mid).addScaledVector(side, 300).addScaledVector(line, 0.25); c.position.y = 70;
  c.up.set(0, 1, 0); c.lookAt(mid.x + line.x * 0.18, 40, mid.z + line.z * 0.18); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  d.Wep.draw(c.position);
});
await shot(page, 'gun_ship.png', 500);
// ④ 과열 HUD (3인칭)
await page.evaluate(() => {
  const d = window.__dbg, p = d.Main.player, fs = p.fs;
  document.getElementById('hud').style.display = '';
  d.Input.fire = false; d.Wep.reset(); d.Flight.place(fs, 0, 1200, 0, 0.3, 230); d.Input.resetAim(fs);
  d.Cam.update = window.__camUpdate; d.Cam.ready = false;
  d.Input.fire = true; d.Main.advance(120 * 8 + 30, 1 / 120); d.Input.fire = false;
});
await shot(page, 'gun_lock.png', 600);
// ⑤ 바다에 쏜 물보라
await page.evaluate(() => {
  const d = window.__dbg, p = d.Main.player, fs = p.fs, c = d.World.camera, V = fs.pos.constructor;
  d.Wep.reset(); document.getElementById('hud').style.display = 'none';
  d.Flight.place(fs, 0, 250, 0, 0, 200); window.__point(new V(0, -0.5, -1), 200);
  d.Input.fire = true; for (let i = 0; i < 60; i++) { d.Wep.step(1 / 120, p); fs.pos.addScaledVector(fs.vel, 1 / 120); if (i % 2 === 0) d.Fx.update(d.Main.simTime += 1 / 60, c.position); }
  d.Input.fire = false; for (let i = 0; i < 50; i++) { d.Wep.step(1 / 120, p); if (i % 2 === 0) d.Fx.update(d.Main.simTime += 1 / 60, c.position); }
  d.Main.syncPlayer(); d.Cam.update = () => {};
  c.position.set(110, 40, -470); c.up.set(0, 1, 0); c.lookAt(0, 4, -480); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  d.Wep.draw(c.position);
});
await shot(page, 'gun_water.png', 500);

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
sheet.save('${ROOT}/shots/gun_sheet.png')
`, 'gun_fire.png', 'gun_muzzle.png', 'gun_ship.png', 'gun_lock.png', 'gun_water.png']);
console.log('gun_sheet.png 저장');
process.exit(fail ? 1 : 0);
