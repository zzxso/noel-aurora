export const TAU = Math.PI * 2;
export const TREE_BASE = 1.08;
export const TREE_TOP = 9.55;
export const STAR_Y = 10.22;

export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const lerp = (a, b, t) => a + (b - a) * t;

export function smoothstep(min, max, value) {
  const t = clamp((value - min) / (max - min), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(value) {
  const t = 1 - clamp(value, 0, 1);
  return 1 - t * t * t;
}

export function easeInOutCubic(value) {
  const t = clamp(value, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Small deterministic PRNG so every reload grows the exact same forest. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed = 12252026) {
  const next = mulberry32(seed);
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    pick: (items) => items[Math.floor(next() * items.length)],
    sign: () => (next() < 0.5 ? -1 : 1),
  };
}

function hash2(ix, iy) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise2(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

export function fbm2(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoise2(x * freq + i * 13.7, y * freq - i * 7.3);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

/** Tree silhouette: widest just above the snow, tapering to a slender tip. */
export function treeRadiusAt(y) {
  const t = clamp((y - TREE_BASE) / (TREE_TOP - TREE_BASE), 0, 1);
  return Math.pow(1 - t, 0.86) * 3.18 * (1 + 0.035 * Math.sin(t * 29)) + 0.12;
}

/** Snowfield height. Flat under the ice lake, rolling into small drifts outside it. */
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const land = smoothstep(5.5, 12.5, r);
  if (land < 0.0001) return 0;
  const n1 = fbm2(x * 0.105 + 11.2, z * 0.105 - 4.6, 4) - 0.48;
  const n2 = fbm2(x * 0.29 - 3.1, z * 0.29 + 8.2, 2) - 0.5;
  const ridge = 0.5 + 0.5 * Math.sin(x * 0.085 + 1.3) * Math.cos(z * 0.072 - 0.4);
  const far = smoothstep(16, 38, r);
  const height = 0.34 + ridge * 0.7 + n1 * 1.55 + n2 * 0.42 + far * 0.85;
  return land * Math.max(0.035, height);
}

export function sampleCatmull(values, progress) {
  const n = values.length;
  const x = clamp(progress, 0, 1) * (n - 1);
  const i = Math.min(Math.floor(x), n - 2);
  const t = x - i;
  const p0 = values[Math.max(i - 1, 0)];
  const p1 = values[i];
  const p2 = values[i + 1];
  const p3 = values[Math.min(i + 2, n - 1)];
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export function formatOrdinal(number) {
  return String(number).padStart(2, '0');
}
