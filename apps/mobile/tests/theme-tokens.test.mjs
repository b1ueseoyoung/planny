// 앱 색 토큰은 이름을 웹 globals.css와 맞추고(화면 코드를 서로 옮길 수 있게), 값은 앱 디자인을 따른다.
// 값이 웹과 달라진 대신 글자가 바탕에서 읽히는지 대비로 검사한다.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DARK_COLORS, LIGHT_COLORS } from "../src/theme/colors.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const globalsCssPath = path.resolve(__dirname, "../../../src/app/globals.css");

function extractCssTokenNames(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blockMatch = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`).exec(css);
  assert.ok(blockMatch, `${selector} 블록을 globals.css에서 찾지 못했어요.`);
  return [...blockMatch[1].matchAll(/--([a-z0-9-]+)\s*:/g)].map((match) => match[1]).sort();
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("모바일 색상 토큰의 이름이 웹 globals.css와 모두 같아요", () => {
  const css = fs.readFileSync(globalsCssPath, "utf8");
  assert.deepEqual(Object.keys(DARK_COLORS).sort(), extractCssTokenNames(css, ":root"));
  assert.deepEqual(Object.keys(LIGHT_COLORS).sort(), extractCssTokenNames(css, ':root[data-theme="light"]'));
});

for (const [name, colors] of [
  ["다크", DARK_COLORS],
  ["라이트", LIGHT_COLORS],
]) {
  test(`${name}: 글자색은 놓이는 바탕 어디서나 4.5:1 이상으로 읽혀요`, () => {
    const low = [];
    const check = (text, background) => {
      const ratio = contrast(colors[text], colors[background]);
      if (ratio < 4.5) low.push(`${text} / ${background} ${ratio.toFixed(2)}`);
    };
    for (const text of ["ink", "ink-2", "muted", "primary", "ai", "flame-text", "good", "warning", "critical"]) {
      for (const background of ["page", "surface", "surface-2"]) check(text, background);
    }
    check("on-primary", "primary-fill");
    check("on-accent", "flame");
    check("primary", "primary-soft");
    assert.deepEqual(low, []);
  });
}
