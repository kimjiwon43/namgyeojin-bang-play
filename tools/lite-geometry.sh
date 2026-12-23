#!/bin/sh
# props-m 의 모델 삼각형을 줄인다. lite_assets.py 를 먼저 돌린 뒤 한 번만 실행. 사용: sh tools/lite-geometry.sh <gltf-transform cli.js>
T=${TMPDIR:-/tmp}/nb-lite; mkdir -p "$T"
for f in assets/props-m/*.glb; do b=$(basename $f)
  node "$1" simplify "$f" "$T/s_$b" --ratio 0.16 --error 0.004 >/dev/null && node "$1" meshopt "$T/s_$b" "$T/m_$b" >/dev/null && cp "$T/m_$b" "$f" || echo "실패 $b"
done
