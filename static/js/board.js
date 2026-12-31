// Interactive chessboard (click to move, keyboard accessible).
// Rules come from chess.js; this module only draws and collects the user's moves.
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const FILES = 'abcdefgh';
// Use the solid glyph forms for both sides; colour supplies the distinction.
// The outline Unicode forms (♙, ♗, …) are intentionally avoided because some
// fonts render them hollow even when an SVG fill is specified.
const SVG_GLYPHS = { w: { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' }, b: { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' } };
function pieceSVG(type, color) {
  const set = localStorage.getItem('chesslearn-pieces') || 'chessnut';
  if (set === 'chessnut') {
    return `<img class="piece-image" src="/static/pieces/chessnut/${color}${type.toUpperCase()}.svg" alt="" draggable="false">`;
  }
  const fill = color === 'w' ? '#f3ead4' : '#14201d';
  const stroke = color === 'w' ? '#24332c' : '#f3ead4';
  // Familiar Unicode chess forms inside an SVG keep the pieces unmistakable
  // across fonts and browsers while retaining scalable, themeable artwork.
  return `<svg class="piece-svg ${color === 'w' ? 'white' : 'black'} ${set}" viewBox="0 0 100 100" aria-hidden="true"><text x="50" y="78" text-anchor="middle" font-size="78" font-family="DejaVu Sans, Segoe UI Symbol, serif" fill="${fill}" stroke="${set === 'outline' ? fill : stroke}" stroke-width="${set === 'outline' ? 1.5 : 1}" paint-order="stroke">${SVG_GLYPHS[color][type]}</text></svg>`;
}

export class ChessBoard {
  /**
   * @param {HTMLElement} root  container element
   * @param {object} opts  { game, onAttempt(move)->boolean }
   *   onAttempt receives {from,to,promotion?}; it must apply the move to the
   *   game itself and return true if the move was accepted.
   */
  constructor(root, opts = {}) {
    this.root = root;
    this.game = opts.game;
    this.onAttempt = opts.onAttempt || (() => false);
    this.orientation = 'w';
    this.movable = 'both';      // 'w' | 'b' | 'both' | null (locked)
    this.selected = null;
    this.targets = [];
    this.highlights = new Set();
    this.lastMove = null;
    this.focusSq = 'e2';
    this.squares = new Map();
    this.dragFrom = null;
    this.suppressClick = false;
    this._build();
    this.render();
    this._watchBoardSize();
    window.addEventListener('chesslearn-pieces-changed', () => this.render());
  }

  _watchBoardSize() {
    const sync = () => {
      const rect = this.root.getBoundingClientRect();
      if (rect.width && Math.abs(rect.height - rect.width) > 1) this.root.style.height = `${rect.width}px`;
    };
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    if (window.ResizeObserver) {
      this._boardResizeObserver = new ResizeObserver(sync);
      this._boardResizeObserver.observe(this.root);
    }
  }

  _build() {
    this.root.classList.add('board');
    this.root.setAttribute('role', 'grid');
    this.root.setAttribute('aria-label', 'Chessboard');
    this.root.innerHTML = '';
    this.grid = document.createElement('div');
    this.grid.className = 'board-grid';
    this.root.appendChild(this.grid);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sq';
        b.addEventListener('click', () => this._click(b.dataset.sq));
        b.addEventListener('keydown', (e) => this._key(e, b.dataset.sq));
        b.addEventListener('pointerdown', (e) => this._pointerDown(e, b));
        b.addEventListener('pointermove', (e) => this._pointerMove(e));
        b.addEventListener('pointerup', (e) => this._pointerUp(e, b));
        b.addEventListener('pointercancel', () => this._endDrag());
        this.grid.appendChild(b);
      }
    }
    this.status = document.createElement('div');
    this.status.className = 'sr-only';
    this.status.setAttribute('aria-live', 'polite');
    this.root.appendChild(this.status);
  }

  /** Square name at display position (row r, col c from the top-left). */
  _nameAt(r, c) {
    const file = this.orientation === 'w' ? c : 7 - c;
    const rank = this.orientation === 'w' ? 8 - r : r + 1;
    return FILES[file] + rank;
  }

  setGame(game) { this.game = game; this.clearSelection(); this.render(); }
  setOrientation(o) { this.orientation = o; this.render(); }
  flip() { this.setOrientation(this.orientation === 'w' ? 'b' : 'w'); }
  setMovable(m) { this.movable = m; this.clearSelection(); this.render(); }
  setHighlights(list) { this.highlights = new Set(list || []); this.render(); }
  setLastMove(m) { this.lastMove = m ? [m.from, m.to] : null; this.render(); }
  clearSelection() { this.selected = null; this.targets = []; }
  announce(text) { this.status.textContent = text; }

  render() {
    const g = this.game;
    const buttons = this.grid.children;
    const inCheckSq = g && g.inCheck() ? this._kingSquare(g.turn()) : null;
    const targetMap = new Map(this.targets.map((m) => [m.to, m]));
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const b = buttons[r * 8 + c];
        const sq = this._nameAt(r, c);
        this.squares.set(sq, b);
        const file = FILES.indexOf(sq[0]);
        const rank = Number(sq[1]);
        const piece = g ? g.get(sq) : null;
        b.dataset.sq = sq;
        const dark = (file + rank) % 2 === 1; // a1 (file 0, rank 1) is dark
        let cls = 'sq ' + (dark ? 'dark' : 'light');
        if (this.selected === sq) cls += ' selected';
        if (this.lastMove && this.lastMove.includes(sq)) cls += ' last';
        if (this.highlights.has(sq)) cls += ' hint';
        if (inCheckSq === sq) cls += ' check';
        if (targetMap.has(sq)) cls += targetMap.get(sq).captured || targetMap.get(sq).flags.includes('e') ? ' target capture' : ' target';
        b.className = cls;
        b.setAttribute('role', 'gridcell');
        b.tabIndex = sq === this.focusSq ? 0 : -1;
        const label = piece ? `${sq}, ${piece.color === 'w' ? 'white' : 'black'} ${NAMES[piece.type]}` : `${sq}, empty`;
        b.setAttribute('aria-label', label);
        b.innerHTML = '';
        if (piece) { const wrap = document.createElement('span'); wrap.className = 'piece-enter'; wrap.innerHTML = pieceSVG(piece.type, piece.color); b.appendChild(wrap); }
        // coordinates on the outer edge
        if (c === 0) { const n = document.createElement('i'); n.className = 'coord rank'; n.textContent = rank; n.setAttribute('aria-hidden', 'true'); b.appendChild(n); }
        if (r === 7) { const n = document.createElement('i'); n.className = 'coord file'; n.textContent = sq[0]; n.setAttribute('aria-hidden', 'true'); b.appendChild(n); }
      }
    }
  }

  _kingSquare(color) {
    for (const row of this.game.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
    return null;
  }

  _canMove(piece) {
    if (!piece || !this.game || this.movable === null) return false;
    if (piece.color !== this.game.turn()) return false;
    return this.movable === 'both' || this.movable === piece.color;
  }

  _click(sq) {
    if (this.suppressClick) { this.suppressClick = false; return; }
    if (this.skipClick === sq) { this.skipClick = null; return; }
    this.focusSq = sq;
    if (this.movable === null || !this.game) return;
    const target = this.targets.find((m) => m.to === sq);
    if (this.selected && target) { this._attempt(target); return; }
    const piece = this.game.get(sq);
    if (this._canMove(piece) && this.selected !== sq) {
      this.selected = sq;
      this.targets = this.game.moves({ square: sq, verbose: true });
      this.announce(`${this.targets.length} legal moves from ${sq}`);
    } else {
      this.clearSelection();
    }
    this.render();
    this._refocus(sq);
  }

  _refocus(sq) {
    const el = this.grid.querySelector(`[data-sq="${sq}"]`);
    if (el) el.focus({ preventScroll: true });
  }

  async _attempt(m) {
    const from = m.from, to = m.to;
    let promotion;
    if (this.targets.some((t) => t.to === to && t.promotion)) promotion = await this._askPromotion();
    this.clearSelection();
    const ok = this.onAttempt({ from, to, promotion });
    this.render();
    this._refocus(ok ? to : from);
  }

  _askPromotion() {
    return new Promise((resolve) => {
      const color = this.game.turn();
      const dlg = document.createElement('div');
      dlg.className = 'promo';
      dlg.setAttribute('role', 'dialog');
      dlg.setAttribute('aria-label', 'Choose a piece for promotion');
      for (const t of ['q', 'r', 'b', 'n']) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', NAMES[t]);
        b.innerHTML = pieceSVG(t, color);
        b.addEventListener('click', () => { dlg.remove(); resolve(t); });
        dlg.appendChild(b);
      }
      this.root.appendChild(dlg);
      dlg.querySelector('button').focus();
    });
  }

  _pointerDown(e, button) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.movable === null || !this.game) return;
    const piece = this.game.get(button.dataset.sq);
    if (!this._canMove(piece)) return;
    this.dragFrom = button.dataset.sq;
    this.dragStart = { x: e.clientX, y: e.clientY };
    this.dragging = false;
    button.setPointerCapture?.(e.pointerId);
    if (this.selected !== this.dragFrom) { this._click(this.dragFrom); this.skipClick = this.dragFrom; }
    else this.skipClick = null;
  }

  _pointerMove(e) {
    if (!this.dragFrom) return;
    if (!this.dragging) {
      const dx = e.clientX - this.dragStart.x, dy = e.clientY - this.dragStart.y;
      if (Math.hypot(dx, dy) <= 6) return;
      const source = this.squares.get(this.dragFrom) || this.grid.querySelector(`[data-sq="${this.dragFrom}"]`);
      const artwork = source?.querySelector('.piece-image, .piece-svg');
      if (!source || !artwork) return;
      const size = source.getBoundingClientRect().width * 1.15;
      this.dragGhost = document.createElement('div');
      this.dragGhost.className = 'drag-ghost';
      this.dragGhost.style.width = `${size}px`;
      this.dragGhost.style.height = `${size}px`;
      this.dragGhost.appendChild(artwork.cloneNode(true));
      document.body.appendChild(this.dragGhost);
      source.classList.add('dragging');
      this.dragging = true;
    }
    this.dragGhost.style.transform = `translate(${e.clientX - this.dragGhost.offsetWidth / 2}px, ${e.clientY - this.dragGhost.offsetHeight / 2}px)`;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sq');
    this.grid.querySelectorAll('.drop-target').forEach((sq) => sq.classList.remove('drop-target'));
    if (under && this.targets.some((m) => m.to === under.dataset.sq)) under.classList.add('drop-target');
    e.preventDefault();
  }

  _pointerUp(e, button) {
    if (!this.dragFrom) return;
    if (!this.dragging) { this.dragFrom = null; return; }
    const to = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sq')?.dataset.sq || button.dataset.sq;
    const target = this.targets.find((m) => m.to === to);
    this._endDrag();
    this.suppressClick = true;
    setTimeout(() => { this.suppressClick = false; }, 0);
    if (target) this._attempt(target);
  }

  _endDrag() {
    this.dragGhost?.remove();
    this.dragGhost = null;
    this.grid?.querySelectorAll('.dragging, .drop-target').forEach((sq) => sq.classList.remove('dragging', 'drop-target'));
    this.dragFrom = null;
    this.dragging = false;
    this.skipClick = null;
  }

  _key(e, sq) {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]);
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const d = dirs[e.key];
    if (!d) { if (e.key === 'Escape') { this.clearSelection(); this.render(); } return; }
    e.preventDefault();
    // arrows follow the screen direction, so flip when Black is at the bottom
    const k = this.orientation === 'w' ? 1 : -1;
    const nf = f + d[0] * k, nr = r + d[1] * k;
    if (nf < 0 || nf > 7 || nr < 1 || nr > 8) return;
    this.focusSq = FILES[nf] + nr;
    this.render();
    this._refocus(this.focusSq);
  }
}
