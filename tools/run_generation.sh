#!/bin/sh
# Regenerates the new puzzles into tools/generated/*.json. A search can occasionally get stuck on an odd
# position, so each run is killed after 45 seconds and another seed is tried; results from finished runs are kept.
mkdir -p tools/generated
run() { # theme count seed
  TIME_LIMIT=35 timeout 45 node tools/generate_puzzles.mjs "$1" "$2" "$3" > "tools/generated/$1_$3.json" 2> "tools/generated/$1_$3.log" || rm -f "tools/generated/$1_$3.json"
}
( for s in 31 32 33 34 35 36 37 38; do run pin 3 $s; done; for s in 31 32 33 34; do run stalemate 2 $s; done ) &
( for s in 31 32 33 34 35 36; do run defender 2 $s; done; for s in 31 32 33 34; do run skewer 2 $s; done; for s in 31 32 33; do run hanging 2 $s; done ) &
wait
