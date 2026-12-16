import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EventBudgetWhatIf, eventBudgetCategories } from "../src/components/events/EventBudgetWhatIf";
import { computeMonthForecast } from "@planny/core/forecast";
import { budgetActionTip } from "@planny/core/suggestions";
import type { AppData, EventPrediction, MonthForecast } from "@planny/core/types";

const today = "2026-07-31";
const prediction: EventPrediction = {
  title: "여행",
  startDate: "2026-08-05",
  endDate: "2026-08-05",
  eventType: "travel",
  location: null,
  items: [{ category: "lodging", label: "숙박", amount: 48000 }],
  reasons: [],
  savingTips: [],
};
const data: AppData = {
  userName: "나",
  budget: 70000,
  events: [],
  transactions: [{ id: "delivery", date: today, category: "delivery", merchant: "배달", amount: 1000 }],
};
const baseline = computeMonthForecast(data, "2026-08", today, { extraEvent: prediction });

test("조정 가능한 생활비 항목마다 구체적인 한국어 행동 팁을 제공한다", () => {
  const forecast: MonthForecast = {
    ...baseline,
    routineByCategory: { delivery: 31000, cafe: 1000, shopping: 1000, meal: 1000, culture: 1000 },
  };
  const tips = eventBudgetCategories(forecast).map((category) => budgetActionTip(category, 15, forecast));
  assert.equal(tips.length, 5);
  assert.equal(new Set(tips).size, 5);
  assert.match(tips[0] ?? "", /배달 주문 한 번은 집에 있는 재료로 한 끼/);
  assert.ok(tips.every((tip) => tip && /[가-힣]/.test(tip)));
});

test("0%이거나 해당 항목에 조정할 생활비가 없으면 팁을 숨긴다", () => {
  assert.equal(budgetActionTip("delivery", 0, baseline), undefined);
  assert.equal(budgetActionTip("cafe", 15, baseline), undefined);
  const forecast: MonthForecast = { ...baseline, routineByCategory: { delivery: 0, lodging: 1000 } };
  assert.deepEqual(eventBudgetCategories(forecast), []);
  assert.equal(budgetActionTip("delivery", 15, forecast), undefined);
  assert.equal(budgetActionTip("lodging", 15, forecast), undefined);
});

test("0%인 초기 미리보기는 초과 잔액을 표시하고 행동 팁을 숨긴다", () => {
  const html = renderToStaticMarkup(createElement(EventBudgetWhatIf, {
    data, today, prediction, baseline, suggestions: [], categories: eventBudgetCategories(baseline),
  }));
  assert.match(html, /aria-valuetext="0% 줄이기"/);
  assert.match(html, /9,000원/);
  assert.match(html, /초과/);
  assert.doesNotMatch(html, /집에 있는 재료/);
});
