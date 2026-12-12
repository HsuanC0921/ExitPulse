import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL || 'http://127.0.0.1:4200';
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROME_EXE
  ? { executablePath: process.env.PLAYWRIGHT_CHROME_EXE, args: ['--use-gl=angle', '--use-angle=swiftshader'] } : {});
for (const [width, height] of [[600, 800], [768, 1024], [840, 900], [1024, 768], [1200, 800], [1280, 800], [1440, 900], [1600, 900]]) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.goto(base);
    const compact = await page.locator('app-root').getAttribute('data-layout') === 'compact';
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (compact) {
      const mode = page.locator('.mobile-view-btn');
      for (const name of ['單站', '全線', '兩站']) {
        await mode.click();
        await page.locator('.mobile-view-menu button').filter({ hasText: name }).click();
        await page.waitForFunction(expected => document.querySelector('.mobile-view-btn')?.textContent.trim() === expected, name);
        const back = page.getByRole('button', { name: '回地圖', exact: true });
        await back.click();
        await page.locator('main.workspace[data-mobile-page=map]').waitFor();
      }
      await page.locator('.more-menu > summary').click();
      await page.getByRole('button', { name: '關於與授權' }).click();
    } else {
      for (const name of ['單站往來', '全線人次', '兩站比較']) {
        const tab = page.locator('.view-tabs button').filter({ hasText: name });
        await tab.click();
        await page.waitForFunction(label => [...document.querySelectorAll('.view-tabs button')].some(el => el.textContent.includes(label) && el.getAttribute('aria-pressed') === 'true'), name);
      }
      for (const menu of ['.layer-menu', '.legend-menu', '.more-menu']) {
        if (!(await page.locator(menu).count())) continue;
        await page.locator(menu + ' > summary').click();
        await page.locator(menu + ' .layer-options').waitFor();
        const box = await page.locator(menu + ' .layer-options').boundingBox();
        assert(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height, menu + ' fits ' + width);
        if (menu !== '.more-menu') {
          await page.keyboard.press('Escape');
          await page.locator(menu + '[open]').waitFor({ state: 'detached' });
        }
      }
      await page.getByRole('button', { name: '關於與授權' }).click();
    }
    const dialog = page.getByRole('dialog', { name: '關於 ExitPulse' });
    await dialog.getByText(/版本/).waitFor();
    const dialogBox = await dialog.boundingBox();
    assert(dialogBox.x >= 0 && dialogBox.y >= 0 && dialogBox.x + dialogBox.width <= width
      && dialogBox.y + dialogBox.height <= height, 'About fits ' + width);
    await dialog.getByRole('button', { name: '關閉' }).click();
    if (process.env.EXITPULSE_SCREENSHOTS_DIR && (width === 768 || width === 1440)) {
      await mkdir(process.env.EXITPULSE_SCREENSHOTS_DIR, { recursive: true });
      await page.screenshot({ path: join(process.env.EXITPULSE_SCREENSHOTS_DIR, `workspace-${width}-ready.png`) });
    }
    const report = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      invisible: [...document.querySelectorAll('button, input, select')].filter(el => {
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return r.width && r.height && s.visibility === 'visible' && r.top >= 0 && r.top < innerHeight
          && (r.right < 0 || r.left > innerWidth)
          && !el.closest('.first-query-preset-list');
      }).map(el => (el.innerText || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40)).slice(0, 10),
    }));
    assert(report.documentWidth <= report.viewportWidth, 'no document overflow ' + width);
    assert.deepEqual(report.invisible, [], 'no offscreen controls ' + width);
    assert.deepEqual(errors, [], 'no page errors ' + width);
    console.log('PASS layout and navigation', width, height);
  } finally { await context.close(); }
}
await browser.close();
