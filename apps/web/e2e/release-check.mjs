// 確認實際提供的前端版本、單日站對雙向讀值及排行。需要畫面時才指定輸出目錄。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const base = process.env.EXITPULSE_BASE_URL ?? 'http://127.0.0.1:4200';
const shots = process.env.EXITPULSE_SCREENSHOTS_DIR;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });
const errors = [];
async function open(query, width = 1440, height = 900, dark = false) {
  const page = await browser.newPage({
    viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => errors.push(error.message));
  if (dark) await page.addInitScript(() => localStorage.setItem('exitpulse.theme', 'dark'));
  await page.goto(base + '/?' + query);
  const pair = new URLSearchParams(query).get('p');
  if (width < 600 && pair) {
    const names = page.locator('main[data-mobile-page="detail"] app-pair-detail .plate span');
    await names.nth(1).waitFor();
    assert.equal((await names.allTextContents()).map(name => name.trim()).join('>'), pair);
  } else if (width < 600) {
    await page.locator('.mobile-nav').waitFor();
  } else {
    await page.locator('.maplibregl-canvas').waitFor();
  }
  return page;
}

async function capture(page, name) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.map-veil').waitFor({ state: 'hidden' });
  await page.screenshot({ path: join(shots, name + '.png') });
}

try {
  const page = await open('v=station&pe=2026-09-01&st=台北車站&peer=西門&h=7-8');
  const response = await page.request.get(base + '/api/v1/od/relation-hours', {
    params: { origin: '台北車站', destination: '西門', date: '2026-09-01' },
  });
  assert.equal(response.status(), 200);
  const { byHour } = await response.json();
  assert.equal(byHour.length, 24);
  for (const hour of [7, 8]) {
    if (hour === 8) await page.locator('.hour-step[aria-label="後一小時"]').click();
    const row = byHour.find(item => item.hour === hour);
    const expected = [row.forward, row.reverse].map(n => n === null ? '無紀錄' : n.toLocaleString('zh-TW') + ' 人次');
    await page.waitForFunction(values => [...document.querySelectorAll('.relation-directions b')]
      .map(e => e.textContent.trim()).join('|') === values.join('|'), expected);
    console.log('PASS 2026-09-01 台北車站 ↔ 西門', hour, expected);
  }
  await page.locator('.more-menu > summary').click();
  await page.getByRole('button', { name: '關於與授權', exact: true }).click();
  await page.getByText('版本 ' + version, { exact: true }).waitFor();
  console.log('PASS 版本', version);
  await page.close();

  const network = 'v=network&pe=2026-09&d=weekday&h=0-24';
  const overview = await open(network);
  await overview.locator('app-rank-chart .note').first().waitFor();
  assert.match(await overview.locator('app-rank-chart .note').first().innerText(), /人次.*%/);
  console.log('PASS 全線排行人次差與百分比');
  if (shots) await capture(overview, 'guided-map-1440');
  await overview.close();
  if (shots) {
    const pairs = 'b=2022-09&c=2026-09&h=7-10&w=0&t=all&m=20&s=share';
    const station = 'v=station&st=台北車站&pe=2026-09&d=weekday&h=0-24';
    for (const [name, query] of [
      ['live-pairs-16x9', pairs], ['live-station-16x9', station], ['live-network-16x9', network],
      ['live-3d-dark-16x9', pairs], ['mobile-detail-dark', pairs + '&p=南港%3E南港展覽館'],
      ['mobile-list-dark', pairs], ['radar-dark', pairs], ['radar-light', pairs], ['station-dark', station],
    ]) {
      const mobile = name.startsWith('mobile');
      const p = await open(query, mobile ? 402 : 1600, mobile ? 874 : 900, name.includes('dark'));
      if (name === 'mobile-list-dark') {
        await p.locator('.mobile-nav button').nth(1).click();
        await p.locator('main[data-mobile-page="list"] .ranking li button').first().waitFor();
      }
      await p.locator(name.includes('detail') ? '.mobile-map-link' :
        query === pairs ? '.ranking li button' : 'app-rank-chart').first().waitFor();
      if (name.includes('3d')) {
        await p.locator('.tower-switch').click();
        await p.locator('.tower-switch[aria-pressed="true"]').waitFor();
        await p.locator('.map-angle[aria-pressed="false"]').waitFor();
      }
      await capture(p, name);
      console.log('PASS', name);
      await p.close();
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
