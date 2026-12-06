/* ==========================================================================
 * 비행 물리: 추력·양력·항력·중력, 받음각(AoA), 실속, G, 애프터버너 게이지·과열
 * 플레이어와 적기가 같이 쓴다. 상태(fs)와 조종 입력(inp)을 받아 고정 간격으로 한 걸음씩 진행한다
 *
 * 조종 방식 (실제 전투기의 플라이 바이 와이어처럼):
 *   조종간(pitch -1~1) → 원하는 G (놓으면 1G, 끝까지 당기면 9G, 밀면 -3G)
 *   → 그 G를 내는 데 필요한 받음각 → 기수를 그 받음각까지 돌림 → 양력이 진로를 꺾는다
 *   속도가 느리면 받음각 한계로도 무게를 못 버텨서 저절로 기수가 떨어진다 (= 실속)
 *
 * 몸체 축: 기수 -Z, 오른쪽 +X, 위 +Y
 * ========================================================================== */
const Flight = {
  G: 9.81,
  // 계산용 임시 객체 (매 걸음 새로 만들지 않는다)
  _fwd: new THREE.Vector3(), _up: new THREE.Vector3(), _right: new THREE.Vector3(),
  _vb: new THREE.Vector3(), _vd: new THREE.Vector3(), _f: new THREE.Vector3(), _t: new THREE.Vector3(),
  _qi: new THREE.Quaternion(), _dq: new THREE.Quaternion(), _w: new THREE.Vector3(),

  create: function (o) {
    o = o || {};
    const fs = {
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(),
      acc: new THREE.Vector3(),          // 지난 걸음의 가속도 (진로가 꺾이는 빠르기 계산용)
      rate: new THREE.Vector3(),         // 실제 회전 속도: x 피치(기수 올림+), y 요(기수 오른쪽+), z 롤(오른쪽 날개 내림+)
      throttle: o.throttle !== undefined ? o.throttle : 0.8,
      thrust: 0, abK: 0, ab: false,
      abGauge: 1, heat: 0, overheat: false, abIdle: 9,
      brake: 0, stores: 0,               // stores: 외부 파일론에 달린 미사일 수 (항력)
      speed: 0, mach: 0, aoa: 0, beta: 0, g: 1, gShow: 1, alt: 0,
      stall: false, stallWarn: false, crashed: false
    };
    return fs;
  },

  // 조종 입력: pitch·roll·yaw -1~1, throttle 0~1, ab 애프터버너, brake 에어브레이크 0~1
  // pitchRate: 숫자를 넣으면 조종 컴퓨터 대신 그 속도(rad/s)로 기수를 돌린다 (코브라 같은 특수 기동). 보통은 null
  input: function () { return { pitch: 0, roll: 0, yaw: 0, throttle: 0.8, ab: false, brake: 0, pitchRate: null }; },

  // 위치·방향·속도를 정한다 (heading: 방위각 rad, 0 = -Z 쪽)
  place: function (fs, x, y, z, heading, speed) {
    fs.pos.set(x, y, z);
    fs.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -heading);
    fs.vel.set(0, 0, -speed).applyQuaternion(fs.q);
    fs.thrust = 0; fs.rate.set(0, 0, 0); fs.crashed = false;
    fs.speed = speed;
  },

  // 공기: 밀도(kg/m³)와 음속(m/s). 높을수록 공기가 옅어져 양력·추력·항력이 다 준다
  rho: function (h) { return 1.225 * Math.exp(-Math.max(0, h) / 9100); },
  soundSpeed: function (h) { return Math.max(295, 340.3 - 0.0041 * Math.max(0, h)); },

  // 이 높이에서 1G 수평 비행이 가능한 최저 속도 (받음각 한계 기준)
  stallSpeed: function (fs) {
    const P = CONFIG.flight;
    return Math.sqrt(2 * P.mass * Flight.G / (Flight.rho(fs.pos.y) * P.wingArea * P.clAlpha * P.alphaLimit * Core.DEG));
  },

  // 받음각 → 양력계수. 실속각을 넘으면 양력이 무너진다
  liftCoef: function (a) {
    const P = CONFIG.flight, as = P.alphaStall * Core.DEG, aa = Math.abs(a);
    if (aa <= as) return P.clAlpha * a;
    return Math.sign(a) * P.clAlpha * as * Math.max(0.35, 1 - 1.5 * (aa - as));
  },

  step: function (fs, inp, dt) {
    if (fs.crashed) return;
    const P = CONFIG.flight, F = Flight, m = P.mass;
    const fwd = F._fwd.set(0, 0, -1).applyQuaternion(fs.q);
    const up = F._up.set(0, 1, 0).applyQuaternion(fs.q);
    const right = F._right.set(1, 0, 0).applyQuaternion(fs.q);

    // ---- 공기 상태 ----
    const h = fs.pos.y, rho = F.rho(h);
    const V = Math.max(1, fs.vel.length());
    const qbar = 0.5 * rho * V * V, qS = qbar * P.wingArea;
    const vb = F._vb.copy(fs.vel).applyQuaternion(F._qi.copy(fs.q).invert());   // 몸체 기준 속도
    const alpha = Math.atan2(-vb.y, -vb.z);                                      // 받음각: 기수가 진로보다 위면 +
    const beta = Math.atan2(vb.x, -vb.z);                                        // 옆미끄러짐: 진로가 기수 오른쪽이면 +
    const eff = Core.clamp(qbar / P.qRef, 0.12, 1);                              // 느리면 조종면이 덜 듣는다

    // ---- 조종 컴퓨터: 조종간 → 원하는 G → 필요한 받음각 → 기수 회전 ----
    const nCmd = inp.pitch >= 0 ? 1 + inp.pitch * (P.gMax - 1) : 1 + inp.pitch * (1 - P.gMin);
    const aLim = P.alphaLimit * Core.DEG;
    const aCmd = Core.clamp(nCmd * m * F.G / (qS * P.clAlpha + 1e-6), -aLim * 0.6, aLim);
    const pathRate = fs.acc.dot(up) / V;                                         // 진로가 위쪽(몸체 기준)으로 꺾이는 빠르기
    let pitchCmd = Core.clamp(pathRate + P.alphaGain * (aCmd - alpha), -P.pitchRateMax * eff, P.pitchRateMax * eff);
    if (typeof inp.pitchRate === 'number') pitchCmd = inp.pitchRate;            // 특수 기동(코브라): 조종 컴퓨터 제한을 끄고 기수 회전 속도를 바로 정한다
    const rollCmd = inp.roll * P.rollRateMax * eff;
    const yawCmd = inp.yaw * P.yawRateMax * eff + P.sideslipDamp * beta;         // 옆미끄러짐은 저절로 바로잡는다
    fs.rate.x += (pitchCmd - fs.rate.x) * (1 - Math.exp(-P.pitchResp * dt));
    fs.rate.y += (yawCmd - fs.rate.y) * (1 - Math.exp(-P.yawResp * dt));
    fs.rate.z += (rollCmd - fs.rate.z) * (1 - Math.exp(-P.rollResp * dt));

    // 회전 적용: 몸체 축 기준 (피치 +X, 요는 -Y, 롤은 -Z 둘레)
    const w = F._w.set(fs.rate.x, -fs.rate.y, -fs.rate.z), wl = w.length();
    if (wl > 1e-9) {
      F._dq.setFromAxisAngle(w.multiplyScalar(1 / wl), wl * dt);
      fs.q.multiply(F._dq).normalize();
    }

    // ---- 엔진: 스로틀·애프터버너 → 추력 ----
    const A = P.ab;
    fs.throttle = Core.clamp(inp.throttle, 0, 1);
    fs.ab = !!inp.ab && fs.abGauge > 0 && !fs.overheat;
    if (fs.ab) {
      fs.abGauge = Math.max(0, fs.abGauge - dt / A.duration);
      fs.heat = Math.min(1, fs.heat + A.heatRate * dt);
      fs.abIdle = 0;
      if (fs.heat >= 1) fs.overheat = true;                                      // 과열: 식을 때까지 못 쓴다
    } else {
      fs.abIdle += dt;
      if (fs.abIdle > A.regenDelay) fs.abGauge = Math.min(1, fs.abGauge + dt / A.regen);
      fs.heat = Math.max(0, fs.heat - A.coolRate * dt);
      if (fs.overheat && fs.heat <= A.unlock) fs.overheat = false;
    }
    fs.abK = Core.clamp(fs.abK + (fs.ab ? 1 : -1) * dt / P.abSpool, 0, 1);
    const dens = Math.pow(rho / 1.225, 0.7);                                     // 높이 올라가면 추력도 준다
    const thr = fs.ab ? 1 : fs.throttle;
    const tTarget = (Core.lerp(P.idle, 1, thr) * P.thrustMil + fs.abK * (P.thrustAB - P.thrustMil)) * dens;
    fs.thrust += (tTarget - fs.thrust) * (1 - Math.exp(-dt / P.spool * 3));
    fs.brake += (Core.clamp(inp.brake, 0, 1) - fs.brake) * (1 - Math.exp(-dt * 4));

    // ---- 힘 ----
    const vd = F._vd.copy(fs.vel).multiplyScalar(1 / V);
    const CL = F.liftCoef(alpha);
    const mach = V / F.soundSpeed(h);
    const wave = P.waveDrag * Core.clamp((mach - 0.8) / 0.25, 0, 1) * (1 - 0.3 * Core.clamp((mach - 1.2) / 0.4, 0, 1));
    const sa = Math.sin(alpha), ss = Math.sin(P.alphaStall * Core.DEG);
    const post = P.cdPost * Math.max(0, sa * sa - ss * ss);                     // 실속각을 넘으면 판처럼 공기를 막는다
    const CD = P.cd0 + P.kInduced * CL * CL + P.cdBrake * fs.brake + P.cdStore * fs.stores + wave + post;
    const f = F._f.set(0, 0, 0);
    const liftDir = F._t.crossVectors(right, vd).normalize();                   // 진로와 날개에 수직
    f.addScaledVector(liftDir, qS * CL);
    f.addScaledVector(vd, -qS * CD);
    f.addScaledVector(right, -qS * P.sideForce * beta);
    f.addScaledVector(fwd, fs.thrust);
    // 가속도 (중력 포함) → 속도 → 위치
    fs.acc.copy(f).multiplyScalar(1 / m);
    fs.acc.y -= F.G;
    fs.vel.addScaledVector(fs.acc, dt);
    fs.pos.addScaledVector(fs.vel, dt);

    // ---- 계기용 값 ----
    fs.speed = fs.vel.length();
    fs.mach = mach;
    fs.aoa = alpha;
    fs.beta = beta;
    fs.alt = fs.pos.y;
    fs.g = (fs.acc.dot(up) + F.G * up.y) / F.G;                                  // 조종사가 느끼는 G (몸체 위쪽 방향)
    fs.gShow += (fs.g - fs.gShow) * (1 - Math.exp(-dt * 8));
    const vs = F.stallSpeed(fs);
    fs.stall = fs.speed < vs || Math.abs(alpha) > P.alphaStall * Core.DEG;
    fs.stallWarn = fs.stall || fs.speed < vs * 1.25 || (alpha > aLim * 0.92 && fs.g < nCmd * 0.85);

    if (fs.pos.y < P.crashY) {                                                   // 바다에 충돌
      fs.pos.y = P.crashY;
      fs.vel.set(0, 0, 0);
      fs.crashed = true;
    }
  },

  // 비행 상태를 3D 모델(Object3D)에 옮긴다
  apply: function (fs, obj) {
    obj.position.copy(fs.pos);
    obj.quaternion.copy(fs.q);
  },

  // 날개 끝 베이퍼 진하기 0~1: 높은 G일수록, 그리고 받음각이 클 때
  vapor: function (fs) {
    const P = CONFIG.flight;
    if (fs.crashed || fs.speed < 90) return 0;
    return Core.clamp(Math.max((fs.gShow - P.vaporG) / 3, (fs.aoa * 57.3 - 12) / 8), 0, 1);
  }
};
