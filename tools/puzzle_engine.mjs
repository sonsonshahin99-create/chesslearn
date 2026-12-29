// Small exact-material search used ONLY to generate and verify puzzle content.
// Negamax with alpha-beta, check/stalemate detection and a capture-only
// quiescence search. Scores are in pawns from the point of view of the side to move.
import { Chess } from '../static/js/vendor/chess.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const MATE = 1000;

export function material(game) {
  let white = 0, black = 0;
  for (const ch of game.fen().split(' ')[0]) {
    const lower = ch.toLowerCase();
    const v = VALUE[lower];
    if (v === undefined) continue;
    if (ch === lower) black += v; else white += v;
  }
  return game.turn() === 'w' ? white - black : black - white;
}

function order(moves) {
  return moves.sort((a, b) => ((b.captured ? 10 * VALUE[b.captured] - VALUE[b.piece] : 0) + (b.promotion ? 8 : 0))
    - ((a.captured ? 10 * VALUE[a.captured] - VALUE[a.piece] : 0) + (a.promotion ? 8 : 0)));
}

function quiesce(game, alpha, beta, ply) {
  const all = game.moves({ verbose: true });
  if (all.length === 0) return game.inCheck() ? -(MATE - ply) : 0;
  const stand = material(game);
  if (stand >= beta) return stand;
  alpha = Math.max(alpha, stand);
  for (const m of order(all.filter((x) => x.captured || x.promotion))) {
    game.move(m);
    const score = -quiesce(game, -beta, -alpha, ply + 1);
    game.undo();
    if (score >= beta) return score;
    alpha = Math.max(alpha, score);
  }
  return alpha;
}

export function search(game, depth, alpha = -Infinity, beta = Infinity, ply = 0) {
  if (depth === 0) return quiesce(game, alpha, beta, ply);
  const all = game.moves({ verbose: true });
  if (all.length === 0) return game.inCheck() ? -(MATE - ply) : 0; // checkmate or stalemate
  let best = -Infinity;
  for (const m of order(all)) {
    game.move(m);
    const score = -search(game, depth - 1, -beta, -alpha, ply + 1);
    game.undo();
    if (score > best) best = score;
    alpha = Math.max(alpha, score);
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * Score of every legal move, best first. Only the best two scores are exact:
 * later moves are searched against the second-best bound and may be reported
 * as an upper bound, which is enough to decide whether a best move is unique.
 */
export function scoreMoves(fen, depth) {
  const game = new Chess(fen);
  const out = [];
  let best = -Infinity, second = -Infinity;
  for (const m of order(game.moves({ verbose: true }))) {
    game.move(m);
    const score = -search(game, depth - 1, -Infinity, -second, 1);
    game.undo();
    out.push({ move: m, score });
    if (score > best) { second = best; best = score; } else if (score > second) second = score;
  }
  return out.sort((a, b) => b.score - a.score);
}

export const key = (m) => `${m.from}-${m.to}${m.promotion || ''}`;
export const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/**
 * Is `fen` a puzzle whose best move is unique and wins at least `minGain`
 * pawns over the current material? Returns analysis or null.
 */
export function analyseTactic(fen, { depth = 4, minGain = 2, margin = 1.5 } = {}) {
  const game = new Chess(fen);
  const base = material(game);
  const scored = scoreMoves(fen, depth);
  if (scored.length < 2) return null;
  const [a, b] = scored;
  if (a.score >= MATE - 50 || b.score >= MATE - 50) return null; // mates belong to the mate puzzles
  if (a.score - base < minGain || a.score - b.score < margin) return null;
  return { best: a.move, score: a.score, base, gain: a.score - base, second: b.score };
}

/**
 * Follow the line: best move, the opponent's best defence, then (if it is
 * again unique and wins) the player's next best move. Returns a list of
 * "from-to" strings (odd length, player moves at even indexes).
 */
export function buildSolution(fen, first, depth = 4, maxPlayerMoves = 2) {
  const game = new Chess(fen);
  const line = [first];
  game.move(first);
  for (let i = 1; i < maxPlayerMoves; i++) {
    if (game.isGameOver()) break;
    const reply = scoreMoves(game.fen(), depth - 1)[0];
    if (!reply) break;
    game.move(reply.move);
    if (game.isGameOver()) { line.push(reply.move); break; }
    const base = material(game);
    const scored = scoreMoves(game.fen(), depth - 1);
    if (scored.length < 2 || scored[0].score - scored[1].score < 1.5 || scored[0].score - base < 1) {
      game.undo();
      break;
    }
    line.push(reply.move, scored[0].move);
    game.move(scored[0].move);
  }
  return line.map(key);
}
