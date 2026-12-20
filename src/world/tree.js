import * as THREE from 'three';
import {
  STAR_Y,
  TAU,
  TREE_BASE,
  TREE_TOP,
  clamp,
  lerp,
  makeRng,
  smoothstep,
  treeRadiusAt,
} from '../utils.js';
import {
  colorToLinear,
  createSparkleMaterial,
  createSparklePoints,
  mixColor,
  scaleColor,
} from './common.js';

export const STARTER_WISHES = [
  { id: 'noel-1', text: '愿你在飘雪的日子里，也有人为你留一盏灯。', from: '—— 来自冬夜的星愿' },
  { id: 'noel-2', text: '祝你此后的每一次出发，都能带着光亮回来。', from: '—— 来自冬夜的星愿' },
  { id: 'noel-3', text: '愿所有迟来的好消息，都在这个冬天与你撞个满怀。', from: '—— 来自冬夜的星愿' },
  { id: 'noel-4', text: '如果快乐太难，那就先祝你今晚睡个好觉，做个好梦。', from: '—— 来自冬夜的星愿' },
  { id: 'noel-5', text: '愿你眼里有星辰，心中有山海，所行皆坦途。', from: '—— 来自冬夜的星愿' },
  { id: 'noel-6', text: '希望这个冬天，有人暖手，有事可盼，有梦可追。', from: '—— 来自冬夜的星愿' },
  { id: 'noel-7', text: '愿你被这个世界温柔以待，也永远保有爱人的勇气。', from: '—— 来自冬夜的星愿' },
];

const WISH_SLOTS = [
  { y: 2.72, a: -0.48 },
  { y: 3.42, a: 0.54 },
  { y: 4.18, a: 0.03 },
  { y: 4.94, a: 0.8 },
  { y: 5.72, a: -0.64 },
  { y: 6.46, a: 0.26 },
  { y: 7.2, a: -0.28 },
];

const UP = new THREE.Vector3(0, 1, 0);

const ORB_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const ORB_FRAGMENT = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uCore;
  uniform vec3 uRim;
  uniform float uTime;
  uniform float uGlow;
  uniform float uHover;
  uniform float uPhase;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocal;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewDir);
    float facing = clamp(dot(n, v), 0.0, 1.0);
    float fresnel = pow(1.0 - facing, 2.0);

    // A slow river of light folded inside the crystal.
    float flow = sin(vLocal.y * 7.0 + vLocal.x * 4.5 - vLocal.z * 6.0 + uTime * 0.95 + uPhase) * 0.5 + 0.5;
    float veil = sin(vLocal.y * 15.0 - vLocal.x * 3.0 - uTime * 1.55 + uPhase * 1.7) * 0.5 + 0.5;
    float band = smoothstep(0.56, 0.94, flow * 0.64 + veil * 0.36);

    vec3 color = uBase * (0.46 + 0.32 * flow);
    color += uCore * (0.2 + 0.26 * facing + 0.36 * band * uGlow);
    color += uRim * fresnel * (0.85 + 0.4 * uHover);

    vec3 l1 = normalize(vec3(-0.45, 0.66, 0.62));
    vec3 l2 = normalize(vec3(0.52, -0.08, 0.85));
    float spec1 = pow(max(dot(n, normalize(l1 + v)), 0.0), 44.0);
    float spec2 = pow(max(dot(n, normalize(l2 + v)), 0.0), 26.0);
    color += vec3(1.0, 0.93, 0.8) * spec1 * (1.0 + 0.35 * uGlow);
    color += vec3(0.7, 0.88, 1.0) * spec2 * 0.8;

    // A soft light-heart floating off-centre, like a star caught in glass.
    float heart = exp(-pow(length(vLocal.xy - vec2(0.06, 0.1)) * 4.2, 2.0));
    color += uCore * heart * (0.14 + 0.15 * uGlow);

    gl_FragColor = vec4(color, 1.0);
  }
`;

function createWishOrbMaterial(isUser, phase) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(isUser ? '#5a281c' : '#592b0f') },
      uCore: { value: new THREE.Color(isUser ? '#ffad84' : '#ffc969').multiplyScalar(0.94) },
      uRim: { value: new THREE.Color(isUser ? '#ffd1d6' : '#8bdaff').multiplyScalar(0.92) },
      uTime: { value: 0 },
      uGlow: { value: 0.9 },
      uHover: { value: 0 },
      uPhase: { value: phase },
    },
    vertexShader: ORB_VERTEX,
    fragmentShader: ORB_FRAGMENT,
  });
}

function makeBranchGeometry(frost = false) {
  const positions = [];
  const colors = [];
  const indices = [];

  const palette = frost
    ? {
        base: colorToLinear('#0d2429'),
        mid: colorToLinear('#446973'),
        tip: colorToLinear('#a8cbd5'),
      }
    : {
        base: colorToLinear('#041b16'),
        mid: colorToLinear('#114533'),
        tip: colorToLinear('#4d8a70'),
      };

  function addBlade(spread, azimuth, start, length, width) {
    const sinS = Math.sin(spread);
    const cosS = Math.cos(spread);
    const cosA = Math.cos(azimuth);
    const sinA = Math.sin(azimuth);
    const dx = sinS * cosA;
    const dy = cosS;
    const dz = sinS * sinA;
    const sx = -sinA;
    const sz = cosA;
    const rx = cosS * cosA;
    const ry = -sinS;
    const rz = cosS * sinA;

    const baseIndex = positions.length / 3;
    const steps = 5;
    for (let j = 0; j <= steps; j += 1) {
      const t = j / steps;
      const along = start + t * length;
      const curl = -0.075 * length * Math.sin(Math.PI * t);
      const cx = dx * along + rx * curl;
      const cy = dy * along + ry * curl;
      const cz = dz * along + rz * curl;
      const halfWidth = width * length * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.84)), 0.78);

      positions.push(cx - sx * halfWidth, cy, cz - sz * halfWidth);
      positions.push(cx + sx * halfWidth, cy, cz + sz * halfWidth);

      const color = mixColor(palette.base, palette.mid, smoothstep(0.04, 0.58, t));
      const tipColor = mixColor(color, palette.tip, smoothstep(0.5, 1.0, t));
      colors.push(...tipColor, ...tipColor);
    }
    for (let j = 0; j < steps; j += 1) {
      const a = baseIndex + j * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Central two-sided frond and a ring of angled needles.
  addBlade(0.0, 0.0, 0.02, 1.0, 0.066);
  addBlade(0.0, Math.PI / 2, 0.02, 0.94, 0.058);
  const directions = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
  for (const azimuth of directions) {
    addBlade(0.7, azimuth + 0.1, 0.12, 0.64, 0.062);
    addBlade(0.96, azimuth + 0.32, 0.33, 0.54, 0.056);
    addBlade(0.82, azimuth + Math.PI / 4, 0.22, 0.52, 0.052);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createStarGeometry() {
  const rim = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? 1 : 0.44;
    rim.push(new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0));
  }
  const front = new THREE.Vector3(0, 0, 0.26);
  const back = new THREE.Vector3(0, 0, -0.26);
  const positions = [];
  const tri = (a, b, c) => positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let i = 0; i < 10; i += 1) {
    const a = rim[i];
    const b = rim[(i + 1) % 10];
    tri(front, b, a);
    tri(back, a, b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function orbRadiusFor(y) {
  return treeRadiusAt(y) * 1.06 + 0.17;
}

class WishOrbs {
  constructor({ root, wishes, glowTexture, starGlowTexture, rng }) {
    this.root = root;
    this.glowTexture = glowTexture;
    this.starGlowTexture = starGlowTexture;
    this.rng = rng;
    this.orbs = [];
    this.meshes = [];

    this.sphereGeometry = new THREE.SphereGeometry(1, 28, 20);
    this.capGeometry = new THREE.CylinderGeometry(0.105, 0.14, 0.1, 14);
    this.capMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#edc77f'),
      roughness: 0.24,
      metalness: 0.92,
      envMapIntensity: 1.5,
    });

    wishes.forEach((wish) => this.add(wish, { instant: true }));
  }

  _findFreePosition() {
    const rng = this.rng;
    const existing = this.orbs;
    for (let attempt = 0; attempt < 90; attempt += 1) {
      const y = lerp(2.35, 7.6, rng.next());
      const angle = rng.range(-0.7, 0.86);
      const radius = orbRadiusFor(y) + rng.range(0.04, 0.16);
      const x = Math.sin(angle) * radius;
      const z = Math.cos(angle) * radius;
      const free = existing.every((orb) => orb.position.distanceTo(new THREE.Vector3(x, y, z)) > 0.78);
      if (free) return new THREE.Vector3(x, y, z);
    }
    return new THREE.Vector3(0.8, 7.9, 0.75);
  }

  add(wish, { instant = false } = {}) {
    const index = this.orbs.length;
    let position;
    if (index < WISH_SLOTS.length) {
      const slot = WISH_SLOTS[index];
      const radius = orbRadiusFor(slot.y);
      position = new THREE.Vector3(Math.sin(slot.a) * radius, slot.y, Math.cos(slot.a) * radius);
    } else {
      position = this._findFreePosition();
    }

    const isUser = Boolean(wish.user);
    const phase = this.rng.range(0, TAU);
    const orbMaterial = createWishOrbMaterial(isUser, phase);

    const group = new THREE.Group();
    group.position.copy(position);

    const radius = isUser ? this.rng.range(0.265, 0.295) : this.rng.range(0.225, 0.265);
    const mesh = new THREE.Mesh(this.sphereGeometry, orbMaterial);
    mesh.scale.setScalar(radius);
    mesh.userData.orb = null;
    group.add(mesh);

    const cap = new THREE.Mesh(this.capGeometry, this.capMaterial);
    cap.position.y = radius * 1.0;
    const capScale = radius / 0.26;
    cap.scale.set(capScale, capScale, capScale);
    group.add(cap);

    const haloMaterial = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: new THREE.Color(isUser ? '#ffb38f' : '#ffc36f'),
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });
    const halo = new THREE.Sprite(haloMaterial);
    halo.position.z = 0.02;
    halo.scale.setScalar(radius * 3.8);
    group.add(halo);

    const sparkMaterial = new THREE.SpriteMaterial({
      map: this.starGlowTexture,
      color: new THREE.Color('#fff1cf'),
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });
    const spark = new THREE.Sprite(sparkMaterial);
    spark.position.z = radius * 0.86;
    spark.scale.setScalar(radius * 2.25);
    group.add(spark);

    this.root.add(group);

    const data = {
      ...wish,
      index: index + 1,
      radius,
      phase,
      reveal: instant ? 1 : 0,
      hover: 0,
      hoverTarget: 0,
      position: position.clone(),
      group,
      mesh,
      material: orbMaterial,
      halo,
      haloMaterial,
      spark,
      sparkMaterial,
      cap,
    };
    mesh.userData.orb = data;
    this.orbs.push(data);
    this.meshes.push(mesh);
    return data;
  }

  update(dt, elapsed, reducedMotion) {
    const time = reducedMotion ? elapsed * 0.2 : elapsed;
    for (const orb of this.orbs) {
      orb.reveal += dt * 1.8;
      orb.hover += (orb.hoverTarget - orb.hover) * (1 - Math.exp(-dt * 9));
      const appear = orb.reveal >= 1 ? 1 : Math.max(0.001, easeOutBack(clamp(orb.reveal, 0, 1)));
      const pulse = 1 + 0.055 * Math.sin(time * 2.3 + orb.phase) + 0.1 * orb.hover;
      orb.mesh.scale.setScalar(orb.radius * pulse * appear);
      orb.material.uniforms.uTime.value = time;
      orb.material.uniforms.uGlow.value = 0.86 + 0.24 * Math.sin(time * 2.1 + orb.phase + 0.7) + 0.7 * orb.hover;
      orb.material.uniforms.uHover.value = orb.hover;
      orb.halo.scale.setScalar(orb.radius * (appear * (2.55 + 0.3 * Math.sin(time * 1.9 + orb.phase) + 0.7 * orb.hover)));
      orb.haloMaterial.opacity = 0.18 + 0.05 * Math.sin(time * 2.0 + orb.phase) + 0.22 * orb.hover;
      orb.spark.scale.setScalar(orb.radius * appear * (1.65 + 0.2 * Math.sin(time * 2.4 + orb.phase) + 0.45 * orb.hover));
      orb.sparkMaterial.opacity = 0.24 + 0.08 * Math.sin(time * 2.6 + orb.phase) + 0.26 * orb.hover;
      orb.cap.position.y = orb.radius * pulse * appear * 1.0;
      orb.cap.scale.setScalar((orb.radius * pulse * appear) / 0.26);
    }
  }
}

export function createTree(scene, quality, { glowTexture, starGlowTexture }) {
  const rng = makeRng(12251999);
  const root = new THREE.Group();
  root.name = 'NoelTree';
  scene.add(root);

  /* ----------------------------- tree silhouette ----------------------------- */

  const corePoints = [new THREE.Vector2(0.02, TREE_BASE - 0.26)];
  const coreSteps = 26;
  for (let i = 0; i <= coreSteps; i += 1) {
    const y = lerp(TREE_BASE - 0.22, TREE_TOP + 0.12, i / coreSteps);
    const radius = Math.max(0.02, treeRadiusAt(clamp(y, TREE_BASE, TREE_TOP)) * 0.67);
    corePoints.push(new THREE.Vector2(radius, y));
  }
  corePoints.push(new THREE.Vector2(0.015, TREE_TOP + 0.24));
  const coreGeometry = new THREE.LatheGeometry(corePoints, 56);
  const coreMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#03130f'),
    roughness: 0.9,
    metalness: 0.04,
    envMapIntensity: 0.12,
    emissive: new THREE.Color('#010b08'),
    emissiveIntensity: 0.7,
  });
  const core = new THREE.Mesh(coreGeometry, coreMaterial);
  core.castShadow = quality.shadows;
  core.receiveShadow = true;
  root.add(core);

  const trunkGeometry = new THREE.CylinderGeometry(0.22, 0.44, 2.1, 16);
  const trunkMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1a110c'),
    roughness: 0.82,
    metalness: 0.05,
    envMapIntensity: 0.24,
  });
  const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
  trunk.position.y = 0.82;
  trunk.castShadow = quality.shadows;
  trunk.receiveShadow = true;
  root.add(trunk);

  /* -------------------------------- branches -------------------------------- */

  const branchGeometry = makeBranchGeometry(false);
  const branchMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.06,
    side: THREE.DoubleSide,
    envMapIntensity: 0.26,
    emissive: new THREE.Color('#031510'),
    emissiveIntensity: 0.62,
  });
  const branches = new THREE.InstancedMesh(branchGeometry, branchMaterial, quality.branches);
  branches.castShadow = quality.shadows;
  branches.receiveShadow = true;
  branches.frustumCulled = false;

  const frostGeometry = makeBranchGeometry(true);
  const frostMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.05,
    side: THREE.DoubleSide,
    envMapIntensity: 0.34,
    emissive: new THREE.Color('#08141c'),
    emissiveIntensity: 0.32,
  });
  const frostBranches = new THREE.InstancedMesh(frostGeometry, frostMaterial, quality.frostBranches);
  frostBranches.castShadow = false;
  frostBranches.receiveShadow = true;
  frostBranches.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const alignQ = new THREE.Quaternion();
  const rollQ = new THREE.Quaternion();
  const quaternion = new THREE.Quaternion();
  const direction = new THREE.Vector3();
  const position = new THREE.Vector3();
  const scaleVector = new THREE.Vector3();
  const tint = new THREE.Color();

  const placeBranch = (mesh, index, { frost, angle, y, lengthFactor }) => {
    const heightT = clamp((y - TREE_BASE) / (TREE_TOP - TREE_BASE), 0, 1);
    const length = treeRadiusAt(y) * lengthFactor;
    const tilt = lerp(-0.24, 0.08, heightT) + rng.range(-0.075, 0.075) - (frost ? 0.01 : 0);
    direction.set(Math.cos(angle), tilt, Math.sin(angle)).normalize();
    alignQ.setFromUnitVectors(UP, direction);
    rollQ.setFromAxisAngle(UP, rng.range(0, TAU));
    quaternion.multiplyQuaternions(alignQ, rollQ);
    position.set(Math.cos(angle) * 0.03, y, Math.sin(angle) * 0.03);
    scaleVector.set(length, length * 1.04, length);
    matrix.compose(position, quaternion, scaleVector);
    mesh.setMatrixAt(index, matrix);
    tint.setScalar(rng.range(0.78, 1.13));
    mesh.setColorAt(index, tint);
  };

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < quality.branches; i += 1) {
    const u = (i + 0.5) / quality.branches;
    const y = lerp(TREE_BASE + 0.035, TREE_TOP - 0.06, Math.pow(u, 1.08));
    const angle = i * goldenAngle * 1.0 + rng.range(-0.09, 0.09);
    let lengthFactor = rng.range(0.72, 1.01);
    if (i % 17 === 0) lengthFactor *= 0.58;
    if (i % 23 === 0) lengthFactor *= 0.82;
    placeBranch(branches, i, { frost: false, angle, y, lengthFactor });
  }
  for (let i = 0; i < quality.frostBranches; i += 1) {
    const y = rng.range(TREE_BASE + 0.35, TREE_TOP - 0.25);
    const angle = i * goldenAngle * 1.37 + rng.range(-0.2, 0.2);
    placeBranch(frostBranches, i, { frost: true, angle, y, lengthFactor: rng.range(0.76, 0.96) });
  }
  branches.instanceMatrix.needsUpdate = true;
  branches.instanceColor.needsUpdate = true;
  frostBranches.instanceMatrix.needsUpdate = true;
  frostBranches.instanceColor.needsUpdate = true;
  root.add(branches, frostBranches);

  /* ------------------------- needles of living starlight ------------------------- */

  const sparkPositions = [];
  const sparkColors = [];
  const sparkSizes = [];
  const sparkPhases = [];
  const sparkSpeeds = [];
  const emerald = colorToLinear('#73dfad');
  const mint = colorToLinear('#c5f5dc');
  const ice = colorToLinear('#a9dcff');
  const gold = colorToLinear('#ffd691');

  for (let i = 0; i < quality.iceSparkles; i += 1) {
    const u = Math.pow(rng.next(), 0.74);
    const y = lerp(TREE_BASE + 0.12, TREE_TOP - 0.04, u) + rng.range(-0.08, 0.08);
    const angle = rng.range(0, TAU);
    const radius = treeRadiusAt(y) * rng.range(0.6, 1.035) + rng.range(-0.04, 0.06);
    sparkPositions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    const roll = rng.next();
    const tintColor = roll < 0.48 ? emerald : roll < 0.68 ? mint : roll < 0.86 ? gold : ice;
    sparkColors.push(...scaleColor(tintColor, rng.range(0.95, 1.65)));
    sparkSizes.push(rng.range(0.018, 0.052) * (rng.next() < 0.035 ? 1.5 : 1));
    sparkPhases.push(rng.range(0, TAU));
    sparkSpeeds.push(rng.range(0.9, 3.2));
  }
  const sparkMaterial = createSparkleMaterial({ opacity: 0.74, twinkle: 0.84, boost: 1.3 });
  const treeSparkles = createSparklePoints({
    positions: sparkPositions,
    colors: sparkColors,
    sizes: sparkSizes,
    phases: sparkPhases,
    speeds: sparkSpeeds,
    material: sparkMaterial,
    renderOrder: 5,
  });
  root.add(treeSparkles);

  /* ------------------------------- light garland ------------------------------- */

  const garlandPositions = [];
  const garlandColors = [];
  const garlandSizes = [];
  const garlandPhases = [];
  const garlandSpeeds = [];
  const threadPoints = [];
  const garlandCount = quality.garland;
  const turns = 6.3;

  for (let i = 0; i < garlandCount; i += 1) {
    const t = i / (garlandCount - 1);
    const y = lerp(TREE_TOP - 0.32, TREE_BASE + 0.14, Math.pow(t, 0.97));
    const angle = t * TAU * turns + 0.35 + Math.sin(t * 17) * 0.035;
    const radius = treeRadiusAt(y) * 1.028 + 0.045;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const yy = y + Math.sin(angle * 3.0) * 0.04;
    garlandPositions.push(x, yy, z);
    if (i % 5 === 0) threadPoints.push(new THREE.Vector3(x, yy, z));

    const pick = rng.next();
    const color = pick < 0.7 ? gold : pick < 0.91 ? colorToLinear('#fff0d4') : colorToLinear('#a8e8ff');
    garlandColors.push(...scaleColor(color, rng.range(1.15, 1.7)));
    const isBig = i % 17 === 0 || i === 0 || i === garlandCount - 1;
    garlandSizes.push(isBig ? rng.range(0.08, 0.11) : rng.range(0.03, 0.058));
    garlandPhases.push(rng.range(0, TAU));
    garlandSpeeds.push(rng.range(1.4, 3.0));
  }
  const garlandMaterial = createSparkleMaterial({ opacity: 0.93, twinkle: 0.55, boost: 1.85 });
  const garland = createSparklePoints({
    positions: garlandPositions,
    colors: garlandColors,
    sizes: garlandSizes,
    phases: garlandPhases,
    speeds: garlandSpeeds,
    material: garlandMaterial,
    renderOrder: 6,
  });
  root.add(garland);

  const threadGeometry = new THREE.BufferGeometry().setFromPoints(threadPoints);
  const threadMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color('#d79b4a'),
    transparent: true,
    opacity: 0.13,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lightThread = new THREE.Line(threadGeometry, threadMaterial);
  lightThread.renderOrder = 4;
  root.add(lightThread);

  /* --------------------------------- baubles --------------------------------- */

  const ornamentGeometry = new THREE.SphereGeometry(1, 22, 16);
  const ornamentMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.12,
    metalness: 0.88,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.35,
  });
  const ornaments = new THREE.InstancedMesh(ornamentGeometry, ornamentMaterial, quality.ornaments);
  ornaments.frustumCulled = false;

  const capGeometry = new THREE.CylinderGeometry(0.06, 0.075, 0.085, 10);
  const capMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#dcb16d'),
    roughness: 0.26,
    metalness: 0.9,
    envMapIntensity: 1.4,
  });
  const ornamentCaps = new THREE.InstancedMesh(capGeometry, capMaterial, quality.ornaments);
  ornamentCaps.frustumCulled = false;

  const palettePool = [
    '#e9bb62',
    '#e9bb62',
    '#b52c3e',
    '#b52c3e',
    '#eadfc9',
    '#147c63',
    '#147c63',
    '#d19670',
    '#e9bb62',
    '#b52c3e',
  ];
  const ornColor = new THREE.Color();
  const ornQuat = new THREE.Quaternion();
  const ornPos = new THREE.Vector3();
  const ornScale = new THREE.Vector3();
  const capPos = new THREE.Vector3();
  const capScale = new THREE.Vector3();
  const capQuat = new THREE.Quaternion();

  for (let i = 0; i < quality.ornaments; i += 1) {
    const y = rng.range(1.55, 9.05);
    const angle = rng.range(0, TAU);
    const radius = treeRadiusAt(y) * rng.range(0.9, 1.0) + rng.range(0.07, 0.17);
    const size = rng.range(0.115, 0.205) * (rng.next() < 0.12 ? 1.2 : 1);
    ornPos.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    ornQuat.setFromEuler(new THREE.Euler(rng.range(0, 0.7), rng.range(0, TAU), rng.range(0, 0.7)));
    ornScale.setScalar(size);
    matrix.compose(ornPos, ornQuat, ornScale);
    ornaments.setMatrixAt(i, matrix);
    ornColor.set(rng.pick(palettePool));
    ornColor.multiplyScalar(rng.range(0.86, 1.08));
    ornaments.setColorAt(i, ornColor);

    capPos.set(ornPos.x, y + size * 0.93, ornPos.z);
    capScale.set(size * 1.05, size, size * 1.05);
    matrix.compose(capPos, capQuat, capScale);
    ornamentCaps.setMatrixAt(i, matrix);
  }
  ornaments.instanceMatrix.needsUpdate = true;
  ornaments.instanceColor.needsUpdate = true;
  ornamentCaps.instanceMatrix.needsUpdate = true;
  root.add(ornaments, ornamentCaps);

  /* ------------------------------ glowing topper ------------------------------ */

  const starGeometry = createStarGeometry();
  const starMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffd47c'),
    roughness: 0.16,
    metalness: 0.86,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.8,
    emissive: new THREE.Color('#ffac3f'),
    emissiveIntensity: 1.55,
  });
  const starMesh = new THREE.Mesh(starGeometry, starMaterial);
  starMesh.position.set(0, STAR_Y, 0);
  starMesh.scale.setScalar(0.76);
  root.add(starMesh);

  const starHaloMaterial = new THREE.SpriteMaterial({
    map: starGlowTexture,
    color: new THREE.Color('#ffc46d').multiplyScalar(1.15),
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const starHalo = new THREE.Sprite(starHaloMaterial);
  starHalo.position.set(0, STAR_Y, 0.05);
  starHalo.scale.setScalar(3.9);
  starHalo.renderOrder = 9;
  root.add(starHalo);

  const starCoreMaterial = new THREE.SpriteMaterial({
    map: starGlowTexture,
    color: new THREE.Color('#fff5db'),
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const starCore = new THREE.Sprite(starCoreMaterial);
  starCore.position.set(0, STAR_Y, 0.22);
  starCore.scale.setScalar(1.45);
  starCore.renderOrder = 10;
  root.add(starCore);

  const starLight = new THREE.PointLight(new THREE.Color('#ffd390'), 30, 24, 2);
  starLight.position.set(0, STAR_Y + 0.35, 0.4);
  root.add(starLight);

  /* ---------------------------------- wishes ---------------------------------- */

  const wishOrbs = new WishOrbs({
    root,
    wishes: STARTER_WISHES,
    glowTexture,
    starGlowTexture,
    rng: makeRng(5201226),
  });

  return {
    root,
    core,
    trunk,
    branches,
    frostBranches,
    treeSparkles,
    garland,
    garlandMaterial,
    sparkMaterial,
    ornaments,
    ornamentCaps,
    threadMaterial,
    starMesh,
    starMaterial,
    starHalo,
    starHaloMaterial,
    starCore,
    starCoreMaterial,
    starLight,
    wishOrbs,
  };
}
