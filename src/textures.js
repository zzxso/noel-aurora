import * as THREE from 'three';

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  draw(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Soft radial falloff used for glowing halos (white, tinted by the material). */
export function createGlowTexture() {
  return canvasTexture(160, 160, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.16, 'rgba(255,255,255,0.9)');
    gradient.addColorStop(0.36, 'rgba(255,255,255,0.38)');
    gradient.addColorStop(0.68, 'rgba(255,255,255,0.09)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
}

/** A glint with long soft rays for the star topper and wish orb highlights. */
export function createStarGlowTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const c = w / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    const halo = ctx.createRadialGradient(c, c, 0, c, c, c);
    halo.addColorStop(0, 'rgba(255,255,255,1)');
    halo.addColorStop(0.06, 'rgba(255,255,255,0.95)');
    halo.addColorStop(0.16, 'rgba(255,255,255,0.42)');
    halo.addColorStop(0.4, 'rgba(255,255,255,0.1)');
    halo.addColorStop(0.75, 'rgba(255,255,255,0.02)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    const ray = (angle, length, halfWidth, strength) => {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(angle);
      const g = ctx.createLinearGradient(0, 0, length, 0);
      g.addColorStop(0, `rgba(255,255,255,${strength})`);
      g.addColorStop(0.3, `rgba(255,255,255,${strength * 0.5})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -halfWidth);
      ctx.quadraticCurveTo(length * 0.35, -halfWidth * 0.2, length, 0);
      ctx.quadraticCurveTo(length * 0.35, halfWidth * 0.2, 0, halfWidth);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    ray(0, 246, 7.5, 0.95);
    ray(Math.PI, 246, 7.5, 0.95);
    ray(Math.PI / 2, 246, 7.5, 0.95);
    ray(-Math.PI / 2, 246, 7.5, 0.95);
    ray(Math.PI / 4, 148, 4.8, 0.55);
    ray((Math.PI * 3) / 4, 148, 4.8, 0.55);
    ray(-Math.PI / 4, 148, 4.8, 0.55);
    ray((-Math.PI * 3) / 4, 148, 4.8, 0.55);

    const core = ctx.createRadialGradient(c, c, 0, c, c, 36);
    core.addColorStop(0, 'rgba(255,255,255,1)');
    core.addColorStop(0.3, 'rgba(255,255,255,0.8)');
    core.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = core;
    ctx.fillRect(c - 36, c - 36, 72, 72);
  });
}

/** Wrapping-paper patterns for the gift boxes under the tree. */
export function createWrappingTexture(kind = 'ruby') {
  const palettes = {
    ruby: { base: '#6e1725', light: '#962438', ink: '#e8c17a' },
    forest: { base: '#092f2a', light: '#0f463e', ink: '#d9b16b' },
    ivory: { base: '#b7a789', light: '#d2c4a7', ink: '#8a6a3c' },
  };
  const palette = palettes[kind] || palettes.ruby;
  const texture = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = palette.base;
    ctx.fillRect(0, 0, w, h);
    const sheen = ctx.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, palette.light);
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.03)');
    sheen.addColorStop(1, palette.base);
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = palette.ink;
    ctx.fillStyle = palette.ink;

    if (kind === 'ruby') {
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 1.2;
      for (let i = -h; i < w + h; i += 24) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + h, h);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.6;
      for (let y = 12; y < h; y += 24) {
        for (let x = 12; x < w; x += 24) {
          ctx.beginPath();
          ctx.arc(x, y, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (kind === 'forest') {
      ctx.globalAlpha = 0.5;
      for (let y = 16; y < h; y += 32) {
        for (let x = 16; x < w; x += 32) {
          const ox = (Math.floor(y / 32) % 2) * 16;
          ctx.beginPath();
          ctx.arc(x + ox, y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 0.26;
      ctx.lineWidth = 1;
      for (let y = 0; y < h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
        ctx.stroke();
      }
    } else {
      ctx.globalAlpha = 0.32;
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.5;
      for (let y = 16; y < h; y += 32) {
        for (let x = 16; x < w; x += 32) {
          ctx.beginPath();
          ctx.arc(x, y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
}
