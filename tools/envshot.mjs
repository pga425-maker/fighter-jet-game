// 하늘·바다 점검: 시간대 3종 × 높이(낮게·높게)로 스크린샷을 찍는다 → shots/env_<시간대>_<높이>.png
import { open, shot } from './lib.mjs';
const { browser, page, logs } = await open();
await page.evaluate(() => { const d = window.__dbg; d.Main.hold = true; d.Cam.update = () => {}; d.Input.showMenu(false); document.getElementById('hud').style.display = 'none'; d.Main.player.jet.root.visible = false; });
for (const env of ['day', 'sunset', 'night']) {
  for (const [name, y, dAz, pitch] of [['low', 60, 25, -3], ['high', 6000, 40, -14]]) {
    await page.evaluate(([env, y, dAz, pitch]) => {
      const W = window.__dbg.World;
      W.setEnv(env); W.camera.position.set(0, y, 0); W.lookAtSun(dAz, pitch);
    }, [env, y, dAz, pitch]);
    await shot(page, `env_${env}_${name}.png`, 400);
  }
}
console.log(logs.join('\n') || '오류 없음');
await browser.close();
