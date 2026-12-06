/* ==========================================================================
 * 효과(Fx): 날개 끝 베이퍼 같은 꼬리 리본, 파티클 풀(불꽃·연기·물보라), 폭발
 * 예광탄 줄(Streaks), 기관총 불꽃·피격 불티·물보라 (미사일 연기 트레일은 Phase 2-3에서 더한다)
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
   * p: 위치, v: 폭발한 물체의 속도(파편이 그 방향으로 쏠린다), size: 크기 배율 (전투기 1)
   * 바다 가까이(water)면 물기둥·물보라가 함께 솟는다 */
  explode: function (p, v, size) {
    size = size || 1;
    const F = Fx.pools.fire, S = Fx.pools.smoke, R = Core.rnd;
    const vx = v ? v.x * 0.25 : 0, vy = v ? v.y * 0.25 : 0, vz = v ? v.z * 0.25 : 0;
    const water = p.y < 25, n = function (c) { return Math.round(c * Fx.k); };
    // 번쩍이는 불덩이
    for (let i = 0, m = n(46); i < m; i++) {
      const d = Fx._dir(), sp = (8 + R() * 34) * size;
      F.spawn({ x: p.x, y: p.y, z: p.z, vx: vx + d[0] * sp, vy: vy + (water ? Math.abs(d[1]) * 0.8 : d[1]) * sp, vz: vz + d[2] * sp,
        life: 0.45 + R() * 0.75, s0: (3 + R() * 3) * size, s1: (9 + R() * 8) * size, drag: 2.2, rise: 3,
        c0: [5.0, 4.2, 2.6, 1.0], c1: [3.2, 1.2, 0.25, 0.85], c2: [0.6, 0.12, 0.02, 0] });
    }
    // 불티 (작고 빠르게 날아가며 떨어진다)
    for (let i = 0, m = n(30); i < m; i++) {
      const d = Fx._dir(), sp = (30 + R() * 55) * size;
      F.spawn({ x: p.x, y: p.y, z: p.z, vx: vx + d[0] * sp, vy: vy + (d[1] * 0.5 + 0.6) * sp, vz: vz + d[2] * sp,
        life: 0.8 + R() * 1.0, s0: 0.9 * size, s1: 0.4 * size, drag: 0.9, grav: 9.8,
        c0: [4.0, 2.6, 1.0, 1.0], c1: [2.4, 0.9, 0.2, 0.9], c2: [0.8, 0.2, 0.05, 0] });
    }
    // 검은 연기
    for (let i = 0, m = n(34); i < m; i++) {
      const d = Fx._dir(), sp = (4 + R() * 14) * size;
      S.spawn({ x: p.x + d[0] * 3 * size, y: p.y + Math.abs(d[1]) * 3 * size, z: p.z + d[2] * 3 * size, vx: vx * 0.5 + d[0] * sp, vy: Math.abs(d[1]) * sp + 3, vz: vz * 0.5 + d[2] * sp,
        life: 3.5 + R() * 3.0, s0: (5 + R() * 4) * size, s1: (20 + R() * 16) * size, drag: 0.8, rise: 2.2,
        c0: [0.08, 0.07, 0.06, 0.0], c1: [0.06, 0.055, 0.05, 0.75], c2: [0.10, 0.10, 0.10, 0] });
    }
    if (!water) return;
    // 물기둥 (위로 솟았다가 떨어진다)
    for (let i = 0, m = n(60); i < m; i++) {
      const a = R() * Math.PI * 2, r = R() * 4 * size, sp = (14 + R() * 30) * size;
      S.spawn({ x: p.x + Math.cos(a) * r, y: 1, z: p.z + Math.sin(a) * r, vx: Math.cos(a) * sp * 0.25 + vx * 0.3, vy: sp, vz: Math.sin(a) * sp * 0.25 + vz * 0.3,
        life: 1.6 + R() * 1.4, s0: (2 + R() * 2) * size, s1: (7 + R() * 7) * size, drag: 0.6, grav: 9.8,
        c0: [0.95, 0.97, 1.0, 0.9], c1: [0.85, 0.9, 0.95, 0.7], c2: [0.8, 0.85, 0.9, 0] });
    }
    // 물안개 고리
    for (let i = 0, m = n(26); i < m; i++) {
      const a = (i / m) * Math.PI * 2, sp = (9 + R() * 6) * size;
      S.spawn({ x: p.x, y: 1.5, z: p.z, vx: Math.cos(a) * sp, vy: 1 + R() * 2, vz: Math.sin(a) * sp,
        life: 2.5 + R() * 1.5, s0: 4 * size, s1: (16 + R() * 8) * size, drag: 1.1,
        c0: [0.9, 0.93, 0.96, 0.55], c1: [0.85, 0.89, 0.93, 0.35], c2: [0.8, 0.85, 0.9, 0] });
    }
  },

  // t: 게임 시간 (멈추면 효과도 멈춘다), cam: 카메라 위치
  update: function (t, cam) {
    const dt = Math.max(0, Math.min(0.1, t - Fx.lastT));
    Fx.lastT = t;
    for (let i = 0; i < Fx.trails.length; i++) Fx.trails[i].update(t, cam);
    // 점 크기 환산: 화면 높이(px) ÷ (2·tan(시야각/2)) → 1m가 1m 거리에서 몇 px인지
    const c = World.camera, h = World.renderer.domElement.height;
    const scale = h / (2 * Math.tan(c.fov * Core.DEG / 2));
    for (const k in Fx.pools) { Fx.pools[k].mat.uniforms.uScale.value = scale; Fx.pools[k].update(dt, t); }
  }
};
