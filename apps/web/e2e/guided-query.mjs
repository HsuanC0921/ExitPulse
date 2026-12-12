import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL ?? 'http://127.0.0.1:4200';
const shots = process.env.EXITPULSE_SCREENSHOTS_DIR;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const el = selector => page.locator(selector);
  const nav = index => el('.mobile-nav button').nth(index).click();
  const search = el('#first-query-station');
  const home = async () => { await page.goto(base); await search.waitFor(); };
  await home();
  const codes = new Set();
  for (const name of ['東門', '西門', '景安', '南港']) {
    await search.fill(name);
    await el('.first-query-station-name').filter({ hasText: name }).first().waitFor();
    const badges = await el('.first-query-line').evaluateAll(nodes => {
      const luminance = rgb => rgb.match(/\d+/g).slice(0, 3).reduce((sum, value, i) => {
        const channel = Number(value) / 255;
        const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        return sum + linear * [0.2126, 0.7152, 0.0722][i];
      }, 0);
      return nodes.map(node => {
        const style = getComputedStyle(node);
        const fg = luminance(style.color), bg = luminance(style.backgroundColor);
        return [node.dataset.line, (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)];
      });
    });
    for (const [code, contrast] of badges) {
      codes.add(code);
      assert(contrast >= 4.5, `${code} 站碼對比 ${contrast}`);
    }
  }
  for (const code of ['BR', 'BL', 'R', 'G', 'O', 'Y']) assert(codes.has(code), code);
  await search.press('ArrowDown');
  await el('#first-query-station[aria-activedescendant="fq-opt-1"]').waitFor();
  assert.equal(await el('#fq-opt-1').getAttribute('aria-selected'), 'true');
  await nav(1);
  await el('#panel-body .primary:visible').first().waitFor();
  await nav(2);
  await el('#conditions-body').waitFor();
  await page.keyboard.press('/');
  await el('#first-query-station:focus').waitFor();
  assert.equal(await search.inputValue(), '南港');
  await el('[aria-label="清除搜尋"]').click();
  await el('.first-query-compare').waitFor();
  assert.equal(await search.inputValue(), '');
  assert(await search.evaluate(node => node === document.activeElement));
  await search.fill('測試景點');
  await el('.first-query-empty').waitFor();
  await el('.first-query-place').click();
  await el('.place-menu[open] input:focus').waitFor();
  assert.equal(await el('.place-menu[open] input:focus').inputValue(), '測試景點');

  await home();
  await el('.first-query-presets summary').click();
  await el('.first-query-preset-list button').first().waitFor();
  const gate = Promise.withResolvers();
  await page.route('**/api/v1/od/radar?*', async route => {
    await gate.promise;
    await route.fulfill({ status: 422, json: { error: '測試期間沒有資料' } });
  }, { times: 1 });
  const compare = el('.first-query-compare');
  await compare.click();
  try {
    await el('.first-query-compare:disabled').waitFor();
    assert.match(await compare.innerText(), /正在比較/);
  } finally {
    gate.resolve();
  }
  await el('.first-query [role="alert"]').filter({ hasText: '測試期間沒有資料' }).waitFor();
  assert.match(await compare.innerText(), /重新比較/);
  await compare.click();
  await el('.ranking ol li button').first().waitFor();
  const panel = el('#panel-body');
  const top = await panel.evaluate(node => { node.scrollTop = 420; return node.scrollTop; });
  assert(top > 100);
  await nav(0);
  const camera = () => page.evaluate(async () => {
    const map = window.ng.getComponent(document.querySelector('app-root')).map;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (map.isMoving()) await new Promise(resolve => map.once('moveend', resolve));
    return [...map.getCenter().toArray(), map.getZoom()];
  });
  const before = await camera();
  await el('.maplibregl-ctrl-zoom-in').click();
  const adjusted = await camera();
  assert(adjusted[2] > before[2]);
  const toggle = el('.camera-toggle');
  await toggle.click();
  assert.deepEqual(await el('.map-view-controls button:not(.camera-toggle) span').allTextContents(),
    ['定位', '全圖', '立體', '全螢幕']);
  await page.keyboard.press('Escape');
  assert(await toggle.evaluate(node => document.activeElement === node));
  await toggle.click();
  await el('.place-menu summary').first().click();
  await el('.camera-toggle[aria-expanded="false"]').waitFor({ state: 'attached' });
  await page.keyboard.press('Escape');
  await toggle.click();
  await nav(1);
  await page.waitForFunction(y => Math.abs(document.querySelector('#panel-body').scrollTop - y) < 2, top);
  await nav(0);
  await el('.camera-toggle[aria-expanded="false"]').waitFor();

  const returned = await camera();
  assert(returned.every((value, i) => Math.abs(value - adjusted[i]) < 1e-6), '返回時保留調整後的視角');

  await home();
  await page.addStyleTag({ content: 'html{font-size:200%!important}' });
  await el('.first-query-network').click();
  await el('.section-guide').waitFor();
  await nav(0);
  await el('.time-player').waitFor();
  for (const [width, height, percent] of [[390, 844, 100], [402, 874, 100], [844, 390, 100], [390, 844, 200], [874, 402, 200], [320, 568, 200], [568, 320, 100], [402, 377, 100]]) {
    await page.setViewportSize({ width, height });
    await page.addStyleTag({ content: `html{font-size:${percent}%!important}` });
    await toggle.click();
    await el('.camera-open .map-fit-btn').waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const issues = await page.evaluate(() => {
      const player = document.querySelector('.time-player').getBoundingClientRect();
      const bar = document.querySelector('.map-tools').getBoundingClientRect();
      const camera = document.querySelector('.map-view-controls').getBoundingClientRect();
      if (innerWidth >= 760 && innerHeight <= 500) {
        if (Math.abs(camera.left - bar.left) > 1 || Math.abs(camera.right - bar.right) > 1) return ['兩排工具未對齊'];
        for (const action of document.querySelectorAll('.map-view-controls button')) {
          const icon = action.querySelector('svg').getBoundingClientRect();
          const label = action.querySelector('span').getBoundingClientRect();
          if (label.left - icon.right < 4) return ['視角圖文間距不足'];
        }
      }
      const buttons = document.querySelectorAll('.maplibregl-ctrl-bottom-right button');
      return [...buttons].filter(button => {
        const r = button.getBoundingClientRect();
        if (!r.width && !button.closest('.map-view-controls')) return false;
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !button.contains(hit) || r.width < 48 || r.height < 48 ||
          r.left < 0 || r.right > innerWidth || r.top < bar.bottom || r.bottom > player.top;
      }).map(button => button.className);
    });
    assert.deepEqual(issues, [], `${width}×${height} ${percent}% 視角與縮放`);
    if (shots) await page.screenshot({ path: join(shots, `camera-${width}-${percent}.png`) });
    await toggle.click();
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.keyboard.press('/');
  await el('.tools input[type="search"]:focus').waitFor();
  await page.waitForFunction(() => {
    const rect = document.activeElement.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= document.querySelector('.mobile-nav').getBoundingClientRect().top &&
      document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === document.activeElement;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await home();
  await search.fill('南');
  await el('#fq-opt-0').waitFor();
  await search.press('Escape');
  await el('.first-query-compare').waitFor();
  assert.equal(await search.inputValue(), '');
  await search.fill('BL12');
  await search.press('Enter');
  await el('.section-guide').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS 首頁選站、地點、失敗重試、返回排行、視角工具和放大文字');
} finally {
  await browser.close();
}
