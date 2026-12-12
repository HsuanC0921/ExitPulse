import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL ?? 'http://127.0.0.1:4200';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });
try {
  for (const width of [402, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 874 }, isMobile: width === 402, hasTouch: width === 402 });
    const requests = [];
    page.on('request', request => {
      if (request.resourceType() === 'font') requests.push(request.url());
    });
    await page.goto(base);
    await page.locator('#first-query-station').waitFor();
    const result = await page.evaluate(async () => {
      await document.fonts.ready;
      const styles = ['.wordmark', '.pulse', '#first-query-title'].map(selector => {
        const el = [...document.querySelectorAll(selector)].find(node => node.offsetWidth);
        const style = getComputedStyle(el);
        return [style.fontFamily.split(',')[0].replaceAll('"', ''), style.fontWeight];
      });
      return {
        styles,
        weights: [...document.fonts].filter(f => f.family === 'Barlow' && f.status === 'loaded').map(f => f.weight).sort(),
        chinese: document.fonts.check('500 22px "Noto Sans TC Variable"', '想查哪一站？'),
        preloads: [...document.querySelectorAll('link[rel="preload"][as="font"]')].map(link => link.href),
      };
    });
    assert.deepEqual(result.styles.slice(0, 2), [['Barlow', '500'], ['Barlow', '700']]);
    assert.equal(result.styles[2][0], 'Noto Sans TC Variable');
    assert.deepEqual(result.weights, ['500', '700']);
    assert(result.chinese);
    for (const url of requests) assert.equal(new URL(url).origin, new URL(base).origin);
    for (const file of ['barlow-latin-500-normal', 'barlow-latin-700-normal', 'noto-sans-tc-latin-wght-normal', 'noto-sans-tc-122-wght-normal', 'noto-sans-tc-123-wght-normal']) {
      const url = result.preloads.find(href => href.endsWith('/' + file + '.woff2'));
      assert(url, file);
      assert.equal(requests.filter(request => request === url).length, 1, file);
    }
    assert(!requests.some(url => url.includes('barlow-latin-800')));
    await page.close();
    console.log('PASS 本機字型預載與實際字重', width);
  }

  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
  let blocked = 0;
  await page.route('**/*.woff2', route => { blocked++; return route.abort(); });
  await page.goto(base);
  await page.locator('#first-query-station').fill('西門');
  await page.locator('.first-query-matches button').first().click();
  await page.locator('.section-guide').waitFor();
  assert(blocked > 0);
  console.log('PASS 字型下載失敗時可用系統字型選站');
} finally {
  await browser.close();
}
