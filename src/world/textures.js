import * as THREE from 'three';
import { mulberry32, clamp } from '../config.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finish(canvas, { repeat = false, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

function speckle(size, base, amp, seed, extra) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rng = mulberry32(seed);
  for (let i = 0; i < size * size; i++) {
    const n = (rng() - 0.5) * 2 * amp;
    const warm = (rng() - 0.5) * 8;
    img.data[i * 4] = clamp(base[0] + n + warm, 0, 255);
    img.data[i * 4 + 1] = clamp(base[1] + n, 0, 255);
    img.data[i * 4 + 2] = clamp(base[2] + n - warm * 0.6, 0, 255);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  if (extra) extra(ctx, size, rng);
  return c;
}

function radialGlowTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finish(c, { anisotropy: 1 });
}

function beamTexture() {
  const w = 64;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    const vertical = Math.pow(v, 1.7) * (1 - Math.pow(v, 14) * 0.4);
    for (let x = 0; x < w; x++) {
      const u = (x - w / 2) / (w * 0.3);
      const horiz = Math.exp(-u * u * 2.2);
      const a = clamp(vertical * horiz, 0, 1);
      const i = (y * w + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return finish(c, { anisotropy: 1 });
}

function boardTexture() {
  const c = makeCanvas(768, 448);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 768, 448);
  const x = 34, y = 34, w = 700, h = 380, r = 58;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#1fe5d3');
  g.addColorStop(0.55, '#8fe85b');
  g.addColorStop(1, '#ffe157');
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 24;
  ctx.strokeStyle = '#0b1a2b';
  ctx.stroke();

  // Gloss highlight
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 26, y + 22, w - 52, h * 0.3, 30);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fill();
  ctx.restore();

  // Lightning bolt
  ctx.beginPath();
  ctx.moveTo(258, 78);
  ctx.lineTo(132, 250);
  ctx.lineTo(213, 250);
  ctx.lineTo(158, 374);
  ctx.lineTo(334, 200);
  ctx.lineTo(246, 200);
  ctx.lineTo(320, 78);
  ctx.closePath();
  ctx.fillStyle = '#0b1a2b';
  ctx.fill();

  ctx.fillStyle = '#0b1a2b';
  ctx.textAlign = 'left';
  ctx.font = 'italic 900 96px "Arial Black", Impact, sans-serif';
  ctx.fillText('SOLARA', 372, 238);
  ctx.font = 'italic 800 50px "Arial Black", Impact, sans-serif';
  ctx.fillStyle = '#0b1a2b';
  ctx.fillText('BOOST', 376, 306);

  // Small tick marks
  ctx.fillStyle = 'rgba(11,26,43,0.65)';
  for (let i = 0; i < 5; i++) ctx.fillRect(378 + i * 34, 332, 20, 10);
  return finish(c, { anisotropy: 8 });
}

function signTexture(title, sub, accent = '#ffc24a', bgA = '#0c1622', bgB = '#1b2c3c') {
  const c = makeCanvas(1024, 256);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 1024, 256);
  ctx.beginPath();
  ctx.roundRect(10, 10, 1004, 236, 46);
  const g = ctx.createLinearGradient(0, 0, 1024, 256);
  g.addColorStop(0, bgA);
  g.addColorStop(1, bgB);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = accent;
  ctx.stroke();

  // Speed chevrons
  ctx.strokeStyle = accent;
  ctx.lineWidth = 12;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let side = 0; side < 2; side++) {
    const baseX = side === 0 ? 62 : 962;
    const dir = side === 0 ? 1 : -1;
    for (let k = 0; k < 2; k++) {
      const ox = baseX + dir * k * 34;
      ctx.globalAlpha = 0.9 - k * 0.45;
      ctx.beginPath();
      ctx.moveTo(ox - dir * 14, 92);
      ctx.lineTo(ox + dir * 14, 128);
      ctx.lineTo(ox - dir * 14, 164);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 88px "Arial Black", Impact, sans-serif';
  ctx.fillText(title, 512, 106);
  ctx.fillStyle = accent;
  ctx.font = '800 34px "Trebuchet MS", "Arial Black", sans-serif';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '7px';
  ctx.fillText(sub, 512, 190);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  return finish(c, { anisotropy: 8 });
}

function cloudTexture() {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  const blobs = [
    [70, 78, 46], [112, 62, 54], [156, 70, 48], [192, 84, 36], [42, 88, 32],
    [128, 90, 60], [90, 92, 42], [174, 94, 38], [136, 46, 34],
  ];
  for (const [bx, by, br] of blobs) {
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    g.addColorStop(0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.55, 'rgba(255,250,242,0.55)');
    g.addColorStop(1, 'rgba(255,250,242,0)');
    ctx.fillStyle = g;
    ctx.fillRect(bx - br, by - br, br * 2, br * 2);
  }
  // Flatten the underside a little.
  ctx.globalCompositeOperation = 'destination-out';
  const g2 = ctx.createLinearGradient(0, 96, 0, 128);
  g2.addColorStop(0, 'rgba(0,0,0,0)');
  g2.addColorStop(1, 'rgba(0,0,0,0.85)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 92, 256, 40);
  ctx.globalCompositeOperation = 'source-over';
  return finish(c, { anisotropy: 1 });
}

function plazaTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d9c7a4';
  ctx.fillRect(0, 0, 512, 512);
  for (let r = 250; r > 20; r -= 38) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.strokeStyle = r % 76 < 38 ? '#c4ae86' : '#e6d7b9';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(150,126,92,0.55)';
  ctx.lineWidth = 3;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 54, 256 + Math.sin(a) * 54);
    ctx.lineTo(256 + Math.cos(a) * 250, 256 + Math.sin(a) * 250);
    ctx.stroke();
  }
  const rng = mulberry32(33);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(90,70,50,${0.03 + rng() * 0.05})`;
    ctx.fillRect(rng() * 512, rng() * 512, 2 + rng() * 3, 2 + rng() * 3);
  }
  return finish(c, { anisotropy: 8 });
}

export function makeTextures(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const asphaltCanvas = speckle(256, [96, 92, 86], 26, 101, (ctx, size, rng) => {
    ctx.fillStyle = 'rgba(18,16,14,0.10)';
    ctx.fillRect(size * 0.14, 0, size * 0.2, size);
    ctx.fillRect(size * 0.66, 0, size * 0.2, size);
    ctx.strokeStyle = 'rgba(22,20,18,0.28)';
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 5; k++) {
      let x = rng() * size;
      let y = rng() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        x += (rng() - 0.5) * 26;
        y += 12 + rng() * 16;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
  const asphalt = finish(asphaltCanvas, { repeat: true, anisotropy: aniso });

  const dirtCanvas = speckle(256, [156, 118, 78], 34, 202, (ctx, size, rng) => {
    ctx.fillStyle = 'rgba(80,52,28,0.13)';
    ctx.fillRect(size * 0.18, 0, size * 0.22, size);
    ctx.fillRect(size * 0.62, 0, size * 0.22, size);
    for (let k = 0; k < 230; k++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 0.8 + rng() * 2.4;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(196,160,112,0.5)' : 'rgba(92,64,38,0.45)';
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.6 + rng() * 0.5), rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const dirt = finish(dirtCanvas, { repeat: true, anisotropy: aniso });

  const detailCanvas = makeCanvas(128, 128);
  {
    const ctx = detailCanvas.getContext('2d');
    const img = ctx.createImageData(128, 128);
    const rng = mulberry32(303);
    for (let i = 0; i < 128 * 128; i++) {
      const v = clamp(228 + (rng() - 0.5) * 46 + (rng() > 0.94 ? -34 : 0), 150, 255);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = clamp(v * 0.95, 0, 255);
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const grassDetail = finish(detailCanvas, { repeat: true, anisotropy: aniso });

  return {
    asphalt,
    dirt,
    grassDetail,
    board: boardTexture(),
    glow: radialGlowTexture(),
    beam: beamTexture(),
    cloud: cloudTexture(),
    plaza: plazaTexture(),
    aniso,
  };
}

export { signTexture };
