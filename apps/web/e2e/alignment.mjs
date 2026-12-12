// 對應 map-workspace「介面對齊一致並容納放大文字」：地圖浮動元件外緣、面板區塊邊界、並排格子內距與清單表頭對齊。
// 用法：EXITPULSE_BASE_URL=http://127.0.0.1:4201 node e2e/alignment.mjs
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
  { name: '375', width: 375, height: 667, mobile: true },
  { name: '402', width: 402, height: 874, mobile: true },
  { name: '402 橫向', width: 874, height: 402, mobile: true },
  { name: '768', width: 768, height: 1024 },
  { name: '1280', width: 1280, height: 800 },
  { name: '1440', width: 1440, height: 900 },
];

const check = () => {
  const out = [];
  const vis = e => {
    const s = getComputedStyle(e), r = e.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1 && s.clipPath !== 'inset(50%)' && !e.closest('[inert], [aria-hidden="true"]');
  };
  const name = e => (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/)[0] : e.tagName.toLowerCase());
  const textRect = e => {
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT, { acceptNode: n => n.textContent.trim() && vis(n.parentElement) ? 1 : 3 });
    const n = w.nextNode(); if (!n) return null;
    const rg = document.createRange(); rg.selectNodeContents(n); return rg.getBoundingClientRect();
  };
  const W = innerWidth;

  // 1. 地圖浮動元件：靠同一側視窗邊緣的元件距離相同
  const floating = ['.map-tools', '.map-only-toggle', '.tools-toggle', '.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group', '.workspace:not([data-mobile-page]) .panel', 'app-first-query']
    .flatMap(sel => [...document.querySelectorAll(sel)]).filter(vis)
    .filter(e => ['absolute', 'fixed'].includes(getComputedStyle(e).position) || e.closest('.maplibregl-ctrl-bottom-right'));
  // 只比對元件靠攏的那一側。工具列與「只看地圖」並排成一組靠右，量整組的外框，不單看工具列的左緣
  const toggle = floating.find(e => e.matches('.map-only-toggle'));
  const gaps = floating.map(e => {
    const r = e.getBoundingClientRect(), t = e.matches('.map-tools') && toggle?.getBoundingClientRect();
    const right = t && Math.abs(t.top - r.top) < 8 ? Math.max(r.right, t.right) : r.right;
    return [name(e), Math.round(r.left), Math.round(W - right)];
  });
  const right = gaps.filter(([, l, r]) => r < 48 && r <= l).map(([n, , r]) => [n, r]);
  const left = gaps.filter(([, l, r]) => l < 48 && l <= r).map(([n, l]) => [n, l]);
  for (const [side, list] of [['右', right], ['左', left]]) {
    if (new Set(list.map(([, d]) => d)).size > 1 && Math.max(...list.map(([, d]) => d)) - Math.min(...list.map(([, d]) => d)) > 1)
      out.push(`地圖浮動元件${side}緣不一致：${list.map(([n, d]) => `${n} ${d}px`).join('、')}`);
  }

  // 2. 清單表頭：第一欄標題與內容欄起點對齊，最後一欄標題與數值右緣對齊
  for (const head of [...document.querySelectorAll('.list-head')].filter(vis)) {
    let list = head.nextElementSibling;
    while (list && !(list.matches('ol') || list.querySelector('ol'))) list = list.nextElementSibling;
    list = list && (list.matches('ol') ? list : list.querySelector('ol'));
    const row = list && [...list.querySelectorAll(':scope > li > button')].find(vis);
    if (!row) continue;
    const cells = [...row.children].filter(vis);
    const rank = cells.findIndex(c => c.classList.contains('rank'));
    const first = cells[rank + 1], last = cells[cells.length - 1];
    const label = head.firstElementChild, sort = head.lastElementChild;
    const lt = textRect(label);
    if (first && lt && Math.abs(lt.left - first.getBoundingClientRect().left) > 2)
      out.push(`清單表頭「${label.textContent.trim()}」與內容欄差 ${Math.round(lt.left - first.getBoundingClientRect().left)}px`);
    if (last && sort !== label && Math.abs(sort.getBoundingClientRect().right - last.getBoundingClientRect().right) > 2)
      out.push(`清單表頭「${sort.textContent.trim()}」右緣與數值差 ${Math.round(sort.getBoundingClientRect().right - last.getBoundingClientRect().right)}px`);
  }

  // 3. 同一列並排、同類的卡片或格子，文字起點相對外框一致
  for (const parent of document.querySelectorAll('body *')) {
    const kids = [...parent.children].filter(vis);
    if (kids.length < 2) continue;
    const boxed = kids.filter(k => { const s = getComputedStyle(k); return s.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(s.borderLeftWidth) > 0; });
    const groups = new Map();
    for (const k of kids) {
      const key = `${k.tagName}${Math.round(k.getBoundingClientRect().top)}`;
      groups.set(key, [...(groups.get(key) || []), k]);
    }
    for (const g of groups.values()) {
      if (g.length < 2 || !g.some(k => boxed.includes(k)) || g.some(k => k.matches('button, a, summary, input, li, .segmented, [role="group"]'))) continue;
      const insets = g.map(k => { const t = textRect(k); return t && Math.round(t.left - k.getBoundingClientRect().left); }).filter(v => v != null);
      if (insets.length > 1 && Math.max(...insets) - Math.min(...insets) > 1)
        out.push(`並排格子內距不一致：${name(parent)} 內文字起點 ${insets.join('／')}px`);
    }
  }
  return [...new Set(out)];
};

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE || undefined });
const problems = new Map();
for (const size of sizes) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: !!size.mobile, isMobile: !!size.mobile, locale: 'zh-TW' });
  for (const state of states) {
    if (state.mobileOnly && !size.mobile) continue;
    const page = await context.newPage();
    await page.goto(base + state.path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    if (state.run) await state.run(page);
    for (const f of await page.evaluate(check)) {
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
console.log('PASS alignment at every page and size');
