/* ==========================================================================
 * 레이더: 내 기체의 레이더 반사 면적(RCS)과 적 레이더에 잡히는 거리를 매 순간 계산한다
 * - 방향: 정면이 가장 작고, 옆·위아래·뒤는 커진다 (보는 방향을 몸체 기준으로 바꿔 로그로 섞는다)
 * - 외부 파일론 미사일: 1발마다 더해진다 (스텔스 모드 0발 vs 비스트 모드 8발)
 * - 무장창·폭탄창: 문이 열린 정도만큼 더해진다
 * 탐지 거리 = refRange × (RCS / refRCS)^(1/4)   (레이더 방정식)
 * 적 AI(Phase 3)도 이 함수로 나를 잡을 수 있는지 판단한다
 * ========================================================================== */
const Radar = {
  _qi: new THREE.Quaternion(), _d: new THREE.Vector3(), _f: new THREE.Vector3(), _e: new THREE.Vector3(),

  // 기체 하나의 지금 상태: type('jet'|'bomber'), q(방향), stores(외부 미사일 수), bay(문 열림 0~1)
  // dirWorld: 기체에서 레이더 쪽으로 가는 방향 (단위 벡터)
  rcs: function (type, q, stores, bay, dirWorld) {
    const R = CONFIG.radar, T = R.types[type];
    const d = Radar._d.copy(dirWorld).applyQuaternion(Radar._qi.copy(q).invert());   // 몸체 기준 (기수 -Z)
    const zz = d.z * d.z, xx = d.x * d.x, yy = d.y * d.y;
    const logS = zz * Math.log(d.z < 0 ? T.front : T.rear) + xx * Math.log(T.side) + yy * Math.log(T.top);
    return Math.exp(logS) + R.store * stores + R.bayOpen * bay;
  },

  range: function (sigma) {
    const R = CONFIG.radar;
    return R.refRange * Math.pow(sigma / R.refRCS, 0.25);
  },

  // 플레이어 상태 묶음: 외부 미사일 수, 가장 많이 열린 무장창 문
  playerState: function (p) {
    let bay = 0;
    for (const k in p.jet.bays) bay = Math.max(bay, p.jet.bays[k].open);
    return { type: 'jet', q: p.fs.q, stores: p.fs.stores, bay: bay };
  },

  // 수평 방향 n개로 나눠 각 방향 레이더(같은 높이)가 나를 잡는 거리. 결과[i]는 기수 기준 시계 방향 (360/n)·i°
  envelope: function (st, n, out) {
    const fw = Radar._f.set(0, 0, -1).applyQuaternion(st.q);
    const az = Math.atan2(fw.x, -fw.z), dir = Radar._e;
    for (let i = 0; i < n; i++) {
      const a = az + i * Math.PI * 2 / n;
      dir.set(Math.sin(a), 0, -Math.cos(a));
      out[i] = Radar.range(Radar.rcs(st.type, st.q, st.stores, st.bay, dir));
    }
    return out;
  }
};
