/* ==========================================================================
 * 폭격기 모델: B-2 모양의 꼬리 없는 전익 스텔스 폭격기 (플레이어가 조종할 두 번째 기체)
 * 크기는 제조사 공개 수치: 날개폭 172ft(52.4m), 길이 69ft(21.0m)
 * 몸체 좌표: 기수 -Z, 오른쪽 +X, 위 +Y (단위 m). 원점은 길이의 가운데
 * - 앞전은 33° 뒤로 젖힌 직선, 뒷전은 앞전과 평행한 톱니(W 두 개) 모양
 * - 등 위에 엔진 흡입구·배기구(양쪽 2개씩), 가운데 앞쪽에 조종석 창문 4장
 * - 배 밑에 폭탄창 2개 (문 두 짝씩, 바깥 경첩에서 아래로 열림)
 * - 날개 아래 기관총 2정 (실제 B-2에는 없음. 게임용으로 단 것)
 * - 칠 영역(aPaint)은 전투기와 같다: 0 몸체, 1 포인트, 2 어두운 부분, 3 배기구 금속
 * ========================================================================== */
const Bomber = {
  PALETTE: ['#2f3236', '#2a2d31', '#0e0f11', '#3d3a36', '#d8d6d0', '#24272a'],
  HALF_SPAN: 26.2,
  NOSE_Z: -10.5,
  SWEEP: Math.tan(33 * Math.PI / 180),
  // 뒷전 꺾이는 점 [x, 기수에서 뒤로 잰 거리]: 가운데 꼬리 → 안쪽 홈 → 엔진 뒤 뾰족점 → 바깥 홈 → 날개 끝
  TE: [[0, 21.0], [6.2, 16.98], [12.4, 21.0], [19.3, 16.52], [26.2, 21.0]],
  BAY: { openTime: 0.9, maxDeg: 95 },
  BAYS: [{ x0: 0.4, x1: 2.0, z0: -3.5, z1: 3.0 }, { x0: -2.0, x1: -0.4, z0: -3.5, z1: 3.0 }],
  GUN_X: 9.0,
  GUNS: [],              // 총구 위치 (create 때 채운다)
  WINGTIPS: [[26.2, 0, 8.5], [-26.2, 0, 8.5]],

  /* ---------- 날개 모양 ---------- */
  leZ: function (x) { return Bomber.NOSE_Z + Math.abs(x) * Bomber.SWEEP; },
  teZ: function (x) {
    const T = Bomber.TE, ax = Math.abs(x);
    for (let i = 0; i + 1 < T.length; i++) {
      if (ax <= T[i + 1][0] + 1e-9) {
        const k = (ax - T[i][0]) / (T[i + 1][0] - T[i][0]);
        return Bomber.NOSE_Z + Core.lerp(T[i][1], T[i + 1][1], k);
      }
    }
    return Bomber.NOSE_Z + T[T.length - 1][1];
  },
  smooth: function (e0, e1, v) { const t = Core.clamp((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); },

  // 두께 비율: 가운데 몸통은 두껍고 바깥 날개는 얇다
  thick: function (x) { return Core.lerp(0.12, 0.065, Bomber.smooth(1.5, 9.5, Math.abs(x))); },
  // 엔진 덮개가 솟은 정도 (x 방향): 2.4~8.0m 사이, 두 엔진 사이가 살짝 오목
  engX: function (x) {
    const ax = Math.abs(x);
    return Bomber.smooth(2.2, 2.9, ax) * (1 - Bomber.smooth(7.4, 8.2, ax)) * (1 - 0.22 * Math.exp(-Math.pow((ax - 5.2) / 0.45, 2)));
  },
  // 엔진 덮개 (시위 방향): 흡입구에서 확 솟고 배기구로 갈수록 낮아진다
  engS: function (s) { return Bomber.smooth(0.235, 0.27, s) * (1 - Bomber.smooth(0.55, 0.8, s)); },
  // 조종석 혹
  cockpit: function (x, s) { return 0.62 * Math.exp(-Math.pow(x / 1.75, 2)) * Bomber.smooth(0.05, 0.2, s) * (1 - Bomber.smooth(0.3, 0.55, s)); },

  // 날개 위·아래 면의 점 (x: 옆 위치, s: 앞전 0 ~ 뒷전 1)
  surf: function (x, s, top) {
    const z0 = Bomber.leZ(x), ch = Bomber.teZ(x) - z0, t = ch * Bomber.thick(x);
    let y;
    if (top) {
      y = t * 0.68 * Math.sqrt(s) * Math.pow(1 - s, 1.2) / 0.357;
      y += 0.62 * Bomber.engX(x) * Bomber.engS(s) + Bomber.cockpit(x, s);
    } else {
      y = -t * 0.32 * Math.sqrt(s) * Math.pow(1 - s, 1.6) / 0.316;
    }
    return [x, y, z0 + ch * s];
  },
  // 아래면 높이를 (x, z)로 (폭탄창 문·기관총 위치 계산용)
  botY: function (x, z) {
    const z0 = Bomber.leZ(x), ch = Bomber.teZ(x) - z0;
    return Bomber.surf(x, Core.clamp((z - z0) / ch, 0, 1), false)[1];
  },

  // 격자 칸의 칠 영역: 흡입구 입은 어둡게, 배기구 바닥은 금속색
  regionAt: function (x, s, top) {
    if (!top) return 0;
    const e = Bomber.engX(x);
    if (e > 0.3 && s > 0.228 && s < 0.262) return 2;
    if (e > 0.3 && s > 0.66 && s < 0.86) return 3;
    return 0;
  },

  stations: function () {
    const xs = [];
    for (let x = 0; x < 9.0; x += 0.4) xs.push(x);
    for (let x = 9.0; x < Bomber.HALF_SPAN; x += 0.85) xs.push(x);
    xs.push(2.2, 2.9, 6.2, 7.4, 8.2, 12.4, 19.3, Bomber.HALF_SPAN);
    const set = [];
    xs.sort(function (a, b) { return a - b; });
    for (let i = 0; i < xs.length; i++) if (!set.length || xs[i] - set[set.length - 1] > 0.05) set.push(xs[i]);
    const all = [];
    for (let i = set.length - 1; i > 0; i--) all.push(-set[i]);
    for (let i = 0; i < set.length; i++) all.push(set[i]);
    const ss = [0, 0.004, 0.012, 0.025, 0.045, 0.07, 0.1, 0.13, 0.16, 0.19, 0.215, 0.228, 0.24, 0.25, 0.262, 0.28, 0.31, 0.35];
    for (let s = 0.4; s < 0.99; s += 0.05) ss.push(s);
    ss.push(0.66, 0.86, 1);
    ss.sort(function (a, b) { return a - b; });
    const su = [];
    for (let i = 0; i < ss.length; i++) if (!su.length || ss[i] - su[su.length - 1] > 0.002) su.push(ss[i]);
    return { xs: all, ss: su };
  },

  // 법선이 바깥(n 쪽)을 보도록 감는 방향을 맞춰 삼각형 하나를 넣는다 (부드러운 법선)
  pushTri: function (b, P, N, region) {
    const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2];
    const vx = P[2][0] - P[0][0], vy = P[2][1] - P[0][1], vz = P[2][2] - P[0][2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (fx * fx + fy * fy + fz * fz < 1e-14) return;
    const sx = N[0][0] + N[1][0] + N[2][0], sy = N[0][1] + N[1][1] + N[2][1], sz = N[0][2] + N[1][2] + N[2][2];
    const order = fx * sx + fy * sy + fz * sz >= 0 ? [0, 1, 2] : [0, 2, 1];
    for (let k = 0; k < 3; k++) {
      const p = P[order[k]], n = N[order[k]];
      b.pos.push(p[0], p[1], p[2]); b.nor.push(n[0], n[1], n[2]); b.paint.push(region);
    }
  },

  // 위면 또는 아래면 전체를 격자로 만든다. 법선은 이웃 점 차이로 구해 매끈하게 보인다
  buildSurface: function (b, st, top) {
    const xs = st.xs, ss = st.ss, nx = xs.length, ns = ss.length, P = [], N = [];
    for (let i = 0; i < nx; i++) { P.push([]); for (let j = 0; j < ns; j++) P[i].push(Bomber.surf(xs[i], ss[j], top)); }
    for (let i = 0; i < nx; i++) {
      N.push([]);
      for (let j = 0; j < ns; j++) {
        const a = P[Math.min(nx - 1, i + 1)][j], c = P[Math.max(0, i - 1)][j];
        const d = P[i][Math.min(ns - 1, j + 1)], e = P[i][Math.max(0, j - 1)];
        const ux = a[0] - c[0], uy = a[1] - c[1], uz = a[2] - c[2];
        const vx = d[0] - e[0], vy = d[1] - e[1], vz = d[2] - e[2];
        let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        if ((n[1] < 0) === top) n = [-n[0], -n[1], -n[2]];                        // 위면은 위로, 아래면은 아래로
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        N[i].push([n[0] / l, n[1] / l, n[2] / l]);
      }
    }
    for (let i = 0; i + 1 < nx; i++) {
      for (let j = 0; j + 1 < ns; j++) {
        const reg = Bomber.regionAt((xs[i] + xs[i + 1]) / 2, (ss[j] + ss[j + 1]) / 2, top);
        Bomber.pushTri(b, [P[i][j], P[i + 1][j], P[i + 1][j + 1]], [N[i][j], N[i + 1][j], N[i + 1][j + 1]], reg);
        Bomber.pushTri(b, [P[i][j], P[i + 1][j + 1], P[i][j + 1]], [N[i][j], N[i + 1][j + 1], N[i][j + 1]], reg);
      }
    }
    return P;
  },

  // 날개 끝 옆면 (위·아래 면 사이를 막는다)
  buildTips: function (b, st, PT, PB) {
    const last = st.xs.length - 1;
    const cols = [[0, -1], [last, 1]];
    for (let c = 0; c < 2; c++) {
      const i = cols[c][0], n = [cols[c][1], 0, 0];
      for (let j = 0; j + 1 < st.ss.length; j++) {
        b.tri(PT[i][j], PB[i][j], PB[i][j + 1], 0, [PT[i][j][0] - n[0], 0, PT[i][j][2]]);
        b.tri(PT[i][j], PB[i][j + 1], PT[i][j + 1], 0, [PT[i][j][0] - n[0], 0, PT[i][j][2]]);
      }
    }
  },

  // 조종석 창문 4장: 앞 2장, 옆 2장 (어두운 유리)
  buildWindows: function (b) {
    const lift = (p) => [p[0], p[1] + 0.03, p[2]];
    const win = (x0, x1, s0, s1) => {
      const a = lift(Bomber.surf(x0, s0, true)), c = lift(Bomber.surf(x1, s0, true));
      const d = lift(Bomber.surf(x1, s1, true)), e = lift(Bomber.surf(x0, s1, true));
      const mid = [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2 - 1, (a[2] + d[2]) / 2];
      b.quad(a, c, d, e, 2, mid);
    };
    for (let sx = -1; sx <= 1; sx += 2) {
      win(sx * 0.12, sx * 0.95, 0.118, 0.148);
      win(sx * 1.08, sx * 1.62, 0.132, 0.16);
    }
  },

  // 기관총: 날개 아래 길쭉한 덮개 + 앞으로 나온 총열
  buildGuns: function (b) {
    Bomber.GUNS = [];
    for (let sx = -1; sx <= 1; sx += 2) {
      const x = sx * Bomber.GUN_X, zc = Bomber.leZ(x) + 1.6, y = Bomber.botY(x, zc) - 0.13;
      const rot = new THREE.Matrix4().makeRotationX(Math.PI / 2);
      b.addGeo(new THREE.CylinderGeometry(0.2, 0.2, 2.6, 12, 1, true), rot.clone().setPosition(x, y, zc + 0.5), 0);
      b.addGeo(new THREE.ConeGeometry(0.2, 0.7, 12, 1, true), new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(x, y, zc - 0.8 - 0.35 + 0.001), 0);
      b.addGeo(new THREE.CircleGeometry(0.2, 12), new THREE.Matrix4().setPosition(x, y, zc + 1.8), 0);
      b.addGeo(new THREE.CylinderGeometry(0.055, 0.055, 1.2, 8, 1, true), rot.clone().setPosition(x, y, zc - 1.4), 2);
      Bomber.GUNS.push([x, y, zc - 2.0]);
    }
  },

  // 폭탄창 문: 아래면 모양을 따라 휜 판. 경첩(hx)에서 dir 쪽으로 뻗는다
  makeDoor: function (palette, mat, hx, dir, width, z0, z1) {
    const b = new Jet.Builder(), hy = Bomber.botY(hx, (z0 + z1) / 2) - 0.012, nz = 8, nxs = 3;
    const pt = (u, v, off) => {
      const x = hx + dir * width * u, z = Core.lerp(z0, z1, v);
      return [dir * width * u, Bomber.botY(x, z) - 0.012 - hy + off, z];
    };
    for (let i = 0; i < nxs; i++) {
      for (let k = 0; k < nz; k++) {
        const u0 = i / nxs, u1 = (i + 1) / nxs, v0 = k / nz, v1 = (k + 1) / nz;
        b.quad(pt(u0, v0, 0), pt(u1, v0, 0), pt(u1, v1, 0), pt(u0, v1, 0), 0, [0, 50, 0]);           // 바깥(아래)
        b.quad(pt(u0, v0, 0.03), pt(u1, v0, 0.03), pt(u1, v1, 0.03), pt(u0, v1, 0.03), 2, [0, -50, 0]);  // 안쪽(위)
      }
    }
    const pivot = new THREE.Object3D();
    pivot.position.set(hx, hy, 0);
    pivot.add(new THREE.Mesh(b.build(palette), mat));
    pivot.userData.dir = dir;
    return pivot;
  },

  // 문이 열리면 보이는 폭탄창 안쪽 (아래면 바로 위에 붙인 어두운 판)
  makeBayDark: function (palette, mat) {
    const b = new Jet.Builder(), nz = 8, nxs = 3;
    for (let g = 0; g < Bomber.BAYS.length; g++) {
      const B = Bomber.BAYS[g];
      const pt = (u, v) => { const x = Core.lerp(B.x0, B.x1, u), z = Core.lerp(B.z0, B.z1, v); return [x, Bomber.botY(x, z) - 0.004, z]; };
      for (let i = 0; i < nxs; i++) {
        for (let k = 0; k < nz; k++) {
          const u0 = i / nxs, u1 = (i + 1) / nxs, v0 = k / nz, v1 = (k + 1) / nz;
          b.quad(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1), 2, [0, 50, 0]);
        }
      }
    }
    const m = new THREE.Mesh(b.build(palette), mat);
    m.visible = false;
    return m;
  },

  /* ---------- 폭격기 한 대 만들기 ---------- */
  sharedMat: null,
  glassMat: null,

  create: function (opts) {
    opts = opts || {};
    const palette = opts.palette || Bomber.PALETTE;
    if (!Bomber.sharedMat) {
      Bomber.sharedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.12, envMapIntensity: 0.3 });
      Bomber.glassMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.08, metalness: 0.9, envMapIntensity: 1.1 });
    }
    const bm = { root: new THREE.Group(), doors: [], bay: { open: 0, want: false }, palette: palette };

    const b = new Jet.Builder(), st = Bomber.stations();
    const PT = Bomber.buildSurface(b, st, true), PB = Bomber.buildSurface(b, st, false);
    Bomber.buildTips(b, st, PT, PB);
    Bomber.buildGuns(b);
    bm.body = new THREE.Mesh(b.build(palette), Bomber.sharedMat);
    bm.root.add(bm.body);

    const w = new Jet.Builder();
    Bomber.buildWindows(w);
    bm.windows = new THREE.Mesh(w.build(palette), Bomber.glassMat);
    bm.root.add(bm.windows);

    bm.bayDark = Bomber.makeBayDark(palette, Bomber.sharedMat);
    bm.root.add(bm.bayDark);
    for (let g = 0; g < Bomber.BAYS.length; g++) {
      const B = Bomber.BAYS[g], half = (B.x1 - B.x0) / 2;
      const d0 = Bomber.makeDoor(palette, Bomber.sharedMat, B.x0, 1, half, B.z0, B.z1);
      const d1 = Bomber.makeDoor(palette, Bomber.sharedMat, B.x1, -1, half, B.z0, B.z1);
      bm.doors.push(d0, d1); bm.root.add(d0); bm.root.add(d1);
    }
    return bm;
  },

  // 폭탄창 열기·닫기 (true면 열린다)
  setBays: function (bm, open) { bm.bay.want = !!open; },

  update: function (bm, dt) {
    const bay = bm.bay, step = dt / Bomber.BAY.openTime;
    bay.open = bay.want ? Math.min(1, bay.open + step) : Math.max(0, bay.open - step);
    const e = bay.open * bay.open * (3 - 2 * bay.open);
    for (let i = 0; i < bm.doors.length; i++) {
      const d = bm.doors[i];
      d.rotation.z = -d.userData.dir * Bomber.BAY.maxDeg * Core.DEG * e;      // 문 끝이 아래로 내려가는 쪽
    }
    bm.bayDark.visible = bay.open > 0.01;
  }
};
