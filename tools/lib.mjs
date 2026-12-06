// 테스트 공통: 크롬을 띄워 게임을 열고, 오류 로그를 모으고, 스크린샷을 찍는다
// CDN의 three.min.js 요청은 vendor/three.min.js(r128)로 바꿔 끼워 인터넷 없이 돈다
import fs from 'fs';
import { ROOT, playwright, CHROME } from './env.mjs';
const three = fs.readFileSync(ROOT + '/vendor/three.min.js');
export { ROOT };
export async function open(opts = {}) {
  const W = opts.W || 1280, H = opts.H || 720;
  const browser = await playwright.chromium.launch({ executablePath: CHROME, headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'].concat(opts.args || []) });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: opts.dpr || 1 });
  const logs = [];
  page.on('console', m => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') { if (!/GPU stall due to ReadPixels/.test(t)) logs.push('[' + m.type() + '] ' + t); } });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + '\n' + (e.stack || '')));
  await page.route('**/three.min.js', r => r.fulfill({ body: three, contentType: 'application/javascript' }));
  await page.goto('file://' + (opts.file || ROOT + '/tools/test.html'));
  // 테스트용 소프트웨어 그래픽(swiftshader)은 원래 느려서 '자동' 그래픽이 저사양으로 바꿔 버린다. 테스트본은 따로 정하지 않으면 '높음'에 고정한다
  if (!opts.file) await page.evaluate(q => window.__dbg.Main.setQuality(q), opts.quality || 'high');
  await page.waitForTimeout(opts.wait || 1500);
  return { browser, page, logs };
}
export async function shot(page, name, wait = 500) { await page.waitForTimeout(wait); await page.screenshot({ path: ROOT + '/shots/' + name }); }
export const adv = (page, n, dt) => page.evaluate(([n, dt]) => window.__dbg.Main.advance(n, dt), [n, dt]);
