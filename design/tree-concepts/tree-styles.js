/* 星河篇 · 树体造型提案
 * Standalone Canvas 2D concept art (no production code touched).
 * window.drawVariant('crystal' | 'gold' | 'aurora' | 'lattice')
 */
(() => {
  const W = 1600;
  const H = 1000;
  const CX = 800;
  const TAU = Math.PI * 2;
  const canvas = document.getElementById('art');
  const ctx = canvas.getContext('2d');

  /* --------------------------------- utils --------------------------------- */

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rngRange = (rng, a, b) => a + (b - a) * rng();
  const rngPick = (rng, list) => list[Math.floor(rng() * list.length)];
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hsla = (h, s, l, a = 1) =>
    `hsla(${h.toFixed(1)}, ${clamp(s, 0, 100).toFixed(1)}%, ${clamp(l, 0, 100).toFixed(1)}%, ${clamp(a, 0, 1).toFixed(3)})`;

  function drawGlint(x, y, r, { h = 200, s = 90, l = 84, alpha = 0.9, rot = 0, long = 1, short = 1 } = {}) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.2);
    halo.addColorStop(0, hsla(h, s, l, alpha * 0.42));
    halo.addColorStop(0.3, hsla(h, s, l, alpha * 0.16));
    halo.addColorStop(1, hsla(h, s, l, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.2, 0, TAU);
    ctx.fill();

    ctx.shadowColor = hsla(h, s, l, alpha);
    ctx.shadowBlur = r * 1.15;
    ctx.fillStyle = hsla(h, s, 96, alpha);
    // four-point star
    ctx.beginPath();
    ctx.moveTo(-r * long, 0);
    ctx.quadraticCurveTo(0, -r * 0.07 * short, r * long, 0);
    ctx.quadraticCurveTo(0, r * 0.07 * short, -r * long, 0);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -r * short);
    ctx.quadraticCurveTo(r * 0.075 * long, 0, 0, r * short);
    ctx.quadraticCurveTo(-r * 0.075 * long, 0, 0, -r * short);
    ctx.closePath();
    ctx.fill();
    // small diagonal rays for the larger stars
    if (r > 15) {
      ctx.rotate(Math.PI / 4);
      const rr = r * 0.32;
      ctx.globalAlpha = 0.55;
      for (let k = 0; k < 2; k += 1) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, -rr * 0.9);
        ctx.quadraticCurveTo(r * 0.025, 0, 0, rr * 0.9);
        ctx.quadraticCurveTo(-r * 0.025, 0, 0, -rr * 0.9);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawOrb(x, y, r, { h = 45, s = 90, l = 82, alpha = 0.9 } = {}) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6);
    g.addColorStop(0, hsla(h, s, 96, alpha));
    g.addColorStop(0.24, hsla(h, s, l, alpha * 0.84));
    g.addColorStop(0.52, hsla(h, s, l, alpha * 0.26));
    g.addColorStop(1, hsla(h, s, l, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /* ------------------------------- backdrop -------------------------------- */

  function drawBackdrop(seed, opts = {}) {
    const rng = mulberry32(seed);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#02040b';
    ctx.fillRect(0, 0, W, H);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, opts.bgTop || '#040713');
    sky.addColorStop(0.52, opts.bgMid || '#091427');
    sky.addColorStop(1, '#02030a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    ctx.globalCompositeOperation = 'lighter';
    const hues = opts.hues || [195, 210, 250, 185];
    const nB = opts.nebulae ?? 9;
    for (let i = 0; i < nB; i += 1) {
      const x = rngRange(rng, -180, W + 180);
      const y = rngRange(rng, 30, 640);
      const rx = rngRange(rng, 280, 680);
      const ry = rx * rngRange(rng, 0.38, 0.72);
      const hue = rngPick(rng, hues) + rngRange(rng, -12, 12);
      const a = rngRange(rng, 0.04, 0.105) * (opts.nebula ?? 1);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, hsla(hue, 72, 55, a));
      g.addColorStop(0.46, hsla(hue, 78, 48, a * 0.52));
      g.addColorStop(1, hsla(hue, 80, 42, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // soft horizon bloom
    const hg = ctx.createRadialGradient(CX, 850, 10, CX, 850, 650);
    hg.addColorStop(0, hsla(opts.floorHue ?? 195, 85, 68, 0.085));
    hg.addColorStop(0.55, hsla(opts.floorHue ?? 195, 80, 55, 0.03));
    hg.addColorStop(1, hsla(opts.floorHue ?? 195, 80, 50, 0));
    ctx.fillStyle = hg;
    ctx.save();
    ctx.translate(CX, 850);
    ctx.scale(1, 0.45);
    ctx.translate(-CX, -850);
    ctx.fillRect(0, 350, W, 1000);
    ctx.restore();

    // stars
    for (let i = 0; i < 560; i += 1) {
      const x = rng() * W;
      const y = rng() * H;
      if (y > 835 && rng() < 0.62) continue;
      const b = Math.pow(rng(), 2.2);
      const r = 0.35 + b * 1.45;
      const hue = rngPick(rng, [210, 210, 45, 45, 195, 330]);
      const warm = hue === 45 || hue === 330;
      ctx.fillStyle = hsla(hue, warm ? 55 : 22, 88, 0.18 + b * 0.65);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    for (let i = 0; i < 23; i += 1) {
      const x = rngRange(rng, 40, W - 40);
      const y = rngRange(rng, 40, 825);
      const r = rngRange(rng, 4.5, 13) * (rng() < 0.14 ? 1.6 : 1);
      const warm = rng() < 0.3;
      drawGlint(x, y, r, { h: warm ? 43 : 202, s: 76, l: 86, alpha: rngRange(rng, 0.24, 0.58) });
    }
    ctx.restore();
  }

  function drawFloor(seed, opts = {}) {
    const rng = mulberry32(seed);
    const hues = opts.hues || [195, 215, 248, 45];
    const rings = opts.rings || [155, 225, 305, 392, 492, 596];
    const fY = opts.y ?? 852;
    const squash = opts.squash ?? 0.19;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // glowing basin
    ctx.save();
    ctx.translate(CX, fY);
    ctx.scale(1, squash);
    const pool = ctx.createRadialGradient(0, 0, 4, 0, 0, 590);
    pool.addColorStop(0, hsla(hues[0], 90, 86, 0.3));
    pool.addColorStop(0.2, hsla(hues[0], 90, 70, 0.14));
    pool.addColorStop(0.62, hsla(hues[1 % hues.length], 88, 62, 0.055));
    pool.addColorStop(1, hsla(hues[1 % hues.length], 88, 55, 0));
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(0, 0, 590, 0, TAU);
    ctx.fill();
    ctx.restore();

    rings.forEach((radius, index) => {
      const hue = hues[index % Math.max(1, hues.length - 1)];
      const ry = radius * squash;
      ctx.save();
      ctx.shadowColor = hsla(hue, 90, 68, 0.8);
      ctx.shadowBlur = 13;
      ctx.strokeStyle = hsla(hue, 88, 74, 0.2 + (index % 2) * 0.12);
      ctx.lineWidth = index % 2 ? 1.3 : 1.9;
      ctx.beginPath();
      ctx.ellipse(CX, fY, radius, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = hsla(index % 2 ? 45 : 190, 92, 84, 0.3);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(CX, fY, radius, ry, 0, Math.PI * 0.12, Math.PI * 0.9);
      ctx.stroke();
      ctx.restore();

      const n = Math.round(radius * 0.48);
      for (let k = 0; k < n; k += 1) {
        const ang = rng() * TAU;
        const rr = radius + rngRange(rng, -7, 7);
        const x = CX + Math.cos(ang) * rr;
        const y = fY + Math.sin(ang) * rr * squash + rngRange(rng, -2.2, 2.2);
        const dotHue = rngPick(rng, hues);
        const a = rngRange(rng, 0.26, 0.9);
        ctx.fillStyle = hsla(dotHue, 84, 82, a);
        ctx.beginPath();
        ctx.arc(x, y, rngRange(rng, 0.5, 1.75) * (rng() < 0.07 ? 1.8 : 1), 0, TAU);
        ctx.fill();
      }
    });

    // fine central dust + a few glints on front arc
    for (let i = 0; i < 360; i += 1) {
      const ang = rng() * TAU;
      const r = Math.pow(rng(), 0.55) * 560;
      const x = CX + Math.cos(ang) * r;
      const y = fY + Math.sin(ang) * r * squash + rngRange(rng, -6, 6);
      if (y < fY - 28 || y > fY + 128) continue;
      ctx.fillStyle = hsla(rngPick(rng, hues), 82, 82, rngRange(rng, 0.14, 0.5));
      ctx.beginPath();
      ctx.arc(x, y, rngRange(rng, 0.45, 1.45), 0, TAU);
      ctx.fill();
    }
    for (let i = 0; i < 11; i += 1) {
      const ang = rngRange(rng, 0.12 * Math.PI, 0.88 * Math.PI);
      const r = rngPick(rng, rings) + rngRange(rng, -10, 10);
      drawGlint(CX + Math.cos(ang) * r, fY + Math.sin(ang) * r * squash, rngRange(rng, 5, 12), {
        h: rng() < 0.5 ? 45 : hues[0],
        s: 86,
        l: 86,
        alpha: 0.58,
      });
    }
    ctx.restore();
  }

  function drawVignette(strength = 1) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const v = ctx.createRadialGradient(CX, 470, 250, CX, 500, 950);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(0.6, `rgba(0,0,0,${0.09 * strength})`);
    v.addColorStop(1, `rgba(0,0,0,${0.72 * strength})`);
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
    const bottom = ctx.createLinearGradient(0, 790, 0, H);
    bottom.addColorStop(0, 'rgba(0,0,0,0)');
    bottom.addColorStop(1, `rgba(0,0,0,${0.48 * strength})`);
    ctx.fillStyle = bottom;
    ctx.fillRect(0, 790, W, 210);
    ctx.restore();
  }

  /* ========================================================================= */
  /*  A · 冰晶琉璃 / CRYSTAL AURORA                                             */
  /* ========================================================================= */

  function drawCrystal() {
    drawBackdrop(1101, { bgTop: '#030614', bgMid: '#07172e', hues: [192, 208, 232, 258, 188], floorHue: 195 });
    drawFloor(1102, { hues: [190, 208, 232, 45, 256], rings: [155, 225, 305, 392, 492, 596] });
    const rng = mulberry32(1103);
    const top = 156;
    const base = 834;
    const layers = 11;

    // behind-tree crystal aura
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cone = ctx.createLinearGradient(0, top, 0, base);
    cone.addColorStop(0, hsla(195, 90, 82, 0.07));
    cone.addColorStop(0.55, hsla(208, 90, 62, 0.055));
    cone.addColorStop(1, hsla(215, 90, 62, 0.1));
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(CX, top - 18);
    ctx.quadraticCurveTo(CX + 105, 340, CX + 385, base);
    ctx.lineTo(CX - 385, base);
    ctx.quadraticCurveTo(CX - 105, 340, CX, top - 18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // central warm-ice spine
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const spine = ctx.createLinearGradient(0, top, 0, base);
    spine.addColorStop(0, hsla(195, 90, 88, 0.5));
    spine.addColorStop(0.45, hsla(205, 90, 80, 0.2));
    spine.addColorStop(1, hsla(225, 90, 75, 0.12));
    ctx.strokeStyle = spine;
    ctx.lineWidth = 2;
    ctx.shadowColor = hsla(195, 95, 76, 0.8);
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.moveTo(CX, top);
    ctx.lineTo(CX, base - 12);
    ctx.stroke();
    ctx.restore();

    const diamond = (x, y, s, hue, alpha = 0.8) => {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(x, y);
      const g = ctx.createLinearGradient(-s, -s, s, s);
      g.addColorStop(0, hsla(hue, 90, 90, alpha));
      g.addColorStop(0.5, hsla(hue + 10, 92, 70, alpha * 0.82));
      g.addColorStop(1, hsla(hue + 28, 88, 52, alpha * 0.32));
      ctx.fillStyle = g;
      ctx.shadowColor = hsla(hue, 92, 74, 0.9);
      ctx.shadowBlur = s * 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.45);
      ctx.lineTo(s * 0.66, 0);
      ctx.lineTo(0, s * 1.45);
      ctx.lineTo(-s * 0.66, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = hsla(190, 90, 92, alpha * 0.72);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    };

    // stacked cut-glass boughs (bottom first so the top tiers overlap them)
    for (let k = layers - 1; k >= 0; k -= 1) {
      const t = k / (layers - 1);
      const yTop = top + Math.pow(t, 1.03) * 574;
      const h = 86 + t * 20;
      const R = 22 + 334 * Math.pow(t, 1.08);

      // boundary of the right wing, already cut into downward crystal teeth
      const wing = [
        [R * 0.22, h * 0.17],
        [R * 0.48, h * 0.34],
        [R * 0.74, h * 0.46],
        [R * 0.975, h * 0.6],
      ];
      for (let j = 0; j < 8; j += 1) {
        wing.push([R * (0.9 - j * 0.118), h * (j % 2 === 0 ? 0.985 : 0.69)]);
      }
      wing.push([R * 0.012, h * 0.62]);

      // glass facets, both wings, rendered in screen mode for translucent depth
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const side of [1, -1]) {
        for (let j = 0; j < wing.length - 1; j += 1) {
          const a = wing[j];
          const b = wing[j + 1];
          let hue = 196 + Math.sin(k * 1.7 + j * 0.9) * 16;
          const roll = rng();
          if (roll < 0.1) hue = 320 + rngRange(rng, -8, 10);
          else if (roll < 0.22) hue = 228 + rngRange(rng, -8, 10);
          const outer = j >= 3;
          const bright = (j + k) % 3 === 0 ? 1.12 : 0.94;
          const mx = (a[0] + b[0]) * 0.5 * side;
          const my = (a[1] + b[1]) * 0.5;
          const grad = ctx.createLinearGradient(CX, yTop, CX + mx, yTop + my);
          grad.addColorStop(0, hsla(hue, 80, 45, 0.15));
          grad.addColorStop(0.55, hsla(hue, 88, 61 * bright, 0.28));
          grad.addColorStop(1, hsla(hue, 94, Math.min(93, 81 * bright), outer ? 0.62 : 0.46));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(CX, yTop);
          ctx.lineTo(CX + a[0] * side, yTop + a[1]);
          ctx.lineTo(CX + b[0] * side, yTop + b[1]);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();

      // internal crystal edges + bright leading rims
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const side of [1, -1]) {
        for (let j = 0; j < wing.length - 1; j += 1) {
          const a = wing[j];
          const b = wing[j + 1];
          ctx.strokeStyle = hsla(195, 80, 88, j < 3 ? 0.3 : 0.13);
          ctx.lineWidth = j < 3 ? 1.05 : 0.72;
          ctx.beginPath();
          ctx.moveTo(CX + a[0] * side, yTop + a[1]);
          ctx.lineTo(CX + b[0] * side, yTop + b[1]);
          ctx.stroke();
        }
        // outer silhouette of the wing
        ctx.strokeStyle = hsla(193, 92, 87, 0.68);
        ctx.lineWidth = 1.55;
        ctx.shadowColor = hsla(192, 100, 76, 0.88);
        ctx.shadowBlur = 15;
        ctx.beginPath();
        wing.forEach(([x, y], index) => {
          if (index === 0) ctx.moveTo(CX + x * side, yTop + y);
          else ctx.lineTo(CX + x * side, yTop + y);
        });
        ctx.stroke();
        ctx.shadowBlur = 0;
        // faint rim highlight along the leading edge
        ctx.strokeStyle = hsla(190, 95, 95, 0.48);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(CX + wing[0][0] * side, yTop + wing[0][1]);
        for (let j = 1; j < 4; j += 1) ctx.lineTo(CX + wing[j][0] * side, yTop + wing[j][1]);
        ctx.stroke();
      }
      ctx.restore();

      // a tiny star on the outer tip of each tier
      const tipX = R * 0.975;
      const tipY = yTop + h * 0.6;
      if (k % 2 === 0 || k === layers - 1) {
        drawGlint(CX + tipX, tipY, 5.2 + t * 4.5, { h: 192, s: 94, l: 90, alpha: 0.8, long: 1.08 });
        drawGlint(CX - tipX, tipY, 5.2 + t * 4.5, { h: 192, s: 94, l: 90, alpha: 0.8, long: 1.08 });
      } else {
        drawOrb(CX + tipX, tipY, 2.4 + t * 1.5, { h: 45, s: 92, l: 84, alpha: 0.78 });
        drawOrb(CX - tipX, tipY, 2.4 + t * 1.5, { h: 45, s: 92, l: 84, alpha: 0.78 });
      }
      // crystal drops hanging under the flanks of lower tiers
      if (k >= 3) {
        for (const side of [1, -1]) {
          const pick = wing[6 + (k % 2) * 2] || wing[6];
          const px = CX + side * pick[0] * 0.82;
          const py = yTop + pick[1] * 0.7;
          const drop = 10 + (k % 4) * 4;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = hsla(195, 85, 86, 0.3);
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px, py + drop);
          ctx.stroke();
          ctx.restore();
          diamond(px, py + drop + 4, 4 + (k % 3) * 0.8, 198 + (k % 2) * 22, 0.86);
        }
      }
    }

    // drifting ice flakes + concentrated frost inside the silhouette
    for (let i = 0; i < 95; i += 1) {
      const y = rngRange(rng, 220, 830);
      const u = clamp((y - top) / (base - top), 0, 1);
      const R = 22 + 334 * Math.pow(u, 1.08) + 4;
      const x = CX + rngRange(rng, -1, 1) * R * 0.93;
      const r = rngRange(rng, 1.0, 2.9) * (rng() < 0.06 ? 2.4 : 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = hsla(rng() < 0.22 ? 45 : 195, 86, 87, rngRange(rng, 0.34, 0.9));
      ctx.shadowColor = hsla(195, 92, 80, 0.75);
      ctx.shadowBlur = r * 1.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < 14; i += 1) {
      const y = rngRange(rng, 250, 790);
      const u = clamp((y - top) / (base - top), 0, 1);
      const R = 22 + 334 * Math.pow(u, 1.08);
      const x = CX + rngRange(rng, -0.92, 0.92) * R;
      drawGlint(x, y, rngRange(rng, 3.2, 7.8), { h: rng() < 0.25 ? 45 : 192, s: 90, l: 88, alpha: rngRange(rng, 0.45, 0.8) });
    }

    // a handful of free-floating crystal shards in the breathing room
    for (let i = 0; i < 11; i += 1) {
      const side = i % 2 ? 1 : -1;
      const x = CX + side * rngRange(rng, 440, 665);
      const y = rngRange(rng, 220, 745);
      const s = rngRange(rng, 8, 23);
      const rot = rngRange(rng, -1.2, 1.2);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalCompositeOperation = 'screen';
      const g = ctx.createLinearGradient(-s, -s, s, s);
      g.addColorStop(0, hsla(194, 90, 82, 0.4));
      g.addColorStop(1, hsla(246, 88, 66, 0.12));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.35);
      ctx.lineTo(s * 0.62, -s * 0.1);
      ctx.lineTo(s * 0.15, s * 1.3);
      ctx.lineTo(-s * 0.58, s * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = hsla(194, 92, 88, 0.42);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }

    // orbital crystal star
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [rx, ry, rot, hue] of [
      [128, 33, -0.32, 197],
      [106, 25, 0.56, 45],
    ]) {
      ctx.save();
      ctx.translate(CX, top - 4);
      ctx.rotate(rot);
      ctx.strokeStyle = hsla(hue, 92, 82, 0.56);
      ctx.lineWidth = 1.6;
      ctx.shadowColor = hsla(hue, 95, 78, 0.86);
      ctx.shadowBlur = 15;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = hsla(hue, 95, 94, 0.92);
      ctx.beginPath();
      ctx.arc(rx * 0.84, ry * 0.55, 2.6, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    drawGlint(CX, top - 6, 91, { h: 194, s: 94, l: 90, alpha: 0.95, long: 1.05 });
    drawGlint(CX, top - 6, 40, { h: 45, s: 95, l: 90, alpha: 0.5, long: 1.25 });

    drawVignette(0.96);
  }

  /* ========================================================================= */
  /*  B · 鎏金丝瀑 / LIQUID GOLD                                                */
  /* ========================================================================= */

  function drawLiquidGold() {
    drawBackdrop(2202, {
      bgTop: '#080712',
      bgMid: '#16101d',
      hues: [24, 38, 346, 18, 48],
      floorHue: 36,
      nebula: 1.08,
    });
    drawFloor(2203, { hues: [40, 32, 346, 50, 24], rings: [160, 235, 315, 405, 505, 602] });
    const rng = mulberry32(2204);
    const top = 122;
    const base = 842;
    const R = 345;

    // warm cone aura behind the threads
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cone = ctx.createLinearGradient(0, top, 0, base);
    cone.addColorStop(0, hsla(45, 95, 82, 0.07));
    cone.addColorStop(0.5, hsla(38, 92, 62, 0.075));
    cone.addColorStop(1, hsla(27, 92, 56, 0.12));
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(CX, top);
    ctx.quadraticCurveTo(CX + 110, 365, CX + R + 16, base);
    ctx.lineTo(CX - R - 16, base);
    ctx.quadraticCurveTo(CX - 110, 365, CX, top);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    /* ---------- hundreds of silk filaments cascading from the crown ---------- */
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const strands = 680;
    for (let i = 0; i < strands; i += 1) {
      const side = rng() < 0.5 ? -1 : 1;
      const rFrac = Math.pow(rng(), 0.62);
      const endU = rngRange(rng, 0.42, 1.0);
      const cycles = rngRange(rng, 1.0, 2.3);
      const phase = rngRange(rng, 0, TAU);
      const swing = R * rngRange(rng, 0.04, 0.125);
      const rose = rng() < 0.14;
      const hue = rose ? rngRange(rng, 334, 351) : rngRange(rng, 34, 49);
      const hero = rng() < 0.058;
      const light = hero ? rngRange(rng, 76, 93) : rngRange(rng, 61, 87);
      const alpha = hero ? rngRange(rng, 0.2, 0.34) : rngRange(rng, 0.055, 0.19);
      const grad = ctx.createLinearGradient(0, top, 0, base);
      grad.addColorStop(0, hsla(hue, 90, 80, alpha * 0.12));
      grad.addColorStop(0.15, hsla(hue, hero ? 96 : 88, light, alpha * 0.48));
      grad.addColorStop(0.36, hsla(hue, hero ? 96 : 88, light, alpha));
      grad.addColorStop(1, hsla(hue, hero ? 96 : 88, light, alpha));
      ctx.strokeStyle = grad;
      ctx.lineWidth = hero ? rngRange(rng, 1.6, 2.5) : rngRange(rng, 0.5, 1.15);
      ctx.shadowBlur = hero ? rngRange(rng, 6, 11) : 0;
      ctx.shadowColor = hsla(hue, 96, 76, 0.74);
      ctx.beginPath();
      const steps = 34;
      for (let j = 0; j <= steps; j += 1) {
        const u = (endU * j) / steps;
        const x =
          CX +
          side * R * rFrac * Math.pow(u, 1.05) +
          side * swing * Math.pow(u, 1.16) * Math.sin(phase + u * TAU * cycles);
        const y =
          top +
          (base - top) * u +
          Math.sin(phase * 0.7 + u * TAU * cycles * 0.5) * 4.2 * u;
        if (j === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();

    /* -------------------------- draped gold silk swags ----------------------- */
    const tiers = 8;
    for (let i = tiers - 1; i >= 0; i -= 1) {
      const yy = 244 + i * 69.5;
      const sw = 86 + i * 34.2;
      const sag = 27 + i * 2.1;
      const pathSwag = () => {
        ctx.beginPath();
        for (let j = 0; j <= 90; j += 1) {
          const t = -1 + (j / 90) * 2;
          const x = CX + t * sw;
          const y = yy + sag * Math.pow(Math.max(0, 1 - t * t), 0.72) + 1.3 * Math.sin(t * 8 + i * 1.3);
          if (j === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      };
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      // wide bloom
      ctx.strokeStyle = hsla(40, 100, 68, 0.065);
      ctx.lineWidth = 13;
      ctx.shadowColor = hsla(40, 100, 72, 0.9);
      ctx.shadowBlur = 26;
      pathSwag();
      ctx.stroke();
      // satin ribbon body
      const g = ctx.createLinearGradient(CX - sw, 0, CX + sw, 0);
      g.addColorStop(0, hsla(32, 95, 60, 0.64));
      g.addColorStop(0.25, hsla(40, 98, 76, 0.78));
      g.addColorStop(0.5, hsla(48, 100, 92, 0.9));
      g.addColorStop(0.75, hsla(40, 98, 76, 0.78));
      g.addColorStop(1, hsla(32, 95, 60, 0.64));
      ctx.strokeStyle = g;
      ctx.lineWidth = 3.2;
      ctx.shadowBlur = 8;
      ctx.shadowColor = hsla(42, 100, 78, 0.95);
      pathSwag();
      ctx.stroke();
      // hot ivory edge
      ctx.strokeStyle = hsla(48, 100, 96, 0.72);
      ctx.lineWidth = 0.9;
      ctx.shadowBlur = 3;
      pathSwag();
      ctx.stroke();
      ctx.restore();

      // small beads and droplets along the garland
      for (let b = 0; b < 7; b += 1) {
        const t = -0.86 + b * 0.287;
        const x = CX + t * sw;
        const y = yy + sag * Math.pow(Math.max(0, 1 - t * t), 0.72) + 1.3 * Math.sin(t * 8 + i * 1.3);
        const drop = rngRange(rng, 7, 24);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hsla(42, 92, 82, 0.32);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y + 2);
        ctx.lineTo(x, y + drop + 3);
        ctx.stroke();
        ctx.restore();
        const rose = (b + i) % 6 === 3;
        drawOrb(x, y + drop + 5, 2.2 + rngRange(rng, 0.4, 2.2), {
          h: rose ? 342 : rng() < 0.25 ? 48 : 40,
          s: 95,
          l: rose ? 78 : 84,
          alpha: 0.9,
        });
      }
      // tiny sparkle where the swag meets each flank
      drawGlint(CX - sw, yy + 2, 6 + i * 0.5, { h: 42, s: 95, l: 84, alpha: 0.58 });
      drawGlint(CX + sw, yy + 2, 6 + i * 0.5, { h: 42, s: 95, l: 84, alpha: 0.58 });
    }

    /* -------------------------- floating golden dust ------------------------- */
    for (let i = 0; i < 100; i += 1) {
      const t = Math.pow(rng(), 0.9);
      const y = rngRange(rng, 180, 835);
      const u = clamp((y - top) / (base - top), 0, 1);
      const localR = R * Math.pow(u, 1.05) + 30;
      const x = CX + rngRange(rng, -1, 1) * localR;
      const r = rngRange(rng, 1.2, 3.2) * (rng() < 0.08 ? 2.2 : 1);
      const rose = rng() < 0.2;
      drawOrb(x, y, r, { h: rose ? 342 : rng() < 0.25 ? 50 : 39, s: 94, l: 83, alpha: rngRange(rng, 0.3, 0.72) });
    }
    for (let i = 0; i < 22; i += 1) {
      const y = rngRange(rng, 220, 805);
      const u = clamp((y - top) / (base - top), 0, 1);
      const localR = R * Math.pow(u, 1.05);
      const x = CX + rngRange(rng, -1, 0.96) * localR;
      drawGlint(x, y, rngRange(rng, 3.4, 8.5) * (rng() < 0.12 ? 1.5 : 1), {
        h: rng() < 0.18 ? 346 : 44,
        s: 96,
        l: 86,
        alpha: rngRange(rng, 0.45, 0.85),
        long: rngRange(rng, 0.8, 1.25),
      });
    }
    // a few bokeh halos for warmth (kept far from the silhouette)
    for (let i = 0; i < 19; i += 1) {
      const side = i % 2 ? 1 : -1;
      drawOrb(CX + side * rngRange(rng, 420, 710), rngRange(rng, 160, 795), rngRange(rng, 3, 11), {
        h: rng() < 0.35 ? 346 : 36,
        s: 85,
        l: 76,
        alpha: rngRange(rng, 0.12, 0.32),
      });
    }

    /* ------------------------------- crown star ------------------------------ */
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.save();
    ctx.translate(CX, top - 3);
    ctx.rotate(-0.16);
    ctx.strokeStyle = hsla(43, 95, 82, 0.52);
    ctx.lineWidth = 1.6;
    ctx.shadowColor = hsla(43, 100, 76, 0.9);
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.ellipse(0, 0, 126, 31, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
    ctx.restore();
    drawGlint(CX, top - 6, 100, { h: 43, s: 100, l: 88, alpha: 0.9, long: 1.06 });
    drawGlint(CX, top - 6, 67, { h: 47, s: 100, l: 93, alpha: 0.7, long: 0.42, short: 1.42 });
    drawOrb(CX, top - 6, 9, { h: 45, s: 100, l: 92, alpha: 0.84 });

    drawVignette(0.94);
  }

  /* ========================================================================= */
  /*  C · 极光羽衣 / AURORA PLUMES                                               */
  /* ========================================================================= */

  function cubicPoint(p0, p1, p2, p3, u) {
    const v = 1 - u;
    return [
      v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
      v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
    ];
  }

  function cubicTangent(p0, p1, p2, p3, u) {
    const v = 1 - u;
    return [
      3 * v * v * (p1[0] - p0[0]) + 6 * v * u * (p2[0] - p1[0]) + 3 * u * u * (p3[0] - p2[0]),
      3 * v * v * (p1[1] - p0[1]) + 6 * v * u * (p2[1] - p1[1]) + 3 * u * u * (p3[1] - p2[1]),
    ];
  }

  function drawPlumeFeather({ p0, p1, p2, p3, wMax, f, tipHue, shift, alpha }) {
    const N = 30;
    const pts = [];
    for (let i = 0; i <= N; i += 1) {
      const u = i / N;
      const p = cubicPoint(p0, p1, p2, p3, u);
      const d = cubicTangent(p0, p1, p2, p3, u);
      const len = Math.hypot(d[0], d[1]) || 1;
      const nx = -d[1] / len;
      const ny = d[0] / len;
      const env = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.9) * (1 - 0.28 * u);
      pts.push({ u, x: p[0], y: p[1], nx, ny, tx: d[0] / len, ty: d[1] / len, w: wMax * env });
    }
    const ribbonPath = () => {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const x = p.x + p.nx * p.w;
        const y = p.y + p.ny * p.w;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      for (let i = pts.length - 1; i >= 0; i -= 1) {
        const p = pts[i];
        ctx.lineTo(p.x - p.nx * p.w, p.y - p.ny * p.w);
      }
      ctx.closePath();
    };
    const grad = ctx.createLinearGradient(p0[0], p0[1], p3[0], p3[1]);
    grad.addColorStop(0, hsla(157 + shift, 84, 49, alpha * 0.28));
    grad.addColorStop(0.28, hsla(176 + shift, 88, 60, alpha * 0.68));
    grad.addColorStop(0.58, hsla(202 + shift, 90, 67, alpha * 0.82));
    grad.addColorStop(0.82, hsla(lerp(224, 268, f) + shift, 88, 71, alpha * 0.84));
    grad.addColorStop(1, hsla(tipHue, 90, 75, alpha * 0.9));

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = grad;
    ribbonPath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // glassy rim
    ctx.strokeStyle = hsla(193 + shift, 90, 81, alpha * 0.23);
    ctx.lineWidth = 0.9;
    ribbonPath();
    ctx.stroke();

    // central luminous rachis
    const sg = ctx.createLinearGradient(p0[0], p0[1], p3[0], p3[1]);
    sg.addColorStop(0, hsla(170 + shift, 90, 84, alpha * 0.22));
    sg.addColorStop(0.45, hsla(190 + shift, 92, 86, alpha * 0.74));
    sg.addColorStop(0.82, hsla(275 + shift, 90, 84, alpha * 0.68));
    sg.addColorStop(1, hsla(tipHue, 95, 86, alpha * 0.8));
    ctx.strokeStyle = sg;
    ctx.lineWidth = 1.35;
    ctx.shadowColor = hsla(200 + shift, 95, 76, alpha * 0.8);
    ctx.shadowBlur = 6;
    ctx.beginPath();
    for (let i = 2; i <= N - 1; i += 1) {
      const p = pts[i];
      if (i === 2) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // fine luminous barbs
    for (let i = 3; i < N - 2; i += 2) {
      const p = pts[i];
      const barb = p.w * 1.22 + 2.2;
      const strength = alpha * 0.3 * (0.55 + 0.45 * (1 - p.u));
      for (const sign of [-1, 1]) {
        ctx.strokeStyle = hsla(lerp(186, tipHue, p.u) + shift, 86, 76, strength);
        ctx.lineWidth = 0.62;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(
          p.x + p.nx * barb * sign + p.tx * barb * 0.28,
          p.y + p.ny * barb * sign + p.ty * barb * 0.28,
        );
        ctx.stroke();
      }
    }
    ctx.restore();
    return pts[N];
  }

  function drawAuroraCrown(x, y, r) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
    halo.addColorStop(0, hsla(182, 92, 84, 0.5));
    halo.addColorStop(0.3, hsla(268, 86, 76, 0.19));
    halo.addColorStop(1, hsla(320, 90, 74, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.2, 0, TAU);
    ctx.fill();

    // long aurora petals
    const petals = 8;
    for (let i = 0; i < petals; i += 1) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((i / petals) * TAU + 0.16);
      const pg = ctx.createLinearGradient(0, 0, 0, -r * 1.1);
      pg.addColorStop(0, hsla(166, 88, 78, 0.7));
      pg.addColorStop(0.42, hsla(202, 92, 76, 0.55));
      pg.addColorStop(0.78, hsla(280, 88, 77, 0.4));
      pg.addColorStop(1, hsla(326, 92, 82, 0.04));
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(r * 0.24, -r * 0.22, r * 0.27, -r * 0.78, 0, -r * 1.08);
      ctx.bezierCurveTo(-r * 0.27, -r * 0.78, -r * 0.24, -r * 0.22, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = hsla(188, 95, 88, 0.65);
    ctx.lineWidth = 1.5;
    ctx.shadowColor = hsla(195, 95, 80, 0.85);
    ctx.shadowBlur = 14;
    for (const [rx, ry, rot, hue] of [
      [r * 1.48, r * 0.37, -0.2, 188],
      [r * 1.22, r * 0.3, 0.56, 46],
    ]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = hsla(hue, 92, 84, 0.56);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    drawGlint(x, y, r * 0.62, { h: 182, s: 95, l: 91, alpha: 0.96, long: 1.08 });
    drawGlint(x, y, r * 0.34, { h: 278, s: 90, l: 88, alpha: 0.64, long: 0.8 });
    drawOrb(x, y, 5.5, { h: 50, s: 100, l: 92, alpha: 0.8 });
  }

  function drawAuroraPlumes() {
    drawBackdrop(3303, {
      bgTop: '#030614',
      bgMid: '#081425',
      hues: [168, 186, 272, 315, 205],
      floorHue: 175,
      nebula: 1.06,
    });
    const rng = mulberry32(3304);

    // soft aurora curtains in the distance
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.filter = 'blur(32px)';
    const curtains = [
      { p: [[80, 115], [470, 255], [850, 135], [1270, 40]], h: 164, a: 0.13, w: 95 },
      { p: [[270, 355], [610, 240], [1010, 290], [1500, 125]], h: 268, a: 0.105, w: 105 },
      { p: [[1090, 740], [1200, 470], [1380, 250], [1550, 140]], h: 318, a: 0.09, w: 85 },
      { p: [[35, 690], [160, 420], [310, 270], [480, 115]], h: 184, a: 0.075, w: 85 },
    ];
    for (const c of curtains) {
      ctx.strokeStyle = hsla(c.h, 88, 61, c.a);
      ctx.lineWidth = c.w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(c.p[0][0], c.p[0][1]);
      ctx.bezierCurveTo(c.p[1][0], c.p[1][1], c.p[2][0], c.p[2][1], c.p[3][0], c.p[3][1]);
      ctx.stroke();
    }
    ctx.filter = 'none';
    ctx.restore();

    drawFloor(3305, { hues: [168, 190, 272, 322, 48, 210], rings: [155, 227, 308, 398, 500, 600] });

    const top = 180;
    const gap = 81.5;
    const tiers = 8;

    // faint turquoise / violet aura underpinning the plumes
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const aura = ctx.createRadialGradient(CX, 500, 20, CX, 500, 430);
    aura.addColorStop(0, hsla(255, 80, 65, 0.08));
    aura.addColorStop(0.45, hsla(186, 88, 58, 0.07));
    aura.addColorStop(1, hsla(170, 80, 55, 0));
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(CX, 500, 430, 0, TAU);
    ctx.fill();
    ctx.restore();

    // trunk: barely-there warm spine, mostly hidden by the plumes
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const spine = ctx.createLinearGradient(0, top, 0, 832);
    spine.addColorStop(0, hsla(46, 92, 86, 0.44));
    spine.addColorStop(0.6, hsla(170, 85, 76, 0.16));
    spine.addColorStop(1, hsla(45, 95, 80, 0.28));
    ctx.strokeStyle = spine;
    ctx.lineWidth = 2.2;
    ctx.shadowColor = hsla(190, 90, 75, 0.55);
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(CX, top - 2);
    ctx.lineTo(CX, 832);
    ctx.stroke();
    ctx.restore();

    // layered feather fans — from the ground up, each tier's plumes splay outward and down
    for (let i = tiers - 1; i >= 0; i -= 1) {
      const rootY = top + i * gap;
      const R = 28 + 43 * i;
      const perSide = i < 2 ? 5 : i < 5 ? 6 : 7;
      for (let k = perSide - 1; k >= 0; k -= 1) {
        const f = perSide > 1 ? k / (perSide - 1) : 1;
        for (const side of [1, -1]) {
          const angle = lerp(1.34, 0.17, Math.pow(f, 0.86)) + rngRange(rng, -0.035, 0.035);
          const L = (13 + R * (0.2 + 0.82 * Math.pow(f, 0.82))) * rngRange(rng, 0.94, 1.06);
          const cs = Math.cos(angle) * side;
          const sn = Math.sin(angle);
          const p0 = [CX + side * 2, rootY];
          const p1 = [CX + cs * L * 0.24, rootY + sn * L * 0.2 - L * 0.012];
          const p2 = [CX + cs * L * 0.68, rootY + sn * L * 0.56 + L * 0.025];
          const p3 = [CX + cs * L, rootY + sn * L * 0.93 + L * 0.065];
          const tipHue = lerp(236, 326, f) + rngRange(rng, -9, 9);
          const tip = drawPlumeFeather({
            p0,
            p1,
            p2,
            p3,
            wMax: 11 + L * 0.036,
            f,
            tipHue,
            shift: rngRange(rng, -7, 7),
            alpha: rngRange(rng, 0.52, 0.72),
          });
          // glowing dew bead at the tip of longer feathers
          if (f > 0.45) {
            drawOrb(tip.x, tip.y, 1.8 + f * 2.1, {
              h: tipHue,
              s: 92,
              l: 84,
              alpha: 0.78,
            });
            if (k === perSide - 1 || k === perSide - 3) {
              drawGlint(tip.x, tip.y, 4.5 + f * 3.5 + i * 0.35, {
                h: tipHue,
                s: 92,
                l: 88,
                alpha: 0.72,
                long: 1.05,
              });
            }
          }
        }
      }
      // tiny glowing knot where the tier leaves the trunk
      drawOrb(CX, rootY + 5, 4.2 + i * 0.4, { h: (168 + i * 10) % 360, s: 85, l: 80, alpha: 0.42 });
    }

    // loose plume sparks drifting through the canopy
    for (let i = 0; i < 76; i += 1) {
      const y = rngRange(rng, 180, 835);
      const u = clamp((y - top) / (830 - top), 0, 1);
      const localR = 22 + 340 * Math.pow(u, 1.05);
      const x = CX + rngRange(rng, -1.02, 1.02) * localR;
      const hue = rngPick(rng, [168, 190, 220, 274, 318, 46]);
      const r = rngRange(rng, 1.1, 3.1) * (rng() < 0.09 ? 2 : 1);
      drawOrb(x, y, r, { h: hue, s: 92, l: 82, alpha: rngRange(rng, 0.28, 0.68) });
    }
    for (let i = 0; i < 18; i += 1) {
      const y = rngRange(rng, 220, 800);
      const u = clamp((y - top) / (830 - top), 0, 1);
      const localR = 22 + 340 * Math.pow(u, 1.05);
      const x = CX + rngRange(rng, -1, 1) * localR;
      const hue = rngPick(rng, [178, 218, 282, 320, 46]);
      drawGlint(x, y, rngRange(rng, 3.2, 8), { h: hue, s: 92, l: 87, alpha: rngRange(rng, 0.45, 0.78) });
    }
    // small wind-borne feathers outside the silhouette
    for (let i = 0; i < 9; i += 1) {
      const side = i % 2 ? 1 : -1;
      const x = CX + side * rngRange(rng, 425, 665);
      const y = rngRange(rng, 180, 775);
      const size = rngRange(rng, 15, 37);
      const rot = rngRange(rng, -0.95, 0.95) + (side < 0 ? Math.PI : 0);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalCompositeOperation = 'screen';
      const g = ctx.createLinearGradient(-size, 0, size, 0);
      g.addColorStop(0, hsla(172, 88, 65, 0.04));
      g.addColorStop(0.5, hsla(206, 90, 72, 0.38));
      g.addColorStop(1, hsla(rngPick(rng, [276, 322, 48]), 90, 78, 0.72));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-size, 0);
      ctx.bezierCurveTo(-size * 0.4, -size * 0.34, size * 0.55, -size * 0.22, size, 0);
      ctx.bezierCurveTo(size * 0.5, size * 0.25, -size * 0.35, size * 0.24, -size, 0);
      ctx.fill();
      ctx.strokeStyle = hsla(192, 92, 86, 0.4);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-size * 0.9, 0);
      ctx.quadraticCurveTo(0, -size * 0.05, size * 0.96, 0);
      ctx.stroke();
      ctx.restore();
    }

    drawAuroraCrown(CX, top - 31, 88);
    drawVignette(0.95);
  }

  /* ========================================================================= */
  /*  D · 星轨钻石 / CELESTIAL LATTICE                                          */
  /* ========================================================================= */

  function drawCelestialLattice() {
    drawBackdrop(4404, {
      bgTop: '#020512',
      bgMid: '#090d24',
      hues: [222, 248, 196, 276, 204],
      floorHue: 220,
      nebula: 1.08,
    });

    // a few quiet constellations in the outer sky
    const rng = mulberry32(4406);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const constellations = [
      [[165, 235], [236, 300], [318, 265], [372, 345], [300, 388]],
      [[1250, 268], [1320, 198], [1415, 252], [1460, 185], [1490, 320]],
      [[170, 690], [250, 640], [335, 690], [290, 748]],
      [[1245, 705], [1310, 640], [1380, 690]],
    ];
    for (const c of constellations) {
      ctx.strokeStyle = hsla(212, 80, 78, 0.16);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      c.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      c.forEach(([x, y], i) => {
        ctx.fillStyle = hsla(i % 3 === 0 ? 45 : 200, 85, 86, 0.64);
        ctx.beginPath();
        ctx.arc(x, y, 1.7 + (i % 2) * 0.6, 0, TAU);
        ctx.fill();
        if (i % 2 === 0) drawGlint(x, y, 6.5, { h: i % 3 === 0 ? 45 : 200, s: 84, l: 88, alpha: 0.42 });
      });
    }
    ctx.restore();

    drawFloor(4405, { hues: [198, 220, 262, 48, 290], rings: [155, 226, 307, 396, 497, 600] });

    const top = 174;
    const rows = 10;
    const gap = 68;
    const rowData = [];
    for (let i = 0; i < rows; i += 1) {
      const y = top + i * gap;
      // scalloped bough silhouette: odd rows flare out to form branch tips
      const half = 20 + 34.1 * i + (i % 2 ? 6 : -2);
      const n = 5 + 2 * i;
      const xs = [];
      for (let j = 0; j < n; j += 1) xs.push(CX - half + (2 * half * j) / (n - 1));
      rowData.push({ i, y, half, n, xs, step: xs[1] - xs[0] });
    }

    // soft indigo aura filling the canopy
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const aura = ctx.createRadialGradient(CX, 470, 15, CX, 470, 410);
    aura.addColorStop(0, hsla(224, 88, 66, 0.105));
    aura.addColorStop(0.55, hsla(234, 85, 56, 0.05));
    aura.addColorStop(1, hsla(244, 80, 50, 0));
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(CX, 470, 410, 0, TAU);
    ctx.fill();
    ctx.restore();

    // faint orbital ellipses behind each tier
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const row of rowData) {
      ctx.strokeStyle = hsla(200 + row.i * 8, 88, 76, 0.11);
      ctx.lineWidth = 1;
      ctx.shadowColor = hsla(205 + row.i * 8, 90, 72, 0.65);
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.ellipse(CX, row.y, row.half + 10, 8 + row.i * 1.7, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();

    // translucent triangular facets between adjacent rows (glass shards in the lattice)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < rows - 1; i += 1) {
      const a = rowData[i];
      const b = rowData[i + 1];
      for (let j = 0; j < a.n - 1; j += 1) {
        if ((i + j) % 3 === 2) continue;
        const midX = (a.xs[j] + a.xs[j + 1]) / 2;
        const u = (midX - b.xs[0]) / b.step;
        const k = clamp(Math.round(u), 0, b.n - 1);
        const hue = 196 + i * 9 + (j % 3) * 9;
        const g = ctx.createLinearGradient(0, a.y, 0, b.y);
        g.addColorStop(0, hsla(hue, 88, 68, 0.085));
        g.addColorStop(1, hsla(hue + 24, 88, 58, 0.018));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(a.xs[j], a.y);
        ctx.lineTo(a.xs[j + 1], a.y);
        ctx.lineTo(b.xs[k], b.y);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // constellation edges
    const edgePairs = [];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < rows - 1; i += 1) {
      const a = rowData[i];
      const b = rowData[i + 1];
      for (let j = 0; j < a.n; j += 1) {
        const x = a.xs[j];
        const u = (x - b.xs[0]) / b.step;
        const k0 = clamp(Math.floor(u), 0, b.n - 1);
        const ks = k0 + 1 <= b.n - 1 ? [k0, k0 + 1] : [k0 - 1, k0];
        for (const k of ks) {
          const hue = 192 + i * 9 + (j % 2) * 6;
          const alpha = 0.2 + (j === 0 || j === a.n - 1 ? 0.12 : 0) + (k === 0 || k === b.n - 1 ? 0.08 : 0);
          const g = ctx.createLinearGradient(0, a.y, 0, b.y);
          g.addColorStop(0, hsla(hue, 90, 80, alpha + 0.07));
          g.addColorStop(1, hsla(hue + 28, 88, 70, alpha));
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.05;
          ctx.shadowColor = hsla(hue + 10, 92, 74, 0.75);
          ctx.shadowBlur = 4.5;
          ctx.beginPath();
          ctx.moveTo(x, a.y);
          ctx.lineTo(b.xs[k], b.y);
          ctx.stroke();
          edgePairs.push([x, a.y, b.xs[k], b.y]);
        }
      }
      // outer silhouette edges: bright cyan / gold
      for (const [x0, k0, hue] of [
        [a.xs[0], 0, 195],
        [a.xs[a.n - 1], b.n - 1, 45],
      ]) {
        ctx.strokeStyle = hsla(hue, 94, 82, 0.58);
        ctx.lineWidth = 1.5;
        ctx.shadowColor = hsla(hue, 95, 78, 0.9);
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(x0, a.y);
        ctx.lineTo(b.xs[k0], b.y);
        ctx.stroke();
      }
    }
    ctx.shadowBlur = 0;
    // dim horizontal row filaments
    for (const row of rowData) {
      ctx.strokeStyle = hsla(214 + row.i * 7, 82, 76, 0.19);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(row.xs[0], row.y);
      ctx.lineTo(row.xs[row.n - 1], row.y);
      ctx.stroke();
    }
    // center spine
    const spine = ctx.createLinearGradient(0, top, 0, 806);
    spine.addColorStop(0, hsla(190, 92, 88, 0.72));
    spine.addColorStop(0.55, hsla(228, 88, 80, 0.36));
    spine.addColorStop(1, hsla(45, 95, 84, 0.54));
    ctx.strokeStyle = spine;
    ctx.lineWidth = 1.35;
    ctx.shadowColor = hsla(215, 92, 78, 0.76);
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(CX, top);
    ctx.lineTo(CX, 832);
    ctx.stroke();
    ctx.restore();

    const miniStar = (x, y, s, hue, alpha = 0.8) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      ctx.fillStyle = hsla(hue, 90, 88, 1);
      ctx.shadowColor = hsla(hue, 95, 78, 0.95);
      ctx.shadowBlur = s * 1.1;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.42, -s * 0.42);
      ctx.lineTo(s, 0);
      ctx.lineTo(s * 0.42, s * 0.42);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.42, s * 0.42);
      ctx.lineTo(-s, 0);
      ctx.lineTo(-s * 0.42, -s * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    // hanging star ornaments on selected interior edges
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 2; i < rows - 1; i += 2) {
      const row = rowData[i];
      for (const [idx, hue] of [
        [1, 46],
        [row.n - 2, 322],
      ]) {
        const x = row.xs[idx];
        const y = row.y;
        const drop = 14 + (i % 3) * 7;
        ctx.strokeStyle = hsla(hue, 90, 84, 0.38);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y + 3);
        ctx.lineTo(x, y + drop + 6);
        ctx.stroke();
      }
    }
    ctx.restore();
    for (let i = 2; i < rows - 1; i += 2) {
      const row = rowData[i];
      for (const [idx, hue] of [
        [1, 46],
        [row.n - 2, 322],
      ]) {
        const x = row.xs[idx];
        miniStar(x, row.y + 18 + (i % 3) * 7, 5.2 + (i % 4) * 0.8, hue, 0.86);
      }
    }

    // nodes: glinting on every outer branch tip, sparkling across the lattice
    for (const row of rowData) {
      for (let j = 0; j < row.n; j += 1) {
        const x = row.xs[j];
        const y = row.y;
        const outer = j === 0 || j === row.n - 1;
        if (outer) {
          const hue = row.i % 3 === 1 ? 46 : 194;
          drawGlint(x, y, 6.2 + row.i * 0.86, { h: hue, s: 92, l: 86, alpha: 0.86, long: 1.06 });
        } else {
          const hue = 198 + row.i * 8 + (j % 3) * 16;
          const r = 1.15 + rng() * 1.45;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = hsla(hue, 90, 86, rngRange(rng, 0.45, 0.9));
          ctx.shadowColor = hsla(hue, 92, 78, 0.8);
          ctx.shadowBlur = r * 2.4;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.fill();
          ctx.restore();
          if ((j + row.i) % 4 === 0 || rng() < 0.055) {
            drawGlint(x, y, rngRange(rng, 2.8, 6.2), {
              h: rng() < 0.14 ? 46 : rng() < 0.12 ? 322 : hue,
              s: 90,
              l: 88,
              alpha: rngRange(rng, 0.5, 0.78),
              long: 1.05,
            });
          }
        }
      }
    }

    // base roots: orbiting elven rings under the lattice
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [rx, ry, hue, alpha] of [
      [132, 20, 205, 0.42],
      [178, 28, 48, 0.28],
      [236, 38, 220, 0.28],
    ]) {
      ctx.strokeStyle = hsla(hue, 90, 80, alpha);
      ctx.lineWidth = 1.35;
      ctx.shadowColor = hsla(hue, 95, 74, 0.76);
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.ellipse(CX, 834, rx, ry, 0, 0, TAU);
      ctx.stroke();
      // tiny bead of a planet on each root orbit
      const ang = rngRange(rng, 0.15, Math.PI - 0.15);
      const px = CX + Math.cos(ang) * rx;
      const py = 834 + Math.sin(ang) * ry;
      drawOrb(px, py, 4.2, { h: hue, s: 92, l: 84, alpha: 0.86 });
    }
    ctx.restore();

    // top atom / diamond star
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [rx, ry, rot, hue] of [
      [122, 31, -0.26, 194],
      [103, 25, 0.64, 46],
      [88, 22, -1.04, 262],
    ]) {
      ctx.save();
      ctx.translate(CX, top - 30);
      ctx.rotate(rot);
      ctx.strokeStyle = hsla(hue, 92, 84, 0.58);
      ctx.lineWidth = 1.55;
      ctx.shadowColor = hsla(hue, 95, 78, 0.86);
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = hsla(hue, 95, 94, 0.94);
      ctx.beginPath();
      ctx.arc(rx * 0.86, ry * 0.52, 2.4, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    drawGlint(CX, top - 30, 78, { h: 196, s: 95, l: 91, alpha: 0.98, long: 1.08 });
    drawGlint(CX, top - 30, 32, { h: 46, s: 100, l: 92, alpha: 0.58, long: 0.66, short: 1.3 });
    drawOrb(CX, top - 30, 6, { h: 48, s: 100, l: 93, alpha: 0.84 });

    drawVignette(0.96);
  }

  /* ------------------------------ public API ------------------------------- */

  const variants = {
    crystal: drawCrystal,
    gold: drawLiquidGold,
    aurora: drawAuroraPlumes,
    lattice: drawCelestialLattice,
  };

  window.drawVariant = (id) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.clearRect(0, 0, W, H);
    const fn = variants[id];
    if (!fn) throw new Error(`Unknown variant: ${id}`);
    fn();
    return true;
  };
  window.VARIANTS = Object.keys(variants);
})();
