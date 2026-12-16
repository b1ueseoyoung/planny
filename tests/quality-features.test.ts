import assert from "node:assert/strict";
import test from "node:test";
import type { AppData, FixedExpense, MonthForecast } from "@planny/core/types";
import { buildSmartAlerts } from "@planny/core/alerts";
import { exportTransactionsToCsv } from "@planny/core/csv-export";
import { parseCardCsv } from "@planny/core/csv-import";
import { buildMonthlyTrend } from "@planny/core/insights";
import { computeSplit, formatSplitShareText } from "@planny/core/split";

test("buildSmartAlerts가 예산 초과·내일 큰 일정·3일 내 고정 지출·미기록 지난 일정을 우선순위대로 생성한다", () => {
  const data: AppData = {
    userName: "서영",
    budget: 1_000_000,
    events: [
      {
        id: "ev-tomorrow",
        title: "부산 출장 겸 회식",
        startDate: "2026-07-21",
        endDate: "2026-07-21",
        eventType: "work",
        location: "부산",
        prediction: {
          title: "부산 출장 겸 회식",
          startDate: "2026-07-21",
          endDate: "2026-07-21",
          eventType: "work",
          location: "부산",
          items: [{ category: "meal", label: "식사", amount: 55_000 }],
          reasons: [],
          savingTips: [{ label: "2차 대신 일찍 귀가", amount: 20_000 }],
        },
        source: "ai",
      },
      {
        id: "ev-past-unrecorded",
        title: "홍대 친구 모임",
        startDate: "2026-07-17",
        endDate: "2026-07-17",
        eventType: "friends",
        location: "홍대",
        prediction: {
          title: "홍대 친구 모임",
          startDate: "2026-07-17",
          endDate: "2026-07-17",
          eventType: "friends",
          location: "홍대",
          items: [{ category: "meal", label: "식사", amount: 40_000 }],
          reasons: [],
          savingTips: [],
        },
        source: "mock",
      },
    ],
    transactions: [],
  };

  const forecast: MonthForecast = {
    month: "2026-07",
    budget: 1_000_000,
    spent: 700_000,
    routineProjected: 300_000,
    eventsProjected: 120_000,
    projectedBalance: -120_000,
    status: "over",
    routineByCategory: {},
  };

  const fixedExpenses: FixedExpense[] = [
    { id: "fix-1", title: "월세", amount: 550_000, category: "subscription", billingDay: 22, active: true },
  ];

  const alerts = buildSmartAlerts(data, "2026-07-20", forecast, fixedExpenses);
  assert.equal(alerts.length, 4);
  assert.equal(alerts[0].severity, "critical");
  assert.ok(alerts[0].title.includes("12만원"));
  assert.ok(alerts[1].title.includes("부산 출장 겸 회식"));
  assert.ok(alerts[2].title.includes("550,000원"));
  assert.ok(alerts[3].title.includes("홍대 친구 모임"));
});

test("exportTransactionsToCsv가 UTF-8 BOM·수식 이스케이프·parseCardCsv 호환 왕복을 보장한다", () => {
  const csv = exportTransactionsToCsv(
    [
      { id: "t1", date: "2026-07-18", merchant: "스타벅스, 성수점", amount: 5_500, category: "cafe", eventId: "e1" },
      { id: "t2", date: "2026-07-19", merchant: "=SUM(A1)", amount: 12_000, category: "meal" },
    ],
    [{ id: "e1", title: "성수동 모임" }],
  );

  assert.equal(csv.startsWith("\uFEFF"), true);
  assert.ok(csv.includes("'=SUM(A1)")); // 수식 인젝션 방지
  assert.ok(csv.includes('"스타벅스, 성수점"'));
  assert.ok(csv.includes("성수동 모임"));

  // 내보낸 CSV를 parseCardCsv로 다시 읽어도 정확히 복원된다
  const imported = parseCardCsv(csv);
  assert.equal(imported.rows.length, 2);
  assert.equal(imported.rows[0].date, "2026-07-19");
  assert.equal(imported.rows[1].merchant, "스타벅스, 성수점");
  assert.equal(imported.rows[1].amount, 5_500);
});

test("buildMonthlyTrend가 최근 6개월 지출과 달별 맞춤 예산을 순서대로 집계한다", () => {
  const data: AppData = {
    userName: "서영",
    budget: 1_000_000,
    events: [],
    transactions: [
      { id: "t1", date: "2026-05-10", merchant: "식당", amount: 200_000, category: "meal" },
      { id: "t2", date: "2026-07-05", merchant: "카페", amount: 150_000, category: "cafe" },
      { id: "t3", date: "2026-07-25", merchant: "미래지출", amount: 99_000, category: "etc" },
    ],
  };

  const points = buildMonthlyTrend(data, "2026-07-20", 6, { "2026-07": 1_300_000 });
  assert.equal(points.length, 6);
  assert.equal(points[0].month, "2026-02");
  assert.equal(points[5].month, "2026-07");
  assert.equal(points[5].isCurrent, true);
  assert.equal(points[5].spent, 150_000); // today 이후 미래 거래는 제외
  assert.equal(points[5].budget, 1_300_000);
  assert.equal(points[3].spent, 200_000);
  assert.equal(points[3].budget, 1_000_000);
});

test("computeSplit과 formatSplitShareText가 100원 반올림 정산과 공유 문구를 정확히 만든다", () => {
  const split = computeSplit(100_000, 3, 100);
  assert.equal(split.perPerson, 33_300);
  assert.equal(split.receivableTotal, 66_600);
  assert.equal(split.remainder, 100);

  const text = formatSplitShareText({
    title: "성수동 모임",
    split,
    people: ["민지", "채연"],
    isActual: true,
  });
  assert.ok(text.includes("[성수동 모임] 정산 안내"));
  assert.ok(text.includes("100,000원"));
  assert.ok(text.includes("33,300원"));
  assert.ok(text.includes("66,600원"));
});
