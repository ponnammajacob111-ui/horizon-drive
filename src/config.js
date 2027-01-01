// Shared constants, terrain math and tiny helpers for Solara.

export const TAU = Math.PI * 2;

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// Frame-rate independent exponential smoothing.
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export function dampAngle(current, target, lambda, dt) {
  const diff = wrapAngle(target - current);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export const WORLD = {
  HALF: 800,
  BOUND: 672,
  SIZE: 1600,
  SEA_LEVEL: -2.15,
};

export const TOWN = {
  x0: -110,
  x1: 250,
  z0: -65,
  z1: 245,
  level: 5.0,
};

export const LAKE = {
  x: -280,
  z: 85,
  r: 70,
  level: 3.35,
};

export const ROAD_Y = 0.12;

export const SUN_DIR = [-0.52, -0.48, -0.34]; // points FROM the scene TOWARD the sun (negated below when used)
// The sun sits low over the sea in the south-east, so the light comes from +X / +Z.
export const SUN_POS = [0.52, 0.46, 0.34];

export function coastX(z) {
  return 560 + 55 * Math.sin(z * 0.0065 + 0.4) + 22 * Math.sin(z * 0.02 + 1.0);
}

export function coastZ(x) {
  return 560 + 50 * Math.sin(x * 0.006 + 1.3) + 20 * Math.sin(x * 0.017 + 0.2);
}

// Positive = out at sea, negative = inland. The shore line itself is 0.
export function shoreDistance(x, z) {
  return Math.max(x - coastX(z), z - coastZ(x));
}

export function rawTerrain(x, z) {
  const s = shoreDistance(x, z);
  const beach = smoothstep(-75, 115, s);
  let h = lerp(2.6, -9.5, beach);

  const inland = 1 - smoothstep(-130, -20, s);
  const hills =
    4.4 * Math.sin(x * 0.0072 + 1.1) * Math.cos(z * 0.0064 - 0.5) +
    2.5 * Math.sin((x + z) * 0.011 + 0.6) +
    1.3 * Math.sin(x * 0.019 - z * 0.023 + 1.7) +
    0.5 * Math.sin(x * 0.043 + z * 0.037);
  h += inland * (5.2 + hills);

  // A ring of coastal mountains on the north and west edges of the map.
  const north = smoothstep(370, 770, -z);
  const west = smoothstep(370, 770, -x);
  const mmask = Math.min(1, north + west - north * west) * (1 - smoothstep(-90, 30, s));
  const ridge =
    0.5 + 0.5 * Math.sin(x * 0.031 + z * 0.021 + 2.0) * Math.cos(z * 0.028 - x * 0.013);
  h += mmask * (46 + ridge * 28);

  // Flatten the town into a gentle plateau.
  const dx = Math.max(TOWN.x0 - x, 0, x - TOWN.x1);
  const dz = Math.max(TOWN.z0 - z, 0, z - TOWN.z1);
  const tmask = 1 - smoothstep(0, 60, Math.hypot(dx, dz));
  h = lerp(h, TOWN.level, tmask * 0.94);

  // Lake rim and basin, west of town.
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (dl < LAKE.r * 2.1) {
    const rimMask = 1 - smoothstep(LAKE.r, LAKE.r * 2.1, dl);
    h = lerp(h, Math.max(h, LAKE.level + 2.4), rimMask * 0.85);
    const basin = 1 - smoothstep(LAKE.r * 0.5, LAKE.r, dl);
    h = lerp(h, LAKE.level - 3.2, basin);
  }

  // Gentle surface grain outside of town (low enough for the terrain mesh to
  // follow closely so roads never sink under it).
  h += (1 - tmask) * 0.04 * Math.sin(x * 0.09) * Math.cos(z * 0.08);
  return h;
}

export function groundHeight(x, z) {
  return rawTerrain(x, z);
}

export function lakeDistance(x, z) {
  return Math.hypot(x - LAKE.x, z - LAKE.z);
}

export function townBoxDistance(x, z) {
  const dx = Math.max(TOWN.x0 - x, 0, x - TOWN.x1);
  const dz = Math.max(TOWN.z0 - z, 0, z - TOWN.z1);
  return Math.hypot(dx, dz);
}

export function formatTime(seconds, withMinutes = true) {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const cs = Math.floor((seconds * 100) % 100);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  const cc = String(cs).padStart(2, '0');
  return withMinutes ? `${mm}:${ss}.${cc}` : `${ss}.${cc}`;
}

export function formatClock(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const SAVE_KEY = 'solara-save-v1';

export function loadSave() {
  const fallback = { v: 1, boards: [], traps: {}, zones: {}, events: {}, muted: false };
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return fallback;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return fallback;
    return {
      v: 1,
      boards: Array.isArray(data.boards) ? data.boards.filter((x) => typeof x === 'string') : [],
      traps: data.traps && typeof data.traps === 'object' ? data.traps : {},
      zones: data.zones && typeof data.zones === 'object' ? data.zones : {},
      events: data.events && typeof data.events === 'object' ? data.events : {},
      muted: !!data.muted,
    };
  } catch (err) {
    return fallback;
  }
}

export function persistSave(save) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch (err) {
    // Private mode or storage full: the game still works for this session.
  }
}
