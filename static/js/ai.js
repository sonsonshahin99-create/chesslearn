// Browser chess AI: iterative deepening with a deadline, alpha-beta pruning,
// transposition caching, capture quiescence and move ordering. This module
// also contains the forced-mate solver used by the puzzle system.
import { Chess } from './vendor/chess.js';

const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// Piece-square tables (from White's point of view, a8 = index 0).
const PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10,
      5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5,
      5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30,
      -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30,
      -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10,
      -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10,
      -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5,
      -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10,
      -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10,
      -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
      -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
      -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10,
      20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};

const MATE = 100000;

/** Static evaluation in centipawns from White's point of view. */
export function evaluate(game) {
  let score = 0;
  const board = game.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq) continue;
      const idx = sq.color === 'w' ? r * 8 + f : (7 - r) * 8 + f;
      const v = VALUE[sq.type] + PST[sq.type][idx];
      score += sq.color === 'w' ? v : -v;
    }
  }
  return score;
}

function orderMoves(moves, preferredMove = null) {
  const key = (m) => {
    if (preferredMove && m.from === preferredMove.from && m.to === preferredMove.to && m.promotion === preferredMove.promotion) return 100000;
    let s = 0;
    if (m.captured) s += 10 * VALUE[m.captured] - VALUE[m.piece] / 10 + 1000;
    if (m.promotion) s += 800;
    if (m.san.includes('+')) s += 50;
    return s;
  };
  return moves.sort((a, b) => key(b) - key(a));
}

const TIMEOUT = Symbol('search timeout');

function checkDeadline(context) {
  context.nodes++;
  if ((context.nodes & 127) === 0 && performance.now() >= context.deadline) throw TIMEOUT;
}

// Evaluate only tactical continuations at the horizon. Checks require all legal
// replies; otherwise standing pat is allowed and only captures are searched.
function quiescence(game, alpha, beta, context, depth = 4) {
  checkDeadline(context);
  if (game.isCheckmate()) return -MATE - depth;
  if (game.isDraw()) return 0;
  const inCheck = game.inCheck();
  const standPat = (game.turn() === 'w' ? 1 : -1) * evaluate(game);
  if (!inCheck) {
    if (standPat >= beta) return standPat;
    alpha = Math.max(alpha, standPat);
  }
  if (depth === 0) return standPat;
  const moves = orderMoves(game.moves({ verbose: true }).filter((move) => inCheck || move.captured || move.promotion));
  for (const move of moves) {
    game.move(move);
    let score;
    try { score = -quiescence(game, -beta, -alpha, context, depth - 1); }
    finally { game.undo(); }
    if (score >= beta) return score;
    alpha = Math.max(alpha, score);
  }
  return alpha;
}

function search(game, depth, alpha, beta, context) {
  checkDeadline(context);
  if (game.isCheckmate()) return -MATE - depth;
  if (game.isDraw()) return 0;
  if (depth === 0) return quiescence(game, alpha, beta, context);

  const key = game.fen();
  const cached = context.table.get(key);
  if (cached && cached.depth >= depth) {
    if (cached.flag === 'exact') return cached.score;
    if (cached.flag === 'lower') alpha = Math.max(alpha, cached.score);
    if (cached.flag === 'upper') beta = Math.min(beta, cached.score);
    if (alpha >= beta) return cached.score;
  }
  const originalAlpha = alpha;
  let best = -Infinity;
  let bestMove = cached?.move || null;
  for (const move of orderMoves(game.moves({ verbose: true }), bestMove)) {
    game.move(move);
    let score;
    try { score = -search(game, depth - 1, -beta, -alpha, context); }
    finally { game.undo(); }
    if (score > best) { best = score; bestMove = move; }
    alpha = Math.max(alpha, score);
    if (alpha >= beta) break;
  }
  if (context.table.size < 50000) {
    const flag = best <= originalAlpha ? 'upper' : best >= beta ? 'lower' : 'exact';
    context.table.set(key, { depth, score: best, flag, move: bestMove });
  }
  return best;
}

export const LEVELS = {
  1: { name: 'Beginner', depth: 1, slack: 120, timeMs: 300 },
  2: { name: 'Intermediate', depth: 2, slack: 30, timeMs: 300 },
  3: { name: 'Advanced', depth: 3, slack: 0, timeMs: 1000 },
  4: { name: 'Expert', depth: 5, slack: 0, timeMs: 2500 },
};

/**
 * Choose a move for the side to move. Returns a verbose chess.js move object
 * (or null if there are no legal moves). `rng` can be injected for tests.
 */
export function chooseMove(fen, level = 2, rng = Math.random) {
  const cfg = LEVELS[level] || LEVELS[2];
  const searched = rankMoves(fen, cfg);
  if (!searched) return null;
  const { game, completed, context } = searched;
  const candidates = completed.filter((entry) => entry.score >= completed[0].score - cfg.slack);
  const chosen = candidates[Math.floor(rng() * candidates.length)];
  return { move: chosen.move, score: (game.turn() === 'w' ? 1 : -1) * chosen.score, nodes: context.nodes };
}

/**
 * Score every legal move of the side to move with the best completed search
 * iteration. Scores are in centipawns from the mover's point of view, best
 * first. Used by chooseMove and by the content verifier.
 */
export function analyse(fen, level = 4, overrides = {}) {
  const searched = rankMoves(fen, { ...(LEVELS[level] || LEVELS[2]), ...overrides });
  return searched ? searched.completed.map(({ move, score }) => ({ move, score })) : [];
}

function rankMoves(fen, cfg) {
  const game = new Chess(fen);
  const moves = orderMoves(game.moves({ verbose: true }));
  if (moves.length === 0) return null;
  const context = { deadline: performance.now() + cfg.timeMs, nodes: 0, table: new Map() };
  let completed = [{ move: moves[0], score: 0 }];
  let principal = moves[0];
  for (let depth = 1; depth <= cfg.depth; depth++) {
    const iteration = [];
    let alpha = -Infinity;
    try {
      for (const move of orderMoves([...moves], principal)) {
        game.move(move);
        let score;
        try { score = -search(game, depth - 1, -Infinity, -alpha, context); }
        finally { game.undo(); }
        iteration.push({ move, score });
        if (!cfg.exact) alpha = Math.max(alpha, score); // exact keeps a full window so every score is true
      }
    } catch (error) {
      if (error !== TIMEOUT) throw error;
      break; // Never use a partially searched iteration.
    }
    iteration.sort((a, b) => b.score - a.score);
    completed = iteration;
    principal = iteration[0].move;
    if (performance.now() >= context.deadline) break;
  }
  return { game, completed, context };
}

// ---------------------------------------------------------------- mate solver
/** Does the side to move have a forced mate in at most n moves? */
function hasMate(game, n) {
  if (n <= 0) return false;
  for (const m of game.moves({ verbose: true })) {
    game.move(m);
    let ok;
    if (game.isCheckmate()) ok = true;
    else if (n === 1 || game.isGameOver()) ok = false;
    else {
      ok = true;
      for (const r of game.moves({ verbose: true })) {
        game.move(r);
        const mated = hasMate(game, n - 1);
        game.undo();
        if (!mated) { ok = false; break; }
      }
    }
    game.undo();
    if (ok) return true;
  }
  return false;
}

/** All legal moves (SAN) of the side to move that keep a forced mate in n. */
export function mateMoves(fen, n) {
  const game = new Chess(fen);
  const good = [];
  for (const m of game.moves({ verbose: true })) {
    game.move(m);
    let ok;
    if (game.isCheckmate()) ok = true;
    else if (n === 1 || game.isGameOver()) ok = false;
    else {
      ok = true;
      for (const r of game.moves({ verbose: true })) {
        game.move(r);
        const mated = hasMate(game, n - 1);
        game.undo();
        if (!mated) { ok = false; break; }
      }
    }
    game.undo();
    if (ok) good.push(m.san);
  }
  return good;
}

/** Opponent's most stubborn reply: the one that delays mate the longest. */
export function stubbornReply(fen, mateInRemaining) {
  const game = new Chess(fen);
  const replies = game.moves({ verbose: true });
  if (replies.length === 0) return null;
  // Prefer a reply after which the attacker needs the most moves; fall back
  // to the first legal move.
  let best = replies[0], bestDepth = -1;
  for (const r of replies) {
    game.move(r);
    let d = 1;
    while (d <= mateInRemaining && !hasMate(game, d)) d++;
    game.undo();
    if (d > bestDepth) { bestDepth = d; best = r; }
  }
  return best;
}
