/* ==========================================================================
 * 전술 HUD: 화면 전체를 덮는 2D 캔버스에 매 프레임 그린다
 * - 가운데: 피치 래더(수평선·5° 간격), 비행 경로 표시(속도 방향), 기수 표시, 조준원(마우스 에임)
 * - 위: 컴퍼스 / 왼쪽: 속도(노트)·마하·G·받음각 / 오른쪽: 고도(피트)·상승률
 * - 왼쪽 아래: 스로틀·애프터버너 게이지·과열, 에어브레이크, 회피 기동 준비
 * - 가운데 아래: 무장창 그림 (외부 8 + 내부 6, 문 열림) / 오른쪽 아래: 레이더 화면 (적 레이더에 잡히는 거리)
 * - 경고: PULL UP, STALL, OVERHEAT / 높은 G에서 블랙아웃, 마이너스 G에서 레드아웃
 * - 표적: 화면 안이면 상자(이름·거리), 화면 밖이면 가장자리 화살표, 레이더에 점, 오른쪽 위에 무리·남은 표적
 * - 기관총: 리드 조준원(기수 표시를 여기에 맞추고 쏜다), 왼쪽 아래 GUN 열 게이지, 과열 경고
 * - 미사일: 락온 원(표적에 미끄러져 붙음, 락온 진행 호, LOCK이면 빨강), 쓸 미사일·남은 수, NO WPN, 토마호크 상태·도착 시간
 * - 내 기체 체력(HULL), 맞으면 화면이 붉게 번쩍인다
 * - 격추·명중 알림: 실제 무전 용어 SPLASH (공중 표적은 격추됐을 때, 배는 대함 무기가 맞았을 때), 가까운 폭발은 섬광으로 화면이 순간 밝아진다
 * - 날아가는 내 미사일의 남은 시간(TTI). 중거리(레이더) 미사일이 스스로 표적을 잡는 거리에 들면 PITBULL
 * - 미사일 시점(C): 미사일 정보·표적 상자·체력·경고만 그린다
 * 방향이 있는 표시는 '월드 방향 → 카메라로 투영'해서 그리므로 3인칭·콕핏 어디서나 맞는 자리에 온다
 * ========================================================================== */
const Hud = {
  cv: null, ctx: null, W: 0, H: 0, dpr: 1, s: 1,
  black: 0, red: 0,      // 블랙아웃·레드아웃 정도 (0~1)
  flashA: 0,             // 폭발 섬광 밝기 (Cam.blast가 올린다)
  callText: '', callSub: '', callT: 0,   // SPLASH 같은 알림
  gfxKey: '',
  env: new Array(36),
  FONT: 'Bahnschrift,"DIN Alternate","Roboto Condensed","Arial Narrow","Noto Sans KR",sans-serif',
  _v: new THREE.Vector3(), _f: new THREE.Vector3(), _a: new THREE.Vector3(), _b: new THREE.Vector3(),
  _p: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
  // 무장창 그림용 위에서 본 기체 윤곽 (오른쪽 절반 [x, z], m). 왼쪽은 거울로 그린다
  OUTLINE: [[0, -9.6], [0.86, -5.6], [1.55, -2.6], [6.9, 3.5], [6.9, 4.9], [2.2, 4.6], [2.05, 6.3], [4.4, 8.4], [4.4, 9.3], [1.6, 9.1], [0.9, 9.6], [0, 9.6]],

  init: function () {
    Hud.cv = Core.$('hudc');
    Hud.ctx = Hud.cv.getContext('2d');
    Hud.resize();
    window.addEventListener('resize', Hud.resize);
  },

  resize: function () {
    Hud.dpr = Math.min(Main.low ? CONFIG.render.low.hudPixelRatio : 2, window.devicePixelRatio || 1);
    Hud.W = window.innerWidth; Hud.H = window.innerHeight;
    Hud.cv.width = Math.round(Hud.W * Hud.dpr); Hud.cv.height = Math.round(Hud.H * Hud.dpr);
    Hud.s = Core.clamp(Math.min(Hud.W, Hud.H) / 720, 0.75, 1.6);
  },

  // 월드 방향 → 화면 좌표 (카메라에서 그 방향 1km 앞 점). 카메라 뒤쪽이면 false
  proj: function (dir, out) {
    const v = Hud._v.copy(World.camera.position).addScaledVector(dir, 1000).project(World.camera);
    if (v.z > 1 || v.z < -1) return false;
    out.x = (v.x * 0.5 + 0.5) * Hud.W; out.y = (-v.y * 0.5 + 0.5) * Hud.H;
    return true;
  },

  font: function (px, weight) { Hud.ctx.font = (weight || 600) + ' ' + Math.round(px * Hud.s) + 'px ' + Hud.FONT; },

  // 고정 간격마다 (게임 시간): 블랙아웃·레드아웃은 높은 G를 오래 버틸수록 차오르고, 풀면 천천히 돌아온다
  step: function (dt, p) {
    const C = CONFIG.hud;
    Hud.flashA = Math.max(0, Hud.flashA - dt * 4);
    Hud.callT = Math.max(0, Hud.callT - dt);
    if (p.dead) { Hud.black = Math.max(0, Hud.black - dt * 2); Hud.red = Math.max(0, Hud.red - dt * 2); return; }
    const g = p.fs.gShow;
    Hud.black = Core.clamp(Hud.black + (g > C.gTol ? (g - C.gTol) * C.gRate : -C.gRecover) * dt, 0, 1);
    Hud.red = Core.clamp(Hud.red + (g < C.gTolNeg ? (C.gTolNeg - g) * C.gRate * 1.5 : -C.gRecover) * dt, 0, 1);
  },

  // 알림 한 줄 (sub: 아래 작은 글씨). 2.2초 동안 보인다
  call: function (text, sub) { Hud.callText = text; Hud.callSub = sub || ''; Hud.callT = 2.2; },

  callout: function () {
    if (Hud.callT <= 0) return;
    const ctx = Hud.ctx, s = Hud.s, a = Math.min(1, Hud.callT / 0.4);
    ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'center'; ctx.fillStyle = CONFIG.hud.color;
    Hud.font(26, 700); ctx.fillText(Hud.callText, Hud.W / 2, Hud.H * 0.25);
    if (Hud.callSub) { Hud.font(13); ctx.fillText(Hud.callSub, Hud.W / 2, Hud.H * 0.25 + 20 * s); }
    ctx.restore();
  },

  /* 미사일 하나의 남은 시간(초). 표적이 없으면 -1
   * 다가가는 속도로 나누되, 엔진이 타는 동안은 최고 속도까지 빨라지는 것을 넣어 푼다 (d = v·t + ½·a·t²) */
  tti: function (m) {
    if (!m.target || !Wep.tAlive(m.target)) return -1;
    const C = m.C, r = Hud._a.copy(m.aim).sub(m.pos), d = r.length();
    const v0 = Math.max(30, -Hud._b.copy(Wep.tVel(m.target)).sub(m.vel).dot(r) / Math.max(1, d));
    const burnLeft = Math.max(0, C.burn - Math.max(0, m.age - m.drop)), spd = m.vel.length();
    const ta = C.accel > 0 ? Core.clamp((C.speed - spd) / C.accel, 0, burnLeft) : 0, da = v0 * ta + 0.5 * C.accel * ta * ta;
    if (ta <= 0) return d / v0;
    if (d <= da) return (-v0 + Math.sqrt(v0 * v0 + 2 * C.accel * d)) / C.accel;
    return ta + (d - da) / (v0 + C.accel * ta);
  },

  /* 미사일 시점 화면: 왼쪽 위에 미사일 정보, 따라가는 미사일의 표적에 마름모, 표적 상자, 체력·경고 */
  mslView: function (p) {
    const ctx = Hud.ctx, s = Hud.s, C = CONFIG.hud, m = Cam.msl, P = Hud._p;
    Hud.targets();
    Hud.engine(p);
    Hud.warnings(p.fs);
    ctx.textAlign = 'left'; ctx.fillStyle = C.color; ctx.strokeStyle = C.color;
    Hud.font(15, 700); ctx.fillText('MSL CAM', 26 * s, 80 * s);
    Hud.font(13);
    if (m && m.alive) {
      const t = Hud.tti(m), dist = m.target ? m.pos.distanceTo(m.aim) : 0;
      ctx.fillText(m.C.name + '   M' + (m.vel.length() / 340).toFixed(1) + '   ALT ' + Math.round(m.pos.y * 3.281) + ' FT', 26 * s, 100 * s);
      ctx.fillText(t >= 0 ? 'TTI ' + t.toFixed(1) + 's   ' + (dist / 1000).toFixed(1) + ' km' : 'NO TARGET', 26 * s, 118 * s);
      if (m.target && Wep.tAlive(m.target) && Hud.projPt(m.aim, P[4])) {
        const d = 12 * s;
        ctx.lineWidth = 2 * s; ctx.strokeStyle = C.warn;
        ctx.beginPath(); ctx.moveTo(P[4].x, P[4].y - d); ctx.lineTo(P[4].x + d, P[4].y); ctx.lineTo(P[4].x, P[4].y + d); ctx.lineTo(P[4].x - d, P[4].y); ctx.closePath(); ctx.stroke();
        ctx.lineWidth = 1.5 * s; ctx.strokeStyle = C.color;
      }
    } else ctx.fillText('IMPACT', 26 * s, 100 * s);
    Hud.font(11); ctx.fillText('C: VIEW', 26 * s, 136 * s);
  },

  // 프레임마다: 그리기
  update: function (dt, p) {
    Hud.vignette();
    Hud.draw(p);
  },

  // 시야가 가장자리부터 좁아진다. 값이 조금 바뀌면 다시 칠하지 않는다
  vignette: function () {
    const b = Math.round(Hud.black * 50) / 50, r = Math.round(Hud.red * 50) / 50, key = b + ':' + r;
    if (key === Hud.gfxKey) return;
    Hud.gfxKey = key;
    const g = Core.$('gfx'), rf = Core.$('rfx');
    g.style.opacity = Math.min(1, b * 1.6).toFixed(2);
    g.style.background = 'radial-gradient(circle at 50% 50%, rgba(0,0,0,0) ' + (48 - 40 * b).toFixed(0) + '%, rgba(0,0,0,' + (0.75 + 0.25 * b).toFixed(2) + ') ' + (80 - 30 * b).toFixed(0) + '%)';
    rf.style.opacity = Math.min(0.85, r).toFixed(2);
  },

  draw: function (p) {
    const ctx = Hud.ctx, C = CONFIG.hud, s = Hud.s, W = Hud.W, H = Hud.H, fs = p.fs;
    ctx.setTransform(Hud.dpr, 0, 0, Hud.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 1; ctx.shadowBlur = 0;
    ctx.strokeStyle = C.color; ctx.fillStyle = C.color; ctx.lineWidth = 1.5 * s;

    if (Hud.flashA > 0.004) { ctx.fillStyle = 'rgba(255,236,205,' + Hud.flashA.toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
    if (p.hurtT > 0) { ctx.fillStyle = 'rgba(255,40,30,' + (0.35 * p.hurtT / 0.6).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = C.color; }
    if (p.dead) {
      const left = Math.max(0, CONFIG.crash.respawn - p.deadT);
      ctx.textAlign = 'center'; ctx.fillStyle = C.warn;
      Hud.font(30, 700); ctx.fillText('추락', W / 2, H / 2 - 10 * s);
      ctx.fillStyle = C.color; Hud.font(16); ctx.fillText(left.toFixed(1) + '초 뒤 다시 시작', W / 2, H / 2 + 20 * s);
      return;
    }
    if (Cam.isMissile()) { Hud.mslView(p); Hud.callout(); return; }
    const fwd = Hud._f.set(0, 0, -1).applyQuaternion(fs.q);
    // 피치 래더는 가운데 영역(속도·고도 테이프 사이, 컴퍼스 아래)에만 그린다
    ctx.save();
    ctx.beginPath(); ctx.rect(W / 2 - 205 * s, 72 * s, 410 * s, H - 72 * s - 150 * s); ctx.clip();
    Hud.ladder(fwd);
    ctx.restore();
    Hud.targets();
    Hud.markers(p, fwd);
    Hud.gun();
    Hud.lock(p);
    Hud.callout();
    Hud.compass(fwd);
    Hud.tapes(fs);
    Hud.engine(p);
    Hud.weapons(p);
    Hud.radar(p);
    Hud.warnings(fs);
  },

  /* ---------- 표적 ---------- */
  // 월드 점 → 화면 좌표. 카메라 뒤면 false
  projPt: function (pt, out) {
    const v = Hud._v.copy(pt).project(World.camera);
    if (v.z > 1 || v.z < -1) return false;
    out.x = (v.x * 0.5 + 0.5) * Hud.W; out.y = (-v.y * 0.5 + 0.5) * Hud.H;
    return true;
  },

  targets: function () {
    const ctx = Hud.ctx, s = Hud.s, C = CONFIG.hud, W = Hud.W, H = Hud.H, cam = World.camera, pt = Hud._p[0];
    const mx = 40 * s, my = 60 * s;
    let left = 0;
    Hud.font(11);
    ctx.textAlign = 'center';
    for (let i = 0; i < Targets.list.length; i++) {
      const t = Targets.list[i];
      if (!t.alive) continue;
      left++;
      const dist = cam.position.distanceTo(t.pos), col = t.flash > 0 ? '#ffffff' : t.hp < t.hpMax * 0.5 ? C.caution : C.color;
      ctx.strokeStyle = col; ctx.fillStyle = col;
      const on = Hud.projPt(t.pos, pt) && pt.x > mx && pt.x < W - mx && pt.y > my && pt.y < H - my;
      if (on) {
        // 상자: 드론은 정사각형, 배는 납작한 직사각형. 가까우면 실제 크기에 맞춰 커진다
        const px = Math.max(1, t.radius * (H / 2) / Math.tan(cam.fov * Core.DEG / 2) / Math.max(1, dist));
        const hw = Core.clamp(px, t.kind === 'air' ? 9 * s : 16 * s, 160 * s), hh = t.kind === 'air' ? hw : Math.max(8 * s, hw * 0.35);
        ctx.strokeRect(pt.x - hw, pt.y - hh, hw * 2, hh * 2);
        ctx.fillText(t.name + ' ' + (dist / 1000).toFixed(1), pt.x, pt.y + hh + 13 * s);
      } else {
        // 화면 밖: 그쪽 방향 가장자리에 화살표
        const v = Hud._a.copy(t.pos).applyMatrix4(cam.matrixWorldInverse);
        let ax = v.x, ay = -v.y;
        if (v.z > 0 && Math.abs(ax) < 1e-3 && Math.abs(ay) < 1e-3) ay = 1;
        const a = Math.atan2(ay, ax), rx = W / 2 - mx, ry = H / 2 - my;
        const k = 1 / Math.max(Math.abs(Math.cos(a)) / rx, Math.abs(Math.sin(a)) / ry);
        const x = W / 2 + Math.cos(a) * k, y = H / 2 + Math.sin(a) * k;
        ctx.save(); ctx.translate(x, y); ctx.rotate(a);
        ctx.beginPath(); ctx.moveTo(9 * s, 0); ctx.lineTo(-5 * s, -6 * s); ctx.lineTo(-5 * s, 6 * s); ctx.closePath();
        if (t.kind === 'air') ctx.stroke(); else ctx.fill();
        ctx.restore();
      }
    }
    ctx.strokeStyle = C.color; ctx.fillStyle = C.color;
    // 오른쪽 위: 무리 번호와 남은 표적
    Hud.font(13); ctx.textAlign = 'right';
    ctx.fillText('WAVE ' + Targets.wave + '   TGT ' + left + '   KILLS ' + Targets.kills, W - 26 * s, 34 * s);
    let ty = 52 * s;
    Hud.font(12);
    if (Targets.nextWaveT > 0) { ctx.fillText('NEXT WAVE ' + Math.ceil(Targets.nextWaveT), W - 26 * s, ty); ty += 17 * s; }
    // 토마호크: 쿨다운과 날아오는 중인 미사일의 도착까지 남은 시간
    ctx.fillStyle = Wep.supCool > 0 ? C.caution : C.color;
    ctx.fillText(Wep.supCool > 0 ? 'SUPPORT ' + Math.ceil(Wep.supCool) + 's' : 'SUPPORT READY [V]', W - 26 * s, ty); ty += 17 * s;
    ctx.fillStyle = C.color;
    for (let i = 0; i < Wep.flying.length; i++) {
      const m = Wep.flying[i];
      if (m.type !== 'tlam') continue;
      const eta = m.target && Wep.tAlive(m.target) ? m.pos.distanceTo(m.aim) / m.C.speed : 0;
      ctx.fillText('TLAM INBOUND ' + Math.ceil(eta) + 's', W - 26 * s, ty); ty += 17 * s;
      if (Hud.projPt(m.pos, pt)) { ctx.beginPath(); ctx.arc(pt.x, pt.y, 5 * s, 0, Math.PI * 2); ctx.stroke(); ctx.textAlign = 'left'; ctx.fillText('TLAM', pt.x + 8 * s, pt.y + 4 * s); ctx.textAlign = 'right'; }
    }
  },

  /* ---------- 피치 래더 ---------- */
  ladder: function (fwd) {
    const ctx = Hud.ctx, s = Hud.s, P = Hud._p, span = CONFIG.hud.ladderSpan;
    const az = Math.atan2(fwd.x, -fwd.z), pit = Math.asin(Core.clamp(fwd.y, -1, 1)) / Core.DEG;
    const rx = Math.cos(az), rz = Math.sin(az);
    const D = (th, lat) => {                                                     // 고각 th°, 옆으로 lat(1km 앞 기준 비율)
      const t = th * Core.DEG, ct = Math.cos(t);
      return Hud._a.set(Math.sin(az) * ct + rx * lat, Math.sin(t), -Math.cos(az) * ct + rz * lat);
    };
    Hud.font(12);
    const lo = Math.max(-90, Math.ceil((pit - span) / 5) * 5), hi = Math.min(90, Math.floor((pit + span) / 5) * 5);
    for (let th = lo; th <= hi; th += 5) {
      const half = th === 0 ? Math.tan(14 * Core.DEG) : Math.tan(4.5 * Core.DEG), gap = th === 0 ? Math.tan(2.2 * Core.DEG) : Math.tan(1.4 * Core.DEG);
      if (!Hud.proj(D(th, -half), P[0]) || !Hud.proj(D(th, -gap), P[1]) || !Hud.proj(D(th, gap), P[2]) || !Hud.proj(D(th, half), P[3])) continue;
      ctx.setLineDash(th < 0 ? [6 * s, 4 * s] : []);
      ctx.globalAlpha = th === 0 ? 0.95 : 0.8;
      ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); ctx.lineTo(P[1].x, P[1].y); ctx.moveTo(P[2].x, P[2].y); ctx.lineTo(P[3].x, P[3].y); ctx.stroke();
      ctx.setLineDash([]);
      if (th === 0) continue;
      // 양 끝의 짧은 꺾임은 수평선 쪽을 가리킨다
      const tk = th > 0 ? -1.1 : 1.1;
      if (Hud.proj(D(th + tk, -half), P[4]) && Hud.proj(D(th + tk, half), P[5])) {
        ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); ctx.lineTo(P[4].x, P[4].y); ctx.moveTo(P[3].x, P[3].y); ctx.lineTo(P[5].x, P[5].y); ctx.stroke();
      }
      const dx = P[3].x - P[0].x, dy = P[3].y - P[0].y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const txt = String(Math.abs(th));
      ctx.fillText(txt, P[0].x - ux * 14 * s, P[0].y - uy * 14 * s);
      ctx.fillText(txt, P[3].x + ux * 14 * s, P[3].y + uy * 14 * s);
    }
    ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic';
  },

  /* ---------- 비행 경로 표시·기수·조준원 ---------- */
  markers: function (p, fwd) {
    const ctx = Hud.ctx, s = Hud.s, P = Hud._p, fs = p.fs;
    // 비행 경로 표시: 기체가 실제로 가고 있는 방향 (받음각·옆미끄러짐만큼 기수와 어긋난다)
    if (fs.speed > 20 && Hud.proj(Hud._b.copy(fs.vel).normalize(), P[0])) {
      const x = P[0].x, y = P[0].y, r = 6 * s;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.moveTo(x - r, y); ctx.lineTo(x - r - 10 * s, y); ctx.moveTo(x + r, y); ctx.lineTo(x + r + 10 * s, y);
      ctx.moveTo(x, y - r); ctx.lineTo(x, y - r - 6 * s); ctx.stroke();
    }
    // 기수 표시 (W 모양)
    if (Hud.proj(fwd, P[1])) {
      const x = P[1].x, y = P[1].y, a = 7 * s;
      ctx.beginPath(); ctx.moveTo(x - 3 * a, y); ctx.lineTo(x - 1.6 * a, y); ctx.lineTo(x - 0.8 * a, y + 0.9 * a); ctx.lineTo(x, y);
      ctx.lineTo(x + 0.8 * a, y + 0.9 * a); ctx.lineTo(x + 1.6 * a, y); ctx.lineTo(x + 3 * a, y); ctx.stroke();
    }
    // 조준원 (마우스 에임): 마우스가 가리키는 방향
    if (Input.mode === 'aim' && Hud.proj(Input.aimDir, P[2])) {
      ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(P[2].x, P[2].y, 13 * s, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(P[2].x, P[2].y, 1.8 * s, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  },

  /* ---------- 리드 조준원 ----------
   * 표적이 기관총 사거리 안이면, 지금 쏘면 맞는 방향에 원을 그린다. 기수 표시(W)를 원 가운데에 맞추고 쏜다
   * 원 둘레의 굵은 호는 남은 거리 (사거리 끝에서 0, 가까울수록 찬다). 표적 상자와 가는 선으로 잇는다 */
  gun: function () {
    const L = Wep.lead, ctx = Hud.ctx, s = Hud.s, P = Hud._p;
    if (!L.on || !L.t || !Hud.proj(L.dir, P[3])) return;
    const x = P[3].x, y = P[3].y, r = 16 * s;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 2 * s, 0, Math.PI * 2); ctx.fill();
    const k = Core.clamp(1 - L.dist / CONFIG.gun.range, 0, 1);
    ctx.save(); ctx.lineWidth = 3.5 * s;
    ctx.beginPath(); ctx.arc(x, y, r + 4 * s, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke();
    ctx.restore();
    if (Hud.projPt(L.t.pos, P[4])) {
      const dx = P[4].x - x, dy = P[4].y - y, d = Math.hypot(dx, dy);
      if (d > r + 12 * s) {
        ctx.save(); ctx.globalAlpha = 0.55; ctx.setLineDash([4 * s, 4 * s]);
        ctx.beginPath(); ctx.moveTo(x + dx / d * r, y + dy / d * r); ctx.lineTo(P[4].x - dx / d * 8 * s, P[4].y - dy / d * 8 * s); ctx.stroke();
        ctx.restore();
      }
    }
    Hud.font(11); ctx.textAlign = 'left';
    ctx.fillText('GUN ' + Math.round(L.dist), x + r + 8 * s, y + 4 * s);
  },

  /* ---------- 락온 원 ----------
   * 기수 둘레(표적을 잡으면 표적 쪽으로 미끄러진 자리)에 그때 쓸 미사일의 락온 원 크기로 그린다
   * 표적이 없으면 점선, 잡는 중이면 바깥 호가 차오르고, LOCK이면 빨갛게. 맞는 미사일이 없으면 노랗게 NO WPN */
  lock: function (p) {
    const S = Wep.seek, ctx = Hud.ctx, s = Hud.s, C = CONFIG.hud, P = Hud._p, cam = World.camera;
    if (!Hud.proj(S.dir, P[5])) return;
    const M = S.type ? CONFIG.missiles[S.type] : null, cone = (M ? M.cone : CONFIG.lock.idleCone) * Core.DEG;
    const R = Math.tan(cone) / Math.tan(cam.fov * Core.DEG / 2) * Hud.H / 2;
    const x = P[5].x, y = P[5].y, blink = Math.floor(Main.simTime * 6) % 2 === 0;
    const col = S.locked ? C.warn : S.noWpn ? C.caution : C.color;
    ctx.save();
    ctx.strokeStyle = col; ctx.fillStyle = col;
    if (!S.t) { ctx.globalAlpha = 0.35; ctx.setLineDash([6 * s, 6 * s]); }
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (S.t && M && !S.locked) {
      ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.arc(x, y, R + 5 * s, -Math.PI / 2, -Math.PI / 2 + S.prog * Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1.5 * s;
    }
    // 잡은 표적에 마름모 (LOCK이면 두껍게)
    if (S.t && Hud.projPt(Targets.aimPoint(S.t, Hud._b), P[4])) {
      const d = (S.locked ? 13 : 10) * s;
      ctx.lineWidth = (S.locked ? 2.5 : 1.5) * s;
      ctx.beginPath(); ctx.moveTo(P[4].x, P[4].y - d); ctx.lineTo(P[4].x + d, P[4].y); ctx.lineTo(P[4].x, P[4].y + d); ctx.lineTo(P[4].x - d, P[4].y); ctx.closePath(); ctx.stroke();
      ctx.lineWidth = 1.5 * s;
    }
    Hud.font(12, 700); ctx.textAlign = 'center';
    let txt = '';
    if (S.locked) txt = (blink ? 'LOCK  ' : '      ') + M.name + ' ' + Wep.count(p.jet, S.type);
    else if (S.noWpn) txt = 'NO WPN';
    else if (S.t && M) txt = M.name + ' ' + Wep.count(p.jet, S.type);
    if (Wep.dryT > 0 && !S.locked && !S.noWpn) { ctx.fillStyle = C.caution; txt = 'NO LOCK'; }
    ctx.fillText(txt, x, y + R + 18 * s);
    if (Wep.supMsg > 0) { ctx.fillStyle = C.caution; ctx.fillText(Wep.supWhy === 'WAIT' ? 'SUPPORT ' + Math.ceil(Wep.supCool) + 's' : 'SUPPORT: LOCK A SHIP', x, y + R + 34 * s); }
    // 날아가는 내 미사일 중 마지막 것의 남은 시간. 중거리(레이더 유도)는 가까워지면 스스로 표적을 잡는다 → PITBULL
    for (let i = Wep.flying.length - 1; i >= 0; i--) {
      const m = Wep.flying[i];
      if (m.owner !== 'player') continue;
      const t = Hud.tti(m);
      if (t < 0) continue;
      ctx.fillStyle = C.color; Hud.font(12, 600);
      ctx.fillText('TTI ' + Math.ceil(t) + (m.type === 'mr' && m.pos.distanceTo(m.aim) < CONFIG.missiles.mr.active ? '  PITBULL' : ''), x, y + R + (Wep.supMsg > 0 ? 50 : 34) * s);
      break;
    }
    ctx.restore();
  },

  /* ---------- 컴퍼스 (북쪽 = -Z) ---------- */
  compass: function (fwd) {
    const ctx = Hud.ctx, s = Hud.s, cx = Hud.W / 2, y = 38 * s, px = CONFIG.hud.compassPx * s, half = 34;
    const hd = ((Math.atan2(fwd.x, -fwd.z) / Core.DEG) % 360 + 360) % 360;
    ctx.save();
    ctx.beginPath(); ctx.rect(cx - half * px, y - 30 * s, half * px * 2, 44 * s); ctx.clip();
    Hud.font(12); ctx.textAlign = 'center';
    for (let d = Math.ceil((hd - half) / 5) * 5; d <= hd + half; d += 5) {
      const x = cx + (d - hd) * px, n = ((d % 360) + 360) % 360;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - (n % 10 === 0 ? 9 : 5) * s); ctx.stroke();
      if (n % 10 === 0) ctx.fillText(n % 90 === 0 ? 'NESW'[n / 90] : String(n).padStart(3, '0'), x, y - 13 * s);
    }
    // 조준 방향 (마우스 에임)
    if (Input.mode === 'aim') {
      let da = ((Input.aimAz / Core.DEG) % 360 + 360) % 360 - hd;
      da = ((da + 540) % 360) - 180;
      const x = cx + Core.clamp(da, -half, half) * px;
      ctx.beginPath(); ctx.moveTo(x, y + 3 * s); ctx.lineTo(x - 5 * s, y + 10 * s); ctx.lineTo(x + 5 * s, y + 10 * s); ctx.closePath(); ctx.stroke();
    }
    ctx.restore();
    // 지금 방향 상자
    Hud.box(cx, y + 22 * s, 46, 20, String(Math.round(hd) % 360).padStart(3, '0'), 14);
  },

  // 테두리 상자 + 가운데 글자
  box: function (cx, cy, w, h, txt, px, col) {
    const ctx = Hud.ctx, s = Hud.s;
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(4,12,8,0.45)'; ctx.fillRect(cx - w * s / 2, cy - h * s / 2, w * s, h * s);
    ctx.restore();
    if (col) { ctx.strokeStyle = col; ctx.fillStyle = col; }
    ctx.strokeRect(cx - w * s / 2, cy - h * s / 2, w * s, h * s);
    Hud.font(px, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(txt, cx, cy + 1);
    ctx.textBaseline = 'alphabetic';
    if (col) { ctx.strokeStyle = CONFIG.hud.color; ctx.fillStyle = CONFIG.hud.color; }
  },

  /* ---------- 속도(노트)·고도(피트) 테이프 ---------- */
  tapes: function (fs) {
    const ctx = Hud.ctx, s = Hud.s, cx = Hud.W / 2, cy = Hud.H / 2, half = 112 * s, off = 250 * s;
    const kt = fs.speed * 1.94384, ft = fs.alt * 3.28084, vs = fs.vel.y * 196.85;
    Hud.tape(cx - off, cy, half, kt, 1.4 * s, 10, 50, -1);
    Hud.tape(cx + off, cy, half, ft, 0.14 * s, 100, 500, 1);
    Hud.box(cx - off - 36 * s, cy, 62, 24, String(Math.round(kt)), 16);
    Hud.box(cx + off + 40 * s, cy, 70, 24, Math.round(ft).toLocaleString('en-US'), 16);
    Hud.font(13); ctx.textAlign = 'right';
    const lx = cx - off - 6 * s, rx = cx + off + 6 * s;
    ctx.fillText('KT', lx, cy - half - 8 * s);
    ctx.fillText('M ' + fs.mach.toFixed(2), lx, cy + half + 22 * s);
    const g = fs.gShow;
    ctx.fillStyle = g > 8 || g < -2 ? CONFIG.hud.warn : g > 6.5 ? CONFIG.hud.caution : CONFIG.hud.color;
    ctx.fillText('G ' + g.toFixed(1), lx, cy + half + 40 * s);
    ctx.fillStyle = CONFIG.hud.color;
    ctx.fillText('α ' + (fs.aoa / Core.DEG).toFixed(1) + '°', lx, cy + half + 58 * s);
    ctx.textAlign = 'left';
    ctx.fillText('FT', rx, cy - half - 8 * s);
    ctx.fillText('VS ' + (vs >= 0 ? '+' : '') + Math.round(vs / 10) * 10, rx, cy + half + 22 * s);
  },

  // 세로 눈금 테이프. side -1이면 숫자를 왼쪽, 1이면 오른쪽
  tape: function (x, cy, half, val, pxPer, minor, major, side) {
    const ctx = Hud.ctx, s = Hud.s;
    ctx.save();
    ctx.beginPath(); ctx.rect(x - 80 * s, cy - half, 160 * s, half * 2); ctx.clip();
    ctx.beginPath(); ctx.moveTo(x, cy - half); ctx.lineTo(x, cy + half); ctx.stroke();
    Hud.font(12); ctx.textAlign = side < 0 ? 'right' : 'left'; ctx.textBaseline = 'middle';
    const span = half / pxPer;
    for (let v = Math.ceil((val - span) / minor) * minor; v <= val + span; v += minor) {
      if (v < 0) continue;
      const y = cy - (v - val) * pxPer, big = v % major === 0;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + side * (big ? 9 : 5) * s, y); ctx.stroke();
      if (big && Math.abs(y - cy) > 16 * s) ctx.fillText(String(v), x + side * 13 * s, y);
    }
    ctx.restore();
  },

  /* ---------- 엔진: 스로틀·애프터버너 게이지·과열·에어브레이크·회피 기동 ---------- */
  engine: function (p) {
    const ctx = Hud.ctx, s = Hud.s, C = CONFIG.hud, fs = p.fs;
    const x = 26 * s, w = 150 * s, h = 7 * s;
    let y = Hud.H - 170 * s;
    const bar = (label, v, col, txt) => {
      Hud.font(12); ctx.textAlign = 'left'; ctx.fillStyle = col;
      ctx.fillText(label, x, y);
      ctx.textAlign = 'right'; ctx.fillText(txt, x + w + 52 * s, y);
      ctx.save(); ctx.shadowColor = 'transparent'; ctx.fillStyle = 'rgba(4,12,8,0.45)'; ctx.fillRect(x + 44 * s, y - h, w - 44 * s + 1, h); ctx.restore();
      ctx.fillStyle = col; ctx.fillRect(x + 44 * s, y - h, (w - 44 * s) * Core.clamp(v, 0, 1), h);
      ctx.strokeStyle = col; ctx.strokeRect(x + 44 * s, y - h, w - 44 * s, h);
      y += 20 * s;
    };
    const hp = p.hp / CONFIG.player.hp;
    bar('HULL', hp, hp < 0.35 ? C.warn : hp < 0.7 ? C.caution : C.color, Math.round(p.hp) + '');
    bar('THR', fs.ab ? 1 : fs.throttle, C.color, fs.ab ? 'AB' : Math.round(fs.throttle * 100) + '%');
    const blink = Math.floor(Main.simTime * 3) % 2 === 0;
    bar('AB', fs.abGauge, fs.abGauge < 0.2 ? C.caution : '#8fdcff', Math.round(fs.abGauge * 100) + '%');
    bar('HEAT', fs.heat, fs.overheat ? (blink ? C.warn : C.caution) : fs.heat > 0.75 ? C.caution : C.color, fs.overheat ? 'LOCK' : Math.round(fs.heat * 100) + '%');
    bar('GUN', Wep.heat, Wep.lock > 0 ? (blink ? C.warn : C.caution) : Wep.heat > 0.75 ? C.caution : C.color, Wep.lock > 0 ? 'LOCK ' + Math.ceil(Wep.lock) : Math.round(Wep.heat * 100) + '%');
    ctx.strokeStyle = C.color; ctx.fillStyle = C.color;
    Hud.font(12); ctx.textAlign = 'left';
    const m = Input.man;
    let ev = Input.manCool > 0 ? 'EVADE ' + Input.manCool.toFixed(1) : 'EVADE READY';
    if (m) ev = m.kind === 'cobra' ? 'COBRA' : m.kind === 'kulbit' ? 'KULBIT' : 'BARREL ROLL';
    if (Input.manCool <= 0 && !m) ev += fs.speed <= CONFIG.maneuver.cobraMaxSpeed ? ' · COBRA / KULBIT ' + CONFIG.maneuver.kulbitKey.replace('Key', '') : ' · ROLL';
    ctx.fillText(ev, x, y + 2 * s);
    let y2 = y + 20 * s;
    if (fs.brake > 0.5) { ctx.fillStyle = C.caution; ctx.fillText('AIRBRAKE', x, y2); ctx.fillStyle = C.color; y2 += 18 * s; }
    if (Input.tooFast > 0) { ctx.fillStyle = C.caution; ctx.fillText('KULBIT: TOO FAST (≤' + Math.round(CONFIG.maneuver.cobraMaxSpeed * 1.944) + ' KT)', x, y2); ctx.fillStyle = C.color; }
  },

  /* ---------- 무장창 그림 ---------- */
  weapons: function (p) {
    const ctx = Hud.ctx, s = Hud.s, C = CONFIG.hud, jet = p.jet;
    const k = 5.2 * s, cx = Hud.W / 2, cy = Hud.H - 72 * s;
    const X = (x) => cx + x * k, Y = (z) => cy + z * k;
    // 윤곽
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    const O = Hud.OUTLINE;
    for (let i = 0; i < O.length; i++) ctx[i ? 'lineTo' : 'moveTo'](X(O[i][0]), Y(O[i][1]));
    for (let i = O.length - 1; i >= 0; i--) ctx.lineTo(X(-O[i][0]), Y(O[i][1]));
    ctx.stroke();
    ctx.globalAlpha = 1;
    // 무장창 자리: 문이 열리면 노랗게 차오른다
    for (const key in Jet.BAYS) {
      const g = Jet.BAYS[key], o = jet.bays[key] ? jet.bays[key].open : 0;
      const x0 = X(g.x0), y0 = Y(g.z0), w = (g.x1 - g.x0) * k, h = (g.z1 - g.z0) * k;
      if (o > 0.02) { ctx.save(); ctx.globalAlpha = 0.25 + 0.5 * o; ctx.fillStyle = C.caution; ctx.fillRect(x0, y0, w, h); ctx.restore(); }
      ctx.strokeStyle = o > 0.02 ? C.caution : C.color; ctx.globalAlpha = 0.7; ctx.strokeRect(x0, y0, w, h); ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = C.color;
    // 미사일: 달려 있으면 채우고, 쏜 자리는 테두리만
    for (let i = 0; i < jet.slots.length; i++) {
      const sl = jet.slots[i], L = Jet.MISSILES[sl.type].len * k * 0.8, wd = Math.max(2, 0.45 * k);
      const x = X(sl.home.x) - wd / 2, y = Y(sl.home.z) - L / 2;
      if (sl.loaded) ctx.fillRect(x, y, wd, L); else { ctx.globalAlpha = 0.5; ctx.strokeRect(x, y, wd, L); ctx.globalAlpha = 1; }
    }
    let ext = 0, inn = 0;
    for (let i = 0; i < jet.slots.length; i++) if (jet.slots[i].loaded) { if (jet.slots[i].kind === 'ext') ext++; else inn++; }
    Hud.font(12); ctx.textAlign = 'center';
    ctx.fillStyle = ext ? C.caution : C.color;
    ctx.fillText(ext ? 'BEAST · EXT ' + ext + ' / INT ' + inn : 'STEALTH · INT ' + inn, cx, Hud.H - 8 * s);
    ctx.fillStyle = C.color;
  },

  /* ---------- 레이더 화면: 기수 위, 적 레이더(같은 높이)가 방향별로 나를 잡는 거리 ---------- */
  radar: function (p) {
    const ctx = Hud.ctx, s = Hud.s, C = CONFIG.hud, R = 86 * s;
    const cx = Hud.W - 26 * s - R, cy = Hud.H - 30 * s - R;
    const st = Radar.playerState(p), env = Radar.envelope(st, Hud.env.length, Hud.env);
    let mx = 0, far = 0;
    for (let i = 0; i < env.length; i++) mx = Math.max(mx, env[i]);
    const pos = p.fs.pos, fwd = Hud._b.set(0, 0, -1).applyQuaternion(p.fs.q);
    const hd = Math.atan2(fwd.x, -fwd.z), sh = Math.sin(hd), ch = Math.cos(hd);
    for (let i = 0; i < Targets.list.length; i++) if (Targets.list[i].alive) far = Math.max(far, Math.hypot(Targets.list[i].pos.x - pos.x, Targets.list[i].pos.z - pos.z));
    const S = CONFIG.radar.scopes;
    let scope = S[S.length - 1];
    for (let i = 0; i < S.length; i++) if (S[i] >= Math.max(mx, far) * 1.08) { scope = S[i]; break; }
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(4,12,8,0.42)';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 0.45;
    for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(cx, cy, R * i / 3, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
    ctx.globalAlpha = 1;
    // 탐지 범위: 이 선 안으로 적 레이더가 들어오면 나를 잡는다
    ctx.beginPath();
    for (let i = 0; i < env.length; i++) {
      const a = i * Math.PI * 2 / env.length, r = Math.min(1, env[i] / scope) * R;
      ctx[i ? 'lineTo' : 'moveTo'](cx + Math.sin(a) * r, cy - Math.cos(a) * r);
    }
    ctx.closePath();
    ctx.save(); ctx.shadowColor = 'transparent'; ctx.fillStyle = 'rgba(255,74,58,0.20)'; ctx.fill(); ctx.restore();
    ctx.strokeStyle = C.warn; ctx.stroke(); ctx.strokeStyle = C.color;
    // 표적: 기수 방향이 위. 드론은 동그라미, 배는 네모
    for (let i = 0; i < Targets.list.length; i++) {
      const t = Targets.list[i];
      if (!t.alive) continue;
      const dx = t.pos.x - pos.x, dz = t.pos.z - pos.z;
      const right = dx * ch + dz * sh, ahead = dx * sh - dz * ch;          // 기수 기준 오른쪽·앞
      const k = Math.min(1, Math.hypot(right, ahead) / scope) * R / Math.max(1, Math.hypot(right, ahead));
      const x = cx + right * k, y = cy - ahead * k;
      ctx.fillStyle = t.hp < t.hpMax * 0.5 ? C.caution : C.color;
      ctx.beginPath();
      if (t.kind === 'air') ctx.arc(x, y, 3 * s, 0, Math.PI * 2); else ctx.rect(x - (t.kind === 'big' ? 5 : 3.5) * s, y - 3 * s, (t.kind === 'big' ? 10 : 7) * s, 6 * s);
      ctx.fill();
    }
    ctx.fillStyle = C.color;
    // 내 기체
    ctx.beginPath(); ctx.moveTo(cx, cy - 6 * s); ctx.lineTo(cx - 4.5 * s, cy + 5 * s); ctx.lineTo(cx + 4.5 * s, cy + 5 * s); ctx.closePath(); ctx.fill();
    // 글자: 정면 RCS, 탐지 거리 (정면 / 가장 먼 방향)
    const fwdW = Hud._a.set(0, 0, -1).applyQuaternion(st.q), front = Radar.rcs(st.type, st.q, st.stores, st.bay, fwdW);
    Hud.font(11); ctx.textAlign = 'right';
    ctx.fillText('RADAR ' + (scope / 1000) + ' km', cx + R, cy - R - 34 * s);
    ctx.fillText('RCS ' + Hud.sig(front) + ' m²', cx + R, cy - R - 20 * s);
    ctx.fillStyle = C.warn;
    ctx.fillText('DETECT ' + (env[0] / 1000).toFixed(1) + ' / ' + (mx / 1000).toFixed(1) + ' km', cx + R, cy - R - 6 * s);
    ctx.fillStyle = C.color;
  },

  // 아주 작은 수도 읽기 좋게 (0.0001, 0.0035, 0.16 …)
  sig: function (v) {
    if (v >= 1) return v.toFixed(1);
    const d = Math.max(0, -Math.floor(Math.log10(v))) + 1;
    return v.toFixed(Math.min(6, d));
  },

  /* ---------- 경고 ---------- */
  warnings: function (fs) {
    const ctx = Hud.ctx, s = Hud.s, C = CONFIG.hud, cx = Hud.W / 2, blink = Math.floor(Main.simTime * 4) % 2 === 0;
    const list = [];
    const sink = -fs.vel.y;
    if (sink > 1 && fs.alt < 3000 && fs.alt / sink < C.pullUpTime + sink / C.pullUpSink) list.push(['PULL UP', C.warn, true]);
    if (fs.stallWarn) list.push([fs.stall ? 'STALL' : 'LOW SPEED', C.warn, fs.stall]);
    if (fs.overheat) list.push(['OVERHEAT', C.caution, false]);
    if (Wep.lock > 0) list.push(['GUN OVERHEAT', C.caution, false]);
    if (Hud.black > 0.35) list.push(['BLACKOUT', C.caution, false]);
    let y = Hud.H / 2 + 96 * s;
    ctx.textAlign = 'center';
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (w[2] && !blink) { y += 26 * s; continue; }
      Hud.box(cx, y, Math.max(116, w[0].length * 10), 22, w[0], 15, w[1]);
      y += 26 * s;
    }
  }
};
