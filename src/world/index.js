import * as THREE from 'three';
import { STAR_Y, clamp, lerp } from '../utils.js';
import { createGlowTexture, createStarGlowTexture } from '../textures.js';
import { Fireworks } from '../fireworks.js';
import { QUALITY } from './common.js';
import {
  createAurora,
  createEnvironmentMap,
  createForest,
  createIceMirror,
  createRidges,
  createSky,
  createSnow,
  createTerrain,
} from './backdrop.js';
import { createTree } from './tree.js';
import { createGifts, createLanterns, updateProps } from './props.js';

export { QUALITY };

export function createWorld({
  renderer,
  scene,
  camera,
  quality = QUALITY.desktop,
  reducedMotion = false,
  pixelRatio = 1,
}) {
  const glowTexture = createGlowTexture();
  const starGlowTexture = createStarGlowTexture();

  const envTarget = createEnvironmentMap(renderer, scene);
  scene.background = new THREE.Color('#02060d');
  scene.fog = new THREE.FogExp2(new THREE.Color('#06131e'), 0.0125);

  /* --------------------------------- lighting -------------------------------- */

  const hemisphere = new THREE.HemisphereLight(new THREE.Color('#6ca7d2'), new THREE.Color('#08161d'), 0.52);
  scene.add(hemisphere);

  const moonLight = new THREE.DirectionalLight(new THREE.Color('#9bc9ff'), 1.75);
  moonLight.position.set(-15, 23, -10);
  moonLight.target.position.set(0, 4, 0);
  moonLight.castShadow = quality.shadows;
  if (quality.shadows) {
    moonLight.shadow.mapSize.set(2048, 2048);
    moonLight.shadow.camera.left = -15;
    moonLight.shadow.camera.right = 15;
    moonLight.shadow.camera.top = 18;
    moonLight.shadow.camera.bottom = -10;
    moonLight.shadow.camera.near = 1;
    moonLight.shadow.camera.far = 55;
    moonLight.shadow.bias = -0.0005;
    moonLight.shadow.normalBias = 0.045;
  }
  scene.add(moonLight, moonLight.target);

  const rimLight = new THREE.DirectionalLight(new THREE.Color('#5c9dbd'), 0.48);
  rimLight.position.set(10, 9, 16);
  scene.add(rimLight);

  const warmCore = new THREE.PointLight(new THREE.Color('#ffb35f'), 31, 19, 2);
  warmCore.position.set(0.4, 3.5, 2.5);
  scene.add(warmCore);

  const tealCore = new THREE.PointLight(new THREE.Color('#3cc9cf'), 17, 16, 2);
  tealCore.position.set(-2.8, 5.8, -2.2);
  scene.add(tealCore);

  /* ---------------------------------- world ---------------------------------- */

  const sky = createSky(scene, quality.stars);
  const aurora = createAurora(scene);
  const ridges = createRidges(scene);
  const terrain = createTerrain(scene, quality);
  const ice = createIceMirror(scene);
  const snow = createSnow(scene, quality, pixelRatio);
  const forest = createForest(scene, quality);
  const tree = createTree(scene, quality, { glowTexture, starGlowTexture });
  const gifts = createGifts(scene, quality, { glowTexture });
  const lanterns = createLanterns(scene, quality, { glowTexture });
  const fireworks = new Fireworks(scene, { capacity: 4800, pixelRatio });

  const sparkleMaterials = [
    sky.stars.material,
    terrain.sparkleMat,
    tree.sparkMaterial,
    tree.garlandMaterial,
  ];

  const metrics = {
    width: 1440,
    height: 900,
    pixelRatio,
    pointScale: 1200,
  };
  const state = {
    elapsed: 0,
    wind: 0,
    windHint: 0,
    energy: 0,
    hoveredOrb: null,
  };

  function resize(width, height, nextPixelRatio) {
    metrics.width = width;
    metrics.height = height;
    metrics.pixelRatio = nextPixelRatio;
    sparkleMaterials.forEach((material) => {
      material.uniforms.uPixelRatio.value = nextPixelRatio;
    });
    snow.material.uniforms.uPixelRatio.value = nextPixelRatio;
    fireworks.setViewportMetrics(metrics.pointScale, nextPixelRatio);
  }

  function setHovered(orb) {
    if (state.hoveredOrb === orb) return;
    state.hoveredOrb = orb;
    for (const item of tree.wishOrbs.orbs) {
      item.hoverTarget = item === orb ? 1 : 0;
    }
  }

  function addWish(wish) {
    return tree.wishOrbs.add(wish, { instant: false });
  }

  function burstAt(position, paletteName = 'gold', count = 70, speed = 3.0, options = {}) {
    fireworks.burstAt(position, paletteName, count, speed, options);
  }

  function launchShow({ soft = false, starPosition = [0, STAR_Y, 0] } = {}) {
    fireworks.launchShow(starPosition, { soft });
  }

  function update(time, dt, { energy = 0 } = {}) {
    state.energy = energy;
    const realDt = Math.min(dt, 0.05);
    state.elapsed += realDt * (reducedMotion ? 0.35 : 1);
    const t = state.elapsed;

    const pointScale = metrics.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    metrics.pointScale = pointScale;

    for (const material of sparkleMaterials) {
      material.uniforms.uTime.value = t;
      material.uniforms.uPointScale.value = pointScale;
    }

    sky.material.uniforms.uTime.value = t;
    for (const layer of aurora) {
      layer.material.uniforms.uTime.value = t;
      layer.material.uniforms.uIntensity.value =
        layer.baseIntensity * (0.94 + 0.06 * Math.sin(t * 0.17 + layer.baseIntensity) + 0.2 * energy);
    }
    ice.material.uniforms.uTime.value = t;
    ice.material.uniforms.uPower.value = clamp(energy * 0.8 + 0.24 * Math.sin(t * 0.32), 0, 1.2);

    // Falling snow gets wind from pointer movement and the celebration button.
    state.wind += (state.windHint - state.wind) * (1 - Math.exp(-realDt * 1.3));
    snow.material.uniforms.uTime.value = t;
    snow.material.uniforms.uPointScale.value = pointScale;
    snow.material.uniforms.uWind.value = state.wind + energy * 3.5;

    // Topper animation.
    const pulse = 1 + 0.05 * Math.sin(t * 1.9) + energy * 0.12;
    tree.starMesh.rotation.y = reducedMotion ? 0.18 : t * 0.24;
    tree.starMesh.rotation.z = Math.sin(t * 0.43) * 0.045;
    tree.starMesh.scale.setScalar(0.76 * pulse);
    tree.starMaterial.emissiveIntensity = 1.45 + 0.3 * Math.sin(t * 2.2) + energy * 1.0;
    tree.starHalo.scale.setScalar(3.9 * (1 + 0.075 * Math.sin(t * 1.8) + energy * 0.2));
    tree.starHaloMaterial.opacity = 0.54 + 0.06 * Math.sin(t * 1.9 + 0.8) + energy * 0.13;
    tree.starCore.scale.setScalar(1.45 * (1 + 0.1 * Math.sin(t * 2.3 + 0.4) + energy * 0.15));
    tree.starCoreMaterial.opacity = 0.48 + 0.07 * Math.sin(t * 2.0) + energy * 0.1;
    tree.starLight.intensity = 30 + 6 * Math.sin(t * 1.8) + energy * 85;
    tree.garlandMaterial.uniforms.uOpacity.value = 0.94 + 0.06 * Math.sin(t * 1.2) + energy * 0.06;
    tree.threadMaterial.opacity = 0.12 + 0.035 * Math.sin(t * 0.9) + energy * 0.1;
    tree.ornaments.material.envMapIntensity = 1.35 + energy * 0.3;

    // Light balance breathes with the celebration.
    moonLight.intensity = 1.72 + energy * 0.22;
    warmCore.intensity = 28 + 3.5 * Math.sin(t * 0.72) + energy * 34;
    tealCore.intensity = 15 + 2.5 * Math.sin(t * 0.51 + 1.3) + energy * 15;
    hemisphere.intensity = 0.52 + energy * 0.05;

    tree.wishOrbs.update(realDt, t, reducedMotion);
    updateProps(gifts.gifts, lanterns.lanterns, t, energy, reducedMotion);
    fireworks.update(realDt);
  }

  return {
    scene,
    camera,
    quality,
    tree,
    gifts,
    lanterns,
    forest,
    fireworks,
    terrain,
    snow,
    sky,
    aurora,
    ridges,
    ice,
    lights: { hemisphere, moonLight, rimLight, warmCore, tealCore, starLight: tree.starLight },
    wishOrbs: tree.wishOrbs,
    envTarget,
    state,
    resize,
    update,
    setHovered,
    addWish,
    burstAt,
    launchShow,
  };
}
