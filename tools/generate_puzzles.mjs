// Puzzle generator. Every puzzle it writes has been checked by the chess engine:
//   mate puzzles     -> exact forced-mate search (static/js/ai.js: mateMoves)
//   tactic puzzles   -> the best move is UNIQUE and wins material (puzzle_engine.mjs)
//   endgame puzzles  -> exact king-and-pawn solver (tests/kpk.mjs)
// Usage: node tools/generate_puzzles.mjs <theme> <count> <seed>   (JSON on stdout)
import { Chess } from '../static/js/vendor/chess.js';
import { mateMoves, stubbornReply } from '../static/js/ai.js';
import { analyseTactic, buildSolution, scoreMoves, key, NAMES, VALUE, material } from './puzzle_engine.mjs';
import { judge, judgeMoves } from '../tests/kpk.mjs';

const [theme, countArg, seedArg] = process.argv.slice(2);
const COUNT = Number(countArg || 5);
let seed = Number(seedArg || 1) >>> 0;
const rng = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ------------------------------------------------------------------ board helpers
const FILES = 'abcdefgh';
const name = (f, r) => FILES[f] + (r + 1);
const inside = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8;
const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

class Cells {
  constructor() { this.m = new Map(); }
  has(f, r) { return this.m.has(name(f, r)); }
  get(f, r) { return this.m.get(name(f, r)); }
  put(f, r, ch) { if (!inside(f, r) || this.has(f, r)) return false; this.m.set(name(f, r), ch); return true; }
  free(f, r) { return inside(f, r) && !this.has(f, r); }
  // is the straight path strictly between two squares empty?
  clear(f1, r1, f2, r2) {
    const df = Math.sign(f2 - f1), dr = Math.sign(r2 - r1);
    for (let f = f1 + df, r = r1 + dr; f !== f2 || r !== r2; f += df, r += dr) if (this.has(f, r)) return false;
    return true;
  }
  fen(turn) {
    const rows = [];
    for (let r = 7; r >= 0; r--) {
      let row = '', empty = 0;
      for (let f = 0; f < 8; f++) {
        const ch = this.get(f, r);
        if (ch) { if (empty) row += empty; empty = 0; row += ch; } else empty++;
      }
      rows.push(row + (empty || ''));
    }
    return `${rows.join('/')} ${turn} - - 0 1`;
  }
}
const piece = (type, color) => (color === 'w' ? type.toUpperCase() : type.toLowerCase());
const other = (c) => (c === 'w' ? 'b' : 'w');

function randomFree(cells, filter = () => true, tries = 200) {
  for (let i = 0; i < tries; i++) { const f = ri(0, 7), r = ri(0, 7); if (cells.free(f, r) && filter(f, r)) return [f, r]; }
  return null;
}
const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

function addKing(cells, color, awayFrom = []) {
  const s = randomFree(cells, (f, r) => awayFrom.every((p) => cheb([f, r], p) >= 3));
  if (!s) return null; cells.put(s[0], s[1], piece('k', color)); return s;
}
function addPawns(cells, color, n) {
  for (let i = 0; i < n; i++) {
    const s = randomFree(cells, (f, r) => (color === 'w' ? r >= 1 && r <= 5 : r >= 2 && r <= 6));
    if (s) cells.put(s[0], s[1], piece('p', color));
  }
}

/** Build a Chess object if the position is legal and the side NOT to move is not in check. */
function legal(cells, turn) {
  try {
    const fen = cells.fen(turn);
    const g = new Chess(fen);
    const flipped = new Chess(fen.replace(` ${turn} `, ` ${other(turn)} `));
    if (flipped.inCheck()) return null;
    if (g.moves().length === 0) return null;
    return fen;
  } catch (e) { return null; }
}

const seen = new Set();
const results = [];
const san = (fen, k) => { const g = new Chess(fen); const [f, t] = [k.slice(0, 2), k.slice(3, 5)]; return g.moves({ verbose: true }).find((m) => m.from === f && m.to === t && (!k[5] || m.promotion === k[5])); };

function pieceName(ch) { return NAMES[ch.toLowerCase()]; }

// ------------------------------------------------------------------ tactic finishing
const STATS = { built: 0, legal: 0, cheap: 0, quick: 0, full: 0 };
function finishTactic(cells, turn, expectedKey, info) {
  STATS.built++;
  const fen = legal(cells, turn);
  if (fen) STATS.legal++;
  if (!fen || seen.has(fen.split(' ')[0])) return false;
  // Stage 0: very cheap screen at depth 2 (with capture search). Stage 1: depth 3. Stage 2: depth 4.
  const cheap = analyseTactic(fen, { depth: 2, minGain: (info.minGain ?? 2) - 0.5, margin: 1 });
  if (!cheap || key(cheap.best) !== expectedKey) return false;
  STATS.cheap++;
  const quick = analyseTactic(fen, { depth: 3, minGain: info.minGain ?? 2, margin: 1.5 });
  if (!quick || key(quick.best) !== expectedKey) return false;
  STATS.quick++;
  const full = analyseTactic(fen, { depth: 4, minGain: info.minGain ?? 2, margin: 1.5 });
  if (!full || key(full.best) !== expectedKey) return false;
  const solution = buildSolution(fen, full.best, 4, 2);
  const g = new Chess(fen);
  const lineSan = [];
  for (const k of solution) { const m = san(g.fen(), k); lineSan.push(m); g.move(m); }
  const first = lineSan[0];
  const last = lineSan[lineSan.length - 1];
  const gainText = lineSan.length >= 3 && last.captured ? ` After the reply, ${last.san} wins the ${NAMES[last.captured]}.` : '';
  seen.add(fen.split(' ')[0]);
  results.push({
    theme: info.theme, difficulty: info.difficulty, type: 'sequence', fen, solution, answer: solution[0],
    hint: info.hint,
    explanation: info.explain(first, lineSan) + gainText,
  });
  return true;
}

// ------------------------------------------------------------------ themes
function genFork() {
  const type = pick(['n', 'n', 'n', 'p', 'b', 'q']);
  const color = pick(['w', 'b']), enemy = other(color);
  const cells = new Cells();
  const S = [ri(1, 6), ri(1, 6)];
  let A, targets;
  const dirOf = (t) => (t === 'n' ? KN : t === 'b' ? DIAG : [...ORTHO, ...DIAG]);
  if (type === 'p') {
    const dir = color === 'w' ? 1 : -1;
    S[1] = color === 'w' ? ri(3, 5) : ri(2, 4);
    A = [S[0], S[1] - dir];
    targets = [[S[0] - 1, S[1] + dir], [S[0] + 1, S[1] + dir]];
  } else if (type === 'n') {
    const sq = shuffle(KN.map(([a, b]) => [S[0] + a, S[1] + b]).filter(([f, r]) => inside(f, r)));
    targets = sq.slice(0, 2);
    const starts = shuffle(KN.map(([a, b]) => [S[0] + a, S[1] + b]).filter(([f, r]) => inside(f, r) && !targets.some((t) => t[0] === f && t[1] === r)));
    A = starts.find(([f, r]) => !targets.some(([tf, tr]) => KN.some(([a, b]) => f + a === tf && r + b === tr)));
  } else {
    const dirs = shuffle(dirOf(type));
    const d1 = dirs[0], d2 = dirs.find((d) => !(d[0] === d1[0] && d[1] === d1[1]) && !(d[0] === -d1[0] && d[1] === -d1[1]));
    const t1 = [S[0] + d1[0] * ri(1, 4), S[1] + d1[1] * ri(1, 4)], t2 = [S[0] + d2[0] * ri(1, 4), S[1] + d2[1] * ri(1, 4)];
    targets = [t1, t2];
    const d3 = dirs.find((d) => d !== d1 && d !== d2 && !(d[0] === -d1[0] && d[1] === -d1[1]) && !(d[0] === -d2[0] && d[1] === -d2[1])) || dirs[2];
    A = [S[0] - d3[0] * ri(2, 4), S[1] - d3[1] * ri(2, 4)];
    if (type === 'b' && (d3[0] === 0 || d3[1] === 0)) return false;
  }
  if (!A || !inside(A[0], A[1]) || targets.some(([f, r]) => !inside(f, r))) return false;
  const pairs = type === 'n' ? [['k', 'q'], ['k', 'r'], ['q', 'r'], ['r', 'r'], ['q', 'b'], ['k', 'b']]
    : type === 'p' ? [['r', 'r'], ['q', 'r'], ['r', 'b'], ['r', 'n'], ['q', 'n'], ['b', 'n']]
      : [['r', 'r'], ['q', 'r'], ['k', 'r'], ['k', 'q'], ['r', 'n'], ['q', 'b']];
  const pair = pick(pairs);
  if (!cells.put(A[0], A[1], piece(type, color))) return false;
  if (!cells.put(targets[0][0], targets[0][1], piece(pair[0], enemy))) return false;
  if (!cells.put(targets[1][0], targets[1][1], piece(pair[1], enemy))) return false;
  if (cells.has(S[0], S[1])) return false;
  if (type !== 'p' && type !== 'n' && !cells.clear(A[0], A[1], S[0], S[1])) return false;
  const fixed = [A, ...targets];
  if (!pair.includes('k') && !addKing(cells, enemy, [...fixed, S])) return false;
  if (!addKing(cells, color, [...fixed, S])) return false;
  addPawns(cells, color, ri(0, 2)); addPawns(cells, enemy, ri(0, 2));
  const exp = `${name(...A)}-${name(...S)}`;
  const label = { n: 'Knight', p: 'Pawn', b: 'Bishop', q: 'Queen' }[type];
  return finishTactic(cells, color, exp, {
    theme: `${label} fork`, difficulty: type === 'q' || type === 'b' ? 2 : 1,
    hint: 'One move attacks two valuable pieces at once. Look for a square that hits both.',
    explain: (m) => `${m.san} forks the ${NAMES[pair[0]]} on ${name(...targets[0])} and the ${NAMES[pair[1]]} on ${name(...targets[1])}. The opponent can only save one of them.`,
  });
}

function lineSetup(types) {
  // returns an attacker type and a direction suitable for it
  const t = pick(types);
  const d = t === 'r' ? pick(ORTHO) : t === 'b' ? pick(DIAG) : pick([...ORTHO, ...DIAG]);
  return [t, d];
}

function genSkewer() {
  const color = pick(['w', 'b']), enemy = other(color);
  const [type, d] = lineSetup(['r', 'b', 'q']);
  const S = [ri(0, 7), ri(0, 7)];
  const k1 = ri(1, 3), k2 = ri(1, 3);
  const X = [S[0] + d[0] * k1, S[1] + d[1] * k1], Y = [X[0] + d[0] * k2, X[1] + d[1] * k2];
  if (!inside(...X) || !inside(...Y)) return false;
  const front = pick(['k', 'k', 'q']);
  const back = front === 'k' ? pick(['q', 'r', 'r', 'b']) : pick(['r', 'b']);
  const cells = new Cells();
  const perps = (type === 'r' ? ORTHO : type === 'b' ? DIAG : [...ORTHO, ...DIAG]).filter((p) => !(p[0] === d[0] && p[1] === d[1]) && !(p[0] === -d[0] && p[1] === -d[1]));
  const pd = pick(perps), dist = ri(2, 5);
  const A = [S[0] + pd[0] * dist, S[1] + pd[1] * dist];
  if (!inside(...A)) return false;
  if (!cells.put(...A, piece(type, color)) || !cells.put(...X, piece(front, enemy)) || !cells.put(...Y, piece(back, enemy))) return false;
  if (cells.has(...S) || !cells.clear(A[0], A[1], S[0], S[1])) return false;
  if (front !== 'k' && !addKing(cells, enemy, [A, X, Y, S])) return false;
  if (!addKing(cells, color, [A, X, Y, S])) return false;
  addPawns(cells, color, ri(0, 2)); addPawns(cells, enemy, ri(0, 2));
  return finishTactic(cells, color, `${name(...A)}-${name(...S)}`, {
    theme: 'Skewer', difficulty: front === 'k' ? 2 : 3,
    hint: 'Attack the more valuable piece so that it must move, and take what stands behind it.',
    explain: (m) => `${m.san} attacks the ${NAMES[front]} on ${name(...X)}. When it moves away, the ${NAMES[back]} on ${name(...Y)} is attacked: that is a skewer.`,
  });
}

function genPin() {
  const color = pick(['w', 'b']), enemy = other(color);
  const [type, d] = lineSetup(['r', 'b', 'q']);
  const S = [ri(0, 7), ri(0, 7)];
  const P = [S[0] + d[0] * ri(1, 3), S[1] + d[1] * ri(1, 3)];
  const k = Math.max(Math.abs(P[0] - S[0]), Math.abs(P[1] - S[1]));
  const K = [P[0] + d[0] * ri(1, 3), P[1] + d[1] * ri(1, 3)];
  if (!inside(...P) || !inside(...K)) return false;
  const pinned = pick(['n', 'n', 'b', 'r', 'q']);
  const cells = new Cells();
  const perps = (type === 'r' ? ORTHO : type === 'b' ? DIAG : [...ORTHO, ...DIAG]).filter((p) => !(p[0] === d[0] && p[1] === d[1]) && !(p[0] === -d[0] && p[1] === -d[1]));
  const pd = pick(perps);
  const A = [S[0] + pd[0] * ri(2, 5), S[1] + pd[1] * ri(2, 5)];
  if (!inside(...A)) return false;
  if (!cells.put(...A, piece(type, color)) || !cells.put(...P, piece(pinned, enemy)) || !cells.put(...K, piece('k', enemy))) return false;
  if (cells.has(...S) || !cells.clear(A[0], A[1], S[0], S[1])) return false;
  if (!addKing(cells, color, [A, P, K, S])) return false;
  addPawns(cells, color, ri(0, 2)); addPawns(cells, enemy, ri(0, 2));
  return finishTactic(cells, color, `${name(...A)}-${name(...S)}`, {
    theme: 'Pin', difficulty: 2,
    hint: 'Attack a piece that cannot move because the king stands behind it.',
    explain: (m) => `${m.san} pins the ${NAMES[pinned]} on ${name(...P)} to the king. It cannot move without exposing the king, so it is lost.`,
  });
}

function genDiscovered() {
  const color = pick(['w', 'b']), enemy = other(color);
  const lt = pick(['r', 'b']);
  const d = lt === 'r' ? pick(ORTHO) : pick(DIAG);
  const Lsq = [ri(0, 7), ri(0, 7)];
  const gap = ri(1, 2);
  const M = [Lsq[0] + d[0], Lsq[1] + d[1]];
  const T = [M[0] + d[0] * ri(2, 4), M[1] + d[1] * ri(2, 4)];
  if (!inside(...M) || !inside(...T)) return false;
  const bt = lt === 'r' ? pick(['n', 'b']) : 'n';
  const targetPiece = pick(['k', 'k', 'q']);
  const vecs = bt === 'n' ? KN : DIAG;
  const cand = bt === 'n' ? vecs.map(([a, b]) => [M[0] + a, M[1] + b]) : vecs.map(([a, b]) => [M[0] + a * ri(1, 3), M[1] + b * ri(1, 3)]);
  const E = pick(cand.filter(([f, r]) => inside(f, r)));
  if (!E) return false;
  const victim = pick(['q', 'q', 'r', 'r']);
  const cells = new Cells();
  if (!cells.put(...Lsq, piece(lt, color)) || !cells.put(...M, piece(bt, color)) || !cells.put(...T, piece(targetPiece, enemy)) || !cells.put(...E, piece(victim, enemy))) return false;
  if (bt === 'b' && !cells.clear(M[0], M[1], E[0], E[1])) return false;
  if (targetPiece !== 'k' && !addKing(cells, enemy, [Lsq, M, T, E])) return false;
  if (!addKing(cells, color, [Lsq, M, T, E])) return false;
  addPawns(cells, color, ri(0, 2)); addPawns(cells, enemy, ri(0, 2));
  return finishTactic(cells, color, `${name(...M)}-${name(...E)}`, {
    theme: 'Discovered attack', difficulty: 3, minGain: 3,
    hint: 'Move the piece in front so that the piece behind it suddenly attacks, and do something useful with the move.',
    explain: (m) => `${m.san} captures the ${NAMES[victim]} and uncovers an attack from the ${NAMES[lt]} on the ${NAMES[targetPiece]}. The opponent cannot deal with both.`,
  });
}

function genHanging() {
  const color = pick(['w', 'b']), enemy = other(color);
  const cells = new Cells();
  const at = pick(['q', 'r', 'b', 'n']);
  const A = randomFree(cells); cells.put(...A, piece(at, color));
  const free = pick(['q', 'r', 'b', 'n']), prot = pick(['r', 'b', 'n', 'q']);
  const F = randomFree(cells), P = randomFree(cells);
  if (!F || !P) return false;
  cells.put(...F, piece(free, enemy)); cells.put(...P, piece(prot, enemy));
  const dir = enemy === 'w' ? -1 : 1; // pawn protecting P stands one step behind P (towards its own side)
  const pawnSq = [P[0] + pick([-1, 1]), P[1] + dir];
  if (pawnSq[1] < 1 || pawnSq[1] > 6 || !cells.put(...pawnSq, piece('p', enemy))) return false;
  if (!addKing(cells, enemy, [A, F, P])) return false;
  if (!addKing(cells, color, [A, F, P, ...[]])) return false;
  addPawns(cells, color, ri(0, 2)); addPawns(cells, enemy, ri(0, 1));
  const fen = legal(cells, color);
  if (!fen) return false;
  const quick = analyseTactic(fen, { depth: 2, minGain: 3, margin: 2 });
  if (!quick || !quick.best.captured) return false;
  const g = new Chess(fen); g.move(quick.best);
  if (g.moves({ verbose: true }).some((m) => m.to === quick.best.to && m.captured)) return false; // must be completely free
  const expected = key(quick.best);
  return finishTactic(cells, color, expected, {
    theme: 'Hanging piece', difficulty: 1, minGain: 3,
    hint: 'Before every move ask: is anything undefended? Check which pieces are protected.',
    explain: (m) => `${m.san} wins a ${NAMES[m.captured]} for free: nothing protects it, while the other target is protected.`,
  });
}

function genRemoveDefender() {
  const color = pick(['w', 'b']), enemy = other(color);
  const cells = new Cells();
  const Psq = [ri(1, 6), ri(1, 6)], pt = pick(['q', 'r', 'r']);
  const dtype = pick(['n', 'b']);
  const cand = dtype === 'n' ? KN.map(([a, b]) => [Psq[0] + a, Psq[1] + b]).filter(([f, r]) => inside(f, r)) : DIAG.map(([a, b]) => [Psq[0] + a * ri(1, 2), Psq[1] + b * ri(1, 2)]).filter(([f, r]) => inside(f, r));
  const D = pick(cand); if (!D) return false;
  const od = pick(ORTHO), R1 = [Psq[0] + od[0] * ri(2, 5), Psq[1] + od[1] * ri(2, 5)];
  if (!inside(...R1)) return false;
  const bt = pick(['b', 'n']);
  const Bsq = bt === 'n' ? pick(KN.map(([a, b]) => [D[0] + a, D[1] + b]).filter(([f, r]) => inside(f, r)))
    : (() => { const dd = pick(DIAG), k = ri(2, 4); return [D[0] + dd[0] * k, D[1] + dd[1] * k]; })();
  if (!Bsq || !inside(...Bsq)) return false;
  if (!cells.put(...Psq, piece(pt, enemy)) || !cells.put(...D, piece(dtype, enemy)) || !cells.put(...R1, piece('r', color)) || !cells.put(...Bsq, piece(bt, color))) return false;
  if (!cells.clear(R1[0], R1[1], Psq[0], Psq[1])) return false;
  if (bt === 'b' && !cells.clear(Bsq[0], Bsq[1], D[0], D[1])) return false;
  if (!addKing(cells, enemy, [Psq, D, R1, Bsq]) || !addKing(cells, color, [Psq, D, R1, Bsq])) return false;
  addPawns(cells, color, ri(0, 2)); addPawns(cells, enemy, ri(0, 2));
  const fen = legal(cells, color); if (!fen) return false;
  const g = new Chess(fen);
  const rxp = g.moves({ verbose: true }).find((m) => m.from === name(...R1) && m.to === name(...Psq));
  const mv = g.moves({ verbose: true }).find((m) => m.from === name(...Bsq) && m.to === name(...D));
  if (!rxp || !mv) return false;
  // The target must be protected (Rxp loses material) and the defender must itself be protected,
  // so this is a genuine "remove the defender" and not simply a free piece.
  g.move(rxp); const protectedTarget = g.moves({ verbose: true }).some((m) => m.to === name(...Psq) && m.captured); g.undo();
  g.move(mv); const protectedDefender = g.moves({ verbose: true }).some((m) => m.to === name(...D) && m.captured); g.undo();
  if (!protectedTarget || !protectedDefender) return false;
  const rName = NAMES['r'];
  return finishTactic(cells, color, key(mv), {
    theme: 'Removing the defender', difficulty: 3, minGain: 2,
    hint: 'One enemy piece is doing a job: protecting something. Take it away.',
    explain: (m) => `${m.san} takes the ${NAMES[dtype]} that protects the ${NAMES[pt]} on ${name(...Psq)}. Once the defender is gone, the ${rName} on ${name(...R1)} wins the ${NAMES[pt]}.`,
  });
}

// ------------------------------------------------------------------ mates
function mateCells(defender, heavy) {
  const attacker = other(defender), cells = new Cells();
  const kc = pick([[7, 7], [6, 7], [0, 7], [1, 7], [7, 6], [4, 7], [3, 7], [5, 7], [7, 5], [0, 5]]);
  const kf = kc[0], kr = defender === 'b' ? kc[1] : 7 - kc[1];
  cells.put(kf, kr, piece('k', defender));
  const fwd = defender === 'b' ? -1 : 1;
  for (const df of [-1, 0, 1]) if (rng() < 0.85) cells.put(kf + df, kr + fwd, piece('p', defender));
  if (rng() < 0.35) { const s = randomFree(cells, (f, r) => cheb([f, r], [kf, kr]) <= 2); if (s) cells.put(...s, piece(pick(['r', 'n', 'b']), defender)); }
  const aks = addKing(cells, attacker, [[kf, kr]]); if (!aks) return null;
  for (const t of heavy) { const s = randomFree(cells); if (!s) return null; cells.put(...s, piece(t, attacker)); }
  if (rng() < 0.5) addPawns(cells, attacker, 1);
  return { cells, attacker, defender, king: [kf, kr] };
}

function classifyMate(fen, mateMove, defender, king) {
  const g = new Chess(fen);
  const mv = g.moves({ verbose: true }).find((m) => m.san === mateMove);
  g.move(mv);
  const nb = [];
  for (const [a, b] of [...ORTHO, ...DIAG]) { const f = king[0] + a, r = king[1] + b; if (inside(f, r)) nb.push(g.get(name(f, r))); }
  const smothered = nb.every((p) => p && p.color === defender);
  if (mv.piece === 'n' && smothered) return 'Smothered mate';
  const backRank = (defender === 'b' ? king[1] === 7 : king[1] === 0) && (mv.piece === 'r' || mv.piece === 'q') && Number(mv.to[1]) - 1 === king[1];
  if (backRank) return 'Back-rank mate';
  return mv.piece === 'q' ? 'Queen mate' : mv.piece === 'r' ? 'Rook mate' : mv.piece === 'n' ? 'Knight mate' : mv.piece === 'b' ? 'Bishop mate' : 'Mate in one';
}

function genMate1(wantTheme) {
  const defender = pick(['w', 'b']);
  const heavy = pick([['q'], ['r'], ['r', 'r'], ['q', 'r'], ['r', 'b'], ['q', 'n'], ['n', 'r'], ['q', 'b']]);
  const s = mateCells(defender, heavy); if (!s) return false;
  const fen = legal(s.cells, s.attacker); if (!fen || seen.has(fen.split(' ')[0])) return false;
  const sols = mateMoves(fen, 1);
  if (sols.length !== 1) return false;
  const th = classifyMate(fen, sols[0], defender, s.king);
  if (wantTheme && th !== wantTheme) return false;
  seen.add(fen.split(' ')[0]);
  const hints = { 'Back-rank mate': 'The king is shut in by its own pawns. Use the back rank.', 'Smothered mate': 'A knight can mate when the king has no free squares.' };
  results.push({
    theme: th, difficulty: 1, type: 'mate', mate_in: 1, fen,
    hint: hints[th] || 'Look for a check where the king has no escape square and nothing can capture or block.',
    explanation: `${sols[0]} is checkmate: the king is attacked and every escape square is covered or blocked.`,
  });
  return true;
}

function genMate2() {
  const defender = pick(['w', 'b']);
  const heavy = pick([['q', 'r'], ['r', 'r'], ['q'], ['r', 'b'], ['q', 'n'], ['q', 'b'], ['r', 'n']]);
  const s = mateCells(defender, heavy); if (!s) return false;
  const fen = legal(s.cells, s.attacker); if (!fen || seen.has(fen.split(' ')[0])) return false;
  if (mateMoves(fen, 1).length) return false;
  const first = mateMoves(fen, 2);
  if (first.length < 1 || first.length > 2) return false;
  const g = new Chess(fen); const mv = g.moves({ verbose: true }).find((m) => m.san === first[0]);
  const reply = stubbornReply(fen.replace(/^/, ''), 1) && (() => { const gg = new Chess(fen); gg.move(mv); const r = stubbornReply(gg.fen(), 1); gg.move(r); const fin = mateMoves(gg.fen(), 1); return { r, fin }; })();
  if (!reply || !reply.fin.length) return false;
  seen.add(fen.split(' ')[0]);
  const ladder = heavy.filter((t) => t === 'r' || t === 'q').length >= 2;
  results.push({
    theme: ladder ? 'Ladder mate' : 'Mate in two', difficulty: 2, type: 'mate', mate_in: 2, fen,
    hint: 'Find a forcing first move that takes away squares. Then the mate follows.',
    explanation: `${first[0]}! forces ${reply.r.san}, and then ${reply.fin[0]} is checkmate.`,
  });
  return true;
}

// ------------------------------------------------------------------ endgames
function genKpk() {
  const strong = pick(['w', 'b']);
  const cells = new Cells();
  const pr = strong === 'w' ? ri(2, 4) : ri(3, 5); // pawn rank index
  const pf = ri(1, 6);
  cells.put(pf, pr, piece('p', strong));
  const wk = randomFree(cells, (f, r) => cheb([f, r], [pf, pr]) <= 3); const bk = randomFree(cells, (f, r) => cheb([f, r], [pf, pr]) <= 3);
  if (!wk || !bk || cheb(wk, bk) < 2) return false;
  cells.put(...wk, piece('k', strong)); cells.put(...bk, piece('k', other(strong)));
  const fen = legal(cells, strong); if (!fen || seen.has(fen.split(' ')[0])) return false;
  let j; try { j = judgeMoves(fen); } catch (e) { return false; }
  if (!j.base || j.base.outcome !== 'win') return false;
  const winners = j.results.filter((r) => r.outcome === 'win');
  if (winners.length !== 1 || j.results.length < 4) return false;
  const w = winners[0];
  seen.add(fen.split(' ')[0]);
  results.push({
    theme: 'King and pawn endgame', difficulty: 3, type: 'move', answer: `${w.from}-${w.to}${w.promotion || ''}`, fen,
    hint: 'Think about the opposition and the key squares in front of the pawn.',
    explanation: `${w.san} is the only move that keeps the win. Every other move lets the defending king hold the draw.`,
  });
  return true;
}

function genStalemate() {
  const color = pick(['w', 'b']), enemy = other(color); // `color` is the losing side to move
  const cells = new Cells();
  const kc = pick([[7, 7], [0, 7], [7, 0], [0, 0]]);
  cells.put(...kc, piece('k', color));
  const ek = addKing(cells, enemy, [kc]); if (!ek) return false;
  const q = randomFree(cells); if (!q) return false; cells.put(...q, piece(pick(['q', 'q', 'r']), enemy));
  if (rng() < 0.7) { const s = randomFree(cells, (f, r) => cheb([f, r], kc) <= 3); if (s) cells.put(...s, piece(pick(['p', 'r', 'b', 'n']), color)); }
  const fen = legal(cells, color); if (!fen || seen.has(fen.split(' ')[0])) return false;
  const sc = scoreMoves(fen, 3);
  if (sc.length < 3) return false;
  if (sc[0].score < -0.5 || sc[0].score > 0.5 || sc[1].score > -3) return false;
  const m = sc[0].move;
  const g = new Chess(fen); g.move(m); if (!g.isStalemate()) return false;
  seen.add(fen.split(' ')[0]);
  results.push({
    theme: 'Stalemate trick', difficulty: 3, type: 'move', answer: key(m), fen,
    hint: 'You are losing. Can you leave the opponent with no legal move while not being in check?',
    explanation: `${m.san} leaves White or Black with no legal moves and no check: stalemate, a draw instead of a loss.`.replace('White or Black', enemy === 'w' ? 'White' : 'Black'),
  });
  return true;
}

const GEN = {
  fork: genFork, skewer: genSkewer, pin: genPin, discovered: genDiscovered, hanging: genHanging,
  defender: genRemoveDefender, mate1: () => genMate1(), backrank: () => genMate1('Back-rank mate'), smothered: () => genMate1('Smothered mate'),
  mate2: genMate2, kpk: genKpk, stalemate: genStalemate,
};
const fn = GEN[theme];
if (!fn) { console.error('unknown theme', theme, Object.keys(GEN)); process.exit(2); }
const maxTries = Number(process.env.MAX_TRIES || 200000);
const t0 = Date.now();
const limitMs = Number(process.env.TIME_LIMIT || 0) * 1000;
for (let i = 0; i < maxTries && results.length < COUNT; i++) { if (limitMs && Date.now() - t0 > limitMs) break; try { fn(); } catch (e) { /* invalid sample */ } }
console.error(JSON.stringify(STATS));
console.error(`${theme}: ${results.length}/${COUNT} in ${Math.round((Date.now() - t0) / 1000)}s`);
console.log(JSON.stringify(results, null, 1));
