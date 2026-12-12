import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium, webkit, devices } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const origin = process.env.EXITPULSE_BASE_URL || 'http://127.0.0.1:4200';
const profiles = [
  ['iPhone 17 Pro Safari viewport', webkit, { ...devices['iPhone 15'], viewport: { width: 402, height: 714 }, deviceScaleFactor: 3 }],
  ['iPhone 17 Pro full screen', webkit, { ...devices['iPhone 15'], viewport: { width: 402, height: 874 }, deviceScaleFactor: 3 }],
  ['iPhone 17 Pro keyboard', webkit, { ...devices['iPhone 15'], viewport: { width: 402, height: 377 }, deviceScaleFactor: 3 }],
  ['375 width', webkit, { ...devices['iPhone 15'], viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 }],
  ['Narrow 320', webkit, { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ['430 width', webkit, { ...devices['iPhone 15'], viewport: { width: 430, height: 932 }, deviceScaleFactor: 3 }],
  ['iPhone SE', webkit, devices['iPhone SE']],
  ['iPhone 13', webkit, devices['iPhone 13']],
  ['iPhone 15', webkit, devices['iPhone 15']],
  ['Pixel 7', chromium, devices['Pixel 7']],
  ['Galaxy S9+', chromium, devices['Galaxy S9+']],
];
for (const [name, engine, device] of profiles) {
  if (process.env.EXITPULSE_PROFILE && name !== process.env.EXITPULSE_PROFILE) continue;
  const browser = await engine.launch(engine === chromium && process.env.PLAYWRIGHT_CHROME_EXE
    ? { executablePath: process.env.PLAYWRIGHT_CHROME_EXE, args: ['--use-gl=angle', '--use-angle=swiftshader'] }
    : {});
  const context = await browser.newContext({ ...device, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.goto(origin);
    const topBar = await page.locator('.mobile-bar').boundingBox();
    const modeButton = await page.locator('.mobile-view-btn').boundingBox();
    const logo = page.locator('.mobile-brand .mark');
    assert(await logo.isVisible() && await logo.evaluate(el => el.complete && el.naturalWidth > 0), name + ' logo is visible and loaded');
    assert(modeButton.height >= 48, name + ' mode button has a 48px touch target');
    assert(topBar.y + topBar.height - modeButton.y - modeButton.height >= 8, name + ' mode button clears the bottom edge of the top bar');
    assert.equal(await page.locator('.install-banner').count(), 0, name + ' first-query card has no install banner on top');
    const handle = page.locator('.bar-handle');
    for (const expanded of [true, false]) {
      await page.locator(`.bar-handle[aria-expanded="${expanded}"]`).waitFor();
      const bar = await handle.boundingBox();
      const tools = await page.locator('.map-tools').boundingBox();
      const only = await page.locator('.map-only-toggle').boundingBox();
      assert(bar.x + bar.width < tools.x && tools.x + tools.width < only.x,
        name + ' top bar, map tools and map-only targets are separate');
      assert(bar.width >= 48 && bar.height >= 48 && only.width >= 48 && only.height >= 48);
      await handle.tap();
    }
    await page.locator('.bar-handle[aria-expanded="true"]').waitFor();
    await page.locator('.mobile-view-btn').click();
    const firstMenu = page.locator('.mobile-view-menu');
    await firstMenu.waitFor();
    const firstMenuBox = await firstMenu.boundingBox();
    const mapOnlyBox = await page.locator('.map-only-toggle').boundingBox();
    const firstQueryBox = await page.locator('app-first-query').boundingBox();
    assert(mapOnlyBox.y >= firstMenuBox.y + firstMenuBox.height, name + ' map-only button sits below the mode menu');
    assert(firstQueryBox.y >= mapOnlyBox.y + mapOnlyBox.height, name + ' mode menu and map-only button clear the first-query card');
    if (name === 'Narrow 320' || name === 'iPhone 17 Pro full screen') {
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      const enlargedMenu = await firstMenu.boundingBox();
      const enlargedMapOnly = await page.locator('.map-only-toggle').boundingBox();
      assert(enlargedMapOnly.y >= enlargedMenu.y + enlargedMenu.height, name + ' enlarged text clears map-only');
      const lastOption = firstMenu.getByRole('button', { name: /全線/ });
      await lastOption.scrollIntoViewIfNeeded();
      assert(await lastOption.isVisible(), name + ' enlarged menu remains scrollable');
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    }
    await page.getByRole('button', { name: '只看地圖' }).click();
    await page.locator('.workspace.map-only').waitFor();
    await page.getByRole('button', { name: '顯示面板' }).click();
    await page.locator('.mobile-view-btn').waitFor();
    assert.equal(await page.locator('.mobile-view-menu').count(), 0, name + ' restores the map with the mode menu closed');
    for (const [menu, input] of [
      ['.place-menu', 'input[type=search]'],
      ['.collection-menu', '.collection-add input'],
      ['.layer-menu', null],
      ['.more-menu', null],
    ]) {
      await page.locator(menu + '>summary').click();
      const pane = page.locator(menu + ' > .layer-options');
      await pane.waitFor();
      const rect = await pane.boundingBox();
      const nav = await page.locator('.mobile-nav').boundingBox();
      const { width, height } = page.viewportSize();
      assert(rect.x >= -1 && rect.x + rect.width <= width + 1 && rect.y >= 0 && rect.y + rect.height <= height + 1, name + ' ' + menu + ' fits');
      assert(rect.y + rect.height <= nav.y, name + ' ' + menu + ' clears the fixed navigation');
      assert(rect.width >= width - 32, name + ' ' + menu + ' has usable width');
      assert.equal(await pane.evaluate(el => getComputedStyle(el).backdropFilter), 'none');
      if (input) {
        const field = pane.locator(input);
        const bounds = await field.boundingBox();
        assert(bounds.width >= 100 && bounds.height >= 40, name + ' input fits');
        await field.fill('南港');
        assert.equal(await field.inputValue(), '南港');
      }
      // 「更多」是選單，沒有標題列；再點一次工具列按鈕關閉
      if (await pane.locator('.sheet-close').count()) await pane.locator('.sheet-close').click();
      else await page.locator(menu + '>summary').click();
    }
    await page.locator('#first-query-station').fill('南港');
    await page.locator('#first-query-matches button').first().click();
    await page.locator('.mobile-nav button').filter({ hasText: '分析' }).click();
    await page.locator('app-explore .explore-result').waitFor();
    await page.waitForFunction(() => document.querySelector('app-explore .explore-result')?.innerText.includes('南港'));
    assert.match(await page.locator('app-explore .explore-result').innerText(), /南港/);
    await page.getByRole('button', { name: '回地圖', exact: true }).click();
    await page.locator('main.workspace[data-mobile-page=map]').waitFor();
    const mode = page.locator('.mobile-view-btn');
    for (const name of ['全線', '兩站', '單站']) {
      await mode.click();
      const menu = page.locator('.mobile-view-menu');
      await menu.waitFor();
      const menuBox = await menu.boundingBox();
      const navBox = await page.locator('.mobile-nav').boundingBox();
      assert(menuBox.x >= 0 && menuBox.x + menuBox.width <= page.viewportSize().width, name + ' mode menu fits the viewport');
      assert(menuBox.y + menuBox.height <= navBox.y, name + ' mode menu clears the fixed navigation');
      assert(await page.locator('.mobile-view-scrim').isVisible(), name + ' mode menu blocks the map behind it');
      const option = page.locator('.mobile-view-menu button').filter({ hasText: name });
      await option.click();
      await page.waitForFunction(expected => document.querySelector('.mobile-view-btn')?.textContent.trim() === expected, name);
      await mode.click();
      assert.equal(await option.getAttribute('aria-pressed'), 'true', name + ' selected');
      await option.click();
      await page.getByRole('button', { name: '回地圖', exact: true }).click();
      await page.locator('main.workspace[data-mobile-page=map]').waitFor();
    }
    await page.locator('.more-menu > summary').click();
    const dark = page.getByRole('switch', { name: '深色模式' });
    await dark.click();
    await page.locator("app-root[data-theme='dark']").waitFor();
    assert(await dark.isChecked(), 'dark mode enabled');
    await dark.click();
    await page.locator("app-root[data-theme='light']").waitFor();
    assert(!(await dark.isChecked()), 'dark mode disabled');
    await page.locator('.more-menu > summary').click();
    await page.locator('.more-menu[open]').waitFor({ state: 'detached' });
    if (process.env.EXITPULSE_SCREENSHOTS_DIR && name === 'iPhone 17 Pro Safari viewport') {
      await mkdir(process.env.EXITPULSE_SCREENSHOTS_DIR, { recursive: true });
      await page.screenshot({ path: join(process.env.EXITPULSE_SCREENSHOTS_DIR, 'mobile-402-ready.png') });
    }
    console.log('PASS', name, JSON.stringify(page.viewportSize()), 'menus, station query and return');
  } finally {
    await context.close();
    await browser.close();
  }
}
