import assert from "node:assert/strict";
import test from "node:test";
import { CROSS_SITE_BODY, isAllowedWriteRequest, type SameOriginInput } from "../../src/lib/api/same-origin";

function req(overrides: Partial<SameOriginInput>): SameOriginInput {
  return {
    method: "POST",
    secFetchSite: null,
    origin: null,
    host: "planny.test",
    forwardedHost: null,
    ...overrides,
  };
}

test("GET, HEAD, OPTIONS는 교차 사이트여도 검사하지 않아요", () => {
  for (const method of ["GET", "HEAD", "OPTIONS"]) {
    assert.equal(isAllowedWriteRequest(req({ method, secFetchSite: "cross-site" })), true);
  }
});

test("Sec-Fetch-Site가 same-origin이면 통과해요", () => {
  assert.equal(isAllowedWriteRequest(req({ secFetchSite: "same-origin" })), true);
});

test("Sec-Fetch-Site가 none, same-site, cross-site이면 쓰기 요청을 거절해요", () => {
  for (const value of ["none", "same-site", "cross-site"]) {
    assert.equal(isAllowedWriteRequest(req({ secFetchSite: value })), false, value);
  }
});

test("Sec-Fetch-Site가 있으면 Origin이 같아도 Sec-Fetch-Site를 따라요", () => {
  assert.equal(
    isAllowedWriteRequest(req({ secFetchSite: "cross-site", origin: "https://planny.test" })),
    false,
  );
});

test("Sec-Fetch-Site가 없고 Origin host가 요청 Host와 같으면 통과해요", () => {
  assert.equal(isAllowedWriteRequest(req({ origin: "https://planny.test" })), true);
});

test("Origin host가 다르면 거절해요", () => {
  assert.equal(isAllowedWriteRequest(req({ origin: "https://evil.test" })), false);
});

test("Origin 비교는 포트까지 맞아야 해요", () => {
  assert.equal(isAllowedWriteRequest(req({ host: "localhost:3000", origin: "http://localhost:3000" })), true);
  assert.equal(isAllowedWriteRequest(req({ host: "localhost:3000", origin: "http://localhost:4000" })), false);
  assert.equal(isAllowedWriteRequest(req({ host: "localhost:3000", origin: "http://localhost" })), false);
});

test("기본 포트는 생략해도 같은 출처로 봐요", () => {
  assert.equal(isAllowedWriteRequest(req({ host: "planny.test:443", origin: "https://planny.test" })), true);
  assert.equal(isAllowedWriteRequest(req({ host: "planny.test:80", origin: "http://planny.test" })), true);
  assert.equal(isAllowedWriteRequest(req({ host: "planny.test:80", origin: "https://planny.test" })), false);
});

test("host 대소문자는 구분하지 않아요", () => {
  assert.equal(isAllowedWriteRequest(req({ host: "Planny.Test", origin: "https://PLANNY.test" })), true);
});

test("Origin이 null이면 거절해요", () => {
  assert.equal(isAllowedWriteRequest(req({ origin: "null" })), false);
});

test("Origin을 해석할 수 없거나 http, https가 아니면 거절해요", () => {
  assert.equal(isAllowedWriteRequest(req({ origin: "not a url" })), false);
  assert.equal(isAllowedWriteRequest(req({ origin: "file://planny.test" })), false);
  assert.equal(isAllowedWriteRequest(req({ origin: "" })), false);
});

test("프록시 뒤에서는 X-Forwarded-Host와 비교해요", () => {
  const base = { host: "internal:3000", forwardedHost: "planny.test" };
  assert.equal(isAllowedWriteRequest(req({ ...base, origin: "https://planny.test" })), true);
  assert.equal(isAllowedWriteRequest(req({ ...base, origin: "http://internal:3000" })), false);
});

test("X-Forwarded-Host가 여러 개면 첫 값을 써요", () => {
  assert.equal(
    isAllowedWriteRequest(req({ host: "internal", forwardedHost: "planny.test, proxy.internal", origin: "https://planny.test" })),
    true,
  );
});

test("요청 host를 알 수 없으면 Origin이 있어도 거절해요", () => {
  assert.equal(isAllowedWriteRequest(req({ host: null, origin: "https://planny.test" })), false);
});

test("Sec-Fetch-Site와 Origin이 모두 없는 비브라우저 요청은 통과해요", () => {
  assert.equal(isAllowedWriteRequest(req({})), true);
});

test("PUT, PATCH, DELETE도 쓰기 요청으로 검사해요", () => {
  for (const method of ["PUT", "PATCH", "DELETE", "post"]) {
    assert.equal(isAllowedWriteRequest(req({ method, secFetchSite: "cross-site" })), false, method);
  }
});

test("거절 응답 본문에 code, error, detail이 모두 있어요", () => {
  assert.equal(CROSS_SITE_BODY.code, "CROSS_SITE_REQUEST");
  assert.ok(CROSS_SITE_BODY.error.length > 0);
  assert.ok(CROSS_SITE_BODY.detail.length > 0);
});
