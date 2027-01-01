import * as THREE from 'three';
import { clamp, lerp } from './config.js';

// ---------------------------------------------------------------------------
// Soft additive-looking dust / smoke particles drawn as one Points mesh.
// ---------------------------------------------------------------------------
export class DustSystem {
  constructor(scene, max = 340) {
    this.max = max;
    this.cursor = 0;
    this.particles = [];
    for (let i = 0; i < max; i++) {
      this.particles.push({
        alive: false,
        x: 0, y: -999, z: 0,
        vx: 0, vy: 0, vz: 0,
        age: 0, life: 1, size0: 0.4, size1: 2,
        r: 0.8, g: 0.75, b: 0.65,
        alpha0: 0.4, drag: 1.2, gravity: 0.15, buoy: 0.35,
      });
    }
    this.positions = new Float32Array(max * 3);
    this.sizes = new Float32Array(max);
    this.alphas = new Float32Array(max);
    this.colors = new Float32Array(max * 3);
    for (let i = 0; i < max; i++) this.positions[i * 3 + 1] = -999;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = geo;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        attribute vec3 aColor;
        uniform float uScale;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = max(-mv.z, 0.25);
          gl_PointSize = clamp(aSize * uScale / d, 0.0, 460.0);
          vAlpha = aAlpha;
          vColor = aColor;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c);
          if (r > 0.5) discard;
          float a = smoothstep(0.5, 0.08, r);
          gl_FragColor = vec4(vColor, vAlpha * a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });

    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  spawn(opts) {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    p.alive = true;
    p.x = opts.x; p.y = opts.y; p.z = opts.z;
    p.vx = opts.vx || 0; p.vy = opts.vy || 0; p.vz = opts.vz || 0;
    p.age = 0;
    p.life = opts.life ?? 1;
    p.size0 = opts.size0 ?? 0.4;
    p.size1 = opts.size1 ?? 2;
    const c = opts.color;
    p.r = c.r; p.g = c.g; p.b = c.b;
    p.alpha0 = opts.alpha ?? 0.4;
    p.drag = opts.drag ?? 1.2;
    p.gravity = opts.gravity ?? 0.15;
    p.buoy = opts.buoy ?? 0.35;
  }

  update(dt, renderer, camera) {
    const h = renderer.domElement.height;
    const fov = THREE.MathUtils.degToRad(camera.fov);
    this.material.uniforms.uScale.value = h / (2 * Math.tan(fov * 0.5));

    for (let i = 0; i < this.max; i++) {
      const p = this.particles[i];
      if (!p.alive) {
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        this.positions[i * 3 + 1] = -999;
        continue;
      }
      const t = p.age / p.life;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag + (p.buoy - p.gravity) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < -6) p.y = -6;

      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.sizes[i] = lerp(p.size0, p.size1, Math.sqrt(t));
      const fadeIn = smoothstep01(0.0, 0.1, t);
      const fadeOut = Math.pow(1 - t, 1.35);
      this.alphas[i] = p.alpha0 * fadeIn * fadeOut;
      this.colors[i * 3] = p.r;
      this.colors[i * 3 + 1] = p.g;
      this.colors[i * 3 + 2] = p.b;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
  }
}

function smoothstep01(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Tyre skid marks: a ring buffer of thin dark ribbons on the road surface.
// ---------------------------------------------------------------------------
export class SkidMarks {
  constructor(scene, max = 720, color = '#17171a') {
    this.max = max;
    this.cursor = 0;
    this.life = new Float32Array(max).fill(-1);
    this.maxLife = new Float32Array(max).fill(1);
    this.baseAlpha = new Float32Array(max);

    this.positions = new Float32Array(max * 6 * 3);
    this.alphas = new Float32Array(max * 6);
    this.positions.fill(0);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = geo;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) } },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          if (vAlpha < 0.003) discard;
          gl_FragColor = vec4(uColor, vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  // prev / cur are { x, y, z } at the centre of the tyre contact patch.
  addSegment(prev, cur, width, alpha, life = 11) {
    const dx = cur.x - prev.x;
    const dz = cur.z - prev.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.02) return;
    const nx = (-dz / len) * width * 0.5;
    const nz = (dx / len) * width * 0.5;

    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const o = i * 6 * 3;
    const verts = [
      prev.x + nx, prev.y, prev.z + nz,
      prev.x - nx, prev.y, prev.z - nz,
      cur.x + nx, cur.y, cur.z + nz,
      prev.x - nx, prev.y, prev.z - nz,
      cur.x - nx, cur.y, cur.z - nz,
      cur.x + nx, cur.y, cur.z + nz,
    ];
    this.positions.set(verts, o);
    const ao = i * 6;
    for (let k = 0; k < 6; k++) this.alphas[ao + k] = alpha;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.baseAlpha[i] = alpha;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }

  clear() {
    this.life.fill(-1);
    this.alphas.fill(0);
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }

  update(dt) {
    let changed = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] < 0) continue;
      this.life[i] -= dt;
      const a = Math.max(0, this.life[i] / this.maxLife[i]);
      const alpha = this.baseAlpha[i] * Math.min(1, a * 1.6);
      const o = i * 6;
      if (this.life[i] <= 0) {
        this.life[i] = -1;
        for (let k = 0; k < 6; k++) this.alphas[o + k] = 0;
        changed = true;
      } else {
        for (let k = 0; k < 6; k++) this.alphas[o + k] = alpha;
        changed = true;
      }
    }
    if (changed) this.geometry.attributes.aAlpha.needsUpdate = true;
  }
}
