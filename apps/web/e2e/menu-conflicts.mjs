// 驗收情境「開關地圖次級選單」：在 iPhone 17／18 Pro 的邏輯解析度（全螢幕 402×874、Safari 可視區 402×714）
// 交錯操作工具列選單、底部導覽、查詢選單、只看地圖與「關於」，每步檢查：同時最多一個選單、遮罩與選單同步、
// 面板不超出視窗也不壓到底部導覽、沒有頁面錯誤。
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });
const fails = [];
for (const [w, h, label] of [[402, 874, '17/18 Pro 全螢幕'], [402, 714, '17/18 Pro Safari']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage(); page.setDefaultTimeout(6000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(process.env.EXITPULSE_BASE_URL ?? 'http://127.0.0.1:4200'); await page.locator('.maplibregl-canvas').waitFor({ state: 'attached' }); await page.waitForTimeout(1500);
  const check = async step => {
    await page.waitForTimeout(450);
    const s = await page.evaluate(() => {
      const open = [...document.querySelectorAll('.map-tools > details[open]')];
      const nav = document.querySelector('.mobile-nav')?.getBoundingClientRect();
      const boxes = open.map(d => d.querySelector('.layer-options')?.getBoundingClientRect()).filter(Boolean);
      const vw = innerWidth, vh = innerHeight;
      return { open: open.map(d => d.className), scrim: !!document.querySelector('.sheet-scrim'),
        out: boxes.some(b => b.left < 0 || b.right > vw + .5 || b.top < 0 || (nav && b.bottom > nav.top + .5)),
        dialogs: document.querySelectorAll('dialog[open]').length };
    });
    const bad = s.open.length > 1 || s.scrim !== (s.open.length > 0) || s.out || errors.length;
    console.log(bad ? 'FAIL' : 'ok  ', label, step, JSON.stringify(s), errors.join('|'));
    if (bad) fails.push(label + ' ' + step);
    errors.length = 0;
    return s;
  };
  const tap = sel => page.locator(sel).first().tap();
  await tap('.layer-menu > summary'); await check('開圖層');
  await tap('.more-menu > summary'); await check('圖層開著再點更多');
  await page.touchscreen.tap(200, 300); const a = await check('點選單外');
  if (a.open.length) fails.push(label + ' 點外未關');
  await tap('.place-menu > summary'); await page.locator('.place-menu input').first().fill('101'); await tap('.collection-menu > summary'); await check('找地點打字中切收藏');
  await page.keyboard.press('Escape'); const e = await check('Esc');
  if (e.open.length) fails.push(label + ' Esc 未關');
  for (let i = 0; i < 9; i++) await tap('.layer-menu > summary');
  await check('連點圖層 9 次（應為開）');
  await tap('.mobile-nav button:has-text("分析")'); await check('選單開著切到分析');
  await tap('.mobile-nav button:has-text("地圖")'); const back = await check('回地圖');
  if (back.open.length) fails.push(label + ' 回地圖後選單殘留');
  await tap('.layer-menu > summary'); await tap('.mobile-view-btn'); const vm = await check('圖層開著開查詢模式選單');
  if (vm.open.length) fails.push(label + ' 查詢選單與圖層同時開');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  if (await page.locator('.mobile-view-menu').count()) await tap('.mobile-view-btn');
  await tap('.more-menu > summary'); await page.getByRole('switch', { name: '深色模式' }).tap(); await check('更多開著切深色');
  await page.getByRole('switch', { name: '深色模式' }).tap();
  await page.getByRole('button', { name: '關於與授權' }).tap(); const d = await check('從更多開關於');
  if (d.dialogs !== 1 || d.open.length) fails.push(label + ' 關於開啟時選單未收');
  const dlg = await page.locator('dialog[open]').boundingBox();
  if (dlg.y < 0 || dlg.y + dlg.height > h) fails.push(label + ' 關於超出視窗');
  await page.getByRole('dialog').getByRole('button', { name: '關閉' }).tap(); await page.waitForTimeout(400);
  const focus = await page.evaluate(() => document.activeElement?.closest('.more-menu') ? 'more' : document.activeElement?.tagName);
  console.log('     focus after about close:', focus); if (focus !== 'more') fails.push(label + ' 焦點未回更多');
  await tap('.layer-menu > summary'); await tap('.map-only-toggle'); const mo = await check('圖層開著按只看地圖');
  await tap('.map-only-toggle'); await check('離開只看地圖');
  await tap('.layer-menu > summary');
  const sheet = page.locator('.layer-menu .layer-options');
  const sc = await sheet.evaluate(el => { el.scrollTop = 9999; return [el.scrollHeight > el.clientHeight, el.scrollTop > 0]; });
  console.log('     圖層面板可捲動', JSON.stringify(sc));
  await tap('.layer-menu .sheet-close'); await check('關閉鈕');
  await ctx.close();
}
await browser.close();
if (fails.length) { console.error('FAILS: ' + fails.join('; ')); process.exit(1); }
console.log('PASS menu conflicts at iPhone 17/18 Pro sizes');
