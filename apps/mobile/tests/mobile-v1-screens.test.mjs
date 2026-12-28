// 이슈 #78: 로그인/비로그인 예측 분기(AI vs 기기 규칙) 및 웹·앱 동일 계정 예산 계산 일치 검증
import assert from "node:assert/strict";
import test from "node:test";
import { computeMonthForecast, eventCost, predictionTotal } from "@planny/core/forecast";
import { buildHistorySummary } from "@planny/core/history";
import { weekSummary } from "@planny/core/home-summary";
import { createMockData } from "@planny/core/mock-data";
import { createMobilePredictor } from "../src/api/predict-event.ts";
import { createSingleFlightRefresher } from "../src/auth/token-refresher.ts";
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, createSecureTokenStore } from "../src/auth/token-store.ts";

function createMemoryTokenStore(initial = new Map()) {
  return createSecureTokenStore({
    async getItemAsync(key) {
      return initial.has(key) ? initial.get(key) : null;
    },
    async setItemAsync(key, value) {
      initial.set(key, value);
    },
    async deleteItemAsync(key) {
      initial.delete(key);
    },
  });
}

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("비로그인 사용자는 네트워크 호출 없이 기기 안에서 규칙 기반으로 일정 비용을 예측해요", async () => {
  let networkCalls = 0;
  const predict = createMobilePredictor({
    aiBaseUrl: "https://web.planny.test",
    tokenStore: createMemoryTokenStore(),
    fetchImpl: async () => {
      networkCalls += 1;
      throw new Error("비로그인 상태에서는 AI 서버를 호출하면 안 돼요");
    },
  });

  const data = createMockData("2026-12-20");
  const res = await predict(
    {
      text: "토요일 성수동 친구 모임",
      defaultDate: "2026-12-26",
      today: "2026-12-20",
      history: buildHistorySummary(data, "2026-12-20"),
    },
    false,
  );

  assert.equal(networkCalls, 0);
  assert.equal(res.source, "mock");
  assert.ok(res.prediction.items.length > 0);
  assert.ok(predictionTotal(res.prediction) > 0);
  assert.match(res.notice ?? "", /로그인하면 AI가 예상해요/);
});

test("로그인 사용자는 Bearer 토큰으로 AI 예측을 요청하고, 401이면 1회 갱신 후 다시 시도해요", async () => {
  const backing = new Map([
    [ACCESS_TOKEN_KEY, "acc_expired"],
    [REFRESH_TOKEN_KEY, "ref_v1"],
  ]);
  const tokenStore = createMemoryTokenStore(backing);
  let predictCalls = 0;
  let refreshCalls = 0;

  const fetchImpl = async (url, init) => {
    if (url.endsWith("/api/v1/auth/refresh")) {
      refreshCalls += 1;
      return jsonRes({ accessToken: "acc_fresh", refreshToken: "ref_v2" });
    }
    if (url.endsWith("/api/predict")) {
      predictCalls += 1;
      const auth = new Headers(init?.headers).get("Authorization");
      if (auth === "Bearer acc_expired") {
        return jsonRes({ code: "INVALID_TOKEN" }, 401);
      }
      assert.equal(auth, "Bearer acc_fresh");
      return jsonRes({
        source: "ai",
        notice: null,
        prediction: {
          title: "성수동 친구 모임",
          startDate: "2026-12-26",
          endDate: "2026-12-26",
          eventType: "friends",
          location: "성수동",
          people: ["민지"],
          items: [{ category: "meal", label: "저녁 식사", amount: 35_000 }],
          reasons: ["과거 성수동 모임 평균 기준"],
          savingTips: ["2차 카페는 할인 쿠폰 활용"],
        },
      });
    }
    throw new Error(`unexpected ${url}`);
  };

  const refresher = createSingleFlightRefresher({
    baseUrl: "https://api.planny.test",
    tokenStore,
    fetchImpl,
  });
  const predict = createMobilePredictor({
    aiBaseUrl: "https://web.planny.test",
    tokenStore,
    refresher,
    fetchImpl,
  });

  const data = createMockData("2026-12-20");
  const res = await predict(
    {
      text: "토요일 민지랑 성수동 모임",
      defaultDate: "2026-12-26",
      today: "2026-12-20",
      history: buildHistorySummary(data, "2026-12-20"),
    },
    true,
  );

  assert.equal(refreshCalls, 1);
  assert.equal(predictCalls, 2);
  assert.equal(res.source, "ai");
  assert.equal(predictionTotal(res.prediction), 35_000);
  assert.equal(backing.get(ACCESS_TOKEN_KEY), "acc_fresh");
});

test("로그인 상태에서도 AI 서버에 연결하지 못하면 기기 규칙 예측으로 자연스럽게 대체해요", async () => {
  const backing = new Map([
    [ACCESS_TOKEN_KEY, "acc_ok"],
    [REFRESH_TOKEN_KEY, "ref_ok"],
  ]);
  const predict = createMobilePredictor({
    aiBaseUrl: "https://web.planny.test",
    tokenStore: createMemoryTokenStore(backing),
    fetchImpl: async () => {
      throw new Error("network down");
    },
  });

  const data = createMockData("2026-12-20");
  const res = await predict(
    {
      text: "부산 2박 3일 여행",
      defaultDate: "2026-12-26",
      today: "2026-12-20",
      history: buildHistorySummary(data, "2026-12-20"),
    },
    true,
  );

  assert.equal(res.source, "mock");
  assert.ok(predictionTotal(res.prediction) > 0);
  assert.match(res.notice ?? "", /규칙 기반/);
});

test("같은 계정의 데이터·고정지출·목표로 계산한 웹과 앱의 예산 잔액·주간 합계·일정 실제 비용이 정확히 일치해요", () => {
  const today = "2026-12-20";
  const data = createMockData(today);
  const fixedExpenses = [
    { id: "fix_1", title: "통신비", amount: 55_000, category: "subscription", billingDay: 25, active: true },
  ];
  const monthlyBudgets = { "2026-12": 1_350_000 };
  const activeGoal = { delivery: 0.2 };

  const forecastA = computeMonthForecast(data, "2026-12", today, {
    fixedExpenses,
    adjustments: activeGoal,
    monthlyBudgets,
  });
  const forecastB = computeMonthForecast(structuredClone(data), "2026-12", today, {
    fixedExpenses,
    adjustments: activeGoal,
    monthlyBudgets,
  });

  assert.deepEqual(forecastA, forecastB);
  assert.equal(forecastA.budget, 1_350_000);
  assert.equal(
    forecastA.projectedBalance,
    forecastA.budget - (forecastA.spent + forecastA.eventsProjected + forecastA.routineProjected),
  );

  // 일정 추가 시 예상 잔액 변화(extraEvent)가 일정 금액만큼 정확히 반영된다
  const extraEvent = {
    title: "크리스마스 모임",
    startDate: "2026-12-25",
    endDate: "2026-12-25",
    eventType: "friends",
    location: "강남",
    people: [],
    items: [{ category: "meal", label: "저녁", amount: 60_000 }],
    reasons: [],
    savingTips: [],
  };
  const afterAdd = computeMonthForecast(data, "2026-12", today, {
    fixedExpenses,
    adjustments: activeGoal,
    monthlyBudgets,
    extraEvent,
  });
  assert.equal(forecastA.projectedBalance - afterAdd.projectedBalance, 60_000);

  // 주간 합계와 일정별 실제/예상 비용도 동일 규칙으로 계산된다
  const week = weekSummary(data, today, fixedExpenses, activeGoal);
  assert.equal(week.days.length, 7);
  for (const ev of data.events) {
    const c = eventCost(data, ev);
    assert.ok(c.amount >= 0);
  }

  // 하루 생활비 시작값(dailyBaseline)을 넘겨도 웹과 모바일의 월말 예측·주간 합계가 1원까지 일치한다
  const dailyBaseline = { meal: 13_000, cafe: 4_500, delivery: 5_500, transport: 4_000 };
  const newUserData = {
    userName: "서영",
    budget: 1_200_000,
    events: [],
    transactions: [{ id: "tx_1", date: "2026-12-01", merchant: "마트", amount: 50_000, category: "shopping" }],
  };
  const webNew = computeMonthForecast(newUserData, "2026-12", "2026-12-01", { dailyBaseline });
  const mobileNew = computeMonthForecast(structuredClone(newUserData), "2026-12", "2026-12-01", { dailyBaseline });
  assert.deepEqual(webNew, mobileNew);
  assert.ok(webNew.projectedBalance > 250_000);
  assert.deepEqual(
    weekSummary(newUserData, "2026-12-01", [], {}, dailyBaseline),
    weekSummary(structuredClone(newUserData), "2026-12-01", [], {}, dailyBaseline),
  );
});

test("모바일 AI 크레딧 조회기는 Bearer 토큰으로 잔여량을 읽고 401이면 1회 갱신 후 재시도해요", async () => {
  const { createMobileAiCreditsFetcher } = await import("../src/api/ai-credits.ts");
  let token = "expired-token";
  let calls = 0;
  const fetchCredits = createMobileAiCreditsFetcher({
    apiBaseUrl: "https://api.planny.example",
    tokenStore: {
      read: async () => ({ accessToken: token, refreshToken: "refresh-1" }),
      write: async () => {},
      clear: async () => {},
    },
    refresher: {
      refresh: async () => {
        token = "fresh-token";
        return { kind: "ok", tokens: { accessToken: token, refreshToken: "refresh-2" } };
      },
    },
    fetchImpl: async (url, init) => {
      calls++;
      assert.equal(url, "https://api.planny.example/api/v1/me/ai-usage");
      const authHeader = new Headers(init?.headers).get("authorization");
      if (authHeader === "Bearer expired-token") {
        return new Response("{}", { status: 401 });
      }
      assert.equal(authHeader, "Bearer fresh-token");
      return new Response(
        JSON.stringify({
          monthlyLimit: 30,
          monthlyUsed: 4,
          monthlyRemaining: 26,
          resetDate: "2027-01-01",
          dailyPredictLimit: 20,
          dailyPredictUsed: 2,
          dailyPredictRemaining: 18,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const summary = await fetchCredits();
  assert.equal(calls, 2);
  assert.equal(summary?.monthlyRemaining, 26);
  assert.equal(summary?.dailyPredictRemaining, 18);
});

test("모바일 결제 문자 파서는 기기 규칙으로 먼저 추출해 네트워크 호출을 아끼고, 비로그인에서는 서버로 문자를 보내지 않아요", async () => {
  const { createMobileExpenseParser } = await import("../src/api/parse-expense.ts");
  let fetchCalls = 0;
  const parser = createMobileExpenseParser({
    aiBaseUrl: "https://planny.example",
    tokenStore: {
      read: async () => ({ accessToken: "tok", refreshToken: "ref" }),
      write: async () => {},
      clear: async () => {},
    },
    fetchImpl: async () => {
      fetchCalls++;
      throw new Error("네트워크를 부르면 안 돼요");
    },
  });

  // 1) 일반 카드 승인 문자는 로그인 상태에서도 기기 규칙으로 즉시 파싱(네트워크 0회)
  const local = await parser(
    {
      text: "[Web발신]\n신한카드 승인 홍*동\n12/23 13:10\n15,800원 일시불\n스타벅스 강남점\n누적 120,000원",
      defaultDate: "2026-12-23",
      events: [],
    },
    true,
  );
  assert.equal(fetchCalls, 0);
  assert.equal(local.source, "rules");
  assert.equal(local.items.length, 1);
  assert.equal(local.items[0].amount, 15_800);
  assert.equal(local.items[0].category, "cafe");

  // 2) 규칙으로 못 찾는 문자라도 비로그인 상태에서는 서버로 절대 전송하지 않는다
  const unauth = await parser(
    {
      text: "친구한테 커피 값 송금함",
      defaultDate: "2026-12-23",
      events: [],
    },
    false,
  );
  assert.equal(fetchCalls, 0);
  assert.equal(unauth.items.length, 0);
  assert.equal(unauth.source, "rules");
});

test("모바일 결제 문자 파서는 규칙으로 못 찾은 로그인 요청만 AI 보조 추출을 부르고 401이면 1회 갱신해요", async () => {
  const { createMobileExpenseParser } = await import("../src/api/parse-expense.ts");
  let token = "expired-tok";
  let calls = 0;
  const parser = createMobileExpenseParser({
    aiBaseUrl: "https://planny.example",
    tokenStore: {
      read: async () => ({ accessToken: token, refreshToken: "ref-1" }),
      write: async () => {},
      clear: async () => {},
    },
    refresher: {
      refresh: async () => {
        token = "fresh-tok";
        return { kind: "ok", tokens: { accessToken: token, refreshToken: "ref-2" } };
      },
    },
    fetchImpl: async (url, init) => {
      calls++;
      assert.equal(url, "https://planny.example/api/parse-expense");
      const authHeader = new Headers(init?.headers).get("authorization");
      if (authHeader === "Bearer expired-tok") {
        return new Response("{}", { status: 401 });
      }
      assert.equal(authHeader, "Bearer fresh-tok");
      return new Response(
        JSON.stringify({
          items: [{ date: "2026-12-23", merchant: "성수 브런치", amount: 24_000, category: "meal" }],
          skippedCancelled: 0,
          source: "ai",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const res = await parser(
    {
      text: "오늘 성수 브런치 이만사천원 씀",
      defaultDate: "2026-12-23",
      events: [],
    },
    true,
  );
  assert.equal(calls, 2);
  assert.equal(res.source, "ai");
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].merchant, "성수 브런치");
  assert.equal(res.items[0].amount, 24_000);
});

test("모바일 AI 질문 클라이언트는 비로그인 시 서버 전송 없이 기기 안에서 질문과 일정 추가 제안을 처리해요", async () => {
  const { createMobileChatClient } = await import("../src/api/ai-chat.ts");
  let fetchCalls = 0;
  const ask = createMobileChatClient({
    aiBaseUrl: "https://planny.example",
    tokenStore: createMemoryTokenStore(),
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error("비로그인 상태에서는 서버로 데이터를 보내면 안 돼요");
    },
  });

  const today = "2026-12-23";
  const data = createMockData(today);

  const general = await ask({ question: "이번 달 예산 얼마나 남았어?", today, data }, false);
  assert.equal(fetchCalls, 0);
  assert.equal(general.source, "rules");
  assert.ok(general.reply.length > 0);
  assert.match(general.notice ?? "", /서버 전송 없이/);

  const createEv = await ask({ question: "이번 주 토요일 성수동 친구 모임 일정 추가해 줘", today, data }, false);
  assert.equal(fetchCalls, 0);
  assert.equal(createEv.source, "rules");
  assert.equal(createEv.intent, "create_event");
  assert.ok(createEv.suggestedEvent);
  assert.ok(createEv.suggestedEvent.estimatedTotal > 0);
});

test("모바일 AI 질문 클라이언트는 로그인 시 Bearer로 호출해 401이면 1회 갱신하고, 네트워크 오류면 로컬 규칙으로 대체해요", async () => {
  const { createMobileChatClient } = await import("../src/api/ai-chat.ts");
  const backing = new Map([
    [ACCESS_TOKEN_KEY, "chat_expired"],
    [REFRESH_TOKEN_KEY, "chat_ref_1"],
  ]);
  const tokenStore = createMemoryTokenStore(backing);
  let calls = 0;
  let refreshes = 0;

  const fetchImpl = async (url, init) => {
    if (url.endsWith("/api/v1/auth/refresh")) {
      refreshes += 1;
      return jsonRes({ accessToken: "chat_fresh", refreshToken: "chat_ref_2" });
    }
    if (url.endsWith("/api/chat")) {
      calls += 1;
      const auth = new Headers(init?.headers).get("Authorization");
      if (auth === "Bearer chat_expired") return jsonRes({ code: "INVALID_TOKEN" }, 401);
      assert.equal(auth, "Bearer chat_fresh");
      return jsonRes({
        reply: "이번 주에 3만 원대 약속 하나는 여유 있어요.",
        intent: "can_i_afford",
        source: "ai",
        notice: null,
        links: [],
        followUps: ["이번 달 가장 많이 쓴 카테고리는?"],
        credits: {
          monthlyLimit: 30,
          monthlyUsed: 3,
          monthlyRemaining: 27,
          resetDate: "2027-01-01",
          dailyPredictLimit: 20,
          dailyPredictUsed: 1,
          dailyPredictRemaining: 19,
        },
      });
    }
    throw new Error(`unexpected ${url}`);
  };

  const refresher = createSingleFlightRefresher({
    baseUrl: "https://api.planny.test",
    tokenStore,
    fetchImpl,
  });
  const ask = createMobileChatClient({
    aiBaseUrl: "https://web.planny.test",
    tokenStore,
    refresher,
    fetchImpl,
  });

  const today = "2026-12-23";
  const data = createMockData(today);
  const res = await ask({ question: "이번 주에 약속 하나 더 잡아도 될까?", today, data }, true);
  assert.equal(refreshes, 1);
  assert.equal(calls, 2);
  assert.equal(res.source, "ai");
  assert.equal(res.credits?.monthlyRemaining, 27);

  // 네트워크 오류 시 기기 규칙 답변으로 자연스럽게 대체한다
  const offlineAsk = createMobileChatClient({
    aiBaseUrl: "https://web.planny.test",
    tokenStore,
    fetchImpl: async () => {
      throw new Error("network down");
    },
  });
  const fallback = await offlineAsk({ question: "이번 달 예산 어때?", today, data }, true);
  assert.equal(fallback.source, "rules");
  assert.ok(fallback.reply.length > 0);
  assert.match(fallback.notice ?? "", /연결하지 못해/);
});

test("모바일 AI 소비 코칭 클라이언트는 비로그인 로컬·로그인 401 갱신·네트워크 실패 대체를 정확히 처리해요", async () => {
  const { createMobileInsightsCoach } = await import("../src/api/ai-insights.ts");
  const sampleReq = {
    days: 30,
    total: 820_000,
    previousTotal: 750_000,
    topCategories: [{ label: "식사", amount: 310_000, sharePercent: 38 }],
    monthPaceDiff: 45_000,
    accuracyScore: 86,
    fallbackNarrative: "최근 30일 동안 식사를 가장 많이 썼어요.",
  };

  // 1) 비로그인: 네트워크 0회 + 기본 규칙 요약
  let unauthCalls = 0;
  const unauthCoach = createMobileInsightsCoach({
    aiBaseUrl: "https://web.planny.test",
    tokenStore: createMemoryTokenStore(),
    fetchImpl: async () => {
      unauthCalls += 1;
      throw new Error("비로그인 상태에서는 서버를 호출하면 안 돼요");
    },
  });
  const local = await unauthCoach(sampleReq, false);
  assert.equal(unauthCalls, 0);
  assert.equal(local.source, "rules");
  assert.equal(local.summary, sampleReq.fallbackNarrative);

  // 2) 로그인: 401 1회 갱신 후 AI 요약 + 크레딧 수신
  const backing = new Map([
    [ACCESS_TOKEN_KEY, "ins_expired"],
    [REFRESH_TOKEN_KEY, "ins_ref_1"],
  ]);
  const tokenStore = createMemoryTokenStore(backing);
  let calls = 0;
  const fetchImpl = async (url, init) => {
    if (url.endsWith("/api/v1/auth/refresh")) {
      return jsonRes({ accessToken: "ins_fresh", refreshToken: "ins_ref_2" });
    }
    if (url.endsWith("/api/insights/summary")) {
      calls += 1;
      const auth = new Headers(init?.headers).get("Authorization");
      if (auth === "Bearer ins_expired") return jsonRes({ code: "INVALID_TOKEN" }, 401);
      assert.equal(auth, "Bearer ins_fresh");
      return jsonRes({
        summary: "이번 달 외식 속도가 지난달보다 살짝 빨라요. 주말 약속만 한 번 조절하면 여유로워져요.",
        source: "ai",
        notice: null,
        credits: {
          monthlyLimit: 30,
          monthlyUsed: 4,
          monthlyRemaining: 26,
          resetDate: "2027-01-01",
          dailyPredictLimit: 20,
          dailyPredictUsed: 1,
          dailyPredictRemaining: 19,
        },
      });
    }
    throw new Error(`unexpected ${url}`);
  };

  const refresher = createSingleFlightRefresher({
    baseUrl: "https://api.planny.test",
    tokenStore,
    fetchImpl,
  });
  const coach = createMobileInsightsCoach({
    aiBaseUrl: "https://web.planny.test",
    tokenStore,
    refresher,
    fetchImpl,
  });
  const aiRes = await coach(sampleReq, true);
  assert.equal(calls, 2);
  assert.equal(aiRes.source, "ai");
  assert.equal(aiRes.credits?.monthlyRemaining, 26);

  // 3) 네트워크 오류 시 기본 규칙 요약으로 대체
  const offlineCoach = createMobileInsightsCoach({
    aiBaseUrl: "https://web.planny.test",
    tokenStore,
    fetchImpl: async () => {
      throw new Error("timeout");
    },
  });
  const offlineRes = await offlineCoach(sampleReq, true);
  assert.equal(offlineRes.source, "rules");
  assert.equal(offlineRes.summary, sampleReq.fallbackNarrative);
});

test("모바일 영수증 인식 클라이언트는 비로그인 시 사진을 전송하지 않고, 로그인 시 401 갱신 후 항목과 크레딧을 반환해요", async () => {
  const { createMobileReceiptParser, normalizeReceiptMimeType } = await import("../src/api/parse-receipt.ts");
  assert.equal(normalizeReceiptMimeType("image/png"), "image/png");
  assert.equal(normalizeReceiptMimeType("image/webp"), "image/webp");
  assert.equal(normalizeReceiptMimeType("image/heic"), "image/jpeg");

  const sampleBase64 = "a".repeat(64);

  // 1) 비로그인: 네트워크 호출 0회
  let unauthCalls = 0;
  const unauthParser = createMobileReceiptParser({
    aiBaseUrl: "https://web.planny.test",
    tokenStore: createMemoryTokenStore(),
    fetchImpl: async () => {
      unauthCalls += 1;
      throw new Error("비로그인 상태에서는 영수증 사진을 서버로 보내면 안 돼요");
    },
  });
  const unauthRes = await unauthParser(
    { imageBase64: sampleBase64, mimeType: "image/jpeg", defaultDate: "2026-12-27", events: [] },
    false,
  );
  assert.equal(unauthCalls, 0);
  assert.deepEqual(unauthRes.items, []);
  assert.match(unauthRes.notice ?? "", /로그인하면/);

  // 2) 로그인: 401 1회 갱신 후 AI 항목 + 크레딧 수신
  const backing = new Map([
    [ACCESS_TOKEN_KEY, "rcp_expired"],
    [REFRESH_TOKEN_KEY, "rcp_ref_1"],
  ]);
  const tokenStore = createMemoryTokenStore(backing);
  let calls = 0;
  const fetchImpl = async (url, init) => {
    if (url.endsWith("/api/v1/auth/refresh")) {
      return jsonRes({ accessToken: "rcp_fresh", refreshToken: "rcp_ref_2" });
    }
    if (url.endsWith("/api/parse-receipt")) {
      calls += 1;
      const auth = new Headers(init?.headers).get("Authorization");
      if (auth === "Bearer rcp_expired") return jsonRes({ code: "INVALID_TOKEN" }, 401);
      assert.equal(auth, "Bearer rcp_fresh");
      return jsonRes({
        items: [{ date: "2026-12-27", merchant: "블루보틀 성수", amount: 12_500, category: "cafe" }],
        source: "ai",
        notice: null,
        credits: {
          monthlyLimit: 30,
          monthlyUsed: 5,
          monthlyRemaining: 25,
          resetDate: "2027-01-01",
          dailyPredictLimit: 20,
          dailyPredictUsed: 0,
          dailyPredictRemaining: 20,
        },
      });
    }
    throw new Error(`unexpected ${url}`);
  };

  const refresher = createSingleFlightRefresher({
    baseUrl: "https://api.planny.test",
    tokenStore,
    fetchImpl,
  });
  const parser = createMobileReceiptParser({
    aiBaseUrl: "https://web.planny.test",
    tokenStore,
    refresher,
    fetchImpl,
  });
  const okRes = await parser(
    { imageBase64: sampleBase64, mimeType: "image/jpeg", defaultDate: "2026-12-27", events: [] },
    true,
  );
  assert.equal(calls, 2);
  assert.equal(okRes.source, "ai");
  assert.equal(okRes.items.length, 1);
  assert.equal(okRes.items[0].merchant, "블루보틀 성수");
  assert.equal(okRes.items[0].amount, 12_500);
  assert.equal(okRes.credits?.monthlyRemaining, 25);

  // 3) 네트워크 오류 시 빈 목록 + 안내 문구 반환
  const offlineParser = createMobileReceiptParser({
    aiBaseUrl: "https://web.planny.test",
    tokenStore,
    fetchImpl: async () => {
      throw new Error("offline");
    },
  });
  const offlineRes = await offlineParser(
    { imageBase64: sampleBase64, mimeType: "image/jpeg", defaultDate: "2026-12-27", events: [] },
    true,
  );
  assert.deepEqual(offlineRes.items, []);
  assert.match(offlineRes.notice ?? "", /연결하지 못했어요/);
});
