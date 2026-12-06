/* ==========================================================================
 * 공용: CONFIG(게임의 모든 수치)와 작은 도구 함수(Core)
 * 수치를 바꿀 때는 여기만 고친다. 각 파일은 CONFIG.xxx로 읽는다.
 * ========================================================================== */
const CONFIG = {
  sim: {
    step: 1 / 120,        // 물리는 1/120초씩 고정 간격으로 계산한다 (프레임이 흔들려도 비행이 똑같이 움직이게)
    maxSteps: 12,         // 한 프레임에 따라잡는 최대 계산 횟수 (렉이 길면 그만큼 시간을 버린다)
    maxFrameDt: 0.25      // 탭을 잠깐 떠났다 와도 0.25초 넘게 한 번에 진행하지 않는다
  },
  render: {
    fpsCap: 60,           // 60fps 상한 (144Hz 모니터에서도 60번만 그린다)
    maxPixelRatio: 1.5,   // 해상도 상한
    fov: 62,              // 기본 시야각 (도)
    near: 0.5,
    far: 60000            // 60km까지 그린다
  }
};

const Core = {
  $: function (id) { return document.getElementById(id); },
  clamp: function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
  lerp: function (a, b, t) { return a + (b - a) * t; },
  // 프레임 수와 상관없이 같은 속도로 목표값에 다가간다 (rate가 클수록 빠름)
  damp: function (a, b, rate, dt) { return a + (b - a) * (1 - Math.exp(-rate * dt)); },
  rnd: Math.random,
  DEG: Math.PI / 180,

  // 게임을 더 진행할 수 없을 때 보여 주는 화면
  fatal: function (msg) {
    Core.$('fatal-msg').textContent = msg;
    Core.$('fatal').classList.remove('off');
  }
};
