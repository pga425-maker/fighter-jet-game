/* ==========================================================================
 * 전투기 모델: 5세대 스텔스 멀티롤기 느낌의 오리지널 디자인 (길이 약 19m, 날개폭 약 14m)
 * 몸체 좌표: 기수 -Z, 오른쪽 +X, 위 +Y (단위 m)
 * - 외부 파일론 8발 (양쪽 주익 아래 4개씩) + 내부 무장창 6발 (가운데 4발, 앞쪽 좌우 1발씩)
 * - 무장창 발사 순서: 문 열림 → 미사일이 아래로 밀려남 → 분리 → 문 닫힘
 * - 칠 영역(aPaint): 0 몸체, 1 꼬리날개 포인트, 2 어두운 부분, 3 금속(노즐), 4 미사일 몸통, 5 미사일 머리·띠
 *   스킨은 영역별 색을 바꿔서 입힌다 (Phase 5). 모델을 GLTF로 바꿀 때도 이 영역 번호를 맞추면 된다
 * ========================================================================== */
const Jet = {
  // 기본 스킨(스텔스 택티컬 그레이)의 영역별 색 (sRGB 16진수)
  PALETTE: ['#5d6369', '#50565c', '#1d2024', '#7d7873', '#d8d6d0', '#3b3e42'],
  // 미사일 종류: len 길이, r 반지름, mid 가운데 날개 유무
  // (성능 수치는 CONFIG.missiles. 여기는 모양만)
  MISSILES: {
    sr: { len: 2.9, r: 0.064, mid: false },     // 단거리 (적외선 느낌)
    mr: { len: 3.65, r: 0.089, mid: true },     // 중거리 (레이더 느낌)
    as: { len: 3.85, r: 0.17, mid: true },      // 대함 (바다 위를 낮게 나는 아음속)
    hs: { len: 4.2, r: 0.21, w: 0.31, stealth: true },   // 대형 대함: 각진 스텔스 몸통 (외부 파일론 전용)
    tlam: { len: 5.6, r: 0.26, mid: true }      // 토마호크 느낌 (아군 함정이 쏘는 지원 사격. 슬롯에는 달지 않는다)
  },
  EXT_LOADOUT: ['hs', 'as', 'mr', 'sr'],   // 외부 파일론 한쪽 날개 안→밖 기본 장착 (Phase 5 로드아웃에서 바꾼다)
  BAY: { openTime: 0.35, pushTime: 0.22, pushDist: 0.9, holdTime: 0.25 },
  // 엔진 화염: 색은 선형 RGB [안쪽 심, 가운데, 노즐 쪽 푸른 기운], 길이(m)는 보통 출력·애프터버너
  // (스킨마다 화염 색이 달라지도록 Phase 5에서 바꿔 끼운다)
  FLAME: { core: [1.0, 0.86, 0.55], mid: [1.0, 0.42, 0.10], base: [0.30, 0.45, 1.0], milLen: 1.3, abLen: 6.4, diamonds: 4 },
  NOZZLES: [[0.78, -0.02, 9.55], [-0.78, -0.02, 9.55]],
  WINGTIPS: [[6.9, -0.05, 4.6], [-6.9, -0.05, 4.6]],
  // 기관총 총구 (오른쪽, 왼쪽): 날개 뿌리 앞쪽, 흡입구와 날개가 만나는 곳 위
  GUNS: [[1.80, 0.06, -2.86], [-1.80, 0.06, -2.86]],

  /* ---------- 도형 쌓기 도구 ---------- */
  // 삼각형을 쌓아 하나의 지오메트리로 만든다. 면마다 법선이 따로라 각진 스텔스 느낌이 난다
  // 삼각형마다 '안쪽 점'을 받아서, 법선이 항상 바깥을 향하도록 감는 방향을 맞춘다
  Builder: class {
    constructor() { this.pos = []; this.nor = []; this.paint = []; }

    tri(a, b, c, region, inside) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len < 1e-9) return;                                             // 넓이 0인 삼각형(뾰족한 끝)은 건너뛴다
      const cx = (a[0] + b[0] + c[0]) / 3 - inside[0], cy = (a[1] + b[1] + c[1]) / 3 - inside[1], cz = (a[2] + b[2] + c[2]) / 3 - inside[2];
      let p = [a, b, c];
      if (nx * cx + ny * cy + nz * cz < 0) { p = [a, c, b]; nx = -nx; ny = -ny; nz = -nz; }
      for (let i = 0; i < 3; i++) {
        this.pos.push(p[i][0], p[i][1], p[i][2]);
        this.nor.push(nx / len, ny / len, nz / len);
        this.paint.push(region);
      }
    }
    quad(a, b, c, d, region, inside) { this.tri(a, b, c, region, inside); this.tri(a, c, d, region, inside); }

    // 단면(점 고리)들을 차례로 이어 붙인다. rings: [{ p: [[x,y,z]...], c: [x,y,z](단면 안쪽 점) }]
    loft(rings, region, capStart, capEnd) {
      for (let r = 0; r + 1 < rings.length; r++) {
        const A = rings[r], B = rings[r + 1], n = A.p.length;
        const ins = [(A.c[0] + B.c[0]) / 2, (A.c[1] + B.c[1]) / 2, (A.c[2] + B.c[2]) / 2];
        for (let j = 0; j < n; j++) {
          const j1 = (j + 1) % n;
          this.quad(A.p[j], A.p[j1], B.p[j1], B.p[j], region, ins);
        }
      }
      const cap = (R, reg, dir) => {
        const ins = [R.c[0] + dir[0], R.c[1] + dir[1], R.c[2] + dir[2]];
        for (let j = 0; j < R.p.length; j++) this.tri(R.c, R.p[j], R.p[(j + 1) % R.p.length], reg, ins);
      };
      if (capStart !== undefined && capStart !== null) { const R0 = rings[0], R1 = rings[1]; cap(R0, capStart, [R1.c[0] - R0.c[0], R1.c[1] - R0.c[1], R1.c[2] - R0.c[2]]); }
      if (capEnd !== undefined && capEnd !== null) { const R0 = rings[rings.length - 1], R1 = rings[rings.length - 2]; cap(R0, capEnd, [R1.c[0] - R0.c[0], R1.c[1] - R0.c[1], R1.c[2] - R0.c[2]]); }
    }

    // 상자 (각 면을 바깥 또는 안쪽(inward=true)으로 향하게)
    box(x0, x1, y0, y1, z0, z1, region, inward) {
      const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
      const ins = inward ? null : c;
      const v = (x, y, z) => [x, y, z];
      const faces = [
        [v(x0, y0, z0), v(x1, y0, z0), v(x1, y1, z0), v(x0, y1, z0), [0, 0, -1]],
        [v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1), [0, 0, 1]],
        [v(x0, y0, z0), v(x0, y1, z0), v(x0, y1, z1), v(x0, y0, z1), [-1, 0, 0]],
        [v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1), v(x1, y0, z1), [1, 0, 0]],
        [v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1), [0, -1, 0]],
        [v(x0, y1, z0), v(x1, y1, z0), v(x1, y1, z1), v(x0, y1, z1), [0, 1, 0]]
      ];
      for (let i = 0; i < faces.length; i++) {
        const f = faces[i];
        // 안쪽을 보게 할 때는 면 바깥쪽 점을 '안쪽 점'으로 넘겨 법선을 뒤집는다
        const o = inward ? [c[0] + f[4][0] * 100, c[1] + f[4][1] * 100, c[2] + f[4][2] * 100] : ins;
        this.quad(f[0], f[1], f[2], f[3], region, o);
      }
    }

    // 날개판: 뿌리 앞전(root)에서 끝 앞전(tip)까지. 시위는 +Z 방향, 단면은 마름모(앞전·위·뒷전·아래)
    panel(root, tip, chordR, chordT, tR, tT, region) {
      const sx = tip[0] - root[0], sy = tip[1] - root[1], sz = tip[2] - root[2];
      // 두께 방향 = 날개 길이 방향 × Z축 (가로 날개는 위아래, 세운 꼬리날개는 옆)
      let nx = sy, ny = -sx;
      const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      const ring = (p, ch, t) => {
        const m = 0.42 * ch;
        return { p: [[p[0], p[1], p[2]], [p[0] + nx * t / 2, p[1] + ny * t / 2, p[2] + m], [p[0], p[1], p[2] + ch], [p[0] - nx * t / 2, p[1] - ny * t / 2, p[2] + m]],
          c: [p[0], p[1], p[2] + m] };
      };
      this.loft([ring(root, chordR, tR), ring(tip, chordT, tT)], region, region, region);
      return { sx: sx, sy: sy, sz: sz };
    }

    // three.js 도형을 행렬로 옮겨서 더한다 (원통·원뿔·구 등, 부드러운 법선 유지)
    // flip=true면 안쪽을 보게 뒤집는다 (감는 방향과 법선을 둘 다 반대로)
    addGeo(geo, mat, region, flip) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      g.applyMatrix4(mat);
      const p = g.attributes.position.array, n = g.attributes.normal.array, sg = flip ? -1 : 1;
      for (let v = 0; v < p.length / 3; v += 3) {
        const order = flip ? [v, v + 2, v + 1] : [v, v + 1, v + 2];
        for (let k = 0; k < 3; k++) {
          const o = order[k] * 3;
          this.pos.push(p[o], p[o + 1], p[o + 2]);
          this.nor.push(n[o] * sg, n[o + 1] * sg, n[o + 2] * sg);
          this.paint.push(region);
        }
      }
    }

    build(palette) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
      geo.setAttribute('aPaint', new THREE.Float32BufferAttribute(this.paint, 1));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(this.pos.length), 3));
      Jet.paintGeometry(geo, palette);
      return geo;
    }
  },

  // 영역 번호(aPaint)에 맞춰 정점 색을 칠한다 (스킨을 바꿀 때도 이걸 다시 부른다)
  paintGeometry: function (geo, palette) {
    const cols = palette.map(function (h) { return new THREE.Color(h).convertSRGBToLinear(); });
    const pa = geo.attributes.aPaint.array, ca = geo.attributes.color.array;
    for (let i = 0; i < pa.length; i++) { const c = cols[pa[i]] || cols[0]; ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b; }
    geo.attributes.color.needsUpdate = true;
  },

  mat: function () {
    return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.2, envMapIntensity: 0.35 });
  },

  /* ---------- 동체 ---------- */
  // 동체 단면: 위·위어깨·옆모서리(chine)·아래어깨·바닥 다섯 점의 좌우 대칭 8각형
  // flat이면 아래어깨와 바닥 높이가 같아 배 밑이 평평해진다 (무장창이 들어가는 구간)
  section: function (z, w, yTop, yChine, yBot, flat) {
    const p1 = [w * 0.55, yTop - (yTop - yChine) * 0.25], p3 = [w * 0.6, flat ? yBot : yBot + (yChine - yBot) * 0.2];
    return {
      p: [[0, yTop, z], [p1[0], p1[1], z], [w, yChine, z], [p3[0], p3[1], z], [0, yBot, z], [-p3[0], p3[1], z], [-w, yChine, z], [-p1[0], p1[1], z]],
      c: [0, (yTop + yBot) / 2, z], z: z, w: w, yBot: yBot, flat: !!flat
    };
  },

  // 동체 모양: [z, 반폭, 위, 옆모서리, 바닥, 평평한 배 밑 여부]
  // z -4.2 ~ 4.0은 배 밑이 평평하고, 무장창 경계(z -4.2, -0.9, -0.6, 4.0)에 단면을 하나씩 둔다
  HULL: [
    [-9.6, 0.02, 0.06, 0.04, 0.02, 0],
    [-8.6, 0.34, 0.26, 0.04, -0.20, 0],
    [-7.0, 0.64, 0.50, 0.03, -0.42, 0],
    [-5.6, 0.86, 0.66, 0.01, -0.62, 0],
    [-4.2, 1.24, 0.74, 0.00, -0.80, 1],
    [-2.6, 1.62, 0.77, -0.03, -0.80, 1],
    [-0.9, 1.95, 0.78, -0.04, -0.80, 1],
    [-0.6, 1.98, 0.78, -0.05, -0.80, 1],
    [2.0, 2.20, 0.74, -0.05, -0.80, 1],
    [4.0, 2.08, 0.67, -0.03, -0.80, 1],
    [6.0, 1.80, 0.58, 0.02, -0.60, 0],
    [7.6, 1.55, 0.50, 0.04, -0.48, 0],
    [8.6, 1.48, 0.46, 0.05, -0.42, 0]
  ],

  // 무장창 자리: 배 밑 구멍 [x0, x1] × [z0, z1], 천장 높이 top, 문 경첩 x들
  BAYS: {
    main: { x0: -0.95, x1: 0.95, z0: -0.6, z1: 4.0, top: -0.40, hinges: [0.95, -0.95], maxDeg: 100 },   // 가운데 4발
    fwdR: { x0: 0.10, x1: 0.68, z0: -4.2, z1: -0.9, top: -0.45, hinges: [0.68], maxDeg: 105 },          // 앞쪽 오른쪽 1발
    fwdL: { x0: -0.68, x1: -0.10, z0: -4.2, z1: -0.9, top: -0.45, hinges: [-0.68], maxDeg: 105 }        // 앞쪽 왼쪽 1발
  },

  buildHull: function (b) {
    const rings = Jet.HULL.map(function (s) { return Jet.section(s[0], s[1], s[2], s[3], s[4], s[5]); });
    for (let r = 0; r + 1 < rings.length; r++) {
      const A = rings[r], B = rings[r + 1], n = A.p.length;
      const ins = [0, (A.c[1] + B.c[1]) / 2, (A.z + B.z) / 2];
      const flat = A.flat && B.flat;
      for (let j = 0; j < n; j++) {
        if (flat && (j === 3 || j === 4)) continue;                       // 평평한 배 밑은 아래에서 구멍을 뚫어 따로 만든다
        const j1 = (j + 1) % n;
        b.quad(A.p[j], A.p[j1], B.p[j1], B.p[j], 0, ins);
      }
      if (flat) Jet.buildBelly(b, A, B);
    }
    const T = rings[rings.length - 1], P = rings[rings.length - 2];        // 꼬리 끝면은 어두운 색 (노즐이 붙는 곳)
    for (let j = 0; j < T.p.length; j++) b.tri(T.c, T.p[j], T.p[(j + 1) % T.p.length], 2, [T.c[0], T.c[1], P.z]);
  },

  // 평평한 배 밑 한 칸(z A~B): 이 칸을 덮는 무장창 자리만 비우고 나머지를 판으로 채운다
  buildBelly: function (b, A, B) {
    const cuts = [];
    for (const k in Jet.BAYS) {
      const g = Jet.BAYS[k];
      if (g.z0 <= A.z + 1e-6 && g.z1 >= B.z - 1e-6) cuts.push([g.x0, g.x1]);
    }
    cuts.sort(function (p, q) { return p[0] - q[0]; });
    // 판 조각의 x 끝: null이면 그 단면의 배 밑 가장자리(±반폭×0.6)
    const xs = [[null, -1]];
    for (let i = 0; i < cuts.length; i++) xs.push([cuts[i][0], 0], [cuts[i][1], 0]);
    xs.push([null, 1]);
    const X = (e, R) => e[0] !== null ? e[0] : e[1] * R.w * 0.6;
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const e0 = xs[i], e1 = xs[i + 1];
      b.quad([X(e0, A), A.yBot, A.z], [X(e1, A), A.yBot, A.z], [X(e1, B), B.yBot, B.z], [X(e0, B), B.yBot, B.z], 0, [0, 0, (A.z + B.z) / 2]);
    }
  },

  // 무장창 안쪽 공간: 벽과 천장을 안쪽(어두운 색)만 그린다. 문이 열리면 이게 보인다
  buildBayCavity: function (b, g, yBot) {
    const x0 = g.x0, x1 = g.x1, z0 = g.z0, z1 = g.z1, yTop = g.top;
    const c = [(x0 + x1) / 2, (yTop + yBot) / 2, (z0 + z1) / 2];
    const outside = (n) => [c[0] + n[0] * 100, c[1] + n[1] * 100, c[2] + n[2] * 100];
    b.quad([x0, yTop, z0], [x0, yBot, z0], [x0, yBot, z1], [x0, yTop, z1], 2, outside([-1, 0, 0]));
    b.quad([x1, yTop, z0], [x1, yBot, z0], [x1, yBot, z1], [x1, yTop, z1], 2, outside([1, 0, 0]));
    b.quad([x0, yTop, z0], [x1, yTop, z0], [x1, yBot, z0], [x0, yBot, z0], 2, outside([0, 0, -1]));
    b.quad([x0, yTop, z1], [x1, yTop, z1], [x1, yBot, z1], [x0, yBot, z1], 2, outside([0, 0, 1]));
    b.quad([x0, yTop, z0], [x1, yTop, z0], [x1, yTop, z1], [x0, yTop, z1], 2, outside([0, 1, 0]));   // 천장 (아래를 봄)
  },

  buildBody: function (b) {
    Jet.buildHull(b);
    for (const k in Jet.BAYS) Jet.buildBayCavity(b, Jet.BAYS[k], -0.80);

    for (let sx = -1; sx <= 1; sx += 2) {
      // 주익: 다이아몬드형 (앞전은 뒤로, 뒷전은 앞으로 젖혀짐)
      b.panel([sx * 1.6, -0.12, -2.6], [sx * 6.9, -0.05, 3.5], 8.6, 1.4, 0.22, 0.06, 0);
      // 수평 꼬리날개
      b.panel([sx * 1.2, -0.02, 6.3], [sx * 4.4, 0.0, 8.4], 3.2, 1.1, 0.12, 0.04, 0);
      // 수직 꼬리날개: 바깥으로 27° 기울어진 쌍꼬리
      const cant = 27 * Core.DEG, span = 2.9;
      b.panel([sx * 1.15, 0.50, 4.4], [sx * (1.15 + Math.sin(cant) * span), 0.50 + Math.cos(cant) * span, 6.8], 3.9, 1.3, 0.12, 0.04, 1);

      // 공기 흡입구: 동체 옆의 사다리꼴 통. 앞면은 비스듬하고 안쪽은 어둡다
      const ring = (z, k, front) => {
        const zt = front ? z - 0.5 : z;
        const xi = sx * Core.lerp(1.0, 0.9, k), xo = sx * Core.lerp(1.95, 1.5, k);
        return { p: [[xi, 0.14, zt], [xo, 0.04, zt], [sx * Core.lerp(1.82, 1.4, k), -0.58, z], [xi, -0.52, z]], c: [sx * 1.4, -0.22, z] };
      };
      b.loft([ring(-4.4, 0, true), ring(-2.6, 0.3, false), ring(-0.8, 1, false)], 0, 2, null);

      // 기관총: 날개 뿌리 위 길쭉한 덮개 + 앞으로 살짝 나온 총열 + 어두운 총구
      const G = Jet.GUNS[sx > 0 ? 0 : 1];
      b.loft([
        { p: [[G[0] - 0.13, 0.0, -2.55], [G[0], 0.13, -2.55], [G[0] + 0.13, 0.0, -2.55]], c: [G[0], 0.04, -2.55] },
        { p: [[G[0] - 0.15, -0.02, -1.6], [G[0], 0.16, -1.6], [G[0] + 0.15, -0.02, -1.6]], c: [G[0], 0.04, -1.6] },
        { p: [[G[0] - 0.10, -0.02, -0.4], [G[0], 0.05, -0.4], [G[0] + 0.10, -0.02, -0.4]], c: [G[0], 0.0, -0.4] }
      ], 0, 2, null);
      const brl = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(G[0], G[1], G[2] + 0.2);
      b.addGeo(new THREE.CylinderGeometry(0.05, 0.06, 0.42, 8, 1, true), brl, 3);
      b.addGeo(new THREE.CircleGeometry(0.045, 8), new THREE.Matrix4().makeRotationY(Math.PI).setPosition(G[0], G[1], G[2] + 0.01), 2);
      // 총구 덮개 홈: 덮개 등줄기를 따라 붙인 어두운 줄 (등줄기 양쪽 비탈에 맞춰 두 장)
      const ridge = (z) => { const k = (z + 2.55) / 0.95; return [0.13 + 0.03 * k + 0.008, 1.0 + 0.2 * k]; };
      for (let e = -1; e <= 1; e += 2) {
        const za = -2.5, zb = -1.75, ra = ridge(za), rb = ridge(zb), w = 0.065;
        b.quad([G[0], ra[0], za], [G[0] + e * w, ra[0] - w * ra[1], za], [G[0] + e * w, rb[0] - w * rb[1], zb], [G[0], rb[0], zb], 2, [G[0], -1, -2.1]);
      }

      // 엔진 노즐: 꽃잎 모양으로 각진 원통 + 안쪽 어두운 면
      const noz = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(sx * 0.78, -0.02, 9.05);
      b.addGeo(new THREE.CylinderGeometry(0.50, 0.60, 1.0, 14, 1, true), noz, 3);
      b.addGeo(new THREE.CylinderGeometry(0.44, 0.52, 0.98, 14, 1, true), noz, 2, true);   // 안쪽 벽 (뒤집어서 안을 보게)
      b.addGeo(new THREE.CircleGeometry(0.46, 14), new THREE.Matrix4().setPosition(sx * 0.78, -0.02, 8.8), 2);
    }
  },

  // 무장창 문 하나: 경첩(pivot)에 붙어 돌아간다. 바깥면은 몸체색, 안쪽면은 어둡게
  makeDoor: function (palette, hingeX, width, y, z0, z1) {
    const sx = Math.sign(hingeX), b = new Jet.Builder(), t = 0.035;
    const xa = 0, xb = -sx * width;                                       // 경첩에서 안쪽으로 뻗는다
    b.quad([xa, 0, z0], [xb, 0, z0], [xb, 0, z1], [xa, 0, z1], 0, [0, 1, 0]);           // 바깥(아래)면
    b.quad([xa, t, z0], [xb, t, z0], [xb, t, z1], [xa, t, z1], 2, [0, -1, 0]);          // 안쪽(위)면
    const pivot = new THREE.Object3D();
    pivot.position.set(hingeX, y, 0);
    pivot.add(new THREE.Mesh(b.build(palette), Jet.sharedMat));
    pivot.userData.sx = sx;
    return pivot;
  },

  /* ---------- 미사일 ---------- */
  // 미사일 모양 (기수 -Z). 종류별로 한 번 만들어 두고 같이 쓴다
  missileGeo: function (kind, palette) {
    if (Jet.MISSILES[kind].stealth) return Jet.stealthMissileGeo(kind, palette);
    const M = Jet.MISSILES[kind], b = new Jet.Builder(), L = M.len, r = M.r;
    const rot = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
    const at = (z) => rot.clone().setPosition(0, 0, z);
    const noseL = r * 4.2;
    b.addGeo(new THREE.CylinderGeometry(r, r, L - noseL, 12, 1, true), at(noseL / 2), 4);                       // 몸통
    b.addGeo(new THREE.ConeGeometry(r, noseL, 12, 1, true), at(-L / 2 + noseL / 2), kind === 'sr' ? 5 : 4);   // 머리 (적외선은 어두운 탐색기)
    b.addGeo(new THREE.CylinderGeometry(r * 1.01, r * 1.01, 0.08, 12, 1, true), at(-L / 2 + noseL + 0.25), 5);  // 띠
    b.addGeo(new THREE.CircleGeometry(r, 12), new THREE.Matrix4().setPosition(0, 0, L / 2), 5);      // 꼬리 끝
    const fin = (zc, span, chord, reg) => {
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + k * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
        const p0 = [ca * r, sa * r, zc - chord / 2], p1 = [ca * (r + span), sa * (r + span), zc + chord * 0.15], p2 = [ca * (r + span), sa * (r + span), zc + chord / 2], p3 = [ca * r, sa * r, zc + chord / 2];
        b.quad(p0, p1, p2, p3, reg, [-sa, ca, zc]);
        b.quad(p0, p1, p2, p3, reg, [sa, -ca, zc]);
      }
    };
    fin(L / 2 - 0.22, r * 1.6, 0.42, 5);
    if (M.mid) fin(-L / 2 + noseL + 0.7, r * 1.3, 0.35, 5);
    else fin(-L / 2 + noseL + 0.1, r * 0.9, 0.16, 5);                     // 단거리 미사일은 앞쪽 작은 날개(카나드)
    const geo = b.build(palette);
    geo.userData.kind = kind;
    return geo;
  },

  // 각진 스텔스 미사일: 납작한 육각 단면, 끌처럼 뾰족한 머리, 등에 접힌 날개, 꼬리 날개 3장
  stealthMissileGeo: function (kind, palette) {
    const M = Jet.MISSILES[kind], b = new Jet.Builder(), L = M.len, h = M.r, w = M.w;
    const ring = (z, k, ky) => ({
      p: [[-w * 0.45 * k, h * ky, z], [w * 0.45 * k, h * ky, z], [w * k, 0, z], [w * 0.7 * k, -h * 0.9 * ky, z], [-w * 0.7 * k, -h * 0.9 * ky, z], [-w * k, 0, z]],
      c: [0, 0, z]
    });
    b.loft([ring(-L / 2, 0.06, 0.15), ring(-L / 2 + 0.55, 0.75, 0.55), ring(-L / 2 + 1.2, 1, 1), ring(L / 2 - 0.25, 1, 1), ring(L / 2, 0.85, 0.8)], 4, 5, 5);
    // 접힌 주날개 (등 위 얇은 판)
    b.box(-w * 0.35, w * 0.35, h + 0.005, h + 0.035, -0.3, 1.1, 5);
    // 꼬리: 위쪽 수직 날개 + 옆으로 아래로 기운 날개 2장
    b.quad([0, h, L / 2 - 0.7], [0, h + 0.34, L / 2 - 0.15], [0, h + 0.34, L / 2], [0, h, L / 2], 5, [1, 0, L / 2]);
    b.quad([0, h, L / 2 - 0.7], [0, h + 0.34, L / 2 - 0.15], [0, h + 0.34, L / 2], [0, h, L / 2], 5, [-1, 0, L / 2]);
    for (let sx = -1; sx <= 1; sx += 2) {
      const a = [sx * w, 0, L / 2 - 0.6], bb = [sx * (w + 0.3), -0.16, L / 2 - 0.1], c = [sx * (w + 0.3), -0.16, L / 2], d = [sx * w, 0, L / 2];
      b.quad(a, bb, c, d, 5, [0, 1, L / 2]); b.quad(a, bb, c, d, 5, [0, -1, L / 2]);
    }
    const geo = b.build(palette);
    geo.userData.kind = kind;
    return geo;
  },

  /* ---------- 전투기 한 대 만들기 ---------- */
  sharedMat: null,
  missileGeos: null,

  create: function (opts) {
    opts = opts || {};
    const palette = opts.palette || Jet.PALETTE;
    if (!Jet.sharedMat) Jet.sharedMat = Jet.mat();
    if (!Jet.missileGeos) { Jet.missileGeos = {}; for (const k in Jet.MISSILES) Jet.missileGeos[k] = Jet.missileGeo(k, palette); }

    const jet = { root: new THREE.Group(), slots: [], bays: {}, seq: [], palette: palette };

    // 동체·날개·흡입구·노즐·무장창 상자·파일론 → 한 덩어리
    const b = new Jet.Builder();
    Jet.buildBody(b);
    const pylons = Jet.pylonSpots();
    for (let i = 0; i < pylons.length; i++) {
      const p = pylons[i];
      b.box(p.x - 0.05, p.x + 0.05, p.yTop - 0.26, p.yTop + 0.04, p.z - 0.9, p.z + 0.9, 0);
    }
    jet.body = new THREE.Mesh(b.build(palette), Jet.sharedMat);
    jet.root.add(jet.body);

    // 캐노피: 금빛이 도는 어두운 유리
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x2e2612, roughness: 0.06, metalness: 0.95, envMapIntensity: 1.2 }));
    canopy.scale.set(0.56, 0.58, 2.25);
    canopy.position.set(0, 0.5, -5.5);
    jet.root.add(canopy);

    // 무장창 문
    // 무장창 문: 배 밑 구멍을 바깥쪽 경첩에 붙은 문이 덮는다 (가운데는 두 짝, 앞쪽은 한 짝씩)
    for (const k in Jet.BAYS) {
      const g = Jet.BAYS[k], width = (g.x1 - g.x0) / g.hinges.length, doors = [];
      for (let i = 0; i < g.hinges.length; i++) {
        const d = Jet.makeDoor(palette, g.hinges[i], width, -0.805, g.z0, g.z1);
        doors.push(d); jet.root.add(d);
      }
      jet.bays[k] = { doors: doors, open: 0, maxDeg: g.maxDeg };
    }

    // 무장 슬롯 0~7: 외부 파일론 (오른쪽 안→밖 0~3, 왼쪽 안→밖 4~7). 안→밖: 대형 대함, 대함, 중거리, 단거리
    for (let i = 0; i < pylons.length; i++) {
      const p = pylons[i], type = Jet.EXT_LOADOUT[p.rank];
      Jet.addSlot(jet, { kind: 'ext', bay: null, type: type, x: p.x, y: p.yTop - 0.26 - Jet.MISSILES[type].r - 0.03, z: p.z + 0.15 });
    }
    // 슬롯 8~11: 가운데 무장창 중거리 4발, 12~13: 앞쪽 좌우 무장창 단거리 1발씩
    const bx = [0.68, 0.24, -0.24, -0.68];
    for (let i = 0; i < 4; i++) Jet.addSlot(jet, { kind: 'bay', bay: 'main', type: 'mr', x: bx[i], y: -0.60, z: 1.7 });
    Jet.addSlot(jet, { kind: 'bay', bay: 'fwdR', type: 'sr', x: 0.39, y: -0.63, z: -2.55 });
    Jet.addSlot(jet, { kind: 'bay', bay: 'fwdL', type: 'sr', x: -0.39, y: -0.63, z: -2.55 });

    Jet.makeFlames(jet);
    Jet.updateDoors(jet);
    return jet;
  },

  /* ---------- 엔진 화염 ----------
   * 노즐마다 원뿔 두 겹(바깥 불꽃 + 안쪽 심)과 노즐 안쪽 달아오름. 빛을 더하는 방식(가산 혼합)이라 겹칠수록 밝다
   * 보통 출력에서는 짧고 희미한 열기, 애프터버너에서는 길고 밝은 불꽃 + 충격파 무늬(마름모) */
  makeFlames: function (jet) {
    const FL = Jet.FLAME;
    const U = {
      uAB: { value: 0 }, uThr: { value: 0 }, uTime: { value: 0 }, uDia: { value: FL.diamonds },
      uC0: { value: new THREE.Vector3().fromArray(FL.core) }, uC1: { value: new THREE.Vector3().fromArray(FL.mid) }, uC2: { value: new THREE.Vector3().fromArray(FL.base) }
    };
    const mk = function (inner) {
      return new THREE.ShaderMaterial({
        uniforms: Object.assign({ uInner: { value: inner ? 1 : 0 } }, U),
        vertexShader:
          'varying float vLen;\nvarying vec3 vN;\nvarying vec3 vV;\n' +
          'void main(){\n' +
          '  vLen = position.z;\n' +
          '  vec4 wp = modelMatrix * vec4(position, 1.0);\n' +
          '  vN = normalize(mat3(modelMatrix) * normal);\n' +
          '  vV = normalize(cameraPosition - wp.xyz);\n' +
          '  gl_Position = projectionMatrix * viewMatrix * wp;\n' +
          '}\n',
        fragmentShader:
          'uniform float uAB;\nuniform float uThr;\nuniform float uTime;\nuniform float uDia;\nuniform float uInner;\n' +
          'uniform vec3 uC0;\nuniform vec3 uC1;\nuniform vec3 uC2;\n' +
          'varying float vLen;\nvarying vec3 vN;\nvarying vec3 vV;\n' +
          'void main(){\n' +
          '  float facing = abs(dot(normalize(vN), normalize(vV)));\n' +           // 원뿔 가운데가 밝고 가장자리는 옅게
          '  float along = pow(1.0 - vLen, 1.5);\n' +
          '  float shock = mix(1.0, 0.62 + 0.38 * cos(vLen * uDia * 6.2832), uAB * (1.0 - vLen));\n' +
          '  float flick = 0.88 + 0.12 * sin(uTime * 63.0 + vLen * 21.0) * sin(uTime * 41.0);\n' +
          '  vec3 col = mix(uC2, uC1, smoothstep(0.0, 0.3, vLen));\n' +
          '  col = mix(col, uC0, uInner * (1.0 - vLen));\n' +
          '  float power = mix(0.22 * uThr, 1.25, uAB);\n' +
          '  float a = facing * facing * along * shock * flick * power;\n' +
          '  gl_FragColor = vec4(col * a, 1.0);' + World.GLSL_OUT +
          '}\n',
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
      });
    };
    // 원뿔: 밑면이 노즐 끝(z=0), 꼭짓점이 뒤쪽(z=1). 길이는 z 배율로 늘린다
    const cone = function (r) { return new THREE.ConeGeometry(r, 1, 18, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2); };
    const outerGeo = cone(0.47), innerGeo = cone(0.27), outerMat = mk(false), innerMat = mk(true);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xff6a20, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    jet.flames = [];
    for (let i = 0; i < Jet.NOZZLES.length; i++) {
      const n = Jet.NOZZLES[i];
      const outer = new THREE.Mesh(outerGeo, outerMat), inner = new THREE.Mesh(innerGeo, innerMat);
      outer.position.set(n[0], n[1], n[2]); inner.position.set(n[0], n[1], n[2]);
      outer.renderOrder = inner.renderOrder = 20;
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.46, 14), glowMat);
      glow.position.set(n[0], n[1], 8.82);
      jet.root.add(outer, inner, glow);
      jet.flames.push({ outer: outer, inner: inner });
    }
    jet.flameU = U;
    jet.glowMat = glowMat;
  },

  // 엔진 상태를 화염에 반영 (throttle 0~1, abK 애프터버너 0~1, t 시각)
  setEngine: function (jet, throttle, abK, t) {
    const FL = Jet.FLAME, U = jet.flameU;
    U.uAB.value = abK; U.uThr.value = throttle; U.uTime.value = t;
    const flick = 1 + 0.05 * Math.sin(t * 37) + 0.03 * Math.sin(t * 91);
    const len = Core.lerp(FL.milLen * (0.25 + 0.75 * throttle), FL.abLen, abK) * flick;
    for (let i = 0; i < jet.flames.length; i++) {
      const f = jet.flames[i];
      f.outer.scale.set(1 + 0.12 * abK, 1 + 0.12 * abK, len);
      f.inner.scale.set(1, 1, len * 0.55);
      f.outer.visible = f.inner.visible = len > 0.05;
    }
    jet.glowMat.opacity = 0.15 + 0.35 * throttle + 0.5 * abK;
  },

  // 파일론 위치: 주익 아래, 날개 시위의 55% 지점. rank 0이 가장 안쪽
  pylonSpots: function () {
    const out = [], xs = [2.55, 3.45, 4.35, 5.25];
    for (let sx = 1; sx >= -1; sx -= 2) {
      for (let k = 0; k < xs.length; k++) {
        const s = (xs[k] - 1.6) / (6.9 - 1.6);                            // 날개 길이 방향 비율
        const le = Core.lerp(-2.6, 3.5, s), ch = Core.lerp(8.6, 1.4, s);
        const y = Core.lerp(-0.12, -0.05, s), t = Core.lerp(0.22, 0.06, s);
        out.push({ x: sx * xs[k], z: le + ch * 0.5, yTop: y - t * 0.5 + 0.02, rank: k });
      }
    }
    return out;
  },

  addSlot: function (jet, o) {
    const mesh = new THREE.Mesh(Jet.missileGeos[o.type], Jet.sharedMat);
    mesh.position.set(o.x, o.y, o.z);
    jet.root.add(mesh);
    jet.slots.push({ i: jet.slots.length, kind: o.kind, bay: o.bay, type: o.type, mesh: mesh, home: mesh.position.clone(), loaded: true });
  },

  /* ---------- 발사 순서 ---------- */
  // 슬롯 i의 미사일을 내보낸다. 분리되는 순간 onRelease(jet, slot, 월드 위치·방향이 담긴 mesh)를 부른다
  // 외부 파일론은 바로 분리, 무장창은 문 열림 → 밀어내기 → 분리 → 잠깐 뒤 문 닫힘
  release: function (jet, i, onRelease) {
    const s = jet.slots[i];
    if (!s || !s.loaded || s.busy) return false;
    if (s.kind === 'ext') { Jet.detach(jet, s, onRelease); return true; }
    s.busy = true;
    jet.seq.push({ slot: s, phase: 'open', t: 0, onRelease: onRelease });
    return true;
  },

  detach: function (jet, s, onRelease) {
    s.loaded = false; s.busy = false;
    jet.root.updateMatrixWorld();
    if (onRelease) onRelease(jet, s);
    s.mesh.visible = false;
    s.mesh.position.copy(s.home);
  },

  // 모든 슬롯을 다시 채운다 (재보급·다음 출격)
  reload: function (jet) {
    jet.seq.length = 0;
    for (let i = 0; i < jet.slots.length; i++) {
      const s = jet.slots[i];
      s.loaded = true; s.busy = false; s.mesh.visible = true; s.mesh.position.copy(s.home);
    }
  },

  // 무장창별로 지금 문이 열려 있어야 하는지
  bayWanted: function (jet, bay) {
    for (let i = 0; i < jet.seq.length; i++) if (jet.seq[i].slot.bay === bay && jet.seq[i].phase !== 'done') return true;
    return false;
  },

  update: function (jet, dt) {
    const B = Jet.BAY;
    for (let i = 0; i < jet.seq.length; i++) {
      const q = jet.seq[i], s = q.slot, bay = jet.bays[s.bay];
      q.t += dt;
      if (q.phase === 'open') {
        if (bay.open >= 1) { q.phase = 'push'; q.t = 0; }
      } else if (q.phase === 'push') {
        const k = Math.min(1, q.t / B.pushTime);
        s.mesh.position.y = s.home.y - B.pushDist * k * k;                   // 사출 장치가 점점 빠르게 밀어낸다
        if (k >= 1) { Jet.detach(jet, s, q.onRelease); q.phase = 'hold'; q.t = 0; }
      } else if (q.phase === 'hold') {
        if (q.t >= B.holdTime) q.phase = 'done';
      }
    }
    for (let i = jet.seq.length - 1; i >= 0; i--) if (jet.seq[i].phase === 'done') jet.seq.splice(i, 1);

    for (const k in jet.bays) {
      const bay = jet.bays[k], want = Jet.bayWanted(jet, k) ? 1 : 0;
      const step = dt / B.openTime;
      bay.open = want ? Math.min(1, bay.open + step) : Math.max(0, bay.open - step);
    }
    Jet.updateDoors(jet);
  },

  updateDoors: function (jet) {
    for (const k in jet.bays) {
      const bay = jet.bays[k], e = bay.open * bay.open * (3 - 2 * bay.open);      // 부드럽게 시작·멈춤
      for (let i = 0; i < bay.doors.length; i++) {
        const d = bay.doors[i];
        d.rotation.z = d.userData.sx * bay.maxDeg * Core.DEG * e;
      }
    }
  }
};
