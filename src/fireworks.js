import * as THREE from 'three';
import { TAU, makeRng, smoothstep } from './utils.js';

const PALETTES = {
  gold: ['#ffd27a', '#fff0c9', '#ffb057', '#ffe6a0', '#ffffff'],
  ruby: ['#ff6b78', '#ff9a72', '#ffd08a', '#ffe9d2', '#ff4d66'],
  emerald: ['#43f5c1', '#a0ffd9', '#d2f6ff', '#73e7ff', '#fff6d6'],
  frost: ['#8ecbff', '#d9efff', '#ffffff', '#67d8ff', '#ffd9a8'],
  rose: ['#ff9fbd', '#ffc5a8', '#ffe0c2', '#ffd7e6', '#ffffff'],
};

const VERTEX = /* glsl */ `
  uniform float uPointScale;
  uniform float uPixelRatio;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPointScale * uPixelRatio / max(1.0, -mv.z);
    vColor = aColor;
    vAlpha = aAlpha;
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    if (vAlpha < 0.003) discard;
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float core = 1.0 - smoothstep(0.0, 0.55, d);
    float halo = pow(max(0.0, 1.0 - d), 2.6);
    vec3 color = vColor * (2.3 * core + 1.05 * halo);
    gl_FragColor = vec4(color, vAlpha * (0.9 * core + 0.5 * halo));
  }
`;

function paletteToRgb(paletteName, boost = 2.1) {
  const hexes = Array.isArray(paletteName) ? paletteName : PALETTES[paletteName] || PALETTES.gold;
  const colors = [];
  for (const hex of hexes) {
    const c = new THREE.Color(hex);
    colors.push([c.r * boost, c.g * boost, c.b * boost]);
  }
  return colors;
}

export class Fireworks {
  constructor(scene, { capacity = 4800, pixelRatio = 1 } = {}) {
    this.capacity = capacity;
    this.cursor = 0;
    this.queue = [];
    this.rng = makeRng(25122026);
    this.onBurst = null;

    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.alphas = new Float32Array(capacity);

    this.velocities = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.gravity = new Float32Array(capacity);
    this.baseSize = new Float32Array(capacity);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, -4), 80);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uPointScale: { value: 1200 },
        uPixelRatio: { value: pixelRatio },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    scene.add(this.points);
    this.alive = 0;
  }

  setViewportMetrics(pointScale, pixelRatio) {
    this.material.uniforms.uPointScale.value = pointScale;
    this.material.uniforms.uPixelRatio.value = pixelRatio;
  }

  burstAt(position, paletteName = 'gold', count = 160, speed = 4.5, options = {}) {
    const {
      life = 2.0,
      gravity = 1.7,
      drag = 0.72,
      upBias = 0.25,
      size = 0.13,
      palette,
    } = options;
    const rgb = paletteToRgb(palette || paletteName, options.boost ?? 2.1);
    const { rng } = this;
    const max = this.capacity;

    for (let n = 0; n < count; n += 1) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % max;

      // Two interleaved shells give each burst a brighter core and airy outer halo.
      const shell = n < count * 0.3 ? 0.56 : 1.0;
      const theta = rng.range(0, TAU);
      const z = rng.range(-1, 1);
      const planar = Math.sqrt(Math.max(0, 1 - z * z));
      const radial = Math.pow(rng.next(), 0.42) * shell;
      const velocity = speed * radial * rng.range(0.86, 1.12);
      const vx = Math.cos(theta) * planar * velocity;
      const vy = Math.sin(theta) * planar * velocity + speed * upBias * radial;
      const vz = z * velocity;

      this.positions[i * 3] = position[0] + rng.range(-0.12, 0.12);
      this.positions[i * 3 + 1] = position[1] + rng.range(-0.12, 0.12);
      this.positions[i * 3 + 2] = position[2] + rng.range(-0.12, 0.12);
      this.velocities[i * 3] = vx;
      this.velocities[i * 3 + 1] = vy;
      this.velocities[i * 3 + 2] = vz;

      const particleLife = life * rng.range(0.62, 1.22);
      this.life[i] = particleLife;
      this.maxLife[i] = particleLife;
      this.drag[i] = drag * rng.range(0.85, 1.2);
      this.gravity[i] = gravity * rng.range(0.82, 1.2);
      this.baseSize[i] = size * 0.72 * rng.range(0.64, 1.34) * (n % 11 === 0 ? 1.42 : 1);
      const chosen = rgb[rng.int(0, rgb.length - 1)];
      this.colors[i * 3] = chosen[0];
      this.colors[i * 3 + 1] = chosen[1];
      this.colors[i * 3 + 2] = chosen[2];
      this.alphas[i] = 0.001;
      this.sizes[i] = this.baseSize[i];
    }

    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aColor.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;
    this.points.geometry.attributes.aAlpha.needsUpdate = true;
    this.alive = Math.min(max, this.alive + count);
    this.onBurst?.(Math.min(1, count / 180));
  }

  schedule(delay, position, paletteName, count, speed, options = {}) {
    this.queue.push({ delay, position, paletteName, count, speed, options });
  }

  launchShow(starPosition = [0, 10.2, 0], { soft = false } = {}) {
    const star = Array.isArray(starPosition) ? starPosition : starPosition.toArray();
    if (soft) {
      this.burstAt([-4.3, 9.15, -3.0], 'gold', 125, 3.25, { life: 2.35, gravity: 1.3, drag: 0.78, size: 0.135 });
      this.schedule(0.72, [4.1, 9.55, -4.6], 'frost', 130, 3.4, { life: 2.25, gravity: 1.35, drag: 0.78, size: 0.13 });
      this.schedule(1.32, [1.8, 9.75, -6.0], 'emerald', 115, 3.5, { life: 2.2, gravity: 1.25, drag: 0.72, size: 0.125 });
      return;
    }

    // Overture: a twinkle at the star, then a rising curtain of fireworks.
    this.burstAt(star, 'gold', 100, 3.8, { life: 1.7, gravity: 1.05, drag: 0.95, upBias: 0.15, size: 0.105 });
    this.schedule(0.32, [-4.5, 9.0, -2.7], 'gold', 175, 4.0, { life: 2.5, gravity: 1.4, drag: 0.76, size: 0.155 });
    this.schedule(0.86, [4.5, 9.7, -4.4], 'ruby', 165, 4.15, { life: 2.4, gravity: 1.45, drag: 0.78, size: 0.15 });
    this.schedule(1.36, [-0.8, 10.3, -5.7], 'emerald', 190, 4.4, { life: 2.5, gravity: 1.2, drag: 0.64, size: 0.14, palette: ['#45f5c1', '#a0ffd9', '#ffe5a3', '#ffffff'] });
    this.schedule(1.92, [4.9, 8.6, -1.8], 'gold', 150, 3.65, { life: 2.55, gravity: 1.4, drag: 0.7, size: 0.15, upBias: 0.15 });
    this.schedule(2.36, [-4.8, 8.55, -4.0], 'frost', 165, 3.8, { life: 2.45, gravity: 1.4, drag: 0.74, size: 0.145 });
    this.schedule(2.86, [1.2, 10.5, -5.9], 'rose', 215, 4.55, { life: 2.65, gravity: 1.2, drag: 0.6, size: 0.15 });
    this.schedule(3.36, [-2.8, 9.3, -4.6], 'emerald', 175, 4.05, { life: 2.5, gravity: 1.4, drag: 0.7, size: 0.145 });
    this.schedule(3.82, [3.9, 10.0, -5.4], 'gold', 185, 4.25, { life: 2.65, gravity: 1.25, drag: 0.62, size: 0.155 });
    this.schedule(4.32, [0.0, 9.6, -3.2], 'ruby', 155, 3.85, { life: 2.45, gravity: 1.5, drag: 0.8, size: 0.14 });
  }

  update(dt) {
    // Timed queues.
    if (this.queue.length) {
      for (let q = this.queue.length - 1; q >= 0; q -= 1) {
        const item = this.queue[q];
        item.delay -= dt;
        if (item.delay <= 0) {
          this.queue.splice(q, 1);
          this.burstAt(item.position, item.paletteName, item.count, item.speed, item.options);
        }
      }
    }

    if (this.alive <= 0) return;

    const { positions, velocities, life, maxLife, alphas, sizes, baseSize, drag, gravity } = this;
    const count = this.capacity;
    let liveCount = 0;

    for (let i = 0; i < count; i += 1) {
      if (life[i] <= 0) {
        if (alphas[i] !== 0) alphas[i] = 0;
        continue;
      }
      life[i] -= dt;
      if (life[i] <= 0) {
        life[i] = 0;
        alphas[i] = 0;
        sizes[i] = 0;
        continue;
      }
      liveCount += 1;

      const ix = i * 3;
      const damping = Math.exp(-drag[i] * dt);
      velocities[ix] *= damping;
      velocities[ix + 1] = velocities[ix + 1] * damping - gravity[i] * dt;
      velocities[ix + 2] *= damping;
      positions[ix] += velocities[ix] * dt;
      positions[ix + 1] += velocities[ix + 1] * dt;
      positions[ix + 2] += velocities[ix + 2] * dt;

      const ratio = Math.max(0, life[i] / maxLife[i]);
      const fadeIn = smoothstep(1.0, 0.86, ratio);
      const fadeOut = smoothstep(0.0, 0.4, ratio);
      const shimmer = 0.82 + 0.18 * Math.sin(life[i] * 37 + i * 1.37);
      alphas[i] = fadeIn * fadeOut * shimmer;
      sizes[i] = baseSize[i] * (0.36 + 0.64 * Math.sqrt(ratio));
    }

    this.alive = liveCount;
    const attrs = this.points.geometry.attributes;
    attrs.position.needsUpdate = true;
    attrs.aAlpha.needsUpdate = true;
    attrs.aSize.needsUpdate = true;
    attrs.aColor.needsUpdate = true;
  }
}
