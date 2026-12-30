// Quick self-play smoke test: each level plays ten games against the level below it.
import { Chess } from '../static/js/vendor/chess.js';
import { chooseMove } from '../static/js/ai.js';

const gamesPerMatch = 10;
for (let level = 2; level <= 4; level++) {
  let higher = 0, lower = 0, draws = 0;
  for (let gameNo = 0; gameNo < gamesPerMatch; gameNo++) {
    const game = new Chess();
    for (let ply = 0; ply < 120 && !game.isGameOver(); ply++) {
      const side = game.turn();
      const current = (gameNo + ply) % 2 === 0 ? level : level - 1;
      const result = chooseMove(game.fen(), current, () => ((gameNo * 31 + ply * 17) % 100) / 100);
      if (!result) break;
      game.move(result.move);
      if (game.isGameOver()) break;
      if (side !== game.turn()) continue;
    }
    if (game.isCheckmate()) {
      const winner = game.turn() === 'w' ? 'b' : 'w';
      if ((gameNo % 2 === 0 && winner === 'w') || (gameNo % 2 === 1 && winner === 'b')) higher++;
      else lower++;
    } else draws++;
  }
  console.log(`Level ${level} vs ${level - 1}: higher ${higher}, lower ${lower}, draws ${draws}`);
}
