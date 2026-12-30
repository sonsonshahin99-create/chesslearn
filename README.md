# ChessLearn: a web-based chess learning application

Bachelor thesis project. A website where beginner and intermediate players learn chess through
**interactive lessons**, **tactical puzzles** and **practice games against a computer opponent**,
with **progress tracking** for registered users.

## Run it (Windows, macOS or Linux)

You need Python 3.9+ only. No Node.js and no internet are needed to run it.

```
cd ChessLearn
python -m venv venv
venv\Scripts\Activate.ps1       (macOS/Linux: source venv/bin/activate)
pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000 in your browser. The database file `chesslearn.db` is created automatically.
Set `CHESSLEARN_SECRET` to a long random string before any real deployment.
If PowerShell prevents activation, run `venv\Scripts\python.exe -m pip install -r requirements.txt` and `venv\Scripts\python.exe app.py` instead. Set `PORT` to use a port other than 5000.

### Deploy to Render

The included `render.yaml` configures a free Python web service. Connect this repository in Render and use the Blueprint flow. Render generates `CHESSLEARN_SECRET` during setup. Free instances use ephemeral storage, so SQLite accounts and progress can reset after restarts. For durable progress, configure a paid persistent disk and set `CHESSLEARN_DATABASE=/var/data/chesslearn.db`.

## Features

| Feature | Where |
|---|---|
| Interactive chessboard (click to move, legal-move dots, promotion dialog, keyboard navigation) | `static/js/board.js` |
| 12 lessons (board and pieces, special rules, tactics, openings, checkmates, piece values, attack and defence, discovered attacks, pawn structure, king and pawn endings, opening traps, middlegame plans) with exercises | `data/lessons.json`, `static/js/lesson.js` |
| 81 puzzles in 11 themes with theme/level filters, a random button and multi-move solutions; every one is checked by the engine | `data/puzzles.json`, `static/js/puzzles.js` |
| AI opponent, 4 levels: worker-backed iterative deepening, time limits, alpha-beta, transposition table, quiescence, opening book, pruning, heuristics and move ordering | `static/js/ai.js`, `static/js/ai-worker.js` |
| Accounts and progress tracking (Flask + SQLite, hashed passwords, CSRF protection) | `app.py`, `schema.sql` |

### Modern UI refresh

The interface uses an original dark-first responsive design with a persisted light/dark toggle,
green/brown/blue board themes, local Chessnut SVG pieces and a Classic alternative,
pointer/touch drag-and-drop, legal move dots, check glow, move sounds, an evaluation bar,
best-move hints, a fourth Expert AI level, and PGN download. Preferences are stored locally in
the browser and are intentionally independent of the server account.

## Architecture

```
Browser (HTML/CSS/JavaScript, ES modules)           Server (Python / Flask)
  chess.js   rules, move generation, FEN/SAN          app.py       routes, auth, JSON API
  ai.js      iterative search + mate solver          schema.sql   users, lesson_progress,
  ai-worker.js background AI calculations
  board.js   board UI                                              puzzle_progress, games
  lesson.js / puzzles.js / play.js / progress.js      chesslearn.db  SQLite
        |   fetch() JSON   ----------------------->   /api/progress, /api/progress/{lesson,puzzle,game}
```

The rules and the AI run in the browser; the AI uses a Web Worker so the page remains responsive.
The server stores users and progress, and serves the lesson and puzzle content.

### REST API

| Method and path | Purpose | Login |
|---|---|---|
| `GET /api/lessons`, `GET /api/puzzles` | content | no |
| `GET /api/me` | who is logged in | no |
| `GET /api/progress` | lessons done, puzzles solved, game stats | yes |
| `POST /api/progress/lesson` `{lesson_id}` | mark lesson completed | yes |
| `POST /api/progress/puzzle` `{puzzle_id, solved}` | record a puzzle attempt | yes |
| `POST /api/progress/game` `{result, level, color, moves}` | record a finished game | yes |

### Database

`users(id, username, password_hash, created_at)`,
`lesson_progress(user_id, lesson_id, completed_at)`,
`puzzle_progress(user_id, puzzle_id, solved, attempts, solved_at)`,
`games(id, user_id, result, level, color, moves, played_at)`.

## Tests

```
python -m pytest -q tests          # 11 backend tests (auth, CSRF, validation, progress, assets)
node tests/verify_content.mjs      # checks every lesson FEN/move and every puzzle with the chess engine
node tests/benchmark_ai.mjs        # times 20 representative positions per AI level
```

Node.js is only needed for the second command. `verify_content.mjs` proves that each puzzle really has the
forced mate it claims and that every lesson exercise move is legal.

## Adding content

Add a lesson step or a puzzle in `data/*.json` (FEN position + expected move such as `"e2-e4"`), then run
`node tests/verify_content.mjs` to validate it.

## Local third-party assets and licenses

| Asset | Author | License | Local notice |
|---|---|---|---|
| Chessnut SVG pieces (12 files) | Alexis Luengas, 2015 | Apache License 2.0 | `static/pieces/chessnut/LICENSE.txt`, `COPYRIGHT.txt` |
| Lucide SVG icons (17 files, bundled into a sprite) | Lucide Icons and Contributors, 2026 | ISC | `static/icons/LICENSE.txt` |
| chess.js 1.4.0 | Jeff Hlywa and contributors | BSD 2-Clause | `static/js/vendor/chess.js.LICENSE.txt` |

The alternative Classic piece style uses Unicode chess glyphs and contains no third-party image files. Chessnut is credited in the visible site footer. All assets are served locally.

## Limitations (good material for the thesis conclusion)

* The AI has no Stockfish integration; it is a teaching opponent, not a tournament engine.
* Puzzles and lessons are a fixed starter set, not a date-based daily puzzle service.
* Clocks, post-game review, ratings, streaks and badges are future work.
* The development server of Flask is used; production use needs a WSGI server (for example gunicorn or waitress).

## How the content is verified

* `node tests/verify_content.mjs` checks every lesson FEN and exercise move, every mate puzzle (forced mate and its depth),
  every multi-move solution (all moves legal) and the king-and-pawn endings with an exact solver (`tests/kpk.mjs`).
* `node tests/verify_content.mjs --deep` also proves that each tactic puzzle has one best move that wins material.
* `tools/generate_puzzles.mjs` made the new puzzles from templates (fork, pin, skewer, discovered attack, hanging piece,
  removing the defender, mates, endgames). Positions are program-generated and engine-verified, not copied from a database.
  `tools/merge_puzzles.py` merges them into `data/puzzles.json`; `tools/build_lessons.mjs` builds lessons 6-12.
