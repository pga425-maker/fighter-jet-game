/* ==========================================================================
 * 효과(Fx): 날개 끝 베이퍼 같은 꼬리 리본
 * (폭발·연기 트레일·예광탄은 Phase 2에서 여기에 더한다)
 * ========================================================================== */
const Fx = {
  trails: [],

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
      this.pts = [];                         // { x, y, z, a(진하기), t(남긴 시각) }
      const n = this.max * 2;
      this.posArr = new Float32Array(n * 3);
      this.aArr = new Float32Array(n);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
      geo.setAttribute('aA', new THREE.BufferAttribute(this.aArr, 1));
      const idx = [];
      for (let i = 0; i + 1 < this.max; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      geo.setIndex(idx);
      geo.setDrawRange(0, 0);
      this.geo = geo;
      this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { uCol: { value: new THREE.Vector3().fromArray(o.color || [0.95, 0.97, 1.0]) } },
        vertexShader:
          'attribute float aA;\nvarying float vA;\n' +
          'void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }\n',
        fragmentShader:
          'uniform vec3 uCol;\nvarying float vA;\n' +
          'void main(){ gl_FragColor = vec4(uCol, vA);' + World.GLSL_OUT + '}\n',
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
        const a = p.a * this.alpha * (1 - age) * Math.min(1, i / 3) * near;    // 꼬리 끝과 첫 점은 부드럽게
        A[i * 2] = a; A[i * 2 + 1] = a;
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.aA.needsUpdate = true;
      this.geo.setDrawRange(0, (n - 1) * 6);
    }
  },

  update: function (t, cam) {
    for (let i = 0; i < Fx.trails.length; i++) Fx.trails[i].update(t, cam);
  }
};
