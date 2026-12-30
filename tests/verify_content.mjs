// Verifies every lesson step and puzzle with the chess engine.
// Run:  node tests/verify_content.mjs
import { readFileSync } from 'node:fs';
import { Chess } from '../static/js/vendor/chess.js';
import { chooseMove, LEVELS, mateMoves } from '../static/js/ai.js';
import { judge, judgeMoves } from './kpk.mjs';
import { scoreMoves } from '../tools/puzzle_engine.mjs';

const DEEP = process.argv.includes('--deep'); // also prove with the search engine that every tactic has a unique best move

const lessons = JSON.parse(readFileSync(new URL('../data/lessons.json', import.meta.url)));
const puzzles = JSON.parse(readFileSync(new URL('../data/puzzles.json', import.meta.url)));
let errors = 0, checks = 0;
const fail = (m) => { errors++; console.log('FAIL', m); };
const sqOk = (s) => /^[a-h][1-8]$/.test(s);

function tryMove(game, ft) {
  const [from, to] = ft.split('-');
  return game.moves({ verbose: true }).find((m) => m.from === from && m.to === to);
}

for (const l of lessons) {
  l.steps.forEach((s, i) => {
    const tag = `${l.id}#${i + 1}`;
    let g;
    try { g = new Chess(s.fen); } catch (e) { return fail(`${tag} bad FEN ${s.fen}`); }
    checks++;
    (s.highlight || []).forEach((q) => { if (!sqOk(q)) fail(`${tag} bad highlight ${q}`); });
    if (s.task) {
      for (const ex of s.task.expect) {
        const m = tryMove(g, ex);
        if (!m) fail(`${tag} expected move ${ex} is illegal`);
        checks++;
      }
      // King and pawn endings are solved exactly: every accepted move must keep the win.
      const j = l.id === 'king-pawn-endings' ? judge(s.fen) : null;
      if (j && j.outcome === 'win' && g.turn() === j.strong) {
        const res = judgeMoves(s.fen).results;
        for (const ex of s.task.expect) {
          const r = res.find((x) => `${x.from}-${x.to}` === ex);
          if (r && r.outcome !== 'win') fail(`${tag} ${ex} does not keep the win`);
          checks++;
        }
        const winners = res.filter((x) => x.outcome === 'win' && (!x.promotion || x.promotion === 'q')).map((x) => `${x.from}-${x.to}`);
        for (const w of winners) if (!s.task.expect.includes(w)) console.log(`  note ${tag}: ${w} also wins but is not accepted`);
      }
    }
    if (/stalemate/i.test(s.text) && s.text.includes('Black to move')) {
      if (!g.isStalemate()) fail(`${tag} should be stalemate`);
    }
  });
}

const ids = new Set();
for (const p of puzzles) {
  if (ids.has(p.id)) fail(`duplicate puzzle id ${p.id}`);
  ids.add(p.id);
  let g;
  try { g = new Chess(p.fen); } catch (e) { fail(`${p.id} bad FEN`); continue; }
  checks++;
  if (p.type === 'mate') {
    const sols = mateMoves(p.fen, p.mate_in);
    if (sols.length === 0) fail(`${p.id} has no forced mate in ${p.mate_in}`);
    if (p.mate_in > 1 && p.mate_in - 1 >= 1 && mateMoves(p.fen, p.mate_in - 1).length > 0)
      fail(`${p.id} is faster than mate in ${p.mate_in}`);
    console.log(`  ${p.id} mate in ${p.mate_in}: ${sols.join(', ')}`);
  } else if (p.type === 'move') {
    const m = tryMove(g, p.answer);
    if (!m) fail(`${p.id} answer ${p.answer} is illegal`);
    else console.log(`  ${p.id} answer ${m.san}`);
  } else if (p.type === 'sequence') {
    // Alternating moves: player, opponent, player ... every move must be legal, and the player's first move is the answer.
    const sg = new Chess(p.fen), sans = [];
    p.solution.forEach((k, i) => {
      const mv = sg.moves({ verbose: true }).find((x) => `${x.from}-${x.to}${x.promotion || ''}` === k || (k.length === 5 && `${x.from}-${x.to}` === k));
      if (!mv) return fail(`${p.id} solution move ${i + 1} (${k}) is illegal`);
      sans.push(sg.move(mv).san);
    });
    if (p.solution.length % 2 === 0) fail(`${p.id} solution must end with the player's move`);
    console.log(`  ${p.id} sequence ${sans.join(' ')}`);
  } else fail(`${p.id} unknown type`);
  if (!['mate', 'move', 'sequence'].includes(p.type)) continue;
  const first = p.type === 'mate' ? null : (p.answer || p.solution[0]);
  if (first && p.type === 'sequence' && p.solution[0].slice(0, 5) !== first.slice(0, 5)) fail(`${p.id} answer differs from the first solution move`);
  if (p.type === 'move' && p.theme === 'King and pawn endgame' && judge(p.fen)) {
    const win = judgeMoves(p.fen).results.filter((x) => x.outcome === (judge(p.fen).strong === g.turn() ? 'win' : 'draw')).map((x) => `${x.from}-${x.to}`);
    if (!win.includes(first.slice(0, 5))) fail(`${p.id} ${first} is not an exact-solver best move`);
    else if (win.length > 1 && judge(p.fen).strong === g.turn()) fail(`${p.id} has more than one winning move`);
    checks++;
  } else if (DEEP && p.type !== 'mate' && p.theme !== 'Stalemate trick') {
    const sc = scoreMoves(p.fen, 3);
    const top = sc[0], next = sc[1];
    if (`${top.move.from}-${top.move.to}` !== first.slice(0, 5)) fail(`${p.id} engine prefers ${top.move.san} over the stored answer`);
    else if (next && next.score >= top.score) fail(`${p.id} has another move that is just as good: ${next.move.san}`);
    checks++;
  }
}

// Every advertised AI level must return a legal move within its time budget.
for (const [level, config] of Object.entries(LEVELS)) {
  const game = new Chess();
  const start = performance.now();
  const result = chooseMove(game.fen(), Number(level));
  const elapsed = performance.now() - start;
  checks++;
  if (!result || !game.moves().includes(result.move.san)) fail(`${config.name} returned an illegal move`);
  if (elapsed > config.timeMs + 1500) fail(`${config.name} exceeded its time budget: ${Math.round(elapsed)} ms`);
}

const expertMate = chooseMove('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 4, () => 0);
checks++;
if (!expertMate || !expertMate.move.san.includes('#')) fail('Expert missed mate in 1');

const queenCapture = chooseMove('4k3/8/8/8/8/3q4/4Q3/4K3 w - - 0 1', 4, () => 0);
checks++;
if (!queenCapture || queenCapture.move.from !== 'e2' || queenCapture.move.to !== 'd3') fail('Expert missed the free queen capture');

const normalOpening = new Chess();
for (const san of 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5 O-O'.split(' ')) normalOpening.move(san);
const intermediate = chooseMove(normalOpening.fen(), 2, () => 0);
checks++;
if (!intermediate || intermediate.move.piece === 'q') fail('Intermediate made an unsafe queen move in a normal opening');
console.log(`\n${checks} checks, ${errors} errors`);
process.exit(errors ? 1 : 0);
