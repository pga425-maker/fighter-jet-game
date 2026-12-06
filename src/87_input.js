/* ==========================================================================
 * 입력: 키보드·마우스 → 조종 입력(p.inp)
 * - 클릭하면 마우스가 화면에 잠기고(Pointer Lock) Esc로 풀리면서 일시정지된다
 * - 마우스 에임(기본): 마우스는 '가고 싶은 방향'을 움직이고, 자동 조종이 기수를 그쪽으로 돌린다
 * - 마우스 직접 조종: 마우스가 조종간 (위아래 = 피치, 좌우 = 롤)
 * - W/S 스로틀 (0에서 S를 더 누르면 에어브레이크), A/D 롤, Q/E 요, Shift 애프터버너
 * - Space 특수 회피 기동: 느리면 코브라, 빠르면 배럴롤 / T 쿨비트(느릴 때 뒤로 한 바퀴) / C 시점 바꾸기 / 좌클릭 기관총
 * - 우클릭·R 미사일 (락온은 자동) / V 토마호크 지원 사격
 * - Ctrl은 쓰지 않는다 (Ctrl+W가 탭을 닫는다)
 * ========================================================================== */
const Input = {
  keys: {},              // 지금 눌려 있는 키 (e.code)
  pressed: {},           // 새로 눌렸지만 아직 처리하지 않은 키
  locked: false,         // 마우스가 화면에 잠겼나
  fire: false,           // 좌클릭(기관총)을 누르고 있나
  started: false,        // 한 번이라도 시작했나 (처음 화면 → 일시정지 화면 구분)
  active: true,          // false면 입력을 넣지 않는다 (테스트가 p.inp를 직접 넣을 때)
  mode: CONFIG.input.mode,
  aimAz: 0, aimEl: 0,    // 조준 방향 (월드 기준 방위각·고각, rad)
  aimDir: new THREE.Vector3(0, 0, -1),
  stick: { x: 0, y: 0 }, // 직접 조종 조종간 (-1~1)
  minHold: 0,            // 스로틀 0에서 S를 누르고 있는 시간
  far: 0,                // 자동 조종: 0 가까울 때 방식 ~ 1 크게 돌기 (바뀔 때 부드럽게 넘어간다)
  farOn: false,
  man: null,             // 진행 중인 특수 기동 { kind: 'roll'|'cobra', t, dir, phase }
  manCool: 0,
  _qi: new THREE.Quaternion(), _l: new THREE.Vector3(), _u: new THREE.Vector3(), _r: new THREE.Vector3(),

  // 게임이 쓰는 키 (브라우저 기본 동작을 막는다)
  USED: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyC', 'KeyR', 'KeyV', 'Space', 'ShiftLeft', 'ShiftRight', 'Tab', CONFIG.maneuver.kulbitKey],
  tooFast: 0,            // 빠를 때 쿨비트를 누르면 잠깐 'TOO FAST'를 띄우는 남은 시간

  init: function () {
    const cv = World.renderer.domElement;
    document.addEventListener('keydown', function (e) {
      if (!Input.locked) return;
      if (Input.USED.indexOf(e.code) >= 0) e.preventDefault();
      if (!e.repeat) Input.pressed[e.code] = true;
      Input.keys[e.code] = true;
      if (e.code === 'KeyC' && !e.repeat) Cam.next();
    });
    document.addEventListener('keyup', function (e) { Input.keys[e.code] = false; });
    window.addEventListener('blur', function () { Input.keys = {}; Input.fire = false; });
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });   // 우클릭 메뉴 막기 (우클릭은 미사일)
    document.addEventListener('mousemove', function (e) { if (Input.locked) Input.mouse(e.movementX || 0, e.movementY || 0); });
    cv.addEventListener('mousedown', function () { if (!Input.locked) Input.lock(); });
    document.addEventListener('mousedown', function (e) {
      if (!Input.locked) return;
      if (e.button === 0) Input.fire = true;
      if (e.button === 2) Input.pressed.Mouse2 = true;      // 우클릭: 미사일 (R과 같다)
    });
    document.addEventListener('mouseup', function (e) { if (e.button === 0) Input.fire = false; });
    Core.$('menu').addEventListener('click', function () { Input.lock(); });
    Core.$('gfx-btn').addEventListener('click', function (e) {
      e.stopPropagation();
      Main.cycleQuality();
    });
    Core.$('mode-btn').addEventListener('click', function (e) {
      e.stopPropagation();
      Input.setMode(Input.mode === 'aim' ? 'direct' : 'aim');
    });
    document.addEventListener('pointerlockchange', function () {
      Input.locked = document.pointerLockElement === cv;
      Input.keys = {}; Input.pressed = {}; Input.fire = false;
      if (Input.locked) Input.started = true;
      Main.setPaused(!Input.locked && Input.started);
      Input.showMenu(!Input.locked);
    });
    document.addEventListener('pointerlockerror', function () {
      Core.$('menu-hint').textContent = '마우스를 잠그지 못했습니다. 잠시 뒤 다시 클릭해 주세요';
    });
    Input.setMode(Input.mode);
    Input.showMenu(true);
  },

  lock: function () {
    const cv = World.renderer.domElement;
    if (cv.requestPointerLock) cv.requestPointerLock();
  },

  showMenu: function (on) {
    Core.$('menu').classList.toggle('off', !on);
    Core.$('menu-state').textContent = Input.started ? '일시정지' : '';
    Core.$('menu-hint').textContent = Input.started ? '클릭하면 계속합니다' : '클릭하면 시작합니다';
  },

  setMode: function (m) {
    Input.mode = m;
    Input.stick.x = 0; Input.stick.y = 0;
    if (Main.player) Input.resetAim(Main.player.fs);
    Core.$('mode-btn').textContent = '조종 방식: ' + (m === 'aim' ? '마우스 에임 (커서 쪽으로 기체가 돈다)' : '마우스 직접 조종 (마우스가 조종간)');
  },

  // 마우스 움직임: 에임이면 조준 방향을 돌리고, 직접 조종이면 조종간을 민다
  mouse: function (dx, dy) {
    const C = CONFIG.input, inv = C.invertY ? -1 : 1;
    if (Input.mode === 'aim') {
      Input.aimAz += dx * C.aimSens;
      Input.aimEl = Core.clamp(Input.aimEl - dy * C.aimSens * inv, -C.aimMaxEl * Core.DEG, C.aimMaxEl * Core.DEG);
      Input.updateAimDir();
    } else {
      Input.stick.x = Core.clamp(Input.stick.x + dx * C.directSens, -1, 1);
      Input.stick.y = Core.clamp(Input.stick.y - dy * C.directSens * inv, -1, 1);
    }
  },

  updateAimDir: function () {
    const ce = Math.cos(Input.aimEl);
    Input.aimDir.set(Math.sin(Input.aimAz) * ce, Math.sin(Input.aimEl), -Math.cos(Input.aimAz) * ce);
  },

  // 조준 방향을 지금 기수 방향으로 맞춘다 (시작·다시 시작·조종 방식 변경 때)
  resetAim: function (fs) {
    const f = Input._l.set(0, 0, -1).applyQuaternion(fs.q);
    Input.aimEl = Core.clamp(Math.asin(Core.clamp(f.y, -1, 1)), -CONFIG.input.aimMaxEl * Core.DEG, CONFIG.input.aimMaxEl * Core.DEG);
    Input.aimAz = Math.atan2(f.x, -f.z);
    Input.updateAimDir();
    Input.man = null; Input.manCool = 0;
    Input.far = 0; Input.farOn = false;
  },

  /* ---------- 마우스 에임 자동 조종 ----------
   * 조준 방향을 몸체 기준으로 바꿔서 두 가지 방식을 섞는다
   *  - 크게 벌어졌을 때: 목표가 머리 위로 오게 기울이고(롤) 세게 당긴다 (전투기가 급선회하는 방법)
   *    조금 아래에 있는 목표는 뒤집지 않고 기울여서 민다
   *  - 가까울 때: 옆으로 벗어난 만큼만 기울이고 당겨서 부드럽게 맞춘다 (수평선 기준)
   *    마지막 조금은 요(러더)로 맞춘다 */
  autopilot: function (fs, dt) {
    const A = CONFIG.input.ap, D = Core.DEG, P = CONFIG.flight, G = Flight.G, aim = Input.aimDir;
    const L = Input._l.copy(aim).applyQuaternion(Input._qi.copy(fs.q).invert());
    const fx = -L.z, ux = L.y, rx = L.x;
    const off = Math.acos(Core.clamp(fx, -1, 1));
    const up = Input._u.set(0, 1, 0).applyQuaternion(fs.q), right = Input._r.set(1, 0, 0).applyQuaternion(fs.q);
    const bank = Math.atan2(-right.y, up.y);                                    // 지금 기운 각 (오른쪽 날개 내림 +)
    const fwd = Input._u.set(0, 0, -1).applyQuaternion(fs.q);
    const V = Math.max(60, fs.speed);

    // 가까울 때: 옆 오차 → 원하는 선회 속도 → 필요한 경사각 (tanφ = ωV/g)
    const lat = Math.atan2(fwd.x * aim.z - fwd.z * aim.x, fwd.x * aim.x + fwd.z * aim.z);   // 수평면에서 조준이 기수 오른쪽이면 +
    const phiD = Core.clamp(Math.atan(A.turnK * lat * V / G), -A.maxBank * D, A.maxBank * D);
    let dBank = phiD - bank;
    dBank = Math.atan2(Math.sin(dBank), Math.cos(dBank));
    const rollNear = A.rollGain * dBank;
    // 위아래 오차 → 원하는 상승 속도. 기운 만큼 더 당겨야 한다 (수평 유지 1/cosφ G + 위아래 보정)
    const gam = Math.asin(Core.clamp(fwd.y, -1, 1)), ev = Math.asin(Core.clamp(aim.y, -1, 1)) - gam;
    const cosB = Math.max(0.17, Math.cos(bank));
    const nNear = (Math.cos(gam) + A.climbK * ev * V / G) / cosB;
    const pitchNear = nNear >= 1 ? (nNear - 1) / (P.gMax - 1) : (nNear - 1) / (1 - P.gMin);

    // 크게 벌어졌을 때: 목표를 머리 위(또는 발밑)로 오게 기울이고 세게 당긴다
    // 목표가 거의 바로 뒤면 롤 방향이 정해지지 않으니, 수평으로 도는 쪽을 고른다
    let rxs = rx;
    if (Math.abs(rx) < 0.15 && Math.abs(ux) < 0.15) rxs = (lat >= 0 ? 1 : -1) * 0.15;
    const above = ux >= 0 || off > A.pushZone * D;
    const bankTo = above ? Math.atan2(rxs, ux) : Math.atan2(-rxs, -ux);
    const rollFar = A.rollGain * bankTo;
    const pitchFar = A.pitchGain * Math.atan2(ux, fx) * Core.clamp(Math.cos(bankTo), 0, 1);   // 아직 덜 기울었으면 덜 당긴다

    // 방식 전환: farOut°보다 벌어지면 크게 돌기, farIn° 안으로 들어오면 가까울 때 방식 (사이에서는 그대로)
    if (off > A.farOut * D) Input.farOn = true;
    else if (off < A.farIn * D) Input.farOn = false;
    Input.far = Core.damp(Input.far, Input.farOn ? 1 : 0, A.switchRate, dt);
    const w = Input.far;
    const roll = Core.lerp(rollNear, rollFar, w) - A.rollDamp * fs.rate.z;
    const pitch = Core.lerp(pitchNear, pitchFar, w) - A.pitchDamp * w * fs.rate.x;
    const yaw = A.yawGain * Math.atan2(rx, fx) * (1 - w);                       // 마지막 조금은 러더로
    return { pitch: Core.clamp(pitch, -0.6, 1), roll: Core.clamp(roll, -1, 1), yaw: Core.clamp(yaw, -1, 1) };
  },

  // 고정 간격마다: 키·마우스 상태 → 조종 입력
  step: function (dt, p) {
    if (!Input.active) return;
    const fs = p.fs, inp = p.inp, C = CONFIG.input, M = CONFIG.maneuver;
    const key = function (c) { return Input.locked && !!Input.keys[c]; };

    // 스로틀·에어브레이크·애프터버너
    const up = key('KeyW'), dn = key('KeyS');
    inp.throttle = Core.clamp(inp.throttle + ((up ? 1 : 0) - (dn ? 1 : 0)) * CONFIG.flight.throttleRate * dt, 0, 1);
    Input.minHold = dn && inp.throttle <= 0 ? Input.minHold + dt : 0;
    inp.brake = Input.minHold > C.brakeDelay ? 1 : 0;
    inp.ab = key('ShiftLeft') || key('ShiftRight');

    // 기본 조종: 마우스 에임 자동 조종 또는 직접 조종
    let pitch, roll, yaw;
    if (Input.mode === 'aim') {
      const a = Input.autopilot(fs, dt); pitch = a.pitch; roll = a.roll; yaw = a.yaw;
    } else {
      Input.stick.x = Core.damp(Input.stick.x, 0, C.directCenter, dt);
      Input.stick.y = Core.damp(Input.stick.y, 0, C.directCenter, dt);
      pitch = Input.stick.y; roll = Input.stick.x; yaw = 0;
    }
    // 키보드 롤·요는 자동 조종보다 먼저
    const mRoll = (key('KeyD') ? 1 : 0) - (key('KeyA') ? 1 : 0), mYaw = (key('KeyE') ? 1 : 0) - (key('KeyQ') ? 1 : 0);
    if (mRoll) roll = mRoll;
    yaw = Core.clamp(yaw + mYaw, -1, 1);

    // Space 특수 회피 기동
    Input.manCool = Math.max(0, Input.manCool - dt);
    if (Input.pressed.Space) {
      Input.pressed.Space = false;
      if (!Input.man && Input.manCool <= 0) {
        if (fs.speed <= M.cobraMaxSpeed) Input.man = { kind: 'cobra', t: 0, phase: 'up' };
        else {
          const side = Input._l.copy(Input.aimDir).applyQuaternion(Input._qi.copy(fs.q).invert()).x;
          Input.man = { kind: 'roll', t: 0, dir: mRoll || (Input.mode === 'aim' && Math.abs(side) > 0.02 ? Math.sign(side) : 1) };
        }
      }
    }
    // 쿨비트 (느릴 때만). 빠르면 TOO FAST만 띄운다
    Input.tooFast = Math.max(0, Input.tooFast - dt);
    if (Input.pressed[M.kulbitKey]) {
      Input.pressed[M.kulbitKey] = false;
      if (!Input.man && Input.manCool <= 0) {
        if (fs.speed <= M.cobraMaxSpeed) Input.man = { kind: 'kulbit', t: 0, flipped: false };
        else Input.tooFast = 1.2;
      }
    }
    inp.pitchRate = null;
    const m = Input.man;
    if (m) {
      m.t += dt;
      if (m.kind === 'roll') {                                                  // 배럴롤: 끝까지 돌면서 살짝 당겨 나선을 그린다
        roll = m.dir; pitch = M.rollPull; yaw = 0;
        if (m.t >= M.rollTime) Input.endManeuver();
      } else if (m.kind === 'kulbit') {                                         // 쿨비트: 기수를 계속 들어 뒤로 한 바퀴
        roll = 0; yaw = 0; pitch = 0;
        inp.pitchRate = M.kulbitRate;
        if (Math.abs(fs.aoa) > 150 * Core.DEG) m.flipped = true;              // 기수가 진로 반대쪽을 지났다
        if ((m.flipped && fs.aoa > -5 * Core.DEG && fs.aoa < M.kulbitEnd * Core.DEG) || m.t > M.kulbitMaxTime) Input.endManeuver();
      } else {                                                                  // 코브라: 기수를 확 세웠다가 다시 내린다
        roll = 0; yaw = 0; pitch = 0;
        if (m.phase === 'up') {
          inp.pitchRate = M.cobraUp;
          if (fs.aoa >= M.cobraPeak * Core.DEG || m.t > 1.6) m.phase = 'down';
        } else {
          inp.pitchRate = -M.cobraDown;
          if (fs.aoa <= M.cobraEnd * Core.DEG || m.t > 3.5) Input.endManeuver();
        }
      }
    }
    inp.pitch = pitch; inp.roll = roll; inp.yaw = yaw;
  },

  endManeuver: function () {
    Input.man = null;
    Input.manCool = CONFIG.maneuver.cooldown;
  }
};
