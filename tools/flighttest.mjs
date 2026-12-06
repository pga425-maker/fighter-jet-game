// 비행 물리 점검: 화면 없이 물리만 돌려서 숫자로 확인한다
import { open } from './lib.mjs';
const { browser, page, logs } = await open({ W: 640, H: 360 });
await page.evaluate(() => window.__dbg.Main.hold = true);
const r = await page.evaluate(() => {
  const F = window.__dbg.Flight, dt = 1 / 120, KT = 1.94384, out = {};
  const mk = (alt, spd, thr) => { const fs = F.create({ throttle: thr }); F.place(fs, 0, alt, 0, 0, spd); fs.thrust = 150000; return fs; };
  const run = (fs, inp, sec, each) => { for (let i = 0; i < sec / dt; i++) { F.step(fs, inp, dt); if (each) each(fs, i * dt); } };
  const pitchDeg = (fs) => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(fs.q); return Math.asin(f.y) * 57.3; };
  const fmt = (fs) => ({ kt: Math.round(fs.speed * KT), mach: +fs.mach.toFixed(2), alt: Math.round(fs.pos.y), g: +fs.g.toFixed(2), aoa: +(fs.aoa * 57.3).toFixed(1), pitch: +pitchDeg(fs).toFixed(1) });

  // 1) 조종간 놓고 스로틀 80%로 60초: 1G 유지 → 고도가 크게 안 변해야 한다
  { const fs = mk(1500, 230, 0.8), inp = F.input(); inp.throttle = 0.8; run(fs, inp, 60); out.level80 = fmt(fs); }
  // 2) 애프터버너 없이 최대 출력으로 90초 (해수면 근처 1000m)
  { const fs = mk(1000, 230, 1), inp = F.input(); inp.throttle = 1; run(fs, inp, 90); out.milMax = fmt(fs); }
  // 3) 애프터버너 계속: 게이지·과열 → 잠금 시각
  { const fs = mk(1000, 230, 1), inp = F.input(); inp.throttle = 1; inp.ab = true; let lock = -1, empty = -1, peak = 0;
    run(fs, inp, 30, (s, t) => { if (s.overheat && lock < 0) lock = t; if (s.abGauge <= 0 && empty < 0) empty = t; peak = Math.max(peak, s.mach); });
    out.ab = { overheatAt: +lock.toFixed(1), emptyAt: +empty.toFixed(1), peakMach: +peak.toFixed(2), gauge: +fs.abGauge.toFixed(2), heat: +fs.heat.toFixed(2) };
    inp.ab = false; let unlock = -1; run(fs, inp, 20, (s, t) => { if (!s.overheat && unlock < 0) unlock = t; });
    out.ab.unlockAfter = +unlock.toFixed(1); out.ab.gaugeAfter20s = +fs.abGauge.toFixed(2); }
  // 4) 250m/s에서 끝까지 당김 5초: 최대 G는 9 근처에서 멈춰야 한다. 선회율도 본다
  { const fs = mk(3000, 250, 1), inp = F.input(); inp.throttle = 1; inp.pitch = 1; let gmax = 0, aMax = 0;
    run(fs, inp, 5, (s) => { gmax = Math.max(gmax, s.g); aMax = Math.max(aMax, s.aoa); });
    const v0 = new THREE.Vector3(0, 0, -1); const ang = Math.acos(Math.max(-1, Math.min(1, fs.vel.clone().normalize().dot(v0)))) * 57.3;
    out.pull = Object.assign(fmt(fs), { gMax: +gmax.toFixed(2), aoaMax: +(aMax * 57.3).toFixed(1), turned5s: Math.round(ang) }); }
  // 5) 밈 끝까지 1초: -3G 근처
  { const fs = mk(3000, 250, 1), inp = F.input(); inp.throttle = 1; inp.pitch = -1; let gmin = 9; run(fs, inp, 1.5, (s) => { gmin = Math.min(gmin, s.g); }); out.push = { gMin: +gmin.toFixed(2) }; }
  // 6) 조종간 놓고 스로틀 0 + 에어브레이크: 속도가 떨어지면 실속 경고 → 실속 → 기수가 떨어지며 속도를 되찾는다
  { const fs = mk(3000, 160, 0), inp = F.input(); inp.throttle = 0; inp.brake = 1; let warn = -1, stall = -1, vmin = 999, altLoss = 0, a0 = fs.pos.y;
    let pmin = 90;
    run(fs, inp, 80, (s, t) => { if (s.stallWarn && warn < 0) warn = t; if (s.stall && stall < 0) stall = t; vmin = Math.min(vmin, s.speed); altLoss = Math.max(altLoss, a0 - s.pos.y); if (stall >= 0) pmin = Math.min(pmin, pitchDeg(s)); });
    out.stall = { warnAt: +warn.toFixed(1), stallAt: +stall.toFixed(1), minKt: Math.round(vmin * KT), stallSpeedKt: Math.round(F.stallSpeed(fs) * KT), noseDownAfterStall: +pmin.toFixed(1), altLoss: Math.round(altLoss), end: fmt(fs) }; }
  // 6b) 애프터버너 최고 속도: 저고도·고고도에서 과열 직전(9초)까지 또는 게이지 내내
  { for (const [alt, key] of [[1000, 'abLow'], [11000, 'abHigh']]) { const fs = mk(alt, alt > 5000 ? 300 : 310, 1), inp = F.input(); inp.throttle = 1; inp.ab = true; fs.thrust = 250000; let pk = 0;
      run(fs, inp, 40, (s) => { pk = Math.max(pk, s.mach); }); out[key] = { peakMach: +pk.toFixed(2), alt: Math.round(fs.pos.y) }; } }
  // 7) 롤: 1초 동안 끝까지 → 몇 도 돌았나
  { const fs = mk(3000, 250, 1), inp = F.input(); inp.roll = 1; run(fs, inp, 0.5); const r = new THREE.Vector3(1, 0, 0).applyQuaternion(fs.q); out.roll05s = Math.round(Math.atan2(-r.y, r.x) * 57.3); }
  // 8) 외부 무장 8발 vs 0발: 최대 출력 최고 속도
  { const a = mk(1000, 230, 1), b = mk(1000, 230, 1), inp = F.input(); inp.throttle = 1; b.stores = 8; run(a, inp, 90); run(b, inp, 90); out.stores = { clean: Math.round(a.speed * KT), loaded8: Math.round(b.speed * KT) }; }
  // 9) 바다로 다이브 → 충돌
  { const fs = mk(300, 200, 1), inp = F.input(); inp.pitch = -1; let t0 = -1; run(fs, inp, 20, (s, t) => { if (s.crashed && t0 < 0) t0 = t; }); out.crash = { crashedAt: +t0.toFixed(1), crashed: fs.crashed }; }
  // 10) 높은 고도(11km)에서 수평 비행 최대 출력
  { const fs = mk(11000, 250, 1), inp = F.input(); inp.throttle = 1; run(fs, inp, 90); out.alt11k = fmt(fs); }
  return out;
});
for (const k in r) console.log(k.padEnd(9), JSON.stringify(r[k]));
console.log(logs.join('\n') || '오류 없음');
await browser.close();
