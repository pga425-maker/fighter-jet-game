// 조작 점검: 마우스 에임 자동 조종, 키(스로틀·에어브레이크·애프터버너), 배럴롤·코브라·쿨비트, 추락·다시 시작, 직접 조종, 시점
// 화면 없이 계산만 돌려 숫자로 본다 (마우스 잠금은 Input.locked = true로 흉내 낸다)
import { open } from './lib.mjs';
const { browser, page, logs } = await open({ W: 640, H: 360 });
await page.evaluate(() => {
  const d = window.__dbg; d.Main.hold = true; d.Input.locked = true; d.Input.started = true;
  window.__T = {
    reset: (alt, spd, hdgDeg) => { const M = d.Main, p = M.player; M.respawn(); d.Flight.place(p.fs, 0, alt, 0, (hdgDeg || 0) * Math.PI / 180, spd); p.fs.thrust = 160000; p.inp.throttle = 0.85; d.Input.resetAim(p.fs); d.Input.keys = {}; d.Input.man = null; },
    hdg: () => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(d.Main.player.fs.q); return Math.atan2(f.x, -f.z) * 57.3; },
    pitch: () => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(d.Main.player.fs.q); return Math.asin(f.y) * 57.3; },
    offAim: () => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(d.Main.player.fs.q); return Math.acos(Math.min(1, f.dot(d.Input.aimDir))) * 57.3; },
    aim: (dAz, el) => { d.Input.aimAz += dAz * Math.PI / 180; d.Input.aimEl = el * Math.PI / 180; d.Input.updateAimDir(); },
    // sec초 진행하면서 조준과의 각이 tol° 안으로 처음 들어온 시각, 그 뒤 최대 벗어남, 최대 G, 고도 변화
    run: (sec, tol) => { const M = d.Main, fs0 = M.player.fs, a0 = fs0.pos.y; let tIn = -1, after = 0, gmax = 0, gmin = 9, amin = 1e9;
      for (let i = 0; i < sec * 120; i++) { M.advance(1, 1 / 120); const fs = M.player.fs, o = window.__T.offAim();
        gmax = Math.max(gmax, fs.g); gmin = Math.min(gmin, fs.g); amin = Math.min(amin, fs.pos.y);
        if (tIn < 0 && o < tol) tIn = i / 120; else if (tIn >= 0) after = Math.max(after, o); }
      const fs = M.player.fs;
      return { inAt: +tIn.toFixed(2), overshootAfter: +after.toFixed(1), off: +window.__T.offAim().toFixed(2), gMax: +gmax.toFixed(1), gMin: +gmin.toFixed(1), altChg: Math.round(fs.pos.y - a0), altMin: Math.round(amin), kt: Math.round(fs.speed * 1.944), crashed: M.player.dead }; }
  };
});
const ev = (f, ...a) => page.evaluate(f, ...a);
const out = {};
// 1) 마우스 에임: 오른쪽 90°, 왼쪽 120°+위 20°, 뒤 180°, 아래 15°, 아주 조금(3°)
out.aimRight90 = await ev(() => { const T = window.__T; T.reset(2000, 230, 0); T.aim(90, 0); return T.run(12, 2); });
out.aimLeft120up20 = await ev(() => { const T = window.__T; T.reset(2000, 230, 0); T.aim(-120, 20); return T.run(14, 2); });
out.aimBehind = await ev(() => { const T = window.__T; T.reset(3000, 250, 0); T.aim(179, 0); return T.run(16, 2); });
out.aimDown15 = await ev(() => { const T = window.__T; T.reset(3000, 230, 0); T.aim(0, -15); return T.run(8, 1); });
out.aimSmall3 = await ev(() => { const T = window.__T; T.reset(2000, 230, 0); T.aim(3, 1); return T.run(6, 0.5); });
out.holdLevel30s = await ev(() => { const T = window.__T; T.reset(1500, 230, 0); const r = T.run(30, 1); return { altChg: r.altChg, off: r.off, kt: r.kt }; });
// 2) 키: W 2초 → 스로틀, S 길게 → 0 + 에어브레이크, Shift → 애프터버너
out.keys = await ev(() => { const d = window.__dbg, T = window.__T, M = d.Main, I = d.Input; T.reset(2000, 230, 0); const p = M.player; p.inp.throttle = 0.5;
  I.keys.KeyW = true; M.advance(240, 1 / 120); I.keys.KeyW = false; const thrW = p.inp.throttle;
  I.keys.KeyS = true; M.advance(120 * 3, 1 / 120); const thrS = p.inp.throttle, brake = p.inp.brake, brakeFs = +p.fs.brake.toFixed(2); I.keys.KeyS = false; M.advance(2, 1 / 120);
  const brakeOff = p.inp.brake; I.keys.ShiftLeft = true; M.advance(60, 1 / 120); const ab = p.fs.ab; I.keys.ShiftLeft = false;
  I.keys.KeyD = true; M.advance(36, 1 / 120); I.keys.KeyD = false; const r = new THREE.Vector3(1, 0, 0).applyQuaternion(p.fs.q);
  return { thrAfterW2s: +thrW.toFixed(2), thrAfterS3s: thrS, brakeWhileHeld: brake, brakeDeployed: brakeFs, brakeAfterRelease: brakeOff, ab: ab, rollD03s: Math.round(Math.atan2(-r.y, r.x) * 57.3) }; });
// 3) 배럴롤 (빠를 때 Space)
out.barrelRoll = await ev(() => { const d = window.__dbg, T = window.__T, M = d.Main, I = d.Input; T.reset(2500, 250, 0); const h0 = T.hdg();
  I.pressed.Space = true; let kind = null, rollTot = 0, prev = null, t = 0;
  for (let i = 0; i < 120 * 4; i++) { M.advance(1, 1 / 120); if (I.man && !kind) kind = I.man.kind; if (I.man) { t = i / 120; rollTot += M.player.fs.rate.z / 120; } }
  const r = T.run(4, 3); return { kind: kind, time: +t.toFixed(2), rolledDeg: Math.round(rollTot * 57.3), hdgChg: Math.round(T.hdg() - h0), cooldownLeft: +I.manCool.toFixed(1), thenAimIn: r.inAt, kt: r.kt }; });
// 4) 코브라 (느릴 때 Space)
out.cobra = await ev(() => { const d = window.__dbg, T = window.__T, M = d.Main, I = d.Input; T.reset(2500, 140, 0); M.player.inp.throttle = 0.6;
  I.pressed.Space = true; let kind = null, aMax = 0, gMax = 0, pMax = -90, vEnd = 0, dur = 0; const v0 = M.player.fs.speed, a0 = M.player.fs.pos.y;
  for (let i = 0; i < 120 * 5; i++) { M.advance(1, 1 / 120); const fs = M.player.fs; if (I.man && !kind) kind = I.man.kind;
    if (I.man) { dur = i / 120; aMax = Math.max(aMax, fs.aoa); gMax = Math.max(gMax, fs.g); pMax = Math.max(pMax, T.pitch()); vEnd = fs.speed; } }
  const r = T.run(8, 3);
  return { kind: kind, time: +dur.toFixed(2), aoaMax: Math.round(aMax * 57.3), pitchMax: Math.round(pMax), gMax: +gMax.toFixed(1), ktStart: Math.round(v0 * 1.944), ktAtEnd: Math.round(vEnd * 1.944), altLoss: Math.round(a0 - M.player.fs.pos.y), thenAimIn: r.inAt, crashed: r.crashed }; });
// Space를 또 눌러도 쿨다운 동안은 안 된다
out.cooldown = await ev(() => { const d = window.__dbg, T = window.__T, M = d.Main, I = d.Input; T.reset(2500, 250, 0); I.pressed.Space = true; M.advance(1, 1 / 120); const first = !!I.man;
  M.advance(120 * 2, 1 / 120); I.pressed.Space = true; M.advance(1, 1 / 120); const second = !!I.man; return { first: first, secondDuringCooldown: second }; });
// 4-2) 쿨비트 (느릴 때 T): 뒤로 한 바퀴 → 기수가 진로 반대쪽을 지남, 고도·속도, 끝난 뒤 조준을 다시 따라감, 수증기
out.kulbit = await ev(() => { const d = window.__dbg, T = window.__T, M = d.Main, I = d.Input, K = d.CONFIG.maneuver.kulbitKey; T.reset(2500, 140, 0); M.player.inp.throttle = 0.6;
  for (const k in d.Fx.pools) { const P = d.Fx.pools[k]; P.free.length = 0; for (let i = 0; i < P.max; i++) { P.p[i].alive = false; P.free.push(i); } }   // 앞 시험의 파티클을 비운다
  const v0 = M.player.fs.vel.clone().normalize(), a0 = M.player.fs.pos.y, s0 = d.Fx.pools.smoke.count(); I.pressed[K] = true;
  let kind = null, dur = 0, minDot = 1, pMax = -90, vEnd = 0, smoke = 0, altMin = 1e9;
  for (let i = 0; i < 120 * 4; i++) { M.advance(1, 1 / 120); d.Fx.update(M.simTime, d.World.camera.position); const fs = M.player.fs, f = new THREE.Vector3(0, 0, -1).applyQuaternion(fs.q);
    if (I.man && !kind) kind = I.man.kind; if (i === 60) smoke = d.Fx.pools.smoke.count() - s0; altMin = Math.min(altMin, fs.pos.y);
    if (I.man) { dur = i / 120; minDot = Math.min(minDot, f.dot(v0)); pMax = Math.max(pMax, T.pitch()); vEnd = fs.speed; } }
  const r = T.run(8, 3);
  return { kind: kind, time: +dur.toFixed(2), noseBackDeg: Math.round(Math.acos(minDot) * 57.3), pitchMax: Math.round(pMax), ktStart: 272, ktAtEnd: Math.round(vEnd * 1.944), altLoss: Math.round(a0 - altMin), vaporPuffs: smoke, cooldownLeft: +I.manCool.toFixed(1), thenAimIn: r.inAt, crashed: r.crashed }; });
// 빠를 때 T: 쿨비트 안 하고 TOO FAST
out.kulbitFast = await ev(() => { const d = window.__dbg, T = window.__T, M = d.Main, I = d.Input; T.reset(2500, 250, 0); I.pressed[d.CONFIG.maneuver.kulbitKey] = true; M.advance(2, 1 / 120);
  return { man: I.man ? I.man.kind : null, tooFast: I.tooFast > 0 }; });
// 5) 추락 → 폭발 → 3.5초 뒤 다시 시작
out.crash = await ev(() => { const d = window.__dbg, T = window.__T, M = d.Main; T.reset(300, 250, 0); T.aim(0, -60);
  let tc = -1, ts = -1, parts = 0;
  for (let i = 0; i < 120 * 12; i++) { M.advance(1, 1 / 120); d.Fx.update(M.simTime, d.World.camera.position);
    if (M.player.dead && tc < 0) { tc = i / 120; } if (tc >= 0 && i / 120 - tc < 0.1) parts = Math.max(parts, d.Fx.pools.fire.count() + d.Fx.pools.smoke.count());
    if (tc >= 0 && !M.player.dead && ts < 0) ts = i / 120; }
  return { crashAt: +tc.toFixed(2), respawnAfter: +(ts - tc).toFixed(2), particles: parts, visible: M.player.jet.root.visible, alt: Math.round(M.player.fs.pos.y) }; });
// 6) 직접 조종: 마우스를 위로 → 당김, 놓으면 가운데로 돌아옴
out.direct = await ev(() => { const d = window.__dbg, T = window.__T, M = d.Main, I = d.Input; d.Input.setMode('direct'); T.reset(2500, 230, 0);
  I.mouse(0, -200); M.advance(1, 1 / 120); const pitch1 = M.player.inp.pitch; M.advance(120, 1 / 120); const g = M.player.fs.g;
  M.advance(240, 1 / 120); const pitchLater = M.player.inp.pitch; I.mouse(150, 0); M.advance(1, 1 / 120); const roll = M.player.inp.roll;
  d.Input.setMode('aim'); return { pitchAfterMouseUp: +pitch1.toFixed(2), gAfter1s: +g.toFixed(1), pitchAfter3s: +pitchLater.toFixed(2), rollAfterMouseRight: +roll.toFixed(2) }; });
// 7) 시점 C: 3인칭 → 콕핏 → 3인칭, 콕핏 카메라는 기체 안
out.views = await ev(() => { const d = window.__dbg, C = d.Cam, T = window.__T, p = d.Main.player; T.reset(2000, 230, 0);
  const res = []; for (let k = 0; k < 3; k++) { C.update(1 / 60, p); res.push(C.VIEWS[C.view] + ':' + d.World.camera.position.distanceTo(p.fs.pos).toFixed(1) + 'm'); C.next(); }
  C.view = 0; return res.join(' → '); });
for (const k in out) console.log(k.padEnd(15), JSON.stringify(out[k]));
console.log(logs.join('\n') || '오류 없음');
await browser.close();
