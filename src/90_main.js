/* ==========================================================================
 * 메인: 부팅, 메인 루프(물리는 고정 간격, 그리기는 60fps 상한)
 * ========================================================================== */
const Main = {
  simTime: 0,        // 게임 안에서 흐른 시간 (초)
  acc: 0,            // 아직 계산하지 않고 남은 시간
  lastT: 0,          // 지난 프레임 시각 (ms)
  timeScale: 1,      // 1보다 작으면 슬로모션
  frames: 0,         // 그린 프레임 수 (테스트용)

  boot: function () {
    try { World.init(); }
    catch (err) {
      console.error(err);
      Core.fatal('이 브라우저에서 WebGL을 시작할 수 없습니다. 하드웨어 가속이 켜져 있는지 확인해 주세요.');
      return;
    }
    requestAnimationFrame(Main.frame);
  },

  // 고정 간격 한 번의 게임 계산. 비행·무기·AI 같은 시스템이 생기면 여기서 차례로 부른다
  update: function (dt) {
    Main.simTime += dt;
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

    Main.acc += dt * Main.timeScale;
    let n = 0;
    while (Main.acc >= S.step && n < S.maxSteps) { Main.update(S.step); Main.acc -= S.step; n++; }
    if (n === S.maxSteps) Main.acc = 0;                               // 너무 밀리면 남은 시간은 버린다

    World.update(Main.simTime);
    World.render();
    Main.frames++;
  }
};

Main.boot();
