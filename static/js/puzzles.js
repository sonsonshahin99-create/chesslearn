import { Chess } from './vendor/chess.js';
import { ChessBoard } from './board.js?v=20261232-1';
import { mateMoves, stubbornReply } from './ai.js';
import { api, loggedIn, record } from './common.js';

const $ = (id) => document.getElementById(id);
let puzzles = [], detail = {}, cur = null, game = new Chess();
let remaining = 0, allowed = [], locked = false, solved = false, failedThis = false;
let step = 0;                                   // index into cur.solution for 'sequence' puzzles
const filters = { theme: 'all', level: 'all', unsolved: false };

const board = new ChessBoard($('board'), { game, onAttempt });

async function init() {
  const wakeTimer = setTimeout(() => { $('feedback').textContent = 'Waking up the server...'; }, 2000);
  puzzles = (await api('/api/puzzles')).data || [];
  clearTimeout(wakeTimer);
  $('board').classList.remove('loading-skeleton');
  await refreshProgress();
  buildFilters();
  const hash = location.hash.slice(1);
  start(puzzles.find((p) => p.id === hash) || puzzles.find((p) => !detail[p.id]?.solved) || puzzles[0]);
}

function visible() {
  return puzzles.filter((p) => (filters.theme === 'all' || p.theme === filters.theme)
    && (filters.level === 'all' || String(p.difficulty) === filters.level)
    && (!filters.unsolved || !detail[p.id]?.solved || (cur && p.id === cur.id)));
}

function buildFilters() {
  const sel = $('f-theme');
  for (const t of [...new Set(puzzles.map((p) => p.theme))].sort()) {
    const o = document.createElement('option');
    o.value = t; o.textContent = `${t} (${puzzles.filter((p) => p.theme === t).length})`;
    sel.appendChild(o);
  }
  sel.addEventListener('change', () => { filters.theme = sel.value; renderList(); });
  $('f-level').addEventListener('change', (e) => { filters.level = e.target.value; renderList(); });
  $('f-unsolved').addEventListener('change', (e) => { filters.unsolved = e.target.checked; renderList(); });
  $('random').addEventListener('click', () => {
    const pool = visible().filter((p) => !cur || p.id !== cur.id);
    if (pool.length) start(pool[Math.floor(Math.random() * pool.length)]);
    else say('No other puzzle matches the filters.');
  });
}

// Does the move the player made match the expected "from-to[promotion]" key?
function sameMove(m, expected) {
  const base = `${m.from}-${m.to}`;
  return expected.length > 5 ? base + (m.promotion || '') === expected : base === expected.slice(0, 5);
}

async function refreshProgress() {
  detail = {};
  if (!loggedIn()) return;
  const r = await api('/api/progress');
  if (r.ok) detail = r.data.puzzles.detail || {};
}

function renderList() {
  const ul = $('puzzle-list');
  ul.innerHTML = '';
  const list = visible();
  if (!list.length) { const li = document.createElement('li'); li.className = 'meta'; li.textContent = 'No puzzles match these filters.'; ul.appendChild(li); }
  for (const p of list) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    const done = detail[p.id]?.solved;
    b.className = 'plist-item' + (cur && cur.id === p.id ? ' current' : '');
    b.setAttribute('aria-label', `${p.title}, difficulty ${p.difficulty} of 3${done ? ', solved' : ''}`);
    const t = document.createElement('span');
    t.textContent = p.title;
    const m = document.createElement('span');
    m.className = 'meta';
    m.textContent = `${'\u25CF'.repeat(p.difficulty)}${'\u25CB'.repeat(3 - p.difficulty)}${done ? '  \u2713' : ''}`;
    b.append(t, m);
    b.addEventListener('click', () => start(p));
    li.appendChild(b);
    ul.appendChild(li);
  }
  const n = Object.values(detail).filter((d) => d.solved).length;
  $('solved-count').textContent = loggedIn() ? `${n} of ${puzzles.length} solved \u2022 showing ${list.length}` : `${puzzles.length} puzzles \u2022 showing ${list.length}`;
}

function say(text, kind = '') { const f = $('feedback'); f.textContent = text; f.className = 'feedback ' + kind; board.announce(text); }

function start(p) {
  cur = p;
  location.hash = p.id;
  game = new Chess(p.fen);
  solved = false; locked = false; failedThis = false; step = 0;
  board.setGame(game);
  board.setLastMove(null);
  board.setHighlights([]);
  board.setOrientation(game.turn());
  board.setMovable(game.turn());
  $('p-title').textContent = p.title;
  $('p-theme').textContent = `${p.theme} \u2022 ${game.turn() === 'w' ? 'White' : 'Black'} to move`;
  $('goal').textContent = p.type === 'mate' ? `Checkmate in ${p.mate_in}` : 'Find the best move';
  $('explain').hidden = true;
  $('explain').textContent = '';
  if (p.type === 'sequence') $('goal').textContent = `Win material: ${Math.ceil(p.solution.length / 2)} move${p.solution.length > 2 ? 's' : ''} deep`;
  if (p.type === 'mate') { remaining = p.mate_in; allowed = mateMoves(p.fen, remaining); }
  say(`${game.turn() === 'w' ? 'White' : 'Black'} to move. ${p.type === 'mate' ? 'Find the checkmate!' : 'Find the best move!'}`);
  $('next').hidden = true;
  renderList();
}

function onAttempt(m) {
  if (solved || locked) return false;
  const san = game.move(m);          // throws never: board only offers legal moves
    let correct;
  if (cur.type === 'mate') correct = allowed.includes(san.san);
  else if (cur.type === 'sequence') correct = sameMove(m, cur.solution[step]);
  else correct = sameMove(m, cur.answer);
  if (!correct) {
    game.undo();
    if (!failedThis) { failedThis = true; record('/api/progress/puzzle', { puzzle_id: cur.id, solved: false }); }
    say('Not the best move. Try again, or use the hint.', 'bad');
    return false;
  }
  board.setLastMove(san);
  if (cur.type === 'sequence') {
    step += 1;
    if (step >= cur.solution.length) { finish(); return true; }
    locked = true; board.setMovable(null);
    say('Correct! Wait for the reply\u2026', 'good');
    setTimeout(() => {
      const [f, t, promo] = [cur.solution[step].slice(0, 2), cur.solution[step].slice(3, 5), cur.solution[step][5]];
      const r = game.move({ from: f, to: t, promotion: promo });
      board.setLastMove(r); step += 1;
      board.setMovable(game.turn()); board.render(); locked = false;
      if (step >= cur.solution.length) finish(); else say(`The opponent replied ${r.san}. Keep going!`);
    }, 600);
    return true;
  }
  if (cur.type === 'move' || game.isCheckmate()) { finish(); return true; }
  // Mate in 2+: the opponent defends, then the player continues.
  locked = true;
  say('Correct! Wait for the reply\u2026', 'good');
  board.setMovable(null);
  setTimeout(() => {
    const reply = stubbornReply(game.fen(), remaining - 1);
    const r = game.move(reply);
    board.setLastMove(r);
    remaining -= 1;
    allowed = mateMoves(game.fen(), remaining);
    board.setMovable(game.turn());
    board.render();
    locked = false;
    say(`The opponent replied ${r.san}. Now find the mate in ${remaining}!`);
  }, 600);
  return true;
}

async function finish() {
  solved = true;
  board.setMovable(null);
  say('\u2713 Solved! ' + (cur.type === 'mate' ? 'Checkmate!' : cur.type === 'sequence' ? 'You won material!' : 'Great move!'), 'good');
  $('explain').hidden = false;
  $('explain').textContent = cur.explanation;
  $('next').hidden = false;
  $('next').focus();
  await record('/api/progress/puzzle', { puzzle_id: cur.id, solved: true });
  if (loggedIn()) { await refreshProgress(); renderList(); }
}

$('hint').addEventListener('click', () => { if (cur) say('Hint: ' + cur.hint); });
$('retry').addEventListener('click', () => start(cur));
$('solution').addEventListener('click', () => {
  if (!cur || solved) return;
  if (!failedThis) { failedThis = true; record('/api/progress/puzzle', { puzzle_id: cur.id, solved: false }); }
  const g = new Chess(cur.fen);
  let text;
  if (cur.type === 'mate') text = allowed.join(' or ');
  else if (cur.type === 'sequence') {
    const sg = new Chess(cur.fen), sans = [];
    for (const k of cur.solution) sans.push(sg.move({ from: k.slice(0, 2), to: k.slice(3, 5), promotion: k[5] }).san);
    text = sans.join(', ');
    board.setHighlights(cur.solution[0].slice(0, 5).split('-'));
  } else { const [f, t] = cur.answer.split('-'); text = g.moves({ verbose: true }).find((x) => x.from === f && x.to === t).san; }
  if (cur.type === 'move') board.setHighlights(cur.answer.slice(0, 5).split('-'));
  say('Solution: ' + text);
  $('explain').hidden = false;
  $('explain').textContent = cur.explanation;
});
$('next').addEventListener('click', () => {
  const list = visible();
  const i = list.findIndex((p) => p.id === cur.id);
  start(list[(i + 1) % list.length] || puzzles[0]);
});

window.addEventListener('hashchange', () => {
  const p = puzzles.find((x) => x.id === location.hash.slice(1));
  if (p && (!cur || p.id !== cur.id)) start(p);
});

init();
