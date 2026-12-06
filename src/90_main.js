/* ==========================================================================
 * 메인: 부팅, 메인 루프(물리는 고정 간격, 그리기는 60fps 상한)
 * ========================================================================== */
const Main = {
  simTime: 0,        // 게임 안에서 흐른 시간 (초)
  acc: 0,            // 아직 계산하지 않고 남은 시간
  lastT: 0,          // 지난 프레임 시각 (ms)
  timeScale: 1,      // 1보다 작으면 슬로모션
  frames: 0,         // 그린 프레임 수 (테스트용)
  player: null,      // 내 전투기
  hold: false,       // true면 게임 시간이 멈춘다 (화면은 계속 그림. 일시정지·테스트용)

  boot: function () {
    try { World.init(); }
    catch (err) {
      console.error(err);
      Core.fatal('이 브라우저에서 WebGL을 시작할 수 없습니다. 하드웨어 가속이 켜져 있는지 확인해 주세요.');
      return;
    }
    Main.spawnPlayer();
    requestAnimationFrame(Main.frame);
  },

  // 내 전투기를 바다 위 180m, 해 쪽에서 25° 돌린 방향으로 띄우고 카메라를 뒤쪽 위에 둔다
  spawnPlayer: function () {
    const jet = Jet.create();
    const heading = (CONFIG.env.presets[World.envKey].sun[0] + 25) * Core.DEG;
    jet.root.position.set(0, 180, 0);
    jet.root.rotation.y = -heading;                                  // 기수(-Z)가 방위각 heading을 보게
    World.scene.add(jet.root);
    Main.player = jet;
    const back = new THREE.Vector3(0, 4.5, 24).applyEuler(jet.root.rotation);
    World.camera.position.copy(jet.root.position).add(back);
    World.camera.lookAt(jet.root.position.x, jet.root.position.y + 1.5, jet.root.position.z);
  },

  // 고정 간격 한 번의 게임 계산. 비행·무기·AI 같은 시스템이 생기면 여기서 차례로 부른다
  update: function (dt) {
    Main.simTime += dt;
    if (Main.player) Jet.update(Main.player, dt);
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

    if (!Main.hold) Main.acc += dt * Main.timeScale;
    let n = 0;
    while (Main.acc >= S.step && n < S.maxSteps) { Main.update(S.step); Main.acc -= S.step; n++; }
    if (n === S.maxSteps) Main.acc = 0;                               // 너무 밀리면 남은 시간은 버린다

    World.update(Main.simTime);
    World.render();
    Main.frames++;
  }
};

Main.boot();
