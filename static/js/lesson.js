import { Chess } from './vendor/chess.js';
import { ChessBoard } from './board.js?v=20261232-1';
import { loggedIn, record, richText } from './common.js';

const lesson = JSON.parse(document.getElementById('lesson-data').textContent);
const nextId = document.getElementById('lesson-data').dataset.next || '';
const $ = (id) => document.getElementById(id);
let idx = 0, taskDone = false, game = new Chess();

const board = new ChessBoard($('board'), { game, onAttempt });

function loadStep() {
  const s = lesson.steps[idx];
  game = new Chess(s.fen);
  taskDone = !s.task;
  board.setGame(game);
  board.setLastMove(null);
  board.setHighlights(s.highlight || []);
  board.setOrientation('w');
  board.setMovable(s.task ? game.turn() : null);
  $('step-text').innerHTML = richText(s.text);
  $('feedback').textContent = s.task ? 'Your turn: make the move.' : '';
  $('feedback').className = 'feedback';
  $('step-count').textContent = `Step ${idx + 1} of ${lesson.steps.length}`;
  $('bar').style.width = `${(idx / lesson.steps.length) * 100}%`;
  $('bar').parentElement.setAttribute('aria-valuenow', String(idx));
  $('hint').hidden = !s.task;
  $('prev').disabled = idx === 0;
  updateNext();
}

function updateNext() {
  const last = idx === lesson.steps.length - 1;
  const nx = $('next');
  nx.textContent = last ? 'Finish lesson' : 'Next step';
  nx.disabled = !taskDone;
}

function onAttempt(m) {
  const s = lesson.steps[idx];
  if (!s.task || taskDone) return false;
  const key = `${m.from}-${m.to}`;
  const fb = $('feedback');
  if (!s.task.expect.includes(key)) {
    fb.textContent = 'Legal, but not the move for this exercise. Try again!';
    fb.className = 'feedback bad';
    return false;
  }
  const result = game.move(m);
  board.setLastMove(result);
  taskDone = true;
  fb.textContent = '\u2713 ' + s.task.success;
  fb.className = 'feedback good';
  board.setMovable(null);
  board.announce('Correct. ' + s.task.success);
  updateNext();
  return true;
}

$('next').addEventListener('click', async () => {
  if (idx < lesson.steps.length - 1) { idx++; loadStep(); return; }
  $('bar').style.width = '100%';
  const saved = await record('/api/progress/lesson', { lesson_id: lesson.id });
  $('lesson-main').hidden = true;
  $('lesson-done').hidden = false;
  $('save-note').textContent = loggedIn()
    ? (saved ? 'Your progress was saved.' : 'Could not save your progress (offline?).')
    : 'Log in or create an account to save your progress.';
  if (nextId) $('next-link').hidden = false;
  $('lesson-done').querySelector('h2').focus();
});
$('prev').addEventListener('click', () => { if (idx > 0) { idx--; loadStep(); } });
$('hint').addEventListener('click', () => {
  const s = lesson.steps[idx];
  if (s.task) { $('feedback').textContent = 'Hint: ' + s.task.hint; $('feedback').className = 'feedback'; }
});
$('restart').addEventListener('click', loadStep);
loadStep();
