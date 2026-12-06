/* ==========================================================================
 * 메인: 부팅, 메인 루프(물리는 고정 간격, 그리기는 60fps 상한), 추락·다시 시작, 그래픽 설정(저사양 모드)
 * 입력은 Input(87_input.js), 카메라는 Cam(88_camera.js)이 맡는다
 * ========================================================================== */
const Main = {
  simTime: 0,        // 게임 안에서 흐른 시간 (초)
  acc: 0,            // 아직 계산하지 않고 남은 시간
  lastT: 0,          // 지난 프레임 시각 (ms)
  timeScale: 1,      // 1보다 작으면 슬로모션
  frames: 0,         // 그린 프레임 수 (테스트용)
  player: null,      // 내 전투기
  hold: false,       // true면 게임 시간이 멈춘다 (화면은 계속 그림. 테스트용)
  paused: false,     // 일시정지 (Esc로 마우스 잠금이 풀리면)
  quality: CONFIG.render.quality,   // 그래픽 설정: auto / high / low
  low: false,        // 지금 저사양 모드로 그리는지
  // 성능 재기: 한 프레임에 든 시간(ms, 부드럽게 평균)과 최근 몇 초 평균 fps
  perf: { fps: 0, frame: 0, sim: 0, view: 0, draw: 0, winT: 0, winN: 0, upT: 0 },
  toastT: 0,

  boot: function () {
    try { World.init(); }
    catch (err) {
      console.error(err);
      Core.fatal('이 브라우저에서 WebGL을 시작할 수 없습니다. 하드웨어 가속이 켜져 있는지 확인해 주세요.');
      return;
    }
    Clouds.init();
    Fx.init();
    Wep.init();
    Main.spawnPlayer();
    Targets.init();
    Input.init();
    Hud.init();
    Main.setQuality(Main.quality);
    requestAnimationFrame(Main.frame);
  },

  setPaused: function (on) { Main.paused = !!on; },

  /* ---------- 그래픽 설정 ---------- */
  // q: 'auto'(높음으로 시작해 느리면 낮춤) / 'high' / 'low'
  setQuality: function (q) {
    Main.quality = q;
    Main.applyLow(q === 'low');
    Main.perf.upT = 0; Main.perf.winT = 0; Main.perf.winN = 0;
  },
  cycleQuality: function () {
    const order = ['auto', 'high', 'low'];
    Main.setQuality(order[(order.indexOf(Main.quality) + 1) % order.length]);
  },
  applyLow: function (low) {
    Main.low = !!low;
    World.setLow(Main.low);
    Clouds.setLow(Main.low);
    Hud.resize();
    Fx.k = Main.low ? CONFIG.render.low.particles : 1;
    Main.gfxLabel();
  },
  gfxLabel: function () {
    const name = { auto: '자동', high: '높음', low: '낮음 (저사양)' }[Main.quality];
    const now = Main.quality === 'auto' ? ' · 지금 ' + (Main.low ? '저사양' : '높음') : '';
    const fps = Main.perf.fps ? ' · ' + Math.round(Main.perf.fps) + 'fps' : '';
    Core.$('gfx-btn').textContent = '그래픽: ' + name + now + fps;
  },
  toast: function (msg, sec) {
    const el = Core.$('toast');
    el.textContent = msg;
    el.classList.remove('off');
    Main.toastT = sec || 4;
  },

  // 그린 프레임 사이 간격(ms)으로 fps를 재고, 자동 설정이면 느릴 때 저사양으로 바꾼다
  measure: function (gap, dt) {
    const P = Main.perf, A = CONFIG.render.autoLow;
    if (Main.toastT > 0 && (Main.toastT -= dt) <= 0) Core.$('toast').classList.add('off');
    if (!gap || gap > CONFIG.sim.maxFrameDt * 1000 || document.hidden) return;   // 탭을 떠났다 온 프레임은 빼고 잰다
    P.upT += gap / 1000;
    P.winT += gap / 1000; P.winN++;
    if (P.winT < A.window) return;
    P.fps = P.winN / P.winT;
    P.winT = 0; P.winN = 0;
    if (Main.quality === 'auto' && !Main.low && P.upT > A.after + A.window && P.fps < A.minFps) {
      Main.applyLow(true);
      Main.toast('화면이 느려서 저사양 그래픽으로 바꿨습니다 (Esc → 그래픽에서 바꿀 수 있음)');
    }
    Main.gfxLabel();
  },

  // 내 전투기를 만든다 (모델·베이퍼는 한 번만 만들고, 다시 시작할 때는 respawn으로 상태만 되돌린다)
  spawnPlayer: function () {
    const jet = Jet.create();
    World.scene.add(jet.root);
    Main.player = {
      jet: jet, fs: null, inp: null,
      vapor: [new Fx.Trail({ life: 0.3 }), new Fx.Trail({ life: 0.3 })],   // 날개 끝 베이퍼 (오른쪽, 왼쪽). 금방 흩어진다
      dead: false, deadT: 0, deadPos: new THREE.Vector3(), lastVel: new THREE.Vector3(),
      hp: CONFIG.player.hp, hurtT: 0             // 체력, 맞은 뒤 화면이 붉게 번쩍이는 남은 시간
    };
    Main.respawn();
  },

  // 바다 위 600m를 230m/s로, 해 쪽에서 25° 돌린 방향으로 날며 (다시) 시작한다
  respawn: function () {
    const p = Main.player, fs = Flight.create();
    const heading = (CONFIG.env.presets[World.envKey].sun[0] + 25) * Core.DEG;
    Flight.place(fs, 0, 600, 0, heading, 230);
    fs.thrust = CONFIG.flight.thrustMil * 0.8;
    p.fs = fs; p.inp = Flight.input();
    p.dead = false; p.deadT = 0;
    p.hp = CONFIG.player.hp; p.hurtT = 0;
    p.jet.root.visible = true;
    Jet.reload(p.jet);                                  // 다시 시작하면 미사일도 다시 채운다
    Wep.reset();
    Input.resetAim(fs);
    Cam.ready = false;
    Main.syncPlayer();
  },

  // 바다에 부딪힘: 폭발하고 잠시 뒤 다시 시작
  crash: function () {
    const p = Main.player;
    p.dead = true; p.deadT = 0;
    p.deadPos.copy(p.fs.pos);
    Fx.explode(p.fs.pos, p.lastVel, 1.4, null, { debris: 6 });
    p.jet.root.visible = false;
  },

  // 외부 파일론에 달린 미사일 양 (항력·레이더 반사에 들어간다). 큰 미사일일수록 store 배율만큼 더 센다
  countStores: function (jet) {
    let n = 0;
    for (let i = 0; i < jet.slots.length; i++) { const s = jet.slots[i]; if (s.kind === 'ext' && s.loaded) n += CONFIG.missiles[s.type].store; }
    return n;
  },

  // 내 기체가 피해를 받는다 (미사일 직접·근접). 체력이 0이면 공중에서 폭발
  hurt: function (dmg, at) {
    const p = Main.player;
    if (!p || p.dead || dmg <= 0) return;
    p.hp = Math.max(0, p.hp - dmg);
    p.hurtT = 0.6;
    if (p.hp <= 0) Main.crash();
  },

  // 물리 상태를 모델·화염·베이퍼·카메라에 옮긴다 (그리기 직전, 프레임마다)
  _tip: new THREE.Vector3(),
  syncPlayer: function () {
    const p = Main.player, fs = p.fs, jet = p.jet;
    Flight.apply(fs, jet.root);
    jet.root.updateMatrixWorld();
    Jet.setEngine(jet, fs.ab ? 1 : fs.throttle, fs.abK, Main.simTime);
    const v = Flight.vapor(fs);
    for (let i = 0; i < 2; i++) {
      const w = Jet.WINGTIPS[i];
      p.vapor[i].push(jet.root.localToWorld(Main._tip.set(w[0], w[1], w[2])), v, Main.simTime);
    }
  },

  // 고정 간격 한 번의 게임 계산. 비행·무기·AI 같은 시스템이 생기면 여기서 차례로 부른다
  update: function (dt) {
    Main.simTime += dt;
    const p = Main.player;
    if (!p) return;
    Hud.step(dt, p);
    p.hurtT = Math.max(0, p.hurtT - dt);
    Targets.update(dt);
    Wep.step(dt, p);                                 // 기관총 (죽은 뒤에도 날아가던 탄은 계속 간다)
    if (p.dead) {
      p.deadT += dt;
      if (p.deadT >= CONFIG.crash.respawn) Main.respawn();
      return;
    }
    p.fs.stores = Main.countStores(p.jet);
    Input.step(dt, p);
    p.lastVel.copy(p.fs.vel);
    Flight.step(p.fs, p.inp, dt);
    if (!p.fs.crashed && Targets.collide(p.fs.pos, CONFIG.targets.bodyR)) p.fs.crashed = true;   // 표적에 부딪힘
    // 코브라·쿨비트를 시작할 때 기체 둘레에 수증기가 터진다
    const VB = CONFIG.maneuver.vaporBurst, m = Input.man;
    if (m && (m.kind === 'cobra' || m.kind === 'kulbit') && m.t < VB.time && p.fs.speed > VB.minSpeed) Fx.vaporBurst(p.fs, Math.max(1, Math.round(VB.perStep * Fx.k)));
    Jet.update(p.jet, dt);
    if (p.fs.crashed) Main.crash();
  },

  // 테스트용: 화면과 상관없이 n번 계산을 진행한다
  advance: function (n, dt) {
    for (let i = 0; i < n; i++) Main.update(dt || CONFIG.sim.step);
  },

  frame: function (t) {
    requestAnimationFrame(Main.frame);
    const S = CONFIG.sim, minGap = 1000 / CONFIG.render.fpsCap;
    if (Main.lastT && t - Main.lastT < minGap - 2) return;          // 60fps 상한: 너무 빨리 온 프레임은 건너뛴다
    const gap = Main.lastT ? t - Main.lastT : 0;
    const dt = Math.min(gap / 1000, S.maxFrameDt);
    Main.lastT = t;
    Main.measure(gap, dt);
    const P = Main.perf, t0 = performance.now();

    if (!Main.hold && !Main.paused) Main.acc += dt * Main.timeScale;
    let n = 0;
    while (Main.acc >= S.step && n < S.maxSteps) { Main.update(S.step); Main.acc -= S.step; n++; }
    if (n === S.maxSteps) Main.acc = 0;                               // 너무 밀리면 남은 시간은 버린다
    const t1 = performance.now();

    if (Main.player) { Main.syncPlayer(); Cam.update(dt, Main.player); Hud.update(dt, Main.player); }
    Wep.draw(World.camera.position);
    Fx.update(Main.simTime, World.camera.position);
    World.update(Main.simTime);
    Clouds.update(Main.simTime);
    const t2 = performance.now();
    World.render();
    const t3 = performance.now();
    // 구간별 시간: 게임 계산 / 화면 준비(카메라·HUD·효과) / 3D 그리기 명령
    P.sim += (t1 - t0 - P.sim) * 0.05; P.view += (t2 - t1 - P.view) * 0.05; P.draw += (t3 - t2 - P.draw) * 0.05;
    P.frame += (gap - P.frame) * 0.05;
    Main.frames++;
  }
};

Main.boot();
