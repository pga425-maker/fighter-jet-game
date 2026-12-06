/* ==========================================================================
 * 무기(Wep): 20mm 기관총 (미사일·락온·플레어는 Phase 2-3, 2-6에서 여기에 더한다)
 * - 좌우 날개 뿌리 앞쪽 총구에서 번갈아 쏜다. 두 탄줄은 기수 방향 converge(m)에서 만난다
 * - 탄 무제한. 계속 쏘면 열이 차서 heatTime초 뒤 과열 → lockTime초 동안 못 쏜다. 손을 떼면 식는다
 * - 탄은 기체 속도 + 탄속으로 날아가고 중력으로 떨어진다. 한 계산마다 지나간 선분으로 표적을 맞춘다
 * - 리드 조준원: 가까운 표적의 '지금 쏘면 맞는 방향'. 기수 표시(W)를 여기에 맞추고 쏘면 맞는다
 * ========================================================================== */
const Wep = {
  bullets: [],           // 탄 풀 { alive, p, v, prev, age, tracer }
  heat: 0,               // 기관총 열 (0~1)
  lock: 0,               // 과열로 못 쏘는 남은 시간 (초)
  firing: false,         // 이번 계산에 쏘고 있나 (화면 흔들림)
  acc: 0,                // 다음 탄까지 쌓인 몫
  side: 0,               // 다음에 쏠 총 (0 오른쪽, 1 왼쪽)
  shots: 0,              // 쏜 탄 수 (예광탄 순서·테스트용)
  hits: 0,               // 맞힌 탄 수 (테스트용)
  wasDown: false,
  lead: { on: false, t: null, dir: new THREE.Vector3(), dist: 0, tof: 0 },
  streaks: null,
  _m: new THREE.Vector3(), _d: new THREE.Vector3(), _r: new THREE.Vector3(), _u: new THREE.Vector3(), _f: new THREE.Vector3(),

  init: function () {
    const G = CONFIG.gun, n = Math.ceil(G.rate * G.life) + 8;
    for (let i = 0; i < n; i++) Wep.bullets.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), prev: new THREE.Vector3(), age: 0, tracer: false });
    Wep.streaks = new Fx.Streaks(Math.ceil(n / G.tracerEvery) + 4, [5.0, 1.9, 0.45]);
  },

  // 다시 시작할 때: 열을 식히고 날아가던 탄을 지운다
  reset: function () {
    Wep.heat = 0; Wep.lock = 0; Wep.acc = 0; Wep.firing = false; Wep.wasDown = false;
    for (let i = 0; i < Wep.bullets.length; i++) Wep.bullets[i].alive = false;
    Wep.lead.on = false; Wep.lead.t = null;
  },

  // 한 번의 게임 계산: 쏘기 → 탄 이동·명중 → 리드 조준원
  step: function (dt, p) {
    const G = CONFIG.gun, down = Input.fire && !p.dead;
    Wep.firing = false;
    if (Wep.lock > 0) {
      // 과열: 못 쏘는 동안 열이 내려가고, 다 내려가면 다시 쏠 수 있다
      Wep.lock = Math.max(0, Wep.lock - dt);
      Wep.heat = Wep.lock / G.lockTime;
    } else if (down) {
      if (!Wep.wasDown) Wep.acc = 1;                  // 누르자마자 첫 발
      Wep.acc += dt * G.rate;
      Wep.heat += dt / G.heatTime;
      while (Wep.acc >= 1) { Wep.fire(p); Wep.acc -= 1; }
      Wep.firing = true;
      if (Wep.heat >= 1) { Wep.heat = 1; Wep.lock = G.lockTime; Wep.acc = 0; }
    } else {
      Wep.heat = Math.max(0, Wep.heat - dt / G.coolTime);
      Wep.acc = 0;
    }
    Wep.wasDown = down;
    Wep.move(dt);
    if (!p.dead) Wep.aim(p.fs); else Wep.lead.on = false;
  },

  // 탄 한 발: 총구 → 수렴점 방향 + 흩어짐. 속도는 기체 속도 + 탄속
  fire: function (p) {
    const G = CONFIG.gun, fs = p.fs, g = Jet.GUNS[Wep.side];
    Wep.side = 1 - Wep.side;
    let b = null;
    for (let i = 0; i < Wep.bullets.length; i++) if (!Wep.bullets[i].alive) { b = Wep.bullets[i]; break; }
    if (!b) return;
    const m = Wep._m.set(g[0], g[1], g[2]).applyQuaternion(fs.q).add(fs.pos);
    const d = Wep._d.set(-g[0], -g[1], -G.converge - g[2]).normalize();
    d.x += (Core.rnd() - 0.5) * 2 * G.spread; d.y += (Core.rnd() - 0.5) * 2 * G.spread;
    d.normalize().applyQuaternion(fs.q);
    b.alive = true; b.age = 0;
    b.p.copy(m); b.prev.copy(m);
    b.v.copy(fs.vel).addScaledVector(d, G.speed);
    b.tracer = Wep.shots % G.tracerEvery === 0;
    Wep.shots++;
    Fx.muzzle(m, fs.vel);
  },

  // 탄을 움직이고, 이번에 지나간 선분으로 표적·바다를 맞춘다
  move: function (dt) {
    const G = CONFIG.gun;
    for (let i = 0; i < Wep.bullets.length; i++) {
      const b = Wep.bullets[i];
      if (!b.alive) continue;
      b.prev.copy(b.p);
      b.v.y -= Flight.G * dt;
      b.p.addScaledVector(b.v, dt);
      b.age += dt;
      const t = Targets.hit(b.prev, b.p, 0.3);
      if (t) {
        b.alive = false;
        Wep.hits++;
        t.flash = 0.12;
        Fx.spark(b.p, t.kind === 'air' ? 1 : 2.2);
        Targets.damage(t, G.damage, b.p);
        continue;
      }
      if (b.p.y < 0) {
        b.alive = false;
        const k = b.prev.y / Math.max(1e-6, b.prev.y - b.p.y);       // 물에 닿은 자리
        Fx.splash(Wep._r.copy(b.prev).lerp(b.p, k));
        continue;
      }
      if (b.age > G.life) b.alive = false;
    }
  },

  /* 리드 조준원: 기수 앞 leadCone 안, range 안에서 가장 기수 가까이 있는 표적을 고른다
   * 탄 위치 = P + (Vown + u·d)t + ½g t², 표적 위치 = T + Vt·t 가 같아지는 방향 d와 시간 t를 되풀이로 푼다
   *  → u·d·t = (T − P) + (Vt − Vown)t − ½g t² */
  aim: function (fs) {
    const G = CONFIG.gun, L = Wep.lead, fwd = Wep._f.set(0, 0, -1).applyQuaternion(fs.q);
    const cosMax = Math.cos(G.leadCone * Core.DEG);
    let best = null, bestCos = cosMax;
    for (let i = 0; i < Targets.list.length; i++) {
      const t = Targets.list[i];
      if (!t.alive) continue;
      const r = Wep._r.copy(t.pos).sub(fs.pos), d = r.length();
      if (d > G.range || d < 1) continue;
      const c = r.dot(fwd) / d;
      if (c > bestCos) { bestCos = c; best = t; }
    }
    L.on = !!best; L.t = best;
    if (!best) return;
    const R = Wep._r;
    let tof = best.pos.distanceTo(fs.pos) / G.speed;
    for (let k = 0; k < 5; k++) {
      R.copy(best.pos).sub(fs.pos).addScaledVector(Wep._u.copy(best.vel).sub(fs.vel), tof);
      R.y += 0.5 * Flight.G * tof * tof;
      tof = R.length() / G.speed;
    }
    L.dir.copy(R).normalize();
    L.dist = best.pos.distanceTo(fs.pos);
    L.tof = tof;
  },

  // 그리기 직전 (프레임마다): 예광탄 줄
  draw: function (cam) {
    const G = CONFIG.gun, S = Wep.streaks, d = Wep._d;
    S.begin(cam);
    for (let i = 0; i < Wep.bullets.length; i++) {
      const b = Wep.bullets[i];
      if (!b.alive || !b.tracer) continue;
      const sp = b.v.length();
      d.copy(b.v).multiplyScalar(1 / sp);
      S.add(b.p, d, Math.min(G.tracerLen, b.age * sp), G.tracerWidth);
    }
    S.end();
  }
};
