import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type BurstShape =
  | 'chrysanthemum'
  | 'willow'
  | 'ring'
  | 'peony'
  | 'palm'
  | 'spiral';

export interface FireworksCallbacks {
  onLaunch?: (pan: number, scale: number) => void;
  onBurst?: (pan: number, scale: number, shape: BurstShape) => void;
}

export interface FireworksController {
  triggerRevealExplosion: () => void;
  launchSalvo: (count?: number) => void;
  launchAtNormalizedPoint: (nx: number, ny: number) => void;
  setPointerTarget: (nx: number, ny: number) => void;
  setCelebrationMode: (celebrating: boolean) => void;
  dispose: () => void;
}

// Reusable module-scope math helpers (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _color = new THREE.Color();

// Tuned for ultra-smooth 60 FPS across desktop, laptop, and mobile GPUs
const MAX_SPARKS = 2400;
const TRAIL_SEGMENTS = 4; // Head + 3 trailing echoes => crisp glowing streaks at 3.4x lower GPU cost
const TOTAL_TRAIL_VERTICES = MAX_SPARKS * TRAIL_SEGMENTS;
const MAX_ROCKETS = 12;
const CONFETTI_COUNT = 100;
const DUST_COUNT = 140;
const STAR_COUNT = 220;
const RING_COUNT = 4;

const PALETTES: ReadonlyArray<[number, number, number]> = [
  [0xfff8dc, 0xffd76a, 0xc98a1f], // Champagne 24k Gold
  [0xfff2c2, 0xf2b949, 0xa85f14], // Imperial Amber Gold
  [0xfff5e4, 0xf4c88c, 0xb87638], // Rose Champagne
  [0xffffff, 0xfce18a, 0xd49c2a], // White-Hot Platinum Gold
  [0xfff0b3, 0xeeb422, 0x995810], // Burnished Sovereign Gold
];

const SHAPES: ReadonlyArray<BurstShape> = [
  'chrysanthemum',
  'willow',
  'ring',
  'peony',
  'palm',
  'spiral',
];

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createSparkShaderMaterial(pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aColor;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vColor;

      void main() {
        // Early clip inactive vertices so the GPU never rasterizes dead sparks
        if (aAlpha <= 0.008) {
          vAlpha = 0.0;
          gl_PointSize = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vAlpha = aAlpha;
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(-mvPosition.z, 1.0);
        gl_PointSize = clamp(aSize * uPixelRatio * (150.0 / dist), 1.0, 24.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d2 = dot(uv, uv);
        if (d2 > 0.25) discard;

        // Cheap, crisp incandescent core + golden halo without expensive pow/exp calls
        float edge = max(0.0, 1.0 - d2 * 4.0);
        float halo = edge * edge;
        float core = halo * halo;
        float intensity = core * 1.35 + halo * 0.62;
        vec3 hotColor = mix(vColor, vec3(1.0, 0.98, 0.88), core * 0.72);
        gl_FragColor = vec4(hotColor * intensity, vAlpha * (core * 0.95 + halo * 0.65));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function createBokehDustShader(pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vColor;

      void main() {
        vColor = aColor;
        vec3 p = position;
        p.y += sin(uTime * aSpeed + aPhase) * 0.85;
        p.x += cos(uTime * aSpeed * 0.7 + aPhase * 1.3) * 0.55;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        float dist = max(-mvPosition.z, 2.0);
        gl_PointSize = clamp(aSize * uPixelRatio * (155.0 / dist), 1.0, 26.0);
        vAlpha = 0.52 + 0.48 * sin(uTime * (aSpeed * 2.0) + aPhase * 3.1);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d2 = dot(uv, uv);
        if (d2 > 0.25) discard;
        float soft = max(0.0, 1.0 - d2 * 4.0);
        soft *= soft;
        gl_FragColor = vec4(vColor * soft, vAlpha * soft * 0.42);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function createStarShader(pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(-mvPosition.z, 5.0);
        gl_PointSize = clamp(aSize * uPixelRatio * (135.0 / dist), 0.7, 3.6);
        vAlpha = 0.28 + 0.72 * (0.5 + 0.5 * sin(uTime * 1.4 + aPhase));
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d2 = dot(uv, uv);
        if (d2 > 0.25) discard;
        float glow = max(0.0, 1.0 - d2 * 4.0);
        glow *= glow;
        gl_FragColor = vec4(vec3(1.0, 0.96, 0.84), vAlpha * glow * 0.72);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

interface SparkPoolData {
  active: Uint8Array;
  pos: Float32Array;
  vel: Float32Array;
  history: Float32Array;
  age: Float32Array;
  life: Float32Array;
  drag: Float32Array;
  gravity: Float32Array;
  size: Float32Array;
  twinkleSeed: Float32Array;
  twinkleAmp: Float32Array;
  colorStart: Float32Array;
  colorMid: Float32Array;
  colorEnd: Float32Array;
  cursor: number;
}

interface RocketData {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  targetY: number;
  age: number;
  maxAge: number;
  scale: number;
  shape: BurstShape;
  paletteIndex: number;
  trailTimer: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  duration: number;
  maxScale: number;
}

interface ConfettiPiece {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
  sx: number;
  sy: number;
}

export function initFireworksScene(
  container: HTMLDivElement,
  callbacksRef: { current: FireworksCallbacks },
  onWebGLUnavailable?: () => void
): FireworksController {
  const isSoftwareGl = detectSoftwareWebGL();
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const width = Math.max(container.clientWidth || window.innerWidth, 1);
  const height = Math.max(container.clientHeight || window.innerHeight, 1);
  // Cap pixelRatio at 1.5 so Retina/4K displays stay silky smooth at 60 FPS
  const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: false, // Particle glow is naturally smooth; disabling AA saves huge fill-rate
      alpha: true,
      powerPreference: 'high-performance',
      depth: true,
      stencil: false,
    });
  } catch {
    onWebGLUnavailable?.();
    return {
      triggerRevealExplosion: () => {},
      launchSalvo: () => {},
      launchAtNormalizedPoint: () => {},
      setPointerTarget: () => {},
      setCelebrationMode: () => {},
      dispose: () => {},
    };
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height);
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  // Studio environment reflections for metallic gold confetti
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRenderTarget.texture;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(52, width / height, 0.5, 220);
  const baseCamZ = 42;
  camera.position.set(0, 1.5, baseCamZ);

  // Studio warm/cool lighting rig
  const hemiLight = new THREE.HemisphereLight(0x8899bb, 0x3b2a10, 0.78);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffe19c, 2.2);
  keyLight.position.set(16, 28, 22);
  scene.add(keyLight);

  const burstLight = new THREE.PointLight(0xffd272, 0, 95, 1.5);
  burstLight.position.set(0, 6, 8);
  scene.add(burstLight);

  let contextLost = false;
  const handleContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const handleContextRestored = () => {
    contextLost = false;
  };
  renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

  // --- 1. Distant Twinkling Starfield ---
  const starGeo = new THREE.BufferGeometry();
  const starPos = new Float32Array(STAR_COUNT * 3);
  const starSize = new Float32Array(STAR_COUNT);
  const starPhase = new Float32Array(STAR_COUNT);
  for (let i = 0; i < STAR_COUNT; i++) {
    starPos[i * 3] = (Math.random() - 0.5) * 165;
    starPos[i * 3 + 1] = (Math.random() - 0.25) * 95;
    starPos[i * 3 + 2] = -35 - Math.random() * 65;
    starSize[i] = 0.6 + Math.random() * 1.4;
    starPhase[i] = Math.random() * Math.PI * 2;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
  const starMat = createStarShader(pixelRatio);
  const starPoints = new THREE.Points(starGeo, starMat);
  scene.add(starPoints);

  // --- 2. Floating Golden Bokeh Dust Motes ---
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST_COUNT * 3);
  const dustSize = new Float32Array(DUST_COUNT);
  const dustPhase = new Float32Array(DUST_COUNT);
  const dustSpeed = new Float32Array(DUST_COUNT);
  const dustCol = new Float32Array(DUST_COUNT * 3);
  for (let i = 0; i < DUST_COUNT; i++) {
    const isBottomBokeh = i < DUST_COUNT * 0.45;
    dustPos[i * 3] = (Math.random() - 0.5) * 86;
    dustPos[i * 3 + 1] = isBottomBokeh
      ? -24 + Math.random() * 18
      : -12 + Math.random() * 44;
    dustPos[i * 3 + 2] = -26 + Math.random() * 44;
    dustSize[i] = isBottomBokeh
      ? 2.2 + Math.random() * 5.6
      : 0.8 + Math.random() * 2.0;
    dustPhase[i] = Math.random() * Math.PI * 2;
    dustSpeed[i] = 0.25 + Math.random() * 0.55;
    _color.setHex(
      Math.random() > 0.35 ? 0xf5cb6c : Math.random() > 0.5 ? 0xfff0be : 0xc98a24
    );
    dustCol[i * 3] = _color.r;
    dustCol[i * 3 + 1] = _color.g;
    dustCol[i * 3 + 2] = _color.b;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSize, 1));
  dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dustPhase, 1));
  dustGeo.setAttribute('aSpeed', new THREE.BufferAttribute(dustSpeed, 1));
  dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dustCol, 3));
  const dustMat = createBokehDustShader(pixelRatio);
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);

  // --- 3. Optimized Firework Spark & Glowing Trail Pool ---
  const pool: SparkPoolData = {
    active: new Uint8Array(MAX_SPARKS),
    pos: new Float32Array(MAX_SPARKS * 3),
    vel: new Float32Array(MAX_SPARKS * 3),
    history: new Float32Array(TOTAL_TRAIL_VERTICES * 3),
    age: new Float32Array(MAX_SPARKS),
    life: new Float32Array(MAX_SPARKS),
    drag: new Float32Array(MAX_SPARKS),
    gravity: new Float32Array(MAX_SPARKS),
    size: new Float32Array(MAX_SPARKS),
    twinkleSeed: new Float32Array(MAX_SPARKS),
    twinkleAmp: new Float32Array(MAX_SPARKS),
    colorStart: new Float32Array(MAX_SPARKS * 3),
    colorMid: new Float32Array(MAX_SPARKS * 3),
    colorEnd: new Float32Array(MAX_SPARKS * 3),
    cursor: 0,
  };

  const trailPositions = new Float32Array(TOTAL_TRAIL_VERTICES * 3);
  const trailColors = new Float32Array(TOTAL_TRAIL_VERTICES * 3);
  const trailSizes = new Float32Array(TOTAL_TRAIL_VERTICES);
  const trailAlphas = new Float32Array(TOTAL_TRAIL_VERTICES);

  const sparkGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(trailPositions, 3);
  const colAttr = new THREE.BufferAttribute(trailColors, 3);
  const sizeAttr = new THREE.BufferAttribute(trailSizes, 1);
  const alphaAttr = new THREE.BufferAttribute(trailAlphas, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  sparkGeo.setAttribute('position', posAttr);
  sparkGeo.setAttribute('aColor', colAttr);
  sparkGeo.setAttribute('aSize', sizeAttr);
  sparkGeo.setAttribute('aAlpha', alphaAttr);

  const sparkMat = createSparkShaderMaterial(pixelRatio);
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  scene.add(sparkPoints);

  // --- 4. Shockwave Flare Rings ---
  const ringGeo = new THREE.RingGeometry(0.76, 1.0, 48);
  const shockwaves: ShockwaveRing[] = [];
  for (let i = 0; i < RING_COUNT; i++) {
    const material = new THREE.MeshBasicMaterial({
      color: 0xffdf88,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(ringGeo, material);
    mesh.visible = false;
    scene.add(mesh);
    shockwaves.push({
      mesh,
      material,
      active: false,
      age: 0,
      duration: 1.0,
      maxScale: 12,
    });
  }

  // --- 5. Real 3D Tumbling Metallic Gold Confetti (Lightweight MeshStandardMaterial) ---
  const confettiGeo = new THREE.PlaneGeometry(0.32, 0.6);
  const confettiMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.9,
    roughness: 0.22,
    side: THREE.DoubleSide,
  });
  const confettiMesh = new THREE.InstancedMesh(
    confettiGeo,
    confettiMat,
    CONFETTI_COUNT
  );
  confettiMesh.frustumCulled = false;

  const confettiData: ConfettiPiece[] = [];
  const confettiHexes = [0xffdf7e, 0xd4af37, 0xfff3c4, 0xc89228, 0xf2c97d, 0xa8741e];
  for (let i = 0; i < CONFETTI_COUNT; i++) {
    const piece: ConfettiPiece = {
      x: (Math.random() - 0.5) * 64,
      y: Math.random() * 52 - 14,
      z: (Math.random() - 0.5) * 24,
      vx: (Math.random() - 0.5) * 0.4,
      vy: -(0.9 + Math.random() * 1.4),
      vz: (Math.random() - 0.5) * 0.3,
      rx: Math.random() * Math.PI * 2,
      ry: Math.random() * Math.PI * 2,
      rz: Math.random() * Math.PI * 2,
      vrx: (Math.random() - 0.5) * 3.0,
      vry: (Math.random() - 0.5) * 3.4,
      vrz: (Math.random() - 0.5) * 2.0,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 0.8 + Math.random() * 1.3,
      swayAmp: 0.5 + Math.random() * 1.1,
      sx: 0.7 + Math.random() * 0.75,
      sy: 0.7 + Math.random() * 0.8,
    };
    confettiData.push(piece);
    _color.setHex(confettiHexes[i % confettiHexes.length]);
    confettiMesh.setColorAt(i, _color);
  }
  if (confettiMesh.instanceColor) {
    confettiMesh.instanceColor.needsUpdate = true;
  }
  confettiMesh.computeBoundingSphere();
  scene.add(confettiMesh);

  // --- 6. Ascending Rockets Pool ---
  const rockets: RocketData[] = [];
  for (let i = 0; i < MAX_ROCKETS; i++) {
    rockets.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      targetY: 8,
      age: 0,
      maxAge: 1.1,
      scale: 1,
      shape: 'chrysanthemum',
      paletteIndex: 0,
      trailTimer: 0,
    });
  }

  let activeSparkCount = 0;

  function spawnSpark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    drag: number,
    gravity: number,
    size: number,
    cStartHex: number,
    cMidHex: number,
    cEndHex: number,
    twinkleAmp = 0.25
  ) {
    const idx = pool.cursor;
    pool.cursor = (pool.cursor + 1) % MAX_SPARKS;

    if (!pool.active[idx]) {
      activeSparkCount++;
    }
    pool.active[idx] = 1;
    const p3 = idx * 3;
    pool.pos[p3] = x;
    pool.pos[p3 + 1] = y;
    pool.pos[p3 + 2] = z;

    pool.vel[p3] = vx;
    pool.vel[p3 + 1] = vy;
    pool.vel[p3 + 2] = vz;

    const hBase = idx * TRAIL_SEGMENTS * 3;
    for (let s = 0; s < TRAIL_SEGMENTS; s++) {
      pool.history[hBase + s * 3] = x;
      pool.history[hBase + s * 3 + 1] = y;
      pool.history[hBase + s * 3 + 2] = z;
    }

    pool.age[idx] = 0;
    pool.life[idx] = life;
    pool.drag[idx] = drag;
    pool.gravity[idx] = gravity;
    pool.size[idx] = size;
    pool.twinkleSeed[idx] = Math.random() * 100;
    pool.twinkleAmp[idx] = twinkleAmp;

    _color.setHex(cStartHex);
    pool.colorStart[p3] = _color.r;
    pool.colorStart[p3 + 1] = _color.g;
    pool.colorStart[p3 + 2] = _color.b;

    _color.setHex(cMidHex);
    pool.colorMid[p3] = _color.r;
    pool.colorMid[p3 + 1] = _color.g;
    pool.colorMid[p3 + 2] = _color.b;

    _color.setHex(cEndHex);
    pool.colorEnd[p3] = _color.r;
    pool.colorEnd[p3 + 1] = _color.g;
    pool.colorEnd[p3 + 2] = _color.b;
  }

  function triggerShockwave(
    x: number,
    y: number,
    z: number,
    maxScale: number,
    duration: number,
    colorHex = 0xffe49e
  ) {
    const sw = shockwaves.find((s) => !s.active) ?? shockwaves[0];
    sw.active = true;
    sw.age = 0;
    sw.duration = duration;
    sw.maxScale = maxScale;
    sw.mesh.visible = true;
    sw.mesh.position.set(x, y, z);
    sw.mesh.scale.setScalar(0.3);
    sw.material.color.setHex(colorHex);
    sw.material.opacity = 0.65;
  }

  function explodeFirework(
    x: number,
    y: number,
    z: number,
    shape: BurstShape,
    scale: number,
    paletteIndex: number,
    silent = false
  ) {
    const [cStart, cMid, cEnd] = PALETTES[paletteIndex % PALETTES.length];
    const baseSpeed = 12.5 * scale;

    burstLight.position.set(x, y, z + 6);
    burstLight.color.setHex(cMid);
    burstLight.intensity = Math.max(burstLight.intensity, 28 * scale);

    if (shape === 'chrysanthemum') {
      const count = Math.round(92 * Math.min(scale, 1.4));
      for (let i = 0; i < count; i++) {
        const theta = Math.random() * Math.PI * 2;
        const u = Math.random() * 2 - 1;
        const phi = Math.acos(u);
        const speed = baseSpeed * (0.78 + Math.random() * 0.34);
        spawnSpark(
          x,
          y,
          z,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          1.35 + Math.random() * 0.75,
          1.18,
          4.1,
          1.7 + Math.random() * 0.85,
          cStart,
          cMid,
          cEnd,
          0.32
        );
      }
    } else if (shape === 'willow') {
      const count = Math.round(80 * Math.min(scale, 1.35));
      for (let i = 0; i < count; i++) {
        const theta = Math.random() * Math.PI * 2;
        const u = Math.random() * 2 - 1;
        const phi = Math.acos(u);
        const speed = baseSpeed * (0.62 + Math.random() * 0.42);
        spawnSpark(
          x,
          y,
          z,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed + 2.2,
          Math.sin(phi) * Math.sin(theta) * speed,
          2.0 + Math.random() * 0.95,
          1.42,
          5.8,
          1.85 + Math.random() * 0.8,
          cStart,
          0xf2c14e,
          0x8f5512,
          0.52
        );
      }
    } else if (shape === 'ring') {
      const ringStars = Math.round(68 * Math.min(scale, 1.35));
      _euler.set((Math.random() - 0.5) * 0.95, 0, (Math.random() - 0.5) * 0.95);
      _quat.setFromEuler(_euler);

      for (let i = 0; i < ringStars; i++) {
        const angle = (i / ringStars) * Math.PI * 2 + (Math.random() - 0.5) * 0.05;
        const speed = baseSpeed * (1.02 + Math.random() * 0.14);
        _vec3A.set(Math.cos(angle) * speed, (Math.random() - 0.5) * 0.5, Math.sin(angle) * speed);
        _vec3A.applyQuaternion(_quat);
        spawnSpark(
          x,
          y,
          z,
          _vec3A.x,
          _vec3A.y,
          _vec3A.z,
          1.45 + Math.random() * 0.55,
          1.15,
          3.4,
          1.9 + Math.random() * 0.7,
          0xffffff,
          cMid,
          cEnd,
          0.28
        );
      }
      for (let i = 0; i < 24; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(Math.random() * 2 - 1);
        const speed = baseSpeed * (0.35 + Math.random() * 0.25);
        spawnSpark(
          x,
          y,
          z,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          1.05 + Math.random() * 0.45,
          1.25,
          3.8,
          1.6 + Math.random() * 0.55,
          0xfff9e5,
          cStart,
          cMid,
          0.42
        );
      }
    } else if (shape === 'peony') {
      const outerCount = Math.round(64 * Math.min(scale, 1.35));
      const innerCount = Math.round(40 * Math.min(scale, 1.35));
      for (let i = 0; i < outerCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(Math.random() * 2 - 1);
        const speed = baseSpeed * (0.95 + Math.random() * 0.22);
        spawnSpark(
          x,
          y,
          z,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          1.45 + Math.random() * 0.65,
          1.22,
          4.4,
          1.8 + Math.random() * 0.75,
          cStart,
          cMid,
          cEnd,
          0.36
        );
      }
      const altPalette = PALETTES[(paletteIndex + 2) % PALETTES.length];
      for (let i = 0; i < innerCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(Math.random() * 2 - 1);
        const speed = baseSpeed * (0.48 + Math.random() * 0.18);
        spawnSpark(
          x,
          y,
          z,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          1.25 + Math.random() * 0.5,
          1.25,
          3.9,
          1.65 + Math.random() * 0.55,
          0xffffff,
          altPalette[1],
          altPalette[2],
          0.48
        );
      }
    } else if (shape === 'palm') {
      const fronds = 8;
      for (let f = 0; f < fronds; f++) {
        const az = (f / fronds) * Math.PI * 2 + Math.random() * 0.22;
        const el = 0.28 + Math.random() * 0.62;
        const dirX = Math.cos(el) * Math.cos(az);
        const dirY = Math.sin(el);
        const dirZ = Math.cos(el) * Math.sin(az);
        for (let s = 0; s < 10; s++) {
          const frac = 0.42 + (s / 9) * 0.72;
          spawnSpark(
            x,
            y,
            z,
            (dirX + (Math.random() - 0.5) * 0.08) * baseSpeed * frac * 1.12,
            (dirY + (Math.random() - 0.5) * 0.08) * baseSpeed * frac * 1.12,
            (dirZ + (Math.random() - 0.5) * 0.08) * baseSpeed * frac * 1.12,
            1.6 + Math.random() * 0.75,
            1.3,
            5.6,
            2.1 - (s / 9) * 0.6,
            0xfffbe8,
            cMid,
            0x9e6312,
            0.4
          );
        }
      }
    } else {
      const count = Math.round(92 * Math.min(scale, 1.4));
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const angle = t * Math.PI * 10;
        const radius = 0.3 + t * 0.95;
        const speed = baseSpeed * radius * (0.9 + Math.random() * 0.16);
        const zSpread = (Math.random() - 0.5) * 3.4 * scale;
        spawnSpark(
          x,
          y,
          z,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          zSpread,
          1.55 + Math.random() * 0.7,
          1.16,
          3.1,
          1.65 + Math.random() * 0.8,
          0xffffff,
          cMid,
          cEnd,
          0.46
        );
      }
    }

    // Incandescent flash core burst
    for (let i = 0; i < 8; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      const speed = baseSpeed * (0.12 + Math.random() * 0.18);
      spawnSpark(
        x,
        y,
        z,
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed,
        Math.sin(phi) * Math.sin(theta) * speed,
        0.48 + Math.random() * 0.25,
        2.2,
        1.5,
        3.2 + Math.random() * 1.1,
        0xffffff,
        0xfff2bd,
        cMid,
        0.2
      );
    }

    if (scale >= 1.05 || shape === 'spiral' || shape === 'ring') {
      triggerShockwave(x, y, z - 0.5, 11 * scale, 0.9, cStart);
    }

    if (!silent) {
      const pan = THREE.MathUtils.clamp(x / 28, -0.9, 0.9);
      callbacksRef.current.onBurst?.(pan, scale, shape);
    }
  }

  function launchRocket(
    targetX?: number,
    targetY?: number,
    targetZ?: number,
    scale = 0.88 + Math.random() * 0.4,
    forcedShape?: BurstShape,
    silent = false
  ) {
    const rocket = rockets.find((r) => !r.active);
    if (!rocket) return;

    const tx = targetX ?? (Math.random() - 0.5) * 44;
    const ty = targetY ?? 2 + Math.random() * 14;
    const tz = targetZ ?? -16 + Math.random() * 16;

    const launchX = tx * 0.72 + (Math.random() - 0.5) * 6;
    const launchY = -24;
    const launchZ = tz;

    const flightTime = 0.78 + Math.random() * 0.4;
    const g = 9.5;

    rocket.active = true;
    rocket.age = 0;
    rocket.maxAge = flightTime;
    rocket.targetY = ty;
    rocket.scale = scale;
    rocket.shape =
      forcedShape ?? SHAPES[Math.floor(Math.random() * SHAPES.length)];
    rocket.paletteIndex = Math.floor(Math.random() * PALETTES.length);
    rocket.trailTimer = 0;

    rocket.pos.set(launchX, launchY, launchZ);
    rocket.vel.set(
      (tx - launchX) / flightTime,
      (ty - launchY + 0.5 * g * flightTime * flightTime) / flightTime,
      (tz - launchZ) / flightTime
    );

    if (!silent) {
      const pan = THREE.MathUtils.clamp(launchX / 28, -0.9, 0.9);
      callbacksRef.current.onLaunch?.(pan, scale);
    }
  }

  let pointerTargetX = 0;
  let pointerTargetY = 0;
  let pointerCurrentX = 0;
  let pointerCurrentY = 0;
  let celebrationMode = false;
  let targetCamZ = baseCamZ;
  let targetFov = 52;
  let confettiBoost = 0;
  let nextLaunchTimer = 0.65;
  let elapsedTime = 0;
  let shakeAmount = 0;
  const timers: number[] = [];

  const queueTimer = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      if (!disposed) fn();
    }, ms);
    timers.push(id);
  };

  // Pre-seed majestic flanking bursts right at load
  explodeFirework(-18, 9, -6, 'chrysanthemum', 1.05, 0, true);
  explodeFirework(19, 8, -8, 'willow', 1.02, 1, true);
  launchRocket(-8, 12, -4, 0.95, 'peony', true);

  function triggerRevealExplosion() {
    celebrationMode = true;
    targetCamZ = 34.5;
    targetFov = 58;
    confettiBoost = 1.0;
    shakeAmount = 0.6;

    explodeFirework(0, 2.5, -2, 'spiral', 1.48, 3, false);
    triggerShockwave(0, 2.5, -3, 26, 1.15, 0xfff0b8);

    queueTimer(() => {
      explodeFirework(-14, 9, -5, 'chrysanthemum', 1.25, 0, false);
      explodeFirework(14, 9, -5, 'chrysanthemum', 1.25, 1, true);
    }, 200);

    queueTimer(() => {
      explodeFirework(-21, 3, -9, 'willow', 1.12, 4, true);
      explodeFirework(21, 3, -9, 'willow', 1.12, 2, false);
    }, 450);

    queueTimer(() => {
      targetFov = 52;
      targetCamZ = 39.5;
    }, 950);
  }

  function launchSalvo(count = 4) {
    shakeAmount = Math.max(shakeAmount, 0.3);
    confettiBoost = Math.max(confettiBoost, 0.5);
    for (let i = 0; i < count; i++) {
      const spreadX = -19 + (count > 1 ? (i / (count - 1)) * 38 : 19);
      queueTimer(() => {
        launchRocket(
          spreadX + (Math.random() - 0.5) * 6,
          4 + Math.random() * 11,
          -14 + Math.random() * 12,
          0.95 + Math.random() * 0.38
        );
      }, i * 190);
    }
  }

  function launchAtNormalizedPoint(nx: number, ny: number) {
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const dist = camera.position.z + 5;
    const planeH = 2 * Math.tan(vFov / 2) * dist;
    const planeW = planeH * camera.aspect;
    const tx = nx * (planeW * 0.48);
    const ty = ny * (planeH * 0.46) + camera.position.y;
    launchRocket(tx, ty, -5 + (Math.random() - 0.5) * 6, 1.0 + Math.random() * 0.28);
  }

  function setPointerTarget(nx: number, ny: number) {
    pointerTargetX = THREE.MathUtils.clamp(nx, -1, 1);
    pointerTargetY = THREE.MathUtils.clamp(ny, -1, 1);
  }

  function setCelebrationMode(celebrating: boolean) {
    celebrationMode = celebrating;
    targetCamZ = celebrating ? 39.5 : baseCamZ;
  }

  const handleResize = () => {
    if (disposed) return;
    const w = Math.max(container.clientWidth || window.innerWidth, 1);
    const h = Math.max(container.clientHeight || window.innerHeight, 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const pr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    sparkMat.uniforms.uPixelRatio.value = pr;
    dustMat.uniforms.uPixelRatio.value = pr;
    starMat.uniforms.uPixelRatio.value = pr;
  };
  window.addEventListener('resize', handleResize);

  let disposed = false;
  let frameId = 0;
  let lastTimestamp = performance.now();

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function stepSimulation(dt: number) {
    elapsedTime += dt;
    starMat.uniforms.uTime.value = elapsedTime;
    dustMat.uniforms.uTime.value = elapsedTime;

    pointerCurrentX = THREE.MathUtils.damp(pointerCurrentX, pointerTargetX, 3.2, dt);
    pointerCurrentY = THREE.MathUtils.damp(pointerCurrentY, pointerTargetY, 3.2, dt);

    shakeAmount = Math.max(0, shakeAmount - dt * 1.45);
    const sx = (Math.random() - 0.5) * shakeAmount * 0.55;
    const sy = (Math.random() - 0.5) * shakeAmount * 0.55;

    const camTargetX = pointerCurrentX * (celebrationMode ? 4.2 : 3.0);
    const camTargetY = 1.5 + pointerCurrentY * (celebrationMode ? 2.4 : 1.8);

    camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetX, 2.8, dt) + sx;
    camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetY, 2.8, dt) + sy;
    camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamZ, 2.4, dt);

    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 2.6, dt);
      camera.updateProjectionMatrix();
    }
    camera.lookAt(pointerCurrentX * 0.85, 1.5 + pointerCurrentY * 0.45, -8);

    burstLight.intensity = Math.max(0, burstLight.intensity - dt * 36);
    confettiBoost = Math.max(0, confettiBoost - dt * 0.28);

    nextLaunchTimer -= dt;
    if (nextLaunchTimer <= 0) {
      const cadence = celebrationMode
        ? prefersReducedMotion
          ? 2.4
          : 0.92 + Math.random() * 0.65
        : prefersReducedMotion
        ? 3.0
        : 1.25 + Math.random() * 0.9;
      nextLaunchTimer = cadence;

      const pair = celebrationMode && Math.random() > 0.65 ? 2 : 1;
      for (let p = 0; p < pair; p++) {
        const sideBias =
          p === 1
            ? Math.random() > 0.5
              ? 12 + Math.random() * 14
              : -12 - Math.random() * 14
            : (Math.random() - 0.5) * 42;
        launchRocket(
          sideBias,
          3 + Math.random() * 13,
          -18 + Math.random() * 16,
          0.86 + Math.random() * 0.42
        );
      }
    }

    for (let i = 0; i < MAX_ROCKETS; i++) {
      const r = rockets[i];
      if (!r.active) continue;
      r.age += dt;
      r.vel.y -= 9.5 * dt;
      r.pos.addScaledVector(r.vel, dt);

      r.trailTimer -= dt;
      if (r.trailTimer <= 0) {
        r.trailTimer = 0.032;
        spawnSpark(
          r.pos.x + (Math.random() - 0.5) * 0.14,
          r.pos.y,
          r.pos.z + (Math.random() - 0.5) * 0.14,
          (Math.random() - 0.5) * 0.75,
          -1.6 - Math.random() * 1.2,
          (Math.random() - 0.5) * 0.75,
          0.32 + Math.random() * 0.2,
          2.2,
          2.5,
          1.25 + Math.random() * 0.5,
          0xffffff,
          0xffda75,
          0xb8761c,
          0.2
        );
      }

      if (r.age >= r.maxAge || r.vel.y <= -1.2) {
        r.active = false;
        explodeFirework(r.pos.x, r.pos.y, r.pos.z, r.shape, r.scale, r.paletteIndex);
      }
    }

    if (activeSparkCount > 0) {
      for (let i = 0; i < MAX_SPARKS; i++) {
        if (!pool.active[i]) continue;

        const hBase = i * TRAIL_SEGMENTS * 3;
        const vBase = i * TRAIL_SEGMENTS;
        const age = pool.age[i] + dt;
        const life = pool.life[i];

        if (age >= life) {
          pool.active[i] = 0;
          activeSparkCount--;
          for (let s = 0; s < TRAIL_SEGMENTS; s++) {
            trailAlphas[vBase + s] = 0;
          }
          continue;
        }

        pool.age[i] = age;
        const p3 = i * 3;
        const damp = Math.exp(-pool.drag[i] * dt);
        pool.vel[p3] *= damp;
        pool.vel[p3 + 1] = pool.vel[p3 + 1] * damp - pool.gravity[i] * dt;
        pool.vel[p3 + 2] *= damp;

        pool.pos[p3] += pool.vel[p3] * dt;
        pool.pos[p3 + 1] += pool.vel[p3 + 1] * dt;
        pool.pos[p3 + 2] += pool.vel[p3 + 2] * dt;

        for (let s = TRAIL_SEGMENTS - 1; s >= 1; s--) {
          const dst = hBase + s * 3;
          const src = hBase + (s - 1) * 3;
          pool.history[dst] = pool.history[src];
          pool.history[dst + 1] = pool.history[src + 1];
          pool.history[dst + 2] = pool.history[src + 2];
        }
        pool.history[hBase] = pool.pos[p3];
        pool.history[hBase + 1] = pool.pos[p3 + 1];
        pool.history[hBase + 2] = pool.pos[p3 + 2];

        const t = age / life;
        let r: number;
        let g: number;
        let b: number;
        if (t < 0.34) {
          const k = t / 0.34;
          r = pool.colorStart[p3] + (pool.colorMid[p3] - pool.colorStart[p3]) * k;
          g = pool.colorStart[p3 + 1] + (pool.colorMid[p3 + 1] - pool.colorStart[p3 + 1]) * k;
          b = pool.colorStart[p3 + 2] + (pool.colorMid[p3 + 2] - pool.colorStart[p3 + 2]) * k;
        } else {
          const k = (t - 0.34) / 0.66;
          r = pool.colorMid[p3] + (pool.colorEnd[p3] - pool.colorMid[p3]) * k;
          g = pool.colorMid[p3 + 1] + (pool.colorEnd[p3 + 1] - pool.colorMid[p3 + 1]) * k;
          b = pool.colorMid[p3 + 2] + (pool.colorEnd[p3 + 2] - pool.colorMid[p3 + 2]) * k;
        }

        const twinkle =
          1.0 -
          pool.twinkleAmp[i] *
            0.5 *
            (1.0 + Math.sin(elapsedTime * 26 + pool.twinkleSeed[i])) *
            t;
        const fade = 1.0 - t;
        const baseAlpha = fade * fade * twinkle;
        const baseSize = pool.size[i] * (1.0 - t * 0.35);

        for (let s = 0; s < TRAIL_SEGMENTS; s++) {
          const vIdx = vBase + s;
          const v3 = vIdx * 3;
          const src = hBase + s * 3;
          const falloff = 1.0 - s / TRAIL_SEGMENTS;

          trailPositions[v3] = pool.history[src];
          trailPositions[v3 + 1] = pool.history[src + 1];
          trailPositions[v3 + 2] = pool.history[src + 2];

          trailColors[v3] = r * (0.74 + 0.26 * falloff);
          trailColors[v3 + 1] = g * (0.68 + 0.32 * falloff);
          trailColors[v3 + 2] = b * (0.6 + 0.4 * falloff);

          trailSizes[vIdx] = baseSize * (s === 0 ? 1.35 : 0.48 + 0.52 * falloff);
          trailAlphas[vIdx] = baseAlpha * (s === 0 ? 1.0 : falloff * falloff);
        }
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
    }

    for (let i = 0; i < RING_COUNT; i++) {
      const sw = shockwaves[i];
      if (!sw.active) continue;
      sw.age += dt;
      const p = sw.age / sw.duration;
      if (p >= 1) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const eased = 1 - Math.pow(1 - p, 3);
      sw.mesh.scale.setScalar(0.5 + eased * sw.maxScale);
      sw.material.opacity = (1 - p) * (1 - p) * 0.5;
      sw.mesh.lookAt(camera.position);
    }

    const fallMult = (celebrationMode ? 1.4 : 0.92) + confettiBoost * 1.2;
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      const c = confettiData[i];
      c.y += c.vy * fallMult * dt;
      c.x +=
        (c.vx + Math.sin(elapsedTime * c.swaySpeed + c.swayPhase) * c.swayAmp) * dt;
      c.z += c.vz * dt;
      c.rx += c.vrx * dt;
      c.ry += c.vry * dt;
      c.rz += c.vrz * dt;

      if (c.y < -25) {
        c.y = 26 + Math.random() * 14;
        c.x = (Math.random() - 0.5) * 64;
        c.z = (Math.random() - 0.5) * 24;
      }

      _euler.set(c.rx, c.ry, c.rz);
      _quat.setFromEuler(_euler);
      _vec3A.set(c.x, c.y, c.z);
      _vec3B.set(c.sx, c.sy, 1);
      _mat4.compose(_vec3A, _quat, _vec3B);
      confettiMesh.setMatrixAt(i, _mat4);
    }
    confettiMesh.instanceMatrix.needsUpdate = true;
  }

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
    lastTimestamp = now;

    if (!contextLost) {
      stepSimulation(dt);
      renderer.render(scene, camera);
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }
  tick();

  function dispose() {
    disposed = true;
    timers.forEach((id) => window.clearTimeout(id));
    cancelAnimationFrame(frameId);
    window.clearTimeout(frameId);
    window.removeEventListener('resize', handleResize);
    renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

    starGeo.dispose();
    starMat.dispose();
    dustGeo.dispose();
    dustMat.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
    ringGeo.dispose();
    shockwaves.forEach((s) => s.material.dispose());
    confettiGeo.dispose();
    confettiMat.dispose();
    envRenderTarget.dispose();

    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  }

  return {
    triggerRevealExplosion,
    launchSalvo,
    launchAtNormalizedPoint,
    setPointerTarget,
    setCelebrationMode,
    dispose,
  };
}
