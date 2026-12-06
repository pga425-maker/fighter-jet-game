/* ==========================================================================
 * 효과(Fx): 날개 끝 베이퍼 같은 꼬리 리본, 파티클 풀(불꽃·연기·물보라), 폭발
 * 예광탄 줄(Streaks), 기관총 불꽃·피격 불티·물보라, 미사일 연기, 연기 꼬리를 끄는 파편
 * ========================================================================== */
const Fx = {
  trails: [],
  k: 1,                  // 폭발 파티클 수 배율 (저사양 모드에서 줄인다)
  pools: {},             // fire(더하기 합성, 빛나는 불꽃) / smoke(보통 합성, 연기·물보라)
  lastT: 0,

  /* ---------- 꼬리 리본 ----------
   * 매 프레임 한 점씩 남기고, 점은 life초 동안 옅어지며 퍼진다.
   * 리본은 늘 카메라를 보게 펴서 어느 방향에서 봐도 납작해지지 않는다 */
  Trail: class {
    constructor(o) {
      this.max = o.max || 64;
      this.life = o.life || 0.7;
      this.width = o.width || 0.22;
      this.spread = o.spread || 1.6;         // 끝으로 갈수록 몇 배까지 넓어지는지
      this.alpha = o.alpha || 0.55;
      this.nearFade = o.nearFade || [6, 26];  // 카메라와 이 거리(m) 사이에서 옅어진다
      this.soft = !!o.soft;                  // true면 띠 가장자리를 부드럽게 (연기처럼), 새로 생긴 쪽 끝도 옅게
      this.pts = [];                         // { x, y, z, a(진하기), t(남긴 시각) }
      const n = this.max * 2;
      this.posArr = new Float32Array(n * 3);
      this.aArr = new Float32Array(n);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
      geo.setAttribute('aA', new THREE.BufferAttribute(this.aArr, 1));
      const side = new Float32Array(n);
      for (let i = 0; i < n; i++) side[i] = i % 2 ? 1 : -1;
      geo.setAttribute('aS', new THREE.BufferAttribute(side, 1));
      const idx = [];
      for (let i = 0; i + 1 < this.max; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      geo.setIndex(idx);
      geo.setDrawRange(0, 0);
      this.geo = geo;
      this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { uCol: { value: new THREE.Vector3().fromArray(o.color || [0.95, 0.97, 1.0]) } },
        vertexShader:
          'attribute float aA;\nattribute float aS;\nvarying float vA;\nvarying float vS;\n' +
          'void main(){ vA = aA; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }\n',
        fragmentShader:
          'uniform vec3 uCol;\nvarying float vA;\nvarying float vS;\n' +
          'void main(){ float e = ' + (this.soft ? '1.0 - vS * vS' : '1.0') + ';\n' +
          '  gl_FragColor = vec4(uCol, vA * e * e);' + World.GLSL_OUT + '}\n',
        transparent: true, depthWrite: false, side: THREE.DoubleSide
      }));
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 10;
      World.scene.add(this.mesh);
      Fx.trails.push(this);
    }

    // 지금 위치에 점 하나. a가 0이면 끊긴 구간 (이전 리본과 이어지지 않게 남기지 않는다)
    push(p, a, t) {
      if (a <= 0.01) { if (this.pts.length && this.pts[this.pts.length - 1].a > 0) this.pts.push({ x: p.x, y: p.y, z: p.z, a: 0, t: t }); }
      else this.pts.push({ x: p.x, y: p.y, z: p.z, a: a, t: t });
      while (this.pts.length > this.max) this.pts.shift();
    }

    update(t, cam) {
      while (this.pts.length && t - this.pts[0].t > this.life) this.pts.shift();
      const n = this.pts.length;
      if (n < 2) { this.geo.setDrawRange(0, 0); return; }
      const P = this.posArr, A = this.aArr;
      for (let i = 0; i < n; i++) {
        const p = this.pts[i], q = this.pts[Math.min(n - 1, i + 1)], o = this.pts[Math.max(0, i - 1)];
        // 리본 진행 방향 × 카메라 방향 = 리본을 펼 방향
        const dx = q.x - o.x, dy = q.y - o.y, dz = q.z - o.z;
        const cx = cam.x - p.x, cy = cam.y - p.y, cz = cam.z - p.z;
        let sx = dy * cz - dz * cy, sy = dz * cx - dx * cz, sz = dx * cy - dy * cx;
        const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
        const age = (t - p.t) / this.life;
        const hw = this.width * 0.5 * (1 + (this.spread - 1) * age) / sl;
        sx *= hw; sy *= hw; sz *= hw;
        P[i * 6] = p.x - sx; P[i * 6 + 1] = p.y - sy; P[i * 6 + 2] = p.z - sz;
        P[i * 6 + 3] = p.x + sx; P[i * 6 + 4] = p.y + sy; P[i * 6 + 5] = p.z + sz;
        const cd = Math.sqrt(cx * cx + cy * cy + cz * cz);
        const near = Core.clamp((cd - this.nearFade[0]) / (this.nearFade[1] - this.nearFade[0]), 0, 1);   // 카메라 바로 옆을 지나는 부분은 투명하게
        let a = p.a * this.alpha * (1 - age) * Math.min(1, i / 3) * near;    // 꼬리 끝과 첫 점은 부드럽게
        if (this.soft && i === n - 1) a *= 0.35;                                // 막 생긴 쪽(불꽃 바로 뒤)은 옅게
        A[i * 2] = a; A[i * 2 + 1] = a;
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.aA.needsUpdate = true;
      this.geo.setDrawRange(0, (n - 1) * 6);
    }
  },

  /* ---------- 파티클 풀 ----------
   * 미리 max개 자리를 만들어 두고 돌려 쓴다 (매번 새로 만들지 않아 느려지지 않는다)
   * 점마다 위치·속도·수명·크기(처음→끝)·색(처음→중간→끝, rgba)을 가진다. 크기 단위는 m */
  Pool: class {
    constructor(o) {
      this.max = o.max;
      this.p = [];
      this.free = [];
      this.dirty = false;          // 지난 프레임에 살아 있는 점이 있었는지
      for (let i = 0; i < this.max; i++) { this.p.push({ alive: false }); this.free.push(this.max - 1 - i); }
      this.posArr = new Float32Array(this.max * 3);
      this.sizeArr = new Float32Array(this.max);
      this.colArr = new Float32Array(this.max * 4);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
      geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeArr, 1));
      geo.setAttribute('aCol', new THREE.BufferAttribute(this.colArr, 4));
      this.geo = geo;
      this.mat = new THREE.ShaderMaterial({
        uniforms: { uScale: { value: 600 }, uSoft: { value: o.soft || 0.15 } },
        vertexShader:
          'attribute float aSize;\nattribute vec4 aCol;\nuniform float uScale;\nvarying vec4 vCol;\n' +
          'void main(){ vCol = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0);\n' +
          '  gl_PointSize = aCol.a > 0.002 ? clamp(aSize * uScale / max(0.5, -mv.z), 1.0, 900.0) : 0.0;\n' +
          '  gl_Position = projectionMatrix * mv; }\n',
        fragmentShader:
          'uniform float uSoft;\nvarying vec4 vCol;\n' +
          'void main(){ vec2 d = gl_PointCoord * 2.0 - 1.0; float r = dot(d, d);\n' +
          '  if (r > 1.0) discard;\n' +
          '  float a = vCol.a * smoothstep(1.0, uSoft, r);\n' +
          '  gl_FragColor = vec4(vCol.rgb, a);' + World.GLSL_OUT + '}\n',
        transparent: true, depthWrite: false,
        blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending
      });
      this.mesh = new THREE.Points(geo, this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = o.additive ? 12 : 11;
      World.scene.add(this.mesh);
    }

    // o: { x,y,z, vx,vy,vz, life, s0, s1, c0, c1, c2 ([r,g,b,a] 선형색), drag(1/s), grav(m/s², 아래로 +), rise(뜨는 힘) }
    spawn(o) {
      if (!this.free.length) return;
      const i = this.free.pop(), q = this.p[i];
      q.alive = true; q.age = 0; q.born = Main.simTime; q.fresh = true;    // 태어난 게임 시각 (첫 움직임을 그만큼만)
      q.x = o.x; q.y = o.y; q.z = o.z; q.vx = o.vx || 0; q.vy = o.vy || 0; q.vz = o.vz || 0;
      q.life = o.life; q.s0 = o.s0; q.s1 = o.s1; q.c0 = o.c0; q.c1 = o.c1 || o.c0; q.c2 = o.c2 || q.c1;
      q.drag = o.drag || 0; q.grav = o.grav || 0; q.rise = o.rise || 0;
    }

    // 효과는 화면 프레임마다 움직이고 게임 계산은 그 사이 여러 번 돈다. 그 사이 태어난 점은 첫 프레임에 태어난 뒤 시간만큼만 움직인다
    // (안 그러면 빠른 미사일 불꽃이 한 프레임치를 더 날아가 미사일보다 앞에 보인다)
    update(dt, now) {
      // 살아 있는 점이 없으면 계산도 GPU 업로드도 하지 않는다 (마지막 점이 사라진 프레임에만 한 번 지운다)
      const live = this.max - this.free.length;
      if (!live && !this.dirty) return;
      this.dirty = live > 0;
      const P = this.posArr, S = this.sizeArr, C = this.colArr;
      for (let i = 0; i < this.max; i++) {
        const q = this.p[i];
        if (!q.alive) { C[i * 4 + 3] = 0; continue; }
        let d = dt;
        if (q.fresh) { q.fresh = false; d = Math.min(dt, Math.max(0, now - q.born)); }
        q.age += d;
        if (q.age >= q.life || q.y < -2) { q.alive = false; this.free.push(i); C[i * 4 + 3] = 0; continue; }
        const k = Math.exp(-q.drag * d);
        q.vx *= k; q.vy = q.vy * k + (q.rise - q.grav) * d; q.vz *= k;
        q.x += q.vx * d; q.y += q.vy * d; q.z += q.vz * d;
        const t = q.age / q.life;
        P[i * 3] = q.x; P[i * 3 + 1] = q.y; P[i * 3 + 2] = q.z;
        S[i] = q.s0 + (q.s1 - q.s0) * Math.sqrt(t);
        // 색: 처음 → 가운데(t=0.35) → 끝
        const a = t < 0.35 ? q.c0 : q.c1, b = t < 0.35 ? q.c1 : q.c2, u = t < 0.35 ? t / 0.35 : (t - 0.35) / 0.65;
        for (let c = 0; c < 4; c++) C[i * 4 + c] = a[c] + (b[c] - a[c]) * u;
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.aSize.needsUpdate = true;
      this.geo.attributes.aCol.needsUpdate = true;
    }

    count() { return this.max - this.free.length; }
  },

  /* ---------- 예광탄 줄 ----------
   * 탄 하나를 머리(앞)에서 꼬리로 갈수록 옅어지는 납작한 띠로 그린다. 띠는 늘 카메라를 보게 편다
   * 매 프레임 begin → add(탄마다) → end. 멀리 있어도 약 2px보다 가늘어지지 않는다 */
  Streaks: class {
    constructor(max, color) {
      this.max = max; this.n = 0;
      this.posArr = new Float32Array(max * 4 * 3);
      this.uvArr = new Float32Array(max * 4 * 2);
      const geo = new THREE.BufferGeometry(), idx = [];
      geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
      geo.setAttribute('aUV', new THREE.BufferAttribute(this.uvArr, 2));
      for (let i = 0; i < max; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      geo.setIndex(idx);
      geo.setDrawRange(0, 0);
      this.geo = geo;
      this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { uCol: { value: new THREE.Vector3().fromArray(color) } },
        vertexShader:
          'attribute vec2 aUV;\nvarying vec2 vUV;\n' +
          'void main(){ vUV = aUV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }\n',
        fragmentShader:
          'uniform vec3 uCol;\nvarying vec2 vUV;\n' +
          'void main(){ float w = 1.0 - vUV.x * vUV.x; float a = w * w * vUV.y * vUV.y;\n' +
          '  vec3 c = mix(uCol, vec3(uCol.r, uCol.r * 0.9, uCol.r * 0.7), w * vUV.y * 0.6);\n' +   // 가운데·머리는 하얗게
          '  gl_FragColor = vec4(c * a, a);' + World.GLSL_OUT + '}\n',
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
      }));
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 12;
      World.scene.add(this.mesh);
    }

    begin(cam) {
      this.n = 0; this.cam = cam;
      // 화면 1px이 거리 1m에서 몇 m인지 (최소 굵기 계산용)
      const c = World.camera;
      this.pxAng = 2 * Math.tan(c.fov * Core.DEG / 2) / Math.max(1, World.renderer.domElement.height);
    }

    // h: 머리 위치, d: 진행 방향(단위 벡터), len: 길이(m), w: 굵기(m)
    add(h, d, len, w) {
      if (this.n >= this.max) return;
      const cam = this.cam, P = this.posArr, U = this.uvArr, i = this.n++;
      const tx = h.x - d.x * len, ty = h.y - d.y * len, tz = h.z - d.z * len;
      const cx = cam.x - h.x, cy = cam.y - h.y, cz = cam.z - h.z, dist = Math.sqrt(cx * cx + cy * cy + cz * cz);
      let sx = d.y * cz - d.z * cy, sy = d.z * cx - d.x * cz, sz = d.x * cy - d.y * cx;
      const hw = Math.max(w, dist * this.pxAng * 2.2) * 0.5 / (Math.sqrt(sx * sx + sy * sy + sz * sz) || 1);
      sx *= hw; sy *= hw; sz *= hw;
      const o = i * 12;
      P[o] = h.x - sx; P[o + 1] = h.y - sy; P[o + 2] = h.z - sz;
      P[o + 3] = h.x + sx; P[o + 4] = h.y + sy; P[o + 5] = h.z + sz;
      P[o + 6] = tx - sx; P[o + 7] = ty - sy; P[o + 8] = tz - sz;
      P[o + 9] = tx + sx; P[o + 10] = ty + sy; P[o + 11] = tz + sz;
      const q = i * 8;
      U[q] = -1; U[q + 1] = 1; U[q + 2] = 1; U[q + 3] = 1; U[q + 4] = -1; U[q + 5] = 0; U[q + 6] = 1; U[q + 7] = 0;
    }

    end() {
      if (this.n) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aUV.needsUpdate = true; }
      this.geo.setDrawRange(0, this.n * 6);
    }
  },

  // 기관총 총구 불꽃: 총구에 붙어 가는 짧은 번쩍임 (v: 기체 속도)
  muzzle: function (p, v) {
    const F = Fx.pools.fire, R = Core.rnd;
    F.spawn({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, life: 0.04, s0: 0.55 + R() * 0.3, s1: 0.25, c0: [5, 3.4, 1.2, 1], c1: [3.5, 1.5, 0.3, 0.8], c2: [1, 0.3, 0.05, 0] });
  },

  // 탄이 맞은 곳의 불티와 작은 연기 (size: 크기 배율, 멀리서 쏘는 배는 크게)
  spark: function (p, size) {
    const F = Fx.pools.fire, S = Fx.pools.smoke, R = Core.rnd;
    for (let i = 0; i < 4; i++) {
      const d = Fx._dir(), sp = 10 + R() * 25;
      F.spawn({ x: p.x, y: p.y, z: p.z, vx: d[0] * sp, vy: d[1] * sp, vz: d[2] * sp, life: 0.15 + R() * 0.2,
        s0: 0.9 * size, s1: 0.3 * size, drag: 3, grav: 9.8, c0: [6, 4.4, 2, 1], c1: [4, 1.6, 0.3, 0.9], c2: [1, 0.2, 0.05, 0] });
    }
    F.spawn({ x: p.x, y: p.y, z: p.z, life: 0.08, s0: 2.2 * size, s1: 1.2 * size, c0: [6, 5, 3, 1], c1: [3, 1.5, 0.4, 0.6], c2: [1, 0.3, 0.05, 0] });
    S.spawn({ x: p.x, y: p.y, z: p.z, vy: 1.5, life: 0.9 + R() * 0.5, s0: 1 * size, s1: 4 * size, drag: 1, rise: 1,
      c0: [0.2, 0.19, 0.18, 0.5], c1: [0.25, 0.24, 0.23, 0.35], c2: [0.3, 0.3, 0.3, 0] });
  },

  /* 큰 받음각 수증기: 기수를 확 들 때 날개 윗면·등에서 하얀 구름이 터진다 (코브라·쿨비트 시작)
   * 몸체 좌표에서 날개 위 점을 골라 월드로 옮긴다. 기체와 거의 같이 가다가 0.3~0.65초 만에 퍼지며 사라진다 */
  _vp: null,
  vaporBurst: function (fs, n) {
    const S = Fx.pools.smoke, R = Core.rnd, p = Fx._vp || (Fx._vp = new THREE.Vector3());
    for (let i = 0; i < n; i++) {
      let x, z;
      if (R() < 0.75) {                                         // 주익 윗면: 앞전에서 뒤로 3m 안
        x = (R() < 0.5 ? -1 : 1) * (1.8 + R() * 4.6);
        z = -2.6 + (Math.abs(x) - 1.6) * 1.15 + R() * 3.0;
      } else { x = (R() - 0.5) * 2.4; z = -6 + R() * 8; }      // 동체 등
      p.set(x, 0.5 + R() * 0.8, z).applyQuaternion(fs.q).add(fs.pos);
      const k = 0.92 + R() * 0.06;
      S.spawn({ x: p.x, y: p.y, z: p.z, vx: fs.vel.x * k + (R() - 0.5) * 8, vy: fs.vel.y * k + (R() - 0.5) * 8, vz: fs.vel.z * k + (R() - 0.5) * 8,
        life: 0.3 + R() * 0.35, s0: 1.6 + R() * 1.0, s1: 4 + R() * 3, drag: 0.6,
        c0: [0.95, 0.97, 1.0, 0.0], c1: [0.93, 0.95, 0.98, 0.5], c2: [0.9, 0.92, 0.95, 0] });
    }
  },

  // 탄이 바다에 떨어진 곳의 물보라 (가늘게 솟았다가 떨어진다)
  splash: function (p) {
    const S = Fx.pools.smoke, R = Core.rnd;
    for (let i = 0; i < 4; i++) {
      S.spawn({ x: p.x + (R() - 0.5) * 1.5, y: 0.5, z: p.z + (R() - 0.5) * 1.5, vx: (R() - 0.5) * 3, vy: 10 + R() * 14, vz: (R() - 0.5) * 3,
        life: 1.1 + R() * 0.7, s0: 1.4, s1: 4.5 + R() * 2.5, drag: 0.5, grav: 9.8,
        c0: [0.95, 0.97, 1.0, 0.85], c1: [0.88, 0.92, 0.96, 0.6], c2: [0.85, 0.88, 0.92, 0] });
    }
  },

  init: function () {
    Fx.pools.fire = new Fx.Pool({ max: 500, additive: true, soft: 0.05 });
    Fx.pools.smoke = new Fx.Pool({ max: 900, additive: false, soft: 0.25 });   // 폭발 연기·물기둥 + 배 물보라·피격 연기
  },

  // 방향이 고른 무작위 단위 벡터
  _dir: function () {
    const u = Core.rnd() * 2 - 1, a = Core.rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    return [r * Math.cos(a), u, r * Math.sin(a)];
  },

  /* ---------- 폭발 ----------
   * p: 위치, v: 폭발한 물체의 속도(불덩이·연기가 그 방향으로 조금 쏠린다), size: 크기 배율 (전투기 1)
   * kind: 'air' 공중 폭발 / 'hit' 배 같은 단단한 곳에 맞음 / 'water' 바다에 떨어짐. 안 주면 높이 25m 아래는 water
   * o: { debris: 불붙은 파편 수, quake: false면 화면을 흔들지 않는다 }
   * 실제 모습을 따른다:
   *  - 섬광: 아주 짧고(0.05~0.1초) 아주 밝다
   *  - 불덩이: 공중 폭발은 0.3~0.6초로 짧고 작다. 배에 맞으면 크고 오래 타며 위로 말려 올라간다
   *  - 연기: 공중 폭발 뒤에는 검은 연기 구름이 제자리에 오래(10초 넘게) 남아 회색으로 옅어진다. 배는 검은 기둥으로 솟는다
   *  - 큰 폭발은 습한 공기에서 하얀 응결 구름(충격파)이 순간 번졌다 사라진다
   *  - 바다: 가늘고 높은 물기둥 + 왕관처럼 튀는 물보라 + 바닥에 퍼지는 물안개 고리
   *  - 충격파(화면 흔들림)는 빛보다 늦게 온다: 거리 ÷ 음속(343m/s) 뒤 (Cam.blast) */
  explode: function (p, v, size, kind, o) {
    size = size || 1; o = o || {};
    kind = kind || (p.y < 25 ? 'water' : 'air');
    const F = Fx.pools.fire, S = Fx.pools.smoke, R = Core.rnd;
    const vx = v ? v.x : 0, vy = v ? v.y : 0, vz = v ? v.z : 0;
    const n = function (c) { return Math.max(1, Math.round(c * Fx.k)); };
    const air = kind === 'air', hit = kind === 'hit', water = kind === 'water';
    // 섬광: 한가운데 하얗게, 둘레에 넓고 옅은 빛
    F.spawn({ x: p.x, y: p.y, z: p.z, vx: vx * 0.3, vy: vy * 0.3, vz: vz * 0.3, life: 0.07, s0: 16 * size, s1: 6 * size, c0: [9, 8, 6, 1], c1: [6, 4, 2, 0.8], c2: [2, 0.8, 0.2, 0] });
    F.spawn({ x: p.x, y: p.y, z: p.z, vx: vx * 0.3, vy: vy * 0.3, vz: vz * 0.3, life: 0.16, s0: 45 * size, s1: 30 * size, c0: [1.6, 1.3, 0.9, 0.45], c1: [0.9, 0.5, 0.2, 0.2], c2: [0.3, 0.1, 0.02, 0] });
    // 불덩이: 처음엔 빠르게 부풀었다가 공기에 막혀 멈추고, 하얀 노랑 → 주황 → 검붉게 식는다
    const fb = air ? 24 : hit ? 40 : 10, k0 = air ? 0.15 : 0.05;
    for (let i = 0, m = n(fb); i < m; i++) {
      const d = Fx._dir(), sp = (air ? 10 + R() * 26 : 8 + R() * 22) * size;
      F.spawn({ x: p.x, y: p.y, z: p.z, vx: vx * k0 + d[0] * sp, vy: vy * k0 + (hit ? Math.abs(d[1]) * 0.6 + 0.3 : d[1]) * sp, vz: vz * k0 + d[2] * sp,
        life: air ? 0.28 + R() * 0.35 : hit ? 0.8 + R() * 1.0 : 0.15 + R() * 0.15,
        s0: (air ? 2.2 : 3.5) * size * (0.7 + R() * 0.6), s1: (air ? 7 : 12) * size * (0.7 + R() * 0.6), drag: air ? 4.5 : 2.2, rise: hit ? 10 : 2,
        c0: [7.0, 5.6, 3.2, 1.0], c1: [4.2, 1.5, 0.3, 0.9], c2: [0.7, 0.12, 0.02, 0] });
    }
    // 불티: 빠르게 흩어지며 떨어지는 작은 불똥
    for (let i = 0, m = n(water ? 6 : 22); i < m; i++) {
      const d = Fx._dir(), sp = (40 + R() * 80) * Math.sqrt(size);
      F.spawn({ x: p.x, y: p.y, z: p.z, vx: vx * k0 + d[0] * sp, vy: vy * k0 + (hit ? Math.abs(d[1]) * 0.8 + 0.2 : d[1]) * sp, vz: vz * k0 + d[2] * sp,
        life: 0.5 + R() * 0.9, s0: 0.7, s1: 0.25, drag: 1.4, grav: 9.8,
        c0: [6, 3.8, 1.4, 1.0], c1: [3.2, 1.1, 0.2, 0.9], c2: [0.8, 0.2, 0.05, 0] });
    }
    if (air) {
      // 검은 연기 구름: 불덩이 자리에서 생겨 금방 멈추고, 아주 천천히 부풀며 오래 남는다. 검정 → 짙은 회갈색 → 옅은 회색
      for (let i = 0, m = n(20); i < m; i++) {
        const d = Fx._dir(), sp = (6 + R() * 16) * size, r = R() * 3 * size;
        S.spawn({ x: p.x + d[0] * r, y: p.y + d[1] * r, z: p.z + d[2] * r, vx: vx * 0.12 + d[0] * sp, vy: vy * 0.12 + d[1] * sp, vz: vz * 0.12 + d[2] * sp,
          life: 9 + R() * 6, s0: (3 + R() * 2) * size, s1: (16 + R() * 10) * size, drag: 3.2, rise: 0.5,
          c0: [0.05, 0.045, 0.04, 0.55], c1: [0.09, 0.08, 0.07, 0.8], c2: [0.42, 0.42, 0.43, 0] });
      }
    }
    if (hit) {
      // 검은 연기 기둥: 불덩이를 따라 위로 말려 올라가 넓게 퍼진다
      for (let i = 0, m = n(30); i < m; i++) {
        const d = Fx._dir(), sp = (4 + R() * 10) * size;
        S.spawn({ x: p.x + d[0] * 4 * size, y: p.y + Math.abs(d[1]) * 3 * size, z: p.z + d[2] * 4 * size, vx: d[0] * sp, vy: 6 + Math.abs(d[1]) * sp * 1.5, vz: d[2] * sp,
          life: 7 + R() * 6, s0: (5 + R() * 4) * size, s1: (24 + R() * 18) * size, drag: 0.9, rise: 3.5,
          c0: [0.05, 0.045, 0.04, 0.3], c1: [0.06, 0.055, 0.05, 0.85], c2: [0.25, 0.25, 0.26, 0] });
      }
    }
    if (size >= 1.2 && !water) {
      // 응결 구름: 충격파가 지나가며 순간 하얗게 번졌다가 바로 사라진다
      S.spawn({ x: p.x, y: p.y, z: p.z, life: 0.22, s0: 6 * size, s1: 55 * size, c0: [0.95, 0.96, 0.98, 0.35], c1: [0.95, 0.96, 0.98, 0.18], c2: [0.95, 0.96, 0.98, 0] });
    }
    if (water || (hit && p.y < 3)) {                       // 배는 물에 닿는 높이에 맞았을 때만
      const ws = water ? size : size * 0.5;
      // 물기둥: 가늘고 높게 솟았다가 무너진다
      for (let i = 0, m = n(46); i < m; i++) {
        const a = R() * Math.PI * 2, r = R() * 2.5 * ws, sp = (20 + R() * 45) * ws, out = 0.08 + R() * 0.12;
        S.spawn({ x: p.x + Math.cos(a) * r, y: 1, z: p.z + Math.sin(a) * r, vx: Math.cos(a) * sp * out, vy: sp, vz: Math.sin(a) * sp * out,
          life: 1.8 + R() * 1.6, s0: (1.6 + R() * 1.6) * ws, s1: (6 + R() * 6) * ws, drag: 0.35, grav: 9.8,
          c0: [0.96, 0.98, 1.0, 0.95], c1: [0.88, 0.92, 0.96, 0.75], c2: [0.82, 0.86, 0.9, 0] });
      }
      // 왕관 물보라: 비스듬히 바깥으로 튀어 떨어진다
      for (let i = 0, m = n(22); i < m; i++) {
        const a = R() * Math.PI * 2, sp = (12 + R() * 16) * ws;
        S.spawn({ x: p.x, y: 1, z: p.z, vx: Math.cos(a) * sp, vy: sp * (0.9 + R() * 0.6), vz: Math.sin(a) * sp,
          life: 1.3 + R() * 0.8, s0: 1.2 * ws, s1: (4 + R() * 3) * ws, drag: 0.4, grav: 9.8,
          c0: [0.95, 0.97, 1.0, 0.8], c1: [0.88, 0.92, 0.96, 0.55], c2: [0.85, 0.88, 0.92, 0] });
      }
      // 바닥 물안개 고리: 물기둥이 무너지며 바다 위로 낮게 퍼진다
      for (let i = 0, m = n(24); i < m; i++) {
        const a = (i / m) * Math.PI * 2, sp = (7 + R() * 5) * ws;
        S.spawn({ x: p.x, y: 2, z: p.z, vx: Math.cos(a) * sp, vy: 0.5 + R(), vz: Math.sin(a) * sp,
          life: 3.5 + R() * 2, s0: 4 * ws, s1: (18 + R() * 8) * ws, drag: 0.7,
          c0: [0.9, 0.93, 0.96, 0.0], c1: [0.86, 0.9, 0.94, 0.45], c2: [0.82, 0.86, 0.9, 0] });
      }
    }
    // 불붙은 파편: 연기 꼬리를 끌며 포물선으로 떨어진다
    if (o.debris) Fx.debris(p, v, o.debris, size, hit);
    if (o.quake !== false && typeof Cam !== 'undefined') Cam.blast(p, size);
  },

  /* ---------- 파편 ----------
   * 격추된 기체·맞은 배에서 튀는 조각 (한꺼번에 32개까지). 조각 하나가 날아가며 0.07초마다 연기(타는 동안은 불꽃도)를 남긴다 */
  bits: [],
  debris: function (p, v, count, size, up) {
    const R = Core.rnd;
    for (let i = 0, m = Math.max(1, Math.round(count * Fx.k)); i < m; i++) {
      if (Fx.bits.length >= 32) break;
      const d = Fx._dir(), sp = (14 + R() * 26) * Math.sqrt(size);
      Fx.bits.push({ x: p.x, y: p.y, z: p.z, vx: (v ? v.x * 0.6 : 0) + d[0] * sp, vy: (v ? v.y * 0.6 : 0) + (up ? Math.abs(d[1]) * 0.8 + 0.5 : d[1] + 0.15) * sp,
        vz: (v ? v.z * 0.6 : 0) + d[2] * sp, age: 0, life: 3 + R() * 3, burn: 1.5 + R() * 2.5, puff: 0, s: 0.8 + R() * 0.8 });
    }
  },
  _bits: function (dt) {
    const F = Fx.pools.fire, S = Fx.pools.smoke, R = Core.rnd;
    for (let i = Fx.bits.length - 1; i >= 0; i--) {
      const b = Fx.bits[i], k = Math.exp(-0.25 * dt);
      b.age += dt;
      b.vx *= k; b.vz *= k; b.vy = b.vy * k - 9.8 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.y < 0.5) { Fx.splash({ x: b.x, y: 0, z: b.z }); Fx.bits.splice(i, 1); continue; }
      if (b.age > b.life) { Fx.bits.splice(i, 1); continue; }
      b.puff -= dt;
      if (b.puff > 0) continue;
      b.puff = 0.07;
      const fade = 1 - b.age / b.life;
      S.spawn({ x: b.x, y: b.y, z: b.z, vx: b.vx * 0.1, vy: b.vy * 0.1 + 1, vz: b.vz * 0.1, life: 1.4 + R() * 0.9, s0: 1.0 * b.s, s1: (4.5 + R() * 3) * b.s, drag: 1.2, rise: 0.8,
        c0: [0.06, 0.055, 0.05, 0.75 * fade], c1: [0.1, 0.095, 0.09, 0.55 * fade], c2: [0.35, 0.35, 0.36, 0] });
      if (b.age < b.burn) F.spawn({ x: b.x, y: b.y, z: b.z, vx: b.vx * 0.5, vy: b.vy * 0.5, vz: b.vz * 0.5, life: 0.12, s0: 1.3 * b.s, s1: 0.5 * b.s,
        c0: [6, 3.6, 1.2, 1], c1: [3.5, 1.2, 0.2, 0.8], c2: [0.8, 0.2, 0.05, 0] });
    }
  },

  // t: 게임 시간 (멈추면 효과도 멈춘다), cam: 카메라 위치
  update: function (t, cam) {
    const dt = Math.max(0, Math.min(0.1, t - Fx.lastT));
    Fx.lastT = t;
    for (let i = 0; i < Fx.trails.length; i++) Fx.trails[i].update(t, cam);
    if (dt > 0) Fx._bits(dt);
    // 점 크기 환산: 화면 높이(px) ÷ (2·tan(시야각/2)) → 1m가 1m 거리에서 몇 px인지
    const c = World.camera, h = World.renderer.domElement.height;
    const scale = h / (2 * Math.tan(c.fov * Core.DEG / 2));
    for (const k in Fx.pools) { Fx.pools[k].mat.uniforms.uScale.value = scale; Fx.pools[k].update(dt, t); }
  }
};
