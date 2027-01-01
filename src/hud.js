import { groundHeight, ROAD_Y, formatTime, formatClock, clamp, TAU } from './config.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAP_RANGE_DESKTOP = 260;
const MAP_RANGE_MOBILE = 200;

function $id(id) {
  return document.getElementById(id);
}

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = {};
    [
      'title-screen', 'hud', 'session-clock', 'board-count', 'reset-btn', 'mute-btn', 'pause-btn',
      'objective', 'obj-arrow', 'obj-label', 'obj-title', 'obj-sub', 'obj-progress',
      'zone-chip', 'zone-chip-text', 'world-labels', 'minimap', 'minimap-range', 'minimap-wrap',
      'speedo', 'speed-value', 'gear-value', 'speed-arc', 'gauge-needle', 'gauge-ticks',
      'event-prompt', 'prompt-text', 'controls-hint', 'toast-stack', 'countdown', 'countdown-value',
      'countdown-label', 'finish-panel', 'finish-title', 'finish-time', 'finish-best',
      'pause-menu', 'resume-btn', 'pause-reset-btn', 'pause-restart-btn', 'pause-exit-btn',
      'pause-mute-btn', 'pause-title-btn', 'graphics-info', 'flash', 'title-boards', 'title-events',
      'title-radars', 'title-zones', 'fatal',
    ].forEach((id) => { this.el[id] = $id(id); });

    this.toasts = [];
    this.buildGaugeTicks();
    this.mmCtx = this.el.minimap.getContext('2d');
    this.buildLabels();
    this.lastObjective = {};
  }

  buildGaugeTicks() {
    const g = this.el['gauge-ticks'];
    if (!g) return;
    for (let k = 0; k <= 24; k++) {
      const a = ((135 + (k / 24) * 270) * Math.PI) / 180;
      const major = k % 2 === 0;
      const r0 = major ? 84 : 88;
      const r1 = 93;
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', (100 + Math.cos(a) * r0).toFixed(2));
      line.setAttribute('y1', (100 + Math.sin(a) * r0).toFixed(2));
      line.setAttribute('x2', (100 + Math.cos(a) * r1).toFixed(2));
      line.setAttribute('y2', (100 + Math.sin(a) * r1).toFixed(2));
      line.setAttribute('class', major ? 'gauge-tick major' : 'gauge-tick minor');
      g.appendChild(line);
    }
  }

  buildLabels() {
    const wrap = this.el['world-labels'];
    this.eventLabels = this.game.world.eventDefs.map((ev) => {
      const el = document.createElement('div');
      el.className = 'world-label event-label';
      el.innerHTML = `<span class="wl-name"></span><span class="wl-sub"></span>`;
      el.querySelector('.wl-name').textContent = ev.name;
      el.style.setProperty('--accent', ev.color);
      wrap.appendChild(el);
      return { el, sub: el.querySelector('.wl-sub'), text: '' };
    });
    const cp = document.createElement('div');
    cp.className = 'world-label cp-label';
    cp.innerHTML = `<span class="wl-name"></span><span class="wl-sub"></span>`;
    wrap.appendChild(cp);
    this.cpLabel = { el: cp, name: cp.querySelector('.wl-name'), sub: cp.querySelector('.wl-sub'), text: '' };
  }

  // ---- toast / flash -------------------------------------------------------
  toast(text, type = 'info') {
    const stack = this.el['toast-stack'];
    if (!stack) return;
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.setAttribute('role', 'status');
    t.textContent = text;
    stack.appendChild(t);
    this.toasts.push(t);
    while (this.toasts.length > 3) {
      const old = this.toasts.shift();
      if (old && old.parentNode) old.parentNode.removeChild(old);
    }
    window.setTimeout(() => {
      t.classList.add('out');
      window.setTimeout(() => {
        if (t.parentNode) t.parentNode.removeChild(t);
        const i = this.toasts.indexOf(t);
        if (i >= 0) this.toasts.splice(i, 1);
      }, 380);
    }, 3100);
  }

  flash() {
    const f = this.el.flash;
    if (!f) return;
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
  }

  // ---- screens -------------------------------------------------------------
  showTitle(show) {
    this.el['title-screen'].classList.toggle('hidden', !show);
    this.el.hud.classList.toggle('hidden', show);
    this.el.hud.setAttribute('aria-hidden', show ? 'true' : 'false');
    if (show) {
      this.el['toast-stack'].innerHTML = '';
      this.toasts.length = 0;
      this.el['world-labels'].classList.add('hidden');
      this.updateTitleProgress();
    } else {
      this.el['world-labels'].classList.remove('hidden');
    }
  }

  updateTitleProgress() {
    const save = this.game.save;
    const boards = save.boards.length;
    const events = this.game.world.eventDefs.filter((ev) => typeof save.events[ev.id] === 'number').length;
    const radars = this.game.world.trapDefs.filter((t) => save.traps[t.id] > 0).length;
    const zones = this.game.world.zoneDef && save.zones[this.game.world.zoneDef.id] > 0 ? 1 : 0;
    const set = (id, text) => { if (this.el[id]) this.el[id].textContent = text; };
    set('title-boards', `${boards} / 24`);
    set('title-events', `${events} / ${this.game.world.eventDefs.length}`);
    set('title-radars', `${radars} / ${this.game.world.trapDefs.length}`);
    set('title-zones', `${zones} / 1`);
  }

  showCountdown(show) {
    this.el.countdown.classList.toggle('hidden', !show);
    if (show) this.el.countdown.classList.remove('go');
  }

  setCountdown(value, label, isGo = false) {
    this.el['countdown-value'].textContent = value;
    this.el['countdown-label'].textContent = label;
    this.el.countdown.classList.toggle('go', isGo);
    const v = this.el['countdown-value'];
    v.classList.remove('pop');
    void v.offsetWidth;
    v.classList.add('pop');
  }

  showFinish(payload) {
    const { ev, time, prev, isBest } = payload;
    this.el['finish-title'].textContent = ev.name;
    this.el['finish-time'].textContent = formatTime(time);
    const best = this.el['finish-best'];
    best.textContent = isBest ? 'NEW BEST TIME' : `BEST TIME ${formatTime(prev)}`;
    best.classList.toggle('new', isBest);
    this.el['finish-panel'].classList.remove('hidden');
  }

  hideFinish() {
    this.el['finish-panel'].classList.add('hidden');
  }

  showPause(show) {
    this.el['pause-menu'].classList.toggle('hidden', !show);
    if (show) this.updatePauseButtons();
  }

  updatePauseButtons() {
    const g = this.game;
    this.el['pause-restart-btn'].classList.toggle('hidden', !g.activeEvent);
    this.el['pause-exit-btn'].classList.toggle('hidden', !g.activeEvent);
    this.el['pause-mute-btn'].textContent = `Sound: ${g.save.muted ? 'Off' : 'On'}`;
    const info = this.el['graphics-info'];
    if (info) info.textContent = g.diagText().replace(/\n/g, ' · ');
  }

  setMuted(muted) {
    document.body.classList.toggle('is-muted', muted);
    const btn = this.el['mute-btn'];
    if (btn) btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    this.el['pause-mute-btn'].textContent = `Sound: ${muted ? 'Off' : 'On'}`;
  }

  setPrompt(ev) {
    if (!this.el['event-prompt']) return;
    if (ev) {
      this.el['prompt-text'].textContent = `Start ${ev.name}`;
      this.el['event-prompt'].classList.add('show');
    } else {
      this.el['event-prompt'].classList.remove('show');
    }
  }

  // ---- main per-frame HUD update -------------------------------------------
  update(dt) {
    const g = this.game;
    if (g.mode !== 'playing') return;
    const car = g.car;

    this.el['session-clock'].textContent = formatClock(g.sessionTime);
    this.el['board-count'].textContent = `${g.save.boards.length}/24 boards`;

    // Speedometer
    const kmh = Math.min(240, Math.round(Math.abs(car.vLong) * 3.6));
    this.el['speed-value'].textContent = String(kmh);
    this.el['gear-value'].textContent = car.gearLabel;
    const f = clamp(kmh / 240, 0, 1);
    this.el['speed-arc'].setAttribute('stroke-dasharray', `${(f * 367.6).toFixed(2)} 490.1`);
    this.el['gauge-needle'].setAttribute('transform', `rotate(${(225 + f * 270).toFixed(1)} 100 100)`);

    // Objective panel
    const obj = this.el.objective;
    const arrow = this.el['obj-arrow'];
    const label = this.el['obj-label'];
    const title = this.el['obj-title'];
    const sub = this.el['obj-sub'];
    let arrowAngle = 0;
    let progress = 0;
    let accent = '#ffcf5c';
    let mode = 'free';

    const ev = g.activeEvent;
    const coarse = g.coarse;
    if (ev) {
      mode = 'race';
      accent = ev.color;
      const total = ev.checkpoints.length;
      const idx = Math.min(g.race.cpIndex, total - 1);
      const cp = ev.checkpoints[idx];
      label.textContent = ev.name.toUpperCase();
      title.textContent = g.race.phase === 'countdown' ? '00:00.00' : formatTime(g.race.time);
      const dist = Math.hypot(cp.x - car.pos.x, cp.z - car.pos.z);
      if (g.race.phase === 'countdown') {
        sub.textContent = 'GET READY';
      } else {
        sub.textContent = `CHECKPOINT ${idx + 1} / ${total} · ${Math.round(dist)} m`;
      }
      progress = (g.race.cpIndex / total) * 100;
      arrowAngle = this.bearingTo(cp.x, cp.z);
    } else {
      const next = this.nearestEvent();
      if (next) {
        const dist = next.dist;
        label.textContent = 'FREE ROAM · NEXT EVENT';
        title.textContent = next.ev.name;
        const here = dist < 11.5;
        if (here) sub.textContent = coarse ? "You're here · tap START" : "You're here · press E to start";
        else sub.textContent = coarse ? `${Math.round(dist)} m · follow the arrow` : `${Math.round(dist)} m · drive in, then press E`;
        arrowAngle = this.bearingTo(next.ev.start.x, next.ev.start.z);
      } else {
        label.textContent = 'FREE ROAM';
        title.textContent = 'Costa Dorada';
        sub.textContent = 'Explore the coast, town and lake';
      }
    }
    this.lastObjective.label = label.textContent;
    obj.classList.toggle('race', mode === 'race');
    obj.style.setProperty('--accent', accent);
    arrow.style.transform = `rotate(${arrowAngle.toFixed(1)}deg)`;
    this.el['obj-progress'].style.width = `${clamp(progress, 0, 100).toFixed(1)}%`;

    // Speed zone live chip
    const zone = g.zone;
    if (zone && zone.active && !ev) {
      const avg = (g.world.zoneDef.length / Math.max(zone.elapsed, 0.1)) * 3.6;
      const rem = Math.hypot(g.world.zoneDef.end.x - car.pos.x, g.world.zoneDef.end.z - car.pos.z);
      this.el['zone-chip-text'].textContent = `SPEED ZONE · ${Math.round(avg)} km/h avg · ${Math.round(rem)} m to go`;
      this.el['zone-chip'].classList.add('show');
    } else {
      this.el['zone-chip'].classList.remove('show');
    }

    this.drawMinimap();
    this.updateLabels();
  }

  nearestEvent() {
    const g = this.game;
    let best = null;
    for (const ev of g.world.eventDefs) {
      const d = Math.hypot(ev.start.x - g.car.pos.x, ev.start.z - g.car.pos.z);
      if (!best || d < best.dist) best = { ev, dist: d };
    }
    return best;
  }

  // Relative bearing in degrees clockwise from "straight ahead" for the HUD arrow.
  bearingTo(tx, tz) {
    const car = this.game.car;
    const h = car.heading;
    const dx = tx - car.pos.x;
    const dz = tz - car.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    const fwd = nx * Math.sin(h) + nz * Math.cos(h);
    const right = nx * -Math.cos(h) + nz * Math.sin(h);
    return (Math.atan2(right, fwd) * 180) / Math.PI;
  }

  // ---- world labels ---------------------------------------------------------
  project(x, y, z) {
    const g = this.game;
    const v = this._pv || (this._pv = { x: 0, y: 0, z: 0 });
    const vec = this._v3 || (this._v3 = new (Object.getPrototypeOf(g.camera.position).constructor)());
    vec.set(x, y, z).project(g.camera);
    v.x = (vec.x * 0.5 + 0.5) * window.innerWidth;
    v.y = (-vec.y * 0.5 + 0.5) * window.innerHeight;
    v.on = vec.z > -1 && vec.z < 1 && Math.abs(vec.x) < 1.02 && Math.abs(vec.y) < 1.02;
    v.x = vec.x;
    v.y = vec.y;
    return v;
  }

  updateLabels() {
    const g = this.game;
    const car = g.car;
    g.camera.updateMatrixWorld();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ev = g.activeEvent;
    const showingEvents = !ev && !g.finishOpen && !g.paused;

    g.world.eventDefs.forEach((def, i) => {
      const lab = this.eventLabels[i];
      let show = false;
      const dist = Math.hypot(def.start.x - car.pos.x, def.start.z - car.pos.z);
      // Hide the floating label when the car is already on the marker so it
      // does not sit behind the objective panel or the start beacon.
      if (showingEvents && dist < 260 && dist > 18) {
        const p = this.project(def.start.x, groundHeight(def.start.x, def.start.z) + 11.2, def.start.z);
        if (p.on) {
          const sx = (p.x * 0.5 + 0.5) * w;
          const sy = (-p.y * 0.5 + 0.5) * h;
          // On phones the minimap covers this corner; do not show half-hidden labels.
          const underMinimap = g.coarse && sx < 205 && sy < 310;
          if (!underMinimap) {
            lab.el.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
            const best = g.save.events[def.id];
            const subText = `${Math.round(dist)} m · ${typeof best === 'number' ? `BEST ${formatTime(best)}` : 'NO BEST YET'}`;
            if (lab.text !== subText) {
              lab.text = subText;
              lab.sub.textContent = subText;
            }
            show = true;
          }
        }
      }
      lab.el.classList.toggle('show', show);
    });

    let cpShow = false;
    if (ev && g.race.phase === 'racing' && !g.paused && !g.finishOpen) {
      const total = ev.checkpoints.length;
      const idx = Math.min(g.race.cpIndex, total - 1);
      const cp = ev.checkpoints[idx];
      const p = this.project(cp.x, groundHeight(cp.x, cp.z) + ROAD_Y + 11.6, cp.z);
      if (p.on) {
        const sx = (p.x * 0.5 + 0.5) * w;
        const sy = (-p.y * 0.5 + 0.5) * h;
        this.cpLabel.el.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
        this.cpLabel.el.style.setProperty('--accent', ev.color);
        const name = `CHECKPOINT ${idx + 1} / ${total}`;
        const dist = Math.round(Math.hypot(cp.x - car.pos.x, cp.z - car.pos.z));
        const sub = `${dist} m`;
        if (this.cpLabel.text !== name + sub) {
          this.cpLabel.text = name + sub;
          this.cpLabel.name.textContent = name;
          this.cpLabel.sub.textContent = sub;
        }
        cpShow = true;
      }
    }
    this.cpLabel.el.classList.toggle('show', cpShow);
  }

  // ---- minimap --------------------------------------------------------------
  drawMinimap() {
    const g = this.game;
    const canvas = this.el.minimap;
    const ctx = this.mmCtx;
    const cssSize = canvas.clientWidth || 200;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(cssSize * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
      this.mmDpr = dpr;
    }
    const size = cssSize;
    const R = size / 2;
    const range = g.coarse ? MAP_RANGE_MOBILE : MAP_RANGE_DESKTOP;
    const car = g.car;
    const world = g.world;
    const map = world.mapCanvas;
    const ext = world.mapExtent;
    const mapPxPerM = map.width / (2 * ext);
    const span = range * 2 * mapPxPerM;
    const sx = (car.pos.x + ext) * mapPxPerM - span / 2;
    const sz = (car.pos.z + ext) * mapPxPerM - span / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(R, R, R - 1.5, 0, TAU);
    ctx.clip();
    ctx.fillStyle = '#2c7fa3';
    ctx.fillRect(0, 0, size, size);
    const clampSrc = (v) => clamp(v, 0, map.width - span);
    ctx.drawImage(map, clampSrc(sx), clampSrc(sz), span, span, 0, 0, size, size);

    const scale = size / (2 * range);
    const toMini = (wx, wz) => [R + (wx - car.pos.x) * scale, R + (wz - car.pos.z) * scale];
    const inRange = (x, y, pad = 10) => Math.hypot(x - R, y - R) < R - pad;
    const clampToEdge = (x, y, pad = 11) => {
      const dx = x - R;
      const dy = y - R;
      const l = Math.hypot(dx, dy) || 1;
      const rr = R - pad;
      return [R + (dx / l) * rr, R + (dy / l) * rr];
    };

    // Boards
    for (const b of g.boards.items) {
      if (b.smashed) continue;
      const [x, y] = toMini(b.def.x, b.def.z);
      if (!inRange(x, y, 8)) continue;
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, TAU);
      ctx.fillStyle = '#ffd95e';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(20,30,36,0.85)';
      ctx.stroke();
    }

    // Radars
    for (const t of world.trapDefs) {
      const [x, y] = toMini(t.x, t.z);
      if (!inRange(x, y, 8)) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffa63d';
      ctx.strokeStyle = 'rgba(20,30,36,0.9)';
      ctx.lineWidth = 1;
      ctx.fillRect(-2.6, -2.6, 5.2, 5.2);
      ctx.strokeRect(-2.6, -2.6, 5.2, 5.2);
      ctx.restore();
    }

    // Speed zone gates
    const zd = world.zoneDef;
    if (zd) {
      for (const pt of [zd.start, zd.end]) {
        const [x, y] = toMini(pt.x, pt.z);
        if (!inRange(x, y, 8)) continue;
        ctx.beginPath();
        ctx.moveTo(x, y - 4.5);
        ctx.lineTo(x + 3.4, y);
        ctx.lineTo(x, y + 4.5);
        ctx.lineTo(x - 3.4, y);
        ctx.closePath();
        ctx.fillStyle = '#41e0cf';
        ctx.fill();
        ctx.strokeStyle = 'rgba(10,35,40,0.9)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    const ev = g.activeEvent;
    if (ev) {
      const cps = ev.checkpoints;
      for (let i = g.race.cpIndex; i < cps.length; i++) {
        const cp = cps[i];
        let [x, y] = toMini(cp.x, cp.z);
        const active = i === Math.min(g.race.cpIndex, cps.length - 1);
        if (!inRange(x, y, 8)) {
          if (!active) continue;
          [x, y] = clampToEdge(x, y, 13);
        }
        if (active) {
          ctx.beginPath();
          ctx.arc(x, y, 5.4, 0, TAU);
          ctx.strokeStyle = ev.color;
          ctx.lineWidth = 2.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x, y, 2.2, 0, TAU);
          ctx.fillStyle = '#fff6dd';
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(x, y, 2.0, 0, TAU);
          ctx.fillStyle = 'rgba(63,224,207,0.75)';
          ctx.fill();
        }
      }
    } else {
      for (const def of world.eventDefs) {
        let [x, y] = toMini(def.start.x, def.start.z);
        if (!inRange(x, y, 8)) [x, y] = clampToEdge(x, y, 14);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = def.color;
        ctx.fillRect(-4.4, -4.4, 8.8, 8.8);
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#fff8e8';
        ctx.strokeRect(-4.4, -4.4, 8.8, 8.8);
        ctx.restore();
      }
    }

    // Player arrow at the centre, rotated to heading (north-up map).
    ctx.save();
    ctx.translate(R, R);
    ctx.rotate(Math.PI - car.heading);
    ctx.beginPath();
    ctx.moveTo(0, -10.5);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4.2);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = '#ffd166';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#13232b';
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    this.el['minimap-range'].textContent = `${range} m`;
  }
}
