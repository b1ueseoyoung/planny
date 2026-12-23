// 하루 생활비 시작값(Prior) 계산, 14일 가중 수렴, 첫날 폭주 방지, 백업·어시스턴트 연동을 검증한다.
import assert from "node:assert/strict";
import test from "node:test";
import { answerQuestion } from "@planny/core/assistant/engine";
import { parseBackupJson, serializeBackup } from "@planny/core/backup-json";
import {
  DAILY_BASELINE_PRIOR_DAYS,
  DEFAULT_SPENDING_QUIZ_ANSWERS,
  buildDailyBaseline,
  dailyBaselineTotal,
  hasDailyBaseline,
  normalizeDailyBaseline,
  type DailyBaseline,
} from "@planny/core/daily-baseline";
import { addDays } from "@planny/core/date";
import { computeMonthForecast, routineDailyAverage } from "@planny/core/forecast";
import type { AppData, Transaction } from "@planny/core/types";

function makeData(transactions: Transaction[], budget = 1_200_000): AppData {
  return { userName: "서영", budget, transactions, events: [] };
}

test("온보딩 3문항 부분 응답과 전체 응답이 정확한 하루 생활비 시작값을 만든다", () => {
  const step1 = buildDailyBaseline({ lunch: "normal" });
  assert.deepEqual(step1, { meal: 13_000 });
  assert.equal(dailyBaselineTotal(step1), 13_000);

  const step2 = buildDailyBaseline({ lunch: "normal", cafeDelivery: "sometimes" });
  assert.deepEqual(step2, { meal: 13_000, cafe: 4_500, delivery: 5_500 });
  assert.equal(dailyBaselineTotal(step2), 23_000);

  const full = buildDailyBaseline(DEFAULT_SPENDING_QUIZ_ANSWERS);
  assert.deepEqual(full, { meal: 13_000, cafe: 4_500, delivery: 5_500, transport: 4_000 });
  assert.equal(dailyBaselineTotal(full), 27_000);
  assert.equal(hasDailyBaseline(full), true);
  assert.equal(hasDailyBaseline({}), false);
});

test("normalizeDailyBaseline은 알 수 없는 키·음수·비정상 숫자를 거른다", () => {
  const clean = normalizeDailyBaseline({
    meal: 12_999.6,
    cafe: -500,
    delivery: 0,
    transport: Number.NaN,
    shopping: 99_999_999,
    unknown: 5_000,
  });
  assert.deepEqual(clean, {
    meal: 13_000,
    shopping: 10_000_000,
  });
  assert.deepEqual(normalizeDailyBaseline(null), {});
  assert.deepEqual(normalizeDailyBaseline([1, 2]), {});
});

test("기록이 0건인 신규 사용자도 시작값으로 현실적인 월말 예측을 보여준다", () => {
  const today = "2026-12-01";
  const baseline = buildDailyBaseline(DEFAULT_SPENDING_QUIZ_ANSWERS); // 27,000원/일
  const forecast = computeMonthForecast(makeData([], 1_200_000), "2026-12", today, {
    dailyBaseline: baseline,
  });

  // 12월 1일 기준 남은 날 30일 × 27,000원 = 810,000원
  assert.equal(forecast.spent, 0);
  assert.equal(forecast.routineProjected, 810_000);
  assert.equal(forecast.projectedBalance, 390_000);
  assert.equal(forecast.status, "safe");
});

test("첫날 장보기 5만 원을 적어도 시작값(14일 가중치) 덕분에 월말 예측이 폭주하지 않는다", () => {
  const today = "2026-12-01";
  const day1Grocery = makeData(
    [{ id: "tx_1", date: today, merchant: "이마트", amount: 50_000, category: "shopping" }],
    1_200_000,
  );
  const baseline = buildDailyBaseline(DEFAULT_SPENDING_QUIZ_ANSWERS); // 27,000원/일

  // 시작값이 없으면 첫날 5만 원을 남은 30일 매일 쓴다고 봐서 -35만 원으로 폭주한다
  const withoutPrior = computeMonthForecast(day1Grocery, "2026-12", today);
  assert.equal(withoutPrior.projectedBalance, -350_000);
  assert.equal(withoutPrior.status, "over");

  // 시작값(14일 가중치)을 섞으면 실제 1일 + 시작값 14일 = 15일로 나눠져 현실적인 잔액이 나온다
  const withPrior = computeMonthForecast(day1Grocery, "2026-12", today, {
    dailyBaseline: baseline,
  });
  assert.ok(withPrior.projectedBalance > 250_000 && withPrior.projectedBalance < 400_000);
  assert.equal(withPrior.status, "safe");
});

test("실제 기록이 14일·60일 쌓일수록 시작값 비중이 줄고 실제 평균으로 수렴한다", () => {
  const baseline: DailyBaseline = { meal: 13_000 };

  // 14일 동안 매일 식비 20,000원 사용 → 시작값(14일)과 실제(14일)가 정확히 반반(16,500원)
  const today14 = "2026-12-14";
  const txs14: Transaction[] = Array.from({ length: DAILY_BASELINE_PRIOR_DAYS }, (_, i) => ({
    id: `tx14_${i}`,
    date: addDays("2026-12-01", i),
    merchant: "식당",
    amount: 20_000,
    category: "meal",
  }));
  const avg14 = routineDailyAverage(makeData(txs14), today14, [], baseline);
  assert.equal(Math.round(avg14.meal ?? 0), 16_500);

  // 60일 동안 매일 식비 20,000원 사용 → (13,000*14 + 20,000*60) / 74 ≈ 18,676원
  const today60 = "2026-12-20";
  const start60 = addDays(today60, -59);
  const txs60: Transaction[] = Array.from({ length: 60 }, (_, i) => ({
    id: `tx60_${i}`,
    date: addDays(start60, i),
    merchant: "식당",
    amount: 20_000,
    category: "meal",
  }));
  const avg60 = routineDailyAverage(makeData(txs60), today60, [], baseline);
  assert.equal(Math.round(avg60.meal ?? 0), Math.round((13_000 * 14 + 20_000 * 60) / 74));
});

test("빈 시작값({})은 시작값을 안 넘긴 기존 계산과 1원도 다르지 않다", () => {
  const today = "2026-12-10";
  const d = makeData([
    { id: "t1", date: "2026-12-01", merchant: "식당", amount: 12_000, category: "meal" },
    { id: "t2", date: "2026-12-05", merchant: "카페", amount: 5_000, category: "cafe" },
  ]);
  const a = computeMonthForecast(d, "2026-12", today);
  const b = computeMonthForecast(d, "2026-12", today, { dailyBaseline: {} });
  assert.deepEqual(a, b);
});

test("JSON 백업 내보내기·복원과 어시스턴트 예산 답변에도 dailyBaseline이 반영된다", () => {
  const baseline = buildDailyBaseline(DEFAULT_SPENDING_QUIZ_ANSWERS);
  const d = makeData([], 1_200_000);
  const json = serializeBackup(d, { dailyBaseline: baseline });
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.dailyBaseline, baseline);
  }

  const answer = answerQuestion("이번 달 예산 괜찮아?", {
    data: d,
    today: "2026-12-01",
    dailyBaseline: baseline,
  });
  assert.equal(answer.intent, "budget");
  assert.equal(answer.facts.remaining, 390_000);
});
