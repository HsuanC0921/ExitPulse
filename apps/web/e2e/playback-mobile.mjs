// 逐時播放在手機的可用性：選站後開始逐時、播放與暫停、前後一小時、快速時段、後一天、收合，
// 每步檢查時間軸不壓到底部導覽、工具列與地圖控制，也沒有頁面錯誤。尺寸含 iPhone 17／18 Pro 全螢幕與 Safari 可視區。
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const fails = [];
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });
const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
for (const [w, h] of [[402, 874], [402, 714], [375, 667], [320, 568]]) {
  const mobile = w < 600;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, ...(mobile ? { userAgent: ua } : {}) });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto((process.env.EXITPULSE_BASE_URL ?? 'http://127.0.0.1:4200') + '/?v=station&st=' + encodeURIComponent('台北車站')); await page.locator('.maplibregl-canvas').waitFor({ state: 'attached' }); await page.waitForTimeout(3000);
  if (mobile && await page.locator('.mobile-nav button:has-text("地圖")').count()) { await page.locator('.mobile-nav button').filter({ hasText: /地圖/ }).first().click(); await page.waitForTimeout(800); }
  const tag = `${w}x${h}`;
  const geo = async step => {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const g = await page.evaluate(() => {
      const r = s => { const e = document.querySelector(s); if (!e || getComputedStyle(e).visibility === "hidden") return null; const b = e.getBoundingClientRect(); return b.width ? [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] : null; };
      return { player: r('app-time-player .time-player'), nav: r('.mobile-nav'), tools: r('.map-tools'), view: r('.map-view-controls'), zoom: r('.maplibregl-ctrl-group:has(.maplibregl-ctrl-zoom-in)') };
    });
    const ov = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const issues = [ov(g.tools, g.view) && 'tools×viewctl', ov(g.tools, g.zoom) && 'tools×zoom', !g.player && 'missing player', ov(g.player, g.zoom) && 'player×zoom', ov(g.player, g.nav) && 'player×nav', ov(g.player, g.tools) && 'player×tools', ov(g.player, g.view) && 'player×viewctl'].filter(Boolean);
    const e = errs.splice(0);
    if (issues.length || e.length) fails.push(`${tag} ${step}: ${issues.join(',')} ${e.join('|')}`);
  };
  await geo('初始');
  await page.locator('.time-player .start').click();
  const play = page.locator('.time-player .play');
  const scrubber = page.locator('.time-player .scrubber');
  const initial = await scrubber.inputValue();
  await geo('開始逐時');
  await play.click();
  await page.locator('.play[aria-label="暫停逐時播放"]').waitFor();
  await page.waitForFunction(hour => document.querySelector('.time-player .scrubber')?.value !== hour, initial);
  await geo('播放');
  await play.click();
  await page.locator('.play[aria-label="播放單日人流"]').waitFor();
  const paused = Number(await scrubber.inputValue());
  await geo('暫停');
  await page.locator('.time-player .hour-step[aria-label="後一小時"]').click();
  await page.waitForFunction(hour => document.querySelector('.time-player .scrubber')?.value === String(hour), paused + 1);
  await geo('後一小時');
  const quick = page.locator('.quick-hours button').first();
  await quick.click();
  await page.locator('.quick-hours button:first-child[aria-pressed=true]').waitFor();
  await geo('快速時段');
  const date = page.locator('.time-player .date-link time');
  const next = new Date(await date.getAttribute('datetime'));
  next.setUTCDate(next.getUTCDate() + 1);
  await page.locator('.time-player button[aria-label="後一天"]').click();
  await page.waitForFunction(day => document.querySelector('.time-player .date-link time')?.dateTime === day, next.toISOString().slice(0, 10));
  await geo('後一天');
  await page.locator('.time-player .fold').click();
  await page.locator('.compact-time').waitFor();
  await page.locator('.maplibregl-ctrl-zoom-in').waitFor();
  await geo('收合');
  await ctx.close();
}
await browser.close();
if (fails.length) { console.error('FAILS: ' + fails.join(' ; ')); process.exit(1); }
console.log('PASS playback controls at 402×874, 402×714, 375×667 and 320×568');
