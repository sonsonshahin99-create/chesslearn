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

const KING_ENDGAME = [
  [-50,-30,-30,-30,-30,-30,-30,-50], [-30,-10,0,0,0,0,-10,-30],
  [-30,0,20,30,30,20,0,-30], [-30,0,30,40,40,30,0,-30],
  [-30,0,30,40,40,30,0,-30], [-30,0,20,30,30,20,0,-30],
  [-30,-10,0,0,0,0,-10,-30], [-50,-30,-30,-30,-30,-30,-30,-50],
].flat();

const sameMove = (a, b) => a && b && a.from === b.from && a.to === b.to && a.promotion === b.promotion;
const moveKey = (m) => `${m.from}${m.to}${m.promotion || ''}`;
const fileOf = (square) => square.charCodeAt(0) - 97;
const rowOf = (square) => 8 - Number(square[1]);

/** Static evaluation in centipawns from White's point of view. */
export function evaluate(game) {
  let score = 0;
  const board = game.board();
  const pawns = { w: Array(8).fill(0), b: Array(8).fill(0) };
  const pawnRows = { w: [], b: [] };
  const pieces = { w: 0, b: 0, bishops: { w: 0, b: 0 }, kings: {} };
  const phase = board.flat().filter((piece) => piece && piece.type !== 'p' && piece.type !== 'k')
    .reduce((sum, piece) => sum + (piece.type === 'q' ? 4 : 2), 0);
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq) continue;
      const idx = sq.color === 'w' ? r * 8 + f : (7 - r) * 8 + f;
      const endgame = phase < 8;
      const table = sq.type === 'k' && endgame ? KING_ENDGAME : PST[sq.type];
      const v = VALUE[sq.type] + table[idx];
      score += sq.color === 'w' ? v : -v;
      if (sq.type === 'p') { pawns[sq.color][f]++; pawnRows[sq.color].push({ f, r }); }
      if (sq.type !== 'k') pieces[sq.color]++;
      if (sq.type === 'b') pieces.bishops[sq.color]++;
      if (sq.type === 'k') pieces.kings[sq.color] = { r, f };
    }
  }
  const feature = (color, value) => { score += color === 'w' ? value : -value; };
  for (const color of ['w', 'b']) {
    const enemy = color === 'w' ? 'b' : 'w';
    for (const pawn of pawnRows[color]) {
      const f = pawn.f;
      if (pawns[color][f] > 1) feature(color, -12 * (pawns[color][f] - 1));
      if (pawns[color][f] && !pawns[color][Math.max(0, f - 1)] && !pawns[color][Math.min(7, f + 1)]) feature(color, -14);
      if (!pawns[color][f]) continue;
      let passed = true;
      for (let nf = Math.max(0, f - 1); nf <= Math.min(7, f + 1); nf++) if (pawns[enemy][nf]) passed = false;
      if (passed) {
        const advancement = color === 'w' ? 7 - pawn.r : pawn.r;
        feature(color, 18 + advancement * 8);
      }
    }
    if (pieces.bishops[color] >= 2) feature(color, 30);
    const king = pieces.kings[color];
    if (king) {
      let shield = 0;
      const direction = color === 'w' ? -1 : 1;
      for (let df = -1; df <= 1; df++) {
        const rr = king.r + direction, ff = king.f + df;
        if (rr >= 0 && rr < 8 && ff >= 0 && ff < 8 && board[rr][ff]?.type === 'p' && board[rr][ff].color === color) shield++;
      }
      feature(color, shield * 12);
    }
  }
  for (let f = 0; f < 8; f++) {
    const hasPawn = pawns.w[f] || pawns.b[f];
    for (const color of ['w', 'b']) if (!pawns[color][f]) for (let r = 0; r < 8; r++) {
      const sq = board[r][f];
      if (sq?.type === 'r' && sq.color === color) feature(color, hasPawn ? 8 : 18);
    }
  }
  return score;
}

function orderMoves(moves, preferredMove = null, context = null, ply = 0) {
  const key = (m) => {
    if (sameMove(m, preferredMove)) return 100000000;
    let s = 0;
    if (m.captured) s += 100000 + 10 * VALUE[m.captured] - VALUE[m.piece]; // MVV-LVA
    if (m.promotion) s += 90000 + VALUE[m.promotion];
    if (m.san.includes('+')) s += 50000;
    if (context && !m.captured && !m.promotion) {
      if (context.killers[ply]?.some((killer) => sameMove(killer, m))) s += 40000;
      s += context.history.get(moveKey(m)) || 0;
    }
    return s;
  };
  return moves.sort((a, b) => key(b) - key(a));
}

const TIMEOUT = Symbol('search timeout');

function checkDeadline(context) {
  context.nodes++;
  if ((context.nodes & 63) === 0 && performance.now() >= context.deadline) throw TIMEOUT;
}

// Evaluate only tactical continuations at the horizon. Checks require all legal
// replies; otherwise standing pat is allowed and only captures are searched.
function quiescence(game, alpha, beta, context, depth = 4, ply = 0) {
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
  const moves = orderMoves(game.moves({ verbose: true }).filter((move) => {
    if (inCheck || move.promotion || move.san.includes('+')) return true;
    if (!move.captured) return false;
    return VALUE[move.captured] - VALUE[move.piece] > -250;
  }), null, context, ply);
  for (const move of moves) {
    game.move(move);
    let score;
    try { score = -quiescence(game, -beta, -alpha, context, depth - 1, ply + 1); }
    finally { game.undo(); }
    if (score >= beta) return score;
    alpha = Math.max(alpha, score);
  }
  return alpha;
}

function search(game, depth, alpha, beta, context, ply = 0) {
  checkDeadline(context);
  if (game.isCheckmate()) return -MATE - depth;
  if (game.isDraw()) return 0;
  if (depth === 0) return quiescence(game, alpha, beta, context, 4, ply);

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
  const inCheck = game.inCheck();
  const pieceCount = game.board().flat().filter(Boolean).length;
  if (depth >= 3 && !inCheck && pieceCount > 6) {
    const parts = game.fen().split(' ');
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    parts[3] = '-';
    parts[4] = '0';
    const nullGame = new Chess(parts.join(' '));
    const nullScore = -search(nullGame, depth - 3, -beta, -beta + 1, context, ply + 1);
    if (nullScore >= beta) return nullScore;
  }
  let moveIndex = 0;
  for (const move of orderMoves(game.moves({ verbose: true }), bestMove, context, ply)) {
    const quiet = !move.captured && !move.promotion && !move.san.includes('+');
    game.move(move);
    let score;
    const extension = game.inCheck() ? 1 : 0;
    const fullDepth = Math.max(0, depth - 1 + extension);
    const reducedDepth = quiet && depth >= 3 && moveIndex >= 4 ? Math.max(0, fullDepth - 2) : fullDepth;
    try {
      score = -search(game, reducedDepth, -beta, -alpha, context, ply + 1);
      if (reducedDepth !== fullDepth && score > alpha) score = -search(game, fullDepth, -beta, -alpha, context, ply + 1);
    }
    finally { game.undo(); }
    if (score > best) { best = score; bestMove = move; }
    alpha = Math.max(alpha, score);
    if (alpha >= beta) {
      if (quiet) {
        const killers = context.killers[ply] || (context.killers[ply] = []);
        if (!killers.some((killer) => sameMove(killer, move))) killers.unshift(move);
        if (killers.length > 2) killers.pop();
        context.history.set(moveKey(move), Math.min(100000, (context.history.get(moveKey(move)) || 0) + depth * depth));
      }
      break;
    }
    if (quiet) context.history.set(moveKey(move), (context.history.get(moveKey(move)) || 0) + 1);
    moveIndex++;
  }
  if (context.table.size < 50000) {
    const flag = best <= originalAlpha ? 'upper' : best >= beta ? 'lower' : 'exact';
    context.table.set(key, { depth, score: best, flag, move: bestMove });
  }
  return best;
}

export const LEVELS = {
  1: { name: 'Beginner',     depth: 2, slack: 60, timeMs: 400  },
  2: { name: 'Intermediate', depth: 4, slack: 10, timeMs: 1000 },
  3: { name: 'Advanced',     depth: 6, slack: 0,  timeMs: 2500 },
  4: { name: 'Expert',       depth: 8, slack: 0,  timeMs: 4000 },
};

const OPENING_BOOK = {
  w: ['e4', 'd4', 'Nf3', 'c4'],
  b: ['e5', 'c5', 'e6', 'd5'],
};

function openingBookMove(game, level, rng) {
  if (level > 2 || game.history().length >= 4) return null;
  const initial = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  if (game.fen().split(' ')[0] === initial && game.history().length === 0) {
    const choices = game.moves({ verbose: true }).filter((move) => OPENING_BOOK.w.includes(move.san));
    return choices.length ? choices[Math.floor(rng() * choices.length)] : null;
  }
  const choices = game.moves({ verbose: true }).filter((move) => OPENING_BOOK[game.turn()]?.includes(move.san));
  return choices.length ? choices[Math.floor(rng() * choices.length)] : null;
}

/**
 * Choose a move for the side to move. Returns a verbose chess.js move object
 * (or null if there are no legal moves). `rng` can be injected for tests.
 */
export function chooseMove(fen, level = 2, rng = Math.random) {
  const cfg = LEVELS[level] || LEVELS[2];
  const bookMove = openingBookMove(new Chess(fen), level, rng);
  if (bookMove) return { move: bookMove, score: 0, nodes: 0 };
  const searched = rankMoves(fen, cfg);
  if (!searched) return null;
  const { game, completed, context } = searched;
  const candidates = level <= 2 ? completed.filter((entry) => entry.score >= completed[0].score - cfg.slack) : [completed[0]];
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
  const context = { deadline: performance.now() + cfg.timeMs, nodes: 0, table: new Map(), killers: [], history: new Map() };
  let completed = [{ move: moves[0], score: 0 }];
  let principal = moves[0];
  for (let depth = 1; depth <= cfg.depth; depth++) {
    const iteration = [];
    let alpha = -Infinity;
    try {
      for (const move of orderMoves([...moves], principal, context, 0)) {
        game.move(move);
        let score;
        try { score = -search(game, depth - 1, -Infinity, Infinity, context, 1); }
        finally { game.undo(); }
        iteration.push({ move, score });
        alpha = Math.max(alpha, score);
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
