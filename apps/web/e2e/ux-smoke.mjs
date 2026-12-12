import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyLocalAcceptance } from './local-acceptance.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist/web/browser');
const { version } = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));
const API_ORIGIN = new URL(process.env.EXITPULSE_API_ORIGIN || 'http://127.0.0.1:5011');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    'playwright',
    ...(process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter).filter(Boolean).map(p => path.join(p, 'playwright')) : []),
  ];
  for (const mod of candidates) {
    try {
      return require(mod);
    } catch { /* try next candidate */ }
  }
  throw new Error('找不到 playwright 套件。請先執行 npm install -D playwright 或透過 NODE_PATH 指定其 node_modules。');
}

function startStaticWithProxy() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error(`找不到編譯輸出 ${DIST_DIR}，請先執行 npm run build。`);
  }
  const transport = API_ORIGIN.protocol === 'https:' ? https : http;
  const proxyAgent = new transport.Agent({ keepAlive: false });
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      if (urlPath.startsWith('/api/')) {
        const proxyReq = transport.request(new URL(req.url, API_ORIGIN), {
          agent: proxyAgent,
          method: req.method,
          headers: { accept: req.headers.accept || '*/*' },
        }, proxyRes => {
          res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
          proxyRes.pipe(res);
        });
        proxyReq.on('error', err => {
          res.writeHead(502);
          res.end(String(err));
        });
        req.pipe(proxyReq);
        return;
      }

      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      let filePath = path.join(DIST_DIR, rel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, proxyAgent, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function verifyAbout(browser, baseUrl) {
  const layouts = [
    { width: 1440, height: 900, mobile: false },
    { width: 320, height: 568, mobile: true },
    { width: 390, height: 844, mobile: true },
  ];
  for (const { width, height, mobile } of layouts) {
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce',
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      await page.goto(baseUrl);
      const collapsed = page.getByRole('button', { name: '展開地圖工具', exact: true });
      if (await collapsed.isVisible()) await collapsed.click();
      const more = page.locator('.more-menu > summary');
      const about = page.getByRole('button', { name: '關於與授權', exact: true });
      if (mobile) { await more.tap(); await about.tap(); }
      else { await more.click(); await about.click(); }

      const dialog = page.getByRole('dialog', { name: '關於 ExitPulse' });
      const versionLabel = dialog.getByText(`版本 ${version}`, { exact: true });
      await versionLabel.waitFor();
      await dialog.getByRole('heading', { name: '資料來源', exact: true }).waitFor();
      const scrollable = dialog.locator('.body');
      const scrolled = await scrollable.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop > 0 && el.scrollWidth === el.clientWidth;
      });
      assert(scrolled, `The ${width}px About dialog should scroll vertically without horizontal overflow`);
      const bounds = await dialog.boundingBox();
      assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width
        && bounds.y + bounds.height <= height, `The ${width}px About dialog should stay within the viewport`);
      const versionIsOnTop = await versionLabel.evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
      assert(versionIsOnTop, 'Version should stay visible while reading the last section');

      if (mobile) await dialog.getByRole('button', { name: '關閉' }).tap();
      else await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      // 「關於與授權」在「更多」選單裡，選單關閉後焦點回到「更多」按鈕
      const opener = more;
      assert(await opener.evaluate(el => el === document.activeElement), 'Closing About should return focus to its opener');
      if (!mobile) {
        let fail = true;
        let intro = '重試後的資料說明';
        await page.route('**/about.json', async route => {
          if (fail) await route.fulfill({ status: 503, body: '' });
          else {
            const response = await route.fetch();
            const data = await response.json();
            data.intro = intro;
            await route.fulfill({ response, json: data });
          }
        });
        await more.click();
        await about.click();
        await dialog.getByRole('alert').waitFor();
        assert(await versionLabel.isVisible(), 'Version remains visible if the notices cannot load');
        fail = false;
        await dialog.getByRole('button', { name: '重試' }).click();
        await dialog.getByText(intro, { exact: true }).waitFor();
        await dialog.getByRole('button', { name: '關閉' }).click();
        intro = '更新後的資料說明';
        await more.click();
        await about.click();
        await dialog.getByText(intro, { exact: true }).waitFor();
      }
      assert(pageErrors.length === 0, `${width}px About page errors: ${pageErrors.join(', ')}`);
    } finally {
      await context.close();
    }
  }
  console.log(`PASS 17: About shows ${version} and stays usable at 1440px, 320px and 390px`);
}

(async () => {
  const { chromium } = loadPlaywright();
  const aboutOnly = process.env.EXITPULSE_ABOUT_ONLY === '1';
  const targetUrl = process.env.EXITPULSE_BASE_URL || (aboutOnly ? undefined : 'http://127.0.0.1:4200');
  const local = targetUrl ? null : await startStaticWithProxy();
  const baseUrl = targetUrl || local.baseUrl;
  console.log('ExitPulse E2E smoking:', baseUrl);

  const launchOpts = {
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader'],
  };
  if (process.env.PLAYWRIGHT_CHROME_EXE && fs.existsSync(process.env.PLAYWRIGHT_CHROME_EXE)) {
    launchOpts.executablePath = process.env.PLAYWRIGHT_CHROME_EXE;
  }

  const browser = await chromium.launch(launchOpts);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', m => { if (m.type() === 'error' || m.text().includes('NG0956')) consoleErrors.push(`${m.location().url} ${m.text()}`); });
  page.on('pageerror', e => pageErrors.push(String(e)));

  try {
    if (aboutOnly) {
      await verifyAbout(browser, baseUrl);
      return;
    }
    // --- 1. FirstQuery keyboard selection (ArrowDown, Escape, Enter) & station code BL12 ---
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const fqInput = page.locator('#first-query-station');
    await fqInput.waitFor({ state: 'visible', timeout: 15000 });
    assert(await page.evaluate(() => typeof window.ng?.getComponent === 'function'),
      'Full acceptance needs the Angular development server. Set EXITPULSE_ABOUT_ONLY=1 to check a production build.');
    await page.waitForTimeout(800);

    await fqInput.fill('南港');
    await page.locator('#first-query-matches button').first().waitFor({ state: 'visible', timeout: 5000 });
    assert((await page.locator('#first-query-matches button').count()) >= 2, 'Expected >=2 matches for 南港');
    assert(await page.locator('#fq-opt-0').evaluate(el => el.classList.contains('active')), 'First option should start active');

    await fqInput.press('ArrowDown');
    await page.locator('#fq-opt-1.active').waitFor({ state: 'visible', timeout: 3000 });
    const secondText = (await page.locator('#fq-opt-1 .first-query-station-name').innerText()).trim();

    await fqInput.press('Escape');
    await page.waitForTimeout(150);
    assert((await fqInput.inputValue()) === '', 'Escape should clear FirstQuery input');
    assert((await page.locator('#first-query-matches').count()) === 0, 'Matches should close after Escape');

    await fqInput.fill('南港');
    await page.locator('#first-query-matches button').nth(1).waitFor({ state: 'visible' });
    await fqInput.press('ArrowDown');
    await fqInput.press('Enter');
    await page.locator('app-explore').waitFor({ state: 'visible', timeout: 10000 });
    assert((await page.locator('app-explore .pill').first().locator('.pill-main').innerText()).trim() === secondText, 'ArrowDown+Enter should open highlighted station');
    console.log('PASS 1a: FirstQuery keyboard selection');

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await fqInput.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);
    await fqInput.fill('BL12');
    await page.locator('#first-query-matches button').first().waitFor({ state: 'visible', timeout: 5000 });
    await fqInput.press('Enter');
    await page.locator('app-explore').waitFor({ state: 'visible', timeout: 10000 });
    assert((await page.locator('app-explore .pill').first().locator('.pill-main').innerText()).trim() === '台北車站', 'BL12+Enter should open 台北車站');
    console.log('PASS 1b: FirstQuery station code resolution');

    // --- 2. Station mode: '/' search, R10/BL18 switch, peer auto-close, card export & StationPreview ---
    await page.locator('.panel-body').click({ position: { x: 10, y: 10 } });
    await page.keyboard.press('/');
    const searchSelector = '#editor-station input[type="search"]';
    await page.locator(searchSelector).waitFor({ state: 'visible', timeout: 5000 });
    assert(await page.evaluate(() => document.activeElement?.closest('#editor-station') !== null && document.activeElement?.tagName === 'INPUT'), '/ should focus station search');

    await page.locator(searchSelector).fill('BL18');
    await page.locator(searchSelector).press('Enter');
    await page.waitForTimeout(400);
    assert((await page.locator('app-explore .pill').first().locator('.pill-main').innerText()).trim() === '市政府', 'BL18+Enter -> 市政府');

    await page.locator('.panel-body').click({ position: { x: 10, y: 10 } });
    await page.keyboard.press('/');
    await page.locator(searchSelector).waitFor({ state: 'visible', timeout: 5000 });
    await page.locator(searchSelector).fill('R10');
    await page.locator(searchSelector).press('Enter');
    await page.waitForTimeout(400);
    assert((await page.locator('app-explore .pill').first().locator('.pill-main').innerText()).trim() === '台北車站', 'R10+Enter -> 台北車站');

    await page.locator('app-explore .query-item').nth(3).locator('button.pill').click();
    await page.locator('#editor-peer select').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('#editor-peer select').selectOption('市政府');
    await page.waitForTimeout(400);
    assert((await page.locator('#editor-peer').count()) === 0, 'Peer editor should auto-close');
    await page.locator('.peer-card').waitFor({ state: 'visible', timeout: 10000 });

    // Check StationPreview extracted component via Station Info link in TimePlayer & share card button
    await page.locator('app-time-player button.station-info-link').click();
    await page.locator('section.station-preview .station-preview-head h2').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('section.station-preview button[aria-label="關閉車站資訊"]').click();
    await page.waitForFunction(() => document.querySelector('section.station-preview') === null, null, { timeout: 3000 });

    await page.locator('app-explore button.result-tools-toggle').click();
    await page.locator('app-explore .tools button', { hasText: '圖卡' }).waitFor({ state: 'visible', timeout: 3000 });
    console.log('PASS 2: Station / search, peer auto-close, StationPreview & share card CTA');

    // --- 3. TimePlayer keyboard Space/ArrowRight with zero button/map conflict ---
    const startHourlyBtn = page.locator('app-time-player button.start');
    if (await startHourlyBtn.count()) await startHourlyBtn.click();
    await page.locator('app-time-player strong.hour').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(600);

    const hourBefore = (await page.locator('app-time-player strong.hour').innerText()).trim();
    await page.locator('app-explore .headline').first().click({ position: { x: 5, y: 5 } });
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    assert((await page.locator('app-time-player strong.hour').innerText()).trim() !== hourBefore, 'ArrowRight should advance hour');

    const playBtn = page.locator('app-time-player button.play');
    assert((await playBtn.innerText()).includes('播放'));
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    assert((await playBtn.innerText()).includes('暫停'), 'Space should start playback');
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    assert((await playBtn.innerText()).includes('播放'), 'Space should pause playback');

    await page.locator('app-time-player button.all-day').focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    assert((await playBtn.innerText()).includes('播放'), 'Space on button must not trigger TimePlayer');

    await page.locator('app-time-player .quick-hours button').first().click();
    await page.waitForTimeout(200);
    const hourFixed = (await page.locator('app-time-player strong.hour').innerText()).trim();
    await page.locator('.maplibregl-canvas').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    assert((await page.locator('app-time-player strong.hour').innerText()).trim() === hourFixed, 'ArrowRight on map canvas must not advance TimePlayer');
    console.log('PASS 3: TimePlayer Space/ArrowRight zero-conflict');

    // --- 4. Network mode '/' shortcut & coverage tab ---
    await page.locator('.view-tabs button', { hasText: '全線人次' }).click();
    await page.locator('app-explore .list-title h2', { hasText: '各站進出' }).waitFor({ state: 'visible', timeout: 15000 });
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press('/');
    await page.waitForFunction(() => document.activeElement?.tagName === 'INPUT' && document.activeElement?.closest('.tools') !== null, null, { timeout: 3000 });

    await page.locator('app-explore .section-tabs button', { hasText: '紀錄' }).click();
    await page.locator('app-explore-coverage .coverage-summary').waitFor({ state: 'visible', timeout: 10000 });
    console.log('PASS 4: Network / shortcut & ExploreCoverage');

    // --- 5. Pairs mode: auto-query, swap, 3D lowAngle exit, About version ---
    await page.locator('.view-tabs button', { hasText: '兩站比較' }).click();
    await page.waitForTimeout(400);
    const fqCompare = page.locator('button.first-query-compare');
    if (await fqCompare.count()) await fqCompare.click();
    else await page.locator('button.primary', { hasText: '找出變化最大的兩站' }).click();
    await page.locator('.ranking ol li button').first().waitFor({ state: 'visible', timeout: 15000 });

    await page.locator('section.conditions .section-toggle').click();
    await page.locator('#conditions-body').waitFor({ state: 'visible' });
    const oldFirstPair = (await page.locator('.ranking ol li button').first().innerText()).trim();
    await page.locator('#conditions-body .grid select').nth(1).selectOption('16-19');
    await page.waitForFunction(() => {
      const fb = document.querySelector('.panel .radar-feedback')?.textContent || '';
      const loadingBtn = document.querySelector('.panel button.primary');
      return !loadingBtn && !fb.includes('將自動更新');
    }, null, { timeout: 15000 });
    assert(await page.locator('#conditions-body').isVisible(), 'Auto-query must keep conditions open');
    assert((await page.locator('.ranking ol li button').first().innerText()).trim() !== oldFirstPair, 'Ranking should auto-refresh');

    await page.locator('details.direct-pair summary').click();
    const originInput = page.locator('.direct-pair-row input').nth(0);
    const destInput = page.locator('.direct-pair-row input').nth(1);
    const directSubmit = page.locator('button.direct-submit');
    await originInput.fill('台北車');
    await destInput.fill('BL23');
    assert(!(await directSubmit.isDisabled()), 'directSubmit should enable');

    await page.locator('button.pair-swap-btn').click();
    await page.waitForFunction(() => {
      const inputs = document.querySelectorAll('.direct-pair-row input');
      return inputs[0]?.value === 'BL23' && inputs[1]?.value === '台北車';
    }, null, { timeout: 3000 });
    await page.locator('button.pair-swap-btn').click();
    await page.waitForFunction(() => {
      const inputs = document.querySelectorAll('.direct-pair-row input');
      return inputs[0]?.value === '台北車' && inputs[1]?.value === 'BL23';
    }, null, { timeout: 3000 });
    await directSubmit.click();
    await page.locator('app-pair-detail .detail').waitFor({ state: 'visible', timeout: 10000 });

    const pairDetail = page.locator('app-pair-detail');
    const pairNames = await pairDetail.locator('.plate span').allTextContents();
    const periods = await pairDetail.locator('.numbers div > span').allTextContents();
    await pairDetail.locator('details.evidence > summary').click();
    await pairDetail.locator('details.basis > summary').click();
    const basis = await pairDetail.locator('details.basis > dl').innerText();
    for (const label of ['原始人次', '有效天數', '出發總人次']) {
      assert(basis.includes(label), `Pair evidence should show ${label}`);
    }

    const [png] = await Promise.all([
      page.waitForEvent('download'),
      pairDetail.getByRole('button', { name: '存成圖片' }).click(),
    ]);
    const image = await fs.promises.readFile(await png.path());
    assert(image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', 'Pair card should be a real PNG');
    for (const value of [...pairNames, ...periods]) {
      assert(png.suggestedFilename().includes(value.trim()), `Pair card should identify ${value}`);
    }

    await page.locator('button.tower-switch').click();
    const lowAngleBtn = page.locator('button.map-angle');
    await lowAngleBtn.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(800);
    await lowAngleBtn.click();
    await page.waitForFunction(() => document.querySelector('button.map-angle')?.getAttribute('aria-pressed') === 'true', null, { timeout: 3000 });

    await page.locator('.ranking ol li button').nth(2).click();
    await page.waitForFunction(() => document.querySelector('button.map-angle')?.getAttribute('aria-pressed') === 'false', null, { timeout: 4000 });

    await lowAngleBtn.click();
    await page.waitForFunction(() => document.querySelector('button.map-angle')?.getAttribute('aria-pressed') === 'true', null, { timeout: 3000 });
    await page.getByRole('button', { name: '回到全圖', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('button.map-angle')?.getAttribute('aria-pressed') === 'false', null, { timeout: 3000 });

    console.log('PASS 5: Pairs auto-update, manual swap and 3D lowAngle exit');

    // OpenSpec map-workspace: the legend switch must not remove month controls.
    await page.locator('.ranking ol li button').first().click();
    const flowbar = page.locator('.flowbar');
    if (await flowbar.locator('.flow-fold').getAttribute('aria-expanded') === 'false') {
      await flowbar.locator('.flow-fold').click();
    }
    await flowbar.getByRole('button', { name: '去程／回程' }).click();
    await page.waitForFunction(() => {
      const labels = Array.from(document.querySelectorAll('.flowbar .legend li'), item =>
        Array.from(item.childNodes).filter(node => node.nodeType === Node.TEXT_NODE)
          .map(node => node.textContent.trim()).join('').split(' → '));
      if (labels.length !== 2 || labels.some(parts => parts.length !== 2)) return false;
      const [[from, to], [reverseFrom, reverseTo]] = labels;
      return from !== to && from === reverseTo && to === reverseFrom;
    }, null, { timeout: 5000 });
    await flowbar.getByRole('button', { name: '月份輪播' }).click();
    // 人流顯示在桌機是獨立選單，手機併在圖層面板裡
    const legendMenu = (await page.locator('.legend-menu').count()) ? '.legend-menu' : '.layer-menu';
    await page.locator(legendMenu + ' > summary').click();
    const legendGroup = page.locator(legendMenu + ' .layer-legend');
    const humanLegend = legendGroup.getByRole('switch', { name: '人流圖例' });
    if (await humanLegend.isChecked()) {
      await humanLegend.click();
      await page.waitForFunction(menu => [...document.querySelectorAll(menu + ' .layer-legend mat-slide-toggle')]
        .some(toggle => toggle.textContent.trim() === '人流圖例' && toggle.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'false'), legendMenu);
    }
    await page.locator(legendMenu + ' > summary').click();
    const monthButtons = flowbar.locator('button.month-frame');
    assert(await monthButtons.count() === 2, 'Both month controls survive hiding the legend');
    for (const index of [0, 1]) {
      const month = monthButtons.nth(index);
      await month.focus();
      await month.press('Enter');
      await page.waitForFunction(index =>
        document.querySelectorAll('.flowbar button.month-frame')[index]?.getAttribute('aria-pressed') === 'true',
        index, { timeout: 5000 });
      await flowbar.locator('button.pause[aria-label="播放流動動畫"]').waitFor({ state: 'attached', timeout: 5000 });
      assert((await month.locator('b').innerText()).trim().length > 0, 'The month should show daily ridership');
    }

    const resultTools = page.locator('.result-tools-toggle');
    if (await resultTools.getAttribute('aria-expanded') === 'false') await resultTools.click();
    const [csv] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.ranking').getByRole('button', { name: /^匯出這/ }).click(),
    ]);
    const exported = await fs.promises.readFile(await csv.path(), 'utf8');
    const [metadata, table] = exported.split('\r\n\r\n');
    for (const label of ['基準期間', '比較期間', '日型', '進站時段', '有效天數', '統計說明']) {
      assert(metadata.includes(label), `CSV metadata should contain ${label}`);
    }
    const [header, ...dataRows] = table.trimEnd().split('\r\n');
    assert(header.startsWith('起站,迄站,基準每日人次,比較每日人次'), 'CSV should have daily ridership columns');
    assert(dataRows.length > 0 && dataRows.every(row => /^-?\d+(?:\.\d+)?$/.test(row.split(',')[2])),
      'Daily ridership cells should contain bare numbers');
    console.log('PASS 6: Pair evidence, PNG and CSV downloads, direction and month controls');

    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
    });
    try {
      const mobile = await mobileContext.newPage();
      const shared = new URL(page.url());
      assert(shared.searchParams.has('p'), 'The selected pair should be present in the shared URL');
      await mobile.goto(shared.href, { waitUntil: 'domcontentloaded' });
      const restoredPair = mobile.locator('main[data-mobile-page="detail"] app-pair-detail');
      await restoredPair.locator('.plate span').first().waitFor({ timeout: 12000 });
      const restoredNames = (await restoredPair.locator('.plate span').allTextContents()).map(name => name.trim());
      assert(restoredNames.join('>') === shared.searchParams.get('p'), 'The shared URL should restore the selected pair');
      await mobile.locator('button.mobile-map-link').click();
      await mobile.locator('main[data-mobile-page="map"] canvas.maplibregl-canvas').waitFor({ timeout: 12000 });
      const mobileFlowbar = mobile.locator('.flowbar');
      if (await mobileFlowbar.locator('.flow-fold').getAttribute('aria-expanded') === 'false') {
        await mobileFlowbar.locator('.flow-fold').click();
      }
      await mobileFlowbar.getByRole('button', { name: '月份輪播' }).click();
      await mobileFlowbar.locator('button.month-frame').first().waitFor();
      assert(await mobileFlowbar.locator('button.pause').count() === 0, 'Reduced motion should omit animation control');
      assert(await mobileFlowbar.locator('button.month-frame b').count() === 2, 'Reduced motion should preserve both daily readings');
      console.log('PASS 7: Mobile analysis returns to map with reduced-motion data and controls');
    } finally {
      await mobileContext.close();
    }

    assert(consoleErrors.length === 0, `Console errors: ${JSON.stringify(consoleErrors)}`);
    assert(pageErrors.length === 0, `Page errors: ${JSON.stringify(pageErrors)}`);
    await verifyLocalAcceptance(browser, context, page, baseUrl);
    await verifyAbout(browser, baseUrl);
    console.log('ALL_E2E_SMOKE_PASSED (0 console/page errors on the standard desktop page)');
  } finally {
    await browser.close();
    local?.proxyAgent.destroy();
    local?.server.closeAllConnections?.();
    local?.server.close();
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
