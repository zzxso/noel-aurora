import * as THREE from 'three';

export const QUALITY = {
  desktop: {
    mobile: false,
    shadows: true,
    branches: 740,
    frostBranches: 108,
    ornaments: 118,
    iceSparkles: 4300,
    garland: 1320,
    snow: 4400,
    stars: 1350,
    terrainSegments: 150,
    forestTrees: 40,
    snowGroundSparkles: 1500,
    maxPixelRatio: 1.75,
  },
  mobile: {
    mobile: true,
    shadows: false,
    branches: 470,
    frostBranches: 68,
    ornaments: 82,
    iceSparkles: 2500,
    garland: 860,
    snow: 2100,
    stars: 820,
    terrainSegments: 96,
    forestTrees: 32,
    snowGroundSparkles: 700,
    maxPixelRatio: 1.5,
  },
};

const SPARKLE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPointScale;
  uniform float uPixelRatio;
  uniform float uOpacity;
  uniform float uTwinkle;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float pulse = 0.5 + 0.5 * sin(uTime * aSpeed + aPhase);
    float twinkle = mix(1.0, pulse, uTwinkle);
    gl_PointSize = max(1.0, aSize * uPointScale * uPixelRatio / max(0.8, -mv.z) * (0.72 + twinkle * 0.4));
    gl_Position = projectionMatrix * mv;
    vColor = aColor;
    vAlpha = uOpacity * (0.35 + 0.65 * twinkle);
  }
`;

const SPARKLE_FRAGMENT = /* glsl */ `
  uniform float uBoost;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float core = 1.0 - smoothstep(0.0, 0.46, d);
    float halo = pow(max(0.0, 1.0 - d), 2.5);
    vec3 color = vColor * (uBoost * core + 0.72 * halo);
    gl_FragColor = vec4(color, vAlpha * (core + 0.52 * halo));
  }
`;

export function createSparkleMaterial({
  pixelRatio = 1,
  opacity = 1,
  twinkle = 0.45,
  boost = 1.6,
  blending = THREE.AdditiveBlending,
  depthTest = true,
} = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPointScale: { value: 1200 },
      uPixelRatio: { value: pixelRatio },
      uOpacity: { value: opacity },
      uTwinkle: { value: twinkle },
      uBoost: { value: boost },
    },
    vertexShader: SPARKLE_VERTEX,
    fragmentShader: SPARKLE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest,
    blending,
  });
}

export function createSparklePoints({
  positions,
  colors,
  sizes,
  phases,
  speeds,
  material,
  renderOrder = 4,
}) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speeds, 1));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = renderOrder;
  return points;
}

export function colorToLinear(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

export function scaleColor(rgb, scale) {
  return [rgb[0] * scale, rgb[1] * scale, rgb[2] * scale];
}

export function mixColor(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
