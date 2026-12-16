import assert from "node:assert/strict";
import test from "node:test";
import { buildContentSecurityPolicy, buildSecurityHeaders } from "../../src/lib/security-headers";

function directive(csp: string, name: string): string | undefined {
  return csp.split("; ").find((part) => part === name || part.startsWith(`${name} `));
}

test("프로덕션 CSP에는 unsafe-eval과 ws:가 없어요", () => {
  const csp = buildContentSecurityPolicy(false);
  assert.ok(!csp.includes("unsafe-eval"));
  assert.ok(!csp.includes("ws:"));
  assert.equal(directive(csp, "connect-src"), "connect-src 'self'");
});

test("개발 CSP에는 unsafe-eval과 HMR용 ws:가 있어요", () => {
  const csp = buildContentSecurityPolicy(true);
  assert.ok(directive(csp, "script-src")?.includes("'unsafe-eval'"));
  assert.ok(directive(csp, "connect-src")?.includes("ws:"));
});

test("CSP는 외부 로드와 삽입을 막는 지시어를 갖고 있어요", () => {
  const csp = buildContentSecurityPolicy(false);
  assert.equal(directive(csp, "default-src"), "default-src 'self'");
  assert.equal(directive(csp, "img-src"), "img-src 'self' data: blob:");
  assert.equal(directive(csp, "object-src"), "object-src 'none'");
  assert.equal(directive(csp, "base-uri"), "base-uri 'self'");
  assert.equal(directive(csp, "form-action"), "form-action 'self'");
  assert.equal(directive(csp, "frame-ancestors"), "frame-ancestors 'none'");
  assert.equal(directive(csp, "manifest-src"), "manifest-src 'self'");
  assert.equal(directive(csp, "worker-src"), "worker-src 'self'");
  assert.equal(directive(csp, "font-src"), "font-src 'self'");
});

test("PPR 때문에 script-src와 style-src는 unsafe-inline을 허용해요", () => {
  const csp = buildContentSecurityPolicy(false);
  assert.ok(directive(csp, "script-src")?.includes("'unsafe-inline'"));
  assert.ok(directive(csp, "style-src")?.includes("'unsafe-inline'"));
});

test("upgrade-insecure-requests는 넣지 않아요", () => {
  assert.ok(!buildContentSecurityPolicy(false).includes("upgrade-insecure-requests"));
});

test("공통 보안 헤더 값이 맞아요", () => {
  const map = new Map(buildSecurityHeaders(false).map((h) => [h.key, h.value]));
  assert.equal(map.get("X-Content-Type-Options"), "nosniff");
  assert.equal(map.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(map.get("X-Frame-Options"), "DENY");
  const permissions = map.get("Permissions-Policy") ?? "";
  for (const feature of ["camera=()", "microphone=()", "geolocation=()"]) {
    assert.ok(permissions.includes(feature), feature);
  }
  assert.ok(!permissions.includes("clipboard"));
});

test("HSTS는 프로덕션에만 있고 preload와 includeSubDomains는 없어요", () => {
  const prod = buildSecurityHeaders(false).find((h) => h.key === "Strict-Transport-Security");
  assert.ok(prod);
  assert.ok(!/preload|includeSubDomains/i.test(prod.value));
  assert.equal(buildSecurityHeaders(true).some((h) => h.key === "Strict-Transport-Security"), false);
});
