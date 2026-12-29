#!/usr/bin/env python3
"""Merge engine-verified puzzles from tools/generated/*.json into data/puzzles.json.

Keeps puzzles p01-p17 (ids never change, so saved progress stays valid). Two of them
(p14 pawn fork, p17 pin; pin positions are hard to make winning, so p17 became a skewer) failed the engine check and are replaced in place.
"""
import glob, json, random, sys
ROOT = __file__.rsplit('/tools/', 1)[0]
orig = json.load(open(f'{ROOT}/tools/puzzles_original.json'))
pool = {}
for f in sorted(glob.glob(f'{ROOT}/tools/generated/*.json')):
    try: data = json.load(open(f))
    except Exception: continue
    for p in data: pool.setdefault(p['theme'], []).append(p)

def norm(p):
    if p['type'] == 'mate' and p['theme'] not in ('Back-rank mate', 'Smothered mate', 'Ladder mate'):
        p['theme'] = 'Mate in one' if p.get('mate_in') == 1 else 'Mate in two'
    return p
flat = [norm(p) for v in pool.values() for p in v]
by = {}
seen = {p['fen'] for p in orig}
for p in flat:
    if p['fen'] in seen: continue
    seen.add(p['fen']); by.setdefault(p['theme'], []).append(p)

quota = {'Mate in one': 14, 'Mate in two': 14, 'Back-rank mate': 8, 'Smothered mate': 2, 'Ladder mate': 4, 'Knight fork': 9, 'Pawn fork': 2,
         'Skewer': 7, 'Discovered attack': 6, 'Hanging piece': 7, 'Removing the defender': 6,
         'King and pawn endgame': 4, 'Stalemate trick': 2}
LEGACY = {'Rook mate': 'Mate in one', 'Rook and king': 'Mate in one', 'Combination': 'Mate in two'}
result = [dict(p, theme=LEGACY.get(p['theme'], p['theme'])) for p in orig]
# replace the two puzzles that are not real tactics
def take(theme):
    return by[theme].pop(0) if by.get(theme) else None
for pid, theme in (('p14', 'Pawn fork'), ('p17', 'Skewer')):
    new = take(theme) or take('Knight fork')
    if new:
        i = next(i for i, p in enumerate(result) if p['id'] == pid)
        new.update(id=pid, title=f"{new['theme']} {pid[1:]}"); result[i] = new
        result[i] = {k: result[i][k] for k in ('id', 'title') + tuple(k for k in result[i] if k not in ('id', 'title'))}
n = max(int(p['id'][1:]) for p in result)
count = {}
for p in result: count[p['theme']] = count.get(p['theme'], 0) + 1
for theme, q in quota.items():
    for p in by.get(theme, [])[:q]:
        n += 1; count[theme] = count.get(theme, 0) + 1
        out = {'id': f'p{n:02d}', 'title': f"{theme} {count[theme]}"}
        out.update({k: v for k, v in p.items() if k not in ('id', 'title')})
        result.append(out)
json.dump(result, open(f'{ROOT}/data/puzzles.json', 'w'), indent=2, ensure_ascii=False); open(f'{ROOT}/data/puzzles.json', 'a').write('\n')
from collections import Counter
print(len(result), 'puzzles'); print(Counter(p['theme'] for p in result))
