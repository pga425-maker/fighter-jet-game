/* ==========================================================================
 * 연습 표적 (Phase 2): 적 AI(Phase 3)가 생기기 전에 무기를 시험할 대상
 * - 드론(air): 주황·흰색 소형 무인 표적기. 정해진 원을 그리며 날고, 돌 때 기울어진다
 * - 표적함(ship): 퇴역 호위함 느낌의 약 110m 배. 천천히 나아가며 파도에 흔들린다
 * - 대형 표적함(big): 약 250m 평갑판 바지선. 항공모함급 대함 미사일 시험용 (진짜 항공모함 모델은 Phase 4)
 * - 표적 종류(kind)는 무기가 알맞은 미사일을 고르는 데 쓴다 (air → 공대공, ship → 대함, big → 대형 대함)
 * - 맞으면 체력이 줄고, 절반 아래면 연기가 나고, 0이면 폭발(배는 불타며 가라앉는다)
 * - 한 무리를 다 잡으면 몇 초 뒤 다음 무리가 나오고 미사일이 다시 채워진다
 * 모델 좌표: 기수(뱃머리) -Z, 오른쪽 +X, 위 +Y (m). 배는 물에 잠기는 선 y = 0
 * ========================================================================== */
const Targets = {
  list: [],               // 살아 있거나 가라앉는 중인 표적
  wave: 0,
  kills: 0,
  nextWaveT: -1,          // 다음 무리까지 남은 시간 (-1이면 대기 아님)
  mat: null,
  geos: {},
  _v: new THREE.Vector3(), _w: new THREE.Vector3(), _e: new THREE.Euler(0, 0, 0, 'YXZ'),

  // 종류별 성질: hp 체력, r 대략 크기(레이더·HUD 상자), name HUD 이름
  TYPES: {
    air: { name: 'DRONE', hp: 60, palette: ['#e2561e', '#e9e7e1', '#26282c', '#8e8f8c'] },
    ship: { name: 'SHIP', hp: 900, palette: ['#6d747b', '#e2561e', '#3c4045', '#9aa0a6'] },
    big: { name: 'HEAVY', hp: 3000, palette: ['#5f666d', '#e2561e', '#3a3e43', '#8d949a'] }
  },

  /* ---------- 모델 (모양은 종류별로 한 번만 만들어 같이 쓴다) ----------
   * 칠 영역: 0 바탕색, 1 주황(표적 표시), 2 어두운 부분, 3 밝은 회색·금속 */
  // 소형 표적 드론: 길이 약 8m, 날개폭 약 7m. 몸통 위에 엔진 하나, V자 꼬리
  droneGeo: function () {
    const b = new Jet.Builder(), rot = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
    const at = function (x, y, z) { return rot.clone().setPosition(x, y, z); };
    b.addGeo(new THREE.CylinderGeometry(0.42, 0.36, 5.2, 14, 1, true), at(0, 0, 0.4), 1);        // 몸통 (흰색)
    b.addGeo(new THREE.ConeGeometry(0.42, 1.8, 14, 1, true), at(0, 0, -3.1), 0);                // 기수 (주황)
    b.addGeo(new THREE.ConeGeometry(0.36, 0.9, 14, 1, true).rotateX(Math.PI), at(0, 0, 3.45), 2);  // 꼬리 끝
    b.addGeo(new THREE.CylinderGeometry(0.3, 0.26, 2.0, 12, 1, false), at(0, 0.62, 1.7), 2);     // 엔진
    b.addGeo(new THREE.CylinderGeometry(0.31, 0.31, 0.25, 12, 1, true), at(0, 0.62, 0.75), 3);   // 엔진 흡입구 테
    for (const sx of [1, -1]) {
      b.panel([sx * 0.35, -0.05, -0.6], [sx * 3.5, -0.02, 0.55], 1.7, 0.7, 0.14, 0.06, 0);       // 주날개 (주황)
      b.panel([sx * 0.2, 0.25, 2.3], [sx * 1.15, 1.25, 3.05], 1.1, 0.55, 0.09, 0.05, 0);         // V 꼬리
    }
    return b.build(Targets.TYPES.air.palette);
  },

  // 배 몸통: 뱃머리(-Z)부터 고물(+Z)까지 단면을 이어 붙인다. st: [z, 반폭, 갑판 높이], keel: 바닥 깊이
  hull: function (b, st, keel) {
    const rings = [];
    for (let i = 0; i < st.length; i++) {
      const z = st[i][0], w = Math.max(0.05, st[i][1]), d = st[i][2];
      // 오른쪽 갑판 끝 → 물선 → 배 밑 둥근 곳 → 용골 → 왼쪽 … → 왼쪽 갑판 끝 (마지막 변이 갑판이 된다)
      rings.push({ p: [[w, d, z], [w * 0.97, 0, z], [w * 0.74, keel * 0.7, z], [0, keel, z], [-w * 0.74, keel * 0.7, z], [-w * 0.97, 0, z], [-w, d, z]],
        c: [0, (d + keel) / 2, z] });
    }
    b.loft(rings, 0, 0, 0);
  },

  // 표적함: 길이 약 110m. 앞 포탑, 함교, 굴뚝, 뒤쪽 격납고. 함교 지붕·굴뚝에 주황 표적 표시
  shipGeo: function () {
    const b = new Jet.Builder();
    Targets.hull(b, [[-56, 0.05, 8.5], [-48, 3.2, 8], [-36, 5.6, 7.4], [-18, 6.6, 7], [10, 6.7, 7], [34, 6.3, 7], [52, 5.4, 7.2]], -4.2);
    b.box(-6.2, 6.2, 6.95, 7.05, -36, 52, 2);                       // 갑판 (어두운 회색)
    b.box(-4.2, 4.2, 7, 14, -16, 2, 3);                             // 함교
    b.box(-4.25, 4.25, 13.9, 14.3, -16, 2, 1);                      // 함교 지붕 주황
    b.box(-1.0, 1.0, 14, 24, -9, -6, 3);                            // 돛대
    b.box(-2.4, 2.4, 7, 17, 7, 14, 3);                              // 굴뚝
    b.box(-2.45, 2.45, 15.5, 17.2, 7, 14, 1);                       // 굴뚝 띠 주황
    b.box(-4.6, 4.6, 7, 12, 22, 36, 3);                             // 격납고
    b.box(-2.0, 2.0, 7, 9.2, -33, -27, 3);                          // 포탑
    b.addGeo(new THREE.CylinderGeometry(0.22, 0.22, 7, 8), new THREE.Matrix4().makeRotationX(-Math.PI / 2 + 0.08).setPosition(0, 8.4, -33.5), 2);  // 포신
    b.box(-6.75, -6.55, 2.0, 4.5, -30, 40, 1);                      // 옆구리 주황 띠 (양쪽)
    b.box(6.55, 6.75, 2.0, 4.5, -30, 40, 1);
    return b.build(Targets.TYPES.ship.palette);
  },

  // 대형 표적함: 길이 약 250m 평갑판. 오른쪽에 작은 관제탑, 갑판에 주황 X 표시
  bigGeo: function () {
    const b = new Jet.Builder();
    Targets.hull(b, [[-124, 0.1, 15], [-112, 9, 15], [-90, 15.5, 15], [-40, 17, 15], [60, 17, 15], [110, 15.5, 15], [124, 14, 15]], -9);
    b.box(-21, 22, 15, 17.5, -118, 120, 0);                         // 넓은 평갑판 (배 몸통보다 옆으로 나온다)
    b.box(-20.8, 21.8, 17.5, 17.6, -116, 118, 2);                   // 갑판 바닥 어두운 칠
    b.box(15, 21, 17.5, 32, -6, 30, 3);                             // 관제탑
    b.box(17, 19, 32, 44, 6, 12, 3);                                // 돛대
    b.box(14.9, 21.1, 29, 31, -6, 30, 1);                           // 관제탑 주황 띠
    // 갑판의 큰 주황 X (표적 표시): 비스듬한 띠 두 개를 얇은 상자 조각으로
    for (let i = -8; i <= 8; i++) {
      const z = i * 5;
      b.box(-2 + i * 1.6, 2 + i * 1.6, 17.6, 17.7, z - 2.5, z + 2.5, 1);
      b.box(-2 - i * 1.6, 2 - i * 1.6, 17.6, 17.7, z - 2.5, z + 2.5, 1);
    }
    b.box(-22.6, -21.9, 9, 13, -100, 100, 1);                       // 옆구리 주황 띠
    b.box(21.9, 22.6, 9, 13, -100, 100, 1);
    return b.build(Targets.TYPES.big.palette);
  },

  init: function () {
    Targets.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.15, envMapIntensity: 0.35 });
    Targets.geos = { air: Targets.droneGeo(), ship: Targets.shipGeo(), big: Targets.bigGeo() };
    Targets.startWave(1);
  },

  /* ---------- 표적 만들기·무리 ---------- */
  // 피격 판정 모양: 캡슐(선분 + 반지름) 몇 개. 표적 좌표 기준
  CAPS: {
    air: [{ a: [0, 0.1, -3.6], b: [0, 0.1, 3.4], r: 0.9 }, { a: [-3.4, 0, 0.3], b: [3.4, 0, 0.3], r: 0.6 }],
    ship: [{ a: [0, 2, -50], b: [0, 2, 48], r: 6.5 }, { a: [0, 10, -16], b: [0, 10, 34], r: 5 }],
    big: [{ a: [0, 6, -115], b: [0, 6, 115], r: 17 }, { a: [18, 25, -6], b: [18, 25, 30], r: 7 }]
  },

  make: function (kind, o) {
    const T = Targets.TYPES[kind], mesh = new THREE.Mesh(Targets.geos[kind], Targets.mat);
    World.scene.add(mesh);
    const t = {
      kind: kind, name: T.name, hp: T.hp, hpMax: T.hp, alive: true, dying: 0, root: mesh,
      pos: new THREE.Vector3(o.x, o.y, o.z), vel: new THREE.Vector3(), q: new THREE.Quaternion(),
      heading: o.heading, speed: o.speed, turn: o.turn || 0, phase: Core.rnd() * 6.3,
      alt: o.y, bank: 0, pitch: 0, flash: 0, smokeT: 0, wakeT: 0, sinkRoll: (Core.rnd() < 0.5 ? -1 : 1),
      caps: Targets.CAPS[kind], radius: kind === 'air' ? 4 : kind === 'ship' ? 56 : 125
    };
    Targets.list.push(t);
    Targets.pose(t, 0);
    return t;
  },

  // 내 기체 앞쪽에 무리를 놓는다: 드론 3대(무리마다 1대씩 늘어 최대 6대), 표적함 2척, 대형 표적함 1척
  startWave: function (n) {
    const C = CONFIG.targets, p = Main.player, R = Core.rnd;
    Targets.wave = n;
    Targets.nextWaveT = -1;
    const fwd = p ? Targets._v.set(0, 0, -1).applyQuaternion(p.fs.q) : Targets._v.set(0, 0, -1);
    const base = Math.atan2(fwd.x, -fwd.z), px = p ? p.fs.pos.x : 0, pz = p ? p.fs.pos.z : 0;
    const around = function (dMin, dMax, spread) {
      const a = base + (R() * 2 - 1) * spread * Core.DEG, d = dMin + R() * (dMax - dMin);
      return { x: px + Math.sin(a) * d, z: pz - Math.cos(a) * d, h: R() * Math.PI * 2 };
    };
    const nd = Math.min(C.droneMax, C.drones + n - 1);
    for (let i = 0; i < nd; i++) {
      const s = around(C.droneDist[0], C.droneDist[1], 55);
      Targets.make('air', { x: s.x, z: s.z, y: C.droneAlt[0] + R() * (C.droneAlt[1] - C.droneAlt[0]), heading: s.h,
        speed: C.droneSpeed[0] + R() * (C.droneSpeed[1] - C.droneSpeed[0]),
        turn: (R() < 0.5 ? -1 : 1) / (C.droneTurnR[0] + R() * (C.droneTurnR[1] - C.droneTurnR[0])) });
    }
    for (let i = 0; i < C.ships; i++) {
      const s = around(C.shipDist[0], C.shipDist[1], 40);
      Targets.make('ship', { x: s.x, z: s.z, y: 0, heading: s.h, speed: C.shipSpeed, turn: (R() * 2 - 1) * 0.004 });
    }
    const s = around(C.bigDist[0], C.bigDist[1], 30);
    Targets.make('big', { x: s.x, z: s.z, y: 0, heading: s.h, speed: C.bigSpeed, turn: (R() * 2 - 1) * 0.002 });
    if (p) Jet.reload(p.jet);
    if (n > 1) Main.toast('표적 무리 ' + n + ' · 미사일 다시 채움', 3);
  },

  alive: function () {
    let n = 0;
    for (let i = 0; i < Targets.list.length; i++) if (Targets.list[i].alive) n++;
    return n;
  },

  /* ---------- 움직임 ---------- */
  update: function (dt) {
    const C = CONFIG.targets;
    for (let i = Targets.list.length - 1; i >= 0; i--) {
      const t = Targets.list[i];
      if (t.kind === 'air') Targets.flyDrone(t, dt); else Targets.sail(t, dt);
      if (t.flash > 0) t.flash -= dt;                 // 탄에 맞으면 HUD 상자가 잠깐 하얗게
      if (!t.alive && t.dying > (t.kind === 'air' ? 0 : C.sinkTime)) {
        World.scene.remove(t.root);
        Targets.list.splice(i, 1);
      }
    }
    if (Targets.nextWaveT > 0) {
      Targets.nextWaveT -= dt;
      if (Targets.nextWaveT <= 0) Targets.startWave(Targets.wave + 1);
    } else if (Targets.nextWaveT < 0 && Targets.alive() === 0) Targets.nextWaveT = C.waveDelay;
  },

  // 드론: 일정한 선회 + 느린 흔들림으로 크게 원을 그린다. 경사각은 tanφ = ωV/g
  flyDrone: function (t, dt) {
    t.phase += dt;
    const w = t.turn * t.speed * (1 + 0.45 * Math.sin(t.phase * 0.21));
    t.heading += w * dt;
    const climb = Core.clamp((t.alt + 120 * Math.sin(t.phase * 0.13) - t.pos.y) * 0.3, -25, 25);
    t.vel.set(Math.sin(t.heading) * t.speed, climb, -Math.cos(t.heading) * t.speed);
    t.pos.addScaledVector(t.vel, dt);
    t.bank = Core.damp(t.bank, Math.atan(w * t.speed / 9.81), 3, dt);
    t.pitch = Math.atan2(climb, t.speed);
    Targets.pose(t, dt);
    if (t.hp < t.hpMax * 0.5) Targets.smoke(t, dt, 0.06, 2.5);
  },

  // 배: 천천히 나아가며 살짝 방향을 튼다. 파도에 앞뒤·좌우로 흔들린다. 격침되면 불타며 기울어 가라앉는다
  sail: function (t, dt) {
    t.phase += dt;
    const big = t.kind === 'big', C = CONFIG.targets;
    if (t.alive) {
      t.heading += t.turn * dt;
      t.vel.set(Math.sin(t.heading) * t.speed, 0, -Math.cos(t.heading) * t.speed);
      t.pos.addScaledVector(t.vel, dt);
      const k = big ? 0.35 : 1;
      t.pitch = 0.012 * k * Math.sin(t.phase * 0.7);
      t.bank = 0.02 * k * Math.sin(t.phase * 0.53 + 1);
      t.pos.y = 0.35 * k * Math.sin(t.phase * 0.9);
      if (t.hp < t.hpMax * 0.5) Targets.smoke(t, dt, big ? 0.05 : 0.08, big ? 14 : 9);
      Targets.wake(t, dt);
    } else {
      t.dying += dt;
      while (t.secondary && t.secondary.length && t.dying >= t.secondary[0]) {
        t.secondary.shift();
        const L = big ? 100 : 45, R = Core.rnd;
        Fx.explode(Targets.local(t, (R() * 2 - 1) * 5, 8 + R() * 6, (R() * 2 - 1) * L, Targets._w), null, (big ? 1.6 : 1.1) * (0.7 + R() * 0.6), 'hit', { debris: 2 });
      }
      const u = Core.clamp(t.dying / C.sinkTime, 0, 1);
      t.vel.multiplyScalar(Math.exp(-0.5 * dt));
      t.pos.addScaledVector(t.vel, dt);
      t.pos.y = -u * u * (big ? 45 : 26);
      t.bank = t.sinkRoll * u * 0.45;
      t.pitch = -u * 0.08;
      if (u < 0.8) Targets.smoke(t, dt, 0.03, big ? 22 : 14);
    }
    Targets.pose(t, dt);
  },

  pose: function (t) {
    t.q.setFromEuler(Targets._e.set(t.pitch, -t.heading, -t.bank, 'YXZ'));
    t.root.position.copy(t.pos);
    t.root.quaternion.copy(t.q);
  },

  // 검은 연기 (every초마다 한 줌). size: 퍼프 크기 (m)
  smoke: function (t, dt, every, size) {
    t.smokeT -= dt;
    if (t.smokeT > 0) return;
    t.smokeT = every;
    const R = Core.rnd, air = t.kind === 'air';
    const p = air ? t.pos : Targets.local(t, (R() * 2 - 1) * 4, 8, (R() * 2 - 1) * (t.kind === 'big' ? 60 : 25), Targets._w);
    Fx.pools.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: air ? t.vel.x * 0.2 : 0, vy: air ? t.vel.y * 0.2 : 4 + R() * 3, vz: air ? t.vel.z * 0.2 : 0,
      life: air ? 2.2 : 6, s0: size * 0.5, s1: size * (air ? 2.2 : 3.2), drag: air ? 1.5 : 0.3, rise: air ? 0.5 : 1.5,
      c0: [0.12, 0.11, 0.10, 0.0], c1: [0.08, 0.075, 0.07, 0.7], c2: [0.14, 0.14, 0.14, 0] });
    if (!air && R() < 0.5) {
      Fx.pools.fire.spawn({ x: p.x, y: p.y - 1, z: p.z, vx: 0, vy: 3, vz: 0, life: 0.7 + R() * 0.5, s0: size * 0.35, s1: size * 0.6, rise: 2,
        c0: [3.2, 1.6, 0.4, 0.9], c1: [2.0, 0.6, 0.1, 0.6], c2: [0.4, 0.1, 0.02, 0] });
    }
  },

  // 뱃머리 양쪽과 고물에서 하얀 물보라
  wake: function (t, dt) {
    t.wakeT -= dt;
    if (t.wakeT > 0) return;
    t.wakeT = 0.35;
    const big = t.kind === 'big', L = big ? 118 : 52, Wd = big ? 17 : 6.5, R = Core.rnd;
    const spots = [[Wd * 0.5, -L * 0.85], [-Wd * 0.5, -L * 0.85], [0, L]];
    for (let i = 0; i < spots.length; i++) {
      const p = Targets.local(t, spots[i][0], 0.6, spots[i][1], Targets._w);
      Fx.pools.smoke.spawn({ x: p.x, y: 0.8, z: p.z, vx: (R() - 0.5) * 2, vy: 0.4, vz: (R() - 0.5) * 2, life: 4 + R() * 2,
        s0: big ? 9 : 5, s1: big ? 30 : 16, drag: 0.4, c0: [0.9, 0.93, 0.96, 0.5], c1: [0.86, 0.9, 0.93, 0.3], c2: [0.8, 0.85, 0.9, 0] });
    }
  },

  // 표적 좌표 (x, y, z) → 월드 좌표
  local: function (t, x, y, z, out) { return out.set(x, y, z).applyQuaternion(t.q).add(t.pos); },

  /* ---------- 맞히기 ---------- */
  // 두 선분 사이 가장 가까운 거리의 제곱 (p0-p1, q0-q1)
  segDist2: function (p0, p1, q0, q1) {
    const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z, vx = q1.x - q0.x, vy = q1.y - q0.y, vz = q1.z - q0.z;
    const wx = p0.x - q0.x, wy = p0.y - q0.y, wz = p0.z - q0.z;
    const a = ux * ux + uy * uy + uz * uz, b = ux * vx + uy * vy + uz * vz, c = vx * vx + vy * vy + vz * vz;
    const d = ux * wx + uy * wy + uz * wz, e = vx * wx + vy * wy + vz * wz, D = a * c - b * b;
    let s, t;
    if (a < 1e-9) { s = 0; t = c > 1e-9 ? Core.clamp(e / c, 0, 1) : 0; }      // 첫 선분이 점
    else if (c < 1e-9) { t = 0; s = Core.clamp(-d / a, 0, 1); }              // 둘째 선분이 점
    else {
      s = D > 1e-9 ? Core.clamp((b * e - c * d) / D, 0, 1) : 0;
      t = c > 1e-9 ? (b * s + e) / c : 0;
      if (t < 0) { t = 0; s = Core.clamp(-d / a, 0, 1); } else if (t > 1) { t = 1; s = Core.clamp((b - d) / a, 0, 1); }
    }
    const dx = wx + ux * s - vx * t, dy = wy + uy * s - vy * t, dz = wz + uz * s - vz * t;
    return dx * dx + dy * dy + dz * dz;
  },

  _q0: new THREE.Vector3(), _q1: new THREE.Vector3(),
  // a→b 선분(총알이 한 걸음에 지나간 길)이 맞힌 표적. pad: 판정을 이만큼(m) 넓힌다. 없으면 null
  hit: function (a, b, pad) {
    pad = pad || 0;
    for (let i = 0; i < Targets.list.length; i++) {
      const t = Targets.list[i];
      if (!t.alive) continue;
      // 먼저 큰 공으로 걸러낸다
      if (Targets.segDist2(a, b, t.pos, t.pos) > (t.radius + pad + 20) * (t.radius + pad + 20)) continue;
      for (let k = 0; k < t.caps.length; k++) {
        const c = t.caps[k];
        Targets.local(t, c.a[0], c.a[1], c.a[2], Targets._q0);
        Targets.local(t, c.b[0], c.b[1], c.b[2], Targets._q1);
        if (Targets.segDist2(a, b, Targets._q0, Targets._q1) < (c.r + pad) * (c.r + pad)) return t;
      }
    }
    return null;
  },

  // 선분 a→b와 표적 t 겉면 사이의 가장 가까운 거리 (m, 겉면 안이면 0 이하). 미사일 신관이 쓴다
  gap: function (t, a, b) {
    let best = 1e9;
    for (let k = 0; k < t.caps.length; k++) {
      const c = t.caps[k];
      Targets.local(t, c.a[0], c.a[1], c.a[2], Targets._q0);
      Targets.local(t, c.b[0], c.b[1], c.b[2], Targets._q1);
      best = Math.min(best, Math.sqrt(Targets.segDist2(a, b, Targets._q0, Targets._q1)) - c.r);
    }
    return best;
  },

  // 미사일이 노리는 점 (배는 갑판 위 가운데쯤)
  AIM: { air: [0, 0, 0], ship: [0, 6, 4], big: [0, 9, 0] },
  aimPoint: function (t, out) { const a = Targets.AIM[t.kind]; return Targets.local(t, a[0], a[1], a[2], out); },

  // 피해를 준다. 체력이 0이 되면 폭발. 격추했으면 true
  damage: function (t, amount, at) {
    if (!t.alive) return false;
    t.hp -= amount;
    if (t.hp > 0) return false;
    t.hp = 0; t.alive = false; t.dying = 0;
    Targets.kills++;
    Hud.call('SPLASH', t.name + (t.kind === 'air' ? ' DESTROYED' : ' SUNK'));
    if (t.kind === 'air') {
      Fx.explode(t.pos, t.vel, 0.9, 'air', { debris: 7 });
      t.root.visible = false;
      t.dying = 1;
    } else {
      // 배: 맞은 곳에서 큰 폭발, 그 뒤 몇 초에 걸쳐 배 여기저기서 2차 폭발 (탄약·연료가 차례로 터진다)
      const big = t.kind === 'big';
      Fx.explode(at || t.pos, null, big ? 3 : 2, 'hit', { debris: big ? 9 : 6 });
      t.secondary = big ? [0.7, 1.6, 2.4, 3.9, 5.5] : [0.6, 1.5, 2.9];
    }
    return true;
  },

  // 내 기체가 표적에 부딪혔는지 (r: 내 기체 크기)
  collide: function (pos, r) { return Targets.hit(pos, pos, r) !== null; }
};
