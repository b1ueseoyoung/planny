import assert from "node:assert/strict";
import test from "node:test";
import type { AppData, HistorySummary } from "@planny/core/types";
import { buildHistorySummary } from "@planny/core/history";
import { calibrationFactor, estimateCosts } from "@planny/core/predict/estimate";
import { parsePredictRequest } from "../src/lib/predict/request";
import { buildUserMessage, minimizeHistoryForPrompt } from "../src/lib/predict/schema";
import type { UnderstoodEvent } from "@planny/core/predict/types";
import { answerQuestion, buildStarterQuestions } from "@planny/core/assistant/engine";
import { respondToChat } from "../src/lib/assistant";
import { parseChatRequest } from "../src/lib/assistant/request";
import { generateAiInsightsSummary, parseInsightsAiRequest } from "../src/lib/insights-ai";

function makeSampleData(): AppData {
  return {
    userName: "서영",
    budget: 1_200_000,
    events: [
      {
        id: "ev-minji-1",
        title: "성수동 친구 모임",
        startDate: "2026-07-04",
        endDate: "2026-07-04",
        eventType: "friends",
        location: "성수동",
        people: ["민지", "채연"],
        prediction: {
          title: "성수동 친구 모임",
          startDate: "2026-07-04",
          endDate: "2026-07-04",
          eventType: "friends",
          location: "성수동",
          people: ["민지", "채연"],
          items: [
            { category: "meal", label: "식사", amount: 30_000 },
            { category: "cafe", label: "카페", amount: 10_000 },
          ],
          reasons: [],
          savingTips: [],
        },
        source: "ai",
      },
      {
        id: "ev-minji-2",
        title: "홍대 민지 생일",
        startDate: "2026-07-12",
        endDate: "2026-07-12",
        eventType: "friends",
        location: "홍대",
        people: ["민지"],
        prediction: {
          title: "홍대 민지 생일",
          startDate: "2026-07-12",
          endDate: "2026-07-12",
          eventType: "friends",
          location: "홍대",
          people: ["민지"],
          items: [{ category: "meal", label: "식사", amount: 40_000 }],
          reasons: [],
          savingTips: [],
        },
        source: "ai",
      },
      {
        id: "ev-upcoming",
        title: "강릉 1박 2일",
        startDate: "2026-07-25",
        endDate: "2026-07-26",
        eventType: "travel",
        location: "강릉",
        people: ["민지", "수진"],
        prediction: {
          title: "강릉 1박 2일",
          startDate: "2026-07-25",
          endDate: "2026-07-26",
          eventType: "travel",
          location: "강릉",
          people: ["민지", "수진"],
          items: [
            { category: "transport", label: "왕복 교통", amount: 55_000 },
            { category: "lodging", label: "숙소 1박", amount: 120_000 },
            { category: "meal", label: "식비", amount: 80_000 },
          ],
          reasons: ["강릉 왕복 KTX 기준"],
          savingTips: [{ label: "고속버스로 바꾸기", amount: 22_000 }],
        },
        source: "ai",
      },
    ],
    transactions: [
      { id: "t1", date: "2026-07-04", merchant: "성수 파스타", amount: 38_000, category: "meal", eventId: "ev-minji-1" },
      { id: "t2", date: "2026-07-04", merchant: "성수 로스터리", amount: 12_000, category: "cafe", eventId: "ev-minji-1" },
      { id: "t3", date: "2026-07-12", merchant: "홍대 오마카세", amount: 50_000, category: "meal", eventId: "ev-minji-2" },
      { id: "t4", date: "2026-07-08", merchant: "배달의민족", amount: 24_000, category: "delivery" },
      { id: "t5", date: "2026-07-14", merchant: "배달의민족", amount: 26_000, category: "delivery" },
      { id: "t6", date: "2026-07-15", merchant: "스타벅스", amount: 6_500, category: "cafe" },
      { id: "t7", date: "2026-07-18", merchant: "스타벅스", amount: 5_500, category: "cafe" },
    ],
  };
}

function makeUnderstood(patch: Partial<UnderstoodEvent> = {}): UnderstoodEvent {
  return {
    title: "성수동 모임",
    startDate: "2026-07-25",
    endDate: "2026-07-25",
    eventType: "friends",
    location: "성수동",
    people: ["민지"],
    headcount: 2,
    payer: "split",
    items: [
      { category: "meal", label: "식사", estimate: 30_000 },
      { category: "cafe", label: "카페", estimate: 9_000 },
      { category: "transport", label: "교통", estimate: 6_000 },
    ],
    notes: [],
    savingTips: [],
    ...patch,
  };
}

test("기간이 다른 일정은 과거 기록을 일 단위로 비례 조정하고, 사용자 명시 금액은 유지한다", () => {
  const history: HistorySummary = {
    dailyAverageByCategory: {},
    pastEvents: [
      {
        id: "p1",
        title: "성수동 하루 모임",
        startDate: "2026-07-04",
        days: 1,
        location: "성수동",
        eventType: "friends",
        total: 40_000,
        items: [
          { category: "meal", label: "식사", amount: 30_000 },
          { category: "cafe", label: "카페", amount: 10_000 },
        ],
      },
    ],
  };

  // 2일 일정이면 식사(30,000 × 2 = 60,000)는 2일 기준으로 비례 확대, 사용자 명시 금액은 그대로
  const result = estimateCosts(
    makeUnderstood({
      startDate: "2026-07-25",
      endDate: "2026-07-26",
      items: [
        { category: "meal", label: "식사", estimate: 40_000 },
        { category: "cafe", label: "카페", estimate: 15_000, amountSource: "user" },
      ],
    }),
    history,
    "rules",
  );

  assert.equal(result.items.find((i) => i.category === "meal")?.amount, 60_000);
  assert.equal(result.items.find((i) => i.category === "cafe")?.amount, 15_000);
  assert.ok(result.reasons.some((r) => r.includes("2일 기준")));
});

test("내가 다 내는 일정(payer='me')도 과거 1인 평균을 인원수만큼 비례 조정해 반영한다", () => {
  const history: HistorySummary = {
    dailyAverageByCategory: {},
    pastEvents: [
      {
        id: "p1",
        title: "성수동 모임",
        startDate: "2026-07-04",
        days: 1,
        location: "성수동",
        eventType: "friends",
        total: 44_000,
        items: [
          { category: "meal", label: "식사", amount: 25_000 },
          { category: "cafe", label: "카페", amount: 10_000 },
          { category: "transport", label: "교통", amount: 9_000 },
        ],
      },
    ],
  };

  const result = estimateCosts(
    makeUnderstood({
      payer: "me",
      headcount: 3,
    }),
    history,
    "rules",
  );

  assert.equal(result.items.find((i) => i.category === "meal")?.amount, 75_000);
  assert.equal(result.items.find((i) => i.category === "cafe")?.amount, 30_000);
  // 본인 교통비는 인원수로 곱하지 않는다
  assert.equal(result.items.find((i) => i.category === "transport")?.amount, 9_000);
  assert.ok(result.reasons.some((r) => r.includes("3명분 비례")));
});

test("buildHistorySummary가 예상 대비 실제 편차(calibration)를 계산하고, estimateCosts가 추정 항목만 완만히 보정한다", () => {
  const data = makeSampleData();
  // ev-minji-1: 예상 40,000 / 실제 50,000, ev-minji-2: 예상 40,000 / 실제 50,000 → 총 예상 80,000 / 실제 100,000 → ratio 1.25
  const history = buildHistorySummary(data, "2026-07-20");
  assert.equal(history.calibration?.sampleCount, 2);
  assert.equal(history.calibration?.ratio, 1.25);
  assert.equal(history.pastEvents[0]?.days, 1);

  // 50% 감쇠 보정 계수: 1 + (1.25 - 1) * 0.5 = 1.125
  assert.equal(calibrationFactor(history.calibration), 1.125);

  // 비슷한 기록이 없는 일정(예: 공연)의 추정 항목에만 1.125 보정 적용, 사용자 명시 금액은 불변
  const result = estimateCosts(
    makeUnderstood({
      title: "뮤지컬 관람",
      eventType: "performance",
      location: "잠실",
      items: [
        { category: "culture", label: "티켓", estimate: 100_000, amountSource: "user" },
        { category: "meal", label: "식사", estimate: 20_000 },
      ],
    }),
    history,
    "rules",
  );

  assert.equal(result.items.find((i) => i.category === "culture")?.amount, 100_000);
  assert.equal(result.items.find((i) => i.category === "meal")?.amount, 22_500);
  assert.ok(result.reasons.some((r) => r.includes("보정했어요")));

  // Zod 요청 스키마도 days와 calibration을 정상 통과한다
  const parsed = parsePredictRequest({
    text: "토요일 뮤지컬",
    defaultDate: "2026-07-25",
    today: "2026-07-20",
    history,
  });
  assert.equal(parsed.ok, true);
});

test("minimizeHistoryForPrompt가 내부 id·제목·과도한 과거 기록을 제거해 외부 AI 전송량을 최소화한다", () => {
  const history: HistorySummary = {
    dailyAverageByCategory: { meal: 15_432.7, cafe: 0 },
    pastEvents: Array.from({ length: 15 }, (_, idx) => ({
      id: `secret-event-id-${idx}`,
      title: `민감한 개인 일정 제목 ${idx}`,
      startDate: "2026-07-01",
      days: 1,
      location: "성수동",
      eventType: "friends" as const,
      total: 40_000,
      items: [{ category: "meal" as const, label: "식사", amount: 40_000 }],
    })),
  };

  const minimized = minimizeHistoryForPrompt(history);
  assert.equal(minimized.pastEvents.length, 10);
  assert.equal(minimized.dailyAverageByCategory.meal, 15_433);
  assert.equal("cafe" in minimized.dailyAverageByCategory, false);

  const msg = buildUserMessage({
    text: "토요일 모임",
    defaultDate: "2026-07-25",
    today: "2026-07-20",
    history,
  });
  assert.equal(msg.includes("secret-event-id"), false);
  assert.equal(msg.includes("민감한 개인 일정 제목"), false);
});

test("AI 어시스턴트가 함께한 사람·장소·카테고리·사용처·예산·절약·정확도 질문에 정확한 숫자로 답한다", () => {
  const data = makeSampleData();
  const ctx = { data, today: "2026-07-20" };

  // 1) 사람 조회: "민지 언제 만났지?"
  const personAns = answerQuestion("민지 언제 만났지?", ctx);
  assert.equal(personAns.intent, "people");
  assert.ok(personAns.reply.includes("2번"));
  assert.ok(personAns.reply.includes("7월 12일"));
  assert.ok(personAns.reply.includes("100,000원"));
  assert.ok(personAns.links.some((l) => l.href === "/events/ev-minji-2"));

  // 2) 누구랑 제일 자주 만났는지
  const rankingAns = answerQuestion("누구랑 제일 자주 만났어?", ctx);
  assert.equal(rankingAns.intent, "people");
  assert.ok(rankingAns.reply.includes("민지"));

  // 3) 장소 평균: "성수동에서 보통 얼마 써?"
  const placeAns = answerQuestion("성수동에서 보통 얼마 써?", ctx);
  assert.equal(placeAns.intent, "place_or_event");
  assert.ok(placeAns.reply.includes("50,000원"));

  // 4) 카테고리 지출: "배달에 얼마나 썼어?"
  const deliveryAns = answerQuestion("배달에 얼마나 썼어?", ctx);
  assert.equal(deliveryAns.intent, "spending");
  assert.ok(deliveryAns.reply.includes("50,000원"));
  assert.ok(deliveryAns.reply.includes("2번"));

  // 5) 사용처 지출: "스타벅스 얼마 썼어?"
  const merchantAns = answerQuestion("스타벅스 얼마 썼어?", ctx);
  assert.equal(merchantAns.intent, "spending");
  assert.ok(merchantAns.reply.includes("12,000원"));

  // 6) 이번 달 예산 상태
  const budgetAns = answerQuestion("이번 달 예산 괜찮아?", ctx);
  assert.equal(budgetAns.intent, "budget");
  assert.ok(budgetAns.reply.includes("1,200,000원"));

  // 7) 다가오는 큰 지출
  const upcomingAns = answerQuestion("다가오는 큰 지출 뭐야?", ctx);
  assert.equal(upcomingAns.intent, "upcoming");
  assert.ok(upcomingAns.reply.includes("강릉 1박 2일"));
  assert.ok(upcomingAns.reply.includes("255,000원"));

  // 8) 절약 방법
  const savingAns = answerQuestion("어떻게 줄이면 좋을까?", ctx);
  assert.equal(savingAns.intent, "saving");
  assert.ok(savingAns.links.some((l) => l.href.startsWith("/simulate")));

  // 9) 예측 정확도
  const accuracyAns = answerQuestion("예측 잘 맞아?", ctx);
  assert.equal(accuracyAns.intent, "insights");
  assert.ok(accuracyAns.reply.includes("2건"));
  assert.ok(accuracyAns.reply.includes("80,000원"));
  assert.ok(accuracyAns.reply.includes("100,000원"));

  // 10) 맞춤형 시작 질문 생성
  const starters = buildStarterQuestions(data, "2026-07-20");
  assert.equal(starters.length, 4);
  assert.ok(starters[0].includes("언제 만났지?"));
});

test("POST /api/chat과 /api/insights/summary 요청 검증 및 AI 키 없을 때 규칙 폴백이 정상 동작한다", async () => {
  const data = makeSampleData();

  // Chat 요청 검증
  assert.equal(parseChatRequest({ question: "", today: "2026-07-20", data }).ok, false);
  const validChat = parseChatRequest({ question: "민지 언제 만났지?", today: "2026-07-20", data });
  assert.equal(validChat.ok, true);

  // AI 키 없는 환경(AI_PROVIDER=rules)에서 규칙 폴백
  const prevProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = "rules";
  try {
    if (validChat.ok) {
      const chatRes = await respondToChat(validChat.data);
      assert.equal(chatRes.source, "rules");
      assert.equal(chatRes.intent, "people");
      assert.ok(chatRes.reply.includes("민지"));
      assert.ok(chatRes.notice);
    }

    const validInsights = parseInsightsAiRequest({
      days: 30,
      total: 420_000,
      previousTotal: 380_000,
      topCategories: [{ label: "식사", amount: 180_000, sharePercent: 43 }],
      monthPaceDiff: 40_000,
      accuracyScore: 85,
      fallbackNarrative: "최근 30일간 식사 비중이 43%로 가장 커요.",
    });
    assert.equal(validInsights.ok, true);

    if (validInsights.ok) {
      const insightsRes = await generateAiInsightsSummary(validInsights.data);
      assert.equal(insightsRes.source, "rules");
      assert.equal(insightsRes.summary, "최근 30일간 식사 비중이 43%로 가장 커요.");
      assert.ok(insightsRes.notice);
    }
  } finally {
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
  }
});
