import * as THREE from 'three';
import { TAU, formatTime } from './config.js';

// ---------------------------------------------------------------------------
// 24 smashable Solar Boards. Each board is a glowing sign that spins in place.
// ---------------------------------------------------------------------------
export class BoardField {
  constructor(scene, world, dust, savedIds = []) {
    this.world = world;
    this.dust = dust;
    const tex = world.textures;
    this.items = world.boardDefs.map((def, i) => {
      const group = new THREE.Group();
      group.position.set(def.x, def.y, def.z);

      const mat = new THREE.MeshBasicMaterial({
        map: tex.board, transparent: true, alphaTest: 0.06, side: THREE.DoubleSide, toneMapped: false,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.4), mat);
      plane.renderOrder = 3;
      group.add(plane);

      const glowMat = new THREE.SpriteMaterial({
        map: tex.glow, color: def.colorA, transparent: true, opacity: 0.4,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const glow = new THREE.Sprite(glowMat);
      glow.scale.set(4.6, 4.6, 1);
      glow.position.z = -0.02;
      group.add(glow);

      const beamMat = new THREE.MeshBasicMaterial({
        map: tex.beam, color: def.colorA, transparent: true, opacity: 0.26,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.75, 7.5, 10, 1, true), beamMat);
      beam.position.y = 3.6;
      beam.renderOrder = 2;
      group.add(beam);

      scene.add(group);
      const smashed = savedIds.includes(def.id);
      group.visible = !smashed;
      return { def, group, glowMat, baseYaw: i * 1.31, smashed, phase: i * 0.77 };
    });
  }

  get smashedCount() {
    return this.items.filter((b) => b.smashed).length;
  }

  update(dt, time) {
    for (const b of this.items) {
      if (b.smashed) continue;
      b.group.rotation.y = b.baseYaw + time * 0.85;
      b.group.position.y = b.def.y + Math.sin(time * 2.1 + b.phase) * 0.09;
      b.glowMat.opacity = 0.34 + 0.1 * Math.sin(time * 3.0 + b.phase);
    }
  }

  // Returns the boards hit this frame (usually zero or one).
  check(car) {
    const hits = [];
    for (const b of this.items) {
      if (b.smashed) continue;
      const dx = b.def.x - car.pos.x;
      const dz = b.def.z - car.pos.z;
      if (dx * dx + dz * dz < 7.3 && Math.abs(car.ySmooth + 0.6 - b.def.y) < 2.8) {
        this.smash(b);
        hits.push(b);
      }
    }
    return hits;
  }

  smash(b) {
    b.smashed = true;
    b.group.visible = false;
    const d = this.dust;
    const colors = [new THREE.Color(b.def.colorA), new THREE.Color('#fff3c2'), new THREE.Color('#ffffff')];
    for (let k = 0; k < 20; k++) {
      const a = Math.random() * TAU;
      const sp = 1.4 + Math.random() * 4.2;
      d.spawn({
        x: b.def.x + (Math.random() - 0.5) * 0.8,
        y: b.def.y + (Math.random() - 0.5) * 0.7,
        z: b.def.z + (Math.random() - 0.5) * 0.8,
        vx: Math.cos(a) * sp, vy: 1.5 + Math.random() * 3.8, vz: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.5, size0: 0.3, size1: 0.06,
        color: colors[k % colors.length], alpha: 0.95, drag: 0.7, gravity: 1.3, buoy: 0.1,
      });
    }
    // A little extra dust burst so smashes read clearly at speed.
    for (let k = 0; k < 5; k++) {
      d.spawn({
        x: b.def.x + (Math.random() - 0.5) * 0.6, y: b.def.y + Math.random() * 0.4 - 0.5,
        z: b.def.z + (Math.random() - 0.5) * 0.6,
        vx: (Math.random() - 0.5) * 2.4, vy: 0.5 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 2.4,
        life: 0.6 + Math.random() * 0.5, size0: 0.5, size1: 1.9,
        color: new THREE.Color('#f6e4b6'), alpha: 0.26, drag: 1.2, gravity: 0.1, buoy: 0.35,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Pool of glowing ring / light-beam markers for race starts and checkpoints.
// ---------------------------------------------------------------------------
export class MarkerPool {
  constructor(scene, textures, max = 16) {
    this.pool = [];
    this.used = 0;
    const ringGeo = new THREE.TorusGeometry(1, 0.055, 8, 56).rotateX(Math.PI / 2);
    const softGeo = new THREE.TorusGeometry(1.09, 0.02, 6, 56).rotateX(Math.PI / 2);
    const beamGeo = new THREE.CylinderGeometry(0.95, 2.8, 28, 20, 1, true);
    beamGeo.translate(0, 14.1, 0);
    const gemGeo = new THREE.OctahedronGeometry(0.66, 0);
    for (let i = 0; i < max; i++) {
      const group = new THREE.Group();
      group.visible = false;

      const ringMat = new THREE.MeshBasicMaterial({
        color: '#ffcf5c', transparent: true, opacity: 0.95, toneMapped: false, depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.15;
      ring.renderOrder = 4;
      group.add(ring);

      const softMat = new THREE.MeshBasicMaterial({
        color: '#ffcf5c', transparent: true, opacity: 0.35, toneMapped: false, depthWrite: false,
      });
      const soft = new THREE.Mesh(softGeo, softMat);
      soft.position.y = 0.14;
      soft.renderOrder = 4;
      group.add(soft);

      const beamMat = new THREE.MeshBasicMaterial({
        map: textures.beam, color: '#ffcf5c', transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.renderOrder = 2;
      group.add(beam);

      const gemMat = new THREE.MeshBasicMaterial({ color: '#ffcf5c', toneMapped: false });
      const gem = new THREE.Mesh(gemGeo, gemMat);
      gem.position.y = 7.6;
      group.add(gem);

      const glowMat = new THREE.SpriteMaterial({
        map: textures.glow, color: '#ffcf5c', transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const glow = new THREE.Sprite(glowMat);
      glow.position.y = 1.1;
      group.add(glow);

      scene.add(group);
      this.pool.push({ group, ring, soft, beam, gem, glow, ringMat, softMat, beamMat, gemMat, glowMat, active: true, phase: i * 1.7 });
    }
  }

  clear() {
    this.used = 0;
    for (const m of this.pool) m.group.visible = false;
  }

  // radius here is the gameplay radius (ring is drawn at 84% of it).
  place(x, baseY, z, radius, color = '#ffcf5c', active = true) {
    if (this.used >= this.pool.length) return;
    const m = this.pool[this.used++];
    m.group.visible = true;
    m.group.position.set(x, baseY, z);
    const s = radius * 0.84;
    m.ring.scale.setScalar(s);
    m.soft.scale.setScalar(s);
    m.beam.scale.set(radius / 11, 1, radius / 11);
    m.glow.scale.set(radius * 1.35, radius * 1.35, 1);
    m.active = active;
    for (const mat of [m.ringMat, m.softMat, m.beamMat, m.gemMat, m.glowMat]) mat.color.set(color);
    if (active) {
      m.ringMat.opacity = 0.92;
      m.softMat.opacity = 0.3;
      m.beamMat.opacity = 0.26;
      m.gemMat.opacity = 1;
      m.glowMat.opacity = 0.3;
    } else {
      m.ringMat.opacity = 0.4;
      m.softMat.opacity = 0.12;
      m.beamMat.opacity = 0.1;
      m.gemMat.opacity = 0.55;
      m.glowMat.opacity = 0.1;
    }
  }

  update(dt, time) {
    for (let i = 0; i < this.used; i++) {
      const m = this.pool[i];
      m.gem.rotation.y = time * 1.5 + m.phase;
      m.gem.position.y = 7.6 + Math.sin(time * 2.2 + m.phase) * 0.5;
      m.ring.rotation.y = time * 0.3;
      m.soft.rotation.y = -time * 0.22;
      const pulse = m.active ? 1 + Math.sin(time * 3.0 + m.phase) * 0.028 : 1;
      m.group.scale.set(pulse, 1, pulse);
    }
  }
}

export { formatTime };
