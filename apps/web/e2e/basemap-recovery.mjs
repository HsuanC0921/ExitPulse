// 驗收情境「底圖自動恢復」：底圖來源中斷（開頁就失敗、使用中斷線、切換底圖時失敗）後恢復連線，
// 不按「重試底圖」也要自己回到 ready。底圖來源：tiles.openfreemap.org（向量）、wmts.nlsc.gov.tw（臺灣地圖）。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT ?? 'playwright');
const baseUrl = process.env.EXITPULSE_BASE_URL ?? 'http://127.0.0.1:4200';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });
const BASEMAP = /tiles\.openfreemap\.org|wmts\.nlsc\.gov\.tw/;
const state = page => page.locator('main.workspace').getAttribute('data-basemap');
const waitReady = page => page.locator('main[data-basemap="ready"]').waitFor({ timeout: 60000 });

async function withBlock(fn) {
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true });
  let blocked = true;
  await ctx.route(BASEMAP, route => blocked ? route.abort('internetdisconnected') : route.continue());
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  try { await fn(page, ctx, v => { blocked = v; }); assert.deepEqual(errors, []); }
  finally { await ctx.close(); }
}

// 1. 開頁時底圖來源就連不上，之後恢復
await withBlock(async (page, ctx, setBlocked) => {
  await page.goto(baseUrl);
  await page.locator('main[data-basemap="failed"]').waitFor({ timeout: 30000 });
  setBlocked(false);
  await waitReady(page);
  console.log('PASS 1: basemap recovers by itself after failing on first load');
});

// 2. 使用中斷線：離線、移動地圖要新圖磚，再上線
await withBlock(async (page, ctx, setBlocked) => {
  setBlocked(false);
  await page.goto(baseUrl + '?v=station&st=' + encodeURIComponent('台北車站')); await waitReady(page);
  const query = new URL(page.url()).search;
  const canvas = page.locator('.maplibregl-canvas');
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  setBlocked(true); await ctx.setOffline(true);
  // 已載入的底圖可維持 ready，必須看到新圖磚失敗並在連線恢復後成功重抓。
  const failed = new Set();
  page.on('requestfailed', req => {
    if (BASEMAP.test(req.url()) && req.failure()?.errorText.includes('INTERNET_DISCONNECTED')) failed.add(req.url());
  });
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(300);
  }
  if (!failed.size) await page.waitForEvent('requestfailed', { predicate: req => failed.has(req.url()), timeout: 15000 });
  const recovered = page.waitForResponse(res => res.ok() && failed.has(res.url()));
  setBlocked(false); await ctx.setOffline(false);
  await recovered;
  await waitReady(page);
  assert.equal(new URL(page.url()).search, query, 'recovery keeps the query');
  const after = await state(page);
  assert.equal(after, 'ready');
  console.log('PASS 2: basemap recovers by itself after going offline mid-session');
});

// 3. 切換底圖風格時來源失敗，之後恢復
await withBlock(async (page, ctx, setBlocked) => {
  setBlocked(false);
  await page.goto(baseUrl); await waitReady(page);
  setBlocked(true);
  await page.locator('.layer-menu > summary').tap();
  await page.getByRole('button', { name: '詳圖', exact: true }).tap();
  await page.locator('main:not([data-basemap="ready"])').waitFor({ timeout: 30000 });
  setBlocked(false);
  await waitReady(page);
  console.log('PASS 3: basemap recovers by itself after a style switch fails');
});

await browser.close();
