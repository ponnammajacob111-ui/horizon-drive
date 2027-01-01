import * as THREE from 'three';
import {
  LAKE, WORLD, SUN_POS, groundHeight, shoreDistance, lakeDistance, townBoxDistance,
  smoothstep, lerp, clamp, hash2, mulberry32,
} from '../config.js';

export function buildSkyAndLights(world) {
  const scene = world.scene;
  const fogColor = new THREE.Color('#f6d1a3');
  scene.fog = new THREE.FogExp2(fogColor, 0.00074);
  scene.background = fogColor.clone();

  const sunDir = new THREE.Vector3(...SUN_POS).normalize();
  world.sunDir = sunDir;

  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDir },
      uTop: { value: new THREE.Color('#2b78dc') },
      uMid: { value: new THREE.Color('#78b7ef') },
      uHorizon: { value: new THREE.Color('#ffd8a6') },
      uGround: { value: new THREE.Color('#e6b383') },
      uSun: { value: new THREE.Color('#fff2cf') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSun;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.16, h));
        col = mix(col, uTop, smoothstep(0.12, 0.62, h));
        col = mix(col, uGround, smoothstep(0.0, -0.22, h));
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSun * pow(sd, 900.0) * 7.0;
        col += uSun * pow(sd, 42.0) * 0.55;
        col += vec3(1.0, 0.66, 0.36) * pow(sd, 5.0) * 0.16;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3200, 40, 20), skyMat);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  scene.add(sky);
  world.sky = sky;
  world.skyMat = skyMat;

  const hemi = new THREE.HemisphereLight(0xaed4ff, 0x8a6c4c, 0.72);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffd2a0, 2.95);
  sun.castShadow = true;
  const shadowSize = world.quality.mobile ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -72;
  sun.shadow.camera.right = 72;
  sun.shadow.camera.top = 72;
  sun.shadow.camera.bottom = -72;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 380;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.045;
  scene.add(sun);
  scene.add(sun.target);
  world.sun = sun;
  world.sunTarget = sun.target;

  const fill = new THREE.DirectionalLight(0x9cc3ff, 0.24);
  fill.position.set(-80, 60, -70);
  scene.add(fill);
}

export function updateSun(world, x, y, z) {
  world.sunTarget.position.set(x, y, z);
  world.sunTarget.updateMatrixWorld();
  world.sun.position.set(
    x + SUN_POS[0] * 185,
    y + SUN_POS[1] * 185,
    z + SUN_POS[2] * 185,
  );
}

export function buildTerrainMesh(world) {
  const size = WORLD.SIZE;
  const seg = world.quality.mobile ? 150 : 190;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const cSand = new THREE.Color('#ead2a0');
  const cWet = new THREE.Color('#c7a271');
  const cGrassA = new THREE.Color('#8ea64e');
  const cGrassB = new THREE.Color('#6e9445');
  const cGold = new THREE.Color('#b8a75e');
  const cDry = new THREE.Color('#b9aa76');
  const cRock = new THREE.Color('#8d7f71');
  const cSnow = new THREE.Color('#f1f0ec');
  const cFloor = new THREE.Color('#6f6552');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = groundHeight(x, z);
    pos.setY(i, h);

    const s = shoreDistance(x, z);
    const dl = lakeDistance(x, z);
    const tb = townBoxDistance(x, z);
    const n1 = 0.5 + 0.5 * Math.sin(x * 0.045 + 0.7) * Math.cos(z * 0.038 - 0.4);
    const n2 = hash2(Math.floor(x / 19) * 1.3, Math.floor(z / 23) * 0.7);

    if (h < WORLD.SEA_LEVEL + 0.15) {
      tmp.copy(cFloor);
    } else {
      tmp.copy(cGrassA).lerp(cGrassB, n1);
      tmp.lerp(cGold, smoothstep(0.55, 0.95, n2) * 0.45);
      const tmask = 1 - smoothstep(0, 28, tb);
      tmp.lerp(cDry, tmask * 0.7);
      const lakeSand = 1 - smoothstep(LAKE.r * 0.8, LAKE.r * 1.18, dl);
      tmp.lerp(cSand, lakeSand * 0.9);
      const rock = smoothstep(16, 36, h) * 0.85;
      tmp.lerp(cRock, rock);
      const snow = smoothstep(65, 82, h + (n2 - 0.5) * 9);
      tmp.lerp(cSnow, snow);
      const beach = smoothstep(-58, -34, s);
      if (beach > 0) {
        const sandCol = tmpSand.copy(cSand).lerp(cWet, smoothstep(-6, -50, s));
        tmp.lerp(sandCol, beach);
      }
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const detail = world.textures.grassDetail;
  detail.repeat.set(190, 190);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detail,
    roughness: 0.96,
    metalness: 0,
    envMapIntensity: 0.35,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  world.scene.add(mesh);
  world.terrain = mesh;
}

const tmpSand = new THREE.Color();

const WATER_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uWave;
  varying vec3 vWorld;
  void main() {
    vec3 p = position;
    float t = uTime;
    p.y += uWave * (
      0.10 * sin(p.x * 0.06 + p.z * 0.035 + t * 1.0) +
      0.07 * sin(p.z * 0.08 - p.x * 0.02 - t * 1.25) +
      0.035 * sin((p.x + p.z) * 0.17 + t * 1.9)
    );
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uDeep;
  uniform vec3 uMid;
  uniform vec3 uShallow;
  uniform vec3 uSky;
  uniform vec3 uSun;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform vec2 uCenter;
  uniform float uRadius;
  uniform float uMode;
  varying vec3 vWorld;

  void main() {
    vec3 wp = vWorld;
    float t = uTime;
    float openness;
    float edge = 0.0;

    if (uMode < 0.5) {
      float cx = 560.0 + 55.0 * sin(wp.z * 0.0065 + 0.4) + 22.0 * sin(wp.z * 0.02 + 1.0);
      float cz = 560.0 + 50.0 * sin(wp.x * 0.006 + 1.3) + 20.0 * sin(wp.x * 0.017 + 0.2);
      float s = max(wp.x - cx, wp.z - cz);
      openness = smoothstep(0.0, 70.0, s);
      edge = 1.0 - smoothstep(-2.0, 9.0, s);
    } else {
      float rr = length(wp.xz - uCenter) / uRadius;
      openness = smoothstep(0.15, 0.96, rr);
      edge = smoothstep(0.72, 0.95, rr) * (1.0 - smoothstep(0.97, 1.04, rr));
    }

    float dx = 0.65 * cos(wp.x * 0.17 + wp.z * 0.05 + t * 1.15)
             + 0.35 * cos((wp.x + wp.z) * 0.29 - t * 1.7)
             + 0.16 * cos(wp.x * 0.7 - wp.z * 0.42 + t * 2.3);
    float dz = 0.65 * cos(wp.z * 0.19 - wp.x * 0.04 - t * 0.95)
             + 0.35 * cos((wp.x + wp.z) * 0.29 - t * 1.7)
             + 0.16 * cos(wp.z * 0.65 + wp.x * 0.3 + t * 2.1);
    vec3 N = normalize(vec3(-dx * 0.13, 1.0, -dz * 0.13));
    vec3 V = normalize(cameraPosition - wp);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);

    vec3 col = mix(uDeep, uMid, smoothstep(0.0, 0.55, openness));
    col = mix(col, uShallow, smoothstep(0.62, 1.0, openness) * 0.92);
    col = mix(col, uSky, fres * 0.58);

    vec3 H = normalize(V + normalize(uSunDir));
    float ndh = max(dot(N, H), 0.0);
    float spec = pow(ndh, 240.0) * 2.4 + pow(ndh, 26.0) * 0.16;
    col += uSun * spec;

    float band = 0.5 + 0.5 * sin(wp.x * 0.23 + wp.z * 0.19 + t * 1.8);
    float foam = edge * smoothstep(0.3, 0.85, band);
    col = mix(col, vec3(0.95, 0.98, 0.96), foam * 0.62);

    float d = length(cameraPosition - wp);
    float fogF = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
    col = mix(col, uFogColor, fogF);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function makeWaterMaterial(world, opts) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWave: { value: opts.wave },
      uSunDir: { value: world.sunDir },
      uDeep: { value: new THREE.Color(opts.deep) },
      uMid: { value: new THREE.Color(opts.mid) },
      uShallow: { value: new THREE.Color(opts.shallow) },
      uSky: { value: new THREE.Color('#c3e2ff') },
      uSun: { value: new THREE.Color('#fff1cd') },
      uFogColor: { value: new THREE.Color('#f6d1a3') },
      uFogDensity: { value: 0.00074 },
      uCenter: { value: new THREE.Vector2(opts.centerX || 0, opts.centerZ || 0) },
      uRadius: { value: opts.radius || 1 },
      uMode: { value: opts.mode || 0 },
    },
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
  });
}

export function buildWater(world) {
  const scene = world.scene;

  const seaMat = makeWaterMaterial(world, {
    wave: 1.0, deep: '#0c5a82', mid: '#1797b3', shallow: '#7fe4dc', mode: 0,
  });
  const seaGeo = new THREE.PlaneGeometry(5600, 5600, 96, 96);
  seaGeo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.position.y = WORLD.SEA_LEVEL;
  sea.frustumCulled = false;
  scene.add(sea);
  world.sea = sea;
  world.seaMat = seaMat;

  const lakeMat = makeWaterMaterial(world, {
    wave: 0.32, deep: '#0c607f', mid: '#1d93b0', shallow: '#6fd9d3', mode: 1,
    centerX: LAKE.x, centerZ: LAKE.z, radius: LAKE.r * 0.96,
  });
  const lakeGeo = new THREE.CircleGeometry(LAKE.r * 0.96, 64);
  lakeGeo.rotateX(-Math.PI / 2);
  const lake = new THREE.Mesh(lakeGeo, lakeMat);
  lake.position.set(LAKE.x, LAKE.level, LAKE.z);
  scene.add(lake);
  world.lake = lake;
  world.lakeMat = lakeMat;
}

export function buildMountains(world) {
  const scene = world.scene;
  const rng = mulberry32(777);
  const rockMat = new THREE.MeshStandardMaterial({ color: '#8e9db3', roughness: 1, flatShading: true });
  const rockMat2 = new THREE.MeshStandardMaterial({ color: '#7f90a9', roughness: 1, flatShading: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: '#f2f4f7', roughness: 0.9, flatShading: true });
  const group = new THREE.Group();

  const addPeak = (x, z, R, H, i) => {
    const geo = new THREE.ConeGeometry(R, H, 6, 1);
    const m = new THREE.Mesh(geo, i % 2 ? rockMat : rockMat2);
    m.position.set(x, -30 + H / 2, z);
    m.rotation.y = rng() * Math.PI;
    group.add(m);
    if (H > 235) {
      const cap = new THREE.Mesh(new THREE.ConeGeometry(R * 0.24, H * 0.24, 6, 1), snowMat);
      cap.position.set(x, -30 + H - H * 0.12, z);
      cap.rotation.y = m.rotation.y;
      group.add(cap);
    }
  };

  // A longer, lower ring of peaks reads as a distant skyline instead of
  // giant pyramids in the middle of the coast.
  for (let deg = 100, i = 0; deg <= 330; deg += 10, i++) {
    const a = (deg * Math.PI) / 180;
    const r = 1620 + rng() * 420;
    const R = 190 + rng() * 120;
    const H = 150 + rng() * 130;
    addPeak(Math.cos(a) * r, Math.sin(a) * r, R, H, i);
  }
  // Distant islands across the water.
  [[14, 2050, 230, 135], [52, 1920, 210, 120], [76, 2250, 250, 160]].forEach(([deg, r, R, H], i) => {
    const a = (deg * Math.PI) / 180;
    addPeak(Math.cos(a) * r, Math.sin(a) * r, R, H, i + 1);
  });
  group.frustumCulled = false;
  scene.add(group);
  world.mountainGroup = group;
}

export function buildClouds(world) {
  const rng = mulberry32(901);
  const group = new THREE.Group();
  const count = world.quality.mobile ? 12 : 18;
  const clouds = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.SpriteMaterial({
      map: world.textures.cloud,
      transparent: true,
      opacity: 0.72 + rng() * 0.2,
      depthWrite: false,
      fog: false,
      color: 0xfff6e8,
    });
    const sprite = new THREE.Sprite(mat);
    const w = 190 + rng() * 230;
    sprite.scale.set(w, w * (0.34 + rng() * 0.12), 1);
    const x = (rng() - 0.5) * 3000;
    const z = (rng() - 0.5) * 3000;
    const y = 170 + rng() * 190;
    sprite.position.set(x, y, z);
    sprite.renderOrder = -50;
    group.add(sprite);
    clouds.push({ sprite, baseX: x, speed: 2.2 + rng() * 2.4 });
  }
  world.scene.add(group);
  world.cloudGroup = group;
  world.clouds = clouds;
}

export function animateTerrain(world, time, dt, camera) {
  if (world.sky) world.sky.position.copy(camera.position);
  if (world.seaMat) world.seaMat.uniforms.uTime.value = time;
  if (world.lakeMat) world.lakeMat.uniforms.uTime.value = time;
  if (world.clouds) {
    for (const c of world.clouds) {
      let x = c.baseX + time * c.speed + 1700;
      x = (((x % 3400) + 3400) % 3400) - 1700;
      c.sprite.position.x = x;
    }
  }
}
