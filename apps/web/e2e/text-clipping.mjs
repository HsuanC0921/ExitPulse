// 檢查各頁面、次級選單、關於、時間軸與兩站詳情在各尺寸與文字放大下，文字是否被截斷、溢出按鈕，或輸入框提示文字放不下。
// 對應 map-workspace「介面對齊一致並容納放大文字」的「放大文字後閱讀與操作」情境。
// 用法：EXITPULSE_BASE_URL=http://127.0.0.1:4201 node e2e/text-clipping.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL || 'http://127.0.0.1:4200';

const pages = [
  ['首頁', '/'],
  ['兩站', '/?p=' + encodeURIComponent('台北車站>西門')],
  ['單站', '/?v=station&st=' + encodeURIComponent('台北車站')],
  ['全線', '/?v=network'],
];
const sizes = [
  { name: '320', width: 320, height: 568, mobile: true },
  { name: '375', width: 375, height: 667, mobile: true },
  { name: '402', width: 402, height: 874, mobile: true },
  { name: '402 橫向', width: 874, height: 402, mobile: true },
  { name: '768', width: 768, height: 1024 },
  { name: '1280', width: 1280, height: 800 },
  { name: '1440', width: 1440, height: 900 },
  { name: '390 文字 200%', width: 390, height: 844, mobile: true, text: 2 },
  { name: '1280 文字 200%', width: 1280, height: 800, text: 2 },
];

// 刻意截斷的地方：條件摘要是單行開關，寬度不夠時用省略號收短，展開條件面板就能看到完整內容
const intended = ['.explore-cond-toggle', '.summary'];

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE || undefined });
const problems = new Map();

const pair = '/?p=' + encodeURIComponent('台北車站>西門');
const station = '/?v=station&st=' + encodeURIComponent('台北車站');
const mobileTab = async (page, name) => { await page.getByRole('button', { name }).first().click(); await page.waitForTimeout(500); };
const menus = ['place-menu', 'collection-menu', 'layer-menu', 'legend-menu', 'more-menu'];
const states = [
  ...pages.map(([label, path]) => ({ label, path })),
  { label: '兩站地圖摘要', path: pair, mobileOnly: true, run: async p => {
    await p.locator('.mobile-map-link').click();
    await p.locator('.mobile-overview:not([hidden])').waitFor();
    await p.waitForTimeout(500);
  } },
  { label: '兩站分析頁', path: pair, mobileOnly: true, run: async p => {
    await p.locator('.mobile-map-link').click();
    await p.locator('.mobile-nav button').filter({ hasText: '分析' }).click();
    await p.locator('.workspace[data-mobile-page=list] .ranking li button').first().waitFor();
  } },
  { label: '單站分析頁', path: station, mobileOnly: true, run: p => mobileTab(p, '分析') },
  { label: '全線分析頁', path: '/?v=network', mobileOnly: true, run: p => mobileTab(p, '分析') },
  { label: '全線條件頁', path: '/?v=network', mobileOnly: true, run: p => mobileTab(p, '條件') },
  { label: '兩站詳情', path: pair, run: async (p, size) => {
    // 等待深連結解析完畢，避免在站對載入途中切換頁面。
    if (size.mobile) await p.locator('.workspace[data-mobile-page="detail"] .mobile-map-link').waitFor();
    else await p.locator('app-pair-detail .detail').waitFor();
  } },
  { label: '展開時間軸', path: station, run: async p => { await p.locator('app-time-player .start').first().click(); await p.waitForTimeout(600); } },
  ...menus.map(m => ({ label: `選單 ${m}`, path: '/', run: async p => {
    const s = p.locator(`.map-tools > details.${m} > summary`);
    if (m === 'legend-menu' && await p.locator('app-root[data-layout=compact]').count()) return 'skip';
    await s.click(); await p.waitForTimeout(400);
  } })),
  { label: '關於', path: '/', run: async p => {
    await p.locator('.map-tools > details.more-menu > summary').click(); await p.waitForTimeout(300);
    await p.getByRole('button', { name: '關於與授權' }).click(); await p.waitForTimeout(800);
  } },
];

const scanPage = page => page.evaluate((intended) => {
      const out = [];
      const visible = e => {
        const s = getComputedStyle(e), r = e.getBoundingClientRect();
        return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 1 && r.height > 1 && s.clipPath !== 'inset(50%)' && !e.closest('[inert], [aria-hidden="true"]');
      };
      const name = e => (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      const skip = e => intended.some(sel => e.closest(sel));
      for (const e of document.querySelectorAll('body *')) {
        if (!visible(e) || skip(e) || e.closest('.maplibregl-map canvas, svg')) continue;
        const hasText = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
        if (!hasText) continue;
        const s = getComputedStyle(e);
        if (s.webkitLineClamp && s.webkitLineClamp !== 'none') continue;
        const clipsX = s.overflowX !== 'visible';
        if (e.scrollWidth > e.clientWidth + 1 && clipsX) out.push(`截斷：${name(e)}`);
        // 文字超出所在按鈕：按鈕本身不裁切時，文字會壓到旁邊的元素
        const btn = e.closest('button, a, summary, [role="button"]');
        if (btn && btn !== e) {
          const b = btn.getBoundingClientRect(), r = e.getBoundingClientRect();
          if (r.left < b.left - 1 || r.right > b.right + 1 || r.bottom > b.bottom + 1) out.push(`溢出按鈕：${name(btn)}`);
        } else if (btn === e && !clipsX && e.scrollWidth > e.clientWidth + 1) out.push(`溢出按鈕：${name(e)}`);
      }
      const canvas = document.createElement('canvas').getContext('2d');
      for (const i of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
        if (!visible(i) || i.value) continue;
        const s = getComputedStyle(i);
        canvas.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        const inner = i.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
        if (canvas.measureText(i.placeholder).width > inner) out.push(`提示文字放不下：${i.placeholder}`);
      }
      return [...new Set(out)];
}, intended);

for (const size of sizes) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    hasTouch: !!size.mobile, isMobile: !!size.mobile, locale: 'zh-TW',
  });
  for (const state of states) {
    if (state.mobileOnly && !size.mobile) continue;
    const page = await context.newPage();
    await page.goto(base + state.path, { waitUntil: 'networkidle' });
    if (size.text) await page.addStyleTag({ content: `html { font-size: ${size.text * 100}% !important; }` });
    await page.waitForTimeout(600);
    if (state.run && (await state.run(page, size)) === 'skip') { await page.close(); continue; }
    for (const f of await scanPage(page)) {
      const key = `${state.label}｜${f}`;
      problems.set(key, [...(problems.get(key) || []), size.name]);
    }
    await page.close();
  }
  await context.close();
}
await browser.close();

for (const [key, where] of problems) console.log(`FAIL ${key}（${where.join('、')}）`);
if (problems.size) process.exit(1);
console.log('PASS text fits at every page and size');
