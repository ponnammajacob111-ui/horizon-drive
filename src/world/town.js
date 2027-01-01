import * as THREE from 'three';
import {
  groundHeight, coastX, coastZ, shoreDistance, clamp, mulberry32, TOWN,
} from '../config.js';
import { makeInstancedMesh } from './instancing.js';

// ---------------------------------------------------------------------------
// Guardrail along the seaward side of Costa Road.
// ---------------------------------------------------------------------------
export function buildGuardrails(world) {
  const coast = world.roadById.coast;
  const P = [];
  const I = [];
  const railPts = [];
  for (let i = 0; i < coast.count; i++) {
    const s = coast.samples[i];
    const d = coast.width / 2 + 0.64;
    const x = s.x + Math.cos(s.heading) * d;
    const z = s.z - Math.sin(s.heading) * d;
    const gy = groundHeight(x, z);
    railPts.push({ x, z });
    P.push(x, gy + 0.46, z, x, gy + 0.8, z);
    if (i < coast.count - 1) {
      const a = i * 2;
      I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  // Solid rail: circles every ~2 m so the car cannot slip between posts.
  for (let i = 0; i < railPts.length; i++) {
    const a = railPts[i];
    world.addCircleCollider(a.x, a.z, 0.42);
    const b = railPts[i + 1];
    if (b) world.addCircleCollider((a.x + b.x) * 0.5, (a.z + b.z) * 0.5, 0.42);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setIndex(I);
  geo.computeVertexNormals();
  const railMat = new THREE.MeshStandardMaterial({
    color: '#d4d2ca', metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide, envMapIntensity: 0.7,
  });
  const rail = new THREE.Mesh(geo, railMat);
  rail.frustumCulled = false;
  rail.receiveShadow = true;
  world.scene.add(rail);

  const posts = [];
  for (let i = 0; i < coast.count; i += 2) {
    const s = coast.samples[i];
    const d = coast.width / 2 + 0.64;
    const x = s.x + Math.cos(s.heading) * d;
    const z = s.z - Math.sin(s.heading) * d;
    posts.push({ x, y: groundHeight(x, z) + 0.42, z, ry: s.heading });
  }
  const postMesh = makeInstancedMesh(
    new THREE.BoxGeometry(0.12, 0.94, 0.16),
    new THREE.MeshStandardMaterial({ color: '#aaa8a0', metalness: 0.4, roughness: 0.5 }),
    posts,
    { cast: true, receive: true },
  );
  world.scene.add(postMesh);
}

// ---------------------------------------------------------------------------
// Solara Town: stucco houses, terracotta roofs, a plaza and a fountain.
// ---------------------------------------------------------------------------
export function buildTown(world) {
  const scene = world.scene;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  const wallColors = ['#f2e2c4', '#f5c89a', '#e98f6f', '#e8b04f', '#8fbfb2', '#dcd4c4',
    '#f0d5b5', '#c96b4b', '#7fa7b8', '#f7e7bf', '#e7b7a0', '#f4efdf'];
  const roofColors = ['#c95832', '#b94a2b', '#d16b3f', '#a8432d', '#c65f38'];
  const windowColors = ['#1d4256', '#27556c', '#173847', '#31647a', '#204a5e'];
  const doorColors = ['#1f6f78', '#7a3f2a', '#2f4d6b', '#8e5a2d', '#49392f', '#d35f3f'];
  const awningColors = ['#1f8a8a', '#d95d39', '#e7b74f', '#f4efe2', '#2f6f8f'];

  const walls = [];
  const roofs = [];
  const windows = [];
  const doors = [];
  const awnings = [];

  const addBuilding = (x, z, w, d, h, axis, sign, rng, facadeLen, color) => {
    const baseY = groundHeight(x, z);
    walls.push({
      x, y: baseY + h / 2, z, sx: w, sy: h, sz: d, ry: 0,
      color: color || wallColors[Math.floor(rng() * wallColors.length)],
    });
    roofs.push({
      x, y: baseY + h + 0.26, z, sx: w + 0.85, sy: 0.52, sz: d + 0.85, ry: 0,
      color: roofColors[Math.floor(rng() * roofColors.length)],
    });
    world.buildingDefs.push({ x, z, w, d });
    world.addBoxCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2);

    const rows = Math.min(7, Math.max(1, Math.floor((h - 1.2) / 2.85)));
    const cols = Math.max(2, Math.floor((facadeLen - 2.2) / 3.9));
    const step = facadeLen / cols;
    for (let f = 0; f < rows; f++) {
      const wy = baseY + 4.15 + f * 2.85;
      if (wy > baseY + h - 1.05) break;
      for (let k = 0; k < cols; k++) {
        const along = -facadeLen / 2 + step * (k + 0.5);
        const wc = rng() < 0.14 ? '#ffd58a' : windowColors[Math.floor(rng() * windowColors.length)];
        if (axis === 'z') {
          windows.push({ x: x + along, y: wy, z: z + sign * (d / 2 + 0.035), sx: 1.12, sy: 1.5, sz: 0.14, color: wc });
        } else {
          windows.push({ x: x + sign * (w / 2 + 0.035), y: wy, z: z + along, sx: 0.14, sy: 1.5, sz: 1.12, color: wc });
        }
      }
    }

    const doorOff = (rng() - 0.5) * facadeLen * 0.3;
    const dc = doorColors[Math.floor(rng() * doorColors.length)];
    if (axis === 'z') {
      doors.push({ x: x + doorOff, y: baseY + 1.15, z: z + sign * (d / 2 + 0.075), sx: 1.35, sy: 2.3, sz: 0.18, color: dc });
    } else {
      doors.push({ x: x + sign * (w / 2 + 0.075), y: baseY + 1.15, z: z + doorOff, sx: 0.18, sy: 2.3, sz: 1.35, color: dc });
    }

    if (rng() < 0.74) {
      const ac = awningColors[Math.floor(rng() * awningColors.length)];
      const len = Math.min(facadeLen * 0.62, 8.2);
      if (axis === 'z') {
        awnings.push({
          x, y: baseY + 2.95, z: z + sign * (d / 2 + 0.78), sx: len, sy: 0.14, sz: 1.55,
          rx: sign * 0.22, color: ac,
        });
      } else {
        awnings.push({
          x: x + sign * (w / 2 + 0.78), y: baseY + 2.95, z, sx: 1.55, sy: 0.14, sz: len,
          rz: -sign * 0.22, color: ac,
        });
      }
    }
  };

  const xs = [-80, 20, 120, 220];
  const zs = [-40, 50, 140, 220];

  for (let bi = 0; bi < 3; bi++) {
    for (let bj = 0; bj < 3; bj++) {
      if (bi === 1 && bj === 1) continue; // central plaza
      const bx0 = xs[bi] + 7.45;
      const bx1 = xs[bi + 1] - 7.45;
      const bz0 = zs[bj] + 7.45;
      const bz1 = zs[bj + 1] - 7.45;
      const rng = mulberry32(4200 + bi * 53 + bj * 97);
      let boostUsed = false;

      // North and south rows (fronts face z).
      const depthN = 10.5 + rng() * 2.6;
      let cur = bx0;
      while (cur < bx1 - 6.5) {
        let w = 14 + rng() * 8;
        if (bx1 - (cur + w) < 8) w = bx1 - cur;
        const gap = 1.7 + rng() * 2.1;
        if (rng() < 0.07 && bx1 - cur > 30) { cur += w + gap; continue; }
        let h = 6.9 + rng() * 4.2 + (rng() < 0.2 ? 3.1 : 0);
        if (bi === 2 && bj === 2 && !boostUsed) { h = 19.2; boostUsed = true; }
        addBuilding(cur + w / 2, bz0 + depthN / 2, w, depthN, h, 'z', -1, rng, w);
        cur += w + gap;
      }
      const depthS = 10.5 + rng() * 2.6;
      cur = bx0;
      while (cur < bx1 - 6.5) {
        let w = 14 + rng() * 8;
        if (bx1 - (cur + w) < 8) w = bx1 - cur;
        const gap = 1.7 + rng() * 2.1;
        if (rng() < 0.07 && bx1 - cur > 30) { cur += w + gap; continue; }
        let h = 6.9 + rng() * 4.2 + (rng() < 0.2 ? 3.1 : 0);
        addBuilding(cur + w / 2, bz1 - depthS / 2, w, depthS, h, 'z', 1, rng, w);
        cur += w + gap;
      }

      // West and east rows (fronts face x).
      const zStart = bz0 + depthN + 2.8;
      const zEnd = bz1 - depthS - 2.8;
      const depthW = 10.5 + rng() * 2.4;
      let cz = zStart;
      while (cz < zEnd - 6.5) {
        let len = 14 + rng() * 8;
        if (zEnd - (cz + len) < 8) len = zEnd - cz;
        const gap = 1.7 + rng() * 2.1;
        if (rng() < 0.07 && zEnd - cz > 30) { cz += len + gap; continue; }
        const h = 6.9 + rng() * 4.2 + (rng() < 0.2 ? 3.1 : 0);
        addBuilding(bx0 + depthW / 2, cz + len / 2, depthW, len, h, 'x', -1, rng, len);
        cz += len + gap;
      }
      const depthE = 10.5 + rng() * 2.4;
      cz = zStart;
      while (cz < zEnd - 6.5) {
        let len = 14 + rng() * 8;
        if (zEnd - (cz + len) < 8) len = zEnd - cz;
        const gap = 1.7 + rng() * 2.1;
        if (rng() < 0.07 && zEnd - cz > 30) { cz += len + gap; continue; }
        const h = 6.9 + rng() * 4.2 + (rng() < 0.2 ? 3.1 : 0);
        addBuilding(bx1 - depthE / 2, cz + len / 2, depthE, len, h, 'x', 1, rng, len);
        cz += len + gap;
      }
    }
  }

  const wallMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, envMapIntensity: 0.35 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84, envMapIntensity: 0.3 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.16, metalness: 0.55, envMapIntensity: 0.8,
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72 });
  const awningMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, side: THREE.DoubleSide });

  scene.add(makeInstancedMesh(boxGeo, wallMat, walls, { cast: true, receive: true }));
  scene.add(makeInstancedMesh(boxGeo, roofMat, roofs, { cast: true, receive: true }));
  scene.add(makeInstancedMesh(boxGeo, windowMat, windows, { cast: false, receive: false }));
  scene.add(makeInstancedMesh(boxGeo, doorMat, doors, { cast: false, receive: false }));
  scene.add(makeInstancedMesh(boxGeo, awningMat, awnings, { cast: true, receive: true }));
  world.townCounts = { walls: walls.length, windows: windows.length };

  // ---- Central plaza -------------------------------------------------------
  const pcx = 70;
  const pcz = 95;
  const plazaY = TOWN.level + 0.11;
  const plaza = new THREE.Mesh(
    new THREE.CircleGeometry(21.5, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: world.textures.plaza, roughness: 0.9, envMapIntensity: 0.3 }),
  );
  plaza.position.set(pcx, plazaY, pcz);
  plaza.receiveShadow = true;
  scene.add(plaza);

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#eadcc0', roughness: 0.82 });
  const stoneDark = new THREE.MeshStandardMaterial({ color: '#c7b492', roughness: 0.86 });
  const fWaterMat = new THREE.MeshStandardMaterial({
    color: '#3cb4cc', roughness: 0.12, metalness: 0.25, envMapIntensity: 0.85,
    emissive: 0x0b3a44, emissiveIntensity: 0.2,
  });
  const part = (geo, mat, y) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pcx, plazaY + y, pcz);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  part(new THREE.CylinderGeometry(8.6, 9.0, 0.42, 36), stoneDark, 0.21);
  part(new THREE.CylinderGeometry(6.4, 6.8, 0.9, 36), stoneMat, 0.85);
  part(new THREE.CylinderGeometry(5.75, 5.75, 0.1, 36), fWaterMat, 1.28);
  part(new THREE.CylinderGeometry(0.95, 1.3, 2.2, 18), stoneMat, 2.05);
  part(new THREE.CylinderGeometry(2.4, 0.8, 0.5, 24), stoneMat, 3.05);
  part(new THREE.CylinderGeometry(2.05, 2.05, 0.08, 24), fWaterMat, 3.3);
  part(new THREE.CylinderGeometry(0.16, 0.26, 1.1, 10), stoneDark, 3.85);
  part(new THREE.SphereGeometry(0.42, 12, 10), fWaterMat, 4.45);
  world.addCircleCollider(pcx, pcz, 7.1);

  [20, 62, 112, 158, 204, 246, 292, 336].forEach((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const r = 15.2 + (i % 2) * 2.8;
    world.extraPalms.push({
      x: pcx + Math.cos(a) * r,
      z: pcz + Math.sin(a) * r,
      scale: 0.92 + (i % 3) * 0.09,
      rot: a + 1.2,
    });
  });

  // ---- Street lamps at block corners --------------------------------------
  const poles = [];
  const heads = [];
  for (let bi = 0; bi < 3; bi++) {
    for (let bj = 0; bj < 3; bj++) {
      const bxs = [xs[bi] + 6.0, xs[bi + 1] - 6.0];
      const bzs = [zs[bj] + 6.0, zs[bj + 1] - 6.0];
      for (const lx of bxs) {
        for (const lz of bzs) {
          const gy = groundHeight(lx, lz);
          poles.push({ x: lx, y: gy + 2.7, z: lz, sx: 1, sy: 1, sz: 1 });
          heads.push({ x: lx, y: gy + 5.48, z: lz, sx: 1, sy: 1, sz: 1 });
        }
      }
    }
  }
  scene.add(makeInstancedMesh(
    new THREE.BoxGeometry(0.13, 5.4, 0.13),
    new THREE.MeshStandardMaterial({ color: '#2e3436', roughness: 0.5, metalness: 0.5 }),
    poles, { cast: true, receive: true },
  ));
  scene.add(makeInstancedMesh(
    new THREE.BoxGeometry(0.82, 0.24, 0.82),
    new THREE.MeshStandardMaterial({
      color: '#6c5f49', emissive: '#ffc76e', emissiveIntensity: 0.55, roughness: 0.6,
    }),
    heads, { cast: false, receive: false },
  ));
}

// ---------------------------------------------------------------------------
// Lighthouse on the headland south of the spawn.
// ---------------------------------------------------------------------------
export function buildLighthouse(world) {
  const lx = coastX(300) - 38;
  const lz = 300;
  const gy = groundHeight(lx, lz);
  const group = new THREE.Group();
  group.position.set(lx, gy, lz);
  world.scene.add(group);

  const add = (geo, mat, y, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const white = new THREE.MeshStandardMaterial({ color: '#f7f0e2', roughness: 0.8 });
  const red = new THREE.MeshStandardMaterial({ color: '#d64730', roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: '#3c4248', roughness: 0.5, metalness: 0.4 });
  const lamp = new THREE.MeshStandardMaterial({
    color: '#ffe2a0', emissive: '#ffc55c', emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.2,
  });

  add(new THREE.CylinderGeometry(6.2, 8.2, 3.0, 14), new THREE.MeshStandardMaterial({ color: '#8e816f', roughness: 0.95, flatShading: true }), -0.6);
  add(new THREE.CylinderGeometry(3.25, 4.05, 9.0, 24), white, 5.2);
  add(new THREE.CylinderGeometry(2.9, 3.25, 3.2, 24), red, 11.3);
  add(new THREE.CylinderGeometry(2.5, 2.9, 5.0, 24), white, 15.4);
  add(new THREE.CylinderGeometry(2.38, 2.52, 1.2, 24), red, 18.5);
  add(new THREE.CylinderGeometry(3.15, 3.15, 0.36, 24), dark, 19.28);
  add(new THREE.CylinderGeometry(1.7, 1.7, 2.5, 16), lamp, 20.7, false);
  add(new THREE.ConeGeometry(2.25, 2.4, 16), red, 23.15);
  add(new THREE.SphereGeometry(0.34, 10, 8), dark, 24.55);
  // Door and small gallery posts for a bit of detail.
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.4, 0.2), new THREE.MeshStandardMaterial({ color: '#274a5a', roughness: 0.6 }));
  door.position.set(0, 2.1, 3.86);
  door.rotation.x = -0.06;
  group.add(door);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.8, 0.09), dark);
    p.position.set(Math.cos(a) * 3.0, 19.85, Math.sin(a) * 3.0);
    group.add(p);
  }
  world.addCircleCollider(lx, lz, 6.8);
  world.lighthouse = { x: lx, z: lz };
}

// ---------------------------------------------------------------------------
// Beach umbrellas and towels on the sand near the coast road.
// ---------------------------------------------------------------------------
export function buildBeach(world) {
  const coast = world.roadById.coast;
  const rng = mulberry32(611);
  const colors = ['#ff6b4a', '#ffc94a', '#2ec4b6', '#f7f2e7', '#ff8fa3', '#3d8bfd'];
  const canopies = [];
  const poles = [];
  const towels = [];

  for (let i = 6; i < coast.count && canopies.length < 20; i += 9) {
    const s = coast.samples[i];
    const d = 17 + rng() * 26;
    const x = s.x + Math.cos(s.heading) * d;
    const z = s.z - Math.sin(s.heading) * d;
    const sd = shoreDistance(x, z);
    if (sd > -27 || sd < -70) continue;
    if (world.lighthouse && Math.hypot(x - world.lighthouse.x, z - world.lighthouse.z) < 14) continue;
    if (rng() < 0.22) continue;
    const gy = groundHeight(x, z);
    const c = colors[Math.floor(rng() * colors.length)];
    const ry = rng() * Math.PI;
    canopies.push({ x, y: gy + 2.42, z, sx: 1, sy: 0.9, sz: 1, ry, color: c });
    poles.push({ x, y: gy + 1.22, z, sx: 1, sy: 1, sz: 1 });
    towels.push({
      x: x + Math.cos(ry + 1.3) * (1.7 + rng() * 0.8),
      y: gy + 0.06,
      z: z + Math.sin(ry + 1.3) * (1.7 + rng() * 0.8),
      sx: 1.75, sy: 0.05, sz: 0.95, ry: ry + 0.2, color: c,
    });
  }

  world.scene.add(makeInstancedMesh(
    new THREE.ConeGeometry(1.9, 0.74, 9, 1, true),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, side: THREE.DoubleSide }),
    canopies, { cast: true, receive: false },
  ));
  world.scene.add(makeInstancedMesh(
    new THREE.CylinderGeometry(0.05, 0.06, 2.5, 6),
    new THREE.MeshStandardMaterial({ color: '#c9c2b2', roughness: 0.7 }),
    poles, { cast: true, receive: false },
  ));
  world.scene.add(makeInstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 }),
    towels, { cast: false, receive: true },
  ));
}
