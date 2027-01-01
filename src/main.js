import './style.css';
import './hud.css';
import { Game } from './game.js';

function showFatal(err, opts = {}) {
  const box = document.getElementById('fatal');
  if (!box) return;
  box.classList.remove('hidden');
  box.innerHTML = '';
  const h = document.createElement('strong');
  h.textContent = opts.title || 'Solara could not start.';
  const p = document.createElement('p');
  p.textContent = opts.text || 'This game needs WebGL 2. Try a current desktop or mobile browser, and turn on hardware acceleration.';
  const pre = document.createElement('pre');
  pre.textContent = String((err && err.message) || err);
  box.append(h, p, pre);
}

window.addEventListener('solara-display-failed', (e) => {
  showFatal(new Error(e.detail || 'The 3D view is not drawing.'), {
    title: 'The 3D view is black on this phone.',
    text: 'Open the same link in Chrome, not inside the app. If it is already Chrome, send this text to report the problem:',
  });
});

function boot() {
  if (!window.WebGL2RenderingContext) {
    showFatal(new Error('WebGL 2 is not available in this browser.'));
    return;
  }
  try {
    const root = document.getElementById('game-root');
    const game = new Game(root);
    window.__solara = game;
  } catch (err) {
    console.error(err);
    showFatal(err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
