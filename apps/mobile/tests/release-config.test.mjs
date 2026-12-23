import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const MOBILE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = path.resolve(MOBILE_ROOT, "../..");

test("app.json에 스토어 출시용 이름, 아이콘, 스플래시, 번들 ID, 암호화 면제 설정이 갖춰져 있어요", () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE_ROOT, "app.json"), "utf8"));
  const expo = appJson.expo;

  assert.equal(expo.name, "Planny");
  assert.equal(expo.slug, "planny");
  assert.ok(expo.ios?.bundleIdentifier, "iOS bundleIdentifier가 있어야 해요");
  assert.equal(expo.ios?.infoPlist?.ITSAppUsesNonExemptEncryption, false);
  assert.ok(expo.android?.package, "Android package가 있어야 해요");

  // 아이콘·적응형 아이콘·스플래시 파일이 실제로 존재하는지 확인
  assert.ok(fs.existsSync(path.join(MOBILE_ROOT, expo.icon)));
  assert.ok(fs.existsSync(path.join(MOBILE_ROOT, expo.android.adaptiveIcon.foregroundImage)));

  const splashPlugin = expo.plugins.find(
    (entry) => Array.isArray(entry) && entry[0] === "expo-splash-screen",
  );
  assert.ok(splashPlugin, "expo-splash-screen 플러그인 설정이 있어야 해요");
  assert.ok(fs.existsSync(path.join(MOBILE_ROOT, splashPlugin[1].image)));
});

test("eas.json에 내부 테스트(TestFlight · Google Play internal) 빌드·제출 프로필이 있고 비밀키가 들어있지 않아요", () => {
  const raw = fs.readFileSync(path.join(MOBILE_ROOT, "eas.json"), "utf8");
  const eas = JSON.parse(raw);

  assert.equal(eas.cli?.appVersionSource, "remote");
  assert.ok(eas.build?.development?.developmentClient === true);
  assert.equal(eas.build?.preview?.android?.buildType, "apk");
  assert.equal(eas.build?.production?.autoIncrement, true);
  assert.equal(eas.build?.production?.ios?.distribution, "store");
  assert.equal(eas.build?.production?.android?.buildType, "app-bundle");
  assert.equal(eas.submit?.production?.android?.track, "internal");

  // 저장소에 서명 키나 서비스 계정 경로·비밀값이 하드코딩되지 않았는지 확인
  assert.doesNotMatch(raw, /BEGIN PRIVATE KEY|serviceAccountKeyPath|ascApiKeyPath/i);
});

test("apps/mobile/.gitignore가 서명 키와 서비스 계정 JSON, 로컬 환경 파일을 차단해요", () => {
  const gitignore = fs.readFileSync(path.join(MOBILE_ROOT, ".gitignore"), "utf8");
  for (const pattern of [
    /^\*\.jks$/m,
    /^\*\.keystore$/m,
    /^\*\.p8$/m,
    /^\*\.p12$/m,
    /^\*\.key$/m,
    /^\*\.mobileprovision$/m,
    /^google-service-account\*\.json$/m,
    /^\.env\*$/m,
    /^!\.env\.example$/m,
  ]) {
    assert.match(gitignore, pattern);
  }
});

test("개인정보 처리방침 페이지(/privacy)가 수집 항목, AI 전송 범위, 계정 탈퇴 안내를 모두 포함해요", () => {
  const privacySource = fs.readFileSync(
    path.join(REPO_ROOT, "src/app/privacy/page.tsx"),
    "utf8",
  );
  assert.match(privacySource, /개인정보 처리방침/);
  assert.match(privacySource, /수집하는 정보/);
  assert.match(privacySource, /AI 예측/);
  assert.match(privacySource, /계정 탈퇴/);
});
