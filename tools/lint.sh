#!/bin/sh
# 린트: 빌드한 index.html의 게임 스크립트 본문을 tools/_g.js로 뽑아 eslint로 검사한다 (오류 0개 유지)
set -e
cd "$(dirname "$0")/.."
./build.sh >/dev/null
python3 - <<'PY'
s = open('index.html', encoding='utf-8').read()
start = s.rindex('<script>\n') + len('<script>\n')
end = s.rindex('</script>')
open('tools/_g.js', 'w', encoding='utf-8').write(s[start:end])
PY
npx eslint -c tools/eslint.config.mjs tools/_g.js
echo "lint: OK"
