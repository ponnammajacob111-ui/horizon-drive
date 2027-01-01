import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  groundHeight, shoreDistance, lakeDistance, townBoxDistance, LAKE, WORLD,
  mulberry32, smoothstep, TAU,
} from '../config.js';

const BOUND = WORLD.BOUND;
import { makeInstancedMesh } from './instancing.js';

const PINE_COLORS = ['#2f6b3a', '#3b7a41', '#487f43', '#2c5f46', '#557f3b', '#3f7a4c'];
const ROUND_COLORS = ['#5d8a3a', '#6f9a3f', '#7d9b45', '#4f7d3e', '#8a9a44', '#c0913f', '#9a8f3f'];
const PALM_COLORS = ['#4f8f3a', '#5da33f', '#3f7f3a', '#6aa844', '#58a04d'];
const BUSH_COLORS = ['#5a8237', '#6f963d', '#7c9a42', '#8f9d4a', '#4e7a3b', '#b3914a'];
const ROCK_COLORS = ['#8d857a', '#9c9387', '#7c766e', '#a89a86', '#7d8187', '#b1a28c'];

function pineCrownGeo() {
  const g1 = new THREE.ConeGeometry(1.9, 3.2, 7).translate(0, 3.2, 0);
  const g2 = new THREE.ConeGeometry(1.45, 2.6, 7).translate(0, 4.75, 0);
  const g3 = new THREE.ConeGeometry(0.95, 2.0, 7).translate(0, 6.25, 0);
  return mergeGeometries([g1, g2, g3]);
}

function roundCrownGeo() {
  const parts = [
    new THREE.IcosahedronGeometry(2.1, 0).translate(0, 4.3, 0),
    new THREE.IcosahedronGeometry(1.55, 0).translate(1.1, 3.6, 0.4),
    new THREE.IcosahedronGeometry(1.4, 0).translate(-1.0, 3.8, -0.5),
    new THREE.IcosahedronGeometry(1.25, 0).translate(0.2, 5.1, -0.2),
  ];
  return mergeGeometries(parts);
}

function palmTrunkGeo() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.22, 1.8, 0),
    new THREE.Vector3(0.5, 3.6, 0), new THREE.Vector3(0.62, 5.2, 0),
    new THREE.Vector3(0.5, 6.2, 0),
  ]);
  return new THREE.TubeGeometry(curve, 8, 0.2, 6, false);
}

function palmCrownGeo() {
  const fronds = [];
  for (let k = 0; k < 8; k++) {
    const g = new THREE.ConeGeometry(0.44, 3.5, 4, 1, true);
    g.rotateZ(-Math.PI / 2 - 0.42);
    g.translate(1.55, 0.1, 0);
    g.rotateY((k / 8) * TAU + (k % 2) * 0.14);
    fronds.push(g);
  }
  const merged = mergeGeometries(fronds);
  merged.translate(0.5, 6.15, 0);
  return merged;
}

function bushGeo() {
  const parts = [
    new THREE.IcosahedronGeometry(0.85, 0).translate(0, 0.58, 0),
    new THREE.IcosahedronGeometry(0.62, 0).translate(0.62, 0.42, 0.2),
    new THREE.IcosahedronGeometry(0.55, 0).translate(-0.55, 0.4, -0.25),
  ];
  return mergeGeometries(parts);
}

export function buildVegetation(world) {
  const scene = world.scene;

  // Mark road corridors so nothing grows on the pavement or shoulder.
  const blockCell = 8;
  const blocked = new Set();
  for (const road of world.roads) {
    const clear = road.width / 2 + 6.8;
    for (const s of road.samples) {
      const ix0 = Math.floor((s.x - clear) / blockCell);
      const ix1 = Math.floor((s.x + clear) / blockCell);
      const iz0 = Math.floor((s.z - clear) / blockCell);
      const iz1 = Math.floor((s.z + clear) / blockCell);
      for (let ix = ix0; ix <= ix1; ix++) {
        for (let iz = iz0; iz <= iz1; iz++) blocked.add(`${ix},${iz}`);
      }
    }
  }
  const roadBlocked = (x, z) => blocked.has(`${Math.floor(x / blockCell)},${Math.floor(z / blockCell)}`);
  const distToRoad = (x, z) => {
    let best = Infinity;
    for (const s of world.roadSamples) {
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };

  const occ = new Set();
  const treeFree = (x, z, cell = 5.5) => {
    const k = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    if (occ.has(k)) return false;
    occ.add(k);
    return true;
  };
  const slopeAt = (x, z) => Math.hypot(
    groundHeight(x + 2, z) - groundHeight(x - 2, z),
    groundHeight(x, z + 2) - groundHeight(x, z - 2),
  ) / 4;
  const inBounds = (x, z) => Math.abs(x) < BOUND + 8 && Math.abs(z) < BOUND + 8;

  const pines = [];
  const rounds = [];
  const palms = [];
  const bushes = [];
  const rocks = [];

  // ---- Pines: hills and mountain foothills --------------------------------
  const rngP = mulberry32(1101);
  for (let tries = 0; tries < 20000 && pines.length < 800; tries++) {
    const x = (rngP() * 2 - 1) * 775;
    const z = (rngP() * 2 - 1) * 775;
    if (shoreDistance(x, z) > -98) continue;
    if (townBoxDistance(x, z) < 24 || lakeDistance(x, z) < LAKE.r * 1.22) continue;
    if (roadBlocked(x, z)) continue;
    const h = groundHeight(x, z);
    if (h < 8 || h > 62) continue;
    if (slopeAt(x, z) > 0.95) continue;
    if (rngP() > 0.3 + 0.7 * smoothstep(8, 22, h)) continue;
    if (!treeFree(x, z)) continue;
    const sc = 0.82 + rngP() * 0.55;
    const sy = sc * (0.9 + rngP() * 0.22);
    const y = h - 0.12;
    const ry = rngP() * TAU;
    const color = PINE_COLORS[Math.floor(rngP() * PINE_COLORS.length)];
    pines.push({ x, y, z, sx: sc, sy, sz: sc, ry, color });
    if (inBounds(x, z)) world.addCircleCollider(x, z, 0.55 * sc);
  }

  // ---- Round trees: lower hills, town edges and golden fields -------------
  const rngR = mulberry32(2202);
  for (let tries = 0; tries < 20000 && rounds.length < 580; tries++) {
    const x = (rngR() * 2 - 1) * 775;
    const z = (rngR() * 2 - 1) * 775;
    if (shoreDistance(x, z) > -86) continue;
    if (townBoxDistance(x, z) < 15 || lakeDistance(x, z) < LAKE.r * 1.12) continue;
    if (roadBlocked(x, z)) continue;
    const h = groundHeight(x, z);
    if (h < 3.6 || h > 33) continue;
    if (slopeAt(x, z) > 0.8) continue;
    if (rngR() > 1 - 0.75 * smoothstep(15, 33, h)) continue;
    if (rngR() < 0.12) continue;
    if (!treeFree(x, z)) continue;
    const sc = 0.8 + rngR() * 0.5;
    const sy = sc * (0.9 + rngR() * 0.2);
    const ry = rngR() * TAU;
    const color = ROUND_COLORS[Math.floor(rngR() * ROUND_COLORS.length)];
    rounds.push({ x, y: h - 0.12, z, sx: sc, sy, sz: sc, ry, color });
    if (inBounds(x, z)) world.addCircleCollider(x, z, 0.58 * sc);
  }

  // ---- Palms: lined along Costa Road, plus the town plaza ------------------
  const rngPal = mulberry32(3303);
  const coast = world.roadById.coast;
  const addPalm = (x, z, sc, rot) => {
    const gy = groundHeight(x, z) - 0.1;
    const color = PALM_COLORS[Math.floor(rngPal() * PALM_COLORS.length)];
    palms.push({ x, y: gy, z, sx: sc, sy: sc * (0.94 + rngPal() * 0.14), sz: sc, ry: rot, color });
    if (inBounds(x, z)) world.addCircleCollider(x, z, 0.42 * sc);
  };
  const clearPalm = (x, z) => {
    if (distToRoad(x, z) < coast.width / 2 + 5.2) return false;
    if (world.lighthouse && Math.hypot(x - world.lighthouse.x, z - world.lighthouse.z) < 13) return false;
    if (lakeDistance(x, z) < LAKE.r * 1.1) return false;
    return treeFree(x, z, 4.0);
  };
  for (let i = 2; i < coast.count - 2; i += 6) {
    const s = coast.samples[i];
    const sx = Math.cos(s.heading);
    const sz = -Math.sin(s.heading);
    if (rngPal() < 0.72) {
      const d = coast.width / 2 + 7.8 + rngPal() * 8.5;
      const x = s.x + sx * d;
      const z = s.z + sz * d;
      if (shoreDistance(x, z) < -36 && clearPalm(x, z)) {
        addPalm(x, z, 0.86 + rngPal() * 0.36, rngPal() * TAU);
      }
    }
    if (rngPal() < 0.42) {
      const d = coast.width / 2 + 7.2 + rngPal() * 6.0;
      const x = s.x - sx * d;
      const z = s.z - sz * d;
      if (shoreDistance(x, z) < -55 && townBoxDistance(x, z) > 12 && clearPalm(x, z)) {
        addPalm(x, z, 0.86 + rngPal() * 0.34, rngPal() * TAU);
      }
    }
  }
  for (const p of world.extraPalms) {
    addPalm(p.x, p.z, p.scale, p.rot);
  }

  // ---- Bushes --------------------------------------------------------------
  const rngB = mulberry32(4404);
  for (let tries = 0; tries < 12000 && bushes.length < 680; tries++) {
    const x = (rngB() * 2 - 1) * 770;
    const z = (rngB() * 2 - 1) * 770;
    if (roadBlocked(x, z) || townBoxDistance(x, z) < 7 || lakeDistance(x, z) < LAKE.r * 0.95) continue;
    if (shoreDistance(x, z) > -30) continue;
    const h = groundHeight(x, z);
    if (h > 52) continue;
    const sc = 0.55 + rngB() * 0.9;
    bushes.push({
      x, y: h - 0.05, z, sx: sc, sy: sc * (0.65 + rngB() * 0.3), sz: sc, ry: rngB() * TAU,
      color: BUSH_COLORS[Math.floor(rngB() * BUSH_COLORS.length)],
    });
  }

  // ---- Rocks and boulders --------------------------------------------------
  const rngK = mulberry32(5505);
  const addRock = (x, z, sx, sy, sz, bury = 0.16) => {
    const h = groundHeight(x, z);
    rocks.push({
      x, y: h - sy * bury, z, sx, sy, sz,
      ry: rngK() * TAU, rx: (rngK() - 0.5) * 0.5, rz: (rngK() - 0.5) * 0.5,
      color: ROCK_COLORS[Math.floor(rngK() * ROCK_COLORS.length)],
    });
    if (inBounds(x, z) && h < 38) world.addCircleCollider(x, z, Math.max(sx, sz) * 0.7);
  };
  for (let tries = 0; tries < 8000 && rocks.length < 300; tries++) {
    const x = (rngK() * 2 - 1) * 770;
    const z = (rngK() * 2 - 1) * 770;
    if (roadBlocked(x, z) || townBoxDistance(x, z) < 11 || lakeDistance(x, z) < LAKE.r * 0.95) continue;
    if (shoreDistance(x, z) > -28) continue;
    const h = groundHeight(x, z);
    if (h > 64) continue;
    const sx = 0.55 + rngK() * 1.9;
    const sy = 0.45 + rngK() * 1.2;
    const sz = 0.55 + rngK() * 1.7;
    addRock(x, z, sx, sy, sz);
  }
  // A scenic boulder group on the lake shore near the dirt trail.
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * TAU + 0.3;
    const r = LAKE.r * (1.04 + (k % 3) * 0.035);
    const x = LAKE.x + Math.cos(a) * r;
    const z = LAKE.z + Math.sin(a) * r;
    if (roadBlocked(x, z)) continue;
    addRock(x, z, 0.8 + (k % 4) * 0.35, 0.6 + (k % 3) * 0.3, 0.7 + (k % 2) * 0.4, 0.25);
  }

  world.vegCounts = {
    pines: pines.length, rounds: rounds.length, palms: palms.length,
    bushes: bushes.length, rocks: rocks.length,
  };

  const noColor = (items) => items.map(({ color, ...rest }) => rest);
  const crownMat = new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.9, flatShading: true, envMapIntensity: 0.3,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.95, flatShading: true, envMapIntensity: 0.35,
  });

  // Pines
  const pineTrunkMat = new THREE.MeshStandardMaterial({ color: '#6f5237', roughness: 0.95 });
  scene.add(makeInstancedMesh(new THREE.CylinderGeometry(0.16, 0.27, 2.4, 6).translate(0, 1.2, 0), pineTrunkMat, noColor(pines), { cast: true, receive: true }));
  scene.add(makeInstancedMesh(pineCrownGeo(), crownMat, pines, { cast: true, receive: true }));

  // Round trees
  const roundTrunkMat = new THREE.MeshStandardMaterial({ color: '#7a5837', roughness: 0.95 });
  scene.add(makeInstancedMesh(new THREE.CylinderGeometry(0.2, 0.34, 2.9, 6).translate(0, 1.45, 0), roundTrunkMat, noColor(rounds), { cast: true, receive: true }));
  scene.add(makeInstancedMesh(roundCrownGeo(), crownMat, rounds, { cast: true, receive: true }));

  // Palms
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: '#9b7650', roughness: 0.95 });
  scene.add(makeInstancedMesh(palmTrunkGeo(), palmTrunkMat, noColor(palms), { cast: true, receive: true }));
  scene.add(makeInstancedMesh(palmCrownGeo(), crownMat, palms, { cast: true, receive: true }));

  // Bushes
  scene.add(makeInstancedMesh(bushGeo(), crownMat, bushes, { cast: false, receive: true }));

  // Rocks
  scene.add(makeInstancedMesh(new THREE.IcosahedronGeometry(1, 0), rockMat, rocks, { cast: true, receive: true }));
}
