import * as THREE from 'three';
import { SHOTS } from '../camera.js';
import { TAU, clamp, fbm2, lerp, makeRng, smoothstep, terrainHeight } from '../utils.js';
import {
  colorToLinear,
  createSparkleMaterial,
  createSparklePoints,
  mixColor,
  scaleColor,
} from './common.js';

/* -------------------------------------------------------------------------- */
/*  Studio environment map (gives the baubles their liquid gold reflections)   */
/* -------------------------------------------------------------------------- */

export function createEnvironmentMap(renderer, scene) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#02050b');

  const addPanel = (hex, intensity, position, size, lookAt = [0, 5, 0]) => {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), material);
    mesh.position.set(...position);
    mesh.lookAt(...lookAt);
    envScene.add(mesh);
  };

  addPanel('#ffc777', 4.4, [-8.5, 7.5, 4.5], [3.8, 12]);
  addPanel('#ffe3ae', 5.6, [8.5, 7, 3.5], [2.8, 10]);
  addPanel('#4ccdff', 2.8, [0, 10.5, -8], [14, 4.5]);
  addPanel('#38efbf', 2.2, [-7.5, 4.5, -8.5], [8, 6]);
  addPanel('#a170ff', 2.0, [8.5, 5.5, -8], [7, 6]);
  addPanel('#ffcf8f', 1.5, [0, -0.5, 5], [10, 3], [0, 5, 0]);
  addPanel('#fff6e2', 8, [0, 12.5, 1.5], [4.5, 1.3], [0, 0, 0]);

  const sparkGeo = new THREE.SphereGeometry(0.22, 8, 6);
  const sparkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd79a').multiplyScalar(14) });
  const sparkPositions = [
    [-5, 9, 5],
    [5.5, 10, 4],
    [1.5, 11.5, 5],
    [-2.5, 8, -4],
    [4, 7, -5],
  ];
  for (const [x, y, z] of sparkPositions) {
    const sphere = new THREE.Mesh(sparkGeo, sparkMat);
    sphere.position.set(x, y, z);
    envScene.add(sphere);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0.045, 0.1, 100);
  scene.environment = target.texture;
  scene.environmentIntensity = 0.52;
  pmrem.dispose();
  return target;
}

/* -------------------------------------------------------------------------- */
/*  Sky dome + stars                                                           */
/* -------------------------------------------------------------------------- */

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(11.3, 7.1); a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 horizon = vec3(0.018, 0.060, 0.088);
    vec3 mid = vec3(0.006, 0.021, 0.052);
    vec3 zenith = vec3(0.002, 0.005, 0.016);
    vec3 col = mix(horizon, mid, smoothstep(-0.04, 0.24, h));
    col = mix(col, zenith, smoothstep(0.15, 0.72, h));
    float n = fbm(vec2(atan(d.x, d.z) * 1.4 + uTime * 0.006, h * 5.0 + uTime * 0.008));
    col += vec3(0.018, 0.042, 0.050) * n * (1.0 - smoothstep(0.0, 0.55, h));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSky(scene, starCount = 1500) {
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(115, 48, 24), material);
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const stars = createStarfield(scene, starCount);
  return { mesh, material, stars };
}

function createStarfield(scene, count) {
  const rng = makeRng(912024);
  const positions = [];
  const colors = [];
  const sizes = [];
  const phases = [];
  const speeds = [];
  const palette = [colorToLinear('#bcd8ff'), colorToLinear('#eef5ff'), colorToLinear('#ffe3b5'), colorToLinear('#c4d4ff')];

  for (let i = 0; i < count; i += 1) {
    const theta = rng.range(0, TAU);
    const y = rng.range(0.015, 0.985);
    const horizontal = Math.sqrt(Math.max(0, 1 - y * y));
    const radius = rng.range(84, 98);
    positions.push(Math.cos(theta) * horizontal * radius, y * radius, Math.sin(theta) * horizontal * radius);
    const tint = palette[rng.next() < 0.68 ? rng.int(0, 1) : rng.int(2, 3)];
    const boost = rng.range(1.1, 2.3) * (rng.next() < 0.035 ? 1.8 : 1);
    colors.push(...scaleColor(tint, boost));
    sizes.push(rng.range(0.085, 0.24) * (rng.next() < 0.03 ? 1.55 : 1));
    phases.push(rng.range(0, TAU));
    speeds.push(rng.range(0.3, 1.4));
  }

  const material = createSparkleMaterial({ opacity: 0.95, twinkle: 0.65, boost: 1.9 });
  const points = createSparklePoints({ positions, colors, sizes, phases, speeds, material, renderOrder: -5 });
  scene.add(points);
  return { points, material };
}

/* -------------------------------------------------------------------------- */
/*  Aurora borealis curtains                                                   */
/* -------------------------------------------------------------------------- */

const AURORA_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURORA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uIntensity;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform vec3 uC;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = m * p + vec2(11.7, 3.1); a *= 0.5; }
    return v;
  }

  float curtain(vec2 uv, float t, float offset) {
    float base = 0.265 + 0.115 * sin(uv.x * 5.6 + t * 2.0 + uSeed + offset)
               + 0.075 * (fbm(vec2(uv.x * 3.0 + t * 0.4, uSeed * 7.0 + offset)) - 0.5);
    float h = uv.y - base;
    float env = smoothstep(-0.012, 0.052, h) * exp(-max(h, 0.0) * 3.1);
    float bend = sin(uv.x * 15.0 + t * 2.4 + offset) * 1.6;
    float field = uv.x * 52.0 + bend + 4.2 * fbm(vec2(uv.x * 4.0 - t * 0.32, uSeed + offset));
    float rays = pow(0.5 + 0.5 * sin(field), 2.7);
    rays = rays * 0.72 + 0.28 * fbm(vec2(uv.x * 23.0 - t * 0.35, uv.y * 0.85 + t * 0.5));
    float coverage = 0.22 + 0.78 * smoothstep(0.28, 0.76, fbm(vec2(uv.x * 2.6 - t * 0.52 + offset, uSeed * 3.1)));
    return env * rays * coverage;
  }

  void main() {
    vec2 uv = vUv;
    float t = uTime * 0.052 + uSeed;
    // A second curtain, slightly shifted, creates the layered, breathing veil.
    float c1 = curtain(uv, t, 0.0);
    float c2 = curtain(vec2(uv.x * 1.12 + 0.07, uv.y * 0.93 + 0.025), t * 0.82, 17.0);
    float mask = (c1 + c2 * 0.58) * smoothstep(0.0, 0.16, uv.x)
               * (1.0 - smoothstep(0.84, 1.0, uv.x)) * smoothstep(0.0, 0.07, uv.y);
    float h = clamp((uv.y - 0.18) / 0.64, 0.0, 1.0);
    vec3 col = mix(uA, uB, smoothstep(0.0, 0.52, h));
    col = mix(col, uC, smoothstep(0.4, 0.95, h) * 0.62);
    col += uB * pow(c1, 1.5) * 0.38;
    gl_FragColor = vec4(col * uIntensity * mask, 1.0);
  }
`;

export function createAurora(scene) {
  const layers = [];
  const configs = [
    {
      position: [0, 22, -66],
      rotation: [0, 0, 0],
      scale: [1.25, 1.15, 1],
      seed: 1.35,
      intensity: 0.82,
      colors: ['#16dcb4', '#62ffbd', '#8b6cff'],
    },
    {
      position: [7, 25, -74],
      rotation: [0, -0.1, -0.035],
      scale: [1.45, 1.25, 1],
      seed: 7.7,
      intensity: 0.44,
      colors: ['#2e7cfa', '#45e9ee', '#b46cff'],
    },
  ];

  for (const config of configs) {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSeed: { value: config.seed },
        uIntensity: { value: config.intensity },
        uA: { value: new THREE.Color(config.colors[0]).multiplyScalar(1.1) },
        uB: { value: new THREE.Color(config.colors[1]).multiplyScalar(1.15) },
        uC: { value: new THREE.Color(config.colors[2]).multiplyScalar(0.95) },
      },
      vertexShader: AURORA_VERTEX,
      fragmentShader: AURORA_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(110, 34), material);
    mesh.position.set(...config.position);
    mesh.rotation.set(...config.rotation);
    mesh.scale.set(...config.scale);
    mesh.renderOrder = -8;
    mesh.frustumCulled = false;
    scene.add(mesh);
    layers.push({ mesh, material, baseIntensity: config.intensity });
  }
  return layers;
}

/* -------------------------------------------------------------------------- */
/*  Distant snow ridges                                                        */
/* -------------------------------------------------------------------------- */

function createRidge({ z, base, amp, frequency, seed, palette, segments = 260, snowLine = 0.85 }) {
  const positions = [];
  const colors = [];
  const indices = [];
  const low = colorToLinear(palette.low);
  const mid = colorToLinear(palette.mid);
  const crest = colorToLinear(palette.crest);

  for (let i = 0; i <= segments; i += 1) {
    const u = i / segments;
    const x = lerp(-240, 240, u);
    const n = fbm2(x * frequency + seed, seed * 1.7, 4);
    const peaks = Math.pow(Math.abs(Math.sin(x * frequency * 1.65 + seed * 2.3)), 2.4);
    const jag = (fbm2(x * frequency * 4.2 + seed * 5.0, seed, 2) - 0.5) * amp * 0.34;
    const topY = base + amp * (0.34 + n * 0.82 + peaks * 0.32) + jag;
    const bottomY = -9;

    positions.push(x, bottomY, z, x, topY - snowLine, z, x, topY, z);
    colors.push(...low, ...mid, ...crest);
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 3;
    const b = (i + 1) * 3;
    indices.push(a, b, a + 1, b, b + 1, a + 1);
    indices.push(a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -20;
  return mesh;
}

export function createRidges(scene) {
  const far = createRidge({
    z: -55,
    base: 9.5,
    amp: 10.5,
    frequency: 0.04,
    seed: 14.2,
    palette: { low: '#061421', mid: '#0c2233', crest: '#1d4057' },
    snowLine: 0.95,
  });
  const near = createRidge({
    z: -38,
    base: 5.5,
    amp: 7.0,
    frequency: 0.062,
    seed: 3.6,
    palette: { low: '#04101b', mid: '#081c2a', crest: '#183a4e' },
    snowLine: 0.65,
  });
  scene.add(far, near);
  return [far, near];
}

/* -------------------------------------------------------------------------- */
/*  Snowfield + frozen lake                                                    */
/* -------------------------------------------------------------------------- */

export function createTerrain(scene, quality) {
  const size = 154;
  const segments = quality.terrainSegments;
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const baseA = new THREE.Color('#5c7c96');
  const baseB = new THREE.Color('#294966');
  const frost = new THREE.Color('#86a5bd');
  const color = new THREE.Color();

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const r = Math.hypot(x, z);
    const y = terrainHeight(x, z);
    position.setY(i, y);

    const n = fbm2(x * 0.21 + 5.1, z * 0.21 + 9.2, 3);
    color.copy(baseA).lerp(baseB, 0.36 + smoothstep(8, 46, r) * 0.46);
    color.lerp(frost, smoothstep(0.48, 0.78, n) * 0.38 * (1 - smoothstep(24, 52, r) * 0.6));
    color.multiplyScalar(lerp(0.72, 1.0, n));
    if (r < 7.0) color.multiplyScalar(0.42);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  scene.add(mesh);

  // Tiny glitter crystals trapped in the snow.
  const rng = makeRng(6042026);
  const count = quality.snowGroundSparkles;
  const positions = [];
  const pointColors = [];
  const sizes = [];
  const phases = [];
  const speeds = [];
  const cold = colorToLinear('#b8dcff');
  const warm = colorToLinear('#ffe0b3');
  for (let i = 0; i < count; i += 1) {
    const a = rng.range(0, TAU);
    const r = rng.range(5.3, 37);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    positions.push(x, terrainHeight(x, z) + 0.035, z);
    const c = rng.next() < 0.72 ? cold : warm;
    pointColors.push(...scaleColor(c, rng.range(0.8, 1.9)));
    sizes.push(rng.range(0.022, 0.064));
    phases.push(rng.range(0, TAU));
    speeds.push(rng.range(0.7, 2.4));
  }
  const sparkleMat = createSparkleMaterial({ opacity: 0.6, twinkle: 0.75, boost: 1.35 });
  const sparkles = createSparklePoints({
    positions,
    colors: pointColors,
    sizes,
    phases,
    speeds,
    material: sparkleMat,
    renderOrder: 3,
  });
  scene.add(sparkles);

  return { mesh, material, sparkles, sparkleMat };
}

const ICE_VERTEX = /* glsl */ `
  varying vec2 vP;
  void main() {
    vP = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ICE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  varying vec2 vP;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.04 + vec2(5.2, 1.3); a *= 0.5; }
    return v;
  }
  float softRing(float r, float target, float width) {
    return 1.0 - smoothstep(0.0, width, abs(r - target));
  }

  void main() {
    float r = length(vP);
    float a = atan(vP.y, vP.x);
    float t = uTime;

    // Deep glacier glass.
    vec3 col = vec3(0.0045, 0.017, 0.031);

    // Warm pool of light under the tree.
    col += vec3(0.92, 0.43, 0.12) * exp(-r * 0.6) * (0.46 + 0.05 * sin(t * 0.55));
    col += vec3(0.45, 0.17, 0.035) * exp(-r * 0.26) * 0.25;

    // Drifting reflection of the aurora.
    vec2 p = vP * vec2(0.52, 0.95) + vec2(0.0, -0.35 + sin(t * 0.07) * 0.12);
    float veil = fbm(vec2(p.x * 2.2 + sin(t * 0.11) * 0.32, p.y * 4.1 + t * 0.025));
    float aurora = smoothstep(0.5, 0.83, veil) * exp(-r * 0.28) * 0.38;
    col += mix(vec3(0.035, 0.4, 0.35), vec3(0.2, 0.21, 0.72), smoothstep(0.25, 1.3, p.y)) * aurora;

    // Slow concentric ripples frozen into the surface.
    float ripples = sin(r * 10.5 - t * 0.62 + a * 3.0) * 0.5 + 0.5;
    col += vec3(0.06, 0.2, 0.24) * ripples * 0.05 * exp(-r * 0.22);

    // Hairline inlaid golden rings and radial ticks.
    float rings = softRing(r, 4.08, 0.055) * 0.92
                + softRing(r, 4.44, 0.032) * 0.56
                + softRing(r, 4.7, 0.02) * 0.24;
    float angleCell = abs(fract(a / 6.2831853 * 56.0) - 0.5);
    float ticks = (1.0 - smoothstep(0.055, 0.09, angleCell)) * softRing(r, 4.26, 0.085) * 0.5;
    col += vec3(1.0, 0.64, 0.25) * (rings + ticks) * (0.84 + 0.16 * sin(t * 0.9 + r * 2.0)) * (0.72 + uPower * 0.28);

    // Frosted ice crystals catching the light.
    float crystal = pow(noise(vP * 5.2 + vec2(1.7, 3.1)), 15.0);
    float flicker = 0.55 + 0.45 * sin(t * 2.1 + crystal * 64.0 + floor(vP.x * 3.0));
    col += vec3(0.55, 0.85, 1.0) * crystal * flicker * 2.6 * (0.65 + 0.35 * (1.0 - smoothstep(2.0, 4.9, r)));

    // A cool moon-glint sweeping across the mirror.
    float glint = pow(max(0.0, cos(a - 2.2)), 16.0);
    col += vec3(0.18, 0.36, 0.52) * glint * exp(-r * 0.24) * 0.32;

    float alpha = 1.0 - smoothstep(4.65, 5.45, r);
    gl_FragColor = vec4(col * (1.0 + uPower * 0.28), alpha);
  }
`;

export function createIceMirror(scene) {
  const geometry = new THREE.CircleGeometry(5.45, 128);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
    vertexShader: ICE_VERTEX,
    fragmentShader: ICE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = 0.045;
  mesh.renderOrder = 1;
  scene.add(mesh);
  return { mesh, material };
}

/* -------------------------------------------------------------------------- */
/*  Falling snow (GPU-animated points)                                         */
/* -------------------------------------------------------------------------- */

const SNOW_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPointScale;
  uniform float uPixelRatio;
  uniform float uWind;
  uniform float uOpacity;
  attribute float aSpeed;
  attribute float aDrift;
  attribute float aPhase;
  attribute float aSize;
  attribute float aMix;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float volumeHeight = 24.0;
    float fall = mod(position.y - uTime * aSpeed + 96.0, volumeHeight);
    vec3 p = position;
    p.y = fall - 2.0;
    float sway = sin(uTime * aSpeed * 0.55 + aPhase);
    p.x += sway * aDrift + sin(uTime * 0.21 + p.z * 0.15 + aPhase) * 0.26 + uWind * (0.55 + 0.15 * sin(p.z * 0.4 + uTime * 0.35));
    p.z += cos(uTime * aSpeed * 0.42 + aPhase * 1.3) * aDrift * 0.8 + uWind * 0.28 * sin(aPhase + p.y * 0.3);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float pointSize = aSize * uPointScale * uPixelRatio / max(1.0, -mv.z);
    gl_PointSize = min(110.0 * uPixelRatio, max(1.3, pointSize));
    float fadeBottom = smoothstep(-2.0, 0.3, p.y);
    float fadeTop = 1.0 - smoothstep(19.5, 21.7, p.y);
    vAlpha = aAlpha * uOpacity * fadeBottom * fadeTop;
    vColor = mix(vec3(0.68, 0.84, 1.0), vec3(1.0, 0.93, 0.82), aMix);
  }
`;

const SNOW_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float soft = pow(max(0.0, 1.0 - d), 1.6);
    gl_FragColor = vec4(vColor * 0.96, soft * vAlpha);
  }
`;

export function createSnow(scene, quality, pixelRatio) {
  const rng = makeRng(7772512);
  const count = quality.snow;
  const positions = [];
  const speeds = [];
  const drifts = [];
  const phases = [];
  const sizes = [];
  const mixes = [];
  const alphas = [];

  for (let i = 0; i < count; i += 1) {
    const heroFlake = rng.next() < 0.038;
    positions.push(rng.range(-28, 28), rng.range(0, 24), rng.range(-24, 24));
    speeds.push(rng.range(0.42, 1.12) * (heroFlake ? 0.72 : 1));
    drifts.push(rng.range(0.22, 0.95));
    phases.push(rng.range(0, TAU));
    sizes.push(heroFlake ? rng.range(0.09, 0.165) : rng.range(0.028, 0.07));
    mixes.push(rng.next());
    alphas.push(heroFlake ? rng.range(0.08, 0.2) : rng.range(0.24, 0.64));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speeds, 1));
  geometry.setAttribute('aDrift', new THREE.Float32BufferAttribute(drifts, 1));
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('aMix', new THREE.Float32BufferAttribute(mixes, 1));
  geometry.setAttribute('aAlpha', new THREE.Float32BufferAttribute(alphas, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPointScale: { value: 1200 },
      uPixelRatio: { value: pixelRatio },
      uWind: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: SNOW_VERTEX,
    fragmentShader: SNOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 7;
  scene.add(points);
  return { points, material };
}

/* -------------------------------------------------------------------------- */
/*  Distant pine forest                                                        */
/* -------------------------------------------------------------------------- */

function pointSegmentDistance(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const apx = px - ax;
  const apz = pz - az;
  const denom = abx * abx + abz * abz;
  const t = denom > 0 ? clamp((apx * abx + apz * abz) / denom, 0, 1) : 0;
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

export function createForest(scene, quality) {
  const rng = makeRng(19871225);
  const cameraPoints = [[-29, 41], ...SHOTS.map((shot) => [shot.pos[0], shot.pos[2]])];
  const segments = [];
  for (let i = 0; i < cameraPoints.length - 1; i += 1) {
    segments.push([...cameraPoints[i], ...cameraPoints[i + 1]]);
  }
  const distanceToFlightPath = (x, z) => {
    let best = Infinity;
    for (const [ax, az, bx, bz] of segments) {
      best = Math.min(best, pointSegmentDistance(x, z, ax, az, bx, bz));
    }
    return best;
  };

  const curated = [
    [-16.8, -1.8, 8.8, 1.02],
    [14.2, 0.2, 9.0, 1.05],
    [-9.8, -8.6, 7.8, 1.02],
    [10.6, -8.8, 8.4, 1.03],
    [-1.8, -13.5, 8.0, 1.0],
    [17.8, 14.6, 9.5, 1.06],
    [-17.5, 11.5, 8.8, 1.03],
    [22.0, -4.5, 10.4, 1.05],
    [-4.8, -22.0, 9.5, 1.0],
    [24.0, 10.5, 9.6, 1.05],
  ];
  const trees = curated
    .filter(([x, z]) => distanceToFlightPath(x, z) > 7.2)
    .map(([x, z, height, girth]) => ({
      x,
      z,
      height,
      girth,
      tint: rng.range(0.82, 1.08),
      snow: rng.range(0.74, 1.0),
      rotation: rng.range(0, TAU),
    }));

  let attempts = 0;
  while (trees.length < curated.length + quality.forestTrees && attempts < 500) {
    attempts += 1;
    const angle = rng.range(0, TAU);
    const radius = rng.range(12, 34);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (distanceToFlightPath(x, z) < 7.4) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.6)) continue;
    trees.push({
      x,
      z,
      height: rng.range(6.2, 10.6),
      girth: rng.range(0.88, 1.15),
      tint: rng.range(0.78, 1.08),
      snow: rng.range(0.72, 1.0),
      rotation: rng.range(0, TAU),
    });
  }

  const tierGeometry = new THREE.ConeGeometry(1, 1, 7, 1, false);
  const greenMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#071f20'),
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.18,
  });
  const snowMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#4f718f'),
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.15,
  });

  const layerSpecs = [
    { radius: 1.0, height: 0.48, center: 0.30 },
    { radius: 0.73, height: 0.43, center: 0.555 },
    { radius: 0.46, height: 0.4, center: 0.795 },
  ];

  const greenMesh = new THREE.InstancedMesh(tierGeometry, greenMaterial, trees.length * layerSpecs.length);
  const snowMesh = new THREE.InstancedMesh(tierGeometry, snowMaterial, trees.length * layerSpecs.length);
  greenMesh.castShadow = quality.shadows;
  greenMesh.receiveShadow = true;
  snowMesh.castShadow = quality.shadows;
  snowMesh.receiveShadow = true;

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const color = new THREE.Color();
  const yAxis = new THREE.Vector3(0, 1, 0);

  trees.forEach((tree, treeIndex) => {
    const ground = terrainHeight(tree.x, tree.z) - 0.12;
    const baseRadius = tree.height * 0.245 * tree.girth;
    quaternion.setFromAxisAngle(yAxis, tree.rotation);

    layerSpecs.forEach((spec, layerIndex) => {
      const index = treeIndex * layerSpecs.length + layerIndex;
      const tierHeight = tree.height * spec.height;
      const tierRadius = baseRadius * spec.radius;

      position.set(tree.x, ground + tree.height * spec.center, tree.z);
      scale.set(tierRadius, tierHeight, tierRadius);
      matrix.compose(position, quaternion, scale);
      greenMesh.setMatrixAt(index, matrix);
      color.setScalar(tree.tint);
      greenMesh.setColorAt(index, color);

      // Snow sits on the upper part of every tier, leaving a dark green rim.
      position.set(tree.x, ground + tree.height * spec.center + tierHeight * 0.24, tree.z);
      scale.set(tierRadius * 0.67, tierHeight * 0.52, tierRadius * 0.67);
      matrix.compose(position, quaternion, scale);
      snowMesh.setMatrixAt(index, matrix);
      color.setScalar(tree.snow);
      snowMesh.setColorAt(index, color);
    });
  });

  greenMesh.instanceMatrix.needsUpdate = true;
  snowMesh.instanceMatrix.needsUpdate = true;
  greenMesh.instanceColor.needsUpdate = true;
  snowMesh.instanceColor.needsUpdate = true;
  scene.add(greenMesh, snowMesh);

  return { greenMesh, snowMesh, trees };
}
