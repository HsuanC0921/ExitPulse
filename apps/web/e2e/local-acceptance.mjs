import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const endpoint = name => url => url.pathname === `/api/v1/od/${name}`;
const networkUrl = '?v=network&pe=2026-09&d=weekday&h=7-10';

function responseFor(page, name) {
  return page.waitForResponse(response => endpoint(name)(new URL(response.url())) && response.ok(), { timeout: 12000 });
}

async function verifyExploration(context, baseUrl) {
  const page = await context.newPage();
  try {
    await page.route(endpoint('matrix'), async route => {
      const response = await route.fetch();
      const matrix = await response.json();
      assert(matrix.stations.length >= 2);
      await route.fulfill({ response, json: { ...matrix, missingDestinations: [matrix.stations[1]] } });
    });
    const network = responseFor(page, 'network');
    await page.goto(new URL(networkUrl, baseUrl).href);
    const initial = new URL((await network).url());
    const tabs = page.locator('app-explore .section-tabs');
    await tabs.getByRole('button', { name: '各站', exact: true }).waitFor();

    const metric = page.locator('app-explore').getByRole('button', { name: '淨進出', exact: true });
    await metric.click();
    await page.locator('app-explore button[aria-pressed="true"]').filter({ hasText: '淨進出' }).waitFor();
    const period = new URL(page.url()).searchParams;
    assert.equal(period.get('pe'), initial.searchParams.get('period'));
    assert.equal(period.get('d'), initial.searchParams.get('days'));
    assert.equal(period.get('h'), '7-10');

    const matrixResponse = responseFor(page, 'matrix');
    await tabs.getByRole('button', { name: '互搭表', exact: true }).click();
    const matrix = await (await matrixResponse).json();
    const table = page.locator('app-od-matrix table');
    const destination = matrix.missingDestinations[0];
    assert.equal(await table.locator('thead th').nth(2).textContent(), destination);
    for (const row of await table.locator('tbody tr').all()) {
      assert.equal(await row.locator('td').nth(1).locator('[aria-label="資料不足"]').count(), 1);
    }
    assert(await table.locator('tbody td button').count() > 0, 'Covered cells must retain their values');

    const trend = responseFor(page, 'trend');
    await tabs.getByRole('button', { name: '歷年', exact: true }).click();
    const trendRequest = new URL((await trend).url()).searchParams;
    assert.equal(trendRequest.get('days'), 'weekday');
    await page.getByRole('heading', { name: /歷年進站/ }).waitFor();

    const leaders = responseFor(page, 'leaders');
    await tabs.getByRole('button', { name: '榜單', exact: true }).click();
    const ranking = await (await leaders).json();
    const topStation = page.getByRole('region', { name: '最忙車站前 10 名' }).locator('tbody tr').first();
    assert.equal((await topStation.locator('button').innerText()).trim(), ranking.busiestStations[0].station);

    await tabs.getByRole('button', { name: '紀錄', exact: true }).click();
    const coverage = page.getByRole('region', { name: '各站資料年份紀錄表' });
    const dates = coverage.getByRole('row').filter({ has: page.getByRole('button', { name: '新北產業園區', exact: true }) });
    await page.getByRole('searchbox', { name: '搜尋車站紀錄' }).fill('新北產業園區');
    await dates.waitFor();
    const headings = await coverage.locator('thead th').allTextContents();
    assert.deepEqual(headings.slice(1, 3), ['正式通車日', '最早旅次紀錄']);
    assert.deepEqual((await dates.locator('td').allTextContents()).slice(1, 3), ['2020-01-31', '2020-01-19']);
    console.log('PASS 8: Network period, matrix coverage, trend and leaders');
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await page.close();
  }
}

async function verifyFallbackAndRetry(context, baseUrl) {
  const offline = await context.newPage();
  try {
    await offline.route(url => url.pathname.startsWith('/api/'), route => route.fulfill({ status: 503 }));
    const fallback = offline.waitForResponse(response => new URL(response.url()).pathname === '/od/default.json'
      && response.ok(), { timeout: 12000 });
    await offline.goto(baseUrl);
    const dataset = await (await fallback).json();
    await offline.getByRole('button', { name: '找出變化最大的兩站' }).click({ timeout: 12000 });
    const pair = offline.locator('.ranking ol li button').first();
    await pair.click();
    const periodLabels = offline.locator('app-pair-detail .numbers div > span');
    await periodLabels.first().waitFor();
    const periods = await periodLabels.allTextContents();
    assert.deepEqual(periods.map(label => label.trim()), [dataset.baseline, dataset.current]);
  } finally {
    await offline.close();
  }

  const page = await context.newPage();
  let offlineNetwork = true;
  let releaseRetry;
  const retryGate = new Promise(resolve => { releaseRetry = resolve; });
  try {
    await page.route(endpoint('network'), async route => {
      if (offlineNetwork) {
        await route.fulfill({ status: 400, json: { error: '查詢失敗，請重新查詢' } });
      } else {
        await retryGate;
        await route.fulfill({ response: await route.fetch() });
      }
    });
    const months = responseFor(page, 'months');
    await page.goto(new URL(networkUrl, baseUrl).href);
    const retry = page.getByRole('button', { name: '重新查詢', exact: true });
    await retry.waitFor({ timeout: 12000 });
    const status = page.locator('app-explore .query-feedback');
    assert(await status.isVisible());
    const failureHeight = (await status.boundingBox()).height;
    const controls = page.locator('app-explore .explore-result');
    await controls.waitFor();
    // The page starts with the fallback months and reloads the same query when the full month list arrives.
    // Switch the API back only after that reload has failed too, so the next network request is the manual retry.
    const monthCount = (await (await months).json()).length;
    await page.waitForFunction(count => {
      const explore = window.ng?.getComponent(document.querySelector('app-explore'));
      return explore?.months().length === count && !explore.loading() && explore.failure() !== '';
    }, monthCount, { timeout: 12000 });
    offlineNetwork = false;
    await Promise.all([
      responseFor(page, 'network'),
      (async () => {
        try {
          await retry.click();
          await status.getByRole('status').filter({ hasText: '查詢中' }).waitFor({ timeout: 5000 });
          assert.equal((await status.boundingBox()).height, failureHeight);
        } finally {
          releaseRetry();
        }
      })(),
    ]);
    await page.getByRole('heading', { name: /各站進出/ }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('pe'), '2026-09');
    await retry.waitFor({ state: 'hidden' });
    console.log('PASS 9: Initial API outage fallback and network manual retry');
  } finally {
    releaseRetry();
    // Let an in-flight retry finish its route.fetch before the page and its request context go away.
    await page.unrouteAll({ behavior: 'wait' });
    await page.close();
  }
}

async function verifyMapRecovery(context, baseUrl, query) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /\b(?:TypeError|ReferenceError|RangeError)\b/.test(message.text())) {
      errors.push(message.text());
    }
  });
  // Use a browser-generated tile for every coordinate without accessing the upstream.
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    return canvas.toDataURL().split(',')[1];
  });
  const tile = Buffer.from(encoded, 'base64');
  const rasterTile = url => url.hostname === 'wmts.nlsc.gov.tw' && url.pathname.startsWith('/wmts/EMAP/');
  let failing = true;
  try {
    await page.route(rasterTile, route => route.fulfill({
      status: failing ? 503 : 200,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: failing ? '' : tile,
    }));
    await page.goto(new URL(query, baseUrl).href);
    const plates = page.locator('app-pair-detail .plate span');
    await plates.first().waitFor({ timeout: 12000 });
    const names = await plates.allTextContents();
    const originalQuery = new URL(page.url()).search;

    const tools = page.locator('.layer-menu');
    await tools.locator(':scope > summary').click();
    await tools.getByRole('button', { name: '臺灣地圖', exact: true }).click();
    await page.locator('.layer-menu button[aria-pressed="true"]').filter({ hasText: '臺灣地圖' }).waitFor();
    await tools.locator(':scope > summary').click();
    const retry = page.getByRole('button', { name: '重試底圖', exact: true });
    await retry.waitFor({ timeout: 12000 });

    failing = false;
    const recovered = page.waitForResponse(response => rasterTile(new URL(response.url())) && response.ok(), { timeout: 12000 });
    await retry.click();
    await recovered;
    await page.locator('main[data-basemap="ready"]').waitFor({ timeout: 22000 });
    await retry.waitFor({ state: 'hidden' });
    await toggleDarkMode(page);
    assert.deepEqual(await plates.allTextContents(), names);
    assert.equal(new URL(page.url()).search, originalQuery);
    assert.deepEqual(errors, [], '底圖恢復期間發生執行錯誤');
    console.log('PASS 11: Basemap and theme preserve pair state; raster tile failure recovers');
  } finally {
    await page.close();
  }
}

async function verifyMovedCollection(browser, sender, baseUrl) {
  const selected = await sender.locator('app-pair-detail .plate span').allTextContents();
  const expectedQuery = new URL(sender.url()).searchParams;
  const collection = sender.locator('.collection-menu');
  await collection.locator('summary').click();
  await collection.getByRole('textbox', { name: '收藏名稱' }).fill('本機驗收站對');
  await collection.getByRole('button', { name: '加入收藏' }).click();
  const download = sender.waitForEvent('download');
  await collection.getByRole('button', { name: '存成檔案' }).click();
  const exported = await readFile(await (await download).path());
  await collection.locator('summary').click();

  const recipient = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await recipient.newPage();
    await page.goto(baseUrl);
    const menu = page.locator('.collection-menu');
    await menu.locator('summary').click();
    const originalKeys = await page.evaluate(() => Object.keys(localStorage));
    assert.equal(await menu.locator('.collection-open').count(), 0);
    await menu.locator('input[type=file]').setInputFiles({
      name: 'exitpulse.json', mimeType: 'application/json', buffer: exported,
    });
    await menu.locator('.collection-open').filter({ hasText: '本機驗收站對' }).click();
    const names = page.locator('app-pair-detail .plate span');
    await names.first().waitFor({ timeout: 12000 });
    assert.deepEqual(await names.allTextContents(), selected);
    const restoredQuery = new URL(page.url()).searchParams;
    for (const key of ['b', 'c', 'h', 'w', 't', 'm', 's', 'p']) assert.equal(restoredQuery.get(key), expectedQuery.get(key), key);
    await toggleDarkMode(page);
    const persisted = await page.evaluate(() => ({
      keys: Object.keys(localStorage),
      theme: localStorage.getItem('exitpulse.theme'),
      collection: JSON.parse(localStorage.getItem('exitpulse.collection.v1')),
    }));
    assert.deepEqual(persisted.keys.filter(key => !originalKeys.includes(key)).sort(),
      ['exitpulse.collection.v1', 'exitpulse.theme']);
    assert(['light', 'dark'].includes(persisted.theme));
    assert.equal(persisted.collection[0].name, '本機驗收站對');
    assert.deepEqual(Object.keys(persisted.collection[0]).sort(), ['id', 'kind', 'name', 'query', 'savedAt']);
    console.log('PASS 10: Collection transfer and theme persist only the expected data');
  } finally {
    await recipient.close();
  }
}

async function verifyRankingFiltersAndShareState(context, baseUrl) {
  const search = new URLSearchParams({
    b: '2022-09', c: '2026-09', w: '0', d: 'workday', h: '16-19',
    t: 'increase', m: '50', s: 'volume', q: '南港', l: 'BL', p: '南港>南港展覽館',
  });
  const page = await context.newPage();
  try {
    await page.goto(new URL(`/?${search}`, baseUrl).href);
    await page.locator('.ranking ol li button').first().waitFor({ timeout: 15000 });
    const fields = page.locator('.panel .fields label.field select');
    assert.deepEqual(await fields.evaluateAll(nodes => nodes.map(node => node.value)),
      ['2022-09', '2026-09', 'workday', '16-19', 'increase', '50']);
    assert.equal(await page.locator('.sort-group select').inputValue(), 'volume');
    await page.locator('.result-tools-toggle').click();
    assert.equal(await page.getByRole('searchbox', { name: '搜尋站名' }).inputValue(), '南港');
    assert.equal(await page.locator('.line-filter button[data-code="BL"]').getAttribute('aria-pressed'), 'true');
    assert.equal(new URL(page.url()).searchParams.get('p'), '南港>南港展覽館');
    console.log('PASS 12: Ranking filters and shared URL restore all query state');
  } finally {
    await page.close();
  }

  for (const width of [320, 390]) {
    const mobile = await context.newPage();
    try {
      await mobile.setViewportSize({ width, height: 740 });
      await mobile.goto(new URL(`/?${search}`, baseUrl).href);
      const pairLabels = mobile.locator('app-pair-detail .plate span');
      await pairLabels.first().waitFor({ timeout: 15000 });
      assert.deepEqual(await pairLabels.allTextContents(), ['南港', '南港展覽館']);
      const pairBounds = await pairLabels.evaluateAll(nodes => nodes.map(node => {
        const { left, right } = node.getBoundingClientRect();
        return { left, right };
      }));
      for (const { left, right } of pairBounds) assert(left >= 0 && right <= width);

      await mobile.locator('.mobile-map-link').click();
      const flowToggle = mobile.locator('.flowbar .flow-fold');
      if (await flowToggle.getAttribute('aria-expanded') !== 'true') await flowToggle.click();
      await mobile.locator('.flowbar .segmented button').nth(2).click();
      const months = mobile.locator('.month-frame');
      await months.first().waitFor({ timeout: 5000 });
      await mobile.waitForTimeout(1200);
      const before = await mobile.evaluate(() => {
        const app = window.ng.getComponent(document.querySelector('app-root'));
        const map = app.map;
        const labels = map.queryRenderedFeatures({ layers: ['od-labels'] })
          .map(feature => feature.properties.label ?? feature.properties.name);
        return {
          phase: app.timePhase(), paused: app.paused(), selected: app.selected()?.origin + '>' + app.selected()?.destination,
          center: map.getCenter().toArray(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
          width: map.getCanvas().clientWidth, labels,
        };
      });
      for (const name of ['南港', '南港展覽館']) assert(before.labels.includes(name), `${width}px map should render ${name}`);
      const targetIndex = before.phase === 'baseline' ? 1 : 0;
      const targetPhase = targetIndex === 0 ? 'baseline' : 'current';
      const targetPeriod = mobile.locator('.month-frame').nth(targetIndex);
      await targetPeriod.click();
      const after = await mobile.evaluate(() => {
        const app = window.ng.getComponent(document.querySelector('app-root'));
        const map = app.map;
        return {
          phase: app.timePhase(), paused: app.paused(), selected: app.selected()?.origin + '>' + app.selected()?.destination,
          center: map.getCenter().toArray(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
        };
      });
      assert.equal(after.phase, targetPhase);
      assert.equal(after.paused, true);
      assert.equal(after.selected, '南港>南港展覽館');
      for (let i = 0; i < before.center.length; i++) assert(Math.abs(before.center[i] - after.center[i]) < 1e-8);
      assert(Math.abs(before.zoom - after.zoom) < 1e-4);
      assert.equal(after.bearing, before.bearing);
      assert.equal(after.pitch, before.pitch);
      await mobile.waitForFunction(index => document.querySelectorAll('.month-frame')[index]?.getAttribute('aria-pressed') === 'true', targetIndex);
      assert.equal(await targetPeriod.getAttribute('aria-pressed'), 'true');
    } finally {
      await mobile.close();
    }
  }
  console.log('PASS 13: 320px and 390px pair map labels and month switching preserve the camera');
}

async function verifyHistoricalEntrances(context, baseUrl) {
  const query = new URLSearchParams({
    b: '2025-02', c: '2026-09', w: '0', d: 'all', h: '0-24', t: 'all', m: '0', s: 'volume',
    p: '中山>雙連',
  });
  const page = await context.newPage();
  try {
    await page.goto(new URL(`/?${query}`, baseUrl).href);
    await page.locator('app-pair-detail .plate span').first().waitFor({ timeout: 15000 });
    await page.evaluate(() => window.ng.getComponent(document.querySelector('app-root')).selectMapStation('中山'));
    await page.locator('section.station-preview .station-preview-head h2').waitFor({ timeout: 10000 });
    await page.locator('section.station-preview .entrances li button').first().waitFor({ timeout: 10000 });

    const periods = page.locator('section.station-preview .entrance-period button');
    await periods.first().waitFor({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelectorAll('.entrance-pin').length === 6);
    assert.equal(await page.locator('.exit-location-note').count(), 5);
    await periods.nth(0).click();
    await page.locator('section.station-preview .station-info-body strong').filter({ hasText: '此期未開放' }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.entrance-pin').length === 5);
    assert.equal(await page.locator('.exit-location-note').count(), 5);
    assert.equal(await periods.count(), 2, 'period controls remain available when that period has no dated active exit');
    await periods.nth(1).click();
    await page.waitForFunction(() => document.querySelectorAll('.entrance-pin').length === 6);
    assert.equal(await page.locator('.exit-location-note').count(), 5);
    console.log('PASS 14: Zhongshan historical exits change with period; undated current coordinates are labeled');
  } finally {
    await page.close();
  }
}

async function verifyRankingMapFilters(context, baseUrl) {
  const query = new URLSearchParams({
    b: '2022-09', c: '2026-09', w: '0', d: 'all', h: '0-24', t: 'all', m: '20', s: 'volume',
  });
  const page = await context.newPage();
  try {
    await page.goto(new URL(`/?${query}`, baseUrl).href);
    await page.locator('.ranking ol li button').first().waitFor({ timeout: 15000 });
    const conditions = page.locator('.conditions .section-toggle');
    if (!(await page.locator('.panel .fields label.field select').first().isVisible())) await conditions.click();

    const verify = async (label, expected = {}) => {
      await page.waitForFunction(selected => {
        const app = window.ng?.getComponent(document.querySelector('app-root'));
        if (!app?.map?.getSource('od-streams')) return false;
        // A server filter schedules a debounced query, and a query started while another is loading runs again
        // afterwards. Wait until none is pending so the ranking cannot be replaced after this check.
        if (app.loading() || app.autoFindTimer !== undefined || app.pendingAutoFind) return false;
        // Compare only after the new condition is applied, not against the previous ranking.
        const read = { sort: app.sortKey(), query: app.query(), line: app.lineFilter(), baseline: app.baseline(), current: app.current(),
          dayType: app.dayType(), hours: app.hours(), changeType: app.changeType(), minimum: app.minimum() };
        if (Object.entries(selected).some(([key, value]) => read[key] !== value)) return false;
        const mapKeys = [...new Set(app.map.querySourceFeatures('od-streams').map(feature => feature.properties.key).filter(Boolean))].sort();
        const expected = [...new Set(app.displayedStreams.map(stream => stream.key))].sort();
        const first = app.results()[0];
        const rankText = document.querySelector('.ranking ol li button')?.innerText ?? '';
        return expected.length > 0 && JSON.stringify(mapKeys) === JSON.stringify(expected)
          && first && rankText.includes(first.origin) && rankText.includes(first.destination);
      }, expected, { timeout: 10000 });
      const state = await page.evaluate(() => {
        const app = window.ng.getComponent(document.querySelector('app-root'));
        const result = app.results()[0];
        return {
          results: app.results().map(row => `${row.origin}>${row.destination}`),
          streams: app.displayedStreams.map(stream => stream.key),
          first: `${result?.origin}>${result?.destination}`,
          rankText: document.querySelector('.ranking ol li button')?.innerText ?? '',
          mapKeys: [...new Set(app.map.querySourceFeatures('od-streams').map(feature => feature.properties.key).filter(Boolean))].sort(),
          filters: {
            baseline: app.baseline(), current: app.current(), dayType: app.dayType(), hours: app.hours(),
            changeType: app.changeType(), minimum: app.minimum(), sort: app.sortKey(), query: app.query(), line: app.lineFilter(),
          },
        };
      });
      for (const [key, value] of Object.entries(expected)) assert.equal(state.filters[key], value, `${label}: selected ${key}`);
      assert(state.first && state.rankText.includes(state.first.split('>')[0]) && state.rankText.includes(state.first.split('>')[1]), `${label}: rank list matches the first computed result (${state.first} vs ${JSON.stringify(state.rankText)})`);
      assert.deepEqual(state.mapKeys, [...new Set(state.streams)].sort(), `${label}: map source matches filtered ranking streams`);
    };

    const updateServerFilter = async (label, index, value, filter) => {
      const response = responseFor(page, 'radar');
      await page.locator('.panel .fields label.field select').nth(index).selectOption(value);
      const res = await response;
      assert.equal(res.status(), 200, `${label}: radar API response`);
      await verify(label, { [filter]: filter === 'minimum' ? Number(value) : value });
    };
    await updateServerFilter('baseline month', 0, '2025-02', 'baseline');
    await updateServerFilter('current month', 1, '2025-10', 'current');
    await updateServerFilter('day type', 2, 'workday', 'dayType');
    await updateServerFilter('hour range', 3, '16-19', 'hours');
    await updateServerFilter('change type', 4, 'increase', 'changeType');
    await updateServerFilter('daily minimum', 5, '50', 'minimum');

    await page.locator('.sort-group select').selectOption('growth');
    await verify('sort order', { sort: 'growth' });
    await page.locator('.result-tools-toggle').click();
    await page.getByRole('searchbox', { name: '搜尋站名' }).fill('南港');
    await verify('station-name search', { query: '南港' });
    await page.locator('.line-filter button[data-code="BL"]').click();
    await verify('line filter', { line: 'BL' });
    console.log('PASS 15: each ranking condition keeps the displayed ranking and map source in sync');
  } finally {
    await page.close();
  }
}

export async function verifyLocalAcceptance(browser, context, page, baseUrl) {
  await verifyExploration(context, baseUrl);
  await verifyFallbackAndRetry(context, baseUrl);
  await verifyMapRecovery(context, baseUrl, new URL(page.url()).search);
  await verifyMovedCollection(browser, page, baseUrl);
  await verifyRankingFiltersAndShareState(context, baseUrl);
  await verifyRankingMapFilters(context, baseUrl);
  await verifyHistoricalEntrances(context, baseUrl);
}

// 深色模式在工具列的「更多」選單裡：打開、切換、再關上
async function toggleDarkMode(page) {
  await page.locator('.more-menu > summary').click();
  await page.getByRole('switch', { name: '深色模式' }).click();
  await page.locator('.more-menu > summary').click();
  await page.locator('.more-menu[open]').waitFor({ state: 'detached' });
}
