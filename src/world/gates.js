import * as THREE from 'three';
import { groundHeight } from '../config.js';
import { signTexture } from './textures.js';

function buildGate(world, def, title, sub, accent, bgA, bgB) {
  const group = new THREE.Group();
  const gy = groundHeight(def.x, def.z);
  group.position.set(def.x, gy, def.z);
  group.rotation.y = def.heading;

  const poleMat = new THREE.MeshStandardMaterial({ color: '#343b42', roughness: 0.45, metalness: 0.6 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.45, metalness: 0.25 });
  const span = def.width / 2 + 1.3;

  for (const sign of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 5.8, 10), poleMat);
    pole.position.set(sign * span, 2.9, 0);
    pole.castShadow = true;
    group.add(pole);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.38, 0.78), accentMat);
    base.position.set(sign * span, 0.19, 0);
    base.castShadow = true;
    group.add(base);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), accentMat);
    cap.position.set(sign * span, 5.86, 0);
    group.add(cap);
  }

  const bar = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.5, 0.22, 0.24), poleMat);
  bar.position.set(0, 5.72, 0);
  bar.castShadow = true;
  group.add(bar);

  // Sign hangs below the bar and faces oncoming traffic (local -Z).
  const tex = signTexture(title, sub, accent, bgA, bgB);
  const signW = Math.min(def.width + 4.2, 9.4);
  const signH = signW * 0.25;
  const signMat = new THREE.MeshStandardMaterial({
    map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.5, metalness: 0.1,
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), signMat);
  sign.position.set(0, 4.72, -0.06);
  sign.rotation.y = Math.PI;
  group.add(sign);

  // Dark backing panel so the sign reads correctly from behind too.
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(signW * 0.97, signH * 0.95, 0.1),
    new THREE.MeshStandardMaterial({ color: '#101a24', roughness: 0.6, metalness: 0.3 }),
  );
  backing.position.set(0, 4.72, 0.01);
  group.add(backing);

  world.scene.add(group);
  return group;
}

export function buildGates(world) {
  for (const trap of world.trapDefs) {
    world.gates[trap.id] = buildGate(
      world, trap, 'SPEED TRAP', trap.sub, '#ffc24a', '#0c1622', '#1b2c3c',
    );
  }
  const zone = world.zoneDef;
  world.gates.zoneStart = buildGate(
    world, zone.start, 'SPEED ZONE', 'AVERAGE SPEED · GO!', '#41e0cf', '#092026', '#123c42',
  );
  world.gates.zoneEnd = buildGate(
    world, zone.end, 'ZONE END', 'POST YOUR AVERAGE', '#41e0cf', '#092026', '#123c42',
  );
  world.gates.zoneStart.userData.width = zone.width;
  world.gates.zoneEnd.userData.width = zone.width;
}
