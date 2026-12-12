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
  await seen(phone, 'transform');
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
