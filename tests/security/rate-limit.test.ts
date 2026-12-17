import assert from "node:assert/strict";
import test from "node:test";
import {
  UNKNOWN_ADDRESS,
  createAiGate,
  createRateLimiter,
  forwardedClientIpHeaders,
  getClientAddress,
  readLimitEnv,
} from "../../src/lib/api/rate-limit";
import { buildHistorySummary } from "@planny/core/history";
import { respondToChat } from "../../src/lib/assistant";
import { predictEvent } from "../../src/lib/predict";
import { generateAiInsightsSummary } from "../../src/lib/insights-ai";
import type { AppData } from "@planny/core/types";

function req(xff?: string): Request {
  return new Request("http://localhost/api/x", { headers: xff === undefined ? {} : { "x-forwarded-for": xff } });
}

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

test("창이 지나면 횟수가 초기화돼요", () => {
  const c = clock();
  const limiter = createRateLimiter({ windowMs: 60_000, maxKeys: 10, now: c.now });
  assert.equal(limiter.check("a", 2).allowed, true);
  assert.equal(limiter.check("a", 2).allowed, true);
  const blocked = limiter.check("a", 2);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 60);
  c.advance(60_000);
  assert.equal(limiter.check("a", 2).allowed, true);
});

test("주소마다 따로 세요", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, maxKeys: 10, now: clock().now });
  assert.equal(limiter.check("a", 1).allowed, true);
  assert.equal(limiter.check("a", 1).allowed, false);
  assert.equal(limiter.check("b", 1).allowed, true);
});

test("키 상한에 닿아도 기존 기록은 밀려나지 않고 새 키는 한 칸을 같이 써요", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, maxKeys: 2, now: clock().now });
  assert.equal(limiter.check("victim", 1).allowed, true);
  assert.equal(limiter.check("other", 1).allowed, true);
  // 공격자가 새 키를 계속 보내도 victim의 기록은 그대로다.
  limiter.check("x1", 1);
  limiter.check("x2", 1);
  limiter.check("x3", 1);
  assert.equal(limiter.check("victim", 1).allowed, false);
  // 상한 밖의 새 키들은 넘침 칸을 같이 쓰므로 한도를 넘으면 막힌다.
  assert.equal(limiter.check("x4", 1).allowed, false);
});

test("지난 항목은 정리돼서 상한이 다시 비어요", () => {
  const c = clock();
  const limiter = createRateLimiter({ windowMs: 60_000, maxKeys: 2, now: c.now });
  limiter.check("a", 1);
  limiter.check("b", 1);
  c.advance(60_000);
  assert.equal(limiter.check("c", 1).allowed, true);
  assert.equal(limiter.check("c", 1).allowed, false);
  assert.equal(limiter.check("a", 1).allowed, true);
});

test("X-Forwarded-For는 가장 오른쪽 값을 쓰고 꾸민 왼쪽 값은 무시해요", () => {
  assert.equal(getClientAddress(req("1.1.1.1, 2.2.2.2, 3.3.3.3")), "3.3.3.3");
  assert.equal(getClientAddress(req("9.9.9.9, 3.3.3.3")), getClientAddress(req("8.8.8.8, 3.3.3.3")));
  assert.equal(getClientAddress(req(" 3.3.3.3:5555 ")), "3.3.3.3");
});

test("빈 값, 없는 헤더, 이상하게 긴 값은 unknown이에요", () => {
  assert.equal(getClientAddress(req()), UNKNOWN_ADDRESS);
  assert.equal(getClientAddress(req("")), UNKNOWN_ADDRESS);
  assert.equal(getClientAddress(req("1.1.1.1, ")), UNKNOWN_ADDRESS);
  assert.equal(getClientAddress(req("a".repeat(500))), UNKNOWN_ADDRESS);
  assert.equal(getClientAddress(req("not-an-ip")), UNKNOWN_ADDRESS);
  assert.equal(getClientAddress(req("999.1.1.1")), UNKNOWN_ADDRESS);
});

test("IPv6는 /64로 묶고 IPv4-mapped는 IPv4로 처리해요", () => {
  const a = getClientAddress(req("2001:db8:1:2:aaaa:bbbb:cccc:dddd"));
  const b = getClientAddress(req("2001:DB8:1:2::1"));
  const c = getClientAddress(req("2001:db8:1:3::1"));
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(getClientAddress(req("[2001:db8::1]:443")), getClientAddress(req("2001:db8::2")));
  assert.equal(getClientAddress(req("::ffff:1.2.3.4")), "1.2.3.4");
  assert.equal(getClientAddress(req("::ffff:0102:0304")), "1.2.3.4");
});

test("환경 변수가 잘못되면 기본값을 써요", () => {
  const prev = process.env.AI_RATE_LIMIT_PER_MINUTE;
  try {
    for (const bad of ["", "abc", "0", "-5", "1.5", "10x", "99999999999999999999"]) {
      process.env.AI_RATE_LIMIT_PER_MINUTE = bad;
      assert.equal(readLimitEnv("AI_RATE_LIMIT_PER_MINUTE", 20), 20, bad);
    }
    process.env.AI_RATE_LIMIT_PER_MINUTE = " 5 ";
    assert.equal(readLimitEnv("AI_RATE_LIMIT_PER_MINUTE", 20), 5);
  } finally {
    if (prev === undefined) delete process.env.AI_RATE_LIMIT_PER_MINUTE;
    else process.env.AI_RATE_LIMIT_PER_MINUTE = prev;
  }
});

function withEnv(values: Record<string, string | undefined>) {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(values)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
}

test("주소별 한도에 걸린 요청은 전체 한도를 쓰지 않고, 전체 한도는 모든 주소에 적용돼요", () => {
  const restore = withEnv({ AI_RATE_LIMIT_PER_MINUTE: "2", AI_DAILY_LIMIT: "3" });
  try {
    const c = clock();
    const gate = createAiGate({ now: c.now });
    const a = () => gate.forRequest(req("1.1.1.1"));
    assert.equal(a()(), true);
    assert.equal(a()(), true);
    for (let i = 0; i < 5; i++) assert.equal(a()(), false); // 주소별에서 막힘, 전체는 2만 쓴 상태
    assert.equal(gate.forRequest(req("2.2.2.2"))(), true); // 전체 3번째
    assert.equal(gate.forRequest(req("3.3.3.3"))(), false); // 전체 한도 소진
    c.advance(24 * 60 * 60 * 1000);
    assert.equal(gate.forRequest(req("3.3.3.3"))(), true);
  } finally {
    restore();
  }
});

test("같은 요청 안에서 allowAi를 여러 번 불러도 한 번만 세요", () => {
  const restore = withEnv({ AI_RATE_LIMIT_PER_MINUTE: "1", AI_DAILY_LIMIT: undefined });
  try {
    const gate = createAiGate({ now: clock().now });
    const allow = gate.forRequest(req("1.1.1.1"));
    assert.equal(allow(), true);
    assert.equal(allow(), true);
    assert.equal(gate.forRequest(req("1.1.1.1"))(), false);
  } finally {
    restore();
  }
});

const data: AppData = { userName: "서영", budget: 1_000_000, transactions: [], events: [] };

async function withFetchTrap(fn: () => Promise<void>) {
  const realFetch = globalThis.fetch;
  const restore = withEnv({ AI_PROVIDER: "gemini", GEMINI_API_KEY: "fake-key-for-test", ANTHROPIC_API_KEY: undefined });
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error("외부 호출이 일어나면 안 돼요");
  }) as typeof fetch;
  try {
    await fn();
    assert.equal(calls, 0, "외부 호출이 없어야 해요");
  } finally {
    globalThis.fetch = realFetch;
    restore();
  }
}

test("한도를 넘으면 predictEvent가 외부 호출 없이 규칙 결과를 줘요", async () => {
  await withFetchTrap(async () => {
    const res = await predictEvent(
      { text: "토요일 민지랑 성수동 저녁", defaultDate: "2026-07-25", today: "2026-07-20", history: buildHistorySummary(data, "2026-07-20") },
      { allowAi: () => false },
    );
    assert.equal(res.source, "mock");
    assert.match(res.notice ?? "", /AI 사용 한도를 넘어/);
    assert.ok(res.prediction.items.length > 0);
  });
});

test("한도를 넘으면 respondToChat이 외부 호출 없이 규칙 답을 주고, 일정 추가 경로도 한 번만 세요", async () => {
  await withFetchTrap(async () => {
    let asked = 0;
    const allowAi = () => {
      asked += 1;
      return false;
    };
    const question = await respondToChat({ question: "민지 언제 만났지?", today: "2026-07-20", data }, { allowAi });
    assert.equal(question.source, "rules");
    assert.match(question.notice ?? "", /AI 사용 한도를 넘어/);
    assert.equal(asked, 1);

    asked = 0;
    const create = await respondToChat(
      { question: "7월 25일 민지랑 성수동 친구 모임 일정 추가해 줘", today: "2026-07-20", data },
      { allowAi },
    );
    assert.equal(create.intent, "create_event");
    assert.ok(create.suggestedEvent);
    assert.equal(create.source, "rules");
    assert.equal(asked, 1);
  });
});

test("한도를 넘으면 generateAiInsightsSummary가 외부 호출 없이 기본 요약을 줘요", async () => {
  await withFetchTrap(async () => {
    const res = await generateAiInsightsSummary(
      {
        days: 30,
        total: 420_000,
        previousTotal: 380_000,
        topCategories: [{ label: "식사", amount: 180_000, sharePercent: 43 }],
        fallbackNarrative: "최근 30일간 식사 비중이 43%로 가장 커요.",
      },
      { allowAi: () => false },
    );
    assert.equal(res.source, "rules");
    assert.equal(res.summary, "최근 30일간 식사 비중이 43%로 가장 커요.");
    assert.match(res.notice ?? "", /AI 사용 한도를 넘어/);
  });
});

test("키가 없으면(AI_PROVIDER=rules) allowAi를 부르지 않아요", async () => {
  const restore = withEnv({ AI_PROVIDER: "rules" });
  try {
    let asked = 0;
    await respondToChat({ question: "민지 언제 만났지?", today: "2026-07-20", data }, { allowAi: () => (asked++, true) });
    assert.equal(asked, 0);
  } finally {
    restore();
  }
});

test("로그인이 주소별 한도를 넘으면 429와 Retry-After를 줘요", async () => {
  const restore = withEnv({ PLANNY_SERVER_URL: "http://127.0.0.1:9" });
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("unreachable");
  }) as typeof fetch;
  try {
    const { POST } = await import("../../src/app/api/auth/login/route");
    const make = (xff: string, body = '{"email":"a@b.c","password":"x"}') =>
      new Request("http://localhost/api/auth/login", { method: "POST", headers: { "x-forwarded-for": xff }, body });
    for (let i = 0; i < 30; i++) {
      const ok = await POST(make("7.7.7.7"));
      assert.notEqual(ok.status, 429);
    }
    const blocked = await POST(make("7.7.7.7"));
    assert.equal(blocked.status, 429);
    assert.equal((await blocked.json()).code, "TOO_MANY_REQUESTS");
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    // 다른 주소는 영향이 없다.
    assert.notEqual((await POST(make("8.8.8.8"))).status, 429);
    // 잘못된 본문과 너무 큰 본문
    assert.equal((await POST(make("9.9.9.9", "not json"))).status, 400);
    const big = await POST(make("9.9.9.10", JSON.stringify({ email: "a".repeat(20_000) })));
    assert.equal(big.status, 413);
    assert.equal((await big.json()).code, "PAYLOAD_TOO_LARGE");
  } finally {
    globalThis.fetch = realFetch;
    restore();
  }
});

test("Next BFF는 실제 클라이언트 주소를 Spring 전달 헤더로 만들고, 비밀키가 있을 때만 BFF 인증 헤더를 붙여요", () => {
  const restoreUnset = withEnv({
    PLANNY_AUTH_RATE_LIMIT_BFF_SECRET: undefined,
    PLANNY_AUTH_BFF_SECRET: undefined,
  });
  try {
    assert.deepEqual(forwardedClientIpHeaders(req("1.1.1.1, 203.0.113.42")), {
      "X-Forwarded-For": "203.0.113.42",
    });
    assert.deepEqual(forwardedClientIpHeaders(req("2001:db8:1:2:aaaa::1")), {
      "X-Forwarded-For": "2001:db8:1:2::",
    });
    assert.deepEqual(forwardedClientIpHeaders(req()), {});
  } finally {
    restoreUnset();
  }

  const restoreSecret = withEnv({
    PLANNY_AUTH_RATE_LIMIT_BFF_SECRET: "shared-secret",
    PLANNY_AUTH_BFF_SECRET: undefined,
  });
  try {
    assert.deepEqual(forwardedClientIpHeaders(req("203.0.113.42")), {
      "X-Forwarded-For": "203.0.113.42",
      "X-Planny-Bff-Secret": "shared-secret",
      "X-Planny-Client-Ip": "203.0.113.42",
    });
  } finally {
    restoreSecret();
  }
});
