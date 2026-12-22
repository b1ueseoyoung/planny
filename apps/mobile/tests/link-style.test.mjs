// expo-router의 <Link asChild>는 자식의 style이 배열이면 개발 모드에서 오류를 내고, 배포 빌드에서는 스타일을 잃는다.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ARRAY_STYLE_IN_LINK = /<Link\b[^>]*\basChild\b[^>]*>\s*<\w+[^>]*?\bstyle=\{\s*\[/;

test("Link asChild 바로 아래 요소에는 배열 style을 그대로 넘기지 않아요", () => {
  const files = ["app", "src"].flatMap((dir) =>
    readdirSync(`${root}${dir}`, { recursive: true })
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => `${dir}/${name}`),
  );
  assert.ok(files.length > 0);
  const wrong = files.filter((file) => ARRAY_STYLE_IN_LINK.test(readFileSync(`${root}${file}`, "utf8")));
  assert.deepEqual(wrong, [], "StyleSheet.flatten으로 합쳐서 넘겨 주세요");
});
