import * as THREE from 'three';
import { groundHeight, ROAD_Y } from '../config.js';

function pushMarkQuad(P, N, a, b, c, d) {
  // A = right start, B = left start, C = right end, D = left end (normal points up).
  const tri = [a, c, b, b, c, d];
  for (const p of tri) {
    P.push(p[0], p[1], p[2]);
    N.push(0, 1, 0);
  }
}

function markRibbon(road, lateral, halfW, yOff, P, N, skip) {
  const count = road.count;
  const segs = road.closed ? count : count - 1;
  for (let i = 0; i < segs; i++) {
    if (skip && skip(i)) continue;
    const j = road.closed ? (i + 1) % count : i + 1;
    const s0 = road.samples[i];
    const s1 = road.samples[j];
    const sx0 = Math.cos(s0.heading);
    const sz0 = -Math.sin(s0.heading);
    const sx1 = Math.cos(s1.heading);
    const sz1 = -Math.sin(s1.heading);
    const latL = lateral - halfW;
    const latR = lateral + halfW;
    const ax = s0.x + sx0 * latL;
    const az = s0.z + sz0 * latL;
    const bx = s0.x + sx0 * latR;
    const bz = s0.z + sz0 * latR;
    const cx = s1.x + sx1 * latL;
    const cz = s1.z + sz1 * latL;
    const dx = s1.x + sx1 * latR;
    const dz = s1.z + sz1 * latR;
    pushMarkQuad(
      P, N,
      [ax, groundHeight(ax, az) + ROAD_Y + yOff, az],
      [bx, groundHeight(bx, bz) + ROAD_Y + yOff, bz],
      [cx, groundHeight(cx, cz) + ROAD_Y + yOff, cz],
      [dx, groundHeight(dx, dz) + ROAD_Y + yOff, dz],
    );
  }
}

export function buildRoadMeshes(world) {
  const scene = world.scene;
  const surfaces = {
    asphalt: { P: [], U: [], I: [] },
    dirt: { P: [], U: [], I: [] },
  };

  const addSurface = (road, target) => {
    const rings = road.count + (road.closed ? 1 : 0);
    const base = target.P.length / 3;
    // Several strips across the width so the ribbon follows the ground instead
    // of cutting a flat chord that the terrain can poke through.
    const strips = 4;
    for (let r = 0; r < rings; r++) {
      const s = road.samples[r % road.count];
      const sx = Math.cos(s.heading);
      const sz = -Math.sin(s.heading);
      for (let j = 0; j <= strips; j++) {
        // Left (+1) to right (-1) so the ribbon keeps its upward winding.
        const t = 1 - (j / strips) * 2;
        const x = s.x + sx * (road.width / 2) * t;
        const z = s.z + sz * (road.width / 2) * t;
        target.P.push(x, groundHeight(x, z) + ROAD_Y, z);
        target.U.push(j / strips, (s.dist + (r === road.count ? road.length : 0)) / 7);
      }
    }
    const row = strips + 1;
    for (let r = 0; r < rings - 1; r++) {
      for (let j = 0; j < strips; j++) {
        const a = base + r * row + j;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        target.I.push(a, b, c, b, d, c);
      }
    }
  };

  for (const road of world.roads) {
    const target = road.type === 'dirt' ? surfaces.dirt : surfaces.asphalt;
    addSurface(road, target);
  }

  const makeSurfaceMesh = (target, map, roughness) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(target.P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(target.U, 2));
    geo.setIndex(target.I);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map,
      color: '#ffffff',
      roughness,
      metalness: 0.02,
      envMapIntensity: 0.35,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  world.asphaltMesh = makeSurfaceMesh(surfaces.asphalt, world.textures.asphalt, 0.86);
  world.dirtMesh = makeSurfaceMesh(surfaces.dirt, world.textures.dirt, 0.98);

  // Markings: merged into one warm-white mesh and one gold mesh.
  const white = { P: [], N: [] };
  const gold = { P: [], N: [] };
  for (const road of world.roads) {
    if (road.type === 'dirt') continue;
    const edge = road.width / 2 - 0.55;
    markRibbon(road, edge, 0.065, 0.018, white.P, white.N);
    markRibbon(road, -edge, 0.065, 0.018, white.P, white.N);
    if (road.type === 'highway') {
      markRibbon(road, 0.16, 0.05, 0.02, gold.P, gold.N);
      markRibbon(road, -0.16, 0.05, 0.02, gold.P, gold.N);
    } else if (road.id === 'coast' || road.id === 'coastLink' || road.id === 'southLink') {
      markRibbon(road, 0, 0.08, 0.02, white.P, white.N, (i) => i % 4 >= 2);
    } else if (road.id.startsWith('town-')) {
      markRibbon(road, 0, 0.075, 0.02, white.P, white.N, (i) => i % 3 >= 2);
    }
  }

  const makeMarkMesh = (P, N, color) => {
    if (!P.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.72,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      envMapIntensity: 0.3,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  world.whiteMarks = makeMarkMesh(white.P, white.N, '#f4ecd9');
  world.goldMarks = makeMarkMesh(gold.P, gold.N, '#ffd166');
}
