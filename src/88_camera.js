/* ==========================================================================
 * 카메라: 3인칭 추격 / 콕핏 / 미사일 (C로 바꾼다. 날아가는 내 미사일이 없으면 미사일 시점은 건너뛴다)
 * - 미사일 시점: 마지막에 쏜 미사일(토마호크 포함) 뒤를 따라간다. 터지면 그 자리에서 폭발을 mslHold초 보여 주고,
 *   다른 미사일이 날고 있으면 그것으로, 없으면 원래 시점으로 돌아간다
 * - 폭발 충격파: 빛(섬광)은 바로, 흔들림은 거리 ÷ 음속 뒤에 온다
 * - 마우스 에임: 3인칭 카메라는 조준 방향을 보고, 수평선은 늘 수평이다 (기체가 화면 안에서 기울며 돈다)
 * - 직접 조종: 카메라가 기체 뒤에 붙어 기체와 함께 기운다 (살짝 늦게 따라와 움직임이 느껴진다)
 * - 애프터버너·빠른 속도에서 시야각이 넓어지고, 애프터버너·높은 G·실속에서 화면이 흔들린다
 * - 추락하면 폭발 지점을 천천히 돌며 비춘다
 * ========================================================================== */
const Cam = {
  VIEWS: ['chase', 'cockpit', 'missile'],
  msl: null,             // 미사일 시점이 따라가는 미사일
  mslHold: 0,            // 터진 뒤 폭발을 보여 주는 남은 시간
  prevView: 0,           // 미사일 시점 전에 보던 시점
  quakes: [],            // 오는 중인 충격파 { t: 도착까지 남은 시간, amp }
  quake: 0,              // 지금 흔들림 세기 (rad)
  lastSim: 0,
  view: 0,
  ready: false,           // false면 다음 프레임에 부드럽게 따라가지 않고 바로 자리를 잡는다
  dir: new THREE.Vector3(0, 0, -1),
  up: new THREE.Vector3(0, 1, 0),
  fov: CONFIG.render.fov,
  orbit: 0,
  _a: new THREE.Vector3(), _b: new THREE.Vector3(), _c: new THREE.Vector3(), _p: new THREE.Vector3(), _v: new THREE.Vector3(),

  next: function () {
    let v = (Cam.view + 1) % Cam.VIEWS.length;
    if (Cam.VIEWS[v] === 'missile') {
      if (Cam.pickMissile()) { Cam.prevView = Cam.view; Cam.mslHold = 0; } else v = 0;
    }
    Cam.view = v;
    Cam.ready = false;
  },
  isMissile: function () { return Cam.VIEWS[Cam.view] === 'missile'; },

  // 가장 마지막에 쏜 내 미사일(적 미사일 제외)
  pickMissile: function () {
    Cam.msl = null;
    for (let i = Wep.flying.length - 1; i >= 0; i--) { const m = Wep.flying[i]; if (m.alive && m.owner !== 'enemy') { Cam.msl = m; break; } }
    return Cam.msl;
  },

  // 폭발 하나: 화면 흔들림은 소리 속도로 늦게, 섬광은 바로 (보이는 곳이면)
  blast: function (p, size) {
    const C = CONFIG.camera, cam = World.camera, d = cam.position.distanceTo(p);
    const amp = Math.min(C.blastMax, C.shakeBlast * size * Math.pow(60 / Math.max(60, d), 1.4));
    if (amp > 0.0003) { if (Cam.quakes.length >= 8) Cam.quakes.shift(); Cam.quakes.push({ t: d / C.sound, amp: amp }); }
    const v = Cam._v.copy(p).project(cam);
    if (v.z < 1 && Math.abs(v.x) < 1.3 && Math.abs(v.y) < 1.3) Hud.flashA = Math.max(Hud.flashA, Core.clamp(size * 30 / Math.max(1, d), 0, 0.45));
  },

  // v를 목표 t 쪽으로 rate 빠르기로 돌린다 (단위 벡터)
  turn: function (v, t, rate, dt) {
    if (!Cam.ready) { v.copy(t); return; }
    v.lerp(t, 1 - Math.exp(-rate * dt)).normalize();
  },

  /* 미사일 시점 한 프레임. 따라갈 것이 없으면 false
   * 날고 있으면: 미사일 뒤 mslDist m, 위 mslHeight m, 옆 mslSide m에서 진행 방향을 본다 (방향은 살짝 늦게 따라간다)
   * 터졌으면: 카메라는 그 자리에 멈춰 폭발 지점을 mslHold초 본다 */
  followMissile: function (dt) {
    const C = CONFIG.camera, cam = World.camera, m = Cam.msl;
    if (!m) return false;
    if (!m.alive) {
      if (Cam.mslHold <= 0) Cam.mslHold = C.mslHold;
      Cam.mslHold -= dt;
      if (Cam.mslHold > 0) { cam.up.set(0, 1, 0); cam.lookAt(m.pos); return true; }
      Cam.mslHold = 0;
      if (!Cam.pickMissile()) return false;
      Cam.ready = false;
      return Cam.followMissile(dt);
    }
    const vd = Cam._a.copy(m.vel).normalize();
    Cam.turn(Cam.dir, vd, 10, dt);
    const up = Cam._c.set(0, 1, 0);
    if (Math.abs(Cam.dir.dot(up)) > 0.95) up.set(1, 0, 0);
    const side = Cam._v.crossVectors(Cam.dir, up).normalize();
    cam.position.copy(m.pos).addScaledVector(Cam.dir, -C.mslDist).addScaledVector(up, C.mslHeight).addScaledVector(side, C.mslSide);
    cam.up.copy(up);
    cam.lookAt(Cam._p.copy(m.pos).addScaledVector(Cam.dir, 60));
    return true;
  },

  update: function (dt, p) {
    const cam = World.camera, C = CONFIG.camera, fs = p.fs, aim = Input.mode === 'aim';
    let fovT = CONFIG.render.fov;
    // 충격파: 게임 시간으로 센다 (멈추면 같이 멈춘다)
    const sd = Core.clamp(Main.simTime - Cam.lastSim, 0, 0.1);
    Cam.lastSim = Main.simTime;
    for (let i = Cam.quakes.length - 1; i >= 0; i--) {
      const q = Cam.quakes[i];
      q.t -= sd;
      if (q.t <= 0) { Cam.quake = Math.max(Cam.quake, q.amp); Cam.quakes.splice(i, 1); }
    }
    Cam.quake *= Math.exp(-C.blastDecay * sd);
    if (Cam.isMissile() && !p.dead && !Cam.followMissile(sd)) { Cam.view = Cam.prevView; Cam.ready = false; }

    if (p.dead) {
      // 추락: 폭발 지점을 천천히 돈다
      Cam.orbit += dt * 0.18;
      const c = p.deadPos;
      cam.up.set(0, 1, 0);
      cam.position.set(c.x + Math.sin(Cam.orbit) * 95, Math.max(12, c.y) + 34, c.z + Math.cos(Cam.orbit) * 95);
      cam.lookAt(c.x, Math.max(6, c.y), c.z);
      Cam.ready = false;
    } else if (Cam.isMissile()) {
      Cam.ready = true;
    } else {
      const fwd = Cam._a.set(0, 0, -1).applyQuaternion(fs.q), jup = Cam._b.set(0, 1, 0).applyQuaternion(fs.q);
      if (Cam.VIEWS[Cam.view] === 'chase') {
        // 마우스 에임은 조준 방향을 거의 바로 따라간다 (마우스가 곧 카메라). 직접 조종은 기체 방향을 늦게 따라간다
        Cam.turn(Cam.dir, aim ? Input.aimDir : fwd, aim ? 30 : C.turnLag, dt);
        Cam.turn(Cam.up, aim ? Cam._c.set(0, 1, 0) : jup, aim ? 30 : C.turnLag, dt);
        // 조준 방향이 거의 수직이면 '위'를 기체 위쪽으로 바꿔 화면이 뒤집히지 않게 한다
        const upv = Cam._c.copy(Cam.up);
        if (Math.abs(Cam.dir.dot(upv)) > 0.95) upv.copy(jup);
        cam.position.copy(fs.pos).addScaledVector(Cam.dir, -C.dist).addScaledVector(upv, C.height);
        cam.up.copy(upv);
        cam.lookAt(Cam._p.copy(fs.pos).addScaledVector(Cam.dir, C.lookAhead).addScaledVector(upv, 1.0));
      } else {
        // 콕핏: 조종사 눈 위치. 에임이면 조준 방향을 둘러보고, 직접 조종이면 정면
        const e = C.cockpit, eye = Cam._p.set(e[0], e[1], e[2]).applyQuaternion(fs.q).add(fs.pos);
        Cam.turn(Cam.dir, aim ? Input.aimDir : fwd, 30, dt);
        cam.position.copy(eye);
        cam.up.copy(jup);
        cam.lookAt(Cam._c.copy(eye).add(Cam.dir));
      }
      Cam.ready = true;
      // 속도감: 애프터버너·빠른 속도에서 시야각을 넓힌다
      fovT += fs.abK * C.fovAB + C.fovSpeed * Core.clamp((fs.mach - 0.4) / 0.6, 0, 1.2);
      // 흔들림
      const amp = fs.abK * C.shakeAB + Core.clamp((fs.gShow - 5) / 4, 0, 1) * C.shakeG + (fs.stallWarn ? C.shakeStall : 0) + (Wep.firing ? C.shakeGun : 0);
      if (amp > 0) {
        const t = Main.simTime;
        cam.rotateX(amp * (Math.sin(t * 37.1) + 0.6 * Math.sin(t * 61.7 + 1.3)));
        cam.rotateY(amp * (Math.sin(t * 41.3 + 2.1) + 0.6 * Math.sin(t * 53.9)));
      }
    }
    if (Cam.quake > 0.0002) {
      const t = Main.simTime, a = Cam.quake;
      cam.rotateX(a * (Math.sin(t * 29.3) + 0.7 * Math.sin(t * 47.9 + 0.7)));
      cam.rotateY(a * (Math.sin(t * 33.1 + 1.9) + 0.7 * Math.sin(t * 52.3 + 2.4)));
      cam.rotateZ(a * 0.6 * Math.sin(t * 23.7 + 0.4));
    }
    Cam.fov = Core.damp(Cam.fov, fovT, 3, dt);
    if (Math.abs(cam.fov - Cam.fov) > 0.01) { cam.fov = Cam.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();   // HUD가 같은 프레임에 바로 투영할 수 있게
  }
};
