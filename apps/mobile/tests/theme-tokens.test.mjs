// apps/mobile/src/theme/colors.ts와 웹 src/app/globals.css의 색상 토큰 이름·값이 1:1로 일치하는지 검증한다.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DARK_COLORS, LIGHT_COLORS } from "../src/theme/colors.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const globalsCssPath = path.resolve(__dirname, "../../../src/app/globals.css");

function extractCssTokens(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blockMatch = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`).exec(css);
  assert.ok(blockMatch, `${selector} 블록을 globals.css에서 찾지 못했어요.`);
  const tokens = {};
  for (const match of blockMatch[1].matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

test("모바일 다크·라이트 색상 토큰이 웹 globals.css와 이름과 값 모두 일치해요", () => {
  const css = fs.readFileSync(globalsCssPath, "utf8");
  const webDark = extractCssTokens(css, ":root");
  const webLight = extractCssTokens(css, ':root[data-theme="light"]');

  assert.deepEqual(DARK_COLORS, webDark);
  assert.deepEqual(LIGHT_COLORS, webLight);
});
