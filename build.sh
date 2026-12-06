#!/bin/sh
# src/ 조각 파일들을 순서대로 이어 붙여 배포용 index.html 하나를 만든다 (GitHub Pages가 이 파일을 그대로 보여 준다)
# 새 파일을 만들면 아래 FILES 순서에 넣는다 (tools/mktest.sh도 이 파일을 거쳐 만들어지므로 여기만 고치면 된다)
set -e
cd "$(dirname "$0")"
FILES="src/00_head.html src/10_core.js src/20_world.js src/22_clouds.js src/30_particles.js src/40_jet.js src/42_bomber.js src/45_flight.js src/50_weapons.js src/52_targets.js src/68_radar.js src/70_hud.js src/87_input.js src/88_camera.js src/90_main.js src/99_tail.html"
cat $FILES > index.html
wc -c index.html | awk '{print "index.html bytes:", $1}'
