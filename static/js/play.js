import { Chess } from './vendor/chess.js';
import { ChessBoard } from './board.js?v=20261232-1';
import { chooseMove, analyse, LEVELS, evaluate } from './ai.js';
import { loggedIn, record, playSound } from './common.js';

const $ = (id) => document.getElementById(id);
const GLYPH = { p: '\u265F', n: '\u265E', b: '\u265D', r: '\u265C', q: '\u265B' };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const STRENGTH = { 1: 800, 2: 1200, 3: 1500, 4: 1800 };
let game = new Chess(), player = 'w', level = 2, thinking = false, over = false, reported = false;
let chosenColor = 'w';
let clocks = { w: 0, b: 0 }, increment = 0, clockOn = false, clockTimer = null, reviewPly = null;
let annotations = [];
let worker;
try { worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' }); } catch (_) { worker = null; }

const board = new ChessBoard($('board'), { game, onAttempt });
$('board').classList.remove('loading-skeleton');

const setChrome = () => {
  const h = document.querySelector('.site-header')?.offsetHeight || 0;
  const bars = [...document.querySelectorAll('.player-bar')].reduce((a, el) => a + el.offsetHeight, 0);
  document.documentElement.style.setProperty('--chrome-h', `${h + bars + 24}px`);
};
setChrome();
addEventListener('resize', setChrome);
addEventListener('orientationchange', setChrome);

function newGame() {
  level = Number(document.querySelector('input[name="level"]:checked')?.value || 2);
  const c = chosenColor;
  player = c === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : c;
  const [minutes, inc] = ($('time-control')?.value || '0+0').split('+').map(Number);
  clocks = { w: minutes * 60, b: minutes * 60 }; increment = inc; clockOn = minutes > 0;
  clearInterval(clockTimer); clockTimer = clockOn ? setInterval(tickClock, 250) : null;
  reviewPly = null;
  annotations = [];
  resetFeedback();
  game = new Chess();
  over = false; reported = false; thinking = false;
  board.setGame(game);
  board.setLastMove(null);
  board.setOrientation(player);
  board.setMovable(player);
  $('result').hidden = true;
  $('top-name').textContent = player === 'w' ? `Computer (${LEVELS[level].name})` : document.body.dataset.username;
  $('bottom-name').textContent = player === 'w' ? document.body.dataset.username : `Computer (${LEVELS[level].name})`;
  update();
  renderClocks();
  $('game-over').close();
  if (game.turn() !== player) computerMove();
}

function resetFeedback() {
  const feedback = $('move-feedback');
  if (!feedback) return;
  feedback.querySelector('.feedback-badge').textContent = '—';
  feedback.querySelector('.feedback-title').textContent = 'Ready for analysis';
  feedback.querySelector('.feedback-detail').textContent = 'Make a move and ChessLearn will explain it here.';
  feedback.className = 'move-feedback';
}

function renderClocks() {
  const format = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  $('top-clock').textContent = clockOn ? format(clocks[player === 'w' ? 'b' : 'w']) : 'No clock';
  $('bottom-clock').textContent = clockOn ? format(clocks[player]) : 'No clock';
}
function tickClock() {
  if (!clockOn || thinking || over) return;
  clocks[game.turn()] = Math.max(0, clocks[game.turn()] - .25);
  if (clocks[game.turn()] <= 0) {
    clearInterval(clockTimer);
    const onlyKing = (color) => !game.board().flat().some((piece) => piece?.color === color && piece.type !== 'k');
    const loser = game.turn();
    const draw = onlyKing(loser === 'w' ? 'b' : 'w');
    finishGame(draw ? 'draw' : loser === player ? 'loss' : 'win', draw ? 'Draw on time. The opponent has only a king.' : `${loser === 'w' ? 'White' : 'Black'} wins on time.`);
    return;
  }
  renderClocks();
}

function onAttempt(m) {
  if (over || thinking || reviewPly !== null || game.turn() !== player) return false;
  const beforeFen = game.fen();
  const mv = game.move(m);
  annotatePlayerMove(beforeFen, mv);
  if (clockOn) clocks[player] += increment;
  playSound(mv.captured ? 'capture' : game.inCheck() ? 'check' : 'move');
  board.setLastMove(mv);
  update();
  if (!checkEnd()) computerMove();
  return true;
}

function annotatePlayerMove(beforeFen, mv) {
  const options = analyse(beforeFen, Math.max(2, level), { timeMs: 180 });
  const best = options[0];
  const chosen = options.find((entry) => entry.move.from === mv.from && entry.move.to === mv.to && entry.move.promotion === mv.promotion);
  const loss = best && chosen ? Math.max(0, best.score - chosen.score) : 999;
  let symbol = '??';
  let label = 'Blunder';
  if (mv.san.includes('#')) { symbol = '!!'; label = 'Brilliant — checkmate'; }
  else if (loss <= 10 && (mv.san.includes('+') || mv.captured)) { symbol = '!!'; label = 'Brilliant move'; }
  else if (loss <= 20) { symbol = '!'; label = 'Best move'; }
  else if (loss <= 55) { symbol = '!?'; label = 'Interesting move'; }
  else if (loss <= 110) { symbol = '?!'; label = 'Dubious move'; }
  else if (loss <= 220) { symbol = '?'; label = 'Mistake'; }
  const bestSan = best?.move.san || '—';
  const explanation = loss <= 10 ? 'You found the engine\'s top choice.'
    : loss <= 55 ? 'A playable idea, but the engine prefers a slightly more precise move.'
      : loss <= 110 ? 'This gives up some advantage. Look for a safer developing move.'
        : loss <= 220 ? 'This misses a stronger option and changes the evaluation.'
          : 'This loses significant value. Check what the opponent threatens first.';
  annotations[game.history().length - 1] = { symbol, label, loss, bestSan, explanation };
  const feedback = $('move-feedback');
  feedback.querySelector('.feedback-badge').textContent = symbol;
  feedback.querySelector('.feedback-title').textContent = label;
  feedback.querySelector('.feedback-detail').textContent = `${explanation} Best: ${bestSan}${loss < 999 ? ` · ${Math.round(loss)} cp` : ''}`;
  feedback.className = `move-feedback annotation-${symbol.replace(/[^a-z]/gi, 'x')}`;
}

function computerMove() {
  thinking = true;
  board.setMovable(null);
  $('thinking-spinner').hidden = false;
  $('status').textContent = `Computer is thinking... (${LEVELS[level].name})`;
  const fen = game.fen();
  const startTime = performance.now();
  const finish = (r) => {
    if (clockOn) {
      const computerColor = player === 'w' ? 'b' : 'w';
      clocks[computerColor] -= (performance.now() - startTime) / 1000;
      if (clocks[computerColor] <= 0) {
        const onlyKing = !game.board().flat().some((piece) => piece?.color === player && piece.type !== 'k');
        finishGame(onlyKing ? 'draw' : 'win', onlyKing ? 'Draw on time. You have only a king.' : 'You win on time.');
        thinking = false; $('thinking-spinner').hidden = true; return;
      }
      clocks[computerColor] += increment;
    }
    if (r) { const mv = game.move(r.move); board.setLastMove(mv); board.announce('Computer played ' + mv.san); playSound(mv.captured ? 'capture' : game.inCheck() ? 'check' : 'move'); }
    thinking = false; $('thinking-spinner').hidden = true;
    update(); if (!checkEnd()) board.setMovable(player); board.render();
  };
  if (worker) { const id = Date.now(); const handler = (e) => { if (e.data.id !== id) return; worker.removeEventListener('message', handler); finish(e.data.result); }; worker.addEventListener('message', handler); worker.postMessage({ id, fen, level }); }
  else setTimeout(() => finish(chooseMove(fen, level)), 60);
}

function checkEnd() {
  if (!game.isGameOver()) return false;
  over = true;
  board.setMovable(null);
  let res, text;
  if (game.isCheckmate()) {
    const winner = game.turn() === 'w' ? 'b' : 'w';
    res = winner === player ? 'win' : 'loss';
    text = res === 'win' ? 'Checkmate \u2013 you win! \uD83C\uDF89' : 'Checkmate \u2013 the computer wins.';
  } else {
    res = 'draw';
    text = game.isStalemate() ? 'Draw by stalemate.' : game.isThreefoldRepetition() ? 'Draw by repetition.'
      : game.isInsufficientMaterial() ? 'Draw: not enough material.' : 'Draw (50-move rule).';
  }
  finishGame(res, text);
  return true;
}

async function finishGame(res, text) {
  over = true;
  $('result').hidden = false;
  const outcome = $('result-outcome');
  if (outcome) { outcome.textContent = res === 'win' ? 'WIN' : res === 'loss' ? 'LOSE' : 'DRAW'; outcome.className = `result-outcome ${res}`; }
  $('result-text').textContent = text;
  $('modal-outcome').textContent = res === 'win' ? 'WIN' : res === 'loss' ? 'LOSE' : 'DRAW';
  $('modal-outcome').className = `result-outcome ${res}`;
  $('modal-reason').textContent = text;
  clearInterval(clockTimer);
  if (!$('game-over').open) $('game-over').showModal();
  $('status').textContent = text;
  playSound('end');
  board.announce(text);
  if (reported) return;
  reported = true;
  const ok = await record('/api/progress/game', {
    result: res, level, color: player === 'w' ? 'white' : 'black', moves: Math.ceil(game.history().length / 2),
  });
  $('save-note').textContent = loggedIn() ? (ok ? 'Result saved to your progress.' : 'Could not save the result.') : 'Log in to save your results.';
}

function update() {
  const hist = game.history();
  const ol = $('moves');
  ol.innerHTML = '';
  for (let i = 0; i < hist.length; i += 2) for (let j = 0; j < 2; j++) if (hist[i + j]) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'move-cell';
    const annotation = annotations[i + j];
    button.textContent = `${hist[i + j]}${annotation ? ` ${annotation.symbol}` : ''}`;
    button.setAttribute('role', 'listitem');
    if ((reviewPly !== null && reviewPly === i + j + 1) || (reviewPly === null && i + j === hist.length - 1)) button.classList.add('current');
    if (annotation) button.title = `${annotation.label} — ${annotation.explanation} Best: ${annotation.bestSan}`;
    button.addEventListener('click', () => showReview(i + j + 1)); ol.appendChild(button);
  }
  ol.parentElement.scrollTop = ol.parentElement.scrollHeight;
  // captured pieces
  const cap = { w: [], b: [] }; // pieces captured BY colour
  let score = 0;
  for (const m of game.history({ verbose: true })) if (m.captured) {
    cap[m.color].push(m.captured);
    score += (m.color === 'w' ? 1 : -1) * VAL[m.captured];
  }
  const icon = (type, color) => `<img class="captured-piece" src="/static/pieces/chessnut/${color}${type.toUpperCase()}.svg" alt="${type} captured">`;
  const fmt = (arr, color) => arr.sort((a, b) => VAL[b] - VAL[a]).map((t) => icon(t, color)).join('');
  const computerColor = player === 'w' ? 'b' : 'w';
  $('top-caps').innerHTML = fmt(cap[computerColor], player) + (score * (computerColor === 'w' ? 1 : -1) > 0 ? `<b class="material-adv">+${Math.abs(score)}</b>` : '');
  $('bottom-caps').innerHTML = fmt(cap[player], computerColor) + (score * (player === 'w' ? 1 : -1) > 0 ? `<b class="material-adv">+${Math.abs(score)}</b>` : '');
  const adv = score === 0 ? 'Material is equal.' : `${score > 0 ? 'White' : 'Black'} is ahead by ${Math.abs(score)}.`;
  $('material').textContent = adv;
  const evalEl = $('eval-fill');
  if (evalEl) {
    const cp = Math.max(-900, Math.min(900, evaluate(game)));
    evalEl.style.height = `${50 + cp / 36}%`;
    const bar = evalEl.parentElement;
    let number = $('eval-number');
    if (!number) { number = document.createElement('strong'); number.id = 'eval-number'; bar.appendChild(number); }
    number.textContent = `${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(1)}`;
    number.setAttribute('aria-label', `Evaluation ${number.textContent}`);
  }
  if (!over && !thinking) {
    $('status').textContent = game.turn() === player
      ? (game.inCheck() ? 'Check! Your move.' : 'Your move.')
      : 'Computer to move.';
  }
  $('undo').disabled = thinking || hist.length === 0 || over;
  renderClocks();
}

function showReview(ply) {
  const history = game.history(); const view = new Chess();
  for (let i = 0; i < Math.min(ply, history.length); i++) view.move(history[i]);
  reviewPly = ply < history.length ? ply : null;
  board.setGame(reviewPly === null ? game : view);
  board.setMovable(reviewPly === null && !over && !thinking && game.turn() === player ? player : null);
  $('review-label').textContent = reviewPly === null ? 'Live position' : `Reviewing move ${ply}`;
  update();
}

$('new').addEventListener('click', () => {
  newGame();
  document.querySelector('.new-game-panel').open = false;
  if (window.matchMedia('(max-width: 1000px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
});
$('flip').addEventListener('click', () => board.flip());
$('undo').addEventListener('click', () => {
  if (thinking || over) return;
  game.undo();
  if (game.turn() !== player && game.history().length > 0) game.undo();
  board.setLastMove(null);
  annotations.length = game.history().length;
  resetFeedback();
  board.setMovable(player);
  board.render();
  update();
});
$('resign').addEventListener('click', () => {
  if (over || game.history().length === 0) return;
  if (!window.confirm('Resign this game?')) return;
  finishGame('loss', 'You resigned. The computer wins.');
  board.setMovable(null);
});
$('best-move')?.addEventListener('click', () => {
  if (thinking || over || game.turn() !== player) return;
  const r = chooseMove(game.fen(), Math.max(2, level));
  if (r) { board.setHighlights([r.move.from, r.move.to]); board.announce(`Suggested move: ${r.move.san}`); }
});
$('download-pgn')?.addEventListener('click', () => {
  const pgn = game.pgn({ maxWidth: 0 });
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([pgn], { type: 'text/plain' })); link.download = 'chesslearn-game.pgn'; link.click(); URL.revokeObjectURL(link.href);
});
newGame();

for (const [id, ply] of [['first-move', 0], ['back-move', -1], ['forward-move', 1], ['last-move', Infinity]]) {
  $(id).addEventListener('click', () => {
    const history = game.history();
    const current = reviewPly === null ? history.length : reviewPly;
    const next = id === 'first-move' ? 0 : id === 'last-move' ? history.length : Math.max(0, Math.min(history.length, current + ply));
    showReview(next);
  });
}
document.addEventListener('keydown', (event) => {
  if (event.target.matches('input,select,textarea,button')) return;
  if (event.key === 'ArrowLeft') $('back-move').click();
  if (event.key === 'ArrowRight') $('forward-move').click();
});
$('rematch').addEventListener('click', newGame);
$('new-from-modal').addEventListener('click', () => { $('game-over').close(); document.querySelector('.new-game-panel').open = true; });
$('review-game').addEventListener('click', () => { $('game-over').close(); showReview(game.history().length - 1); });
$('modal-pgn').addEventListener('click', () => $('download-pgn').click());

document.querySelectorAll('.colour').forEach((b) => b.addEventListener('click', () => {
  chosenColor = b.dataset.color;
  document.querySelectorAll('.colour').forEach((x) => x.classList.toggle('selected', x === b));
}));

document.querySelectorAll('.level-card').forEach((card, index) => {
  if (!card.querySelector('.strength')) {
    const strength = document.createElement('em');
    strength.className = 'strength';
    strength.textContent = `~${STRENGTH[index + 1]}`;
    strength.title = 'Approximate playing strength';
    card.appendChild(strength);
  }
});
