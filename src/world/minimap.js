import {
  groundHeight, shoreDistance, lakeDistance, townBoxDistance, LAKE, WORLD,
  smoothstep, clamp,
} from '../config.js';

const SEA_LEVEL = WORLD.SEA_LEVEL;

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// Pre-render a clean, stylised top-down map once. The HUD minimap crops this image.
export function buildMinimap(world) {
  const EXT = 940;
  const MAP = 768;
  const RES = 512;
  const small = document.createElement('canvas');
  small.width = RES;
  small.height = RES;
  const sctx = small.getContext('2d');
  const img = sctx.createImageData(RES, RES);

  const seaDeep = hexToRgb('#2c7fa3');
  const seaShallow = hexToRgb('#6cc8d4');
  const lakeDeep = hexToRgb('#3b9bb9');
  const lakeShallow = hexToRgb('#7cd4d6');
  const grassA = hexToRgb('#a7b36b');
  const grassB = hexToRgb('#8fa362');
  const golden = hexToRgb('#c3b57a');
  const townTan = hexToRgb('#dccdae');
  const sand = hexToRgb('#eed8a8');
  const wetSand = hexToRgb('#d4b27f');
  const rock = hexToRgb('#9a8a79');
  const snow = hexToRgb('#eef1f4');

  for (let py = 0; py < RES; py++) {
    const wz = ((py + 0.5) / RES) * 2 * EXT - EXT;
    for (let px = 0; px < RES; px++) {
      const wx = ((px + 0.5) / RES) * 2 * EXT - EXT;
      const h = groundHeight(wx, wz);
      const s = shoreDistance(wx, wz);
      const dl = lakeDistance(wx, wz);
      const tb = townBoxDistance(wx, wz);
      let c;
      if (dl < LAKE.r * 0.83 && h < LAKE.level) {
        c = mix(lakeShallow, lakeDeep, smoothstep(0, 0.85, dl / LAKE.r));
      } else if (h < SEA_LEVEL) {
        c = mix(seaShallow, seaDeep, smoothstep(-3, 160, s));
      } else {
        const n = 0.5 + 0.5 * Math.sin(wx * 0.02 + 0.8) * Math.cos(wz * 0.017 - 0.5);
        c = mix(grassA, grassB, clamp(n, 0, 1));
        c = mix(c, golden, smoothstep(0.55, 0.95, n) * 0.5);
        c = mix(c, townTan, (1 - smoothstep(0, 40, tb)) * 0.85);
        const sandB = smoothstep(-60, -36, s);
        c = mix(c, mix(sand, wetSand, smoothstep(-8, -55, s)), sandB);
        const ls = 1 - smoothstep(LAKE.r * 0.83, LAKE.r * 1.22, dl);
        c = mix(c, sand, ls * 0.95);
        c = mix(c, rock, smoothstep(22, 48, h) * 0.85);
        c = mix(c, snow, smoothstep(64, 84, h));
      }
      const i = (py * RES + px) * 4;
      img.data[i] = c[0];
      img.data[i + 1] = c[1];
      img.data[i + 2] = c[2];
      img.data[i + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);

  const map = document.createElement('canvas');
  map.width = MAP;
  map.height = MAP;
  const ctx = map.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, 0, 0, MAP, MAP);

  const toMap = (x, z) => [((x + EXT) / (2 * EXT)) * MAP, ((z + EXT) / (2 * EXT)) * MAP];
  const scale = MAP / (2 * EXT);

  // Buildings as tiny terracotta footprints.
  ctx.fillStyle = 'rgba(190,116,88,0.82)';
  for (const b of world.buildingDefs) {
    const [mx, mz] = toMap(b.x - b.w / 2, b.z - b.d / 2);
    ctx.fillRect(mx, mz, Math.max(1.4, b.w * scale), Math.max(1.4, b.d * scale));
  }
  // Plaza and fountain.
  {
    const [mx, mz] = toMap(70, 95);
    ctx.beginPath();
    ctx.arc(mx, mz, 21.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#eadcbd';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(mx, mz, 6.4 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#4bb3cc';
    ctx.fill();
  }
  // Lighthouse marker.
  if (world.lighthouse) {
    const [mx, mz] = toMap(world.lighthouse.x, world.lighthouse.z);
    ctx.beginPath();
    ctx.arc(mx, mz, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = '#faf4e6';
    ctx.fill();
    ctx.strokeStyle = '#c9462f';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  const drawOrder = [
    'dirtLake', 'dirtBeach',
    ...world.roads.filter((r) => r.id.startsWith('town-')).map((r) => r.id),
    'coastLink', 'southLink', 'coast', 'highway',
  ];
  const roads = drawOrder.map((id) => world.roadById[id]).filter(Boolean);

  const strokePath = (road) => {
    ctx.beginPath();
    road.samples.forEach((s, i) => {
      const [mx, mz] = toMap(s.x, s.z);
      if (i === 0) ctx.moveTo(mx, mz);
      else ctx.lineTo(mx, mz);
    });
    if (road.closed) ctx.closePath();
  };

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Casing
  for (const road of roads) {
    strokePath(road);
    ctx.strokeStyle = road.type === 'dirt' ? 'rgba(122,88,52,0.75)' : 'rgba(245,236,216,0.9)';
    ctx.lineWidth = Math.max(1.8, road.width * scale + 2.0);
    ctx.stroke();
  }
  // Surface
  for (const road of roads) {
    strokePath(road);
    ctx.strokeStyle = road.type === 'dirt' ? '#c89b64' : road.type === 'highway' ? '#6b6d72' : '#57595d';
    ctx.lineWidth = Math.max(1.2, road.width * scale);
    ctx.stroke();
  }
  // Highway centre line
  const hw = world.roadById.highway;
  if (hw) {
    ctx.save();
    strokePath(hw);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(255,209,102,0.9)';
    ctx.lineWidth = 1.0;
    ctx.stroke();
    ctx.restore();
  }

  // Labels (subtle, so they help without cluttering the small minimap).
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = (text, x, z, size = 15, alpha = 0.82) => {
    const [mx, mz] = toMap(x, z);
    ctx.font = `800 ${size}px "Trebuchet MS", "Segoe UI", sans-serif`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(20,32,38,0.55)';
    ctx.strokeText(text, mx, mz);
    ctx.fillStyle = `rgba(255,248,232,${alpha})`;
    ctx.fillText(text, mx, mz);
  };
  label('SOLARA TOWN', 70, 101, 17);
  label('LAGO AZUL', LAKE.x, LAKE.z - 2, 15);
  label('MAR AZUL', 780, 280, 18, 0.7);
  label('AUTOPISTA SOL', -300, -420, 14, 0.7);
  label('COSTA ROAD', 505, 60, 13, 0.7);

  // Soft vignette edge so the crop looks good in a round HUD frame.
  const g = ctx.createRadialGradient(MAP / 2, MAP / 2, MAP * 0.32, MAP / 2, MAP / 2, MAP * 0.52);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(8,22,28,0.24)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, MAP, MAP);

  world.mapCanvas = map;
  world.mapExtent = EXT;
  world.mapToMap = toMap;
}
