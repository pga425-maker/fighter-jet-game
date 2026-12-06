// 미사일 점검: 기본 장착 수, 미사일 자동 선택(거리·남은 수·대신 쓰기), 자동 락온 시간, 시커 언케이지(원이 표적에 붙기),
// LOCK 전에는 안 나감, 외부 파일론 먼저·좌우 번갈아·그다음 내부 무장창, 단거리·중거리로 드론 격추,
// 근접 신관 60% · 직접 맞음 100%, 내 기체도 근접 신관(체력 100 → 40)·직접 맞으면 추락,
// 대함 미사일 해면 밀착 높이·표적함 2발 격침, 대형 대함 2발로 대형 표적함 격침, 토마호크(약 9km 밖 출발·솟아오름·한 방·쿨다운 40초),
// 다 쓰면 NO WPN, 다시 시작하면 날아가던 미사일 정리
// + 스크린샷: 락온 중·LOCK HUD, 날아가는 미사일, 해면 밀착, 토마호크 내리꽂기, NO WPN·피격 HUD → shots/msl_*.png, shots/msl_sheet.png
// 사용: sh tools/mktest.sh && node tools/missiletest.mjs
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
  window.V = V;
  window.__run = (n, each) => { for (let i = 0; i < n; i++) { d.Main.advance(1, 1 / 120); if (i % 2 === 0) d.Fx.update(d.Main.simTime, d.World.camera.position); if (each && each(i) === true) return i + 1; } return n; };
  // 표적을 모두 멀리 치운다(keep만 남긴다). 드론은 그 자리에 세워 둘 수 있다
  window.__clear = (keep) => { let k = 0; for (const t of d.Targets.list) if (!keep.includes(t)) { t.pos.set(150000 + k * 3000, t.pos.y, 150000); k++; } };
  window.__still = (t) => { t.speed = 0; t.turn = 0; t.alt = t.pos.y; };
  window.__point = (dir, speed) => {
    const fs = d.Main.player.fs;
    fs.q.setFromUnitVectors(new V(0, 0, -1), dir.clone().normalize());
    fs.vel.copy(dir).normalize().multiplyScalar(speed); fs.speed = speed; fs.rate.set(0, 0, 0);
  };
  window.__aimAt = (t) => window.__point(d.Targets.aimPoint(t, new V()).sub(d.Main.player.fs.pos), d.Main.player.fs.speed || 230);
  // 내 기체 앞 dist m, 기수에서 오른쪽으로 deg° 떨어진 자리에 표적을 둔다 (배는 바다 위)
  window.__put = (t, dist, deg, alt) => {
    const fs = d.Main.player.fs;
    const f = new V(0, 0, -1).applyQuaternion(fs.q); f.y = 0; f.normalize();
    const a = Math.atan2(f.x, -f.z) + deg * Math.PI / 180;
    t.pos.set(fs.pos.x + Math.sin(a) * dist, t.kind === 'air' ? (alt !== undefined ? alt : fs.pos.y) : 0, fs.pos.z - Math.cos(a) * dist);
    t.heading = a + Math.PI / 2; t.alt = t.pos.y; d.Targets.pose(t, 0);
  };
  // 날아가는 미사일을 조용히 치운다 (발사 순서 검사용)
  window.__purge = () => { for (const m of d.Wep.flying) { d.World.scene.remove(m.mesh); if (m.trail) m.trail.owner = null; } d.Wep.flying.length = 0; };
  window.__fresh = (y) => { const M = d.Main; if (M.player.dead) M.respawn(); window.__purge(); d.Wep.reset(); d.Jet.reload(M.player.jet); M.player.hp = d.CONFIG.player.hp; d.Flight.place(M.player.fs, 0, y || 3000, 0, 0, 230); d.Wep.booms.length = 0; };
});

// 1. 기본 장착: 내부 단거리 2 + 중거리 4, 외부(날개마다 안→밖) 대형 대함·대함·중거리·단거리
let r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, jet = d.Main.player.jet, n = {};
  for (const k of ['sr', 'mr', 'as', 'hs']) n[k] = W.count(jet, k);
  const ext = jet.slots.filter(s => s.kind === 'ext').sort((a, b) => Math.abs(a.home.x) - Math.abs(b.home.x)).filter(s => s.home.x > 0).map(s => s.type);
  const bay = jet.slots.filter(s => s.kind !== 'ext').map(s => s.type).sort();
  return { n, extRight: ext, bay };
});
check('기본 장착', r.n.sr === 4 && r.n.mr === 6 && r.n.as === 2 && r.n.hs === 2 && r.extRight.join() === 'hs,as,mr,sr', r);

// 2. 미사일 고르기: 거리·남은 수에 따라 (가까운 공중 → 단거리, 먼 공중 → 중거리, 단거리를 다 쓰면 중거리, 배 → 대함, 대형 → 대형 대함)
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, jet = d.Main.player.jet, air = { kind: 'air' }, ship = { kind: 'ship' }, big = { kind: 'big' };
  const empty = (k, on) => { for (const s of jet.slots) if (s.type === k) s.loaded = on; };
  const o = { air2k: W.pick(jet, air, 2000), air8k: W.pick(jet, air, 8000), air300: W.pick(jet, air, 300), air20k: W.pick(jet, air, 20000),
    ship5k: W.pick(jet, ship, 5000), big9k: W.pick(jet, big, 9000) };
  empty('sr', false); o.air2kNoSr = W.pick(jet, air, 2000); empty('sr', true);
  empty('as', false); o.shipNoAs = W.pick(jet, ship, 5000); empty('as', true);
  empty('hs', false); o.bigNoHs = W.pick(jet, big, 9000); empty('hs', true);
  return o;
});
check('미사일 고르기', r.air2k === 'sr' && r.air8k === 'mr' && r.air300 === null && r.air20k === null && r.ship5k === 'as' && r.big9k === 'hs' &&
  r.air2kNoSr === 'mr' && r.shipNoAs === 'hs' && r.bigNoHs === 'as', r);

// 3. 자동 락온: 기수 바로 앞 2.5km 드론. LOCK 전에 R을 누르면 안 나가고 NO LOCK, 단거리 락온 시간(0.8초) 뒤 LOCK
await page.evaluate(() => { window.__fresh(3000); });
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, drone = T.list.find(t => t.kind === 'air');
  window.__clear([drone]); window.__still(drone); window.__put(drone, 2500, 0);
  window.__drone = drone;
  d.Input.pressed.KeyR = true;
  window.__run(1, () => { window.__aimAt(drone); });
  const early = { flying: W.flying.length, dry: W.dryT > 0 };
  let at = -1;
  window.__run(360, (i) => { window.__aimAt(drone); if (W.seek.locked) { at = (i + 2) / 120; return true; } });
  return { early, type: W.seek.type, lockAt: +at.toFixed(3), want: d.CONFIG.missiles.sr.lockTime };
});
check('자동 락온', r.early.flying === 0 && r.early.dry && r.type === 'sr' && r.lockAt >= r.want && r.lockAt < r.want + 0.2, r);
await page.evaluate(() => { const d = window.__dbg; d.Input.resetAim(d.Main.player.fs); d.Cam.ready = false; });
await shot(page, 'msl_lock.png', 700);

// 4. 시커 언케이지: 기수에서 9° 옆의 드론 → 원이 미끄러져 붙고 락온. 22° 옆이면 잡지 않는다
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, fs = d.Main.player.fs, drone = window.__drone;
  window.__fresh(3000); window.__still(drone); window.__put(drone, 2500, 9);
  const q0 = fs.q.clone(), v0 = fs.vel.clone();
  const hold = () => { fs.q.copy(q0); fs.vel.copy(v0); fs.rate.set(0, 0, 0); };
  let at = -1;
  window.__run(360, (i) => { hold(); if (W.seek.locked) { at = (i + 2) / 120; return true; } });
  const to = d.Targets.aimPoint(drone, new window.V()).sub(fs.pos).normalize();
  const nose = new window.V(0, 0, -1).applyQuaternion(fs.q);
  const res = { lockAt: +at.toFixed(2), circleOffDeg: +(Math.acos(Math.min(1, W.seek.dir.dot(to))) * 57.3).toFixed(2), noseOffDeg: +(Math.acos(nose.dot(to)) * 57.3).toFixed(1) };
  window.__fresh(3000); window.__put(drone, 2500, 22);
  const q1 = fs.q.clone(), v1 = fs.vel.clone();
  window.__run(120, () => { fs.q.copy(q1); fs.vel.copy(v1); });
  res.at22 = W.seek.t ? W.seek.t.kind : null;
  return res;
});
check('시커 언케이지', r.lockAt > 0 && r.lockAt < 1.6 && r.circleOffDeg < 1 && r.noseOffDeg > 8 && r.at22 === null, r);

// 5. 발사 순서: 외부 파일론 먼저(좌우 번갈아), 그다음 내부 무장창. 단거리를 다 쓰면 중거리로 바뀐다
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, drone = window.__drone, log = [];
  window.__fresh(3000); window.__put(drone, 2500, 0);
  const orig = W.fromSlot;
  W.fromSlot = function (p, s, type, target) { log.push(type + ':' + s.kind + (s.home.x > 0 ? 'R' : 'L')); return orig(p, s, type, target); };
  window.__run(1200, () => { window.__aimAt(drone); drone.hp = drone.hpMax; if (W.seek.locked && W.refireT <= 0) d.Input.pressed.KeyR = true; window.__purge(); if (log.length >= 6) return true; });
  W.fromSlot = orig;
  return { log, extFirst: log.slice(0, 2).every(x => x.includes('ext')), alt: log[0].slice(-1) !== log[1].slice(-1), bayNext: log.slice(2, 4).every(x => x.startsWith('sr:') && !x.includes('ext')), thenMr: log[4] && log[4].startsWith('mr:ext') };
});
check('발사 순서', r.extFirst && r.alt && r.bayNext && r.thenMr, r);

// 6. 격추: 단거리(3km 앞에서 도는 드론), 중거리(9km 앞)
const kill = async (dist, label) => page.evaluate(([dist]) => {
  const d = window.__dbg, W = d.Wep, drone = window.__drone;
  window.__fresh(3000);
  drone.hp = drone.hpMax; drone.alive = true; drone.root.visible = true; if (!d.Targets.list.includes(drone)) d.Targets.list.push(drone);
  drone.speed = 200; drone.turn = 1 / 3000; window.__put(drone, dist, 0);
  let fired = -1, t0 = d.Main.simTime, type = null;
  window.__run(120 * 30, (i) => {
    if (fired < 0) { window.__aimAt(drone); if (W.seek.locked) { type = W.seek.type; d.Input.pressed.KeyR = true; fired = i; } }
    if (!drone.alive) return true;
  });
  const b = W.booms[W.booms.length - 1];
  return { type, killed: !drone.alive, flight: +((d.Main.simTime - t0) - (fired + 1) / 120).toFixed(2), boom: b && { type: b.type, prox: b.prox, dmg: b.dmg } };
}, [dist]);
r = await kill(3000);
check('단거리 격추', r.type === 'sr' && r.killed && r.flight < 8, r);
r = await kill(9000);
check('중거리 격추', r.type === 'mr' && r.killed && r.flight < 25, r);

// 7. 근접 신관: 유도 없이 드론 옆 4m를 스쳐 지나가게 → 60, 한가운데로 → 100 (드론 체력을 크게 잡고 깎인 양을 잰다)
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, drone = window.__drone, V = window.V;
  window.__fresh(3000);
  const shoot = (side) => {
    drone.alive = true; drone.root.visible = true; if (!d.Targets.list.includes(drone)) d.Targets.list.push(drone);
    window.__still(drone); drone.pos.set(0, 2000, -20000); drone.alt = 2000; drone.hp = drone.hpMax = 1000;
    const at = d.Targets.aimPoint(drone, new V()), from = at.clone().add(new V(side, 0, 1000)), P0 = drone.pos.clone();
    // 유도 없는 미사일은 중력으로 떨어지므로, 드론 옆에 왔을 때 같은 높이가 되게 살짝 위로 쏜다
    const vel = new V(0, 0.5 * 9.81 * 1000 / 850, -850), q = new d.World.camera.quaternion.constructor();
    const m = W.launch('sr', from, vel, q, drone, { guide: false });
    window.__run(240, () => { drone.pos.copy(P0); if (!m.alive) return true; });
    const bm = W.booms[W.booms.length - 1];
    return { dmg: 1000 - drone.hp, prox: !!bm && bm.prox, alive: m.alive };
  };
  const o = { pass4m: shoot(4 + 0.9), center: shoot(0), pass20m: shoot(20) };   // 4m: 날개 캡슐(반지름 0.9) 겉면에서
  drone.hpMax = d.Targets.TYPES.air.hp; drone.hp = drone.hpMax;
  return o;
});
check('근접 신관', r.pass4m.dmg === 60 && r.pass4m.prox && r.center.dmg === 100 && !r.center.prox && r.pass20m.dmg === 0, r);

// 8. 내 기체에도: 적 미사일(owner 'enemy')이 몸체 겉면 5m 옆을 스쳐 가면 60 (체력 100 → 40), 정통으로 맞으면 추락
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, M = d.Main, V = window.V;
  const pass = (off) => {
    window.__fresh(3000);
    const fs = M.player.fs, T = 1.0, v = fs.vel.clone(), u = new V(1, 0, 0);
    const meet = fs.pos.clone().addScaledVector(v, T).add(new V(0, off, 0));
    const from = meet.clone().addScaledVector(u, -850 * T), q = new d.World.camera.quaternion.constructor();
    const m = W.launch('sr', from, u.clone().multiplyScalar(850), q, M.player, { guide: false, owner: 'enemy' });
    window.__run(240, () => { if (!m.alive) return true; });
    return { hp: M.player.hp, dead: M.player.dead, prox: W.booms[W.booms.length - 1].prox, kind: W.booms[W.booms.length - 1].kind };
  };
  return { near: pass(d.CONFIG.player.bodyR + 5), direct: pass(0) };
});
check('내 기체 피격', r.near.hp === 40 && r.near.prox && r.near.kind === 'player' && r.direct.dead, r);
await page.evaluate(() => { const M = window.__dbg.Main; if (M.player.dead) M.respawn(); });

// 9. 대함 미사일 2발: 8km 앞 표적함. 바다 위 약 12m로 날다가 갑판으로, 첫 발은 버티고 둘째 발에 격침
const shipAttack = async (kind, dist, n) => page.evaluate(([kind, dist, n]) => {
  const d = window.__dbg, W = d.Wep, M = d.Main, T = d.Targets;
  window.__fresh(1200);
  let t = T.list.find(x => x.kind === kind && x.alive);
  if (!t) t = T.make(kind, { x: 0, y: 0, z: 0, heading: 0, speed: kind === 'big' ? 7 : 9 });
  window.__clear([t]); window.__put(t, dist, 0);
  t.hp = t.hpMax;
  let shots = 0, type = null, alts = [], hpAfter = [], firstAt = -1;
  const away = () => { const fs = M.player.fs; window.__point(new window.V(-1, 0, 0), 230); fs.pos.y = Math.max(fs.pos.y, 1200); };
  window.__run(120 * 70, (i) => {
    if (shots < n) {
      window.__aimAt(t);
      if (W.seek.locked && W.refireT <= 0) { type = W.seek.type; d.Input.pressed.KeyR = true; shots++; if (firstAt < 0) firstAt = i; }
    } else if (i > firstAt + 120) away();
    for (const m of W.flying) { if (m.pos.y < m.C.skim + 3) m.low = true; const hd = Math.hypot(m.aim.x - m.pos.x, m.aim.z - m.pos.z); if (m.low && i % 30 === 0 && hd > 1200) alts.push(m.pos.y); }
    const nb = W.booms.filter(b => b.kind === kind).length;
    if (nb > hpAfter.length) hpAfter.push(Math.max(0, t.hp));
    if (!t.alive && W.flying.length === 0) return true;
  });
  const avg = alts.reduce((a, b) => a + b, 0) / Math.max(1, alts.length);
  return { type, shots, sunk: !t.alive, hpAfter, skimAlt: +avg.toFixed(1), skimMin: +Math.min(...alts).toFixed(1), skimMax: +Math.max(...alts).toFixed(1) };
}, [kind, dist, n]);
r = await shipAttack('ship', 8000, 2);
check('대함 2발 격침', r.type === 'as' && r.sunk && r.hpAfter.length === 2 && r.hpAfter[0] > 0 && r.hpAfter[1] === 0 && Math.abs(r.skimAlt - 12) < 1.5 && r.skimMax - r.skimMin < 4, r);
r = await shipAttack('big', 9000, 2);
check('대형 대함 격침', r.type === 'hs' && r.sunk && r.hpAfter.length === 2 && r.hpAfter[0] > 0 && r.hpAfter[1] === 0 && Math.abs(r.skimAlt - 10) < 1.5 && r.skimMax - r.skimMin < 4, r);

// 10. 토마호크(V): 공중 표적이면 안 됨, LOCK한 대형 표적함에 → 약 9km 밖 바다 위에서 출발, 쿨다운 40초, 바로 또 누르면 거절
//     솟아올랐다가(약 120m) 내리꽂아 한 방에 격침
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, M = d.Main, T = d.Targets, V = window.V;
  window.__fresh(1500);
  const drone = window.__drone;
  drone.alive = true; drone.root.visible = true; if (!T.list.includes(drone)) T.list.push(drone);
  drone.hp = drone.hpMax; window.__still(drone); window.__clear([drone]); window.__put(drone, 2500, 0);
  window.__run(240, () => { window.__aimAt(drone); });
  d.Input.pressed.KeyV = true; window.__run(1);
  const air = { refused: W.flying.length === 0 && W.supWhy === 'LOCK SHIP', lockedAir: W.seek.locked };
  const big = T.make('big', { x: 0, y: 0, z: 0, heading: 0, speed: 7 });
  window.__clear([big]); window.__put(big, 7000, 0);
  window.__run(600, () => { window.__aimAt(big); if (W.seek.locked) return true; });
  d.Input.pressed.KeyV = true; window.__run(1);
  const m = W.flying.find(x => x.type === 'tlam');
  const startDist = m ? Math.hypot(m.pos.x - big.pos.x, m.pos.z - big.pos.z) : -1, startY = m ? m.pos.y : -1, cool = W.supCool;
  d.Input.pressed.KeyV = true; window.__run(1);
  const second = { tlams: W.flying.filter(x => x.type === 'tlam').length, why: W.supWhy };
  let maxY = 0, cruiseY = [], t0 = M.simTime, hitT = -1;
  const away = () => { window.__point(new V(-1, 0, 0), 230); M.player.fs.pos.y = Math.max(M.player.fs.pos.y, 1200); };
  window.__run(120 * 60, () => {
    away();
    if (m.alive) { maxY = Math.max(maxY, m.pos.y); const hd = Math.hypot(m.aim.x - m.pos.x, m.aim.z - m.pos.z); if (hd > 2500 && m.age > 5) cruiseY.push(m.pos.y); }
    else if (hitT < 0) hitT = M.simTime - t0;
    if (!big.alive) return true;
  });
  const b = W.booms.filter(x => x.type === 'tlam').pop();
  return { air, startDist: Math.round(startDist), startY: +startY.toFixed(1), cool, second, cruiseY: +(cruiseY.reduce((a, c) => a + c, 0) / cruiseY.length).toFixed(1),
    popY: Math.round(maxY), flight: +hitT.toFixed(1), sunk: !big.alive, boom: b && { kind: b.kind, dmg: b.dmg }, coolLeft: +W.supCool.toFixed(1) };
});
check('토마호크', r.air.refused && Math.abs(r.startDist - 9000) < 50 && r.cool === 40 && r.second.tlams === 1 && r.second.why === 'WAIT' &&
  Math.abs(r.cruiseY - 15) < 4 && r.popY > 100 && r.popY < 160 && r.sunk && r.boom && r.boom.kind === 'big' && r.flight > 25 && r.flight < 45, r);

// 11. 다 쓰면 NO WPN, R을 눌러도 안 나간다. 다시 시작하면 날아가던 미사일이 정리되고 다시 채워진다
r = await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, M = d.Main, T = d.Targets, jet = M.player.jet, drone = window.__drone;
  window.__fresh(3000);
  for (const s of jet.slots) { s.loaded = false; s.mesh.visible = false; }
  drone.hp = drone.hpMax; window.__still(drone); window.__clear([drone]); window.__put(drone, 2500, 0);
  window.__run(240, () => { window.__aimAt(drone); });
  d.Input.pressed.KeyR = true; window.__run(1);
  const o = { noWpn: W.seek.noWpn, locked: W.seek.locked, flying: W.flying.length };
  W.launch('mr', M.player.fs.pos.clone().add(new window.V(0, 0, -100)), new window.V(0, 0, -900), M.player.fs.q, drone, {});
  W.supCool = 30;
  M.crash(); M.respawn();
  o.afterRespawn = { flying: W.flying.length, supCool: W.supCool, sr: W.count(jet, 'sr'), seek: W.seek.t };
  return o;
});
check('NO WPN·초기화', r.noWpn && !r.locked && r.flying === 0 && r.afterRespawn.flying === 0 && r.afterRespawn.supCool === 0 && r.afterRespawn.sr === 4 && r.afterRespawn.seek === null, r);

/* ---------- 스크린샷 ---------- */
// 락온 중(진행 호): 3km 앞 드론을 0.4초 겨눈 상태
await page.evaluate(() => {
  const d = window.__dbg, drone = window.__drone;
  window.__fresh(2500); window.__still(drone); window.__clear([drone]); window.__put(drone, 2200, 3, 2520);
  d.Input.resetAim(d.Main.player.fs);
  const fs = d.Main.player.fs, q = fs.q.clone(), v = fs.vel.clone();
  window.__run(48, () => { fs.q.copy(q); fs.vel.copy(v); });
});
await shot(page, 'msl_acq.png', 700);
// 날아가는 미사일: 쏘고 1.2초 뒤, 미사일 옆에서
await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, drone = window.__drone, c = d.World.camera;
  window.__fresh(2500); drone.speed = 200; drone.turn = 1 / 3000; window.__clear([drone]); window.__put(drone, 3500, 0, 2500);
  window.__run(240, () => { window.__aimAt(drone); if (W.seek.locked) { d.Input.pressed.KeyR = true; return true; } });
  window.__run(150);
  const m = W.flying[0];
  d.Cam.update = () => {};
  const dir = m.vel.clone().normalize(), side = new window.V(0, 1, 0).cross(dir).normalize();
  c.position.copy(m.pos).addScaledVector(side, 9).addScaledVector(dir, -14).add(new window.V(0, 2.5, 0));
  c.up.set(0, 1, 0); c.lookAt(m.pos.clone().addScaledVector(dir, 3)); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  document.getElementById('hud').style.display = 'none';
});
await shot(page, 'msl_fly.png', 500);
// 근접 폭발: 드론 옆을 스치며 터지는 순간
await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, drone = window.__drone, c = d.World.camera, V = window.V;
  window.__purge(); drone.alive = true; drone.root.visible = true; if (!d.Targets.list.includes(drone)) d.Targets.list.push(drone);
  window.__still(drone); drone.pos.set(0, 2000, -20000); drone.alt = 2000; drone.hp = drone.hpMax = 1000; d.Targets.pose(drone, 0);
  const P0 = drone.pos.clone(), m = W.launch('sr', drone.pos.clone().add(new V(6, 1, 1000)), new V(0, 0.5 * 9.81 * 1000 / 850, -850), new d.World.camera.quaternion.constructor(), drone, { guide: false });
  window.__run(240, () => { drone.pos.copy(P0); if (!m.alive) return true; });
  window.__run(10, () => { drone.pos.copy(P0); });
  c.position.set(drone.pos.x + 70, drone.pos.y + 18, drone.pos.z + 40); c.up.set(0, 1, 0); c.lookAt(drone.pos); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  drone.hpMax = d.Targets.TYPES.air.hp; drone.hp = drone.hpMax;
});
await shot(page, 'msl_prox.png', 500);
// 해면 밀착 대함 미사일: 바다 위 낮게, 옆에서
await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, c = d.World.camera;
  d.Cam.update = window.__camUpdate; document.getElementById('hud').style.display = '';
  window.__fresh(1200);
  let t = T.list.find(x => x.kind === 'ship' && x.alive) || T.make('ship', { x: 0, y: 0, z: 0, heading: 0, speed: 9 });
  window.__clear([t]); window.__put(t, 6000, 0); t.hp = t.hpMax;
  window.__run(600, () => { window.__aimAt(t); if (W.seek.locked) { d.Input.pressed.KeyR = true; return true; } });
  window.__run(120 * 9, () => { window.__point(new window.V(-1, 0, 0), 230); });
  const m = W.flying.find(x => x.type === 'as');
  d.Cam.update = () => {};
  const dir = m.vel.clone().setY(0).normalize(), side = new window.V(0, 1, 0).cross(dir).normalize();
  c.position.copy(m.pos).addScaledVector(side, -7).addScaledVector(dir, -9).setY(m.pos.y + 3);
  c.up.set(0, 1, 0); c.lookAt(m.pos.clone().addScaledVector(dir, 6)); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  document.getElementById('hud').style.display = 'none';
  window.__shipT = t;
});
await shot(page, 'msl_skim.png', 500);
// 토마호크: 솟았다가 대형 표적함으로 내리꽂는 순간
await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, c = d.World.camera, V = window.V;
  d.Cam.update = window.__camUpdate;
  window.__fresh(1500);
  const big = T.make('big', { x: 0, y: 0, z: 0, heading: 0, speed: 7 });
  window.__clear([big]); window.__put(big, 6000, 0);
  window.__run(600, () => { window.__aimAt(big); if (W.seek.locked) return true; });
  d.Input.pressed.KeyV = true; window.__run(1);
  const m = W.flying.find(x => x.type === 'tlam');
  window.__run(120 * 60, () => { window.__point(new V(-1, 0, 0), 230); d.Main.player.fs.pos.y = Math.max(1200, d.Main.player.fs.pos.y); if (m.phase === 'dive' && m.pos.y < 70) return true; });
  d.Cam.update = () => {};
  const to = m.vel.clone().normalize(), side = new V(0, 1, 0).cross(to).normalize();
  c.position.copy(m.pos).addScaledVector(side, 9).addScaledVector(to, -22).add(new V(0, 5, 0));
  c.up.set(0, 1, 0); c.lookAt(big.pos.clone().setY(8)); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
});
await shot(page, 'msl_tlam.png', 500);
// LOCK HUD + 토마호크 상태 + 체력: 표적함 락온, 체력 55, 막 맞음
await page.evaluate(() => {
  const d = window.__dbg, W = d.Wep, T = d.Targets, M = d.Main;
  d.Cam.update = window.__camUpdate; d.Cam.ready = false; document.getElementById('hud').style.display = '';
  window.__fresh(900);
  let t = T.list.find(x => x.kind === 'ship' && x.alive) || T.make('ship', { x: 0, y: 0, z: 0, heading: 0, speed: 9 });
  window.__clear([t]); window.__put(t, 4500, 2); t.hp = t.hpMax;
  d.Input.resetAim(M.player.fs);
  window.__run(400, () => { window.__aimAt(t); if (W.seek.locked) return true; });
  d.Input.pressed.KeyV = true; window.__run(1);
  M.player.hp = 55; M.player.hurtT = 0.35;
});
await shot(page, 'msl_hud.png', 700);
// NO WPN: 모두 쓴 상태로 드론 겨눔
await page.evaluate(() => {
  const d = window.__dbg, M = d.Main, drone = window.__drone;
  window.__fresh(2500);
  for (const s of M.player.jet.slots) { s.loaded = false; s.mesh.visible = false; }
  window.__still(drone); window.__clear([drone]); window.__put(drone, 2000, 1, 2530); d.Input.resetAim(M.player.fs);
  window.__run(60, () => { window.__aimAt(drone); });
});
await shot(page, 'msl_nowpn.png', 700);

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
sheet.save('${ROOT}/shots/msl_sheet.png')
`, 'msl_acq.png', 'msl_lock.png', 'msl_hud.png', 'msl_fly.png', 'msl_prox.png', 'msl_skim.png', 'msl_tlam.png', 'msl_nowpn.png']);
console.log('msl_sheet.png 저장');
process.exit(fail ? 1 : 0);
