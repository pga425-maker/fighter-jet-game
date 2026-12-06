// 테스트 도구 공통 경로: 저장소 위치, Playwright, 크롬 실행 파일
// 다른 환경에서는 환경 변수로 바꾼다: PW_MODULES(playwright가 깔린 node_modules), CHROME_PATH(크롬 실행 파일)
import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(process.env.PW_MODULES ? path.join(process.env.PW_MODULES, '/') : path.join(ROOT, 'node_modules/'));
function loadPlaywright() {
  try { return req('playwright'); } catch (e) { /* 저장소에 없으면 시스템에 깔린 것을 찾는다 */ }
  for (const p of ['/opt/node-tools/node_modules/', '/usr/lib/node_modules/', '/usr/local/lib/node_modules/']) {
    try { return createRequire(p)('playwright'); } catch (e) { /* 다음 경로 */ }
  }
  throw new Error('playwright를 찾을 수 없습니다. PW_MODULES 환경 변수로 위치를 알려 주세요.');
}
export const playwright = loadPlaywright();
export const CHROME = process.env.CHROME_PATH || undefined;
fs.mkdirSync(path.join(ROOT, 'shots'), { recursive: true });
