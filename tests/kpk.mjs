// Exact solver for king and pawn versus king, built by retrograde analysis.
// The content verifier uses it to prove that every endgame lesson exercise and
// puzzle (opposition, key squares, the rule of the square) really wins or draws.
import { Chess } from '../static/js/vendor/chess.js';

// Squares are 0..63 with a1 = 0, b1 = 1, ..., h8 = 63. The pawn side is always
// treated as White; positions with a Black pawn are mirrored before solving.
const file = (s) => s & 7;
const rank = (s) => s >> 3;
const near = (a, b) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b))) <= 1;
const pawnAttacks = (p, s) => rank(s) === rank(p) + 1 && Math.abs(file(s) - file(p)) === 1;
const KING_STEPS = [-9, -8, -7, -1, 1, 7, 8, 9];
const key = (wk, bk, p, side) => ((wk * 64 + bk) * 64 + p) * 2 + side; // side 0 = pawn side to move

function kingMoves(from) {
  const out = [];
  for (const d of KING_STEPS) {
    const to = from + d;
    if (to < 0 || to > 63 || Math.abs(file(to) - file(from)) > 1) continue;
    out.push(to);
  }
  return out;
}

function validPosition(wk, bk, p, side) {
  if (wk === bk || wk === p || bk === p || near(wk, bk)) return false;
  if (rank(p) < 1 || rank(p) > 6) return false;
  return !(side === 0 && pawnAttacks(p, bk)); // Black cannot be in check on White's turn
}

/** Black to move after a promotion to a queen on `sq`: is the queen safe, and is there a legal move? */
function promotionWins(wk, bk, sq) {
  if (near(bk, sq) && !near(wk, sq)) return false; // the queen is simply captured
  const qAttacks = (to) => {
    const df = file(to) - file(sq), dr = rank(to) - rank(sq);
    if (df === 0 && dr === 0) return true;
    if (!(df === 0 || dr === 0 || Math.abs(df) === Math.abs(dr))) return false;
    const sf = Math.sign(df), sr = Math.sign(dr);
    for (let f = file(sq) + sf, r = rank(sq) + sr; f !== file(to) || r !== rank(to); f += sf, r += sr) {
      if (f * 1 + r * 8 === wk) return false; // the white king blocks the line
    }
    return true;
  };
  const inCheck = qAttacks(bk);
  for (const to of kingMoves(bk)) {
    if (to === wk || near(to, wk)) continue;
    if (to === sq) { if (!near(wk, sq)) return false; continue; }
    if (qAttacks(to)) continue;
    return true; // black has a legal move and the queen survives
  }
  return inCheck; // no moves: checkmate wins, stalemate draws
}

let table = null;
function solve() {
  if (table) return table;
  const win = new Uint8Array(64 * 64 * 64 * 2);
  let changed = true;
  while (changed) {
    changed = false;
    for (let wk = 0; wk < 64; wk++) for (let bk = 0; bk < 64; bk++) for (let p = 8; p < 56; p++) {
      for (let side = 0; side < 2; side++) {
        if (!validPosition(wk, bk, p, side)) continue;
        const k = key(wk, bk, p, side);
        if (win[k]) continue;
        let result = false;
        if (side === 0) {
          for (const to of kingMoves(wk)) {
            if (to === p || near(to, bk)) continue;
            if (win[key(to, bk, p, 1)]) { result = true; break; }
          }
          if (!result && p + 8 !== wk && p + 8 !== bk) {
            const push = p + 8;
            if (rank(push) === 7) result = promotionWins(wk, bk, push);
            else if (win[key(wk, bk, push, 1)]) result = true;
            if (!result && rank(p) === 1 && push + 8 !== wk && push + 8 !== bk && win[key(wk, bk, push + 8, 1)]) result = true;
          }
        } else {
          let moves = 0, allWin = true;
          for (const to of kingMoves(bk)) {
            if (to === wk || near(to, wk) || pawnAttacks(p, to)) continue;
            if (to === p) { if (!near(wk, p)) { moves++; allWin = false; } continue; }
            moves++;
            if (!win[key(wk, to, p, 0)]) allWin = false;
          }
          result = moves === 0 ? pawnAttacks(p, bk) : allWin;
        }
        if (result) { win[k] = 1; changed = true; }
      }
    }
  }
  table = win;
  return win;
}

const sqIndex = (name) => (name.charCodeAt(0) - 97) + (Number(name[1]) - 1) * 8;

/**
 * Judge a position from the point of view of the stronger side.
 * Returns null when it is not king and pawn versus king, or a bare king ending.
 * { strong: 'w'|'b', mover: 'w'|'b', outcome: 'win'|'draw' }
 */
export function judge(fen) {
  const game = new Chess(fen);
  const pieces = game.board().flat().filter(Boolean);
  const others = pieces.filter((x) => x.type !== 'k');
  if (others.length === 0) return { strong: null, mover: game.turn(), outcome: 'draw' };
  if (others.length !== 1) return null;
  const extra = others[0];
  if (extra.type === 'q' || extra.type === 'r') {
    // A lone queen or rook against a bare king is won unless it is stalemate or the piece is capturable.
    const strong = extra.color;
    if (game.turn() === strong) return { strong, mover: strong, outcome: 'win' };
    if (game.isStalemate()) return { strong, mover: game.turn(), outcome: 'draw' };
    const captured = game.moves({ verbose: true }).some((m) => m.captured && m.captured !== 'k');
    return { strong, mover: game.turn(), outcome: captured ? 'draw' : 'win' };
  }
  if (extra.type !== 'p') return null;
  const strong = extra.color;
  const flip = strong === 'b';
  const sq = (name) => { const i = sqIndex(name); return flip ? i ^ 56 : i; };
  let wk, bk, p;
  for (const row of game.board()) for (const x of row) {
    if (!x) continue;
    if (x.type === 'p') p = sq(x.square);
    else if (x.color === strong) wk = sq(x.square);
    else bk = sq(x.square);
  }
  const side = game.turn() === strong ? 0 : 1;
  if (!validPosition(wk, bk, p, side)) return null;
  return { strong, mover: game.turn(), outcome: solve()[key(wk, bk, p, side)] ? 'win' : 'draw' };
}

/**
 * Evaluate every legal move of the side to move: the outcome the game has
 * afterwards, from the stronger side's point of view.
 */
export function judgeMoves(fen) {
  const game = new Chess(fen);
  const base = judge(fen);
  const results = [];
  for (const m of game.moves({ verbose: true })) {
    game.move(m);
    let outcome;
    const afterFen = game.fen();
    if (m.promotion && m.promotion !== 'q') outcome = 'draw';
    else { const j = judge(afterFen); outcome = j ? j.outcome : null; }
    game.undo();
    results.push({ from: m.from, to: m.to, promotion: m.promotion, san: m.san, outcome });
  }
  return { base, results };
}
