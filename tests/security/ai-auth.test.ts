// 이슈 #78: Next AI API(/api/predict)의 ES256 JWKS 액세스 토큰 검증 테스트
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { createJwtVerifier, extractBearerToken } from "../../src/lib/api/verify-access-token";

function makeEs256Key(kid: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid };
  return { kid, jwk, privateKey };
}

function signJwt(
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
) {
  const h = Buffer.from(JSON.stringify(header)).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = sign("sha256", Buffer.from(`${h}.${p}`, "utf8"), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return `${h}.${p}.${sig}`;
}

test("Authorization 헤더에서 Bearer 토큰만 정확히 꺼내요", () => {
  assert.equal(extractBearerToken(new Request("http://localhost/api/predict")), null);
  assert.equal(
    extractBearerToken(new Request("http://localhost/api/predict", { headers: { Authorization: "Basic abc" } })),
    null,
  );
  assert.equal(
    extractBearerToken(new Request("http://localhost/api/predict", { headers: { Authorization: "Bearer tok.123.xyz" } })),
    "tok.123.xyz",
  );
});

test("유효한 ES256 JWT는 통과하고, 만료·위조·다른 발급자 토큰은 거절해요", async () => {
  const key1 = makeEs256Key("key-1");
  const otherKey = makeEs256Key("other");
  let nowMs = 1_800_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  let jwksCalls = 0;

  const verifier = createJwtVerifier({
    jwksUrl: "https://spring.example/.well-known/jwks.json",
    now: () => nowMs,
    fetchImpl: async () => {
      jwksCalls += 1;
      return Response.json({ keys: [key1.jwk] });
    },
  });

  const valid = signJwt(
    key1.privateKey,
    { alg: "ES256", kid: "key-1" },
    { iss: "planny", sub: "user-123", exp: nowSec + 900 },
  );
  assert.equal(await verifier.verifyToken(valid), "user-123");
  // 두 번째 호출은 캐시를 쓴다
  assert.equal(await verifier.verifyToken(valid), "user-123");
  assert.equal(jwksCalls, 1);

  // 만료된 토큰 거절
  const expired = signJwt(
    key1.privateKey,
    { alg: "ES256", kid: "key-1" },
    { iss: "planny", sub: "user-123", exp: nowSec - 1 },
  );
  assert.equal(await verifier.verifyToken(expired), null);

  // 다른 키로 서명한 위조 토큰 거절
  const forged = signJwt(
    otherKey.privateKey,
    { alg: "ES256", kid: "key-1" },
    { iss: "planny", sub: "user-123", exp: nowSec + 900 },
  );
  assert.equal(await verifier.verifyToken(forged), null);

  // issuer가 다른 토큰 거절
  const wrongIssuer = signJwt(
    key1.privateKey,
    { alg: "ES256", kid: "key-1" },
    { iss: "evil", sub: "user-123", exp: nowSec + 900 },
  );
  assert.equal(await verifier.verifyToken(wrongIssuer), null);

  // 시간이 지나 만료되면 거절
  nowMs += 901 * 1000;
  assert.equal(await verifier.verifyToken(valid), null);
});

test("새 kid가 들어오면 JWKS를 다시 불러와 키 로테이션 직후의 토큰도 검증해요", async () => {
  const key1 = makeEs256Key("key-1");
  const key2 = makeEs256Key("key-2");
  const nowSec = Math.floor(Date.now() / 1000);
  let activeKeys = [key1.jwk];
  let fetchCount = 0;

  const verifier = createJwtVerifier({
    jwksUrl: "https://spring.example/.well-known/jwks.json",
    fetchImpl: async () => {
      fetchCount += 1;
      return Response.json({ keys: activeKeys });
    },
  });

  const tok1 = signJwt(
    key1.privateKey,
    { alg: "ES256", kid: "key-1" },
    { iss: "planny", sub: "u1", exp: nowSec + 600 },
  );
  assert.equal(await verifier.verifyToken(tok1), "u1");
  assert.equal(fetchCount, 1);

  // 서버가 새 키로 로테이션
  activeKeys = [key2.jwk, key1.jwk];
  const tok2 = signJwt(
    key2.privateKey,
    { alg: "ES256", kid: "key-2" },
    { iss: "planny", sub: "u2", exp: nowSec + 600 },
  );
  assert.equal(await verifier.verifyToken(tok2), "u2");
  assert.equal(fetchCount, 2);
});
