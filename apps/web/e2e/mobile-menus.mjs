import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, webkit, devices } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const origin = process.env.EXITPULSE_BASE_URL || 'http://127.0.0.1:4200';
const profiles = [
  ['iPhone 17 Pro Safari viewport', webkit, { ...devices['iPhone 15'], viewport: { width: 402, height: 714 }, deviceScaleFactor: 3 }],
  ['iPhone 17 Pro full screen', webkit, { ...devices['iPhone 15'], viewport: { width: 402, height: 874 }, deviceScaleFactor: 3 }],
  ['iPhone 17 Pro keyboard', webkit, { ...devices['iPhone 15'], viewport: { width: 402, height: 377 }, deviceScaleFactor: 3 }],
  ['iPhone SE', webkit, devices['iPhone SE']],
  ['iPhone 13', webkit, devices['iPhone 13']],
  ['iPhone 15', webkit, devices['iPhone 15']],
  ['Pixel 7', chromium, devices['Pixel 7']],
  ['Galaxy S9+', chromium, devices['Galaxy S9+']],
];
for (const [name, engine, device] of profiles) {
  const browser = await engine.launch(engine === chromium && process.env.PLAYWRIGHT_CHROME_EXE
    ? { executablePath: process.env.PLAYWRIGHT_CHROME_EXE, args: ['--use-gl=angle', '--use-angle=swiftshader'] }
    : {});
  const context = await browser.newContext({ ...device, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.goto(origin);
    for (const [menu, input] of [
      ['.place-menu', 'input[type=search]'],
      ['.collection-menu', '.collection-add input'],
      ['.layer-menu', null],
    ]) {
      await page.locator(menu + '>summary').click();
      const pane = page.locator(menu + ' > .layer-options');
      await pane.waitFor();
      const rect = await pane.boundingBox();
      const { width, height } = page.viewportSize();
      assert(rect.x >= -1 && rect.x + rect.width <= width + 1 && rect.y >= 0 && rect.y + rect.height <= height + 1, name + ' ' + menu + ' fits');
      assert(rect.width >= width - 32, name + ' ' + menu + ' has usable width');
      assert.equal(await pane.evaluate(el => getComputedStyle(el).backdropFilter), 'none');
      if (input) {
        const field = pane.locator(input);
        const bounds = await field.boundingBox();
        assert(bounds.width >= 100 && bounds.height >= 40, name + ' input fits');
        await field.fill('南港');
        assert.equal(await field.inputValue(), '南港');
      }
      await pane.locator('.sheet-close').click();
    }
    await page.locator('#first-query-station').fill('南港');
    await page.locator('#first-query-matches button').first().click();
    await page.locator('.mobile-nav button').filter({ hasText: '分析' }).click();
    await page.locator('app-explore .explore-result').waitFor();
    assert.match(await page.locator('app-explore .explore-result').innerText(), /南港/);
    await page.getByRole('button', { name: '回地圖', exact: true }).click();
    await page.locator('main.workspace[data-mobile-page=map]').waitFor();
    const mode = page.locator('.mobile-view-btn');
    for (const name of ['全線', '兩站', '單站']) {
      await mode.click();
      const option = page.locator('.mobile-view-menu button').filter({ hasText: name });
      await option.click();
      await page.waitForFunction(expected => document.querySelector('.mobile-view-btn')?.textContent.trim() === expected, name);
      await mode.click();
      assert.equal(await option.getAttribute('aria-pressed'), 'true', name + ' selected');
      await option.click();
      await page.getByRole('button', { name: '回地圖', exact: true }).click();
      await page.locator('main.workspace[data-mobile-page=map]').waitFor();
    }
    await page.locator('.layer-menu > summary').click();
    const dark = page.getByRole('switch', { name: '深色模式' });
    await dark.check();
    assert(await dark.isChecked(), 'dark mode enabled');
    await dark.uncheck();
    assert(!(await dark.isChecked()), 'dark mode disabled');
    await page.locator('.layer-menu .sheet-close').click();
    console.log('PASS', name, JSON.stringify(page.viewportSize()), 'menus, station query and return');
  } finally {
    await context.close();
    await browser.close();
  }
}
