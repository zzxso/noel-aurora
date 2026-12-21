import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { createGlowTexture, createStarGlowTexture } from '../textures.js';
import { createSparkleMaterial, createSparklePoints, colorToLinear } from '../world/common.js';
import { TAU, clamp, lerp, makeRng, smoothstep } from '../utils.js';
import {
  BURST_CUES,
  GALAXY_DURATION,
  RING_CUES,
  TREE_READY,
  WEAVE_END,
  WEAVE_START,
  WEAVE_TURNS,
  beatTime,
  clamp01,
  easeInOutCubic,
  easeOutCubic,
  impactEnvelope,
  kickEnvelope,
  lerp as mix,
  smooth01,
} from './timeline.js';

/* -------------------------------------------------------------------------- */
/*  Palettes                                                                   */
/* -------------------------------------------------------------------------- */

const PALETTE_HEX = {
  ivory: '#fff3dc',
  warm: '#ffe2ac',
  gold: '#ffd07a',
  amber: '#ffb35e',
  ice: '#9fe9ff',
  cyan: '#6ed9ff',
  aqua: '#37dcff',
  rose: '#ffa7df',
  lavender: '#c9adff',
  blue: '#79a9ff',
};

const PALETTE = Object.fromEntries(
  Object.entries(PALETTE_HEX).map(([key, hex]) => [key, colorToLinear(hex)]),
);

function pickColor(rng, weighted) {
  let roll = rng.next();
  for (const [name, weight] of weighted) {
    roll -= weight;
    if (roll <= 0) return PALETTE[name] || PALETTE.ivory;
  }
  return PALETTE.ivory;
}

function brighten(rgb, boost) {
  return [rgb[0] * boost, rgb[1] * boost, rgb[2] * boost];
}

function mixRgb(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

/* -------------------------------------------------------------------------- */
/*  Shared shader pieces                                                       */
/* -------------------------------------------------------------------------- */

const GLINT_FRAGMENT = /* glsl */ `
  uniform float uBoost;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlint;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    if (d > 1.0) discard;

    float soft = max(0.0, 1.0 - d);
    float core = pow(soft, 3.6) * 1.16;
    float halo = pow(soft, 1.55) * 0.34;

    float rayH = exp(-abs(p.y) * 175.0) * (1.0 - smoothstep(0.0, 0.5, abs(p.x)));
    float rayV = exp(-abs(p.x) * 175.0) * (1.0 - smoothstep(0.0, 0.5, abs(p.y)));
    float star = clamp(rayH + rayV, 0.0, 1.0);

    float shape = mix(core + halo, core * 1.15 + star * 1.5, vGlint);
    gl_FragColor = vec4(vColor * shape * uBoost * 1.02, vAlpha * clamp(shape * 1.2, 0.0, 1.5));
  }
`;

const TREE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uPointScale;
  uniform float uPixelRatio;
  uniform float uPulse;

  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aDeposit;
  attribute float aSpeed;
  attribute float aGlint;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlint;

  void main() {
    // Each spark only exists after a weaver head has swept past its place.
    // It settles out of the tail with a tiny swirl, then stays as part of the tree.
    float age = uTime - aDeposit;
    float local = clamp(age / 0.28, 0.0, 1.0);
    float born = local * local * (3.0 - 2.0 * local);
    float arriving = (1.0 - local) * (1.0 - local);

    float r = length(position.xz) * (1.0 + arriving * 0.05);
    float a = atan(position.x, position.z);
    a += arriving * (0.2 + 0.12 * sin(aPhase));

    vec3 p = vec3(sin(a) * r, position.y + arriving * sin(aPhase * 1.7) * 0.05, cos(a) * r);
    p.y += sin(uTime * 0.85 + aPhase) * 0.014;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float tw = 0.62 + 0.28 * sin(uTime * aSpeed + aPhase) + 0.18 * sin(uTime * aSpeed * 2.31 + aPhase * 1.9);
    float size = aSize * (0.76 + 0.27 * tw + 0.22 * uPulse + 0.06 * aGlint);
    gl_PointSize = max(1.0, size * uPointScale * uPixelRatio / max(0.8, -mv.z));

    vColor = aColor * (0.97 + 0.3 * uPulse);
    // A spark is born quiet. While it is still part of the tail it stays dimmer
    // than the comet ribbon; once the tail has moved on it matures into the
    // jewel-bright tree body.
    float mature = smoothstep(0.06, 1.15, age);
    vAlpha = uOpacity * born * mix(0.3, 1.0, mature) * clamp(0.34 + 0.5 * tw + 0.17 * uPulse, 0.12, 1.45);
    vGlint = aGlint;
  }
`;

const ARC_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uDrawScale;
  uniform float uPointScale;
  uniform float uPixelRatio;
  uniform float uPulse;

  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aU;
  attribute float aArc;
  attribute float aSpeed;
  attribute float aGlint;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlint;

  void main() {
    float draw = clamp(uDrawScale + aArc * 0.0, 0.0, 1.08);
    float visible = 1.0 - smoothstep(draw - 0.04, draw + 0.012, aU);
    float head = smoothstep(draw - 0.32, draw, aU);
    float tw = 0.45 + 0.55 * sin(uTime * aSpeed * 1.7 + aPhase);

    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = aSize * (0.86 + 0.26 * tw + 0.2 * uPulse + 0.1 * aGlint + 0.16 * head);
    gl_PointSize = max(1.0, size * uPointScale * uPixelRatio / max(0.8, -mv.z));

    vColor = aColor * (1.0 + 0.38 * head + 0.24 * uPulse);
    vAlpha = uOpacity * visible * (0.38 + 0.52 * tw) * (0.6 + 0.48 * head);
    vGlint = aGlint;
  }
`;

const BURST_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPointScale;
  uniform float uPixelRatio;
  uniform float uStart;
  uniform float uOpacity;

  attribute vec3 aDir;
  attribute vec3 aColor;
  attribute float aSpeed;
  attribute float aSize;
  attribute float aLife;
  attribute float aPhase;
  attribute float aGlint;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlint;

  void main() {
    float age = uTime - uStart;
    float q = clamp(age / aLife, 0.0, 1.0);
    float alive = step(0.0, age) * step(q, 0.999);

    float safeAge = max(age, 0.0);
    float travel = aSpeed * safeAge * exp(-safeAge * 0.55);
    vec3 p = position + aDir * (aSpeed * travel);
    p.y -= 0.21 * age * age;
    p.x += sin(aPhase + age * 1.6) * 0.12 * q;
    p.y += cos(aPhase * 1.3 + age * 1.35) * 0.1 * q;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float tw = 0.7 + 0.3 * sin(age * 15.0 * aPhase + aPhase);
    float size = aSize * (0.42 + 0.82 * (1.0 - q)) * (0.8 + 0.2 * tw);
    gl_PointSize = min(48.0 * uPixelRatio, max(1.0, size * uPointScale * uPixelRatio / max(0.8, -mv.z)));

    float fadeIn = smoothstep(0.0, 0.07, age);
    float fadeOut = 1.0 - smoothstep(0.48, 1.0, q);
    float nearFade = smoothstep(1.8, 3.8, -mv.z);
    vColor = aColor;
    vAlpha = uOpacity * alive * fadeIn * fadeOut * tw * nearFade * 1.15;
    vGlint = aGlint;
  }
`;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function makeSparkleField({ positions, colors, sizes, phases, speeds, pixelRatio, opacity = 1, twinkle = 0.6, boost = 1.6, renderOrder = 4 }) {
  const material = createSparkleMaterial({ pixelRatio, opacity, twinkle, boost });
  const points = createSparklePoints({ positions, colors, sizes, phases, speeds, material, renderOrder });
  return { points, material, baseOpacity: opacity };
}

function createBackdropTextureUniforms() {
  return { uTime: { value: 0 } };
}

const BACKDROP_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BACKDROP_FRAGMENT = /* glsl */ `
  uniform float uTime;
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
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.04 + vec2(7.1, 3.7); a *= 0.5; }
    return v;
  }

  void main() {
    vec2 uv = vUv;
    vec2 p = uv * vec2(1.78, 1.0);
    float t = uTime * 0.008;
    float n1 = fbm(p * 1.7 + vec2(t, -t * 0.25));
    float n2 = fbm(p * 3.3 - vec2(t * 1.3, t * 0.6) + 11.3);
    float n3 = fbm(vec2(p.x * 0.9 + 5.0, p.y * 1.5 + t * 0.5));

    vec3 col = vec3(0.0025, 0.0035, 0.008);
    col += vec3(0.008, 0.012, 0.03) * smoothstep(0.35, 0.82, n1);
    col += vec3(0.022, 0.008, 0.026) * pow(smoothstep(0.5, 0.9, n2), 2.0) * 0.55;
    col += vec3(0.004, 0.014, 0.022) * pow(smoothstep(0.42, 0.86, n3), 1.6) * (0.65 - p.y * 0.5);
    col += vec3(0.006, 0.008, 0.018) * exp(-length((uv - vec2(0.56, 0.42)) * vec2(1.3, 1.5)) * 3.0);

    // Soft horizontal aurora bands very far behind everything.
    float band = exp(-pow((uv.y - 0.38 - 0.1 * sin(uv.x * 4.0 + t * 3.0)) * 9.0, 2.0));
    col += vec3(0.003, 0.015, 0.024) * band * (0.35 + 0.65 * n1);

    float halo = 1.0 - smoothstep(0.45, 0.98, length((uv - 0.5) * vec2(1.15, 1.2))) * 0.8;
    col *= 0.35 + 0.65 * halo;

    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }
`;

function createRingTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const c = 256;
  ctx.clearRect(0, 0, 512, 512);
  ctx.globalCompositeOperation = 'lighter';

  const drawRing = (radius, width, alpha) => {
    const g = ctx.createRadialGradient(c, c, radius - width, c, c, radius + width);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.38, `rgba(255,255,255,${alpha * 0.35})`);
    g.addColorStop(0.52, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.68, `rgba(255,255,255,${alpha * 0.45})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, radius + width, 0, Math.PI * 2);
    ctx.fill();
  };
  drawRing(212, 18, 0.95);
  drawRing(170, 5, 0.42);
  drawRing(106, 3, 0.2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function ringPoints({ rx, rz, count, colorMain, colorAccent, rng }) {
  const positions = [];
  const colors = [];
  const sizes = [];
  const phases = [];
  const speeds = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * TAU;
    const jitter = rng.range(-0.025, 0.025);
    positions.push(Math.cos(a) * (rx + jitter), Math.sin(a) * (rz + jitter), rng.range(-0.03, 0.03));
    const isNode = i % 20 === 0;
    const col = isNode ? colorAccent : colorMain;
    colors.push(...brighten(col, isNode ? rng.range(1.2, 1.65) : rng.range(0.7, 1.15)));
    sizes.push(isNode ? rng.range(0.085, 0.13) : rng.range(0.016, 0.038));
    phases.push(rng.range(0, TAU));
    speeds.push(rng.range(1.0, 3.2));
  }
  return { positions, colors, sizes, phases, speeds };
}

/* -------------------------------------------------------------------------- */
/*  Scene                                                                      */
/* -------------------------------------------------------------------------- */

export function createGalaxyVisuals({ canvas, pixelRatio = 1, mobile = false }) {
  const rng = makeRng(25122026);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !mobile,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
    stencil: false,
  });
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#02040a');
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 140);

  const glowTex = createGlowTexture();
  const starTex = createStarGlowTexture();
  const ringTex = createRingTexture();

  const makeCanvasTexture = (w, h, paint) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    paint(g, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  // A real five-point golden Christmas star (top crown + little hanging stars).
  const star5Tex = makeCanvasTexture(384, 384, (g, S) => {
    const cx = S / 2;
    const cy = S / 2;
    const R = S * 0.35;
    const r = R * 0.41;
    const halo = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.16);
    halo.addColorStop(0, 'rgba(255,204,110,.52)');
    halo.addColorStop(0.42, 'rgba(255,182,76,.18)');
    halo.addColorStop(1, 'rgba(255,160,50,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, S, S);
    const pts = [];
    for (let i = 0; i < 10; i += 1) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? R : r;
      pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
    }
    const trace = () => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
      g.closePath();
    };
    g.save();
    g.shadowColor = 'rgba(255,188,80,.95)';
    g.shadowBlur = S * 0.055;
    const grad = g.createLinearGradient(0, cy - R, 0, cy + R);
    grad.addColorStop(0, '#fffcee');
    grad.addColorStop(0.38, '#ffe5a6');
    grad.addColorStop(0.8, '#ffd06f');
    grad.addColorStop(1, '#ffb548');
    g.fillStyle = grad;
    trace();
    g.fill();
    g.fill();
    g.restore();
    for (let i = 0; i < 10; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % 10];
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.closePath();
      g.fillStyle = i % 2 === 0 ? 'rgba(255,255,240,.2)' : 'rgba(160,86,20,.15)';
      g.fill();
    }
    trace();
    g.strokeStyle = 'rgba(255,247,215,.92)';
    g.lineWidth = S * 0.009;
    g.lineJoin = 'round';
    g.stroke();
    g.save();
    g.globalCompositeOperation = 'lighter';
    const core = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42);
    core.addColorStop(0, 'rgba(255,255,246,.9)');
    core.addColorStop(0.45, 'rgba(255,234,168,.35)');
    core.addColorStop(1, 'rgba(255,200,100,0)');
    g.fillStyle = core;
    g.beginPath();
    g.arc(cx, cy, R * 0.42, 0, TAU);
    g.fill();
    g.restore();
  });

  // Neutral glossy sphere; SpriteMaterial.color tints it to gold / ruby / aqua.
  const baubleTex = makeCanvasTexture(160, 160, (g, S) => {
    const c = S / 2;
    const rad = S * 0.37;
    const grd = g.createRadialGradient(S * 0.34, S * 0.29, S * 0.012, c, c, rad);
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(0.16, '#fafafa');
    grd.addColorStop(0.36, '#d9dce2');
    grd.addColorStop(0.59, '#a2a8b5');
    grd.addColorStop(0.79, '#535c6e');
    grd.addColorStop(0.93, '#202939');
    grd.addColorStop(1, '#0d1420');
    g.beginPath();
    g.arc(c, c, rad, 0, TAU);
    g.fillStyle = grd;
    g.fill();
    g.save();
    g.beginPath();
    g.arc(c, c, rad, 0, TAU);
    g.clip();
    // warm rim light at the lower right
    const rim = g.createRadialGradient(S * 0.7, S * 0.73, 0, S * 0.7, S * 0.73, S * 0.22);
    rim.addColorStop(0, 'rgba(255,255,255,.42)');
    rim.addColorStop(0.5, 'rgba(255,236,206,.14)');
    rim.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rim;
    g.fillRect(0, 0, S, S);
    // crisp specular highlight
    g.save();
    g.translate(S * 0.34, S * 0.3);
    g.rotate(-0.55);
    g.scale(1, 0.55);
    const hi = g.createRadialGradient(0, 0, 0, 0, 0, S * 0.105);
    hi.addColorStop(0, 'rgba(255,255,255,.95)');
    hi.addColorStop(0.5, 'rgba(255,255,255,.55)');
    hi.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hi;
    g.beginPath();
    g.arc(0, 0, S * 0.105, 0, TAU);
    g.fill();
    g.restore();
    g.restore();
  });

  // Six-armed snowflake with tiny side branches.
  const snowflakeTex = makeCanvasTexture(128, 128, (g, S) => {
    const c = S / 2;
    g.save();
    g.translate(c, c);
    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.lineCap = 'round';
    g.shadowColor = 'rgba(190,235,255,.9)';
    g.shadowBlur = 5;
    for (let k = 0; k < 6; k += 1) {
      g.save();
      g.rotate((k * Math.PI) / 3);
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -S * 0.4);
      g.stroke();
      g.lineWidth = 2.1;
      for (const [yy, len] of [[-S * 0.17, S * 0.095], [-S * 0.28, S * 0.07]]) {
        for (const dir of [-1, 1]) {
          g.beginPath();
          g.moveTo(0, yy);
          g.lineTo(dir * len, yy - len * 0.72);
          g.stroke();
        }
      }
      g.restore();
    }
    g.fillStyle = 'rgba(255,255,255,.95)';
    g.beginPath();
    g.arc(0, 0, S * 0.045, 0, TAU);
    g.fill();
    g.restore();
  });

  // Hand-painted stocking & bell baubles for the festive final tableau.
  const stockingTex = makeCanvasTexture(192, 256, (g, W, H) => {
    g.save();
    g.translate(0, 8);
    // hanging loop
    g.strokeStyle = '#ffd99a';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(96, 18, 11, Math.PI * 0.1, Math.PI * 0.92);
    g.stroke();
    // stocking body
    g.save();
    g.shadowColor = 'rgba(255,82,102,.55)';
    g.shadowBlur = 14;
    const body = g.createLinearGradient(44, 62, 160, 210);
    body.addColorStop(0, '#ff7a83');
    body.addColorStop(0.4, '#f13f57');
    body.addColorStop(1, '#b9173a');
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(56, 66);
    g.lineTo(129, 66);
    g.bezierCurveTo(128, 105, 129, 136, 140, 150);
    g.bezierCurveTo(163, 152, 177, 168, 172, 190);
    g.bezierCurveTo(165, 212, 130, 224, 100, 220);
    g.bezierCurveTo(70, 216, 50, 202, 47, 180);
    g.bezierCurveTo(42, 138, 54, 104, 56, 66);
    g.closePath();
    g.fill();
    g.restore();
    // golden toe & heel
    g.save();
    g.fillStyle = '#ffd890';
    g.beginPath();
    g.ellipse(147, 198, 27, 22, 0.2, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(67, 189, 17, 24, 0.3, 0, TAU);
    g.fill();
    g.restore();
    // snowflake embroidery
    g.save();
    g.translate(91, 138);
    g.strokeStyle = 'rgba(255,238,206,.92)';
    g.lineWidth = 2.3;
    g.lineCap = 'round';
    for (let k = 0; k < 6; k += 1) {
      g.save();
      g.rotate((k * Math.PI) / 3);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -20);
      g.stroke();
      g.beginPath();
      g.moveTo(0, -11);
      g.lineTo(6, -17);
      g.moveTo(0, -11);
      g.lineTo(-6, -17);
      g.stroke();
      g.restore();
    }
    g.restore();
    // fluffy white cuff
    g.save();
    g.shadowColor = 'rgba(255,255,255,.6)';
    g.shadowBlur = 10;
    const cuff = g.createLinearGradient(0, 44, 0, 96);
    cuff.addColorStop(0, '#ffffff');
    cuff.addColorStop(0.55, '#fff3dc');
    cuff.addColorStop(1, '#e9c99d');
    g.fillStyle = cuff;
    g.beginPath();
    g.roundRect(42, 48, 100, 40, 18);
    g.fill();
    g.restore();
    for (let i = 0; i < 6; i += 1) {
      g.fillStyle = 'rgba(255,255,255,.95)';
      g.beginPath();
      g.arc(53 + i * 17, 88, 8, 0, TAU);
      g.fill();
    }
    g.restore();
  });

  const bellTex = makeCanvasTexture(192, 224, (g) => {
    // bow loops
    g.save();
    g.lineCap = 'round';
    g.shadowColor = 'rgba(255,60,80,.5)';
    g.shadowBlur = 8;
    for (const side of [-1, 1]) {
      g.save();
      g.translate(96, 42);
      g.scale(side, 1);
      g.fillStyle = '#e73350';
      g.beginPath();
      g.moveTo(2, 0);
      g.bezierCurveTo(24, -30, 62, -26, 46, 4);
      g.bezierCurveTo(32, 24, 10, 13, 2, 0);
      g.fill();
      g.strokeStyle = 'rgba(255,214,160,.55)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(13, 0);
      g.quadraticCurveTo(32, -14, 42, -2);
      g.stroke();
      g.restore();
    }
    g.fillStyle = '#ffd783';
    g.beginPath();
    g.ellipse(96, 43, 12, 15, 0, 0, TAU);
    g.fill();
    g.restore();
    // bell body
    g.save();
    const grad = g.createLinearGradient(35, 58, 165, 185);
    grad.addColorStop(0, '#fff7d0');
    grad.addColorStop(0.24, '#ffd78a');
    grad.addColorStop(0.55, '#e5a84e');
    grad.addColorStop(0.8, '#ffe0a1');
    grad.addColorStop(1, '#b7782e');
    g.fillStyle = grad;
    g.shadowColor = 'rgba(255,193,95,.6)';
    g.shadowBlur = 16;
    g.beginPath();
    g.moveTo(96, 58);
    g.bezierCurveTo(63, 56, 63, 87, 57, 112);
    g.bezierCurveTo(55, 135, 44, 155, 29, 173);
    g.quadraticCurveTo(96, 195, 163, 173);
    g.bezierCurveTo(148, 155, 137, 135, 135, 112);
    g.bezierCurveTo(129, 87, 129, 56, 96, 58);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,238,186,.75)';
    g.lineWidth = 2;
    g.stroke();
    g.restore();
    // embossed bell rim
    g.save();
    g.strokeStyle = 'rgba(106,57,17,.38)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(33, 170);
    g.quadraticCurveTo(96, 191, 159, 170);
    g.stroke();
    g.fillStyle = '#c88a3c';
    g.beginPath();
    g.arc(96, 190, 12, 0, TAU);
    g.fill();
    g.fillStyle = '#ffe4a1';
    g.beginPath();
    g.arc(92, 186, 4.5, 0, TAU);
    g.fill();
    g.restore();
    // small etched star
    g.save();
    g.translate(96, 126);
    g.fillStyle = 'rgba(255,250,220,.7)';
    g.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const ra = i % 2 === 0 ? 20 : 8;
      const an = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = Math.cos(an) * ra;
      const py = Math.sin(an) * ra;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
    g.restore();
  });

  const timedMaterials = [];
  const registerTimed = (material) => {
    timedMaterials.push(material);
    return material;
  };

  /* ------------------------------ backdrop ------------------------------- */

  const backdropMaterial = new THREE.ShaderMaterial({
    uniforms: createBackdropTextureUniforms(),
    vertexShader: BACKDROP_VERTEX,
    fragmentShader: BACKDROP_FRAGMENT,
    depthWrite: false,
    depthTest: false,
  });
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(86, 50), backdropMaterial);
  backdrop.position.set(0, 5, -25);
  backdrop.renderOrder = -100;
  backdrop.frustumCulled = false;
  scene.add(backdrop);

  // Frozen starfield around the whole stage.
  {
    const positions = [];
    const colors = [];
    const sizes = [];
    const phases = [];
    const speeds = [];
    for (let i = 0; i < (mobile ? 1300 : 2200); i += 1) {
      const a = rng.range(0, TAU);
      const radius = rng.range(5.5, 26);
      positions.push(
        Math.cos(a) * radius,
        rng.range(-2, 18),
        Math.sin(a) * radius - rng.range(2, 9),
      );
      const c = pickColor(rng, [
        ['ivory', 0.42],
        ['warm', 0.24],
        ['ice', 0.22],
        ['lavender', 0.08],
        ['rose', 0.04],
      ]);
      colors.push(...brighten(c, rng.range(0.45, 1.15) * (rng.next() < 0.04 ? 1.45 : 1)));
      sizes.push(rng.range(0.028, 0.08) * (rng.next() < 0.05 ? 1.35 : 1));
      phases.push(rng.range(0, TAU));
      speeds.push(rng.range(0.3, 1.7));
    }
    const stars = makeSparkleField({
      positions,
      colors,
      sizes,
      phases,
      speeds,
      pixelRatio,
      opacity: 0.6,
      twinkle: 0.72,
      boost: 1.12,
      renderOrder: -5,
    });
    registerTimed(stars.material);
    stars.material.uniforms.uOpacity.value = stars.baseOpacity;
    scene.add(stars.points);
  }

  /* ------------------------------ portal --------------------------------- */

  const portal = new THREE.Group();
  portal.position.set(0, 2.3, 0);
  scene.add(portal);

  const portalDisc = new THREE.Group();
  portalDisc.rotation.x = -0.12;
  portal.add(portalDisc);

  const portalDiscField = (() => {
    const positions = [];
    const colors = [];
    const sizes = [];
    const phases = [];
    const speeds = [];
    const count = mobile ? 1700 : 2700;
    for (let i = 0; i < count; i += 1) {
      const r = 0.12 + Math.pow(rng.next(), 0.62) * 2.15;
      const arm = rng.int(0, 2);
      const angle = arm * (TAU / 3) + r * 2.65 + rng.range(-0.34, 0.34) * (1.25 - r * 0.12);
      positions.push(
        Math.cos(angle) * r,
        rng.range(-0.085, 0.085) * (1.1 - r * 0.14),
        Math.sin(angle) * r,
      );
      const col = r < 0.6
        ? pickColor(rng, [['ivory', 0.75], ['warm', 0.25]])
        : r < 1.5
          ? pickColor(rng, [['gold', 0.36], ['warm', 0.22], ['ivory', 0.3], ['ice', 0.12]])
          : pickColor(rng, [['ice', 0.34], ['gold', 0.25], ['ivory', 0.24], ['rose', 0.1], ['cyan', 0.07]]);
      colors.push(...brighten(col, rng.range(0.82, 1.35) * (r < 0.7 ? 1.1 : 1)));
      sizes.push(rng.range(0.022, 0.055) * (rng.next() < 0.04 ? 1.4 : 1));
      phases.push(rng.range(0, TAU));
      speeds.push(rng.range(0.9, 3.0));
    }
    const field = makeSparkleField({
      positions,
      colors,
      sizes,
      phases,
      speeds,
      pixelRatio,
      opacity: 1,
      twinkle: 0.42,
      boost: 1.34,
      renderOrder: 4,
    });
    registerTimed(field.material);
    portalDisc.add(field.points);
    return field;
  })();

  const portalCoreGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color('#ffe3ae').multiplyScalar(1.15),
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const portalCoreGlow = new THREE.Sprite(portalCoreGlowMat);
  portalCoreGlow.scale.setScalar(1.85);
  portalCoreGlow.position.y = 0.02;
  portalDisc.add(portalCoreGlow);

  const portalCoreStarMat = new THREE.SpriteMaterial({
    map: starTex,
    color: new THREE.Color('#fff3d6'),
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const portalCoreStar = new THREE.Sprite(portalCoreStarMat);
  portalCoreStar.scale.setScalar(2.25);
  portalCoreStar.position.y = 0.04;
  portalCoreStar.renderOrder = 9;
  portalDisc.add(portalCoreStar);

  const portalRings = [];
  const portalRingSpecs = [
    { rx: 2.95, rz: 2.25, tiltX: 0.11, tiltZ: -0.1, speed: 0.1, color: PALETTE.warm, accent: PALETTE.ivory },
    { rx: 2.25, rz: 1.47, tiltX: 0.86, tiltZ: 0.32, speed: -0.19, color: PALETTE.ice, accent: PALETTE.ivory },
    { rx: 2.4, rz: 1.62, tiltX: -0.88, tiltZ: -0.43, speed: 0.15, color: PALETTE.gold, accent: PALETTE.rose },
    { rx: 3.12, rz: 2.4, tiltX: 0.13, tiltZ: 0.36, speed: -0.085, color: PALETTE.cyan, accent: PALETTE.ivory },
  ];
  portalRingSpecs.forEach((spec, index) => {
    const tilt = new THREE.Group();
    tilt.rotation.set(spec.tiltX, 0, spec.tiltZ);
    portal.add(tilt);
    const spin = new THREE.Group();
    tilt.add(spin);

    const ringField = ringPoints({
      rx: spec.rx,
      rz: spec.rz,
      count: mobile ? 380 : 620,
      colorMain: spec.color,
      colorAccent: spec.accent,
      rng,
    });
    const field = makeSparkleField({
      ...ringField,
      pixelRatio,
      opacity: 1,
      twinkle: 0.5,
      boost: 1.38,
      renderOrder: 6,
    });
    registerTimed(field.material);
    spin.add(field.points);

    const torusMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(index % 2 === 0 ? '#ffd995' : spec.color).lerp(new THREE.Color('#ffe8ba'), 0.16),
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const torus = new THREE.Mesh(new THREE.TorusGeometry(1, 0.0058, 5, 150), torusMat);
    torus.scale.set(spec.rx, spec.rz, 1);
    spin.add(torus);

    portalRings.push({ tilt, spin, field, torus, torusMat, speed: spec.speed, phase: index * 1.4 });
  });

  /* ------------------------------ floor galaxy --------------------------- */

  const floorGroup = new THREE.Group();
  floorGroup.position.y = 0.07;
  scene.add(floorGroup);

  const floorField = (() => {
    const positions = [];
    const colors = [];
    const sizes = [];
    const phases = [];
    const speeds = [];
    const baseCount = mobile ? 4000 : 6200;

    for (let i = 0; i < baseCount; i += 1) {
      const r = 0.5 + Math.pow(rng.next(), 1.48) * 4.7;
      const arm = rng.int(0, 2);
      const angle = arm * (TAU / 3) + r * 1.3 + rng.range(-0.36, 0.36) * (1.3 - r * 0.12);
      positions.push(Math.cos(angle) * r, rng.range(-0.055, 0.055), Math.sin(angle) * r);
      const col = r < 1.45
        ? pickColor(rng, [['ice', 0.42], ['ivory', 0.3], ['cyan', 0.16], ['gold', 0.12]])
        : r < 3.2
          ? pickColor(rng, [['gold', 0.3], ['ice', 0.26], ['cyan', 0.16], ['ivory', 0.22], ['rose', 0.06]])
          : pickColor(rng, [['gold', 0.38], ['ivory', 0.24], ['ice', 0.2], ['cyan', 0.1], ['rose', 0.08]]);
      colors.push(...brighten(col, rng.range(0.78, 1.42)));
      sizes.push(rng.range(0.024, 0.058) * (rng.next() < 0.035 ? 1.4 : 1));
      phases.push(rng.range(0, TAU));
      speeds.push(rng.range(0.9, 2.8));
    }

    // Concentric ring bands — the shimmering "galaxy pool" around the trunk.
    const bands = [1.45, 2.0, 2.55, 3.15, 3.82, 4.5, 5.15];
    const bandCount = mobile ? 130 : 195;
    bands.forEach((band, bandIndex) => {
      for (let j = 0; j < bandCount; j += 1) {
        const angle = rng.range(0, TAU);
        const r = band + rng.range(-0.055, 0.055);
        positions.push(Math.cos(angle) * r, rng.range(-0.03, 0.03), Math.sin(angle) * r);
        const col = bandIndex % 2 === 0
          ? pickColor(rng, [['ice', 0.46], ['cyan', 0.24], ['ivory', 0.3]])
          : pickColor(rng, [['gold', 0.5], ['warm', 0.24], ['ivory', 0.26]]);
        colors.push(...brighten(col, rng.range(0.84, 1.44)));
        sizes.push(rng.range(0.026, 0.058));
        phases.push(rng.range(0, TAU));
        speeds.push(rng.range(0.8, 2.5));
      }
    });

    const field = makeSparkleField({
      positions,
      colors,
      sizes,
      phases,
      speeds,
      pixelRatio,
      opacity: 1,
      twinkle: 0.68,
      boost: 1.4,
      renderOrder: 4,
    });
    registerTimed(field.material);
    floorGroup.add(field.points);
    return field;
  })();

  const floorRingLines = [];
  [1.65, 2.35, 3.05, 3.78, 4.52, 5.22].forEach((radius, index) => {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(index % 2 ? '#ffd794' : '#91e6ff'),
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.011, 4, 200), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.035;
    floorGroup.add(mesh);
    floorRingLines.push({ mesh, material, radius, phase: index * 0.8 });
  });

  const floorGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: new THREE.Color('#ffd08b'),
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), floorGlowMat);
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.scale.set(11.5, 9.4, 1);
  floorGlow.position.y = -0.02;
  floorGlow.renderOrder = 1;
  floorGroup.add(floorGlow);

  const floorBlueGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: new THREE.Color('#59d5ff'),
    transparent: true,
    opacity: 0.1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const floorBlueGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), floorBlueGlowMat);
  floorBlueGlow.rotation.x = -Math.PI / 2;
  floorBlueGlow.scale.set(6.6, 5.2, 1);
  floorBlueGlow.position.y = 0.02;
  floorBlueGlow.renderOrder = 2;
  floorGroup.add(floorBlueGlow);

  /* ------------------------------ gold cone ------------------------------ */

  const coneGroup = new THREE.Group();
  coneGroup.position.y = 0.16;
  scene.add(coneGroup);
  const coneField = (() => {
    const positions = [];
    const colors = [];
    const sizes = [];
    const phases = [];
    const speeds = [];
    for (let i = 0; i < 880; i += 1) {
      const u = Math.pow(rng.next(), 0.86);
      const y = u * 1.28;
      const radius = (1 - u) * 0.42 * (0.80 + rng.next() * 0.22);
      const angle = rng.range(0, TAU);
      positions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      const c = pickColor(rng, [['gold', 0.5], ['warm', 0.3], ['ivory', 0.2]]);
      colors.push(...brighten(c, rng.range(0.88, 1.4)));
      sizes.push(rng.range(0.024, 0.054));
      phases.push(rng.range(0, TAU));
      speeds.push(rng.range(1.5, 3.8));
    }
    const field = makeSparkleField({
      positions,
      colors,
      sizes,
      phases,
      speeds,
      pixelRatio,
      opacity: 1,
      twinkle: 0.68,
      boost: 1.28,
      renderOrder: 5,
    });
    registerTimed(field.material);
    coneGroup.add(field.points);
    return field;
  })();

  const coneGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color('#ffd07b'),
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coneGlow = new THREE.Sprite(coneGlowMat);
  coneGlow.position.set(0, 0.58, 0);
  coneGlow.scale.setScalar(1.35);
  coneGroup.add(coneGlow);

  /* ------------------------------ fountain arcs --------------------------- */

  const arcRoot = new THREE.Group();
  scene.add(arcRoot);

  const ARC_COUNT = 28;
  const ARC_STEPS = 126;
  const arcPointsData = [];
  const arcLines = [];
  const arcRng = makeRng(7212026);

  for (let arcIndex = 0; arcIndex < ARC_COUNT; arcIndex += 1) {
    const azimuth = -Math.PI + (arcIndex / ARC_COUNT) * TAU + arcRng.range(-0.09, 0.09);
    // The peacock-wing profile is tallest at the left/right edges.
    const wing = Math.abs(Math.sin(azimuth));
    const radius = mix(3.05, 5.55, Math.pow(wing, 0.8)) + arcRng.range(-0.32, 0.32);
    const peak = mix(2.95, 4.75, Math.pow(wing, 0.72)) + arcRng.range(-0.24, 0.28);
    const ax = Math.cos(azimuth);
    const az = Math.sin(azimuth);
    const phase = arcRng.range(0, TAU);
    const linePositions = [];
    const lineColors = [];

    for (let step = 0; step < ARC_STEPS; step += 1) {
      const s = step / (ARC_STEPS - 1);
      const radial = radius * Math.pow(s, 0.92);
      const y = 0.98 * Math.pow(1 - s, 1.8) + peak * Math.sin(Math.PI * Math.pow(s, 0.82)) * (1 - 0.12 * s);
      const cx = ax * radial;
      const cz = az * radial;
      const c = mixRgb(PALETTE.gold, PALETTE.ivory, smoothstep(0.05, 0.42, s));
      const tipColor = mixRgb(c, wing > 0.6 ? PALETTE.ice : PALETTE.rose, smoothstep(0.42, 0.92, s) * 0.75);
      linePositions.push(cx, y, cz);
      lineColors.push(...brighten(tipColor, 0.98));

      const copies = step % 2 === 0 ? 3 : 2;
      for (let copy = 0; copy < copies; copy += 1) {
        const jitter = arcRng.range(-0.07, 0.07);
        const vertical = arcRng.range(-0.065, 0.065);
        const col = s > 0.45 && arcRng.next() < 0.22
          ? pickColor(arcRng, [['rose', 0.4], ['lavender', 0.3], ['ice', 0.3]])
          : arcRng.next() < 0.16
            ? pickColor(arcRng, [['gold', 0.6], ['amber', 0.4]])
            : pickColor(arcRng, [['ivory', 0.62], ['warm', 0.3], ['ice', 0.08]]);
        arcPointsData.push({
          x: cx - az * jitter + ax * vertical * 0.4,
          y: y + vertical,
          z: cz + ax * jitter + az * vertical * 0.4,
          color: brighten(col, arcRng.range(0.8, 1.35)),
          size: arcRng.range(0.022, 0.052) * (arcRng.next() < 0.03 ? 1.45 : 1),
          phase: arcRng.range(0, TAU),
          u: clamp01(s + arcRng.range(-0.012, 0.012)),
          arc: arcIndex,
          speed: arcRng.range(0.8, 2.2),
          glint: arcRng.next() < 0.03 ? 1 : 0,
        });
      }
    }

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineColors, 3));
    const lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    line.frustumCulled = false;
    line.renderOrder = 4;
    arcRoot.add(line);
    arcLines.push({ line, material: lineMat, geometry: lineGeo, phase });
  }

  const arcMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDrawScale: { value: 0 },
      uPointScale: { value: 1200 },
      uPixelRatio: { value: pixelRatio },
      uPulse: { value: 0 },
      uBoost: { value: 1.45 },
    },
    vertexShader: ARC_VERTEX,
    fragmentShader: GLINT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  registerTimed(arcMaterial);
  const arcGeometry = new THREE.BufferGeometry();
  arcGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(arcPointsData.flatMap((p) => [p.x, p.y, p.z]), 3),
  );
  arcGeometry.setAttribute(
    'aColor',
    new THREE.Float32BufferAttribute(arcPointsData.flatMap((p) => p.color), 3),
  );
  arcGeometry.setAttribute('aSize', new THREE.Float32BufferAttribute(arcPointsData.map((p) => p.size), 1));
  arcGeometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(arcPointsData.map((p) => p.phase), 1));
  arcGeometry.setAttribute('aU', new THREE.Float32BufferAttribute(arcPointsData.map((p) => p.u), 1));
  arcGeometry.setAttribute('aArc', new THREE.Float32BufferAttribute(arcPointsData.map((p) => p.arc), 1));
  arcGeometry.setAttribute('aSpeed', new THREE.Float32BufferAttribute(arcPointsData.map((p) => p.speed), 1));
  arcGeometry.setAttribute('aGlint', new THREE.Float32BufferAttribute(arcPointsData.map((p) => p.glint), 1));
  const arcPoints = new THREE.Points(arcGeometry, arcMaterial);
  arcPoints.frustumCulled = false;
  arcPoints.renderOrder = 6;
  arcRoot.add(arcPoints);

  const fountainCoreMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color('#fff0cf').multiplyScalar(1.1),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fountainCore = new THREE.Sprite(fountainCoreMat);
  fountainCore.position.set(0, 1.15, 0);
  fountainCore.scale.setScalar(2.2);
  arcRoot.add(fountainCore);

  // The old 28-arc fountain is retired. Its geometry is never shown; the only
  // moving agents of the build are the two long-tailed weavers below.
  arcRoot.visible = false;

  /* ----------------------------- twin weavers ----------------------------- */

  const weaverRoot = new THREE.Group();
  scene.add(weaverRoot);

  const WEAVE_DURATION = WEAVE_END - WEAVE_START;
  const WEAVE_ANGLE0 = 0.35;
  const WEAVE_TRAIL_LIFE = mobile ? 0.44 : 0.56;
  const WEAVE_TRAIL_SAMPLES = mobile ? 92 : 132;
  const WEAVE_SPARKS = mobile ? 76 : 128;
  const WEAVER_ANGULAR_SPEED = (TAU * WEAVE_TURNS) / WEAVE_DURATION;
  const WEAVER_BASE_Y = 0.7;
  const WEAVER_TOP_Y = 6.74;
  const weavePoint = (t, which, out) => {
    const p = clamp01((t - WEAVE_START) / WEAVE_DURATION);
    const yBase = mix(WEAVER_BASE_Y, WEAVER_TOP_Y, Math.pow(p, 1.04));
    const baseR = Math.max(0.04, coneRadius(yBase) * 1.085);
    // Ignition: the points shoot out of the golden cone, swing wide around
    // the nursery ring, then wind inwards along the future tree silhouette.
    const launch = smooth01(0.0, 0.115, p);
    const grow = Math.pow(launch, 0.72);
    const theta = WEAVE_ANGLE0 + TAU * WEAVE_TURNS * p + which * Math.PI;
    const flutter = 1 + 0.055 * Math.sin(theta * 3.0 + which * 1.6) + 0.025 * Math.sin(theta * 6.0 - 0.5);
    const r = Math.max(0.032, baseR * grow * flutter * (which ? 0.955 : 1));
    out[0] = Math.sin(theta) * r;
    out[1] =
      yBase +
      0.08 * Math.sin(theta * 2.0 + p * 10.0 + which * 1.3) * launch +
      (1 - launch) * 0.05 * which;
    out[2] = Math.cos(theta) * r;
    return out;
  };

  /** Time at which a fixed point on the tree gets swept by one of the heads. */
  const weaveDepositTime = (x, y, z) => {
    const q = clamp01((y - WEAVER_BASE_Y) / (WEAVER_TOP_Y - WEAVER_BASE_Y));
    const p = Math.pow(q, 1 / 1.04);
    const tHead = WEAVE_START + p * WEAVE_DURATION;
    const theta = WEAVE_ANGLE0 + TAU * WEAVE_TURNS * p;
    const phi = Math.atan2(x, z);
    let delta = phi - theta;
    delta = ((delta + Math.PI) % TAU + TAU) % TAU - Math.PI;
    // Two heads sit half a turn apart, so the nearest one is never more than π away.
    const delay = Math.min(Math.PI, Math.abs(delta)) / WEAVER_ANGULAR_SPEED;
    return tHead + delay + rng.range(-0.022, 0.022);
  };

  const WEAVER_STYLES = [
    {
      rgb: PALETTE.gold,
      white: PALETTE.ivory,
      glow: new THREE.Color('#ffd184'),
      tint: '#ffe0a4',
    },
    {
      rgb: PALETTE.ice,
      white: PALETTE.ivory,
      glow: new THREE.Color('#9ee8ff'),
      tint: '#c9f2ff',
    },
  ];

  const weaverTrailRibbons = [];
  const weaverCometRibbons = [];
  const weaverTrailSparkles = [];
  const weaverHeads = [];

  WEAVER_STYLES.forEach((style, which) => {
    // Three offset luminous threads make each tail read as a thick, hot comet
    // ribbon instead of a 1px line: one bright core, two soft halo strands.
    for (let layer = 0; layer < 3; layer += 1) {
      const count = WEAVE_TRAIL_SAMPLES;
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      for (let j = 0; j < count; j += 1) {
        const s = j / (count - 1);
        const fade = Math.pow(1 - s, 1.5);
        const c = mixRgb(style.rgb, style.white, layer === 0 ? 0.2 + 0.22 * (1 - s) : 0.12);
        const strength = layer === 0 ? 0.028 + 0.3 * fade : 0.012 + 0.09 * fade;
        colors[j * 3] = c[0] * strength;
        colors[j * 3 + 1] = c[1] * strength;
        colors[j * 3 + 2] = c[2] * strength;
      }
      geometry.attributes.color.needsUpdate = true;
      const material = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      line.frustumCulled = false;
      line.renderOrder = 7;
      weaverRoot.add(line);
      weaverTrailRibbons.push({ which, layer, line, geometry, material, positions });
    }

    // Camera-facing luminous ribbon: a true tapered comet tail (the WebGL
    // line primitive is stuck at 1px, so the body of the tail needs triangles).
    {
      const count = WEAVE_TRAIL_SAMPLES;
      const positions = new Float32Array(count * 2 * 3);
      const colors = new Float32Array(count * 2 * 3);
      const indices = [];
      for (let j = 0; j < count; j += 1) {
        const s = j / (count - 1);
        const warm = Math.pow(1 - s, 3.0);
        const c = mixRgb(style.rgb, style.white, 0.06 + 0.22 * warm);
        const strength = 0.028 + 0.28 * Math.pow(1 - s, 1.22);
        for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
          const k = (j * 2 + sideIndex) * 3;
          colors[k] = c[0] * strength;
          colors[k + 1] = c[1] * strength;
          colors[k + 2] = c[2] * strength;
        }
        if (j < count - 1) {
          const a = j * 2;
          const b = a + 1;
          const c2 = a + 2;
          const d = a + 3;
          indices.push(a, b, c2, b, d, c2);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.setIndex(indices);
      const material = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      weaverRoot.add(mesh);
      weaverCometRibbons.push({ which, mesh, geometry, material, positions, width: mobile ? 0.045 : 0.055 });
    }

    // Sparks shed along the tail. They are re-positioned every frame from the
    // analytic path, so timeline seeking reproduces exactly the same tail.
    const positions = [];
    const colors = [];
    const sizes = [];
    const phases = [];
    const speeds = [];
    const meta = [];
    for (let i = 0; i < WEAVE_SPARKS; i += 1) {
      const s = Math.pow(rng.next(), 1.42);
      const ang = rng.range(0, TAU);
      const jr = rng.range(0.018, 0.14) * (0.5 + s * 0.9);
      const glint = rng.next() < 0.12 ? 1 : 0;
      positions.push(0, 0, 0);
      const col = mixRgb(style.rgb, PALETTE.ivory, rng.range(0.1, 0.6));
      colors.push(...brighten(col, rng.range(0.88, 1.42)));
      sizes.push(rng.range(0.028, 0.056) * (glint ? 2.0 : 1));
      phases.push(rng.range(0, TAU));
      speeds.push(rng.range(1.4, 4.2));
      meta.push({ s, dx: Math.cos(ang) * jr, dy: rng.range(-0.065, 0.065), dz: Math.sin(ang) * jr });
    }
    const field = makeSparkleField({
      positions,
      colors,
      sizes,
      phases,
      speeds,
      pixelRatio,
      opacity: 1,
      twinkle: 0.78,
      boost: 1.55,
      renderOrder: 8,
    });
    registerTimed(field.material);
    weaverRoot.add(field.points);
    weaverTrailSparkles.push({ which, field, meta });

    const head = new THREE.Group();
    const haloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: style.glow,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.setScalar(2.7);
    const coreMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: style.glow,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Sprite(coreMat);
    core.scale.setScalar(1.05);
    const starMat = new THREE.SpriteMaterial({
      map: starTex,
      color: new THREE.Color(style.tint),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const star = new THREE.Sprite(starMat);
    star.scale.setScalar(1.05);
    head.add(halo, core, star);
    weaverRoot.add(head);
    weaverHeads.push({ which, head, halo, core, star, haloMat, coreMat, starMat });
  });

  /* --------------------------------- tree --------------------------------- */

  const treeGroup = new THREE.Group();
  scene.add(treeGroup);

  const treeHazeMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color('#7cdcff'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const treeHaze = new THREE.Sprite(treeHazeMat);
  treeHaze.position.set(0, 3.55, -1.0);
  treeHaze.scale.set(5.6, 6.8, 1);
  treeHaze.renderOrder = 2;
  scene.add(treeHaze);

  function coneRadius(y) {
    const q = clamp01((y - 0.55) / (6.75 - 0.55));
    return 0.048 + 2.42 * Math.pow(1 - q, 1.06) * (1 + 0.035 * Math.sin(q * 34));
  }

  const treeData = {
    positions: [],
    colors: [],
    sizes: [],
    phases: [],
    delays: [],
    speeds: [],
    glints: [],
  };

  const treeColorWeights = [
    ['aqua', 0.32],
    ['cyan', 0.25],
    ['ice', 0.16],
    ['blue', 0.06],
    ['ivory', 0.06],
    ['gold', 0.08],
    ['warm', 0.03],
    ['rose', 0.015],
    ['lavender', 0.015],
  ];
  const tierColorWeights = [
    ['aqua', 0.38],
    ['cyan', 0.27],
    ['ice', 0.14],
    ['blue', 0.05],
    ['ivory', 0.05],
    ['gold', 0.07],
    ['warm', 0.025],
    ['rose', 0.01],
    ['lavender', 0.005],
  ];
  const tierCrestWeights = [
    ['gold', 0.46],
    ['warm', 0.24],
    ['ivory', 0.22],
    ['aqua', 0.06],
    ['rose', 0.02],
  ];
  const coolStrandWeights = [
    ['aqua', 0.36],
    ['cyan', 0.24],
    ['ice', 0.24],
    ['ivory', 0.1],
    ['gold', 0.04],
    ['rose', 0.02],
  ];
  const warmStrandWeights = [
    ['gold', 0.28],
    ['warm', 0.22],
    ['ivory', 0.24],
    ['aqua', 0.12],
    ['cyan', 0.1],
    ['rose', 0.04],
  ];

  const addTreeParticle = (x, y, z, colorRgb, size, { glint = 0, boost = 1.0 } = {}) => {
    treeData.positions.push(x, y, z);
    treeData.colors.push(...brighten(colorRgb, boost));
    treeData.sizes.push(size * (glint ? 1 : 1));
    treeData.phases.push(rng.range(0, TAU));
    // Not a time-of-flight morph: the particle simply waits for a weaver to
    // sweep its azimuth at this height, then stays exactly where it was laid.
    treeData.delays.push(weaveDepositTime(x, y, z));
    treeData.speeds.push(rng.range(1.0, 3.3));
    treeData.glints.push(glint);
  };

  // 1) Ruffled light tiers — the iconic scalloped silhouette.
  const tierCount = 10;
  for (let tier = 0; tier < tierCount; tier += 1) {
    const f = (tier + 0.55) / tierCount;
    const y = mix(0.72, 6.58, Math.pow(f, 0.94));
    const radius = coneRadius(y);
    const lobes = 8 + (tier % 2);
    const wave = 0.215 * radius + 0.05;
    const count = Math.round(390 + radius * 165);
    const offset = tier * 0.67;
    for (let j = 0; j < count; j += 1) {
      const phi = (j / count) * TAU + offset;
      const lobeSignal = Math.cos(lobes * phi + tier * 0.8);
      const ruffle = 1 + 0.03 * Math.sin(5 * phi + tier * 1.4) + 0.052 * Math.max(0, lobeSignal);
      const x = Math.sin(phi) * radius * ruffle;
      const z = Math.cos(phi) * radius * ruffle;
      const py = y + wave * Math.cos(lobes * phi + tier * 0.8) + rng.range(-0.03, 0.03);
      const crest = lobeSignal > 0.2;
      const col = crest ? pickColor(rng, tierCrestWeights) : pickColor(rng, tierColorWeights);
      addTreeParticle(x, py, z, col, rng.range(0.019, 0.049), {
        boost: crest ? rng.range(1.12, 1.6) : rng.range(0.92, 1.34),
      });
    }

    // Fine blue-white inner ring, tucked just behind each ruffle.
    const insetCount = 92;
    for (let j = 0; j < insetCount; j += 1) {
      const phi = (j / insetCount) * TAU + offset + 0.2;
      const r2 = radius * 0.83;
      const x = Math.sin(phi) * r2;
      const z = Math.cos(phi) * r2;
      const py = y + 0.08 + wave * 0.45 * Math.cos(lobes * phi + tier * 0.8 + 0.6);
      const col = pickColor(rng, [['ice', 0.42], ['aqua', 0.22], ['cyan', 0.18], ['ivory', 0.12], ['gold', 0.04], ['rose', 0.02]]);
      addTreeParticle(x, py, z, col, rng.range(0.016, 0.036), { boost: rng.range(0.82, 1.28) });
    }
  }

  // 2) Draped spiral garlands that stitch the tiers together.
  const strandCount = 7;
  const strandSteps = 590;
  for (let strand = 0; strand < strandCount; strand += 1) {
    for (let j = 0; j < strandSteps; j += 1) {
      const u = j / (strandSteps - 1);
      const y = mix(0.62, 6.78, Math.pow(u, 0.96));
      const radius = coneRadius(y) * 1.032;
      const phi = u * TAU * 4.45 + strand * (TAU / strandCount) + 0.045 * Math.sin(u * 25 + strand);
      const drape = 0.075 * radius * Math.abs(Math.sin(phi * 0.5 + strand * 1.3));
      const x = Math.sin(phi) * radius;
      const z = Math.cos(phi) * radius;
      const cool = strand % 3 !== 1;
      const col = pickColor(rng, cool ? coolStrandWeights : warmStrandWeights);
      addTreeParticle(x, y - drape, z, col, rng.range(0.02, 0.044), {
        boost: cool ? rng.range(0.94, 1.38) : rng.range(0.96, 1.38),
      });
    }
  }

  // 3) Free-floating dust that fills the negative space of the cone.
  const dustCount = mobile ? 3000 : 4600;
  for (let i = 0; i < dustCount; i += 1) {
    const y = rng.range(0.5, 6.92);
    const radius = coneRadius(y) * rng.range(0.25, 1.05);
    const phi = rng.range(0, TAU);
    const col = pickColor(rng, treeColorWeights);
    addTreeParticle(
      Math.sin(phi) * radius,
      y + rng.range(-0.14, 0.14),
      Math.cos(phi) * radius,
      col,
      rng.range(0.014, 0.042),
      { boost: rng.range(0.82, 1.3) },
    );
  }

  // 4) Larger four-point glints that give the tree its jewellery-like sparkle.
  const glintCount = mobile ? 230 : 340;
  for (let i = 0; i < glintCount; i += 1) {
    const y = rng.range(0.72, 6.9);
    const radius = coneRadius(y) * rng.range(0.92, 1.055);
    const phi = rng.range(0, TAU);
    const col = pickColor(rng, [['gold', 0.26], ['warm', 0.08], ['ivory', 0.1], ['ice', 0.17], ['cyan', 0.19], ['aqua', 0.18], ['rose', 0.02]]);
    addTreeParticle(
      Math.sin(phi) * radius,
      y + rng.range(-0.08, 0.08),
      Math.cos(phi) * radius,
      col,
      rng.range(0.105, 0.175),
      { glint: 1, boost: rng.range(1.35, 1.8) },
    );
  }

  const treeGeometry = new THREE.BufferGeometry();
  treeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(treeData.positions, 3));
  treeGeometry.setAttribute('aColor', new THREE.Float32BufferAttribute(treeData.colors, 3));
  treeGeometry.setAttribute('aSize', new THREE.Float32BufferAttribute(treeData.sizes, 1));
  treeGeometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(treeData.phases, 1));
  treeGeometry.setAttribute('aDeposit', new THREE.Float32BufferAttribute(treeData.delays, 1));
  treeGeometry.setAttribute('aSpeed', new THREE.Float32BufferAttribute(treeData.speeds, 1));
  treeGeometry.setAttribute('aGlint', new THREE.Float32BufferAttribute(treeData.glints, 1));

  const treeMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uPointScale: { value: 1200 },
      uPixelRatio: { value: pixelRatio },
      uPulse: { value: 0 },
      uBoost: { value: 1.52 },
    },
    vertexShader: TREE_VERTEX,
    fragmentShader: GLINT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  registerTimed(treeMaterial);
  const treePoints = new THREE.Points(treeGeometry, treeMaterial);
  treePoints.frustumCulled = false;
  treePoints.renderOrder = 6;
  treeGroup.add(treePoints);

  // Long luminous threads woven into the tree, drawn on like light calligraphy.
  const treeThreadLines = [];
  for (let strand = 0; strand < strandCount; strand += 1) {
    const count = 250;
    const positions = [];
    const colors = [];
    for (let j = 0; j < count; j += 1) {
      const u = j / (count - 1);
      const y = mix(0.62, 6.78, Math.pow(u, 0.96));
      const radius = coneRadius(y) * 1.036;
      const phi = u * TAU * 4.45 + strand * (TAU / strandCount) + 0.045 * Math.sin(u * 25 + strand);
      const drape = 0.075 * radius * Math.abs(Math.sin(phi * 0.5 + strand * 1.3));
      positions.push(Math.sin(phi) * radius, y - drape, Math.cos(phi) * radius);
      const c = j % 7 === 0
        ? PALETTE.gold
        : strand % 3 === 0
          ? (j % 3 === 0 ? PALETTE.aqua : PALETTE.ice)
          : strand % 3 === 1
            ? (j % 4 === 0 ? PALETTE.gold : PALETTE.ivory)
            : (j % 2 === 0 ? PALETTE.cyan : PALETTE.ivory);
      colors.push(...brighten(c, 0.88));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const line = new THREE.Line(geometry, material);
    line.frustumCulled = false;
    line.renderOrder = 5;
    treeGroup.add(line);
    treeThreadLines.push({ line, geometry, material, strand, count });
  }

  /* ------------------------------- top atom ------------------------------- */

  const topAtom = new THREE.Group();
  topAtom.position.set(0, 7.08, 0);
  scene.add(topAtom);

  const atomRings = [];
  const atomSpecs = [
    { radius: 0.62, tube: 0.011, rx: Math.PI / 2, rz: 0, speed: 0.28, color: '#ffe8bd' },
    { radius: 0.56, tube: 0.009, rx: 1.02, rz: 0.44, speed: -0.42, color: '#bfefff' },
    { radius: 0.58, tube: 0.009, rx: -1.05, rz: -0.4, speed: 0.36, color: '#ffe0a1' },
  ];
  atomSpecs.forEach((spec, index) => {
    const pivot = new THREE.Group();
    pivot.rotation.set(spec.rx, index * 0.8, spec.rz);
    topAtom.add(pivot);
    const spin = new THREE.Group();
    pivot.add(spin);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(spec.color),
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(spec.radius, spec.tube, 6, 108), mat);
    spin.add(ring);
    atomRings.push({ spin, mat, speed: spec.speed, phase: index * 1.7 });
  });
  // The reference-style tree uses a large five-point golden star on top and
  // loose dotted gold orbits instead of the old three solid atom rings.
  atomRings.forEach((ring) => {
    ring.spin.visible = false;
  });

  const topGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color('#ffbc68').multiplyScalar(0.95),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const topGlow = new THREE.Sprite(topGlowMat);
  topGlow.scale.setScalar(2.05);
  topAtom.add(topGlow);

  const topStarMat = new THREE.SpriteMaterial({
    map: star5Tex,
    color: new THREE.Color('#ffca70'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const topStar = new THREE.Sprite(topStarMat);
  topStar.scale.setScalar(2.62);
  topStar.position.z = 0.05;
  topStar.renderOrder = 10;
  topAtom.add(topStar);

  /* ------------------------- festive decorations -------------------------- */

  const ornamentGroup = new THREE.Group();
  scene.add(ornamentGroup);
  const ornamentRng = makeRng(8802);
  const ornaments = [];
  const ornamentStars = [];
  const specialOrnaments = [];
  const ornPalette = [
    { hex: '#ffd88e', weight: 0.27 },
    { hex: '#ff5d6d', weight: 0.22 },
    { hex: '#fff1d2', weight: 0.16 },
    { hex: '#64e4ff', weight: 0.17 },
    { hex: '#ff8ac8', weight: 0.11 },
    { hex: '#ffb24a', weight: 0.07 },
  ];
  const pickOrnamentHex = () => {
    let roll = ornamentRng.next() * 0.93;
    for (const item of ornPalette) {
      roll -= item.weight;
      if (roll <= 0) return item.hex;
    }
    return '#ffd88e';
  };
  const ornStrings = [];
  const baubleCount = mobile ? 24 : 38;
  for (let i = 0; i < baubleCount; i += 1) {
    const y = ornamentRng.range(1.05, 6.42);
    const rr = coneRadius(y) * ornamentRng.range(0.84, 1.06);
    const phi = ornamentRng.range(-1.68, 1.68);
    const x = Math.sin(phi) * rr;
    const z = Math.cos(phi) * rr + 0.04;
    const size = ornamentRng.range(0.085, 0.16) * (ornamentRng.next() < 0.22 ? 1.25 : 1);
    const hex = pickOrnamentHex();
    const spriteMat = new THREE.SpriteMaterial({
      map: baubleTex,
      color: new THREE.Color(hex),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(x, y, z);
    sprite.scale.set(size * 2, size * 2, 1);
    sprite.renderOrder = 9;
    const haloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(hex),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.position.set(x, y, z - 0.02);
    halo.scale.set(size * 5.2, size * 5.2, 1);
    halo.renderOrder = 8;
    ornamentGroup.add(halo, sprite);
    ornaments.push({
      sprite,
      halo,
      spriteMat,
      haloMat,
      baseScale: size * 2,
      phase: ornamentRng.range(0, TAU),
    });
    const stringTop = y + size * 1.1 + ornamentRng.range(0.12, 0.42);
    ornStrings.push(x, y + size * 1.1, z, x, stringTop, z);
  }
  const ornamentStringGeo = new THREE.BufferGeometry();
  ornamentStringGeo.setAttribute('position', new THREE.Float32BufferAttribute(ornStrings, 3));
  ornamentStringGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(ornStrings.length).fill(0.86), 3));
  const ornamentStringMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ornamentStrings = new THREE.LineSegments(ornamentStringGeo, ornamentStringMat);
  ornamentStrings.renderOrder = 8;
  ornamentGroup.add(ornamentStrings);

  const starOrnamentCount = mobile ? 6 : 10;
  for (let i = 0; i < starOrnamentCount; i += 1) {
    const y = ornamentRng.range(2.0, 6.25);
    const rr = coneRadius(y) * ornamentRng.range(0.9, 1.08);
    const phi = ornamentRng.range(-1.5, 1.5);
    const x = Math.sin(phi) * rr;
    const z = Math.cos(phi) * rr + 0.05;
    const size = ornamentRng.range(0.22, 0.38);
    const hex = ornamentRng.next() < 0.72 ? '#ffe4a6' : '#ffb1cf';
    const mat = new THREE.SpriteMaterial({
      map: star5Tex,
      color: new THREE.Color(hex),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(size);
    sprite.renderOrder = 9;
    ornamentGroup.add(sprite);
    ornamentStars.push({ sprite, mat, baseScale: size, phase: ornamentRng.range(0, TAU) });
  }

  // Hanging stockings and golden bells — small, recognisably Christmas accents.
  const specials = [
    { map: stockingTex, hex: '#ffffff', x: -0.86, y: 4.48, z: 0.76, w: 0.54, h: 0.72, rot: -0.1, delay: 7.62 },
    { map: stockingTex, hex: '#ffffff', x: 1.07, y: 2.82, z: 1.02, w: 0.48, h: 0.64, rot: 0.12, delay: 7.82 },
    { map: stockingTex, hex: '#ffffff', x: 1.02, y: 4.4, z: 0.48, w: 0.42, h: 0.56, rot: 0.08, delay: 8.0 },
    { map: bellTex, hex: '#fff3d2', x: -1.08, y: 5.35, z: 0.46, w: 0.5, h: 0.58, rot: -0.16, delay: 7.55 },
    { map: bellTex, hex: '#fff3d2', x: 1.36, y: 3.42, z: 0.25, w: 0.44, h: 0.52, rot: 0.13, delay: 7.9 },
  ];
  specials.slice(0, mobile ? 3 : specials.length).forEach((spec) => {
    const mat = new THREE.SpriteMaterial({
      map: spec.map,
      color: new THREE.Color(spec.hex),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    mat.rotation = spec.rot;
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(spec.x, spec.y, spec.z);
    sprite.scale.set(spec.w, spec.h, 1);
    sprite.renderOrder = 9;
    ornamentGroup.add(sprite);
    specialOrnaments.push({ sprite, mat, baseScale: [spec.w, spec.h], baseRotation: spec.rot, delay: spec.delay, phase: ornamentRng.range(0, TAU) });
  });

  /* --------------------- loose golden bead orbits ------------------------- */

  const goldOrbitField = (() => {
    const positions = [];
    const colors = [];
    const sizes = [];
    const phases = [];
    const speeds = [];
    const orbitRng = makeRng(7717);
    const addHelix = ({ y0, y1, turns, r0, r1, phase, beads }) => {
      for (let i = 0; i < beads; i += 1) {
        const u = i / Math.max(1, beads - 1);
        const theta = phase + u * TAU * turns;
        const rr = mix(r0, r1, Math.pow(u, 0.86));
        const yy = mix(y0, y1, u) + 0.055 * Math.sin(theta * 3.0 + phase);
        positions.push(Math.sin(theta) * rr, yy, Math.cos(theta) * rr);
        const big = orbitRng.next() < 0.13;
        const col = mixRgb(PALETTE.gold, PALETTE.ivory, orbitRng.range(0.06, 0.58));
        colors.push(...brighten(col, big ? orbitRng.range(1.36, 1.72) : orbitRng.range(0.82, 1.26)));
        sizes.push(big ? orbitRng.range(0.06, 0.105) : orbitRng.range(0.02, 0.047));
        phases.push(orbitRng.range(0, TAU));
        speeds.push(orbitRng.range(0.8, 2.2));
      }
    };
    addHelix({ y0: 6.64, y1: 5.55, turns: 1.12, r0: 0.2, r1: 1.15, phase: 0.45, beads: mobile ? 85 : 145 });
    addHelix({ y0: 5.22, y1: 3.55, turns: 1.38, r0: 1.2, r1: 1.78, phase: 2.35, beads: mobile ? 95 : 160 });
    addHelix({ y0: 3.28, y1: 2.25, turns: 0.72, r0: 1.9, r1: 2.05, phase: 1.1, beads: mobile ? 50 : 88 });
    const field = makeSparkleField({
      positions,
      colors,
      sizes,
      phases,
      speeds,
      pixelRatio,
      opacity: 1,
      twinkle: 0.76,
      boost: 1.9,
      renderOrder: 9,
    });
    registerTimed(field.material);
    field.material.uniforms.uOpacity.value = 0;
    scene.add(field.points);
    return field;
  })();

  /* ------------------------------ snowfall -------------------------------- */

  const snowField = (() => {
    const snowRng = makeRng(9911);
    const count = mobile ? 52 : 96;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const meta = [];
    for (let i = 0; i < count; i += 1) {
      const spec = {
        x0: snowRng.range(-5.8, 5.8),
        z0: snowRng.range(-1.8, 4.1),
        y0: snowRng.range(0, 9.4),
        speed: snowRng.range(0.12, 0.38),
        sway: snowRng.range(0.12, 0.42),
        phase: snowRng.range(0, TAU),
      };
      meta.push(spec);
      const warm = snowRng.next() < 0.22;
      const col = warm ? PALETTE.ivory : PALETTE.ice;
      const b = snowRng.range(0.42, 0.9);
      colors[i * 3] = col[0] * b;
      colors[i * 3 + 1] = col[1] * b;
      colors[i * 3 + 2] = col[2] * b;
      positions[i * 3] = spec.x0;
      positions[i * 3 + 1] = spec.y0;
      positions[i * 3 + 2] = spec.z0;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      map: snowflakeTex,
      size: mobile ? 0.27 : 0.32,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      alphaTest: 0.025,
    });
    material.toneMapped = false;
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 9;
    scene.add(points);
    return { points, material, positions, meta, count };
  })();

  /* -------------------------- gifts & candy canes -------------------------- */

  const giftTexture = (base, accent, ruby) =>
    makeCanvasTexture(256, 256, (g, S) => {
      g.fillStyle = base;
      g.fillRect(0, 0, S, S);
      g.save();
      g.globalAlpha = 0.55;
      g.strokeStyle = accent;
      g.lineWidth = 4;
      for (let i = -S; i < S * 2; i += 38) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i + S * 0.55, S);
        g.stroke();
      }
      g.globalAlpha = 0.8;
      g.fillStyle = accent;
      for (let yy = 24; yy < S; yy += 44) {
        for (let xx = 26; xx < S; xx += 48) {
          const ox = (Math.floor(yy / 44) % 2) * 24;
          g.beginPath();
          for (let k = 0; k < 8; k += 1) {
            const an = (k * Math.PI) / 4;
            const rad = k % 2 === 0 ? 5.2 : 2.1;
            g.lineTo(xx + ox + Math.cos(an) * rad, yy + Math.sin(an) * rad);
          }
          g.closePath();
          g.fill();
        }
      }
      g.restore();
      if (ruby) {
        g.fillStyle = 'rgba(255,232,186,.17)';
        g.fillRect(0, 0, S, S * 0.16);
      }
    });

  const giftRedTex = giftTexture('#741a30', '#f2c477', true);
  const giftTealTex = giftTexture('#0a3e4b', '#e9c586', false);
  const giftPlumTex = giftTexture('#332047', '#f5c883', false);
  const giftGoldMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd07b') });

  const giftGroup = new THREE.Group();
  scene.add(giftGroup);
  const gifts = [];
  const makeGift = ({ x, z, size, height, rot, tex, appear, phase }) => {
    const group = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(size, height, size),
      new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color('#d4dbe4') }),
    );
    box.position.y = height / 2;
    group.add(box);
    // crossed golden ribbons hugging all four sides
    const bandA = new THREE.Mesh(new THREE.BoxGeometry(0.075 * (size / 0.62), height + 0.025, size + 0.032), giftGoldMat);
    const bandB = new THREE.Mesh(new THREE.BoxGeometry(size + 0.032, height + 0.025, 0.075 * (size / 0.62)), giftGoldMat);
    bandA.position.y = height / 2;
    bandB.position.y = height / 2;
    group.add(bandA, bandB);
    // simple sculptural bow on top
    const bowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd18a') });
    for (const side of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(size * 0.17, size * 0.045, 6, 16, Math.PI), bowMat);
      loop.position.set(side * size * 0.19, height + size * 0.055, 0);
      loop.rotation.set(Math.PI / 2, 0, side * 0.5);
      loop.scale.set(1, 0.62, 1);
      group.add(loop);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(size * 0.085, 10, 8), bowMat);
    knot.position.set(0, height + size * 0.07, 0);
    group.add(knot);
    group.position.set(x, 0.015, z);
    group.rotation.y = rot;
    group.scale.setScalar(0.001);
    group.visible = false;
    giftGroup.add(group);
    gifts.push({ group, x, z, rot, appear, phase });
  };

  const giftSpecs = [
    { x: -2.25, z: 1.5, size: 0.68, height: 0.52, rot: 0.3, tex: giftRedTex, appear: 8.36, phase: 0.2 },
    { x: 2.15, z: 1.2, size: 0.56, height: 0.68, rot: -0.25, tex: giftTealTex, appear: 8.48, phase: 1.6 },
    { x: -1.14, z: 2.34, size: 0.41, height: 0.36, rot: 0.18, tex: giftPlumTex, appear: 8.6, phase: 3.0 },
    { x: 1.2, z: 2.32, size: 0.36, height: 0.45, rot: -0.2, tex: giftRedTex, appear: 8.7, phase: 4.2 },
    { x: 2.8, z: -0.05, size: 0.32, height: 0.4, rot: 0.5, tex: giftRedTex, appear: 8.78, phase: 5.1 },
  ];
  giftSpecs.slice(0, mobile ? 3 : giftSpecs.length).forEach(makeGift);

  const canes = [];
  const makeCane = ({ x, z, rotY, lean, scale, appear, flip = 1 }) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.32, 0),
      new THREE.Vector3(0, 0.68, 0),
      new THREE.Vector3(0.01, 0.95, 0),
      new THREE.Vector3(0.11, 1.09, 0),
      new THREE.Vector3(0.26, 1.11, 0),
      new THREE.Vector3(0.39, 1.0, 0),
      new THREE.Vector3(0.43, 0.8, 0),
      new THREE.Vector3(0.43, 0.55, 0),
    ]);
    const geometry = new THREE.TubeGeometry(curve, 68, 0.07, 8, false);
    const count = geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    const red = new THREE.Color('#ff4c5f');
    const ivory = new THREE.Color('#fff0d0');
    for (let k = 0; k < count; k += 1) {
      const along = Math.floor(k / 9);
      const c = Math.floor(along / 4) % 2 === 0 ? red : ivory;
      colors[k * 3] = c.r;
      colors[k * 3 + 1] = c.g;
      colors[k * 3 + 2] = c.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.MeshBasicMaterial({ vertexColors: true });
    material.toneMapped = false;
    const mesh = new THREE.Mesh(geometry, material);
    const group = new THREE.Group();
    group.add(mesh);
    group.position.set(x, 0.038, z);
    group.rotation.set(0, rotY, lean * flip);
    group.scale.setScalar(0.001);
    group.visible = false;
    giftGroup.add(group);
    canes.push({ group, x, z, rotY, lean: lean * flip, scale, appear });
  };
  makeCane({ x: -2.62, z: 1.82, rotY: -0.35, lean: -0.15, scale: 0.88, appear: 8.62, flip: 1 });
  makeCane({ x: 2.58, z: 1.5, rotY: 2.9, lean: 0.15, scale: 0.82, appear: 8.72, flip: 1 });

  /* ------------------------------ ring waves ------------------------------ */

  const shockRings = RING_CUES.map((cue, index) => {
    const isBlue = index % 3 === 1;
    const material = new THREE.MeshBasicMaterial({
      map: ringTex,
      color: new THREE.Color(isBlue ? '#8de3ff' : index % 3 === 2 ? '#ffe5b7' : '#ffd089'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = index * 0.7;
    mesh.position.y = 0.085;
    mesh.visible = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
    return { cue, mesh, material, index };
  });

  /* ------------------------------ dust bursts ----------------------------- */

  const burstSystems = [];

  const createBurstSystem = (cue, count, overrides = {}) => {
    const positions = [];
    const dirs = [];
    const colors = [];
    const speeds = [];
    const sizes = [];
    const lives = [];
    const phases = [];
    const glints = [];
    const brng = makeRng(8000 + Math.round(cue.t * 1000));

    for (let i = 0; i < count; i += 1) {
      if (overrides.treeBlast) {
        // Seed the blast on the finished tree itself: sparks peel off its
        // garlands and silhouettes, then wash radially out past the camera.
        const y = brng.range(0.58, 7.02);
        const phi = brng.range(0, TAU);
        const radius = coneRadius(y) * brng.range(0.15, 1.05);
        positions.push(Math.sin(phi) * radius, y, Math.cos(phi) * radius);
        const theta = phi + brng.range(-0.42, 0.42);
        const dx = Math.sin(theta) * brng.range(0.55, 1.0);
        const dz = Math.cos(theta) * brng.range(0.55, 1.0);
        const dy = (y - 3.3) * 0.07 + brng.range(-0.3, 0.8);
        const len = Math.hypot(dx, dy, dz) || 1;
        dirs.push(dx / len, dy / len, dz / len);
      } else {
        positions.push(...cue.origin);
        // Spherical scatter, slightly compressed toward the camera plane so it fills the frame evenly.
        const theta = brng.range(0, TAU);
        const z = brng.range(-1, 1);
        const radial = Math.sqrt(Math.max(0, 1 - z * z));
        dirs.push(Math.cos(theta) * radial, Math.sin(theta) * radial + (overrides.upBias ?? 0.16), z * 0.82);
      }
      const col = pickColor(brng, overrides.palette || [
        ['ivory', 0.33],
        ['gold', 0.24],
        ['ice', 0.17],
        ['rose', 0.14],
        ['lavender', 0.08],
        ['cyan', 0.04],
      ]);
      colors.push(...brighten(col, brng.range(0.88, 1.52)));
      speeds.push(brng.range(overrides.minSpeed ?? 2.6, overrides.maxSpeed ?? 7.6));
      const glint = brng.next() < 0.09 ? 1 : 0;
      sizes.push(brng.range(0.03, 0.078) * (glint ? 2.0 : 1));
      lives.push(brng.range(overrides.minLife ?? 1.25, overrides.maxLife ?? 2.75));
      phases.push(brng.range(0, TAU));
      glints.push(glint);
    }

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPointScale: { value: 1200 },
        uPixelRatio: { value: pixelRatio },
        uStart: { value: cue.t },
        uOpacity: { value: 1 - Math.max(0, -cue.strength) },
        uBoost: { value: 1.3 },
      },
      vertexShader: BURST_VERTEX,
      fragmentShader: GLINT_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    registerTimed(material);
    material.uniforms.uOpacity.value = 1;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('aDir', new THREE.Float32BufferAttribute(dirs, 3));
    geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speeds, 1));
    geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
    geometry.setAttribute('aLife', new THREE.Float32BufferAttribute(lives, 1));
    geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
    geometry.setAttribute('aGlint', new THREE.Float32BufferAttribute(glints, 1));
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 8;
    scene.add(points);
    burstSystems.push({ points, material, start: cue.t });
  };

  BURST_CUES.forEach((cue, index) => {
    const scale = cue.strength;
    createBurstSystem(cue, mobile ? 4200 : 7600, {
      minSpeed: 4.6 + scale * 3.2,
      maxSpeed: 8.6 + scale * 6.6,
      minLife: 1.15,
      maxLife: 2.95,
      upBias: 0.14,
      treeBlast: true,
    });
  });

  /* ---------------------------- floating motes ---------------------------- */

  const motes = (() => {
    const positions = [];
    const colors = [];
    const sizes = [];
    const phases = [];
    const speeds = [];
    for (let i = 0; i < (mobile ? 220 : 360); i += 1) {
      const a = rng.range(0, TAU);
      const r = rng.range(1.2, 6.8);
      positions.push(Math.cos(a) * r, rng.range(0.4, 8.6), Math.sin(a) * r);
      const c = pickColor(rng, [['ivory', 0.4], ['gold', 0.3], ['ice', 0.18], ['rose', 0.12]]);
      colors.push(...brighten(c, rng.range(0.6, 1.0)));
      sizes.push(rng.range(0.018, 0.046));
      phases.push(rng.range(0, TAU));
      speeds.push(rng.range(0.4, 1.25));
    }
    const field = makeSparkleField({
      positions,
      colors,
      sizes,
      phases,
      speeds,
      pixelRatio,
      opacity: 0.4,
      twinkle: 0.82,
      boost: 1.0,
      renderOrder: 5,
    });
    registerTimed(field.material);
    field.material.uniforms.uOpacity.value = 0.32;
    scene.add(field.points);
    return field;
  })();

  /* ------------------------------ light flashes --------------------------- */

  const flashMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color('#ffe3ad'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const flash = new THREE.Sprite(flashMat);
  flash.position.set(0, 3.4, 1.8);
  flash.scale.setScalar(18);
  flash.renderOrder = 12;
  scene.add(flash);

  /* ------------------------------ post stack ------------------------------ */

  const GradeShader = {
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uImpact: { value: 0 },
      uVignette: { value: 0.4 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uImpact;
      uniform float uVignette;
      varying vec2 vUv;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

      void main() {
        vec2 uv = vUv;
        vec2 c = uv - 0.5;
        float aberration = 0.0006 + 0.0012 * uImpact;
        vec3 col;
        col.r = texture2D(tDiffuse, uv + c * aberration).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - c * aberration).b;

        // Deep space stays cold, highlights lean champagne-warm.
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 shadowTint = vec3(0.93, 1.0, 1.08);
        vec3 lightTint = vec3(1.035, 1.0, 0.94);
        col *= mix(shadowTint, lightTint, smoothstep(0.1, 0.8, luma));
        col = mix(vec3(luma), col, 1.08);

        float vig = 1.0 - smoothstep(0.28, 0.93, length(c) * 1.18);
        col *= mix(1.0 - uVignette, 1.0, vig);
        col += (hash(uv * vec2(1931.0, 1171.0) + fract(uTime) * 13.0) - 0.5) * 0.009;
        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }
    `,
  };

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.58, 0.6, 0.68);
  composer.addPass(bloomPass);
  const gradePass = new ShaderPass(GradeShader);
  composer.addPass(gradePass);
  composer.addPass(new OutputPass());

  /* ------------------------------- camera path ---------------------------- */

  const CAM_KEYS = [
    { t: 0.0, pos: [0.0, 6.8, 10.8], target: [0.0, 2.0, 0], fov: 36.0 },
    { t: 0.72, pos: [0.2, 4.8, 8.7], target: [0.0, 1.9, 0], fov: 38.0 },
    { t: 1.32, pos: [0.0, 3.9, 9.6], target: [0.0, 1.5, 0], fov: 39.5 },
    { t: 1.82, pos: [0.0, 1.9, 11.3], target: [0.0, 1.12, 0], fov: 41.5 },
    { t: 2.55, pos: [0.0, 1.7, 11.9], target: [0.0, 1.95, 0], fov: 41.0 },
    // 2.62–7.40: during the weave the camera is driven by the live head height
    // (see the follow blend in update). These keys keep the surrounding shots
    // coherent and give a clean hand-off into the complete-tree reveal.
    { t: 2.95, pos: [0.3, 2.1, 11.1], target: [0.0, 1.65, 0], fov: 40.5 },
    { t: 3.4, pos: [0.35, 2.8, 11.6], target: [0.0, 2.15, 0], fov: 40.0 },
    { t: 4.45, pos: [0.0, 3.7, 12.8], target: [0.0, 3.0, 0], fov: 39.0 },
    { t: 5.8, pos: [0.1, 5.1, 13.5], target: [0.0, 4.35, 0], fov: 38.0 },
    { t: 7.2, pos: [0.0, 6.9, 13.8], target: [0.0, 5.8, 0], fov: 37.0 },
    { t: 7.86, pos: [0.0, 4.65, 15.4], target: [0.0, 3.85, 0], fov: 37.4 },
    { t: 8.12, pos: [0.0, 4.35, 14.6], target: [0.0, 4.0, 0], fov: 36.2 },
    { t: 8.31, pos: [0.0, 4.35, 12.5], target: [0.0, 3.9, 0], fov: 38.8 },
    { t: 8.62, pos: [0.0, 4.55, 14.7], target: [0.0, 3.72, 0], fov: 37.8 },
    { t: 9.48, pos: [0.2, 4.2, 15.0], target: [0.0, 3.55, 0], fov: 37.8 },
    { t: 11.05, pos: [0.72, 4.05, 15.5], target: [0.0, 3.5, 0], fov: 37.4 },
    { t: 13.0, pos: [0.5, 4.1, 15.3], target: [0.0, 3.45, 0], fov: 37.3 },
    { t: 14.05, pos: [-0.72, 4.15, 15.2], target: [-1.65, 3.45, 0], fov: 37.6 },
    { t: 16.1, pos: [-0.55, 4.05, 14.9], target: [-1.65, 3.42, 0], fov: 37.4 },
    { t: 18.2, pos: [-0.42, 4.1, 14.6], target: [-1.65, 3.4, 0], fov: 37.3 },
  ];

  function sampleCameraKeys(t) {
    let index = 0;
    for (let i = 0; i < CAM_KEYS.length - 1; i += 1) {
      if (t >= CAM_KEYS[i].t) index = i;
    }
    const a = CAM_KEYS[index];
    const b = CAM_KEYS[Math.min(index + 1, CAM_KEYS.length - 1)];
    const u = clamp01((t - a.t) / Math.max(0.0001, b.t - a.t));
    const e = easeInOutCubic(u);
    return {
      pos: [mix(a.pos[0], b.pos[0], e), mix(a.pos[1], b.pos[1], e), mix(a.pos[2], b.pos[2], e)],
      target: [mix(a.target[0], b.target[0], e), mix(a.target[1], b.target[1], e), mix(a.target[2], b.target[2], e)],
      fov: mix(a.fov, b.fov, e),
    };
  }

  /* --------------------------------- state -------------------------------- */

  const state = {
    width: 1,
    height: 1,
    aspect: 16 / 9,
    pixelRatio,
    t: 0,
  };

  function resize(width, height, dpr = state.pixelRatio) {
    state.width = width;
    state.height = height;
    state.aspect = width / Math.max(1, height);
    state.pixelRatio = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    camera.aspect = state.aspect;
    camera.updateProjectionMatrix();
  }

  function update(t, pulse = 0, impact = 0) {
    state.t = t;
    const p = Math.max(0, pulse);
    const hit = Math.max(0, impact);

    /* camera */
    const cam = sampleCameraKeys(t);
    let [px, py, pz] = cam.pos;
    let [tx, ty, tz] = cam.target;
    let fov = cam.fov;

    // Camera follows the weaver heads up the tree. The look-at point rides
    // just ahead of the luminous pair while the lens slowly pulls back with
    // their altitude; both points and the freshly painted trail stay framed.
    {
      const weight =
        smooth01(WEAVE_START - 0.04, WEAVE_START + 0.18, t) *
        (1 - smooth01(WEAVE_END + 0.02, WEAVE_END + 0.52, t));
      if (weight > 0.0001) {
        const p = clamp01((t - WEAVE_START) / WEAVE_DURATION);
        const yHead = mix(WEAVER_BASE_Y, WEAVER_TOP_Y, Math.pow(p, 1.04));
        const theta = WEAVE_ANGLE0 + TAU * WEAVE_TURNS * p;
        const lookY = yHead + mix(0.58, 0.3, p);
        const followPos = [
          Math.sin(theta * 0.5 + 0.8) * 0.72,
          lookY + mix(1.25, 1.55, p),
          mix(10.6, 13.75, easeInOutCubic(p)),
        ];
        const followTarget = [Math.sin(theta) * 0.12, lookY, 0];
        const followFov = mix(41.0, 37.0, easeInOutCubic(p));
        px = mix(px, followPos[0], weight);
        py = mix(py, followPos[1], weight);
        pz = mix(pz, followPos[2], weight);
        tx = mix(tx, followTarget[0], weight);
        ty = mix(ty, followTarget[1], weight);
        tz = mix(tz, followTarget[2], weight);
        fov = mix(fov, followFov, weight);
      }
    }

    // After the 18.2 s story, the chapter stays on the finished tree while the
    // full song plays on. A slow, unquantised floating drift keeps that hold
    // alive without faking a beat sync to the new music.
    if (t > GALAXY_DURATION) {
      const hold = t - GALAXY_DURATION;
      const drift = smooth01(0, 5.0, hold);
      px += drift * 0.4 * Math.sin(hold * 0.115);
      py += drift * 0.17 * Math.sin(hold * 0.19 + 0.4);
      pz += drift * 0.28 * Math.sin(hold * 0.1 + 0.8);
      ty += drift * 0.06 * Math.sin(hold * 0.17 + 0.2);
      fov += drift * 0.42 * Math.sin(hold * 0.145 + 0.5);
    }

    if (state.aspect < 0.84) {
      // Portrait: keep the tree centred and pull back far enough to fit its crown + floor aura.
      const titleMix = smooth01(13.05, 14.1, t);
      const xScale = mix(1, 0.12, titleMix);
      px *= xScale;
      tx *= xScale;
      ty -= 0.22;
      py -= 0.08;
      const dist = Math.hypot(px - tx, py - ty, pz - tz);
      const vFov = THREE.MathUtils.degToRad(fov);
      const fitDist = 3.0 / (Math.tan(vFov / 2) * state.aspect);
      const fit = Math.max(1, fitDist / Math.max(0.1, dist));
      px = tx + (px - tx) * fit;
      py = ty + (py - ty) * fit;
      pz = tz + (pz - tz) * fit;
    }

    const shake = hit * 0.032 + Math.min(p, 1) * 0.005;
    px += Math.sin(t * 53 + 1.1) * shake;
    py += Math.cos(t * 47 + 0.3) * shake * 0.7;
    tx += Math.sin(t * 41) * shake * 0.22;

    camera.position.set(px, py, pz);
    camera.lookAt(tx, ty, tz);
    fov -= hit * 1.2;
    camera.fov = fov;
    camera.updateProjectionMatrix();

    const pointScale = state.height / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));

    /* uniform refresh */
    for (const material of timedMaterials) {
      if (material.uniforms.uTime) material.uniforms.uTime.value = t;
      if (material.uniforms.uPointScale) material.uniforms.uPointScale.value = pointScale;
      if (material.uniforms.uPixelRatio) material.uniforms.uPixelRatio.value = state.pixelRatio;
      if (material.uniforms.uPulse) material.uniforms.uPulse.value = p;
    }
    backdropMaterial.uniforms.uTime.value = t;

    /* portal */
    {
      const opIn = smooth01(0.04, 0.5, t);
      const opOut = 1 - smooth01(1.36, 2.08, t);
      const opacity = opIn * opOut;
      portal.visible = opacity > 0.002;
      if (portal.visible) {
        const grow = easeOutCubic(smooth01(0.04, 0.9, t));
        portal.scale.setScalar(mix(0.62, 0.94, grow) + 0.014 * hit);
        const sink = easeInOutCubic(smooth01(1.05, 2.02, t));
        portal.position.y = mix(2.35, 1.12, sink);
        portal.rotation.y = t * 0.085;
        portalDisc.rotation.y = t * 0.34;
        portalDiscField.material.uniforms.uOpacity.value = opacity;
        portalCoreGlowMat.opacity = opacity * (0.58 + 0.08 * Math.sin(t * 5.0));
        portalCoreStarMat.opacity = opacity * (0.38 + 0.08 * Math.sin(t * 6.2 + 0.6));
        portalCoreStar.scale.setScalar(2.2 + 0.14 * Math.sin(t * 4.2));
        portalRings.forEach((ring) => {
          ring.spin.rotation.z = t * ring.speed + ring.phase;
          ring.field.material.uniforms.uOpacity.value = opacity;
          ring.torusMat.opacity = 0.3 * opacity;
        });
      }
    }

    /* floor galaxy */
    {
      const earlyIn = smooth01(1.0, 1.64, t);
      const earlyOut = 1 - smooth01(3.0, 4.85, t);
      const early = earlyIn * earlyOut;
      const lateIn = smooth01(8.18, 8.64, t);
      const floorOpacity = Math.max(early * 0.94, lateIn);
      floorGroup.visible = floorOpacity > 0.002;
      if (floorGroup.visible) {
        const grow = easeOutCubic(smooth01(1.0, 1.95, t));
        const baseScale = mix(0.68, 1.0, grow);
        const scale = baseScale + 0.016 * Math.min(p, 1.2) + 0.034 * hit;
        floorGroup.scale.setScalar(scale);
        floorGroup.rotation.y = t * 0.058;
        floorField.material.uniforms.uOpacity.value = floorOpacity;
        floorGlowMat.opacity = floorOpacity * (0.12 + 0.045 * hit + 0.018 * Math.min(p, 1));
        floorBlueGlowMat.opacity = floorOpacity * (0.085 + 0.032 * hit);
        floorRingLines.forEach((item) => {
          item.material.opacity = floorOpacity * (0.1 + 0.06 * Math.min(p, 1.2) + 0.095 * hit) * (0.8 + 0.2 * Math.sin(t * 1.1 + item.phase));
          const pulseScale = 1 + 0.012 * Math.min(p, 1.2) + 0.026 * hit;
          item.mesh.scale.setScalar(pulseScale);
        });
      }
    }

    /* gold cone */
    {
      const appear = smooth01(1.62, 1.9, t);
      const grow = easeOutCubic(smooth01(1.62, 2.3, t));
      const vanish = 1 - smooth01(2.58, 2.98, t);
      const opacity = appear * vanish;
      coneGroup.visible = opacity > 0.002;
      if (coneGroup.visible) {
        coneGroup.scale.set(mix(0.28, 1, grow), mix(0.04, 1, grow), mix(0.28, 1, grow));
        coneGroup.rotation.y = t * 0.55;
        coneField.material.uniforms.uOpacity.value = opacity;
        coneGlowMat.opacity = opacity * (0.25 + 0.09 * Math.min(p, 1.2));
        coneGlow.scale.setScalar(1.05 + grow * 0.45);
      }
    }

    /* twin weavers — two luminous heads with long comet trails paint the tree */
    {
      const weaverIn = smooth01(WEAVE_START - 0.04, WEAVE_START + 0.06, t);
      const weaverOut = 1 - smooth01(WEAVE_END + 0.02, WEAVE_END + 0.56, t);
      const weaveOpacity = weaverIn * weaverOut;
      weaverRoot.visible = t >= WEAVE_START - 0.05 && t <= WEAVE_END + 0.58;
      if (weaverRoot.visible) {
        const tmp = [0, 0, 0];
        const tmpPrev = [0, 0, 0];
        const tmpNext = [0, 0, 0];
        const activeSamples = Math.max(
          1,
          Math.min(
            WEAVE_TRAIL_SAMPLES,
            Math.floor(clamp01((t - WEAVE_START) / WEAVE_TRAIL_LIFE) * (WEAVE_TRAIL_SAMPLES - 1)) + 1,
          ),
        );
        for (let which = 0; which < 2; which += 1) {
          const hs = weaverHeads[which];
          weavePoint(t, which, tmp);
          hs.head.position.set(tmp[0], tmp[1] + 0.03 * Math.sin(t * 8.2 + which * 1.7), tmp[2]);
          hs.haloMat.opacity = weaveOpacity * (0.17 + 0.04 * Math.min(p, 1.2));
          hs.coreMat.opacity = weaveOpacity * (0.78 + 0.08 * Math.min(p, 1.2));
          hs.starMat.opacity = weaveOpacity * (0.68 + 0.12 * Math.min(p, 1.2));
          hs.halo.scale.setScalar(1.9 + 0.16 * Math.sin(t * 4.6 + which * 1.7));
          hs.core.scale.setScalar(0.86 + 0.09 * Math.sin(t * 9.0 + which));
          hs.star.scale.setScalar(0.92 + 0.13 * Math.sin(t * 7.4 + which * 2.0));

          const twinkle = 0.8 + 0.2 * Math.sin(t * 11.0 + which * 2.4);
          for (const ribbon of weaverTrailRibbons) {
            if (ribbon.which !== which) continue;
            ribbon.geometry.setDrawRange(0, activeSamples);
            const arr = ribbon.positions;
            for (let j = 0; j < activeSamples; j += 1) {
              const s = j / (WEAVE_TRAIL_SAMPLES - 1);
              const st = Math.max(WEAVE_START, t - s * WEAVE_TRAIL_LIFE);
              weavePoint(st, which, tmp);
              let ox = 0;
              let oy = 0;
              let oz = 0;
              if (ribbon.layer !== 0) {
                const rr = Math.hypot(tmp[0], tmp[2]) || 1;
                const sgn = ribbon.layer === 1 ? 1 : -1;
                ox = (tmp[0] / rr) * 0.042 * sgn;
                oz = (tmp[2] / rr) * 0.042 * sgn;
                oy = 0.045 * sgn;
              }
              arr[j * 3] = tmp[0] + ox;
              arr[j * 3 + 1] = tmp[1] + oy;
              arr[j * 3 + 2] = tmp[2] + oz;
            }
            ribbon.geometry.attributes.position.needsUpdate = true;
            ribbon.material.opacity = weaveOpacity * (ribbon.layer === 0 ? 0.6 : 0.3) * twinkle;
          }

          // Tapered, camera-facing comet body.
          for (const comet of weaverCometRibbons) {
            if (comet.which !== which) continue;
            comet.geometry.setDrawRange(0, Math.max(0, (activeSamples - 1) * 6));
            const arr = comet.positions;
            for (let j = 0; j < activeSamples; j += 1) {
              const s = j / (WEAVE_TRAIL_SAMPLES - 1);
              const st = Math.max(WEAVE_START, t - s * WEAVE_TRAIL_LIFE);
              weavePoint(st, which, tmp);
              weavePoint(Math.max(WEAVE_START, st - 0.012), which, tmpPrev);
              weavePoint(st + 0.012, which, tmpNext);
              const tx = tmpNext[0] - tmpPrev[0];
              const ty = tmpNext[1] - tmpPrev[1];
              const tz = tmpNext[2] - tmpPrev[2];
              const vx = px - tmp[0];
              const vy = py - tmp[1];
              const vz = pz - tmp[2];
              let sx = ty * vz - tz * vy;
              let sy = tz * vx - tx * vz;
              let sz = tx * vy - ty * vx;
              const sl = Math.hypot(sx, sy, sz);
              if (sl < 1e-5) {
                sx = 0;
                sy = 1;
                sz = 0;
              } else {
                sx /= sl;
                sy /= sl;
                sz /= sl;
              }
              const width = comet.width * (0.3 + 0.95 * Math.pow(1 - s, 0.5)) * (1 - Math.pow(s, 8));
              const k = j * 2 * 3;
              arr[k] = tmp[0] + sx * width;
              arr[k + 1] = tmp[1] + sy * width;
              arr[k + 2] = tmp[2] + sz * width;
              arr[k + 3] = tmp[0] - sx * width;
              arr[k + 4] = tmp[1] - sy * width;
              arr[k + 5] = tmp[2] - sz * width;
            }
            comet.geometry.attributes.position.needsUpdate = true;
            comet.material.opacity = weaveOpacity * (0.58 + 0.06 * Math.min(p, 1.2)) * twinkle;
          }

          const spark = weaverTrailSparkles[which];
          const sparkAttr = spark.field.points.geometry.attributes.position;
          for (let i = 0; i < spark.meta.length; i += 1) {
            const m = spark.meta[i];
            const st = Math.max(WEAVE_START, t - m.s * WEAVE_TRAIL_LIFE);
            weavePoint(st, which, tmp);
            sparkAttr.setXYZ(i, tmp[0] + m.dx, tmp[1] + m.dy, tmp[2] + m.dz);
          }
          sparkAttr.needsUpdate = true;
          spark.field.material.uniforms.uOpacity.value = weaveOpacity * (0.58 + 0.06 * Math.min(p, 1.1));
        }
      }
    }

    /* tree */
    {
      const treeVisible = t > WEAVE_START - 0.02;
      treeGroup.visible = treeVisible;
      const settledHaze = smooth01(WEAVE_END - 0.16, TREE_READY + 0.04, t);
      treeHazeMat.opacity = settledHaze * (0.07 + 0.025 * Math.min(p, 1.2) + 0.045 * hit);
      treeHaze.visible = treeHazeMat.opacity > 0.002;
      if (treeHaze.visible) {
        const hazeScale = 1 + 0.025 * Math.min(p, 1.2) + 0.05 * hit;
        treeHaze.scale.set(5.5 * hazeScale, 6.7 * hazeScale, 1);
      }
      if (treeVisible) {
        const settled = smooth01(WEAVE_END - 0.08, TREE_READY + 0.04, t);
        treeGroup.scale.setScalar(1 + 0.008 * Math.min(p, 1.2) * settled + 0.016 * hit * settled);
        treeGroup.rotation.y = Math.sin(t * 0.33) * 0.035;
        treeMaterial.uniforms.uOpacity.value = 1;
        treeMaterial.uniforms.uPulse.value = Math.min(p, 1.4) * (0.65 + 0.35 * settled) + hit * 0.22;
        const strandReveal = clamp01((t - WEAVE_START) / (WEAVE_END - WEAVE_START + 0.22));
        treeThreadLines.forEach((thread, index) => {
          const drawP = clamp01(strandReveal * 1.07 - index * 0.006);
          thread.geometry.setDrawRange(0, Math.max(0, Math.floor(drawP * (thread.count - 1)) + (drawP > 0.01 ? 1 : 0)));
          thread.material.opacity = drawP * (0.13 + 0.045 * Math.min(p, 1.2) + 0.07 * hit);
        });
      }
    }

    /* top atom */
    {
      const topEnv = smooth01(WEAVE_END - 0.04, TREE_READY - 0.02, t);
      topAtom.visible = topEnv > 0.002;
      if (topAtom.visible) {
        const atomScale = 1 + 0.03 * Math.min(p, 1.2) + 0.07 * hit;
        topAtom.scale.setScalar(atomScale);
        topAtom.rotation.y = t * 0.22;
        atomRings.forEach((ring) => {
          ring.spin.rotation.z = t * ring.speed + ring.phase;
          ring.mat.opacity = topEnv * 0.62;
        });
        topGlowMat.opacity = topEnv * (0.46 + 0.07 * Math.min(p, 1.2));
        topStarMat.opacity = topEnv * (0.8 + 0.08 * Math.min(p, 1.2));
        topGlow.scale.setScalar(1.78 + 0.11 * Math.sin(t * 3.2));
        topStar.scale.setScalar(2.52 + 0.16 * Math.min(p, 1.2) + hit * 0.42);
      }
    }

    /* festive ornaments, gold bead orbits, snow, gifts & candy canes */
    {
      const ornamentEnv = smooth01(WEAVE_END + 0.07, TREE_READY + 0.32, t);
      ornamentGroup.visible = ornamentEnv > 0.002;
      if (ornamentGroup.visible) {
        for (const item of ornaments) {
          const twinkle = 0.84 + 0.16 * Math.sin(t * 1.9 + item.phase);
          item.spriteMat.opacity = ornamentEnv * twinkle;
          item.haloMat.opacity = ornamentEnv * (0.17 + 0.055 * Math.min(p, 1.2));
          const scale = item.baseScale * (1 + 0.045 * Math.sin(t * 2.1 + item.phase) + 0.04 * Math.min(p, 1.2));
          item.sprite.scale.set(scale, scale, 1);
          item.halo.scale.setScalar(scale * 2.75 * (1 + 0.08 * Math.sin(t * 1.7 + item.phase)));
        }
        for (const item of ornamentStars) {
          item.mat.opacity = ornamentEnv * (0.68 + 0.22 * Math.sin(t * 2.25 + item.phase));
          const scale = item.baseScale * (1 + 0.08 * Math.sin(t * 1.85 + item.phase) + 0.06 * Math.min(p, 1.2));
          item.sprite.scale.setScalar(scale);
        }
        for (const item of specialOrnaments) {
          const appear = smooth01(item.delay, item.delay + 0.42, t);
          item.mat.opacity = appear * 0.96;
          item.sprite.visible = appear > 0.002;
          item.mat.rotation = item.baseRotation + 0.045 * Math.sin(t * 1.55 + item.phase);
          const scale = 0.88 + 0.12 * appear + 0.025 * Math.min(p, 1.2);
          item.sprite.scale.set(item.baseScale[0] * scale, item.baseScale[1] * scale, 1);
        }
        ornamentStringMat.opacity = ornamentEnv * 0.34;
      }

      const orbitEnv = smooth01(6.1, 7.55, t);
      goldOrbitField.points.visible = orbitEnv > 0.002;
      if (goldOrbitField.points.visible) {
        goldOrbitField.material.uniforms.uOpacity.value = orbitEnv * (0.72 + 0.08 * Math.min(p, 1.2));
        goldOrbitField.points.rotation.y = t * 0.062;
      }

      const snowEnv = smooth01(1.1, 3.0, t);
      snowField.points.visible = snowEnv > 0.002;
      snowField.material.opacity = snowEnv * (0.33 + 0.05 * Math.min(p, 1.2));
      if (snowField.points.visible) {
        for (let i = 0; i < snowField.count; i += 1) {
          const spec = snowField.meta[i];
          let y = (spec.y0 - spec.speed * t) % 9.4;
          if (y < 0) y += 9.4;
          const x = spec.x0 + Math.sin(t * spec.sway * 1.9 + spec.phase) * spec.sway + Math.sin(t * 0.23 + spec.phase) * 0.16;
          snowField.positions[i * 3] = x;
          snowField.positions[i * 3 + 1] = y - 0.32;
          snowField.positions[i * 3 + 2] = spec.z0;
        }
        snowField.points.geometry.attributes.position.needsUpdate = true;
      }

      const giftsVisible = t > 8.3;
      giftGroup.visible = giftsVisible;
      if (giftsVisible) {
        for (const gift of gifts) {
          const k = clamp01((t - gift.appear) / 0.6);
          gift.group.visible = k > 0.001;
          if (!gift.group.visible) continue;
          const scale = easeOutCubic(k) * (1 + 0.018 * Math.sin(t * 1.6 + gift.phase) + 0.018 * Math.min(p, 1.2));
          gift.group.scale.setScalar(Math.max(0.001, scale));
          gift.group.rotation.y = gift.rot + 0.045 * Math.sin(t * 0.42 + gift.phase);
        }
        for (const cane of canes) {
          const k = clamp01((t - cane.appear) / 0.65);
          cane.group.visible = k > 0.001;
          if (!cane.group.visible) continue;
          cane.group.scale.setScalar(Math.max(0.001, easeOutCubic(k) * cane.scale));
          cane.group.rotation.set(0, cane.rotY, cane.lean + 0.025 * Math.sin(t * 0.55 + cane.appear));
        }
      }
    }

    /* shock rings */
    shockRings.forEach((ring) => {
      const age = t - ring.cue;
      if (age >= 0 && age < 1.05) {
        ring.mesh.visible = true;
        const progress = clamp01(age / 1.05);
        const radius = mix(1.25, 4.85, easeOutCubic(progress));
        const planeSize = radius / 0.414;
        ring.mesh.scale.set(planeSize, planeSize, 1);
        ring.material.opacity = Math.pow(1 - progress, 1.5) * (0.45 + 0.1 * Math.sin(ring.index * 1.7));
      } else {
        ring.mesh.visible = false;
      }
    });

    /* bursts simply read uTime */
    burstSystems.forEach((burst) => {
      burst.points.visible = t >= burst.start && t < burst.start + 3.1;
    });

    /* flashes + haze */
    flashMat.opacity = Math.min(0.16, hit * 0.125) + Math.max(0, p - 0.9) * 0.02;
    flash.scale.setScalar(15 + hit * 5.5);
    flash.position.x = tx;

    /* post */
    bloomPass.strength = 0.58 + 0.17 * hit + 0.03 * Math.min(p, 1.2) + 0.02 * smooth01(8.0, 8.5, t);
    bloomPass.radius = 0.6;
    gradePass.uniforms.uTime.value = t;
    gradePass.uniforms.uImpact.value = hit;
  }

  function render() {
    composer.render(0.016);
  }

  return {
    renderer,
    scene,
    camera,
    composer,
    bloomPass,
    resize,
    update,
    render,
    getPulse: (t) => ({ kick: kickEnvelope(t), impact: impactEnvelope(t) }),
    debug: {
      treePoints,
      treeGroup,
      topAtom,
      weaverRoot,
      weaverHeads,
      weaverCometRibbons,
      burstSystems,
      ornamentGroup,
      ornaments,
      ornamentStars,
      specialOrnaments,
      goldOrbitField,
      snowField,
      giftGroup,
      gifts,
      canes,
      trailLife: WEAVE_TRAIL_LIFE,
      depositRange: {
        min: Math.min(...treeData.delays),
        max: Math.max(...treeData.delays),
        count: treeData.delays.length,
      },
    },
  };
}
