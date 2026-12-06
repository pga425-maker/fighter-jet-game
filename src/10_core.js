/* ==========================================================================
 * 공용: CONFIG(게임의 모든 수치)와 작은 도구 함수(Core)
 * 수치를 바꿀 때는 여기만 고친다. 각 파일은 CONFIG.xxx로 읽는다.
 * ========================================================================== */
const CONFIG = {
  sim: {
    step: 1 / 120,        // 물리는 1/120초씩 고정 간격으로 계산한다 (프레임이 흔들려도 비행이 똑같이 움직이게)
    maxSteps: 12,         // 한 프레임에 따라잡는 최대 계산 횟수 (렉이 길면 그만큼 시간을 버린다)
    maxFrameDt: 0.25      // 탭을 잠깐 떠났다 와도 0.25초 넘게 한 번에 진행하지 않는다
  },
  render: {
    fpsCap: 60,           // 60fps 상한 (144Hz 모니터에서도 60번만 그린다)
    maxPixelRatio: 1.5,   // 해상도 상한
    fov: 62,              // 기본 시야각 (도)
    near: 0.5,
    far: 200000,          // 200km까지 그린다 (높이 날 때 수평선까지 바다가 보이게)
    // 그래픽 설정: 'auto'(처음엔 높음, 느리면 알아서 저사양으로) / 'high' / 'low'
    quality: 'auto',
    // 저사양 모드: 그리는 해상도를 낮추고(화면 크기는 그대로), 바다 격자·잔물결·폭발 파티클 수를 줄인다
    // 구름은 CONFIG.clouds.lowCount만큼만 그리고 결 무늬를 뺀다
    low: { maxPixelRatio: 0.8, hudPixelRatio: 1, seaRings: 96, seaSegments: 160, ripples: 6, particles: 0.5 },
    // 자동: 켜고 after초가 지난 뒤, window초 동안 평균이 minFps보다 낮으면 저사양으로 바꾼다 (다시 높이지는 않는다)
    autoLow: { after: 4, window: 3, minFps: 45 }
  },

  // 시간대: 색은 모두 선형 RGB(0~1, 1보다 크면 더 밝게). sun은 [방위각°, 고도°]
  // hor0/hor1: 해 반대쪽/해 쪽 수평선, mid0/mid1: 중간 높이, zen: 천정, glow: 해 주변 번짐, disc: 해(달) 원반
  // light: 햇빛 [r,g,b,세기], hemi: 하늘빛 [위 r,g,b, 아래 r,g,b, 세기], fog: [r,g,b,농도], water: 바다 속 색
  // cloud: 구름 [해 받는 면 r,g,b, 그늘 r,g,b]
  env: {
    start: 'sunset',
    presets: {
      day: { label: '주간', sun: [200, 52], light: [1.0, 0.96, 0.90, 3.0], hemi: [0.60, 0.72, 0.95, 0.08, 0.16, 0.20, 1.1], exposure: 0.82,
        fog: [0.70, 0.78, 0.88, 0.000045], hor0: [0.60, 0.72, 0.86], hor1: [0.72, 0.80, 0.90], mid0: [0.26, 0.48, 0.84], mid1: [0.32, 0.53, 0.85],
        zen: [0.09, 0.26, 0.68], glow: [0.55, 0.52, 0.45], disc: [1.0, 0.97, 0.90], sunCol: [3.4, 3.2, 2.9], stars: 0, water: [0.020, 0.075, 0.110], cloud: [1.55, 1.50, 1.42, 0.40, 0.46, 0.58] },
      sunset: { label: '노을', sun: [250, 7], light: [1.0, 0.72, 0.48, 2.6], hemi: [0.52, 0.60, 0.86, 0.05, 0.10, 0.14, 0.95], exposure: 0.92,
        fog: [0.62, 0.60, 0.62, 0.000050], hor0: [0.40, 0.46, 0.64], hor1: [1.70, 0.74, 0.30], mid0: [0.15, 0.27, 0.56], mid1: [0.72, 0.46, 0.40],
        zen: [0.05, 0.13, 0.38], glow: [1.45, 0.62, 0.20], disc: [1.0, 0.78, 0.50], sunCol: [3.4, 2.2, 1.2], stars: 0, water: [0.016, 0.040, 0.065], cloud: [1.75, 0.98, 0.55, 0.26, 0.24, 0.34] },
      night: { label: '야간', sun: [120, 28], light: [0.55, 0.65, 0.90, 0.6], hemi: [0.12, 0.16, 0.28, 0.01, 0.02, 0.04, 0.5], exposure: 1.05,
        fog: [0.05, 0.07, 0.11, 0.000055], hor0: [0.035, 0.05, 0.09], hor1: [0.07, 0.08, 0.13], mid0: [0.015, 0.025, 0.06], mid1: [0.03, 0.04, 0.08],
        zen: [0.004, 0.008, 0.025], glow: [0.22, 0.27, 0.40], disc: [0.85, 0.92, 1.10], sunCol: [0.9, 1.0, 1.3], stars: 1, water: [0.004, 0.009, 0.016], cloud: [0.16, 0.19, 0.27, 0.030, 0.037, 0.060] }
    }
  },

  // 바다: 카메라를 따라다니는 원형 격자 (가까운 곳은 촘촘, 멀수록 성김)
  sea: {
    radius: 150000,       // 바다를 그리는 반지름 (m). 6km 높이에서도 실제 수평선 근처까지 닿는다. 이 바깥은 안개·하늘이 이어 준다
    rings: 160,           // 동심원 개수
    segments: 256,        // 한 바퀴를 나누는 수
    spread: 8.0,          // 클수록 가운데에 격자가 몰린다
    gravity: 9.8,         // 파도 진행 속도를 정함 (깊은 바다 분산 관계)
    // 큰 너울: 격자가 실제로 출렁인다. length 파장(m), amp 높이(m), dir 진행 방향(°)
    swell: [
      { length: 140, amp: 0.9, dir: 20 },
      { length: 92, amp: 0.55, dir: -28 },
      { length: 61, amp: 0.32, dir: 64 }
    ],
    swellFade: [250, 1100], // 이 거리(m) 사이에서 너울 출렁임이 사라진다 (먼 곳은 격자가 성겨서)
    // 잔물결: 화면에서 빛 반사만 바꾼다 (격자는 안 움직임)
    ripple: [
      { length: 900, amp: 4.0, dir: 47 },     // 아주 긴 물결: 높이 날 때 바다 무늬가 된다
      { length: 420, amp: 2.0, dir: -22 },
      { length: 210, amp: 1.0, dir: 80 },
      { length: 31, amp: 0.20, dir: 8 },
      { length: 19, amp: 0.12, dir: -40 },
      { length: 12, amp: 0.075, dir: 75 },
      { length: 7.3, amp: 0.045, dir: -12 },
      { length: 4.6, amp: 0.028, dir: 33 },
      { length: 2.9, amp: 0.017, dir: -66 },
      { length: 1.8, amp: 0.011, dir: 52 },
      { length: 1.1, amp: 0.007, dir: -3 }
    ],
    rippleFade: 45,       // 잔물결은 (파장 × 이 값) 거리쯤에서 사라진다 (먼 곳 반짝임 깜빡거림 방지)
    sunSpec: [1100, 70]   // 햇빛 반사 날카로움 [가까이, 멀리]. 멀수록 넓게 퍼져 '햇빛 길'이 생긴다
  },

  // 연습 표적 (Phase 2). 거리 m, 속도 m/s
  targets: {
    drones: 3, droneMax: 6,         // 첫 무리 드론 수, 무리마다 1대씩 늘어 최대
    droneDist: [3000, 7000],        // 내 기체에서 떨어진 거리
    droneAlt: [500, 2600],
    droneSpeed: [170, 230],
    droneTurnR: [2600, 4500],       // 선회 반지름 (경사각 약 40~60°)
    ships: 2, shipDist: [6000, 11000], shipSpeed: 9,
    bigDist: [11000, 15000], bigSpeed: 7,
    sinkTime: 16,                   // 격침된 배가 다 가라앉는 시간 (초)
    waveDelay: 5,                   // 무리를 다 잡고 다음 무리까지 (초)
    bodyR: 4                        // 내 기체가 표적에 부딪혔다고 보는 크기 (m)
  },

  // 구름층: 뭉게구름 무리. 거리·크기 단위는 m
  clouds: {
    seed: 4242,           // 같은 씨앗이면 늘 같은 하늘
    period: 40000,        // 구름 배치가 이 크기(m)로 반복된다 (카메라 둘레로 감아서 끝이 없다)
    count: 130,           // 반복 칸 안의 구름 무리 수
    lowCount: 70,         // 저사양 모드에서 그리는 무리 수
    base: [1300, 1700],   // 구름 밑면 높이 (m)
    width: [800, 2400],   // 무리 너비 (m)
    tall: [0.38, 0.62],   // 높이 = 너비 × 이 비율
    puffEvery: 140,       // 너비 몇 m마다 퍼프 하나
    puffs: [8, 18],       // 무리 하나의 퍼프 수 범위
    opacity: 0.9,
    nearFade: [0.35, 0.95],  // 카메라가 퍼프 반지름의 이 배수 사이로 들어오면 옅어진다 (구름 속)
    farFade: [0.36, 0.46],   // 반복 칸 크기의 이 비율 거리에서 사라진다 (반복 경계 숨기기)
    wind: [6, 2],         // 바람 (m/s, x·z): 구름이 천천히 흐른다
    resort: 40,           // 카메라가 이만큼(m) 움직이면 퍼프를 거리순으로 다시 늘어놓는다
    insideMax: 0.82       // 구름 한가운데서 화면을 덮는 정도
  },

  // 비행 물리 (단위: kg, m, s, N). 조종간 → 원하는 G → 필요한 받음각 → 기수 회전 → 양력이 진로를 꺾는다
  flight: {
    mass: 24000,          // 무장 포함 무게
    wingArea: 78,         // 날개 면적 (m²)
    clAlpha: 4.2,         // 받음각 1라디안당 양력계수
    alphaLimit: 20,       // 조종 컴퓨터가 허용하는 최대 받음각 (°)
    alphaStall: 26,       // 이 각을 넘으면 양력이 무너진다 (°)
    cd0: 0.024,           // 기본 항력계수
    kInduced: 0.12,       // 양력을 만들 때 생기는 항력 (많이 당길수록 속도가 빨리 준다)
    cdBrake: 0.09,        // 에어브레이크를 다 폈을 때 더하는 항력
    cdStore: 0.0012,      // 외부 파일론 미사일 1발당 더하는 항력 (8발이면 꽤 느려진다)
    waveDrag: 0.030,      // 음속 근처(마하 0.8~1.05)에서 늘어나는 항력. 저고도에서 음속을 넘기 어렵게 만든다
    thrustMil: 200000,    // 애프터버너 없이 최대 추력 (N, 해수면)
    thrustAB: 330000,     // 애프터버너 최대 추력
    idle: 0.06,           // 스로틀 0일 때 추력 비율
    spool: 1.1,           // 엔진 추력이 목표까지 따라가는 시간 (초)
    abSpool: 0.3,         // 애프터버너가 켜지고 꺼지는 시간
    throttleRate: 0.55,   // W/S를 누르고 있을 때 1초에 바뀌는 스로틀 양
    gMax: 9,              // 최대 G (당김)
    gMin: -3,             // 최소 G (밈)
    pitchRateMax: 0.62,   // 최대 기수 회전 속도 (rad/s, 약 36°/s)
    rollRateMax: 4.2,     // 최대 롤 속도 (rad/s, 약 240°/s)
    yawRateMax: 0.32,     // 최대 요 속도 (rad/s)
    qRef: 14000,          // 이 동압(약 150m/s, 해수면)부터 조종면이 제대로 듣는다
    alphaGain: 6.0,       // 받음각 오차를 기수 회전으로 바꾸는 세기
    pitchResp: 6, rollResp: 7, yawResp: 3,   // 조종 반응 빠르기
    sideslipDamp: 2.5,    // 옆미끄러짐을 자동으로 바로잡는 세기
    sideForce: 1.6,       // 옆미끄러짐에 맞서는 옆힘 계수
    cdPost: 1.3,          // 실속각을 넘은 큰 받음각에서 기체가 판처럼 공기를 막는 항력 (코브라 기동 때 속도가 확 준다)
    crashY: 2.0,          // 이 높이 아래로 내려가면 바다에 충돌
    // 애프터버너 게이지 (A 방식): 쓰면 줄고 끄면 다시 찬다. 계속 쓰면 과열로 잠깐 못 쓴다
    ab: { duration: 12, regen: 18, regenDelay: 1.0, heatRate: 1 / 9, coolRate: 1 / 5, unlock: 0.4 },
    // 날개 끝 베이퍼: 이 G부터 생기기 시작해서 +3G에서 가장 진하다
    vaporG: 4.5
  },

  // 조작 (PC: 키보드 + 마우스)
  input: {
    mode: 'aim',          // 'aim' 마우스 에임: 커서 쪽으로 기체가 알아서 돈다 / 'direct' 마우스 직접 조종: 마우스가 조종간
    aimSens: 0.0016,      // 마우스 에임: 마우스 1px당 조준 방향이 도는 각 (rad)
    aimMaxEl: 86,         // 조준 방향 최대 위아래 각 (°). 바로 위·아래는 방향이 정해지지 않아서 막는다
    directSens: 0.0035,   // 직접 조종: 마우스 1px당 조종간이 움직이는 양 (-1~1)
    directCenter: 1.5,    // 직접 조종: 마우스를 멈추면 조종간이 가운데로 돌아오는 빠르기
    invertY: false,       // true면 마우스를 위로 밀 때 기수가 내려간다 (비행 시뮬레이션 방식)
    brakeDelay: 0.15,     // 스로틀 0에서 S를 이 시간(초)보다 오래 누르면 에어브레이크
    // 마우스 에임 자동 조종: 조준 방향과 기수의 차이 → 조종간
    ap: { pitchGain: 3.2, pitchDamp: 0.45, rollGain: 2.6, rollDamp: 0.3, yawGain: 2.0,
      turnK: 1.4,      // 가까울 때: 옆 오차 1rad당 원하는 선회 속도 (rad/s)
      climbK: 1.4,     // 가까울 때: 위아래 오차 1rad당 원하는 상승 각속도 (rad/s)
      maxBank: 80,     // 가까울 때 최대 경사각 (°)
      farOut: 30, farIn: 16,       // 조준이 30°보다 벌어지면 크게 돌기, 16° 안으로 들어오면 가까울 때 방식
      switchRate: 8,               // 두 방식이 바뀔 때 넘어가는 빠르기
      pushZone: 22 }               // 이 각 안쪽 아래 목표는 뒤집지 않고 밀어서 내린다
  },

  // Space 특수 회피 기동: 느리면 코브라, 빠르면 배럴롤
  maneuver: {
    cooldown: 3.0,        // 다시 쓰기까지 (초)
    cobraMaxSpeed: 150,   // 이 속도(m/s, 약 290노트) 이하면 코브라. 더 빠르면 기체가 버티지 못해 배럴롤로 한다
    cobraUp: 2.4,         // 코브라: 기수를 드는 빠르기 (rad/s)
    cobraPeak: 85,        // 코브라: 받음각이 이 각(°)에 닿으면 기수를 내린다
    cobraDown: 1.9,       // 코브라: 기수를 내리는 빠르기 (rad/s)
    cobraEnd: 14,         // 코브라: 받음각이 이 각 아래로 내려오면 끝
    rollTime: 1.6,        // 배럴롤 시간 (초)
    rollPull: 0.42,       // 배럴롤 중 당기는 정도 (조종간)
    // 쿨비트: 그 자리에서 뒤로 한 바퀴 공중제비 (추력 방향을 바꾸는 엔진이 있어야 하는 기동). 코브라처럼 느릴 때만
    kulbitKey: 'KeyT',    // 쿨비트 키 (나중에 바꿀 수 있게 여기서 정한다)
    kulbitRate: 2.7,      // 기수를 도는 빠르기 (rad/s, 약 155°/s)
    kulbitEnd: 25,        // 뒤집혀 거꾸로 간 뒤(받음각 150° 넘음) 기수가 진로와 이 각(°) 안으로 돌아오면 끝내고 보통 조종으로
    kulbitMaxTime: 4,     // 이 시간(초)이 지나면 다 못 돌아도 끝낸다
    // 큰 받음각 기동(코브라·쿨비트)을 시작할 때 기체 둘레에 터지는 하얀 수증기
    vaporBurst: { time: 0.55, perStep: 3, minSpeed: 70 }   // time: 시작부터 몇 초 동안, perStep: 계산 한 번에 몇 개
  },

  // 20mm 기관총 (좌우 날개 뿌리 앞쪽에 1정씩, 번갈아 쏜다)
  // 실제 M61A2: 분당 약 6,000발(초당 100발), 탄속 1,050m/s(PGU-28/B), F-22는 480발(약 5초)을 싣는다
  // 게임은 탄 무제한 대신 과열이 있고, 계산하는 탄 수를 줄인 대신 한 발의 피해를 키웠다
  gun: {
    rate: 60,             // 계산하는 탄 수 (초당, 두 정 합계)
    speed: 1050,          // 탄속 (m/s, 실제값). 기체 속도에 더해진다
    life: 2.4,            // 탄이 날아가는 시간 (초) → 약 2.5km
    damage: 8,            // 한 발 피해 (드론 체력 60 → 8발)
    tracerEvery: 5,       // 이 발수마다 예광탄 1발
    spread: 0.003,        // 흩어짐 (rad, 600m에서 약 2m)
    converge: 600,        // 좌우 탄줄이 기수 방향 이 거리(m)에서 만난다
    heatTime: 8,          // 계속 쏘면 이 시간(초) 뒤 과열
    coolTime: 5,          // 손을 떼면 다 찬 열이 이 시간(초)에 식는다
    lockTime: 4,          // 과열되면 이 시간(초) 동안 못 쏜다
    range: 2200,          // 리드 조준원을 띄우는 거리 (m)
    leadCone: 40,         // 기수에서 이 각(°) 안의 표적에만 리드 조준원을 띄운다
    tracerLen: 45,        // 예광탄 줄 길이 (m)
    tracerWidth: 0.5      // 예광탄 굵기 (m). 멀어도 약 2px보다 가늘어지지 않는다
  },

  // 미사일 (게임 밸런스용 수치. 실제 무기 성능을 옮긴 값이 아니다)
  // target: 'air' 드론 / 'ship' 표적함 / 'big' 대형 표적함, range: 쏠 수 있는 거리 [최소, 최대] (m)
  // speed: 최고 속도 (m/s), accel: 엔진이 붙는 동안 가속 (m/s²), burn: 엔진 시간 (초. 그 뒤는 coast로 느려진다), life: 최대 비행 시간
  // maxG: 꺾는 힘 한계, nav: 비례항법 세기 (클수록 앞질러 꺾는다), lockTime: 락온 걸리는 시간, cone: 락온 원 반지름 (°)
  // dmg: 직접 맞으면 피해, fuze: 근접 신관 반경 (m. 이 안으로 스쳐 지나가면 저절로 터지고 피해는 proxMul배), blast: 폭발 크기
  // store: 외부 파일론에 달렸을 때 항력·레이더 반사 배율, skim: 바다 위를 나는 높이 (m. 없으면 공대공)
  missiles: {
    sr: { name: 'SRM', target: 'air', range: [400, 4000], speed: 850, accel: 420, burn: 3, coast: 25, life: 8, maxG: 40, nav: 4, lockTime: 0.8, cone: 12, dmg: 100, fuze: 10, blast: 0.55, store: 0.7 },
    mr: { name: 'MRM', target: 'air', range: [1000, 15000], speed: 1000, accel: 320, burn: 6, coast: 25, life: 25, maxG: 30, nav: 4, lockTime: 1.5, cone: 8, dmg: 100, fuze: 12, blast: 0.65, store: 1.0, active: 6000 },   // active: 스스로 표적을 잡는 거리 (HUD PITBULL)
    as: { name: 'ASM', target: 'ship', range: [1000, 20000], speed: 280, accel: 90, burn: 999, coast: 0, life: 110, maxG: 12, nav: 3.5, lockTime: 2.0, cone: 8, dmg: 600, fuze: 14, blast: 1.3, store: 1.3, skim: 12 },
    hs: { name: 'HASM', target: 'big', range: [1000, 25000], speed: 260, accel: 80, burn: 999, coast: 0, life: 130, maxG: 10, nav: 3.5, lockTime: 2.5, cone: 6, dmg: 1600, fuze: 18, blast: 1.8, store: 1.8, skim: 10 },
    tlam: { name: 'TLAM', target: 'ship', range: [0, 99999], speed: 300, accel: 0, burn: 999, coast: 0, life: 80, maxG: 8, nav: 3.5, lockTime: 0, cone: 0, dmg: 3000, fuze: 20, blast: 2.4, store: 0, skim: 15,
      popup: 1800, popAlt: 120, dive: 650 }      // 토마호크: 1.8km 앞에서 120m로 솟았다가 650m 앞에서 내리꽂는다
  },
  // 표적 종류마다 고르는 순서 (앞이 없거나 사거리 밖이면 다음 것으로 대신 쓴다)
  missilePick: { air: ['sr', 'mr'], ship: ['as', 'hs'], big: ['hs', 'as'] },
  proxMul: 0.6,           // 근접 폭발 피해 = 직접 맞을 때의 60% (내 기체도 똑같이 받는다)

  // 자동 락온: 락온 원 안에 표적이 lockTime 동안 머물면 LOCK. 우클릭/R로 쏜다
  lock: {
    idleCone: 10,         // 표적이 없을 때 그리는 원 반지름 (°)
    edge: 1.3,            // 표적이 원 반지름의 이 배수 안에 오면 원이 표적 쪽으로 미끄러져 붙는다 (시커 언케이지)
    slew: 7,              // 원이 표적으로 미끄러지는 빠르기
    lose: 2.0,            // 표적이 기수에서 원 반지름의 이 배수보다 벌어지면 풀린다
    refire: 0.35,         // 연달아 쏠 때 최소 간격 (초)
    arm: 0.6              // 쏜 뒤 이 시간(초)이 지나야 신관이 켜진다 (내 기체 옆에서 터지지 않게)
  },

  // 토마호크 지원 사격 (V): LOCK한 배 표적에 아군 함정이 쏜다. 수평선 너머 dist(m)에서 해면을 따라 날아온다
  support: { cooldown: 40, dist: 9000 },

  // 내 기체
  player: { hp: 100, bodyR: 5 },   // bodyR: 미사일 신관이 재는 내 기체 크기 (m)

  camera: {
    dist: 24, height: 4.6, // 3인칭: 기체 뒤 거리, 위 높이 (m)
    lookAhead: 80,        // 3인칭: 조준 방향으로 이만큼 앞을 본다 (기체가 화면 조금 아래에 온다)
    lag: 10,              // 카메라가 기체를 따라가는 빠르기 (클수록 딱 붙는다)
    turnLag: 7,           // 카메라 방향이 따라 도는 빠르기
    cockpit: [0, 1.0, -5.2],  // 콕핏 시점: 조종사 눈 위치 (몸체 좌표, 캐노피 안)
    fovAB: 9,             // 애프터버너를 켜면 시야각이 이만큼(°) 넓어진다 (속도감)
    fovSpeed: 4,          // 빠를수록 시야각이 조금 넓어진다 (마하 1에서 이만큼)
    shakeAB: 0.0026, shakeG: 0.0045, shakeStall: 0.007, shakeGun: 0.0011,  // 화면 흔들림 세기 (rad)
    // 폭발 충격파: 거리 ÷ 음속 뒤에 도착한다. 세기 = shakeBlast × 크기 × (60m ÷ 거리)^1.4, 최대 blastMax
    sound: 343, shakeBlast: 0.012, blastMax: 0.03, blastDecay: 5,
    // 미사일 시점: 미사일 뒤 거리·위 높이·옆(m) (불꽃에 가리지 않게 살짝 위·옆), 터진 뒤 폭발을 보여 주는 시간(초)
    mslDist: 10, mslHeight: 2.6, mslSide: 1.6, mslHold: 1.5
  },

  crash: { respawn: 3.5 }, // 추락 뒤 다시 시작까지 (초)

  // 레이더 반사 면적(RCS)과 탐지 거리
  // 스텔스기 RCS는 공식 공개값이 없다 (기밀). 아래는 널리 인용되는 추정치를 게임에 맞게 고른 값
  // 탐지 거리 = refRange × (RCS / refRCS)^(1/4)  ← 레이더 방정식: 받는 신호는 RCS에 비례하고 거리의 4제곱에 반비례
  radar: {
    refRCS: 5,            // 기준 표적: 일반 전투기 5㎡ (게임 가정)
    refRange: 150000,     // 적 전투기 레이더가 기준 표적을 잡는 거리 150km (게임 가정)
    // 방향별 RCS (㎡): front 정면, side 옆, top 위·아래, rear 뒤. 그 사이 방향은 로그로 섞는다
    types: {
      jet: { front: 0.0001, side: 0.003, top: 0.006, rear: 0.0008 },     // 우리 전투기 (F-22 추정치 0.0001㎡ 기준)
      bomber: { front: 0.01, side: 0.05, top: 0.4, rear: 0.03 }          // B-2 (추정치 0.0001~0.1㎡로 엇갈림. 0.01㎡로 정함)
    },
    store: 0.02,          // 외부 파일론 미사일 1발 (스텔스가 아니라 방향과 상관없이 더해진다)
    bayOpen: 0.5,         // 무장창·폭탄창 문이 다 열렸을 때 더해진다
    scopes: [20000, 40000, 80000, 160000]   // 레이더 화면 반지름 단계 (m). 탐지 범위가 들어가는 가장 작은 단계로 자동으로 바뀐다
  },

  // 전술 HUD
  hud: {
    color: '#9dffb0', warn: '#ff4a3a', caution: '#ffd25a',
    ladderSpan: 30,       // 피치 래더: 기수 위아래로 이 각(°)까지 그린다
    compassPx: 6,         // 컴퍼스: 1°당 픽셀
    gTol: 6.5,            // 이 G를 넘게 오래 버티면 시야가 좁아지며 어두워진다 (블랙아웃)
    gTolNeg: -2,          // 이 G보다 낮으면 붉게 물든다 (레드아웃)
    gRate: 0.08,          // 블랙아웃이 차오르는 빠르기 (초과 G 1당 1초에). 9G면 약 5초, 7.5G면 약 12초에 다 찬다
    gRecover: 0.45,       // 풀리는 빠르기 (1초에)
    pullUpTime: 6,        // 이 시간(초) 안에 바다에 닿을 것 같으면 PULL UP
    pullUpSink: 30        // 내려가는 속도(m/s)가 이만큼 빠를 때마다 1초 더 일찍 경고한다 (빨리 떨어질수록 빼는 데 오래 걸린다)
  }
};

const Core = {
  $: function (id) { return document.getElementById(id); },
  clamp: function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
  lerp: function (a, b, t) { return a + (b - a) * t; },
  // 프레임 수와 상관없이 같은 속도로 목표값에 다가간다 (rate가 클수록 빠름)
  damp: function (a, b, rate, dt) { return a + (b - a) * (1 - Math.exp(-rate * dt)); },
  // 0~1 사이를 부드럽게 (e0 이하 0, e1 이상 1)
  smooth: function (e0, e1, v) { const t = Core.clamp((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); },
  rnd: Math.random,
  DEG: Math.PI / 180,

  // 게임을 더 진행할 수 없을 때 보여 주는 화면
  fatal: function (msg) {
    Core.$('fatal-msg').textContent = msg;
    Core.$('fatal').classList.remove('off');
  }
};
