/* ==========================================================================
 * 세계: 렌더러, 장면(scene), 카메라, 화면 크기 맞추기
 * ========================================================================== */
const World = {
  renderer: null,
  scene: null,
  camera: null,
  pixelRatio: 1,

  init: function () {
    const R = CONFIG.render;
    const renderer = new THREE.WebGLRenderer({ canvas: Core.$('game'), antialias: true, powerPreference: 'high-performance' });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    World.pixelRatio = Math.min(window.devicePixelRatio || 1, R.maxPixelRatio);
    renderer.setPixelRatio(World.pixelRatio);
    World.renderer = renderer;

    World.scene = new THREE.Scene();
    World.scene.background = new THREE.Color(0x8fb4d6);
    World.camera = new THREE.PerspectiveCamera(R.fov, 1, R.near, R.far);

    World.resize();
    window.addEventListener('resize', World.resize);
  },

  resize: function () {
    const w = window.innerWidth, h = window.innerHeight;
    World.renderer.setSize(w, h, false);
    World.camera.aspect = w / h;
    World.camera.updateProjectionMatrix();
  },

  render: function () {
    World.renderer.render(World.scene, World.camera);
  }
};
