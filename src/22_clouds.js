/* ==========================================================================
 * 구름층: 뭉게구름 무리 (1300~2400m)
 * - 구름 하나 = 둥근 덩어리(퍼프) 여러 개. 퍼프는 늘 카메라를 보는 사각형에 '솜뭉치' 그림을 붙여 그린다
 *   (같은 사각형을 인스턴싱으로 한 번에 그려서 그리기 명령은 1번이다)
 * - 퍼프를 공처럼 칠한다: 해 쪽은 밝고, 반대쪽과 구름 아래쪽은 어둡다. 해를 보고 서면 가장자리가 빛난다
 * - 밑면 그늘은 픽셀마다 '무리 안 높이'로 정해서 아래에서 보면 구름 밑이 회색이다. 결 무늬를 곱해 가까이서도 덜 뭉개진다
 * - 구름 배치는 period(m) 크기로 반복되고, 카메라 둘레로 감아 놓아 어디로 날아가도 끝이 없다.
 *   반복 경계는 멀어서 안개·거리 페이드로 가려진다
 * - 반투명이라 먼 것부터 그려야 해서, 카메라가 어느 정도 움직이면 퍼프를 거리순으로 다시 늘어놓는다
 * - 카메라가 구름 속에 들어가면 가까운 퍼프는 옅어지고 대신 화면 전체가 구름색으로 덮인다 (#cfx)
 * ========================================================================== */
const Clouds = {
  mesh: null, geo: null, mat: null,
  list: [],              // 구름 무리: { x, y, z, R(감싸는 반지름), puffs: [{ x, y, z, r, shade, rot, tile }] }
  active: 0,             // 지금 그리는 구름 무리 수 (저사양이면 줄인다)
  // 거리순 정렬용 (미리 만들어 재사용: 매번 새 배열을 만들면 가비지 수집으로 화면이 끊길 수 있다)
  pCl: null, pIx: null,  // 퍼프 k → 무리 번호, 무리 안 번호
  dist: null,            // 퍼프 k의 카메라 거리²
  order: null,           // 그릴 순서 (퍼프 번호들)
  lastSort: new THREE.Vector3(1e9, 0, 0), sortAge: 0,
  inside: 0,             // 카메라가 구름 속에 얼마나 들어갔는지 (0~1)
  fxKey: '',
  _c: new THREE.Vector3(),

  // 같은 구름 배치가 매번 나오게 하는 씨앗 있는 난수
  rng: function (seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },

  /* ---------- 솜뭉치 그림 4종 (256×256 한 장에 2×2로) ---------- */
  makeTexture: function () {
    const N = 256, T = 128, cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const g = cv.getContext('2d'), R = Clouds.rng(77);
    for (let k = 0; k < 4; k++) {
      const ox = (k % 2) * T, oy = Math.floor(k / 2) * T, cx = ox + T / 2, cy = oy + T / 2;
      g.save();
      g.beginPath(); g.rect(ox, oy, T, T); g.clip();
      // 작은 공 여러 개를 겹쳐 울퉁불퉁한 솜 모양을 만든다
      for (let i = 0; i < 46; i++) {
        const a = R() * Math.PI * 2, d = Math.sqrt(R()) * T * 0.27, r = T * (0.07 + R() * 0.15);
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const al = 0.16 + R() * 0.2;
        gr.addColorStop(0, 'rgba(255,255,255,' + al + ')');
        gr.addColorStop(0.6, 'rgba(255,255,255,' + al * 0.55 + ')');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(ox, oy, T, T);
      }
      // 가장자리를 부드럽게 깎는다 (칸 경계에는 아무것도 남지 않게)
      g.globalCompositeOperation = 'destination-in';
      const m = g.createRadialGradient(cx, cy, 0, cx, cy, T * 0.46);
      m.addColorStop(0, 'rgba(255,255,255,1)'); m.addColorStop(0.55, 'rgba(255,255,255,0.95)'); m.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = m; g.fillRect(ox, oy, T, T);
      g.restore();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    return tex;
  },

  // 구름 결: 이어 붙여도 이음매가 없는 얼룩 무늬 (가장자리를 넘는 얼룩은 반대편에도 그린다)
  makeDetail: function () {
    const N = 128, cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const g = cv.getContext('2d'), R = Clouds.rng(91);
    g.fillStyle = 'rgb(0,0,0)'; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 70; i++) {
      const x = R() * N, y = R() * N, r = N * (0.07 + R() * 0.16), al = 0.10 + R() * 0.16;
      for (let ox = -N; ox <= N; ox += N) for (let oy = -N; oy <= N; oy += N) {
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        gr.addColorStop(0, 'rgba(255,255,255,' + al + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    return tex;
  },

  /* ---------- 구름 배치 만들기 ---------- */
  // 뭉게구름 한 무리: 아래는 넓고 평평하게, 위로 갈수록 좁고 작은 퍼프가 쌓인다
  makeCluster: function (R, x, z) {
    const C = CONFIG.clouds;
    const W = C.width[0] + R() * (C.width[1] - C.width[0]);
    const H = W * (C.tall[0] + R() * (C.tall[1] - C.tall[0]));
    const base = C.base[0] + R() * (C.base[1] - C.base[0]);
    const n = Math.round(Core.clamp(W / C.puffEvery, C.puffs[0], C.puffs[1]));
    const puffs = [];
    let ext = 0;
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;                   // 0: 바닥 쪽 → 1: 꼭대기 쪽
      const spread = W * 0.5 * (1 - 0.62 * t);
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * spread;
      const r = H * (0.46 - 0.16 * t) * (0.8 + R() * 0.4);
      const px = Math.cos(a) * d, pz = Math.sin(a) * d * 0.75;
      const py = Math.max(r * 0.55, t * H * 0.78 + r * 0.35);
      // 그늘: 아래쪽일수록, 무리의 가운데일수록 어둡다 (빛이 구름을 덜 뚫고 들어온 곳)
      const inner = 1 - Math.min(1, d / Math.max(1, spread));
      const shade = Core.clamp(0.25 + 0.85 * (py / (H + r)) - 0.15 * inner, 0.2, 1);
      puffs.push({ x: px, y: py, z: pz, r: r, shade: shade, rot: R() * Math.PI * 2, tile: Math.floor(R() * 4) });
      ext = Math.max(ext, Math.hypot(px, py - H * 0.4, pz) + r);
    }
    return { x: x, y: base, z: z, H: H, R: ext, puffs: puffs };
  },

  init: function () {
    const C = CONFIG.clouds, R = Clouds.rng(C.seed);
    // 반복 칸 안에 고르게 흩뿌린다 (격자 + 흔들기: 너무 뭉치거나 비지 않게)
    const g = Math.ceil(Math.sqrt(C.count)), cell = C.period / g, cells = [];
    for (let i = 0; i < g * g; i++) cells.push(i);
    for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)), t = cells[i]; cells[i] = cells[j]; cells[j] = t; }
    for (let k = 0; k < C.count; k++) {
      const c = cells[k], gx = c % g, gz = Math.floor(c / g);
      Clouds.list.push(Clouds.makeCluster(R, (gx + 0.15 + R() * 0.7) * cell - C.period / 2, (gz + 0.15 + R() * 0.7) * cell - C.period / 2));
    }
    let maxP = 0;
    for (let i = 0; i < Clouds.list.length; i++) maxP += Clouds.list[i].puffs.length;
    Clouds.pCl = new Uint16Array(maxP); Clouds.pIx = new Uint16Array(maxP);
    Clouds.dist = new Float32Array(maxP); Clouds.order = new Uint16Array(maxP);
    for (let i = 0, k = 0; i < Clouds.list.length; i++) for (let j = 0; j < Clouds.list[i].puffs.length; j++, k++) { Clouds.pCl[k] = i; Clouds.pIx[k] = j; }

    // 사각형 하나(-1~1)를 퍼프 수만큼 인스턴싱한다
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('aBase', new THREE.InstancedBufferAttribute(new Float32Array(maxP * 3), 3));   // 무리 위치 (감기 전)
    geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(new Float32Array(maxP * 4), 4));    // 무리 안 퍼프 위치 xyz, 반지름 w
    geo.setAttribute('aMisc', new THREE.InstancedBufferAttribute(new Float32Array(maxP * 4), 4));   // 그늘, 그림 회전, 그림 번호, 무리 높이
    geo.instanceCount = 0;
    Clouds.geo = geo;

    Clouds.mat = new THREE.ShaderMaterial({
      uniforms: Object.assign({
        uTex: { value: Clouds.makeTexture() }, uDetail: { value: Clouds.makeDetail() }, uDetailOn: { value: 1 },
        uPeriod: { value: C.period },
        uDrift: { value: new THREE.Vector3() },
        uLit: { value: new THREE.Vector3(1, 1, 1) }, uShade: { value: new THREE.Vector3(0.4, 0.45, 0.55) },
        uOpacity: { value: C.opacity }, uNear: { value: new THREE.Vector2(C.nearFade[0], C.nearFade[1]) },
        uFar: { value: new THREE.Vector2(C.farFade[0], C.farFade[1]) }
      }, World.U),
      vertexShader:
        'attribute vec3 aBase;\nattribute vec4 aOff;\nattribute vec4 aMisc;\n' +
        'uniform float uPeriod;\nuniform vec3 uDrift;\nuniform vec2 uNear;\nuniform vec2 uFar;\nuniform float uFogD;\n' +
        'varying vec2 vQ;\nvarying vec2 vUv;\nvarying vec2 vD;\nvarying float vShade;\nvarying float vH;\nvarying float vA;\nvarying vec3 vSunV;\n' +
        'varying float vFwd;\nvarying float vFog;\nvarying vec3 vFogCol;\n' + World.GLSL_SKY +
        'void main(){\n' +
        // 무리 위치를 카메라 둘레 반복 칸 안으로 감는다
        '  vec3 c = aBase + uDrift;\n' +
        '  c.xz = cameraPosition.xz + mod(c.xz - cameraPosition.xz + 0.5 * uPeriod, uPeriod) - 0.5 * uPeriod;\n' +
        '  vec3 wp = c + aOff.xyz;\n' +
        '  float r = aOff.w, dist = length(wp - cameraPosition);\n' +
        // 카메라가 퍼프 안에 들어오면 옅어진다 (대신 화면 전체가 구름색으로 덮인다). 반복 경계 근처도 옅게
        '  vA = smoothstep(r * uNear.x, r * uNear.y, dist) * (1.0 - smoothstep(uPeriod * uFar.x, uPeriod * uFar.y, length(wp.xz - cameraPosition.xz)));\n' +
        '  vec4 mv = viewMatrix * vec4(wp, 1.0);\n' +
        '  mv.xy += position.xy * r;\n' +
        '  gl_Position = vA < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;\n' +
        '  vQ = position.xy;\n' +
        '  float ca = cos(aMisc.y), sa = sin(aMisc.y);\n' +
        '  vec2 q = vec2(ca * vQ.x - sa * vQ.y, sa * vQ.x + ca * vQ.y);\n' +
        '  vUv = (q * 0.5 + 0.5 + vec2(mod(aMisc.z, 2.0), floor(aMisc.z / 2.0))) * 0.5;\n' +
        '  vShade = aMisc.x;\n' +
        // 이 꼭짓점의 실제 높이 → 무리 안 높이 비율 (0 = 밑면, 1 = 꼭대기). 사각형은 화면을 보므로 화면 위쪽 방향으로 더한다
        '  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);\n' +
        '  vH = (wp.y + camUp.y * position.y * r - c.y) / aMisc.w;\n' +
        // 결 무늬 좌표: 퍼프 크기에 비례 (어느 퍼프든 결이 비슷한 굵기로 보이게)
        '  vD = q * r / 900.0 + aMisc.yz * 0.37;\n' +
        '  vSunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);\n' +
        // 역광 밝기·안개는 퍼프 하나 안에서 거의 같으므로 꼭짓점에서 한 번만 계산한다 (픽셀마다 하늘색을 구하면 무겁다)
        '  vec3 V = (wp - cameraPosition) / max(dist, 1.0);\n' +
        '  vFwd = pow(max(dot(V, uSunDir), 0.0), 8.0) * smoothstep(-0.05, 0.1, uSunDir.y) * 0.9;\n' +
        // 안개: 바다와 같은 식. 멀수록 그 뒤 하늘색으로 녹아든다
        '  float fd = uFogD * mix(1.0, 0.42, smoothstep(300.0, 8000.0, cameraPosition.y));\n' +
        '  vFog = 1.0 - exp(-pow(dist * fd, 2.0));\n' +
        '  vFogCol = skyBase(V);\n' +
        '}\n',
      fragmentShader:
        'uniform sampler2D uTex;\nuniform sampler2D uDetail;\nuniform float uDetailOn;\nuniform vec3 uLit;\nuniform vec3 uShade;\nuniform float uOpacity;\n' +
        'varying vec2 vQ;\nvarying vec2 vUv;\nvarying vec2 vD;\nvarying float vShade;\nvarying float vH;\nvarying float vA;\nvarying vec3 vSunV;\n' +
        'varying float vFwd;\nvarying float vFog;\nvarying vec3 vFogCol;\n' +
        'void main(){\n' +
        '  float r2 = dot(vQ, vQ);\n' +
        '  if (r2 > 1.0) discard;\n' +
        '  float den = texture2D(uTex, vUv).a;\n' +
        '  if (uDetailOn > 0.5) den = clamp(den * (0.62 + 0.75 * texture2D(uDetail, vD).r), 0.0, 1.0);\n' +
        '  float a = den * vA * uOpacity;\n' +
        '  if (a < 0.004) discard;\n' +
        // 퍼프를 공으로 보고 해 쪽 면을 밝힌다 (살짝 감싸는 빛이라 그늘이 까맣지 않다)
        '  vec3 n = vec3(vQ, sqrt(1.0 - r2));\n' +
        '  float lam = clamp((dot(n, vSunV) + 0.5) / 1.5, 0.0, 1.0);\n' +
        '  float top = smoothstep(-0.05, 0.8, vH);\n' +
        '  vec3 col = mix(uShade, uLit, lam * (0.18 + 0.82 * top) * (0.6 + 0.4 * vShade));\n' +
        // 해를 마주 보면 햇빛이 구름을 뚫고 나와 밝아진다. 얇은 곳이 더 밝다 (가장자리만 밝히면 퍼프마다 고리가 생긴다)
        '  col += uLit * vFwd * (0.45 + 0.55 * (1.0 - den));\n' +
        '  col = mix(col, vFogCol, vFog);\n' +
        '  gl_FragColor = vec4(col, a);' + World.GLSL_OUT +
        '}\n',
      transparent: true, depthWrite: false
    });
    const mesh = new THREE.Mesh(geo, Clouds.mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;            // 반투명 중에서 먼저 (비행운·폭발이 구름 앞에 오게)
    Clouds.mesh = mesh;
    World.scene.add(mesh);
    Clouds.setLow(false);
  },

  setLow: function (low) {
    const C = CONFIG.clouds;
    Clouds.active = Math.min(Clouds.list.length, low ? C.lowCount : C.count);
    if (Clouds.mat) Clouds.mat.uniforms.uDetailOn.value = low ? 0 : 1;   // 저사양: 결 무늬 텍스처를 읽지 않는다
    Clouds.lastSort.set(1e9, 0, 0);     // 다음 프레임에 다시 늘어놓는다
  },

  // 무리 위치를 카메라 둘레로 감은 값 (셰이더와 같은 식)
  wrap: function (cl, cam, out) {
    const P = CONFIG.clouds.period, d = Clouds.mat.uniforms.uDrift.value;
    const m = function (v) { return v - Math.floor(v / P) * P; };
    out.x = cam.x + m(cl.x + d.x - cam.x + P / 2) - P / 2;
    out.y = cl.y + d.y;
    out.z = cam.z + m(cl.z + d.z - cam.z + P / 2) - P / 2;
    return out;
  },

  // 먼 퍼프부터 그리도록 늘어놓아 GPU에 올린다
  sort: function (cam) {
    const c = Clouds._c, D = Clouds.dist;
    let n = 0;                                  // 퍼프는 무리 순서대로 번호가 붙어 있어 앞쪽 active개 무리의 퍼프가 0..n-1이다
    for (let i = 0; i < Clouds.active; i++) {
      const cl = Clouds.list[i];
      Clouds.wrap(cl, cam, c);
      for (let j = 0; j < cl.puffs.length; j++, n++) {
        const p = cl.puffs[j], dx = c.x + p.x - cam.x, dy = c.y + p.y - cam.y, dz = c.z + p.z - cam.z;
        D[n] = dx * dx + dy * dy + dz * dz;
        Clouds.order[n] = n;
      }
    }
    const o = Clouds.order.subarray(0, n);
    o.sort(function (a, b) { return D[b] - D[a]; });
    const A = Clouds.geo.attributes, B = A.aBase.array, F = A.aOff.array, M = A.aMisc.array;
    for (let k = 0; k < n; k++) {
      const cl = Clouds.list[Clouds.pCl[o[k]]], p = cl.puffs[Clouds.pIx[o[k]]];
      B[k * 3] = cl.x; B[k * 3 + 1] = cl.y; B[k * 3 + 2] = cl.z;
      F[k * 4] = p.x; F[k * 4 + 1] = p.y; F[k * 4 + 2] = p.z; F[k * 4 + 3] = p.r;
      M[k * 4] = p.shade; M[k * 4 + 1] = p.rot; M[k * 4 + 2] = p.tile; M[k * 4 + 3] = cl.H;
    }
    A.aBase.needsUpdate = A.aOff.needsUpdate = A.aMisc.needsUpdate = true;
    Clouds.geo.instanceCount = n;
    Clouds.lastSort.copy(cam);
    Clouds.sortAge = 0;
  },

  // 카메라가 구름 속에 얼마나 들어갔는지: 가까운 무리의 퍼프 안쪽 깊이로 잰다
  measureInside: function (cam) {
    const c = Clouds._c, near = CONFIG.clouds.nearFade;
    let ins = 0;
    for (let i = 0; i < Clouds.active; i++) {
      const cl = Clouds.list[i];
      Clouds.wrap(cl, cam, c);
      const cx = c.x - cam.x, cy = c.y - cam.y, cz = c.z - cam.z;
      if (cx * cx + cy * cy + cz * cz > (cl.R + 600) * (cl.R + 600)) continue;
      for (let j = 0; j < cl.puffs.length; j++) {
        const p = cl.puffs[j], d = Math.hypot(cx + p.x, cy + p.y, cz + p.z);
        if (d < p.r * near[1]) ins = Math.max(ins, Core.smooth(p.r * near[1], p.r * near[0], d));
      }
    }
    return ins;
  },

  // 프레임마다 (카메라가 자리 잡은 뒤): 바람에 흐르기, 시간대 색, 거리순 정리, 구름 속 덮개
  update: function (t) {
    const C = CONFIG.clouds, U = Clouds.mat.uniforms, cam = World.camera.position;
    const env = CONFIG.env.presets[World.envKey], cc = env.cloud;
    U.uDrift.value.set(C.wind[0] * t, 0, C.wind[1] * t);
    U.uLit.value.set(cc[0], cc[1], cc[2]);
    U.uShade.value.set(cc[3], cc[4], cc[5]);
    Clouds.sortAge++;
    if (Clouds.lastSort.distanceToSquared(cam) > C.resort * C.resort || Clouds.sortAge > 30) Clouds.sort(cam);
    Clouds.inside = Clouds.measureInside(cam);
    // 구름 속 덮개: 밝은 면과 그늘의 중간색을 화면 밝기에 맞춰 sRGB로 바꿔 칠한다
    // (너무 밝으면 연두색 HUD가 안 보여서 실제보다 조금 어둡게 한다)
    const k = Clouds.inside, f = env.exposure * 0.6, col = [];
    for (let i = 0; i < 3; i++) col.push(Math.round(255 * Math.pow(Core.clamp((cc[i] * 0.45 + cc[i + 3] * 0.55) * f, 0, 1), 1 / 2.2)));
    const key = k < 0.01 ? '0' : col.join(',') + ',' + (k * C.insideMax).toFixed(2);
    if (key !== Clouds.fxKey) {
      Clouds.fxKey = key;
      const el = Core.$('cfx');
      el.style.opacity = k < 0.01 ? 0 : (k * C.insideMax).toFixed(3);
      el.style.background = 'rgb(' + col.join(',') + ')';
    }
  }
};
