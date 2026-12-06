/* ==========================================================================
 * 카메라: 3인칭 추격 / 콕핏 (C로 바꾼다. 미사일 시점은 Phase 2에서 더한다)
 * - 마우스 에임: 3인칭 카메라는 조준 방향을 보고, 수평선은 늘 수평이다 (기체가 화면 안에서 기울며 돈다)
 * - 직접 조종: 카메라가 기체 뒤에 붙어 기체와 함께 기운다 (살짝 늦게 따라와 움직임이 느껴진다)
 * - 애프터버너·빠른 속도에서 시야각이 넓어지고, 애프터버너·높은 G·실속에서 화면이 흔들린다
 * - 추락하면 폭발 지점을 천천히 돌며 비춘다
 * 조준원(마우스가 가리키는 방향)과 기수 표시(기체가 실제로 향한 방향)도 여기서 화면에 놓는다
 * ========================================================================== */
const Cam = {
  VIEWS: ['chase', 'cockpit'],
  view: 0,
  ready: false,           // false면 다음 프레임에 부드럽게 따라가지 않고 바로 자리를 잡는다
  dir: new THREE.Vector3(0, 0, -1),
  up: new THREE.Vector3(0, 1, 0),
  fov: CONFIG.render.fov,
  orbit: 0,
  _a: new THREE.Vector3(), _b: new THREE.Vector3(), _c: new THREE.Vector3(), _p: new THREE.Vector3(),

  next: function () {
    Cam.view = (Cam.view + 1) % Cam.VIEWS.length;
    Cam.ready = false;
  },

  // v를 목표 t 쪽으로 rate 빠르기로 돌린다 (단위 벡터)
  turn: function (v, t, rate, dt) {
    if (!Cam.ready) { v.copy(t); return; }
    v.lerp(t, 1 - Math.exp(-rate * dt)).normalize();
  },

  update: function (dt, p) {
    const cam = World.camera, C = CONFIG.camera, fs = p.fs, aim = Input.mode === 'aim';
    let fovT = CONFIG.render.fov;

    if (p.dead) {
      // 추락: 폭발 지점을 천천히 돈다
      Cam.orbit += dt * 0.18;
      const c = p.deadPos;
      cam.up.set(0, 1, 0);
      cam.position.set(c.x + Math.sin(Cam.orbit) * 95, Math.max(12, c.y) + 34, c.z + Math.cos(Cam.orbit) * 95);
      cam.lookAt(c.x, Math.max(6, c.y), c.z);
      Cam.ready = false;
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
      const amp = fs.abK * C.shakeAB + Core.clamp((fs.gShow - 5) / 4, 0, 1) * C.shakeG + (fs.stallWarn ? C.shakeStall : 0);
      if (amp > 0) {
        const t = Main.simTime;
        cam.rotateX(amp * (Math.sin(t * 37.1) + 0.6 * Math.sin(t * 61.7 + 1.3)));
        cam.rotateY(amp * (Math.sin(t * 41.3 + 2.1) + 0.6 * Math.sin(t * 53.9)));
      }
    }
    Cam.fov = Core.damp(Cam.fov, fovT, 3, dt);
    if (Math.abs(cam.fov - Cam.fov) > 0.01) { cam.fov = Cam.fov; cam.updateProjectionMatrix(); }
    Cam.reticles(p);
  },

  // 화면 표시: 조준원(마우스 에임)과 기수 표시
  reticles: function (p) {
    const fs = p.fs, show = !p.dead && !Main.paused;
    Cam.place('aim', show && Input.mode === 'aim' ? Cam._p.copy(fs.pos).addScaledVector(Input.aimDir, 3000) : null);
    Cam.place('nose', show ? Cam._p.copy(fs.pos).add(Cam._a.set(0, 0, -3000).applyQuaternion(fs.q)) : null);
  },

  place: function (id, wp) {
    const el = Core.$(id);
    if (!wp) { el.classList.add('off'); return; }
    wp.project(World.camera);
    if (wp.z > 1 || wp.z < -1) { el.classList.add('off'); return; }
    const w = window.innerWidth, h = window.innerHeight;
    el.classList.remove('off');
    el.style.transform = 'translate(' + ((wp.x * 0.5 + 0.5) * w).toFixed(1) + 'px,' + ((-wp.y * 0.5 + 0.5) * h).toFixed(1) + 'px)';
  }
};
