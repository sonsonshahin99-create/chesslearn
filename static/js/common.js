// Small helpers shared by all pages.
export function loggedIn() { return document.body.dataset.loggedIn === '1'; }

export async function api(path, options = {}) {
  const init = { credentials: 'same-origin', headers: {}, ...options };
  if (init.body && typeof init.body !== 'string') {
    init.body = JSON.stringify(init.body);
    init.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch (_) { /* no body */ }
  return { ok: res.ok, status: res.status, data };
}

/** Record progress on the server; silently ignored when logged out. */
export async function record(path, body) {
  if (!loggedIn()) return false;
  try { return (await api(path, { method: 'POST', body })).ok; } catch (_) { return false; }
}

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Tiny, safe markup: **bold** and *italic* only. */
export function richText(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
}

export function setText(el, text) { el.textContent = text; }

// Persist the small visual preferences shared by every page. These controls are
// intentionally framework-free so they also work on the lesson and puzzle pages.
export function setupPreferences() {
  const root = document.documentElement;
  let savedTheme = null;
  let savedBoard = null;
  try { savedTheme = localStorage.getItem('chesslearn-theme'); savedBoard = localStorage.getItem('chesslearn-board'); } catch (_) { /* storage disabled */ }
  if (!savedTheme) savedTheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  savedBoard = savedBoard || 'wood';
  root.dataset.theme = savedTheme;
  root.dataset.boardTheme = savedBoard;
  const theme = document.getElementById('theme-toggle');
  const sound = document.getElementById('sound-toggle');
  const board = document.getElementById('board-theme');
  const pieces = document.getElementById('piece-set');
  const icon = (button, name) => {
    button.querySelector('use')?.setAttribute('href', `/static/icons/sprite.svg#${name}`);
  };
  if (theme) {
    icon(theme, savedTheme === 'dark' ? 'sun' : 'moon');
    theme.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next; try { localStorage.setItem('chesslearn-theme', next); } catch (_) { /* storage disabled */ }
      icon(theme, next === 'dark' ? 'sun' : 'moon');
    });
  }
  if (sound) {
    const update = () => { let muted = false; try { muted = localStorage.getItem('chesslearn-muted') === '1'; } catch (_) {} icon(sound, muted ? 'volume-x' : 'volume-2'); sound.setAttribute('aria-pressed', String(muted)); };
    sound.addEventListener('click', () => { try { localStorage.setItem('chesslearn-muted', localStorage.getItem('chesslearn-muted') === '1' ? '0' : '1'); } catch (_) {} update(); }); update();
  }
  if (board) { board.value = savedBoard; board.addEventListener('change', () => { root.dataset.boardTheme = board.value; try { localStorage.setItem('chesslearn-board', board.value); } catch (_) {} }); }
  if (pieces) {
    // Older versions offered an Outline value; migrate it to the new default.
    let savedPieces = null; try { savedPieces = localStorage.getItem('chesslearn-pieces'); } catch (_) {}
    pieces.value = savedPieces === 'classic' ? 'classic' : 'chessnut';
    try { localStorage.setItem('chesslearn-pieces', pieces.value); } catch (_) {}
  }
  if (pieces) pieces.addEventListener('change', () => {
    try { localStorage.setItem('chesslearn-pieces', pieces.value); } catch (_) {}
    window.dispatchEvent(new Event('chesslearn-pieces-changed'));
  });
}

/** Keep the mobile menu keyboard-accessible and dismissible. */
export function setupMenu() {
  const button = document.getElementById('menu-toggle');
  const menu = document.getElementById('site-menu');
  if (!button || !menu) return;
  const close = () => {
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', 'Open menu');
    menu.classList.remove('open');
  };
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    menu.classList.toggle('open', open);
    if (open) menu.querySelector('a')?.focus();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.classList.contains('open')) {
      close();
      button.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!menu.contains(event.target) && !button.contains(event.target)) close();
  });
  menu.addEventListener('click', (event) => { if (event.target.closest('a')) close(); });
}

function setupWelcome() {
  const overlay = document.getElementById('welcome-overlay');
  if (!overlay) return;
  let seen = false;
  try { seen = localStorage.getItem('chesslearn-welcome-seen') === '1'; } catch (_) { /* storage disabled */ }
  if (seen) return;
  overlay.hidden = false;
  const dismiss = () => {
    overlay.hidden = true;
    try { localStorage.setItem('chesslearn-welcome-seen', '1'); } catch (_) { /* storage disabled */ }
  };
  document.getElementById('dismiss-welcome')?.addEventListener('click', dismiss);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) dismiss(); });
}

export function soundsMuted() { try { return localStorage.getItem('chesslearn-muted') === '1'; } catch (_) { return false; } }
export function playSound(kind) {
  if (soundsMuted() || !window.AudioContext) return;
  try {
    const ctx = window.__chessAudio || (window.__chessAudio = new AudioContext());
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    const frequencies = { move: 360, capture: 220, check: 620, end: 160 };
    osc.frequency.value = frequencies[kind] || frequencies.move; osc.type = kind === 'check' ? 'sine' : 'triangle';
    gain.gain.setValueAtTime(.0001, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(.08, ctx.currentTime + .01); gain.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + .16);
    osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + .18);
  } catch (_) { /* audio is an enhancement; never block a move */ }
}

// Some pages import this module while the base template also loads it directly.
// A page must bind shared controls only once, regardless of module URL caching.
if (!window.__chessLearnCommonReady) {
  window.__chessLearnCommonReady = true;
  setupPreferences();
  setupMenu();
  setupWelcome();
}
