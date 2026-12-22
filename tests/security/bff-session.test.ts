import assert from "node:assert/strict";
import test from "node:test";
import { readBffBody } from "../../src/lib/bff/body";
import { createTokenRefresher, type TokenPair } from "../../src/lib/bff/token-refresh";

const BASE = "http://server.test";

function pair(n: number): TokenPair {
  return {
    accessToken: `access-${n}`,
    tokenType: "Bearer",
    expiresIn: 900,
    refreshToken: `refresh-${n}`,
    refreshTokenExpiresIn: 1209600,
  };
}

/** 호출을 세고 응답을 정해 주는 가짜 fetch */
function fakeFetch(respond: (url: string, call: number) => Response | Promise<Response>) {
  const calls: { url: string; body: unknown; headers: Headers }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? "null")), headers: new Headers(init?.headers) });
    return respond(url, calls.length);
  };
  return { fetchImpl, calls };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("같은 리프레시 토큰으로 동시에 두 번 갱신해도 서버 호출은 한 번이에요", async () => {
  const { fetchImpl, calls } = fakeFetch(async () => {
    await sleep(20);
    return Response.json(pair(1));
  });
  const refresher = createTokenRefresher({ fetchImpl });
  const [a, b] = await Promise.all([refresher.refresh(BASE, "old"), refresher.refresh(BASE, "old")]);
  assert.equal(calls.length, 1);
  assert.equal(a.kind, "ok");
  assert.deepEqual(a, b);
  refresher.invalidate("old");
});

test("갱신할 때 받은 사용자 주소 헤더를 서버에 그대로 넘겨요", async () => {
  const { fetchImpl, calls } = fakeFetch(() => Response.json(pair(1)));
  const refresher = createTokenRefresher({ fetchImpl });
  await refresher.refresh(BASE, "old", { "X-Forwarded-For": "203.0.113.7" });
  assert.equal(calls[0].headers.get("x-forwarded-for"), "203.0.113.7");
  assert.equal(calls[0].headers.get("content-type"), "application/json");
  refresher.invalidate("old");
});

test("갱신 직후 옛 쿠키로 도착한 요청은 캐시된 결과를 받아요", async () => {
  const { fetchImpl, calls } = fakeFetch(() => Response.json(pair(1)));
  const refresher = createTokenRefresher({ fetchImpl });
  await refresher.refresh(BASE, "old");
  const again = await refresher.refresh(BASE, "old");
  assert.equal(calls.length, 1);
  assert.equal(again.kind, "ok");
  refresher.invalidate("old");
});

test("재사용 시간이 지나면 항목이 정리되고 새로 호출해요", async () => {
  const { fetchImpl, calls } = fakeFetch((_u, n) => Response.json(pair(n)));
  const refresher = createTokenRefresher({ fetchImpl, ttlMs: 30 });
  await refresher.refresh(BASE, "old");
  assert.equal(refresher.size(), 1);
  await sleep(60);
  assert.equal(refresher.size(), 0);
  await refresher.refresh(BASE, "old");
  assert.equal(calls.length, 2);
  refresher.invalidate("old");
});

test("서버가 400이나 401로 답하면 거절, 5xx와 429와 네트워크 오류와 잘못된 응답은 일시 오류예요", async () => {
  const cases: [string, () => Response | Promise<Response>, string][] = [
    ["401", () => new Response(null, { status: 401 }), "rejected"],
    ["400", () => new Response(null, { status: 400 }), "rejected"],
    ["500", () => new Response(null, { status: 500 }), "transient"],
    ["503", () => new Response(null, { status: 503 }), "transient"],
    ["429", () => new Response(null, { status: 429 }), "transient"],
    ["네트워크", () => Promise.reject(new TypeError("fetch failed")), "transient"],
    ["JSON 아님", () => new Response("<html>", { status: 200 }), "transient"],
    ["필드 누락", () => Response.json({ accessToken: "x" }), "transient"],
  ];
  for (const [name, respond, kind] of cases) {
    const refresher = createTokenRefresher({ fetchImpl: fakeFetch(respond).fetchImpl });
    const outcome = await refresher.refresh(BASE, "tok");
    assert.equal(outcome.kind, kind, name);
    // 실패는 캐시하지 않아서 항목이 남지 않는다.
    assert.equal(refresher.size(), 0, name);
  }
});

test("일시 오류 뒤에는 같은 토큰으로 다시 시도할 수 있어요", async () => {
  const { fetchImpl, calls } = fakeFetch((_u, n) =>
    n === 1 ? new Response(null, { status: 503 }) : Response.json(pair(2)),
  );
  const refresher = createTokenRefresher({ fetchImpl });
  assert.equal((await refresher.refresh(BASE, "old")).kind, "transient");
  assert.equal((await refresher.refresh(BASE, "old")).kind, "ok");
  assert.equal(calls.length, 2);
  refresher.invalidate("old");
});

test("로그아웃하면 캐시된 결과로 세션이 되살아나지 않아요", async () => {
  const { fetchImpl, calls } = fakeFetch((_u, n) => Response.json(pair(n)));
  const refresher = createTokenRefresher({ fetchImpl });
  await refresher.refresh(BASE, "old");
  refresher.invalidate("old");
  assert.equal(refresher.size(), 0);
  await refresher.refresh(BASE, "old");
  assert.equal(calls.length, 2);
  refresher.invalidate("old");
});

test("새 리프레시 토큰으로 로그아웃해도 옛 토큰의 캐시를 비워요", async () => {
  const { fetchImpl } = fakeFetch(() => Response.json(pair(1)));
  const refresher = createTokenRefresher({ fetchImpl });
  await refresher.refresh(BASE, "old");
  refresher.invalidate("refresh-1");
  assert.equal(refresher.size(), 0);
});

test("여러 번 갱신된 뒤 로그아웃하면 이어진 옛 토큰의 캐시까지 비우고 다른 로그인은 그대로 둬요", async () => {
  const { fetchImpl, calls } = fakeFetch((_u, n) => Response.json(pair(n)));
  const refresher = createTokenRefresher({ fetchImpl });
  await refresher.refresh(BASE, "r0"); // → refresh-1
  await refresher.refresh(BASE, "refresh-1"); // → refresh-2
  await refresher.refresh(BASE, "other"); // → refresh-3
  refresher.invalidate("refresh-2");
  assert.equal(refresher.size(), 1);
  await refresher.refresh(BASE, "other");
  assert.equal(calls.length, 3);
  await refresher.refresh(BASE, "r0");
  assert.equal(calls.length, 4);
  refresher.invalidate("r0");
  refresher.invalidate("other");
});

test("갱신 중에 로그아웃하면 결과를 버리고 새 토큰을 서버에서 폐기해요", async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  const { fetchImpl, calls } = fakeFetch(async (url) => {
    if (url.endsWith("/auth/refresh")) {
      await gate;
      return Response.json(pair(1));
    }
    return new Response(null, { status: 204 });
  });
  const refresher = createTokenRefresher({ fetchImpl });
  const pending = refresher.refresh(BASE, "old");
  refresher.invalidate("old");
  release();
  assert.equal((await pending).kind, "rejected");
  await sleep(10);
  assert.equal(refresher.size(), 0);
  const logout = calls.find((c) => c.url.endsWith("/auth/logout"));
  assert.deepEqual(logout?.body, { refreshToken: "refresh-1" });
});

test("globalThis.fetch를 바꿔도 기본 주입이 그 fetch를 써요", async () => {
  const original = globalThis.fetch;
  let count = 0;
  globalThis.fetch = (async () => {
    count += 1;
    return Response.json(pair(1));
  }) as typeof fetch;
  try {
    const refresher = createTokenRefresher();
    await Promise.all([refresher.refresh(BASE, "t"), refresher.refresh(BASE, "t")]);
    assert.equal(count, 1);
    refresher.invalidate("t");
  } finally {
    globalThis.fetch = original;
  }
});

function streamRequest(chunks: Uint8Array[], headers: Record<string, string> = {}) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
  return new Request("http://localhost/api/x", {
    method: "POST",
    body: stream,
    headers,
    // @ts-expect-error Node의 스트림 본문에는 duplex가 필요하다
    duplex: "half",
  });
}

test("본문이 한도 이하면 문자열로 읽어요", async () => {
  const req = new Request("http://localhost/api/x", { method: "POST", body: '{"a":1}' });
  const result = await readBffBody(req, 100);
  assert.deepEqual(result, { ok: true, text: '{"a":1}' });
});

test("Content-Length가 한도보다 크면 413을 줘요", async () => {
  const req = new Request("http://localhost/api/x", { method: "POST", body: "x".repeat(50) });
  const result = await readBffBody(req, 10);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.response.status, 413);
    assert.equal(result.response.headers.get("Cache-Control"), "no-store");
    const json = (await result.response.json()) as { code: string; detail: string };
    assert.equal(json.code, "PAYLOAD_TOO_LARGE");
    assert.ok(json.detail.length > 0);
  }
});

test("Content-Length 없는 스트림도 읽는 도중 한도를 넘으면 413을 줘요", async () => {
  const chunk = new Uint8Array(6).fill(97);
  const req = streamRequest([chunk, chunk, chunk]);
  assert.equal(req.headers.get("content-length"), null);
  const result = await readBffBody(req, 10);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.response.status, 413);
});

test("기본 한도는 256KB예요", async () => {
  const ok = await readBffBody(new Request("http://localhost/x", { method: "POST", body: "a".repeat(256 * 1024) }));
  assert.equal(ok.ok, true);
  const big = await readBffBody(new Request("http://localhost/x", { method: "POST", body: "a".repeat(256 * 1024 + 1) }));
  assert.equal(big.ok, false);
});
