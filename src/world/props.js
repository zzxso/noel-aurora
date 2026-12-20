import * as THREE from 'three';
import { TAU, makeRng, terrainHeight } from '../utils.js';
import { createWrappingTexture } from '../textures.js';

/* -------------------------------------------------------------------------- */
/*  Gifts in hand-patterned paper                                              */
/* -------------------------------------------------------------------------- */

export function createGifts(scene, quality, { glowTexture }) {
  const rng = makeRng(25121998);
  const root = new THREE.Group();
  root.name = 'Gifts';
  scene.add(root);

  const paperMaterials = {
    ruby: new THREE.MeshPhysicalMaterial({
      map: createWrappingTexture('ruby'),
      roughness: 0.5,
      metalness: 0.04,
      clearcoat: 0.3,
      clearcoatRoughness: 0.5,
      envMapIntensity: 0.8,
    }),
    forest: new THREE.MeshPhysicalMaterial({
      map: createWrappingTexture('forest'),
      roughness: 0.54,
      metalness: 0.04,
      clearcoat: 0.24,
      clearcoatRoughness: 0.52,
      envMapIntensity: 0.75,
    }),
    ivory: new THREE.MeshPhysicalMaterial({
      map: createWrappingTexture('ivory'),
      roughness: 0.56,
      metalness: 0.03,
      clearcoat: 0.2,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.7,
    }),
  };
  const ribbonMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#e3b873'),
    roughness: 0.24,
    metalness: 0.84,
    clearcoat: 0.8,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.2,
  });
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: glowTexture,
    color: 0x000000,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const bowGeometry = new THREE.TorusGeometry(0.18, 0.032, 8, 28, Math.PI * 1.6);
  const knotGeometry = new THREE.SphereGeometry(0.065, 12, 10);
  const shadowGeometry = new THREE.PlaneGeometry(1, 1);

  const specs = [
    { a: -0.72, r: 4.12, w: 0.96, h: 0.72, d: 0.82, kind: 'ruby', rot: 0.22 },
    { a: -0.25, r: 4.62, w: 0.66, h: 0.5, d: 0.6, kind: 'ivory', rot: -0.34 },
    { a: 0.28, r: 4.08, w: 0.82, h: 0.98, d: 0.7, kind: 'forest', rot: 0.12 },
    { a: 0.78, r: 4.56, w: 0.64, h: 0.48, d: 0.58, kind: 'ruby', rot: -0.2 },
    { a: 1.38, r: 4.24, w: 1.04, h: 0.64, d: 0.8, kind: 'forest', rot: 0.38 },
    { a: 2.12, r: 4.2, w: 0.82, h: 0.8, d: 0.72, kind: 'ivory', rot: -0.3 },
    { a: -1.62, r: 4.24, w: 0.88, h: 0.7, d: 0.74, kind: 'forest', rot: 0.48 },
    { a: -2.5, r: 4.5, w: 0.7, h: 0.56, d: 0.62, kind: 'ruby', rot: 0.2 },
  ];

  const gifts = [];
  for (const spec of specs) {
    const group = new THREE.Group();
    const x = Math.sin(spec.a) * spec.r;
    const z = Math.cos(spec.a) * spec.r;
    group.position.set(x, 0.062, z);
    group.rotation.y = spec.rot;
    root.add(group);

    const contact = new THREE.Mesh(shadowGeometry, shadowMaterial);
    contact.rotation.x = -Math.PI / 2;
    contact.scale.set(spec.w * 2.25, spec.d * 2.25, 1);
    contact.position.set(0.05, 0.007, 0.06);
    contact.renderOrder = 2;
    group.add(contact);

    const { w, h, d } = spec;
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paperMaterials[spec.kind]);
    box.position.y = h / 2;
    box.castShadow = quality.shadows;
    box.receiveShadow = true;
    group.add(box);

    const ribbonWidth = Math.min(w, d) * 0.115;
    const ribbonLong = new THREE.Mesh(new THREE.BoxGeometry(ribbonWidth, h + 0.018, d + 0.028), ribbonMaterial);
    ribbonLong.position.y = h / 2 + 0.004;
    ribbonLong.castShadow = quality.shadows;
    group.add(ribbonLong);

    const ribbonCross = new THREE.Mesh(new THREE.BoxGeometry(w + 0.028, h + 0.018, ribbonWidth), ribbonMaterial);
    ribbonCross.position.y = h / 2 + 0.004;
    ribbonCross.castShadow = quality.shadows;
    group.add(ribbonCross);

    const bowScale = Math.min(w, d) * 0.56;
    for (const side of [-1, 1]) {
      const loop = new THREE.Mesh(bowGeometry, ribbonMaterial);
      loop.position.set(side * bowScale * 0.4, h + 0.035, 0);
      loop.scale.set(bowScale * 0.76, bowScale * 0.6, bowScale * 0.62);
      loop.rotation.z = side * 0.2;
      if (side === 1) loop.scale.x *= -1;
      loop.castShadow = quality.shadows;
      group.add(loop);
    }
    const knot = new THREE.Mesh(knotGeometry, ribbonMaterial);
    knot.position.set(0, h + 0.045, 0);
    knot.scale.setScalar(bowScale * 1.15);
    group.add(knot);

    gifts.push({ group, baseY: group.position.y, phase: rng.range(0, TAU) });
  }

  return { root, gifts };
}

/* -------------------------------------------------------------------------- */
/*  Victorian garden lanterns around the lake                                  */
/* -------------------------------------------------------------------------- */

export function createLanterns(scene, quality, { glowTexture }) {
  const rng = makeRng(12241176);
  const root = new THREE.Group();
  root.name = 'Lanterns';
  scene.add(root);

  const ironMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#0d151a'),
    roughness: 0.38,
    metalness: 0.78,
    envMapIntensity: 1.05,
  });
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffd18a').multiplyScalar(1.25),
    toneMapped: true,
  });
  const snowCapMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b7cfdf'),
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 0.3,
  });

  const postGeometry = new THREE.CylinderGeometry(0.052, 0.082, 2.25, 10);
  const footGeometry = new THREE.CylinderGeometry(0.15, 0.2, 0.14, 12);
  const collarGeometry = new THREE.CylinderGeometry(0.095, 0.095, 0.07, 10);
  const frameBarGeometry = new THREE.BoxGeometry(0.024, 0.44, 0.024);
  const capBoxGeometry = new THREE.BoxGeometry(0.35, 0.045, 0.35);
  const glassGeometry = new THREE.BoxGeometry(0.255, 0.4, 0.255);
  const roofGeometry = new THREE.ConeGeometry(0.275, 0.21, 4);
  const finialGeometry = new THREE.SphereGeometry(0.045, 10, 8);
  const snowCapGeometry = new THREE.ConeGeometry(0.205, 0.085, 4);
  const glowPlaneGeometry = new THREE.PlaneGeometry(1, 1);

  const specs = [
    { a: -1.02, r: 6.25 },
    { a: 0.66, r: 6.45 },
    { a: 2.08, r: 6.55 },
    { a: -2.28, r: 6.35 },
  ];

  const lanterns = [];
  specs.forEach((spec, index) => {
    const x = Math.sin(spec.a) * spec.r;
    const z = Math.cos(spec.a) * spec.r;
    const groundY = terrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, groundY, z);
    group.rotation.y = spec.a;
    root.add(group);

    const post = new THREE.Mesh(postGeometry, ironMaterial);
    post.position.y = 1.125;
    post.castShadow = quality.shadows;
    group.add(post);

    const foot = new THREE.Mesh(footGeometry, ironMaterial);
    foot.position.y = 0.07;
    group.add(foot);

    const collar = new THREE.Mesh(collarGeometry, ironMaterial);
    collar.position.y = 2.23;
    group.add(collar);

    // Lantern cage: four corner bars, floor and roof plates.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bar = new THREE.Mesh(frameBarGeometry, ironMaterial);
        bar.position.set(sx * 0.128, 2.47, sz * 0.128);
        group.add(bar);
      }
    }
    const bottom = new THREE.Mesh(capBoxGeometry, ironMaterial);
    bottom.position.y = 2.25;
    group.add(bottom);

    const glass = new THREE.Mesh(glassGeometry, glowMaterial);
    glass.position.y = 2.47;
    group.add(glass);

    const top = new THREE.Mesh(capBoxGeometry, ironMaterial);
    top.position.y = 2.705;
    group.add(top);

    const roof = new THREE.Mesh(roofGeometry, ironMaterial);
    roof.position.y = 2.83;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = quality.shadows;
    group.add(roof);

    const snowCap = new THREE.Mesh(snowCapGeometry, snowCapMaterial);
    snowCap.position.y = 2.895;
    snowCap.rotation.y = Math.PI / 4;
    group.add(snowCap);

    const finial = new THREE.Mesh(finialGeometry, ironMaterial);
    finial.position.y = 3.01;
    group.add(finial);

    // Soft glow and a warm pool on the snow.
    const haloMaterial = new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color('#ffc475'),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMaterial);
    halo.position.y = 2.47;
    halo.scale.setScalar(1.65);
    group.add(halo);

    const poolMaterial = new THREE.MeshBasicMaterial({
      map: glowTexture,
      color: new THREE.Color('#ffb765').multiplyScalar(0.9),
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pool = new THREE.Mesh(glowPlaneGeometry, poolMaterial);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.14;
    pool.scale.set(3.4, 3.4, 1);
    pool.renderOrder = 2;
    group.add(pool);

    let light = null;
    if (index < 3) {
      light = new THREE.PointLight(new THREE.Color('#ffc27a'), 9.5, 10, 2);
      light.position.y = 2.44;
      group.add(light);
    }

    lanterns.push({
      group,
      halo,
      haloMaterial,
      poolMaterial,
      glass,
      light,
      baseIntensity: light ? light.intensity : 0,
      phase: rng.range(0, TAU),
    });
  });

  return { root, lanterns };
}

export function updateProps(gifts, lanterns, time, energy, reducedMotion) {
  const t = reducedMotion ? time * 0.25 : time;
  for (const lamp of lanterns) {
    const flicker =
      0.84 + 0.11 * Math.sin(t * 2.7 + lamp.phase) * Math.sin(t * 0.63 + lamp.phase * 1.7) + 0.04 * Math.sin(t * 9.1 + lamp.phase);
    if (lamp.light) lamp.light.intensity = lamp.baseIntensity * (flicker + energy * 0.35);
    lamp.haloMaterial.opacity = 0.36 + (flicker - 0.84) * 0.6 + energy * 0.08;
    lamp.poolMaterial.opacity = 0.12 + energy * 0.06;
  }
  for (const gift of gifts) {
    // A barely-there breathing bob keeps the still life feeling alive.
    gift.group.position.y = gift.baseY + Math.sin(t * 0.72 + gift.phase) * 0.008;
  }
}
