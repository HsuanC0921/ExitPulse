// 手機實機與螢幕閱讀器的自動模擬（不能取代實機）：402px 觸控下走三種查詢、分析頁、地圖工具與返回地圖，
// 每個畫面讀 Chrome 的無障礙樹，檢查可操作元件都有名稱、頁面有主要區域與導覽、即時區域包含目前模式與頁面，且沒有頁面錯誤。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL ?? 'http://127.0.0.1:4200';
const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const interactive = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'radio', 'option', 'listbox']);
const fails = [];
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });

async function audit(cdp, label) {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const live = nodes.filter(n => !n.ignored);
  const unnamed = live.filter(n => interactive.has(n.role?.value) && !n.name?.value?.trim()
    && !n.properties?.some(p => p.name === 'hidden' && p.value.value));
  for (const n of unnamed.slice(0, 5)) {
    const desc = n.backendDOMNodeId && await cdp.send('DOM.describeNode', { backendNodeId: n.backendDOMNodeId }).catch(() => null);
    fails.push(`${label}｜${n.role.value} 沒有名稱（${desc?.node.localName ?? '?'}.${(desc?.node.attributes ?? []).join(' ').slice(0, 60)}）`);
  }
  const roles = new Set(live.map(n => n.role?.value));
  if (!roles.has('main')) fails.push(`${label}｜沒有主要區域`);
  if (!roles.has('navigation')) fails.push(`${label}｜沒有導覽區域`);
  const [view, section] = label.split(' ');
  const expected = view + (section.endsWith('-menu') ? '地圖' : section);
  const status = live.find(n => n.role?.value === 'status'
    && n.properties?.some(p => p.name === 'live' && p.value.value === 'polite')
    && n.childIds.some(id => live.some(child => child.nodeId === id && child.name?.value === expected)));
  if (!status) fails.push(`${label}｜無障礙樹缺少頁面狀態「${expected}」`);
}

for (const [view, query] of [['兩站', '?p=' + encodeURIComponent('台北車站>西門')], ['單站', '?v=station&st=' + encodeURIComponent('西門')], ['全線', '?v=network']]) {
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: ua, reducedMotion: 'reduce' });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  await page.goto(base + '/' + query);
  await page.locator('.maplibregl-canvas').waitFor({ state: 'attached' });
  if (view === '兩站') {
    await page.locator('.mobile-map-link').click();
    const fold = page.locator('.card-fold');
    for (const expanded of [true, false]) {
      await page.locator(`.card-fold[aria-expanded="${expanded}"]`).waitFor();
      const box = await fold.boundingBox();
      assert(box.width >= 48 && box.height >= 48, '摘要開關觸控範圍不足');
      await fold.tap();
    }
    await page.locator('.card-fold[aria-expanded="true"]').waitFor();
  }
  const nav = name => page.locator('.mobile-nav button').filter({ hasText: name }).first();
  if (await page.locator('main.workspace[data-mobile-page=map]').count() === 0) await nav(/地圖/).click();
  await page.locator('main.workspace[data-mobile-page=map]').waitFor();
  await audit(cdp, `${view} 地圖`);
  for (const menu of ['place-menu', 'collection-menu', 'layer-menu', 'more-menu']) {
    const summary = page.locator(`.map-tools > details.${menu} > summary`);
    await summary.click();
    await page.locator(`.${menu}[open] > .layer-options`).waitFor();
    await audit(cdp, `${view} ${menu}`);
    await page.keyboard.press('Escape');
    await page.locator(`.${menu}[open]`).waitFor({ state: 'detached' });
    assert(await summary.evaluate(el => document.activeElement === el), menu + ' 關閉後未還原焦點');
  }
  await nav('分析').click();
  await page.locator('main.workspace[data-mobile-page=list]').waitFor();
  await page.waitForFunction(() => !document.querySelector('[aria-busy=true]'), null, { timeout: 20000 });
  if (view !== '兩站') {
    await page.locator('.glance-title strong').filter({ hasText: view === '單站' ? '西門' : '全線' }).waitFor();
  }
  await audit(cdp, `${view} 分析`);
  await nav('條件').click();
  await page.locator('main.workspace[data-mobile-page=conditions]').waitFor();
  await audit(cdp, `${view} 條件`);
  await nav(/地圖/).click();
  await page.locator('main.workspace[data-mobile-page=map]').waitFor();
  if (errors.length) fails.push(`${view}｜頁面錯誤：${errors.join('｜')}`);
  await ctx.close();
}
await browser.close();
assert.deepEqual(fails, [], fails.join('\n'));
console.log('PASS mobile 402 flows and accessible names for three views');
