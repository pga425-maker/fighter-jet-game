/* ==========================================================================
 * 세계: 렌더러, 장면(scene), 카메라, 하늘, 바다, 조명, 안개, 시간대
 * 하늘색 함수(skyBase)를 하늘과 바다가 같이 써서 수평선이 끊김 없이 이어진다
 * (바다는 멀수록 그 방향 수평선 색으로 녹아들고, 하늘 아래쪽도 같은 색이다)
 * ========================================================================== */
const World = {
  renderer: null,
  scene: null,
  camera: null,
  pixelRatio: 1,
  envKey: '',
  sky: null,
  sea: null,
  sun: null,          // 햇빛 (DirectionalLight)
  hemi: null,         // 하늘빛 (HemisphereLight)
  envRT: null,        // 하늘을 담은 반사 지도 (금속·유리가 하늘을 비춘다)

  // 하늘·바다 셰이더가 같이 쓰는 값 (객체를 공유하므로 한 번 바꾸면 둘 다 바뀐다)
  U: {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uHor0: { value: new THREE.Vector3() }, uHor1: { value: new THREE.Vector3() },
    uMid0: { value: new THREE.Vector3() }, uMid1: { value: new THREE.Vector3() },
    uZen: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
    uDisc: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Vector3() },
    uWater: { value: new THREE.Vector3() },
    uStars: { value: 0 }, uFogD: { value: 0 }, uSeaR: { value: CONFIG.sea.radius }
  },

  // 방향 d로 본 하늘색 (해 쪽 수평선은 따뜻하게, 위로 갈수록 천정색)
  GLSL_SKY:
    'uniform vec3 uSunDir;\nuniform vec3 uHor0;\nuniform vec3 uHor1;\nuniform vec3 uMid0;\nuniform vec3 uMid1;\nuniform vec3 uZen;\nuniform vec3 uGlow;\n' +
    'vec3 skyBase(vec3 d){\n' +
    '  float y = max(d.y, 0.0);\n' +
    '  vec2 az = normalize(d.xz + vec2(0.00001, 0.0));\n' +
    '  vec2 saz = normalize(uSunDir.xz + vec2(0.00001, 0.0));\n' +
    '  float sa = clamp(dot(az, saz) * 0.5 + 0.5, 0.0, 1.0);\n' +
    '  vec3 hor = mix(uHor0, uHor1, pow(sa, 3.5));\n' +
    '  vec3 mid = mix(uMid0, uMid1, pow(sa, 4.0));\n' +
    '  vec3 c = mix(hor, mid, 1.0 - exp(-y * 8.0));\n' +
    '  c = mix(c, uZen, 1.0 - exp(-y * 2.4));\n' +
    '  float mu = max(dot(normalize(vec3(d.x, y, d.z)), uSunDir), 0.0);\n' +
    '  c += uGlow * (0.30 * pow(mu, 6.0) + 1.1 * pow(mu, 60.0));\n' +
    '  return c;\n' +
    '}\n',
  // 직접 만든 셰이더의 마지막에 붙인다: 렌더러의 ACES 톤매핑과 sRGB 출력
  GLSL_OUT: '\n  #include <tonemapping_fragment>\n  #include <encodings_fragment>\n',

  init: function () {
    const R = CONFIG.render;
    const renderer = new THREE.WebGLRenderer({ canvas: Core.$('game'), antialias: true, powerPreference: 'high-performance' });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    World.pixelRatio = Math.min(window.devicePixelRatio || 1, R.maxPixelRatio);
    renderer.setPixelRatio(World.pixelRatio);
    World.low = false;
    World.renderer = renderer;

    World.scene = new THREE.Scene();
    World.camera = new THREE.PerspectiveCamera(R.fov, 1, R.near, R.far);
    // 처음 카메라: 바다 위 180m에서 해 쪽 수평선을 비스듬히 본다 (조작·카메라가 생기면 비행기를 따라간다)
    World.camera.position.set(0, 180, 0);

    World.sun = new THREE.DirectionalLight(0xffffff, 1);
    World.scene.add(World.sun, World.sun.target);
    World.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
    World.scene.add(World.hemi);
    World.scene.fog = new THREE.FogExp2(0xffffff, 0.0001);

    World.makeSky();
    World.makeSea();
    World.setEnv(CONFIG.env.start);
    World.makeEnvMap();
    World.lookAtSun(25, -4);

    World.resize();
    window.addEventListener('resize', World.resize);
  },

  // 저사양 모드 켜고 끄기: 그리는 해상도, 바다 격자 촘촘함, 잔물결 수
  setLow: function (low) {
    const R = CONFIG.render, L = R.low, S = CONFIG.sea, changed = World.low !== !!low;
    World.low = !!low;
    World.pixelRatio = Math.min(window.devicePixelRatio || 1, low ? L.maxPixelRatio : R.maxPixelRatio);
    World.renderer.setPixelRatio(World.pixelRatio);
    World.resize();
    if (!changed) return;
    const old = World.sea.geometry;
    World.sea.geometry = World.seaGeometry(low ? L.seaRings : S.rings, low ? L.seaSegments : S.segments);
    old.dispose();
    World.sea.material.uniforms.uRipN.value = low ? Math.min(L.ripples, S.ripple.length) : S.ripple.length;
  },

  resize: function () {
    const w = window.innerWidth, h = window.innerHeight;
    World.renderer.setSize(w, h, false);
    World.camera.aspect = w / h;
    World.camera.updateProjectionMatrix();
  },

  // 카메라를 해 방향에서 dAz°만큼 돌린 쪽, 수평에서 pitch°만큼 기울여 보게 한다
  lookAtSun: function (dAz, pitch) {
    const p = CONFIG.env.presets[World.envKey];
    const dir = World.dirFromAngles(p.sun[0] + dAz, pitch);
    const c = World.camera;
    c.lookAt(c.position.x + dir.x, c.position.y + dir.y, c.position.z + dir.z);
  },

  // [방위각°, 고도°] → 방향 벡터 (방위각 0 = -Z 쪽(북), 90 = +X 쪽(동))
  dirFromAngles: function (azDeg, elDeg) {
    const az = azDeg * Core.DEG, el = elDeg * Core.DEG;
    return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
  },

  /* ---------- 시간대 바꾸기 ---------- */
  setEnv: function (key) {
    const p = CONFIG.env.presets[key];
    if (!p) return;
    World.envKey = key;
    const U = World.U, v3 = function (u, a) { u.value.set(a[0], a[1], a[2]); };
    U.uSunDir.value.copy(World.dirFromAngles(p.sun[0], p.sun[1]));
    v3(U.uHor0, p.hor0); v3(U.uHor1, p.hor1); v3(U.uMid0, p.mid0); v3(U.uMid1, p.mid1);
    v3(U.uZen, p.zen); v3(U.uGlow, p.glow); v3(U.uDisc, p.disc); v3(U.uSunCol, p.sunCol); v3(U.uWater, p.water);
    U.uStars.value = p.stars;
    U.uFogD.value = p.fog[3];

    World.sun.color.setRGB(p.light[0], p.light[1], p.light[2]);
    World.sun.intensity = p.light[3];
    World.hemi.color.setRGB(p.hemi[0], p.hemi[1], p.hemi[2]);
    World.hemi.groundColor.setRGB(p.hemi[3], p.hemi[4], p.hemi[5]);
    World.hemi.intensity = p.hemi[6];
    World.scene.fog.color.setRGB(p.fog[0], p.fog[1], p.fog[2]);
    World.scene.fog.density = p.fog[3];
    World.renderer.toneMappingExposure = p.exposure;
    if (World.sky) World.makeEnvMap();
  },

  // 지금 하늘을 한 번 찍어 반사 지도로 만든다 (시간대를 바꿀 때마다 다시)
  makeEnvMap: function () {
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(World.sky.geometry, World.sky.material));
    const pm = new THREE.PMREMGenerator(World.renderer);
    const rt = pm.fromScene(envScene, 0, 0.1, 2000);
    pm.dispose();
    if (World.envRT) World.envRT.dispose();
    World.envRT = rt;
    World.scene.environment = rt.texture;
  },

  /* ---------- 하늘: 카메라를 감싸는 공. 항상 맨 뒤(먼 평면)에 놓는다 ----------
   * 바다·기체를 먼저 그리고 하늘을 나중에 그린다. 그러면 바다에 가려진 하늘 픽셀은 깊이 검사에서 바로 빠져 계산하지 않는다 */
  makeSky: function () {
    const mat = new THREE.ShaderMaterial({
      uniforms: World.U,
      vertexShader:
        'varying vec3 vDir;\n' +
        'void main(){\n' +
        '  vDir = position;\n' +
        '  vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);\n' +
        '  gl_Position = p.xyww;\n' +
        '}\n',
      fragmentShader:
        'uniform vec3 uDisc;\nuniform float uStars;\nuniform float uTime;\nvarying vec3 vDir;\n' + World.GLSL_SKY +
        'void main(){\n' +
        '  vec3 d = normalize(vDir);\n' +
        '  vec3 col = skyBase(d);\n' +
        '  float mu = max(dot(d, uSunDir), 0.0);\n' +
        // 해(밤에는 달) 원반: 수평선 아래로 내려가면 안 보이게
        '  col += uDisc * (smoothstep(0.99985, 0.99994, mu) * 46.0 + pow(mu, 1500.0) * 5.0) * smoothstep(-0.01, 0.01, d.y);\n' +
        // 별: 하늘을 잘게 나눈 칸마다 하나씩, 드물게 반짝인다 (밤에만)
        '  if (uStars > 0.0 && d.y > 0.02) {\n' +
        '    vec3 sc = floor(d * 420.0);\n' +
        '    float h = fract(sin(dot(sc, vec3(12.9898, 78.233, 37.719))) * 43758.5453);\n' +
        '    float tw = 0.6 + 0.4 * sin(uTime * 3.0 + h * 60.0);\n' +
        '    col += vec3(0.8, 0.85, 1.0) * uStars * step(0.9965, h) * tw * smoothstep(0.02, 0.25, d.y) * 1.6;\n' +
        '  }\n' +
        '  gl_FragColor = vec4(col, 1.0);' + World.GLSL_OUT +
        '}\n',
      side: THREE.BackSide, depthTest: true, depthWrite: false
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 9;      // 불투명한 것들 중 맨 마지막 (반투명 효과는 그 뒤에 따로 그려진다)
    World.sky = mesh;
    World.scene.add(mesh);
  },

  /* ---------- 바다 ---------- */
  // 파도 목록 → 셰이더용 [방향x, 방향z, 파수 k, 높이] 와 각속도 ω (깊은 바다: ω = √(g·k))
  waveUniform: function (list) {
    const g = CONFIG.sea.gravity, w = [], om = [];
    for (let i = 0; i < list.length; i++) {
      const q = list[i], k = 2 * Math.PI / q.length, a = q.dir * Core.DEG;
      w.push(new THREE.Vector4(Math.cos(a), Math.sin(a), k, q.amp));
      om.push(Math.sqrt(g * k));
    }
    return { w: w, om: om };
  },

  // 카메라 중심 원형 격자: 반지름이 지수적으로 커져서 가까이는 촘촘하고 멀리는 성기다
  seaGeometry: function (nr, ns) {
    const S = CONFIG.sea, ea = Math.exp(S.spread) - 1;
    const pos = new Float32Array(((nr + 1) * ns + 1) * 3);
    let o = 3;                                                           // 0번 점은 가운데 (0,0,0)
    for (let r = 1; r <= nr + 1; r++) {
      const rad = S.radius * (Math.exp(S.spread * r / (nr + 1)) - 1) / ea;
      for (let s = 0; s < ns; s++) {
        const a = s / ns * Math.PI * 2;
        pos[o++] = Math.cos(a) * rad; pos[o++] = 0; pos[o++] = Math.sin(a) * rad;
      }
    }
    const idx = [];
    for (let s = 0; s < ns; s++) idx.push(0, 1 + (s + 1) % ns, 1 + s);  // 가운데 부채꼴
    for (let r = 0; r < nr; r++) {
      const a0 = 1 + r * ns, b0 = a0 + ns;
      for (let s = 0; s < ns; s++) {
        const s1 = (s + 1) % ns;
        idx.push(a0 + s, a0 + s1, b0 + s, a0 + s1, b0 + s1, b0 + s);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    return geo;
  },

  makeSea: function () {
    const S = CONFIG.sea, sw = World.waveUniform(S.swell), rp = World.waveUniform(S.ripple);
    const uniforms = Object.assign({
      uSwell: { value: sw.w }, uSwellW: { value: sw.om },
      uRip: { value: rp.w }, uRipW: { value: rp.om },
      uSwellFade: { value: new THREE.Vector2(S.swellFade[0], S.swellFade[1]) },
      uRipFade: { value: S.rippleFade },
      uRipN: { value: S.ripple.length },   // 계산할 잔물결 수 (저사양에서 짧은 물결을 뺀다)
      uSpec: { value: new THREE.Vector2(S.sunSpec[0], S.sunSpec[1]) }
    }, World.U);
    const defs = '#define NSW ' + S.swell.length + '\n#define NRP ' + S.ripple.length + '\n';
    const mat = new THREE.ShaderMaterial({
      uniforms: uniforms,
      vertexShader: defs +
        'uniform vec4 uSwell[NSW];\nuniform float uSwellW[NSW];\nuniform vec2 uSwellFade;\nuniform float uTime;\n' +
        'varying vec3 vWorld;\n' +
        'void main(){\n' +
        '  vec4 wp = modelMatrix * vec4(position, 1.0);\n' +
        '  float fade = 1.0 - smoothstep(uSwellFade.x, uSwellFade.y, length(wp.xz - cameraPosition.xz));\n' +
        '  float h = 0.0;\n' +
        '  for (int i = 0; i < NSW; i++) { vec4 w = uSwell[i]; h += w.w * sin(dot(w.xy, wp.xz) * w.z - uSwellW[i] * uTime); }\n' +
        '  wp.y += h * fade;\n' +
        '  vWorld = wp.xyz;\n' +
        '  gl_Position = projectionMatrix * viewMatrix * wp;\n' +
        '}\n',
      fragmentShader: defs +
        'uniform vec4 uSwell[NSW];\nuniform float uSwellW[NSW];\nuniform vec4 uRip[NRP];\nuniform float uRipW[NRP];\n' +
        'uniform vec2 uSwellFade;\nuniform float uRipFade;\nuniform int uRipN;\nuniform vec2 uSpec;\nuniform float uTime;\nuniform float uFogD;\nuniform float uSeaR;\n' +
        'uniform vec3 uSunCol;\nuniform vec3 uWater;\n' + World.GLSL_SKY +
        'varying vec3 vWorld;\n' +
        'void main(){\n' +
        '  vec3 toCam = cameraPosition - vWorld;\n' +
        '  float dist = length(toCam);\n' +
        '  vec3 V = toCam / dist;\n' +
        '  vec2 p = vWorld.xz;\n' +
        // 수면 기울기: 파도마다 높이를 미분해 더한다. 파장에 비해 먼 곳의 파도는 빼서 깜빡거림을 막는다
        // (완전히 사라지는 거리부터는 계산 자체를 건너뛴다. 화면의 대부분인 먼 바다가 훨씬 가벼워진다)
        '  vec2 g = vec2(0.0);\n' +
        '  for (int i = 0; i < NSW; i++) { vec4 w = uSwell[i]; float L = 6.2832 / w.z;\n' +
        '    if (dist >= L * uRipFade) continue;\n' +
        '    float f = 1.0 - smoothstep(L * uRipFade * 0.4, L * uRipFade, dist);\n' +
        '    g += w.xy * (w.w * w.z * cos(dot(w.xy, p) * w.z - uSwellW[i] * uTime) * f); }\n' +
        '  for (int i = 0; i < NRP; i++) { if (i >= uRipN) break; vec4 w = uRip[i]; float L = 6.2832 / w.z;\n' +
        '    if (dist >= L * uRipFade) continue;\n' +
        '    float f = 1.0 - smoothstep(L * uRipFade * 0.4, L * uRipFade, dist);\n' +
        '    g += w.xy * (w.w * w.z * cos(dot(w.xy, p) * w.z - uRipW[i] * uTime) * f); }\n' +
        '  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));\n' +
        // 프레넬: 비스듬히 볼수록 하늘이 많이 비친다
        '  float NV = max(dot(N, V), 0.0);\n' +
        '  float F = 0.02 + 0.98 * pow(1.0 - NV, 5.0);\n' +
        // 멀리서는 잔물결이 안 보여도 실제 수면은 거칠어서 하늘이 덜 비친다 (높이 날 때 바다가 하얗게 뜨지 않게)
        '  F *= mix(1.0, 0.42, smoothstep(400.0, 14000.0, dist));\n' +
        '  vec3 R = reflect(-V, N); R.y = abs(R.y);\n' +
        '  vec3 refl = skyBase(R);\n' +
        '  float sunUp = smoothstep(-0.05, 0.4, uSunDir.y);\n' +
        '  vec3 body = uWater * (0.55 + 0.45 * sunUp + 0.6 * max(dot(N, uSunDir), 0.0));\n' +
        '  vec3 col = mix(body, refl, F);\n' +
        // 햇빛 반사: 멀수록 넓게 퍼져 수평선까지 이어지는 햇빛 길이 된다
        '  float shin = mix(uSpec.x, uSpec.y, smoothstep(150.0, 25000.0, dist));\n' +
        '  float sp = pow(max(dot(R, uSunDir), 0.0), shin) * shin * 0.0035;\n' +
        '  col += uSunCol * sp * smoothstep(-0.02, 0.05, uSunDir.y);\n' +
        // 안개: 멀수록 그 방향 수평선 색으로 녹아든다 (하늘 아래쪽과 같은 색이라 경계가 안 보인다)
        '  vec3 hd = normalize(vec3(-V.x, 0.0, -V.z) + vec3(0.00001, 0.0, 0.0));\n' +
        // 높이 날수록 공기가 맑아져 안개가 옅다. 다만 바다 끝 가장자리는 항상 안개로 덮어 경계를 숨긴다
        '  float fd = uFogD * mix(1.0, 0.42, smoothstep(300.0, 8000.0, cameraPosition.y));\n' +
        '  float fog = 1.0 - exp(-pow(dist * fd, 2.0));\n' +
        '  fog = max(fog, smoothstep(uSeaR * 0.55, uSeaR * 0.97, length(vWorld.xz - cameraPosition.xz)));\n' +
        '  if (fog > 0.002) col = mix(col, skyBase(hd), fog);\n' +
        '  gl_FragColor = vec4(col, 1.0);' + World.GLSL_OUT +
        '}\n'
    });
    const mesh = new THREE.Mesh(World.seaGeometry(S.rings, S.segments), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -900;
    World.sea = mesh;
    World.scene.add(mesh);
  },

  // 매 프레임: 시간 넘기기, 바다를 카메라 아래로 옮기기, 햇빛을 카메라 근처에 두기
  update: function (t) {
    World.U.uTime.value = t;
    const c = World.camera.position;
    World.sea.position.set(c.x, 0, c.z);
    World.sun.target.position.copy(c);
    World.sun.position.copy(c).addScaledVector(World.U.uSunDir.value, 1000);
  },

  render: function () {
    World.renderer.render(World.scene, World.camera);
  }
};
