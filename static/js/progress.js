import { api } from './common.js';
const $ = (id) => document.getElementById(id);

function bar(el, done, total) {
  el.style.width = total ? `${Math.round((done / total) * 100)}%` : '0%';
  el.parentElement.setAttribute('aria-valuenow', String(done));
  el.parentElement.setAttribute('aria-valuemax', String(total));
}

const r = await api('/api/progress');
if (!r.ok) {
  $('anon').hidden = false;
} else {
  const d = r.data;
  $('dash').hidden = false;
  $('who').textContent = d.username;
  $('lessons-txt').textContent = `${d.lessons.done.length} / ${d.lessons.total}`;
  bar($('lessons-bar'), d.lessons.done.length, d.lessons.total);
  $('puzzles-txt').textContent = `${d.puzzles.solved} / ${d.puzzles.total}`;
  bar($('puzzles-bar'), d.puzzles.solved, d.puzzles.total);
  const c = d.games.counts;
  $('g-win').textContent = c.win; $('g-draw').textContent = c.draw; $('g-loss').textContent = c.loss;
  const tbody = $('recent');
  tbody.innerHTML = '';
  const names = { 1: 'Beginner', 2: 'Intermediate', 3: 'Advanced' };
  for (const g of d.games.recent) {
    const tr = document.createElement('tr');
    for (const v of [g.played_at, names[g.level], g.color, g.moves, g.result]) {
      const td = document.createElement('td'); td.textContent = v; tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  $('no-games').hidden = d.games.recent.length > 0;
}
