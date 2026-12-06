#!/bin/sh
# 테스트용 사본 tools/test.html: 내부 상태를 들여다볼 수 있는 디버그 훅(window.__dbg)을 넣는다 (배포본에는 들어가지 않음)
# 훅은 src/*.js에서 맨 앞에 'const 대문자이름 ='으로 선언된 네임스페이스를 전부 자동으로 연결한다
set -e
cd "$(dirname "$0")/.."
./build.sh >/dev/null
python3 - <<'PY'
import re, glob
s = open('index.html', encoding='utf-8').read()
names = []
for f in sorted(glob.glob('src/*.js')):
    for m in re.finditer(r'^const ([A-Z][A-Za-z0-9_]*) =', open(f, encoding='utf-8').read(), re.M):
        if m.group(1) not in names: names.append(m.group(1))
hook = 'window.__dbg = { ' + ', '.join('%s: %s' % (n, n) for n in names) + ' };\n'
assert s.count('Main.boot();\n})();') == 1
s = s.replace('Main.boot();\n})();', hook + 'Main.boot();\n})();')
open('tools/test.html', 'w', encoding='utf-8').write(s)
print('test.html hook:', ', '.join(names))
PY
