import assert from "node:assert/strict";
import test from "node:test";
import * as z from "zod/v4";
import {
  callOpenAiStructured,
  callOpenAiText,
  DEFAULT_OPENAI_MODEL,
  supportsCustomTemperature,
  toStrictOpenAiSchema,
} from "../../src/lib/ai/openai";
import { getPredictStatus } from "../../src/lib/predict";
import { UnderstoodEventSchema } from "../../src/lib/predict/schema";
import { POST as postChat } from "../../src/app/api/chat/route";
import { POST as postInsightsSummary } from "../../src/app/api/insights/summary/route";
import { POST as postParseExpense } from "../../src/app/api/parse-expense/route";

function withEnv(overrides: Record<string, string | undefined>): () => void {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(overrides)) {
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

test("getPredictStatus가 OPENAI_API_KEY와 AI_PROVIDER=openai를 올바르게 선택해요", () => {
  const restore1 = withEnv({
    OPENAI_API_KEY: "sk-test-123",
    GEMINI_API_KEY: undefined,
    ANTHROPIC_API_KEY: undefined,
    AI_PROVIDER: undefined,
  });
  try {
    const status = getPredictStatus();
    assert.equal(status.activeProvider, "openai");
    assert.equal(status.configured.openai, true);
    assert.equal(status.configured.gemini, false);
    assert.equal(status.configured.claude, false);
  } finally {
    restore1();
  }

  const restore2 = withEnv({
    OPENAI_API_KEY: undefined,
    GEMINI_API_KEY: "gem-key",
    AI_PROVIDER: "openai",
  });
  try {
    const status = getPredictStatus();
    assert.equal(status.forcedProvider, "openai");
    assert.equal(status.activeProvider, "rules");
  } finally {
    restore2();
  }
});

test("toStrictOpenAiSchema가 UnderstoodEventSchema를 OpenAI strict JSON Schema 규칙에 맞게 변환해요", () => {
  const strict = toStrictOpenAiSchema(z.toJSONSchema(UnderstoodEventSchema));
  assert.equal("$schema" in strict, false);
  assert.equal(strict.type, "object");
  assert.equal(strict.additionalProperties, false);

  const checkAllObjects = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const item of node) checkAllObjects(item);
      return;
    }
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    if (obj.type === "object" && obj.properties && typeof obj.properties === "object") {
      assert.equal(obj.additionalProperties, false);
      const keys = Object.keys(obj.properties as Record<string, unknown>).sort();
      const req = ((obj.required as string[]) ?? []).slice().sort();
      assert.deepEqual(req, keys);
    }
    for (const val of Object.values(obj)) checkAllObjects(val);
  };
  checkAllObjects(strict);
});

test("OpenAI 클라이언트가 Bearer 인증·strict 스키마·추론 모델 temperature 생략·HTTP 상태 전파를 지켜요", async () => {
  assert.equal(supportsCustomTemperature(DEFAULT_OPENAI_MODEL), true);
  assert.equal(supportsCustomTemperature("gpt-5-mini"), false);
  assert.equal(supportsCustomTemperature("o3-mini"), false);

  const capturedBodies: Record<string, unknown>[] = [];
  let capturedAuth = "";

  const mockFetch: typeof fetch = async (_url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    capturedAuth = headers.Authorization ?? "";
    capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
    });
  };

  const structured = await callOpenAiStructured({
    apiKey: "sk-secret-value",
    model: "gpt-4.1-mini",
    system: "sys",
    prompt: "usr",
    schemaName: "sample",
    jsonSchema: { type: "object", properties: { ok: { type: "boolean" } } },
    maxCompletionTokens: 200,
    temperature: 0.2,
    fetchImpl: mockFetch,
  });
  assert.deepEqual(structured, { ok: true });
  assert.equal(capturedAuth, "Bearer sk-secret-value");
  assert.equal(capturedBodies[0].temperature, 0.2);
  assert.equal(capturedBodies[0].max_completion_tokens, 200);

  // 추론 계열 모델(gpt-5-mini)은 temperature를 보내지 않는다
  await callOpenAiText({
    apiKey: "sk-secret-value",
    model: "gpt-5-mini",
    system: "sys",
    prompt: "usr",
    maxCompletionTokens: 150,
    temperature: 0.3,
    fetchImpl: async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ choices: [{ message: { content: "안녕 테스트 답변이에요." } }] });
    },
  });
  assert.equal("temperature" in capturedBodies[1], false);

  // 429 오류 시 status를 전파하고 API 키를 오류 메시지에 노출하지 않는다
  await assert.rejects(
    () =>
      callOpenAiText({
        apiKey: "sk-never-leak-me",
        system: "sys",
        prompt: "usr",
        maxCompletionTokens: 50,
        fetchImpl: async () => new Response("rate limited", { status: 429 }),
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal((err as { status?: number }).status, 429);
      assert.doesNotMatch(err.message, /sk-never-leak-me/);
      return true;
    },
  );
});

test("배포 환경(PLANNY_SERVER_URL 설정)에서 미인증 요청은 /api/chat · /api/insights/summary · /api/parse-expense에서 OpenAI를 호출하지 않아요", async () => {
  const restoreEnv = withEnv({
    PLANNY_SERVER_URL: "https://api.planny.example",
    OPENAI_API_KEY: "sk-paid-test-key",
    AI_PROVIDER: "openai",
  });

  let openAiCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes("api.openai.com")) {
      openAiCalls += 1;
      throw new Error("미인증 요청이 OpenAI API를 호출하면 안 됩니다!");
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    // 1) POST /api/chat
    const chatRes = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: "이번 달 예산 괜찮아?",
          today: "2026-12-23",
          data: {
            budget: 1_200_000,
            userName: "나",
            events: [],
            transactions: [],
          },
        }),
      }),
    );
    assert.equal(chatRes.status, 200);
    const chatJson = (await chatRes.json()) as { source: string; notice: string | null };
    assert.equal(chatJson.source, "rules");
    assert.match(chatJson.notice ?? "", /로그인/);

    // 2) POST /api/insights/summary
    const insightsRes = await postInsightsSummary(
      new Request("http://localhost/api/insights/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          days: 30,
          total: 500_000,
          previousTotal: 600_000,
          topCategories: [{ label: "식사", amount: 250_000, sharePercent: 50 }],
          fallbackNarrative: "최근 30일 동안 50만원을 썼어요.",
        }),
      }),
    );
    assert.equal(insightsRes.status, 200);
    const insightsJson = (await insightsRes.json()) as { source: string; notice: string | null };
    assert.equal(insightsJson.source, "rules");
    assert.match(insightsJson.notice ?? "", /로그인/);

    // 3) POST /api/parse-expense (규칙으로 파싱되지 않는 문장 → 미인증이므로 OpenAI 호출 없이 빈 배열 반환)
    const parseRes = await postParseExpense(
      new Request("http://localhost/api/parse-expense", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "어제 친구랑 밥 먹음",
          defaultDate: "2026-12-23",
        }),
      }),
    );
    assert.equal(parseRes.status, 200);
    const parseJson = (await parseRes.json()) as { source: string; items: unknown[] };
    assert.equal(parseJson.source, "rules");
    assert.deepEqual(parseJson.items, []);

    assert.equal(openAiCalls, 0);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv();
  }
});
