import * as THREE from 'three';
import { clamp, lerp, sampleCatmull, terrainHeight } from './utils.js';

/**
 * Five authored camera setups, one per chapter. Targets are deliberately offset
 * left/right so the tree leaves room for the editorial copy on each scene.
 */
export const SHOTS = [
  { pos: [-15.8, 4.0, 22.5], target: [-2.6, 5.3, 0], fov: 36.5 },
  { pos: [-7.8, 3.8, 15.0], target: [1.72, 5.6, 0], fov: 39.5 },
  { pos: [8.8, 3.05, 10.1], target: [-1.05, 6.05, 0], fov: 43.5 },
  { pos: [6.0, 6.25, 7.0], target: [1.35, 6.1, 0], fov: 40 },
  { pos: [1.7, 6.8, 18.5], target: [-2.55, 5.6, 0], fov: 37.0 },
];

const FLOATS = {
  posX: SHOTS.map((s) => s.pos[0]),
  posY: SHOTS.map((s) => s.pos[1]),
  posZ: SHOTS.map((s) => s.pos[2]),
  targetX: SHOTS.map((s) => s.target[0]),
  targetY: SHOTS.map((s) => s.target[1]),
  targetZ: SHOTS.map((s) => s.target[2]),
  fov: SHOTS.map((s) => s.fov),
};

export class CameraRig {
  constructor(camera, { reducedMotion = false } = {}) {
    this.camera = camera;
    this.reducedMotion = reducedMotion;
    this.width = 1440;
    this.height = 900;
    this.aspect = 1.6;

    this.pointerTarget = new THREE.Vector2(0, 0);
    this.pointerSmooth = new THREE.Vector2(0, 0);

    this.orbitYaw = 0;
    this.targetYaw = 0;
    this.orbitPitch = 0;
    this.targetPitch = 0;
    this.lastInteract = -10000;

    this.introStartPos = new THREE.Vector3(-29, 11, 41);
    this.introStartTarget = new THREE.Vector3(-3, 7.0, 0);

    this._basePos = new THREE.Vector3();
    this._baseTarget = new THREE.Vector3();
    this._position = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._relative = new THREE.Vector3();

    this.debug = {
      progress: 0,
      baseDistance: 0,
      position: this._position,
      target: this._target,
    };
  }

  setViewport(width, height) {
    this.width = width;
    this.height = height;
    this.aspect = width / Math.max(1, height);
  }

  setPointer(clientX, clientY, viewportWidth, viewportHeight) {
    this.pointerTarget.set(
      clamp((clientX / viewportWidth) * 2 - 1, -1, 1),
      clamp(-((clientY / viewportHeight) * 2 - 1), -1, 1),
    );
  }

  resetPointer() {
    this.pointerTarget.set(0, 0);
  }

  addDrag(dx, dy) {
    if (this.reducedMotion) return;
    this.targetYaw = clamp(this.targetYaw - dx * 0.0038, -0.9, 0.9);
    this.targetPitch = clamp(this.targetPitch + dy * 0.0028, -0.32, 0.34);
    this.lastInteract = performance.now();
  }

  resetOrbit() {
    this.targetYaw = 0;
    this.targetPitch = 0;
  }

  update(dt, elapsed, progress, intro = 1) {
    const p = clamp(progress, 0, 1);
    this.debug.progress = p;

    const px = sampleCatmull(FLOATS.posX, p);
    const py = sampleCatmull(FLOATS.posY, p);
    const pz = sampleCatmull(FLOATS.posZ, p);
    const tx = sampleCatmull(FLOATS.targetX, p);
    const ty = sampleCatmull(FLOATS.targetY, p);
    const tz = sampleCatmull(FLOATS.targetZ, p);
    let fov = sampleCatmull(FLOATS.fov, p);

    this._basePos.set(px, py, pz);
    this._baseTarget.set(tx, ty, tz);

    // Fit the tree inside tall phone viewports, and look a touch lower so the
    // crown sits above the bottom-anchored copy.
    if (this.aspect < 0.84) {
      const baseDist = this._basePos.distanceTo(this._baseTarget);
      const vFov = THREE.MathUtils.degToRad(fov);
      const widthDistance = 3.85 / (Math.tan(vFov / 2) * this.aspect);
      const fit = Math.max(1.04, widthDistance / Math.max(1, baseDist));
      this._baseTarget.y -= 0.82;
      this._relative.copy(this._basePos).sub(this._baseTarget).multiplyScalar(fit);
      this._basePos.copy(this._baseTarget).add(this._relative);
    } else if (this.aspect < 1.18) {
      this._relative.copy(this._basePos).sub(this._baseTarget).multiplyScalar(1.08);
      this._basePos.copy(this._baseTarget).add(this._relative);
    }

    // Grand push-in when the curtain lifts.
    const introEase = this.reducedMotion ? 1 : intro;
    this._position.lerpVectors(this.introStartPos, this._basePos, introEase);
    this._target.lerpVectors(this.introStartTarget, this._baseTarget, introEase);
    fov = lerp(30.5, fov, introEase);

    // User orbit + subtle parallax + organic drift.
    const response = 1 - Math.exp(-dt * (this.reducedMotion ? 12 : 4.6));
    this.pointerSmooth.lerp(this.pointerTarget, response);

    const now = performance.now();
    if (!this.reducedMotion && now - this.lastInteract > 4200) {
      const relax = Math.exp(-dt * 0.42);
      this.targetYaw *= relax;
      this.targetPitch *= relax;
    }
    const orbitResponse = 1 - Math.exp(-dt * (this.reducedMotion ? 20 : 7.0));
    this.orbitYaw += (this.targetYaw - this.orbitYaw) * orbitResponse;
    this.orbitPitch += (this.targetPitch - this.orbitPitch) * orbitResponse;

    this._relative.copy(this._position).sub(this._target);
    let theta = Math.atan2(this._relative.x, this._relative.z);
    const horizontal = Math.hypot(this._relative.x, this._relative.z);
    let elevation = Math.atan2(this._relative.y, horizontal);
    const radius = this._relative.length();

    if (!this.reducedMotion) {
      const parallaxYaw = this.pointerSmooth.x * 0.022;
      const parallaxPitch = -this.pointerSmooth.y * 0.014;
      const breathYaw = Math.sin(elapsed * 0.17) * 0.012;
      const breathPitch = Math.sin(elapsed * 0.23 + 0.8) * 0.006;
      theta += this.orbitYaw + parallaxYaw + breathYaw;
      elevation += this.orbitPitch + parallaxPitch + breathPitch;
    } else {
      theta += this.orbitYaw;
      elevation += this.orbitPitch;
    }

    elevation = clamp(elevation, -0.6, 0.95);
    const cosE = Math.cos(elevation);
    this._position.set(
      this._target.x + Math.sin(theta) * cosE * radius,
      this._target.y + Math.sin(elevation) * radius,
      this._target.z + Math.cos(theta) * cosE * radius,
    );

    // Never let the director's camera sink below the snow line.
    const floor = terrainHeight(this._position.x, this._position.z) + 0.95;
    if (this._position.y < floor) this._position.y = floor;

    this.camera.position.copy(this._position);
    this.camera.lookAt(this._target);

    if (!this.reducedMotion) fov += Math.sin(elapsed * 0.21 + 1.4) * 0.22;
    if (Math.abs(this.camera.fov - fov) > 0.001) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.debug.baseDistance = radius;
  }
}
