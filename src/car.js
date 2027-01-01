import * as THREE from 'three';
import { buildCarModel } from './car-model.js';
import {
  clamp, lerp, smoothstep, damp, ROAD_Y, groundHeight, TAU,
} from './config.js';

const SURFACES = {
  asphalt: { grip: 9.2, accel: 1.0, top: 64, brake: 1.0, rough: 0.0 },
  dirt: { grip: 5.6, accel: 0.86, top: 50, brake: 0.82, rough: 0.5 },
  grass: { grip: 4.6, accel: 0.74, top: 43, brake: 0.72, rough: 0.85 },
  sand: { grip: 4.1, accel: 0.66, top: 39, brake: 0.68, rough: 0.95 },
};

const GEAR_TOPS = [0, 42, 74, 108, 146, 190, 260];

const DUST_COLORS = {
  smoke: new THREE.Color('#dedad2'),
  sand: new THREE.Color('#ead3a8'),
  dirt: new THREE.Color('#bb956c'),
  grass: new THREE.Color('#b9a57d'),
};

const WHEELBASE = 2.76;
const TRACK = 1.76;
const WHEEL_R = 0.365;

export class Car {
  constructor(scene, world, dust, skids) {
    this.world = world;
    this.dust = dust;
    this.skids = skids;
    this.model = buildCarModel();
    scene.add(this.model.root);

    this.pos = new THREE.Vector3();
    this.vel = { x: 0, z: 0 };
    this.heading = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.steerAngle = 0;
    this.vLong = 0;
    this.vLat = 0;
    this.prevVLong = 0;
    this.speedKmh = 0;
    this.slip = 0;
    this.rpm = 0.16;
    this.gearLabel = 'N';
    this.onRoad = true;
    this.surface = 'asphalt';
    this.wheelSpin = 0;
    this.time = 0;
    this.bounce = 0;
    this.bounceVel = 0;
    this.bodyLean = 0;
    this.bodyPitch = 0;
    this.ySmooth = 0;
    this.pitchSmooth = 0;
    this.rollSmooth = 0;
    this.impactTimer = 0;
    this.impactEvent = null;
    this.lastImpact = 0;
    this.blockedWater = false;
    this.blockedBoundary = false;
    this.brakeOn = false;
    this.prevRear = null;
    this.emitAcc = 0;
    this.dustAcc = 0;
    this.emitSide = 0;
    this.justReset = true;
  }

  reset(x, z, heading) {
    this.pos.set(x, 0, z);
    this.heading = heading;
    this.vel.x = 0;
    this.vel.z = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.steerAngle = 0;
    this.vLong = 0;
    this.vLat = 0;
    this.prevVLong = 0;
    this.speedKmh = 0;
    this.slip = 0;
    this.rpm = 0.16;
    this.gearLabel = 'N';
    this.bounce = 0;
    this.bounceVel = 0;
    this.bodyLean = 0;
    this.bodyPitch = 0;
    this.impactTimer = 0;
    this.prevRear = null;
    this.emitAcc = 0;
    this.dustAcc = 0;
    this.justReset = true;
    const info = this.world.surfaceAt(x, z);
    this.surface = info.type;
    this.onRoad = info.onRoad;
    this.updateVisual(0.016, false);
  }

  update(dt, input, active) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.impactEvent = null;
    this.prevVLong = this.vLong;
    this.impactTimer = Math.max(0, this.impactTimer - dt);

    const info = this.world.surfaceAt(this.pos.x, this.pos.z);
    this.surface = info.type;
    this.onRoad = info.onRoad;
    const sp = SURFACES[info.type];

    if (!active) {
      this.vel.x = 0;
      this.vel.z = 0;
      this.vLong = 0;
      this.vLat = 0;
      this.yawRate = 0;
      this.steer = damp(this.steer, 0, 8.5, dt);
      this.steerAngle = 0;
      this.prevVLong = 0;
      this.speedKmh = 0;
      this.slip = 0;
      this.brakeOn = false;
      this.blockedWater = false;
      this.blockedBoundary = false;
      this.prevRear = null;
      this.gearLabel = 'N';
      this.rpm = damp(this.rpm, 0.16, 5, dt);
      this.updateGear(0, 0, dt, true);
      this.updateVisual(dt, false);
      return;
    }

    const throttle = clamp((input.gas ? 1 : 0) - (input.brake ? 1 : 0), -1, 1);
    const steerInput = clamp(input.steer ?? ((input.left ? 1 : 0) - (input.right ? 1 : 0)), -1, 1);
    const hb = !!input.handbrake;
    this.brakeOn = !!(input.brake || hb);

    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const rx = -Math.cos(this.heading);
    const rz = Math.sin(this.heading);
    const wvx = this.vel.x;
    const wvz = this.vel.z;
    let vLong = wvx * fx + wvz * fz;
    let vLat = wvx * rx + wvz * rz;
    const speedAbs0 = Math.abs(vLong);

    // ---- Engine, brakes and reverse ----------------------------------------
    if (throttle > 0) {
      if (vLong < -0.6) {
        vLong += 30 * sp.brake * dt;
      } else {
        const x = clamp(vLong / sp.top, 0, 1);
        vLong += 15.5 * sp.accel * (1 - x * x) * dt;
      }
    } else if (throttle < 0) {
      if (vLong > 0.6) {
        vLong += 34 * sp.brake * throttle * dt;
      } else {
        const x = clamp(-vLong / 16, 0, 1);
        vLong += 9.5 * sp.accel * (1 - x * x) * throttle * dt;
      }
    }
    if (hb) vLong *= Math.exp(-0.55 * dt);
    vLong -= vLong * Math.abs(vLong) * 0.00068 * dt;

    const rollRes = info.onRoad ? 0.4 : 2.3;
    if (Math.abs(vLong) > 0.001) {
      const dec = rollRes * dt;
      vLong = Math.abs(vLong) <= dec ? 0 : vLong - Math.sign(vLong) * dec;
    }
    if (throttle === 0 && Math.abs(vLong) < 0.2) vLong = 0;

    // ---- Steering and yaw ---------------------------------------------------
    const steerRate = steerInput === 0 ? 8.5 : 6.0;
    this.steer = damp(this.steer, steerInput, steerRate, dt);
    const lock = Math.max(0.07, 0.5 / (1 + 0.092 * speedAbs0));
    const steerAngle = this.steer * lock;
    this.steerAngle = steerAngle;

    let yawRate = (vLong / WHEELBASE) * Math.tan(steerAngle);
    let steerMul = 1;
    if (hb && speedAbs0 > 3) steerMul = 1.36;
    else if (throttle > 0.65 && speedAbs0 > 9) steerMul = 1.08 + 0.05 * Math.abs(this.steer);
    yawRate *= steerMul;
    yawRate = clamp(yawRate, -2.5, 2.5);
    this.heading += yawRate * dt;
    this.yawRate = yawRate;

    // ---- Slide model: rotate the velocity frame, then bleed lateral grip ----
    const nfx = Math.sin(this.heading);
    const nfz = Math.cos(this.heading);
    const nrx = -Math.cos(this.heading);
    const nrz = Math.sin(this.heading);
    const worldVx = vLong * fx + vLat * rx;
    const worldVz = vLong * fz + vLat * rz;
    let l2 = worldVx * nfx + worldVz * nfz;
    let a2 = worldVx * nrx + worldVz * nrz;

    let latGrip = sp.grip;
    if (hb && speedAbs0 > 3) latGrip = 1.35 * (info.onRoad ? 1.0 : 0.88);
    else if (throttle > 0.65 && speedAbs0 > 10) latGrip *= 0.9;
    else if (throttle < -0.2 && speedAbs0 > 10) latGrip *= 0.95;
    latGrip *= 1 + 0.6 * (1 - smoothstep(0, 8, speedAbs0));
    a2 *= Math.exp(-latGrip * dt);

    this.vel.x = nfx * l2 + nrx * a2;
    this.vel.z = nfz * l2 + nrz * a2;

    // ---- Integrate and collide ---------------------------------------------
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const res = this.world.resolveCarCollisions(this.pos, this.vel, this.heading);
    this.blockedWater = res.water;
    this.blockedBoundary = res.boundary;
    this.lastImpact = res.impact;
    if (res.impact > 1.2) {
      this.bounceVel -= Math.min(res.impact, 18) * 0.055;
      this.impactTimer = 0.35;
      if (res.impact > 2) this.impactEvent = res;
    }

    // Re-read velocity after collisions.
    this.vLong = this.vel.x * nfx + this.vel.z * nfz;
    this.vLat = this.vel.x * nrx + this.vel.z * nrz;
    this.speedKmh = Math.abs(this.vLong) * 3.6;
    this.slip = Math.abs(a2);

    this.updateGear(this.speedKmh, throttle, dt, false);
    this.emitEffects(dt, info, sp, hb, throttle, nfx, nfz, nrx, nrz, a2);
    this.updateVisual(dt, true);
  }

  updateGear(kmh, throttle, dt, neutral) {
    let label;
    let target;
    if (neutral) {
      label = 'N';
      target = 0.16;
    } else if (this.vLong < -0.5) {
      label = 'R';
      target = 0.25 + clamp(Math.abs(this.vLong) / 16, 0, 1) * 0.65;
    } else if (kmh < 1.5) {
      label = 'N';
      target = 0.16 + Math.max(0, throttle) * 0.5;
    } else {
      let g = 1;
      while (g < 6 && kmh > GEAR_TOPS[g]) g++;
      label = String(g);
      const lo = GEAR_TOPS[g - 1];
      const hi = GEAR_TOPS[g];
      target = 0.3 + clamp((kmh - lo) / (hi - lo), 0, 1) * 0.68;
      if (g === 1) target = Math.max(target, 0.25 + Math.max(0, throttle) * 0.6);
    }
    this.gearLabel = label;
    this.rpm = damp(this.rpm, target, 10, dt);
  }

  emitEffects(dt, info, sp, hb, throttle, nfx, nfz, nrx, nrz, lateral) {
    const pos = this.pos;
    const rearLx = pos.x - nfx * 1.38 - nrx * 0.86;
    const rearLz = pos.z - nfz * 1.38 - nrz * 0.86;
    const rearRx = pos.x - nfx * 1.38 + nrx * 0.86;
    const rearRz = pos.z - nfz * 1.38 + nrz * 0.86;
    const slip = Math.abs(lateral);
    const speed = Math.abs(this.vLong);

    // Tyre smoke on tarmac.
    let smokeRate = 0;
    if (info.onRoad && (slip > 3.0 || (hb && speed > 4))) {
      smokeRate = clamp(slip * 2.6 + (hb ? 8 : 0), 0, 36) * clamp(speed / 8, 0, 1);
    }
    this.emitAcc += smokeRate * dt;
    let guard = 0;
    while (this.emitAcc >= 1 && guard++ < 8) {
      this.emitAcc -= 1;
      this.emitSide ^= 1;
      const sx = this.emitSide ? rearLx : rearRx;
      const sz = this.emitSide ? rearLz : rearRz;
      const sy = groundHeight(sx, sz) + (info.onRoad ? ROAD_Y : 0) + 0.18;
      const side = this.emitSide ? -1 : 1;
      this.dust.spawn({
        x: sx + (Math.random() - 0.5) * 0.35,
        y: sy + Math.random() * 0.12,
        z: sz + (Math.random() - 0.5) * 0.35,
        vx: this.vel.x * 0.12 + nrx * side * (0.5 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.8,
        vy: 0.55 + Math.random() * 0.9,
        vz: this.vel.z * 0.12 + nrz * side * (0.5 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.8,
        life: 0.8 + Math.random() * 0.6,
        size0: 0.42, size1: 2.7 + Math.random() * 0.8,
        color: DUST_COLORS.smoke, alpha: 0.30, drag: 1.3, buoy: 0.45, gravity: 0.1,
      });
    }

    // Off-road and dirt dust.
    let dustRate = 0;
    let color = DUST_COLORS.dirt;
    if (!info.onRoad) {
      dustRate = clamp(speed * 1.0, 0, 34) * (this.surface === 'grass' ? 0.8 : 1);
      color = this.surface === 'sand' ? DUST_COLORS.sand : this.surface === 'grass' ? DUST_COLORS.grass : DUST_COLORS.dirt;
    } else if (this.surface === 'dirt') {
      dustRate = clamp(speed * 0.55, 0, 18);
      color = DUST_COLORS.dirt;
    }
    dustRate *= clamp(speed / 4, 0, 1);
    this.dustAcc += dustRate * dt;
    guard = 0;
    while (this.dustAcc >= 1 && guard++ < 8) {
      this.dustAcc -= 1;
      const left = Math.random() < 0.5;
      const sx = left ? rearLx : rearRx;
      const sz = left ? rearLz : rearRz;
      const sy = groundHeight(sx, sz) + (info.onRoad ? ROAD_Y : 0) + 0.16;
      this.dust.spawn({
        x: sx + (Math.random() - 0.5) * 0.5,
        y: sy + Math.random() * 0.15,
        z: sz + (Math.random() - 0.5) * 0.5,
        vx: this.vel.x * 0.18 + (Math.random() - 0.5) * 2.2,
        vy: 0.45 + Math.random() * 0.9,
        vz: this.vel.z * 0.18 + (Math.random() - 0.5) * 2.2,
        life: 0.9 + Math.random() * 0.8,
        size0: 0.5, size1: 3.0 + Math.random() * 1.0,
        color, alpha: 0.34, drag: 1.15, buoy: 0.42, gravity: 0.08,
      });
    }

    // Tyre marks on paved and dirt roads.
    const skidActive = info.onRoad && speed > 2.2 && (slip > 3.0 || (hb && speed > 4.5));
    if (skidActive) {
      const lift = (this.onRoad ? ROAD_Y : 0) + 0.085;
      const cur = {
        l: { x: rearLx, y: groundHeight(rearLx, rearLz) + lift, z: rearLz },
        r: { x: rearRx, y: groundHeight(rearRx, rearRz) + lift, z: rearRz },
      };
      if (!this.prevRear) {
        this.prevRear = cur;
      } else {
        const dx = cur.l.x - this.prevRear.l.x;
        const dz = cur.l.z - this.prevRear.l.z;
        if (dx * dx + dz * dz > 0.0625) {
          const alpha = this.surface === 'dirt' ? 0.27 : 0.42;
          this.skids.addSegment(this.prevRear.l, cur.l, 0.24, alpha, 10);
          this.skids.addSegment(this.prevRear.r, cur.r, 0.24, alpha, 10);
          this.prevRear = cur;
        }
      }
    } else {
      this.prevRear = null;
    }
  }

  updateVisual(dt, active) {
    const h = this.heading;
    const nfx = Math.sin(h);
    const nfz = Math.cos(h);
    const lx = Math.cos(h);
    const lz = -Math.sin(h);
    const x = this.pos.x;
    const z = this.pos.z;
    const lift = this.onRoad ? ROAD_Y : 0;

    const xFL = x + nfx * 1.38 + lx * 0.88;
    const zFL = z + nfz * 1.38 + lz * 0.88;
    const xFR = x + nfx * 1.38 - lx * 0.88;
    const zFR = z + nfz * 1.38 - lz * 0.88;
    const xRL = x - nfx * 1.38 + lx * 0.88;
    const zRL = z - nfz * 1.38 + lz * 0.88;
    const xRR = x - nfx * 1.38 - lx * 0.88;
    const zRR = z - nfz * 1.38 - lz * 0.88;
    const hFL = groundHeight(xFL, zFL) + lift;
    const hFR = groundHeight(xFR, zFR) + lift;
    const hRL = groundHeight(xRL, zRL) + lift;
    const hRR = groundHeight(xRR, zRR) + lift;
    const yAvg = (hFL + hFR + hRL + hRR) * 0.25;
    const pitchT = -Math.atan2((hFL + hFR - hRL - hRR) * 0.5, WHEELBASE);
    const rollT = Math.atan2((hFL + hRL - hFR - hRR) * 0.5, TRACK);

    if (this.justReset) {
      this.ySmooth = yAvg;
      this.pitchSmooth = pitchT;
      this.rollSmooth = rollT;
      this.justReset = false;
    } else {
      this.ySmooth = damp(this.ySmooth, yAvg, 32, dt);
      this.pitchSmooth = damp(this.pitchSmooth, pitchT, 10, dt);
      this.rollSmooth = damp(this.rollSmooth, rollT, 10, dt);
    }

    const root = this.model.root;
    root.position.set(x, this.ySmooth, z);
    root.rotation.order = 'YXZ';
    root.rotation.set(this.pitchSmooth, h, this.rollSmooth);

    const speedAbs = Math.abs(this.vLong);
    if (active) this.wheelSpin += (this.vLong / WHEEL_R) * dt;
    if (Math.abs(this.wheelSpin) > 1e5) this.wheelSpin %= TAU * 100;
    for (const w of this.model.wheels) {
      w.spin.rotation.x = this.wheelSpin;
      if (w.front) w.pivot.rotation.y = this.steerAngle;
    }

    // Suspension spring, rumble and body roll / pitch.
    this.bounceVel += (-this.bounce * 130 - this.bounceVel * 14) * dt;
    this.bounce += this.bounceVel * dt;
    this.bounce = clamp(this.bounce, -0.16, 0.2);

    const rough = this.onRoad ? (this.surface === 'dirt' ? 0.5 : 0.0) : (this.surface === 'sand' ? 0.95 : 0.82);
    const rumbleAmp = rough * clamp(speedAbs / 22, 0, 1);
    const rumble = rumbleAmp * (Math.sin(this.time * 27) * 0.013 + Math.sin(this.time * 41 + 1.3) * 0.008);

    if (active) {
      const longAcc = clamp((this.vLong - this.prevVLong) / Math.max(dt, 1e-3), -34, 22);
      this.bodyPitch = damp(this.bodyPitch, clamp(-longAcc * 0.0026, -0.055, 0.065), 6, dt);
      const latAcc = this.yawRate * this.vLong;
      this.bodyLean = damp(this.bodyLean, clamp(latAcc * 0.0062, -0.095, 0.095), 7, dt);
    } else {
      this.bodyPitch = damp(this.bodyPitch, 0, 6, dt);
      this.bodyLean = damp(this.bodyLean, 0, 6, dt);
    }

    const rig = this.model.bodyRig;
    rig.position.y = this.bounce + rumble;
    rig.rotation.x = this.bodyPitch;
    rig.rotation.z = this.bodyLean;

    this.model.mats.tail.emissiveIntensity = damp(
      this.model.mats.tail.emissiveIntensity, this.brakeOn ? 5.5 : 2.2, 14, dt,
    );
  }
}

export { SURFACES };
