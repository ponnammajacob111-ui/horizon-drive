import * as THREE from 'three';
import { TAU } from './config.js';

// Loft a closed ring of points along Z and make sure normals face outward.
function createLoft(sections, ringFn) {
  const pos = [];
  const idx = [];
  const ringLen = ringFn(sections[0]).length;
  for (const sec of sections) {
    for (const [x, y] of ringFn(sec)) pos.push(x, y, sec.z);
  }
  for (let s = 0; s < sections.length - 1; s++) {
    for (let j = 0; j < ringLen; j++) {
      const a = s * ringLen + j;
      const b = s * ringLen + ((j + 1) % ringLen);
      const c = a + ringLen;
      const d = b + ringLen;
      idx.push(a, c, b, b, c, d);
    }
  }
  const avg = (ring) => {
    let x = 0;
    let y = 0;
    for (const p of ring) { x += p[0]; y += p[1]; }
    return [x / ring.length, y / ring.length];
  };
  const r0 = ringFn(sections[0]);
  const r1 = ringFn(sections[sections.length - 1]);
  const c0 = avg(r0);
  const c1 = avg(r1);
  const base0 = 0;
  const base1 = (sections.length - 1) * ringLen;
  const rearC = pos.length / 3;
  pos.push(c0[0], c0[1], sections[0].z);
  for (let j = 0; j < ringLen; j++) idx.push(rearC, base0 + j, base0 + ((j + 1) % ringLen));
  const frontC = pos.length / 3;
  pos.push(c1[0], c1[1], sections[sections.length - 1].z);
  for (let j = 0; j < ringLen; j++) idx.push(frontC, base1 + ((j + 1) % ringLen), base1 + j);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const p = g.attributes.position;
  let sum = 0;
  for (let i = 0; i < p.count; i++) {
    sum += n.getX(i) * p.getX(i) + n.getY(i) * (p.getY(i) - 0.7) + n.getZ(i) * p.getZ(i);
  }
  if (sum < 0) {
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = t;
    }
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

function bodyRing(sec) {
  const { w, b, t } = sec;
  const tr = sec.tr ?? 0.82;
  const sh = sec.sh ?? 0.84;
  const h = t - b;
  return [
    [0, b], [w * 0.55, b], [w * 0.88, b + h * 0.08], [w, b + h * 0.3], [w, b + h * 0.62],
    [w * sh, b + h * 0.86], [w * tr, t], [0, t + 0.02], [-w * tr, t], [-w * sh, b + h * 0.86],
    [-w, b + h * 0.62], [-w, b + h * 0.3], [-w * 0.88, b + h * 0.08], [-w * 0.55, b],
  ];
}

function stripRing(sec) {
  const { dx = 0, y, hw = 0.07, th = 0.02 } = sec;
  return [[dx - hw, y], [dx + hw, y], [dx + hw, y + th], [dx - hw, y + th]];
}

function addMesh(parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function buildWheel(mats, side, front) {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  pivot.add(spin);
  const R = 0.365;
  const width = front ? 0.27 : 0.31;

  const tireGeo = new THREE.CylinderGeometry(R, R, width, 24, 1, false).rotateZ(Math.PI / 2);
  addMesh(spin, tireGeo, mats.rubber, 0, 0, 0);

  const faceX = side * (width / 2 + 0.006);
  addMesh(spin, new THREE.TorusGeometry(0.245, 0.036, 8, 24).rotateY(Math.PI / 2), mats.rim, faceX, 0, 0);
  addMesh(spin, new THREE.CylinderGeometry(0.21, 0.21, 0.035, 20).rotateZ(Math.PI / 2), mats.brake, side * (width / 2 - 0.045), 0, 0);

  const spokeGeo = new THREE.BoxGeometry(0.036, 0.075, 0.44);
  for (let k = 0; k < 5; k++) {
    const spoke = addMesh(spin, spokeGeo, mats.rim, faceX + side * 0.012, 0, 0, (k / 5) * TAU);
    spoke.castShadow = false;
  }
  addMesh(spin, new THREE.CylinderGeometry(0.072, 0.072, 0.055, 12).rotateZ(Math.PI / 2), mats.paint, faceX + side * 0.035, 0, 0);

  // Brake caliper stays with the upright instead of spinning.
  addMesh(pivot, new THREE.BoxGeometry(0.07, 0.15, 0.11), mats.caliper, side * (width / 2 - 0.055), 0.08, -0.15);

  return { pivot, spin, front, side, radius: R };
}

export function buildCarModel() {
  const root = new THREE.Group();
  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  const mats = {
    paint: new THREE.MeshPhysicalMaterial({
      color: '#ff4d0a', metalness: 0.35, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 0.75,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#0b1720', metalness: 0.62, roughness: 0.07, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.25,
    }),
    carbon: new THREE.MeshStandardMaterial({ color: '#14161a', metalness: 0.35, roughness: 0.45, envMapIntensity: 0.6 }),
    ivory: new THREE.MeshStandardMaterial({ color: '#fff3df', roughness: 0.35, metalness: 0.2, envMapIntensity: 0.8 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#d6dbe0', metalness: 0.95, roughness: 0.18, envMapIntensity: 1.2 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#111214', roughness: 0.95 }),
    rim: new THREE.MeshStandardMaterial({ color: '#cfd4da', metalness: 0.9, roughness: 0.22, envMapIntensity: 1.15 }),
    brake: new THREE.MeshStandardMaterial({ color: '#26292d', metalness: 0.5, roughness: 0.6 }),
    caliper: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.4, metalness: 0.3 }),
    head: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff2d2', emissiveIntensity: 3.6, roughness: 0.25 }),
    tail: new THREE.MeshStandardMaterial({ color: '#e0180f', emissive: '#ff1a0c', emissiveIntensity: 2.2, roughness: 0.3 }),
  };

  // ---- Sculpted body and glass canopy --------------------------------------
  const body = createLoft([
    { z: -2.22, w: 0.76, b: 0.40, t: 0.78, tr: 0.82, sh: 0.8 },
    { z: -2.05, w: 0.93, b: 0.32, t: 0.88, tr: 0.84, sh: 0.82 },
    { z: -1.45, w: 1.0, b: 0.27, t: 0.92, tr: 0.84, sh: 0.84 },
    { z: -0.65, w: 0.96, b: 0.25, t: 0.84, tr: 0.82, sh: 0.84 },
    { z: 0.15, w: 0.93, b: 0.25, t: 0.78, tr: 0.84, sh: 0.84 },
    { z: 0.95, w: 0.97, b: 0.26, t: 0.76, tr: 0.82, sh: 0.84 },
    { z: 1.65, w: 0.94, b: 0.28, t: 0.68, tr: 0.80, sh: 0.82 },
    { z: 2.05, w: 0.86, b: 0.33, t: 0.58, tr: 0.78, sh: 0.78 },
    { z: 2.24, w: 0.66, b: 0.38, t: 0.50, tr: 0.78, sh: 0.78 },
  ], bodyRing);
  addMesh(bodyRig, body, mats.paint, 0, 0, 0);

  const glass = createLoft([
    { z: -1.28, w: 0.45, b: 0.78, t: 0.90, tr: 0.6, sh: 0.88 },
    { z: -0.85, w: 0.66, b: 0.76, t: 1.17, tr: 0.6, sh: 0.86 },
    { z: -0.25, w: 0.69, b: 0.75, t: 1.27, tr: 0.6, sh: 0.86 },
    { z: 0.30, w: 0.67, b: 0.72, t: 1.22, tr: 0.6, sh: 0.86 },
    { z: 0.78, w: 0.56, b: 0.69, t: 1.00, tr: 0.6, sh: 0.86 },
    { z: 1.02, w: 0.42, b: 0.67, t: 0.80, tr: 0.7, sh: 0.86 },
  ], bodyRing);
  addMesh(bodyRig, glass, mats.glass, 0, 0, 0);

  const roof = createLoft([
    { z: -0.86, w: 0.44, b: 1.16, t: 1.20, tr: 0.7, sh: 0.95 },
    { z: -0.55, w: 0.55, b: 1.235, t: 1.28, tr: 0.7, sh: 0.95 },
    { z: -0.15, w: 0.56, b: 1.265, t: 1.31, tr: 0.7, sh: 0.95 },
    { z: 0.20, w: 0.50, b: 1.22, t: 1.27, tr: 0.7, sh: 0.95 },
    { z: 0.50, w: 0.37, b: 1.14, t: 1.18, tr: 0.7, sh: 0.95 },
  ], bodyRing);
  addMesh(bodyRig, roof, mats.paint, 0, 0, 0);

  // Twin ivory stripes over the roof, hood and rear deck.
  for (const dx of [-0.15, 0.15]) {
    const roofStrip = createLoft([
      { z: -0.9, y: 1.212, dx }, { z: -0.55, y: 1.296, dx }, { z: -0.15, y: 1.326, dx },
      { z: 0.2, y: 1.284, dx }, { z: 0.5, y: 1.19, dx },
    ], stripRing);
    addMesh(bodyRig, roofStrip, mats.ivory, 0, 0, 0);
    addMesh(bodyRig, new THREE.BoxGeometry(0.14, 0.02, 1.02), mats.ivory, dx, 0.69, 1.52, 0.165, 0, 0);
    addMesh(bodyRig, new THREE.BoxGeometry(0.14, 0.02, 0.5), mats.ivory, dx, 0.922, -1.63, 0.065, 0, 0);
  }

  // ---- Aero, bumpers and trim ----------------------------------------------
  addMesh(bodyRig, new THREE.BoxGeometry(1.55, 0.2, 3.7), mats.carbon, 0, 0.24, -0.05);
  addMesh(bodyRig, new THREE.BoxGeometry(1.78, 0.075, 0.55), mats.carbon, 0, 0.185, 2.02);
  addMesh(bodyRig, new THREE.BoxGeometry(0.3, 0.045, 0.42), mats.carbon, 0.92, 0.275, 1.95, 0, 0.16, 0);
  addMesh(bodyRig, new THREE.BoxGeometry(0.3, 0.045, 0.42), mats.carbon, -0.92, 0.275, 1.95, 0, -0.16, 0);
  addMesh(bodyRig, new THREE.BoxGeometry(0.09, 0.13, 2.1), mats.carbon, 0.958, 0.225, 0);
  addMesh(bodyRig, new THREE.BoxGeometry(0.09, 0.13, 2.1), mats.carbon, -0.958, 0.225, 0);
  addMesh(bodyRig, new THREE.BoxGeometry(1.55, 0.12, 0.32), mats.carbon, 0, 0.26, -2.16);
  for (const x of [-0.52, -0.17, 0.17, 0.52]) {
    addMesh(bodyRig, new THREE.BoxGeometry(0.035, 0.19, 0.36), mats.carbon, x, 0.205, -2.2);
  }
  addMesh(bodyRig, new THREE.BoxGeometry(0.95, 0.1, 0.07), mats.carbon, 0, 0.355, 2.2);
  addMesh(bodyRig, new THREE.BoxGeometry(0.27, 0.13, 0.07), mats.carbon, 0.64, 0.37, 2.105, 0, 0.42, 0);
  addMesh(bodyRig, new THREE.BoxGeometry(0.27, 0.13, 0.07), mats.carbon, -0.64, 0.37, 2.105, 0, -0.42, 0);
  for (const x of [-0.43, 0.43]) {
    addMesh(bodyRig, new THREE.BoxGeometry(0.26, 0.024, 0.34), mats.carbon, x, 0.676, 1.47, 0.165, 0, 0);
  }

  // Rear wing.
  addMesh(bodyRig, new THREE.BoxGeometry(0.06, 0.3, 0.16), mats.carbon, 0.6, 1.04, -1.98);
  addMesh(bodyRig, new THREE.BoxGeometry(0.06, 0.3, 0.16), mats.carbon, -0.6, 1.04, -1.98);
  addMesh(bodyRig, new THREE.BoxGeometry(1.72, 0.06, 0.4), mats.paint, 0, 1.22, -2.02, -0.1, 0, 0);
  addMesh(bodyRig, new THREE.BoxGeometry(0.045, 0.23, 0.48), mats.carbon, 0.87, 1.2, -2.02);
  addMesh(bodyRig, new THREE.BoxGeometry(0.045, 0.23, 0.48), mats.carbon, -0.87, 1.2, -2.02);

  // Mirrors.
  for (const s of [-1, 1]) {
    addMesh(bodyRig, new THREE.BoxGeometry(0.17, 0.035, 0.07), mats.carbon, s * 0.86, 0.87, 0.58);
    addMesh(bodyRig, new THREE.BoxGeometry(0.22, 0.11, 0.15), mats.paint, s * 0.99, 0.925, 0.58, 0, -s * 0.15, 0);
    addMesh(bodyRig, new THREE.BoxGeometry(0.16, 0.075, 0.02), mats.glass, s * 0.99, 0.925, 0.505, 0, -s * 0.15, 0);
  }

  // Lights, exhausts and badge.
  for (const s of [-1, 1]) {
    addMesh(bodyRig, new THREE.BoxGeometry(0.37, 0.055, 0.085), mats.head, s * 0.55, 0.57, 2.0, 0, s * 0.36, 0);
    addMesh(bodyRig, new THREE.BoxGeometry(0.24, 0.03, 0.07), mats.head, s * 0.72, 0.47, 1.91, 0, s * 0.55, 0);
  }
  addMesh(bodyRig, new THREE.BoxGeometry(1.36, 0.17, 0.06), mats.carbon, 0, 0.69, -2.225);
  addMesh(bodyRig, new THREE.BoxGeometry(1.34, 0.05, 0.05), mats.tail, 0, 0.72, -2.26);
  addMesh(bodyRig, new THREE.BoxGeometry(0.07, 0.2, 0.05), mats.tail, 0.67, 0.725, -2.225);
  addMesh(bodyRig, new THREE.BoxGeometry(0.07, 0.2, 0.05), mats.tail, -0.67, 0.725, -2.225);
  addMesh(bodyRig, new THREE.BoxGeometry(0.48, 0.12, 0.03), mats.ivory, 0, 0.5, -2.232);
  for (const s of [-1, 1]) {
    const ex = new THREE.CylinderGeometry(0.07, 0.085, 0.24, 12).rotateX(Math.PI / 2);
    addMesh(bodyRig, ex, mats.chrome, s * 0.25, 0.31, -2.27);
  }
  addMesh(bodyRig, new THREE.OctahedronGeometry(0.065), mats.chrome, 0, 0.53, 2.225, 0, 0, 0).scale.set(0.8, 0.8, 0.35);

  // Fender flares around each wheel.
  const flareGeo = new THREE.TorusGeometry(0.448, 0.055, 6, 16, Math.PI).rotateY(Math.PI / 2);
  for (const z of [1.38, -1.38]) {
    for (const x of [0.94, -0.94]) addMesh(bodyRig, flareGeo, mats.paint, x, 0.37, z);
  }

  // ---- Wheels ---------------------------------------------------------------
  const wheels = [];
  for (const [x, z, front] of [[0.88, 1.38, true], [-0.88, 1.38, true], [0.88, -1.38, false], [-0.88, -1.38, false]]) {
    const w = buildWheel(mats, Math.sign(x), front);
    w.pivot.position.set(x, 0.365, z);
    root.add(w.pivot);
    wheels.push(w);
  }

  root.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
  return { root, bodyRig, wheels, mats };
}
