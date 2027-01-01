import * as THREE from 'three';
import {
  groundHeight, coastX, coastZ, clamp, ROAD_Y, TOWN,
} from '../config.js';

function makeRoadSamples(cfg) {
  const step = 4;
  let xy = [];
  let length = 0;
  let count = 0;
  let n = 0;
  if (cfg.straight) {
    const [x1, z1] = cfg.points[0];
    const [x2, z2] = cfg.points[1];
    length = Math.hypot(x2 - x1, z2 - z1);
    n = Math.max(2, Math.round(length / step));
    count = cfg.closed ? n : n + 1;
    for (let i = 0; i < count; i++) {
      const t = i / n;
      xy.push([x1 + (x2 - x1) * t, z1 + (z2 - z1) * t]);
    }
  } else {
    const curve = new THREE.CatmullRomCurve3(
      cfg.points.map((p) => new THREE.Vector3(p[0], 0, p[1])),
      !!cfg.closed,
      'centripetal',
    );
    length = curve.getLength();
    n = Math.max(8, Math.round(length / step));
    const pts = curve.getSpacedPoints(n);
    count = cfg.closed ? n : n + 1;
    xy = pts.slice(0, count).map((p) => [p.x, p.z]);
  }

  const raw = xy.map((p) => ({ x: p[0], z: p[1] }));
  const samples = raw.map((p, i) => {
    let prev;
    let next;
    if (cfg.closed) {
      prev = raw[(i - 1 + count) % count];
      next = raw[(i + 1) % count];
    } else {
      prev = raw[Math.max(0, i - 1)];
      next = raw[Math.min(count - 1, i + 1)];
    }
    const heading = Math.atan2(next.x - prev.x, next.z - prev.z);
    return { x: p.x, z: p.z, dist: (i * length) / n, heading, index: i };
  });
  return { samples, length, count };
}

function addRoad(world, cfg) {
  const data = makeRoadSamples(cfg);
  const road = {
    id: cfg.id,
    name: cfg.name || cfg.id,
    type: cfg.type || 'asphalt',
    width: cfg.width || 10,
    closed: !!cfg.closed,
    straight: !!cfg.straight,
    samples: data.samples,
    length: data.length,
    count: data.count,
  };
  for (const s of road.samples) {
    s.road = road;
    world.roadSamples.push(s);
  }
  world.roads.push(road);
  world.roadById[road.id] = road;
  return road;
}

export function sampleAt(road, frac) {
  let i;
  if (road.closed) i = Math.floor(frac * road.count);
  else i = Math.round(clamp(frac, 0, 1) * (road.count - 1));
  i = ((i % road.count) + road.count) % road.count;
  return road.samples[i];
}

export function sampleOffset(road, index, delta) {
  let i = index + delta;
  if (road.closed) i = ((i % road.count) + road.count) % road.count;
  else i = clamp(i, 0, road.count - 1);
  return road.samples[i];
}

export function buildRoadData(world) {
  // 1. Winding coastal road: north -> south along the east shore, then west along the south shore.
  const coastPts = [];
  for (let z = -650; z <= 325; z += 65) coastPts.push([coastX(z) - 88, z]);
  coastPts.push([coastX(365) - 92, 365], [coastX(400) - 98, 400], [462, 446], [430, 455]);
  for (let x = 390; x >= -650; x -= 65) coastPts.push([x, coastZ(x) - 88]);
  addRoad(world, { id: 'coast', name: 'Costa Road', type: 'asphalt', width: 11.5, points: coastPts });

  // 2. Autopista loop around the town.
  addRoad(world, {
    id: 'highway',
    name: 'Autopista Sol',
    type: 'highway',
    width: 14,
    closed: true,
    points: [
      [60, -455], [230, -430], [350, -340], [380, -200], [365, -60], [355, 50],
      [315, 160], [240, 255], [110, 325], [-60, 350], [-220, 335], [-360, 240],
      [-445, 105], [-440, -70], [-370, -250], [-250, -380], [-120, -440],
    ],
  });

  // 3. Town grid: four north-south streets and four east-west streets.
  const xs = [-80, 20, 120, 220];
  const zs = [-40, 50, 140, 220];
  xs.forEach((x, i) => {
    addRoad(world, {
      id: `town-x-${i}`, name: 'Solara Street', type: 'asphalt', width: 10.5, straight: true,
      points: [[x, zs[0]], [x, zs[zs.length - 1]]],
    });
  });
  zs.forEach((z, i) => {
    addRoad(world, {
      id: `town-z-${i}`, name: 'Solara Avenue', type: 'asphalt', width: 10.5, straight: true,
      points: [[xs[0], z], [xs[xs.length - 1], z]],
    });
  });

  // 4. Links: town to the beach road, and town to the highway.
  addRoad(world, {
    id: 'coastLink', name: 'Paseo del Mar', type: 'asphalt', width: 11,
    points: [[220, 50], [300, 44], [380, 58], [450, 46], [coastX(50) - 88, 50]],
  });
  addRoad(world, {
    id: 'southLink', name: 'Avenida Sur', type: 'asphalt', width: 10.5,
    points: [[70, 220], [78, 268], [96, 308], [110, 325]],
  });

  // 5. Dirt trails: one loops around the lake to town, one drops to the south beach.
  addRoad(world, {
    id: 'dirtLake', name: 'Ruta del Lago', type: 'dirt', width: 6.2,
    points: [
      [-445, 105], [-405, 132], [-378, 108], [-370, 60], [-352, 5], [-300, -22],
      [-240, -30], [-170, -50], [-100, -40], [-80, -40],
    ],
  });
  addRoad(world, {
    id: 'dirtBeach', name: 'Sendero de Arena', type: 'dirt', width: 6.2,
    points: [[-60, 350], [-46, 392], [-72, 435], [-62, coastZ(-62) - 88]],
  });
}

export function buildFeatureData(world) {
  const coast = world.roadById.coast;
  const highway = world.roadById.highway;

  // Spawn: on Costa Road near z = 120, facing south along the coast.
  const targetX = coastX(120) - 88;
  const targetZ = 120;
  let spawnIdx = 0;
  let best = Infinity;
  coast.samples.forEach((s, i) => {
    const d = (s.x - targetX) ** 2 + (s.z - targetZ) ** 2;
    if (d < best) { best = d; spawnIdx = i; }
  });
  world.spawnIdx = spawnIdx;
  const ss = coast.samples[spawnIdx];
  world.spawn = { x: ss.x, z: ss.z, heading: ss.heading };

  const off = (road, d) => sampleOffset(road, spawnIdx, d);
  const cpOf = (s) => ({ x: s.x, z: s.z, heading: s.heading });

  // ---- Race events -------------------------------------------------------
  const sprintStart = off(coast, 22);
  const sprintCps = [36, 62, 88, 114, 140, 168].map((d) => cpOf(off(coast, 22 + d)));

  const hCount = highway.count;
  const hStartIdx = Math.round(0.035 * hCount);
  const hStart = highway.samples[hStartIdx];
  const hCps = [];
  for (let k = 1; k <= 7; k++) {
    hCps.push(cpOf(sampleAt(highway, hStartIdx / hCount + k / 8)));
  }
  hCps.push(cpOf(hStart)); // finish line back at the start

  const townRoute = [
    [-80, -28], [-22, -40], [80, -40], [172, -40], [220, -30], [220, 80],
    [220, 172], [155, 220], [60, 220], [-25, 220], [-80, 172], [-80, 92], [-80, 30],
  ];
  const townCps = townRoute.map(([x, z], i) => {
    const prev = i === 0 ? [-80, 30] : townRoute[i - 1];
    const dx = x - prev[0];
    const dz = z - prev[1];
    return { x, z, heading: Math.atan2(dx, dz) };
  });

  world.eventDefs = [
    {
      id: 'costaSprint',
      name: 'Costa Sprint',
      tag: 'SPRINT · 6 CHECKPOINTS',
      blurb: 'Flat-out along the coast road. Ocean on one side, golden cliffs on the other.',
      color: '#ffb347',
      start: cpOf(sprintStart),
      checkpoints: sprintCps,
      radius: 10.5,
    },
    {
      id: 'autopistaCircuit',
      name: 'Autopista Circuit',
      tag: 'CIRCUIT · 1 LAP · 8 CHECKPOINTS',
      blurb: 'A fast sweep around the Autopista Sol ring road.',
      color: '#3fe0cf',
      start: cpOf(hStart),
      checkpoints: hCps,
      radius: 12,
    },
    {
      id: 'townGp',
      name: 'Solara Town GP',
      tag: 'STREET CIRCUIT · 1 LAP · 13 CHECKPOINTS',
      blurb: 'Tight corners around the plaza. Brake late, power out early.',
      color: '#ff6b8a',
      start: { x: -80, z: 30, heading: Math.PI },
      checkpoints: townCps,
      radius: 8.6,
    },
  ];

  // ---- Speed traps and the average-speed zone ---------------------------
  const trapC = off(coast, 34);
  const trapH = sampleAt(highway, 0.26);
  world.trapDefs = [
    {
      id: 'coastRadar', name: 'COAST RADAR', sub: 'SPEED TRAP · COAST ROAD',
      x: trapC.x, z: trapC.z, heading: trapC.heading, width: coast.width,
    },
    {
      id: 'autopistaRadar', name: 'AUTOPISTA RADAR', sub: 'SPEED TRAP · AUTOPISTA SOL',
      x: trapH.x, z: trapH.z, heading: trapH.heading, width: highway.width,
    },
  ];

  const zoneStart = off(coast, 124);
  const zoneEnd = off(coast, 166);
  world.zoneDef = {
    id: 'costaZone',
    name: 'COSTA SPEED ZONE',
    start: { x: zoneStart.x, z: zoneStart.z, heading: zoneStart.heading },
    end: { x: zoneEnd.x, z: zoneEnd.z, heading: zoneEnd.heading },
    length: Math.max(1, zoneEnd.dist - zoneStart.dist),
    width: coast.width,
  };

  // ---- 24 smashable boards ----------------------------------------------
  const boards = [];
  const addBoard = (road, s, lateral) => {
    const h = s.heading;
    const lx = Math.cos(h);
    const lz = -Math.sin(h);
    const x = s.x + lx * lateral;
    const z = s.z + lz * lateral;
    const on = Math.abs(lateral) <= road.width / 2 - 0.2;
    const base = groundHeight(x, z) + (on ? ROAD_Y : 0);
    boards.push({
      id: `board-${String(boards.length + 1).padStart(2, '0')}`,
      x, z, y: base + 1.3, baseY: base, roadId: road.id,
      colorA: boards.length % 2 === 0 ? '#1fe5d3' : '#ffd447',
    });
  };
  const addBoardAbs = (x, z) => {
    const base = groundHeight(x, z) + ROAD_Y;
    boards.push({
      id: `board-${String(boards.length + 1).padStart(2, '0')}`,
      x, z, y: base + 1.3, baseY: base, roadId: 'town',
      colorA: boards.length % 2 === 0 ? '#ffd447' : '#1fe5d3',
    });
  };

  [10, 30, 52, 76, 100, 124, 150, -22, -55].forEach((d, i) => {
    addBoard(coast, off(coast, d), [-2.6, 2.2, 0, -1.8, 2.5, 0, -2.2, -1.7, 2.0][i]);
  });
  const link = world.roadById.coastLink;
  [[0.2, 1.6], [0.5, -1.8], [0.8, 0.6]].forEach(([f, lat]) => addBoard(link, sampleAt(link, f), lat));
  [[0.1, 3.2], [0.33, -3.4], [0.56, 2.8], [0.82, -2.6]].forEach(([f, lat]) => addBoard(highway, sampleAt(highway, f), lat));
  [[-80, 105], [20, 8], [120, 186], [165, -40]].forEach(([x, z]) => addBoardAbs(x, z));
  const dirtLake = world.roadById.dirtLake;
  [[0.18, 0.6], [0.45, -0.9], [0.72, 0.5]].forEach(([f, lat]) => addBoard(dirtLake, sampleAt(dirtLake, f), lat));
  const dirtBeach = world.roadById.dirtBeach;
  addBoard(dirtBeach, sampleAt(dirtBeach, 0.5), 0.4);
  world.boardDefs = boards;
}
