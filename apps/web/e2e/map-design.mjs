// Development build exposes the MapLibre instance through Angular's debug API.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL ?? 'http://127.0.0.1:4200';
const shots = process.env.EXITPULSE_SCREENSHOTS_DIR;
if (shots) await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });
const errors = [];
async function settle(page) {
  await page.waitForFunction(() => {
    const app = window.ng?.getComponent(document.querySelector('app-root'));
    return app?.basemap() === 'ready' && app.map?.getLayer('od-ranks') && !app.map.isMoving()
      && app.map.queryRenderedFeatures({ layers: ['od-ranks'] }).length > 0;
  });
  await page.evaluate(() => document.fonts.ready);
}
async function shot(p, name) {
  if (!shots) return;
  await p.waitForLoadState('networkidle');
  await p.screenshot({ path: join(shots, name + '.png') });
}
try {
  for (const [width, height] of [[1440, 900], [402, 874], [874, 402]]) {
    const mobile = width !== 1440;
    const p = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
    p.setDefaultTimeout(30000);
    p.on('pageerror', err => errors.push(err.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 180)); });
    await p.goto(base + '/?v=station&st=台北車站&pe=2026-09&d=weekday&h=0-24');
    if (mobile) await p.locator('.mobile-nav button').first().tap();
    await settle(p);
    const state = await p.evaluate(() => {
      const a = window.ng.getComponent(document.querySelector('app-root')), m = a.map;
      const visible = a.visibleStationCircles().filter(c => c.rank);
      return [visible.map(c => c.rank), visible.every(c => m.hasImage('ep-rank-' + c.rank)),
        m.getPaintProperty('od-stops', 'circle-opacity'), m.getPaintProperty('rank-highlight-station', 'circle-opacity'),
        m.getLayoutProperty('od-ranks', 'icon-image'), m.hasImage('ep-water'), m.hasImage('ep-wood')];
    });
    assert.deepEqual(state[0], [1,2,3,4,5,6,7,8,9,10]);
    assert.equal(state[1], true);
    assert.deepEqual(state[2], ['case', ['==', ['get', 'stationMode'], true], 0, 1]);
    assert.equal(state[3], 0);
    assert.deepEqual(state[4], ['get', 'badge']);
    assert.ok(state[5] && state[6]);
    if (width !== 874) await p.waitForFunction(() => window.ng.getComponent(document.querySelector('app-root')).map
      .queryRenderedFeatures({ layers: ['od-active-label'] }).some(f => f.properties.name === '台北車站' && f.properties.count));
    await shot(p, 'station-' + width);
    await p.evaluate(() => {
      const a = window.ng.getComponent(document.querySelector('app-root'));
      a.map.jumpTo({ center: a.stops.get('中正紀念堂'), zoom: 16, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    });
    await settle(p);
    const point = await p.evaluate(() => {
      const a = window.ng.getComponent(document.querySelector('app-root')), m = a.map;
      const pt = m.project(a.stops.get('中正紀念堂'));
      const hit = m.queryRenderedFeatures(pt, { layers: ['od-stops'] })[0];
      return [pt.x, pt.y, hit?.properties.rank, hit?.properties.badge];
    });
    assert.deepEqual(point.slice(2), [7, 'ep-rank-7']);
    if (mobile) {
      await p.touchscreen.tap(point[0], point[1]);
      await p.waitForSelector('[app-station-preview]');
      assert.equal(await p.evaluate(() => window.ng.getComponent(document.querySelector('app-root')).selectedMapStation()), '中正紀念堂');
    } else {
      await p.mouse.move(point[0], point[1]);
      await p.waitForFunction(() => window.ng.getComponent(document.querySelector('app-root')).map
        .queryRenderedFeatures({ layers: ['rank-highlight-station'] }).some(f => f.properties.station === '中正紀念堂'));
      await shot(p, 'rank-7-close');
      if (shots) await p.screenshot({ path: join(shots, 'badge.png'), clip: { x: point[0] - 155, y: point[1] - 115, width: 310, height: 230 } });
      await p.mouse.move(100, 150);
      const row = p.locator('button[data-rank-station="中正紀念堂"]:visible, tr[data-rank-station="中正紀念堂"] button:visible').first();
      await row.focus();
      await p.waitForFunction(() => window.ng.getComponent(document.querySelector('app-root')).map
        .queryRenderedFeatures({ layers: ['rank-highlight-station'] }).some(f => f.properties.station === '中正紀念堂'));
      await p.keyboard.press('Tab');
      await row.blur();
      await p.evaluate(() => window.ng.getComponent(document.querySelector('app-root')).setTheme('dark'));
      await settle(p);
      await shot(p, 'rank-7-dark');
      for (const style of ['liberty', 'nlsc', 'positron']) {
        await p.evaluate(style => window.ng.getComponent(document.querySelector('app-root')).setBasemapStyle(style), style);
        await settle(p);
        assert.equal(await p.evaluate(() => window.ng.getComponent(document.querySelector('app-root')).map
          .getStyle().layers.filter(l => l.id === 'od-ranks').length), 1);
      }
      for (const active of [true, false]) {
        await p.locator('.tower-switch').click();
        await p.waitForSelector('.tower-switch[aria-pressed="' + active + '"]');
      }
      await settle(p);
    }
    if (!mobile) {
      await p.goto(base + '/?v=network&pe=2026-09&d=weekday&h=0-24');
      await p.waitForFunction(() => {
        const a = window.ng?.getComponent(document.querySelector('app-root'));
        return a?.map?.getLayer('explore-circles') && a.map.queryRenderedFeatures({ layers: ['explore-circles'] }).length;
      });
      assert.deepEqual(await p.evaluate(() => {
        const a = window.ng.getComponent(document.querySelector('app-root'));
        a.setTheme('dark');
        return [50, 0].map(value => {
          a.setDotTransparency(value);
          return a.map.getPaintProperty('explore-circles', 'circle-stroke-opacity');
        });
      }), [.5, 1]);
      await shot(p, 'network-dark');
    }
    console.log('PASS', width, height, 'station ring, badge and map interaction');
    await p.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
