/* ==========================================================================
 * 무기(Wep): 20mm 기관총, 자동 락온·미사일 4종·근접 신관, 토마호크 지원 사격 (플레어는 Phase 2-6)
 * - 좌우 날개 뿌리 앞쪽 총구에서 번갈아 쏜다. 두 탄줄은 기수 방향 converge(m)에서 만난다
 * - 탄 무제한. 계속 쏘면 열이 차서 heatTime초 뒤 과열 → lockTime초 동안 못 쏜다. 손을 떼면 식는다
 * - 탄은 기체 속도 + 탄속으로 날아가고 중력으로 떨어진다. 한 계산마다 지나간 선분으로 표적을 맞춘다
 * - 리드 조준원: 가까운 표적의 '지금 쏘면 맞는 방향'. 기수 표시(W)를 여기에 맞추고 쏘면 맞는다
 * - 자동 락온: 기수 둘레 락온 원 안에 표적이 lockTime 동안 머물면 LOCK (누를 필요 없음). 표적이 원 가장자리
 *   근처에 오면 원이 표적 쪽으로 미끄러져 붙는다(시커 언케이지). 표적 종류·거리로 미사일을 고른다
 * - 미사일: 비례항법(시선이 도는 빠르기에 비례해 꺾는다)으로 앞질러 날아간다. 대함 미사일은 바다 위를 낮게
 * - 근접 신관: 표적 옆을 스쳐 지나가는 순간(가장 가까워진 순간) 저절로 터진다. 피해는 직접 맞을 때의 60%
 *   신관은 누구 미사일이든 가리지 않아서, 내 기체 옆에서 터지면 나도 60%를 받는다 (적 미사일은 Phase 3)
 * - 토마호크(V): LOCK한 배에 아군 함정이 수평선 너머에서 쏜다. 해면을 따라 오다가 솟아올라 내리꽂는다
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
  // ---- 미사일 ----
  flying: [],            // 날아가는 미사일
  seek: { t: null, type: null, dir: new THREE.Vector3(0, 0, -1), prog: 0, locked: false, noWpn: false },
  refireT: 0,            // 다음 미사일까지 남은 시간
  supCool: 0,            // 토마호크 쿨다운 남은 시간
  supMsg: 0, supWhy: '', // 토마호크를 못 쓸 때 안내 (남은 시간, 이유)
  dryT: 0,               // LOCK 없이 우클릭했을 때 잠깐 안내
  lastSide: -1,          // 지난번에 쏜 날개 쪽 (다음엔 반대쪽부터)
  trailPool: [],
  booms: [],             // 최근 폭발 기록 (테스트·HUD용) { type, prox, kind, dmg }
  _acc: new THREE.Vector3(), _w: new THREE.Vector3(), _h: new THREE.Vector3(), _o: new THREE.Vector3(), _zero: new THREE.Vector3(), _fwd0: new THREE.Vector3(0, 0, -1),
  _m: new THREE.Vector3(), _d: new THREE.Vector3(), _r: new THREE.Vector3(), _u: new THREE.Vector3(), _f: new THREE.Vector3(),

  init: function () {
    const G = CONFIG.gun, n = Math.ceil(G.rate * G.life) + 8;
    for (let i = 0; i < n; i++) Wep.bullets.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), prev: new THREE.Vector3(), age: 0, tracer: false });
    Wep.streaks = new Fx.Streaks(Math.ceil(n / G.tracerEvery) + 4, [5.0, 1.9, 0.45]);
  },

  // 다시 시작할 때: 열을 식히고 날아가던 탄을 지우고 락온을 푼다 (날아가던 미사일은 그대로 간다)
  reset: function () {
    Wep.heat = 0; Wep.lock = 0; Wep.acc = 0; Wep.firing = false; Wep.wasDown = false;
    for (let i = 0; i < Wep.bullets.length; i++) Wep.bullets[i].alive = false;
    Wep.lead.on = false; Wep.lead.t = null;
    Wep.unlock(); Wep.refireT = 0; Wep.seek.dir.set(0, 0, -1);    // 다시 시작: 락온 원도 기수(처음 방향) 자리로
    // 미사일: 날아가던 것은 치우고(연기 꼬리는 제 수명만큼 남는다), 토마호크 쿨다운도 처음부터
    for (let i = 0; i < Wep.flying.length; i++) { const m = Wep.flying[i]; m.alive = false; World.scene.remove(m.mesh); if (m.trail) m.trail.owner = null; }
    Wep.flying.length = 0;
    Cam.msl = null;
    Wep.supCool = 0; Wep.supMsg = 0; Wep.dryT = 0;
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

    // 미사일: 락온 → 발사(우클릭/R) → 토마호크(V) → 날아가는 미사일
    Wep.refireT = Math.max(0, Wep.refireT - dt);
    Wep.supCool = Math.max(0, Wep.supCool - dt);
    Wep.supMsg = Math.max(0, Wep.supMsg - dt);
    Wep.dryT = Math.max(0, Wep.dryT - dt);
    if (!p.dead) Wep.seekStep(dt, p); else Wep.unlock();
    if (Input.pressed.KeyR || Input.pressed.Mouse2) {
      Input.pressed.KeyR = false; Input.pressed.Mouse2 = false;
      if (!p.dead && !Wep.fireMissile(p)) Wep.dryT = 0.8;
    }
    if (Input.pressed.KeyV) { Input.pressed.KeyV = false; if (!p.dead) Wep.support(p); }
    for (let i = Wep.flying.length - 1; i >= 0; i--) {
      const m = Wep.flying[i];
      Wep.flyMissile(m, dt);
      if (!m.alive) Wep.flying.splice(i, 1);
    }
  },

  /* ================= 미사일 ================= */
  // 종류 k의 쏠 수 있는 미사일 수
  count: function (jet, k) {
    let n = 0;
    for (let i = 0; i < jet.slots.length; i++) { const s = jet.slots[i]; if (s.type === k && s.loaded && !s.busy) n++; }
    return n;
  },
  // 표적 t(거리 dist)에 쓸 미사일: 고르는 순서대로 남아 있고 사거리 안인 첫 종류. 없으면 null
  pick: function (jet, t, dist) {
    const order = CONFIG.missilePick[t.kind];
    for (let i = 0; i < order.length; i++) {
      const k = order[i], R = CONFIG.missiles[k].range;
      if (dist >= R[0] && dist <= R[1] && Wep.count(jet, k) > 0) return k;
    }
    return null;
  },
  // 표적 종류에 쓸 수 있는 미사일의 가장 먼 사거리 (이보다 멀면 락온 후보가 아니다)
  maxRange: function (kind) {
    const order = CONFIG.missilePick[kind];
    let r = 0;
    for (let i = 0; i < order.length; i++) r = Math.max(r, CONFIG.missiles[order[i]].range[1]);
    return r;
  },
  unlock: function () { const S = Wep.seek; S.t = null; S.type = null; S.prog = 0; S.locked = false; S.noWpn = false; },

  // 표적 t의 노리는 점까지: 기수와의 각(rad), 거리. Wep._r에 방향(단위 벡터)을 남긴다
  _angTo: function (t, fs, fwd) {
    const to = Targets.aimPoint(t, Wep._r).sub(fs.pos), d = to.length();
    to.multiplyScalar(1 / Math.max(1e-6, d));
    return { a: Math.acos(Core.clamp(to.dot(fwd), -1, 1)), d: d };
  },

  /* 자동 락온 (계산마다)
   * 따라가는 표적이 있으면: 원이 표적 쪽으로 미끄러지고, 원이 표적에 닿아 있는 동안 락온이 찬다
   *   표적이 죽거나, 사거리 밖이거나, 기수에서 원 크기의 lose배보다 벌어지면 풀린다. 쓸 미사일이 바뀌면 다시 잡는다
   * 없으면: 원 가장자리(edge배) 안에서 원 크기 대비 기수에 가장 가까운 표적을 새로 잡는다 */
  seekStep: function (dt, p) {
    const S = Wep.seek, L = CONFIG.lock, fs = p.fs, D = Core.DEG;
    const fwd = Wep._f.set(0, 0, -1).applyQuaternion(fs.q);
    if (S.t) {
      let ok = S.t.alive;
      if (ok) {
        const g = Wep._angTo(S.t, fs, fwd), type = Wep.pick(p.jet, S.t, g.d);
        const cone = (type ? CONFIG.missiles[type].cone : L.idleCone) * D;
        if (g.a > cone * L.lose || g.d > Wep.maxRange(S.t.kind)) ok = false;
        else {
          if (type !== S.type) { S.type = type; S.prog = 0; S.locked = false; }
          S.dir.lerp(Wep._r, 1 - Math.exp(-L.slew * dt)).normalize();
          const off = Math.acos(Core.clamp(S.dir.dot(Wep._r), -1, 1));
          S.noWpn = !type;
          if (type && off < cone * 0.5) S.prog = Math.min(1, S.prog + dt / CONFIG.missiles[type].lockTime);
          S.locked = !!type && S.prog >= 1;
        }
      }
      if (!ok) Wep.unlock();
    }
    if (!S.t) {
      let best = null, bestK = L.edge, bestType = null;
      for (let i = 0; i < Targets.list.length; i++) {
        const t = Targets.list[i];
        if (!t.alive) continue;
        const g = Wep._angTo(t, fs, fwd);
        if (g.d > Wep.maxRange(t.kind)) continue;
        const type = Wep.pick(p.jet, t, g.d), k = g.a / ((type ? CONFIG.missiles[type].cone : L.idleCone) * D);
        if (k < bestK) { bestK = k; best = t; bestType = type; }
      }
      if (best) { S.t = best; S.type = bestType; S.prog = 0; S.locked = false; S.noWpn = !bestType; }
      else S.dir.lerp(fwd, 1 - Math.exp(-L.slew * 2 * dt)).normalize();      // 표적이 없으면 기수로 돌아온다
    }
  },

  // 우클릭/R: LOCK한 표적에 고른 미사일을 쏜다. 외부 파일론 먼저, 지난번과 반대쪽 날개 먼저
  fireMissile: function (p) {
    const S = Wep.seek;
    if (!S.locked || !S.type || Wep.refireT > 0) return false;
    let best = null, bestK = 9;
    for (let i = 0; i < p.jet.slots.length; i++) {
      const s = p.jet.slots[i];
      if (s.type !== S.type || !s.loaded || s.busy) continue;
      const k = (s.kind === 'ext' ? 0 : 2) + (Math.sign(s.home.x) === Wep.lastSide ? 1 : 0);
      if (k < bestK) { bestK = k; best = s; }
    }
    if (!best) return false;
    const type = S.type, target = S.t;
    Wep.lastSide = Math.sign(best.home.x);
    Wep.refireT = CONFIG.lock.refire;
    Jet.release(p.jet, best.i, function (jet, s) { Wep.fromSlot(p, s, type, target); });
    return true;
  },

  // 슬롯에서 떨어져 나온 미사일: 그 자리·기체 속도에서 아래로 살짝 밀려난 채 시작한다 (잠깐 뒤 점화)
  fromSlot: function (p, s, type, target) {
    const fs = p.fs, pos = Wep._o.copy(s.mesh.position).applyQuaternion(fs.q).add(fs.pos);
    const down = Wep._h.set(0, -1, 0).applyQuaternion(fs.q);
    const vel = Wep._w.copy(fs.vel).addScaledVector(down, s.kind === 'ext' ? 4 : 7);
    return Wep.launch(type, pos, vel, fs.q, target, { owner: 'player', drop: s.kind === 'ext' ? 0.3 : 0.2 });
  },

  /* 미사일 하나를 띄운다 (내 슬롯·토마호크·나중에 적 AI가 같이 쓴다)
   * target: 표적(Targets) 또는 Main.player, o: { owner: 'player'|'enemy'|'support', drop: 점화까지 떨어지는 시간, guide: false면 유도 안 함 } */
  launch: function (type, pos, vel, q, target, o) {
    o = o || {};
    const C = CONFIG.missiles[type], mesh = new THREE.Mesh(Jet.missileGeos[type], Jet.sharedMat);
    mesh.position.copy(pos); mesh.quaternion.copy(q);
    World.scene.add(mesh);
    const m = {
      type: type, C: C, mesh: mesh, pos: pos.clone(), prev: pos.clone(), vel: vel.clone(), age: 0, alive: true,
      target: target || null, aim: new THREE.Vector3(), lost: 0, owner: o.owner || 'player', drop: o.drop || 0, guide: o.guide !== false,
      trail: Wep.getTrail(), step: 0, phase: 'cruise'
    };
    if (m.target) Wep.tPos(m.target, m.aim); else m.aim.copy(pos).addScaledVector(vel, 10);
    Wep.flying.push(m);
    return m;
  },

  // 표적 다루기: 연습 표적과 내 기체(Main.player)를 같은 방식으로
  isPlayer: function (t) { return t === Main.player; },
  tPos: function (t, out) { return Wep.isPlayer(t) ? out.copy(t.fs.pos) : Targets.aimPoint(t, out); },
  tVel: function (t) { return Wep.isPlayer(t) ? t.fs.vel : t.vel; },
  tAlive: function (t) { return Wep.isPlayer(t) ? !t.dead : t.alive; },
  // 선분 a→b와 표적 겉면 사이 거리
  tGap: function (t, a, b) {
    if (Wep.isPlayer(t)) return Math.sqrt(Targets.segDist2(a, b, t.fs.pos, t.fs.pos)) - CONFIG.player.bodyR;
    return Targets.gap(t, a, b);
  },

  // 연기 꼬리: 미리 만든 것을 돌려 쓴다 (미사일이 터져도 꼬리는 제 수명만큼 남았다가 사라진다)
  getTrail: function () {
    for (let i = 0; i < Wep.trailPool.length; i++) { const tr = Wep.trailPool[i]; if (!tr.owner && tr.pts.length === 0) { tr.owner = true; return tr; } }
    if (Wep.trailPool.length >= 24) return null;
    const tr = new Fx.Trail({ max: 96, life: 2.4, width: 0.7, spread: 9, alpha: 0.75, color: [0.9, 0.91, 0.93], nearFade: [3, 14], soft: true });
    tr.owner = true;
    Wep.trailPool.push(tr);
    return tr;
  },

  /* 미사일 한 번의 계산
   * 1) 분리 직후 drop초는 엔진 없이 떨어진다  2) 속도: 엔진 시간 동안 가속, 그 뒤 coast로 느려진다
   * 3) 유도: 공대공은 3차원 비례항법 (a = nav × 시선 회전 × 미사일 속도) + 중력 보정
   *    바다 위를 나는 미사일은 옆으로만 비례항법, 위아래는 높이 맞추기. 가까워지면 갑판으로 (토마호크는 솟았다가 내리꽂는다)
   * 4) 신관: 직접 맞음 / 스쳐 지나가는 순간 근접 폭발 / 다른 표적에 부딪힘 / 바다 / 수명 끝 */
  flyMissile: function (m, dt) {
    const C = m.C, G = Flight.G;
    m.age += dt; m.step++;
    m.prev.copy(m.pos);
    if (m.age < m.drop) {
      m.vel.y -= G * dt;
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      return;
    }
    const tm = m.age - m.drop, motor = tm < C.burn;
    let spd = m.vel.length();
    spd = motor ? Math.min(Math.max(spd, C.speed * 0.25) + C.accel * dt, Math.max(C.speed, spd - 30 * dt)) : Math.max(0, spd - C.coast * dt);
    const live = m.target && Wep.tAlive(m.target);
    if (live) Wep.tPos(m.target, m.aim); else m.lost += dt;
    const a = Wep._acc.set(0, 0, 0);
    if (m.guide) {
      const tv = live ? Wep.tVel(m.target) : Wep._zero;
      const r = Wep._r.copy(m.aim).sub(m.pos), vrel = Wep._u.copy(tv).sub(m.vel);
      const hd = Math.hypot(r.x, r.z);
      if (C.skim && m.phase !== 'dive') {
        // 옆: 수평면 비례항법
        r.y = 0; vrel.y = 0;
        const vh = Wep._h.set(m.vel.x, 0, m.vel.z);
        const om = Wep._w.crossVectors(r, vrel).multiplyScalar(1 / Math.max(1, r.lengthSq()));
        a.crossVectors(om, vh).multiplyScalar(C.nav);
        // 위아래: 바다 위 skim m → (토마호크) 솟아오르기 → 내리꽂기 / (대함) 가까우면 갑판 높이로
        let alt = C.skim;
        if (C.popup) {
          if (hd < C.dive && live) m.phase = 'dive';
          else if (hd < C.popup) alt = C.popAlt;
        } else if (hd < 700) alt = m.aim.y;
        const vyWant = Core.clamp(0.7 * (alt - m.pos.y), -90, 45);
        a.y = 2.5 * (vyWant - m.vel.y) + G;
      }
      if (!C.skim || m.phase === 'dive') {
        const om = Wep._w.crossVectors(r, vrel).multiplyScalar(1 / Math.max(1, r.lengthSq()));
        a.crossVectors(om, m.vel).multiplyScalar(C.nav);
        // 표적이 옆·뒤에 있으면(쏜 직후 등) 시선 회전만으로는 늦으니 표적 쪽으로 직접 돈다
        const vd = Wep._h.copy(m.vel).normalize(), rd = Wep._o.copy(r).normalize(), c = vd.dot(rd);
        if (c < 0.85) a.addScaledVector(rd.addScaledVector(vd, -c), spd * 3);
        a.y += G;
      }
      // 진행 방향 성분은 빼고(속도는 위에서 정한다), 꺾는 힘은 maxG까지
      const vd = Wep._h.copy(m.vel).normalize();
      a.addScaledVector(vd, -a.dot(vd));
      const lim = C.maxG * G;
      if (a.lengthSq() > lim * lim) a.setLength(lim);
    }
    m.vel.addScaledVector(a, dt);
    m.vel.y -= G * dt;
    m.vel.setLength(Math.max(1, spd));
    m.pos.addScaledVector(m.vel, dt);
    // 모양·불꽃·연기
    m.mesh.position.copy(m.pos);
    m.mesh.quaternion.setFromUnitVectors(Wep._fwd0, Wep._h.copy(m.vel).normalize());
    const tail = Wep._o.copy(m.pos).addScaledVector(Wep._h, -Jet.MISSILES[m.type].len * 0.5);
    if (motor) Fx.pools.fire.spawn({ x: tail.x, y: tail.y, z: tail.z, vx: m.vel.x * 0.9, vy: m.vel.y * 0.9, vz: m.vel.z * 0.9, life: 0.05,
      s0: C.skim ? 0.45 : 0.7, s1: 0.25, c0: [5, 3.6, 1.6, 1], c1: [3.5, 1.4, 0.3, 0.8], c2: [1, 0.3, 0.05, 0] });
    if (m.trail && m.step % 3 === 0) m.trail.push(tail, motor ? (C.skim ? 0.22 : 1) : 0, Main.simTime);

    // 신관
    const armed = m.age > CONFIG.lock.arm;
    if (armed && live && Wep.fuze(m, m.target)) return;
    const pl = Main.player;
    if (armed && m.owner === 'enemy' && pl && !pl.dead && m.target !== pl && Wep.fuze(m, pl)) return;
    if (armed) { const o = Targets.hit(m.prev, m.pos, 0.5); if (o && o !== m.target) { Wep.detonate(m, o, 1); return; } }
    if (m.pos.y < 0.3) { Wep.detonate(m, null, 0); return; }
    const slow = !C.skim && !motor && spd < 150;
    if (m.age > C.life || slow || m.lost > 2 || (!live && m.target && m.aim.distanceTo(m.pos) < 40)) Wep.detonate(m, null, 0);
  },

  /* 신관 하나: 이번에 지나간 선분과 표적 겉면의 가장 가까운 거리 g
   *  g ≤ 0.5m → 직접 맞음 (피해 100%)
   *  g < fuze 이고 끝점이 그보다 멀다 = 이번 계산 안에서 가장 가까운 순간을 지났다 → 근접 폭발 (60%)
   *  (계속 다가가는 중이면 아직 터지지 않는다. 그대로 맞으면 100%) */
  fuze: function (m, t) {
    const g = Wep.tGap(t, m.prev, m.pos);
    if (g <= 0.5) { Wep.detonate(m, t, 1); return true; }
    if (g < m.C.fuze && Wep.tGap(t, m.pos, m.pos) > g + 0.05) { Wep.detonate(m, t, CONFIG.proxMul); return true; }
    return false;
  },

  // 터진다: 폭발 효과, 맞은 표적에 피해. 내 기체가 신관 반경 안에 있으면 나도 60%를 받는다
  detonate: function (m, victim, mul) {
    m.alive = false;
    World.scene.remove(m.mesh);
    if (m.trail) m.trail.owner = null;
    // 폭발 모양: 배에 맞으면 'hit', 바다 가까이에서 안 맞고 터지면 'water', 나머지는 공중 폭발
    const ship = victim && !Wep.isPlayer(victim) && victim.kind !== 'air';
    Fx.explode(m.pos, m.vel, m.C.blast, ship ? 'hit' : (!victim && m.pos.y < 25) ? 'water' : 'air', { debris: ship ? 4 : 0 });
    let dmg = 0;
    if (victim) {
      dmg = m.C.dmg * mul;
      if (Wep.isPlayer(victim)) Main.hurt(dmg, m.pos);
      else {
        victim.flash = 0.3;
        const killed = Targets.damage(victim, dmg, m.pos);
        // 대함 무기가 배에 맞으면 'SPLASH'(무기 명중). 공중 표적은 격추됐을 때만 (Targets.damage가 알린다)
        if (ship && !killed && m.owner !== 'enemy') Hud.call('SPLASH', victim.name + ' HIT');
      }
    }
    const pl = Main.player;
    if (pl && !pl.dead && victim !== pl && pl.fs.pos.distanceTo(m.pos) - CONFIG.player.bodyR < m.C.fuze) Main.hurt(m.C.dmg * CONFIG.proxMul, m.pos);
    Wep.booms.push({ type: m.type, prox: !!victim && mul < 1, kind: victim ? (Wep.isPlayer(victim) ? 'player' : victim.kind) : null, dmg: dmg, t: Main.simTime });
    if (Wep.booms.length > 20) Wep.booms.shift();
  },

  // V: 토마호크 지원 사격. LOCK한 배에만, 쿨다운 support.cooldown초
  // 내 뒤쪽 비스듬히, 표적에서 dist(m) 떨어진 수평선 너머 바다 위에서 출발한다
  support: function (p) {
    const S = Wep.seek, SP = CONFIG.support, C = CONFIG.missiles.tlam;
    if (Wep.supCool > 0) { Wep.supMsg = 1.5; Wep.supWhy = 'WAIT'; return false; }
    if (!S.locked || !S.t || S.t.kind === 'air') { Wep.supMsg = 1.5; Wep.supWhy = 'LOCK SHIP'; return false; }
    const t = S.t, from = Wep._d.copy(p.fs.pos).sub(t.pos);
    from.y = 0;
    if (from.lengthSq() < 1) from.set(0, 0, 1);
    from.normalize().applyAxisAngle(Wep._o.set(0, 1, 0), 0.45);
    const pos = Wep._m.copy(t.pos).addScaledVector(from, SP.dist);
    pos.y = C.skim;
    const vel = Wep._w.copy(from).multiplyScalar(-C.speed);
    const q = new THREE.Quaternion().setFromUnitVectors(Wep._fwd0, Wep._h.copy(from).negate());
    Wep.launch('tlam', pos, vel, q, t, { owner: 'support' });
    Wep.supCool = SP.cooldown;
    return true;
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
