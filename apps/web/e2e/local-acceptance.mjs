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
    await page.goto(new URL(networkUrl, baseUrl).href);
    const retry = page.getByRole('button', { name: '重新查詢', exact: true });
    await retry.waitFor({ timeout: 12000 });
    const status = page.locator('app-explore .query-feedback');
    assert(await status.isVisible());
    const failureHeight = (await status.boundingBox()).height;
    const controls = page.locator('app-explore .explore-result');
    await controls.waitFor();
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
    await page.close();
  }
}

async function verifyMapRecovery(context, baseUrl, query) {
  const page = await context.newPage();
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
    await page.getByRole('button', { name: '切換深色或淺色模式' }).click();
    assert.deepEqual(await plates.allTextContents(), names);
    assert.equal(new URL(page.url()).search, originalQuery);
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
    await page.getByRole('button', { name: '切換深色或淺色模式' }).click();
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

  const mobile = await context.newPage();
  try {
    await mobile.setViewportSize({ width: 320, height: 740 });
    await mobile.goto(new URL(`/?${search}`, baseUrl).href);
    const labels = mobile.locator('app-pair-detail .plate span');
    await labels.first().waitFor({ timeout: 15000 });
    assert.deepEqual(await labels.allTextContents(), ['南港', '南港展覽館']);
    const bounds = await labels.evaluateAll(nodes => nodes.map(node => {
      const { left, right } = node.getBoundingClientRect();
      return { left, right };
    }));
    for (const { left, right } of bounds) assert(left >= 0 && right <= 320);
    console.log('PASS 13: 320px mobile pair labels remain in the viewport');
  } finally {
    await mobile.close();
  }
}

export async function verifyLocalAcceptance(browser, context, page, baseUrl) {
  await verifyExploration(context, baseUrl);
  await verifyFallbackAndRetry(context, baseUrl);
  await verifyMapRecovery(context, baseUrl, new URL(page.url()).search);
  await verifyMovedCollection(browser, page, baseUrl);
  await verifyRankingFiltersAndShareState(context, baseUrl);
}
