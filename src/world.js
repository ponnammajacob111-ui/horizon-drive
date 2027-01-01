import * as THREE from 'three';
import {
  groundHeight, shoreDistance, lakeDistance, ROAD_Y, WORLD, LAKE, clamp,
} from './config.js';
import { buildRoadData, buildFeatureData, sampleAt, sampleOffset } from './world/roads.js';
import { makeTextures } from './world/textures.js';
import {
  buildSkyAndLights, buildTerrainMesh, buildWater, buildMountains, buildClouds,
  animateTerrain, updateSun,
} from './world/terrain.js';
import { buildRoadMeshes } from './world/roadmesh.js';
import { buildGuardrails, buildTown, buildLighthouse, buildBeach } from './world/town.js';
import { buildGates } from './world/gates.js';
import { buildVegetation } from './world/vegetation.js';
import { buildMinimap } from './world/minimap.js';

export class World {
  constructor(scene, renderer, quality = { mobile: false }) {
    this.scene = scene;
    this.renderer = renderer;
    this.quality = quality;
    this.roads = [];
    this.roadById = {};
    this.roadSamples = [];
    this.boxColliders = [];
    this.circleColliders = new Map();
    this.cellSize = 24;
    this.buildingDefs = [];
    this.extraPalms = [];
    this.gates = {};

    this.textures = makeTextures(renderer);
    buildRoadData(this);
    buildFeatureData(this);

    buildSkyAndLights(this);
    buildTerrainMesh(this);
    buildWater(this);
    buildRoadMeshes(this);
    buildGuardrails(this);
    buildTown(this);
    buildLighthouse(this);
    buildBeach(this);
    buildGates(this);
    buildVegetation(this);
    buildMountains(this);
    buildClouds(this);
    buildMinimap(this);

    if (!this.quality.safe) {
      this.scene.environment = this.buildEnvironment();
      this.scene.environmentIntensity = 0.72;
    }
  }

  addBoxCollider(minX, maxX, minZ, maxZ) {
    this.boxColliders.push({ minX, maxX, minZ, maxZ });
  }

  addCircleCollider(x, z, r) {
    const cs = this.cellSize;
    const ix0 = Math.floor((x - r) / cs);
    const ix1 = Math.floor((x + r) / cs);
    const iz0 = Math.floor((z - r) / cs);
    const iz1 = Math.floor((z + r) / cs);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const key = `${ix},${iz}`;
        let list = this.circleColliders.get(key);
        if (!list) {
          list = [];
          this.circleColliders.set(key, list);
        }
        list.push({ x, z, r });
      }
    }
  }

  nearestSample(x, z) {
    let best = Infinity;
    let sample = null;
    let index = 0;
    const arr = this.roadSamples;
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      const dx = s.x - x;
      const dz = s.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) {
        best = d2;
        sample = s;
        index = s.index;
      }
    }
    return { sample, road: sample.road, dist: Math.sqrt(best), index };
  }

  classifyOffroad(x, z) {
    const s = shoreDistance(x, z);
    if (s > -50) return 'sand';
    if (lakeDistance(x, z) < LAKE.r * 1.20) return 'sand';
    return 'grass';
  }

  surfaceAt(x, z) {
    const n = this.nearestSample(x, z);
    const onRoad = n.dist <= n.road.width / 2 + 0.35;
    const type = onRoad ? (n.road.type === 'dirt' ? 'dirt' : 'asphalt') : this.classifyOffroad(x, z);
    return { onRoad, type, road: n.road, dist: n.dist, sample: n.sample };
  }

  resetPoint(x, z) {
    const n = this.nearestSample(x, z);
    const s = n.sample;
    return { x: s.x, z: s.z, heading: s.heading };
  }

  // Push the car out of water, buildings, trees, rocks and map bounds.
  // Returns how hard it hit (m/s) plus a few event flags for HUD messages.
  resolveCarCollisions(pos, vel, heading) {
    const result = { impact: 0, hit: false, boundary: false, water: false, lake: false };
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const offsets = [1.25, -1.25];
    const r = 1.02;
    const cs = this.cellSize;
    const boxes = this.boxColliders;

    for (let pass = 0; pass < 2; pass++) {
      for (const off of offsets) {
        let px = pos.x + fx * off;
        let pz = pos.z + fz * off;
        let movedX = 0;
        let movedZ = 0;

        for (let bi = 0; bi < boxes.length; bi++) {
          const b = boxes[bi];
          const cx = clamp(px, b.minX, b.maxX);
          const cz = clamp(pz, b.minZ, b.maxZ);
          const dx = px - cx;
          const dz = pz - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          let nx;
          let nz;
          let push;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            nx = dx / d;
            nz = dz / d;
            push = r - d;
          } else {
            const left = px - b.minX;
            const right = b.maxX - px;
            const top = pz - b.minZ;
            const bottom = b.maxZ - pz;
            const mn = Math.min(left, right, top, bottom);
            if (mn === left) { nx = -1; nz = 0; push = left + r; }
            else if (mn === right) { nx = 1; nz = 0; push = right + r; }
            else if (mn === top) { nx = 0; nz = -1; push = top + r; }
            else { nx = 0; nz = 1; push = bottom + r; }
          }
          px += nx * push;
          pz += nz * push;
          movedX += nx * push;
          movedZ += nz * push;
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) {
            vel.x -= nx * vn * 1.16;
            vel.z -= nz * vn * 1.16;
            result.impact = Math.max(result.impact, -vn);
            result.hit = true;
          }
        }

        const gx = Math.floor(px / cs);
        const gz = Math.floor(pz / cs);
        for (let ix = gx - 1; ix <= gx + 1; ix++) {
          for (let iz = gz - 1; iz <= gz + 1; iz++) {
            const list = this.circleColliders.get(`${ix},${iz}`);
            if (!list) continue;
            for (let ci = 0; ci < list.length; ci++) {
              const c = list[ci];
              const dx = px - c.x;
              const dz = pz - c.z;
              const rs = r + c.r;
              const d2 = dx * dx + dz * dz;
              if (d2 >= rs * rs) continue;
              let nx;
              let nz;
              let push;
              if (d2 > 1e-8) {
                const d = Math.sqrt(d2);
                nx = dx / d;
                nz = dz / d;
                push = rs - d;
              } else {
                nx = 1;
                nz = 0;
                push = rs;
              }
              px += nx * push;
              pz += nz * push;
              movedX += nx * push;
              movedZ += nz * push;
              const vn = vel.x * nx + vel.z * nz;
              if (vn < 0) {
                vel.x -= nx * vn * 1.16;
                vel.z -= nz * vn * 1.16;
                result.impact = Math.max(result.impact, -vn);
                result.hit = true;
              }
            }
          }
        }

        if (movedX !== 0 || movedZ !== 0) {
          pos.x += movedX;
          pos.z += movedZ;
        }
      }
    }

    // World bounds.
    const B = WORLD.BOUND;
    if (pos.x < -B || pos.x > B) {
      const sgn = pos.x < -B ? -1 : 1;
      pos.x = sgn * B;
      if (vel.x * sgn > 0) {
        result.impact = Math.max(result.impact, Math.abs(vel.x));
        vel.x *= -0.2;
      }
      result.boundary = true;
    }
    if (pos.z < -B || pos.z > B) {
      const sgn = pos.z < -B ? -1 : 1;
      pos.z = sgn * B;
      if (vel.z * sgn > 0) {
        result.impact = Math.max(result.impact, Math.abs(vel.z));
        vel.z *= -0.2;
      }
      result.boundary = true;
    }

    // The sea: stop at the wet sand line.
    const sea = shoreDistance(pos.x, pos.z);
    if (sea > -2.6) {
      const gx = shoreDistance(pos.x + 0.5, pos.z) - shoreDistance(pos.x - 0.5, pos.z);
      const gz = shoreDistance(pos.x, pos.z + 0.5) - shoreDistance(pos.x, pos.z - 0.5);
      const gl = Math.hypot(gx, gz) || 1;
      const nx = gx / gl;
      const nz = gz / gl;
      const need = sea + 2.6;
      pos.x -= nx * need;
      pos.z -= nz * need;
      const vn = vel.x * nx + vel.z * nz;
      if (vn > 0) {
        vel.x -= nx * vn * 1.1;
        vel.z -= nz * vn * 1.1;
        result.impact = Math.max(result.impact, vn);
      }
      result.water = true;
    }

    // The lake: stop in the shallows.
    if (Math.abs(pos.x - LAKE.x) < LAKE.r + 6 && Math.abs(pos.z - LAKE.z) < LAKE.r + 6) {
      const dl = Math.hypot(pos.x - LAKE.x, pos.z - LAKE.z);
      if (dl < LAKE.r) {
        const h = groundHeight(pos.x, pos.z);
        if (h < LAKE.level - 0.26) {
          const nx = dl > 0.001 ? (pos.x - LAKE.x) / dl : 1;
          const nz = dl > 0.001 ? (pos.z - LAKE.z) / dl : 0;
          for (let k = 0; k < 40; k++) {
            pos.x += nx * 0.55;
            pos.z += nz * 0.55;
            if (groundHeight(pos.x, pos.z) > LAKE.level - 0.18) break;
          }
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) {
            vel.x -= nx * vn * 1.05;
            vel.z -= nz * vn * 1.05;
            result.impact = Math.max(result.impact, -vn);
          }
          result.lake = true;
          result.water = true;
        }
      }
    }

    return result;
  }

  buildEnvironment() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#3a86e0');
    g.addColorStop(0.36, '#84bdf1');
    g.addColorStop(0.48, '#ffdcae');
    g.addColorStop(0.53, '#f1b780');
    g.addColorStop(0.62, '#3a8ea6');
    g.addColorStop(1, '#155a78');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    const sg = ctx.createRadialGradient(300, 100, 0, 300, 100, 70);
    sg.addColorStop(0, 'rgba(255,246,220,1)');
    sg.addColorStop(0.25, 'rgba(255,224,170,0.8)');
    sg.addColorStop(1, 'rgba(255,214,160,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, 512, 256);

    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromEquirectangular(tex).texture;
    tex.dispose();
    pmrem.dispose();
    return env;
  }

  animate(time, dt, camera, focus) {
    animateTerrain(this, time, dt, camera);
    if (focus) updateSun(this, focus.x, focus.y, focus.z);
  }
}

export { sampleAt, sampleOffset };
