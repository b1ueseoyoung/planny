import assert from "node:assert/strict";
import test from "node:test";
import { isSupportedDate } from "@planny/core/date";
import { computeMonthForecast, dailySpend, fixedExpenseDateInMonth } from "@planny/core/forecast";
import { budgetStreak, nextRecurringDateAfter, upcomingPayments, weekLabelKo } from "@planny/core/home-summary";
import { parseCardCsv, SAMPLE_CSV } from "@planny/core/csv-import";
import { parseBackupJson, serializeBackup } from "@planny/core/backup-json";
import { buildInsights, buildMonthComparison, buildNarrativeSummary, buildPredictionAccuracy } from "@planny/core/insights";
import { buildQuickSearchChips, searchAppData } from "@planny/core/search";
import { buildSuggestions } from "@planny/core/suggestions";
import type { AppData, FixedExpense, Transaction } from "@planny/core/types";

function makeData(transactions: Transaction[] = [], budget = 1_000_000): AppData {
  return { userName: "나", budget, transactions, events: [] };
}

test("9999년 12월 dailySpend가 무한 루프에 빠지지 않고, isSupportedDate가 범위를 검증한다", () => {
  const days = dailySpend(makeData(), "9999-12-01", "9999-12-31", "2026-11-28");
  assert.equal(days.length, 31);
  assert.equal(isSupportedDate("2026-11-28"), true);
  assert.equal(isSupportedDate("9999-12-25"), false);
  assert.equal(isSupportedDate("2026-02-30"), false);
});

test("월말(31일) 정기결제가 다음 달 말일로 맞춰지고 원래 결제일을 잃지 않는다", () => {
  assert.equal(nextRecurringDateAfter("2026-10-31", "2026-11-01"), "2026-11-30");
  assert.equal(nextRecurringDateAfter("2026-10-31", "2026-11-30"), "2026-12-31");
  assert.equal(nextRecurringDateAfter("2026-10-31", "2027-01-31"), "2027-02-28");
  assert.equal(nextRecurringDateAfter("2026-10-31", "2027-02-28"), "2027-03-31");
});

test("두 달에 걸친 주의 제목(weekLabelKo)이 일요일부터 토요일까지 일관되게 유지된다", () => {
  // 2026-11-29(일) ~ 2026-12-05(토)
  const labels = [
    "2026-11-29",
    "2026-11-30",
    "2026-12-01",
    "2026-12-02",
    "2026-12-03",
    "2026-12-04",
    "2026-12-05",
  ].map((d) => weekLabelKo(d));
  assert.equal(new Set(labels).size, 1);
  assert.equal(labels[0], "12월 첫째 주");
});

test("기록이 시작되기 전 지난 날짜는 무지출 체크(hasRecord)나 연속 기록에 포함되지 않는다", () => {
  const d = makeData([
    { id: "t1", date: "2026-11-25", amount: 10_000, category: "meal", merchant: "점심" },
  ]);
  const days = dailySpend(d, "2026-11-23", "2026-11-27", "2026-11-28");
  assert.equal(days[0].hasRecord, false); // 11-23
  assert.equal(days[1].hasRecord, false); // 11-24
  assert.equal(days[2].hasRecord, true); // 11-25
  assert.equal(days[3].hasRecord, true); // 11-26

  const streak = budgetStreak(d, "2026-11-28");
  assert.equal(streak.passed, 3); // 25, 26, 27
  assert.equal(streak.streak, 3);
});

test("예산이 0원이어도 WeekHeroCard가 Infinity%나 NaN%를 출력하지 않는다", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { WeekHeroCard } = await import("../src/components/home/WeekHeroCard");
  const d = makeData([], 0);
  const today = "2026-11-28";
  const html = renderToStaticMarkup(
    createElement(WeekHeroCard, {
      data: d,
      today,
      week: { days: [], total: 0, usual: 0 },
      forecast: computeMonthForecast(d, "2026-11", today),
      selected: today,
      expanded: true,
      onSelect: () => undefined,
      onToggle: () => undefined,
    }),
  );
  assert.doesNotMatch(html, /Infinity|NaN/);
  assert.match(html, /예산이 0원/);
});

test("고정 지출이 결제일 기준으로 정확히 반영되고 평균 생활비와 이중 계산되지 않는다", () => {
  assert.equal(fixedExpenseDateInMonth(31, "2026-02"), "2026-02-28");
  const fixed: FixedExpense[] = [
    { id: "f1", title: "넷플릭스", amount: 17_000, category: "subscription", billingDay: 30, active: true },
  ];
  const d = makeData([
    { id: "t1", date: "2026-10-30", amount: 17_000, category: "subscription", merchant: "넷플릭스" },
  ]);
  const forecast = computeMonthForecast(d, "2026-11", "2026-11-28", { fixedExpenses: fixed });
  assert.equal(forecast.routineProjected, 17_000);

  const upcoming = upcomingPayments(d, "2026-11-28", 30, fixed);
  assert.equal(upcoming.length, 1);
  assert.equal(upcoming[0].date, "2026-11-30");
  assert.equal(upcoming[0].amount, 17_000);
});

test("카드 내역 CSV 파서가 한국어 헤더·금액·중복·취소 행을 올바르게 처리한다", () => {
  const csv = [
    "카드 이용 내역서",
    "이용일자,가맹점명,이용금액,상태",
    '2026.11.20,"스타벅스 성수점","5,500원",승인',
    "2026.11.21,배달의민족,24000,승인",
    "2026.11.21,배달의민족,24000,취소",
  ].join("\n");

  const existing: Transaction[] = [
    { id: "e1", date: "2026-11-20", amount: 5_500, category: "cafe", merchant: "스타벅스 성수점" },
  ];

  const res = parseCardCsv(csv, existing);
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].category, "delivery");
  assert.equal(res.rows[0].amount, 24_000);
  assert.equal(res.skippedDuplicates, 1);
  assert.equal(res.skippedInvalid, 1);

  const sample = parseCardCsv(SAMPLE_CSV);
  assert.equal(sample.rows.length, 4);
});

test("JSON 백업 직렬화·역직렬화가 고정 지출을 포함해 왕복하고 잘못된 입력을 거른다", () => {
  const d = makeData([{ id: "t1", date: "2026-11-20", amount: 12_000, category: "meal", merchant: "김밥천국" }]);
  const fixed: FixedExpense[] = [
    { id: "f1", title: "통신비", amount: 55_000, category: "subscription", billingDay: 15, active: true },
  ];
  const raw = serializeBackup(d, fixed);
  const parsed = parseBackupJson(raw);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.data.transactions.length, 1);
    assert.equal(parsed.fixedExpenses.length, 1);
  }
  assert.equal(parseBackupJson("not-json").ok, false);
  assert.equal(parseBackupJson('{"budget":-1}').ok, false);
});

test("전월 비교(buildMonthComparison)가 같은 일자 기준 소비 페이스를 정확히 계산한다", () => {
  const d = makeData([
    { id: "p1", date: "2026-10-05", amount: 30_000, category: "meal", merchant: "식당" },
    { id: "p2", date: "2026-10-25", amount: 50_000, category: "shopping", merchant: "옷가게" },
    { id: "c1", date: "2026-11-05", amount: 45_000, category: "meal", merchant: "식당" },
  ]);
  const cmp = buildMonthComparison(d, "2026-11-10");
  assert.equal(cmp.currentTotal, 45_000);
  assert.equal(cmp.previousSameDayTotal, 30_000);
  assert.equal(cmp.previousFullTotal, 80_000);
  assert.equal(cmp.byCategory[0].category, "meal");
  assert.equal(cmp.byCategory[0].diff, 15_000);
});

test("달별 맞춤 예산이 설정된 달에만 기본 예산 대신 적용된다", () => {
  const d = makeData([], 1_000_000);
  const monthlyBudgets = { "2026-12": 1_500_000 };
  assert.equal(computeMonthForecast(d, "2026-11", "2026-11-28", { monthlyBudgets }).budget, 1_000_000);
  assert.equal(computeMonthForecast(d, "2026-12", "2026-11-28", { monthlyBudgets }).budget, 1_500_000);
});

test("줄이기 어려운 카테고리로 제외한 항목은 절약 제안에서 빠진다", () => {
  const forecast = {
    month: "2026-11",
    budget: 1_000_000,
    spent: 900_000,
    routineProjected: 300_000,
    eventsProjected: 0,
    projectedBalance: -200_000,
    status: "over" as const,
    routineByCategory: { delivery: 200_000, cafe: 100_000 },
  };
  const all = buildSuggestions(forecast);
  assert.equal(all[0].category, "delivery");

  const filtered = buildSuggestions(forecast, ["delivery"]);
  assert.equal(filtered.every((s) => s.category !== "delivery"), true);
  assert.equal(filtered[0].category, "cafe");
});

test("예측 정확도 리포트가 예상과 실제 지출이 모두 있는 일정의 정확도를 계산한다", () => {
  const d: AppData = {
    userName: "나",
    budget: 1_000_000,
    events: [
      {
        id: "e1",
        title: "성수동 모임",
        startDate: "2026-11-20",
        endDate: "2026-11-20",
        eventType: "friends",
        location: "성수동",
        source: "ai",
        prediction: {
          title: "성수동 모임",
          startDate: "2026-11-20",
          endDate: "2026-11-20",
          eventType: "friends",
          location: "성수동",
          items: [{ category: "meal", label: "식사", amount: 50_000 }],
          reasons: [],
          savingTips: [],
        },
      },
    ],
    transactions: [
      { id: "t1", date: "2026-11-20", amount: 45_000, category: "meal", merchant: "성수 파스타", eventId: "e1" },
    ],
  };
  const report = buildPredictionAccuracy(d, "2026-11-28");
  assert.equal(report.count, 1);
  assert.equal(report.averageAccuracy, 90);
  assert.equal(report.entries[0].diff, -5_000);
});

test("JSON 백업 v2가 달별 예산·절약 목표·제외 카테고리까지 왕복 복원한다", () => {
  const d = makeData([{ id: "t1", date: "2026-11-20", amount: 12_000, category: "meal", merchant: "김밥천국" }]);
  const raw = serializeBackup(d, {
    fixedExpenses: [{ id: "f1", title: "월세", amount: 500_000, category: "lodging", billingDay: 25, active: true }],
    monthlyBudgets: { "2026-12": 1_600_000 },
    savedGoals: { "2026-11": { delivery: 0.3 } },
    excludedCategories: ["transport", "transport"],
  });
  const parsed = parseBackupJson(raw);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.monthlyBudgets["2026-12"], 1_600_000);
    assert.equal(parsed.savedGoals["2026-11"]?.delivery, 0.3);
    assert.deepEqual(parsed.excludedCategories, ["transport"]);
  }
});

test("통합 검색이 함께한 사람·장소·사용처·카테고리로 일정과 지출을 정확히 찾는다", () => {
  const d: AppData = {
    userName: "나",
    budget: 1_000_000,
    events: [
      {
        id: "e1",
        title: "성수동 저녁 모임",
        startDate: "2026-11-20",
        endDate: "2026-11-20",
        eventType: "friends",
        location: "성수동",
        people: ["민지", "준호"],
        source: "mock",
        prediction: null,
      },
    ],
    transactions: [
      { id: "t1", date: "2026-11-20", amount: 38_000, category: "meal", merchant: "성수 파스타", eventId: "e1" },
      { id: "t2", date: "2026-11-21", amount: 5_500, category: "cafe", merchant: "스타벅스" },
    ],
  };

  const byPerson = searchAppData(d, "민지");
  assert.equal(byPerson.events.length, 1);
  assert.equal(byPerson.transactions.length, 1);
  assert.equal(byPerson.totalTransactionAmount, 38_000);

  const byCategory = searchAppData(d, "", { scope: "transactions", category: "cafe" });
  assert.equal(byCategory.events.length, 0);
  assert.equal(byCategory.transactions.length, 1);
  assert.equal(byCategory.transactions[0].merchant, "스타벅스");

  const chips = buildQuickSearchChips(d);
  assert.equal(chips.includes("민지"), true);
  assert.equal(chips.includes("성수동"), true);
});

test("소비 분석 한 줄 요약이 최다 지출 카테고리와 전월 페이스를 자연스럽게 포함한다", () => {
  const d = makeData([
    { id: "p1", date: "2026-10-05", amount: 20_000, category: "meal", merchant: "식당" },
    { id: "c1", date: "2026-11-05", amount: 60_000, category: "delivery", merchant: "배달의민족" },
  ]);
  const today = "2026-11-10";
  const report = buildInsights(d, today, 30);
  const cmp = buildMonthComparison(d, today);
  const acc = buildPredictionAccuracy(d, today);
  const summary = buildNarrativeSummary(report, cmp, acc);
  assert.match(summary, /배달/);
  assert.match(summary, /빠른 속도/);
});
