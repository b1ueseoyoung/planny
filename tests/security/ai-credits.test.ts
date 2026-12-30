// 계정별 AI 크레딧 선차감·실패 환불 가드(ai-credits.ts)와 개인정보 처리방침 정합성을 검증한다.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createAccountAiGuard, type AiCreditSummary } from "@/lib/api/ai-credits";
import { generateAiInsightsSummary } from "@/lib/insights-ai";

const BASE_SUMMARY: AiCreditSummary = {
  monthlyLimit: 30,
  monthlyUsed: 1,
  monthlyRemaining: 29,
  resetDate: "2027-01-01",
  dailyPredictLimit: 20,
  dailyPredictUsed: 0,
  dailyPredictRemaining: 20,
};

const REFUNDED_SUMMARY: AiCreditSummary = {
  ...BASE_SUMMARY,
  monthlyUsed: 0,
  monthlyRemaining: 30,
};

const AUTHED = {
  status: "authenticated" as const,
  userId: "user-123",
  accessToken: "test-access-token",
};

test("createAccountAiGuard는 선차감 시 Bearer·BFF 비밀키를 보내고, 같은 요청 중복 차감과 중복 환불을 막는다", async () => {
  const prevSecret = process.env.PLANNY_BFF_SECRET;
  process.env.PLANNY_BFF_SECRET = "secret-for-ai-guard";
  const calls: { url: string; headers: Record<string, string>; body: unknown }[] = [];

  try {
    const guard = createAccountAiGuard({
      request: new Request("https://planny.example/api/chat", { method: "POST" }),
      auth: AUTHED,
      feature: "chat",
      ipAllow: () => true,
      baseUrl: "http://spring.internal:8080",
      fetchImpl: async (url, init) => {
        const hdrs = new Headers(init?.headers);
        calls.push({
          url,
          headers: Object.fromEntries(hdrs.entries()),
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        if (url.endsWith("/consume")) {
          return new Response(
            JSON.stringify({ allowed: true, usageId: "usage-1", summary: BASE_SUMMARY }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify(REFUNDED_SUMMARY), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });

    assert.equal(await guard.allowAi(), true);
    assert.equal(await guard.allowAi(), true); // 같은 요청 내 2회 호출해도 1회만 차감
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://spring.internal:8080/api/v1/me/ai-usage/consume");
    assert.equal(calls[0].headers.authorization, "Bearer test-access-token");
    assert.equal(calls[0].headers["x-planny-bff-secret"], "secret-for-ai-guard");
    assert.deepEqual(calls[0].body, { feature: "chat" });
    assert.deepEqual(guard.getSummary(), BASE_SUMMARY);

    // AI 호출 실패 시 환불은 1회만 전송되고 잔여량이 복구된다
    await guard.onAiFailed();
    await guard.onAiFailed();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, "http://spring.internal:8080/api/v1/me/ai-usage/refund");
    assert.deepEqual(calls[1].body, { usageId: "usage-1" });
    assert.deepEqual(guard.getSummary(), REFUNDED_SUMMARY);
  } finally {
    if (prevSecret === undefined) delete process.env.PLANNY_BFF_SECRET;
    else process.env.PLANNY_BFF_SECRET = prevSecret;
  }
});

test("PLANNY_BFF_SECRET이 비어 있어도 PLANNY_AUTH_RATE_LIMIT_BFF_SECRET이 있으면 X-Planny-Bff-Secret 헤더를 보낸다", async () => {
  const prevBff = process.env.PLANNY_BFF_SECRET;
  const prevRateLimit = process.env.PLANNY_AUTH_RATE_LIMIT_BFF_SECRET;
  const prevAuthBff = process.env.PLANNY_AUTH_BFF_SECRET;
  delete process.env.PLANNY_BFF_SECRET;
  delete process.env.PLANNY_AUTH_BFF_SECRET;
  process.env.PLANNY_AUTH_RATE_LIMIT_BFF_SECRET = "prod-rate-limit-secret";

  let sentSecret: string | null = null;
  try {
    const guard = createAccountAiGuard({
      request: new Request("https://planny.example/api/chat", { method: "POST" }),
      auth: AUTHED,
      feature: "chat",
      ipAllow: () => true,
      baseUrl: "http://spring.internal:8080",
      fetchImpl: async (_url, init) => {
        sentSecret = new Headers(init?.headers).get("x-planny-bff-secret");
        return new Response(
          JSON.stringify({ allowed: true, usageId: "usage-2", summary: BASE_SUMMARY }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });
    assert.equal(await guard.allowAi(), true);
    assert.equal(sentSecret, "prod-rate-limit-secret");
  } finally {
    if (prevBff === undefined) delete process.env.PLANNY_BFF_SECRET;
    else process.env.PLANNY_BFF_SECRET = prevBff;
    if (prevRateLimit === undefined) delete process.env.PLANNY_AUTH_RATE_LIMIT_BFF_SECRET;
    else process.env.PLANNY_AUTH_RATE_LIMIT_BFF_SECRET = prevRateLimit;
    if (prevAuthBff === undefined) delete process.env.PLANNY_AUTH_BFF_SECRET;
    else process.env.PLANNY_AUTH_BFF_SECRET = prevAuthBff;
  }
});

test("월간 크레딧 또는 일일 일정 예상 한도가 소진되면 규칙 fallback 안내 문구를 돌려준다", async () => {
  const chatExhausted: AiCreditSummary = { ...BASE_SUMMARY, monthlyUsed: 30, monthlyRemaining: 0 };
  const chatGuard = createAccountAiGuard({
    request: new Request("https://planny.example/api/chat", { method: "POST" }),
    auth: AUTHED,
    feature: "chat",
    ipAllow: () => true,
    baseUrl: "http://spring.internal:8080",
    fetchImpl: async () =>
      new Response(JSON.stringify({ allowed: false, usageId: null, summary: chatExhausted }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  });
  assert.equal(await chatGuard.allowAi(), false);
  assert.match(chatGuard.getDeniedNotice() ?? "", /30회/);
  assert.match(chatGuard.getDeniedNotice() ?? "", /2027-01-01/);

  const predictExhausted: AiCreditSummary = { ...BASE_SUMMARY, dailyPredictUsed: 20, dailyPredictRemaining: 0 };
  const predictGuard = createAccountAiGuard({
    request: new Request("https://planny.example/api/predict", { method: "POST" }),
    auth: AUTHED,
    feature: "predict",
    ipAllow: () => true,
    baseUrl: "http://spring.internal:8080",
    fetchImpl: async () =>
      new Response(JSON.stringify({ allowed: false, usageId: null, summary: predictExhausted }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  });
  assert.equal(await predictGuard.allowAi(), false);
  assert.match(predictGuard.getDeniedNotice() ?? "", /20회/);
  assert.match(predictGuard.getDeniedNotice() ?? "", /규칙 기반/);
});

test("IP 한도에 걸리면 Spring 차감 API를 부르지 않고 즉시 거절한다", async () => {
  let called = 0;
  const guard = createAccountAiGuard({
    request: new Request("https://planny.example/api/chat", { method: "POST" }),
    auth: AUTHED,
    feature: "chat",
    ipAllow: () => false,
    baseUrl: "http://spring.internal:8080",
    fetchImpl: async () => {
      called++;
      return new Response("{}", { status: 200 });
    },
  });
  assert.equal(await guard.allowAi(), false);
  assert.equal(called, 0);
});

test("AI 코칭 호출이 실패해 규칙으로 대체되면 onAiFailed 환불 훅이 반드시 실행된다", async () => {
  const prevProvider = process.env.AI_PROVIDER;
  const prevKey = process.env.OPENAI_API_KEY;
  const prevFetch = globalThis.fetch;
  let refunded = 0;

  process.env.AI_PROVIDER = "openai";
  process.env.OPENAI_API_KEY = "sk-test-dummy-key";
  globalThis.fetch = (async () => new Response("upstream error", { status: 500 })) as typeof fetch;

  try {
    const res = await generateAiInsightsSummary(
      {
        days: 30,
        total: 500_000,
        previousTotal: 400_000,
        topCategories: [{ label: "식비", amount: 250_000, sharePercent: 50 }],
        fallbackNarrative: "최근 30일 동안 식비 비중이 가장 높았어요.",
      },
      {
        allowAi: async () => true,
        onAiFailed: async () => {
          refunded++;
        },
      },
    );
    assert.equal(res.source, "rules");
    assert.equal(refunded, 1);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
    if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevKey;
  }
});

test("개인정보 처리방침이 챗·코칭·문자·영수증 AI 전송 범위와 크레딧 기록 삭제를 모두 명시한다", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "src/app/privacy/page.tsx"), "utf8");
  assert.match(source, /AI 소비·일정 질문/);
  assert.match(source, /AI 소비 코칭 요약/);
  assert.match(source, /영수증 인식/);
  assert.match(source, /AI 크레딧/);
  assert.match(source, /AI 사용량/);
  assert.match(source, /로그인하지 않은 사용자는/);
});
