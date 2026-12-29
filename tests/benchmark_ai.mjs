// Repeatable 20-position timing sample for each AI level.
import { performance } from 'node:perf_hooks';
import { Chess } from '../static/js/vendor/chess.js';
import { chooseMove, LEVELS } from '../static/js/ai.js';

const openings = [
  'e4 e5 Nf3 Nc6', 'd4 d5 c4 e6', 'e4 c5 Nf3 d6', 'd4 Nf6 c4 g6',
  'e4 e6 d4 d5', 'c4 e5 Nc3 Nf6', 'Nf3 d5 g3 Nf6', 'e4 c6 d4 d5',
  'd4 d5 Nf3 Nf6', 'e4 e5 Nc3 Nf6', 'c4 c5 Nc3 Nc6', 'd4 Nf6 Nf3 e6',
  'e4 e5 Bc4 Bc5', 'd4 d5 Bf4 Nf6', 'Nf3 Nf6 c4 e6', 'e4 e5 Nf3 d6',
  'd4 d5 c4 c6', 'e4 c5 Nc3 Nc6', 'Nf3 d5 d4 Nf6', 'c4 Nf6 Nc3 e5',
];

for (const [level, config] of Object.entries(LEVELS)) {
  const times = [];
  for (const opening of openings) {
    const game = new Chess();
    for (const move of opening.split(' ')) game.move(move);
    const start = performance.now();
    chooseMove(game.fen(), Number(level), () => 0.5);
    times.push(performance.now() - start);
  }
  const mean = times.reduce((sum, time) => sum + time, 0) / times.length;
  console.log(`${config.name}: mean ${mean.toFixed(0)} ms, max ${Math.max(...times).toFixed(0)} ms (20 positions)`);
}
