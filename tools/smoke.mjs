// 기본 점검: 배포본(index.html)과 테스트본(tools/test.html)이 오류 없이 켜지고 화면을 그리는지 본다
// 사용: sh tools/mktest.sh && node tools/smoke.mjs   (결과 스크린샷은 shots/)
import { open, shot, ROOT } from './lib.mjs';
let fail = 0;
{
  const { browser, page, logs } = await open({ file: ROOT + '/index.html' });
  await shot(page, 'smoke_dist.png');
  console.log('배포본:', logs.join('\n') || '오류 없음');
  if (logs.length) fail++;
  await browser.close();
}
{
  const { browser, page, logs } = await open();
  const r = await page.evaluate(() => { const d = window.__dbg; return { frames: d.Main.frames, simTime: +d.Main.simTime.toFixed(2), ns: Object.keys(d).join(',') }; });
  console.log('테스트본: 그린 프레임', r.frames, '/ 게임 시간', r.simTime, '초 / 네임스페이스', r.ns);
  if (!(r.frames > 10 && r.simTime > 0.5)) { console.log('메인 루프가 돌지 않습니다'); fail++; }
  console.log('테스트본:', logs.join('\n') || '오류 없음');
  if (logs.length) fail++;
  await browser.close();
}
process.exit(fail ? 1 : 0);
