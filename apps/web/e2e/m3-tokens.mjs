// 對應 map-workspace「互動目標與形狀字級符合 M3 刻度」：互動目標尺寸、圓角刻度、字體角色（字級、字重、行高）。
// 用法：EXITPULSE_BASE_URL=http://127.0.0.1:4201 node e2e/m3-tokens.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL || 'http://127.0.0.1:4200';

const pair = '/?p=' + encodeURIComponent('台北車站>西門');
const station = '/?v=station&st=' + encodeURIComponent('台北車站');
const tab = async (page, name) => { await page.getByRole('button', { name }).first().click(); await page.waitForTimeout(500); };
const states = [
  { label: '首頁', path: '/' },
  { label: '兩站', path: pair },
  { label: '單站', path: station },
  { label: '全線', path: '/?v=network' },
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
  { label: '單站分析頁', path: station, mobileOnly: true, run: p => tab(p, '分析') },
  { label: '全線分析頁', path: '/?v=network', mobileOnly: true, run: p => tab(p, '分析') },
  { label: '圖層選單', path: '/', run: async p => { await p.locator('.map-tools > details.layer-menu > summary').click(); await p.waitForTimeout(400); } },
  { label: '更多選單', path: '/', run: async p => { await p.locator('.map-tools > details.more-menu > summary').click(); await p.waitForTimeout(400); } },
];
const sizes = [
  { name: '402', width: 402, height: 874, mobile: true },
  { name: '402 橫向', width: 874, height: 402, mobile: true },
  { name: '1280', width: 1280, height: 800 },
  { name: '1440', width: 1440, height: 900 },
];

const check = (mobile) => {
  // M3 圓角十階（px），全圓另判；資料記號的 2px 不屬介面元件
  const radii = [0, 4, 8, 12, 16, 20, 28, 32, 48];
  // 字級 → [M3 角色行高, 允許字重]；內文可用繁中 1.6 行高
  const scale = { 11: [16, [500, 700]], 12: [16, [400, 500, 700]], 14: [20, [400, 500, 700]], 16: [24, [400, 500, 700]], 22: [28, [400, 500]], 24: [32, [400, 500]], 32: [40, [400, 500]], 36: [44, [400, 500]], 57: [64, [400, 500]] };
  const target = mobile ? 48 : 40;
  const name = e => (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/)[0] : e.tagName.toLowerCase());
  const out = new Set();
  for (const e of document.querySelectorAll('body *')) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect();
    if (s.display === 'none' || s.visibility === 'hidden' || r.width < 2 || r.height < 2 || e.closest('svg, [inert], .maplibregl-ctrl-attrib, .wordmark')) continue;
    if (s.clipPath === 'inset(50%)') continue;
    const rad = parseFloat(s.borderTopLeftRadius);
    if (rad > 2 && rad < Math.min(r.width, r.height) / 2 - 0.5 && !radii.some(v => Math.abs(v - rad) < 0.5)) out.add(`圓角 ${name(e)} ${s.borderTopLeftRadius}`);
    // Material switch 本體 52×32，另有 48px 觸控目標元素
    const hit = e.matches('.mdc-switch') ? e.querySelector('.mat-mdc-slide-toggle-touch-target')?.getBoundingClientRect() ?? r : r;
    if (e.matches('button, a[href], summary, input, select, [role=button], [role=switch]') && !e.closest('p, li > span, .maplibregl-ctrl-attrib') && (Math.max(r.width, hit.width) < target - 0.5 || Math.max(r.height, hit.height) < target - 0.5))
      out.add(`互動目標 ${name(e)} ${Math.round(r.width)}×${Math.round(r.height)}（需 ${target}）`);
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const fs = Math.round(parseFloat(s.fontSize)), fw = +s.fontWeight, row = scale[fs];
    if (!row) { out.add(`字級 ${name(e)} ${fs}px`); continue; }
    if (!row[1].includes(fw)) out.add(`字重 ${name(e)} ${fs}px/${fw}`);
    const lh = parseFloat(s.lineHeight);
    if (Number.isNaN(lh) || (Math.abs(lh - row[0]) > 0.6 && Math.abs(lh / fs - 1.6) > 0.02)) out.add(`行高 ${name(e)} ${fs}px/${s.lineHeight}`);
  }
  return [...out];
};

const problems = new Map();
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE || undefined });
for (const size of sizes) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: !!size.mobile, isMobile: !!size.mobile, locale: 'zh-TW' });
  for (const state of states) {
    if (state.mobileOnly && !size.mobile) continue;
    const page = await context.newPage();
    await page.goto(base + state.path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    if (state.run) await state.run(page);
    for (const f of await page.evaluate(check, !!size.mobile)) {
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
console.log('PASS M3 tokens at every page and size');
