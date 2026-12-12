// Material 3 Expressive acceptance: conditions the layout and menu matrices do not cover
// (phone landscape, short window, dark theme, 200% text, reduced motion, keyboard focus, selected shape),
// plus loaded screenshots for docs/evidence/m3-expressive when EXITPULSE_SCREENSHOTS_DIR is set.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL || 'http://127.0.0.1:4200';
const shots = process.env.EXITPULSE_SCREENSHOTS_DIR;
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROME_EXE
  ? { executablePath: process.env.PLAYWRIGHT_CHROME_EXE, args: ['--use-gl=angle', '--use-angle=swiftshader'] } : {});
if (shots) await mkdir(shots, { recursive: true });

const cases = [
  { name: 'phone-landscape', width: 874, height: 402, mobile: true },
  { name: 'short-window', width: 1280, height: 600 },
  { name: 'dark-402', width: 402, height: 874, mobile: true, dark: true },
  { name: 'dark-1440', width: 1440, height: 900, dark: true },
  { name: 'text-200-390', width: 390, height: 844, mobile: true, text: 2 },
  { name: 'text-200-1280', width: 1280, height: 800, text: 2 },
];

async function settle(page) {
  await page.locator('.maplibregl-canvas').waitFor({ state: 'attached' });
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 15000 });
  await page.waitForLoadState('networkidle');
}

async function check(page, label) {
  const mapOnly = page.locator('.map-only-toggle:visible');
  if (await mapOnly.count()) {
    assert(await mapOnly.evaluate(button => {
      const box = button.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(button.querySelector('span'));
      const text = range.getBoundingClientRect();
      return text.left >= box.left && text.right <= box.right && text.top >= box.top && text.bottom <= box.bottom;
    }), label + ': map-only text stays inside its button');
  }
  const report = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    offscreen: [...document.querySelectorAll('button, input, select, summary')].filter(el => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      return r.width && r.height && s.visibility === 'visible' && r.top >= 0 && r.top < innerHeight
        && (r.right < 0 || r.left > innerWidth) && !el.closest('.first-query-preset-list');
    }).map(el => (el.innerText || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30)),
  }));
  assert(report.overflow <= 0, `${label}: no horizontal document overflow (${report.overflow}px)`);
  assert.deepEqual(report.offscreen, [], `${label}: controls stay on screen`);
}

for (const c of cases) {
  const context = await browser.newContext({
    viewport: { width: c.width, height: c.height }, reducedMotion: 'reduce', hasTouch: !!c.mobile, isMobile: !!c.mobile,
  });
  if (c.dark) await context.addInitScript(() => localStorage.setItem('exitpulse.theme', 'dark'));
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(base);
    if (c.text) await page.addStyleTag({ content: `html { font-size: ${c.text * 100}% !important; }` });
    await settle(page);
    await check(page, c.name + ' home');
    if (c.dark) assert.equal(await page.locator('app-root').getAttribute('data-theme'), 'dark', `${c.name}: dark theme applied`);
    if (shots) await page.screenshot({ path: join(shots, `${c.name}-home.png`) });

    const compact = await page.locator('app-root').getAttribute('data-layout') === 'compact';
    if (compact) {
      await page.locator('.mobile-view-btn').click();
      await page.locator('.mobile-view-menu button').filter({ hasText: '全線' }).click();
    } else {
      await page.locator('.view-tabs button').filter({ hasText: '全線人次' }).click();
    }
    await page.getByRole('heading', { name: /各站進出/ }).waitFor();
    await settle(page);
    await check(page, c.name + ' network');
    if (shots) await page.screenshot({ path: join(shots, `${c.name}-network.png`) });
    if (compact) {
      await page.getByRole('button', { name: '回地圖', exact: true }).click();
      await page.locator('main.workspace[data-mobile-page=map]').waitFor();
    }
    if (c.name === 'phone-landscape') {
      for (const query of ['v=station&st=西門', 'p=台北車站>西門']) {
        await page.goto(base + '/?' + query);
        if (query.startsWith('p=')) await page.locator('.mobile-map-link').click();
        else await page.locator('.time-player .start').waitFor();
        for (const name of ['分析', '條件']) {
          await page.locator('.mobile-nav button').filter({ hasText: name }).click();
          const panel = page.locator('.panel-body');
          await panel.waitFor();
          const box = await panel.boundingBox();
          const nav = await page.locator('.mobile-nav').boundingBox();
          assert(box.height > 0 && box.y + box.height <= nav.y + 1, query + name + ' 面板被底部導覽遮住');
        }
      }
    }
    assert.deepEqual(errors, [], `${c.name}: no page errors`);
    console.log('PASS', c.name, `${c.width}x${c.height}`);
  } finally { await context.close(); }
}

// Keyboard focus is visible and selected toggles take the selected shape (desktop, motion allowed).
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  try {
    await page.goto(base);
    await settle(page);
    const tab = page.locator('.view-tabs button').filter({ hasText: '單站往來' });
    await tab.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.view-tabs button[aria-pressed="true"]')?.textContent.includes('單站往來'));
    const ring = await tab.evaluate(el => { const s = getComputedStyle(el); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; });
    assert.equal(ring.style, 'solid', 'keyboard focus draws an outline');
    assert(ring.width >= 3, `focus outline is at least 3px (${ring.width})`);
    // 單站結果載入後才有分段選項，先等到有選取與未選取並存的一組
    await page.waitForFunction(() => [...document.querySelectorAll('.segmented:not(.motion-tabs)')].some(g => g.getBoundingClientRect().width
      && g.querySelector('button[aria-pressed="true"]') && g.querySelector('button[aria-pressed="false"]')));
    const shape = await page.evaluate(() => {
      const radius = el => parseFloat(getComputedStyle(el).borderTopLeftRadius);
      const group = [...document.querySelectorAll('.segmented:not(.motion-tabs)')].find(g => g.getBoundingClientRect().width
        && g.querySelector('button[aria-pressed="true"]') && g.querySelector('button[aria-pressed="false"]'));
      const selected = group?.querySelector('button[aria-pressed="true"]'), other = group?.querySelector('button[aria-pressed="false"]');
      return selected && other ? { selected: radius(selected), other: radius(other) } : null;
    });
    assert(shape, 'a segmented group with a selected and an unselected option is shown');
    assert(shape.selected < shape.other, `selected option uses the smaller selected corner (${shape.selected} < ${shape.other})`);
    console.log('PASS keyboard focus ring and selected shape morph', JSON.stringify({ ring, shape }));
    if (shots) {
      await page.keyboard.press('Tab');
      await page.screenshot({ path: join(shots, 'keyboard-focus-1440.png') });
    }
  } finally { await context.close(); }
}
// Zoom-in view: summary and the chosen section sit side by side, and the history strip shows the selected month.
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  try {
    await page.goto(base);
    await settle(page);
    await page.locator('.view-tabs button').filter({ hasText: '全線人次' }).click();
    await page.locator('.panel-wide-btn').click();
    await page.locator('app-explore .section-tabs button').filter({ hasText: '歷年' }).click();
    await page.locator('.trend [aria-pressed="true"]').waitFor();
    const layout = await page.evaluate(() => {
      const box = el => el.getBoundingClientRect();
      const summary = box(document.querySelector('.explore-result .headline-row')), sections = box(document.querySelector('.explore-sections'));
      const strip = box(document.querySelector('.trend')), picked = box(document.querySelector('.trend [aria-pressed="true"]'));
      return { sideBySide: sections.left >= summary.right && sections.top <= summary.top + 40, pickedVisible: picked.left >= strip.left && picked.right <= strip.right };
    });
    assert(layout.sideBySide, 'zoom-in view puts the chosen section beside the summary');
    assert(layout.pickedVisible, 'history strip shows the selected month');
    console.log('PASS zoom-in view layout', JSON.stringify(layout));
    if (shots) await page.screenshot({ path: join(shots, 'zoom-in-network-years-1440.png') });
  } finally { await context.close(); }
}
await browser.close();
