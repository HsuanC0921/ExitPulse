// 統一設計標準：元件樣式的顏色與圓角只能取自設計 token（var(--…)），數值只寫在 token 定義裡。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const appDir = join(import.meta.dirname);
const files = [...readdirSync(appDir).filter(f => f.endsWith('.css')).map(f => join(appDir, f)), join(appDir, '..', 'styles.css')];

// 去掉註解後，逐一取出「屬性: 值」宣告；token 定義（--name: 值）本身允許寫數值
function declarations(file: string) {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/(?<=[{;\s])([a-z-]+)\s*:\s*([^;{}]+)/g)]
    .map(([, prop, value]) => ({ prop, value: value.trim() }))
    .filter(d => !d.prop.startsWith('--'));
}

test('顏色只從 token 取值', () => {
  const raw = /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/i;
  const found = files.flatMap(f => declarations(f)
    // 遮罩只用黑色表示透明度，不是畫面上的顏色
    .filter(d => !d.prop.includes('mask') && raw.test(d.value.replace(/var\(--[a-z0-9-]+,[^)]*\)/g, '')))
    .map(d => `${f.split(/[\\/]/).pop()}: ${d.prop}: ${d.value.slice(0, 60)}`));
  assert.deepEqual(found, []);
});

test('圓角只從 token 取值', () => {
  const found = files.flatMap(f => declarations(f)
    .filter(d => /^border(-[a-z]+)*-radius$/.test(d.prop))
    .filter(d => d.value.replace(/var\(--[a-z0-9-]+\)/g, '').replace(/!important|\b0\b|calc\(|[\s()+\-*/]|inherit/g, '') !== '')
    .map(d => `${f.split(/[\\/]/).pop()}: ${d.prop}: ${d.value}`));
  assert.deepEqual(found, []);
});

// 字體角色：字級、字重、行高、字距都只從 M3 字體 token 取值；字標（brand.css）是 logo，不在此限
const typeFiles = files.filter(f => !f.endsWith('brand.css'));
const typeRules: Record<string, RegExp> = {
  'font-size': /^(var\(--(fs|type)-[a-z0-9-]+\)|inherit|min\((1em|var\(--[a-z0-9-]+\)), \d+cqi\))( !important)?$/,
  'font-weight': /^(var\(--weight-[a-z-]+\)|inherit)( !important)?$/,
  'line-height': /^(var\(--lh-[a-z-]+\)|0|inherit)( !important)?$/,
  'letter-spacing': /^(var\(--track-[a-z-]+\)|0|normal)$/,
};
for (const [prop, allowed] of Object.entries(typeRules)) {
  test(`${prop} 只從 M3 字體 token 取值`, () => {
    const found = typeFiles.flatMap(f => declarations(f)
      .filter(d => d.prop === prop && !allowed.test(d.value))
      .map(d => `${f.split(/[\\/]/).pop()}: ${prop}: ${d.value}`));
    assert.deepEqual(found, []);
  });
}

// 間距：M3 以 8dp 為基準、可延伸到 0.25 倍（2px 一階），最大 72px
test('間距落在 M3 間距刻度', () => {
  const found = files.flatMap(f => declarations(f)
    .filter(d => /^(padding|margin|gap|row-gap|column-gap)(-[a-z-]+)?$/.test(d.prop))
    .filter(d => [...d.value.replace(/(calc|max|min|clamp)\([^)]*\)/g, '').matchAll(/(?<![\w.(+*/-])-?(\d+(?:\.\d+)?)px/g)]
      .some(([, v]) => Number(v) % 2 !== 0 || Number(v) > 72))
    .map(d => `${f.split(/[\\/]/).pop()}: ${d.prop}: ${d.value}`));
  assert.deepEqual(found, []);
});
