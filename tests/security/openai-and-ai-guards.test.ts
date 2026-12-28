import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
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
import { POST as postParseReceipt } from "../../src/app/api/parse-receipt/route";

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

test("OpenAI 클라이언트가 gpt-6-luna 기본값·Bearer 인증·developer 역할·reasoning_effort·HTTP 상태 전파를 지켜요", async () => {
  assert.equal(DEFAULT_OPENAI_MODEL, "gpt-6-luna");
  assert.equal(supportsCustomTemperature("gpt-6-luna"), false);
  assert.equal(supportsCustomTemperature("gpt-5-mini"), false);
  assert.equal(supportsCustomTemperature("o3-mini"), false);
  assert.equal(supportsCustomTemperature("gpt-4.1-mini"), true);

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

  // 기본 모델(gpt-6-luna): developer 역할, reasoning_effort="none", temperature 미전송
  const structured = await callOpenAiStructured({
    apiKey: "sk-secret-value",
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
  assert.equal(capturedBodies[0].model, "gpt-6-luna");
  assert.equal(capturedBodies[0].reasoning_effort, "none");
  assert.equal("temperature" in capturedBodies[0], false);
  assert.equal(capturedBodies[0].max_completion_tokens, 200);
  assert.equal((capturedBodies[0].messages as Array<{ role: string }>)[0].role, "developer");

  // 비추론 구형 모델은 system 역할과 temperature를 전달한다
  await callOpenAiText({
    apiKey: "sk-secret-value",
    model: "gpt-4.1-mini",
    system: "sys",
    prompt: "usr",
    maxCompletionTokens: 150,
    temperature: 0.3,
    fetchImpl: async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ choices: [{ message: { content: "안녕 테스트 답변이에요." } }] });
    },
  });
  assert.equal(capturedBodies[1].temperature, 0.3);
  assert.equal((capturedBodies[1].messages as Array<{ role: string }>)[0].role, "system");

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

test("callOpenAiStructured가 imageDataUrl이 주어지면 Vision 멀티모달 content 배열을 전송해요", async () => {
  const capturedBodies: Record<string, unknown>[] = [];
  const res = await callOpenAiStructured({
    apiKey: "sk-vision-test",
    system: "영수증 파서",
    prompt: "영수증을 읽어줘",
    imageDataUrl: "data:image/jpeg;base64,AAAA",
    schemaName: "parsed_receipt",
    jsonSchema: { type: "object", properties: { ok: { type: "boolean" } } },
    maxCompletionTokens: 200,
    fetchImpl: async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
      });
    },
  });

  assert.deepEqual(res, { ok: true });
  assert.equal(capturedBodies.length, 1);
  const messages = capturedBodies[0].messages as Array<{ role: string; content: unknown }>;
  assert.equal(messages.length, 2);
  assert.ok(Array.isArray(messages[1].content));
  const parts = messages[1].content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
  assert.equal(parts[0].type, "text");
  assert.equal(parts[1].type, "image_url");
  assert.equal(parts[1].image_url?.url, "data:image/jpeg;base64,AAAA");
});

test("POST /api/parse-receipt가 미인증 401 차단, 로그인 Vision 추출·크레딧 차감, 빈 결과 자동 환불을 지켜요", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const headerB64 = Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT", kid: "receipt-k1" })).toString("base64url");
  const payloadB64 = Buffer.from(
    JSON.stringify({ iss: "planny", sub: "user-receipt-1", exp: Math.floor(Date.now() / 1000) + 300 }),
  ).toString("base64url");
  const sigB64 = sign("sha256", Buffer.from(`${headerB64}.${payloadB64}`), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  const validJwt = `${headerB64}.${payloadB64}.${sigB64}`;

  const serverUrl = "https://receipt-test.planny.example";
  const sampleBase64 = "a".repeat(64);
  const restoreEnv = withEnv({
    PLANNY_SERVER_URL: serverUrl,
    OPENAI_API_KEY: "sk-receipt-test",
    AI_PROVIDER: "openai",
  });

  let openAiCalls = 0;
  let consumeCalls = 0;
  let refundCalls = 0;
  let openAiShouldReturnEmpty = false;
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === `${serverUrl}/.well-known/jwks.json`) {
      return Response.json({ keys: [{ ...jwk, kid: "receipt-k1" }] });
    }
    if (url === `${serverUrl}/api/v1/me/ai-usage/consume`) {
      consumeCalls += 1;
      const body = JSON.parse(String(init?.body)) as { feature: string };
      assert.equal(body.feature, "receipt");
      return Response.json({
        allowed: true,
        usageId: `usage-${consumeCalls}`,
        summary: {
          monthlyLimit: 30,
          monthlyUsed: consumeCalls,
          monthlyRemaining: 30 - consumeCalls,
          resetDate: "2027-01-01",
          dailyPredictLimit: 20,
          dailyPredictUsed: 0,
          dailyPredictRemaining: 20,
        },
      });
    }
    if (url === `${serverUrl}/api/v1/me/ai-usage/refund`) {
      refundCalls += 1;
      return Response.json({
        monthlyLimit: 30,
        monthlyUsed: 1,
        monthlyRemaining: 29,
        resetDate: "2027-01-01",
        dailyPredictLimit: 20,
        dailyPredictUsed: 0,
        dailyPredictRemaining: 20,
      });
    }
    if (url.includes("api.openai.com")) {
      openAiCalls += 1;
      const items = openAiShouldReturnEmpty
        ? []
        : [{ date: "2026-12-27", merchant: "성수 브런치", amount: 28_500, category: "meal" }];
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ items }) } }],
      });
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    // 1) 미인증 요청 → 401 차단 + OpenAI 호출 0회
    const unauth = await postParseReceipt(
      new Request("http://localhost/api/parse-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: sampleBase64, mimeType: "image/jpeg", defaultDate: "2026-12-27" }),
      }),
    );
    assert.equal(unauth.status, 401);
    assert.equal(openAiCalls, 0);

    // 2) 잘못된 MIME 타입 → 400
    const badMime = await postParseReceipt(
      new Request("http://localhost/api/parse-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${validJwt}` },
        body: JSON.stringify({ imageBase64: sampleBase64, mimeType: "application/pdf", defaultDate: "2026-12-27" }),
      }),
    );
    assert.equal(badMime.status, 400);

    // 3) 로그인 정상 영수증 → OpenAI Vision 추출 + 크레딧 차감
    const okRes = await postParseReceipt(
      new Request("http://localhost/api/parse-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${validJwt}` },
        body: JSON.stringify({ imageBase64: sampleBase64, mimeType: "image/jpeg", defaultDate: "2026-12-27" }),
      }),
    );
    assert.equal(okRes.status, 200);
    const okJson = (await okRes.json()) as {
      source: string;
      items: Array<{ merchant: string; amount: number; category: string }>;
      credits?: { monthlyRemaining: number };
    };
    assert.equal(okJson.source, "ai");
    assert.equal(okJson.items.length, 1);
    assert.equal(okJson.items[0].merchant, "성수 브런치");
    assert.equal(okJson.items[0].amount, 28_500);
    assert.equal(okJson.credits?.monthlyRemaining, 29);
    assert.equal(consumeCalls, 1);
    assert.equal(refundCalls, 0);

    // 4) 영수증이 아닌 사진(빈 결과) → 차감한 크레딧 즉시 환불
    openAiShouldReturnEmpty = true;
    const emptyRes = await postParseReceipt(
      new Request("http://localhost/api/parse-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${validJwt}` },
        body: JSON.stringify({ imageBase64: sampleBase64, mimeType: "image/png", defaultDate: "2026-12-27" }),
      }),
    );
    assert.equal(emptyRes.status, 200);
    const emptyJson = (await emptyRes.json()) as {
      items: unknown[];
      notice: string;
      credits?: { monthlyRemaining: number };
    };
    assert.deepEqual(emptyJson.items, []);
    assert.match(emptyJson.notice, /차감되지 않았어요/);
    assert.equal(refundCalls, 1);
    assert.equal(emptyJson.credits?.monthlyRemaining, 29);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv();
  }
});
