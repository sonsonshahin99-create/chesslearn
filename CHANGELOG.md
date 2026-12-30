# Changelog

## 2026-12-30 - Stronger AI and Play polish
* Increased AI search strength with deeper levels, an opening book, MVV-LVA/PV/killer/history ordering, null-move pruning, late-move reductions, check extensions and richer positional evaluation.
* Added stronger Play-page review tools: captured-piece icons, material advantage, move highlighting, evaluation labels and strength hints.
* Added responsive phone layout refinements, touch drag-and-drop with promotion support, loading states, long-lived static caching and a first-visit welcome card.
* Added deployment and self-play smoke-test tooling; lessons and puzzles remain unchanged.

## 2026-12-28 - More content and a better puzzle page
* Lessons 6-12 added (12 in total); the original five are unchanged.
* Puzzles grew from 17 to 81, in 11 themes; every puzzle is checked by the engine. Two original puzzles (p14 and p17) did not
  win material in the engine check and were replaced; their ids are kept.
* Puzzle page: filters (theme, level, unsolved only), random puzzle, "X of Y solved", multi-move solutions.
* Tests: exact king-and-pawn solver for lessons, legality of multi-move solutions, optional `--deep` uniqueness check.

## 2026-12-28 — Board layout fix

- Fixed the Play page: the board was squeezed to a tiny square because the player bars and board were laid out in one row. They are now stacked (player bar, board, player bar) next to the evaluation bar, on desktop and phone.

## 2026-12-28 — Play interface and Render preparation

- Added level cards, colour controls, time-control selection, player bars, move navigation, and a game-over dialog to the Play page.
- Added clock countdowns, computer thinking-time accounting, move review controls, keyboard move navigation, and resignation confirmation.
- Added a Render Blueprint, environment-based database location, and deployment notes. The free Render plan has ephemeral SQLite storage.
- Updated the Play template test to check the level-card control.
- Content expansion, puzzle filtering and sequence play, modal actions/screenshots, and full browser QA remain unfinished.

## 2026-12-26 — Submission polish

- Added a local Lucide icon sprite to the navigation, page headings and home feature cards. The mobile menu has an active state, account actions at the bottom, keyboard activation and Escape dismissal.
- Made Chessnut the default SVG piece set and retained Classic. Bundled all 12 pieces locally and credited the Apache-2.0 author in the footer and README.
- Added iterative deepening, per-level time budgets, transposition caching, capture quiescence and principal-move ordering to the Web Worker AI, plus a thinking spinner.
- Fixed the game-result API to accept the Expert level.
- Derived home lesson, puzzle and AI-level counts from data; renamed the fixed puzzle feature to “Tactical puzzles.”
- Reformatted CSS with one property per line and labeled sections; updated tests and packaged a clean ZIP.

### AI timing (20 representative positions per level)

| Level | Before mean / max | After mean / max | Time budget |
|---|---:|---:|---:|
| Beginner | 8 / 15 ms | 32 / 78 ms | 300 ms |
| Intermediate | 118 / 198 ms | 231 / 410 ms | 300 ms |
| Advanced | 558 / 1121 ms | 903 / 1064 ms | 1000 ms |
| Expert | 5400 / 13956 ms | 2554 / 2639 ms | 2500 ms |

Expert returns the best *completed* iteration when its time budget expires. The other levels now search more and can take longer than before, but remain responsive. Small overruns are possible because the search checks its deadline periodically.

### Not finished in this update

- Stockfish WASM, clocks, post-game review, opening names, expanded content, ratings, streaks and badges remain future work.
- Classic still uses Unicode glyphs; Chessnut is the new default.

## Earlier 2026-12-26 — Modern platform refresh

### Completed

- Reworked the visual system into an original dark-first, responsive chess workspace with a light/dark toggle persisted in `localStorage`.
- Added a polished responsive homepage with hero, feature cards, stats and a decorative board preview.
- Added the initial piece-style picker and persisted board themes (green, brown, blue).
- Added last-move, legal-target, hint and check styling, pointer-based drag-and-drop (including touch), and move-entry animation.
- Added lightweight move/capture/check/game-end sounds with a persistent mute toggle.
- Added a fourth Expert level, worker-backed AI calculation, evaluation bar, best-move hint, and PGN download controls.
- Improved keyboard focus, contrast, responsive navigation and reduced-motion behavior.
- Refined the authored SVG pieces toward a cleaner Staunton-inspired silhouette and added explicit WIN / LOSE / DRAW result labels to game completion.
- Kept Flask, SQLite, vanilla ES modules and the existing content/auth/progress routes intact.
- Fixed the Windows test cleanup connection leak in `tests/test_app.py`.

### Not finished / future thesis work

- Full clock/time-control experience, post-game engine review and opening-name database.
- Stockfish WASM integration.
- Expanded content set (10 lessons / 50 puzzles), XP, streaks, badges and puzzle rating.
- A packaged open-license SVG piece library was completed in the submission polish above.
