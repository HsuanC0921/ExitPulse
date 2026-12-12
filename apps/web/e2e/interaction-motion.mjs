// Exercise actual transitions and interruption, independently of screenshot settling.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.EXITPULSE_PLAYWRIGHT || 'playwright');
const base = process.env.EXITPULSE_BASE_URL || 'http://127.0.0.1:4200';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXE });
async function open(width) {
  const mobile = width < 600;
  const page = await browser.newPage({ viewport: { width, height: 874 }, isMobile: mobile, hasTouch: mobile,
    reducedMotion: 'no-preference' });
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => {
    window.motionLog = [];
    for (const type of ['animationstart', 'transitionrun']) {
      document.addEventListener(type, event => {
        window.motionLog.push(event.animationName ?? event.propertyName);
      });
    }
  });
  await page.goto(base + (mobile ? '/?v=station&st=西門' : '/'));
  return page;
}
const seen = (page, name) => page.waitForFunction(key => window.motionLog.some(value => value === key || value.endsWith('_' + key)), name);
const noMotion = async page => {
  await page.waitForSelector('html[data-reduced-motion]', { state: 'attached' });
  assert.deepEqual(await page.evaluate(() => document.getAnimations().filter(a =>
    a.id === 'control-position' || a instanceof CSSAnimation || a instanceof CSSTransition
  ).map(a => a.animationName || a.transitionProperty || a.id)), []);
};

try {
  const page = await open(1440);
  const button = page.locator('.first-query-toggle');
  await button.hover();
  const box = await button.boundingBox();
  await page.mouse.down();
  await seen(page, 'scale');
  await seen(page, '--ep-tint');
  assert.deepEqual(await button.boundingBox(), box);
  await page.mouse.up();
  await seen(page, 'rotate');
  await button.focus();
  await page.keyboard.press('Space');
  await page.waitForSelector('.first-query-toggle[aria-expanded=true]');
  assert.ok(await button.evaluate(el => el.matches(':focus-visible')));
  // Sample the browser's interpolated positions, including between frames on slower machines.
  const tabsDesktop = page.locator('.view-tabs');
  await tabsDesktop.locator('button').last().click();
  await page.waitForSelector('.view-tabs button:last-child[aria-pressed=true]');
  await tabsDesktop.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {})));
  });
  const positions = await tabsDesktop.evaluate(async el => {
    el.querySelector('button').click();
    for (let frame = 0; frame < 30; frame++) {
      await new Promise(requestAnimationFrame);
      const slide = el.getAnimations({ subtree: true }).find(a => a.transitionProperty === 'transform');
      if (!slide) continue;
      slide.pause();
      const duration = slide.effect.getTiming().duration;
      const samples = Array.from({ length: 21 }, (_, i) => {
        slide.currentTime = duration * i / 20;
        return new DOMMatrix(getComputedStyle(el, '::before').transform).m41;
      });
      slide.finish();
      return samples;
    }
    throw new Error('Missing view tab transition');
  });
  assert.ok(positions[0] > 0 && Math.abs(positions.at(-1)) < .1);
  assert.ok(positions.every((x, i) => !i || x <= positions[i - 1] + .01), 'Tab marker reversed direction');
  console.log('PASS desktop tab indicator travels directly to its destination');
  await page.goto(base + '/?b=2022-09&c=2026-09&h=7-10&w=0&t=all&m=20&s=share');
  await page.locator('.ranking li button').first().click();
  await page.locator('app-pair-detail .plate').first().waitFor();
  await seen(page, 'card-rise');
  assert.ok(!await page.evaluate(() => window.motionLog.some(name => name.includes('view-transition'))),
    'The panel must not crossfade a snapshot of the map');
  await page.keyboard.press('Escape');
  await page.locator('app-pair-detail .plate').first().waitFor({ state: 'hidden' });
  const more = page.locator('.more-menu > summary');
  await more.click();
  await seen(page, 'surface-pop');
  await page.locator('.map-about-action').click();
  await seen(page, 'about-in');
  await page.keyboard.press('Escape');
  await more.click();
  await page.getByRole('switch', { name: '減少動態效果' }).click();
  await noMotion(page);
  await page.close();
  console.log('PASS desktop press, focus, menu, dialog and in-app reduced motion');

  const phone = await open(402);
  const tabs = phone.locator('.mobile-nav button');
  await tabs.first().waitFor();
  await phone.evaluate(() => { window.motionLog = []; });
  for (const i of [2, 0, 1]) await tabs.nth(i).tap();
  await phone.waitForSelector('main[data-mobile-page="list"]');
  const scales = await tabs.nth(1).evaluate(async button => {
    const marker = button.getAnimations({ subtree: true }).find(a => a.transitionProperty === 'scale');
    if (!marker) throw new Error('Missing mobile navigation indicator');
    marker.pause();
    const duration = marker.effect.getTiming().duration;
    const samples = Array.from({ length: 21 }, (_, i) => {
      marker.currentTime = duration * i / 20;
      return parseFloat(getComputedStyle(button, '::before').scale);
    });
    marker.finish();
    return samples;
  });
  assert.ok(scales.every((x, i) => x <= 1 && (!i || x >= scales[i - 1])), 'Mobile indicator bounced');
  await phone.emulateMedia({ reducedMotion: 'reduce' });
  await noMotion(phone);
  await tabs.first().tap();
  await phone.locator('.camera-toggle').tap();
  await phone.locator('.camera-open .map-fit-btn').waitFor();
  await noMotion(phone);
  await phone.emulateMedia({ reducedMotion: 'no-preference' });
  await phone.waitForSelector('html:not([data-reduced-motion])', { state: 'attached' });
  await phone.locator('.camera-toggle').tap();
  await phone.evaluate(() => { window.motionLog = []; });
  await phone.locator('.camera-toggle').tap();
  await seen(phone, 'content-arrive');
  console.log('PASS mobile tab retargeting, camera controls and live system preference');
} finally {
  await browser.close();
}
