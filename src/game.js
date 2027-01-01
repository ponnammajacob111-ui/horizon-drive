import * as THREE from 'three';
import { World } from './world.js';
import { Car } from './car.js';
import { DustSystem, SkidMarks } from './effects.js';
import { GameAudio } from './audio.js';
import { Hud } from './hud.js';
import { BoardField, MarkerPool } from './props.js';
import {
  groundHeight, ROAD_Y, clamp, damp, formatTime, loadSave, persistSave,
} from './config.js';

const EMPTY_INPUT = { left: false, right: false, gas: false, brake: false, handbrake: false };
const DRIVE_CODES = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
]);

export class Game {
  constructor(container) {
    this.container = container;
    const coarse = this.isCoarseViewport();
    this.coarse = coarse;
    this.safeMode = this.detectSafeMode();
    this.quality = { mobile: coarse, safe: this.safeMode };
    this._vw = 0;
    this._vh = 0;
    this._maxBuffer = 2048;
    this.contextLost = false;
    this.contextLosses = 0;
    this._contextError = '';
    this.diag = { gpu: '' };
    this._frameCount = 0;
    this._watchSamples = 0;
    this._blackRun = 0;
    this._watchDone = false;
    this._px = new Uint8Array(4);

    this.save = loadSave();
    // Try the best settings first, then fall back to safe defaults if the
    // phone refuses the context (low memory, in-app browsers, old GPUs).
    const canvas = document.createElement('canvas');
    canvas.addEventListener('webglcontextcreationerror', (e) => {
      this._contextError = e.statusMessage || 'WebGL context was refused.';
    });
    const makeRenderer = (opts) => {
      try {
        return new THREE.WebGLRenderer({ canvas, ...opts });
      } catch (err) {
        if (!this._contextError) this._contextError = String((err && err.message) || err);
        console.warn('Solara: renderer retry', err);
        return null;
      }
    };
    const attempts = this.safeMode
      ? [{ antialias: false, alpha: false, powerPreference: 'default', precision: 'mediump' }]
      : [
        { antialias: !coarse, alpha: false, powerPreference: coarse ? 'default' : 'high-performance' },
        { antialias: false, alpha: false },
        { alpha: false },
      ];
    this.renderer = null;
    for (const opts of attempts) {
      this.renderer = makeRenderer(opts);
      if (this.renderer) break;
    }
    if (!this.renderer) {
      throw new Error(`WebGL renderer could not start on this device. ${this._contextError}`.trim());
    }
    this.renderer.shadowMap.enabled = !this.safeMode;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.id = 'game-canvas';
    container.appendChild(this.renderer.domElement);
    this.readGlInfo();
    this.bindContextRecovery();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.25, 5400);
    this.scene.add(this.camera);
    this.resize();

    this.world = new World(this.scene, this.renderer, this.quality);
    this.dust = new DustSystem(this.scene, coarse ? 240 : 360);
    this.skids = new SkidMarks(this.scene, coarse ? 460 : 760);
    this.car = new Car(this.scene, this.world, this.dust, this.skids);
    this.car.reset(this.world.spawn.x, this.world.spawn.z, this.world.spawn.heading);
    this.audio = new GameAudio(this.save.muted);

    this.boards = new BoardField(this.scene, this.world, this.dust, this.save.boards);
    this.markers = new MarkerPool(this.scene, this.world.textures, 16);
    this.hud = new Hud(this);

    this.mode = 'title';
    this.paused = false;
    this.finishOpen = false;
    this.finishPayload = null;
    this.activeEvent = null;
    this.nearEvent = null;
    this.race = { phase: 'idle', event: null, cpIndex: 0, time: 0, countdown: 0, lastShown: 0, goTimer: 0 };
    this.zone = { active: false, elapsed: 0, cooldown: 0 };
    this.trapState = {};
    for (const t of this.world.trapDefs) this.trapState[t.id] = { cooldown: 0 };
    this.blockToastCooldown = 0;

    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, handbrake: false };
    this.touchButtons = Array.from(document.querySelectorAll('#touch-controls [data-control]'));

    this.time = 0;
    this.sessionTime = 0;
    this.lastTime = performance.now();
    this.camLook = new THREE.Vector3();
    this.orbitSnap = true;
    this._tmpV = new THREE.Vector3();

    this.hud.setMuted(this.save.muted);
    this.hud.showTitle(true);
    document.body.classList.toggle('is-touch', coarse);

    this.bindUi();
    this.bindInput();
    this.bindResize();
    this.resize();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // -------------------------------------------------------------------------
  // Viewport, renderer recovery
  // -------------------------------------------------------------------------
  isCoarseViewport() {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) return true;
    const w = this.container.clientWidth || window.innerWidth || 0;
    return w > 0 && w <= 820;
  }

  // Safe mode: no shadows, no environment map, medium precision. Used
  // automatically when the phone loses its graphics context or draws black.
  detectSafeMode() {
    try {
      if (new URLSearchParams(window.location.search).has('lite')) return true;
      if (window.sessionStorage.getItem('solara-safe') === '1') return true;
    } catch (err) { /* ignore */ }
    return false;
  }

  readGlInfo() {
    try {
      const gl = this.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      this.diag.gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      const maxRb = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 2048;
      const vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS) || [maxRb, maxRb];
      this._maxBuffer = Math.max(512, Math.min(4096, maxRb, vp[0] || maxRb, vp[1] || maxRb));
    } catch (err) {
      this.diag.gpu = 'unknown';
      this._maxBuffer = 2048;
    }
  }

  diagText() {
    const canvas = this.renderer.domElement;
    return [
      `gpu: ${this.diag.gpu || 'unknown'}`,
      `buffer: ${canvas.width}x${canvas.height}`,
      `box: ${this._vw}x${this._vh} dpr: ${(window.devicePixelRatio || 1).toFixed(2)}`,
      `coarse: ${this.coarse} safe: ${this.safeMode} losses: ${this.contextLosses}`,
      this._contextError ? `error: ${this._contextError}` : '',
    ].filter(Boolean).join('\n');
  }

  // Size the drawing buffer from the real box of the game root. CSS keeps the
  // canvas at 100% x 100%, so the world always fills the panel even when the
  // page was loaded while the preview panel was hidden, scaled or reshaped.
  resize() {
    const w = Math.max(1, Math.round(this.container.clientWidth || window.innerWidth || 1));
    const h = Math.max(1, Math.round(this.container.clientHeight || window.innerHeight || 1));
    if (w === this._vw && h === this._vh) return;
    this._vw = w;
    this._vh = h;
    if (!this.coarse && this.isCoarseViewport()) {
      this.coarse = true;
      this.quality.mobile = true;
      document.body.classList.add('is-touch');
    }
    const mobile = this.coarse || this.quality.mobile;
    const base = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.75);
    // Keep the drawing buffer inside the GPU limits. A scaled or hidden
    // preview frame can report a huge box; an oversized buffer draws nothing.
    const cap = this._maxBuffer || 4096;
    const dpr = Math.max(0.2, Math.min(base, cap / Math.max(1, w), cap / Math.max(1, h)));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  bindContextRecovery() {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.contextLosses++;
      // Reload into safe mode if the context does not come back.
      try { window.sessionStorage.setItem('solara-safe', '1'); } catch (err) { /* ignore */ }
      if (this.hud) this.hud.toast('GRAPHICS INTERRUPTED · RESTORING…', 'warn');
      // Ask the browser to hand the context back, then reload if it never does.
      window.setTimeout(() => {
        try {
          const gl = this.renderer.getContext();
          const ext = gl && gl.getExtension('WEBGL_lose_context');
          if (ext && gl.isContextLost()) ext.restoreContext();
        } catch (err) { /* ignore */ }
      }, 300);
      window.setTimeout(() => {
        try {
          if (this.renderer.getContext().isContextLost()) window.location.reload();
        } catch (err) { window.location.reload(); }
      }, 2500);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      if (this.hud) this.hud.toast('GRAPHICS RESTORED', 'info');
    });
  }

  // Some phone WebViews lose the GL context without an event, or present a
  // black canvas. Read a few pixels right after a draw: a real frame is never
  // pure black because the sky and clear colour are warm. If it stays black,
  // reload once in safe mode, then show a clear message if that also fails.
  isFrameBlack() {
    try {
      const gl = this.renderer.getContext();
      if (!gl) return false;
      if (gl.isContextLost()) return true;
      const w = gl.drawingBufferWidth;
      const hgt = gl.drawingBufferHeight;
      if (!w || !hgt) return false;
      const px = this._px;
      const pts = [[0.5, 0.5], [0.2, 0.3], [0.8, 0.3], [0.5, 0.8]];
      for (const [fx, fy] of pts) {
        gl.readPixels(Math.floor(w * fx), Math.floor(hgt * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (px[0] + px[1] + px[2] > 6) return false;
      }
      return true;
    } catch (err) {
      return false;
    }
  }

  watchDisplay() {
    if (this._watchDone) return;
    this._frameCount++;
    if (this._frameCount % 24 !== 0) return;
    if (!this.isFrameBlack()) {
      this._blackRun = 0;
      this._watchSamples++;
      if (this._watchSamples >= 6) {
        this._watchDone = true;
        // The tab is fine in safe mode: let the next load try full quality.
        if (this.safeMode) {
          try { window.sessionStorage.removeItem('solara-safe'); } catch (err) { /* ignore */ }
        }
      }
      return;
    }
    this._blackRun++;
    if (this._blackRun < 2) return;
    this._watchDone = true;
    if (this.safeMode) {
      window.dispatchEvent(new CustomEvent('solara-display-failed', { detail: this.diagText() }));
      return;
    }
    try { window.sessionStorage.setItem('solara-safe', '1'); } catch (err) { /* ignore */ }
    if (this.hud) this.hud.toast('GRAPHICS SAFE MODE · RELOADING…', 'warn');
    window.setTimeout(() => window.location.reload(), 900);
  }

  // -------------------------------------------------------------------------
  // Wiring
  // -------------------------------------------------------------------------
  bindUi() {
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', (e) => {
        e.preventDefault();
        fn();
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      });
    };
    on('drive-btn', () => this.startDriving());
    on('resume-btn', () => this.setPaused(false));
    on('pause-reset-btn', () => this.resetToRoad());
    on('pause-restart-btn', () => { if (this.activeEvent) this.startEvent(this.activeEvent.id); });
    on('pause-exit-btn', () => { this.exitEvent(); this.setPaused(false); });
    on('pause-mute-btn', () => this.toggleMute());
    on('pause-title-btn', () => this.returnToTitle());
    on('reset-btn', () => this.resetToRoad());
    on('mute-btn', () => this.toggleMute());
    on('pause-btn', () => this.setPaused(!this.paused));
    on('finish-again', () => { if (this.finishPayload) this.startEvent(this.finishPayload.ev.id); });
    on('finish-free', () => this.closeFinish());
    on('event-prompt', () => this.tryStartNearEvent());

    for (const btn of this.touchButtons) {
      const control = btn.dataset.control;
      const down = (e) => {
        e.preventDefault();
        this.touch[control] = true;
        btn.classList.add('active');
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      };
      const up = (e) => {
        if (e) e.preventDefault();
        this.touch[control] = false;
        btn.classList.remove('active');
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  clearInputs() {
    this.keys.clear();
    for (const k of Object.keys(this.touch)) this.touch[k] = false;
    for (const btn of this.touchButtons) btn.classList.remove('active');
  }

  bindInput() {
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clearInputs());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.clearInputs();
        if (this.mode === 'playing' && !this.paused && !this.finishOpen) this.setPaused(true);
      }
    });
    window.addEventListener('touchstart', () => document.body.classList.add('has-touch'), { once: true, passive: true });
  }

  onKeyDown(e) {
    const code = e.code;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (DRIVE_CODES.has(code)) {
      this.keys.add(code);
      if (this.mode === 'playing' && !this.paused) e.preventDefault();
      return;
    }
    if (e.repeat) return;
    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      this.onEscape();
    } else if (code === 'KeyM') {
      this.toggleMute();
    } else if (code === 'KeyR') {
      if (this.mode === 'playing' && !this.paused) this.resetToRoad();
    } else if (code === 'KeyE') {
      if (this.mode === 'playing' && !this.paused) this.tryStartNearEvent();
      else if (this.mode === 'title') this.startDriving();
    } else if (code === 'Enter') {
      if (tag === 'BUTTON') return;
      this.onEnter();
    }
  }

  onEscape() {
    if (this.finishOpen) {
      this.closeFinish();
      return;
    }
    if (this.mode === 'playing') this.setPaused(!this.paused);
  }

  onEnter() {
    if (this.mode === 'title') this.startDriving();
    else if (this.finishOpen) this.closeFinish();
    else if (this.paused) this.setPaused(false);
    else if (this.nearEvent) this.tryStartNearEvent();
  }

  bindResize() {
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => this.resize());
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => this.resize());
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.container);
    }
  }

  readInput() {
    const k = this.keys;
    const t = this.touch;
    return {
      left: k.has('KeyA') || k.has('ArrowLeft') || t.left,
      right: k.has('KeyD') || k.has('ArrowRight') || t.right,
      gas: k.has('KeyW') || k.has('ArrowUp') || t.gas,
      brake: k.has('KeyS') || k.has('ArrowDown') || t.brake,
      handbrake: k.has('Space') || t.handbrake,
    };
  }

  // -------------------------------------------------------------------------
  // Mode changes
  // -------------------------------------------------------------------------
  startDriving() {
    if (this.mode === 'playing') return;
    this.mode = 'playing';
    this.paused = false;
    this.finishOpen = false;
    this.audio.start();
    this.clearInputs();
    this.hud.showTitle(false);
    this.hud.setPrompt(null);
    this.orbitSnap = false;
    this.lastTime = performance.now();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.hud.toast(this.coarse ? 'FOLLOW THE ARROW · START THE SPRINT' : 'FOLLOW THE ARROW · PRESS E AT THE MARKER', 'info');
  }

  setPaused(paused) {
    if (this.mode !== 'playing') return;
    if (paused && this.finishOpen) return;
    this.paused = paused;
    this.hud.showPause(paused);
    if (paused) {
      this.clearInputs();
      this.hud.setPrompt(null);
    }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.lastTime = performance.now();
  }

  returnToTitle() {
    if (this.activeEvent) this.exitEvent();
    this.finishOpen = false;
    this.finishPayload = null;
    this.hud.hideFinish();
    this.paused = false;
    this.hud.showPause(false);
    this.mode = 'title';
    this.clearInputs();
    this.hud.setPrompt(null);
    this.markers.clear();
    this.orbitSnap = true;
    this.hud.showTitle(true);
  }

  toggleMute() {
    this.save.muted = !this.save.muted;
    persistSave(this.save);
    this.audio.setMuted(this.save.muted);
    this.hud.setMuted(this.save.muted);
    if (this.mode === 'playing' && !this.finishOpen) {
      this.hud.toast(this.save.muted ? 'SOUND OFF' : 'SOUND ON', 'info');
    }
  }

  // -------------------------------------------------------------------------
  // Events, traps, zone and boards
  // -------------------------------------------------------------------------
  tryStartNearEvent() {
    if (this.mode !== 'playing' || this.paused || this.finishOpen || this.activeEvent) return;
    if (!this.nearEvent) return;
    this.startEvent(this.nearEvent.id);
  }

  startEvent(id) {
    const ev = this.world.eventDefs.find((e) => e.id === id);
    if (!ev) return;
    if (this.paused) {
      this.paused = false;
      this.hud.showPause(false);
    }
    this.finishOpen = false;
    this.finishPayload = null;
    this.hud.hideFinish();
    this.clearInputs();

    this.activeEvent = ev;
    this.race = {
      phase: 'countdown', event: ev, cpIndex: 0, time: 0, countdown: 3.0, lastShown: 3, goTimer: 0,
    };
    this.nearEvent = null;
    this.hud.setPrompt(null);
    this.zone.active = false;
    this.zone.cooldown = 2.5;
    for (const k of Object.keys(this.trapState)) this.trapState[k].cooldown = 2.5;

    const fx = Math.sin(ev.start.heading);
    const fz = Math.cos(ev.start.heading);
    this.car.reset(ev.start.x - fx * 4.2, ev.start.z - fz * 4.2, ev.start.heading);
    this.skids.clear();
    this.snapCameraBehind();
    this.hud.setCountdown('3', 'GET READY', false);
    this.hud.showCountdown(true);
    const best = this.save.events[ev.id];
    this.hud.toast(
      `${ev.name.toUpperCase()} · ${typeof best === 'number' ? `BEST ${formatTime(best)}` : 'FIRST RUN'}`,
      'info',
    );
  }

  tickCountdown(dt) {
    const r = this.race;
    r.countdown -= dt;
    if (r.countdown > 0) {
      const n = Math.max(1, Math.ceil(r.countdown));
      if (n !== r.lastShown) {
        r.lastShown = n;
        this.hud.setCountdown(String(n), 'GET READY', false);
      }
    } else {
      r.phase = 'racing';
      r.goTimer = 0.95;
      this.hud.setCountdown('GO!', 'FULL THROTTLE', true);
      this.lastTime = performance.now();
    }
  }

  checkCheckpoints() {
    const ev = this.activeEvent;
    if (!ev || this.race.phase !== 'racing') return;
    const cp = ev.checkpoints[this.race.cpIndex];
    if (!cp) return;
    const dx = this.car.pos.x - cp.x;
    const dz = this.car.pos.z - cp.z;
    if (dx * dx + dz * dz <= ev.radius * ev.radius) {
      this.race.cpIndex++;
      if (this.race.cpIndex >= ev.checkpoints.length) this.finishEvent();
      else {
        // Small hit confirmation; the HUD shows the next checkpoint.
        this.skids.update(0);
      }
    }
  }

  finishEvent() {
    const ev = this.activeEvent;
    if (!ev) return;
    const time = this.race.time;
    const prev = this.save.events[ev.id];
    const isBest = typeof prev !== 'number' || time < prev;
    if (isBest) {
      this.save.events[ev.id] = Math.round(time * 100) / 100;
      persistSave(this.save);
    }
    this.finishPayload = { ev, time, prev: typeof prev === 'number' ? prev : null, isBest };
    this.activeEvent = null;
    this.race.phase = 'idle';
    this.race.goTimer = 0;
    this.finishOpen = true;
    this.nearEvent = null;
    this.zone.active = false;
    this.hud.setPrompt(null);
    this.hud.showCountdown(false);
    this.hud.showFinish(this.finishPayload);
    this.hud.updateTitleProgress();
  }

  closeFinish() {
    if (!this.finishOpen) return;
    this.finishOpen = false;
    this.finishPayload = null;
    this.hud.hideFinish();
    this.clearInputs();
    this.lastTime = performance.now();
  }

  exitEvent() {
    if (!this.activeEvent) return;
    this.activeEvent = null;
    this.race.phase = 'idle';
    this.race.goTimer = 0;
    this.zone.active = false;
    this.hud.showCountdown(false);
    this.hud.setPrompt(null);
    this.nearEvent = null;
    this.clearInputs();
  }

  checkEventStart() {
    if (this.activeEvent || this.finishOpen) {
      if (this.nearEvent) {
        this.nearEvent = null;
        this.hud.setPrompt(null);
      }
      return;
    }
    let near = null;
    let best = 11.5;
    for (const ev of this.world.eventDefs) {
      const d = Math.hypot(ev.start.x - this.car.pos.x, ev.start.z - this.car.pos.z);
      if (d < best) {
        best = d;
        near = ev;
      }
    }
    if ((near && near.id) !== (this.nearEvent && this.nearEvent.id)) {
      this.nearEvent = near;
      this.hud.setPrompt(near);
    }
  }

  handleBoardHits() {
    const hits = this.boards.check(this.car);
    if (!hits.length) return;
    for (const b of hits) {
      if (!this.save.boards.includes(b.def.id)) this.save.boards.push(b.def.id);
    }
    persistSave(this.save);
    const n = this.boards.smashedCount;
    this.hud.toast(`SOLAR BOARD SMASHED · ${n} / ${this.boards.items.length}`, 'gold');
    if (n === this.boards.items.length) {
      this.hud.toast('ALL 24 BOARDS FOUND · COSTA DORADA IS YOURS', 'gold');
    }
    this.hud.updateTitleProgress();
  }

  checkTraps(dt) {
    for (const t of this.world.trapDefs) {
      const st = this.trapState[t.id];
      st.cooldown = Math.max(0, st.cooldown - dt);
      if (st.cooldown > 0) continue;
      const dx = this.car.pos.x - t.x;
      const dz = this.car.pos.z - t.z;
      if (dx * dx + dz * dz > 7.6 * 7.6) continue;
      const kmh = Math.round(Math.abs(this.car.vLong) * 3.6);
      if (kmh < 20) continue;
      st.cooldown = 9;
      const prev = this.save.traps[t.id] || 0;
      const isBest = kmh > prev;
      if (isBest) {
        this.save.traps[t.id] = kmh;
        persistSave(this.save);
        this.hud.updateTitleProgress();
      }
      this.hud.flash();
      this.hud.toast(
        isBest
          ? `${t.name} · ${kmh} km/h — ${prev > 0 ? 'NEW BEST!' : 'RECORD SET!'}`
          : `${t.name} · ${kmh} km/h · best ${prev} km/h`,
        isBest ? 'gold' : 'cyan',
      );
    }
  }

  checkZone(dt) {
    const z = this.zone;
    const zd = this.world.zoneDef;
    const car = this.car;
    z.cooldown = Math.max(0, z.cooldown - dt);
    if (!z.active) {
      const dx = car.pos.x - zd.start.x;
      const dz = car.pos.z - zd.start.z;
      if (z.cooldown <= 0 && dx * dx + dz * dz < 7.6 * 7.6 && car.speedKmh > 12) {
        z.active = true;
        z.elapsed = 0;
        this.hud.toast('SPEED ZONE · GO! HOLD YOUR SPEED TO THE END GATE', 'cyan');
      }
      return;
    }
    z.elapsed += dt;
    const mx = (zd.start.x + zd.end.x) * 0.5;
    const mz = (zd.start.z + zd.end.z) * 0.5;
    if (Math.hypot(car.pos.x - mx, car.pos.z - mz) > 190) {
      z.active = false;
      z.cooldown = 2;
      return;
    }
    const dx = car.pos.x - zd.end.x;
    const dz = car.pos.z - zd.end.z;
    if (dx * dx + dz * dz < 8.2 * 8.2 && z.elapsed > 1.5) {
      const avg = (zd.length / z.elapsed) * 3.6;
      const prev = this.save.zones[zd.id] || 0;
      const isBest = avg > prev;
      if (isBest) {
        this.save.zones[zd.id] = Math.round(avg * 10) / 10;
        persistSave(this.save);
        this.hud.updateTitleProgress();
      }
      z.active = false;
      z.cooldown = 8;
      this.hud.toast(
        isBest
          ? `SPEED ZONE · ${Math.round(avg)} km/h AVG — NEW BEST!`
          : `SPEED ZONE · ${Math.round(avg)} km/h AVG · best ${Math.round(prev)} km/h`,
        isBest ? 'gold' : 'cyan',
      );
    }
  }

  handleBlocked(dt) {
    this.blockToastCooldown = Math.max(0, this.blockToastCooldown - dt);
    if (this.car.blockedWater || this.car.blockedBoundary) {
      if (this.blockToastCooldown <= 0) {
        this.blockToastCooldown = 3.2;
        this.hud.toast(this.car.blockedWater ? 'WATER AHEAD · TURN BACK' : 'MAP EDGE · TURN BACK', 'warn');
      }
    }
  }

  resetToRoad() {
    if (this.mode !== 'playing' || this.finishOpen) return;
    if (this.activeEvent && this.race.phase !== 'racing') return;
    const p = this.world.resetPoint(this.car.pos.x, this.car.pos.z);
    this.car.reset(p.x, p.z, p.heading);
    this.zone.active = false;
    this.zone.cooldown = 1.5;
    for (const k of Object.keys(this.trapState)) this.trapState[k].cooldown = Math.max(this.trapState[k].cooldown, 1.5);
    this.nearEvent = null;
    this.hud.setPrompt(null);
    this.blockToastCooldown = 2;
    this.snapCameraBehind();
    this.paused = false;
    this.hud.showPause(false);
    this.clearInputs();
    this.lastTime = performance.now();
    this.hud.toast(
      this.activeEvent ? 'BACK ON THE ROAD · RACE CONTINUES' : 'BACK ON THE ROAD',
      'info',
    );
  }

  // -------------------------------------------------------------------------
  // Camera
  // -------------------------------------------------------------------------
  snapCameraBehind() {
    const car = this.car;
    const h = car.heading;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const cam = this.camera;
    cam.position.set(car.pos.x - fx * 7.0, car.ySmooth + 2.9, car.pos.z - fz * 7.0);
    cam.position.y = Math.max(cam.position.y, groundHeight(cam.position.x, cam.position.z) + 1.0);
    this.camLook.set(car.pos.x + fx * 4.5, car.ySmooth + 1.25, car.pos.z + fz * 4.5);
    cam.fov = 62;
    cam.updateProjectionMatrix();
    cam.lookAt(this.camLook);
  }

  updateTitleCamera(dt) {
    const car = this.car;
    const cam = this.camera;
    const a = -0.52 + Math.sin(this.time * 0.11) * 0.24;
    const r = this.coarse ? 8.4 : 7.0;
    const titleFov = this.coarse ? 55 : 40;
    const tx = car.pos.x + Math.sin(a) * r;
    const tz = car.pos.z + Math.cos(a) * r;
    const ty = car.ySmooth + 1.9 + Math.sin(this.time * 0.17) * 0.2;
    const base = this._tmpV.set(car.pos.x, car.ySmooth + 0.86, car.pos.z + 0.1);
    if (this.orbitSnap) {
      cam.position.set(tx, ty, tz);
      cam.fov = titleFov;
    } else {
      cam.position.x = damp(cam.position.x, tx, 2.0, dt);
      cam.position.y = damp(cam.position.y, ty, 2.0, dt);
      cam.position.z = damp(cam.position.z, tz, 2.0, dt);
    }
    // Push the car to the right of the frame on wide screens so the title copy has room.
    // On narrow screens the copy sits at the bottom, so aim lower and lift the car to the top.
    const dx = base.x - cam.position.x;
    const dz = base.z - cam.position.z;
    const dl = Math.hypot(dx, dz) || 1;
    const rx = -dz / dl;
    const rz = dx / dl;
    const shift = this.coarse ? 0 : 1.9;
    const lookX = base.x - rx * shift;
    const lookZ = base.z - rz * shift;
    const lookY = base.y - (this.coarse ? 2.2 : 0);
    if (this.orbitSnap) {
      this.camLook.set(lookX, lookY, lookZ);
      this.orbitSnap = false;
    } else {
      this.camLook.x = damp(this.camLook.x, lookX, 2.4, dt);
      this.camLook.y = damp(this.camLook.y, lookY, 2.4, dt);
      this.camLook.z = damp(this.camLook.z, lookZ, 2.4, dt);
      cam.fov = damp(cam.fov, titleFov, 2.2, dt);
    }
    cam.updateProjectionMatrix();
    cam.lookAt(this.camLook);
  }

  updateChaseCamera(dt) {
    const car = this.car;
    const cam = this.camera;
    const speed = Math.abs(car.vLong);
    const sf = clamp(speed / 58, 0, 1);
    const h = car.heading;
    const fwd = { x: Math.sin(h), z: Math.cos(h) };
    const vlen = Math.hypot(car.vel.x, car.vel.z);
    let bx = -fwd.x;
    let bz = -fwd.z;
    let vfx = fwd.x;
    let vfz = fwd.z;
    if (vlen > 2.5) {
      const vdx = car.vel.x / vlen;
      const vdz = car.vel.z / vlen;
      const k = 0.34 * clamp(speed / 12, 0, 1);
      bx = -(fwd.x + (vdx - fwd.x) * k);
      bz = -(fwd.z + (vdz - fwd.z) * k);
      const bl = Math.hypot(bx, bz) || 1;
      bx /= bl;
      bz /= bl;
      vfx = fwd.x + (vdx - fwd.x) * 0.42;
      vfz = fwd.z + (vdz - fwd.z) * 0.42;
      const fl = Math.hypot(vfx, vfz) || 1;
      vfx /= fl;
      vfz /= fl;
    }

    // Portrait phones have a narrow horizontal view, so sit further back.
    const back = (this.coarse ? 8.2 : 6.3) + sf * (this.coarse ? 2.6 : 2.4);
    const height = (this.coarse ? 3.0 : 2.5) + sf * (this.coarse ? 0.45 : 0.4) + (car.onRoad ? 0 : 0.18);
    const px = car.pos.x + bx * back;
    const pz = car.pos.z + bz * back;
    const py = Math.max(car.ySmooth + height, groundHeight(px, pz) + 1.15);
    cam.position.x = damp(cam.position.x, px, 5.2, dt);
    cam.position.y = damp(cam.position.y, py, 5.2, dt);
    cam.position.z = damp(cam.position.z, pz, 5.2, dt);
    const minY = groundHeight(cam.position.x, cam.position.z) + 0.85;
    if (cam.position.y < minY) cam.position.y = minY;

    const lookAhead = 4.2 + sf * 5.2;
    const lx = car.pos.x + vfx * lookAhead;
    const lz = car.pos.z + vfz * lookAhead;
    const ly = car.ySmooth + 1.28;
    this.camLook.x = damp(this.camLook.x, lx, 7.5, dt);
    this.camLook.y = damp(this.camLook.y, ly, 7.5, dt);
    this.camLook.z = damp(this.camLook.z, lz, 7.5, dt);

    const impact = car.impactTimer > 0 ? clamp(car.impactTimer / 0.35, 0, 1) : 0;
    const shake = Math.sin(this.time * 97) * 0.11 * impact;
    const rough = (car.onRoad ? (car.surface === 'dirt' ? 0.4 : 0) : 1) * clamp(speed / 32, 0, 1);
    const rumble = rough * (Math.sin(this.time * 33) * 0.6 + Math.sin(this.time * 51) * 0.4) * 0.035;

    cam.lookAt(this.camLook.x + shake, this.camLook.y + rumble + shake * 0.6, this.camLook.z);
    const targetFov = 60 + sf * 16 + (car.slip > 4 ? 1.5 : 0);
    cam.fov = damp(cam.fov, targetFov, 3.0, dt);
    cam.updateProjectionMatrix();
  }

  // -------------------------------------------------------------------------
  // Markers and per-frame update
  // -------------------------------------------------------------------------
  updateMarkers(dt) {
    const markers = this.markers;
    markers.clear();
    if (this.mode === 'playing' && !this.finishOpen) {
      const ev = this.activeEvent;
      if (ev && (this.race.phase === 'countdown' || this.race.phase === 'racing')) {
        const cps = ev.checkpoints;
        for (let i = this.race.cpIndex; i < cps.length; i++) {
          const cp = cps[i];
          const active = i === Math.min(this.race.cpIndex, cps.length - 1);
          const y = groundHeight(cp.x, cp.z) + ROAD_Y + 0.05;
          markers.place(cp.x, y, cp.z, ev.radius, active ? ev.color : '#41e0cf', active);
        }
      } else if (!ev) {
        for (const def of this.world.eventDefs) {
          const y = groundHeight(def.start.x, def.start.z) + ROAD_Y + 0.05;
          markers.place(def.start.x, y, def.start.z, 8.6, def.color, true);
        }
      }
    }
    markers.update(dt, this.time);
  }

  update(dt) {
    const car = this.car;
    const world = this.world;
    let driving = false;
    let rawInput = EMPTY_INPUT;

    if (this.mode === 'title') {
      car.update(dt, EMPTY_INPUT, false);
      this.updateTitleCamera(dt);
      this.markers.clear();
      this.markers.update(dt, this.time);
    } else {
      this.sessionTime += dt;
      rawInput = this.readInput();

      if (this.finishOpen) {
        car.update(dt, EMPTY_INPUT, false);
      } else if (this.activeEvent && this.race.phase === 'countdown') {
        car.update(dt, EMPTY_INPUT, false);
        this.tickCountdown(dt);
      } else {
        driving = true;
        if (this.activeEvent && this.race.phase === 'racing' && this.race.goTimer > 0) {
          this.race.goTimer -= dt;
          if (this.race.goTimer <= 0) this.hud.showCountdown(false);
        }
        car.update(dt, rawInput, true);
        if (this.activeEvent) {
          this.race.time += dt;
          this.checkCheckpoints();
          if (this.zone.active) this.zone.active = false;
        } else {
          this.checkZone(dt);
        }
        this.handleBoardHits();
        this.checkTraps(dt);
        this.checkEventStart();
        this.handleBlocked(dt);
      }

      this.updateChaseCamera(dt);
      this.updateMarkers(dt);
      this.hud.update(dt);
    }

    this.boards.update(dt, this.time);
    this.dust.update(dt, this.renderer, this.camera);
    this.skids.update(dt);
    world.animate(this.time, dt, this.camera, {
      x: car.pos.x, y: car.ySmooth + 1, z: car.pos.z,
    });
    this.audio.update(dt, car, {
      active: driving && !this.finishOpen && this.mode === 'playing',
      gas: !!rawInput.gas,
      brake: !!rawInput.brake,
      handbrake: !!rawInput.handbrake,
      paused: this.paused,
    });
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    this.resize();
    let dt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);

    if (this.paused) {
      this.audio.update(dt, this.car, {
        active: false, gas: false, brake: false, handbrake: false, paused: true,
      });
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.time += dt;
    this.dt = dt;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.watchDisplay();
  }
}
