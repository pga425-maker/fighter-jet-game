/* ==========================================================================
 * 메인: 부팅, 메인 루프(물리는 고정 간격, 그리기는 60fps 상한), 추락·다시 시작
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

  boot: function () {
    try { World.init(); }
    catch (err) {
      console.error(err);
      Core.fatal('이 브라우저에서 WebGL을 시작할 수 없습니다. 하드웨어 가속이 켜져 있는지 확인해 주세요.');
      return;
    }
    Fx.init();
    Main.spawnPlayer();
    Input.init();
    Hud.init();
    requestAnimationFrame(Main.frame);
  },

  setPaused: function (on) { Main.paused = !!on; },

  // 내 전투기를 만든다 (모델·베이퍼는 한 번만 만들고, 다시 시작할 때는 respawn으로 상태만 되돌린다)
  spawnPlayer: function () {
    const jet = Jet.create();
    World.scene.add(jet.root);
    Main.player = {
      jet: jet, fs: null, inp: null,
      vapor: [new Fx.Trail({ life: 0.3 }), new Fx.Trail({ life: 0.3 })],   // 날개 끝 베이퍼 (오른쪽, 왼쪽). 금방 흩어진다
      dead: false, deadT: 0, deadPos: new THREE.Vector3(), lastVel: new THREE.Vector3()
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
    p.jet.root.visible = true;
    Input.resetAim(fs);
    Cam.ready = false;
    Main.syncPlayer();
  },

  // 바다에 부딪힘: 폭발하고 잠시 뒤 다시 시작
  crash: function () {
    const p = Main.player;
    p.dead = true; p.deadT = 0;
    p.deadPos.copy(p.fs.pos);
    Fx.explode(p.fs.pos, p.lastVel, 1.4);
    p.jet.root.visible = false;
  },

  // 외부 파일론에 달린 미사일 수 (항력에 들어간다)
  countStores: function (jet) {
    let n = 0;
    for (let i = 0; i < jet.slots.length; i++) if (jet.slots[i].kind === 'ext' && jet.slots[i].loaded) n++;
    return n;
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
    if (p.dead) {
      p.deadT += dt;
      if (p.deadT >= CONFIG.crash.respawn) Main.respawn();
      return;
    }
    p.fs.stores = Main.countStores(p.jet);
    Input.step(dt, p);
    p.lastVel.copy(p.fs.vel);
    Flight.step(p.fs, p.inp, dt);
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
    const dt = Main.lastT ? Math.min((t - Main.lastT) / 1000, S.maxFrameDt) : 0;
    Main.lastT = t;

    if (!Main.hold && !Main.paused) Main.acc += dt * Main.timeScale;
    let n = 0;
    while (Main.acc >= S.step && n < S.maxSteps) { Main.update(S.step); Main.acc -= S.step; n++; }
    if (n === S.maxSteps) Main.acc = 0;                               // 너무 밀리면 남은 시간은 버린다

    if (Main.player) { Main.syncPlayer(); Cam.update(dt, Main.player); Hud.update(dt, Main.player); }
    Fx.update(Main.simTime, World.camera.position);
    World.update(Main.simTime);
    World.render();
    Main.frames++;
  }
};

Main.boot();
